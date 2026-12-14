import { createFileRoute } from '@tanstack/react-router'

import { getLocalServerSession } from '#/lib/auth/local-server-auth'
import { driveRouteError, parseDriveBody } from '#/lib/google-drive/admin-route'
import { tambahEmailTautan } from '#/lib/google-drive/email-tautan'
import { triggerDriveRunner } from '#/lib/google-drive/runner'
import { isUuid } from '#/lib/laporan/tautan'
import { tambahEmailTautanRequestSchema } from '#/lib/schemas/google-drive'
import { requireSameOrigin } from '#/lib/security/same-origin'

// POST /api/laporan/tautan/$id/email -- pengelola menambah satu email luar ke tautan Google Drive-nya.
export const Route = createFileRoute('/api/laporan/tautan/$id/email/')({
  ssr: false,
  server: {
    handlers: {
      POST: async ({ request, params }: { request: Request; params: Record<string, string> }) => {
        const sameOriginError = requireSameOrigin(request)
        if (sameOriginError) return sameOriginError
        const session = await getLocalServerSession(request)
        if (!session) return Response.json({ error: 'Unauthorized' }, { status: 401 })
        if (!isUuid(params.id)) return Response.json({ error: 'Tautan tidak ditemukan' }, { status: 404 })
        const body = await parseDriveBody(request, tambahEmailTautanRequestSchema)
        if (body instanceof Response) return body
        try {
          await tambahEmailTautan({ tautanId: params.id, oleh: { userId: session.user.id, roles: session.roles }, email: body.email, now: new Date() })
        } catch (error) {
          return driveRouteError(error, 'tambah email tautan')
        }
        triggerDriveRunner()
        return Response.json({ success: true }, { status: 201 })
      },
    },
  },
})
