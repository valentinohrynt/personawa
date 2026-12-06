import { z } from 'zod';
import { OPERATION_MODES } from '@persona/shared';

const BoolEnv = z
  .union([z.boolean(), z.string()])
  .transform((v) => (typeof v === 'boolean' ? v : v.toLowerCase() === 'true'));

const EnvSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  APP_PORT: z.coerce.number().int().positive().default(3100),
  TIMEZONE: z.string().default('Asia/Jakarta'),
  ENCRYPTION_KEY: z.string().min(16).default('dev-only-encryption-key-change-me'),
  SESSION_SECRET: z.string().min(16).default('dev-only-session-secret-change-me'),
  OWNER_USERNAME: z.string().default('owner'),
  OWNER_PASSWORD: z.string().default('persona-dev-password'),
  TRUSTED_ORIGINS: z.string().default('http://localhost:8080,http://localhost:5173'),
  DATABASE_URL: z.string().default('postgresql://persona:persona@localhost:5432/persona'),
  REDIS_URL: z.string().default('redis://localhost:6379'),
  GOWA_BASE_URL: z.string().default('http://localhost:3000'),
  GOWA_BASIC_AUTH_USER: z.string().default('gowa'),
  GOWA_BASIC_AUTH_PASS: z.string().default('gowa'),
  GOWA_DEVICE_ID: z.string().default('default'),
  GOWA_WEBHOOK_SECRET: z.string().default('dev-gowa-webhook-secret'),
  DEFAULT_AI_PROVIDER: z.enum(['openrouter', 'gemini', 'openai_compatible']).default('openrouter'),
  OPENROUTER_API_KEY: z.string().optional().default(''),
  OPENROUTER_MODEL: z.string().default('deepseek/deepseek-v4.1-flash-1017'),
  OPENROUTER_ZDR_ONLY: BoolEnv.default(true),
  GEMINI_API_KEY: z.string().optional().default(''),
  GEMINI_MODEL: z.string().default('gemini-2.5-flash'),
  GEMINI_EMBEDDING_MODEL: z.string().default('gemini-embedding-001'),
  OPENAI_COMPAT_BASE_URL: z.string().optional().default(''),
  OPENAI_COMPAT_API_KEY: z.string().optional().default(''),
  OPENAI_COMPAT_MODEL: z.string().optional().default(''),
  DEFAULT_OPERATION_MODE: z.enum(OPERATION_MODES).default('observe'),
  MESSAGE_BUFFER_MS: z.coerce.number().int().min(500).max(30000).default(3500),
  WORKER_CONCURRENCY: z.coerce.number().int().min(1).max(16).default(2),
  CONTEXT_TOKEN_BUDGET: z.coerce.number().int().min(512).max(32768).default(4096),
  ALLOW_GROUP_AUTO_REPLY: BoolEnv.default(false),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace']).default('info'),
});

export type AppConfig = z.infer<typeof EnvSchema> & {
  trustedOriginsList: string[];
};

export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  const parsed = EnvSchema.parse(env);
  return {
    ...parsed,
    trustedOriginsList: parsed.TRUSTED_ORIGINS.split(',')
      .map((s) => s.trim())
      .filter(Boolean),
  };
}
