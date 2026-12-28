import { ApiProperty } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsString, IsUUID, MaxLength, MinLength } from 'class-validator';
import { TEXT_LIMIT } from 'src/common/constants/text-limit.const';

const trim = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;

export class OpenEmergencyAccessDto {
  @ApiProperty()
  @IsUUID()
  patientProfileId: string;

  @ApiProperty({ description: 'Why the record is needed right now' })
  @Transform(trim)
  @IsString()
  @MinLength(5)
  @MaxLength(TEXT_LIMIT.NOTE)
  reason: string;
}
