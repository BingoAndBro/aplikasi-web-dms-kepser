import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const OWNER_ID = '11111111-1111-4111-8111-111111111111'
const OTHER_PEGAWAI_ID = '22222222-2222-4222-8222-222222222222'
const KETUA_TIM_ID = '33333333-3333-4333-8333-333333333333'
const DOKUMEN_ID = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc'
const KEGIATAN_ID = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'
const OTHER_KEGIATAN_ID = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd'

const mocks = vi.hoisted(() => ({
  getLocalServerSession: vi.fn(),
  dbSelect: vi.fn(),
}))

vi.mock('#/lib/auth/local-server-auth', () => ({
  getLocalServerSession: mocks.getLocalServerSession,
  hasLocalRole: (session: { roles: string[] }, role: string) => session.roles.includes(role),
}))

vi.mock('#/db/client', () => ({
  db: { select: mocks.dbSelect },
}))

import { Route as DokumenIdRoute } from '#/routes/api/dokumen.$id'
import { Route as DokumenLogRoute } from '#/routes/api/dokumen.$id.log'

type RouteGetHandler = (args: { request: Request; params: Record<string, string> }) => Promise<Response>

const getHandler = (DokumenIdRoute as unknown as {
  options: { server: { handlers: { GET: RouteGetHandler } } }
}).options.server.handlers.GET

const getLogHandler = (DokumenLogRoute as unknown as {
  options: { server: { handlers: { GET: RouteGetHandler } } }
}).options.server.handlers.GET

function makeGetRequest(): Request {
  return new Request(`http://localhost/api/dokumen/${DOKUMEN_ID}`, { method: 'GET' })
}

function baseDokumenRow(overrides: Partial<Record<string, unknown>> = {}) {
  return {
    id: DOKUMEN_ID,
    judul: 'Laporan Bulanan Januari',
    fungsi_id: null,
    kegiatan_jenis_id: KEGIATAN_ID,
    is_ketua_tim: false,
    status: 'TERSIMPAN',
    current_step: null,
    revision_target: null,
    jalur: 'PENGAJUAN',
    revision_notes: null,
    lampiran_urls: [],
    tahun: 2026,
    tanggal: '2026-01-15',
    created_by: OWNER_ID,
    nominal_realisasi: null,
    is_non_material: true,
    keterangan_detail: null,
    created_at: new Date(),
    updated_at: new Date(),
    jenis_permintaan_id: null,
    kategori_permintaan_id: null,
    detail_permintaan_id: null,
    komponen_id: null,
    nama_dokumen: 'Laporan Bulanan Januari',
    lampiran_dibersihkan_at: new Date('2026-02-01'),
    lampiran_dibersihkan_alasan: 'PEMBERSIHAN_NON_MATERIAL',
    fungsi_nama: undefined,
    kegiatan_nama: 'Kegiatan A',
    komponen_nama: undefined,
    jenis_permintaan_nama: undefined,
    kategori_permintaan_nama: undefined,
    detail_permintaan_nama: undefined,
    ...overrides,
  }
}

/** Chainable query double: every method returns itself except the terminal one. */
function chainable(terminalMethod: string, result: unknown) {
  const node: Record<string, unknown> = {}
  const passthrough = ['from', 'leftJoin', 'innerJoin', 'where', 'orderBy']
  for (const method of passthrough) {
    if (method === terminalMethod) continue
    node[method] = vi.fn(() => node)
  }
  node[terminalMethod] = vi.fn(async () => result)
  return node
}

function queueSelectResults(results: Array<{ terminalMethod: string; result: unknown }>) {
  const queue = [...results]
  mocks.dbSelect.mockImplementation(() => {
    const next = queue.shift()
    if (!next) throw new Error('unexpected extra db.select() call')
    return chainable(next.terminalMethod, next.result)
  })
}

describe('GET /api/dokumen/$id -- PJ Kegiatan read access to non-material documents', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('allows the document owner (existing behavior, no assignment lookup needed)', async () => {
    mocks.getLocalServerSession.mockResolvedValue({ user: { id: OWNER_ID }, roles: ['PEGAWAI'] })
    queueSelectResults([
      { terminalMethod: 'limit', result: [baseDokumenRow()] }, // dokumen lookup only
    ])

    const response = await getHandler({ request: makeGetRequest(), params: { id: DOKUMEN_ID } })

    expect(response.status).toBe(200)
    expect(mocks.dbSelect).toHaveBeenCalledTimes(1) // no ketua-tim fallback query for the owner
  })

  it('rejects a PEGAWAI who neither owns the document nor leads its kegiatan', async () => {
    mocks.getLocalServerSession.mockResolvedValue({ user: { id: OTHER_PEGAWAI_ID }, roles: ['PEGAWAI'] })
    queueSelectResults([
      { terminalMethod: 'limit', result: [baseDokumenRow()] }, // dokumen lookup
      { terminalMethod: 'limit', result: [] }, // ketua-tim assignment lookup: none
    ])

    const response = await getHandler({ request: makeGetRequest(), params: { id: DOKUMEN_ID } })

    expect(response.status).toBe(403)
  })

  it('allows a PJ Kegiatan of the document\'s own kegiatan to read it, even when cleaned', async () => {
    mocks.getLocalServerSession.mockResolvedValue({ user: { id: KETUA_TIM_ID }, roles: ['PEGAWAI'] })
    queueSelectResults([
      { terminalMethod: 'limit', result: [baseDokumenRow()] }, // dokumen lookup (already cleaned)
      { terminalMethod: 'limit', result: [{ id: 'assignment-1' }] }, // ketua-tim assignment lookup: found
    ])

    const response = await getHandler({ request: makeGetRequest(), params: { id: DOKUMEN_ID } })
    const body = await response.json()

    expect(response.status).toBe(200)
    expect(body.dokumen.id).toBe(DOKUMEN_ID)
    expect(body.dokumen.lampiran_dibersihkan_at).toBeTruthy()
  })

  it('allows a PJ Kegiatan who ALSO holds another role (PPK) -- role branches must grant, not deny', async () => {
    // Regression: the role branches used to `return` a verdict, so a PJ Kegiatan
    // who also held PPK got denied on a TERSIMPAN document (not in PPK's list)
    // and never reached the ketua-tim check below them.
    mocks.getLocalServerSession.mockResolvedValue({ user: { id: KETUA_TIM_ID }, roles: ['PEGAWAI', 'PPK'] })
    queueSelectResults([
      { terminalMethod: 'limit', result: [baseDokumenRow()] }, // TERSIMPAN, not readable by PPK
      { terminalMethod: 'limit', result: [{ id: 'assignment-1' }] }, // but they lead this kegiatan
    ])

    const response = await getHandler({ request: makeGetRequest(), params: { id: DOKUMEN_ID } })

    expect(response.status).toBe(200)
  })

  it('still lets PPK read a document in PPK-visible status without a ketua-tim assignment', async () => {
    mocks.getLocalServerSession.mockResolvedValue({ user: { id: OTHER_PEGAWAI_ID }, roles: ['PPK'] })
    queueSelectResults([
      { terminalMethod: 'limit', result: [baseDokumenRow({ status: 'COMPLETED' })] },
      // no assignment lookup expected -- the PPK branch grants first
    ])

    const response = await getHandler({ request: makeGetRequest(), params: { id: DOKUMEN_ID } })

    expect(response.status).toBe(200)
    expect(mocks.dbSelect).toHaveBeenCalledTimes(1)
  })

  it('rejects a PJ Kegiatan who leads a different kegiatan than the document\'s', async () => {
    mocks.getLocalServerSession.mockResolvedValue({ user: { id: KETUA_TIM_ID }, roles: ['PEGAWAI'] })
    queueSelectResults([
      { terminalMethod: 'limit', result: [baseDokumenRow({ kegiatan_jenis_id: OTHER_KEGIATAN_ID })] },
      { terminalMethod: 'limit', result: [] }, // no assignment for OTHER_KEGIATAN_ID
    ])

    const response = await getHandler({ request: makeGetRequest(), params: { id: DOKUMEN_ID } })

    expect(response.status).toBe(403)
  })

  it('lets a PJ Kegiatan read an in-progress document (Monitoring Dokumen Tim)', async () => {
    mocks.getLocalServerSession.mockResolvedValue({ user: { id: KETUA_TIM_ID }, roles: ['PEGAWAI'] })
    queueSelectResults([
      { terminalMethod: 'limit', result: [baseDokumenRow({ status: 'IN_PPK_VALIDATION', is_non_material: false })] },
      { terminalMethod: 'limit', result: [{ id: 'assignment-1' }] },
    ])

    const response = await getHandler({ request: makeGetRequest(), params: { id: DOKUMEN_ID } })

    expect(response.status).toBe(200)
  })

  it('rejects a PJ Kegiatan on a DRAFT document -- not submitted yet, still private to the owner', async () => {
    mocks.getLocalServerSession.mockResolvedValue({ user: { id: KETUA_TIM_ID }, roles: ['PEGAWAI'] })
    queueSelectResults([
      { terminalMethod: 'limit', result: [baseDokumenRow({ status: 'DRAFT' })] },
      // no assignment lookup expected -- DRAFT is refused before it
    ])

    const response = await getHandler({ request: makeGetRequest(), params: { id: DOKUMEN_ID } })

    expect(response.status).toBe(403)
    expect(mocks.dbSelect).toHaveBeenCalledTimes(1)
  })
})

describe('GET /api/dokumen/$id -- PJ Kinerja read access (Laporan Kinerja detail)', () => {
  const PJ_KINERJA_ID = '44444444-4444-4444-8444-444444444444'

  beforeEach(() => {
    vi.clearAllMocks()
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  it.each([
    [{ status: 'COMPLETED', is_non_material: false, lampiran_dibersihkan_at: null }],
    [{ status: 'TERSIMPAN', is_non_material: true, lampiran_dibersihkan_at: null }],
  ])('lets PJ Kinerja read a final document without a ketua-tim lookup (%o)', async (overrides) => {
    mocks.getLocalServerSession.mockResolvedValue({ user: { id: PJ_KINERJA_ID }, roles: ['PENANGGUNG_JAWAB_KINERJA'] })
    queueSelectResults([
      { terminalMethod: 'limit', result: [baseDokumenRow(overrides)] },
    ])

    const response = await getHandler({ request: makeGetRequest(), params: { id: DOKUMEN_ID } })

    expect(response.status).toBe(200)
    expect(mocks.dbSelect).toHaveBeenCalledTimes(1)
  })

  it.each(['DRAFT', 'IN_PPK_VALIDATION', 'NEED_REVISION'])('rejects PJ Kinerja on a non-final %s document', async (status) => {
    mocks.getLocalServerSession.mockResolvedValue({ user: { id: PJ_KINERJA_ID }, roles: ['PENANGGUNG_JAWAB_KINERJA'] })
    queueSelectResults([
      { terminalMethod: 'limit', result: [baseDokumenRow({ status, is_non_material: false })] },
      { terminalMethod: 'limit', result: [] }, // ketua-tim fallback (not reached for DRAFT)
    ])

    const response = await getHandler({ request: makeGetRequest(), params: { id: DOKUMEN_ID } })

    expect(response.status).toBe(403)
  })

  it('flags berkas_dimusnahkan from the berkas that holds the document (D-29), never from lampiran cleanup', async () => {
    mocks.getLocalServerSession.mockResolvedValue({ user: { id: OWNER_ID }, roles: ['PEGAWAI'] })
    queueSelectResults([
      { terminalMethod: 'limit', result: [baseDokumenRow({ status: 'COMPLETED', berkas_status_arsip: 'DIMUSNAHKAN' })] },
    ])
    const destroyed = await (await getHandler({ request: makeGetRequest(), params: { id: DOKUMEN_ID } })).json()
    expect(destroyed.dokumen.berkas_dimusnahkan).toBe(true)

    queueSelectResults([
      {
        terminalMethod: 'limit',
        result: [baseDokumenRow({
          berkas_status_arsip: null,
          lampiran_dibersihkan_at: new Date('2026-09-01T00:00:00.000Z'),
          lampiran_dibersihkan_alasan: 'PEMBERSIHAN_NON_MATERIAL',
        })],
      },
    ])
    const cleanedOnly = await (await getHandler({ request: makeGetRequest(), params: { id: DOKUMEN_ID } })).json()
    expect(cleanedOnly.dokumen.berkas_dimusnahkan).toBe(false)

    queueSelectResults([
      { terminalMethod: 'limit', result: [baseDokumenRow({ status: 'COMPLETED', berkas_status_arsip: 'INAKTIF' })] },
    ])
    const inaktif = await (await getHandler({ request: makeGetRequest(), params: { id: DOKUMEN_ID } })).json()
    expect(inaktif.dokumen.berkas_dimusnahkan).toBe(false)
  })
})

describe('hak baca detail dan log: dokumen dibatalkan dan jalur PJ Kegiatan', () => {
  const ORANG_LAIN = OTHER_PEGAWAI_ID

  beforeEach(() => {
    vi.clearAllMocks()
  })

  async function statusDetailDanLog(
    userId: string,
    roles: string[],
    dokumen: Partial<Record<string, unknown>>,
    { memimpinKegiatan = false } = {},
  ) {
    mocks.getLocalServerSession.mockResolvedValue({ user: { id: userId }, roles })
    const row = baseDokumenRow({ is_non_material: false, lampiran_dibersihkan_at: null, ...dokumen })
    const hasil: number[] = []
    for (const handler of [getHandler, getLogHandler]) {
      let panggilan = 0
      mocks.dbSelect.mockImplementation(() => {
        panggilan += 1
        if (panggilan === 1) return chainable('limit', [row])
        // Panggilan kedua: penugasan PJ Kegiatan (limit) atau daftar log (orderBy).
        const node = chainable('limit', memimpinKegiatan ? [{ id: 'assignment-1' }] : [])
        node.orderBy = vi.fn(async () => [])
        return node
      })
      const response = await handler({ request: makeGetRequest(), params: { id: DOKUMEN_ID } })
      hasil.push(response.status)
    }
    return hasil
  }

  it.each(['PENGAJUAN', 'KETUA_TIM'])('DIBATALKAN jalur %s hanya bisa dibuka pembuatnya', async (jalur) => {
    const dokumen = { status: 'DIBATALKAN', jalur }
    expect(await statusDetailDanLog(OWNER_ID, ['PEGAWAI'], dokumen)).toEqual([200, 200])

    for (const role of ['PPK', 'PPSPM', 'KEPALA_SUB_BAGIAN_UMUM', 'PENANGGUNG_JAWAB_KINERJA', 'ADMIN']) {
      expect(await statusDetailDanLog(ORANG_LAIN, [role], dokumen), role).toEqual([403, 403])
    }
    expect(await statusDetailDanLog(KETUA_TIM_ID, ['PEGAWAI'], dokumen, { memimpinKegiatan: true })).toEqual([403, 403])
  })

  it.each([
    ['PPK', 'KETUA_TIM', 200],
    ['PPSPM', 'KETUA_TIM', 200],
    ['PPSPM', 'PENGAJUAN', 403],
    ['KEPALA_SUB_BAGIAN_UMUM', 'KETUA_TIM', 403],
    ['PENANGGUNG_JAWAB_KINERJA', 'KETUA_TIM', 403],
    ['ADMIN', 'KETUA_TIM', 403],
  ])('NEED_REVISION bertarget USER: %s pada jalur %s -> %i', async (role, jalur, status) => {
    const dokumen = { status: 'NEED_REVISION', revision_target: 'USER', jalur }
    expect(await statusDetailDanLog(ORANG_LAIN, [role], dokumen)).toEqual([status, status])
  })

  it('PJ Kegiatan kegiatan tetap bisa membaca dokumen jalur KETUA_TIM yang dikembalikan', async () => {
    const dokumen = { status: 'NEED_REVISION', revision_target: 'USER', jalur: 'KETUA_TIM' }
    expect(await statusDetailDanLog(KETUA_TIM_ID, ['PEGAWAI'], dokumen, { memimpinKegiatan: true })).toEqual([200, 200])
  })
})
