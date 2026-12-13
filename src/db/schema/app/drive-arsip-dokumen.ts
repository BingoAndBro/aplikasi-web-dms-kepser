import { sql } from 'drizzle-orm'
import { check, index, pgSchema, text, timestamp, unique, uuid } from 'drizzle-orm/pg-core'
import { driveFolder } from './drive-folder'
import { googleDriveAkun } from './google-drive-akun'

const appSchema = pgSchema('app')

export const DRIVE_ARSIP_SUMBER_VALUES = ['DOKUMEN', 'MANUAL_ARSIP'] as const
export type DriveArsipSumber = typeof DRIVE_ARSIP_SUMBER_VALUES[number]

// MENUNGGU -> LENGKAP | KOSONG (dikembalikan; folder tetap) | DIHAPUS; GAGAL.
export const DRIVE_ARSIP_DOKUMEN_STATUS_VALUES = ['MENUNGGU', 'LENGKAP', 'KOSONG', 'DIHAPUS', 'GAGAL'] as const
export type DriveArsipDokumenStatus = typeof DRIVE_ARSIP_DOKUMEN_STATUS_VALUES[number]

// Satu baris per dokumen per akun Drive. sumber_id SENGAJA tanpa FK: baris harus bertahan
// setelah dokumennya dihapus permanen, supaya folder di Drive tetap bisa dihapus.
export const driveArsipDokumen = appSchema.table(
  'drive_arsip_dokumen',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    akunId: uuid('akun_id')
      .notNull()
      .references(() => googleDriveAkun.id, { onDelete: 'restrict', onUpdate: 'no action' }),
    sumber: text('sumber').$type<DriveArsipSumber>().notNull(),
    sumberId: uuid('sumber_id').notNull(),
    folderId: uuid('folder_id')
      .references(() => driveFolder.id, { onDelete: 'set null', onUpdate: 'no action' }),
    status: text('status').$type<DriveArsipDokumenStatus>().notNull().default('MENUNGGU'),
    alasanHapus: text('alasan_hapus'),
    diperbaruiPada: timestamp('diperbarui_pada', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    unique('drive_arsip_dokumen_sumber_unique').on(table.akunId, table.sumber, table.sumberId),
    index('idx_drive_arsip_dokumen_sumber').on(table.sumber, table.sumberId),
    index('idx_drive_arsip_dokumen_folder').on(table.folderId),
    index('idx_drive_arsip_dokumen_akun_status').on(table.akunId, table.status),
    check('drive_arsip_dokumen_sumber_check', sql`${table.sumber} in ('DOKUMEN', 'MANUAL_ARSIP')`),
    check(
      'drive_arsip_dokumen_status_check',
      sql`${table.status} in ('MENUNGGU', 'LENGKAP', 'KOSONG', 'DIHAPUS', 'GAGAL')`,
    ),
  ],
)

export type DriveArsipDokumen = typeof driveArsipDokumen.$inferSelect
export type NewDriveArsipDokumen = typeof driveArsipDokumen.$inferInsert
