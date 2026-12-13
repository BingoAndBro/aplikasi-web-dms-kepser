// Integration test: perbaikan dan kirim ulang dokumen PJ Kegiatan lewat
// POST /api/dokumen/$id/submit pada PostgreSQL asli dan folder penyimpanan sementara.
// Semua baris uji ditulis di transaksi yang selalu di-ROLLBACK.
import { randomUUID } from 'node:crypto'
import { mkdir, mkdtemp, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { eq } from 'drizzle-orm'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

const holder = vi.hoisted(() => ({ tx: null as unknown, userId: '' }))

vi.mock('#/db/client', async (importOriginal) => {
  if (!process.env.DATABASE_URL) process.loadEnvFile('.env')
  const actual = await importOriginal<typeof import('#/db/client')>()
  return {
    ...actual,
    get db() {
      return holder.tx ?? actual.db
    },
  }
})
vi.mock('#/lib/auth/local-server-auth', () => ({
  getLocalServerSession: async () => ({
    userId: holder.userId,
    user: { id: holder.userId },
    roles: ['PEGAWAI'],
  }),
  hasLocalRole: (session: { roles: string[] }, role: string) => session.roles.includes(role),
}))

type ClientModule = typeof import('#/db/client')
type Tx = Parameters<Parameters<ClientModule['db']['transaction']>[0]>[0]
type Handler = (args: { request: Request; params: Record<string, string> }) => Promise<Response>
type Lampiran = { kelengkapan_id: string; nama: string; url: string; uploaded_at: string }
type Data = { id: string; kegiatanId: string; komponenId: string; lampiran: Lampiran[] }

class Rollback extends Error {}

let client: ClientModule
let dokumen: typeof import('#/db/schema/dokumen')
let master: typeof import('#/db/schema/master')
let users: typeof import('#/db/schema/auth')['users']
let kirimUlang: Handler
let detail: Handler
let ubahBiasa: Handler
let daftarRevisi: Handler
let akar: string
let akarLama: string | undefined

function handler(route: unknown, method: string) {
  return (route as { options: { server: { handlers: Record<string, Handler> } } }).options.server.handlers[method]
}

beforeAll(async () => {
  client = await import('#/db/client')
  dokumen = await import('#/db/schema/dokumen')
  master = await import('#/db/schema/master')
  users = (await import('#/db/schema/auth')).users
  const { Route } = await import('#/routes/api/dokumen.$id')
  detail = handler(Route, 'GET')
  ubahBiasa = handler(Route, 'PATCH')
  kirimUlang = handler((await import('#/routes/api/dokumen.$id.submit')).Route, 'POST')
  daftarRevisi = handler((await import('#/routes/api/pegawai/revisi')).Route, 'GET')

  const user = await client.pool.query<{ id: string }>('select id from auth.users order by created_at limit 1')
  if (!user.rows[0]) throw new Error('DB tes perlu minimal 1 user.')
  holder.userId = user.rows[0].id
})

afterAll(async () => {
  await client.pool.end()
})

beforeEach(async () => {
  akarLama = process.env.DMS_LOCAL_STORAGE_ROOT
  akar = await mkdtemp(path.join(tmpdir(), 'dms-kirim-ulang-'))
  process.env.DMS_LOCAL_STORAGE_ROOT = akar
})

afterEach(async () => {
  if (akarLama === undefined) delete process.env.DMS_LOCAL_STORAGE_ROOT
  else process.env.DMS_LOCAL_STORAGE_ROOT = akarLama
  await rm(akar, { recursive: true, force: true })
})

const fisik = (logis: string) => path.join(akar, ...logis.split('/'))
const ada = (logis: string) => stat(fisik(logis)).then((info) => info.isFile(), () => false)

async function tulisFile(url: string, nama: string): Promise<Lampiran> {
  await mkdir(path.dirname(fisik(url)), { recursive: true })
  await writeFile(fisik(url), '%PDF-1.4 uji')
  return { kelengkapan_id: `user-custom-${randomUUID()}`, nama, url, uploaded_at: '2026-12-01T00:00:00.000Z' }
}
const unggah = (nama: string) =>
  tulisFile(`${holder.userId}/user-custom-${randomUUID()}_1778064971564_${nama}.pdf`, nama)
const fileDokumen = (dokumenId: string, nama: string) =>
  tulisFile(`${holder.userId}/${dokumenId}/${randomUUID()}.pdf`, nama)

/** Dokumen PJ Kegiatan yang dikembalikan PPSPM; pembuatnya sengaja tidak punya penugasan lagi (D-12). */
async function denganDokumen(run: (tx: Tx, data: Data) => Promise<void>) {
  await expect(client.db.transaction(async (tx) => {
    const [fungsiId, kegiatanId, komponenId, id, pejabatId] = Array.from({ length: 5 }, () => randomUUID())
    await tx.insert(master.masterFungsi).values({ id: fungsiId, nama: `Uji fungsi ${fungsiId}` })
    await tx.insert(master.masterKegiatan).values({ id: kegiatanId, fungsiId, nama: `Uji kegiatan ${kegiatanId}` })
    await tx.insert(master.masterKomponen).values({ id: komponenId, kegiatanId, nama: 'Uji komponen' })
    await tx.insert(users).values({
      id: pejabatId, username: `uji-${pejabatId.slice(0, 13)}`, passwordHash: 'tidak-dipakai', displayName: 'Pejabat Uji',
    })
    const lampiran = [await fileDokumen(id, 'kuitansi'), await fileDokumen(id, 'foto')]
    await tx.insert(dokumen.dokumenTransaksi).values({
      id,
      judul: 'Nama lama',
      namaDokumen: 'Nama lama',
      keteranganDetail: 'Keterangan lama sekali.',
      fungsiId,
      kegiatanJenisId: kegiatanId,
      komponenId,
      isKetuaTim: true,
      isNonMaterial: false,
      jalur: 'KETUA_TIM',
      status: 'NEED_REVISION',
      revisionTarget: 'USER',
      revisionNotes: 'Nominal tidak sesuai kuitansi.',
      lampiranUrls: lampiran,
      tahun: 2026,
      tanggal: '2026-01-05',
      nominalRealisasi: '2500000',
      createdBy: holder.userId,
    })
    await tx.insert(dokumen.logAktivitas).values({
      dokumenId: id,
      userId: pejabatId,
      aksi: 'PPSPM_KEMBALIKAN_KETUA_TIM',
      catatan: 'Nominal tidak sesuai kuitansi.',
      timestamp: new Date('2026-12-02T03:00:00Z'),
    })
    holder.tx = tx
    try {
      await run(tx, { id, kegiatanId, komponenId, lampiran })
    } finally {
      holder.tx = null
    }
    throw new Rollback()
  })).rejects.toBeInstanceOf(Rollback)
}

function permintaan(method: string, body?: unknown) {
  return new Request('http://localhost/api/uji', {
    method,
    headers: { 'Content-Type': 'application/json', Origin: 'http://localhost' },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
}

function kirim(data: Data, ubah: Record<string, unknown> = {}) {
  return kirimUlang({
    request: permintaan('POST', {
      komponenId: data.komponenId,
      namaDokumen: 'Belanja Bahan Survei',
      tanggal: '2025-03-09',
      nominalRealisasi: 1_500_000,
      keterangan: 'Nominal diperbaiki sesuai kuitansi.',
      lampiranUrls: data.lampiran,
      ...ubah,
    }),
    params: { id: data.id },
  })
}

const baris = async (tx: Tx, id: string) =>
  (await tx.select().from(dokumen.dokumenTransaksi).where(eq(dokumen.dokumenTransaksi.id, id)))[0]
const aksiLog = async (tx: Tx, id: string) =>
  (await tx.select().from(dokumen.logAktivitas).where(eq(dokumen.logAktivitas.dokumenId, id))).map((log) => log.aksi)

async function pastikanMasihDirevisi(tx: Tx, data: Data) {
  expect(await baris(tx, data.id)).toMatchObject({
    status: 'NEED_REVISION',
    judul: 'Nama lama',
    nominalRealisasi: '2500000.00',
    lampiranUrls: data.lampiran,
  })
  expect(await aksiLog(tx, data.id)).toEqual(['PPSPM_KEMBALIKAN_KETUA_TIM'])
  for (const item of data.lampiran) expect(await ada(item.url)).toBe(true)
}

describe('kirim ulang dokumen PJ Kegiatan di PostgreSQL', () => {
  it('menyimpan semua perbaikan, langsung COMPLETED, dan mengganti file', async () => {
    await denganDokumen(async (tx, data) => {
      const komponenBaru = randomUUID()
      await tx.insert(master.masterKomponen).values({ id: komponenBaru, kegiatanId: data.kegiatanId, nama: 'Uji komponen 2' })
      const [tetap, dibuang] = data.lampiran
      const baru = await unggah('spj')

      expect((await kirim(data, { komponenId: komponenBaru, lampiranUrls: [tetap, baru] })).status).toBe(200)

      const row = await baris(tx, data.id)
      expect(row).toMatchObject({
        judul: 'Belanja Bahan Survei',
        namaDokumen: 'Belanja Bahan Survei',
        keteranganDetail: 'Nominal diperbaiki sesuai kuitansi.',
        kegiatanJenisId: data.kegiatanId,
        komponenId: komponenBaru,
        tahun: 2025,
        tanggal: '2025-03-09',
        nominalRealisasi: '1500000.00',
        jalur: 'KETUA_TIM',
        status: 'COMPLETED',
        currentStep: null,
        revisionTarget: null,
        revisionNotes: null,
      })
      expect(row.lampiranUrls.map((item) => item.nama)).toEqual(['kuitansi', 'spj'])
      expect(row.lampiranUrls[0].url).toBe(tetap.url)
      expect(row.lampiranUrls[1].url.startsWith(`${holder.userId}/${data.id}/`)).toBe(true)
      for (const item of row.lampiranUrls) expect(await ada(item.url)).toBe(true)
      expect(await ada(baru.url)).toBe(false)
      expect(await ada(dibuang.url)).toBe(false)
      expect(await aksiLog(tx, data.id)).toEqual(['PPSPM_KEMBALIKAN_KETUA_TIM', 'RESUBMIT_KETUA_TIM'])

      // Kirim kedua kalinya: status sudah berubah.
      expect((await kirim(data, { komponenId: komponenBaru, lampiranUrls: row.lampiranUrls })).status).toBe(409)
      expect(await aksiLog(tx, data.id)).toHaveLength(2)
    })
  })

  it('daftar revisi dan detail menyebut siapa yang mengembalikan', async () => {
    await denganDokumen(async (_tx, data) => {
      const pengembalian = {
        nama: 'Pejabat Uji',
        peran: 'PPSPM',
        waktu: '2026-12-02T03:00:00.000Z',
        catatan: 'Nominal tidak sesuai kuitansi.',
      }
      const params = { id: data.id }
      const daftar = async () => {
        const { dokumen: isi } = await (await daftarRevisi({ request: permintaan('GET'), params })).json()
        return (isi as Array<{ id: string }>).find((item) => item.id === data.id)
      }
      const satuan = async () => (await (await detail({ request: permintaan('GET'), params })).json()).dokumen

      expect(await daftar()).toMatchObject({ jalur: 'KETUA_TIM', pengembalian })
      expect(await satuan()).toMatchObject({ jalur: 'KETUA_TIM', pengembalian })
      expect((await kirim(data)).status).toBe(200)
      expect(await daftar()).toBeUndefined()
      expect(await satuan()).toMatchObject({ status: 'COMPLETED', pengembalian: null })
    })
  })

  it('komponen harus dari kegiatan yang sama dan aktif, kecuali yang memang sudah dipakai', async () => {
    await denganDokumen(async (tx, data) => {
      const [kegiatanLain, komponenLain, komponenNonaktif] = [randomUUID(), randomUUID(), randomUUID()]
      const { fungsiId } = await baris(tx, data.id)
      await tx.insert(master.masterKegiatan).values({ id: kegiatanLain, fungsiId, nama: `Uji kegiatan ${kegiatanLain}` })
      await tx.insert(master.masterKomponen).values([
        { id: komponenLain, kegiatanId: kegiatanLain, nama: 'Uji kegiatan lain' },
        { id: komponenNonaktif, kegiatanId: data.kegiatanId, nama: 'Uji nonaktif', isActive: false },
      ])
      for (const komponenId of [komponenLain, komponenNonaktif, randomUUID()]) {
        expect((await kirim(data, { komponenId })).status).toBe(400)
      }
      await pastikanMasihDirevisi(tx, data)

      await tx.update(master.masterKomponen).set({ isActive: false }).where(eq(master.masterKomponen.id, data.komponenId))
      expect((await kirim(data)).status).toBe(200)
    })
  })

  it('menolak file milik dokumen lain dan dokumen milik orang lain', async () => {
    await denganDokumen(async (tx, data) => {
      const milikLain = await fileDokumen(randomUUID(), 'lain')
      expect((await kirim(data, { lampiranUrls: [milikLain] })).status).toBe(400)
      await pastikanMasihDirevisi(tx, data)
      expect(await ada(milikLain.url)).toBe(true)

      const [log] = await tx.select().from(dokumen.logAktivitas).where(eq(dokumen.logAktivitas.dokumenId, data.id))
      await tx.update(dokumen.dokumenTransaksi).set({ createdBy: log.userId }).where(eq(dokumen.dokumenTransaksi.id, data.id))
      expect((await kirim(data)).status).toBe(403)
      await pastikanMasihDirevisi(tx, data)
    })
  })

  it('PATCH biasa ditolak, jadi isian tidak bisa berubah tanpa kirim ulang', async () => {
    await denganDokumen(async (tx, data) => {
      const response = await ubahBiasa({
        request: permintaan('PATCH', { nominalRealisasi: 1, lampiranUrls: [] }),
        params: { id: data.id },
      })
      expect(response.status).toBe(400)
      await pastikanMasihDirevisi(tx, data)
    })
  })

  it('commit gagal setelah file pindah: dokumen tetap direvisi dan file kembali', async () => {
    const diam = vi.spyOn(console, 'error').mockImplementation(() => {})
    await denganDokumen(async (tx, data) => {
      const baru = await unggah('spj')
      holder.tx = new Proxy(tx, {
        get(target, prop) {
          if (prop !== 'transaction') {
            const nilai = Reflect.get(target, prop, target)
            return typeof nilai === 'function' ? nilai.bind(target) : nilai
          }
          return (operasi: (inner: Tx) => Promise<unknown>) => target.transaction(async (inner) => {
            await operasi(inner)
            expect(await ada(baru.url)).toBe(false)
            throw new Error('commit gagal')
          })
        },
      })
      expect((await kirim(data, { lampiranUrls: [data.lampiran[0], baru] })).status).toBe(500)
      expect(await ada(baru.url)).toBe(true)
      await pastikanMasihDirevisi(tx, data)
    })
    diam.mockRestore()
  })
})
