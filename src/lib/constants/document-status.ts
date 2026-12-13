export const DOC_STATUS_VALUES = [
  'DRAFT',
  'IN_PPK_VALIDATION',
  'IN_PPSPM_APPROVAL',
  'NEED_REVISION',
  'COMPLETED',
  'TERSIMPAN',
  'DIBATALKAN',
] as const

export type StatusDokumen = typeof DOC_STATUS_VALUES[number]

export const DOC_STATUS: { [K in StatusDokumen]: K } = {
  DRAFT: 'DRAFT',
  IN_PPK_VALIDATION: 'IN_PPK_VALIDATION',
  IN_PPSPM_APPROVAL: 'IN_PPSPM_APPROVAL',
  NEED_REVISION: 'NEED_REVISION',
  COMPLETED: 'COMPLETED',
  TERSIMPAN: 'TERSIMPAN',
  DIBATALKAN: 'DIBATALKAN',
}

// Asal dokumen: alur pengajuan (PPK -> PPSPM) atau ditambahkan PJ Kegiatan tanpa
// alur persetujuan. Bukan `sumber` (WORKFLOW/MANUAL) milik laporan dan berkas.
export const DOKUMEN_JALUR_VALUES = ['PENGAJUAN', 'KETUA_TIM'] as const

export type DokumenJalur = typeof DOKUMEN_JALUR_VALUES[number]

export const DOKUMEN_JALUR: { [K in DokumenJalur]: K } = {
  PENGAJUAN: 'PENGAJUAN',
  KETUA_TIM: 'KETUA_TIM',
}

export const CURRENT_STEPS = {
  PPK: 'PPK',
  PPSPM: 'PPSPM',
} as const

export type CurrentStep = typeof CURRENT_STEPS[keyof typeof CURRENT_STEPS] | null

export const REVISION_TARGETS = {
  USER: 'USER',
  PPK: 'PPK',
} as const

export type RevisionTarget = typeof REVISION_TARGETS[keyof typeof REVISION_TARGETS] | null

export const FSM_ACTIONS = {
  SUBMIT: 'SUBMIT',
  APPROVE: 'APPROVE',
  REJECT: 'REJECT',
  RESUBMIT: 'RESUBMIT',
  RESUBMIT_PPK: 'RESUBMIT_PPK',
  KEMBALIKAN: 'KEMBALIKAN',
  TAMBAH_KETUA_TIM: 'TAMBAH_KETUA_TIM',
  KEMBALIKAN_KETUA_TIM: 'KEMBALIKAN_KETUA_TIM',
  RESUBMIT_KETUA_TIM: 'RESUBMIT_KETUA_TIM',
  BATALKAN: 'BATALKAN',
} as const

export type FSMAction = typeof FSM_ACTIONS[keyof typeof FSM_ACTIONS]

