export const WORLD_KINDS=["planetary","city","territory","private","experience"] as const;
export type WorldKind=(typeof WORLD_KINDS)[number];
export const WORLD_STATES=["draft","published","maintenance","archived"] as const;
export type WorldState=(typeof WORLD_STATES)[number];
export const REGION_KINDS=["continent","country","territory","region","zone","cell","district","landmark"] as const;
export type RegionKind=(typeof REGION_KINDS)[number];
export interface CreateWorldInput {worldKey:string;name:string;description?:string;worldKind:WorldKind;visibility?:"private"|"unlisted"|"public";coordinateSystem?:"local-meters"|"wgs84";spatialConfig?:Record<string,unknown>;simulationConfig?:Record<string,unknown>;}
export interface WorldRecord {id:string;worldKey:string;name:string;description:string;worldKind:WorldKind;lifecycleState:WorldState;visibility:string;coordinateSystem:string;spatialConfig:Record<string,unknown>;simulationConfig:Record<string,unknown>;ownerIdentityId:string;version:number;createdAt:string;updatedAt:string;publishedAt:string|null;}
export function validateCreateWorld(v:unknown):{valid:true;value:CreateWorldInput}|{valid:false;errors:string[]}{
 if(!v||typeof v!=="object"||Array.isArray(v))return{valid:false,errors:["input_must_be_object"]};
 const x=v as Record<string,unknown>,errors:string[]=[];
 if(typeof x.worldKey!=="string"||!/^[a-z0-9][a-z0-9_-]{2,63}$/.test(x.worldKey))errors.push("world_key_invalid");
 if(typeof x.name!=="string"||x.name.trim().length<1||x.name.trim().length>120)errors.push("name_invalid");
 if(!WORLD_KINDS.includes(x.worldKind as WorldKind))errors.push("world_kind_invalid");
 if(x.visibility!==undefined&&!["private","unlisted","public"].includes(String(x.visibility)))errors.push("visibility_invalid");
 if(x.coordinateSystem!==undefined&&!["local-meters","wgs84"].includes(String(x.coordinateSystem)))errors.push("coordinate_system_invalid");
 for(const k of ["spatialConfig","simulationConfig"])if(x[k]!==undefined&&(!x[k]||typeof x[k]!=="object"||Array.isArray(x[k])))errors.push(k+"_invalid");
 if(errors.length)return{valid:false,errors};
 return{valid:true,value:{worldKey:x.worldKey as string,name:(x.name as string).trim(),description:typeof x.description==="string"?x.description.slice(0,4000):"",worldKind:x.worldKind as WorldKind,visibility:(x.visibility as CreateWorldInput["visibility"])??"public",coordinateSystem:(x.coordinateSystem as CreateWorldInput["coordinateSystem"])??"local-meters",spatialConfig:(x.spatialConfig as Record<string,unknown>)??{},simulationConfig:(x.simulationConfig as Record<string,unknown>)??{}}};
}
