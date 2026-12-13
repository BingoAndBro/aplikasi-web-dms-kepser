// Server-only module. Do not import from client components.
import { eq } from 'drizzle-orm'

import { db } from '#/db/client'
import { berkasArsipItem } from '#/db/schema/arsip'
import { buildLaporanZipEntries, buildManualArsipZipEntries } from '#/lib/export/laporan-zip-entries'
import { loadTautanDokumenRows, loadTautanManualRows } from '#/lib/laporan/tautan-repository'
import type { DokumenZip } from '#/lib/susunan/susunan-zip'

/**
 * Isi ZIP satu berkas arsip. `pilihan` (satu bagian ZIP) hanya menyaring isi berkas:
 * ID dokumen di luar berkas ini diabaikan. Status berkas diperiksa pemanggil.
 */
export async function muatEntriZipBerkas(
  berkasId: string,
  pilihan?: { dokumen_ids: readonly string[]; manual_arsip_ids: readonly string[] },
): Promise<DokumenZip[]> {
  const items = await db
    .select({ dokumenId: berkasArsipItem.dokumenId, manualArsipId: berkasArsipItem.manualArsipId })
    .from(berkasArsipItem)
    .where(eq(berkasArsipItem.berkasId, berkasId))

  const ambil = (ids: Array<string | null>, dipilih?: readonly string[]) =>
    ids.filter((id): id is string => id !== null && (!dipilih || dipilih.includes(id)))

  const [dokumenRows, manualRows] = await Promise.all([
    loadTautanDokumenRows(ambil(items.map(item => item.dokumenId), pilihan?.dokumen_ids)),
    loadTautanManualRows(ambil(items.map(item => item.manualArsipId), pilihan?.manual_arsip_ids)),
  ])

  return [...await buildLaporanZipEntries(dokumenRows), ...await buildManualArsipZipEntries(manualRows)]
}
