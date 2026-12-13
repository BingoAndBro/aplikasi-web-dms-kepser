// Integration test titik pemicu arsip Google Drive, lewat rute API aslinya dan PostgreSQL asli.
// Untuk setiap aksi: antrean lahir di transaksi yang sama, hilang bila transaksinya batal, dan
// aksinya tetap berhasil tanpa akun Drive. Semua baris uji di-ROLLBACK; Google tidak dipanggil.
import { randomUUID } from 'node:crypto'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { and, eq } from 'drizzle-orm'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

const holder = vi.hoisted(() => ({ tx: null as unknown, userId: '', peran: [] as string[], picu: 0 }))

vi.mock('#/db/client', async (importOriginal) => {
  const actual = await importOriginal<typeof import('#/db/client')>()
  return {
    ...actual,
    get db() {
      return holder.tx ?? actual.db
    },
  }
})
vi.mock('#/lib/auth/local-server-auth', async (importOriginal) => ({
  ...await importOriginal<typeof import('#/lib/auth/local-server-auth')>(),
  getLocalServerSession: async () => ({
    userId: holder.userId,
    sessionId: 'sesi',
    user: { id: holder.userId, username: 'uji', displayName: 'Uji' },
    roles: holder.peran,
    activeRole: holder.peran[0],
  }),
}))
vi.mock('#/lib/google-drive/runner', () => ({ triggerDriveRunner: () => { holder.picu += 1 } }))

type ClientModule = typeof import('#/db/client')
type Tx = Parameters<Parameters<ClientModule['db']['transaction']>[0]>[0]
type Handler = (args: { request: Request; params: Record<string, string> }) => Promise<Response>
type Lampiran = { nama: string; url: string; kelengkapan_id: string; uploaded_at: string }

class Rollback extends Error {}

let client: ClientModule
let app: typeof import('#/db/schema/app')
let arsip: typeof import('#/db/schema/arsip')
let dokumenSchema: typeof import('#/db/schema/dokumen')
let auth: typeof import('#/db/schema/auth')
let master: typeof import('#/db/schema/master')
let akarStorage: string
let akarLama: string | undefined

beforeAll(async () => {
  client = await import('#/db/client')
  app = await import('#/db/schema/app')
  arsip = await import('#/db/schema/arsip')
  dokumenSchema = await import('#/db/schema/dokumen')
  auth = await import('#/db/schema/auth')
  master = await import('#/db/schema/master')
  holder.userId = (await client.pool.query<{ id: string }>('select id from auth.users order by created_at limit 1')).rows[0].id
})

afterAll(async () => {
  await client.pool.end()
})

beforeEach(async () => {
  holder.picu = 0
  akarLama = process.env.DMS_LOCAL_STORAGE_ROOT
  akarStorage = await mkdtemp(path.join(tmpdir(), 'dms-pemicu-'))
  process.env.DMS_LOCAL_STORAGE_ROOT = akarStorage
  vi.spyOn(console, 'error').mockImplementation(() => undefined)
})

afterEach(async () => {
  vi.restoreAllMocks()
  if (akarLama === undefined) delete process.env.DMS_LOCAL_STORAGE_ROOT
  else process.env.DMS_LOCAL_STORAGE_ROOT = akarLama
  await rm(akarStorage, { recursive: true, force: true })
})

class Dunia {
  akunId = ''
  readonly fungsiId = randomUUID()
  readonly kegiatanId = randomUUID()
  readonly komponenId = randomUUID()
  readonly klasifikasiId = randomUUID()
  constructor(readonly tx: Tx) {}

  async siapkan(denganAkun: boolean) {
    await this.tx.insert(master.masterFungsi).values({ id: this.fungsiId, nama: `Fungsi ${this.fungsiId}` })
    await this.tx.insert(master.masterKegiatan).values({ id: this.kegiatanId, fungsiId: this.fungsiId, nama: 'Susenas' })
    await this.tx.insert(master.masterKomponen).values({ id: this.komponenId, kegiatanId: this.kegiatanId, nama: 'Komponen' })
    await this.tx.insert(master.ketuaTimAssignments).values({ userId: holder.userId, kegiatanId: this.kegiatanId })
    await this.tx.insert(arsip.masterKlasifikasiArsip).values({
      id: this.klasifikasiId, kode: this.klasifikasiId, nama: `LS ${this.klasifikasiId}`,
    })
    if (!denganAkun) return
    const [akun] = await this.tx.insert(app.googleDriveAkun).values({
      email: `${randomUUID()}@example.test`, status: 'AKTIF', refreshTokenEnc: 'v1:x', dihubungkanOleh: holder.userId,
    }).returning({ id: app.googleDriveAkun.id })
    this.akunId = akun.id
  }

  async tulisFile(url: string) {
    const tujuan = path.join(akarStorage, ...url.split('/'))
    await mkdir(path.dirname(tujuan), { recursive: true })
    await writeFile(tujuan, '%PDF-1.4 uji')
  }

  /** File yang baru diunggah, belum dimiliki dokumen mana pun. */
  async tertunda(): Promise<Lampiran> {
    const id = randomUUID()
    const url = `${holder.userId}/user-custom-${id}_1778064971564_Kuitansi.pdf`
    await this.tulisFile(url)
    return { nama: 'Kuitansi', url, kelengkapan_id: `user-custom-${id}`, uploaded_at: '2026-12-01T00:00:00.000Z' }
  }

  async dokumen(nilai: Partial<(typeof dokumenSchema.dokumenTransaksi)['$inferInsert']>) {
    const id = randomUUID()
    const url = `${holder.userId}/${id}/${randomUUID()}_Kuitansi.pdf`
    await this.tulisFile(url)
    await this.tx.insert(dokumenSchema.dokumenTransaksi).values({
      id, judul: 'Translok 2026 Uji', namaDokumen: 'Translok', fungsiId: this.fungsiId, kegiatanJenisId: this.kegiatanId,
      komponenId: this.komponenId, status: 'COMPLETED', tahun: 2026, tanggal: '2026-02-10', createdBy: holder.userId,
      isNonMaterial: false, lampiranUrls: [{ nama: 'Kuitansi', url, kelengkapan_id: 'lainnya', uploaded_at: '2026-02-10T00:00:00.000Z' }],
      ...nilai,
    })
    return id
  }

  nonMaterial() {
    return this.dokumen({ status: 'TERSIMPAN', isNonMaterial: true, komponenId: null })
  }

  async manual() {
    const [row] = await this.tx.insert(arsip.manualArsip).values({
      nama: 'Kontrak', tanggal: '2026-02-10', keterangan: '-', fungsiId: this.fungsiId, kegiatanId: this.kegiatanId,
      komponenId: this.komponenId, klasifikasiId: this.klasifikasiId, createdBy: holder.userId,
    }).returning({ id: arsip.manualArsip.id })
    return row.id
  }

  async berkas(status: 'AKTIF' | 'USUL_MUSNAH', isi: { dokumenId?: string; manualArsipId?: string }[]) {
    const [berkas] = await this.tx.insert(arsip.berkasArsip).values({
      klasifikasiId: this.klasifikasiId, klasifikasiNamaSnapshot: 'LS', tahunAnggaran: 2026, statusBerkas: 'CLOSED',
      statusArsip: status, nomorSpm: '1', createdBy: holder.userId, closedBy: holder.userId, closedAt: new Date(),
    }).returning({ id: arsip.berkasArsip.id })
    await this.tx.insert(arsip.berkasArsipItem).values(isi.map(item => ({
      berkasId: berkas.id, sourceType: item.dokumenId ? 'WORKFLOW' as const : 'MANUAL' as const, addedBy: holder.userId, ...item,
    })))
    return berkas.id
  }

  isianKasubag() {
    return {
      nama: 'Kontrak Sewa', tanggal: '2026-02-10', keterangan: 'Sewa kendaraan', fungsi_id: this.fungsiId,
      kegiatan_id: this.kegiatanId, komponen_id: this.komponenId, klasifikasi_id: this.klasifikasiId,
      tahun_anggaran: 2026, retensi_aktif: null, retensi_inaktif: null, nominal_realisasi: 1000,
    }
  }

  /** Dokumen ini sudah ada di arsip Drive. */
  async sudahDiarsipkan(sumberId: string, sumber: 'DOKUMEN' | 'MANUAL_ARSIP' = 'DOKUMEN') {
    if (!this.akunId) return
    await this.tx.insert(app.driveArsipDokumen).values({ akunId: this.akunId, sumber, sumberId, status: 'LENGKAP' })
  }

  /** Pegawai lain yang emailnya terdaftar di arsip. */
  async pegawai({ aktif = true } = {}) {
    await this.folder('AKAR')
    const [user] = await this.tx.insert(auth.users)
      .values({ username: `u${randomUUID().slice(0, 12)}`, passwordHash: 'x', isActive: aktif }).returning({ id: auth.users.id })
    const [role] = await this.tx.select({ id: auth.roles.id }).from(auth.roles).where(eq(auth.roles.nama, 'PEGAWAI'))
    await this.tx.insert(auth.userRoles).values({ userId: user.id, roleId: role.id })
    await this.tx.insert(app.driveAksesPegawai).values({ userId: user.id, email: `${user.id}@contoh.test` })
    return user.id
  }

  async folder(kunci: string) {
    if (!this.akunId) return
    await this.tx.insert(app.driveFolder).values({ akunId: this.akunId, kunci, nama: 'Lama', driveId: randomUUID() })
  }

  /** Antrean, dengan target sudah diterjemahkan menjadi `<sumber>:<id>` atau kunci folder. */
  async antrean() {
    const rows = await this.tx.select({
      jenis: app.driveJob.jenis,
      prioritas: app.driveJob.prioritas,
      sumber: app.driveArsipDokumen.sumber,
      sumberId: app.driveArsipDokumen.sumberId,
      kunci: app.driveFolder.kunci,
    }).from(app.driveJob)
      .leftJoin(app.driveArsipDokumen, eq(app.driveArsipDokumen.id, app.driveJob.targetId))
      .leftJoin(app.driveFolder, eq(app.driveFolder.id, app.driveJob.targetId))
      .where(and(eq(app.driveJob.status, 'MENUNGGU'), eq(app.driveJob.akunId, this.akunId)))
    return rows.map(row => ({
      jenis: row.jenis, prioritas: row.prioritas, target: row.kunci ?? `${row.sumber}:${row.sumberId}`,
    })).sort((a, b) => a.target.localeCompare(b.target))
  }
}

async function panggil(modul: Promise<{ Route: unknown }>, method: string, body?: unknown, id = '') {
  const route = (await modul).Route as { options: { server: { handlers: Record<string, Handler> } } }
  return route.options.server.handlers[method]({
    params: { id },
    request: new Request('http://localhost/api/uji', {
      method,
      headers: { 'Content-Type': 'application/json', Origin: 'http://localhost' },
      body: body === undefined ? undefined : JSON.stringify(body),
    }),
  })
}

type Aksi = {
  nama: string
  peran: string
  /** Menyiapkan data, lalu mengembalikan permintaannya dan antrean yang diharapkan. */
  siapkan: (d: Dunia) => Promise<{ kirim: () => Promise<Response>; harapan: (hasil: any) => string[] }>
  /** 10 = diunggah, 0 = dihapus atau dicabut, 20 = ganti nama folder, 5 = memberi akses. */
  prioritas: 10 | 0 | 20 | 5
  jenis?: string
}

const PERBAIKAN = {
  namaDokumen: 'Honor', tanggal: '2026-03-09', nominalRealisasi: 1000, keterangan: 'Dibayar langsung di lapangan.',
}

const AKSI: Aksi[] = [
  {
    nama: 'PPSPM menyetujui', peran: 'PPSPM', prioritas: 10,
    siapkan: async (d) => {
      const id = await d.dokumen({ status: 'IN_PPSPM_APPROVAL', currentStep: 'PPSPM' })
      return {
        kirim: () => panggil(import('#/routes/api/ppspm/dokumen/$id/approve'), 'POST', {}, id),
        harapan: () => [`DOKUMEN:${id}`],
      }
    },
  },
  {
    nama: 'pegawai menyimpan dokumen non-material', peran: 'PEGAWAI', prioritas: 10,
    siapkan: async (d) => {
      const body = {
        fungsiId: d.fungsiId, kegiatanJenisId: d.kegiatanId, isKetuaTim: true, tahun: 2026, tanggal: '2026-02-10',
        nominal_realisasi: null, is_non_material: true, namaDokumen: 'Notulen', lampiranUrls: [await d.tertunda()],
      }
      return {
        kirim: () => panggil(import('#/routes/api/dokumen/submit'), 'POST', body),
        harapan: hasil => [`DOKUMEN:${hasil.dokumen.id}`],
      }
    },
  },
  {
    nama: 'PJ Kegiatan menambahkan dokumen', peran: 'PEGAWAI', prioritas: 10,
    siapkan: async (d) => {
      const body = {
        ...PERBAIKAN, fungsiId: d.fungsiId, kegiatanId: d.kegiatanId, komponenId: d.komponenId, lampiranUrls: [await d.tertunda()],
      }
      return {
        kirim: () => panggil(import('#/routes/api/pegawai/penambahan-dokumen'), 'POST', body),
        harapan: hasil => [`DOKUMEN:${hasil.dokumen.id}`],
      }
    },
  },
  {
    nama: 'PJ Kegiatan mengirim ulang', peran: 'PEGAWAI', prioritas: 10,
    siapkan: async (d) => {
      const id = await d.dokumen({ status: 'NEED_REVISION', revisionTarget: 'USER', jalur: 'KETUA_TIM' })
      const body = { ...PERBAIKAN, komponenId: d.komponenId, lampiranUrls: [await d.tertunda()] }
      return {
        kirim: () => panggil(import('#/routes/api/dokumen.$id.submit'), 'POST', body, id),
        harapan: () => [`DOKUMEN:${id}`],
      }
    },
  },
  {
    nama: 'PPK mengembalikan dokumen PJ Kegiatan', peran: 'PPK', prioritas: 0,
    siapkan: async (d) => {
      const id = await d.dokumen({ jalur: 'KETUA_TIM' })
      await d.sudahDiarsipkan(id)
      return {
        kirim: () => panggil(import('#/routes/api/ppk/dokumen/$id/kembalikan-ketua-tim'), 'POST', { catatan: 'Lampiran kurang jelas' }, id),
        harapan: () => [`DOKUMEN:${id}`],
      }
    },
  },
  {
    nama: 'pegawai mengedit dokumen non-material', peran: 'PEGAWAI', prioritas: 10,
    siapkan: async (d) => {
      const id = await d.nonMaterial()
      return {
        kirim: () => panggil(import('#/routes/api/dokumen.$id'), 'PATCH', { namaDokumen: 'Nama Baru' }, id),
        harapan: () => [`DOKUMEN:${id}`],
      }
    },
  },
  {
    nama: 'pegawai menghapus permanen dokumen non-material', peran: 'PEGAWAI', prioritas: 0,
    siapkan: async (d) => {
      const id = await d.nonMaterial()
      await d.sudahDiarsipkan(id)
      return {
        kirim: () => panggil(import('#/routes/api/dokumen.$id'), 'DELETE', undefined, id),
        harapan: () => [`DOKUMEN:${id}`],
      }
    },
  },
  ...([true, false].map((adaLampiran): Aksi => ({
    nama: `pegawai membatalkan dokumen ${adaLampiran ? 'berlampiran' : 'tanpa lampiran'}`, peran: 'PEGAWAI', prioritas: 0,
    siapkan: async (d) => {
      const id = await d.dokumen({
        status: 'NEED_REVISION', revisionTarget: 'USER', jalur: 'KETUA_TIM', ...(adaLampiran ? {} : { lampiranUrls: [] }),
      })
      await d.sudahDiarsipkan(id)
      return {
        kirim: () => panggil(import('#/routes/api/dokumen.$id.batalkan'), 'POST', { alasan: 'Salah memilih kegiatan' }, id),
        harapan: () => [`DOKUMEN:${id}`],
      }
    },
  }))),
  {
    nama: 'PJ Kegiatan membersihkan dokumen', peran: 'PEGAWAI', prioritas: 0,
    siapkan: async (d) => {
      const ids = [await d.nonMaterial(), await d.nonMaterial()]
      for (const id of ids) await d.sudahDiarsipkan(id)
      return {
        kirim: () => panggil(import('#/routes/api/pembersihan-dokumen.bersihkan'), 'POST', { dokumen_ids: ids, confirmation: 'BERSIHKAN' }),
        harapan: () => ids.map(id => `DOKUMEN:${id}`).sort(),
      }
    },
  },
  {
    nama: 'Kasubag menambahkan dokumen', peran: 'KEPALA_SUB_BAGIAN_UMUM', prioritas: 10,
    siapkan: async (d) => {
      const body = { ...d.isianKasubag(), attachments: [{ url: (await d.tertunda()).url, judul_lampiran: 'Kontrak' }] }
      return {
        kirim: () => panggil(import('#/routes/api/kasubag/manual-arsip/index'), 'POST', body),
        harapan: hasil => [`MANUAL_ARSIP:${hasil.manual_arsip.id}`],
      }
    },
  },
  {
    nama: 'Kasubag mengedit dokumennya', peran: 'KEPALA_SUB_BAGIAN_UMUM', prioritas: 10,
    siapkan: async (d) => {
      const id = await d.manual()
      await d.berkas('AKTIF', [{ manualArsipId: id }])
      return {
        kirim: () => panggil(import('#/routes/api/kasubag/manual-arsip/$id'), 'PATCH', d.isianKasubag(), id),
        harapan: () => [`MANUAL_ARSIP:${id}`],
      }
    },
  },
  {
    nama: 'Kasubag memusnahkan berkas', peran: 'KEPALA_SUB_BAGIAN_UMUM', prioritas: 0,
    siapkan: async (d) => {
      const [dokumenId, manualArsipId] = [await d.dokumen({}), await d.manual()]
      await d.sudahDiarsipkan(dokumenId)
      await d.sudahDiarsipkan(manualArsipId, 'MANUAL_ARSIP')
      const berkasId = await d.berkas('USUL_MUSNAH', [{ dokumenId }, { manualArsipId }])
      return {
        kirim: () => panggil(import('#/routes/api/kasubag/berkas/$id/lifecycle'), 'POST', {
          action: 'approve_destruction', confirmation: 'BERSIHKAN FILE BERKAS',
        }, berkasId),
        harapan: () => [`DOKUMEN:${dokumenId}`, `MANUAL_ARSIP:${manualArsipId}`],
      }
    },
  },
  {
    nama: 'ADMIN mengganti nama fungsi', peran: 'ADMIN', prioritas: 20, jenis: 'SINKRON_FOLDER',
    siapkan: async (d) => {
      await d.folder(`FUNGSI:${d.fungsiId}`)
      return {
        kirim: () => panggil(import('#/routes/api/master-fungsi.$id'), 'PATCH', { nama: `Baru ${d.fungsiId}` }, d.fungsiId),
        harapan: () => [`FUNGSI:${d.fungsiId}`],
      }
    },
  },
  {
    nama: 'ADMIN mengganti nama kegiatan', peran: 'ADMIN', prioritas: 20, jenis: 'SINKRON_FOLDER',
    siapkan: async (d) => {
      await d.folder(`KEGIATAN:${d.fungsiId}:${d.kegiatanId}`)
      return {
        kirim: () => panggil(import('#/routes/api/master-kegiatan.$id'), 'PATCH', { nama: 'Nama Baru' }, d.kegiatanId),
        harapan: () => [`KEGIATAN:${d.fungsiId}:${d.kegiatanId}`],
      }
    },
  },
  {
    nama: 'pegawai mengisi email arsip', peran: 'PEGAWAI', prioritas: 5, jenis: 'SINKRON_IZIN',
    siapkan: async (d) => {
      await d.folder('AKAR')
      return {
        kirim: () => panggil(import('#/routes/api/google-drive/arsip/email'), 'PUT', { email: ' Budi@Contoh.test ' }),
        harapan: () => ['AKAR'],
      }
    },
  },
  {
    nama: 'pegawai mengganti email arsip', peran: 'PEGAWAI', prioritas: 0, jenis: 'SINKRON_IZIN',
    siapkan: async (d) => {
      await d.folder('AKAR')
      await d.tx.insert(app.driveAksesPegawai).values({ userId: holder.userId, email: 'lama@contoh.test' })
      return {
        kirim: () => panggil(import('#/routes/api/google-drive/arsip/email'), 'PUT', { email: 'baru@contoh.test' }),
        harapan: () => ['AKAR'],
      }
    },
  },
  {
    nama: 'ADMIN menonaktifkan pegawai', peran: 'ADMIN', prioritas: 0, jenis: 'SINKRON_IZIN',
    siapkan: async (d) => {
      const id = await d.pegawai()
      return { kirim: () => panggil(import('#/routes/api/users/$id/deactivate'), 'POST', undefined, id), harapan: () => ['AKAR'] }
    },
  },
  {
    nama: 'ADMIN mengaktifkan pegawai lagi', peran: 'ADMIN', prioritas: 5, jenis: 'SINKRON_IZIN',
    siapkan: async (d) => {
      const id = await d.pegawai({ aktif: false })
      return { kirim: () => panggil(import('#/routes/api/users/$id/activate'), 'POST', undefined, id), harapan: () => ['AKAR'] }
    },
  },
  {
    nama: 'ADMIN menjadikan pegawai ADMIN', peran: 'ADMIN', prioritas: 0, jenis: 'SINKRON_IZIN',
    siapkan: async (d) => {
      const id = await d.pegawai()
      return { kirim: () => panggil(import('#/routes/api/users/$id'), 'PATCH', { roles: ['ADMIN'] }, id), harapan: () => ['AKAR'] }
    },
  },
]

async function uji(aksi: Aksi, denganAkun: boolean, run: (d: Dunia) => Promise<void>) {
  holder.peran = [aksi.peran]
  await expect(client.db.transaction(async (tx) => {
    await tx.delete(app.driveJob)
    await tx.update(app.googleDriveAkun).set({ status: 'NONAKTIF' }).where(eq(app.googleDriveAkun.status, 'AKTIF'))
    const d = new Dunia(tx)
    await d.siapkan(denganAkun)
    holder.tx = tx
    try {
      await run(d)
    } finally {
      holder.tx = null
    }
    throw new Rollback()
  })).rejects.toBeInstanceOf(Rollback)
}

/** Transaksi rute gagal tepat sebelum commit, setelah semua tulisannya dijalankan. */
function gagalSebelumCommit(tx: Tx) {
  return new Proxy(tx, {
    get(target, prop) {
      if (prop === 'transaction') {
        return (operasi: (inner: Tx) => Promise<unknown>) => target.transaction(async (inner) => {
          await operasi(inner)
          throw new Error('commit gagal')
        })
      }
      const nilai = Reflect.get(target, prop, target)
      return typeof nilai === 'function' ? nilai.bind(target) : nilai
    },
  })
}

describe.each(AKSI)('$nama', (aksi) => {
  it('mengantrekan perubahan ke arsip dan membangunkan pemroses', async () => {
    await uji(aksi, true, async (d) => {
      const { kirim, harapan } = await aksi.siapkan(d)
      const response = await kirim()
      const hasil = await response.json()
      expect(response.ok, JSON.stringify(hasil)).toBe(true)
      expect(await d.antrean()).toEqual(harapan(hasil).map(target => ({
        jenis: aksi.jenis ?? 'SINKRON_DOKUMEN', prioritas: aksi.prioritas, target,
      })))
      expect(holder.picu).toBe(1)
    })
  })

  it('transaksi batal: antrean ikut hilang dan pemroses tidak dibangunkan', async () => {
    await uji(aksi, true, async (d) => {
      const { kirim } = await aksi.siapkan(d)
      holder.tx = gagalSebelumCommit(d.tx)
      expect((await kirim()).status).toBe(500)
      expect(await d.antrean()).toEqual([])
      expect(holder.picu).toBe(0)
    })
  })

  it('tetap berhasil tanpa akun Drive', async () => {
    await uji(aksi, false, async (d) => {
      const { kirim } = await aksi.siapkan(d)
      const response = await kirim()
      expect(response.ok, await response.clone().text()).toBe(true)
      expect(await d.tx.select().from(app.driveJob)).toEqual([])
    })
  })
})
