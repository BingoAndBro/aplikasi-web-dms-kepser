// Server-only module. Do not import from client components.
//
// Klasifikasi galat Google Drive/OAuth ke kategori tetap (SPEC 11.2). Hanya
// status, reason, kode OAuth, dan kode jaringan yang dibaca; isi respons
// mentah Google tidak pernah disalin ke pesan galat.
import type { DriveGalatKategori } from '#/db/schema/app/drive-job'
import { TokenCryptoError } from '#/lib/google-drive/token-crypto'
import { DRIVE_PESAN_GALAT } from '#/lib/google-drive/shared'

export class DriveApiError extends Error {
  readonly kategori: DriveGalatKategori
  readonly pesan: string
  /** Status dan kode alasan dari Google, mis. "403 rateLimitExceeded". Hanya untuk log. */
  readonly kode: string | null

  constructor(kategori: DriveGalatKategori, pesan: string = DRIVE_PESAN_GALAT[kategori], kode: string | null = null) {
    super(pesan)
    this.name = 'DriveApiError'
    this.kategori = kategori
    this.pesan = pesan
    this.kode = kode
  }
}

const RATE_LIMIT_REASONS = new Set([
  'userRateLimitExceeded',
  'rateLimitExceeded',
  'sharingRateLimitExceeded',
  'dailyLimitExceeded',
])

/**
 * Google menolak email penerima izin. BELUM TERBUKTI dengan akun nyata: nilainya dari
 * dokumentasi, dan akan dicocokkan saat uji dengan akun percobaan (Spec A bagian 12 no. 1).
 * Ini satu-satunya tempat yang perlu diubah bila kodenya ternyata lain.
 */
const EMAIL_DITOLAK_REASONS = new Set([
  'invalidSharingRequest',
  'cannotInviteNonGoogleUser',
])

const NETWORK_CODES = new Set([
  'ECONNRESET',
  'ETIMEDOUT',
  'ECONNREFUSED',
  'ENOTFOUND',
  'EAI_AGAIN',
  'ECONNABORTED',
  'EPIPE',
])

const TIMEOUT_NAMES = new Set(['AbortError', 'TimeoutError'])

function asRecord(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === 'object' ? (value as Record<string, unknown>) : null
}

function readStatus(error: Record<string, unknown>): number | null {
  const response = asRecord(error.response)
  const status = error.status ?? response?.status
  return typeof status === 'number' ? status : null
}

function readResponseError(error: Record<string, unknown>): { reason: string | null; oauthError: string | null } {
  const data = asRecord(asRecord(error.response)?.data)
  const dataError = data?.error
  if (typeof dataError === 'string') return { reason: null, oauthError: dataError }

  const errors = asRecord(dataError)?.errors
  const first = Array.isArray(errors) ? asRecord(errors[0]) : null
  const reason = first?.reason
  return { reason: typeof reason === 'string' ? reason : null, oauthError: null }
}

/**
 * Galat jaringan dari fetch biasanya terbungkus (GaxiosError -> TypeError
 * "fetch failed" -> galat sistem ber-`code`), jadi rantai `cause` ditelusuri
 * beberapa tingkat.
 */
function isNetworkOrTimeout(error: Record<string, unknown>): boolean {
  let current: Record<string, unknown> | null = error
  for (let depth = 0; current && depth < 4; depth += 1) {
    const { code, name } = current
    if (typeof code === 'string' && (NETWORK_CODES.has(code) || TIMEOUT_NAMES.has(code))) return true
    if (typeof name === 'string' && TIMEOUT_NAMES.has(name)) return true
    current = asRecord(current.cause) ?? asRecord(current.error)
  }
  return false
}

export function classifyDriveError(error: unknown): DriveApiError {
  if (error instanceof DriveApiError) return error
  const kategori = tentukanKategori(error)
  return new DriveApiError(kategori, DRIVE_PESAN_GALAT[kategori], kodeGoogle(error))
}

/**
 * Galat saat memberi akses ke satu email. Email adalah satu-satunya isian dari pengguna di permintaan itu,
 * jadi 400 dengan alasan apa pun berarti emailnya yang tidak diterima.
 */
export function classifyShareError(error: unknown): DriveApiError {
  const galat = classifyDriveError(error)
  if (galat.kategori !== 'PERMANEN' || !galat.kode?.startsWith('400')) return galat
  return new DriveApiError('EMAIL_DITOLAK', DRIVE_PESAN_GALAT.EMAIL_DITOLAK, galat.kode)
}

/** Google menolak karena isi foldernya banyak atau bertingkat, atau ada isi yang bukan buatan DMS. */
export function isIsiDitolak(error: unknown): boolean {
  return classifyDriveError(error).kode === '403 appNotAuthorizedToChild'
}

/** Alasan yang bukan kata kunci (bisa memuat teks bebas) tidak disalin. */
function kodeGoogle(error: unknown): string | null {
  const record = asRecord(error)
  const status = record && readStatus(record)
  if (!status) return null
  const { reason } = readResponseError(record)
  return reason && /^[A-Za-z]{1,60}$/.test(reason) ? `${status} ${reason}` : String(status)
}

function tentukanKategori(error: unknown): DriveGalatKategori {
  if (error instanceof TokenCryptoError) return 'TOKEN_TIDAK_VALID'

  const record = asRecord(error)
  if (!record) return 'PERMANEN'

  const status = readStatus(record)
  const { reason, oauthError } = readResponseError(record)

  if (oauthError === 'invalid_grant' || status === 401) return 'TOKEN_TIDAK_VALID'
  if (status === 403 && reason === 'storageQuotaExceeded') return 'KUOTA_PENUH'
  if (status === 403 && reason !== null && RATE_LIMIT_REASONS.has(reason)) return 'SEMENTARA'
  if ((status === 400 || status === 403) && reason !== null && EMAIL_DITOLAK_REASONS.has(reason)) {
    return 'EMAIL_DITOLAK'
  }
  if (status === 408 || status === 429 || (status !== null && status >= 500)) return 'SEMENTARA'
  if (status === 404) return 'TIDAK_DITEMUKAN'
  if (status === null && isNetworkOrTimeout(record)) return 'SEMENTARA'

  return 'PERMANEN'
}

export function isDriveNotFound(error: unknown): boolean {
  return classifyDriveError(error).kategori === 'TIDAK_DITEMUKAN'
}
