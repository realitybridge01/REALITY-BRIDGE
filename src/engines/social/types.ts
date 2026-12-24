export type SocialRelationshipAction = "request" | "accept" | "reject" | "block" | "unblock";
export interface SocialMessageInput { body: string; }
export function validateSocialMessage(value: unknown): { valid: true; value: SocialMessageInput } | { valid: false; errors: string[] } {
 const errors:string[]=[];
 if(!value||typeof value!=="object"||Array.isArray(value))return{valid:false,errors:["object_required"]};
 const body=(value as Record<string,unknown>).body;
 if(typeof body!=="string"||body.trim().length<1||body.trim().length>4000)errors.push("body_length_invalid");
 return errors.length?{valid:false,errors}:{valid:true,value:{body:(body as string).trim()}};
}
export function validateSocialGroup(value: unknown): { valid: true; value: {name:string;description:string;visibility:"private"|"public"} } | { valid:false;errors:string[] } {
 const errors:string[]=[];
 if(!value||typeof value!=="object"||Array.isArray(value))return{valid:false,errors:["object_required"]};
 const x=value as Record<string,unknown>;
 if(typeof x.name!=="string"||x.name.trim().length<1||x.name.trim().length>80)errors.push("name_invalid");
 if(x.description!==undefined&&(typeof x.description!=="string"||x.description.length>500))errors.push("description_invalid");
 if(x.visibility!==undefined&&x.visibility!=="private"&&x.visibility!=="public")errors.push("visibility_invalid");
 return errors.length?{valid:false,errors}:{valid:true,value:{name:(x.name as string).trim(),description:typeof x.description==="string"?x.description:"",visibility:x.visibility==="public"?"public":"private"}};
}
export function validateSocialPrivacy(value: unknown): { valid:true;value:{presenceVisibility:"public"|"friends"|"private";allowFriendRequests:boolean;allowDirectMessages:"everyone"|"friends"|"nobody"} } | {valid:false;errors:string[]} {
 if(!value||typeof value!=="object"||Array.isArray(value))return{valid:false,errors:["object_required"]};
 const x=value as Record<string,unknown>,errors:string[]=[];
 if(x.presenceVisibility!=="public"&&x.presenceVisibility!=="friends"&&x.presenceVisibility!=="private")errors.push("presence_visibility_invalid");
 if(typeof x.allowFriendRequests!=="boolean")errors.push("friend_request_policy_invalid");
 if(x.allowDirectMessages!=="everyone"&&x.allowDirectMessages!=="friends"&&x.allowDirectMessages!=="nobody")errors.push("direct_message_policy_invalid");
 return errors.length?{valid:false,errors}:{valid:true,value:{presenceVisibility:x.presenceVisibility as "public"|"friends"|"private",allowFriendRequests:x.allowFriendRequests as boolean,allowDirectMessages:x.allowDirectMessages as "everyone"|"friends"|"nobody"}};
}