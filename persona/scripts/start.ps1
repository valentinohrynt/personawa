$ErrorActionPreference = "Stop"
$Root = Split-Path -Parent $PSScriptRoot
Set-Location $Root

if (-not (Test-Path ".env")) { Write-Error ".env not found. Run .\scripts\setup.ps1 first." }
$prevEAP = $ErrorActionPreference
$ErrorActionPreference = "Continue"
docker info *> $null
$dockerOk = ($LASTEXITCODE -eq 0)
if (-not $dockerOk) {
  $ErrorActionPreference = $prevEAP
  Write-Error "Docker Desktop is not running."
}

docker compose up -d --build
$upCode = $LASTEXITCODE
$ErrorActionPreference = $prevEAP
if ($upCode -ne 0) { Write-Error "Failed to start Persona stack." }
Write-Host "Persona started. Dashboard: http://localhost:8080" -ForegroundColor Green
