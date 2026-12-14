/** Peringatan di kartu arsip bila akun robot belum bisa mengatur siapa yang boleh membuka arsip, beserta cara memperbaikinya. */
import { useRef } from 'react'
import { AlertTriangle, Copy } from 'lucide-react'

import { useAppToast } from '#/components/ui/AppToast'
import { Button } from '#/components/ui/button'
import { copyTextToClipboard } from '#/lib/clipboard'
import type { MasalahRobot, RingkasanArsip } from '#/lib/google-drive/shared'

const JUDUL: Record<MasalahRobot, string> = {
  BELUM_DIPASANG: 'Akun robot belum dipasang',
  TIDAK_TERBACA: 'File kunci akun robot tidak terbaca',
  KUNCI_DITOLAK: 'Google menolak kunci akun robot',
  BELUM_DIBAGIKAN: 'Folder arsip belum dibagikan ke akun robot',
}

const ENV = <code className="font-mono">DMS_DRIVE_ROBOT_KEY_FILE</code>

function Langkah({ masalah, email, emailAkun, onSalin }: {
  masalah: MasalahRobot
  email: string | null
  emailAkun: string
  onSalin: (email: string) => void
}) {
  if (masalah === 'BELUM_DIPASANG') {
    return <p>Isi lokasi file kunci robot di variabel {ENV} pada berkas env server, jalankan ulang aplikasi, lalu tekan Periksa sekarang.</p>
  }
  if (masalah === 'TIDAK_TERBACA') {
    return <p>Pastikan lokasi di variabel {ENV} benar dan filenya file JSON asli dari Google. Jalankan ulang aplikasi, lalu tekan Periksa sekarang.</p>
  }
  if (masalah === 'KUNCI_DITOLAK') {
    return (
      <p>
        Pastikan tanggal dan jam komputer server benar. Bila sudah benar, kuncinya mungkin sudah dihapus: buat kunci JSON baru di
        Google Cloud, ganti file kuncinya, lalu tekan Periksa sekarang.
      </p>
    )
  }
  return (
    <ol className="list-decimal space-y-1.5 pl-4">
      <li>Buka Google Drive dengan akun <strong className="break-all">{emailAkun}</strong>.</li>
      <li>Klik kanan folder <strong>DMS Kepser</strong>, lalu pilih <strong>Bagikan</strong>.</li>
      <li>
        Tempel email robot ini, pilih peran <strong>Editor</strong>, lalu kirim.
        {email && (
          <span className="mt-1.5 flex flex-wrap items-center gap-2">
            <code className="break-all rounded-md bg-white px-2 py-1 font-mono text-text-strong">{email}</code>
            <Button
              type="button"
              variant="outline"
              className="h-8 rounded-full border-border-default bg-white px-3 text-xs font-bold text-text-strong hover:bg-slate-50"
              onClick={() => onSalin(email)}
            >
              <Copy size={12} />
              Salin email robot
            </Button>
          </span>
        )}
      </li>
      <li>Kembali ke sini, lalu tekan <strong>Periksa sekarang</strong>.</li>
    </ol>
  )
}

export function RobotDrive({ robot, emailAkun }: { robot: RingkasanArsip['robot']; emailAkun: string }) {
  const { showToast } = useAppToast()
  const wadahRef = useRef<HTMLDivElement>(null)
  if (!robot.masalah) return null

  async function salin(email: string) {
    const berhasil = await copyTextToClipboard(email, { container: wadahRef.current })
    showToast(berhasil
      ? { title: 'Tersalin', description: 'Tempel email ini di jendela Bagikan Google Drive.', variant: 'success' }
      : { title: 'Gagal menyalin', description: 'Blok emailnya, lalu tekan Ctrl+C.', variant: 'warning' })
  }

  return (
    <div
      ref={wadahRef}
      role="alert"
      className="space-y-2 rounded-[14px] border border-warning-border bg-warning-surface px-4 py-3 text-xs font-medium text-warning-text"
    >
      <p className="flex items-start gap-2 text-sm font-bold">
        <AlertTriangle size={16} className="mt-0.5 shrink-0" />
        {JUDUL[robot.masalah]}
      </p>
      <p>Dokumen tetap disalin, tetapi DMS belum bisa memberi atau mencabut akses pegawai ke arsip.</p>
      <Langkah masalah={robot.masalah} email={robot.email} emailAkun={emailAkun} onSalin={(email) => { void salin(email) }} />
    </div>
  )
}
