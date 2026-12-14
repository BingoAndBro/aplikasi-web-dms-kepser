/** Bagian yang dipakai bersama dialog Bagikan Tautan dan Riwayat Tautan. */
import { useEffect, useRef, useState } from 'react'
import { Check, Copy, ExternalLink } from 'lucide-react'

import {
  ACTION_BUTTON_ICON_CLASS,
  COMPACT_ACTION_BUTTON_CLASS,
  DIALOG_INPUT_CLASS,
  DIALOG_SECONDARY_BUTTON_CLASS,
} from '#/components/laporan/actionButtonStyles'
import { useAppToast } from '#/components/ui/AppToast'
import { Button } from '#/components/ui/button'
import { Input } from '#/components/ui/input'
import { ApiError } from '#/lib/api-client'
import { copyTextToClipboard } from '#/lib/clipboard'

export const CATATAN_KUNING_CLASS = 'rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs font-semibold leading-5 text-amber-900'
export const CATATAN_MERAH_CLASS = 'rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm font-semibold text-red-700'
export const JUDUL_BAGIAN_CLASS = 'text-[11px] font-black uppercase tracking-[0.14em] text-zinc-500'

export const currentOrigin = (): string => (typeof window === 'undefined' ? '' : window.location.origin)

export function errorMessage(error: unknown, fallback: string): string {
  if (error instanceof ApiError) {
    const payload = error.payload
    if (payload && typeof payload === 'object' && 'error' in payload && typeof payload.error === 'string') {
      return payload.error
    }
  }
  return error instanceof Error && error.message ? error.message : fallback
}

/** Input URL read-only + Salin + Buka. Bila penyalinan gagal, teks dipilih agar bisa Ctrl+C. */
export function TautanUrlField({
  url,
  compact = false,
  copyLabel = 'Salin',
  openLabel = 'Buka',
  ariaLabel = 'Alamat tautan',
}: {
  url: string
  compact?: boolean
  copyLabel?: string
  openLabel?: string
  ariaLabel?: string
}) {
  const { showToast } = useAppToast()
  const inputRef = useRef<HTMLInputElement>(null)
  const [copied, setCopied] = useState(false)

  useEffect(() => {
    if (!copied) return
    const timeout = setTimeout(() => setCopied(false), 2000)
    return () => clearTimeout(timeout)
  }, [copied])

  async function handleCopy() {
    const ok = await copyTextToClipboard(url, { container: inputRef.current?.parentElement })
    if (ok) {
      setCopied(true)
      showToast({ title: 'Tersalin', description: 'Tautan disalin ke clipboard.', variant: 'success' })
      return
    }

    inputRef.current?.focus()
    inputRef.current?.select()
    showToast({ title: 'Salin manual', description: 'Tautan sudah dipilih — tekan Ctrl+C untuk menyalin.', variant: 'warning' })
  }

  return (
    <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
      <Input
        ref={inputRef}
        readOnly
        value={url}
        aria-label={ariaLabel}
        onFocus={(event) => event.currentTarget.select()}
        className={`${DIALOG_INPUT_CLASS} min-w-0 bg-brand-surface/40 sm:flex-1 font-mono text-xs ${compact ? 'h-9' : 'h-10'}`}
      />
      <div className="flex shrink-0 gap-2">
        <Button
          type="button"
          variant="outline"
          className={`${DIALOG_SECONDARY_BUTTON_CLASS} ${compact ? COMPACT_ACTION_BUTTON_CLASS : ''}`}
          onClick={() => { void handleCopy() }}
        >
          {copied ? <Check size={14} className="text-emerald-600" /> : <Copy size={14} className={ACTION_BUTTON_ICON_CLASS} />}
          {copied ? 'Tersalin' : copyLabel}
        </Button>
        <Button
          type="button"
          variant="outline"
          className={`${DIALOG_SECONDARY_BUTTON_CLASS} ${compact ? COMPACT_ACTION_BUTTON_CLASS : ''}`}
          onClick={() => window.open(url, '_blank', 'noopener,noreferrer')}
        >
          <ExternalLink size={14} className={ACTION_BUTTON_ICON_CLASS} />
          {openLabel}
        </Button>
      </div>
    </div>
  )
}
