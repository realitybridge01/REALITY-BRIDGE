export type SensorPlatform="android"|"ios";
export type SensorActivity="stationary"|"walking"|"running"|"vehicle"|"unknown";
export interface MobilitySensorObservation {platform:SensorPlatform;activity:SensorActivity;confidence:number;sampledAt:string;}
export function validateMobilitySensorObservation(value:unknown):{valid:true;value:MobilitySensorObservation}|{valid:false;errors:string[]} {
 const errors:string[]=[];
 if(!value||typeof value!=="object"||Array.isArray(value))return{valid:false,errors:["object_required"]};
 const x=value as Record<string,unknown>;
 if(x.platform!=="android"&&x.platform!=="ios")errors.push("platform_invalid");
 if(!["stationary","walking","running","vehicle","unknown"].includes(String(x.activity)))errors.push("activity_invalid");
 if(!Number.isInteger(x.confidence)||Number(x.confidence)<0||Number(x.confidence)>100)errors.push("confidence_invalid");
 if(typeof x.sampledAt!=="string"||!Number.isFinite(Date.parse(x.sampledAt)))errors.push("sampled_at_invalid");
 else {const age=Date.now()-Date.parse(x.sampledAt);if(age>120000||age< -5000)errors.push("sample_out_of_window");}
 if(errors.length)return{valid:false,errors};
 return{valid:true,value:{platform:x.platform as SensorPlatform,activity:x.activity as SensorActivity,confidence:x.confidence as number,sampledAt:x.sampledAt as string}};
}
