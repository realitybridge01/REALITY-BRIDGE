import test from "node:test";
import assert from "node:assert/strict";
import { livenessPayload } from "../dist/system/health.js";

test("liveness response contract reports the service as healthy", () => {
  assert.deepEqual(livenessPayload(), {
    status: "ok",
    service: "reality-bridge-api",
    check: "liveness",
  });
});
