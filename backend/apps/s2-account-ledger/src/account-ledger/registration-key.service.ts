import { createHmac } from 'node:crypto';

export interface ProvisioningKeyParts {
  provisioningKey: string;
  provisioningKeyVersion: 'v1';
  kid: string;
}

function lenPrefixed(value: string): Buffer {
  const bytes = Buffer.from(value, 'utf8');
  const len = Buffer.alloc(4);
  len.writeUInt32BE(bytes.length, 0);
  return Buffer.concat([len, bytes]);
}

/**
 * Versioned keyed provisioning key. Plaintext key, canonical bytes and the
 * secret are never logged. Secret and kid are injected from configuration.
 */
export class RegistrationKeyService {
  constructor(
    private readonly kid: string,
    private readonly secret: Buffer,
  ) {}

  derive(normalizedPhone: string, fullName: string, password: string): ProvisioningKeyParts {
    const canonical = Buffer.concat([
      lenPrefixed('v1'),
      lenPrefixed('register-customer'),
      lenPrefixed(normalizedPhone),
      lenPrefixed(fullName),
      lenPrefixed(password),
    ]);
    const mac = createHmac('sha256', this.secret).update(canonical).digest('base64url');
    return {
      provisioningKey: `regk.v1.${this.kid}.${mac}`,
      provisioningKeyVersion: 'v1',
      kid: this.kid,
    };
  }

  /** Keyed hash so the stored national-ID digest cannot be brute-forced offline. */
  hashNationalId(nationalId: string): string {
    return createHmac('sha256', this.secret)
      .update(`national-id|${nationalId}`, 'utf8')
      .digest('hex');
  }
}
