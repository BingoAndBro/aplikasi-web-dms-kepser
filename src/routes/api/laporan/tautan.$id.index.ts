import { createFileRoute } from '@tanstack/react-router'

import { getLocalServerSession } from '#/lib/auth/local-server-auth'
import { NO_STORE, driveRouteError } from '#/lib/google-drive/admin-route'
import { muatRincianTautan } from '#/lib/google-drive/rincian-tautan'
import { triggerDriveRunner } from '#/lib/google-drive/runner'
import { isUuid } from '#/lib/laporan/tautan'
import { rincianTautanQuerySchema } from '#/lib/schemas/tautan'

const tidakDitemukan = () => Response.json({ error: 'Tautan tidak ditemukan' }, { status: 404, headers: NO_STORE })

// GET /api/laporan/tautan/$id?halaman= -- rincian tautan Google Drive untuk pengelolanya
// (hak-tautan.ts). Tautan orang lain, yang sudah dicabut, atau bukan DRIVE dijawab sama dengan yang tidak ada (404).
export const Route = createFileRoute('/api/laporan/tautan/$id/')({
  ssr: false,
  server: {
    handlers: {
      GET: async ({ request, params }: { request: Request; params: Record<string, string> }) => {
        const session = await getLocalServerSession(request)
        if (!session) return Response.json({ error: 'Unauthorized' }, { status: 401 })
        if (!isUuid(params.id)) return tidakDitemukan()
        const query = rincianTautanQuerySchema.safeParse({ halaman: new URL(request.url).searchParams.get('halaman') ?? undefined })
        if (!query.success) return Response.json({ error: 'Halaman tidak valid' }, { status: 400 })
        try {
          const rincian = await muatRincianTautan({ tautanId: params.id, oleh: { userId: session.user.id, roles: session.roles }, halaman: query.data.halaman })
          if (!rincian) return tidakDitemukan()
          // Dialognya memuat ulang selama tautan disiapkan; sekalian menyusul job yang jadwalnya terlewat.
          triggerDriveRunner()
          return Response.json(rincian, { headers: NO_STORE })
        } catch (error) {
          return driveRouteError(error, 'muat rincian tautan')
        }
      },
    },
  },
})
