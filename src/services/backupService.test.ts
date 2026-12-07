import { describe, expect, it } from 'vitest';
import {
  buildHouseholdBackupJson,
  mergeBundlesById,
  parseAndNormalizeHouseholdBackup,
  type HouseholdDataBundle,
} from './backupService';

function makeFullV2Bundle(): HouseholdDataBundle {
  return {
    vehicles: [
      {
        id: 'veh-1',
        householdId: 'hh-old',
        vehicleType: 'vehicle',
        name: '2026 Toyota Tundra',
        year: 2026,
        make: 'Toyota',
        model: 'Tundra',
        fuelType: 'Regular',
        fuelTankCapacityLitres: 122,
        color: '#87968D',
        initialOdometer: 15,
        vin: '5TFJA5DB1TX000001',
        specsJson: JSON.stringify({ schemaVersion: 1, fields: { oilWeight: '0W-20' } }),
        notes: 'Lunar Rock',
        isActive: true,
        version: 3,
        syncStatus: 'synced',
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-02-01T00:00:00.000Z',
      },
      {
        id: 'trl-1',
        householdId: 'hh-old',
        vehicleType: 'trailer',
        trailerType: 'travel',
        name: 'Geo Pro 20BHS',
        year: 2024,
        make: 'Forest River',
        model: 'Geo Pro',
        fuelType: 'Regular',
        color: '#C96F43',
        initialOdometer: 0,
        isActive: true,
        version: 1,
        syncStatus: 'synced',
        createdAt: '2026-01-02T00:00:00.000Z',
        updatedAt: '2026-01-02T00:00:00.000Z',
      },
    ],
    trips: [
      {
        id: 'trip-1',
        householdId: 'hh-old',
        vehicleId: 'veh-1',
        trailerId: 'trl-1',
        name: 'Banff Spring Loop',
        category: 'towing',
        status: 'completed',
        startDate: '2026-05-01',
        endDate: '2026-05-04',
        startOdometer: 5000,
        endOdometer: 5650,
        towing: true,
        isOffRoad: false,
        waypointsJson: JSON.stringify([{ name: 'Banff', lat: 51.1784, lng: -115.5708 }]),
        notes: 'Great weather',
        version: 2,
        syncStatus: 'synced',
        createdAt: '2026-05-01T08:00:00.000Z',
        updatedAt: '2026-05-04T19:00:00.000Z',
      },
    ],
    expenses: [
      {
        id: 'exp-fuel-1',
        householdId: 'hh-old',
        vehicleId: 'veh-1',
        tripId: 'trip-1',
        date: '2026-05-02',
        time: '14:20',
        type: 'fuel',
        odometer: 5300,
        totalCost: 138.42,
        currency: 'USD',
        originalTotalCost: 100.3,
        exchangeRateToCad: 1.38,
        vendor: 'Costco Gas',
        brand: 'Costco',
        latitude: 51.1784,
        longitude: -115.5708,
        litres: 75.7082,
        pricePerLitre: 1.828,
        pumpDiscountPerLitre: 0.05,
        originalVolume: 20,
        originalVolumeUnit: 'gal',
        fuelGrade: 'Regular',
        isFullTank: true,
        missedFillUp: false,
        towing: true,
        isOffRoad: false,
        trailerId: 'trl-1',
        notes: 'Cross-border fill',
        submittedBy: 'Michael',
        version: 2,
        syncStatus: 'synced',
        createdAt: '2026-05-02T14:20:00.000Z',
        updatedAt: '2026-05-02T14:20:00.000Z',
      },
    ],
    tireSets: [
      {
        id: 'ts-1',
        householdId: 'hh-old',
        vehicleId: 'veh-1',
        name: 'Winter Studded',
        season: 'winter',
        brand: 'Nokian',
        model: 'Hakkapeliitta LT3',
        size: '265/70R18',
        rotationIntervalKm: 10000,
        status: 'stored',
        notes: '',
        version: 1,
        syncStatus: 'synced',
        createdAt: '2026-01-10T00:00:00.000Z',
        updatedAt: '2026-01-10T00:00:00.000Z',
      },
    ],
    tireEvents: [
      {
        id: 'te-1',
        householdId: 'hh-old',
        vehicleId: 'veh-1',
        tireSetId: 'ts-1',
        eventType: 'mount',
        date: '2026-01-10',
        odometer: 500,
        notes: 'Mounted for winter',
        submittedBy: 'Michael',
        syncStatus: 'synced',
        createdAt: '2026-01-10T09:00:00.000Z',
        updatedAt: '2026-01-10T09:00:00.000Z',
      },
    ],
    maintenancePlans: [
      {
        id: 'mp-1',
        householdId: 'hh-old',
        vehicleId: 'veh-1',
        title: 'Engine Oil & Filter',
        subCategory: 'Oil & Fluids',
        intervalKm: 8000,
        intervalMonths: 6,
        triggerMode: 'distance_only',
        matchKeywords: 'oil,filter',
        notes: '0W-20 full synthetic',
        isEnabled: true,
        lastDoneOdometer: 4800,
        lastDoneDate: '2026-04-01',
        sortOrder: 0,
        version: 2,
        syncStatus: 'synced',
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-04-01T00:00:00.000Z',
      },
    ],
    vehicleIssues: [
      {
        id: 'iss-1',
        householdId: 'hh-old',
        vehicleId: 'trl-1',
        title: 'Roof sealant hairline crack',
        category: 'body_seals',
        severity: 'medium',
        status: 'open',
        reportedDate: '2026-05-03',
        symptoms: 'Small gap near front vent',
        troubleshootingNotes: 'Apply Dicor self-leveling lap sealant',
        reportedBy: 'Michael',
        version: 1,
        syncStatus: 'synced',
        createdAt: '2026-05-03T12:00:00.000Z',
        updatedAt: '2026-05-03T12:00:00.000Z',
      },
    ],
    checklistTemplates: [
      {
        id: 'ct-1',
        householdId: 'hh-old',
        title: 'Pre-Trip Tow Check',
        category: 'pre_trip',
        assetScope: 'trailer',
        itemsJson: JSON.stringify([{ id: 'i1', label: 'Breakaway cable', required: true }]),
        isPreset: true,
        version: 1,
        syncStatus: 'synced',
        createdAt: '2026-01-05T00:00:00.000Z',
        updatedAt: '2026-01-05T00:00:00.000Z',
      },
    ],
    checklistRuns: [
      {
        id: 'cr-1',
        householdId: 'hh-old',
        templateId: 'ct-1',
        vehicleId: 'trl-1',
        title: 'Pre-Trip Tow Check',
        status: 'completed',
        startedDate: '2026-05-01',
        completedDate: '2026-05-01',
        odometer: 5000,
        resultsJson: JSON.stringify([{ itemId: 'i1', status: 'pass' }]),
        notes: 'All clear',
        completedBy: 'Michael',
        version: 1,
        syncStatus: 'synced',
        createdAt: '2026-05-01T07:00:00.000Z',
        updatedAt: '2026-05-01T07:15:00.000Z',
      },
    ],
    attachments: [
      {
        id: 'att-1',
        householdId: 'hh-old',
        entityType: 'expense',
        entityId: 'exp-fuel-1',
        r2Key: 'hh-old/2026-05-02/costco-receipt.jpg',
        fileName: 'costco-receipt.jpg',
        mimeType: 'image/jpeg',
        byteSize: 245000,
        createdAt: '2026-05-02T14:21:00.000Z',
        syncStatus: 'synced',
      },
    ],
    wearItems: [],
    partsInventory: [],
  };
}

describe('backupService — v2 round-trip & legacy v1 migration', () => {
  it('round-trips a v2 household JSON backup preserving all 10 collections, fuel_details, plans, and attachments', () => {
    const original = makeFullV2Bundle();
    const json = buildHouseholdBackupJson({
      mode: 'synced',
      householdName: 'Sweet Family Garage',
      bundle: original,
      exportedAt: '2026-06-01T00:00:00.000Z',
    });

    const parsedHeader = JSON.parse(json) as { schemaVersion: number; householdName: string };
    expect(parsedHeader.schemaVersion).toBe(2);
    expect(parsedHeader.householdName).toBe('Sweet Family Garage');

    const { bundle, counts } = parseAndNormalizeHouseholdBackup(json, {
      targetHouseholdId: 'hh-new',
      targetSyncStatus: 'pending',
      driverDisplayName: 'Sarah',
      now: '2026-06-02T00:00:00.000Z',
    });

    expect(counts).toEqual({
      vehicles: 2,
      trips: 1,
      expenses: 1,
      tireSets: 1,
      tireEvents: 1,
      maintenancePlans: 1,
      vehicleIssues: 1,
      checklistTemplates: 1,
      checklistRuns: 1,
      attachments: 1,
      wearItems: 0,
      partsInventory: 0,
    });

    // Re-targeted household & syncStatus
    expect(bundle.vehicles[0].householdId).toBe('hh-new');
    expect(bundle.vehicles[0].syncStatus).toBe('pending');
    expect(bundle.vehicles[1].trailerType).toBe('travel');

    // Fuel details & FX fields preserved
    const exp = bundle.expenses[0];
    expect(exp.litres).toBeCloseTo(75.7082, 4);
    expect(exp.pricePerLitre).toBe(1.828);
    expect(exp.pumpDiscountPerLitre).toBe(0.05);
    expect(exp.originalVolume).toBe(20);
    expect(exp.originalVolumeUnit).toBe('gal');
    expect(exp.towing).toBe(true);
    expect(exp.trailerId).toBe('trl-1');
    expect(exp.currency).toBe('USD');
    expect(exp.exchangeRateToCad).toBe(1.38);

    // Maintenance plan triggerMode preserved
    expect(bundle.maintenancePlans[0].triggerMode).toBe('distance_only');
    expect(bundle.maintenancePlans[0].lastDoneOdometer).toBe(4800);

    // Polymorphic attachment preserved without duplication
    expect(bundle.attachments).toHaveLength(1);
    expect(bundle.attachments[0].r2Key).toBe('hh-old/2026-05-02/costco-receipt.jpg');
  });

  it('migrates legacy v1 flat backups preserving maintenancePlans, nested fuel_details, and converting receiptKey to polymorphic attachments', () => {
    const legacyV1Payload = {
      // No schemaVersion, no top-level attachments array
      vehicles: [
        {
          id: 'v-legacy',
          name: '2019 Tacoma',
          year: 2019,
          make: 'Toyota',
          model: 'Tacoma',
        },
      ],
      expenses: [
        {
          id: 'e-legacy-1',
          vehicleId: 'v-legacy',
          date: '2025-11-10',
          type: 'fuel',
          odometer: 84200,
          totalCost: 112.4,
          vendor: 'Chevron',
          // Legacy flat receipt fields + nested fuel_details shape
          receiptKey: 'hh-legacy/2025-11-10/chevron.pdf',
          receiptMimeType: 'application/pdf',
          fuel_details: {
            litres: 64.2,
            pricePerLitre: 1.751,
            pumpDiscountPerLitre: 0.03,
            isFullTank: true,
            towing: true,
            trailerId: 'trl-legacy',
          },
        },
        {
          id: 'e-legacy-2',
          vehicleId: 'v-legacy',
          date: '2025-11-20',
          type: 'maintenance',
          odometer: 85000,
          totalCost: 149.99,
          vendor: 'Toyota Dealer',
          maintenancePlanIds: ['plan-annual'],
          receiptKey: 'hh-legacy/2025-11-20/invoice.jpg',
        },
      ],
      maintenancePlans: [
        {
          id: 'plan-annual',
          vehicleId: 'v-legacy',
          title: 'Annual Brake Fluid Check',
          intervalMonths: 12,
          // Missing triggerMode — should infer time_only
          matchKeywords: 'brake,fluid',
          lastDoneDate: '2025-11-20',
        },
      ],
      // Pre-existing attachment matching e-legacy-2 should NOT be duplicated
      attachments: [
        {
          id: 'att-existing',
          entityType: 'expense',
          entityId: 'e-legacy-2',
          r2Key: 'hh-legacy/2025-11-20/invoice.jpg',
          fileName: 'invoice.jpg',
          mimeType: 'image/jpeg',
        },
      ],
    };

    let seq = 0;
    const { bundle, counts } = parseAndNormalizeHouseholdBackup(JSON.stringify(legacyV1Payload), {
      targetHouseholdId: 'hh-migrated',
      targetSyncStatus: 'synced',
      driverDisplayName: 'Michael',
      now: '2026-06-01T00:00:00.000Z',
      generateId: () => `gen-${++seq}`,
    });

    expect(counts.vehicles).toBe(1);
    expect(counts.expenses).toBe(2);
    expect(counts.maintenancePlans).toBe(1);
    // 1 existing + 1 migrated from e-legacy-1 (e-legacy-2 deduplicated!)
    expect(counts.attachments).toBe(2);

    // Nested fuel_details unpacked cleanly onto Expense
    const fuelExp = bundle.expenses.find((e) => e.id === 'e-legacy-1')!;
    expect(fuelExp.litres).toBe(64.2);
    expect(fuelExp.pricePerLitre).toBe(1.751);
    expect(fuelExp.pumpDiscountPerLitre).toBe(0.03);
    expect(fuelExp.towing).toBe(true);
    expect(fuelExp.trailerId).toBe('trl-legacy');

    // Maintenance plan triggerMode inferred from intervalMonths-only legacy plan
    expect(bundle.maintenancePlans[0].triggerMode).toBe('time_only');
    expect(bundle.maintenancePlans[0].matchKeywords).toBe('brake,fluid');

    // Legacy flat receiptKey migrated into polymorphic Attachment
    const migratedAtt = bundle.attachments.find((a) => a.entityId === 'e-legacy-1')!;
    expect(migratedAtt.r2Key).toBe('hh-legacy/2025-11-10/chevron.pdf');
    expect(migratedAtt.mimeType).toBe('application/pdf');
    expect(migratedAtt.fileName).toBe('chevron.pdf');
    expect(migratedAtt.householdId).toBe('hh-migrated');
  });

  it('merges bundles by id without losing existing records and rejects malformed JSON', () => {
    const b1 = makeFullV2Bundle();
    const b2: HouseholdDataBundle = {
      ...makeFullV2Bundle(),
      vehicles: [{ ...b1.vehicles[0], name: 'Updated Tundra Name' }],
      trips: [],
      expenses: [],
      tireSets: [],
      tireEvents: [],
      maintenancePlans: [],
      vehicleIssues: [],
      checklistTemplates: [],
      checklistRuns: [],
      attachments: [],
      wearItems: [],
      partsInventory: [],
    };
    const merged = mergeBundlesById(b1, b2);
    expect(merged.vehicles).toHaveLength(2);
    expect(merged.vehicles.find((v) => v.id === 'veh-1')?.name).toBe('Updated Tundra Name');
    expect(merged.vehicles.find((v) => v.id === 'trl-1')?.name).toBe('Geo Pro 20BHS');

    expect(() =>
      parseAndNormalizeHouseholdBackup('not-json{', {
        targetHouseholdId: 'hh-1',
        targetSyncStatus: 'synced',
        driverDisplayName: 'Driver',
      })
    ).toThrow(/Invalid JSON file/i);
  });
});
