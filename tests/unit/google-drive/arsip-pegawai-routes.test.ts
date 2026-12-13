import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  getLocalServerSession: vi.fn(),
  muatArsipPegawai: vi.fn(),
  simpanEmailPegawai: vi.fn(),
  jawabBisaDibuka: vi.fn(),
  triggerDriveRunner: vi.fn(),
}))

vi.mock('#/lib/auth/local-server-auth', () => ({
  getLocalServerSession: mocks.getLocalServerSession,
  hasLocalRole: (session: { roles: string[] }, role: string) => session.roles.includes(role),
}))
vi.mock('#/lib/google-drive/email-akses', async (importOriginal) => ({
  ...await importOriginal<typeof import('#/lib/google-drive/email-akses')>(),
  muatArsipPegawai: mocks.muatArsipPegawai,
  simpanEmailPegawai: mocks.simpanEmailPegawai,
  jawabBisaDibuka: mocks.jawabBisaDibuka,
}))
vi.mock('#/lib/google-drive/runner', () => ({ triggerDriveRunner: mocks.triggerDriveRunner }))

import { EmailAksesError } from '#/lib/google-drive/email-akses'
import { Route as BisaDibuka } from '#/routes/api/google-drive/arsip/bisa-dibuka'
import { Route as Email } from '#/routes/api/google-drive/arsip/email'
import { Route as Arsip } from '#/routes/api/google-drive/arsip/index'

type Handler = (args: { request: Request }) => Promise<Response>
const handler = (route: unknown, method: string) =>
  (route as { options: { server: { handlers: Record<string, Handler> } } }).options.server.handlers[method]

const RUTE = [['GET', Arsip], ['PUT', Email], ['POST', BisaDibuka]] as const
const kirim = (route: unknown, method: string, body?: unknown, origin = 'http://localhost') =>
  handler(route, method)({
    request: new Request('http://localhost/api/google-drive/arsip', {
      method, headers: { origin, 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body),
    }),
  })
const masukSebagai = (...roles: string[]) => mocks.getLocalServerSession.mockResolvedValue({ userId: 'u1', roles })
const fungsi = [mocks.muatArsipPegawai, mocks.simpanEmailPegawai, mocks.jawabBisaDibuka]

beforeEach(() => {
  vi.clearAllMocks()
  vi.spyOn(console, 'error').mockImplementation(() => undefined)
  masukSebagai('PEGAWAI')
})

describe.each(RUTE)('hak akses %s', (method, route) => {
  it('tanpa sesi 401, ADMIN 403, tanpa menyentuh data', async () => {
    const body = method === 'PUT' ? { email: 'budi@contoh.test' } : undefined
    mocks.getLocalServerSession.mockResolvedValue(null)
    expect((await kirim(route, method, body)).status).toBe(401)
    masukSebagai('ADMIN')
    expect((await kirim(route, method, body)).status).toBe(403)
    for (const fn of fungsi) expect(fn).not.toHaveBeenCalled()
  })

  it.skipIf(method === 'GET')('beda origin 403 sebelum sesi dibaca', async () => {
    expect((await kirim(route, method, {}, 'http://jahat.test')).status).toBe(403)
    expect(mocks.getLocalServerSession).not.toHaveBeenCalled()
  })
})

describe('GET arsip', () => {
  it('hanya data milik sesi, tidak disimpan cache; Kasubag ditandai', async () => {
    mocks.muatArsipPegawai.mockResolvedValue({ keadaan: 'BELUM_DIISI' })
    const response = await kirim(Arsip, 'GET')
    expect(await response.json()).toEqual({ keadaan: 'BELUM_DIISI' })
    expect(response.headers.get('cache-control')).toBe('no-store')
    expect(mocks.muatArsipPegawai).toHaveBeenLastCalledWith({ userId: 'u1', kasubag: false })
    masukSebagai('PEGAWAI', 'KEPALA_SUB_BAGIAN_UMUM')
    await kirim(Arsip, 'GET')
    expect(mocks.muatArsipPegawai).toHaveBeenLastCalledWith({ userId: 'u1', kasubag: true })
  })
})

describe('PUT email', () => {
  it('dinormalkan, disimpan untuk pengguna sesi, lalu runner dibangunkan', async () => {
    expect((await kirim(Email, 'PUT', { email: '  Budi@Contoh.TEST ' })).status).toBe(200)
    expect(mocks.simpanEmailPegawai).toHaveBeenCalledWith(expect.objectContaining({ userId: 'u1', email: 'budi@contoh.test', bolehKosong: false }))
    expect(mocks.triggerDriveRunner).toHaveBeenCalledTimes(1)
  })

  it.each([
    ['format salah', { email: 'bukan email' }],
    ['dua alamat', { email: 'a@contoh.test,b@contoh.test' }],
    ['bukan teks', { email: 5 }],
    ['menyebut pengguna lain', { email: 'budi@contoh.test', user_id: 'u2' }],
    ['tanpa email', {}],
  ])('400: %s', async (_nama, body) => {
    expect((await kirim(Email, 'PUT', body)).status).toBe(400)
    expect(mocks.simpanEmailPegawai).not.toHaveBeenCalled()
  })

  it.each([['EMAIL_MILIK_PEGAWAI_LAIN', 409], ['EMAIL_AKUN_KANTOR', 400], ['EMAIL_WAJIB', 400]] as const)('%s -> %i', async (kode, status) => {
    mocks.simpanEmailPegawai.mockRejectedValue(new EmailAksesError(kode))
    const response = await kirim(Email, 'PUT', { email: 'budi@contoh.test' })
    expect(response.status).toBe(status)
    expect(await response.json()).toMatchObject({ kode })
    expect(mocks.triggerDriveRunner).not.toHaveBeenCalled()
  })

  it('galat tak terduga 500; email tidak tercetak di log', async () => {
    mocks.simpanEmailPegawai.mockRejectedValue(new Error('gagal untuk budi@contoh.test'))
    expect((await kirim(Email, 'PUT', { email: 'budi@contoh.test' })).status).toBe(500)
    expect(JSON.stringify(vi.mocked(console.error).mock.calls)).not.toContain('budi')
  })
})

describe('POST bisa-dibuka', () => {
  it('200 bila tersimpan, 409 bila belum punya akses', async () => {
    mocks.jawabBisaDibuka.mockResolvedValueOnce(true).mockResolvedValueOnce(false)
    expect((await kirim(BisaDibuka, 'POST')).status).toBe(200)
    expect((await kirim(BisaDibuka, 'POST')).status).toBe(409)
  })
})
