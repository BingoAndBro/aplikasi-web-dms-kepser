// Integration test arsip Google Drive: tandai perubahan -> antrean -> handler, dengan
// PostgreSQL asli dan FakeDrive. Semua baris uji dibuat di transaksi yang di-ROLLBACK
// (executor = tx; transaksi di dalam kode menjadi savepoint).
import { createHash, randomUUID } from 'node:crypto'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { and, asc, eq } from 'drizzle-orm'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'

import { DriveApiError } from '#/lib/google-drive/drive-errors'
import type { DriveRunnerDeps } from '#/lib/google-drive/runner'
import { FakeDrive } from '../unit/google-drive/helpers/fake-drive'

type ClientModule = typeof import('#/db/client')
type Tx = Parameters<Parameters<ClientModule['db']['transaction']>[0]>[0]

let client: ClientModule
let app: typeof import('#/db/schema/app')
let arsipSchema: typeof import('#/db/schema/arsip')
let audit: typeof import('#/db/schema/audit')
let dokumenSchema: typeof import('#/db/schema/dokumen')
let master: typeof import('#/db/schema/master')
let jobs: typeof import('#/lib/google-drive/jobs')
let runner: typeof import('#/lib/google-drive/runner')
let tandai: typeof import('#/lib/google-drive/tandai-perubahan')
let sinkronDokumen: typeof import('#/lib/google-drive/sinkron-dokumen')
let sinkronFolder: typeof import('#/lib/google-drive/sinkron-folder')
let userId: string
let akarStorage: string
let akarLama: string | undefined

const MULAI = new Date('2026-12-13T03:00:00.000Z')
const MENIT = 60_000

class Rollback extends Error {}

beforeAll(async () => {
  client = await import('#/db/client')
  app = await import('#/db/schema/app')
  arsipSchema = await import('#/db/schema/arsip')
  audit = await import('#/db/schema/audit')
  dokumenSchema = await import('#/db/schema/dokumen')
  master = await import('#/db/schema/master')
  jobs = await import('#/lib/google-drive/jobs')
  runner = await import('#/lib/google-drive/runner')
  tandai = await import('#/lib/google-drive/tandai-perubahan')
  sinkronDokumen = await import('#/lib/google-drive/sinkron-dokumen')
  sinkronFolder = await import('#/lib/google-drive/sinkron-folder')
  userId = (await client.pool.query<{ id: string }>('select id from auth.users order by created_at limit 1')).rows[0].id
})

afterAll(async () => {
  await client.pool.end()
})

beforeEach(async () => {
  akarLama = process.env.DMS_LOCAL_STORAGE_ROOT
  akarStorage = await mkdtemp(path.join(tmpdir(), 'dms-arsip-'))
  process.env.DMS_LOCAL_STORAGE_ROOT = akarStorage
})

afterEach(async () => {
  if (akarLama === undefined) delete process.env.DMS_LOCAL_STORAGE_ROOT
  else process.env.DMS_LOCAL_STORAGE_ROOT = akarLama
  await rm(akarStorage, { recursive: true, force: true })
})

type Lampiran = { nama: string; url: string; kelengkapan_id: string; uploaded_at: string }
type NilaiDokumen = Partial<(typeof import('#/db/schema/dokumen'))['dokumenTransaksi']['$inferInsert']>

class Dunia {
  readonly drive = new FakeDrive()
  sekarang = MULAI
  akunId = ''
  readonly fungsiId = randomUUID()
  readonly kegiatanId = randomUUID()
  readonly namaFungsi = `Sosial ${this.fungsiId.slice(0, 8)}`
  constructor(readonly tx: Tx) {}

  async siapkan(tanpaAkun: boolean) {
    await this.tx.insert(master.masterFungsi).values({ id: this.fungsiId, nama: this.namaFungsi })
    await this.tx.insert(master.masterKegiatan).values({ id: this.kegiatanId, fungsiId: this.fungsiId, nama: 'Susenas' })
    if (!tanpaAkun) this.akunId = await this.akun('AKTIF')
  }

  async akun(status: 'AKTIF' | 'NONAKTIF' | 'DIPUTUS') {
    const [akun] = await this.tx.insert(app.googleDriveAkun).values({
      email: `${randomUUID()}@example.test`, status, refreshTokenEnc: status === 'DIPUTUS' ? null : 'v1:x', dihubungkanOleh: userId,
    }).returning({ id: app.googleDriveAkun.id })
    if (status === 'AKTIF') {
      const { id } = await this.drive.createFolder({ name: 'DMS Kepser', appProperties: {} })
      await this.tx.insert(app.driveFolder).values({
        akunId: akun.id, kunci: 'AKAR', nama: 'DMS Kepser', driveId: id, url: 'https://drive.google.com/akar',
      })
    }
    return akun.id
  }

  async lampiran(nama: string, isi: string | null = `isi ${nama}`): Promise<Lampiran> {
    const url = `${userId}/${randomUUID()}/${randomUUID()}.pdf`
    if (isi !== null) {
      const tujuan = path.join(akarStorage, ...url.split('/'))
      await mkdir(path.dirname(tujuan), { recursive: true })
      await writeFile(tujuan, isi)
    }
    return { nama, url, kelengkapan_id: 'lainnya', uploaded_at: MULAI.toISOString() }
  }

  async dokumen(lampiranUrls: Lampiran[], nilai: NilaiDokumen = {}) {
    const [row] = await this.tx.insert(dokumenSchema.dokumenTransaksi).values({
      judul: 'Translok 2026 Budi', fungsiId: this.fungsiId, kegiatanJenisId: this.kegiatanId, status: 'COMPLETED',
      tahun: 2026, tanggal: '2026-02-10', createdBy: userId, lampiranUrls, ...nilai,
    }).returning({ id: dokumenSchema.dokumenTransaksi.id })
    return row.id
  }

  async komponen() {
    const [row] = await this.tx.insert(master.masterKomponen)
      .values({ kegiatanId: this.kegiatanId, nama: 'Komponen' }).returning({ id: master.masterKomponen.id })
    return row.id
  }

  async ubah(id: string, nilai: NilaiDokumen) {
    await this.tx.update(dokumenSchema.dokumenTransaksi).set(nilai).where(eq(dokumenSchema.dokumenTransaksi.id, id))
  }

  tandai(...dokumenIds: string[]) {
    return tandai.tandaiDokumenBerubah(this.tx, { dokumenIds, now: this.sekarang })
  }

  deps(): DriveRunnerDeps {
    const sambungan = { executor: this.tx, driveUntuk: async () => this.drive }
    return {
      isConfigured: () => true,
      jobs: {
        claim: ({ now }) => jobs.claimNextDriveJob({ now, executor: this.tx }),
        complete: (id, input) => jobs.completeDriveJob(id, { ...input, executor: this.tx }),
        fail: (id, input) => jobs.failDriveJob(id, { ...input, executor: this.tx }),
        nextScheduledAt: () => jobs.nextScheduledAt({ executor: this.tx }),
      },
      handlers: {
        SINKRON_DOKUMEN: sinkronDokumen.buatHandlerSinkronDokumen(sambungan),
        SINKRON_FOLDER: sinkronFolder.buatHandlerSinkronFolder(sambungan),
      },
      tandaiPerluHubungUlang: async () => undefined,
      tandaiTautanGagal: async () => undefined,
      tandaiArsipGagal: id => sinkronDokumen.tandaiArsipGagal(id, this.tx),
    }
  }

  jalankan() {
    return runner.runDriveRunnerOnce({ now: () => this.sekarang, deps: this.deps(), anggaranMs: 60 * MENIT })
  }

  majuMenit(menit: number) {
    this.sekarang = new Date(this.sekarang.getTime() + menit * MENIT)
  }

  /** Semua path di Drive, terurut. */
  isiDrive() {
    const pathDrive = (id: string): string => {
      const objek = this.drive.objects.get(id)!
      return objek.parents[0] ? `${pathDrive(objek.parents[0])}/${objek.name}` : objek.name
    }
    return [...this.drive.objects.keys()].map(pathDrive).sort()
  }

  async arsip(sumberId: string, akunId = this.akunId) {
    const [row] = await this.tx.select().from(app.driveArsipDokumen)
      .where(and(eq(app.driveArsipDokumen.sumberId, sumberId), eq(app.driveArsipDokumen.akunId, akunId)))
    return row
  }

  files(arsipId: string) {
    return this.tx.select().from(app.driveArsipFile)
      .where(eq(app.driveArsipFile.arsipDokumenId, arsipId)).orderBy(asc(app.driveArsipFile.namaFile))
  }

  antrean() {
    return this.tx.select({
      jenis: app.driveJob.jenis, akunId: app.driveJob.akunId, targetId: app.driveJob.targetId, prioritas: app.driveJob.prioritas,
    }).from(app.driveJob).where(eq(app.driveJob.status, 'MENUNGGU'))
  }

  async folder(kunci: string) {
    const [row] = await this.tx.select().from(app.driveFolder)
      .where(and(eq(app.driveFolder.kunci, kunci), eq(app.driveFolder.akunId, this.akunId)))
    return row
  }

  unggahan() {
    return this.drive.calls.filter(call => call.method === 'uploadFile')
  }

  async nonaktifkanAkun() {
    await this.tx.update(app.googleDriveAkun).set({ status: 'NONAKTIF' }).where(eq(app.googleDriveAkun.id, this.akunId))
  }

  get folderPeriode() {
    return `DMS Kepser/Arsip/${this.namaFungsi}/Susenas/2026 Triwulan 1`
  }

  isiFolderPeriode() {
    return this.isiDrive().filter(item => item.startsWith(`${this.folderPeriode}/`))
  }
}

async function uji(run: (d: Dunia) => Promise<void>, { tanpaAkun = false } = {}) {
  await expect(client.db.transaction(async (tx) => {
    await tx.delete(app.driveJob)
    await tx.update(app.googleDriveAkun).set({ status: 'NONAKTIF' }).where(eq(app.googleDriveAkun.status, 'AKTIF'))
    const dunia = new Dunia(tx)
    await dunia.siapkan(tanpaAkun)
    await run(dunia)
    throw new Rollback()
  })).rejects.toBeInstanceOf(Rollback)
}

describe('tandaiDokumenBerubah', () => {
  it('dokumen baru hanya ke akun AKTIF, satu job walau ditandai dua kali', async () => {
    await uji(async (d) => {
      await d.akun('NONAKTIF')
      const id = await d.dokumen([])
      await d.tandai(id)
      await d.tandai(id)
      const arsip = await d.arsip(id)
      expect(arsip.status).toBe('MENUNGGU')
      expect(await d.antrean()).toEqual([
        { jenis: 'SINKRON_DOKUMEN', akunId: d.akunId, targetId: arsip.id, prioritas: 10 },
      ])
    })
  })

  it('tanpa akun AKTIF tidak melakukan apa-apa', async () => {
    await uji(async (d) => {
      await d.tandai(await d.dokumen([]))
      expect(await d.antrean()).toEqual([])
    }, { tanpaAkun: true })
  })

  it.each(['DRAFT', 'IN_PPK_VALIDATION', 'NEED_REVISION', 'DIBATALKAN'])('dokumen %s yang belum pernah diarsipkan dilewati', async (status) => {
    await uji(async (d) => {
      const id = await d.dokumen([], { status })
      await d.tandai(id)
      expect(await d.arsip(id)).toBeUndefined()
      expect(await d.antrean()).toEqual([])
    })
  })

  it('dokumen yang sudah punya baris diantrekan ke semua akun selain DIPUTUS, penghapusan didahulukan', async () => {
    await uji(async (d) => {
      const lama = await d.akun('NONAKTIF')
      const putus = await d.akun('DIPUTUS')
      const id = await d.dokumen([])
      for (const akunId of [d.akunId, lama, putus]) {
        await d.tx.insert(app.driveArsipDokumen).values({ akunId, sumber: 'DOKUMEN', sumberId: id, status: 'LENGKAP' })
      }
      await d.ubah(id, { lampiranDibersihkanAt: MULAI })
      await d.tandai(id)
      const antrean = await d.antrean()
      expect(antrean.map(job => job.akunId).sort()).toEqual([d.akunId, lama].sort())
      expect(antrean.every(job => job.prioritas === 0)).toBe(true)
      expect((await d.arsip(id, putus)).status).toBe('LENGKAP')
    })
  })
})

describe('SINKRON_DOKUMEN: dokumen final', () => {
  it('membuat susunan folder, mengunggah file, dan mencatat link, ukuran, serta md5', async () => {
    await uji(async (d) => {
      const id = await d.dokumen([await d.lampiran('Surat Tugas'), await d.lampiran('Kuitansi.pdf')])
      await d.tandai(id)
      expect(await d.jalankan()).toMatchObject({ selesai: 1, gagal: 0 })

      const dok = `${d.folderPeriode}/2026-02-10 Translok Budi`
      expect(d.isiDrive()).toEqual([
        'DMS Kepser', 'DMS Kepser/Arsip', `DMS Kepser/Arsip/${d.namaFungsi}`, `DMS Kepser/Arsip/${d.namaFungsi}/Susenas`,
        d.folderPeriode, dok, `${dok}/Kuitansi.pdf`, `${dok}/Surat Tugas.pdf`,
      ].sort())
      const arsip = await d.arsip(id)
      const folder = await d.folder(`DOKUMEN:${id}`)
      expect(arsip).toMatchObject({ status: 'LENGKAP', folderId: folder.id })
      expect(folder.url).toBe(`https://drive.google.com/drive/folders/${folder.driveId}`)
      const [kuitansi] = await d.files(arsip.id)
      expect(kuitansi).toMatchObject({
        namaFile: 'Kuitansi.pdf', status: 'TERUNGGAH', contentType: 'application/pdf', ukuran: 16, dicobaPada: null,
        md5: createHash('md5').update('isi Kuitansi.pdf').digest('hex'),
      })
    })
  })

  it('tanpa perubahan tidak memanggil Drive sama sekali', async () => {
    await uji(async (d) => {
      const id = await d.dokumen([await d.lampiran('Surat Tugas')])
      await d.tandai(id)
      await d.jalankan()
      const jumlah = d.drive.calls.length
      await d.tandai(id)
      expect(await d.jalankan()).toMatchObject({ selesai: 1 })
      expect(d.drive.calls).toHaveLength(jumlah)
      expect((await d.arsip(id)).status).toBe('LENGKAP')
    })
  })

  it('dua dokumen bernama sama mendapat (2) yang tidak berubah lagi; folder bersama hanya satu', async () => {
    await uji(async (d) => {
      const a = await d.dokumen([])
      const b = await d.dokumen([])
      await d.tandai(a, b)
      await d.jalankan()
      const harapan = [`${d.folderPeriode}/2026-02-10 Translok Budi`, `${d.folderPeriode}/2026-02-10 Translok Budi (2)`]
      expect(d.isiFolderPeriode()).toEqual(harapan)
      await d.tandai(a, b)
      await d.jalankan()
      expect(d.isiFolderPeriode()).toEqual(harapan)
    })
  })

  it('file hilang atau lebih dari 5 MB menjadi TIDAK_TERSEDIA tanpa menggagalkan yang lain', async () => {
    await uji(async (d) => {
      const id = await d.dokumen([
        await d.lampiran('A Hilang', null), await d.lampiran('B Besar', 'x'.repeat(5 * 1024 * 1024 + 1)), await d.lampiran('C Ada'),
      ])
      await d.tandai(id)
      await d.jalankan()
      const arsip = await d.arsip(id)
      expect(arsip.status).toBe('LENGKAP')
      expect((await d.files(arsip.id)).map(file => file.status)).toEqual(['TIDAK_TERSEDIA', 'TIDAK_TERSEDIA', 'TERUNGGAH'])
    })
  })

  it('isi diganti: file lama dihapus, yang baru diunggah, link folder tetap', async () => {
    await uji(async (d) => {
      const tetap = await d.lampiran('Surat Tugas')
      const id = await d.dokumen([tetap, await d.lampiran('Kuitansi', 'lama')], { status: 'TERSIMPAN' })
      await d.tandai(id)
      await d.jalankan()
      const sebelum = await d.folder(`DOKUMEN:${id}`)

      await d.ubah(id, { lampiranUrls: [{ ...tetap, nama: 'Surat Tugas Baru' }, await d.lampiran('Kuitansi', 'baru')] })
      await d.tandai(id)
      await d.jalankan()
      const sesudah = await d.folder(`DOKUMEN:${id}`)
      expect(sesudah).toMatchObject({ driveId: sebelum.driveId, url: sebelum.url })
      expect(d.drive.listChildren(sesudah.driveId!).map(objek => [objek.name, objek.content]).sort())
        .toEqual([['Kuitansi.pdf', 'baru'], ['Surat Tugas Baru.pdf', 'isi Surat Tugas']])
    })
  })

  it('pindah triwulan: folder yang sama dipindah, link tetap', async () => {
    await uji(async (d) => {
      const id = await d.dokumen([await d.lampiran('Surat Tugas')])
      await d.tandai(id)
      await d.jalankan()
      const sebelum = await d.folder(`DOKUMEN:${id}`)
      await d.ubah(id, { tanggal: '2026-05-02' })
      await d.tandai(id)
      await d.jalankan()
      expect((await d.folder(`DOKUMEN:${id}`)).driveId).toBe(sebelum.driveId)
      expect(d.isiDrive()).toContain(
        `DMS Kepser/Arsip/${d.namaFungsi}/Susenas/2026 Triwulan 2/2026-05-02 Translok Budi/Surat Tugas.pdf`,
      )
      expect(d.isiFolderPeriode()).toEqual([])
    })
  })

  it('dikembalikan saat diunggah: file berikutnya tidak diunggah dan yang sudah naik dihapus', async () => {
    await uji(async (d) => {
      const id = await d.dokumen([await d.lampiran('A'), await d.lampiran('B')])
      await d.tandai(id)
      const unggah = d.drive.uploadFile.bind(d.drive)
      d.drive.uploadFile = async (input) => {
        const hasil = await unggah(input)
        await d.ubah(id, { status: 'NEED_REVISION' })
        await d.tandai(id)
        return hasil
      }
      await d.jalankan()
      expect(d.unggahan()).toHaveLength(1)
      expect((await d.arsip(id)).status).toBe('KOSONG')
      expect(d.drive.listChildren((await d.folder(`DOKUMEN:${id}`)).driveId!)).toEqual([])
    })
  })

  it.each(['createFolder', 'uploadFile'] as const)('respons %s hilang: percobaan ulang menemukan objeknya, tidak membuat dua', async (method) => {
    await uji(async (d) => {
      const id = await d.dokumen([await d.lampiran('Surat Tugas')])
      await d.tandai(id)
      d.drive.failNext(method, 'SEMENTARA', { simpanObjek: true })
      expect(await d.jalankan()).toMatchObject({ dijeda: 1, selesai: 0 })
      for (let i = 0; i < 3; i += 1) {
        d.majuMenit(1)
        await d.jalankan()
      }
      expect((await d.arsip(id)).status).toBe('LENGKAP')
      const isi = d.isiDrive()
      expect(new Set(isi).size).toBe(isi.length)
      expect(isi).toHaveLength(7)
    })
  })

  it('folder bersama yang sedang dibuat proses lain ditunggu tanpa menambah percobaan', async () => {
    await uji(async (d) => {
      const id = await d.dokumen([])
      const akar = await d.folder('AKAR')
      await d.tx.insert(app.driveFolder).values({ akunId: d.akunId, kunci: 'ARSIP', indukId: akar.id, nama: 'Arsip', dicobaPada: d.sekarang })
      await d.tandai(id)
      expect(await d.jalankan()).toMatchObject({ dijeda: 1, gagal: 0 })
      expect(d.isiDrive()).toEqual(['DMS Kepser'])
      const [job] = await d.tx.select().from(app.driveJob)
      expect(job).toMatchObject({ status: 'MENUNGGU', percobaan: 0 })
      d.majuMenit(2)
      expect(await d.jalankan()).toMatchObject({ selesai: 1 })
    })
  })

  it('folder dokumen hilang permanen: dibuat ulang beserta isinya dan ditandai', async () => {
    await uji(async (d) => {
      const id = await d.dokumen([await d.lampiran('Surat Tugas')])
      await d.tandai(id)
      await d.jalankan()
      const lama = await d.folder(`DOKUMEN:${id}`)
      d.drive.deleteObject(lama.driveId!)
      await d.ubah(id, { tanggal: '2026-02-11' })
      await d.tandai(id)
      expect(await d.jalankan()).toMatchObject({ selesai: 1 })
      const baru = await d.folder(`DOKUMEN:${id}`)
      expect(baru.driveId).not.toBe(lama.driveId)
      expect(baru.dibuatUlangPada).toEqual(d.sekarang)
      expect(d.drive.listChildren(baru.driveId!).map(objek => objek.name)).toEqual(['Surat Tugas.pdf'])
    })
  })

  it('satu file hilang permanen di Drive saat namanya diganti: hanya file itu yang diunggah ulang', async () => {
    await uji(async (d) => {
      const lampiran = await d.lampiran('A')
      const id = await d.dokumen([lampiran, await d.lampiran('B')])
      await d.tandai(id)
      await d.jalankan()
      const arsip = await d.arsip(id)
      d.drive.deleteObject((await d.files(arsip.id))[0].driveFileId!)
      await d.ubah(id, { lampiranUrls: [{ ...lampiran, nama: 'A Baru' }] })
      await d.tandai(id)
      expect(await d.jalankan()).toMatchObject({ selesai: 1 })
      expect(d.drive.listChildren((await d.folder(`DOKUMEN:${id}`)).driveId!).map(objek => objek.name)).toEqual(['A Baru.pdf'])
      expect(d.unggahan()).toHaveLength(3)
    })
  })

  it('folder bersama hilang permanen: gagal, tidak dibuat ulang diam-diam', async () => {
    await uji(async (d) => {
      const a = await d.dokumen([await d.lampiran('A')])
      await d.tandai(a)
      await d.jalankan()
      d.drive.deleteObject((await d.folder('ARSIP')).driveId!)
      await d.ubah(a, { tanggal: '2026-02-11' })
      const b = await d.dokumen([])
      await d.tandai(a, b)
      expect(await d.jalankan()).toMatchObject({ gagal: 2, selesai: 0 })
      expect(d.isiDrive()).toEqual(['DMS Kepser'])
      expect((await d.arsip(b)).status).toBe('GAGAL')
      expect((await d.folder(`DOKUMEN:${a}`)).driveId).not.toBeNull()
    })
  })

  it('job panjang berhenti setelah 60 detik lalu dilanjutkan', async () => {
    await uji(async (d) => {
      const id = await d.dokumen([await d.lampiran('A'), await d.lampiran('B'), await d.lampiran('C')])
      await d.tandai(id)
      const unggah = d.drive.uploadFile.bind(d.drive)
      d.drive.uploadFile = async (input) => {
        d.majuMenit(1)
        return unggah(input)
      }
      expect(await d.jalankan()).toMatchObject({ dijeda: 2, selesai: 1, gagal: 0 })
      const arsip = await d.arsip(id)
      expect(arsip.status).toBe('LENGKAP')
      expect((await d.files(arsip.id)).map(file => file.status)).toEqual(['TERUNGGAH', 'TERUNGGAH', 'TERUNGGAH'])
    })
  })
})

describe('SINKRON_DOKUMEN: dikembalikan atau tidak ada lagi', () => {
  it('dikembalikan lalu dikirim ulang: file dihapus, folder dan linknya tetap', async () => {
    await uji(async (d) => {
      const id = await d.dokumen([await d.lampiran('A')], { jalur: 'KETUA_TIM', judul: 'Honor', isNonMaterial: false, komponenId: await d.komponen() })
      await d.tandai(id)
      await d.jalankan()
      const folder = await d.folder(`DOKUMEN:${id}`)

      await d.ubah(id, { status: 'NEED_REVISION' })
      await d.tandai(id)
      await d.jalankan()
      const arsip = await d.arsip(id)
      expect(arsip.status).toBe('KOSONG')
      expect(await d.files(arsip.id)).toEqual([])
      expect(d.drive.listChildren(folder.driveId!)).toEqual([])

      await d.ubah(id, { status: 'COMPLETED', lampiranUrls: [await d.lampiran('B')] })
      await d.tandai(id)
      await d.jalankan()
      expect((await d.folder(`DOKUMEN:${id}`)).driveId).toBe(folder.driveId)
      expect(d.drive.listChildren(folder.driveId!).map(objek => objek.name)).toEqual(['B.pdf'])
    })
  })

  it.each([
    ['DIBERSIHKAN', { lampiranDibersihkanAt: MULAI }],
    ['DIBATALKAN', { status: 'DIBATALKAN', lampiranDibersihkanAt: MULAI }],
    ['DIHAPUS', null],
  ])('%s: folder dihapus permanen dan diaudit sekali', async (alasan, perubahan) => {
    await uji(async (d) => {
      const id = await d.dokumen([await d.lampiran('A')])
      await d.tandai(id)
      await d.jalankan()
      if (perubahan) await d.ubah(id, perubahan)
      else await d.tx.delete(dokumenSchema.dokumenTransaksi).where(eq(dokumenSchema.dokumenTransaksi.id, id))

      for (let i = 0; i < 2; i += 1) {
        await d.tandai(id)
        expect(await d.jalankan()).toMatchObject({ selesai: 1 })
      }
      const arsip = await d.arsip(id)
      expect(arsip).toMatchObject({ status: 'DIHAPUS', alasanHapus: alasan, folderId: null })
      expect(await d.files(arsip.id)).toEqual([])
      expect(await d.folder(`DOKUMEN:${id}`)).toBeUndefined()
      expect(d.isiFolderPeriode()).toEqual([])
      const catatan = await d.tx.select().from(audit.auditLog)
        .where(and(eq(audit.auditLog.entityId, id), eq(audit.auditLog.aksi, 'DRIVE_ARSIP_DIHAPUS')))
      expect(catatan).toHaveLength(1)
      expect(catatan[0]).toMatchObject({ entityType: 'DOKUMEN', actorUserId: null, metadataSnapshot: { sumber: 'DOKUMEN', alasan } })
    })
  })

  it('folder yang sudah hilang di Drive dianggap terhapus; galat sementara dicoba lagi', async () => {
    await uji(async (d) => {
      const id = await d.dokumen([])
      await d.tandai(id)
      await d.jalankan()
      d.drive.deleteObject((await d.folder(`DOKUMEN:${id}`)).driveId!)
      await d.ubah(id, { lampiranDibersihkanAt: MULAI })
      await d.tandai(id)
      d.drive.failNext('deleteFile', 'SEMENTARA')
      expect(await d.jalankan()).toMatchObject({ dijeda: 1 })
      d.majuMenit(1)
      expect(await d.jalankan()).toMatchObject({ selesai: 1 })
      expect((await d.arsip(id)).status).toBe('DIHAPUS')
    })
  })

  it('respons pembuatan folder hilang lalu dokumen dibersihkan: foldernya tetap dicari dan dihapus', async () => {
    await uji(async (d) => {
      const id = await d.dokumen([await d.lampiran('A')])
      await d.tandai(id)
      const buat = d.drive.createFolder.bind(d.drive)
      d.drive.createFolder = async (input) => {
        const hasil = await buat(input)
        if (input.name.startsWith('2026-02-10')) throw new DriveApiError('SEMENTARA')
        return hasil
      }
      await d.jalankan()
      expect(d.isiFolderPeriode()).toHaveLength(1)
      await d.ubah(id, { lampiranDibersihkanAt: MULAI })
      await d.tandai(id)
      await d.jalankan()
      expect(d.isiFolderPeriode()).toEqual([])
    })
  })

  it('shortcut tautan yang menunjuk dokumen itu ikut dihapus dan itemnya DILEWATI', async () => {
    await uji(async (d) => {
      const id = await d.dokumen([])
      await d.tandai(id)
      await d.jalankan()
      const arsip = await d.arsip(id)
      const target = (await d.folder(`DOKUMEN:${id}`)).driveId!
      const { id: shortcut } = await d.drive.createShortcut({
        name: 'Pintasan', parentId: (await d.folder('AKAR')).driveId!, targetId: target, appProperties: {},
      })
      const [tautan] = await d.tx.insert(app.laporanTautan).values({
        token: randomUUID(), sumber: 'LAPORAN_SAYA', akses: 'DRIVE', judul: 'Uji', createdBy: userId, driveAkunId: d.akunId, driveStatus: 'SIAP',
      }).returning({ id: app.laporanTautan.id })
      await d.tx.insert(app.laporanTautanItem).values({
        tautanId: tautan.id, arsipDokumenId: arsip.id, shortcutDriveId: shortcut, targetDriveId: target, status: 'SIAP', urutan: 1,
      })
      await d.ubah(id, { lampiranDibersihkanAt: MULAI })
      await d.tandai(id)
      await d.jalankan()
      expect(d.drive.objects.has(shortcut)).toBe(false)
      const [item] = await d.tx.select().from(app.laporanTautanItem).where(eq(app.laporanTautanItem.tautanId, tautan.id))
      expect(item).toMatchObject({ status: 'DILEWATI', alasan: 'DIBERSIHKAN', shortcutDriveId: null })
    })
  })
})

describe('akun NONAKTIF dan DIPUTUS', () => {
  it('NONAKTIF hanya menerima penghapusan: file lama dibuang, yang baru tidak diunggah', async () => {
    await uji(async (d) => {
      const id = await d.dokumen([await d.lampiran('Lama')], { status: 'TERSIMPAN' })
      await d.tandai(id)
      await d.jalankan()
      await d.nonaktifkanAkun()
      await d.ubah(id, { lampiranUrls: [await d.lampiran('Baru')] })
      await d.tandai(id)
      await d.jalankan()
      expect((await d.arsip(id)).status).toBe('MENUNGGU')
      expect(d.unggahan()).toHaveLength(1)
      const folder = await d.folder(`DOKUMEN:${id}`)
      expect(d.drive.listChildren(folder.driveId!)).toEqual([])

      await d.ubah(id, { lampiranDibersihkanAt: MULAI })
      await d.tandai(id)
      await d.jalankan()
      expect((await d.arsip(id)).status).toBe('DIHAPUS')
      expect(d.drive.objects.has(folder.driveId!)).toBe(false)
    })
  })

  it('DIPUTUS setelah diantrekan: job GAGAL AKUN_DIPUTUS tanpa menyentuh Drive', async () => {
    await uji(async (d) => {
      const id = await d.dokumen([])
      await d.tandai(id)
      const jumlah = d.drive.calls.length
      await d.tx.update(app.googleDriveAkun).set({ status: 'DIPUTUS', refreshTokenEnc: null }).where(eq(app.googleDriveAkun.id, d.akunId))
      expect(await d.jalankan()).toMatchObject({ gagal: 1 })
      expect(d.drive.calls).toHaveLength(jumlah)
      const [job] = await d.tx.select().from(app.driveJob)
      expect(job.galatKategori).toBe('AKUN_DIPUTUS')
    })
  })
})

describe('dokumen Kepala Sub Bagian Umum dan pemusnahan berkas', () => {
  it('diarsipkan dengan nama lampirannya; seluruh isi berkas dihapus saat dimusnahkan', async () => {
    await uji(async (d) => {
      const komponenId = await d.komponen()
      const [klasifikasi] = await d.tx.insert(arsipSchema.masterKlasifikasiArsip)
        .values({ kode: randomUUID(), nama: `LS ${randomUUID()}` }).returning({ id: arsipSchema.masterKlasifikasiArsip.id })
      const [manual] = await d.tx.insert(arsipSchema.manualArsip).values({
        nama: 'Kontrak Sewa', tanggal: '2026-02-10', keterangan: '-', fungsiId: d.fungsiId, kegiatanId: d.kegiatanId,
        komponenId, klasifikasiId: klasifikasi.id, createdBy: userId,
      }).returning({ id: arsipSchema.manualArsip.id })
      const file = await d.lampiran('x', 'isi kontrak')
      await d.tx.insert(arsipSchema.manualArsipAttachment).values({
        manualArsipId: manual.id, logicalPath: file.url, originalFilename: 'scan.pdf', judulLampiran: 'Kontrak',
        contentType: 'application/pdf', sizeBytes: 11, createdBy: userId,
      })
      const [berkas] = await d.tx.insert(arsipSchema.berkasArsip).values({
        klasifikasiId: klasifikasi.id, klasifikasiNamaSnapshot: 'LS', tahunAnggaran: 2026, statusBerkas: 'CLOSED',
        statusArsip: 'USUL_MUSNAH', nomorSpm: '1', createdBy: userId, closedBy: userId, closedAt: MULAI,
      }).returning({ id: arsipSchema.berkasArsip.id })
      const dokumenId = await d.dokumen([await d.lampiran('A')])
      await d.tx.insert(arsipSchema.berkasArsipItem).values([
        { berkasId: berkas.id, sourceType: 'MANUAL', manualArsipId: manual.id, addedBy: userId },
        { berkasId: berkas.id, sourceType: 'WORKFLOW', dokumenId, addedBy: userId },
      ])

      await tandai.tandaiDokumenBerubah(d.tx, { dokumenIds: [dokumenId], manualArsipIds: [manual.id], now: d.sekarang })
      await d.jalankan()
      expect(d.isiDrive()).toContain(`${d.folderPeriode}/2026-02-10 Kontrak Sewa/Kontrak.pdf`)

      const layanan = await import('#/lib/archive/berkas-arsip-service')
      await layanan.transitionBerkasArchiveStatus(
        { berkasId: berkas.id, actorUserId: userId, action: 'approve_destruction' },
        { repository: layanan.createBerkasArsipRepositoryForExecutor(d.tx) },
      )
      expect((await d.antrean()).map(job => job.prioritas)).toEqual([0, 0])
      d.majuMenit(60 * 24 * 365)
      await d.jalankan()
      expect(d.isiFolderPeriode()).toEqual([])
      expect(await d.arsip(manual.id)).toMatchObject({ status: 'DIHAPUS', alasanHapus: 'DIMUSNAHKAN' })
      expect(await d.arsip(dokumenId)).toMatchObject({ status: 'DIHAPUS', alasanHapus: 'DIMUSNAHKAN' })
    })
  })
})

describe('SINKRON_FOLDER', () => {
  it('nama fungsi dan kegiatan yang diganti ADMIN mengganti nama folder yang sama', async () => {
    await uji(async (d) => {
      await d.tandai(await d.dokumen([]))
      await d.jalankan()
      const fungsi = await d.folder(`FUNGSI:${d.fungsiId}`)
      const namaBaru = `Baru ${d.fungsiId.slice(0, 8)}`
      await d.tx.update(master.masterFungsi).set({ nama: namaBaru }).where(eq(master.masterFungsi.id, d.fungsiId))
      await d.tx.update(master.masterKegiatan).set({ nama: 'Sakernas' }).where(eq(master.masterKegiatan.id, d.kegiatanId))
      await tandai.tandaiFolderBergantiNama(d.tx, { jenis: 'FUNGSI', id: d.fungsiId, now: d.sekarang })
      await tandai.tandaiFolderBergantiNama(d.tx, { jenis: 'KEGIATAN', id: d.kegiatanId, now: d.sekarang })
      expect((await d.antrean()).map(job => job.jenis)).toEqual(['SINKRON_FOLDER', 'SINKRON_FOLDER'])
      expect(await d.jalankan()).toMatchObject({ selesai: 2, gagal: 0 })
      expect(d.drive.objects.get(fungsi.driveId!)!.name).toBe(namaBaru)
      expect(d.isiDrive()).toContain(`DMS Kepser/Arsip/${namaBaru}/Sakernas/2026 Triwulan 1/2026-02-10 Translok Budi`)
      expect(await d.folder(`FUNGSI:${d.fungsiId}`)).toMatchObject({ nama: namaBaru, selaras: true })
    })
  })

  it('akun NONAKTIF tidak diantrekan, tetapi foldernya ditandai belum selaras', async () => {
    await uji(async (d) => {
      await d.tandai(await d.dokumen([]))
      await d.jalankan()
      await d.nonaktifkanAkun()
      await tandai.tandaiFolderBergantiNama(d.tx, { jenis: 'FUNGSI', id: d.fungsiId, now: d.sekarang })
      expect(await d.antrean()).toEqual([])
      expect((await d.folder(`FUNGSI:${d.fungsiId}`)).selaras).toBe(false)
    })
  })
})
