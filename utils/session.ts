/**
 * Extracts the access token from a `set-cookie` header returned by axios.
 *
 * The header may arrive as an array (one entry per cookie) or a single
 * comma-separated string. The access token is the first cookie.
 */
export function accessTokenFromSetCookie(
  setCookie: string[] | string | undefined | null
): string | null {
  const header = Array.isArray(setCookie) ? setCookie[0] : setCookie;
  if (!header) return null;

  const value = header.split(',')[0].split(';')[0].split('=')[1];
  return value || null;
}

/**
 * The stored session cannot be renewed without credentials. Callers use this
 * to keep the offline queue and ask the user to log in again instead of
 * clearing cookies or the Realm context.
 */
export class SessionExpiredError extends Error {
  readonly code = 'SESSION_EXPIRED';

  constructor() {
    super('Session expired');
    this.name = 'SessionExpiredError';
  }
}

export function isSessionExpiredError(
  error: unknown
): error is SessionExpiredError {
  return (
    error instanceof SessionExpiredError ||
    (typeof error === 'object' &&
      error !== null &&
      (error as { code?: string }).code === 'SESSION_EXPIRED')
  );
}
