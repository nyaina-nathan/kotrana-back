import { Injectable } from '@nestjs/common';
import {
  AuthenticationRegistry,
  JwtBearerProvider,
  type JwtClaims,
} from '@nestjs/authentication';
import type { User } from './auth.types.js';
import { UsersRepository } from './users.repository.js';

/**
 * Authenticates `Authorization: Bearer <access token>` requests. Registered
 * before the cookie provider so bearer tokens win when both are present;
 * requests without an Authorization header fall through to the cookie
 * provider.
 */
@Injectable()
export class AccessTokenBearerProvider extends JwtBearerProvider<User> {
  constructor(
    private readonly users: UsersRepository,
    registry: AuthenticationRegistry,
  ) {
    super();
    registry.registerProvider(this, { order: 0 });
  }

  protected validate(claims: JwtClaims): Promise<User | null> {
    return claims.sub
      ? this.users.findById(claims.sub)
      : Promise.resolve(null);
  }
}
