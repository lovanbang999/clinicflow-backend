import { Module, forwardRef } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { JwtModule } from '@nestjs/jwt';
import { PassportModule } from '@nestjs/passport';
import type { StringValue } from 'ms';
import { DatabaseModule } from 'src/core/database/database.module';
import { NotificationsModule } from 'src/modules/notifications/notifications.module';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';
import { PhoneCodeService } from './services/phone-code.service';
import { PhoneLoginController } from './phone-login.controller';
import { PhoneLoginService } from './phone-login.service';
import { OtpService } from './services/otp.service';
import {
  DEFAULT_ACCESS_TOKEN_LIFETIME,
  TokenService,
} from './services/token.service';
import { JwtStrategy } from './strategies/jwt.strategy';

@Module({
  imports: [
    DatabaseModule,
    PassportModule,
    forwardRef(() => NotificationsModule),
    JwtModule.registerAsync({
      imports: [ConfigModule],
      inject: [ConfigService],
      useFactory: (configService: ConfigService) => ({
        secret: configService.getOrThrow<string>('JWT_SECRET'),
        signOptions: {
          expiresIn: configService.get<string>(
            'JWT_EXPIRES_IN',
            DEFAULT_ACCESS_TOKEN_LIFETIME,
          ) as StringValue,
        },
      }),
    }),
  ],
  providers: [
    AuthService,
    TokenService,
    OtpService,
    PhoneCodeService,
    PhoneLoginService,
    JwtStrategy,
  ],
  controllers: [AuthController, PhoneLoginController],
  exports: [AuthService, TokenService, OtpService],
})
export class AuthModule {}
