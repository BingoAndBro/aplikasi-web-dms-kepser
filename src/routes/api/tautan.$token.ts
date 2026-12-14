import { createFileRoute } from '@tanstack/react-router'

import { buildTautanDetail, requireTautanViewer } from '#/lib/laporan/tautan'
import { recordTautanAccess } from '#/lib/laporan/tautan-repository'
import { isiTautanQuerySchema } from '#/lib/schemas/tautan'

// Isi Tautan Laporan untuk halaman /tautan/$token. Tautan LOGIN wajib login
// (role apa pun); tautan PUBLIK terbuka tanpa akun. Keduanya: isi snapshot
// sudah diotorisasi terhadap pembuat tautan saat dibuat. Isi tautan berkas dibagi per
// halaman (`?halaman=`) dan bisa dicari (`?cari=`) di server.
export const Route = createFileRoute('/api/tautan/$token')({
  ssr: false,
  server: {
    handlers: {
      GET: async ({ request, params }: { request: Request; params: Record<string, string> }) => {
        try {
          const viewer = await requireTautanViewer(request, params.token)
          if (viewer instanceof Response) return viewer

          const query = isiTautanQuerySchema.safeParse(Object.fromEntries(new URL(request.url).searchParams))
          if (!query.success) return Response.json({ error: 'Halaman atau pencarian tidak valid' }, { status: 400 })

          const detail = await buildTautanDetail(viewer.tautan, query.data)

          try {
            // Pindah halaman dan mencari bukan pembukaan baru.
            if (query.data.halaman === 1 && !query.data.cari) await recordTautanAccess(viewer.tautan.id)
          } catch {
            // Penghitung akses hanya informasi; jangan gagalkan pembukaan tautan.
            console.error('[tautan/$token] gagal mencatat akses')
          }

          return Response.json(detail, { headers: { 'Cache-Control': 'no-store' } })
        } catch {
          console.error('[tautan/$token] load error')
          return Response.json({ error: 'Gagal memuat isi tautan' }, { status: 500 })
        }
      },
    },
  },
})
