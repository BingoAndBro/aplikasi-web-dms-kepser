// Migrasi 0027 (arsip Google Drive) dan 0028 (catatan lama dibuang) dijalankan dari basis data yang sudah berisi
// tautan, akun, dan antrean lama. Tiap tes memakai basis data sementaranya sendiri,
// karena yang diuji adalah keadaan sebelum dan sesudah migrasi.
import { readFileSync } from 'node:fs'
import { randomBytes, randomUUID } from 'node:crypto'
import { Pool } from 'pg'
import { afterEach, describe, expect, it } from 'vitest'

import { buatBasisDataSementara, jalankanMigrasi, type BasisDataSementara } from '../helpers/basis-data-sementara'

let basisData: BasisDataSementara | undefined
let pool: Pool | undefined

afterEach(async () => {
  await pool?.end()
  await basisData?.hapus()
  pool = undefined
  basisData = undefined
}, 60_000)

async function kueri<T extends Record<string, unknown>>(teks: string, nilai: unknown[] = []): Promise<T[]> {
  return (await pool!.query<T>(teks, nilai)).rows
}

async function siapkan0026(): Promise<{ userId: string }> {
  basisData = await buatBasisDataSementara('mig')
  pool = new Pool({ connectionString: basisData.url })
  await jalankanMigrasi(pool, { sampai: 26 })
  return { userId: await sisip('auth.users', { username: 'mig', display_name: 'mig', password_hash: 'x' }) }
}

async function sisip(tabel: string, nilai: Record<string, unknown>): Promise<string> {
  const kolom = Object.keys(nilai)
  const [row] = await kueri<{ id: string }>(
    `insert into ${tabel} (${kolom.join(', ')}) values (${kolom.map((_, i) => `$${i + 1}`).join(', ')}) returning id`,
    Object.values(nilai),
  )
  return row.id
}

const akunLama = (userId: string, status: 'AKTIF' | 'NONAKTIF' | 'DIPUTUS', rootFolderId: string | null) =>
  sisip('app.google_drive_akun', {
    email: `${randomUUID()}@example.test`, status, root_folder_id: rootFolderId, dihubungkan_oleh: userId,
  })

const tautanDriveLama = (userId: string, akunId: string, dicabut: boolean) =>
  sisip('app.laporan_tautan', {
    token: randomBytes(24).toString('base64url'),
    sumber: 'LAPORAN_SAYA',
    akses: 'DRIVE',
    judul: 'Tautan lama',
    created_by: userId,
    drive_akun_id: akunId,
    drive_status: dicabut ? 'DIHAPUS' : 'SIAP',
    revoked_at: dicabut ? new Date() : null,
  })

const jobLama = (akunId: string, tautanId: string, jenis: string, status: string) =>
  sisip('app.drive_job', { jenis, akun_id: akunId, tautan_id: tautanId, prioritas: 0, status })

/** Isi migrasi dijalankan ulang di luar jurnal, seperti bila tercatat dua kali. */
async function jalankanUlang(nama: string): Promise<void> {
  for (const perintah of readFileSync(`drizzle/${nama}.sql`, 'utf8').split('--> statement-breakpoint')) {
    await pool!.query(perintah)
  }
}

// Tiap tes membuat basis data sendiri dan menjalankan semua migrasi.
describe('migrasi 0027_arsip_drive', { timeout: 60_000 }, () => {
  it('mengisi target_id, menyalin folder akar, membatalkan job akun yang diputus, dan aman diulang', async () => {
    const { userId } = await siapkan0026()
    const aktif = await akunLama(userId, 'AKTIF', 'akar-aktif')
    await akunLama(userId, 'NONAKTIF', null)
    const diputus = await akunLama(userId, 'DIPUTUS', 'akar-diputus')
    const tautan = await tautanDriveLama(userId, aktif, true)
    const tautanDiputus = await tautanDriveLama(userId, diputus, true)
    const selesai = await jobLama(aktif, tautan, 'HAPUS_TAUTAN', 'SELESAI')
    const gagal = await jobLama(aktif, tautan, 'HAPUS_FILE', 'GAGAL')
    const tersisa = await jobLama(diputus, tautanDiputus, 'HAPUS_TAUTAN', 'MENUNGGU')

    await jalankanMigrasi(pool!, { sampai: 27 })
    await jalankanUlang('0027_arsip_drive')

    const job = await kueri<{ id: string; selesai_pada: Date | null }>(
      'select id, target_id, tautan_id, status, selesai_pada from app.drive_job',
    )
    const cari = (id: string) => job.find(row => row.id === id)
    expect(cari(selesai)).toMatchObject({ target_id: tautan, tautan_id: tautan, status: 'SELESAI' })
    expect(cari(gagal)).toMatchObject({ target_id: tautan, status: 'GAGAL' })
    expect(cari(tersisa)).toMatchObject({ target_id: tautanDiputus, status: 'DIBATALKAN' })
    expect(cari(tersisa)?.selesai_pada).not.toBeNull()

    expect(await kueri(
      'select akun_id, kunci, nama, drive_id, induk_id, selaras from app.drive_folder order by drive_id',
    )).toEqual([
      { akun_id: aktif, kunci: 'AKAR', nama: 'DMS Kepser', drive_id: 'akar-aktif', induk_id: null, selaras: true },
      { akun_id: diputus, kunci: 'AKAR', nama: 'DMS Kepser', drive_id: 'akar-diputus', induk_id: null, selaras: true },
    ])
  })

  it('tetap aman diulang setelah versi baru dipakai: tautan aktif dan job baru tidak tersentuh', async () => {
    const { userId } = await siapkan0026()
    await jalankanMigrasi(pool!, { sampai: 27 })
    const akun = await akunLama(userId, 'AKTIF', null)
    const tautan = await tautanDriveLama(userId, akun, false)
    const job = await sisip('app.drive_job', {
      jenis: 'HAPUS_TAUTAN', akun_id: akun, target_id: tautan, prioritas: 0, status: 'MENUNGGU',
    })

    await jalankanUlang('0027_arsip_drive')

    expect(await kueri('select status from app.drive_job where id = $1', [job])).toEqual([{ status: 'MENUNGGU' }])
  })

  it.each([
    ['masih ada tautan Google Drive yang belum dicabut', false, null, /tautan Google Drive yang belum dicabut/],
    ['penghapusan di akun yang masih terhubung belum selesai', true, 'MENUNGGU', /penghapusan salinan yang belum selesai/],
    ['penghapusan sedang berjalan', true, 'PROSES', /penghapusan salinan yang belum selesai/],
  ])('berhenti tanpa mengubah apa pun bila %s', async (_judul, dicabut, statusJob, pesan) => {
    const { userId } = await siapkan0026()
    const akun = await akunLama(userId, 'NONAKTIF', null)
    const tautan = await tautanDriveLama(userId, akun, dicabut)
    if (statusJob) await jobLama(akun, tautan, 'HAPUS_TAUTAN', statusJob)

    const galat = await jalankanMigrasi(pool!, { sampai: 27 }).then(() => null, (error: unknown) => error as Error & { cause?: Error })
    expect(`${galat?.message} ${galat?.cause?.message}`).toMatch(pesan)
    expect(await kueri(
      "select 1 from information_schema.columns where table_schema = 'app' and column_name = 'target_id'",
    )).toEqual([])
  })
})

describe('migrasi 0028_hapus_salinan_tautan_lama', { timeout: 60_000 }, () => {
  const kolomLama = () => kueri<{ nama: string }>(
    `select table_name || '.' || column_name as nama from information_schema.columns where table_schema = 'app'
      and (table_name, column_name) in (('drive_job', 'tautan_id'), ('google_drive_akun', 'root_folder_id'), ('laporan_tautan', 'drive_folder_id'),
        ('laporan_tautan', 'drive_daftar_isi_file_id'), ('laporan_tautan', 'drive_folder_dicoba_pada'), ('laporan_tautan', 'drive_dokumen_dilewati'))`,
  )
  const tabelFile = async () => (await kueri("select to_regclass('app.laporan_tautan_drive_file')::text as nama"))[0].nama
  const fileLama = (tautanId: string, status: string) => sisip('app.laporan_tautan_drive_file', {
    tautan_id: tautanId, sumber: 'DOKUMEN', dokumen_id: randomUUID(), lampiran_index: 0, kunci_lampiran: randomUUID(),
    nama_file: 'a.pdf', label_dokumen: 'a', urutan: 0, content_type: 'application/pdf', status,
  })

  it('membuang tabel dan kolom lama, menyisakan tautan, job, dan akun; aman diulang', async () => {
    const { userId } = await siapkan0026()
    const akun = await akunLama(userId, 'AKTIF', 'akar')
    const dicabut = await tautanDriveLama(userId, akun, true)
    await jobLama(akun, dicabut, 'HAPUS_FILE', 'SELESAI')
    await jalankanMigrasi(pool!, { sampai: 27 })
    await fileLama(dicabut, 'MENGHAPUS')
    const baru = await tautanDriveLama(userId, akun, false)
    expect(await kolomLama()).toHaveLength(6)

    await jalankanMigrasi(pool!)
    await jalankanUlang('0028_hapus_salinan_tautan_lama')

    expect(await kolomLama()).toEqual([])
    expect(await tabelFile()).toBeNull()
    expect((await kueri<{ id: string }>('select id from app.laporan_tautan')).map(row => row.id).sort()).toEqual([dicabut, baru].sort())
    expect(await kueri('select jenis, target_id, status from app.drive_job')).toEqual([{ jenis: 'HAPUS_FILE', target_id: dicabut, status: 'SELESAI' }])
    expect(await kueri('select kunci, drive_id from app.drive_folder')).toEqual([{ kunci: 'AKAR', drive_id: 'akar' }])
  })

  it.each(['MENUNGGU', 'TERUNGGAH', 'MENGHAPUS'])('berhenti tanpa mengubah apa pun bila file %s tautannya belum dicabut', async (status) => {
    const { userId } = await siapkan0026()
    await jalankanMigrasi(pool!, { sampai: 27 })
    const akun = await akunLama(userId, 'AKTIF', null)
    await fileLama(await tautanDriveLama(userId, akun, false), status)

    const galat = await jalankanMigrasi(pool!).then(() => null, (error: unknown) => error as Error & { cause?: Error })
    expect(`${galat?.message} ${galat?.cause?.message}`).toMatch(/Migrasi 0028 berhenti/)
    expect(await kolomLama()).toHaveLength(6)
    expect(await tabelFile()).not.toBeNull()
  })
})
