import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

import { keteranganPorsiKetuaTim, porsiKetuaTim } from '#/lib/laporan/porsi-ketua-tim'

describe('porsi nominal PJ Kegiatan', () => {
  const rows = [
    { jalur: 'KETUA_TIM', nominal_realisasi: 5_000_000 },
    { jalur: 'KETUA_TIM', nominal_realisasi: 3_000_000 },
    { jalur: 'PENGAJUAN', nominal_realisasi: 10_000_000 },
    { jalur: null, nominal_realisasi: 1_000_000 },
  ]

  it('menjumlahkan dokumen tambahan PJ Kegiatan saja', () => {
    expect(porsiKetuaTim(rows)).toBe(8_000_000)
    expect(keteranganPorsiKetuaTim(rows)).toBe('termasuk Rp8.000.000 ditambahkan PJ Kegiatan')
  })

  it('tidak menghitung berkas dimusnahkan dan nominal kosong, sama seperti totalnya', () => {
    expect(porsiKetuaTim([
      { jalur: 'KETUA_TIM', nominal_realisasi: 5_000_000, berkas_dimusnahkan: true },
      { jalur: 'KETUA_TIM', nominal_realisasi: null },
    ])).toBe(0)
  })

  it('tidak menampilkan keterangan bila tidak ada dokumen dari PJ Kegiatan', () => {
    expect(keteranganPorsiKetuaTim(rows.slice(2))).toBeNull()
    expect(keteranganPorsiKetuaTim([])).toBeNull()
  })

  it.each([
    'src/components/kinerja/MonitoringRealisasiView.tsx',
    'src/routes/pegawai/laporan/kegiatan.tsx',
    'src/routes/pegawai/laporan/saya.tsx',
    'src/routes/pegawai/monitoring-dokumen-tim.tsx',
  ])('%s menampilkan label PJ Kegiatan di tabel dan kartu', (file) => {
    const source = readFileSync(file, 'utf8')
    expect(source.match(/<JudulDokumenBerlabel /g)).toHaveLength(1)
    expect(source.match(/<LabelKetuaTim jalur=/g)).toHaveLength(1)
  })
})
