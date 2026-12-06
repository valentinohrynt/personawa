// Persona post-deploy verification script
// Usage: node scripts/verify.mjs
const BASE = process.env.PERSONA_BASE_URL || 'http://localhost:8080';
const USER = process.env.OWNER_USERNAME || 'owner';
const PASS = process.env.OWNER_PASSWORD || 'change-this-strong-password';

const out = [];
function log(k, v) {
  out.push(`${k}=${JSON.stringify(v)}`);
}

const loginRes = await fetch(`${BASE}/api/auth/login`, {
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify({ username: USER, password: PASS }),
});
const cookie = (loginRes.headers.get('set-cookie') || '').split(';')[0];
const H = { cookie };
log('login_status', loginRes.status);

const g = async (p) => {
  const r = await fetch(`${BASE}${p}`, { headers: H });
  return { status: r.status, body: await r.json().catch(() => null) };
};

const overview = await g('/api/overview');
const status = await g('/api/whatsapp/status');
const sys = await g('/api/system');
const provs = await g('/api/providers');

log('overview_gowa_connected', overview.body?.gowa?.connected);
log('gowa_is_connected', status.body?.is_connected);
log('gowa_is_logged_in', status.body?.is_logged_in);
log('operation_mode', overview.body?.operationMode);
log('active_provider', `${overview.body?.aiProvider?.slug}/${overview.body?.aiProvider?.model}`);
log('counts', overview.body?.counts);
log('whitelist_enabled', sys.body?.settings?.reply_whitelist_enabled);
log('whitelist_jids', sys.body?.settings?.reply_whitelist_jids);
log('ai_disclosure_prefix', sys.body?.settings?.ai_disclosure_prefix);
log('gemini_thinking_level', sys.body?.settings?.gemini_thinking_level);
log('openrouter_reasoning_effort', sys.body?.settings?.openrouter_reasoning_effort);
log('performance_pricing', overview.body?.performance?.pricing);
log('performance_tokens', {
  prompt: overview.body?.performance?.promptTokens,
  completion: overview.body?.performance?.completionTokens,
  reasoning: overview.body?.performance?.reasoningTokens,
  cost: overview.body?.performance?.estimatedCostUsd,
});
log('providers', (provs.body?.providers || []).map((p) => `${p.slug}:${p.model}:active=${p.isActive}:key=${p.maskedKey || 'none'}`));

console.log(out.join('\n'));
