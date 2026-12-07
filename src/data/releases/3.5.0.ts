import type { ChangelogRelease } from './types';

export const RELEASE: ChangelogRelease = {
  version: '3.5.0',
  date: '2026-12-07',
  title: 'Unified Wear Tracker, DIY Parts Shelf & Cross-Device Reminder Snooze',
  summary:
    'Wave 2 release introducing editable tire tread thresholds, per-rig brake and consumable wear tracking integrated with maintenance logging, a synced DIY Parts & Supplies Shelf with automatic stock deduction, and cross-device snoozing for maintenance and inspection checklist reminders.',
  changes: [
    {
      category: 'Added',
      text: 'Unified Brake & Consumable Wear Tracker (`wear_items`) inside Vehicle Reports with starter presets (Front/Rear Brake Pads in mm or %, Trailer Electric Brake Shoes), live remaining-life projections, quick check-ins, archival resets, and automatic low-wear alerts on the Dashboard.',
    },
    {
      category: 'Added',
      text: 'Inline maintenance check-ins and one-tap "Reset Wear to New" checkboxes in the Expense Form when logging Brake work or Scheduled Inspections.',
    },
    {
      category: 'Added',
      text: 'DIY Parts & Supplies Shelf (`parts_inventory`) with per-rig or universal assignment, part numbers, quick +/- stock steppers, and an optional "Use Parts from Shelf" picker on maintenance entries that deducts inventory and appends part details to notes without double-counting bulk purchase costs.',
    },
    {
      category: 'Added',
      text: 'Cross-device Reminder Snooze (`snoozed_until`) for upcoming maintenance plans and seasonal inspection checklists (+7 days, +30 days, or custom date) with a collapsible "Snoozed (N)" drawer on the Dashboard and automatic re-activation once the snooze date arrives.',
    },
    {
      category: 'Improved',
      text: 'Tires & Swaps now supports editable Starting Tread Depth, Minimum Replace Threshold, and Tread Unit (`mm` or `32nds"`) per tire set, synced across devices and reflected in wear projections and Dashboard alerts.',
    },
  ],
};
