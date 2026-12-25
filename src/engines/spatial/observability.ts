import { randomUUID } from "node:crypto";

export const spatialMetricsInstanceId = randomUUID();

const counterNames = [
  "dispatcher_polls",
  "dispatcher_poll_errors",
  "dispatcher_reconciliations",
  "dispatcher_snapshots",
  "dispatcher_cursor_only",
  "streams_opened",
  "streams_closed",
  "stream_overflows",
  "listener_connections",
  "listener_disconnects",
  "listener_reconnects_scheduled",
  "listener_notifications",
  "listener_invalid_notifications",
  "client_acknowledgements",
  "client_ack_rejected",
] as const;

type CounterName = typeof counterNames[number];
type DurationName = "dispatcher_poll" | "dispatcher_snapshot" | "notification_to_poll" | "event_to_sse_write" | "event_to_client_ack";

const counters: Record<CounterName, number> = Object.fromEntries(counterNames.map((name) => [name, 0])) as Record<CounterName, number>;
const durations: Record<DurationName, { count: number; totalMs: number; maxMs: number }> = {
  dispatcher_poll: { count: 0, totalMs: 0, maxMs: 0 },
  dispatcher_snapshot: { count: 0, totalMs: 0, maxMs: 0 },
  notification_to_poll: { count: 0, totalMs: 0, maxMs: 0 },
  event_to_sse_write: { count: 0, totalMs: 0, maxMs: 0 },
  event_to_client_ack: { count: 0, totalMs: 0, maxMs: 0 },
};

export function incrementSpatialMetric(name: CounterName, amount = 1): void {
  if (!Number.isSafeInteger(amount) || amount < 0) return;
  counters[name] += amount;
}

export function observeSpatialDuration(name: DurationName, durationMs: number): void {
  if (!Number.isFinite(durationMs) || durationMs < 0) return;
  const metric = durations[name];
  metric.count += 1;
  metric.totalMs += durationMs;
  metric.maxMs = Math.max(metric.maxMs, durationMs);
}

export function observeSpatialEventAge(recordedAt: string | Date, nowMs = Date.now(), metricName: "event_to_sse_write" | "event_to_client_ack" = "event_to_sse_write"): boolean {
  const timestamp = recordedAt instanceof Date ? recordedAt.getTime() : Date.parse(recordedAt);
  if (!Number.isFinite(timestamp) || !Number.isFinite(nowMs) || timestamp > nowMs) return false;
  observeSpatialDuration(metricName, nowMs - timestamp);
  return true;
}

export function spatialMetricsSnapshot(gauges: {
  activeWorlds: number;
  activeStreams: number;
}): Record<string, unknown> {
  return {
    service: "reality-bridge-api",
    subsystem: "spatial",
    instanceId: spatialMetricsInstanceId,
    capturedAt: new Date().toISOString(),
    counters: { ...counters },
    durations: Object.fromEntries(Object.entries(durations).map(([name, value]) => [
      name,
      { ...value, averageMs: value.count ? Math.round((value.totalMs / value.count) * 100) / 100 : 0 },
    ])),
    gauges: {
      activeWorlds: Math.max(0, Math.trunc(gauges.activeWorlds)),
      activeStreams: Math.max(0, Math.trunc(gauges.activeStreams)),
    },
  };
}
