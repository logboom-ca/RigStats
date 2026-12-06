import type { ChangelogRelease } from './types';

export const RELEASE: ChangelogRelease = {
  version: '2.6.0',
  date: '2026-12-06',
  title: 'Fuel Anomaly Detection, Missing Odometer Estimation & Ledger Bulk Delete',
  summary:
    'Added runtime suspicious fuel transaction flagging with a Ledger Needs Review filter, automatic missing-odometer estimation across Expense Entry and CSV Import (backed by D1 migration 0007), multi-row Bulk Delete in the Ledger, and Insurance Expiry on Vehicle Report summary cards.',
  changes: [
    {
      category: 'Added',
      text: 'Dynamic Fuel Anomaly & Data-Quality Engine flagging L/100km outliers (separate towing vs. unladen medians), rolling unit-price outliers, tank-capacity overflows, and decreasing odometers with Review badges and a Needs Review Ledger filter.',
    },
    {
      category: 'Added',
      text: 'Missing Odometer Estimation (0007_odometer_estimated.sql): estimate missing fill-up odometers from neighboring verified readings and vehicle economy in Expense Entry and CSV Import, marking them as Est. and excluding estimated legs from L/100km until verified.',
    },
    {
      category: 'Added',
      text: 'Multi-row Bulk Delete inside the Expense Ledger selection bar and Batch Edit Grid with an inline confirmation banner.',
    },
    {
      category: 'Improved',
      text: 'Replaced Purchase Price on Vehicle Report summary cards with live Insurance Expiry Date status so renewal dates stay front and center.',
    },
  ],
};
