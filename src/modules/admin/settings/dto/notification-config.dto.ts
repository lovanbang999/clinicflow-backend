import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsOptional, IsBoolean, IsString, MaxLength } from 'class-validator';
import { TEXT_LIMIT } from 'src/common/constants/text-limit.const';

export class UpdateNotificationConfigDto {
  @ApiPropertyOptional({ example: true })
  @IsOptional()
  @IsBoolean()
  enableEmailReminders?: boolean;

  @ApiPropertyOptional({ example: false })
  @IsOptional()
  @IsBoolean()
  enableSmsReminders?: boolean;

  @ApiPropertyOptional({
    example: '24h,1h',
    description: 'Comma-separated hours before appointment to remind',
  })
  @IsOptional()
  @IsString()
  @MaxLength(TEXT_LIMIT.SHORT)
  reminderSchedule?: string;

  @ApiPropertyOptional({ example: 'smtp.gmail.com' })
  @IsOptional()
  @IsString()
  @MaxLength(TEXT_LIMIT.SHORT)
  smtpHost?: string;

  @ApiPropertyOptional({ example: '587' })
  @IsOptional()
  @IsString()
  @MaxLength(TEXT_LIMIT.SHORT)
  smtpPort?: string;
}
