import { sql } from 'drizzle-orm'
import {
  check,
  date,
  index,
  integer,
  jsonb,
  pgSchema,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core'
import { users } from '../auth/users'
import { dokumenTransaksi } from '../dokumen/dokumen-transaksi'
import { masterKlasifikasiArsip } from './klasifikasi-arsip'
import { manualArsip } from './manual-arsip'
import type { StatusArsip } from '#/lib/constants/archive-status'
import type {
  ArchiveSourceType,
} from '#/lib/constants/archive-status'
import type { BerkasActivityEventType } from '#/lib/archive/berkas-arsip-activity'

const arsipSchema = pgSchema('arsip')

export type BerkasStatus = 'OPEN' | 'CLOSED'

export const berkasArsip = arsipSchema.table(
  'berkas_arsip',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    klasifikasiId: uuid('klasifikasi_id')
      .notNull()
      .references(() => masterKlasifikasiArsip.id, { onDelete: 'restrict', onUpdate: 'no action' }),
    tahunAnggaran: integer('tahun_anggaran').notNull(),
    klasifikasiKodeSnapshot: text('klasifikasi_kode_snapshot'),
    klasifikasiNamaSnapshot: text('klasifikasi_nama_snapshot').notNull(),
    statusBerkas: text('status_berkas').$type<BerkasStatus>().notNull().default('OPEN'),
    statusArsip: text('status_arsip').$type<StatusArsip>(),
    nomorSpm: text('nomor_spm'),
    retensiAktif: text('retensi_aktif'),
    retensiInaktif: text('retensi_inaktif'),
    masaAktifBerakhir: date('masa_aktif_berakhir'),
    masaInaktifBerakhir: date('masa_inaktif_berakhir'),
    closedAt: timestamp('closed_at', { withTimezone: true }),
    closedBy: uuid('closed_by')
      .references(() => users.id, { onDelete: 'no action', onUpdate: 'no action' }),
    createdBy: uuid('created_by')
      .notNull()
      .references(() => users.id, { onDelete: 'no action', onUpdate: 'no action' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('idx_berkas_arsip_klasifikasi_id').on(table.klasifikasiId),
    index('idx_berkas_arsip_status_berkas').on(table.statusBerkas),
    index('idx_berkas_arsip_closed_at').on(table.closedAt),
    index('idx_berkas_arsip_created_by').on(table.createdBy),
    index('idx_berkas_arsip_tahun_anggaran').on(table.tahunAnggaran),
    uniqueIndex('berkas_arsip_klasifikasi_tahun_unique')
      .on(table.klasifikasiId, table.tahunAnggaran),
    check('berkas_arsip_status_berkas_check', sql`${table.statusBerkas} in ('OPEN', 'CLOSED')`),
    check('berkas_arsip_tahun_anggaran_check', sql`${table.tahunAnggaran} between 2000 and 2100`),
    check(
      'berkas_arsip_status_arsip_check',
      sql`${table.statusArsip} is null or ${table.statusArsip} in ('AKTIF', 'INAKTIF', 'USUL_MUSNAH', 'DIMUSNAHKAN')`,
    ),
    check(
      'berkas_arsip_open_status_arsip_null_check',
      sql`${table.statusBerkas} <> 'OPEN' or ${table.statusArsip} is null`,
    ),
    check(
      'berkas_arsip_closed_metadata_check',
      sql`(${table.statusBerkas} = 'OPEN' and ${table.closedAt} is null and ${table.closedBy} is null)
        or (${table.statusBerkas} = 'CLOSED' and ${table.closedAt} is not null and ${table.closedBy} is not null)`,
    ),
  ],
)

export const berkasArsipItem = arsipSchema.table(
  'berkas_arsip_item',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    berkasId: uuid('berkas_id')
      .notNull()
      .references(() => berkasArsip.id, { onDelete: 'no action', onUpdate: 'no action' }),
    sourceType: text('source_type').$type<'WORKFLOW' | 'MANUAL'>().notNull(),
    dokumenId: uuid('dokumen_id')
      .references(() => dokumenTransaksi.id, { onDelete: 'no action', onUpdate: 'no action' }),
    manualArsipId: uuid('manual_arsip_id')
      .references(() => manualArsip.id, { onDelete: 'no action', onUpdate: 'no action' }),
    addedBy: uuid('added_by')
      .notNull()
      .references(() => users.id, { onDelete: 'no action', onUpdate: 'no action' }),
    addedAt: timestamp('added_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('idx_berkas_arsip_item_berkas_id').on(table.berkasId),
    index('idx_berkas_arsip_item_source_type').on(table.sourceType),
    index('idx_berkas_arsip_item_added_by').on(table.addedBy),
    uniqueIndex('berkas_arsip_item_dokumen_id_unique')
      .on(table.dokumenId)
      .where(sql`${table.dokumenId} is not null`),
    uniqueIndex('berkas_arsip_item_manual_arsip_id_unique')
      .on(table.manualArsipId)
      .where(sql`${table.manualArsipId} is not null`),
    check('berkas_arsip_item_source_type_check', sql`${table.sourceType} in ('WORKFLOW', 'MANUAL')`),
    check(
      'berkas_arsip_item_source_reference_check',
      sql`(${table.sourceType} = 'WORKFLOW' and ${table.dokumenId} is not null and ${table.manualArsipId} is null)
        or (${table.sourceType} = 'MANUAL' and ${table.manualArsipId} is not null and ${table.dokumenId} is null)`,
    ),
  ],
)

export const berkasArsipActivity = arsipSchema.table(
  'berkas_arsip_activity',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    berkasId: uuid('berkas_id')
      .notNull()
      .references(() => berkasArsip.id, { onDelete: 'no action', onUpdate: 'no action' }),
    eventType: text('event_type').$type<BerkasActivityEventType>().notNull(),
    actorUserId: uuid('actor_user_id')
      .references(() => users.id, { onDelete: 'no action', onUpdate: 'no action' }),
    sourceType: text('source_type').$type<ArchiveSourceType>(),
    workflowDocumentId: uuid('workflow_document_id')
      .references(() => dokumenTransaksi.id, { onDelete: 'no action', onUpdate: 'no action' }),
    manualDocumentId: uuid('manual_document_id')
      .references(() => manualArsip.id, { onDelete: 'no action', onUpdate: 'no action' }),
    catatan: text('catatan'),
    metadataSnapshot: jsonb('metadata_snapshot').$type<Record<string, unknown>>(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('idx_berkas_arsip_activity_berkas_created_at').on(table.berkasId, table.createdAt),
    index('idx_berkas_arsip_activity_event_type').on(table.eventType),
    index('idx_berkas_arsip_activity_actor_user_id').on(table.actorUserId),
    index('idx_berkas_arsip_activity_workflow_document_id').on(table.workflowDocumentId),
    index('idx_berkas_arsip_activity_manual_document_id').on(table.manualDocumentId),
    check(
      'berkas_arsip_activity_event_type_check',
      sql`${table.eventType} in (
        'BERKAS_DIBUKA',
        'DOKUMEN_PERSETUJUAN_DIKLASIFIKASIKAN',
        'DOKUMEN_MANUAL_DITAMBAHKAN',
        'BERKAS_DITUTUP',
        'METADATA_ARSIP_AKTIF_DIPERBARUI',
        'BERKAS_DIPINDAHKAN_KE_INAKTIF',
        'BERKAS_DIPINDAHKAN_KE_USUL_MUSNAH',
        'BERKAS_DIMUSNAHKAN',
        'TAUTAN_BERKAS_DIBUAT',
        'TAUTAN_BERKAS_DICABUT'
      )`,
    ),
    check(
      'berkas_arsip_activity_source_type_check',
      sql`${table.sourceType} is null or ${table.sourceType} in ('WORKFLOW', 'MANUAL')`,
    ),
    check(
      'berkas_arsip_activity_source_reference_check',
      sql`(${table.sourceType} is null and ${table.workflowDocumentId} is null and ${table.manualDocumentId} is null)
        or (${table.sourceType} = 'WORKFLOW' and ${table.workflowDocumentId} is not null and ${table.manualDocumentId} is null)
        or (${table.sourceType} = 'MANUAL' and ${table.manualDocumentId} is not null and ${table.workflowDocumentId} is null)`,
    ),
  ],
)

// Phase 13L adds nullable folder-level status_arsip only. Runtime close
// behavior will set AKTIF in a later phase, so CLOSED rows may remain null.
export type BerkasArsip = typeof berkasArsip.$inferSelect
export type NewBerkasArsip = typeof berkasArsip.$inferInsert
export type BerkasArsipItem = typeof berkasArsipItem.$inferSelect
export type NewBerkasArsipItem = typeof berkasArsipItem.$inferInsert
export type BerkasArsipActivity = typeof berkasArsipActivity.$inferSelect
export type NewBerkasArsipActivity = typeof berkasArsipActivity.$inferInsert
