import { describe, expect, it } from 'vitest'

import {
  EMPTY_DETAIL_FILTER,
  jumlahFilterLanjutan,
  kosongkanFilterLanjutan,
  pilihanKomponen,
  saringDokumen,
  type DetailFilterValue,
} from '#/lib/laporan/filter-dokumen-kinerja'
import type { LaporanKinerjaRow } from '#/lib/laporan/monitoring-rows'

function row(id: string, overrides: Partial<LaporanKinerjaRow> = {}): LaporanKinerjaRow {
  return {
    id, judul: `Dokumen ${id}`, status: 'COMPLETED', sumber: 'WORKFLOW', jalur: 'PENGAJUAN', fungsi_nama: 'Sosial', kegiatan_nama: 'Susenas',
    komponen_id: 'k1', komponen_nama: 'Honor', jenis_permintaan_id: 'j1', kategori_permintaan_id: 'c1', detail_permintaan_id: 'd1',
    leaf_node_nama: 'Honor Petugas', tahun: 2026, tanggal: '2026-02-10', pengaju_id: 'u1', pengaju_nama: 'Budi',
    created_at: '2026-02-10T00:00:00.000Z', updated_at: '2026-02-10T00:00:00.000Z', nominal_realisasi: 100, is_diberkaskan: false,
    lampiran_dibersihkan_at: null, lampiran_dibersihkan_alasan: null, berkas_dimusnahkan: false, ...overrides,
  }
}

const ROWS = [
  row('a'),
  row('b', { komponen_id: 'k2', komponen_nama: 'Bahan', jenis_permintaan_id: 'j2', kategori_permintaan_id: 'c2', detail_permintaan_id: 'd2', tanggal: '2026-03-01' }),
  row('c', { status: 'TERSIMPAN', komponen_id: null, komponen_nama: null, jenis_permintaan_id: null, kategori_permintaan_id: null, detail_permintaan_id: null, leaf_node_nama: 'Notulen Rapat', pengaju_id: 'u2', pengaju_nama: 'Ani', tanggal: '2026-03-31' }),
]

const hasil = (filter: Partial<DetailFilterValue>, search = '') =>
  saringDokumen(ROWS, { search, filter: { ...EMPTY_DETAIL_FILTER, ...filter }, sortBy: 'title_asc' }).map(item => item.id)

describe('saringDokumen', () => {
  it.each<[string, Partial<DetailFilterValue>, string[]]>([
    ['tanpa filter', {}, ['a', 'b', 'c']],
    ['status', { status: 'TERSIMPAN' }, ['c']],
    ['pembuat', { pengajuId: 'u2' }, ['c']],
    ['komponen', { komponenId: 'k2' }, ['b']],
    ['jenis', { jenisId: 'j1' }, ['a']],
    ['kategori', { kategoriId: 'c2' }, ['b']],
    ['detail', { detailId: 'd1' }, ['a']],
    ['rentang tanggal, kedua ujungnya ikut', { tanggalMulai: '2026-03-01', tanggalAkhir: '2026-03-31' }, ['b', 'c']],
    ['gabungan', { komponenId: 'k1', tanggalMulai: '2026-03-01' }, []],
  ])('%s', (_nama, filter, ids) => {
    expect(hasil(filter)).toEqual(ids)
  })

  it('pencarian ikut membaca nama paling rinci', () => {
    expect(hasil({}, '  notulen ')).toEqual(['c'])
    expect(hasil({}, 'budi')).toEqual(['a', 'b'])
  })

  it('mengurutkan tanpa mengubah daftar aslinya', () => {
    const urutan = (sortBy: 'newest' | 'oldest' | 'submitter_asc') =>
      saringDokumen(ROWS, { search: '', filter: EMPTY_DETAIL_FILTER, sortBy }).map(item => item.id)
    expect(urutan('newest')).toEqual(['c', 'b', 'a'])
    expect(urutan('oldest')).toEqual(['a', 'b', 'c'])
    expect(urutan('submitter_asc')[0]).toBe('c')
    expect(ROWS.map(item => item.id)).toEqual(['a', 'b', 'c'])
  })
})

describe('Filter Lanjutan', () => {
  it('menghitung isian panelnya saja, dan mengosongkannya tanpa menyentuh status dan pembuat', () => {
    const filter: DetailFilterValue = { status: 'COMPLETED', pengajuId: 'u1', komponenId: 'k1', tanggalMulai: '2026-01-01' }
    expect(jumlahFilterLanjutan(filter)).toBe(2)
    expect(kosongkanFilterLanjutan(filter)).toEqual({ status: 'COMPLETED', pengajuId: 'u1' })
  })

  it('pilihan komponen berasal dari dokumen yang ada, tanpa ganda, urut nama', () => {
    expect(pilihanKomponen([...ROWS, row('d')])).toEqual([{ id: 'k2', nama: 'Bahan' }, { id: 'k1', nama: 'Honor' }])
  })
})
