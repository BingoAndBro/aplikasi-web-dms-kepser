import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { bacaLampiran } from '#/lib/google-drive/baca-lampiran'

const BATAS = 5 * 1024 * 1024
let induk: string

beforeEach(async () => {
  induk = await mkdtemp(path.join(tmpdir(), 'dms-baca-'))
  await mkdir(path.join(induk, 'akar', 'u', 'd'), { recursive: true })
  vi.stubEnv('DMS_LOCAL_STORAGE_ROOT', path.join(induk, 'akar'))
})

afterEach(async () => {
  vi.unstubAllEnvs()
  await rm(induk, { recursive: true, force: true })
})

describe('bacaLampiran', () => {
  it('mengembalikan isi file, termasuk yang tepat 5 MB', async () => {
    await writeFile(path.join(induk, 'akar', 'u', 'd', 'a.pdf'), Buffer.alloc(BATAS, 1))
    expect((await bacaLampiran('u/d/a.pdf'))?.byteLength).toBe(BATAS)
  })

  it('null bila tidak ada, berupa folder, atau lebih dari 5 MB', async () => {
    await writeFile(path.join(induk, 'akar', 'u', 'd', 'besar.pdf'), Buffer.alloc(BATAS + 1))
    expect(await bacaLampiran('u/d/hilang.pdf')).toBeNull()
    expect(await bacaLampiran('u/d')).toBeNull()
    expect(await bacaLampiran('u/d/besar.pdf')).toBeNull()
  })

  it('tidak pernah membaca di luar folder penyimpanan', async () => {
    await writeFile(path.join(induk, 'rahasia.txt'), 'rahasia')
    for (const jalur of ['../rahasia.txt', 'u/../../rahasia.txt', path.join(induk, 'rahasia.txt')]) {
      expect(await bacaLampiran(jalur)).toBeNull()
    }
  })
})
