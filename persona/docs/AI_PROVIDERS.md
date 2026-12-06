# AI Providers

Supported providers in `packages/ai`:
1. **OpenRouter**: Default model `deepseek/deepseek-v4.1-flash-1017` (verified against live OpenRouter `/api/v1/models`). Supports `zdrOnly` (`provider: { data_collection: "deny", zdr: true }`).
2. **Google Gemini**: Configurable model (default configured in Dashboard; `gemini-3.8-flash` is a verified official model).
3. **OpenAI-Compatible**: Local or custom endpoints (e.g., Ollama, vLLM) — always priced as `local` (free).

API keys are encrypted at rest with AES-256-GCM (`ENCRYPTION_KEY`) and masked in all API responses and UI views.

## Verified pricing table (`packages/ai/src/pricing.ts`)

Cost is computed per request from **verified** rates, never from a flat guess. Prices are USD per 1M tokens.

| Provider / model | Input | Output (incl. thinking) | Source |
| :--- | :--- | :--- | :--- |
| `gemini:gemini-3.8-flash` (promo → 2026-12-31) | $0.75 | $3.75 | ai.google.dev pricing page |
| `gemini:gemini-3.8-flash` (from 2027-01-01) | $1.50 | $7.50 | ai.google.dev pricing page |
| `gemini:gemini-3.1-flash-lite` | $0.25 | $1.50 | ai.google.dev pricing page |
| `openrouter:deepseek/deepseek-v4.1-flash-1017` | $0.02 | $0.20 | openrouter.ai/api/v1/models |
| `openai_compatible:*` | $0 | $0 | local endpoint |
| any model not in the table | $1.00 | $4.00 | conservative fallback, flagged as `unverified` in the UI |

Behaviour notes:
- Reasoning/thinking tokens are read from `usageMetadata.thoughtsTokenCount` (Gemini) and `usage.completion_tokens_details.reasoning_tokens` (OpenAI-compatible/OpenRouter) and are billed at the output rate.
- Cached input tokens (`cachedContentTokenCount` / `prompt_tokens_details.cached_tokens`) are billed at the cached rate when one is known.
- An unknown model never under-reports: it uses the fallback rate and the Overview card adds `(unverified model)`.

## Thinking / reasoning controls

Dashboard -> **System Settings**:
- `gemini_thinking_level` = `low` (default) | `medium` | `high` — sent as `generationConfig.thinkingConfig.thinkingLevel`. `low` measurably removes billed thinking tokens for short WhatsApp replies (observed: 425 stray tokens per reply became 0).
- `openrouter_reasoning_effort` = `default` | `low` | `medium` | `high` — only sent when not `default`.

`minimal` is intentionally not offered: `gemini-3.8-flash` rejects it (documented error).

## Retry & Failure Handling

| Failure | Behaviour |
| :--- | :--- |
| **AI provider call fails** | `withRetry` in `packages/ai/src/resilience.ts`: up to `ai_providers.max_retries` (default 2 → 3 attempts) with exponential backoff + jitter. 401/403 are not retried; 429/5xx/timeout/malformed-JSON are. A per-provider circuit breaker opens after 5 consecutive failures for 60s. |
| **Background job fails** | Every BullMQ queue uses `DEFAULT_JOB_OPTIONS` (`apps/api/src/queues.ts`): `attempts: 3`, exponential backoff starting at 5s. All job handlers are idempotent (webhook dedupe, import checkpoints, ledger idempotency keys), so retries cannot duplicate writes. Failures are recorded in `job_records` and retryable from the Queues page. |
| **WhatsApp send fails** | `sendTextWithRetry` (`packages/gowa/src/send-policy.ts`) classifies the error instead of retrying blindly (see below). |
| **Send response lost (timeout)** | Marked `uncertain`. Never resent automatically. When WhatsApp echoes the message, `findReconcilableOutgoing` matches it to the `uncertain` ledger row and flips it to `sent`, so it is not misattributed to the owner (no false takeover, no false learning). |
| **Webhook delivery fails** | GOWA retries delivery itself; Persona deduplicates by `external_event_key` so repeats are safe, and GOWA retries are visible in its logs. |

### Send-failure classification

- `retryable` — request never reached WhatsApp (ECONNREFUSED/ENOTFOUND/EAI_AGAIN/socket hang up/GOWA 502-504). Retried up to 3 times with backoff.
- `uncertain` — submitted but outcome unknown (timeout/504/unknown error). **Never** auto-resend, to avoid duplicate messages.
- `permanent` — rejected (400/403/404/422, invalid JID). Not retried.

The resulting status and `[failureClass, attempts=n]` are stored in `outgoing_messages` for auditing.

### Known gap

A message left in `uncertain` state is only reconciled when WhatsApp echoes it. If the echo never arrives (e.g. device offline for hours), it stays `uncertain` and must be reviewed manually in the Conversations view. A scheduled re-check against `GET /chat/{jid}/messages` is not implemented.

## Media Messages

Persona never downloads media (`WHATSAPP_AUTO_DOWNLOAD_MEDIA=false`). Instead it records metadata and tells the model what arrived.

| Kind | GOWA payload field | Text sent to the LLM |
| :--- | :--- | :--- |
| image | `image` (`{url\|path, caption}` or string) | caption, else `[mengirim gambar]` |
| video | `video` | caption, else `[mengirim video]` |
| audio / voice note | `audio` | `[mengirim pesan suara]` |
| document | `document` | caption, else `[mengirim dokumen] <filename>` |
| sticker | `sticker` | `[mengirim stiker]` |
| video note | `video_note` | `[mengirim video singkat]` |
| location / contact / poll | `location` / `contact` / `poll` | `[mengirim lokasi]` / `[mengirim kontak]` / `[membuat polling]` |

Behaviour:
- `messages.messageType` stores the detected kind; `media_metadata` stores the reference (URL or path), filename, mimetype, duration, and coordinates **without** fetching the media.
- `messages.originalText` keeps the raw caption (may be empty); `messages.normalizedText` holds the caption or the neutral placeholder, which is what prompt assembly uses.
- Setting `respond_to_media` (System Settings, default `true`): when `false`, media-only messages (no caption) are stored but **do not trigger a reply**. Messages with a caption are still handled as normal text.
- Placeholders exist so the model cannot invent what a photo contains; it can only react to the fact that media was sent.

## Prompt shape constraint

Gemini rejects conversations that end with a model turn (`400 Requests ending with a model turn are not supported`). `assembleTokenBudgetedPrompt` therefore appends a short instruction turn whenever the newest message is the owner's, which also keeps behaviour consistent for OpenRouter.

