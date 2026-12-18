import { Injectable, ServiceUnavailableException } from '@nestjs/common';
import type { FieldValue, BillerPaymentResult } from '../ports/biller-integration-port.port';
import { BillerIntegrationPort } from '../ports/biller-integration-port.port';
import type { BillerServiceDescriptor } from '../ports/biller-catalog-port.port';
import { BillerCatalogPort } from '../ports/biller-catalog-port.port';
import { FraudCheckPort, type FraudDecision } from '../ports/fraud-check-port.port';
import {
  LedgerPort,
  type LedgerStepCommand,
  type LedgerStepResult,
} from '../ports/ledger-port.port';
import { WalletLookupPort } from '../ports/wallet-lookup.port';

const unavailable = (owner: string): never => {
  throw new ServiceUnavailableException({
    code: 'SERVICE_UNAVAILABLE',
    message: `${owner} adapter is not configured yet.`,
  });
};

/**
 * Fail-closed placeholders for cross-service ports whose HTTP adapters land
 * with F5. A payment path that needs one refuses loudly instead of guessing.
 */
@Injectable()
export class UnavailableBillerCatalogAdapter extends BillerCatalogPort {
  getService(_billerId: string, _serviceId: string): Promise<BillerServiceDescriptor | null> {
    return unavailable('S5 biller catalog');
  }

  getServiceById(_serviceId: string): Promise<BillerServiceDescriptor | null> {
    return unavailable('S5 biller catalog');
  }
}

@Injectable()
export class UnavailableBillerIntegrationAdapter extends BillerIntegrationPort {
  inquire(_billerId: string, _serviceId: string, _fields: FieldValue[]): never {
    return unavailable('S5 biller integration');
  }

  pay(): Promise<BillerPaymentResult> {
    return unavailable('S5 biller integration');
  }

  queryStatus(): Promise<BillerPaymentResult> {
    return unavailable('S5 biller integration');
  }
}

@Injectable()
export class UnavailableFraudCheckAdapter extends FraudCheckPort {
  check(): Promise<FraudDecision> {
    return unavailable('S4 fraud check');
  }
}

@Injectable()
export class UnavailableLedgerAdapter extends LedgerPort {
  holdFunds(_command: LedgerStepCommand): Promise<LedgerStepResult> {
    return unavailable('S2 ledger');
  }

  settleHold(_command: LedgerStepCommand): Promise<LedgerStepResult> {
    return unavailable('S2 ledger');
  }

  releaseHold(_command: LedgerStepCommand): Promise<LedgerStepResult> {
    return unavailable('S2 ledger');
  }

  reverseSettle(_command: LedgerStepCommand): Promise<LedgerStepResult> {
    return unavailable('S2 ledger');
  }

  readStep(_sagaId: string, _step: string): Promise<LedgerStepResult | null> {
    return unavailable('S2 ledger');
  }
}

@Injectable()
export class UnavailableWalletLookupAdapter extends WalletLookupPort {
  walletFor(_customerId: string): Promise<string> {
    return unavailable('S2 wallet lookup');
  }
}
