import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { TokenPair } from '@nestjs/authentication';
import type { CookieOptions, Request, Response } from 'express';

export const ACCESS_TOKEN_COOKIE = 'access_token';
export const REFRESH_TOKEN_COOKIE = 'refresh_token';

export function readCookie(req: Request, name: string): string | undefined {
  const value = req.cookies?.[name] as unknown;
  return typeof value === 'string' && value.length > 0 ? value : undefined;
}

export function durationToMs(value: string): number {
  const trimmed = value.trim();
  if (/^\d+$/.test(trimmed)) {
    return Number(trimmed);
  }

  const match = /^(\d+(?:\.\d+)?)\s*(ms|s|m|h|d|w)$/i.exec(trimmed);
  if (!match) {
    throw new Error(`Invalid duration: ${value}`);
  }

  const units: Record<string, number> = {
    ms: 1,
    s: 1_000,
    m: 60_000,
    h: 3_600_000,
    d: 86_400_000,
    w: 604_800_000,
  };
  return Number(match[1]) * units[match[2].toLowerCase()];
}

@Injectable()
export class AuthCookies {
  private readonly options: CookieOptions;
  private readonly refreshMaxAge: number;

  constructor(config: ConfigService) {
    const configured = config.get<boolean | string>('COOKIE_SECURE');
    const secure =
      configured === undefined
        ? config.get<string>('NODE_ENV') === 'production'
        : configured === true || configured === 'true';
    this.options = {
      httpOnly: true,
      secure,
      sameSite: 'lax',
      path: '/',
    };
    this.refreshMaxAge = durationToMs(
      config.getOrThrow<string>('REFRESH_TOKEN_TTL'),
    );
  }

  set(res: Response, tokens: TokenPair): void {
    res.cookie(ACCESS_TOKEN_COOKIE, tokens.accessToken, {
      ...this.options,
      maxAge: tokens.expiresIn * 1_000,
    });
    res.cookie(REFRESH_TOKEN_COOKIE, tokens.refreshToken, {
      ...this.options,
      maxAge: this.refreshMaxAge,
    });
  }

  clear(res: Response): void {
    res.clearCookie(ACCESS_TOKEN_COOKIE, this.options);
    res.clearCookie(REFRESH_TOKEN_COOKIE, this.options);
  }
}
