import { Content } from '@google/genai';
import { Type } from 'class-transformer';
import {
  IsArray,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import { TEXT_LIMIT } from 'src/common/constants/text-limit.const';

export class ChatStreamDto {
  @IsOptional()
  @IsArray()
  history?: Content[] = [];

  @IsString()
  @IsNotEmpty()
  @MaxLength(4000)
  message: string;

  @IsOptional()
  @IsString()
  @MaxLength(TEXT_LIMIT.SHORT)
  sessionId?: string;
}

export class ReportSessionDto {
  @IsOptional()
  @IsString()
  @MaxLength(2000)
  note?: string;
}

export class ListSessionsQueryDto {
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page?: number = 1;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit?: number = 20;
}
