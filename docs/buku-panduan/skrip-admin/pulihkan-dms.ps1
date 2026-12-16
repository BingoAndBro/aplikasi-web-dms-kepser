# Memulihkan basis data dan folder lampiran dari cadangan. Data yang sekarang diganti namanya, tidak dihapus.
# Uji saja  :  .\pulihkan-dms.ps1 -Cadangan E:\backup-dms\20261216-1700 -Uji
# Sungguhan :  .\pulihkan-dms.ps1 -Cadangan E:\backup-dms\20261216-1700
param(
  [Parameter(Mandatory)][string]$Cadangan,
  [switch]$Uji,
  [string]$Lampiran  = "D:\dms-data\storage",
  [string]$Kontainer = "kepser-postgres",
  [int]$Port = 3000
)
$hitung = "SELECT (SELECT count(*) FROM auth.users) || ' pengguna, ' || (SELECT count(*) FROM dokumen.dokumen_transaksi) || ' dokumen, ' || (SELECT count(*) FROM arsip.berkas_arsip) || ' berkas';"
function Stop-Pulih($pesan) { Write-Host "BERHENTI: $pesan" -ForegroundColor Red; exit 1 }
function Invoke-Sql($db, $sql) { docker exec $Kontainer psql -U kepser -d $db -v ON_ERROR_STOP=1 -Atc $sql }
function Restore-Dump($db) {
  docker exec $Kontainer createdb -U kepser -O kepser $db
  if ($LASTEXITCODE -ne 0) { return $false }
  docker exec $Kontainer pg_restore -U kepser -d $db --no-owner --exit-on-error /tmp/pulih.dump
  return ($LASTEXITCODE -eq 0)
}

if (-not (Test-Path "$Cadangan\dms-db.dump")) { Stop-Pulih "Tidak ada dms-db.dump di $Cadangan." }
if (-not (Test-Path "$Cadangan\storage"))     { Stop-Pulih "Tidak ada folder storage di $Cadangan." }
docker cp "$Cadangan\dms-db.dump" "${Kontainer}:/tmp/pulih.dump" | Out-Null
if ($LASTEXITCODE -ne 0) { Stop-Pulih "Basis data tidak bisa dihubungi. Buka Docker Desktop, lalu: docker start $Kontainer" }
docker exec $Kontainer pg_restore --list /tmp/pulih.dump | Out-Null
if ($LASTEXITCODE -ne 0) { Stop-Pulih "dms-db.dump rusak. Pakai cadangan lain." }
$berkas = @(Get-ChildItem "$Cadangan\storage" -Recurse -File).Count

if ($Uji) {
  docker exec $Kontainer dropdb -U kepser --if-exists kepser_uji_pulih 2>$null
  $bisa = Restore-Dump "kepser_uji_pulih"
  $isi = if ($bisa) { Invoke-Sql "kepser_uji_pulih" $hitung }
  docker exec $Kontainer dropdb -U kepser --if-exists kepser_uji_pulih
  docker exec $Kontainer rm -f /tmp/pulih.dump
  if (-not $bisa) { Stop-Pulih "Cadangan ini tidak bisa dipulihkan. Periksa cadangan lain." }
  Write-Host "Isi cadangan  : $isi, $berkas lampiran"
  Write-Host "Isi sekarang  : $(Invoke-Sql 'kepser' $hitung), $(@(Get-ChildItem $Lampiran -Recurse -File -ErrorAction SilentlyContinue).Count) lampiran"
  Write-Host "Cadangan ini BISA dipulihkan. Data yang sedang dipakai tidak disentuh." -ForegroundColor Green
  exit 0
}

if (Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue) { Stop-Pulih "DMS masih menyala. Tutup dulu jendela DMS Kepser." }
Write-Host "Semua yang diisi setelah cadangan $(Split-Path $Cadangan -Leaf) tidak akan ada lagi di DMS." -ForegroundColor Yellow
if ((Read-Host "Ketik PULIHKAN untuk melanjutkan") -cne "PULIHKAN") { Stop-Pulih "Dibatalkan. Tidak ada yang berubah." }

# 1. Basis data
$tgl = Get-Date -Format "yyyyMMdd_HHmmss"
$ada = (Invoke-Sql "postgres" "SELECT 1 FROM pg_database WHERE datname = 'kepser';") -eq "1"
if ($ada) {
  Invoke-Sql "postgres" "SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = 'kepser';" | Out-Null
  Invoke-Sql "postgres" "ALTER DATABASE kepser RENAME TO kepser_lama_$tgl;" | Out-Null
  if ($LASTEXITCODE -ne 0) { Stop-Pulih "Basis data masih dipakai program lain. Tidak ada yang berubah." }
}
if (-not (Restore-Dump "kepser")) {
  docker exec $Kontainer dropdb -U kepser --if-exists kepser
  if ($ada) { Invoke-Sql "postgres" "ALTER DATABASE kepser_lama_$tgl RENAME TO kepser;" | Out-Null }
  Stop-Pulih "Pemulihan basis data gagal. Keadaan semula sudah dikembalikan."
}
docker exec $Kontainer rm -f /tmp/pulih.dump

# 2. Lampiran
if (Test-Path $Lampiran) {
  try { Rename-Item $Lampiran "$(Split-Path $Lampiran -Leaf)-lama-$tgl" -ErrorAction Stop }
  catch { Stop-Pulih "Basis data sudah pulih, tetapi folder $Lampiran sedang dibuka program lain. Tutup programnya, ganti nama foldernya, lalu salin $Cadangan\storage ke sana." }
}
robocopy "$Cadangan\storage" $Lampiran /E /R:2 /W:2 /NFL /NDL /NJH /NJS /NP | Out-Null
if ($LASTEXITCODE -ge 8) { Stop-Pulih "Basis data sudah pulih, tetapi ada lampiran yang gagal disalin. Salin lagi $Cadangan\storage ke $Lampiran." }

Write-Host "Pulih: $(Invoke-Sql 'kepser' $hitung), $(@(Get-ChildItem $Lampiran -Recurse -File).Count) lampiran" -ForegroundColor Green
Write-Host "Data sebelumnya disimpan sebagai basis data kepser_lama_$tgl dan folder $(Split-Path $Lampiran -Leaf)-lama-$tgl."
exit 0
