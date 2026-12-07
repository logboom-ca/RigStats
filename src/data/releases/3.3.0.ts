import type { ChangelogRelease } from './types';

export const RELEASE: ChangelogRelease = {
  version: '3.3.0',
  date: '2026-12-06',
  title: 'Route & Modal Code Splitting + Cacheable Vendor Bundles',
  summary:
    'Optimized startup performance by keeping core views (Dashboard, Expense Ledger, Quick-Add Expense Form) eager while lazy-loading secondary views, heavy modals/editors, and below-the-fold charts alongside long-lived cacheable vendor chunks.',
  changes: [
    {
      category: 'Improved',
      text: 'Kept DashboardView, LedgerView, and QuickAddDrawer / ExpenseForm eager for instant mobile startup and zero-delay fuel logging, while keeping secondary views (Tires, Checklists, Issues, Vehicle Report, Settings, Batch Entry, Fleet, Trips) lazily loaded behind theme-matched ViewLoadingSkeleton fallbacks.',
    },
    {
      category: 'Improved',
      text: 'Converted heavy on-demand editors and drawers (LedgerSpreadsheetEditor, BulkEditExpensesModal, ReceiptReviewDrawer, ReceiptViewerModal, CsvImportWizard, ChangelogModal, ConflictResolutionModal) plus below-the-fold Dashboard Recharts analytics to React.lazy + Suspense.',
    },
    {
      category: 'Improved',
      text: 'Extracted lightweight checklist due-state helpers from the starter preset catalog and configured Vite 8 Rolldown vendor chunk groups (React, Recharts/D3, Lucide icons, TanStack Virtual, Motion, PapaParse, and Maps) so the main entry JS chunk stays at 422 kB (91.7 kB gzipped) with zero bundler warnings.',
    },
  ],
};
