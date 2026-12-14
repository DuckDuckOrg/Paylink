import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(fileURLToPath(new URL('.', import.meta.url)), '../..');

interface Adoption {
  /** Path relative to `backend/`. */
  file: string;
  port: string;
  methods: string[];
}

/**
 * The explicit adoption map from plan/repoimpplan.md §3.1. It is deliberately
 * not derived from the diagrams: where a diagram method cannot be implemented
 * without breaking AGENTS.md, the schema or an accepted issue, the adopted
 * resolution is recorded here instead. This guard only asserts that the
 * adopted names exist; it never asserts the absence of compatibility methods.
 */
const ADOPTIONS: Adoption[] = [
  // S1
  {
    file: 'apps/s1-access-security/src/auth-rbac/repositories/session.repository.ts',
    port: 'SessionRepository',
    methods: ['revoke'],
  },
  // S2
  {
    file: 'apps/s2-account-ledger/src/account-ledger/repositories/customer.repository.ts',
    port: 'CustomerRepository',
    methods: ['save', 'findById', 'findByPhone'],
  },
  {
    file: 'apps/s2-account-ledger/src/account-ledger/repositories/wallet.repository.ts',
    port: 'WalletRepository',
    methods: ['save', 'findById', 'findByOwner'],
  },
  {
    file: 'apps/s2-account-ledger/src/account-ledger/repositories/wallet-balance-projection.repository.ts',
    port: 'WalletBalanceProjectionRepository',
    methods: ['save', 'findByWallet'],
  },
  {
    file: 'apps/s2-account-ledger/src/account-ledger/repositories/account-block.repository.ts',
    port: 'AccountBlockRepository',
    methods: ['save', 'findActive'],
  },
  {
    file: 'apps/s2-account-ledger/src/audit-trail/repositories/audit-record.repository.ts',
    port: 'AuditRecordRepository',
    methods: ['append', 'findById', 'search'],
  },
  // S3 payments
  {
    file: 'apps/s3-payment-orchestration/src/payments/repositories/payment.repository.ts',
    port: 'PaymentRepository',
    methods: ['save', 'findByRef', 'findDueForRetry', 'search'],
  },
  {
    file: 'apps/s3-payment-orchestration/src/payments/repositories/payment-state-history.repository.ts',
    port: 'PaymentStateHistoryRepository',
    methods: ['append', 'findByPayment'],
  },
  {
    file: 'apps/s3-payment-orchestration/src/payments/repositories/payment-retry.repository.ts',
    port: 'PaymentRetryRepository',
    methods: ['save', 'findDue', 'findByPayment'],
  },
  {
    file: 'apps/s3-payment-orchestration/src/payments/repositories/idempotency-record.repository.ts',
    port: 'IdempotencyRecordRepository',
    methods: ['claim', 'find', 'complete'],
  },
  {
    file: 'apps/s3-payment-orchestration/src/fees-commissions/repositories/quote.repository.ts',
    port: 'QuoteRepository',
    methods: ['save', 'findById'],
  },
  // S3 fees/saga/outbox
  {
    file: 'apps/s3-payment-orchestration/src/fees-commissions/repositories/fee-rule.repository.ts',
    port: 'FeeRuleRepository',
    methods: ['save', 'findById', 'findEffective', 'findByBiller'],
  },
  {
    file: 'apps/s3-payment-orchestration/src/fees-commissions/repositories/promotion.repository.ts',
    port: 'PromotionRepository',
    methods: ['save', 'findById', 'findActive', 'findByBiller'],
  },
  {
    file: 'apps/s3-payment-orchestration/src/fees-commissions/repositories/agent-commission.repository.ts',
    port: 'AgentCommissionRepository',
    methods: ['save', 'findByPayment'],
  },
  {
    file: 'apps/s3-payment-orchestration/src/outbox/repositories/outbox-event.repository.ts',
    port: 'OutboxEventRepository',
    methods: ['append', 'findPending', 'markPublished', 'markFailed'],
  },
  // S4
  {
    file: 'apps/s4-fraud-risk/src/fraud-checks/repositories/limit-rule.repository.ts',
    port: 'LimitRuleRepository',
    methods: ['save', 'findEffective', 'findByTier'],
  },
  {
    file: 'apps/s4-fraud-risk/src/fraud-checks/repositories/daily-allowance.repository.ts',
    port: 'DailyAllowanceRepository',
    methods: ['reserve', 'release'],
  },
  // S5
  {
    file: 'apps/s5-biller-integration/src/biller-catalog/repositories/biller.repository.ts',
    port: 'BillerRepository',
    methods: ['save', 'findById', 'findByCode', 'findAll'],
  },
  {
    file: 'apps/s5-biller-integration/src/biller-catalog/repositories/biller-service.repository.ts',
    port: 'BillerServiceRepository',
    methods: ['save', 'findById', 'findByBiller'],
  },
  {
    file: 'apps/s5-biller-integration/src/biller-catalog/repositories/service-input-field.repository.ts',
    port: 'ServiceInputFieldRepository',
    methods: ['save', 'findByService'],
  },
  {
    file: 'apps/s5-biller-integration/src/biller-integration/repositories/biller-call.repository.ts',
    port: 'BillerCallRepository',
    methods: ['append', 'findByPayment'],
  },
  {
    file: 'apps/s5-biller-integration/src/biller-integration/repositories/biller-event.repository.ts',
    port: 'BillerEventRepository',
    methods: ['insertIfAbsent', 'findByBillerAndEvent', 'markStatus'],
  },
  {
    file: 'apps/s5-biller-integration/src/biller-integration/repositories/batch-file.repository.ts',
    port: 'BatchFileRepository',
    methods: ['save', 'findOpen'],
  },
  {
    file: 'apps/s5-biller-integration/src/biller-integration/repositories/batch-item.repository.ts',
    port: 'BatchItemRepository',
    methods: ['save', 'findByFile', 'findByPayment'],
  },
  {
    file: 'apps/s5-biller-integration/src/outbox/repositories/outbox-event.repository.ts',
    port: 'OutboxEventRepository',
    methods: ['append', 'findPending', 'markPublished', 'markFailed'],
  },
  // S6
  {
    file: 'apps/s6-notification/src/notifications/repositories/notification-task.repository.ts',
    port: 'NotificationTaskRepository',
    methods: ['save', 'findByDedupKey', 'findDue', 'findById'],
  },
  {
    file: 'apps/s6-notification/src/notifications/repositories/notification-delivery.repository.ts',
    port: 'NotificationDeliveryRepository',
    methods: ['append', 'findByTask'],
  },
  {
    file: 'apps/s6-notification/src/outbox/repositories/outbox-event.repository.ts',
    port: 'OutboxEventRepository',
    methods: ['append', 'findPending', 'markPublished', 'markFailed'],
  },
  // S7
  {
    file: 'apps/s7-reconciliation/src/reconciliation/repositories/settlement-record.repository.ts',
    port: 'SettlementRecordRepository',
    methods: ['save', 'findById', 'findByBillerAndDate'],
  },
  {
    file: 'apps/s7-reconciliation/src/reconciliation/repositories/reconciliation-run.repository.ts',
    port: 'ReconciliationRunRepository',
    methods: ['save', 'findById', 'findByDate'],
  },
  {
    file: 'apps/s7-reconciliation/src/reconciliation/repositories/reconciliation-discrepancy.repository.ts',
    port: 'ReconciliationDiscrepancyRepository',
    methods: ['save', 'findByRun'],
  },
  {
    file: 'apps/s7-reconciliation/src/admin-analytics/repositories/payment-analytics.repository.ts',
    port: 'PaymentAnalyticsRepository',
    methods: ['aggregateDaily'],
  },
];

/** Method names declared `abstract` on the named port in the file's source. */
const portMethods = (source: string, port: string): Set<string> => {
  const start = source.indexOf(`abstract class ${port}`);
  if (start === -1) {
    return new Set();
  }
  const body = source.slice(start);
  return new Set([...body.matchAll(/abstract\s+(\w+)\s*[<(]/g)].map((match) => match[1]));
};

describe('port diagram consistency', () => {
  it.each(ADOPTIONS)('$port exposes the adopted diagram methods', ({ file, port, methods }) => {
    const source = readFileSync(join(root, file), 'utf8');
    const present = portMethods(source, port);
    expect(methods.filter((method) => !present.has(method))).toEqual([]);
  });
});
