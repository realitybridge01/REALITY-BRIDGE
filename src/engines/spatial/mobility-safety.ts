export type MobilityMotion="stationary"|"walking"|"running"|"vehicle"|"unknown";
export type SafetyTier="safe"|"caution"|"restricted"|"degraded";
export interface MobilitySafetyInput {
 mode:"remote"|"physical"|"spectator";
 motion:MobilityMotion;
 accuracyM:number|null;
 sampleAgeMs:number;
 inRestrictedZone:boolean;
 inCautionZone:boolean;
}
export interface MobilitySafetyDecision {
 tier:SafetyTier;
 motion:MobilityMotion;
 interaction:"normal"|"low_distraction"|"suspend_screen";
 movement:"allow"|"pause"|"stop";
 reasons:string[];
}
export function evaluateMobilitySafety(input:MobilitySafetyInput):MobilitySafetyDecision {
 if(input.mode!=="physical")return{tier:"safe",motion:input.motion,interaction:"normal",movement:"allow",reasons:[]};
 const reasons:string[]=[];
 if(input.inRestrictedZone)reasons.push("restricted_geofence");
 if(input.sampleAgeMs>15000||input.sampleAgeMs< -5000)reasons.push("gps_stale");
 if(input.accuracyM===null||!Number.isFinite(input.accuracyM)||input.accuracyM>25)reasons.push("gps_accuracy_degraded");
 if(input.motion==="vehicle")reasons.push("vehicle_motion_reported");
 if(input.inRestrictedZone)return{tier:"restricted",motion:input.motion,interaction:"suspend_screen",movement:"stop",reasons};
 if(reasons.includes("gps_stale")||reasons.includes("gps_accuracy_degraded")||reasons.includes("vehicle_motion_reported"))
  return{tier:"degraded",motion:input.motion,interaction:"suspend_screen",movement:"pause",reasons};
 if(input.inCautionZone){reasons.push("caution_geofence");return{tier:"caution",motion:input.motion,interaction:"low_distraction",movement:"allow",reasons};}
 if(input.motion==="walking"||input.motion==="running"){reasons.push("pedestrian_motion");return{tier:"caution",motion:input.motion,interaction:"low_distraction",movement:"allow",reasons};}
 if(input.motion==="unknown"){reasons.push("motion_unclassified");return{tier:"caution",motion:input.motion,interaction:"low_distraction",movement:"allow",reasons};}
 return{tier:"safe",motion:input.motion,interaction:"normal",movement:"allow",reasons};
}
