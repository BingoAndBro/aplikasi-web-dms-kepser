/**
 * Menjalankan E2E alur PJ Kegiatan di lingkungan sekali pakai:
 *
 *   npx tsx tests/e2e/jalankan-terisolasi.ts
 *
 * Basis data baru (`dms_kepser_e2e_<waktu>`), folder penyimpanan sementara, dan
 * server sendiri di port 3100 dibuat untuk satu kali jalan, lalu dihapus lagi.
 * Basis data pengembangan dan folder storage yang asli tidak disentuh.
 * Alamat server PostgreSQL diambil dari DATABASE_URL di `.env.migration`.
 */
import { spawn, type ChildProcess } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { request } from 'node:https'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { chromium } from '@playwright/test'
import { drizzle } from 'drizzle-orm/node-postgres'
import { migrate } from 'drizzle-orm/node-postgres/migrator'
import { Client, Pool } from 'pg'

const PORT = 3100
const BASE_URL = `https://127.0.0.1:${PORT}`
const SPEC = 'tests/e2e/ketua-tim-flow.spec.ts'
const TUNGGU_SERVER_MS = 120_000

function alamatDatabase(): URL {
  process.loadEnvFile('.env.migration')
  const url = new URL(process.env.DATABASE_URL ?? '')
  if (!['localhost', '127.0.0.1'].includes(url.hostname)) {
    throw new Error('E2E terisolasi hanya boleh memakai PostgreSQL lokal.')
  }
  return url
}

function alamatLain(asal: URL, namaDatabase: string): string {
  const url = new URL(asal)
  url.pathname = `/${namaDatabase}`
  return url.toString()
}

async function jalankanSebagaiAdmin(asal: URL, perintah: string) {
  const client = new Client({ connectionString: alamatLain(asal, 'postgres') })
  await client.connect()
  try {
    await client.query(perintah)
  } finally {
    await client.end()
  }
}

async function isiData(databaseUrl: string, kataSandi: string) {
  const { hashPassword } = await import('../../src/lib/auth/password')
  const { seedRoles } = await import('../../src/db/seed/roles')
  const { seedMasterData } = await import('../../src/db/seed/master-data')
  const { SEED_MASTER_IDS } = await import('../../src/db/seed/constants')
  const { roles, userRoles, users } = await import('../../src/db/schema/auth')
  const { dokumenTransaksi } = await import('../../src/db/schema/dokumen')
  const { ketuaTimAssignments } = await import('../../src/db/schema/master')

  const pool = new Pool({ connectionString: databaseUrl })
  try {
    const db = drizzle(pool)
    // Skema dibuat skrip awal Docker, bukan migrasi.
    await pool.query(readFileSync('infra/docker/postgres/init/001-create-schemas.sql', 'utf8'))
    await migrate(db, { migrationsFolder: './drizzle' })
    await seedRoles(db as never)
    const { kegiatanId, komponenId } = await seedMasterData(db as never)

    const passwordHash = await hashPassword(kataSandi)
    const daftarPeran = await db.select({ id: roles.id, nama: roles.nama }).from(roles)
    const idPengguna: Record<string, string> = {}
    for (const [username, peran] of [
      ['e2e.ketua', 'PEGAWAI'],
      ['e2e.pegawai', 'PEGAWAI'],
      ['e2e.ppk', 'PPK'],
      ['e2e.kasubag', 'KEPALA_SUB_BAGIAN_UMUM'],
    ] as const) {
      const [user] = await db.insert(users)
        .values({ username, displayName: username, passwordHash })
        .returning({ id: users.id })
      idPengguna[username] = user.id
      await db.insert(userRoles).values({
        userId: user.id,
        roleId: daftarPeran.find(row => row.nama === peran)!.id,
      })
    }

    await db.insert(ketuaTimAssignments).values({
      userId: idPengguna['e2e.ketua'],
      kegiatanId,
      createdBy: idPengguna['e2e.kasubag'],
    })

    // Bahan skenario pembatalan: pengajuan biasa yang sudah menunggu PPK.
    await db.insert(dokumenTransaksi).values({
      judul: 'E2E Salah Ajuan',
      fungsiId: SEED_MASTER_IDS.fungsi,
      kegiatanJenisId: kegiatanId,
      komponenId,
      jenisPermintaanId: SEED_MASTER_IDS.jenisPermintaan,
      kategoriPermintaanId: SEED_MASTER_IDS.kategoriPermintaan,
      detailPermintaanId: SEED_MASTER_IDS.detailPermintaan,
      status: 'IN_PPK_VALIDATION',
      currentStep: 'PPK',
      tahun: 2026,
      tanggal: '2026-12-01',
      nominalRealisasi: '500000',
      createdBy: idPengguna['e2e.pegawai'],
    })
  } finally {
    await pool.end()
  }
}

function serverMenjawab(): Promise<boolean> {
  return new Promise((resolve) => {
    // Sertifikat pengembangan ditandatangani sendiri; hanya untuk 127.0.0.1.
    const req = request(`${BASE_URL}/login`, { rejectUnauthorized: false, timeout: 60_000 }, (res) => {
      res.resume()
      resolve(res.statusCode === 200)
    })
    req.on('error', () => resolve(false))
    req.on('timeout', () => { req.destroy(); resolve(false) })
    req.end()
  })
}

async function tungguServer(server: ChildProcess) {
  const batas = Date.now() + TUNGGU_SERVER_MS
  while (Date.now() < batas) {
    if (server.exitCode !== null) throw new Error(`Server berhenti lebih dulu. Apakah port ${PORT} sedang dipakai?`)
    if (await serverMenjawab()) return
    await new Promise(resolve => setTimeout(resolve, 1000))
  }
  throw new Error('Server tidak siap dalam 2 menit.')
}

async function main(): Promise<number> {
  if (await serverMenjawab()) throw new Error(`Port ${PORT} sedang dipakai server lain.`)

  const asal = alamatDatabase()
  const namaDatabase = `dms_kepser_e2e_${Date.now()}`
  const databaseUrl = alamatLain(asal, namaDatabase)
  const storageRoot = mkdtempSync(join(tmpdir(), 'dms-e2e-'))
  const kataSandi = `E2e-${randomBytes(12).toString('hex')}`
  let server: ChildProcess | undefined
  let databaseDibuat = false

  try {
    await jalankanSebagaiAdmin(asal, `CREATE DATABASE ${namaDatabase}`)
    databaseDibuat = true
    console.log(`Basis data sementara: ${namaDatabase}`)
    await isiData(databaseUrl, kataSandi)

    const env: NodeJS.ProcessEnv = {
      ...process.env,
      DATABASE_URL: databaseUrl,
      DMS_LOCAL_STORAGE_ROOT: storageRoot,
      DMS_FILE_TOKEN_SECRET: randomBytes(32).toString('hex'),
      DMS_SESSION_COOKIE_SECURE: 'false',
      APP_URL: BASE_URL,
      // Dikosongkan supaya `.env` tidak mengisinya: E2E ini tidak boleh memanggil Google.
      GOOGLE_OAUTH_CLIENT_ID: '',
      GOOGLE_OAUTH_CLIENT_SECRET: '',
      DMS_DRIVE_TOKEN_KEY: '',
      HOST: '127.0.0.1',
      PORT: String(PORT),
    }

    server = spawn(
      process.execPath,
      ['node_modules/vite/bin/vite.js', 'dev', '--port', String(PORT), '--strictPort', '--host', '127.0.0.1'],
      { env, stdio: ['ignore', 'ignore', 'inherit'] },
    )
    await tungguServer(server)

    return await new Promise<number>((resolve, reject) => {
      const tes = spawn(process.execPath, ['node_modules/@playwright/test/cli.js', 'test', SPEC, '--reporter=list'], {
        env: {
          ...env,
          PLAYWRIGHT_BASE_URL: BASE_URL,
          E2E_DATABASE_URL: databaseUrl,
          E2E_STORAGE_ROOT: storageRoot,
          E2E_KATA_SANDI: kataSandi,
          // Tanpa unduhan Chromium milik Playwright, pakai Google Chrome yang terpasang.
          E2E_CHANNEL: existsSync(chromium.executablePath()) ? '' : 'chrome',
        },
        stdio: 'inherit',
      })
      tes.on('error', reject)
      tes.on('exit', code => resolve(code ?? 1))
    })
  } finally {
    if (server && server.exitCode === null) {
      const berhenti = new Promise(resolve => server!.once('exit', resolve))
      server.kill()
      await berhenti
    }
    if (databaseDibuat) await jalankanSebagaiAdmin(asal, `DROP DATABASE ${namaDatabase} WITH (FORCE)`)
    rmSync(storageRoot, { recursive: true, force: true })
    console.log('Server, basis data, dan folder sementara sudah dihapus.')
  }
}

main()
  .then((code) => { process.exitCode = code })
  .catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : error)
    process.exitCode = 1
  })
