import { beforeEach, describe, expect, it, vi } from 'vitest'

// Cabang jalur KETUA_TIM di POST /api/dokumen/$id/submit. Yang tertulis ke basis
// data dan file diuji di tests/integration/kirim-ulang-ketua-tim.test.ts.

const USER = '11111111-1111-4111-8111-111111111111'
const DOKUMEN = '33333333-3333-4333-8333-333333333333'

const mocks = vi.hoisted(() => ({ session: vi.fn(), transaction: vi.fn(), baris: { value: [] as unknown[] } }))

vi.mock('#/lib/auth/local-server-auth', () => ({
  getLocalServerSession: mocks.session,
  hasLocalRole: (session: { roles: string[] }, role: string) => session.roles.includes(role),
}))
vi.mock('#/db/client', () => ({
  db: {
    select: () => ({ from: () => ({ where: () => ({ limit: async () => mocks.baris.value }) }) }),
    transaction: mocks.transaction,
  },
}))
vi.mock('#/lib/storage/local-attachment-reference-cleanup', () => ({
  cleanupUnreferencedReplacedLocalAttachments: async () => undefined,
}))

import { labelPengembali } from '#/lib/dokumen/pengembalian'
import { DokumenTransitionConflictError } from '#/lib/dokumen/transition-conflict'
import { Route } from '#/routes/api/dokumen.$id.submit'

const submit = (Route as unknown as {
  options: { server: { handlers: { POST: (args: { request: Request; params: Record<string, string> }) => Promise<Response> } } }
}).options.server.handlers.POST

const ISIAN = {
  komponenId: '44444444-4444-4444-8444-444444444444',
  namaDokumen: 'Belanja Bahan Survei',
  tanggal: '2025-03-09',
  nominalRealisasi: 1_500_000,
  keterangan: 'Nominal diperbaiki sesuai kuitansi.',
  lampiranUrls: [{
    kelengkapan_id: 'user-custom-66666666-6666-4666-8666-666666666666',
    nama: 'Kuitansi',
    url: `${USER}/${DOKUMEN}/55555555-5555-4555-8555-555555555555.pdf`,
    uploaded_at: '2026-12-01T00:00:00.000Z',
  }],
}

function kirim(body?: unknown, origin = 'http://localhost') {
  return submit({
    request: new Request('http://localhost/api/uji', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: origin },
      body: body === undefined ? undefined : JSON.stringify(body),
    }),
    params: { id: DOKUMEN },
  })
}

beforeEach(() => {
  vi.clearAllMocks()
  mocks.session.mockResolvedValue({ userId: USER, user: { id: USER }, roles: ['PEGAWAI'] })
  mocks.baris.value = [{ id: DOKUMEN, created_by: USER, jalur: 'KETUA_TIM', status: 'NEED_REVISION', revision_target: 'USER' }]
  mocks.transaction.mockResolvedValue(undefined)
})

describe('kirim ulang dokumen PJ Kegiatan', () => {
  it('menerima isian lengkap', async () => {
    expect((await kirim(ISIAN)).status).toBe(200)
    expect(mocks.transaction).toHaveBeenCalledOnce()
  })

  it('menolak asal lain, tanpa sesi, peran lain, dan bukan pembuat', async () => {
    expect((await kirim(ISIAN, 'http://jahat.example')).status).toBe(403)
    mocks.session.mockResolvedValueOnce(null)
    expect((await kirim(ISIAN)).status).toBe(401)
    for (const peran of ['PPK', 'PPSPM', 'KEPALA_SUB_BAGIAN_UMUM', 'PENANGGUNG_JAWAB_KINERJA', 'ADMIN']) {
      mocks.session.mockResolvedValueOnce({ userId: USER, user: { id: USER }, roles: [peran] })
      expect((await kirim(ISIAN)).status, peran).toBe(403)
    }
    mocks.session.mockResolvedValueOnce({ userId: 'lain', user: { id: 'lain' }, roles: ['PEGAWAI'] })
    expect((await kirim(ISIAN)).status).toBe(403)
    expect(mocks.transaction).not.toHaveBeenCalled()
  })

  it.each([
    ['tanpa isian', undefined],
    ['nominal nol', { ...ISIAN, nominalRealisasi: 0 }],
    ['nominal pecahan', { ...ISIAN, nominalRealisasi: 1.5 }],
    ['keterangan pendek', { ...ISIAN, keterangan: 'singkat' }],
    ['tanpa lampiran', { ...ISIAN, lampiranUrls: [] }],
    ['tanggal masa depan', { ...ISIAN, tanggal: '2999-01-01' }],
    ['mengganti kegiatan', { ...ISIAN, kegiatanId: ISIAN.komponenId }],
    ['menitipkan status', { ...ISIAN, status: 'COMPLETED' }],
  ])('400: %s', async (_nama, body) => {
    expect((await kirim(body)).status).toBe(400)
    expect(mocks.transaction).not.toHaveBeenCalled()
  })

  it('konflik menjadi 409 dan galat lain 500 tanpa rincian', async () => {
    const diam = vi.spyOn(console, 'error').mockImplementation(() => {})
    mocks.transaction.mockRejectedValueOnce(new DokumenTransitionConflictError())
    expect((await kirim(ISIAN)).status).toBe(409)
    mocks.transaction.mockRejectedValueOnce(new Error('rincian internal'))
    const response = await kirim(ISIAN)
    expect(response.status).toBe(500)
    expect(JSON.stringify(await response.json())).not.toContain('rincian internal')
    diam.mockRestore()
  })
})

it('label pengembali menyebut nama dan perannya', () => {
  expect(labelPengembali({ nama: 'Budi', peran: 'KEPALA_SUB_BAGIAN_UMUM' })).toBe('Budi (Kepala Sub Bagian Umum)')
  expect(labelPengembali({ nama: 'Budi', peran: null })).toBe('Budi')
})
