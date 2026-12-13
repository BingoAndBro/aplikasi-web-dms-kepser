import { sql } from 'drizzle-orm'
import { check, index, integer, pgSchema, text, timestamp, uniqueIndex, uuid } from 'drizzle-orm/pg-core'
import { googleDriveAkun } from './google-drive-akun'
import { laporanTautan } from './laporan-tautan'

const appSchema = pgSchema('app')

// Jenis job dan tabel yang ditunjuk target_id:
// SINKRON_DOKUMEN (drive_arsip_dokumen): menyamakan folder dan file satu dokumen.
// SINKRON_FOLDER (drive_folder): nama, lokasi, dan keluar dari Sampah.
// SINKRON_IZIN (drive_folder): menyamakan daftar Pelihat satu folder.
// SINKRON_TAUTAN (laporan_tautan): folder kumpulan, shortcut, dan link.
// HAPUS_TAUTAN (laporan_tautan): menghapus folder kumpulan.
// PERIKSA_ARSIP (google_drive_akun): pemeriksaan harian dan pengisian arsip.
// HAPUS_FILE: hanya riwayat tautan lama; tidak dibuat lagi.
export const DRIVE_JOB_JENIS_VALUES = [
  'SINKRON_DOKUMEN',
  'SINKRON_FOLDER',
  'SINKRON_IZIN',
  'SINKRON_TAUTAN',
  'HAPUS_TAUTAN',
  'PERIKSA_ARSIP',
  'HAPUS_FILE',
] as const
export type DriveJobJenis = typeof DRIVE_JOB_JENIS_VALUES[number]

// MENUNGGU -> PROSES -> SELESAI | GAGAL | DIBATALKAN; PROSES -> MENUNGGU saat
// dijadwalkan ulang. PROSES yang terkunci terlalu lama boleh diklaim ulang.
export const DRIVE_JOB_STATUS_VALUES = ['MENUNGGU', 'PROSES', 'SELESAI', 'GAGAL', 'DIBATALKAN'] as const
export type DriveJobStatus = typeof DRIVE_JOB_STATUS_VALUES[number]

// Kategori galat Google Drive (lihat src/lib/google-drive/drive-errors.ts).
export const DRIVE_GALAT_KATEGORI_VALUES = [
  'SEMENTARA',
  'TOKEN_TIDAK_VALID',
  'KUOTA_PENUH',
  'TIDAK_DITEMUKAN',
  'EMAIL_DITOLAK',
  'PERMANEN',
  'AKUN_DIPUTUS',
] as const
export type DriveGalatKategori = typeof DRIVE_GALAT_KATEGORI_VALUES[number]

// Antrean kerja Google Drive yang diproses runner di proses server
// (src/lib/google-drive/jobs.ts). galat_pesan berisi pesan pendek berbahasa
// Indonesia, tidak pernah respons mentah Google.
export const driveJob = appSchema.table(
  'drive_job',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    jenis: text('jenis').$type<DriveJobJenis>().notNull(),
    akunId: uuid('akun_id')
      .notNull()
      .references(() => googleDriveAkun.id, { onDelete: 'restrict', onUpdate: 'no action' }),
    // Tanpa FK: tabelnya tergantung jenis, dan job hapus boleh hidup lebih lama dari barisnya.
    targetId: uuid('target_id').notNull(),
    // Hanya terisi pada job lama; dihapus di migrasi 0028. Kode baru memakai targetId.
    tautanId: uuid('tautan_id')
      .references(() => laporanTautan.id, { onDelete: 'no action', onUpdate: 'no action' }),
    // Angka kecil lebih dulu; nilai bawaannya di DRIVE_JOB_PRIORITAS (jobs.ts).
    prioritas: integer('prioritas').notNull(),
    status: text('status').$type<DriveJobStatus>().notNull(),
    percobaan: integer('percobaan').notNull().default(0),
    jadwalBerikut: timestamp('jadwal_berikut', { withTimezone: true }).notNull().defaultNow(),
    dikunciPada: timestamp('dikunci_pada', { withTimezone: true }),
    galatKategori: text('galat_kategori').$type<DriveGalatKategori>(),
    galatPesan: text('galat_pesan'),
    dibuatPada: timestamp('dibuat_pada', { withTimezone: true }).notNull().defaultNow(),
    selesaiPada: timestamp('selesai_pada', { withTimezone: true }),
  },
  (table) => [
    index('idx_drive_job_antrean').on(table.status, table.prioritas, table.jadwalBerikut),
    index('idx_drive_job_tautan').on(table.tautanId),
    index('idx_drive_job_target').on(table.targetId, table.status),
    // Satu job MENUNGGU per (akun, jenis, target); enqueue kedua cukup memajukannya.
    uniqueIndex('drive_job_satu_menunggu')
      .on(table.akunId, table.jenis, table.targetId)
      .where(sql`${table.status} = 'MENUNGGU'`),
    check(
      'drive_job_jenis_check',
      sql`${table.jenis} in ('SINKRON_DOKUMEN', 'SINKRON_FOLDER', 'SINKRON_IZIN', 'SINKRON_TAUTAN', 'HAPUS_TAUTAN', 'PERIKSA_ARSIP', 'HAPUS_FILE')`,
    ),
    check(
      'drive_job_status_check',
      sql`${table.status} in ('MENUNGGU', 'PROSES', 'SELESAI', 'GAGAL', 'DIBATALKAN')`,
    ),
    check(
      'drive_job_galat_kategori_check',
      sql`${table.galatKategori} IS NULL OR ${table.galatKategori} in ('SEMENTARA', 'TOKEN_TIDAK_VALID', 'KUOTA_PENUH', 'TIDAK_DITEMUKAN', 'EMAIL_DITOLAK', 'PERMANEN', 'AKUN_DIPUTUS')`,
    ),
  ],
)

export type DriveJob = typeof driveJob.$inferSelect
export type NewDriveJob = typeof driveJob.$inferInsert
