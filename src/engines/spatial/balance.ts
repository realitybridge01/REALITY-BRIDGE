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


export interface MovementEnvelope {
  horizontalSpeedMps: number;
  verticalSpeedMps: number;
  elapsedSeconds: number;
}

/**
 * Rejects remote movement that exceeds a server-clock movement envelope.
 * Client observedAt is deliberately not accepted as a clock source.
 */
export function assertRemoteMovementEnvelope(
  current: { x: number; y: number; z: number },
  proposed: { x: number; y: number; z: number },
  motionState: LocomotionLimit["motionState"],
  previousUpdatedAt: Date | string | number,
  nowMs = Date.now(),
): MovementEnvelope {
  const previousMs = previousUpdatedAt instanceof Date
    ? previousUpdatedAt.getTime()
    : typeof previousUpdatedAt === "number"
      ? previousUpdatedAt
      : Date.parse(previousUpdatedAt);
  const coordinates = [current?.x, current?.y, current?.z, proposed?.x, proposed?.y, proposed?.z];
  if (!coordinates.every(Number.isFinite) || !Number.isFinite(previousMs) || !Number.isFinite(nowMs)
    || nowMs < previousMs) {
    throw new Error("spatial_movement_measurement_invalid");
  }
  if (motionState === "vehicle") throw new Error("spatial_vehicle_motion_unavailable");
  const rawElapsed = (nowMs - previousMs) / 1000;
  if (rawElapsed > 2) throw new Error("spatial_movement_resync_required");
  const elapsedSeconds = Math.max(0.05, rawElapsed);
  const horizontalSpeedMps = Math.hypot(proposed.x - current.x, proposed.y - current.y) / elapsedSeconds;
  const verticalSpeedMps = Math.abs(proposed.z - current.z) / elapsedSeconds;
  const maxHorizontalSpeed = motionState === "running" ? 6.5
    : motionState === "walking" || motionState === "unknown" ? 2.2 : 0.6;
  const horizontalAllowance = maxHorizontalSpeed * elapsedSeconds + 0.15;
  const verticalAllowance = 3.0 * elapsedSeconds + 0.12;
  if (Math.hypot(proposed.x - current.x, proposed.y - current.y) > horizontalAllowance
    || Math.abs(proposed.z - current.z) > verticalAllowance) {
    throw new Error("spatial_movement_rate_exceeded");
  }
  return { horizontalSpeedMps, verticalSpeedMps, elapsedSeconds };
}
