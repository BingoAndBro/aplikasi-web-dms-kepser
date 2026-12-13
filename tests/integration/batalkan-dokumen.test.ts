// Integration test: POST /api/dokumen/$id/batalkan pada PostgreSQL asli.
// `db` rute diarahkan ke transaksi tes yang selalu di-ROLLBACK (transaksi rute
// menjadi savepoint), jadi tidak ada baris uji yang tertinggal.
import { randomUUID } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { eq } from 'drizzle-orm'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

import { auditLog } from '#/db/schema/audit'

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

class Rollback extends Error {}

let client: ClientModule
let schema: typeof import('#/db/schema/dokumen')
let batalkan: Handler
let detail: { GET: Handler; PATCH: Handler }
let base: { fungsiId: string; kegiatanId: string; komponenId: string }

function handlers(route: unknown) {
  return (route as { options: { server: { handlers: Record<string, Handler> } } }).options.server.handlers
}

beforeAll(async () => {
  client = await import('#/db/client')
  schema = await import('#/db/schema/dokumen')
  batalkan = handlers((await import('#/routes/api/dokumen.$id.batalkan')).Route).POST
  detail = handlers((await import('#/routes/api/dokumen.$id')).Route) as typeof detail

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

async function denganDokumen(
  overrides: { lampiranUrls?: { kelengkapan_id: string; nama: string; url: string; uploaded_at?: string }[]; status?: string; revisionTarget?: string | null; jalur?: 'PENGAJUAN' | 'KETUA_TIM' },
  run: (tx: Tx, id: string) => Promise<void>,
) {
  const id = randomUUID()
  await expect(client.db.transaction(async (tx) => {
    await tx.insert(schema.dokumenTransaksi).values({
      id,
      judul: 'Uji batalkan',
      fungsiId: base.fungsiId,
      kegiatanJenisId: base.kegiatanId,
      komponenId: base.komponenId,
      status: 'NEED_REVISION',
      revisionTarget: 'USER',
      revisionNotes: 'Kuitansi belum ada.',
      lampiranUrls: [],
      tahun: 2026,
      tanggal: '2026-12-12',
      isNonMaterial: false,
      nominalRealisasi: '1000',
      createdBy: holder.userId,
      ...overrides,
    })
    holder.tx = tx
    try {
      await run(tx, id)
    } finally {
      holder.tx = null
    }
    throw new Rollback()
  })).rejects.toBeInstanceOf(Rollback)
}

function kirim(handler: Handler, method: string, id: string, body: unknown) {
  return handler({
    request: new Request(`http://localhost/api/dokumen/${id}`, {
      method,
      headers: { 'Content-Type': 'application/json', Origin: 'http://localhost' },
      body: JSON.stringify(body),
    }),
    params: { id },
  })
}

const ALASAN = { alasan: 'Salah memilih kegiatan.' }

describe('batalkan dokumen di PostgreSQL', () => {
  it.each(['PENGAJUAN', 'KETUA_TIM'] as const)('jalur %s: final, satu log, dan tidak bisa diubah lagi', async (jalur) => {
    await denganDokumen({ jalur }, async (tx, id) => {
      expect((await kirim(batalkan, 'POST', id, ALASAN)).status).toBe(200)

      const [row] = await tx.select().from(schema.dokumenTransaksi).where(eq(schema.dokumenTransaksi.id, id))
      expect(row).toMatchObject({ status: 'DIBATALKAN', revisionTarget: null, revisionNotes: null, nominalRealisasi: '1000.00' })

      expect((await kirim(batalkan, 'POST', id, ALASAN)).status).toBe(400)
      expect((await kirim(detail.PATCH, 'PATCH', id, { nominalRealisasi: 5 })).status).toBe(400)

      const log = await tx.select().from(schema.logAktivitas).where(eq(schema.logAktivitas.dokumenId, id))
      expect(log).toHaveLength(1)
      expect(log[0]).toMatchObject({ aksi: 'BATALKAN', catatan: ALASAN.alasan, userId: holder.userId })
    })
  })

  it.each([
    ['IN_PPK_VALIDATION', null],
    ['IN_PPSPM_APPROVAL', null],
    ['NEED_REVISION', 'PPK'],
    ['COMPLETED', null],
  ])('menolak saat dokumen %s target %s dan tidak mengubah apa pun', async (status, revisionTarget) => {
    await denganDokumen({ status, revisionTarget }, async (tx, id) => {
      expect((await kirim(batalkan, 'POST', id, ALASAN)).status).toBe(400)
      const [row] = await tx.select().from(schema.dokumenTransaksi).where(eq(schema.dokumenTransaksi.id, id))
      expect(row.status).toBe(status)
      expect(await tx.select().from(schema.logAktivitas).where(eq(schema.logAktivitas.dokumenId, id))).toHaveLength(0)
    })
  })

  describe('file lampiran', () => {
    const rootAsli = process.env.DMS_LOCAL_STORAGE_ROOT
    let root = ''
    const berkas = (nama: string) => path.join(root, holder.userId, nama)
    const lampiran = (nama: string) => ({
      kelengkapan_id: `user-custom-${randomUUID()}`,
      nama,
      url: `${holder.userId}/${nama}`,
      uploaded_at: '2026-12-01T00:00:00.000Z',
    })

    beforeEach(() => {
      root = mkdtempSync(path.join(tmpdir(), 'dms-batalkan-'))
      process.env.DMS_LOCAL_STORAGE_ROOT = root
      mkdirSync(path.join(root, holder.userId))
      for (const nama of ['uji-a.pdf', 'uji-b.pdf']) writeFileSync(berkas(nama), 'x')
    })
    afterEach(() => {
      if (rootAsli === undefined) delete process.env.DMS_LOCAL_STORAGE_ROOT
      else process.env.DMS_LOCAL_STORAGE_ROOT = rootAsli
      rmSync(root, { recursive: true, force: true })
    })

    it('dihapus semua; nama lampiran, penanda, dan jejak auditnya tersimpan', async () => {
      const lampiranUrls = [lampiran('uji-a.pdf'), lampiran('uji-b.pdf'), lampiran('sudah-hilang.pdf')]
      await denganDokumen({ lampiranUrls }, async (tx, id) => {
        expect((await kirim(batalkan, 'POST', id, ALASAN)).status).toBe(200)
        expect(existsSync(berkas('uji-a.pdf'))).toBe(false)
        expect(existsSync(berkas('uji-b.pdf'))).toBe(false)

        const [row] = await tx.select().from(schema.dokumenTransaksi).where(eq(schema.dokumenTransaksi.id, id))
        expect(row).toMatchObject({
          status: 'DIBATALKAN',
          lampiranUrls,
          lampiranDibersihkanAlasan: 'DOKUMEN_DIBATALKAN',
          lampiranDibersihkanBy: holder.userId,
        })
        expect(row.lampiranDibersihkanAt).not.toBeNull()
        const audit = await tx.select().from(auditLog).where(eq(auditLog.entityId, id))
        expect(audit).toMatchObject([{ aksi: 'DOKUMEN_LAMPIRAN_DIBERSIHKAN', metadataSnapshot: { jumlah_lampiran: 3 } }])
      })
    })

    it('file yang masih dipakai dokumen lain tidak ikut terhapus', async () => {
      const lampiranUrls = [lampiran('uji-a.pdf'), lampiran('uji-b.pdf')]
      await denganDokumen({ lampiranUrls }, async (tx, id) => {
        const [asal] = await tx.select().from(schema.dokumenTransaksi).where(eq(schema.dokumenTransaksi.id, id))
        await tx.insert(schema.dokumenTransaksi).values({ ...asal, id: randomUUID(), lampiranUrls: [lampiranUrls[1]] })
        expect((await kirim(batalkan, 'POST', id, ALASAN)).status).toBe(200)
        expect(existsSync(berkas('uji-a.pdf'))).toBe(false)
        expect(existsSync(berkas('uji-b.pdf'))).toBe(true)
      })
    })

    it('tidak menyentuh file bila pembatalan ditolak', async () => {
      await denganDokumen({ status: 'IN_PPK_VALIDATION', revisionTarget: null, lampiranUrls: [lampiran('uji-a.pdf')] }, async (_tx, id) => {
        expect((await kirim(batalkan, 'POST', id, ALASAN)).status).toBe(400)
        expect(existsSync(berkas('uji-a.pdf'))).toBe(true)
      })
    })
  })

  it('simpan revisi masih berjalan selama dokumen di tangan pembuat', async () => {
    await denganDokumen({}, async (tx, id) => {
      expect((await kirim(detail.PATCH, 'PATCH', id, { nominalRealisasi: 2500 })).status).toBe(200)
      const [row] = await tx.select().from(schema.dokumenTransaksi).where(eq(schema.dokumenTransaksi.id, id))
      expect(row).toMatchObject({ status: 'NEED_REVISION', nominalRealisasi: '2500.00' })
    })
  })
})
