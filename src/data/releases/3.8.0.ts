import type { ChangelogRelease } from './types';

export const RELEASE: ChangelogRelease = {
  version: '3.8.0',
  date: '2026-12-07',
  title: 'Trailer Mode Expansion, Mileage Audit Ledgers & Tire/Battery Age Tracking',
  summary:
    'Major trailer and lifecycle upgrade adding asset-aware trailer maintenance & operating taxonomies with Single/Tandem Axle selectors, trailer maintenance & parts presets, expandable Trailer and Tire Set mileage audit ledgers with trip/fuel deep-linking, and zero-migration age-based life expectancy alerts for tires and batteries.',
  changes: [
    {
      category: 'Added',
      text: 'Asset-aware trailer expense taxonomy (`TRAILER_MAINTENANCE_SYSTEMS` and `TRAILER_OPERATING_SUBCATEGORIES`) branching automatically for travel vs. utility trailers across Expense Form, Split Line Items, Batch Entry, Bulk Edit, Ledger Spreadsheet, and Receipt Review, paired with a Single Axle (`Left`/`Right`/`Both`) vs. Tandem Axle (`Front`/`Rear`/`All 4`/`FL, FR, RL, RR`) position picker.',
    },
    {
      category: 'Added',
      text: 'Dedicated trailer maintenance plan packs (Core Trailer Running Gear Pack for all trailers and Travel Trailer Systems Pack for travel trailers), trailer-scoped Wear Item starter presets, and a Trailer Quick-Add Supplies strip with trailer-first category ordering on the DIY Parts Shelf.',
    },
    {
      category: 'Added',
      text: 'Expandable Trailer Mileage History audit ledger (`TrailerMileageHistoryPanel`) across Fleet, Dashboard, and Vehicle Reports showing initial odometer baseline, contributing towed trips, standalone towing fuel legs, and running towed odometer with one-click deep links into Trip detail or Expense edit (automatically excluding fuel stops inside logged trip windows to prevent double-counting).',
    },
    {
      category: 'Added',
      text: 'Expandable Tire Set Mileage Breakdown audit in Tires showing per-stint mount/dismount windows, contributing fuel/rotation entries or trailer towing legs, and cumulative stint distance.',
    },
    {
      category: 'Added',
      text: 'Age-based life expectancy tracking for both tires (10-year vehicle / 5-year trailer limit with earliest mount fallback) and batteries (customizable expected lifespan in years stored without D1 schema changes), surfacing Due Soon and Overdue alerts on the Dashboard and one-tap Reset Battery Install Date to New directly from maintenance expenses.',
    },
    {
      category: 'Improved',
      text: 'Enforced trailer-safe form behavior across all entry flows by blocking or coercing fuel logging on trailer assets, adapting trip and odometer labels to towed distance, and routing Trips view deep-links directly to selected trailer trips.',
    },
  ],
};
