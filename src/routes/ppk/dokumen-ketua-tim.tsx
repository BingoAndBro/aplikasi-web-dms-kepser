import { createFileRoute } from '@tanstack/react-router'
import { z } from 'zod'
import { DaftarDokumenKetuaTim } from '#/components/workflow/DaftarDokumenKetuaTim'

export const Route = createFileRoute('/ppk/dokumen-ketua-tim')({
  validateSearch: z.object({
    tab: z.enum(['selesai', 'dikembalikan']).optional().catch(undefined),
  }),
  component: PpkDokumenKetuaTimPage,
})

function PpkDokumenKetuaTimPage() {
  const { tab = 'selesai' } = Route.useSearch()
  const navigate = Route.useNavigate()

  return (
    <DaftarDokumenKetuaTim
      peran="ppk"
      tab={tab}
      onTabChange={(baru) => navigate({ search: { tab: baru === 'selesai' ? undefined : baru }, replace: true })}
    />
  )
}
