import crypto from 'node:crypto';
import { Router } from 'express';
import type { MeResponse } from '@risk/shared';
import { config } from './config.js';
import { getUser, upsertUser } from './db.js';
import {
  clearSessionCookie,
  clearStateCookie,
  sessionUserId,
  setSessionCookie,
  setStateCookie,
  verifyStateCookie,
} from './session.js';
import { toPublicUser } from './users.js';

const DISCORD_API = 'https://discord.com/api/v10';

export const authRouter = Router();

authRouter.get('/auth/discord', (_req, res) => {
  const state = crypto.randomBytes(16).toString('base64url');
  setStateCookie(res, state);
  const params = new URLSearchParams({
    client_id: config.discord.clientId,
    redirect_uri: config.discord.redirectUri,
    response_type: 'code',
    scope: 'identify',
    state,
    prompt: 'none',
  });
  res.redirect(`https://discord.com/oauth2/authorize?${params}`);
});

authRouter.get('/auth/discord/callback', async (req, res) => {
  const code = typeof req.query.code === 'string' ? req.query.code : undefined;
  const state = typeof req.query.state === 'string' ? req.query.state : undefined;
  if (!code || !verifyStateCookie(req, state)) {
    res.status(400).send('Login de Discord no válido o caducado. <a href="/">Volver</a>');
    return;
  }
  clearStateCookie(res);
  try {
    const tokenRes = await fetch(`${DISCORD_API}/oauth2/token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        client_id: config.discord.clientId,
        client_secret: config.discord.clientSecret,
        grant_type: 'authorization_code',
        code,
        redirect_uri: config.discord.redirectUri,
      }),
    });
    if (!tokenRes.ok) throw new Error(`token ${tokenRes.status}: ${await tokenRes.text()}`);
    const token = (await tokenRes.json()) as { access_token: string; token_type: string };

    const meRes = await fetch(`${DISCORD_API}/users/@me`, {
      headers: { Authorization: `${token.token_type} ${token.access_token}` },
    });
    if (!meRes.ok) throw new Error(`users/@me ${meRes.status}`);
    const me = (await meRes.json()) as { id: string; username: string; global_name?: string | null; avatar?: string | null };

    upsertUser({ discord_id: me.id, username: me.username, global_name: me.global_name ?? null, avatar: me.avatar ?? null });
    setSessionCookie(res, me.id);
    res.redirect('/');
  } catch (err) {
    console.error('[auth] Error en el callback de Discord:', err);
    res.status(502).send('No se pudo completar el login con Discord. <a href="/">Volver</a>');
  }
});

authRouter.post('/auth/logout', (_req, res) => {
  clearSessionCookie(res);
  res.json({ ok: true });
});

authRouter.get('/api/me', (req, res) => {
  const uid = sessionUserId(req);
  const row = uid ? getUser(uid) : undefined;
  const body: MeResponse = row ? { user: toPublicUser(row) } : { user: null };
  res.json(body);
});
