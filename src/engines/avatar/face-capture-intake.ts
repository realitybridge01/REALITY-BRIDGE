import { createHash, randomUUID } from "node:crypto";
import type { PoolClient } from "pg";
import { getDatabasePool } from "../../system/database.js";
import { appendAuditEventInTransaction } from "../audit/repository.js";
import {
  FACE_CAPTURE_MAX_SHOTS,
  FACE_CAPTURE_SET_MAX_BYTES,
  FACE_SOURCE_ALLOWED_MIME_TYPES,
  FACE_SOURCE_MAX_BYTES,
  FACE_RECONSTRUCTION_CONSENT_VERSION,
  type FaceCaptureExpression,
  type FaceCaptureView,
  type FacePresentationStyle,
} from "./face-reconstruction-types.js";

export interface FaceCaptureUpload {
  view: FaceCaptureView;
  expression: FaceCaptureExpression;
  declaredMimeType: string;
  bytes: Uint8Array;
  capturedAt: string;
}
export interface PrivateFaceObjectStorage {
  putPrivate(input: { key: string; contentType: string; bytes: Uint8Array }): Promise<void>;
  deletePrivate(key: string): Promise<void>;
}
export interface CreateFaceCaptureSetInput {
  identityId: string;
  avatarId: string;
  presentationStyle: FacePresentationStyle;
  consentAccepted: boolean;
  consentVersion: string;
  captures: FaceCaptureUpload[];
}
export interface FaceCaptureSetResult {
  reconstructionId: string;
  status: "queued";
  captureCount: number;
  totalBytes: number;
  sourceDeleteAfter: string;
}

type ValidatedCapture = FaceCaptureUpload & {
  mimeType: "image/jpeg" | "image/png" | "image/webp";
  sha256: string;
};

function sniffImage(bytes: Uint8Array): "image/jpeg" | "image/png" | "image/webp" | null {
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "image/jpeg";
  if (bytes.length >= 8 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e &&
      bytes[3] === 0x47 && bytes[4] === 0x0d && bytes[5] === 0x0a && bytes[6] === 0x1a && bytes[7] === 0x0a) return "image/png";
  if (bytes.length >= 12 && String.fromCharCode(...bytes.slice(0, 4)) === "RIFF" &&
      String.fromCharCode(...bytes.slice(8, 12)) === "WEBP") return "image/webp";
  return null;
}

function validateCaptures(input: CreateFaceCaptureSetInput): { captures: ValidatedCapture[]; totalBytes: number } {
  if (!input.consentAccepted || input.consentVersion !== FACE_RECONSTRUCTION_CONSENT_VERSION) {
    throw new Error("explicit_face_capture_consent_required");
  }
  if (!Array.isArray(input.captures) || input.captures.length < 4 || input.captures.length > FACE_CAPTURE_MAX_SHOTS) {
    throw new Error("face_capture_set_must_contain_four_to_seven_images");
  }
  const seen = new Set<string>();
  let totalBytes = 0;
  const captures = input.captures.map((capture): ValidatedCapture => {
    const pair = `${capture.view}:${capture.expression}`;
    if (seen.has(pair)) throw new Error("duplicate_face_capture_view_expression");
    seen.add(pair);
    if (!(capture.bytes instanceof Uint8Array) || capture.bytes.byteLength < 1 ||
        capture.bytes.byteLength > FACE_SOURCE_MAX_BYTES) throw new Error("face_capture_image_size_invalid");
    const mimeType = sniffImage(capture.bytes);
    if (!mimeType || !FACE_SOURCE_ALLOWED_MIME_TYPES.includes(mimeType) || mimeType !== capture.declaredMimeType) {
      throw new Error("face_capture_image_type_mismatch");
    }
    if (!Number.isFinite(Date.parse(capture.capturedAt))) throw new Error("face_capture_timestamp_invalid");
    totalBytes += capture.bytes.byteLength;
    if (totalBytes > FACE_CAPTURE_SET_MAX_BYTES) throw new Error("face_capture_set_too_large");
    return { ...capture, mimeType, sha256: createHash("sha256").update(capture.bytes).digest("hex") };
  });
  const required = ["front:neutral", "front:smiling", "profile_left:neutral", "profile_right:neutral"];
  if (required.some((key) => !seen.has(key))) throw new Error("required_face_capture_missing");
  return { captures, totalBytes };
}

async function rollbackQuietly(client: PoolClient): Promise<void> {
  try { await client.query("ROLLBACK"); } catch { /* preserve original failure */ }
}

export async function createFaceCaptureSet(
  input: CreateFaceCaptureSetInput,
  storage: PrivateFaceObjectStorage,
): Promise<FaceCaptureSetResult> {
  if (!/^[0-9a-f-]{36}$/i.test(input.identityId) || !/^[0-9a-f-]{36}$/i.test(input.avatarId)) {
    throw new Error("invalid_face_capture_owner_or_avatar");
  }
  const { captures, totalBytes } = validateCaptures(input);
  const reconstructionId = randomUUID();
  const storedKeys: string[] = [];
  const client = await getDatabasePool().connect();
  let transactionOpen = false;
  try {
    await client.query("BEGIN");
    transactionOpen = true;
    const owner = await client.query(
      "SELECT id FROM rb_avatars WHERE id=$1 AND identity_id=$2 AND lifecycle_state <> 'archived' FOR UPDATE",
      [input.avatarId, input.identityId],
    );
    if (!owner.rows[0]) throw new Error("face_capture_avatar_not_owned_or_inactive");
    const active = await client.query(
      "SELECT id FROM rb_avatar_face_reconstructions WHERE avatar_id=$1 AND status IN ('queued','processing','review_required') FOR UPDATE",
      [input.avatarId],
    );
    if (active.rows[0]) throw new Error("face_reconstruction_already_active");

    const consentedAt = new Date();
    const parent = await client.query<{ source_delete_after: Date }>(
      `INSERT INTO rb_avatar_face_reconstructions
        (id,avatar_id,identity_id,source_storage_key,source_mime_type,source_sha256,source_bytes,
         presentation_style,consent_version,consented_at,status)
       VALUES ($1,$2,$3,NULL,NULL,NULL,NULL,$4,$5,$6,'queued')
       RETURNING source_delete_after`,
      [reconstructionId,input.avatarId,input.identityId,input.presentationStyle,input.consentVersion,consentedAt],
    );

    for (const capture of captures) {
      const key = `face-reconstruction/${input.identityId}/${reconstructionId}/${randomUUID()}`;
      await storage.putPrivate({ key, contentType: capture.mimeType, bytes: capture.bytes });
      storedKeys.push(key);
      await client.query(
        `INSERT INTO rb_avatar_face_capture_assets
          (reconstruction_id,view_type,expression,storage_key,mime_type,sha256,byte_size,captured_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
        [reconstructionId,capture.view,capture.expression,key,capture.mimeType,capture.sha256,capture.bytes.byteLength,new Date(capture.capturedAt)],
      );
    }

    await appendAuditEventInTransaction(client, {
      actorIdentityId: input.identityId,
      subjectIdentityId: input.identityId,
      eventType: "avatar.face_capture.created",
      outcome: "success",
      source: "avatar-engine",
      metadata: { avatarId: input.avatarId, reconstructionId, captureCount: captures.length, totalBytes },
    });
    await client.query("COMMIT");
    transactionOpen = false;
    return {
      reconstructionId,
      status: "queued",
      captureCount: captures.length,
      totalBytes,
      sourceDeleteAfter: parent.rows[0].source_delete_after.toISOString(),
    };
  } catch (error) {
    if (transactionOpen) await rollbackQuietly(client);
    await Promise.all(storedKeys.map(async (key) => {
      try { await storage.deletePrivate(key); } catch { /* cleanup is retried by storage lifecycle tooling */ }
    }));
    throw error;
  } finally {
    client.release();
  }
}
