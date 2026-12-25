import { Pool, type PoolClient } from "pg";
import { dispatchSpatialEventNotification } from "../engines/spatial/event-notification.js";
import { incrementSpatialMetric } from "../engines/spatial/observability.js";
import { createSpatialEventListenerController } from "../engines/spatial/listener-lifecycle.js";

const pool = process.env.DATABASE_URL
  ? new Pool({
      connectionString: process.env.DATABASE_URL,
      connectionTimeoutMillis: 2500,
      max: 5,
      idleTimeoutMillis: 30_000,
    })
  : null;

type SpatialEventHandler = (event: { worldId: string; cursor: string }) => void;

const spatialListenerController = createSpatialEventListenerController({
  connect: async () => {
    if (!pool) throw new Error("database_not_configured");
    return pool.connect();
  },
  dispatch: (payload) => {
    const dispatched = dispatchSpatialEventNotification(payload, (event) => {
      incrementSpatialMetric("listener_notifications");
      activeSpatialEventHandler?.(event);
    });
    if (!dispatched) incrementSpatialMetric("listener_invalid_notifications");
  },
  onConnected: () => incrementSpatialMetric("listener_connections"),
  onDisconnected: () => incrementSpatialMetric("listener_disconnects"),
  onReconnectScheduled: () => incrementSpatialMetric("listener_reconnects_scheduled"),
});

let activeSpatialEventHandler: SpatialEventHandler | null = null;

export function startSpatialEventListener(handler: SpatialEventHandler, onReady?: () => void): () => void {
  if (!pool) return () => {};
  activeSpatialEventHandler = handler;
  const stop = spatialListenerController.start(onReady);
  return () => {
    stop();
    if (activeSpatialEventHandler === handler) activeSpatialEventHandler = null;
  };
}

export function getDatabasePool(): Pool {
  if (!pool) throw new Error("database_not_configured");
  return pool;
}

export async function checkDatabase(): Promise<{
  status: "ok" | "not_configured" | "error";
  detail?: string;
}> {
  if (!pool) return { status: "not_configured", detail: "DATABASE_URL is not set" };
  try {
    const result = await pool.query("SELECT 1 AS healthy");
    return result.rows[0]?.healthy === 1
      ? { status: "ok" }
      : { status: "error", detail: "Unexpected database response" };
  } catch {
    return { status: "error", detail: "PostgreSQL connection failed" };
  }
}

export async function closeDatabase(): Promise<void> {
  spatialListenerController.close();
  activeSpatialEventHandler = null;
  if (pool) await pool.end();
}
