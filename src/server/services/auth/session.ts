import { and, eq, gt } from "drizzle-orm";

import type { UserDto } from "@/shared/types";

import type { Database } from "../../db/client";
import { sessions, users } from "../../db/schema";
import { randomToken, sha256Hex } from "../../lib/crypto";
import type { GithubProfile } from "./oauth";

export interface AuthenticatedSession {
  user: UserDto;
  tokenHash: string;
}

export interface NewSession {
  token: string;
  csrfToken: string;
  expiresAt: number;
}

export async function findSessionUser(
  db: Database,
  sessionToken: string,
  now: number,
): Promise<AuthenticatedSession | null> {
  if (!sessionToken) {
    return null;
  }

  const tokenHash = await sha256Hex(sessionToken);
  const rows = await db
    .select({
      id: users.id,
      login: users.login,
      name: users.name,
      avatarUrl: users.avatarUrl,
    })
    .from(sessions)
    .innerJoin(users, eq(sessions.userId, users.id))
    .where(and(eq(sessions.tokenHash, tokenHash), gt(sessions.expiresAt, now)))
    .limit(1);

  const user = rows[0];
  return user ? { user, tokenHash } : null;
}

export async function upsertGithubUser(
  db: Database,
  profile: GithubProfile,
  now: number,
): Promise<UserDto> {
  const rows = await db
    .insert(users)
    .values({
      id: crypto.randomUUID(),
      githubId: profile.githubId,
      login: profile.login,
      name: profile.name,
      avatarUrl: profile.avatarUrl,
      createdAt: now,
      updatedAt: now,
    })
    .onConflictDoUpdate({
      target: users.githubId,
      set: {
        login: profile.login,
        name: profile.name,
        avatarUrl: profile.avatarUrl,
        updatedAt: now,
      },
    })
    .returning({
      id: users.id,
      login: users.login,
      name: users.name,
      avatarUrl: users.avatarUrl,
    });

  const user = rows[0];
  if (!user) {
    throw new Error("Failed to upsert user");
  }
  return user;
}

export async function createSession(
  db: Database,
  userId: string,
  now: number,
  ttlMs: number,
): Promise<NewSession> {
  const token = randomToken(32);
  const csrfToken = randomToken(32);
  const tokenHash = await sha256Hex(token);
  const expiresAt = now + ttlMs;

  await db.insert(sessions).values({
    tokenHash,
    userId,
    expiresAt,
    createdAt: now,
  });

  return { token, csrfToken, expiresAt };
}

export async function deleteSession(db: Database, tokenHash: string): Promise<void> {
  await db.delete(sessions).where(eq(sessions.tokenHash, tokenHash));
}
