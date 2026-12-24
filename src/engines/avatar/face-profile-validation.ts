import type { FacePresentationStyle } from "./face-reconstruction-types.js";

export interface FaceAssetDescriptor {
  storageKey: string;
  sha256: string;
  contentType: string;
  bytes: number;
}
export interface ValidatedFaceProviderResult {
  profile: Record<string, unknown>;
  assets: Record<string, FaceAssetDescriptor>;
}

const MARK_KINDS = new Set(["freckle", "mole", "scar", "birthmark", "skin_spot", "wrinkle", "other"]);
const EXPRESSIONS = new Set(["neutral", "smiling", "frowning", "eyes_squinting"]);
const VIEWS = new Set(["front", "three_quarter_left", "three_quarter_right", "profile_left", "profile_right"]);
const REQUIRED_ASSETS: Record<string, Set<string>> = {
  headMesh: new Set(["model/gltf-binary", "model/gltf+json"]),
  baseColor: new Set(["image/png", "image/jpeg", "image/webp", "image/ktx2"]),
  normal: new Set(["image/png", "image/webp", "image/ktx2"]),
  roughness: new Set(["image/png", "image/webp", "image/ktx2"]),
  preview: new Set(["image/png", "image/jpeg", "image/webp"]),
};

function record(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}
function finite(value: unknown, min: number, max: number): value is number {
  return typeof value === "number" && Number.isFinite(value) && value >= min && value <= max;
}
function boundedText(value: unknown, max = 240): value is string {
  return typeof value === "string" && value.trim().length > 0 && value.length <= max;
}
function validateMarks(value: unknown, field: string): void {
  if (!Array.isArray(value) || value.length > 500) throw new Error(`face_provider_${field}_invalid`);
  for (const mark of value) {
    if (!record(mark) || typeof mark.kind !== "string" || !MARK_KINDS.has(mark.kind) ||
      !record(mark.position) || !finite(mark.position.x, 0, 1) || !finite(mark.position.y, 0, 1) ||
      !finite(mark.width, 0.0001, 1) || !finite(mark.height, 0.0001, 1) ||
      !finite(mark.confidence, 0, 1) || !boundedText(mark.texture, 120) ||
      (mark.colorHex !== undefined && (typeof mark.colorHex !== "string" || !/^#[0-9a-f]{6}$/i.test(mark.colorHex))) ||
      !["reference_image", "user_adjustment"].includes(String(mark.source))) {
      throw new Error(`face_provider_${field}_invalid`);
    }
  }
}
function validateProfile(profile: Record<string, unknown>, style: FacePresentationStyle): void {
  if (profile.schemaVersion !== 1 || profile.reviewRequired !== true || profile.presentationStyle !== style ||
      !record(profile.geometry) || !record(profile.eyes) || !record(profile.skin) ||
      (profile.hair !== undefined && !record(profile.hair)) || (profile.smile !== undefined && !record(profile.smile)) ||
      !Array.isArray(profile.captureViews) || !Array.isArray(profile.captureExpressions) ||
      profile.captureViews.length < 3 || profile.captureViews.some(v => typeof v !== "string" || !VIEWS.has(v)) ||
      profile.captureExpressions.length < 1 || profile.captureExpressions.some(v => typeof v !== "string" || !EXPRESSIONS.has(v))) {
    throw new Error("face_provider_profile_schema_invalid");
  }
  const geometry = profile.geometry, eyes = profile.eyes, skin = profile.skin;
  if (typeof eyes.irisColorHex !== "string" || !/^#[0-9a-f]{6}$/i.test(eyes.irisColorHex) ||
      typeof skin.baseToneHex !== "string" || !/^#[0-9a-f]{6}$/i.test(skin.baseToneHex) ||
      !finite(skin.roughness, 0, 1) || !finite(skin.poreDetail, 0, 1) || !finite(skin.fineLines, 0, 1)) {
    throw new Error("face_provider_profile_materials_invalid");
  }
  for (const key of ["foreheadProportion", "cheekboneWidth", "jawWidth", "chinProjection"] as const) {
    if (geometry[key] !== undefined && !finite(geometry[key], 0, 1)) throw new Error("face_provider_geometry_invalid");
  }
  if (geometry.facialAsymmetry !== undefined) {
    if (!record(geometry.facialAsymmetry) || Object.keys(geometry.facialAsymmetry).length > 40 ||
      Object.values(geometry.facialAsymmetry).some(v => !finite(v, -1, 1))) {
      throw new Error("face_provider_asymmetry_invalid");
    }
  }
  if (skin.undertone !== undefined && !["warm", "cool", "neutral", "mixed"].includes(String(skin.undertone))) {
    throw new Error("face_provider_skin_undertone_invalid");
  }
  validateMarks(skin.marks, "facial_marks");
  if (profile.expressionDetails !== undefined) {
    if (!Array.isArray(profile.expressionDetails) || profile.expressionDetails.length > 4) throw new Error("face_provider_expressions_invalid");
    for (const detail of profile.expressionDetails) {
      if (!record(detail) || typeof detail.expression !== "string" || !EXPRESSIONS.has(detail.expression)) throw new Error("face_provider_expressions_invalid");
      validateMarks(detail.dynamicLines, "dynamic_lines");
      if (detail.blendshapeWeights !== undefined &&
        (!record(detail.blendshapeWeights) || Object.keys(detail.blendshapeWeights).length > 80 ||
         Object.values(detail.blendshapeWeights).some(v => !finite(v, 0, 1)))) {
        throw new Error("face_provider_blendshapes_invalid");
      }
    }
  }
  if (profile.smile !== undefined) {
    for (const key of ["mouthWidth", "leftRightAsymmetry", "cheekLift", "eyeCrinkle", "toothVisibility"] as const) {
      const value = profile.smile[key];
      if (value !== undefined && !finite(value, -1, 1)) throw new Error("face_provider_smile_invalid");
    }
  }
}

export function validateFaceProviderResult(
  value: unknown, style: FacePresentationStyle, jobId: string,
): ValidatedFaceProviderResult {
  if (!record(value) || !record(value.profile) || !record(value.assets)) throw new Error("face_provider_response_invalid");
  validateProfile(value.profile, style);
  const assets: Record<string, FaceAssetDescriptor> = {};
  for (const [name, allowedTypes] of Object.entries(REQUIRED_ASSETS)) {
    const asset = value.assets[name];
    if (!record(asset) || typeof asset.storageKey !== "string" ||
      !new RegExp(`^face-reconstruction-results/${jobId}/[A-Za-z0-9._/-]+import type { FacePresentationStyle } from "./face-reconstruction-types.js";

export interface FaceAssetDescriptor {
  storageKey: string;
  sha256: string;
  contentType: string;
  bytes: number;
}
export interface ValidatedFaceProviderResult {
  profile: Record<string, unknown>;
  assets: Record<string, FaceAssetDescriptor>;
}

const MARK_KINDS = new Set(["freckle", "mole", "scar", "birthmark", "skin_spot", "wrinkle", "other"]);
const EXPRESSIONS = new Set(["neutral", "smiling", "frowning", "eyes_squinting"]);
const VIEWS = new Set(["front", "three_quarter_left", "three_quarter_right", "profile_left", "profile_right"]);
const REQUIRED_ASSETS: Record<string, Set<string>> = {
  headMesh: new Set(["model/gltf-binary", "model/gltf+json"]),
  baseColor: new Set(["image/png", "image/jpeg", "image/webp", "image/ktx2"]),
  normal: new Set(["image/png", "image/webp", "image/ktx2"]),
  roughness: new Set(["image/png", "image/webp", "image/ktx2"]),
  preview: new Set(["image/png", "image/jpeg", "image/webp"]),
};

function record(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}
function finite(value: unknown, min: number, max: number): value is number {
  return typeof value === "number" && Number.isFinite(value) && value >= min && value <= max;
}
function boundedText(value: unknown, max = 240): value is string {
  return typeof value === "string" && value.trim().length > 0 && value.length <= max;
}
function validateMarks(value: unknown, field: string): void {
  if (!Array.isArray(value) || value.length > 500) throw new Error(`face_provider_${field}_invalid`);
  for (const mark of value) {
    if (!record(mark) || typeof mark.kind !== "string" || !MARK_KINDS.has(mark.kind) ||
      !record(mark.position) || !finite(mark.position.x, 0, 1) || !finite(mark.position.y, 0, 1) ||
      !finite(mark.width, 0.0001, 1) || !finite(mark.height, 0.0001, 1) ||
      !finite(mark.confidence, 0, 1) || !boundedText(mark.texture, 120) ||
      (mark.colorHex !== undefined && (typeof mark.colorHex !== "string" || !/^#[0-9a-f]{6}$/i.test(mark.colorHex))) ||
      !["reference_image", "user_adjustment"].includes(String(mark.source))) {
      throw new Error(`face_provider_${field}_invalid`);
    }
  }
}
function validateProfile(profile: Record<string, unknown>, style: FacePresentationStyle): void {
  if (profile.schemaVersion !== 1 || profile.reviewRequired !== true || profile.presentationStyle !== style ||
      !record(profile.geometry) || !record(profile.eyes) || !record(profile.skin) ||
      (profile.hair !== undefined && !record(profile.hair)) || (profile.smile !== undefined && !record(profile.smile)) ||
      !Array.isArray(profile.captureViews) || !Array.isArray(profile.captureExpressions) ||
      profile.captureViews.length < 3 || profile.captureViews.some(v => typeof v !== "string" || !VIEWS.has(v)) ||
      profile.captureExpressions.length < 1 || profile.captureExpressions.some(v => typeof v !== "string" || !EXPRESSIONS.has(v))) {
    throw new Error("face_provider_profile_schema_invalid");
  }
  const geometry = profile.geometry, eyes = profile.eyes, skin = profile.skin;
  if (typeof eyes.irisColorHex !== "string" || !/^#[0-9a-f]{6}$/i.test(eyes.irisColorHex) ||
      typeof skin.baseToneHex !== "string" || !/^#[0-9a-f]{6}$/i.test(skin.baseToneHex) ||
      !finite(skin.roughness, 0, 1) || !finite(skin.poreDetail, 0, 1) || !finite(skin.fineLines, 0, 1)) {
    throw new Error("face_provider_profile_materials_invalid");
  }
  for (const key of ["foreheadProportion", "cheekboneWidth", "jawWidth", "chinProjection"] as const) {
    if (geometry[key] !== undefined && !finite(geometry[key], 0, 1)) throw new Error("face_provider_geometry_invalid");
  }
  if (geometry.facialAsymmetry !== undefined) {
    if (!record(geometry.facialAsymmetry) || Object.keys(geometry.facialAsymmetry).length > 40 ||
      Object.values(geometry.facialAsymmetry).some(v => !finite(v, -1, 1))) {
      throw new Error("face_provider_asymmetry_invalid");
    }
  }
  if (skin.undertone !== undefined && !["warm", "cool", "neutral", "mixed"].includes(String(skin.undertone))) {
    throw new Error("face_provider_skin_undertone_invalid");
  }
  validateMarks(skin.marks, "facial_marks");
  if (profile.expressionDetails !== undefined) {
    if (!Array.isArray(profile.expressionDetails) || profile.expressionDetails.length > 4) throw new Error("face_provider_expressions_invalid");
    for (const detail of profile.expressionDetails) {
      if (!record(detail) || typeof detail.expression !== "string" || !EXPRESSIONS.has(detail.expression)) throw new Error("face_provider_expressions_invalid");
      validateMarks(detail.dynamicLines, "dynamic_lines");
      if (detail.blendshapeWeights !== undefined &&
        (!record(detail.blendshapeWeights) || Object.keys(detail.blendshapeWeights).length > 80 ||
         Object.values(detail.blendshapeWeights).some(v => !finite(v, 0, 1)))) {
        throw new Error("face_provider_blendshapes_invalid");
      }
    }
  }
  if (profile.smile !== undefined) {
    for (const key of ["mouthWidth", "leftRightAsymmetry", "cheekLift", "eyeCrinkle", "toothVisibility"] as const) {
      const value = profile.smile[key];
      if (value !== undefined && !finite(value, -1, 1)) throw new Error("face_provider_smile_invalid");
    }
  }
}

export function validateFaceProviderResult(
  value: unknown, style: FacePresentationStyle, jobId: string,
): ValidatedFaceProviderResult {
  if (!record(value) || !record(value.profile) || !record(value.assets)) throw new Error("face_provider_response_invalid");
  validateProfile(value.profile, style);
  const assets: Record<string, FaceAssetDescriptor> = {};
  for (const [name, allowedTypes] of Object.entries(REQUIRED_ASSETS)) {
    const asset = value.assets[name];
    if (!record(asset) || typeof asset.storageKey !== "string" ||
      ).test(asset.storageKey) ||
      asset.storageKey.split("/").some(part => !part || part === "." || part === "..") ||
      asset.storageKey.includes("\\\\") ||
      typeof asset.sha256 !== "string" || !/^[0-9a-f]{64}$/i.test(asset.sha256) ||
      typeof asset.contentType !== "string" || !allowedTypes.has(asset.contentType) ||
      !Number.isSafeInteger(asset.bytes) || !finite(asset.bytes, 1, 100 * 1024 * 1024)) {
      throw new Error(`face_provider_asset_${name}_invalid`);
    }
    assets[name] = { storageKey: asset.storageKey, sha256: asset.sha256, contentType: asset.contentType, bytes: asset.bytes };
  }
  if (Object.keys(value.assets).some(name => !(name in REQUIRED_ASSETS))) throw new Error("face_provider_asset_unknown");
  return { profile: value.profile, assets };
}
