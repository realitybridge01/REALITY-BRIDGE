export type SpatialEventNotification = { worldId: string; cursor: string };

export function parseSpatialEventNotification(payload: string): SpatialEventNotification | null {
  try {
    const value: unknown = JSON.parse(payload);
    if (!value || typeof value !== "object" || Array.isArray(value)) return null;
    const record = value as Record<string, unknown>;
    if (typeof record.worldId !== "string" ||
        !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(record.worldId)) return null;
    if (typeof record.cursor !== "string" || !/^\d+$/.test(record.cursor)) return null;
    return { worldId: record.worldId, cursor: BigInt(record.cursor).toString() };
  } catch {
    return null;
  }
}

/**
 * Routes one PostgreSQL notification to its validated world only.
 * Invalid payloads are ignored; callback failures do not break the listener.
 */
export function dispatchSpatialEventNotification(
  payload: string,
  handler: (event: SpatialEventNotification) => void,
): boolean {
  const event = parseSpatialEventNotification(payload);
  if (!event) return false;
  try { handler(event); } catch {}
  return true;
}
