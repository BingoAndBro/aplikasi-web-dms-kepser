// Halaman ADMIN "Tautan Dibagikan": hanya ADMIN, tanpa token/link/daftar dokumen, dan penanda umur.
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { labelTautan, umurHari } from '#/lib/laporan/tautan-shared'

const mocks = vi.hoisted(() => ({
  getLocalServerSession: vi.fn(),
  listTautanAktif: vi.fn(),
  revokeTautanByAdmin: vi.fn(),
  triggerDriveRunner: vi.fn(),
}))
vi.mock('#/lib/auth/local-server-auth', () => ({
  getLocalServerSession: mocks.getLocalServerSession,
  hasLocalRole: (session: { roles: string[] }, role: string) => session.roles.includes(role),
}))
vi.mock('#/lib/laporan/tautan-repository', () => ({
  listTautanAktif: mocks.listTautanAktif,
  revokeTautanByAdmin: mocks.revokeTautanByAdmin,
}))
vi.mock('#/lib/google-drive/runner', () => ({ triggerDriveRunner: mocks.triggerDriveRunner }))

import { Route as CabutRoute } from '#/routes/api/admin/tautan.$id.cabut'
import { Route as DaftarRoute } from '#/routes/api/admin/tautan.index'

const ADMIN_ID = '11111111-1111-4111-8111-111111111111'
const TAUTAN_ID = '99999999-9999-4999-8999-999999999999'
const ORIGIN = 'http://localhost'
const sebagai = (...roles: string[]) => mocks.getLocalServerSession.mockResolvedValue({ user: { id: ADMIN_ID }, roles })

type Handler = (args: { request: Request; params: Record<string, string> }) => Promise<Response>
const ambil = (route: unknown, metode: 'GET' | 'POST') =>
  (route as { options: { server: { handlers: Record<string, Handler> } } }).options.server.handlers[metode]
const daftar = () => ambil(DaftarRoute, 'GET')({ request: new Request(`${ORIGIN}/api/admin/tautan`), params: {} })
const cabut = ({ id = TAUTAN_ID, origin = ORIGIN } = {}) => ambil(CabutRoute, 'POST')({
  request: new Request(`${ORIGIN}/x`, { method: 'POST', headers: { Origin: origin } }), params: { id },
})

beforeEach(() => {
  vi.resetAllMocks()
  vi.spyOn(console, 'error').mockImplementation(() => undefined)
  vi.spyOn(console, 'info').mockImplementation(() => undefined)
  sebagai('ADMIN')
})

describe('penanda', () => {
  it('Lewat 1 tahun baru muncul setelah 365 hari penuh terlewati', () => {
    const dibuat = new Date('2026-01-01T00:00:00Z')
    const hari = (n: number, ms = 0) => new Date(dibuat.getTime() + n * 86_400_000 + ms)
    expect(labelTautan({ umur: umurHari(dibuat, hari(365)), pembuatAktif: true })).toEqual([])
    expect(labelTautan({ umur: umurHari(dibuat, hari(366, -1)), pembuatAktif: true })).toEqual([])
    expect(labelTautan({ umur: umurHari(dibuat, hari(366)), pembuatAktif: true })).toEqual(['LEWAT_1_TAHUN'])
    expect(labelTautan({ umur: 400, pembuatAktif: false })).toEqual(['LEWAT_1_TAHUN', 'AKUN_NONAKTIF'])
  })
})

describe('hak akses', () => {
  it('tanpa sesi 401; selain ADMIN 403', async () => {
    mocks.getLocalServerSession.mockResolvedValue(null)
    for (const panggil of [daftar, cabut]) expect((await panggil()).status).toBe(401)
    for (const peran of ['PEGAWAI', 'PPK', 'PPSPM', 'KEPALA_SUB_BAGIAN_UMUM', 'PENANGGUNG_JAWAB_KINERJA']) {
      sebagai(peran)
      for (const panggil of [daftar, cabut]) expect((await panggil()).status, peran).toBe(403)
    }
    sebagai('ADMIN')
    expect((await cabut({ origin: 'https://jahat.test' })).status).toBe(403)
    expect(mocks.listTautanAktif).not.toHaveBeenCalled()
    expect(mocks.revokeTautanByAdmin).not.toHaveBeenCalled()
  })
})

describe('GET /api/admin/tautan', () => {
  it('memuat jumlah per jenis dan penanda, dan hanya field yang disebut', async () => {
    const baris = { judul: 'Laporan TW 1', pembuat: 'Budi', jumlahDokumen: 3, emailLuar: ['mitra@luar.test'], pembuatAktif: true }
    mocks.listTautanAktif.mockResolvedValue([
      { ...baris, id: TAUTAN_ID, akses: 'DRIVE', createdAt: new Date(), token: 'TOKEN-RAHASIA', driveFolderUrl: 'https://drive.google.com/rahasia', dokumenIds: ['x'] },
      { ...baris, id: 'b', akses: 'LOGIN', createdAt: new Date('2020-01-01'), emailLuar: [], pembuatAktif: false },
    ])
    const response = await daftar()
    const teks = await response.text()
    expect(response.headers.get('Cache-Control')).toBe('no-store')
    const isi = JSON.parse(teks)
    expect(isi.jumlah_per_jenis).toEqual({ LOGIN: 1, PUBLIK: 0, DRIVE: 1 })
    expect(isi.tautan[0]).toEqual({
      id: TAUTAN_ID, judul: 'Laporan TW 1', pembuat: 'Budi', akses: 'DRIVE', jumlah_dokumen: 3,
      email_luar: ['mitra@luar.test'], created_at: expect.any(String), umur_hari: 0, label: [],
    })
    expect(isi.tautan[1].label).toEqual(['LEWAT_1_TAHUN', 'AKUN_NONAKTIF'])
    expect(teks).not.toMatch(/RAHASIA|rahasia|dokumenIds/)
  })
})

describe('POST /api/admin/tautan/$id/cabut', () => {
  it('mencabut lalu memicu runner', async () => {
    mocks.revokeTautanByAdmin.mockResolvedValue('revoked')
    expect((await cabut()).status).toBe(200)
    expect(mocks.revokeTautanByAdmin).toHaveBeenCalledWith(TAUTAN_ID, ADMIN_ID)
    expect(mocks.triggerDriveRunner).toHaveBeenCalledOnce()
  })

  it('tidak ada 404, sudah dicabut 409, galat 500 tanpa rincian', async () => {
    expect((await cabut({ id: 'bukan-uuid' })).status).toBe(404)
    mocks.revokeTautanByAdmin.mockResolvedValueOnce('not_found')
    expect((await cabut()).status).toBe(404)
    mocks.revokeTautanByAdmin.mockResolvedValueOnce('already_revoked')
    expect((await cabut()).status).toBe(409)
    mocks.revokeTautanByAdmin.mockRejectedValueOnce(new Error('SQL rahasia'))
    const response = await cabut()
    expect(response.status).toBe(500)
    expect(await response.text()).not.toContain('rahasia')
    expect(mocks.triggerDriveRunner).not.toHaveBeenCalled()
  })
})
