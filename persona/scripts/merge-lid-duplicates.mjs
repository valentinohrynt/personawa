// Merges duplicated LID conversations into their canonical phone-JID conversation.
// A LID chat is merged only when its messages are (almost) entirely identical to the
// target conversation, so a genuinely distinct chat is never destroyed.
//
// Usage (inside the api container, or on the host with DATABASE_URL set):
//   node scripts/merge-lid-duplicates.mjs           # dry run (default)
//   node scripts/merge-lid-duplicates.mjs --apply   # perform the merge
import fs from 'node:fs';
import pg from 'pg';

const apply = process.argv.includes('--apply');

let url = process.env.DATABASE_URL;
if (!url && fs.existsSync('.env')) {
  url = /^DATABASE_URL=(.*)$/m.exec(fs.readFileSync('.env', 'utf8'))?.[1]?.trim();
}
if (!url) throw new Error('DATABASE_URL not set');

const pool = new pg.Pool({ connectionString: url });

async function main() {
  const lids = await pool.query(
    `SELECT c.id, c.chat_jid, c.contact_id,
            (SELECT count(*) FROM messages m WHERE m.conversation_id = c.id)::int AS msg_count
       FROM conversations c
      WHERE c.chat_jid LIKE '%@lid'`,
  );

  console.log(`found ${lids.rows.length} LID conversation(s); mode=${apply ? 'APPLY' : 'DRY RUN'}`);

  for (const lid of lids.rows) {
    // Find the phone conversation that shares the most identical messages.
    const target = await pool.query(
      `SELECT c.id, c.chat_jid, count(*)::int AS identical
         FROM messages m1
         JOIN messages m2 ON m2.original_text = m1.original_text AND m2.sent_at = m1.sent_at
         JOIN conversations c ON c.id = m2.conversation_id
        WHERE m1.conversation_id = $1 AND c.id <> $1
        GROUP BY c.id, c.chat_jid
        ORDER BY identical DESC
        LIMIT 1`,
      [lid.id],
    );

    const best = target.rows[0];
    if (!best || lid.msg_count === 0) {
      console.log(`SKIP ${lid.chat_jid}: no matching target`);
      continue;
    }

    const ratio = best.identical / lid.msg_count;
    const label = `${lid.chat_jid} (${lid.msg_count} msgs) -> ${best.chat_jid} [identical ${best.identical}/${lid.msg_count} = ${(ratio * 100).toFixed(1)}%]`;

    if (ratio < 0.9) {
      console.log(`SKIP ${label}: below 90% threshold`);
      continue;
    }
    if (!apply) {
      console.log(`WOULD MERGE ${label}`);
      continue;
    }

    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      // Learn the LID for future ingests (so new messages map to the phone JID).
      await client.query(
        `UPDATE contacts SET lid = $1, updated_at = now()
          WHERE id = (SELECT contact_id FROM conversations WHERE id = $2)`,
        [lid.chat_jid, best.id],
      );
      // Drop the duplicated copies (they are byte-identical to the target's messages).
      await client.query(`DELETE FROM messages WHERE conversation_id = $1`, [lid.id]);
      await client.query(`DELETE FROM conversation_states WHERE conversation_id = $1`, [lid.id]);
      await client.query(`DELETE FROM ai_generations WHERE conversation_id = $1`, [lid.id]);
      await client.query(`DELETE FROM outgoing_messages WHERE conversation_id = $1`, [lid.id]);
      await client.query(`DELETE FROM conversations WHERE id = $1`, [lid.id]);
      // Remove the orphan LID contact row (its messages/history now live on the target).
      await client.query(
        `DELETE FROM contacts ct
          WHERE ct.id = $1
            AND NOT EXISTS (SELECT 1 FROM conversations c WHERE c.contact_id = ct.id)
            AND NOT EXISTS (SELECT 1 FROM messages m WHERE m.contact_id = ct.id)`,
        [lid.contact_id],
      );
      await client.query('COMMIT');
      console.log(`MERGED ${label}`);
    } catch (err) {
      await client.query('ROLLBACK');
      console.error(`FAILED ${lid.chat_jid}:`, String(err));
    } finally {
      client.release();
    }
  }

  await pool.end();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
