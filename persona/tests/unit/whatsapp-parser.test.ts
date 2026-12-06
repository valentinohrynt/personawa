import { describe, expect, it } from 'vitest';
import { parseWhatsAppExportTxt } from '@persona/shared';

describe('WhatsApp .txt export parser', () => {
  it('parses Indonesian and English formats with multi-line and system messages', () => {
    const sample = [
      '15/10/23 10.30 - Messages and calls are end-to-end encrypted.',
      '15/10/23 10.31 - Budi: Halo bro, lagi dimana?',
      '15/10/23 10.32 - Owner: Lagi di kantor nih',
      'bentar lagi pulang',
      '[10/15/23, 10:35:00 AM] Budi: Oke siap ditunggu',
    ].join('\n');

    const parsed = parseWhatsAppExportTxt(sample);
    expect(parsed).toHaveLength(4);
    expect(parsed[0]!.isSystem).toBe(true);
    expect(parsed[1]!.senderName).toBe('Budi');
    expect(parsed[2]!.body).toContain('bentar lagi pulang');
    expect(parsed[3]!.senderName).toBe('Budi');
  });
});
