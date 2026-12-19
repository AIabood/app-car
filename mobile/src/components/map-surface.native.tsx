/**
 * MapSurface — OpenStreetMap Leaflet Implementation (WebView)
 *
 * Fully featured interactive OpenStreetMap with:
 * - Start Location Marker (Green Pin / Start Flag)
 * - Destination Marker (Red Pin / Destination Flag)
 * - Dynamic Route Polyline
 * - Automatic Route viewport fitBounds
 * - Active driving car animation
 * - Riyadh landmarks selection
 * - Driving Camera Mode (heading-locked, vehicle offset below center)
 *
 * INCREMENTAL IMPROVEMENTS (see report):
 * 1. Smooth client-side interpolation of the vehicle marker + heading between
 *    GPS updates, with map-matching (projectPointToSegment / projectGpsToRoute)
 *    still driven by the *real* GPS position (not the interpolated one).
 * 2. Off-route detection with debounced MAP_OFF_ROUTE event + reroute cooldown.
 * 3. Speed-aware, jitter-resistant driving camera (dynamic forward look-ahead).
 */

import React, { useRef, useEffect, useCallback } from 'react';
import { StyleSheet, View } from 'react-native';
import { WebView, WebViewMessageEvent } from 'react-native-webview';
import { AppLocation, RoutePoint, TrafficCamera } from '@/types/navigation';

export const FALLBACK_LOCATION = {
  latitude: 31.9539,
  longitude: 35.9106,
};

export type Coordinates = {
  latitude: number;
  longitude: number;
};

/** Payload delivered when the vehicle has been off-route for a sustained period. */
export type OffRouteEvent = {
  latitude: number;
  longitude: number;
  distanceFromRoute: number;
  routeSegmentIndex: number;
};

type MapSurfaceProps = {
  startLocation: AppLocation;
  destination?: AppLocation | null;
  /** Real road-based route geometry from OSRM. Overrides straight-line polyline when provided. */
  routeGeometry?: RoutePoint[] | null;
  trafficCameras?: TrafficCamera[];
  simulationLocation?: Coordinates | null;
  heading?: number | null;
  /** Optional instantaneous speed in m/s, if the GPS layer provides it. Used for
   *  dynamic camera look-ahead and to decide whether GPS heading is trustworthy.
   *  If omitted, speed is estimated in-WebView from consecutive position deltas. */
  speed?: number | null;
  isNavigating?: boolean;
  onSelectLocation?: (loc: AppLocation) => void;
  recenterTrigger?: number;
  focusNonce?: number;
  zoomInNonce?: number;
  zoomOutNonce?: number;
  /** Activates heading-locked driving camera when true */
  isDrivingCamera?: boolean;
  /** Index in routeGeometry closest to current GPS position — for remaining route rendering */
  currentRouteIndex?: number;
  /** Called when user manually drags the map (disabling auto-follow) */
  onFollowModeDisabled?: () => void;
  /** Increment to re-enable follow mode and fly back to vehicle */
  reEnableFollowNonce?: number;
  /**
   * Called when the vehicle has been sufficiently far from the active route for a
   * sustained period. The existing navigation layer should use this hook to request
   * a new OSRM route (reusing whatever route-fetching mechanism already exists) and
   * then feed the result back in via the `routeGeometry` prop as usual.
   */
  onOffRoute?: (event: OffRouteEvent) => void;
};

const LEAFLET_HTML = `
<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no" />
  <link rel="stylesheet" href="https://unpkg.com/leaflet@1.9.4/dist/leaflet.css" />
  <script src="https://unpkg.com/leaflet@1.9.4/dist/leaflet.js"></script>
  <style>
    html, body, #map {
      width: 100%;
      height: 100%;
      margin: 0;
      padding: 0;
      background: #0D1117;
      overflow: hidden;
      -webkit-tap-highlight-color: transparent;
      user-select: none;
    }
    .leaflet-control-attribution {
      font-size: 8px !important;
      background: rgba(13, 17, 23, 0.7) !important;
      color: #8B949E !important;
      padding: 2px 5px !important;
      border-radius: 4px;
    }
    .leaflet-control-attribution a {
      color: #58A6FF !important;
      text-decoration: none;
    }
    
    /* Start Pin (Green) */
    .start-pin {
      display: flex;
      align-items: center;
      justify-content: center;
      width: 34px;
      height: 34px;
      border-radius: 50%;
      background: #10B981;
      border: 3px solid #FFFFFF;
      box-shadow: 0 0 14px rgba(16, 185, 129, 0.8), 0 4px 6px rgba(0,0,0,0.4);
      color: #FFFFFF;
      font-size: 16px;
      position: relative;
    }
    .start-pulse {
      position: absolute;
      top: -8px;
      left: -8px;
      width: 44px;
      height: 44px;
      border-radius: 50%;
      border: 2px solid #10B981;
      animation: pulseGreen 2s infinite ease-out;
      pointer-events: none;
    }
    @keyframes pulseGreen {
      0% { transform: scale(0.7); opacity: 1; }
      100% { transform: scale(1.6); opacity: 0; }
    }

    /* Destination Pin (Red/Neon) */
    .dest-pin {
      display: flex;
      align-items: center;
      justify-content: center;
      width: 36px;
      height: 36px;
      border-radius: 50%;
      background: #EF4444;
      border: 3px solid #FFFFFF;
      box-shadow: 0 0 16px rgba(239, 68, 68, 0.85), 0 4px 8px rgba(0,0,0,0.5);
      color: #FFFFFF;
      font-size: 18px;
      position: relative;
      animation: bouncePin 1.5s infinite alternate ease-in-out;
    }
    @keyframes bouncePin {
      0% { transform: translateY(0); }
      100% { transform: translateY(-6px); }
    }

    /* Vehicle arrow marker for real GPS direction */
    .car-pin {
      display: flex;
      align-items: center;
      justify-content: center;
      width: 48px;
      height: 48px;
      border-radius: 50%;
      background: rgba(0, 102, 255, 0.96);
      border: 3px solid #FFFFFF;
      box-shadow: 0 0 20px rgba(0, 102, 255, 0.9), 0 0 0 5px rgba(0,102,255,0.22);
      position: relative;
      z-index: 1000;
    }
    .car-arrow {
      width: 0;
      height: 0;
      border-left: 9px solid transparent;
      border-right: 9px solid transparent;
      border-bottom: 18px solid #FFFFFF;
      transform-origin: center center;
      filter: drop-shadow(0 2px 2px rgba(0,0,0,0.2));
      margin-top: 2px;
      transition: transform 0.28s cubic-bezier(0.25, 0.1, 0.25, 1);
    }

    /* Landmark Location Pin */
    .landmark-pin {
      display: flex;
      align-items: center;
      justify-content: center;
      width: 30px;
      height: 30px;
      border-radius: 50%;
      background: #1F2937;
      border: 2px solid #9CA3AF;
      box-shadow: 0 2px 6px rgba(0,0,0,0.3);
      color: #FFFFFF;
      font-size: 13px;
      cursor: pointer;
      transition: transform 0.2s;
    }
    .landmark-pin:active {
      transform: scale(1.2);
    }

    .camera-pin {
      display: flex;
      align-items: center;
      justify-content: center;
      width: 28px;
      height: 28px;
      border-radius: 50%;
      background: #7F1D1D;
      border: 2px solid #FCA5A5;
      box-shadow: 0 0 10px rgba(248, 113, 113, 0.65), 0 2px 5px rgba(0,0,0,0.45);
      font-size: 14px;
    }
  </style>
</head>
<body>
  <div id="map"></div>
  <script>
    var map = L.map('map', {
      zoomControl: false,
      attributionControl: true,
      touchZoom: true,
      doubleClickZoom: true,
      dragging: true
    }).setView([31.9539, 35.9106], 13);

    // Public OSM tiles: no API key required for standard development use.
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      subdomains: 'abc',
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
    }).addTo(map);

    var startMarker = null;
    var destMarker = null;
    var carMarker = null;
    var carArrowElCache = null; // cached DOM node for the arrow, so heading can be rotated without recreating the icon
    var routePolyline = null;
    var routeHalo = null;
    var remainingPolyline = null;
    var remainingHalo = null;
    var cameraMarkers = {};
    var fullRoutePoints = null; // full OSRM geometry for remaining-route slicing

    // ====== DRIVING CAMERA & HEADING STATE ======
    var isDrivingMode = false;
    var followMode = false;
    var currentHeadingDeg = 0;     // logical (unwrapped) heading target, may exceed 0-360
    var displayedHeadingDeg = 0;   // interpolated heading actually rendered
    var lastVehicleLat = null;
    var lastVehicleLng = null;
    var currentRouteSegmentIndex = 0;
    var currentSegmentT = 0;
    var lastDrawnSegmentIndex = -1;
    var lastDrawnProjLat = null;
    var lastDrawnProjLng = null;
    var lastDrawnVehicleLat = null;
    var lastDrawnVehicleLng = null;
    var DRIVE_ZOOM = 17;
    var FORWARD_OFFSET_M = 75; // Forward camera look-ahead in meters (default / fallback)
    var MIN_LOOKAHEAD_M = 35;
    var MAX_LOOKAHEAD_M = 120;
    var smoothedForwardOffset = FORWARD_OFFSET_M;

    // ------ Improvement 1: smooth interpolation state ------
    var animFrameId = null;
    var displayedVehicleLat = null;   // interpolated marker position actually rendered
    var displayedVehicleLng = null;
    var ANIM_DURATION_MS = 650;       // default tween duration between GPS fixes
    var LARGE_JUMP_METERS = 120;      // abnormal jump -> teleport instead of tweening
    var lastPositionTimestamp = null; // for speed estimation + adaptive tween duration
    var currentSpeedMps = 0;          // smoothed speed estimate (m/s)
    var MIN_SPEED_FOR_GPS_HEADING = 0.6; // below this, GPS heading is unreliable; use route bearing

    // ------ Improvement 2: off-route detection state ------
    var OFF_ROUTE_THRESHOLD_M = 50;
    var OFF_ROUTE_TRIGGER_COUNT = 3;      // consecutive suspicious updates
    var OFF_ROUTE_SUSTAINED_MS = 6000;    // or this much continuous deviation
    var REROUTE_COOLDOWN_MS = 15000;      // don't re-request a reroute more often than this
    var offRouteConsecutiveCount = 0;
    var offRouteSuspectStartTime = null;
    var isOffRoute = false;
    var lastRerouteRequestTime = 0;

    function shortestAngleDelta(from, to) {
      return ((to - from + 540) % 360) - 180;
    }

    function calculateBearing(lat1, lon1, lat2, lon2) {
      var dLon = (lon2 - lon1) * (Math.PI / 180);
      var lat1Rad = lat1 * (Math.PI / 180);
      var lat2Rad = lat2 * (Math.PI / 180);
      var y = Math.sin(dLon) * Math.cos(lat2Rad);
      var x = Math.cos(lat1Rad) * Math.sin(lat2Rad) -
              Math.sin(lat1Rad) * Math.cos(lat2Rad) * Math.cos(dLon);
      var brng = Math.atan2(y, x) * (180 / Math.PI);
      return (brng + 360) % 360;
    }

    function getInitialRouteHeading(points) {
      if (!points || points.length < 2) return null;
      for (var i = 0; i < points.length - 1; i++) {
        var p1 = points[i];
        var p2 = points[i + 1];
        var dLat = (p2[0] - p1[0]) * 111320;
        var dLon = (p2[1] - p1[1]) * 111320 * Math.cos(p1[0] * Math.PI / 180);
        var dist = Math.sqrt(dLat * dLat + dLon * dLon);
        if (dist > 5) {
          return calculateBearing(p1[0], p1[1], p2[0], p2[1]);
        }
      }
      return null;
    }

    // Bearing of the route at/around the given segment index — used as a heading
    // fallback when GPS heading is missing or unreliable (e.g. at very low speed).
    function getSegmentBearing(points, segIdx) {
      if (!points || points.length < 2) return null;
      var idx = Math.max(0, Math.min(segIdx, points.length - 2));
      var p1 = points[idx];
      var p2 = points[idx + 1];
      return calculateBearing(p1[0], p1[1], p2[0], p2[1]);
    }

    // Cheap equirectangular approximation — consistent with the meters-per-degree
    // constants already used throughout this file (good enough at city scale).
    function approxDistanceMeters(lat1, lng1, lat2, lng2) {
      var midLatRad = ((lat1 + lat2) / 2) * (Math.PI / 180);
      var dLat = (lat2 - lat1) * 111320;
      var dLng = (lng2 - lng1) * 111320 * Math.cos(midLatRad);
      return Math.sqrt(dLat * dLat + dLng * dLng);
    }

    function getOffsetTarget(lat, lng, headingDeg, forwardOffsetM) {
      var offset = (typeof forwardOffsetM === 'number' && isFinite(forwardOffsetM)) ? forwardOffsetM : FORWARD_OFFSET_M;
      var headingRad = headingDeg * (Math.PI / 180);
      var cosLat = Math.cos(lat * Math.PI / 180);
      var offsetLat = lat + (offset / 111320) * Math.cos(headingRad);
      var offsetLng = lng + (offset / (111320 * cosLat)) * Math.sin(headingRad);
      return [offsetLat, offsetLng];
    }

    // Speed-aware, bounded, jitter-resistant forward look-ahead.
    // low speed ~35-50m, normal ~60-90m, higher speed ~90-120m (smoothed).
    function getDynamicForwardOffset(speedMps) {
      var kmh = (typeof speedMps === 'number' && isFinite(speedMps) && speedMps > 0) ? speedMps * 3.6 : 0;
      var target;
      if (kmh < 20) {
        target = 40;
      } else if (kmh < 60) {
        target = 40 + ((kmh - 20) / 40) * 45; // ramps 40 -> 85
      } else {
        target = 85 + Math.min(1, (kmh - 60) / 60) * 30; // ramps 85 -> 115
      }
      target = Math.max(MIN_LOOKAHEAD_M, Math.min(MAX_LOOKAHEAD_M, target));
      // low-pass filter so the camera doesn't chase every small speed fluctuation
      smoothedForwardOffset = smoothedForwardOffset + (target - smoothedForwardOffset) * 0.15;
      return smoothedForwardOffset;
    }

    function getCarArrowElement() {
      if (carArrowElCache) return carArrowElCache;
      if (!carMarker) return null;
      var el = carMarker.getElement();
      if (!el) return null;
      carArrowElCache = el.querySelector('.car-arrow');
      return carArrowElCache;
    }

    // Cheap per-frame heading rotation: mutate the arrow's transform directly
    // instead of recreating the divIcon (which the naive setIcon approach would do).
    function renderHeading(angleDeg) {
      var arrowEl = getCarArrowElement();
      if (arrowEl) {
        arrowEl.style.transform = 'rotate(' + angleDeg + 'deg)';
      } else if (carMarker) {
        // Fallback (e.g. right after marker creation before the element is queryable)
        carMarker.setIcon(createCarIcon(angleDeg));
        carArrowElCache = null;
      }
    }

    function cancelVehicleAnimation() {
      if (animFrameId !== null) {
        cancelAnimationFrame(animFrameId);
        animFrameId = null;
      }
    }

    function applyCameraFollow(lat, lng, headingDeg) {
      if (!followMode || !isDrivingMode) return;
      var offset = getDynamicForwardOffset(currentSpeedMps);
      var target = getOffsetTarget(lat, lng, headingDeg, offset);
      // setView without animate: cheap, avoids stacking/competing with our own
      // rAF-driven interpolation, and avoids the jitter of repeated panTo() calls.
      map.setView(target, DRIVE_ZOOM, { animate: false });
    }

    // Requirement (Improvement 1): smoothly tween the visual marker + heading
    // between real GPS fixes. Route progress/map-matching always uses the real
    // GPS coordinate passed in here, never the interpolated display position.
    function animateVehicleTo(lat, lng, headingTarget, durationMs) {
      cancelVehicleAnimation();

      var fromLat = (displayedVehicleLat !== null) ? displayedVehicleLat : lat;
      var fromLng = (displayedVehicleLng !== null) ? displayedVehicleLng : lng;
      var fromHeading = displayedHeadingDeg;

      var jumpDist = approxDistanceMeters(fromLat, fromLng, lat, lng);

      var toHeading = fromHeading;
      if (typeof headingTarget === 'number' && isFinite(headingTarget)) {
        var delta = shortestAngleDelta(fromHeading, headingTarget);
        toHeading = fromHeading + delta;
      }
      currentHeadingDeg = toHeading;

      // Abnormally large jump (e.g. GPS glitch/teleport, or first fix) — snap instead
      // of tweening across an unrealistic distance.
      if (jumpDist > LARGE_JUMP_METERS || displayedVehicleLat === null) {
        displayedVehicleLat = lat;
        displayedVehicleLng = lng;
        displayedHeadingDeg = toHeading;
        if (carMarker) {
          carMarker.setLatLng([lat, lng]);
        }
        renderHeading(displayedHeadingDeg);
        applyCameraFollow(lat, lng, displayedHeadingDeg);
        return;
      }

      var startTime = null;
      function step(ts) {
        if (startTime === null) startTime = ts;
        var t = Math.min(1, (ts - startTime) / durationMs);
        // ease-out for a slightly more natural stop at each fix
        var eased = 1 - Math.pow(1 - t, 2);

        displayedVehicleLat = fromLat + (lat - fromLat) * eased;
        displayedVehicleLng = fromLng + (lng - fromLng) * eased;
        displayedHeadingDeg = fromHeading + (toHeading - fromHeading) * eased;

        if (carMarker) {
          carMarker.setLatLng([displayedVehicleLat, displayedVehicleLng]);
        }
        renderHeading(displayedHeadingDeg);
        applyCameraFollow(displayedVehicleLat, displayedVehicleLng, displayedHeadingDeg);

        if (t < 1) {
          animFrameId = requestAnimationFrame(step);
        } else {
          animFrameId = null;
        }
      }
      animFrameId = requestAnimationFrame(step);
    }

    // Requirement 1: Accurate perpendicular projection onto route segment
    function projectPointToSegment(lat, lng, lat1, lng1, lat2, lng2) {
      var midLatRad = ((lat1 + lat2) / 2) * (Math.PI / 180);
      var cosLat = Math.cos(midLatRad);

      var dx = (lng2 - lng1) * 111320 * cosLat;
      var dy = (lat2 - lat1) * 111320;
      var px = (lng - lng1) * 111320 * cosLat;
      var py = (lat - lat1) * 111320;

      var segLenSq = dx * dx + dy * dy;
      if (segLenSq === 0) {
        return { point: [lat1, lng1], distSq: px * px + py * py, t: 0 };
      }

      var t = (px * dx + py * dy) / segLenSq;
      t = Math.max(0, Math.min(1, t));

      var projLat = lat1 + t * (lat2 - lat1);
      var projLng = lng1 + t * (lng2 - lng1);

      var distX = px - t * dx;
      var distY = py - t * dy;
      var distSq = distX * distX + distY * distY;

      return {
        point: [projLat, projLng],
        distSq: distSq,
        t: t
      };
    }

    // Find closest route segment to REAL GPS position with monotonic progress protection
    function projectGpsToRoute(lat, lng, points, fromSegmentIdx) {
      if (!points || points.length < 2) return null;
      var numSegments = points.length - 1;
      var startIdx = Math.max(0, Math.min(fromSegmentIdx || 0, numSegments - 1));

      var searchStart = startIdx;
      var searchEnd = Math.min(numSegments, startIdx + 80);

      var bestSegmentIdx = startIdx;
      var bestDistSq = Infinity;
      var bestProjPoint = points[startIdx];
      var bestT = 0;

      for (var i = searchStart; i < searchEnd; i++) {
        var p1 = points[i];
        var p2 = points[i + 1];
        var proj = projectPointToSegment(lat, lng, p1[0], p1[1], p2[0], p2[1]);
        if (proj.distSq < bestDistSq) {
          bestDistSq = proj.distSq;
          bestSegmentIdx = i;
          bestProjPoint = proj.point;
          bestT = proj.t;
        }
      }

      // Requirement 2: Monotonic progress - never move backward on current route
      var finalSegmentIdx = Math.max(startIdx, bestSegmentIdx);
      var finalDistSq = bestDistSq;
      if (finalSegmentIdx !== bestSegmentIdx) {
        var sp1 = points[finalSegmentIdx];
        var sp2 = points[finalSegmentIdx + 1];
        var reProj = projectPointToSegment(lat, lng, sp1[0], sp1[1], sp2[0], sp2[1]);
        bestProjPoint = reProj.point;
        bestT = reProj.t;
        finalDistSq = reProj.distSq;
      }

      // Monotonic t progression within the same segment
      if (finalSegmentIdx === startIdx) {
        bestT = Math.max(currentSegmentT, bestT);
        var pA = points[finalSegmentIdx];
        var pB = points[finalSegmentIdx + 1];
        bestProjPoint = [
          pA[0] + bestT * (pB[0] - pA[0]),
          pA[1] + bestT * (pB[1] - pA[1])
        ];
      }

      return {
        segmentIndex: finalSegmentIdx,
        projectedPoint: bestProjPoint,
        t: bestT,
        distSq: finalDistSq
      };
    }

    function resetOffRouteState() {
      offRouteConsecutiveCount = 0;
      offRouteSuspectStartTime = null;
      isOffRoute = false;
    }

    // Requirement (Improvement 2): debounced off-route detection driven off the
    // same projection already computed for map-matching — no extra route search.
    function evaluateOffRoute(lat, lng, distFromRouteM, segIdx) {
      var now = Date.now();

      if (distFromRouteM > OFF_ROUTE_THRESHOLD_M) {
        if (offRouteSuspectStartTime === null) {
          offRouteSuspectStartTime = now;
        }
        offRouteConsecutiveCount++;
        var sustainedMs = now - offRouteSuspectStartTime;

        var shouldFlag = (offRouteConsecutiveCount >= OFF_ROUTE_TRIGGER_COUNT) || (sustainedMs >= OFF_ROUTE_SUSTAINED_MS);

        if (shouldFlag) {
          isOffRoute = true;
          if ((now - lastRerouteRequestTime) >= REROUTE_COOLDOWN_MS) {
            lastRerouteRequestTime = now;
            if (window.ReactNativeWebView) {
              window.ReactNativeWebView.postMessage(JSON.stringify({
                type: 'MAP_OFF_ROUTE',
                latitude: lat,
                longitude: lng,
                distanceFromRoute: distFromRouteM,
                routeSegmentIndex: segIdx
              }));
            }
          }
        }
      } else {
        // Back within the acceptable corridor — clear the suspicion window.
        offRouteConsecutiveCount = 0;
        offRouteSuspectStartTime = null;
        isOffRoute = false;
      }
    }

    // Requirements 1, 2, 3: Projected start point, monotonic progress, efficient redraw check
    function updateRemainingRoute(lat, lng, points, force) {
      if (!points || points.length < 2) return;

      var projResult = projectGpsToRoute(lat, lng, points, currentRouteSegmentIndex);
      if (!projResult) return;

      var segIdx = projResult.segmentIndex;
      var projPoint = projResult.projectedPoint;
      var t = projResult.t;
      var distFromRouteM = Math.sqrt(projResult.distSq);

      // Off-route detection runs on every real GPS update regardless of whether
      // the polyline itself needs a redraw below.
      evaluateOffRoute(lat, lng, distFromRouteM, segIdx);

      // Requirement 3: Check whether meaningful progress occurred before redrawing
      var segmentChanged = (segIdx !== lastDrawnSegmentIndex);

      var cosLat = Math.cos(lat * Math.PI / 180);
      var projMoved = false;
      if (lastDrawnProjLat === null || lastDrawnProjLng === null) {
        projMoved = true;
      } else {
        var dLat = (projPoint[0] - lastDrawnProjLat) * 111320;
        var dLng = (projPoint[1] - lastDrawnProjLng) * 111320 * cosLat;
        if ((dLat * dLat + dLng * dLng) >= 9) { // >= 3 meters
          projMoved = true;
        }
      }

      var vehicleMoved = false;
      if (lastDrawnVehicleLat === null || lastDrawnVehicleLng === null) {
        vehicleMoved = true;
      } else {
        var vLat = (lat - lastDrawnVehicleLat) * 111320;
        var vLng = (lng - lastDrawnVehicleLng) * 111320 * cosLat;
        if ((vLat * vLat + vLng * vLng) >= 16) { // >= 4 meters
          vehicleMoved = true;
        }
      }

      // If no meaningful change and polyline is already rendered, skip redraw
      if (!force && !segmentChanged && !projMoved && !vehicleMoved && remainingPolyline) {
        return;
      }

      // Update monotonic and redraw state
      currentRouteSegmentIndex = segIdx;
      currentSegmentT = t;
      lastDrawnSegmentIndex = segIdx;
      lastDrawnProjLat = projPoint[0];
      lastDrawnProjLng = projPoint[1];
      lastDrawnVehicleLat = lat;
      lastDrawnVehicleLng = lng;

      // Requirement 1: Projected point is FIRST point, followed by remaining OSRM points
      var slice = [projPoint].concat(points.slice(segIdx + 1));
      if (slice.length < 2) {
        if (destMarker) {
          var destLatLng = destMarker.getLatLng();
          slice = [projPoint, [destLatLng.lat, destLatLng.lng]];
        } else {
          return;
        }
      }

      // In driving mode, ensure full static preview route is removed
      if (routePolyline) { map.removeLayer(routePolyline); routePolyline = null; }
      if (routeHalo) { map.removeLayer(routeHalo); routeHalo = null; }

      // Update existing Leaflet polyline paths in-place for maximum efficiency
      if (remainingHalo && remainingPolyline) {
        remainingHalo.setLatLngs(slice);
        remainingPolyline.setLatLngs(slice);
      } else {
        if (remainingHalo) { map.removeLayer(remainingHalo); }
        if (remainingPolyline) { map.removeLayer(remainingPolyline); }
        remainingHalo = L.polyline(slice, {
          color: '#00D4FF', weight: 10, opacity: 0.45, lineCap: 'round', lineJoin: 'round'
        }).addTo(map);
        remainingPolyline = L.polyline(slice, {
          color: '#0066FF', weight: 6, opacity: 0.98, lineCap: 'round', lineJoin: 'round'
        }).addTo(map);
      }
    }

    // Detect manual drag — disable auto-follow
    map.on('dragstart', function() {
      if (isDrivingMode && followMode) {
        followMode = false;
        if (window.ReactNativeWebView) {
          window.ReactNativeWebView.postMessage(JSON.stringify({ type: 'MAP_FOLLOW_DISABLED' }));
        }
      }
    });

    function createStartIcon() {
      return L.divIcon({
        className: '',
        html: '<div class="start-pin"><div class="start-pulse"></div>📍</div>',
        iconSize: [34, 34],
        iconAnchor: [17, 17]
      });
    }

    function createDestIcon() {
      return L.divIcon({
        className: '',
        html: '<div class="dest-pin">🏁</div>',
        iconSize: [36, 36],
        iconAnchor: [18, 18]
      });
    }

    function createCarIcon(angle) {
      var safeAngle = (typeof angle === 'number' && isFinite(angle)) ? angle : 0;
      return L.divIcon({
        className: '',
        html: '<div class="car-pin"><div class="car-arrow" style="transform: rotate(' + safeAngle + 'deg);"></div></div>',
        iconSize: [48, 48],
        iconAnchor: [24, 24]
      });
    }

    function createCameraIcon() {
      return L.divIcon({
        className: '',
        html: '<div class="camera-pin">📷</div>',
        iconSize: [28, 28],
        iconAnchor: [14, 14]
      });
    }

    function syncCameraMarkers(cameras) {
      var activeIds = {};
      (cameras || []).forEach(function(camera) {
        if (!camera || !camera.id || !Number.isFinite(camera.latitude) || !Number.isFinite(camera.longitude)) return;
        activeIds[camera.id] = true;
        if (!cameraMarkers[camera.id]) {
          cameraMarkers[camera.id] = L.marker([camera.latitude, camera.longitude], {
            icon: createCameraIcon(),
            zIndexOffset: 1050
          }).addTo(map);
        } else {
          cameraMarkers[camera.id].setLatLng([camera.latitude, camera.longitude]);
        }
      });
      Object.keys(cameraMarkers).forEach(function(id) {
        if (!activeIds[id]) {
          map.removeLayer(cameraMarkers[id]);
          delete cameraMarkers[id];
        }
      });
    }

    function fitBoth(start, dest) {
      var bounds = L.latLngBounds([
        [start.latitude, start.longitude],
        [dest.latitude, dest.longitude]
      ]);
      map.fitBounds(bounds, {
        paddingTopLeft: [50, 140],
        paddingBottomRight: [50, 260],
        maxZoom: 15,
        animate: true
      });
    }

    window.onMessage = function(data) {
      try {
        var msg = typeof data === 'string' ? JSON.parse(data) : data;

        if (msg.type === 'SYNC_ROUTE_STATE') {
          var start = msg.startLocation;
          var dest = msg.destination;
          var sim = msg.simulationLocation;
          var isNav = msg.isNavigating;
          syncCameraMarkers(msg.trafficCameras);

          if (start) {
            if (!startMarker) {
              startMarker = L.marker([start.latitude, start.longitude], {
                icon: createStartIcon(),
                zIndexOffset: 900
              }).addTo(map);
            } else {
              startMarker.setLatLng([start.latitude, start.longitude]);
            }
          }

          if (dest) {
            if (!destMarker) {
              destMarker = L.marker([dest.latitude, dest.longitude], {
                icon: createDestIcon(),
                zIndexOffset: 950
              }).addTo(map);
            } else {
              destMarker.setLatLng([dest.latitude, dest.longitude]);
            }
          } else if (destMarker) {
            map.removeLayer(destMarker);
            destMarker = null;
          }

          // Fallback straight line if start and dest exist but no road geometry received yet (preview mode only)
          if (!isDrivingMode) {
            if (start && dest && !fullRoutePoints && !routePolyline) {
              var straightPoints = [
                [start.latitude, start.longitude],
                [dest.latitude, dest.longitude]
              ];
              routeHalo = L.polyline(straightPoints, {
                color: '#FFFFFF',
                weight: 8,
                opacity: 0.2,
                lineCap: 'round',
                lineJoin: 'round',
                dashArray: '6, 8'
              }).addTo(map);
              routePolyline = L.polyline(straightPoints, {
                color: '#0066FF',
                weight: 4,
                opacity: 0.85,
                lineCap: 'round',
                lineJoin: 'round',
                dashArray: '6, 8'
              }).addTo(map);
            } else if (!start || !dest) {
              if (routePolyline && !fullRoutePoints) {
                map.removeLayer(routePolyline);
                routePolyline = null;
              }
              if (routeHalo && !fullRoutePoints) {
                map.removeLayer(routeHalo);
                routeHalo = null;
              }
            }
          }

          if (isNav && sim) {
            var heading = typeof msg.heading === 'number' ? msg.heading : currentHeadingDeg;
            if (!carMarker) {
              carMarker = L.marker([sim.latitude, sim.longitude], {
                icon: createCarIcon(displayedHeadingDeg || heading),
                zIndexOffset: 1200
              }).addTo(map);
              carArrowElCache = null;
              displayedVehicleLat = sim.latitude;
              displayedVehicleLng = sim.longitude;
            } else {
              carMarker.setLatLng([sim.latitude, sim.longitude]);
            }
          } else if (!isDrivingMode && carMarker) {
            cancelVehicleAnimation();
            map.removeLayer(carMarker);
            carMarker = null;
            carArrowElCache = null;
            displayedVehicleLat = null;
            displayedVehicleLng = null;
          }

        } else if (msg.type === 'SET_DRIVING_CAMERA') {
          isDrivingMode = true;
          followMode = true;
          lastVehicleLat = msg.lat;
          lastVehicleLng = msg.lng;
          lastPositionTimestamp = Date.now();
          currentSpeedMps = 0;
          smoothedForwardOffset = FORWARD_OFFSET_M;

          // Reset monotonic progress for navigation start
          currentRouteSegmentIndex = 0;
          currentSegmentT = 0;
          lastDrawnSegmentIndex = -1;
          lastDrawnProjLat = null;
          lastDrawnProjLng = null;
          lastDrawnVehicleLat = null;
          lastDrawnVehicleLng = null;
          resetOffRouteState();

          // Remove static full route line from start
          if (routePolyline) { map.removeLayer(routePolyline); routePolyline = null; }
          if (routeHalo) { map.removeLayer(routeHalo); routeHalo = null; }

          // Determine initial heading:
          // 1. Valid non-zero GPS heading if available
          // 2. Otherwise bearing of first meaningful OSRM route segment
          var initialHeading = null;
          if (typeof msg.heading === 'number' && isFinite(msg.heading) && msg.heading > 0) {
            initialHeading = msg.heading;
          } else if (fullRoutePoints && fullRoutePoints.length > 1) {
            initialHeading = getInitialRouteHeading(fullRoutePoints);
          }
          if (initialHeading === null) {
            initialHeading = 0;
          }

          currentHeadingDeg = initialHeading;
          displayedHeadingDeg = initialHeading;
          displayedVehicleLat = msg.lat;
          displayedVehicleLng = msg.lng;
          cancelVehicleAnimation();

          if (carMarker) {
            carMarker.setLatLng([msg.lat, msg.lng]);
            carArrowElCache = null;
          } else {
            carMarker = L.marker([msg.lat, msg.lng], {
              icon: createCarIcon(displayedHeadingDeg),
              zIndexOffset: 1200
            }).addTo(map);
            carArrowElCache = null;
          }
          renderHeading(displayedHeadingDeg);

          // Camera focuses ahead in direction of travel (no container rotation!)
          var drivTarget = getOffsetTarget(msg.lat, msg.lng, currentHeadingDeg, smoothedForwardOffset);
          map.setView(drivTarget, DRIVE_ZOOM, { animate: false });

          if (fullRoutePoints && fullRoutePoints.length > 1) {
            updateRemainingRoute(msg.lat, msg.lng, fullRoutePoints, true);
          }

        } else if (msg.type === 'UPDATE_DRIVING_POSITION') {
          var nowTs = Date.now();
          var newLat = msg.lat;
          var newLng = msg.lng;

          // ---- Speed estimation (Improvement 3 input) ----
          var providedSpeed = (typeof msg.speed === 'number' && isFinite(msg.speed) && msg.speed >= 0) ? msg.speed : null;
          if (providedSpeed !== null) {
            currentSpeedMps = providedSpeed;
          } else if (lastVehicleLat !== null && lastVehicleLng !== null && lastPositionTimestamp !== null) {
            var dtSec = (nowTs - lastPositionTimestamp) / 1000;
            if (dtSec > 0.05) {
              var moveDist = approxDistanceMeters(lastVehicleLat, lastVehicleLng, newLat, newLng);
              var instSpeed = moveDist / dtSec;
              // low-pass filter to avoid speed (and therefore camera look-ahead) jitter
              currentSpeedMps = currentSpeedMps * 0.7 + instSpeed * 0.3;
            }
          }

          // ---- Heading target: trust GPS heading only when moving meaningfully,
          //      otherwise fall back to the current route segment's bearing. ----
          var headingTarget = null;
          if (typeof msg.heading === 'number' && isFinite(msg.heading) && msg.heading >= 0 && currentSpeedMps >= MIN_SPEED_FOR_GPS_HEADING) {
            headingTarget = msg.heading;
          } else if (fullRoutePoints && fullRoutePoints.length > 1) {
            var fallbackBearing = getSegmentBearing(fullRoutePoints, currentRouteSegmentIndex);
            if (fallbackBearing !== null) headingTarget = fallbackBearing;
          }

          // ---- Improvement 1: tween the visual marker/heading instead of snapping ----
          var adaptiveDuration = ANIM_DURATION_MS;
          if (lastPositionTimestamp !== null) {
            var gapMs = nowTs - lastPositionTimestamp;
            if (gapMs > 150 && gapMs < 4000) {
              adaptiveDuration = Math.max(250, Math.min(1200, gapMs));
            }
          }
          animateVehicleTo(newLat, newLng, headingTarget, adaptiveDuration);

          lastVehicleLat = newLat;
          lastVehicleLng = newLng;
          lastPositionTimestamp = nowTs;

          // ---- Map matching + off-route detection: always uses the REAL GPS fix ----
          if (isDrivingMode && fullRoutePoints && fullRoutePoints.length > 1) {
            updateRemainingRoute(newLat, newLng, fullRoutePoints, false);
          }

        } else if (msg.type === 'UPDATE_REMAINING_ROUTE') {
          if (typeof msg.routeIndex === 'number' && msg.routeIndex > currentRouteSegmentIndex) {
            currentRouteSegmentIndex = msg.routeIndex;
            currentSegmentT = 0;
          }
          if (fullRoutePoints && fullRoutePoints.length > 1 && lastVehicleLat !== null && lastVehicleLng !== null) {
            updateRemainingRoute(lastVehicleLat, lastVehicleLng, fullRoutePoints, false);
          }

        } else if (msg.type === 'ENABLE_FOLLOW_MODE') {
          followMode = true;
          if (lastVehicleLat !== null && lastVehicleLng !== null) {
            var reTarget = getOffsetTarget(lastVehicleLat, lastVehicleLng, currentHeadingDeg, smoothedForwardOffset);
            map.panTo(reTarget, { animate: true, duration: 0.6 });
          }

        } else if (msg.type === 'SET_ROUTE_PREVIEW') {
          isDrivingMode = false;
          followMode = false;
          cancelVehicleAnimation();
          currentRouteSegmentIndex = 0;
          currentSegmentT = 0;
          lastDrawnSegmentIndex = -1;
          lastDrawnProjLat = null;
          lastDrawnProjLng = null;
          lastDrawnVehicleLat = null;
          lastDrawnVehicleLng = null;
          resetOffRouteState();
          if (remainingPolyline) { map.removeLayer(remainingPolyline); remainingPolyline = null; }
          if (remainingHalo) { map.removeLayer(remainingHalo); remainingHalo = null; }
          // Restore full route line for preview
          if (fullRoutePoints && fullRoutePoints.length >= 2) {
            if (!routeHalo) {
              routeHalo = L.polyline(fullRoutePoints, {
                color: '#FFFFFF', weight: 10, opacity: 0.25, lineCap: 'round', lineJoin: 'round'
              }).addTo(map);
            }
            if (!routePolyline) {
              routePolyline = L.polyline(fullRoutePoints, {
                color: '#0066FF', weight: 5, opacity: 0.95, lineCap: 'round', lineJoin: 'round'
              }).addTo(map);
            }
          }
          if (msg.start && msg.dest) { fitBoth(msg.start, msg.dest); }

        } else if (msg.type === 'CENTER_CAMERA' || msg.type === 'FOCUS_LOCATION') {
          map.flyTo([msg.lat, msg.lng], msg.zoom || 15, { duration: 0.85 });
        } else if (msg.type === 'FIT_BOUNDS' && msg.start && msg.dest) {
          fitBoth(msg.start, msg.dest);
        } else if (msg.type === 'DRAW_ROUTE_GEOMETRY') {
          if (routePolyline) { map.removeLayer(routePolyline); routePolyline = null; }
          if (routeHalo) { map.removeLayer(routeHalo); routeHalo = null; }
          if (remainingPolyline) { map.removeLayer(remainingPolyline); remainingPolyline = null; }
          if (remainingHalo) { map.removeLayer(remainingHalo); remainingHalo = null; }

          var geoPoints = msg.points; // [[lat, lng], ...]
          if (!geoPoints || geoPoints.length < 2) return;

          fullRoutePoints = geoPoints;

          // Reset monotonic progress for new route (initial or reroute)
          currentRouteSegmentIndex = 0;
          currentSegmentT = 0;
          lastDrawnSegmentIndex = -1;
          lastDrawnProjLat = null;
          lastDrawnProjLng = null;
          lastDrawnVehicleLat = null;
          lastDrawnVehicleLng = null;
          // A fresh route (e.g. post-reroute) shouldn't immediately re-trigger
          // off-route again; give it a clean window but keep a short cooldown
          // so a still-bad fix doesn't cause a reroute storm.
          resetOffRouteState();
          lastRerouteRequestTime = Date.now();

          if (isDrivingMode) {
            // In driving mode, only draw the diminishing remaining route line from projected GPS point
            if (lastVehicleLat !== null && lastVehicleLng !== null) {
              updateRemainingRoute(lastVehicleLat, lastVehicleLng, fullRoutePoints, true);
            }
          } else {
            // In preview mode, draw full route from start to destination
            routeHalo = L.polyline(geoPoints, {
              color: '#FFFFFF',
              weight: 10,
              opacity: 0.25,
              lineCap: 'round',
              lineJoin: 'round'
            }).addTo(map);

            routePolyline = L.polyline(geoPoints, {
              color: '#0066FF',
              weight: 5,
              opacity: 0.95,
              lineCap: 'round',
              lineJoin: 'round'
            }).addTo(map);
          }

          // If navigation started while waiting for route, apply initial bearing now
          if (isDrivingMode && currentHeadingDeg === 0) {
            var rHeading = getInitialRouteHeading(fullRoutePoints);
            if (rHeading !== null) {
              currentHeadingDeg = rHeading;
              displayedHeadingDeg = rHeading;
              renderHeading(displayedHeadingDeg);
              if (followMode && lastVehicleLat !== null && lastVehicleLng !== null) {
                var initTarget = getOffsetTarget(lastVehicleLat, lastVehicleLng, currentHeadingDeg, smoothedForwardOffset);
                map.panTo(initTarget, { animate: true, duration: 0.5 });
              }
            }
          }
        } else if (msg.type === 'CLEAR_ROUTE') {
          if (routePolyline) { map.removeLayer(routePolyline); routePolyline = null; }
          if (routeHalo) { map.removeLayer(routeHalo); routeHalo = null; }
          if (remainingPolyline) { map.removeLayer(remainingPolyline); remainingPolyline = null; }
          if (remainingHalo) { map.removeLayer(remainingHalo); remainingHalo = null; }
          fullRoutePoints = null;
          currentRouteSegmentIndex = 0;
          currentSegmentT = 0;
          lastDrawnSegmentIndex = -1;
          lastDrawnProjLat = null;
          lastDrawnProjLng = null;
          lastDrawnVehicleLat = null;
          lastDrawnVehicleLng = null;
          resetOffRouteState();
        } else if (msg.type === 'ZOOM_IN') {
          map.zoomIn();
        } else if (msg.type === 'ZOOM_OUT') {
          map.zoomOut();
        }
      } catch (e) {
        console.error('Error handling map command', e);
      }
    };
  </script>
</body>
</html>
`;

export default function MapSurface({
  startLocation,
  destination,
  routeGeometry,
  trafficCameras = [],
  simulationLocation,
  heading = 0,
  speed = null,
  isNavigating = false,
  recenterTrigger,
  focusNonce,
  zoomInNonce,
  zoomOutNonce,
  isDrivingCamera = false,
  currentRouteIndex = 0,
  onFollowModeDisabled,
  reEnableFollowNonce,
  onOffRoute,
}: MapSurfaceProps) {
  const webViewRef = useRef<WebView<unknown>>(null);
  const isLoadedRef = useRef(false);
  const lastFollowedLocationRef = useRef<{ latitude: number; longitude: number } | null>(null);
  // Throttle refs for UPDATE_DRIVING_POSITION
  const lastSentPositionRef = useRef<{ lat: number; lng: number } | null>(null);
  const lastSentHeadingRef = useRef<number>(0);
  // Track driving camera activation
  const drivingCameraActiveRef = useRef(false);

  const postToMap = useCallback((payload: object) => {
    if (!isLoadedRef.current || !webViewRef.current) return;
    const js = `if (window.onMessage) { window.onMessage(${JSON.stringify(payload)}); } true;`;
    webViewRef.current.injectJavaScript(js);
  }, []);

  const syncState = useCallback(() => {
    postToMap({
      type: 'SYNC_ROUTE_STATE',
      startLocation: {
        latitude: startLocation.latitude,
        longitude: startLocation.longitude,
      },
      destination: destination
        ? {
            latitude: destination.latitude,
            longitude: destination.longitude,
          }
        : null,
      simulationLocation: simulationLocation
        ? {
            latitude: simulationLocation.latitude,
            longitude: simulationLocation.longitude,
          }
        : null,
      heading,
      isNavigating,
      trafficCameras,
    });
  }, [postToMap, startLocation, destination, simulationLocation, heading, isNavigating, trafficCameras]);

  useEffect(() => {
    syncState();
  }, [syncState]);

  // Send real road geometry (or fallback straight line) to Leaflet
  const sendRouteGeometry = useCallback(() => {
    if (!isLoadedRef.current) return;
    if (routeGeometry && routeGeometry.length >= 2) {
      const points = routeGeometry.map((p) => [p.latitude, p.longitude]);
      postToMap({ type: 'DRAW_ROUTE_GEOMETRY', points });
    } else if (startLocation && destination) {
      const points = [
        [startLocation.latitude, startLocation.longitude],
        [destination.latitude, destination.longitude],
      ];
      postToMap({ type: 'DRAW_ROUTE_GEOMETRY', points });
    } else {
      postToMap({ type: 'CLEAR_ROUTE' });
    }
  }, [postToMap, routeGeometry, startLocation, destination]);

  useEffect(() => {
    sendRouteGeometry();
  }, [sendRouteGeometry]);

  // ─── Driving Camera Activation / Deactivation ───────────────────────────
  useEffect(() => {
    if (!isLoadedRef.current) return;
    if (isDrivingCamera && simulationLocation && !drivingCameraActiveRef.current) {
      drivingCameraActiveRef.current = true;
      postToMap({
        type: 'SET_DRIVING_CAMERA',
        lat: simulationLocation.latitude,
        lng: simulationLocation.longitude,
        heading: heading ?? 0,
        routeIndex: currentRouteIndex,
      });
    } else if (!isDrivingCamera && drivingCameraActiveRef.current) {
      drivingCameraActiveRef.current = false;
      postToMap({
        type: 'SET_ROUTE_PREVIEW',
        start: { latitude: startLocation.latitude, longitude: startLocation.longitude },
        dest: destination ? { latitude: destination.latitude, longitude: destination.longitude } : null,
      });
    }
  }, [isDrivingCamera, simulationLocation, heading, currentRouteIndex, postToMap, startLocation, destination]);

  // ─── Throttled UPDATE_DRIVING_POSITION during active driving ────────────
  useEffect(() => {
    if (!isDrivingCamera || !simulationLocation || !isLoadedRef.current) return;
    const lat = simulationLocation.latitude;
    const lng = simulationLocation.longitude;
    const hdg = heading ?? 0;
    const lastPos = lastSentPositionRef.current;
    const distM = lastPos
      ? Math.sqrt(
          Math.pow((lat - lastPos.lat) * 111_000, 2) +
          Math.pow((lng - lastPos.lng) * 111_000, 2)
        )
      : Infinity;
    let headingDiff = Math.abs(hdg - lastSentHeadingRef.current);
    if (headingDiff > 180) headingDiff = 360 - headingDiff;
    if (distM > 3 || headingDiff > 5) {
      lastSentPositionRef.current = { lat, lng };
      lastSentHeadingRef.current = hdg;
      postToMap({
        type: 'UPDATE_DRIVING_POSITION',
        lat,
        lng,
        heading: hdg,
        routeIndex: currentRouteIndex,
        // Pass real speed through if the GPS layer provides it; the WebView
        // falls back to estimating speed from consecutive fixes if omitted.
        speed: typeof speed === 'number' && isFinite(speed) ? speed : undefined,
      });
    }
  }, [simulationLocation, heading, speed, isDrivingCamera, postToMap, currentRouteIndex]);

  // ─── UPDATE_REMAINING_ROUTE when route index advances ──────────────────
  useEffect(() => {
    if (!isDrivingCamera || !isLoadedRef.current) return;
    postToMap({ type: 'UPDATE_REMAINING_ROUTE', routeIndex: currentRouteIndex });
  }, [currentRouteIndex, isDrivingCamera, postToMap]);

  // ─── Re-enable follow mode on demand ───────────────────────────────────
  useEffect(() => {
    if (!reEnableFollowNonce || !isLoadedRef.current) return;
    postToMap({ type: 'ENABLE_FOLLOW_MODE' });
  }, [reEnableFollowNonce, postToMap]);

  // ─── Non-driving-camera auto-follow (existing behavior) ─────────────────
  useEffect(() => {
    if (isDrivingCamera) return; // driving camera handles its own following
    if (!simulationLocation || !isNavigating) {
      lastFollowedLocationRef.current = null;
      return;
    }

    const currentPoint = {
      latitude: simulationLocation.latitude,
      longitude: simulationLocation.longitude,
    };

    if (!lastFollowedLocationRef.current) {
      lastFollowedLocationRef.current = currentPoint;
      postToMap({
        type: 'CENTER_CAMERA',
        lat: currentPoint.latitude,
        lng: currentPoint.longitude,
        zoom: 15,
      });
      return;
    }

    const distanceMeters = Math.sqrt(
      Math.pow((currentPoint.latitude - lastFollowedLocationRef.current.latitude) * 111_000, 2) +
      Math.pow((currentPoint.longitude - lastFollowedLocationRef.current.longitude) * 111_000, 2)
    );

    if (distanceMeters > 12) {
      lastFollowedLocationRef.current = currentPoint;
      postToMap({
        type: 'CENTER_CAMERA',
        lat: currentPoint.latitude,
        lng: currentPoint.longitude,
        zoom: 15,
      });
    }
  }, [simulationLocation, isNavigating, isDrivingCamera, postToMap]);

  useEffect(() => {
    if (!recenterTrigger) return;
    if (isDrivingCamera) {
      postToMap({ type: 'ENABLE_FOLLOW_MODE' });
    } else {
      postToMap({
        type: 'CENTER_CAMERA',
        lat: startLocation.latitude,
        lng: startLocation.longitude,
        zoom: 15,
      });
    }
  }, [recenterTrigger, startLocation, isDrivingCamera, postToMap]);

  useEffect(() => {
    if (!focusNonce) return;
    if (destination) {
      postToMap({
        type: 'FIT_BOUNDS',
        start: {
          latitude: startLocation.latitude,
          longitude: startLocation.longitude,
        },
        dest: {
          latitude: destination.latitude,
          longitude: destination.longitude,
        },
      });
      return;
    }
    postToMap({
      type: 'FOCUS_LOCATION',
      lat: startLocation.latitude,
      lng: startLocation.longitude,
      zoom: 16,
    });
  }, [focusNonce, destination, startLocation, postToMap]);

  useEffect(() => {
    if (!zoomInNonce) return;
    postToMap({ type: 'ZOOM_IN' });
  }, [zoomInNonce, postToMap]);

  useEffect(() => {
    if (!zoomOutNonce) return;
    postToMap({ type: 'ZOOM_OUT' });
  }, [zoomOutNonce, postToMap]);

  const handleMessage = (event: WebViewMessageEvent) => {
    try {
      const msg = JSON.parse(event.nativeEvent.data) as {
        type: string;
        latitude?: number;
        longitude?: number;
        distanceFromRoute?: number;
        routeSegmentIndex?: number;
      };
      if (msg.type === 'MAP_FOLLOW_DISABLED') {
        onFollowModeDisabled?.();
      } else if (msg.type === 'MAP_OFF_ROUTE') {
        // Clean hook into the existing navigation layer: forward the event so it
        // can request a fresh OSRM route using whatever mechanism already exists,
        // then feed the result back in via the `routeGeometry` prop as usual.
        if (
          onOffRoute &&
          typeof msg.latitude === 'number' &&
          typeof msg.longitude === 'number' &&
          typeof msg.distanceFromRoute === 'number' &&
          typeof msg.routeSegmentIndex === 'number'
        ) {
          onOffRoute({
            latitude: msg.latitude,
            longitude: msg.longitude,
            distanceFromRoute: msg.distanceFromRoute,
            routeSegmentIndex: msg.routeSegmentIndex,
          });
        }
      }
    } catch {
      // ignore parse errors
    }
  };

  return (
    <View style={styles.container}>
      <WebView<unknown>
        ref={webViewRef}
        originWhitelist={['*']}
        source={{ html: LEAFLET_HTML }}
        style={styles.webview}
        javaScriptEnabled
        domStorageEnabled
        scrollEnabled={false}
        bounces={false}
        overScrollMode="never"
        onLoadEnd={() => {
          isLoadedRef.current = true;
          syncState();
          sendRouteGeometry();
          if (isDrivingCamera && simulationLocation) {
            drivingCameraActiveRef.current = true;
            postToMap({
              type: 'SET_DRIVING_CAMERA',
              lat: simulationLocation.latitude,
              lng: simulationLocation.longitude,
              heading: heading ?? 0,
              routeIndex: currentRouteIndex,
            });
          } else {
            postToMap({
              type: 'CENTER_CAMERA',
              lat: startLocation.latitude,
              lng: startLocation.longitude,
              zoom: 14,
            });
          }
        }}
        onMessage={handleMessage}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#0D1117',
  },
  webview: {
    flex: 1,
    backgroundColor: 'transparent',
  },
});