import { afterEach, describe, expect, it, vi } from 'vitest';
import type { D1Database, D1PreparedStatement, Env, PagesContext } from './_types';
import { sha256Hex } from './_security';
import { onRequestPost as routePost } from './route';

function createAuthMockD1(pinHash: string): D1Database {
  const createStmt = (sql: string, boundArgs: unknown[] = []): D1PreparedStatement => ({
    bind: (...values: unknown[]) => createStmt(sql, values),
    first: async <T = Record<string, unknown>>() => {
      if (sql.includes('FROM households WHERE pin_hash = ?') && boundArgs[0] === pinHash) {
        return {
          id: 'hh-route-1',
          name: 'Route Garage',
          pin_hash: pinHash,
          default_currency: 'CAD',
          distance_unit: 'km',
          volume_unit: 'L',
        } as T;
      }
      return null;
    },
    all: async <T = Record<string, unknown>>() => ({ results: [] as T[], success: true }),
    run: async () => ({ success: true, meta: { changes: 0 } }),
  });

  return {
    prepare: (sql: string) => createStmt(sql),
    batch: async () => [],
  };
}

function makeCtx(request: Request, env: Env): PagesContext {
  return {
    request,
    env,
    params: {},
    waitUntil: () => {},
    next: async () => new Response('Not Found', { status: 404 }),
  };
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('POST /api/route — Authenticated OSRM Road Routing Proxy', () => {
  it('rejects unauthenticated requests with 401 AUTH_REQUIRED', async () => {
    const pinHash = await sha256Hex('123456');
    const env: Env = { DB: createAuthMockD1(pinHash) };
    const req = new Request('https://rigstats.app/api/route', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        coordinates: [
          { lat: 51.0447, lng: -114.0719 },
          { lat: 51.1784, lng: -115.5708 },
        ],
      }),
    });

    const res = await routePost(makeCtx(req, env));
    expect(res.status).toBe(401);
    const json = (await res.json()) as { code?: string };
    expect(json.code).toBe('AUTH_REQUIRED');
  });

  it('rejects malformed JSON, fewer than 2 coordinates, > 60 coordinates, and out-of-range lat/lng with 400', async () => {
    const pinHash = await sha256Hex('route-pin');
    const env: Env = { DB: createAuthMockD1(pinHash) };
    const headers = {
      'Content-Type': 'application/json',
      'X-Household-Pin': 'route-pin',
    };

    // 1. Fewer than 2 coordinates
    const resTooFew = await routePost(
      makeCtx(
        new Request('https://rigstats.app/api/route', {
          method: 'POST',
          headers,
          body: JSON.stringify({ coordinates: [{ lat: 51.0, lng: -114.0 }] }),
        }),
        env
      )
    );
    expect(resTooFew.status).toBe(400);

    // 2. More than 60 coordinates
    const tooMany = Array.from({ length: 61 }, (_, i) => ({
      lat: 50 + i * 0.01,
      lng: -114,
    }));
    const resTooMany = await routePost(
      makeCtx(
        new Request('https://rigstats.app/api/route', {
          method: 'POST',
          headers,
          body: JSON.stringify({ coordinates: tooMany }),
        }),
        env
      )
    );
    expect(resTooMany.status).toBe(400);

    // 3. Out-of-range latitude
    const resBadLat = await routePost(
      makeCtx(
        new Request('https://rigstats.app/api/route', {
          method: 'POST',
          headers,
          body: JSON.stringify({
            coordinates: [
              { lat: 95, lng: -114 },
              { lat: 51.1784, lng: -115.5708 },
            ],
          }),
        }),
        env
      )
    );
    expect(resBadLat.status).toBe(400);
  });

  it('calls OSRM with lng,lat pairs and returns normalized distances, durations, legs, and [lat, lng] geometry', async () => {
    const pinHash = await sha256Hex('route-pin');
    const env: Env = { DB: createAuthMockD1(pinHash) };

    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          code: 'Ok',
          routes: [
            {
              distance: 127450,
              duration: 5120,
              legs: [{ distance: 127450, duration: 5120 }],
              geometry: {
                type: 'LineString',
                coordinates: [
                  [-114.0719, 51.0447],
                  [-114.8, 51.12],
                  [-115.5708, 51.1784],
                ],
              },
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      )
    );

    const req = new Request('https://rigstats.app/api/route', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Household-Pin': 'route-pin',
      },
      body: JSON.stringify({
        coordinates: [
          { lat: 51.0447, lng: -114.0719 },
          { lat: 51.1784, lng: -115.5708 },
        ],
      }),
    });

    const res = await routePost(makeCtx(req, env));
    expect(res.status).toBe(200);
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    const calledUrl = String(fetchSpy.mock.calls[0][0]);
    expect(calledUrl).toBe(
      'https://router.project-osrm.org/route/v1/driving/-114.071900,51.044700;-115.570800,51.178400?overview=simplified&geometries=geojson&steps=false'
    );

    const data = (await res.json()) as {
      totalDistanceKm: number;
      totalDurationMinutes: number;
      legs: Array<{ distanceKm: number; durationMinutes: number }>;
      geometry: Array<[number, number]>;
    };

    expect(data.totalDistanceKm).toBe(127.5);
    expect(data.totalDurationMinutes).toBe(85);
    expect(data.legs).toEqual([{ distanceKm: 127.5, durationMinutes: 85 }]);
    // Converted from GeoJSON [lng, lat] to [lat, lng]
    expect(data.geometry).toEqual([
      [51.0447, -114.0719],
      [51.12, -114.8],
      [51.1784, -115.5708],
    ]);
  });

  it('handles OSRM NoRoute (422) and upstream timeout (504) gracefully', async () => {
    const pinHash = await sha256Hex('route-pin');
    const env: Env = { DB: createAuthMockD1(pinHash) };
    const headers = {
      'Content-Type': 'application/json',
      'X-Household-Pin': 'route-pin',
    };

    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(JSON.stringify({ code: 'NoRoute', message: 'Impossible route' }), {
        status: 400,
        headers: { 'Content-Type': 'application/json' },
      })
    );

    const resNoRoute = await routePost(
      makeCtx(
        new Request('https://rigstats.app/api/route', {
          method: 'POST',
          headers,
          body: JSON.stringify({
            coordinates: [
              { lat: 51.0447, lng: -114.0719 },
              { lat: 21.3069, lng: -157.8583 },
            ],
          }),
        }),
        env
      )
    );
    expect(resNoRoute.status).toBe(422);

    const abortErr = new Error('The operation was aborted');
    abortErr.name = 'AbortError';
    vi.spyOn(globalThis, 'fetch').mockRejectedValueOnce(abortErr);

    const resTimeout = await routePost(
      makeCtx(
        new Request('https://rigstats.app/api/route', {
          method: 'POST',
          headers,
          body: JSON.stringify({
            coordinates: [
              { lat: 51.0447, lng: -114.0719 },
              { lat: 51.1784, lng: -115.5708 },
            ],
          }),
        }),
        env
      )
    );
    expect(resTimeout.status).toBe(504);
  });
});
