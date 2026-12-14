// Isi tautan dan ZIP Laporan Kinerja: dokumen yang sedang tampil, judul bawaan, dan keterangannya. Murni; dipakai klien.
import { jumlahFilterLanjutan, pilihanKomponen, type DetailFilterValue } from '#/lib/laporan/filter-dokumen-kinerja'
import type { LaporanKinerjaRow } from '#/lib/laporan/monitoring-rows'
import { periodeLabel, type PeriodeValue } from '#/lib/laporan/periode'
import { laporanStatusLabel } from '#/lib/laporan/status-laporan'
import { TAUTAN_JUDUL_MAX_LENGTH, TAUTAN_KETERANGAN_MAX_LENGTH } from '#/lib/laporan/tautan-shared'

export type LingkupKinerja = {
  judul: string
  keterangan: string
  dokumenIds: string[]
  manualArsipIds: string[]
}

export function susunLingkupKinerja({
  dokumen,
  periode,
  kegiatanSaya,
  pegawai,
  fungsi,
  kegiatan,
  pencarian,
  filter,
}: {
  /** Dokumen yang sedang tampil di tingkat ini, setelah pencarian dan filter. */
  dokumen: readonly LaporanKinerjaRow[]
  periode: PeriodeValue
  kegiatanSaya: boolean
  pegawai?: string
  fungsi?: string
  kegiatan?: string
  pencarian: string
  /** Hanya di daftar dokumen satu kegiatan. */
  filter?: DetailFilterValue
}): LingkupKinerja {
  const labelPeriode = periodeLabel(periode)
  const tingkat = kegiatan ? `Kegiatan ${kegiatan}` : fungsi ? denganAwalan('Fungsi', fungsi) : null
  const nama = ['Laporan Kinerja', tingkat, pegawai ? `(${pegawai})` : null].filter(Boolean).join(' ')
  // "TW1 2026 (Jan–Mar)" cukup "TW1 2026" di judul; lengkapnya ada di keterangan.
  const akhiran = ` - ${labelPeriode.replace(/ \(.*\)$/, '')}`
  const cari = pencarian.trim()

  return {
    judul: potong(nama, TAUTAN_JUDUL_MAX_LENGTH - akhiran.length) + akhiran,
    keterangan: potong([
      kegiatanSaya ? 'Hanya kegiatan yang dipimpin pembuat tautan' : null,
      pegawai ? `Pegawai: ${pegawai}` : null,
      fungsi ? `Fungsi: ${fungsi}` : 'Semua fungsi',
      kegiatan ? `Kegiatan: ${kegiatan}` : null,
      `Periode: ${labelPeriode}`,
      ...(filter ? keteranganFilter(filter, dokumen) : []),
      cari ? `Pencarian: "${cari}"` : null,
    ].filter(Boolean).join(' · '), TAUTAN_KETERANGAN_MAX_LENGTH),
    dokumenIds: dokumen.filter(row => row.sumber !== 'MANUAL').map(row => row.id),
    manualArsipIds: dokumen.filter(row => row.sumber === 'MANUAL').map(row => row.id),
  }
}

function keteranganFilter(filter: DetailFilterValue, dokumen: readonly LaporanKinerjaRow[]): (string | null)[] {
  const komponen = pilihanKomponen(dokumen).find(pilihan => pilihan.id === filter.komponenId)
  const { komponenId: _komponen, tanggalMulai, tanggalAkhir, ...permintaan } = filter
  const jumlahPermintaan = jumlahFilterLanjutan(permintaan)
  return [
    filter.status !== 'ALL' ? `Status: ${laporanStatusLabel(filter.status)}` : null,
    filter.pengajuId ? `Pembuat: ${dokumen.find(row => row.pengaju_id === filter.pengajuId)?.pengaju_nama ?? '-'}` : null,
    komponen ? `Komponen: ${komponen.nama}` : null,
    jumlahPermintaan > 0 ? 'Disaring menurut jenis permintaan' : null,
    tanggalMulai || tanggalAkhir ? `Tanggal: ${tanggalMulai ?? 'awal'} s.d. ${tanggalAkhir ?? 'akhir'}` : null,
  ]
}

const denganAwalan = (awalan: string, nama: string) =>
  nama.toLowerCase().startsWith(`${awalan.toLowerCase()} `) ? nama : `${awalan} ${nama}`

const potong = (teks: string, maks: number) => (teks.length <= maks ? teks : `${teks.slice(0, maks - 1).trimEnd()}…`)
