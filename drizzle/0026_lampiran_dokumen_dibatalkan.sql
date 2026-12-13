-- 0026_lampiran_dokumen_dibatalkan
-- Pembatalan dokumen kini menghapus file lampirannya; CHECK alasan pembersihan
-- ditambah nilai DOKUMEN_DIBATALKAN. Data tidak berubah. Ditulis tangan dan idempoten.
-- Lihat src/lib/dokumen/hapus-lampiran-batal.ts.

ALTER TABLE "dokumen"."dokumen_transaksi"
	DROP CONSTRAINT IF EXISTS "dokumen_lampiran_dibersihkan_alasan_check";
--> statement-breakpoint
ALTER TABLE "dokumen"."dokumen_transaksi"
	ADD CONSTRAINT "dokumen_lampiran_dibersihkan_alasan_check"
	CHECK ("lampiran_dibersihkan_alasan" is null or "lampiran_dibersihkan_alasan" in ('BERKAS_DIMUSNAHKAN', 'PEMBERSIHAN_NON_MATERIAL', 'DOKUMEN_DIBATALKAN'));
