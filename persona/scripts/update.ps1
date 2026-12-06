$ErrorActionPreference = "Stop"
Set-Location (Split-Path -Parent $PSScriptRoot)
Write-Host "Backing up before update..." -ForegroundColor Cyan
& "$PSScriptRoot\backup.ps1"
git pull --ff-only
docker compose up -d --build
Write-Host "Persona updated." -ForegroundColor Green
