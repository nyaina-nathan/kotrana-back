import { BadRequestException, Injectable } from '@nestjs/common';
import { PasswordHasher } from '@nestjs/authentication';
import type { LoginRequest, RegisterRequest } from './auth.schemas.js';
import type { User } from './auth.types.js';
import { normalizeEmail, UsersRepository } from './users.repository.js';

@Injectable()
export class CredentialsService {
  constructor(
    private readonly users: UsersRepository,
    private readonly hasher: PasswordHasher,
  ) {}

  async register(input: RegisterRequest): Promise<User> {
    let passwordHash: string;
    try {
      passwordHash = await this.hasher.hash(input.password);
    } catch (error) {
      if (error instanceof RangeError) {
        throw new BadRequestException('Password is too long');
      }
      throw error;
    }

    return this.users.create({
      email: input.email,
      passwordHash,
      displayName: input.displayName,
    });
  }

  async verify(input: LoginRequest): Promise<User | null> {
    const found = await this.users.findCredentials(normalizeEmail(input.email));
    const valid = await this.hasher.verify(input.password, found?.passwordHash);
    if (!valid || !found) {
      return null;
    }

    if (this.hasher.needsRehash(found.passwordHash)) {
      await this.users.updatePasswordHash(
        found.user.id,
        await this.hasher.hash(input.password),
      );
    }
    return found.user;
  }
}
