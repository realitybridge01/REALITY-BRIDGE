import type { SpatialNavigationRoutePlan } from "./navigation-route.js";

export interface SpatialNavigationProgressRequest {
  route: SpatialNavigationRoutePlan;
  position: { x: number; y: number };
  nextWaypointIndex: number;
  reachRadiusM?: number;
  maxDeviationM?: number;
}

export interface SpatialNavigationProgressResult {
  status: "segment_in_progress" | "waypoint_reached" | "route_completed" | "off_route";
  nextWaypointIndex: number;
  waypointCount: number;
  distanceToWaypointM: number;
  crossTrackDistanceM: number;
}

const MAX_WAYPOINTS = 512;
const MAX_COORDINATE = 1_000_000;
const EPSILON = 1e-9;

function distance(a: { x: number; y: number }, b: { x: number; y: number }): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

function segmentDistance(point: { x: number; y: number }, start: { x: number; y: number }, end: { x: number; y: number }): number {
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  const lengthSquared = dx * dx + dy * dy;
  if (lengthSquared <= EPSILON) return distance(point, start);
  const t = Math.max(0, Math.min(1, ((point.x - start.x) * dx + (point.y - start.y) * dy) / lengthSquared));
  return distance(point, { x: start.x + t * dx, y: start.y + t * dy });
}

function flattenRoute(route: SpatialNavigationRoutePlan): Array<{ x: number; y: number }> {
  if (!route || !Array.isArray(route.roomSegments) || !Array.isArray(route.portalSteps)
    || (route.status !== "route_found" && route.status !== "same_room")) {
    throw new Error("spatial_navigation_progress_route_invalid");
  }
  const points: Array<{ x: number; y: number }> = [];
  const append = (point: { x: number; y: number }) => {
    if (!point || !Number.isFinite(point.x) || !Number.isFinite(point.y)
      || Math.abs(point.x) > MAX_COORDINATE || Math.abs(point.y) > MAX_COORDINATE) {
      throw new Error("spatial_navigation_progress_route_invalid");
    }
    const previous = points[points.length - 1];
    if (!previous || distance(previous, point) > EPSILON) points.push({ x: point.x, y: point.y });
    if (points.length > MAX_WAYPOINTS) throw new Error("spatial_navigation_progress_waypoint_limit_exceeded");
  };

  for (let index = 0; index < route.roomSegments.length; index++) {
    const segment = route.roomSegments[index];
    if (!segment || !Array.isArray(segment.points) || segment.points.length === 0) {
      throw new Error("spatial_navigation_progress_route_invalid");
    }
    for (const point of segment.points) append(point);
    const portal = route.portalSteps[index];
    if (portal) {
      if (!Array.isArray(portal.waypoints) || portal.waypoints.length !== 3) {
        throw new Error("spatial_navigation_progress_route_invalid");
      }
      for (const waypoint of portal.waypoints) append(waypoint);
    }
  }
  if (route.portalSteps.length > Math.max(0, route.roomSegments.length - 1)) {
    throw new Error("spatial_navigation_progress_route_invalid");
  }
  return points;
}

/**
 * Evaluates bounded client-reported progress against a server-planned route.
 * It never moves an avatar, persists progress, or authorizes movement.
 */
export function evaluateSpatialNavigationProgress(input: SpatialNavigationProgressRequest): SpatialNavigationProgressResult {
  if (!input || !input.position || !Number.isFinite(input.position.x) || !Number.isFinite(input.position.y)
    || Math.abs(input.position.x) > MAX_COORDINATE || Math.abs(input.position.y) > MAX_COORDINATE
    || !Number.isInteger(input.nextWaypointIndex) || input.nextWaypointIndex < 0) {
    throw new Error("spatial_navigation_progress_request_invalid");
  }
  const reachRadius = input.reachRadiusM ?? 0.45;
  const maxDeviation = input.maxDeviationM ?? 2.0;
  if (!Number.isFinite(reachRadius) || reachRadius <= 0 || reachRadius > 3
    || !Number.isFinite(maxDeviation) || maxDeviation < reachRadius || maxDeviation > 10) {
    throw new Error("spatial_navigation_progress_options_invalid");
  }

  const points = flattenRoute(input.route);
  if (input.nextWaypointIndex > points.length) throw new Error("spatial_navigation_progress_index_invalid");
  if (points.length === 0) throw new Error("spatial_navigation_progress_route_empty");
  if (input.nextWaypointIndex === points.length) {
    return { status: "route_completed", nextWaypointIndex: points.length, waypointCount: points.length, distanceToWaypointM: 0, crossTrackDistanceM: 0 };
  }

  let index = input.nextWaypointIndex;
  let distanceToWaypoint = distance(input.position, points[index]!);
  let crossTrackDistance = index === 0 ? distanceToWaypoint : segmentDistance(input.position, points[index - 1]!, points[index]!);

  if (crossTrackDistance > maxDeviation) {
    return { status: "off_route", nextWaypointIndex: index, waypointCount: points.length, distanceToWaypointM: distanceToWaypoint, crossTrackDistanceM: crossTrackDistance };
  }

  let advanced = false;
  while (index < points.length && distance(input.position, points[index]!) <= reachRadius) {
    index++;
    advanced = true;
  }
  if (index === points.length) {
    return { status: "route_completed", nextWaypointIndex: index, waypointCount: points.length, distanceToWaypointM: 0, crossTrackDistanceM: 0 };
  }
  distanceToWaypoint = distance(input.position, points[index]!);
  crossTrackDistance = index === 0 ? distanceToWaypoint : segmentDistance(input.position, points[index - 1]!, points[index]!);
  if (crossTrackDistance > maxDeviation) {
    return { status: "off_route", nextWaypointIndex: index, waypointCount: points.length, distanceToWaypointM: distanceToWaypoint, crossTrackDistanceM: crossTrackDistance };
  }
  return {
    status: advanced ? "waypoint_reached" : "segment_in_progress",
    nextWaypointIndex: index,
    waypointCount: points.length,
    distanceToWaypointM: distanceToWaypoint,
    crossTrackDistanceM: crossTrackDistance,
  };
}
