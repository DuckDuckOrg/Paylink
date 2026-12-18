import { PaginationQueryDto } from '@paylink/platform';
import { Type } from 'class-transformer';
import {
  IsIn,
  IsISO8601,
  IsOptional,
  IsString,
  IsUUID,
  Length,
  Matches,
  ValidateNested,
} from 'class-validator';
import {
  ACCOUNT_STATUSES,
  BLOCK_SUBJECT_TYPES,
  LEDGER_TRANSACTION_TYPES,
  MONEY_EGP,
  VERIFICATION_TIERS,
} from '@paylink/platform';

export class RegisterCustomerRequestDto {
  @Matches(/^01[0-9]{9}$/)
  phone!: string;

  /** Owned by S1's identity store; S2 forwards it and never persists it. */
  @IsString()
  @Length(8, 256)
  password!: string;

  @IsString()
  @Length(3, 120)
  fullName!: string;

  @Matches(/^[0-9]{14}$/)
  nationalId!: string;
}

export class UpgradeTierRequestDto {
  @Matches(/^[0-9]{14}$/)
  nationalId!: string;

  @IsString()
  @Length(3, 128)
  evidence!: string;
}

export class CardDetailsDto {
  @IsString()
  token!: string;

  @Matches(/^[0-9]{4}$/)
  last4!: string;
}

export class TopUpRequestDto {
  @IsIn(['CARD', 'AGENT_CASH'])
  source!: 'CARD' | 'AGENT_CASH';

  @Matches(MONEY_EGP)
  amountEgp!: string;

  @IsOptional()
  @ValidateNested()
  @Type(() => CardDetailsDto)
  card?: CardDetailsDto;

  @IsOptional()
  @IsUUID()
  customerId?: string;
}

export class BlockAccountRequestDto {
  @IsIn(BLOCK_SUBJECT_TYPES)
  subjectType!: (typeof BLOCK_SUBJECT_TYPES)[number];

  @IsString()
  @Length(2, 40)
  reasonCode!: string;

  @IsString()
  @Length(3, 255)
  reasonText!: string;

  @IsOptional()
  @IsISO8601()
  blockedUntil?: string | null;
}

export class UnblockAccountRequestDto {
  @IsString()
  @Length(3, 255)
  reasonText!: string;
}

export class WalletHistoryQueryDto extends PaginationQueryDto {
  @IsOptional()
  @IsISO8601()
  from?: string;

  @IsOptional()
  @IsISO8601()
  to?: string;

  @IsOptional()
  @IsIn(LEDGER_TRANSACTION_TYPES)
  type?: (typeof LEDGER_TRANSACTION_TYPES)[number];
}

/** Support/admin/agent lookup for the UI picker; never returns national id or raw phone. */
export class SearchCustomersQueryDto extends PaginationQueryDto {
  @IsOptional()
  @IsString()
  @Length(1, 120)
  q?: string;

  @IsOptional()
  @IsIn(VERIFICATION_TIERS)
  verificationTier?: (typeof VERIFICATION_TIERS)[number];

  @IsOptional()
  @IsIn(ACCOUNT_STATUSES)
  accountStatus?: (typeof ACCOUNT_STATUSES)[number];
}

/** Wallet lookup for support/admin and for an agent topping up a customer wallet. */
export class ListWalletsQueryDto extends PaginationQueryDto {
  @IsOptional()
  @IsUUID()
  customerId?: string;

  @IsOptional()
  @IsUUID()
  agentId?: string;

  @IsOptional()
  @IsIn(['CUSTOMER_WALLET', 'AGENT_FLOAT'])
  walletType?: 'CUSTOMER_WALLET' | 'AGENT_FLOAT';

  @IsOptional()
  @IsIn(['ACTIVE', 'FROZEN'])
  status?: 'ACTIVE' | 'FROZEN';
}
