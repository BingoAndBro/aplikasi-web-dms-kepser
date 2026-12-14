import { createFileRoute } from '@tanstack/react-router'
import { db } from '#/db/client'
import {
  addManualDocumentToOpenBerkas,
  addWorkflowDocumentToOpenBerkas,
  createBerkasArsipRepositoryForExecutor,
} from '#/lib/archive/berkas-arsip-service'
import {
  berkasArsipErrorResponse,
  parseBerkasIdParam,
  requireBerkasArsipApiSession,
  safeBerkasItemDto,
} from '#/lib/archive/berkas-arsip-api'
import { triggerDriveRunner } from '#/lib/google-drive/runner'
import { dokumenMasukBerkas } from '#/lib/google-drive/tautan-berkas'
import { addBerkasItemRequestSchema } from '#/lib/schemas/berkas-arsip'
import { requireSameOrigin } from '#/lib/security/same-origin'

export const Route = createFileRoute('/api/kasubag/berkas/$id/items')({
  server: {
    handlers: {
      POST: async ({ request, params }: { request: Request; params: Record<string, string> }) => {
        const sameOriginError = requireSameOrigin(request)
        if (sameOriginError) return sameOriginError

        const sessionOrResponse = await requireBerkasArsipApiSession(request)
        if (sessionOrResponse instanceof Response) return sessionOrResponse

        const berkasId = parseBerkasIdParam(params.id)
        if (berkasId instanceof Response) return berkasId

        const parsed = addBerkasItemRequestSchema.safeParse(await request.json().catch(() => null))
        if (!parsed.success) {
          return Response.json(
            { error: parsed.error.issues[0]?.message ?? 'Body item berkas tidak valid' },
            { status: 400 },
          )
        }

        try {
          const isi = parsed.data
          const actorUserId = sessionOrResponse.user.id
          // Item, riwayat berkas, dan isi tautan Drive-nya tersimpan bersama atau tidak sama sekali.
          const item = await db.transaction(async (tx) => {
            const deps = { repository: createBerkasArsipRepositoryForExecutor(tx) }
            const masuk = isi.source_type === 'WORKFLOW'
              ? await addWorkflowDocumentToOpenBerkas({ berkasId, dokumenId: isi.dokumen_id, actorUserId }, deps)
              : await addManualDocumentToOpenBerkas({ berkasId, manualArsipId: isi.manual_arsip_id, actorUserId }, deps)
            await dokumenMasukBerkas(tx, { berkasId, now: new Date() })
            return masuk
          })
          triggerDriveRunner()

          return Response.json({ item: safeBerkasItemDto(item) }, { status: 201 })
        } catch (error) {
          return berkasArsipErrorResponse(error)
        }
      },
    },
  },
})
