import type { ChangelogRelease } from './types';

export const RELEASE: ChangelogRelease = {
  version: '3.7.0',
  date: '2026-12-07',
  title: 'Unified Trip Timeline, Drag-Drop Sorting & Two-Way Map Sync',
  summary:
    'Phase 2 Trip upgrade introducing optional 24-hour waypoint timestamps, a unified spliced Trip Timeline with drag-and-drop and Move Up/Down waypoint sorting around fixed historical fuel stops, two-way Pin ↔ Timeline selection sync, and hardened PWA deploy cache recovery.',
  changes: [
    {
      category: 'Added',
      text: 'Unified Trip Timeline merging waypoints (terracotta) and fixed fuel stops (sage) in chronological order with per-leg straight-line or active Road Route distance and drive-time badges.',
    },
    {
      category: 'Added',
      text: 'Optional 24-hour Time field on waypoints (add bar and inline editor) plus relative fuel-stop slot anchoring so waypoints can be dragged or moved cleanly between timeless historical same-day fuel records without altering expenses.',
    },
    {
      category: 'Added',
      text: 'Desktop drag-and-drop waypoint reordering with terracotta drop-indicator lines alongside accessible Move Up / Move Down buttons for mobile and keyboard users.',
    },
    {
      category: 'Improved',
      text: 'Two-way Pin ↔ Timeline selection sync: clicking a timeline stop highlights and smoothly pans the map pin into focus, and clicking any map pin highlights and reveals the matching timeline row while keeping map polylines, OSRM routing, and GPX exports aligned to the unified sequence.',
    },
    {
      category: 'Fixed',
      text: 'Added explicit no-cache headers for `/`, `/index.html`, `/sw.js`, and `/manifest.webmanifest` (keeping immutable caching on `/assets/*`) and updated chunk-load error recovery to unregister stale service workers and clear `workbox-*` caches without touching IndexedDB.',
    },
  ],
};
