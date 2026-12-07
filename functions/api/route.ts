import {
  jsonResponse,
  parseJsonBody,
  requireHouseholdAuth,
  withApiErrorHandling,
} from './_auth';
import type { PagesContext } from './_types';

const ENDPOINT = '/api/route';
const OSRM_ORIGIN = 'https://router.project-osrm.org';
const MIN_COORDINATES = 2;
const MAX_COORDINATES = 60;
const UPSTREAM_TIMEOUT_MS = 8500;

export interface RouteCoordinateInput {
  lat: number;
  lng: number;
}

export interface RouteLegOutput {
  distanceKm: number;
  durationMinutes: number;
}

export interface RouteProxyResponse {
  totalDistanceKm: number;
  totalDurationMinutes: number;
  legs: RouteLegOutput[];
  /** Ordered route geometry in [lat, lng] tuple order. */
  geometry: Array<[number, number]>;
}

interface OsrmLegRaw {
  distance?: number;
  duration?: number;
}

interface OsrmRouteRaw {
  distance?: number;
  duration?: number;
  legs?: OsrmLegRaw[];
  geometry?: {
    type?: string;
    coordinates?: unknown[];
  };
}

interface OsrmApiResponse {
  code?: string;
  message?: string;
  routes?: OsrmRouteRaw[];
}

function validateCoordinates(
  raw: unknown
): { coordinates: RouteCoordinateInput[] } | { error: string } {
  if (!Array.isArray(raw)) {
    return { error: 'Provide a coordinates array with between 2 and 60 { lat, lng } stops.' };
  }
  if (raw.length < MIN_COORDINATES) {
    return { error: `At least ${MIN_COORDINATES} coordinates are required to compute a road route.` };
  }
  if (raw.length > MAX_COORDINATES) {
    return { error: `A maximum of ${MAX_COORDINATES} coordinates is allowed per route request.` };
  }

  const coordinates: RouteCoordinateInput[] = [];
  for (let i = 0; i < raw.length; i += 1) {
    const item = raw[i];
    if (!item || typeof item !== 'object' || Array.isArray(item)) {
      return { error: `Coordinate at index ${i} must be an object with numeric lat and lng.` };
    }
    const { lat, lng } = item as { lat?: unknown; lng?: unknown };
    if (
      typeof lat !== 'number' ||
      typeof lng !== 'number' ||
      !Number.isFinite(lat) ||
      !Number.isFinite(lng) ||
      lat < -90 ||
      lat > 90 ||
      lng < -180 ||
      lng > 180
    ) {
      return {
        error: `Coordinate at index ${i} has out-of-range or non-numeric latitude/longitude.`,
      };
    }
    coordinates.push({
      lat: Number(lat.toFixed(6)),
      lng: Number(lng.toFixed(6)),
    });
  }

  return { coordinates };
}

export const onRequestPost = withApiErrorHandling(
  ENDPOINT,
  async ({ request, env }: PagesContext) => {
    const auth = await requireHouseholdAuth(request, env);
    if ('response' in auth) return auth.response;

    const parsedBody = await parseJsonBody<{ coordinates?: unknown }>(request, ENDPOINT);
    if ('response' in parsedBody) return parsedBody.response;

    const validation = validateCoordinates(parsedBody.data?.coordinates);
    if ('error' in validation) {
      return jsonResponse(
        {
          error: validation.error,
          code: 'INVALID_COORDINATES',
          endpoint: ENDPOINT,
        },
        400
      );
    }

    const coordSegment = validation.coordinates
      .map((c) => `${c.lng.toFixed(6)},${c.lat.toFixed(6)}`)
      .join(';');

    const upstreamUrl = `${OSRM_ORIGIN}/route/v1/driving/${coordSegment}?overview=simplified&geometries=geojson&steps=false`;

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), UPSTREAM_TIMEOUT_MS);

    let upstreamRes: Response;
    try {
      upstreamRes = await fetch(upstreamUrl, {
        method: 'GET',
        headers: {
          Accept: 'application/json',
          'User-Agent': 'RigStats/1.0 (+https://rigstats.app)',
        },
        signal: controller.signal,
      });
    } catch (err) {
      const isTimeout = err instanceof Error && err.name === 'AbortError';
      return jsonResponse(
        {
          error: isTimeout
            ? 'Road routing service timed out. Showing straight-line distances instead.'
            : 'Road routing service could not be reached right now.',
          code: isTimeout ? 'ROUTE_TIMEOUT' : 'UPSTREAM_UNAVAILABLE',
          endpoint: ENDPOINT,
        },
        isTimeout ? 504 : 502
      );
    } finally {
      clearTimeout(timer);
    }

    let payload: OsrmApiResponse | null = null;
    try {
      payload = (await upstreamRes.json()) as OsrmApiResponse;
    } catch {
      payload = null;
    }

    if (!upstreamRes.ok) {
      const osrmCode = typeof payload?.code === 'string' ? payload.code : '';
      if (osrmCode === 'NoRoute' || osrmCode === 'NoSegment') {
        return jsonResponse(
          {
            error: 'No drivable road route was found between these stops.',
            code: 'NO_ROUTE_FOUND',
            endpoint: ENDPOINT,
          },
          422
        );
      }
      return jsonResponse(
        {
          error: 'Road routing service returned an error. Showing straight-line route instead.',
          code: 'UPSTREAM_ERROR',
          endpoint: ENDPOINT,
        },
        502
      );
    }

    if (!payload || payload.code !== 'Ok' || !Array.isArray(payload.routes) || payload.routes.length === 0) {
      const noRoute = payload?.code === 'NoRoute' || payload?.code === 'NoSegment';
      return jsonResponse(
        {
          error: noRoute
            ? 'No drivable road route was found between these stops.'
            : 'Road routing service returned an unexpected response.',
          code: noRoute ? 'NO_ROUTE_FOUND' : 'UPSTREAM_INVALID',
          endpoint: ENDPOINT,
        },
        noRoute ? 422 : 502
      );
    }

    const primaryRoute = payload.routes[0];
    const totalDistanceKm =
      typeof primaryRoute.distance === 'number' && Number.isFinite(primaryRoute.distance)
        ? Number((Math.max(0, primaryRoute.distance) / 1000).toFixed(1))
        : 0;
    const totalDurationMinutes =
      typeof primaryRoute.duration === 'number' && Number.isFinite(primaryRoute.duration)
        ? Math.max(0, Math.round(primaryRoute.duration / 60))
        : 0;

    const legs: RouteLegOutput[] = Array.isArray(primaryRoute.legs)
      ? primaryRoute.legs.map((leg) => ({
          distanceKm:
            typeof leg?.distance === 'number' && Number.isFinite(leg.distance)
              ? Number((Math.max(0, leg.distance) / 1000).toFixed(1))
              : 0,
          durationMinutes:
            typeof leg?.duration === 'number' && Number.isFinite(leg.duration)
              ? Math.max(0, Math.round(leg.duration / 60))
              : 0,
        }))
      : [];

    const rawCoords = Array.isArray(primaryRoute.geometry?.coordinates)
      ? primaryRoute.geometry!.coordinates!
      : [];
    const geometry: Array<[number, number]> = [];
    for (const pt of rawCoords) {
      if (
        Array.isArray(pt) &&
        pt.length >= 2 &&
        typeof pt[0] === 'number' &&
        typeof pt[1] === 'number' &&
        Number.isFinite(pt[0]) &&
        Number.isFinite(pt[1]) &&
        pt[1] >= -90 &&
        pt[1] <= 90 &&
        pt[0] >= -180 &&
        pt[0] <= 180
      ) {
        // Convert OSRM GeoJSON [lng, lat] -> [lat, lng]
        geometry.push([Number(pt[1].toFixed(6)), Number(pt[0].toFixed(6))]);
      }
    }

    const result: RouteProxyResponse = {
      totalDistanceKm,
      totalDurationMinutes,
      legs,
      geometry,
    };

    return jsonResponse(result, 200);
  }
);
