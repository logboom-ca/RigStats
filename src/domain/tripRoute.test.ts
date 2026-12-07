import { describe, expect, it } from 'vitest';
import {
  buildTripGpxXml,
  calculateConsecutiveHaversineDistances,
  calculateHaversineKm,
  escapeXml,
  formatDriveDuration,
  hashRouteCoordinates,
} from './trips';

describe('Trip Route Haversine Distances & Utilities', () => {
  const calgary = { lat: 51.0447, lng: -114.0719 };
  const banff = { lat: 51.1784, lng: -115.5708 };
  const jasper = { lat: 52.8737, lng: -118.0814 };

  it('computes accurate great-circle Haversine distance between real-world coordinates', () => {
    // Calgary -> Banff straight-line is ~106 km
    const dist = calculateHaversineKm(calgary, banff);
    expect(dist).toBeGreaterThan(100);
    expect(dist).toBeLessThan(112);
    expect(calculateHaversineKm(calgary, calgary)).toBe(0);
  });

  it('computes consecutive leg distances and total straight-line distance cleanly', () => {
    expect(calculateConsecutiveHaversineDistances([])).toEqual({ legs: [], totalDistanceKm: 0 });
    expect(calculateConsecutiveHaversineDistances([calgary])).toEqual({
      legs: [],
      totalDistanceKm: 0,
    });

    const summary = calculateConsecutiveHaversineDistances([calgary, banff, jasper]);
    expect(summary.legs).toHaveLength(2);
    expect(summary.legs[0].fromIndex).toBe(0);
    expect(summary.legs[0].toIndex).toBe(1);
    expect(summary.legs[1].fromIndex).toBe(1);
    expect(summary.legs[1].toIndex).toBe(2);
    expect(summary.legs[0].distanceKm).toBeGreaterThan(100);
    expect(summary.legs[1].distanceKm).toBeGreaterThan(240);
    expect(summary.totalDistanceKm).toBeCloseTo(
      summary.legs[0].distanceKm + summary.legs[1].distanceKm,
      0
    );
  });

  it('produces deterministic order-sensitive coordinate hashes and formatted drive durations', () => {
    const h1 = hashRouteCoordinates([calgary, banff, jasper]);
    const h2 = hashRouteCoordinates([calgary, banff, jasper]);
    const hReversed = hashRouteCoordinates([jasper, banff, calgary]);
    expect(h1).toBe(h2);
    expect(h1).not.toBe(hReversed);
    expect(h1).toMatch(/^r3_[0-9a-f]{8}$/);

    expect(formatDriveDuration(0)).toBe('0m');
    expect(formatDriveDuration(42)).toBe('42m');
    expect(formatDriveDuration(120)).toBe('2h');
    expect(formatDriveDuration(375)).toBe('6h 15m');
  });
});

describe('GPX 1.1 XML Generation & Escaping', () => {
  it('escapes XML entities and strips control characters cleanly', () => {
    expect(escapeXml(`Bob's "Gas & Go" <North> \u0000\u0007`)).toBe(
      'Bob&apos;s &quot;Gas &amp; Go&quot; &lt;North&gt; '
    );
  });

  it('generates valid GPX 1.1 with escaped metadata, <wpt> stops, and straight-line <trk> fallback', () => {
    const xml = buildTripGpxXml({
      tripName: 'Rockies & Icefields <2026>',
      tripDescription: `Towing "Escape 17B" & family`,
      generatedAtIso: '2026-07-01T12:00:00Z',
      waypoints: [
        {
          name: 'Calgary <Start>',
          lat: 51.0447,
          lng: -114.0719,
          time: '2026-07-01',
          type: 'waypoint',
        },
        {
          name: `Petro-Canada "Canmore" & Co`,
          lat: 51.0884,
          lng: -115.3479,
          time: '2026-07-01T14:15',
          desc: '68.4 L · $118.20',
          type: 'fuel',
        },
      ],
    });

    expect(xml).toContain('<?xml version="1.0" encoding="UTF-8"?>');
    expect(xml).toContain('<gpx version="1.1" creator="RigStats"');
    expect(xml).toContain('<name>Rockies &amp; Icefields &lt;2026&gt;</name>');
    expect(xml).toContain('<desc>Towing &quot;Escape 17B&quot; &amp; family</desc>');
    expect(xml).toContain('<wpt lat="51.044700" lon="-114.071900">');
    expect(xml).toContain('<name>Calgary &lt;Start&gt;</name>');
    expect(xml).toContain('<time>2026-07-01T12:00:00Z</time>');
    expect(xml).toContain('<name>Petro-Canada &quot;Canmore&quot; &amp; Co</name>');
    expect(xml).toContain('<time>2026-07-01T14:15:00Z</time>');
    expect(xml).toContain('<sym>Gas Station</sym>');
    expect(xml).toContain('<trk>');
    expect(xml).toContain('<trkpt lat="51.044700" lon="-114.071900" />');
    expect(xml).toContain('<trkpt lat="51.088400" lon="-115.347900" />');
  });

  it('uses road-routed trackPoints in <trkseg> when provided', () => {
    const xml = buildTripGpxXml({
      tripName: 'Highway Route Test',
      generatedAtIso: '2026-07-01T12:00:00Z',
      waypoints: [
        { name: 'Start', lat: 51.0447, lng: -114.0719, type: 'waypoint' },
        { name: 'End', lat: 51.1784, lng: -115.5708, type: 'waypoint' },
      ],
      trackPoints: [
        [51.0447, -114.0719],
        [51.11, -114.82],
        [51.1784, -115.5708],
      ],
    });

    expect(xml).toContain('<trkpt lat="51.110000" lon="-114.820000" />');
    // Only 2 waypoints, 3 track points
    expect(xml.match(/<wpt /g)).toHaveLength(2);
    expect(xml.match(/<trkpt /g)).toHaveLength(3);
  });
});
