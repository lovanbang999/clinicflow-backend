import {
  IsOptional,
  IsString,
  IsBoolean,
  IsInt,
  Min,
  MaxLength,
} from 'class-validator';
import { ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import { TEXT_LIMIT } from 'src/common/constants/text-limit.const';

export class FilterRoomDto {
  @ApiPropertyOptional()
  @IsString()
  @IsOptional()
  @MaxLength(TEXT_LIMIT.SHORT)
  search?: string;

  @ApiPropertyOptional()
  @IsBoolean()
  @IsOptional()
  @Transform(({ obj, key }) => {
    const val = (obj as Record<string, unknown>)[key];
    if (val === undefined) return undefined;
    return val === 'true' || val === true;
  })
  isActive?: boolean;

  @ApiPropertyOptional({ default: 1 })
  @IsInt()
  @Min(1)
  @IsOptional()
  @Type(() => Number)
  page?: number = 1;

  @ApiPropertyOptional({ default: 20 })
  @IsInt()
  @Min(1)
  @IsOptional()
  @Type(() => Number)
  limit?: number = 20;
}
