import { describe, expect, it } from 'vitest';
import { normalizeAndValidateScannedReceipt } from '../../functions/api/_receiptScan';
import {
  calculateFuelEconomySeries,
  calculateFuelPriceHistory,
  calculateKpis,
  calculateVehicleMaintenancePlanStatuses,
  clearQuickFillPresetsFromNotes,
  detectFuelAnomalies,
  detectSuggestedTripsWithMeta,
  formatElapsedSinceIsoDate,
  getMaintenanceItemMatchedTransactions,
  getMatchedLineItemsForMaintenanceItem,
  isQuickFillPresetSelected,
  toggleQuickFillPresetInNotes,
} from './calculations';
import { buildNominatimSearchUrl, searchWaypointLocation } from './geocoding';
import { areVehicleListsEqual, resolveActiveVehicle } from '../context/FleetContext';
import {
  ACCESSORY_ITEM_PRESETS,
  US_GALLON_TO_LITRES,
  type Expense,
  type MaintenancePlanItem,
  type Trip,
  type Vehicle,
} from '../types';

const BASE_TS = '2026-01-01T12:00:00.000Z';

function makeVehicle(overrides: Partial<Vehicle> = {}): Vehicle {
  return {
    id: 'veh-tundra',
    householdId: 'hh-1',
    vehicleType: 'vehicle',
    name: '2026 Tundra',
    year: 2026,
    make: 'Toyota',
    model: 'Tundra',
    fuelType: 'Regular',
    fuelTankCapacityLitres: 122,
    color: '#87968D',
    initialOdometer: 1000,
    initialOdometerDate: '2026-01-01',
    isActive: true,
    version: 1,
    createdAt: BASE_TS,
    updatedAt: BASE_TS,
    syncStatus: 'synced',
    ...overrides,
  };
}

function makeExpense(overrides: Partial<Expense> = {}): Expense {
  return {
    id: 'exp-1',
    householdId: 'hh-1',
    vehicleId: 'veh-tundra',
    date: '2026-01-10',
    type: 'fuel',
    odometer: 1500,
    totalCost: 100,
    currency: 'CAD',
    litres: 60,
    pricePerLitre: 1.667,
    isFullTank: true,
    missedFillUp: false,
    towing: false,
    isOffRoad: false,
    vendor: 'Costco',
    notes: '',
    submittedBy: 'Michael',
    version: 1,
    createdAt: BASE_TS,
    updatedAt: BASE_TS,
    syncStatus: 'synced',
    ...overrides,
  };
}

function makePlanItem(overrides: Partial<MaintenancePlanItem> = {}): MaintenancePlanItem {
  return {
    id: 'plan-air-filter',
    householdId: 'hh-1',
    vehicleId: 'veh-tundra',
    title: 'Engine Air Filter',
    subCategory: 'Scheduled Service',
    triggerMode: 'whichever_first',
    intervalKm: 24000,
    intervalMonths: 24,
    matchKeywords: 'air filter, engine air',
    notes: 'OEM paper element',
    isEnabled: true,
    sortOrder: 1,
    version: 1,
    createdAt: BASE_TS,
    updatedAt: BASE_TS,
    syncStatus: 'synced',
    ...overrides,
  };
}

describe('Feature 1: Receipt & Maintenance Invoice Scan Normalization', () => {
  it('enforces strict nulls and normalizes Canadian cents/L pricing to $/L', () => {
    const res = normalizeAndValidateScannedReceipt({
      type: 'fuel',
      date: '2026-06-14',
      time: null,
      odometer: null,
      entryCurrency: 'CAD',
      originalVolume: 65.4,
      originalVolumeUnit: 'L',
      pricePerUnit: 169.9,
      originalTotalCost: 111.11,
      vendor: 'Chevron #12',
      brand: 'Chevron',
    });

    expect(res.odometer).toBeNull();
    expect(res.time).toBeNull();
    expect(res.pumpDiscountPerLitre).toBeNull();
    expect(res.entryCurrency).toBe('CAD');
    expect(res.originalVolumeUnit).toBe('L');
    expect(res.pricePerUnit).toBe(1.699);
    expect(res.pricePerLitre).toBe(1.699);
    expect(res.needsReview).toBe(false);
    expect(res.warnings).toHaveLength(0);
  });

  it('preserves native US gallons & USD while computing litres and pricePerLitre', () => {
    const res = normalizeAndValidateScannedReceipt({
      type: 'fuel',
      date: '2026-07-04',
      entryCurrency: 'USD',
      originalVolume: 18.5,
      originalVolumeUnit: 'gal',
      pricePerUnit: 3.899,
      originalTotalCost: 72.13,
      vendor: 'Shell Bellingham WA',
    });

    expect(res.entryCurrency).toBe('USD');
    expect(res.originalVolumeUnit).toBe('gal');
    expect(res.originalVolume).toBe(18.5);
    expect(res.pricePerUnit).toBe(3.899);
    expect(res.litres).toBeCloseTo(18.5 * US_GALLON_TO_LITRES, 2);
    expect(res.pricePerLitre).toBeCloseTo(3.899 / US_GALLON_TO_LITRES, 3);
    expect(res.needsReview).toBe(false);
  });

  it('reconciles loyalty discounts (cents -> dollars) and flags math mismatches', () => {
    // 50 L @ 1.759 with -3.0 c/L discount -> net 1.729 * 50 = 86.45
    const okDiscount = normalizeAndValidateScannedReceipt({
      type: 'fuel',
      entryCurrency: 'CAD',
      originalVolume: 50,
      originalVolumeUnit: 'L',
      pricePerUnit: 175.9,
      pumpDiscountPerLitre: -3.0,
      originalTotalCost: 86.45,
    });
    expect(okDiscount.pumpDiscountPerLitre).toBe(0.03);
    expect(okDiscount.totalCostIncludesDiscount).toBe(true);
    expect(okDiscount.needsReview).toBe(false);

    // Mismatch (e.g. $12 car wash bundled on fuel receipt)
    const mismatch = normalizeAndValidateScannedReceipt({
      type: 'fuel',
      entryCurrency: 'CAD',
      originalVolume: 50,
      originalVolumeUnit: 'L',
      pricePerUnit: 1.7,
      originalTotalCost: 97.0,
    });
    expect(mismatch.needsReview).toBe(true);
    expect(mismatch.warnings.some((w) => w.includes('Receipt math mismatch'))).toBe(true);
  });

  it('flags suspicious US gallons + CAD currency pairing', () => {
    const res = normalizeAndValidateScannedReceipt({
      type: 'fuel',
      entryCurrency: 'CAD',
      originalVolume: 20,
      originalVolumeUnit: 'gal',
      pricePerUnit: 4.0,
      originalTotalCost: 80,
    });
    expect(res.needsReview).toBe(true);
    expect(res.warnings.some((w) => w.includes('US gallons with CAD'))).toBe(true);
  });

  it('extracts maintenance invoices with itemized notes and null fuel fields', () => {
    const res = normalizeAndValidateScannedReceipt({
      type: 'maintenance',
      subCategory: 'Oil Change',
      date: '2026-08-02',
      odometer: 48210,
      entryCurrency: 'CAD',
      totalCost: 149.95,
      vendor: 'OpenRoad Toyota',
      notes: '0W-20 synthetic oil change, OEM filter 90915-YZZN1, multi-point inspection',
    });
    expect(res.type).toBe('maintenance');
    expect(res.odometer).toBe(48210);
    expect(res.litres).toBeNull();
    expect(res.originalVolumeUnit).toBeNull();
    expect(res.notes).toContain('0W-20');
    expect(res.needsReview).toBe(false);
  });
});

describe('Feature 2: Dynamic Auto Trip Detection', () => {
  it('detects a clustered US road trip, computes baseline pace, and excludes linked/estimated/overlapping entries', () => {
    const truck = makeVehicle();

    // 6 normal daily-commute fill-ups (~40 km/day)
    const commuteStops: Expense[] = [
      makeExpense({ id: 'c1', date: '2023-05-01', odometer: 10000 }),
      makeExpense({ id: 'c2', date: '2023-05-11', odometer: 10400 }),
      makeExpense({ id: 'c3', date: '2023-05-21', odometer: 10800 }),
      makeExpense({ id: 'c4', date: '2023-06-01', odometer: 11240 }),
      makeExpense({ id: 'c5', date: '2023-06-11', odometer: 11640 }),
      makeExpense({ id: 'c6', date: '2023-06-21', odometer: 12040 }),
    ];

    // High-pace US road trip cluster in July 2023 (3 stops within 4 days, > 1,500 km total)
    const tripStops: Expense[] = [
      makeExpense({
        id: 't1',
        date: '2023-07-10',
        odometer: 12640,
        currency: 'USD',
        totalCost: 110,
        towing: true,
      }),
      makeExpense({
        id: 't2',
        date: '2023-07-11',
        odometer: 13200,
        currency: 'USD',
        totalCost: 105,
        towing: true,
      }),
      makeExpense({
        id: 't3',
        date: '2023-07-13',
        odometer: 13750,
        currency: 'CAD',
        totalCost: 115,
      }),
      // Estimated odometer entry that should NOT be included
      makeExpense({
        id: 'est-1',
        date: '2023-07-14',
        odometer: 14100,
        odometerEstimated: true,
      }),
    ];

    const { baselineKmPerDay, suggestions } = detectSuggestedTripsWithMeta(
      [...commuteStops, ...tripStops],
      [],
      truck
    );

    expect(baselineKmPerDay).toBeCloseTo(40, 0);
    expect(suggestions).toHaveLength(1);
    const sug = suggestions[0];
    expect(sug.suggestedName).toBe('Jul 2023 US Road Trip');
    expect(sug.hasUsd).toBe(true);
    expect(sug.hasTowing).toBe(true);
    expect(sug.expenseIds).toEqual(['t1', 't2', 't3']);
    expect(sug.startOdometer).toBe(12040);
    expect(sug.endOdometer).toBe(13750);
    expect(sug.distanceKm).toBe(1710);

    // Dismissing the suggestion removes it cleanly
    const afterDismiss = detectSuggestedTripsWithMeta([...commuteStops, ...tripStops], [], truck, {
      dismissedKeys: [sug.key],
    });
    expect(afterDismiss.suggestions).toHaveLength(0);

    // Overlapping existing trip suppresses detection
    const existingTrip: Trip = {
      id: 'trip-existing',
      householdId: 'hh-1',
      vehicleId: truck.id,
      name: 'Summer Loop',
      category: 'road_trip',
      status: 'completed',
      startDate: '2023-07-09',
      endDate: '2023-07-15',
      towing: false,
      isOffRoad: false,
      notes: '',
      version: 1,
      createdAt: BASE_TS,
      updatedAt: BASE_TS,
      syncStatus: 'synced',
    };
    const afterOverlap = detectSuggestedTripsWithMeta(
      [...commuteStops, ...tripStops],
      [existingTrip],
      truck
    );
    expect(afterOverlap.suggestions).toHaveLength(0);
  });

  it('falls back to 50 km/day baseline when fewer than 5 valid intervals exist', () => {
    const truck = makeVehicle();
    const stops = [
      makeExpense({ id: 'a1', date: '2019-08-01', odometer: 5000 }),
      makeExpense({ id: 'a2', date: '2019-08-02', odometer: 5450 }),
    ];
    const { baselineKmPerDay, suggestions } = detectSuggestedTripsWithMeta(stops, [], truck);
    expect(baselineKmPerDay).toBe(50);
    expect(suggestions).toHaveLength(1);
    expect(suggestions[0].suggestedName).toBe('Aug 2019 Road Trip');
  });
});

describe('Feature 3: Maintenance Item Transaction History & Elapsed Time', () => {
  it('matches explicit and fallback transactions newest-first and honors excluded fallback IDs consistently', () => {
    const truck = makeVehicle({ initialOdometer: 10000 });
    const planItem = makePlanItem();

    const expenses: Expense[] = [
      makeExpense({
        id: 'm-explicit',
        type: 'maintenance',
        subCategory: 'Scheduled Service',
        date: '2025-04-10',
        odometer: 22000,
        totalCost: 45,
        notes: 'Replaced OEM filter',
        maintenancePlanIds: [planItem.id],
      }),
      makeExpense({
        id: 'm-fallback',
        type: 'maintenance',
        subCategory: 'Parts/DIY',
        date: '2025-10-15',
        odometer: 30000,
        totalCost: 38,
        notes: 'Bought engine air filter at Lordco',
      }),
      makeExpense({
        id: 'm-unrelated',
        type: 'maintenance',
        subCategory: 'Brakes',
        date: '2025-11-01',
        odometer: 31000,
        totalCost: 420,
        notes: 'Rear brake pads',
      }),
    ];

    const allMatches = getMaintenanceItemMatchedTransactions(planItem, expenses);
    expect(allMatches.map((m) => [m.expense.id, m.matchKind])).toEqual([
      ['m-fallback', 'fallback'],
      ['m-explicit', 'explicit'],
    ]);

    // Excluding the mistaken fallback updates both the history list AND the plan status identically
    const excludedMap = { [planItem.id]: ['m-fallback'] };
    const filteredMatches = getMaintenanceItemMatchedTransactions(
      planItem,
      expenses,
      excludedMap[planItem.id]
    );
    expect(filteredMatches.map((m) => m.expense.id)).toEqual(['m-explicit']);

    const [status] = calculateVehicleMaintenancePlanStatuses(
      truck,
      [planItem],
      expenses,
      [],
      '2026-01-20',
      excludedMap
    );
    expect(status.lastExpenseId).toBe('m-explicit');
    expect(status.lastDoneOdometer).toBe(22000);
  });

  it('formats calendar elapsed time cleanly', () => {
    expect(formatElapsedSinceIsoDate('2026-01-20', '2026-01-20')).toBe('Today');
    expect(formatElapsedSinceIsoDate('2025-04-08', '2026-01-20')).toBe('9 months, 12 days ago');
    expect(formatElapsedSinceIsoDate('2024-11-01', '2026-01-20')).toBe('1 year, 2 months ago');
  });
});

describe('Feature 4: Route Waypoints Geocoding Helper', () => {
  it('resolves built-in offline catalog locations immediately without network', async () => {
    const results = await searchWaypointLocation('Banff, AB', undefined, { allowOnline: false });
    expect(results.length).toBeGreaterThanOrEqual(1);
    expect(results[0].label).toBe('Banff, AB');
    expect(results[0].source).toBe('catalog');
    expect(results[0].lat).toBeCloseTo(51.178, 2);
    expect(results[0].lng).toBeCloseTo(-115.571, 2);
  });

  it('builds a properly encoded Nominatim search URL with CA/US filter and soft viewbox', () => {
    const url = buildNominatimSearchUrl('Radium Hot Springs, BC', { lat: 51.1784, lng: -115.5708 });
    expect(url).toContain('https://nominatim.openstreetmap.org/search?');
    expect(url).toContain('countrycodes=ca,us');
    expect(url).toContain('q=Radium%20Hot%20Springs%2C%20BC');
    expect(url).toContain('viewbox=');
    expect(url).not.toContain('bounded=1');
  });

  it('degrades gracefully offline for unknown towns', async () => {
    const results = await searchWaypointLocation('Tiny Nonexistent Hamlet ZZ', undefined, {
      allowOnline: false,
    });
    expect(results).toEqual([]);
  });
});

describe('Feature 5: Toggleable Quick-Fill Accessory & Consumable Chips', () => {
  it('selects, deselects, and clears preset tags while preserving manual custom notes', () => {
    const presetA = ACCESSORY_ITEM_PRESETS[0]; // e.g. 'Floor Mats'
    const presetB = ACCESSORY_ITEM_PRESETS[1]; // e.g. 'Tonneau Cover'

    // Toggle ON from empty
    let notes = toggleQuickFillPresetInNotes('', presetA);
    expect(notes).toBe(presetA);
    expect(isQuickFillPresetSelected(notes, presetA)).toBe(true);

    // Add manual text + second preset
    notes = `${notes}, Installed by dealer`;
    notes = toggleQuickFillPresetInNotes(notes, presetB);
    expect(notes).toBe(`${presetA}, Installed by dealer, ${presetB}`);

    // Toggle OFF first preset cleanly without disturbing manual text or second preset
    notes = toggleQuickFillPresetInNotes(notes, presetA);
    expect(notes).toBe(`Installed by dealer, ${presetB}`);
    expect(isQuickFillPresetSelected(notes, presetA)).toBe(false);
    expect(isQuickFillPresetSelected(notes, presetB)).toBe(true);

    // Clear all selected presets while keeping manual custom notes intact
    const cleared = clearQuickFillPresetsFromNotes(notes, ACCESSORY_ITEM_PRESETS);
    expect(cleared).toBe('Installed by dealer');
  });
});

describe('Feature 6: Draft / Finish-Later Fuel Receipts (isDraft) Guardrails', () => {
  it('breaks the L/100km chain across drafts and excludes drafts from KPIs, price history, and trip detection', () => {
    const truck = makeVehicle({ initialOdometer: 10000, fuelTankCapacityLitres: 122 });
    const expenses: Expense[] = [
      makeExpense({
        id: 'f1',
        date: '2026-02-01',
        odometer: 10000,
        litres: 70,
        pricePerLitre: 1.7,
        totalCost: 119,
        isFullTank: true,
      }),
      makeExpense({
        id: 'f2',
        date: '2026-02-05',
        odometer: 10500,
        litres: 75,
        pricePerLitre: 1.72,
        totalCost: 129,
        isFullTank: true,
      }),
      // Incomplete draft saved at the pump (no litres/price/cost yet)
      makeExpense({
        id: 'f3-draft',
        date: '2026-02-10',
        odometer: 11000,
        litres: 0,
        pricePerLitre: 0,
        totalCost: 0,
        isFullTank: true,
        isDraft: true,
      }),
      // First full tank AFTER the draft — must skip L/100km because chain broke at draft
      makeExpense({
        id: 'f4-after-draft',
        date: '2026-02-15',
        odometer: 11500,
        litres: 75,
        pricePerLitre: 1.74,
        totalCost: 130.5,
        isFullTank: true,
      }),
      // Next full tank resumes valid L/100km calculation
      makeExpense({
        id: 'f5-resumed',
        date: '2026-02-20',
        odometer: 12000,
        litres: 70,
        pricePerLitre: 1.76,
        totalCost: 123.2,
        isFullTank: true,
      }),
    ];

    const series = calculateFuelEconomySeries(expenses, [truck]);
    // f2 (75L / 500km = 15.0) and f5 (70L / 500km = 14.0); f3-draft AND f4-after-draft are skipped
    expect(series.map((p) => p.expenseId)).toEqual(['f2', 'f5-resumed']);
    expect(series[0].lPer100Km).toBeCloseTo(15.0, 2);
    expect(series[1].lPer100Km).toBeCloseTo(14.0, 2);

    const kpis = calculateKpis(expenses, expenses, [truck], {
      vehicleScope: truck.id,
      dateRange: 'all',
      specificYear: 2026,
      categories: { fuel: true, maintenance: true, insurance: true, operating: true },
      amortizeCoverage: false,
    });
    expect(kpis.fillUpCount).toBe(4);
    expect(kpis.totalLitres).toBeCloseTo(290, 2);
    expect(kpis.fuelSpend).toBeCloseTo(119 + 129 + 130.5 + 123.2, 2);
    expect(kpis.avgEffectivePricePerLitre).toBeGreaterThan(1.65);

    const priceHistory = calculateFuelPriceHistory(expenses, [truck], { period: 'all' });
    expect(priceHistory.points.map((p) => p.expenseId)).not.toContain('f3-draft');
    expect(priceHistory.points).toHaveLength(4);

    // Anomalies surface draft_receipt warning without false zero_volume or price_low errors
    const anomalies = detectFuelAnomalies(expenses, [truck]);
    const draftFlags = anomalies.get('f3-draft') || [];
    expect(draftFlags.map((f) => f.code)).toEqual(['draft_receipt']);
    expect(draftFlags[0].severity).toBe('warning');

    // Trip detection ignores draft stops
    const draftTripRun = [
      makeExpense({ id: 'd1', date: '2026-03-01', odometer: 20000, isDraft: true, litres: 0, totalCost: 0 }),
      makeExpense({ id: 'd2', date: '2026-03-02', odometer: 20500, isDraft: true, litres: 0, totalCost: 0 }),
    ];
    const tripDetection = detectSuggestedTripsWithMeta(draftTripRun, [], truck);
    expect(tripDetection.suggestions).toHaveLength(0);
  });
});

describe('Feature 7: Split Line Items & Multi-Item Receipt Scanner', () => {
  it('matches split maintenance line items explicitly and computes item-specific cost', () => {
    const planAir = makePlanItem({ id: 'plan-air-filter', title: 'Engine Air Filter' });
    const planOil = makePlanItem({
      id: 'plan-oil',
      title: 'Engine Oil & Filter',
      subCategory: 'Oil Change',
      matchKeywords: 'oil change, synthetic oil',
    });

    const multiServiceInvoice = makeExpense({
      id: 'exp-shop-1',
      type: 'maintenance',
      subCategory: 'Scheduled Service',
      date: '2026-05-12',
      odometer: 32000,
      totalCost: 235.2,
      vendor: 'Toyota Service',
      notes: '32,000 km service + air filter',
      maintenancePlanIds: ['plan-oil'],
      lineItems: [
        {
          id: 'li-1',
          label: '0W-20 Synthetic Oil & Filter Change',
          subCategory: 'Oil Change',
          amount: 145,
          maintenancePlanId: 'plan-oil',
        },
        {
          id: 'li-2',
          label: 'Engine Air Filter Replacement',
          subCategory: 'Consumables',
          amount: 65,
          maintenancePlanId: 'plan-air-filter',
        },
      ],
    });

    // Even when maintenancePlanIds only listed plan-oil, lineItems[].maintenancePlanId matches explicitly
    const airMatches = getMaintenanceItemMatchedTransactions(planAir, [multiServiceInvoice]);
    expect(airMatches).toHaveLength(1);
    expect(airMatches[0].matchKind).toBe('explicit');

    const matchedAirLine = getMatchedLineItemsForMaintenanceItem(multiServiceInvoice, planAir);
    expect(matchedAirLine).not.toBeNull();
    expect(matchedAirLine?.matchedAmount).toBe(65);
    expect(matchedAirLine?.lineItems[0].label).toBe('Engine Air Filter Replacement');

    const matchedOilLine = getMatchedLineItemsForMaintenanceItem(multiServiceInvoice, planOil);
    expect(matchedOilLine?.matchedAmount).toBe(145);
  });

  it('extracts and sanitizes lineItems on multi-item maintenance/operating scans and ignores them on fuel scans', () => {
    const accessoryScan = normalizeAndValidateScannedReceipt({
      date: '2026-06-01',
      type: 'operating',
      subCategory: 'Accessories/Upgrades',
      entryCurrency: 'CAD',
      originalTotalCost: 918.4,
      vendor: 'Toyota Parts Dept',
      lineItems: [
        { label: 'Predator Running Boards', amount: 580, subCategory: 'Accessories/Upgrades' },
        { label: 'All-Weather Floor Mats', amount: 240, subCategory: 'Accessories/Upgrades' },
        { label: '', amount: 50 }, // invalid empty label dropped
        { label: 'Negative junk', amount: -10 }, // negative amount dropped
      ],
    });
    expect(accessoryScan.lineItems).toEqual([
      { label: 'Predator Running Boards', amount: 580, subCategory: 'Accessories/Upgrades' },
      { label: 'All-Weather Floor Mats', amount: 240, subCategory: 'Accessories/Upgrades' },
    ]);

    const fuelScan = normalizeAndValidateScannedReceipt({
      date: '2026-06-02',
      type: 'fuel',
      entryCurrency: 'CAD',
      originalVolume: 50,
      originalVolumeUnit: 'L',
      pricePerUnit: 1.7,
      originalTotalCost: 85,
      lineItems: [{ label: 'Unleaded 87', amount: 85 }],
    });
    expect(fuelScan.lineItems).toBeNull();
  });
});

describe('Trailer Selection Preservation Across Hydration & Sync', () => {
  it('preserves a selected trailer asset in resolveActiveVehicle and detects unchanged vehicle lists', () => {
    const truck = makeVehicle({ id: 'veh-4runner', name: '2012 Toyota 4Runner', vehicleType: 'vehicle' });
    const trailer = makeVehicle({
      id: 'veh-escape-17b',
      name: '2009 Escape 17B',
      vehicleType: 'trailer',
      trailerType: 'travel',
    });
    const vehicles = [truck, trailer];
    const motorized = [truck];

    // If a trailer is currently selected and still exists in vehicles, do not fall back to motorized[0]
    expect(resolveActiveVehicle(vehicles, motorized, trailer.id)?.id).toBe(trailer.id);
    // If a motorized vehicle is selected, preserve it
    expect(resolveActiveVehicle(vehicles, motorized, truck.id)?.id).toBe(truck.id);
    // If the selected ID no longer exists (deleted), fall back to the first active motorized vehicle
    expect(resolveActiveVehicle(vehicles, motorized, 'deleted-id')?.id).toBe(truck.id);

    // Identical snapshots from refreshFromIndexedDb / background sync compare equal to avoid churn
    const clonedVehicles = vehicles.map((v) => ({ ...v }));
    expect(areVehicleListsEqual(vehicles, clonedVehicles)).toBe(true);

    // Real vehicle mutations are detected immediately
    const mutatedVehicles = [truck, { ...trailer, name: '2009 Escape 17B Updated', updatedAt: '2026-07-01T00:00:00.000Z' }];
    expect(areVehicleListsEqual(vehicles, mutatedVehicles)).toBe(false);
  });
});


