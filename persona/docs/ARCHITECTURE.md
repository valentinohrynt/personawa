# Persona Architecture

```text
WhatsApp <-> GOWA (v9.8.0, internal network)
               |  Webhook (X-Hub-Signature-256)
               v
         apps/api (Express + TS) ---> PostgreSQL 17 + pgvector
               |                               ^
               v                               |
         Redis / BullMQ -----------------> apps/worker
               ^                               |
               |                         OpenRouter / Gemini
         apps/web (React + Vite + Nginx on 127.0.0.1:8080)
```

## Key Design Decisions
- **Safe Defaults**: Fresh installations start in `observe` mode; group auto-replies are disabled (`ALLOW_GROUP_AUTO_REPLY=false`).
- **Contact Isolation**: Memory and style example retrieval enforce `contact_id` scoping at the SQL query level.
- **No Recursive Loops**: Outgoing AI sends are recorded in `outgoing_messages` with idempotency keys so GOWA's `is_from_me` echo is never misclassified as `owner_human`.
- **Lightweight Home-Server Footprint**: Default Docker Compose memory limits total ~1.6 GB RAM for 2-core / 12 GB laptops.
