import { createFileRoute } from '@tanstack/react-router'
import { and, asc, eq } from 'drizzle-orm'
import { db } from '#/db/client'
import { berkasArsip, berkasArsipItem } from '#/db/schema/arsip'
import { dokumenTransaksi, logAktivitas } from '#/db/schema/dokumen'
import {
  masterDetailPermintaan,
  masterFungsi,
  masterJenisPermintaan,
  masterKategoriPermintaan,
  masterKegiatan,
  masterKomponen,
} from '#/db/schema/master'
import { getLocalServerSession, hasLocalRole } from '#/lib/auth/local-server-auth'
import { ARCHIVE_SOURCE_TYPE } from '#/lib/constants/archive-status'
import { DOKUMEN_JALUR } from '#/lib/constants/document-status'
import { parseLampiranUrls } from '#/lib/dokumen'
import { ambilDetailKetuaTim } from '#/lib/dokumen/daftar-ketua-tim'

function normalizeNumericValue(value: string | number | null): number | null {
  if (value === null) return null
  if (typeof value === 'number') return value

  const parsed = Number(value)
  return Number.isFinite(parsed) ? parsed : null
}

function isUuid(value: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value)
}

function toSafeErrorLog(error: unknown): Record<string, unknown> {
  if (!error || typeof error !== 'object') return { type: typeof error }

  const candidate = error as {
    code?: unknown
    name?: unknown
  }

  return {
    name: typeof candidate.name === 'string' ? candidate.name : undefined,
    code: typeof candidate.code === 'string' ? candidate.code : undefined,
  }
}

// ---------------------------------------------------------------------------
// GET /api/kasubag/dokumen/[id] - detail dokumen untuk review arsip
// ---------------------------------------------------------------------------

export const Route = createFileRoute('/api/kasubag/dokumen/$id')({
  server: {
    handlers: {
      GET: async ({ request, params }: { request: Request; params: Record<string, string> }) => {
        const session = await getLocalServerSession(request)
        if (!session) return Response.json({ error: 'Unauthorized' }, { status: 401 })
        if (!hasLocalRole(session, 'KEPALA_SUB_BAGIAN_UMUM')) return Response.json({ error: 'Akses ditolak' }, { status: 403 })

        if (!isUuid(params.id)) return Response.json({ error: 'Dokumen tidak ditemukan' }, { status: 404 })

        try {
          const rows = await db
            .select({
              id: dokumenTransaksi.id,
              judul: dokumenTransaksi.judul,
              fungsi_id: dokumenTransaksi.fungsiId,
              fungsi_nama: masterFungsi.nama,
              kegiatan_jenis_id: dokumenTransaksi.kegiatanJenisId,
              kegiatan_nama: masterKegiatan.nama,
              is_ketua_tim: dokumenTransaksi.isKetuaTim,
              jalur: dokumenTransaksi.jalur,
              keterangan_detail: dokumenTransaksi.keteranganDetail,
              status: dokumenTransaksi.status,
              lampiran_urls: dokumenTransaksi.lampiranUrls,
              tahun: dokumenTransaksi.tahun,
              tanggal: dokumenTransaksi.tanggal,
              created_by: dokumenTransaksi.createdBy,
              is_non_material: dokumenTransaksi.isNonMaterial,
              nominal_realisasi: dokumenTransaksi.nominalRealisasi,
              nama_dokumen: dokumenTransaksi.namaDokumen,
              komponen_id: dokumenTransaksi.komponenId,
              komponen_nama: masterKomponen.nama,
              jenis_permintaan_id: dokumenTransaksi.jenisPermintaanId,
              kategori_permintaan_id: dokumenTransaksi.kategoriPermintaanId,
              detail_permintaan_id: dokumenTransaksi.detailPermintaanId,
              jenis_permintaan_nama: masterJenisPermintaan.nama,
              kategori_permintaan_nama: masterKategoriPermintaan.nama,
              detail_permintaan_nama: masterDetailPermintaan.nama,
            })
            .from(dokumenTransaksi)
            .leftJoin(masterFungsi, eq(dokumenTransaksi.fungsiId, masterFungsi.id))
            .leftJoin(masterKegiatan, eq(dokumenTransaksi.kegiatanJenisId, masterKegiatan.id))
            .leftJoin(masterKomponen, eq(dokumenTransaksi.komponenId, masterKomponen.id))
            .leftJoin(masterJenisPermintaan, eq(dokumenTransaksi.jenisPermintaanId, masterJenisPermintaan.id))
            .leftJoin(masterKategoriPermintaan, eq(dokumenTransaksi.kategoriPermintaanId, masterKategoriPermintaan.id))
            .leftJoin(masterDetailPermintaan, eq(dokumenTransaksi.detailPermintaanId, masterDetailPermintaan.id))
            .where(eq(dokumenTransaksi.id, params.id))
            .limit(1)

          const dok = rows[0]
          if (!dok) return Response.json({ error: 'Dokumen tidak ditemukan' }, { status: 404 })

          if (dok.status !== 'COMPLETED') {
            return Response.json({
              error: dok.jalur === DOKUMEN_JALUR.KETUA_TIM
                ? 'Dokumen sudah dikembalikan ke PJ Kegiatan'
                : 'Dokumen belum menyelesaikan approval',
            }, { status: 400 })
          }

          const ppspmLogs = await db
            .select({
              user_id: logAktivitas.userId,
              timestamp: logAktivitas.timestamp,
            })
            .from(logAktivitas)
            .where(and(
              eq(logAktivitas.dokumenId, params.id),
              eq(logAktivitas.aksi, 'PPSPM_APPROVE'),
            ))
            .orderBy(asc(logAktivitas.timestamp))
            .limit(1)

          const berkasItemRows = await db
            .select({
              item_id: berkasArsipItem.id,
              berkas_id: berkasArsipItem.berkasId,
              status_berkas: berkasArsip.statusBerkas,
              status_arsip: berkasArsip.statusArsip,
              nomor_spm: berkasArsip.nomorSpm,
            })
            .from(berkasArsipItem)
            .leftJoin(berkasArsip, eq(berkasArsipItem.berkasId, berkasArsip.id))
            .where(and(
              eq(berkasArsipItem.dokumenId, params.id),
              eq(berkasArsipItem.sourceType, ARCHIVE_SOURCE_TYPE.WORKFLOW),
            ))
            .limit(1)

          const ppspmLog = ppspmLogs[0]
          const berkasRecord = berkasItemRows[0]
          const isClassified = Boolean(berkasRecord)

          return Response.json({
            dokumen: {
              id: dok.id,
              judul: dok.judul,
              fungsi: { id: dok.fungsi_id ?? '', nama: dok.fungsi_nama ?? '\u2014' },
              kegiatan: { id: dok.kegiatan_jenis_id ?? '', nama: dok.kegiatan_nama ?? '\u2014' },
              is_non_material: dok.is_non_material ?? false,
              nominal_realisasi: normalizeNumericValue(dok.nominal_realisasi),
              nama_dokumen: dok.nama_dokumen,
              komponen_id: dok.komponen_id,
              komponen_nama: dok.komponen_nama ?? undefined,
              jenis_permintaan_id: dok.jenis_permintaan_id,
              jenis_permintaan_nama: dok.jenis_permintaan_nama ?? undefined,
              kategori_permintaan_id: dok.kategori_permintaan_id,
              kategori_permintaan_nama: dok.kategori_permintaan_nama ?? undefined,
              detail_permintaan_id: dok.detail_permintaan_id,
              detail_permintaan_nama: dok.detail_permintaan_nama ?? undefined,
              tanggal: dok.tanggal,
              tahun: dok.tahun,
              is_ketua_tim: dok.is_ketua_tim,
              lampiran_urls: parseLampiranUrls(dok.lampiran_urls),
              created_by: { id: dok.created_by, nama: 'Pegawai' },
              status: dok.status,
              is_archived: isClassified,
              jalur: dok.jalur,
              keterangan_detail: dok.keterangan_detail,
              ...(dok.jalur === DOKUMEN_JALUR.KETUA_TIM ? await ambilDetailKetuaTim(dok.id) : {}),
            },
            ppspm_approve: ppspmLog
              ? { nama: 'PPSPM', tanggal: ppspmLog.timestamp }
              : null,
            arsip: berkasRecord
              ? {
                  id: berkasRecord.berkas_id,
                  status_arsip: berkasRecord.status_arsip,
                  nomor_surat: berkasRecord.nomor_spm,
                }
              : null,
          })
        } catch (err) {
          console.error('[arsiparis/dokumen/:id] GET local query error:', toSafeErrorLog(err))
          return Response.json({ error: 'Gagal mengambil data' }, { status: 500 })
        }
      },
    },
  },
})
