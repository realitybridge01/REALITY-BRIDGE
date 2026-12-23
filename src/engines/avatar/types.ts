export const AVATAR_KINDS = ["humanoid", "creature", "abstract", "custom"] as const;
export type AvatarKind = (typeof AVATAR_KINDS)[number];
export const AVATAR_RIG_TYPES = ["humanoid", "quadruped", "none", "custom"] as const;
export type AvatarRigType = (typeof AVATAR_RIG_TYPES)[number];
export const AVATAR_STATES = ["draft", "active", "archived"] as const;
export type AvatarLifecycleState = (typeof AVATAR_STATES)[number];
export const AVATAR_VISIBILITIES = ["private", "unlisted", "public"] as const;
export type AvatarVisibility = (typeof AVATAR_VISIBILITIES)[number];

export interface CreateAvatarInput {
 identityId: string; avatarKey: string; displayName: string;
 avatarKind: AvatarKind; rigType: AvatarRigType; visibility?: AvatarVisibility;
 appearance?: Record<string, unknown>; assetManifest?: Record<string, unknown>; isDefault?: boolean;
}
export interface AvatarRecord {
 id: string; identityId: string; avatarKey: string; displayName: string;
 avatarKind: AvatarKind; rigType: AvatarRigType; lifecycleState: AvatarLifecycleState;
 visibility: AvatarVisibility; appearance: Record<string, unknown>;
 assetManifest: Record<string, unknown>; isDefault: boolean; version: number;
 createdAt: string; updatedAt: string; archivedAt: string | null;
}
export type AvatarValidationResult =
 | { valid: true; value: CreateAvatarInput }
 | { valid: false; errors: string[] };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const KEY = /^[a-zA-Z0-9_-]{3,64}$/;
function object(value: unknown): value is Record<string, unknown> {
 return value !== null && typeof value === "object" && !Array.isArray(value);
}
export function validateCreateAvatar(input: unknown): AvatarValidationResult {
 if (!object(input)) return { valid: false, errors: ["input_must_be_object"] };
 const errors: string[] = [];
 if (typeof input.identityId !== "string" || !UUID.test(input.identityId)) errors.push("identity_id_invalid");
 if (typeof input.avatarKey !== "string" || !KEY.test(input.avatarKey)) errors.push("avatar_key_invalid");
 if (typeof input.displayName !== "string" || input.displayName.trim().length < 1 || input.displayName.trim().length > 80) errors.push("display_name_invalid");
 if (!AVATAR_KINDS.includes(input.avatarKind as AvatarKind)) errors.push("avatar_kind_invalid");
 if (!AVATAR_RIG_TYPES.includes(input.rigType as AvatarRigType)) errors.push("rig_type_invalid");
 const visibility = input.visibility ?? "private";
 if (!AVATAR_VISIBILITIES.includes(visibility as AvatarVisibility)) errors.push("visibility_invalid");
 const appearance = input.appearance ?? {};
 const assetManifest = input.assetManifest ?? {};
 if (!object(appearance)) errors.push("appearance_must_be_object");
 if (!object(assetManifest)) errors.push("asset_manifest_must_be_object");
 if (input.isDefault !== undefined && typeof input.isDefault !== "boolean") errors.push("is_default_invalid");
 if (errors.length) return { valid: false, errors };
 return { valid: true, value: {
  identityId: input.identityId as string, avatarKey: input.avatarKey as string,
  displayName: (input.displayName as string).trim(), avatarKind: input.avatarKind as AvatarKind,
  rigType: input.rigType as AvatarRigType, visibility: visibility as AvatarVisibility,
  appearance: appearance as Record<string, unknown>, assetManifest: assetManifest as Record<string, unknown>,
  isDefault: input.isDefault === true,
 }};
}