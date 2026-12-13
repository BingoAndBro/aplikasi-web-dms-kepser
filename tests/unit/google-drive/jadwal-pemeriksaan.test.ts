import { describe, expect, it } from 'vitest'

import { pemeriksaanBerikutnya } from '#/lib/google-drive/jadwal-pemeriksaan'

describe('pemeriksaanBerikutnya: besok pukul 19.00 WIB', () => {
  it.each([
    ['selesai malam ini', '2026-12-13T19:04:00+07:00', '2026-12-14T19:00:00+07:00'],
    ['dijalankan pagi hari', '2026-12-13T08:00:00+07:00', '2026-12-14T19:00:00+07:00'],
    // 00.30 WIB masih tanggal 13 menurut UTC; yang dipakai tanggal di kantor.
    ['lewat tengah malam WIB', '2026-12-14T00:30:00+07:00', '2026-12-15T19:00:00+07:00'],
    ['akhir tahun', '2026-12-31T20:00:00+07:00', '2027-01-01T19:00:00+07:00'],
  ])('%s', (_nama, selesai, berikutnya) => {
    expect(pemeriksaanBerikutnya(new Date(selesai))).toEqual(new Date(berikutnya))
  })
})
