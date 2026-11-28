export type ChangeCategory = 'Added' | 'Improved' | 'Fixed';

export interface ChangelogItem {
  category: ChangeCategory;
  text: string;
}

export interface ChangelogRelease {
  version: string;
  date: string;
  title: string;
  summary: string;
  changes: ChangelogItem[];
}

export const CHANGELOG_RELEASES: ChangelogRelease[] = [
  {
    version: '0.2.0',
    date: '2026-11-28',
    title: 'Multi-Household IndexedDB + Cloudflare D1/R2 & AI Receipt Scanner',
    summary:
      'Complete migration to an offline-first IndexedDB + Cloudflare D1/R2 backend with isolated Household PIN authentication, AI photo & PDF receipt scanning, and mandatory human-in-the-loop review.',
    changes: [
      {
        category: 'Added',
        text: 'Multi-household PIN authentication via SHA-256 verification (/api/auth/verify) with strict server-side household isolation and automatic local IndexedDB clearing on PIN switch.',
      },
      {
        category: 'Added',
        text: 'AI Photo & PDF Receipt Scanner (Snap Receipt camera capture + Import Photo/PDF up to 15 MB with client-side 1600px JPEG compression) powered by Gemini 2.5 Flash.',
      },
      {
        category: 'Added',
        text: 'Mandatory Review & Approve drawer so AI-extracted receipt fields and dealership PDF summaries are always verified and assigned to a vehicle before saving.',
      },
      {
        category: 'Added',
        text: 'Offline-first IndexedDB storage (vehicles, expenses, trips, receiptBlobs, pendingDeletes) with header Online/Offline + pending count indicator and manual Sync Now button.',
      },
      {
        category: 'Added',
        text: 'Isolated per-household Cloudflare R2 receipt archiving and in-ledger receipt photo/PDF viewer with download support, plus Export Backup (JSON) and Export Backup (CSV) in Settings.',
      },
      {
        category: 'Improved',
        text: 'Per-household Vehicles manager replacing hardcoded vehicle entries, plus Cloudflare Wrangler deployment kit (wrangler.toml, D1 SQL schema, and PIN hash helper).',
      },
    ],
  },
  {
    version: '0.1.0',
    date: '2026-11-26',
    title: 'Initial Beta Release — Offline-First Multi-Vehicle Operating Cost PWA',
    summary:
      'First beta release for tracking fuel economy, maintenance, insurance, and operating costs across multiple household vehicles.',
    changes: [
      {
        category: 'Added',
        text: 'Adaptive layout: thumb-friendly Quick Entry default on mobile (< 768px) and multi-column Analytics Dashboard with persistent sidebar on desktop/tablet (>= 768px).',
      },
      {
        category: 'Added',
        text: 'Offline-first Progressive Web App (PWA) with Workbox precaching, home-screen install prompt, and instant Demo / Local-Only Mode pre-loaded with 12 months of sample data.',
      },
      {
        category: 'Added',
        text: 'Accurate full-tank L/100km engine that rolls partial fill-ups into the next full tank, separates unloaded vs. towing economy, and dynamically amortizes multi-month insurance and registration coverage.',
      },
      {
        category: 'Added',
        text: 'Interactive Recharts dashboard: Fuel Economy Trend (with towing markers & vehicle overlay), Monthly Operating Costs stacked bars, Cost Breakdown donut, and Side-by-Side Vehicle Comparison table.',
      },
      {
        category: 'Added',
        text: 'Slide-over Quick Add drawer, full-width desktop Batch Keyboard Grid, Trips & Road Logs tracker, searchable/sortable Expense Ledger, and 4-step Historical CSV Import Wizard.',
      },
      {
        category: 'Added',
        text: 'Toyota Lunar Rock earth-tone design system with Warm Sandstone Light mode default, Basalt Charcoal Dark mode toggle, and Version History changelog viewer.',
      },
    ],
  },
];

export const LATEST_RELEASE = CHANGELOG_RELEASES[0];
export const APP_VERSION = LATEST_RELEASE.version;
