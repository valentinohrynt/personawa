# Privacy & Security

- **Authentication**: Owner password hashed with `crypto.scrypt`; `httpOnly` `SameSite=Lax` session cookie + CSRF token (`x-csrf-token`).
- **Secrets at Rest**: AI provider API keys encrypted with AES-256-GCM (`ENCRYPTION_KEY`) and masked in all API responses.
- **Prompt Injection Defense**: Inbound contact messages are wrapped in `<untrusted_message>` tags; `detectPromptInjection` flags suspicious payloads and `validateAiOutputSafety` blocks leaked secrets.
- **Network Isolation**: PostgreSQL, Redis, and GOWA are bound only to the internal Docker network; Dashboard binds to `127.0.0.1:8080` by default.

## Reply Whitelist (bot hanya membalas kontak terpilih)

Settings keys (Dashboard -> **System Settings**):
- `reply_whitelist_enabled` (boolean, default `false`)
- `reply_whitelist_jids` (string[], default `[]` — chat JIDs seperti `628xxxx@s.whatsapp.net`)

Enforcement dilakukan pada **dua lapis**, sehingga tidak dapat dilewati:
1. `apps/api/src/routes/webhooks.ts` — pesan dari chat yang tidak ada di whitelist tidak pernah masuk queue `inbound-message`.
2. `apps/worker/src/handlers/inbound-context.ts` — worker memeriksa ulang whitelist sebelum generate, sehingga job lama/tertunda pun tidak membalas.

Jika whitelist aktif dan daftar kosong, bot **tidak membalas siapa pun**.

## AI Disclosure Prefix

`ai_disclosure_prefix` menambahkan teks di awal setiap balasan otomatis (mode `automatic`).

Status saat ini: **kosong** (`""`) — balasan dikirim apa adanya tanpa label AI.

- Ubah lewat Dashboard -> **System Settings** -> **AI Disclosure Prefix**, atau via CLI:
  ```powershell
  node scripts/set-setting.mjs ai_disclosure_prefix '""'
  node scripts/set-setting.mjs ai_disclosure_prefix '"[Persona AI] "'
  ```
- Catatan: tanpa label, penerima tidak bisa membedakan balasan bot dan asli dari Anda. Ini pilihan sadar Anda sebagai owner; pertimbangkan risikonya (mis. kesan tidak transparan atau potensi penyalahgunaan identitas).


