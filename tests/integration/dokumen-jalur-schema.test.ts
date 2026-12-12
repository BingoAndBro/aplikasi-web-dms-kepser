// Integration test: migrasi 0025 (kolom `jalur` dokumen_transaksi dan keterangan
// hapus Drive DIKEMBALIKAN). Menyambung ke PostgreSQL ASLI karena yang diuji
// adalah CHECK di database.
//
// Prasyarat dan cara jalan: lihat dokumen-transaksi-permintaan-fk.test.ts.
// Semua data uji dibuat di dalam transaksi yang selalu di-ROLLBACK.

import type { Pool } from 'pg'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

if (!process.env.DATABASE_URL) {
  process.loadEnvFile('.env')
}

let pool: Pool
let base: { fungsiId: string; kegiatanId: string; komponenId: string; userId: string }

beforeAll(async () => {
  ;({ pool } = await import('#/db/client'))

  const komponen = await pool.query<{ id: string; kegiatan_id: string; fungsi_id: string }>(
    `select k.id, k.kegiatan_id, g.fungsi_id
     from master.master_komponen k join master.master_kegiatan g on g.id = k.kegiatan_id limit 1`,
  )
  const user = await pool.query<{ id: string }>('select id from auth.users limit 1')
  if (!komponen.rows[0] || !user.rows[0]) {
    throw new Error('DB tes perlu minimal 1 komponen dan 1 user (jalankan seed).')
  }
  base = {
    fungsiId: komponen.rows[0].fungsi_id,
    kegiatanId: komponen.rows[0].kegiatan_id,
    komponenId: komponen.rows[0].id,
    userId: user.rows[0].id,
  }
})

afterAll(async () => {
  await pool?.end()
})

async function insertDokumen(input: { jalur?: string; isNonMaterial: boolean | null; komponen: boolean }) {
  const client = await pool.connect()
  try {
    await client.query('BEGIN')
    const result = await client.query<{ jalur: string }>(
      `insert into dokumen.dokumen_transaksi
         (judul, fungsi_id, kegiatan_jenis_id, tahun, tanggal, created_by, is_non_material, komponen_id
          ${input.jalur ? ', jalur' : ''})
       values ('Uji jalur', $1, $2, 2026, '2026-12-12', $3, $4, $5 ${input.jalur ? ', $6' : ''})
       returning jalur`,
      [
        base.fungsiId, base.kegiatanId, base.userId, input.isNonMaterial,
        input.komponen ? base.komponenId : null, ...(input.jalur ? [input.jalur] : []),
      ],
    )
    return result.rows[0].jalur
  } finally {
    await client.query('ROLLBACK')
    client.release()
  }
}

describe('dokumen_transaksi.jalur (0025)', () => {
  it('bernilai PENGAJUAN bila tidak disebut', async () => {
    await expect(insertDokumen({ isNonMaterial: true, komponen: false })).resolves.toBe('PENGAJUAN')
  })

  it('menerima KETUA_TIM yang material dan berkomponen', async () => {
    await expect(insertDokumen({ jalur: 'KETUA_TIM', isNonMaterial: false, komponen: true }))
      .resolves.toBe('KETUA_TIM')
  })

  it('menolak nilai jalur lain', async () => {
    await expect(insertDokumen({ jalur: 'LAIN', isNonMaterial: false, komponen: true }))
      .rejects.toMatchObject({ code: '23514', constraint: 'dokumen_transaksi_jalur_check' })
  })

  it.each([
    ['non-material', true, true],
    ['is_non_material NULL', null, true],
    ['tanpa komponen', false, false],
  ])('menolak KETUA_TIM yang %s', async (_label, isNonMaterial, komponen) => {
    await expect(insertDokumen({ jalur: 'KETUA_TIM', isNonMaterial, komponen }))
      .rejects.toMatchObject({ code: '23514', constraint: 'dokumen_transaksi_jalur_ketua_tim_material_check' })
  })
})

describe('laporan_tautan_drive_file.keterangan_hapus (0025)', () => {
  it('CHECK memuat semua nilai konstanta', async () => {
    const { LAPORAN_TAUTAN_DRIVE_FILE_KETERANGAN_HAPUS_VALUES } = await import('#/db/schema/app')
    const { rows } = await pool.query<{ def: string }>(
      `select pg_get_constraintdef(oid) as def from pg_constraint
       where conname = 'laporan_tautan_drive_file_keterangan_hapus_check'`,
    )
    for (const nilai of LAPORAN_TAUTAN_DRIVE_FILE_KETERANGAN_HAPUS_VALUES) {
      expect(rows[0].def).toContain(`'${nilai}'`)
    }
  })
})
