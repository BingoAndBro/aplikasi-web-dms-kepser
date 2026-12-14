import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

import { describe, expect, it } from 'vitest'

function berkasTsx(folder: string): string[] {
  return readdirSync(folder, { recursive: true, encoding: 'utf8' })
    .filter(nama => nama.endsWith('.tsx'))
    .map(nama => join(folder, nama))
}

describe('latar halaman', () => {
  it('PageLayout tidak menimpa gradien tema dari AppLayout', () => {
    const penimpa = [...berkasTsx('src/routes'), ...berkasTsx('src/components')]
      .filter(path => /<PageLayout[^>]*className="[^"]*\bbg-/.test(readFileSync(path, 'utf8')))

    expect(penimpa).toEqual([])
  })
})
