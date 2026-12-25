export function isSpatialListenerGenerationCurrent(
  stopped: boolean,
  generation: number,
  currentGeneration: number,
): boolean {
  return !stopped && generation === currentGeneration;
}

export function canScheduleSpatialListenerReconnect(
  stopped: boolean,
  generation: number,
  currentGeneration: number,
  reconnectPending: boolean,
): boolean {
  return isSpatialListenerGenerationCurrent(stopped, generation, currentGeneration) && !reconnectPending;
}
