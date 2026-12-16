import Joi from 'joi';

export const validationSchema = Joi.object({
  NODE_ENV: Joi.string().valid('development', 'production', 'test').default('development'),
  PORT: Joi.number().port().default(3000),
  DATABASE_URL: Joi.string()
    .uri({ scheme: ['postgresql', 'postgres'] })
    .required(),
  REDIS_URL: Joi.string()
    .uri({ scheme: ['redis', 'rediss'] })
    .allow('')
    .optional(),
  KAFKA_BROKERS: Joi.string().default('localhost:9092'),
  KAFKA_CLIENT_ID: Joi.string().default('paylink'),
  KAFKA_TOPIC_PAYMENTS: Joi.string().default('paylink.payments'),
  KAFKA_TOPIC_PAYMENT_RESULTS: Joi.string().default('paylink.payment-results'),
  KAFKA_TOPIC_BILLER_EVENTS: Joi.string().default('paylink.biller-events'),
  KAFKA_TOPIC_NOTIFICATIONS: Joi.string().default('paylink.notifications'),
  KAFKA_TOPIC_AUDIT: Joi.string().default('paylink.audit'),
  SERVICE_NAME: Joi.string().default('unknown'),
  SERVICE_VERSION: Joi.string().default('dev'),
  BETTER_AUTH_SECRET: Joi.string().min(32).required(),
  BETTER_AUTH_URL: Joi.string().uri().default('http://localhost:3000'),
  ARCJET_KEY: Joi.string().allow('').optional(),
  ARCJET_MODE: Joi.string().valid('DRY_RUN', 'LIVE').default('DRY_RUN'),
  S1_URL: Joi.string().uri().default('http://localhost:3000'),
  S2_URL: Joi.string().uri().default('http://localhost:3001'),
  S3_URL: Joi.string().uri().default('http://localhost:3002'),
  S4_URL: Joi.string().uri().default('http://localhost:3003'),
  S5_URL: Joi.string().uri().default('http://localhost:3004'),
  S6_URL: Joi.string().uri().default('http://localhost:3005'),
  S7_URL: Joi.string().uri().default('http://localhost:3006'),
  EVENTS_CONSUMER_ENABLED: Joi.boolean().default(true),
  OUTBOX_RELAY_ENABLED: Joi.boolean().default(true),
  OUTBOX_POLL_INTERVAL_MS: Joi.number().integer().min(100).default(1000),
  OUTBOX_BATCH_SIZE: Joi.number().integer().min(1).max(500).default(50),
  OUTBOX_MAX_ATTEMPTS: Joi.number().integer().min(1).max(100).default(5),
  OUTBOX_LEASE_MS: Joi.number().integer().min(1000).default(30000),
  INTERNAL_SERVICE_TOKEN: Joi.string().min(16).allow('').optional(),
});
