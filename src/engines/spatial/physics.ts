export interface BodyPosition { x: number; y: number; z: number }
export interface NearbyBody { id: string; position: BodyPosition }
export interface BodyContact {
  otherMembershipId: string;
  kind: "shoulder_brush" | "body_collision";
  normal: { x: number; y: number };
  penetration: number;
  displacedPosition?: BodyPosition;
  displacedMovementSequence?: number;
  balance?: number;
  bodyState?: "standing" | "staggering" | "fallen" | "recovering";
  stateDurationMs?: number;
  impulse?: { x: number; y: number };
  counterpartBodyState?: "standing" | "staggering" | "fallen" | "recovering";
  counterpartBalance?: number;
  counterpartStateDurationMs?: number;
  counterpartImpulse?: { x: number; y: number };
  pose?: import("./dynamics.js").ArticulatedBodyPose;
  counterpartPose?: import("./dynamics.js").ArticulatedBodyPose;
}
export interface BodyDisplacement { otherMembershipId: string; from: BodyPosition; to: BodyPosition; distance: number }
export interface CollisionResolution {
  position: BodyPosition;
  contacts: BodyContact[];
  displacements: BodyDisplacement[];
}
const BODY_RADIUS_METERS = 0.38;
const BODY_HEIGHT_METERS = 1.75;
const SEPARATION_EPSILON_METERS = 0.015;
const MAX_NEARBY_BODIES = 256;
export const COLLISION_BROADPHASE_RADIUS_METERS = 1.68;
export const COLLISION_BROADPHASE_VERTICAL_METERS = BODY_HEIGHT_METERS * 2;
const MAX_ABS_WORLD_COORDINATE = 1_000_000;

function isValidPosition(value: BodyPosition): boolean {
  return !!value && Number.isFinite(value.x) && Number.isFinite(value.y) && Number.isFinite(value.z)
    && Math.abs(value.x) <= MAX_ABS_WORLD_COORDINATE
    && Math.abs(value.y) <= MAX_ABS_WORLD_COORDINATE
    && Math.abs(value.z) <= MAX_ABS_WORLD_COORDINATE;
}

function validateCollisionInput(current: BodyPosition, proposed: BodyPosition, nearby: NearbyBody[], selfId: string): void {
  if (!isValidPosition(current) || !isValidPosition(proposed)
    || typeof selfId !== "string" || selfId.length < 1 || selfId.length > 128
    || !Array.isArray(nearby) || nearby.length > MAX_NEARBY_BODIES) {
    throw new Error("invalid_collision_input");
  }
  const identifiers = new Set<string>();
  for (const body of nearby) {
    if (!body || typeof body.id !== "string" || body.id.length < 1 || body.id.length > 128
      || !isValidPosition(body.position) || identifiers.has(body.id)) {
      throw new Error("invalid_collision_input");
    }
    identifiers.add(body.id);
  }
}

/**
 * Server-authoritative horizontal capsule approximation.
 * Resolves overlap while preserving the requested movement direction, so
 * tangential movement naturally slides past another body instead of firing a UI action.
 */
export function resolveBodyCollisions(
  current: BodyPosition,
  proposed: BodyPosition,
  nearby: NearbyBody[],
  selfId: string,
): CollisionResolution {
  validateCollisionInput(current, proposed, nearby, selfId);
  let position = { ...proposed };
  const contacts: BodyContact[] = [];
  const ordered = [...nearby].filter((body) => body.id !== selfId).sort((a, b) => a.id.localeCompare(b.id));
  for (let pass = 0; pass < 4; pass += 1) {
    let changed = false;
    for (const body of ordered) {
      const verticalDistance = Math.abs(position.z - body.position.z);
      if (verticalDistance >= BODY_HEIGHT_METERS) continue;
      let dx = position.x - body.position.x;
      let dy = position.y - body.position.y;
      const distance = Math.hypot(dx, dy);
      const minimum = BODY_RADIUS_METERS * 2;
      if (distance >= minimum) continue;
      if (distance < 1e-6) {
        dx = current.x - body.position.x;
        dy = current.y - body.position.y;
        const fallback = Math.hypot(dx, dy);
        if (fallback < 1e-6) { dx = 1; dy = 0; }
      }
      const length = Math.hypot(dx, dy) || 1;
      const nx = dx / length;
      const ny = dy / length;
      const penetration = minimum - distance;
      position = {
        ...position,
        x: body.position.x + nx * (minimum + SEPARATION_EPSILON_METERS),
        y: body.position.y + ny * (minimum + SEPARATION_EPSILON_METERS),
      };
      const kind = penetration <= 0.18 ? "shoulder_brush" : "body_collision";
      if (!contacts.some((contact) => contact.otherMembershipId === body.id)) {
        contacts.push({ otherMembershipId: body.id, kind, normal: { x: nx, y: ny }, penetration });
      }
      changed = true;
    }
    if (!changed) break;
  }
  // Never commit a result that still overlaps a candidate after the bounded solver passes.
  for (const body of ordered) {
    if (Math.abs(position.z - body.position.z) >= BODY_HEIGHT_METERS) continue;
    if (Math.hypot(position.x - body.position.x, position.y - body.position.y)
      < BODY_RADIUS_METERS * 2 + SEPARATION_EPSILON_METERS - 1e-6) {
      throw new Error("collision_resolution_incomplete");
    }
  }
  // A moving body transfers a bounded part of its approach into the contacted
  // body. The destination is rejected if it would overlap a third body.
  const displacements: BodyDisplacement[] = [];
  const movement = { x: proposed.x - current.x, y: proposed.y - current.y };
  for (const contact of contacts) {
    const body = ordered.find((candidate) => candidate.id === contact.otherMembershipId);
    if (!body || Math.abs(position.z - body.position.z) >= BODY_HEIGHT_METERS) continue;
    const approach = movement.x * contact.normal.x + movement.y * contact.normal.y;
    if (approach <= 0.02 || contact.penetration <= 0.04) continue;
    const distance = Math.min(0.12, contact.penetration * 0.25, approach * 0.5);
    if (distance < 0.015) continue;
    const to = {
      x: body.position.x - contact.normal.x * distance,
      y: body.position.y - contact.normal.y * distance,
      z: body.position.z,
    };
    const blocked = ordered.some((other) => {
      if (other.id === body.id || Math.abs(to.z - other.position.z) >= BODY_HEIGHT_METERS) return false;
      return Math.hypot(to.x - other.position.x, to.y - other.position.y) < BODY_RADIUS_METERS * 2 + SEPARATION_EPSILON_METERS;
    });
    if (!blocked) displacements.push({ otherMembershipId: body.id, from: { ...body.position }, to, distance });
  }
  return { position, contacts, displacements };
}
