import { sql } from 'drizzle-orm'
import { check, jsonb, pgSchema, text, timestamp, uniqueIndex, uuid } from 'drizzle-orm/pg-core'
import { users } from '../auth/users'

const appSchema = pgSchema('app')

// AKTIF: akun arsip kantor yang dipakai sekarang (paling banyak satu).
// NONAKTIF: akun lama setelah diganti; hanya menerima penghapusan dan pencabutan izin.
// DIPUTUS: refresh token dihapus dan job-nya tidak bisa diproses.
export const GOOGLE_DRIVE_AKUN_STATUS_VALUES = ['AKTIF', 'NONAKTIF', 'DIPUTUS'] as const
export type GoogleDriveAkunStatus = typeof GOOGLE_DRIVE_AKUN_STATUS_VALUES[number]

// Akun Google yang dihubungkan ADMIN untuk menyimpan arsip kantor
// (lihat src/lib/google-drive/). Refresh token disimpan
// terenkripsi AES-256-GCM (format v1:<iv>:<tag>:<data>) dengan kunci di env,
// dan dikosongkan saat akun diputus. Email disimpan huruf kecil.
export const googleDriveAkun = appSchema.table(
  'google_drive_akun',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    email: text('email').notNull(),
    refreshTokenEnc: text('refresh_token_enc'),
    // Tidak dipakai lagi: folder akar dicatat di drive_folder berkunci AKAR. Dihapus di 0028.
    rootFolderId: text('root_folder_id'),
    status: text('status').$type<GoogleDriveAkunStatus>().notNull(),
    // Diisi saat token ditolak Google / gagal didekripsi; job akun ini dijeda
    // sampai ADMIN menghubungkan ulang.
    perluHubungUlangSejak: timestamp('perlu_hubung_ulang_sejak', { withTimezone: true }),
    dihubungkanOleh: uuid('dihubungkan_oleh')
      .notNull()
      .references(() => users.id, { onDelete: 'no action', onUpdate: 'no action' }),
    dihubungkanPada: timestamp('dihubungkan_pada', { withTimezone: true }).notNull().defaultNow(),
    dinonaktifkanPada: timestamp('dinonaktifkan_pada', { withTimezone: true }),
    diputusOleh: uuid('diputus_oleh')
      .references(() => users.id, { onDelete: 'no action', onUpdate: 'no action' }),
    diputusPada: timestamp('diputus_pada', { withTimezone: true }),
    pemeriksaanTerakhirPada: timestamp('pemeriksaan_terakhir_pada', { withTimezone: true }),
    // Hanya angka hasil pemeriksaan; tidak memuat nama dokumen.
    pemeriksaanRingkasan: jsonb('pemeriksaan_ringkasan').$type<Record<string, number>>(),
    // Rem pengaman: terlalu banyak isi arsip hilang, jadi menunggu keputusan ADMIN.
    perluTinjauanSejak: timestamp('perlu_tinjauan_sejak', { withTimezone: true }),
  },
  (table) => [
    // Hanya satu akun AKTIF; ganti akun menonaktifkan yang lama lebih dulu.
    uniqueIndex('google_drive_akun_satu_aktif')
      .on(table.status)
      .where(sql`${table.status} = 'AKTIF'`),
    // Menghubungkan ulang email yang sama memperbarui baris yang ada.
    uniqueIndex('google_drive_akun_email_belum_diputus')
      .on(table.email)
      .where(sql`${table.status} <> 'DIPUTUS'`),
    check(
      'google_drive_akun_status_check',
      sql`${table.status} in ('AKTIF', 'NONAKTIF', 'DIPUTUS')`,
    ),
  ],
)

export type GoogleDriveAkun = typeof googleDriveAkun.$inferSelect
export type NewGoogleDriveAkun = typeof googleDriveAkun.$inferInsert
