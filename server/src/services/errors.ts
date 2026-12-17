import type { ActionErrorPayload } from '@wtr-tourney/shared';

export class AppError extends Error {
  readonly code: string;

  constructor(code: string, message: string) {
    super(message);
    this.name = 'AppError';
    this.code = code;
  }

  toPayload(): ActionErrorPayload {
    return { code: this.code, message: this.message };
  }
}

export function toActionError(err: unknown): ActionErrorPayload {
  if (err instanceof AppError) {
    return err.toPayload();
  }
  console.error('[Server] Erreur inattendue:', err);
  return {
    code: 'INTERNAL_ERROR',
    message: 'Une erreur interne est survenue.',
  };
}
