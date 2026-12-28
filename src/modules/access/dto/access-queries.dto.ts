import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  IsBoolean,
  IsDateString,
  IsIn,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  MinLength,
} from 'class-validator';
import { TEXT_LIMIT } from 'src/common/constants/text-limit.const';
import { PaginationQueryDto } from 'src/common/dto/pagination.dto';
import { AUDIT_ACTIONS } from '../audit.service';

export class AuditLogQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional({ enum: AUDIT_ACTIONS })
  @IsOptional()
  @IsIn(AUDIT_ACTIONS)
  action?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  actorId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  patientProfileId?: string;

  @ApiPropertyOptional({ description: 'Name of the reader or the patient' })
  @IsOptional()
  @IsString()
  @MaxLength(TEXT_LIMIT.SHORT)
  search?: string;

  @ApiPropertyOptional({ description: 'First moment, ISO 8601' })
  @IsOptional()
  @IsDateString()
  from?: string;

  @ApiPropertyOptional({ description: 'Last moment, ISO 8601' })
  @IsOptional()
  @IsDateString()
  to?: string;
}

export class EmergencyAccessQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional()
  @IsOptional()
  @Transform(({ obj }: { obj: { reviewed?: string | boolean } }) =>
    obj.reviewed === undefined ? undefined : String(obj.reviewed) === 'true',
  )
  @IsBoolean()
  reviewed?: boolean;
}

export class FindPatientQueryDto {
  @ApiProperty({ description: 'The full patient code or phone number' })
  @IsString()
  @MinLength(6)
  @MaxLength(TEXT_LIMIT.SHORT)
  q: string;
}

export class DeniedPageDto {
  @ApiProperty({ example: '/admin/patients' })
  @IsString()
  @MaxLength(TEXT_LIMIT.SHORT)
  path: string;
}
