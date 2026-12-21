import {
  Body,
  Controller,
  Get,
  HttpCode,
  Post,
  Req,
  Res,
  UnauthorizedException,
} from '@nestjs/common';
import {
  CurrentUser,
  Public,
  RefreshTokenError,
  TokenService,
} from '@nestjs/authentication';
import type { Request, Response } from 'express';
import {
  AuthCookies,
  readCookie,
  REFRESH_TOKEN_COOKIE,
} from './auth-cookies.js';
import {
  loginSchema,
  registerSchema,
  type LoginRequest,
  type RegisterRequest,
} from './auth.schemas.js';
import type { User } from './auth.types.js';
import { CredentialsService } from './credentials.service.js';

@Controller('auth')
export class AuthController {
  constructor(
    private readonly credentials: CredentialsService,
    private readonly tokens: TokenService,
    private readonly cookies: AuthCookies,
  ) {}

  @Public()
  @Post('register')
  register(
    @Body({ schema: registerSchema }) body: RegisterRequest,
  ): Promise<User> {
    return this.credentials.register(body);
  }

  @Public()
  @Post('login')
  @HttpCode(200)
  async login(
    @Body({ schema: loginSchema }) body: LoginRequest,
    @Res({ passthrough: true }) res: Response,
  ): Promise<User> {
    const user = await this.credentials.verify(body);
    if (!user) {
      throw new UnauthorizedException('Invalid email or password');
    }

    const issued = await this.tokens.issue(user.id, { method: 'password' });
    this.cookies.set(res, issued);
    return user;
  }

  @Public()
  @Post('refresh')
  @HttpCode(204)
  async refresh(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<void> {
    const refreshToken = readCookie(req, REFRESH_TOKEN_COOKIE);
    if (!refreshToken) {
      throw new UnauthorizedException('Refresh token is missing or invalid');
    }

    try {
      const issued = await this.tokens.refresh(refreshToken);
      this.cookies.set(res, issued);
    } catch (error) {
      if (error instanceof RefreshTokenError) {
        throw new UnauthorizedException(
          'Refresh token is invalid, expired, or revoked',
        );
      }
      throw error;
    }
  }

  @Post('logout')
  @HttpCode(204)
  async logout(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<void> {
    const refreshToken = readCookie(req, REFRESH_TOKEN_COOKIE);
    if (refreshToken) {
      await this.tokens.revoke(refreshToken);
    }
    this.cookies.clear(res);
  }

  @Get('me')
  me(@CurrentUser() user: User): User {
    return user;
  }
}
