import { createFileRoute } from '@tanstack/react-router'
import { getLocalServerSession, hasLocalRole } from '#/lib/auth/local-server-auth'
import { ROLES } from '#/lib/constants/roles'
import { PenambahanDokumenError, tambahDokumenKetuaTim } from '#/lib/dokumen/penambahan-ketua-tim'
import { triggerDriveRunner } from '#/lib/google-drive/runner'
import { penambahanDokumenSchema } from '#/lib/schemas/penambahan-dokumen'
import { requireSameOrigin } from '#/lib/security/same-origin'

// ---------------------------------------------------------------------------
// POST /api/pegawai/penambahan-dokumen — PJ Kegiatan menambahkan dokumen material
// yang tidak melalui alur pengajuan. Langsung COMPLETED dan masuk realisasi.
// ---------------------------------------------------------------------------

export const Route = createFileRoute('/api/pegawai/penambahan-dokumen')({
  server: {
    handlers: {
      POST: async ({ request }: { request: Request }) => {
        const sameOriginError = requireSameOrigin(request)
        if (sameOriginError) return sameOriginError

        const session = await getLocalServerSession(request)
        if (!session) return Response.json({ error: 'Unauthorized' }, { status: 401 })

        if (!hasLocalRole(session, ROLES.PEGAWAI)) {
          return Response.json({ error: 'Akses ditolak' }, { status: 403 })
        }

        let body: unknown
        try {
          body = await request.json()
        } catch {
          return Response.json({ error: 'Invalid JSON body' }, { status: 400 })
        }

        const parsed = penambahanDokumenSchema.safeParse(body)
        if (!parsed.success) {
          return Response.json({
            error: parsed.error.issues[0]?.message ?? 'Validasi gagal',
            details: parsed.error.flatten(),
          }, { status: 400 })
        }

        try {
          const dokumen = await tambahDokumenKetuaTim(session.user.id, parsed.data)
          triggerDriveRunner()
          return Response.json({ success: true, dokumen }, { status: 201 })
        } catch (err) {
          if (err instanceof PenambahanDokumenError) {
            return Response.json({ error: err.message }, { status: err.status })
          }
          console.error('[API/pegawai/penambahan-dokumen] error:', err)
          return Response.json({ error: 'Gagal menambahkan dokumen, silakan coba lagi' }, { status: 500 })
        }
      },
    },
  },
})
