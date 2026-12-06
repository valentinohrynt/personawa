# Persona — Personal Adaptive AI WhatsApp Replica

Persona is a self-hosted personal AI replica that learns your WhatsApp writing style, personality, and relationship-specific communication patterns from historical conversations and verified human-authored replies.

## Quick Start (Windows 11 + Docker Desktop WSL 2)

1. Install **Docker Desktop** (WSL 2 backend), **Git**, and **Node.js LTS**.
2. Run initial setup:
   ```powershell
   .\scripts\setup.ps1
   ```
3. Edit `.env` to set `OWNER_PASSWORD`, `POSTGRES_PASSWORD`, `REDIS_PASSWORD`, and `GOWA_BASIC_AUTH_PASS`.
4. Start the stack:
   ```powershell
   .\scripts\start.ps1
   ```
5. Open the dashboard at **http://localhost:8080** and sign in.

## Architecture
- `apps/api`: Express + TypeScript REST API, SSE stream, auth, GOWA webhook receiver.
- `apps/worker`: BullMQ background workers (`inbound-message`, `history-import`, `learning`).
- `apps/web`: React + Vite + Tailwind CSS v4 dashboard (12 views, dark/light, EN/ID).
- `packages/database`: Drizzle ORM + PostgreSQL 17 + `pgvector` schema & migrations.
- `packages/gowa`: GOWA v9.8.0 REST & HMAC-SHA256 webhook adapter.
- `packages/ai`: OpenRouter (`deepseek/deepseek-v4.1-flash-1017`), Google Gemini, and OpenAI-compatible adapters with circuit breaker & token budgeting.
- `packages/memory`: Style analysis, dataset generation/export, contact-scoped hybrid retrieval, and evaluation.

## Documentation
See `docs/` for architecture, Windows setup, GOWA pairing, history import, AI providers, personality engine, memory architecture, privacy/security, backup/restore, and troubleshooting.

## Reply Whitelist
Dashboard -> **System Settings** -> **Reply Whitelist**: centang kontak yang boleh dibalas bot. Saat aktif, semua kontak lain diabaikan (dicek di webhook **dan** worker). Default: nonaktif.

## Verification Script
```powershell
node scripts/verify.mjs
```
Prints live login status, GOWA pairing state, active AI provider, counters, whitelist state, and prefix.

## Change a Setting from CLI
```powershell
node scripts/set-setting.mjs ai_disclosure_prefix '""'
node scripts/set-setting.mjs reply_whitelist_enabled true
node scripts/set-setting.mjs reply_whitelist_jids '["628123456789@s.whatsapp.net"]'
```


