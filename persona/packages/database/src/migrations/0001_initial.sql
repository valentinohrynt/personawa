CREATE EXTENSION IF NOT EXISTS pgcrypto;
CREATE EXTENSION IF NOT EXISTS vector;

CREATE TABLE IF NOT EXISTS users (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  username TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  display_name TEXT NOT NULL DEFAULT 'Owner',
  role TEXT NOT NULL DEFAULT 'owner',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS sessions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL UNIQUE,
  csrf_token TEXT NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS sessions_user_idx ON sessions(user_id);

CREATE TABLE IF NOT EXISTS devices (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  gowa_device_id TEXT NOT NULL UNIQUE,
  jid TEXT,
  display_name TEXT,
  status TEXT NOT NULL DEFAULT 'disconnected',
  last_seen_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS contacts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  jid TEXT NOT NULL UNIQUE,
  lid TEXT,
  phone_number TEXT,
  display_name TEXT,
  push_name TEXT,
  is_group BOOLEAN NOT NULL DEFAULT FALSE,
  learning_eligible BOOLEAN NOT NULL DEFAULT TRUE,
  ai_mode TEXT NOT NULL DEFAULT 'inherit',
  takeover_until TIMESTAMPTZ,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS contacts_jid_idx ON contacts(jid);

CREATE TABLE IF NOT EXISTS conversations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  device_id UUID REFERENCES devices(id) ON DELETE SET NULL,
  contact_id UUID NOT NULL REFERENCES contacts(id) ON DELETE CASCADE,
  chat_jid TEXT NOT NULL UNIQUE,
  title TEXT,
  is_group BOOLEAN NOT NULL DEFAULT FALSE,
  learning_eligible BOOLEAN NOT NULL DEFAULT TRUE,
  ai_mode TEXT NOT NULL DEFAULT 'inherit',
  last_message_at TIMESTAMPTZ,
  unread_count INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS conversations_last_msg_idx ON conversations(last_message_at DESC);

CREATE TABLE IF NOT EXISTS messages (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  conversation_id UUID NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
  contact_id UUID NOT NULL REFERENCES contacts(id) ON DELETE CASCADE,
  device_gowa_id TEXT NOT NULL DEFAULT 'default',
  external_message_id TEXT NOT NULL,
  sender_jid TEXT NOT NULL,
  sender_name TEXT,
  direction TEXT NOT NULL,
  authorship TEXT NOT NULL,
  message_type TEXT NOT NULL DEFAULT 'text',
  original_text TEXT NOT NULL DEFAULT '',
  normalized_text TEXT NOT NULL DEFAULT '',
  quoted_external_id TEXT,
  quoted_text TEXT,
  media_metadata JSONB,
  is_forwarded BOOLEAN NOT NULL DEFAULT FALSE,
  is_edited BOOLEAN NOT NULL DEFAULT FALSE,
  is_deleted BOOLEAN NOT NULL DEFAULT FALSE,
  source TEXT NOT NULL DEFAULT 'webhook',
  learning_eligible BOOLEAN NOT NULL DEFAULT TRUE,
  processing_status TEXT NOT NULL DEFAULT 'pending',
  sent_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE UNIQUE INDEX IF NOT EXISTS messages_dedup_idx ON messages(device_gowa_id, conversation_id, external_message_id);
CREATE INDEX IF NOT EXISTS messages_conv_sent_idx ON messages(conversation_id, sent_at DESC);
CREATE INDEX IF NOT EXISTS messages_authorship_idx ON messages(authorship);

CREATE TABLE IF NOT EXISTS message_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  event_type TEXT NOT NULL,
  device_gowa_id TEXT NOT NULL DEFAULT 'default',
  external_event_key TEXT NOT NULL UNIQUE,
  payload JSONB NOT NULL,
  processed BOOLEAN NOT NULL DEFAULT FALSE,
  error TEXT,
  received_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS message_events_processed_idx ON message_events(processed);

CREATE TABLE IF NOT EXISTS outgoing_messages (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  conversation_id UUID NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
  generation_id UUID,
  idempotency_key TEXT NOT NULL UNIQUE,
  external_message_id TEXT,
  content TEXT NOT NULL,
  authorship TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'queued',
  error TEXT,
  sent_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS outgoing_external_id_idx ON outgoing_messages(external_message_id);

CREATE TABLE IF NOT EXISTS conversation_states (
  conversation_id UUID PRIMARY KEY REFERENCES conversations(id) ON DELETE CASCADE,
  revision INTEGER NOT NULL DEFAULT 0,
  working_topic TEXT,
  unresolved_questions JSONB NOT NULL DEFAULT '[]'::jsonb,
  active_entities JSONB NOT NULL DEFAULT '[]'::jsonb,
  takeover_active BOOLEAN NOT NULL DEFAULT FALSE,
  takeover_until TIMESTAMPTZ,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS conversation_summaries (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  conversation_id UUID NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
  summary TEXT NOT NULL,
  from_message_at TIMESTAMPTZ NOT NULL,
  to_message_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
