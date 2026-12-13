import { sql } from 'drizzle-orm'
import { check, index, integer, pgSchema, text, unique, uuid } from 'drizzle-orm/pg-core'
import { driveArsipDokumen } from './drive-arsip-dokumen'
import { driveFolder } from './drive-folder'
import { laporanTautan } from './laporan-tautan'

const appSchema = pgSchema('app')

// MENUNGGU -> SIAP | DILEWATI (dengan alasan).
export const LAPORAN_TAUTAN_ITEM_STATUS_VALUES = ['MENUNGGU', 'SIAP', 'DILEWATI'] as const
export type LaporanTautanItemStatus = typeof LAPORAN_TAUTAN_ITEM_STATUS_VALUES[number]

// Isi tautan berakses DRIVE: satu shortcut ke folder arsip per dokumen. folder_id adalah
// subfolder kumpulan tempat shortcut-nya; target_drive_id folder dokumen yang ditunjuknya.
export const laporanTautanItem = appSchema.table(
  'laporan_tautan_item',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tautanId: uuid('tautan_id')
      .notNull()
      .references(() => laporanTautan.id, { onDelete: 'no action', onUpdate: 'no action' }),
    arsipDokumenId: uuid('arsip_dokumen_id')
      .notNull()
      .references(() => driveArsipDokumen.id, { onDelete: 'no action', onUpdate: 'no action' }),
    folderId: uuid('folder_id')
      .references(() => driveFolder.id, { onDelete: 'set null', onUpdate: 'no action' }),
    shortcutDriveId: text('shortcut_drive_id'),
    targetDriveId: text('target_drive_id'),
    status: text('status').$type<LaporanTautanItemStatus>().notNull().default('MENUNGGU'),
    alasan: text('alasan'),
    urutan: integer('urutan').notNull(),
  },
  (table) => [
    unique('laporan_tautan_item_dokumen_unique').on(table.tautanId, table.arsipDokumenId),
    index('idx_laporan_tautan_item_arsip_dokumen').on(table.arsipDokumenId),
    index('idx_laporan_tautan_item_folder').on(table.folderId),
    check('laporan_tautan_item_status_check', sql`${table.status} in ('MENUNGGU', 'SIAP', 'DILEWATI')`),
  ],
)

export type LaporanTautanItem = typeof laporanTautanItem.$inferSelect
export type NewLaporanTautanItem = typeof laporanTautanItem.$inferInsert
