// Server-only module. Do not import from client components.
// Perbaikan dan kirim ulang dokumen jalur KETUA_TIM yang dikembalikan. Isian dan
// perubahan status disimpan dalam satu transaksi, dan dokumen langsung COMPLETED.
// Penugasan PJ Kegiatan tidak diperiksa ulang (kebijakan D-12).
import { and, eq } from 'drizzle-orm'

import { db } from '#/db/client'
import { dokumenTransaksi, logAktivitas } from '#/db/schema/dokumen'
import { masterKomponen } from '#/db/schema/master'
import { DOC_STATUS, DOKUMEN_JALUR, FSM_ACTIONS, REVISION_TARGETS } from '#/lib/constants/document-status'
import { ROLES } from '#/lib/constants/roles'
import { parseLampiranUrls } from '#/lib/dokumen/parse'
import { lampiranError, LAMPIRAN_TIDAK_VALID, PenambahanDokumenError } from '#/lib/dokumen/penambahan-ketua-tim'
import {
  DokumenTransitionConflictError,
  dokumenTransitionConflictResponse,
} from '#/lib/dokumen/transition-conflict'
import type { LampiranUrl } from '#/lib/dokumen/types'
import { transition } from '#/lib/fsm'
import { triggerDriveRunner } from '#/lib/google-drive/runner'
import { tandaiDokumenBerubah } from '#/lib/google-drive/tandai-perubahan'
import { perbaikanDokumenKetuaTimSchema, type PerbaikanDokumenKetuaTimInput } from '#/lib/schemas/penambahan-dokumen'
import { cleanupUnreferencedReplacedLocalAttachments } from '#/lib/storage/local-attachment-reference-cleanup'
import {
  executeLocalAttachmentMovements,
  prepareLocalAttachmentReplacement,
  rollbackLocalAttachmentMovements,
  type LocalAttachmentMovedFile,
} from '#/lib/storage/local-attachment-replacement'

const GAGAL_MENGIRIM = 'Gagal mengirim ulang dokumen, silakan coba lagi'

export async function kirimUlangDokumenKetuaTim({
  dokumenId,
  userId,
  input,
}: {
  dokumenId: string
  userId: string
  input: PerbaikanDokumenKetuaTimInput
}): Promise<void> {
  let dipindahkan: LocalAttachmentMovedFile[] = []
  let lampiranLama: LampiranUrl[] = []
  let lampiranBaru: LampiranUrl[] = []

  try {
    await db.transaction(async (tx) => {
      const [dok] = await tx
        .select({
          createdBy: dokumenTransaksi.createdBy,
          jalur: dokumenTransaksi.jalur,
          status: dokumenTransaksi.status,
          revisionTarget: dokumenTransaksi.revisionTarget,
          kegiatanId: dokumenTransaksi.kegiatanJenisId,
          komponenId: dokumenTransaksi.komponenId,
          lampiranUrls: dokumenTransaksi.lampiranUrls,
        })
        .from(dokumenTransaksi)
        .where(eq(dokumenTransaksi.id, dokumenId))
        .for('update')

      if (!dok || dok.createdBy !== userId || dok.jalur !== DOKUMEN_JALUR.KETUA_TIM) {
        throw new PenambahanDokumenError('Anda tidak memiliki akses', 403)
      }
      if (dok.status !== DOC_STATUS.NEED_REVISION || dok.revisionTarget !== REVISION_TARGETS.USER) {
        throw new DokumenTransitionConflictError()
      }

      const [komponen] = await tx
        .select({ kegiatanId: masterKomponen.kegiatanId, aktif: masterKomponen.isActive })
        .from(masterKomponen)
        .where(eq(masterKomponen.id, input.komponenId))
        .limit(1)
      if (komponen?.kegiatanId !== dok.kegiatanId) {
        throw new PenambahanDokumenError('Komponen tidak sesuai dengan kegiatan', 400)
      }
      // Komponen yang sudah dipakai dokumen ini tetap sah walau kemudian dinonaktifkan.
      if (!komponen.aktif && input.komponenId !== dok.komponenId) {
        throw new PenambahanDokumenError('Komponen tidak ditemukan atau tidak aktif', 400)
      }

      const hasil = transition(
        dok.status,
        FSM_ACTIONS.RESUBMIT_KETUA_TIM,
        ROLES.PEGAWAI,
        dok.revisionTarget,
        DOKUMEN_JALUR.KETUA_TIM,
      )
      if (!hasil.success) throw new PenambahanDokumenError(GAGAL_MENGIRIM, 500)

      lampiranLama = parseLampiranUrls(dok.lampiranUrls)
      const rencanaFile = await prepareLocalAttachmentReplacement({
        ownerUserId: userId,
        dokumenId,
        nextAttachments: input.lampiranUrls,
        existingAttachments: lampiranLama,
      })
      if (!rencanaFile.ok) throw lampiranError(rencanaFile.issues, input)
      // Selain file yang baru diunggah, hanya file milik dokumen ini sendiri yang sah.
      const urlSah = new Set([
        ...lampiranLama.map((item) => item.url),
        ...rencanaFile.operations.map((item) => item.targetLogicalPath),
      ])
      if (rencanaFile.plannedAttachments.some((item) => !urlSah.has(item.url))) {
        throw new PenambahanDokumenError(LAMPIRAN_TIDAK_VALID, 400)
      }
      lampiranBaru = rencanaFile.plannedAttachments

      const now = new Date()
      const diubah = await tx
        .update(dokumenTransaksi)
        .set({
          judul: input.namaDokumen,
          namaDokumen: input.namaDokumen,
          keteranganDetail: input.keterangan,
          komponenId: input.komponenId,
          tahun: Number(input.tanggal.slice(0, 4)),
          tanggal: input.tanggal,
          nominalRealisasi: String(input.nominalRealisasi),
          lampiranUrls: lampiranBaru,
          status: hasil.newStatus,
          currentStep: hasil.newCurrentStep,
          revisionTarget: hasil.newRevisionTarget,
          revisionNotes: null,
          updatedAt: now,
        })
        .where(and(
          eq(dokumenTransaksi.id, dokumenId),
          eq(dokumenTransaksi.status, DOC_STATUS.NEED_REVISION),
          eq(dokumenTransaksi.revisionTarget, REVISION_TARGETS.USER),
          eq(dokumenTransaksi.jalur, DOKUMEN_JALUR.KETUA_TIM),
        ))
        .returning({ id: dokumenTransaksi.id })
      if (diubah.length === 0) throw new DokumenTransitionConflictError()

      await tx.insert(logAktivitas).values({
        dokumenId,
        userId,
        aksi: FSM_ACTIONS.RESUBMIT_KETUA_TIM,
        stepUrutan: hasil.stepUrutan,
      })
      await tandaiDokumenBerubah(tx, { dokumenIds: [dokumenId], now })

      // Sama dengan penambahan: file dipindah sebelum commit supaya kegagalan membatalkan semuanya.
      const pindah = await executeLocalAttachmentMovements({
        ownerUserId: userId,
        dokumenId,
        operations: rencanaFile.operations,
      })
      if (!pindah.ok) {
        if (!pindah.rollbackOk) {
          console.error('[kirim-ulang-ketua-tim] pengembalian file gagal setelah pemindahan gagal')
        }
        throw new PenambahanDokumenError(GAGAL_MENGIRIM, 500)
      }
      dipindahkan = pindah.moved
    })
  } catch (error) {
    if (dipindahkan.length > 0) {
      const kembali = await rollbackLocalAttachmentMovements(dipindahkan)
      if (!kembali.ok) console.error('[kirim-ulang-ketua-tim] pengembalian file gagal setelah transaksi gagal')
    }
    throw error
  }

  await cleanupUnreferencedReplacedLocalAttachments({
    context: 'ketua-tim-kirim-ulang',
    dokumenId,
    oldAttachments: lampiranLama,
    newAttachments: lampiranBaru,
  })
}

/** Cabang jalur KETUA_TIM dari `POST /api/dokumen/$id/submit`; sesi dan pembuat sudah diperiksa pemanggil. */
export async function tanganiKirimUlangKetuaTim(
  request: Request,
  { dokumenId, userId }: { dokumenId: string; userId: string },
): Promise<Response> {
  let body: unknown
  try {
    body = await request.json()
  } catch {
    return Response.json({ error: 'Invalid JSON body' }, { status: 400 })
  }

  const parsed = perbaikanDokumenKetuaTimSchema.safeParse(body)
  if (!parsed.success) {
    return Response.json({
      error: parsed.error.issues[0]?.message ?? 'Validasi gagal',
      details: parsed.error.flatten(),
    }, { status: 400 })
  }

  try {
    await kirimUlangDokumenKetuaTim({ dokumenId, userId, input: parsed.data })
  } catch (err) {
    if (err instanceof DokumenTransitionConflictError) return dokumenTransitionConflictResponse()
    if (err instanceof PenambahanDokumenError) {
      return Response.json({ error: err.message }, { status: err.status })
    }
    console.error('[API/dokumen/:id/submit] kirim ulang PJ Kegiatan error:', err)
    return Response.json({ error: GAGAL_MENGIRIM }, { status: 500 })
  }

  triggerDriveRunner()
  return Response.json({ success: true })
}
