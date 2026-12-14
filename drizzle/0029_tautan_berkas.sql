-- 0029_tautan_berkas
-- Tautan untuk satu berkas arsip. Isinya tidak disimpan di baris tautan, melainkan dibaca dari
-- arsip.berkas_arsip_item saat dibuka. Satu tautan aktif per berkas untuk tiap jenis akses.
-- Hanya menambah; tidak ada data yang diubah. Ditulis tangan dan idempoten.
-- Lihat docs/superpowers/specs/2026-12-13-tautan-berkas-design.md bagian 3.

ALTER TABLE "app"."laporan_tautan" ADD COLUMN IF NOT EXISTS "berkas_id" uuid;
--> statement-breakpoint
DO $$
BEGIN
	IF NOT EXISTS (
		SELECT 1 FROM pg_constraint
		WHERE conname = 'laporan_tautan_berkas_id_berkas_arsip_id_fk' AND conrelid = 'app.laporan_tautan'::regclass
	) THEN
		ALTER TABLE "app"."laporan_tautan"
			ADD CONSTRAINT "laporan_tautan_berkas_id_berkas_arsip_id_fk"
			FOREIGN KEY ("berkas_id") REFERENCES "arsip"."berkas_arsip"("id") ON DELETE restrict ON UPDATE no action;
	END IF;
END $$;
--> statement-breakpoint
ALTER TABLE "app"."laporan_tautan" DROP CONSTRAINT IF EXISTS "laporan_tautan_sumber_check";
--> statement-breakpoint
ALTER TABLE "app"."laporan_tautan"
	ADD CONSTRAINT "laporan_tautan_sumber_check"
	CHECK ("sumber" IN ('LAPORAN_SAYA', 'LAPORAN_KEGIATAN', 'LAPORAN_KINERJA', 'BERKAS'));
--> statement-breakpoint
ALTER TABLE "app"."laporan_tautan" DROP CONSTRAINT IF EXISTS "laporan_tautan_berkas_check";
--> statement-breakpoint
ALTER TABLE "app"."laporan_tautan"
	ADD CONSTRAINT "laporan_tautan_berkas_check"
	CHECK (("sumber" = 'BERKAS') = ("berkas_id" IS NOT NULL));
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "laporan_tautan_berkas_akses_aktif_unique"
	ON "app"."laporan_tautan" ("berkas_id", "akses")
	WHERE "revoked_at" IS NULL;
--> statement-breakpoint
ALTER TABLE "arsip"."berkas_arsip_activity" DROP CONSTRAINT IF EXISTS "berkas_arsip_activity_event_type_check";
--> statement-breakpoint
ALTER TABLE "arsip"."berkas_arsip_activity"
	ADD CONSTRAINT "berkas_arsip_activity_event_type_check"
	CHECK ("event_type" IN (
		'BERKAS_DIBUKA',
		'DOKUMEN_PERSETUJUAN_DIKLASIFIKASIKAN',
		'DOKUMEN_MANUAL_DITAMBAHKAN',
		'BERKAS_DITUTUP',
		'METADATA_ARSIP_AKTIF_DIPERBARUI',
		'BERKAS_DIPINDAHKAN_KE_INAKTIF',
		'BERKAS_DIPINDAHKAN_KE_USUL_MUSNAH',
		'BERKAS_DIMUSNAHKAN',
		'TAUTAN_BERKAS_DIBUAT',
		'TAUTAN_BERKAS_DICABUT'
	));
