/**
 * Lingkungan contoh untuk mengambil gambar buku panduan: basis data, folder penyimpanan, dan Google
 * Drive tiruan yang terpisah dari data asli. Dijalankan dari folder akar proyek:
 *
 *   npx tsx docs/buku-panduan/skrip/lingkungan.ts
 *
 * Butuh hasil `pnpm build` dan PostgreSQL 16 kosong di PANDUAN_PG_URL. Semua nama orang adalah contoh.
 */
import { spawn } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'

import { eq } from 'drizzle-orm'
import { drizzle } from 'drizzle-orm/node-postgres'
import { Client, Pool } from 'pg'

import { buatKunciRobot, nyalakanGoogleTiruan } from '../../../tests/e2e/google-tiruan'
import { jalankanMigrasi } from '../../../tests/helpers/basis-data-sementara'
import { ALAMAT, KATA_SANDI, KERJA, PENGGUNA, PORT } from './data-contoh'
import { isiData } from './isi-data'

const PG = process.env.PANDUAN_PG_URL ?? 'postgresql://kepser:panduanlokal@127.0.0.1:5544/kepser'
if (!/127\.0\.0\.1:5544\//.test(PG)) throw new Error('Hanya untuk PostgreSQL sekali pakai di port 5544.')

async function kosongkanBasisData() {
  const url = new URL(PG)
  url.pathname = '/postgres'
  const admin = new Client({ connectionString: url.toString() })
  await admin.connect()
  await admin.query('DROP DATABASE IF EXISTS kepser WITH (FORCE)')
  await admin.query('CREATE DATABASE kepser OWNER kepser')
  await admin.end()
}

async function main() {
  const storage = join(KERJA, 'storage')
  if (existsSync(storage)) rmSync(storage, { recursive: true, force: true })
  mkdirSync(storage, { recursive: true })
  await kosongkanBasisData()

  const pool = new Pool({ connectionString: PG })
  pool.on('error', () => {})
  const db = drizzle(pool)
  await jalankanMigrasi(pool)

  const google = await nyalakanGoogleTiruan()
  const kunciToken = randomBytes(32)
  const fileRobot = join(KERJA, 'robot.json')
  writeFileSync(fileRobot, buatKunciRobot())

  const { hashPassword } = await import('../../../src/lib/auth/password')
  const { seedRoles } = await import('../../../src/db/seed/roles')
  const { roles, userRoles, users } = await import('../../../src/db/schema/auth')
  await seedRoles(db as never)
  const peran = await db.select().from(roles)
  const passwordHash = await hashPassword(KATA_SANDI)
  const id: Record<string, string> = {}
  for (const p of PENGGUNA) {
    const [u] = await db.insert(users).values({
      username: p.username, displayName: p.nama, namaLengkap: p.nama, nipNrp: p.nip, departemen: p.fungsi, passwordHash,
    }).returning({ id: users.id })
    id[p.username] = u.id
    for (const r of p.peran) await db.insert(userRoles).values({ userId: u.id, roleId: peran.find(x => x.nama === r)!.id })
  }

  const env: NodeJS.ProcessEnv = {
    ...process.env,
    DATABASE_URL: PG,
    DMS_LOCAL_STORAGE_ROOT: storage,
    DMS_FILE_TOKEN_SECRET: randomBytes(32).toString('hex'),
    DMS_SESSION_COOKIE_SECURE: 'false',
    APP_URL: ALAMAT,
    DMS_PUBLIC_BASE_URL: 'http://192.168.1.10:3000',
    GOOGLE_OAUTH_CLIENT_ID: 'contoh.apps.googleusercontent.com',
    GOOGLE_OAUTH_CLIENT_SECRET: 'contoh',
    DMS_DRIVE_TOKEN_KEY: kunciToken.toString('base64'),
    DMS_DRIVE_ROBOT_KEY_FILE: fileRobot,
    E2E_GOOGLE_URL: google.url,
    HOST: '127.0.0.1',
    PORT: String(PORT),
    TZ: 'Asia/Jakarta',
  }
  const server = spawn(process.execPath, ['--require', resolve('tests/e2e/alihkan-google.cjs'), '.output/server/index.mjs'], { env, stdio: 'inherit' })
  const tutup = async () => { server.kill(); await google.tutup(); await pool.end().catch(() => {}); process.exit(0) }
  process.on('SIGINT', tutup)
  process.on('SIGTERM', tutup)
  for (let i = 0; ; i++) {
    const ok = await fetch(`${ALAMAT}/login`).then(r => r.ok, () => false)
    if (ok) break
    if (i > 60) throw new Error('Server tidak menyala.')
    await new Promise(r => setTimeout(r, 1000))
  }
  await isiData({ db, pool, id, google, kunciToken })
  writeFileSync(join(KERJA, 'siap.json'), JSON.stringify({ pg: PG, google: google.url, id }))
  void eq
  console.log('SIAP', ALAMAT)
}

main().catch((e) => { console.error(e); process.exit(1) })
