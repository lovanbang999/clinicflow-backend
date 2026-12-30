import { TEXT_LIMIT } from 'src/common/constants/text-limit.const';
import { Day, Id, Text, Whole, Yes } from 'src/common/dto/fields';

const { SHORT } = TEXT_LIMIT;

export class ReceiveBatchDto {
  @Id()
  medicineId: string;

  @Text({ max: 50 })
  lot: string;

  @Day()
  expiry: string;

  @Whole({ min: 1, max: 1_000_000 })
  quantity: number;

  @Text({ max: SHORT })
  supplierBill: string;
}

export class CountBatchDto {
  @Whole({ max: 1_000_000 })
  counted: number;

  @Text({ optional: true })
  reason?: string;
}

export class HoldBatchDto {
  @Text({ min: 5 })
  reason: string;

  @Text({ max: SHORT, description: 'Number of the recall letter' })
  document: string;
}

export class RecallCallDto {
  @Id()
  patientProfileId: string;

  @Yes()
  reached: boolean;

  @Text({ optional: true })
  note?: string;
}
