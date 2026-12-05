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
    version: '2.5.0',
    date: '2026-12-05',
    title: 'Fuel Price History, Ledger Batch Edit Grid & Insurance Renewal Reminders',
    summary:
      'Added a Historical Fuel Prices Dashboard chart with period filters, a spreadsheet-style Batch Edit Grid and multi-row Bulk Edit in the Expense Ledger, insurance & registration expiry reminders for vehicles and trailers, automatic tire rotation tracking from service visits, and full Cloudflare Pages API hardening.',
    changes: [
      {
        category: 'Added',
        text: 'Insurance & Registration Expiry Reminders: set explicit Policy or Registration Expiry Dates (with quick +6 mo / +12 mo buttons) or rely on Coverage Term auto-calculation to trigger 30-day Dashboard alerts, browser popup reminders, and Ledger expiry badges across both vehicles and trailers.',
      },
      {
        category: 'Added',
        text: 'Dashboard Historical Fuel Prices chart with time period options (30D, 90D, 6M, 12M, YTD, All), optional fuel grade and fleet-wide toggles, 5-fill rolling average trendline, and latest/average/range/delta metrics.',
      },
      {
        category: 'Added',
        text: 'Expense Ledger Batch Edit Grid (modeled after Entry & Batch Logging) for row-by-row inline editing of Location/GPS (with city autocomplete and offline/online coordinate lookup), Vendor, Brand, Date/Time, Category/Grade, Odometer, Fuel Volume & Price/L, Total, Trip, Driver, Flags, Trailer, and Notes—plus multi-row checkbox Bulk Edit for shared updates.',
      },
      {
        category: 'Improved',
        text: 'Unified Tire Rotation Tracking & Service Sync: maintenance expenses matching tire rotation plans or keywords now automatically reset the mounted tire set rotation interval, sync linked rotation events without duplicates, and show the last rotation milestone beneath the progress bar.',
      },
      {
        category: 'Fixed',
        text: 'Eliminated Cloudflare Pages Error 1101 crashes across all /api/* routes (including /api/checklists) and local Express server parity by sanitizing SQLite/D1 bindings, validating payloads, and returning structured 503 schema-drift guidance that halts sync safely until migrations are applied.',
      },
    ],
  },
  {
    version: '2.4.1',
    date: '2026-12-04',
    title: 'D1 Schema Hardening & Pre-Multi-User Readiness',
    summary:
      'Resolved the duplicate 0002 migration prefix and added Tier 1 Cloudflare D1 hardening: tire event optimistic concurrency, household preferences, delta-sync indexes, checklist run attachments, and R2 object purge tracking.',
    changes: [
      {
        category: 'Fixed',
        text: 'Removed the duplicate 0002_trailer_types.sql prefix and cleaned backported columns/tables from 0001_init.sql so fresh D1 databases apply 0001 through 0006 cleanly without affecting live production history.',
      },
      {
        category: 'Added',
        text: 'Additive Cloudflare D1 migration (0006_pre_multiuser_hardening.sql) adding version conflict detection to tire_events, household-level currency/unit preferences on households, and composite (householdId, updatedAt) delta-sync indexes across all synced tables.',
      },
      {
        category: 'Improved',
        text: 'Expanded polymorphic attachments to support checklist_run records, added an indexed attachment listing query, and wired automatic R2 object purging with r2PurgedAt tracking on attachment delete.',
      },
    ],
  },
  {
    version: '2.4.0',
    date: '2026-12-04',
    title: 'Inspection Checklists & Recurring Seasonal Reports',
    summary:
      'Added recurring seasonal checklists and interactive inspection runners (Pass / Flagged / N/A with readings and notes), one-click Create Issue from flagged steps, starter presets, and printable inspection reports.',
    changes: [
      {
        category: 'Added',
        text: 'Dedicated Checklists workspace in the sidebar, an embedded Checklists tab inside Vehicle Report, and a Dashboard Seasonal & Inspection Checklists alert card with direct Start Run / Resume Run shortcuts.',
      },
      {
        category: 'Added',
        text: 'Interactive inspection runner with Pass, Flagged, and N/A toggles per step, optional measurement readings (voltage, tire PSI, torque, tread depth, antifreeze), per-item notes, and one-click Create Issue directly from any flagged step.',
      },
      {
        category: 'Added',
        text: 'Five starter presets (Fall Trailer Winterization, Spring Trailer De-Winterization & Shakedown, Pre-Trip Walkaround & Hitch Check, Battery & Charging Health Check, and Winter Vehicle Prep), custom template builder, and a Printable Inspection Report sheet.',
      },
      {
        category: 'Added',
        text: 'Additive Cloudflare D1 migration (0005_inspection_checklists.sql) adding checklist_templates and checklist_runs with /api/checklists sync, local Express server parity, IndexedDB v8 offline persistence, conflict summaries, and JSON backup export/import.',
      },
    ],
  },
  {
    version: '2.3.0',
    date: '2026-12-01',
    title: 'Vehicle & Trailer Specs & Quick-Reference Notes',
    summary:
      'Added a structured Specs & Quick-Reference Notes workspace for every motorized vehicle and trailer with one-tap part number copy, starter templates, and printable Glovebox Spec Sheets.',
    changes: [
      {
        category: 'Added',
        text: 'Vehicle & Trailer Specs & Quick-Reference Notes accessible from Fleet & Trailers cards (via quick-reference summary strips and a slide-over drawer) and a new Specs & Notes tab in Vehicle Report.',
      },
      {
        category: 'Added',
        text: 'Guided spec groups tailored to vehicles (fluids & capacities, filters & wipers, cold/towing PSI, lug torque) and trailers (wheel bearings, grease seals, brakes, hitch ball & camp systems) plus unlimited custom key-value rows and General Rig Notes.',
      },
      {
        category: 'Added',
        text: 'One-tap copy buttons for part numbers and spec values, curated starter templates (Toyota Tundra, Toyota 4Runner, Travel Trailer, Utility Trailer), and a clean Printable Glovebox Spec Sheet.',
      },
      {
        category: 'Added',
        text: 'Additive Cloudflare D1 migration (0004_vehicle_specs.sql) adding specsJson and notes to vehicles with local Express server parity, offline IndexedDB persistence, JSON backup support, and readable sync conflict summaries.',
      },
    ],
  },
  {
    version: '2.2.0',
    date: '2026-11-29',
    title: 'Vehicle & Trailer Issues Tracking & Distance-Only Maintenance Intervals',
    summary:
      'Added a dedicated Issues & Snag Tracking module for vehicles and trailers with photo/video attachments and repair invoice linking, plus distance-governed maintenance schedule trigger modes.',
    changes: [
      {
        category: 'Added',
        text: 'Vehicle & Trailer Issues / Snag Tracker accessible from the sidebar, inside Vehicle Report (Issues & Snags tab), and via a Dashboard Open Issues alert card with an inline vehicle/trailer switcher.',
      },
      {
        category: 'Added',
        text: 'Timestamped troubleshooting notes, severity & status tracking (Open, Monitoring, Parts Ordered, Resolved), manual resolution, and a 1-click Log Repair shortcut that pre-fills a maintenance entry and automatically links & closes selected issues on save.',
      },
      {
        category: 'Added',
        text: 'Issue media attachments supporting photos & PDFs (up to 15 MB) and MP4/MOV/WebM video clips (up to 25 MB) with inline video playback in the attachment lightbox, backed by R2, IndexedDB v7, JSON backup export/import, and additive D1 migration (0003_vehicle_issues.sql).',
      },
      {
        category: 'Added',
        text: 'Maintenance schedule Trigger Mode (Distance Only, Time Only, Whichever Comes First) defaulting mechanical wear services like Tire Rotation & Propeller Shaft Re-Torque to kilometre-only tracking (0002_maintenance_trigger_mode.sql).',
      },
      {
        category: 'Fixed',
        text: 'Prevented false calendar Overdue alerts on distance-only maintenance items and tightened baseline date fallbacks across Dashboard alerts and Vehicle Report.',
      },
    ],
  },
  {
    version: '2.1.0',
    date: '2026-11-29',
    title: 'Trailer Subtypes & Northern Overland Location Lookup',
    summary:
      'Added trailer category classification across Fleet, Fuel, and Trips alongside expanded Northern Yukon, NWT, and Alaska Highway place lookup with editable trip stop locations.',
    changes: [
      {
        category: 'Added',
        text: 'Trailer Type classification (Travel Trailer, Utility Trailer, Flatbed / Equipment, Boat / Marine, Cargo / Enclosed, Other) in Fleet add/edit forms, trailer cards, fuel & trip trailer selectors, JSON backups, IndexedDB v5, and Cloudflare D1 (0002_trailer_types.sql).',
      },
      {
        category: 'Added',
        text: 'Expanded offline location catalog with Dempster Highway, Yukon, NWT, and Northern BC / Alaska Highway communities (Eagle Plains, Fort McPherson, Tsiigehtchic, Inuvik, Tuktoyaktuk, Whitehorse, Watson Lake, Fort Nelson, Muncho Lake, Haines Junction, Tok, and more).',
      },
      {
        category: 'Improved',
        text: 'Widened offline coordinate-to-place matching radius to 25 km with online OpenStreetMap reverse-geocoding fallback so remote lodges, ferry landings, and outer cardlocks resolve to readable place names instead of raw coordinates.',
      },
      {
        category: 'Improved',
        text: 'Inline stop location editing and coordinate re-lookup directly from Trips fuel stop rows and the Expense form.',
      },
    ],
  },
  {
    version: '2.0.0',
    date: '2026-11-29',
    title: 'Clean-Slate Fleet Architecture, Trailers, Fuel Extensions & Route Maps',
    summary:
      'Complete v2 schema rebuild with dedicated Fleet & Trailer tracking, normalized fuel details (US gal/USD, pump discounts, missed fill-up resets, off-road segments), polymorphic multi-file R2 attachments, Trips route maplet, CSV duplicate detection, and multi-device conflict resolution.',
    changes: [
      {
        category: 'Added',
        text: 'Dedicated Fleet module managing Motorized Vehicles and Trailers (with tank capacity, cumulative total/towing/off-road mileage, and multi-file vehicle documents) plus sticky single-vehicle focus with switch confirmation.',
      },
      {
        category: 'Added',
        text: 'Expanded Fuel Logging with US Gallons & USD-to-CAD conversion, per-litre pump discounts, Missed Fill-Up economy resets, Off-Road / Gravel tracking, tank-capacity validation warnings, and consistent 3-decimal $/L formatting.',
      },
      {
        category: 'Added',
        text: 'Polymorphic multi-file R2 attachments across Expenses, Vehicles, Trips, and Tire Sets, plus an interactive Trips Route Maplet with OpenStreetMap tiles and offline SVG fallback.',
      },
      {
        category: 'Added',
        text: 'CSV duplicate detection (against existing household logs and intra-CSV rows) with side-by-side comparison and default-skip protection, plus multi-select Maintenance Plan completion on service entry.',
      },
      {
        category: 'Improved',
        text: 'Optimistic concurrency (version checks with HTTP 409 conflict resolution prompt), soft-delete tombstones across devices, persistent browser storage requests, and Dashboard Chart Switcher.',
      },
      {
        category: 'Fixed',
        text: 'Unified Dashboard Upcoming Maintenance alerts with Vehicle Report baseline calculations (including Upcoming milestones) and ensured Demo Mode always persists Maintenance Plans across all actions.',
      },
    ],
  },
  {
    version: '0.4.3',
    date: '2026-11-28',
    title: 'Vehicle Purchase Details, Accessories & Consumables, and Editable Plan Overrides',
    summary:
      'Track vehicle purchase date, price, dealer, odometer, VIN, and plate; log accessories (mats, canopies, running boards) and consumables (wiper blades, fluids, bulbs) with 1-tap presets; and edit maintenance schedules inline with custom user overrides.',
    changes: [
      {
        category: 'Added',
        text: 'Vehicle purchase & ownership records (Purchase Date, Purchase Price in CAD/USD, Purchase Odometer, Dealer/Seller, VIN, and License Plate) in Settings, Vehicle Report dossier, CSV export, and Cloudflare D1 sync.',
      },
      {
        category: 'Added',
        text: 'Dedicated Consumables maintenance category (wiper blades, washer fluid, bulbs, air filters, batteries) with interval/warranty reminders, 1-tap quick-fill presets for Accessories/Upgrades & Consumables, and a Vehicle Report Build & Consumables summary.',
      },
      {
        category: 'Added',
        text: 'Editable Maintenance Plan mode with explicit user overrides for Next Due Odometer and Next Due Date, inline interval & pause controls, and 1-click reset back to manufacturer defaults.',
      },
    ],
  },
  {
    version: '0.4.2',
    date: '2026-11-28',
    title: 'Browser Popup Maintenance Notifications',
    summary:
      'Added native browser and installed-PWA popup notifications for overdue and due-soon maintenance intervals, tire rotations, and expiring warranties with smart cooldowns.',
    changes: [
      {
        category: 'Added',
        text: 'One-click Enable Popups toggle on the Dashboard Upcoming Maintenance card plus full notification settings (Overdue/Due Soon filters, 24h/3d/7d cooldown, and Test Popup button) in Settings.',
      },
      {
        category: 'Added',
        text: 'Automatic popup delivery on app open and foreground resume with click-to-open routing straight to the matching Vehicle Report or Tires sub-module, bundling 3+ alerts cleanly.',
      },
    ],
  },
  {
    version: '0.4.1',
    date: '2026-11-28',
    title: 'PWA Install Pop-up & Automatic Update Reload',
    summary:
      'Added an automatic in-app install pop-up for mobile and desktop devices along with background update checks that automatically reload RigStats whenever a new version is deployed.',
    changes: [
      {
        category: 'Added',
        text: 'Automatic Install RigStats pop-up supporting one-tap Chromium/Android/Desktop installation and guided iOS Safari Add to Home Screen steps (with 7-day dismiss memory and persistent header/sidebar install button).',
      },
      {
        category: 'Added',
        text: 'Automatic PWA service worker update checks (on launch, foreground resume, reconnect, and every 5 minutes) with seamless auto-reload and outdated cache cleanup.',
      },
    ],
  },
  {
    version: '0.4.0',
    date: '2026-11-28',
    title: 'Vehicle Report & Manufacturer Maintenance Plans',
    summary:
      'Dedicated printable Vehicle Report combining manufacturer-recommended maintenance schedules, distance & pace projections to next oil change and services, active warranties, seasonal tire wear, and complete maintenance history.',
    changes: [
      {
        category: 'Added',
        text: 'Manufacturer Maintenance Plan presets (Toyota/Lexus Standard, Severe Towing & Winter, Ford/GM/Ram, Honda/Subaru/Mazda AWD, and EV/PHEV) plus custom per-vehicle service intervals (km and/or months).',
      },
      {
        category: 'Added',
        text: 'Automatic distance-to-next-service engine calculating remaining km, progress %, and projected due date from real driving pace (km/day) by matching logged maintenance entries, tire rotations, and manual baselines.',
      },
      {
        category: 'Added',
        text: 'Printable / PDF-ready Vehicle Report & CSV dossier export with 1-click "Log Done" service completion that records the maintenance expense and resets the interval.',
      },
      {
        category: 'Improved',
        text: 'Integrated Tires & Seasonal Swaps directly as a vehicle-specific sub-module inside Vehicle Report so maintenance plans, warranties, service history, and seasonal tire tracking stay unified per vehicle.',
      },
      {
        category: 'Added',
        text: 'Offline-first IndexedDB v3 + Cloudflare D1 (/api/maintenance-plans) sync with Dashboard alert integration for overdue and due-soon manufacturer intervals.',
      },
    ],
  },
  {
    version: '0.3.0',
    date: '2026-11-28',
    title: 'Maintenance Intervals, Warranties & Seasonal Tire Tracking',
    summary:
      'Track upcoming maintenance due odometers, service due dates, and warranty expirations alongside dedicated seasonal tire sets (All-Season & Winter) with timed changeover, rotation, and tread wear logs.',
    changes: [
      {
        category: 'Added',
        text: 'Optional Interval & Warranty Tracking fields (Next Service Due Odometer, Next Service Due Date, Warranty Expiration Date) on Maintenance entries, AI Receipt Review, CSV Import, and CSV/JSON backups.',
      },
      {
        category: 'Added',
        text: 'Upcoming Maintenance & Warranties dashboard summary card per active vehicle flagging Overdue / Expired and Due Soon items (within 1,000 km or 30 days) plus compact due/warranty badges in the Expense Ledger.',
      },
      {
        category: 'Added',
        text: 'Dedicated Seasonal Tire Tracking workspace supporting multiple sets per vehicle (All-Season, Winter, All-Terrain, Summer) with 1-click Seasonal Swap logging exact removal & reinstall date/time, odometer, corner tread depth (FL/FR/RL/RR), and rotation pattern.',
      },
      {
        category: 'Added',
        text: 'Offline-first IndexedDB v2 + Cloudflare D1 (/api/tires) sync computing lifetime km driven per tire set, current mounted stint km, rotation interval progress, and tread wear rate (mm / 10,000 km).',
      },
    ],
  },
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
