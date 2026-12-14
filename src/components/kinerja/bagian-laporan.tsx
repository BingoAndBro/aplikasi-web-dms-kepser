// Potongan tampilan yang dipakai bersama halaman laporan (Laporan Kinerja, Nominal Realisasi,
// Monitoring Dokumen Tim).
import type { ReactNode } from 'react'
import { createContext, useContext } from 'react'
import { ArrowLeft, ArrowRight, ChevronRight, Clock3, X } from 'lucide-react'

import { Button } from '#/components/ui/button'
import type { LaporanKinerjaRow } from '#/lib/laporan/monitoring-rows'
import { keteranganPorsiKetuaTim } from '#/lib/laporan/porsi-ketua-tim'

export const TABLE_HEAD_CLASS = 'px-6 py-4 text-[11px] font-bold uppercase tracking-[0.08em] text-neutral-500'

// Catatan cakupan di header (D-27): isi halaman berbeda per scope, lihat
// filter di src/routes/api/laporan/kinerja.ts. D-28: kalimat dimusnahkan
// dipertegas bahwa nominalnya tidak lagi dihitung.
export const MONITORING_SCOPE_NOTE =
  'Dokumen material berstatus Selesai dan dokumen tambahan KSBU. Dokumen yang berkasnya sudah dimusnahkan tidak ditampilkan dan nominal realisasinya tidak lagi dihitung.'
// D-29: Laporan Kinerja tetap menampilkan dokumen yang berkasnya dimusnahkan
// dan non-material yang lampirannya dibersihkan (metadata disimpan, lampiran
// sudah dihapus); nominal dokumen dari berkas dimusnahkan tidak dihitung.
export const LAPORAN_KINERJA_SCOPE_NOTE =
  'Dokumen Material berstatus Selesai, Non-Material berstatus Tersimpan, dan dokumen tambahan KSBU. Dokumen yang berkasnya sudah dimusnahkan tetap ditampilkan, tetapi nominal realisasinya tidak lagi dihitung.'
export const ScopeNoteContext = createContext(MONITORING_SCOPE_NOTE)

export type SummaryCardTone = 'neutral' | 'gold' | 'orange' | 'money'

/** Fase 5: consolidates 4 palette clusters that PegawaiDetailCards, FungsiDetailCards,
 * KegiatanDetailCards, and DocumentGroupCards each repeated byte-identical via 5 raw
 * className props — see tema-global plan Fase 5. */
const SUMMARY_CARD_TONE_CLASS: Record<SummaryCardTone, {
  card: string
  label: string
  icon: string
  value?: string
  detail?: string
}> = {
  neutral: {
    card: 'border-brand-border bg-bg-surface',
    label: 'text-brand-text-muted',
    icon: 'border-brand-border-strong text-brand-text-muted',
  },
  gold: {
    card: 'border-warning-border bg-warning-surface',
    label: 'text-[#B77900]',
    icon: 'border-warning-border text-[#B77900]',
  },
  orange: {
    card: 'border-brand-border-strong bg-brand-surface',
    label: 'text-brand-solid-active',
    icon: 'border-brand-gradient-to text-brand-solid',
  },
  money: {
    card: 'border-money-border bg-money-surface shadow-[0_2px_0_rgba(16,185,129,0.18)]',
    label: 'text-money-text',
    icon: 'border-money-icon-border text-money-icon',
    value: 'font-mono text-[24px] text-money-value',
    detail: 'text-money-text',
  },
}

/**
 * Kartu ringkasan bersama (Monitoring Realisasi, Laporan Kinerja, Laporan
 * Kegiatan, Monitoring Dokumen Tim). Bila `onClick` diisi, kartu menjadi
 * tombol filter: ada hover, petunjuk aksi di bawah, dan tampilan aktif.
 */
export function SummaryCard({
  label,
  value,
  detail,
  icon,
  tone,
  onClick,
  active = false,
  actionHint = 'Klik untuk menyaring',
}: {
  label: string
  value: ReactNode
  detail: string
  icon: ReactNode
  tone: SummaryCardTone
  onClick?: () => void
  active?: boolean
  actionHint?: string
}) {
  const t = SUMMARY_CARD_TONE_CLASS[tone]
  const isInteractive = Boolean(onClick)
  const Root = isInteractive ? 'button' : 'div'

  return (
    <Root
      {...(isInteractive ? { type: 'button' as const, onClick, 'aria-pressed': active } : {})}
      className={[
        'group flex min-h-[140px] flex-col justify-between rounded-[22px] border p-5 text-left shadow-sm',
        t.card,
        isInteractive
          ? 'cursor-pointer transition duration-200 ease-out hover:-translate-y-1 hover:border-brand-border-strong hover:shadow-[0_12px_28px_rgba(15,23,42,0.12)] focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-brand-border/70 active:translate-y-0'
          : '',
        active ? '-translate-y-1 border-brand-border-strong ring-4 ring-brand-border/70' : '',
      ].join(' ')}
    >
      <div className="flex items-start justify-between gap-3">
        <p className={['text-[10px] font-black uppercase tracking-[0.14em]', t.label].join(' ')}>{label}</p>
        <span className={['flex size-7 items-center justify-center rounded-full border bg-white/65 shadow-sm shadow-zinc-950/5', t.icon].join(' ')}>
          {icon}
        </span>
      </div>
      <div>
        <p className={['line-clamp-2 font-headline text-[18px] font-extrabold leading-tight tracking-tight text-zinc-950', t.value ?? ''].join(' ')}>{value}</p>
        <p className={['mt-3 text-[10px] font-semibold uppercase tracking-[0.04em] text-zinc-500', t.detail ?? ''].join(' ')}>{detail}</p>
        {isInteractive && (
          <span
            className={[
              'mt-3 flex items-center gap-1 border-t border-zinc-950/10 pt-2.5 text-[11px] font-bold transition-colors',
              active ? 'text-brand-text' : 'text-zinc-500 group-hover:text-brand-text',
            ].join(' ')}
          >
            {active ? (
              <>
                <X size={12} aria-hidden="true" />
                Filter aktif · klik untuk lepas
              </>
            ) : (
              <>
                {actionHint}
                <ArrowRight size={12} className="transition-transform duration-200 group-hover:translate-x-1" aria-hidden="true" />
              </>
            )}
          </span>
        )}
      </div>
    </Root>
  )
}

export function ReportBackHeader({
  title,
  subtitle,
  description,
  onBack,
  backLabel,
}: {
  title: string
  subtitle: string
  description: string
  onBack: () => void
  backLabel: string
}) {
  const scopeNote = useContext(ScopeNoteContext)
  return (
    <section className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
      <div className="flex min-w-0 items-start gap-4">
        <Button
          type="button"
          size="icon-lg"
          variant="ghost"
          className="mt-1 size-10 shrink-0 rounded-xl border border-zinc-200 bg-bg-surface text-zinc-600 shadow-sm hover:border-brand-border-strong hover:bg-brand-surface hover:text-brand-solid"
          onClick={onBack}
          aria-label={backLabel}
        >
          <ArrowLeft size={18} />
        </Button>
        <div className="min-w-0">
          <p className="mb-1 text-xs font-semibold text-zinc-600">{subtitle}</p>
          <h1 className="font-headline text-2xl font-extrabold tracking-tight text-zinc-950 sm:text-[30px]">
            {title}
          </h1>
          <p className="mt-1 max-w-2xl text-sm font-medium leading-6 text-zinc-700">
            {description}
          </p>
        </div>
      </div>
      <div className="max-w-xs rounded-[18px] border border-brand-border bg-bg-surface px-4 py-3 text-xs font-bold text-brand-text shadow-sm">
        {scopeNote}
      </div>
    </section>
  )
}

export function ChevronActionButton({ label }: { label: string }) {
  return (
    <Button
      size="icon-lg"
      variant="ghost"
      className="size-10 rounded-xl border border-zinc-200/80 bg-zinc-50 text-zinc-600 opacity-100 shadow-sm transition hover:border-brand-border-strong hover:bg-brand-surface hover:text-brand-solid hover:shadow-[0_0_0_4px_rgba(251,146,60,0.12)] group-hover:border-brand-border-strong group-hover:bg-brand-surface group-hover:text-brand-solid group-hover:shadow-[0_0_0_4px_rgba(251,146,60,0.12)] [&_svg]:!size-5"
      aria-label={label}
    >
      <ChevronRight strokeWidth={2.35} />
    </Button>
  )
}

export function CountPill({ children }: { children: ReactNode }) {
  return (
    <span className="inline-flex w-fit rounded-md border border-zinc-200 bg-zinc-50 px-2.5 py-1 text-xs font-extrabold text-zinc-700">
      {children}
    </span>
  )
}

export function DateCell({ value, className }: { value: string; className?: string }) {
  return (
    <span className={['inline-flex items-center gap-2 text-sm font-semibold text-zinc-500', className ?? ''].join(' ')}>
      <Clock3 size={16} strokeWidth={1.8} className="shrink-0 text-zinc-500" aria-hidden="true" />
      {value ? formatDate(value) : '-'}
    </span>
  )
}

export function InfoTile({ label, value, className }: { label: string; value: ReactNode; className?: string }) {
  return (
    <div className={['rounded-xl border border-zinc-200/80 bg-bg-surface p-2.5', className ?? ''].join(' ')}>
      <p className="font-semibold text-zinc-500">{label}</p>
      <div className="mt-0.5 text-zinc-900">{value}</div>
    </div>
  )
}

export function detailTotalNominal(rows: LaporanKinerjaRow[]) {
  return ['Akumulasi Seluruh Dokumen', keteranganPorsiKetuaTim(rows)].filter(Boolean).join(' · ')
}

export function formatNullableCurrency(value: number | null) {
  if (value === null) return '-'
  return formatCurrency(value)
}

export function formatCurrency(value: number) {
  if (!value) return '-'
  return new Intl.NumberFormat('id-ID', {
    style: 'currency',
    currency: 'IDR',
    maximumFractionDigits: 0,
  }).format(value)
}

function formatDate(value: string) {
  if (!value) return '-'
  return new Date(value).toLocaleDateString('id-ID', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  })
}
