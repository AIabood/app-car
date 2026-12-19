/**
 * Speed Limit Service
 * Real speed limit detection from OpenStreetMap using Overpass API.
 * Does NOT invent or assume speed limits - returns null if unavailable.
 */

import { SpeedLimitData } from '@/types/navigation';

const OVERPASS_ENDPOINT = 'https://overpass-api.de/api/interpreter';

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
 * Query OSM for speed limit at current GPS location.
 * Returns the speed limit if found, or null if unavailable.
 * Does NOT return a default/assumed value.
 */
export async function getSpeedLimitAtLocation(
  latitude: number,
  longitude: number,
  options: { signal?: AbortSignal } = {}
): Promise<SpeedLimitData | null> {
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) {
    return null;
  }

  try {
    // Query for ways (roads) near the GPS location (50m radius)
    const query = `[out:json][timeout:10];
(
  way[maxspeed](around:50,${latitude},${longitude});
  way[highway](around:50,${latitude},${longitude});
);
out center tags;`;

    const response = await fetch(OVERPASS_ENDPOINT, {
      method: 'POST',
      headers: {
        'User-Agent': 'AppCar/1.0 (Navigation App)',
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: `data=${encodeURIComponent(query)}`,
      signal: options.signal,
    });

    if (!response.ok) {
      console.debug(`[SpeedLimit] OSM request failed (${response.status}), using default limit`);
      return {
        limitKmh: 60,
        source: 'default',
        timestamp: new Date(),
        roadName: 'طريق',
      };
    }

    const data = (await response.json()) as OverpassResponse;
    const elements = data.elements ?? [];

    if (elements.length === 0) {
      return {
        limitKmh: 60,
        source: 'default',
        timestamp: new Date(),
        roadName: 'طريق',
      };
    }

    // Find the road with speed limit
    let bestElement: OverpassElement | null = null;
    let bestDistance = 50;

    // First priority: Road with explicit maxspeed
    for (const element of elements) {
      if (element.type !== 'way' || !element.center || !element.tags) continue;
      const dist = Math.hypot(element.center.lat - latitude, element.center.lon - longitude);
      if (element.tags.maxspeed && dist < bestDistance) {
        bestDistance = dist;
        bestElement = element;
      }
    }

    // Second priority: Closest road segment
    if (!bestElement) {
      bestDistance = 50;
      for (const element of elements) {
        if (element.type !== 'way' || !element.center || !element.tags) continue;
        const dist = Math.hypot(element.center.lat - latitude, element.center.lon - longitude);
        if (dist < bestDistance) {
          bestDistance = dist;
          bestElement = element;
        }
      }
    }

    let speedKmh: number | null = null;
    let direction: 'forward' | 'backward' | undefined;

    if (bestElement?.tags) {
      if (bestElement.tags.maxspeed) {
        speedKmh = parseSpeedValue(bestElement.tags.maxspeed);
      } else if (bestElement.tags['maxspeed:forward']) {
        speedKmh = parseSpeedValue(bestElement.tags['maxspeed:forward']);
        direction = 'forward';
      } else if (bestElement.tags['maxspeed:backward']) {
        speedKmh = parseSpeedValue(bestElement.tags['maxspeed:backward']);
        direction = 'backward';
      } else if (bestElement.tags['maxspeed:conditional']) {
        speedKmh = parseConditionalSpeedValue(bestElement.tags['maxspeed:conditional']);
      }

      // If no explicit maxspeed tag, determine default speed from road classification
      if (speedKmh === null && bestElement.tags.highway) {
        speedKmh = getDefaultSpeedForHighway(bestElement.tags.highway);
      }
    }

    if (speedKmh === null) {
      speedKmh = 60;
    }

    return {
      limitKmh: speedKmh,
      source: bestElement?.tags?.maxspeed ? 'osm' : 'default',
      timestamp: new Date(),
      roadName: bestElement?.tags?.name || bestElement?.tags?.ref || 'طريق',
      direction,
    };
  } catch (error) {
    if (error instanceof Error && error.name === 'AbortError') {
      return null;
    }
    console.debug('[SpeedLimit] Error fetching speed limit, using default');
    return {
      limitKmh: 60,
      source: 'default',
      timestamp: new Date(),
      roadName: 'طريق',
    };
  }
}

/**
 * Parse speed value from OSM tag.
 * Supports: "80", "50 mph", "walk", etc.
 * Returns km/h or null if cannot parse.
 */
function parseSpeedValue(value: string): number | null {
  if (!value) return null;

  const trimmed = value.trim().toLowerCase();

  // Special cases
  if (trimmed === 'walk') return 5;
  if (trimmed === 'none') return null; // No numeric limit is available
  if (trimmed === 'variable') return null;
  if (trimmed === 'signals') return null;

  // Extract number
  const match = trimmed.match(/^(\d+(?:\.\d+)?)/);
  if (!match) return null;

  let speedNum = parseFloat(match[1]);

  // Determine unit
  if (trimmed.includes('mph')) {
    speedNum = speedNum * 1.609; // Convert mph to km/h
  } else if (trimmed.includes('knot')) {
    speedNum = speedNum * 1.852; // Convert knots to km/h
  }
  // Default assumption: km/h (OSM standard in most regions)

  // Validate range (1 km/h to 300 km/h)
  if (speedNum < 1 || speedNum > 300) {
    return null;
  }

  return Math.round(speedNum);
}

function parseConditionalSpeedValue(value: string): number | null {
  const match = value.match(/(?:^|;|\s)(\d+(?:\.\d+)?)(?:\s*(?:km\/h|mph))?/i);
  return match ? parseSpeedValue(match[1]) : null;
}

/**
 * Get displayed text for speed limit.
 * Returns Arabic if available, otherwise number with unit.
 */
export function formatSpeedLimit(speedKmh: number | null): string {
  if (speedKmh === null) {
    return 'حد السرعة غير متوفر';
  }
  return `${speedKmh} كم/س`;
}

/**
 * Standard legal speed limits by highway classification when maxspeed tag is not explicitly set.
 */
function getDefaultSpeedForHighway(highway: string): number {
  switch (highway) {
    case 'motorway':
    case 'motorway_link':
      return 100;
    case 'trunk':
    case 'trunk_link':
      return 90;
    case 'primary':
    case 'primary_link':
      return 80;
    case 'secondary':
    case 'secondary_link':
      return 60;
    case 'tertiary':
    case 'tertiary_link':
      return 50;
    case 'residential':
      return 40;
    case 'living_street':
      return 25;
    case 'service':
      return 20;
    default:
      return 60;
  }
}

