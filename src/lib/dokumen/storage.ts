import { sanitizeFilename, extractExtension, extractFilenameFromPath, isPendingFile } from '../utils/file'
import { namaLeafDokumen } from './nama-leaf'
import type { DokumenRow, LampiranUrl } from './types'

/**
 * Membangun nama file formal berdasarkan metadata dokumen.
 *
 * FORMAT:
 * - Material: [Kelengkapan]_[Detail/Kategori/Jenis_Permintaan]_[Kegiatan]_[YYYY-MM-DD].ext
 * - Material dari PJ Kegiatan (tanpa jenis permintaan): [Kelengkapan]_[Nama_Dokumen]_[Kegiatan]_[YYYY-MM-DD].ext
 * - Non-Material: [Kelengkapan]_[Nama_Dokumen]_[Kegiatan]_[YYYY-MM-DD].ext
 *
 * Contoh Material: "Daftar_Nilai_Translok>8_Jam_SAKERNAS_2026-05-05.pdf"
 * Contoh Non-Material: "Notulen_Rapat_Service_2026-05-05.pdf"
 *
 * Aturan nama di tengah ada di `namaLeafDokumen`.
 */
export function buildDokumenFilename(dok: DokumenRow, lamp: LampiranUrl): string {
  const kelengkapanNama = lamp.nama || 'Dokumen'
  const kegiatanNama = dok.kegiatan_nama || 'TanpaKegiatan'
  const tanggal = dok.tanggal || ''

  const leafNode = namaLeafDokumen(dok) ?? (dok.is_non_material ? 'Dokumen' : kegiatanNama)

  const ext = extractExtension(lamp.url)

  return `${sanitizeFilename(kelengkapanNama)}_${sanitizeFilename(leafNode)}_${sanitizeFilename(kegiatanNama)}_${tanggal}.${ext}`
}

/**
 * Membangun nama file untuk storage/display.
 * - Jika file PENDING (dash-format path), kembalikan nama upload asli
 * - Jika file FORMAL, kembalikan formal filename
 */
export function buildStorageFilename(dok: DokumenRow, lamp: LampiranUrl): string {
  if (isPendingFile(lamp.url)) {
    return extractFilenameFromPath(lamp.url)
  }

  // File FORMAL - gunakan formal filename
  return buildDokumenFilename(dok, lamp)
}
