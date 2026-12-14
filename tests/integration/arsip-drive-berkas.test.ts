// Integration test tautan Google Drive untuk satu berkas (Spec C): isinya bertambah bersama berkasnya,
// email luar ikut mendapat akses, dan pemusnahan mengakhirinya. Rute API asli, PostgreSQL asli, FakeDrive.
import { randomUUID } from 'node:crypto'
import { and, eq } from 'drizzle-orm'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const holder = vi.hoisted(() => ({ tx: null as unknown, sesi: null as unknown, picu: 0 }))
vi.mock('#/db/client', async asli => (await import('../helpers/rute')).dbDari(holder, await asli()))
vi.mock('#/lib/auth/local-server-auth', async asli => (await import('../helpers/rute')).sesiDari(holder, await asli()))
vi.mock('#/lib/google-drive/runner', async asli => ({ ...await asli<object>(), triggerDriveRunner: () => { holder.picu += 1 } }))
vi.mock('#/lib/google-drive/config', async asli => ({ ...await asli<object>(), isDriveConfigured: () => true }))

import * as app from '#/db/schema/app'
import * as arsip from '#/db/schema/arsip'
import { dokumenTransaksi } from '#/db/schema/dokumen'
import { muatRingkasanAdmin } from '#/lib/google-drive/akun-repository'
import type { TautanDriveRincianResponse } from '#/lib/google-drive/shared'
import type { TautanBerkasResponse, TautanListItem } from '#/lib/laporan/tautan-shared'
import { pasangDunia, uji, userId, type Dunia } from '../helpers/dunia-arsip'
import { gagalSebelumCommit, panggilRute, sesi } from '../helpers/rute'

pasangDunia()

const KASUBAG = 'KEPALA_SUB_BAGIAN_UMUM'
const LUAR = 'pemeriksa@luar.test'
const FOLDER = 'DMS Kepser/Kumpulan Tautan/Berkas LS - TA 2026'

beforeEach(() => {
  holder.picu = 0
  holder.sesi = sesi(userId, KASUBAG)
})

const ujiRute = (run: (d: Dunia) => Promise<void>, opsi?: { tanpaAkun?: boolean }) => uji(async (d) => {
  holder.tx = d.tx
  try {
    // Rute memakai jam sebenarnya; pemroses harus berada sesudahnya supaya antreannya sudah jatuh tempo.
    d.majuMenit(Math.ceil((Date.now() - d.sekarang.getTime()) / 60_000) + 5)
    await run(d)
  } finally {
    holder.tx = null
  }
}, opsi)

const buat = (id: string, akses = 'DRIVE', email_luar: string[] = []) =>
  panggilRute(import('#/routes/api/kasubag/berkas/$id/tautan'), 'POST', { params: { id }, body: { akses, email_luar } })
const daftar = async (id: string) =>
  await (await panggilRute(import('#/routes/api/kasubag/berkas/$id/tautan'), 'GET', { params: { id } })).json() as TautanBerkasResponse
const rincian = (id: string) => panggilRute(import('#/routes/api/laporan/tautan.$id.index'), 'GET', { params: { id } })
const tambahEmail = (id: string, email: string) =>
  panggilRute(import('#/routes/api/laporan/tautan.$id.email.index'), 'POST', { params: { id }, body: { email } })
const musnahkan = (id: string) => panggilRute(import('#/routes/api/kasubag/berkas/$id/lifecycle'), 'POST', {
  params: { id }, body: { action: 'approve_destruction', confirmation: 'BERSIHKAN FILE BERKAS' },
})

async function bagikan(berkasId: string, emailLuar: string[] = []) {
  const jawaban = await buat(berkasId, 'DRIVE', emailLuar)
  const isi = await jawaban.json() as { tautan: TautanListItem; error?: string }
  expect(jawaban.status, isi.error).toBe(201)
  return isi.tautan.id
}

const namaDokumen = async (d: Dunia, nama: string) => {
  const id = await d.dokumen([await d.lampiran(nama)], { judul: nama, namaDokumen: nama })
  await d.tandai(id)
  return id
}
const isiFolder = (d: Dunia) => [...d.drive.objects.values()].filter(objek => objek.targetId).map(objek => objek.name).sort()

/** Tiga cara dokumen masuk ke berkas, lewat rutenya masing-masing. */
const PINTU: { nama: string; masukkan: (d: Dunia, berkasId: string) => Promise<() => Promise<Response>> }[] = [
  {
    nama: 'klasifikasi dokumen Selesai',
    masukkan: async (d) => {
      const id = await namaDokumen(d, 'Baru')
      return async () => panggilRute(import('#/routes/api/kasubag/dokumen.$id.archive'), 'POST', {
        params: { id }, body: { klasifikasi_id: await d.klasifikasi(), tahun_anggaran: 2026 },
      })
    },
  },
  {
    nama: 'Penambahan Dokumen Kasubag',
    masukkan: async (d) => {
      const tertunda = `${userId}/user-custom-${randomUUID()}_1778064971564_Baru.pdf`
      await d.tulisFile(tertunda, '%PDF-1.4 uji')
      const body = {
        nama: 'Baru', tanggal: '2026-02-12', keterangan: '-', fungsi_id: d.fungsiId, kegiatan_id: d.kegiatanId,
        komponen_id: await d.komponen(), klasifikasi_id: await d.klasifikasi(), tahun_anggaran: 2026, retensi_aktif: null,
        retensi_inaktif: null, nominal_realisasi: 1000, attachments: [{ url: tertunda, judul_lampiran: 'Baru' }],
      }
      return () => panggilRute(import('#/routes/api/kasubag/manual-arsip/index'), 'POST', { body })
    },
  },
  {
    nama: 'tambah item langsung ke berkas',
    masukkan: async (d, id) => {
      const manual = await d.manual('Baru')
      return () => panggilRute(import('#/routes/api/kasubag/berkas/$id/items'), 'POST', {
        params: { id }, body: { source_type: 'MANUAL', manual_arsip_id: manual.id },
      })
    },
  },
]

describe('membuat', () => {
  it('folder kumpulan bernama berkasnya, tanpa tanggal, berisi semua dokumennya; email luar bisa membuka', async () => {
    await ujiRute(async (d) => {
      const berkasId = await d.berkas()
      const dokumenId = await namaDokumen(d, 'Honor')
      await d.isiBerkas(berkasId, { dokumenId }, { manualArsipId: (await d.manual('Kontrak')).id })
      const id = await bagikan(berkasId, [LUAR])
      expect(holder.picu).toBe(1)
      await d.jalankan()

      expect(d.isiDrive()).toEqual(expect.arrayContaining([FOLDER, `${FOLDER}/${d.namaFungsi}/Susenas`]))
      expect(isiFolder(d)).toEqual(['2026-02-10 Honor', '2026-02-11 Kontrak'])
      expect(await d.pelihatDiDrive(`TAUTAN:${id}`)).toEqual([LUAR])
      expect(await d.pelihatDiDrive(`DOKUMEN:${dokumenId}`)).toContain(LUAR)
      expect(await d.tautan(id)).toMatchObject({ sumber: 'BERKAS', driveStatus: 'SIAP', dokumenIds: [], manualArsipIds: [], berkasId })
      const { tautan: [item] } = await daftar(berkasId)
      expect(item).toMatchObject({ akses: 'DRIVE', path: null, jumlah_dokumen: 2, drive_url: expect.stringContaining('https://') })
    })
  })

  it('berkas kosong boleh dibagikan: foldernya siap dan terisi nanti', async () => {
    await ujiRute(async (d) => {
      const id = await bagikan(await d.berkas())
      await d.jalankan()
      expect(await d.tautan(id)).toMatchObject({ driveStatus: 'SIAP' })
      expect(d.isiDrive()).toContain(FOLDER)
    })
  })

  it('jenis Drive yang sudah aktif 409, email luar hanya untuk Drive, dan email pegawai ditolak tanpa sisa', async () => {
    await ujiRute(async (d) => {
      const berkasId = await d.berkas()
      expect((await buat(berkasId, 'LOGIN', [LUAR])).status).toBe(400)
      await d.pegawai('budi@kantor.test')
      const ditolak = await buat(berkasId, 'DRIVE', ['budi@kantor.test'])
      expect(ditolak.status).toBe(409)
      expect(await ditolak.json()).toMatchObject({ kode: 'EMAIL_PEGAWAI' })
      expect((await daftar(berkasId)).tautan).toEqual([])

      const id = await bagikan(berkasId)
      const kedua = await buat(berkasId)
      expect(kedua.status).toBe(409)
      expect(await kedua.json()).toMatchObject({ tautan: { id } })
    })
  })

  it('tanpa akun Drive dijawab 409 beserta alasannya', async () => {
    await ujiRute(async (d) => {
      const jawaban = await buat(await d.berkas())
      expect(jawaban.status).toBe(409)
      expect(await jawaban.json()).toMatchObject({ kode: 'BELUM_ADA_AKUN' })
    }, { tanpaAkun: true })
  })

  it('Kasubag pengganti mengelola emailnya; mantan Kasubag yang membuatnya mendapat 404', async () => {
    await ujiRute(async (d) => {
      const id = await bagikan(await d.berkas())
      const pengganti = await d.pegawai(null, { peran: KASUBAG })
      holder.sesi = sesi(userId, 'PEGAWAI')
      expect((await rincian(id)).status).toBe(404)
      expect((await tambahEmail(id, LUAR)).status).toBe(404)
      holder.sesi = sesi(pengganti, KASUBAG)
      expect((await tambahEmail(id, LUAR)).ok).toBe(true)
      expect((await (await rincian(id)).json() as TautanDriveRincianResponse).email_luar.map(row => row.email)).toEqual([LUAR])
    })
  })
})

describe.each(PINTU)('dokumen masuk lewat $nama', ({ masukkan }) => {
  it('shortcut dan akses email luar bertambah', async () => {
    await ujiRute(async (d) => {
      const berkasId = await d.berkas()
      await d.isiBerkas(berkasId, { dokumenId: await namaDokumen(d, 'Lama') })
      const id = await bagikan(berkasId, [LUAR])
      const kirim = await masukkan(d, berkasId)
      await d.jalankan()
      expect(isiFolder(d)).toHaveLength(1)

      holder.picu = 0
      const jawaban = await kirim()
      expect(jawaban.ok, await jawaban.clone().text()).toBe(true)
      expect(holder.picu).toBe(1)
      expect((await d.items(id)).map(item => item.urutan).sort()).toEqual([0, 1])
      await d.jalankan()
      expect(isiFolder(d).map(nama => nama.split(' ')[1]).sort()).toEqual(['Baru', 'Lama'])
      const arsipBaru = (await d.tx.select({ kunci: app.driveFolder.kunci }).from(app.laporanTautanItem)
        .innerJoin(app.driveArsipDokumen, eq(app.driveArsipDokumen.id, app.laporanTautanItem.arsipDokumenId))
        .innerJoin(app.driveFolder, eq(app.driveFolder.id, app.driveArsipDokumen.folderId))
        .where(eq(app.laporanTautanItem.tautanId, id))).map(row => row.kunci)
      expect(arsipBaru).toHaveLength(2)
      for (const kunci of arsipBaru) expect(await d.pelihatDiDrive(kunci)).toContain(LUAR)
      expect(await d.tautan(id)).toMatchObject({ driveStatus: 'SIAP' })
    })
  })

  it('transaksinya batal: isi tautan dan antreannya ikut batal', async () => {
    await ujiRute(async (d) => {
      vi.spyOn(console, 'error').mockImplementation(() => undefined)
      const berkasId = await d.berkas()
      const id = await bagikan(berkasId)
      const kirim = await masukkan(d, berkasId)
      await d.jalankan()
      holder.picu = 0
      holder.tx = gagalSebelumCommit(d.tx)
      expect((await kirim()).status).toBe(500)
      expect(await d.items(id)).toEqual([])
      expect((await d.antrean()).filter(job => job.targetId === id)).toEqual([])
      expect(holder.picu).toBe(0)
    })
  })

  it('akun Drive sudah diganti: dokumennya tetap masuk berkas, tautan lamanya tidak berubah', async () => {
    await ujiRute(async (d) => {
      const berkasId = await d.berkas()
      const id = await bagikan(berkasId)
      const kirim = await masukkan(d, berkasId)
      await d.jalankan()
      await d.nonaktifkanAkun()
      expect((await kirim()).ok).toBe(true)
      expect(await d.items(id)).toEqual([])
      expect(await (await rincian(id)).json()).toMatchObject({ bisa_tambah_email: false })
    })
  })
})

describe('mengejar yang terlewat', () => {
  it('pemeriksaan harian memasukkan isi berkas yang pemicunya terlewat, juga untuk tautan yang semula kosong', async () => {
    await ujiRute(async (d) => {
      const berkasId = await d.berkas()
      const id = await bagikan(berkasId, [LUAR])
      const dokumenId = await namaDokumen(d, 'Honor')
      await d.jalankan()
      await d.isiBerkas(berkasId, { dokumenId })
      await d.jalankan()
      expect(isiFolder(d)).toEqual([])
      await d.periksa()
      expect(isiFolder(d)).toEqual(['2026-02-10 Honor'])
      expect(await d.pelihatDiDrive(`DOKUMEN:${dokumenId}`)).toContain(LUAR)
      expect(await d.items(id)).toHaveLength(1)
    })
  })

  it('berkas ditutup tanpa perubahan isi: pemeriksaan tidak menulis apa pun ke Drive', async () => {
    await ujiRute(async (d) => {
      const berkasId = await d.berkas()
      await d.isiBerkas(berkasId, { dokumenId: await namaDokumen(d, 'Honor') })
      const id = await bagikan(berkasId)
      await d.jalankan()
      await d.ubahBerkas(berkasId, 'AKTIF')
      const sebelum = d.isiDrive()
      const jumlahTulis = () => d.drive.calls.filter(call => /^(create|upload|delete|update|add|remove)/i.test(call.method)).length
      const tulis = jumlahTulis()
      await d.periksa()
      expect(d.isiDrive()).toEqual(sebelum)
      expect(jumlahTulis()).toBe(tulis)
      expect((await d.antrean()).filter(job => job.targetId === id)).toEqual([])
    })
  })
})

describe('pemusnahan berkas', () => {
  it('tautan Drive berakhir bersama berkasnya; Link DMS tetap hidup', async () => {
    await ujiRute(async (d) => {
      const berkasId = await d.berkas()
      const dokumenId = await namaDokumen(d, 'Honor')
      await d.isiBerkas(berkasId, { dokumenId })
      const id = await bagikan(berkasId, [LUAR])
      expect((await buat(berkasId, 'PUBLIK')).status).toBe(201)
      await d.jalankan()
      await d.ubahBerkas(berkasId, 'USUL_MUSNAH')
      const pemusnah = await d.pegawai(null, { peran: KASUBAG })
      holder.sesi = sesi(pemusnah, KASUBAG)

      const jawaban = await musnahkan(berkasId)
      expect(jawaban.ok, await jawaban.clone().text()).toBe(true)
      expect(await d.tautan(id)).toMatchObject({ revokedBy: pemusnah, driveStatus: 'MENGHAPUS' })
      await d.jalankan()
      expect(d.isiDrive().filter(item => item.startsWith(FOLDER))).toEqual([])
      expect(isiFolder(d)).toEqual([])
      expect(await d.tautan(id)).toMatchObject({ driveStatus: 'DIHAPUS' })

      const { tautan, dimusnahkan } = await daftar(berkasId)
      expect(dimusnahkan).toBe(true)
      expect(tautan.map(item => [item.akses, item.revoked_at !== null, item.berakhir_karena_dimusnahkan]).sort())
        .toEqual([['DRIVE', true, true], ['PUBLIK', false, false]])
      const [kejadian] = await d.tx.select().from(arsip.berkasArsipActivity)
        .where(and(eq(arsip.berkasArsipActivity.berkasId, berkasId), eq(arsip.berkasArsipActivity.eventType, 'TAUTAN_BERKAS_DICABUT')))
      expect(kejadian).toMatchObject({ actorUserId: pemusnah, catatan: 'Jenis: Google Drive. Berakhir karena berkas dimusnahkan.' })
      expect((await d.tx.select().from(dokumenTransaksi).where(eq(dokumenTransaksi.id, dokumenId)))).toHaveLength(1)
    })
  })

  it('pemusnahan batal: tautannya tetap aktif', async () => {
    await ujiRute(async (d) => {
      vi.spyOn(console, 'error').mockImplementation(() => undefined)
      const berkasId = await d.berkas()
      await d.isiBerkas(berkasId, { dokumenId: await namaDokumen(d, 'Honor') })
      const id = await bagikan(berkasId)
      await d.ubahBerkas(berkasId, 'USUL_MUSNAH')
      holder.tx = gagalSebelumCommit(d.tx)
      expect((await musnahkan(berkasId)).status).toBe(500)
      expect(await d.tautan(id)).toMatchObject({ revokedAt: null, driveStatus: 'MENUNGGU' })
    })
  })

  it('dicabut biasa tidak ditandai berakhir karena pemusnahan; folder yang gagal dihapus disebut dengan nama sebenarnya', async () => {
    await ujiRute(async (d) => {
      const berkasId = await d.berkas()
      const id = await bagikan(berkasId)
      await d.jalankan()
      expect((await panggilRute(import('#/routes/api/laporan/tautan.$id.revoke'), 'POST', { params: { id } })).ok).toBe(true)
      expect((await daftar(berkasId)).tautan).toMatchObject([{ id, berakhir_karena_dimusnahkan: false }])
      await d.tx.update(app.driveJob).set({ status: 'GAGAL', galatKategori: 'PERMANEN', selesaiPada: new Date() })
        .where(and(eq(app.driveJob.targetId, id), eq(app.driveJob.jenis, 'HAPUS_TAUTAN')))
      const { perlu_hapus_manual } = await muatRingkasanAdmin({ executor: d.tx })
      expect(perlu_hapus_manual).toContainEqual(expect.objectContaining({ nama_folder: 'Berkas LS - TA 2026' }))
      expect((await buat(berkasId)).status).toBe(201)
      expect((await buat(randomUUID())).status).toBe(404)
    })
  })
})
