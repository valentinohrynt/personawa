# Personality Learning Engine

`packages/memory/src/style-analyzer.ts` computes deterministic writing-style metrics from verified `owner_human` messages:
- Preferred languages (`id`, `en`, code-switching)
- Average message length & messages per turn
- Lowercase ratio, emoji frequency, question ratio, Indonesian slang (`yg`, `gak`, `bgt`, `udh`, `blm`, `kalo`, etc.)

Profiles are versioned in `personality_profile_versions` and support one-click rollback in **Personality Studio** (`/personality`).

Replies use the active writing profile. When it has no analyzed samples, Persona computes a summary from recent eligible owner messages. A first-time contact starts with this aggregate style and their current messages. Saved examples and personal memories are retrieved for that contact, alongside owner-approved global memories.

Auto-learning collects eligible WhatsApp replies that you write yourself and AI drafts you edit and send. Turning off auto-learning pauses new examples. The model provider uses these examples as prompt context without a fine-tuning job.
