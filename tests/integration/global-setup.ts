/**
 * `pnpm test:integration`: satu basis data sekali pakai untuk seluruh jalan, lalu
 * dihapus. Basis data pengembangan, `.env`, folder storage asli, dan Google Drive
 * tidak dipakai.
 */
import { randomBytes } from 'node:crypto'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { drizzle } from 'drizzle-orm/node-postgres'
import { Pool } from 'pg'

import { buatBasisDataSementara, isiDataDasar, jalankanMigrasi } from '../helpers/basis-data-sementara'

export default async function setup() {
  const basisData = await buatBasisDataSementara('int')
  const storageRoot = mkdtempSync(join(tmpdir(), 'dms-int-'))
  const bongkar = async () => {
    await basisData.hapus()
    rmSync(storageRoot, { recursive: true, force: true })
  }

  try {
    const pool = new Pool({ connectionString: basisData.url })
    try {
      await jalankanMigrasi(pool)
      await isiDataDasar(drizzle(pool), {
        // Tes integrasi tidak login, jadi hash-nya sengaja tidak cocok dengan kata sandi apa pun.
        passwordHash: 'tidak-dipakai',
        pengguna: [['int.pegawai', 'PEGAWAI'], ['int.ppk', 'PPK']],
      })
    } finally {
      await pool.end()
    }
  } catch (error) {
    await bongkar()
    throw error
  }

  // Diwarisi proses tes. Env yang sudah terisi tidak ditimpa `process.loadEnvFile('.env')`.
  Object.assign(process.env, {
    DATABASE_URL: basisData.url,
    DMS_LOCAL_STORAGE_ROOT: storageRoot,
    DMS_FILE_TOKEN_SECRET: randomBytes(32).toString('hex'),
    GOOGLE_OAUTH_CLIENT_ID: '',
    GOOGLE_OAUTH_CLIENT_SECRET: '',
    DMS_DRIVE_TOKEN_KEY: '',
  })
  console.log(`Basis data sementara: ${basisData.nama}`)
  return bongkar
}
