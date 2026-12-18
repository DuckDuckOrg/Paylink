const TOKEN_KEY = 'paylink.token';
const PRINCIPAL_KEY = 'paylink.principal';

export interface Principal {
  actorId: string;
  actorType: 'CUSTOMER' | 'AGENT' | 'STAFF' | 'SYSTEM';
  role?: string | null;
  sessionId?: string;
  accountStatus?: string;
}

export const getToken = (): string | null => localStorage.getItem(TOKEN_KEY);

export const setToken = (token: string | null): void => {
  if (token) {
    localStorage.setItem(TOKEN_KEY, token);
  } else {
    localStorage.removeItem(TOKEN_KEY);
  }
};

export const getPrincipal = (): Principal | null => {
  const raw = localStorage.getItem(PRINCIPAL_KEY);
  return raw ? (JSON.parse(raw) as Principal) : null;
};

export const setPrincipal = (principal: Principal | null): void => {
  if (principal) {
    localStorage.setItem(PRINCIPAL_KEY, JSON.stringify(principal));
  } else {
    localStorage.removeItem(PRINCIPAL_KEY);
  }
};

export const clearAuth = (): void => {
  setToken(null);
  setPrincipal(null);
};

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly body: unknown,
  ) {
    super(`HTTP ${status}`);
  }
}

export async function api<T = unknown>(path: string, init: RequestInit = {}): Promise<T> {
  const token = getToken();
  const response = await fetch(`/api/v1${path}`, {
    ...init,
    headers: {
      'content-type': 'application/json',
      ...(token ? { authorization: `Bearer ${token}` } : {}),
      ...(init.headers ?? {}),
    },
  });
  const text = await response.text();
  const body: unknown = text ? JSON.parse(text) : null;
  if (!response.ok) {
    if (response.status === 401 && token) {
      clearAuth();
    }
    throw new ApiError(response.status, body);
  }
  return body as T;
}

export const idempotencyKey = (): string => crypto.randomUUID();
