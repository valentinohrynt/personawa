param([int]$MaxMessagesPerChat = 500)
$ErrorActionPreference = "Stop"
Write-Host "To trigger GOWA history import, open Dashboard -> WhatsApp -> 'Sync History from GOWA', or call POST /api/whatsapp/import/gowa with your authenticated session." -ForegroundColor Cyan
