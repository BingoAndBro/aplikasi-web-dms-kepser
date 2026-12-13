// Server-only module. Do not import from client components.
//
// Handler SINKRON_FOLDER: nama, lokasi, dan keadaan Sampah satu folder disamakan dengan catatan
// DMS; nama fungsi dan kegiatan diambil dari data master. Link foldernya tidak berubah.
import { eq } from 'drizzle-orm'
import { driveFolder } from '#/db/schema/app/drive-folder'
import { masterFungsi, masterKegiatan } from '#/db/schema/master'
import {
  FolderSedangDibuat,
  muatFolder,
  namaFolderFungsi,
  namaFolderKegiatan,
  namaUnikDiInduk,
  pastikanFolderBersama,
} from '#/lib/google-drive/folder-arsip'
import { lanjutkanDriveJob } from '#/lib/google-drive/jobs'
import type { DriveJobHandler } from '#/lib/google-drive/runner'
import { bukaSambungan, type DriveExecutor, type SambunganDrive } from '#/lib/google-drive/sambungan'
import { BATAS_NAMA } from '#/lib/susunan/nama-arsip'

export function buatHandlerSinkronFolder(sambungan: SambunganDrive = {}): DriveJobHandler {
  return async ({ job, now }) => {
    const konteks = await bukaSambungan(job.akunId, sambungan)
    const { db, drive, akun } = konteks
    const folder = await muatFolder(db, job.targetId)
    // Yang belum ada di Drive dibuat dengan nama terbaru oleh SINKRON_DOKUMEN.
    if (!folder?.driveId || akun.status !== 'AKTIF') return { hasil: 'DIBATALKAN' }

    let induk = await muatFolder(db, folder.indukId)
    if (induk) {
      try {
        induk = await pastikanFolderBersama(konteks, induk, now)
      } catch (error) {
        if (!(error instanceof FolderSedangDibuat)) throw error
        await lanjutkanDriveJob(job.id, { now: now(), ms: error.tungguMs, executor: db })
        return { hasil: 'DITUNDA' }
      }
    }
    const dariMaster = await namaDariMaster(db, folder.kunci)
    const nama = dariMaster && induk
      ? await namaUnikDiInduk(db, { indukId: induk.id, kecualiId: folder.id, ...dariMaster })
      : folder.nama
    if (folder.selaras && nama === folder.nama) return { hasil: 'SELESAI' }

    await drive.updateItem({
      fileId: folder.driveId, name: nama, trashed: false, parentId: induk?.driveId ?? undefined,
    })
    await db.update(driveFolder).set({ nama, selaras: true }).where(eq(driveFolder.id, folder.id))
    return { hasil: 'SELESAI' }
  }
}

/** null untuk folder yang namanya tidak berasal dari data master. */
async function namaDariMaster(db: DriveExecutor, kunci: string): Promise<{ nama: string; maks: number } | null> {
  const [jenis, fungsiId, kegiatanId] = kunci.split(':')
  if (jenis === 'FUNGSI') {
    const [row] = await db.select({ nama: masterFungsi.nama }).from(masterFungsi).where(eq(masterFungsi.id, fungsiId))
    return row ? { nama: namaFolderFungsi(row.nama), maks: BATAS_NAMA.fungsi } : null
  }
  if (jenis === 'KEGIATAN') {
    const [row] = await db.select({ nama: masterKegiatan.nama }).from(masterKegiatan).where(eq(masterKegiatan.id, kegiatanId))
    return row ? { nama: namaFolderKegiatan(row.nama), maks: BATAS_NAMA.kegiatan } : null
  }
  return null
}
