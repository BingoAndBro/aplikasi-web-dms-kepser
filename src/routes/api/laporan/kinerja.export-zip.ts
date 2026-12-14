import { createFileRoute } from '@tanstack/react-router'

import { getLocalServerSession, type LocalServerSession } from '#/lib/auth/local-server-auth'
import { buildLaporanZipEntries, buildManualArsipZipEntries } from '#/lib/export/laporan-zip-entries'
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
import { bisaBukaLaporanKinerja } from '#/lib/laporan/hak-laporan-kinerja'
import {
  loadTautanDokumenRows,
  loadTautanManualRows,
  selectExistingManualArsipIds,
  selectKinerjaDokumenIds,
} from '#/lib/laporan/tautan-repository'
import { bagianZipRequestSchema, type BagianZipRequest } from '#/lib/schemas/export'
import { requireSameOrigin } from '#/lib/security/same-origin'

const KIND_TIKET = 'laporan-kinerja'
const LABEL_LOG = 'laporan/kinerja.export-zip'

export const Route = createFileRoute('/api/laporan/kinerja/export-zip')({
  ssr: false,
  server: {
    handlers: {
      POST: async ({ request }: { request: Request }) => {
        const sameOriginError = requireSameOrigin(request)
        if (sameOriginError) return sameOriginError

        try {
          const session = await sesiLaporanKinerja(request)
          if (session instanceof Response) return session

          const mode = bacaModeZip(request)
          if (!mode) return Response.json({ error: 'Permintaan tidak dikenal' }, { status: 400 })

          const parsed = bagianZipRequestSchema.safeParse(await request.json().catch(() => null))
          if (!parsed.success) {
            return Response.json({ error: parsed.error.issues[0]?.message ?? 'Daftar dokumen tidak valid' }, { status: 400 })
          }
          const tooMany = tolakTerlaluBanyak(parsed.data.dokumen_ids.length + parsed.data.manual_arsip_ids.length, mode)
          if (tooMany) return tooMany

          const sumber = await muatSumberKinerja(session, parsed.data)
          if (mode === 'rencana') return await responsRencanaZip(sumber)
          return await responsTiketZip({ request, sumber, pemilik: session.user.id, kind: KIND_TIKET, payload: parsed.data })
        } catch (error) {
          return responsGalatZip(error, LABEL_LOG)
        }
      },
      // Navigasi GET tidak mengirim Origin; perlindungannya tiket acak sekali pakai yang terikat ke pengguna sesi ini.
      GET: async ({ request }: { request: Request }) => {
        try {
          const session = await sesiLaporanKinerja(request)
          if (session instanceof Response) return session

          const parsed = bagianZipRequestSchema.safeParse(
            ambilTiketZip(request, { pemilik: session.user.id, kind: KIND_TIKET }),
          )
          if (!parsed.success) return responsTiketKedaluwarsa()

          const sumber = await muatSumberKinerja(session, parsed.data)
          const response = await responsUnduhZip(sumber, parsed.data.nomor)
          console.info(`[${LABEL_LOG}] export completed`, { actor: session.user.id, documentCount: sumber.daftar.length })
          return response
        } catch (error) {
          return responsGalatZip(error, LABEL_LOG)
        }
      },
    },
  },
})

/** Haknya diperiksa di setiap langkah, jadi penugasan yang dicabut langsung menghentikan unduhan. */
async function sesiLaporanKinerja(request: Request): Promise<LocalServerSession | Response> {
  const session = await getLocalServerSession(request)
  if (!session) return Response.json({ error: 'Unauthorized' }, { status: 401 })
  if (!(await bisaBukaLaporanKinerja({ userId: session.user.id, roles: session.roles }))) {
    return Response.json({ error: 'Akses ditolak' }, { status: 403 })
  }
  return session
}

/** Penyaringnya sama dengan tautan LAPORAN_KINERJA; ID di luar cakupan laporan diabaikan. */
async function muatSumberKinerja(session: LocalServerSession, data: BagianZipRequest): Promise<SumberZip> {
  const [dokumenIds, manualIds] = await Promise.all([
    selectKinerjaDokumenIds(data.dokumen_ids),
    selectExistingManualArsipIds(data.manual_arsip_ids),
  ])
  const [dokumenRows, manualRows] = await Promise.all([loadTautanDokumenRows(dokumenIds), loadTautanManualRows(manualIds)])

  return {
    daftar: [...await buildLaporanZipEntries(dokumenRows), ...await buildManualArsipZipEntries(manualRows)],
    awalan: 'Laporan Kinerja',
    requesterLabel: session.user.displayName ?? session.user.username,
    requesterRole: session.activeRole,
    sourceDescription: 'Laporan Kinerja (filter aktif klien)',
  }
}
