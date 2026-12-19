/**
 * Places Service
 * Provider-agnostic place search. UI depends only on AppLocation results.
 * Uses Photon first, with free Nominatim fallback — no API key or paid provider.
 */

import { AppLocation } from '@/types/navigation';

const PHOTON_ENDPOINT = 'https://photon.komoot.io/api/';
const NOMINATIM_ENDPOINT = 'https://nominatim.openstreetmap.org/search';
const SEARCH_LIMIT = 10;
const REQUEST_TIMEOUT_MS = 8000;
const CACHE_LIMIT = 30;

const searchCache = new Map<string, AppLocation[]>();

type PhotonFeature = {
  geometry?: {
    coordinates?: [number, number];
  };
  properties?: {
    osm_id?: number;
    osm_type?: string;
    osm_key?: string;
    name?: string;
    street?: string;
    housenumber?: string;
    district?: string;
    city?: string;
    state?: string;
    country?: string;
    postcode?: string;
  };
};

type PhotonResponse = {
  features?: PhotonFeature[];
};

type NominatimResult = {
  place_id?: number;
  osm_id?: number;
  osm_type?: string;
  display_name?: string;
  lat?: string;
  lon?: string;
  name?: string;
  type?: string;
  address?: Record<string, string | undefined>;
};

type NominatimResponse = NominatimResult[];

export type PlaceSearchOptions = {
  latitude?: number;
  longitude?: number;
  signal?: AbortSignal;
};

function containsArabic(text: string): boolean {
  return /[\u0600-\u06FF]/u.test(text);
}

function buildAddress(props: NonNullable<PhotonFeature['properties']>): string | undefined {
  const parts = [
    [props.housenumber, props.street].filter(Boolean).join(' '),
    props.district,
    props.city,
    props.state,
    props.country,
  ].filter((part) => part && part.trim().length > 0);

  if (parts.length === 0) return undefined;
  return parts.join('، ');
}

function mapFeatureToLocation(feature: PhotonFeature, index: number): AppLocation | null {
  const coords = feature.geometry?.coordinates;
  const props = feature.properties;
  if (!coords || coords.length < 2 || !props) return null;

  const longitude = coords[0];
  const latitude = coords[1];
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) return null;

  const name = props.name?.trim() || props.street?.trim() || props.city?.trim();
  if (!name) return null;

  const address = buildAddress(props);
  const osmId = props.osm_id != null ? `${props.osm_type ?? 'n'}-${props.osm_id}` : `photon-${index}`;

  return {
    id: `place_${osmId}`,
    name,
    nameAr: name,
    nameEn: name,
    latitude,
    longitude,
    address,
    descriptionAr: address,
    descriptionEn: address,
  };
}

function mapNominatimResultToLocation(result: NominatimResult, index: number): AppLocation | null {
  const latitude = Number(result.lat);
  const longitude = Number(result.lon);
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) return null;

  const address = result.display_name?.trim();
  const name = result.name?.trim()
    || result.address?.amenity?.trim()
    || result.address?.road?.trim()
    || address?.split(',')[0]?.trim();
  if (!name) return null;

  const stableId = result.osm_id != null
    ? `${result.osm_type ?? 'osm'}-${result.osm_id}`
    : result.place_id != null
      ? `nominatim-${result.place_id}`
      : `nominatim-${index}-${latitude}-${longitude}`;

  return {
    id: `place_${stableId}`,
    name,
    nameAr: name,
    nameEn: name,
    latitude,
    longitude,
    address,
    descriptionAr: address,
    descriptionEn: address,
  };
}

function normalizeResults(locations: (AppLocation | null)[]): AppLocation[] {
  const seen = new Set<string>();
  return locations.filter((location): location is AppLocation => {
    if (!location || seen.has(location.id)) return false;
    seen.add(location.id);
    return true;
  }).slice(0, SEARCH_LIMIT);
}

function cacheKey(query: string, options: PlaceSearchOptions): string {
  const latitude = options.latitude?.toFixed(2) ?? '';
  const longitude = options.longitude?.toFixed(2) ?? '';
  return `${query.toLocaleLowerCase()}|${latitude}|${longitude}`;
}

function cacheResults(key: string, results: AppLocation[]): AppLocation[] {
  searchCache.delete(key);
  searchCache.set(key, results);
  while (searchCache.size > CACHE_LIMIT) {
    const oldestKey = searchCache.keys().next().value;
    if (!oldestKey) break;
    searchCache.delete(oldestKey);
  }
  return results;
}

async function fetchJsonWithTimeout<T>(
  url: string,
  options: RequestInit,
  externalSignal?: AbortSignal
): Promise<T> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  const abortExternal = () => controller.abort();
  if (externalSignal?.aborted) {
    controller.abort();
  } else {
    externalSignal?.addEventListener('abort', abortExternal, { once: true });
  }

  try {
    const response = await fetch(url, { ...options, signal: controller.signal });
    if (!response.ok) {
      throw new Error(`Place search failed (${response.status})`);
    }
    return (await response.json()) as T;
  } finally {
    clearTimeout(timeout);
    externalSignal?.removeEventListener('abort', abortExternal);
  }
}

function isAborted(signal?: AbortSignal): boolean {
  return Boolean(signal?.aborted);
}

async function searchPhoton(
  params: URLSearchParams,
  signal?: AbortSignal
): Promise<AppLocation[]> {
  const data = await fetchJsonWithTimeout<PhotonResponse>(
    `${PHOTON_ENDPOINT}?${params.toString()}`,
    {
      method: 'GET',
      headers: {
        Accept: 'application/json',
        'Accept-Language': 'ar,en',
      },
    },
    signal
  );
  return normalizeResults((data.features ?? []).map(mapFeatureToLocation));
}

async function searchNominatim(
  query: string,
  options: PlaceSearchOptions,
  signal?: AbortSignal
): Promise<AppLocation[]> {
  const params = new URLSearchParams({
    q: query,
    format: 'jsonv2',
    addressdetails: '1',
    limit: String(SEARCH_LIMIT),
    'accept-language': containsArabic(query) ? 'ar,en' : 'en,ar',
  });

  if (options.latitude != null && options.longitude != null) {
    const latitudeDelta = 0.5;
    const longitudeDelta = 0.5;
    params.set(
      'viewbox',
      `${options.longitude - longitudeDelta},${options.latitude + latitudeDelta},${options.longitude + longitudeDelta},${options.latitude - latitudeDelta}`
    );
  }

  const data = await fetchJsonWithTimeout<NominatimResponse>(
    `${NOMINATIM_ENDPOINT}?${params.toString()}`,
    {
      method: 'GET',
      headers: {
        Accept: 'application/json',
        'Accept-Language': containsArabic(query) ? 'ar,en' : 'en,ar',
        'User-Agent': 'AppCar/1.0 (OpenStreetMap place search)',
      },
    },
    signal
  );
  return normalizeResults(data.map(mapNominatimResultToLocation));
}

export async function searchPlaces(
  query: string,
  options: PlaceSearchOptions = {}
): Promise<AppLocation[]> {
  const trimmed = query.trim();
  if (trimmed.length < 2) return [];

  const key = cacheKey(trimmed, options);
  const cached = searchCache.get(key);
  if (cached) return cached;

  const params = new URLSearchParams({
    q: trimmed,
    limit: String(SEARCH_LIMIT),
    lang: containsArabic(trimmed) ? 'ar' : 'en',
  });

  if (
    options.latitude != null &&
    options.longitude != null &&
    Number.isFinite(options.latitude) &&
    Number.isFinite(options.longitude)
  ) {
    params.set('lat', String(options.latitude));
    params.set('lon', String(options.longitude));
  }

  try {
    const results = await searchPhoton(params, options.signal);
    return cacheResults(key, results);
  } catch (photonError) {
    if (isAborted(options.signal)) throw photonError;
    console.debug('[Places] Photon unavailable, trying Nominatim fallback');
    try {
      const results = await searchNominatim(trimmed, options, options.signal);
      return cacheResults(key, results);
    } catch (fallbackError) {
      if (isAborted(options.signal)) throw fallbackError;
      console.debug('[Places] Search failed', fallbackError);
      return [];
    }
  }
}
