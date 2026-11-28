import type { PublicUser, Role } from '@risk/shared';
import { config } from './config.js';
import type { UserRow } from './db.js';

export function roleOf(discordId: string): Role {
  return discordId === config.adminDiscordId ? 'admin' : 'leader';
}

export function toPublicUser(row: UserRow): PublicUser {
  return {
    id: row.discord_id,
    username: row.username,
    globalName: row.global_name,
    avatarUrl: row.avatar
      ? `https://cdn.discordapp.com/avatars/${row.discord_id}/${row.avatar}.png?size=64`
      : null,
    role: roleOf(row.discord_id),
  };
}
