import { type AnyPgColumn, boolean, index, pgSchema, text, timestamp, unique, uuid } from 'drizzle-orm/pg-core'
import { googleDriveAkun } from './google-drive-akun'

const appSchema = pgSchema('app')

/** Kunci folder akar "DMS Kepser". */
export const KUNCI_FOLDER_AKAR = 'AKAR'

// Semua folder buatan DMS di satu akun Drive. `kunci` mengenali folder walau namanya berganti:
// AKAR, ARSIP, KUMPULAN, FUNGSI:<f>, KEGIATAN:<f>:<k>, PERIODE:<f>:<k>:<tahun>-<tw>,
// DOKUMEN:<id>, MANUAL:<id>, TAUTAN:<t>, TAUTAN:<t>:<f>, TAUTAN:<t>:<f>:<k>.
// Nama kembar dicegah handler, bukan indeks unik: dua fungsi yang bertukar nama akan
// melanggarnya di tengah jalan.
export const driveFolder = appSchema.table(
  'drive_folder',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    akunId: uuid('akun_id')
      .notNull()
      .references(() => googleDriveAkun.id, { onDelete: 'restrict', onUpdate: 'no action' }),
    kunci: text('kunci').notNull(),
    indukId: uuid('induk_id')
      .references((): AnyPgColumn => driveFolder.id, { onDelete: 'no action', onUpdate: 'no action' }),
    nama: text('nama').notNull(),
    // NULL: belum dibuat, atau hilang permanen di Drive dan perlu dibuat ulang.
    driveId: text('drive_id'),
    url: text('url'),
    // false: nama, lokasi, atau keadaan Sampah di Drive perlu disamakan.
    selaras: boolean('selaras').notNull().default(true),
    // Diisi sebelum folder dibuat, supaya percobaan ulang mencari dulu dan tidak membuat dua kali.
    dicobaPada: timestamp('dicoba_pada', { withTimezone: true }),
    dibuatUlangPada: timestamp('dibuat_ulang_pada', { withTimezone: true }),
  },
  (table) => [
    unique('drive_folder_akun_id_kunci_unique').on(table.akunId, table.kunci),
    index('idx_drive_folder_induk').on(table.indukId),
  ],
)

export type DriveFolder = typeof driveFolder.$inferSelect
export type NewDriveFolder = typeof driveFolder.$inferInsert
