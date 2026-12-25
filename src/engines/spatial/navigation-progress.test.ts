import assert from "node:assert/strict";
import test from "node:test";
import { evaluateSpatialNavigationProgress } from "./navigation-progress.js";
import type { SpatialNavigationRoutePlan } from "./navigation-route.js";

const route: SpatialNavigationRoutePlan = {
  status: "same_room",
  roomIds: ["room-a"],
  roomSegments: [{ roomId: "room-a", points: [{ x: 0, y: 0 }, { x: 5, y: 0 }, { x: 10, y: 0 }], distanceM: 10, expandedNodes: 2 }],
  portalSteps: [],
  totalDistanceM: 10,
};

test("reports progress while the avatar follows the active segment", () => {
  const result = evaluateSpatialNavigationProgress({ route, position: { x: 2, y: 0.2 }, nextWaypointIndex: 1 });
  assert.equal(result.status, "segment_in_progress");
  assert.equal(result.nextWaypointIndex, 1);
  assert.ok(result.crossTrackDistanceM < 0.21);
});

test("advances a reached waypoint without skipping an unreached one", () => {
  const result = evaluateSpatialNavigationProgress({ route, position: { x: 5.1, y: 0 }, nextWaypointIndex: 1 });
  assert.equal(result.status, "waypoint_reached");
  assert.equal(result.nextWaypointIndex, 2);
});

test("marks route complete at the final waypoint", () => {
  const result = evaluateSpatialNavigationProgress({ route, position: { x: 10, y: 0 }, nextWaypointIndex: 2 });
  assert.equal(result.status, "route_completed");
  assert.equal(result.nextWaypointIndex, 3);
});

test("detects deviation beyond the configured corridor", () => {
  const result = evaluateSpatialNavigationProgress({ route, position: { x: 2, y: 4 }, nextWaypointIndex: 1 });
  assert.equal(result.status, "off_route");
  assert.equal(result.nextWaypointIndex, 1);
});

test("rejects unbounded or malformed progress input", () => {
  assert.throws(() => evaluateSpatialNavigationProgress({ route, position: { x: 0, y: 0 }, nextWaypointIndex: -1 }), /progress_request_invalid/);
  assert.throws(() => evaluateSpatialNavigationProgress({ route, position: { x: 0, y: 0 }, nextWaypointIndex: 0, maxDeviationM: 20 }), /progress_options_invalid/);
});

test("includes portal approach, threshold and exit in route order", () => {
  const crossRoom: SpatialNavigationRoutePlan = {
    status: "route_found",
    roomIds: ["a", "b"],
    roomSegments: [
      { roomId: "a", points: [{ x: 0, y: 0 }, { x: 4, y: 0 }], distanceM: 4, expandedNodes: 1 },
      { roomId: "b", points: [{ x: 6, y: 0 }, { x: 10, y: 0 }], distanceM: 4, expandedNodes: 1 },
    ],
    portalSteps: [{ fromRoomId: "a", toRoomId: "b", wallId: "wall-1", openingIndex: 0, waypoints: [
      { x: 4, y: 0, z: 0 }, { x: 5, y: 0, z: 0 }, { x: 6, y: 0, z: 0 },
    ] }],
    totalDistanceM: 8,
  };
  const result = evaluateSpatialNavigationProgress({ route: crossRoom, position: { x: 5, y: 0 }, nextWaypointIndex: 2 });
  assert.equal(result.status, "waypoint_reached");
  assert.equal(result.nextWaypointIndex, 3);
});
