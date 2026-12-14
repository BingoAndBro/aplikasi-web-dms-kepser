// Server-only module. Do not import from client components.
//
// Tautan untuk satu berkas arsip (docs/superpowers/specs/2026-12-13-tautan-berkas-design.md). Dibuat dan
// dikelola Kepala Sub Bagian Umum dari rincian berkas; haknya diperiksa pemanggil. Isinya selalu isi
// berkas saat dibuka (isi-tautan.ts). Satu tautan aktif per berkas untuk tiap jenis akses.
import { and, eq, isNull } from 'drizzle-orm'

import { db } from '#/db/client'
import { laporanTautan, type LaporanTautan } from '#/db/schema/app'
import { berkasArsip } from '#/db/schema/arsip'
import { BERKAS_ARCHIVE_STATUS } from '#/lib/constants/archive-status'
import { buatTautanDrive } from '#/lib/google-drive/tautan-arsip'
import { samakanItemBerkas } from '#/lib/google-drive/tautan-berkas'
import { catatTautanBerkas, tautanBerakhirDimusnahkan } from '#/lib/laporan/aktivitas-tautan-berkas'
import { isiBerkas, muatBerkasTautan } from '#/lib/laporan/isi-tautan'
import { generateTautanToken, toTautanListItem } from '#/lib/laporan/tautan'
import {
  insertTautan,
  listTautanByBerkas,
  loadDriveRingkasanByTautanIds,
  type TautanRepositoryExecutor,
} from '#/lib/laporan/tautan-repository'
import type { TautanListItem } from '#/lib/laporan/tautan-shared'
import type { BuatTautanBerkasRequest } from '#/lib/schemas/tautan'

export const judulTautanBerkas = ({ caraPembayaran, tahunAnggaran }: { caraPembayaran: string; tahunAnggaran: number }): string =>
  `Berkas ${caraPembayaran} - TA ${tahunAnggaran}`

async function keListItem(rows: LaporanTautan[], berkasId: string, executor: TautanRepositoryExecutor): Promise<TautanListItem[]> {
  const { dokumenIds, manualArsipIds } = await isiBerkas(berkasId, executor)
  const ringkasan = await loadDriveRingkasanByTautanIds(rows.filter(row => row.akses === 'DRIVE').map(row => row.id), executor)
  const dimusnahkan = await tautanBerakhirDimusnahkan(executor, berkasId)
  return rows.map(row => ({
    ...toTautanListItem(row, ringkasan.get(row.id), dokumenIds.length + manualArsipIds.length),
    berakhir_karena_dimusnahkan: dimusnahkan.has(row.id),
  }))
}

/** null bila berkasnya tidak ada. */
export async function muatTautanBerkas(berkasId: string, executor: TautanRepositoryExecutor = db) {
  const berkas = await muatBerkasTautan(berkasId, executor)
  if (!berkas) return null
  return {
    judul: judulTautanBerkas(berkas),
    dimusnahkan: berkas.statusArsip === BERKAS_ARCHIVE_STATUS.DIMUSNAHKAN,
    tautan: await keListItem(await listTautanByBerkas(berkasId, executor), berkasId, executor),
  }
}

export type HasilBuatTautanBerkas =
  | { hasil: 'DIBUAT' | 'SUDAH_ADA'; tautan: TautanListItem }
  | { hasil: 'BERKAS_TIDAK_ADA' }
  | { hasil: 'DIMUSNAHKAN' }

/**
 * Baris berkas dikunci lebih dulu. Permintaan buat lain, dokumen yang sedang masuk ke berkas (FK-nya
 * mengunci baris yang sama), dan pemusnahan menunggu kunci itu, jadi tidak ada yang terlewat di antaranya.
 */
export async function buatTautanBerkas(
  { berkasId, akses, email_luar: emailLuar, olehId, now }: BuatTautanBerkasRequest & { berkasId: string; olehId: string; now: Date },
  executor: TautanRepositoryExecutor = db,
): Promise<HasilBuatTautanBerkas> {
  return executor.transaction(async (tx) => {
    const [berkas] = await tx
      .select({
        caraPembayaran: berkasArsip.klasifikasiNamaSnapshot, tahunAnggaran: berkasArsip.tahunAnggaran, statusArsip: berkasArsip.statusArsip,
      })
      .from(berkasArsip)
      .where(eq(berkasArsip.id, berkasId))
      .for('update')
    if (!berkas) return { hasil: 'BERKAS_TIDAK_ADA' }
    if (berkas.statusArsip === BERKAS_ARCHIVE_STATUS.DIMUSNAHKAN) return { hasil: 'DIMUSNAHKAN' }

    const [aktif] = await tx
      .select()
      .from(laporanTautan)
      .where(and(eq(laporanTautan.berkasId, berkasId), eq(laporanTautan.akses, akses), isNull(laporanTautan.revokedAt)))
    if (aktif) return { hasil: 'SUDAH_ADA', tautan: (await keListItem([aktif], berkasId, tx))[0] }

    const isi = {
      token: generateTautanToken(), sumber: 'BERKAS' as const, judul: judulTautanBerkas(berkas), keterangan: null,
      dokumenIds: [], manualArsipIds: [], berkasId, createdBy: olehId,
    }
    const tautan = akses === 'DRIVE'
      ? await buatTautanDrive({ ...isi, emailLuar, now }, tx)
      : await insertTautan({ ...isi, akses }, tx)
    if (akses === 'DRIVE') await samakanItemBerkas(tx, { tautanId: tautan.id, now })
    await catatTautanBerkas(tx, { berkasId, tautanId: tautan.id, akses, kejadian: 'TAUTAN_BERKAS_DIBUAT', olehId, now })
    return { hasil: 'DIBUAT', tautan: (await keListItem([tautan], berkasId, tx))[0] }
  })
}
