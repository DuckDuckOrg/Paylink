/** Single-use step-up grant, bound to one actor, session and action. */
export class StepUpToken {
  token!: string;
  actorId!: string;
  sessionId!: string;
  action!: string;
  expiresAt!: Date;
}
