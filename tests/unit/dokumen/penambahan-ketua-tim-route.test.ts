import { beforeEach, describe, expect, it, vi } from 'vitest'

// Urutan pagar rute dan validasi isian. Perilaku basis data dan file diuji di
// tests/integration/penambahan-dokumen-ketua-tim.test.ts.

const mocks = vi.hoisted(() => ({ session: vi.fn(), tambah: vi.fn() }))

vi.mock('#/lib/auth/local-server-auth', () => ({
  getLocalServerSession: mocks.session,
  hasLocalRole: (session: { roles: string[] }, role: string) => session.roles.includes(role),
}))
vi.mock('#/lib/dokumen/penambahan-ketua-tim', () => ({
  tambahDokumenKetuaTim: mocks.tambah,
  PenambahanDokumenError: class extends Error {
    constructor(message: string, readonly status: number) {
      super(message)
    }
  },
}))

import { NAV_CONFIG } from '#/config/navigation'
import { ROUTES } from '#/lib/constants/routes'
import { PenambahanDokumenError } from '#/lib/dokumen/penambahan-ketua-tim'
import { hariIniLokal } from '#/lib/schemas/penambahan-dokumen'
import { Route } from '#/routes/api/pegawai/penambahan-dokumen'

const post = (Route as unknown as {
  options: { server: { handlers: { POST: (args: { request: Request }) => Promise<Response> } } }
}).options.server.handlers.POST

const USER = '11111111-1111-4111-8111-111111111111'
const uuid = (angka: number) => `${String(angka).padStart(8, '0')}-2222-4222-8222-222222222222`
const lampiran = (angka: number) => ({
  kelengkapan_id: `user-custom-${uuid(angka)}`,
  nama: `Lampiran ${angka}`,
  url: `${USER}/${uuid(angka)}_1778064971564_bukti.pdf`,
  uploaded_at: '2026-12-01T00:00:00.000Z',
})
const isian = (ubah: Record<string, unknown> = {}) => ({
  fungsiId: uuid(1),
  kegiatanId: uuid(2),
  komponenId: uuid(3),
  namaDokumen: 'Belanja Bahan Survei',
  tanggal: '2026-01-15',
  nominalRealisasi: 1_500_000,
  keterangan: 'Dibayar langsung di lapangan.',
  lampiranUrls: [lampiran(1)],
  ...ubah,
})

function kirim(body: unknown, origin = 'http://localhost') {
  return post({
    request: new Request('http://localhost/api/pegawai/penambahan-dokumen', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: origin },
      body: typeof body === 'string' ? body : JSON.stringify(body),
    }),
  })
}

beforeEach(() => {
  vi.clearAllMocks()
  mocks.session.mockResolvedValue({ user: { id: USER }, userId: USER, roles: ['PEGAWAI'] })
  mocks.tambah.mockResolvedValue({ id: uuid(9), judul: 'Belanja Bahan Survei', status: 'COMPLETED' })
})

describe('POST /api/pegawai/penambahan-dokumen', () => {
  it('menolak asal lain sebelum memeriksa sesi', async () => {
    expect((await kirim(isian(), 'http://jahat.example')).status).toBe(403)
    expect(mocks.session).not.toHaveBeenCalled()
  })

  it('401 tanpa sesi', async () => {
    mocks.session.mockResolvedValue(null)
    expect((await kirim(isian())).status).toBe(401)
    expect(mocks.tambah).not.toHaveBeenCalled()
  })

  it.each([
    'PPK', 'PPSPM', 'KEPALA_SUB_BAGIAN_UMUM', 'PENANGGUNG_JAWAB_KINERJA', 'ADMIN',
  ])('403 untuk peran %s', async (role) => {
    mocks.session.mockResolvedValue({ user: { id: USER }, userId: USER, roles: [role] })
    expect((await kirim(isian())).status).toBe(403)
    expect(mocks.tambah).not.toHaveBeenCalled()
  })

  it('meneruskan isian yang sudah dirapikan dengan id dari sesi', async () => {
    const response = await kirim(isian({ namaDokumen: '  Belanja Bahan Survei  ' }))
    expect(response.status).toBe(201)
    expect(await response.json()).toMatchObject({ success: true, dokumen: { status: 'COMPLETED' } })
    expect(mocks.tambah).toHaveBeenCalledWith(USER, expect.objectContaining({ namaDokumen: 'Belanja Bahan Survei' }))
  })

  it('menerima tanggal hari ini dan tepat lima lampiran', async () => {
    const lima = [1, 2, 3, 4, 5].map(lampiran)
    expect((await kirim(isian({ tanggal: hariIniLokal(), lampiranUrls: lima }))).status).toBe(201)
  })

  it.each([
    ['JSON rusak', '{'],
    ['fungsi bukan UUID', isian({ fungsiId: 'x' })],
    ['komponen kosong', isian({ komponenId: '' })],
    ['nama kosong', isian({ namaDokumen: '   ' })],
    ['nama 256 karakter', isian({ namaDokumen: 'a'.repeat(256) })],
    ['tanggal tidak ada di kalender', isian({ tanggal: '2026-02-30' })],
    ['tanggal lusa', isian({ tanggal: hariIniLokal(new Date(Date.now() + 2 * 86_400_000)) })],
    ['nominal nol', isian({ nominalRealisasi: 0 })],
    ['nominal negatif', isian({ nominalRealisasi: -5 })],
    ['nominal pecahan', isian({ nominalRealisasi: 10.5 })],
    ['nominal teks', isian({ nominalRealisasi: '1000' })],
    ['keterangan 9 karakter setelah dirapikan', isian({ keterangan: '  123456789  ' })],
    ['tanpa lampiran', isian({ lampiranUrls: [] })],
    ['enam lampiran', isian({ lampiranUrls: [1, 2, 3, 4, 5, 6].map(lampiran) })],
    ['file yang sama dua kali', isian({ lampiranUrls: [lampiran(1), { ...lampiran(2), url: lampiran(1).url }] })],
    ['menitipkan status', isian({ status: 'COMPLETED' })],
    ['menitipkan jalur', isian({ jalur: 'PENGAJUAN' })],
  ])('400: %s', async (_nama, body) => {
    expect((await kirim(body)).status).toBe(400)
    expect(mocks.tambah).not.toHaveBeenCalled()
  })

  it('memakai status dari galat layanan', async () => {
    mocks.tambah.mockRejectedValue(new PenambahanDokumenError('Anda bukan Ketua Tim untuk kegiatan ini', 403))
    const response = await kirim(isian())
    expect(response.status).toBe(403)
    expect(await response.json()).toEqual({ error: 'Anda bukan Ketua Tim untuk kegiatan ini' })
  })

  it('galat tak terduga tidak membocorkan rincian', async () => {
    const diam = vi.spyOn(console, 'error').mockImplementation(() => {})
    mocks.tambah.mockRejectedValue(new Error('rincian internal'))
    const response = await kirim(isian())
    expect(response.status).toBe(500)
    expect(JSON.stringify(await response.json())).not.toContain('rincian internal')
    diam.mockRestore()
  })
})

describe('menu Penambahan Dokumen', () => {
  it('hanya ada di grup PJ Kegiatan milik PEGAWAI', () => {
    const grup = NAV_CONFIG.PEGAWAI.find((item) => item.title === 'PJ Kegiatan')
    expect(grup?.items).toContainEqual(expect.objectContaining({
      id: 'penambahan_dokumen_tim',
      label: 'Penambahan Dokumen',
      to: ROUTES.PEGAWAI.PENAMBAHAN_DOKUMEN,
    }))
  })
})
