import { sql } from 'drizzle-orm'
import { bigint, boolean, check, pgSchema, text, timestamp, unique, uuid } from 'drizzle-orm/pg-core'
import { driveArsipDokumen } from './drive-arsip-dokumen'

const appSchema = pgSchema('app')

// MENUNGGU -> TERUNGGAH | TIDAK_TERSEDIA (hilang di server atau lebih dari 5 MB).
// Barisnya dihapus setelah filenya dihapus di Drive.
export const DRIVE_ARSIP_FILE_STATUS_VALUES = ['MENUNGGU', 'TERUNGGAH', 'TIDAK_TERSEDIA'] as const
export type DriveArsipFileStatus = typeof DRIVE_ARSIP_FILE_STATUS_VALUES[number]

// sumber_kunci: path logis lampiran (dokumen alur) atau ID lampiran (dokumen Kasubag).
// Path logis berganti setiap file diganti, jadi penggantian di urutan yang sama terdeteksi.
// Nilainya tidak boleh keluar lewat API atau log.
export const driveArsipFile = appSchema.table(
  'drive_arsip_file',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    arsipDokumenId: uuid('arsip_dokumen_id')
      .notNull()
      .references(() => driveArsipDokumen.id, { onDelete: 'no action', onUpdate: 'no action' }),
    sumberKunci: text('sumber_kunci').notNull(),
    namaFile: text('nama_file').notNull(),
    contentType: text('content_type').notNull(),
    ukuran: bigint('ukuran', { mode: 'number' }),
    md5: text('md5'),
    driveFileId: text('drive_file_id'),
    status: text('status').$type<DriveArsipFileStatus>().notNull().default('MENUNGGU'),
    selaras: boolean('selaras').notNull().default(true),
    dicobaPada: timestamp('dicoba_pada', { withTimezone: true }),
    diunggahPada: timestamp('diunggah_pada', { withTimezone: true }),
  },
  (table) => [
    unique('drive_arsip_file_sumber_kunci_unique').on(table.arsipDokumenId, table.sumberKunci),
    check('drive_arsip_file_status_check', sql`${table.status} in ('MENUNGGU', 'TERUNGGAH', 'TIDAK_TERSEDIA')`),
  ],
)

export type DriveArsipFile = typeof driveArsipFile.$inferSelect
export type NewDriveArsipFile = typeof driveArsipFile.$inferInsert
