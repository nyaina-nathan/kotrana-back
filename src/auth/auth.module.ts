import { Module } from '@nestjs/common';
import { AccessTokenCookieProvider } from './access-token-cookie.provider.js';
import { AuthController } from './auth.controller.js';
import { AuthCookies } from './auth-cookies.js';
import { CredentialsService } from './credentials.service.js';
import { PrismaRefreshTokenStore } from './prisma-refresh-token.store.js';
import { UsersRepository } from './users.repository.js';

@Module({
  controllers: [AuthController],
  providers: [
    AuthCookies,
    CredentialsService,
    UsersRepository,
    AccessTokenCookieProvider,
    PrismaRefreshTokenStore,
  ],
})
export class AuthModule {}
