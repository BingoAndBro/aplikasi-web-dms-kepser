import { beforeEach, describe, expect, it, vi } from 'vitest'

const DOC = '33333333-3333-4333-8333-333333333333'
const DOC_2 = '33333333-3333-4333-8333-333333333334'

const mocks = vi.hoisted(() => ({
  loadDocumentAccessContextsForExport: vi.fn(),
  resolveDocumentLampiranReferenceFromContext: vi.fn(),
  attachments: vi.fn(),
}))

vi.mock('#/db/client', () => ({
  db: { select: () => ({ from: () => ({ where: () => ({ orderBy: () => Promise.resolve(mocks.attachments()) }) }) }) },
}))
vi.mock('#/lib/storage/document-file-access', () => ({
  loadDocumentAccessContextsForExport: mocks.loadDocumentAccessContextsForExport,
  resolveDocumentLampiranReferenceFromContext: mocks.resolveDocumentLampiranReferenceFromContext,
}))

import { buildLaporanZipEntries, buildManualArsipZipEntries } from '#/lib/export/laporan-zip-entries'
import type { DokumenRow } from '#/lib/dokumen/types'

function row(overrides: Record<string, unknown> = {}): DokumenRow {
  return {
    id: DOC, judul: 'Rapat 2026 Andi', tahun: 2026, tanggal: '2026-10-01', nama_dokumen: 'Undangan',
    fungsi_id: 'f1', fungsi_nama: 'Sosial', kegiatan_jenis_id: 'k1', kegiatan_nama: 'Susenas',
    lampiran_urls: [{ nama: 'A', url: 'a.pdf' }, { nama: 'B', url: 'b.pdf' }, { nama: 'C', url: 'c.pdf' }],
    ...overrides,
  } as unknown as DokumenRow
}

function context(overrides: Record<string, unknown> = {}) {
  return { document: { jalur: 'PENGAJUAN' }, isInDestroyedBerkas: false, isLampiranCleaned: false, ...overrides }
}

beforeEach(() => {
  vi.clearAllMocks()
  mocks.loadDocumentAccessContextsForExport.mockResolvedValue(new Map([[DOC, context()]]))
  mocks.resolveDocumentLampiranReferenceFromContext.mockImplementation((_ctx: unknown, index: number) => (
    { ok: true, logicalPath: `dokumen/${DOC}/f${index}.PDF` }
  ))
})

describe('buildLaporanZipEntries', () => {
  it('mengisi kunci DOKUMEN:<id>:<index> sesuai index lampiran asli (index yang tidak tersedia dilewati)', async () => {
    mocks.resolveDocumentLampiranReferenceFromContext.mockImplementation((_ctx: unknown, index: number) => (
      index === 1 ? { ok: false, status: 404, message: 'x' } : { ok: true, logicalPath: `dokumen/${DOC}/f${index}.pdf` }
    ))

    const [entry] = await buildLaporanZipEntries([row()])
    expect(entry.files.map((file) => [file.kunci, file.logicalPath])).toEqual([
      [`DOKUMEN:${DOC}:0`, `dokumen/${DOC}/f0.pdf`],
      [`DOKUMEN:${DOC}:2`, `dokumen/${DOC}/f2.pdf`],
    ])
  })

  it('membawa fungsi, kegiatan, asal, nama tanpa tahun, dan ekstensi dari path file', async () => {
    const [entry] = await buildLaporanZipEntries([row()])

    expect(entry.dokumen).toEqual({
      sumber: 'DOKUMEN', id: DOC, asal: 'PENGAJUAN', fungsiId: 'f1', fungsiNama: 'Sosial',
      kegiatanId: 'k1', kegiatanNama: 'Susenas', tanggal: '2026-10-01', nama: 'Rapat Andi',
    })
    expect(entry.files.map(file => [file.nama, file.ekstensi])).toEqual([['A', 'pdf'], ['B', 'pdf'], ['C', 'pdf']])
    expect(entry.skipReason).toBeUndefined()
  })

  it('dokumen jalur KETUA_TIM memakai judul apa adanya dan asal PJ Kegiatan', async () => {
    mocks.loadDocumentAccessContextsForExport.mockResolvedValue(
      new Map([[DOC, context({ document: { jalur: 'KETUA_TIM' } })]]),
    )

    const [entry] = await buildLaporanZipEntries([row()])
    expect(entry.dokumen).toMatchObject({ asal: 'KETUA_TIM', nama: 'Rapat 2026 Andi' })
  })

  it('memuat konteks semua dokumen sekali, dan menyebut alasan dokumen tanpa file', async () => {
    mocks.loadDocumentAccessContextsForExport.mockResolvedValue(new Map([
      [DOC, context({ isLampiranCleaned: true })],
      [DOC_2, context({ isInDestroyedBerkas: true })],
    ]))
    mocks.resolveDocumentLampiranReferenceFromContext.mockReturnValue({ ok: false, status: 410, message: 'x' })

    const entries = await buildLaporanZipEntries([row(), row({ id: DOC_2 })])

    expect(mocks.loadDocumentAccessContextsForExport).toHaveBeenCalledTimes(1)
    expect(mocks.loadDocumentAccessContextsForExport).toHaveBeenCalledWith([DOC, DOC_2])
    expect(entries.map(entry => [entry.files.length, entry.skipReason])).toEqual([
      [0, 'lampiran sudah dibersihkan'],
      [0, 'berkas dimusnahkan, lampiran sudah dihapus'],
    ])
  })

  it('dokumen yang hilang di antara dua kueri tidak punya file dan tidak menggagalkan ekspor', async () => {
    mocks.loadDocumentAccessContextsForExport.mockResolvedValue(new Map())

    const [entry] = await buildLaporanZipEntries([row()])
    expect(entry.files).toEqual([])
  })
})

describe('buildManualArsipZipEntries', () => {
  const manual = (id: string, status = 'AKTIF') => ({
    id, nama: 'Nota', tanggal: '2026-10-01', fungsi_id: 'f1', fungsi_nama: 'Sosial',
    kegiatan_id: 'k1', kegiatan_nama: 'Susenas', komponen_nama: null, status_arsip: status,
  })
  const attachment = (id: string, manualId: string, overrides: Record<string, unknown> = {}) => ({
    id, manual_arsip_id: manualId, logical_path: `manual/${id}`, judul_lampiran: `Lampiran ${id}`,
    original_filename: 'Scan.JPG', content_type: 'image/jpeg', ...overrides,
  })

  it('membagi lampiran ke dokumennya dan membaca ekstensi dari nama asli', async () => {
    mocks.attachments.mockReturnValue([attachment('a1', 'm1'), attachment('a2', 'm2'), attachment('a3', 'm1')])

    const entries = await buildManualArsipZipEntries([manual('m1'), manual('m2')])

    expect(entries.map(entry => entry.files.map(file => [file.kunci, file.nama, file.ekstensi]))).toEqual([
      [['MANUAL:m1:a1', 'Lampiran a1', 'jpg'], ['MANUAL:m1:a3', 'Lampiran a3', 'jpg']],
      [['MANUAL:m2:a2', 'Lampiran a2', 'jpg']],
    ])
    expect(entries[0].dokumen).toMatchObject({ sumber: 'MANUAL_ARSIP', asal: 'KASUBAG', fungsiId: 'f1', kegiatanId: 'k1', nama: 'Nota' })
  })

  it('dokumen yang berkasnya dimusnahkan tanpa file, walau baris lampirannya masih ada', async () => {
    mocks.attachments.mockReturnValue([attachment('a1', 'm1')])

    const [entry] = await buildManualArsipZipEntries([manual('m1', 'DIMUSNAHKAN')])

    expect(entry).toMatchObject({ files: [], skipReason: 'berkas dimusnahkan, lampiran sudah dihapus' })
    expect(mocks.attachments).not.toHaveBeenCalled()
  })
})
