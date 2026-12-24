import test from "node:test";
import assert from "node:assert/strict";
import { validateFaceProviderResult } from "../dist/engines/avatar/face-profile-validation.js";

const jobId = "11111111-1111-4111-8111-111111111111";
const profile = {
  schemaVersion: 1, reviewRequired: true, presentationStyle: "neutral",
  geometry: { foreheadProportion: 0.5, cheekboneWidth: 0.6, jawWidth: 0.4, chinProjection: 0.3,
    facialAsymmetry: { leftBrow: 0.08 } },
  eyes: { irisColorHex: "#5a4938" },
  skin: { baseToneHex: "#c58c70", roughness: 0.55, poreDetail: 0.3, fineLines: 0.2, marks: [
    { kind: "mole", position: { x: 0.61, y: 0.42 }, width: 0.01, height: 0.01,
      texture: "small dark mole", confidence: 0.94, source: "reference_image" },
  ] },
  captureViews: ["front", "profile_left", "profile_right"],
  captureExpressions: ["neutral", "smiling"],
  expressionDetails: [{ expression: "smiling", dynamicLines: [], blendshapeWeights: { smile: 0.7 } }],
};
function result() {
  const assets = {};
  const specs = {
    headMesh: "model/gltf-binary", baseColor: "image/png", normal: "image/png",
    roughness: "image/png", preview: "image/jpeg",
  };
  for (const [name, contentType] of Object.entries(specs)) assets[name] = {
    storageKey: `face-reconstruction-results/${jobId}/${name}`,
    sha256: "a".repeat(64), contentType, bytes: 1024,
  };
  return { profile: structuredClone(profile), assets };
}

test("accepts a complete riggable face profile and private asset manifest", () => {
  const accepted = validateFaceProviderResult(result(), "neutral", jobId);
  assert.equal(accepted.profile.reviewRequired, true);
  assert.equal(accepted.assets.headMesh.contentType, "model/gltf-binary");
  assert.equal(accepted.profile.skin.marks[0].kind, "mole");
});

test("rejects marks with out-of-range normalized coordinates", () => {
  const invalid = result();
  invalid.profile.skin.marks[0].position.x = 1.2;
  assert.throws(() => validateFaceProviderResult(invalid, "neutral", jobId), /facial_marks_invalid/);
});

test("rejects an asset outside the job's private storage namespace", () => {
  const invalid = result();
  invalid.assets.headMesh.storageKey = "public/avatar.glb";
  assert.throws(() => validateFaceProviderResult(invalid, "neutral", jobId), /asset_headMesh_invalid/);
});

test("rejects unsupported material formats and unknown asset entries", () => {
  const invalid = result();
  invalid.assets.normal.contentType = "text/html";
  assert.throws(() => validateFaceProviderResult(invalid, "neutral", jobId), /asset_normal_invalid/);
  const extra = result();
  extra.assets.embedding = { storageKey: "face-reconstruction-results/x/e", sha256: "a".repeat(64), contentType: "application/octet-stream", bytes: 10 };
  assert.throws(() => validateFaceProviderResult(extra, "neutral", jobId), /asset_unknown/);
});

test("rejects a profile whose style differs from the owner's selected style", () => {
  assert.throws(() => validateFaceProviderResult(result(), "masculine", jobId), /profile_schema_invalid/);
});
