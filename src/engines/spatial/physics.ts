export interface BodyPosition { x: number; y: number; z: number }
export interface NearbyBody { id: string; position: BodyPosition }
export interface StaticCollisionObstacle { id: string; position: BodyPosition; radius: number; minZ: number; maxZ: number }
export interface StaticCollisionPolygon { id: string; vertices: Array<{x:number;y:number}>; minZ:number; maxZ:number }
export interface StaticCollisionWall { id:string; start:{x:number;y:number}; end:{x:number;y:number}; thickness:number; minZ:number; maxZ:number; openings:Array<{start:number;end:number;state:'open'|'closed'}> }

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

function wallSolidSegments(wall:StaticCollisionWall):Array<[{x:number;y:number},{x:number;y:number}]>{
 const dx=wall.end.x-wall.start.x,dy=wall.end.y-wall.start.y;
 const open=wall.openings.filter(o=>o.state==='open').map(o=>[o.start,o.end] as [number,number]).sort((a,b)=>a[0]-b[0]);
 const result:Array<[{x:number;y:number},{x:number;y:number}]>=[];let cursor=0;
 for(const interval of open){if(interval[0]>cursor)result.push([{x:wall.start.x+dx*cursor,y:wall.start.y+dy*cursor},{x:wall.start.x+dx*interval[0],y:wall.start.y+dy*interval[0]}]);cursor=Math.max(cursor,interval[1]);}
 if(cursor<1)result.push([{x:wall.start.x+dx*cursor,y:wall.start.y+dy*cursor},{x:wall.end.x,y:wall.end.y}]);return result;
}
function nearestWallPoint(p:{x:number;y:number},a:{x:number;y:number},b:{x:number;y:number}){
 const dx=b.x-a.x,dy=b.y-a.y,t=Math.max(0,Math.min(1,((p.x-a.x)*dx+(p.y-a.y)*dy)/(dx*dx+dy*dy)));
 const x=a.x+t*dx,y=a.y+t*dy;return{x,y,distance:Math.hypot(p.x-x,p.y-y)};
}
function nearestPolygonBoundary(point:{x:number;y:number},vertices:Array<{x:number;y:number}>){
 let best={x:0,y:0,distance:Infinity};
 for(let i=0;i<vertices.length-1;i++){
  const a=vertices[i],b=vertices[i+1],dx=b.x-a.x,dy=b.y-a.y;
  const t=Math.max(0,Math.min(1,((point.x-a.x)*dx+(point.y-a.y)*dy)/(dx*dx+dy*dy)));
  const x=a.x+t*dx,y=a.y+t*dy,distance=Math.hypot(point.x-x,point.y-y);
  if(distance<best.distance)best={x,y,distance};
 }
 return best;
}
function segmentsIntersect(a:{x:number;y:number},b:{x:number;y:number},c:{x:number;y:number},d:{x:number;y:number}):boolean{
 const orient=(p:{x:number;y:number},q:{x:number;y:number},r:{x:number;y:number})=>(q.x-p.x)*(r.y-p.y)-(q.y-p.y)*(r.x-p.x);
 const onSegment=(p:{x:number;y:number},q:{x:number;y:number},r:{x:number;y:number})=>
  q.x>=Math.min(p.x,r.x)-1e-8&&q.x<=Math.max(p.x,r.x)+1e-8
  &&q.y>=Math.min(p.y,r.y)-1e-8&&q.y<=Math.max(p.y,r.y)+1e-8;
 const o1=orient(a,b,c),o2=orient(a,b,d),o3=orient(c,d,a),o4=orient(c,d,b);
 if(((o1>1e-8&&o2< -1e-8)||(o1< -1e-8&&o2>1e-8))
  &&((o3>1e-8&&o4< -1e-8)||(o3< -1e-8&&o4>1e-8)))return true;
 return (Math.abs(o1)<=1e-8&&onSegment(a,c,b))
  ||(Math.abs(o2)<=1e-8&&onSegment(a,d,b))
  ||(Math.abs(o3)<=1e-8&&onSegment(c,a,d))
  ||(Math.abs(o4)<=1e-8&&onSegment(c,b,d));
}
function segmentCrossesPolygon(a:{x:number;y:number},b:{x:number;y:number},vertices:Array<{x:number;y:number}>):boolean{
 for(let i=0;i<vertices.length-1;i++)if(segmentsIntersect(a,b,vertices[i],vertices[i+1]))return true;
 return false;
}
function pointInsidePolygon(point:{x:number;y:number},vertices:Array<{x:number;y:number}>):boolean{
 let inside=false;
 for(let i=0,j=vertices.length-2;i<vertices.length-1;j=i++){
  const a=vertices[i],b=vertices[j];
  if(((a.y>point.y)!==(b.y>point.y))&&(point.x<(b.x-a.x)*(point.y-a.y)/(b.y-a.y)+a.x))inside=!inside;
 }
 return inside;
}
function validateCollisionInput(current: BodyPosition, proposed: BodyPosition, nearby: NearbyBody[], selfId: string, obstacles: StaticCollisionObstacle[], polygons: StaticCollisionPolygon[], walls: StaticCollisionWall[]): void {
  if (!isValidPosition(current) || !isValidPosition(proposed)
    || typeof selfId !== "string" || selfId.length < 1 || selfId.length > 128
    || !Array.isArray(nearby) || nearby.length > MAX_NEARBY_BODIES) {
    throw new Error("invalid_collision_input");
  }
  if (!Array.isArray(obstacles) || obstacles.length > 512) throw new Error("invalid_collision_input");
  const obstacleIds = new Set<string>();
  for (const obstacle of obstacles) {
    if (!obstacle || typeof obstacle.id !== "string" || obstacle.id.length < 1 || obstacle.id.length > 128
      || obstacleIds.has(obstacle.id) || !isValidPosition(obstacle.position)
      || !Number.isFinite(obstacle.radius) || obstacle.radius <= 0 || obstacle.radius > 100
      || !Number.isFinite(obstacle.minZ) || !Number.isFinite(obstacle.maxZ)
      || obstacle.minZ >= obstacle.maxZ || obstacle.minZ < -MAX_ABS_WORLD_COORDINATE
      || obstacle.maxZ > MAX_ABS_WORLD_COORDINATE) throw new Error("invalid_collision_input");
    obstacleIds.add(obstacle.id);
  }
  if (!Array.isArray(polygons) || polygons.length > 256) throw new Error("invalid_collision_input");
  const polygonIds = new Set<string>();
  for (const polygon of polygons) {
    if (!polygon || typeof polygon.id !== "string" || polygon.id.length < 1 || polygon.id.length > 128
      || obstacleIds.has(polygon.id) || polygonIds.has(polygon.id)
      || !Array.isArray(polygon.vertices) || polygon.vertices.length < 4 || polygon.vertices.length > 129
      || !Number.isFinite(polygon.minZ) || !Number.isFinite(polygon.maxZ)
      || polygon.minZ >= polygon.maxZ || polygon.minZ < -MAX_ABS_WORLD_COORDINATE
      || polygon.maxZ > MAX_ABS_WORLD_COORDINATE) throw new Error("invalid_collision_input");
    polygonIds.add(polygon.id);
    const vertexCount=polygon.vertices.length-1;
    if (polygon.vertices[0].x!==polygon.vertices[vertexCount].x
      || polygon.vertices[0].y!==polygon.vertices[vertexCount].y) throw new Error("invalid_collision_input");
    let sign = 0;
    for (let i=0;i<vertexCount;i++) {
      const point=polygon.vertices[i], next=polygon.vertices[(i+1)%vertexCount];
      const previous=polygon.vertices[(i+vertexCount-1)%vertexCount];
      if (!point || !Number.isFinite(point.x) || !Number.isFinite(point.y)
        || Math.abs(point.x)>MAX_ABS_WORLD_COORDINATE || Math.abs(point.y)>MAX_ABS_WORLD_COORDINATE
        || Math.hypot(next.x-point.x,next.y-point.y)<1e-6) throw new Error("invalid_collision_input");
      const cross=(point.x-previous.x)*(next.y-point.y)-(point.y-previous.y)*(next.x-point.x);
      if (Math.abs(cross)>1e-8) {
        const currentSign=Math.sign(cross);
        if (sign!==0 && currentSign!==sign) throw new Error("invalid_collision_input");
        sign=currentSign;
      }
    }
    if (sign===0) throw new Error("invalid_collision_input");
  }
  if(!Array.isArray(walls)||walls.length>256)throw new Error('invalid_collision_input');
  const wallIds=new Set<string>();
  for(const wall of walls){
   if(!wall||typeof wall.id!=='string'||wall.id.length<1||wall.id.length>128||wallIds.has(wall.id)||obstacleIds.has(wall.id)||polygonIds.has(wall.id)
    ||!wall.start||!wall.end||![wall.start.x,wall.start.y,wall.end.x,wall.end.y,wall.thickness,wall.minZ,wall.maxZ].every(Number.isFinite)
    ||Math.hypot(wall.end.x-wall.start.x,wall.end.y-wall.start.y)<0.1||wall.thickness<0.02||wall.thickness>2||wall.minZ>=wall.maxZ
    ||!Array.isArray(wall.openings)||wall.openings.length>32)throw new Error('invalid_collision_input');
   wallIds.add(wall.id);let last=0;
   for(const opening of wall.openings){if(!opening||!Number.isFinite(opening.start)||!Number.isFinite(opening.end)||opening.start<last||opening.start<0||opening.end>1||opening.start>=opening.end||(opening.state!=='open'&&opening.state!=='closed'))throw new Error('invalid_collision_input');last=opening.end;}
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
  obstacles: StaticCollisionObstacle[] = [],
  polygons: StaticCollisionPolygon[] = [],
  walls: StaticCollisionWall[] = [],
): CollisionResolution {
  validateCollisionInput(current, proposed, nearby, selfId, obstacles, polygons, walls);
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
    for (const obstacle of obstacles) {
      if (position.z >= obstacle.maxZ || position.z + BODY_HEIGHT_METERS <= obstacle.minZ) continue;
      const dx = position.x - obstacle.position.x;
      const dy = position.y - obstacle.position.y;
      const distance = Math.hypot(dx, dy);
      const minimum = BODY_RADIUS_METERS + obstacle.radius;
      if (distance >= minimum + SEPARATION_EPSILON_METERS) continue;
      // Preserve the side occupied at the start of the movement; otherwise a
      // large step could resolve on the far side and effectively tunnel through.
      const startX = current.x - obstacle.position.x;
      const startY = current.y - obstacle.position.y;
      const startLength = Math.hypot(startX, startY);
      const useStartSide = startLength >= minimum + SEPARATION_EPSILON_METERS;
      const nx = useStartSide ? startX / startLength : distance > 1e-6 ? dx / distance : 1;
      const ny = useStartSide ? startY / startLength : distance > 1e-6 ? dy / distance : 0;
      position = { ...position, x: obstacle.position.x + nx * (minimum + SEPARATION_EPSILON_METERS),
        y: obstacle.position.y + ny * (minimum + SEPARATION_EPSILON_METERS) };
      changed = true;
    }
    for (const polygon of polygons) {
      if (position.z >= polygon.maxZ || position.z + BODY_HEIGHT_METERS <= polygon.minZ) continue;
      const nearest=nearestPolygonBoundary(position,polygon.vertices);
      const inside=pointInsidePolygon(position,polygon.vertices);
      const crossed=!pointInsidePolygon(current,polygon.vertices)
        && segmentCrossesPolygon(current,proposed,polygon.vertices);
      if (!inside && !crossed && nearest.distance >= BODY_RADIUS_METERS + SEPARATION_EPSILON_METERS) continue;
      const startNearest=nearestPolygonBoundary(current,polygon.vertices);
      const boundary=crossed&&!inside?startNearest:nearest;
      let nx=position.x-boundary.x,ny=position.y-boundary.y,length=Math.hypot(nx,ny);
      if (crossed&&!inside || (inside && pointInsidePolygon(current,polygon.vertices)===false)) {
        nx=current.x-boundary.x;ny=current.y-boundary.y;length=Math.hypot(nx,ny);
      } else if (inside) {
        const cx=polygon.vertices.slice(0,-1).reduce((sum,p)=>sum+p.x,0)/(polygon.vertices.length-1);
        const cy=polygon.vertices.slice(0,-1).reduce((sum,p)=>sum+p.y,0)/(polygon.vertices.length-1);
        nx=boundary.x-cx;ny=boundary.y-cy;length=Math.hypot(nx,ny);
      }
      if (length<1e-6) {
        const cx=polygon.vertices.slice(0,-1).reduce((sum,p)=>sum+p.x,0)/(polygon.vertices.length-1);
        const cy=polygon.vertices.slice(0,-1).reduce((sum,p)=>sum+p.y,0)/(polygon.vertices.length-1);
        nx=boundary.x-cx;ny=boundary.y-cy;length=Math.hypot(nx,ny)||1;
      }
      position={...position,x:boundary.x+nx/length*(BODY_RADIUS_METERS+SEPARATION_EPSILON_METERS),
        y:boundary.y+ny/length*(BODY_RADIUS_METERS+SEPARATION_EPSILON_METERS)};
      changed=true;
    }
    for(const wall of walls){
     if(position.z>=wall.maxZ||position.z+BODY_HEIGHT_METERS<=wall.minZ)continue;
     const radius=BODY_RADIUS_METERS+wall.thickness/2;
     for(const [a,b] of wallSolidSegments(wall)){
      const nearest=nearestWallPoint(position,a,b),crossed=segmentsIntersect(current,proposed,a,b);
      if(!crossed&&nearest.distance>=radius+SEPARATION_EPSILON_METERS)continue;
      const start=nearestWallPoint(current,a,b),boundary=crossed&&start.distance>radius?start:nearest;
      let nx=position.x-boundary.x,ny=position.y-boundary.y,length=Math.hypot(nx,ny);
      if(crossed&&start.distance>radius){nx=current.x-boundary.x;ny=current.y-boundary.y;length=Math.hypot(nx,ny);}
      if(length<1e-6){nx=-(b.y-a.y);ny=b.x-a.x;length=Math.hypot(nx,ny)||1;}
      position={...position,x:boundary.x+nx/length*(radius+SEPARATION_EPSILON_METERS),y:boundary.y+ny/length*(radius+SEPARATION_EPSILON_METERS)};changed=true;
     }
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
  for (const obstacle of obstacles) {
    if (position.z >= obstacle.maxZ || position.z + BODY_HEIGHT_METERS <= obstacle.minZ) continue;
    if (Math.hypot(position.x - obstacle.position.x, position.y - obstacle.position.y)
      < BODY_RADIUS_METERS + obstacle.radius + SEPARATION_EPSILON_METERS - 1e-6) {
      throw new Error("collision_resolution_incomplete");
    }
  }
  for (const polygon of polygons) {
    if (position.z >= polygon.maxZ || position.z + BODY_HEIGHT_METERS <= polygon.minZ) continue;
    const nearest=nearestPolygonBoundary(position,polygon.vertices);
    if (pointInsidePolygon(position,polygon.vertices) || nearest.distance < BODY_RADIUS_METERS + SEPARATION_EPSILON_METERS - 1e-6)
      throw new Error("collision_resolution_incomplete");
  }
  for(const wall of walls){if(position.z>=wall.maxZ||position.z+BODY_HEIGHT_METERS<=wall.minZ)continue;const radius=BODY_RADIUS_METERS+wall.thickness/2;
   for(const [a,b] of wallSolidSegments(wall))if(nearestWallPoint(position,a,b).distance<radius+SEPARATION_EPSILON_METERS-1e-6)throw new Error('collision_resolution_incomplete');}
  // Resolve transferred motion as a deterministic, bounded push chain.
  const displacements: BodyDisplacement[] = [];
  const movement = { x: proposed.x - current.x, y: proposed.y - current.y };
  const working = new Map(ordered.map((body) => [body.id, { ...body.position }]));
  const initial = new Map(ordered.map((body) => [body.id, { ...body.position }]));
  const maxPushPerBody = 0.12;
  const maxChainBodies = 16;
  const maxChainDepth = 8;
  const tryPush = (
    bodyId: string,
    dx: number,
    dy: number,
    depth: number,
    chain: Set<string>,
    staged: Map<string, BodyPosition>,
  ): boolean => {
    if (depth > maxChainDepth || chain.has(bodyId)) return false;
    const body = ordered.find((candidate) => candidate.id === bodyId);
    const from = staged.get(bodyId);
    if (!body || !from) return false;
    const nextChain = new Set(chain);
    nextChain.add(bodyId);
    const destination = { x: from.x + dx, y: from.y + dy, z: from.z };
    if (Math.hypot(destination.x - initial.get(bodyId)!.x, destination.y - initial.get(bodyId)!.y) > maxPushPerBody + 1e-6) return false;
    const blockedByStaticObstacle = obstacles.some((obstacle) => {
      if (destination.z >= obstacle.maxZ || destination.z + BODY_HEIGHT_METERS <= obstacle.minZ) return false;
      return Math.hypot(destination.x - obstacle.position.x, destination.y - obstacle.position.y)
        < BODY_RADIUS_METERS + obstacle.radius + SEPARATION_EPSILON_METERS;
    });
    if (blockedByStaticObstacle) return false;
    if (polygons.some((polygon) => {
      if (destination.z >= polygon.maxZ || destination.z + BODY_HEIGHT_METERS <= polygon.minZ) return false;
      const nearest=nearestPolygonBoundary(destination,polygon.vertices);
      return pointInsidePolygon(destination,polygon.vertices)
        || nearest.distance < BODY_RADIUS_METERS + SEPARATION_EPSILON_METERS;
    })) return false;
    if(walls.some(wall=>{if(destination.z>=wall.maxZ||destination.z+BODY_HEIGHT_METERS<=wall.minZ)return false;const radius=BODY_RADIUS_METERS+wall.thickness/2;return wallSolidSegments(wall).some(([a,b])=>nearestWallPoint(destination,a,b).distance<radius+SEPARATION_EPSILON_METERS);}))return false;
    const blockers = ordered.filter((other) => {
      if (other.id === bodyId) return false;
      const otherPosition = staged.get(other.id)!;
      return Math.abs(destination.z - otherPosition.z) < BODY_HEIGHT_METERS
        && Math.hypot(destination.x - otherPosition.x, destination.y - otherPosition.y)
          < BODY_RADIUS_METERS * 2 + SEPARATION_EPSILON_METERS;
    }).sort((a, b) => a.id.localeCompare(b.id));
    if (blockers.length > 0) {
      if (depth >= maxChainDepth || nextChain.size >= maxChainBodies) return false;
      const length = Math.hypot(dx, dy);
      if (length < 1e-8) return false;
      const nx = dx / length, ny = dy / length;
      for (const blocker of blockers) {
        const blockerPosition = staged.get(blocker.id)!;
        const distance = BODY_RADIUS_METERS * 2 + SEPARATION_EPSILON_METERS
          - Math.hypot(destination.x - blockerPosition.x, destination.y - blockerPosition.y);
        if (distance <= 0) continue;
        if (!tryPush(blocker.id, nx * distance, ny * distance, depth + 1, nextChain, staged)) return false;
      }
      const remaining = ordered.some((other) => {
        if (other.id === bodyId) return false;
        const otherPosition = staged.get(other.id)!;
        return Math.abs(destination.z - otherPosition.z) < BODY_HEIGHT_METERS
          && Math.hypot(destination.x - otherPosition.x, destination.y - otherPosition.y)
            < BODY_RADIUS_METERS * 2 + SEPARATION_EPSILON_METERS - 1e-6;
      });
      if (remaining) return false;
    }
    staged.set(bodyId, destination);
    return true;
  };
  for (const contact of contacts) {
    const body = ordered.find((candidate) => candidate.id === contact.otherMembershipId);
    if (!body || Math.abs(position.z - body.position.z) >= BODY_HEIGHT_METERS) continue;
    const approach = movement.x * contact.normal.x + movement.y * contact.normal.y;
    if (approach <= 0.02 || contact.penetration <= 0.04) continue;
    const distance = Math.min(maxPushPerBody, contact.penetration * 0.25, approach * 0.5);
    if (distance < 0.015) continue;
    const staged = new Map([...working].map(([id, value]) => [id, { ...value }]));
    const before = new Map([...staged].map(([id, value]) => [id, { ...value }]));
    if (!tryPush(body.id, -contact.normal.x * distance, -contact.normal.y * distance, 0, new Set(), staged)) continue;
    for (const candidate of ordered) {
      const from = before.get(candidate.id)!;
      const to = staged.get(candidate.id)!;
      const moved = Math.hypot(to.x - from.x, to.y - from.y);
      if (moved > 1e-6) {
        working.set(candidate.id, to);
        const original = initial.get(candidate.id)!;
        const total = Math.hypot(to.x - original.x, to.y - original.y);
        if (total > maxPushPerBody + 1e-6) throw new Error("collision_push_limit_exceeded");
        const existing = displacements.find((item) => item.otherMembershipId === candidate.id);
        if (existing) {
          existing.to = { ...to };
          existing.distance = total;
        } else {
          displacements.push({ otherMembershipId: candidate.id, from: { ...original }, to: { ...to }, distance: total });
        }
      }
    }
  }
  const movedIds = new Set(displacements.map((item) => item.otherMembershipId));
  for (const id of movedIds) {
    const finalPosition = working.get(id)!;
    if (Math.abs(position.z - finalPosition.z) < BODY_HEIGHT_METERS
      && Math.hypot(position.x - finalPosition.x, position.y - finalPosition.y)
        < BODY_RADIUS_METERS * 2 + SEPARATION_EPSILON_METERS - 1e-6) {
      throw new Error("collision_resolution_incomplete");
    }
    for (const other of ordered) {
      if (other.id === id || !movedIds.has(other.id)) continue;
      const otherPosition = working.get(other.id)!;
      if (Math.abs(finalPosition.z - otherPosition.z) < BODY_HEIGHT_METERS
        && Math.hypot(finalPosition.x - otherPosition.x, finalPosition.y - otherPosition.y)
          < BODY_RADIUS_METERS * 2 + SEPARATION_EPSILON_METERS - 1e-6) {
        throw new Error("collision_resolution_incomplete");
      }
    }
  }
  return { position, contacts, displacements };
}
