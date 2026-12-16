import { mkdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

export const PORT = 3200
export const ALAMAT = `http://127.0.0.1:${PORT}`
export const KATA_SANDI = 'Contoh-2026'
export const KERJA = process.env.PANDUAN_KERJA ?? join(tmpdir(), 'dms-panduan')
mkdirSync(KERJA, { recursive: true })

/** Orang-orang contoh; bukan pegawai sungguhan. */
export const PENGGUNA = [
  { username: 'admin.dms', nama: 'Admin DMS', nip: '199001012015011001', fungsi: 'Umum', peran: ['ADMIN'] },
  { username: 'rina.pratiwi', nama: 'Rina Pratiwi', nip: '199403122018012002', fungsi: 'Sosial', peran: ['PEGAWAI'] },
  { username: 'budi.santoso', nama: 'Budi Santoso', nip: '198807212012011003', fungsi: 'Sosial', peran: ['PEGAWAI'] },
  { username: 'sari.lestari', nama: 'Sari Lestari', nip: '199609052020122004', fungsi: 'Distribusi', peran: ['PEGAWAI'] },
  { username: 'agus.wijaya', nama: 'Agus Wijaya', nip: '198502142009011005', fungsi: 'Umum', peran: ['PEGAWAI', 'PPK'] },
  { username: 'dewi.anggraini', nama: 'Dewi Anggraini', nip: '198611302010012006', fungsi: 'Umum', peran: ['PEGAWAI', 'PPSPM'] },
  { username: 'hendra.kusuma', nama: 'Hendra Kusuma', nip: '198304172008011007', fungsi: 'Umum', peran: ['PEGAWAI', 'KEPALA_SUB_BAGIAN_UMUM'] },
  { username: 'maya.putri', nama: 'Maya Putri', nip: '199201252016012008', fungsi: 'Neraca', peran: ['PEGAWAI', 'PENANGGUNG_JAWAB_KINERJA'] },
  { username: 'andi.nugroho', nama: 'Andi Nugroho', nip: '199105192014011009', fungsi: 'Produksi', peran: ['PEGAWAI'] },
] as const

export const FUNGSI = {
  Sosial: ['SAKERNAS', 'SUSENAS'],
  Produksi: ['Survei Ubinan', 'Kerangka Sampel Area'],
  Distribusi: ['Survei Harga Konsumen', 'Sensus Ekonomi 2026'],
  Neraca: ['Survei Khusus Neraca Produksi'],
  IPDS: ['Desa Cantik'],
  Umum: ['Dukungan Manajemen'],
} as const
export const KOMPONEN = ['Pelatihan Petugas', 'Pengumpulan Data', 'Pengolahan Data']
export const PERMINTAAN = {
  'Perjalanan Dinas': { Translok: ['Translok < 8 Jam', 'Translok > 8 Jam'], 'Dinas Luar Kota': ['Dalam Provinsi'] },
  Honor: { 'Honor Petugas': ['Honor PPL', 'Honor PML'] },
  'Belanja Bahan': { Konsumsi: ['Konsumsi Rapat'] },
} as const
