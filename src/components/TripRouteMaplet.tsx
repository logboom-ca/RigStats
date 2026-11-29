import React, { useMemo, useState } from 'react';
import { Compass, Fuel, MapPin, Minus, Plus, WifiOff } from 'lucide-react';
import { useApp } from '../context/AppContext';
import type { Expense, TripWaypoint } from '../types';
import { formatCurrency } from '../utils/calculations';
import { isRawCoordinateLabel, resolveCoordinatesOffline } from '../data/locationCatalog';

interface TripRouteMapletProps {
  waypoints: TripWaypoint[];
  fuelStops: Expense[];
}

interface MapPinItem {
  id: string;
  kind: 'waypoint' | 'fuel';
  label: string;
  sublabel: string;
  lat: number;
  lng: number;
  orderIndex?: number;
}

const TILE_SIZE = 256;
const VIEW_W = 640;
const VIEW_H = 320;

function latLngToWorldPixel(lat: number, lng: number, zoom: number): { x: number; y: number } {
  const clampedLat = Math.max(-85.0511, Math.min(85.0511, lat));
  const sinLat = Math.sin((clampedLat * Math.PI) / 180);
  const scale = TILE_SIZE * Math.pow(2, zoom);
  const x = ((lng + 180) / 360) * scale;
  const y = (0.5 - Math.log((1 + sinLat) / (1 - sinLat)) / (4 * Math.PI)) * scale;
  return { x, y };
}

function chooseFitZoom(
  minLat: number,
  maxLat: number,
  minLng: number,
  maxLng: number
): number {
  for (let z = 13; z >= 3; z--) {
    const nw = latLngToWorldPixel(maxLat, minLng, z);
    const se = latLngToWorldPixel(minLat, maxLng, z);
    const dx = Math.abs(se.x - nw.x);
    const dy = Math.abs(se.y - nw.y);
    if (dx <= VIEW_W * 0.72 && dy <= VIEW_H * 0.72) {
      return z;
    }
  }
  return 3;
}

export const TripRouteMaplet: React.FC<TripRouteMapletProps> = ({ waypoints, fuelStops }) => {
  const { isOnline } = useApp();
  const [zoomOffset, setZoomOffset] = useState(0);
  const [tilesFailed, setTilesFailed] = useState(false);
  const [selectedPinId, setSelectedPinId] = useState<string | null>(null);

  const pins = useMemo<MapPinItem[]>(() => {
    const items: MapPinItem[] = [];
    waypoints.forEach((wp, idx) => {
      if (typeof wp.lat === 'number' && typeof wp.lng === 'number' && Number.isFinite(wp.lat) && Number.isFinite(wp.lng)) {
        const resolvedWp = resolveCoordinatesOffline(wp.lat, wp.lng);
        const wpLabel =
          wp.name && !isRawCoordinateLabel(wp.name)
            ? wp.name
            : resolvedWp?.label || wp.name || `Waypoint ${idx + 1}`;
        items.push({
          id: `wp:${wp.id}`,
          kind: 'waypoint',
          label: wpLabel,
          sublabel: [
            wp.date || '',
            typeof wp.odometer === 'number' ? `${wp.odometer.toLocaleString()} km` : '',
          ]
            .filter(Boolean)
            .join(' · '),
          lat: wp.lat,
          lng: wp.lng,
          orderIndex: idx + 1,
        });
      }
    });

    const sortedFuel = [...fuelStops].sort((a, b) => a.date.localeCompare(b.date) || a.odometer - b.odometer);
    sortedFuel.forEach((exp) => {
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
        items.push({
          id: `fuel:${exp.id}`,
          kind: 'fuel',
          label: showResolvedPlace ? `${baseLabel} · ${resolved!.label}` : baseLabel,
          sublabel: `${exp.date} · ${formatCurrency(exp.totalCost)}${exp.litres ? ` · ${exp.litres.toFixed(1)} L` : ''}`,
          lat: exp.latitude,
          lng: exp.longitude,
        });
      }
    });

    return items;
  }, [waypoints, fuelStops]);

  const mapGeometry = useMemo(() => {
    if (pins.length === 0) return null;
    let minLat = Infinity;
    let maxLat = -Infinity;
    let minLng = Infinity;
    let maxLng = -Infinity;

    for (const p of pins) {
      if (p.lat < minLat) minLat = p.lat;
      if (p.lat > maxLat) maxLat = p.lat;
      if (p.lng < minLng) minLng = p.lng;
      if (p.lng > maxLng) maxLng = p.lng;
    }

    const baseZoom = pins.length === 1 ? 10 : chooseFitZoom(minLat, maxLat, minLng, maxLng);
    const zoom = Math.max(3, Math.min(15, baseZoom + zoomOffset));
    const centerLat = (minLat + maxLat) / 2;
    const centerLng = (minLng + maxLng) / 2;
    const centerPx = latLngToWorldPixel(centerLat, centerLng, zoom);
    const topLeftX = centerPx.x - VIEW_W / 2;
    const topLeftY = centerPx.y - VIEW_H / 2;

    const maxTileIdx = Math.pow(2, zoom) - 1;
    const startTileX = Math.floor(topLeftX / TILE_SIZE);
    const endTileX = Math.floor((topLeftX + VIEW_W) / TILE_SIZE);
    const startTileY = Math.max(0, Math.floor(topLeftY / TILE_SIZE));
    const endTileY = Math.min(maxTileIdx, Math.floor((topLeftY + VIEW_H) / TILE_SIZE));

    const tiles: Array<{ key: string; url: string; left: number; top: number }> = [];
    for (let tx = startTileX; tx <= endTileX; tx++) {
      const wrappedX = ((tx % (maxTileIdx + 1)) + (maxTileIdx + 1)) % (maxTileIdx + 1);
      for (let ty = startTileY; ty <= endTileY; ty++) {
        tiles.push({
          key: `${zoom}-${tx}-${ty}`,
          url: `https://tile.openstreetmap.org/${zoom}/${wrappedX}/${ty}.png`,
          left: tx * TILE_SIZE - topLeftX,
          top: ty * TILE_SIZE - topLeftY,
        });
      }
    }

    const projectedPins = pins.map((p) => {
      const px = latLngToWorldPixel(p.lat, p.lng, zoom);
      return {
        ...p,
        x: px.x - topLeftX,
        y: px.y - topLeftY,
      };
    });

    // Prefer ordered waypoints for route polyline; fall back to fuel stops when no waypoints exist
    const waypointLine = projectedPins.filter((p) => p.kind === 'waypoint');
    const routeLinePoints = (waypointLine.length >= 2 ? waypointLine : projectedPins)
      .map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`)
      .join(' ');

    return {
      zoom,
      tiles,
      projectedPins,
      routeLinePoints,
      boundsLabel: `${minLat.toFixed(2)}°N to ${maxLat.toFixed(2)}°N`,
    };
  }, [pins, zoomOffset]);

  if (!mapGeometry) {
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

  const useOsmTiles = isOnline && !tilesFailed;
  const selectedPin =
    mapGeometry.projectedPins.find((p) => p.id === selectedPinId) ||
    mapGeometry.projectedPins[0] ||
    null;

  return (
    <div className="rounded-xl border border-[#D4CEC2] dark:border-[#343A35] bg-[#F7F5F0] dark:bg-[#242825] overflow-hidden">
      <div className="px-3.5 py-2.5 border-b border-[#D4CEC2] dark:border-[#343A35] flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-xs font-semibold text-[#1A1D1A] dark:text-[#F2EFE9]">
          <Compass className="w-3.5 h-3.5 text-[#C96F43]" />
          <span>Route Map</span>
          <span className="font-mono text-[11px] font-normal text-[#555B55] dark:text-[#9FA6A0]">
            · {pins.filter((p) => p.kind === 'waypoint').length} waypoints ·{' '}
            {pins.filter((p) => p.kind === 'fuel').length} fuel stops
          </span>
        </div>

        <div className="flex items-center gap-1.5">
          {!useOsmTiles && (
            <span className="inline-flex items-center gap-1 text-[10px] font-medium text-[#555B55] dark:text-[#9FA6A0] mr-1">
              <WifiOff className="w-3 h-3 text-[#C96F43]" />
              Offline SVG
            </span>
          )}
          <button
            type="button"
            onClick={() => setZoomOffset((z) => Math.max(-4, z - 1))}
            aria-label="Zoom out map"
            className="w-7 h-7 flex items-center justify-center rounded-md border border-[#D4CEC2] dark:border-[#343A35] text-[#555B55] dark:text-[#9FA6A0] hover:bg-[#EBE7DF] dark:hover:bg-[#181A18]"
          >
            <Minus className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => setZoomOffset((z) => Math.min(4, z + 1))}
            aria-label="Zoom in map"
            className="w-7 h-7 flex items-center justify-center rounded-md border border-[#D4CEC2] dark:border-[#343A35] text-[#555B55] dark:text-[#9FA6A0] hover:bg-[#EBE7DF] dark:hover:bg-[#181A18]"
          >
            <Plus className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Responsive 2:1 Map Viewport */}
      <div
        className="relative w-full aspect-[2/1] bg-[#EBE7DF] dark:bg-[#181A18] overflow-hidden select-none"
      >
        {useOsmTiles ? (
          <div className="absolute inset-0 pointer-events-none">
            {mapGeometry.tiles.map((t) => (
              <img
                key={t.key}
                src={t.url}
                alt=""
                loading="lazy"
                onError={() => setTilesFailed(true)}
                className="absolute max-w-none opacity-85 dark:opacity-75 dark:invert dark:hue-rotate-180 dark:contrast-90"
                style={{
                  left: `${(t.left / VIEW_W) * 100}%`,
                  top: `${(t.top / VIEW_H) * 100}%`,
                  width: `${(TILE_SIZE / VIEW_W) * 100}%`,
                  height: `${(TILE_SIZE / VIEW_H) * 100}%`,
                }}
              />
            ))}
          </div>
        ) : (
          /* Offline / Tile-Failure SVG Topo Grid Fallback */
          <svg
            viewBox={`0 0 ${VIEW_W} ${VIEW_H}`}
            className="absolute inset-0 w-full h-full"
            aria-hidden="true"
          >
            <defs>
              <pattern id="rigstats-grid" width="40" height="40" patternUnits="userSpaceOnUse">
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
              width={VIEW_W}
              height={VIEW_H}
              fill="url(#rigstats-grid)"
              className="text-[#87968D]"
            />
            <text
              x={VIEW_W - 14}
              y={22}
              textAnchor="end"
              className="fill-[#555B55] dark:fill-[#9FA6A0] text-[10px] font-mono"
            >
              N ↑ · {mapGeometry.boundsLabel}
            </text>
          </svg>
        )}

        {/* Interactive SVG Polyline & Pin Overlay */}
        <svg
          viewBox={`0 0 ${VIEW_W} ${VIEW_H}`}
          className="absolute inset-0 w-full h-full"
          role="img"
          aria-label="Trip waypoints and fuel stops map"
        >
          {mapGeometry.projectedPins.length >= 2 && (
            <>
              <polyline
                points={mapGeometry.routeLinePoints}
                fill="none"
                stroke="#181A18"
                strokeOpacity="0.35"
                strokeWidth="5"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
              <polyline
                points={mapGeometry.routeLinePoints}
                fill="none"
                stroke="#C96F43"
                strokeWidth="2.8"
                strokeDasharray="6 4"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </>
          )}

          {mapGeometry.projectedPins.map((pin) => {
            const isSelected = selectedPin?.id === pin.id;
            const isWaypoint = pin.kind === 'waypoint';
            return (
              <g
                key={pin.id}
                transform={`translate(${pin.x}, ${pin.y})`}
                onClick={() => setSelectedPinId(pin.id)}
                className="cursor-pointer"
              >
                {isSelected && (
                  <circle
                    r={isWaypoint ? 15 : 13}
                    fill={isWaypoint ? '#C96F43' : '#87968D'}
                    fillOpacity="0.25"
                  />
                )}
                <circle
                  r={isWaypoint ? 10 : 8}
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
                  <circle r="3" fill="#87968D" />
                )}
              </g>
            );
          })}
        </svg>

        {useOsmTiles && (
          <div className="absolute bottom-1 right-1.5 px-1.5 py-0.5 rounded bg-[#F7F5F0]/85 dark:bg-[#181A18]/85 text-[9px] text-[#555B55] dark:text-[#9FA6A0]">
            © OpenStreetMap
          </div>
        )}
      </div>

      {/* Selected Pin Readout */}
      {selectedPin && (
        <div className="px-3.5 py-2 border-t border-[#D4CEC2] dark:border-[#343A35] flex items-center justify-between gap-3 text-xs">
          <div className="flex items-center gap-2 min-w-0">
            {selectedPin.kind === 'waypoint' ? (
              <MapPin className="w-3.5 h-3.5 text-[#C96F43] shrink-0" />
            ) : (
              <Fuel className="w-3.5 h-3.5 text-[#87968D] shrink-0" />
            )}
            <span className="font-semibold text-[#1A1D1A] dark:text-[#F2EFE9] truncate">
              {selectedPin.label}
            </span>
            {selectedPin.sublabel && (
              <span className="text-[#555B55] dark:text-[#9FA6A0] truncate font-mono tabular-nums text-[11px]">
                · {selectedPin.sublabel}
              </span>
            )}
          </div>
          <span className="font-mono tabular-nums text-[10px] text-[#555B55] dark:text-[#9FA6A0] shrink-0">
            {selectedPin.lat.toFixed(3)}, {selectedPin.lng.toFixed(3)}
          </span>
        </div>
      )}
    </div>
  );
};
