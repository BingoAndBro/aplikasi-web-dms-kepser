import { createFileRoute } from '@tanstack/react-router'
import { and, asc, eq } from 'drizzle-orm'
import { db } from '#/db/client'
import { users } from '#/db/schema/auth'
import { dokumenTransaksi, logAktivitas } from '#/db/schema/dokumen'
import { ketuaTimAssignments } from '#/db/schema/master'
import { getLocalServerSession, hasLocalRole } from '#/lib/auth/local-server-auth'
import { bisaDibacaKetuaTimKegiatan, bisaDibacaPpk, bisaDibacaPpspm } from '#/lib/dokumen/hak-baca'

function isUuid(value: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value)
}

async function canSessionReadDokumenLog(
  session: Awaited<ReturnType<typeof getLocalServerSession>>,
  dokumen: { created_by: string; status: string; revision_target: string | null; jalur: string; kegiatan_jenis_id: string },
): Promise<boolean> {
  if (!session) return false
  if (dokumen.created_by === session.user.id) return true

  // Cabang peran MEMBERI izin, bukan menolak -- lihat catatan yang sama di
  // `canSessionReadDokumen` (dokumen.$id.ts).
  const aturan = { status: dokumen.status, revisionTarget: dokumen.revision_target, jalur: dokumen.jalur }
  if (hasLocalRole(session, 'PPK') && bisaDibacaPpk(aturan)) return true
  if (hasLocalRole(session, 'PPSPM') && bisaDibacaPpspm(aturan)) return true
  if (hasLocalRole(session, 'KEPALA_SUB_BAGIAN_UMUM') && dokumen.status === 'COMPLETED') {
    return true
  }

  // Ketua tim kegiatan ini boleh membaca log dokumen di kegiatannya,
  // konsisten dengan akses baca metadata dokumennya (DRAFT dan DIBATALKAN tidak termasuk).
  if (!bisaDibacaKetuaTimKegiatan(aturan)) return false

  const assignment = await db
    .select({ id: ketuaTimAssignments.id })
    .from(ketuaTimAssignments)
    .where(and(
      eq(ketuaTimAssignments.userId, session.user.id),
      eq(ketuaTimAssignments.kegiatanId, dokumen.kegiatan_jenis_id),
    ))
    .limit(1)

  return assignment.length > 0
}

// ---------------------------------------------------------------------------
// GET /api/dokumen/[id]/log — Get activity log for a dokumen
// ---------------------------------------------------------------------------

export const Route = createFileRoute('/api/dokumen/$id/log')({
  server: {
    handlers: {
      GET: async ({ request, params }: { request: Request; params: Record<string, string> }) => {
        const session = await getLocalServerSession(request)
        if (!session) return Response.json({ error: 'Unauthorized' }, { status: 401 })

        if (!isUuid(params.id)) {
          return Response.json({ error: 'Dokumen tidak ditemukan' }, { status: 404 })
        }

        try {
          const dokRows = await db
            .select({
              id: dokumenTransaksi.id,
              created_by: dokumenTransaksi.createdBy,
              status: dokumenTransaksi.status,
              revision_target: dokumenTransaksi.revisionTarget,
              jalur: dokumenTransaksi.jalur,
              kegiatan_jenis_id: dokumenTransaksi.kegiatanJenisId,
            })
            .from(dokumenTransaksi)
            .where(eq(dokumenTransaksi.id, params.id))
            .limit(1)

          const dok = dokRows[0]
          if (!dok) return Response.json({ error: 'Dokumen tidak ditemukan' }, { status: 404 })

          if (!(await canSessionReadDokumenLog(session, dok))) {
            return Response.json({ error: 'Anda tidak memiliki akses ke log dokumen ini' }, { status: 403 })
          }

          const logs = await db
            .select({
              id: logAktivitas.id,
              aksi: logAktivitas.aksi,
              catatan: logAktivitas.catatan,
              step_urutan: logAktivitas.stepUrutan,
              timestamp: logAktivitas.timestamp,
              user_id: logAktivitas.userId,
              user_display_name: users.displayName,
              user_nama_lengkap: users.namaLengkap,
              user_username: users.username,
            })
            .from(logAktivitas)
            .leftJoin(users, eq(logAktivitas.userId, users.id))
            .where(eq(logAktivitas.dokumenId, params.id))
            .orderBy(asc(logAktivitas.timestamp))

          const formattedLogs = logs.map((log) => ({
            id: log.id,
            aksi: log.aksi,
            catatan: log.catatan,
            stepUrutan: log.step_urutan,
            createdAt: log.timestamp,
            userId: log.user_id,
            userNama: log.user_display_name ?? log.user_nama_lengkap ?? log.user_username ?? 'Unknown',
            userUsername: log.user_username ?? '',
          }))

          return Response.json({ logs: formattedLogs })
        } catch (err) {
          console.error('[API/dokumen/:id/log] local query error:', err)
          return Response.json({ error: 'Gagal mengambil log aktivitas' }, { status: 500 })
        }
      },
    },
  },
})
