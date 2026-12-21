import { createHash, randomBytes } from 'node:crypto';
import { SignJWT, jwtVerify, type JWTPayload } from 'jose';
import type { AppEnv } from '../config/env.js';

export type JwtAudienceKind = 'member' | 'admin' | 'impersonation';

export const ACCESS_TOKEN_TTL_SECONDS = 15 * 60; // 15m
export const MEMBER_REFRESH_TTL_SECONDS = 7 * 24 * 60 * 60; // 7d
export const ADMIN_REFRESH_TTL_SECONDS = 8 * 60 * 60; // 8h
export const IMPERSONATION_TTL_SECONDS = 15 * 60; // 15m max, non-renewable

export interface MemberAccessClaims extends JWTPayload {
  sub: string;
  mc: string;
  sid: string;
  typ: 'member';
}

export interface AdminAccessClaims extends JWTPayload {
  sub: string;
  role: string;
  sid: string;
  typ: 'admin';
}

export interface ImpersonationAccessClaims extends JWTPayload {
  sub: string; // target member user_id
  mc: string;
  impId: string; // admin_impersonation_sessions.id
  adminId: string;
  typ: 'impersonation';
}

const ISSUER = 'vantora-api';
const AUDIENCES: Record<JwtAudienceKind, string> = {
  member: 'vantora:member',
  admin: 'vantora:admin',
  impersonation: 'vantora:impersonation',
};

function encodeSecret(secret: string): Uint8Array {
  return new TextEncoder().encode(secret);
}

export function sha256Hex(value: string): string {
  return createHash('sha256').update(value, 'utf8').digest('hex');
}

export function generateOpaqueToken(byteLength = 32): string {
  return randomBytes(byteLength).toString('base64url');
}

export async function signMemberAccessToken(
  cfg: AppEnv,
  payload: { userId: string; memberCode: string; sessionId: string },
): Promise<string> {
  return new SignJWT({
    mc: payload.memberCode,
    sid: payload.sessionId,
    typ: 'member',
  })
    .setProtectedHeader({ alg: 'HS256', kid: cfg.JWT_KID })
    .setIssuer(ISSUER)
    .setAudience(AUDIENCES.member)
    .setSubject(payload.userId)
    .setIssuedAt()
    .setExpirationTime(`${ACCESS_TOKEN_TTL_SECONDS}s`)
    .sign(encodeSecret(cfg.MEMBER_JWT_SECRET));
}

export async function verifyMemberAccessToken(
  cfg: AppEnv,
  token: string,
): Promise<MemberAccessClaims> {
  const { payload } = await jwtVerify(token, encodeSecret(cfg.MEMBER_JWT_SECRET), {
    issuer: ISSUER,
    audience: AUDIENCES.member,
    algorithms: ['HS256'],
  });
  if (
    typeof payload.sub !== 'string' ||
    typeof payload.mc !== 'string' ||
    typeof payload.sid !== 'string' ||
    payload.typ !== 'member'
  ) {
    throw new Error('Invalid member token claims');
  }
  return payload as MemberAccessClaims;
}

export async function signAdminAccessToken(
  cfg: AppEnv,
  payload: { adminId: string; roleCode: string; sessionId: string },
): Promise<string> {
  return new SignJWT({
    role: payload.roleCode,
    sid: payload.sessionId,
    typ: 'admin',
  })
    .setProtectedHeader({ alg: 'HS256', kid: cfg.JWT_KID })
    .setIssuer(ISSUER)
    .setAudience(AUDIENCES.admin)
    .setSubject(payload.adminId)
    .setIssuedAt()
    .setExpirationTime(`${ACCESS_TOKEN_TTL_SECONDS}s`)
    .sign(encodeSecret(cfg.ADMIN_JWT_SECRET));
}

export async function verifyAdminAccessToken(
  cfg: AppEnv,
  token: string,
): Promise<AdminAccessClaims> {
  const { payload } = await jwtVerify(token, encodeSecret(cfg.ADMIN_JWT_SECRET), {
    issuer: ISSUER,
    audience: AUDIENCES.admin,
    algorithms: ['HS256'],
  });
  if (
    typeof payload.sub !== 'string' ||
    typeof payload.role !== 'string' ||
    typeof payload.sid !== 'string' ||
    payload.typ !== 'admin'
  ) {
    throw new Error('Invalid admin token claims');
  }
  return payload as AdminAccessClaims;
}

export async function signImpersonationAccessToken(
  cfg: AppEnv,
  payload: {
    targetUserId: string;
    memberCode: string;
    impersonationId: string;
    adminId: string;
    ttlSeconds?: number;
  },
): Promise<string> {
  const ttl = Math.min(payload.ttlSeconds ?? IMPERSONATION_TTL_SECONDS, IMPERSONATION_TTL_SECONDS);
  return new SignJWT({
    mc: payload.memberCode,
    impId: payload.impersonationId,
    adminId: payload.adminId,
    typ: 'impersonation',
  })
    .setProtectedHeader({ alg: 'HS256', kid: cfg.JWT_KID })
    .setIssuer(ISSUER)
    .setAudience(AUDIENCES.impersonation)
    .setSubject(payload.targetUserId)
    .setIssuedAt()
    .setExpirationTime(`${Math.max(1, ttl)}s`)
    .sign(encodeSecret(cfg.IMPERSONATION_JWT_SECRET));
}

export async function verifyImpersonationAccessToken(
  cfg: AppEnv,
  token: string,
): Promise<ImpersonationAccessClaims> {
  const { payload } = await jwtVerify(token, encodeSecret(cfg.IMPERSONATION_JWT_SECRET), {
    issuer: ISSUER,
    audience: AUDIENCES.impersonation,
    algorithms: ['HS256'],
  });
  if (
    typeof payload.sub !== 'string' ||
    typeof payload.mc !== 'string' ||
    typeof payload.impId !== 'string' ||
    typeof payload.adminId !== 'string' ||
    payload.typ !== 'impersonation'
  ) {
    throw new Error('Invalid impersonation token claims');
  }
  return payload as ImpersonationAccessClaims;
}
