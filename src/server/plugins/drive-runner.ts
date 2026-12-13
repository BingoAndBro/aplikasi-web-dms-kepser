import { definePlugin } from 'nitro'

import { triggerDriveRunner } from '#/lib/google-drive/runner'

// Dijalankan Nitro sekali saat server menyala: antrean Google Drive yang tertinggal diproses, dan
// pemeriksaan harian yang jadwalnya terlewat selama server mati langsung dikerjakan. Tanpa env
// Google atau tanpa akun terhubung, tidak ada yang terjadi.
export default definePlugin(() => {
  triggerDriveRunner()
})
