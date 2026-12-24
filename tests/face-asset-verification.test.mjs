import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { verifyFaceAssetBytes } from "../dist/engines/avatar/face-asset-verification.js";

function descriptor(bytes, contentType, storageKey = "face-reconstruction-results/job/asset") {
  return { storageKey, sha256: createHash("sha256").update(bytes).digest("hex"), contentType, bytes: bytes.length };
}
function glb() {
  const bytes = new Uint8Array(20);
  bytes.set([0x67,0x6c,0x54,0x46],0);
  const view = new DataView(bytes.buffer);
  view.setUint32(4,2,true);
  view.setUint32(8,bytes.length,true);
  return bytes;
}

test("accepts a GLB 2.0 binary with matching digest and length", () => {
  const bytes = glb();
  assert.doesNotThrow(() => verifyFaceAssetBytes(descriptor(bytes,"model/gltf-binary"),bytes));
});

test("rejects a GLB with a mismatched declared byte count", () => {
  const bytes = glb();
  assert.throws(() => verifyFaceAssetBytes({...descriptor(bytes,"model/gltf-binary"),bytes:bytes.length+1},bytes),/size_mismatch/);
});

test("rejects content whose SHA-256 differs from the provider manifest", () => {
  const bytes = glb();
  const asset = descriptor(bytes,"model/gltf-binary");
  bytes[12] = 1;
  assert.throws(() => verifyFaceAssetBytes(asset,bytes),/sha256_mismatch/);
});

test("rejects a GLB with an invalid version or declared container length", () => {
  const bytes = glb();
  new DataView(bytes.buffer).setUint32(4,1,true);
  assert.throws(() => verifyFaceAssetBytes(descriptor(bytes,"model/gltf-binary"),bytes),/glb_header_invalid/);
});

test("accepts a glTF JSON document without external resource URLs", () => {
  const bytes = new TextEncoder().encode(JSON.stringify({asset:{version:"2.0"},scene:0,scenes:[{nodes:[]}]}));
  assert.doesNotThrow(() => verifyFaceAssetBytes(descriptor(bytes,"model/gltf+json"),bytes));
});

test("rejects glTF documents that reference external buffers", () => {
  const bytes = new TextEncoder().encode(JSON.stringify({asset:{version:"2.0"},buffers:[{uri:"https://example.invalid/model.bin"}]}));
  assert.throws(() => verifyFaceAssetBytes(descriptor(bytes,"model/gltf+json"),bytes),/external_resource_forbidden/);
});

test("rejects image MIME spoofing", () => {
  const bytes = new TextEncoder().encode("<html>not an image</html>");
  assert.throws(() => verifyFaceAssetBytes(descriptor(bytes,"image/png"),bytes),/image_signature_mismatch/);
});
