// Server-only module. Do not import from client components.
import { and, asc, eq, inArray } from 'drizzle-orm'

import { db } from '#/db/client'
import { manualArsip, manualArsipAttachment } from '#/db/schema/arsip'
import { masterFungsi, masterKegiatan, masterKomponen } from '#/db/schema/master'
import { sanitizeBerkasAttachmentFilename } from '#/lib/archive/berkas-arsip-attachment-names'
import {
  buildManualArsipAttachmentFilename,
  resolveManualArsipAttachmentExtension,
} from '#/lib/archive/manual-arsip-attachment-filename'
import { manualArsipEffectiveStatusArsip } from '#/lib/archive/manual-arsip-effective-status'
import { ARCHIVE_STATUS } from '#/lib/constants/archive-status'
import { buildFormalFilename } from '#/lib/file-helpers'
import type { DokumenRow } from '#/lib/dokumen/types'
import {
  loadDocumentAccessContextsForExport,
  resolveDocumentLampiranReferenceFromContext,
  type DocumentAccessContext,
} from '#/lib/storage/document-file-access'
import { getFileExtension } from '#/lib/storage/local-storage-paths'
import {
  buildManualDocumentFolderName,
  buildWorkflowDocumentFolderName,
  type DocumentZipEntry,
  type DocumentZipFileInput,
} from '#/lib/export/document-zip'
import { DOKUMEN_JALUR } from '#/lib/constants/document-status'
import { namaArsipDokumen } from '#/lib/susunan/nama-arsip'
import type { DokumenZip, LampiranZip } from '#/lib/susunan/susunan-zip'

/**
 * Entri ZIP sekaligus entri salinan tautan Google Drive. `folderPath`, `namaAman`,
 * dan `kunci` hanya dipakai salinan Drive; ZIP memakai `dokumen`, `nama`, `ekstensi`.
 */
export type LaporanZipEntry = Omit<DokumenZip, 'files'> & Omit<DocumentZipEntry, 'files'> & {
  files: Array<LampiranZip & DocumentZipFileInput>
}

const ALASAN_DIMUSNAHKAN = 'berkas dimusnahkan, lampiran sudah dihapus'

/**
 * Lampiran dokumen alur yang SUDAH lolos pemeriksaan hak pemanggil, dipakai semua
 * ZIP (laporan, tautan, berkas arsip). Status dimusnahkan/dibersihkan tetap dicek di sini.
 */
export async function buildLaporanZipEntries(rows: DokumenRow[]): Promise<LaporanZipEntry[]> {
  const contexts = await loadDocumentAccessContextsForExport(rows.map(row => row.id))

  return rows.map((row) => {
    const context = contexts.get(row.id)
    const files: LaporanZipEntry['files'] = []

    row.lampiran_urls.forEach((lampiran, lampiranIndex) => {
      if (!context) return

      const reference = resolveDocumentLampiranReferenceFromContext(context, lampiranIndex)
      if (reference.ok) {
        files.push({
          nama: lampiran.nama,
          ekstensi: getFileExtension(reference.logicalPath),
          namaAman: buildFormalFilename(row, lampiran),
          logicalPath: reference.logicalPath,
          kunci: `DOKUMEN:${row.id}:${lampiranIndex}`,
        })
      }
    })

    const jalur = context?.document.jalur ?? DOKUMEN_JALUR.PENGAJUAN
    return {
      dokumen: {
        sumber: 'DOKUMEN',
        id: row.id,
        asal: jalur === DOKUMEN_JALUR.KETUA_TIM ? 'KETUA_TIM' : 'PENGAJUAN',
        fungsiId: row.fungsi_id,
        fungsiNama: row.fungsi_nama ?? null,
        kegiatanId: row.kegiatan_jenis_id,
        kegiatanNama: row.kegiatan_nama ?? null,
        tanggal: row.tanggal,
        nama: namaArsipDokumen({ judul: row.judul, tahun: row.tahun, jalur }),
      },
      folderPath: buildWorkflowDocumentFolderName({ id: row.id, judul: row.judul, tanggal: row.tanggal }),
      files,
      ...alasanTanpaFile(context),
    }
  })
}

function alasanTanpaFile(context: DocumentAccessContext | undefined): { skipReason?: string } {
  if (context?.isInDestroyedBerkas) return { skipReason: ALASAN_DIMUSNAHKAN }
  if (context?.isLampiranCleaned) return { skipReason: 'lampiran sudah dibersihkan' }
  return {}
}

export type ManualArsipExportRow = {
  id: string
  nama: string
  tanggal: string
  fungsi_id: string
  fungsi_nama: string | null
  kegiatan_id: string
  kegiatan_nama: string | null
  komponen_nama: string | null
  status_arsip: string
}

/**
 * D-29: dokumen tambahan KSBU untuk ekspor ZIP Laporan Kegiatan. Hanya id yang
 * kegiatannya dipimpin pemanggil yang dikembalikan (otorisasi di server; id
 * lain diabaikan diam-diam, sama seperti dokumen alur). `status_arsip` adalah
 * status efektif, yaitu status berkas penaungnya.
 */
export async function loadManualArsipExportRows({
  manualArsipIds,
  kegiatanIds,
}: {
  manualArsipIds: readonly string[]
  kegiatanIds: readonly string[]
}): Promise<ManualArsipExportRow[]> {
  if (manualArsipIds.length === 0 || kegiatanIds.length === 0) return []

  return db
    .select({
      id: manualArsip.id,
      nama: manualArsip.nama,
      tanggal: manualArsip.tanggal,
      fungsi_id: manualArsip.fungsiId,
      fungsi_nama: masterFungsi.nama,
      kegiatan_id: manualArsip.kegiatanId,
      kegiatan_nama: masterKegiatan.nama,
      komponen_nama: masterKomponen.nama,
      status_arsip: manualArsipEffectiveStatusArsip,
    })
    .from(manualArsip)
    .leftJoin(masterFungsi, eq(manualArsip.fungsiId, masterFungsi.id))
    .leftJoin(masterKegiatan, eq(manualArsip.kegiatanId, masterKegiatan.id))
    .leftJoin(masterKomponen, eq(manualArsip.komponenId, masterKomponen.id))
    .where(and(
      inArray(manualArsip.id, [...manualArsipIds]),
      inArray(manualArsip.kegiatanId, [...kegiatanIds]),
    ))
}

/**
 * Lampiran dokumen tambahan KSBU. Dokumen yang berkasnya dimusnahkan tetap dicatat
 * di daftar isi, tanpa file (lampirannya sudah dihapus).
 */
export async function buildManualArsipZipEntries(rows: ManualArsipExportRow[]): Promise<LaporanZipEntry[]> {
  const tersedia = rows.filter(row => row.status_arsip !== ARCHIVE_STATUS.DIMUSNAHKAN)
  const attachments = tersedia.length === 0 ? [] : await db
    .select({
      id: manualArsipAttachment.id,
      manual_arsip_id: manualArsipAttachment.manualArsipId,
      logical_path: manualArsipAttachment.logicalPath,
      judul_lampiran: manualArsipAttachment.judulLampiran,
      original_filename: manualArsipAttachment.originalFilename,
      content_type: manualArsipAttachment.contentType,
    })
    .from(manualArsipAttachment)
    .where(inArray(manualArsipAttachment.manualArsipId, tersedia.map(row => row.id)))
    .orderBy(asc(manualArsipAttachment.createdAt), asc(manualArsipAttachment.id))

  return rows.map(row => ({
    dokumen: {
      sumber: 'MANUAL_ARSIP',
      id: row.id,
      asal: 'KASUBAG',
      fungsiId: row.fungsi_id,
      fungsiNama: row.fungsi_nama,
      kegiatanId: row.kegiatan_id,
      kegiatanNama: row.kegiatan_nama,
      tanggal: row.tanggal,
      nama: row.nama,
    },
    folderPath: buildManualDocumentFolderName({ id: row.id, judul: row.nama }),
    files: attachments.filter(attachment => attachment.manual_arsip_id === row.id).map(attachment => ({
      nama: attachment.judul_lampiran,
      ekstensi: resolveManualArsipAttachmentExtension(attachment) ?? '',
      logicalPath: attachment.logical_path,
      kunci: `MANUAL:${row.id}:${attachment.id}`,
      namaAman: sanitizeBerkasAttachmentFilename(
        buildManualArsipAttachmentFilename(attachment, {
          nama: row.nama,
          tanggal: row.tanggal,
          komponen_nama: row.komponen_nama,
        }),
      ) ?? attachment.judul_lampiran,
    })),
    ...(row.status_arsip === ARCHIVE_STATUS.DIMUSNAHKAN ? { skipReason: ALASAN_DIMUSNAHKAN } : {}),
  }))
}
