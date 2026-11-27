import type { Expense } from '../types';

/**
 * Returns local calendar date formatted as YYYY-MM-DD (avoids UTC rollover bugs in evening hours).
 */
export function getLocalDateString(date: Date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/**
 * Returns local 24-hour clock time formatted as HH:MM.
 */
export function getLocalTimeString(date: Date = new Date()): string {
  const h = String(date.getHours()).padStart(2, '0');
  const m = String(date.getMinutes()).padStart(2, '0');
  return `${h}:${m}`;
}

/**
 * Great-circle Haversine distance in metres between two WGS84 coordinates.
 */
export function haversineDistanceMeters(
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number
): number {
  const R = 6_371_000;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c;
}

export interface NearbyStationMatch {
  vendor: string;
  brand?: string;
  distanceMeters: number;
  lastVisitedDate: string;
}

/**
 * Finds the nearest previously logged station/vendor within `maxMeters` (default 250 m)
 * purely from the user's local expense history — works 100% offline with zero API keys.
 */
export function findNearestLoggedStation(
  latitude: number,
  longitude: number,
  expenses: Expense[],
  maxMeters = 250
): NearbyStationMatch | null {
  let best: NearbyStationMatch | null = null;

  for (const exp of expenses) {
    if (typeof exp.latitude !== 'number' || typeof exp.longitude !== 'number') continue;
    const vendor = exp.vendor?.trim() || '';
    const brand = exp.brand?.trim() || '';
    if (!vendor && !brand) continue;

    const dist = haversineDistanceMeters(latitude, longitude, exp.latitude, exp.longitude);
    if (dist > maxMeters) continue;

    if (
      !best ||
      dist < best.distanceMeters - 15 ||
      (Math.abs(dist - best.distanceMeters) <= 15 && exp.date > best.lastVisitedDate)
    ) {
      best = {
        vendor: vendor || brand,
        brand: brand || undefined,
        distanceMeters: Math.round(dist),
        lastVisitedDate: exp.date,
      };
    }
  }

  return best;
}

export function formatCoordinates(lat: number, lon: number): string {
  return `${lat.toFixed(5)}, ${lon.toFixed(5)}`;
}
