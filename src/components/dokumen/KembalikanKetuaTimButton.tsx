import { useState } from 'react'
import { Undo2 } from 'lucide-react'
import { useAppToast } from '#/components/ui/AppToast'
import { Button } from '#/components/ui/button'
import { ConfirmDialog } from '#/components/ui/ConfirmDialog'
import { ApiError, apiMutation } from '#/lib/api-mutation'
import { DOKUMEN_API, type PengembaliKetuaTim } from '#/lib/constants/routes'
import { ALASAN_KEMBALIKAN_PJ_KEGIATAN, PETUNJUK_ALASAN } from '#/lib/dokumen/alasan-cepat'

const CATATAN_MIN = 10
const CATATAN_MAX = 2000

/**
 * Tombol + dialog "Kembalikan Dokumen" untuk dokumen yang ditambahkan PJ Kegiatan.
 * Pemanggil yang memutuskan kapan tombol ini tampil; server tetap memeriksa
 * peran, jalur, status, dan klasifikasinya.
 */
export function KembalikanKetuaTimButton({
  peran,
  dokumenId,
  judul,
  disabled,
  onDikembalikan,
  onKonflik,
}: {
  peran: PengembaliKetuaTim
  dokumenId: string
  judul: string
  disabled?: boolean
  onDikembalikan: () => void
  /** Dokumen sudah diproses orang lain: data di halaman perlu dimuat ulang. */
  onKonflik: () => void
}) {
  const { showToast } = useAppToast()
  const [open, setOpen] = useState(false)
  const [pending, setPending] = useState(false)

  async function kembalikan(catatan: string) {
    if (pending) return
    setPending(true)
    try {
      await apiMutation(DOKUMEN_API.kembalikanKetuaTim(peran, dokumenId), { method: 'POST', body: { catatan } })
    } catch (err) {
      const konflik = err instanceof ApiError && err.status === 409
      showToast({
        title: 'Dokumen gagal dikembalikan',
        description: err instanceof ApiError ? err.message : 'Terjadi kesalahan. Coba lagi.',
        variant: 'error',
      })
      setPending(false)
      if (konflik) {
        setOpen(false)
        onKonflik()
      }
      return
    }

    setPending(false)
    setOpen(false)
    showToast({
      title: 'Dokumen dikembalikan',
      description: 'Dokumen kembali ke PJ Kegiatan untuk diperbaiki.',
      variant: 'success',
    })
    onDikembalikan()
  }

  return (
    <>
      <Button
        type="button"
        size="lg"
        variant="destructive"
        disabled={disabled}
        onClick={() => setOpen(true)}
        className="h-10 w-full gap-2 rounded-xl text-sm font-bold"
      >
        <Undo2 size={15} />
        Kembalikan Dokumen
      </Button>

      <ConfirmDialog
        open={open}
        onOpenChange={setOpen}
        tone="destructive"
        size="md"
        title="Kembalikan dokumen ini?"
        description={`"${judul}" dikembalikan ke PJ Kegiatan yang menambahkannya untuk diperbaiki.`}
        confirmLabel="Kembalikan Dokumen"
        cancelLabel="Batal"
        pending={pending}
        withReason={{
          label: 'Alasan pengembalian',
          placeholder: PETUNJUK_ALASAN,
          suggestions: ALASAN_KEMBALIKAN_PJ_KEGIATAN,
          minLength: CATATAN_MIN,
          maxLength: CATATAN_MAX,
        }}
        onConfirm={(result) => kembalikan((result?.reason ?? '').trim())}
      >
        <ul className="list-disc space-y-1 rounded-xl bg-warning-surface py-3 pr-4 pl-8 text-xs font-medium leading-relaxed text-zinc-700">
          <li>Apa pun alasannya, nominal dokumen ini tidak dihitung di realisasi sampai dikirim ulang.</li>
          <li>Setelah dikirim ulang, dokumen langsung berstatus Selesai lagi.</li>
        </ul>
      </ConfirmDialog>
    </>
  )
}
