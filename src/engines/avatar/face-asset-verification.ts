import { createHash } from "node:crypto";
import type { FaceAssetDescriptor } from "./face-profile-validation.js";

const MAX_ASSET_BYTES = 100 * 1024 * 1024;

function matches(bytes: Uint8Array, signature: number[]): boolean {
  return signature.every((value, index) => bytes[index] === value);
}
function detectImageMime(bytes: Uint8Array): string | null {
  if (matches(bytes, [0x89,0x50,0x4e,0x47,0x0d,0x0a,0x1a,0x0a])) return "image/png";
  if (matches(bytes, [0xff,0xd8,0xff])) return "image/jpeg";
  if (bytes.length >= 12 && String.fromCharCode(...bytes.slice(0,4)) === "RIFF" &&
      String.fromCharCode(...bytes.slice(8,12)) === "WEBP") return "image/webp";
  if (bytes.length >= 12 && String.fromCharCode(...bytes.slice(4,8)) === "ftyp" &&
      ["avif","avis"].includes(String.fromCharCode(...bytes.slice(8,12)))) return "image/avif";
  if (bytes.length >= 12 && String.fromCharCode(...bytes.slice(0,4)) === "«\u001b\u0001\u0002") return "image/ktx2";
  if (bytes.length >= 12 && bytes[0] === 0xab && bytes[1] === 0x4b && bytes[2] === 0x54 && bytes[3] === 0x58) return "image/ktx2";
  return null;
}

async function readBounded(response: Response, maxBytes: number): Promise<Uint8Array> {
  if (!response.body) throw new Error("face_asset_empty");
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel();
        throw new Error("face_asset_too_large");
      }
      chunks.push(value);
    }
  } finally { reader.releaseLock(); }
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
  return bytes;
}

function validateMesh(bytes: Uint8Array, mime: string): void {
  if (mime === "model/gltf-binary") {
    if (bytes.length < 20 || String.fromCharCode(...bytes.slice(0,4)) !== "glTF") throw new Error("face_asset_glb_signature_invalid");
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    if (view.getUint32(4, true) !== 2 || view.getUint32(8, true) !== bytes.length) throw new Error("face_asset_glb_header_invalid");
    return;
  }
  let document: unknown;
  try { document = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)); }
  catch { throw new Error("face_asset_gltf_json_invalid"); }
  if (!document || typeof document !== "object" || Array.isArray(document)) throw new Error("face_asset_gltf_json_invalid");
  const gltf = document as Record<string, unknown>;
  if (!gltf.asset || typeof gltf.asset !== "object" ||
      (gltf.asset as Record<string, unknown>).version !== "2.0") throw new Error("face_asset_gltf_version_invalid");
  for (const key of ["buffers", "images"] as const) {
    const entries = gltf[key];
    if (entries !== undefined && (!Array.isArray(entries) || entries.length > 64 ||
      entries.some(entry => !entry || typeof entry !== "object" || typeof (entry as Record<string, unknown>).uri === "string" &&
        !String((entry as Record<string, unknown>).uri).startsWith("data:")))) {
      throw new Error("face_asset_gltf_external_resource_forbidden");
    }
  }
}

export function verifyFaceAssetBytes(asset: FaceAssetDescriptor, bytes: Uint8Array): void {
  if (bytes.byteLength !== asset.bytes || bytes.byteLength < 1 || bytes.byteLength > MAX_ASSET_BYTES)
    throw new Error("face_asset_size_mismatch");
  const digest = createHash("sha256").update(bytes).digest("hex");
  if (digest !== asset.sha256.toLowerCase()) throw new Error("face_asset_sha256_mismatch");
  if (asset.contentType.startsWith("model/gltf")) {
    validateMesh(bytes, asset.contentType);
    return;
  }
  const detected = detectImageMime(bytes);
  if (asset.contentType === "image/ktx2") {
    if (!(bytes[0] === 0xab && bytes[1] === 0x4b && bytes[2] === 0x54 && bytes[3] === 0x58 &&
      bytes[4] === 0x20 && bytes[5] === 0x32 && bytes[6] === 0x30 && bytes[7] === 0xbb)) {
      throw new Error("face_asset_ktx2_signature_invalid");
    }
    return;
  }
  if (detected !== asset.contentType) throw new Error("face_asset_image_signature_mismatch");
}
