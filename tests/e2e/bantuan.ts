/** Dipakai bersama oleh spec yang dijalankan `jalankan-terisolasi.ts`. */
import { expect as baseExpect, type Page } from '@playwright/test'
import { Client } from 'pg'

export const KATA_SANDI = process.env.E2E_KATA_SANDI ?? ''

// Server dev menyusun tiap halaman saat pertama dibuka, jadi lebih lambat dari batas bawaan 5 detik.
export const expect = baseExpect.configure({ timeout: 30_000 })

export const OPSI_HALAMAN = {
  ignoreHTTPSErrors: true,
  viewport: { width: 1440, height: 1000 },
  actionTimeout: 30_000,
  navigationTimeout: 60_000,
  channel: process.env.E2E_CHANNEL || undefined,
}

export async function kueri<T>(sql: string, nilai: unknown[]): Promise<T[]> {
  const client = new Client({ connectionString: process.env.E2E_DATABASE_URL })
  await client.connect()
  try {
    return (await client.query(sql, nilai)).rows as T[]
  } finally {
    await client.end()
  }
}

export async function masuk(page: Page, username: string) {
  await page.context().clearCookies()
  await page.goto('/login')
  await page.evaluate(() => localStorage.clear())
  await page.goto('/login')
  // Tombol lihat kata sandi baru muncul setelah React aktif; sebelum itu isian bisa hilang.
  await expect(async () => {
    await page.getByPlaceholder('Masukkan password').fill('')
    await page.getByPlaceholder('Masukkan password').fill(KATA_SANDI)
    await expect(page.getByRole('button', { name: 'Lihat password' })).toBeVisible({ timeout: 1000 })
  }).toPass({ timeout: 60_000 })
  await page.getByPlaceholder('Masukkan username/NIP').fill(username)
  await page.getByRole('button', { name: 'Masuk', exact: true }).click()
  await page.waitForURL(url => url.pathname !== '/login')
}
