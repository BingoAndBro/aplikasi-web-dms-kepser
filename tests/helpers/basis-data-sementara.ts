/**
 * Basis data sekali pakai untuk tes integrasi dan E2E terisolasi.
 *
 * Alamat server PostgreSQL dibaca dari DATABASE_URL di `.env.migration`, hanya
 * untuk server lokal, dan tidak pernah dicetak. Basis data pengembangan tidak
 * disentuh: yang dibuat dan dihapus hanya basis data bernama `dms_kepser_<awalan>_<waktu>`.
 */
import { randomBytes } from 'node:crypto'
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { parseEnv } from 'node:util'

import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres'
import { migrate } from 'drizzle-orm/node-postgres/migrator'
import { Client, Pool } from 'pg'

const FOLDER_MIGRASI = './drizzle'

function alamatServerLokal(): URL {
  const { DATABASE_URL } = parseEnv(readFileSync('.env.migration', 'utf8'))
  const url = new URL(DATABASE_URL ?? '')
  if (!['localhost', '127.0.0.1'].includes(url.hostname)) {
    throw new Error('Basis data sementara hanya boleh dibuat di PostgreSQL lokal.')
  }
  return url
}

function alamatLain(asal: URL, namaDatabase: string): string {
  const url = new URL(asal)
  url.pathname = `/${namaDatabase}`
  return url.toString()
}

async function jalankanSebagaiAdmin(asal: URL, perintah: string): Promise<void> {
  const client = new Client({ connectionString: alamatLain(asal, 'postgres') })
  await client.connect()
  try {
    await client.query(perintah)
  } finally {
    await client.end()
  }
}

export type BasisDataSementara = { nama: string; url: string; hapus: () => Promise<void> }

/** `awalan` hanya huruf kecil, mis. `int` atau `e2e`. Basis datanya masih kosong. */
export async function buatBasisDataSementara(awalan: string): Promise<BasisDataSementara> {
  if (!/^[a-z0-9]+$/.test(awalan)) throw new Error('Awalan basis data sementara tidak sah.')
  const asal = alamatServerLokal()
  const nama = `dms_kepser_${awalan}_${Date.now()}_${randomBytes(3).toString('hex')}`
  await jalankanSebagaiAdmin(asal, `CREATE DATABASE ${nama}`)
  return {
    nama,
    url: alamatLain(asal, nama),
    hapus: () => jalankanSebagaiAdmin(asal, `DROP DATABASE IF EXISTS ${nama} WITH (FORCE)`),
  }
}

/**
 * Skema awal lalu migrasi. `sampai` (mis. 26) berhenti di migrasi bernomor itu,
 * untuk menguji migrasi berikutnya dari basis data yang sudah berisi.
 */
export async function jalankanMigrasi(pool: Pool, { sampai }: { sampai?: number } = {}): Promise<void> {
  // Skema dibuat skrip awal Docker, bukan migrasi.
  await pool.query(readFileSync('infra/docker/postgres/init/001-create-schemas.sql', 'utf8'))
  if (sampai === undefined) {
    await migrate(drizzle(pool), { migrationsFolder: FOLDER_MIGRASI })
    return
  }

  const folder = mkdtempSync(join(tmpdir(), 'dms-migrasi-'))
  try {
    cpSync(FOLDER_MIGRASI, folder, { recursive: true })
    const jurnal = join(folder, 'meta', '_journal.json')
    const isi = JSON.parse(readFileSync(jurnal, 'utf8')) as { entries: { idx: number }[] }
    isi.entries = isi.entries.filter(entry => entry.idx <= sampai)
    writeFileSync(jurnal, JSON.stringify(isi))
    await migrate(drizzle(pool), { migrationsFolder: folder })
  } finally {
    rmSync(folder, { recursive: true, force: true })
  }
}

export type DataDasar = { kegiatanId: string; komponenId: string; idPengguna: Record<string, string> }

/** Peran, data master minimal, dan pengguna. Semua pengguna memakai `passwordHash` yang sama. */
export async function isiDataDasar(
  db: NodePgDatabase,
  { pengguna, passwordHash }: { pengguna: readonly (readonly [username: string, peran: string])[]; passwordHash: string },
): Promise<DataDasar> {
  const { seedRoles } = await import('../../src/db/seed/roles')
  const { seedMasterData } = await import('../../src/db/seed/master-data')
  const { roles, userRoles, users } = await import('../../src/db/schema/auth')

  await seedRoles(db as never)
  const { kegiatanId, komponenId } = await seedMasterData(db as never)

  const daftarPeran = await db.select({ id: roles.id, nama: roles.nama }).from(roles)
  const idPengguna: Record<string, string> = {}
  for (const [username, peran] of pengguna) {
    const [user] = await db.insert(users)
      .values({ username, displayName: username, passwordHash })
      .returning({ id: users.id })
    idPengguna[username] = user.id
    await db.insert(userRoles).values({
      userId: user.id,
      roleId: daftarPeran.find(row => row.nama === peran)!.id,
    })
  }
  return { kegiatanId, komponenId, idPengguna }
}
