// Jadwal pemeriksaan harian arsip Google Drive. Murni: tanpa basis data dan tanpa jam sistem.

const JAM_MS = 60 * 60_000
/** WIB = UTC+7 sepanjang tahun. */
const SELISIH_WIB_JAM = 7
const JAM_PEMERIKSAAN_WIB = 19

/** Besok (tanggal di WIB) pukul 19.00 WIB, dihitung dari selesainya pemeriksaan terakhir. */
export function pemeriksaanBerikutnya(selesaiPada: Date): Date {
  const wib = new Date(selesaiPada.getTime() + SELISIH_WIB_JAM * JAM_MS)
  return new Date(Date.UTC(
    wib.getUTCFullYear(), wib.getUTCMonth(), wib.getUTCDate() + 1, JAM_PEMERIKSAAN_WIB - SELISIH_WIB_JAM,
  ))
}
