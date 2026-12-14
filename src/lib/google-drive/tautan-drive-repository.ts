// Server-only module. Do not import from client components.
//
// Status Google Drive pada tautan berakses DRIVE (`laporan_tautan.drive_status`). Semua
// perubahan bersyarat pada status lama. `db` dimuat malas (pola jobs.ts) agar modul bisa
// diimpor tanpa DATABASE_URL.
import { and, desc, eq, inArray, isNull, sql } from 'drizzle-orm'
import type { db as Database } from '#/db/client'
import { driveJob } from '#/db/schema/app/drive-job'
import { laporanTautan } from '#/db/schema/app/laporan-tautan'
import { enqueueDriveJob } from '#/lib/google-drive/jobs'
import { bolehKelolaTautan, type PengelolaTautan } from '#/lib/laporan/hak-tautan'

export type TautanDriveExecutor = Pick<typeof Database, 'select' | 'insert' | 'update' | 'execute' | 'transaction'>

async function getDatabase(): Promise<TautanDriveExecutor> {
  const client = await import('#/db/client')
  return client.db
}

/** MENUNGGU/MENGUNGGAH -> GAGAL bila belum dicabut. */
export async function tandaiTautanGagal(tautanId: string, executor?: TautanDriveExecutor): Promise<boolean> {
  const run = executor ?? await getDatabase()
  const updated = await run
    .update(laporanTautan)
    .set({ driveStatus: 'GAGAL' })
    .where(and(
      eq(laporanTautan.id, tautanId),
      isNull(laporanTautan.revokedAt),
      inArray(laporanTautan.driveStatus, ['MENUNGGU', 'MENGUNGGAH']),
    ))
    .returning({ id: laporanTautan.id })
  return updated.length > 0
}

export type CobaLagiHasil = 'DIJADWALKAN' | 'BUKAN_GAGAL' | 'TIDAK_DITEMUKAN'

/**
 * "Coba lagi" oleh pengelolanya (SPEC 8.4), satu transaksi: drive_status GAGAL ->
 * MENUNGGU (bersyarat pengelola, akses DRIVE, belum dicabut, masih GAGAL), lalu
 * job SINKRON_TAUTAN GAGAL terbaru -> MENUNGGU dengan percobaan 0, jadwal
 * `now`, galat dikosongkan. Bila sudah ada job sinkron MENUNGGU/PROSES untuk
 * tautan itu, job lama tidak diubah (partial unique `drive_job_satu_menunggu`);
 * bila tidak ada job GAGAL sama sekali, job baru di-enqueue.
 * TIDAK_DITEMUKAN: bukan pengelolanya / tidak ada / dicabut / bukan DRIVE (404).
 */
export async function cobaLagiTautanDrive(
  { tautanId, oleh, now }: { tautanId: string; oleh: PengelolaTautan; now: Date },
  executor?: TautanDriveExecutor,
): Promise<CobaLagiHasil> {
  const run = executor ?? await getDatabase()
  return run.transaction(async (tx) => {
    const [tautan] = await tx
      .select({
        akunId: laporanTautan.driveAkunId, status: laporanTautan.driveStatus,
        sumber: laporanTautan.sumber, createdBy: laporanTautan.createdBy,
      })
      .from(laporanTautan)
      .where(and(eq(laporanTautan.id, tautanId), eq(laporanTautan.akses, 'DRIVE'), isNull(laporanTautan.revokedAt)))
      .for('update')
    if (!tautan || !bolehKelolaTautan(oleh, tautan)) return 'TIDAK_DITEMUKAN'
    if (tautan.status !== 'GAGAL') return 'BUKAN_GAGAL'
    await tx.update(laporanTautan).set({ driveStatus: 'MENUNGGU' }).where(eq(laporanTautan.id, tautanId))

    const [aktif] = await tx
      .select({ id: driveJob.id })
      .from(driveJob)
      .where(and(
        eq(driveJob.targetId, tautanId),
        eq(driveJob.jenis, 'SINKRON_TAUTAN'),
        inArray(driveJob.status, ['MENUNGGU', 'PROSES']),
      ))
      .limit(1)
    if (aktif) return 'DIJADWALKAN'

    const [gagal] = await tx
      .select({ id: driveJob.id })
      .from(driveJob)
      .where(and(eq(driveJob.targetId, tautanId), eq(driveJob.jenis, 'SINKRON_TAUTAN'), eq(driveJob.status, 'GAGAL')))
      .orderBy(sql`${driveJob.selesaiPada} DESC NULLS LAST`, desc(driveJob.dibuatPada))
      .limit(1)

    const direset = gagal
      ? await tx
        .update(driveJob)
        .set({
          status: 'MENUNGGU',
          percobaan: 0,
          jadwalBerikut: now,
          galatKategori: null,
          galatPesan: null,
          selesaiPada: null,
          dikunciPada: null,
        })
        .where(and(eq(driveJob.id, gagal.id), eq(driveJob.status, 'GAGAL')))
        .returning({ id: driveJob.id })
      : []
    if (direset.length === 0) {
      // drive_akun_id selalu terisi untuk akses DRIVE (laporan_tautan_drive_check).
      await enqueueDriveJob(tx, { jenis: 'SINKRON_TAUTAN', akunId: tautan.akunId as string, targetId: tautanId, now })
    }
    return 'DIJADWALKAN'
  })
}
