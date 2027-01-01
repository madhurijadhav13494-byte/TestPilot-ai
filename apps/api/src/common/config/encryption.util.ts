import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';

export const ENCRYPTION_ALGORITHM = 'aes-256-gcm';
export const ENCRYPTION_ENVELOPE_PREFIX = 'enc:v1:';
const IV_BYTE_LENGTH = 12;

export function deriveEncryptionKey(secret: string): Buffer {
  if (!secret || secret.trim().length < 16) {
    throw new Error('Encryption key material must be at least 16 characters long');
  }
  return createHash('sha256').update(secret.trim(), 'utf8').digest();
}

export function isEncryptedEnvelope(value: unknown): value is string {
  if (typeof value !== 'string' || !value.startsWith(ENCRYPTION_ENVELOPE_PREFIX)) {
    return false;
  }
  const parts = value.slice(ENCRYPTION_ENVELOPE_PREFIX.length).split(':');
  return parts.length === 3 && parts.every((part) => part.length > 0);
}

export function encryptPayload(plaintext: string, keyMaterial: string): string {
  const key = deriveEncryptionKey(keyMaterial);
  const iv = randomBytes(IV_BYTE_LENGTH);
  const cipher = createCipheriv(ENCRYPTION_ALGORITHM, key, iv);
  const ciphertext = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const authTag = cipher.getAuthTag();
  return `${ENCRYPTION_ENVELOPE_PREFIX}${iv.toString('base64url')}:${authTag.toString('base64url')}:${ciphertext.toString('base64url')}`;
}

export function decryptPayload(envelope: string, keyMaterial: string): string {
  if (!isEncryptedEnvelope(envelope)) {
    throw new Error('Invalid encrypted payload envelope');
  }
  const [ivB64, tagB64, ciphertextB64] = envelope
    .slice(ENCRYPTION_ENVELOPE_PREFIX.length)
    .split(':');
  const key = deriveEncryptionKey(keyMaterial);
  const iv = Buffer.from(ivB64, 'base64url');
  const authTag = Buffer.from(tagB64, 'base64url');
  const ciphertext = Buffer.from(ciphertextB64, 'base64url');
  const decipher = createDecipheriv(ENCRYPTION_ALGORITHM, key, iv);
  decipher.setAuthTag(authTag);
  const plaintext = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
  return plaintext.toString('utf8');
}

export function verifyEncryptionRoundTrip(keyMaterial: string): boolean {
  const probe = `nfr-003-probe-${randomBytes(8).toString('hex')}`;
  const encrypted = encryptPayload(probe, keyMaterial);
  if (!isEncryptedEnvelope(encrypted) || encrypted.includes(probe)) {
    return false;
  }
  return decryptPayload(encrypted, keyMaterial) === probe;
}
