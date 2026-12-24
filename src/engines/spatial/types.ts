export const PRESENCE_MODES=["remote","physical","spectator"] as const;
export type PresenceMode=(typeof PRESENCE_MODES)[number];
export const MOTION_STATES=["stationary","walking","running","vehicle","unknown"] as const;
export type MotionState=(typeof MOTION_STATES)[number];
export interface SpatialUpdateInput {
 mode:PresenceMode;
 expectedSequence:number;
 position?:{x:number;y:number;z:number};
 gps?:{latitude:number;longitude:number;altitude?:number;accuracyM:number};
 rotation?:{x:number;y:number;z:number;w:number};
 motionState?:MotionState;
 observedAt:string;
}
export function validateSpatialUpdate(value:unknown):{valid:true;value:SpatialUpdateInput}|{valid:false;errors:string[]}{
 if(!value||typeof value!=="object"||Array.isArray(value))return{valid:false,errors:["input_must_be_object"]};
 const v=value as Record<string,unknown>,errors:string[]=[];
 if(!PRESENCE_MODES.includes(v.mode as PresenceMode))errors.push("presence_mode_invalid");
 if(!Number.isSafeInteger(v.expectedSequence)||Number(v.expectedSequence)<0)errors.push("expected_sequence_invalid");
 if(typeof v.observedAt!=="string"||!Number.isFinite(Date.parse(v.observedAt)))errors.push("observed_at_invalid");
 if(v.motionState!==undefined&&!MOTION_STATES.includes(v.motionState as MotionState))errors.push("motion_state_invalid");
 let position:SpatialUpdateInput["position"],gps:SpatialUpdateInput["gps"];
 if(v.mode==="remote"){
  if(!v.position||typeof v.position!=="object"||Array.isArray(v.position))errors.push("position_required");
  else{const p=v.position as Record<string,unknown>;if(![p.x,p.y,p.z].every(n=>typeof n==="number"&&Number.isFinite(n)))errors.push("position_invalid");
   else if(Math.max(Math.abs(p.x as number),Math.abs(p.y as number),Math.abs(p.z as number))>1000000)errors.push("position_out_of_bounds");
   else position={x:p.x as number,y:p.y as number,z:p.z as number};}
 }else if(v.mode==="physical"){
  if(!v.gps||typeof v.gps!=="object"||Array.isArray(v.gps))errors.push("gps_required");
  else{const g=v.gps as Record<string,unknown>;
   if(typeof g.latitude!=="number"||!Number.isFinite(g.latitude)||g.latitude< -90||g.latitude>90||
      typeof g.longitude!=="number"||!Number.isFinite(g.longitude)||g.longitude< -180||g.longitude>180||
      typeof g.accuracyM!=="number"||!Number.isFinite(g.accuracyM)||g.accuracyM<0||g.accuracyM>100)
     errors.push("gps_invalid");
   else{if(g.altitude!==undefined&&(typeof g.altitude!=="number"||!Number.isFinite(g.altitude)))errors.push("altitude_invalid");
    gps={latitude:g.latitude,longitude:g.longitude,accuracyM:g.accuracyM,...(typeof g.altitude==="number"?{altitude:g.altitude}:{})};}}
 }else if(v.mode==="spectator"&&v.position!==undefined)errors.push("spectator_cannot_move");
 let rotation:SpatialUpdateInput["rotation"];
 if(v.rotation!==undefined){
  if(!v.rotation||typeof v.rotation!=="object"||Array.isArray(v.rotation))errors.push("rotation_invalid");
  else{const r=v.rotation as Record<string,unknown>,a=[r.x,r.y,r.z,r.w];
   if(!a.every(n=>typeof n==="number"&&Number.isFinite(n)))errors.push("rotation_invalid");
   else{const norm=Math.hypot(...a as number[]);if(norm<0.000001||norm>1000)errors.push("rotation_invalid");
    else rotation={x:(r.x as number)/norm,y:(r.y as number)/norm,z:(r.z as number)/norm,w:(r.w as number)/norm};}}
 }
 if(errors.length)return{valid:false,errors};
 return{valid:true,value:{mode:v.mode as PresenceMode,expectedSequence:v.expectedSequence as number,
  ...(position?{position}:{}),...(gps?{gps}:{}),...(rotation?{rotation}:{}),
  motionState:(v.motionState as MotionState|undefined)??"unknown",observedAt:v.observedAt as string}};
}
export function gpsToLocalMeters(latitude:number,longitude:number,originLatitude:number,originLongitude:number):{x:number;y:number}{
 const radius=6378137,rad=Math.PI/180;
 return{x:(longitude-originLongitude)*rad*radius*Math.cos(originLatitude*rad),y:(latitude-originLatitude)*rad*radius};
}