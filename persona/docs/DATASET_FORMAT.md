# Dataset Format & Export

`packages/memory/src/dataset-generator.ts` builds conversational pairs only from verified `owner_human` and `ai_approved_edited` responses, excluding `ai_generated`, `unknown`, forwarded messages, and sensitive credentials (OTPs, API keys, card numbers).

Supported export formats via `/api/datasets/export?format=...`:
- `jsonl`
- `json`
- `csv`
- `openai_sft` (`{"messages":[{"role":"user"|"assistant","content":...}]}`)
- `gemini_sft` (`{"contents":[{"role":"user"|"model","parts":[{"text":...}]}]}`)
