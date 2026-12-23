export function livenessPayload() {
  return { status: "ok" as const, service: "reality-bridge-api", check: "liveness" as const };
}
