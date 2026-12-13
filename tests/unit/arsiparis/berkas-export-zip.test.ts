import { readFileSync } from 'node:fs'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { BerkasArsipDetailDto, BerkasArsipDetailResult } from '#/lib/archive/berkas-arsip-read-model'
import type { DokumenZip } from '#/lib/susunan/susunan-zip'
import {
  buildBerkasExportZipUrl,
  canExportBerkasZip,
  exportBerkasZipDisabledReason,
} from '#/routes/kasubag/berkas/$id'

const BERKAS_ID = '55555555-5555-4555-8555-555555555555'
const DOC_A = '33333333-3333-4333-8333-333333333333'
const MANUAL_A = '77777777-7777-4777-8777-777777777777'

const mocks = vi.hoisted(() => ({
  getLocalServerSession: vi.fn(),
  getBerkasArsipDetail: vi.fn(),
  muatEntriZipBerkas: vi.fn(),
  streamDocumentZip: vi.fn(),
  dbInsert: vi.fn(),
}))

vi.mock('#/lib/auth/local-server-auth', () => ({
  getLocalServerSession: mocks.getLocalServerSession,
  hasLocalRole: (session: { roles: string[] }, role: string) => session.roles.includes(role),
}))

vi.mock('#/lib/archive/berkas-arsip-read-model', () => ({
  getBerkasArsipDetail: mocks.getBerkasArsipDetail,
}))

vi.mock('#/lib/export/berkas-zip-entries', () => ({ muatEntriZipBerkas: mocks.muatEntriZipBerkas }))

vi.mock('#/lib/export/document-zip', async (importOriginal) => {
  const actual = await importOriginal<typeof import('#/lib/export/document-zip')>()

  return {
    ...actual,
    streamDocumentZip: mocks.streamDocumentZip,
  }
})

vi.mock('#/db/client', () => ({
  db: { insert: mocks.dbInsert },
}))

import { Route as ExportZipRoute } from '#/routes/api/kasubag/berkas/$id/export-zip'

type RouteHandler = (args: { request: Request; params: Record<string, string> }) => Promise<Response>

const { GET, POST } = (ExportZipRoute as unknown as {
  options: { server: { handlers: { GET: RouteHandler; POST: RouteHandler } } }
}).options.server.handlers

const URL_ZIP = `/api/kasubag/berkas/${BERKAS_ID}/export-zip`
const SEMUA = { dokumen_ids: [DOC_A], manual_arsip_ids: [MANUAL_A] }

function post(mode: string, body: unknown = {}, { id = BERKAS_ID, origin = 'http://localhost' } = {}) {
  return POST({
    request: new Request(`http://localhost${URL_ZIP}${mode}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: origin },
      body: JSON.stringify(body),
    }),
    params: { id },
  })
}
const unduh = (url: string, id = BERKAS_ID) => GET({ request: new Request(`http://localhost${url}`), params: { id } })
const tiket = async () => (await (await post('?mode=ticket', SEMUA)).json()).download_url as string

describe('/api/kasubag/berkas/$id/export-zip', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
    vi.spyOn(console, 'info').mockImplementation(() => undefined)
    mocks.getLocalServerSession.mockResolvedValue(session())
    mocks.getBerkasArsipDetail.mockResolvedValue(detailResult())
    mocks.muatEntriZipBerkas.mockResolvedValue([entri('DOKUMEN', DOC_A), entri('MANUAL_ARSIP', MANUAL_A)])
    mocks.streamDocumentZip.mockImplementation(async () => new Response('zip-bytes'))
    mocks.dbInsert.mockImplementation(() => {
      throw new Error('export-zip must not write to the database')
    })
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('rencana: satu bagian berisi dokumen alur dan dokumen tambahan', async () => {
    const response = await post('?mode=rencana')

    expect(response.status).toBe(200)
    expect((await response.json()).bagian).toEqual([expect.objectContaining({
      ...SEMUA, jumlah_dokumen: 2, nama_berkas: 'Berkas Keuangan - TA 2026.zip',
    })])
    expect(mocks.muatEntriZipBerkas).toHaveBeenCalledWith(BERKAS_ID, undefined)
  })

  it('rencana: berkas dengan 501 dokumen dibagi, bukan ditolak', async () => {
    mocks.muatEntriZipBerkas.mockResolvedValue(Array.from({ length: 501 }, (_, i) => entri('DOKUMEN', `d${i}`)))

    const { bagian } = await (await post('?mode=rencana')).json()
    expect(bagian.map((isi: { jumlah_dokumen: number }) => isi.jumlah_dokumen)).toEqual([500, 1])
  })

  it('tiket lalu unduh: tanpa folder periode, Nomor SPM di daftar isi, sekali pakai, tanpa menulis DB', async () => {
    const url = await tiket()
    const response = await unduh(url)

    expect(response.status).toBe(200)
    expect(mocks.muatEntriZipBerkas).toHaveBeenLastCalledWith(BERKAS_ID, SEMUA)
    expect(mocks.streamDocumentZip).toHaveBeenCalledTimes(1)
    expect(mocks.streamDocumentZip.mock.calls[0][1]).toMatchObject({
      filename: 'Berkas Keuangan - TA 2026.zip',
      denganPeriode: false,
      sourceDescription: 'Berkas Keuangan TA 2026, Nomor SPM SPM-001',
    })
    expect(mocks.dbInsert).not.toHaveBeenCalled()

    expect((await unduh(url)).status).toBe(410)
    expect((await unduh(URL_ZIP)).status).toBe(410)
  })

  it('berkas tanpa Nomor SPM tetap disebut di daftar isi', async () => {
    mocks.getBerkasArsipDetail.mockResolvedValue(detailResult({ nomor_spm: ' ' }))
    await unduh(await tiket())

    expect(mocks.streamDocumentZip.mock.calls[0][1].sourceDescription).toContain('(tanpa nomor SPM)')
  })

  it('tiket untuk isi lebih dari satu bagian ditolak (413)', async () => {
    mocks.muatEntriZipBerkas.mockResolvedValue(Array.from({ length: 501 }, (_, i) => entri('DOKUMEN', `d${i}`)))

    expect((await post('?mode=ticket', SEMUA)).status).toBe(413)
  })

  it('berkas yang dimusnahkan setelah tiket dibuat tidak bisa diunduh (410)', async () => {
    const url = await tiket()
    mocks.getBerkasArsipDetail.mockResolvedValue(detailResult({ status_arsip: 'DIMUSNAHKAN' }))
    const response = await unduh(url)

    expect(response.status).toBe(410)
    expect(await response.json()).toEqual({ error: 'Data file sudah dimusnahkan' })
    expect(mocks.streamDocumentZip).not.toHaveBeenCalled()
  })

  it('tiket berkas lain ditolak (410)', async () => {
    const url = await tiket()

    expect((await unduh(url, '66666666-6666-4666-8666-666666666666')).status).toBe(410)
    expect(mocks.streamDocumentZip).not.toHaveBeenCalled()
  })

  it('menolak asal permintaan lain (403) sebelum memeriksa sesi', async () => {
    expect((await post('?mode=rencana', {}, { origin: 'http://evil.test' })).status).toBe(403)
    expect(mocks.getLocalServerSession).not.toHaveBeenCalled()
  })

  it('menolak mode tak dikenal dan isi tidak sah (400)', async () => {
    expect((await post('')).status).toBe(400)
    expect((await post('?mode=ticket', {})).status).toBe(400)
    expect((await post('?mode=ticket', { dokumen_ids: ['x'] })).status).toBe(400)
  })

  // Pemeriksaan akses sama untuk ketiga langkah.
  const langkah: Array<[string, (id?: string) => Promise<Response>]> = [
    ['rencana', id => post('?mode=rencana', {}, { id })],
    ['tiket', id => post('?mode=ticket', SEMUA, { id })],
    ['unduh', id => unduh(`${URL_ZIP}?ticket=x`, id)],
  ]

  for (const [nama, jalankan] of langkah) {
    it(`${nama}: 401 tanpa sesi, 403 selain KSBU (termasuk ADMIN), 404 bila ID tidak sah`, async () => {
      mocks.getLocalServerSession.mockResolvedValue(null)
      expect((await jalankan()).status).toBe(401)
      mocks.getLocalServerSession.mockResolvedValue(session(['ADMIN']))
      expect((await jalankan()).status).toBe(403)
      mocks.getLocalServerSession.mockResolvedValue(session())
      expect((await jalankan('not-a-uuid')).status).toBe(404)

      expect(mocks.getBerkasArsipDetail).not.toHaveBeenCalled()
    })

    it(`${nama}: 404 bila berkas tidak ada, 409 bila masih terbuka, 410 bila dimusnahkan`, async () => {
      mocks.getBerkasArsipDetail.mockResolvedValue({ status: 'not_found' } satisfies BerkasArsipDetailResult)
      expect((await jalankan()).status).toBe(404)
      mocks.getBerkasArsipDetail.mockResolvedValue(detailResult({ status_berkas: 'OPEN' }))
      expect((await jalankan()).status).toBe(409)
      mocks.getBerkasArsipDetail.mockResolvedValue(detailResult({ status_arsip: 'DIMUSNAHKAN' }))
      expect((await jalankan()).status).toBe(410)

      expect(mocks.muatEntriZipBerkas).not.toHaveBeenCalled()
      expect(mocks.streamDocumentZip).not.toHaveBeenCalled()
    })
  }
})

describe('Ekspor ZIP button + dialog (/kasubag/berkas/$id)', () => {
  it('canExportBerkasZip is true only for CLOSED non-DIMUSNAHKAN berkas', () => {
    expect(canExportBerkasZip({ status_berkas: 'CLOSED', status_arsip: 'AKTIF' })).toBe(true)
    expect(canExportBerkasZip({ status_berkas: 'CLOSED', status_arsip: 'USUL_MUSNAH' })).toBe(true)
    expect(canExportBerkasZip({ status_berkas: 'CLOSED', status_arsip: null })).toBe(true)
    expect(canExportBerkasZip({ status_berkas: 'OPEN', status_arsip: null })).toBe(false)
    expect(canExportBerkasZip({ status_berkas: 'CLOSED', status_arsip: 'DIMUSNAHKAN' })).toBe(false)
  })

  it('exportBerkasZipDisabledReason mirrors the server guard messages', () => {
    expect(exportBerkasZipDisabledReason({ status_berkas: 'OPEN', status_arsip: null }))
      .toBe('Berkas belum ditutup, tidak bisa diekspor')
    expect(exportBerkasZipDisabledReason({ status_berkas: 'CLOSED', status_arsip: 'DIMUSNAHKAN' }))
      .toBe('Data file sudah dimusnahkan')
    expect(exportBerkasZipDisabledReason({ status_berkas: 'CLOSED', status_arsip: 'AKTIF' })).toBeNull()
  })

  it('builds the export-zip URL without leaking any storage/path details', () => {
    const url = buildBerkasExportZipUrl(BERKAS_ID)

    expect(url).toBe(`/api/kasubag/berkas/${BERKAS_ID}/export-zip`)
    expect(url).not.toContain('logical')
    expect(url).not.toContain('storage')
  })

  it('tombol nonaktif disertai alasannya, dan dialognya memakai dialog ekspor bersama', () => {
    const source = readFileSync('src/routes/kasubag/berkas/$id.tsx', 'utf8')

    expect(source).toContain('disabled={!canExportZip}')
    expect(source).toContain('title={exportZipDisabledReason ?? undefined}')
    expect(source).toContain('setExportZipDialogOpen(true)')
    expect(source).toContain('<ExportZipDialog')
    expect(source).toContain('endpoint={buildBerkasExportZipUrl(detail.berkas_id)}')
    expect(source).toContain('title="Ekspor ZIP Berkas"')
  })
})

function session(roles: string[] = ['KEPALA_SUB_BAGIAN_UMUM']) {
  return {
    user: { id: 'actor-id', username: 'actor', displayName: 'Actor' },
    userId: 'actor-id',
    roles,
    activeRole: roles[0],
    sessionId: 'unit-test-session',
  }
}

function entri(sumber: 'DOKUMEN' | 'MANUAL_ARSIP', id: string): DokumenZip {
  return {
    dokumen: {
      sumber, id, asal: sumber === 'DOKUMEN' ? 'PENGAJUAN' : 'KASUBAG', fungsiId: 'f1', fungsiNama: 'Umum',
      kegiatanId: 'k1', kegiatanNama: 'Pembayaran', tanggal: '2026-05-29', nama: 'Dokumen',
    },
    files: [],
  }
}

function detailResult(overrides: Partial<BerkasArsipDetailDto> = {}): BerkasArsipDetailResult {
  return {
    status: 'found',
    detail: {
      berkas_id: BERKAS_ID,
      klasifikasi_id: 'klasifikasi-id',
      tahun_anggaran: 2026,
      klasifikasi_kode_snapshot: 'KA.01',
      klasifikasi_nama_snapshot: 'Keuangan',
      status_berkas: 'CLOSED',
      status_arsip: 'AKTIF',
      nomor_spm: 'SPM-001',
      retensi_aktif: null,
      retensi_inaktif: null,
      masa_aktif_berakhir: null,
      masa_inaktif_berakhir: null,
      closed_at: '2026-05-29T00:00:00.000Z',
      closed_by: 'closer-id',
      umur_berkas: null,
      jatuh_tempo: false,
      tanggal_jatuh_tempo: null,
      item_count: 0,
      workflow_item_count: 0,
      manual_item_count: 0,
      total_nominal_realisasi: null,
      created_at: '2026-05-01T00:00:00.000Z',
      updated_at: '2026-05-01T00:00:00.000Z',
      items: [],
      activity_events: [],
      warnings: [],
      ...overrides,
    },
  }
}
