import { IsIn, IsISO8601, IsString, Matches, MaxLength, MinLength } from 'class-validator';
import { MONEY_EGP, TOPUPNET_STATUSES } from '@paylink/platform';

/** The verified envelope S1 hands over. Signature and timestamp are already checked. */
export class BillerCallbackDto {
  @IsString()
  @MinLength(3)
  @MaxLength(128)
  eventId!: string;

  @IsString()
  paymentRef!: string;

  @IsString()
  @MinLength(1)
  @MaxLength(80)
  nonce!: string;

  @IsISO8601()
  occurredAt!: string;

  @Matches(/^[0-9a-f]{64}$/)
  payloadHash!: string;

  @IsIn(TOPUPNET_STATUSES)
  status!: (typeof TOPUPNET_STATUSES)[number];

  @IsString()
  billerReference!: string;

  @Matches(MONEY_EGP)
  amountEgp!: string;
}
