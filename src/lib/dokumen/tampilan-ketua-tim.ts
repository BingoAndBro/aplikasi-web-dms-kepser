import { DOC_STATUS } from '#/lib/constants/document-status'
import type { PengembalianInfo } from '#/lib/dokumen/pengembalian'

/** Isian tambahan dari rute detail, hanya terisi untuk dokumen jalur KETUA_TIM. */
export type DetailKetuaTimInfo = {
  jalur?: string
  keterangan_detail?: string | null
  ditambahkan_oleh?: string
  sudah_diklasifikasikan?: boolean
  pengembalian?: PengembalianInfo | null
}

/** Penunjuk langkah dokumen jalur KETUA_TIM: tidak melewati PPK dan PPSPM. */
export const LANGKAH_KETUA_TIM = [
  { key: 'DRAFT', label: 'Ditambahkan' },
  { key: 'COMPLETED', label: 'Selesai' },
]

export function deskripsiStatusKetuaTim(status: string): string {
  return status === DOC_STATUS.NEED_REVISION
    ? 'Dokumen dikembalikan dan sedang diperbaiki PJ Kegiatan.'
    : 'Ditambahkan PJ Kegiatan dan langsung selesai, tanpa alur persetujuan.'
}
