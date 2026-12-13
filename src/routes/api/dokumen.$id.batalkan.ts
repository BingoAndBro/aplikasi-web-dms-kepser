import { createFileRoute } from '@tanstack/react-router'
import { and, eq } from 'drizzle-orm'
import { db } from '#/db/client'
import { dokumenTransaksi, logAktivitas } from '#/db/schema/dokumen'
import { getLocalServerSession, hasLocalRole } from '#/lib/auth/local-server-auth'
import { DOC_STATUS, FSM_ACTIONS, REVISION_TARGETS } from '#/lib/constants/document-status'
import { ROLES } from '#/lib/constants/roles'
import { HapusLampiranBatalError, hapusLampiranDokumenBatal } from '#/lib/dokumen/hapus-lampiran-batal'
import { isDokumenNonMaterial } from '#/lib/dokumen/non-material'
import {
  DokumenTransitionConflictError,
  dokumenTransitionConflictResponse,
} from '#/lib/dokumen/transition-conflict'
import { transition } from '#/lib/fsm'
import { triggerDriveRunner } from '#/lib/google-drive/runner'
import { batalkanDokumenSchema } from '#/lib/schemas/dokumen'
import { requireSameOrigin } from '#/lib/security/same-origin'
import type { DokumenJalur, StatusDokumen } from '#/lib/types/fsm'

function isUuid(value: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value)
}

// ---------------------------------------------------------------------------
// POST /api/dokumen/[id]/batalkan — pembuat menarik dokumen material miliknya
// saat dokumen itu kembali ke tangannya (NEED_REVISION, target USER). Final:
// data dan riwayatnya tetap tersimpan, file lampirannya dihapus permanen.
// ---------------------------------------------------------------------------

export const Route = createFileRoute('/api/dokumen/$id/batalkan')({
  server: {
    handlers: {
      POST: async ({ request, params }: { request: Request; params: Record<string, string> }) => {
        const sameOriginError = requireSameOrigin(request)
        if (sameOriginError) return sameOriginError

        const session = await getLocalServerSession(request)
        if (!session) return Response.json({ error: 'Unauthorized' }, { status: 401 })

        if (!hasLocalRole(session, ROLES.PEGAWAI)) {
          return Response.json({ error: 'Anda tidak memiliki akses' }, { status: 403 })
        }

        let body: unknown
        try {
          body = await request.json()
        } catch {
          return Response.json({ error: 'Invalid JSON body' }, { status: 400 })
        }

        const parsed = batalkanDokumenSchema.safeParse(body)
        if (!parsed.success) {
          return Response.json({
            error: parsed.error.issues[0]?.message ?? 'Validasi gagal',
            details: parsed.error.flatten(),
          }, { status: 400 })
        }

        if (!isUuid(params.id)) {
          return Response.json({ error: 'Dokumen tidak ditemukan' }, { status: 404 })
        }

        try {
          const rows = await db
            .select({
              created_by: dokumenTransaksi.createdBy,
              status: dokumenTransaksi.status,
              revision_target: dokumenTransaksi.revisionTarget,
              jalur: dokumenTransaksi.jalur,
              is_non_material: dokumenTransaksi.isNonMaterial,
              jenis_permintaan_id: dokumenTransaksi.jenisPermintaanId,
              kategori_permintaan_id: dokumenTransaksi.kategoriPermintaanId,
              detail_permintaan_id: dokumenTransaksi.detailPermintaanId,
            })
            .from(dokumenTransaksi)
            .where(eq(dokumenTransaksi.id, params.id))
            .limit(1)

          const dok = rows[0]
          if (!dok) return Response.json({ error: 'Dokumen tidak ditemukan' }, { status: 404 })

          if (dok.created_by !== session.user.id) {
            return Response.json({ error: 'Anda tidak memiliki akses' }, { status: 403 })
          }

          if (isDokumenNonMaterial(dok)) {
            return Response.json({ error: 'Dokumen Non-Material tidak bisa dibatalkan' }, { status: 400 })
          }

          const result = transition(
            dok.status as StatusDokumen,
            FSM_ACTIONS.BATALKAN,
            ROLES.PEGAWAI,
            dok.revision_target,
            dok.jalur as DokumenJalur,
          )
          if (!result.success) {
            return Response.json({
              error: 'Dokumen hanya bisa dibatalkan saat dikembalikan kepada Anda untuk direvisi',
            }, { status: 400 })
          }

          await db.transaction(async (tx) => {
            const now = new Date()
            const updatedRows = await tx
              .update(dokumenTransaksi)
              .set({
                status: result.newStatus,
                currentStep: result.newCurrentStep,
                revisionTarget: result.newRevisionTarget,
                revisionNotes: null,
                updatedAt: now,
              })
              .where(and(
                eq(dokumenTransaksi.id, params.id),
                eq(dokumenTransaksi.status, DOC_STATUS.NEED_REVISION),
                eq(dokumenTransaksi.revisionTarget, REVISION_TARGETS.USER),
              ))
              .returning({
                id: dokumenTransaksi.id,
                judul: dokumenTransaksi.judul,
                namaDokumen: dokumenTransaksi.namaDokumen,
                kegiatanJenisId: dokumenTransaksi.kegiatanJenisId,
                lampiranUrls: dokumenTransaksi.lampiranUrls,
              })

            const dibatalkan = updatedRows[0]
            if (!dibatalkan) throw new DokumenTransitionConflictError()

            await tx.insert(logAktivitas).values({
              dokumenId: params.id,
              userId: session.user.id,
              aksi: FSM_ACTIONS.BATALKAN,
              catatan: parsed.data.alasan,
              stepUrutan: result.stepUrutan,
            })

            await hapusLampiranDokumenBatal(tx, { dokumen: dibatalkan, actorUserId: session.user.id, now })
          })
        } catch (err) {
          if (err instanceof DokumenTransitionConflictError) return dokumenTransitionConflictResponse()
          if (err instanceof HapusLampiranBatalError) {
            console.error('[API/dokumen/:id/batalkan] sebagian file lampiran gagal dihapus')
            return Response.json({
              error: 'File lampiran gagal dihapus, jadi dokumen belum dibatalkan. Coba lagi.',
            }, { status: 500 })
          }
          console.error('[API/dokumen/:id/batalkan] error:', err)
          return Response.json({ error: 'Gagal membatalkan dokumen' }, { status: 500 })
        }

        triggerDriveRunner()
        return Response.json({ success: true })
      },
    },
  },
})
