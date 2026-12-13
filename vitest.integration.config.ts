import { defineConfig } from 'vitest/config'

// Tes integrasi (Postgres asli). `vitest.config.ts` mengecualikan folder ini,
// dan filter CLI tidak bisa menembus `exclude`, jadi dipakai config terpisah.
export default defineConfig({
  test: {
    environment: 'node',
    include: ['tests/integration/**/*.test.ts'],
    // Basis data sekali pakai; basis data pengembangan tidak disentuh.
    globalSetup: ['tests/integration/global-setup.ts'],
    // Semua berkas memakai satu basis data. Bergantian, supaya transaksi yang mengosongkan antrean
    // Drive di satu berkas tidak mengganggu tes klaim di berkas lain.
    fileParallelism: false,
  },
})
