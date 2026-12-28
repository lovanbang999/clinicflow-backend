import { ApiProperty } from '@nestjs/swagger';
import { IsBoolean, IsOptional, IsString, MaxLength } from 'class-validator';
import { TEXT_LIMIT } from 'src/common/constants/text-limit.const';

export class UploadLabResultDto {
  @ApiProperty({
    description: 'Text version of the result',
    example: 'Hồng cầu bình thường, bạch cầu hơi cao.',
    required: false,
  })
  @IsString()
  @IsOptional()
  @MaxLength(TEXT_LIMIT.REPORT)
  resultText?: string;

  @ApiProperty({
    description: 'URL to the uploaded result file (PDF/Image)',
    example: '/lab-files/0f1e2d3c4b5a69788796a5b4c3d2e1f0.pdf',
    required: false,
  })
  @IsString()
  @IsOptional()
  @MaxLength(TEXT_LIMIT.URL)
  resultFileUrl?: string;

  @ApiProperty({
    description: 'Flag to mark if the result is abnormal',
    example: true,
    required: false,
  })
  @IsBoolean()
  @IsOptional()
  isAbnormal?: boolean;

  @ApiProperty({
    description: 'Note explaining the abnormal result',
    example: 'Bạch cầu tăng nhẹ (12.000)',
    required: false,
  })
  @IsString()
  @IsOptional()
  @MaxLength(TEXT_LIMIT.LONG)
  abnormalNote?: string;
}
