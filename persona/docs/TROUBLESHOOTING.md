# Troubleshooting

- **Docker not running**: Start Docker Desktop and wait for WSL 2 engine readiness before running `.\scripts\start.ps1`.
- **GOWA QR not loading**: Run `.\scripts\logs.ps1 gowa` to inspect WhatsApp Web connection state.
- **AI provider 401/429**: Check **AI Providers** (`/providers`), verify API key and model ID, and use **Test Connection**.
- **Emergency Stop**: Click **Emergency Stop** in the dashboard header to immediately pause `inbound-message` processing.

## Duplicated training examples (fixed 2026-12-05)

Symptom: the Training Dataset page showed the same pair many times (e.g. one pair 9×), and the
count grew on every owner reply.

Root cause: `handleLearningJob` is enqueued on **every** owner reply and re-reads the **last 20
messages** of the conversation, then inserts **all** pairs it can build from that window. Nothing
deduplicated them and `training_examples` had no unique constraint, so each new reply re-inserted
all the older pairs. Measured: 79 rows for 37 unique pairs (53% waste).

Fixes:
- `packages/shared/src/dedupe.ts` → `exampleDedupeHashKey()` builds a stable hash of
  `contact | incoming | response | occurred_at` (whitespace/case normalised).
- Migration `0005_training_examples_dedupe.sql`: adds `dedupe_hash`, backfills it, deletes the
  existing duplicate rows (keeps the earliest), makes the column `NOT NULL`, and creates
  `UNIQUE (contact_id, dedupe_hash)`.
- `apps/worker/src/handlers/learning.ts` inserts with `onConflictDoNothing` on that unique key,
  so re-running the job is idempotent.

Verified: 79 → **37** rows after migration; running the learning job twice more left the count
unchanged (38 including one genuinely new pair from a real reply).


Symptom: a Javanese message got **no reply at all** and the worker logged
`ProviderError: Model did not return valid JSON` three times (all retries), so the job died.

Root cause: Gemini's thinking tokens are billed against `maxOutputTokens`. With the old
value (600) the JSON reply was cut off mid-string — `finishReason: MAX_TOKENS` — and the
parse failed. Javanese/mixed-language prompts think longer, so they failed consistently.

Fixes:
- `responseSchema` is sent to Gemini (`packages/ai/src/providers/gemini.ts`), so the model must
  return the exact JSON contract.
- On `MAX_TOKENS` the provider retries once with a doubled budget (min 2048, cap 8192).
- `ai_providers.max_output_tokens` for Gemini raised to **2048** (schema default updated too).
- Parse errors now report `finish=<reason>` plus a 200-char preview, so truncation is obvious
  instead of a bare "did not return valid JSON".

Verified: the same conversation now answers in Javanese — `"ndek omah iki, opoo?"`
(778 prompt / 35 completion / 638 thinking tokens, `requiresReview: true`).

## Robotic repetition (fixed 2026-12-05)

Symptom: the bot kept opening with "sorry baru buka WA / sori baru liat / sorry baru baca"
even though a human says that once, and then keeps answering normally.

Fixes:
- Prompt now contains explicit **LANGUAGE** and **NO-REPETITION** rules, plus a list of the last
  3 replies already sent to that contact (`REPLIES YOU ALREADY SENT — do NOT repeat`).
- Language mirroring is enforced: Javanese in → Javanese out.
- Sending guard: `isNearDuplicateReply` (`packages/shared/src/dedupe.ts`) compares the new reply
  against the last replies (Jaccard + containment, threshold 0.72). A near-duplicate is **not
  auto-sent**; it stays as a draft for review instead of becoming another robotic repeat.


Everything the owner needs from GOWA is exposed through the authenticated proxy `/api/gowa/*` — the GOWA UI is never required.

| Dashboard page | Route | What it does |
| :--- | :--- | :--- |
| **Chats** | `/conversations` | WA-web-like chat: transcript, manual send (text/media by URL), reply/quote, quick reactions, media download, mark read / archive / pin, AI draft approve/reject, manual takeover, "Why no reply?" diagnostic. |
| **Status** | `/status` | Status/story feed captured from `status@broadcast`, **manual** reply to a status (not AI), media download, and posting a new text status. |
| **Contacts** | `/contacts` | Contact directory (people/groups), inline rename, learning toggle, per-contact AI mode, plus **"Mulai Chat / Tambah Kontak"**: verify a number via `GET /user/check` then send the first message (GOWA has no address-book write API). |
| **WA Tools** | `/wa-tools` | Session status + reconnect/logout, GOWA info & metrics, live WhatsApp contact list (`/user/my/contacts`), group create + info + invite link. |
| **WhatsApp** | `/whatsapp` | QR / pairing code, history import, live connection status. |

### Proxy endpoints (`apps/api/src/routes/gowa.ts`)

```
GET  /api/gowa/status | /metrics | /user | /avatar?phone=
POST /api/gowa/reconnect | /logout
GET  /api/gowa/chats                      (live, paginated through all chats)
GET  /api/gowa/contacts                   (WhatsApp address book)
GET  /api/gowa/check?phone=
POST /api/gowa/send                       {jid, text, replyMessageId?}
POST /api/gowa/send-media                 {jid, kind, url|base64, caption?, filename?}
POST /api/gowa/presence                   {jid, action: start|stop}
POST /api/gowa/messages/:id/react|edit|revoke|forward
GET  /api/gowa/messages/:id/download?phone=
POST /api/gowa/chats/:jid/read|archive|pin
POST /api/gowa/groups | /groups/:jid/participants | /groups/:jid/leave
GET  /api/gowa/groups/:jid | /groups/:jid/invite
GET  /api/gowa/status-feed
POST /api/gowa/status/post | /status/reply
```

Every outgoing message sent through this proxy is also written to our own `messages` table, so the transcript, learning pipeline and AI context stay consistent regardless of whether a human or the bot sent it.

Verified live on 2026-12-05: `gowa_status 200 connected`, `gowa_chats 200 count=427`, `gowa_contacts 200 count=410`, `gowa_metrics 200`.


Two different things, deliberately separate:

| View | Route | What it lists |
| :--- | :--- | :--- |
| **Contacts** | `/contacts` (`GET /api/contacts`) | The directory of **people and groups** (identities). Tabs: Personal / Grup / Semua. Shows real name, phone number, JID (+ LID when known), relationship type, message count, last activity, learning eligibility, and per-contact AI mode. Unnamed entries are shown in monospace so they stand out. |
| **Conversations** | `/conversations` (`GET /api/conversations`) | **Chat rooms** that contain messages, ordered by last activity, with the transcript, drafts and takeover controls. |

Notes:
- The owner's own account ("Message yourself") is excluded from the contact directory: the JID is persisted to `devices.jid` from `GET /app/status` and filtered out.
- Contact names are editable in place (`PATCH /api/contacts/:id`) and propagate to the conversation title. Automatic renames only replace placeholders, so manual names are not overwritten.
- Groups are never named after a participant: the group subject is only used when the event actually carries one.


WhatsApp is migrating contacts to **LIDs**: a user can be addressed as `<number>@lid` instead of `<phone>@s.whatsapp.net`. GOWA's webhook usually reports the phone JID, while its history endpoint (`/chat/{jid}/messages`) can list the *same* chat under the LID. Without handling, one contact becomes two conversations — one showing the saved name, one showing a bare number.

How Persona handles it:
- `contacts.lid` stores the LID learned from webhooks (`payload.from_lid`).
- `ingestNormalizedMessage` resolves any `@lid` chat JID to the canonical phone JID before creating/using a conversation.
- History import skips `@lid` chats whose LID has no known phone mapping, instead of creating a duplicate.
- One-time cleanup for existing duplicates:
  ```powershell
  docker compose cp scripts/merge-lid-duplicates.mjs api:/app/packages/database/merge-lid.mjs
  docker compose exec -T -w /app/packages/database api node merge-lid.mjs           # dry run
  docker compose exec -T -w /app/packages/database api node merge-lid.mjs --apply   # merge
  ```
  A LID conversation is merged only when **≥90%** of its messages are byte-identical (same text and timestamp) to the target conversation, so a genuinely distinct chat is never deleted.

Verified on 2026-12-05: `70703852322905@lid` (178 messages) was 178/178 identical to `628986387989@s.whatsapp.net` ("Keyshia Angelyn", 179 messages) and was merged; `contacts.lid` now records the mapping so future LID events land in the right chat.


Two tools:

**1. Dashboard** -> Conversations -> open a chat -> **Why no reply?** (`GET /api/conversations/:id/diagnose`).
Reports the effective mode, takeover state, whitelist match, emergency stop, media policy, latest message, last generation, and a `blockers[]` list.

**2. CLI**
```powershell
node scripts/check-diagnose.mjs 567878149
node scripts/purge-queue.mjs     # clears settled jobs that can block new ones
```

### Root cause found and fixed (2026-12-05)

`inbound-message` jobs used `jobId: inbound-<conversationId>`. BullMQ rejects `add()` while a job with that id still exists — **including in the completed set**. With `removeOnComplete: { count: 100 }`, the first job per conversation stayed forever, so every later message in that conversation was silently dropped while the webhook still returned `200`. Symptom: the bot replied once, then never again.

Fix: `removeOnComplete: true` + `removeOnFail: true` so the id is freed as soon as the job settles; job history lives in `job_records`. Existing blocking jobs were cleared once with `node scripts/purge-queue.mjs`.

Coalescing is preserved: while a job is still delayed/active, further messages reuse the same id (one reply per burst), because the handler re-reads the latest context anyway.

### Second root cause: repeated / duplicated replies (fixed 2026-12-05)

With `removeOnComplete: true`, the job id was freed the instant a job finished — so three messages 17s apart produced **three separate generations and three WhatsApp sends** within 35 seconds, each phrased almost identically ("sori baru liat…").

Fix — real debounce in `apps/api/src/routes/webhooks.ts`: before enqueuing, the pending delayed job for that conversation is removed and re-added, which **restarts the 3.5s quiet-period timer** on every new message. A burst now yields exactly one reply after the contact stops typing.

Verified: 3 back-to-back signed webhooks (run in `draft` mode) produced **1** new draft.

The queue now uses BullMQ's atomic deduplication. It replaces the delayed job as new messages arrive and keeps a successor when a reply is already generating. A stale generation can therefore be discarded while the successor handles the new messages. Automatic delivery still requires an effective `automatic` mode and a matching whitelist entry when the whitelist is enabled.

### Third root cause: AI replies missing from the transcript (fixed 2026-12-05)

`dispatchAutoReply` sent the message but did not insert it into `messages`; WhatsApp does not reliably echo API-originated sends back through the webhook. Consequences: the UI looked one-sided, the model never saw its own recent replies (so it repeated the same phrasing), and reconciliation had nothing to match.

Fix: `apps/worker/src/handlers/inbound-send.ts` now inserts the sent message into `messages` (`authorship='ai_generated'`, `learningEligible=false`) using the WhatsApp message id, deduplicated by the existing unique index.


