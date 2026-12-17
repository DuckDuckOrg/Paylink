import { randomBytes } from 'node:crypto';
import 'reflect-metadata';

// ConfigModule validates when the module is imported, before test hooks run.
process.env.NODE_ENV = 'test';
process.env.DATABASE_URL ??= 'postgresql://test:test@127.0.0.1:5432/test?schema=public';
process.env.BETTER_AUTH_SECRET ??= randomBytes(32).toString('hex');
process.env.S2_REGISTRATION_HMAC_SECRET ??= randomBytes(32).toString('hex');
process.env.S2_REGISTRATION_KEY_ENCRYPTION_SECRET ??= randomBytes(32).toString('hex');
process.env.S2_REGISTRATION_HMAC_KID ??= 'test-k1';
