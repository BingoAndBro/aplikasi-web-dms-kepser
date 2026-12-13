import { describe, expect, it } from 'vitest'
import { isDokumenNonMaterial } from '#/lib/dokumen/non-material'

const KOSONG = { jenis_permintaan_id: null, kategori_permintaan_id: null, detail_permintaan_id: null }

describe('isDokumenNonMaterial', () => {
  it('mengikuti is_non_material bila terisi', () => {
    expect(isDokumenNonMaterial({ ...KOSONG, is_non_material: true })).toBe(true)
    expect(isDokumenNonMaterial({ ...KOSONG, is_non_material: true, jenis_permintaan_id: 'x' })).toBe(true)
  })

  it('dokumen PJ Kegiatan (false, tanpa jenis/kategori/detail) adalah material', () => {
    expect(isDokumenNonMaterial({ ...KOSONG, is_non_material: false })).toBe(false)
  })

  it.each([null, undefined])('baris lama dengan is_non_material %s ditebak dari rantai permintaan', (nilai) => {
    expect(isDokumenNonMaterial({ ...KOSONG, is_non_material: nilai })).toBe(true)
    expect(isDokumenNonMaterial({ ...KOSONG, is_non_material: nilai, kategori_permintaan_id: 'x' })).toBe(false)
  })
})
