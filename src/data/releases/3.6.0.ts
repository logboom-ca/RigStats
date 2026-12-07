import type { ChangelogRelease } from './types';

export const RELEASE: ChangelogRelease = {
  version: '3.6.0',
  date: '2026-12-07',
  title: 'Interactive Trip Route Maplet, Road Routing & GPX Export',
  summary:
    'Phase 1 Trip Map upgrade adding floating zoom/pan/fit/expand map controls, layer & Map/Topo toggles, instant offline Haversine leg distances, on-demand OSRM highway routing via an authenticated backend proxy, and zero-dependency GPX 1.1 export.',
  changes: [
    {
      category: 'Added',
      text: 'Floating Trip Route Maplet navigation controls (Zoom In, Zoom Out, Fit Route reset, and Expand/Collapse modal view) with pointer drag-panning and scroll-safe inline behavior.',
    },
    {
      category: 'Added',
      text: 'Compact layer filter pills for Waypoints, Fuel Stops, and Stop Labels, plus an online Map / Topo basemap switch (OpenStreetMap and OpenTopoMap) with seamless offline SVG topographic fallback.',
    },
    {
      category: 'Added',
      text: 'Instant offline Haversine leg and total route distances alongside an on-demand "Road Route" toggle backed by an authenticated `/api/route` OSRM driving proxy with local coordinate-hash caching.',
    },
    {
      category: 'Added',
      text: 'Client-side GPX 1.1 export downloading all geocoded trip stops (`<wpt>`) and route track (`<trk>`, using road-routed geometry when active) with strict XML escaping.',
    },
    {
      category: 'Improved',
      text: 'Selected map pin detail card now displays stop metadata (date/time, odometer, fuel litres/cost) and incoming leg distance and estimated drive time.',
    },
  ],
};
