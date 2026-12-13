// Server-only module. Do not import from client components.
// Pengembalian dokumen jalur KETUA_TIM oleh PPK, PPSPM, atau Kepala Sub Bagian
// Umum. Satu layanan dan satu handler; rutenya dipisah per peran supaya aksi di
// log jelas menyebut peran yang mengembalikan.
import { and, eq } from 'drizzle-orm'

import { db } from '#/db/client'
import { berkasArsipItem } from '#/db/schema/arsip'
import { dokumenTransaksi, logAktivitas } from '#/db/schema/dokumen'
import { getLocalServerSession, hasLocalRole } from '#/lib/auth/local-server-auth'
import { DOC_STATUS, DOKUMEN_JALUR, FSM_ACTIONS } from '#/lib/constants/document-status'
import { ROLES } from '#/lib/constants/roles'
import {
  DokumenTransitionConflictError,
  dokumenTransitionConflictResponse,
} from '#/lib/dokumen/transition-conflict'
import { transition } from '#/lib/fsm'
import { tandaiFileDihapusUntukSumber } from '#/lib/google-drive/penghapusan'
import { triggerDriveRunner } from '#/lib/google-drive/runner'
import { kembalikanKetuaTimSchema } from '#/lib/schemas/dokumen'
import { requireSameOrigin } from '#/lib/security/same-origin'
import type { DokumenJalur, StatusDokumen } from '#/lib/types/fsm'

export const AKSI_KEMBALIKAN_KETUA_TIM = {
  [ROLES.PPK]: 'PPK_KEMBALIKAN_KETUA_TIM',
  [ROLES.PPSPM]: 'PPSPM_KEMBALIKAN_KETUA_TIM',
  [ROLES.KEPALA_SUB_BAGIAN_UMUM]: 'KSBU_KEMBALIKAN_KETUA_TIM',
} as const

export type PeranPengembali = keyof typeof AKSI_KEMBALIKAN_KETUA_TIM

export class KembalikanKetuaTimError extends Error {
  constructor(message: string, readonly status: 400 | 404 | 409) {
    super(message)
    this.name = 'KembalikanKetuaTimError'
  }
}

export async function kembalikanDokumenKetuaTim(
  input: { dokumenId: string; actorUserId: string; peran: PeranPengembali; catatan: string },
  database: Pick<typeof db, 'transaction'> = db,
): Promise<{ tautanDriveTerdampak: number }> {
  return database.transaction(async (tx) => {
    // Kunci yang sama dipakai rute klasifikasi, jadi dari dua aksi yang
    // bersamaan hanya satu yang melihat dokumen masih COMPLETED dan belum diberkaskan.
    const [dok] = await tx
      .select({
        status: dokumenTransaksi.status,
        revisionTarget: dokumenTransaksi.revisionTarget,
        jalur: dokumenTransaksi.jalur,
      })
      .from(dokumenTransaksi)
      .where(eq(dokumenTransaksi.id, input.dokumenId))
      .for('update')

    if (!dok) throw new KembalikanKetuaTimError('Dokumen tidak ditemukan', 404)
    if (dok.jalur !== DOKUMEN_JALUR.KETUA_TIM) {
      throw new KembalikanKetuaTimError('Hanya dokumen yang ditambahkan PJ Kegiatan yang bisa dikembalikan di sini', 400)
    }
    if (dok.status !== DOC_STATUS.COMPLETED) throw new DokumenTransitionConflictError()

    const [itemBerkas] = await tx
      .select({ id: berkasArsipItem.id })
      .from(berkasArsipItem)
      .where(eq(berkasArsipItem.dokumenId, input.dokumenId))
      .limit(1)
    if (itemBerkas) {
      throw new KembalikanKetuaTimError('Dokumen sudah diklasifikasikan, jadi tidak bisa dikembalikan', 409)
    }

    const hasil = transition(
      dok.status as StatusDokumen,
      FSM_ACTIONS.KEMBALIKAN_KETUA_TIM,
      input.peran,
      dok.revisionTarget,
      dok.jalur as DokumenJalur,
    )
    if (!hasil.success) throw new KembalikanKetuaTimError('Dokumen tidak bisa dikembalikan', 400)

    const now = new Date()
    const diubah = await tx
      .update(dokumenTransaksi)
      .set({
        status: hasil.newStatus,
        currentStep: hasil.newCurrentStep,
        revisionTarget: hasil.newRevisionTarget,
        revisionNotes: input.catatan,
        updatedAt: now,
      })
      .where(and(
        eq(dokumenTransaksi.id, input.dokumenId),
        eq(dokumenTransaksi.status, DOC_STATUS.COMPLETED),
        eq(dokumenTransaksi.jalur, DOKUMEN_JALUR.KETUA_TIM),
      ))
      .returning({ id: dokumenTransaksi.id })
    if (diubah.length === 0) throw new DokumenTransitionConflictError()

    await tx.insert(logAktivitas).values({
      dokumenId: input.dokumenId,
      userId: input.actorUserId,
      aksi: AKSI_KEMBALIKAN_KETUA_TIM[input.peran],
      catatan: input.catatan,
      stepUrutan: hasil.stepUrutan,
    })

    // Isi dokumen akan berubah, jadi salinannya di Google Drive ikut ditarik.
    const { tautanTerdampak } = await tandaiFileDihapusUntukSumber(tx, {
      dokumenIds: [input.dokumenId],
      keterangan: 'DIKEMBALIKAN',
      now,
    })
    return { tautanDriveTerdampak: tautanTerdampak }
  })
}

function isUuid(value: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value)
}

/** Handler `POST .../dokumen/$id/kembalikan-ketua-tim` untuk satu peran. */
export function buatHandlerKembalikanKetuaTim(peran: PeranPengembali) {
  return async ({ request, params }: { request: Request; params: Record<string, string> }): Promise<Response> => {
    const sameOriginError = requireSameOrigin(request)
    if (sameOriginError) return sameOriginError

    const session = await getLocalServerSession(request)
    if (!session) return Response.json({ error: 'Unauthorized' }, { status: 401 })
    if (!hasLocalRole(session, peran)) return Response.json({ error: 'Akses ditolak' }, { status: 403 })

    let body: unknown
    try {
      body = await request.json()
    } catch {
      return Response.json({ error: 'Invalid JSON body' }, { status: 400 })
    }

    const parsed = kembalikanKetuaTimSchema.safeParse(body)
    if (!parsed.success) {
      return Response.json({
        error: parsed.error.issues[0]?.message ?? 'Validasi gagal',
        details: parsed.error.flatten(),
      }, { status: 400 })
    }

    if (!isUuid(params.id)) return Response.json({ error: 'Dokumen tidak ditemukan' }, { status: 404 })

    try {
      const { tautanDriveTerdampak } = await kembalikanDokumenKetuaTim({
        dokumenId: params.id,
        actorUserId: session.user.id,
        peran,
        catatan: parsed.data.catatan,
      })
      if (tautanDriveTerdampak > 0) triggerDriveRunner()
    } catch (err) {
      if (err instanceof DokumenTransitionConflictError) return dokumenTransitionConflictResponse()
      if (err instanceof KembalikanKetuaTimError) {
        return Response.json({ error: err.message }, { status: err.status })
      }
      console.error('[API/kembalikan-ketua-tim] error:', err)
      return Response.json({ error: 'Gagal mengembalikan dokumen' }, { status: 500 })
    }

    return Response.json({ success: true, message: 'Dokumen dikembalikan ke PJ Kegiatan' })
  }
}
