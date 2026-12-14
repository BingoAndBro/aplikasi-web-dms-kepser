// Integration test akses pegawai ke arsip Google Drive (Spec A bagian 8): siapa yang seharusnya
// menjadi Pelihat, handler SINKRON_IZIN, email di Profil, dan izin asing. PostgreSQL asli + FakeDrive.
import { and, eq } from 'drizzle-orm'
import { describe, expect, it } from 'vitest'

import * as app from '#/db/schema/app'
import { auditLog } from '#/db/schema/audit'
import { users } from '#/db/schema/auth'
import { EmailAksesError, jawabBisaDibuka, muatArsipPegawai, simpanEmailPegawai } from '#/lib/google-drive/email-akses'
import { muatArsipAdmin } from '#/lib/google-drive/arsip-admin'
import { EMAIL_ROBOT, IZIN_ROBOT, uji, pasangDunia, type Dunia } from '../helpers/dunia-arsip'

pasangDunia()

const buatIzin = (d: Dunia) => d.drive.calls.filter(call => call.method === 'createPermission')
const simpan = (d: Dunia, userId: string, email: string, bolehKosong = false) =>
  simpanEmailPegawai({ userId, email, bolehKosong, now: d.sekarang, executor: d.tx })
const keadaan = async (d: Dunia, userId: string, kasubag = false) =>
  (await muatArsipPegawai({ userId, kasubag, executor: d.tx, dikonfigurasi: true }))

describe('SINKRON_IZIN: folder akar', () => {
  it('memberi akses ke pegawai aktif bukan ADMIN yang sudah mengonfirmasi emailnya, dan tidak mengulang', async () => {
    await uji(async (d) => {
      await d.pegawai('budi@contoh.test')
      await d.pegawai('siti@contoh.test', { peran: 'KEPALA_SUB_BAGIAN_UMUM' })
      await d.pegawai('nonaktif@contoh.test', { aktif: false })
      await d.pegawai('admin@contoh.test', { peran: 'ADMIN' })
      // Email ketikan ADMIN yang belum dikonfirmasi pemiliknya.
      const belum = await d.pegawai(null)
      await d.tx.update(users).set({ email: 'belum@contoh.test' }).where(eq(users.id, belum))

      await d.samakanIzin()
      expect(await d.pelihatDiDrive()).toEqual(['budi@contoh.test', 'siti@contoh.test'])
      expect((await d.izin()).map(row => [row.email, row.status])).toEqual([['budi@contoh.test', 'AKTIF'], ['siti@contoh.test', 'AKTIF']])

      await d.samakanIzin()
      expect(buatIzin(d)).toHaveLength(2)
    })
  })

  it('email akun Drive kantor sendiri tidak diberi izin', async () => {
    await uji(async (d) => {
      await d.pegawai((await d.dataAkun()).email)
      expect(await d.samakanIzin()).toMatchObject({ gagal: 0 })
      expect(buatIzin(d)).toEqual([])
    })
  })

  it('izin dicabut setelah dinonaktifkan dan diberikan lagi setelah aktif', async () => {
    await uji(async (d) => {
      const id = await d.pegawai('budi@contoh.test')
      await d.samakanIzin()
      await d.tx.update(users).set({ isActive: false }).where(eq(users.id, id))
      await d.samakanIzin()
      expect(await d.pelihatDiDrive()).toEqual([])
      expect(await d.izin()).toEqual([])
      await d.tx.update(users).set({ isActive: true }).where(eq(users.id, id))
      await d.samakanIzin()
      expect(await d.pelihatDiDrive()).toEqual(['budi@contoh.test'])
    })
  })

  it('email yang ditolak Google ditandai, yang lain tetap diberi, dan tidak dicoba ulang sendiri', async () => {
    await uji(async (d) => {
      const id = await d.pegawai('a-bukan-google@contoh.test')
      await d.pegawai('budi@contoh.test')
      d.drive.emailDitolak.add('a-bukan-google@contoh.test')
      expect(await d.samakanIzin()).toMatchObject({ gagal: 0 })
      expect(await d.pelihatDiDrive()).toEqual(['budi@contoh.test'])
      expect((await keadaan(d, id)).keadaan).toBe('DITOLAK')
      await d.samakanIzin()
      expect(buatIzin(d)).toHaveLength(2)

      // Mengonfirmasi ulang email yang sama berarti minta dicoba lagi.
      d.drive.emailDitolak.clear()
      await simpan(d, id, 'a-bukan-google@contoh.test')
      await d.jalankan()
      expect((await keadaan(d, id)).keadaan).toBe('SIAP')
    })
  })

  it('satu email yang gagal dengan galat lain tidak menghalangi pegawai sesudahnya', async () => {
    await uji(async (d) => {
      const a = await d.pegawai('a@contoh.test')
      const b = await d.pegawai('b@contoh.test')
      d.drive.failNext('createPermission', 'PERMANEN')
      expect(await d.samakanIzin()).toMatchObject({ gagal: 1 })
      expect(await d.pelihatDiDrive()).toEqual(['b@contoh.test'])
      // Layarnya berhenti menunggu tanpa menyalahkan emailnya; yang lain tidak terganggu.
      expect((await keadaan(d, a)).keadaan).toBe('BELUM_TERSEDIA')
      expect((await keadaan(d, b)).keadaan).toBe('SIAP')

      await simpan(d, a, 'a@contoh.test')
      expect((await keadaan(d, a)).keadaan).toBe('DIPROSES')
      d.majuMenit(1)
      await d.jalankan()
      expect((await keadaan(d, a)).keadaan).toBe('SIAP')
    })
  })

  // Terjadi dengan akun nyata: folder akar yang terlalu dalam membuat Google menolak semua perubahan izin.
  it('arsip dan tautan sudah berisi: email tetap bisa diganti, ditambah, dan dicabut', async () => {
    await uji(async (d) => {
      const a = await d.pegawai('lama@contoh.test')
      const dokumen = await d.dokumen([await d.lampiran('Surat')])
      await d.tandai(dokumen)
      await d.samakanIzin()
      await d.buatTautan([dokumen])
      await d.jalankan()
      await simpan(d, a, 'baru@contoh.test')
      const b = await d.pegawai(null)
      await simpan(d, b, 'budi@contoh.test')
      expect(await d.jalankan()).toMatchObject({ gagal: 0 })
      expect(await d.pelihatDiDrive()).toEqual(['baru@contoh.test', 'budi@contoh.test'])
      expect((await keadaan(d, b)).keadaan).toBe('SIAP')
    })
  })

  it('izin lama yang gagal dicabut tidak menghalangi email baru; tetap tercatat dan dicoba lagi', async () => {
    await uji(async (d) => {
      const a = await d.pegawai('lama@contoh.test')
      const b = await d.pegawai(null)
      await d.samakanIzin()
      await simpan(d, a, 'baru@contoh.test')
      await simpan(d, b, 'budi@contoh.test')
      d.drive.failNext('deletePermission', 'PERMANEN')
      expect(await d.jalankan()).toMatchObject({ gagal: 1 })
      expect(await d.pelihatDiDrive()).toEqual(['baru@contoh.test', 'budi@contoh.test', 'lama@contoh.test'])
      expect((await d.izin()).map(row => row.email)).toEqual(['baru@contoh.test', 'budi@contoh.test', 'lama@contoh.test'])
      expect((await keadaan(d, a)).keadaan).toBe('SIAP')
      expect((await keadaan(d, b)).keadaan).toBe('SIAP')

      d.majuMenit(1)
      await d.periksa()
      expect(await d.pelihatDiDrive()).toEqual(['baru@contoh.test', 'budi@contoh.test'])
      expect((await d.izin()).map(row => row.email)).toEqual(['baru@contoh.test', 'budi@contoh.test'])
    })
  })

  it('respons hilang: izin yang sudah terbuat dicatat, bukan dibuat lagi', async () => {
    await uji(async (d) => {
      await d.pegawai('budi@contoh.test')
      d.drive.failNext('createPermission', 'SEMENTARA', { simpanObjek: true })
      await d.samakanIzin()
      expect((await d.izin()).filter(row => row.status === 'AKTIF')).toEqual([])
      d.majuMenit(2)
      await d.jalankan()
      expect(await d.izin()).toEqual([{ email: 'budi@contoh.test', status: 'AKTIF', permissionId: 'izin-budi@contoh.test' }])
      expect(buatIzin(d)).toHaveLength(1)
    })
  })

  it('link publik, editor, dan orang yang tidak tercatat dicabut; pemilik tidak disentuh', async () => {
    await uji(async (d) => {
      await d.pegawai('budi@contoh.test')
      await d.samakanIzin()
      const akar = d.drive.objects.get((await d.folder('AKAR')).driveId!)!
      akar.permissions.push(
        { id: 'anyoneWithLink', type: 'anyone', role: 'reader', email: null },
        { id: 'asing', type: 'user', role: 'reader', email: 'asing@contoh.test' },
      )
      akar.permissions.find(izin => izin.email === 'budi@contoh.test')!.role = 'writer'
      await d.samakanIzin()
      expect(akar.permissions).toEqual([IZIN_ROBOT, { id: 'izin-budi@contoh.test', type: 'user', role: 'reader', email: 'budi@contoh.test' }])
      expect(d.drive.calls.filter(call => call.method === 'deletePermission').map(call => (call.args[0] as { permissionId: string }).permissionId))
        .not.toContain('izin-pemilik')
    })
  })

  it('email lain milik akun Google yang sama: izinnya tidak ikut tercabut', async () => {
    await uji(async (d) => {
      const id = await d.pegawai('bu.di@contoh.test')
      const akar = await d.folder('AKAR')
      // Google menyamakan kedua alamat ini dan memberi satu ID izin.
      d.drive.objects.get(akar.driveId!)!.permissions.push({ id: 'izin-sama', type: 'user', role: 'reader', email: 'budi@contoh.test' })
      await d.tx.insert(app.driveIzin).values({ folderId: akar.id, email: 'bu.di@contoh.test', userId: id, permissionId: 'izin-sama', status: 'AKTIF' })
      await d.samakanIzin()
      expect(d.drive.calls.filter(call => call.method === 'deletePermission')).toEqual([])

      await simpan(d, id, 'budi@contoh.test')
      await d.jalankan()
      expect(await d.izin()).toEqual([{ email: 'budi@contoh.test', status: 'AKTIF', permissionId: 'izin-sama' }])
      expect(d.drive.calls.filter(call => call.method === 'deletePermission')).toEqual([])
    })
  })

  it('akun NONAKTIF hanya mencabut, tidak memberi', async () => {
    await uji(async (d) => {
      const id = await d.pegawai('lama@contoh.test')
      await d.samakanIzin()
      await d.nonaktifkanAkun()
      await simpan(d, id, 'baru@contoh.test')
      await d.jalankan()
      expect(await d.pelihatDiDrive()).toEqual([])
    })
  })

  it('folder akar hilang dari Drive: dibatalkan, bukan gagal; diberikan lagi setelah dibuat ulang', async () => {
    await uji(async (d) => {
      await d.pegawai('budi@contoh.test')
      await d.samakanIzin()
      d.drive.deleteObject((await d.folder('AKAR')).driveId!)
      expect(await d.samakanIzin()).toMatchObject({ gagal: 0, dibatalkan: 1 })
      await d.tandai(await d.dokumen([await d.lampiran('A')]))
      await d.periksa()
      await d.jalankan()
      expect(await d.pelihatDiDrive()).toEqual(['budi@contoh.test'])
      // Folder akar yang baru langsung dibagikan ke robot, sebelum isinya banyak.
      expect(d.drive.permissionsOf((await d.folder('AKAR')).driveId!)).toContainEqual(IZIN_ROBOT)
    })
  })

  it('bekerja per irisan 60 detik tanpa menambah hitungan percobaan', async () => {
    await uji(async (d) => {
      for (const nama of ['a', 'b', 'c']) await d.pegawai(`${nama}@contoh.test`)
      // Tiap pemberian izin memakan 45 detik.
      d.drive.failWhen((call) => {
        if (call.method === 'createPermission') d.majuMenit(0.75)
        return null
      })
      expect(await d.samakanIzin()).toMatchObject({ gagal: 0 })
      expect(await d.pelihatDiDrive()).toEqual(['a@contoh.test', 'b@contoh.test', 'c@contoh.test'])
      const [job] = await d.tx.select().from(app.driveJob).where(eq(app.driveJob.jenis, 'SINKRON_IZIN'))
      expect(job).toMatchObject({ status: 'SELESAI', percobaan: 0 })
    })
  })
})

describe('akun robot', () => {
  const robotDiKartu = async (d: Dunia) => (await muatArsipAdmin({
    executor: d.tx, kunciRobot: { ok: true, kunci: { email: EMAIL_ROBOT, privateKey: 'x' } },
  })).arsip!.robot

  /** Arsip yang foldernya belum dibagikan ke robot dan isinya sudah terlalu banyak untuk diatur akun kantor. */
  async function arsipPenuh(d: Dunia) {
    await d.tandai(await d.dokumen([await d.lampiran('Surat')]))
    await d.jalankan()
    const akar = d.drive.objects.get((await d.folder('AKAR')).driveId!)!
    akar.permissions = []
    return akar
  }

  it('folder belum dibagikan: ADMIN diberi tahu, dokumen tetap tersalin, dan pulih setelah dibagikan', async () => {
    await uji(async (d) => {
      const akar = await arsipPenuh(d)
      const budi = await d.pegawai('budi@contoh.test')
      expect(await d.samakanIzin()).toMatchObject({ gagal: 1 })
      expect(await robotDiKartu(d)).toEqual({ email: EMAIL_ROBOT, masalah: 'BELUM_DIBAGIKAN' })
      expect((await keadaan(d, budi)).keadaan).toBe('BELUM_TERSEDIA')
      const baru = await d.dokumen([await d.lampiran('Baru')])
      await d.tandai(baru)
      await d.jalankan()
      expect((await d.arsip(baru)).status).toBe('LENGKAP')

      akar.permissions.push({ ...IZIN_ROBOT })
      d.majuMenit(1)
      await d.periksa()
      expect(await robotDiKartu(d)).toEqual({ email: EMAIL_ROBOT, masalah: null })
      expect((await keadaan(d, budi)).keadaan).toBe('SIAP')
    })
  })

  it('kunci belum dipasang: tidak ada izin yang berubah; setelah dipasang, pemeriksaan menyusulkannya', async () => {
    await uji(async (d) => {
      const { robot } = d
      d.robot = null
      const budi = await d.pegawai('budi@contoh.test')
      expect(await d.samakanIzin()).toMatchObject({ gagal: 1 })
      expect(await d.pelihatDiDrive()).toEqual([])
      expect((await muatArsipAdmin({ executor: d.tx, kunciRobot: { ok: false, masalah: 'BELUM_DIPASANG' } })).arsip!.robot)
        .toEqual({ email: null, masalah: 'BELUM_DIPASANG' })
      d.robot = robot
      expect(await robotDiKartu(d)).toEqual({ email: EMAIL_ROBOT, masalah: null })
      d.majuMenit(1)
      await d.periksa()
      expect((await keadaan(d, budi)).keadaan).toBe('SIAP')
    })
  })
})

describe('izin yang ditemukan pemeriksaan', () => {
  const ANYONE = { id: 'anyoneWithLink', type: 'anyone', role: 'reader', email: null }

  it('izin yang dihapus langsung di Drive diberikan lagi', async () => {
    await uji(async (d) => {
      await d.pegawai('budi@contoh.test')
      await d.samakanIzin()
      d.drive.objects.get((await d.folder('AKAR')).driveId!)!.permissions = []
      await d.periksa()
      expect(await d.pelihatDiDrive()).toEqual(['budi@contoh.test'])
    })
  })

  it('link publik di satu folder dokumen dan satu file dicabut; izin warisan pegawai tetap', async () => {
    await uji(async (d) => {
      await d.pegawai('budi@contoh.test')
      const id = await d.dokumen([await d.lampiran('A'), await d.lampiran('B')])
      await d.tandai(id)
      await d.samakanIzin()
      const folder = d.drive.objects.get((await d.folder(`DOKUMEN:${id}`)).driveId!)!
      const [file] = d.drive.listChildren(folder.id)
      folder.permissions.push({ ...ANYONE })
      file.permissions.push({ id: 'asing', type: 'user', role: 'reader', email: 'asing@contoh.test' })

      const sebelum = d.drive.calls.length
      await d.periksa()
      expect(folder.permissions).toEqual([])
      expect(file.permissions).toEqual([])
      expect(d.drive.permissionsOf(file.id).map(izin => izin.email)).toContain('budi@contoh.test')
      expect(d.drive.calls.slice(sebelum).filter(call => call.method === 'deletePermission')).toHaveLength(2)
    })
  })

  it('link publik di folder akar cukup dicabut sekali, bukan per dokumen', async () => {
    await uji(async (d) => {
      await d.tandai(await d.dokumen([await d.lampiran('A')]), await d.dokumen([await d.lampiran('B')]))
      await d.jalankan()
      d.drive.objects.get((await d.folder('AKAR')).driveId!)!.permissions.push({ ...ANYONE })
      await d.periksa()
      expect(await d.pelihatDiDrive()).toEqual([])
      expect(await d.tx.select().from(app.driveJob).where(eq(app.driveJob.jenis, 'SINKRON_IZIN'))).toHaveLength(1)
    })
  })

  it('pencabutan yang dulu gagal diulang, termasuk di akun NONAKTIF', async () => {
    await uji(async (d) => {
      const id = await d.pegawai('budi@contoh.test')
      await d.samakanIzin()
      await d.tx.update(users).set({ isActive: false }).where(eq(users.id, id))
      d.drive.failNext('deletePermission', 'PERMANEN')
      expect(await d.samakanIzin()).toMatchObject({ gagal: 1 })
      const lama = d.akunId
      const akarLama = (await d.folder('AKAR')).driveId!
      await d.nonaktifkanAkun()
      d.akunId = await d.akun('AKTIF')
      expect(d.akunId).not.toBe(lama)
      await d.periksa()
      expect(d.drive.permissionsOf(akarLama).map(izin => izin.role)).toEqual(['owner', 'writer'])
    })
  })
})

describe('email di Profil', () => {
  it('lima keadaan kartu; Kasubag mendapat link tanpa mengisi email', async () => {
    await uji(async (d) => {
      const id = await d.pegawai(null)
      await d.tx.update(users).set({ email: 'ketikan.admin@contoh.test' }).where(eq(users.id, id))
      expect(await keadaan(d, id)).toEqual({
        keadaan: 'BELUM_DIISI', email: null, email_awal: 'ketikan.admin@contoh.test', url: null, bisa_dibuka: false, boleh_kosong: false,
      })
      expect(await keadaan(d, id, true)).toMatchObject({ keadaan: 'BELUM_DIISI', url: 'https://drive.google.com/akar', boleh_kosong: true })

      await simpan(d, id, 'budi@contoh.test')
      expect(await keadaan(d, id)).toMatchObject({ keadaan: 'DIPROSES', email: 'budi@contoh.test', url: null })
      await d.jalankan()
      expect(await keadaan(d, id)).toEqual({
        keadaan: 'SIAP', email: 'budi@contoh.test', email_awal: 'budi@contoh.test', url: 'https://drive.google.com/akar',
        bisa_dibuka: false, boleh_kosong: false,
      })

      expect(await jawabBisaDibuka({ userId: id, now: d.sekarang, executor: d.tx })).toBe(true)
      expect(await keadaan(d, id)).toMatchObject({ bisa_dibuka: true })

      // Akun yang perlu dihubungkan ulang: yang sudah punya akses tetap bisa membuka.
      await d.tx.update(app.googleDriveAkun).set({ perluHubungUlangSejak: d.sekarang }).where(eq(app.googleDriveAkun.id, d.akunId))
      expect((await keadaan(d, id)).keadaan).toBe('SIAP')
      await simpan(d, id, 'baru@contoh.test')
      expect(await keadaan(d, id)).toMatchObject({ keadaan: 'BELUM_TERSEDIA', email: 'baru@contoh.test', bisa_dibuka: false })
    })
    await uji(async (d) => {
      expect((await keadaan(d, await d.pegawai(null))).keadaan).toBe('BELUM_TERSEDIA')
    }, { tanpaAkun: true })
  })

  it('link folder akar yang belum tercatat diambil sekalian', async () => {
    await uji(async (d) => {
      await d.tx.update(app.driveFolder).set({ url: null }).where(eq(app.driveFolder.akunId, d.akunId))
      const id = await d.pegawai('budi@contoh.test')
      await d.samakanIzin()
      expect((await keadaan(d, id)).url).toBe(`https://drive.google.com/drive/folders/${(await d.folder('AKAR')).driveId}`)
    })
  })

  it('ganti email: yang lama dicabut, yang baru diberi, dan audit memuat keduanya', async () => {
    await uji(async (d) => {
      const id = await d.pegawai('lama@contoh.test')
      await d.samakanIzin()
      await simpan(d, id, 'baru@contoh.test')
      expect(await d.antrean()).toMatchObject([{ jenis: 'SINKRON_IZIN', prioritas: 0 }])
      await d.jalankan()
      expect(await d.pelihatDiDrive()).toEqual(['baru@contoh.test'])
      const [profil] = await d.tx.select({ email: users.email }).from(users).where(eq(users.id, id))
      expect(profil.email).toBe('baru@contoh.test')
      const audit = await d.tx.select().from(auditLog).where(and(eq(auditLog.entityId, id), eq(auditLog.aksi, 'EMAIL_DRIVE_DIUBAH')))
      expect(audit).toMatchObject([{
        entityType: 'PENGGUNA', actorUserId: id, metadataSnapshot: { email_lama: 'lama@contoh.test', email_baru: 'baru@contoh.test' },
      }])
    })
  })

  it('email pegawai lain dan email akun kantor ditolak; salah ketik ADMIN di akun lain tidak menghalangi', async () => {
    await uji(async (d) => {
      const id = await d.pegawai(null)
      await d.pegawai('budi@contoh.test')
      const salahKetik = await d.pegawai(null)
      await d.tx.update(users).set({ email: 'siti@contoh.test' }).where(eq(users.id, salahKetik))

      await expect(simpan(d, id, 'budi@contoh.test')).rejects.toMatchObject({ kode: 'EMAIL_MILIK_PEGAWAI_LAIN' })
      await expect(simpan(d, id, (await d.dataAkun()).email)).rejects.toMatchObject({ kode: 'EMAIL_AKUN_KANTOR' })
      expect(await d.antrean()).toEqual([])
      await simpan(d, id, 'siti@contoh.test')
      expect((await keadaan(d, id)).email).toBe('siti@contoh.test')
    })
  })

  it('hanya Kasubag yang boleh mengosongkan; aksesnya dicabut', async () => {
    await uji(async (d) => {
      const id = await d.pegawai('siti@contoh.test', { peran: 'KEPALA_SUB_BAGIAN_UMUM' })
      await d.samakanIzin()
      const galat = await simpan(d, id, '').catch((error: unknown) => error)
      expect(galat).toBeInstanceOf(EmailAksesError)
      expect(galat).toMatchObject({ kode: 'EMAIL_WAJIB' })
      await simpan(d, id, '', true)
      await d.jalankan()
      expect(await d.pelihatDiDrive()).toEqual([])
      expect(await keadaan(d, id, true)).toMatchObject({ keadaan: 'BELUM_DIISI', email: null, email_awal: null })
    })
  })

  it('jawaban cek buka ditolak bila belum ada akses', async () => {
    await uji(async (d) => {
      expect(await jawabBisaDibuka({ userId: await d.pegawai(null), now: d.sekarang, executor: d.tx })).toBe(false)
      expect(await jawabBisaDibuka({ userId: await d.pegawai('x@contoh.test'), now: d.sekarang, executor: d.tx })).toBe(false)
    })
  })
})
