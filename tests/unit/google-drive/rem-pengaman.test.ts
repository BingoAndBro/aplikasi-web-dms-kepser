import { describe, expect, it } from 'vitest'

import { remAktif } from '#/lib/google-drive/rem-pengaman'

describe('remAktif: lebih dari 20 item DAN lebih dari 10% isi arsip', () => {
  it.each([
    [20, 20, false],
    [21, 21, true],
    [21, 210, false],
    [22, 210, true],
    [21, 5000, false],
    [501, 5000, true],
    [0, 0, false],
  ])('%i hilang dari %i -> %s', (hilang, total, harapan) => {
    expect(remAktif({ hilang, total })).toBe(harapan)
  })

  it('persetujuan ADMIN hanya berlaku sampai jumlah yang dilihatnya', () => {
    expect(remAktif({ hilang: 50, total: 100, disetujui: 50 })).toBe(false)
    expect(remAktif({ hilang: 51, total: 100, disetujui: 50 })).toBe(true)
  })
})
