// Isi transaksi Pembersihan Dokumen: tiap dokumen ditandai lalu dicatat di audit,
// kemudian semuanya diantrekan untuk dihapus dari arsip Drive.
import { getTableName, type Table } from 'drizzle-orm'
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('#/lib/google-drive/tandai-perubahan', () => ({
  tandaiDokumenBerubah: vi.fn(async (_tx: unknown, { dokumenIds }: { dokumenIds: string[] }) => {
    order.push(`tandai:${dokumenIds.length}`)
  }),
}))

import { applyCleanupInTransaction, type PembersihanExecutor } from '#/lib/dokumen/pembersihan-service'

const ACTOR = '11111111-1111-4111-8111-111111111111'
const DOK_1 = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc'
const DOK_2 = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd'
const NOW = new Date('2026-10-22T03:00:00.000Z')

const order: string[] = []

function recordingTx() {
  const builder = (label: string) => {
    const chain: Record<string, unknown> = {}
    for (const method of ['set', 'where', 'values']) chain[method] = () => chain
    chain.then = (resolve: (value: unknown) => void) => {
      order.push(label)
      resolve(undefined)
    }
    return chain
  }
  return {
    update: (table: Table) => builder(`update:${getTableName(table)}`),
    insert: (table: Table) => builder(`insert:${getTableName(table)}`),
    select: () => { throw new Error('tidak dipakai') },
  } as unknown as PembersihanExecutor
}

beforeEach(() => {
  order.length = 0
})

describe('applyCleanupInTransaction', () => {
  it('update + audit per dokumen', async () => {
    await applyCleanupInTransaction(recordingTx(), {
      actorUserId: ACTOR,
      now: NOW,
      entries: [
        { dokumenId: DOK_1, metadataSnapshot: { judul: 'A' } },
        { dokumenId: DOK_2, metadataSnapshot: { judul: 'B' } },
      ],
    })

    expect(order).toEqual([
      'update:dokumen_transaksi',
      'insert:audit_log',
      'update:dokumen_transaksi',
      'insert:audit_log',
      'tandai:2',
    ])
  })

  it('tanpa entri -> tidak menyentuh basis data', async () => {
    await applyCleanupInTransaction(recordingTx(), { actorUserId: ACTOR, now: NOW, entries: [] })
    expect(order).toEqual([])
  })
})
