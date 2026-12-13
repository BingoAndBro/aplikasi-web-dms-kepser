// Server-only module. Do not import from client components.
// Penambahan dokumen material oleh PJ Kegiatan (jalur KETUA_TIM): tanpa
// persetujuan, langsung COMPLETED lewat transition().
import { randomUUID } from 'node:crypto'
import { and, eq } from 'drizzle-orm'

import { db } from '#/db/client'
import { dokumenTransaksi, logAktivitas } from '#/db/schema/dokumen'
import { ketuaTimAssignments, masterFungsi, masterKegiatan, masterKomponen } from '#/db/schema/master'
import { DOC_STATUS, DOKUMEN_JALUR, FSM_ACTIONS } from '#/lib/constants/document-status'
import { ROLES } from '#/lib/constants/roles'
import { transition } from '#/lib/fsm'
import { tandaiDokumenBerubah } from '#/lib/google-drive/tandai-perubahan'
import type { PenambahanDokumenInput } from '#/lib/schemas/penambahan-dokumen'
import {
  executeLocalAttachmentMovements,
  prepareLocalAttachmentReplacement,
  rollbackLocalAttachmentMovements,
  type LocalAttachmentMovedFile,
  type LocalAttachmentReplacementIssue,
} from '#/lib/storage/local-attachment-replacement'

export class PenambahanDokumenError extends Error {
  constructor(message: string, readonly status: 400 | 403 | 500) {
    super(message)
    this.name = 'PenambahanDokumenError'
  }
}

export type PenambahanDokumenResult = {
  id: string
  judul: string
  status: string
}

const BUKAN_KETUA_TIM = 'Anda bukan PJ Kegiatan ini'
const GAGAL_MENYIMPAN = 'Gagal menambahkan dokumen, silakan coba lagi'
export const LAMPIRAN_TIDAK_VALID = 'Lampiran tidak valid. Unggah ulang filenya, lalu simpan kembali.'

export async function tambahDokumenKetuaTim(
  userId: string,
  input: PenambahanDokumenInput,
): Promise<PenambahanDokumenResult> {
  await periksaRantaiMaster(input)

  const penugasanKegiatan = and(
    eq(ketuaTimAssignments.userId, userId),
    eq(ketuaTimAssignments.kegiatanId, input.kegiatanId),
  )
  const [penugasan] = await db
    .select({ id: ketuaTimAssignments.id })
    .from(ketuaTimAssignments)
    .where(penugasanKegiatan)
    .limit(1)
  if (!penugasan) throw new PenambahanDokumenError(BUKAN_KETUA_TIM, 403)

  const hasil = transition(
    DOC_STATUS.DRAFT,
    FSM_ACTIONS.TAMBAH_KETUA_TIM,
    ROLES.PEGAWAI,
    null,
    DOKUMEN_JALUR.KETUA_TIM,
  )
  if (!hasil.success) throw new PenambahanDokumenError(GAGAL_MENYIMPAN, 500)

  const dokumenId = randomUUID()
  const rencanaFile = await prepareLocalAttachmentReplacement({
    ownerUserId: userId,
    dokumenId,
    nextAttachments: input.lampiranUrls,
    existingAttachments: [],
  })
  if (!rencanaFile.ok) throw lampiranError(rencanaFile.issues, input)
  // Dokumen baru hanya boleh memakai file yang masih tertunda: file formal sudah
  // dimiliki dokumen lain, dan menghapus salah satunya akan merusak yang lain.
  if (rencanaFile.operations.length !== input.lampiranUrls.length) {
    throw new PenambahanDokumenError(LAMPIRAN_TIDAK_VALID, 400)
  }

  let dipindahkan: LocalAttachmentMovedFile[] = []
  try {
    await db.transaction(async (tx) => {
      // Kunci baris penugasan agar tidak bisa dicabut di tengah penyimpanan.
      const [masihKetuaTim] = await tx
        .select({ id: ketuaTimAssignments.id })
        .from(ketuaTimAssignments)
        .where(penugasanKegiatan)
        .limit(1)
        .for('share')
      if (!masihKetuaTim) throw new PenambahanDokumenError(BUKAN_KETUA_TIM, 403)

      await tx.insert(dokumenTransaksi).values({
        id: dokumenId,
        judul: input.namaDokumen,
        namaDokumen: input.namaDokumen,
        keteranganDetail: input.keterangan,
        fungsiId: input.fungsiId,
        kegiatanJenisId: input.kegiatanId,
        komponenId: input.komponenId,
        isKetuaTim: true,
        isNonMaterial: false,
        jalur: DOKUMEN_JALUR.KETUA_TIM,
        status: hasil.newStatus,
        currentStep: hasil.newCurrentStep,
        revisionTarget: hasil.newRevisionTarget,
        lampiranUrls: rencanaFile.plannedAttachments,
        tahun: Number(input.tanggal.slice(0, 4)),
        tanggal: input.tanggal,
        nominalRealisasi: String(input.nominalRealisasi),
        createdBy: userId,
      })

      await tx.insert(logAktivitas).values({
        dokumenId,
        userId,
        aksi: FSM_ACTIONS.TAMBAH_KETUA_TIM,
        stepUrutan: hasil.stepUrutan,
      })
      await tandaiDokumenBerubah(tx, { dokumenIds: [dokumenId], now: new Date() })

      // File dipindah setelah baris ditulis dan sebelum commit: pindah gagal ->
      // transaksi batal. Fungsi ini sendiri mengembalikan file yang sempat pindah.
      const pindah = await executeLocalAttachmentMovements({
        ownerUserId: userId,
        dokumenId,
        operations: rencanaFile.operations,
      })
      if (!pindah.ok) {
        if (!pindah.rollbackOk) {
          console.error('[penambahan-ketua-tim] pengembalian file gagal setelah pemindahan gagal')
        }
        throw new PenambahanDokumenError(GAGAL_MENYIMPAN, 500)
      }
      dipindahkan = pindah.moved
    })
  } catch (error) {
    // Commit gagal setelah file pindah: baris hilang, jadi file kembali ke area tertunda.
    if (dipindahkan.length > 0) {
      const kembali = await rollbackLocalAttachmentMovements(dipindahkan)
      if (!kembali.ok) console.error('[penambahan-ketua-tim] pengembalian file gagal setelah transaksi gagal')
    }
    throw error
  }

  return { id: dokumenId, judul: input.namaDokumen, status: hasil.newStatus }
}

async function periksaRantaiMaster(input: PenambahanDokumenInput): Promise<void> {
  const [kegiatan] = await db
    .select({
      fungsiId: masterKegiatan.fungsiId,
      kegiatanAktif: masterKegiatan.isActive,
      fungsiAktif: masterFungsi.isActive,
    })
    .from(masterKegiatan)
    .innerJoin(masterFungsi, eq(masterFungsi.id, masterKegiatan.fungsiId))
    .where(eq(masterKegiatan.id, input.kegiatanId))
    .limit(1)

  if (!kegiatan?.kegiatanAktif || !kegiatan.fungsiAktif) {
    throw new PenambahanDokumenError('Kegiatan tidak ditemukan atau tidak aktif', 400)
  }
  if (kegiatan.fungsiId !== input.fungsiId) {
    throw new PenambahanDokumenError('Kegiatan tidak sesuai dengan fungsi', 400)
  }

  const [komponen] = await db
    .select({ kegiatanId: masterKomponen.kegiatanId, aktif: masterKomponen.isActive })
    .from(masterKomponen)
    .where(eq(masterKomponen.id, input.komponenId))
    .limit(1)

  if (!komponen?.aktif) {
    throw new PenambahanDokumenError('Komponen tidak ditemukan atau tidak aktif', 400)
  }
  if (komponen.kegiatanId !== input.kegiatanId) {
    throw new PenambahanDokumenError('Komponen tidak sesuai dengan kegiatan', 400)
  }
}

export function lampiranError(
  issues: LocalAttachmentReplacementIssue[],
  input: Pick<PenambahanDokumenInput, 'lampiranUrls'>,
): PenambahanDokumenError {
  if (issues.some((issue) => issue.code === 'owner-mismatch')) {
    return new PenambahanDokumenError('Anda tidak memiliki akses ke lampiran ini', 403)
  }

  const hilang = issues.filter((issue) => issue.code === 'missing-source')
  if (hilang.length > 0) {
    const nama = hilang.map((issue) => `"${input.lampiranUrls[issue.index]?.nama ?? 'lampiran'}"`).join(', ')
    return new PenambahanDokumenError(
      `Lampiran ${nama} tidak ditemukan di penyimpanan sementara. Unggah ulang filenya, lalu simpan kembali.`,
      400,
    )
  }

  if (issues.some((issue) => issue.code === 'target-exists')) {
    return new PenambahanDokumenError(GAGAL_MENYIMPAN, 500)
  }
  return new PenambahanDokumenError(LAMPIRAN_TIDAK_VALID, 400)
}
