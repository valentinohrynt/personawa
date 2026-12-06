import { describe, expect, it } from 'vitest';
import { exampleDedupeHashKey, trainingTurnKey } from '@persona/shared';

describe('training example dedupe', () => {
  const base = {
    contactId: 'c1',
    incomingText: 'Lgsg strava',
    ownerResponseText: 'Itu dia aoakwowk',
    occurredAt: new Date('2026-12-05T08:20:43Z'),
  };

  it('produces the same hash for whitespace/case variants', () => {
    const a = exampleDedupeHashKey(base);
    const b = exampleDedupeHashKey({
      ...base,
      incomingText: '  LGSG   strava ',
      ownerResponseText: 'itu dia   AOAKWOWK',
    });
    expect(a).toBe(b);
  });

  it('separates different pairs and different contacts', () => {
    const a = exampleDedupeHashKey(base);
    expect(exampleDedupeHashKey({ ...base, ownerResponseText: 'beda' })).not.toBe(a);
    expect(exampleDedupeHashKey({ ...base, contactId: 'c2' })).not.toBe(a);
    expect(
      exampleDedupeHashKey({ ...base, occurredAt: new Date('2026-12-05T09:20:43Z') }),
    ).not.toBe(a);
  });

  it('keys a rolling training snapshot by its inbound message IDs, not changing response text', () => {
    const first = trainingTurnKey({ contactId: 'c1', inboundMessageIds: ['in-1'] });
    const laterSnapshot = trainingTurnKey({ contactId: 'c1', inboundMessageIds: ['in-1'] });
    expect(laterSnapshot).toBe(first);
    expect(trainingTurnKey({ contactId: 'c1', inboundMessageIds: ['in-2'] })).not.toBe(first);
    expect(trainingTurnKey({ contactId: 'c2', inboundMessageIds: ['in-1'] })).not.toBe(first);
  });
});
