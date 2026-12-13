import { createFileRoute } from '@tanstack/react-router'
import type { z } from 'zod'
import { and, eq, inArray } from 'drizzle-orm'

import { db } from '#/db/client'
import { dokumenTransaksi } from '#/db/schema/dokumen'
import {
  masterDetailPermintaan,
  masterFungsi,
  masterJenisPermintaan,
  masterKategoriPermintaan,
  masterKegiatan,
  masterKomponen,
} from '#/db/schema/master'
import { getLocalServerSession, type LocalServerSession } from '#/lib/auth/local-server-auth'
import { parseLampiranUrls } from '#/lib/dokumen'
import type { DokumenRow } from '#/lib/dokumen/types'
import { buildLaporanZipEntries } from '#/lib/export/laporan-zip-entries'
import {
  ambilTiketZip,
  bacaModeZip,
  responsGalatZip,
  responsRencanaZip,
  responsTiketKedaluwarsa,
  responsTiketZip,
  responsUnduhZip,
  tolakTerlaluBanyak,
  type SumberZip,
} from '#/lib/export/unduh-zip'
import { exportZipRequestSchema } from '#/lib/schemas/export'
import { requireSameOrigin } from '#/lib/security/same-origin'

const KIND_TIKET = 'laporan-saya'
const LABEL_LOG = 'laporan/saya.export-zip'

export const Route = createFileRoute('/api/laporan/saya/export-zip')({
  ssr: false,
  server: {
    handlers: {
      POST: async ({ request }: { request: Request }) => {
        const sameOriginError = requireSameOrigin(request)
        if (sameOriginError) return sameOriginError

        const session = await getLocalServerSession(request)
        if (!session) {
          return Response.json({ error: 'Unauthorized' }, { status: 401 })
        }

        const parsed = exportZipRequestSchema.safeParse(await request.json().catch(() => null))
        if (!parsed.success) {
          return Response.json(
            { error: parsed.error.issues[0]?.message ?? 'Daftar dokumen tidak valid' },
            { status: 400 },
          )
        }

        const mode = bacaModeZip(request)
        const tooMany = tolakTerlaluBanyak(parsed.data.dokumen_ids.length, mode)
        if (tooMany) return tooMany

        try {
          const sumber = await muatSumberSaya(session, parsed.data)
          if (mode === 'rencana') return await responsRencanaZip(sumber)
          if (mode === 'ticket') {
            return await responsTiketZip({
              request, sumber, pemilik: session.user.id, kind: KIND_TIKET, payload: parsed.data,
            })
          }
          return await unduh(session, sumber, parsed.data.nomor)
        } catch (error) {
          return responsGalatZip(error, LABEL_LOG)
        }
      },
      // D-31: unduhan bawaan browser lewat tiket sekali pakai dari POST ?mode=ticket.
      // Tanpa cek same-origin: navigasi GET tidak mengirim Origin; perlindungannya
      // adalah tiket acak yang terikat ke pengguna sesi ini.
      GET: async ({ request }: { request: Request }) => {
        const session = await getLocalServerSession(request)
        if (!session) {
          return Response.json({ error: 'Unauthorized' }, { status: 401 })
        }

        const parsed = exportZipRequestSchema.safeParse(
          ambilTiketZip(request, { pemilik: session.user.id, kind: KIND_TIKET }),
        )
        if (!parsed.success) return responsTiketKedaluwarsa()

        try {
          return await unduh(session, await muatSumberSaya(session, parsed.data), parsed.data.nomor)
        } catch (error) {
          return responsGalatZip(error, LABEL_LOG)
        }
      },
    },
  },
})

async function unduh(session: LocalServerSession, sumber: SumberZip, nomor?: number | null): Promise<Response> {
  const response = await responsUnduhZip(sumber, nomor)
  console.info(`[${LABEL_LOG}] export completed`, { actor: session.user.id, documentCount: sumber.daftar.length })
  return response
}

/** Hanya dokumen final milik peminta; ID lain diabaikan diam-diam. */
async function muatSumberSaya(
  session: LocalServerSession,
  data: z.infer<typeof exportZipRequestSchema>,
): Promise<SumberZip> {
  const rawRows = await db
    .select({
      id: dokumenTransaksi.id,
      judul: dokumenTransaksi.judul,
      fungsi_id: dokumenTransaksi.fungsiId,
      kegiatan_jenis_id: dokumenTransaksi.kegiatanJenisId,
      is_ketua_tim: dokumenTransaksi.isKetuaTim,
      status: dokumenTransaksi.status,
      current_step: dokumenTransaksi.currentStep,
      revision_target: dokumenTransaksi.revisionTarget,
      revision_notes: dokumenTransaksi.revisionNotes,
      lampiran_urls: dokumenTransaksi.lampiranUrls,
      tahun: dokumenTransaksi.tahun,
      tanggal: dokumenTransaksi.tanggal,
      created_by: dokumenTransaksi.createdBy,
      nominal_realisasi: dokumenTransaksi.nominalRealisasi,
      is_non_material: dokumenTransaksi.isNonMaterial,
      nama_dokumen: dokumenTransaksi.namaDokumen,
      keterangan_detail: dokumenTransaksi.keteranganDetail,
      created_at: dokumenTransaksi.createdAt,
      updated_at: dokumenTransaksi.updatedAt,
      komponen_id: dokumenTransaksi.komponenId,
      komponen_nama: masterKomponen.nama,
      jenis_permintaan_id: dokumenTransaksi.jenisPermintaanId,
      kategori_permintaan_id: dokumenTransaksi.kategoriPermintaanId,
      detail_permintaan_id: dokumenTransaksi.detailPermintaanId,
      fungsi_nama: masterFungsi.nama,
      kegiatan_nama: masterKegiatan.nama,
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
    .where(and(
      inArray(dokumenTransaksi.id, data.dokumen_ids),
      eq(dokumenTransaksi.createdBy, session.user.id),
      inArray(dokumenTransaksi.status, ['COMPLETED', 'TERSIMPAN']),
    ))

  const rows: DokumenRow[] = rawRows.map(row => ({
    ...row,
    created_at: row.created_at.toISOString(),
    updated_at: row.updated_at.toISOString(),
    lampiran_urls: parseLampiranUrls(row.lampiran_urls),
    nominal_realisasi: normalizeNumericValue(row.nominal_realisasi),
    is_non_material: row.is_non_material ?? false,
    nama_dokumen: row.nama_dokumen ?? null,
    keterangan_detail: row.keterangan_detail ?? null,
    fungsi_nama: row.fungsi_nama ?? undefined,
    kegiatan_nama: row.kegiatan_nama ?? undefined,
    komponen_id: row.komponen_id ?? null,
    komponen_nama: row.komponen_nama ?? undefined,
    jenis_permintaan_nama: row.jenis_permintaan_nama ?? undefined,
    kategori_permintaan_nama: row.kategori_permintaan_nama ?? undefined,
    detail_permintaan_nama: row.detail_permintaan_nama ?? undefined,
  }))

  return {
    daftar: await buildLaporanZipEntries(rows),
    awalan: 'Laporan Saya',
    requesterLabel: session.user.displayName ?? session.user.username,
    requesterRole: 'PEGAWAI',
    sourceDescription: 'Laporan Saya (filter aktif klien)',
  }
}

function normalizeNumericValue(value: string | number | null): number | null {
  if (value === null) return null
  if (typeof value === 'number') return value

  const parsed = Number(value)
  return Number.isFinite(parsed) ? parsed : null
}
