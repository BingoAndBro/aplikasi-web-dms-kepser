-- 0025_dokumen_jalur_ketua_tim
-- Penambahan Dokumen oleh Ketua Tim (F-1): dokumen material yang langsung
-- COMPLETED tanpa PPK/PPSPM. Kolom `jalur` membedakannya dari dokumen alur
-- pengajuan; baris yang sudah ada semuanya PENGAJUAN. Nama `sumber` sengaja
-- tidak dipakai karena sudah bermakna WORKFLOW/MANUAL di laporan dan berkas.
-- Menambah juga keterangan hapus Drive DIKEMBALIKAN (dokumen dikembalikan ke
-- Ketua Tim). Ditulis tangan dan idempoten (aman dijalankan ulang).
-- Lihat src/lib/constants/document-status.ts dan src/lib/fsm.ts.

ALTER TABLE "dokumen"."dokumen_transaksi"
	ADD COLUMN IF NOT EXISTS "jalur" text DEFAULT 'PENGAJUAN' NOT NULL;
--> statement-breakpoint
DO $$
BEGIN
	IF NOT EXISTS (
		SELECT 1
		FROM pg_constraint
		WHERE conname = 'dokumen_transaksi_jalur_check'
			AND conrelid = 'dokumen.dokumen_transaksi'::regclass
	) THEN
		ALTER TABLE "dokumen"."dokumen_transaksi"
		ADD CONSTRAINT "dokumen_transaksi_jalur_check"
		CHECK ("dokumen"."dokumen_transaksi"."jalur" in ('PENGAJUAN', 'KETUA_TIM'));
	END IF;
END $$;
--> statement-breakpoint
-- Dokumen jalur KETUA_TIM selalu material dan berkomponen. IS FALSE, bukan
-- `= false`: is_non_material boleh NULL, dan CHECK yang bernilai NULL dianggap lolos.
DO $$
BEGIN
	IF NOT EXISTS (
		SELECT 1
		FROM pg_constraint
		WHERE conname = 'dokumen_transaksi_jalur_ketua_tim_material_check'
			AND conrelid = 'dokumen.dokumen_transaksi'::regclass
	) THEN
		ALTER TABLE "dokumen"."dokumen_transaksi"
		ADD CONSTRAINT "dokumen_transaksi_jalur_ketua_tim_material_check"
		CHECK ("dokumen"."dokumen_transaksi"."jalur" <> 'KETUA_TIM'
			OR ("dokumen"."dokumen_transaksi"."is_non_material" IS FALSE AND "dokumen"."dokumen_transaksi"."komponen_id" IS NOT NULL));
	END IF;
END $$;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_dokumen_transaksi_jalur_status"
	ON "dokumen"."dokumen_transaksi" USING btree ("jalur", "status");
--> statement-breakpoint
ALTER TABLE "app"."laporan_tautan_drive_file"
	DROP CONSTRAINT IF EXISTS "laporan_tautan_drive_file_keterangan_hapus_check";
--> statement-breakpoint
ALTER TABLE "app"."laporan_tautan_drive_file"
	ADD CONSTRAINT "laporan_tautan_drive_file_keterangan_hapus_check"
	CHECK ("app"."laporan_tautan_drive_file"."keterangan_hapus" IS NULL OR "app"."laporan_tautan_drive_file"."keterangan_hapus" in ('DICABUT', 'DIMUSNAHKAN', 'DIBERSIHKAN', 'DIHAPUS_PEMILIK', 'DIKEMBALIKAN'));
