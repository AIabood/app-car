/**
 * Nearby Places Service
 * Real POI lookup around the user's current GPS coordinates via OpenStreetMap Overpass.
 * This is a pre-navigation feature and does not replace the existing GPS driving logic.
 */

import { AppLocation } from '@/types/navigation';

export type NearbyCategory = 'cafe' | 'restaurant' | 'fuel' | 'parking' | 'shopping' | 'pharmacy';

export type NearbyPlace = {
  id: string;
  name: string;
  latitude: number;
  longitude: number;
  category: NearbyCategory;
  distanceMeters: number;
  address?: string;
};

export const NEARBY_CATEGORY_LABELS: Record<NearbyCategory, string> = {
  cafe: 'مقاهي',
  restaurant: 'مطاعم',
  fuel: 'وقود',
  parking: 'مواقف',
  shopping: 'تسوق',
  pharmacy: 'صيدليات',
};

const OVERPASS_ENDPOINT = 'https://overpass-api.de/api/interpreter';
const MAX_RESULTS = 8;

const CATEGORY_MAP: Record<NearbyCategory, string> = {
  cafe: '"amenity"="cafe"',
  restaurant: '"amenity"="restaurant"',
  fuel: '"amenity"="fuel"',
  parking: '"amenity"="parking"',
  shopping: '"shop"~"^(supermarket|mall|department_store|convenience)$"',
  pharmacy: '"amenity"="pharmacy"',
};

type OverpassElement = {
  type?: string;
  id?: number;
  lat?: number;
  lon?: number;
  center?: {
    lat?: number;
    lon?: number;
  };
  tags?: Record<string, string>;
};

type OverpassResponse = {
  elements?: OverpassElement[];
};

function toRad(value: number): number {
  return (value * Math.PI) / 180;
}

function haversineDistanceMeters(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const earthRadiusKm = 6371;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return (earthRadiusKm * c * 1000);
}

function cleanText(value?: string): string | undefined {
  if (!value) return undefined;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

function buildAddress(tags: Record<string, string> | undefined): string | undefined {
  if (!tags) return undefined;
  const addressParts = [
    cleanText(tags['addr:housenumber']),
    cleanText(tags['addr:street']),
    cleanText(tags['addr:city']),
    cleanText(tags['addr:district']),
    cleanText(tags['addr:country']),
  ].filter(Boolean) as string[];

  if (addressParts.length === 0) {
    return undefined;
  }

  return addressParts.join('، ');
}

function mapOverpassElement(element: OverpassElement, category: NearbyCategory): NearbyPlace | null {
  const rawLat = element.lat ?? element.center?.lat;
  const rawLon = element.lon ?? element.center?.lon;
  const tags = element.tags ?? {};

  if (!Number.isFinite(rawLat) || !Number.isFinite(rawLon)) {
    return null;
  }

  const lat = rawLat as number;
  const lon = rawLon as number;

  const name = cleanText(tags.name) ?? cleanText(tags.brand) ?? cleanText(tags.operator) ?? NEARBY_CATEGORY_LABELS[category];
  if (!name) {
    return null;
  }

  return {
    id: `${element.type ?? 'place'}-${element.id ?? `${lat}-${lon}`}`,
    name,
    latitude: lat,
    longitude: lon,
    category,
    distanceMeters: 0,
    address: buildAddress(tags),
  };
}

export function formatNearbyDistance(distanceMeters: number): string {
  if (!Number.isFinite(distanceMeters)) {
    return '0 م';
  }

  if (distanceMeters < 1000) {
    return `${Math.round(distanceMeters)} م`;
  }

  return `${(distanceMeters / 1000).toFixed(1)} كم`;
}

export async function getNearbyPlaces(
  latitude: number,
  longitude: number,
  category: NearbyCategory,
  options: { signal?: AbortSignal } = {}
): Promise<NearbyPlace[]> {
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) {
    return [];
  }

  const tag = CATEGORY_MAP[category];
  const query = `[out:json][timeout:25];(node[${tag}](around:2000,${latitude},${longitude});way[${tag}](around:2000,${latitude},${longitude});relation[${tag}](around:2000,${latitude},${longitude}););out center 30;>;out skel qt;`;

  try {
    const response = await fetch(OVERPASS_ENDPOINT, {
      method: 'POST',
      headers: {
        'User-Agent': 'AppCar/1.0 (Navigation App)',
      },
      body: `data=${encodeURIComponent(query)}`,
      signal: options.signal,
    });

    if (!response.ok) {
      throw new Error(`Nearby places request failed (${response.status})`);
    }

    const data = (await response.json()) as OverpassResponse;
    const elements = data.elements ?? [];

    const mapped = elements
      .map((element) => mapOverpassElement(element, category))
      .filter((item): item is NearbyPlace => item !== null)
      .map((item) => ({
        ...item,
        distanceMeters: haversineDistanceMeters(latitude, longitude, item.latitude, item.longitude),
      }))
      .sort((a, b) => a.distanceMeters - b.distanceMeters)
      .slice(0, MAX_RESULTS);

    return mapped;
  } catch (error) {
    // Silently ignore AbortError (normal when request is cancelled during component unmounting)
    if (error instanceof Error && error.name === 'AbortError') {
      return [];
    }
    // Silently handle network errors and server timeouts (5xx errors)
    // These are temporary server issues and should not clutter the console
    console.debug('[Nearby Places] API request failed (temporary server issue or network error), returning empty results');
    return [];
  }
}

export function toAppLocation(place: NearbyPlace): AppLocation {
  return {
    id: `nearby_${place.id}`,
    name: place.name,
    nameAr: place.name,
    nameEn: place.name,
    latitude: place.latitude,
    longitude: place.longitude,
    address: place.address,
    descriptionAr: place.address,
    descriptionEn: place.address,
  };
}
