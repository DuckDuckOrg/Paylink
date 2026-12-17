export class IdentityProvisioningConflictError extends Error {
  readonly code = 'IDEMPOTENCY_KEY_REUSED';
  constructor(message = 'S1 provisioning key reused with a different payload') {
    super(message);
  }
}

export class IdentityProvisioningRejectedError extends Error {
  readonly code = 'IDENTITY_PROVISIONING_REJECTED';
  constructor(message = 'S1 definitively refused to provision the identity') {
    super(message);
  }
}

export class IdentityProvisioningUnavailableError extends Error {
  readonly code = 'IDENTITY_PROVIDER_UNAVAILABLE';
  constructor(message = 'Identity provisioning outcome unknown; retry same request') {
    super(message);
  }
}
