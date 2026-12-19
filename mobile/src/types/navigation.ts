/**
 * Navigation Types
 * Unified location model for GPS, search results, start, and destination.
 */
import type { RouteStep } from '@/services/route.service';

/** Navigation Types
 * Unified location model for GPS, search results, start, and destination.
 */

export type LocationSelectionMode = 'START' | 'DESTINATION';

/** A single geographic coordinate point used for route geometry. */
export interface RoutePoint {
  latitude: number;
  longitude: number;
}

/** Navigation state machine state */
export type NavigationState = 'IDLE' | 'PREVIEW' | 'DRIVING' | 'OFF_ROUTE' | 'REROUTING' | 'ARRIVED' | 'COMPLETED';

export interface AppLocation {
  id: string;
  name: string;
  latitude: number;
  longitude: number;
  address?: string;
  nameAr: string;
  nameEn: string;
  descriptionAr?: string;
  descriptionEn?: string;
  isGps?: boolean;
}

export interface RouteInfo {
  start: AppLocation;
  destination: AppLocation;
  distanceKm: number;
  formattedDistance: string;
  estimatedMinutes: number;
  formattedDuration: string;
  /** Real road-based polyline points returned from OSRM. */
  routeGeometry?: RoutePoint[];
  /** Turn-by-turn steps returned by the same OSRM route request. */
  routeSteps?: RouteStep[];
}

export type CameraDataStatus = 'idle' | 'loading' | 'available' | 'unavailable';

export type NavigationMode = 'IDLE' | 'PLANNING' | 'READY' | 'NAVIGATING';

export function getLocationLabel(location: AppLocation): string {
  return location.name || location.nameAr || location.nameEn;
}

export function getLocationAddress(location: AppLocation): string | undefined {
  return location.address || location.descriptionAr || location.descriptionEn;
}

/** Real speed limit data from OpenStreetMap */
export interface SpeedLimitData {
  limitKmh: number | null; // null if unavailable from OSM
  source: 'osm' | 'default';
  timestamp: Date;
  roadName?: string;
  direction?: 'forward' | 'backward'; // For directional speed limits
}

/** Traffic camera data from OpenStreetMap */
export interface TrafficCamera {
  id: string;
  latitude: number;
  longitude: number;
  distanceMeters: number; // Distance from current GPS
  maxspeedKmh?: number; // Speed limit the camera enforces
  direction?: string; // Camera direction (e.g., 'N', 'S', 'E', 'W')
  isAhead: boolean; // True if ahead on route, false if behind
  inRoute: boolean; // True if camera is near/on the current route
  onRoute: boolean; // True if close to route geometry (< 50m)
  routeIndex?: number; // Position on the current route geometry
}

/** Current road segment data */
export interface RoadSegmentData {
  speedLimit: SpeedLimitData | null;
  roadName: string | null;
  nearbyCameras: TrafficCamera[];
  nextCamera: TrafficCamera | null; // Most relevant upcoming camera
  lastSegmentFetchLat?: number;
  lastSegmentFetchLng?: number;
}
