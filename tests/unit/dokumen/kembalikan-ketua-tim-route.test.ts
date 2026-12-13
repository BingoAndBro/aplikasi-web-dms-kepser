import { beforeEach, describe, expect, it, vi } from 'vitest'

// Pagar tiga rute pengembalian dan dua rute daftar dokumen PJ Kegiatan. Penguncian,
// status, dan daftar diuji di tests/integration/kembalikan-ketua-tim.test.ts.

const mocks = vi.hoisted(() => ({ session: vi.fn(), transaction: vi.fn(), select: vi.fn(), runner: vi.fn() }))

vi.mock('#/lib/auth/local-server-auth', () => ({
  getLocalServerSession: mocks.session,
  hasLocalRole: (session: { roles: string[] }, role: string) => session.roles.includes(role),
}))
vi.mock('#/db/client', () => ({ db: { transaction: mocks.transaction, select: mocks.select } }))
vi.mock('#/lib/google-drive/runner', () => ({ triggerDriveRunner: mocks.runner }))

import { DokumenTransitionConflictError } from '#/lib/dokumen/transition-conflict'
import { Route as KasubagKembalikan } from '#/routes/api/kasubag/dokumen.$id.kembalikan-ketua-tim'
import { Route as PpkDaftar } from '#/routes/api/ppk/dokumen-ketua-tim'
import { Route as PpkKembalikan } from '#/routes/api/ppk/dokumen/$id/kembalikan-ketua-tim'
import { Route as PpspmDaftar } from '#/routes/api/ppspm/dokumen-ketua-tim'
import { Route as PpspmKembalikan } from '#/routes/api/ppspm/dokumen/$id/kembalikan-ketua-tim'

type Handler = (args: { request: Request; params: Record<string, string> }) => Promise<Response>

function handler(route: unknown, method: 'GET' | 'POST') {
  return (route as { options: { server: { handlers: Record<string, Handler> } } }).options.server.handlers[method]
}

const USER = '11111111-1111-4111-8111-111111111111'
const DOKUMEN = '33333333-3333-4333-8333-333333333333'
const SEMUA_PERAN = ['PEGAWAI', 'PPK', 'PPSPM', 'KEPALA_SUB_BAGIAN_UMUM', 'PENANGGUNG_JAWAB_KINERJA', 'ADMIN']
const CATATAN = { catatan: 'Nominal tidak sesuai kuitansi.' }

const masuk = (...roles: string[]) => mocks.session.mockResolvedValue({ user: { id: USER }, userId: USER, roles })

function kirim(route: unknown, body: unknown = CATATAN, { id = DOKUMEN, origin = 'http://localhost' } = {}) {
  return handler(route, 'POST')({
    request: new Request('http://localhost/api/uji', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: origin },
      body: typeof body === 'string' ? body : JSON.stringify(body),
    }),
    params: { id },
  })
}

beforeEach(() => {
  vi.clearAllMocks()
  mocks.transaction.mockResolvedValue({ tautanDriveTerdampak: 0 })
})

describe.each([
  ['PPK', PpkKembalikan],
  ['PPSPM', PpspmKembalikan],
  ['KEPALA_SUB_BAGIAN_UMUM', KasubagKembalikan],
])('kembalikan dokumen PJ Kegiatan oleh %s', (peran, route) => {
  it('menolak asal lain dan tanpa sesi', async () => {
    expect((await kirim(route, CATATAN, { origin: 'http://jahat.example' })).status).toBe(403)
    expect(mocks.session).not.toHaveBeenCalled()
    mocks.session.mockResolvedValue(null)
    expect((await kirim(route)).status).toBe(401)
    expect(mocks.transaction).not.toHaveBeenCalled()
  })

  it.each(SEMUA_PERAN.filter((item) => item !== peran))('403 untuk peran %s', async (lain) => {
    masuk(lain)
    expect((await kirim(route)).status).toBe(403)
    expect(mocks.transaction).not.toHaveBeenCalled()
  })

  it.each([
    ['JSON rusak', '{'],
    ['tanpa catatan', {}],
    ['catatan 9 karakter setelah dirapikan', { catatan: '  123456789  ' }],
    ['catatan terlalu panjang', { catatan: 'a'.repeat(2001) }],
    ['menitipkan status', { ...CATATAN, status: 'DIBATALKAN' }],
  ])('400: %s', async (_nama, body) => {
    masuk(peran)
    expect((await kirim(route, body)).status).toBe(400)
    expect(mocks.transaction).not.toHaveBeenCalled()
  })

  it('404 untuk id yang bukan UUID', async () => {
    masuk(peran)
    expect((await kirim(route, CATATAN, { id: 'abc' })).status).toBe(404)
    expect(mocks.transaction).not.toHaveBeenCalled()
  })

  it('runner Drive hanya dipicu bila ada salinan yang perlu dihapus', async () => {
    masuk(peran)
    expect((await kirim(route)).status).toBe(200)
    expect(mocks.runner).not.toHaveBeenCalled()
    mocks.transaction.mockResolvedValue({ tautanDriveTerdampak: 2 })
    expect((await kirim(route)).status).toBe(200)
    expect(mocks.runner).toHaveBeenCalledOnce()
  })

  it('konflik menjadi 409 dan galat lain 500 tanpa rincian', async () => {
    const diam = vi.spyOn(console, 'error').mockImplementation(() => {})
    masuk(peran)
    mocks.transaction.mockRejectedValue(new DokumenTransitionConflictError())
    expect((await kirim(route)).status).toBe(409)
    mocks.transaction.mockRejectedValue(new Error('rincian internal'))
    const response = await kirim(route)
    expect(response.status).toBe(500)
    expect(JSON.stringify(await response.json())).not.toContain('rincian internal')
    expect(mocks.runner).not.toHaveBeenCalled()
    diam.mockRestore()
  })
})

describe.each([['PPK', PpkDaftar], ['PPSPM', PpspmDaftar]])('daftar dokumen PJ Kegiatan untuk %s', (peran, route) => {
  const ambil = (query = '') => handler(route, 'GET')({
    request: new Request(`http://localhost/api/uji${query}`),
    params: {},
  })

  it('401 tanpa sesi, 403 untuk peran lain, 400 untuk tab yang tidak dikenal', async () => {
    mocks.session.mockResolvedValue(null)
    expect((await ambil()).status).toBe(401)
    for (const lain of SEMUA_PERAN.filter((item) => item !== peran)) {
      masuk(lain)
      expect((await ambil()).status, lain).toBe(403)
    }
    masuk(peran)
    expect((await ambil('?tab=lain')).status).toBe(400)
    expect(mocks.select).not.toHaveBeenCalled()
  })
})
