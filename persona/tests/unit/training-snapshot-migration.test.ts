import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

describe('training snapshot migration', () => {
  it('only deletes a strict ordered source-message prefix for the same conversation and inbound turn', () => {
    const sql = readFileSync(resolve(process.cwd(), 'packages/database/src/migrations/0010_training_turn_snapshots.sql'), 'utf8');
    expect(sql).toContain('shorter.conversation_id = longer.conversation_id');
    expect(sql).toContain('shorter.contact_id = longer.contact_id');
    expect(sql).toContain('shorter.inbound_ids = longer.inbound_ids');
    expect(sql).toContain('shorter.outbound_count = shorter.source_count - shorter.inbound_count');
    expect(sql).toContain('longer.outbound_count = longer.source_count - longer.inbound_count');
    expect(sql).toContain('training-turn-v1:');
    expect(sql).toContain('shorter.source_message_ids = (');
    expect(sql).toContain('jsonb_agg(e.value ORDER BY e.ord)');
    expect(sql).toContain('e.ord <= shorter.source_count');
    expect(sql).toContain('DELETE FROM training_examples t');
    expect(sql).toContain('CREATE UNIQUE INDEX IF NOT EXISTS training_examples_inbound_turn_idx');
    expect(sql).not.toMatch(/PARTITION BY contact_id,\s*dedupe_hash/);
  });
});