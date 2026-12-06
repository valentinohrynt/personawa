// Generic runtime settings updater.
// Usage: node scripts/set-setting.mjs <key> <jsonValue>
// Examples:
//   node scripts/set-setting.mjs ai_disclosure_prefix '""'
//   node scripts/set-setting.mjs reply_whitelist_enabled true
//   node scripts/set-setting.mjs reply_whitelist_jids '["628123@s.whatsapp.net"]'
const BASE = process.env.PERSONA_BASE_URL || 'http://localhost:8080';

const key = process.argv[2];
const rawValue = process.argv[3];
if (!key || rawValue === undefined) {
  console.error('Usage: node scripts/set-setting.mjs <key> <jsonValue>');
  process.exit(1);
}

let value;
try {
  value = JSON.parse(rawValue);
} catch {
  value = rawValue;
}

const login = await fetch(`${BASE}/api/auth/login`, {
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify({
    username: process.env.OWNER_USERNAME || 'owner',
    password: process.env.OWNER_PASSWORD || 'change-this-strong-password',
  }),
});
if (!login.ok) {
  console.error('Login failed', login.status, await login.text());
  process.exit(1);
}
const body = await login.json();
const cookie = (login.headers.get('set-cookie') || '').split(';')[0];

const res = await fetch(`${BASE}/api/system`, {
  method: 'PUT',
  headers: { 'content-type': 'application/json', cookie, 'x-csrf-token': body.csrfToken },
  body: JSON.stringify({ [key]: value }),
});
console.log(`set ${key} = ${JSON.stringify(value)} -> HTTP ${res.status} ${await res.text()}`);
