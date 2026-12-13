import path from 'node:path'
import { mkdir, rm, writeFile } from 'node:fs/promises'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import {
  buildManualDocumentFolderName,
  buildWorkflowDocumentFolderName,
  buildZipPlan,
  DocumentZipTooLargeError,
  DocumentZipTooManyEntriesError,
  hitungUkuranDokumen,
  streamDocumentZip,
} from '#/lib/export/document-zip'
import type { DokumenArsip, DokumenZip, LampiranZip } from '#/lib/susunan/susunan-zip'

const BASE_OPTIONS = {
  requesterLabel: 'Budi Santoso',
  requesterRole: 'PEGAWAI',
  sourceDescription: 'Laporan Saya (filter aktif klien)',
  generatedAt: new Date('2026-05-29T03:04:05.000Z'),
}

function lampiran(nama: string, logicalPath: string, ekstensi = 'pdf'): LampiranZip {
  return { nama, ekstensi, logicalPath }
}

function dokumenZip(files: LampiranZip[], dokumen: Partial<DokumenArsip> = {}, skipReason?: string): DokumenZip {
  return {
    dokumen: {
      sumber: 'DOKUMEN',
      id: 'doc-a',
      asal: 'PENGAJUAN',
      fungsiId: 'f1',
      fungsiNama: 'Sosial',
      kegiatanId: 'k1',
      kegiatanNama: 'Susenas',
      tanggal: '2026-05-29',
      nama: 'Dokumen A',
      ...dokumen,
    },
    files,
    skipReason,
  }
}

const FOLDER_A = 'Sosial/Susenas/2026 Triwulan 2/2026-05-29 Dokumen A'

describe('buildZipPlan (murni, tanpa file system)', () => {
  it('menyusun Fungsi/Kegiatan/Periode/Dokumen dan menomori nama lampiran yang sama', () => {
    const plan = buildZipPlan([
      dokumenZip([lampiran('Kuitansi', 'u/1.pdf'), lampiran('kuitansi', 'u/2.pdf')]),
    ], BASE_OPTIONS)

    expect(plan.includedFolders[0].folderPath).toBe(FOLDER_A)
    expect(plan.includedFolders[0].files.map(file => [file.namaFile, file.logicalPath])).toEqual([
      ['Kuitansi.pdf', 'u/1.pdf'],
      ['kuitansi (2).pdf', 'u/2.pdf'],
    ])
    expect(plan.skipped).toEqual([])
    // Nomor (2) bukan pemotongan, jadi tidak perlu catatan nama lengkap.
    expect(plan.daftarIsiText).not.toContain('nama lengkap')
  })

  it('tanpa folder periode untuk ZIP berkas arsip', () => {
    const plan = buildZipPlan([dokumenZip([lampiran('a', 'u/a.pdf')])], { ...BASE_OPTIONS, denganPeriode: false })

    expect(plan.includedFolders[0].folderPath).toBe('Sosial/Susenas/2026-05-29 Dokumen A')
  })

  it('daftar isi memuat peminta, sumber, fungsi, kegiatan, asal, folder, dan file', () => {
    const { daftarIsiText } = buildZipPlan([
      dokumenZip([lampiran('a', 'u/a.pdf')], { asal: 'KETUA_TIM' }),
    ], BASE_OPTIONS)

    expect(daftarIsiText).toContain('2026-05-29T03:04:05.000Z')
    expect(daftarIsiText).toContain('Diminta oleh: Budi Santoso (PEGAWAI)')
    expect(daftarIsiText).toContain('Sumber: Laporan Saya (filter aktif klien)')
    expect(daftarIsiText).toContain('1. 2026-05-29 Dokumen A')
    expect(daftarIsiText).toContain('Fungsi: Sosial')
    expect(daftarIsiText).toContain('Kegiatan: Susenas')
    expect(daftarIsiText).toContain('Asal: PJ Kegiatan')
    expect(daftarIsiText).toContain(`Folder: ${FOLDER_A} (1 file)`)
    expect(daftarIsiText).toContain('- a.pdf\n')
    expect(daftarIsiText).toMatch(/Dokumen dilewati \(0\):\n\(tidak ada\)/)
  })

  it('nama yang terpotong di ZIP tetap tertulis lengkap di daftar isi', () => {
    const namaDokumen = `Laporan ${'panjang '.repeat(12)}akhir dokumen`
    const namaFile = `Lampiran ${'rinci '.repeat(14)}akhir file`
    const { daftarIsiText, includedFolders } = buildZipPlan([
      dokumenZip([lampiran(namaFile, 'u/a.pdf')], { nama: namaDokumen }),
    ], BASE_OPTIONS)

    expect(includedFolders[0].folderPath).not.toContain('akhir dokumen')
    expect(includedFolders[0].files[0].namaFile).not.toContain('akhir file')
    expect(daftarIsiText).toContain(`1. 2026-05-29 ${namaDokumen}`)
    expect(daftarIsiText).toContain(`(nama lengkap: ${namaFile})`)
  })

  it('dokumen tanpa file dicatat beserta alasannya', () => {
    const { includedFolders, skipped, daftarIsiText } = buildZipPlan([
      dokumenZip([lampiran('a', 'u/a.pdf')]),
      dokumenZip([], { id: 'b', nama: 'Kosong' }),
      dokumenZip([], { id: 'c', nama: 'Lama' }, 'lampiran sudah dibersihkan'),
    ], BASE_OPTIONS)

    expect(includedFolders).toHaveLength(1)
    expect(skipped).toEqual([
      { label: '2026-05-29 Kosong', reason: 'tanpa lampiran' },
      { label: '2026-05-29 Lama', reason: 'lampiran sudah dibersihkan' },
    ])
    expect(daftarIsiText).toContain('- 2026-05-29 Lama - lampiran sudah dibersihkan')
  })

  it('baris baru di nama buatan pengguna tidak bisa menambah baris di daftar isi', () => {
    const { daftarIsiText } = buildZipPlan([
      dokumenZip([lampiran('x', 'u/a.pdf')], { nama: 'Asli\n99. Baris palsu' }),
    ], { ...BASE_OPTIONS, sourceDescription: 'Tautan\r\nBaris palsu' })

    expect(daftarIsiText).not.toMatch(/^99\./m)
    expect(daftarIsiText).not.toMatch(/^Baris palsu/m)
  })

  it('daftar isi tidak memuat path penyimpanan', () => {
    const { daftarIsiText } = buildZipPlan([
      dokumenZip([lampiran('a', 'secret-owner-id/secret-doc/file.pdf')]),
    ], BASE_OPTIONS)

    expect(daftarIsiText).not.toContain('secret-owner-id')
    expect(daftarIsiText).not.toContain('secret-doc')
    expect(daftarIsiText).not.toContain(path.resolve('storage'))
  })

  it('menolak lebih dari 500 dokumen', () => {
    expect(() => buildZipPlan(banyakDokumen(501), BASE_OPTIONS)).toThrow(DocumentZipTooManyEntriesError)
    expect(() => buildZipPlan(banyakDokumen(500), BASE_OPTIONS)).not.toThrow()
  })
})

describe('nama folder lama (masih dipakai salinan tautan Google Drive)', () => {
  it('dokumen alur: tanggal, judul, dan 8 karakter ID', () => {
    expect(buildWorkflowDocumentFolderName({
      id: 'abcdefgh-1111-2222-3333-444444444444', judul: 'Judul Dokumen', tanggal: '2026-05-29T10:00:00.000Z',
    })).toBe('2026-05-29_Judul_Dokumen_abcdefgh')
    expect(buildWorkflowDocumentFolderName({
      id: 'aaaaaaaa-1111-2222-3333-444444444444', judul: '/\\😀', tanggal: '2026-01-01',
    })).toBe('2026-01-01_Dokumen_aaaaaaaa')
  })

  it('dokumen tambahan: awalan [Manual]', () => {
    expect(buildManualDocumentFolderName({ id: 'zzzzzzzz-1111-2222-3333-444444444444', judul: 'Judul Manual' }))
      .toBe('[Manual] Judul_Manual_zzzzzzzz')
  })
})

describe('streamDocumentZip (lapisan I/O, folder sementara)', () => {
  const TEST_ROOT = path.resolve('.tmp', 'document-zip-test')

  beforeEach(async () => {
    await rm(TEST_ROOT, { force: true, recursive: true })
    await mkdir(TEST_ROOT, { recursive: true })
  })

  afterEach(async () => {
    await rm(TEST_ROOT, { force: true, recursive: true })
  })

  it('menjawab 200 application/zip dengan Content-Disposition dan no-store', async () => {
    await writeFileAt('owner/doc/file.pdf', 'small file content')

    const response = await streamDocumentZip(
      [dokumenZip([lampiran('file', 'owner/doc/file.pdf')])],
      { ...BASE_OPTIONS, filename: 'Laporan Saya 2026 TW 2.zip' },
      { root: TEST_ROOT },
    )

    expect(response.status).toBe(200)
    expect(response.headers.get('Content-Type')).toBe('application/zip')
    expect(response.headers.get('Content-Disposition')).toBe('attachment; filename="Laporan Saya 2026 TW 2.zip"')
    expect(response.headers.get('Cache-Control')).toBe('no-store')

    await response.arrayBuffer()
  })

  it('nama berkas non-ASCII dikirim lewat filename*, dan tanda kutip/baris baru tidak bisa menyisip ke header', async () => {
    const kirim = async (filename: string) => {
      const response = await streamDocumentZip([], { ...BASE_OPTIONS, filename }, { root: TEST_ROOT })
      await response.arrayBuffer()
      return response.headers.get('Content-Disposition')
    }

    expect(await kirim("Tautan Café (1)'.zip"))
      .toBe(`attachment; filename="Tautan Caf_ (1)'.zip"; filename*=UTF-8''Tautan%20Caf%C3%A9%20%281%29%27.zip`)
    expect(await kirim('a"\r\nX-Evil: 1.zip')).toBe('attachment; filename="a___X-Evil: 1.zip"')
  })

  it('file yang hilang dilewati dan ZIP tetap selesai', async () => {
    const { response, daftarIsi } = await streamDenganArsipPalsu([dokumenZip([lampiran('hilang', 'owner/doc/missing.pdf')])])

    expect(response.status).toBe(200)
    expect(daftarIsi()).toContain('2026-05-29 Dokumen A / hilang - file tidak ditemukan')
    expect(daftarIsi()).toContain('2026-05-29 Dokumen A - semua lampiran tidak dapat diakses')
  })

  it('file lebih dari 250 MB dilewati tanpa dibaca', async () => {
    const createReadStream = vi.fn()
    const { response, daftarIsi } = await streamDenganArsipPalsu(
      [dokumenZip([lampiran('besar', 'owner/doc/big.pdf')])],
      { stat: async () => ({ isFile: () => true, size: 251 * 1024 * 1024 }), createReadStream },
    )

    expect(response.status).toBe(200)
    expect(createReadStream).not.toHaveBeenCalled()
    expect(daftarIsi()).toContain('melebihi 250 MB')
  })

  it('menulis DAFTAR_ISI.txt lebih dulu, lalu file per dokumen', async () => {
    await writeFileAt('owner/doc/a.pdf', 'content a')
    await writeFileAt('owner/doc/b.pdf', 'content b')

    const { nama } = await streamDenganArsipPalsu([
      dokumenZip([lampiran('a', 'owner/doc/a.pdf'), lampiran('b', 'owner/doc/b.pdf')]),
    ])

    expect(nama()).toEqual(['DAFTAR_ISI.txt', `${FOLDER_A}/a.pdf`, `${FOLDER_A}/b.pdf`])
  })

  it('menolak lebih dari 500 dokumen sebelum menyentuh file system', async () => {
    const statSpy = vi.fn()
    const createReadStreamSpy = vi.fn()

    await expect(streamDocumentZip(
      banyakDokumen(501),
      { ...BASE_OPTIONS, filename: 'export.zip' },
      { root: TEST_ROOT, stat: statSpy, createReadStream: createReadStreamSpy },
    )).rejects.toThrow(DocumentZipTooManyEntriesError)

    expect(statSpy).not.toHaveBeenCalled()
    expect(createReadStreamSpy).not.toHaveBeenCalled()
  })

  it('menolak isi lebih dari 2 GB, kecuali hanya satu dokumen', async () => {
    const besar = { stat: async () => ({ isFile: () => true, size: 200 * 1024 * 1024 }), createReadStream: vi.fn() }
    const sebelas = (awal: string) => Array.from({ length: 11 }, (_, i) => lampiran(`f${i}`, `${awal}/${i}.pdf`))

    await expect(streamDenganArsipPalsu([dokumenZip(sebelas('a')), dokumenZip([lampiran('x', 'b/1.pdf')], { id: 'b' })], besar))
      .rejects.toThrow(DocumentZipTooLargeError)
    await expect(streamDenganArsipPalsu([dokumenZip(sebelas('a'))], besar)).resolves.toBeDefined()
  })

  it('galat fatal archiver sebelum ada isi menjadi penolakan, bukan ZIP kosong', async () => {
    const fakeArchive = {
      append: vi.fn(),
      finalize: vi.fn(function (this: { errorListener?: (err: Error) => void }) {
        this.errorListener?.(new Error('boom'))
      }),
      pipe: vi.fn(),
      on: vi.fn(function (this: { errorListener?: (err: Error) => void }, event: string, listener: (err: Error) => void) {
        if (event === 'error') this.errorListener = listener
      }),
    }

    await expect(streamDocumentZip(
      [dokumenZip([lampiran('a', 'owner/a.pdf')])],
      { ...BASE_OPTIONS, filename: 'export.zip' },
      { root: TEST_ROOT, createArchive: () => fakeArchive },
    )).rejects.toThrow('boom')
  })

  it('logicalPath yang keluar dari folder penyimpanan dilewati, tidak pernah dibaca', async () => {
    const statSpy = vi.fn()
    const createReadStream = vi.fn()
    const { response, nama } = await streamDenganArsipPalsu(
      [dokumenZip([lampiran('evil', '../../etc/passwd')])],
      { stat: statSpy, createReadStream },
    )

    expect(response.status).toBe(200)
    expect(statSpy).not.toHaveBeenCalled()
    expect(createReadStream).not.toHaveBeenCalled()
    expect(nama()).toEqual(['DAFTAR_ISI.txt'])
  })

  it('hitungUkuranDokumen menjumlah per dokumen; file hilang dan path berbahaya dihitung 0', async () => {
    await writeFileAt('owner/doc/a.pdf', '12345')
    await writeFileAt('owner/doc/b.pdf', '123')

    await expect(hitungUkuranDokumen([
      dokumenZip([lampiran('a', 'owner/doc/a.pdf'), lampiran('b', 'owner/doc/b.pdf')]),
      dokumenZip([]),
      dokumenZip([lampiran('hilang', 'owner/doc/x.pdf'), lampiran('evil', '../../a'), lampiran('b', 'owner/doc/b.pdf')]),
    ], { root: TEST_ROOT })).resolves.toEqual([8, 0, 3])
  })

  async function streamDenganArsipPalsu(daftar: DokumenZip[], deps: Parameters<typeof streamDocumentZip>[2] = {}) {
    const append = vi.fn((_source: unknown, _data: { name: string }) => undefined)
    const arsip = { append, finalize: vi.fn(() => Promise.resolve()), pipe: vi.fn(), on: vi.fn() }
    const response = await streamDocumentZip(
      daftar, { ...BASE_OPTIONS, filename: 'export.zip' }, { root: TEST_ROOT, ...deps, createArchive: () => arsip },
    )
    return {
      response,
      nama: () => append.mock.calls.map(([, data]) => data.name),
      daftarIsi: () => String(append.mock.calls[0][0]),
    }
  }

  async function writeFileAt(logicalPath: string, content: string): Promise<void> {
    const fullPath = path.join(TEST_ROOT, logicalPath)
    await mkdir(path.dirname(fullPath), { recursive: true })
    await writeFile(fullPath, content)
  }
})

function banyakDokumen(jumlah: number): DokumenZip[] {
  return Array.from({ length: jumlah }, (_, i) => dokumenZip([lampiran(`f${i}`, `u/${i}.pdf`)], { id: `d${i}` }))
}
