// Integration test pemeriksaan arsip Google Drive (Spec A bagian 7) dengan PostgreSQL asli dan
// FakeDrive: pengisian dokumen lama, tiap baris tabel "Ditemukan", rem pengaman, dan jadwalnya.
import { createHash, randomUUID } from 'node:crypto'
import { eq } from 'drizzle-orm'
import { describe, expect, it } from 'vitest'

import * as app from '#/db/schema/app'
import * as arsipSchema from '#/db/schema/arsip'
import * as dokumenSchema from '#/db/schema/dokumen'
import { cobaLagiArsip, mintaPemeriksaan, muatArsipAdmin, setujuiBuatUlang } from '#/lib/google-drive/arsip-admin'
import { enqueueDriveJob } from '#/lib/google-drive/jobs'
import { pastikanJadwalPemeriksaan } from '#/lib/google-drive/periksa-arsip'
import { Dunia, pasangDunia, uji, userId } from '../helpers/dunia-arsip'

pasangDunia()

const md5 = (isi: string) => createHash('md5').update(isi).digest('hex')

/** Satu dokumen yang sudah ada di arsip beserta folder dan filenya. */
async function dokumenTerarsip(d: Dunia, namaLampiran = ['Surat Tugas']) {
  const lampiran = []
  for (const nama of namaLampiran) lampiran.push(await d.lampiran(nama))
  const id = await d.dokumen(lampiran)
  await d.tandai(id)
  await d.jalankan()
  const arsip = await d.arsip(id)
  return { id, arsip, folder: await d.folder(`DOKUMEN:${id}`), files: await d.files(arsip.id) }
}

const jobPemeriksaan = (d: Dunia) =>
  d.tx.select().from(app.driveJob).where(eq(app.driveJob.jenis, 'PERIKSA_ARSIP')).orderBy(app.driveJob.dibuatPada)

describe('langkah 1: database dengan catatan arsip', () => {
  it('dokumen lama yang belum punya baris diisikan dengan prioritas 40, termasuk dokumen Kasubag', async () => {
    await uji(async (d) => {
      const lama = await d.dokumen([await d.lampiran('Surat Tugas')])
      const belumFinal = await d.dokumen([], { status: 'NEED_REVISION' })
      const [klasifikasi] = await d.tx.insert(arsipSchema.masterKlasifikasiArsip)
        .values({ kode: randomUUID(), nama: `LS ${randomUUID()}` }).returning({ id: arsipSchema.masterKlasifikasiArsip.id })
      const [manual] = await d.tx.insert(arsipSchema.manualArsip).values({
        nama: 'Kontrak Sewa', tanggal: '2026-02-10', keterangan: '-', fungsiId: d.fungsiId, kegiatanId: d.kegiatanId,
        komponenId: await d.komponen(), klasifikasiId: klasifikasi.id, createdBy: userId,
      }).returning({ id: arsipSchema.manualArsip.id })

      expect(await d.periksa()).toMatchObject({ gagal: 0 })
      const prioritas = new Map((await d.tx.select().from(app.driveJob)).map(job => [job.targetId, job.prioritas]))
      for (const id of [lama, manual.id]) {
        const arsip = await d.arsip(id)
        expect(arsip.status).toBe('LENGKAP')
        expect(prioritas.get(arsip.id)).toBe(40)
      }
      expect(await d.arsip(belumFinal)).toBeUndefined()
      expect(d.isiDrive()).toContain(`${d.folderPeriode}/2026-02-10 Translok Budi/Surat Tugas.pdf`)
      expect((await d.dataAkun()).pemeriksaanRingkasan!.dokumen_diantrekan).toBeGreaterThanOrEqual(2)
    })
  })

  it('arsip yang sudah sama: tidak ada yang diantrekan dan Drive hanya dibaca', async () => {
    await uji(async (d) => {
      await dokumenTerarsip(d)
      await d.periksa()
      d.majuMenit(1)
      const jumlah = d.drive.calls.length
      await d.periksa()
      expect(d.drive.calls.slice(jumlah).map(call => call.method)).toEqual(['listAll', 'listPermissions', 'listPermissions', 'listPermissions'])
      expect((await d.dataAkun()).pemeriksaanRingkasan).toMatchObject({ dokumen_diantrekan: 0, diperbaiki: 0, hilang: 0 })
    })
  })

  it('perubahan yang terlewat saat akun diputus dikejar: dihapus, dikembalikan, dan diganti isinya', async () => {
    await uji(async (d) => {
      const dibersihkan = await dokumenTerarsip(d)
      const dikembalikan = await dokumenTerarsip(d)
      const diganti = await dokumenTerarsip(d)
      d.majuMenit(5)
      await d.ubah(dibersihkan.id, { lampiranDibersihkanAt: d.sekarang })
      await d.ubah(dikembalikan.id, { status: 'NEED_REVISION' })
      await d.ubah(diganti.id, { lampiranUrls: [await d.lampiran('Pengganti')] })
      d.majuMenit(5)
      await d.periksa()

      expect((await d.arsip(dibersihkan.id)).status).toBe('DIHAPUS')
      expect(d.drive.objects.has(dibersihkan.folder.driveId!)).toBe(false)
      expect((await d.arsip(dikembalikan.id)).status).toBe('KOSONG')
      expect(d.drive.listChildren(dikembalikan.folder.driveId!)).toEqual([])
      expect(d.drive.listChildren(diganti.folder.driveId!).map(objek => objek.name)).toEqual(['Pengganti.pdf'])
      const [hapus] = await d.tx.select().from(app.driveJob).where(eq(app.driveJob.targetId, dibersihkan.arsip.id))
        .orderBy(app.driveJob.prioritas)
      expect(hapus.prioritas).toBe(0)
    })
  })

  it('dokumen GAGAL diantrekan ulang', async () => {
    await uji(async (d) => {
      const id = await d.dokumen([await d.lampiran('A')])
      await d.tandai(id)
      d.drive.failNext('uploadFile', 'KUOTA_PENUH')
      await d.jalankan()
      expect((await d.arsip(id)).status).toBe('GAGAL')
      d.majuMenit(1)
      await d.periksa()
      expect((await d.arsip(id)).status).toBe('LENGKAP')
    })
  })

  it('akun NONAKTIF: hanya penghapusan yang tertinggal yang dikejar', async () => {
    await uji(async (d) => {
      const lama = await d.akun('NONAKTIF')
      const hilang = await d.dokumen([])
      const tetap = await d.dokumen([])
      for (const sumberId of [hilang, tetap]) {
        await d.tx.insert(app.driveArsipDokumen).values({ akunId: lama, sumber: 'DOKUMEN', sumberId, status: 'GAGAL', diperbaruiPada: d.sekarang })
      }
      await d.tx.delete(dokumenSchema.dokumenTransaksi).where(eq(dokumenSchema.dokumenTransaksi.id, hilang))
      await d.periksa()
      expect((await d.arsip(hilang, lama)).status).toBe('DIHAPUS')
      // Ikut tertandai karena dokumennya baru masuk akun AKTIF, tetapi tidak diunggah ke akun lama.
      expect((await d.arsip(tetap, lama)).folderId).toBeNull()
      expect((await d.arsip(tetap)).status).toBe('LENGKAP')
    })
  })
})

describe('langkah 2 dan 3: isi Drive', () => {
  it.each([
    ['di Sampah', (d: Dunia, id: string) => { d.drive.objects.get(id)!.trashed = true }],
    ['berganti nama', (d: Dunia, id: string) => { d.drive.objects.get(id)!.name = 'diganti orang' }],
    ['berpindah', (d: Dunia, id: string) => { d.drive.objects.get(id)!.parents = [] }],
  ])('folder dokumen, folder bersama, dan file yang %s dikembalikan dengan ID yang sama', async (_nama, ganggu) => {
    await uji(async (d) => {
      const { folder, files } = await dokumenTerarsip(d)
      const kegiatan = await d.folder(`KEGIATAN:${d.fungsiId}:${d.kegiatanId}`)
      const sebelum = d.isiDrive()
      const ids = [folder.driveId!, kegiatan.driveId!, files[0].driveFileId!]
      for (const id of ids) ganggu(d, id)

      d.majuMenit(1)
      expect(await d.periksa()).toMatchObject({ gagal: 0 })
      expect(d.isiDrive()).toEqual(sebelum)
      for (const id of ids) expect(d.drive.objects.get(id)).toMatchObject({ trashed: false })
      expect(d.unggahan()).toHaveLength(1)
      expect((await d.dataAkun()).pemeriksaanRingkasan).toMatchObject({ diperbaiki: 3, hilang: 0 })
    })
  })

  it('folder akar di Sampah: hanya akarnya yang dikembalikan, isinya ikut dengan sendirinya', async () => {
    await uji(async (d) => {
      await dokumenTerarsip(d)
      d.drive.objects.get((await d.folder('AKAR')).driveId!)!.trashed = true
      const jumlah = d.drive.calls.length
      d.majuMenit(1)
      await d.periksa()
      expect(d.drive.calls.slice(jumlah).map(call => call.method)).toEqual(['listAll', 'listPermissions', 'listPermissions', 'listPermissions', 'updateItem'])
      expect((await d.drive.listAll()).every(item => !item.trashed)).toBe(true)
    })
  })

  it('folder dokumen yang sedang dikembalikan (KOSONG) juga dikeluarkan dari Sampah', async () => {
    await uji(async (d) => {
      const { id, folder } = await dokumenTerarsip(d)
      await d.ubah(id, { status: 'NEED_REVISION' })
      await d.tandai(id)
      await d.jalankan()
      d.drive.objects.get(folder.driveId!)!.trashed = true
      d.majuMenit(1)
      await d.periksa()
      expect(d.drive.objects.get(folder.driveId!)!.trashed).toBe(false)
      expect((await d.arsip(id)).status).toBe('KOSONG')
    })
  })

  it('isi file berubah: diganti dari file server, ID tetap', async () => {
    await uji(async (d) => {
      const { arsip, files } = await dokumenTerarsip(d)
      d.drive.objects.get(files[0].driveFileId!)!.content = 'diubah orang'
      d.majuMenit(1)
      await d.periksa()
      expect(d.drive.objects.get(files[0].driveFileId!)!.content).toBe('isi Surat Tugas')
      expect((await d.files(arsip.id))[0]).toMatchObject({
        status: 'TERUNGGAH', driveFileId: files[0].driveFileId, selaras: true, md5: md5('isi Surat Tugas'),
      })
      expect(d.unggahan()).toHaveLength(1)
    })
  })

  it('file hilang permanen: hanya file itu yang diunggah ulang, folder tetap', async () => {
    await uji(async (d) => {
      const { id, folder, files } = await dokumenTerarsip(d, ['A', 'B'])
      d.drive.deleteObject(files[0].driveFileId!)
      d.majuMenit(1)
      await d.periksa()
      expect(d.drive.listChildren(folder.driveId!).map(objek => objek.name).sort()).toEqual(['A.pdf', 'B.pdf'])
      expect(await d.folder(`DOKUMEN:${id}`)).toMatchObject({ driveId: folder.driveId, dibuatUlangPada: null })
      expect(d.unggahan()).toHaveLength(3)
      expect((await d.dataAkun()).pemeriksaanRingkasan).toMatchObject({ hilang: 1 })
    })
  })

  it.each(['DOKUMEN', 'KEGIATAN', 'AKAR'])('folder %s hilang permanen: dibuat ulang beserta isinya, link berganti', async (jenis) => {
    await uji(async (d) => {
      const { id, folder } = await dokumenTerarsip(d)
      const sebelum = d.isiDrive()
      const kunci = { DOKUMEN: `DOKUMEN:${id}`, KEGIATAN: `KEGIATAN:${d.fungsiId}:${d.kegiatanId}`, AKAR: 'AKAR' }[jenis]!
      const lama = await d.folder(kunci)
      d.drive.deleteObject(lama.driveId!)
      d.majuMenit(1)
      expect(await d.periksa()).toMatchObject({ gagal: 0 })
      expect(d.isiDrive()).toEqual(sebelum)
      const baru = await d.folder(kunci)
      expect(baru.driveId).not.toBe(lama.driveId)
      expect(baru.dibuatUlangPada).toEqual(d.sekarang)
      const folderDokumen = await d.folder(`DOKUMEN:${id}`)
      expect(folderDokumen.url).toContain(folderDokumen.driveId!)
      expect(folderDokumen.driveId).not.toBe(folder.driveId)
    })
  })

  it('folder bersama hilang tetapi anaknya sempat dipindah keluar: induk dibuat ulang, anak dikembalikan', async () => {
    await uji(async (d) => {
      const { folder } = await dokumenTerarsip(d)
      const sebelum = d.isiDrive()
      const fungsi = await d.folder(`FUNGSI:${d.fungsiId}`)
      const kegiatan = await d.folder(`KEGIATAN:${d.fungsiId}:${d.kegiatanId}`)
      d.drive.objects.get(kegiatan.driveId!)!.parents = []
      d.drive.deleteObject(fungsi.driveId!)
      d.majuMenit(1)
      expect(await d.periksa()).toMatchObject({ gagal: 0 })
      expect(d.isiDrive()).toEqual(sebelum)
      expect(d.drive.objects.has(folder.driveId!)).toBe(true)
      expect(d.drive.objects.has(kegiatan.driveId!)).toBe(true)
    })
  })

  it('item yang belum muncul di daftar Drive tetapi masih ada tidak dianggap hilang', async () => {
    await uji(async (d) => {
      const { folder, files } = await dokumenTerarsip(d)
      const daftar = d.drive.listAll.bind(d.drive)
      d.drive.listAll = async () => (await daftar()).filter(item => item.id !== files[0].driveFileId && item.id !== folder.driveId)
      d.majuMenit(1)
      await d.periksa()
      expect(d.unggahan()).toHaveLength(1)
      expect((await d.dataAkun()).pemeriksaanRingkasan).toMatchObject({ hilang: 0 })
    })
  })

  it('daftar Drive gagal dibaca: tidak ada kesimpulan, dicoba lagi sesuai jeda', async () => {
    await uji(async (d) => {
      const { files, arsip } = await dokumenTerarsip(d)
      d.drive.deleteObject(files[0].driveFileId!)
      d.drive.failNext('listAll', 'SEMENTARA')
      expect(await d.periksa()).toMatchObject({ dijeda: 1, selesai: 0 })
      expect((await d.files(arsip.id))[0].status).toBe('TERUNGGAH')
      expect(await d.dataAkun()).toMatchObject({ pemeriksaanTerakhirPada: null, pemeriksaanRingkasan: null })
      d.majuMenit(1)
      await d.jalankan()
      expect(await d.dataAkun()).toMatchObject({ pemeriksaanTerakhirPada: d.sekarang, pemeriksaanRingkasan: { hilang: 1 } })
      expect(d.unggahan()).toHaveLength(2)
    })
  })
})

describe('rem pengaman', () => {
  async function arsipHilangSemua(d: Dunia) {
    const { id } = await dokumenTerarsip(d, Array.from({ length: 20 }, (_, i) => `Lampiran ${i}`))
    const akar = await d.folder('AKAR')
    d.drive.deleteObject(akar.driveId!)
    d.majuMenit(1)
    await d.periksa()
    return { id, akar }
  }

  it('terlalu banyak yang hilang: tidak ada yang dibuat ulang, akun ditandai perlu tinjauan', async () => {
    await uji(async (d) => {
      const { id, akar } = await arsipHilangSemua(d)
      expect(d.isiDrive()).toEqual([])
      expect((await d.folder('AKAR')).driveId).toBe(akar.driveId)
      expect((await d.arsip(id)).status).toBe('LENGKAP')
      // 6 folder dan 20 file.
      expect(await d.dataAkun()).toMatchObject({ perluTinjauanSejak: d.sekarang, pemeriksaanRingkasan: { hilang: 26 } })
      // Yang dicek satu per satu cukup folder teratas; isinya pasti ikut hilang.
      expect(d.drive.calls.filter(call => call.method === 'fileExists')).toHaveLength(1)
    })
  })

  it('tetap ditandai sejak pertama, lalu terbuka sendiri bila isinya terlihat lagi', async () => {
    await uji(async (d) => {
      await dokumenTerarsip(d, Array.from({ length: 20 }, (_, i) => `Lampiran ${i}`))
      const objek = [...d.drive.objects]
      d.drive.objects.clear()
      d.majuMenit(1)
      await d.periksa()
      const sejak = d.sekarang
      d.majuMenit(1)
      await d.periksa()
      expect((await d.dataAkun()).perluTinjauanSejak).toEqual(sejak)

      for (const [id, isi] of objek) d.drive.objects.set(id, isi)
      d.majuMenit(1)
      await d.periksa()
      expect(await d.dataAkun()).toMatchObject({ perluTinjauanSejak: null, pemeriksaanRingkasan: { hilang: 0 } })
      expect(d.unggahan()).toHaveLength(20)
    })
  })

  it('Buat ulang dari ADMIN: seluruh arsip dibangun lagi dan rem terbuka', async () => {
    await uji(async (d) => {
      const { id } = await arsipHilangSemua(d)
      d.majuMenit(1)
      expect(await setujuiBuatUlang({ akunId: d.akunId, now: d.sekarang, executor: d.tx })).toBe(true)
      expect(await d.jalankan()).toMatchObject({ gagal: 0 })
      expect((await d.arsip(id)).status).toBe('LENGKAP')
      expect(d.isiDrive()).toHaveLength(26)
      const akun = await d.dataAkun()
      expect(akun.perluTinjauanSejak).toBeNull()
      // Persetujuan hanya untuk satu pemeriksaan.
      expect(akun.pemeriksaanRingkasan).not.toHaveProperty('buat_ulang_disetujui')
      expect(await setujuiBuatUlang({ akunId: d.akunId, now: d.sekarang, executor: d.tx })).toBe(false)
    })
  })
})

describe('jadwal pemeriksaan', () => {
  it('akun AKTIF selalu punya satu jadwal: sekarang bila belum pernah diperiksa, lalu 15.00 WIB terdekat', async () => {
    await uji(async (d) => {
      d.jadwalOtomatis = true
      const id = await d.dokumen([])
      await d.jalankan()
      expect((await d.arsip(id)).status).toBe('LENGKAP')
      const job = await jobPemeriksaan(d)
      expect(job.map(item => item.status).sort()).toEqual(['MENUNGGU', 'SELESAI'])
      expect(job.find(item => item.status === 'MENUNGGU')!.jadwalBerikut).toEqual(new Date('2026-12-13T15:00:00+07:00'))
      expect(await pastikanJadwalPemeriksaan({ now: d.sekarang, executor: d.tx })).toBe(false)
    })
  })

  it('gagal pun tetap dijadwalkan lagi; jadwal yang terlewat langsung diproses', async () => {
    await uji(async (d) => {
      d.jadwalOtomatis = true
      d.drive.failNext('listAll', 'PERMANEN')
      expect(await d.jalankan()).toMatchObject({ gagal: 1 })
      expect((await jobPemeriksaan(d)).find(item => item.status === 'MENUNGGU')!.jadwalBerikut)
        .toEqual(new Date('2026-12-13T15:00:00+07:00'))
      // Server mati dua hari.
      d.majuMenit(2 * 24 * 60)
      await d.jalankan()
      expect((await d.dataAkun()).pemeriksaanTerakhirPada).toEqual(d.sekarang)
    })
  })

  it('tanpa akun AKTIF tidak ada jadwal, dan pemeriksaan akun yang sudah NONAKTIF dibatalkan', async () => {
    await uji(async (d) => {
      await d.nonaktifkanAkun()
      expect(await pastikanJadwalPemeriksaan({ now: d.sekarang, executor: d.tx })).toBe(false)
      expect(await d.periksa()).toMatchObject({ dibatalkan: 1 })
      expect(d.drive.calls.filter(call => call.method === 'listAll')).toEqual([])
    })
  })
})

describe('aksi dan ringkasan ADMIN', () => {
  it('Periksa sekarang memajukan jadwal yang sudah ada, tidak menambah job', async () => {
    await uji(async (d) => {
      await enqueueDriveJob(d.tx, {
        jenis: 'PERIKSA_ARSIP', akunId: d.akunId, targetId: d.akunId, now: d.sekarang, jadwal: new Date('2026-12-13T15:00:00+07:00'),
      })
      await mintaPemeriksaan({ akunId: d.akunId, now: d.sekarang, executor: d.tx })
      expect((await jobPemeriksaan(d)).map(job => job.jadwalBerikut)).toEqual([d.sekarang])
      expect((await muatArsipAdmin({ executor: d.tx })).arsip!.pemeriksaan.berjalan).toBe(true)
    })
  })

  it('Coba lagi mencakup dokumen GAGAL dan file yang dulu tidak ada di server', async () => {
    await uji(async (d) => {
      const gagal = await d.dokumen([await d.lampiran('A')])
      const tanpaFile = await d.dokumen([await d.lampiran('B', null)])
      const lengkap = await d.dokumen([])
      await d.tandai(gagal, tanpaFile, lengkap)
      d.drive.failNext('uploadFile', 'KUOTA_PENUH')
      await d.jalankan()
      const { arsip } = await muatArsipAdmin({ executor: d.tx })
      expect(arsip).toMatchObject({ terunggah: 2, menunggu: 0, gagal: 1, file_tidak_tersedia: 1, perlu_tinjauan_sejak: null })

      expect(await cobaLagiArsip({ akunId: d.akunId, now: d.sekarang, executor: d.tx })).toBe(2)
      await d.jalankan()
      expect((await d.arsip(gagal)).status).toBe('LENGKAP')
    })
  })

  it('ringkasan hanya angka dan waktu; galat pemeriksaan terakhir ikut dilaporkan', async () => {
    await uji(async (d) => {
      await dokumenTerarsip(d)
      await d.periksa()
      d.drive.failNext('listAll', 'SEMENTARA')
      d.majuMenit(1)
      await d.periksa()
      const hasil = await muatArsipAdmin({ executor: d.tx })
      expect(hasil.arsip).toMatchObject({
        terunggah: 1,
        pemeriksaan: { berjalan: false, galat: 'SEMENTARA', terakhir_pada: expect.any(String), hasil: { hilang: 0, diperbaiki: 0 } },
      })
      expect(JSON.stringify(hasil)).not.toMatch(/Translok|Surat Tugas|fake-|drive\.google|v1:/)

      d.majuMenit(5)
      await d.jalankan()
      expect((await muatArsipAdmin({ executor: d.tx })).arsip!.pemeriksaan.galat).toBeNull()
    })
  })

  it('dokumen yang salinannya tertinggal di akun DIPUTUS dihitung per akun, tanpa nama', async () => {
    await uji(async (d) => {
      const a = await dokumenTerarsip(d)
      await dokumenTerarsip(d)
      const { email } = await d.dataAkun()
      await d.tx.update(app.googleDriveAkun).set({ status: 'DIPUTUS', refreshTokenEnc: null }).where(eq(app.googleDriveAkun.id, d.akunId))
      expect((await muatArsipAdmin({ executor: d.tx })).dokumen_perlu_hapus).toEqual([])
      await d.ubah(a.id, { lampiranDibersihkanAt: d.sekarang })
      expect(await muatArsipAdmin({ executor: d.tx })).toEqual({ arsip: null, dokumen_perlu_hapus: [{ email_akun: email, jumlah: 1 }] })
    })
  })
})
