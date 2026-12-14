// Dipakai server (api/laporan/kegiatan + export-zip) dan klien (Monitoring
// Dokumen Tim, Laporan Kinerja) -- jangan impor modul server di sini.

/**
 * Monitoring Dokumen Tim: semua dokumen yang SUDAH DIAJUKAN, dari validasi PPK
 * sampai selesai. DRAFT tidak pernah ikut karena belum diajukan (masih ranah
 * pribadi pegawai).
 */
export const MONITORING_TIM_STATUSES = [
  'IN_PPK_VALIDATION', 'IN_PPSPM_APPROVAL', 'NEED_REVISION', 'COMPLETED', 'TERSIMPAN',
] as const

export type PosisiDokumen =
  | 'DI_PPK'
  | 'DI_PPSPM'
  | 'REVISI_PENGAJU'
  | 'REVISI_PPK'
  | 'SELESAI'

export const POSISI_DOKUMEN_LABEL: Record<PosisiDokumen, string> = {
  DI_PPK: 'Validasi PPK',
  DI_PPSPM: 'Persetujuan PPSPM',
  REVISI_PENGAJU: 'Dikembalikan ke Pengaju',
  REVISI_PPK: 'Ditolak PPSPM, di PPK',
  SELESAI: 'Selesai',
}

/**
 * Posisi dokumen = "sedang di tangan siapa". Status saja tidak cukup untuk
 * NEED_REVISION: revision_target USER berarti pengaju yang harus memperbaiki,
 * PPK berarti PPSPM menolak dan dokumen kembali ke PPK.
 */
export function getPosisiDokumen(dok: { status: string; revision_target?: string | null }): PosisiDokumen | null {
  switch (dok.status) {
    case 'IN_PPK_VALIDATION':
      return 'DI_PPK'
    case 'IN_PPSPM_APPROVAL':
      return 'DI_PPSPM'
    case 'NEED_REVISION':
      return dok.revision_target === 'PPK' ? 'REVISI_PPK' : 'REVISI_PENGAJU'
    case 'COMPLETED':
    case 'TERSIMPAN':
      return 'SELESAI'
    default:
      return null
  }
}

/** Keterangan di sel nominal untuk dokumen yang berkasnya dimusnahkan (D-28/D-29). */
export const BERKAS_DIMUSNAHKAN_NOMINAL_NOTE = 'Tidak dihitung · berkas dimusnahkan'

/**
 * Pesan di dialog detail dokumen (alur maupun tambahan KSBU) yang berkasnya
 * sudah DIMUSNAHKAN (D-29). Hanya untuk berkas dimusnahkan, bukan pembersihan
 * lampiran non-material.
 */
export const BERKAS_DIMUSNAHKAN_DETAIL_MESSAGE =
  'Berkas dokumen ini sudah dimusnahkan. Nominal realisasinya tidak lagi dihitung dalam total realisasi, dan lampirannya tidak dapat dibuka.'

/** Akhiran nilai nominal di dialog detail untuk dokumen yang berkasnya dimusnahkan. */
export const BERKAS_DIMUSNAHKAN_NOMINAL_SUFFIX = ' (tidak dihitung, berkas dimusnahkan)'
