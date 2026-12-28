import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsString,
  IsNotEmpty,
  IsOptional,
  IsBoolean,
  MaxLength,
} from 'class-validator';
import { TEXT_LIMIT } from 'src/common/constants/text-limit.const';

export class CreateCategoryDto {
  @ApiProperty({ example: 'CAT_NOIKHOA' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(TEXT_LIMIT.SHORT)
  code: string;

  @ApiProperty({ example: 'Nội khoa' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(TEXT_LIMIT.SHORT)
  name: string;

  @ApiPropertyOptional({ example: 'Các dịch vụ khám nội khoa chung' })
  @IsString()
  @IsOptional()
  @MaxLength(TEXT_LIMIT.NOTE)
  description?: string;

  @ApiPropertyOptional({ example: true })
  @IsBoolean()
  @IsOptional()
  isActive?: boolean;
}
