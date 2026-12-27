import { Inject, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { randomUUID } from 'crypto';
import type { StringValue } from 'ms';
import {
  ITokenRepository,
  I_TOKEN_REPOSITORY,
} from 'src/core/database/interfaces/token.repository.interface';

export interface TokenPair {
  accessToken: string;
  refreshToken: string;
}

interface JwtPayload {
  sub: string;
  email: string;
}

type DecodedJwtWithExp = {
  exp?: number;
};

@Injectable()
export class TokenService {
  constructor(
    @Inject(I_TOKEN_REPOSITORY)
    private readonly tokenRepository: ITokenRepository,
    private readonly jwtService: JwtService,
    private readonly configService: ConfigService,
  ) {}

  private getTokenExpiresAt(token: string): Date {
    const decoded = this.jwtService.decode<DecodedJwtWithExp | null>(token);

    if (!decoded?.exp) {
      throw new Error('JWT payload does not contain an expiration claim');
    }

    return new Date(decoded.exp * 1000);
  }

  /**
   * Generate access and refresh tokens
   */
  async generateTokenPair(userId: string, email: string): Promise<TokenPair> {
    const payload: JwtPayload = { sub: userId, email };

    // Generate access token
    const accessToken = this.jwtService.sign(payload, {
      secret: this.configService.getOrThrow<string>('JWT_SECRET'),
      expiresIn: this.configService.get<string>(
        'JWT_EXPIRES_IN',
        '7d',
      ) as StringValue,
    });

    // Generate refresh token with a unique JTI to prevent duplicate tokens on parallel logins
    const refreshPayload = { ...payload, jti: randomUUID() };
    const refreshToken = this.jwtService.sign(refreshPayload, {
      secret: this.configService.getOrThrow<string>('JWT_REFRESH_SECRET'),
      expiresIn: this.configService.get<string>(
        'JWT_REFRESH_EXPIRES_IN',
        '30d',
      ) as StringValue,
    });

    const expiresAt = this.getTokenExpiresAt(refreshToken);

    // Store refresh token in database
    await this.tokenRepository.create({
      userId,
      token: refreshToken,
      expiresAt,
    });

    return { accessToken, refreshToken };
  }
}
