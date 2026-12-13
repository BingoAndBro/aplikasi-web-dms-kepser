// Integration test: migrasi 0024 dan 0027 membentuk tabel Google Drive di skema
// app (akun, antrean, tautan, dan arsip), dengan constraint yang menjadi jaring pengaman
// balapan. Menyambung ke PostgreSQL ASLI karena yang diuji adalah partial
// unique index dan CHECK di database, hal yang tidak bisa dibuktikan oleh tes
// unit dengan `db` tiruan.
//
// Prasyarat dan cara jalan: lihat dokumen-transaksi-permintaan-fk.test.ts
// (`pnpm test:integration`, Postgres lokal + migrasi + seed). Semua data uji
// dibuat di dalam transaksi yang selalu di-ROLLBACK.

import { randomBytes, randomUUID } from 'node:crypto'
import { eq, sql } from 'drizzle-orm'
import { getTableConfig, type PgTable } from 'drizzle-orm/pg-core'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

if (!process.env.DATABASE_URL) {
  process.loadEnvFile('.env')
}

type ClientModule = typeof import('#/db/client')
type AppSchema = typeof import('#/db/schema/app')
type Tx = Parameters<Parameters<ClientModule['db']['transaction']>[0]>[0]

let client: ClientModule
let app: AppSchema
let userId: string

class Rollback extends Error {}

beforeAll(async () => {
  client = await import('#/db/client')
  app = await import('#/db/schema/app')
  const user = await client.pool.query<{ id: string }>('select id from auth.users limit 1')
  if (!user.rows[0]) {
    throw new Error('DB tes perlu minimal 1 user (jalankan seed, lihat sections/index.md).')
  }
  userId = user.rows[0].id
})

afterAll(async () => {
  await client?.pool.end()
})

async function inRollback(run: (tx: Tx) => Promise<void>) {
  await expect(client.db.transaction(async (tx) => {
    await run(tx)
    throw new Rollback()
  })).rejects.toBeInstanceOf(Rollback)
}

function pgErrorOf(error: unknown): { code?: string; constraint?: string } {
  const e = error as { code?: string; constraint?: string; cause?: { code?: string; constraint?: string } }
  return e.cause?.code ? e.cause : e
}

/** Jalankan `run` di savepoint dan pastikan PostgreSQL menolaknya dengan kode tertentu. */
async function expectPgError(tx: Tx, code: string, constraint: string, run: (sp: Tx) => Promise<unknown>) {
  let caught: unknown
  try {
    await tx.transaction(async (sp) => {
      await run(sp)
    })
  } catch (error) {
    caught = error
  }
  expect(caught, `diharapkan galat ${code} (${constraint})`).toBeDefined()
  expect(pgErrorOf(caught)).toMatchObject({ code, constraint })
}

async function insertAkun(tx: Tx, values: { email?: string; status: 'AKTIF' | 'NONAKTIF' | 'DIPUTUS' }) {
  const [row] = await tx.insert(app.googleDriveAkun).values({
    email: values.email ?? `uji-${randomUUID()}@example.test`,
    status: values.status,
    dihubungkanOleh: userId,
  }).returning({ id: app.googleDriveAkun.id })
  return row.id
}

function tautanValues(overrides: Partial<typeof import('#/db/schema/app').laporanTautan.$inferInsert> = {}) {
  return {
    token: randomBytes(24).toString('base64url'),
    sumber: 'LAPORAN_KEGIATAN' as const,
    judul: 'Uji skema Drive',
    createdBy: userId,
    ...overrides,
  }
}

async function insertDriveTautan(tx: Tx, akunId: string) {
  const [row] = await tx.insert(app.laporanTautan).values(tautanValues({
    akses: 'DRIVE',
    driveAkunId: akunId,
    driveStatus: 'MENUNGGU',
  })).returning({ id: app.laporanTautan.id })
  return row.id
}

function fileValues(tautanId: string, kunci = `DOKUMEN:${randomUUID()}:0`) {
  return {
    tautanId,
    sumber: 'DOKUMEN' as const,
    dokumenId: randomUUID(),
    lampiranIndex: 0,
    kunciLampiran: kunci,
    namaFile: 'Lampiran.pdf',
    labelDokumen: 'Dokumen Uji',
    urutan: 1,
    contentType: 'application/pdf',
  }
}

describe('struktur migrasi 0024 dan 0027', () => {
  it.each([
    ['google_drive_akun', () => app.googleDriveAkun],
    ['laporan_tautan_drive_file', () => app.laporanTautanDriveFile],
    ['drive_job', () => app.driveJob],
    ['laporan_tautan', () => app.laporanTautan],
    ['drive_folder', () => app.driveFolder],
    ['drive_arsip_dokumen', () => app.driveArsipDokumen],
    ['drive_arsip_file', () => app.driveArsipFile],
    ['drive_izin', () => app.driveIzin],
    ['drive_akses_pegawai', () => app.driveAksesPegawai],
    ['laporan_tautan_item', () => app.laporanTautanItem],
    ['laporan_tautan_email', () => app.laporanTautanEmail],
  ] as const)('kolom app.%s sama persis dengan skema Drizzle (nama, wajib isi, punya bawaan)', async (tableName, table) => {
    const result = await client.pool.query<{ nama: string; wajib: boolean; bawaan: boolean }>(
      `select column_name as nama, is_nullable = 'NO' as wajib, column_default is not null as bawaan
         from information_schema.columns
        where table_schema = 'app' and table_name = $1
        order by column_name`,
      [tableName],
    )
    const expected = getTableConfig(table() as PgTable).columns
      .map((c) => ({ nama: c.name, wajib: c.notNull, bawaan: c.hasDefault }))
      .sort((a, b) => (a.nama < b.nama ? -1 : 1))
    expect(result.rows).toEqual(expected)
  })

  it('semua index, unique, FK, dan CHECK Drizzle ada di database', async () => {
    const expectedConstraints: string[] = []
    const expectedIndexes: string[] = []
    for (const table of [
      app.googleDriveAkun, app.laporanTautanDriveFile, app.driveJob, app.laporanTautan, app.driveFolder, app.driveArsipDokumen,
      app.driveArsipFile, app.driveIzin, app.driveAksesPegawai, app.laporanTautanItem, app.laporanTautanEmail,
    ]) {
      const config = getTableConfig(table as PgTable)
      expectedIndexes.push(...config.indexes.map((i) => i.config.name!))
      expectedConstraints.push(
        ...config.uniqueConstraints.map((u) => u.getName()!),
        ...config.foreignKeys.map((f) => f.getName()),
        ...config.checks.map((c) => c.name),
      )
    }

    const constraints = await client.pool.query<{ conname: string }>(
      `select conname from pg_constraint c
         join pg_namespace n on n.oid = c.connamespace
        where n.nspname = 'app'`,
    )
    const indexes = await client.pool.query<{ indexname: string; indexdef: string }>(
      `select indexname, indexdef from pg_indexes where schemaname = 'app'`,
    )
    expect(constraints.rows.map((r) => r.conname)).toEqual(expect.arrayContaining(expectedConstraints))
    expect(indexes.rows.map((r) => r.indexname)).toEqual(expect.arrayContaining(expectedIndexes))

    const def = (name: string) => indexes.rows.find((r) => r.indexname === name)?.indexdef ?? ''
    expect(def('google_drive_akun_satu_aktif')).toMatch(/UNIQUE INDEX .*WHERE \(status = 'AKTIF'::text\)/)
    expect(def('google_drive_akun_email_belum_diputus')).toMatch(/UNIQUE INDEX .*WHERE \(status <> 'DIPUTUS'::text\)/)
    expect(def('laporan_tautan_email_satu_aktif')).toMatch(/UNIQUE INDEX .*\(tautan_id, email\) WHERE \(dicabut_pada IS NULL\)/)
    expect(def('drive_akses_pegawai_email_unique')).toMatch(/UNIQUE INDEX .*\(lower\(email\)\)/)
    expect(def('drive_job_satu_menunggu')).toMatch(/UNIQUE INDEX .*\(akun_id, jenis, target_id\) WHERE \(status = 'MENUNGGU'::text\)/)
  })
})

describe('app.google_drive_akun', () => {
  it('boleh dua akun NONAKTIF; email sama boleh sekali DIPUTUS dan sekali AKTIF', async () => {
    await inRollback(async (tx) => {
      await insertAkun(tx, { status: 'NONAKTIF' })
      await insertAkun(tx, { status: 'NONAKTIF' })
      const email = `ulang-${randomUUID()}@example.test`
      await insertAkun(tx, { email, status: 'DIPUTUS' })
      await insertAkun(tx, { email, status: 'AKTIF' })
    })
  })

  it('menolak akun AKTIF kedua (23505)', async () => {
    await inRollback(async (tx) => {
      // DB tes mungkin sudah punya akun AKTIF dari tes lain; nonaktifkan dulu di dalam transaksi ini.
      await tx.update(app.googleDriveAkun)
        .set({ status: 'NONAKTIF' })
        .where(eq(app.googleDriveAkun.status, 'AKTIF'))
      await insertAkun(tx, { status: 'AKTIF' })
      await expectPgError(tx, '23505', 'google_drive_akun_satu_aktif', (sp) => insertAkun(sp, { status: 'AKTIF' }))
    })
  })

  it('menolak dua akun belum DIPUTUS dengan email sama (23505)', async () => {
    await inRollback(async (tx) => {
      const email = `kembar-${randomUUID()}@example.test`
      await insertAkun(tx, { email, status: 'NONAKTIF' })
      await expectPgError(
        tx,
        '23505',
        'google_drive_akun_email_belum_diputus',
        (sp) => insertAkun(sp, { email, status: 'NONAKTIF' }),
      )
    })
  })

  it('menolak status di luar daftar (23514)', async () => {
    await inRollback(async (tx) => {
      await expectPgError(
        tx,
        '23514',
        'google_drive_akun_status_check',
        (sp) => insertAkun(sp, { status: 'LAINNYA' as never }),
      )
    })
  })
})

describe('app.laporan_tautan akses DRIVE', () => {
  it('tautan LOGIN lama tanpa kolom drive tetap bisa dibuat, drive_dokumen_dilewati bawaan []', async () => {
    await inRollback(async (tx) => {
      const [row] = await tx.insert(app.laporanTautan).values(tautanValues()).returning()
      expect(row).toMatchObject({ akses: 'LOGIN', driveAkunId: null, driveStatus: null, driveDokumenDilewati: [] })
    })
  })

  it('tautan DRIVE dengan drive_akun_id dan drive_status bisa dibuat', async () => {
    await inRollback(async (tx) => {
      const akunId = await insertAkun(tx, { status: 'NONAKTIF' })
      const tautanId = await insertDriveTautan(tx, akunId)
      expect(tautanId).toBeTruthy()
    })
  })

  it('menolak DRIVE tanpa drive_akun_id dan LOGIN dengan drive_status (23514)', async () => {
    await inRollback(async (tx) => {
      const akunId = await insertAkun(tx, { status: 'NONAKTIF' })
      await expectPgError(tx, '23514', 'laporan_tautan_drive_check', (sp) => sp.insert(app.laporanTautan)
        .values(tautanValues({ akses: 'DRIVE', driveStatus: 'MENUNGGU' })))
      await expectPgError(tx, '23514', 'laporan_tautan_drive_check', (sp) => sp.insert(app.laporanTautan)
        .values(tautanValues({ akses: 'DRIVE', driveAkunId: akunId })))
      await expectPgError(tx, '23514', 'laporan_tautan_drive_check', (sp) => sp.insert(app.laporanTautan)
        .values(tautanValues({ akses: 'LOGIN', driveStatus: 'MENUNGGU', driveAkunId: akunId })))
    })
  })

  it('menolak akses dan drive_status di luar daftar (23514)', async () => {
    await inRollback(async (tx) => {
      const akunId = await insertAkun(tx, { status: 'NONAKTIF' })
      await expectPgError(tx, '23514', 'laporan_tautan_akses_check', (sp) => sp.insert(app.laporanTautan)
        .values(tautanValues({ akses: 'LAINNYA' as never })))
      await expectPgError(tx, '23514', 'laporan_tautan_drive_status_check', (sp) => sp.insert(app.laporanTautan)
        .values(tautanValues({ akses: 'DRIVE', driveAkunId: akunId, driveStatus: 'LAINNYA' as never })))
    })
  })

  it('akun yang masih dipakai tautan tidak bisa dihapus (FK restrict, 23503)', async () => {
    await inRollback(async (tx) => {
      const akunId = await insertAkun(tx, { status: 'NONAKTIF' })
      await insertDriveTautan(tx, akunId)
      await expectPgError(
        tx,
        '23503',
        'laporan_tautan_drive_akun_id_google_drive_akun_id_fk',
        (sp) => sp.execute(sql`delete from app.google_drive_akun where id = ${akunId}`),
      )
    })
  })
})

describe('app.laporan_tautan_drive_file', () => {
  it('menerima dokumen_id yang tidak ada di dokumen_transaksi (tanpa FK) dan status bawaan MENUNGGU', async () => {
    await inRollback(async (tx) => {
      const tautanId = await insertDriveTautan(tx, await insertAkun(tx, { status: 'NONAKTIF' }))
      const [row] = await tx.insert(app.laporanTautanDriveFile).values(fileValues(tautanId)).returning()
      expect(row.status).toBe('MENUNGGU')
      await tx.insert(app.laporanTautanDriveFile).values({
        tautanId,
        sumber: 'MANUAL_ARSIP',
        manualArsipId: randomUUID(),
        attachmentId: randomUUID(),
        kunciLampiran: `MANUAL:${randomUUID()}:${randomUUID()}`,
        namaFile: 'Manual.pdf',
        labelDokumen: 'Dokumen Tambahan',
        urutan: 2,
        contentType: 'application/pdf',
      })
    })
  })

  it('menolak baris kembar (tautan_id, kunci_lampiran) (23505)', async () => {
    await inRollback(async (tx) => {
      const tautanId = await insertDriveTautan(tx, await insertAkun(tx, { status: 'NONAKTIF' }))
      const kunci = `DOKUMEN:${randomUUID()}:0`
      await tx.insert(app.laporanTautanDriveFile).values(fileValues(tautanId, kunci))
      await expectPgError(
        tx,
        '23505',
        'laporan_tautan_drive_file_kunci_unique',
        (sp) => sp.insert(app.laporanTautanDriveFile).values(fileValues(tautanId, kunci)),
      )
    })
  })

  it('menolak sumber DOKUMEN tanpa lampiran_index dan MANUAL_ARSIP tanpa attachment_id (23514)', async () => {
    await inRollback(async (tx) => {
      const tautanId = await insertDriveTautan(tx, await insertAkun(tx, { status: 'NONAKTIF' }))
      await expectPgError(tx, '23514', 'laporan_tautan_drive_file_sumber_kolom_check', (sp) => sp
        .insert(app.laporanTautanDriveFile)
        .values({ ...fileValues(tautanId), lampiranIndex: null }))
      await expectPgError(tx, '23514', 'laporan_tautan_drive_file_sumber_kolom_check', (sp) => sp
        .insert(app.laporanTautanDriveFile)
        .values({ ...fileValues(tautanId), sumber: 'MANUAL_ARSIP', manualArsipId: randomUUID() }))
    })
  })

  it('menolak status dan keterangan_hapus di luar daftar (23514)', async () => {
    await inRollback(async (tx) => {
      const tautanId = await insertDriveTautan(tx, await insertAkun(tx, { status: 'NONAKTIF' }))
      await expectPgError(tx, '23514', 'laporan_tautan_drive_file_status_check', (sp) => sp
        .insert(app.laporanTautanDriveFile)
        .values({ ...fileValues(tautanId), status: 'LAINNYA' as never }))
      await expectPgError(tx, '23514', 'laporan_tautan_drive_file_keterangan_hapus_check', (sp) => sp
        .insert(app.laporanTautanDriveFile)
        .values({ ...fileValues(tautanId), keteranganHapus: 'LAINNYA' as never }))
    })
  })
})

describe('app.drive_job', () => {
  async function insertJob(
    tx: Tx,
    values: { akunId: string; targetId: string; status: 'MENUNGGU' | 'SELESAI'; jenis?: 'SINKRON_TAUTAN' },
  ) {
    await tx.insert(app.driveJob).values({
      jenis: values.jenis ?? 'SINKRON_TAUTAN',
      akunId: values.akunId,
      targetId: values.targetId,
      prioritas: 10,
      status: values.status,
    })
  }

  it('satu MENUNGGU + satu SELESAI untuk (akun, jenis, target) yang sama diterima', async () => {
    await inRollback(async (tx) => {
      const akunId = await insertAkun(tx, { status: 'NONAKTIF' })
      const targetId = randomUUID()
      await insertJob(tx, { akunId, targetId, status: 'SELESAI' })
      await insertJob(tx, { akunId, targetId, status: 'MENUNGGU' })
      await insertJob(tx, { akunId: await insertAkun(tx, { status: 'NONAKTIF' }), targetId, status: 'MENUNGGU' })
      await tx.insert(app.driveJob).values({ jenis: 'HAPUS_TAUTAN', akunId, targetId, prioritas: 0, status: 'MENUNGGU' })
    })
  })

  it('menolak dua job MENUNGGU dengan (akun, jenis, target) sama (23505)', async () => {
    await inRollback(async (tx) => {
      const akunId = await insertAkun(tx, { status: 'NONAKTIF' })
      const targetId = randomUUID()
      await insertJob(tx, { akunId, targetId, status: 'MENUNGGU' })
      await expectPgError(
        tx,
        '23505',
        'drive_job_satu_menunggu',
        (sp) => insertJob(sp, { akunId, targetId, status: 'MENUNGGU' }),
      )
    })
  })

  it('menolak jenis, status, dan galat_kategori di luar daftar (23514)', async () => {
    await inRollback(async (tx) => {
      const akunId = await insertAkun(tx, { status: 'NONAKTIF' })
      const targetId = randomUUID()
      const base = { akunId, targetId, prioritas: 10 }
      await expectPgError(tx, '23514', 'drive_job_jenis_check', (sp) => sp.insert(app.driveJob)
        .values({ ...base, jenis: 'LAINNYA' as never, status: 'MENUNGGU' }))
      await expectPgError(tx, '23514', 'drive_job_status_check', (sp) => sp.insert(app.driveJob)
        .values({ ...base, jenis: 'SINKRON_TAUTAN', status: 'LAINNYA' as never }))
      await expectPgError(tx, '23514', 'drive_job_galat_kategori_check', (sp) => sp.insert(app.driveJob)
        .values({ ...base, jenis: 'SINKRON_TAUTAN', status: 'GAGAL', galatKategori: 'LAINNYA' as never }))
    })
  })
})

describe('arsip di Google Drive (0027)', () => {
  async function insertFolder(tx: Tx, akunId: string, kunci: string, indukId: string | null = null) {
    const [row] = await tx.insert(app.driveFolder).values({ akunId, kunci, indukId, nama: 'Uji' }).returning()
    return row
  }
  async function insertArsip(tx: Tx, akunId: string, folderId: string | null = null, sumberId: string = randomUUID()) {
    const [row] = await tx.insert(app.driveArsipDokumen)
      .values({ akunId, sumber: 'DOKUMEN', sumberId, folderId }).returning()
    return row
  }

  it('satu folder per (akun, kunci), dan satu arsip per (akun, dokumen); dokumen tidak perlu ada', async () => {
    await inRollback(async (tx) => {
      const akunId = await insertAkun(tx, { status: 'NONAKTIF' })
      const akunLain = await insertAkun(tx, { status: 'NONAKTIF' })
      await insertFolder(tx, akunId, 'ARSIP')
      await insertFolder(tx, akunLain, 'ARSIP')
      await expectPgError(tx, '23505', 'drive_folder_akun_id_kunci_unique', (sp) => insertFolder(sp, akunId, 'ARSIP'))

      const arsip = await insertArsip(tx, akunId)
      expect(arsip).toMatchObject({ status: 'MENUNGGU', alasanHapus: null })
      await insertArsip(tx, akunLain, null, arsip.sumberId)
      await expectPgError(tx, '23505', 'drive_arsip_dokumen_sumber_unique', (sp) => insertArsip(sp, akunId, null, arsip.sumberId))
    })
  })

  it('menghapus folder menghapus izinnya dan melepas dokumen arsip, tetapi ditolak selama masih punya isi', async () => {
    await inRollback(async (tx) => {
      const akunId = await insertAkun(tx, { status: 'NONAKTIF' })
      const induk = await insertFolder(tx, akunId, 'ARSIP')
      const anak = await insertFolder(tx, akunId, 'DOK:uji', induk.id)
      const arsip = await insertArsip(tx, akunId, anak.id)
      await tx.insert(app.driveIzin).values({ folderId: anak.id, email: 'pegawai@example.test', userId })

      await expectPgError(tx, '23503', 'drive_folder_induk_id_drive_folder_id_fk', (sp) => sp
        .delete(app.driveFolder).where(eq(app.driveFolder.id, induk.id)))

      await tx.delete(app.driveFolder).where(eq(app.driveFolder.id, anak.id))
      expect(await tx.select().from(app.driveIzin).where(eq(app.driveIzin.folderId, anak.id))).toEqual([])
      const [sisa] = await tx.select().from(app.driveArsipDokumen).where(eq(app.driveArsipDokumen.id, arsip.id))
      expect(sisa.folderId).toBeNull()
    })
  })

  it('email izin huruf kecil dan unik per folder; email pegawai unik tanpa membedakan huruf', async () => {
    await inRollback(async (tx) => {
      const { id: folderId } = await insertFolder(tx, await insertAkun(tx, { status: 'NONAKTIF' }), 'ARSIP')
      const izin = (sp: Tx, email: string) => sp.insert(app.driveIzin).values({ folderId, email })
      await izin(tx, 'a@example.test')
      await expectPgError(tx, '23505', 'drive_izin_folder_id_email_unique', (sp) => izin(sp, 'a@example.test'))
      await expectPgError(tx, '23514', 'drive_izin_email_check', (sp) => izin(sp, 'A@Example.test'))

      const pengguna = await tx.execute<{ id: string }>(sql`select id from auth.users limit 2`)
      expect(pengguna.rows).toHaveLength(2)
      await tx.insert(app.driveAksesPegawai).values({ userId: pengguna.rows[0].id, email: 'sama@example.test' })
      await expectPgError(tx, '23505', 'drive_akses_pegawai_email_unique', (sp) => sp.insert(app.driveAksesPegawai)
        .values({ userId: pengguna.rows[1].id, email: 'SAMA@example.test' }))
    })
  })

  it('email tautan: satu yang aktif, dan boleh ditambahkan lagi setelah dicabut', async () => {
    await inRollback(async (tx) => {
      const tautanId = await insertDriveTautan(tx, await insertAkun(tx, { status: 'NONAKTIF' }))
      const tambah = (sp: Tx) => sp.insert(app.laporanTautanEmail)
        .values({ tautanId, email: 'tamu@example.test', ditambahkanOleh: userId })
      await tambah(tx)
      await expectPgError(tx, '23505', 'laporan_tautan_email_satu_aktif', tambah)
      await tx.update(app.laporanTautanEmail).set({ dicabutPada: new Date(), dicabutOleh: userId })
        .where(eq(app.laporanTautanEmail.tautanId, tautanId))
      await tambah(tx)
    })
  })
})

describe('audit.audit_log menerima entity type dan aksi Drive', () => {
  it('insert DRIVE_AKUN_DIHUBUNGKAN untuk GOOGLE_DRIVE_AKUN dan DRIVE_TAUTAN_SIAP untuk LAPORAN_TAUTAN tanpa aktor, beserta entity type dan aksi 0027', async () => {
    const audit = await import('#/db/schema/audit')
    await inRollback(async (tx) => {
      await tx.insert(audit.auditLog).values([
        { entityType: 'GOOGLE_DRIVE_AKUN', entityId: randomUUID(), aksi: 'DRIVE_AKUN_DIHUBUNGKAN', actorUserId: userId },
        { entityType: 'LAPORAN_TAUTAN', entityId: randomUUID(), aksi: 'DRIVE_TAUTAN_SIAP', actorUserId: null },
        { entityType: 'DOKUMEN', entityId: randomUUID(), aksi: 'DRIVE_ARSIP_DIHAPUS', actorUserId: null },
        { entityType: 'PENGGUNA', entityId: userId, aksi: 'EMAIL_DRIVE_DIUBAH', actorUserId: userId },
      ])
    })
  })
})
