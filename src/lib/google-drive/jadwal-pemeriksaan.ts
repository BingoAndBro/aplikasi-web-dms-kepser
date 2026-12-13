// Jadwal pemeriksaan harian arsip Google Drive. Murni: tanpa basis data dan tanpa jam sistem.

const JAM_MS = 60 * 60_000
/** WIB = UTC+7 sepanjang tahun. */
const SELISIH_WIB_JAM = 7
/** Satu jam sebelum pulang kantor: server masih menyala dan perbaikannya sempat selesai. */
const JAM_PEMERIKSAAN_WIB = 15

/** Pukul 15.00 WIB pertama setelah pemeriksaan terakhir selesai: hari itu juga, atau besok bila sudah lewat. */
export function pemeriksaanBerikutnya(selesaiPada: Date): Date {
  const wib = new Date(selesaiPada.getTime() + SELISIH_WIB_JAM * JAM_MS)
  const tanggal = wib.getUTCDate() + (wib.getUTCHours() < JAM_PEMERIKSAAN_WIB ? 0 : 1)
  return new Date(Date.UTC(wib.getUTCFullYear(), wib.getUTCMonth(), tanggal, JAM_PEMERIKSAAN_WIB - SELISIH_WIB_JAM))
}
