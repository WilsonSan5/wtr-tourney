import type { ActionErrorPayload } from '@wtr-tourney/shared';

/** Appel HTTP à l'API. Lève une Error avec le message du serveur en cas de refus. */
export async function api<T = void>(path: string, body?: unknown): Promise<T> {
  const res = await fetch(`/api${path}`, {
    method: body === undefined ? 'GET' : 'POST',
    headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });

  if (res.status === 204) return undefined as T;
  const data: unknown = await res.json().catch(() => null);
  if (!res.ok) {
    throw new Error(
      (data as ActionErrorPayload | null)?.message ?? 'Le serveur ne répond pas. Réessayez.'
    );
  }
  return data as T;
}
