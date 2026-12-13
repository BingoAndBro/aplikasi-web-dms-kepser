import { sql } from 'drizzle-orm'
import { check, index, pgSchema, text, timestamp, unique, uuid } from 'drizzle-orm/pg-core'
import { users } from '../auth/users'
import { driveFolder } from './drive-folder'

const appSchema = pgSchema('app')

// MENUNGGU -> AKTIF | DITOLAK (Google menolak emailnya). Barisnya dihapus setelah izinnya
// dicabut di Drive.
export const DRIVE_IZIN_STATUS_VALUES = ['MENUNGGU', 'AKTIF', 'DITOLAK'] as const
export type DriveIzinStatus = typeof DRIVE_IZIN_STATUS_VALUES[number]

// Izin Pelihat yang nyata di Drive, hilang bersama foldernya. user_id NULL untuk email luar.
export const driveIzin = appSchema.table(
  'drive_izin',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    folderId: uuid('folder_id')
      .notNull()
      .references(() => driveFolder.id, { onDelete: 'cascade', onUpdate: 'no action' }),
    email: text('email').notNull(),
    userId: uuid('user_id')
      .references(() => users.id, { onDelete: 'no action', onUpdate: 'no action' }),
    permissionId: text('permission_id'),
    status: text('status').$type<DriveIzinStatus>().notNull().default('MENUNGGU'),
    diberikanPada: timestamp('diberikan_pada', { withTimezone: true }),
  },
  (table) => [
    unique('drive_izin_folder_id_email_unique').on(table.folderId, table.email),
    index('idx_drive_izin_user').on(table.userId),
    check('drive_izin_email_check', sql`${table.email} = lower(${table.email})`),
    check('drive_izin_status_check', sql`${table.status} in ('MENUNGGU', 'AKTIF', 'DITOLAK')`),
  ],
)

export type DriveIzin = typeof driveIzin.$inferSelect
export type NewDriveIzin = typeof driveIzin.$inferInsert
