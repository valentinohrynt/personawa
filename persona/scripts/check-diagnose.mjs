// Checks the "why no reply?" diagnostic endpoint for a chat JID.
// Usage: node scripts/check-diagnose.mjs [jidFragment]
const BASE = process.env.PERSONA_BASE_URL || 'http://localhost:8080';
const frag = process.argv[2] || '567878149';

const login = await fetch(`${BASE}/api/auth/login`, {
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify({
    username: process.env.OWNER_USERNAME || 'owner',
    password: process.env.OWNER_PASSWORD || 'change-this-strong-password',
  }),
});
const auth = await login.json();
const cookie = (login.headers.get('set-cookie') || '').split(';')[0];

const convs = await (await fetch(`${BASE}/api/conversations`, { headers: { cookie } })).json();
const target = convs.conversations.find((c) => c.chatJid.includes(frag));
if (!target) {
  console.error('conversation not found');
  process.exit(1);
}

const res = await fetch(`${BASE}/api/conversations/${target.id}/diagnose`, { headers: { cookie } });
console.log('status', res.status);
console.log(JSON.stringify(await res.json(), null, 2));
