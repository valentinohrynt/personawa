# Persona Implementation Status

- [x] Phase 1: Workspace & Windows environment inspection
- [x] Phase 2: GOWA v9.8.0 OpenAPI & OpenRouter model verification
- [x] Phase 3: Monorepo & shared packages (`shared`, `config`)
- [x] Phase 4: Database schemas & migrations (`database`)
- [x] Phase 5: GOWA integration (`gowa`)
- [x] Phase 6: AI provider adapters (`ai`)
- [x] Phase 7: Memory, embeddings, personality & dataset engine (`memory`)
- [x] Phase 8: API server, webhooks & auth (`api`)
- [x] Phase 9: BullMQ background workers (`worker`)
- [x] Phase 10: React + Vite + Tailwind Dashboard (`web`)
- [x] Phase 11: Docker Compose & Cloudflare Tunnel (`infrastructure`)
- [x] Phase 12: Windows PowerShell scripts & backup/restore (`scripts`)
- [x] Phase 13: Unit, regression & E2E tests (`tests`)
- [x] Phase 14: CI/CD & Documentation (`docs`, `.github`)
- [x] Phase 15: Full build, typecheck & test verification

## Post-launch additions
- [x] `WHATSAPP_AUTO_MARK_READ=true` (auto-read incoming WhatsApp messages via GOWA)
- [x] Reply whitelist (`reply_whitelist_enabled` / `reply_whitelist_jids`) enforced in webhook + worker
- [x] Editable `ai_disclosure_prefix` in System Settings
- [x] Live GOWA status in Overview (queries GOWA API instead of stale DB row)
- [x] `device.logged_out` / ban webhook events persisted to `devices`
- [x] GOWA device auto-provision + QR proxied as data URL
- [x] `scripts/verify.mjs` runtime verification helper
- [x] `scripts/set-setting.mjs` CLI settings updater
- [x] `ai_disclosure_prefix` set to empty (no AI label on outgoing replies)
- [x] Verified per-model pricing table (`packages/ai/src/pricing.ts`) replacing flat-rate guesses
- [x] Reasoning/thinking token capture (`thoughtsTokenCount`, `reasoning_tokens`) + `ai_usage.reasoning_tokens` column (migration `0004`)
- [x] Configurable `gemini_thinking_level` (default `low`) and `openrouter_reasoning_effort`
- [x] Fixed Gemini `400 Requests ending with a model turn are not supported` (prompt now always ends with a user turn)
- [x] Overview shows tokens in/out/think, verified cost, and price per 1M
- [x] `scripts/verify-generation.mjs` end-to-end generation cost check
- [x] BullMQ retry policy: `attempts: 3` + exponential backoff on all queues (`DEFAULT_JOB_OPTIONS`)
- [x] Fixed inbound jobId dedupe that could silently drop later messages (`removeOnComplete: true`)
- [x] `sendTextWithRetry` + failure classification (`retryable` / `uncertain` / `permanent`) for all WhatsApp sends
- [x] Reconciliation of `uncertain` sends via echoed message + ledger content match (no false owner-authorship)
- [x] nginx now re-resolves the `api` upstream (fixes 502 after `api` recreated without restarting `web`)
- [x] Media awareness: image/video/audio/document/sticker/video_note/location/contact/poll detected from the GOWA payload, stored as `messages.messageType` + `media_metadata`, and surfaced to the LLM as caption or neutral placeholder
- [x] `respond_to_media` setting (default true) to ignore media-only messages
- [x] **Fixed "bot replied once then stopped"**: BullMQ `jobId` collision with completed jobs silently dropped later messages; now `removeOnComplete/removeOnFail: true` + `scripts/purge-queue.mjs` cleanup
- [x] `GET /api/conversations/:id/diagnose` + Dashboard "Why no reply?" card
- [x] Diagnostic scripts: `check-diagnose.mjs`, `simulate-inbound.mjs` (signed synthetic webhooks, safe in draft mode)
- [x] **Debounce fixed**: pending job is re-queued on each new message so a burst yields ONE reply (verified 3 messages → 1 draft) instead of one reply per message
- [x] **AI replies recorded in `messages`** (`authorship='ai_generated'`, `learningEligible=false`) so the model sees its own recent replies and stops repeating phrasing
- [x] **LID duplicate handling**: `contacts.lid` learned from webhooks, `@lid` chat JIDs resolved to the canonical phone JID on ingest, history import skips unmapped LID chats, `scripts/merge-lid-duplicates.mjs` to merge existing duplicates (verified: 178/178 identical → merged)
- [x] **Contacts directory page** (`/contacts`, `GET /api/contacts`): people/groups with phone, JID+LID, relationship, message count, last activity, learning toggle, per-contact AI mode; separate from the chat-room list
- [x] Owner's own account excluded from contacts (`devices.jid` learned from `GET /app/status`)
- [x] Editable contact names (`PATCH /api/contacts/:id`) with placeholder-only auto-rename; groups no longer named after a participant
- [x] **GOWA parity proxy** `/api/gowa/*`: status/metrics/user/avatar, reconnect/logout, live chats (427) & contacts (410), send text/media, react/edit/revoke/forward/download, chat read/archive/pin, groups (create/info/participants/invite/leave), status feed/post/reply
- [x] **Status page** (`/status`): status feed from `status@broadcast`, manual reply (non-AI), media download, post text status
- [x] **WA Tools page** (`/wa-tools`): session control, GOWA info & metrics, WhatsApp contacts, group creation & invite link
- [x] **Chats UI upgrade**: reply-quote, quick reactions, media download, chat actions (read/archive/pin), Enter-to-send, action error surface
- [x] **New chat / add contact**: `GET /user/check` verification + first message creates the contact and conversation
- [x] **Fixed silent reply loss on Javanese/mixed prompts**: Gemini `finishReason=MAX_TOKENS` truncated the JSON; now `responseSchema` + auto-retry with larger budget + `maxOutputTokens=2048`
- [x] **Fixed robotic repetition**: NO-REPETITION + LANGUAGE prompt rules, last-3-own-replies block, and a near-duplicate send guard (draft instead of repeat)
- [x] **Fixed duplicated training examples**: `dedupe_hash` + `UNIQUE(contact_id, dedupe_hash)` (migration `0005`) and idempotent inserts in the learning job — 79 rows collapsed to 37


