export const IDENTITY_TYPES = ["human", "artificial"] as const;
export type IdentityType = (typeof IDENTITY_TYPES)[number];

export const IDENTITY_STATUSES = ["pending", "active", "suspended", "closed"] as const;
export type IdentityStatus = (typeof IDENTITY_STATUSES)[number];

export interface CreateIdentityInput {
  identityType: IdentityType;
  handle: string;
  displayName: string;
  email?: string | null;
  phone?: string | null;
}

export interface IdentityRecord {
  id: string;
  identityType: IdentityType;
  status: IdentityStatus;
  handle: string;
  displayName: string;
  email: string | null;
  phone: string | null;
  createdAt: string;
  updatedAt: string;
}

export type ValidationResult =
  | { valid: true; value: CreateIdentityInput }
  | { valid: false; errors: string[] };

const HANDLE_PATTERN = /^[a-zA-Z0-9_]{3,32}$/;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function validateCreateIdentity(input: unknown): ValidationResult {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    return { valid: false, errors: ["input_must_be_object"] };
  }

  const data = input as Record<string, unknown>;
  const errors: string[] = [];

  if (!IDENTITY_TYPES.includes(data.identityType as IdentityType)) {
    errors.push("identity_type_invalid");
  }
  if (typeof data.handle !== "string" || !HANDLE_PATTERN.test(data.handle)) {
    errors.push("handle_invalid");
  }
  if (typeof data.displayName !== "string" ||
      data.displayName.trim().length < 1 ||
      data.displayName.trim().length > 80) {
    errors.push("display_name_invalid");
  }

  const email = data.email === undefined ? null : data.email;
  if (email !== null && (typeof email !== "string" || !EMAIL_PATTERN.test(email))) {
    errors.push("email_invalid");
  }

  const phone = data.phone === undefined ? null : data.phone;
  if (phone !== null && (typeof phone !== "string" || phone.length > 32)) {
    errors.push("phone_invalid");
  }

  if (errors.length) return { valid: false, errors };

  return {
    valid: true,
    value: {
      identityType: data.identityType as IdentityType,
      handle: (data.handle as string).trim(),
      displayName: (data.displayName as string).trim(),
      email: typeof email === "string" ? email.trim() : null,
      phone: typeof phone === "string" ? phone.trim() : null,
    },
  };
}
