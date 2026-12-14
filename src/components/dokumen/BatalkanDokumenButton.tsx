import { useState } from 'react'
import { Ban } from 'lucide-react'
import { useAppToast } from '#/components/ui/AppToast'
import { Button } from '#/components/ui/button'
import { ConfirmDialog } from '#/components/ui/ConfirmDialog'
import { ApiError, apiMutation } from '#/lib/api-mutation'
import { DOKUMEN_API } from '#/lib/constants/routes'

const ALASAN_MIN = 10
const ALASAN_MAX = 2000

/**
 * Tombol + dialog "Batalkan Dokumen" untuk pembuat dokumen material yang sedang
 * dikembalikan kepadanya. Pemanggil yang memutuskan kapan tombol ini tampil;
 * server tetap memeriksa pembuat dan statusnya.
 */
export function BatalkanDokumenButton({
  dokumenId,
  judul,
  onDibatalkan,
}: {
  dokumenId: string
  judul: string
  onDibatalkan: () => void
}) {
  const { showToast } = useAppToast()
  const [open, setOpen] = useState(false)
  const [pending, setPending] = useState(false)

  async function batalkan(alasan: string) {
    if (pending) return
    setPending(true)
    try {
      await apiMutation(DOKUMEN_API.batalkan(dokumenId), { method: 'POST', body: { alasan } })
    } catch (err) {
      showToast({
        title: 'Dokumen gagal dibatalkan',
        description: err instanceof ApiError ? err.message : 'Terjadi kesalahan. Coba lagi.',
        variant: 'error',
      })
      setPending(false)
      return
    }

    setPending(false)
    setOpen(false)
    showToast({
      title: 'Dokumen dibatalkan',
      description: 'File lampirannya sudah dihapus. Data dokumen tetap bisa dilihat di Dokumen Diajukan.',
      variant: 'success',
    })
    onDibatalkan()
  }

  return (
    <>
      <Button
        type="button"
        size="lg"
        variant="destructive"
        onClick={() => setOpen(true)}
        className="h-10 w-full border-danger-border bg-danger-surface hover:bg-rose-100 gap-2 rounded-xl text-sm font-bold"
      >
        <Ban size={15} />
        Batalkan Dokumen
      </Button>

      <ConfirmDialog
        open={open}
        onOpenChange={setOpen}
        tone="destructive"
        size="md"
        title="Batalkan dokumen ini?"
        description={`"${judul}" akan ditandai Dibatalkan dan tidak bisa diajukan lagi.`}
        confirmLabel="Batalkan Dokumen"
        cancelLabel="Kembali"
        pending={pending}
        withReason={{
          label: 'Alasan pembatalan',
          placeholder: 'Contoh: salah memilih kegiatan, akan diajukan ulang sebagai dokumen baru.',
          minLength: ALASAN_MIN,
          maxLength: ALASAN_MAX,
        }}
        onConfirm={(result) => batalkan((result?.reason ?? '').trim())}
      >
        <ul className="list-disc space-y-1 rounded-xl bg-warning-surface py-3 pr-4 pl-8 text-xs font-medium leading-relaxed text-zinc-700">
          <li>Semua file lampiran dihapus permanen. Yang tersisa hanya data dan riwayat dokumen.</li>
          <li>Pembatalan bersifat final dan tidak bisa diurungkan.</li>
          <li>Perubahan di halaman ini yang belum diajukan ulang tidak disimpan.</li>
          <li>Jika dokumen fisik sudah diserahkan, ambil kembali dari pejabat terkait.</li>
        </ul>
      </ConfirmDialog>
    </>
  )
}
