// Read-only diagnostic: why was a conversation not answered?
// Usage: node scripts/diagnose-reply.mjs [jidFragment]
import fs from 'node:fs';
import pg from 'pg';

const frag = process.argv[2] || '567878149';
const url = process.env.DATABASE_URL || 'postgresql://persona:persona_change_me@localhost:5432/persona';

const out = [];
const log = (...a) => out.push(a.join(' '));

async function main() {
  const pool = new pg.Pool({ connectionString: url });

  const conv = await pool.query(
    `SELECT c.id, c.chat_jid, c.ai_mode, c.learning_eligible,
            cs.takeover_active, cs.takeover_until, cs.revision
       FROM conversations c
       LEFT JOIN conversation_states cs ON cs.conversation_id = c.id
      WHERE c.chat_jid LIKE $1`,
    [`%${frag}%`],
  );
  log('=== conversation ===');
  for (const r of conv.rows) {
    log(JSON.stringify({
      id: r.id,
      chat_jid: r.chat_jid,
      ai_mode: r.ai_mode,
      takeover_active: r.takeover_active,
      takeover_until: r.takeover_until,
      revision: r.revision,
    }));
  }

  const gen = await pool.query(
    `SELECT g.action, g.status, g.confidence, g.latency_ms, g.created_at,
            g.generated_messages::text AS msgs
       FROM ai_generations g
       JOIN conversations c ON c.id = g.conversation_id
      WHERE c.chat_jid LIKE $1
      ORDER BY g.created_at DESC LIMIT 5`,
    [`%${frag}%`],
  );
  log('=== ai_generations (last 5) ===');
  if (gen.rows.length === 0) log('(none — generation never ran)');
  for (const r of gen.rows) log(JSON.stringify(r));

  const out0 = await pool.query(
    `SELECT o.status, o.authorship, o.content, o.error, o.created_at
       FROM outgoing_messages o
       JOIN conversations c ON c.id = o.conversation_id
      WHERE c.chat_jid LIKE $1
      ORDER BY o.created_at DESC LIMIT 5`,
    [`%${frag}%`],
  );
  log('=== outgoing_messages (last 5) ===');
  if (out0.rows.length === 0) log('(none — nothing was ever sent)');
  for (const r of out0.rows) log(JSON.stringify(r));

  const jobs = await pool.query(
    `SELECT queue_name, status, attempts, left(coalesce(sanitized_error,'-'),120) AS err, created_at
       FROM job_records WHERE created_at > now() - interval '6 hours'
      ORDER BY created_at DESC LIMIT 10`,
  );
  log('=== job_records (last 10) ===');
  for (const r of jobs.rows) log(JSON.stringify(r));

  const settings = await pool.query(
    `SELECT key, value::text FROM settings
      WHERE key IN ('operation_mode','emergency_stop','reply_whitelist_enabled','reply_whitelist_jids','respond_to_media','allow_group_auto_reply','ai_disclosure_prefix')`,
  );
  log('=== settings ===');
  for (const r of settings.rows) log(`${r.key}=${r.value}`);

  await pool.end();
  fs.writeFileSync('diagnose-out.txt', out.join('\n'), 'utf8');
  console.log('written diagnose-out.txt');
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
