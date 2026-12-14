import { createFileRoute } from '@tanstack/react-router'

import { isDriveUuid, requireDriveAdmin } from '#/lib/google-drive/admin-route'
import { triggerDriveRunner } from '#/lib/google-drive/runner'
import { revokeTautanByAdmin } from '#/lib/laporan/tautan-repository'

const tidakDitemukan = () => Response.json({ error: 'Tautan tidak ditemukan' }, { status: 404 })

// POST /api/admin/tautan/$id/cabut -- ADMIN mencabut tautan pengguna mana pun.
export const Route = createFileRoute('/api/admin/tautan/$id/cabut')({
  ssr: false,
  server: {
    handlers: {
      POST: async ({ request, params }: { request: Request; params: Record<string, string> }) => {
        const session = await requireDriveAdmin(request)
        if (session instanceof Response) return session
        if (!isDriveUuid(params.id)) return tidakDitemukan()
        try {
          const hasil = await revokeTautanByAdmin(params.id, session.user.id)
          if (hasil === 'not_found') return tidakDitemukan()
          if (hasil === 'already_revoked') return Response.json({ error: 'Tautan ini sudah dicabut' }, { status: 409 })
          console.info('[admin/tautan] tautan dicabut', { actor: session.user.id, tautanId: params.id })
          triggerDriveRunner()
          return Response.json({ success: true })
        } catch (error) {
          console.error('[admin/tautan] gagal mencabut tautan', error instanceof Error ? error.name : 'galat')
          return Response.json({ error: 'Gagal mencabut tautan' }, { status: 500 })
        }
      },
    },
  },
})
