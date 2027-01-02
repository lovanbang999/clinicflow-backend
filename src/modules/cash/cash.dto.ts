import { ApiProperty } from '@nestjs/swagger';
import {
  ArrayMaxSize,
  ArrayNotEmpty,
  IsArray,
  IsEmail,
  IsOptional,
  IsUUID,
  Matches,
  Validate,
  ValidateIf,
  ValidatorConstraint,
  ValidatorConstraintInterface,
} from 'class-validator';
import { TEXT_LIMIT } from 'src/common/constants/text-limit.const';
import { Day, Id, Text, Whole } from 'src/common/dto/fields';

/** Banknotes in use. */
export const NOTES = [
  500_000, 200_000, 100_000, 50_000, 20_000, 10_000, 5_000, 2_000, 1_000,
];

@ValidatorConstraint({ name: 'notes' })
class Notes implements ValidatorConstraintInterface {
  validate(value: unknown): boolean {
    return (
      typeof value === 'object' &&
      value !== null &&
      Object.entries(value).every(
        ([note, count]) =>
          NOTES.includes(Number(note)) &&
          Number.isInteger(count) &&
          count >= 0 &&
          count < 100_000,
      )
    );
  }

  defaultMessage(): string {
    return `Expected a count for some of: ${NOTES.join(', ')}`;
  }
}

export class OpenShiftDto {
  @Whole()
  openingCash: number;

  @Text({ optional: true, description: 'Why it is not what was left' })
  note?: string;
}

export class CloseShiftDto {
  @ApiProperty({ example: { '500000': 3, '100000': 12 } })
  @Validate(Notes)
  denominations: Record<string, number>;

  @Whole({ description: 'On the bank account, as the bank shows it' })
  countedTransfer: number;

  @Whole({ description: 'On the slip of the card terminal' })
  countedCard: number;

  @Text({ optional: true })
  differenceReason?: string;

  @Whole({ description: 'Stays in the drawer for the next shift' })
  leftInDrawer: number;

  @Id({ description: 'Who takes the rest' })
  receiverId: string;
}

export class DayQueryDto {
  @Day({ optional: true })
  day?: string;
}

export class BuyerDto {
  @Text({ max: TEXT_LIMIT.SHORT, optional: true })
  buyerName?: string;

  @ApiProperty({ required: false, description: '10, 12 or 13 digits' })
  @ValidateIf((_, value) => value !== undefined && value !== '')
  @Matches(/^(\d{10}|\d{12}|\d{10}-?\d{3})$/)
  buyerTaxCode?: string;

  @Text({ optional: true })
  buyerAddress?: string;

  @ApiProperty({ required: false })
  @IsOptional()
  @ValidateIf((_, value) => value !== '')
  @IsEmail()
  buyerEmail?: string;
}

export class SingleInvoiceDto extends BuyerDto {
  @ApiProperty({ type: [String] })
  @IsArray()
  @ArrayNotEmpty()
  @ArrayMaxSize(20)
  @IsUUID('4', { each: true })
  receiptIds: string[];
}

export class DailyInvoiceDto {
  @Day()
  day: string;
}

export class ReplaceInvoiceDto extends BuyerDto {
  @Text({ min: 5 })
  reason: string;
}

export class AdjustInvoiceDto {
  @Id({ description: 'The receipt of the refund' })
  refundId: string;

  @Text({ min: 5 })
  reason: string;
}

// ── QR payments ──────────────────────────────────────────────────────────

export class QrPaymentDto {
  @ApiProperty()
  @IsArray()
  @ArrayNotEmpty()
  @ArrayMaxSize(200)
  @IsUUID('4', { each: true })
  chargeIds: string[];

  @Whole({ min: 1, description: 'The total the cashier saw' })
  amount: number;
}

export class SimulatePaymentDto {
  @Whole({ optional: true, min: 1, description: 'Another amount than asked' })
  amount?: number;
}

export class SettleDto {
  @Text({ description: 'What was done with the money' })
  note: string;
}

/** Sent by the payment provider, signed in the headers. */
export class PaymentNoticeDto {
  @Text({ max: TEXT_LIMIT.SHORT })
  code: string;

  @Whole({ min: 1 })
  amount: number;

  @Text({ max: TEXT_LIMIT.SHORT, description: 'Number of the transfer' })
  bankRef: string;
}
