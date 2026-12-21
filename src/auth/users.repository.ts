import { ConflictException, Injectable } from '@nestjs/common';
import { Prisma } from '../prisma/generated/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import type { User } from './auth.types.js';

export interface UserCredentials {
  user: User;
  passwordHash: string;
}

export function normalizeEmail(email: string): string {
  return email.trim().normalize('NFC').toLowerCase();
}

const userSelect = {
  id: true,
  email: true,
  display_name: true,
  created_at: true,
} satisfies Prisma.usersSelect;

type UserRow = Prisma.usersGetPayload<{ select: typeof userSelect }>;

function toUser(row: UserRow): User {
  return {
    id: row.id,
    email: row.email,
    displayName: row.display_name,
    createdAt: row.created_at,
  };
}

@Injectable()
export class UsersRepository {
  constructor(private readonly prisma: PrismaService) {}

  async findById(id: string): Promise<User | null> {
    const row = await this.prisma.users.findUnique({
      where: { id },
      select: userSelect,
    });
    return row ? toUser(row) : null;
  }

  async findCredentials(email: string): Promise<UserCredentials | null> {
    const row = await this.prisma.users.findFirst({
      where: { email: { equals: normalizeEmail(email), mode: 'insensitive' } },
      select: { ...userSelect, password_hash: true },
    });
    return row ? { user: toUser(row), passwordHash: row.password_hash } : null;
  }

  async create(input: {
    email: string;
    passwordHash: string;
    displayName: string;
  }): Promise<User> {
    try {
      const row = await this.prisma.users.create({
        data: {
          email: normalizeEmail(input.email),
          password_hash: input.passwordHash,
          display_name: input.displayName,
        },
        select: userSelect,
      });
      return toUser(row);
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      ) {
        throw new ConflictException('Email already registered');
      }
      throw error;
    }
  }

  async updatePasswordHash(id: string, passwordHash: string): Promise<void> {
    await this.prisma.users.update({
      where: { id },
      data: { password_hash: passwordHash },
    });
  }
}
