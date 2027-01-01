import {
  ENCRYPTION_ALGORITHM,
  decryptPayload,
  encryptPayload,
  isEncryptedEnvelope,
  verifyEncryptionRoundTrip,
} from './encryption.util';

const TEST_KEY = 'nfr-003-test-encryption-key-with-sufficient-entropy-0123';
const OTHER_KEY = 'another-encryption-key-that-must-fail-decryption-9876';

describe('AES-256-GCM encryption utility (NFR-003)', () => {
  it('encrypts and decrypts source code payloads with authenticated AES-256-GCM envelopes', () => {
    const sourceCode = JSON.stringify({
      file: 'src/payments/charge.ts',
      content: 'export function charge(amount: number) { return amount * 100; }',
    });

    const enc1 = encryptPayload(sourceCode, TEST_KEY);
    const enc2 = encryptPayload(sourceCode, TEST_KEY);

    expect(ENCRYPTION_ALGORITHM).toBe('aes-256-gcm');
    expect(isEncryptedEnvelope(enc1)).toBe(true);
    expect(isEncryptedEnvelope(enc2)).toBe(true);
    // Random IV ensures identical plaintext produces distinct ciphertexts
    expect(enc1).not.toBe(enc2);
    // Plaintext source code must never appear in encrypted envelope
    expect(enc1).not.toContain('charge');
    expect(enc1).not.toContain('payments');

    expect(decryptPayload(enc1, TEST_KEY)).toBe(sourceCode);
    expect(decryptPayload(enc2, TEST_KEY)).toBe(sourceCode);
    expect(verifyEncryptionRoundTrip(TEST_KEY)).toBe(true);
  });

  it('rejects tampered ciphertexts, wrong keys, short keys, and malformed envelopes', () => {
    const encrypted = encryptPayload('secret source code', TEST_KEY);
    expect(() => decryptPayload(encrypted, OTHER_KEY)).toThrow();

    const parts = encrypted.split(':');
    const tamperedCiphertext = parts[4].slice(0, -2) + (parts[4].endsWith('AA') ? 'BB' : 'AA');
    const tampered = [...parts.slice(0, 4), tamperedCiphertext].join(':');
    expect(() => decryptPayload(tampered, TEST_KEY)).toThrow();

    expect(isEncryptedEnvelope('plaintext')).toBe(false);
    expect(() => decryptPayload('plaintext', TEST_KEY)).toThrow(/Invalid encrypted payload envelope/);
    expect(() => encryptPayload('data', 'too-short')).toThrow(/at least 16 characters/);
  });
});
