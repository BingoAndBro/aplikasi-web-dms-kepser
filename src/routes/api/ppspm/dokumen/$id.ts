import { createFileRoute } from '@tanstack/react-router'
import { and, asc, eq } from 'drizzle-orm'
import { db } from '#/db/client'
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
import { DOKUMEN_JALUR } from '#/lib/constants/document-status'
import { parseLampiranUrls } from '#/lib/dokumen'
import { ambilDetailKetuaTim } from '#/lib/dokumen/daftar-ketua-tim'
import { bisaDibacaPpspm } from '#/lib/dokumen/hak-baca'

function isUuid(value: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value)
}

function normalizeNumericValue(value: string | number | null): number | null {
  if (value === null) return null
  if (typeof value === 'number') return value

  const parsed = Number(value)
  return Number.isFinite(parsed) ? parsed : null
}

// ---------------------------------------------------------------------------
// GET /api/ppspm/dokumen/[id] - get dokumen detail for Ppspm
// ---------------------------------------------------------------------------

export const Route = createFileRoute('/api/ppspm/dokumen/$id')({
  server: {
    handlers: {
      GET: async ({ request, params }: { request: Request; params: Record<string, string> }) => {
        const session = await getLocalServerSession(request)
        if (!session) return Response.json({ error: 'Unauthorized' }, { status: 401 })
        if (!hasLocalRole(session, 'PPSPM')) return Response.json({ error: 'Akses ditolak' }, { status: 403 })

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
              status: dokumenTransaksi.status,
              current_step: dokumenTransaksi.currentStep,
              revision_target: dokumenTransaksi.revisionTarget,
              jalur: dokumenTransaksi.jalur,
              revision_notes: dokumenTransaksi.revisionNotes,
              lampiran_urls: dokumenTransaksi.lampiranUrls,
              tahun: dokumenTransaksi.tahun,
              tanggal: dokumenTransaksi.tanggal,
              created_by: dokumenTransaksi.createdBy,
              created_at: dokumenTransaksi.createdAt,
              updated_at: dokumenTransaksi.updatedAt,
              lampiran_dibersihkan_at: dokumenTransaksi.lampiranDibersihkanAt,
              lampiran_dibersihkan_alasan: dokumenTransaksi.lampiranDibersihkanAlasan,
              nominal_realisasi: dokumenTransaksi.nominalRealisasi,
              is_non_material: dokumenTransaksi.isNonMaterial,
              nama_dokumen: dokumenTransaksi.namaDokumen,
              keterangan_detail: dokumenTransaksi.keteranganDetail,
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

          if (!bisaDibacaPpspm({ status: dok.status, revisionTarget: dok.revision_target, jalur: dok.jalur })) {
            return Response.json({ error: 'Dokumen tidak tersedia untuk PPSPM' }, { status: 400 })
          }

          const ppkLogs = await db
            .select({
              user_id: logAktivitas.userId,
              timestamp: logAktivitas.timestamp,
            })
            .from(logAktivitas)
            .where(and(
              eq(logAktivitas.dokumenId, params.id),
              eq(logAktivitas.aksi, 'PPK_APPROVE'),
            ))
            .orderBy(asc(logAktivitas.timestamp))
            .limit(1)

          const logs = await db
            .select({
              id: logAktivitas.id,
              dokumen_id: logAktivitas.dokumenId,
              user_id: logAktivitas.userId,
              aksi: logAktivitas.aksi,
              catatan: logAktivitas.catatan,
              step_urutan: logAktivitas.stepUrutan,
              timestamp: logAktivitas.timestamp,
            })
            .from(logAktivitas)
            .where(eq(logAktivitas.dokumenId, params.id))
            .orderBy(asc(logAktivitas.timestamp))

          const ppkValidation = ppkLogs[0]

          return Response.json({
            dokumen: {
              id: dok.id,
              judul: dok.judul,
              fungsi_id: dok.fungsi_id,
              fungsi_nama: dok.fungsi_nama ?? '\u2014',
              kegiatan_jenis_id: dok.kegiatan_jenis_id,
              kegiatan_nama: dok.kegiatan_nama ?? '\u2014',
              is_ketua_tim: dok.is_ketua_tim,
              status: dok.status,
              jalur: dok.jalur,
              lampiran_urls: parseLampiranUrls(dok.lampiran_urls),
              tahun: dok.tahun,
              tanggal: dok.tanggal,
              created_by: dok.created_by,
              created_at: dok.created_at,
              lampiran_dibersihkan_at: dok.lampiran_dibersihkan_at,
              lampiran_dibersihkan_alasan: dok.lampiran_dibersihkan_alasan,
              revision_notes: dok.revision_notes,
              nominal_realisasi: normalizeNumericValue(dok.nominal_realisasi),
              is_non_material: dok.is_non_material,
              nama_dokumen: dok.nama_dokumen,
              keterangan_detail: dok.keterangan_detail,
              komponen_id: dok.komponen_id,
              komponen_nama: dok.komponen_nama ?? undefined,
              jenis_permintaan_id: dok.jenis_permintaan_id,
              kategori_permintaan_id: dok.kategori_permintaan_id,
              detail_permintaan_id: dok.detail_permintaan_id,
              jenis_permintaan_nama: dok.jenis_permintaan_nama ?? undefined,
              kategori_permintaan_nama: dok.kategori_permintaan_nama ?? undefined,
              detail_permintaan_nama: dok.detail_permintaan_nama ?? undefined,
              ...(dok.jalur === DOKUMEN_JALUR.KETUA_TIM ? await ambilDetailKetuaTim(dok.id) : {}),
            },
            ppkValidation: ppkValidation
              ? { user_id: ppkValidation.user_id, timestamp: ppkValidation.timestamp }
              : null,
            logs,
          })
        } catch (err) {
          console.error('[ppspm/dokumen/:id] GET local query error:', err)
          return Response.json({ error: 'Gagal mengambil data' }, { status: 500 })
        }
      },
    },
  },
})
