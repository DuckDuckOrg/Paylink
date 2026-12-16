export interface StepUpVerificationInput {
  token: string;
  action: string;
  actorId: string;
  sessionId: string;
}

/**
 * S3 asks S1, the step-up owner, whether a token is valid for this exact
 * actor, session and action. Verification consumes the token, so callers must
 * never retry it.
 */
export abstract class StepUpVerificationPort {
  abstract verify(input: StepUpVerificationInput): Promise<void>;
}
