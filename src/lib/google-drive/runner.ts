// Server-only module. Do not import from client components.
//
// Runner antrean Google Drive di dalam proses server (K7, SPEC 8.3). Satu
// loop aktif per proses (single-flight): pemicu saat loop berjalan hanya
// menandai "jalankan lagi". Setiap putaran dibatasi anggaran waktu (D10);
// setelah antrean kosong runner tidur sampai jadwal job terdekat (maks 1 jam).
// Galat handler tidak pernah menghentikan loop dan tidak pernah dilempar ke
// pemicu; log hanya berisi jenis job + kategori galat.
import type { DriveGalatKategori, DriveJobJenis } from '#/db/schema/app/drive-job'
import { tandaiPerluHubungUlang } from '#/lib/google-drive/akun-repository'
import { isDriveConfigured } from '#/lib/google-drive/config'
import { DriveApiError } from '#/lib/google-drive/drive-errors'
import { buatHandlerHapusTautan } from '#/lib/google-drive/hapus-tautan'
import {
  claimNextDriveJob,
  completeDriveJob,
  failDriveJob,
  nextScheduledAt,
  type DriveJob,
} from '#/lib/google-drive/jobs'
import { buatHandlerPeriksaArsip, pastikanJadwalPemeriksaan } from '#/lib/google-drive/periksa-arsip'
import { buatHandlerSinkronDokumen, tandaiArsipGagal } from '#/lib/google-drive/sinkron-dokumen'
import { buatHandlerSinkronIzin } from '#/lib/google-drive/sinkron-izin'
import { buatHandlerSinkronFolder } from '#/lib/google-drive/sinkron-folder'
import { buatHandlerSinkronTautan } from '#/lib/google-drive/sinkron-tautan'
import { tandaiTautanGagal } from '#/lib/google-drive/tautan-drive-repository'

export const DRIVE_RUNNER_ANGGARAN_MS = 5 * 60_000
export const DRIVE_RUNNER_TIMER_MAKS_MS = 60 * 60_000
/** Putaran yang gagal total (mis. PostgreSQL belum menyala saat server dinyalakan) diulang setelah ini. */
export const DRIVE_RUNNER_JEDA_GAGAL_MS = 60_000
export const DRIVE_RUNNER_PESAN_UMUM = 'Gagal memproses salinan Google Drive'

/**
 * DITUNDA: handler sudah mengembalikan job ke antrean sendiri (lanjutkanDriveJob) --
 * runner tidak menandainya selesai dan tidak menghitungnya gagal.
 */
export type DriveJobHandler = (input: { job: DriveJob; now: () => Date }) => Promise<{ hasil: 'SELESAI' | 'DIBATALKAN' | 'DITUNDA' }>

export type DriveRunnerDeps = {
  isConfigured: () => boolean
  jobs: {
    claim(input: { now: Date }): Promise<DriveJob | null>
    complete(id: string, input: { status: 'SELESAI' | 'DIBATALKAN'; now: Date }): Promise<boolean>
    fail(id: string, input: { kategori: DriveGalatKategori; pesan: string; now: Date }): Promise<'MENUNGGU' | 'GAGAL' | null>
    nextScheduledAt(): Promise<Date | null>
  }
  /** Handler per jenis; jenis tanpa handler (mis. job peninggalan versi lama) -> DIBATALKAN. */
  handlers: Partial<Record<DriveJobJenis, DriveJobHandler>>
  /** true bila akun AKTIF tadinya tidak punya jadwal pemeriksaan dan baru dibuatkan. */
  pastikanJadwalPemeriksaan(now: Date): Promise<boolean>
  tandaiPerluHubungUlang(akunId: string, now: Date): Promise<unknown>
  /** drive_status tautan -> GAGAL (bersyarat belum dicabut). */
  tandaiTautanGagal(tautanId: string): Promise<unknown>
  /** Status arsip dokumen -> GAGAL. */
  tandaiArsipGagal(arsipDokumenId: string): Promise<unknown>
}

export type DriveRunnerRingkasan = {
  diproses: number
  selesai: number
  dibatalkan: number
  gagal: number
  /** Job yang dikembalikan ke antrean (masih akan dicoba). */
  dijeda: number
  anggaranHabis: boolean
}

export function createDefaultDriveRunnerDeps(): DriveRunnerDeps {
  return {
    isConfigured: () => isDriveConfigured(),
    jobs: {
      claim: ({ now }) => claimNextDriveJob({ now }),
      complete: (id, input) => completeDriveJob(id, input),
      fail: (id, input) => failDriveJob(id, input),
      nextScheduledAt: () => nextScheduledAt(),
    },
    handlers: {
      SINKRON_DOKUMEN: buatHandlerSinkronDokumen(),
      SINKRON_FOLDER: buatHandlerSinkronFolder(),
      SINKRON_IZIN: buatHandlerSinkronIzin(),
      SINKRON_TAUTAN: buatHandlerSinkronTautan(),
      HAPUS_TAUTAN: buatHandlerHapusTautan(),
      PERIKSA_ARSIP: buatHandlerPeriksaArsip(),
    },
    pastikanJadwalPemeriksaan: (now) => pastikanJadwalPemeriksaan({ now }),
    tandaiPerluHubungUlang: (akunId, now) => tandaiPerluHubungUlang(akunId, now),
    tandaiTautanGagal: (tautanId) => tandaiTautanGagal(tautanId),
    tandaiArsipGagal: (arsipDokumenId) => tandaiArsipGagal(arsipDokumenId),
  }
}

/**
 * Satu putaran: klaim dan proses job sampai antrean kosong atau anggaran
 * waktu habis. Galat handler dicatat lewat failDriveJob; nasib 'MENUNGGU'
 * berarti kerja itu masih akan dicoba (termasuk job yang dibatalkan karena
 * sudah ada job MENUNGGU kembar), jadi tautan tidak ditandai GAGAL.
 */
export async function runDriveRunnerOnce({
  now = () => new Date(),
  deps = createDefaultDriveRunnerDeps(),
  anggaranMs = DRIVE_RUNNER_ANGGARAN_MS,
}: {
  now?: () => Date
  deps?: DriveRunnerDeps
  anggaranMs?: number
} = {}): Promise<DriveRunnerRingkasan> {
  const ringkasan: DriveRunnerRingkasan = { diproses: 0, selesai: 0, dibatalkan: 0, gagal: 0, dijeda: 0, anggaranHabis: false }
  if (!deps.isConfigured()) return ringkasan

  const mulai = now().getTime()
  for (;;) {
    if (now().getTime() - mulai >= anggaranMs) {
      ringkasan.anggaranHabis = true
      break
    }
    const job = await deps.jobs.claim({ now: now() })
    if (!job) {
      // Termasuk jadwal berikutnya setelah pemeriksaan selesai atau gagal, dan akun yang belum pernah diperiksa.
      if (await deps.pastikanJadwalPemeriksaan(now())) continue
      break
    }
    ringkasan.diproses += 1

    try {
      const handler = deps.handlers[job.jenis]
      const { hasil } = handler ? await handler({ job, now }) : { hasil: 'DIBATALKAN' as const }
      if (hasil === 'DITUNDA') {
        ringkasan.dijeda += 1
        continue
      }
      await deps.jobs.complete(job.id, { status: hasil, now: now() })
      if (hasil === 'SELESAI') ringkasan.selesai += 1
      else ringkasan.dibatalkan += 1
    } catch (error) {
      const galat = error instanceof DriveApiError ? error : new DriveApiError('PERMANEN', DRIVE_RUNNER_PESAN_UMUM)
      console.error('[google-drive/runner] job gagal', { jenis: job.jenis, kategori: galat.kategori, kode: galat.kode })

      const nasib = await deps.jobs.fail(job.id, { kategori: galat.kategori, pesan: galat.pesan, now: now() })
      if (galat.kategori === 'TOKEN_TIDAK_VALID') await deps.tandaiPerluHubungUlang(job.akunId, now())
      if (nasib === 'MENUNGGU') ringkasan.dijeda += 1
      if (nasib === 'GAGAL') {
        ringkasan.gagal += 1
        if (job.jenis === 'SINKRON_TAUTAN') await deps.tandaiTautanGagal(job.targetId)
        if (job.jenis === 'SINKRON_DOKUMEN') await deps.tandaiArsipGagal(job.targetId)
      }
    }
  }
  return ringkasan
}

type RunnerState = {
  berjalan: boolean
  ulangi: boolean
  timer: ReturnType<typeof setTimeout> | null
}

// Plugin Nitro dan rute dibundel terpisah, jadi modul ini termuat dua kali dalam satu proses.
// Statusnya disimpan di globalThis supaya tetap hanya ada satu loop.
const global = globalThis as { __dmsDriveRunner?: RunnerState }
const state: RunnerState = (global.__dmsDriveRunner ??= { berjalan: false, ulangi: false, timer: null })
let depsTerpasang: DriveRunnerDeps | null = null

function getDeps(): DriveRunnerDeps {
  depsTerpasang ??= createDefaultDriveRunnerDeps()
  return depsTerpasang
}

function hentikanTimer(): void {
  if (state.timer) clearTimeout(state.timer)
  state.timer = null
}

function jadwalkanTimer(berikut: Date): void {
  hentikanTimer()
  const delay = Math.min(Math.max(berikut.getTime() - Date.now(), 0), DRIVE_RUNNER_TIMER_MAKS_MS)
  const timer = setTimeout(() => {
    state.timer = null
    triggerDriveRunner()
  }, delay)
  // Timer runner tidak boleh menahan proses tetap hidup (skrip, tes).
  timer.unref?.()
  state.timer = timer
}

async function putaran(): Promise<void> {
  const deps = getDeps()
  let segera = false
  try {
    state.ulangi = false
    segera = (await runDriveRunnerOnce({ deps })).anggaranHabis
    if (!segera && !state.ulangi && deps.isConfigured()) {
      const berikut = await deps.jobs.nextScheduledAt()
      if (berikut) jadwalkanTimer(berikut)
    }
  } catch {
    console.error('[google-drive/runner] putaran gagal', { kategori: 'TAK_TERDUGA' })
    jadwalkanTimer(new Date(Date.now() + DRIVE_RUNNER_JEDA_GAGAL_MS))
  } finally {
    state.berjalan = false
  }
  if (segera || state.ulangi) setImmediate(triggerDriveRunner)
}

/** Pemicu tanpa menunggu, dipanggil SETELAH commit (dokumen berubah, tautan, hubungkan akun), oleh timer, dan saat server menyala. Tidak pernah melempar. */
export function triggerDriveRunner(): void {
  if (state.berjalan) {
    state.ulangi = true
    return
  }
  state.berjalan = true
  hentikanTimer()
  void putaran()
}

/** Untuk tes: hentikan timer, kosongkan status, dan pasang deps tiruan (null = bawaan). */
export function resetDriveRunnerForTest(deps: DriveRunnerDeps | null = null): void {
  hentikanTimer()
  depsTerpasang = deps
  state.berjalan = false
  state.ulangi = false
}
