// Smoke-tests the GOWA proxy endpoints (read-only paths only).
const BASE = process.env.PERSONA_BASE_URL || 'http://localhost:8080';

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
const get = async (p) => {
  const r = await fetch(`${BASE}${p}`, { headers: { cookie } });
  let body = null;
  try { body = await r.json(); } catch { body = null; }
  return { status: r.status, body };
};

const status = await get('/api/gowa/status');
console.log('gowa_status', status.status, JSON.stringify(status.body?.status ?? null));

const chats = await get('/api/gowa/chats');
console.log('gowa_chats', chats.status, 'count=', chats.body?.chats?.length ?? 0);

const contacts = await get('/api/gowa/contacts');
console.log('gowa_contacts', contacts.status, 'count=', contacts.body?.contacts?.length ?? 0);

const feed = await get('/api/gowa/status-feed');
console.log('gowa_status_feed', feed.status, 'count=', feed.body?.statuses?.length ?? 0);

const metrics = await get('/api/gowa/metrics');
console.log('gowa_metrics', metrics.status, 'keys=', Object.keys(metrics.body ?? {}).slice(0, 6).join(','));
