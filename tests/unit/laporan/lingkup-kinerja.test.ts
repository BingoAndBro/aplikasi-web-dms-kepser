import { describe, expect, it } from 'vitest'

import { susunLingkupKinerja } from '#/lib/laporan/lingkup-kinerja'
import type { LaporanKinerjaRow } from '#/lib/laporan/monitoring-rows'
import { TAUTAN_JUDUL_MAX_LENGTH, TAUTAN_KETERANGAN_MAX_LENGTH } from '#/lib/laporan/tautan-shared'

const baris = (id: string, isi: Partial<LaporanKinerjaRow> = {}) => ({
  id, sumber: 'WORKFLOW', pengaju_id: 'u1', pengaju_nama: 'Budi', komponen_id: 'k1', komponen_nama: 'Honor', ...isi,
}) as LaporanKinerjaRow

const dokumen = [baris('a'), baris('b', { sumber: 'MANUAL' }), baris('c')]
const dasar = { dokumen, periode: { mode: 'TRIWULAN', tahun: 2026, triwulan: 1 } as const, kegiatanSaya: false, pencarian: '' }

describe('susunLingkupKinerja', () => {
  it('memisahkan dokumen alur dan dokumen Kasubag', () => {
    expect(susunLingkupKinerja(dasar)).toMatchObject({ dokumenIds: ['a', 'c'], manualArsipIds: ['b'] })
  })

  it.each([
    ['semua fungsi', {}, 'Laporan Kinerja - TW1 2026'],
    ['satu fungsi', { fungsi: 'Sosial' }, 'Laporan Kinerja Fungsi Sosial - TW1 2026'],
    ['nama fungsi yang sudah memuat "Fungsi"', { fungsi: 'Fungsi Sosial' }, 'Laporan Kinerja Fungsi Sosial - TW1 2026'],
    ['satu kegiatan', { fungsi: 'Sosial', kegiatan: 'Susenas' }, 'Laporan Kinerja Kegiatan Susenas - TW1 2026'],
    ['satu pegawai', { pegawai: 'Budi' }, 'Laporan Kinerja (Budi) - TW1 2026'],
  ])('judul %s', (_nama, isi, judul) => {
    expect(susunLingkupKinerja({ ...dasar, ...isi }).judul).toBe(judul)
  })

  it('keterangannya menyebut semua saringan yang aktif', () => {
    expect(susunLingkupKinerja(dasar).keterangan).toBe('Semua fungsi · Periode: TW1 2026 (Jan–Mar)')
    expect(susunLingkupKinerja({
      ...dasar, kegiatanSaya: true, fungsi: 'Sosial', kegiatan: 'Susenas', pencarian: ' kuitansi ',
      filter: { status: 'COMPLETED', pengajuId: 'u1', komponenId: 'k1', jenisId: 'j1', tanggalMulai: '2026-02-01' },
    }).keterangan).toBe([
      'Hanya kegiatan yang dipimpin pembuat tautan', 'Fungsi: Sosial', 'Kegiatan: Susenas', 'Periode: TW1 2026 (Jan–Mar)',
      'Status: Material', 'Pembuat: Budi', 'Komponen: Honor', 'Disaring menurut jenis permintaan',
      'Tanggal: 2026-02-01 s.d. akhir', 'Pencarian: "kuitansi"',
    ].join(' · '))
  })

  it('nama dan pencarian yang sangat panjang tetap muat di batas server, dengan periode di akhir judul', () => {
    const hasil = susunLingkupKinerja({ ...dasar, fungsi: 'x'.repeat(300), pencarian: 'y'.repeat(600) })
    expect(hasil.judul).toHaveLength(TAUTAN_JUDUL_MAX_LENGTH)
    expect(hasil.judul.endsWith('… - TW1 2026')).toBe(true)
    expect(hasil.keterangan).toHaveLength(TAUTAN_KETERANGAN_MAX_LENGTH)
  })
})
