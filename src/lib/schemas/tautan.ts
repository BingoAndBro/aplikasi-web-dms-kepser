import { z } from 'zod'

import { TAUTAN_EMAIL_LUAR_MAKS } from '#/lib/google-drive/shared'
import {
  TAUTAN_JUDUL_MAX_LENGTH,
  TAUTAN_KETERANGAN_MAX_LENGTH,
} from '#/lib/laporan/tautan-shared'
import { emailLuarSchema } from '#/lib/schemas/google-drive'

// max(2000) hanya pengaman ukuran payload, sama seperti schemas/export.ts.
// Batas 500 dokumen tautan DMS (TAUTAN_MAX_DOKUMEN) diperiksa endpoint supaya pesannya
// bisa menyebut jumlah persisnya; tautan DRIVE hanya dibatasi max(2000) di sini.
export const createTautanRequestSchema = z
  .object({
    // LAPORAN_KEGIATAN hanya ada di tautan lama; tidak bisa dibuat lagi.
    sumber: z.enum(['LAPORAN_SAYA', 'LAPORAN_KINERJA']),
    // Bawaan LOGIN: tautan publik dan Google Drive harus dipilih secara eksplisit.
    akses: z.enum(['LOGIN', 'PUBLIK', 'DRIVE']).default('LOGIN'),
    judul: z
      .string()
      .trim()
      .min(1, 'Judul tautan wajib diisi')
      .max(TAUTAN_JUDUL_MAX_LENGTH, `Judul tautan maksimal ${TAUTAN_JUDUL_MAX_LENGTH} karakter`),
    keterangan: z
      .string()
      .trim()
      .max(TAUTAN_KETERANGAN_MAX_LENGTH)
      .nullish()
      .transform((value) => value || null),
    dokumen_ids: z.array(z.uuid()).max(2000, 'Paling banyak 2.000 dokumen per tautan').default([]),
    manual_arsip_ids: z.array(z.uuid()).max(2000, 'Paling banyak 2.000 dokumen per tautan').default([]),
    /** Hanya untuk akses DRIVE: orang di luar pegawai yang boleh membuka tautan ini. */
    email_luar: z
      .array(emailLuarSchema)
      .max(TAUTAN_EMAIL_LUAR_MAKS, `Paling banyak ${TAUTAN_EMAIL_LUAR_MAKS} email per tautan`)
      .default([])
      .transform(emails => [...new Set(emails)]),
  })
  .strict()
  .refine(
    (value) => value.dokumen_ids.length + value.manual_arsip_ids.length > 0,
    { message: 'Pilih minimal satu dokumen', path: ['dokumen_ids'] },
  )
  .refine(
    (value) => value.sumber !== 'LAPORAN_SAYA' || value.manual_arsip_ids.length === 0,
    { message: 'Dokumen tambahan KSBU tidak termasuk Laporan Saya', path: ['manual_arsip_ids'] },
  )
  .refine(
    (value) => value.akses === 'DRIVE' || value.email_luar.length === 0,
    { message: 'Email luar hanya untuk tautan Google Drive', path: ['email_luar'] },
  )

export type CreateTautanRequest = z.infer<typeof createTautanRequestSchema>

export const rincianTautanQuerySchema = z.object({
  halaman: z.coerce.number().int().min(1).max(1000).default(1),
})

export const listTautanQuerySchema = z.object({
  sumber: z.enum(['LAPORAN_SAYA', 'LAPORAN_KINERJA']).optional(),
})
