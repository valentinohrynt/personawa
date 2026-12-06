import crypto from 'node:crypto';

const ALGO = 'aes-256-gcm';

function deriveAesKey(rawKey: string): Buffer {
  if (/^[0-9a-fA-F]{64}$/.test(rawKey)) {
    return Buffer.from(rawKey, 'hex');
  }
  return crypto.createHash('sha256').update(rawKey, 'utf8').digest();
}

export function encryptSecret(plaintext: string, masterKey: string): string {
  if (!masterKey || masterKey.length < 16) {
    throw new Error('ENCRYPTION_KEY must be at least 16 characters');
  }
  const key = deriveAesKey(masterKey);
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv(ALGO, key, iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${iv.toString('base64')}.${tag.toString('base64')}.${encrypted.toString('base64')}`;
}

export function decryptSecret(ciphertext: string, masterKey: string): string {
  const parts = ciphertext.split('.');
  if (parts.length !== 3) {
    throw new Error('Invalid encrypted secret format');
  }
  const [ivB64, tagB64, dataB64] = parts as [string, string, string];
  const key = deriveAesKey(masterKey);
  const decipher = crypto.createDecipheriv(ALGO, key, Buffer.from(ivB64, 'base64'));
  decipher.setAuthTag(Buffer.from(tagB64, 'base64'));
  const decrypted = Buffer.concat([
    decipher.update(Buffer.from(dataB64, 'base64')),
    decipher.final(),
  ]);
  return decrypted.toString('utf8');
}

export function maskSecret(secret: string | null | undefined): string {
  if (!secret) return '';
  if (secret.length <= 8) return '****';
  return `${secret.slice(0, 4)}****${secret.slice(-4)}`;
}

export function verifyHmacSha256(
  rawBody: Buffer | string,
  signatureHeader: string | undefined,
  secret: string,
): boolean {
  if (!signatureHeader || !secret) return false;
  const normalized = signatureHeader.trim().replace(/^sha256=/i, '');
  if (!/^[0-9a-fA-F]+$/.test(normalized)) return false;
  const expected = crypto
    .createHmac('sha256', secret)
    .update(rawBody)
    .digest('hex');
  const a = Buffer.from(normalized.toLowerCase(), 'utf8');
  const b = Buffer.from(expected.toLowerCase(), 'utf8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

export async function hashPassword(password: string): Promise<string> {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = await new Promise<Buffer>((resolve, reject) => {
    crypto.scrypt(password, salt, 64, (err, key) => (err ? reject(err) : resolve(key)));
  });
  return `scrypt:${salt}:${derived.toString('hex')}`;
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const parts = stored.split(':');
  if (parts.length !== 3 || parts[0] !== 'scrypt') return false;
  const [, salt, hexHash] = parts as [string, string, string];
  const derived = await new Promise<Buffer>((resolve, reject) => {
    crypto.scrypt(password, salt, 64, (err, key) => (err ? reject(err) : resolve(key)));
  });
  const storedBuf = Buffer.from(hexHash, 'hex');
  if (derived.length !== storedBuf.length) return false;
  return crypto.timingSafeEqual(derived, storedBuf);
}

const SENSITIVE_PATTERNS: Array<{ regex: RegExp; replacement: string }> = [
  { regex: /\b(sk-[a-zA-Z0-9_-]{16,}|AIza[0-9A-Za-z_-]{25,})\b/g, replacement: '[REDACTED_API_KEY]' },
  { regex: /\b(otp|kode\s*(?:verifikasi|otp|rahasia)|pin|password|passwd|pwd)\s*[:=]?\s*[a-zA-Z0-9@#$%^&*!]{4,32}\b/gi, replacement: '[REDACTED_CREDENTIAL]' },
  { regex: /\b(?:\d[ -]*?){13,19}\b/g, replacement: '[REDACTED_CARD_OR_ACCOUNT]' },
  { regex: /\b\d{16}\b/g, replacement: '[REDACTED_ID_16]' },
];

export function redactSensitiveText(text: string): { sanitized: string; hadSensitive: boolean } {
  let sanitized = text;
  let hadSensitive = false;
  for (const { regex, replacement } of SENSITIVE_PATTERNS) {
    if (regex.test(sanitized)) {
      hadSensitive = true;
      sanitized = sanitized.replace(regex, replacement);
    }
    regex.lastIndex = 0;
  }
  return { sanitized, hadSensitive };
}

export function containsSensitiveCredentials(text: string): boolean {
  return redactSensitiveText(text).hadSensitive;
}
