import {
  IsString,
  IsNotEmpty,
  IsEnum,
  IsOptional,
  IsInt,
  IsBoolean,
  Min,
  MaxLength,
} from 'class-validator';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { RoomType } from '@prisma/client';
import { TEXT_LIMIT } from 'src/common/constants/text-limit.const';

export class CreateRoomDto {
  @ApiProperty({ example: 'Phòng khám 101' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(TEXT_LIMIT.SHORT)
  name: string;

  @ApiPropertyOptional({ enum: RoomType, default: RoomType.CONSULTATION })
  @IsEnum(RoomType)
  @IsOptional()
  type?: RoomType;

  @ApiPropertyOptional({ example: '1' })
  @IsString()
  @IsOptional()
  @MaxLength(TEXT_LIMIT.SHORT)
  floor?: string;

  @ApiPropertyOptional({ example: 1 })
  @IsInt()
  @Min(1)
  @IsOptional()
  capacity?: number;

  @ApiPropertyOptional({ example: 'Phòng khám nội tổng quát' })
  @IsString()
  @IsOptional()
  @MaxLength(TEXT_LIMIT.NOTE)
  notes?: string;

  @ApiPropertyOptional({ default: true })
  @IsBoolean()
  @IsOptional()
  isActive?: boolean;
}
