// Saringan "Semua kegiatan / Kegiatan yang saya pimpin" di Laporan Kinerja, hanya untuk PJ Kegiatan.
// Penyaringannya dikerjakan server (`kegiatan=saya`).
const PILIHAN = [
  { saya: false, label: 'Semua kegiatan' },
  { saya: true, label: 'Kegiatan yang saya pimpin' },
] as const

export function SaringanKegiatan({ saya, onChange }: { saya: boolean; onChange: (saya: boolean) => void }) {
  return (
    <div role="group" aria-label="Saring kegiatan" className="inline-flex max-w-full rounded-[10px] border border-zinc-200/80 bg-zinc-50 p-0.5">
      {PILIHAN.map(pilihan => (
        <button
          key={pilihan.label}
          type="button"
          aria-pressed={pilihan.saya === saya}
          onClick={() => onChange(pilihan.saya)}
          className={[
            'min-h-9 rounded-[7px] px-3 py-1.5 text-[13px] font-semibold outline-none transition focus-visible:ring-4 focus-visible:ring-brand-border/60',
            pilihan.saya === saya ? 'bg-white text-brand-text shadow-sm' : 'text-zinc-500 hover:text-zinc-800',
          ].join(' ')}
        >
          {pilihan.label}
        </button>
      ))}
    </div>
  )
}
