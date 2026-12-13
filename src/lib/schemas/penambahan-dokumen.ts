import { z } from 'zod'
import { isDateOnlyString } from '#/lib/archive/retention'
import { requestLampiranUrlsSchema } from '#/lib/schemas/dokumen'
import { PENAMBAHAN_DOKUMEN_MAX_LAMPIRAN } from '#/lib/upload/document-upload-policy'

// Dipakai form (klien) dan rute API, supaya batasnya satu sumber.
export { PENAMBAHAN_DOKUMEN_MAX_LAMPIRAN }
export const PENAMBAHAN_DOKUMEN_MIN_KETERANGAN = 10
export const PENAMBAHAN_DOKUMEN_MAX_KETERANGAN = 2000
export const PENAMBAHAN_DOKUMEN_MAX_NOMINAL = 999_999_999_999

/** Tanggal hari ini menurut jam setempat, `YYYY-MM-DD`. */
export function hariIniLokal(now: Date = new Date()): string {
  const bulan = String(now.getMonth() + 1).padStart(2, '0')
  const hari = String(now.getDate()).padStart(2, '0')
  return `${now.getFullYear()}-${bulan}-${hari}`
}

/**
 * Penambahan dokumen material oleh PJ Kegiatan (jalur KETUA_TIM). Cara pembayaran
 * dan tahun anggaran sengaja tidak ada: itu diisi Kasubag saat klasifikasi.
 */
export const penambahanDokumenSchema = z.object({
  fungsiId: z.string().uuid('Fungsi wajib dipilih'),
  kegiatanId: z.string().uuid('Kegiatan wajib dipilih'),
  komponenId: z.string().uuid('Komponen wajib dipilih'),
  namaDokumen: z.string().trim()
    .min(1, 'Nama dokumen wajib diisi')
    .max(255, 'Nama dokumen maksimal 255 karakter'),
  tanggal: z.string()
    .refine(isDateOnlyString, 'Tanggal harus valid dengan format YYYY-MM-DD')
    .refine((value) => value >= '2000-01-01', 'Tahun tidak valid')
    .refine((value) => value <= hariIniLokal(), 'Tanggal tidak boleh melewati hari ini'),
  nominalRealisasi: z.number()
    .int('Nominal realisasi harus bilangan bulat')
    .positive('Nominal realisasi harus lebih dari 0')
    .max(PENAMBAHAN_DOKUMEN_MAX_NOMINAL, 'Nominal terlalu besar'),
  keterangan: z.string().trim()
    .min(PENAMBAHAN_DOKUMEN_MIN_KETERANGAN, `Keterangan minimal ${PENAMBAHAN_DOKUMEN_MIN_KETERANGAN} karakter`)
    .max(PENAMBAHAN_DOKUMEN_MAX_KETERANGAN, `Keterangan maksimal ${PENAMBAHAN_DOKUMEN_MAX_KETERANGAN} karakter`),
  lampiranUrls: requestLampiranUrlsSchema.superRefine((lampiran, ctx) => {
    if (lampiran.length < 1) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'Minimal unggah satu lampiran' })
    }
    if (lampiran.length > PENAMBAHAN_DOKUMEN_MAX_LAMPIRAN) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: `Lampiran maksimal ${PENAMBAHAN_DOKUMEN_MAX_LAMPIRAN} file`,
      })
    }
    if (new Set(lampiran.map((item) => item.url)).size !== lampiran.length) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'File lampiran yang sama dipakai dua kali' })
    }
  }),
}).strict()

export type PenambahanDokumenInput = z.infer<typeof penambahanDokumenSchema>

/**
 * Perbaikan dokumen jalur KETUA_TIM yang dikembalikan. Fungsi dan kegiatan terkunci:
 * bila kegiatannya salah, dokumen dibatalkan lalu ditambahkan ulang.
 */
export const perbaikanDokumenKetuaTimSchema = penambahanDokumenSchema
  .omit({ fungsiId: true, kegiatanId: true })
  .strict()

export type PerbaikanDokumenKetuaTimInput = z.infer<typeof perbaikanDokumenKetuaTimSchema>
