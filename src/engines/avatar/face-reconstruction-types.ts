export const FACE_PRESENTATION_STYLES = ["masculine", "feminine", "neutral"] as const;
export type FacePresentationStyle = (typeof FACE_PRESENTATION_STYLES)[number];
export const FACE_RECONSTRUCTION_STATUSES = ["queued", "processing", "review_required", "completed", "failed", "cancelled", "source_deleted"] as const;
export type FaceReconstructionStatus = (typeof FACE_RECONSTRUCTION_STATUSES)[number];
export type FaceCaptureView = "front" | "three_quarter_left" | "three_quarter_right" | "profile_left" | "profile_right";
export type FaceCaptureExpression = "neutral" | "smiling" | "frowning" | "eyes_squinting";
export interface FaceCaptureShot { view:FaceCaptureView; expression:FaceCaptureExpression; storageKey:string; mimeType:"image/jpeg"|"image/png"|"image/webp"; sha256:string; bytes:number; }
export interface FaceCaptureSet { shots:FaceCaptureShot[]; capturedAt:string; }
export type FacialMarkKind = "freckle" | "mole" | "scar" | "birthmark" | "skin_spot" | "wrinkle" | "other";
export interface NormalizedFacePoint { x:number; y:number; region:string; }
export interface FacialMark { kind:FacialMarkKind; position:NormalizedFacePoint; width:number; height:number; colorHex?:string; texture:string; confidence:number; source:"reference_image"|"user_adjustment"; }
export interface EyeAppearance { irisColorHex:string; irisPattern?:string; leftEyeShape?:string; rightEyeShape?:string; eyelidShape?:string; eyebrowShape?:string; interocularDistance?:number; }
export interface SmileAppearance { mouthWidth?:number; leftRightAsymmetry?:number; upperLipShape?:string; lowerLipShape?:string; cheekLift?:number; eyeCrinkle?:number; toothVisibility?:number; signatureDescription?:string; }
export interface ExpressionDetail { expression:FaceCaptureExpression; dynamicLines:FacialMark[]; blendshapeWeights?:Record<string,number>; }
export interface SkinAppearance { baseToneHex:string; undertone?:"warm"|"cool"|"neutral"|"mixed"; roughness:number; poreDetail:number; fineLines:number; marks:FacialMark[]; }
export interface HairAppearance { colorHex:string; texture?:string; density?:number; hairline?:string; styleDescription?:string; }
export interface FaceGeometry { faceShape?:string; foreheadProportion?:number; cheekboneWidth?:number; jawWidth?:number; chinProjection?:number; noseProfile?:string; lipShape?:string; facialAsymmetry?:Record<string,number>; }
export interface FaceDetailProfile { schemaVersion:1; geometry:FaceGeometry; eyes:EyeAppearance; skin:SkinAppearance; hair?:HairAppearance; smile?:SmileAppearance; expressionDetails?:ExpressionDetail[]; presentationStyle:FacePresentationStyle; captureViews:FaceCaptureView[]; captureExpressions?:FaceCaptureExpression[]; reviewRequired:true; }
export interface FaceReconstructionRequest { avatarId:string; identityId:string; presentationStyle:FacePresentationStyle; sourceMimeType:"image/jpeg"|"image/png"|"image/webp"; sourceSha256:string; sourceBytes:number; sourceStorageKey:string; consentVersion:string; consentedAt:string; }
export interface FaceReconstructionRecord { id:string; avatarId:string; identityId:string; presentationStyle:FacePresentationStyle; status:FaceReconstructionStatus; sourceMimeType:string; sourceBytes:number; consentedAt:string; sourceDeleteAfter:string; sourceDeletedAt:string|null; resultAssetManifest:Record<string,unknown>; }
export const FACE_SOURCE_MAX_BYTES = 10 * 1024 * 1024;\nexport const FACE_CAPTURE_MAX_SHOTS = 7;\nexport const FACE_CAPTURE_SET_MAX_BYTES = 50 * 1024 * 1024;
export const FACE_SOURCE_ALLOWED_MIME_TYPES = ["image/jpeg", "image/png", "image/webp"] as const;
export const FACE_RECONSTRUCTION_CONSENT_VERSION = "2026-12-v1";
export const FACE_PROFILE_CONFIDENCE_MIN = 0;
export const FACE_PROFILE_CONFIDENCE_MAX = 1;