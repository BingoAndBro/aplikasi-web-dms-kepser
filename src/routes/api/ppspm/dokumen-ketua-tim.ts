import { createFileRoute } from '@tanstack/react-router'
import { ROLES } from '#/lib/constants/roles'
import { buatHandlerDaftarKetuaTim } from '#/lib/dokumen/daftar-ketua-tim'

// GET /api/ppspm/dokumen-ketua-tim?tab=selesai|dikembalikan
export const Route = createFileRoute('/api/ppspm/dokumen-ketua-tim')({
  server: {
    handlers: {
      GET: buatHandlerDaftarKetuaTim(ROLES.PPSPM),
    },
  },
})
