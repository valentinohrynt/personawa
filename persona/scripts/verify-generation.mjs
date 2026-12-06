// Generates ONE draft reply via the API (no WhatsApp message is sent) to prove
// thinking-level + reasoning-token capture + verified pricing end to end.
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

const convs = await (await fetch(`${BASE}/api/conversations`, { headers: { cookie } })).json();
const target = convs.conversations?.[0];
if (!target) {
  console.error('No conversation available');
  process.exit(1);
}

const res = await fetch(`${BASE}/api/conversations/${target.id}/regenerate`, {
  method: 'POST',
  headers: { 'content-type': 'application/json', cookie, 'x-csrf-token': auth.csrfToken },
  body: JSON.stringify({}),
});
const body = await res.json();
if (!res.ok) {
  console.error('generate_failed', res.status, JSON.stringify(body));
  process.exit(1);
}

console.log('conversation', target.title ?? target.chatJid);
console.log('provider', `${body.result.providerSlug}/${body.result.model}`);
console.log('pricingSource', body.result.pricingSource);
console.log('promptTokens', body.result.promptTokens);
console.log('completionTokens', body.result.completionTokens);
console.log('reasoningTokens', body.result.reasoningTokens);
console.log('totalTokens', body.result.totalTokens);
console.log('estimatedCostUsd', body.result.estimatedCostUsd);
console.log('latencyMs', body.result.latencyMs);
