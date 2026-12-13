import { describe, expect, it } from 'vitest'

import {
  BATAS_NAMA,
  bersihkanNama,
  buatPenamaUnik,
  hapusEkstensi,
  namaArsipDokumen,
  namaFolderDokumen,
  periodeArsip,
  rakitNama,
} from '#/lib/susunan/nama-arsip'

const panjang = (nama: string) => [...nama].length

describe('bersihkanNama', () => {
  it('mengganti karakter terlarang Windows dan karakter kontrol dengan "-"', () => {
    expect(bersihkanNama('a/b\\c:d*e?f"g<h>i|j', 'Dokumen')).toBe('a-b-c-d-e-f-g-h-i-j')
    expect(bersihkanNama('baris\u0000satu\ndua', 'Dokumen')).toBe('baris-satu-dua')
  })

  it('merapatkan spasi dan membuang titik serta spasi di ujung', () => {
    expect(bersihkanNama('  Surat   Tugas . . ', 'Dokumen')).toBe('Surat Tugas')
  })

  it('memakai cadangan bila namanya habis, termasuk ".."', () => {
    expect(bersihkanNama('   ', 'Lampiran')).toBe('Lampiran')
    expect(bersihkanNama('..', 'Dokumen')).toBe('Dokumen')
    expect(bersihkanNama(null, 'Dokumen')).toBe('Dokumen')
  })

  it('membuang karakter pembalik arah teks, yang bisa menyamarkan ekstensi', () => {
    expect(bersihkanNama('nota\u202Efdp.exe', 'Dokumen')).toBe('notafdp.exe')
  })

  it('mempertahankan huruf beraksen dan emoji', () => {
    expect(bersihkanNama('Café 😀', 'Dokumen')).toBe('Café 😀')
  })
})

describe('rakitNama', () => {
  it('memotong di batas kata dan tidak menyentuh ekstensi', () => {
    expect(rakitNama({ nama: 'Laporan Perjalanan Dinas', ekstensi: 'pdf', maks: 24 })).toBe('Laporan Perjalanan.pdf')
  })

  it('memotong di tengah kata bila tidak ada batas kata yang layak', () => {
    expect(rakitNama({ nama: 'a'.repeat(80), ekstensi: 'pdf', maks: 50 })).toBe(`${'a'.repeat(46)}.pdf`)
  })

  it('memotong per karakter utuh, emoji tidak terbelah', () => {
    const nama = rakitNama({ nama: '😀'.repeat(60), maks: 50 })
    expect(nama).toBe('😀'.repeat(50))
  })

  it('menghitung akhiran di dalam batas panjang', () => {
    const nama = rakitNama({ nama: 'b'.repeat(80), ekstensi: 'pdf', akhiran: ' (2)', maks: 50 })
    expect(panjang(nama)).toBe(50)
    expect(nama.endsWith(' (2).pdf')).toBe(true)
  })

  it('memberi "_" pada nama khusus Windows, termasuk yang muncul setelah dipotong', () => {
    expect(rakitNama({ nama: 'CON', maks: 50 })).toBe('CON_')
    expect(rakitNama({ nama: 'nul', ekstensi: 'pdf', maks: 50 })).toBe('nul_.pdf')
    expect(rakitNama({ nama: 'com1.lama', ekstensi: 'pdf', maks: 50 })).toBe('com1_.lama.pdf')
    expect(rakitNama({ nama: 'AUX panjang', maks: 4 })).toBe('AUX_')
    expect(rakitNama({ nama: 'Konsumsi', maks: 50 })).toBe('Konsumsi')
  })

  it('mengabaikan ekstensi yang bentuknya tidak wajar', () => {
    expect(rakitNama({ nama: 'Surat', ekstensi: '../x', maks: 50 })).toBe('Surat')
    expect(rakitNama({ nama: 'Surat', ekstensi: 'PDF', maks: 50 })).toBe('Surat.pdf')
  })
})

describe('hapusEkstensi', () => {
  it('tidak menggandakan ekstensi yang sudah ada di nama lampiran', () => {
    expect(hapusEkstensi('Kuitansi.PDF', 'pdf')).toBe('Kuitansi')
    expect(hapusEkstensi('Kuitansi', 'pdf')).toBe('Kuitansi')
    expect(hapusEkstensi('SK No. 12', 'pdf')).toBe('SK No. 12')
    expect(hapusEkstensi('.pdf', 'pdf')).toBe('.pdf')
  })
})

describe('buatPenamaUnik', () => {
  it('memberi (2), (3) tanpa membedakan huruf besar/kecil', () => {
    const unik = buatPenamaUnik()
    expect(unik({ nama: 'Surat Tugas', ekstensi: 'pdf', maks: 50 })).toBe('Surat Tugas.pdf')
    expect(unik({ nama: 'SURAT TUGAS', ekstensi: 'pdf', maks: 50 })).toBe('SURAT TUGAS (2).pdf')
    expect(unik({ nama: 'surat tugas', ekstensi: 'pdf', maks: 50 })).toBe('surat tugas (3).pdf')
    expect(unik({ nama: 'Surat Tugas', ekstensi: 'jpg', maks: 50 })).toBe('Surat Tugas.jpg')
  })

  it('tidak bentrok dengan nama yang memang sudah berakhiran (2)', () => {
    const unik = buatPenamaUnik()
    unik({ nama: 'Nota (2)', maks: 50 })
    unik({ nama: 'Nota', maks: 50 })
    expect(unik({ nama: 'Nota', maks: 50 })).toBe('Nota (3)')
  })

  it('nama yang baru kembar setelah dipotong tetap dibedakan, dalam batas', () => {
    const unik = buatPenamaUnik()
    const a = unik({ nama: `${'x'.repeat(60)}A`, maks: 50 })
    const b = unik({ nama: `${'x'.repeat(60)}B`, maks: 50 })
    expect(a).not.toBe(b)
    expect(panjang(b)).toBe(50)
  })
})

describe('periodeArsip', () => {
  it.each([
    ['2026-01-01', '2026 Triwulan 1'],
    ['2026-03-31', '2026 Triwulan 1'],
    ['2026-04-01', '2026 Triwulan 2'],
    ['2026-09-30T10:00:00.000Z', '2026 Triwulan 3'],
    ['2025-12-31', '2025 Triwulan 4'],
  ])('%s -> %s', (tanggal, nama) => {
    expect(periodeArsip(tanggal).nama).toBe(nama)
  })

  it.each(['', '10/02/2026', '2026-13-01', '2026-02-31', '2026-2-1', null])(
    'tanggal %s tidak terbaca -> Tanpa Tanggal',
    (tanggal) => {
      expect(periodeArsip(tanggal)).toEqual({ nama: 'Tanpa Tanggal', tanggal: null, tahun: null, triwulan: null })
    },
  )
})

describe('namaArsipDokumen', () => {
  it('membuang tahun TERAKHIR dari judul jalur PENGAJUAN', () => {
    expect(namaArsipDokumen({ judul: 'Translok 2026 Budi', tahun: 2026, jalur: 'PENGAJUAN' })).toBe('Translok Budi')
    expect(namaArsipDokumen({ judul: 'Rapat 2026 Final 2026 Budi Santoso', tahun: 2026, jalur: 'PENGAJUAN' }))
      .toBe('Rapat 2026 Final Budi Santoso')
  })

  it('tidak mengubah judul jalur KETUA_TIM maupun judul tanpa tahun', () => {
    expect(namaArsipDokumen({ judul: 'SK Tim 2026 Susenas', tahun: 2026, jalur: 'KETUA_TIM' })).toBe('SK Tim 2026 Susenas')
    expect(namaArsipDokumen({ judul: 'Translok Budi', tahun: 2026, jalur: 'PENGAJUAN' })).toBe('Translok Budi')
    expect(namaArsipDokumen({ judul: 'Translok 2025 Budi', tahun: 2026, jalur: 'PENGAJUAN' })).toBe('Translok 2025 Budi')
  })
})

describe('namaFolderDokumen', () => {
  it('memakai tanggal di depan, atau hanya nama bila tanggal tidak terbaca', () => {
    expect(namaFolderDokumen({ tanggal: '2026-02-10', nama: 'Translok Budi' })).toBe('2026-02-10 Translok Budi')
    expect(namaFolderDokumen({ tanggal: 'kemarin', nama: 'Translok Budi' })).toBe('Translok Budi')
    expect(namaFolderDokumen({ tanggal: '2026-02-10', nama: ' ' })).toBe('2026-02-10 Dokumen')
  })
})

it('batas panjang sesuai spec bagian 3', () => {
  expect(BATAS_NAMA).toEqual({ fungsi: 25, kegiatan: 35, periode: 15, dokumen: 50, file: 50, zip: 35 })
})
