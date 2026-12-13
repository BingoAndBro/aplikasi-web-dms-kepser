import { createFileRoute } from '@tanstack/react-router'

import { hasLocalRole } from '#/lib/auth/local-server-auth'
import { ROLES } from '#/lib/constants/roles'
import { NO_STORE, driveRouteError, requireDrivePegawai } from '#/lib/google-drive/admin-route'
import { muatArsipPegawai } from '#/lib/google-drive/email-akses'

// GET /api/google-drive/arsip -- keadaan akses, email, dan link arsip milik pegawai yang login.
export const Route = createFileRoute('/api/google-drive/arsip/')({
  ssr: false,
  server: {
    handlers: {
      GET: async ({ request }: { request: Request }) => {
        const session = await requireDrivePegawai(request)
        if (session instanceof Response) return session
        try {
          const arsip = await muatArsipPegawai({
            userId: session.userId, kasubag: hasLocalRole(session, ROLES.KEPALA_SUB_BAGIAN_UMUM),
          })
          return Response.json(arsip, { headers: NO_STORE })
        } catch (error) {
          return driveRouteError(error, 'muat arsip pegawai')
        }
      },
    },
  },
})
