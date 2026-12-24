export const FACE_PRESENTATION_STYLES = ["masculine", "feminine", "neutral"] as const;
export type FacePresentationStyle = (typeof FACE_PRESENTATION_STYLES)[number];
export const FACE_RECONSTRUCTION_STATUSES = ["queued", "processing", "review_required", "completed", "failed", "cancelled", "source_deleted"] as const;
export type FaceReconstructionStatus = (typeof FACE_RECONSTRUCTION_STATUSES)[number];
export interface FaceReconstructionRequest { avatarId:string; identityId:string; presentationStyle:FacePresentationStyle; sourceMimeType:"image/jpeg"|"image/png"|"image/webp"; sourceSha256:string; sourceBytes:number; sourceStorageKey:string; consentVersion:string; consentedAt:string; }
export interface FaceReconstructionRecord { id:string; avatarId:string; identityId:string; presentationStyle:FacePresentationStyle; status:FaceReconstructionStatus; sourceMimeType:string; sourceBytes:number; consentedAt:string; sourceDeleteAfter:string; sourceDeletedAt:string|null; resultAssetManifest:Record<string,unknown>; }
export const FACE_SOURCE_MAX_BYTES = 10 * 1024 * 1024;
export const FACE_SOURCE_ALLOWED_MIME_TYPES = ["image/jpeg", "image/png", "image/webp"] as const;
export const FACE_RECONSTRUCTION_CONSENT_VERSION = "2026-12-v1";