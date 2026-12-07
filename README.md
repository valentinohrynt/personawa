# PersonaWA

**A self-hosted, adaptive AI assistant for WhatsApp.**

PersonaWA combines a personalized conversational AI engine with a WhatsApp Web gateway. It learns from owner-authored conversations and approved examples to generate context-aware replies that reflect the owner's writing style, language preferences, and relationship-specific communication patterns.

![TypeScript](https://img.shields.io/badge/TypeScript-3178C6?style=flat-square&logo=typescript&logoColor=white)
![React](https://img.shields.io/badge/React-20232A?style=flat-square&logo=react)
![Node.js](https://img.shields.io/badge/Node.js-22%2B-339933?style=flat-square&logo=node.js&logoColor=white)
![Go](https://img.shields.io/badge/Go-GOWA-00ADD8?style=flat-square&logo=go&logoColor=white)
![PostgreSQL](https://img.shields.io/badge/PostgreSQL-pgvector-4169E1?style=flat-square&logo=postgresql&logoColor=white)
![Redis](https://img.shields.io/badge/Redis-BullMQ-DC382D?style=flat-square&logo=redis&logoColor=white)
![Docker](https://img.shields.io/badge/Docker-Compose-2496ED?style=flat-square&logo=docker&logoColor=white)

## Third-party disclaimer

> **GOWA is not my original work.** The WhatsApp gateway included in this repository, [Go WhatsApp Web MultiDevice (GOWA)](https://github.com/aldinokemal/go-whatsapp-web-multidevice), was originally created by [Aldino Kemal (@aldinokemal)](https://github.com/aldinokemal) and developed with its upstream contributors.
>
> PersonaWA integrates GOWA as its WhatsApp connectivity layer. I do not claim authorship or ownership of GOWA. My work concerns the Persona application and its integration with the gateway. All credit for the original GOWA project belongs to its creator and contributors.
>
> GOWA is distributed under the [MIT License](gowa/LICENCE.txt). Its original copyright and license notices are retained. PersonaWA is an independent project and is not affiliated with or endorsed by GOWA's upstream maintainers, WhatsApp, or Meta.

## Features

- **Adaptive personality** — analyze writing style, slang, message length, multilingual habits and communication patterns; maintain versioned personality profiles.
- **Personal memory** — retrieve relevant, contact-scoped memories and examples using PostgreSQL and pgvector, alongside owner-approved global memories.
- **Conversation history** — import available GOWA history or WhatsApp text exports with deduplication and resumable imports.
- **Flexible reply modes** — disabled, observe, draft, assisted, automatic and manual takeover; contact and conversation overrides.
- **Multi-provider AI** — OpenRouter, Google Gemini and OpenAI-compatible endpoints, with configurable models, token budgets, retries and usage reporting.
- **WhatsApp management** — pair a device, view conversations and contacts, send messages and media manually, manage groups and interact with available statuses.
- **Web dashboard** — conversation management, personality studio, memory, datasets, evaluation, provider configuration, diagnostics and queue monitoring.
- **Operational safeguards** — reply whitelist, message debouncing, deduplication, send reconciliation, signed webhooks and separation of human-authored and AI-generated messages.

## How it learns

PersonaWA uses eligible human-authored messages and edited, approved drafts to build style profiles and contextual examples. Relevant examples and memories are retrieved at generation time and passed to the configured language model. This is a retrieval-augmented approach, not a model-weight fine-tuning job.

Historical imports do not trigger outgoing AI replies. Automatically generated messages are tracked separately to avoid treating them as human training examples.

## Architecture

```mermaid
flowchart TD
    WA[WhatsApp linked device] <-->|WhatsApp Web| GOWA[GOWA gateway]
    GOWA -->|Signed webhooks| API[Express API]
    API -->|Jobs| REDIS[(Redis / BullMQ)]
    REDIS --> WORKER[Background worker]
    API <--> DB[(PostgreSQL + pgvector)]
    WORKER <--> DB
    WORKER <-->|Generation and embeddings| AI[Configured AI providers]
    WORKER -->|Send / reconcile| GOWA
    WEB[React dashboard / Nginx] <-->|REST + SSE| API
```

| Layer | Technology |
| --- | --- |
| Dashboard | React, Vite, Tailwind CSS v4, Nginx |
| API | Node.js 22+, Express, TypeScript |
| Background processing | Redis 7.4, BullMQ |
| Database and vector retrieval | PostgreSQL 17, pgvector, Drizzle ORM |
| WhatsApp gateway | GOWA, Go, whatsmeow |
| AI integration | OpenRouter, Gemini, OpenAI-compatible adapters |
| Deployment | Docker Compose, optional Cloudflare Tunnel |
| Testing | Vitest, Playwright |

## Repository structure

```text
personawa/
├── gowa/                         # GOWA gateway source and documentation
│   ├── src/                      # Go application
│   └── docs/                     # Gateway API and integration references
└── persona/                      # Main Persona application
    ├── apps/
    │   ├── api/                  # REST API, authentication, webhooks, SSE
    │   ├── web/                  # React dashboard
    │   └── worker/               # AI, history, learning and delivery jobs
    ├── packages/
    │   ├── ai/                   # Provider adapters and prompt assembly
    │   ├── config/               # Environment validation
    │   ├── database/             # Schema and migrations
    │   ├── gowa/                 # Gateway client and webhook adapter
    │   ├── memory/               # Retrieval, personality and evaluation
    │   └── shared/               # Shared types, parsing and utilities
    ├── infrastructure/           # Docker and Cloudflare configuration
    ├── scripts/                  # Setup, diagnostics, backup and maintenance
    ├── tests/                    # Unit, regression, integration and E2E
    └── docs/                     # Application documentation
```

The default Persona Compose stack uses the pinned GOWA v9.8.0 container image; it does not require building the sibling `gowa/` source directory. An optional Compose override builds a patched gateway for status history support.

## Getting started

### Prerequisites

- Windows 11 with WSL 2 and Docker Desktop running (documented setup).
- Git.
- Node.js 22 or newer.
- A WhatsApp account you are authorized to link.
- An AI provider API key or a reachable compatible inference endpoint for AI generation.

### 1. Clone and initialize

From PowerShell:

```powershell
git clone https://github.com/valentinohrynt/personawa.git
cd personawa\persona
.\scripts\setup.ps1
```

The setup script creates `.env` from `.env.example` if needed and generates initial encryption, session and webhook secrets.

### 2. Configure the environment

Edit `persona/.env` before starting. Set strong owner, database, Redis and GOWA passwords, and ensure the corresponding connection URLs use matching credentials.

| Configuration | Environment variables |
| --- | --- |
| Dashboard login | `OWNER_USERNAME`, `OWNER_PASSWORD` |
| Application security | `ENCRYPTION_KEY`, `SESSION_SECRET` |
| PostgreSQL | `POSTGRES_USER`, `POSTGRES_PASSWORD`, `POSTGRES_DB`, `DATABASE_URL` |
| Redis | `REDIS_PASSWORD`, `REDIS_URL` |
| GOWA | `GOWA_BASE_URL`, `GOWA_BASIC_AUTH_USER`, `GOWA_BASIC_AUTH_PASS`, `GOWA_WEBHOOK_SECRET` |
| AI providers | `DEFAULT_AI_PROVIDER`, provider-specific keys, endpoints and models |
| Reply behavior | `DEFAULT_OPERATION_MODE`, `ALLOW_GROUP_AUTO_REPLY`, `MESSAGE_BUFFER_MS` |

See [the environment template](persona/.env.example) for the complete list. Never commit the populated environment file or credentials.

### 3. Start the services

```powershell
.\scripts\start.ps1
```

Open **http://localhost:8080** and sign in using the configured owner credentials. PostgreSQL, Redis and GOWA run on the internal Docker network; the dashboard binds to localhost by default.

### 4. Connect WhatsApp and configure AI

1. Open **WhatsApp** in the dashboard, request a QR or pairing code and link the device using WhatsApp's Linked Devices screen.
2. Configure an AI provider and model in the dashboard.
3. Import available conversation history from GOWA or a WhatsApp text export where appropriate and authorized.
4. Review personality profiles and memories, then test generated replies in draft mode.
5. Enable a reply whitelist and an AI disclosure prefix before using automatic replies with consenting contacts.

Fresh installations default to observe mode with group auto-replies disabled. Review contact and conversation overrides before enabling automation.

## Maintenance

Run these commands from `persona/` using PowerShell.

| Task | Command |
| --- | --- |
| Inspect services | `.\scripts\status.ps1` |
| View logs | `.\scripts\logs.ps1` |
| Run health checks | `.\scripts\health-check.ps1` |
| Verify runtime settings | `node scripts/verify.mjs` |
| Restart | `.\scripts\restart.ps1` |
| Stop | `.\scripts\stop.ps1` |
| Create a backup | `.\scripts\backup.ps1` |

See the [backup and restore guide](persona/docs/BACKUP_RESTORE.md) before restoring or transferring data.

## Development and testing

From `persona/`, with Node.js 22+ and the pnpm version declared in [package.json](persona/package.json):

```sh
pnpm install --frozen-lockfile
pnpm typecheck
pnpm build
pnpm test
pnpm test:regression
```

Integration tests require dedicated test database and Redis instances. Playwright tests require the application to be running. See [testing instructions](persona/docs/TESTING.md) for details.

## Documentation

| Guide | Description |
| --- | --- |
| [Persona README](persona/README.md) | Application-specific quick start |
| [Architecture](persona/docs/ARCHITECTURE.md) | System design and data flow |
| [Windows setup](persona/docs/WINDOWS_SETUP.md) | Installation, autostart and LAN access |
| [GOWA setup](persona/docs/GOWA_SETUP.md) | WhatsApp pairing and gateway configuration |
| [History import](persona/docs/HISTORY_IMPORT.md) | GOWA synchronization and text exports |
| [AI providers](persona/docs/AI_PROVIDERS.md) | Model configuration and failure handling |
| [Personality engine](persona/docs/PERSONALITY_ENGINE.md) | Style analysis and adaptive learning |
| [Memory architecture](persona/docs/MEMORY_ARCHITECTURE.md) | Memory and retrieval |
| [Dataset format](persona/docs/DATASET_FORMAT.md) | Training example format |
| [Privacy and security](persona/docs/PRIVACY_SECURITY.md) | Authentication and safeguards |
| [Deployment](persona/docs/DEPLOYMENT.md) | Hosting and network configuration |
| [Backup and restore](persona/docs/BACKUP_RESTORE.md) | Data protection and recovery |
| [Troubleshooting](persona/docs/TROUBLESHOOTING.md) | Common runtime issues |
| [GOWA documentation](gowa/readme.md) | Gateway features and upstream documentation |

## Privacy and responsible use

PersonaWA handles sensitive conversation data. Use it only with accounts and conversation data you are authorized to process. Inform recipients when automated replies are used, respect their consent, and avoid unsolicited or bulk messaging.

Self-hosting does not necessarily mean all inference is local: when an external AI provider is configured, relevant prompt context may be transmitted to that provider. Review its data-handling policies and restrict access to the dashboard, backups and WhatsApp session data.

GOWA is an unofficial WhatsApp Web client, not the official WhatsApp Business Platform. Its functionality depends on linked-device access, and automated use may result in account restrictions. History and status availability depend on what WhatsApp supplies to the linked device.

## Credits and licensing

- **PersonaWA / Persona** — maintained by [Valentino Hariyanto](https://github.com/valentinohrynt).
- **GOWA** — third-party software originally created by [Aldino Kemal](https://github.com/aldinokemal) and maintained with upstream contributors. See the [original project](https://github.com/aldinokemal/go-whatsapp-web-multidevice) and its [MIT license](gowa/LICENCE.txt).

The GOWA license applies to that component. No separate license for the Persona application is declared in this repository.
