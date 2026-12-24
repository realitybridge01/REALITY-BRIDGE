import { getDatabasePool } from "../../system/database.js";
import { SupabasePrivateFaceObjectStorage } from "./private-face-storage.js";
import type { FacePresentationStyle } from "./face-reconstruction-types.js";

type ClaimedJob = {
  id: string;
  avatar_id: string;
  identity_id: string;
  presentation_style: FacePresentationStyle;
  consent_version: string;
  consented_at: Date;
  processing_attempts: number;
};
type CaptureRow = {
  view_type: string;
  expression: string;
  storage_key: string;
  mime_type: string;
  sha256: string;
  byte_size: number;
  captured_at: Date;
};

function providerConfig(): { endpoint: string; apiKey: string } {
  const endpoint = process.env.FACE_RECONSTRUCTION_PROVIDER_URL;
  const apiKey = process.env.FACE_RECONSTRUCTION_PROVIDER_KEY;
  if (!endpoint || !apiKey) throw new Error("face_reconstruction_provider_not_configured");
  const parsed = new URL(endpoint);
  if (parsed.protocol !== "https:") throw new Error("face_reconstruction_provider_requires_https");
  return { endpoint: parsed.toString().replace(/\/$/, ""), apiKey };
}

async function readLimitedJson(response: Response, maxBytes: number): Promise<unknown> {
  if (!response.body) throw new Error("face_provider_response_empty");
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
        throw new Error("face_provider_response_too_large");
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
  try { return JSON.parse(new TextDecoder().decode(bytes)) as unknown; }
  catch { throw new Error("face_provider_response_invalid_json"); }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function validateProviderResult(value: unknown, style: FacePresentationStyle): {
  profile: Record<string, unknown>;
  assets: Record<string, unknown>;
} {
  if (!isRecord(value) || !isRecord(value.profile) || !isRecord(value.assets)) {
    throw new Error("face_provider_response_invalid");
  }
  const p = value.profile;
  if (p.schemaVersion !== 1 || p.reviewRequired !== true || p.presentationStyle !== style ||
      !isRecord(p.geometry) || !isRecord(p.eyes) || !isRecord(p.skin) ||
      !Array.isArray(p.skin.marks) || !Array.isArray(p.captureViews) ||
      !Array.isArray(p.captureExpressions)) {
    throw new Error("face_provider_profile_schema_invalid");
  }
  if (typeof p.eyes.irisColorHex !== "string" || !/^#[0-9a-f]{6}$/i.test(p.eyes.irisColorHex) ||
      typeof p.skin.baseToneHex !== "string" || !/^#[0-9a-f]{6}$/i.test(p.skin.baseToneHex)) {
    throw new Error("face_provider_profile_colors_invalid");
  }
  for (const mark of p.skin.marks) {
    if (!isRecord(mark) || typeof mark.kind !== "string" || !isRecord(mark.position) ||
        typeof mark.position.x !== "number" || typeof mark.position.y !== "number" ||
        mark.position.x < 0 || mark.position.x > 1 || mark.position.y < 0 || mark.position.y > 1 ||
        typeof mark.confidence !== "number" || mark.confidence < 0 || mark.confidence > 1) {
      throw new Error("face_provider_facial_mark_invalid");
    }
  }
  return { profile: p, assets: value.assets };
}

async function claimOneJob(): Promise<ClaimedJob | null> {
  const result = await getDatabasePool().query<ClaimedJob>(
    `WITH candidate AS (
       SELECT id FROM rb_avatar_face_reconstructions
       WHERE processing_attempts < 3 AND next_attempt_at <= now()
         AND (status = 'queued' OR (status = 'processing' AND processing_lease_until < now()))
       ORDER BY created_at ASC
       FOR UPDATE SKIP LOCKED LIMIT 1
     )
     UPDATE rb_avatar_face_reconstructions job
     SET status='processing', processing_attempts=job.processing_attempts+1,
         processing_lease_until=now()+interval '5 minutes',
         last_error_code=NULL, updated_at=now()
     FROM candidate WHERE job.id=candidate.id
     RETURNING job.id,job.avatar_id,job.identity_id,job.presentation_style,
       job.consent_version,job.consented_at,job.processing_attempts`,
  );
  return result.rows[0] ?? null;
}

async function failJob(job: ClaimedJob, errorCode: string): Promise<void> {
  await getDatabasePool().query(
    `UPDATE rb_avatar_face_reconstructions
     SET status=CASE WHEN processing_attempts >= 3 THEN 'failed' ELSE 'queued' END,
         next_attempt_at=CASE WHEN processing_attempts >= 3 THEN next_attempt_at
           ELSE now() + (power(2, processing_attempts)::text || ' minutes')::interval END,
         processing_lease_until=NULL,last_error_code=$2,updated_at=now()
     WHERE id=$1 AND status='processing'`,
    [job.id, errorCode.slice(0, 120)],
  );
}

async function processJob(job: ClaimedJob): Promise<void> {
  const storage = new SupabasePrivateFaceObjectStorage();
  try {
    const captures = await getDatabasePool().query<CaptureRow>(
      `SELECT view_type,expression,storage_key,mime_type,sha256,byte_size,captured_at
       FROM rb_avatar_face_capture_assets WHERE reconstruction_id=$1
       ORDER BY view_type,expression`,
      [job.id],
    );
    if (captures.rows.length < 4 || captures.rows.length > 7) throw new Error("face_capture_set_incomplete");
    const signedCaptures = await Promise.all(captures.rows.map(async (capture) => ({
      view: capture.view_type,
      expression: capture.expression,
      mimeType: capture.mime_type,
      sha256: capture.sha256,
      bytes: Number(capture.byte_size),
      capturedAt: capture.captured_at.toISOString(),
      url: await storage.createSignedReadUrl(capture.storage_key, 300),
    })));
    const { endpoint, apiKey } = providerConfig();
    const response = await fetch(`${endpoint}/v1/reconstruct`, {
      method: "POST",
      headers: { authorization: `Bearer ${apiKey}`, "content-type": "application/json" },
      body: JSON.stringify({
        jobId: job.id,
        avatarId: job.avatar_id,
        presentationStyle: job.presentation_style,
        consentVersion: job.consent_version,
        consentedAt: job.consented_at.toISOString(),
        captures: signedCaptures,
      }),
      signal: AbortSignal.timeout(120_000),
    });
    if (!response.ok) {
      await response.body?.cancel();
      throw new Error(response.status >= 500 ? "face_provider_unavailable" : "face_provider_rejected_job");
    }
    const raw: unknown = await readLimitedJson(response, 2 * 1024 * 1024);
    const result = validateProviderResult(raw, job.presentation_style);
    const saved = await getDatabasePool().query(
      `UPDATE rb_avatar_face_reconstructions
       SET status='review_required',face_detail_profile=$2::jsonb,
           result_asset_manifest=$3::jsonb,processing_lease_until=NULL,
           last_error_code=NULL,updated_at=now()
       WHERE id=$1 AND status='processing' AND processing_lease_until > now()`,
      [job.id, JSON.stringify(result.profile), JSON.stringify(result.assets)],
    );
    if (saved.rowCount !== 1) throw new Error("face_reconstruction_lease_lost");
  } catch (error) {
    const code = error instanceof Error ? error.message : "face_reconstruction_worker_error";
    await failJob(job, code);
  }
}

export async function runFaceReconstructionWorkerOnce(): Promise<boolean> {
  providerConfig();
  const job = await claimOneJob();
  if (!job) return false;
  await processJob(job);
  return true;
}

if (process.env.FACE_RECONSTRUCTION_WORKER_AUTOSTART === "true") {
  const intervalMs = Math.max(2_000, Math.min(60_000, Number(process.env.FACE_RECONSTRUCTION_WORKER_POLL_MS ?? 5_000)));
  let stopped = false;
  process.on("SIGTERM", () => { stopped = true; });
  process.on("SIGINT", () => { stopped = true; });
  while (!stopped) {
    try {
      const processed = await runFaceReconstructionWorkerOnce();
      if (!processed) await new Promise((resolve) => setTimeout(resolve, intervalMs));
    } catch {
      await new Promise((resolve) => setTimeout(resolve, intervalMs));
    }
  }
}
