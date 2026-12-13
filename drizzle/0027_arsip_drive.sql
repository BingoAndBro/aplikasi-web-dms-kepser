-- 0027_arsip_drive
-- Arsip kantor di Google Drive: satu salinan per dokumen di folder Arsip, tautan Drive berisi
-- shortcut ke salinan itu, dan akses per email. Menambah tujuh tabel di skema app, membuat
-- antrean app.drive_job bisa menunjuk target apa pun (target_id), kolom pemeriksaan di
-- app.google_drive_akun, serta entity type dan aksi audit baru.
-- Ditulis tangan dan idempoten. Lihat src/db/schema/app/ dan
-- docs/superpowers/specs/2026-12-13-arsip-drive-design.md bagian 5.1.

-- Penjaga dan pembersihan antrean lama. Hanya pada pemasangan pertama (target_id belum ada),
-- supaya menjalankan ulang berkas ini tidak menyentuh tautan dan job versi baru.
DO $$
BEGIN
	IF NOT EXISTS (
		SELECT 1
		FROM information_schema.columns
		WHERE table_schema = 'app' AND table_name = 'drive_job' AND column_name = 'target_id'
	) THEN
		IF EXISTS (SELECT 1 FROM "app"."laporan_tautan" WHERE "akses" = 'DRIVE' AND "revoked_at" IS NULL) THEN
			RAISE EXCEPTION 'Migrasi 0027 berhenti: masih ada tautan Google Drive yang belum dicabut. Jalankan versi aplikasi yang lama, cabut semua tautan Google Drive lewat Riwayat Tautan, tunggu sampai statusnya terhapus, lalu ulangi migrasi.';
		END IF;
		IF EXISTS (
			SELECT 1
			FROM "app"."drive_job" j
			JOIN "app"."google_drive_akun" a ON a."id" = j."akun_id"
			WHERE j."jenis" IN ('HAPUS_TAUTAN', 'HAPUS_FILE')
				AND j."status" IN ('MENUNGGU', 'PROSES')
				AND a."status" <> 'DIPUTUS'
		) THEN
			RAISE EXCEPTION 'Migrasi 0027 berhenti: masih ada penghapusan salinan yang belum selesai di Google Drive. Jalankan versi aplikasi yang lama dan tunggu sampai semua tautan Google Drive berstatus terhapus, lalu ulangi migrasi.';
		END IF;

		-- Akun yang diputus tidak punya token, jadi job lamanya tidak bisa dikerjakan. Dibatalkan
		-- supaya tidak terbaca lagi bila akun itu kelak dihubungkan kembali.
		UPDATE "app"."drive_job" j
		SET "status" = 'DIBATALKAN', "selesai_pada" = now(), "dikunci_pada" = NULL
		FROM "app"."google_drive_akun" a
		WHERE a."id" = j."akun_id"
			AND a."status" = 'DIPUTUS'
			AND j."status" IN ('MENUNGGU', 'PROSES');
	END IF;
END $$;
--> statement-breakpoint

-- Semua folder buatan DMS di satu akun Drive.
CREATE TABLE IF NOT EXISTS "app"."drive_folder" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"akun_id" uuid NOT NULL,
	"kunci" text NOT NULL,
	"induk_id" uuid,
	"nama" text NOT NULL,
	"drive_id" text,
	"url" text,
	"selaras" boolean DEFAULT true NOT NULL,
	"dicoba_pada" timestamp with time zone,
	"dibuat_ulang_pada" timestamp with time zone,
	CONSTRAINT "drive_folder_akun_id_kunci_unique" UNIQUE("akun_id","kunci"),
	CONSTRAINT "drive_folder_akun_id_google_drive_akun_id_fk" FOREIGN KEY ("akun_id")
		REFERENCES "app"."google_drive_akun"("id") ON DELETE restrict ON UPDATE no action,
	CONSTRAINT "drive_folder_induk_id_drive_folder_id_fk" FOREIGN KEY ("induk_id")
		REFERENCES "app"."drive_folder"("id") ON DELETE no action ON UPDATE no action
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_drive_folder_induk" ON "app"."drive_folder" USING btree ("induk_id");
--> statement-breakpoint

-- sumber_id SENGAJA tanpa FK: baris harus bertahan setelah dokumennya dihapus permanen,
-- supaya folder di Drive tetap bisa dihapus.
CREATE TABLE IF NOT EXISTS "app"."drive_arsip_dokumen" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"akun_id" uuid NOT NULL,
	"sumber" text NOT NULL,
	"sumber_id" uuid NOT NULL,
	"folder_id" uuid,
	"status" text DEFAULT 'MENUNGGU' NOT NULL,
	"alasan_hapus" text,
	"diperbarui_pada" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "drive_arsip_dokumen_sumber_unique" UNIQUE("akun_id","sumber","sumber_id"),
	CONSTRAINT "drive_arsip_dokumen_akun_id_google_drive_akun_id_fk" FOREIGN KEY ("akun_id")
		REFERENCES "app"."google_drive_akun"("id") ON DELETE restrict ON UPDATE no action,
	CONSTRAINT "drive_arsip_dokumen_folder_id_drive_folder_id_fk" FOREIGN KEY ("folder_id")
		REFERENCES "app"."drive_folder"("id") ON DELETE set null ON UPDATE no action,
	CONSTRAINT "drive_arsip_dokumen_sumber_check" CHECK ("sumber" in ('DOKUMEN', 'MANUAL_ARSIP')),
	CONSTRAINT "drive_arsip_dokumen_status_check" CHECK ("status" in ('MENUNGGU', 'LENGKAP', 'KOSONG', 'DIHAPUS', 'GAGAL'))
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_drive_arsip_dokumen_sumber" ON "app"."drive_arsip_dokumen" USING btree ("sumber", "sumber_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_drive_arsip_dokumen_folder" ON "app"."drive_arsip_dokumen" USING btree ("folder_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_drive_arsip_dokumen_akun_status" ON "app"."drive_arsip_dokumen" USING btree ("akun_id", "status");
--> statement-breakpoint

CREATE TABLE IF NOT EXISTS "app"."drive_arsip_file" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"arsip_dokumen_id" uuid NOT NULL,
	"sumber_kunci" text NOT NULL,
	"nama_file" text NOT NULL,
	"content_type" text NOT NULL,
	"ukuran" bigint,
	"md5" text,
	"drive_file_id" text,
	"status" text DEFAULT 'MENUNGGU' NOT NULL,
	"selaras" boolean DEFAULT true NOT NULL,
	"dicoba_pada" timestamp with time zone,
	"diunggah_pada" timestamp with time zone,
	CONSTRAINT "drive_arsip_file_sumber_kunci_unique" UNIQUE("arsip_dokumen_id","sumber_kunci"),
	CONSTRAINT "drive_arsip_file_arsip_dokumen_id_drive_arsip_dokumen_id_fk" FOREIGN KEY ("arsip_dokumen_id")
		REFERENCES "app"."drive_arsip_dokumen"("id") ON DELETE no action ON UPDATE no action,
	CONSTRAINT "drive_arsip_file_status_check" CHECK ("status" in ('MENUNGGU', 'TERUNGGAH', 'TIDAK_TERSEDIA'))
);
--> statement-breakpoint

-- Izin Pelihat yang nyata di Drive. Hilang bersama foldernya. user_id NULL untuk email luar.
CREATE TABLE IF NOT EXISTS "app"."drive_izin" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"folder_id" uuid NOT NULL,
	"email" text NOT NULL,
	"user_id" uuid,
	"permission_id" text,
	"status" text DEFAULT 'MENUNGGU' NOT NULL,
	"diberikan_pada" timestamp with time zone,
	CONSTRAINT "drive_izin_folder_id_email_unique" UNIQUE("folder_id","email"),
	CONSTRAINT "drive_izin_folder_id_drive_folder_id_fk" FOREIGN KEY ("folder_id")
		REFERENCES "app"."drive_folder"("id") ON DELETE cascade ON UPDATE no action,
	CONSTRAINT "drive_izin_user_id_users_id_fk" FOREIGN KEY ("user_id")
		REFERENCES "auth"."users"("id") ON DELETE no action ON UPDATE no action,
	CONSTRAINT "drive_izin_email_check" CHECK ("email" = lower("email")),
	CONSTRAINT "drive_izin_status_check" CHECK ("status" in ('MENUNGGU', 'AKTIF', 'DITOLAK'))
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_drive_izin_user" ON "app"."drive_izin" USING btree ("user_id");
--> statement-breakpoint

-- Email Google yang sudah dikonfirmasi pegawai sendiri (bukan auth.users.email).
CREATE TABLE IF NOT EXISTS "app"."drive_akses_pegawai" (
	"user_id" uuid PRIMARY KEY NOT NULL,
	"email" text NOT NULL,
	"dikonfirmasi_pada" timestamp with time zone DEFAULT now() NOT NULL,
	"bisa_dibuka_pada" timestamp with time zone,
	CONSTRAINT "drive_akses_pegawai_user_id_users_id_fk" FOREIGN KEY ("user_id")
		REFERENCES "auth"."users"("id") ON DELETE cascade ON UPDATE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "drive_akses_pegawai_email_unique"
	ON "app"."drive_akses_pegawai" USING btree (lower("email"));
--> statement-breakpoint

-- Isi tautan Drive: satu shortcut per dokumen arsip.
CREATE TABLE IF NOT EXISTS "app"."laporan_tautan_item" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tautan_id" uuid NOT NULL,
	"arsip_dokumen_id" uuid NOT NULL,
	"folder_id" uuid,
	"shortcut_drive_id" text,
	"target_drive_id" text,
	"status" text DEFAULT 'MENUNGGU' NOT NULL,
	"alasan" text,
	"urutan" integer NOT NULL,
	CONSTRAINT "laporan_tautan_item_dokumen_unique" UNIQUE("tautan_id","arsip_dokumen_id"),
	CONSTRAINT "laporan_tautan_item_tautan_id_laporan_tautan_id_fk" FOREIGN KEY ("tautan_id")
		REFERENCES "app"."laporan_tautan"("id") ON DELETE no action ON UPDATE no action,
	CONSTRAINT "laporan_tautan_item_arsip_dokumen_id_drive_arsip_dokumen_id_fk" FOREIGN KEY ("arsip_dokumen_id")
		REFERENCES "app"."drive_arsip_dokumen"("id") ON DELETE no action ON UPDATE no action,
	CONSTRAINT "laporan_tautan_item_folder_id_drive_folder_id_fk" FOREIGN KEY ("folder_id")
		REFERENCES "app"."drive_folder"("id") ON DELETE set null ON UPDATE no action,
	CONSTRAINT "laporan_tautan_item_status_check" CHECK ("status" in ('MENUNGGU', 'SIAP', 'DILEWATI'))
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_laporan_tautan_item_arsip_dokumen" ON "app"."laporan_tautan_item" USING btree ("arsip_dokumen_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_laporan_tautan_item_folder" ON "app"."laporan_tautan_item" USING btree ("folder_id");
--> statement-breakpoint

-- Email luar per tautan Drive; baris yang dicabut disimpan sebagai riwayat.
CREATE TABLE IF NOT EXISTS "app"."laporan_tautan_email" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tautan_id" uuid NOT NULL,
	"email" text NOT NULL,
	"ditambahkan_oleh" uuid NOT NULL,
	"ditambahkan_pada" timestamp with time zone DEFAULT now() NOT NULL,
	"dicabut_oleh" uuid,
	"dicabut_pada" timestamp with time zone,
	CONSTRAINT "laporan_tautan_email_tautan_id_laporan_tautan_id_fk" FOREIGN KEY ("tautan_id")
		REFERENCES "app"."laporan_tautan"("id") ON DELETE no action ON UPDATE no action,
	CONSTRAINT "laporan_tautan_email_ditambahkan_oleh_users_id_fk" FOREIGN KEY ("ditambahkan_oleh")
		REFERENCES "auth"."users"("id") ON DELETE no action ON UPDATE no action,
	CONSTRAINT "laporan_tautan_email_dicabut_oleh_users_id_fk" FOREIGN KEY ("dicabut_oleh")
		REFERENCES "auth"."users"("id") ON DELETE no action ON UPDATE no action,
	CONSTRAINT "laporan_tautan_email_email_check" CHECK ("email" = lower("email"))
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "laporan_tautan_email_satu_aktif"
	ON "app"."laporan_tautan_email" USING btree ("tautan_id", "email")
	WHERE "dicabut_pada" IS NULL;
--> statement-breakpoint

-- Antrean umum: target_id menunjuk dokumen arsip, folder, tautan, atau akun, tergantung jenis.
-- SENGAJA tanpa FK. tautan_id dipertahankan untuk riwayat dan dihapus di migrasi 0028.
ALTER TABLE "app"."drive_job" ADD COLUMN IF NOT EXISTS "target_id" uuid;
--> statement-breakpoint
UPDATE "app"."drive_job" SET "target_id" = "tautan_id" WHERE "target_id" IS NULL;
--> statement-breakpoint
ALTER TABLE "app"."drive_job" ALTER COLUMN "target_id" SET NOT NULL;
--> statement-breakpoint
ALTER TABLE "app"."drive_job" ALTER COLUMN "tautan_id" DROP NOT NULL;
--> statement-breakpoint
DROP INDEX IF EXISTS "app"."drive_job_satu_menunggu";
--> statement-breakpoint
CREATE UNIQUE INDEX "drive_job_satu_menunggu"
	ON "app"."drive_job" USING btree ("akun_id", "jenis", "target_id")
	WHERE "status" = 'MENUNGGU';
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_drive_job_target" ON "app"."drive_job" USING btree ("target_id", "status");
--> statement-breakpoint
ALTER TABLE "app"."drive_job" DROP CONSTRAINT IF EXISTS "drive_job_jenis_check";
--> statement-breakpoint
ALTER TABLE "app"."drive_job"
	ADD CONSTRAINT "drive_job_jenis_check"
	CHECK ("app"."drive_job"."jenis" in (
		'SINKRON_DOKUMEN', 'SINKRON_FOLDER', 'SINKRON_IZIN', 'SINKRON_TAUTAN', 'HAPUS_TAUTAN', 'PERIKSA_ARSIP', 'HAPUS_FILE'
	));
--> statement-breakpoint
ALTER TABLE "app"."drive_job" DROP CONSTRAINT IF EXISTS "drive_job_galat_kategori_check";
--> statement-breakpoint
ALTER TABLE "app"."drive_job"
	ADD CONSTRAINT "drive_job_galat_kategori_check"
	CHECK ("app"."drive_job"."galat_kategori" IS NULL OR "app"."drive_job"."galat_kategori" in (
		'SEMENTARA', 'TOKEN_TIDAK_VALID', 'KUOTA_PENUH', 'TIDAK_DITEMUKAN', 'EMAIL_DITOLAK', 'PERMANEN', 'AKUN_DIPUTUS'
	));
--> statement-breakpoint

ALTER TABLE "app"."google_drive_akun" ADD COLUMN IF NOT EXISTS "pemeriksaan_terakhir_pada" timestamp with time zone;
--> statement-breakpoint
ALTER TABLE "app"."google_drive_akun" ADD COLUMN IF NOT EXISTS "pemeriksaan_ringkasan" jsonb;
--> statement-breakpoint
ALTER TABLE "app"."google_drive_akun" ADD COLUMN IF NOT EXISTS "perlu_tinjauan_sejak" timestamp with time zone;
--> statement-breakpoint
-- Folder akar kini dicatat di drive_folder (kunci AKAR). root_folder_id tidak dipakai lagi
-- dan dihapus di migrasi 0028.
INSERT INTO "app"."drive_folder" ("akun_id", "kunci", "nama", "drive_id")
SELECT "id", 'AKAR', 'DMS Kepser', "root_folder_id"
FROM "app"."google_drive_akun"
WHERE "root_folder_id" IS NOT NULL
ON CONFLICT ("akun_id", "kunci") DO NOTHING;
--> statement-breakpoint

-- Audit: entity type dan aksi baru. Check lama dibuang lalu ditambah ulang.
ALTER TABLE "audit"."audit_log" DROP CONSTRAINT IF EXISTS "audit_log_entity_type_check";
--> statement-breakpoint
ALTER TABLE "audit"."audit_log"
	ADD CONSTRAINT "audit_log_entity_type_check"
	CHECK ("audit"."audit_log"."entity_type" in ('DOKUMEN', 'GOOGLE_DRIVE_AKUN', 'LAPORAN_TAUTAN', 'PENGGUNA'));
--> statement-breakpoint
ALTER TABLE "audit"."audit_log" DROP CONSTRAINT IF EXISTS "audit_log_aksi_check";
--> statement-breakpoint
ALTER TABLE "audit"."audit_log"
	ADD CONSTRAINT "audit_log_aksi_check"
	CHECK ("audit"."audit_log"."aksi" in (
		'DOKUMEN_LAMPIRAN_DIBERSIHKAN',
		'DOKUMEN_DIHAPUS_PERMANEN',
		'BERKAS_LAMPIRAN_DIBERSIHKAN',
		'DRIVE_AKUN_DIHUBUNGKAN',
		'DRIVE_AKUN_DINONAKTIFKAN',
		'DRIVE_AKUN_DIPUTUS',
		'DRIVE_TAUTAN_SIAP',
		'DRIVE_TAUTAN_DIHAPUS',
		'DRIVE_FILE_DIHAPUS',
		'DRIVE_ARSIP_DIHAPUS',
		'EMAIL_DRIVE_DIUBAH',
		'TAUTAN_EMAIL_DITAMBAHKAN',
		'TAUTAN_EMAIL_DICABUT',
		'TAUTAN_DICABUT_ADMIN'
	));
