// Rute rincian dan email luar tautan Google Drive: same-origin, sesi, pembuat, validasi, dan pemicu runner.
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { TautanEmailError, type TautanEmailErrorKode } from '#/lib/google-drive/email-tautan'

const mocks = vi.hoisted(() => ({
  getLocalServerSession: vi.fn(),
  muatRincianTautan: vi.fn(),
  tambahEmailTautan: vi.fn(),
  cabutEmailTautan: vi.fn(),
  triggerDriveRunner: vi.fn(),
}))
vi.mock('#/lib/auth/local-server-auth', () => ({ getLocalServerSession: mocks.getLocalServerSession, hasLocalRole: () => false }))
vi.mock('#/lib/google-drive/rincian-tautan', () => ({ muatRincianTautan: mocks.muatRincianTautan }))
vi.mock('#/lib/google-drive/email-tautan', async importOriginal => ({
  ...await importOriginal<typeof import('#/lib/google-drive/email-tautan')>(),
  tambahEmailTautan: mocks.tambahEmailTautan,
  cabutEmailTautan: mocks.cabutEmailTautan,
}))
vi.mock('#/lib/google-drive/runner', () => ({ triggerDriveRunner: mocks.triggerDriveRunner }))
vi.mock('#/lib/laporan/tautan', () => ({
  isUuid: (value: string) => /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value),
}))

import { Route as CabutRoute } from '#/routes/api/laporan/tautan.$id.email.$emailId.cabut'
import { Route as TambahRoute } from '#/routes/api/laporan/tautan.$id.email.index'
import { Route as RincianRoute } from '#/routes/api/laporan/tautan.$id.index'

const USER_ID = '11111111-1111-4111-8111-111111111111'
const TAUTAN_ID = '99999999-9999-4999-8999-999999999999'
const EMAIL_ID = '88888888-8888-4888-8888-888888888888'
const ORIGIN = 'http://localhost'

type Handler = (args: { request: Request; params: Record<string, string> }) => Promise<Response>
const ambil = (route: unknown, metode: 'GET' | 'POST') =>
  (route as { options: { server: { handlers: Record<string, Handler> } } }).options.server.handlers[metode]

const rincian = ({ id = TAUTAN_ID, query = '' } = {}) =>
  ambil(RincianRoute, 'GET')({ request: new Request(`${ORIGIN}/api/laporan/tautan/${id}${query}`), params: { id } })
const tambah = ({ id = TAUTAN_ID, origin = ORIGIN, body = { email: ' Mitra@Luar.test ' } as unknown } = {}) =>
  ambil(TambahRoute, 'POST')({
    request: new Request(`${ORIGIN}/x`, { method: 'POST', headers: { Origin: origin, 'Content-Type': 'application/json' }, body: JSON.stringify(body) }),
    params: { id },
  })
const cabut = ({ id = TAUTAN_ID, emailId = EMAIL_ID, origin = ORIGIN } = {}) =>
  ambil(CabutRoute, 'POST')({
    request: new Request(`${ORIGIN}/x`, { method: 'POST', headers: { Origin: origin } }), params: { id, emailId },
  })

beforeEach(() => {
  vi.resetAllMocks()
  vi.spyOn(console, 'error').mockImplementation(() => undefined)
  mocks.getLocalServerSession.mockResolvedValue({ user: { id: USER_ID }, roles: ['PEGAWAI'] })
})

describe('penjagaan bersama', () => {
  it('tanpa sesi 401, dari situs lain 403, dan ID yang tidak sah 404 tanpa menyentuh data', async () => {
    expect((await tambah({ origin: 'https://jahat.test' })).status).toBe(403)
    expect((await cabut({ origin: 'https://jahat.test' })).status).toBe(403)
    for (const panggil of [rincian, tambah, cabut]) expect((await panggil({ id: 'bukan-uuid' })).status).toBe(404)
    expect((await cabut({ emailId: 'bukan-uuid' })).status).toBe(404)

    mocks.getLocalServerSession.mockResolvedValue(null)
    for (const panggil of [rincian, tambah, cabut]) expect((await panggil()).status).toBe(401)

    for (const fungsi of [mocks.muatRincianTautan, mocks.tambahEmailTautan, mocks.cabutEmailTautan, mocks.triggerDriveRunner]) {
      expect(fungsi).not.toHaveBeenCalled()
    }
  })
})

describe('GET /api/laporan/tautan/$id', () => {
  it('memuat halaman yang diminta atas nama pengguna, tanpa cache', async () => {
    mocks.muatRincianTautan.mockResolvedValue({ id: TAUTAN_ID })
    const response = await rincian({ query: '?halaman=3' })
    expect(response.status).toBe(200)
    expect(response.headers.get('Cache-Control')).toContain('no-store')
    expect(mocks.muatRincianTautan).toHaveBeenCalledWith({ tautanId: TAUTAN_ID, oleh: { userId: USER_ID, roles: ['PEGAWAI'] }, halaman: 3 })
    expect(mocks.triggerDriveRunner).toHaveBeenCalledOnce()
  })

  it('milik orang lain atau sudah dicabut 404; halaman aneh 400', async () => {
    mocks.muatRincianTautan.mockResolvedValue(null)
    expect((await rincian()).status).toBe(404)
    for (const query of ['?halaman=0', '?halaman=abc', '?halaman=1.5']) expect((await rincian({ query })).status).toBe(400)
  })
})

describe('email luar', () => {
  it('menambah dengan email yang dinormalkan, lalu memicu runner', async () => {
    expect((await tambah()).status).toBe(201)
    expect(mocks.tambahEmailTautan).toHaveBeenCalledWith(expect.objectContaining({ tautanId: TAUTAN_ID, oleh: { userId: USER_ID, roles: ['PEGAWAI'] }, email: 'mitra@luar.test' }))
    expect(mocks.triggerDriveRunner).toHaveBeenCalledOnce()
  })

  it('isian yang tidak sah 400', async () => {
    for (const body of [{}, { email: '' }, { email: 'bukan email' }, { email: 'a@b.test', peran: 'writer' }]) {
      expect((await tambah({ body })).status, JSON.stringify(body)).toBe(400)
    }
    expect(mocks.tambahEmailTautan).not.toHaveBeenCalled()
  })

  it.each<[TautanEmailErrorKode, number]>([
    ['TIDAK_DITEMUKAN', 404], ['AKUN_DIGANTI', 409], ['EMAIL_PEGAWAI', 409], ['EMAIL_AKUN_KANTOR', 409], ['EMAIL_SUDAH_ADA', 409], ['EMAIL_PENUH', 409],
  ])('%s menjadi %i beserta kodenya, tanpa memicu runner', async (kode, status) => {
    mocks.tambahEmailTautan.mockRejectedValue(new TautanEmailError(kode, 'mitra@luar.test'))
    const response = await tambah()
    expect(response.status).toBe(status)
    expect(await response.json()).toMatchObject({ kode })
    expect(mocks.triggerDriveRunner).not.toHaveBeenCalled()
  })

  it('mencabut satu email; galat tak terduga 500 tanpa membocorkan isinya', async () => {
    expect((await cabut()).status).toBe(200)
    expect(mocks.cabutEmailTautan).toHaveBeenCalledWith(expect.objectContaining({ tautanId: TAUTAN_ID, emailId: EMAIL_ID, oleh: { userId: USER_ID, roles: ['PEGAWAI'] } }))
    mocks.cabutEmailTautan.mockRejectedValue(new Error('SELECT rahasia FROM app.laporan_tautan_email'))
    const response = await cabut()
    expect(response.status).toBe(500)
    expect(await response.text()).not.toContain('rahasia')
    expect(mocks.triggerDriveRunner).toHaveBeenCalledOnce()
  })
})
