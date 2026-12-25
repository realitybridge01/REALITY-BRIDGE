import test from "node:test";
import assert from "node:assert/strict";
import { isKnownSpatialAckCursor, validateSpatialClientAck } from "../dist/engines/spatial/client-ack.js";

test("accepts valid acknowledgement without losing BIGINT cursor precision", () => {
  assert.deepEqual(validateSpatialClientAck({
    cursor: "90071992547409930", appliedMovementSequence: 42,
  }, "90071992547409931"), {
    cursor: "90071992547409930", appliedMovementSequence: "42",
  });
});

test("rejects a cursor beyond database high-water", () => {
  assert.equal(validateSpatialClientAck({ cursor: "13", appliedMovementSequence: 1 }, "12"), null);
});

test("rejects malformed cursor and movement sequence", () => {
  for (const cursor of ["", "-1", "1.2", "1e3", "01", "99999999999999999999"]) {
    assert.equal(validateSpatialClientAck({ cursor, appliedMovementSequence: 1 }, "20"), null);
  }
  for (const appliedMovementSequence of [-1, 1.5, Number.MAX_SAFE_INTEGER + 1, "2"]) {
    assert.equal(validateSpatialClientAck({ cursor: "2", appliedMovementSequence }, "20"), null);
  }
});

test("rejects malformed database high-water", () => {
  assert.equal(validateSpatialClientAck({ cursor: "1", appliedMovementSequence: 1 }, "bad"), null);
});


test("accepts only the zero sentinel or an exact durable event cursor", () => {
  assert.equal(isKnownSpatialAckCursor("0", null), true);
  assert.equal(isKnownSpatialAckCursor("42", "42"), true);
  assert.equal(isKnownSpatialAckCursor("41", "42"), false);
  assert.equal(isKnownSpatialAckCursor("43", null), false);
});
