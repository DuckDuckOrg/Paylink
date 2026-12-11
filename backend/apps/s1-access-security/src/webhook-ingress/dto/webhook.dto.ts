import { IsIn, IsISO8601, IsString, Matches, MaxLength, MinLength } from 'class-validator';
import { MONEY_EGP, TOPUPNET_STATUSES } from '@paylink/platform';

export class TopUpNetCallbackDto {
  @IsString()
  @MinLength(3)
  @MaxLength(128)
  eventId!: string;

  @IsString()
  paymentRef!: string;

  @IsIn(TOPUPNET_STATUSES)
  status!: (typeof TOPUPNET_STATUSES)[number];

  @IsString()
  billerReference!: string;

  @Matches(MONEY_EGP)
  amountEgp!: string;

  @IsISO8601()
  occurredAt!: string;
}
