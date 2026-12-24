import { getDatabasePool } from "../../system/database.js";
import { SupabasePrivateFaceObjectStorage } from "./private-face-storage.js";

type CleanupJob = {
  id: string;
  source_storage_key: string | null;
  capture_keys: string[];
  source_cleanup_attempts: number;
};

async function claimCleanupJob(): Promise<CleanupJob | null> {
  const result = await getDatabasePool().query<CleanupJob>(
    `WITH candidate AS (
       SELECT id FROM rb_avatar_face_reconstructions
       WHERE source_deleted_at IS NULL
         AND source_delete_after <= now()
         AND status NOT IN ('queued','processing')
         AND source_cleanup_attempts < 20
         AND (source_cleanup_lease_until IS NULL OR source_cleanup_lease_until < now())
       ORDER BY source_delete_after ASC, created_at ASC
       FOR UPDATE SKIP LOCKED LIMIT 1
     )
     UPDATE rb_avatar_face_reconstructions job
     SET source_cleanup_lease_until=now()+interval '2 minutes',
         source_cleanup_attempts=job.source_cleanup_attempts+1,
         source_cleanup_error=NULL,
         updated_at=now()
     FROM candidate
     WHERE job.id=candidate.id
     RETURNING job.id,job.source_storage_key,job.source_cleanup_attempts,
       COALESCE((
         SELECT array_agg(asset.storage_key ORDER BY asset.storage_key)
         FROM rb_avatar_face_capture_assets asset
         WHERE asset.reconstruction_id=job.id
       ), ARRAY[]::text[]) AS capture_keys`,
  );
  return result.rows[0] ?? null;
}

async function releaseForRetry(job: CleanupJob, code: string): Promise<void> {
  await getDatabasePool().query(
    `UPDATE rb_avatar_face_reconstructions
     SET source_cleanup_lease_until=NULL,
         source_cleanup_error=$2,
         source_delete_after=now() + LEAST(interval '24 hours',
           interval '1 minute' * power(2, LEAST(source_cleanup_attempts, 10))),
         updated_at=now()
     WHERE id=$1 AND source_deleted_at IS NULL`,
    [job.id, code.slice(0, 120)],
  );
}

async function cleanOne(job: CleanupJob): Promise<void> {
  const storage = new SupabasePrivateFaceObjectStorage();
  try {
    const keys = [...new Set([job.source_storage_key, ...job.capture_keys].filter(
      (key): key is string => typeof key === "string" && key.length > 0,
    ))];
    for (const key of keys) await storage.deletePrivate(key);

    const result = await getDatabasePool().query(
      `UPDATE rb_avatar_face_reconstructions
       SET source_deleted_at=now(),
           source_cleanup_lease_until=NULL,
           source_cleanup_error=NULL,
           updated_at=now()
       WHERE id=$1 AND source_deleted_at IS NULL
         AND source_cleanup_lease_until > now()`,
      [job.id],
    );
    if (result.rowCount !== 1) throw new Error("face_source_cleanup_lease_lost");
  } catch (error) {
    await releaseForRetry(job, error instanceof Error ? error.message : "face_source_cleanup_failed");
  }
}

export async function runFaceSourceCleanupOnce(): Promise<boolean> {
  const job = await claimCleanupJob();
  if (!job) return false;
  await cleanOne(job);
  return true;
}

if (process.env.FACE_SOURCE_CLEANUP_AUTOSTART === "true") {
  const intervalMs = Math.max(5_000, Math.min(300_000, Number(process.env.FACE_SOURCE_CLEANUP_POLL_MS ?? 30_000)));
  let stopped = false;
  process.on("SIGTERM", () => { stopped = true; });
  process.on("SIGINT", () => { stopped = true; });
  while (!stopped) {
    try {
      const processed = await runFaceSourceCleanupOnce();
      if (!processed) await new Promise(resolve => setTimeout(resolve, intervalMs));
    } catch {
      await new Promise(resolve => setTimeout(resolve, intervalMs));
    }
  }
}
