import { sql } from 'drizzle-orm'
import { check, index, integer, jsonb, pgSchema, text, timestamp, uniqueIndex, uuid } from 'drizzle-orm/pg-core'
import { berkasArsip } from '../arsip/berkas-arsip'
import { users } from '../auth/users'
import { googleDriveAkun } from './google-drive-akun'

const appSchema = pgSchema('app')

// LAPORAN_KEGIATAN hanya dipakai tautan lama, sebelum halamannya digabung ke Laporan Kinerja.
// BERKAS: satu berkas arsip; isinya mengikuti berkas dan pengelolanya Kepala Sub Bagian Umum.
export const LAPORAN_TAUTAN_SUMBER_VALUES = ['LAPORAN_SAYA', 'LAPORAN_KEGIATAN', 'LAPORAN_KINERJA', 'BERKAS'] as const
export type LaporanTautanSumber = typeof LAPORAN_TAUTAN_SUMBER_VALUES[number]

// LOGIN: pembuka wajib login (role apa pun). PUBLIK: siapa pun yang memegang
// tautan boleh membuka tanpa akun (seperti "siapa saja yang punya link" di Drive).
// DRIVE: salinan lampiran disimpan di folder Google Drive dan dibagikan lewat
// link folder itu; token DMS-nya tidak bisa dipakai untuk membuka apa pun.
export const LAPORAN_TAUTAN_AKSES_VALUES = ['LOGIN', 'PUBLIK', 'DRIVE'] as const
export type LaporanTautanAkses = typeof LAPORAN_TAUTAN_AKSES_VALUES[number]

// Status salinan Drive (hanya untuk akses DRIVE):
// MENUNGGU -> MENGUNGGAH -> SIAP | GAGAL; setelah dicabut MENGHAPUS -> DIHAPUS.
export const LAPORAN_TAUTAN_DRIVE_STATUS_VALUES = [
  'MENUNGGU',
  'MENGUNGGAH',
  'SIAP',
  'GAGAL',
  'MENGHAPUS',
  'DIHAPUS',
] as const
export type LaporanTautanDriveStatus = typeof LAPORAN_TAUTAN_DRIVE_STATUS_VALUES[number]

// Tautan laporan yang dibagikan ke aplikasi lain (lihat src/lib/laporan/tautan.ts).
// Isinya snapshot: daftar dokumen dikunci saat tautan dibuat dan sudah
// diotorisasi terhadap pembuatnya. Pengecualian: sumber BERKAS, yang isinya
// dibaca dari arsip.berkas_arsip_item saat dibuka (lihat isi-tautan.ts). Pembuka cukup login (role apa pun) untuk
// tautan LOGIN, dan tidak perlu akun sama sekali untuk tautan PUBLIK. Tautan
// DRIVE dibuka lewat link folder Google Drive (drive_folder_url).
// Token disimpan apa adanya (bukan hash seperti auth.sessions) supaya pembuat
// bisa menyalin ulang tautannya dari Riwayat Tautan; tautan berlaku sampai
// dicabut (revoked_at). Baris ini sekaligus jejak siapa membagikan apa.
export const laporanTautan = appSchema.table(
  'laporan_tautan',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    token: text('token').notNull().unique(),
    sumber: text('sumber').$type<LaporanTautanSumber>().notNull(),
    akses: text('akses').$type<LaporanTautanAkses>().notNull().default('LOGIN'),
    judul: text('judul').notNull(),
    keterangan: text('keterangan'),
    dokumenIds: jsonb('dokumen_ids').$type<string[]>().notNull().default(sql`'[]'::jsonb`),
    manualArsipIds: jsonb('manual_arsip_ids').$type<string[]>().notNull().default(sql`'[]'::jsonb`),
    /** Hanya untuk sumber BERKAS; dokumen_ids dan manual_arsip_ids-nya selalu kosong. */
    berkasId: uuid('berkas_id')
      .references(() => berkasArsip.id, { onDelete: 'restrict', onUpdate: 'no action' }),
    createdBy: uuid('created_by')
      .notNull()
      .references(() => users.id, { onDelete: 'no action', onUpdate: 'no action' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    revokedAt: timestamp('revoked_at', { withTimezone: true }),
    revokedBy: uuid('revoked_by')
      .references(() => users.id, { onDelete: 'no action', onUpdate: 'no action' }),
    lastAccessedAt: timestamp('last_accessed_at', { withTimezone: true }),
    jumlahAkses: integer('jumlah_akses').notNull().default(0),
    // Kolom drive_* hanya terisi untuk akses DRIVE (lihat laporan_tautan_drive_check).
    // Akun yang dipakai saat tautan dibuat; tidak berubah walau akun aktif diganti.
    driveAkunId: uuid('drive_akun_id')
      .references(() => googleDriveAkun.id, { onDelete: 'restrict', onUpdate: 'no action' }),
    // webViewLink folder; diisi saat SIAP.
    driveFolderUrl: text('drive_folder_url'),
    driveStatus: text('drive_status').$type<LaporanTautanDriveStatus>(),
  },
  (table) => [
    index('idx_laporan_tautan_created_by_created_at').on(table.createdBy, table.createdAt),
    check(
      'laporan_tautan_sumber_check',
      sql`${table.sumber} in ('LAPORAN_SAYA', 'LAPORAN_KEGIATAN', 'LAPORAN_KINERJA', 'BERKAS')`,
    ),
    check('laporan_tautan_berkas_check', sql`(${table.sumber} = 'BERKAS') = (${table.berkasId} IS NOT NULL)`),
    uniqueIndex('laporan_tautan_berkas_akses_aktif_unique')
      .on(table.berkasId, table.akses)
      .where(sql`${table.revokedAt} is null`),
    check('laporan_tautan_akses_check', sql`${table.akses} in ('LOGIN', 'PUBLIK', 'DRIVE')`),
    check(
      'laporan_tautan_drive_check',
      sql`(${table.akses} = 'DRIVE') = (${table.driveAkunId} IS NOT NULL AND ${table.driveStatus} IS NOT NULL)`,
    ),
    check(
      'laporan_tautan_drive_status_check',
      sql`${table.driveStatus} IS NULL OR ${table.driveStatus} in ('MENUNGGU', 'MENGUNGGAH', 'SIAP', 'GAGAL', 'MENGHAPUS', 'DIHAPUS')`,
    ),
    index('idx_laporan_tautan_drive_akun').on(table.driveAkunId),
  ],
)

export type LaporanTautan = typeof laporanTautan.$inferSelect
export type NewLaporanTautan = typeof laporanTautan.$inferInsert
