import type { ChangelogRelease } from './types';

export const RELEASE: ChangelogRelease = {
  version: '3.9.0',
  date: '2026-12-14',
  title: 'Offline Sync Hardening, Trailer Distance Tracking & Security Polish',
  summary:
    'Reliability, data-integrity, security, and trailer upgrade adding bulk historical trailer mileage estimates, offline-safe same-PIN re-authentication, upload rejection quarantine, deferrable conflict resolution, full waypoint and wheel-position sync preservation, towed-distance trailer maintenance/checklist tracking, updated Gemini 2.5 Flash OCR, hardened security/CSP headers, and Node 22 CI.',
  changes: [
    {
      category: 'Added',
      text: 'Bulk historical trailer mileage estimates (`HistoricalTrailerMileageModal`) for tracking non-trip periods across trip logs, expandable Trailer Mileage History ledgers, and Tire Set mileage breakdowns.',
    },
    {
      category: 'Added',
      text: 'Deferrable conflict resolution ("Resolve Later" with a clickable Conflict badge) and explicit `Re-enter PIN` (`401`) and `Sync Error` indicator states in `SyncStatusBadge` even when `pendingCount` is zero.',
    },
    {
      category: 'Improved',
      text: 'Included cumulative trailer towed distance (`getEffectiveAssetOdometer`) in maintenance plan schedules, Dashboard upcoming alerts, Vehicle Reports, and `intervalKm` checklists (with a Towed Distance odometer input in `ChecklistRunner`).',
    },
    {
      category: 'Improved',
      text: 'Refined mobile responsive grid layouts, touch targets, and PWA update banner safe-area positioning, and removed the unused legacy `server.ts`.',
    },
    {
      category: 'Improved',
      text: 'Upgraded receipt scanning OCR to default to `gemini-2.5-flash` (overridable via `GEMINI_MODEL`) with a 20-second `AbortController` timeout (`504 UPSTREAM_TIMEOUT`), and migrated GitHub Actions CI to Node 22 (`npm ci`, `tsc`, `vitest`, and `vite build`).',
    },
    {
      category: 'Fixed',
      text: 'Preserved unsynced IndexedDB edits and queued receipts on same-household PIN re-authentication, wiping local caches only when switching to a different household.',
    },
    {
      category: 'Fixed',
      text: 'Aligned attachment size and MIME validation (15 MB photos/PDFs, 25 MB issue videos) across all entity types prior to local queueing, and quarantined permanent HTTP `400`/`413`/`415` upload rejections so one rejected file never blocks sync or delta pulls.',
    },
    {
      category: 'Fixed',
      text: 'Preserved `TripWaypoint` timestamps (`HH:MM`) and fuel-stop anchors (`anchorExpenseId`/`anchorPosition`) plus maintenance wheel `positions` (top-level and line items) across `/api/sync`, `/api/trips`, and `/api/expenses` without D1 schema changes.',
    },
    {
      category: 'Fixed',
      text: 'Enforced IP rate limiting on `X-Household-Pin` verification across all protected API routes (bypassing valid session cookies), documented `SESSION_SECRET` with startup warnings, and hardened `public/_headers` CSP (`frame-src` and `media-src` `blob:` previews with scoped map/connect origins).',
    },
  ],
};
