import { config as loadEnv } from 'dotenv';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
export const ROOT_DIR = path.resolve(here, '..', '..');

// El .env vive en la raíz del monorepo.
loadEnv({ path: path.join(ROOT_DIR, '.env'), quiet: true });

function required(name: string): string {
  const value = process.env[name]?.trim();
  if (!value) {
    console.error(`\n[config] Falta la variable ${name} en el archivo .env (mira .env.example).\n`);
    process.exit(1);
  }
  return value;
}

const publicUrl = (process.env.PUBLIC_URL?.trim() || `http://localhost:${process.env.PORT || 3000}`).replace(/\/+$/, '');

export const config = {
  port: Number(process.env.PORT || 3000),
  publicUrl,
  secureCookies: publicUrl.startsWith('https://'),
  discord: {
    clientId: required('DISCORD_CLIENT_ID'),
    clientSecret: required('DISCORD_CLIENT_SECRET'),
    // Con DISCORD_REDIRECT_URI se usa una dirección fija (la página de GitHub Pages,
    // que reenvía al túnel del día); si no, la del propio servidor.
    redirectUri: process.env.DISCORD_REDIRECT_URI?.trim() || `${publicUrl}/auth/discord/callback`,
  },
  adminDiscordId: required('ADMIN_DISCORD_ID'),
  sessionSecret: (() => {
    const s = required('SESSION_SECRET');
    if (s.length < 32) {
      console.error('[config] SESSION_SECRET debe tener al menos 32 caracteres.');
      process.exit(1);
    }
    return s;
  })(),
  databasePath: path.resolve(ROOT_DIR, process.env.DATABASE_PATH?.trim() || 'data/risk-baroque.db'),
  clientDist: process.env.CLIENT_DIST || path.join(ROOT_DIR, 'client', 'dist'),
};
