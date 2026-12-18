import 'reflect-metadata';
import {
  ForbiddenException,
  HttpException,
  UnauthorizedException,
  UnprocessableEntityException,
} from '@nestjs/common';
import type { ConfigService } from '@paylink/platform';
import { AuthRbacService } from '../../apps/s1-access-security/src/auth-rbac/auth-rbac.service';
import { authAuditRetention } from '../../apps/s1-access-security/src/auth-rbac/auth.constants';
import type { AccountView } from '../../apps/s1-access-security/src/auth-rbac/domain/account-view';
import type { AuthPrincipal } from '../../apps/s1-access-security/src/auth-rbac/domain/auth-principal';
import type { OtpChallenge } from '../../apps/s1-access-security/src/auth-rbac/domain/otp-challenge';
import { OtpChallengeService } from '../../apps/s1-access-security/src/auth-rbac/otp-challenge-service.service';
import { AccountLookupPort } from '../../apps/s1-access-security/src/auth-rbac/ports/account-lookup-port.port';
import {
  AuthAuditPort,
  type AuthAuditEntry,
} from '../../apps/s1-access-security/src/auth-rbac/ports/auth-audit-port.port';
import {
  OtpEventPublisher,
  type OtpRequestedEvent,
} from '../../apps/s1-access-security/src/auth-rbac/ports/otp-event-publisher.port';
import { RateLimiterPort } from '../../apps/s1-access-security/src/auth-rbac/ports/rate-limiter.port';
import { SessionRepository } from '../../apps/s1-access-security/src/auth-rbac/ports/session-repository.port';
import {
  AuthTransaction,
  UnitOfWork,
} from '../../apps/s1-access-security/src/auth-rbac/ports/unit-of-work.port';
import { AuthOtpChallengeRepository } from '../../apps/s1-access-security/src/auth-rbac/repositories/auth-otp-challenge.repository';
import {
  AuthRefreshTokenRepository,
  type RefreshTokenRecord,
} from '../../apps/s1-access-security/src/auth-rbac/repositories/auth-refresh-token.repository';
import {
  AuthStepUpTokenRepository,
  type StepUpTokenRecord,
} from '../../apps/s1-access-security/src/auth-rbac/repositories/auth-step-up-token.repository';
import { StepUpPolicy } from '../../apps/s1-access-security/src/auth-rbac/step-up-policy.service';
import { TokenService } from '../../apps/s1-access-security/src/auth-rbac/token-service.service';
import type { IssuedSession } from '../../apps/s1-access-security/src/auth-rbac/domain/token-pair';

const SECRET = 'test-secret-that-is-at-least-32-chars';
const NOW = new Date('2026-12-14T12:00:00.000Z');
const CUSTOMER_ID = '11111111-1111-4111-8111-111111111111';
const STAFF_ID = '33333333-3333-4333-8333-333333333333';

const sessionId = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

class FakeUnitOfWork extends UnitOfWork {
  runs = 0;

  async run<T>(work: (transaction: AuthTransaction) => Promise<T>): Promise<T> {
    this.runs += 1;
    return work(new AuthTransaction({}));
  }
}

class FakeRateLimiter extends RateLimiterPort {
  blocked = false;
  readonly keys: string[] = [];

  async allow(key: string): Promise<boolean> {
    this.keys.push(key);
    return !this.blocked;
  }
}

class FakeAccounts extends AccountLookupPort {
  readonly accounts = new Map<string, AccountView>();
  readonly passwords = new Map<string, string>();

  seed(account: AccountView, password = 'correct horse'): void {
    this.accounts.set(account.email, account);
    this.passwords.set(account.email, password);
  }

  async getAccount(actorId: string): Promise<AccountView | null> {
    return [...this.accounts.values()].find((account) => account.actorId === actorId) ?? null;
  }

  async authenticate(username: string, password: string): Promise<AccountView | null> {
    const account = this.accounts.get(username);
    return account && this.passwords.get(username) === password ? account : null;
  }
}

class FakeSessions extends SessionRepository {
  issued: IssuedSession[] = [];
  readonly revoked: string[] = [];
  failIssue = false;
  private counter = 0;

  async issue(_actorId: string): Promise<IssuedSession> {
    if (this.failIssue) {
      throw new Error('identity unavailable');
    }
    this.counter += 1;
    const session = {
      sessionId: sessionId(this.counter),
      accessToken: `access-${this.counter}`,
      expiresAt: new Date(NOW.getTime() + 15 * 60 * 1000),
    };
    this.issued.push(session);
    return session;
  }

  async rotate(_actorId: string, currentAccessToken: string): Promise<IssuedSession> {
    const next = await this.issue(_actorId);
    await this.revoke(currentAccessToken);
    return next;
  }

  async revoke(accessToken: string): Promise<void> {
    this.revoked.push(accessToken);
  }
}

class FakeOtpChallenges extends AuthOtpChallengeRepository {
  readonly rows = new Map<string, OtpChallenge>();

  async create(challenge: OtpChallenge): Promise<void> {
    this.rows.set(challenge.challengeId, { ...challenge });
  }

  async findById(challengeId: string): Promise<OtpChallenge | null> {
    const row = this.rows.get(challengeId);
    return row ? { ...row } : null;
  }

  async findActive(sessionId: string, action: string, now: Date): Promise<OtpChallenge | null> {
    return (
      [...this.rows.values()]
        .filter(
          (row) =>
            row.sessionId === sessionId &&
            row.action === action &&
            row.purpose === 'STEP_UP' &&
            !row.consumedAt &&
            row.expiresAt > now,
        )
        .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())[0] ?? null
    );
  }

  async supersede(
    scope: {
      actorId: string;
      sessionId: string | null;
      action: string | null;
    },
    now: Date,
  ): Promise<void> {
    for (const row of this.rows.values()) {
      if (
        row.actorId === scope.actorId &&
        row.sessionId === scope.sessionId &&
        row.action === scope.action &&
        !row.consumedAt
      ) {
        row.consumedAt = now;
      }
    }
  }

  async recordFailure(challengeId: string): Promise<void> {
    const row = this.rows.get(challengeId);
    if (row && !row.consumedAt && row.failedAttempts < 5) {
      row.failedAttempts += 1;
    }
  }

  async consume(challengeId: string, now: Date): Promise<boolean> {
    const row = this.rows.get(challengeId);
    if (!row || row.consumedAt || row.failedAttempts >= 5) {
      return false;
    }
    row.consumedAt = now;
    return true;
  }
}

class FakeRefreshTokens extends AuthRefreshTokenRepository {
  readonly rows = new Map<string, RefreshTokenRecord>();

  async create(record: RefreshTokenRecord): Promise<void> {
    this.rows.set(record.tokenHash, { ...record });
  }

  async findByHash(tokenHash: string): Promise<RefreshTokenRecord | null> {
    const row = this.rows.get(tokenHash);
    return row ? { ...row } : null;
  }

  async consume(tokenHash: string, replacedBy: string, now: Date): Promise<boolean> {
    const row = this.rows.get(tokenHash);
    if (!row || row.consumedAt || row.revokedAt || row.expiresAt <= now) {
      return false;
    }
    row.consumedAt = now;
    row.replacedBy = replacedBy;
    return true;
  }

  async revokeFamily(familyId: string, now: Date): Promise<string[]> {
    const tokens = new Set<string>();
    for (const row of this.rows.values()) {
      if (row.familyId === familyId && !row.revokedAt) {
        row.revokedAt = now;
        tokens.add(row.accessToken);
      }
    }
    return [...tokens];
  }

  async revokeForSession(sessionId: string, now: Date): Promise<string[]> {
    const families = new Set(
      [...this.rows.values()]
        .filter((row) => row.sessionId === sessionId)
        .map((row) => row.familyId),
    );
    const tokens = new Set<string>();
    for (const row of this.rows.values()) {
      if (families.has(row.familyId) && !row.revokedAt) {
        row.revokedAt = now;
        tokens.add(row.accessToken);
      }
    }
    return [...tokens];
  }
}

class FakeStepUpTokens extends AuthStepUpTokenRepository {
  readonly rows = new Map<string, StepUpTokenRecord>();

  async create(record: StepUpTokenRecord): Promise<void> {
    this.rows.set(record.tokenHash, { ...record });
  }

  async findByHash(tokenHash: string): Promise<StepUpTokenRecord | null> {
    const row = this.rows.get(tokenHash);
    return row ? { ...row } : null;
  }

  async consume(tokenHash: string, now: Date): Promise<boolean> {
    const row = this.rows.get(tokenHash);
    if (!row || row.consumedAt || row.expiresAt <= now) {
      return false;
    }
    row.consumedAt = now;
    return true;
  }

  async revokeOpen(auditId: string, sessionId: string, action: string, now: Date): Promise<void> {
    for (const row of this.rows.values()) {
      if (
        row.actorId === auditId &&
        row.sessionId === sessionId &&
        row.action === action &&
        !row.consumedAt
      ) {
        row.consumedAt = now;
      }
    }
  }
}

class FakeAudit extends AuthAuditPort {
  readonly entries: AuthAuditEntry[] = [];

  async record(entry: AuthAuditEntry): Promise<void> {
    this.entries.push(entry);
  }
}

class FakeOtpEvents extends OtpEventPublisher {
  readonly events: OtpRequestedEvent[] = [];

  async publishOtpRequested(event: OtpRequestedEvent): Promise<void> {
    this.events.push(event);
  }
}

const customerAccount = (overrides: Partial<AccountView> = {}): AccountView => ({
  actorId: CUSTOMER_ID,
  actorType: 'CUSTOMER',
  role: null,
  accountStatus: 'ACTIVE',
  email: 'ada@example.com',
  phone: null,
  ...overrides,
});

const principalFor = (overrides: Partial<AuthPrincipal> = {}): AuthPrincipal => ({
  actorId: CUSTOMER_ID,
  actorType: 'CUSTOMER',
  role: null,
  sessionId: sessionId(1),
  accountStatus: 'ACTIVE',
  ...overrides,
});

function build() {
  const accounts = new FakeAccounts();
  const sessions = new FakeSessions();
  const otpRows = new FakeOtpChallenges();
  const refreshRows = new FakeRefreshTokens();
  const stepUpRows = new FakeStepUpTokens();
  const audit = new FakeAudit();
  const otpEvents = new FakeOtpEvents();
  const rateLimiter = new FakeRateLimiter();
  const unitOfWork = new FakeUnitOfWork();
  const config = { get: () => SECRET } as unknown as ConfigService;
  const tokens = new TokenService(config);
  const otp = new OtpChallengeService(otpRows, tokens, otpEvents, audit, unitOfWork);
  const stepUp = new StepUpPolicy(tokens, stepUpRows);
  const service = new AuthRbacService(
    accounts,
    sessions,
    otp,
    stepUp,
    tokens,
    refreshRows,
    audit,
    rateLimiter,
    unitOfWork,
  );

  return {
    accounts,
    sessions,
    otpRows,
    refreshRows,
    stepUpRows,
    audit,
    otpEvents,
    rateLimiter,
    unitOfWork,
    tokens,
    stepUp,
    service,
  };
}

async function loginAs(
  harness: ReturnType<typeof build>,
  account = customerAccount(),
  password = 'correct horse',
) {
  harness.accounts.seed(account, password);
  const challenge = await harness.service.login(
    { username: account.email, password } as never,
    NOW,
  );
  const otp = harness.otpEvents.events.at(-1)?.otp as string;
  return { account, challenge, otp };
}

describe('S1-AUTH-01 - login', () => {
  it('S1-AUTH-01 - valid credentials start a LOGIN OTP challenge and publish it', async () => {
    const harness = build();
    const { challenge, otp } = await loginAs(harness);

    expect(challenge).toMatchObject({ purpose: 'LOGIN', channel: 'PUSH' });
    expect(challenge.expiresAt).toBe(new Date(NOW.getTime() + 300_000).toISOString());
    expect(otp).toMatch(/^\d{6}$/);
    expect(harness.otpEvents.events).toHaveLength(1);
    expect(harness.otpEvents.events[0]).toMatchObject({
      actorId: CUSTOMER_ID,
      challengeId: challenge.challengeId,
      purpose: 'LOGIN',
      action: null,
    });
    const stored = harness.otpRows.rows.get(challenge.challengeId);
    expect(stored?.otpHash).not.toBe(otp);
    expect(harness.audit.entries.map((entry) => entry.action)).toContain('OTP_CHALLENGE_LOGIN');
  });

  it('S1-AUTH-01 - echoes the OTP only in development, never in production', async () => {
    const previous = { nodeEnv: process.env.NODE_ENV, flag: process.env.AUTH_DEV_OTP_ECHO };
    try {
      process.env.NODE_ENV = 'development';
      delete process.env.AUTH_DEV_OTP_ECHO;
      const dev = await loginAs(build());
      expect((dev.challenge as { devOtp?: string }).devOtp).toBe(dev.otp);

      process.env.NODE_ENV = 'production';
      process.env.AUTH_DEV_OTP_ECHO = 'true';
      const prod = await loginAs(build());
      expect((prod.challenge as { devOtp?: string }).devOtp).toBeUndefined();
    } finally {
      process.env.NODE_ENV = previous.nodeEnv;
      if (previous.flag === undefined) {
        delete process.env.AUTH_DEV_OTP_ECHO;
      } else {
        process.env.AUTH_DEV_OTP_ECHO = previous.flag;
      }
    }
  });

  it('S1-AUTH-01 - bad credentials are one generic 401 whether or not the identity exists', async () => {
    const harness = build();
    harness.accounts.seed(customerAccount());

    const wrongPassword = harness.service
      .login({ username: 'ada@example.com', password: 'wrong password' } as never, NOW)
      .catch((error: unknown) => error);
    const unknownUser = harness.service
      .login({ username: 'nobody@example.com', password: 'wrong password' } as never, NOW)
      .catch((error: unknown) => error);

    const first = (await wrongPassword) as UnauthorizedException;
    const second = (await unknownUser) as UnauthorizedException;

    expect(first).toBeInstanceOf(UnauthorizedException);
    expect(second).toBeInstanceOf(UnauthorizedException);
    expect(first.message).toBe('Invalid credentials.');
    expect(second.message).toBe(first.message);
    expect(harness.otpEvents.events).toHaveLength(0);
  });

  it('S1-AUTH-01 - a blocked account is 422', async () => {
    const harness = build();
    harness.accounts.seed(customerAccount({ accountStatus: 'BLOCKED' }));

    await expect(
      harness.service.login(
        { username: 'ada@example.com', password: 'correct horse' } as never,
        NOW,
      ),
    ).rejects.toBeInstanceOf(UnprocessableEntityException);
    expect(harness.otpEvents.events).toHaveLength(0);
  });

  it('S1-AUTH-01 - rate limiting is 429', async () => {
    const harness = build();
    harness.rateLimiter.blocked = true;

    await expect(
      harness.service.login(
        { username: 'ada@example.com', password: 'correct horse' } as never,
        NOW,
      ),
    ).rejects.toMatchObject({ status: 429 });
  });

  it('S1-AUTH-01 - a new challenge supersedes the previous open one', async () => {
    const harness = build();
    const first = await loginAs(harness);
    const second = await loginAs(harness);

    expect(harness.otpRows.rows.get(first.challenge.challengeId)?.consumedAt).toEqual(NOW);
    expect(harness.otpRows.rows.get(second.challenge.challengeId)?.consumedAt).toBeNull();
  });
});

describe('S1-AUTH-02 - verifyOtp', () => {
  it('S1-AUTH-02 - a valid OTP issues one token pair and consumes the challenge', async () => {
    const harness = build();
    const { challenge, otp } = await loginAs(harness);

    const pair = await harness.service.verifyOtp(
      { challengeId: challenge.challengeId, otp } as never,
      NOW,
    );

    expect(pair.accessToken).toBe('access-1');
    expect(pair.refreshToken).toMatch(/^rt_[0-9a-f]{64}$/);
    expect(pair.tokenType).toBe('Bearer');
    expect(pair.principal).toMatchObject({
      actorId: CUSTOMER_ID,
      actorType: 'CUSTOMER',
      role: null,
      accountStatus: 'ACTIVE',
      sessionId: sessionId(1),
    });
    expect(harness.otpRows.rows.get(challenge.challengeId)?.consumedAt).toEqual(NOW);
    expect(harness.refreshRows.rows.size).toBe(1);
    const stored = [...harness.refreshRows.rows.values()][0];
    expect(stored.tokenHash).toBe(harness.tokens.hashToken(pair.refreshToken));
    expect(stored.tokenHash).not.toBe(pair.refreshToken);
    expect(harness.audit.entries.map((entry) => entry.action)).toContain('OTP_VERIFIED');
  });

  it('S1-AUTH-02 - a wrong OTP is a generic 401 and counts an attempt', async () => {
    const harness = build();
    const { challenge } = await loginAs(harness);

    await expect(
      harness.service.verifyOtp(
        { challengeId: challenge.challengeId, otp: '000000' } as never,
        NOW,
      ),
    ).rejects.toBeInstanceOf(UnauthorizedException);
    expect(harness.otpRows.rows.get(challenge.challengeId)?.failedAttempts).toBe(1);
    expect(harness.sessions.issued).toHaveLength(0);
  });

  it('S1-AUTH-02 - an expired OTP is rejected', async () => {
    const harness = build();
    const { challenge, otp } = await loginAs(harness);

    await expect(
      harness.service.verifyOtp(
        { challengeId: challenge.challengeId, otp } as never,
        new Date(NOW.getTime() + 301_000),
      ),
    ).rejects.toBeInstanceOf(UnauthorizedException);
  });

  it('S1-AUTH-02 - a used OTP is rejected on replay and creates no second session', async () => {
    const harness = build();
    const { challenge, otp } = await loginAs(harness);
    await harness.service.verifyOtp({ challengeId: challenge.challengeId, otp } as never, NOW);

    await expect(
      harness.service.verifyOtp({ challengeId: challenge.challengeId, otp } as never, NOW),
    ).rejects.toBeInstanceOf(UnauthorizedException);
    expect(harness.sessions.issued).toHaveLength(1);
    expect(harness.refreshRows.rows.size).toBe(1);
  });

  it('S1-AUTH-02 - five failures invalidate the challenge, even for the right OTP', async () => {
    const harness = build();
    const { challenge, otp } = await loginAs(harness);

    for (let attempt = 0; attempt < 5; attempt += 1) {
      await expect(
        harness.service.verifyOtp(
          { challengeId: challenge.challengeId, otp: '000000' } as never,
          NOW,
        ),
      ).rejects.toBeInstanceOf(UnauthorizedException);
    }

    await expect(
      harness.service.verifyOtp({ challengeId: challenge.challengeId, otp } as never, NOW),
    ).rejects.toBeInstanceOf(UnauthorizedException);
    expect(harness.sessions.issued).toHaveLength(0);
  });

  it('S1-AUTH-02 - an account blocked after the challenge cannot verify', async () => {
    const harness = build();
    const { challenge, otp } = await loginAs(harness);
    harness.accounts.accounts.set('ada@example.com', customerAccount({ accountStatus: 'BLOCKED' }));

    await expect(
      harness.service.verifyOtp({ challengeId: challenge.challengeId, otp } as never, NOW),
    ).rejects.toBeInstanceOf(UnauthorizedException);
    expect(harness.sessions.issued).toHaveLength(0);
  });
});

describe('S1-AUTH-03 - refreshToken', () => {
  async function issuedPair(harness: ReturnType<typeof build>) {
    const { challenge, otp } = await loginAs(harness);
    return harness.service.verifyOtp({ challengeId: challenge.challengeId, otp } as never, NOW);
  }

  it('S1-AUTH-03 - rotates the pair and consumes the old refresh token', async () => {
    const harness = build();
    const pair = await issuedPair(harness);

    const rotated = await harness.service.refreshToken(
      { refreshToken: pair.refreshToken } as never,
      NOW,
    );

    expect(rotated.accessToken).not.toBe(pair.accessToken);
    expect(rotated.refreshToken).not.toBe(pair.refreshToken);
    const oldRow = harness.refreshRows.rows.get(harness.tokens.hashToken(pair.refreshToken));
    expect(oldRow?.consumedAt).toEqual(NOW);
    expect(harness.refreshRows.rows.size).toBe(2);
    expect(harness.sessions.revoked).toContain(pair.accessToken);
  });

  it('S1-AUTH-03 - replaying a consumed refresh token revokes the family and the session', async () => {
    const harness = build();
    const pair = await issuedPair(harness);
    const rotated = await harness.service.refreshToken(
      { refreshToken: pair.refreshToken } as never,
      NOW,
    );

    await expect(
      harness.service.refreshToken({ refreshToken: pair.refreshToken } as never, NOW),
    ).rejects.toBeInstanceOf(UnauthorizedException);

    expect(harness.sessions.revoked).toEqual(expect.arrayContaining([rotated.accessToken]));
    for (const row of harness.refreshRows.rows.values()) {
      expect(row.revokedAt).toEqual(NOW);
    }
  });

  it('S1-AUTH-03 - a revoked grant is 403', async () => {
    const harness = build();
    const pair = await issuedPair(harness);
    const row = harness.refreshRows.rows.get(harness.tokens.hashToken(pair.refreshToken));
    if (row) {
      row.revokedAt = NOW;
    }

    await expect(
      harness.service.refreshToken({ refreshToken: pair.refreshToken } as never, NOW),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('S1-AUTH-03 - a blocked account is 403 and its session is revoked', async () => {
    const harness = build();
    const pair = await issuedPair(harness);
    harness.accounts.accounts.set('ada@example.com', customerAccount({ accountStatus: 'BLOCKED' }));

    await expect(
      harness.service.refreshToken({ refreshToken: pair.refreshToken } as never, NOW),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(harness.sessions.revoked).toContain(pair.accessToken);
  });

  it('S1-AUTH-03 - an unknown refresh token is 401', async () => {
    const harness = build();

    await expect(
      harness.service.refreshToken({ refreshToken: `rt_${'a'.repeat(64)}` } as never, NOW),
    ).rejects.toBeInstanceOf(UnauthorizedException);
  });
});

describe('S1-AUTH-04 - logout', () => {
  it('S1-AUTH-04 - revokes the session and its refresh family', async () => {
    const harness = build();
    const { challenge, otp } = await loginAs(harness);
    await harness.service.verifyOtp({ challengeId: challenge.challengeId, otp } as never, NOW);
    const principal = principalFor();

    await harness.service.logout('access-1', principal, NOW);

    expect(harness.sessions.revoked).toContain('access-1');
    for (const row of harness.refreshRows.rows.values()) {
      expect(row.revokedAt).toEqual(NOW);
    }
    expect(harness.audit.entries.map((entry) => entry.action)).toContain('LOGOUT');
  });

  it('S1-AUTH-04 - a repeated logout is idempotent', async () => {
    const harness = build();
    const principal = principalFor();

    await harness.service.logout('access-1', principal, NOW);
    await expect(harness.service.logout('access-1', principal, NOW)).resolves.toBeUndefined();
  });
});

describe('S1-AUTH-05 - stepUp', () => {
  async function stepUpHarness() {
    const harness = build();
    harness.accounts.seed(customerAccount());
    const challenge = await harness.service.stepUpChallenge(
      { action: 'REFUND_APPROVE' } as never,
      principalFor(),
      NOW,
    );
    const otp = harness.otpEvents.events.at(-1)?.otp as string;
    return { harness, challenge, otp };
  }

  it('S1-AUTH-05 - a valid OTP issues a step-up token bound to the action', async () => {
    const { harness, otp } = await stepUpHarness();

    const token = await harness.service.stepUp(
      { action: 'REFUND_APPROVE', otp } as never,
      principalFor(),
      NOW,
    );

    expect(token.stepUpToken).toMatch(/^su_[0-9a-f]{64}$/);
    expect(token.action).toBe('REFUND_APPROVE');
    expect(token.expiresAt).toBe(new Date(NOW.getTime() + 300_000).toISOString());
    expect(harness.stepUpRows.rows.size).toBe(1);
    expect(harness.audit.entries.map((entry) => entry.action)).toContain('STEP_UP_VERIFIED');
  });

  it('S1-AUTH-05 - a wrong OTP is 401', async () => {
    const { harness } = await stepUpHarness();

    await expect(
      harness.service.stepUp(
        { action: 'REFUND_APPROVE', otp: '000000' } as never,
        principalFor(),
        NOW,
      ),
    ).rejects.toBeInstanceOf(UnauthorizedException);
  });

  it('S1-AUTH-05 - a missing challenge is 401', async () => {
    const harness = build();

    await expect(
      harness.service.stepUp(
        { action: 'REFUND_APPROVE', otp: '123456' } as never,
        principalFor(),
        NOW,
      ),
    ).rejects.toBeInstanceOf(UnauthorizedException);
  });

  it('S1-AUTH-05 - a challenge for another action is rejected', async () => {
    const { harness, otp } = await stepUpHarness();

    await expect(
      harness.service.stepUp({ action: 'ACCOUNT_BLOCK', otp } as never, principalFor(), NOW),
    ).rejects.toBeInstanceOf(UnauthorizedException);
  });

  it('S1-AUTH-05 - an expired step-up token is rejected', async () => {
    const { harness, otp } = await stepUpHarness();
    const token = await harness.service.stepUp(
      { action: 'REFUND_APPROVE', otp } as never,
      principalFor(),
      NOW,
    );

    await expect(
      harness.stepUp.verify(token.stepUpToken, 'REFUND_APPROVE', new Date(NOW.getTime() + 301_000)),
    ).resolves.toBe(false);
  });

  it('S1-AUTH-05 - a reused step-up token is rejected', async () => {
    const { harness, otp } = await stepUpHarness();
    const token = await harness.service.stepUp(
      { action: 'REFUND_APPROVE', otp } as never,
      principalFor(),
      NOW,
    );

    await expect(harness.stepUp.verify(token.stepUpToken, 'REFUND_APPROVE', NOW)).resolves.toBe(
      true,
    );
    await expect(harness.stepUp.verify(token.stepUpToken, 'REFUND_APPROVE', NOW)).resolves.toBe(
      false,
    );
  });

  it('S1-AUTH-05 - a wrong action on a valid token is rejected', async () => {
    const { harness, otp } = await stepUpHarness();
    const token = await harness.service.stepUp(
      { action: 'REFUND_APPROVE', otp } as never,
      principalFor(),
      NOW,
    );

    await expect(harness.stepUp.verify(token.stepUpToken, 'ACCOUNT_BLOCK', NOW)).resolves.toBe(
      false,
    );
  });
});

describe('S1-AUTH-07 - stepUpChallenge', () => {
  it('S1-AUTH-07 - the challenge is bound to the session and action and supersedes older ones', async () => {
    const harness = build();
    harness.accounts.seed(customerAccount());
    const principal = principalFor();

    const first = await harness.service.stepUpChallenge(
      { action: 'REFUND_APPROVE' } as never,
      principal,
      NOW,
    );
    const second = await harness.service.stepUpChallenge(
      { action: 'REFUND_APPROVE' } as never,
      principal,
      new Date(NOW.getTime() + 1000),
    );

    expect(second.challengeId).not.toBe(first.challengeId);
    expect(harness.otpRows.rows.get(first.challengeId)?.consumedAt).toEqual(
      new Date(NOW.getTime() + 1000),
    );
    expect(harness.otpRows.rows.get(second.challengeId)).toMatchObject({
      purpose: 'STEP_UP',
      action: 'REFUND_APPROVE',
      sessionId: principal.sessionId,
    });
    expect(harness.otpEvents.events.at(-1)).toMatchObject({
      challengeId: second.challengeId,
      action: 'REFUND_APPROVE',
      purpose: 'STEP_UP',
    });
  });

  it('S1-AUTH-07 - rate limiting is 429', async () => {
    const harness = build();
    harness.rateLimiter.blocked = true;

    await expect(
      harness.service.stepUpChallenge({ action: 'REFUND_APPROVE' } as never, principalFor(), NOW),
    ).rejects.toBeInstanceOf(HttpException);
  });
});

describe('S1-AUTH-06 - me', () => {
  it('S1-AUTH-06 - returns the verified principal', () => {
    const harness = build();

    expect(harness.service.me(principalFor())).toEqual({
      actorId: CUSTOMER_ID,
      actorType: 'CUSTOMER',
      role: null,
      accountStatus: 'ACTIVE',
      sessionId: sessionId(1),
    });
  });

  it('S1-AUTH-06 - carries a staff role when the session has one', () => {
    const harness = build();

    expect(
      harness.service.me(principalFor({ actorId: STAFF_ID, actorType: 'STAFF', role: 'SUPPORT' })),
    ).toMatchObject({ actorType: 'STAFF', role: 'SUPPORT' });
  });
});

describe('auth audit retention', () => {
  it('keeps audit for seven years from the event', () => {
    expect(authAuditRetention(NOW)).toEqual(new Date('2033-12-14T12:00:00.000Z'));
  });
});
