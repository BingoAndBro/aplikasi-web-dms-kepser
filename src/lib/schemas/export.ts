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

const MINIMAL_SATU = { message: 'Pilih minimal satu dokumen', path: ['dokumen_ids'] }

function adaDokumen(value: { dokumen_ids: string[]; manual_arsip_ids: string[] }): boolean {
  return value.dokumen_ids.length + value.manual_arsip_ids.length > 0
}

// Laporan Kegiatan & Monitoring Dokumen Tim berbagi endpoint ekspor yang sama;
// `scope` menentukan status mana yang boleh ikut (lihat kegiatan-scope.ts).
// D-29: Laporan Kegiatan (scope final) juga mengirim `manual_arsip_ids`
// (dokumen tambahan KSBU). Minimal satu dokumen dari salah satu daftar.
export const kegiatanExportZipRequestSchema = z
  .object({
    dokumen_ids: idsSchema.default([]),
    manual_arsip_ids: idsSchema.default([]),
    scope: z.enum(['final', 'monitoring']).optional(),
    nomor: nomorSchema,
  })
  .strict()
  .refine(adaDokumen, MINIMAL_SATU)
  .refine(
    (value) => value.scope !== 'monitoring' || value.manual_arsip_ids.length === 0,
    { message: 'Dokumen tambahan KSBU hanya bisa diekspor dari Laporan Kegiatan', path: ['manual_arsip_ids'] },
  )

/** Satu bagian ZIP tautan atau berkas arsip; daftar lengkapnya sudah diketahui server. */
export const bagianZipRequestSchema = z
  .object({
    dokumen_ids: idsSchema.default([]),
    manual_arsip_ids: idsSchema.default([]),
    nomor: nomorSchema,
  })
  .strict()
  .refine(adaDokumen, MINIMAL_SATU)

export type BagianZipRequest = z.infer<typeof bagianZipRequestSchema>
