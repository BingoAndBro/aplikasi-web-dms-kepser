// Server-only. Satu aturan untuk "siapa yang boleh membuka Laporan Kinerja", dipakai laporan, ZIP,
// tautan, detail dokumen, lampiran, dan dokumen Kasubag supaya semuanya selalu sama.
import { eq } from 'drizzle-orm'

import { db } from '#/db/client'
import { ketuaTimAssignments } from '#/db/schema/master'
import { DOC_STATUS } from '#/lib/constants/document-status'
import { ROLES } from '#/lib/constants/roles'

type Pembaca = { userId: string; roles: readonly string[] }

/**
 * PJ Kinerja, Kepala Sub Bagian Umum, dan PJ Kegiatan mana pun. Penugasan dibaca setiap kali,
 * jadi haknya hilang begitu penugasan terakhirnya dicabut. ADMIN tidak pernah boleh.
 */
export async function bisaBukaLaporanKinerja({ userId, roles }: Pembaca): Promise<boolean> {
  if (roles.includes(ROLES.ADMIN)) return false
  if (roles.includes(ROLES.PENANGGUNG_JAWAB_KINERJA) || roles.includes(ROLES.KEPALA_SUB_BAGIAN_UMUM)) return true

  const penugasan = await db
    .select({ id: ketuaTimAssignments.id })
    .from(ketuaTimAssignments)
    .where(eq(ketuaTimAssignments.userId, userId))
    .limit(1)
  return penugasan.length > 0
}

/** Status dokumen yang tampil di Laporan Kinerja; pembuka laporannya juga boleh membaca isinya. */
export function dokumenMasukLaporanKinerja(status: string): boolean {
  return status === DOC_STATUS.COMPLETED || status === DOC_STATUS.TERSIMPAN
}

export async function ambilKegiatanDipimpin(userId: string): Promise<string[]> {
  const rows = await db
    .select({ kegiatanId: ketuaTimAssignments.kegiatanId })
    .from(ketuaTimAssignments)
    .where(eq(ketuaTimAssignments.userId, userId))
  return rows.map(row => row.kegiatanId)
}
