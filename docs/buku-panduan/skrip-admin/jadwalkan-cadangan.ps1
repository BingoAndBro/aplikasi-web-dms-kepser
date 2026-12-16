# Membuat tugas terjadwal Windows yang mencadangkan DMS setiap hari.
param([string]$Tujuan = "E:\backup-dms", [string]$Jam = "17:00", [int]$Simpan = 14)
$aksi  = New-ScheduledTaskAction -Execute "powershell.exe" -Argument "-NoProfile -ExecutionPolicy Bypass -File `"$PSScriptRoot\cadangkan-dms.ps1`" -Tujuan `"$Tujuan`" -Simpan $Simpan"
$waktu = New-ScheduledTaskTrigger -Daily -At $Jam
$atur  = New-ScheduledTaskSettingsSet -StartWhenAvailable -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries
Register-ScheduledTask -TaskName "DMS Cadangan Harian" -Action $aksi -Trigger $waktu -Settings $atur -Force -ErrorAction Stop | Out-Null
Write-Host "Cadangan harian dijadwalkan pukul $Jam ke $Tujuan." -ForegroundColor Green
