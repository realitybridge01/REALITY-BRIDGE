export type BodyBalanceState = "standing" | "staggering" | "fallen" | "recovering";
export interface BodyBalanceResponse {
  balance: number;
  state: BodyBalanceState;
  durationMs: number;
  impulse: { x: number; y: number };
}

/**
 * Converts a server-measured collision into a bounded balance response.
 * approachMeters is the actor's displacement projected onto the contact normal.
 * This is intentionally conservative: a fall requires both deep penetration
 * and a substantial approach, never merely proximity or a shoulder brush.
 */
export function calculateBodyBalanceResponse(
  penetrationMeters: number,
  approachMeters: number,
  normal: { x: number; y: number },
): BodyBalanceResponse {
  const penetration = Number.isFinite(penetrationMeters) ? Math.max(0, Math.min(0.76, penetrationMeters)) : 0;
  const approach = Number.isFinite(approachMeters) ? Math.max(0, Math.min(3, approachMeters)) : 0;
  const impulse = Math.max(0, Math.min(1, penetration / 0.38 * 0.55 + approach / 1.4 * 0.45));
  const balance = Math.max(0, Math.min(1, 1 - impulse * 0.72));
  const fall = penetration >= 0.58 && approach >= 0.8;
  const state: BodyBalanceState = fall ? "fallen" : impulse >= 0.18 ? "staggering" : "standing";
  const durationMs = fall ? 1800 : state === "staggering" ? Math.round(380 + impulse * 520) : 0;
  const length = Math.hypot(normal.x, normal.y) || 1;
  return {
    balance,
    state,
    durationMs,
    impulse: { x: (normal.x / length) * impulse, y: (normal.y / length) * impulse },
  };
}

export interface LocomotionLimit {
  position: { x: number; y: number; z: number };
  motionState: "stationary" | "walking" | "running" | "vehicle" | "unknown";
}

/** Enforces server-side movement limits while a virtual body is recovering. */
export function constrainBodyLocomotion(
  state: BodyBalanceState,
  current: { x: number; y: number; z: number },
  proposed: { x: number; y: number; z: number },
  motionState: LocomotionLimit["motionState"],
): LocomotionLimit {
  if (state === "fallen" || state === "recovering") throw new Error("body_recovery_in_progress");
  if (state !== "staggering") return { position: proposed, motionState };
  const dx = proposed.x - current.x;
  const dy = proposed.y - current.y;
  const distance = Math.hypot(dx, dy);
  const maxStep = 0.35;
  const scale = distance > maxStep ? maxStep / distance : 1;
  return {
    position: { x: current.x + dx * scale, y: current.y + dy * scale, z: proposed.z },
    motionState: motionState === "running" ? "walking" : motionState,
  };
}
