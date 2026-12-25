export interface SpatialClientAck {
  cursor: string;
  appliedMovementSequence: string;
}

export function validateSpatialClientAck(input: unknown, highWater: string): SpatialClientAck | null {
  if (!/^(0|[1-9]\d{0,18})$/.test(highWater)) return null;
  if (!input || typeof input !== "object" || Array.isArray(input)) return null;
  const value = input as Record<string, unknown>;
  if (typeof value.cursor !== "string" || !/^(0|[1-9]\d{0,18})$/.test(value.cursor)) return null;
  if (!Number.isSafeInteger(value.appliedMovementSequence) || (value.appliedMovementSequence as number) < 0) return null;
  try {
    if (BigInt(value.cursor) > BigInt(highWater)) return null;
  } catch {
    return null;
  }
  return {
    cursor: value.cursor,
    appliedMovementSequence: String(value.appliedMovementSequence),
  };
}
