import { sql } from 'drizzle-orm'
import { check, pgSchema, text, timestamp, uniqueIndex, uuid } from 'drizzle-orm/pg-core'
import { users } from '../auth/users'
import { laporanTautan } from './laporan-tautan'

const appSchema = pgSchema('app')

// Email luar yang boleh membuka satu tautan Drive. Baris yang dicabut disimpan sebagai
// riwayat, jadi email yang sama boleh ditambahkan lagi.
export const laporanTautanEmail = appSchema.table(
  'laporan_tautan_email',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tautanId: uuid('tautan_id')
      .notNull()
      .references(() => laporanTautan.id, { onDelete: 'no action', onUpdate: 'no action' }),
    email: text('email').notNull(),
    ditambahkanOleh: uuid('ditambahkan_oleh')
      .notNull()
      .references(() => users.id, { onDelete: 'no action', onUpdate: 'no action' }),
    ditambahkanPada: timestamp('ditambahkan_pada', { withTimezone: true }).notNull().defaultNow(),
    dicabutOleh: uuid('dicabut_oleh')
      .references(() => users.id, { onDelete: 'no action', onUpdate: 'no action' }),
    dicabutPada: timestamp('dicabut_pada', { withTimezone: true }),
  },
  (table) => [
    uniqueIndex('laporan_tautan_email_satu_aktif')
      .on(table.tautanId, table.email)
      .where(sql`${table.dicabutPada} IS NULL`),
    check('laporan_tautan_email_email_check', sql`${table.email} = lower(${table.email})`),
  ],
)

export type LaporanTautanEmail = typeof laporanTautanEmail.$inferSelect
export type NewLaporanTautanEmail = typeof laporanTautanEmail.$inferInsert
