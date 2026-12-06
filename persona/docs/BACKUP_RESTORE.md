# Backup & Restoration

## Manual Backup
```powershell
.\scripts\backup.ps1
```
Creates a timestamped directory under `backups/` containing `postgres.sql`, `gowa_storages.tar.gz`, and `.env.bak`. Previous backups are only pruned after the new backup is verified non-empty.

## Restore
```powershell
.\scripts\restore.ps1 -BackupDir .\backups\20260512-120000
.\scripts\restart.ps1
```
