// Integration test antrean app.drive_job (tautan dan arsip Google Drive).
// Menyambung ke PostgreSQL ASLI karena yang diuji adalah SQL klaim
// (`FOR UPDATE OF j SKIP LOCKED`), ON CONFLICT pada partial unique index, dan
// update bersyarat status -- hal yang tidak bisa dibuktikan dengan `db` tiruan.
//
// Prasyarat dan cara jalan: lihat dokumen-transaksi-permintaan-fk.test.ts
// (`pnpm test:integration`, Postgres lokal + migrasi + seed). Hampir semua data
// uji dibuat di transaksi yang di-ROLLBACK (dengan executor = tx). Tes
// klaim bersamaan butuh data yang ter-commit; datanya dihapus di `finally`.

import { randomBytes, randomUUID } from 'node:crypto'
import { eq, sql } from 'drizzle-orm'
import { drizzle } from 'drizzle-orm/node-postgres'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'

if (!process.env.DATABASE_URL) {
  process.loadEnvFile('.env')
}

type ClientModule = typeof import('#/db/client')
type AppSchema = typeof import('#/db/schema/app')
type JobsModule = typeof import('#/lib/google-drive/jobs')
type Tx = Parameters<Parameters<ClientModule['db']['transaction']>[0]>[0]

let client: ClientModule
let app: AppSchema
let jobs: JobsModule
let userId: string

const NOW = new Date('2026-10-22T03:00:00.000Z')
const MENIT = 60_000
const at = (offsetMs: number) => new Date(NOW.getTime() + offsetMs)

class Rollback extends Error {}

beforeAll(async () => {
  client = await import('#/db/client')
  app = await import('#/db/schema/app')
  jobs = await import('#/lib/google-drive/jobs')
  const user = await client.pool.query<{ id: string }>('select id from auth.users limit 1')
  if (!user.rows[0]) {
    throw new Error('DB tes perlu minimal 1 user (jalankan seed, lihat sections/index.md).')
  }
  userId = user.rows[0].id
})

afterAll(async () => {
  await client?.pool.end()
})

/** Transaksi rollback dengan antrean yang dikosongkan (hanya di dalam transaksi ini). */
async function inRollback(run: (tx: Tx) => Promise<void>) {
  await expect(client.db.transaction(async (tx) => {
    await tx.delete(app.driveJob)
    await run(tx)
    throw new Rollback()
  })).rejects.toBeInstanceOf(Rollback)
}

type Executor = Pick<ClientModule['db'], 'insert'>

async function insertAkun(tx: Executor, values: { status?: 'AKTIF' | 'NONAKTIF' | 'DIPUTUS'; perluHubungUlang?: boolean } = {}) {
  const [row] = await tx.insert(app.googleDriveAkun).values({
    email: `jobs-${randomUUID()}@example.test`,
    status: values.status ?? 'NONAKTIF',
    perluHubungUlangSejak: values.perluHubungUlang ? at(-MENIT) : null,
    dihubungkanOleh: userId,
  }).returning({ id: app.googleDriveAkun.id })
  return row.id
}

async function insertTautan(tx: Executor, akunId: string) {
  const [row] = await tx.insert(app.laporanTautan).values({
    token: randomBytes(24).toString('base64url'),
    sumber: 'LAPORAN_KEGIATAN',
    akses: 'DRIVE',
    judul: 'Uji antrean Drive',
    createdBy: userId,
    driveAkunId: akunId,
    driveStatus: 'MENUNGGU',
  }).returning({ id: app.laporanTautan.id })
  return row.id
}

async function fixture(tx: Executor, akun: Parameters<typeof insertAkun>[1] = {}) {
  const akunId = await insertAkun(tx, akun)
  return { akunId, targetId: await insertTautan(tx, akunId) }
}

async function loadJob(tx: Tx, id: string) {
  const [row] = await tx.select().from(app.driveJob).where(eq(app.driveJob.id, id))
  return row
}

async function claimProses(tx: Tx, jenis: 'SINKRON_TAUTAN' | 'HAPUS_TAUTAN' = 'SINKRON_TAUTAN') {
  const { akunId, targetId } = await fixture(tx)
  const id = await jobs.enqueueDriveJob(tx, { jenis, akunId, targetId, now: NOW })
  const claimed = await jobs.claimNextDriveJob({ now: NOW, executor: tx })
  expect(claimed?.id).toBe(id)
  return { id, akunId, targetId }
}

describe('enqueueDriveJob', () => {
  it('membuat job MENUNGGU dengan prioritas sesuai jenis di dalam transaksi pemanggil', async () => {
    await inRollback(async (tx) => {
      const { akunId, targetId } = await fixture(tx)
      const sinkron = await jobs.enqueueDriveJob(tx, { jenis: 'SINKRON_TAUTAN', akunId, targetId, now: NOW })
      const hapus = await jobs.enqueueDriveJob(tx, { jenis: 'HAPUS_FILE', akunId, targetId, now: NOW })

      expect(await loadJob(tx, sinkron)).toMatchObject({
        jenis: 'SINKRON_TAUTAN', status: 'MENUNGGU', prioritas: 15, percobaan: 0, jadwalBerikut: NOW, akunId, targetId,
      })
      expect(await loadJob(tx, hapus)).toMatchObject({ jenis: 'HAPUS_FILE', status: 'MENUNGGU', prioritas: 0 })
    })
  })

  it('enqueue kedua (akun, jenis, target) yang masih MENUNGGU tidak membuat baris baru; jadwal dan prioritas ambil yang lebih awal', async () => {
    await inRollback(async (tx) => {
      const { akunId, targetId } = await fixture(tx)
      const first = await jobs.enqueueDriveJob(tx, { jenis: 'HAPUS_FILE', akunId, targetId, now: at(10 * MENIT) })
      const second = await jobs.enqueueDriveJob(tx, { jenis: 'HAPUS_FILE', akunId, targetId, now: NOW })
      const third = await jobs.enqueueDriveJob(tx, { jenis: 'HAPUS_FILE', akunId, targetId, now: at(20 * MENIT) })

      expect(second).toBe(first)
      expect(third).toBe(first)
      const rows = await tx.select().from(app.driveJob).where(eq(app.driveJob.targetId, targetId))
      expect(rows).toHaveLength(1)
      expect(rows[0].jadwalBerikut).toEqual(NOW)

      const dokumen = { jenis: 'SINKRON_DOKUMEN', akunId, targetId: randomUUID(), now: NOW } as const
      const lambat = await jobs.enqueueDriveJob(tx, { ...dokumen, jadwal: at(60 * MENIT), prioritas: 40 })
      expect(await loadJob(tx, lambat)).toMatchObject({ jadwalBerikut: at(60 * MENIT), prioritas: 40 })
      await jobs.enqueueDriveJob(tx, { ...dokumen, prioritas: 0 })
      await jobs.enqueueDriveJob(tx, dokumen)
      expect(await loadJob(tx, lambat)).toMatchObject({ jadwalBerikut: NOW, prioritas: 0 })
    })
  })

  it('target yang sama di dua akun punya jobnya masing-masing', async () => {
    await inRollback(async (tx) => {
      const targetId = randomUUID()
      const satu = await jobs.enqueueDriveJob(tx, { jenis: 'SINKRON_DOKUMEN', akunId: await insertAkun(tx), targetId, now: NOW })
      const dua = await jobs.enqueueDriveJob(tx, { jenis: 'SINKRON_DOKUMEN', akunId: await insertAkun(tx), targetId, now: NOW })
      expect(dua).not.toBe(satu)
    })
  })
})

describe('claimNextDriveJob', () => {
  it('memilih HAPUS_* lebih dulu, lalu jadwal_berikut terlama; menandai PROSES + dikunci_pada', async () => {
    await inRollback(async (tx) => {
      const a = await fixture(tx)
      const b = await fixture(tx)
      const sinkronLama = await jobs.enqueueDriveJob(tx, { jenis: 'SINKRON_TAUTAN', ...a, now: at(-30 * MENIT) })
      const sinkronBaru = await jobs.enqueueDriveJob(tx, { jenis: 'SINKRON_TAUTAN', ...b, now: at(-20 * MENIT) })
      const c = await fixture(tx)
      const hapus = await jobs.enqueueDriveJob(tx, { jenis: 'HAPUS_TAUTAN', ...c, now: at(-MENIT) })

      const first = await jobs.claimNextDriveJob({ now: NOW, executor: tx })
      expect(first).toMatchObject({ id: hapus, jenis: 'HAPUS_TAUTAN', status: 'PROSES', dikunciPada: NOW, targetId: c.targetId })
      expect((await jobs.claimNextDriveJob({ now: NOW, executor: tx }))?.id).toBe(sinkronLama)
      expect((await jobs.claimNextDriveJob({ now: NOW, executor: tx }))?.id).toBe(sinkronBaru)
      expect(await jobs.claimNextDriveJob({ now: NOW, executor: tx })).toBeNull()
      expect(await loadJob(tx, sinkronLama)).toMatchObject({ status: 'PROSES', dikunciPada: NOW })
    })
  })

  it('melewati job yang targetnya sedang PROSES, apa pun jenisnya, dan tidak membuat runner berputar', async () => {
    await inRollback(async (tx) => {
      const { id, akunId, targetId } = await claimProses(tx)
      const hapus = await jobs.enqueueDriveJob(tx, { jenis: 'HAPUS_TAUTAN', akunId, targetId, now: at(-MENIT) })

      expect(await jobs.claimNextDriveJob({ now: NOW, executor: tx })).toBeNull()
      // Yang ditunggu adalah batas macet job PROSES, bukan jadwal job hapus yang sudah lewat.
      expect(await jobs.nextScheduledAt({ executor: tx })).toEqual(at(15 * MENIT))

      await jobs.completeDriveJob(id, { status: 'SELESAI', now: NOW, executor: tx })
      expect((await jobs.claimNextDriveJob({ now: NOW, executor: tx }))?.id).toBe(hapus)
    })
  })

  it('tidak mengklaim job berjadwal di masa depan; nextScheduledAt mengembalikan waktu itu', async () => {
    await inRollback(async (tx) => {
      const { akunId, targetId } = await fixture(tx)
      await jobs.enqueueDriveJob(tx, { jenis: 'SINKRON_TAUTAN', akunId, targetId, now: at(5 * MENIT) })

      expect(await jobs.claimNextDriveJob({ now: NOW, executor: tx })).toBeNull()
      expect(await jobs.nextScheduledAt({ executor: tx })).toEqual(at(5 * MENIT))
      expect((await jobs.claimNextDriveJob({ now: at(5 * MENIT), executor: tx }))?.targetId).toBe(targetId)
    })
  })

  it('nextScheduledAt null bila antrean kosong', async () => {
    await inRollback(async (tx) => {
      expect(await jobs.nextScheduledAt({ executor: tx })).toBeNull()
    })
  })

  it('PROSES yang dikunci 16 menit lalu diklaim ulang; 14 menit lalu tidak', async () => {
    await inRollback(async (tx) => {
      const { id } = await claimProses(tx)
      expect(await jobs.claimNextDriveJob({ now: at(14 * MENIT), executor: tx })).toBeNull()
      const reclaimed = await jobs.claimNextDriveJob({ now: at(16 * MENIT), executor: tx })
      expect(reclaimed).toMatchObject({ id, status: 'PROSES', dikunciPada: at(16 * MENIT) })
    })
  })

  it('nextScheduledAt juga membangunkan runner untuk PROSES yang akan macet', async () => {
    await inRollback(async (tx) => {
      await claimProses(tx)
      expect(await jobs.nextScheduledAt({ executor: tx })).toEqual(at(15 * MENIT))
    })
  })

  it('job akun yang perlu dihubungkan ulang tidak diklaim dan tidak menjadwalkan runner', async () => {
    await inRollback(async (tx) => {
      const { akunId, targetId } = await fixture(tx, { perluHubungUlang: true })
      await jobs.enqueueDriveJob(tx, { jenis: 'SINKRON_TAUTAN', akunId, targetId, now: at(-MENIT) })
      expect(await jobs.claimNextDriveJob({ now: NOW, executor: tx })).toBeNull()
      expect(await jobs.nextScheduledAt({ executor: tx })).toBeNull()
    })
  })

  it('job akun DIPUTUS tetap diklaim agar handler bisa menandainya GAGAL', async () => {
    await inRollback(async (tx) => {
      const { akunId, targetId } = await fixture(tx, { status: 'DIPUTUS' })
      await jobs.enqueueDriveJob(tx, { jenis: 'HAPUS_TAUTAN', akunId, targetId, now: at(-MENIT) })
      expect((await jobs.claimNextDriveJob({ now: NOW, executor: tx }))?.akunId).toBe(akunId)
    })
  })
})

describe('completeDriveJob', () => {
  it('PROSES -> SELESAI/DIBATALKAN dengan selesai_pada dan dikunci_pada dikosongkan', async () => {
    await inRollback(async (tx) => {
      const { id } = await claimProses(tx)
      expect(await jobs.completeDriveJob(id, { status: 'SELESAI', now: at(MENIT), executor: tx })).toBe(true)
      expect(await loadJob(tx, id)).toMatchObject({ status: 'SELESAI', selesaiPada: at(MENIT), dikunciPada: null })

      const other = await claimProses(tx, 'HAPUS_TAUTAN')
      expect(await jobs.completeDriveJob(other.id, { status: 'DIBATALKAN', now: at(MENIT), executor: tx })).toBe(true)
      expect(await loadJob(tx, other.id)).toMatchObject({ status: 'DIBATALKAN', selesaiPada: at(MENIT) })
    })
  })

  it('job yang bukan PROSES tidak berubah', async () => {
    await inRollback(async (tx) => {
      const { akunId, targetId } = await fixture(tx)
      const id = await jobs.enqueueDriveJob(tx, { jenis: 'SINKRON_TAUTAN', akunId, targetId, now: NOW })
      expect(await jobs.completeDriveJob(id, { status: 'SELESAI', now: NOW, executor: tx })).toBe(false)
      expect(await loadJob(tx, id)).toMatchObject({ status: 'MENUNGGU', selesaiPada: null })
    })
  })
})

describe('failDriveJob', () => {
  it('SEMENTARA -> MENUNGGU dengan jeda 1 menit, percobaan + 1, galat tersimpan', async () => {
    await inRollback(async (tx) => {
      const { id } = await claimProses(tx)
      const status = await jobs.failDriveJob(id, {
        kategori: 'SEMENTARA', pesan: 'Gangguan sementara saat menghubungi Google Drive', now: NOW, executor: tx,
      })
      expect(status).toBe('MENUNGGU')
      expect(await loadJob(tx, id)).toMatchObject({
        status: 'MENUNGGU',
        percobaan: 1,
        jadwalBerikut: at(MENIT),
        dikunciPada: null,
        selesaiPada: null,
        galatKategori: 'SEMENTARA',
        galatPesan: 'Gangguan sementara saat menghubungi Google Drive',
      })
    })
  })

  it('SEMENTARA setelah 8 percobaan ulang -> GAGAL', async () => {
    await inRollback(async (tx) => {
      const { id } = await claimProses(tx)
      await tx.update(app.driveJob).set({ percobaan: 8 }).where(eq(app.driveJob.id, id))
      expect(await jobs.failDriveJob(id, { kategori: 'SEMENTARA', pesan: 'x', now: NOW, executor: tx })).toBe('GAGAL')
      expect(await loadJob(tx, id)).toMatchObject({ status: 'GAGAL', percobaan: 9, selesaiPada: NOW })
    })
  })

  it('TOKEN_TIDAK_VALID -> MENUNGGU segera, percobaan tetap', async () => {
    await inRollback(async (tx) => {
      const { id } = await claimProses(tx)
      await tx.update(app.driveJob).set({ percobaan: 3 }).where(eq(app.driveJob.id, id))
      expect(await jobs.failDriveJob(id, { kategori: 'TOKEN_TIDAK_VALID', pesan: 'x', now: at(MENIT), executor: tx }))
        .toBe('MENUNGGU')
      expect(await loadJob(tx, id)).toMatchObject({
        status: 'MENUNGGU', percobaan: 3, jadwalBerikut: at(MENIT), galatKategori: 'TOKEN_TIDAK_VALID',
      })
    })
  })

  it('KUOTA_PENUH -> GAGAL langsung; galat_pesan dipotong 200 karakter', async () => {
    await inRollback(async (tx) => {
      const { id } = await claimProses(tx)
      expect(await jobs.failDriveJob(id, { kategori: 'KUOTA_PENUH', pesan: 'k'.repeat(500), now: NOW, executor: tx }))
        .toBe('GAGAL')
      const row = await loadJob(tx, id)
      expect(row).toMatchObject({ status: 'GAGAL', percobaan: 0, selesaiPada: NOW, galatKategori: 'KUOTA_PENUH' })
      expect(row.galatPesan).toHaveLength(200)
    })
  })

  it('job yang bukan PROSES tidak berubah (null)', async () => {
    await inRollback(async (tx) => {
      const { akunId, targetId } = await fixture(tx)
      const id = await jobs.enqueueDriveJob(tx, { jenis: 'SINKRON_TAUTAN', akunId, targetId, now: NOW })
      expect(await jobs.failDriveJob(id, { kategori: 'KUOTA_PENUH', pesan: 'x', now: NOW, executor: tx })).toBeNull()
      expect(await loadJob(tx, id)).toMatchObject({ status: 'MENUNGGU', galatKategori: null })
    })
  })

  it('bila sudah ada job MENUNGGU kembar (enqueue saat PROSES), job ini DIBATALKAN dan kerja tetap menunggu', async () => {
    await inRollback(async (tx) => {
      const { id, akunId, targetId } = await claimProses(tx, 'HAPUS_TAUTAN')
      const sibling = await jobs.enqueueDriveJob(tx, {
        jenis: 'HAPUS_TAUTAN', akunId, targetId, now: NOW, jadwal: at(60 * MENIT), prioritas: 40,
      })
      expect(sibling).not.toBe(id)

      expect(await jobs.failDriveJob(id, { kategori: 'SEMENTARA', pesan: 'x', now: NOW, executor: tx })).toBe('MENUNGGU')
      expect(await loadJob(tx, id)).toMatchObject({ status: 'DIBATALKAN', selesaiPada: NOW, galatKategori: 'SEMENTARA' })
      // Kembarannya mewarisi jadwal dan prioritas yang lebih awal.
      expect(await loadJob(tx, sibling)).toMatchObject({ status: 'MENUNGGU', jadwalBerikut: at(MENIT), prioritas: 0 })
    })
  })
})

describe('lanjutkanDriveJob', () => {
  it('PROSES -> MENUNGGU dengan jadwal now + ms (bawaan segera), percobaan tetap', async () => {
    await inRollback(async (tx) => {
      const { id } = await claimProses(tx)
      await tx.update(app.driveJob).set({ percobaan: 2 }).where(eq(app.driveJob.id, id))
      expect(await jobs.lanjutkanDriveJob(id, { now: NOW, ms: 30_000, executor: tx })).toBe(true)
      expect(await loadJob(tx, id)).toMatchObject({
        status: 'MENUNGGU', percobaan: 2, jadwalBerikut: at(30_000), dikunciPada: null,
      })
      expect(await jobs.lanjutkanDriveJob(id, { now: NOW, executor: tx })).toBe(false)

      await jobs.claimNextDriveJob({ now: at(MENIT), executor: tx })
      expect(await jobs.lanjutkanDriveJob(id, { now: at(MENIT), executor: tx })).toBe(true)
      expect(await loadJob(tx, id)).toMatchObject({ status: 'MENUNGGU', percobaan: 2, jadwalBerikut: at(MENIT) })
    })
  })
})

describe('resetFailedDeletionJobs', () => {
  type Jenis = 'SINKRON_TAUTAN' | 'HAPUS_TAUTAN' | 'HAPUS_FILE'
  async function gagal(tx: Tx, f: { akunId: string; targetId: string }, jenis: Jenis, kategori: 'PERMANEN' | 'SEMENTARA' | 'AKUN_DIPUTUS', selesai = NOW) {
    const [row] = await tx.insert(app.driveJob).values({
      jenis, akunId: f.akunId, targetId: f.targetId, prioritas: jobs.DRIVE_JOB_PRIORITAS[jenis], status: 'GAGAL',
      percobaan: 9, galatKategori: kategori, galatPesan: 'gagal', selesaiPada: selesai, dibuatPada: at(-60 * MENIT),
    }).returning({ id: app.driveJob.id })
    return row.id
  }
  async function cabut(tx: Tx, tautanId: string, { versiLama = false } = {}) {
    const [tautan] = await tx.update(app.laporanTautan).set({ revokedAt: NOW, revokedBy: userId, driveStatus: 'MENGHAPUS' })
      .where(eq(app.laporanTautan.id, tautanId)).returning({ akunId: app.laporanTautan.driveAkunId })
    if (versiLama) return
    const [arsip] = await tx.insert(app.driveArsipDokumen)
      .values({ akunId: tautan.akunId!, sumber: 'DOKUMEN', sumberId: randomUUID() }).returning({ id: app.driveArsipDokumen.id })
    await tx.insert(app.laporanTautanItem).values({ tautanId, arsipDokumenId: arsip.id, urutan: 0 })
  }
  it('HAPUS_TAUTAN GAGAL (bukan AKUN_DIPUTUS) -> MENUNGGU, percobaan 0, jadwal now, galat dikosongkan', async () => {
    await inRollback(async (tx) => {
      const a = await fixture(tx)
      await cabut(tx, a.targetId)
      const b = await fixture(tx)
      const hapusTautan = await gagal(tx, a, 'HAPUS_TAUTAN', 'PERMANEN')
      const hapusFile = await gagal(tx, b, 'HAPUS_FILE', 'SEMENTARA')
      const sinkron = await gagal(tx, b, 'SINKRON_TAUTAN', 'PERMANEN')
      const diputus = await gagal(tx, await fixture(tx), 'HAPUS_TAUTAN', 'AKUN_DIPUTUS')

      const later = at(5 * MENIT)
      expect(await jobs.resetFailedDeletionJobs({ now: later, executor: tx })).toBe(1)
      expect(await loadJob(tx, hapusTautan)).toMatchObject({
        status: 'MENUNGGU', percobaan: 0, jadwalBerikut: later, galatKategori: null, galatPesan: null,
        selesaiPada: null, dikunciPada: null,
      })
      expect((await loadJob(tx, hapusFile)).status).toBe('GAGAL')
      expect((await loadJob(tx, sinkron)).status).toBe('GAGAL')
      expect(await loadJob(tx, diputus)).toMatchObject({ status: 'GAGAL', galatKategori: 'AKUN_DIPUTUS' })
      expect(await jobs.resetFailedDeletionJobs({ now: later, executor: tx })).toBe(0)
    })
  })

  it('tautan versi lama (tanpa item) tidak direset, supaya tetap tampil di "Perlu dihapus manual"', async () => {
    await inRollback(async (tx) => {
      const a = await fixture(tx)
      await cabut(tx, a.targetId, { versiLama: true })
      const id = await gagal(tx, a, 'HAPUS_TAUTAN', 'PERMANEN')

      expect(await jobs.resetFailedDeletionJobs({ now: NOW, executor: tx })).toBe(0)
      expect((await loadJob(tx, id)).status).toBe('GAGAL')
    })
  })

  it('akun DIPUTUS, job kembar, dan job yang sudah tidak relevan tidak direset; tidak melanggar unique MENUNGGU', async () => {
    await inRollback(async (tx) => {
      // Akun sudah diputus setelah job gagal PERMANEN: tidak bisa diproses lagi.
      const putus = await fixture(tx, { status: 'DIPUTUS' })
      await cabut(tx, putus.targetId)
      const jobAkunPutus = await gagal(tx, putus, 'HAPUS_TAUTAN', 'PERMANEN')

      // Dua GAGAL kembar untuk target yang sama: hanya yang terbaru direset.
      const kembar = await fixture(tx)
      await cabut(tx, kembar.targetId)
      const lama = await gagal(tx, kembar, 'HAPUS_TAUTAN', 'SEMENTARA', at(-10 * MENIT))
      const baru = await gagal(tx, kembar, 'HAPUS_TAUTAN', 'SEMENTARA', at(-MENIT))

      // Sudah ada job MENUNGGU untuk pasangan itu.
      const menunggu = await fixture(tx)
      await cabut(tx, menunggu.targetId)
      const jobGagal = await gagal(tx, menunggu, 'HAPUS_TAUTAN', 'PERMANEN')
      await jobs.enqueueDriveJob(tx, { jenis: 'HAPUS_TAUTAN', ...menunggu, now: NOW })

      // Folder sudah DIHAPUS.
      const selesai = await fixture(tx)
      await tx.update(app.laporanTautan).set({ revokedAt: NOW, revokedBy: userId, driveStatus: 'DIHAPUS' })
        .where(eq(app.laporanTautan.id, selesai.targetId))
      const jobSelesai = await gagal(tx, selesai, 'HAPUS_TAUTAN', 'PERMANEN')

      expect(await jobs.resetFailedDeletionJobs({ now: NOW, executor: tx })).toBe(1)
      expect((await loadJob(tx, baru)).status).toBe('MENUNGGU')
      for (const id of [jobAkunPutus, lama, jobGagal, jobSelesai]) {
        expect((await loadJob(tx, id)).status).toBe('GAGAL')
      }
    })
  })
})

describe('klaim bersamaan dari dua koneksi', () => {
  it('dua job satu target tidak pernah diklaim bersama; target lain tetap jalan', async () => {
    const setup = drizzle(client.pool)
    const akunId = await insertAkun(setup)
    const targetId = randomUUID()
    const hapus = await jobs.enqueueDriveJob(setup, { jenis: 'HAPUS_TAUTAN', akunId, targetId, now: at(-MENIT) })
    await jobs.enqueueDriveJob(setup, { jenis: 'SINKRON_TAUTAN', akunId, targetId, now: at(-MENIT) })
    const lain = await jobs.enqueueDriveJob(setup, { jenis: 'SINKRON_FOLDER', akunId, targetId: randomUUID(), now: at(-MENIT) })

    const clientA = await client.pool.connect()
    try {
      // A sudah mengklaim tetapi belum commit: PROSES-nya belum terlihat oleh B.
      await clientA.query('BEGIN')
      expect((await jobs.claimNextDriveJob({ now: NOW, executor: drizzle(clientA) }))?.id).toBe(hapus)
      const klaimB = jobs.claimNextDriveJob({ now: NOW })
      await vi.waitFor(async () => {
        const menunggu = await client.pool.query("select 1 from pg_locks where locktype = 'advisory' and not granted")
        expect(menunggu.rowCount).toBe(1)
      }, { timeout: 4000, interval: 25 })
      await clientA.query('COMMIT')

      expect((await klaimB)?.id).toBe(lain)
      expect(await jobs.claimNextDriveJob({ now: NOW })).toBeNull()
    } finally {
      await clientA.query('ROLLBACK')
      clientA.release()
      await setup.delete(app.driveJob).where(eq(app.driveJob.akunId, akunId))
      await setup.delete(app.googleDriveAkun).where(eq(app.googleDriveAkun.id, akunId))
    }
  })

  it('dua runner yang menguras antrean bersamaan tidak pernah memegang target yang sama, dan tidak ada job hilang', async () => {
    const setup = drizzle(client.pool)
    const akunId = await insertAkun(setup)
    const targets = Array.from({ length: 4 }, () => randomUUID())
    const jenis = ['HAPUS_TAUTAN', 'SINKRON_TAUTAN', 'SINKRON_FOLDER', 'SINKRON_IZIN'] as const
    for (const targetId of targets) {
      for (const item of jenis) await jobs.enqueueDriveJob(setup, { jenis: item, akunId, targetId, now: at(-MENIT) })
    }

    const dipegang = new Set<string>()
    const selesai: string[] = []
    const runner = async () => {
      for (let kosong = 0; kosong < 50 && selesai.length < 16;) {
        const job = await jobs.claimNextDriveJob({ now: NOW })
        if (!job) {
          kosong += 1
          await new Promise(resolve => setTimeout(resolve, 5))
          continue
        }
        expect(dipegang.has(job.targetId), 'target dipegang dua runner').toBe(false)
        dipegang.add(job.targetId)
        await new Promise(resolve => setTimeout(resolve, 3))
        dipegang.delete(job.targetId)
        await jobs.completeDriveJob(job.id, { status: 'SELESAI', now: NOW })
        selesai.push(job.id)
      }
    }

    try {
      await Promise.all([runner(), runner()])
      expect(new Set(selesai).size).toBe(16)
      expect(selesai).toHaveLength(16)
    } finally {
      await setup.delete(app.driveJob).where(eq(app.driveJob.akunId, akunId))
      await setup.delete(app.googleDriveAkun).where(eq(app.googleDriveAkun.id, akunId))
    }
  })
})

describe('tidak ada data uji tertinggal', () => {
  it('tabel Drive bersih dari fixture tes ini', async () => {
    const result = await client.db.execute(sql`
      select count(*)::int as n from app.google_drive_akun where email like 'jobs-%@example.test'
    `)
    expect(result.rows[0]).toEqual({ n: 0 })
  })
})
