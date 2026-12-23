import { Inject, Injectable, type ExecutionContext } from '@nestjs/common';
import {
  AUTHENTICATION_MODULE_OPTIONS,
  AuthenticationError,
  AuthenticationProvider,
  AuthenticationRegistry,
  JwtVerifier,
  type AuthenticationModuleOptions,
  type AuthenticationResult,
  type JwtClaims,
  type JwtVerifierOptions,
} from '@nestjs/authentication';
import type { Request } from 'express';
import { ACCESS_TOKEN_COOKIE, readCookie } from './auth-cookies.js';
import type { User } from './auth.types.js';
import { UsersRepository } from './users.repository.js';

@Injectable()
export class AccessTokenCookieProvider extends AuthenticationProvider<
  User,
  JwtClaims
> {
  private readonly verifier: JwtVerifier;

  constructor(
    @Inject(AUTHENTICATION_MODULE_OPTIONS)
    options: AuthenticationModuleOptions,
    private readonly users: UsersRepository,
    registry: AuthenticationRegistry,
  ) {
    super();

    const accessToken = options.accessToken;
    if (!accessToken) {
      throw new Error('accessToken must be configured for authentication');
    }

    const verifierOptions: JwtVerifierOptions = {
      key: accessToken.key,
      ...(accessToken.alg ? { algorithms: [accessToken.alg] } : {}),
      ...(accessToken.issuer ? { issuer: accessToken.issuer } : {}),
      ...(accessToken.audience ? { audience: accessToken.audience } : {}),
      ...(accessToken.type ? { type: accessToken.type } : {}),
    };
    this.verifier = new JwtVerifier(verifierOptions);
    // Runs after the bearer provider: only requests without an Authorization
    // header reach this provider.
    registry.registerProvider(this, { order: 1 });
  }

  async authenticate(
    context: ExecutionContext,
  ): Promise<AuthenticationResult<User, JwtClaims> | null> {
    if (context.getType() !== 'http') {
      return null;
    }

    const req = context.switchToHttp().getRequest<Request>();
    const token = readCookie(req, ACCESS_TOKEN_COOKIE);
    if (!token) {
      return null;
    }

    let claims: JwtClaims;
    try {
      claims = await this.verifier.verify(token);
    } catch {
      throw new AuthenticationError('Invalid or expired access token');
    }

    const user = claims.sub ? await this.users.findById(claims.sub) : null;
    if (!user) {
      throw new AuthenticationError('Invalid or expired access token');
    }

    return { user, session: claims };
  }
}
