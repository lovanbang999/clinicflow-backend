import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsBoolean, IsInt, IsOptional, Max, Min } from 'class-validator';
import type { FlowConfig } from 'src/core/visits/flow-config';

/** What each one means is written in flow-config.ts. */
export class UpdateFlowSettingsDto implements Partial<FlowConfig> {
  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  payBefore?: boolean;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  vitals?: boolean;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  approveResults?: boolean;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  pharmacy?: boolean;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  procedures?: boolean;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  outsideLab?: boolean;

  @ApiPropertyOptional()
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(100)
  followUpFeePercent?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(60)
  followUpGraceDays?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(100)
  secondDoctorFeePercent?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(100)
  cashierMaxDiscount?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  assistant?: boolean;
}
