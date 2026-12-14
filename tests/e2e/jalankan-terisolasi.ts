/**
 * Menjalankan E2E di lingkungan sekali pakai:
 *
 *   npx tsx tests/e2e/jalankan-terisolasi.ts                  semua alur
 *   npx tsx tests/e2e/jalankan-terisolasi.ts pj-kegiatan      alur PJ Kegiatan saja
 *   npx tsx tests/e2e/jalankan-terisolasi.ts arsip-drive      alur arsip Google Drive saja
 *   npx tsx tests/e2e/jalankan-terisolasi.ts tautan-berkas    alur tautan satu berkas saja
 *
 * Tiap alur mendapat basis data baru (`dms_kepser_e2e_<waktu>`), folder penyimpanan sementara, dan
 * server sendiri di port 3100, lalu semuanya dihapus lagi. Basis data pengembangan dan folder storage
 * yang asli tidak disentuh. Google Drive memakai tiruan (`google-tiruan.ts`).
 * Alamat server PostgreSQL diambil dari DATABASE_URL di `.env.migration`.
 */
import { spawn } from 'node:child_process'
import { randomBytes, randomUUID } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'

import { chromium } from '@playwright/test'
import { drizzle } from 'drizzle-orm/node-postgres'
import { Pool } from 'pg'

import { buatBasisDataSementara, isiDataDasar, jalankanMigrasi } from '../helpers/basis-data-sementara'
import { buatKunciRobot, nyalakanGoogleTiruan } from './google-tiruan'
import { envServer, nyalakanServer } from './server-sementara'

const PORT = 3100

type Google = Awaited<ReturnType<typeof nyalakanGoogleTiruan>> & { kunci: Buffer; kunciRobot: string }
type Bahan = { databaseUrl: string; storageRoot: string; kataSandi: string; google?: Google }
type Alur = { spec: string; pakaiGoogle?: boolean; isiData: (bahan: Bahan) => Promise<void> }

const ALUR: Record<string, Alur> = {
  'pj-kegiatan': { spec: 'tests/e2e/ketua-tim-flow.spec.ts', isiData: isiAlurPjKegiatan },
  'arsip-drive': { spec: 'tests/e2e/arsip-drive-flow.spec.ts', isiData: isiAlurArsipDrive, pakaiGoogle: true },
  'tautan-berkas': { spec: 'tests/e2e/tautan-berkas-flow.spec.ts', isiData: isiAlurArsipDrive, pakaiGoogle: true },
}

async function isiAlurPjKegiatan({ databaseUrl, kataSandi }: Bahan) {
  const { hashPassword } = await import('../../src/lib/auth/password')
  const { SEED_MASTER_IDS } = await import('../../src/db/seed/constants')
  const { dokumenTransaksi } = await import('../../src/db/schema/dokumen')
  const { ketuaTimAssignments } = await import('../../src/db/schema/master')

  const pool = new Pool({ connectionString: databaseUrl })
  try {
    const db = drizzle(pool)
    await jalankanMigrasi(pool)
    const { kegiatanId, komponenId, idPengguna } = await isiDataDasar(db, {
      passwordHash: await hashPassword(kataSandi),
      pengguna: [
        ['e2e.ketua', 'PEGAWAI'],
        ['e2e.pegawai', 'PEGAWAI'],
        ['e2e.ppk', 'PPK'],
        ['e2e.kasubag', 'KEPALA_SUB_BAGIAN_UMUM'],
      ],
    })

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

/** Dua dokumen selesai milik satu pegawai, dan akun Drive yang sudah terhubung. */
async function isiAlurArsipDrive({ databaseUrl, storageRoot, kataSandi, google }: Bahan) {
  const { hashPassword } = await import('../../src/lib/auth/password')
  const { encryptRefreshToken } = await import('../../src/lib/google-drive/token-crypto')
  const { SEED_MASTER_IDS } = await import('../../src/db/seed/constants')
  const { dokumenTransaksi } = await import('../../src/db/schema/dokumen')
  const { driveFolder, googleDriveAkun } = await import('../../src/db/schema/app')

  const pool = new Pool({ connectionString: databaseUrl })
  try {
    const db = drizzle(pool)
    await jalankanMigrasi(pool)
    const { kegiatanId, komponenId, idPengguna } = await isiDataDasar(db, {
      passwordHash: await hashPassword(kataSandi),
      pengguna: [['e2e.pegawai', 'PEGAWAI'], ['e2e.admin', 'ADMIN'], ['e2e.kasubag', 'KEPALA_SUB_BAGIAN_UMUM']],
    })
    const pembuat = idPengguna['e2e.pegawai']
    for (const nama of ['Budi', 'Sari']) {
      const url = `${pembuat}/${randomUUID()}/${randomUUID()}.pdf`
      const tujuan = join(storageRoot, ...url.split('/'))
      mkdirSync(dirname(tujuan), { recursive: true })
      writeFileSync(tujuan, `isi ${nama}`)
      await db.insert(dokumenTransaksi).values({
        judul: `E2E Translok ${nama}`,
        fungsiId: SEED_MASTER_IDS.fungsi,
        kegiatanJenisId: kegiatanId,
        komponenId,
        jenisPermintaanId: SEED_MASTER_IDS.jenisPermintaan,
        kategoriPermintaanId: SEED_MASTER_IDS.kategoriPermintaan,
        detailPermintaanId: SEED_MASTER_IDS.detailPermintaan,
        status: 'COMPLETED',
        tahun: 2026,
        tanggal: '2026-12-01',
        nominalRealisasi: '500000',
        createdBy: pembuat,
        lampiranUrls: [{ nama: `Kuitansi ${nama}.pdf`, url, kelengkapan_id: randomUUID(), uploaded_at: new Date().toISOString() }],
      })
    }

    // Keadaan sesudah ADMIN menekan Hubungkan; login Google-nya tidak ikut ditiru.
    const [akun] = await db.insert(googleDriveAkun).values({
      email: 'arsip.kantor@gmail.com',
      status: 'AKTIF',
      dihubungkanOleh: idPengguna['e2e.admin'],
      refreshTokenEnc: encryptRefreshToken('tiruan', google!.kunci),
    }).returning({ id: googleDriveAkun.id })
    const akar = await google!.drive.createFolder({ name: 'DMS Kepser', appProperties: {} })
    await db.insert(driveFolder).values({
      akunId: akun.id, kunci: 'AKAR', nama: 'DMS Kepser', driveId: akar.id, url: `https://drive.google.com/drive/folders/${akar.id}`,
    })
  } finally {
    await pool.end()
  }
}

async function jalankan({ spec, isiData, pakaiGoogle }: Alur): Promise<number> {
  const basisData = await buatBasisDataSementara('e2e')
  const storageRoot = mkdtempSync(join(tmpdir(), 'dms-e2e-'))
  const folderKunci = mkdtempSync(join(tmpdir(), 'dms-e2e-kunci-'))
  const kataSandi = `E2e-${randomBytes(12).toString('hex')}`
  const google = pakaiGoogle ? { ...await nyalakanGoogleTiruan(), kunci: randomBytes(32), kunciRobot: join(folderKunci, 'robot.json') } : undefined
  if (google) writeFileSync(google.kunciRobot, buatKunciRobot())
  let matikanServer: (() => Promise<void>) | undefined

  try {
    console.log(`Basis data sementara: ${basisData.nama}`)
    await isiData({ databaseUrl: basisData.url, storageRoot, kataSandi, google })
    const env = envServer({ port: PORT, databaseUrl: basisData.url, storageRoot, google })
    matikanServer = await nyalakanServer(PORT, env)

    return await new Promise<number>((resolve, reject) => {
      const tes = spawn(process.execPath, ['node_modules/@playwright/test/cli.js', 'test', spec, '--reporter=list'], {
        env: {
          ...env,
          PLAYWRIGHT_BASE_URL: env.APP_URL,
          E2E_DATABASE_URL: basisData.url,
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
    await matikanServer?.()
    await google?.tutup()
    await basisData.hapus()
    rmSync(storageRoot, { recursive: true, force: true })
    rmSync(folderKunci, { recursive: true, force: true })
    console.log('Server, basis data, dan folder sementara sudah dihapus.')
  }
}

async function main(): Promise<number> {
  const diminta = process.argv.slice(2)
  const asing = diminta.find(nama => !(nama in ALUR))
  if (asing) throw new Error(`Alur "${asing}" tidak ada. Pilihan: ${Object.keys(ALUR).join(', ')}`)
  let kode = 0
  for (const nama of diminta.length > 0 ? diminta : Object.keys(ALUR)) {
    console.log(`\n== ${nama} ==`)
    kode = await jalankan(ALUR[nama]) || kode
  }
  return kode
}

main()
  .then((code) => { process.exitCode = code })
  .catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : error)
    process.exitCode = 1
  })
