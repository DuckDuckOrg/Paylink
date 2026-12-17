import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';

/**
 * Randomized AES-256-GCM encryption for the stored provisioning key.
 *
 * The first key encrypts; every key is tried when decrypting, so a key can be
 * rotated by putting the new one first and keeping old ones until every
 * registration_attempt row is past its retention date. Ciphertext is never
 * used for uniqueness and plaintext is never logged.
 */
export class RegistrationKeyCryptoService {
  constructor(private readonly keys: Buffer[]) {
    if (keys.length === 0 || keys.some((key) => key.length !== 32)) {
      throw new Error('S2 registration encryption keys must be 32 bytes each');
    }
  }

  static keyFromSecret(secret: string): Buffer {
    // Deterministic key derivation from configured secret material; secret itself not stored.
    return createHash('sha256').update(secret, 'utf8').digest();
  }

  encrypt(plaintext: string): string {
    const iv = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm', this.keys[0], iv);
    const ciphertext = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
    const tag = cipher.getAuthTag();
    return Buffer.concat([iv, tag, ciphertext]).toString('base64');
  }

  decrypt(encoded: string): string {
    const raw = Buffer.from(encoded, 'base64');
    const iv = raw.subarray(0, 12);
    const tag = raw.subarray(12, 28);
    const ciphertext = raw.subarray(28);
    for (const key of this.keys) {
      try {
        const decipher = createDecipheriv('aes-256-gcm', key, iv);
        decipher.setAuthTag(tag);
        return Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString('utf8');
      } catch {
        // Wrong key: the GCM tag fails. Try the next retained key.
      }
    }
    throw new Error('Stored provisioning key cannot be decrypted with the configured keys');
  }
}
