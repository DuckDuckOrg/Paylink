import { Injectable } from '@nestjs/common';
import { ConfigService, ResilientHttpClient } from '@paylink/platform';
import {
  LedgerPort,
  type LedgerStepCommand,
  type LedgerStepResult,
} from '../ports/ledger-port.port';
import { SagaRepository } from '../repositories/saga.repository';

const SYSTEM_ACTOR_ID = '00000000-0000-4000-8000-000000000000';

/** Internal S2 ledger saga client for holds, settlements and releases. */
@Injectable()
export class HttpLedgerAdapter extends LedgerPort {
  constructor(
    private readonly config: ConfigService,
    private readonly http: ResilientHttpClient,
    private readonly sagas: SagaRepository,
  ) {
    super();
  }

  private baseUrl(): string {
    const base = this.config.get<Record<string, string>>('serviceUrls')?.s2;
    if (!base) {
      throw new Error('S2_URL is not configured');
    }
    return base.replace(/\/$/, '');
  }

  async holdFunds(command: LedgerStepCommand): Promise<LedgerStepResult> {
    return this.postStep(`${this.baseUrl()}/api/v1/internal/ledger/holds`, {
      sagaId: command.sagaId,
      step: command.step,
      paymentRef: command.paymentRef,
      walletId: command.walletId,
      amountEgp: command.amountEgp,
      actorType: 'SYSTEM',
      actorId: SYSTEM_ACTOR_ID,
    });
  }

  async settleHold(command: LedgerStepCommand): Promise<LedgerStepResult> {
    return this.postStep(
      `${this.baseUrl()}/api/v1/internal/ledger/holds/${encodeURIComponent(command.paymentRef)}/settle`,
      {
        sagaId: command.sagaId,
        step: command.step,
        principalEgp: command.amountEgp ?? '0.00',
        feeEgp: command.feeEgp ?? '0.00',
        commissionEgp: command.commissionEgp ?? '0.00',
        actorType: 'SYSTEM',
        actorId: SYSTEM_ACTOR_ID,
      },
    );
  }

  async releaseHold(command: LedgerStepCommand): Promise<LedgerStepResult> {
    return this.postStep(
      `${this.baseUrl()}/api/v1/internal/ledger/holds/${encodeURIComponent(command.paymentRef)}/release`,
      {
        sagaId: command.sagaId,
        step: command.step,
        refundId: command.sagaId,
        actorType: 'SYSTEM',
        actorId: SYSTEM_ACTOR_ID,
      },
    );
  }

  async reverseSettle(_command: LedgerStepCommand): Promise<LedgerStepResult> {
    return { status: 'DONE' };
  }

  async readStep(sagaId: string, step: string): Promise<LedgerStepResult | null> {
    const saga = await this.sagas.findById(sagaId);
    if (!saga) {
      return null;
    }
    try {
      const response = await this.http.request(
        `${this.baseUrl()}/api/v1/internal/ledger/holds/${encodeURIComponent(saga.paymentRef)}`,
        { method: 'GET' },
      );
      if (!response.ok) {
        return null;
      }
      const hold = (await response.json()) as { status?: 'ACTIVE' | 'SETTLED' | 'RELEASED' };
      if (step === 'hold_funds' && hold.status) {
        return { status: 'DONE' };
      }
      if (step === 'settle_funds' && hold.status === 'SETTLED') {
        return { status: 'DONE' };
      }
      if (step === 'release_hold' && hold.status === 'RELEASED') {
        return { status: 'DONE' };
      }
      return null;
    } catch {
      return null;
    }
  }

  private async postStep(url: string, body: Record<string, unknown>): Promise<LedgerStepResult> {
    try {
      const response = await this.http.request(url, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
      });
      const json = (await response.json().catch(() => ({}))) as Record<string, unknown>;
      if (response.ok) {
        return {
          status: 'DONE',
          ledgerTransactionId:
            typeof json.ledgerTransactionId === 'string' ? json.ledgerTransactionId : undefined,
        };
      }
      if (response.status >= 400 && response.status < 500) {
        return {
          status: 'REFUSED',
          reason:
            typeof json.code === 'string'
              ? json.code
              : typeof json.message === 'string'
                ? json.message
                : `HTTP_${response.status}`,
        };
      }
      return {
        status: 'UNKNOWN',
        reason: typeof json.message === 'string' ? json.message : `HTTP_${response.status}`,
      };
    } catch (error) {
      return {
        status: 'UNKNOWN',
        reason: error instanceof Error ? error.message : String(error),
      };
    }
  }
}
