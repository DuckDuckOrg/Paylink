import { createHash, randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { IdentityProvisioningConflictError } from './registration-provisioning.problem';
import {
  IdentityProvisioningPort,
  ProvisionIdentityCommand,
  ProvisionIdentityResult,
} from './ports/identity-provisioning.port';

/**
 * Test/dev fake until the real S1 adapter lands. Same provisioning key replays
 * to the same actor; a changed payload is a definitive S1 conflict.
 */
@Injectable()
export class FakeIdentityProvisioningAdapter extends IdentityProvisioningPort {
  private readonly byKey = new Map<string, { actorId: string; payload: string }>();

  async provision(cmd: ProvisionIdentityCommand): Promise<ProvisionIdentityResult> {
    // In-memory digest only: the payload (including the password) is not retained.
    const payload = createHash('sha256')
      .update(JSON.stringify([cmd.phone, cmd.fullName, cmd.password, cmd.requestedActorType]))
      .digest('hex');
    const existing = this.byKey.get(cmd.provisioningKey);
    if (existing) {
      if (existing.payload !== payload) throw new IdentityProvisioningConflictError();
      return { actorId: existing.actorId, status: 'REPLAYED' };
    }

    const actorId = randomUUID();
    this.byKey.set(cmd.provisioningKey, { actorId, payload });
    return { actorId, status: 'CREATED' };
  }
}
