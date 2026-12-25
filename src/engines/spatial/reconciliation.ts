export type SpatialStreamCursor = { identityId: string; cursor: string };
export type SpatialReconciliationTarget = { identityId: string; previousCursor: string; nextCursor: string; reconcile: boolean };

function parseCursor(value: string): bigint {
  if (!/^\\d+$/.test(value)) throw new Error("spatial_event_cursor_invalid");
  return BigInt(value);
}

export function planSpatialReconciliation(
  streams: SpatialStreamCursor[],
  highWater: string,
  changedByIdentity: ReadonlyMap<string, string>,
): SpatialReconciliationTarget[] {
  const high = parseCursor(highWater);
  return streams.flatMap((stream) => {
    const previous = parseCursor(stream.cursor);
    if (previous >= high) return [];
    const changed = changedByIdentity.get(stream.identityId);
    const changedCursor = changed === undefined ? null : parseCursor(changed);
    return [{
      identityId: stream.identityId,
      previousCursor: stream.cursor,
      nextCursor: highWater,
      reconcile: changedCursor !== null && changedCursor > previous && changedCursor <= high,
    }];
  });
}
