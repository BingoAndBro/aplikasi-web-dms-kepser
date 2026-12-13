import type { SQL } from 'drizzle-orm'
import { PgDialect } from 'drizzle-orm/pg-core'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const PEMBUAT = '11111111-1111-4111-8111-111111111111'
const ORANG_LAIN = '22222222-2222-4222-8222-222222222222'
const DOKUMEN_ID = '33333333-3333-4333-8333-333333333333'
const ALASAN = 'Salah memilih kegiatan.'

const mocks = vi.hoisted(() => ({
  getLocalServerSession: vi.fn(),
  dbSelect: vi.fn(),
  dbTransaction: vi.fn(),
  set: vi.fn(),
  where: vi.fn(),
  insertValues: vi.fn(),
  hapusLampiran: vi.fn(),
  updatedRows: { value: [] as unknown[] },
}))

vi.mock('#/lib/auth/local-server-auth', () => ({
  getLocalServerSession: mocks.getLocalServerSession,
  hasLocalRole: (session: { roles: string[] }, role: string) => session.roles.includes(role),
}))
vi.mock('#/lib/google-drive/runner', () => ({ triggerDriveRunner: vi.fn() }))
vi.mock('#/db/client', () => ({ db: { select: mocks.dbSelect, transaction: mocks.dbTransaction } }))
vi.mock('#/lib/dokumen/hapus-lampiran-batal', async (importOriginal) => ({
  ...await importOriginal<typeof import('#/lib/dokumen/hapus-lampiran-batal')>(),
  hapusLampiranDokumenBatal: mocks.hapusLampiran,
}))

import { HapusLampiranBatalError } from '#/lib/dokumen/hapus-lampiran-batal'
import { DOC_STATUS_VALUES } from '#/lib/constants/document-status'
import { DOKUMEN_API } from '#/lib/constants/routes'
import { DOKUMEN_TRANSITION_CONFLICT_MESSAGE } from '#/lib/dokumen/transition-conflict'
import { Route } from '#/routes/api/dokumen.$id.batalkan'

type Handler = (args: { request: Request; params: Record<string, string> }) => Promise<Response>
const handler = (Route as unknown as { options: { server: { handlers: { POST: Handler } } } })
  .options.server.handlers.POST

function kirim(body: unknown = { alasan: ALASAN }, { origin = 'http://localhost', id = DOKUMEN_ID } = {}) {
  return handler({
    request: new Request(`http://localhost${DOKUMEN_API.batalkan(id)}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: origin },
      body: typeof body === 'string' ? body : JSON.stringify(body),
    }),
    params: { id },
  })
}

function login(id = PEMBUAT, roles = ['PEGAWAI']) {
  mocks.getLocalServerSession.mockResolvedValue({ userId: id, user: { id }, roles })
}

function dokumen(overrides: Record<string, unknown> = {}) {
  const row = {
    created_by: PEMBUAT,
    status: 'NEED_REVISION',
    revision_target: 'USER',
    jalur: 'PENGAJUAN',
    is_non_material: false,
    jenis_permintaan_id: 'jenis',
    kategori_permintaan_id: null,
    detail_permintaan_id: null,
    ...overrides,
  }
  mocks.dbSelect.mockImplementation(() => ({ from: () => ({ where: () => ({ limit: async () => [row] }) }) }))
}

beforeEach(() => {
  vi.clearAllMocks()
  vi.spyOn(console, 'error').mockImplementation(() => undefined)
  login()
  dokumen()
  mocks.updatedRows.value = [{ id: DOKUMEN_ID }]
  mocks.dbTransaction.mockImplementation(async (run: (tx: unknown) => Promise<unknown>) => run({
    update: () => ({
      set: (values: unknown) => {
        mocks.set(values)
        return {
          where: (condition: SQL) => {
            mocks.where(condition)
            return { returning: async () => mocks.updatedRows.value }
          },
        }
      },
    }),
    insert: () => ({ values: async (values: unknown) => { mocks.insertValues(values) } }),
  }))
})

afterEach(() => {
  vi.restoreAllMocks()
})

describe('POST /api/dokumen/$id/batalkan', () => {
  it.each(['PENGAJUAN', 'KETUA_TIM'])('membatalkan dokumen jalur %s dan mencatat alasannya', async (jalur) => {
    dokumen({ jalur })

    const response = await kirim({ alasan: `  ${ALASAN}  ` })

    expect(response.status).toBe(200)
    expect(mocks.set).toHaveBeenCalledWith(expect.objectContaining({
      status: 'DIBATALKAN',
      currentStep: null,
      revisionTarget: null,
      revisionNotes: null,
    }))
    expect(new PgDialect().sqlToQuery(mocks.where.mock.calls[0][0] as SQL).params)
      .toEqual([DOKUMEN_ID, 'NEED_REVISION', 'USER'])
    expect(mocks.insertValues).toHaveBeenCalledWith(expect.objectContaining({
      dokumenId: DOKUMEN_ID,
      userId: PEMBUAT,
      aksi: 'BATALKAN',
      catatan: ALASAN,
    }))
    expect(mocks.hapusLampiran).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({
      dokumen: { id: DOKUMEN_ID },
      actorUserId: PEMBUAT,
    }))
  })

  it('menjawab 409 tanpa log bila dokumen keburu berpindah status', async () => {
    mocks.updatedRows.value = []

    const response = await kirim()

    expect(response.status).toBe(409)
    expect(await response.json()).toEqual({ error: DOKUMEN_TRANSITION_CONFLICT_MESSAGE })
    expect(mocks.insertValues).not.toHaveBeenCalled()
    expect(mocks.hapusLampiran).not.toHaveBeenCalled()
  })

  it('menolak origin lain sebelum membaca sesi', async () => {
    expect((await kirim(undefined, { origin: 'http://jahat.example' })).status).toBe(403)
    expect(mocks.getLocalServerSession).not.toHaveBeenCalled()
  })

  it('menjawab 401 tanpa sesi', async () => {
    mocks.getLocalServerSession.mockResolvedValue(null)
    expect((await kirim()).status).toBe(401)
  })

  it.each(['PPK', 'PPSPM', 'KEPALA_SUB_BAGIAN_UMUM', 'PENANGGUNG_JAWAB_KINERJA', 'ADMIN'])(
    'menolak %s dengan 403 tanpa membaca dokumen',
    async (role) => {
      login(PEMBUAT, [role])
      expect((await kirim()).status).toBe(403)
      expect(mocks.dbSelect).not.toHaveBeenCalled()
    },
  )

  it('menolak pegawai yang bukan pembuat', async () => {
    login(ORANG_LAIN)
    expect((await kirim()).status).toBe(403)
    expect(mocks.dbTransaction).not.toHaveBeenCalled()
  })

  it.each([
    ['tanpa alasan', {}],
    ['alasan pendek', { alasan: 'singkat' }],
    ['alasan hanya spasi', { alasan: ' '.repeat(20) }],
    ['alasan terlalu panjang', { alasan: 'a'.repeat(2001) }],
    ['field asing', { alasan: ALASAN, status: 'COMPLETED' }],
    ['bukan JSON', '{'],
  ])('menolak body %s dengan 400', async (_label, body) => {
    expect((await kirim(body)).status).toBe(400)
    expect(mocks.dbSelect).not.toHaveBeenCalled()
  })

  it('menjawab 404 untuk id tidak valid atau dokumen yang tidak ada', async () => {
    expect((await kirim(undefined, { id: 'bukan-uuid' })).status).toBe(404)
    mocks.dbSelect.mockImplementation(() => ({ from: () => ({ where: () => ({ limit: async () => [] }) }) }))
    expect((await kirim()).status).toBe(404)
  })

  it.each<[string, string | null]>([
    ...DOC_STATUS_VALUES.filter((status) => status !== 'NEED_REVISION').map((status): [string, null] => [status, null]),
    ['NEED_REVISION', 'PPK'],
    ['NEED_REVISION', null],
  ])('menolak status %s target %s dengan 400', async (status, revision_target) => {
    dokumen({ status, revision_target })
    expect((await kirim()).status).toBe(400)
    expect(mocks.dbTransaction).not.toHaveBeenCalled()
  })

  it('menolak dokumen non-material', async () => {
    dokumen({ is_non_material: true })
    expect((await kirim()).status).toBe(400)
    expect(mocks.dbTransaction).not.toHaveBeenCalled()
  })

  it('memberi tahu bila file gagal dihapus dan dokumen belum dibatalkan', async () => {
    mocks.hapusLampiran.mockRejectedValueOnce(new HapusLampiranBatalError())
    const response = await kirim()
    expect(response.status).toBe(500)
    expect((await response.json()).error).toContain('belum dibatalkan')
  })

  it('menjawab 500 tanpa membocorkan galat basis data', async () => {
    mocks.dbTransaction.mockRejectedValueOnce(new Error('rahasia basis data'))
    const response = await kirim()
    expect(response.status).toBe(500)
    expect(await response.json()).toEqual({ error: 'Gagal membatalkan dokumen' })
  })
})
