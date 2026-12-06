import {
  KNOWN_LOCATIONS,
  formatLocationLabel,
  normalizeRegionCode,
  parseCityProvinceInput,
  type KnownLocation,
} from '../data/locationCatalog';
import { haversineDistanceMeters } from './telemetry';

export interface GeoCoords {
  lat: number;
  lng: number;
}

export interface WaypointGeocodeCandidate {
  label: string;
  lat: number;
  lng: number;
  source: 'catalog' | 'nominatim';
  isExact?: boolean;
}

interface NominatimSearchRow {
  lat?: string;
  lon?: string;
  display_name?: string;
  name?: string;
  address?: {
    city?: string;
    town?: string;
    village?: string;
    hamlet?: string;
    municipality?: string;
    locality?: string;
    county?: string;
    state?: string;
    province?: string;
    territory?: string;
    country_code?: string;
  };
}

function normalizeGeoText(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9\s'-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function isValidGeoCoords(coords?: Partial<GeoCoords> | null): coords is GeoCoords {
  return Boolean(
    coords &&
      typeof coords.lat === 'number' &&
      typeof coords.lng === 'number' &&
      Number.isFinite(coords.lat) &&
      Number.isFinite(coords.lng) &&
      coords.lat >= -90 &&
      coords.lat <= 90 &&
      coords.lng >= -180 &&
      coords.lng <= 180
  );
}

/**
 * Builds an OpenStreetMap Nominatim forward-search URL scoped to Canada & US,
 * optionally applying a soft `viewbox` bias around `nearCoords` (without `bounded=1`
 * so nearby matches are prioritized without excluding farther destinations).
 */
export function buildNominatimSearchUrl(query: string, nearCoords?: GeoCoords): string {
  const safeQuery = query.trim().slice(0, 160);
  const params = [
    'format=json',
    'limit=5',
    'addressdetails=1',
    'countrycodes=ca,us',
    `q=${encodeURIComponent(safeQuery)}`,
  ];

  if (isValidGeoCoords(nearCoords)) {
    const left = Math.max(-180, Number((nearCoords.lng - 1.5).toFixed(4)));
    const right = Math.min(180, Number((nearCoords.lng + 1.5).toFixed(4)));
    const top = Math.min(90, Number((nearCoords.lat + 1.5).toFixed(4)));
    const bottom = Math.max(-90, Number((nearCoords.lat - 1.5).toFixed(4)));
    params.push(`viewbox=${encodeURIComponent(`${left},${top},${right},${bottom}`)}`);
  }

  return `https://nominatim.openstreetmap.org/search?${params.join('&')}`;
}

function searchCatalogCandidates(
  query: string,
  nearCoords?: GeoCoords,
  limit = 5
): WaypointGeocodeCandidate[] {
  const { cityQuery, regionCode } = parseCityProvinceInput(query);
  const normCity = normalizeGeoText(cityQuery);
  const normRegion = regionCode.toLowerCase();
  if (!normCity) return [];

  const scored: Array<{ loc: KnownLocation; tier: number; distMeters: number }> = [];

  for (const loc of KNOWN_LOCATIONS) {
    const locRegion = loc.region.toLowerCase();
    if (normRegion && locRegion !== normRegion && !locRegion.startsWith(normRegion)) {
      continue;
    }

    const names = [normalizeGeoText(loc.city), ...(loc.aliases || []).map(normalizeGeoText)];
    let tier = 0;
    if (names.some((n) => n === normCity)) {
      tier = normRegion && locRegion === normRegion ? 100 : 90;
    } else if (names.some((n) => n.startsWith(normCity))) {
      tier = normRegion && locRegion === normRegion ? 75 : 65;
    } else if (normCity.length >= 4 && names.some((n) => n.includes(normCity))) {
      tier = 45;
    }

    if (tier === 0) continue;

    const distMeters = isValidGeoCoords(nearCoords)
      ? haversineDistanceMeters(nearCoords.lat, nearCoords.lng, loc.lat, loc.lon)
      : 0;

    scored.push({ loc, tier, distMeters });
  }

  scored.sort((a, b) => {
    if (b.tier !== a.tier) return b.tier - a.tier;
    if (isValidGeoCoords(nearCoords) && a.distMeters !== b.distMeters) {
      return a.distMeters - b.distMeters;
    }
    return a.loc.city.localeCompare(b.loc.city);
  });

  return scored.slice(0, limit).map(({ loc, tier }) => ({
    label: formatLocationLabel(loc.city, loc.region),
    lat: loc.lat,
    lng: loc.lon,
    source: 'catalog',
    isExact: tier >= 90,
  }));
}

function formatNominatimLabel(row: NominatimSearchRow, fallbackQuery: string): string {
  const addr = row.address || {};
  const place =
    addr.city ||
    addr.town ||
    addr.village ||
    addr.hamlet ||
    addr.municipality ||
    addr.locality ||
    row.name ||
    '';
  const rawRegion = addr.state || addr.province || addr.territory || '';
  const regionCode = rawRegion ? normalizeRegionCode(rawRegion) : '';
  const formatted = formatLocationLabel(place, regionCode);
  if (formatted) return formatted;

  if (typeof row.display_name === 'string' && row.display_name.trim()) {
    const parts = row.display_name
      .split(',')
      .map((p) => p.trim())
      .filter(Boolean);
    if (parts.length >= 2) {
      const regionMaybe = normalizeRegionCode(parts[1]);
      if (regionMaybe.length === 2) return `${parts[0]}, ${regionMaybe}`;
      return parts.slice(0, 3).join(', ');
    }
    return parts[0] || fallbackQuery.trim();
  }
  return fallbackQuery.trim();
}

/**
 * Searches for waypoint GPS coordinates:
 * 1. Checks RigStats' built-in offline `locationCatalog.ts` first (instant, zero network).
 * 2. If an exact catalog match exists (or offline / `allowOnline === false`), returns immediately.
 * 3. Otherwise queries OpenStreetMap Nominatim (`countrycodes=ca,us`) with optional soft `viewbox`
 *    proximity bias around `nearCoords`, merging & deduplicating results up to 5 candidates.
 */
export async function searchWaypointLocation(
  query: string,
  nearCoords?: GeoCoords,
  options?: { allowOnline?: boolean; signal?: AbortSignal }
): Promise<WaypointGeocodeCandidate[]> {
  const trimmed = query.trim();
  if (!trimmed) return [];

  const catalogMatches = searchCatalogCandidates(trimmed, nearCoords, 5);
  const hasExactCatalog = catalogMatches.some((c) => c.isExact);

  const isOffline =
    options?.allowOnline === false ||
    (typeof navigator !== 'undefined' && navigator.onLine === false);

  if (hasExactCatalog || isOffline) {
    return catalogMatches.slice(0, 5);
  }

  const controller = new AbortController();
  const abortFromParent = () => controller.abort();
  if (options?.signal) {
    if (options.signal.aborted) return catalogMatches.slice(0, 5);
    options.signal.addEventListener('abort', abortFromParent, { once: true });
  }
  const timeoutId = setTimeout(() => controller.abort(), 6500);

  try {
    const url = buildNominatimSearchUrl(trimmed, nearCoords);
    const res = await fetch(url, {
      signal: controller.signal,
      headers: { Accept: 'application/json' },
    });
    if (!res.ok) {
      return catalogMatches.slice(0, 5);
    }

    const rows = (await res.json()) as NominatimSearchRow[];
    if (!Array.isArray(rows) || rows.length === 0) {
      return catalogMatches.slice(0, 5);
    }

    const nominatimCandidates: WaypointGeocodeCandidate[] = [];
    for (const row of rows) {
      const lat = Number(row.lat);
      const lng = Number(row.lon);
      if (!isValidGeoCoords({ lat, lng })) continue;

      nominatimCandidates.push({
        label: formatNominatimLabel(row, trimmed),
        lat: Number(lat.toFixed(6)),
        lng: Number(lng.toFixed(6)),
        source: 'nominatim',
      });
    }

    const merged: WaypointGeocodeCandidate[] = [...catalogMatches];
    for (const candidate of nominatimCandidates) {
      const isDuplicate = merged.some(
        (existing) =>
          existing.label.toLowerCase() === candidate.label.toLowerCase() ||
          haversineDistanceMeters(existing.lat, existing.lng, candidate.lat, candidate.lng) < 2000
      );
      if (!isDuplicate) {
        merged.push(candidate);
      }
      if (merged.length >= 5) break;
    }

    return merged.slice(0, 5);
  } catch {
    return catalogMatches.slice(0, 5);
  } finally {
    clearTimeout(timeoutId);
    if (options?.signal) {
      options.signal.removeEventListener('abort', abortFromParent);
    }
  }
}
