import { createFileRoute, Link } from '@tanstack/react-router'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  AlertCircle,
  Building2,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  FileCheck2,
  FilePlus,
  Info,
  Users,
} from 'lucide-react'
import { PageLayout } from '#/components/dashboard/PageLayout'
import { KelengkapanChecklist } from '#/components/dokumen/KelengkapanChecklist'
import { SummaryGroup, SummaryItem } from '#/components/dokumen/ReviewSummary'
import { StepIndicator } from '#/components/dokumen/StepIndicator'
import {
  IsianDokumenKetuaTim,
  isianKetuaTimLengkap,
  PilihKomponenKetuaTim,
  useKomponenKegiatan,
  type IsianKetuaTim,
} from '#/components/dokumen/form/IsianKetuaTim'
import { StepFungsiTanggal } from '#/components/dokumen/form/StepFungsiTanggal'
import { StepKegiatan } from '#/components/dokumen/form/StepKegiatan'
import { StepperControls } from '#/components/dokumen/form/StepperControls'
import type { LampiranUrl } from '#/components/dokumen/form/dokumen-form-types'
import { PegawaiPanel } from '#/components/pegawai/PegawaiPagePrimitives'
import { useAppToast } from '#/components/ui/AppToast'
import { Button } from '#/components/ui/button'
import { ConfirmDialog } from '#/components/ui/ConfirmDialog'
import { EmptyState } from '#/components/ui/EmptyState'
import { ErrorState } from '#/components/ui/ErrorState'
import { LoadingState } from '#/components/ui/LoadingState'
import { useDiscardPendingUploadsOnLeave } from '#/hooks/useDiscardPendingUploadsOnLeave'
import { useUnsavedChangesGuard } from '#/hooks/useUnsavedChangesGuard'
import { apiFetch } from '#/lib/api-client'
import { ApiError, apiMutation } from '#/lib/api-mutation'
import { DOKUMEN_API, ROUTES } from '#/lib/constants/routes'
import { hariIniLokal, PENAMBAHAN_DOKUMEN_MAX_LAMPIRAN } from '#/lib/schemas/penambahan-dokumen'
import { requestPendingUploadCleanup } from '#/lib/storage/pending-upload-cleanup-client'
import { collectUnreferencedPendingUploadUrls } from '#/lib/storage/pending-upload-session'
import { formatDate } from '#/lib/utils/format'
import { extractFilenameFromPath } from '#/lib/utils/file'

export const Route = createFileRoute('/pegawai/penambahan-dokumen')({
  ssr: false,
  component: PenambahanDokumenPage,
})

type KegiatanDipimpin = {
  id: string
  nama: string
  fungsi_id: string
  fungsi_nama: string
  is_active: boolean
}

type DokumenTersimpan = { id: string; judul: string; status: string }

const LANGKAH = [
  { label: 'Informasi Dokumen', subtitle: 'Kegiatan, nama & nominal' },
  { label: 'Lampiran', subtitle: 'Bukti pendukung' },
  { label: 'Tinjauan', subtitle: 'Periksa lalu simpan' },
] as const

function PenambahanDokumenPage() {
  const [kegiatan, setKegiatan] = useState<KegiatanDipimpin[] | null>(null)
  const [gagalMemuat, setGagalMemuat] = useState(false)
  // Mengganti key memasang ulang form, jadi "Tambah Dokumen Lain" selalu mulai kosong.
  const [formKe, setFormKe] = useState(0)
  const [tersimpan, setTersimpan] = useState<DokumenTersimpan | null>(null)

  const muat = useCallback(async () => {
    setGagalMemuat(false)
    try {
      const data = await apiFetch<{ kegiatan?: KegiatanDipimpin[] }>('/users/me/ketua-tim')
      setKegiatan((data.kegiatan ?? []).filter((item) => item.is_active))
    } catch {
      setGagalMemuat(true)
    }
  }, [])

  useEffect(() => {
    void muat()
  }, [muat])

  return (
    <PageLayout className="min-h-full bg-bg-surface px-4 py-4 sm:px-6 lg:px-7 lg:py-5">
      <div className="mx-auto max-w-5xl space-y-4">
        <div className="flex items-center gap-3">
          <div className="flex size-10 shrink-0 items-center justify-center rounded-full bg-brand-surface text-brand-solid">
            <FilePlus size={18} />
          </div>
          <div className="min-w-0">
            <h1 className="font-headline text-xl font-bold tracking-tight text-zinc-950 sm:text-2xl">
              Penambahan Dokumen
            </h1>
            <p className="mt-1 text-xs text-zinc-500">
              Catat dokumen material kegiatan yang Anda pimpin dan tidak melalui alur pengajuan.
            </p>
          </div>
        </div>

        {gagalMemuat ? (
          <ErrorState
            variant="page"
            title="Daftar kegiatan gagal dimuat"
            description="Periksa koneksi lalu coba lagi."
            action={<Button type="button" variant="outline" onClick={() => void muat()}>Coba Lagi</Button>}
          />
        ) : kegiatan === null ? (
          <LoadingState variant="card" label="Memuat kegiatan" />
        ) : kegiatan.length === 0 ? (
          <EmptyState
            icon={<Users size={18} />}
            title="Tidak ada kegiatan yang bisa dipilih"
            description="Menu ini hanya untuk PJ Kegiatan. Hubungi Administrator bila Anda seharusnya memimpin kegiatan yang masih aktif."
          />
        ) : tersimpan ? (
          <BerhasilDisimpan
            dokumen={tersimpan}
            onTambahLagi={() => {
              setTersimpan(null)
              setFormKe((angka) => angka + 1)
            }}
          />
        ) : (
          <FormPenambahan key={formKe} kegiatanDipimpin={kegiatan} onTersimpan={setTersimpan} />
        )}
      </div>
    </PageLayout>
  )
}

function FormPenambahan({
  kegiatanDipimpin,
  onTersimpan,
}: {
  kegiatanDipimpin: KegiatanDipimpin[]
  onTersimpan: (dokumen: DokumenTersimpan) => void
}) {
  const { showToast } = useAppToast()
  const hariIni = useMemo(() => hariIniLokal(), [])
  const fungsiList = useMemo(() => {
    const jumlah = new Map<string, { id: string; nama: string; jumlah_kegiatan: number }>()
    for (const item of kegiatanDipimpin) {
      const fungsi = jumlah.get(item.fungsi_id)
      if (fungsi) fungsi.jumlah_kegiatan += 1
      else jumlah.set(item.fungsi_id, { id: item.fungsi_id, nama: item.fungsi_nama, jumlah_kegiatan: 1 })
    }
    return [...jumlah.values()]
  }, [kegiatanDipimpin])

  const satuKegiatan = kegiatanDipimpin.length === 1 ? kegiatanDipimpin[0] : null
  const [langkah, setLangkah] = useState(1)
  const [fungsiId, setFungsiId] = useState(satuKegiatan?.fungsi_id ?? '')
  const [kegiatanId, setKegiatanId] = useState(satuKegiatan?.id ?? '')
  const [komponenId, setKomponenId] = useState('')
  const [isian, setIsian] = useState<IsianKetuaTim>({
    namaDokumen: '', tanggal: hariIni, nominal: 0, keterangan: '',
  })
  const [lampiranUrls, setLampiranUrls] = useState<LampiranUrl[]>([])
  const [lampiranBerubah, setLampiranBerubah] = useState(false)
  const [konfirmasi, setKonfirmasi] = useState(false)
  const [menyimpan, setMenyimpan] = useState(false)
  const [galat, setGalat] = useState('')

  const kegiatanList = kegiatanDipimpin.filter((item) => item.fungsi_id === fungsiId)
  const kegiatan = kegiatanDipimpin.find((item) => item.id === kegiatanId)
  const komponenKegiatan = useKomponenKegiatan(kegiatanId)
  const komponen = komponenKegiatan.list.find((item) => item.id === komponenId)
  const namaDokumen = isian.namaDokumen.trim()
  const keterangan = isian.keterangan.trim()
  const nominalTeks = isian.nominal.toLocaleString('id-ID')

  const informasiLengkap = Boolean(kegiatan && komponen && isianKetuaTimLengkap(isian))
  const lampiranLengkap = lampiranUrls.length >= 1 && lampiranUrls.length <= PENAMBAHAN_DOKUMEN_MAX_LAMPIRAN

  const berubah = !menyimpan && Boolean(
    komponenId
    || namaDokumen
    || isian.nominal
    || keterangan
    || isian.tanggal !== hariIni
    || lampiranBerubah
    || lampiranUrls.length > 0,
  )
  useUnsavedChangesGuard({ isDirty: berubah })

  // Semua lampiran di halaman ini masih tertunda; yang ditinggalkan dihapus.
  const pendingRef = useRef<Set<string>>(new Set())
  useDiscardPendingUploadsOnLeave(pendingRef, 'penambahan-ketua-tim')

  function pilihFungsi(id: string) {
    if (id === fungsiId) return
    const milikFungsi = kegiatanDipimpin.filter((item) => item.fungsi_id === id)
    setFungsiId(id)
    setKegiatanId(milikFungsi.length === 1 ? milikFungsi[0].id : '')
    setKomponenId('')
  }

  function pilihKegiatan(id: string) {
    if (id === kegiatanId) return
    setKegiatanId(id)
    setKomponenId('')
  }

  const terimaLampiran = useCallback((lampiran: LampiranUrl[]) => {
    const dibuang = collectUnreferencedPendingUploadUrls(pendingRef.current, lampiran)
    pendingRef.current = new Set(lampiran.map((item) => item.url))
    if (dibuang.length > 0) {
      void requestPendingUploadCleanup(dibuang, { context: 'penambahan-ketua-tim-diganti' })
    }
    setLampiranUrls(lampiran)
  }, [])

  async function simpan() {
    if (menyimpan || !informasiLengkap || !lampiranLengkap) return
    setMenyimpan(true)
    setGalat('')
    try {
      const response = await apiMutation<{ dokumen: DokumenTersimpan }>(DOKUMEN_API.penambahanKetuaTim, {
        method: 'POST',
        body: {
          fungsiId,
          kegiatanId,
          komponenId,
          namaDokumen,
          tanggal: isian.tanggal,
          nominalRealisasi: isian.nominal,
          keterangan,
          lampiranUrls,
        },
      })
      // File sudah menjadi milik dokumen; jangan dibersihkan saat form ditutup.
      pendingRef.current = new Set()
      showToast({
        title: 'Dokumen berhasil ditambahkan',
        description: 'Status dokumen: Selesai.',
        variant: 'success',
      })
      onTersimpan(response.dokumen)
    } catch (err) {
      const pesan = err instanceof ApiError ? err.message : 'Terjadi kesalahan. Coba lagi.'
      setGalat(pesan)
      setMenyimpan(false)
      setKonfirmasi(false)
      showToast({ title: 'Dokumen gagal ditambahkan', description: pesan, variant: 'error' })
    }
  }

  return (
    <>
      <StepIndicator
        currentStep={langkah}
        completedSteps={[1, 2, 3].filter((nomor) => nomor < langkah)}
        onStepClick={(nomor) => { if (nomor < langkah) setLangkah(nomor) }}
        labels={LANGKAH.map((item) => item.label)}
        subtitles={LANGKAH.map((item) => item.subtitle)}
      />

      <PegawaiPanel className="min-w-0 border-brand-border bg-bg-surface p-4 shadow-none sm:p-5">
        {langkah === 1 && (
          <div className="space-y-4">
            <StepFungsiTanggal
              grouped
              showTanggal={false}
              fungsiId={fungsiId}
              fungsiList={fungsiList}
              loadingFungsi={false}
              tanggal={isian.tanggal}
              tanggalError=""
              tahun={Number(isian.tanggal.slice(0, 4))}
              canAdvanceFromStep1
              onFungsiChange={pilihFungsi}
              onTanggalChange={() => {}}
              onNext={() => {}}
            />

            {fungsiId && (
              <StepKegiatan
                grouped
                fungsiId={fungsiId}
                kegiatanId={kegiatanId}
                kegiatanList={kegiatanList}
                loadingKegiatan={false}
                canAdvanceFromStep2
                onKegiatanChange={pilihKegiatan}
                onBack={() => {}}
                onNext={() => {}}
              />
            )}

            {kegiatan && (
              <PilihKomponenKetuaTim
                kegiatanNama={kegiatan.nama}
                komponen={komponenKegiatan}
                komponenId={komponenId}
                onChange={setKomponenId}
              />
            )}

            <IsianDokumenKetuaTim isian={isian} onChange={(ubah) => setIsian((lama) => ({ ...lama, ...ubah }))} />

            <div className="flex border-t border-brand-border pt-4 sm:justify-end">
              <Button
                type="button"
                size="lg"
                onClick={() => setLangkah(2)}
                disabled={!informasiLengkap}
                className="w-full gap-1.5 bg-brand-solid px-5 text-white hover:bg-brand-solid-hover sm:w-auto"
              >
                Lanjut ke Lampiran <ChevronRight size={14} />
              </Button>
            </div>
          </div>
        )}

        {langkah === 2 && (
          <div className="space-y-4">
            <p className="text-xs leading-relaxed text-zinc-600">
              Tambahkan 1 sampai {PENAMBAHAN_DOKUMEN_MAX_LAMPIRAN} file bukti, misalnya kuitansi atau SPJ. Isi namanya, lalu unggah filenya.
            </p>
            <KelengkapanChecklist
              kegiatanId={kegiatanId}
              isKetuaTim
              isNonMaterial
              maxDokumen={PENAMBAHAN_DOKUMEN_MAX_LAMPIRAN}
              initialLampirans={lampiranUrls}
              onComplete={terimaLampiran}
              onDirtyChange={setLampiranBerubah}
            />
            <div className="flex flex-col-reverse gap-2 border-t border-brand-border pt-4 sm:flex-row sm:justify-between">
              <Button
                type="button"
                variant="outline"
                size="lg"
                onClick={() => setLangkah(1)}
                className="w-full gap-1.5 border-brand-border bg-white sm:w-auto"
              >
                <ChevronLeft size={14} /> Kembali
              </Button>
              <Button
                type="button"
                size="lg"
                onClick={() => setLangkah(3)}
                disabled={!lampiranLengkap}
                className="w-full gap-1.5 bg-brand-solid px-5 text-white hover:bg-brand-solid-hover sm:w-auto"
              >
                Lanjut ke Tinjauan <ChevronRight size={14} />
              </Button>
            </div>
          </div>
        )}

        {langkah === 3 && (
          <div className="space-y-4">
            <div className="grid min-w-0 gap-3 lg:grid-cols-2">
              <SummaryGroup icon={<Building2 size={15} />} title="Kegiatan" subtitle="Tempat dokumen dicatat">
                <div className="grid min-w-0 gap-2">
                  <SummaryItem label="Fungsi" value={kegiatan?.fungsi_nama ?? '-'} />
                  <SummaryItem label="Kegiatan" value={kegiatan?.nama ?? '-'} />
                  <SummaryItem label="Komponen" value={komponen?.nama ?? '-'} />
                </div>
              </SummaryGroup>
              <SummaryGroup icon={<FileCheck2 size={15} />} title="Dokumen" subtitle="Nama, tanggal, dan nominal">
                <div className="grid min-w-0 gap-2">
                  <SummaryItem label="Nama Dokumen" value={namaDokumen} />
                  <SummaryItem label="Tanggal Dokumen" value={formatDate(isian.tanggal)} />
                  <SummaryItem label="Nominal Realisasi" value={`Rp ${nominalTeks}`} />
                </div>
              </SummaryGroup>
            </div>
            <SummaryItem label="Keterangan" value={<span className="whitespace-pre-wrap">{keterangan}</span>} />

            <section className="rounded-xl border border-brand-border bg-bg-surface p-3">
              <h3 className="text-xs font-bold text-zinc-950">Lampiran ({lampiranUrls.length})</h3>
              <ul className="mt-2 grid min-w-0 gap-2 sm:grid-cols-2">
                {lampiranUrls.map((item) => (
                  <li key={item.kelengkapan_id} className="flex min-w-0 items-center gap-2.5 rounded-lg border border-brand-border px-3 py-2.5">
                    <CheckCircle2 size={14} className="shrink-0 text-emerald-600" />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-xs font-semibold text-zinc-800">{item.nama}</p>
                      <p className="mt-0.5 truncate text-[10px] text-zinc-500">{extractFilenameFromPath(item.url)}</p>
                    </div>
                  </li>
                ))}
              </ul>
            </section>

            <CatatanLangsungSelesai />

            {galat && (
              <div role="alert" className="flex items-start gap-2 rounded-xl border border-red-100 bg-red-50 p-3 text-xs font-semibold text-error">
                <AlertCircle size={14} className="mt-0.5 shrink-0" />
                {galat}
              </div>
            )}

            <StepperControls
              submitting={menyimpan}
              submitDisabled={menyimpan || !informasiLengkap || !lampiranLengkap}
              onBack={() => setLangkah(2)}
              onSubmit={() => setKonfirmasi(true)}
              submitLabel="Simpan Dokumen"
            />
          </div>
        )}
      </PegawaiPanel>

      <ConfirmDialog
        open={konfirmasi}
        onOpenChange={(open) => { if (!menyimpan) setKonfirmasi(open) }}
        tone="warning"
        title="Simpan dokumen ini?"
        description={`Rp ${nominalTeks} langsung masuk realisasi kegiatan ${kegiatan?.nama ?? ''}, tanpa persetujuan lebih dulu.`}
        confirmLabel="Simpan Dokumen"
        cancelLabel="Periksa Kembali"
        pending={menyimpan}
        onConfirm={simpan}
      />
    </>
  )
}

function CatatanLangsungSelesai() {
  return (
    <div className="flex items-start gap-3 rounded-xl border border-warning-border bg-warning-surface p-3">
      <Info size={16} className="mt-0.5 shrink-0 text-warning-solid" />
      <div className="text-xs leading-relaxed text-zinc-700">
        <p className="font-semibold text-warning-text">Dokumen langsung berstatus Selesai dan nominalnya langsung masuk realisasi.</p>
        <p className="mt-0.5">
          PPK, PPSPM, dan Kepala Sub Bagian Umum dapat mengembalikannya kepada Anda bila ada yang perlu diperbaiki.
        </p>
      </div>
    </div>
  )
}

function BerhasilDisimpan({ dokumen, onTambahLagi }: { dokumen: DokumenTersimpan; onTambahLagi: () => void }) {
  return (
    <div className="flex flex-col items-center py-12 text-center">
      <div className="flex size-20 items-center justify-center rounded-full border border-emerald-200 bg-emerald-50 text-emerald-600">
        <CheckCircle2 size={38} strokeWidth={2.4} />
      </div>
      <h2 className="mt-6 font-headline text-2xl font-extrabold tracking-tight text-zinc-950">Dokumen Ditambahkan</h2>
      <p className="mt-3 max-w-xl text-sm leading-relaxed text-zinc-700">
        <span className="font-bold text-zinc-950">{dokumen.judul}</span> sudah berstatus Selesai dan nominalnya masuk realisasi.
      </p>
      <div className="mt-8 flex w-full flex-col justify-center gap-2 sm:w-auto sm:flex-row">
        <Button
          type="button"
          size="lg"
          onClick={onTambahLagi}
          className="w-full bg-brand-solid text-white hover:bg-brand-solid-hover sm:w-auto"
        >
          Tambah Dokumen Lain
        </Button>
        <Link
          to="/pegawai/dokumen/$id"
          params={{ id: dokumen.id }}
          className="inline-flex h-9 w-full items-center justify-center rounded-lg border border-brand-border bg-white px-4 text-sm font-medium text-zinc-800 hover:bg-bg-sunken sm:w-auto"
        >
          Lihat Detail Dokumen
        </Link>
        <Link
          to={ROUTES.PEGAWAI.ROOT}
          className="inline-flex h-9 w-full items-center justify-center rounded-lg px-4 text-sm font-medium text-zinc-700 hover:bg-bg-sunken sm:w-auto"
        >
          Kembali ke Beranda
        </Link>
      </div>
    </div>
  )
}
