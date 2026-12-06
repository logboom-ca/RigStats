import type { ChangelogRelease } from './types';

export const RELEASE: ChangelogRelease = {
  version: '2.8.0',
  date: '2026-12-06',
  title: 'Draft Fuel Receipts & Split Line-Item Receipts',
  summary:
    'Added finish-later Draft fuel-up entries that stay cleanly isolated from KPIs and L/100km chains, plus itemized Split Line Items for multi-service shop invoices and accessory receipts with per-line maintenance schedule linking and AI receipt extraction.',
  changes: [
    {
      category: 'Added',
      text: 'Draft / Finish-Later Fuel Receipts (isDraft): save incomplete pump entries with $0 or missing litres and finish them later from the Ledger or Needs Review filter, with dashed-border Draft badges and one-tap Complete Draft editing.',
    },
    {
      category: 'Improved',
      text: 'Fuel Economy & KPI Guardrails for Drafts: draft fuel records break the L/100km chain cleanly (skipping both the draft and the next fill-up until completed) and are excluded from average $/L, fill-up averages, price history, and automatic trip detection without touching missedFillUp flags.',
    },
    {
      category: 'Added',
      text: 'Split Line Items (lineItemsJson): split any Maintenance or Operating/Accessory receipt into itemized lines with descriptions, sub-categories, individual amounts, optional maintenance schedule links, auto-sum total, and live tax/unallocated reconciliation.',
    },
    {
      category: 'Improved',
      text: 'Expandable Line Items in Ledger & Maintenance History: tap the item-count pill on any split receipt in the Ledger to inspect itemized lines inline, and view per-line service costs alongside the full receipt total in the Maintenance Item History Drawer.',
    },
    {
      category: 'Improved',
      text: 'Gemini Receipt Scanner Split-Item Extraction: multi-item dealership service invoices and accessory receipts automatically detect itemized line items and pre-populate the Split Line Items editor.',
    },
    {
      category: 'Added',
      text: 'Added additive Cloudflare D1 migration 0008_expense_drafts_and_line_items.sql adding isDraft and lineItemsJson columns to expenses (synced with 0001_init.sql, IndexedDB cache, and JSON backups).',
    },
  ],
};
