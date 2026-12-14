// Integration test status Google Drive pada tautan laporan: ringkasan Riwayat Tautan,
// penanda drive_tertunda_akun untuk job yang dijeda TOKEN_TIDAK_VALID, "Coba lagi"
// pembuat, dan pencabutan -- semuanya di PostgreSQL asli. Semua data uji dibuat di
// transaksi yang di-ROLLBACK (executor = tx; transaksi repository = savepoint).

import { randomBytes, randomUUID } from 'node:crypto'
import { and, eq } from 'drizzle-orm'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'

import { DriveApiError } from '#/lib/google-drive/drive-errors'
import type { DriveRunnerDeps } from '#/lib/google-drive/runner'

if (!process.env.DATABASE_URL) {
  process.loadEnvFile('.env')
}

type ClientModule = typeof import('#/db/client')
type AppSchema = typeof import('#/db/schema/app')
type JobsModule = typeof import('#/lib/google-drive/jobs')
type DriveRepoModule = typeof import('#/lib/google-drive/tautan-drive-repository')
type TautanRepoModule = typeof import('#/lib/laporan/tautan-repository')
type TautanModule = typeof import('#/lib/laporan/tautan')
type AkunModule = typeof import('#/lib/google-drive/akun-repository')
type RunnerModule = typeof import('#/lib/google-drive/runner')
type Tx = Parameters<Parameters<ClientModule['db']['transaction']>[0]>[0]

let client: ClientModule
let app: AppSchema
let jobs: JobsModule
let driveRepo: DriveRepoModule
let tautanRepo: TautanRepoModule
let tautanMod: TautanModule
let akunMod: AkunModule
let runner: RunnerModule
let userId: string
let userLainId: string

const NOW = new Date('2026-10-22T03:00:00.000Z')
const LATER = new Date(NOW.getTime() + 60 * 60_000)
const DOKUMEN_A = '0000000a-0000-4000-8000-000000000000'
const DOKUMEN_B = '0000000b-0000-4000-8000-000000000000'

class Rollback extends Error {}

beforeAll(async () => {
  client = await import('#/db/client')
  app = await import('#/db/schema/app')
  jobs = await import('#/lib/google-drive/jobs')
  driveRepo = await import('#/lib/google-drive/tautan-drive-repository')
  tautanRepo = await import('#/lib/laporan/tautan-repository')
  tautanMod = await import('#/lib/laporan/tautan')
  akunMod = await import('#/lib/google-drive/akun-repository')
  runner = await import('#/lib/google-drive/runner')
  const users = await client.pool.query<{ id: string }>('select id from auth.users order by created_at limit 2')
  if (!users.rows[1]) throw new Error('DB tes perlu minimal 2 user.')
  userId = users.rows[0].id
  userLainId = users.rows[1].id
})

afterAll(async () => {
  await client?.pool.end()
})

async function inRollback(run: (tx: Tx) => Promise<void>) {
  await expect(client.db.transaction(async (tx) => {
    await tx.delete(app.driveJob)
    await tx.update(app.googleDriveAkun).set({ status: 'NONAKTIF' }).where(eq(app.googleDriveAkun.status, 'AKTIF'))
    await run(tx)
    throw new Rollback()
  })).rejects.toBeInstanceOf(Rollback)
}

function values() {
  return {
    token: randomBytes(24).toString('base64url'),
    sumber: 'LAPORAN_SAYA' as const,
    judul: 'Uji tautan Drive',
    keterangan: null,
    dokumenIds: [DOKUMEN_A, DOKUMEN_B],
    manualArsipIds: [],
    createdBy: userId,
  }
}

type DriveStatus = NonNullable<AppSchema['laporanTautan']['$inferSelect']['driveStatus']>

/** Tautan DRIVE beserta satu item per status. */
async function tautanDrive(tx: Tx, driveStatus: DriveStatus, statusItem: Array<'MENUNGGU' | 'SIAP' | 'DILEWATI'> = []) {
  const [akun] = await tx.insert(app.googleDriveAkun).values({
    email: `tautan-${randomUUID()}@example.test`, refreshTokenEnc: 'v1:enc', status: 'AKTIF', dihubungkanOleh: userId,
  }).returning({ id: app.googleDriveAkun.id })
  const [tautan] = await tx.insert(app.laporanTautan).values({
    ...values(), akses: 'DRIVE', driveAkunId: akun.id, driveStatus,
  }).returning()
  for (const [i, status] of statusItem.entries()) {
    const [arsip] = await tx.insert(app.driveArsipDokumen)
      .values({ akunId: akun.id, sumber: 'DOKUMEN', sumberId: randomUUID() })
      .returning({ id: app.driveArsipDokumen.id })
    await tx.insert(app.laporanTautanItem).values({
      tautanId: tautan.id, arsipDokumenId: arsip.id, urutan: i, status,
      shortcutDriveId: status === 'SIAP' ? 'shortcut-rahasia' : null,
    })
  }
  return { akunId: akun.id, tautanId: tautan.id }
}

async function jobGagal(tx: Tx, { akunId, tautanId }: { akunId: string; tautanId: string }) {
  const [job] = await tx.insert(app.driveJob).values({
    jenis: 'SINKRON_TAUTAN', akunId, targetId: tautanId, prioritas: 15, status: 'GAGAL', percobaan: 9,
    galatKategori: 'KUOTA_PENUH', galatPesan: 'Kuota Google Drive penuh', selesaiPada: NOW,
  }).returning({ id: app.driveJob.id })
  return job.id
}

const jobsOf = (tx: Tx, tautanId: string) => tx.select().from(app.driveJob).where(eq(app.driveJob.targetId, tautanId))

async function loadTautan(tx: Tx, id: string) {
  const [row] = await tx.select().from(app.laporanTautan).where(eq(app.laporanTautan.id, id))
  return row
}

describe('loadDriveRingkasanByTautanIds + toTautanListItem', () => {
  it('progres = dokumen yang sudah tidak MENUNGGU; galat job sinkron GAGAL terbaru; non-DRIVE diabaikan', async () => {
    await inRollback(async (tx) => {
      const tautan = await tautanDrive(tx, 'GAGAL', ['SIAP', 'DILEWATI', 'MENUNGGU'])
      await jobGagal(tx, tautan)
      const [login] = await tx.insert(app.laporanTautan).values({ ...values(), akses: 'LOGIN' }).returning()

      const ringkasan = await tautanRepo.loadDriveRingkasanByTautanIds([tautan.tautanId, login.id], tx)
      expect([...ringkasan.keys()]).toEqual([tautan.tautanId])
      expect(ringkasan.get(tautan.tautanId))
        .toEqual({ selesai: 2, total: 3, galat: 'Kuota Google Drive penuh', akunPerluHubungUlang: false })

      const row = await loadTautan(tx, tautan.tautanId)
      const item = tautanMod.toTautanListItem(row, ringkasan.get(tautan.tautanId))
      expect(item).toMatchObject({
        path: null, drive_status: 'GAGAL', drive_progres: { selesai: 2, total: 3 }, drive_url: null,
        drive_galat: 'Kuota Google Drive penuh', drive_tertunda_akun: false,
      })
      const json = JSON.stringify(item)
      for (const rahasia of ['folder-rahasia', 'shortcut-rahasia', row.token, tautan.akunId]) expect(json).not.toContain(rahasia)
    })
  })
})

describe('runner dengan antrean asli', () => {
  function deps(tx: Tx, handlers: DriveRunnerDeps['handlers']): DriveRunnerDeps {
    return {
      isConfigured: () => true,
      jobs: {
        claim: ({ now }) => jobs.claimNextDriveJob({ now, executor: tx }),
        complete: (id, input) => jobs.completeDriveJob(id, { ...input, executor: tx }),
        fail: (id, input) => jobs.failDriveJob(id, { ...input, executor: tx }),
        nextScheduledAt: () => jobs.nextScheduledAt({ executor: tx }),
      },
      handlers,
      pastikanJadwalPemeriksaan: async () => false,
      tandaiPerluHubungUlang: (id, now) => akunMod.tandaiPerluHubungUlang(id, now, { executor: tx }),
      tandaiTautanGagal: (id) => driveRepo.tandaiTautanGagal(id, tx),
      tandaiArsipGagal: async () => undefined,
    }
  }

  it('dijeda TOKEN_TIDAK_VALID: tautan tetap MENGUNGGAH, job MENUNGGU, riwayat menandai drive_tertunda_akun', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
    await inRollback(async (tx) => {
      const { akunId, tautanId } = await tautanDrive(tx, 'MENGUNGGAH', ['MENUNGGU'])
      await jobs.enqueueDriveJob(tx, { jenis: 'SINKRON_TAUTAN', akunId, targetId: tautanId, now: NOW })

      const hasil = await runner.runDriveRunnerOnce({
        now: () => NOW,
        deps: deps(tx, { SINKRON_TAUTAN: async () => { throw new DriveApiError('TOKEN_TIDAK_VALID') } }),
      })
      expect(hasil).toMatchObject({ diproses: 1, dijeda: 1, gagal: 0 })
      expect((await jobsOf(tx, tautanId)).map((j) => j.status)).toEqual(['MENUNGGU'])

      const ringkasan = await tautanRepo.loadDriveRingkasanByTautanIds([tautanId], tx)
      expect(ringkasan.get(tautanId)).toMatchObject({ selesai: 0, total: 1, akunPerluHubungUlang: true })
      expect(tautanMod.toTautanListItem(await loadTautan(tx, tautanId), ringkasan.get(tautanId))).toMatchObject({
        drive_status: 'MENGUNGGAH', drive_tertunda_akun: true, drive_galat: null, drive_url: null,
      })
    })
  })

  it('SINKRON_TAUTAN gagal permanen -> tautannya GAGAL, kecuali yang sudah dicabut', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
    await inRollback(async (tx) => {
      const aktif = await tautanDrive(tx, 'MENGUNGGAH')
      const gagal = deps(tx, { SINKRON_TAUTAN: async () => { throw new DriveApiError('KUOTA_PENUH') } })
      await jobs.enqueueDriveJob(tx, { jenis: 'SINKRON_TAUTAN', akunId: aktif.akunId, targetId: aktif.tautanId, now: NOW })
      await runner.runDriveRunnerOnce({ now: () => NOW, deps: gagal })
      expect((await loadTautan(tx, aktif.tautanId)).driveStatus).toBe('GAGAL')

      await tx.update(app.laporanTautan).set({ driveStatus: 'MENGUNGGAH', revokedAt: NOW, revokedBy: userId })
        .where(eq(app.laporanTautan.id, aktif.tautanId))
      expect(await driveRepo.tandaiTautanGagal(aktif.tautanId, tx)).toBe(false)
    })
  })

  it('job peninggalan versi lama tanpa pemroses -> DIBATALKAN', async () => {
    await inRollback(async (tx) => {
      const { akunId, tautanId } = await tautanDrive(tx, 'SIAP')
      await jobs.enqueueDriveJob(tx, { jenis: 'HAPUS_FILE', akunId, targetId: tautanId, now: NOW })
      await runner.runDriveRunnerOnce({ now: () => NOW, deps: deps(tx, {}) })
      expect((await jobsOf(tx, tautanId)).map((j) => j.status)).toEqual(['DIBATALKAN'])
    })
  })
})

describe('cobaLagiTautanDrive', () => {
  it('pembuat + GAGAL -> MENUNGGU; job GAGAL yang sama -> MENUNGGU percobaan 0, jadwal now, galat kosong', async () => {
    await inRollback(async (tx) => {
      const tautan = await tautanDrive(tx, 'GAGAL')
      const jobId = await jobGagal(tx, tautan)

      expect(await driveRepo.cobaLagiTautanDrive({ tautanId: tautan.tautanId, oleh: { userId, roles: [] }, now: LATER }, tx)).toBe('DIJADWALKAN')

      expect((await loadTautan(tx, tautan.tautanId)).driveStatus).toBe('MENUNGGU')
      const all = await jobsOf(tx, tautan.tautanId)
      expect(all).toHaveLength(1)
      expect(all[0]).toMatchObject({
        id: jobId, status: 'MENUNGGU', percobaan: 0, jadwalBerikut: LATER, galatKategori: null, galatPesan: null,
        selesaiPada: null, dikunciPada: null,
      })
    })
  })

  it('bukan GAGAL -> BUKAN_GAGAL tanpa perubahan; bukan pembuat / dicabut / tidak ada / bukan DRIVE -> TIDAK_DITEMUKAN', async () => {
    await inRollback(async (tx) => {
      const tautan = await tautanDrive(tx, 'SIAP')
      const { tautanId } = tautan
      await jobGagal(tx, tautan)
      const coba = (id: string, oleh: string) => driveRepo.cobaLagiTautanDrive({ tautanId: id, oleh: { userId: oleh, roles: [] }, now: LATER }, tx)

      expect(await coba(tautanId, userId)).toBe('BUKAN_GAGAL')
      expect((await jobsOf(tx, tautanId))[0].status).toBe('GAGAL')

      await tx.update(app.laporanTautan).set({ driveStatus: 'GAGAL' }).where(eq(app.laporanTautan.id, tautanId))
      expect(await coba(tautanId, userLainId)).toBe('TIDAK_DITEMUKAN')
      expect(await coba(randomUUID(), userId)).toBe('TIDAK_DITEMUKAN')

      const [login] = await tx.insert(app.laporanTautan).values({ ...values(), akses: 'LOGIN' }).returning()
      expect(await coba(login.id, userId)).toBe('TIDAK_DITEMUKAN')

      await tx.update(app.laporanTautan).set({ revokedAt: NOW, revokedBy: userId }).where(eq(app.laporanTautan.id, tautanId))
      expect(await coba(tautanId, userId)).toBe('TIDAK_DITEMUKAN')
      expect((await loadTautan(tx, tautanId)).driveStatus).toBe('GAGAL')
      expect((await jobsOf(tx, tautanId))[0].status).toBe('GAGAL')
    })
  })

  it('sudah ada job sinkron MENUNGGU -> job GAGAL tidak diubah (partial unique aman); tanpa job GAGAL -> enqueue baru', async () => {
    await inRollback(async (tx) => {
      const tautan = await tautanDrive(tx, 'GAGAL')
      const { akunId, tautanId } = tautan
      const jobId = await jobGagal(tx, tautan)
      const kembar = await jobs.enqueueDriveJob(tx, { jenis: 'SINKRON_TAUTAN', akunId, targetId: tautanId, now: NOW })

      expect(await driveRepo.cobaLagiTautanDrive({ tautanId, oleh: { userId, roles: [] }, now: LATER }, tx)).toBe('DIJADWALKAN')
      const byId = new Map((await jobsOf(tx, tautanId)).map((j) => [j.id, j.status]))
      expect(byId.get(jobId)).toBe('GAGAL')
      expect(byId.get(kembar)).toBe('MENUNGGU')

      // Tanpa job sama sekali: job baru dibuat.
      await tx.delete(app.driveJob).where(eq(app.driveJob.targetId, tautanId))
      await tx.update(app.laporanTautan).set({ driveStatus: 'GAGAL' }).where(eq(app.laporanTautan.id, tautanId))
      expect(await driveRepo.cobaLagiTautanDrive({ tautanId, oleh: { userId, roles: [] }, now: LATER }, tx)).toBe('DIJADWALKAN')
      const baru = await tx.select().from(app.driveJob)
        .where(and(eq(app.driveJob.targetId, tautanId), eq(app.driveJob.jenis, 'SINKRON_TAUTAN')))
      expect(baru.map((j) => [j.status, j.akunId, j.jadwalBerikut])).toEqual([['MENUNGGU', akunId, LATER]])
    })
  })
})
