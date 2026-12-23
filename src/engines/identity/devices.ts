export const DEVICE_PLATFORMS = ["web","android","ios","desktop","unknown"] as const;
export type DevicePlatform = typeof DEVICE_PLATFORMS[number];
export type DeviceTrustState = "unverified" | "trusted" | "blocked";
export interface RegisterDeviceInput { deviceLabel: string; platform: DevicePlatform }
export interface IdentityDevice {
 id:string; identityId:string; deviceLabel:string; platform:DevicePlatform;
 trustState:DeviceTrustState; firstSeenAt:string; lastSeenAt:string; revokedAt:string|null;
 activeSessionCount:number; currentSession:boolean;
}
export function validateRegisterDevice(input:unknown): {valid:true;value:RegisterDeviceInput}|{valid:false;errors:string[]} {
 if(!input||typeof input!=="object"||Array.isArray(input))return {valid:false,errors:["input_must_be_object"]};
 const data=input as Record<string,unknown>,errors:string[]=[];
 if(typeof data.deviceLabel!=="string"||!data.deviceLabel.trim()||data.deviceLabel.trim().length>120)errors.push("device_label_invalid");
 if(typeof data.platform!=="string"||!DEVICE_PLATFORMS.includes(data.platform as DevicePlatform))errors.push("device_platform_invalid");
 if(errors.length)return {valid:false,errors};
 return {valid:true,value:{deviceLabel:(data.deviceLabel as string).trim(),platform:data.platform as DevicePlatform}};
}
