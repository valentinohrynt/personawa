# GOWA Integration & WhatsApp Pairing

Persona pins `aldinokemal2104/go-whatsapp-web-multidevice:v9.8.0` on an internal Docker network.

## Pairing
1. Open Dashboard -> **WhatsApp** (`/whatsapp`).
2. Click **Get QR Code** (or enter phone number and click **Pair Code**).
3. Scan with WhatsApp -> Linked Devices.
4. `WHATSAPP_FULL_HISTORY_SYNC=true` requests available history on new pairing.

## Online presence

Persona sets `WHATSAPP_PRESENCE_ON_CONNECT=available` and disables `WHATSAPP_PRESENCE_PULSE_ENABLED`. The linked device announces itself as online whenever GOWA connects. GOWA documents that this can suppress phone push notifications while the device is online.

## Live messages and status sync

New messages enter through the signed webhook and update open dashboards over the authenticated event stream. Use the manual history import to mirror older chats stored in GOWA.

The Status page refreshes active statuses from GOWA every 15 seconds and has a manual refresh button. Add `docker-compose.gowa-status.yml` to `COMPOSE_FILE` to build the pinned GOWA image with support for indexing active statuses from the linked device's initial status history. It also indexes recent snapshots already saved by that exact device. WhatsApp controls which statuses a linked device receives.

## Security & Limitations
- GOWA is an unofficial WhatsApp Web multidevice client; avoid bulk or unsolicited messaging to reduce account restriction risk.
- Automatic media downloads are disabled by default (`WHATSAPP_AUTO_DOWNLOAD_MEDIA=false`).
- Webhooks are authenticated via `X-Hub-Signature-256` using `GOWA_WEBHOOK_SECRET`.
