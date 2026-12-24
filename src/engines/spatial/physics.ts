export interface BodyPosition { x: number; y: number; z: number }
export interface NearbyBody { id: string; position: BodyPosition }
export interface BodyContact {
  otherMembershipId: string;
  kind: "shoulder_brush" | "body_collision";
  normal: { x: number; y: number };
  penetration: number;
}
export interface CollisionResolution {
  position: BodyPosition;
  contacts: BodyContact[];
}
const BODY_RADIUS_METERS = 0.38;
const BODY_HEIGHT_METERS = 1.75;
const SEPARATION_EPSILON_METERS = 0.015;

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
  return { position, contacts };
}
