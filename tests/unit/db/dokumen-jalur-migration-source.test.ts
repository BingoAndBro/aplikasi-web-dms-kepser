import { readFileSync } from 'node:fs'
import { getTableConfig, PgDialect } from 'drizzle-orm/pg-core'
import { describe, expect, it } from 'vitest'

import { dokumenTransaksi } from '#/db/schema/dokumen'
import { DOKUMEN_JALUR_VALUES } from '#/lib/constants/document-status'

const TAG = '0025_dokumen_jalur_ketua_tim'
const sql = readFileSync(`drizzle/${TAG}.sql`, 'utf8')

describe(`${TAG} migration`, () => {
  it('terdaftar di journal manual sesudah 0024', () => {
    const { entries } = JSON.parse(readFileSync('drizzle/meta/_journal.json', 'utf8')) as {
      entries: { idx: number; tag: string; when: number; version: string; breakpoints: boolean }[]
    }
    const entry = entries.find((e) => e.idx === 25)
    expect(entry).toMatchObject({ tag: TAG, version: '7', breakpoints: true })
    expect(entry!.when).toBeGreaterThan(entries.find((e) => e.idx === 24)!.when)
  })

  it('CHECK jalur di SQL dan Drizzle memuat persis nilai konstanta', () => {
    const daftar = `in (${DOKUMEN_JALUR_VALUES.map((v) => `'${v}'`).join(', ')})`
    const check = getTableConfig(dokumenTransaksi).checks.find((c) => c.name === 'dokumen_transaksi_jalur_check')
    expect(sql).toContain(`"jalur" ${daftar}`)
    expect(new PgDialect().sqlToQuery(check!.value).sql).toContain(daftar)
  })

  it('aman dijalankan ulang', () => {
    expect(sql).toContain('ADD COLUMN IF NOT EXISTS "jalur"')
    expect(sql).toContain('CREATE INDEX IF NOT EXISTS')
    expect(sql).toContain('DROP CONSTRAINT IF EXISTS "laporan_tautan_drive_file_keterangan_hapus_check"')
    expect(sql.match(/IF NOT EXISTS \(\s*SELECT 1\s*FROM pg_constraint/g)).toHaveLength(2)
  })
})
