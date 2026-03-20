import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';

const ALGORITHM = 'aes-256-gcm';
const IV_LENGTH = 12;
const AUTH_TAG_LENGTH = 16;

export function buildAuthHeader(style: string, token: string): Record<string, string> {
  switch (style) {
    case 'raw':
      return { Authorization: token };
    case 'basic':
      return { Authorization: `Basic ${Buffer.from(token).toString('base64')}` };
    case 'bearer':
    default:
      return { Authorization: `Bearer ${token}` };
  }
}

export function safeDecrypt(enc: string, iv: string, key: string): string {
  if (!enc || !iv || !key) return '';
  try {
    return decrypt(enc, iv, key);
  } catch {
    return '';
  }
}

export function encrypt(text: string, keyHex: string): { encrypted: string; iv: string } {
  const key = Buffer.from(keyHex, 'hex');
  const iv = randomBytes(IV_LENGTH);
  const cipher = createCipheriv(ALGORITHM, key, iv);
  const encrypted = Buffer.concat([cipher.update(text, 'utf8'), cipher.final()]);
  const authTag = cipher.getAuthTag();
  const combined = Buffer.concat([encrypted, authTag]);
  return {
    encrypted: combined.toString('base64'),
    iv: iv.toString('base64'),
  };
}

export function decrypt(encB64: string, ivB64: string, keyHex: string): string {
  const key = Buffer.from(keyHex, 'hex');
  const iv = Buffer.from(ivB64, 'base64');
  const combined = Buffer.from(encB64, 'base64');
  const authTag = combined.subarray(combined.length - AUTH_TAG_LENGTH);
  const encrypted = combined.subarray(0, combined.length - AUTH_TAG_LENGTH);
  const decipher = createDecipheriv(ALGORITHM, key, iv);
  decipher.setAuthTag(authTag);
  return decipher.update(encrypted) + decipher.final('utf8');
}
