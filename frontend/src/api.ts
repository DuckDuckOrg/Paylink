import type { Principal } from './types';

const TOKEN_KEY = 'paylink.token';
const REFRESH_KEY = 'paylink.refresh';
const PRINCIPAL_KEY = 'paylink.principal';

export const getToken = (): string | null => localStorage.getItem(TOKEN_KEY);
export const getRefreshToken = (): string | null => localStorage.getItem(REFRESH_KEY);

export const setTokens = (accessToken: string | null, refreshToken?: string | null): void => {
  if (accessToken) {
    localStorage.setItem(TOKEN_KEY, accessToken);
  } else {
    localStorage.removeItem(TOKEN_KEY);
  }
  if (refreshToken !== undefined) {
    if (refreshToken) {
      localStorage.setItem(REFRESH_KEY, refreshToken);
    } else {
      localStorage.removeItem(REFRESH_KEY);
    }
  }
};

export const getPrincipal = (): Principal | null => {
  const raw = localStorage.getItem(PRINCIPAL_KEY);
  if (!raw) return null;
  try {
    return JSON.parse(raw) as Principal;
  } catch {
    return null;
  }
};

export const setPrincipal = (principal: Principal | null): void => {
  if (principal) {
    localStorage.setItem(PRINCIPAL_KEY, JSON.stringify(principal));
  } else {
    localStorage.removeItem(PRINCIPAL_KEY);
  }
};

export const clearAuth = (): void => {
  setTokens(null, null);
  setPrincipal(null);
};

export interface ProblemDetails {
  status?: number;
  title?: string;
  code?: string;
  detail?: string;
  message?: string | string[];
  errors?: Array<{ field?: string; reason?: string }>;
  requestId?: string;
}

export class ApiError extends Error {
  readonly code?: string;
  readonly detail: string;

  constructor(
    readonly status: number,
    readonly body: unknown,
  ) {
    const problem = (body && typeof body === 'object' ? body : {}) as ProblemDetails;
    const msgList = Array.isArray(problem.message) ? problem.message.join('; ') : problem.message;
    const fieldErrors = Array.isArray(problem.errors)
      ? problem.errors
          .map((e) => [e.field, e.reason].filter(Boolean).join(': '))
          .filter(Boolean)
          .join('; ')
      : '';
    const detail =
      [problem.detail || msgList || problem.title || `HTTP ${status}`, fieldErrors]
        .filter(Boolean)
        .join(' — ') || `HTTP ${status}`;

    super(detail);
    this.code = problem.code;
    this.detail = detail;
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
  let body: unknown = null;
  if (text) {
    try {
      body = JSON.parse(text);
    } catch {
      body = text;
    }
  }
  if (!response.ok) {
    throw new ApiError(response.status, body);
  }
  return body as T;
}

export function buildQuery(params: Record<string, string | number | boolean | undefined | null>): string {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== null && value !== '') {
      search.set(key, String(value));
    }
  }
  const qs = search.toString();
  return qs ? `?${qs}` : '';
}

export const idempotencyKey = (): string => crypto.randomUUID();
