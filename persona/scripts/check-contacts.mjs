// Verifies the contacts directory API vs the chat-room list.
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

const get = async (p) => (await fetch(`${BASE}${p}`, { headers: { cookie } })).json();

const people = await get('/api/contacts?type=person&limit=5&sort=recent');
const groups = await get('/api/contacts?type=group&limit=3');
const all = await get('/api/contacts?type=all&limit=1');
const convs = await get('/api/conversations');

console.log('contacts_personal_total', people.total, 'groups_total', groups.total, 'all_total', all.total);
console.log('conversations_total', convs.conversations.length);
console.log('sample_people:');
for (const c of people.contacts) {
  console.log(
    `  ${c.displayName} | phone=${c.phoneNumber ?? '-'} | jid=${c.jid} | lid=${c.lid ?? '-'} | msgs=${c.messageCount} | rel=${c.relationshipType ?? 'unknown'} | learn=${c.learningEligible} | mode=${c.aiMode}`,
  );
}
console.log('sample_groups:');
for (const g of groups.contacts) {
  console.log(`  ${g.displayName} | ${g.jid} | msgs=${g.messageCount}`);
}
