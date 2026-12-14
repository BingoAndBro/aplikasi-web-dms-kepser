// Server-only module. Do not import from client components.
import { buildLaporanZipEntries, buildManualArsipZipEntries } from '#/lib/export/laporan-zip-entries'
import { isiBerkas } from '#/lib/laporan/isi-tautan'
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
  const isi = await isiBerkas(berkasId)
  const ambil = (ids: string[], dipilih?: readonly string[]) => (dipilih ? ids.filter(id => dipilih.includes(id)) : ids)
  const [dokumenRows, manualRows] = await Promise.all([
    loadTautanDokumenRows(ambil(isi.dokumenIds, pilihan?.dokumen_ids)),
    loadTautanManualRows(ambil(isi.manualArsipIds, pilihan?.manual_arsip_ids)),
  ])

  return [...await buildLaporanZipEntries(dokumenRows), ...await buildManualArsipZipEntries(manualRows)]
}
