// Server-only module. Do not import from client components.
//
// Antrean kerja Google Drive (app.drive_job). Enqueue berjalan di transaksi
// pemanggil supaya job lahir bersama perubahan pemicunya; klaim memakai
// `FOR UPDATE OF j SKIP LOCKED` sehingga dua runner tidak pernah memproses job
// yang sama. Setiap perubahan status bersyarat pada status lama (PROSES).
// Waktu selalu dikirim sebagai parameter (bukan now() SQL) agar tes
// deterministik. `db` dimuat malas seperti pembersihan-service.ts sehingga
// fungsi murni bisa dites tanpa DATABASE_URL.
import { and, eq, sql } from 'drizzle-orm'
import type { db as Database } from '#/db/client'
import {
  driveJob,
  type DriveGalatKategori,
  type DriveJob,
  type DriveJobJenis,
  type DriveJobStatus,
} from '#/db/schema/app/drive-job'

export type { DriveJob }

/** Executor Drizzle: `db`, transaksi Drizzle, atau `drizzle(poolClient)`. */
export type DriveJobExecutor = Pick<typeof Database, 'select' | 'insert' | 'update' | 'execute'>

/** Kunci transaksi PostgreSQL: satu klaim dalam satu waktu. */
const KUNCI_KLAIM = sql`pg_advisory_xact_lock(hashtext('app.drive_job:klaim'))`

/**
 * Prioritas bawaan (angka kecil lebih dulu). Pemanggil boleh memberi nilai lain, mis. 0 untuk
 * perubahan yang menghapus dan 40 untuk pengisian dokumen lama.
 */
export const DRIVE_JOB_PRIORITAS: Record<DriveJobJenis, number> = {
  HAPUS_TAUTAN: 0,
  HAPUS_FILE: 0,
  SINKRON_IZIN: 5,
  SINKRON_DOKUMEN: 10,
  SINKRON_TAUTAN: 15,
  SINKRON_FOLDER: 20,
  PERIKSA_ARSIP: 30,
}

const MENIT = 60_000
const JAM = 60 * MENIT

/** Jeda sebelum percobaan ulang ke-1..8 untuk galat SEMENTARA (SPEC 11.2). */
export const DRIVE_JOB_JEDA_MS = [MENIT, 5 * MENIT, 15 * MENIT, JAM, 3 * JAM, 6 * JAM, 12 * JAM, 24 * JAM] as const
/** 8 percobaan ulang setelah percobaan pertama (D11); kegagalan berikutnya GAGAL. */
export const DRIVE_JOB_MAKS_PERCOBAAN_ULANG = 8
/** Job PROSES yang dikunci lebih lama dari ini dianggap ditinggal runner yang mati. */
export const DRIVE_JOB_KUNCI_MACET_MS = 15 * MENIT
export const DRIVE_JOB_PESAN_MAKS = 200

export type RetrySchedule =
  | { status: 'MENUNGGU'; percobaan: number; jadwalBerikut: Date }
  | { status: 'GAGAL'; percobaan: number }

export function computeRetrySchedule({ percobaan, now }: { percobaan: number; now: Date }): RetrySchedule {
  const ke = percobaan + 1
  if (ke > DRIVE_JOB_MAKS_PERCOBAAN_ULANG) return { status: 'GAGAL', percobaan: ke }
  return { status: 'MENUNGGU', percobaan: ke, jadwalBerikut: new Date(now.getTime() + DRIVE_JOB_JEDA_MS[ke - 1]) }
}

export function truncateGalatPesan(pesan: string): string {
  return Array.from(pesan).slice(0, DRIVE_JOB_PESAN_MAKS).join('')
}

async function getDatabase(): Promise<typeof Database> {
  const client = await import('#/db/client')
  return client.db
}

type DriveJobSqlRow = {
  id: string
  jenis: DriveJobJenis
  akun_id: string
  target_id: string
  prioritas: number
  status: DriveJobStatus
  percobaan: number
  jadwal_berikut: Date
  dikunci_pada: Date | null
  galat_kategori: DriveGalatKategori | null
  galat_pesan: string | null
  dibuat_pada: Date
  selesai_pada: Date | null
}

function toDate(value: Date | string): Date
function toDate(value: Date | string | null): Date | null
function toDate(value: Date | string | null): Date | null {
  if (value === null) return null
  return value instanceof Date ? value : new Date(value)
}

function fromSqlRow(row: DriveJobSqlRow): DriveJob {
  return {
    id: row.id,
    jenis: row.jenis,
    akunId: row.akun_id,
    targetId: row.target_id,
    prioritas: row.prioritas,
    status: row.status,
    percobaan: row.percobaan,
    jadwalBerikut: toDate(row.jadwal_berikut),
    dikunciPada: toDate(row.dikunci_pada),
    galatKategori: row.galat_kategori,
    galatPesan: row.galat_pesan,
    dibuatPada: toDate(row.dibuat_pada),
    selesaiPada: toDate(row.selesai_pada),
  }
}

/**
 * Tambah job MENUNGGU di transaksi pemanggil, dijadwalkan `jadwal` (bawaan: sekarang). Bila
 * (akun, jenis, target) sudah punya job MENUNGGU, tidak ada baris baru: jadwal dan
 * prioritasnya mengambil yang lebih awal.
 */
export async function enqueueDriveJob(
  tx: Pick<DriveJobExecutor, 'insert'>,
  input: { jenis: DriveJobJenis; akunId: string; targetId: string; now: Date; jadwal?: Date; prioritas?: number },
): Promise<string> {
  const [row] = await tx
    .insert(driveJob)
    .values({
      jenis: input.jenis,
      akunId: input.akunId,
      targetId: input.targetId,
      prioritas: input.prioritas ?? DRIVE_JOB_PRIORITAS[input.jenis],
      status: 'MENUNGGU',
      jadwalBerikut: input.jadwal ?? input.now,
      dibuatPada: input.now,
    })
    .onConflictDoUpdate({
      target: [driveJob.akunId, driveJob.jenis, driveJob.targetId],
      targetWhere: sql`status = 'MENUNGGU'`,
      set: {
        jadwalBerikut: sql`LEAST(${driveJob.jadwalBerikut}, excluded.jadwal_berikut)`,
        prioritas: sql`LEAST(${driveJob.prioritas}, excluded.prioritas)`,
      },
    })
    .returning({ id: driveJob.id })
  return row.id
}

/** Target baris `j` sedang dikerjakan job lain, apa pun jenisnya. */
const TARGET_SEDANG_DIPROSES = sql`EXISTS (
  SELECT 1 FROM app.drive_job p
   WHERE p.target_id = j.target_id AND p.akun_id = j.akun_id AND p.status = 'PROSES' AND p.id <> j.id
)`

/**
 * Klaim satu job: MENUNGGU yang jadwalnya tiba, atau PROSES yang macet. Target yang sedang
 * PROSES dilewati, supaya server dan `pnpm drive:sync` tidak mengubah folder yang sama
 * bersamaan (mis. SINKRON_TAUTAN dan HAPUS_TAUTAN satu tautan). Job akun yang perlu
 * dihubungkan ulang dilewati (dijeda); job akun DIPUTUS tetap diklaim agar handler
 * menandainya GAGAL AKUN_DIPUTUS.
 *
 * Klaim bergiliran lewat kunci transaksi: tanpa itu dua proses yang mengklaim bersamaan bisa
 * mengambil dua job berbeda untuk target yang sama, karena PROSES milik yang satu belum
 * terlihat oleh yang lain. Karena itu `executor` harus berupa transaksi.
 */
export async function claimNextDriveJob(
  { now, executor }: { now: Date; executor?: DriveJobExecutor },
): Promise<DriveJob | null> {
  if (!executor) return (await getDatabase()).transaction(tx => claimNextDriveJob({ now, executor: tx }))

  await executor.execute(sql`SELECT ${KUNCI_KLAIM}`)
  const macetSebelum = new Date(now.getTime() - DRIVE_JOB_KUNCI_MACET_MS)
  const result = await executor.execute<DriveJobSqlRow>(sql`
    UPDATE app.drive_job
       SET status = 'PROSES', dikunci_pada = ${now}::timestamptz
     WHERE id = (
       SELECT j.id
         FROM app.drive_job j
         JOIN app.google_drive_akun a ON a.id = j.akun_id
        WHERE ((j.status = 'MENUNGGU' AND j.jadwal_berikut <= ${now}::timestamptz AND NOT ${TARGET_SEDANG_DIPROSES})
            OR (j.status = 'PROSES' AND j.dikunci_pada < ${macetSebelum}::timestamptz))
          AND a.perlu_hubung_ulang_sejak IS NULL
        ORDER BY j.prioritas, j.jadwal_berikut
        FOR UPDATE OF j SKIP LOCKED
        LIMIT 1
     )
    RETURNING *
  `)
  const row = result.rows[0]
  return row ? fromSqlRow(row) : null
}

/** PROSES -> SELESAI | DIBATALKAN. false bila job sudah tidak PROSES. */
export async function completeDriveJob(
  id: string,
  { status, now, executor }: { status: 'SELESAI' | 'DIBATALKAN'; now: Date; executor?: DriveJobExecutor },
): Promise<boolean> {
  const run = executor ?? await getDatabase()
  const updated = await run
    .update(driveJob)
    .set({ status, selesaiPada: now, dikunciPada: null })
    .where(and(eq(driveJob.id, id), eq(driveJob.status, 'PROSES')))
    .returning({ id: driveJob.id })
  return updated.length > 0
}

/**
 * Kembalikan job PROSES ke MENUNGGU. Bila sementara itu sudah ada job MENUNGGU
 * kembar untuk (akun, jenis, target) yang sama -- enqueue baru saat job ini berjalan --
 * job ini DIBATALKAN karena kerjanya sudah tercakup job kembar itu; tanpa ini
 * partial unique `drive_job_satu_menunggu` akan menolak perubahan status. Kembarannya
 * mewarisi jadwal dan prioritas yang lebih awal, seperti pada enqueue.
 */
async function requeue(
  run: DriveJobExecutor,
  id: string,
  values: {
    percobaanLama?: number
    percobaan?: number
    jadwalBerikut: Date
    now: Date
    galat?: { kategori: DriveGalatKategori; pesan: string }
  },
): Promise<boolean> {
  const adaKembar = sql`EXISTS (
    SELECT 1 FROM app.drive_job s
     WHERE s.akun_id = ${driveJob.akunId}
       AND s.jenis = ${driveJob.jenis}
       AND s.target_id = ${driveJob.targetId}
       AND s.status = 'MENUNGGU'
       AND s.id <> ${driveJob.id}
  )`
  const [updated] = await run
    .update(driveJob)
    .set({
      status: sql`CASE WHEN ${adaKembar} THEN 'DIBATALKAN' ELSE 'MENUNGGU' END`,
      selesaiPada: sql`CASE WHEN ${adaKembar} THEN ${values.now}::timestamptz ELSE NULL END`,
      jadwalBerikut: values.jadwalBerikut,
      dikunciPada: null,
      ...(values.percobaan === undefined ? {} : { percobaan: values.percobaan }),
      ...(values.galat
        ? { galatKategori: values.galat.kategori, galatPesan: truncateGalatPesan(values.galat.pesan) }
        : {}),
    })
    .where(and(
      eq(driveJob.id, id),
      eq(driveJob.status, 'PROSES'),
      ...(values.percobaanLama === undefined ? [] : [eq(driveJob.percobaan, values.percobaanLama)]),
    ))
    .returning({
      status: driveJob.status,
      akunId: driveJob.akunId,
      jenis: driveJob.jenis,
      targetId: driveJob.targetId,
      prioritas: driveJob.prioritas,
    })
  if (!updated) return false

  if (updated.status === 'DIBATALKAN') {
    await run
      .update(driveJob)
      .set({
        jadwalBerikut: sql`LEAST(${driveJob.jadwalBerikut}, ${values.jadwalBerikut}::timestamptz)`,
        prioritas: sql`LEAST(${driveJob.prioritas}, ${updated.prioritas})`,
      })
      .where(and(
        eq(driveJob.akunId, updated.akunId),
        eq(driveJob.jenis, updated.jenis),
        eq(driveJob.targetId, updated.targetId),
        eq(driveJob.status, 'MENUNGGU'),
      ))
  }
  return true
}

/**
 * Catat kegagalan job PROSES. SEMENTARA -> dijadwalkan ulang dengan jeda (atau
 * GAGAL setelah 8 percobaan ulang); TOKEN_TIDAK_VALID -> MENUNGGU segera tanpa
 * menambah percobaan (dijeda lewat filter akun di klaim); kategori lain -> GAGAL.
 * Mengembalikan nasib kerja itu ('MENUNGGU' bila masih akan dicoba, 'GAGAL'),
 * atau null bila job sudah tidak PROSES.
 */
export async function failDriveJob(
  id: string,
  { kategori, pesan, now, executor }: { kategori: DriveGalatKategori; pesan: string; now: Date; executor?: DriveJobExecutor },
): Promise<'MENUNGGU' | 'GAGAL' | null> {
  const run = executor ?? await getDatabase()
  const galat = { kategori, pesan }

  if (kategori === 'TOKEN_TIDAK_VALID') {
    return (await requeue(run, id, { jadwalBerikut: now, now, galat })) ? 'MENUNGGU' : null
  }

  if (kategori === 'SEMENTARA') {
    const [current] = await run
      .select({ percobaan: driveJob.percobaan })
      .from(driveJob)
      .where(and(eq(driveJob.id, id), eq(driveJob.status, 'PROSES')))
    if (!current) return null

    const schedule = computeRetrySchedule({ percobaan: current.percobaan, now })
    if (schedule.status === 'MENUNGGU') {
      const ok = await requeue(run, id, {
        percobaanLama: current.percobaan,
        percobaan: schedule.percobaan,
        jadwalBerikut: schedule.jadwalBerikut,
        now,
        galat,
      })
      return ok ? 'MENUNGGU' : null
    }
    return (await markGagal(run, id, { now, galat, percobaanLama: current.percobaan, percobaan: schedule.percobaan }))
      ? 'GAGAL'
      : null
  }

  return (await markGagal(run, id, { now, galat })) ? 'GAGAL' : null
}

async function markGagal(
  run: DriveJobExecutor,
  id: string,
  values: { now: Date; galat: { kategori: DriveGalatKategori; pesan: string }; percobaanLama?: number; percobaan?: number },
): Promise<boolean> {
  const updated = await run
    .update(driveJob)
    .set({
      status: 'GAGAL',
      selesaiPada: values.now,
      dikunciPada: null,
      galatKategori: values.galat.kategori,
      galatPesan: truncateGalatPesan(values.galat.pesan),
      ...(values.percobaan === undefined ? {} : { percobaan: values.percobaan }),
    })
    .where(and(
      eq(driveJob.id, id),
      eq(driveJob.status, 'PROSES'),
      ...(values.percobaanLama === undefined ? [] : [eq(driveJob.percobaan, values.percobaanLama)]),
    ))
    .returning({ id: driveJob.id })
  return updated.length > 0
}

/**
 * PROSES -> MENUNGGU tanpa menambah percobaan: melanjutkan job panjang di irisan berikutnya,
 * atau menunggu `ms` sampai syaratnya siap. false bila job sudah tidak PROSES.
 */
export async function lanjutkanDriveJob(
  id: string,
  { now, ms = 0, executor }: { now: Date; ms?: number; executor?: DriveJobExecutor },
): Promise<boolean> {
  const run = executor ?? await getDatabase()
  return requeue(run, id, { jadwalBerikut: new Date(now.getTime() + ms), now })
}

/**
 * Kapan runner perlu bangun berikutnya: jadwal job MENUNGGU terdekat, atau saat
 * job PROSES terdekat menjadi macet (supaya job yang ditinggal runner mati
 * diklaim ulang tanpa pemicu lain). Job MENUNGGU yang targetnya sedang PROSES diabaikan:
 * jadwalnya sudah lewat tetapi belum bisa diklaim, jadi runner akan berputar tanpa henti.
 * Akun yang perlu dihubungkan ulang juga diabaikan. null bila tidak ada yang perlu ditunggu.
 */
export async function nextScheduledAt({ executor }: { executor?: DriveJobExecutor } = {}): Promise<Date | null> {
  const run = executor ?? await getDatabase()
  const macetMs = DRIVE_JOB_KUNCI_MACET_MS
  const { rows: [row] } = await run.execute<{ berikut: Date | string | null }>(sql`
    SELECT min(CASE
             WHEN j.status = 'MENUNGGU' THEN j.jadwal_berikut
             ELSE j.dikunci_pada + make_interval(secs => ${macetMs / 1000})
           END) AS berikut
      FROM app.drive_job j
      JOIN app.google_drive_akun a ON a.id = j.akun_id
     WHERE (j.status = 'PROSES' OR (j.status = 'MENUNGGU' AND NOT ${TARGET_SEDANG_DIPROSES}))
       AND a.perlu_hubung_ulang_sejak IS NULL
  `)
  return row?.berikut ? toDate(row.berikut) : null
}

/**
 * "Coba lagi penghapusan" ADMIN: job HAPUS_TAUTAN GAGAL -> MENUNGGU dengan percobaan 0,
 * jadwal `now`, galat dikosongkan. Dilewati: tautan dari versi lama (tanpa item; folder
 * salinannya tidak dikenal lagi, jadi hanya bisa dihapus manual di Drive), kategori
 * AKUN_DIPUTUS dan akun yang sudah DIPUTUS, target yang sudah punya job MENUNGGU/PROSES, dan
 * tautan yang foldernya sudah DIHAPUS. Untuk GAGAL kembar hanya yang terbaru direset --
 * aturan yang sama dengan daftar "perlu dihapus manual" di akun-repository.ts.
 * Mengembalikan jumlah job yang direset.
 */
export async function resetFailedDeletionJobs(
  { now, executor }: { now: Date; executor?: DriveJobExecutor },
): Promise<number> {
  const run = executor ?? await getDatabase()
  const result = await run.execute<{ id: string }>(sql`
    UPDATE app.drive_job j
       SET status = 'MENUNGGU', percobaan = 0, jadwal_berikut = ${now}::timestamptz,
           galat_kategori = NULL, galat_pesan = NULL, selesai_pada = NULL, dikunci_pada = NULL
     WHERE j.status = 'GAGAL'
       AND j.id IN (
         SELECT DISTINCT ON (g.akun_id, g.target_id) g.id
           FROM app.drive_job g
           JOIN app.google_drive_akun a ON a.id = g.akun_id
           JOIN app.laporan_tautan t ON t.id = g.target_id
          WHERE g.jenis = 'HAPUS_TAUTAN'
            AND g.status = 'GAGAL'
            AND EXISTS (SELECT 1 FROM app.laporan_tautan_item i WHERE i.tautan_id = g.target_id)
            AND g.galat_kategori IS DISTINCT FROM 'AKUN_DIPUTUS'
            AND a.status <> 'DIPUTUS'
            AND t.drive_status IS DISTINCT FROM 'DIHAPUS'
            AND NOT EXISTS (
              SELECT 1 FROM app.drive_job s
               WHERE s.akun_id = g.akun_id AND s.target_id = g.target_id AND s.jenis = g.jenis
                 AND s.status IN ('MENUNGGU', 'PROSES')
            )
          ORDER BY g.akun_id, g.target_id, g.selesai_pada DESC NULLS LAST, g.dibuat_pada DESC
       )
    RETURNING j.id
  `)
  return result.rows.length
}
