import { ROLE_DISPLAY, type RoleName } from '#/lib/constants/roles'

/** Pengembalian terakhir dokumen jalur KETUA_TIM, seperti yang diterima klien. */
export type PengembalianInfo = {
  nama: string
  peran: RoleName | null
  waktu: string
  catatan: string | null
}

/** "Nama (Peran)", misalnya "Budi (PPSPM)". */
export function labelPengembali({ nama, peran }: Pick<PengembalianInfo, 'nama' | 'peran'>): string {
  return peran ? `${nama} (${ROLE_DISPLAY[peran]})` : nama
}
