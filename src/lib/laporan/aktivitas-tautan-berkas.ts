// Server-only module. Do not import from client components.
import { and, eq, sql } from 'drizzle-orm'
import type { db as Database } from '#/db/client'
import type { LaporanTautanAkses } from '#/db/schema/app/laporan-tautan'
import { berkasArsipActivity } from '#/db/schema/arsip'
import { TAUTAN_AKSES_LABEL } from '#/lib/laporan/tautan-shared'

const ALASAN_DIMUSNAHKAN = 'BERKAS_DIMUSNAHKAN'

/** Catat tautan berkas di riwayat berkasnya, di transaksi yang mengubah tautannya. Link dan email tidak pernah ikut. */
export async function catatTautanBerkas(
  tx: Pick<typeof Database, 'insert'>,
  { berkasId, tautanId, akses, kejadian, dimusnahkan = false, olehId, now }: {
    berkasId: string
    tautanId: string
    akses: LaporanTautanAkses
    kejadian: 'TAUTAN_BERKAS_DIBUAT' | 'TAUTAN_BERKAS_DICABUT'
    /** Dicabut karena berkasnya dimusnahkan, bukan lewat tombol Cabut. */
    dimusnahkan?: boolean
    olehId: string
    now: Date
  },
): Promise<void> {
  await tx.insert(berkasArsipActivity).values({
    berkasId, eventType: kejadian, actorUserId: olehId, createdAt: now,
    catatan: `Jenis: ${TAUTAN_AKSES_LABEL[akses]}.${dimusnahkan ? ' Berakhir karena berkas dimusnahkan.' : ''}`,
    metadataSnapshot: { tautan_id: tautanId, akses, ...(dimusnahkan ? { alasan: ALASAN_DIMUSNAHKAN } : {}) },
  })
}

/** ID tautan berkas ini yang berakhir karena berkasnya dimusnahkan. */
export async function tautanBerakhirDimusnahkan(db: Pick<typeof Database, 'select'>, berkasId: string): Promise<Set<string>> {
  const rows = await db
    .select({ tautanId: sql<string>`${berkasArsipActivity.metadataSnapshot}->>'tautan_id'` })
    .from(berkasArsipActivity)
    .where(and(
      eq(berkasArsipActivity.berkasId, berkasId),
      eq(berkasArsipActivity.eventType, 'TAUTAN_BERKAS_DICABUT'),
      sql`${berkasArsipActivity.metadataSnapshot}->>'alasan' = ${ALASAN_DIMUSNAHKAN}`,
    ))
  return new Set(rows.map(row => row.tautanId))
}
