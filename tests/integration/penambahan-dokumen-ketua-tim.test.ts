// Integration test: POST /api/pegawai/penambahan-dokumen pada PostgreSQL asli dan
// folder penyimpanan sementara. Semua baris uji ditulis di transaksi yang selalu
// di-ROLLBACK (transaksi layanan menjadi savepoint).
import { randomUUID } from 'node:crypto'
import { mkdir, mkdtemp, readdir, rm, stat, unlink, writeFile } from 'node:fs/promises'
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
  createUnauthorizedResponse: () => Response.json({ error: 'Unauthorized' }, { status: 401 }),
}))

type ClientModule = typeof import('#/db/client')
type Tx = Parameters<Parameters<ClientModule['db']['transaction']>[0]>[0]
type Handler = (args: { request: Request }) => Promise<Response>
type Master = { fungsiId: string; kegiatanId: string; komponenId: string }

class Rollback extends Error {}

let client: ClientModule
let dokumenSchema: typeof import('#/db/schema/dokumen')
let master: typeof import('#/db/schema/master')
let tambah: Handler
let kegiatanSaya: Handler
let akar: string
let akarLama: string | undefined

function handler(route: unknown, method: string) {
  return (route as { options: { server: { handlers: Record<string, Handler> } } }).options.server.handlers[method]
}

beforeAll(async () => {
  client = await import('#/db/client')
  dokumenSchema = await import('#/db/schema/dokumen')
  master = await import('#/db/schema/master')
  tambah = handler((await import('#/routes/api/pegawai/penambahan-dokumen')).Route, 'POST')
  kegiatanSaya = handler((await import('#/routes/api/users/me/ketua-tim')).Route, 'GET')

  const user = await client.pool.query<{ id: string }>('select id from auth.users order by created_at limit 1')
  if (!user.rows[0]) throw new Error('DB tes perlu minimal 1 user.')
  holder.userId = user.rows[0].id
})

afterAll(async () => {
  await client.pool.end()
})

beforeEach(async () => {
  akarLama = process.env.DMS_LOCAL_STORAGE_ROOT
  akar = await mkdtemp(path.join(tmpdir(), 'dms-penambahan-'))
  process.env.DMS_LOCAL_STORAGE_ROOT = akar
})

afterEach(async () => {
  if (akarLama === undefined) delete process.env.DMS_LOCAL_STORAGE_ROOT
  else process.env.DMS_LOCAL_STORAGE_ROOT = akarLama
  await rm(akar, { recursive: true, force: true })
})

/** Fungsi, kegiatan, dan komponen baru; pengguna uji menjadi PJ Kegiatan bila diminta. */
async function denganMaster(
  { ketuaTim = true }: { ketuaTim?: boolean },
  run: (tx: Tx, data: Master) => Promise<void>,
) {
  await expect(client.db.transaction(async (tx) => {
    const data = { fungsiId: randomUUID(), kegiatanId: randomUUID(), komponenId: randomUUID() }
    await tx.insert(master.masterFungsi).values({ id: data.fungsiId, nama: `Uji fungsi ${data.fungsiId}` })
    await tx.insert(master.masterKegiatan).values({
      id: data.kegiatanId, fungsiId: data.fungsiId, nama: `Uji kegiatan ${data.kegiatanId}`,
    })
    await tx.insert(master.masterKomponen).values({
      id: data.komponenId, kegiatanId: data.kegiatanId, nama: 'Uji komponen',
    })
    if (ketuaTim) {
      await tx.insert(master.ketuaTimAssignments).values({ userId: holder.userId, kegiatanId: data.kegiatanId })
    }
    holder.tx = tx
    try {
      await run(tx, data)
    } finally {
      holder.tx = null
    }
    throw new Rollback()
  })).rejects.toBeInstanceOf(Rollback)
}

/** Membungkus `tx.transaction` untuk menyisipkan kejadian sebelum mulai atau sebelum commit. */
function denganTransaksi(
  tx: Tx,
  atur: (jalankan: (sebelumCommit?: () => void) => Promise<unknown>) => Promise<unknown>,
) {
  return new Proxy(tx, {
    get(target, prop) {
      if (prop !== 'transaction') {
        const nilai = Reflect.get(target, prop, target)
        return typeof nilai === 'function' ? nilai.bind(target) : nilai
      }
      return (operasi: (inner: Tx) => Promise<unknown>) => atur((sebelumCommit) => target.transaction(async (inner) => {
        const hasil = await operasi(inner)
        sebelumCommit?.()
        return hasil
      }))
    },
  })
}

const fisik = (logis: string) => path.join(akar, ...logis.split('/'))
const ada = (logis: string) => stat(fisik(logis)).then((info) => info.isFile(), () => false)

async function unggah(nama: string, pemilik = holder.userId) {
  const id = randomUUID()
  const url = `${pemilik}/user-custom-${id}_1778064971564_${nama}.pdf`
  await mkdir(path.dirname(fisik(url)), { recursive: true })
  await writeFile(fisik(url), '%PDF-1.4 uji')
  return { kelengkapan_id: `user-custom-${id}`, nama, url, uploaded_at: '2026-12-01T00:00:00.000Z' }
}

function kirim(data: Master, lampiranUrls: unknown[], ubah: Record<string, unknown> = {}) {
  return tambah({
    request: new Request('http://localhost/api/pegawai/penambahan-dokumen', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: 'http://localhost' },
      body: JSON.stringify({
        ...data,
        namaDokumen: 'Belanja Bahan Survei',
        tanggal: '2025-03-09',
        nominalRealisasi: 1_500_000,
        keterangan: 'Dibayar langsung di lapangan.',
        lampiranUrls,
        ...ubah,
      }),
    }),
  })
}

const dokumenKegiatan = (tx: Tx, kegiatanId: string) => tx
  .select()
  .from(dokumenSchema.dokumenTransaksi)
  .where(eq(dokumenSchema.dokumenTransaksi.kegiatanJenisId, kegiatanId))

/** Tidak ada baris tertulis, dan tidak ada file yang tertinggal di folder dokumen. */
async function pastikanTidakAdaJejak(tx: Tx, kegiatanId: string) {
  expect(await dokumenKegiatan(tx, kegiatanId)).toHaveLength(0)
  const isi = await readdir(fisik(holder.userId), { recursive: true, withFileTypes: true })
  expect(isi.filter((item) => item.isFile() && !item.name.startsWith('user-custom-'))).toEqual([])
}

describe('penambahan dokumen PJ Kegiatan di PostgreSQL', () => {
  it('langsung COMPLETED, satu log, dan file pindah ke folder dokumen', async () => {
    await denganMaster({}, async (tx, data) => {
      const lampiran = [await unggah('kuitansi'), await unggah('foto')]
      const response = await kirim(data, lampiran)
      expect(response.status).toBe(201)
      const { dokumen } = await response.json()

      const rows = await dokumenKegiatan(tx, data.kegiatanId)
      expect(rows).toHaveLength(1)
      const row = rows[0]
      expect(row).toMatchObject({
        id: dokumen.id,
        judul: 'Belanja Bahan Survei',
        namaDokumen: 'Belanja Bahan Survei',
        keteranganDetail: 'Dibayar langsung di lapangan.',
        jalur: 'KETUA_TIM',
        status: 'COMPLETED',
        currentStep: null,
        revisionTarget: null,
        isKetuaTim: true,
        isNonMaterial: false,
        jenisPermintaanId: null,
        kategoriPermintaanId: null,
        detailPermintaanId: null,
        tahun: 2025,
        tanggal: '2025-03-09',
        nominalRealisasi: '1500000.00',
        createdBy: holder.userId,
      })

      expect(row.lampiranUrls.map((item) => item.nama)).toEqual(['kuitansi', 'foto'])
      for (const item of row.lampiranUrls) {
        expect(item.url.startsWith(`${holder.userId}/${row.id}/`)).toBe(true)
        expect(await ada(item.url)).toBe(true)
      }
      for (const item of lampiran) expect(await ada(item.url)).toBe(false)

      const log = await tx
        .select()
        .from(dokumenSchema.logAktivitas)
        .where(eq(dokumenSchema.logAktivitas.dokumenId, row.id))
      expect(log).toHaveLength(1)
      expect(log[0]).toMatchObject({ aksi: 'TAMBAH_KETUA_TIM', userId: holder.userId, stepUrutan: null })
    })
  })

  it('403 bila bukan PJ Kegiatan kegiatan itu, file tetap tertunda', async () => {
    await denganMaster({ ketuaTim: false }, async (tx, data) => {
      const lampiran = await unggah('kuitansi')
      expect((await kirim(data, [lampiran])).status).toBe(403)
      await pastikanTidakAdaJejak(tx, data.kegiatanId)
      expect(await ada(lampiran.url)).toBe(true)
    })
  })

  it('400 bila rantai fungsi, kegiatan, dan komponen tidak cocok atau nonaktif', async () => {
    await denganMaster({}, async (tx, data) => {
      const lampiran = await unggah('kuitansi')
      const [fungsiLain, kegiatanLain, komponenLain] = [randomUUID(), randomUUID(), randomUUID()]
      await tx.insert(master.masterFungsi).values({ id: fungsiLain, nama: `Uji fungsi ${fungsiLain}` })
      await tx.insert(master.masterKegiatan).values({
        id: kegiatanLain, fungsiId: data.fungsiId, nama: `Uji kegiatan ${kegiatanLain}`,
      })
      await tx.insert(master.masterKomponen).values({
        id: komponenLain, kegiatanId: kegiatanLain, nama: 'Uji komponen lain',
      })

      expect((await kirim(data, [lampiran], { komponenId: komponenLain })).status).toBe(400)
      expect((await kirim(data, [lampiran], { komponenId: randomUUID() })).status).toBe(400)
      expect((await kirim(data, [lampiran], { fungsiId: fungsiLain })).status).toBe(400)

      const aktifkanKomponen = (isActive: boolean) => tx
        .update(master.masterKomponen).set({ isActive }).where(eq(master.masterKomponen.id, data.komponenId))
      await aktifkanKomponen(false)
      expect((await kirim(data, [lampiran])).status).toBe(400)
      await aktifkanKomponen(true)
      await tx.update(master.masterKegiatan).set({ isActive: false }).where(eq(master.masterKegiatan.id, data.kegiatanId))
      expect((await kirim(data, [lampiran])).status).toBe(400)

      await pastikanTidakAdaJejak(tx, data.kegiatanId)
      expect(await ada(lampiran.url)).toBe(true)
    })
  })

  it('menolak file milik orang lain, file yang hilang, dan file milik dokumen lain', async () => {
    await denganMaster({}, async (tx, data) => {
      const milikLain = await unggah('rahasia', randomUUID())
      expect((await kirim(data, [milikLain])).status).toBe(403)
      expect(await ada(milikLain.url)).toBe(true)

      const hilang = await unggah('hilang')
      await unlink(fisik(hilang.url))
      const response = await kirim(data, [hilang])
      expect(response.status).toBe(400)
      expect((await response.json()).error).toContain('"hilang"')

      const formal = { ...hilang, url: `${holder.userId}/${randomUUID()}/${randomUUID()}.pdf` }
      await mkdir(path.dirname(fisik(formal.url)), { recursive: true })
      await writeFile(fisik(formal.url), '%PDF-1.4 uji')
      expect((await kirim(data, [formal])).status).toBe(400)
      expect(await ada(formal.url)).toBe(true)
      expect(await dokumenKegiatan(tx, data.kegiatanId)).toHaveLength(0)
    })
  })

  it('403 tanpa jejak bila penugasan dicabut setelah pemeriksaan pertama', async () => {
    await denganMaster({}, async (tx, data) => {
      const lampiran = await unggah('kuitansi')
      holder.tx = denganTransaksi(tx, async (jalankan) => {
        await tx.delete(master.ketuaTimAssignments).where(eq(master.ketuaTimAssignments.kegiatanId, data.kegiatanId))
        return jalankan()
      })
      expect((await kirim(data, [lampiran])).status).toBe(403)
      await pastikanTidakAdaJejak(tx, data.kegiatanId)
      expect(await ada(lampiran.url)).toBe(true)
    })
  })

  it('pemindahan file kedua gagal: baris batal dan file pertama kembali', async () => {
    await denganMaster({}, async (tx, data) => {
      const [satu, dua] = [await unggah('satu'), await unggah('dua')]
      holder.tx = denganTransaksi(tx, async (jalankan) => {
        await unlink(fisik(dua.url))
        return jalankan()
      })
      expect((await kirim(data, [satu, dua])).status).toBe(500)
      await pastikanTidakAdaJejak(tx, data.kegiatanId)
      expect(await ada(satu.url)).toBe(true)
    })
  })

  it('commit gagal setelah file pindah: semua file kembali ke area tertunda', async () => {
    const diam = vi.spyOn(console, 'error').mockImplementation(() => {})
    await denganMaster({}, async (tx, data) => {
      const [satu, dua] = [await unggah('satu'), await unggah('dua')]
      holder.tx = denganTransaksi(tx, (jalankan) => jalankan(() => {
        throw new Error('commit gagal')
      }))
      expect((await kirim(data, [satu, dua])).status).toBe(500)
      await pastikanTidakAdaJejak(tx, data.kegiatanId)
      expect(await ada(satu.url)).toBe(true)
      expect(await ada(dua.url)).toBe(true)
    })
    diam.mockRestore()
  })

  it('daftar kegiatan PJ Kegiatan memuat fungsi dan status aktif untuk form', async () => {
    await denganMaster({}, async (tx, data) => {
      const ambil = async () => {
        const response = await kegiatanSaya({ request: new Request('http://localhost/api/users/me/ketua-tim') })
        const { kegiatan } = await response.json() as { kegiatan: Array<{ id: string }> }
        return kegiatan.find((item) => item.id === data.kegiatanId)
      }
      expect(await ambil()).toMatchObject({
        fungsi_id: data.fungsiId,
        fungsi_nama: `Uji fungsi ${data.fungsiId}`,
        is_active: true,
      })
      await tx.update(master.masterFungsi).set({ isActive: false }).where(eq(master.masterFungsi.id, data.fungsiId))
      expect(await ambil()).toMatchObject({ is_active: false })
    })
  })
})
