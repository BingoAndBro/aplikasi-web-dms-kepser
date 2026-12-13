import { describe, expect, it } from 'vitest'

import { pemeriksaanBerikutnya } from '#/lib/google-drive/jadwal-pemeriksaan'

describe('pemeriksaanBerikutnya: pukul 15.00 WIB terdekat', () => {
  it.each([
    ['selesai sore ini', '2026-12-13T15:04:00+07:00', '2026-12-14T15:00:00+07:00'],
    // Yang terlewat dikerjakan pagi; sorenya tetap diperiksa, tidak melompat sehari.
    ['dijalankan pagi hari', '2026-12-13T08:00:00+07:00', '2026-12-13T15:00:00+07:00'],
    ['tepat pukul 15.00', '2026-12-13T15:00:00+07:00', '2026-12-14T15:00:00+07:00'],
    // 00.30 WIB masih tanggal 13 menurut UTC; yang dipakai tanggal di kantor.
    ['lewat tengah malam WIB', '2026-12-14T00:30:00+07:00', '2026-12-14T15:00:00+07:00'],
    ['akhir tahun', '2026-12-31T20:00:00+07:00', '2027-01-01T15:00:00+07:00'],
  ])('%s', (_nama, selesai, berikutnya) => {
    expect(pemeriksaanBerikutnya(new Date(selesai))).toEqual(new Date(berikutnya))
  })
})
