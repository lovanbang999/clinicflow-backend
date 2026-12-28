import { OmitType, PartialType } from '@nestjs/swagger';
import { CreateStaffDto } from './create-staff.dto';

/** Suspending has its own endpoint, which also keeps the reason. */
export class UpdateStaffDto extends PartialType(
  OmitType(CreateStaffDto, ['isActive'] as const),
) {}
