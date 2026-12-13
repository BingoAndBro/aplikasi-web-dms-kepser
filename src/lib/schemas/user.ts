import { z } from 'zod'
import { roleArraySchema, roleSchema } from './auth'

export const userMetadataSchema = z.object({
  nama_lengkap: z.string().min(1).optional(),
  nip_nrp: z.string().min(1).optional(),
  departemen: z.string().min(1).optional(),
})

const userProfilePayloadSchema = z.object({
  id: z.string(),
  username: z.string(),
  email: z.string().nullable(),
  metadata: userMetadataSchema,
  roles: roleArraySchema,
  activeRole: roleSchema.optional(),
  avatar_url: z.string().nullable().optional(),
  avatar_mime_type: z.enum(['image/jpeg', 'image/png', 'image/webp']).nullable().optional(),
  avatar_size_bytes: z.number().int().positive().max(2 * 1024 * 1024).nullable().optional(),
  avatar_updated_at: z.string().nullable().optional(),
})

const userPayloadSchema = userProfilePayloadSchema.extend({
  isActive: z.boolean(),
  disabledAt: z.string().nullable(),
  createdAt: z.string(),
  updatedAt: z.string().optional(),
})

export const userProfileResponseSchema = z.object({
  user: userProfilePayloadSchema,
})

export const userResponseSchema = z.object({
  user: userPayloadSchema,
})

export const userListResponseSchema = z.object({
  users: z.array(userPayloadSchema),
  total: z.number(),
})

/** Email diisi pemilik akun di Profil. Kiriman ADMIN ditolak, bukan diabaikan diam-diam. */
const emailDiisiPemilik = z.undefined({ error: 'Email diisi sendiri oleh pemilik akun di Profil' }).optional()

export const createUserRequestBoundarySchema = z.object({
  username: z.unknown(),
  email: emailDiisiPemilik,
  password: z.unknown(),
  nama_lengkap: z.unknown(),
  nip_nrp: z.unknown(),
  departemen: z.unknown().optional(),
  roles: z.unknown().optional(),
})

export const updateUserRequestBoundarySchema = z.object({
  username: z.unknown().optional(),
  email: emailDiisiPemilik,
  nama_lengkap: z.unknown().optional(),
  nip_nrp: z.unknown().optional(),
  departemen: z.unknown().optional(),
  roles: z.unknown().optional(),
})

export const resetPasswordRequestBoundarySchema = z.object({
  password: z.unknown().optional(),
})

export const changePasswordRequestBoundarySchema = z.object({
  currentPassword: z.unknown().optional(),
  newPassword: z.unknown().optional(),
})

export type UserMetadataInput = z.infer<typeof userMetadataSchema>
