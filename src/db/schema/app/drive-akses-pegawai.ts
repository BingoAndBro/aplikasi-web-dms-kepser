import { sql } from 'drizzle-orm'
import { pgSchema, text, timestamp, uniqueIndex, uuid } from 'drizzle-orm/pg-core'
import { users } from '../auth/users'

const appSchema = pgSchema('app')

// Email Google yang dikonfirmasi pegawai sendiri untuk membuka arsip kantor. auth.users.email
// tidak dipakai: isinya bisa berasal dari ketikan ADMIN yang belum pernah dikonfirmasi.
export const driveAksesPegawai = appSchema.table(
  'drive_akses_pegawai',
  {
    userId: uuid('user_id')
      .primaryKey()
      .references(() => users.id, { onDelete: 'cascade', onUpdate: 'no action' }),
    email: text('email').notNull(),
    dikonfirmasiPada: timestamp('dikonfirmasi_pada', { withTimezone: true }).notNull().defaultNow(),
    // Diisi saat pegawai menjawab "Ya, bisa" pada cek buka.
    bisaDibukaPada: timestamp('bisa_dibuka_pada', { withTimezone: true }),
  },
  (table) => [
    uniqueIndex('drive_akses_pegawai_email_unique').on(sql`lower(${table.email})`),
  ],
)

export type DriveAksesPegawai = typeof driveAksesPegawai.$inferSelect
export type NewDriveAksesPegawai = typeof driveAksesPegawai.$inferInsert
