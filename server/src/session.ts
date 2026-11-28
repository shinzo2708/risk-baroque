import crypto from 'node:crypto';
import { parse as parseCookie, serialize } from 'cookie';
import type { Request, Response } from 'express';
import { config } from './config.js';

export const SESSION_COOKIE = 'rb_session';
const MAX_AGE_S = 60 * 60 * 24 * 30; // 30 días

interface SessionPayload {
  uid: string; // Discord ID
  exp: number; // epoch ms
}

function sign(data: string): string {
  return crypto.createHmac('sha256', config.sessionSecret).update(data).digest('base64url');
}

/** Crea el valor de cookie: base64url(json).firma */
export function createSessionValue(uid: string): string {
  const payload: SessionPayload = { uid, exp: Date.now() + MAX_AGE_S * 1000 };
  const data = Buffer.from(JSON.stringify(payload)).toString('base64url');
  return `${data}.${sign(data)}`;
}

/** Verifica firma y caducidad. Devuelve el Discord ID o null. */
export function verifySessionValue(value: string | undefined): string | null {
  if (!value) return null;
  const dot = value.lastIndexOf('.');
  if (dot <= 0) return null;
  const data = value.slice(0, dot);
  const sig = Buffer.from(value.slice(dot + 1));
  const expected = Buffer.from(sign(data));
  if (sig.length !== expected.length || !crypto.timingSafeEqual(sig, expected)) return null;
  try {
    const payload = JSON.parse(Buffer.from(data, 'base64url').toString('utf8')) as SessionPayload;
    if (typeof payload.uid !== 'string' || typeof payload.exp !== 'number') return null;
    if (payload.exp < Date.now()) return null;
    return payload.uid;
  } catch {
    return null;
  }
}

export function readCookies(header: string | undefined): Record<string, string | undefined> {
  return header ? parseCookie(header) : {};
}

export function sessionUserId(req: Request): string | null {
  return verifySessionValue(readCookies(req.headers.cookie)[SESSION_COOKIE]);
}

function setCookie(res: Response, name: string, value: string, maxAge: number) {
  res.append(
    'Set-Cookie',
    serialize(name, value, {
      httpOnly: true,
      sameSite: 'lax',
      secure: config.secureCookies,
      path: '/',
      maxAge,
    }),
  );
}

export function setSessionCookie(res: Response, uid: string) {
  setCookie(res, SESSION_COOKIE, createSessionValue(uid), MAX_AGE_S);
}

export function clearSessionCookie(res: Response) {
  setCookie(res, SESSION_COOKIE, '', 0);
}

// Cookie temporal para el parámetro "state" de OAuth (anti-CSRF).
export const STATE_COOKIE = 'rb_oauth_state';
export function setStateCookie(res: Response, state: string) {
  setCookie(res, STATE_COOKIE, `${state}.${sign(state)}`, 600);
}
export function verifyStateCookie(req: Request, state: string | undefined): boolean {
  const raw = readCookies(req.headers.cookie)[STATE_COOKIE];
  if (!raw || !state) return false;
  return raw === `${state}.${sign(state)}`;
}
export function clearStateCookie(res: Response) {
  setCookie(res, STATE_COOKIE, '', 0);
}
