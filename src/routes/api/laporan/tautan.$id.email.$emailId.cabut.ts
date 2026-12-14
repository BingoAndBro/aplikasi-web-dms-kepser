import { createFileRoute } from '@tanstack/react-router'

import { getLocalServerSession } from '#/lib/auth/local-server-auth'
import { driveRouteError } from '#/lib/google-drive/admin-route'
import { cabutEmailTautan } from '#/lib/google-drive/email-tautan'
import { triggerDriveRunner } from '#/lib/google-drive/runner'
import { isUuid } from '#/lib/laporan/tautan'
import { requireSameOrigin } from '#/lib/security/same-origin'

// POST /api/laporan/tautan/$id/email/$emailId/cabut -- pembuat mencabut satu email luar.
export const Route = createFileRoute('/api/laporan/tautan/$id/email/$emailId/cabut')({
  ssr: false,
  server: {
    handlers: {
      POST: async ({ request, params }: { request: Request; params: Record<string, string> }) => {
        const sameOriginError = requireSameOrigin(request)
        if (sameOriginError) return sameOriginError
        const session = await getLocalServerSession(request)
        if (!session) return Response.json({ error: 'Unauthorized' }, { status: 401 })
        if (!isUuid(params.id) || !isUuid(params.emailId)) return Response.json({ error: 'Tautan tidak ditemukan' }, { status: 404 })
        try {
          await cabutEmailTautan({ tautanId: params.id, emailId: params.emailId, oleh: { userId: session.user.id, roles: session.roles }, now: new Date() })
        } catch (error) {
          return driveRouteError(error, 'cabut email tautan')
        }
        triggerDriveRunner()
        return Response.json({ success: true })
      },
    },
  },
})
