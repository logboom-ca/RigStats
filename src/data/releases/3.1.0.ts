import type { ChangelogRelease } from './types';

export const RELEASE: ChangelogRelease = {
  version: '3.1.0',
  date: '2026-12-06',
  title: 'Two-Level Maintenance Taxonomy & Unified Non-Fuel Categories',
  summary:
    'Replaced duplicate hardcoded expense category lists with a single source-of-truth taxonomy, separated Insurance and Operating sub-categories cleanly, and introduced a structured System → Component / Service maintenance picker across all entry and editing flows.',
  changes: [
    {
      category: 'Added',
      text: 'Introduced a two-level Maintenance taxonomy (System Category → Component / Service covering Brakes, Engine & Drivetrain, Tires & Wheels, Electrical & Battery, Suspension & Steering, Trailer Systems, HVAC & Cabin, and Body & Exterior) with searchable component selection.',
    },
    {
      category: 'Improved',
      text: 'Eliminated Insurance vs. Operating sub-category duplication by giving each top-level non-fuel category its own mutually exclusive list.',
    },
    {
      category: 'Improved',
      text: 'Consolidated category and sub-category definitions into a single shared taxonomy module used consistently across ExpenseForm, BatchEntryView, BulkEditExpensesModal, LedgerSpreadsheetEditor, and Ledger displays while remaining backward-compatible with legacy sub-category strings.',
    },
  ],
};
