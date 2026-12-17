import {
  ForbiddenException,
  Injectable,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService, ResilientHttpClient } from '@paylink/platform';
import { StepUpVerificationInput, StepUpVerificationPort } from './step-up-verification.port';

const VERIFY_TIMEOUT_MS = 2000;

/**
 * Calls S1's internal step-up verifier. The service token never leaves the
 * server-to-server call and is never forwarded to a client.
 *
 * No retry: S1 consumes the token atomically, so a retried request after a
 * timeout could only fail and would obscure the real outcome.
 */
@Injectable()
export class HttpStepUpVerificationAdapter extends StepUpVerificationPort {
  private readonly baseUrl?: string;
  private readonly serviceToken?: string;
  private readonly http: ResilientHttpClient;

  constructor(config: ConfigService) {
    super();
    this.baseUrl = config.get<Record<string, string>>('serviceUrls')?.s1;
    this.serviceToken = config.get<string>('internalServiceToken');
    this.http = new ResilientHttpClient({ timeoutMs: VERIFY_TIMEOUT_MS, retries: 0 });
  }

  async verify(input: StepUpVerificationInput): Promise<void> {
    if (!this.baseUrl || !this.serviceToken) {
      throw new ServiceUnavailableException('Step-up verification is not configured.');
    }

    let response: Response;
    try {
      response = await this.http.request(
        `${this.baseUrl.replace(/\/$/, '')}/api/v1/internal/auth/step-up/verify`,
        {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            'x-internal-service-token': this.serviceToken,
          },
          body: JSON.stringify(input),
        },
      );
    } catch {
      throw new ServiceUnavailableException('Step-up verification is unavailable.');
    }

    if (response.ok) {
      return;
    }
    if (response.status === 401) {
      throw new UnauthorizedException({
        message: 'Invalid, expired or already used step-up token.',
        code: 'STEP_UP_REQUIRED',
      });
    }
    if (response.status === 403) {
      throw new ForbiddenException('Step-up token does not authorize this action.');
    }
    throw new ServiceUnavailableException('Step-up verification is unavailable.');
  }
}
