import Database from 'better-sqlite3';
import fs from 'node:fs';
import path from 'node:path';
import { config } from './config.js';

fs.mkdirSync(path.dirname(config.databasePath), { recursive: true });

export const db = new Database(config.databasePath);
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

db.exec(`
  CREATE TABLE IF NOT EXISTS users (
    discord_id   TEXT PRIMARY KEY,
    username     TEXT NOT NULL,
    global_name  TEXT,
    avatar       TEXT,
    created_at   INTEGER NOT NULL,
    last_login   INTEGER NOT NULL
  );
`);

export interface UserRow {
  discord_id: string;
  username: string;
  global_name: string | null;
  avatar: string | null;
  created_at: number;
  last_login: number;
}

const upsertStmt = db.prepare(`
  INSERT INTO users (discord_id, username, global_name, avatar, created_at, last_login)
  VALUES (@discord_id, @username, @global_name, @avatar, @now, @now)
  ON CONFLICT(discord_id) DO UPDATE SET
    username = excluded.username,
    global_name = excluded.global_name,
    avatar = excluded.avatar,
    last_login = excluded.last_login
`);

const getStmt = db.prepare<[string], UserRow>('SELECT * FROM users WHERE discord_id = ?');

export function upsertUser(u: { discord_id: string; username: string; global_name: string | null; avatar: string | null }) {
  upsertStmt.run({ ...u, now: Date.now() });
}

export function getUser(discordId: string): UserRow | undefined {
  return getStmt.get(discordId);
}

const listStmt = db.prepare<[], UserRow>('SELECT * FROM users ORDER BY last_login DESC');

export function listUsers(): UserRow[] {
  return listStmt.all();
}
