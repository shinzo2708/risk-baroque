import type { MeResponse, PublicUser } from '@risk/shared';

export async function fetchMe(): Promise<PublicUser | null> {
  const res = await fetch('/api/me', { credentials: 'same-origin' });
  if (!res.ok) return null;
  const body = (await res.json()) as MeResponse;
  return body.user;
}

export async function logout(): Promise<void> {
  await fetch('/auth/logout', { method: 'POST', credentials: 'same-origin' });
}
