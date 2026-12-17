const STORAGE_PREFIX = 'wtr_tourney_session_';

export function getSessionToken(code: string): string | null {
  try {
    return localStorage.getItem(`${STORAGE_PREFIX}${code.toUpperCase()}`);
  } catch {
    return null;
  }
}

export function saveSessionToken(code: string, token: string): void {
  try {
    localStorage.setItem(`${STORAGE_PREFIX}${code.toUpperCase()}`, token);
  } catch {
    // Ignore storage errors in private mode
  }
}

export function clearSessionToken(code: string): void {
  try {
    localStorage.removeItem(`${STORAGE_PREFIX}${code.toUpperCase()}`);
  } catch {
    // Ignore
  }
}
