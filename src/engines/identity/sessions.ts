import { createHash, randomBytes } from "node:crypto";

export const SESSION_TTL_SECONDS = 60 * 60 * 24 * 30;

export interface IssuedSessionToken {
  token: string;
  tokenHash: string;
  expiresAt: Date;
}

export function issueSessionToken(now = new Date()): IssuedSessionToken {
  const token = randomBytes(32).toString("base64url");
  const tokenHash = createHash("sha256").update(token, "utf8").digest("hex");
  return {
    token,
    tokenHash,
    expiresAt: new Date(now.getTime() + SESSION_TTL_SECONDS * 1000),
  };
}

export function hashSessionToken(token: string): string | null {
  if (typeof token !== "string" || !/^[A-Za-z0-9_-]{43}$/.test(token)) return null;
  return createHash("sha256").update(token, "utf8").digest("hex");
}
