// Simulates signed GOWA inbound webhooks to verify the reply pipeline end-to-end
// WITHOUT sending any WhatsApp message (run while operation_mode=draft).
// Usage: node scripts/simulate-inbound.mjs <chatJid> [count]
import crypto from 'node:crypto';
import fs from 'node:fs';

const chatJid = process.argv[2] || '628567878149@s.whatsapp.net';
const count = Number(process.argv[3] || 2);
const fromMe = process.argv.includes('--from-me');
const base = process.env.PERSONA_BASE_URL || 'http://localhost:8080';

const env = fs.readFileSync('.env', 'utf8');
const secret = /^GOWA_WEBHOOK_SECRET=(.*)$/m.exec(env)?.[1]?.trim();
if (!secret) throw new Error('GOWA_WEBHOOK_SECRET not found in .env');

const login = await fetch(`${base}/api/auth/login`, {
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify({
    username: process.env.OWNER_USERNAME || 'owner',
    password: process.env.OWNER_PASSWORD || 'change-this-strong-password',
  }),
});
const auth = await login.json();
const cookie = (login.headers.get('set-cookie') || '').split(';')[0];
const headers = { 'content-type': 'application/json', cookie, 'x-csrf-token': auth.csrfToken };

const convs = await (await fetch(`${base}/api/conversations`, { headers: { cookie } })).json();
const target = convs.conversations.find((c) => c.chatJid === chatJid);
if (!target) throw new Error(`conversation not found for ${chatJid}`);

const before = (await (await fetch(`${base}/api/conversations/${target.id}/messages`, { headers: { cookie } })).json()).drafts.length;
console.log(`conversation=${target.id} drafts_before=${before}`);

const stamp = Date.now();
for (let i = 0; i < count; i++) {
  const body = JSON.stringify({
    event: 'message',
    device_id: 'default',
    payload: {
      id: `SIM-${stamp}-${i}`,
      chat_id: chatJid,
      from: chatJid,
      from_name: 'Simulasi',
      timestamp: new Date(Date.now() + i * 1000).toISOString(),
      is_from_me: fromMe,
      body: i === 0 ? 'tes bot, bales dong' : 'halo?',
    },
  });
  const sig = 'sha256=' + crypto.createHmac('sha256', secret).update(body).digest('hex');
  const res = await fetch(`${base}/api/webhooks/gowa`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-hub-signature-256': sig },
    body,
  });
  console.log(`webhook#${i} -> ${res.status} ${await res.text()}`);
}

console.log('waiting 12s for buffered jobs...');
await new Promise((r) => setTimeout(r, 12_000));

const after = (await (await fetch(`${base}/api/conversations/${target.id}/messages`, { headers: { cookie } })).json()).drafts;
console.log(`drafts_after=${after.length} (new=${after.length - before})`);
for (const d of after.slice(0, 4)) {
  console.log(`  status=${d.status} action=${d.action} conf=${d.confidence} text=${JSON.stringify(d.generatedMessages?.[0]?.content ?? '').slice(0, 90)}`);
}
