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


export interface HandSupportAnchorPoint {x:number;z:number}
export interface HandSupportAnchors {
  left:{elbow:HandSupportAnchorPoint;wrist:HandSupportAnchorPoint};
  right:{elbow:HandSupportAnchorPoint;wrist:HandSupportAnchorPoint};
  feet?:{left:HandSupportAnchorPoint;right:HandSupportAnchorPoint};
}
export function validateHandSupportAnchors(value:unknown):HandSupportAnchors|null {
  if(!value||typeof value!=="object")return null;
  const root=value as Record<string,unknown>;
  const point=(value:unknown):HandSupportAnchorPoint|null=>{
    if(!value||typeof value!=="object")return null;
    const p=value as Record<string,unknown>,x=p.x,z=p.z;
    if(typeof x!=="number"||typeof z!=="number"||!Number.isFinite(x)||!Number.isFinite(z)||Math.abs(x)>1_000_000||Math.abs(z)>1_000_000)return null;
    return {x,z};
  };
  const side=(value:unknown)=>{
    if(!value||typeof value!=="object")return null;
    const p=value as Record<string,unknown>,elbow=point(p.elbow),wrist=point(p.wrist);
    return elbow&&wrist?{elbow,wrist}:null;
  };
  const left=side(root.left),right=side(root.right);
  const feetValue=root.feet as Record<string,unknown>|undefined;
  const foot=(value:unknown):HandSupportAnchorPoint|null=>point(value);
  const feet=feetValue&&typeof feetValue==="object"?{left:foot(feetValue.left),right:foot(feetValue.right)}:null;
  return left&&right?{left,right,...(feet?.left&&feet.right?{feet:{left:feet.left,right:feet.right}}:{})}:null;
}

export interface JointPoint3D {x:number;y:number;z:number}
export function constrainTwoBoneTarget(root:JointPoint3D,target:JointPoint3D,upperLength:number,lowerLength:number,floorY=0.105):JointPoint3D {
  const values=[root.x,root.y,root.z,target.x,target.y,target.z,upperLength,lowerLength,floorY];
  if(!values.every(Number.isFinite)||upperLength<=0||lowerLength<=0||floorY<0)throw new Error("invalid_two_bone_constraint_input");
  const constrained={x:target.x,y:Math.max(floorY,target.y),z:target.z};
  let dx=constrained.x-root.x,dy=constrained.y-root.y,dz=constrained.z-root.z;
  let distance=Math.hypot(dx,dy,dz);
  const minimum=Math.abs(upperLength-lowerLength)+0.001,maximum=upperLength+lowerLength-0.001;
  if(distance<1e-6){dx=0;dy=-1;dz=0;distance=1;}
  const bounded=Math.max(minimum,Math.min(maximum,distance));
  const scale=bounded/distance;
  return {x:root.x+dx*scale,y:Math.max(floorY,root.y+dy*scale),z:root.z+dz*scale};
}

export interface ArticulatedBodyPose {
  torsoPitch: number;
  torsoRoll: number;
  headPitch: number;
  leftArmRaise: number;
  rightArmRaise: number;
  leftElbowFlex: number;
  rightElbowFlex: number;
  leftKneeFlex: number;
  rightKneeFlex: number;
  rootDrop: number;
  handSupport: number;
  handReach: number;
  leftHandLoad: number;
  rightHandLoad: number;
  leftLegLoad: number;
  rightLegLoad: number;
  footContactWeight: number;
  supportShiftX: number;
  handAnchors: {left:{elbow:{x:number;z:number};wrist:{x:number;z:number}};right:{elbow:{x:number;z:number};wrist:{x:number;z:number}};feet?:{left:{x:number;z:number};right:{x:number;z:number}}} | null;
}

export interface ArticulatedBodyPoseInput {
  state: "standing" | "staggering" | "fallen" | "recovering";
  balance: number;
  impulseWorld: Vector2;
  yawRadians: number;
  rootPosition?: {x:number;y:number};
  handAnchors?: unknown;
}

/** Server-owned bounded pose targets. Angles are radians; rootDrop is meters. */
export function buildArticulatedBodyPose(input: ArticulatedBodyPoseInput): ArticulatedBodyPose {
  if (!Number.isFinite(input.yawRadians) || !Number.isFinite(input.balance)
    || input.balance < 0 || input.balance > 1 || !finiteImpulse(input.impulseWorld)) {
    throw new Error("invalid_articulated_pose_input");
  }
  const c = Math.cos(input.yawRadians), s = Math.sin(input.yawRadians);
  const localX = input.impulseWorld.x * c + input.impulseWorld.y * s;
  const localY = -input.impulseWorld.x * s + input.impulseWorld.y * c;
  const magnitude = Math.min(1, Math.hypot(localX, localY) / 35);
  const side = Math.abs(localX) > 0.01 ? Math.sign(localX) : 1;
  const forward = Math.abs(localY) > 0.01 ? Math.sign(localY) : 1;
  const pose: ArticulatedBodyPose = input.state === "fallen" ? {
    torsoPitch: -forward * (0.72 + magnitude * 0.28),
    torsoRoll: side * (0.18 + magnitude * 0.22),
    headPitch: forward * 0.38,
    leftArmRaise: 0.72 + Math.max(0, side) * 0.22,
    rightArmRaise: 0.72 + Math.max(0, -side) * 0.22,
    leftElbowFlex: 0.78,
    rightElbowFlex: 0.78,
    leftKneeFlex: 1.05,
    rightKneeFlex: 1.05,
    rootDrop: 0.62,
    handSupport: 1,
    handReach: forward * 0.34,
    leftHandLoad: Math.max(0.25,Math.min(0.85,0.5+side*0.18)),
    rightHandLoad: Math.max(0.25,Math.min(0.85,0.5-side*0.18)),
    leftLegLoad: 0.18,
    rightLegLoad: 0.18,
    footContactWeight: 0.22,
    supportShiftX: side*0.045,
  } : input.state === "recovering" ? {
    torsoPitch: -forward * 0.32,
    torsoRoll: side * 0.08,
    headPitch: 0.12,
    leftArmRaise: 0.42,
    rightArmRaise: 0.42,
    leftElbowFlex: 0.58,
    rightElbowFlex: 0.58,
    leftKneeFlex: 0.72,
    rightKneeFlex: 0.72,
    rootDrop: 0.24,
    handSupport: 0.56,
    handReach: forward * 0.34,
    leftHandLoad: Math.max(0.08,Math.min(0.55,0.28+side*0.12)),
    rightHandLoad: Math.max(0.08,Math.min(0.55,0.28-side*0.12)),
    leftLegLoad: 0.72,
    rightLegLoad: 0.72,
    footContactWeight: 0.88,
    supportShiftX: side*0.025,
  } : input.state === "staggering" ? {
    torsoPitch: -forward * (0.12 + magnitude * 0.24),
    torsoRoll: side * (0.08 + magnitude * 0.14),
    headPitch: forward * 0.12,
    leftArmRaise: 0.18 + Math.max(0, side) * 0.22,
    rightArmRaise: 0.18 + Math.max(0, -side) * 0.22,
    leftElbowFlex: 0.34,
    rightElbowFlex: 0.34,
    leftKneeFlex: 0.22,
    rightKneeFlex: 0.22,
    rootDrop: 0.06,
    handSupport: 0,
    handReach: 0,
    leftHandLoad: 0,
    rightHandLoad: 0,
    leftLegLoad: 0,
    rightLegLoad: 0,
    footContactWeight: 0,
    supportShiftX: 0,
  } : {
    torsoPitch: 0, torsoRoll: 0, headPitch: 0,
    leftArmRaise: 0, rightArmRaise: 0,
    leftElbowFlex: 0.08, rightElbowFlex: 0.08,
    leftKneeFlex: 0, rightKneeFlex: 0, rootDrop: 0,
    handSupport: 0,
    handReach: 0,
    leftHandLoad: 0,
    rightHandLoad: 0,
    leftLegLoad: 1,
    rightLegLoad: 1,
    footContactWeight: 0,
    supportShiftX: 0,
  };
  const scale = input.state === "standing" ? 1 : Math.max(0.35, 1 - input.balance * 0.25);
  const generatedHandAnchors=(input.state==="fallen"||input.state==="recovering")&&input.rootPosition&&Number.isFinite(input.rootPosition.x)&&Number.isFinite(input.rootPosition.y)?(()=>{
    const reach=Math.max(-0.45,Math.min(0.45,pose.handReach)),c=Math.cos(input.yawRadians),s=Math.sin(input.yawRadians);
    const point=(localX:number,localZ:number)=>({x:input.rootPosition!.x+localX*c+localZ*s,z:input.rootPosition!.y-localX*s+localZ*c});
    return {left:{elbow:point(-0.39,reach*0.48),wrist:point(-0.43,reach)},right:{elbow:point(0.39,reach*0.48),wrist:point(0.43,reach)},feet:{left:point(-0.14,0.12),right:point(0.14,0.12)}};
  })():null;
  const suppliedHandAnchors=validateHandSupportAnchors(input.handAnchors);
  // Older persisted rows contain hand anchors only. Preserve those exact hand
  // targets while backfilling the missing feet from the current authoritative root.
  const resolvedHandAnchors = input.state === "fallen" || input.state === "recovering"
    ? suppliedHandAnchors && generatedHandAnchors && !suppliedHandAnchors.feet
      ? { ...suppliedHandAnchors, feet: generatedHandAnchors.feet }
      : suppliedHandAnchors ?? generatedHandAnchors
    : null;
  return {
    torsoPitch: Math.max(-1.2, Math.min(1.2, pose.torsoPitch * scale)),
    torsoRoll: Math.max(-0.65, Math.min(0.65, pose.torsoRoll * scale)),
    headPitch: Math.max(-0.55, Math.min(0.55, pose.headPitch * scale)),
    leftArmRaise: Math.max(0, Math.min(1.35, pose.leftArmRaise * scale)),
    rightArmRaise: Math.max(0, Math.min(1.35, pose.rightArmRaise * scale)),
    leftElbowFlex: Math.max(0, Math.min(1.4, pose.leftElbowFlex)),
    rightElbowFlex: Math.max(0, Math.min(1.4, pose.rightElbowFlex)),
    leftKneeFlex: Math.max(0, Math.min(1.4, pose.leftKneeFlex)),
    rightKneeFlex: Math.max(0, Math.min(1.4, pose.rightKneeFlex)),
    rootDrop: Math.max(0, Math.min(0.7, pose.rootDrop)),
    handSupport: Math.max(0, Math.min(1, pose.handSupport)),
    handReach: Math.max(-0.45, Math.min(0.45, pose.handReach)),
    leftHandLoad: Math.max(0,Math.min(1,pose.leftHandLoad)),
    rightHandLoad: Math.max(0,Math.min(1,pose.rightHandLoad)),
    leftLegLoad: Math.max(0,Math.min(1,pose.leftLegLoad)),
    rightLegLoad: Math.max(0,Math.min(1,pose.rightLegLoad)),
    footContactWeight: Math.max(0,Math.min(1,pose.footContactWeight)),
    supportShiftX: Math.max(-0.12,Math.min(0.12,pose.supportShiftX)),
    handAnchors: resolvedHandAnchors,
  };
}
