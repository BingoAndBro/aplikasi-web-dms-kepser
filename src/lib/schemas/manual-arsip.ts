import { z } from 'zod'
import { PENAMBAHAN_DOKUMEN_MAX_LAMPIRAN } from '#/lib/upload/document-upload-policy'
import {
  MANUAL_ARCHIVE_RETENTION_LABELS,
  isDateOnlyString,
} from '#/lib/archive/retention'
import { ARCHIVE_STATUS_VALUES } from '#/lib/constants/archive-status'

const METADATA_FORBIDDEN_KEYS = new Set([
  'nama',
  'tanggal',
  'nomor_surat',
  'nomorSurat',
  'tanggal_diarsipkan',
  'tanggalDiarsipkan',
  'keterangan',
  'fungsi_id',
  'fungsiId',
  'kegiatan_id',
  'kegiatanId',
  'komponen_id',
  'komponenId',
  'klasifikasi_id',
  'klasifikasiId',
  'canonical_arsip_id',
  'canonicalArsipId',
  'klasifikasi_kode_snapshot',
  'klasifikasiKodeSnapshot',
  'klasifikasi_nama_snapshot',
  'klasifikasiNamaSnapshot',
  'nominal_realisasi',
  'nominalRealisasi',
  'retensi_aktif',
  'retensiAktif',
  'retensi_inaktif',
  'retensiInaktif',
  'masa_aktif_berakhir',
  'masaAktifBerakhir',
  'masa_inaktif_berakhir',
  'masaInaktifBerakhir',
  'status_arsip',
  'statusArsip',
  'created_by',
  'createdBy',
  'archived_by',
  'archivedBy',
  'logical_path',
  'logicalPath',
  'physical_path',
  'physicalPath',
  'storage_root',
  'storageRoot',
  'file_url',
  'fileUrl',
  'signed_url',
  'signedUrl',
  'token',
  'file_token',
  'fileToken',
])

export const MANUAL_ARSIP_ATTACHMENT_REQUIRED_MESSAGE = 'Minimal 1 lampiran wajib diunggah'

const REQUIRED_NOMINAL_MESSAGE = 'Nominal realisasi wajib diisi'
const POSITIVE_NOMINAL_MESSAGE = 'Nominal realisasi harus lebih dari 0'

const optionalTrimmedString = (maxLength: number, message: string) => z
  .preprocess((value) => typeof value === 'string' ? value.trim() : value, z.string().max(maxLength, message).nullish())
  .transform((value) => value || null)

const optionalDateOnlyString = (message: string) => z
  .preprocess((value) => value === '' ? null : value, z.string().refine(isDateOnlyString, message).nullish())
  .transform((value) => value ?? null)

const optionalRetentionLabel = (message: string) => z
  .preprocess(
    (value) => value === '' ? null : value,
    z.enum(MANUAL_ARCHIVE_RETENTION_LABELS, { message }).nullish(),
  )
  .transform((value) => value ?? null)

export const manualArsipSafeMetadataSchema = z
  .record(z.string(), z.unknown())
  .superRefine((value, ctx) => {
    const validation = validateSafeJsonObject(value)
    if (!validation.ok) {
      ctx.addIssue({
        code: 'custom',
        message: validation.message,
      })
    }
  })

const manualArsipFieldShape = {
  nama: z.string().trim().min(1, 'Nama dokumen wajib diisi').max(255),
  tanggal: z.string().refine(isDateOnlyString, 'Tanggal harus valid dengan format YYYY-MM-DD'),
  nomor_surat: optionalTrimmedString(120, 'Nomor surat maksimal 120 karakter').optional(),
  tanggal_diarsipkan: optionalDateOnlyString('Tanggal harus valid dengan format YYYY-MM-DD').optional(),
  keterangan: z.string().trim().min(1, 'Keterangan wajib diisi'),
  fungsi_id: z.string().uuid('Fungsi tidak valid'),
  kegiatan_id: z.string().uuid('Kegiatan tidak valid'),
  komponen_id: z.string().uuid('Komponen tidak valid'),
  klasifikasi_id: z.string({ error: 'Jenis pembayaran wajib dipilih' }).uuid('Jenis pembayaran tidak valid'),
  tahun_anggaran: z.number({ error: 'Tahun anggaran wajib dipilih' }).int().min(2000).max(2100),
  retensi_aktif: optionalRetentionLabel('Retensi aktif tidak valid'),
  retensi_inaktif: optionalRetentionLabel('Retensi inaktif tidak valid'),
  nominal_realisasi: z.unknown(),
  metadata: manualArsipSafeMetadataSchema.optional(),
}

type ManualArsipFieldValues = z.infer<z.ZodObject<typeof manualArsipFieldShape>>

function refineManualArsipFields(value: ManualArsipFieldValues, ctx: z.RefinementCtx) {
  const hasNominal = Object.prototype.hasOwnProperty.call(value, 'nominal_realisasi')
  const nominal = value.nominal_realisasi

  if (!hasNominal || nominal === null || nominal === undefined || nominal === '') {
    ctx.addIssue({
      code: 'custom',
      path: ['nominal_realisasi'],
      message: REQUIRED_NOMINAL_MESSAGE,
    })
    return
  }

  if (typeof nominal !== 'number' || !Number.isFinite(nominal)) {
    ctx.addIssue({
      code: 'custom',
      path: ['nominal_realisasi'],
      message: 'Nominal realisasi harus berupa angka',
    })
    return
  }

  if (!Number.isInteger(nominal)) {
    ctx.addIssue({
      code: 'custom',
      path: ['nominal_realisasi'],
      message: 'Nominal realisasi harus berupa bilangan bulat',
    })
    return
  }

  if (nominal <= 0) {
    ctx.addIssue({
      code: 'custom',
      path: ['nominal_realisasi'],
      message: POSITIVE_NOMINAL_MESSAGE,
    })
  }

  const hasFinalRetentionMetadata = Boolean(
    value.tanggal_diarsipkan || value.retensi_aktif || value.retensi_inaktif,
  )
  const hasCompleteFinalRetentionMetadata = Boolean(
    value.tanggal_diarsipkan && value.retensi_aktif && value.retensi_inaktif,
  )

  if (hasFinalRetentionMetadata && !hasCompleteFinalRetentionMetadata) {
    ctx.addIssue({
      code: 'custom',
      path: ['tanggal_diarsipkan'],
      message: 'Metadata masa simpan harus lengkap atau dikosongkan',
    })
  }
}

function toManualArsipInput(value: ManualArsipFieldValues) {
  return {
    nama: value.nama,
    tanggal: value.tanggal,
    nomor_surat: value.nomor_surat ?? null,
    tanggal_diarsipkan: value.tanggal_diarsipkan ?? null,
    keterangan: value.keterangan,
    fungsi_id: value.fungsi_id,
    kegiatan_id: value.kegiatan_id,
    komponen_id: value.komponen_id,
    klasifikasi_id: value.klasifikasi_id,
    tahun_anggaran: value.tahun_anggaran,
    retensi_aktif: value.retensi_aktif ?? null,
    retensi_inaktif: value.retensi_inaktif ?? null,
    nominal_realisasi: value.nominal_realisasi as number,
    metadata: value.metadata,
  }
}

// Lampiran already uploaded to the pending area (POST /api/upload); the server
// moves them to the manual archive location inside the create transaction.
export const manualArsipPendingAttachmentsSchema = z
  .array(z.object({
    url: z.string().trim().min(1, 'Lampiran tidak valid').max(500, 'Lampiran tidak valid'),
    judul_lampiran: z.string().trim()
      .min(1, 'Judul lampiran wajib diisi')
      .max(120, 'Judul lampiran maksimal 120 karakter'),
  }).strict())
  .max(PENAMBAHAN_DOKUMEN_MAX_LAMPIRAN, `Maksimal ${PENAMBAHAN_DOKUMEN_MAX_LAMPIRAN} lampiran`)
  .superRefine((attachments, ctx) => {
    const seen = new Set<string>()
    for (const attachment of attachments) {
      if (seen.has(attachment.url)) {
        ctx.addIssue({ code: 'custom', message: 'File lampiran yang sama tidak boleh dipakai dua kali' })
        return
      }
      seen.add(attachment.url)
    }
  })

export const createManualArsipSchema = z
  .object({
    ...manualArsipFieldShape,
    attachments: manualArsipPendingAttachmentsSchema.optional(),
  })
  .strict()
  .superRefine((value, ctx) => {
    refineManualArsipFields(value, ctx)
    // Sama seperti jalur pengajuan: dokumen tanpa berkas pendukung tidak sah.
    // Dicek setelah field lain supaya error field tetap dilaporkan lebih dulu.
    if (!value.attachments || value.attachments.length === 0) {
      ctx.addIssue({
        code: 'custom',
        path: ['attachments'],
        message: MANUAL_ARSIP_ATTACHMENT_REQUIRED_MESSAGE,
      })
    }
  })
  .transform((value) => ({
    ...toManualArsipInput(value),
    attachments: value.attachments ?? [],
  }))

export const updateManualArsipSchema = z
  .object(manualArsipFieldShape)
  .strict()
  .superRefine(refineManualArsipFields)
  .transform(toManualArsipInput)

export const listManualArsipQuerySchema = z
  .object({
    fungsi_id: z.string().uuid('Fungsi tidak valid').optional(),
    kegiatan_id: z.string().uuid('Kegiatan tidak valid').optional(),
    komponen_id: z.string().uuid('Komponen tidak valid').optional(),
    klasifikasi_id: z.string().uuid('Jenis pembayaran tidak valid').optional(),
    status_arsip: z.enum(ARCHIVE_STATUS_VALUES).optional(),
    limit: z.coerce.number().int().min(1).max(100).default(100),
  })
  .strict()

export type CreateManualArsipInput = z.infer<typeof createManualArsipSchema>
export type UpdateManualArsipInput = z.infer<typeof updateManualArsipSchema>
export type ListManualArsipQuery = z.infer<typeof listManualArsipQuerySchema>
export type ManualArsipSafeMetadata = z.infer<typeof manualArsipSafeMetadataSchema>

function validateSafeJsonObject(value: Record<string, unknown>): { ok: true } | { ok: false; message: string } {
  if (!isPlainObject(value)) {
    return { ok: false, message: 'Metadata harus berupa object JSON biasa' }
  }

  if (!isSafeJsonValue(value, 0)) {
    return { ok: false, message: 'Metadata hanya boleh berisi nilai JSON yang aman' }
  }

  if (hasForbiddenMetadataKey(value)) {
    return { ok: false, message: 'Metadata tidak boleh berisi field inti atau field akses file' }
  }

  return { ok: true }
}

function isSafeJsonValue(value: unknown, depth: number): boolean {
  if (depth > 8) return false
  if (value === null) return true

  const valueType = typeof value
  if (valueType === 'string' || valueType === 'boolean') return true
  if (valueType === 'number') return Number.isFinite(value)

  if (Array.isArray(value)) {
    return value.every((item) => isSafeJsonValue(item, depth + 1))
  }

  if (isPlainObject(value)) {
    return Object.entries(value).every(([key, item]) => (
      key !== '__proto__'
      && key !== 'constructor'
      && key !== 'prototype'
      && isSafeJsonValue(item, depth + 1)
    ))
  }

  return false
}

function hasForbiddenMetadataKey(value: unknown): boolean {
  if (Array.isArray(value)) return value.some(hasForbiddenMetadataKey)
  if (!isPlainObject(value)) return false

  return Object.entries(value).some(([key, item]) => (
    METADATA_FORBIDDEN_KEYS.has(key) || hasForbiddenMetadataKey(item)
  ))
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false
  const prototype = Object.getPrototypeOf(value)
  return prototype === Object.prototype || prototype === null
}
