// Server-only module. Do not import from client components.
//
// Tautan Google Drive untuk satu berkas arsip (Spec C bagian 4). Isinya mengikuti isi berkas: dokumen yang
// masuk ditambahkan di transaksi yang sama, sedangkan SINKRON_TAUTAN dan pemeriksaan harian mengejar yang
// terlewat. Semua fungsi di sini hanya menulis database dan antrean.
import { and, eq, isNull, sql, type SQL } from 'drizzle-orm'
import { googleDriveAkun } from '#/db/schema/app/google-drive-akun'
import { laporanTautan } from '#/db/schema/app/laporan-tautan'
import { enqueueDriveJob } from '#/lib/google-drive/jobs'
import type { DriveExecutor } from '#/lib/google-drive/sambungan'
import { tambahItemTautan } from '#/lib/google-drive/tautan-arsip'

/** Isi berkas (alias `b`) yang belum tercatat di tautannya (alias `t`). */
export const ISI_BERKAS_BELUM_MASUK: SQL = sql`
  arsip.berkas_arsip_item b
 WHERE b.berkas_id = t.berkas_id
   AND NOT EXISTS (
     SELECT 1 FROM app.laporan_tautan_item ti
       JOIN app.drive_arsip_dokumen a ON a.id = ti.arsip_dokumen_id
      WHERE ti.tautan_id = t.id
        AND a.sumber = CASE b.source_type WHEN 'WORKFLOW' THEN 'DOKUMEN' ELSE 'MANUAL_ARSIP' END
        AND a.sumber_id = COALESCE(b.dokumen_id, b.manual_arsip_id)
   )`

/**
 * Menambah dokumen berkas yang belum tercatat di tautannya; true bila ada. Baris tautan dikunci, jadi dua
 * penambahan bersamaan bergantian. Tautan yang sudah dicabut dan akun lama tidak menerima isi baru.
 */
export async function samakanItemBerkas(
  executor: DriveExecutor,
  { tautanId, now }: { tautanId: string; now: Date },
): Promise<boolean> {
  return executor.transaction(async (tx) => {
    const [tautan] = await tx
      .select({ akunId: laporanTautan.driveAkunId })
      .from(laporanTautan)
      .where(and(eq(laporanTautan.id, tautanId), isNull(laporanTautan.revokedAt)))
      .for('update')
    if (!tautan?.akunId) return false
    const [akun] = await tx.select({ status: googleDriveAkun.status }).from(googleDriveAkun).where(eq(googleDriveAkun.id, tautan.akunId))
    if (akun.status !== 'AKTIF') return false
    const { rows } = await tx.execute<{ dokumen_id: string | null; manual_arsip_id: string | null }>(sql`
      SELECT b.dokumen_id, b.manual_arsip_id
        FROM app.laporan_tautan t, ${ISI_BERKAS_BELUM_MASUK} AND t.id = ${tautanId}
       ORDER BY b.added_at, b.id
    `)
    if (rows.length === 0) return false
    await tambahItemTautan(tx, {
      tautanId, akunId: tautan.akunId, now,
      dokumenIds: rows.flatMap(row => row.dokumen_id ?? []),
      manualArsipIds: rows.flatMap(row => row.manual_arsip_id ?? []),
    })
    return true
  })
}

const tautanDriveAktif = (tx: DriveExecutor, berkasId: string) => tx
  .select({ id: laporanTautan.id, akunId: laporanTautan.driveAkunId })
  .from(laporanTautan)
  .where(and(eq(laporanTautan.berkasId, berkasId), eq(laporanTautan.akses, 'DRIVE'), isNull(laporanTautan.revokedAt)))

/** Panggil di transaksi yang memasukkan dokumen ke berkas, sesudah itemnya ditulis. */
export async function dokumenMasukBerkas(tx: DriveExecutor, { berkasId, now }: { berkasId: string; now: Date }): Promise<void> {
  for (const { id, akunId } of await tautanDriveAktif(tx, berkasId)) {
    if (await samakanItemBerkas(tx, { tautanId: id, now })) {
      await enqueueDriveJob(tx, { jenis: 'SINKRON_TAUTAN', akunId: akunId!, targetId: id, now })
    }
  }
}

/** Panggil di transaksi pemusnahan. Link DMS berkasnya tetap hidup supaya daftar dokumennya masih terlihat. */
export async function akhiriTautanDriveBerkas(
  tx: DriveExecutor,
  { berkasId, olehId, now }: { berkasId: string; olehId: string; now: Date },
): Promise<void> {
  const aktif = await tautanDriveAktif(tx, berkasId)
  if (aktif.length === 0) return
  const { akhiriTautanKarenaPemusnahan } = await import('#/lib/laporan/tautan-repository')
  for (const { id } of aktif) await akhiriTautanKarenaPemusnahan(tx, { id, olehId, now })
}
