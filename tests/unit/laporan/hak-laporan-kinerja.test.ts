import { beforeEach, describe, expect, it, vi } from 'vitest'

// Matriks hak Laporan Kinerja: handler ASLI (laporan, detail dokumen, lampiran, dokumen Kasubag, ZIP, tautan)
// dijalankan terhadap satu fixture in-memory, jadi penugasan PJ Kegiatan benar-benar dibaca.

vi.mock('drizzle-orm', async (importActual) => ({
  ...(await importActual<typeof import('drizzle-orm')>()),
  ...(await import('./helpers/fake-laporan-db')).fakeOperators,
}))
vi.mock('#/db/client', async () => ({ db: (await import('./helpers/fake-laporan-db')).fakeDb }))

const mocks = vi.hoisted(() => ({ getLocalServerSession: vi.fn() }))
vi.mock('#/lib/auth/local-server-auth', async (importOriginal) => ({
  ...(await importOriginal<typeof import('#/lib/auth/local-server-auth')>()),
  getLocalServerSession: mocks.getLocalServerSession,
}))

import { manualArsip } from '#/db/schema/arsip'
import { users } from '#/db/schema/auth'
import { dokumenTransaksi } from '#/db/schema/dokumen'
import { ketuaTimAssignments, masterFungsi, masterJenisPermintaan, masterKegiatan, masterKomponen } from '#/db/schema/master'
import type { LocalServerSession } from '#/lib/auth/local-server-auth'
import type { RencanaZipResponse } from '#/lib/export/bagian-zip'
import { createTautanForSession } from '#/lib/laporan/tautan'
import { requireLaporanManualArsipSession } from '#/lib/manual-arsip'
import { resolveDocumentLampiranAccessForToken } from '#/lib/storage/document-file-access'
import { Route as DokumenRoute } from '#/routes/api/dokumen.$id'
import { Route as KinerjaZipRoute } from '#/routes/api/laporan/kinerja.export-zip'
import { Route as KinerjaRoute } from '#/routes/api/laporan/kinerja'
import { setFakeTables } from './helpers/fake-laporan-db'

type GetHandler = (args: { request: Request; params?: Record<string, string> }) => Promise<Response>
const handlerGet = (route: unknown) =>
  (route as { options: { server: { handlers: { GET: GetHandler } } } }).options.server.handlers.GET
const laporanGet = handlerGet(KinerjaRoute)
const dokumenGet = handlerGet(DokumenRoute)
const zipGet = handlerGet(KinerjaZipRoute)
const zipPost = (KinerjaZipRoute as unknown as {
  options: { server: { handlers: { POST: GetHandler } } }
}).options.server.handlers.POST

const id = (nomor: number) => `aaaaaaaa-0000-4000-8000-${String(nomor).padStart(12, '0')}`
const PEMBACA = id(1)
const PEMILIK = id(2)
const PJ_LAIN = id(3)
const FUNGSI = id(10)
const K1 = id(11) // dipimpin PEMBACA bila ia PJ Kegiatan
const K2 = id(12) // dipimpin PJ_LAIN
const KOMPONEN = id(13)
const JENIS = id(14)
const SELESAI_K1 = id(21)
const SELESAI_K2 = id(22)
const TERSIMPAN_K2 = id(23)
const REVISI_K2 = id(24)
const REVISI_K1 = id(25)
const MANUAL_K1 = id(31)
const MANUAL_K2 = id(32)

function dokumen(dokumenId: string, overrides: Record<string, unknown> = {}) {
  return {
    id: dokumenId, judul: `Dokumen ${dokumenId}`, fungsiId: FUNGSI, kegiatanJenisId: K1, isKetuaTim: false, jalur: 'PENGAJUAN',
    status: 'COMPLETED', currentStep: null, revisionTarget: null, revisionNotes: null,
    lampiranUrls: [{ url: 'pemilik/dokumen/file.pdf', nama: 'Kuitansi' }], tahun: 2026, tanggal: '2026-08-01', createdBy: PEMILIK,
    createdAt: new Date('2026-08-01T00:00:00.000Z'), updatedAt: new Date('2026-08-02T00:00:00.000Z'), nominalRealisasi: '1000',
    isNonMaterial: false, komponenId: KOMPONEN, jenisPermintaanId: JENIS, ...overrides,
  }
}

const manual = (manualId: string, kegiatanId: string, tanggal = '2026-08-10') => ({
  id: manualId, nama: `Manual ${manualId}`, tanggal, fungsiId: FUNGSI, kegiatanId, komponenId: KOMPONEN, createdBy: PEMILIK,
  createdAt: new Date('2026-08-10T00:00:00.000Z'), updatedAt: new Date('2026-08-10T00:00:00.000Z'), nominalRealisasi: '500',
})

function isiFixture({ pjKegiatan = false, dokumenTambahan = [] as Record<string, unknown>[] } = {}) {
  setFakeTables(new Map<object, Record<string, unknown>[]>([
    [users, [{ id: PEMILIK, displayName: 'Pemilik', namaLengkap: null, username: 'p' }]],
    [masterFungsi, [{ id: FUNGSI, nama: 'Fungsi Sosial' }]],
    [masterKegiatan, [{ id: K1, nama: 'Kegiatan Satu' }, { id: K2, nama: 'Kegiatan Dua' }]],
    [masterKomponen, [{ id: KOMPONEN, nama: 'Honor' }]],
    [masterJenisPermintaan, [{ id: JENIS, nama: 'Perjalanan Dinas' }]],
    [ketuaTimAssignments, [
      { id: id(41), userId: PJ_LAIN, kegiatanId: K2 },
      ...(pjKegiatan ? [{ id: id(42), userId: PEMBACA, kegiatanId: K1 }] : []),
    ]],
    [dokumenTransaksi, [
      dokumen(SELESAI_K1),
      dokumen(SELESAI_K2, { kegiatanJenisId: K2, tahun: 2025, tanggal: '2025-02-01' }),
      dokumen(TERSIMPAN_K2, {
        kegiatanJenisId: K2, status: 'TERSIMPAN', isNonMaterial: true, komponenId: null, jenisPermintaanId: null, nominalRealisasi: null,
        namaDokumen: 'Notulen Rapat',
      }),
      dokumen(REVISI_K2, { kegiatanJenisId: K2, status: 'NEED_REVISION', revisionTarget: 'USER' }),
      dokumen(REVISI_K1, { status: 'NEED_REVISION', revisionTarget: 'USER' }),
      ...dokumenTambahan,
    ]],
    [manualArsip, [manual(MANUAL_K1, K1), manual(MANUAL_K2, K2)]],
  ]))
}

const sesi = (roles: string[]) => ({
  user: { id: PEMBACA, username: 'u' }, userId: PEMBACA, roles, activeRole: roles[0], sessionId: 's',
})

async function statusLaporan(query = '?scope=laporan_kinerja') {
  return (await laporanGet({ request: new Request(`http://localhost/api/laporan/kinerja${query}`) })).status
}

async function isiLaporan(query: string) {
  const response = await laporanGet({ request: new Request(`http://localhost/api/laporan/kinerja?scope=laporan_kinerja${query}`) })
  expect(response.status).toBe(200)
  return response.json()
}

const statusDetail = async (dokumenId: string) => (await dokumenGet({
  request: new Request(`http://localhost/api/dokumen/${dokumenId}`), params: { id: dokumenId },
})).status

async function statusLampiran(dokumenId: string) {
  const hasil = await resolveDocumentLampiranAccessForToken({
    session: await mocks.getLocalServerSession(),
    payload: {
      version: 1, purpose: 'preview', documentId: dokumenId, lampiranIndex: 0, contentDisposition: 'inline',
      statusCheck: 'document', issuedAt: 0, expiresAt: 1,
    },
  })
  return hasil.ok ? 200 : hasil.status
}

async function statusDokumenKasubag(manualId: string) {
  const hasil = await requireLaporanManualArsipSession(new Request("http://localhost/"))
  return hasil instanceof Response ? hasil.status : 200
}

const ZIP_URL = 'http://localhost/api/laporan/kinerja/export-zip'
const SEMUA_ID = { dokumen_ids: [SELESAI_K1, SELESAI_K2, TERSIMPAN_K2, REVISI_K1], manual_arsip_ids: [MANUAL_K1, MANUAL_K2] }

const mintaZip = (query: string, body: unknown = SEMUA_ID, origin = 'http://localhost') => zipPost({
  request: new Request(`${ZIP_URL}${query}`, {
    method: 'POST', headers: { origin, 'content-type': 'application/json' }, body: JSON.stringify(body),
  }),
})

/** Snapshot tautan diuji sampai batas hak; penyimpanannya diuji di tes integrasi. */
async function statusTautan() {
  const hasil = await createTautanForSession(await mocks.getLocalServerSession() as LocalServerSession, {
    sumber: 'LAPORAN_KINERJA', akses: 'LOGIN', judul: 'x', keterangan: null, email_luar: [], dokumen_ids: [REVISI_K2], manual_arsip_ids: [],
  })
  return hasil.ok ? 200 : hasil.status
}

beforeEach(() => {
  vi.clearAllMocks()
  vi.spyOn(console, 'error').mockImplementation(() => undefined)
  isiFixture()
})

type Pembaca = { nama: string; roles: string[]; pjKegiatan?: boolean }
type Harapan = { laporan: number; selesai: number; tersimpan: number; revisiLain: number; kasubag: number }

const BOLEH: Harapan = { laporan: 200, selesai: 200, tersimpan: 200, revisiLain: 403, kasubag: 200 }
const DITOLAK: Harapan = { laporan: 403, selesai: 403, tersimpan: 403, revisiLain: 403, kasubag: 403 }

describe('matriks hak Laporan Kinerja', () => {
  it.each<[Pembaca, Harapan]>([
    [{ nama: 'PJ Kinerja', roles: ['PEGAWAI', 'PENANGGUNG_JAWAB_KINERJA'] }, BOLEH],
    [{ nama: 'Kasubag', roles: ['PEGAWAI', 'KEPALA_SUB_BAGIAN_UMUM'] }, BOLEH],
    [{ nama: 'PJ Kegiatan', roles: ['PEGAWAI'], pjKegiatan: true }, BOLEH],
    [{ nama: 'PPK yang juga PJ Kegiatan', roles: ['PEGAWAI', 'PPK'], pjKegiatan: true }, { ...BOLEH, revisiLain: 200 }],
    [{ nama: 'Pegawai biasa', roles: ['PEGAWAI'] }, DITOLAK],
    // PPK dan PPSPM memakai aturan lamanya sendiri: material selesai dan dokumen Kasubag, bukan laporannya.
    [{ nama: 'PPK', roles: ['PEGAWAI', 'PPK'] }, { ...DITOLAK, selesai: 200, revisiLain: 200, kasubag: 200 }],
    [{ nama: 'PPSPM', roles: ['PEGAWAI', 'PPSPM'] }, { ...DITOLAK, selesai: 200, kasubag: 200 }],
    [{ nama: 'ADMIN', roles: ['ADMIN'] }, DITOLAK],
    [{ nama: 'ADMIN dengan sisa penugasan', roles: ['ADMIN'], pjKegiatan: true }, DITOLAK],
  ])('$nama', async ({ roles, pjKegiatan }, harapan) => {
    isiFixture({ pjKegiatan })
    mocks.getLocalServerSession.mockResolvedValue(sesi(roles))

    expect({
      laporan: await statusLaporan(),
      selesai: await statusDetail(SELESAI_K2),
      tersimpan: await statusDetail(TERSIMPAN_K2),
      revisiLain: await statusDetail(REVISI_K2),
      kasubag: await statusDokumenKasubag(MANUAL_K2),
    }).toEqual(harapan)
    expect((await mintaZip('?mode=rencana')).status).toBe(harapan.laporan)
    // 400 = haknya lolos, tetapi satu-satunya dokumen yang diminta belum selesai.
    expect(await statusTautan()).toBe(harapan.laporan === 200 ? 400 : 403)
    // Lampiran selalu mengikuti keputusan yang sama dengan detailnya.
    expect({
      selesai: await statusLampiran(SELESAI_K2),
      tersimpan: await statusLampiran(TERSIMPAN_K2),
      revisiLain: await statusLampiran(REVISI_K2),
    }).toEqual({ selesai: harapan.selesai, tersimpan: harapan.tersimpan, revisiLain: harapan.revisiLain })
  })

  it('tanpa login selalu 401', async () => {
    mocks.getLocalServerSession.mockResolvedValue(null)
    expect([await statusLaporan(), await statusDetail(SELESAI_K2), await statusDokumenKasubag(MANUAL_K2)]).toEqual([401, 401, 401])
    expect([(await mintaZip('?mode=rencana')).status, (await zipGet({ request: new Request(`${ZIP_URL}?ticket=x`) })).status]).toEqual([401, 401])
  })

  it('PJ Kegiatan tetap bisa membaca dokumen yang dikembalikan di kegiatannya sendiri', async () => {
    isiFixture({ pjKegiatan: true })
    mocks.getLocalServerSession.mockResolvedValue(sesi(['PEGAWAI']))
    expect([await statusDetail(REVISI_K1), await statusLampiran(REVISI_K1)]).toEqual([200, 200])
  })

  it('hak PJ Kegiatan hilang begitu penugasannya dicabut, tanpa perlu login ulang', async () => {
    mocks.getLocalServerSession.mockResolvedValue(sesi(['PEGAWAI']))
    const baca = async () => [
      await statusLaporan(), await statusDetail(SELESAI_K2), await statusLampiran(SELESAI_K2), await statusDokumenKasubag(MANUAL_K2),
    ]
    isiFixture({ pjKegiatan: true })
    expect(await baca()).toEqual([200, 200, 200, 200])
    isiFixture({ pjKegiatan: false })
    expect(await baca()).toEqual([403, 403, 403, 403])
  })

  it('Nominal Realisasi (tanpa scope) tidak ikut terbuka untuk PJ Kegiatan dan Kasubag', async () => {
    isiFixture({ pjKegiatan: true })
    for (const [roles, status] of [
      [['PEGAWAI'], 403], [['KEPALA_SUB_BAGIAN_UMUM'], 403], [['PPK'], 200], [['PPSPM'], 200], [['PENANGGUNG_JAWAB_KINERJA'], 200],
    ] as const) {
      mocks.getLocalServerSession.mockResolvedValue(sesi([...roles]))
      expect(await statusLaporan(''), roles[0]).toBe(status)
    }
  })
})

describe('GET /api/laporan/kinerja?kegiatan=saya', () => {
  beforeEach(() => {
    isiFixture({ pjKegiatan: true })
    mocks.getLocalServerSession.mockResolvedValue(sesi(['PEGAWAI']))
  })

  const ids = (body: { dokumen: { id: string }[] }) => body.dokumen.map(row => row.id).sort()

  it('bawaannya semua kegiatan; "saya" hanya kegiatan yang dipimpin, termasuk dokumen Kasubag dan daftar tahunnya', async () => {
    const semua = await isiLaporan('')
    expect(ids(semua)).toEqual([SELESAI_K1, SELESAI_K2, TERSIMPAN_K2, MANUAL_K1, MANUAL_K2].sort())
    expect(semua.meta).toMatchObject({ pj_kegiatan: true, tahun_tersedia: [2026, 2025] })

    const saya = await isiLaporan('&kegiatan=saya')
    expect(ids(saya)).toEqual([SELESAI_K1, MANUAL_K1].sort())
    expect(saya.meta).toMatchObject({ pj_kegiatan: true, tahun_tersedia: [2026] })
  })

  it('batas 2.000 baris tidak memotong kegiatan yang dipimpin', async () => {
    // 2.000 dokumen kegiatan lain berada di depan dokumen kegiatan yang dipimpin.
    const lain = Array.from({ length: 2000 }, (_, index) => dokumen(id(1000 + index), { kegiatanJenisId: K2 }))
    isiFixture({ pjKegiatan: true, dokumenTambahan: [...lain, dokumen(id(9000))] })

    expect((await isiLaporan('')).meta.truncated).toBe(true)
    const saya = await isiLaporan('&kegiatan=saya')
    expect(saya.meta.truncated).toBe(false)
    expect(ids(saya)).toContain(id(9000))
  })

  it('bukan PJ Kegiatan: pj_kegiatan salah dan "saya" kosong, bukan semua', async () => {
    isiFixture()
    mocks.getLocalServerSession.mockResolvedValue(sesi(['KEPALA_SUB_BAGIAN_UMUM']))
    const saya = await isiLaporan('&kegiatan=saya')
    expect(saya.dokumen).toEqual([])
    expect(saya.meta).toMatchObject({ pj_kegiatan: false, tahun_tersedia: [] })
  })

  it('nilai lain ditolak', async () => {
    expect(await statusLaporan('?scope=laporan_kinerja&kegiatan=semua')).toBe(400)
  })

  it('baris memuat isian untuk Filter Lanjutan dan nama paling rinci', async () => {
    const { dokumen: rows } = await isiLaporan('')
    const baris = (dokumenId: string) => rows.find((row: { id: string }) => row.id === dokumenId)
    expect(baris(SELESAI_K1)).toMatchObject({
      jenis_permintaan_id: JENIS, kategori_permintaan_id: null, detail_permintaan_id: null, leaf_node_nama: 'Perjalanan Dinas',
    })
    expect(baris(TERSIMPAN_K2).leaf_node_nama).toBe('Notulen Rapat')
    expect(baris(MANUAL_K1)).toMatchObject({ jenis_permintaan_id: null, leaf_node_nama: 'Honor' })
  })
})

describe('ZIP Laporan Kinerja', () => {
  beforeEach(() => {
    isiFixture({ pjKegiatan: true })
    mocks.getLocalServerSession.mockResolvedValue(sesi(['PEGAWAI']))
  })

  it('berisi dokumen final dari semua kegiatan; dokumen yang masih diproses dibuang', async () => {
    const response = await mintaZip('?mode=rencana')
    const { bagian } = await response.json() as RencanaZipResponse
    expect(bagian).toHaveLength(1)
    expect([...bagian[0].dokumen_ids].sort()).toEqual([SELESAI_K1, SELESAI_K2, TERSIMPAN_K2].sort())
    expect([...bagian[0].manual_arsip_ids].sort()).toEqual([MANUAL_K1, MANUAL_K2].sort())
    expect(bagian[0].nama_berkas).toContain('Laporan Kinerja')
  })

  it('tiketnya berhenti berlaku begitu penugasan dicabut', async () => {
    const { download_url } = await (await mintaZip('?mode=ticket')).json() as { download_url: string }
    isiFixture({ pjKegiatan: false })
    expect((await zipGet({ request: new Request(`http://localhost${download_url}`) })).status).toBe(403)
  })

  it('menolak asal lain, tanpa mode, dan daftar kosong', async () => {
    expect((await mintaZip('?mode=rencana', SEMUA_ID, 'http://lain.test')).status).toBe(403)
    expect((await mintaZip('')).status).toBe(400)
    expect((await mintaZip('?mode=rencana', { dokumen_ids: [], manual_arsip_ids: [] })).status).toBe(400)
    expect((await zipGet({ request: new Request(`${ZIP_URL}?ticket=salah`) })).status).toBe(410)
  })
})
