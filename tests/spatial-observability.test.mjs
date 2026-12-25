import test from "node:test";
import assert from "node:assert/strict";
import {
  incrementSpatialMetric,
  observeSpatialDuration,
  spatialMetricsSnapshot,
  spatialMetricsInstanceId,
} from "../dist/engines/spatial/observability.js";

test("spatial metrics expose bounded aggregate counters and gauges", () => {
  incrementSpatialMetric("dispatcher_polls");
  incrementSpatialMetric("dispatcher_polls", 2);
  incrementSpatialMetric("dispatcher_polls", -1);
  const snapshot = spatialMetricsSnapshot({ activeWorlds: 3, activeStreams: 12 }) as any;
  assert.equal(snapshot.counters.dispatcher_polls, 3);
  assert.equal(snapshot.gauges.activeWorlds, 3);
  assert.equal(snapshot.gauges.activeStreams, 12);
  assert.equal(snapshot.instanceId, spatialMetricsInstanceId);
});

test("spatial duration metrics reject invalid values and calculate aggregates", () => {
  observeSpatialDuration("dispatcher_poll", 10);
  observeSpatialDuration("dispatcher_poll", 30);
  observeSpatialDuration("dispatcher_poll", Number.NaN);
  const snapshot = spatialMetricsSnapshot({ activeWorlds: 0, activeStreams: 0 }) as any;
  assert.deepEqual(snapshot.durations.dispatcher_poll, {
    count: 2, totalMs: 40, maxMs: 30, averageMs: 20,
  });
});

test("metrics contain no world, identity, or coordinate labels", () => {
  const snapshot = JSON.stringify(spatialMetricsSnapshot({ activeWorlds: 1, activeStreams: 1 }));
  assert.equal(snapshot.includes("identityId"), false);
  assert.equal(snapshot.includes("worldId"), false);
  assert.equal(snapshot.includes("latitude"), false);
  assert.equal(snapshot.includes("longitude"), false);
});
