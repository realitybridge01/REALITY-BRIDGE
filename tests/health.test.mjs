import test from "node:test";
import assert from "node:assert/strict";
test("liveness endpoint returns service status", async () => { const response = await fetch("http://127.0.0.1:3000/health/live"); assert.equal(response.status, 200); const body = await response.json(); assert.equal(body.status, "ok"); assert.equal(body.check, "liveness"); });
