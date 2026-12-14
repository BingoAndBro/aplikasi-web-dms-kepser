import { readFileSync } from 'node:fs'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'

import { kemajuanTautan } from '#/components/laporan/RincianTautanDrive'
import { DriveRiwayatStatus } from '#/components/laporan/RiwayatTautanDialog'
import { DRIVE_ALASAN_TIDAK_TERSEDIA } from '#/lib/google-drive/shared'
import { TAUTAN_AKSES_LABEL, type TautanListItem } from '#/lib/laporan/tautan-shared'

// Repo belum punya renderer DOM untuk dialog ini, jadi yang dijaga di sini hanya janji di layar yang
// mudah hilang tanpa sengaja. Perilakunya diuji di tes rute, layanan, dan integrasi.
const baca = (nama: string) => readFileSync(`src/components/laporan/${nama}.tsx`, 'utf8')
const dialog = baca('BagikanTautan')
const pilihan = baca('PilihanAkses')
const rincian = baca('RincianTautanDrive')
const riwayat = baca('RiwayatTautanDialog')
const emailLuar = baca('EmailLuarTautan')

describe('Dialog Bagikan Tautan', () => {
  it('mengelompokkan link DMS dan link Google Drive menurut tempat bisa dibukanya', () => {
    expect(pilihan).toContain('Link DMS (hanya dari jaringan kantor)')
    expect(pilihan).toContain('Link Google Drive (bisa dari mana saja)')
    expect(TAUTAN_AKSES_LABEL).toEqual({ LOGIN: 'DMS · Wajib login', PUBLIK: 'DMS · Tanpa login', DRIVE: 'Google Drive' })
  })

  it('peringatan Tanpa login menyebut server yang sedang dibuka ke internet', () => {
    expect(pilihan).toMatch(/dibuka ke internet, misalnya lewat ngrok, tautan ini benar-benar terbuka/)
  })

  it('alasan Drive nonaktif datang dari konstanta bersama', () => {
    expect(pilihan).toContain('DRIVE_ALASAN_TIDAK_TERSEDIA[')
    for (const pesan of Object.values(DRIVE_ALASAN_TIDAK_TERSEDIA)) expect(dialog + pilihan).not.toContain(pesan)
  })

  it('pembuat tanpa email mengisinya di dialog, dan email luar yang belum ditambahkan tidak hilang diam-diam', () => {
    expect(pilihan).toContain('<EmailPembuat onSiap={pilihan.setEmailPembuatSiap} />')
    expect(dialog).toContain('setError(pilihan.galatDraf)')
    expect(pilihan).toContain('belum ditambahkan. Tekan Tambah dulu')
  })
})

describe('Email luar', () => {
  it('dikonfirmasi dulu: dokumen negara, email benar, penerima bisa mengunduh', () => {
    expect(emailLuar).toMatch(/Ini dokumen negara\. Pastikan emailnya benar: penerima bisa melihat dan mengunduh/)
    expect(emailLuar).toContain('Ditolak Google. Hapus, lalu tambahkan email yang benar.')
  })
})

describe('Rincian dan Riwayat', () => {
  it('menyebut kemajuan, pengingat membuka link, dan link yang berubah', () => {
    expect(kemajuanTautan({ jumlah_siap: 120, jumlah_dokumen: 350, jumlah_dilewati: 0 })).toBe('120 dari 350 dokumen siap')
    expect(kemajuanTautan({ jumlah_siap: 3, jumlah_dokumen: 5, jumlah_dilewati: 2 })).toBe('3 dari 5 dokumen siap, 2 dilewati')
    expect(rincian).toContain('Segera buka link ini untuk memastikan bisa diakses.')
    expect(rincian).toContain('Link berubah sejak {formatDate(dokumen.link_berubah_sejak)}')
    expect(rincian).toContain('Salin semua link')
  })

  it('konfirmasi cabut menjelaskan bahwa arsip kantor tidak ikut dihapus', () => {
    expect(readFileSync('src/hooks/useCabutTautan.ts', 'utf8')).toContain('Dokumen di arsip kantor tidak ikut dihapus.')
  })

  it('tidak menampilkan path DMS maupun hitungan dibuka untuk tautan DRIVE', () => {
    expect(riwayat).toContain('!isDrive && item.path')
    expect(riwayat).toMatch(/isDrive \? '' : ` · dibuka \$\{item\.jumlah_akses\}×`/)
  })
})

describe('DriveRiwayatStatus — render per status', () => {
  const base: TautanListItem = {
    id: '00000000-0000-4000-8000-000000000001',
    sumber: 'LAPORAN_SAYA',
    akses: 'DRIVE',
    judul: 'Tautan uji',
    keterangan: null,
    path: null,
    jumlah_dokumen: 3,
    jumlah_akses: 0,
    created_at: '2026-10-22T01:00:00.000Z',
    last_accessed_at: null,
    revoked_at: null,
    drive_status: 'MENGUNGGAH',
    drive_progres: { selesai: 12, total: 40 },
    drive_url: null,
    drive_galat: null,
    drive_tertunda_akun: false,
  }
  const render = (patch: Partial<TautanListItem>) => renderToStaticMarkup(createElement(DriveRiwayatStatus, { item: { ...base, ...patch } }))

  it('menampilkan teks yang benar untuk setiap status', () => {
    expect(render({})).toContain('Menyiapkan 12/40')
    expect(render({ drive_status: 'MENUNGGU', drive_progres: null })).toContain('Menyiapkan…')
    expect(render({ drive_status: 'SIAP', drive_url: 'https://drive.google.com/drive/folders/x' })).toContain('Google Drive · Siap')
    expect(render({ drive_status: 'GAGAL', drive_galat: 'Kuota Google Drive penuh' })).toContain('Gagal: Kuota Google Drive penuh')
    expect(render({ drive_tertunda_akun: true })).toContain('Tertunda: akun Drive perlu dihubungkan ulang')
    const dicabut = { revoked_at: '2026-10-22T02:00:00.000Z' }
    expect(render({ ...dicabut, drive_status: 'MENGHAPUS' })).toContain('Dicabut · menghapus dari Drive…')
    expect(render({ ...dicabut, drive_status: 'DIHAPUS' })).toContain('Dicabut · terhapus dari Drive')
  })

  it('tidak pernah merender URL (path DMS maupun link Drive)', () => {
    const html = render({ drive_status: 'SIAP', drive_url: 'https://drive.google.com/drive/folders/rahasia', path: '/tautan/abc' })
    expect(html).not.toContain('drive.google.com')
    expect(html).not.toContain('/tautan/')
  })
})
