export interface ProvisionIdentityCommand {
  provisioningKey: string;
  provisioningKeyVersion: string;
  kid: string;
  phone: string;
  password: string;
  fullName: string;
  requestedActorType: 'CUSTOMER';
}

export interface ProvisionIdentityResult {
  actorId: string;
  status: 'CREATED' | 'REPLAYED';
}

export abstract class IdentityProvisioningPort {
  abstract provision(cmd: ProvisionIdentityCommand): Promise<ProvisionIdentityResult>;
}
