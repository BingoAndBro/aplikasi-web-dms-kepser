import { Link, useNavigate } from '@tanstack/react-router'
import { useCallback, useMemo, useRef, useState } from 'react'
import { AlertCircle, AlertTriangle, CheckCircle2, ChevronLeft, ChevronRight, FileEdit, Info, Send } from 'lucide-react'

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
import { PegawaiPanel } from '#/components/pegawai/PegawaiPagePrimitives'
import { useAppToast } from '#/components/ui/AppToast'
import { Button } from '#/components/ui/button'
import { ConfirmDialog } from '#/components/ui/ConfirmDialog'
import { useDiscardPendingUploadsOnLeave } from '#/hooks/useDiscardPendingUploadsOnLeave'
import { useUnsavedChangesGuard } from '#/hooks/useUnsavedChangesGuard'
import { ApiError, apiMutation } from '#/lib/api-mutation'
import { ROLE_DISPLAY } from '#/lib/constants/roles'
import { DOKUMEN_API } from '#/lib/constants/routes'
import type { DokumenRow, LampiranUrl } from '#/lib/dokumen-helpers'
import type { PengembalianInfo } from '#/lib/dokumen/pengembalian'
import { PENAMBAHAN_DOKUMEN_MAX_LAMPIRAN } from '#/lib/schemas/penambahan-dokumen'
import { requestPendingUploadCleanup } from '#/lib/storage/pending-upload-cleanup-client'
import { collectUnreferencedPendingUploadUrls } from '#/lib/storage/pending-upload-session'
import { cn } from '#/lib/utils'
import { formatDate, formatDateTime } from '#/lib/utils/format'

// Susunan halaman ini sengaja sama dengan revisi pengajuan biasa (`pegawai/dokumen/$id/revisi.tsx`).
const TABS = [
  { key: 'summary', label: 'Metadata & Ringkasan Revisi', deskripsi: 'Alur dan metadata utama.', ikon: Info },
  { key: 'edit', label: 'Metadata & Lampiran', deskripsi: 'Perbarui metadata atau lampiran.', ikon: FileEdit },
  { key: 'history', label: 'Riwayat', deskripsi: 'Riwayat aktivitas dokumen.', ikon: CheckCircle2 },
] as const

type TabRevisi = typeof TABS[number]['key']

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
  const [tab, setTab] = useState<TabRevisi>('summary')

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

  function mintaKirimUlang() {
    if (!lengkap) {
      setTab('edit')
      setGalat('Lengkapi semua isian bertanda * dan minimal satu lampiran untuk mengirim ulang.')
      return
    }
    setGalat('')
    setKonfirmasi(true)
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
      setTab('edit')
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
  const tabAktif = TABS.find((item) => item.key === tab) ?? TABS[0]
  const IkonTab = tabAktif.ikon
  const metadata = [
    ['Fungsi', dokumen.fungsi_nama ?? '-'],
    ['Kegiatan', dokumen.kegiatan_nama ?? '-'],
    ['Komponen', dokumen.komponen_nama ?? '-'],
    ['Nama Dokumen', dokumen.nama_dokumen ?? dokumen.judul],
    ['Tahun', dokumen.tahun],
    ['Tanggal', dokumen.tanggal ? formatDate(dokumen.tanggal) : '-'],
    ['Nominal Realisasi', `Rp ${(dokumen.nominal_realisasi ?? 0).toLocaleString('id-ID')}`],
    ['Keterangan', dokumen.keterangan_detail ?? '-'],
  ] as const

  return (
    <PageLayout className="min-h-full px-4 py-4 sm:px-6 lg:px-7 lg:py-5">
      <div className="mx-auto max-w-[92rem] space-y-4">
        <div className="flex items-center gap-3">
          <Link
            to="/pegawai/revisi"
            aria-label="Kembali ke daftar revisi dokumen"
            className="flex size-10 shrink-0 items-center justify-center rounded-full border border-brand-border bg-bg-surface text-zinc-600 transition hover:border-brand-border-strong hover:bg-brand-surface-strong hover:text-zinc-950"
          >
            <ChevronLeft size={18} />
          </Link>
          <div className="min-w-0">
            <h1 className="font-headline text-xl font-bold tracking-tight text-zinc-950 sm:text-2xl">Revisi Dokumen</h1>
            <div className="mt-1 flex min-w-0 flex-wrap items-center gap-2 text-xs text-zinc-600">
              <FileEdit size={13} className="text-zinc-500" />
              <span className="font-medium text-zinc-800">Dokumen Perlu Revisi</span>
              <ChevronRight size={12} className="text-zinc-300" />
              <span className="min-w-0 truncate">{dokumen.judul}</span>
              <LabelKetuaTim jalur={dokumen.jalur} />
            </div>
          </div>
        </div>

        <div className="min-w-0 px-1 py-1 sm:px-2">
          <div className="flex w-fit max-w-full flex-wrap gap-1 rounded-xl border border-brand-border bg-bg-surface p-1">
            {TABS.map(({ key, label }) => (
              <button
                key={key}
                type="button"
                onClick={() => setTab(key)}
                aria-pressed={tab === key}
                className={cn(
                  'flex min-h-8 min-w-32 items-center justify-center rounded-lg px-3 text-[12px] font-bold transition',
                  tab === key
                    ? 'bg-bg-surface text-brand-solid shadow-sm'
                    : 'text-zinc-500 hover:bg-bg-surface hover:text-zinc-950',
                )}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        <div className="grid min-w-0 gap-5 xl:grid-cols-[minmax(0,1fr)_18rem] xl:items-start">
          <PegawaiPanel className="min-w-0 overflow-visible border-0 bg-transparent p-0 shadow-none">
            <div className="rounded-t-[1.5rem] bg-gradient-to-r from-brand-solid to-brand-gradient-to px-4 py-4 text-white sm:px-5">
              <div className="flex items-center gap-3">
                <div className="flex size-10 shrink-0 items-center justify-center rounded-xl border border-white/25 bg-white/15 text-white">
                  <IkonTab size={17} />
                </div>
                <div className="min-w-0 flex-1">
                  <h2 className="font-headline text-base font-bold tracking-tight text-white sm:text-lg">{tabAktif.label}</h2>
                  <p className="mt-0.5 max-w-2xl text-[10px] font-medium leading-relaxed text-white/90 sm:text-xs">{tabAktif.deskripsi}</p>
                </div>
              </div>
            </div>

            <div className="min-w-0 rounded-b-[1.5rem] border border-t-0 border-brand-border bg-bg-surface p-4 sm:p-5">
              <section className={cn(tab === 'summary' ? 'block' : 'hidden', 'space-y-3')}>
                <div>
                  <p className="text-[10px] font-bold uppercase tracking-[0.1em] text-zinc-500">Alur Dokumen</p>
                  <div className="mt-1.5 flex flex-wrap items-center gap-x-2.5 gap-y-1.5 text-xs font-semibold">
                    <span className="inline-flex items-center gap-1 text-emerald-700"><CheckCircle2 size={13} /> Ditambahkan</span>
                    <ChevronRight size={12} className="text-brand-border-strong" />
                    <span className="inline-flex items-center gap-1 text-rose-600"><AlertTriangle size={13} /> Perlu Revisi</span>
                    <ChevronRight size={12} className="text-brand-border-strong" />
                    <span className="inline-flex items-center gap-1 text-zinc-500"><span className="size-1.5 rounded-full bg-current" /> Selesai</span>
                  </div>
                </div>

                <div className="pt-1">
                  <p className="text-[10px] font-bold uppercase tracking-[0.1em] text-zinc-500">Metadata Dokumen</p>
                  <div className="mt-1.5 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                    {metadata.map(([label, value]) => {
                      const nominal = label === 'Nominal Realisasi'
                      return (
                        <div
                          key={label}
                          className={cn(
                            'min-w-0 rounded-xl border bg-bg-surface px-3 py-2.5',
                            nominal ? 'border-brand-border-strong bg-brand-surface/35' : 'border-brand-border',
                            label === 'Keterangan' && 'sm:col-span-2',
                          )}
                        >
                          <p className={cn('mb-1 text-[10px] font-black uppercase tracking-[0.14em]', nominal ? 'text-brand-solid' : 'text-zinc-500')}>{label}</p>
                          <p className={cn('break-words text-sm font-semibold leading-relaxed', nominal ? 'font-mono font-bold text-brand-solid' : 'text-zinc-950')}>{value}</p>
                        </div>
                      )
                    })}
                  </div>
                </div>
              </section>

              {/* Tetap terpasang saat tab lain dibuka, supaya isian dan unggahan tidak hilang. */}
              <section className={cn(tab === 'edit' ? 'block' : 'hidden', 'space-y-4')}>
                {galat && (
                  <div role="alert" className="flex items-start gap-2 rounded-xl border border-red-100 bg-red-50 p-3 text-xs font-semibold text-error">
                    <AlertCircle size={14} className="mt-0.5 shrink-0" />
                    {galat}
                  </div>
                )}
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
                <div className="space-y-3 border-t border-brand-border pt-4">
                  <h3 className="text-sm font-bold text-zinc-950">Lampiran</h3>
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
                </div>
              </section>

              <section className={tab === 'history' ? 'block' : 'hidden'}>
                <ActivityLog dokumenId={dokumen.id} />
              </section>
            </div>
          </PegawaiPanel>

          <aside className="min-w-0 space-y-2.5 xl:sticky xl:top-3">
            <PegawaiPanel className="border-rose-200 bg-rose-50 p-3 shadow-none">
              <div className="flex items-start gap-2">
                <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-bg-surface text-rose-600">
                  <AlertCircle size={13} />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="text-xs font-bold text-rose-700">
                    Catatan dari {pengembalian?.peran ? ROLE_DISPLAY[pengembalian.peran] : 'pemeriksa'}
                  </p>
                  {pengembalian && (
                    <p className="mt-1.5 text-[11px] font-medium text-rose-700">
                      Dikembalikan oleh: <span className="font-bold">{pengembalian.nama}</span>, {formatDateTime(pengembalian.waktu)}
                    </p>
                  )}
                  <div className="mt-1.5 rounded-lg bg-bg-surface p-2">
                    <p className="max-h-48 overflow-y-auto break-words whitespace-pre-wrap text-[11px] font-medium italic leading-relaxed text-rose-950">
                      "{dokumen.revision_notes || 'Tidak ada catatan revisi tertulis.'}"
                    </p>
                  </div>
                </div>
              </div>
            </PegawaiPanel>

            <PegawaiPanel className="border-brand-border-strong bg-bg-surface p-3 shadow-none">
              <div className="flex items-start gap-2">
                <span className="flex size-6 shrink-0 items-center justify-center text-brand-solid">
                  <Info size={13} />
                </span>
                <div className="min-w-0">
                  <p className="text-xs font-bold text-brand-solid">Aksi Revisi</p>
                  <p className="mt-1 text-[11px] font-medium leading-relaxed text-brand-solid">
                    Perbaiki metadata atau lampiran jika diperlukan. Setelah dikirim ulang, dokumen langsung berstatus Selesai dan nominalnya masuk realisasi lagi.
                  </p>
                </div>
              </div>
            </PegawaiPanel>

            <div className="space-y-2.5 px-0.5 py-1">
              <div className="flex items-center justify-between gap-2 px-1 text-[11px]">
                <span className="font-semibold text-zinc-500">Kelengkapan</span>
                <span className="font-bold text-zinc-900">{lampiranUrls.length} lampiran</span>
              </div>
              <div className={cn(
                'flex min-h-9 items-center justify-center gap-1.5 rounded-full border px-3 py-1.5 text-[9px] font-bold uppercase tracking-[0.08em]',
                berubah && lengkap
                  ? 'border-amber-200 bg-amber-50 text-amber-700'
                  : 'border-brand-border bg-bg-surface text-zinc-500',
              )}>
                {!lengkap ? (
                  <><AlertCircle size={12} /> Belum lengkap</>
                ) : berubah ? (
                  <><span className="size-1.5 rounded-full bg-amber-500" /> Revisi siap dikirim</>
                ) : (
                  <><CheckCircle2 size={12} /> Tidak ada perubahan</>
                )}
              </div>
              <Button
                type="button"
                size="lg"
                disabled={mengirim}
                onClick={mintaKirimUlang}
                className="h-10 w-full gap-2 rounded-xl bg-brand-solid text-sm font-bold text-white shadow-sm shadow-brand-solid/20 hover:bg-brand-solid-hover"
              >
                <Send size={15} />
                Kirim Ulang
              </Button>
              <Button
                type="button"
                size="lg"
                variant="outline"
                onClick={() => { void navigate({ to: '/pegawai/revisi' }) }}
                className="h-10 w-full gap-2 rounded-xl border-brand-border bg-bg-surface text-sm font-bold text-zinc-950 hover:bg-bg-surface"
              >
                <ChevronLeft size={15} />
                Kembali
              </Button>
              <BatalkanDokumenButton dokumenId={dokumen.id} judul={dokumen.judul} onDibatalkan={bukaDetail} />
            </div>
          </aside>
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
