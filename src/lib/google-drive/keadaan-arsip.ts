// Server-only module. Do not import from client components.
//
// Keadaan SEHARUSNYA satu dokumen di arsip Google Drive, dihitung dari isi database saat ini.
// Pemicu, handler, dan pemeriksaan memakai keputusan yang sama, sehingga pemicu ganda atau
// job yang diulang selalu berakhir sama. Lihat bagian 4 di
// docs/superpowers/specs/2026-12-13-arsip-drive-design.md.
import { asc, eq, inArray, sql } from 'drizzle-orm'
import type { db as Database } from '#/db/client'
import type { DriveArsipSumber } from '#/db/schema/app/drive-arsip-dokumen'
import { berkasArsip, berkasArsipItem, manualArsip, manualArsipAttachment } from '#/db/schema/arsip'
import { dokumenTransaksi } from '#/db/schema/dokumen'
import { masterFungsi, masterKegiatan } from '#/db/schema/master'
import { resolveManualArsipAttachmentExtension } from '#/lib/archive/manual-arsip-attachment-filename'
import { ARCHIVE_STATUS } from '#/lib/constants/archive-status'
import { DOC_STATUS } from '#/lib/constants/document-status'
import { getFileExtension } from '#/lib/storage/local-storage-paths'
import {
  BATAS_NAMA,
  NAMA_CADANGAN,
  bersihkanNama,
  buatPenamaUnik,
  hapusEkstensi,
  namaArsipDokumen,
  namaFolderDokumen,
  periodeArsip,
} from '#/lib/susunan/nama-arsip'
import { DOCUMENT_UPLOAD_EXTENSIONS_BY_MIME_TYPE } from '#/lib/upload/document-upload-policy'

export type KeadaanExecutor = Pick<typeof Database, 'select'>

export type AlasanTidakAda = 'DIBATALKAN' | 'DIMUSNAHKAN' | 'DIBERSIHKAN' | 'DIHAPUS'

/**
 * BERISI: folder dan filenya harus ada. KOSONG: dokumennya sedang diperbaiki, jadi filenya
 * dihapus dan foldernya (bila pernah ada) dibiarkan. TIDAK_ADA: foldernya dihapus.
 */
export type KeputusanArsip =
  | { keadaan: 'BERISI' }
  | { keadaan: 'KOSONG' }
  | { keadaan: 'TIDAK_ADA'; alasan: AlasanTidakAda }

export type FileSeharusnya = {
  /** Path logis (dokumen alur) atau ID lampiran (dokumen Kasubag). Tidak boleh keluar lewat API atau log. */
  sumberKunci: string
  logicalPath: string
  namaFile: string
  contentType: string
}

export type LokasiArsip = {
  fungsiId: string
  namaFungsi: string
  kegiatanId: string
  namaKegiatan: string
  /** `2026-1`, atau `tanpa-tanggal`. */
  kunciPeriode: string
  namaPeriode: string
  namaDokumen: string
}

export type KeadaanArsip =
  | { keadaan: 'BERISI'; lokasi: LokasiArsip; files: FileSeharusnya[] }
  | Exclude<KeputusanArsip, { keadaan: 'BERISI' }>

const STATUS_FINAL: readonly string[] = [DOC_STATUS.COMPLETED, DOC_STATUS.TERSIMPAN]

/** `null` berarti barisnya sudah tidak ada. Dokumen Kasubag tidak punya status: selalu final. */
export function putuskanKeadaanArsip(
  dokumen: { status: string | null; dibersihkan: boolean; dimusnahkan: boolean } | null,
): KeputusanArsip {
  if (!dokumen) return { keadaan: 'TIDAK_ADA', alasan: 'DIHAPUS' }
  if (dokumen.status === DOC_STATUS.DIBATALKAN) return { keadaan: 'TIDAK_ADA', alasan: 'DIBATALKAN' }
  if (dokumen.dimusnahkan) return { keadaan: 'TIDAK_ADA', alasan: 'DIMUSNAHKAN' }
  if (dokumen.dibersihkan) return { keadaan: 'TIDAK_ADA', alasan: 'DIBERSIHKAN' }
  if (dokumen.status === null || STATUS_FINAL.includes(dokumen.status)) return { keadaan: 'BERISI' }
  return { keadaan: 'KOSONG' }
}

const CONTENT_TYPE_MENURUT_EKSTENSI = new Map(
  Object.entries(DOCUMENT_UPLOAD_EXTENSIONS_BY_MIME_TYPE)
    .flatMap(([contentType, ekstensi]) => ekstensi.map(item => [item as string, contentType] as const)),
)

type BarisDokumen = {
  id: string
  status: string | null
  dibersihkan: boolean
  dimusnahkan: boolean
  fungsiId: string
  namaFungsi: string
  kegiatanId: string
  namaKegiatan: string
  tanggal: string
  nama: string
  /** Hanya dokumen alur; lampiran dokumen Kasubag ada di tabelnya sendiri. */
  lampiranUrls: unknown
}

async function muatBaris(run: KeadaanExecutor, sumber: DriveArsipSumber, ids: readonly string[]): Promise<BarisDokumen[]> {
  if (sumber === 'MANUAL_ARSIP') {
    const rows = await run
      .select({
        id: manualArsip.id,
        fungsiId: manualArsip.fungsiId,
        namaFungsi: masterFungsi.nama,
        kegiatanId: manualArsip.kegiatanId,
        namaKegiatan: masterKegiatan.nama,
        tanggal: manualArsip.tanggal,
        nama: manualArsip.nama,
        dimusnahkan: sql<boolean>`exists (
          select 1 from ${berkasArsipItem} bai inner join ${berkasArsip} ba on ba.id = bai.berkas_id
           where bai.manual_arsip_id = ${manualArsip}.id and ba.status_arsip = ${ARCHIVE_STATUS.DIMUSNAHKAN}
        )`,
      })
      .from(manualArsip)
      .innerJoin(masterFungsi, eq(masterFungsi.id, manualArsip.fungsiId))
      .innerJoin(masterKegiatan, eq(masterKegiatan.id, manualArsip.kegiatanId))
      .where(inArray(manualArsip.id, [...ids]))
    return rows.map(row => ({ ...row, status: null, dibersihkan: false, lampiranUrls: null }))
  }

  const rows = await run
    .select({
      id: dokumenTransaksi.id,
      status: dokumenTransaksi.status,
      lampiranDibersihkanAt: dokumenTransaksi.lampiranDibersihkanAt,
      fungsiId: dokumenTransaksi.fungsiId,
      namaFungsi: masterFungsi.nama,
      kegiatanId: dokumenTransaksi.kegiatanJenisId,
      namaKegiatan: masterKegiatan.nama,
      tanggal: dokumenTransaksi.tanggal,
      judul: dokumenTransaksi.judul,
      tahun: dokumenTransaksi.tahun,
      jalur: dokumenTransaksi.jalur,
      lampiranUrls: dokumenTransaksi.lampiranUrls,
      dimusnahkan: sql<boolean>`exists (
        select 1 from ${berkasArsipItem} bai inner join ${berkasArsip} ba on ba.id = bai.berkas_id
         where bai.dokumen_id = ${dokumenTransaksi}.id and ba.status_arsip = ${ARCHIVE_STATUS.DIMUSNAHKAN}
      )`,
    })
    .from(dokumenTransaksi)
    .innerJoin(masterFungsi, eq(masterFungsi.id, dokumenTransaksi.fungsiId))
    .innerJoin(masterKegiatan, eq(masterKegiatan.id, dokumenTransaksi.kegiatanJenisId))
    .where(inArray(dokumenTransaksi.id, [...ids]))
  return rows.map(({ lampiranDibersihkanAt, judul, tahun, jalur, ...row }) => ({
    ...row,
    dibersihkan: lampiranDibersihkanAt !== null,
    nama: namaArsipDokumen({ judul, tahun, jalur }),
  }))
}

type LampiranMentah = { sumberKunci: string; logicalPath: string; nama: string; ekstensi: string; contentType: string }

/** Nama unik di dalam folder dokumen. Lampiran yang tercatat dua kali hanya disimpan sekali. */
function susunFile(lampiran: readonly LampiranMentah[]): FileSeharusnya[] {
  const namai = buatPenamaUnik()
  const unik = new Map(lampiran.map(item => [item.sumberKunci, item]))
  return [...unik.values()].map(({ sumberKunci, logicalPath, nama, ekstensi, contentType }) => ({
    sumberKunci,
    logicalPath,
    contentType,
    namaFile: namai({
      nama: bersihkanNama(hapusEkstensi(nama, ekstensi), NAMA_CADANGAN.lampiran),
      ekstensi,
      maks: BATAS_NAMA.file,
    }),
  }))
}

function lampiranAlur(value: unknown): LampiranMentah[] {
  if (!Array.isArray(value)) return []
  return value.flatMap((item: { nama?: unknown; url?: unknown } | null) => {
    if (typeof item?.url !== 'string' || !item.url.trim()) return []
    const ekstensi = getFileExtension(item.url)
    return [{
      sumberKunci: item.url,
      logicalPath: item.url,
      nama: typeof item.nama === 'string' ? item.nama : '',
      ekstensi,
      contentType: CONTENT_TYPE_MENURUT_EKSTENSI.get(ekstensi) ?? 'application/octet-stream',
    }]
  })
}

async function lampiranKasubag(run: KeadaanExecutor, manualArsipId: string): Promise<LampiranMentah[]> {
  const rows = await run
    .select({
      id: manualArsipAttachment.id,
      logicalPath: manualArsipAttachment.logicalPath,
      judul: manualArsipAttachment.judulLampiran,
      original_filename: manualArsipAttachment.originalFilename,
      content_type: manualArsipAttachment.contentType,
    })
    .from(manualArsipAttachment)
    .where(eq(manualArsipAttachment.manualArsipId, manualArsipId))
    .orderBy(asc(manualArsipAttachment.createdAt), asc(manualArsipAttachment.id))
  return rows.map(row => ({
    sumberKunci: row.id,
    logicalPath: row.logicalPath,
    nama: row.judul,
    ekstensi: resolveManualArsipAttachmentExtension(row) ?? '',
    contentType: row.content_type,
  }))
}

/** Keputusan untuk banyak dokumen sekaligus; ID yang barisnya tidak ada tetap mendapat jawaban. */
export async function keputusanArsip(
  run: KeadaanExecutor,
  sumber: DriveArsipSumber,
  ids: readonly string[],
): Promise<Map<string, KeputusanArsip>> {
  if (ids.length === 0) return new Map()
  const rows = new Map((await muatBaris(run, sumber, ids)).map(row => [row.id, row]))
  return new Map(ids.map(id => [id, putuskanKeadaanArsip(rows.get(id) ?? null)]))
}

/** Nama folder dokumen untuk ditampilkan; dokumen yang sudah dihapus tidak ada di hasilnya. */
export async function namaFolderArsip(
  run: KeadaanExecutor,
  sumber: DriveArsipSumber,
  ids: readonly string[],
): Promise<Map<string, string>> {
  if (ids.length === 0) return new Map()
  return new Map((await muatBaris(run, sumber, ids)).map(row => [row.id, namaFolderDokumen(row)]))
}

export async function keadaanArsipSeharusnya(
  run: KeadaanExecutor,
  sumber: DriveArsipSumber,
  id: string,
): Promise<KeadaanArsip> {
  const [row] = await muatBaris(run, sumber, [id])
  if (!row) return { keadaan: 'TIDAK_ADA', alasan: 'DIHAPUS' }
  const keputusan = putuskanKeadaanArsip(row)
  if (keputusan.keadaan !== 'BERISI') return keputusan

  const periode = periodeArsip(row.tanggal)
  return {
    keadaan: 'BERISI',
    lokasi: {
      fungsiId: row.fungsiId,
      namaFungsi: row.namaFungsi,
      kegiatanId: row.kegiatanId,
      namaKegiatan: row.namaKegiatan,
      kunciPeriode: periode.tahun === null ? 'tanpa-tanggal' : `${periode.tahun}-${periode.triwulan}`,
      namaPeriode: periode.nama,
      namaDokumen: namaFolderDokumen({ tanggal: row.tanggal, nama: row.nama }),
    },
    files: susunFile(sumber === 'MANUAL_ARSIP' ? await lampiranKasubag(run, id) : lampiranAlur(row.lampiranUrls)),
  }
}
