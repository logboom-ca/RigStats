import { describe, expect, it } from 'vitest';
import {
  TILE_SIZE,
  applyTransformToViewportCamera,
  computePinchTransform,
  computeSynchronizedMapGeometry,
  latLngToWorldPixel,
} from './TripRouteMaplet';

describe('TripRouteMaplet synchronized mobile coordinate space', () => {
  const calgary = { lat: 51.0447, lng: -114.0719 };
  const banff = { lat: 51.1784, lng: -115.5708 };
  const jasper = { lat: 52.8737, lng: -118.0814 };

  const sampleBounds = {
    minLat: calgary.lat,
    maxLat: jasper.lat,
    minLng: jasper.lng,
    maxLng: calgary.lng,
    centerLat: (calgary.lat + jasper.lat) / 2,
    centerLng: (jasper.lng + calgary.lng) / 2,
    singlePoint: false,
    boundsLabel: '51.04°N to 52.87°N',
  };

  const samplePins = [
    {
      id: 'wp:1',
      kind: 'waypoint' as const,
      label: 'Calgary',
      lat: calgary.lat,
      lng: calgary.lng,
      orderIndex: 1,
      sourceOrder: 0,
    },
    {
      id: 'wp:2',
      kind: 'waypoint' as const,
      label: 'Banff',
      lat: banff.lat,
      lng: banff.lng,
      orderIndex: 2,
      sourceOrder: 1,
    },
    {
      id: 'fuel:1',
      kind: 'fuel' as const,
      label: 'Jasper Fuel',
      lat: jasper.lat,
      lng: jasper.lng,
      sourceOrder: 2,
    },
  ];

  it('locks every waypoint pin and polyline vertex to the exact tile pixel on narrow mobile and expanded viewports', () => {
    const viewports = [
      { width: 375, height: 220 }, // Mobile inline
      { width: 375, height: 540 }, // Mobile expanded modal (tall portrait aspect ratio)
      { width: 412, height: 240 }, // Android mobile inline
      { width: 1040, height: 580 }, // Desktop expanded modal
    ];

    for (const vp of viewports) {
      for (const zoomOffset of [0, 0.43, 1.25, -0.6]) {
        const geom = computeSynchronizedMapGeometry({
          bounds: sampleBounds,
          viewW: vp.width,
          viewH: vp.height,
          basemap: 'map',
          zoomOffset,
          panCenter: null,
          visiblePins: samplePins,
          routeStops: samplePins,
          activeRoadRoute: null,
        });

        const tileScale = Math.pow(2, geom.zoom - geom.tileZoom);
        const exactTileStep = TILE_SIZE * tileScale;

        // Verify each pin lands at the exact Web Mercator pixel inside its covering map tile
        for (const pin of geom.projectedPins) {
          const pinAtTileZoom = latLngToWorldPixel(pin.lat, pin.lng, geom.tileZoom);
          const expectedTx = Math.floor(pinAtTileZoom.x / TILE_SIZE);
          const expectedTy = Math.floor(pinAtTileZoom.y / TILE_SIZE);
          const offsetInsideTileX = (pinAtTileZoom.x - expectedTx * TILE_SIZE) * tileScale;
          const offsetInsideTileY = (pinAtTileZoom.y - expectedTy * TILE_SIZE) * tileScale;

          const coveringTile = geom.tiles.find(
            (t) => t.key === `map-${geom.tileZoom}-${expectedTx}-${expectedTy}`
          );
          expect(coveringTile).toBeDefined();

          // Tile left + offsetInsideTile must equal pin.x with sub-pixel precision (< 1e-6px)
          expect(coveringTile!.left + offsetInsideTileX).toBeCloseTo(pin.x, 6);
          expect(coveringTile!.top + offsetInsideTileY).toBeCloseTo(pin.y, 6);
          expect(coveringTile!.drawSize).toBeGreaterThanOrEqual(exactTileStep);
        }

        // Verify polyline vertices match projected pin coordinates identically
        const polylineCoords = geom.straightLinePoints.split(' ').map((pair) => {
          const [x, y] = pair.split(',').map(Number);
          return { x, y };
        });
        expect(polylineCoords).toHaveLength(samplePins.length);
        polylineCoords.forEach((pt, idx) => {
          expect(pt.x).toBeCloseTo(geom.projectedPins[idx].x, 1);
          expect(pt.y).toBeCloseTo(geom.projectedPins[idx].y, 1);
        });
      }
    }
  });

  it('commits single-finger pan transforms with zero pixel drift between live gesture and re-projected state', () => {
    const viewW = 375;
    const viewH = 220;
    const before = computeSynchronizedMapGeometry({
      bounds: sampleBounds,
      viewW,
      viewH,
      basemap: 'map',
      zoomOffset: 0,
      panCenter: null,
      visiblePins: samplePins,
      routeStops: samplePins,
      activeRoadRoute: null,
    });

    const dx = -84.5;
    const dy = 47.25;
    const committed = applyTransformToViewportCamera({
      startCenterPx: before.centerPx,
      startZoom: before.zoom,
      viewW,
      viewH,
      tx: dx,
      ty: dy,
      scale: 1,
      minZoom: 2,
      maxZoom: before.maxZoom,
    });

    const after = computeSynchronizedMapGeometry({
      bounds: sampleBounds,
      viewW,
      viewH,
      basemap: 'map',
      zoomOffset: committed.zoom - before.baseZoom,
      panCenter: committed.center,
      visiblePins: samplePins,
      routeStops: samplePins,
      activeRoadRoute: null,
    });

    // Every pin's post-commit position must equal its live-transformed position (x + dx, y + dy)
    before.projectedPins.forEach((pinBefore, idx) => {
      const pinAfter = after.projectedPins[idx];
      expect(pinAfter.x).toBeCloseTo(pinBefore.x + dx, 4);
      expect(pinAfter.y).toBeCloseTo(pinBefore.y + dy, 4);
    });
  });

  it('keeps two-finger pinch-zoom anchored under the finger midpoint with zero jump on commit', () => {
    const viewW = 390;
    const viewH = 520;
    const before = computeSynchronizedMapGeometry({
      bounds: sampleBounds,
      viewW,
      viewH,
      basemap: 'map',
      zoomOffset: 0,
      panCenter: null,
      visiblePins: samplePins,
      routeStops: samplePins,
      activeRoadRoute: null,
    });

    // Pinch around Banff's current screen coordinates while also panning fingers slightly
    const banffBefore = before.projectedPins[1];
    const fingerMidStart = { x: banffBefore.x, y: banffBefore.y };
    const fingerMidEnd = { x: banffBefore.x + 28, y: banffBefore.y - 19 };

    const transform = computePinchTransform({
      anchorStagePoint: fingerMidStart,
      currentMidpoint: fingerMidEnd,
      baseScale: 1,
      distanceRatio: 1.65,
      startZoom: before.zoom,
      minZoom: 2,
      maxZoom: before.maxZoom,
    });

    // During live pinch, Banff on the transformed shared stage must sit directly under fingerMidEnd
    expect(banffBefore.x * transform.scale + transform.tx).toBeCloseTo(fingerMidEnd.x, 6);
    expect(banffBefore.y * transform.scale + transform.ty).toBeCloseTo(fingerMidEnd.y, 6);

    const committed = applyTransformToViewportCamera({
      startCenterPx: before.centerPx,
      startZoom: before.zoom,
      viewW,
      viewH,
      tx: transform.tx,
      ty: transform.ty,
      scale: transform.scale,
      minZoom: 2,
      maxZoom: before.maxZoom,
    });

    const after = computeSynchronizedMapGeometry({
      bounds: sampleBounds,
      viewW,
      viewH,
      basemap: 'map',
      zoomOffset: committed.zoom - before.baseZoom,
      panCenter: committed.center,
      visiblePins: samplePins,
      routeStops: samplePins,
      activeRoadRoute: null,
    });

    // After commit, every pin must match its exact live-transformed screen coordinates (zero jump)
    before.projectedPins.forEach((pinBefore, idx) => {
      const expectedX = pinBefore.x * transform.scale + transform.tx;
      const expectedY = pinBefore.y * transform.scale + transform.ty;
      expect(after.projectedPins[idx].x).toBeCloseTo(expectedX, 4);
      expect(after.projectedPins[idx].y).toBeCloseTo(expectedY, 4);
    });

    // Specifically, Banff remains rigidly locked under fingerMidEnd after commit
    expect(after.projectedPins[1].x).toBeCloseTo(fingerMidEnd.x, 4);
    expect(after.projectedPins[1].y).toBeCloseTo(fingerMidEnd.y, 4);
  });

  it('clamps pinch zoom cleanly at basemap min and max zoom bounds without detaching the anchor', () => {
    const transform = computePinchTransform({
      anchorStagePoint: { x: 180, y: 110 },
      currentMidpoint: { x: 180, y: 110 },
      baseScale: 1,
      distanceRatio: 50, // extreme zoom-in gesture
      startZoom: 13,
      minZoom: 2,
      maxZoom: 15, // topo max zoom
    });

    // Max scale from z13 to z15 is 2^(15-13) = 4
    expect(transform.scale).toBeCloseTo(4, 6);
    expect(180 * transform.scale + transform.tx).toBeCloseTo(180, 6);
    expect(110 * transform.scale + transform.ty).toBeCloseTo(110, 6);
  });
});
