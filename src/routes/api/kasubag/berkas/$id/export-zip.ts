import { createFileRoute } from '@tanstack/react-router'

import {
  parseBerkasIdParam,
  requireBerkasArsipApiSession,
} from '#/lib/archive/berkas-arsip-api'
import { getBerkasArsipDetail, type BerkasArsipDetailDto } from '#/lib/archive/berkas-arsip-read-model'
import type { LocalServerSession } from '#/lib/auth/local-server-auth'
import { BERKAS_ARCHIVE_STATUS, BERKAS_STATUS } from '#/lib/constants/archive-status'
import { muatEntriZipBerkas } from '#/lib/export/berkas-zip-entries'
import {
  ambilTiketZip,
  bacaModeZip,
  responsGalatZip,
  responsRencanaZip,
  responsTiketKedaluwarsa,
  responsTiketZip,
  responsUnduhZip,
  type SumberZip,
} from '#/lib/export/unduh-zip'
import { bagianZipRequestSchema, type BagianZipRequest } from '#/lib/schemas/export'
import { requireSameOrigin } from '#/lib/security/same-origin'

const LABEL_LOG = 'arsiparis/berkas/:id/export-zip'

type RouteArgs = { request: Request; params: Record<string, string> }
type Akses = { session: LocalServerSession; berkasId: string; detail: BerkasArsipDetailDto }

export const Route = createFileRoute('/api/kasubag/berkas/$id/export-zip')({
  server: {
    handlers: {
      POST: async ({ request, params }: RouteArgs) => {
        const sameOriginError = requireSameOrigin(request)
        if (sameOriginError) return sameOriginError

        const akses = await periksaAkses(request, params)
        if (akses instanceof Response) return akses

        try {
          const mode = bacaModeZip(request)
          if (mode === 'rencana') return await responsRencanaZip(await muatSumber(akses))
          if (mode !== 'ticket') return Response.json({ error: 'Permintaan tidak dikenal' }, { status: 400 })

          const parsed = bagianZipRequestSchema.safeParse(await request.json().catch(() => null))
          if (!parsed.success) {
            return Response.json(
              { error: parsed.error.issues[0]?.message ?? 'Daftar dokumen tidak valid' },
              { status: 400 },
            )
          }

          return await responsTiketZip({
            request,
            sumber: await muatSumber(akses, parsed.data),
            ...identitasTiket(akses),
            payload: parsed.data,
          })
        } catch (error) {
          return responsGalatZip(error, LABEL_LOG)
        }
      },
      // Status berkas diperiksa ulang: berkas bisa dimusnahkan setelah tiket dibuat.
      GET: async ({ request, params }: RouteArgs) => {
        const akses = await periksaAkses(request, params)
        if (akses instanceof Response) return akses

        const parsed = bagianZipRequestSchema.safeParse(ambilTiketZip(request, identitasTiket(akses)))
        if (!parsed.success) return responsTiketKedaluwarsa()

        try {
          const sumber = await muatSumber(akses, parsed.data)
          const response = await responsUnduhZip(sumber, parsed.data.nomor)
          console.info(`[${LABEL_LOG}] export completed`, {
            berkasId: akses.berkasId,
            actor: akses.session.user.id,
            itemCount: sumber.daftar.length,
          })
          return response
        } catch (error) {
          return responsGalatZip(error, LABEL_LOG)
        }
      },
    },
  },
})

async function periksaAkses(request: Request, params: Record<string, string>): Promise<Akses | Response> {
  const session = await requireBerkasArsipApiSession(request)
  if (session instanceof Response) return session

  const berkasId = parseBerkasIdParam(params.id)
  if (berkasId instanceof Response) return berkasId

  let result
  try {
    result = await getBerkasArsipDetail(berkasId)
  } catch {
    console.error(`[${LABEL_LOG}] detail query error`)
    return Response.json({ error: 'Gagal menyiapkan ekspor ZIP' }, { status: 500 })
  }

  if (result.status === 'not_found') {
    return Response.json({ error: 'Berkas tidak ditemukan' }, { status: 404 })
  }

  const { detail } = result
  if (detail.status_arsip === BERKAS_ARCHIVE_STATUS.DIMUSNAHKAN) {
    return Response.json({ error: 'Data file sudah dimusnahkan' }, { status: 410 })
  }
  if (detail.status_berkas !== BERKAS_STATUS.CLOSED) {
    return Response.json({ error: 'Berkas belum ditutup, tidak bisa diekspor' }, { status: 409 })
  }

  return { session, berkasId, detail }
}

function identitasTiket({ session, berkasId }: Akses) {
  return { pemilik: session.user.id, kind: `berkas:${berkasId}` }
}

async function muatSumber({ session, berkasId, detail }: Akses, pilihan?: BagianZipRequest): Promise<SumberZip> {
  const klasifikasi = detail.klasifikasi_nama_snapshot
  return {
    daftar: await muatEntriZipBerkas(berkasId, pilihan),
    awalan: `Berkas ${klasifikasi}`,
    akhiran: ` - TA ${detail.tahun_anggaran}`,
    denganPeriode: false,
    requesterLabel: session.user.displayName ?? session.user.username,
    requesterRole: 'KEPALA_SUB_BAGIAN_UMUM',
    sourceDescription: `Berkas ${klasifikasi} TA ${detail.tahun_anggaran}, Nomor SPM ${detail.nomor_spm?.trim() || '(tanpa nomor SPM)'}`,
  }
}
