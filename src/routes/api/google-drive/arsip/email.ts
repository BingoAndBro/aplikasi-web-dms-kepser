import { createFileRoute } from '@tanstack/react-router'

import { hasLocalRole } from '#/lib/auth/local-server-auth'
import { ROLES } from '#/lib/constants/roles'
import { driveRouteError, parseDriveBody, requireDrivePegawai } from '#/lib/google-drive/admin-route'
import { simpanEmailPegawai } from '#/lib/google-drive/email-akses'
import { triggerDriveRunner } from '#/lib/google-drive/runner'
import { emailArsipRequestSchema } from '#/lib/schemas/google-drive'

// PUT /api/google-drive/arsip/email -- pegawai mengonfirmasi atau mengganti email Google miliknya.
export const Route = createFileRoute('/api/google-drive/arsip/email')({
  ssr: false,
  server: {
    handlers: {
      PUT: async ({ request }: { request: Request }) => {
        const session = await requireDrivePegawai(request)
        if (session instanceof Response) return session
        const body = await parseDriveBody(request, emailArsipRequestSchema)
        if (body instanceof Response) return body
        try {
          await simpanEmailPegawai({
            userId: session.userId,
            email: body.email,
            bolehKosong: hasLocalRole(session, ROLES.KEPALA_SUB_BAGIAN_UMUM),
            now: new Date(),
          })
        } catch (error) {
          return driveRouteError(error, 'simpan email pegawai')
        }
        triggerDriveRunner()
        return Response.json({ success: true })
      },
    },
  },
})
