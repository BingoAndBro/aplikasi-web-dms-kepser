import { createFileRoute } from '@tanstack/react-router'

import { handleTautanZipDownload, handleTautanZipPost } from '#/lib/laporan/tautan'

// "Unduh Semua (ZIP)" di halaman tautan. Tautan PUBLIK boleh dipanggil tanpa sesi
// (pembuatan tiketnya dibatasi per tautan di service).
export const Route = createFileRoute('/api/tautan/$token/export-zip')({
  ssr: false,
  server: {
    handlers: {
      POST: ({ request, params }: { request: Request; params: Record<string, string> }) =>
        handleTautanZipPost(request, params.token),
      GET: ({ request, params }: { request: Request; params: Record<string, string> }) =>
        handleTautanZipDownload(request, params.token),
    },
  },
})
