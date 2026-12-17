import { SetMetadata } from '@nestjs/common';

export const STEP_UP_ACTION = 'step-up-action';

/** Marks one route as requiring a step-up token issued for exactly this action. */
export const RequireStepUp = (action: string) => SetMetadata(STEP_UP_ACTION, action);
