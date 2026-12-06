import crypto from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  decryptSecret,
  encryptSecret,
  hashPassword,
  maskSecret,
  redactSensitiveText,
  verifyHmacSha256,
  verifyPassword,
} from '@persona/shared';

describe('crypto & security utilities', () => {
  it('encrypts and decrypts API keys with AES-256-GCM', () => {
    const master = 'a-very-strong-master-encryption-key-32';
    const secret = 'sk-or-v1-1234567890abcdef1234567890abcdef';
    const enc = encryptSecret(secret, master);
    expect(enc).not.toContain(secret);
    expect(decryptSecret(enc, master)).toBe(secret);
    expect(maskSecret(secret)).toBe('sk-o****cdef');
  });

  it('verifies GOWA X-Hub-Signature-256 in constant time', () => {
    const secret = 'gowa-webhook-secret';
    const body = JSON.stringify({ event: 'message', payload: { id: '1' } });
    const sig = 'sha256=' + crypto.createHmac('sha256', secret).update(body).digest('hex');
    expect(verifyHmacSha256(body, sig, secret)).toBe(true);
    expect(verifyHmacSha256(body, 'sha256=0000', secret)).toBe(false);
  });

  it('hashes and verifies owner password with scrypt', async () => {
    const hash = await hashPassword('SuperSecretPass123!');
    expect(await verifyPassword('SuperSecretPass123!', hash)).toBe(true);
    expect(await verifyPassword('WrongPass', hash)).toBe(false);
  });

  it('redacts OTPs, API keys, and card numbers', () => {
    const r = redactSensitiveText('jangan kasih tau otp: 849201 atau sk-abcdef1234567890abcd');
    expect(r.hadSensitive).toBe(true);
    expect(r.sanitized).not.toContain('849201');
    expect(r.sanitized).not.toContain('sk-abcdef1234567890abcd');
  });
});
