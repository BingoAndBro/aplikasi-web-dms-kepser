// Server-only module. Do not import from client components.
//
// Dokumen apa saja yang termasuk satu tautan. Tautan laporan memakai daftar yang dikunci saat dibuat;
// tautan berkas membaca isi berkasnya saat ini, jadi dokumen yang baru masuk langsung termasuk.
import { eq, or, and, sql } from 'drizzle-orm'
import type { db as Database } from '#/db/client'
import type { LaporanTautan } from '#/db/schema/app/laporan-tautan'
import { berkasArsip, berkasArsipItem } from '#/db/schema/arsip'
import type { ArchiveSourceType } from '#/lib/constants/archive-status'

export type IsiTautanExecutor = Pick<typeof Database, 'select' | 'execute'>
export type IsiTautan = { dokumenIds: string[]; manualArsipIds: string[] }
type TautanBerisi = Pick<LaporanTautan, 'berkasId' | 'dokumenIds' | 'manualArsipIds'>

export const DOKUMEN_BERKAS_PER_HALAMAN = 50

const ambilDb = async (executor?: IsiTautanExecutor): Promise<IsiTautanExecutor> => executor ?? (await import('#/db/client')).db

export async function isiBerkas(berkasId: string, executor?: IsiTautanExecutor): Promise<IsiTautan> {
  const items = await (await ambilDb(executor))
    .select({ dokumenId: berkasArsipItem.dokumenId, manualArsipId: berkasArsipItem.manualArsipId })
    .from(berkasArsipItem)
    .where(eq(berkasArsipItem.berkasId, berkasId))
  return {
    dokumenIds: items.flatMap(item => item.dokumenId ?? []),
    manualArsipIds: items.flatMap(item => item.manualArsipId ?? []),
  }
}

export async function isiTautan(tautan: TautanBerisi, executor?: IsiTautanExecutor): Promise<IsiTautan> {
  if (tautan.berkasId) return isiBerkas(tautan.berkasId, executor)
  return { dokumenIds: tautan.dokumenIds, manualArsipIds: tautan.manualArsipIds }
}

/** Asal dokumen bila termasuk tautan ini; null bila tidak. Diperiksa sebelum file apa pun dilayani. */
export async function dokumenTermasukTautan(
  tautan: TautanBerisi,
  id: string,
  executor?: IsiTautanExecutor,
): Promise<ArchiveSourceType | null> {
  if (!tautan.berkasId) {
    if (tautan.dokumenIds.includes(id)) return 'WORKFLOW'
    return tautan.manualArsipIds.includes(id) ? 'MANUAL' : null
  }
  const [item] = await (await ambilDb(executor))
    .select({ sumber: berkasArsipItem.sourceType })
    .from(berkasArsipItem)
    .where(and(
      eq(berkasArsipItem.berkasId, tautan.berkasId),
      or(eq(berkasArsipItem.dokumenId, id), eq(berkasArsipItem.manualArsipId, id)),
    ))
  return item?.sumber ?? null
}

/** Keadaan berkas di balik tautannya. Berkas tidak bisa dihapus selama masih punya tautan (FK restrict). */
export async function muatBerkasTautan(berkasId: string, executor?: IsiTautanExecutor) {
  const [berkas] = await (await ambilDb(executor))
    .select({
      caraPembayaran: berkasArsip.klasifikasiNamaSnapshot,
      tahunAnggaran: berkasArsip.tahunAnggaran,
      statusBerkas: berkasArsip.statusBerkas,
      statusArsip: berkasArsip.statusArsip,
      nomorSpm: berkasArsip.nomorSpm,
    })
    .from(berkasArsip)
    .where(eq(berkasArsip.id, berkasId))
  return berkas
}

export type HalamanIsiBerkas = {
  dokumen: { sumber: ArchiveSourceType; id: string }[]
  jumlahDokumen: number
  /** Yang judulnya cocok dengan pencarian; sama dengan jumlahDokumen bila tidak mencari. */
  jumlahCocok: number
  halaman: number
  jumlahHalaman: number
}

/** Satu halaman isi berkas, terbaru dulu. Halaman di luar jangkauan digeser ke yang terdekat. */
export async function halamanIsiBerkas(
  { berkasId, cari = '', halaman = 1 }: { berkasId: string; cari?: string; halaman?: number },
  executor?: IsiTautanExecutor,
): Promise<HalamanIsiBerkas> {
  const db = await ambilDb(executor)
  // `%`, `_`, dan `\` dicari apa adanya.
  const pola = `%${cari.trim().replace(/[\\%_]/g, '\\$&')}%`
  const isi = sql`(
    SELECT 'WORKFLOW' AS sumber, d.id, d.judul, d.tanggal
      FROM arsip.berkas_arsip_item i JOIN dokumen.dokumen_transaksi d ON d.id = i.dokumen_id
     WHERE i.berkas_id = ${berkasId}
    UNION ALL
    SELECT 'MANUAL', m.id, m.nama, m.tanggal::text
      FROM arsip.berkas_arsip_item i JOIN arsip.manual_arsip m ON m.id = i.manual_arsip_id
     WHERE i.berkas_id = ${berkasId}
  ) isi`
  const { rows: [jumlah] } = await db.execute<{ semua: number; cocok: number }>(sql`
    SELECT count(*)::int AS semua, (count(*) FILTER (WHERE isi.judul ILIKE ${pola}))::int AS cocok FROM ${isi}
  `)
  const jumlahHalaman = Math.max(1, Math.ceil(jumlah.cocok / DOKUMEN_BERKAS_PER_HALAMAN))
  const halamanAda = Math.min(Math.max(1, halaman), jumlahHalaman)
  const { rows } = await db.execute<{ sumber: ArchiveSourceType; id: string }>(sql`
    SELECT isi.sumber, isi.id FROM ${isi}
     WHERE isi.judul ILIKE ${pola}
     ORDER BY isi.tanggal DESC, isi.judul, isi.id
     LIMIT ${DOKUMEN_BERKAS_PER_HALAMAN} OFFSET ${(halamanAda - 1) * DOKUMEN_BERKAS_PER_HALAMAN}
  `)
  return { dokumen: rows, jumlahDokumen: jumlah.semua, jumlahCocok: jumlah.cocok, halaman: halamanAda, jumlahHalaman }
}
