import {
  Body,
  Controller,
  HttpCode,
  HttpStatus,
  Ip,
  Post,
  Res,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import type { Response } from 'express';
import { CurrentUser } from 'src/common/decorators/current-user.decorator';
import { Public } from 'src/common/decorators/public.decorator';
import { RequirePermission } from 'src/common/permissions/require-permission.decorator';
import { withRefreshCookie } from 'src/config/refresh-cookie.config';
import { NewAccountDto, PhoneCodeDto, PhoneDto } from './dto/phone-login.dto';
import { PhoneLoginService } from './phone-login.service';
import { PhoneCodeService } from './services/phone-code.service';

/** The limits per number are in PhoneCodeService. These are per address. */
const FEW = Throttle({
  short: { ttl: 60_000, limit: 10 },
  medium: { ttl: 3_600_000, limit: 60 },
});

@ApiTags('auth')
@Controller('auth/phone')
export class PhoneLoginController {
  constructor(
    private readonly service: PhoneLoginService,
    private readonly codes: PhoneCodeService,
  ) {}

  @Public()
  @FEW
  @Post('code')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Send a code. The answer is the same for everybody',
  })
  send(@Body() { phone }: PhoneDto, @Ip() ip: string) {
    return this.codes.send(phone, ip);
  }

  @Public()
  @FEW
  @Post('login')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Signed in, or a ticket to make an account with' })
  async login(
    @Body() { phone, code }: PhoneCodeDto,
    @Res({ passthrough: true }) res: Response,
  ) {
    const answer = await this.service.login(phone, code);
    return 'ticket' in answer ? answer : withRefreshCookie(res, answer);
  }

  @Public()
  @FEW
  @Post('register')
  @ApiOperation({ summary: 'A new account with a profile of its own' })
  async register(
    @Body() dto: NewAccountDto,
    @Res({ passthrough: true }) res: Response,
  ) {
    return withRefreshCookie(res, await this.service.register(dto));
  }

  @FEW
  @Post('confirm')
  @HttpCode(HttpStatus.OK)
  @RequirePermission('care.self')
  @ApiBearerAuth('access-token')
  @ApiOperation({ summary: 'Sign in with this number from now on' })
  confirm(
    @Body() { phone, code }: PhoneCodeDto,
    @CurrentUser() user: Express.User,
  ) {
    return this.service.confirm(user, phone, code);
  }
}
