import { describe, expect, it } from 'vitest'

import { namaBerkasZip, susunZip, type DokumenZip } from '#/lib/susunan/susunan-zip'

function dok(id: string, ubah: Partial<DokumenZip['dokumen']> = {}, files: DokumenZip['files'] = [lampiran('Kuitansi')]): DokumenZip {
  return {
    dokumen: {
      sumber: 'DOKUMEN',
      id,
      asal: 'PENGAJUAN',
      fungsiId: 'f1',
      fungsiNama: 'Fungsi Sosial',
      kegiatanId: 'k1',
      kegiatanNama: 'Susenas',
      tanggal: '2026-02-10',
      nama: 'Translok Budi',
      ...ubah,
    },
    files,
  }
}

function lampiran(nama: string, ekstensi = 'pdf') {
  return { nama, ekstensi, logicalPath: `u/${nama}.${ekstensi}` }
}

const jalur = (daftar: DokumenZip[], denganPeriode = true) =>
  susunZip(daftar, { denganPeriode }).flatMap(d => d.files.map(f => `${d.folderPath}/${f.namaFile}`))

describe('susunZip', () => {
  it('menyusun Fungsi/Kegiatan/Periode/Dokumen/File', () => {
    expect(jalur([dok('a', {}, [lampiran('Surat Tugas'), lampiran('Kuitansi')])])).toEqual([
      'Fungsi Sosial/Susenas/2026 Triwulan 1/2026-02-10 Translok Budi/Surat Tugas.pdf',
      'Fungsi Sosial/Susenas/2026 Triwulan 1/2026-02-10 Translok Budi/Kuitansi.pdf',
    ])
  })

  it('ZIP berkas tidak memakai folder periode', () => {
    expect(jalur([dok('a')], false)).toEqual(['Fungsi Sosial/Susenas/2026-02-10 Translok Budi/Kuitansi.pdf'])
  })

  it('dokumen kembar dan lampiran kembar (beda huruf besar) diberi nomor', () => {
    expect(jalur([
      dok('a', {}, [lampiran('Nota'), lampiran('NOTA')]),
      dok('b', { nama: 'TRANSLOK budi' }),
    ])).toEqual([
      'Fungsi Sosial/Susenas/2026 Triwulan 1/2026-02-10 Translok Budi/Nota.pdf',
      'Fungsi Sosial/Susenas/2026 Triwulan 1/2026-02-10 Translok Budi/NOTA (2).pdf',
      'Fungsi Sosial/Susenas/2026 Triwulan 1/2026-02-10 TRANSLOK budi (2)/Kuitansi.pdf',
    ])
  })

  it('kegiatan berbeda yang namanya sama setelah dipotong menjadi dua folder', () => {
    const panjang = 'Survei Angkatan Kerja Nasional Semesteran'
    const hasil = susunZip([
      dok('a', { kegiatanId: 'k1', kegiatanNama: `${panjang} Februari` }),
      dok('b', { kegiatanId: 'k2', kegiatanNama: `${panjang} Agustus` }),
      dok('c', { kegiatanId: 'k1', kegiatanNama: `${panjang} Februari`, nama: 'Lain' }),
    ], { denganPeriode: true })
    const kegiatan = (id: string) => hasil.find(d => d.dokumen.id === id)!.folderPath.split('/')[1]

    expect(kegiatan('a')).not.toBe(kegiatan('b'))
    expect(kegiatan('a')).toBe(kegiatan('c'))
  })

  it('dokumen tanpa file tidak memakai nomor urut nama dan tetap dilaporkan', () => {
    const hasil = susunZip([
      { ...dok('a', {}, []), skipReason: 'lampiran sudah dibersihkan' },
      dok('b'),
    ], { denganPeriode: true })

    expect(hasil.find(d => d.dokumen.id === 'a')).toMatchObject({ files: [], skipReason: 'lampiran sudah dibersihkan' })
    expect(hasil.find(d => d.dokumen.id === 'b')!.folderPath).toMatch(/2026-02-10 Translok Budi$/)
  })

  it('tidak ada bagian path yang bisa keluar dari folder ZIP', () => {
    const [hasil] = jalur([dok('a', { fungsiNama: '../..', kegiatanNama: '..\\..', nama: '../../etc' }, [lampiran('../x')])])
    expect(hasil.split('/')).toHaveLength(5)
    expect(hasil.split('/')).not.toContain('..')
  })

  it('path terpanjang muat di batas 260 karakter Windows', () => {
    const kata = 'Dokumentasi Pelaksanaan Kegiatan '.repeat(10)
    const [hasil] = jalur([dok('a', { fungsiNama: kata, kegiatanNama: kata, nama: kata }, [lampiran(kata)])])
    const unduhan = 'C:\\Users\\nama.pegawai.panjang\\Downloads\\'
    const folderZip = 'x'.repeat(35)

    expect([...hasil].length).toBeLessThanOrEqual(179)
    expect(`${unduhan}${folderZip}\\${hasil}`.length).toBeLessThan(260)
  })
})

describe('namaBerkasZip', () => {
  const d = (tanggal: string) => dok('a', { tanggal }).dokumen

  it('menyebut triwulan, tahun, atau tidak keduanya menurut isinya', () => {
    expect(namaBerkasZip({ awalan: 'Laporan Saya', dokumen: [d('2026-01-05'), d('2026-03-01')] })).toBe('Laporan Saya 2026 TW 1.zip')
    expect(namaBerkasZip({ awalan: 'Laporan Saya', dokumen: [d('2026-01-05'), d('2026-06-01')] })).toBe('Laporan Saya 2026.zip')
    expect(namaBerkasZip({ awalan: 'Laporan Saya', dokumen: [d('2025-01-05'), d('2026-06-01')] })).toBe('Laporan Saya.zip')
    expect(namaBerkasZip({ awalan: 'Laporan Saya', dokumen: [d('rusak'), d('2026-06-01')] })).toBe('Laporan Saya.zip')
  })

  it('akhiran tetap dan nomor bagian tidak pernah terpotong', () => {
    const nama = namaBerkasZip({
      awalan: 'Berkas Uang Persediaan Tambahan Kegiatan Statistik', akhiran: ' - TA 2026', dokumen: [], nomor: 2,
    })
    expect(nama.endsWith(' - TA 2026 (2).zip')).toBe(true)
    expect([...nama.replace(/\.zip$/, '')].length).toBeLessThanOrEqual(35)
    expect(namaBerkasZip({ awalan: 'Berkas LS', akhiran: ' - TA 2026', dokumen: [] })).toBe('Berkas LS - TA 2026.zip')
  })
})
