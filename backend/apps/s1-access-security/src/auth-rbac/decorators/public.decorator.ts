import { SetMetadata } from '@nestjs/common';

export const IS_PUBLIC_KEY = 'paylink:isPublic';

/**
 * Marks a route (or a whole controller) as reachable without a bearer token.
 * Only login, OTP verification, refresh, registration and the TopUpNet webhook
 * are public; infrastructure probes are allow-listed by path in the guard.
 */
export const Public = (): MethodDecorator & ClassDecorator => SetMetadata(IS_PUBLIC_KEY, true);
