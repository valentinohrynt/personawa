// Seed new settings keys + enable whitelist on the running instance
const BASE = process.env.PERSONA_BASE_URL || 'http://localhost:8080';
const login = await fetch(`${BASE}/api/auth/login`, {
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify({
    username: process.env.OWNER_USERNAME || 'owner',
    password: process.env.OWNER_PASSWORD || 'change-this-strong-password',
  }),
});
const body = await login.json();
const cookie = (login.headers.get('set-cookie') || '').split(';')[0];

const res = await fetch(`${BASE}/api/system`, {
  method: 'PUT',
  headers: { 'content-type': 'application/json', cookie, 'x-csrf-token': body.csrfToken },
  body: JSON.stringify({ reply_whitelist_enabled: true, reply_whitelist_jids: [] }),
});
console.log('seed_whitelist_status', res.status, await res.text());
