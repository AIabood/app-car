/**
 * Navigation Context
 * Central state management for GPS tracking, route planning,
 * real road-based route fetching (OSRM), driving mode, and turn-by-turn navigation.
 */

import React, { createContext, useContext, useState, useEffect, useRef, useCallback, ReactNode } from 'react';
import { Platform, Alert } from 'react-native';
import * as Location from 'expo-location';
import { AppLocation, RouteInfo, RoutePoint, NavigationState, SpeedLimitData, TrafficCamera, CameraDataStatus } from '@/types/navigation';
import { formatDistance } from '@/utils/distance';
import { formatETA } from '@/utils/eta';
import { fetchRoute, RouteStep } from '@/services/route.service';
import { getSpeedLimitAtLocation } from '@/services/speed-limit.service';
import { CAMERA_EARLY_WARNING_DISTANCE_M, getNearbyCameras } from '@/services/traffic-camera.service';
import { TripsService, TripPointRequest } from '@/services/trips.service';
import { useAuth } from './AuthContext';

/**
 * Navigation Intelligence Constants
 */
const OFF_ROUTE_THRESHOLD_M = 20; // meters - confirmed off-route
const MONITOR_THRESHOLD_M = 10; // meters - start monitoring
const REROUTE_COOLDOWN_MS = 30000; // 30 seconds - prevent re-routing loops
const ARRIVAL_THRESHOLD_M = 50; // meters from destination
const CONSECUTIVE_OFFROUTE_REQUIRED = 2; // require 2 consecutive updates > MONITOR_THRESHOLD

/**
 * Speed Limit & Camera Constants
 */
const SPEED_VIOLATION_TOLERANCE_KMH = 5; // km/h tolerance before warning
const CAMERA_AREA_REFRESH_THRESHOLD_M = 300;
const CAMERA_CACHE_RADIUS_M = 1000;

/**
 * Haversine distance calculation between two coordinates in kilometers
 */
function calculateDistanceKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6371; // Earth's radius in km
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c;
}

function toRad(degrees: number): number {
  return (degrees * Math.PI) / 180;
}

/**
 * Calculate perpendicular distance from point to line segment
 * Used for off-route detection
 */
function distanceToSegment(
  lat: number,
  lng: number,
  seg1: RoutePoint,
  seg2: RoutePoint
): number {
  const { latitude: lat1, longitude: lng1 } = seg1;
  const { latitude: lat2, longitude: lng2 } = seg2;

  // Convert to approximate meters (rough approximation)
  const dx = (lng2 - lng1) * 111000 * Math.cos(toRad((lat1 + lat2) / 2));
  const dy = (lat2 - lat1) * 111000;
  const px = (lng - lng1) * 111000 * Math.cos(toRad((lat1 + lat) / 2));
  const py = (lat - lat1) * 111000;

  const segmentLengthSq = dx * dx + dy * dy;
  if (segmentLengthSq === 0) {
    return Math.sqrt(px * px + py * py);
  }

  let t = ((px * dx + py * dy) / segmentLengthSq);
  t = Math.max(0, Math.min(1, t));

  const closestX = t * dx;
  const closestY = t * dy;

  const distX = px - closestX;
  const distY = py - closestY;

  return Math.sqrt(distX * distX + distY * distY);
}

/**
 * Calculate minimum distance from GPS point to entire route
 * Returns distance in meters
 */
function distanceToRoute(lat: number, lng: number, routeGeometry?: RoutePoint[]): number {
  if (!routeGeometry || routeGeometry.length < 2) {
    return Infinity;
  }

  let minDistance = Infinity;
  for (let i = 0; i < routeGeometry.length - 1; i++) {
    const dist = distanceToSegment(lat, lng, routeGeometry[i], routeGeometry[i + 1]);
    minDistance = Math.min(minDistance, dist);
  }

  return minDistance;
}

function closestRouteIndex(lat: number, lng: number, routeGeometry?: RoutePoint[]): number {
  if (!routeGeometry || routeGeometry.length < 2) return -1;

  let closestIndex = 0;
  let closestDistance = Infinity;
  routeGeometry.forEach((point, index) => {
    const distance = calculateDistanceKm(lat, lng, point.latitude, point.longitude);
    if (distance < closestDistance) {
      closestDistance = distance;
      closestIndex = index;
    }
  });
  return closestIndex;
}

/**
 * Find current step index based on route progress
 * Returns index of current step and next step, or -1 if not found
 */
function findCurrentStep(
  currentProgress: number,
  routeSteps?: RouteStep[]
): { currentStepIndex: number; nextStepIndex: number } {
  if (!routeSteps || routeSteps.length === 0) {
    return { currentStepIndex: -1, nextStepIndex: -1 };
  }

  // Find step based on cumulative distance progress
  // This is approximate - in production would need step geometry alignment
  const progressWithinSteps = currentProgress * routeSteps.length;
  const currentIndex = Math.floor(progressWithinSteps);
  const clampedIndex = Math.min(currentIndex, routeSteps.length - 1);

  return {
    currentStepIndex: clampedIndex,
    nextStepIndex: clampedIndex + 1 < routeSteps.length ? clampedIndex + 1 : -1,
  };
}

/**
 * Smooth heading rotation (choose shortest arc)
 */
function smoothHeading(currentHeading: number, targetHeading: number): number {
  if (!Number.isFinite(currentHeading) || !Number.isFinite(targetHeading)) {
    return targetHeading;
  }

  let diff = targetHeading - currentHeading;

  // Normalize to -180 to 180
  while (diff > 180) diff -= 360;
  while (diff < -180) diff += 360;

  // Smooth rotation with max 5° per update (can be tuned)
  const maxRotation = 5;
  const rotation = Math.max(-maxRotation, Math.min(maxRotation, diff));

  let newHeading = currentHeading + rotation;
  if (newHeading < 0) newHeading += 360;
  if (newHeading >= 360) newHeading -= 360;

  return newHeading;
}

/**
 * Calculate forward bearing between two coordinates in degrees [0, 360).
 */
export function calculateBearing(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const toRad = Math.PI / 180;
  const toDeg = 180 / Math.PI;
  const phi1 = lat1 * toRad;
  const phi2 = lat2 * toRad;
  const deltaLambda = (lon2 - lon1) * toRad;

  const y = Math.sin(deltaLambda) * Math.cos(phi2);
  const x = Math.cos(phi1) * Math.sin(phi2) - Math.sin(phi1) * Math.cos(phi2) * Math.cos(deltaLambda);
  const theta = Math.atan2(y, x);
  return (theta * toDeg + 360) % 360;
}

/**
 * Normalize an angle in degrees to range [-180, +180].
 */
export function normalizeAngle(degrees: number): number {
  return ((degrees + 180) % 360 + 360) % 360 - 180;
}

export interface RouteProgressResult {
  progress: number;
  distanceAlongRoute: number;
  remainingDistance: number;
  closestSegmentIndex: number;
  closestPointOnRoute: RoutePoint | null;
}

/**
 * Find closest point on route and calculate accurate route progress and remaining distance along route segments
 */
function calculateRouteProgress(
  currentLat: number,
  currentLng: number,
  routeGeometry: RoutePoint[] | undefined,
  totalDistanceKm: number
): RouteProgressResult {
  // Default if no route
  if (!routeGeometry || routeGeometry.length < 2) {
    return {
      progress: 0,
      distanceAlongRoute: 0,
      remainingDistance: totalDistanceKm,
      closestSegmentIndex: 0,
      closestPointOnRoute: null,
    };
  }

  let closestSegmentIndex = 0;
  let closestDistance = Infinity;
  let closestPointOnRoute: RoutePoint | null = null;

  // Find closest point on route
  for (let i = 0; i < routeGeometry.length - 1; i++) {
    const p1 = routeGeometry[i];
    const p2 = routeGeometry[i + 1];

    // Calculate closest point on segment p1-p2
    const dx = p2.longitude - p1.longitude;
    const dy = p2.latitude - p1.latitude;
    const segmentLengthSq = dx * dx + dy * dy;

    let t = 0;
    if (segmentLengthSq > 0) {
      t = ((currentLng - p1.longitude) * dx + (currentLat - p1.latitude) * dy) / segmentLengthSq;
      t = Math.max(0, Math.min(1, t));
    }

    const closestLng = p1.longitude + t * dx;
    const closestLat = p1.latitude + t * dy;

    const dist = calculateDistanceKm(currentLat, currentLng, closestLat, closestLng);
    if (dist < closestDistance) {
      closestDistance = dist;
      closestSegmentIndex = i;
      closestPointOnRoute = { latitude: closestLat, longitude: closestLng };
    }
  }

  // Calculate cumulative distance along route to closest point
  let distanceAlongRoute = 0;
  if (closestPointOnRoute) {
    for (let i = 0; i < closestSegmentIndex; i++) {
      distanceAlongRoute += calculateDistanceKm(
        routeGeometry[i].latitude,
        routeGeometry[i].longitude,
        routeGeometry[i + 1].latitude,
        routeGeometry[i + 1].longitude
      );
    }
    // Add distance from segment start to closest point
    distanceAlongRoute += calculateDistanceKm(
      routeGeometry[closestSegmentIndex].latitude,
      routeGeometry[closestSegmentIndex].longitude,
      closestPointOnRoute.latitude,
      closestPointOnRoute.longitude
    );
  }

  // Accurate remaining route distance along subsequent polyline segments
  let remainingDistance = 0;
  if (closestPointOnRoute && closestSegmentIndex < routeGeometry.length - 1) {
    // Distance from projected point to end of current segment
    remainingDistance += calculateDistanceKm(
      closestPointOnRoute.latitude,
      closestPointOnRoute.longitude,
      routeGeometry[closestSegmentIndex + 1].latitude,
      routeGeometry[closestSegmentIndex + 1].longitude
    );
    // Distance across all remaining segments
    for (let i = closestSegmentIndex + 1; i < routeGeometry.length - 1; i++) {
      remainingDistance += calculateDistanceKm(
        routeGeometry[i].latitude,
        routeGeometry[i].longitude,
        routeGeometry[i + 1].latitude,
        routeGeometry[i + 1].longitude
      );
    }
  } else {
    remainingDistance = Math.max(0, totalDistanceKm - distanceAlongRoute);
  }

  remainingDistance = Math.max(0, parseFloat(remainingDistance.toFixed(2)));
  const progress = Math.min(1, Math.max(0, totalDistanceKm > 0 ? distanceAlongRoute / totalDistanceKm : 0));

  return { progress, distanceAlongRoute, remainingDistance, closestSegmentIndex, closestPointOnRoute };
}

/**
 * Calculate dynamic navigation turn angle relative to vehicle heading.
 * Returns angle in [-180, +180]:
 * 0° = straight ahead
 * +90° = right turn
 * -90° = left turn
 * 180° = U-turn
 */
export function calculateDynamicTurnAngle(
  currentLat: number,
  currentLng: number,
  currentHeading: number,
  routeGeometry?: RoutePoint[],
  closestSegmentIndex: number = 0,
  closestPointOnRoute?: RoutePoint | null,
  currentStep?: RouteStep,
  distanceToNextManeuver: number = 0
): number {
  if (!routeGeometry || routeGeometry.length < 2) {
    return 0;
  }

  const maneuverAngles: Record<string, number> = {
    'uturn': 180,
    'sharp right': 120,
    'right': 90,
    'slight right': 45,
    'straight': 0,
    'slight left': -45,
    'left': -90,
    'sharp left': -120,
  };

  const hasUpcomingManeuver =
    currentStep?.maneuver?.direction &&
    maneuverAngles[currentStep.maneuver.direction] !== undefined &&
    distanceToNextManeuver > 0 &&
    distanceToNextManeuver <= 70;

  // Priority 1: Very close to maneuver intersection (<= 35m)
  if (hasUpcomingManeuver && distanceToNextManeuver <= 35) {
    return maneuverAngles[currentStep!.maneuver.direction!];
  }

  // Priority 2: Follow real road polyline geometry ahead (~25m ahead)
  const startPt = closestPointOnRoute || { latitude: currentLat, longitude: currentLng };
  let lookaheadIndex = Math.min(closestSegmentIndex + 1, routeGeometry.length - 1);
  let accumulatedDistM = 0;
  let prevPt = startPt;

  for (let i = closestSegmentIndex + 1; i < routeGeometry.length; i++) {
    const dM =
      calculateDistanceKm(
        prevPt.latitude,
        prevPt.longitude,
        routeGeometry[i].latitude,
        routeGeometry[i].longitude
      ) * 1000;
    accumulatedDistM += dM;
    lookaheadIndex = i;
    prevPt = routeGeometry[i];
    if (accumulatedDistM >= 25) {
      break;
    }
  }

  const targetPoint = routeGeometry[lookaheadIndex];
  const roadBearing = calculateBearing(
    startPt.latitude,
    startPt.longitude,
    targetPoint.latitude,
    targetPoint.longitude
  );

  const validHeading = Number.isFinite(currentHeading) && currentHeading >= 0;
  const effectiveHeading = validHeading ? currentHeading : roadBearing;
  const relativeTurn = normalizeAngle(roadBearing - effectiveHeading);

  // If approaching maneuver between 35m and 70m, blend smoothly towards maneuver angle
  if (hasUpcomingManeuver) {
    const maneuverAngle = maneuverAngles[currentStep!.maneuver.direction!];
    const blendFactor = (70 - distanceToNextManeuver) / 35; // 0 at 70m, 1 at 35m
    const blended = relativeTurn * (1 - blendFactor) + maneuverAngle * blendFactor;
    return normalizeAngle(blended);
  }

  return relativeTurn;
}

export const FALLBACK_JORDAN: AppLocation = {
  id: 'gps_default',
  name: 'موقعي الحالي',
  nameAr: 'موقعي الحالي',
  nameEn: 'My Current Location',
  latitude: 31.9539,
  longitude: 35.9106,
  address: 'عمان، المملكة الأردنية الهاشمية',
  descriptionAr: 'عمان، المملكة الأردنية الهاشمية',
  descriptionEn: 'Amman, Jordan',
  isGps: false,
};

export const FALLBACK_RIYADH = FALLBACK_JORDAN;

/** Trip point collected during drive */
interface TripPointData {
  latitude: number;
  longitude: number;
  speed: number;
  timestamp: number; // milliseconds for efficient calculation
}

interface NavigationContextType {
  currentGpsLocation: AppLocation;
  userLocation: AppLocation;
  startLocation: AppLocation;
  destination: AppLocation | null;
  routeInfo: RouteInfo | null;
  /** True while OSRM route is being fetched. */
  isLoadingRoute: boolean;
  isNavigating: boolean;
  navigationProgress: number;
  /** Current GPS speed in km/h (from location.coords.speed) */
  currentSpeed: number;
  /** Current valid GPS heading in degrees, kept stable when heading is unavailable */
  currentHeading: number;
  simulationLocation: { latitude: number; longitude: number } | null;
  recenterTrigger: number;
  isLoadingLocation: boolean;
  /** Current trip ID when driving — null when not driving */
  currentTripId: string | null;
  /** Trip points collected so far */
  tripPoints: TripPointData[];
  
  /** Navigation State Machine */
  navigationState: NavigationState;
  /** OSRM route steps for turn-by-turn navigation */
  routeSteps: RouteStep[] | undefined;
  /** Current step instruction */
  currentInstruction: string;
  /** Next step instruction */
  nextInstruction: string;
  /** Distance to next maneuver in meters */
  distanceToNextManeuver: number;
  /** Is vehicle off-route */
  isOffRoute: boolean;
  /** Distance from GPS to route in meters */
  distanceToRoute: number;
  
  /** Real speed limit from OpenStreetMap (null if unavailable) */
  currentSpeedLimit: SpeedLimitData | null;
  /** Nearby traffic cameras */
  nearbyCameras: TrafficCamera[];
  /** Most relevant upcoming camera */
  nextCamera: TrafficCamera | null;
  /** Current speed exceeds limit */
  speedViolation: boolean;
  /** Distance to next camera in meters */
  distanceToNextCamera: number;
  cameraDataStatus: CameraDataStatus;
  /** Index of the closest route geometry point to the current GPS position */
  currentRouteIndex: number;
  /** Accurate remaining distance along route in km */
  remainingDistanceKm: number;
  /** Accurate remaining travel time in minutes based on real travel speed */
  remainingMinutes: number;
  /** Dynamic navigation direction angle relative to vehicle heading in degrees (-180 to +180) */
  relativeTurnAngle: number;
  
  setUserLocation: (location: AppLocation) => void;
  setStartLocation: (location: AppLocation) => void;
  setDestination: (location: AppLocation | null) => void;
  resetStartToGps: () => void;
  swapLocations: () => void;
  swapStartAndDestination: () => void;
  clearRoute: () => void;
  startNavigation: (tripId?: string) => void;
  endNavigation: () => void;
  triggerRecenter: () => void;
  refreshGpsLocation: (silent?: boolean) => Promise<AppLocation | null>;
  setNavigationProgress: React.Dispatch<React.SetStateAction<number>>;
  setCurrentSpeed: React.Dispatch<React.SetStateAction<number>>;
  setSimulationLocation: (coords: { latitude: number; longitude: number } | null) => void;
  /** Add GPS point during drive */
  addTripPoint: (latitude: number, longitude: number, speed: number) => void;
  /** Start watching GPS location during driving */
  startGpsTracking: () => Promise<void>;
  /** Stop watching GPS location */
  stopGpsTracking: () => Promise<void>;
  /** Save trip and points to backend, return trip ID */
  saveTripToBackend: (stats: {
    distanceKm: number;
    durationMin: number;
    avgSpeed: number;
    maxSpeed: number;
    speedViolations: number;
    drivingScore: number;
  }) => Promise<string | null>;
  /** Clear current trip and points */
  clearTrip: () => void;
}

const NavigationContext = createContext<NavigationContextType | undefined>(undefined);

export function NavigationProvider({ children }: { children: ReactNode }) {
  const { token } = useAuth();
  
  const [userLocation, setUserLocationState] = useState<AppLocation>(FALLBACK_JORDAN);
  const [startLocation, setStartLocationState] = useState<AppLocation>(FALLBACK_JORDAN);
  const [destination, setDestination] = useState<AppLocation | null>(null);
  const [routeInfo, setRouteInfo] = useState<RouteInfo | null>(null);
  const [isLoadingRoute, setIsLoadingRoute] = useState(false);
  const [isNavigating, setIsNavigating] = useState(false);
  const [navigationProgress, setNavigationProgress] = useState(0);
  const [currentSpeed, setCurrentSpeed] = useState(0);
  const [currentHeading, setCurrentHeading] = useState(0);
  const [simulationLocation, setSimulationLocation] = useState<{ latitude: number; longitude: number } | null>(null);
  const [recenterTrigger, setRecenterTrigger] = useState(0);
  const [isLoadingLocation, setIsLoadingLocation] = useState(false);
  
  // Trip tracking state
  const [currentTripId, setCurrentTripId] = useState<string | null>(null);
  const [tripPoints, setTripPoints] = useState<TripPointData[]>([]);
  
  // Navigation State Machine & Turn-by-Turn
  const [navigationState, setNavigationState] = useState<NavigationState>('IDLE');
  const [routeSteps, setRouteSteps] = useState<RouteStep[] | undefined>(undefined);
  const [currentInstruction, setCurrentInstruction] = useState('');
  const [nextInstruction, setNextInstruction] = useState('');
  const [distanceToNextManeuver, setDistanceToNextManeuver] = useState(0);
  const [isOffRoute, setIsOffRoute] = useState(false);
  const [distanceToRouteM, setDistanceToRouteM] = useState(0);
  
  // Speed Limit & Traffic Camera State
  const [currentSpeedLimit, setCurrentSpeedLimit] = useState<SpeedLimitData | null>(null);
  const [nearbyCameras, setNearbyCameras] = useState<TrafficCamera[]>([]);
  const [nextCamera, setNextCamera] = useState<TrafficCamera | null>(null);
  const [speedViolation, setSpeedViolation] = useState(false);
  const [distanceToNextCamera, setDistanceToNextCamera] = useState(0);
  const [cameraDataStatus, setCameraDataStatus] = useState<CameraDataStatus>('idle');
  const [currentRouteIndex, setCurrentRouteIndex] = useState(0);
  const currentRouteIndexRef = useRef(0);
  
  // Refs for navigation intelligence
  const routeAbortRef = useRef<AbortController | null>(null);
  const gpsWatcherRef = useRef<Location.LocationSubscription | null>(null);
  const lastLocationRef = useRef<{ lat: number; lng: number } | null>(null);
  const lastValidHeadingRef = useRef<number>(0);
  // Guard: prevents startGpsTracking from being called concurrently
  const isStartingGpsRef = useRef(false);
  
  // Off-route detection & re-routing
  const offRouteCounterRef = useRef(0);
  const lastRerouteTimeRef = useRef(0);
  
  // Phase 4: GPS noise filtering for stable stationary behavior
  const lastRecordedPositionRef = useRef<{ lat: number; lng: number } | null>(null);
  const lastProgressRef = useRef<number>(0);
  
  // Real-time navigation ETA and Dynamic Arrow State
  const [remainingDistanceKm, setRemainingDistanceKm] = useState<number>(0);
  const [remainingMinutes, setRemainingMinutes] = useState<number>(0);
  const [relativeTurnAngle, setRelativeTurnAngle] = useState<number>(0);

  const smoothedSpeedRef = useRef<number>(0);
  const remainingDistanceKmRef = useRef<number>(0);
  const remainingMinutesRef = useRef<number>(0);
  const relativeTurnAngleRef = useRef<number>(0);

  // Speed limit & camera tracking
  const lastRoadDataFetchRef = useRef<{ lat: number; lng: number } | null>(null);
  const roadDataAbortRef = useRef<AbortController | null>(null);
  const previewCameraAbortRef = useRef<AbortController | null>(null);
  const alertedCamerasRef = useRef<Set<string>>(new Set()); // Track alerted cameras to avoid re-alerting
  const cameraCacheRef = useRef<TrafficCamera[]>([]);
  // Ref mirror of currentSpeedLimit so the GPS watcher closure always reads the latest value
  const currentSpeedLimitRef = useRef<SpeedLimitData | null>(null);

  // Fetch real GPS / Location accurately using expo-location
  const refreshGpsLocation = async (silent: boolean = false): Promise<AppLocation | null> => {
    setIsLoadingLocation(true);
    const DEBUG_PREFIX = '[GPS]';
    try {
      // 1. Check & request foreground permissions
      let permission = await Location.getForegroundPermissionsAsync();
      console.log(`${DEBUG_PREFIX} Initial permission status:`, permission.status);
      
      if (permission.status !== 'granted') {
        permission = await Location.requestForegroundPermissionsAsync();
        console.log(`${DEBUG_PREFIX} After request permission status:`, permission.status);
      }

      if (permission.status !== 'granted') {
        const permErrorMsg = `Permission denied. Status: ${permission.status}`;
        console.warn(`${DEBUG_PREFIX} ${permErrorMsg}`);
        if (!silent) {
          Alert.alert(
            'إذن الموقع مطلوب',
            'يرجى السماح للتطبيق بالوصول إلى موقعك الجغرافي لتحديد مكانك الحالي على الخريطة.'
          );
        }
        return null;
      }

      // 2. Verify location services are enabled on Android
      const isServiceEnabled = await Location.hasServicesEnabledAsync();
      console.log(`${DEBUG_PREFIX} Location services enabled:`, isServiceEnabled);
      
      if (!isServiceEnabled) {
        if (Platform.OS === 'android') {
          console.log(`${DEBUG_PREFIX} Attempting to enable network provider on Android...`);
          try {
            await Location.enableNetworkProviderAsync();
            console.log(`${DEBUG_PREFIX} Network provider enabled successfully`);
          } catch (enableErr) {
            console.warn(`${DEBUG_PREFIX} Failed to enable network provider:`, enableErr);
            if (!silent) {
              Alert.alert(
                'خدمات الموقع معطلة',
                'يرجى تفعيل خدمات الموقع على جهازك والمحاولة مجدداً.'
              );
            }
            return null;
          }
        } else {
          if (!silent) {
            Alert.alert(
              'خدمات الموقع معطلة',
              'يرجى تفعيل خدمات الموقع على جهازك والمحاولة مجدداً.'
            );
          }
          return null;
        }
      }

      // 3. Obtain real GPS position from device / emulator using HIGHEST accuracy
      // Use explicit timeout of 20 seconds and highest available accuracy
      let pos: Location.LocationObject | null = null;
      const MAX_AGE_MS = 30000; // Reject locations older than 30 seconds
      
      try {
        console.log(`${DEBUG_PREFIX} Requesting current position with Highest accuracy and 20s timeout...`);
        // Determine best accuracy level available
        const accuracyLevel = Location.Accuracy.Highest || Location.Accuracy.High;
        
        pos = await Location.getCurrentPositionAsync({
          accuracy: accuracyLevel,
          timeInterval: 0,
          mayShowUserSettingsDialog: true,
        });
        
        if (pos && pos.timestamp) {
          const ageMs = Date.now() - pos.timestamp;
          console.log(`${DEBUG_PREFIX} Location obtained. Timestamp age: ${ageMs}ms, Accuracy: ${pos.coords.accuracy}m`);
          console.log(`${DEBUG_PREFIX} Coordinates: ${pos.coords.latitude}, ${pos.coords.longitude}`);
          
          // Reject obviously stale locations
          if (ageMs > MAX_AGE_MS) {
            console.warn(`${DEBUG_PREFIX} Location too old (${ageMs}ms > ${MAX_AGE_MS}ms), rejecting`);
            if (!silent) {
              Alert.alert(
                'الموقع قديم جداً',
                'تأخر موقعك الحالي أكثر من اللازم. يرجى المحاولة مجدداً.'
              );
            }
            return null;
          }
        }
      } catch (err) {
        console.error(`${DEBUG_PREFIX} getCurrentPositionAsync failed:`, err);
        console.log(`${DEBUG_PREFIX} Will NOT fall back to stale cached location. Requesting fresh data is required.`);
        
        // DO NOT fall back to getLastKnownPositionAsync - this returns stale/cached location
        // User experience is better with an error than with wrong location
        if (!silent) {
          Alert.alert(
            'تعذر تحديد الموقع',
            'تعذر الحصول على موقعك الحالي. تأكد من تشغيل GPS وتفعيل خدمات الموقع والمحاولة مجدداً.'
          );
        }
        return null;
      }

      if (
        !pos ||
        !pos.coords ||
        !Number.isFinite(pos.coords.latitude) ||
        !Number.isFinite(pos.coords.longitude)
      ) {
        console.error(`${DEBUG_PREFIX} Invalid coordinates received:`, pos?.coords);
        if (!silent) {
          Alert.alert(
            'تعذر تحديد الموقع',
            'تعذر الحصول على إحداثيات GPS الصحيحة. يرجى التأكد من تشغيل الـ GPS والمحاولة مجدداً.'
          );
        }
        return null;
      }

      const { latitude, longitude, accuracy } = pos.coords;
      console.log(`${DEBUG_PREFIX} Using location: Lat=${latitude}, Lon=${longitude}, Accuracy=${accuracy}m`);

      // 4. Reverse geocode for human-readable address label
      let addressText = 'الموقع الفعلي عبر GPS';
      try {
        const reverseResults = await Location.reverseGeocodeAsync({
          latitude,
          longitude,
        });
        if (reverseResults && reverseResults.length > 0) {
          const rev = reverseResults[0];
          const parts = [rev.street, rev.district, rev.city, rev.country].filter(Boolean);
          if (parts.length > 0) {
            addressText = parts.join('، ');
            console.log(`${DEBUG_PREFIX} Geocoded address: ${addressText}`);
          }
        }
      } catch (geoErr) {
        console.warn(`${DEBUG_PREFIX} Reverse geocoding failed (non-blocking):`, geoErr);
      }

      const gpsLoc: AppLocation = {
        id: 'gps_current',
        name: 'موقعي الحالي',
        nameAr: 'موقعي الحالي',
        nameEn: 'My Current Location',
        latitude,
        longitude,
        address: addressText,
        descriptionAr: addressText,
        descriptionEn: addressText,
        isGps: true,
      };

      console.log(`${DEBUG_PREFIX} GPS location successfully determined. Updating state...`);
      setUserLocationState(gpsLoc);
      setStartLocationState((prev) =>
        prev.isGps || prev.id === FALLBACK_JORDAN.id || !destination ? gpsLoc : prev
      );
      return gpsLoc;
    } catch (e) {
      console.error(`${DEBUG_PREFIX} Unexpected error in refreshGpsLocation:`, e);
      if (!silent) {
        Alert.alert(
          'خطأ في تحديد الموقع',
          'حدث خطأ أثناء محاولة تحديد موقعك الجغرافي. يرجى المحاولة مرة أخرى.'
        );
      }
    } finally {
      setIsLoadingLocation(false);
    }
    return null;
  };

  useEffect(() => {
    // Wrapped in an async IIFE so the linter recognises the setState
    // calls happen asynchronously (inside refreshGpsLocation), not synchronously.
    void (async () => {
      await refreshGpsLocation(true);
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Clear route state reactively when the destination is removed.
  // Kept in a separate effect so the setState calls are not in the same
  // effect body as the async fetch — satisfying react-hooks/set-state-in-effect.
  useEffect(() => {
    if (destination) return; // destination present → fetch effect handles state
    if (routeAbortRef.current) {
      routeAbortRef.current.abort();
      routeAbortRef.current = null;
    }
    void Promise.resolve().then(() => {
      setRouteInfo(null);
      setRouteSteps(undefined);
      setIsLoadingRoute(false);
    });
  }, [destination]);

  // Fetch real road-based route from OSRM whenever start or destination changes.
  useEffect(() => {
    if (!destination) return; // clear effect above handles the null case

    // Cancel any in-flight request
    if (routeAbortRef.current) {
      routeAbortRef.current.abort();
    }

    const controller = new AbortController();
    routeAbortRef.current = controller;
    void Promise.resolve().then(() => {
      setIsLoadingRoute(true);
    });

    fetchRoute(
      { latitude: startLocation.latitude, longitude: startLocation.longitude },
      { latitude: destination.latitude, longitude: destination.longitude },
      controller.signal
    )
      .then((result) => {
        if (controller.signal.aborted) return;
        setRouteInfo({
          start: startLocation,
          destination,
          distanceKm: result.distanceKm,
          formattedDistance: formatDistance(result.distanceKm),
          estimatedMinutes: result.durationMinutes,
          formattedDuration: formatETA(result.durationMinutes),
          routeGeometry: result.points,
          routeSteps: result.steps,
        });
        // Store route steps for turn-by-turn navigation
        setRouteSteps(result.steps);
        currentRouteIndexRef.current = 0;
        setCurrentRouteIndex(0);
        console.log(`[Route] Fetched ${result.steps?.length || 0} turn-by-turn steps`);
      })
      .catch((err: unknown) => {
        if (controller.signal.aborted) return;
        console.warn('Route fetch failed, no route displayed:', err);
        // On error: clear route info so the map doesn't show stale data
        setRouteInfo(null);
        setRouteSteps(undefined);
      })
      .finally(() => {
        if (!controller.signal.aborted) setIsLoadingRoute(false);
      });

    return () => {
      controller.abort();
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [startLocation.latitude, startLocation.longitude, destination?.latitude, destination?.longitude]);

  // Load route-aware camera data for the preview once the OSRM route exists.
  // Driving-mode refreshes remain handled by the GPS callback below.
  useEffect(() => {
    if (previewCameraAbortRef.current) {
      previewCameraAbortRef.current.abort();
    }

    if (isNavigating || !routeInfo?.routeGeometry) {
      return;
    }

    const originLat = Number.isFinite(startLocation?.latitude) ? startLocation.latitude : userLocation.latitude;
    const originLng = Number.isFinite(startLocation?.longitude) ? startLocation.longitude : userLocation.longitude;

    if (!Number.isFinite(originLat) || !Number.isFinite(originLng)) {
      return;
    }

    const controller = new AbortController();
    previewCameraAbortRef.current = controller;
    void Promise.resolve().then(() => {
      setCameraDataStatus('loading');
    });

    getNearbyCameras(
      originLat,
      originLng,
      routeInfo.routeGeometry,
      undefined,
      { signal: controller.signal }
    )
      .then((cameras) => {
        if (controller.signal.aborted) return;
        cameraCacheRef.current = cameras;
        setNearbyCameras(cameras);
        setCameraDataStatus('available');
      })
      .catch((err) => {
        if (controller.signal.aborted) return;
        if (
          err instanceof Error &&
          (err.name === 'AbortError' ||
            err.name === 'CanceledError' ||
            err.message?.toLowerCase().includes('abort') ||
            err.message?.toLowerCase().includes('cancel'))
        ) {
          return;
        }
        setCameraDataStatus('unavailable');
      });

    return () => {
      controller.abort();
    };
  }, [userLocation.latitude, userLocation.longitude, userLocation.isGps, userLocation.id, startLocation.latitude, startLocation.longitude, isNavigating, routeInfo?.routeGeometry]);


  const setUserLocation = (location: AppLocation) => {
    setUserLocationState(location);
  };

  const setStartLocation = (location: AppLocation) => {
    setStartLocationState(location);
  };

  const resetStartToGps = () => {
    setStartLocationState(userLocation);
  };

  const swapLocations = () => {
    if (destination) {
      const oldStart = startLocation;
      setStartLocationState(destination);
      setDestination(oldStart);
    }
  };

  const swapStartAndDestination = swapLocations;

  const clearRoute = () => {
    if (routeAbortRef.current) {
      routeAbortRef.current.abort();
    }
    if (previewCameraAbortRef.current) {
      previewCameraAbortRef.current.abort();
      previewCameraAbortRef.current = null;
    }
    setDestination(null);
    setRouteInfo(null);
    setRouteSteps(undefined);
    setIsLoadingRoute(false);
    setStartLocationState(userLocation);
    setIsNavigating(false);
    setNavigationProgress(0);
    setSimulationLocation(null);
    
    // Clear navigation state
    setNavigationState('IDLE');
    setCurrentInstruction('');
    setNextInstruction('');
    setDistanceToNextManeuver(0);
    setIsOffRoute(false);
    setDistanceToRouteM(0);
    offRouteCounterRef.current = 0;
    
    // Clear ETA and arrow
    setRemainingDistanceKm(0);
    setRemainingMinutes(0);
    setRelativeTurnAngle(0);
    remainingDistanceKmRef.current = 0;
    remainingMinutesRef.current = 0;
    relativeTurnAngleRef.current = 0;
    smoothedSpeedRef.current = 0;

    // Clear speed limit and camera state
    currentSpeedLimitRef.current = null;
    setCurrentSpeedLimit(null);
    setNearbyCameras([]);
    setNextCamera(null);
    setSpeedViolation(false);
    setDistanceToNextCamera(0);
    setCameraDataStatus('idle');
    setCurrentRouteIndex(0);
    currentRouteIndexRef.current = 0;
    lastRoadDataFetchRef.current = null;
    cameraCacheRef.current = [];
    alertedCamerasRef.current.clear();
    
    if (roadDataAbortRef.current) {
      roadDataAbortRef.current.abort();
      roadDataAbortRef.current = null;
    }
  };

  const startNavigation = useCallback((tripId?: string) => {
    // Guard: if already navigating (and the same trip), do not reinitialise
    if (isNavigating && currentTripId && currentTripId === tripId) {
      console.warn('[Navigation] startNavigation called but already navigating with same tripId – skipped.');
      return;
    }
    if (startLocation && destination) {
      setIsNavigating(true);
      setNavigationProgress(0);
      setCurrentSpeed(0);
      setCurrentHeading(0);
      lastValidHeadingRef.current = 0;
      smoothedSpeedRef.current = 0;
      setRelativeTurnAngle(0);
      relativeTurnAngleRef.current = 0;

      if (routeInfo) {
        setRemainingDistanceKm(routeInfo.distanceKm);
        setRemainingMinutes(routeInfo.estimatedMinutes);
        remainingDistanceKmRef.current = routeInfo.distanceKm;
        remainingMinutesRef.current = routeInfo.estimatedMinutes;
      }

      setSimulationLocation({
        latitude: startLocation.latitude,
        longitude: startLocation.longitude,
      });
      
      // Phase 4: Reset tracking refs for new trip
      lastRecordedPositionRef.current = {
        lat: startLocation.latitude,
        lng: startLocation.longitude,
      };
      lastProgressRef.current = 0;
      currentRouteIndexRef.current = 0;
      setCurrentRouteIndex(0);
      
      // Phase 5: Initialize navigation state machine
      setNavigationState('DRIVING');
      offRouteCounterRef.current = 0;
      lastRerouteTimeRef.current = 0;
      
      // Initialize turn-by-turn (first instruction from first step if available)
      if (routeSteps && routeSteps.length > 0) {
        setCurrentInstruction(routeSteps[0].instruction);
        if (routeSteps.length > 1) {
          setNextInstruction(routeSteps[1].instruction);
        }
        setDistanceToNextManeuver(routeSteps[0].distanceM);
        console.log(`[Navigation] Starting navigation with ${routeSteps.length} steps`);
      }
      
      setIsOffRoute(false);
      setDistanceToRouteM(0);
      
      // If trip ID provided, initialize trip tracking
      if (tripId) {
        setCurrentTripId(tripId);
        setTripPoints([]);
        console.log(`[Trip] Starting trip ${tripId}`);
      }
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [startLocation, destination, isNavigating, currentTripId]);

  const endNavigation = useCallback(() => {
    setIsNavigating(false);
    setNavigationProgress(0);
    setCurrentSpeed(0);
    setCurrentHeading(0);
    lastValidHeadingRef.current = 0;
    setSimulationLocation(null);
    
    // Phase 4: Clear tracking refs
    lastRecordedPositionRef.current = null;
    lastProgressRef.current = 0;
    
    // Phase 5: Reset navigation state
    setNavigationState('IDLE');
    setCurrentRouteIndex(0);
    currentRouteIndexRef.current = 0;
    setCurrentInstruction('');
    setNextInstruction('');
    setDistanceToNextManeuver(0);
    setIsOffRoute(false);
    setDistanceToRouteM(0);
    offRouteCounterRef.current = 0;
    
    // Phase 7: Clear speed limit and camera state
    currentSpeedLimitRef.current = null;
    setCurrentSpeedLimit(null);
    setNearbyCameras([]);
    setNextCamera(null);
    setSpeedViolation(false);
    setDistanceToNextCamera(0);
    lastRoadDataFetchRef.current = null;
    cameraCacheRef.current = [];
    alertedCamerasRef.current.clear();
    
    if (roadDataAbortRef.current) {
      roadDataAbortRef.current.abort();
      roadDataAbortRef.current = null;
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const triggerRecenter = () => {
    setRecenterTrigger((prev) => prev + 1);
  };

  /** Add GPS point during drive */
  const addTripPoint = useCallback((latitude: number, longitude: number, speed: number) => {
    setTripPoints((prev) => [
      ...prev,
      {
        latitude,
        longitude,
        speed,
        timestamp: Date.now(),
      },
    ]);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /** Save trip to backend */
  const saveTripToBackend = async (stats: {
    distanceKm: number;
    durationMin: number;
    avgSpeed: number;
    maxSpeed: number;
    speedViolations: number;
    drivingScore: number;
  }): Promise<string | null> => {
    if (!token || !currentTripId) {
      console.error('[Trip] Missing token or trip ID');
      Alert.alert('خطأ', 'فشل حفظ الرحلة - بيانات مفقودة');
      return null;
    }

    try {
      console.log(`[Trip] Saving trip ${currentTripId} with ${tripPoints.length} points...`);

      // 1. Update trip with final statistics
      const endedAt = new Date().toISOString();
      const endedAtTimestamp = Date.parse(endedAt);
      await TripsService.updateTrip(
        currentTripId,
        {
          endedAt,
          distanceKm: stats.distanceKm,
          durationMin: stats.durationMin,
          avgSpeed: stats.avgSpeed,
          maxSpeed: stats.maxSpeed,
          speedViolations: stats.speedViolations,
          drivingScore: stats.drivingScore,
        },
        token
      );
      console.log(`[Trip] Trip ${currentTripId} updated with statistics`);

      // 2. Upload GPS points (batch operation)
      const pointsToSave = [...tripPoints];
      if (pointsToSave.length === 0) {
        if (startLocation) {
          pointsToSave.push({
            latitude: startLocation.latitude,
            longitude: startLocation.longitude,
            speed: 0,
            timestamp: endedAtTimestamp - (stats.durationMin * 60000),
          });
        }
        if (destination) {
          pointsToSave.push({
            latitude: destination.latitude,
            longitude: destination.longitude,
            speed: stats.avgSpeed,
            timestamp: endedAtTimestamp,
          });
        }
      }

      if (pointsToSave.length > 0) {
        const pointsToUpload: TripPointRequest[] = pointsToSave.map((p) => ({
          latitude: p.latitude,
          longitude: p.longitude,
          speed: p.speed,
          recordedAt: new Date(p.timestamp).toISOString(),
        }));

        const created = await TripsService.addTripPoints(currentTripId, pointsToUpload, token);
        console.log(`[Trip] Uploaded ${created} GPS points to trip_points for trip ${currentTripId}`);
      }

      Alert.alert(
        'تم حفظ الرحلة! 🎉',
        `تم حفظ رحلتك بنجاح\n${stats.distanceKm.toFixed(2)} كم - ${stats.durationMin} دقيقة`,
        [{ text: 'حسناً' }]
      );

      clearTrip();
      return currentTripId;
    } catch (error) {
      console.error('[Trip] Failed to save trip:', error);
      Alert.alert(
        'خطأ في حفظ الرحلة',
        'فشل حفظ الرحلة. يرجى المحاولة مجدداً.'
      );
      return null;
    }
  };

  /** Clear current trip state */
  const clearTrip = useCallback(() => {
    setCurrentTripId(null);
    setTripPoints([]);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /**
   * Stop watching GPS location.
   * Called when driving ends to clean up location subscription.
   */
  const stopGpsTracking = useCallback(async (): Promise<void> => {
    const DEBUG_PREFIX = '[GPS Tracking]';
    try {
      if (gpsWatcherRef.current) {
        await gpsWatcherRef.current.remove();
        gpsWatcherRef.current = null;
        isStartingGpsRef.current = false;
        console.log(`${DEBUG_PREFIX} GPS watcher stopped`);
      }

      lastLocationRef.current = null;
      lastRecordedPositionRef.current = null;
      lastProgressRef.current = 0;
    } catch (err) {
      console.error(`${DEBUG_PREFIX} Error stopping GPS tracking:`, err);
    }
  }, []);

  /**
   * Start watching GPS location during active driving.
   * Processes real GPS updates and updates vehicle position, speed, and route progress.
   */
  const startGpsTracking = useCallback(async (): Promise<void> => {
    const DEBUG_PREFIX = '[GPS Tracking]';
    try {
      // Idempotency guard: do not create a second watcher while one already exists
      // or while a start is already in progress (handles React Strict Mode double-invoke)
      if (gpsWatcherRef.current) {
        console.log(`${DEBUG_PREFIX} GPS watcher already active – skipped duplicate start.`);
        return;
      }
      if (isStartingGpsRef.current) {
        console.log(`${DEBUG_PREFIX} GPS watcher start already in progress – skipped concurrent call.`);
        return;
      }
      isStartingGpsRef.current = true;

      console.log(`${DEBUG_PREFIX} Initializing GPS watcher...`);
      
      // Check and request foreground location permission
      let permission = await Location.getForegroundPermissionsAsync();
      if (permission.status !== 'granted') {
        permission = await Location.requestForegroundPermissionsAsync();
      }

      if (permission.status !== 'granted') {
        console.warn(`${DEBUG_PREFIX} Location permission denied`);
        isStartingGpsRef.current = false;
        Alert.alert(
          'إذن الموقع مطلوب',
          'يرجى السماح للتطبيق بالوصول إلى موقعك الجغرافي أثناء القيادة.'
        );
        return;
      }

      // Verify location services enabled
      const isServiceEnabled = await Location.hasServicesEnabledAsync();
      if (!isServiceEnabled) {
        if (Platform.OS === 'android') {
          try {
            await Location.enableNetworkProviderAsync();
          } catch (err) {
            console.warn(`${DEBUG_PREFIX} Failed to enable location services:`, err);
            isStartingGpsRef.current = false;
            Alert.alert(
              'خدمات الموقع معطلة',
              'يرجى تفعيل خدمات الموقع على جهازك لتتبع موقعك أثناء القيادة.'
            );
            return;
          }
        }
      }

      // No existing watcher to remove – idempotency guard above already ensured this

      // Start watching location with high accuracy
      gpsWatcherRef.current = await Location.watchPositionAsync(
        {
          accuracy: Location.Accuracy.Highest,
          distanceInterval: 5, // Update every 5 meters
          timeInterval: 1000, // Or at least every 1 second
        },
        (location) => {
          try {
            const { latitude, longitude, speed, heading, accuracy } = location.coords;

            // Validate coordinates
            if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) {
              console.warn(`${DEBUG_PREFIX} Invalid coordinates received`);
              return;
            }

            // Phase 4: Filter poor GPS accuracy
            // Ignore updates with accuracy > 30 meters to prevent position jumps
            if (accuracy && accuracy > 30) {
              console.warn(
                `${DEBUG_PREFIX} [FILTER] Ignoring GPS update with poor accuracy: ${accuracy.toFixed(1)}m`
              );
              return;
            }

            // Phase 4: Check minimum movement to filter GPS noise
            // Only update progress if device moved > 5 meters from last recorded position
            const distanceFromLast =
              lastRecordedPositionRef.current
                ? calculateDistanceKm(
                    lastRecordedPositionRef.current.lat,
                    lastRecordedPositionRef.current.lng,
                    latitude,
                    longitude
                  ) * 1000 // Convert to meters
                : Infinity;

            const significantMovement = distanceFromLast > 5; // 5 meters minimum

            // Update vehicle marker position with real GPS (always, even for small movements)
            setSimulationLocation({ latitude, longitude });
            lastLocationRef.current = { lat: latitude, lng: longitude };

            // Get real speed from GPS (convert m/s to km/h if provided)
            let speedKmH = 0;
            if (speed !== null && speed >= 0) {
              speedKmH = Math.round(speed * 3.6); // m/s to km/h
            }

            setCurrentSpeed(speedKmH);

            // Re-evaluate speed violation on every GPS update so the HUD reacts immediately
            // when speed crosses the limit, even between 300-m road-data fetches.
            {
              const cachedLimit = currentSpeedLimitRef.current?.limitKmh ?? null;
              const hasViolation =
                cachedLimit !== null && speedKmH > cachedLimit + SPEED_VIOLATION_TOLERANCE_KMH;
              setSpeedViolation(hasViolation);
            }

            const validHeading = Number.isFinite(heading) && heading !== null && heading >= 0 && heading <= 360;
            const shouldUseHeading = validHeading && (speedKmH > 2 || distanceFromLast > 5);
            if (shouldUseHeading) {
              const smoothedHeading = smoothHeading(lastValidHeadingRef.current, heading);
              lastValidHeadingRef.current = smoothedHeading;
              setCurrentHeading(smoothedHeading);
            } else if (lastValidHeadingRef.current !== undefined && (speedKmH <= 2 || !significantMovement)) {
              setCurrentHeading(lastValidHeadingRef.current);
            }

            // Record GPS point for trip statistics using the actual GPS speed
            addTripPoint(latitude, longitude, speedKmH);

            // ===== NAVIGATION INTELLIGENCE: Arrival Detection =====
            if (destination) {
              const distToDestination = calculateDistanceKm(
                latitude, longitude,
                destination.latitude, destination.longitude
              ) * 1000; // Convert to meters

              const isNearDestination = distToDestination <= ARRIVAL_THRESHOLD_M;
              const isAtRouteEnd = (lastProgressRef.current >= 0.98 && distToDestination <= 100);

              if (isNearDestination || isAtRouteEnd) {
                console.log(`${DEBUG_PREFIX} [ARRIVAL] Destination reached (${distToDestination.toFixed(0)}m). Stopping GPS.`);
                setNavigationState('ARRIVED');
                setCurrentInstruction('لقد وصلت إلى وجهتك');
                setNextInstruction('');
                setDistanceToNextManeuver(0);
                setNavigationProgress(1);
                setRemainingDistanceKm(0);
                setRemainingMinutes(0);
                setRelativeTurnAngle(0);
                remainingDistanceKmRef.current = 0;
                remainingMinutesRef.current = 0;
                relativeTurnAngleRef.current = 0;
                setCurrentSpeed(0);
                void stopGpsTracking();
                return;
              }
            }

            // Phase 4: Route tracking, dynamic ETA & real road direction arrow
            if (routeInfo?.routeGeometry && routeInfo.routeGeometry.length >= 2) {
              lastRecordedPositionRef.current = { lat: latitude, lng: longitude };

              const {
                progress,
                remainingDistance,
                closestSegmentIndex,
                closestPointOnRoute,
              } = calculateRouteProgress(
                latitude,
                longitude,
                routeInfo.routeGeometry,
                routeInfo.distanceKm
              );

              // 1. Update remaining route distance along exact polyline
              remainingDistanceKmRef.current = remainingDistance;
              setRemainingDistanceKm(remainingDistance);

              // 2. Calculate effective travel speed with exponential smoothing
              const baselineSpeed = routeInfo.estimatedMinutes > 0
                ? Math.max(15, Math.min(100, (routeInfo.distanceKm / (routeInfo.estimatedMinutes / 60))))
                : 40;

              if (speedKmH > 3) {
                if (smoothedSpeedRef.current === 0) {
                  smoothedSpeedRef.current = speedKmH;
                } else {
                  smoothedSpeedRef.current = 0.25 * speedKmH + 0.75 * smoothedSpeedRef.current;
                }
              }

              let effectiveSpeedKmH: number;
              if (speedKmH > 3 && smoothedSpeedRef.current > 0) {
                effectiveSpeedKmH = 0.75 * smoothedSpeedRef.current + 0.25 * baselineSpeed;
              } else if (smoothedSpeedRef.current > 5) {
                // Stopped at traffic light / junction
                effectiveSpeedKmH = 0.5 * smoothedSpeedRef.current + 0.5 * baselineSpeed;
              } else {
                effectiveSpeedKmH = baselineSpeed;
              }
              effectiveSpeedKmH = Math.max(10, Math.min(140, effectiveSpeedKmH));

              // 3. Calculate remaining minutes (ETA) based on real remaining distance & effective speed
              let estMinutes = 0;
              if (remainingDistance <= 0.05 || navigationState === 'ARRIVED') {
                estMinutes = 0;
              } else {
                const rawMinutes = (remainingDistance / effectiveSpeedKmH) * 60;
                estMinutes = Math.max(1, Math.round(rawMinutes));
              }
              remainingMinutesRef.current = estMinutes;
              setRemainingMinutes(estMinutes);

              // 4. Update navigation progress
              setNavigationProgress(progress);
              lastProgressRef.current = progress;

              // 5. Turn-by-Turn Instructions & distance to next maneuver
              let currentStep: RouteStep | undefined;
              let distToNextM = 0;
              if (routeSteps && routeSteps.length > 0) {
                const { currentStepIndex, nextStepIndex } = findCurrentStep(progress, routeSteps);
                
                if (currentStepIndex >= 0 && currentStepIndex < routeSteps.length) {
                  currentStep = routeSteps[currentStepIndex];
                  setCurrentInstruction(currentStep.instruction);

                  distToNextM = currentStep.distanceM;
                  for (let i = currentStepIndex + 1; i < Math.min(currentStepIndex + 3, routeSteps.length); i++) {
                    distToNextM += routeSteps[i].distanceM;
                  }
                  setDistanceToNextManeuver(Math.round(distToNextM));

                  if (nextStepIndex >= 0 && nextStepIndex < routeSteps.length) {
                    setNextInstruction(routeSteps[nextStepIndex].instruction);
                  }
                }
              }

              // 6. Dynamic Road/Maneuver Direction Angle
              const effectiveHeading = (validHeading && (speedKmH > 2 || distanceFromLast > 5))
                ? lastValidHeadingRef.current
                : (lastValidHeadingRef.current || 0);

              const dynamicAngle = calculateDynamicTurnAngle(
                latitude,
                longitude,
                effectiveHeading,
                routeInfo.routeGeometry,
                closestSegmentIndex,
                closestPointOnRoute,
                currentStep,
                distToNextM
              );

              relativeTurnAngleRef.current = dynamicAngle;
              setRelativeTurnAngle(dynamicAngle);

              // 7. Off-Route Detection
              const distToRoute = distanceToRoute(latitude, longitude, routeInfo.routeGeometry);
              setDistanceToRouteM(distToRoute);

              if (distToRoute > MONITOR_THRESHOLD_M) {
                offRouteCounterRef.current++;
                console.warn(`${DEBUG_PREFIX} [OFF-ROUTE] Counter: ${offRouteCounterRef.current}, Distance: ${distToRoute.toFixed(1)}m`);

                if (offRouteCounterRef.current >= CONSECUTIVE_OFFROUTE_REQUIRED && distToRoute > OFF_ROUTE_THRESHOLD_M) {
                  if (!isOffRoute) {
                    setIsOffRoute(true);
                    setNavigationState('OFF_ROUTE');
                    console.error(`${DEBUG_PREFIX} [OFF-ROUTE] CONFIRMED - Distance: ${distToRoute.toFixed(1)}m > ${OFF_ROUTE_THRESHOLD_M}m`);

                        // ===== NAVIGATION INTELLIGENCE: Auto Re-routing =====
                        const now = Date.now();
                        const timeSinceLastReroute = now - lastRerouteTimeRef.current;

                        if (timeSinceLastReroute > REROUTE_COOLDOWN_MS) {
                          console.log(`${DEBUG_PREFIX} [REROUTING] Requesting new route from current GPS...`);
                          setNavigationState('REROUTING');
                          lastRerouteTimeRef.current = now;

                          // Trigger re-route fetch
                          if (destination && token) {
                            // Note: This is called within the GPS callback, so we dispatch the re-route asynchronously
                            const rerouteController = new AbortController();
                            fetchRoute(
                              { latitude, longitude },
                              { latitude: destination.latitude, longitude: destination.longitude },
                              rerouteController.signal
                            )
                              .then((newRouteResult) => {
                                if (!rerouteController.signal.aborted) {
                                  console.log(`${DEBUG_PREFIX} [REROUTING] New route received, updating...`);
                                  setRouteInfo({
                                    start: { ...FALLBACK_JORDAN, latitude, longitude },
                                    destination,
                                    distanceKm: newRouteResult.distanceKm,
                                    formattedDistance: formatDistance(newRouteResult.distanceKm),
                                    estimatedMinutes: newRouteResult.durationMinutes,
                                    formattedDuration: formatETA(newRouteResult.durationMinutes),
                                    routeGeometry: newRouteResult.points,
                                  });
                                  setRouteSteps(newRouteResult.steps);
                                  setCameraDataStatus('idle');
                                  setNavigationProgress(0);
                                  lastProgressRef.current = 0;
                                  currentRouteIndexRef.current = 0;
                                  setCurrentRouteIndex(0);
                                  lastRecordedPositionRef.current = { lat: latitude, lng: longitude };
                                  setNavigationState('DRIVING');
                                  setIsOffRoute(false);
                                  offRouteCounterRef.current = 0;
                                  cameraCacheRef.current = [];
                                  setNearbyCameras([]);
                                  setNextCamera(null);
                                  setDistanceToNextCamera(0);
                                  lastRoadDataFetchRef.current = null;
                                  console.log(`${DEBUG_PREFIX} [REROUTING] Complete - New route ${newRouteResult.distanceKm} km`);
                                }
                              })
                              .catch((err) => {
                                console.error(`${DEBUG_PREFIX} [REROUTING] Failed:`, err);
                                setNavigationState('DRIVING');
                                // Keep using old route as fallback
                              });
                          }
                        } else {
                          console.log(`${DEBUG_PREFIX} [REROUTING] In cooldown - ${(REROUTE_COOLDOWN_MS - timeSinceLastReroute).toFixed(0)}ms remaining`);
                        }
                      }
                    }
                  } else {
                    // Back on route
                    if (offRouteCounterRef.current > 0) {
                      console.log(`${DEBUG_PREFIX} [ON-ROUTE] Back on route, resetting counter`);
                      offRouteCounterRef.current = 0;
                      if (isOffRoute) {
                        setIsOffRoute(false);
                        setNavigationState('DRIVING');
                      }
                    }
                  }

                  // ===== NAVIGATION INTELLIGENCE: Arrival Detection =====
                  if (destination) {
                    const distToDestination = calculateDistanceKm(
                      latitude, longitude,
                      destination.latitude, destination.longitude
                    ) * 1000; // Convert to meters

                    const isNearDestination = distToDestination <= ARRIVAL_THRESHOLD_M;
                    const isAtRouteEnd = (progress >= 0.98 && distToDestination <= 100);

                    if (isNearDestination || isAtRouteEnd) {
                      console.log(`${DEBUG_PREFIX} [ARRIVAL] Destination reached (${distToDestination.toFixed(0)}m). Stopping GPS.`);
                      setNavigationState('ARRIVED');
                      setCurrentInstruction('لقد وصلت إلى وجهتك');
                      setNextInstruction('');
                      setDistanceToNextManeuver(0);
                      setNavigationProgress(1);
                      setCurrentSpeed(0);
                      void stopGpsTracking();
                      return;
                    }
                  }

                  // ===== PHASE 7: Speed Limit & Traffic Camera Detection =====
                  // Recalculate cached camera distances from the current real GPS position.
                  // This keeps warnings accurate without making a network request per update.
                  const routeGeometry = routeInfo?.routeGeometry;
                  const closestIdx = closestRouteIndex(latitude, longitude, routeGeometry);
                  const monotonicIdx = closestIdx >= 0 ? Math.max(currentRouteIndexRef.current, closestIdx) : closestIdx;
                  currentRouteIndexRef.current = monotonicIdx;
                  setCurrentRouteIndex(monotonicIdx);
                  const currentRouteIndex = monotonicIdx;
                  const refreshedCameras = cameraCacheRef.current
                    .map((camera) => ({
                      ...camera,
                      distanceMeters: calculateDistanceKm(
                        latitude,
                        longitude,
                        camera.latitude,
                        camera.longitude
                      ) * 1000,
                      isAhead: currentRouteIndex >= 0 && typeof camera.routeIndex === 'number'
                        ? camera.routeIndex > currentRouteIndex
                        : camera.isAhead,
                    }))
                    .filter((camera) => camera.distanceMeters <= CAMERA_CACHE_RADIUS_M && camera.isAhead);

                  cameraCacheRef.current = refreshedCameras;
                  setNearbyCameras(refreshedCameras);
                  const cachedNextCamera = refreshedCameras
                    .filter((camera) => camera.onRoute && camera.distanceMeters <= CAMERA_EARLY_WARNING_DISTANCE_M)
                    .sort((first, second) => first.distanceMeters - second.distanceMeters)[0] ?? null;
                  setNextCamera(cachedNextCamera);
                  setDistanceToNextCamera(cachedNextCamera?.distanceMeters ?? 0);

                  if (cachedNextCamera && cachedNextCamera.distanceMeters <= CAMERA_EARLY_WARNING_DISTANCE_M) {
                    alertedCamerasRef.current.add(cachedNextCamera.id);
                  }

                  // Update road data after a meaningful movement, using an area cache.
                  const lastFetch = lastRoadDataFetchRef.current;
                  const shouldUpdateRoadData =
                    !lastFetch ||
                    Math.hypot(
                      (lastFetch.lat - latitude) * 111000,
                      (lastFetch.lng - longitude) * 111000
                    ) > CAMERA_AREA_REFRESH_THRESHOLD_M;

                  if (shouldUpdateRoadData) {
                    if (cameraCacheRef.current.length === 0) {
                      setCameraDataStatus('loading');
                    }

                    // Abort previous request if still pending
                    if (roadDataAbortRef.current) {
                      roadDataAbortRef.current.abort();
                    }

                    roadDataAbortRef.current = new AbortController();
                    const controller = roadDataAbortRef.current;

                    // Fetch speed limit and cameras in parallel
                    Promise.all([
                      getSpeedLimitAtLocation(latitude, longitude, { signal: controller.signal }),
                      getNearbyCameras(latitude, longitude, routeGeometry, lastValidHeadingRef.current, { signal: controller.signal }),
                    ])
                      .then(([speedLimitData, cameras]) => {
                        if (controller.signal.aborted) return;

                        // Update the ref FIRST so the per-GPS-update violation check below
                        // always has the freshest limit.
                        currentSpeedLimitRef.current = speedLimitData;
                        setCurrentSpeedLimit(speedLimitData);
                        cameraCacheRef.current = cameras;
                        setNearbyCameras(cameras);
                        setCameraDataStatus('available');

                        // Find next camera ahead (within warning distance)
                        const relevantCameras = cameras.filter(
                          (c) => c.isAhead && c.distanceMeters <= CAMERA_EARLY_WARNING_DISTANCE_M && c.onRoute
                        );
                        const nextCam = relevantCameras.length > 0 ? relevantCameras[0] : null;
                        setNextCamera(nextCam);
                        setDistanceToNextCamera(nextCam?.distanceMeters ?? 0);

                        if (nextCam && nextCam.distanceMeters <= CAMERA_EARLY_WARNING_DISTANCE_M) {
                          alertedCamerasRef.current.add(nextCam.id);
                        }

                        // Re-evaluate violation with the freshly fetched limit
                        const speedLimit = speedLimitData?.limitKmh;
                        const hasViolation = speedLimit !== null && speedLimit !== undefined
                          ? speedKmH > speedLimit + SPEED_VIOLATION_TOLERANCE_KMH
                          : false;
                        setSpeedViolation(hasViolation);

                        lastRoadDataFetchRef.current = { lat: latitude, lng: longitude };
                      })
                      .catch((err) => {
                        if (controller.signal.aborted) return;
                        if (
                          err instanceof Error &&
                          (err.name === 'AbortError' ||
                            err.name === 'CanceledError' ||
                            err.message?.toLowerCase().includes('abort') ||
                            err.message?.toLowerCase().includes('cancel'))
                        ) {
                          return;
                        }
                        if (cameraCacheRef.current.length === 0) {
                          setCameraDataStatus('unavailable');
                        }
                        console.debug('[Speed/Camera] Road data fetch error:', err);
                      });
                  }
                }
              } catch (err) {
                console.error(`${DEBUG_PREFIX} Error processing GPS location:`, err);
              }
        }
      );

      console.log(`${DEBUG_PREFIX} GPS watcher started successfully`);
    } catch (err) {
      console.error(`${DEBUG_PREFIX} Error starting GPS tracking:`, err);
      Alert.alert(
        'خطأ في تتبع الموقع',
        'فشل تشغيل تتبع الموقع. يرجى المحاولة مجدداً.'
      );
    } finally {
      isStartingGpsRef.current = false;
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stopGpsTracking]);

  return (
    <NavigationContext.Provider
      value={{
        currentGpsLocation: userLocation,
        userLocation,
        startLocation,
        destination,
        routeInfo,
        isLoadingRoute,
        isNavigating,
        navigationProgress,
        currentSpeed,
        currentHeading,
        simulationLocation,
        recenterTrigger,
        isLoadingLocation,
        currentTripId,
        tripPoints,
        navigationState,
        routeSteps,
        currentInstruction,
        nextInstruction,
        distanceToNextManeuver,
        isOffRoute,
        distanceToRoute: distanceToRouteM,
        currentSpeedLimit,
        nearbyCameras,
        nextCamera,
        speedViolation,
        distanceToNextCamera,
        cameraDataStatus,
        currentRouteIndex,
        remainingDistanceKm,
        remainingMinutes,
        relativeTurnAngle,
        setUserLocation,
        setStartLocation,
        setDestination,
        resetStartToGps,
        swapLocations,
        swapStartAndDestination,
        clearRoute,
        startNavigation,
        endNavigation,
        triggerRecenter,
        refreshGpsLocation,
        setNavigationProgress,
        setCurrentSpeed,
        setSimulationLocation,
        addTripPoint,
        startGpsTracking,
        stopGpsTracking,
        saveTripToBackend,
        clearTrip,
      }}
    >
      {children}
    </NavigationContext.Provider>
  );
}

export function useNavigation(): NavigationContextType {
  const context = useContext(NavigationContext);
  if (!context) {
    throw new Error('useNavigation must be used within a NavigationProvider');
  }
  return context;
}
