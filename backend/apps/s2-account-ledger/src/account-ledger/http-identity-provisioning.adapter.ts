import { Injectable, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@paylink/platform';
import {
  IdentityProvisioningPort,
  ProvisionIdentityCommand,
  ProvisionIdentityResult,
} from './ports/identity-provisioning.port';
import {
  IdentityProvisioningConflictError,
  IdentityProvisioningRejectedError,
  IdentityProvisioningUnavailableError,
} from './registration-provisioning.problem';

const PROVISION_TIMEOUT_MS = 3000;

/**
 * Calls S1's internal identity route. S1 owns the Better Auth user; S2 stores
 * only the returned actor id. The service token never leaves the server call.
 */
@Injectable()
export class HttpIdentityProvisioningAdapter extends IdentityProvisioningPort {
  constructor(private readonly config: ConfigService) {
    super();
  }

  async provision(command: ProvisionIdentityCommand): Promise<ProvisionIdentityResult> {
    const baseUrl = this.config.get<Record<string, string>>('serviceUrls')?.s1;
    const serviceToken = this.config.get<string>('internalServiceToken');
    if (!baseUrl || !serviceToken) {
      throw new ServiceUnavailableException('Identity provisioning is not configured.');
    }

    let response: Response;
    try {
      response = await fetch(`${baseUrl.replace(/\/$/, '')}/api/v1/internal/identities`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-internal-service-token': serviceToken,
        },
        body: JSON.stringify({
          phone: command.phone,
          password: command.password,
          fullName: command.fullName,
          requestedActorType: command.requestedActorType,
          provisioningKey: command.provisioningKey,
        }),
        signal: AbortSignal.timeout(PROVISION_TIMEOUT_MS),
      });
    } catch {
      throw new IdentityProvisioningUnavailableError();
    }

    if (response.status === 409) {
      throw new IdentityProvisioningConflictError();
    }
    if (response.status === 422) {
      throw new IdentityProvisioningRejectedError();
    }
    if (!response.ok) {
      throw new IdentityProvisioningUnavailableError();
    }
    return (await response.json()) as ProvisionIdentityResult;
  }
}
