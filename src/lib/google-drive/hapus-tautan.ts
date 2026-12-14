// Server-only module. Do not import from client components.
//
// Handler HAPUS_TAUTAN: folder satu tautan yang sudah dicabut dihapus beserta shortcut di dalamnya.
// Folder dan file di arsip tidak disentuh.
import { and, eq, like, or } from 'drizzle-orm'
import { driveFolder } from '#/db/schema/app/drive-folder'
import { laporanTautan } from '#/db/schema/app/laporan-tautan'
import { laporanTautanItem } from '#/db/schema/app/laporan-tautan-item'
import { auditLog } from '#/db/schema/audit/audit-log'
import { isDriveNotFound } from '#/lib/google-drive/drive-errors'
import { cariFolder, cariFolderTertinggal } from '#/lib/google-drive/folder-arsip'
import { kunciFolderTautan } from '#/lib/google-drive/kunci-folder'
import type { DriveJobHandler } from '#/lib/google-drive/runner'
import { bukaSambungan, type SambunganDrive } from '#/lib/google-drive/sambungan'

export function buatHandlerHapusTautan(sambungan: SambunganDrive = {}): DriveJobHandler {
  return async ({ job, now }) => {
    const konteks = await bukaSambungan(job.akunId, sambungan)
    const { db, drive, akun } = konteks
    const [tautan] = await db
      .select({ driveStatus: laporanTautan.driveStatus })
      .from(laporanTautan)
      .where(eq(laporanTautan.id, job.targetId))
    if (tautan?.driveStatus !== 'MENGHAPUS') return { hasil: 'DIBATALKAN' }

    const kunci = kunciFolderTautan(job.targetId)
    const folder = await cariFolder(db, akun.id, kunci)
    const driveId = folder && (folder.driveId ?? await cariFolderTertinggal(konteks, folder))
    if (driveId) {
      try {
        await drive.deleteFile(driveId)
      } catch (error) {
        // Sudah tidak ada: memang itu tujuannya.
        if (!isDriveNotFound(error)) throw error
      }
    }

    await db.transaction(async (tx) => {
      const items = await tx
        .update(laporanTautanItem)
        .set({ shortcutDriveId: null, targetDriveId: null })
        .where(eq(laporanTautanItem.tautanId, job.targetId))
        .returning({ id: laporanTautanItem.id })
      await tx.delete(driveFolder)
        .where(and(eq(driveFolder.akunId, akun.id), or(eq(driveFolder.kunci, kunci), like(driveFolder.kunci, `${kunci}:%`))))
      await tx
        .update(laporanTautan)
        .set({ driveStatus: 'DIHAPUS', driveFolderUrl: null })
        .where(eq(laporanTautan.id, job.targetId))
      await tx.insert(auditLog).values({
        entityType: 'LAPORAN_TAUTAN', entityId: job.targetId, aksi: 'DRIVE_TAUTAN_DIHAPUS', actorUserId: null,
        metadataSnapshot: { jumlah_dokumen: items.length }, createdAt: now(),
      })
    })
    return { hasil: 'SELESAI' }
  }
}
