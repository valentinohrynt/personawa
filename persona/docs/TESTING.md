# Testing

- **Unit & Critical Regression Tests** (Vitest):
  ```powershell
  pnpm test
  ```
- **Typecheck & Build**:
  ```powershell
  pnpm typecheck
  pnpm build
  ```
- **End-to-End Tests** (Playwright, requires running web/api):
  ```powershell
  pnpm test:e2e
  ```

The WhatsApp burst integration test uses a migrated, seeded disposable database via `PERSONA_REPLY_TEST_DATABASE_URL` and a dedicated Redis instance via `REDIS_TEST_URL`. It replaces provider settings in that database and sends requests to local test HTTP servers.
