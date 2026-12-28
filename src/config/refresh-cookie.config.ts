import type { CookieOptions, Request, Response } from 'express';

const COOKIE_NAME = 'sclinic_refresh';

/**
 * The refresh token lives in a cookie no script can read. SameSite=Lax: other
 * sites cannot send it, so the frontend and the API must share one site
 * (sclinic.tech and api.sclinic.tech, or both on localhost).
 */
function cookieOptions(): CookieOptions {
  return {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    path: '/api/auth',
  };
}

/**
 * Moves the refresh token of an answer into the cookie. Without
 * `cookieExpiresAt` the browser forgets it when it closes.
 */
export function withRefreshCookie<
  T extends { refreshToken: string; cookieExpiresAt?: Date },
>(res: Response, { refreshToken, cookieExpiresAt, ...body }: T) {
  res.cookie(COOKIE_NAME, refreshToken, {
    ...cookieOptions(),
    expires: cookieExpiresAt,
  });
  return body;
}

export function clearRefreshCookie(res: Response): void {
  res.clearCookie(COOKIE_NAME, cookieOptions());
}

export function readRefreshCookie(req: Request): string | undefined {
  const prefix = `${COOKIE_NAME}=`;
  return req.headers.cookie
    ?.split('; ')
    .find((part) => part.startsWith(prefix))
    ?.slice(prefix.length);
}
