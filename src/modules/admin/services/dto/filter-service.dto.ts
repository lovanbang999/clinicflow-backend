import { ApiProperty } from '@nestjs/swagger';
import { IsOptional, IsString, IsBoolean, MaxLength } from 'class-validator';
import { Transform } from 'class-transformer';
import { TEXT_LIMIT } from 'src/common/constants/text-limit.const';

export class FilterServiceDto {
  @ApiProperty({
    required: false,
    type: Boolean,
    description: 'Filter by active status',
  })
  @IsOptional()
  @Transform(({ obj, key }) => {
    const value = (obj as Record<string, unknown>)[key];
    return value === 'true' || value === true;
  })
  @IsBoolean()
  isActive?: boolean;

  @ApiProperty({
    required: false,
    type: String,
    description: 'Search by name or description',
  })
  @IsOptional()
  @IsString()
  @MaxLength(TEXT_LIMIT.SHORT)
  search?: string;

  @ApiProperty({ required: false, type: String })
  @IsOptional()
  @IsString()
  @MaxLength(TEXT_LIMIT.SHORT)
  category?: string;

  @ApiProperty({ required: false, type: Number, default: 1 })
  @IsOptional()
  @Transform(({ value }) => parseInt(String(value), 10))
  page?: number = 1;

  @ApiProperty({ required: false, type: Number, default: 10 })
  @IsOptional()
  @Transform(({ value }) => parseInt(String(value), 10))
  limit?: number = 10;
}
