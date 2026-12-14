import type { LaporanTautan } from '#/db/schema/app/laporan-tautan'
import { ROLES } from '#/lib/constants/roles'

/** Orang yang sedang login, dilihat sebagai calon pengelola tautan. */
export type PengelolaTautan = { userId: string; roles: readonly string[] }

/**
 * Satu-satunya aturan "siapa yang boleh mengelola tautan ini": mencabut, melihat rinciannya, mengatur
 * email luar, dan mencoba lagi. Tautan laporan milik pembuatnya. Tautan berkas milik jabatan: pemegang
 * peran Kepala Sub Bagian Umum saat ini, siapa pun yang dulu membuatnya.
 */
export function bolehKelolaTautan(
  { userId, roles }: PengelolaTautan,
  { sumber, createdBy }: Pick<LaporanTautan, 'sumber' | 'createdBy'>,
): boolean {
  return sumber === 'BERKAS' ? roles.includes(ROLES.KEPALA_SUB_BAGIAN_UMUM) : createdBy === userId
}
