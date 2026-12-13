// Static source guard: tanpa pendaftaran ini antrean Drive berhenti setelah server dinyalakan ulang, tanpa galat apa pun.
import { existsSync, readFileSync } from 'node:fs'
import { expect, it } from 'vitest'

const PLUGIN = './src/server/plugins/drive-runner.ts'

it('plugin Nitro didaftarkan di vite.config.ts dan menyalakan runner', () => {
  expect(readFileSync('vite.config.ts', 'utf8')).toContain(`plugins: ['${PLUGIN}']`)
  expect(existsSync(PLUGIN)).toBe(true)
  expect(readFileSync(PLUGIN, 'utf8')).toMatch(/definePlugin\(\(\) => \{\s*triggerDriveRunner\(\)/)
})
