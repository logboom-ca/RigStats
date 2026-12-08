import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  Compass,
  Download,
  Fuel,
  Layers,
  Loader2,
  Map as MapIcon,
  MapPin,
  Maximize2,
  Minimize2,
  Minus,
  Mountain,
  Plus,
  RotateCcw,
  Route,
  Tag,
  WifiOff,
  X,
} from 'lucide-react';
import { useSync } from '../context/SyncContext';
import type { CurrencyCode, Expense, TripWaypoint } from '../types';
import {
  buildTripGpxXml,
  calculateConsecutiveHaversineDistances,
  formatCurrency,
  formatDriveDuration,
  formatNumber,
  hashRouteCoordinates,
  triggerFileDownload,
  type GpxWaypointInput,
  type RoadRouteResult,
  type UnifiedTripTimelineEntry,
} from '../utils/calculations';
import { isRawCoordinateLabel, resolveCoordinatesOffline } from '../data/locationCatalog';
import { fetchRoadRouteRemote, formatApiErrorMessage } from '../services/apiClient';
import { AccessibleModal } from './ui/AccessibleModal';

export interface IncomingLegInfo {
  fromLabel: string;
  straightKm: number;
  roadKm?: number;
  roadMinutes?: number;
}

interface TripRouteMapletProps {
  tripId?: string;
  tripName?: string;
  tripDescription?: string;
  waypoints: TripWaypoint[];
  fuelStops: Expense[];
  /** Optional pre-spliced Unified Trip Timeline (Phase 2). When provided, drives polyline, Haversine, OSRM, and GPX order. */
  timeline?: UnifiedTripTimelineEntry[];
  /** Optional controlled selected stop ID (`wp:<id>` or `fuel:<id>`) for two-way sync with the timeline. */
  selectedStopId?: string | null;
  /** Tracks whether selection originated from the map or the timeline so timeline clicks pan the map smoothly. */
  selectionOrigin?: 'map' | 'timeline' | null;
  onSelectStop?: (stopId: string | null) => void;
  onLegInfoChange?: (legsByStopId: Map<string, IncomingLegInfo>) => void;
}

type BasemapMode = 'map' | 'topo';

interface MapPinItem {
  id: string;
  kind: 'waypoint' | 'fuel';
  label: string;
  date?: string;
  time?: string;
  odometer?: number;
  litres?: number;
  totalCost?: number;
  currency?: CurrencyCode;
  notes?: string;
  lat: number;
  lng: number;
  orderIndex?: number;
  sourceOrder: number;
}

interface CachedRoadRouteEntry {
  route: RoadRouteResult;
  cachedAt: number;
}

export const TILE_SIZE = 256;
export const MIN_ZOOM = 2;
const INLINE_VIEW_W = 720;
const INLINE_VIEW_H = 360;
const MODAL_VIEW_W = 1040;
const MODAL_VIEW_H = 580;
const MAX_OSRM_COORDS = 60;
const ROAD_ROUTE_CACHE_KEY = 'rigstats_trip_road_route_cache_v1';
const MAX_CACHED_ROUTES = 20;
const TILE_OVERSCAN = 1;

export interface GestureTransform {
  tx: number;
  ty: number;
  scale: number;
}

const IDENTITY_TRANSFORM: GestureTransform = { tx: 0, ty: 0, scale: 1 };

export function latLngToWorldPixel(lat: number, lng: number, zoom: number): { x: number; y: number } {
  const clampedLat = Math.max(-85.0511, Math.min(85.0511, lat));
  const sinLat = Math.sin((clampedLat * Math.PI) / 180);
  const scale = TILE_SIZE * Math.pow(2, zoom);
  const x = ((lng + 180) / 360) * scale;
  const y = (0.5 - Math.log((1 + sinLat) / (1 - sinLat)) / (4 * Math.PI)) * scale;
  return { x, y };
}

export function worldPixelToLatLng(x: number, y: number, zoom: number): { lat: number; lng: number } {
  const scale = TILE_SIZE * Math.pow(2, zoom);
  const lng = (x / scale) * 360 - 180;
  const n = Math.PI - (2 * Math.PI * y) / scale;
  const lat = (180 / Math.PI) * Math.atan(0.5 * (Math.exp(n) - Math.exp(-n)));
  return {
    lat: Math.max(-85.0511, Math.min(85.0511, lat)),
    lng: Math.max(-180, Math.min(180, lng)),
  };
}

export function chooseFitZoom(
  minLat: number,
  maxLat: number,
  minLng: number,
  maxLng: number,
  viewW: number,
  viewH: number
): number {
  for (let z = 14; z >= MIN_ZOOM; z -= 1) {
    const nw = latLngToWorldPixel(maxLat, minLng, z);
    const se = latLngToWorldPixel(minLat, maxLng, z);
    const dx = Math.abs(se.x - nw.x);
    const dy = Math.abs(se.y - nw.y);
    if (dx <= viewW * 0.76 && dy <= viewH * 0.72) {
      return z;
    }
  }
  return MIN_ZOOM;
}

export interface SynchronizedTileItem {
  key: string;
  url: string;
  left: number;
  top: number;
  drawSize: number;
}

export interface ProjectedMapPin extends MapPinItem {
  x: number;
  y: number;
}

export interface SynchronizedMapGeometry {
  viewW: number;
  viewH: number;
  baseZoom: number;
  zoom: number;
  tileZoom: number;
  maxZoom: number;
  centerPx: { x: number; y: number };
  topLeftX: number;
  topLeftY: number;
  tiles: SynchronizedTileItem[];
  projectedPins: ProjectedMapPin[];
  straightLinePoints: string;
  roadLinePoints: string;
  boundsLabel: string;
}

export function computePinchTransform(params: {
  anchorStagePoint: { x: number; y: number };
  currentMidpoint: { x: number; y: number };
  baseScale: number;
  distanceRatio: number;
  startZoom: number;
  minZoom: number;
  maxZoom: number;
}): GestureTransform {
  const minScale = Math.pow(2, params.minZoom - params.startZoom);
  const maxScale = Math.pow(2, params.maxZoom - params.startZoom);
  const rawScale = params.baseScale * params.distanceRatio;
  const scale = Math.max(minScale, Math.min(maxScale, rawScale));
  const tx = params.currentMidpoint.x - params.anchorStagePoint.x * scale;
  const ty = params.currentMidpoint.y - params.anchorStagePoint.y * scale;
  return { tx, ty, scale };
}

export function applyTransformToViewportCamera(params: {
  startCenterPx: { x: number; y: number };
  startZoom: number;
  viewW: number;
  viewH: number;
  tx: number;
  ty: number;
  scale: number;
  minZoom: number;
  maxZoom: number;
}): { center: { lat: number; lng: number }; zoom: number } {
  const safeScale = params.scale > 0 && Number.isFinite(params.scale) ? params.scale : 1;
  const nextZoom = Math.max(
    params.minZoom,
    Math.min(params.maxZoom, params.startZoom + Math.log2(safeScale))
  );
  const effectiveScale = Math.pow(2, nextZoom - params.startZoom);
  const topLeftX = params.startCenterPx.x - params.viewW / 2;
  const topLeftY = params.startCenterPx.y - params.viewH / 2;
  const nextCenterXAtStartZoom = topLeftX + (params.viewW / 2 - params.tx) / effectiveScale;
  const nextCenterYAtStartZoom = topLeftY + (params.viewH / 2 - params.ty) / effectiveScale;
  const worldSizeAtStartZoom = TILE_SIZE * Math.pow(2, params.startZoom);
  const clampedY = Math.max(0, Math.min(worldSizeAtStartZoom, nextCenterYAtStartZoom));
  const center = worldPixelToLatLng(nextCenterXAtStartZoom, clampedY, params.startZoom);
  return { center, zoom: nextZoom };
}

export function computeSynchronizedMapGeometry(params: {
  bounds: {
    minLat: number;
    maxLat: number;
    minLng: number;
    maxLng: number;
    centerLat: number;
    centerLng: number;
    singlePoint: boolean;
    boundsLabel: string;
  };
  viewW: number;
  viewH: number;
  basemap: BasemapMode;
  zoomOffset: number;
  panCenter: { lat: number; lng: number } | null;
  visiblePins: MapPinItem[];
  routeStops: MapPinItem[];
  activeRoadRoute: RoadRouteResult | null;
  overscanTiles?: number;
}): SynchronizedMapGeometry {
  const {
    bounds,
    viewW,
    viewH,
    basemap,
    zoomOffset,
    panCenter,
    visiblePins,
    routeStops,
    activeRoadRoute,
    overscanTiles = TILE_OVERSCAN,
  } = params;

  const baseZoom = bounds.singlePoint
    ? 10
    : chooseFitZoom(bounds.minLat, bounds.maxLat, bounds.minLng, bounds.maxLng, viewW, viewH);
  const maxZoom = basemap === 'topo' ? 15 : 16;
  const zoom = Math.max(MIN_ZOOM, Math.min(maxZoom, baseZoom + zoomOffset));
  const tileZoom = Math.max(MIN_ZOOM, Math.min(maxZoom, Math.round(zoom)));
  const tileScale = Math.pow(2, zoom - tileZoom);
  const tileDrawSize = TILE_SIZE * tileScale;
  // Add a 0.5px bleed only during fractional zoom to eliminate subpixel seams between adjacent tiles
  const renderedTileSize = Math.abs(tileScale - 1) > 1e-4 ? tileDrawSize + 0.5 : tileDrawSize;

  const centerLat = panCenter ? panCenter.lat : bounds.centerLat;
  const centerLng = panCenter ? panCenter.lng : bounds.centerLng;
  const centerPx = latLngToWorldPixel(centerLat, centerLng, zoom);
  const topLeftX = centerPx.x - viewW / 2;
  const topLeftY = centerPx.y - viewH / 2;

  const tileCount = Math.pow(2, tileZoom);
  const startTileX = Math.floor(topLeftX / tileDrawSize) - overscanTiles;
  const endTileX = Math.floor((topLeftX + viewW) / tileDrawSize) + overscanTiles;
  const startTileY = Math.max(0, Math.floor(topLeftY / tileDrawSize) - overscanTiles);
  const endTileY = Math.min(tileCount - 1, Math.floor((topLeftY + viewH) / tileDrawSize) + overscanTiles);

  const tiles: SynchronizedTileItem[] = [];
  for (let tx = startTileX; tx <= endTileX; tx += 1) {
    const wrappedX = ((tx % tileCount) + tileCount) % tileCount;
    for (let ty = startTileY; ty <= endTileY; ty += 1) {
      tiles.push({
        key: `${basemap}-${tileZoom}-${tx}-${ty}`,
        url: buildTileUrl(basemap, tileZoom, wrappedX, ty),
        left: tx * tileDrawSize - topLeftX,
        top: ty * tileDrawSize - topLeftY,
        drawSize: renderedTileSize,
      });
    }
  }

  const projectPoint = (lat: number, lng: number) => {
    const px = latLngToWorldPixel(lat, lng, zoom);
    return { x: px.x - topLeftX, y: px.y - topLeftY };
  };

  const projectedPins: ProjectedMapPin[] = visiblePins.map((p) => {
    const pt = projectPoint(p.lat, p.lng);
    return { ...p, x: pt.x, y: pt.y };
  });

  const straightLinePoints =
    routeStops.length >= 2
      ? routeStops
          .map((p) => {
            const pt = projectPoint(p.lat, p.lng);
            return `${pt.x.toFixed(2)},${pt.y.toFixed(2)}`;
          })
          .join(' ')
      : '';

  const roadLinePoints = activeRoadRoute
    ? activeRoadRoute.geometry
        .map(([lat, lng]) => {
          const pt = projectPoint(lat, lng);
          return `${pt.x.toFixed(2)},${pt.y.toFixed(2)}`;
        })
        .join(' ')
    : '';

  return {
    viewW,
    viewH,
    baseZoom,
    zoom,
    tileZoom,
    maxZoom,
    centerPx,
    topLeftX,
    topLeftY,
    tiles,
    projectedPins,
    straightLinePoints,
    roadLinePoints,
    boundsLabel: bounds.boundsLabel,
  };
}

function loadCachedRoadRoute(cacheKey: string): RoadRouteResult | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(ROAD_ROUTE_CACHE_KEY);
    if (!raw) return null;
    const store = JSON.parse(raw) as Record<string, CachedRoadRouteEntry>;
    const entry = store?.[cacheKey];
    if (
      entry &&
      entry.route &&
      typeof entry.route.totalDistanceKm === 'number' &&
      Array.isArray(entry.route.geometry) &&
      entry.route.geometry.length >= 2
    ) {
      return entry.route;
    }
    return null;
  } catch {
    return null;
  }
}

function saveCachedRoadRoute(cacheKey: string, route: RoadRouteResult): void {
  if (typeof window === 'undefined') return;
  try {
    const raw = window.localStorage.getItem(ROAD_ROUTE_CACHE_KEY);
    const store: Record<string, CachedRoadRouteEntry> = raw ? JSON.parse(raw) : {};
    store[cacheKey] = { route, cachedAt: Date.now() };

    const entries = Object.entries(store);
    if (entries.length > MAX_CACHED_ROUTES) {
      entries.sort((a, b) => (b[1]?.cachedAt || 0) - (a[1]?.cachedAt || 0));
      const trimmed = Object.fromEntries(entries.slice(0, MAX_CACHED_ROUTES));
      window.localStorage.setItem(ROAD_ROUTE_CACHE_KEY, JSON.stringify(trimmed));
    } else {
      window.localStorage.setItem(ROAD_ROUTE_CACHE_KEY, JSON.stringify(store));
    }
  } catch {
    // Ignore quota or storage unavailability
  }
}

function sampleCoordinatesToLimit<T>(items: T[], maxCount: number): T[] {
  if (items.length <= maxCount) return items;
  const sampled: T[] = [items[0]];
  const interiorSlots = maxCount - 2;
  const step = (items.length - 2) / interiorSlots;
  for (let i = 0; i < interiorSlots; i += 1) {
    const idx = Math.min(items.length - 2, Math.max(1, Math.round(1 + i * step)));
    sampled.push(items[idx]);
  }
  sampled.push(items[items.length - 1]);
  return sampled;
}

function buildTileUrl(basemap: BasemapMode, zoom: number, x: number, y: number): string {
  if (basemap === 'topo') {
    const sub = ['a', 'b', 'c'][(x + y) % 3];
    return `https://${sub}.tile.opentopomap.org/${zoom}/${x}/${y}.png`;
  }
  return `https://tile.openstreetmap.org/${zoom}/${x}/${y}.png`;
}

function slugifyFileName(name: string): string {
  return (
    name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 48) || 'trip-route'
  );
}

function truncateLabel(text: string, maxLen = 18): string {
  if (text.length <= maxLen) return text;
  return `${text.slice(0, maxLen - 1)}…`;
}

export const TripRouteMaplet: React.FC<TripRouteMapletProps> = ({
  tripId,
  tripName = 'RigStats Trip',
  tripDescription,
  waypoints,
  fuelStops,
  timeline,
  selectedStopId,
  selectionOrigin = null,
  onSelectStop,
  onLegInfoChange,
}) => {
  const { isOnline, mode, profile } = useSync();

  // Viewport & interaction state (shared between inline card and expanded modal)
  const [zoomOffset, setZoomOffset] = useState(0);
  const [panCenter, setPanCenter] = useState<{ lat: number; lng: number } | null>(null);
  const panAnimFrameRef = useRef<number | null>(null);
  const panCenterRef = useRef<{ lat: number; lng: number } | null>(null);
  const [isExpanded, setIsExpanded] = useState(false);

  // Layer & basemap toggles
  const [showWaypoints, setShowWaypoints] = useState(true);
  const [showFuelStops, setShowFuelStops] = useState(true);
  const [showLabels, setShowLabels] = useState(false);
  const [basemap, setBasemap] = useState<BasemapMode>('map');
  const [failedBasemaps, setFailedBasemaps] = useState<Record<BasemapMode, boolean>>({
    map: false,
    topo: false,
  });

  // Selection state (supports both controlled two-way sync and standalone usage)
  const [internalSelectedPinId, setInternalSelectedPinId] = useState<string | null>(null);
  const effectiveSelectedPinId =
    selectedStopId !== undefined ? selectedStopId : internalSelectedPinId;

  const selectPinFromMap = useCallback(
    (pinId: string | null) => {
      if (onSelectStop) {
        onSelectStop(pinId);
      } else {
        setInternalSelectedPinId(pinId);
      }
    },
    [onSelectStop]
  );

  // Keep panCenterRef synced for smooth pan interpolation
  useEffect(() => {
    panCenterRef.current = panCenter;
  }, [panCenter]);

  const cancelPanAnimation = useCallback(() => {
    if (panAnimFrameRef.current !== null && typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(panAnimFrameRef.current);
      panAnimFrameRef.current = null;
    }
  }, []);

  useEffect(() => cancelPanAnimation, [cancelPanAnimation]);

  // On-demand OSRM Road Route state (OFF by default for instant offline loads)
  const [roadRouteEnabled, setRoadRouteEnabled] = useState(false);
  const [roadRouteLoading, setRoadRouteLoading] = useState(false);
  const [roadRouteData, setRoadRouteData] = useState<RoadRouteResult | null>(null);
  const [roadRouteNotice, setRoadRouteNotice] = useState<string | null>(null);

  // Reset tile failure flags when coming back online
  useEffect(() => {
    if (isOnline) {
      setFailedBasemaps({ map: false, topo: false });
    }
  }, [isOnline]);

  // Build geocoded waypoint and fuel pins (respecting Unified Trip Timeline order when provided)
  const { waypointPins, fuelPins, allPins, unifiedPins } = useMemo(() => {
    if (timeline && timeline.length > 0) {
      const wpItems: MapPinItem[] = [];
      const fuelItems: MapPinItem[] = [];
      const orderedItems: MapPinItem[] = [];
      let wpSeq = 0;

      timeline.forEach((entry, idx) => {
        if (entry.kind === 'waypoint') {
          wpSeq += 1;
          if (
            typeof entry.lat === 'number' &&
            typeof entry.lng === 'number' &&
            Number.isFinite(entry.lat) &&
            Number.isFinite(entry.lng)
          ) {
            const resolvedWp = resolveCoordinatesOffline(entry.lat, entry.lng);
            const wpLabel =
              entry.name && !isRawCoordinateLabel(entry.name)
                ? entry.name
                : resolvedWp?.label || entry.name || `Waypoint ${wpSeq}`;
            const pin: MapPinItem = {
              id: entry.id,
              kind: 'waypoint',
              label: wpLabel,
              date: entry.date,
              time: entry.time,
              odometer: entry.odometer,
              notes: entry.notes,
              lat: entry.lat,
              lng: entry.lng,
              orderIndex: wpSeq,
              sourceOrder: idx,
            };
            wpItems.push(pin);
            orderedItems.push(pin);
          }
          return;
        }

        if (
          entry.kind === 'fuel' &&
          typeof entry.lat === 'number' &&
          typeof entry.lng === 'number' &&
          Number.isFinite(entry.lat) &&
          Number.isFinite(entry.lng)
        ) {
          const exp = entry.expense;
          const resolved = resolveCoordinatesOffline(entry.lat, entry.lng);
          const rawVendor = exp?.vendor?.trim() || '';
          const usableVendor = rawVendor && !isRawCoordinateLabel(rawVendor) ? rawVendor : '';
          const baseLabel = usableVendor || resolved?.label || exp?.brand || entry.name || 'Fuel Stop';
          const showResolvedPlace =
            Boolean(resolved?.label) &&
            !baseLabel.toLowerCase().includes(resolved!.city.toLowerCase());
          const pin: MapPinItem = {
            id: entry.id,
            kind: 'fuel',
            label: showResolvedPlace ? `${baseLabel} · ${resolved!.label}` : baseLabel,
            date: entry.date,
            time: entry.time,
            odometer: entry.odometer,
            litres: entry.litres,
            totalCost: entry.totalCost,
            currency: entry.currency || 'CAD',
            notes: entry.notes,
            lat: entry.lat,
            lng: entry.lng,
            sourceOrder: idx,
          };
          fuelItems.push(pin);
          orderedItems.push(pin);
        }
      });

      return {
        waypointPins: wpItems,
        fuelPins: fuelItems,
        allPins: orderedItems,
        unifiedPins: orderedItems,
      };
    }

    const wpItems: MapPinItem[] = [];
    waypoints.forEach((wp, idx) => {
      if (
        typeof wp.lat === 'number' &&
        typeof wp.lng === 'number' &&
        Number.isFinite(wp.lat) &&
        Number.isFinite(wp.lng)
      ) {
        const resolvedWp = resolveCoordinatesOffline(wp.lat, wp.lng);
        const wpLabel =
          wp.name && !isRawCoordinateLabel(wp.name)
            ? wp.name
            : resolvedWp?.label || wp.name || `Waypoint ${idx + 1}`;
        wpItems.push({
          id: `wp:${wp.id}`,
          kind: 'waypoint',
          label: wpLabel,
          date: wp.date,
          time: wp.time,
          odometer: wp.odometer,
          lat: wp.lat,
          lng: wp.lng,
          orderIndex: idx + 1,
          sourceOrder: idx,
        });
      }
    });

    const sortedFuel = [...fuelStops].sort((a, b) => {
      const dateCmp = a.date.localeCompare(b.date);
      if (dateCmp !== 0) return dateCmp;
      const timeCmp = (a.time || '').localeCompare(b.time || '');
      if (timeCmp !== 0) return timeCmp;
      return (a.odometer || 0) - (b.odometer || 0);
    });

    const fuelItems: MapPinItem[] = [];
    sortedFuel.forEach((exp, idx) => {
      if (
        typeof exp.latitude === 'number' &&
        typeof exp.longitude === 'number' &&
        Number.isFinite(exp.latitude) &&
        Number.isFinite(exp.longitude)
      ) {
        const resolved = resolveCoordinatesOffline(exp.latitude, exp.longitude);
        const rawVendor = exp.vendor?.trim() || '';
        const usableVendor = rawVendor && !isRawCoordinateLabel(rawVendor) ? rawVendor : '';
        const baseLabel = usableVendor || resolved?.label || exp.brand || 'Fuel Stop';
        const showResolvedPlace =
          Boolean(resolved?.label) &&
          !baseLabel.toLowerCase().includes(resolved!.city.toLowerCase());
        fuelItems.push({
          id: `fuel:${exp.id}`,
          kind: 'fuel',
          label: showResolvedPlace ? `${baseLabel} · ${resolved!.label}` : baseLabel,
          date: exp.date,
          time: exp.time,
          odometer: exp.odometer > 0 ? exp.odometer : undefined,
          litres: exp.litres,
          totalCost: exp.totalCost,
          currency: exp.currency || 'CAD',
          notes: exp.notes,
          lat: exp.latitude,
          lng: exp.longitude,
          sourceOrder: idx,
        });
      }
    });

    return {
      waypointPins: wpItems,
      fuelPins: fuelItems,
      allPins: [...wpItems, ...fuelItems],
      unifiedPins: null as MapPinItem[] | null,
    };
  }, [timeline, waypoints, fuelStops]);

  // Visible pins according to layer toggles
  const visiblePins = useMemo(() => {
    return allPins.filter((pin) =>
      pin.kind === 'waypoint' ? showWaypoints : showFuelStops
    );
  }, [allPins, showWaypoints, showFuelStops]);

  // Ordered sequence of stops used for polyline, Haversine legs, OSRM routing, and GPX track
  const routeStops = useMemo<MapPinItem[]>(() => {
    if (unifiedPins) {
      return unifiedPins.filter((pin) =>
        pin.kind === 'waypoint' ? showWaypoints : showFuelStops
      );
    }

    const activeWps = showWaypoints ? waypointPins : [];
    const activeFuel = showFuelStops ? fuelPins : [];

    if (activeWps.length === 0 && activeFuel.length === 0) return [];
    if (activeWps.length === 0) return activeFuel;
    if (activeFuel.length === 0) return activeWps;

    const allWaypointsDated = activeWps.every((w) => Boolean(w.date));
    if (allWaypointsDated) {
      const combined = [...activeWps, ...activeFuel];
      return combined.sort((a, b) => {
        const dCmp = (a.date || '').localeCompare(b.date || '');
        if (dCmp !== 0) return dCmp;
        const tA =
          a.kind === 'fuel'
            ? a.time || '12:00'
            : a.time || (a.sourceOrder === 0 ? '00:00' : '23:59');
        const tB =
          b.kind === 'fuel'
            ? b.time || '12:00'
            : b.time || (b.sourceOrder === 0 ? '00:00' : '23:59');
        const tCmp = tA.localeCompare(tB);
        if (tCmp !== 0) return tCmp;
        return a.sourceOrder - b.sourceOrder;
      });
    }

    return activeWps.length >= 2 ? activeWps : activeFuel;
  }, [unifiedPins, showWaypoints, showFuelStops, waypointPins, fuelPins]);

  // Offline Haversine leg & total distances (always available instantly)
  const haversineSummary = useMemo(
    () =>
      calculateConsecutiveHaversineDistances(
        routeStops.map((s) => ({ lat: s.lat, lng: s.lng }))
      ),
    [routeStops]
  );

  const routeCoordinates = useMemo(
    () => routeStops.map((s) => ({ lat: s.lat, lng: s.lng })),
    [routeStops]
  );

  const routeHash = useMemo(
    () => (routeCoordinates.length >= 2 ? hashRouteCoordinates(routeCoordinates) : ''),
    [routeCoordinates]
  );

  // Reset pan/zoom only when switching trips (or when standalone pins change without tripId)
  const viewportResetKey = useMemo(() => {
    if (tripId) return tripId;
    return hashRouteCoordinates(allPins.map((p) => ({ lat: p.lat, lng: p.lng })));
  }, [tripId, allPins]);

  useEffect(() => {
    cancelPanAnimation();
    setZoomOffset(0);
    setPanCenter(null);
    setRoadRouteNotice(null);
  }, [viewportResetKey, cancelPanAnimation]);

  // Fetch or load cached on-demand road route when toggled ON
  useEffect(() => {
    if (!roadRouteEnabled) {
      setRoadRouteLoading(false);
      setRoadRouteNotice(null);
      return;
    }

    if (routeCoordinates.length < 2 || !routeHash) {
      setRoadRouteData(null);
      setRoadRouteLoading(false);
      setRoadRouteNotice('Add at least 2 geocoded stops to compute a road route.');
      return;
    }

    const cached = loadCachedRoadRoute(routeHash);
    if (cached) {
      setRoadRouteData(cached);
      setRoadRouteLoading(false);
      setRoadRouteNotice(null);
      return;
    }

    if (!isOnline) {
      setRoadRouteData(null);
      setRoadRouteLoading(false);
      setRoadRouteNotice('Offline — showing straight-line Haversine distances until back online.');
      return;
    }

    if (mode !== 'synced') {
      setRoadRouteData(null);
      setRoadRouteLoading(false);
      setRoadRouteNotice(
        'Road routing requires a signed-in household session — showing straight-line Haversine route.'
      );
      return;
    }

    const controller = new AbortController();
    const requestCoords = sampleCoordinatesToLimit(routeCoordinates, MAX_OSRM_COORDS);
    const wasCapped = routeCoordinates.length > MAX_OSRM_COORDS;

    setRoadRouteLoading(true);
    setRoadRouteNotice(null);

    fetchRoadRouteRemote(profile.householdPin || '', requestCoords, controller.signal)
      .then((res) => {
        if (controller.signal.aborted) return;
        saveCachedRoadRoute(routeHash, res);
        setRoadRouteData(res);
        setRoadRouteNotice(
          wasCapped
            ? `Showing road route sampled across ${MAX_OSRM_COORDS} stops (of ${routeCoordinates.length}).`
            : null
        );
      })
      .catch((err) => {
        if (controller.signal.aborted) return;
        setRoadRouteData(null);
        setRoadRouteNotice(
          `${formatApiErrorMessage(err, 'Road routing temporarily unavailable.')} Showing straight-line Haversine route.`
        );
      })
      .finally(() => {
        if (!controller.signal.aborted) {
          setRoadRouteLoading(false);
        }
      });

    return () => {
      controller.abort();
    };
  }, [roadRouteEnabled, routeCoordinates, routeHash, isOnline, mode, profile.householdPin]);

  const activeRoadRoute =
    roadRouteEnabled && roadRouteData && roadRouteData.geometry.length >= 2
      ? roadRouteData
      : null;

  // Map incoming leg stats (Haversine + optional Road Route leg) onto each stop ID
  const incomingLegByPinId = useMemo(() => {
    const map = new Map<string, IncomingLegInfo>();
    const hasMatchingRoadLegs =
      Boolean(activeRoadRoute) && activeRoadRoute!.legs.length === routeStops.length - 1;

    for (let i = 1; i < routeStops.length; i += 1) {
      const curr = routeStops[i];
      const prev = routeStops[i - 1];
      const hLeg = haversineSummary.legs[i - 1];
      const rLeg = hasMatchingRoadLegs ? activeRoadRoute!.legs[i - 1] : undefined;
      if (hLeg) {
        map.set(curr.id, {
          fromLabel: prev.label,
          straightKm: hLeg.distanceKm,
          ...(rLeg
            ? { roadKm: rLeg.distanceKm, roadMinutes: rLeg.durationMinutes }
            : {}),
        });
      }
    }
    return map;
  }, [routeStops, haversineSummary.legs, activeRoadRoute]);

  // Emit per-leg distance/duration stats back to Unified Trip Timeline
  useEffect(() => {
    onLegInfoChange?.(incomingLegByPinId);
  }, [incomingLegByPinId, onLegInfoChange]);

  // Compute map bounds from visible pins (falling back to all pins if all layers toggled off)
  const bounds = useMemo(() => {
    const source = visiblePins.length > 0 ? visiblePins : allPins;
    if (source.length === 0) return null;
    let minLat = Infinity;
    let maxLat = -Infinity;
    let minLng = Infinity;
    let maxLng = -Infinity;

    for (const p of source) {
      if (p.lat < minLat) minLat = p.lat;
      if (p.lat > maxLat) maxLat = p.lat;
      if (p.lng < minLng) minLng = p.lng;
      if (p.lng > maxLng) maxLng = p.lng;
    }

    if (activeRoadRoute) {
      for (const [lat, lng] of activeRoadRoute.geometry) {
        if (lat < minLat) minLat = lat;
        if (lat > maxLat) maxLat = lat;
        if (lng < minLng) minLng = lng;
        if (lng > maxLng) maxLng = lng;
      }
    }

    return {
      minLat,
      maxLat,
      minLng,
      maxLng,
      centerLat: (minLat + maxLat) / 2,
      centerLng: (minLng + maxLng) / 2,
      singlePoint: source.length === 1 && !activeRoadRoute,
      boundsLabel: `${minLat.toFixed(2)}°N to ${maxLat.toFixed(2)}°N`,
    };
  }, [visiblePins, allPins, activeRoadRoute]);

  // Smoothly pan/center map when a stop is selected from the Unified Trip Timeline
  useEffect(() => {
    if (!effectiveSelectedPinId || selectionOrigin !== 'timeline' || !bounds) return;
    const targetPin = allPins.find((p) => p.id === effectiveSelectedPinId);
    if (!targetPin) return;

    if (targetPin.kind === 'waypoint' && !showWaypoints) {
      setShowWaypoints(true);
    } else if (targetPin.kind === 'fuel' && !showFuelStops) {
      setShowFuelStops(true);
    }

    const startLat = panCenterRef.current ? panCenterRef.current.lat : bounds.centerLat;
    const startLng = panCenterRef.current ? panCenterRef.current.lng : bounds.centerLng;
    const targetLat = targetPin.lat;
    const targetLng = targetPin.lng;

    cancelPanAnimation();

    if (
      typeof requestAnimationFrame !== 'function' ||
      (Math.abs(targetLat - startLat) < 0.0001 && Math.abs(targetLng - startLng) < 0.0001)
    ) {
      setPanCenter({ lat: targetLat, lng: targetLng });
      return;
    }

    const durationMs = 280;
    const startedAt = performance.now();

    const step = (now: number) => {
      const elapsed = now - startedAt;
      const t = Math.min(1, elapsed / durationMs);
      // Cubic ease-out
      const eased = 1 - Math.pow(1 - t, 3);
      setPanCenter({
        lat: startLat + (targetLat - startLat) * eased,
        lng: startLng + (targetLng - startLng) * eased,
      });
      if (t < 1) {
        panAnimFrameRef.current = requestAnimationFrame(step);
      } else {
        panAnimFrameRef.current = null;
      }
    };

    panAnimFrameRef.current = requestAnimationFrame(step);
  }, [
    effectiveSelectedPinId,
    selectionOrigin,
    allPins,
    bounds,
    showWaypoints,
    showFuelStops,
    cancelPanAnimation,
  ]);

  const computeGeometry = useCallback(
    (viewW: number, viewH: number): SynchronizedMapGeometry | null => {
      if (!bounds) return null;
      return computeSynchronizedMapGeometry({
        bounds,
        viewW,
        viewH,
        basemap,
        zoomOffset,
        panCenter,
        visiblePins,
        routeStops,
        activeRoadRoute,
      });
    },
    [bounds, basemap, zoomOffset, panCenter, visiblePins, routeStops, activeRoadRoute]
  );

  const handleFitRoute = useCallback(() => {
    cancelPanAnimation();
    setZoomOffset(0);
    setPanCenter(null);
  }, [cancelPanAnimation]);

  const handleZoomStep = useCallback(
    (delta: number, currentBaseZoom: number, currentMaxZoom: number) => {
      cancelPanAnimation();
      setZoomOffset((prev) => {
        const nextZoom = Math.max(
          MIN_ZOOM,
          Math.min(currentMaxZoom, currentBaseZoom + prev + delta)
        );
        return nextZoom - currentBaseZoom;
      });
    },
    [cancelPanAnimation]
  );

  const handleCommitCamera = useCallback(
    (nextCenter: { lat: number; lng: number }, nextZoomOffset: number) => {
      setPanCenter(nextCenter);
      setZoomOffset(nextZoomOffset);
    },
    []
  );

  const handleTileError = useCallback(() => {
    setFailedBasemaps((prev) => (prev[basemap] ? prev : { ...prev, [basemap]: true }));
  }, [basemap]);

  const handleExportGpx = useCallback(() => {
    if (allPins.length === 0) return;
    const gpxStops: GpxWaypointInput[] = (routeStops.length > 0 ? routeStops : allPins).map(
      (pin) => {
        const descParts: string[] = [];
        if (pin.odometer) descParts.push(`${formatNumber(pin.odometer)} km`);
        if (pin.kind === 'fuel' && typeof pin.litres === 'number') {
          descParts.push(`${pin.litres.toFixed(1)} L`);
        }
        if (pin.kind === 'fuel' && typeof pin.totalCost === 'number') {
          descParts.push(formatCurrency(pin.totalCost, pin.currency || 'CAD'));
        }
        if (pin.notes?.trim()) descParts.push(pin.notes.trim());

        const isoDateTime =
          pin.date && pin.time ? `${pin.date}T${pin.time}` : pin.date || undefined;

        return {
          name: pin.label,
          lat: pin.lat,
          lng: pin.lng,
          time: isoDateTime,
          desc: descParts.join(' · ') || undefined,
          type: pin.kind,
        };
      }
    );

    const xml = buildTripGpxXml({
      tripName,
      tripDescription,
      waypoints: gpxStops,
      trackPoints: activeRoadRoute ? activeRoadRoute.geometry : undefined,
    });

    triggerFileDownload(
      xml,
      `rigstats-${slugifyFileName(tripName)}.gpx`,
      'application/gpx+xml;charset=utf-8'
    );
  }, [allPins, routeStops, tripName, tripDescription, activeRoadRoute]);

  if (!bounds) {
    return (
      <div className="rounded-lg border border-dashed border-[#D4CEC2] dark:border-[#343A35] bg-[#EBE7DF]/40 dark:bg-[#181A18]/40 px-4 py-6 text-center">
        <MapPin className="w-5 h-5 text-[#87968D] mx-auto mb-1.5" />
        <p className="text-xs font-medium text-[#1A1D1A] dark:text-[#F2EFE9]">
          No route coordinates yet
        </p>
        <p className="text-[11px] text-[#555B55] dark:text-[#9FA6A0] mt-0.5">
          Add waypoints with a city/location or link GPS-tagged fuel stops to plot your trip route.
        </p>
      </div>
    );
  }

  const useOnlineTiles = isOnline && !failedBasemaps[basemap];
  const selectedPin =
    visiblePins.find((p) => p.id === effectiveSelectedPinId) || visiblePins[0] || null;
  const selectedLeg = selectedPin ? incomingLegByPinId.get(selectedPin.id) || null : null;
  const isPannedOrZoomed = zoomOffset !== 0 || panCenter !== null;

  const renderHeaderAndToggles = (expanded: boolean) => (
    <div className="px-3.5 py-2.5 border-b border-[#D4CEC2] dark:border-[#343A35] space-y-2">
      {/* Top Row: Title + Distance Summary + Road Route + Export GPX */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2 min-w-0">
          <Compass className="w-4 h-4 text-[#C96F43] shrink-0" />
          <span className="text-xs sm:text-sm font-semibold text-[#1A1D1A] dark:text-[#F2EFE9] truncate">
            {expanded ? `${tripName} — Route Map` : 'Route Map'}
          </span>

          {activeRoadRoute ? (
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[#C96F43]/15 text-[#C96F43] font-mono text-[11px] font-semibold tabular-nums">
              <Route className="w-3 h-3" />
              {formatNumber(activeRoadRoute.totalDistanceKm, 0)} km · ~
              {formatDriveDuration(activeRoadRoute.totalDurationMinutes)}
            </span>
          ) : haversineSummary.totalDistanceKm > 0 ? (
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[#EBE7DF] dark:bg-[#1E211F] text-[#555B55] dark:text-[#9FA6A0] font-mono text-[11px] tabular-nums">
              ~{formatNumber(haversineSummary.totalDistanceKm, 0)} km straight-line
            </span>
          ) : null}

          {!useOnlineTiles && (
            <span className="inline-flex items-center gap-1 text-[10px] font-medium text-[#555B55] dark:text-[#9FA6A0]">
              <WifiOff className="w-3 h-3 text-[#C96F43]" />
              Offline SVG
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            disabled={routeCoordinates.length < 2}
            onClick={() => setRoadRouteEnabled((prev) => !prev)}
            aria-pressed={roadRouteEnabled}
            title={
              routeCoordinates.length < 2
                ? 'Need at least 2 geocoded stops for road routing'
                : roadRouteEnabled
                ? 'Disable road route (switch to straight-line)'
                : 'Calculate driving highway route via OSRM'
            }
            className={`min-h-[32px] px-2.5 rounded-md border text-[11px] font-semibold inline-flex items-center gap-1.5 transition-colors disabled:opacity-45 ${
              roadRouteEnabled
                ? 'border-[#C96F43] bg-[#C96F43] text-white'
                : 'border-[#D4CEC2] dark:border-[#343A35] bg-[#FFFFFF] dark:bg-[#1E211F] text-[#1A1D1A] dark:text-[#F2EFE9] hover:border-[#C96F43]'
            }`}
          >
            {roadRouteLoading ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Route className="w-3.5 h-3.5" />
            )}
            <span>Road Route</span>
          </button>

          <button
            type="button"
            onClick={handleExportGpx}
            title="Download trip route & stops as a GPX 1.1 file"
            className="min-h-[32px] px-2.5 rounded-md border border-[#D4CEC2] dark:border-[#343A35] bg-[#FFFFFF] dark:bg-[#1E211F] hover:border-[#87968D] text-[#1A1D1A] dark:text-[#F2EFE9] text-[11px] font-semibold inline-flex items-center gap-1.5 transition-colors"
          >
            <Download className="w-3.5 h-3.5 text-[#87968D]" />
            <span>Export GPX</span>
          </button>

          {expanded && (
            <button
              type="button"
              onClick={() => setIsExpanded(false)}
              aria-label="Close expanded map"
              className="min-h-[32px] min-w-[32px] flex items-center justify-center rounded-md border border-[#D4CEC2] dark:border-[#343A35] bg-[#FFFFFF] dark:bg-[#1E211F] text-[#555B55] dark:text-[#9FA6A0] hover:text-[#1A1D1A] dark:hover:text-[#F2EFE9]"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>

      {/* Second Row: Compact Layer Pills & Map / Topo Switch */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => setShowWaypoints((v) => !v)}
            aria-pressed={showWaypoints}
            className={`min-h-[28px] px-2.5 rounded-full border text-[11px] font-medium inline-flex items-center gap-1.5 transition-colors ${
              showWaypoints
                ? 'border-[#C96F43]/60 bg-[#C96F43]/15 text-[#C96F43]'
                : 'border-[#D4CEC2] dark:border-[#343A35] bg-transparent text-[#555B55] dark:text-[#9FA6A0] opacity-70 hover:opacity-100'
            }`}
          >
            <MapPin className="w-3 h-3" />
            <span>Waypoints</span>
            <span className="font-mono text-[10px] font-bold tabular-nums">
              ({waypointPins.length})
            </span>
          </button>

          <button
            type="button"
            onClick={() => setShowFuelStops((v) => !v)}
            aria-pressed={showFuelStops}
            className={`min-h-[28px] px-2.5 rounded-full border text-[11px] font-medium inline-flex items-center gap-1.5 transition-colors ${
              showFuelStops
                ? 'border-[#87968D]/70 bg-[#87968D]/20 text-[#4E5E55] dark:text-[#B5C4BB]'
                : 'border-[#D4CEC2] dark:border-[#343A35] bg-transparent text-[#555B55] dark:text-[#9FA6A0] opacity-70 hover:opacity-100'
            }`}
          >
            <Fuel className="w-3 h-3" />
            <span>Fuel Stops</span>
            <span className="font-mono text-[10px] font-bold tabular-nums">
              ({fuelPins.length})
            </span>
          </button>

          <button
            type="button"
            onClick={() => setShowLabels((v) => !v)}
            aria-pressed={showLabels}
            className={`min-h-[28px] px-2.5 rounded-full border text-[11px] font-medium inline-flex items-center gap-1.5 transition-colors ${
              showLabels
                ? 'border-[#1A1D1A]/40 dark:border-[#F2EFE9]/40 bg-[#1A1D1A]/10 dark:bg-[#F2EFE9]/15 text-[#1A1D1A] dark:text-[#F2EFE9]'
                : 'border-[#D4CEC2] dark:border-[#343A35] bg-transparent text-[#555B55] dark:text-[#9FA6A0] hover:text-[#1A1D1A] dark:hover:text-[#F2EFE9]'
            }`}
          >
            <Tag className="w-3 h-3" />
            <span>Labels</span>
          </button>
        </div>

        {/* Lightweight Online Map / Topo Basemap Switch */}
        {isOnline && (
          <div
            className="inline-flex items-center rounded-md border border-[#D4CEC2] dark:border-[#343A35] bg-[#EBE7DF] dark:bg-[#181A18] p-0.5 text-[11px]"
            role="group"
            aria-label="Basemap style"
          >
            <button
              type="button"
              onClick={() => setBasemap('map')}
              aria-pressed={basemap === 'map'}
              className={`px-2 py-0.5 rounded inline-flex items-center gap-1 font-medium transition-colors ${
                basemap === 'map'
                  ? 'bg-[#F7F5F0] dark:bg-[#242825] text-[#1A1D1A] dark:text-[#F2EFE9] shadow-2xs'
                  : 'text-[#555B55] dark:text-[#9FA6A0] hover:text-[#1A1D1A] dark:hover:text-[#F2EFE9]'
              }`}
            >
              <MapIcon className="w-3 h-3" />
              Map
            </button>
            <button
              type="button"
              onClick={() => setBasemap('topo')}
              aria-pressed={basemap === 'topo'}
              className={`px-2 py-0.5 rounded inline-flex items-center gap-1 font-medium transition-colors ${
                basemap === 'topo'
                  ? 'bg-[#F7F5F0] dark:bg-[#242825] text-[#1A1D1A] dark:text-[#F2EFE9] shadow-2xs'
                  : 'text-[#555B55] dark:text-[#9FA6A0] hover:text-[#1A1D1A] dark:hover:text-[#F2EFE9]'
              }`}
            >
              <Mountain className="w-3 h-3" />
              Topo
            </button>
          </div>
        )}
      </div>
    </div>
  );

  const renderViewport = (expanded: boolean) => (
    <InteractiveMapViewport
      expanded={expanded}
      basemap={basemap}
      useOnlineTiles={useOnlineTiles}
      showLabels={showLabels}
      selectedPinId={selectedPin?.id ?? null}
      visiblePinCount={visiblePins.length}
      isPannedOrZoomed={isPannedOrZoomed}
      computeGeometry={computeGeometry}
      cancelPanAnimation={cancelPanAnimation}
      onCommitCamera={handleCommitCamera}
      onZoomStep={handleZoomStep}
      onFitRoute={handleFitRoute}
      onToggleExpanded={() => setIsExpanded((prev) => !prev)}
      onSelectPin={selectPinFromMap}
      onTileError={handleTileError}
    />
  );

  const renderNoticeAndDetailCard = () => (
    <>
      {roadRouteNotice && (
        <div
          role="status"
          className="px-3.5 py-2 border-t border-[#D4CEC2] dark:border-[#343A35] bg-[#C96F43]/10 flex items-center justify-between gap-2 text-[11px] text-[#1A1D1A] dark:text-[#F2EFE9]"
        >
          <span>{roadRouteNotice}</span>
          <button
            type="button"
            onClick={() => setRoadRouteNotice(null)}
            aria-label="Dismiss road route notice"
            className="text-[#555B55] dark:text-[#9FA6A0] hover:text-[#1A1D1A] dark:hover:text-[#F2EFE9] shrink-0"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Selected Pin Detail Card */}
      {selectedPin && (
        <div className="px-3.5 py-2.5 border-t border-[#D4CEC2] dark:border-[#343A35] bg-[#F7F5F0] dark:bg-[#242825] flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
          <div className="min-w-0 space-y-0.5">
            <div className="flex flex-wrap items-center gap-1.5">
              {selectedPin.kind === 'waypoint' ? (
                <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-[#C96F43]/15 text-[#C96F43] text-[10px] font-semibold shrink-0">
                  <MapPin className="w-3 h-3" />
                  WP #{selectedPin.orderIndex}
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-[#87968D]/20 text-[#4E5E55] dark:text-[#B5C4BB] text-[10px] font-semibold shrink-0">
                  <Fuel className="w-3 h-3" />
                  Fuel Stop
                </span>
              )}
              <span className="font-semibold text-[#1A1D1A] dark:text-[#F2EFE9] truncate">
                {selectedPin.label}
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] font-mono tabular-nums text-[#555B55] dark:text-[#9FA6A0]">
              {selectedPin.date && (
                <span>
                  {selectedPin.date}
                  {selectedPin.time ? ` ${selectedPin.time}` : ''}
                </span>
              )}
              {typeof selectedPin.odometer === 'number' && (
                <span>· {formatNumber(selectedPin.odometer)} km</span>
              )}
              {selectedPin.kind === 'fuel' && typeof selectedPin.litres === 'number' && (
                <span>· {selectedPin.litres.toFixed(1)} L</span>
              )}
              {selectedPin.kind === 'fuel' && typeof selectedPin.totalCost === 'number' && (
                <span className="font-semibold text-[#1A1D1A] dark:text-[#F2EFE9]">
                  · {formatCurrency(selectedPin.totalCost, selectedPin.currency || 'CAD')}
                </span>
              )}
              {selectedLeg && (
                <span className="text-[#C96F43] font-semibold">
                  · Leg:{' '}
                  {typeof selectedLeg.roadKm === 'number'
                    ? `${formatNumber(selectedLeg.roadKm, 1)} km${
                        typeof selectedLeg.roadMinutes === 'number'
                          ? ` (~${formatDriveDuration(selectedLeg.roadMinutes)})`
                          : ''
                      }`
                    : `${formatNumber(selectedLeg.straightKm, 1)} km`}
                </span>
              )}
            </div>
          </div>

          <span className="font-mono tabular-nums text-[10px] text-[#555B55] dark:text-[#9FA6A0] shrink-0">
            {selectedPin.lat.toFixed(4)}, {selectedPin.lng.toFixed(4)}
          </span>
        </div>
      )}
    </>
  );

  return (
    <>
      <div className="rounded-xl border border-[#D4CEC2] dark:border-[#343A35] bg-[#F7F5F0] dark:bg-[#242825] overflow-hidden">
        {renderHeaderAndToggles(false)}
        {renderViewport(false)}
        {renderNoticeAndDetailCard()}
      </div>

      {/* Expanded Accessible Map Modal */}
      <AccessibleModal
        open={isExpanded}
        onClose={() => setIsExpanded(false)}
        ariaLabel={`${tripName} expanded route map`}
        panelClassName="w-full max-w-6xl h-[88vh] max-h-[820px] rounded-xl border border-[#D4CEC2] dark:border-[#343A35] bg-[#F7F5F0] dark:bg-[#242825] shadow-2xl overflow-hidden flex flex-col"
      >
        {renderHeaderAndToggles(true)}
        {isExpanded && renderViewport(true)}
        {renderNoticeAndDetailCard()}
      </AccessibleModal>
    </>
  );
};

interface InteractiveMapViewportProps {
  expanded: boolean;
  basemap: BasemapMode;
  useOnlineTiles: boolean;
  showLabels: boolean;
  selectedPinId: string | null;
  visiblePinCount: number;
  isPannedOrZoomed: boolean;
  computeGeometry: (viewW: number, viewH: number) => SynchronizedMapGeometry | null;
  cancelPanAnimation: () => void;
  onCommitCamera: (nextCenter: { lat: number; lng: number }, nextZoomOffset: number) => void;
  onZoomStep: (delta: number, baseZoom: number, maxZoom: number) => void;
  onFitRoute: () => void;
  onToggleExpanded: () => void;
  onSelectPin: (pinId: string | null) => void;
  onTileError: () => void;
}

interface GestureSession {
  startCenterPx: { x: number; y: number };
  startZoom: number;
  baseZoom: number;
  maxZoom: number;
  viewW: number;
  viewH: number;
  tx: number;
  ty: number;
  scale: number;
  moved: boolean;
  mode: 'pan' | 'pinch';
  panStartClient: { x: number; y: number };
  panAnchorStage: { x: number; y: number };
  pinchAnchorStage: { x: number; y: number };
  pinchStartDist: number;
  pinchBaseScale: number;
}

const InteractiveMapViewport: React.FC<InteractiveMapViewportProps> = ({
  expanded,
  basemap,
  useOnlineTiles,
  showLabels,
  selectedPinId,
  visiblePinCount,
  isPannedOrZoomed,
  computeGeometry,
  cancelPanAnimation,
  onCommitCamera,
  onZoomStep,
  onFitRoute,
  onToggleExpanded,
  onSelectPin,
  onTileError,
}) => {
  const viewportRef = useRef<HTMLDivElement | null>(null);
  const [measuredSize, setMeasuredSize] = useState<{ width: number; height: number } | null>(null);
  const [gestureTransform, setGestureTransform] = useState<GestureTransform>(IDENTITY_TRANSFORM);
  const [isDragging, setIsDragging] = useState(false);

  const activePointersRef = useRef<Map<number, { x: number; y: number }>>(new Map());
  const sessionRef = useRef<GestureSession | null>(null);
  const suppressClickUntilRef = useRef<number>(0);

  // Measure actual rendered CSS pixel dimensions via ResizeObserver so tiles, polylines,
  // and marker pins always share the exact same 1:1 Web Mercator pixel coordinate space.
  useLayoutEffect(() => {
    const el = viewportRef.current;
    if (!el) return;

    const updateSize = (width: number, height: number) => {
      if (width <= 0 || height <= 0) return;
      setMeasuredSize((prev) => {
        if (prev && Math.abs(prev.width - width) < 0.5 && Math.abs(prev.height - height) < 0.5) {
          return prev;
        }
        return { width, height };
      });
    };

    const rect = el.getBoundingClientRect();
    updateSize(rect.width, rect.height);

    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const { width, height } = entry.contentRect;
        updateSize(width, height);
      }
    });
    observer.observe(el);
    return () => {
      observer.disconnect();
    };
  }, []);

  const viewW =
    measuredSize && measuredSize.width > 0
      ? measuredSize.width
      : expanded
      ? MODAL_VIEW_W
      : INLINE_VIEW_W;
  const viewH =
    measuredSize && measuredSize.height > 0
      ? measuredSize.height
      : expanded
      ? MODAL_VIEW_H
      : INLINE_VIEW_H;

  const geom = useMemo(() => computeGeometry(viewW, viewH), [computeGeometry, viewW, viewH]);

  // Keep latest geometry accessible to wheel listener without re-binding on every frame
  const geomRef = useRef<SynchronizedMapGeometry | null>(geom);
  geomRef.current = geom;

  // Prevent iOS Safari proprietary page-pinch gesture events from hijacking two-finger map pinches
  useEffect(() => {
    const el = viewportRef.current;
    if (!el) return;
    const preventSafariGesture = (e: Event) => {
      e.preventDefault();
    };
    el.addEventListener('gesturestart', preventSafariGesture, { passive: false });
    el.addEventListener('gesturechange', preventSafariGesture, { passive: false });
    return () => {
      el.removeEventListener('gesturestart', preventSafariGesture);
      el.removeEventListener('gesturechange', preventSafariGesture);
    };
  }, []);

  // Enable cursor-anchored scroll-wheel zoom ONLY when expanded inside the modal
  useEffect(() => {
    if (!expanded) return;
    const el = viewportRef.current;
    if (!el) return;
    const handleWheel = (e: WheelEvent) => {
      const currentGeom = geomRef.current;
      if (!currentGeom) return;
      e.preventDefault();
      cancelPanAnimation();
      const rect = el.getBoundingClientRect();
      const pointerX = e.clientX - rect.left;
      const pointerY = e.clientY - rect.top;
      const step = e.deltaY < 0 ? 1 : e.deltaY > 0 ? -1 : 0;
      if (step === 0) return;

      const nextZoom = Math.max(
        MIN_ZOOM,
        Math.min(currentGeom.maxZoom, currentGeom.zoom + step)
      );
      if (Math.abs(nextZoom - currentGeom.zoom) < 1e-4) return;

      const scale = Math.pow(2, nextZoom - currentGeom.zoom);
      const tx = pointerX - pointerX * scale;
      const ty = pointerY - pointerY * scale;
      const committed = applyTransformToViewportCamera({
        startCenterPx: currentGeom.centerPx,
        startZoom: currentGeom.zoom,
        viewW: currentGeom.viewW,
        viewH: currentGeom.viewH,
        tx,
        ty,
        scale,
        minZoom: MIN_ZOOM,
        maxZoom: currentGeom.maxZoom,
      });
      onCommitCamera(committed.center, committed.zoom - currentGeom.baseZoom);
    };
    el.addEventListener('wheel', handleWheel, { passive: false });
    return () => {
      el.removeEventListener('wheel', handleWheel);
    };
  }, [expanded, cancelPanAnimation, onCommitCamera]);

  if (!geom) return null;

  const reanchorSessionForPointers = (
    session: GestureSession,
    pointers: Map<number, { x: number; y: number }>
  ) => {
    const entries = Array.from(pointers.values());
    if (entries.length >= 2) {
      const [p1, p2] = entries;
      const midX = (p1.x + p2.x) / 2;
      const midY = (p1.y + p2.y) / 2;
      const dist = Math.max(10, Math.hypot(p2.x - p1.x, p2.y - p1.y));
      session.mode = 'pinch';
      session.moved = true;
      session.pinchAnchorStage = {
        x: (midX - session.tx) / session.scale,
        y: (midY - session.ty) / session.scale,
      };
      session.pinchStartDist = dist;
      session.pinchBaseScale = session.scale;
    } else if (entries.length === 1) {
      const p1 = entries[0];
      session.mode = 'pan';
      session.panAnchorStage = {
        x: (p1.x - session.tx) / session.scale,
        y: (p1.y - session.ty) / session.scale,
      };
    }
  };

  const commitSessionTransform = (session: GestureSession, keepActive: boolean) => {
    const committed = applyTransformToViewportCamera({
      startCenterPx: session.startCenterPx,
      startZoom: session.startZoom,
      viewW: session.viewW,
      viewH: session.viewH,
      tx: session.tx,
      ty: session.ty,
      scale: session.scale,
      minZoom: MIN_ZOOM,
      maxZoom: session.maxZoom,
    });
    const nextZoomOffset = committed.zoom - session.baseZoom;
    onCommitCamera(committed.center, nextZoomOffset);

    if (keepActive) {
      session.startCenterPx = latLngToWorldPixel(
        committed.center.lat,
        committed.center.lng,
        committed.zoom
      );
      session.startZoom = committed.zoom;
      session.tx = 0;
      session.ty = 0;
      session.scale = 1;
      reanchorSessionForPointers(session, activePointersRef.current);
    }
    setGestureTransform(IDENTITY_TRANSFORM);
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement).closest('button')) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    const rect = e.currentTarget.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;

    cancelPanAnimation();
    const localPt = { x: e.clientX - rect.left, y: e.clientY - rect.top };
    activePointersRef.current.set(e.pointerId, localPt);

    // Defer pointer capture when pressing directly on a marker pin until drag threshold is crossed
    // so mobile/desktop taps dispatch cleanly to the pin's click handler.
    const startedOnPin = Boolean((e.target as Element | null)?.closest('[data-map-pin-id]'));
    if (!startedOnPin || activePointersRef.current.size >= 2) {
      try {
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch {
        // Ignore if pointer capture is unavailable in synthetic test environments
      }
    }

    if (!sessionRef.current) {
      sessionRef.current = {
        startCenterPx: { ...geom.centerPx },
        startZoom: geom.zoom,
        baseZoom: geom.baseZoom,
        maxZoom: geom.maxZoom,
        viewW: geom.viewW,
        viewH: geom.viewH,
        tx: 0,
        ty: 0,
        scale: 1,
        moved: false,
        mode: 'pan',
        panStartClient: { x: e.clientX, y: e.clientY },
        panAnchorStage: { ...localPt },
        pinchAnchorStage: { ...localPt },
        pinchStartDist: 1,
        pinchBaseScale: 1,
      };
    }

    reanchorSessionForPointers(sessionRef.current, activePointersRef.current);
    setIsDragging(true);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!activePointersRef.current.has(e.pointerId)) return;
    const session = sessionRef.current;
    if (!session) return;

    const rect = e.currentTarget.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const localPt = { x: e.clientX - rect.left, y: e.clientY - rect.top };
    activePointersRef.current.set(e.pointerId, localPt);

    if (session.mode === 'pan') {
      if (!session.moved) {
        const travel = Math.hypot(
          e.clientX - session.panStartClient.x,
          e.clientY - session.panStartClient.y
        );
        if (travel <= 4) return;
        session.moved = true;
        try {
          if (!e.currentTarget.hasPointerCapture(e.pointerId)) {
            e.currentTarget.setPointerCapture(e.pointerId);
          }
        } catch {
          // Ignore if pointer capture is unavailable
        }
      }
      session.tx = localPt.x - session.panAnchorStage.x * session.scale;
      session.ty = localPt.y - session.panAnchorStage.y * session.scale;
    } else {
      const entries = Array.from(activePointersRef.current.values());
      if (entries.length < 2) return;
      const [p1, p2] = entries;
      const mid = { x: (p1.x + p2.x) / 2, y: (p1.y + p2.y) / 2 };
      const dist = Math.max(10, Math.hypot(p2.x - p1.x, p2.y - p1.y));
      const next = computePinchTransform({
        anchorStagePoint: session.pinchAnchorStage,
        currentMidpoint: mid,
        baseScale: session.pinchBaseScale,
        distanceRatio: dist / session.pinchStartDist,
        startZoom: session.startZoom,
        minZoom: MIN_ZOOM,
        maxZoom: session.maxZoom,
      });
      session.tx = next.tx;
      session.ty = next.ty;
      session.scale = next.scale;
    }

    // Seamlessly commit mid-gesture if user pans past the tile overscan buffer or zooms far,
    // so new slippy tiles load continuously without ever detaching from pins/polylines.
    if (
      Math.hypot(session.tx, session.ty) > TILE_SIZE * 0.85 ||
      session.scale > 1.85 ||
      session.scale < 0.55
    ) {
      commitSessionTransform(session, true);
      return;
    }

    setGestureTransform({ tx: session.tx, ty: session.ty, scale: session.scale });
  };

  const handlePointerEnd = (e: React.PointerEvent<HTMLDivElement>) => {
    try {
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    } catch {
      // Ignore if pointer capture is unavailable
    }

    activePointersRef.current.delete(e.pointerId);
    const session = sessionRef.current;
    if (!session) return;

    if (activePointersRef.current.size > 0) {
      reanchorSessionForPointers(session, activePointersRef.current);
      return;
    }

    const hadMovement = session.moved;
    const hasTransform =
      Math.abs(session.tx) > 0.01 ||
      Math.abs(session.ty) > 0.01 ||
      Math.abs(session.scale - 1) > 0.0005;

    if (hadMovement) {
      suppressClickUntilRef.current = Date.now() + 300;
    }

    if (hadMovement && hasTransform) {
      commitSessionTransform(session, false);
    } else {
      setGestureTransform(IDENTITY_TRANSFORM);
    }

    sessionRef.current = null;
    setIsDragging(false);
  };

  const hasLiveTransform =
    gestureTransform.tx !== 0 || gestureTransform.ty !== 0 || gestureTransform.scale !== 1;
  const invPinScale = gestureTransform.scale > 0 ? 1 / gestureTransform.scale : 1;
  const displayZoom = Math.max(
    MIN_ZOOM,
    Math.min(geom.maxZoom, geom.zoom + Math.log2(gestureTransform.scale || 1))
  );
  const zoomChipText = Number.isInteger(displayZoom)
    ? `${displayZoom}`
    : displayZoom.toFixed(1);

  const gridOffsetX = ((-geom.topLeftX % 40) + 40) % 40;
  const gridOffsetY = ((-geom.topLeftY % 40) + 40) % 40;

  return (
    <div
      ref={viewportRef}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerEnd}
      onPointerCancel={handlePointerEnd}
      className={`relative w-full bg-[#EBE7DF] dark:bg-[#181A18] overflow-hidden select-none touch-none overscroll-contain ${
        expanded
          ? 'flex-1 min-h-[260px] sm:min-h-[420px]'
          : 'aspect-[2/1] min-h-[220px] sm:min-h-[280px]'
      } ${isDragging ? 'cursor-grabbing' : 'cursor-grab'}`}
    >
      {/* Single Shared Synchronized Stage Layer (Tiles + Polylines + Marker Pins) */}
      <div
        className="absolute inset-0 origin-top-left transition-none will-change-transform touch-none"
        style={
          hasLiveTransform
            ? {
                transform: `translate3d(${gestureTransform.tx}px, ${gestureTransform.ty}px, 0) scale(${gestureTransform.scale})`,
              }
            : undefined
        }
      >
        {/* Online Slippy Tiles or Offline SVG Topo Grid Fallback */}
        {useOnlineTiles ? (
          <div className="absolute inset-0 pointer-events-none transition-none">
            {geom.tiles.map((t) => (
              <img
                key={t.key}
                src={t.url}
                alt=""
                decoding="async"
                draggable={false}
                onError={onTileError}
                className={`absolute max-w-none transition-none opacity-85 ${
                  basemap === 'topo'
                    ? 'dark:opacity-80 dark:brightness-90 dark:contrast-110'
                    : 'dark:opacity-75 dark:invert dark:hue-rotate-180 dark:contrast-90'
                }`}
                style={{
                  left: `${t.left}px`,
                  top: `${t.top}px`,
                  width: `${t.drawSize}px`,
                  height: `${t.drawSize}px`,
                }}
              />
            ))}
          </div>
        ) : (
          <svg
            width={geom.viewW}
            height={geom.viewH}
            viewBox={`0 0 ${geom.viewW} ${geom.viewH}`}
            className="absolute inset-0 block pointer-events-none overflow-visible"
            aria-hidden="true"
          >
            <defs>
              <pattern
                id={`rigstats-grid-${expanded ? 'modal' : 'inline'}`}
                width="40"
                height="40"
                patternUnits="userSpaceOnUse"
                patternTransform={`translate(${gridOffsetX}, ${gridOffsetY})`}
              >
                <path
                  d="M 40 0 L 0 0 0 40"
                  fill="none"
                  stroke="currentColor"
                  strokeOpacity="0.14"
                  strokeWidth="1"
                />
              </pattern>
            </defs>
            <rect
              x={-TILE_SIZE}
              y={-TILE_SIZE}
              width={geom.viewW + TILE_SIZE * 2}
              height={geom.viewH + TILE_SIZE * 2}
              fill={`url(#rigstats-grid-${expanded ? 'modal' : 'inline'})`}
              className="text-[#87968D]"
            />
          </svg>
        )}

        {/* Interactive SVG Polyline, Pins & Optional Label Badges (1:1 CSS Pixels) */}
        <svg
          width={geom.viewW}
          height={geom.viewH}
          viewBox={`0 0 ${geom.viewW} ${geom.viewH}`}
          className="absolute inset-0 block overflow-visible touch-none"
          role="img"
          aria-label="Trip waypoints and fuel stops route map"
        >
          {/* Route Polyline: Road Route (solid) or Straight-Line Haversine (dashed) */}
          {geom.roadLinePoints ? (
            <>
              <polyline
                points={geom.roadLinePoints}
                fill="none"
                stroke="#181A18"
                strokeOpacity="0.45"
                strokeWidth={6 * invPinScale}
                strokeLinecap="round"
                strokeLinejoin="round"
              />
              <polyline
                points={geom.roadLinePoints}
                fill="none"
                stroke="#C96F43"
                strokeWidth={3.2 * invPinScale}
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </>
          ) : geom.straightLinePoints ? (
            <>
              <polyline
                points={geom.straightLinePoints}
                fill="none"
                stroke="#181A18"
                strokeOpacity="0.35"
                strokeWidth={5 * invPinScale}
                strokeLinecap="round"
                strokeLinejoin="round"
              />
              <polyline
                points={geom.straightLinePoints}
                fill="none"
                stroke="#C96F43"
                strokeWidth={2.8 * invPinScale}
                strokeDasharray={`${6 * invPinScale} ${4 * invPinScale}`}
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </>
          ) : null}

          {/* Pins (anchored strictly at Web Mercator pixel (pin.x, pin.y), counter-scaled around 0,0 during pinch) */}
          {geom.projectedPins.map((pin) => {
            const isSelected = selectedPinId === pin.id;
            const isWaypoint = pin.kind === 'waypoint';
            const badgeText = isWaypoint
              ? `${pin.orderIndex}. ${truncateLabel(pin.label, 16)}`
              : truncateLabel(pin.label, 16);
            const approxBadgeW = Math.min(138, Math.max(46, badgeText.length * 6.1 + 12));

            return (
              <g
                key={pin.id}
                data-map-pin-id={pin.id}
                transform={`translate(${pin.x}, ${pin.y})`}
                onClick={(e) => {
                  e.stopPropagation();
                  if (Date.now() < suppressClickUntilRef.current) return;
                  onSelectPin(pin.id);
                }}
                className="cursor-pointer"
              >
                <g
                  style={
                    invPinScale !== 1
                      ? {
                          transform: `scale(${invPinScale})`,
                          transformOrigin: '0px 0px',
                        }
                      : undefined
                  }
                >
                  {/* Generous 44px touch target centered on the exact geographic anchor */}
                  <circle r={22} fill="transparent" />
                  {isSelected && (
                    <circle
                      r={isWaypoint ? 18 : 16}
                      fill={isWaypoint ? '#C96F43' : '#87968D'}
                      fillOpacity="0.3"
                    />
                  )}
                  <circle
                    r={isWaypoint ? 11 : 9}
                    fill={isWaypoint ? '#C96F43' : '#181A18'}
                    stroke="#F7F5F0"
                    strokeWidth="2"
                  />
                  {isWaypoint ? (
                    <text
                      textAnchor="middle"
                      dy="3.5"
                      fill="#FFFFFF"
                      fontSize="10"
                      fontWeight="700"
                      fontFamily="IBM Plex Mono, monospace"
                    >
                      {pin.orderIndex}
                    </text>
                  ) : (
                    <circle r="3.2" fill="#87968D" />
                  )}

                  {showLabels && (
                    <g transform="translate(0, -17)" className="pointer-events-none">
                      <rect
                        x={-approxBadgeW / 2}
                        y={-15}
                        width={approxBadgeW}
                        height={16}
                        rx={4}
                        fill={isSelected ? '#C96F43' : '#181A18'}
                        fillOpacity={isSelected ? '0.96' : '0.84'}
                        stroke="#F7F5F0"
                        strokeOpacity="0.7"
                        strokeWidth="0.8"
                      />
                      <text
                        textAnchor="middle"
                        y={-4}
                        fill="#F7F5F0"
                        fontSize="9.5"
                        fontWeight="600"
                        fontFamily="Inter, system-ui, sans-serif"
                      >
                        {badgeText}
                      </text>
                    </g>
                  )}
                </g>
              </g>
            );
          })}
        </svg>
      </div>

      {/* Static Offline Compass / Bounds Badge */}
      {!useOnlineTiles && (
        <div className="absolute top-2.5 left-2.5 z-10 px-2 py-0.5 rounded bg-[#F7F5F0]/88 dark:bg-[#181A18]/88 text-[10px] font-mono text-[#555B55] dark:text-[#9FA6A0] pointer-events-none">
          N ↑ · {geom.boundsLabel}
        </div>
      )}

      {/* Empty Layer Filter Overlay */}
      {visiblePinCount === 0 && (
        <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
          <div className="rounded-lg bg-[#F7F5F0]/92 dark:bg-[#242825]/92 border border-[#D4CEC2] dark:border-[#343A35] px-3.5 py-2 text-xs text-[#555B55] dark:text-[#9FA6A0] flex items-center gap-2 shadow-sm">
            <Layers className="w-3.5 h-3.5 text-[#C96F43]" />
            Enable Waypoints or Fuel Stops above to view pins
          </div>
        </div>
      )}

      {/* Compact Floating Map Control Bar (Sandstone / Charcoal Theme) */}
      <div
        className="absolute top-2.5 right-2.5 z-10 flex flex-col rounded-lg border border-[#D4CEC2] dark:border-[#343A35] bg-[#F7F5F0]/95 dark:bg-[#242825]/95 shadow-md overflow-hidden backdrop-blur-xs"
        role="toolbar"
        aria-label="Map navigation controls"
      >
        <button
          type="button"
          onClick={() => onZoomStep(1, geom.baseZoom, geom.maxZoom)}
          aria-label="Zoom in map"
          title="Zoom in"
          className="w-8 h-8 flex items-center justify-center text-[#1A1D1A] dark:text-[#F2EFE9] hover:bg-[#EBE7DF] dark:hover:bg-[#1E211F] transition-colors border-b border-[#D4CEC2]/70 dark:border-[#343A35]/70"
        >
          <Plus className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          onClick={() => onZoomStep(-1, geom.baseZoom, geom.maxZoom)}
          aria-label="Zoom out map"
          title="Zoom out"
          className="w-8 h-8 flex items-center justify-center text-[#1A1D1A] dark:text-[#F2EFE9] hover:bg-[#EBE7DF] dark:hover:bg-[#1E211F] transition-colors border-b border-[#D4CEC2]/70 dark:border-[#343A35]/70"
        >
          <Minus className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          onClick={onFitRoute}
          aria-label="Fit route to view"
          title="Fit Route (Reset zoom & pan)"
          className={`w-8 h-8 flex items-center justify-center transition-colors border-b border-[#D4CEC2]/70 dark:border-[#343A35]/70 ${
            isPannedOrZoomed
              ? 'text-[#C96F43] hover:bg-[#C96F43]/15'
              : 'text-[#555B55] dark:text-[#9FA6A0] hover:bg-[#EBE7DF] dark:hover:bg-[#1E211F]'
          }`}
        >
          <RotateCcw className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          onClick={onToggleExpanded}
          aria-label={expanded ? 'Collapse map view' : 'Expand map view'}
          title={expanded ? 'Collapse map' : 'Expand map'}
          className="w-8 h-8 flex items-center justify-center text-[#1A1D1A] dark:text-[#F2EFE9] hover:bg-[#EBE7DF] dark:hover:bg-[#1E211F] transition-colors"
        >
          {expanded ? (
            <Minimize2 className="w-3.5 h-3.5" />
          ) : (
            <Maximize2 className="w-3.5 h-3.5" />
          )}
        </button>
      </div>

      {/* Zoom / Hint Chip Bottom-Left */}
      <div className="absolute bottom-1.5 left-2 px-2 py-0.5 rounded bg-[#F7F5F0]/88 dark:bg-[#181A18]/88 text-[10px] font-mono text-[#555B55] dark:text-[#9FA6A0] pointer-events-none">
        z{zoomChipText} · {expanded ? 'Drag · Pinch/Scroll to zoom' : 'Drag · Pinch to zoom'}
      </div>

      {/* Tile Attribution Bottom-Right */}
      {useOnlineTiles && (
        <div className="absolute bottom-1.5 right-2 px-1.5 py-0.5 rounded bg-[#F7F5F0]/88 dark:bg-[#181A18]/88 text-[9px] text-[#555B55] dark:text-[#9FA6A0] pointer-events-none">
          {basemap === 'topo' ? '© OpenTopoMap (CC-BY-SA)' : '© OpenStreetMap'}
        </div>
      )}
    </div>
  );
};
