import type { IdentityStatus } from "./types.js";

const ALLOWED_TRANSITIONS: Readonly<Record<IdentityStatus, readonly IdentityStatus[]>> = {
  pending: ["active", "suspended", "closed"],
  active: ["suspended", "closed"],
  suspended: ["active", "closed"],
  closed: [],
};

export function canTransitionIdentityStatus(
  current: IdentityStatus,
  next: IdentityStatus,
): boolean {
  return ALLOWED_TRANSITIONS[current].includes(next);
}

export function assertIdentityStatusTransition(
  current: IdentityStatus,
  next: IdentityStatus,
): void {
  if (!canTransitionIdentityStatus(current, next)) {
    throw new Error(`identity_status_transition_forbidden:${current}->${next}`);
  }
}
