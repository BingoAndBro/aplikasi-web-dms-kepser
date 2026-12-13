/** Kolom yang dipakai untuk menentukan nama paling rinci sebuah dokumen. */
export type SumberNamaLeaf = {
  is_non_material?: boolean | null
  nama_dokumen?: string | null
  detail_permintaan_nama?: string | null
  kategori_permintaan_nama?: string | null
  jenis_permintaan_nama?: string | null
  komponen_nama?: string | null
  kegiatan_nama?: string | null
}

/**
 * Nama paling rinci sebuah dokumen, dipakai di nama file dan pencarian laporan.
 * Penentunya sama untuk semua tempat (pratinjau, unduhan, ZIP, dan Google Drive).
 *
 * - Non-material: nama dokumen yang diketik pegawai.
 * - Material dari pengajuan: detail, kategori, atau jenis permintaan.
 * - Material yang ditambahkan PJ Kegiatan: nama dokumen, karena jenis permintaannya kosong.
 */
export function namaLeafDokumen(dok: SumberNamaLeaf): string | null {
  if (dok.is_non_material) return dok.nama_dokumen || null

  return dok.detail_permintaan_nama
    || dok.kategori_permintaan_nama
    || dok.jenis_permintaan_nama
    || dok.nama_dokumen
    || dok.komponen_nama
    || dok.kegiatan_nama
    || null
}
