import { ApiProperty } from '@nestjs/swagger';
import { IsNotEmpty, IsString, MaxLength } from 'class-validator';
import { TEXT_LIMIT } from 'src/common/constants/text-limit.const';
import { NormalizeEmail } from 'src/common/decorators/normalize-email.decorator';

export class StaffLoginDto {
  @NormalizeEmail()
  @ApiProperty({
    example: 'huong.nt',
    description: 'The username the clinic gave out, or the work email',
  })
  @IsString()
  @IsNotEmpty()
  @MaxLength(254)
  username: string;

  @ApiProperty()
  @IsString()
  @IsNotEmpty()
  @MaxLength(TEXT_LIMIT.PASSWORD)
  password: string;
}
