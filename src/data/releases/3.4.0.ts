import type { ChangelogRelease } from './types';

export const RELEASE: ChangelogRelease = {
  version: '3.4.0',
  date: '2026-12-07',
  title: 'Date-Ordered Trailer Mileage, Wear Projections, Canada/US Recalls & Buyer Dossier',
  summary:
    'Wave 1 zero-migration release introducing chronologically accurate trailer and trailer-tire mileage, a shared wear projection engine, a 3¢/L fuel discount toggle default, authenticated VIN decoding plus Transport Canada & NHTSA safety recall lookups, and a print-ready Buyer Service Dossier.',
  changes: [
    {
      category: 'Added',
      text: 'Date-ordered trailer mileage timeline (`buildTrailerMileageTimeline`, `getTrailerOdometerAtDate`, `getTrailerDistanceBetweenDates`) powering Fleet, Reports, and date-scoped trailer tire mileage without double-counting trip-linked fuel fill-ups.',
    },
    {
      category: 'Added',
      text: 'Shared reusable wear projection engine (`mm`, `32nds`, `%`) wired into Tires & Swaps with season-aware thresholds (4.0 mm winter / 2.5 mm all-season, AT & trailer), progress bars, wear rate per 10,000 km, and projected remaining km.',
    },
    {
      category: 'Added',
      text: 'Authenticated `/api/nhtsa` lookup proxy powering inline VIN decoding (filling only blank Year/Make/Model and engine specs) plus Canada (Transport Canada VRDB) and US (NHTSA) safety recall lookups with one-tap "Log as Issue" creation.',
    },
    {
      category: 'Added',
      text: 'Buyer-Ready Service Dossier (Print / PDF) mode inside Vehicle Reports with native `@media print` paper styling and live privacy toggles (Hide Fuel Logs, Hide Dollar Amounts, Hide Open / Internal Snags).',
    },
    {
      category: 'Improved',
      text: 'Toggling the fuel discount pill from Off to Disc next to Price / L now automatically defaults empty/zero discounts to $0.03/L and recalculates net totals live while preserving saved values when editing existing fill-ups.',
    },
  ],
};
