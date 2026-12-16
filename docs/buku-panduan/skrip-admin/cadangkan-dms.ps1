# Mencadangkan DMS Kepser: basis data, folder lampiran, dan berkas konfigurasi.
# Pemakaian:  powershell -ExecutionPolicy Bypass -File D:\dms-kepser\docs\buku-panduan\skrip-admin\cadangkan-dms.ps1 -Tujuan E:\backup-dms
param(
  [string]$Tujuan    = "E:\backup-dms",
  [string]$Aplikasi  = "D:\dms-kepser",
  [string]$Lampiran  = "D:\dms-data\storage",
  [string]$Kontainer = "kepser-postgres",
  [int]$Simpan       = 14
)
$ErrorActionPreference = "Stop"

function Stop-Cadangan($pesan) {
  Write-Host "GAGAL: $pesan" -ForegroundColor Red
  if (Test-Path $Tujuan) { Add-Content "$Tujuan\riwayat.txt" "$(Get-Date -Format 'yyyy-MM-dd HH:mm')  GAGAL  $pesan" }
  exit 1
}

if (-not (Test-Path (Split-Path $Tujuan -Qualifier))) { Stop-Cadangan "Disk tujuan $(Split-Path $Tujuan -Qualifier) tidak terpasang." }
if (-not (Test-Path $Lampiran)) { Stop-Cadangan "Folder lampiran $Lampiran tidak ditemukan." }
New-Item -ItemType Directory -Force $Tujuan | Out-Null
$nama   = Get-Date -Format "yyyyMMdd-HHmm"
$folder = "$Tujuan\$nama"
New-Item -ItemType Directory -Force $folder | Out-Null

# 1. Basis data, lalu dibaca ulang untuk memastikan hasilnya utuh
docker exec $Kontainer pg_dump -U kepser -d kepser -Fc -f /tmp/dms-db.dump
if ($LASTEXITCODE -ne 0) { Stop-Cadangan "Basis data tidak bisa dicadangkan. Periksa Docker Desktop." }
docker exec $Kontainer pg_restore --list /tmp/dms-db.dump | Out-Null
if ($LASTEXITCODE -ne 0) { Stop-Cadangan "Hasil cadangan basis data rusak." }
docker cp "${Kontainer}:/tmp/dms-db.dump" "$folder\dms-db.dump" | Out-Null
if ($LASTEXITCODE -ne 0) { Stop-Cadangan "Cadangan basis data tidak bisa disalin ke $folder." }
docker exec $Kontainer rm /tmp/dms-db.dump

# 2. Lampiran. Kode robocopy 8 ke atas berarti ada file yang gagal disalin
robocopy $Lampiran "$folder\storage" /E /R:2 /W:2 /NFL /NDL /NJH /NJS /NP | Out-Null
if ($LASTEXITCODE -ge 8) { Stop-Cadangan "Ada lampiran yang gagal disalin." }

# 3. Konfigurasi dan versi aplikasi
foreach ($berkas in ".env", ".env.migration") {
  if (Test-Path "$Aplikasi\$berkas") { Copy-Item "$Aplikasi\$berkas" $folder }
}
if (Test-Path "$Aplikasi\.git") { git -C $Aplikasi rev-parse HEAD | Set-Content "$folder\versi.txt" }

# 4. Bandingkan jumlah lampiran
$asal  = @(Get-ChildItem $Lampiran -Recurse -File).Count
$salin = @(Get-ChildItem "$folder\storage" -Recurse -File).Count
$mb    = [math]::Round((Get-ChildItem $folder -Recurse -File | Measure-Object Length -Sum).Sum / 1MB, 1)
if ($salin -lt $asal) { Stop-Cadangan "Lampiran di server $asal file, di cadangan $salin file." }

# 5. Hapus cadangan terlama, hanya setelah yang baru berhasil
Get-ChildItem $Tujuan -Directory | Where-Object { $_.Name -match '^\d{8}-\d{4}$' } |
  Sort-Object Name -Descending | Select-Object -Skip $Simpan | Remove-Item -Recurse -Force

Add-Content "$Tujuan\riwayat.txt" "$(Get-Date -Format 'yyyy-MM-dd HH:mm')  BERHASIL  $nama  $salin lampiran  $mb MB"
Write-Host "BERHASIL: $folder ($salin lampiran, $mb MB)" -ForegroundColor Green
exit 0
