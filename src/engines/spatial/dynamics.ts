export interface Vector2 { x: number; y: number }
export interface SupportStabilityInput {
  /** Horizontal support polygon in avatar-local meters, ordered around its perimeter. */
  supportPolygon: Vector2[];
  /** Horizontal center-of-mass projection in avatar-local meters. */
  centerOfMass: Vector2;
  /** Current horizontal center-of-mass velocity in meters per second. */
  velocity: Vector2;
  /** Horizontal contact impulse in newton-seconds. */
  impulse: Vector2;
  /** Body mass in kilograms. */
  massKg: number;
  /** Center-of-mass height above the support plane in meters. */
  centerOfMassHeightM: number;
}
export interface SupportStabilityResult {
  projectedCenterOfMass: Vector2;
  insideSupport: boolean;
  /** Positive inside, zero on the boundary, negative outside; meters. */
  stabilityMarginM: number;
  state: "standing" | "staggering" | "fallen";
}
const GRAVITY_MPS2 = 9.80665;
const MAX_POLYGON_VERTICES = 16;
const MAX_ABS_COORDINATE_M = 5;

function finiteVector(value: Vector2): boolean {
  return Number.isFinite(value.x) && Number.isFinite(value.y)
    && Math.abs(value.x) <= MAX_ABS_COORDINATE_M
    && Math.abs(value.y) <= MAX_ABS_COORDINATE_M;
}
function finiteImpulse(value: Vector2): boolean {
  return Number.isFinite(value.x) && Number.isFinite(value.y)
    && Math.abs(value.x) <= 500 && Math.abs(value.y) <= 500;
}

/**
 * Estimates whether the avatar's projected center of mass remains over its
 * support polygon after a horizontal impulse. This is a bounded stability
 * test, not a full rigid-body or articulated-joint simulation.
 */
export function evaluateSupportStability(input: SupportStabilityInput): SupportStabilityResult {
  const { supportPolygon, centerOfMass, velocity, impulse, massKg, centerOfMassHeightM } = input;
  if (!Array.isArray(supportPolygon) || supportPolygon.length < 3 || supportPolygon.length > MAX_POLYGON_VERTICES
    || !supportPolygon.every(finiteVector) || !finiteVector(centerOfMass) || !finiteVector(velocity) || !finiteImpulse(impulse)
    || !Number.isFinite(massKg) || massKg < 20 || massKg > 300
    || !Number.isFinite(centerOfMassHeightM) || centerOfMassHeightM < 0.3 || centerOfMassHeightM > 2.5) {
    throw new Error("invalid_support_stability_input");
  }

  const flightScale = Math.sqrt(centerOfMassHeightM / GRAVITY_MPS2);
  const projectedCenterOfMass = {
    x: centerOfMass.x + (velocity.x + impulse.x / massKg) * flightScale,
    y: centerOfMass.y + (velocity.y + impulse.y / massKg) * flightScale,
  };
  let twiceArea = 0;
  let minimumDistance = Infinity;
  let inside = true;
  let winding = 0;
  let polygonTurn = 0;
  for (let index = 0; index < supportPolygon.length; index += 1) {
    const previous = supportPolygon[(index + supportPolygon.length - 1) % supportPolygon.length]!;
    const current = supportPolygon[index]!;
    const next = supportPolygon[(index + 1) % supportPolygon.length]!;
    const turn = (current.x - previous.x) * (next.y - current.y)
      - (current.y - previous.y) * (next.x - current.x);
    if (Math.abs(turn) > 1e-9) {
      const sign = Math.sign(turn);
      if (polygonTurn === 0) polygonTurn = sign;
      else if (sign !== polygonTurn) throw new Error("invalid_support_polygon");
    }
    const a = supportPolygon[index];
    const b = supportPolygon[(index + 1) % supportPolygon.length];
    const edgeX = b.x - a.x;
    const edgeY = b.y - a.y;
    const relativeX = projectedCenterOfMass.x - a.x;
    const relativeY = projectedCenterOfMass.y - a.y;
    const cross = edgeX * relativeY - edgeY * relativeX;
    twiceArea += a.x * b.y - b.x * a.y;
    if (Math.abs(cross) > 1e-9) {
      const sign = Math.sign(cross);
      if (winding === 0) winding = sign;
      else if (sign !== winding) inside = false;
    }
    const edgeLength = Math.hypot(edgeX, edgeY);
    if (edgeLength > 1e-9) minimumDistance = Math.min(minimumDistance, Math.abs(cross) / edgeLength);
  }
  if (Math.abs(twiceArea) < 1e-6 || polygonTurn === 0 || !Number.isFinite(minimumDistance)) throw new Error("invalid_support_polygon");
  const stabilityMarginM = inside ? minimumDistance : -minimumDistance;
  return {
    projectedCenterOfMass,
    insideSupport: inside,
    stabilityMarginM,
    state: !inside ? "fallen" : stabilityMarginM < 0.06 ? "staggering" : "standing",
  };
}


export type SupportMotionState = "stationary" | "walking" | "running" | "unknown";

/** Server-owned conservative foot-support estimates in avatar-local meters. */
export function supportPolygonForMotion(motionState: SupportMotionState): Vector2[] {
  if (motionState === "running") return [
    { x: -0.13, y: -0.10 }, { x: 0.13, y: -0.10 },
    { x: 0.13, y: 0.10 }, { x: -0.13, y: 0.10 },
  ];
  if (motionState === "walking") return [
    { x: -0.15, y: -0.12 }, { x: 0.15, y: -0.12 },
    { x: 0.15, y: 0.12 }, { x: -0.15, y: 0.12 },
  ];
  return [
    { x: -0.19, y: -0.13 }, { x: 0.19, y: -0.13 },
    { x: 0.19, y: 0.13 }, { x: -0.19, y: 0.13 },
  ];
}

export function evaluateServerBodyStability(input: Omit<SupportStabilityInput, "supportPolygon"> & { motionState: SupportMotionState }): SupportStabilityResult {
  return evaluateSupportStability({ ...input, supportPolygon: supportPolygonForMotion(input.motionState) });
}


export interface ContactBodyStabilityInput {
  velocityWorld: Vector2;
  impulseWorld: Vector2;
  yawRadians: number;
  motionState: SupportMotionState;
  baseState: "standing" | "staggering" | "fallen";
  baseBalance: number;
  baseDurationMs: number;
  massKg?: number;
  centerOfMassHeightM?: number;
}

export interface ContactBodyStabilityResult {
  state: "standing" | "staggering" | "fallen";
  balance: number;
  durationMs: number;
  stabilityMarginM: number;
  impulseWorld: Vector2;
}

/** Evaluate one participant's response in that avatar's own local frame. */
export function evaluateContactBodyStability(input: ContactBodyStabilityInput): ContactBodyStabilityResult {
  if (!Number.isFinite(input.yawRadians) || !Number.isFinite(input.baseBalance)
    || input.baseBalance < 0 || input.baseBalance > 1
    || !Number.isFinite(input.baseDurationMs) || input.baseDurationMs < 0
    || !finiteVector(input.velocityWorld) || !finiteImpulse(input.impulseWorld)) {
    throw new Error("invalid_contact_body_stability_input");
  }
  const cosYaw = Math.cos(input.yawRadians);
  const sinYaw = Math.sin(input.yawRadians);
  const toLocal = (vector: Vector2): Vector2 => ({
    x: vector.x * cosYaw + vector.y * sinYaw,
    y: -vector.x * sinYaw + vector.y * cosYaw,
  });
  const stability = evaluateServerBodyStability({
    motionState: input.motionState,
    centerOfMass: { x: 0, y: 0 },
    velocity: toLocal(input.velocityWorld),
    impulse: toLocal(input.impulseWorld),
    massKg: input.massKg ?? 75,
    centerOfMassHeightM: input.centerOfMassHeightM ?? 0.95,
  });
  const severity = { standing: 0, staggering: 1, fallen: 2 } as const;
  const state = severity[stability.state] > severity[input.baseState]
    ? stability.state : input.baseState;
  return {
    state,
    balance: state === "fallen" ? Math.min(input.baseBalance, 0.28)
      : state === "staggering" ? Math.min(input.baseBalance, 0.72)
      : input.baseBalance,
    durationMs: state === "fallen" ? Math.max(input.baseDurationMs, 1800)
      : state === "staggering" ? Math.max(input.baseDurationMs, 480)
      : input.baseDurationMs,
    stabilityMarginM: stability.stabilityMarginM,
    impulseWorld: input.impulseWorld,
  };
}
