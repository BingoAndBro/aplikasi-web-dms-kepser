import { describe, expect, it } from 'vitest'

import { bagiZip, MAKS_BYTE_PER_ZIP, MAKS_DOKUMEN_PER_ZIP, type ItemBagianZip } from '#/lib/export/bagian-zip'

let urut = 0
function item(ubah: Partial<ItemBagianZip> = {}): ItemBagianZip {
  urut += 1
  return {
    sumber: 'DOKUMEN', id: `d${urut}`, fungsiId: 'f1', fungsiNama: 'Fungsi Sosial', tanggal: '2026-01-10', nama: `Dok ${urut}`, ukuran: 1000, ...ubah,
  }
}
const banyak = (n: number, ubah: Partial<ItemBagianZip> = {}) => Array.from({ length: n }, () => item(ubah))
const ids = (bagian: ReturnType<typeof bagiZip>) => bagian.flatMap(b => [...b.dokumen_ids, ...b.manual_arsip_ids])

describe('bagiZip', () => {
  it('batasnya 500 dokumen dan 2 GB', () => {
    expect(MAKS_DOKUMEN_PER_ZIP).toBe(500)
    expect(MAKS_BYTE_PER_ZIP).toBe(2 * 1024 ** 3)
  })

  it('satu bagian bila muat, tepat di batas', () => {
    const bagian = bagiZip([
      ...banyak(499, { ukuran: 0 }),
      item({ sumber: 'MANUAL_ARSIP', id: 'm1', tanggal: '2026-05-01', ukuran: MAKS_BYTE_PER_ZIP }),
    ])
    expect(bagian).toHaveLength(1)
    expect(bagian[0]).toMatchObject({ label: 'Semua dokumen', jumlah_dokumen: 500, ukuran_bytes: MAKS_BYTE_PER_ZIP, manual_arsip_ids: ['m1'] })
  })

  it('lebih dari 500 dokumen dibagi per triwulan, berurutan, Tanpa Tanggal terakhir', () => {
    const bagian = bagiZip([
      item({ tanggal: 'rusak' }), ...banyak(300, { tanggal: '2026-05-01' }), ...banyak(320), ...banyak(10, { tanggal: '2025-12-01' }),
    ])
    expect(bagian.map(b => [b.label, b.jumlah_dokumen])).toEqual([
      ['2025 Triwulan 4', 10], ['2026 Triwulan 1', 320], ['2026 Triwulan 2', 300], ['Tanpa Tanggal', 1],
    ])
  })

  it('lebih dari 2 GB juga dibagi walau dokumennya sedikit', () => {
    const bagian = bagiZip([item({ ukuran: MAKS_BYTE_PER_ZIP }), item({ ukuran: 1, tanggal: '2026-07-01' })])
    expect(bagian.map(b => b.label)).toEqual(['2026 Triwulan 1', '2026 Triwulan 3'])
  })

  it('triwulan yang masih terlalu besar dibagi per fungsi, lalu bernomor', () => {
    const daftar = [...banyak(1001), ...banyak(5, { fungsiId: 'f2', fungsiNama: 'Fungsi Produksi' }), ...banyak(3, { tanggal: '2026-04-01' })]
    const bagian = bagiZip(daftar)
    expect(bagian.map(b => [b.label, b.jumlah_dokumen])).toEqual([
      ['2026 Triwulan 1 · Fungsi Produksi', 5],
      ['2026 Triwulan 1 · Fungsi Sosial · Bagian 1', 500],
      ['2026 Triwulan 1 · Fungsi Sosial · Bagian 2', 500],
      ['2026 Triwulan 1 · Fungsi Sosial · Bagian 3', 1],
      ['2026 Triwulan 2', 3],
    ])
    // Tidak ada dokumen yang hilang atau ganda.
    expect(new Set(ids(bagian))).toEqual(new Set(daftar.map(d => d.id)))
    expect(ids(bagian)).toHaveLength(daftar.length)
  })

  it('satu dokumen yang lebih dari 2 GB tetap menjadi satu bagian utuh', () => {
    const bagian = bagiZip([item({ id: 'besar', ukuran: MAKS_BYTE_PER_ZIP + 1 }), item({ id: 'kecil' })])
    expect(bagian).toHaveLength(2)
    expect(bagian.every(b => b.jumlah_dokumen === 1)).toBe(true)
  })

  it('tanpa dokumen tidak ada bagian', () => {
    expect(bagiZip([])).toEqual([])
  })
})
