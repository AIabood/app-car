/**
 * Route Service
 * Fetches real road-based route geometry from OSRM (Project OSRM — free, no API key required).
 * Returns actual driving route polyline coordinates plus real distance, duration, and turn-by-turn steps.
 *
 * OSRM Public Server: https://router.project-osrm.org
 */

import { RoutePoint } from '@/types/navigation';

const OSRM_BASE = 'https://router.project-osrm.org/route/v1/driving';

/** Maneuver type from OSRM */
export type ManeuverType = 
  | 'turn' | 'new name' | 'depart' | 'arrive'
  | 'merge' | 'ramp' | 'on ramp' | 'off ramp'
  | 'fork' | 'end of road' | 'continue' | 'roundabout'
  | 'rotary' | 'roundabout turn' | 'notification' | 'exit roundabout';

/** Direction type (left, right, etc.) */
export type ManeuverDirection = 'uturn' | 'sharp right' | 'right' | 'slight right' | 'straight' | 'slight left' | 'left' | 'sharp left';

/** Single navigation step from OSRM */
export interface RouteStep {
  stepIndex: number;
  distanceM: number;
  durationS: number;
  name: string; // Street/road name
  maneuver: {
    type: ManeuverType;
    direction?: ManeuverDirection;
    angle?: number;
  };
  /** Generated Arabic instruction for this step */
  instruction: string;
  /** Geometry points for this step */
  geometry?: RoutePoint[];
}

export type RouteResult = {
  /** Array of lat/lng points forming the road-based route polyline. */
  points: RoutePoint[];
  /** Real road distance in kilometers. */
  distanceKm: number;
  /** Real driving duration in minutes. */
  durationMinutes: number;
  /** Turn-by-turn navigation steps */
  steps?: RouteStep[];
};

type OsrmResponse = {
  code: string;
  routes?: {
    distance: number; // meters
    duration: number; // seconds
    geometry?: {
      coordinates?: [number, number][]; // [lng, lat] pairs
    };
    legs?: {
      steps?: {
        distance: number; // meters
        duration: number; // seconds
        name: string;
        maneuver?: {
          type: string;
          direction?: string;
          angle?: number;
        };
        geometry?: {
          coordinates?: [number, number][];
        };
      }[];
    }[];
  }[];
};

/**
 * Generate Arabic instruction from OSRM step data
 */
function generateArabicInstruction(
  maneuverType: ManeuverType,
  maneuverDirection: ManeuverDirection | undefined,
  roadName: string
): string {
  const hasName = roadName && roadName !== '';

  // Map maneuver type + direction to Arabic instruction
  const directionMap: Record<ManeuverDirection, string> = {
    'sharp left': 'انعطف بشدة يساراً',
    'left': 'انعطف يساراً',
    'slight left': 'انعطف قليلاً يساراً',
    'straight': 'استمر للأمام',
    'slight right': 'انعطف قليلاً يميناً',
    'right': 'انعطف يميناً',
    'sharp right': 'انعطف بشدة يميناً',
    'uturn': 'قم بالدوران',
  };

  const maneuverMap: Record<ManeuverType, string> = {
    'turn': maneuverDirection ? directionMap[maneuverDirection] : 'انعطف',
    'new name': `تابع على ${hasName ? roadName : 'نفس الطريق'}`,
    'depart': 'ابدأ من الموقع الحالي',
    'arrive': 'وصلت إلى وجهتك',
    'merge': 'ادمج مع الطريق الرئيسي',
    'ramp': 'خذ المنحدر',
    'on ramp': 'خذ مسلك الدخول',
    'off ramp': 'خذ مسلك الخروج',
    'fork': 'اختر المسار',
    'end of road': 'انتهى الطريق',
    'continue': 'استمر للأمام',
    'roundabout': 'ادخل الدوار',
    'rotary': 'ادخل الدوار',
    'roundabout turn': 'اترك الدوار',
    'notification': 'ملاحظة',
    'exit roundabout': 'اترك الدوار',
  };

  let instruction = maneuverMap[maneuverType] || 'استمر';
  
  // Add street name if available and maneuver is not depart/arrive
  if (hasName && maneuverType !== 'depart' && maneuverType !== 'arrive') {
    instruction = `${instruction} على ${roadName}`;
  }

  return instruction;
}

/**
 * Parse OSRM steps into RouteStep array
 */
function parseOsrmSteps(legsData: any[]): RouteStep[] {
  const steps: RouteStep[] = [];
  let stepIndex = 0;

  if (!legsData || !Array.isArray(legsData)) {
    return steps;
  }

  for (const leg of legsData) {
    if (!leg.steps || !Array.isArray(leg.steps)) {
      continue;
    }

    for (const step of leg.steps) {
      const maneuverType = (step.maneuver?.type || 'continue') as ManeuverType;
      const maneuverDirection = step.maneuver?.direction as ManeuverDirection | undefined;
      const roadName = step.name || '';

      // Parse step geometry
      const geometry: RoutePoint[] = [];
      if (step.geometry?.coordinates) {
        const coords = step.geometry.coordinates;
        if (Array.isArray(coords)) {
          for (const [lng, lat] of coords) {
            geometry.push({ latitude: lat, longitude: lng });
          }
        }
      }

      const routeStep: RouteStep = {
        stepIndex,
        distanceM: step.distance || 0,
        durationS: step.duration || 0,
        name: roadName,
        maneuver: {
          type: maneuverType,
          direction: maneuverDirection,
          angle: step.maneuver?.angle,
        },
        instruction: generateArabicInstruction(maneuverType, maneuverDirection, roadName),
        geometry: geometry.length > 0 ? geometry : undefined,
      };

      steps.push(routeStep);
      stepIndex++;
    }
  }

  return steps;
}

/**
 * Fetches a real driving route between two coordinates using OSRM.
 *
 * @param start   Origin coordinates
 * @param end     Destination coordinates
 * @param signal  Optional AbortSignal for request cancellation
 * @returns       RouteResult with road geometry, distance, and duration
 * @throws        Error if network request fails or OSRM returns no route
 */
export async function fetchRoute(
  start: RoutePoint,
  end: RoutePoint,
  signal?: AbortSignal
): Promise<RouteResult> {
  // OSRM coordinate format: lng,lat (note: longitude first)
  const coords = `${start.longitude},${start.latitude};${end.longitude},${end.latitude}`;
  // Include steps=true to get turn-by-turn instructions
  const url = `${OSRM_BASE}/${coords}?overview=full&geometries=geojson&steps=true`;

  const response = await fetch(url, {
    method: 'GET',
    headers: { Accept: 'application/json' },
    signal,
  });

  if (!response.ok) {
    throw new Error(`OSRM request failed (HTTP ${response.status})`);
  }

  const data = (await response.json()) as OsrmResponse;

  if (data.code !== 'Ok' || !data.routes || data.routes.length === 0) {
    throw new Error(`OSRM returned no routes (code: ${data.code})`);
  }

  const route = data.routes[0];
  const geometryCoords = route.geometry?.coordinates ?? [];

  // Convert OSRM [lng, lat] pairs → { latitude, longitude } objects
  const points: RoutePoint[] = geometryCoords.map(([lng, lat]) => ({
    latitude: lat,
    longitude: lng,
  }));

  // Fall back to straight-line endpoints if OSRM geometry is empty
  if (points.length < 2) {
    points.push(start, end);
  }

  const distanceKm = Math.round((route.distance / 1000) * 10) / 10;
  const durationMinutes = Math.max(1, Math.round(route.duration / 60));

  // Parse turn-by-turn steps
  const steps = parseOsrmSteps(route.legs || []);

  return { points, distanceKm, durationMinutes, steps };
}
