import { useState } from 'react'

import { errorMessage } from '#/components/laporan/tautan-ui'
import { useAppToast } from '#/components/ui/AppToast'
import { useConfirm } from '#/hooks/useConfirm'
import { apiMutation } from '#/lib/api-mutation'
import { TAUTAN_API } from '#/lib/constants/routes'
import { TAUTAN_AKSES, type TautanListItem } from '#/lib/laporan/tautan-shared'

/** Konfirmasi, pencabutan, dan pemberitahuannya. `cabut` menjawab true bila tautannya sudah dicabut. */
export function useCabutTautan() {
  const confirm = useConfirm()
  const { showToast } = useAppToast()
  const [mencabutId, setMencabutId] = useState<string | null>(null)

  async function cabut({ id, judul, akses }: Pick<TautanListItem, 'id' | 'judul' | 'akses'>): Promise<boolean> {
    const isDrive = akses === TAUTAN_AKSES.DRIVE
    const confirmed = await confirm({
      tone: 'destructive',
      title: 'Cabut tautan ini?',
      description: `Tautan "${judul}" tidak akan bisa dibuka lagi, termasuk dari aplikasi lain yang sudah menyimpannya.`
        + (isDrive ? ' Folder tautan ini dihapus dari Google Drive dan email luarnya tidak bisa membuka lagi. Dokumen di arsip kantor tidak ikut dihapus.' : '')
        + ' Tindakan ini tidak dapat dibatalkan.',
      confirmLabel: 'Cabut Tautan',
    })
    if (!confirmed) return false

    setMencabutId(id)
    try {
      await apiMutation(TAUTAN_API.cabut(id))
      showToast({
        title: 'Tautan dicabut',
        description: isDrive ? 'Folder tautan sedang dihapus dari Google Drive. Arsip kantor tidak berubah.' : 'Tautan tidak bisa dibuka lagi.',
        variant: 'success',
      })
      return true
    } catch (error) {
      showToast({ title: 'Gagal', description: errorMessage(error, 'Gagal mencabut tautan'), variant: 'error' })
      return false
    } finally {
      setMencabutId(null)
    }
  }

  return { cabut, mencabutId }
}
