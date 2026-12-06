// Regenerates a draft for a conversation and prints the produced text,
// so Javanese/language + repetition behaviour can be inspected safely (no send).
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
if (!target) throw new Error('conversation not found');

const res = await fetch(`${BASE}/api/conversations/${target.id}/regenerate`, {
  method: 'POST',
  headers: { 'content-type': 'application/json', cookie, 'x-csrf-token': auth.csrfToken },
  body: JSON.stringify({}),
});
const body = await res.json();
console.log('http', res.status);
if (body.result) {
  console.log('pricing', body.result.pricingSource, 'cost', body.result.estimatedCostUsd);
  console.log('tokens', body.result.promptTokens, '/', body.result.completionTokens, '/ think', body.result.reasoningTokens);
  console.log('action', body.result.structured.action, 'requiresReview', body.result.structured.requiresReview);
  console.log('reply =>', body.result.structured.messages.map((m) => m.content).join(' | '));
} else {
  console.log(JSON.stringify(body));
}
