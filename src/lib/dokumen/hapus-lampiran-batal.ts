// Server-only module. Do not import from client components.
import { eq } from 'drizzle-orm'

import { auditLog } from '#/db/schema/audit'
import { dokumenTransaksi } from '#/db/schema/dokumen'
import { parseLampiranUrls } from '#/lib/dokumen/parse'
import { muatPathLampiranTerlindungi, type PembersihanExecutor } from '#/lib/dokumen/pembersihan-service'
import { tandaiDokumenBerubah } from '#/lib/google-drive/tandai-perubahan'
import { deleteLogicalFilesSafely } from '#/lib/storage/logical-file-deletion'

export class HapusLampiranBatalError extends Error {}

/**
 * Hapus semua file lampiran dokumen yang baru dibatalkan; nama lampirannya tetap di
 * `lampiran_urls`. Panggil sebagai langkah TERAKHIR di transaksi pembatalan: file
 * dihapus setelah semua tulisan DB berhasil, dan bila ada yang gagal dihapus,
 * pembatalan ikut batal sehingga bisa dicoba lagi (file yang sudah hilang dilewati).
 * File yang masih dirujuk dokumen lain tidak dihapus.
 */
export async function hapusLampiranDokumenBatal(
  tx: PembersihanExecutor,
  { dokumen, actorUserId, now }: {
    dokumen: { id: string; judul: string; namaDokumen: string | null; kegiatanJenisId: string; lampiranUrls: unknown }
    actorUserId: string
    now: Date
  },
): Promise<void> {
  // Sebelum pemeriksaan lampiran: foldernya di Drive bisa ada walau sudah kosong.
  await tandaiDokumenBerubah(tx, { dokumenIds: [dokumen.id], now })

  const lampiran = parseLampiranUrls(dokumen.lampiranUrls)
  if (lampiran.length === 0) return

  await tx
    .update(dokumenTransaksi)
    .set({
      lampiranDibersihkanAt: now,
      lampiranDibersihkanBy: actorUserId,
      lampiranDibersihkanAlasan: 'DOKUMEN_DIBATALKAN',
    })
    .where(eq(dokumenTransaksi.id, dokumen.id))
  await tx.insert(auditLog).values({
    entityType: 'DOKUMEN',
    entityId: dokumen.id,
    aksi: 'DOKUMEN_LAMPIRAN_DIBERSIHKAN',
    actorUserId,
    metadataSnapshot: {
      alasan: 'DOKUMEN_DIBATALKAN',
      judul: dokumen.judul,
      nama_dokumen: dokumen.namaDokumen,
      pemilik_id: actorUserId,
      kegiatan_id: dokumen.kegiatanJenisId,
      jumlah_lampiran: lampiran.length,
    },
  })

  const protectedLogicalPaths = await muatPathLampiranTerlindungi(tx, [dokumen.id])
  const laporan = await deleteLogicalFilesSafely(lampiran.map((item) => item.url), { protectedLogicalPaths })
  if (laporan.failed_count > 0) throw new HapusLampiranBatalError()
}
