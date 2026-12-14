import { z } from 'zod'

// Batas jumlah ID hanya pengaman ukuran permintaan, sama dengan jumlah yang bisa
// tampil di satu daftar. Batas isi satu ZIP ada di src/lib/export/bagian-zip.ts.
const idsSchema = z.array(z.uuid()).max(2000, 'Maksimal 2.000 dokumen sekali ekspor. Persempit periode atau filter.')

/** Nomor pembeda bila dua bagian bernama sama; hanya dipakai di nama berkas. */
const nomorSchema = z.number().int().min(1).max(999).nullish()

export const exportZipRequestSchema = z
  .object({
    dokumen_ids: idsSchema.min(1, 'Pilih minimal satu dokumen'),
    nomor: nomorSchema,
  })
  .strict()

export type ExportZipRequest = z.infer<typeof exportZipRequestSchema>

/** Monitoring Dokumen Tim. `scope` wajib supaya pemanggil lama yang meminta Laporan Kegiatan ditolak. */
export const kegiatanExportZipRequestSchema = exportZipRequestSchema.extend({ scope: z.literal('monitoring') })

/** Laporan Kinerja, dan satu bagian ZIP tautan atau berkas arsip. Server selalu menyaring ID-nya lagi. */
export const bagianZipRequestSchema = z
  .object({
    dokumen_ids: idsSchema.default([]),
    manual_arsip_ids: idsSchema.default([]),
    nomor: nomorSchema,
  })
  .strict()
  .refine(
    value => value.dokumen_ids.length + value.manual_arsip_ids.length > 0,
    { message: 'Pilih minimal satu dokumen', path: ['dokumen_ids'] },
  )

export type BagianZipRequest = z.infer<typeof bagianZipRequestSchema>
