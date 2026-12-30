import type { Context } from "hono";
import { deleteCookie, setCookie } from "hono/cookie";

import {
  CSRF_COOKIE_NAME,
  OAUTH_COOKIE_NAME,
  OAUTH_STATE_TTL_SECONDS,
  SESSION_COOKIE_NAME,
  SESSION_TTL_SECONDS,
} from "@/shared/constants";

import type { AppEnv } from "../../types";

type CookieContext = Context<AppEnv>;

const HOST_COOKIE_OPTIONS = {
  path: "/",
  secure: true,
  sameSite: "Lax",
} as const;

export function setOAuthCookie(c: CookieContext, sealedValue: string): void {
  setCookie(c, OAUTH_COOKIE_NAME, sealedValue, {
    ...HOST_COOKIE_OPTIONS,
    httpOnly: true,
    maxAge: OAUTH_STATE_TTL_SECONDS,
    priority: "High",
  });
}

export function clearOAuthCookie(c: CookieContext): void {
  deleteCookie(c, OAUTH_COOKIE_NAME, HOST_COOKIE_OPTIONS);
}

export function setSessionCookies(
  c: CookieContext,
  session: { token: string; csrfToken: string },
): void {
  setCookie(c, SESSION_COOKIE_NAME, session.token, {
    ...HOST_COOKIE_OPTIONS,
    httpOnly: true,
    maxAge: SESSION_TTL_SECONDS,
    priority: "High",
  });
  setCookie(c, CSRF_COOKIE_NAME, session.csrfToken, {
    ...HOST_COOKIE_OPTIONS,
    httpOnly: false,
    maxAge: SESSION_TTL_SECONDS,
  });
}

export function clearSessionCookies(c: CookieContext): void {
  deleteCookie(c, SESSION_COOKIE_NAME, HOST_COOKIE_OPTIONS);
  deleteCookie(c, CSRF_COOKIE_NAME, HOST_COOKIE_OPTIONS);
}
