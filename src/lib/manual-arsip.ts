import { readFile, stat } from 'node:fs/promises'
import { and, asc, desc, eq, sql, type SQL } from 'drizzle-orm'
import { db } from '#/db/client'
import {
  berkasArsip,
  berkasArsipActivity,
  berkasArsipItem,
  manualArsip,
  manualArsipAttachment,
  masterKlasifikasiArsip,
} from '#/db/schema/arsip'
import { ketuaTimAssignments, masterFungsi, masterKegiatan, masterKomponen } from '#/db/schema/master'
import {
  getLocalServerSession,
  hasAnyLocalRole,
  hasLocalRole,
  type LocalServerSession,
} from '#/lib/auth/local-server-auth'
import {
  ARCHIVE_STATUS,
  BERKAS_STATUS,
} from '#/lib/constants/archive-status'
import { ROLES } from '#/lib/constants/roles'
import { tandaiDokumenBerubah } from '#/lib/google-drive/tandai-perubahan'
import {
  addManualDocumentToOpenBerkas,
  BerkasArsipServiceError,
  getOrCreateOpenBerkasForKlasifikasi,
  type BerkasArsipRepository,
} from '#/lib/archive/berkas-arsip-service'
import {
  OperationalKlasifikasiSelectionError,
  validateOperationalKlasifikasiSelection,
} from '#/lib/archive/berkas-klasifikasi-eligibility'
import { statusForBerkasServiceError } from '#/lib/archive/berkas-arsip-api'
import { calculateManualArchiveRetentionDates } from '#/lib/archive/retention'
import { buildManualArsipAttachmentFilename } from '#/lib/archive/manual-arsip-attachment-filename'
import { manualArsipEffectiveStatusArsip } from '#/lib/archive/manual-arsip-effective-status'
import type {
  CreateManualArsipInput,
  ListManualArsipQuery,
  ManualArsipSafeMetadata,
} from '#/lib/schemas/manual-arsip'
import { updateManualArsipSchema } from '#/lib/schemas/manual-arsip'
import {
  createManualArsipAttachmentStorageDescriptors,
  isAllowedManualArsipAttachmentContentType,
} from '#/lib/storage/manual-arsip-upload'
import {
  assertSafeLogicalStoragePath,
  getLocalStorageRoot,
  resolvePhysicalStoragePath,
} from '#/lib/storage/local-storage-paths'
import {
  ManualArsipPendingAttachmentError,
  moveManualArsipPendingAttachments,
  prepareManualArsipPendingAttachments,
} from '#/lib/storage/manual-arsip-pending-attachments'
import {
  rollbackLocalAttachmentMovements,
  type LocalAttachmentMovedFile,
} from '#/lib/storage/local-attachment-replacement'

export const MANUAL_ARSIP_LIST_DEFAULT_LIMIT = 100

export class ManualArsipApiError extends Error {
  constructor(
    message: string,
    public readonly status: number,
  ) {
    super(message)
    this.name = 'ManualArsipApiError'
  }
}

export type ManualArsipNamedRefResponse = {
  id: string
  nama: string
}

export type ManualArsipListItemResponse = {
  id: string
  nama: string
  tanggal: string
  keterangan: string
  nominal_realisasi: number | null
  status_arsip: string
  fungsi: ManualArsipNamedRefResponse
  kegiatan: ManualArsipNamedRefResponse
  komponen: ManualArsipNamedRefResponse
  klasifikasi: {
    id: string | null
    nama: string | null
    nama_snapshot: string | null
  }
  created_by: string
  created_at: string
  updated_at: string
}

export type ManualArsipDetailResponse = ManualArsipListItemResponse & {
  metadata: ManualArsipSafeMetadata
  attachments: ManualArsipAttachmentResponse[]
}

export type ManualArsipUpdateResponse = ManualArsipListItemResponse & {
  metadata: ManualArsipSafeMetadata
}

export type ManualArsipAttachmentResponse = {
  id: string
  judul_lampiran: string
  original_filename: string
  content_type: string
  size_bytes: number
  created_at: string
}

export type ManualArsipAttachmentFilePurpose = 'preview' | 'download'

type NamedRefRow = {
  id: string
  nama: string
}

type KlasifikasiRow = {
  id: string
  nama: string
  kode: string | null
}

type ManualArsipAttachmentFileRow = {
  id: string
  judul_lampiran: string
  original_filename: string
  content_type: string
  size_bytes: number
  logical_path: string
}

type ManualArsipAttachmentFileReference = {
  id: string
  nama: string
  tanggal: string | Date | null
  status_arsip: string
  komponen_nama: string | null
  attachment: ManualArsipAttachmentFileRow
}

type ManualArsipPatchUpdateValues = {
  nama: string
  tanggal: string
  nomorSurat: string | null
  tanggalDiarsipkan: string | null
  keterangan: string
  fungsiId: string
  kegiatanId: string
  komponenId: string
  klasifikasiId: string
  klasifikasiKodeSnapshot: string | null
  klasifikasiNamaSnapshot: string
  retensiAktif: string | null
  retensiInaktif: string | null
  masaAktifBerakhir: string | null
  masaInaktifBerakhir: string | null
  nominalRealisasi: string | null
  metadata: ManualArsipSafeMetadata
  updatedAt: Date
}

type ManualArsipPatchUpdatedRow = {
  id: string
  nama: string
  tanggal: string
  nomor_surat: string | null
  tanggal_diarsipkan: string | null
  keterangan: string
  nominal_realisasi: string | number | null
  status_arsip: string
  fungsi_id: string
  kegiatan_id: string
  komponen_id: string
  klasifikasi_id: string | null
  klasifikasi_kode_snapshot: string | null
  klasifikasi_nama_snapshot: string | null
  retensi_aktif: string | null
  retensi_inaktif: string | null
  masa_aktif_berakhir: string | null
  masa_inaktif_berakhir: string | null
  archived_by: string | null
  metadata: unknown
  created_by: string
  created_at: Date | string | null
  updated_at: Date | string | null
}

type ManualArsipTransaction = Pick<typeof db, 'select' | 'insert' | 'update'>

export async function requireManualArsipApiSession(request: Request): Promise<LocalServerSession | Response> {
  const session = await getLocalServerSession(request)
  if (!session) return Response.json({ error: 'Unauthorized' }, { status: 401 })

  if (!hasLocalRole(session, ROLES.KEPALA_SUB_BAGIAN_UMUM)) {
    return Response.json({ error: 'Forbidden' }, { status: 403 })
  }

  return session
}

/**
 * Read-only guard for manual KSBU documents surfaced in the realisasi reports
 * (T-5/D-26): PJ Kinerja's Laporan Kinerja and PPK/PPSPM's Monitoring Nominal
 * Realisasi list them via /api/laporan/kinerja, so the same roles (plus KSBU,
 * who owns them) may open their detail and lampiran. Write access stays
 * KSBU-only through requireManualArsipApiSession.
 *
 * D-28: Laporan Kegiatan also lists them, so a Pegawai who is PJ Kegiatan may
 * open a manual document ONLY when its kegiatan is one they lead
 * (manual_arsip.kegiatan_id ↔ ketua_tim_assignments). Order: session (401) →
 * role → kegiatan ownership (403) → the route's own existence (404) and
 * destroyed (410) checks. A missing id is also 403 for a PJ Kegiatan, so the
 * response never reveals whether another kegiatan's document exists.
 */
export async function requireLaporanManualArsipSession(
  request: Request,
  manualArsipId: string,
): Promise<LocalServerSession | Response> {
  const session = await getLocalServerSession(request)
  if (!session) return Response.json({ error: 'Unauthorized' }, { status: 401 })

  if (hasAnyLocalRole(session, [
    ROLES.PENANGGUNG_JAWAB_KINERJA,
    ROLES.PPK,
    ROLES.PPSPM,
    ROLES.KEPALA_SUB_BAGIAN_UMUM,
  ])) {
    return session
  }

  if (
    hasLocalRole(session, ROLES.PEGAWAI)
    && isUuid(manualArsipId)
    && await isKetuaTimOfManualArsipKegiatan(session.user.id, manualArsipId)
  ) {
    return session
  }

  return Response.json({ error: 'Forbidden' }, { status: 403 })
}

async function isKetuaTimOfManualArsipKegiatan(userId: string, manualArsipId: string): Promise<boolean> {
  const rows = await db
    .select({ id: manualArsip.id })
    .from(manualArsip)
    .innerJoin(ketuaTimAssignments, eq(ketuaTimAssignments.kegiatanId, manualArsip.kegiatanId))
    .where(and(
      eq(manualArsip.id, manualArsipId),
      eq(ketuaTimAssignments.userId, userId),
    ))
    .limit(1)

  return rows.length > 0
}

export async function createManualArsipRecord(
  input: CreateManualArsipInput,
  createdBy: string,
): Promise<ManualArsipDetailResponse> {
  const hierarchy = await resolveManualArsipHierarchy(input.fungsi_id, input.kegiatan_id, input.komponen_id)
  const { fungsi, kegiatan, komponen } = hierarchy

  const klasifikasi = await findOperationalKlasifikasi(input.klasifikasi_id)

  const retentionDates = getManualArchiveRetentionDates(input)

  // Lampiran were uploaded to the pending area beforehand; check them all
  // before anything is written so a bad file never leaves a half-created arsip.
  const preparedAttachments = await prepareManualArsipPendingAttachments({
    ownerUserId: createdBy,
    attachments: input.attachments,
  }).catch((error) => {
    if (error instanceof ManualArsipPendingAttachmentError) {
      throw new ManualArsipApiError(error.message, error.status)
    }
    throw error
  })

  // Files moved pending -> final inside the transaction; kept here so a failed
  // commit can put them back in pending.
  const movedAttachments: LocalAttachmentMovedFile[] = []

  const created = await db.transaction(async (tx) => {
      const [source] = await tx
        .insert(manualArsip)
        .values({
          nama: input.nama,
          tanggal: input.tanggal,
          nomorSurat: input.nomor_surat,
          tanggalDiarsipkan: input.tanggal_diarsipkan,
          keterangan: input.keterangan,
          fungsiId: fungsi.id,
          kegiatanId: kegiatan.id,
          komponenId: komponen.id,
          klasifikasiId: klasifikasi.id,
          klasifikasiKodeSnapshot: klasifikasi.kode,
          klasifikasiNamaSnapshot: klasifikasi.nama,
          retensiAktif: input.retensi_aktif,
          retensiInaktif: input.retensi_inaktif,
          masaAktifBerakhir: retentionDates.masaAktifBerakhir,
          masaInaktifBerakhir: retentionDates.masaInaktifBerakhir,
          nominalRealisasi: normalizeNominalForWrite(input.nominal_realisasi),
          metadata: input.metadata ?? {},
          createdBy,
          archivedBy: input.tanggal_diarsipkan ? createdBy : null,
        })
        .returning({
          id: manualArsip.id,
          nama: manualArsip.nama,
          tanggal: manualArsip.tanggal,
          nomor_surat: manualArsip.nomorSurat,
          tanggal_diarsipkan: manualArsip.tanggalDiarsipkan,
          keterangan: manualArsip.keterangan,
          nominal_realisasi: manualArsip.nominalRealisasi,
          status_arsip: manualArsipEffectiveStatusArsip,
          fungsi_id: manualArsip.fungsiId,
          kegiatan_id: manualArsip.kegiatanId,
          komponen_id: manualArsip.komponenId,
          klasifikasi_id: manualArsip.klasifikasiId,
          klasifikasi_kode_snapshot: manualArsip.klasifikasiKodeSnapshot,
          klasifikasi_nama_snapshot: manualArsip.klasifikasiNamaSnapshot,
          retensi_aktif: manualArsip.retensiAktif,
          retensi_inaktif: manualArsip.retensiInaktif,
          masa_aktif_berakhir: manualArsip.masaAktifBerakhir,
          masa_inaktif_berakhir: manualArsip.masaInaktifBerakhir,
          archived_by: manualArsip.archivedBy,
          metadata: manualArsip.metadata,
          created_by: manualArsip.createdBy,
          created_at: manualArsip.createdAt,
          updated_at: manualArsip.updatedAt,
        })

      if (!source) {
        throw new Error('MANUAL_ARCHIVE_SOURCE_CREATE_FAILED')
      }

      const berkasRepository = createManualArchiveBerkasRepository(tx)
      const openBerkas = await getOrCreateOpenBerkasForKlasifikasi({
        klasifikasiId: klasifikasi.id,
        tahunAnggaran: input.tahun_anggaran,
        actorUserId: createdBy,
      }, { repository: berkasRepository })

      await addManualDocumentToOpenBerkas({
        berkasId: openBerkas.id,
        manualArsipId: source.id,
        actorUserId: createdBy,
      }, { repository: berkasRepository })
      await tandaiDokumenBerubah(tx, { manualArsipIds: [source.id], now: new Date() })

      if (preparedAttachments.length === 0) {
        return { source, attachments: [] }
      }

      const descriptors = createManualArsipAttachmentStorageDescriptors({
        files: preparedAttachments.map((attachment) => ({
          name: attachment.originalFilename,
          type: attachment.contentType,
          size: attachment.sizeBytes,
        })),
        manualArsipId: source.id,
        ownerUserId: createdBy,
      })

      const attachments = await insertManualArsipAttachmentRows(
        tx,
        source.id,
        createdBy,
        descriptors,
        preparedAttachments.map((attachment) => attachment.judulLampiran),
      )

      // Last step before commit: a failed move aborts the whole create.
      await moveManualArsipPendingAttachments({
        ownerUserId: createdBy,
        moves: preparedAttachments.map((attachment, index) => ({
          sourceLogicalPath: attachment.sourceLogicalPath,
          targetLogicalPath: descriptors[index].logicalPath,
        })),
        moved: movedAttachments,
      })

      return { source, attachments }
  }).catch(async (error) => {
    if (movedAttachments.length > 0) {
      const rollback = await rollbackLocalAttachmentMovements([...movedAttachments])
      if (!rollback.ok) {
        console.error('[manual-arsip] Pending attachment rollback failed after transaction failure')
      }
    }

    if (error instanceof BerkasArsipServiceError) {
      throw new ManualArsipApiError(error.message, statusForBerkasServiceError(error))
    }

    if (error instanceof ManualArsipPendingAttachmentError) {
      throw new ManualArsipApiError(error.message, error.status)
    }

    throw error
  })

  if (!created) {
    throw new ManualArsipApiError('Gagal membuat dokumen manual', 500)
  }

  return {
    ...toManualArsipListItem(created.source, { fungsi, kegiatan, komponen }, klasifikasi),
    metadata: sanitizeMetadata(created.source.metadata),
    attachments: created.attachments.map((attachment) => ({
      id: attachment.id,
      judul_lampiran: attachment.judul_lampiran,
      original_filename: attachment.original_filename,
      content_type: attachment.content_type,
      size_bytes: attachment.size_bytes,
      created_at: isoDateString(attachment.created_at),
    })),
  }
}

function createManualArchiveBerkasRepository(
  tx: ManualArsipTransaction,
): BerkasArsipRepository {
  return {
    async findKlasifikasiForOperationalSelection(id) {
      const [row] = await tx
        .select({
          id: masterKlasifikasiArsip.id,
          kode: masterKlasifikasiArsip.kode,
          nama: masterKlasifikasiArsip.nama,
          isActive: masterKlasifikasiArsip.isActive,
        })
        .from(masterKlasifikasiArsip)
        .where(eq(masterKlasifikasiArsip.id, id))
        .limit(1)

      if (!row) return null

      const [child] = await tx
        .select({ id: masterKlasifikasiArsip.id })
        .from(masterKlasifikasiArsip)
        .where(eq(masterKlasifikasiArsip.parentId, id))
        .limit(1)

      return {
        ...row,
        hasChildren: Boolean(child),
      }
    },

    async findOpenBerkasByKlasifikasiId(klasifikasiId, tahunAnggaran) {
      const [row] = await tx
        .select()
        .from(berkasArsip)
        .where(and(
          eq(berkasArsip.klasifikasiId, klasifikasiId),
          eq(berkasArsip.tahunAnggaran, tahunAnggaran),
          eq(berkasArsip.statusBerkas, BERKAS_STATUS.OPEN),
        ))
        .limit(1)

      return row ?? null
    },

    async findBerkasByKlasifikasiId(klasifikasiId, tahunAnggaran) {
      return tx
        .select()
        .from(berkasArsip)
        .where(and(
          eq(berkasArsip.klasifikasiId, klasifikasiId),
          eq(berkasArsip.tahunAnggaran, tahunAnggaran),
        ))
    },

    async insertOpenBerkas(input) {
      const [row] = await tx
        .insert(berkasArsip)
        .values({
          klasifikasiId: input.klasifikasi.id,
          tahunAnggaran: input.tahunAnggaran,
          klasifikasiKodeSnapshot: input.klasifikasi.kode,
          klasifikasiNamaSnapshot: input.klasifikasi.nama,
          statusBerkas: BERKAS_STATUS.OPEN,
          createdBy: input.actorUserId,
        })
        // Loses the race quietly (no aborted transaction); caller re-reads.
        .onConflictDoNothing({ target: [berkasArsip.klasifikasiId, berkasArsip.tahunAnggaran] })
        .returning()

      return row ?? null
    },

    async findBerkasById(id) {
      const [row] = await tx
        .select()
        .from(berkasArsip)
        .where(eq(berkasArsip.id, id))
        .limit(1)

      return row ?? null
    },

    async findWorkflowSource() {
      throw new Error('WORKFLOW_SOURCE_NOT_SUPPORTED_IN_MANUAL_ARCHIVE_CREATE')
    },

    async findManualSource(manualArsipId) {
      const [row] = await tx
        .select({
          id: manualArsip.id,
          klasifikasiId: manualArsip.klasifikasiId,
        })
        .from(manualArsip)
        .where(eq(manualArsip.id, manualArsipId))
        .limit(1)

      return row ?? null
    },

    async insertBerkasItem(input) {
      const [row] = await tx
        .insert(berkasArsipItem)
        .values({
          berkasId: input.berkasId,
          sourceType: input.sourceType,
          dokumenId: input.dokumenId,
          manualArsipId: input.manualArsipId,
          addedBy: input.actorUserId,
        })
        .returning()

      if (!row) throw new Error('BERKAS_ITEM_CREATE_FAILED')
      return row
    },

    async countBerkasItems(berkasId) {
      const [row] = await tx
        .select({ count: sql<number>`count(*)::int` })
        .from(berkasArsipItem)
        .where(eq(berkasArsipItem.berkasId, berkasId))

      return Number(row?.count ?? 0)
    },

    async closeOpenBerkas(input) {
      const [row] = await tx
        .update(berkasArsip)
        .set({
          statusBerkas: BERKAS_STATUS.CLOSED,
          nomorSpm: input.plan.nomorSpm,
          retensiAktif: input.plan.retensiAktif,
          retensiInaktif: input.plan.retensiInaktif,
          masaAktifBerakhir: input.plan.masaAktifBerakhir,
          masaInaktifBerakhir: input.plan.masaInaktifBerakhir,
          closedAt: input.plan.closedAt,
          closedBy: input.actorUserId,
          updatedAt: new Date(),
        })
        .where(and(
          eq(berkasArsip.id, input.berkasId),
          eq(berkasArsip.statusBerkas, BERKAS_STATUS.OPEN),
        ))
        .returning()

      return row ?? null
    },

    async updateActiveBerkasMetadata() {
      throw new Error('BERKAS_METADATA_NOT_SUPPORTED_IN_MANUAL_ARCHIVE_CREATE')
    },

    async updateBerkasArchiveStatus() {
      throw new Error('BERKAS_LIFECYCLE_NOT_SUPPORTED_IN_MANUAL_ARCHIVE_CREATE')
    },

    async appendBerkasActivity(input) {
      await tx
        .insert(berkasArsipActivity)
        .values({
          berkasId: input.berkasId,
          eventType: input.eventType,
          actorUserId: input.actorUserId,
          sourceType: input.sourceType ?? null,
          workflowDocumentId: input.workflowDocumentId ?? null,
          manualDocumentId: input.manualDocumentId ?? null,
          catatan: input.catatan ?? null,
          metadataSnapshot: input.metadataSnapshot ?? null,
        })
    },
  }
}

export async function listManualArsipRecords(
  query: ListManualArsipQuery,
): Promise<ManualArsipListItemResponse[]> {
  const filters: SQL[] = []

  if (query.fungsi_id) filters.push(eq(manualArsip.fungsiId, query.fungsi_id))
  if (query.kegiatan_id) filters.push(eq(manualArsip.kegiatanId, query.kegiatan_id))
  if (query.komponen_id) filters.push(eq(manualArsip.komponenId, query.komponen_id))
  if (query.klasifikasi_id) filters.push(eq(manualArsip.klasifikasiId, query.klasifikasi_id))
  // D-29: status arsip dokumen manual mengikuti berkasnya (status efektif).
  if (query.status_arsip) filters.push(eq(manualArsipEffectiveStatusArsip, query.status_arsip))

  let builder = db
    .select({
      id: manualArsip.id,
      nama: manualArsip.nama,
      tanggal: manualArsip.tanggal,
      keterangan: manualArsip.keterangan,
      nominal_realisasi: manualArsip.nominalRealisasi,
      status_arsip: manualArsipEffectiveStatusArsip,
      fungsi_id: manualArsip.fungsiId,
      fungsi_nama: masterFungsi.nama,
      kegiatan_id: manualArsip.kegiatanId,
      kegiatan_nama: masterKegiatan.nama,
      komponen_id: manualArsip.komponenId,
      komponen_nama: masterKomponen.nama,
      klasifikasi_id: manualArsip.klasifikasiId,
      klasifikasi_nama: masterKlasifikasiArsip.nama,
      klasifikasi_nama_snapshot: manualArsip.klasifikasiNamaSnapshot,
      created_by: manualArsip.createdBy,
      created_at: manualArsip.createdAt,
      updated_at: manualArsip.updatedAt,
    })
    .from(manualArsip)
    .leftJoin(masterFungsi, eq(manualArsip.fungsiId, masterFungsi.id))
    .leftJoin(masterKegiatan, eq(manualArsip.kegiatanId, masterKegiatan.id))
    .leftJoin(masterKomponen, eq(manualArsip.komponenId, masterKomponen.id))
    .leftJoin(masterKlasifikasiArsip, eq(manualArsip.klasifikasiId, masterKlasifikasiArsip.id))
    .$dynamic()

  if (filters.length > 0) {
    builder = builder.where(and(...filters))
  }

  const rows = await builder
    .orderBy(desc(manualArsip.tanggal), desc(manualArsip.updatedAt))
    .limit(query.limit)

  return rows.map((row) => ({
    id: row.id,
    nama: row.nama,
    tanggal: row.tanggal,
    keterangan: row.keterangan,
    nominal_realisasi: normalizeNumericValue(row.nominal_realisasi),
    status_arsip: row.status_arsip,
    fungsi: { id: row.fungsi_id, nama: row.fungsi_nama ?? '' },
    kegiatan: { id: row.kegiatan_id, nama: row.kegiatan_nama ?? '' },
    komponen: { id: row.komponen_id, nama: row.komponen_nama ?? '' },
    klasifikasi: {
      id: row.klasifikasi_id,
      nama: row.klasifikasi_nama ?? row.klasifikasi_nama_snapshot,
      nama_snapshot: row.klasifikasi_nama_snapshot,
    },
    created_by: row.created_by,
    created_at: isoDateString(row.created_at),
    updated_at: isoDateString(row.updated_at),
  }))
}

export async function getManualArsipDetail(
  id: string,
): Promise<ManualArsipDetailResponse | null> {
  const [row] = await db
    .select({
      id: manualArsip.id,
      nama: manualArsip.nama,
      tanggal: manualArsip.tanggal,
      keterangan: manualArsip.keterangan,
      nominal_realisasi: manualArsip.nominalRealisasi,
      status_arsip: manualArsipEffectiveStatusArsip,
      fungsi_id: manualArsip.fungsiId,
      fungsi_nama: masterFungsi.nama,
      kegiatan_id: manualArsip.kegiatanId,
      kegiatan_nama: masterKegiatan.nama,
      komponen_id: manualArsip.komponenId,
      komponen_nama: masterKomponen.nama,
      klasifikasi_id: manualArsip.klasifikasiId,
      klasifikasi_nama: masterKlasifikasiArsip.nama,
      klasifikasi_nama_snapshot: manualArsip.klasifikasiNamaSnapshot,
      metadata: manualArsip.metadata,
      created_by: manualArsip.createdBy,
      created_at: manualArsip.createdAt,
      updated_at: manualArsip.updatedAt,
    })
    .from(manualArsip)
    .leftJoin(masterFungsi, eq(manualArsip.fungsiId, masterFungsi.id))
    .leftJoin(masterKegiatan, eq(manualArsip.kegiatanId, masterKegiatan.id))
    .leftJoin(masterKomponen, eq(manualArsip.komponenId, masterKomponen.id))
    .leftJoin(masterKlasifikasiArsip, eq(manualArsip.klasifikasiId, masterKlasifikasiArsip.id))
    .where(eq(manualArsip.id, id))
    .limit(1)

  if (!row) return null

  const attachments = await db
    .select({
      id: manualArsipAttachment.id,
      judul_lampiran: manualArsipAttachment.judulLampiran,
      original_filename: manualArsipAttachment.originalFilename,
      content_type: manualArsipAttachment.contentType,
      size_bytes: manualArsipAttachment.sizeBytes,
      created_at: manualArsipAttachment.createdAt,
    })
    .from(manualArsipAttachment)
    .where(eq(manualArsipAttachment.manualArsipId, id))
    .orderBy(asc(manualArsipAttachment.createdAt))

  return {
    id: row.id,
    nama: row.nama,
    tanggal: row.tanggal,
    keterangan: row.keterangan,
    nominal_realisasi: normalizeNumericValue(row.nominal_realisasi),
    status_arsip: row.status_arsip,
    fungsi: { id: row.fungsi_id, nama: row.fungsi_nama ?? '' },
    kegiatan: { id: row.kegiatan_id, nama: row.kegiatan_nama ?? '' },
    komponen: { id: row.komponen_id, nama: row.komponen_nama ?? '' },
    klasifikasi: {
      id: row.klasifikasi_id,
      nama: row.klasifikasi_nama ?? row.klasifikasi_nama_snapshot,
      nama_snapshot: row.klasifikasi_nama_snapshot,
    },
    metadata: sanitizeMetadata(row.metadata),
    attachments: attachments.map((attachment) => ({
      id: attachment.id,
      judul_lampiran: attachment.judul_lampiran,
      original_filename: attachment.original_filename,
      content_type: attachment.content_type,
      size_bytes: attachment.size_bytes,
      created_at: isoDateString(attachment.created_at),
    })),
    created_by: row.created_by,
    created_at: isoDateString(row.created_at),
    updated_at: isoDateString(row.updated_at),
  }
}

export async function updateManualArsipRecord(
  id: string,
  rawInput: unknown,
): Promise<ManualArsipUpdateResponse> {
  const [existing] = await db
    .select({
      id: manualArsip.id,
      status_arsip: manualArsipEffectiveStatusArsip,
    })
    .from(manualArsip)
    .where(eq(manualArsip.id, id))
    .limit(1)

  if (!existing) {
    throw new ManualArsipApiError('Dokumen manual tidak ditemukan', 404)
  }

  if (existing.status_arsip !== ARCHIVE_STATUS.AKTIF) {
    throw new ManualArsipApiError('Dokumen manual hanya dapat diedit saat status AKTIF', 409)
  }

  const parsed = updateManualArsipSchema.safeParse(rawInput)
  if (!parsed.success) {
    throw new ManualArsipApiError(parsed.error.issues[0].message, 400)
  }

  const input = parsed.data
  const hierarchy = await resolveManualArsipHierarchy(input.fungsi_id, input.kegiatan_id, input.komponen_id)
  const { fungsi, kegiatan, komponen } = hierarchy

  const klasifikasi = await findOperationalKlasifikasi(input.klasifikasi_id)

  const retentionDates = getManualArchiveRetentionDates(input)

  const updateValues: ManualArsipPatchUpdateValues = {
    nama: input.nama,
    tanggal: input.tanggal,
    nomorSurat: input.nomor_surat,
    tanggalDiarsipkan: input.tanggal_diarsipkan,
    keterangan: input.keterangan,
    fungsiId: fungsi.id,
    kegiatanId: kegiatan.id,
    komponenId: komponen.id,
    klasifikasiId: klasifikasi.id,
    klasifikasiKodeSnapshot: klasifikasi.kode,
    klasifikasiNamaSnapshot: klasifikasi.nama,
    retensiAktif: input.retensi_aktif,
    retensiInaktif: input.retensi_inaktif,
    masaAktifBerakhir: retentionDates.masaAktifBerakhir,
    masaInaktifBerakhir: retentionDates.masaInaktifBerakhir,
    nominalRealisasi: normalizeNominalForWrite(input.nominal_realisasi),
    metadata: input.metadata ?? {},
    updatedAt: new Date(),
  }

  const updated = await db.transaction(async (tx) => {
    const row = await updateManualArsipSourceRecord(tx, { id, updateValues })
    if (row) await tandaiDokumenBerubah(tx, { manualArsipIds: [id], now: new Date() })
    return row
  })

  if (!updated) {
    throw new ManualArsipApiError('Dokumen manual hanya dapat diedit saat status AKTIF', 409)
  }

  return {
    ...toManualArsipListItem(updated, { fungsi, kegiatan, komponen }, klasifikasi),
    metadata: sanitizeMetadata(updated.metadata),
  }
}

async function updateManualArsipSourceRecord(tx: ManualArsipTransaction, {
  id,
  updateValues,
}: {
  id: string
  updateValues: ManualArsipPatchUpdateValues
}): Promise<ManualArsipPatchUpdatedRow | null> {
  const [updated] = await tx
    .update(manualArsip)
    .set(updateValues)
    .where(and(
      eq(manualArsip.id, id),
      // D-29: hanya bisa diedit selama BERKASNYA masih aktif.
      eq(manualArsipEffectiveStatusArsip, ARCHIVE_STATUS.AKTIF),
    ))
    .returning({
      id: manualArsip.id,
      nama: manualArsip.nama,
      tanggal: manualArsip.tanggal,
      nomor_surat: manualArsip.nomorSurat,
      tanggal_diarsipkan: manualArsip.tanggalDiarsipkan,
      keterangan: manualArsip.keterangan,
      nominal_realisasi: manualArsip.nominalRealisasi,
      status_arsip: manualArsipEffectiveStatusArsip,
      fungsi_id: manualArsip.fungsiId,
      kegiatan_id: manualArsip.kegiatanId,
      komponen_id: manualArsip.komponenId,
      klasifikasi_id: manualArsip.klasifikasiId,
      klasifikasi_kode_snapshot: manualArsip.klasifikasiKodeSnapshot,
      klasifikasi_nama_snapshot: manualArsip.klasifikasiNamaSnapshot,
      retensi_aktif: manualArsip.retensiAktif,
      retensi_inaktif: manualArsip.retensiInaktif,
      masa_aktif_berakhir: manualArsip.masaAktifBerakhir,
      masa_inaktif_berakhir: manualArsip.masaInaktifBerakhir,
      archived_by: manualArsip.archivedBy,
      metadata: manualArsip.metadata,
      created_by: manualArsip.createdBy,
      created_at: manualArsip.createdAt,
      updated_at: manualArsip.updatedAt,
    })

  return updated ?? null
}

function insertManualArsipAttachmentRows(
  tx: ManualArsipTransaction,
  manualArsipId: string,
  createdBy: string,
  descriptors: ReturnType<typeof createManualArsipAttachmentStorageDescriptors>,
  normalizedTitles: string[],
) {
  return tx
    .insert(manualArsipAttachment)
    .values(descriptors.map((descriptor, index) => ({
      manualArsipId,
      logicalPath: descriptor.logicalPath,
      originalFilename: descriptor.originalFilename,
      judulLampiran: normalizedTitles[index],
      contentType: descriptor.contentType,
      sizeBytes: descriptor.sizeBytes,
      createdBy,
      metadata: {},
    })))
    .returning({
      id: manualArsipAttachment.id,
      judul_lampiran: manualArsipAttachment.judulLampiran,
      original_filename: manualArsipAttachment.originalFilename,
      content_type: manualArsipAttachment.contentType,
      size_bytes: manualArsipAttachment.sizeBytes,
      created_at: manualArsipAttachment.createdAt,
    })
}

export async function createManualArsipAttachmentFileResponse({
  manualArsipId,
  attachmentId,
  purpose,
  root,
}: {
  manualArsipId: string
  attachmentId: string
  purpose: ManualArsipAttachmentFilePurpose
  root?: string
}): Promise<Response> {
  const reference = await loadManualArsipAttachmentFileReference(manualArsipId, attachmentId)

  if (!reference) {
    return secureJsonError('Lampiran dokumen manual tidak ditemukan', 404)
  }

  if (reference.status_arsip === ARCHIVE_STATUS.DIMUSNAHKAN) {
    return secureJsonError('File lampiran tidak tersedia - file berkas telah dibersihkan', 410)
  }

  const normalizedContentType = reference.attachment.content_type.trim().toLowerCase()
  if (!isAllowedManualArsipAttachmentContentType(normalizedContentType)) {
    return secureJsonError('File lampiran tidak ditemukan', 404)
  }

  let physicalPath: string
  try {
    const logicalPath = assertSafeLogicalStoragePath(reference.attachment.logical_path)
    physicalPath = resolvePhysicalStoragePath(root ?? getLocalStorageRoot(), logicalPath)
  } catch {
    return secureJsonError('File lampiran tidak ditemukan', 404)
  }

  let fileSize: number
  try {
    const fileStat = await stat(physicalPath)
    if (!fileStat.isFile()) {
      return secureJsonError('File lampiran tidak ditemukan', 404)
    }
    fileSize = fileStat.size
  } catch (error) {
    if (isMissingFileError(error)) {
      return secureJsonError('File lampiran tidak ditemukan', 404)
    }

    return secureJsonError('Gagal mengakses file lampiran', 500)
  }

  let fileContent: Buffer
  try {
    fileContent = await readFile(physicalPath)
  } catch {
    return secureJsonError('Gagal mengakses file lampiran', 500)
  }

  const headers = secureFileHeaders()
  headers.set('Content-Type', normalizedContentType)
  headers.set('Content-Disposition', buildManualArsipAttachmentContentDisposition(reference, purpose))
  headers.set('Content-Length', String(fileContent.byteLength || fileSize))

  // View over the same memory (no copy); readFile never returns a SharedArrayBuffer.
  const body = new Uint8Array(fileContent.buffer as ArrayBuffer, fileContent.byteOffset, fileContent.byteLength)

  return new Response(body, {
    status: 200,
    headers,
  })
}

export function isUuid(value: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value)
}

export function toSafeErrorLog(error: unknown): Record<string, unknown> {
  if (!error || typeof error !== 'object') return { type: typeof error }

  const candidate = error as {
    code?: unknown
    name?: unknown
  }

  return {
    name: typeof candidate.name === 'string' ? candidate.name : undefined,
    code: typeof candidate.code === 'string' ? candidate.code : undefined,
  }
}

/**
 * Validates and resolves the Fungsi -> Kegiatan -> Komponen chain for a
 * manual arsip write: each level must exist, be active, and be consistent
 * with its declared parent.
 */
async function resolveManualArsipHierarchy(
  fungsiId: string,
  kegiatanId: string,
  komponenId: string,
): Promise<{ fungsi: NamedRefRow; kegiatan: NamedRefRow; komponen: NamedRefRow }> {
  const [fungsi] = await db
    .select({ id: masterFungsi.id, nama: masterFungsi.nama })
    .from(masterFungsi)
    .where(and(eq(masterFungsi.id, fungsiId), eq(masterFungsi.isActive, true)))
    .limit(1)

  if (!fungsi) {
    throw new ManualArsipApiError('Fungsi tidak ditemukan atau tidak aktif', 400)
  }

  const [kegiatan] = await db
    .select({ id: masterKegiatan.id, nama: masterKegiatan.nama, fungsi_id: masterKegiatan.fungsiId })
    .from(masterKegiatan)
    .where(and(eq(masterKegiatan.id, kegiatanId), eq(masterKegiatan.isActive, true)))
    .limit(1)

  if (!kegiatan) {
    throw new ManualArsipApiError('Kegiatan tidak ditemukan atau tidak aktif', 400)
  }

  if (kegiatan.fungsi_id !== fungsiId) {
    throw new ManualArsipApiError('Kegiatan tidak sesuai dengan fungsi', 400)
  }

  const [komponen] = await db
    .select({ id: masterKomponen.id, nama: masterKomponen.nama, kegiatan_id: masterKomponen.kegiatanId })
    .from(masterKomponen)
    .where(and(eq(masterKomponen.id, komponenId), eq(masterKomponen.isActive, true)))
    .limit(1)

  if (!komponen) {
    throw new ManualArsipApiError('Komponen tidak ditemukan atau tidak aktif', 400)
  }

  if (komponen.kegiatan_id !== kegiatanId) {
    throw new ManualArsipApiError('Komponen tidak sesuai dengan kegiatan', 400)
  }

  return {
    fungsi: { id: fungsi.id, nama: fungsi.nama },
    kegiatan: { id: kegiatan.id, nama: kegiatan.nama },
    komponen: { id: komponen.id, nama: komponen.nama },
  }
}

async function findOperationalKlasifikasi(id: string): Promise<KlasifikasiRow> {
  try {
    return await validateOperationalKlasifikasiSelection(id)
  } catch (error) {
    if (error instanceof OperationalKlasifikasiSelectionError) {
      throw new ManualArsipApiError(error.message, 400)
    }

    throw error
  }
}

function toManualArsipListItem(
  row: {
    id: string
    nama: string
    tanggal: string
    keterangan: string
    nominal_realisasi: string | number | null
    status_arsip: string
    fungsi_id: string
    kegiatan_id: string
    komponen_id: string
    klasifikasi_id: string | null
    klasifikasi_nama_snapshot: string | null
    created_by: string
    created_at: Date | string | null
    updated_at: Date | string | null
  },
  hierarchy: { fungsi: NamedRefRow; kegiatan: NamedRefRow; komponen: NamedRefRow },
  klasifikasi: KlasifikasiRow | null,
): ManualArsipListItemResponse {
  return {
    id: row.id,
    nama: row.nama,
    tanggal: row.tanggal,
    keterangan: row.keterangan,
    nominal_realisasi: normalizeNumericValue(row.nominal_realisasi),
    status_arsip: row.status_arsip,
    fungsi: hierarchy.fungsi,
    kegiatan: hierarchy.kegiatan,
    komponen: hierarchy.komponen,
    klasifikasi: {
      id: row.klasifikasi_id,
      nama: klasifikasi?.nama ?? row.klasifikasi_nama_snapshot,
      nama_snapshot: row.klasifikasi_nama_snapshot,
    },
    created_by: row.created_by,
    created_at: isoDateString(row.created_at),
    updated_at: isoDateString(row.updated_at),
  }
}

function normalizeNominalForWrite(value: number | null | undefined): string | null {
  if (value === null || value === undefined) return null
  return value.toString()
}

function getManualArchiveRetentionDates(input: Pick<
  CreateManualArsipInput,
  'tanggal_diarsipkan' | 'retensi_aktif' | 'retensi_inaktif'
>): {
  masaAktifBerakhir: string | null
  masaInaktifBerakhir: string | null
} {
  if (!input.tanggal_diarsipkan || !input.retensi_aktif || !input.retensi_inaktif) {
    return {
      masaAktifBerakhir: null,
      masaInaktifBerakhir: null,
    }
  }

  return calculateManualArchiveRetentionDates({
    tanggalDiarsipkan: input.tanggal_diarsipkan,
    retensiAktif: input.retensi_aktif,
    retensiInaktif: input.retensi_inaktif,
  })
}

function normalizeNumericValue(value: string | number | null): number | null {
  if (value === null) return null
  if (typeof value === 'number') return Number.isFinite(value) ? value : null

  const parsed = Number(value)
  return Number.isFinite(parsed) ? parsed : null
}

function sanitizeMetadata(value: unknown): ManualArsipSafeMetadata {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {}
  return value as ManualArsipSafeMetadata
}

function isoDateString(value: Date | string | null): string {
  if (value instanceof Date) return value.toISOString()
  if (typeof value === 'string') return value
  return ''
}

async function loadManualArsipAttachmentFileReference(
  manualArsipId: string,
  attachmentId: string,
): Promise<ManualArsipAttachmentFileReference | null> {
  const [parent] = await db
    .select({
      id: manualArsip.id,
      nama: manualArsip.nama,
      tanggal: manualArsip.tanggal,
      status_arsip: manualArsipEffectiveStatusArsip,
      komponen_nama: masterKomponen.nama,
    })
    .from(manualArsip)
    .leftJoin(masterKomponen, eq(manualArsip.komponenId, masterKomponen.id))
    .where(eq(manualArsip.id, manualArsipId))
    .limit(1)

  if (!parent) return null

  const [attachment] = await db
    .select({
      id: manualArsipAttachment.id,
      judul_lampiran: manualArsipAttachment.judulLampiran,
      original_filename: manualArsipAttachment.originalFilename,
      content_type: manualArsipAttachment.contentType,
      size_bytes: manualArsipAttachment.sizeBytes,
      logical_path: manualArsipAttachment.logicalPath,
    })
    .from(manualArsipAttachment)
    .where(and(
      eq(manualArsipAttachment.id, attachmentId),
      eq(manualArsipAttachment.manualArsipId, manualArsipId),
    ))
    .limit(1)

  if (!attachment) return null

  return {
    id: parent.id,
    nama: parent.nama,
    tanggal: parent.tanggal,
    status_arsip: parent.status_arsip,
    komponen_nama: parent.komponen_nama ?? null,
    attachment,
  }
}

function secureJsonError(message: string, status: number): Response {
  return Response.json({ error: message }, {
    status,
    headers: secureFileHeaders(),
  })
}

function secureFileHeaders(): Headers {
  return new Headers({
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
  })
}

function buildManualArsipAttachmentContentDisposition(
  reference: ManualArsipAttachmentFileReference,
  purpose: ManualArsipAttachmentFilePurpose,
): string {
  const disposition = purpose === 'download' ? 'attachment' : 'inline'
  const filename = resolveManualArsipAttachmentPolicyFilename(reference)

  return `${disposition}; filename="${filename}"`
}

function resolveManualArsipAttachmentPolicyFilename(
  reference: ManualArsipAttachmentFileReference,
): string {
  return buildManualArsipAttachmentFilename(reference.attachment, reference)
}

function isMissingFileError(error: unknown): boolean {
  return typeof error === 'object'
    && error !== null
    && 'code' in error
    && (error.code === 'ENOENT' || error.code === 'ENOTDIR')
}
