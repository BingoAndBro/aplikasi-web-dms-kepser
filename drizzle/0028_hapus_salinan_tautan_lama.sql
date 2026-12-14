-- 0028_hapus_salinan_tautan_lama
-- Membuang catatan salinan file per tautan Google Drive (cara lama, migrasi 0024). Sejak migrasi
-- 0027 isi Drive dicatat di drive_folder, drive_arsip_*, dan laporan_tautan_item.
-- Data yang dibuang tidak bisa dikembalikan selain dari cadangan basis data.
-- Ditulis tangan dan idempoten. Lihat docs/superpowers/specs/2026-12-13-arsip-drive-design.md bagian 5.2.

-- Penjaga: file yang tautannya belum dicabut masih ada di Drive, dan catatannya satu-satunya petunjuk.
DO $$
BEGIN
	IF to_regclass('app.laporan_tautan_drive_file') IS NOT NULL THEN
		IF EXISTS (
			SELECT 1
			FROM "app"."laporan_tautan_drive_file" f
			JOIN "app"."laporan_tautan" t ON t."id" = f."tautan_id"
			WHERE f."status" IN ('MENUNGGU', 'TERUNGGAH', 'MENGHAPUS') AND t."revoked_at" IS NULL
		) THEN
			RAISE EXCEPTION 'Migrasi 0028 berhenti: masih ada salinan file dari tautan Google Drive cara lama yang belum dicabut. Cabut tautan itu, hapus foldernya di Google Drive, lalu ulangi migrasi.';
		END IF;
	END IF;
END $$;
--> statement-breakpoint
DROP TABLE IF EXISTS "app"."laporan_tautan_drive_file";
--> statement-breakpoint
ALTER TABLE "app"."drive_job" DROP COLUMN IF EXISTS "tautan_id";
--> statement-breakpoint
ALTER TABLE "app"."google_drive_akun" DROP COLUMN IF EXISTS "root_folder_id";
--> statement-breakpoint
ALTER TABLE "app"."laporan_tautan" DROP COLUMN IF EXISTS "drive_folder_id";
--> statement-breakpoint
ALTER TABLE "app"."laporan_tautan" DROP COLUMN IF EXISTS "drive_daftar_isi_file_id";
--> statement-breakpoint
ALTER TABLE "app"."laporan_tautan" DROP COLUMN IF EXISTS "drive_folder_dicoba_pada";
--> statement-breakpoint
ALTER TABLE "app"."laporan_tautan" DROP COLUMN IF EXISTS "drive_dokumen_dilewati";
