import { describe, expect, it } from 'vitest';
import type { Expense, Vehicle } from '../types';
import {
  escapeCsvCell,
  exportExpensesToCsv,
  exportTripReportToCsv,
  exportVehicleReportToCsv,
  calculateKpis,
  calculateTripStats,
} from './calculations';
import {
  autoDetectColumnMapping,
  isIgnoredComputedColumn,
  parseCsvText,
  validateCsvRows,
} from './csvImport';

const BASE_TS = '2026-01-01T12:00:00.000Z';

const testVehicle: Vehicle = {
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
  isActive: true,
  version: 1,
  createdAt: BASE_TS,
  updatedAt: BASE_TS,
  syncStatus: 'synced',
};

describe('CSV import: ignoring pre-calculated columns & duplicate detection', () => {
  it('automatically ignores derived spreadsheet columns like Distance, L/100km, MPG, and Cost/km', () => {
    const csv = [
      'Date,Odometer,Litres,Total Cost,Distance,L/100km,MPG,Cost per km,Vendor',
      '2026-02-01,1500,60,102.00,500,12.0,19.6,0.20,Costco',
    ].join('\n');

    const parsed = parseCsvText(csv, 'fuel.csv');
    expect(parsed.ignoredComputedHeaders).toEqual(['Distance', 'L/100km', 'MPG', 'Cost per km']);
    expect(isIgnoredComputedColumn('L/100km')).toBe(true);
    expect(isIgnoredComputedColumn('Distance')).toBe(true);
    expect(isIgnoredComputedColumn('Odometer')).toBe(false);

    const mapping = autoDetectColumnMapping(parsed.headers);
    expect(mapping.date).toBe('Date');
    expect(mapping.odometer).toBe('Odometer');
    expect(mapping.litres).toBe('Litres');
    expect(mapping.totalCost).toBe('Total Cost');
    expect(mapping.vendor).toBe('Vendor');
    // None of the computed columns may be auto-mapped
    const mappedValues = Object.values(mapping);
    expect(mappedValues).not.toContain('Distance');
    expect(mappedValues).not.toContain('L/100km');
    expect(mappedValues).not.toContain('MPG');
    expect(mappedValues).not.toContain('Cost per km');
  });

  it('detects both existing household duplicates and intra-CSV duplicate rows', () => {
    const existingExpense: Expense = {
      id: 'exp-existing',
      householdId: 'hh-1',
      vehicleId: testVehicle.id,
      date: '2026-02-01',
      type: 'fuel',
      odometer: 1500,
      totalCost: 102.0,
      currency: 'CAD',
      litres: 60,
      pricePerLitre: 1.7,
      isFullTank: true,
      vendor: 'Costco',
      notes: '',
      submittedBy: 'Michael',
      version: 1,
      createdAt: BASE_TS,
      updatedAt: BASE_TS,
      syncStatus: 'synced',
    };

    const csv = [
      'Date,Type,Odometer,Litres,Total Cost,Vendor',
      '2026-02-01,Fuel,1500,60,102.00,Costco', // Matches existing household expense
      '2026-02-10,Fuel,2050,65,110.50,Shell', // Fresh unique row
      '2026-02-10,Fuel,2050,65,110.50,Shell', // Intra-CSV duplicate of row #2
    ].join('\n');

    const parsed = parseCsvText(csv, 'dupes.csv');
    const mapping = autoDetectColumnMapping(parsed.headers);
    const validated = validateCsvRows(
      parsed.rows,
      mapping,
      {},
      testVehicle.id,
      'Michael',
      [existingExpense],
      [testVehicle]
    );

    expect(validated).toHaveLength(3);
    expect(validated[0].duplicateMatch?.source).toBe('existing');
    expect(validated[0].include).toBe(false);

    expect(validated[1].duplicateMatch).toBeUndefined();
    expect(validated[1].include).toBe(true);

    expect(validated[2].duplicateMatch?.source).toBe('csv');
    expect(validated[2].duplicateMatch?.csvRowIndex).toBe(2);
    expect(validated[2].include).toBe(false);
  });

  it('converts US Gallons and USD amounts during CSV validation', () => {
    const csv = [
      'Date,Type,Odometer,Gallons,Total Cost,Currency,Exchange Rate,Vendor',
      '2026-03-01,Fuel,2600,20,80.00,USD,1.40,Chevron',
    ].join('\n');

    const parsed = parseCsvText(csv, 'us-trip.csv');
    const mapping = autoDetectColumnMapping(parsed.headers);
    const validated = validateCsvRows(
      parsed.rows,
      mapping,
      {},
      testVehicle.id,
      'Michael',
      [],
      [testVehicle]
    );

    expect(validated[0].status).toBe('valid');
    expect(validated[0].draft?.originalVolumeUnit).toBe('gal');
    expect(validated[0].draft?.litres).toBeCloseTo(75.708, 3);
    expect(validated[0].draft?.currency).toBe('USD');
    expect(validated[0].draft?.originalTotalCost).toBe(80);
    expect(validated[0].draft?.totalCost).toBe(112);
  });

  it('allows blank Fuel odometers and estimates them from combined history with odometerEstimated=true', () => {
    const csv = [
      'Date,Type,Odometer,Litres,Total Cost,Vendor',
      '2026-04-01,Fuel,10000,60,102.00,Costco',
      '2026-04-06,Fuel,,40,68.00,Shell',
      '2026-04-11,Fuel,11000,60,102.00,Chevron',
    ].join('\n');

    const parsed = parseCsvText(csv, 'blank-odo.csv');
    const mapping = autoDetectColumnMapping(parsed.headers);
    const validated = validateCsvRows(
      parsed.rows,
      mapping,
      {},
      testVehicle.id,
      'Michael',
      [],
      [testVehicle]
    );

    expect(validated).toHaveLength(3);
    expect(validated[0].status).toBe('valid');
    expect(validated[1].include).toBe(true);
    expect(validated[1].status).toBe('warning');
    expect(validated[1].draft?.odometerEstimated).toBe(true);
    expect(validated[1].draft?.odometer).toBe(10_400);
    expect(validated[1].messages.some((m) => m.includes('Estimated odometer'))).toBe(true);
  });
});

describe('CSV export formula-injection neutralization', () => {
  it('prefixes cells starting with =, +, -, @, tab, or CR with a single quote', () => {
    expect(escapeCsvCell('=CMD|"/C calc"!A0')).toBe(`"'=CMD|""/C calc""!A0"`);
    expect(escapeCsvCell('+SUM(A1:A10)')).toBe(`'+SUM(A1:A10)`);
    expect(escapeCsvCell('-2+3')).toBe(`'-2+3`);
    expect(escapeCsvCell('@SUM(1+1)')).toBe(`'@SUM(1+1)`);
    expect(escapeCsvCell('\t=1+1')).toBe(`'\t=1+1`);
    expect(escapeCsvCell('\r=1+1')).toBe(`"'\r=1+1"`);
    // Genuine finite numeric coordinates remain unprefixed
    expect(escapeCsvCell(-122.7497)).toBe('-122.7497');
    expect(escapeCsvCell('Costco Wholesale')).toBe('Costco Wholesale');
  });

  it('sanitizes malicious vendor, notes, and trip names in all CSV export builders', () => {
    const dangerousExpense: Expense = {
      id: 'exp-inj',
      householdId: 'hh-1',
      vehicleId: testVehicle.id,
      date: '2026-04-01',
      type: 'maintenance',
      subCategory: 'Repairs',
      odometer: 5000,
      totalCost: 250,
      currency: 'CAD',
      vendor: '=HYPERLINK("https://evil.example","Click")',
      notes: '@SUM(A1:A5) +2-1',
      submittedBy: '+Michael',
      latitude: 49.2827,
      longitude: -123.1207,
      version: 1,
      createdAt: BASE_TS,
      updatedAt: BASE_TS,
      syncStatus: 'synced',
    };

    const ledgerCsv = exportExpensesToCsv([dangerousExpense], [testVehicle]);
    expect(ledgerCsv).toContain(`"'=HYPERLINK(""https://evil.example"",""Click"")"`);
    expect(ledgerCsv).toContain(`'@SUM(A1:A5) +2-1`);
    expect(ledgerCsv).toContain(`'+Michael`);
    expect(ledgerCsv).toContain('-123.1207');

    const trip = {
      id: 't1',
      householdId: 'hh-1',
      vehicleId: testVehicle.id,
      name: '=2+2 Trip',
      category: 'road_trip' as const,
      status: 'completed' as const,
      startDate: '2026-04-01',
      endDate: '2026-04-02',
      towing: false,
      notes: '-Dangerous note',
      version: 1,
      createdAt: BASE_TS,
      updatedAt: BASE_TS,
      syncStatus: 'synced' as const,
    };
    const tripCsv = exportTripReportToCsv(
      trip,
      calculateTripStats(trip, [dangerousExpense], testVehicle),
      [dangerousExpense],
      testVehicle
    );
    expect(tripCsv).toContain(`'=2+2 Trip`);
    expect(tripCsv).toContain(`'-Dangerous note`);

    const kpis = calculateKpis([dangerousExpense], [dangerousExpense], [testVehicle], {
      vehicleScope: 'all',
      dateRange: 'all',
      specificYear: 2026,
      categories: { fuel: true, maintenance: true, insurance: true, operating: true },
      amortizeCoverage: false,
    });
    const reportCsv = exportVehicleReportToCsv(
      { ...testVehicle, purchaseDealer: '+Sketchy Dealer' },
      5000,
      kpis,
      [],
      [dangerousExpense],
      [],
      []
    );
    expect(reportCsv).toContain(`'+Sketchy Dealer`);
  });
});
