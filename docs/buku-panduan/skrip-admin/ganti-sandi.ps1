# Mengganti password sebuah akun langsung di basis data. Pakai hanya bila tidak ada ADMIN yang bisa masuk.
param(
  [Parameter(Mandatory)][ValidatePattern('^[a-z0-9._-]{3,30}$')][string]$Akun,
  [string]$Aplikasi = "D:\dms-kepser", [string]$Kontainer = "kepser-postgres"
)
$aman = Read-Host "Password baru untuk $Akun (minimal 8 karakter)" -AsSecureString
$sandi = (New-Object System.Net.NetworkCredential("", $aman)).Password
if ($sandi.Length -lt 8) { Write-Host "BERHENTI: password kurang dari 8 karakter." -ForegroundColor Red; exit 1 }
Push-Location $Aplikasi
$env:DMS_DEV_SEED_PASSWORD = $sandi
$hash = pnpm --silent auth:hash-password
$env:DMS_DEV_SEED_PASSWORD = $null
Pop-Location
if ("$hash" -notlike '$argon2id$*') { Write-Host "BERHENTI: password tidak bisa diproses." -ForegroundColor Red; exit 1 }
$hasil = "UPDATE auth.users SET password_hash = '$hash', is_active = true WHERE username = '$Akun';" | docker exec -i $Kontainer psql -U kepser -d kepser
if ("$hasil" -eq "UPDATE 1") { Write-Host "Password $Akun sudah diganti dan akunnya aktif." -ForegroundColor Green; exit 0 }
Write-Host "Username $Akun tidak ditemukan." -ForegroundColor Red
exit 1
