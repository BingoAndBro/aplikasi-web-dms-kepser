import { Link, useNavigate } from '@tanstack/react-router'
import { useCallback, useMemo, useRef, useState } from 'react'
import { AlertCircle, ChevronLeft, Info, Send } from 'lucide-react'

import { PageLayout } from '#/components/dashboard/PageLayout'
import { ActivityLog } from '#/components/dokumen/ActivityLog'
import { BatalkanDokumenButton } from '#/components/dokumen/BatalkanDokumenButton'
import {
  IsianDokumenKetuaTim,
  isianKetuaTimLengkap,
  PilihKomponenKetuaTim,
  useKomponenKegiatan,
  type IsianKetuaTim,
} from '#/components/dokumen/form/IsianKetuaTim'
import { KelengkapanChecklist } from '#/components/dokumen/KelengkapanChecklist'
import { LabelKetuaTim } from '#/components/dokumen/LabelKetuaTim'
import { SummaryItem } from '#/components/dokumen/ReviewSummary'
import { PegawaiPanel } from '#/components/pegawai/PegawaiPagePrimitives'
import { useAppToast } from '#/components/ui/AppToast'
import { Button } from '#/components/ui/button'
import { ConfirmDialog } from '#/components/ui/ConfirmDialog'
import { useDiscardPendingUploadsOnLeave } from '#/hooks/useDiscardPendingUploadsOnLeave'
import { useUnsavedChangesGuard } from '#/hooks/useUnsavedChangesGuard'
import { ApiError, apiMutation } from '#/lib/api-mutation'
import { DOKUMEN_API } from '#/lib/constants/routes'
import type { DokumenRow, LampiranUrl } from '#/lib/dokumen-helpers'
import { labelPengembali, type PengembalianInfo } from '#/lib/dokumen/pengembalian'
import { PENAMBAHAN_DOKUMEN_MAX_LAMPIRAN } from '#/lib/schemas/penambahan-dokumen'
import { requestPendingUploadCleanup } from '#/lib/storage/pending-upload-cleanup-client'
import { collectUnreferencedPendingUploadUrls } from '#/lib/storage/pending-upload-session'
import { formatDateTime } from '#/lib/utils/format'

/** Halaman revisi dokumen yang ditambahkan PJ Kegiatan: perbaiki isian, lalu kirim ulang dan langsung Selesai. */
export function RevisiKetuaTim({
  dokumen,
  pengembalian,
}: {
  dokumen: DokumenRow
  pengembalian: PengembalianInfo | null
}) {
  const navigate = useNavigate()
  const { showToast } = useAppToast()
  const awal = useMemo<IsianKetuaTim>(() => ({
    namaDokumen: dokumen.nama_dokumen ?? dokumen.judul,
    tanggal: dokumen.tanggal,
    nominal: dokumen.nominal_realisasi ?? 0,
    keterangan: dokumen.keterangan_detail ?? '',
  }), [dokumen])
  const komponenAwal = dokumen.komponen_id ?? ''

  const [isian, setIsian] = useState(awal)
  const [komponenId, setKomponenId] = useState(komponenAwal)
  const [lampiranUrls, setLampiranUrls] = useState<LampiranUrl[]>(dokumen.lampiran_urls)
  const [konfirmasi, setKonfirmasi] = useState(false)
  const [mengirim, setMengirim] = useState(false)
  const [galat, setGalat] = useState('')

  const komponenAktif = useKomponenKegiatan(dokumen.kegiatan_jenis_id)
  // Komponen lama tetap bisa dipertahankan walau sudah dinonaktifkan.
  const komponen = {
    ...komponenAktif,
    list: !komponenAwal || komponenAktif.memuat || komponenAktif.list.some((item) => item.id === komponenAwal)
      ? komponenAktif.list
      : [...komponenAktif.list, {
          id: komponenAwal,
          nama: dokumen.komponen_nama ?? 'Komponen saat ini',
          deskripsi: null,
        }],
  }

  const isianBerubah = komponenId !== komponenAwal
    || isian.namaDokumen.trim() !== awal.namaDokumen
    || isian.tanggal !== awal.tanggal
    || isian.nominal !== awal.nominal
    || isian.keterangan.trim() !== awal.keterangan
  const lampiranBerubah = lampiranUrls.map((item) => item.url).sort().join('\n')
    !== dokumen.lampiran_urls.map((item) => item.url).sort().join('\n')
  const berubah = isianBerubah || lampiranBerubah
  const lampiranLengkap = lampiranUrls.length >= 1 && lampiranUrls.length <= PENAMBAHAN_DOKUMEN_MAX_LAMPIRAN
  const lengkap = Boolean(komponenId) && isianKetuaTimLengkap(isian) && lampiranLengkap
  useUnsavedChangesGuard({ isDirty: berubah && !mengirim })

  // Hanya unggahan baru yang boleh dibersihkan; file lama masih milik dokumen.
  const urlLama = useMemo(() => new Set(dokumen.lampiran_urls.map((item) => item.url)), [dokumen])
  const pendingRef = useRef<Set<string>>(new Set())
  useDiscardPendingUploadsOnLeave(pendingRef, 'revisi-ketua-tim')

  const terimaLampiran = useCallback((lampiran: LampiranUrl[]) => {
    const dibuang = collectUnreferencedPendingUploadUrls(pendingRef.current, lampiran)
    pendingRef.current = new Set(lampiran.map((item) => item.url).filter((url) => !urlLama.has(url)))
    if (dibuang.length > 0) {
      void requestPendingUploadCleanup(dibuang, { context: 'revisi-ketua-tim-diganti' })
    }
    setLampiranUrls(lampiran)
  }, [urlLama])

  function bukaDetail() {
    void navigate({ to: '/pegawai/dokumen/$id', params: { id: dokumen.id }, replace: true, ignoreBlocker: true })
  }

  async function kirimUlang() {
    if (mengirim || !lengkap) return
    setMengirim(true)
    setGalat('')
    try {
      await apiMutation(DOKUMEN_API.kirimUlang(dokumen.id), {
        method: 'POST',
        body: {
          komponenId,
          namaDokumen: isian.namaDokumen.trim(),
          tanggal: isian.tanggal,
          nominalRealisasi: isian.nominal,
          keterangan: isian.keterangan.trim(),
          lampiranUrls,
        },
      })
    } catch (err) {
      const pesan = err instanceof ApiError ? err.message : 'Terjadi kesalahan. Coba lagi.'
      setGalat(pesan)
      setMengirim(false)
      setKonfirmasi(false)
      showToast({ title: 'Dokumen gagal dikirim ulang', description: pesan, variant: 'error' })
      return
    }
    // File sudah menjadi milik dokumen; jangan dibersihkan saat halaman ditutup.
    pendingRef.current = new Set()
    showToast({
      title: 'Dokumen berhasil dikirim ulang',
      description: 'Status dokumen kembali Selesai.',
      variant: 'success',
    })
    bukaDetail()
  }

  const nominalTeks = `Rp ${isian.nominal.toLocaleString('id-ID')}`

  return (
    <PageLayout className="min-h-full bg-bg-surface px-4 py-4 sm:px-6 lg:px-7 lg:py-5">
      <div className="mx-auto max-w-[92rem] space-y-4">
        <div className="flex items-center gap-3">
          <Link
            to="/pegawai/revisi"
            aria-label="Kembali ke daftar revisi dokumen"
            className="flex size-10 shrink-0 items-center justify-center rounded-full bg-zinc-100 text-zinc-500 transition hover:bg-zinc-200 hover:text-zinc-800"
          >
            <ChevronLeft size={18} />
          </Link>
          <div className="min-w-0">
            <h1 className="font-headline text-xl font-bold tracking-tight text-zinc-950 sm:text-2xl">Revisi Dokumen</h1>
            <div className="mt-1 flex min-w-0 flex-wrap items-center gap-2 text-xs text-zinc-500">
              <span className="min-w-0 break-words">{dokumen.judul}</span>
              <LabelKetuaTim jalur={dokumen.jalur} />
            </div>
          </div>
        </div>

        <div className="grid min-w-0 gap-5 xl:grid-cols-[minmax(0,1fr)_18rem] xl:items-start">
          {/* Di layar sempit, alasan pengembalian harus terbaca sebelum formnya. */}
          <aside className="min-w-0 space-y-3 xl:sticky xl:top-3 xl:order-2">
            <PegawaiPanel className="border-rose-100 bg-rose-50/55 p-3 shadow-none">
              <div className="flex items-start gap-2">
                <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-bg-surface text-rose-600">
                  <AlertCircle size={13} />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="text-xs font-bold text-rose-700">Alasan pengembalian</p>
                  {pengembalian && (
                    <p className="mt-1 text-[11px] font-medium text-rose-700">
                      {labelPengembali(pengembalian)}, {formatDateTime(pengembalian.waktu)}
                    </p>
                  )}
                  <p className="mt-1.5 max-h-48 overflow-y-auto rounded-lg bg-bg-surface p-2 text-xs leading-relaxed break-words whitespace-pre-wrap text-rose-950">
                    {dokumen.revision_notes || 'Tidak ada catatan tertulis.'}
                  </p>
                </div>
              </div>
            </PegawaiPanel>
          </aside>

          <div className="min-w-0 space-y-4 xl:order-1">
            <PegawaiPanel className="min-w-0 space-y-4 shadow-none sm:p-5">
              <h2 className="text-sm font-bold text-zinc-950">Informasi Dokumen</h2>
              <div className="grid min-w-0 gap-2 sm:grid-cols-2">
                <SummaryItem label="Fungsi" value={dokumen.fungsi_nama ?? '-'} />
                <SummaryItem label="Kegiatan" value={dokumen.kegiatan_nama ?? '-'} />
              </div>
              <p className="text-xs leading-relaxed text-zinc-500">
                Fungsi dan kegiatan tidak bisa diubah. Jika kegiatannya salah, batalkan dokumen ini lalu tambahkan yang baru.
              </p>
              <PilihKomponenKetuaTim
                kegiatanNama={dokumen.kegiatan_nama ?? ''}
                komponen={komponen}
                komponenId={komponenId}
                onChange={setKomponenId}
              />
              <IsianDokumenKetuaTim
                isian={isian}
                onChange={(ubah) => setIsian((lama) => ({ ...lama, ...ubah }))}
              />
            </PegawaiPanel>

            <PegawaiPanel className="min-w-0 space-y-3 shadow-none sm:p-5">
              <h2 className="text-sm font-bold text-zinc-950">Lampiran</h2>
              <p className="text-xs leading-relaxed text-zinc-600">
                Wajib 1 sampai {PENAMBAHAN_DOKUMEN_MAX_LAMPIRAN} file. File yang tidak diganti tetap dipakai.
              </p>
              <KelengkapanChecklist
                kegiatanId={dokumen.kegiatan_jenis_id}
                isKetuaTim
                isNonMaterial
                maxDokumen={PENAMBAHAN_DOKUMEN_MAX_LAMPIRAN}
                initialLampirans={lampiranUrls}
                onComplete={terimaLampiran}
              />
            </PegawaiPanel>

            <PegawaiPanel className="min-w-0 space-y-3 shadow-none sm:p-5">
              {galat && (
                <div role="alert" className="flex items-start gap-2 rounded-xl border border-red-100 bg-red-50 p-3 text-xs font-semibold text-error">
                  <AlertCircle size={14} className="mt-0.5 shrink-0" />
                  {galat}
                </div>
              )}
              <div className="flex items-start gap-2 text-xs leading-relaxed text-zinc-700">
                <Info size={14} className="mt-0.5 shrink-0 text-warning-solid" />
                {lengkap
                  ? 'Setelah dikirim ulang, dokumen langsung berstatus Selesai dan nominalnya masuk realisasi lagi.'
                  : 'Lengkapi semua isian bertanda * dan minimal satu lampiran untuk mengirim ulang.'}
              </div>
              <div className="grid gap-2 sm:grid-cols-2">
                <BatalkanDokumenButton dokumenId={dokumen.id} judul={dokumen.judul} onDibatalkan={bukaDetail} />
                <Button
                  type="button"
                  size="lg"
                  disabled={!lengkap || mengirim}
                  onClick={() => setKonfirmasi(true)}
                  className="order-first h-10 w-full gap-2 rounded-xl bg-brand-solid text-sm font-bold text-white hover:bg-brand-solid-hover sm:order-last"
                >
                  <Send size={15} />
                  Kirim Ulang
                </Button>
              </div>
            </PegawaiPanel>

            <ActivityLog dokumenId={dokumen.id} />
          </div>
        </div>
      </div>

      <ConfirmDialog
        open={konfirmasi}
        onOpenChange={(open) => { if (!mengirim) setKonfirmasi(open) }}
        tone="warning"
        title={berubah ? 'Kirim ulang dokumen ini?' : 'Kirim ulang tanpa perubahan?'}
        description={`${berubah ? '' : 'Belum ada yang Anda ubah. '}${nominalTeks} langsung masuk realisasi kegiatan ${dokumen.kegiatan_nama ?? ''}, tanpa persetujuan lebih dulu.`}
        confirmLabel="Kirim Ulang"
        cancelLabel="Periksa Kembali"
        pending={mengirim}
        onConfirm={kirimUlang}
      />
    </PageLayout>
  )
}
