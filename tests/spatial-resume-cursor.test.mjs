import test from "node:test";
import assert from "node:assert/strict";
import { resolveSpatialResumeCursor } from "../dist/engines/spatial/event-cursor.js";

test("resume never regresses behind a cursor acknowledged by this session", () => {
  assert.equal(resolveSpatialResumeCursor("10", "18", "20"), "18");
});
test("resume preserves a newer browser cursor", () => {
  assert.equal(resolveSpatialResumeCursor("19", "18", "20"), "19");
});
test("resume ignores a persisted acknowledgement beyond current high-water", () => {
  assert.equal(resolveSpatialResumeCursor("10", "21", "20"), "10");
});
test("resume uses persisted acknowledgement when browser cursor is missing", () => {
  assert.equal(resolveSpatialResumeCursor(undefined, "18", "20"), "18");
});
test("resume falls back to high-water for malformed browser and persisted cursors", () => {
  assert.equal(resolveSpatialResumeCursor("bad", "also-bad", "20"), "20");
});
test("resume preserves BIGINT precision", () => {
  assert.equal(resolveSpatialResumeCursor("90071992547409929", "90071992547409930", "90071992547409931"), "90071992547409930");
});
test("resume rejects malformed database high-water", () => {
  assert.throws(() => resolveSpatialResumeCursor("1", "1", "not-a-cursor"), /spatial_event_cursor_invalid/);
});
