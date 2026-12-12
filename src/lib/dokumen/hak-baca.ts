import { DOC_STATUS, DOKUMEN_JALUR, REVISION_TARGETS } from '#/lib/constants/document-status'

// Aturan baca dokumen orang lain menurut statusnya, dipakai bersama oleh rute
// detail, rute log, dan akses lampiran supaya ketiganya tidak berbeda. Pemanggil
// tetap memeriksa perannya. DIBATALKAN hanya untuk pembuatnya, jadi tidak ada di sini.

type DokumenStatusFields = {
  status: string
  revisionTarget?: string | null
  jalur?: string | null
}

export function bisaDibacaPpk({ status }: DokumenStatusFields): boolean {
  return status === DOC_STATUS.IN_PPK_VALIDATION
    || status === DOC_STATUS.IN_PPSPM_APPROVAL
    || status === DOC_STATUS.NEED_REVISION
    || status === DOC_STATUS.COMPLETED
}

/**
 * Dokumen jalur KETUA_TIM yang dikembalikan selalu bertarget USER, tetapi PPSPM
 * ikut berwenang mengembalikannya, jadi tetap boleh melihatnya selama direvisi.
 */
export function bisaDibacaPpspm({ status, revisionTarget, jalur }: DokumenStatusFields): boolean {
  return status === DOC_STATUS.IN_PPSPM_APPROVAL
    || status === DOC_STATUS.COMPLETED
    || (status === DOC_STATUS.NEED_REVISION
      && (revisionTarget === REVISION_TARGETS.PPK || jalur === DOKUMEN_JALUR.KETUA_TIM))
}

/** DRAFT belum diajukan dan DIBATALKAN sudah ditarik: keduanya ranah pribadi pembuat. */
export function bisaDibacaKetuaTimKegiatan({ status }: DokumenStatusFields): boolean {
  return status !== DOC_STATUS.DRAFT && status !== DOC_STATUS.DIBATALKAN
}
