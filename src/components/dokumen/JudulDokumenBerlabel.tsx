import { useLayoutEffect, useRef } from 'react'

import { LabelKetuaTim } from '#/components/dokumen/LabelKetuaTim'
import { DOKUMEN_JALUR } from '#/lib/constants/document-status'
import { cn } from '#/lib/utils'

/** Ukuran huruf judul (px), dari normal sampai terkecil yang masih nyaman dibaca. */
const UKURAN_JUDUL = [15, 14, 13, 12] as const

const JUDUL_CLASS =
  'text-[15px] font-semibold tracking-tight text-zinc-950 transition-colors group-hover:text-brand-text'

/**
 * Judul dokumen di sel tabel, dengan label asal di sampingnya. Judul berlabel yang
 * tidak muat dikecilkan hurufnya; bila masih tidak muat, dilipat menjadi dua baris.
 * Lebar kolom tabel tidak ikut berubah.
 */
export function JudulDokumenBerlabel({ judul, jalur, className }: {
  judul: string
  jalur?: string | null
  /** Pembatas baris untuk judul tanpa label, misalnya `line-clamp-2`. */
  className?: string
}) {
  if (jalur !== DOKUMEN_JALUR.KETUA_TIM) return <p className={cn(className, JUDUL_CLASS)}>{judul}</p>
  return (
    <div className="flex min-w-0 items-center gap-2">
      <JudulMenyesuaikan judul={judul} />
      <LabelKetuaTim jalur={jalur} />
    </div>
  )
}

function JudulMenyesuaikan({ judul }: { judul: string }) {
  const ref = useRef<HTMLParagraphElement>(null)

  useLayoutEffect(() => {
    const el = ref.current
    const wadah = el?.parentElement
    if (!el || !wadah) return

    const sesuaikan = () => {
      el.style.whiteSpace = 'nowrap'
      for (const ukuran of UKURAN_JUDUL) {
        el.style.fontSize = `${ukuran}px`
        if (el.scrollWidth <= el.clientWidth) return
      }
      el.style.whiteSpace = 'normal'
    }

    sesuaikan()
    let lebar = wadah.clientWidth
    const pengamat = new ResizeObserver(() => {
      // Hanya lebar yang penting; tinggi berubah karena penyesuaian ini sendiri.
      if (wadah.clientWidth === lebar) return
      lebar = wadah.clientWidth
      sesuaikan()
    })
    pengamat.observe(wadah)
    return () => pengamat.disconnect()
  }, [judul])

  return <p ref={ref} title={judul} className={cn('line-clamp-2 min-w-0', JUDUL_CLASS)}>{judul}</p>
}
