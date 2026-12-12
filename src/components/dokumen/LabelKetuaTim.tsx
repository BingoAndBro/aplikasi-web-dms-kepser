import { Badge } from '#/components/ui/badge'
import { DOKUMEN_JALUR } from '#/lib/constants/document-status'

/** Penanda asal dokumen: ditambahkan Ketua Tim tanpa alur persetujuan. Kosong untuk jalur pengajuan. */
export function LabelKetuaTim({ jalur, className }: { jalur?: string | null; className?: string }) {
  if (jalur !== DOKUMEN_JALUR.KETUA_TIM) return null
  return <Badge variant="outline" className={className}>Ditambahkan Ketua Tim</Badge>
}
