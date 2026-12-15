import { jest } from '@jest/globals';

type AnyFn = (...args: unknown[]) => unknown;

function makeModel(): Record<string, AnyFn> {
  const target: Record<string, AnyFn> = {};
  return new Proxy(target, {
    get(obj, prop) {
      if (typeof prop !== 'string') return undefined;
      if (!(prop in obj)) obj[prop] = jest.fn(async () => null);
      return obj[prop];
    },
  });
}

export function createMockPrisma(): Record<string, unknown> {
  const models: Record<string, unknown> = {};
  const base: Record<string, unknown> = {
    $connect: jest.fn(async () => undefined),
    $disconnect: jest.fn(async () => undefined),
    $queryRaw: jest.fn(async () => 1),
    $executeRaw: jest.fn(async () => 0),
    $transaction: jest.fn(async (arg: unknown) => {
      if (typeof arg === 'function') return (arg as (tx: unknown) => Promise<unknown>)(base);
      if (Array.isArray(arg)) return Promise.all(arg);
      return null;
    }),
    onModuleDestroy: jest.fn(async () => undefined),
    ping: jest.fn(async () => undefined),
  };
  return new Proxy(base, {
    get(target, prop) {
      if (typeof prop !== 'string') return undefined;
      if (prop in target) return target[prop];
      if (prop.startsWith('$')) {
        target[prop] = jest.fn(async () => null);
        return target[prop];
      }
      models[prop] ??= makeModel();
      target[prop] = models[prop];
      return target[prop];
    },
  });
}
