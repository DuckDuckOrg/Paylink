export interface AppConfiguration {
  port: number;
  nodeEnv: string;
  databaseUrl: string;
  redisUrl?: string;
  kafkaBrokers: string[];
  kafkaClientId: string;
  kafkaTopics: Record<string, string>;
  serviceName: string;
  serviceVersion: string;
  betterAuthSecret: string;
  betterAuthUrl: string;
  arcjetKey?: string;
  arcjetMode: 'DRY_RUN' | 'LIVE';
  serviceUrls: Record<string, string>;
  /** Which service currently serves the movable refund routes. */
  eventsConsumerEnabled: boolean;
  outboxRelayEnabled: boolean;
  unknownResolverEnabled: boolean;
  unknownResolverIntervalMs: number;
  refundRecoveryEnabled: boolean;
  refundRecoveryIntervalMs: number;
  outboxPollIntervalMs: number;
  outboxBatchSize: number;
  outboxMaxAttempts: number;
  outboxLeaseMs: number;
  internalServiceToken?: string;
}

const serviceUrl = (name: string, fallback: string): string =>
  process.env[`${name.toUpperCase()}_URL`] ?? fallback;

const csv = (value: string | undefined, fallback: string[]): string[] =>
  value
    ? value
        .split(',')
        .map((item) => item.trim())
        .filter(Boolean)
    : fallback;

export default (): AppConfiguration => ({
  port: Number(process.env.PORT ?? 3000),
  nodeEnv: process.env.NODE_ENV ?? 'development',
  databaseUrl: process.env.DATABASE_URL,
  redisUrl: process.env.REDIS_URL || undefined,
  kafkaBrokers: csv(process.env.KAFKA_BROKERS, ['localhost:9092']),
  kafkaClientId: process.env.KAFKA_CLIENT_ID ?? process.env.SERVICE_NAME ?? 'paylink',
  // Topic names are a contract; producers and consumers relay through their own outbox.
  kafkaTopics: {
    payments: process.env.KAFKA_TOPIC_PAYMENTS ?? 'paylink.payments',
    paymentResults: process.env.KAFKA_TOPIC_PAYMENT_RESULTS ?? 'paylink.payment-results',
    billerEvents: process.env.KAFKA_TOPIC_BILLER_EVENTS ?? 'paylink.biller-events',
    notifications: process.env.KAFKA_TOPIC_NOTIFICATIONS ?? 'paylink.notifications',
    audit: process.env.KAFKA_TOPIC_AUDIT ?? 'paylink.audit',
  },
  serviceName: process.env.SERVICE_NAME ?? 'unknown',
  serviceVersion: process.env.SERVICE_VERSION ?? 'dev',
  betterAuthSecret: process.env.BETTER_AUTH_SECRET,
  betterAuthUrl: process.env.BETTER_AUTH_URL ?? 'http://localhost:3000',
  arcjetKey: process.env.ARCJET_KEY || undefined,
  arcjetMode: process.env.ARCJET_MODE === 'LIVE' ? 'LIVE' : 'DRY_RUN',
  serviceUrls: {
    s1: serviceUrl('S1', 'http://localhost:3000'),
    s2: serviceUrl('S2', 'http://localhost:3001'),
    s3: serviceUrl('S3', 'http://localhost:3002'),
    s4: serviceUrl('S4', 'http://localhost:3003'),
    s5: serviceUrl('S5', 'http://localhost:3004'),
    s6: serviceUrl('S6', 'http://localhost:3005'),
    s7: serviceUrl('S7', 'http://localhost:3006'),
  },
  eventsConsumerEnabled: process.env.EVENTS_CONSUMER_ENABLED !== 'false',
  outboxRelayEnabled: process.env.OUTBOX_RELAY_ENABLED !== 'false',
  // Background loops stay off in tests unless a test starts them explicitly.
  unknownResolverEnabled:
    process.env.UNKNOWN_RESOLVER_ENABLED !== undefined
      ? process.env.UNKNOWN_RESOLVER_ENABLED !== 'false'
      : process.env.NODE_ENV !== 'test',
  unknownResolverIntervalMs: Number(process.env.UNKNOWN_RESOLVER_INTERVAL_MS ?? 60_000),
  refundRecoveryEnabled:
    process.env.REFUND_RECOVERY_ENABLED !== undefined
      ? process.env.REFUND_RECOVERY_ENABLED !== 'false'
      : process.env.NODE_ENV !== 'test',
  refundRecoveryIntervalMs: Number(process.env.REFUND_RECOVERY_INTERVAL_MS ?? 300_000),
  outboxPollIntervalMs: Number(process.env.OUTBOX_POLL_INTERVAL_MS ?? 1000),
  outboxBatchSize: Number(process.env.OUTBOX_BATCH_SIZE ?? 50),
  outboxMaxAttempts: Number(process.env.OUTBOX_MAX_ATTEMPTS ?? 5),
  outboxLeaseMs: Number(process.env.OUTBOX_LEASE_MS ?? 30000),
  internalServiceToken: process.env.INTERNAL_SERVICE_TOKEN || undefined,
});
