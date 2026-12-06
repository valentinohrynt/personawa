$ErrorActionPreference = "Stop"
$Root = Split-Path -Parent $PSScriptRoot
$StartScript = Join-Path $Root "scripts\start.ps1"

Write-Host "Configuring Windows Task Scheduler logon trigger for Persona..." -ForegroundColor Cyan
Write-Host "Note: Docker Desktop must be set to start on Windows sign-in, and Windows must sign in for WSL 2 containers to start." -ForegroundColor Yellow

$Action = New-ScheduledTaskAction -Execute "powershell.exe" -Argument "-NoProfile -WindowStyle Hidden -File `"$StartScript`""
$Trigger = New-ScheduledTaskTrigger -AtLogOn
Register-ScheduledTask -TaskName "PersonaAutoStart" -Action $Action -Trigger $Trigger -Description "Start Persona Docker stack after Windows sign-in" -Force | Out-Null
Write-Host "Scheduled task 'PersonaAutoStart' registered." -ForegroundColor Green
