import type { ChangelogRelease } from './types';

export const RELEASE: ChangelogRelease = {
  version: '3.2.0',
  date: '2026-12-06',
  title: 'Atomic Batch Sync Endpoint & Modular Domain / Context Architecture',
  summary:
    'Consolidated multi-entity cloud synchronization into a single atomic POST /api/sync batch endpoint with optimistic concurrency, decomposed the 145 KB calculations engine into acyclic domain modules, and split RecordsContext into entity-scoped sub-contexts.',
  changes: [
    {
      category: 'Added',
      text: 'Added an authenticated atomic batch sync endpoint (POST /api/sync) that processes soft-deletes, parent-to-child upserts, atomic 1:1 expense/fuel_entries pairing, optimistic version conflict detection, and incremental delta pulls in one D1 batch round-trip.',
    },
    {
      category: 'Improved',
      text: 'Consolidated the client sync engine to execute Sync Now via a single POST /api/sync request (with graceful fallback to individual entity endpoints on 404/405), keeping R2 attachment uploads sequenced cleanly right after metadata commits and feeding conflicts directly into ConflictResolutionModal.',
    },
    {
      category: 'Improved',
      text: 'Decomposed calculations.ts into focused, acyclic domain modules (shared, fuel, tires, trips, maintenance, kpis) behind a 100% backward-compatible barrel export.',
    },
    {
      category: 'Improved',
      text: 'Split RecordsContext into entity-scoped sub-contexts (Expenses, Trips, Tires, Maintenance, Issues, Checklists, Attachments, and RecordsBridge) while preserving useRecords() and useApp() compatibility.',
    },
  ],
};
