import { createFileRoute } from '@tanstack/react-router'

import { driveRouteError, requireDrivePegawai } from '#/lib/google-drive/admin-route'
import { jawabBisaDibuka } from '#/lib/google-drive/email-akses'

// POST /api/google-drive/arsip/bisa-dibuka -- pegawai menjawab "Ya, bisa" pada cek buka.
export const Route = createFileRoute('/api/google-drive/arsip/bisa-dibuka')({
  ssr: false,
  server: {
    handlers: {
      POST: async ({ request }: { request: Request }) => {
        const session = await requireDrivePegawai(request)
        if (session instanceof Response) return session
        try {
          if (await jawabBisaDibuka({ userId: session.userId, now: new Date() })) return Response.json({ success: true })
          return Response.json({ error: 'Akses ke arsip belum siap' }, { status: 409 })
        } catch (error) {
          return driveRouteError(error, 'jawab cek buka')
        }
      },
    },
  },
})
