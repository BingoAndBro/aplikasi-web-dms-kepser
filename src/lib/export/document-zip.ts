// Server-only module. Do not import from client components.
import { createReadStream } from 'node:fs'
import { stat } from 'node:fs/promises'
import { PassThrough, Readable } from 'node:stream'
import { ZipArchive } from 'archiver'

import { MAKS_BYTE_PER_ZIP, MAKS_DOKUMEN_PER_ZIP } from '#/lib/export/bagian-zip'
import {
  getLocalStorageRoot,
  resolvePhysicalStoragePath,
  sanitizeStoragePathSegment,
} from '#/lib/storage/local-storage-paths'
import {
  NAMA_DAFTAR_ISI,
  susunZip,
  type AsalDokumenArsip,
  type DokumenZip,
  type DokumenZipTersusun,
} from '#/lib/susunan/susunan-zip'

// `DocumentZipEntry`, `buildWorkflowDocumentFolderName`, `buildManualDocumentFolderName`,
// dan `nextAvailableFileName` adalah bentuk nama lama. ZIP sudah tidak memakainya;
// tersisa untuk salinan tautan Google Drive (google-drive/rencana-file.ts).

export type DocumentZipFileInput = {
  namaAman: string
  logicalPath: string
  /**
   * Kunci lampiran stabil (`DOKUMEN:<dokumen_id>:<index>` /
   * `MANUAL:<manual_arsip_id>:<attachment_id>`) untuk salinan Google Drive.
   * Tidak dipakai perakit ZIP.
   */
  kunci?: string
}

export type DocumentZipEntry = {
  folderPath: string
  files: DocumentZipFileInput[]
  /** Alasan di daftar isi bila tidak ada file (bawaan: "tanpa lampiran"). */
  skipReason?: string
}

export type DocumentZipPlanOptions = {
  requesterLabel: string
  requesterRole: string
  sourceDescription: string
  generatedAt?: Date
  /** Folder `<tahun> Triwulan <n>`. ZIP berkas arsip tidak memakainya. */
  denganPeriode?: boolean
}

export type DocumentZipStreamOptions = DocumentZipPlanOptions & {
  filename: string
}

export type DocumentZipPlanSkipped = {
  label: string
  reason: string
}

export type DocumentZipPlan = {
  includedFolders: DokumenZipTersusun[]
  skipped: DocumentZipPlanSkipped[]
  daftarIsiText: string
}

type DocumentZipStat = { isFile(): boolean; size: number }

export type DocumentZipArchiveHandle = {
  append(source: unknown, data: { name: string }): unknown
  finalize(): unknown
  pipe(destination: NodeJS.WritableStream): unknown
  on(event: string, listener: (...args: unknown[]) => void): unknown
}

export type DocumentZipDeps = {
  root?: string
  stat?: (physicalPath: string) => Promise<DocumentZipStat>
  createReadStream?: (physicalPath: string) => NodeJS.ReadableStream
  createArchive?: () => DocumentZipArchiveHandle
}

const DOCUMENT_ZIP_MAX_FILE_SIZE_BYTES = 250 * 1024 * 1024

export class DocumentZipTooManyEntriesError extends Error {
  readonly count: number
  readonly limit: number

  constructor(count: number, limit: number = MAKS_DOKUMEN_PER_ZIP) {
    super(`Jumlah dokumen (${count}) melebihi batas maksimal ${limit} per ekspor.`)
    this.name = 'DocumentZipTooManyEntriesError'
    this.count = count
    this.limit = limit
  }
}

export class DocumentZipTooLargeError extends Error {
  constructor() {
    super('Isi ZIP melebihi 2 GB. Unduh per bagian lewat dialog Ekspor ZIP.')
    this.name = 'DocumentZipTooLargeError'
  }
}

export function buildWorkflowDocumentFolderName({
  id,
  judul,
  tanggal,
}: {
  id: string
  judul: string
  tanggal: string
}): string {
  const datePart = tanggal.slice(0, 10)
  const judulPart = safeFolderSegment(judul, 'Dokumen')

  return `${datePart}_${judulPart}_${id.slice(0, 8)}`
}

export function buildManualDocumentFolderName({
  id,
  judul,
}: {
  id: string
  judul: string
}): string {
  const judulPart = safeFolderSegment(judul, 'Dokumen')

  return `[Manual] ${judulPart}_${id.slice(0, 8)}`
}

/** Rencana isi ZIP tanpa menyentuh file system: nama final dan dokumen yang dilewati. */
export function buildZipPlan(
  daftar: readonly DokumenZip[],
  options: DocumentZipPlanOptions,
): DocumentZipPlan {
  if (daftar.length > MAKS_DOKUMEN_PER_ZIP) {
    throw new DocumentZipTooManyEntriesError(daftar.length)
  }

  const tersusun = susunZip(daftar, { denganPeriode: options.denganPeriode ?? true })
  const includedFolders = tersusun.filter(dokumen => dokumen.files.length > 0)
  const skipped = tersusun
    .filter(dokumen => dokumen.files.length === 0)
    .map(dokumen => ({ label: labelDokumen(dokumen), reason: dokumen.skipReason ?? 'tanpa lampiran' }))

  return { includedFolders, skipped, daftarIsiText: renderDaftarIsiText({ ...options, includedFolders, skipped }) }
}

type FileZipTerperiksa = { ok: true; physicalPath: string; ukuran: number } | { ok: false; alasan: string }

async function periksaFile(
  logicalPath: string,
  root: string,
  statFn: (physicalPath: string) => Promise<DocumentZipStat>,
): Promise<FileZipTerperiksa> {
  try {
    const physicalPath = resolvePhysicalStoragePath(root, logicalPath)
    const fileStat = await statFn(physicalPath)
    if (!fileStat.isFile()) return { ok: false, alasan: 'file tidak ditemukan' }
    if (fileStat.size > DOCUMENT_ZIP_MAX_FILE_SIZE_BYTES) return { ok: false, alasan: 'melebihi 250 MB' }
    return { ok: true, physicalPath, ukuran: fileStat.size }
  } catch {
    return { ok: false, alasan: 'file tidak ditemukan' }
  }
}

const PEMERIKSAAN_FILE_SERENTAK = 32

/**
 * Jumlah ukuran file tiap dokumen, urutannya sama dengan `daftar`. File yang tidak
 * akan ikut ke ZIP (hilang, terlalu besar) dihitung 0.
 */
export async function hitungUkuranDokumen(
  daftar: readonly DokumenZip[],
  deps: Pick<DocumentZipDeps, 'root' | 'stat'> = {},
): Promise<number[]> {
  const root = deps.root ?? getLocalStorageRoot()
  const statFn = deps.stat ?? ((physicalPath: string) => stat(physicalPath))
  const antrean = daftar.flatMap((dokumen, index) => dokumen.files.map(file => ({ index, logicalPath: file.logicalPath })))
  const ukuran = daftar.map(() => 0)

  for (let awal = 0; awal < antrean.length; awal += PEMERIKSAAN_FILE_SERENTAK) {
    const kelompok = antrean.slice(awal, awal + PEMERIKSAAN_FILE_SERENTAK)
    const hasil = await Promise.all(kelompok.map(item => periksaFile(item.logicalPath, root, statFn)))
    hasil.forEach((file, i) => {
      if (file.ok) ukuran[kelompok[i].index] += file.ukuran
    })
  }
  return ukuran
}

/**
 * Thin I/O layer: resolves physical paths, stats each planned file (skipping
 * missing/oversized ones), and streams a `.zip` Response via archiver + PassThrough.
 */
export async function streamDocumentZip(
  daftar: readonly DokumenZip[],
  options: DocumentZipStreamOptions,
  deps: DocumentZipDeps = {},
): Promise<Response> {
  const opsi = { ...options, generatedAt: options.generatedAt ?? new Date() }
  const plan = buildZipPlan(daftar, opsi)

  const root = deps.root ?? getLocalStorageRoot()
  const statFn = deps.stat ?? ((physicalPath: string) => stat(physicalPath))
  const createReadStreamFn = deps.createReadStream ?? ((physicalPath: string) => createReadStream(physicalPath))
  const createArchiveFn = deps.createArchive ?? defaultCreateArchive

  const toAppend: Array<{ name: string; physicalPath: string }> = []
  const skipped = [...plan.skipped]
  const includedFolders: DokumenZipTersusun[] = []
  let totalUkuran = 0

  for (const dokumen of plan.includedFolders) {
    const files: DokumenZipTersusun['files'] = []

    for (const file of dokumen.files) {
      const hasil = await periksaFile(file.logicalPath, root, statFn)
      if (!hasil.ok) {
        skipped.push({ label: `${labelDokumen(dokumen)} / ${satuBaris(file.nama)}`, reason: hasil.alasan })
        continue
      }
      files.push(file)
      totalUkuran += hasil.ukuran
      toAppend.push({ name: `${dokumen.folderPath}/${file.namaFile}`, physicalPath: hasil.physicalPath })
    }

    if (files.length > 0) includedFolders.push({ ...dokumen, files })
    else skipped.push({ label: labelDokumen(dokumen), reason: 'semua lampiran tidak dapat diakses' })
  }

  // Jaring terakhir: pembagi (bagian-zip.ts) sudah menjaga batas ini sebelum tiket dibuat.
  if (totalUkuran > MAKS_BYTE_PER_ZIP && includedFolders.length > 1) throw new DocumentZipTooLargeError()

  const daftarIsiText = renderDaftarIsiText({ ...opsi, includedFolders, skipped })

  const archive = createArchiveFn()
  const passthrough = new PassThrough()
  archive.pipe(passthrough)

  let earlyError: Error | null = null
  // A listener is required or Node rethrows synchronously when we destroy()
  // the stream below on a fatal archive error.
  passthrough.on('error', () => {})
  archive.on('warning', () => {
    // Non-fatal archiver warnings (e.g. a stat race on an already-checked file)
    // must not abort an otherwise-successful export.
  })
  archive.on('error', (err) => {
    if (earlyError === null) {
      earlyError = err instanceof Error ? err : new Error(String(err))
    }
    passthrough.destroy(earlyError)
  })

  archive.append(Buffer.from(daftarIsiText, 'utf-8'), { name: NAMA_DAFTAR_ISI })
  for (const file of toAppend) {
    archive.append(createReadStreamFn(file.physicalPath), { name: file.name })
  }

  // archive.finalize() may emit 'error' synchronously (real archiver input
  // validation, or a test double) before any bytes are read — checked here so
  // that case surfaces as a rejection instead of a silently-empty Response.
  Promise.resolve(archive.finalize()).catch(() => {})

  if (earlyError) {
    throw earlyError
  }

  const headers = new Headers({
    'Content-Type': 'application/zip',
    'Content-Disposition': buildContentDisposition(options.filename),
    'Cache-Control': 'no-store',
  })

  return new Response(Readable.toWeb(passthrough) as unknown as ReadableStream, {
    status: 200,
    headers,
  })
}

function defaultCreateArchive(): DocumentZipArchiveHandle {
  return new ZipArchive({ zlib: { level: 9 } }) as unknown as DocumentZipArchiveHandle
}

/** Nama unik di dalam satu folder: kemunculan kedua dst. diberi akhiran ` (2)`, ` (3)` sebelum ekstensi. */
export function nextAvailableFileName(namaAman: string, seen: Map<string, number>): string {
  const count = seen.get(namaAman) ?? 0
  seen.set(namaAman, count + 1)

  return count === 0 ? namaAman : insertNameSuffix(namaAman, count + 1)
}

function insertNameSuffix(name: string, suffix: number): string {
  const lastDotIndex = name.lastIndexOf('.')
  if (lastDotIndex <= 0) return `${name} (${suffix})`

  return `${name.slice(0, lastDotIndex)} (${suffix})${name.slice(lastDotIndex)}`
}

function safeFolderSegment(value: string, fallback: string): string {
  try {
    return sanitizeStoragePathSegment(value)
  } catch {
    return fallback
  }
}

/** `filename` ASCII untuk peramban lama, `filename*` (RFC 5987) untuk nama aslinya. */
function buildContentDisposition(filename: string): string {
  const nama = filename.trim().replace(/["\\\r\n]/g, '_') || 'export.zip'
  const ascii = nama.replace(/[^\x20-\x7e]/g, '_')
  if (ascii === nama) return `attachment; filename="${ascii}"`

  const utf8 = encodeURIComponent(nama)
    .replace(/['()*]/g, huruf => `%${huruf.charCodeAt(0).toString(16).toUpperCase()}`)
  return `attachment; filename="${ascii}"; filename*=UTF-8''${utf8}`
}

const ASAL_LABEL: Record<AsalDokumenArsip, string> = {
  PENGAJUAN: 'Pengajuan',
  KETUA_TIM: 'PJ Kegiatan',
  KASUBAG: 'Kepala Sub Bagian Umum',
}

/** Teks bebas pengguna tidak boleh membuat baris baru di daftar isi. */
function satuBaris(value: string | null): string {
  return (value ?? '').replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim() || '-'
}

function labelDokumen({ dokumen }: DokumenZipTersusun): string {
  return satuBaris(`${dokumen.tanggal ?? ''} ${dokumen.nama}`)
}

// Folder dan file di ZIP bisa terpotong; nama lengkapnya hanya ada di sini.
function renderDaftarIsiText({
  requesterLabel,
  requesterRole,
  sourceDescription,
  generatedAt = new Date(),
  includedFolders,
  skipped,
}: DocumentZipPlanOptions & Omit<DocumentZipPlan, 'daftarIsiText'>): string {
  const lines: string[] = [
    'DAFTAR ISI EKSPOR ZIP',
    `Waktu ekspor: ${generatedAt.toISOString()}`,
    `Diminta oleh: ${satuBaris(requesterLabel)} (${requesterRole})`,
    `Sumber: ${satuBaris(sourceDescription)}`,
    '',
    `Dokumen disertakan (${includedFolders.length}):`,
  ]

  if (includedFolders.length === 0) lines.push('(tidak ada)')
  includedFolders.forEach((item, index) => {
    const { dokumen, files } = item
    lines.push(
      `${index + 1}. ${labelDokumen(item)}`,
      `   Fungsi: ${satuBaris(dokumen.fungsiNama)}`,
      `   Kegiatan: ${satuBaris(dokumen.kegiatanNama)}`,
      `   Asal: ${ASAL_LABEL[dokumen.asal]}`,
      `   Folder: ${item.folderPath} (${files.length} file)`,
      ...files.map(file => `   - ${file.namaFile}${namaTerpotong(file) ? ` (nama lengkap: ${satuBaris(file.nama)})` : ''}`),
    )
  })

  lines.push('', `Dokumen dilewati (${skipped.length}):`)
  if (skipped.length === 0) lines.push('(tidak ada)')
  for (const skip of skipped) lines.push(`- ${skip.label} - ${skip.reason}`)

  return `${lines.join('\n')}\n`
}

function namaTerpotong(file: DokumenZipTersusun['files'][number]): boolean {
  const lengkap = satuBaris(file.nama)
  const tanpaNomor = file.namaFile.replace(/ \(\d+\)(?=\.[a-z0-9]+$|$)/, '')
  return ![file.namaFile, tanpaNomor].some(nama => nama === lengkap || nama === `${lengkap}.${file.ekstensi}`)
}
