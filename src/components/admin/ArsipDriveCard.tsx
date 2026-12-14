/**
 * Kartu arsip dokumen di Admin → Pengaturan → Google Drive. Hanya angka dan waktu: ADMIN tidak
 * boleh melihat nama dokumen.
 */
import { useState, type ReactNode } from 'react'
import { AlertTriangle, Loader2, RefreshCw, RotateCcw, ScanSearch } from 'lucide-react'

import { AdminConfirmationDialog, adminFormLabelClassName } from '#/components/admin/AdminPagePrimitives'
import { RobotDrive } from '#/components/admin/RobotDrive'
import { useAppToast } from '#/components/ui/AppToast'
import { Button } from '#/components/ui/button'
import { apiMutation } from '#/lib/api-mutation'
import { GOOGLE_DRIVE_API } from '#/lib/constants/routes'
import { DRIVE_PESAN_GALAT, type AksiArsip, type RingkasanArsip } from '#/lib/google-drive/shared'
import { formatDateTime } from '#/lib/utils/format'

const TOMBOL = 'h-10 rounded-full border-border-default bg-white px-4 text-sm font-bold text-text-strong hover:bg-slate-50'

const BERHASIL: Record<AksiArsip, { title: string; description: string }> = {
  PERIKSA_SEKARANG: { title: 'Pemeriksaan dimulai', description: 'Hasilnya tampil di kartu ini setelah selesai.' },
  COBA_LAGI: { title: 'Dicoba lagi', description: 'Dokumen yang gagal sudah diantrekan ulang.' },
  BUAT_ULANG: { title: 'Arsip sedang dibuat ulang', description: 'Jumlah "Menunggu" berkurang seiring dokumen diunggah.' },
}

const angkaId = (nilai: number) => nilai.toLocaleString('id-ID')

function kalimatHasil(arsip: RingkasanArsip): string {
  const { hasil } = arsip.pemeriksaan
  if (!hasil) return ''
  const bagian = [
    hasil.dokumen_diantrekan > 0 && `${angkaId(hasil.dokumen_diantrekan)} dokumen disusulkan`,
    hasil.diperbaiki > 0 && `${angkaId(hasil.diperbaiki)} item dikembalikan seperti semula`,
    hasil.hilang > 0 && `${angkaId(hasil.hilang)} item hilang dari Drive${arsip.perlu_tinjauan_sejak ? '' : ' dan dibuat ulang'}`,
  ].filter(Boolean)
  return bagian.length > 0 ? `${bagian.join(', ')}.` : 'Semua sesuai.'
}

function StatusPemeriksaan({ arsip }: { arsip: RingkasanArsip }) {
  const { berjalan, terakhir_pada, berikutnya_pada, galat } = arsip.pemeriksaan
  if (berjalan) {
    return (
      <p className="flex items-center gap-2 text-xs font-semibold text-info-text">
        <Loader2 size={14} className="animate-spin" />
        Sedang memeriksa arsip...
      </p>
    )
  }
  return (
    <div className="space-y-1 text-xs font-medium text-text-muted">
      <p>
        {terakhir_pada
          ? <>Terakhir diperiksa {formatDateTime(terakhir_pada)}. {kalimatHasil(arsip)}</>
          : 'Belum pernah diperiksa.'}
      </p>
      {galat && <p className="font-semibold text-danger-text">Pemeriksaan terakhir gagal: {DRIVE_PESAN_GALAT[galat]}.</p>}
      {berikutnya_pada && <p>{galat ? 'Dicoba lagi' : 'Pemeriksaan berikutnya'} {formatDateTime(berikutnya_pada)}.</p>}
    </div>
  )
}

export function ArsipDriveCard({
  arsip,
  emailAkun,
  bisaDijalankan,
  onBerubah,
  pesanGalat,
}: {
  arsip: RingkasanArsip
  emailAkun: string
  /** false bila akunnya perlu dihubungkan ulang lebih dulu. */
  bisaDijalankan: boolean
  onBerubah: () => Promise<void>
  pesanGalat: (error: unknown, cadangan: string) => string
}) {
  const { showToast } = useAppToast()
  const [berjalan, setBerjalan] = useState<AksiArsip | null>(null)
  const [konfirmasiBuatUlang, setKonfirmasiBuatUlang] = useState(false)
  const hilang = arsip.pemeriksaan.hasil?.hilang ?? 0

  async function jalankan(aksi: AksiArsip) {
    setBerjalan(aksi)
    try {
      await apiMutation(GOOGLE_DRIVE_API.ARSIP, { body: { aksi } })
      showToast({ ...BERHASIL[aksi], variant: 'success' })
      setKonfirmasiBuatUlang(false)
      await onBerubah()
    } catch (err) {
      showToast({ title: 'Gagal', description: pesanGalat(err, 'Gagal menjalankan aksi arsip'), variant: 'error' })
    } finally {
      setBerjalan(null)
    }
  }

  const angka = [
    { label: 'Dokumen terunggah', nilai: arsip.terunggah, warna: 'text-text-strong' },
    { label: 'Menunggu', nilai: arsip.menunggu, warna: 'text-text-strong' },
    { label: 'Gagal', nilai: arsip.gagal, warna: arsip.gagal > 0 ? 'text-danger-text' : 'text-text-strong' },
    {
      label: 'File tidak ada di server',
      nilai: arsip.file_tidak_tersedia,
      warna: arsip.file_tidak_tersedia > 0 ? 'text-warning-text' : 'text-text-strong',
    },
  ]
  const ikon = (aksi: AksiArsip, bawaan: ReactNode) =>
    berjalan === aksi ? <Loader2 size={14} className="animate-spin" /> : bawaan

  return (
    <div className="space-y-4 rounded-[14px] border border-border-default px-4 py-3">
      <div>
        <p className={adminFormLabelClassName}>Arsip dokumen</p>
        <p className="text-xs font-medium text-text-muted">
          Dokumen yang selesai disalin otomatis ke akun ini dan diperiksa setiap hari pukul 15.00 WIB.
        </p>
      </div>

      {arsip.perlu_tinjauan_sejak && (
        <div role="alert" className="space-y-3 rounded-[14px] border border-warning-border bg-warning-surface px-4 py-3 text-warning-text">
          <p className="flex items-start gap-2 text-sm font-bold">
            <AlertTriangle size={16} className="mt-0.5 shrink-0" />
            {angkaId(hilang)} item arsip hilang dari Google Drive
          </p>
          <p className="text-xs font-medium">
            Karena jumlahnya banyak, DMS berhenti dulu dan belum membuat ulang apa pun. Periksa apakah Client ID Google di server
            baru diganti, atau ada yang menghapus foldernya di Drive. Bila memang terhapus, tekan Buat ulang.
          </p>
          <Button
            type="button"
            variant="outline"
            className={TOMBOL}
            disabled={!bisaDijalankan || berjalan !== null || arsip.pemeriksaan.berjalan}
            onClick={() => setKonfirmasiBuatUlang(true)}
          >
            <RotateCcw size={14} />
            Buat ulang
          </Button>
        </div>
      )}

      <RobotDrive robot={arsip.robot} emailAkun={emailAkun} />

      <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {angka.map(({ label, nilai, warna }) => (
          <div key={label} className="flex flex-col-reverse justify-end rounded-[14px] bg-slate-50 px-3 py-2.5">
            <dt className="text-[11px] font-semibold text-text-muted">{label}</dt>
            <dd className={`text-xl font-extrabold tabular-nums ${warna}`}>{angkaId(nilai)}</dd>
          </div>
        ))}
      </dl>

      <div aria-live="polite"><StatusPemeriksaan arsip={arsip} /></div>

      <div className="flex flex-wrap gap-2">
        <Button
          type="button"
          variant="outline"
          className={TOMBOL}
          disabled={!bisaDijalankan || berjalan !== null || arsip.pemeriksaan.berjalan}
          onClick={() => { void jalankan('PERIKSA_SEKARANG') }}
        >
          {ikon('PERIKSA_SEKARANG', <ScanSearch size={14} />)}
          Periksa sekarang
        </Button>
        {(arsip.gagal > 0 || arsip.file_tidak_tersedia > 0) && (
          <Button
            type="button"
            variant="outline"
            className={TOMBOL}
            disabled={!bisaDijalankan || berjalan !== null}
            onClick={() => { void jalankan('COBA_LAGI') }}
          >
            {ikon('COBA_LAGI', <RefreshCw size={14} />)}
            Coba lagi
          </Button>
        )}
      </div>

      <AdminConfirmationDialog
        open={konfirmasiBuatUlang}
        onOpenChange={(open) => { if (!open && berjalan === null) setKonfirmasiBuatUlang(false) }}
        title="Buat ulang arsip yang hilang?"
        tone="warning"
        icon={<RotateCcw size={18} />}
        confirmLabel={berjalan === 'BUAT_ULANG' ? 'Memproses...' : 'Buat ulang'}
        cancelLabel="Batal"
        loading={berjalan === 'BUAT_ULANG'}
        onCancel={() => { if (berjalan === null) setKonfirmasiBuatUlang(false) }}
        onConfirm={() => { void jalankan('BUAT_ULANG') }}
      >
        <strong className="text-text-strong">{angkaId(hilang)} item</strong> yang hilang dibuat ulang dari file di server. Link folder yang
        hilang akan berganti, sehingga link lama yang pernah dibagikan tidak bisa dibuka lagi.
      </AdminConfirmationDialog>
    </div>
  )
}
