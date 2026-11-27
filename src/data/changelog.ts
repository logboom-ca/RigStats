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
        text: 'Offline-first Progressive Web App (PWA) with Workbox precaching, home-screen install prompt, and multi-tab Firestore IndexedDB persistence.',
      },
      {
        category: 'Added',
        text: 'Shared household garage sync via persistent Firebase Authentication (Google Sign-In & Email/Password stored in IndexedDB for offline PWA launches) alongside an instant Demo / Local-Only Mode pre-loaded with 12 months of 2026 Toyota Tundra & 2012 Toyota 4Runner sample data.',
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
        text: 'Slide-over Quick Add drawer, full-width desktop Batch Keyboard Grid, searchable/sortable Expense Ledger with CSV/JSON backup export, and 4-step Historical CSV Import Wizard chunked at 450 documents per Firestore batch.',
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
