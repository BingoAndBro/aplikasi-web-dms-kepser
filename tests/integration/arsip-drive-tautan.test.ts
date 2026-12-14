// Integration test tautan Google Drive versi baru (Spec A bagian 9): folder kumpulan berisi shortcut,
// email luar, pencabutan, dan perbaikan oleh pemeriksaan harian. PostgreSQL asli + FakeDrive.
import { randomUUID } from 'node:crypto'
import { and, eq } from 'drizzle-orm'
import { describe, expect, it, vi } from 'vitest'

import * as app from '#/db/schema/app'
import { auditLog } from '#/db/schema/audit'
import { dokumenTransaksi } from '#/db/schema/dokumen'
import { TautanEmailError, cabutEmailTautan, tambahEmailTautan } from '#/lib/google-drive/email-tautan'
import { muatRincianTautan } from '#/lib/google-drive/rincian-tautan'
import { AkunDriveBergantiError } from '#/lib/google-drive/tautan-arsip'
import { cobaLagiTautanDrive } from '#/lib/google-drive/tautan-drive-repository'
import { listTautanAktif, revokeTautanByAdmin, revokeTautanByPengelola } from '#/lib/laporan/tautan-repository'
import { uji, pasangDunia, pegawaiIni, userId, type Dunia } from '../helpers/dunia-arsip'

pasangDunia()

const LUAR = 'mitra@luar.test'
const FOLDER = 'DMS Kepser/Kumpulan Tautan/Laporan TW 1 (2026-12-13)'

const dokumenSiap = async (d: Dunia, nama = 'Translok 2026 Budi') => {
  const id = await d.dokumen([await d.lampiran('Surat')], { judul: nama })
  await d.tandai(id)
  return id
}
const rincian = (d: Dunia, tautanId: string, halaman = 1, oleh = userId) =>
  muatRincianTautan({ tautanId, oleh: { userId: oleh, roles: [] }, halaman, executor: d.tx })
const folderDokumen = (id: string) => `DOKUMEN:${id}`
const panggilan = (d: Dunia, method: string) => d.drive.calls.filter(call => call.method === method)
const shortcutDiDrive = (d: Dunia) => [...d.drive.objects.values()].filter(objek => objek.targetId)
const audit = (d: Dunia, tautanId: string) => d.tx.select({ aksi: auditLog.aksi, oleh: auditLog.actorUserId, meta: auditLog.metadataSnapshot }).from(auditLog)
  .where(and(eq(auditLog.entityType, 'LAPORAN_TAUTAN'), eq(auditLog.entityId, tautanId)))
const diamkanLog = () => vi.spyOn(console, 'error').mockImplementation(() => undefined)

describe('membuat tautan', () => {
  it('folder kumpulan berisi shortcut ke folder arsip; tidak ada file yang diunggah dua kali', async () => {
    await uji(async (d) => {
      const id = await dokumenSiap(d)
      await d.jalankan()
      const tautanId = await d.buatTautan([id])
      expect(await d.tautan(tautanId)).toMatchObject({ akses: 'DRIVE', driveStatus: 'MENUNGGU', driveAkunId: d.akunId })
      await d.jalankan()

      expect(d.isiDrive().filter(item => item.startsWith('DMS Kepser/Kumpulan'))).toEqual([
        'DMS Kepser/Kumpulan Tautan', FOLDER, `${FOLDER}/${d.namaFungsi}`, `${FOLDER}/${d.namaFungsi}/Susenas`,
        `${FOLDER}/${d.namaFungsi}/Susenas/2026-02-10 Translok Budi`,
      ])
      expect(d.unggahan()).toHaveLength(1)
      const folder = await d.folder(folderDokumen(id))
      const [item] = await d.items(tautanId)
      expect(item).toMatchObject({ status: 'SIAP', targetDriveId: folder.driveId })
      expect(d.drive.objects.get(item.shortcutDriveId!)).toMatchObject({ targetId: folder.driveId, appProperties: { dmsId: item.id } })
      const tautan = await d.tautan(tautanId)
      expect(tautan).toMatchObject({ driveStatus: 'SIAP', driveFolderUrl: (await d.folder(`TAUTAN:${tautanId}`)).url })
      expect(tautan.driveFolderUrl).toContain('https://drive.google.com/')
      expect((await audit(d, tautanId)).map(row => row.aksi)).toEqual(['DRIVE_TAUTAN_SIAP'])
    })
  })

  it('dua tautan berjudul sama mendapat folder berbeda', async () => {
    await uji(async (d) => {
      const id = await dokumenSiap(d)
      await d.buatTautan([id])
      await d.buatTautan([id])
      await d.jalankan()
      expect(d.isiDrive()).toEqual(expect.arrayContaining([FOLDER, `${FOLDER} (2)`]))
    })
  })

  it('dokumen yang belum ada di arsip didahulukan (prioritas 5), lalu tautannya langsung maju', async () => {
    await uji(async (d) => {
      const id = await d.dokumen([await d.lampiran('Surat')])
      const tautanId = await d.buatTautan([id])
      expect((await d.antrean()).map(job => [job.jenis, job.prioritas]).sort()).toEqual([['SINKRON_DOKUMEN', 5], ['SINKRON_TAUTAN', 15]])
      expect(await d.jalankan()).toMatchObject({ gagal: 0 })
      expect(await d.tautan(tautanId)).toMatchObject({ driveStatus: 'SIAP' })
    })
  })

  it('menunggu dokumen yang belum siap tanpa menambah percobaan, lalu dimajukan begitu dokumennya selesai', async () => {
    await uji(async (d) => {
      diamkanLog()
      const siap = await dokumenSiap(d, 'Siap')
      await d.jalankan()
      const lambat = await d.dokumen([await d.lampiran('B')], { judul: 'Lambat' })
      d.drive.failNext('uploadFile', 'SEMENTARA')
      const tautanId = await d.buatTautan([siap, lambat])
      await d.jalankan()
      expect((await d.items(tautanId)).map(item => item.status)).toEqual(['SIAP', 'MENUNGGU'])
      expect(await d.tautan(tautanId)).toMatchObject({ driveStatus: 'MENGUNGGAH' })
      const [job] = await d.tx.select().from(app.driveJob)
        .where(and(eq(app.driveJob.targetId, tautanId), eq(app.driveJob.status, 'MENUNGGU')))
      expect(job).toMatchObject({ percobaan: 0, jadwalBerikut: new Date(d.sekarang.getTime() + 5 * 60_000) })

      // Unggahan diulang setelah 1 menit; tautannya tidak menunggu sisa 5 menitnya.
      d.majuMenit(1)
      await d.jalankan()
      expect(await d.tautan(tautanId)).toMatchObject({ driveStatus: 'SIAP' })
    })
  })

  it('dokumen yang gagal menetap, kosong, dikembalikan, atau sudah dibersihkan dilewati beserta alasannya', async () => {
    await uji(async (d) => {
      diamkanLog()
      const siap = await dokumenSiap(d, 'Siap')
      await d.jalankan()
      const gagal = await d.dokumen([await d.lampiran('G')], { judul: 'Gagal' })
      const tanpaFile = await d.dokumen([await d.lampiran('H', null)], { judul: 'Tanpa file' })
      const bersih = await d.dokumen([await d.lampiran('I')], { judul: 'Bersih', lampiranDibersihkanAt: d.sekarang })
      const kembali = await d.dokumen([await d.lampiran('J')], { judul: 'Kembali', status: 'NEED_REVISION' })
      const hilang = randomUUID()
      d.drive.failWhen(call => (call.method === 'uploadFile' ? 'KUOTA_PENUH' : null))
      const tautanId = await d.buatTautan([siap, gagal, tanpaFile, bersih, kembali, hilang])
      await d.jalankan()
      d.drive.failWhen(null)
      d.majuMenit(5)
      await d.jalankan()
      expect((await d.items(tautanId)).map(item => [item.status, item.alasan])).toEqual([
        ['SIAP', null], ['DILEWATI', 'GAGAL'], ['DILEWATI', 'TANPA_FILE'], ['DILEWATI', 'DIBERSIHKAN'],
        ['DILEWATI', 'DIKEMBALIKAN'], ['DILEWATI', 'DIHAPUS'],
      ])
      expect(await d.tautan(tautanId)).toMatchObject({ driveStatus: 'SIAP' })

      // Perbaikannya selesai: tautan yang sama melengkapi dirinya sendiri.
      await d.ubah(kembali, { status: 'COMPLETED' })
      await d.tandai(kembali, gagal)
      await d.jalankan()
      expect((await d.items(tautanId)).map(item => item.status)).toEqual(['SIAP', 'SIAP', 'DILEWATI', 'DILEWATI', 'SIAP', 'DILEWATI'])
    })
  })

  it('akun diganti sebelum folder dibuat: tautan gagal dengan pesan yang jelas, akun lama tidak ditambah isinya', async () => {
    await uji(async (d) => {
      diamkanLog()
      const tautanId = await d.buatTautan([await d.dokumen([await d.lampiran('A')])])
      await d.nonaktifkanAkun()
      await d.jalankan()
      expect(await d.tautan(tautanId)).toMatchObject({ driveStatus: 'GAGAL' })
      expect(d.drive.objects.size).toBe(1)
      const [job] = await d.tx.select().from(app.driveJob).where(eq(app.driveJob.targetId, tautanId))
      expect(job.galatPesan).toContain('sudah diganti')
    })
  })

  it('tanpa akun aktif tidak ada yang tersimpan', async () => {
    await uji(async (d) => {
      await d.nonaktifkanAkun()
      await expect(d.buatTautan([randomUUID()])).rejects.toBeInstanceOf(AkunDriveBergantiError)
    })
  })

  it('501 dokumen: semuanya menjadi item', async () => {
    await uji(async (d) => {
      const tautanId = await d.buatTautan(Array.from({ length: 501 }, () => randomUUID()))
      await d.jalankan()
      const items = await d.items(tautanId)
      expect(items).toHaveLength(501)
      expect(items.map(item => item.urutan)).toEqual(Array.from({ length: 501 }, (_, i) => i))
      const hasil = (await rincian(d, tautanId, 6))!
      expect(hasil).toMatchObject({ halaman: 6, jumlah_halaman: 6, jumlah_dokumen: 501, jumlah_dilewati: 501 })
      expect(hasil.dokumen).toHaveLength(1)
    })
  })

  it('respons Google hilang saat membuat shortcut: percobaan ulang tidak menggandakan', async () => {
    await uji(async (d) => {
      diamkanLog()
      const id = await dokumenSiap(d)
      await d.jalankan()
      const tautanId = await d.buatTautan([id])
      d.drive.failNext('createShortcut', 'SEMENTARA', { simpanObjek: true })
      await d.jalankan()
      d.majuMenit(5)
      await d.jalankan()
      expect(await d.tautan(tautanId)).toMatchObject({ driveStatus: 'SIAP' })
      expect(shortcutDiDrive(d).map(objek => objek.id)).toEqual([(await d.items(tautanId))[0].shortcutDriveId])
    })
  })

  it('bekerja per irisan 60 detik', async () => {
    await uji(async (d) => {
      const ids = [await dokumenSiap(d, 'A'), await dokumenSiap(d, 'B'), await dokumenSiap(d, 'C')]
      await d.jalankan()
      const tautanId = await d.buatTautan(ids)
      d.drive.failWhen((call) => {
        if (call.method === 'createShortcut') d.majuMenit(0.75)
        return null
      })
      expect((await d.jalankan()).dijeda).toBeGreaterThan(0)
      expect(await d.tautan(tautanId)).toMatchObject({ driveStatus: 'SIAP' })
      const [job] = await d.tx.select().from(app.driveJob).where(eq(app.driveJob.targetId, tautanId))
      expect(job).toMatchObject({ status: 'SELESAI', percobaan: 0 })
    })
  })
})

describe('dokumen berubah setelah dibagikan', () => {
  it('dihapus: shortcut hilang, item dilewati, tautannya tetap hidup', async () => {
    await uji(async (d) => {
      const [a, b] = [await dokumenSiap(d, 'A'), await dokumenSiap(d, 'B')]
      const tautanId = await d.buatTautan([a, b])
      await d.jalankan()
      await d.tx.delete(dokumenTransaksi).where(eq(dokumenTransaksi.id, a))
      await d.tandai(a)
      await d.jalankan()
      expect((await d.items(tautanId)).map(item => [item.status, item.alasan])).toEqual([['DILEWATI', 'DIHAPUS'], ['SIAP', null]])
      expect(shortcutDiDrive(d)).toHaveLength(1)
      expect((await rincian(d, tautanId))!.dokumen[0]).toMatchObject({ nama: null, url: null, status: 'DILEWATI', alasan: 'DIHAPUS' })
    })
  })

  it('dikembalikan lalu diperbaiki: link dan shortcut tetap sama', async () => {
    await uji(async (d) => {
      const id = await dokumenSiap(d)
      const tautanId = await d.buatTautan([id])
      await d.jalankan()
      const semula = (await d.items(tautanId))[0]
      await d.ubah(id, { status: 'NEED_REVISION' })
      await d.tandai(id)
      await d.jalankan()
      expect((await rincian(d, tautanId))!.dokumen[0]).toMatchObject({ status: 'SIAP', alasan: 'DIKEMBALIKAN' })
      await d.ubah(id, { status: 'COMPLETED' })
      await d.tandai(id)
      await d.jalankan()
      expect((await d.items(tautanId))[0]).toEqual(semula)
      expect((await rincian(d, tautanId))!.dokumen[0]).toMatchObject({ status: 'SIAP', alasan: null })
    })
  })
})

describe('email luar', () => {
  it('diberi izin di folder tautan dulu, lalu folder dokumen; pegawai tidak terganggu', async () => {
    await uji(async (d) => {
      await d.pegawai('budi@contoh.test')
      await d.samakanIzin()
      const [a, lain] = [await dokumenSiap(d, 'A'), await dokumenSiap(d, 'Lain')]
      const tautanId = await d.buatTautan([a], { emailLuar: [LUAR] })
      await d.jalankan()
      expect(await d.pelihatDiDrive(`TAUTAN:${tautanId}`)).toEqual(['budi@contoh.test', LUAR])
      expect(await d.pelihatDiDrive(folderDokumen(a))).toEqual(['budi@contoh.test', LUAR])
      expect(await d.pelihatDiDrive(folderDokumen(lain))).toEqual(['budi@contoh.test'])
      expect(await d.pelihatDiDrive()).toEqual(['budi@contoh.test'])
      const tujuan = panggilan(d, 'createPermission').map(call => call.args[0] as { fileId: string; email: string }).filter(args => args.email === LUAR)
      expect(tujuan.map(args => args.fileId)).toEqual([(await d.folder(`TAUTAN:${tautanId}`)).driveId, (await d.folder(folderDokumen(a))).driveId])
      expect((await rincian(d, tautanId))!.email_luar).toMatchObject([{ email: LUAR, status: 'AKTIF' }])
      expect((await audit(d, tautanId)).filter(row => row.aksi === 'TAUTAN_EMAIL_DITAMBAHKAN').map(row => row.meta)).toEqual([{ email: LUAR }])
    })
  })

  it('ditambahkan belakangan dari Riwayat', async () => {
    await uji(async (d) => {
      const id = await dokumenSiap(d)
      const tautanId = await d.buatTautan([id])
      await d.jalankan()
      await d.tambahEmail(tautanId, LUAR)
      expect((await rincian(d, tautanId))!.email_luar).toMatchObject([{ email: LUAR, status: 'MENUNGGU' }])
      await d.jalankan()
      expect(await d.pelihatDiDrive(folderDokumen(id))).toEqual([LUAR])
    })
  })

  it('ditolak Google: folder dokumen tidak dicoba; dihapus lalu ditambahkan lagi berarti mencoba ulang', async () => {
    await uji(async (d) => {
      const id = await dokumenSiap(d)
      d.drive.emailDitolak.add(LUAR)
      const tautanId = await d.buatTautan([id], { emailLuar: [LUAR] })
      await d.jalankan()
      expect(panggilan(d, 'createPermission')).toHaveLength(1)
      const [ditolak] = (await rincian(d, tautanId))!.email_luar
      expect(ditolak).toMatchObject({ status: 'DITOLAK' })

      d.drive.emailDitolak.clear()
      await cabutEmailTautan({ tautanId, emailId: ditolak.id, oleh: pegawaiIni(), now: d.sekarang }, d.tx)
      await d.tambahEmail(tautanId, LUAR)
      await d.jalankan()
      expect(await d.pelihatDiDrive(folderDokumen(id))).toEqual([LUAR])
    })
  })

  it('dicabut satu: hilang dari folder tautan dan dokumennya, email lain tetap', async () => {
    await uji(async (d) => {
      const id = await dokumenSiap(d)
      const tautanId = await d.buatTautan([id], { emailLuar: [LUAR, 'kedua@luar.test'] })
      await d.jalankan()
      const { email_luar: emails } = (await rincian(d, tautanId))!
      await cabutEmailTautan({ tautanId, emailId: emails.find(item => item.email === LUAR)!.id, oleh: pegawaiIni(), now: d.sekarang }, d.tx)
      await d.jalankan()
      for (const kunci of [`TAUTAN:${tautanId}`, folderDokumen(id)]) {
        expect(await d.pelihatDiDrive(kunci)).toEqual(['kedua@luar.test'])
        expect((await d.izin(kunci)).map(row => row.email)).toEqual(['kedua@luar.test'])
      }
      expect((await audit(d, tautanId)).map(row => row.aksi)).toContain('TAUTAN_EMAIL_DICABUT')
    })
  })

  it('folder dokumen yang baru dibuat sesudah emailnya diterima tetap mendapat izin', async () => {
    await uji(async (d) => {
      const siap = await dokumenSiap(d, 'Siap')
      await d.jalankan()
      const kembali = await d.dokumen([await d.lampiran('B')], { status: 'NEED_REVISION' })
      await d.buatTautan([siap, kembali], { emailLuar: [LUAR] })
      await d.jalankan()
      await d.ubah(kembali, { status: 'COMPLETED' })
      await d.tandai(kembali)
      await d.jalankan()
      expect(await d.pelihatDiDrive(folderDokumen(kembali))).toEqual([LUAR])
    })
  })

  it('menolak email pegawai yang punya akses, email akun kantor, email ganda, dan email ke-11', async () => {
    await uji(async (d) => {
      const kode = async (kerja: Promise<unknown>) => {
        const galat = await kerja.then(() => null, error => error)
        expect(galat).toBeInstanceOf(TautanEmailError)
        return (galat as TautanEmailError).kode
      }
      await d.pegawai('budi@contoh.test')
      await d.pegawai('nonaktif@contoh.test', { aktif: false })
      const id = await dokumenSiap(d)
      const tautanId = await d.buatTautan([id])
      expect(await kode(d.tambahEmail(tautanId, 'budi@contoh.test'))).toBe('EMAIL_PEGAWAI')
      expect(await kode(d.tambahEmail(tautanId, (await d.dataAkun()).email))).toBe('EMAIL_AKUN_KANTOR')
      await d.tambahEmail(tautanId, 'nonaktif@contoh.test')
      for (let i = 1; i <= 9; i += 1) await d.tambahEmail(tautanId, `luar${i}@luar.test`)
      expect(await kode(d.tambahEmail(tautanId, 'luar1@luar.test'))).toBe('EMAIL_SUDAH_ADA')
      expect(await kode(d.tambahEmail(tautanId, 'luar10@luar.test'))).toBe('EMAIL_PENUH')
      expect(await kode(d.buatTautan([id], { emailLuar: ['budi@contoh.test'] }))).toBe('EMAIL_PEGAWAI')
    })
  })

  it('tautan orang lain atau yang sudah dicabut: TIDAK_DITEMUKAN', async () => {
    await uji(async (d) => {
      const tautanId = await d.buatTautan([await dokumenSiap(d)], { emailLuar: [LUAR] })
      const lain = await d.pegawai(null)
      const { email_luar: [email] } = (await rincian(d, tautanId))!
      const now = d.sekarang
      await expect(tambahEmailTautan({ tautanId, oleh: { userId: lain, roles: [] }, email: 'x@luar.test', now }, d.tx)).rejects.toMatchObject({ kode: 'TIDAK_DITEMUKAN' })
      await expect(cabutEmailTautan({ tautanId, emailId: email.id, oleh: { userId: lain, roles: [] }, now }, d.tx)).rejects.toMatchObject({ kode: 'TIDAK_DITEMUKAN' })
      await expect(cabutEmailTautan({ tautanId, emailId: randomUUID(), oleh: pegawaiIni(), now }, d.tx)).rejects.toMatchObject({ kode: 'TIDAK_DITEMUKAN' })
      expect(await rincian(d, tautanId, 1, lain)).toBeNull()
      await d.cabutTautan(tautanId)
      await expect(d.tambahEmail(tautanId, 'x@luar.test')).rejects.toMatchObject({ kode: 'TIDAK_DITEMUKAN' })
      expect(await rincian(d, tautanId)).toBeNull()
    })
  })

  it('akun tautan sudah diganti: email baru ditolak, pencabutan tetap berjalan', async () => {
    await uji(async (d) => {
      const id = await dokumenSiap(d)
      const tautanId = await d.buatTautan([id], { emailLuar: [LUAR] })
      await d.jalankan()
      await d.nonaktifkanAkun()
      await expect(d.tambahEmail(tautanId, 'x@luar.test')).rejects.toMatchObject({ kode: 'AKUN_DIGANTI' })
      const { email_luar: [email] } = (await rincian(d, tautanId))!
      await cabutEmailTautan({ tautanId, emailId: email.id, oleh: pegawaiIni(), now: d.sekarang }, d.tx)
      await d.jalankan()
      expect(await d.pelihatDiDrive(folderDokumen(id))).toEqual([])
    })
  })
})

describe('mencabut tautan', () => {
  it('folder kumpulan hilang, arsip utuh, catatan bersih', async () => {
    await uji(async (d) => {
      const id = await dokumenSiap(d)
      const tautanId = await d.buatTautan([id], { emailLuar: [LUAR] })
      await d.jalankan()
      const sebelum = d.isiDrive().filter(item => item.startsWith('DMS Kepser/Arsip'))
      expect(sebelum.some(item => item.endsWith('/Surat.pdf'))).toBe(true)
      expect(await d.cabutTautan(tautanId)).toBe('revoked')
      expect(await d.tautan(tautanId)).toMatchObject({ driveStatus: 'MENGHAPUS' })
      await d.jalankan()

      expect(await d.tautan(tautanId)).toMatchObject({ driveStatus: 'DIHAPUS', driveFolderUrl: null })
      expect(d.isiDrive()).toEqual(['DMS Kepser', ...sebelum, 'DMS Kepser/Kumpulan Tautan'])
      expect(await d.pelihatDiDrive(folderDokumen(id))).toEqual([])
      expect(await d.folder(`TAUTAN:${tautanId}`)).toBeUndefined()
      expect((await audit(d, tautanId)).map(row => row.aksi)).toContain('DRIVE_TAUTAN_DIHAPUS')
      expect(await d.cabutTautan(tautanId)).toBe('already_revoked')
    })
  })

  it('satu dari dua tautan: email yang masih berhak lewat tautan lain tidak terputus', async () => {
    await uji(async (d) => {
      const [bersama, hanyaSatu] = [await dokumenSiap(d, 'Bersama'), await dokumenSiap(d, 'Hanya satu')]
      const satu = await d.buatTautan([bersama, hanyaSatu], { judul: 'Satu', emailLuar: [LUAR] })
      const dua = await d.buatTautan([bersama], { judul: 'Dua', emailLuar: [LUAR] })
      await d.jalankan()
      await d.cabutTautan(satu)
      await d.jalankan()
      expect(await d.pelihatDiDrive(folderDokumen(bersama))).toEqual([LUAR])
      expect(await d.pelihatDiDrive(`TAUTAN:${dua}`)).toEqual([LUAR])
      expect(await d.pelihatDiDrive(folderDokumen(hanyaSatu))).toEqual([])
    })
  })

  it('penghapusan foldernya sedang gagal: akses email luar ke dokumennya tetap langsung dicabut', async () => {
    await uji(async (d) => {
      const id = await dokumenSiap(d)
      const tautanId = await d.buatTautan([id], { emailLuar: [LUAR] })
      await d.jalankan()
      d.drive.failWhen(({ method }) => (method === 'deleteFile' ? 'SEMENTARA' : null))
      await d.cabutTautan(tautanId)
      await d.jalankan()
      expect(await d.tautan(tautanId)).toMatchObject({ driveStatus: 'MENGHAPUS' })
      expect(await d.pelihatDiDrive(folderDokumen(id))).toEqual([])
    })
  })

  it('sebelum sempat disiapkan: pekerjaan yang menunggu dibatalkan, tidak ada folder yang dibuat', async () => {
    await uji(async (d) => {
      const tautanId = await d.buatTautan([await dokumenSiap(d)])
      await d.cabutTautan(tautanId)
      await d.jalankan()
      expect(await d.tautan(tautanId)).toMatchObject({ driveStatus: 'DIHAPUS' })
      expect(d.isiDrive().filter(item => item.includes('Kumpulan'))).toEqual([])
      const jobs = await d.tx.select({ jenis: app.driveJob.jenis, status: app.driveJob.status }).from(app.driveJob).where(eq(app.driveJob.targetId, tautanId))
      expect(jobs.map(job => `${job.jenis} ${job.status}`).sort()).toEqual(['HAPUS_TAUTAN SELESAI', 'SINKRON_TAUTAN DIBATALKAN'])
    })
  })

  it('akun NONAKTIF tetap menghapus; folder yang sudah hilang di Drive bukan galat', async () => {
    await uji(async (d) => {
      const tautanId = await d.buatTautan([await dokumenSiap(d)])
      await d.jalankan()
      await d.nonaktifkanAkun()
      d.drive.deleteObject((await d.folder(`TAUTAN:${tautanId}`)).driveId!)
      await d.cabutTautan(tautanId)
      expect(await d.jalankan()).toMatchObject({ gagal: 0 })
      expect(await d.tautan(tautanId)).toMatchObject({ driveStatus: 'DIHAPUS' })
    })
  })
})

describe('ADMIN: Tautan Dibagikan', () => {
  it('melihat tautan aktif semua pengguna dan jenis, beserta email luar dan keadaan akun pembuatnya', async () => {
    await uji(async (d) => {
      const drive = await d.buatTautan([await dokumenSiap(d)], { judul: 'Drive', emailLuar: [LUAR] })
      const dua = await d.buatTautan([await dokumenSiap(d, 'Lain')], { judul: 'Email dicabut', emailLuar: [LUAR] })
      const [{ id: emailId }] = await d.tx.select({ id: app.laporanTautanEmail.id }).from(app.laporanTautanEmail).where(eq(app.laporanTautanEmail.tautanId, dua))
      await cabutEmailTautan({ tautanId: dua, emailId, oleh: pegawaiIni(), now: d.sekarang }, d.tx)
      const pegawai = await d.pegawai(null, { aktif: false })
      const isi = { sumber: 'LAPORAN_SAYA' as const, keterangan: null, dokumenIds: [], manualArsipIds: [], createdBy: pegawai }
      const [login, dicabut] = await d.tx.insert(app.laporanTautan).values([
        { ...isi, token: randomUUID(), akses: 'LOGIN', judul: 'Login' },
        { ...isi, token: randomUUID(), akses: 'PUBLIK', judul: 'Dicabut' },
      ]).returning()
      expect(await revokeTautanByAdmin(dicabut.id, userId, d.tx, d.sekarang)).toBe('revoked')

      const aktif = new Map((await listTautanAktif(d.tx)).map(row => [row.id, row]))
      expect(aktif.get(drive)).toMatchObject({ judul: 'Drive', akses: 'DRIVE', jumlahDokumen: 1, emailLuar: [LUAR] })
      expect(aktif.get(login.id)).toMatchObject({ akses: 'LOGIN', jumlahDokumen: 0, emailLuar: [], pembuatAktif: false })
      expect(aktif.get(dua)).toMatchObject({ emailLuar: [] })
      expect(aktif.has(dicabut.id)).toBe(false)
      for (const row of aktif.values()) expect(Object.keys(row)).not.toEqual(expect.arrayContaining(['token']))
    })
  })

  it('selain pembuat dan ADMIN tidak bisa mencabut', async () => {
    await uji(async (d) => {
      const tautanId = await d.buatTautan([await dokumenSiap(d)])
      expect(await revokeTautanByPengelola(tautanId, { userId: await d.pegawai(null), roles: [] }, d.tx, d.sekarang)).toBe('not_found')
      expect((await d.tautan(tautanId)).revokedAt).toBeNull()
    })
  })

  it('mencabut tautan orang lain memakai langkah yang sama, dicatat sebagai tindakan ADMIN', async () => {
    await uji(async (d) => {
      const id = await dokumenSiap(d)
      const tautanId = await d.buatTautan([id], { judul: 'Laporan TW 1', emailLuar: [LUAR] })
      await d.jalankan()
      const admin = await d.pegawai(null, { peran: 'ADMIN' })
      expect(await revokeTautanByAdmin(tautanId, admin, d.tx, d.sekarang)).toBe('revoked')
      await d.jalankan()

      expect(await d.tautan(tautanId)).toMatchObject({ driveStatus: 'DIHAPUS', revokedBy: admin })
      expect(await d.pelihatDiDrive(folderDokumen(id))).toEqual([])
      expect((await audit(d, tautanId)).find(row => row.aksi === 'TAUTAN_DICABUT_ADMIN'))
        .toMatchObject({ oleh: admin, meta: { judul: 'Laporan TW 1', akses: 'DRIVE', pembuat_id: userId } })
      expect(await revokeTautanByAdmin(tautanId, admin, d.tx, d.sekarang)).toBe('already_revoked')
      expect(await revokeTautanByAdmin(randomUUID(), admin, d.tx, d.sekarang)).toBe('not_found')
    })
  })
})

describe('pemeriksaan harian', () => {
  it('shortcut yang dihapus atau dibuang ke Sampah langsung di Drive dibuat lagi', async () => {
    await uji(async (d) => {
      const tautanId = await d.buatTautan([await dokumenSiap(d, 'A'), await dokumenSiap(d, 'B')])
      await d.jalankan()
      const [a, b] = await d.items(tautanId)
      d.drive.deleteObject(a.shortcutDriveId!)
      d.drive.objects.get(b.shortcutDriveId!)!.trashed = true
      await d.periksa()
      expect(shortcutDiDrive(d).map(objek => objek.trashed)).toEqual([false, false])
      expect((await d.items(tautanId)).map(item => item.shortcutDriveId).sort()).toEqual(shortcutDiDrive(d).map(objek => objek.id).sort())
      expect(await d.tautan(tautanId)).toMatchObject({ driveStatus: 'SIAP' })
    })
  })

  it('folder dokumen hilang: dibuat ulang, shortcut diarahkan ke yang baru, dan link ditandai berubah', async () => {
    await uji(async (d) => {
      const id = await dokumenSiap(d)
      const tautanId = await d.buatTautan([id], { emailLuar: [LUAR] })
      await d.jalankan()
      d.drive.deleteObject((await d.folder(folderDokumen(id))).driveId!)
      await d.periksa()
      const folder = await d.folder(folderDokumen(id))
      expect(shortcutDiDrive(d).map(objek => [objek.id, objek.targetId])).toEqual([[(await d.items(tautanId))[0].shortcutDriveId, folder.driveId]])
      expect(await d.pelihatDiDrive(folderDokumen(id))).toEqual([LUAR])
      expect((await rincian(d, tautanId))!.dokumen[0]).toMatchObject({ url: folder.url, link_berubah_sejak: folder.dibuatUlangPada!.toISOString() })
    })
  })

  it('folder tautan hilang: dibuat ulang beserta isinya, izinnya, dan link barunya', async () => {
    await uji(async (d) => {
      const tautanId = await d.buatTautan([await dokumenSiap(d)], { emailLuar: [LUAR] })
      await d.jalankan()
      const lama = await d.tautan(tautanId)
      d.drive.deleteObject((await d.folder(`TAUTAN:${tautanId}`)).driveId!)
      await d.periksa()
      const baru = await d.tautan(tautanId)
      expect(baru.driveFolderUrl).not.toBe(lama.driveFolderUrl)
      expect(baru.driveFolderUrl).toBe((await d.folder(`TAUTAN:${tautanId}`)).url)
      expect(await d.pelihatDiDrive(`TAUTAN:${tautanId}`)).toEqual([LUAR])
      expect(d.isiDrive()).toContain(`${FOLDER}/${d.namaFungsi}/Susenas/2026-02-10 Translok Budi`)
      expect((await rincian(d, tautanId))!.link_berubah_sejak).not.toBeNull()
    })
  })

  it('tautan yang gagal dan penghapusan yang gagal diantrekan lagi', async () => {
    await uji(async (d) => {
      diamkanLog()
      const id = await dokumenSiap(d)
      await d.jalankan()
      const [gagal, hapus] = [await d.buatTautan([id], { judul: 'Gagal' }), await d.buatTautan([id], { judul: 'Hapus' })]
      d.drive.failWhen(call => (call.method === 'createShortcut' ? 'PERMANEN' : null))
      await d.jalankan()
      expect(await d.tautan(gagal)).toMatchObject({ driveStatus: 'GAGAL' })
      d.drive.failWhen(call => (call.method === 'deleteFile' ? 'PERMANEN' : null))
      await d.cabutTautan(hapus)
      await d.jalankan()
      expect(await d.tautan(hapus)).toMatchObject({ driveStatus: 'MENGHAPUS' })
      d.drive.failWhen(null)
      await d.periksa()
      expect(await d.tautan(gagal)).toMatchObject({ driveStatus: 'SIAP' })
      expect(await d.tautan(hapus)).toMatchObject({ driveStatus: 'DIHAPUS' })
    })
  })

  it('izin email luar yang gagal diberikan diulang', async () => {
    await uji(async (d) => {
      diamkanLog()
      const id = await dokumenSiap(d)
      await d.jalankan()
      const folder = (await d.folder(folderDokumen(id))).driveId
      d.drive.failWhen(call => (call.method === 'createPermission' && (call.args[0] as { fileId: string }).fileId === folder ? 'PERMANEN' : null))
      await d.buatTautan([id], { emailLuar: [LUAR] })
      await d.jalankan()
      expect(await d.pelihatDiDrive(folderDokumen(id))).toEqual([])
      d.drive.failWhen(null)
      await d.periksa()
      expect(await d.pelihatDiDrive(folderDokumen(id))).toEqual([LUAR])
    })
  })

  it('tanpa perubahan apa pun, pemeriksaan tidak mengubah Drive', async () => {
    await uji(async (d) => {
      await d.buatTautan([await dokumenSiap(d)], { emailLuar: [LUAR] })
      await d.jalankan()
      d.drive.calls.length = 0
      await d.periksa()
      expect(d.drive.calls.map(call => call.method).filter(method => /^(create|update|upload|delete)/.test(method))).toEqual([])
      expect(await d.antrean()).toEqual([])
    })
  })
})

describe('rincian dan coba lagi', () => {
  it('memuat link per dokumen dan kemajuan, tanpa token maupun ID internal', async () => {
    await uji(async (d) => {
      const id = await dokumenSiap(d)
      const tautanId = await d.buatTautan([id])
      await d.jalankan()
      const hasil = (await rincian(d, tautanId))!
      expect(hasil).toMatchObject({
        id: tautanId, drive_status: 'SIAP', halaman: 1, jumlah_halaman: 1, jumlah_dokumen: 1, jumlah_siap: 1, jumlah_dilewati: 0,
        link_berubah_sejak: null,
        dokumen: [{ nama: '2026-02-10 Translok Budi', url: (await d.folder(folderDokumen(id))).url, status: 'SIAP', alasan: null, link_berubah_sejak: null }],
      })
      const json = JSON.stringify(hasil)
      const [item] = await d.items(tautanId)
      for (const rahasia of [(await d.tautan(tautanId)).token, d.akunId, item.shortcutDriveId!]) expect(json).not.toContain(`"${rahasia}"`)
    })
  })

  it('coba lagi setelah kuota penuh menyelesaikan tautan yang sama', async () => {
    await uji(async (d) => {
      diamkanLog()
      const id = await dokumenSiap(d)
      await d.jalankan()
      const tautanId = await d.buatTautan([id])
      d.drive.failNext('createShortcut', 'KUOTA_PENUH')
      await d.jalankan()
      expect(await d.tautan(tautanId)).toMatchObject({ driveStatus: 'GAGAL' })
      expect(await cobaLagiTautanDrive({ tautanId, oleh: pegawaiIni(), now: d.sekarang }, d.tx)).toBe('DIJADWALKAN')
      await d.jalankan()
      expect(await d.tautan(tautanId)).toMatchObject({ driveStatus: 'SIAP' })
    })
  })
})
