import type { FastifyReply } from 'fastify';
import type { AppEnv } from '../config/env.js';
import {
  ACCESS_TOKEN_TTL_SECONDS,
  ADMIN_REFRESH_TTL_SECONDS,
  IMPERSONATION_TTL_SECONDS,
  MEMBER_REFRESH_TTL_SECONDS,
} from './jwt.js';

export interface CookieNames {
  memberAccess: string;
  memberRefresh: string;
  memberImpersonation: string;
  device: string;
  adminAccess: string;
  adminRefresh: string;
}

export function getCookieNames(cookieSecure: boolean): CookieNames {
  const prefix = cookieSecure ? '__Host-' : '';
  return {
    memberAccess: `${prefix}vnt_m_at`,
    memberRefresh: `${prefix}vnt_m_rt`,
    memberImpersonation: `${prefix}vnt_m_imp`,
    device: `${prefix}vnt_d`,
    adminAccess: `${prefix}vnt_a_at`,
    adminRefresh: `${prefix}vnt_a_rt`,
  };
}

export function setMemberAuthCookies(
  reply: FastifyReply,
  cfg: AppEnv,
  tokens: { accessToken: string; refreshToken: string; deviceToken?: string },
): void {
  const names = getCookieNames(cfg.COOKIE_SECURE);
  reply.setCookie(names.memberAccess, tokens.accessToken, {
    httpOnly: true,
    secure: cfg.COOKIE_SECURE,
    sameSite: 'lax',
    path: '/',
    maxAge: ACCESS_TOKEN_TTL_SECONDS,
  });
  reply.setCookie(names.memberRefresh, tokens.refreshToken, {
    httpOnly: true,
    secure: cfg.COOKIE_SECURE,
    sameSite: 'lax',
    path: '/',
    maxAge: MEMBER_REFRESH_TTL_SECONDS,
  });
  if (tokens.deviceToken) {
    reply.setCookie(names.device, tokens.deviceToken, {
      httpOnly: true,
      secure: cfg.COOKIE_SECURE,
      sameSite: 'lax',
      path: '/',
      maxAge: 365 * 24 * 60 * 60,
    });
  }
}

export function setImpersonationCookie(
  reply: FastifyReply,
  cfg: AppEnv,
  token: string,
  ttlSeconds = IMPERSONATION_TTL_SECONDS,
): void {
  const names = getCookieNames(cfg.COOKIE_SECURE);
  reply.clearCookie(names.memberAccess, { path: '/', secure: cfg.COOKIE_SECURE, httpOnly: true, sameSite: 'lax' });
  reply.clearCookie(names.memberRefresh, { path: '/', secure: cfg.COOKIE_SECURE, httpOnly: true, sameSite: 'lax' });
  reply.setCookie(names.memberImpersonation, token, {
    httpOnly: true,
    secure: cfg.COOKIE_SECURE,
    sameSite: 'lax',
    path: '/',
    maxAge: Math.min(ttlSeconds, IMPERSONATION_TTL_SECONDS),
  });
}

export function clearMemberAuthCookies(reply: FastifyReply, cfg: AppEnv): void {
  const names = getCookieNames(cfg.COOKIE_SECURE);
  const opts = { path: '/', secure: cfg.COOKIE_SECURE, httpOnly: true, sameSite: 'lax' as const };
  reply.clearCookie(names.memberAccess, opts);
  reply.clearCookie(names.memberRefresh, opts);
  reply.clearCookie(names.memberImpersonation, opts);
}

export function clearImpersonationCookie(reply: FastifyReply, cfg: AppEnv): void {
  const names = getCookieNames(cfg.COOKIE_SECURE);
  reply.clearCookie(names.memberImpersonation, {
    path: '/',
    secure: cfg.COOKIE_SECURE,
    httpOnly: true,
    sameSite: 'lax',
  });
}

export function setAdminAuthCookies(
  reply: FastifyReply,
  cfg: AppEnv,
  tokens: { accessToken: string; refreshToken: string },
): void {
  const names = getCookieNames(cfg.COOKIE_SECURE);
  reply.setCookie(names.adminAccess, tokens.accessToken, {
    httpOnly: true,
    secure: cfg.COOKIE_SECURE,
    sameSite: 'strict',
    path: '/',
    maxAge: ACCESS_TOKEN_TTL_SECONDS,
  });
  reply.setCookie(names.adminRefresh, tokens.refreshToken, {
    httpOnly: true,
    secure: cfg.COOKIE_SECURE,
    sameSite: 'strict',
    path: '/',
    maxAge: ADMIN_REFRESH_TTL_SECONDS,
  });
}

export function clearAdminAuthCookies(reply: FastifyReply, cfg: AppEnv): void {
  const names = getCookieNames(cfg.COOKIE_SECURE);
  const opts = { path: '/', secure: cfg.COOKIE_SECURE, httpOnly: true, sameSite: 'strict' as const };
  reply.clearCookie(names.adminAccess, opts);
  reply.clearCookie(names.adminRefresh, opts);
}
