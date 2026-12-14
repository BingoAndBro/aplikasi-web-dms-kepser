import { createFileRoute } from '@tanstack/react-router'

import { parseBerkasIdParam, requireBerkasArsipApiSession } from '#/lib/archive/berkas-arsip-api'
import { triggerDriveRunner } from '#/lib/google-drive/runner'
import { gagalBuatTautanDrive, getTautanPublicBaseUrl, periksaSyaratDrive } from '#/lib/laporan/tautan'
import { buatTautanBerkas, muatTautanBerkas } from '#/lib/laporan/tautan-berkas'
import type { TautanBerkasDibuatResponse, TautanBerkasResponse } from '#/lib/laporan/tautan-shared'
import { buatTautanBerkasRequestSchema } from '#/lib/schemas/tautan'
import { requireSameOrigin } from '#/lib/security/same-origin'

type RouteArgs = { request: Request; params: Record<string, string> }

const tidakDitemukan = () => Response.json({ error: 'Berkas tidak ditemukan' }, { status: 404 })

// Tautan satu berkas arsip, hanya untuk Kepala Sub Bagian Umum. GET: semua tautannya. POST: buat satu;
// bila jenis akses itu sudah punya tautan aktif, 409 beserta tautan tersebut.
export const Route = createFileRoute('/api/kasubag/berkas/$id/tautan')({
  ssr: false,
  server: {
    handlers: {
      GET: async ({ request, params }: RouteArgs) => {
        const session = await requireBerkasArsipApiSession(request)
        if (session instanceof Response) return session
        const berkasId = parseBerkasIdParam(params.id)
        if (berkasId instanceof Response) return berkasId
        try {
          const isi = await muatTautanBerkas(berkasId)
          if (!isi) return tidakDitemukan()
          return Response.json(
            { ...isi, public_base_url: getTautanPublicBaseUrl() } satisfies TautanBerkasResponse,
            { headers: { 'Cache-Control': 'no-store' } },
          )
        } catch {
          console.error('[kasubag/berkas/tautan] list error')
          return Response.json({ error: 'Gagal memuat tautan berkas' }, { status: 500 })
        }
      },
      POST: async ({ request, params }: RouteArgs) => {
        const sameOriginError = requireSameOrigin(request)
        if (sameOriginError) return sameOriginError
        const session = await requireBerkasArsipApiSession(request)
        if (session instanceof Response) return session
        const berkasId = parseBerkasIdParam(params.id)
        if (berkasId instanceof Response) return berkasId
        const parsed = buatTautanBerkasRequestSchema.safeParse(await request.json().catch(() => null))
        if (!parsed.success) {
          return Response.json({ error: parsed.error.issues[0]?.message ?? 'Data tautan tidak valid' }, { status: 400 })
        }
        try {
          if (parsed.data.akses === 'DRIVE') {
            const gagal = await periksaSyaratDrive(session)
            if (gagal) return Response.json({ error: gagal.error, kode: gagal.kode }, { status: gagal.status })
          }
          const hasil = await buatTautanBerkas({ ...parsed.data, berkasId, olehId: session.user.id, now: new Date() })
          if (hasil.hasil === 'BERKAS_TIDAK_ADA') return tidakDitemukan()
          if (hasil.hasil === 'DIMUSNAHKAN') {
            return Response.json({ error: 'File berkas ini sudah dimusnahkan, jadi tidak bisa dibagikan lagi' }, { status: 410 })
          }
          const body: TautanBerkasDibuatResponse = { tautan: hasil.tautan, public_base_url: getTautanPublicBaseUrl() }
          if (hasil.hasil === 'SUDAH_ADA') {
            return Response.json({ error: 'Berkas ini sudah punya tautan aktif untuk jenis akses itu', ...body }, { status: 409 })
          }
          if (hasil.tautan.akses === 'DRIVE') triggerDriveRunner()
          console.info('[kasubag/berkas/tautan] tautan dibuat', {
            actor: session.user.id, berkasId, tautanId: hasil.tautan.id, akses: hasil.tautan.akses,
          })
          return Response.json(body, { status: 201 })
        } catch (error) {
          const gagal = gagalBuatTautanDrive(error)
          if (gagal) return Response.json({ error: gagal.error, kode: gagal.kode }, { status: gagal.status })
          console.error('[kasubag/berkas/tautan] create error')
          return Response.json({ error: 'Gagal membuat tautan' }, { status: 500 })
        }
      },
    },
  },
})
