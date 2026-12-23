import { createHash, randomBytes } from "node:crypto";

export const AUTHENTICATOR_STATUSES = ["active", "revoked", "compromised"] as const;
export type AuthenticatorStatus = (typeof AUTHENTICATOR_STATUSES)[number];
export const AUTHENTICATOR_CHALLENGE_PURPOSES = ["registration", "authentication"] as const;
export type AuthenticatorChallengePurpose = (typeof AUTHENTICATOR_CHALLENGE_PURPOSES)[number];

export interface AuthenticatorRecord {
  id: string;
  identityId: string;
  credentialId: string;
  deviceLabel: string | null;
  transports: string[];
  signCount: number;
  backedUp: boolean;
  backupEligible: boolean;
  userVerified: boolean;
  status: AuthenticatorStatus;
  createdAt: string;
  lastUsedAt: string | null;
  revokedAt: string | null;
}

export interface NewAuthenticatorInput {
  credentialId: string;
  publicKey: Uint8Array;
  signCount: number;
  transports?: string[];
  deviceLabel?: string | null;
  aaguid?: string | null;
  backedUp?: boolean;
  backupEligible?: boolean;
  userVerified: boolean;
}

const CREDENTIAL_ID_PATTERN = /^[A-Za-z0-9_-]{16,1024}$/;
const TRANSPORTS = new Set(["usb", "nfc", "ble", "internal", "hybrid", "smart-card"]);

export function validateNewAuthenticator(input: unknown):
  | { valid: true; value: NewAuthenticatorInput }
  | { valid: false; errors: string[] } {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    return { valid: false, errors: ["input_must_be_object"] };
  }
  const data = input as Record<string, unknown>;
  const errors: string[] = [];
  if (typeof data.credentialId !== "string" || !CREDENTIAL_ID_PATTERN.test(data.credentialId)) errors.push("credential_id_invalid");
  if (!(data.publicKey instanceof Uint8Array) || data.publicKey.byteLength < 32 || data.publicKey.byteLength > 4096) errors.push("public_key_invalid");
  if (!Number.isSafeInteger(data.signCount) || (data.signCount as number) < 0) errors.push("sign_count_invalid");
  if (data.deviceLabel !== undefined && data.deviceLabel !== null &&
      (typeof data.deviceLabel !== "string" || data.deviceLabel.trim().length > 120)) errors.push("device_label_invalid");
  if (data.transports !== undefined && (!Array.isArray(data.transports) ||
      data.transports.some((item) => typeof item !== "string" || !TRANSPORTS.has(item)))) errors.push("transports_invalid");
  if (data.aaguid !== undefined && data.aaguid !== null &&
      (typeof data.aaguid !== "string" || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(data.aaguid))) errors.push("aaguid_invalid");
  for (const key of ["backedUp", "backupEligible", "userVerified"]) {
    if (data[key] !== undefined && typeof data[key] !== "boolean") errors.push(`${key}_invalid`);
  }
  if (typeof data.userVerified !== "boolean") errors.push("user_verified_required");
  if (errors.length) return { valid: false, errors };
  return { valid: true, value: {
    credentialId: data.credentialId as string,
    publicKey: data.publicKey as Uint8Array,
    signCount: data.signCount as number,
    transports: (data.transports as string[] | undefined) ?? [],
    deviceLabel: typeof data.deviceLabel === "string" ? data.deviceLabel.trim() || null : null,
    aaguid: typeof data.aaguid === "string" ? data.aaguid : null,
    backedUp: data.backedUp === true,
    backupEligible: data.backupEligible === true,
    userVerified: data.userVerified as boolean,
  }};
}

export function createWebAuthnChallenge(): { challenge: string; challengeHash: string } {
  const challenge = randomBytes(32).toString("base64url");
  return { challenge, challengeHash: hashWebAuthnChallenge(challenge) };
}

export function hashWebAuthnChallenge(challenge: string): string {
  if (typeof challenge !== "string" || !/^[A-Za-z0-9_-]{43}$/.test(challenge)) {
    throw new Error("invalid_webauthn_challenge");
  }
  return createHash("sha256").update(challenge, "utf8").digest("hex");
}

export function validateWebAuthnRelyingParty(rpId: unknown, origin: unknown):
  | { valid: true; rpId: string; origin: string }
  | { valid: false; errors: string[] } {
  const errors: string[] = [];
  if (typeof rpId !== "string" || rpId.length > 253 ||
      !/^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)(?:\.(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?))*$/i.test(rpId)) {
    errors.push("rp_id_invalid");
  }
  let parsed: URL | null = null;
  if (typeof origin === "string") {
    try { parsed = new URL(origin); } catch { /* validation below */ }
  }
  if (!parsed || !["https:", "http:"].includes(parsed.protocol) ||
      (parsed.protocol === "http:" && parsed.hostname !== "localhost" && parsed.hostname !== "127.0.0.1") ||
      parsed.username || parsed.password || parsed.pathname !== "/" || parsed.search || parsed.hash) {
    errors.push("origin_invalid");
  }
  if (!errors.length && parsed && typeof rpId === "string" &&
      parsed.hostname !== rpId && !parsed.hostname.endsWith(`.${rpId}`)) errors.push("rp_id_origin_mismatch");
  return errors.length ? { valid: false, errors } : { valid: true, rpId: rpId as string, origin: (parsed as URL).origin };
}
