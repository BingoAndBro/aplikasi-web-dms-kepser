// Saringan dan urutan daftar dokumen satu kegiatan (Laporan Kinerja) atau satu komponen (Nominal
// Realisasi). Murni; dipakai klien.
import { dateValue, type LaporanKinerjaRow } from '#/lib/laporan/monitoring-rows'
import { laporanStatusLabel } from '#/lib/laporan/status-laporan'

export type FilterLanjutan = {
  komponenId?: string
  jenisId?: string
  kategoriId?: string
  detailId?: string
  tanggalMulai?: string
  tanggalAkhir?: string
}

export type DetailFilterValue = FilterLanjutan & {
  status: 'ALL' | LaporanKinerjaRow['status']
  pengajuId?: string
}

export type DetailSortMode = 'newest' | 'oldest' | 'title_asc' | 'submitter_asc' | 'nominal_desc'

export const EMPTY_DETAIL_FILTER: DetailFilterValue = { status: 'ALL' }

const ISIAN_LANJUTAN = [
  'komponenId', 'jenisId', 'kategoriId', 'detailId', 'tanggalMulai', 'tanggalAkhir',
] as const satisfies readonly (keyof FilterLanjutan)[]

export function jumlahFilterLanjutan(filter: FilterLanjutan): number {
  return ISIAN_LANJUTAN.filter(isian => filter[isian]).length
}

/** Filter di baris toolbar (status, pembuat) dipertahankan; hanya isi panel Filter Lanjutan yang dikosongkan. */
export function kosongkanFilterLanjutan({ status, pengajuId }: DetailFilterValue): DetailFilterValue {
  return { status, pengajuId }
}

/** Pilihan komponen diambil dari dokumen yang ada, jadi tidak pernah menawarkan pilihan yang pasti kosong. */
export function pilihanKomponen(rows: readonly LaporanKinerjaRow[]): { id: string; nama: string }[] {
  const pilihan = new Map<string, string>()
  for (const row of rows) {
    if (row.komponen_id) pilihan.set(row.komponen_id, row.komponen_nama ?? 'Tanpa Komponen')
  }
  return Array.from(pilihan, ([id, nama]) => ({ id, nama })).sort((a, b) => a.nama.localeCompare(b.nama, 'id-ID'))
}

export function saringDokumen(
  rows: readonly LaporanKinerjaRow[],
  { search, filter, sortBy }: { search: string; filter: DetailFilterValue; sortBy: DetailSortMode },
): LaporanKinerjaRow[] {
  const query = search.trim().toLowerCase()
  return rows
    .filter(row => cocokFilter(row, filter) && cocokPencarian(row, query))
    .sort((a, b) => bandingkan(a, b, sortBy))
}

function cocokFilter(row: LaporanKinerjaRow, filter: DetailFilterValue): boolean {
  const tanggal = row.tanggal.slice(0, 10)
  return (filter.status === 'ALL' || row.status === filter.status)
    && (!filter.pengajuId || row.pengaju_id === filter.pengajuId)
    && (!filter.komponenId || row.komponen_id === filter.komponenId)
    && (!filter.jenisId || row.jenis_permintaan_id === filter.jenisId)
    && (!filter.kategoriId || row.kategori_permintaan_id === filter.kategoriId)
    && (!filter.detailId || row.detail_permintaan_id === filter.detailId)
    && (!filter.tanggalMulai || tanggal >= filter.tanggalMulai)
    && (!filter.tanggalAkhir || tanggal <= filter.tanggalAkhir)
}

function cocokPencarian(row: LaporanKinerjaRow, query: string): boolean {
  if (!query) return true
  return [
    row.judul,
    row.leaf_node_nama,
    row.fungsi_nama,
    row.kegiatan_nama,
    row.pengaju_nama,
    String(row.tahun),
    laporanStatusLabel(row.status),
  ].some(value => value?.toLowerCase().includes(query))
}

function bandingkan(a: LaporanKinerjaRow, b: LaporanKinerjaRow, sortBy: DetailSortMode): number {
  if (sortBy === 'oldest') return dateValue(a.tanggal) - dateValue(b.tanggal)
  if (sortBy === 'title_asc') return a.judul.localeCompare(b.judul, 'id-ID')
  if (sortBy === 'submitter_asc') return a.pengaju_nama.localeCompare(b.pengaju_nama, 'id-ID')
  if (sortBy === 'nominal_desc') return (b.nominal_realisasi ?? 0) - (a.nominal_realisasi ?? 0)
  return dateValue(b.tanggal) - dateValue(a.tanggal)
}
