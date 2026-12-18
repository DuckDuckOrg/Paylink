export type ActorType = 'CUSTOMER' | 'AGENT' | 'STAFF' | 'SYSTEM';
export type StaffRole = 'ADMIN' | 'SUPPORT' | 'AUDITOR' | 'SYSTEM';

export const STEP_UP_ACTIONS = [
  'REFUND_APPROVE',
  'REFUND_REJECT',
  'PAYMENT_RESOLVE',
  'ACCOUNT_BLOCK',
  'ACCOUNT_UNBLOCK',
  'CUSTOMER_VERIFY',
  'FEE_RULE_CREATE',
  'PROMOTION_CREATE',
  'PROMOTION_UPDATE',
  'LIMIT_RULE_CREATE',
] as const;
export type StepUpAction = (typeof STEP_UP_ACTIONS)[number];

export const PAYMENT_STATES = [
  'INITIATED',
  'FUNDSHELD',
  'SENTTOBILLER',
  'UNKNOWN',
  'PENDINGBATCH',
  'COMPLETED',
  'FAILED',
  'REFUNDREQUESTED',
  'REFUNDED',
  'REJECTED',
] as const;
export type PaymentState = (typeof PAYMENT_STATES)[number];

export const LEDGER_TRANSACTION_TYPES = [
  'TOPUP',
  'HOLD',
  'HOLD_RELEASE',
  'SETTLEMENT',
  'FEE',
  'COMMISSION',
  'COMMISSION_REVERSAL',
  'REFUND',
] as const;
export type LedgerTransactionType = (typeof LEDGER_TRANSACTION_TYPES)[number];

export const FEE_FORMULA_TYPES = ['FLAT', 'PERCENT_WITH_FLOOR', 'TIERED', 'ZERO'] as const;
export type FeeFormulaType = (typeof FEE_FORMULA_TYPES)[number];

export const PROMOTION_STATUSES = ['SCHEDULED', 'ACTIVE', 'ENDED', 'DISABLED'] as const;
export type PromotionStatus = (typeof PROMOTION_STATUSES)[number];

export const VERIFICATION_TIERS = ['BASIC', 'VERIFIED'] as const;
export type VerificationTier = (typeof VERIFICATION_TIERS)[number];

export const BILLER_PROTOCOLS = ['REST_JSON', 'SOAP_XML', 'ASYNC_REST', 'CSV_BATCH'] as const;
export type BillerProtocol = (typeof BILLER_PROTOCOLS)[number];

export const SETTLEMENT_CYCLES = ['REAL_TIME', 'BATCH'] as const;
export type SettlementCycle = (typeof SETTLEMENT_CYCLES)[number];

export const FIELD_DATA_TYPES = ['STRING', 'NUMBER', 'PHONE'] as const;
export type FieldDataType = (typeof FIELD_DATA_TYPES)[number];

export const NOTIFICATION_STATUSES = ['PENDING', 'SENT', 'UNDELIVERED'] as const;
export type NotificationStatus = (typeof NOTIFICATION_STATUSES)[number];

export const RECON_RUN_STATUSES = ['RUNNING', 'COMPLETED', 'FAILED'] as const;
export type ReconRunStatus = (typeof RECON_RUN_STATUSES)[number];

export const DISCREPANCY_TYPES = [
  'MISSING',
  'AMOUNT_MISMATCH',
  'STATUS_MISMATCH',
  'STALE_SUCCESS',
  'LATE_CAPTURE',
] as const;
export type DiscrepancyType = (typeof DISCREPANCY_TYPES)[number];

export const DISCREPANCY_STATUSES = ['OPEN', 'RESOLVED'] as const;
export type DiscrepancyStatus = (typeof DISCREPANCY_STATUSES)[number];

export interface Principal {
  actorId: string;
  actorType: ActorType;
  role?: StaffRole | null;
  sessionId?: string;
  accountStatus: 'ACTIVE' | 'BLOCKED';
}

export interface OtpChallenge {
  challengeId: string;
  expiresAt: string;
  purpose: 'LOGIN' | 'STEP_UP';
  channel: 'SMS' | 'PUSH';
  devOtp?: string;
}

export interface TokenPair {
  accessToken: string;
  refreshToken: string;
  tokenType: string;
  expiresAt: string;
  principal: Principal;
}

export interface StepUpToken {
  stepUpToken: string;
  action: StepUpAction;
  expiresAt: string;
}

export interface CustomerView {
  customerId: string;
  phone: string;
  fullName: string;
  verificationTier: VerificationTier;
  accountStatus: 'ACTIVE' | 'BLOCKED';
  createdAt: string;
  updatedAt?: string;
}

/** Picker row from `GET /customers`; phone is masked on purpose. */
export interface CustomerSummary {
  customerId: string;
  fullName: string;
  phoneMasked: string;
  verificationTier: VerificationTier;
  accountStatus: 'ACTIVE' | 'BLOCKED';
}

/** Picker row from `GET /wallets`. */
export interface WalletSummary {
  walletId: string;
  walletType: 'CUSTOMER_WALLET' | 'AGENT_FLOAT';
  currency: 'EGP';
  status: 'ACTIVE' | 'FROZEN';
  customerId: string | null;
  agentId: string | null;
  ownerLabel: string;
}

export interface WalletBalance {
  walletId: string;
  walletType: 'CUSTOMER_WALLET' | 'AGENT_FLOAT';
  currency: 'EGP';
  status: 'ACTIVE' | 'FROZEN';
  availableEgp: string;
  heldEgp: string;
  sourcePosition?: string;
  rebuiltAt?: string;
}

export interface WalletTransaction {
  ledgerLineId: string;
  transactionType: LedgerTransactionType;
  direction: 'DEBIT' | 'CREDIT';
  effect: 'PRINCIPAL' | 'HOLD' | 'FEE' | 'COMMISSION';
  amountEgp: string;
  paymentRef: string | null;
  occurredAt: string;
}

export interface TopUpView {
  topUpId: string;
  amountEgp: string;
  source: 'CARD' | 'AGENT_CASH';
  ledgerTransactionId: string;
  createdAt: string;
}

export interface AccountBlockView {
  blockId: string;
  active: boolean;
  blockedUntil: string | null;
}

export interface ServiceField {
  fieldId: string;
  fieldName: string;
  dataType: FieldDataType;
  required: boolean;
  validationRegex: string | null;
  displayOrder: number;
}

export interface BillerService {
  serviceId: string;
  code: string;
  name: string;
  enabled: boolean;
  fields: ServiceField[];
}

export interface Biller {
  billerId: string;
  code: string;
  name: string;
  protocol: BillerProtocol;
  adapterKey: string;
  enabled: boolean;
  timeoutMs: number;
  settlementCycle: SettlementCycle;
  services: BillerService[];
  createdAt?: string;
  updatedAt?: string;
}

export interface QuoteView {
  quoteId: string;
  billerId: string;
  serviceId: string;
  amountEgp: string;
  feeEgp: string;
  totalEgp: string;
  currency: 'EGP';
  feeRuleVersion: number;
  promotionId: string | null;
  createdAt: string;
  expiresAt: string;
}

export interface RefundRequestView {
  refundRequestId: string;
  paymentRef: string;
  status: 'REQUESTED' | 'APPROVED' | 'REJECTED';
  priorState: string;
  reason?: string;
  reasonCode?: string | null;
  refundDeadline?: string | null;
  requestedAt?: string;
  decidedAt?: string | null;
  decidedByStaffId?: string | null;
  decisionReason?: string | null;
}

export interface PaymentView {
  paymentRef: string;
  customerId?: string;
  agentId?: string | null;
  walletId?: string;
  billerId: string;
  serviceId: string;
  amountEgp: string;
  feeEgp: string;
  totalEgp: string;
  state: PaymentState;
  stateVersion?: number;
  rejectionReason?: string | null;
  createdAt: string;
  updatedAt?: string;
  completedAt?: string | null;
  refundDeadline: string | null;
  nextAction?: string | null;
}

export interface PaymentHistoryItem {
  historyId?: string;
  fromState: PaymentState | null;
  toState: PaymentState;
  transitionEvent: string;
  expectedStateVersion?: number;
  actorType?: ActorType;
  actorId?: string;
  reason?: string | null;
  occurredAt: string;
}

export interface PaymentDetail extends PaymentView {
  closed: boolean;
  refundRequest: RefundRequestView | null;
  history: PaymentHistoryItem[];
}

export interface FeeRuleView {
  feeRuleId: string;
  billerId: string;
  version: number;
  formulaType: FeeFormulaType;
  flatAmountEgp: string | null;
  rateBps: number | null;
  minFeeEgp: string | null;
  maxFeeEgp: string | null;
  tierThresholdEgp: string | null;
  effectiveFrom: string;
  effectiveTo: string | null;
}

export interface PromotionView {
  promotionId: string;
  billerId: string;
  name: string;
  status: PromotionStatus;
  startsAt: string;
  endsAt: string;
  feeOverrideEgp: string | null;
}

export interface LimitRuleView {
  limitRuleId: string;
  verificationTier: VerificationTier;
  version: number;
  minPaymentEgp: string;
  maxPaymentEgp: string;
  singlePaymentCapEgp: string;
  dailyAllowanceEgp: string;
  effectiveFrom: string;
  effectiveTo: string | null;
}

export interface DailyTotalsView {
  businessDate: string;
  billerId: string | null;
  asOf: string | null;
  lagSeconds: number | null;
  paymentCount: number;
  paymentAmountEgp: string;
  feeEgp: string;
  commissionEgp: string;
  failureCount: number;
  failureAmountEgp: string;
}

export interface NotificationDeliveryView {
  deliveryId: string;
  attemptNo: number;
  providerStatus: string | null;
  errorCode: string | null;
  attemptedAt: string;
  deliveredAt: string | null;
}

export interface NotificationTask {
  notificationId: string;
  paymentRef: string | null;
  channel: 'SMS' | 'PUSH';
  status: NotificationStatus;
  attempts: number;
  nextDueAt?: string;
  deliveredAt: string | null;
  createdAt?: string;
  lastError?: string | null;
  deliveries?: NotificationDeliveryView[];
}

export interface AuditRecord {
  auditId: string;
  actorType: ActorType;
  actorId?: string;
  actorLabel: string;
  action: string;
  entityType: string;
  entityId: string;
  paymentRef: string | null;
  reason: string | null;
  occurredAt: string;
}

export interface ReconciliationReport {
  runId: string;
  runNo: number;
  billerId: string;
  businessDate: string;
  status: ReconRunStatus;
  settlementTotalEgp: string;
  discrepancyCount: number;
  generatedAt: string;
}

export interface ReconciliationDiscrepancy {
  discrepancyId: string;
  runId?: string;
  paymentRef: string | null;
  discrepancyType: DiscrepancyType;
  status: DiscrepancyStatus;
  detectedAt: string;
  details?: unknown;
}

export interface ReconciliationReportDetail extends ReconciliationReport {
  discrepancies?: ReconciliationDiscrepancy[];
  settlementRecord?: unknown;
}

export interface PageResponse<T> {
  items: T[];
  nextCursor: string | null;
  total?: number;
}
