export type OtpPurpose = 'LOGIN' | 'STEP_UP';
export type OtpChannel = 'SMS' | 'PUSH';

/** Single-use 2FA challenge. Mirrors `s1_access.auth_otp_challenge`. */
export class OtpChallenge {
  challengeId!: string;
  actorId!: string;
  purpose!: OtpPurpose;
  action!: string | null;
  sessionId!: string | null;
  channel!: OtpChannel;
  otpHash!: string;
  expiresAt!: Date;
  consumedAt!: Date | null;
  failedAttempts!: number;
  createdAt!: Date;
}
