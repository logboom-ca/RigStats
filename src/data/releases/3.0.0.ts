import type { ChangelogRelease } from './types';

export const RELEASE: ChangelogRelease = {
  version: '3.0.0',
  date: '2026-12-06',
  title: 'Pre-Release Architectural Reset & Normalized D1 Baseline',
  summary:
    'Consolidated the Cloudflare D1 database into a single normalized snake_case baseline schema (0001_schema.sql) with strict foreign keys and composite indexes, removed the unused local Express server and duplicate npm lockfile, embedded driver attribution into signed HttpOnly session cookies, and enabled startup persistent browser storage.',
  changes: [
    {
      category: 'Improved',
      text: 'Consolidated 8 legacy D1 migrations into a single clean, normalized baseline (migrations/0001_schema.sql) with PRAGMA foreign_keys = ON, cascading/set-null foreign keys, CHECK constraints, composite delta-sync indexes, and a renamed 1:1 fuel_entries table while retaining multi-household isolation (households & household_id) and multi-driver attribution (submitted_by / uploaded_by).',
    },
    {
      category: 'Improved',
      text: 'Updated all Cloudflare Pages Functions (/api/vehicles, /api/trips, /api/expenses, /api/maintenance-plans, /api/tires, /api/checklists, /api/issues, /api/receipts, /api/auth/*) to map normalized snake_case D1 columns cleanly to TypeScript models with atomic batch upserts for expenses and fuel_entries.',
    },
    {
      category: 'Added',
      text: 'Embedded optional driverName alongside householdId inside the HMAC-SHA256 signed HttpOnly session cookie so multi-driver attribution flows automatically on authenticated writes.',
    },
    {
      category: 'Improved',
      text: 'Removed the unused Express backend (server.ts), Express/multer/tsx dependencies, and duplicate package-lock.json so RigStats runs purely on Vite + Cloudflare Pages Functions.',
    },
    {
      category: 'Improved',
      text: 'Bumped IndexedDB cache to v11 with clean watermark alignment, preserved backward compatibility for v2 JSON backups alongside new optional schema fields (initialNights, distanceKm, externalRef, checklistRunId, uploadedBy), and enabled navigator.storage.persist() on app startup.',
    },
  ],
};
