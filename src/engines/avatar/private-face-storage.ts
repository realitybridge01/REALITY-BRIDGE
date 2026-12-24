import type { PrivateFaceObjectStorage } from "./face-capture-intake.js";

function config(): { url: string; serviceKey: string; bucket: string } {
  const url = process.env.SUPABASE_URL?.replace(/\/+$/, "");
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const bucket = process.env.FACE_CAPTURE_PRIVATE_BUCKET ?? "private-face-captures";
  if (!url || !serviceKey) throw new Error("private_face_storage_not_configured");
  if (!/^[a-z0-9][a-z0-9._-]{1,62}$/.test(bucket)) throw new Error("private_face_storage_bucket_invalid");
  return { url, serviceKey, bucket };
}

function objectUrl(baseUrl: string, bucket: string, key: string): string {
  return `${baseUrl}/storage/v1/object/${encodeURIComponent(bucket)}/${key.split("/").map(encodeURIComponent).join("/")}`;
}

export class SupabasePrivateFaceObjectStorage implements PrivateFaceObjectStorage {
  private bucketVerified = false;

  private async assertPrivateBucket(url: string, serviceKey: string, bucket: string): Promise<void> {
    if (this.bucketVerified) return;
    const response = await fetch(`${url}/storage/v1/bucket/${encodeURIComponent(bucket)}`, {
      headers: { authorization: `Bearer ${serviceKey}`, apikey: serviceKey },
      signal: AbortSignal.timeout(10_000),
    });
    if (!response.ok) {
      await response.body?.cancel();
      throw new Error("private_face_storage_bucket_unavailable");
    }
    let metadata: unknown;
    try { metadata = await response.json(); } catch { throw new Error("private_face_storage_bucket_invalid_response"); }
    if (!metadata || typeof metadata !== "object" || (metadata as Record<string, unknown>).public !== false) {
      throw new Error("face_capture_bucket_must_be_private");
    }
    this.bucketVerified = true;
  }
  async putPrivate(input: { key: string; contentType: string; bytes: Uint8Array }): Promise<void> {
    const { url, serviceKey, bucket } = config();
    await this.assertPrivateBucket(url, serviceKey, bucket);
    const response = await fetch(objectUrl(url, bucket, input.key), {
      method: "POST",
      headers: {
        authorization: `Bearer ${serviceKey}`,
        apikey: serviceKey,
        "content-type": input.contentType,
        "x-upsert": "false",
        "cache-control": "private, max-age=0, no-store",
      },
      body: Buffer.from(input.bytes),
      signal: AbortSignal.timeout(30_000),
    });
    if (!response.ok) {
      const status = response.status;
      await response.body?.cancel();
      throw new Error(status === 409 ? "private_face_object_already_exists" : "private_face_storage_upload_failed");
    }
  }

  async getPrivate(key: string, maxBytes = 100 * 1024 * 1024): Promise<Uint8Array> {
    if (!Number.isInteger(maxBytes) || maxBytes < 1 || maxBytes > 100 * 1024 * 1024 ||
        !key || key.startsWith("/") || key.split("/").some(part => !part || part === "." || part === "..")) {
      throw new Error("private_face_object_key_invalid");
    }
    const { url, serviceKey, bucket } = config();
    await this.assertPrivateBucket(url, serviceKey, bucket);
    const response = await fetch(objectUrl(url, bucket, key), {
      headers: { authorization: `Bearer ${serviceKey}`, apikey: serviceKey, "cache-control": "no-store" },
      signal: AbortSignal.timeout(30_000),
    });
    if (!response.ok) {
      await response.body?.cancel();
      throw new Error(response.status === 404 ? "private_face_object_not_found" : "private_face_storage_read_failed");
    }
    const declaredLength = Number(response.headers.get("content-length") ?? 0);
    if (declaredLength > maxBytes) {
      await response.body?.cancel();
      throw new Error("private_face_object_too_large");
    }
    if (!response.body) throw new Error("private_face_object_empty");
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
          throw new Error("private_face_object_too_large");
        }
        chunks.push(value);
      }
    } finally { reader.releaseLock(); }
    const bytes = new Uint8Array(total);
    let offset = 0;
    for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
    return bytes;
  }

  async createSignedReadUrl(key: string, expiresInSeconds = 300): Promise<string> {
    if (!Number.isInteger(expiresInSeconds) || expiresInSeconds < 60 || expiresInSeconds > 600) {
      throw new Error("private_face_signed_url_ttl_invalid");
    }
    const { url, serviceKey, bucket } = config();
    await this.assertPrivateBucket(url, serviceKey, bucket);
    const response = await fetch(`${url}/storage/v1/object/sign/${encodeURIComponent(bucket)}/${key.split("/").map(encodeURIComponent).join("/")}`, {
      method: "POST",
      headers: { authorization: `Bearer ${serviceKey}`, apikey: serviceKey, "content-type": "application/json" },
      body: JSON.stringify({ expiresIn: expiresInSeconds }),
      signal: AbortSignal.timeout(10_000),
    });
    if (!response.ok) {
      await response.body?.cancel();
      throw new Error("private_face_signed_url_failed");
    }
    const payload: unknown = await response.json();
    if (!payload || typeof payload !== "object" || typeof (payload as Record<string, unknown>).signedURL !== "string") {
      throw new Error("private_face_signed_url_invalid_response");
    }
    const signed = (payload as { signedURL: string }).signedURL;
    return signed.startsWith("http") ? signed : `${url}/storage/v1${signed.startsWith("/") ? "" : "/"}${signed}`;
  }

  async deletePrivate(key: string): Promise<void> {
    const { url, serviceKey, bucket } = config();
    const response = await fetch(objectUrl(url, bucket, key), {
      method: "DELETE",
      headers: { authorization: `Bearer ${serviceKey}`, apikey: serviceKey },
      signal: AbortSignal.timeout(15_000),
    });
    if (!response.ok && response.status !== 404) {
      await response.body?.cancel();
      throw new Error("private_face_storage_delete_failed");
    }
  }
}
