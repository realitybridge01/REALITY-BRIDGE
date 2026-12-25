import { Pool, type PoolClient } from "pg";
import { parseSpatialEventNotification } from "../engines/spatial/event-notification.js";
import { incrementSpatialMetric } from "../engines/spatial/observability.js";

const pool = process.env.DATABASE_URL
  ? new Pool({
      connectionString: process.env.DATABASE_URL,
      connectionTimeoutMillis: 2500,
      max: 5,
      idleTimeoutMillis: 30_000,
    })
  : null;

type SpatialEventHandler = (event: { worldId: string; cursor: string }) => void;
let spatialListenerClient: PoolClient | null = null;
let spatialListenerReconnect: ReturnType<typeof setTimeout> | null = null;
let spatialListenerStopped = true;
let spatialListenerGeneration = 0;

export function startSpatialEventListener(handler: SpatialEventHandler, onReady?: () => void): () => void {
  if (!pool) return () => {};
  spatialListenerStopped = false;
  const generation = ++spatialListenerGeneration;

  const scheduleReconnect = () => {
    if (spatialListenerStopped || generation !== spatialListenerGeneration || spatialListenerReconnect) return;
    spatialListenerReconnect = setTimeout(() => {
      spatialListenerReconnect = null;
      void connectListener();
    }, 3000);
    spatialListenerReconnect.unref();
  };

  const connectListener = async (): Promise<void> => {
    if (spatialListenerStopped || generation !== spatialListenerGeneration || spatialListenerClient) return;
    let client: PoolClient;
    try {
      client = await pool!.connect();
    } catch {
      incrementSpatialMetric("listener_reconnects_scheduled");
      scheduleReconnect();
      return;
    }
    if (spatialListenerStopped || generation !== spatialListenerGeneration) {
      client.release();
      return;
    }
    spatialListenerClient = client;
    incrementSpatialMetric("listener_connections");
    let disconnected = false;
    const disconnect = () => {
      if (disconnected) return;
      disconnected = true;
      if (spatialListenerClient === client) spatialListenerClient = null;
      incrementSpatialMetric("listener_disconnects");
      try { client.release(true); } catch {}
      incrementSpatialMetric("listener_reconnects_scheduled");
      scheduleReconnect();
    };
    client.on("notification", (message) => {
      if (message.channel !== "rb_spatial_events" || !message.payload) return;
      const event = parseSpatialEventNotification(message.payload);
      if (event) {
        incrementSpatialMetric("listener_notifications");
        try { handler(event); } catch {}
      } else {
        incrementSpatialMetric("listener_invalid_notifications");
      }
    });
    client.on("error", disconnect);
    client.on("end", disconnect);
    try {
      await client.query("LISTEN rb_spatial_events");
      if (!spatialListenerStopped && generation === spatialListenerGeneration && spatialListenerClient === client) {
        try { onReady?.(); } catch {}
      }
    } catch {
      disconnect();
    }
  };

  void connectListener();
  return () => {
    if (generation !== spatialListenerGeneration) return;
    spatialListenerStopped = true;
    if (spatialListenerReconnect) clearTimeout(spatialListenerReconnect);
    spatialListenerReconnect = null;
    const client = spatialListenerClient;
    spatialListenerClient = null;
    if (client) {
      client.removeAllListeners("notification");
      client.removeAllListeners("error");
      client.removeAllListeners("end");
      client.release(true);
    }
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
  spatialListenerStopped = true;
  spatialListenerGeneration++;
  if (spatialListenerReconnect) clearTimeout(spatialListenerReconnect);
  spatialListenerReconnect = null;
  const client = spatialListenerClient;
  spatialListenerClient = null;
  if (client) {
    client.removeAllListeners("notification");
    client.removeAllListeners("error");
    client.removeAllListeners("end");
    client.release(true);
  }
  if (pool) await pool.end();
}
