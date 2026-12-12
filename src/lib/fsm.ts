// src/lib/fsm.ts
// Single source of truth for document status transitions.
// Invariant #8: all document status transitions must go through this file.

import type {
  DokumenJalur,
  FSMAction,
  StatusDokumen,
  TransitionResult,
} from './types/fsm'
import type { RoleName } from './types/auth'
import {
  CURRENT_STEPS,
  DOC_STATUS,
  DOKUMEN_JALUR,
  FSM_ACTIONS,
  REVISION_TARGETS,
} from './constants/document-status'
import { ROLES } from './constants/roles'

const TRANSITIONS: Record<string, Omit<TransitionResult, 'success' | 'error'>> = {
  [`${DOC_STATUS.DRAFT}:${FSM_ACTIONS.SUBMIT}`]: {
    newStatus: DOC_STATUS.IN_PPK_VALIDATION,
    newCurrentStep: CURRENT_STEPS.PPK,
    newRevisionTarget: null,
    stepUrutan: 1,
  },
  [`${DOC_STATUS.IN_PPK_VALIDATION}:${FSM_ACTIONS.APPROVE}`]: {
    newStatus: DOC_STATUS.IN_PPSPM_APPROVAL,
    newCurrentStep: CURRENT_STEPS.PPSPM,
    newRevisionTarget: null,
    stepUrutan: 2,
  },
  [`${DOC_STATUS.IN_PPK_VALIDATION}:${FSM_ACTIONS.REJECT}`]: {
    newStatus: DOC_STATUS.NEED_REVISION,
    newCurrentStep: CURRENT_STEPS.PPK,
    newRevisionTarget: REVISION_TARGETS.USER,
    stepUrutan: 1,
  },
  [`${DOC_STATUS.IN_PPSPM_APPROVAL}:${FSM_ACTIONS.APPROVE}`]: {
    newStatus: DOC_STATUS.COMPLETED,
    newCurrentStep: null,
    newRevisionTarget: null,
    stepUrutan: 2,
  },
  [`${DOC_STATUS.IN_PPSPM_APPROVAL}:${FSM_ACTIONS.REJECT}`]: {
    newStatus: DOC_STATUS.NEED_REVISION,
    newCurrentStep: CURRENT_STEPS.PPSPM,
    newRevisionTarget: REVISION_TARGETS.PPK,
    stepUrutan: 1,
  },
  [`${DOC_STATUS.NEED_REVISION}:${FSM_ACTIONS.RESUBMIT}`]: {
    newStatus: DOC_STATUS.IN_PPK_VALIDATION,
    newCurrentStep: CURRENT_STEPS.PPK,
    newRevisionTarget: null,
    stepUrutan: 1,
  },
  [`${DOC_STATUS.NEED_REVISION}:${FSM_ACTIONS.RESUBMIT_PPK}`]: {
    newStatus: DOC_STATUS.IN_PPSPM_APPROVAL,
    newCurrentStep: CURRENT_STEPS.PPSPM,
    newRevisionTarget: null,
    stepUrutan: 2,
  },
  [`${DOC_STATUS.NEED_REVISION}:${FSM_ACTIONS.KEMBALIKAN}`]: {
    newStatus: DOC_STATUS.NEED_REVISION,
    newCurrentStep: CURRENT_STEPS.PPK,
    newRevisionTarget: REVISION_TARGETS.USER,
    stepUrutan: 1,
  },
  // Jalur KETUA_TIM: tanpa PPK/PPSPM, jadi tanpa current_step dan nomor langkah.
  [`${DOC_STATUS.DRAFT}:${FSM_ACTIONS.TAMBAH_KETUA_TIM}`]: {
    newStatus: DOC_STATUS.COMPLETED,
    newCurrentStep: null,
    newRevisionTarget: null,
    stepUrutan: null,
  },
  [`${DOC_STATUS.COMPLETED}:${FSM_ACTIONS.KEMBALIKAN_KETUA_TIM}`]: {
    newStatus: DOC_STATUS.NEED_REVISION,
    newCurrentStep: null,
    newRevisionTarget: REVISION_TARGETS.USER,
    stepUrutan: null,
  },
  [`${DOC_STATUS.NEED_REVISION}:${FSM_ACTIONS.RESUBMIT_KETUA_TIM}`]: {
    newStatus: DOC_STATUS.COMPLETED,
    newCurrentStep: null,
    newRevisionTarget: null,
    stepUrutan: null,
  },
  [`${DOC_STATUS.NEED_REVISION}:${FSM_ACTIONS.BATALKAN}`]: {
    newStatus: DOC_STATUS.DIBATALKAN,
    newCurrentStep: null,
    newRevisionTarget: null,
    stepUrutan: null,
  },
}

// Aksi yang terikat pada satu jalur; aksi lain berlaku untuk keduanya. Tanpa ini
// dokumen hasil persetujuan PPSPM bisa dikembalikan lewat KEMBALIKAN_KETUA_TIM.
const ACTION_JALUR: Partial<Record<FSMAction, DokumenJalur>> = {
  [FSM_ACTIONS.SUBMIT]: DOKUMEN_JALUR.PENGAJUAN,
  [FSM_ACTIONS.RESUBMIT]: DOKUMEN_JALUR.PENGAJUAN,
  [FSM_ACTIONS.TAMBAH_KETUA_TIM]: DOKUMEN_JALUR.KETUA_TIM,
  [FSM_ACTIONS.KEMBALIKAN_KETUA_TIM]: DOKUMEN_JALUR.KETUA_TIM,
  [FSM_ACTIONS.RESUBMIT_KETUA_TIM]: DOKUMEN_JALUR.KETUA_TIM,
}

function makeError(currentStatus: StatusDokumen, error: string): TransitionResult {
  return {
    success: false,
    newStatus: currentStatus,
    newCurrentStep: null,
    newRevisionTarget: null,
    stepUrutan: null,
    error,
  }
}

export function transition(
  currentStatus: StatusDokumen,
  action: FSMAction,
  actorRole: RoleName,
  revisionTarget?: string | null,
  jalur: DokumenJalur = DOKUMEN_JALUR.PENGAJUAN,
): TransitionResult {
  const actorValid = isActorValidForAction(currentStatus, action, actorRole)
  if (!actorValid) {
    return makeError(
      currentStatus,
      `Actor '${actorRole}' tidak bisa melakukan aksi '${action}' pada status '${currentStatus}'`,
    )
  }

  const jalurWajib = ACTION_JALUR[action]
  if (jalurWajib && jalurWajib !== jalur) {
    return makeError(currentStatus, `Aksi '${action}' tidak berlaku untuk dokumen jalur '${jalur}'`)
  }

  if (action === FSM_ACTIONS.REJECT) {
    if (!revisionTarget || (revisionTarget !== REVISION_TARGETS.USER && revisionTarget !== REVISION_TARGETS.PPK)) {
      return makeError(
        currentStatus,
        "REJECT requires revisionTarget: 'USER' or 'PPK'",
      )
    }
  }

  if (action === FSM_ACTIONS.RESUBMIT && revisionTarget !== REVISION_TARGETS.USER) {
    return makeError(
      currentStatus,
      "RESUBMIT only valid when revisionTarget is 'USER'",
    )
  }
  if (action === FSM_ACTIONS.RESUBMIT_PPK && revisionTarget !== REVISION_TARGETS.PPK) {
    return makeError(
      currentStatus,
      "RESUBMIT_PPK only valid when revisionTarget is 'PPK'",
    )
  }

  if (
    (action === FSM_ACTIONS.RESUBMIT_KETUA_TIM || action === FSM_ACTIONS.BATALKAN)
    && revisionTarget !== REVISION_TARGETS.USER
  ) {
    return makeError(currentStatus, `${action} only valid when revisionTarget is 'USER'`)
  }

  const key = `${currentStatus}:${action}`
  const result = TRANSITIONS[key]
  if (!result) {
    return makeError(
      currentStatus,
      `Transisi '${action}' dari '${currentStatus}' tidak valid`,
    )
  }

  return { success: true, ...result }
}

function isActorValidForAction(
  status: StatusDokumen,
  action: FSMAction,
  role: RoleName,
): boolean {
  switch (action) {
    case FSM_ACTIONS.SUBMIT:
      return role === ROLES.PEGAWAI
    case FSM_ACTIONS.APPROVE:
      return (
        (status === DOC_STATUS.IN_PPK_VALIDATION && role === ROLES.PPK) ||
        (status === DOC_STATUS.IN_PPSPM_APPROVAL && role === ROLES.PPSPM)
      )
    case FSM_ACTIONS.REJECT:
      return (
        (status === DOC_STATUS.IN_PPK_VALIDATION && role === ROLES.PPK) ||
        (status === DOC_STATUS.IN_PPSPM_APPROVAL && role === ROLES.PPSPM)
      )
    case FSM_ACTIONS.RESUBMIT:
      return role === ROLES.PEGAWAI
    case FSM_ACTIONS.RESUBMIT_PPK:
      return role === ROLES.PPK
    case FSM_ACTIONS.KEMBALIKAN:
      return role === ROLES.PPK && status === DOC_STATUS.NEED_REVISION
    case FSM_ACTIONS.KEMBALIKAN_KETUA_TIM:
      return role === ROLES.PPK || role === ROLES.PPSPM || role === ROLES.KEPALA_SUB_BAGIAN_UMUM
    case FSM_ACTIONS.TAMBAH_KETUA_TIM:
    case FSM_ACTIONS.RESUBMIT_KETUA_TIM:
    case FSM_ACTIONS.BATALKAN:
      return role === ROLES.PEGAWAI
    default:
      return false
  }
}

