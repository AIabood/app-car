/**
 * Traffic Camera Service
 * Real traffic camera detection from OpenStreetMap.
 * Filters cameras by relevance (ahead on route, nearby, etc.).
 */

import { TrafficCamera, RoutePoint } from '@/types/navigation';

const OVERPASS_ENDPOINTS = [
  'https://overpass-api.de/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter',
  'https://overpass.private.coffee/api/interpreter',
];
const CAMERA_SEARCH_RADIUS_M = 1000; // Search within 1km
const MAX_CAMERAS = 8; // Maximum cameras to return
const OVERPASS_TIMEOUT_MS = 12000;
export const CAMERA_EARLY_WARNING_DISTANCE_M = 500;
export const CAMERA_CLOSE_WARNING_DISTANCE_M = 300;
const ROUTE_MATCH_THRESHOLD_M = 60;

interface OverpassElement {
  type: string;
  id: number;
  lat?: number;
  lon?: number;
  center?: { lat: number; lon: number };
  tags?: Record<string, string>;
}

interface OverpassResponse {
  elements?: OverpassElement[];
}

/**
 * Get nearby traffic cameras from OpenStreetMap.
 * Filters by:
 * - Distance from current location
 * - Relevance to current route
 * - Direction of travel
 * Returns only the most relevant cameras (max 8).
 */
export async function getNearbyCameras(
  latitude: number,
  longitude: number,
  routeGeometry: RoutePoint[] | undefined,
  currentHeading?: number,
  options: { signal?: AbortSignal } = {}
): Promise<TrafficCamera[]> {
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) {
    return [];
  }

  try {
    // Query for speed cameras
    const query = `[out:json][timeout:10];
(
  node[highway=speed_camera](around:${CAMERA_SEARCH_RADIUS_M},${latitude},${longitude});
  way[highway=speed_camera](around:${CAMERA_SEARCH_RADIUS_M},${latitude},${longitude});
);
out center tags;`;

    console.debug('[TrafficCamera] Request started', { latitude, longitude });
    let data: OverpassResponse | null = null;
    let lastError: unknown;

    for (const endpoint of OVERPASS_ENDPOINTS) {
      if (options.signal?.aborted) return [];

      const requestController = new AbortController();
      const timeoutId = setTimeout(() => requestController.abort(), OVERPASS_TIMEOUT_MS);
      const abortExternal = () => requestController.abort();
      options.signal?.addEventListener('abort', abortExternal, { once: true });

      try {
        const requestInit: RequestInit = {
          method: 'POST',
          headers: {
            'User-Agent': 'AppCar/1.0 (Navigation App)',
            'Content-Type': 'application/x-www-form-urlencoded',
            Accept: 'application/json',
          },
          body: `data=${encodeURIComponent(query)}`,
          signal: requestController.signal,
        };

        let response = await fetch(endpoint, requestInit);
        if (!response.ok && response.status === 406) {
          response = await fetch(
            `${endpoint}?data=${encodeURIComponent(query)}`,
            {
              method: 'GET',
              headers: {
                'User-Agent': 'AppCar/1.0 (Navigation App)',
                Accept: 'application/json',
              },
              signal: requestController.signal,
            }
          );
        }

        console.debug('[TrafficCamera] HTTP status:', response.status, endpoint);
        if (!response.ok) {
          throw new Error(`Overpass request failed (${response.status})`);
        }

        data = (await response.json()) as OverpassResponse;
        break;
      } catch (error) {
        if (options.signal?.aborted) {
          return [];
        }
        lastError = error;
        console.debug('[TrafficCamera] Overpass endpoint unavailable, trying fallback:', endpoint);
      } finally {
        clearTimeout(timeoutId);
        options.signal?.removeEventListener('abort', abortExternal);
      }
    }

    if (!data) {
      throw lastError instanceof Error ? lastError : new Error('All Overpass endpoints failed');
    }

    const elements = data.elements ?? [];
    console.debug('[TrafficCamera] OSM elements received:', elements.length);

    if (elements.length === 0) {
      console.debug('[TrafficCamera] Speed camera nodes:', 0, 'ways:', 0);
      return [];
    }

    const speedCameraNodes = elements.filter((element) => element.type === 'node').length;
    const speedCameraWays = elements.filter((element) => element.type === 'way').length;
    console.debug('[TrafficCamera] Speed camera nodes:', speedCameraNodes, 'ways:', speedCameraWays);

    // Stage A: parse nearby OSM cameras before route filtering.
    const cameras: TrafficCamera[] = [];
    let parsedCandidateCount = 0;
    let onRouteCount = 0;
    let aheadCount = 0;

    for (const element of elements) {
      const loc = element.center || (element.type === 'node' ? { lat: element.lat, lon: element.lon } : null);
      if (!loc) continue;

      const distanceM = haversineDistanceMeters(latitude, longitude, loc.lat!, loc.lon!);

      // Skip cameras beyond search radius
      if (distanceM > CAMERA_SEARCH_RADIUS_M) {
        continue;
      }

      parsedCandidateCount += 1;

      // Determine if camera is ahead on the route
      const onRoute = isOnRoute(loc.lat!, loc.lon!, routeGeometry);
      if (!onRoute) {
        continue;
      }
      onRouteCount += 1;

      const cameraRouteIndex = getClosestRouteIndex(loc.lat!, loc.lon!, routeGeometry);
      const isAhead = isCameraAhead(
        latitude,
        longitude,
        loc.lat!,
        loc.lon!,
        routeGeometry,
        currentHeading,
        element.tags?.direction
      );
      if (isAhead) aheadCount += 1;

      const rawMaxspeed = element.tags?.maxspeed ? parseInt(element.tags.maxspeed, 10) : undefined;
      const maxspeedKmh = rawMaxspeed && !isNaN(rawMaxspeed) && rawMaxspeed > 0 ? rawMaxspeed : undefined;

      const camera: TrafficCamera = {
        id: `${element.type}-${element.id}`,
        latitude: loc.lat!,
        longitude: loc.lon!,
        distanceMeters: distanceM,
        maxspeedKmh,
        direction: element.tags?.direction,
        isAhead,
        inRoute: onRoute,
        onRoute,
        routeIndex: cameraRouteIndex,
      };

      cameras.push(camera);
    }

    // Sort by distance (closest first) and filter
    cameras.sort((a, b) => a.distanceMeters - b.distanceMeters);
    console.debug('[TrafficCamera] Parsed cameras:', parsedCandidateCount);
    console.debug('[TrafficCamera] Cameras on route:', onRouteCount, 'ahead:', aheadCount);
    return cameras.slice(0, MAX_CAMERAS);
  } catch (error) {
    // React Native may report an aborted fetch as TypeError or custom AbortError
    if (
      options.signal?.aborted ||
      (error instanceof Error &&
        (error.name === 'AbortError' ||
          error.name === 'CanceledError' ||
          error.message?.toLowerCase().includes('abort') ||
          error.message?.toLowerCase().includes('cancel')))
    ) {
      return [];
    }
    console.debug('[TrafficCamera] Error fetching cameras:', error);
    throw error;
  }
}

/**
 * Haversine distance between two points in meters.
 */
function haversineDistanceMeters(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6371000; // Earth radius in meters
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLon = ((lon2 - lon1) * Math.PI) / 180;
  const a = Math.sin(dLat / 2) * Math.sin(dLat / 2) + Math.cos((lat1 * Math.PI) / 180) * Math.cos((lat2 * Math.PI) / 180) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c;
}

/**
 * Determine if camera is ahead on the route.
 * Uses simple bearing calculation - if camera bearing matches route direction, it's ahead.
 */
function isCameraAhead(
  currentLat: number,
  currentLon: number,
  cameraLat: number,
  cameraLon: number,
  routeGeometry: RoutePoint[] | undefined,
  currentHeading?: number,
  cameraDirection?: string
): boolean {
  if (!routeGeometry || routeGeometry.length < 2) {
    return false;
  }

  // Find the closest point on the route to current GPS
  let closestIdx = 0;
  let closestDist = Infinity;

  for (let i = 0; i < routeGeometry.length; i++) {
    const dist = haversineDistanceMeters(currentLat, currentLon, routeGeometry[i].latitude, routeGeometry[i].longitude);
    if (dist < closestDist) {
      closestDist = dist;
      closestIdx = i;
    }
  }

  // If camera is ahead in the route (higher index), it is ahead.
  // Find closest point to camera on route
  let cameraClosestIdx = 0;
  let cameraClosestDist = Infinity;

  for (let i = 0; i < routeGeometry.length; i++) {
    const dist = haversineDistanceMeters(cameraLat, cameraLon, routeGeometry[i].latitude, routeGeometry[i].longitude);
    if (dist < cameraClosestDist) {
      cameraClosestDist = dist;
      cameraClosestIdx = i;
    }
  }

  if (cameraClosestIdx <= closestIdx) {
    return false;
  }

  const routeBearing = calculateRouteBearing(routeGeometry, closestIdx);
  const travelBearing = Number.isFinite(currentHeading) && currentHeading !== undefined && currentHeading >= 0
    ? currentHeading
    : routeBearing;

  if (cameraDirection && !directionMatches(cameraDirection, travelBearing, routeBearing)) {
    return false;
  }

  return bearingDifference(travelBearing, calculateBearing(currentLat, currentLon, cameraLat, cameraLon)) <= 100;
}

function getClosestRouteIndex(latitude: number, longitude: number, routeGeometry?: RoutePoint[]): number | undefined {
  if (!routeGeometry || routeGeometry.length < 2) return undefined;

  let closestIndex = 0;
  let closestDistance = Infinity;
  routeGeometry.forEach((point, index) => {
    const distance = haversineDistanceMeters(latitude, longitude, point.latitude, point.longitude);
    if (distance < closestDistance) {
      closestDistance = distance;
      closestIndex = index;
    }
  });
  return closestIndex;
}

/**
 * Check if camera is on or very near the route.
 */
function isOnRoute(cameraLat: number, cameraLon: number, routeGeometry: RoutePoint[] | undefined): boolean {
  if (!routeGeometry || routeGeometry.length < 2) {
    return false;
  }

  // Check distance from camera to each route segment.

  for (let i = 0; i < routeGeometry.length - 1; i++) {
    const segment = {
      lat1: routeGeometry[i].latitude,
      lon1: routeGeometry[i].longitude,
      lat2: routeGeometry[i + 1].latitude,
      lon2: routeGeometry[i + 1].longitude,
    };

    const distToSegment = distanceToLineSegment(cameraLat, cameraLon, segment.lat1, segment.lon1, segment.lat2, segment.lon2);

    if (distToSegment < ROUTE_MATCH_THRESHOLD_M) {
      return true;
    }
  }

  return false;
}

/**
 * Calculate perpendicular distance from point to line segment.
 */
function distanceToLineSegment(
  lat: number,
  lon: number,
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number
): number {
  // Convert to rough Cartesian for distance calc
  const dLat = lat2 - lat1;
  const dLon = lon2 - lon1;
  const pLat = lat - lat1;
  const pLon = lon - lon1;

  const dotProduct = pLat * dLat + pLon * dLon;
  const squaredLength = dLat * dLat + dLon * dLon;

  let t = -1;
  if (squaredLength !== 0) {
    t = dotProduct / squaredLength;
  }

  // Clamp t between 0 and 1
  t = Math.max(0, Math.min(1, t));

  const closestLat = lat1 + t * dLat;
  const closestLon = lon1 + t * dLon;

  return haversineDistanceMeters(lat, lon, closestLat, closestLon);
}

/**
 * Calculate bearing from point A to point B.
 * Returns bearing in degrees (0-360, where 0 = North, 90 = East, etc.)
 */
function calculateBearing(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const dLon = lon2 - lon1;
  const y = Math.sin((dLon * Math.PI) / 180) * Math.cos((lat2 * Math.PI) / 180);
  const x = Math.cos((lat1 * Math.PI) / 180) * Math.sin((lat2 * Math.PI) / 180) - Math.sin((lat1 * Math.PI) / 180) * Math.cos((lat2 * Math.PI) / 180) * Math.cos((dLon * Math.PI) / 180);
  const bearing = Math.atan2(y, x);
  return ((bearing * 180) / Math.PI + 360) % 360;
}

function calculateRouteBearing(routeGeometry: RoutePoint[], index: number): number {
  const start = routeGeometry[Math.min(index, routeGeometry.length - 2)];
  const end = routeGeometry[Math.min(index + 1, routeGeometry.length - 1)];
  return calculateBearing(start.latitude, start.longitude, end.latitude, end.longitude);
}

function bearingDifference(first: number, second: number): number {
  const difference = Math.abs(first - second) % 360;
  return difference > 180 ? 360 - difference : difference;
}

function directionMatches(direction: string, travelBearing: number, routeBearing: number): boolean {
  const normalized = direction.trim().toLowerCase();
  if (normalized === 'forward') return true;
  if (normalized === 'backward' || normalized === 'reverse') return false;

  const numericDirection = Number.parseFloat(normalized);
  const cameraBearing = Number.isFinite(numericDirection)
    ? numericDirection
    : ({ n: 0, north: 0, ne: 45, northeast: 45, e: 90, east: 90, se: 135, southeast: 135, s: 180, south: 180, sw: 225, southwest: 225, w: 270, west: 270, nw: 315, northwest: 315 } as Record<string, number>)[normalized];

  if (!Number.isFinite(cameraBearing)) {
    return true;
  }

  return bearingDifference(cameraBearing, travelBearing) <= 70 || bearingDifference(cameraBearing, routeBearing) <= 70;
}

/**
 * Get displayed distance for camera warning.
 */
export function formatCameraDistance(distanceMeters: number): string {
  if (distanceMeters < 1000) {
    return `${Math.round(distanceMeters)} م`;
  }
  return `${(distanceMeters / 1000).toFixed(1)} كم`;
}
