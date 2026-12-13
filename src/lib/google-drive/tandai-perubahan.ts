// Server-only module. Do not import from client components.
//
// Titik pemicu arsip Google Drive. Dipanggil di DALAM transaksi yang mengubah dokumennya,
// sesudah perubahannya ditulis, sehingga job lahir atau batal bersama perubahan itu. Fungsi ini
// hanya menulis antrean dan tidak pernah memanggil Google; setelah commit, rutenya memanggil
// triggerDriveRunner(). Tanpa akun Drive, tidak ada yang terjadi.
import { and, eq, inArray, like, ne, or } from 'drizzle-orm'
import type { db as Database } from '#/db/client'
import { driveArsipDokumen, type DriveArsipSumber } from '#/db/schema/app/drive-arsip-dokumen'
import { driveFolder } from '#/db/schema/app/drive-folder'
import { googleDriveAkun } from '#/db/schema/app/google-drive-akun'
import { enqueueDriveJob } from '#/lib/google-drive/jobs'
import { keputusanArsip } from '#/lib/google-drive/keadaan-arsip'

export type TandaiExecutor = Pick<typeof Database, 'select' | 'insert' | 'update'>

const PRIORITAS_HAPUS = 0

/** Mengembalikan jumlah dokumen yang diantrekan. */
export async function tandaiDokumenBerubah(
  tx: TandaiExecutor,
  { dokumenIds = [], manualArsipIds = [], prioritas, now }: {
    dokumenIds?: readonly string[]
    manualArsipIds?: readonly string[]
    /** Untuk dokumen yang perlu diunggah. Yang perlu dihapus selalu didahulukan. */
    prioritas?: number
    now: Date
  },
): Promise<number> {
  return await tandaiSumber(tx, 'DOKUMEN', dokumenIds, { prioritas, now })
    + await tandaiSumber(tx, 'MANUAL_ARSIP', manualArsipIds, { prioritas, now })
}

async function tandaiSumber(
  tx: TandaiExecutor,
  sumber: DriveArsipSumber,
  daftarId: readonly string[],
  { prioritas, now }: { prioritas?: number; now: Date },
): Promise<number> {
  // Terurut supaya dua transaksi yang berbarengan mengunci barisnya dalam urutan yang sama.
  const ids = [...new Set(daftarId)].sort()
  if (ids.length === 0) return 0

  const [aktif] = await tx
    .select({ id: googleDriveAkun.id })
    .from(googleDriveAkun)
    .where(eq(googleDriveAkun.status, 'AKTIF'))
    .limit(1)
  const adaBaris = await tx
    .select({ akunId: driveArsipDokumen.akunId, sumberId: driveArsipDokumen.sumberId })
    .from(driveArsipDokumen)
    .innerJoin(googleDriveAkun, eq(googleDriveAkun.id, driveArsipDokumen.akunId))
    .where(and(
      eq(driveArsipDokumen.sumber, sumber),
      inArray(driveArsipDokumen.sumberId, ids),
      ne(googleDriveAkun.status, 'DIPUTUS'),
    ))
  if (!aktif && adaBaris.length === 0) return 0

  let jumlah = 0
  const keputusan = await keputusanArsip(tx, sumber, ids)
  for (const sumberId of ids) {
    const berisi = keputusan.get(sumberId)?.keadaan === 'BERISI'
    const akunIds = new Set(adaBaris.filter(row => row.sumberId === sumberId).map(row => row.akunId))
    if (aktif && berisi) akunIds.add(aktif.id)
    if (akunIds.size > 0) jumlah += 1

    for (const akunId of [...akunIds].sort()) {
      const [arsip] = await tx
        .insert(driveArsipDokumen)
        .values({ akunId, sumber, sumberId, status: 'MENUNGGU', diperbaruiPada: now })
        .onConflictDoUpdate({
          target: [driveArsipDokumen.akunId, driveArsipDokumen.sumber, driveArsipDokumen.sumberId],
          set: { status: 'MENUNGGU', diperbaruiPada: now },
        })
        .returning({ id: driveArsipDokumen.id })
      await enqueueDriveJob(tx, {
        jenis: 'SINKRON_DOKUMEN', akunId, targetId: arsip.id, now, prioritas: berisi ? prioritas : PRIORITAS_HAPUS,
      })
    }
  }
  return jumlah
}

/**
 * ADMIN mengganti nama fungsi atau kegiatan. Folder di semua akun ditandai belum selaras, supaya
 * akun lama ikut menyesuaikan bila dipakai lagi; yang diantrekan sekarang hanya akun AKTIF.
 */
export async function tandaiFolderBergantiNama(
  tx: TandaiExecutor,
  { jenis, id, now }: { jenis: 'FUNGSI' | 'KEGIATAN'; id: string; now: Date },
): Promise<void> {
  const folders = await tx
    .update(driveFolder)
    .set({ selaras: false })
    .where(jenis === 'FUNGSI' ? eq(driveFolder.kunci, `FUNGSI:${id}`) : like(driveFolder.kunci, `KEGIATAN:%:${id}`))
    .returning({ id: driveFolder.id })
  if (folders.length === 0) return

  const antre = await tx
    .select({ id: driveFolder.id, akunId: driveFolder.akunId })
    .from(driveFolder)
    .innerJoin(googleDriveAkun, eq(googleDriveAkun.id, driveFolder.akunId))
    .where(and(inArray(driveFolder.id, folders.map(folder => folder.id)), eq(googleDriveAkun.status, 'AKTIF')))
  for (const folder of antre) {
    await enqueueDriveJob(tx, { jenis: 'SINKRON_FOLDER', akunId: folder.akunId, targetId: folder.id, now })
  }
}
