import { readFileSync } from 'node:fs'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { DocumentZipTooManyEntriesError } from '#/lib/export/document-zip'
import type { LaporanZipEntry } from '#/lib/export/laporan-zip-entries'
import { extractContentDispositionFilename } from '#/lib/file-helpers'

const USER_ID = '11111111-1111-4111-8111-111111111111'
const OTHER_USER_ID = '22222222-2222-4222-8222-222222222222'
const DOC_A = '33333333-3333-4333-8333-333333333333'
const DOC_B = '44444444-4444-4444-8444-444444444444'
const KEGIATAN_ID = '55555555-5555-4555-8555-555555555555'

const mocks = vi.hoisted(() => ({
  getLocalServerSession: vi.fn(),
  dbSelect: vi.fn(),
  buildLaporanZipEntries: vi.fn(),
  streamDocumentZip: vi.fn(),
}))

vi.mock('#/lib/auth/local-server-auth', () => ({
  getLocalServerSession: mocks.getLocalServerSession,
}))

vi.mock('#/db/client', () => ({
  db: { select: mocks.dbSelect },
}))

vi.mock('#/lib/export/laporan-zip-entries', async (importOriginal) => {
  const actual = await importOriginal<typeof import('#/lib/export/laporan-zip-entries')>()

  return {
    ...actual,
    buildLaporanZipEntries: mocks.buildLaporanZipEntries,
  }
})

vi.mock('#/lib/export/document-zip', async (importOriginal) => {
  const actual = await importOriginal<typeof import('#/lib/export/document-zip')>()

  return {
    ...actual,
    streamDocumentZip: mocks.streamDocumentZip,
  }
})

import { Route as SayaExportZipRoute } from '#/routes/api/laporan/saya.export-zip'
import { Route as KegiatanExportZipRoute } from '#/routes/api/laporan/kegiatan.export-zip'

type RoutePostHandler = (args: { request: Request }) => Promise<Response>

const sayaHandler = (SayaExportZipRoute as unknown as {
  options: { server: { handlers: { POST: RoutePostHandler } } }
}).options.server.handlers.POST

const kegiatanHandler = (KegiatanExportZipRoute as unknown as {
  options: { server: { handlers: { POST: RoutePostHandler } } }
}).options.server.handlers.POST

function postRequest(url: string, body: unknown): Request {
  return new Request(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Origin: 'http://localhost' },
    body: JSON.stringify(body),
  })
}

function chainable(rows: unknown[]) {
  const builder: Record<string, unknown> = {}
  const self = () => builder
  builder.from = self
  builder.leftJoin = self
  builder.innerJoin = self
  builder.where = self
  builder.orderBy = self
  builder.then = (resolve: (value: unknown[]) => void) => resolve(rows)
  return builder
}

function documentRow(overrides: Record<string, unknown> = {}) {
  return {
    id: DOC_A,
    judul: 'Dokumen Satu',
    fungsi_id: 'fungsi-id',
    kegiatan_jenis_id: KEGIATAN_ID,
    is_ketua_tim: false,
    status: 'COMPLETED',
    current_step: null,
    revision_target: null,
    revision_notes: null,
    lampiran_urls: [{ kelengkapan_id: 'k1', nama: 'Lampiran Satu', url: `${USER_ID}/${DOC_A}/1.pdf`, uploaded_at: '2026-05-29T00:00:00.000Z' }],
    tahun: 2026,
    tanggal: '2026-05-29',
    created_by: USER_ID,
    nominal_realisasi: '1000000.00',
    is_non_material: false,
    keterangan_detail: null,
    // Drizzle returns timestamp columns as Date objects.
    created_at: new Date('2026-05-29T00:00:00.000Z'),
    updated_at: new Date('2026-05-29T00:00:00.000Z'),
    jenis_permintaan_id: null,
    kategori_permintaan_id: null,
    detail_permintaan_id: null,
    kegiatan_nama: 'Kegiatan Pembayaran',
    jenis_permintaan_nama: null,
    kategori_permintaan_nama: null,
    detail_permintaan_nama: null,
    ...overrides,
  }
}

describe('POST /api/laporan/saya.export-zip', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
    vi.spyOn(console, 'info').mockImplementation(() => undefined)
    mocks.getLocalServerSession.mockResolvedValue(session())
    mocks.buildLaporanZipEntries.mockResolvedValue([] as LaporanZipEntry[])
    mocks.streamDocumentZip.mockImplementation(async () => new Response('zip', {
      status: 200,
      headers: { 'Content-Type': 'application/zip' },
    }))
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('returns a ZIP for dokumen_ids owned by the requester with COMPLETED/TERSIMPAN status', async () => {
    mocks.dbSelect.mockReturnValueOnce(chainable([documentRow()]))

    const response = await sayaHandler({
      request: postRequest('http://localhost/api/laporan/saya.export-zip', { dokumen_ids: [DOC_A] }),
    })

    expect(response.status).toBe(200)
    expect(response.headers.get('Content-Type')).toBe('application/zip')
    expect(mocks.buildLaporanZipEntries).toHaveBeenCalledTimes(1)
    const [[rows]] = mocks.buildLaporanZipEntries.mock.calls
    expect(rows).toHaveLength(1)
    expect(rows[0].id).toBe(DOC_A)
  })

  it('includes a sourceDescription indicating this is the Laporan Saya filter result', async () => {
    mocks.dbSelect.mockReturnValueOnce(chainable([documentRow()]))

    await sayaHandler({
      request: postRequest('http://localhost/api/laporan/saya.export-zip', { dokumen_ids: [DOC_A] }),
    })

    const [, options] = mocks.streamDocumentZip.mock.calls[0]
    expect(options.sourceDescription).toContain('Laporan Saya')
  })

  it('scopes the query to the requester (created_by) and the final statuses, silently excluding ids that resolve to nothing', async () => {
    // Simulate the query having filtered out an id belonging to another user —
    // only the caller's own document is returned by the (mocked) DB layer.
    mocks.dbSelect.mockReturnValueOnce(chainable([documentRow({ id: DOC_A })]))

    const response = await sayaHandler({
      request: postRequest('http://localhost/api/laporan/saya.export-zip', { dokumen_ids: [DOC_A, DOC_B] }),
    })

    expect(response.status).toBe(200)
    const [[rows]] = mocks.buildLaporanZipEntries.mock.calls
    expect(rows.map((r: { id: string }) => r.id)).toEqual([DOC_A])
    expect(JSON.stringify(rows)).not.toContain(OTHER_USER_ID)
  })

  it('does not duplicate a folder for a duplicate id in dokumen_ids (DB IN-clause collapses it to one row)', async () => {
    mocks.dbSelect.mockReturnValueOnce(chainable([documentRow()]))

    await sayaHandler({
      request: postRequest('http://localhost/api/laporan/saya.export-zip', { dokumen_ids: [DOC_A, DOC_A] }),
    })

    const [[rows]] = mocks.buildLaporanZipEntries.mock.calls
    expect(rows).toHaveLength(1)
  })

  it('returns 401 without a session, without querying the database', async () => {
    mocks.getLocalServerSession.mockResolvedValue(null)

    const response = await sayaHandler({
      request: postRequest('http://localhost/api/laporan/saya.export-zip', { dokumen_ids: [DOC_A] }),
    })

    expect(response.status).toBe(401)
    expect(mocks.dbSelect).not.toHaveBeenCalled()
  })

  it('rejects a request with a bad Origin before authorization/DB work', async () => {
    const response = await sayaHandler({
      request: postRequest('http://evil.test/api/laporan/saya.export-zip', { dokumen_ids: [DOC_A] }),
    })

    expect(response.status).toBe(403)
    expect(mocks.getLocalServerSession).not.toHaveBeenCalled()
    expect(mocks.dbSelect).not.toHaveBeenCalled()
  })

  it('returns 400 for an empty dokumen_ids array, before querying the database', async () => {
    const response = await sayaHandler({
      request: postRequest('http://localhost/api/laporan/saya.export-zip', { dokumen_ids: [] }),
    })

    expect(response.status).toBe(400)
    expect(mocks.dbSelect).not.toHaveBeenCalled()
  })

  it('returns 413 with a specific count message for 501 ids, before any DB query is run', async () => {
    const ids = Array.from({ length: 501 }, (_, i) => `33333333-3333-4333-8333-${String(i).padStart(12, '0')}`)

    const response = await sayaHandler({
      request: postRequest('http://localhost/api/laporan/saya.export-zip', { dokumen_ids: ids }),
    })

    expect(response.status).toBe(413)
    const body = await response.json()
    expect(body.error).toContain('501')
    expect(mocks.dbSelect).not.toHaveBeenCalled()
  })

  it('maps a DocumentZipTooManyEntriesError from streamDocumentZip to 413', async () => {
    mocks.dbSelect.mockReturnValueOnce(chainable([documentRow()]))
    mocks.streamDocumentZip.mockRejectedValue(new DocumentZipTooManyEntriesError(600, 500))

    const response = await sayaHandler({
      request: postRequest('http://localhost/api/laporan/saya.export-zip', { dokumen_ids: [DOC_A] }),
    })

    expect(response.status).toBe(413)
  })
})

describe('POST /api/laporan/kegiatan.export-zip', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
    vi.spyOn(console, 'info').mockImplementation(() => undefined)
    mocks.getLocalServerSession.mockResolvedValue(session())
    mocks.buildLaporanZipEntries.mockResolvedValue([] as LaporanZipEntry[])
    mocks.streamDocumentZip.mockImplementation(async () => new Response('zip', {
      status: 200,
      headers: { 'Content-Type': 'application/zip' },
    }))
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('includes documents from other team members within a led kegiatan', async () => {
    mocks.dbSelect
      .mockReturnValueOnce(chainable([{ kegiatan_id: KEGIATAN_ID }]))
      .mockReturnValueOnce(chainable([documentRow({ id: DOC_A, created_by: OTHER_USER_ID })]))

    const response = await kegiatanHandler({
      request: postRequest('http://localhost/api/laporan/kegiatan.export-zip', { dokumen_ids: [DOC_A] }),
    })

    expect(response.status).toBe(200)
    const [[rows]] = mocks.buildLaporanZipEntries.mock.calls
    expect(rows).toHaveLength(1)
    expect(rows[0].created_by).toBe(OTHER_USER_ID)
  })

  it('labels a scope=monitoring export as containing non-final documents', async () => {
    mocks.dbSelect
      .mockReturnValueOnce(chainable([{ kegiatan_id: KEGIATAN_ID }]))
      .mockReturnValueOnce(chainable([documentRow({ status: 'IN_PPK_VALIDATION' })]))

    const response = await kegiatanHandler({
      request: postRequest('http://localhost/api/laporan/kegiatan.export-zip', { dokumen_ids: [DOC_A], scope: 'monitoring' }),
    })

    expect(response.status).toBe(200)
    const [[, options]] = mocks.streamDocumentZip.mock.calls
    expect(options.sourceDescription).toContain('MASIH DIPROSES')
    expect(options.filename).toContain('Monitoring Dokumen Tim')
  })

  it('keeps the Laporan Kegiatan labels when scope is omitted', async () => {
    mocks.dbSelect
      .mockReturnValueOnce(chainable([{ kegiatan_id: KEGIATAN_ID }]))
      .mockReturnValueOnce(chainable([documentRow()]))

    await kegiatanHandler({
      request: postRequest('http://localhost/api/laporan/kegiatan.export-zip', { dokumen_ids: [DOC_A] }),
    })

    const [[, options]] = mocks.streamDocumentZip.mock.calls
    expect(options.sourceDescription).toBe('Laporan Kegiatan (filter aktif klien)')
    expect(options.filename).toContain('Laporan Kegiatan')
  })

  it('rejects an unknown scope value', async () => {
    const response = await kegiatanHandler({
      request: postRequest('http://localhost/api/laporan/kegiatan.export-zip', { dokumen_ids: [DOC_A], scope: 'semua' }),
    })

    expect(response.status).toBe(400)
  })

  it('silently excludes documents from a kegiatan the requester does not lead', async () => {
    mocks.dbSelect
      .mockReturnValueOnce(chainable([{ kegiatan_id: KEGIATAN_ID }]))
      // Simulate the DB filter having already excluded DOC_B (different kegiatan).
      .mockReturnValueOnce(chainable([documentRow({ id: DOC_A })]))

    const response = await kegiatanHandler({
      request: postRequest('http://localhost/api/laporan/kegiatan.export-zip', { dokumen_ids: [DOC_A, DOC_B] }),
    })

    expect(response.status).toBe(200)
    const [[rows]] = mocks.buildLaporanZipEntries.mock.calls
    expect(rows.map((r: { id: string }) => r.id)).toEqual([DOC_A])
  })

  it('returns an empty ZIP (not 403/404) when the requester is not a PJ Kegiatan for any kegiatan', async () => {
    mocks.dbSelect.mockReturnValueOnce(chainable([]))

    const response = await kegiatanHandler({
      request: postRequest('http://localhost/api/laporan/kegiatan.export-zip', { dokumen_ids: [DOC_A] }),
    })

    expect(response.status).toBe(200)
    expect(mocks.streamDocumentZip).toHaveBeenCalledWith([], expect.anything())
  })

  it('returns 413 for 501 ids before querying ketuaTimAssignments or documents', async () => {
    const ids = Array.from({ length: 501 }, (_, i) => `33333333-3333-4333-8333-${String(i).padStart(12, '0')}`)

    const response = await kegiatanHandler({
      request: postRequest('http://localhost/api/laporan/kegiatan.export-zip', { dokumen_ids: ids }),
    })

    expect(response.status).toBe(413)
    expect(mocks.dbSelect).not.toHaveBeenCalled()
  })

  it('returns 401 without a session', async () => {
    mocks.getLocalServerSession.mockResolvedValue(null)

    const response = await kegiatanHandler({
      request: postRequest('http://localhost/api/laporan/kegiatan.export-zip', { dokumen_ids: [DOC_A] }),
    })

    expect(response.status).toBe(401)
  })

  it('rejects a bad Origin before authorization', async () => {
    const response = await kegiatanHandler({
      request: postRequest('http://evil.test/api/laporan/kegiatan.export-zip', { dokumen_ids: [DOC_A] }),
    })

    expect(response.status).toBe(403)
    expect(mocks.getLocalServerSession).not.toHaveBeenCalled()
  })
})

describe('?mode=rencana (saya dan kegiatan)', () => {
  const ids = Array.from({ length: 501 }, (_, i) => `33333333-3333-4333-8333-${String(i).padStart(12, '0')}`)
  const entri = (id: string): LaporanZipEntry => ({
    dokumen: {
      sumber: 'DOKUMEN', id, asal: 'PENGAJUAN', fungsiId: 'f1', fungsiNama: 'Sosial',
      kegiatanId: KEGIATAN_ID, kegiatanNama: 'Susenas', tanggal: '2026-05-29', nama: 'Dokumen',
    },
    folderPath: 'x',
    files: [],
  })

  beforeEach(() => {
    vi.clearAllMocks()
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
    vi.spyOn(console, 'info').mockImplementation(() => undefined)
    mocks.getLocalServerSession.mockResolvedValue(session())
    mocks.buildLaporanZipEntries.mockImplementation(async (rows: Array<{ id: string }>) => rows.map(row => entri(row.id)))
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('501 dokumen dibagi menjadi beberapa bagian, bukan ditolak', async () => {
    mocks.dbSelect.mockReturnValueOnce(chainable(ids.map(id => documentRow({ id }))))

    const response = await sayaHandler({
      request: postRequest('http://localhost/api/laporan/saya/export-zip?mode=rencana', { dokumen_ids: ids }),
    })

    expect(response.status).toBe(200)
    const { bagian } = await response.json()
    expect(bagian.map((isi: { jumlah_dokumen: number; nama_berkas: string }) => [isi.jumlah_dokumen, isi.nama_berkas])).toEqual([
      [500, 'Laporan Saya 2026 TW 2.zip'],
      [1, 'Laporan Saya 2026 TW 2 (2).zip'],
    ])
    expect(mocks.streamDocumentZip).not.toHaveBeenCalled()
  })

  it('rencana hanya memuat dokumen yang lolos penyaringan server', async () => {
    mocks.dbSelect
      .mockReturnValueOnce(chainable([{ kegiatan_id: KEGIATAN_ID }]))
      .mockReturnValueOnce(chainable([documentRow({ id: DOC_A })]))

    const response = await kegiatanHandler({
      request: postRequest('http://localhost/api/laporan/kegiatan/export-zip?mode=rencana', { dokumen_ids: [DOC_A, DOC_B] }),
    })

    const { bagian } = await response.json()
    expect(bagian).toHaveLength(1)
    expect(bagian[0].dokumen_ids).toEqual([DOC_A])
  })

  it('tiket untuk 501 dokumen tetap ditolak (413), jadi pembagian tidak bisa dilewati', async () => {
    const response = await sayaHandler({
      request: postRequest('http://localhost/api/laporan/saya/export-zip?mode=ticket', { dokumen_ids: ids }),
    })

    expect(response.status).toBe(413)
    expect(mocks.dbSelect).not.toHaveBeenCalled()
  })

  it('rencana memeriksa sesi (401), asal permintaan (403), dan batas 2.000 ID (400)', async () => {
    const url = 'http://localhost/api/laporan/saya/export-zip?mode=rencana'
    const banyak = Array.from({ length: 2001 }, (_, i) => `33333333-3333-4333-8333-${String(i).padStart(12, '0')}`)

    expect((await sayaHandler({ request: postRequest(url, { dokumen_ids: banyak }) })).status).toBe(400)
    expect((await sayaHandler({
      request: postRequest('http://evil.test/api/laporan/saya/export-zip?mode=rencana', { dokumen_ids: [DOC_A] }),
    })).status).toBe(403)

    mocks.getLocalServerSession.mockResolvedValue(null)
    expect((await sayaHandler({ request: postRequest(url, { dokumen_ids: [DOC_A] }) })).status).toBe(401)
    expect(mocks.dbSelect).not.toHaveBeenCalled()
  })
})

describe('extractContentDispositionFilename', () => {
  it('extracts a quoted filename from a Content-Disposition header', () => {
    expect(extractContentDispositionFilename('attachment; filename="Laporan_Saya_budi_2026-05-29.zip"', 'fallback.zip'))
      .toBe('Laporan_Saya_budi_2026-05-29.zip')
  })

  it('falls back when the header is missing or unparseable', () => {
    expect(extractContentDispositionFilename(null, 'fallback.zip')).toBe('fallback.zip')
    expect(extractContentDispositionFilename('attachment', 'fallback.zip')).toBe('fallback.zip')
  })
})

describe('Ekspor Semua File (ZIP) buttons + dialog (/pegawai/laporan/saya, /pegawai/laporan/kegiatan)', () => {
  // D-31: ekspor diunduh secara bawaan browser lewat tiket, bukan fetch + blob
  // (lihat src/lib/export/download-ticket.ts). Pembagiannya dihitung server.
  it('/pegawai/laporan/saya mengekspor dokumen hasil filter', () => {
    const source = readFileSync('src/routes/pegawai/laporan/saya.tsx', 'utf8')

    expect(source).toContain('Ekspor Semua File (ZIP)')
    expect(source).toContain('endpoint="/api/laporan/saya/export-zip"')
    expect(source).toContain('body={{ dokumen_ids: filtered.map((dok) => dok.id) }}')
    expect(source).toContain('disabled={exportCount === 0}')
    expect(source).toContain('exportCount={filtered.length}')
    expect(source).not.toContain('> 500')
  })

  it('/pegawai/laporan/kegiatan mengekspor dokumen kegiatan yang sedang dibuka, termasuk dokumen tambahan (D-29)', () => {
    const source = readFileSync('src/routes/pegawai/laporan/kegiatan.tsx', 'utf8')

    expect(source).toContain('Ekspor Semua File (ZIP)')
    expect(source).toContain('endpoint="/api/laporan/kegiatan/export-zip"')
    expect(source).toContain("const exportDocumentIds = selectedDocuments.filter(dok => dok.sumber !== 'MANUAL').map(dok => dok.id)")
    expect(source).toContain("const exportManualArsipIds = selectedDocuments.filter(dok => dok.sumber === 'MANUAL').map(dok => dok.id)")
    expect(source).toContain('exportBody={{ dokumen_ids: exportDocumentIds, manual_arsip_ids: exportManualArsipIds }}')
    expect(source).toContain('exportCount={selectedDocuments.length}')
    expect(source).not.toContain('> 500')
  })

  it('/pegawai/monitoring-dokumen-tim mengirim scope monitoring', () => {
    const source = readFileSync('src/routes/pegawai/monitoring-dokumen-tim.tsx', 'utf8')

    expect(source).toContain("body={{ dokumen_ids: visibleDocuments.map(dok => dok.id), scope: 'monitoring' }}")
    expect(source).not.toContain('> 500')
  })
})

function session() {
  return {
    user: { id: USER_ID, username: 'pegawai.satu', displayName: 'Pegawai Satu' },
    userId: USER_ID,
    roles: ['PEGAWAI'],
    activeRole: 'PEGAWAI',
    sessionId: 'unit-test-session',
  }
}
