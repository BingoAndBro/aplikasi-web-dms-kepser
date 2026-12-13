// Integration test: pengembalian dokumen PJ Kegiatan dan daftarnya pada PostgreSQL
// asli. Tes biasa berjalan di transaksi yang selalu di-ROLLBACK. Tes "bersamaan"
// butuh beberapa koneksi dan data yang ter-commit; datanya dihapus di `finally`.
import { randomUUID } from 'node:crypto'
import { eq } from 'drizzle-orm'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'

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
    roles: ['PPK', 'PPSPM', 'KEPALA_SUB_BAGIAN_UMUM'],
  }),
  hasLocalRole: (session: { roles: string[] }, role: string) => session.roles.includes(role),
}))
vi.mock('#/lib/google-drive/runner', () => ({ triggerDriveRunner: () => {} }))

type ClientModule = typeof import('#/db/client')
type Db = ClientModule['db']
type Tx = Parameters<Parameters<Db['transaction']>[0]>[0]
type Handler = (args: { request: Request; params: Record<string, string> }) => Promise<Response>
type Peran = 'ppk' | 'ppspm' | 'kasubag'

class Rollback extends Error {}

let client: ClientModule
let dokumen: typeof import('#/db/schema/dokumen')
let arsip: typeof import('#/db/schema/arsip')
let kembalikan: Record<Peran, Handler>
let daftar: Record<'ppk' | 'ppspm', Handler>
let klasifikasikan: Handler
let halaman: Record<'tervalidasi' | 'ditolak' | 'selesaiPpspm' | 'inboxKasubag' | 'detailPpk' | 'detailPpspm' | 'detailKasubag', Handler>
let base: { fungsiId: string; kegiatanId: string; komponenId: string }

function handler(route: unknown, method: string) {
  return (route as { options: { server: { handlers: Record<string, Handler> } } }).options.server.handlers[method]
}

beforeAll(async () => {
  client = await import('#/db/client')
  dokumen = await import('#/db/schema/dokumen')
  arsip = await import('#/db/schema/arsip')
  kembalikan = {
    ppk: handler((await import('#/routes/api/ppk/dokumen/$id/kembalikan-ketua-tim')).Route, 'POST'),
    ppspm: handler((await import('#/routes/api/ppspm/dokumen/$id/kembalikan-ketua-tim')).Route, 'POST'),
    kasubag: handler((await import('#/routes/api/kasubag/dokumen.$id.kembalikan-ketua-tim')).Route, 'POST'),
  }
  daftar = {
    ppk: handler((await import('#/routes/api/ppk/dokumen-ketua-tim')).Route, 'GET'),
    ppspm: handler((await import('#/routes/api/ppspm/dokumen-ketua-tim')).Route, 'GET'),
  }
  halaman = {
    tervalidasi: handler((await import('#/routes/api/ppk/tervalidasi')).Route, 'GET'),
    ditolak: handler((await import('#/routes/api/ppk/ditolak')).Route, 'GET'),
    selesaiPpspm: handler((await import('#/routes/api/ppspm/selesai')).Route, 'GET'),
    inboxKasubag: handler((await import('#/routes/api/kasubag/inbox')).Route, 'GET'),
    detailPpk: handler((await import('#/routes/api/ppk/dokumen/$id')).Route, 'GET'),
    detailPpspm: handler((await import('#/routes/api/ppspm/dokumen/$id')).Route, 'GET'),
    detailKasubag: handler((await import('#/routes/api/kasubag/dokumen.$id')).Route, 'GET'),
  }
  klasifikasikan = handler((await import('#/routes/api/kasubag/dokumen.$id.archive')).Route, 'POST')

  const komponen = await client.pool.query<{ id: string; kegiatan_id: string; fungsi_id: string }>(
    `select k.id, k.kegiatan_id, g.fungsi_id
       from master.master_komponen k join master.master_kegiatan g on g.id = k.kegiatan_id limit 1`,
  )
  const user = await client.pool.query<{ id: string }>('select id from auth.users order by created_at limit 1')
  if (!komponen.rows[0] || !user.rows[0]) throw new Error('DB tes perlu minimal 1 komponen dan 1 user.')
  base = {
    komponenId: komponen.rows[0].id,
    kegiatanId: komponen.rows[0].kegiatan_id,
    fungsiId: komponen.rows[0].fungsi_id,
  }
  holder.userId = user.rows[0].id
})

afterAll(async () => {
  await client.pool.end()
})

type IsiDokumen = { status?: string; jalur?: 'PENGAJUAN' | 'KETUA_TIM'; revisionTarget?: string | null }

async function tambahDokumen(database: Db | Tx, ubah: IsiDokumen = {}) {
  const id = randomUUID()
  await database.insert(dokumen.dokumenTransaksi).values({
    id,
    judul: 'Uji kembalikan PJ Kegiatan',
    namaDokumen: 'Uji kembalikan PJ Kegiatan',
    keteranganDetail: 'Dibayar langsung di lapangan.',
    fungsiId: base.fungsiId,
    kegiatanJenisId: base.kegiatanId,
    komponenId: base.komponenId,
    isKetuaTim: true,
    isNonMaterial: false,
    jalur: 'KETUA_TIM',
    status: 'COMPLETED',
    tahun: 2026,
    tanggal: '2026-12-01',
    nominalRealisasi: '2500000',
    createdBy: holder.userId,
    ...ubah,
  })
  return id
}

async function tambahKlasifikasi(database: Db | Tx) {
  const id = randomUUID()
  await database.insert(arsip.masterKlasifikasiArsip).values({ id, nama: `Uji klasifikasi ${id}` })
  return id
}

async function inRollback(run: (tx: Tx) => Promise<void>) {
  await expect(client.db.transaction(async (tx) => {
    holder.tx = tx
    try {
      await run(tx)
    } finally {
      holder.tx = null
    }
    throw new Rollback()
  })).rejects.toBeInstanceOf(Rollback)
}

function kirim(aksi: Handler, id: string, body: unknown) {
  return aksi({
    request: new Request('http://localhost/api/uji', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: 'http://localhost' },
      body: JSON.stringify(body),
    }),
    params: { id },
  })
}

const CATATAN = { catatan: 'Nominal tidak sesuai kuitansi.' }
const klasifikasiBody = (klasifikasiId: string) => ({ klasifikasi_id: klasifikasiId, tahun_anggaran: 2026 })

const barisDokumen = async (database: Db | Tx, id: string) =>
  (await database.select().from(dokumen.dokumenTransaksi).where(eq(dokumen.dokumenTransaksi.id, id)))[0]
const logDokumen = (database: Db | Tx, id: string) =>
  database.select().from(dokumen.logAktivitas).where(eq(dokumen.logAktivitas.dokumenId, id))
const itemBerkas = (database: Db | Tx, id: string) =>
  database.select().from(arsip.berkasArsipItem).where(eq(arsip.berkasArsipItem.dokumenId, id))

async function ambilDaftar(peran: 'ppk' | 'ppspm', tab: string, id: string) {
  const response = await daftar[peran]({ request: new Request(`http://localhost/api/uji?tab=${tab}`), params: {} })
  expect(response.status).toBe(200)
  const body = await response.json() as { dokumen: Array<Record<string, unknown> & { id: string }> }
  return body.dokumen.find((item) => item.id === id)
}

describe('kembalikan dokumen PJ Kegiatan di PostgreSQL', () => {
  it.each([
    ['ppk', 'PPK_KEMBALIKAN_KETUA_TIM', 'PPK'],
    ['ppspm', 'PPSPM_KEMBALIKAN_KETUA_TIM', 'PPSPM'],
    ['kasubag', 'KSBU_KEMBALIKAN_KETUA_TIM', 'KEPALA_SUB_BAGIAN_UMUM'],
  ] as const)('%s: dokumen kembali ke pembuat, satu log, dan pindah tab', async (peran, aksi, namaPeran) => {
    await inRollback(async (tx) => {
      const id = await tambahDokumen(tx)
      expect(await ambilDaftar('ppk', 'selesai', id)).toMatchObject({
        judul: 'Uji kembalikan PJ Kegiatan',
        nominal_realisasi: 2500000,
        keterangan: 'Dibayar langsung di lapangan.',
        sudah_diklasifikasikan: false,
        pengembalian: null,
      })

      expect((await kirim(kembalikan[peran], id, CATATAN)).status).toBe(200)
      expect(await barisDokumen(tx, id)).toMatchObject({
        status: 'NEED_REVISION',
        currentStep: null,
        revisionTarget: 'USER',
        revisionNotes: CATATAN.catatan,
        nominalRealisasi: '2500000.00',
      })
      const log = await logDokumen(tx, id)
      expect(log).toHaveLength(1)
      expect(log[0]).toMatchObject({ aksi, catatan: CATATAN.catatan, userId: holder.userId, stepUrutan: null })

      for (const pembaca of ['ppk', 'ppspm'] as const) {
        expect(await ambilDaftar(pembaca, 'selesai', id)).toBeUndefined()
        expect(await ambilDaftar(pembaca, 'dikembalikan', id)).toMatchObject({
          pengembalian: { peran: namaPeran, catatan: CATATAN.catatan },
        })
      }

      // Kedua kalinya: sudah diproses, tidak ada log tambahan.
      expect((await kirim(kembalikan[peran], id, CATATAN)).status).toBe(409)
      expect(await logDokumen(tx, id)).toHaveLength(1)
    })
  })

  it('daftar memakai pengembalian yang terbaru', async () => {
    await inRollback(async (tx) => {
      const id = await tambahDokumen(tx, { status: 'NEED_REVISION', revisionTarget: 'USER' })
      const log = (aksi: string, catatan: string, hari: string) => ({
        dokumenId: id, userId: holder.userId, aksi, catatan, timestamp: new Date(`2026-12-${hari}T00:00:00Z`),
      })
      await tx.insert(dokumen.logAktivitas).values([
        log('PPSPM_KEMBALIKAN_KETUA_TIM', 'Yang terbaru.', '05'),
        log('PPK_KEMBALIKAN_KETUA_TIM', 'Yang lama.', '02'),
      ])
      expect(await ambilDaftar('ppk', 'dikembalikan', id)).toMatchObject({
        pengembalian: { peran: 'PPSPM', catatan: 'Yang terbaru.' },
      })
    })
  })

  it('dokumen alur pengajuan tidak bisa dikembalikan lewat sini dan tidak ada di daftar', async () => {
    await inRollback(async (tx) => {
      const id = await tambahDokumen(tx, { jalur: 'PENGAJUAN' })
      for (const peran of ['ppk', 'ppspm', 'kasubag'] as const) {
        expect((await kirim(kembalikan[peran], id, CATATAN)).status).toBe(400)
      }
      expect((await kirim(kembalikan.ppk, randomUUID(), CATATAN)).status).toBe(404)
      expect((await barisDokumen(tx, id)).status).toBe('COMPLETED')
      expect(await logDokumen(tx, id)).toHaveLength(0)
      expect(await ambilDaftar('ppk', 'selesai', id)).toBeUndefined()
    })
  })

  it('409 bila sudah diklasifikasikan; tetap tampil di tab Selesai sebagai sudah diklasifikasikan', async () => {
    await inRollback(async (tx) => {
      const id = await tambahDokumen(tx)
      const klasifikasiId = await tambahKlasifikasi(tx)
      expect((await kirim(klasifikasikan, id, klasifikasiBody(klasifikasiId))).status).toBe(200)

      const response = await kirim(kembalikan.ppspm, id, CATATAN)
      expect(response.status).toBe(409)
      expect((await response.json()).error).toContain('sudah diklasifikasikan')
      expect((await barisDokumen(tx, id)).status).toBe('COMPLETED')
      expect(await logDokumen(tx, id)).toHaveLength(0)
      expect(await ambilDaftar('ppspm', 'selesai', id)).toMatchObject({ sudah_diklasifikasikan: true })
    })
  })
})

describe('halaman PPK, PPSPM, dan Kasubag untuk dokumen PJ Kegiatan', () => {
  type Baris = Record<string, unknown> & { id: string }
  async function ambil(aksi: Handler, id = '') {
    const response = await aksi({ request: new Request('http://localhost/api/uji'), params: { id } })
    return { status: response.status, body: await response.json() as Record<string, unknown> }
  }
  async function cari(aksi: Handler, id: string) {
    const { body } = await ambil(aksi)
    return ((body.dokumen ?? body.inbox) as Baris[]).find((item) => item.id === id)
  }

  it('daftar "pernah diproses" hanya memuat dokumen alur pengajuan', async () => {
    await inRollback(async (tx) => {
      const revisi = { status: 'NEED_REVISION', revisionTarget: 'USER' }
      const ketuaSelesai = await tambahDokumen(tx)
      const ketuaRevisi = await tambahDokumen(tx, revisi)
      const biasaSelesai = await tambahDokumen(tx, { jalur: 'PENGAJUAN' })
      const biasaRevisi = await tambahDokumen(tx, { jalur: 'PENGAJUAN', ...revisi })

      expect(await cari(halaman.tervalidasi, ketuaSelesai)).toBeUndefined()
      expect(await cari(halaman.selesaiPpspm, ketuaSelesai)).toBeUndefined()
      expect(await cari(halaman.ditolak, ketuaRevisi)).toBeUndefined()
      expect(await cari(halaman.tervalidasi, biasaSelesai)).toBeDefined()
      expect(await cari(halaman.selesaiPpspm, biasaSelesai)).toBeDefined()
      expect(await cari(halaman.ditolak, biasaRevisi)).toBeDefined()
    })
  })

  it('antrean klasifikasi: tanggal selesai dari kirim ulang terakhir, hilang selama dikembalikan', async () => {
    await inRollback(async (tx) => {
      const id = await tambahDokumen(tx)
      const biasa = await tambahDokumen(tx, { jalur: 'PENGAJUAN' })
      const log = (dokumenId: string, aksi: string, hari: string) => ({
        dokumenId, userId: holder.userId, aksi, timestamp: new Date(`2026-12-${hari}T00:00:00Z`),
      })
      await tx.insert(dokumen.logAktivitas).values([
        log(id, 'RESUBMIT_KETUA_TIM', '08'),
        log(id, 'TAMBAH_KETUA_TIM', '01'),
        log(biasa, 'PPSPM_APPROVE', '03'),
      ])
      expect(await cari(halaman.inboxKasubag, id)).toMatchObject({
        jalur: 'KETUA_TIM', selesai_at: '2026-12-08T00:00:00.000Z',
      })
      expect(await cari(halaman.inboxKasubag, biasa)).toMatchObject({
        jalur: 'PENGAJUAN', selesai_at: '2026-12-03T00:00:00.000Z',
      })
      expect((await ambil(halaman.detailKasubag, id)).body).toMatchObject({
        dokumen: {
          jalur: 'KETUA_TIM',
          keterangan_detail: 'Dibayar langsung di lapangan.',
          ditambahkan_oleh: expect.any(String),
          selesai_at: '2026-12-08T00:00:00.000Z',
          is_archived: false,
        },
        ppspm_approve: null,
      })

      expect((await kirim(kembalikan.ppk, id, CATATAN)).status).toBe(200)
      expect(await cari(halaman.inboxKasubag, id)).toBeUndefined()
      expect(await ambil(halaman.detailKasubag, id)).toEqual({
        status: 400, body: { error: 'Dokumen sudah dikembalikan ke PJ Kegiatan' },
      })
    })
  })

  it('detail PPK dan PPSPM: material, penambah, komponen, klasifikasi, dan pengembali', async () => {
    await inRollback(async (tx) => {
      const id = await tambahDokumen(tx)
      const dikembalikan = await tambahDokumen(tx)
      const biasa = await tambahDokumen(tx, { jalur: 'PENGAJUAN' })
      expect((await kirim(klasifikasikan, id, klasifikasiBody(await tambahKlasifikasi(tx)))).status).toBe(200)
      expect((await kirim(kembalikan.kasubag, dikembalikan, CATATAN)).status).toBe(200)

      for (const detail of [halaman.detailPpk, halaman.detailPpspm]) {
        expect((await ambil(detail, id)).body.dokumen).toMatchObject({
          is_non_material: false,
          nama_dokumen: 'Uji kembalikan PJ Kegiatan',
          komponen_nama: expect.any(String),
          ditambahkan_oleh: expect.any(String),
          sudah_diklasifikasikan: true,
          pengembalian: null,
        })
        expect((await ambil(detail, dikembalikan)).body.dokumen).toMatchObject({
          status: 'NEED_REVISION',
          sudah_diklasifikasikan: false,
          pengembalian: { peran: 'KEPALA_SUB_BAGIAN_UMUM', catatan: CATATAN.catatan },
        })
        expect((await ambil(detail, biasa)).body.dokumen).not.toHaveProperty('sudah_diklasifikasikan')
      }
    })
  })
})

describe('pengembalian dan klasifikasi bersamaan', () => {
  // Koneksi ketiga memegang kunci baris dokumen sampai kedua aksi mengantre, jadi
  // urutannya pasti: yang lebih dulu mengantre menang.
  it.each(['kembalikan', 'klasifikasikan'] as const)('%s lebih dulu: hanya satu yang berhasil', async (pertama) => {
    const id = await tambahDokumen(client.db)
    let klasifikasiId: string | null = null
    const penahan = await client.pool.connect()
    try {
      const klasifikasi = await tambahKlasifikasi(client.db)
      klasifikasiId = klasifikasi
      const { rows: [{ pid }] } = await penahan.query<{ pid: number }>('select pg_backend_pid() as pid')
      await penahan.query('BEGIN')
      await penahan.query('select 1 from dokumen.dokumen_transaksi where id = $1 for update', [id])

      const tungguAntrean = (jumlah: number) => vi.waitFor(async () => {
        const { rowCount } = await client.pool.query(
          `with recursive antre(pid) as (
             select pid from pg_stat_activity where $1 = any(pg_blocking_pids(pid))
             union select a.pid from pg_stat_activity a join antre on antre.pid = any(pg_blocking_pids(a.pid))
           ) select pid from antre`,
          [pid],
        )
        expect(rowCount).toBe(jumlah)
      }, { timeout: 4000, interval: 25 })

      const aksi = {
        kembalikan: () => kirim(kembalikan.ppk, id, CATATAN),
        klasifikasikan: () => kirim(klasifikasikan, id, klasifikasiBody(klasifikasi)),
      }
      const kedua = pertama === 'kembalikan' ? 'klasifikasikan' : 'kembalikan'
      const hasilPertama = aksi[pertama]()
      await tungguAntrean(1)
      const hasilKedua = aksi[kedua]()
      await tungguAntrean(2)
      await penahan.query('COMMIT')

      expect((await hasilPertama).status).toBe(200)
      expect((await hasilKedua).status).toBe(409)

      const dikembalikan = pertama === 'kembalikan'
      expect((await barisDokumen(client.db, id)).status).toBe(dikembalikan ? 'NEED_REVISION' : 'COMPLETED')
      expect(await logDokumen(client.db, id)).toHaveLength(dikembalikan ? 1 : 0)
      expect(await itemBerkas(client.db, id)).toHaveLength(dikembalikan ? 0 : 1)
    } finally {
      await penahan.query('ROLLBACK').catch(() => undefined)
      penahan.release()
      if (klasifikasiId) {
        const berkas = 'select id from arsip.berkas_arsip where klasifikasi_id = $1'
        await client.pool.query(`delete from arsip.berkas_arsip_activity where berkas_id in (${berkas})`, [klasifikasiId])
        await client.pool.query(`delete from arsip.berkas_arsip_item where berkas_id in (${berkas})`, [klasifikasiId])
        await client.pool.query('delete from arsip.berkas_arsip where klasifikasi_id = $1', [klasifikasiId])
        await client.pool.query('delete from arsip.master_klasifikasi_arsip where id = $1', [klasifikasiId])
      }
      await client.pool.query('delete from dokumen.dokumen_transaksi where id = $1', [id])
    }
  })
})
