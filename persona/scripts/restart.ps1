$ErrorActionPreference = "Stop"
Set-Location (Split-Path -Parent $PSScriptRoot)
docker compose restart
Write-Host "Persona restarted." -ForegroundColor Green
