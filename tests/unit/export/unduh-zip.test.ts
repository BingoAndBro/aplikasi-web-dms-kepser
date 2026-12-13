import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({ hitungUkuranDokumen: vi.fn(), streamDocumentZip: vi.fn() }))

vi.mock('#/lib/export/document-zip', async (importOriginal) => ({
  ...await importOriginal<typeof import('#/lib/export/document-zip')>(),
  hitungUkuranDokumen: mocks.hitungUkuranDokumen,
  streamDocumentZip: mocks.streamDocumentZip,
}))

import type { RencanaZipResponse } from '#/lib/export/bagian-zip'
import { DocumentZipTooLargeError } from '#/lib/export/document-zip'
import {
  ambilTiketZip,
  responsGalatZip,
  responsRencanaZip,
  responsTiketZip,
  responsUnduhZip,
  type SumberZip,
} from '#/lib/export/unduh-zip'
import { buildBagianZipBody, muatRencanaZip } from '#/lib/file-helpers'
import type { DokumenArsip } from '#/lib/susunan/susunan-zip'

const GB = 1024 ** 3

function sumber(dokumen: Array<Partial<DokumenArsip>>, overrides: Partial<SumberZip> = {}): SumberZip {
  return {
    daftar: dokumen.map((isi, i) => ({
      dokumen: {
        sumber: 'DOKUMEN', id: `d${i}`, asal: 'PENGAJUAN', fungsiId: 'f1', fungsiNama: 'Sosial',
        kegiatanId: 'k1', kegiatanNama: 'Susenas', tanggal: '2026-02-01', nama: `Dokumen ${i}`, ...isi,
      },
      files: [],
    })),
    awalan: 'Laporan Saya',
    requesterLabel: 'Budi',
    requesterRole: 'PEGAWAI',
    sourceDescription: 'Laporan Saya',
    ...overrides,
  }
}

const request = (url: string) => new Request(`http://localhost${url}`)

beforeEach(() => {
  vi.clearAllMocks()
  vi.spyOn(console, 'error').mockImplementation(() => undefined)
  mocks.hitungUkuranDokumen.mockImplementation(async (daftar: unknown[]) => daftar.map(() => 10))
  mocks.streamDocumentZip.mockImplementation(async () => new Response('zip'))
})

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

async function rencana(isi: SumberZip): Promise<RencanaZipResponse['bagian']> {
  const response = await responsRencanaZip(isi)
  expect(response.headers.get('Cache-Control')).toBe('no-store')
  return (await response.json() as RencanaZipResponse).bagian
}

describe('responsRencanaZip', () => {
  it('satu bagian bila muat, dengan nama berkas dari periode dokumennya', async () => {
    expect(await rencana(sumber([{}, { sumber: 'MANUAL_ARSIP', id: 'm1' }]))).toEqual([{
      label: 'Semua dokumen', jumlah_dokumen: 2, ukuran_bytes: 20, dokumen_ids: ['d0'], manual_arsip_ids: ['m1'],
      nomor: null, nama_berkas: 'Laporan Saya 2026 TW 1.zip',
    }])
  })

  it('bagian yang bernama sama diberi nomor, bagian lain tidak', async () => {
    mocks.hitungUkuranDokumen.mockResolvedValue([1.5 * GB, 1.5 * GB, 1 * GB])
    const bagian = await rencana(sumber([{}, { fungsiId: 'f2', fungsiNama: 'Umum' }, { tanggal: '2026-05-01' }]))

    expect(bagian.map(isi => [isi.label, isi.nomor, isi.nama_berkas])).toEqual([
      ['2026 Triwulan 1 · Sosial', null, 'Laporan Saya 2026 TW 1.zip'],
      ['2026 Triwulan 1 · Umum', 2, 'Laporan Saya 2026 TW 1 (2).zip'],
      ['2026 Triwulan 2', null, 'Laporan Saya 2026 TW 2.zip'],
    ])
  })

  it('daftar kosong berarti tidak ada bagian', async () => {
    expect(await rencana(sumber([]))).toEqual([])
  })

  it('membagi 2.000 dokumen tanpa ada yang hilang atau dobel', async () => {
    const bagian = await rencana(sumber(Array.from({ length: 2000 }, () => ({}))))

    expect(bagian.map(isi => isi.jumlah_dokumen)).toEqual([500, 500, 500, 500])
    expect(new Set(bagian.flatMap(isi => isi.dokumen_ids)).size).toBe(2000)
    expect(new Set(bagian.map(isi => isi.nama_berkas)).size).toBe(4)
    expect(new Set(bagian.map(isi => isi.label)).size).toBe(4)
  })
})

describe('responsTiketZip', () => {
  const tiket = (isi: SumberZip) => responsTiketZip({
    request: request('/api/x?mode=ticket'), sumber: isi, pemilik: 'u1', kind: 'laporan-saya', payload: { dokumen_ids: ['d0'] },
  })

  it('tiket sekali pakai, hanya untuk pemilik dan jenis yang sama', async () => {
    const { download_url } = await (await tiket(sumber([{}]))).json()
    expect(download_url).toMatch(/^\/api\/x\?ticket=[\w-]{40,}$/)

    const unduh = request(download_url)
    expect(ambilTiketZip(unduh, { pemilik: 'u1', kind: 'laporan-saya' })).toEqual({ dokumen_ids: ['d0'] })
    expect(ambilTiketZip(unduh, { pemilik: 'u1', kind: 'laporan-saya' })).toBeNull()

    const { download_url: lain } = await (await tiket(sumber([{}]))).json()
    expect(ambilTiketZip(request(lain), { pemilik: 'u2', kind: 'laporan-saya' })).toBeNull()
    expect(ambilTiketZip(request('/api/x'), { pemilik: 'u1', kind: 'laporan-saya' })).toBeNull()
  })

  it('tidak memberi tiket untuk isi lebih dari 2 GB (413)', async () => {
    mocks.hitungUkuranDokumen.mockResolvedValue([1.5 * GB, 1.5 * GB])

    const galat = await tiket(sumber([{}, {}])).catch((error: unknown) => error)
    expect(galat).toBeInstanceOf(DocumentZipTooLargeError)
    expect(responsGalatZip(galat, 'x').status).toBe(413)
  })
})

describe('responsUnduhZip dan responsGalatZip', () => {
  it('memakai nomor bagian di nama berkas dan meneruskan opsi folder periode', async () => {
    await responsUnduhZip(sumber([{}], { awalan: 'Berkas LS', akhiran: ' - TA 2026', denganPeriode: false }), 2)

    expect(mocks.streamDocumentZip).toHaveBeenCalledWith(expect.any(Array), expect.objectContaining({
      filename: 'Berkas LS - TA 2026 (2).zip', denganPeriode: false,
    }))
  })

  it('galat lain menjadi 500 tanpa membocorkan pesannya', async () => {
    const response = responsGalatZip(new Error('D:\\storage\\rahasia.pdf'), 'x')

    expect(response.status).toBe(500)
    expect(await response.text()).not.toContain('rahasia')
    expect(JSON.stringify(vi.mocked(console.error).mock.calls)).not.toContain('rahasia')
  })
})

describe('klien: buildBagianZipBody dan muatRencanaZip', () => {
  const bagian = {
    label: 'x', jumlah_dokumen: 1, ukuran_bytes: 1, nama_berkas: 'x.zip',
    dokumen_ids: ['d1'], manual_arsip_ids: [] as string[], nomor: null as number | null,
  }

  it('mengganti daftar ID dengan isi bagian dan mempertahankan isian lain', () => {
    expect(buildBagianZipBody({ dokumen_ids: ['d1', 'd2'], scope: 'monitoring' }, bagian))
      .toEqual({ dokumen_ids: ['d1'], scope: 'monitoring' })
  })

  it('dokumen tambahan dari bagian lain tidak ikut terbawa', () => {
    const body = { dokumen_ids: ['d1'], manual_arsip_ids: ['m1'] }

    expect(buildBagianZipBody(body, bagian)).toEqual({ dokumen_ids: ['d1'] })
    expect(buildBagianZipBody(body, { ...bagian, manual_arsip_ids: ['m1'], nomor: 2 }))
      .toEqual({ dokumen_ids: ['d1'], manual_arsip_ids: ['m1'], nomor: 2 })
    expect(buildBagianZipBody(undefined, bagian)).toEqual({ dokumen_ids: ['d1'] })
  })

  it('meneruskan pesan galat server', async () => {
    const fetchMock = vi.fn(async () => Response.json({ error: 'Tautan sudah dicabut.' }, { status: 410 }))
    vi.stubGlobal('fetch', fetchMock)

    await expect(muatRencanaZip('/api/x', {})).rejects.toThrow('Tautan sudah dicabut.')
    expect(fetchMock).toHaveBeenCalledWith('/api/x?mode=rencana', expect.objectContaining({ method: 'POST' }))
  })
})
