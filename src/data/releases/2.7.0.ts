import type { ChangelogRelease } from './types';

export const RELEASE: ChangelogRelease = {
  version: '2.7.0',
  date: '2026-12-06',
  title: 'Strict Receipt Scanning, Dynamic Auto Trip Detection, Maintenance History & Route Waypoints',
  summary:
    'Upgraded AI receipt and maintenance invoice scanning with strict unit/currency normalization and math cross-checks, added dynamic automatic road-trip detection, clickable Maintenance Schedule transaction history drawers, editable trip route waypoints with GPS lookup, toggleable Quick-Fill chips, and a self-indexing changelog.',
  changes: [
    {
      category: 'Improved',
      text: 'Strict Gemini Receipt & Maintenance Invoice Scanning: detects Litres vs. US Gallons and CAD vs. USD natively, normalizes cents/L to $/L, extracts loyalty pump discounts separately, verifies volume × price against total cost, and surfaces a Review Required banner on discrepancies.',
    },
    {
      category: 'Added',
      text: 'Dynamic Automatic Trip Detection in Trips & Road Logs analyzing each vehicle’s baseline km/day and highway fill-up cadence to suggest multi-stop road trips with one-click Save Trip.',
    },
    {
      category: 'Added',
      text: 'Clickable Maintenance Item History Drawer in Vehicle Report so selecting any scheduled service opens all linked past invoices, dates, odometers, and costs.',
    },
    {
      category: 'Added',
      text: 'Editable Trip Route Waypoints with reorder/delete controls and offline/online GPS coordinate lookup integrated directly into the Trip Route Maplet.',
    },
    {
      category: 'Improved',
      text: 'Quick-Fill preset chips for Accessories/Upgrades and Consumables now toggle on and off cleanly without locking or duplicating notes.',
    },
    {
      category: 'Added',
      text: 'Self-indexing Changelog & Schema/Build Index: release files in src/data/releases/ are automatically discovered and semver-sorted, D1 migrations and Git build commits are auto-indexed at build time, and unit tests verify package version and migration coverage.',
    },
  ],
};
