import { describe, expect, it } from 'vitest';
import {
  appendWearReadingToJson,
  calculateAgeExpectancyStatus,
  calculateBatteryAgeStatus,
  calculateWearItemProjection,
  formatBatteryPositionMetadata,
  inferDefaultBatteryLifespanYears,
  isBatteryWearItem,
  parseBatteryPositionMetadata,
  parseWearReadings,
  serializeWearReadings,
} from './wear';
import { calculateTireAgeStatus, calculateTireSetStats } from './tires';
import { appendPartsUsedToNotes, applyPartInventoryDeductions } from './parts';
import {
  calculateUpcomingMaintenanceAlerts,
  calculateVehicleMaintenancePlanStatuses,
  computeSnoozeUntilDate,
  isReminderSnoozed,
} from './maintenance';
import { calculateChecklistDueItems } from '../data/checklistDue';
import type {
  ChecklistTemplate,
  Expense,
  MaintenancePlanItem,
  PartInventoryItem,
  TireEvent,
  TireSet,
  Trip,
  Vehicle,
  WearItem,
} from '../types';

const nowIso = '2026-06-01T12:00:00.000Z';

function makeVehicle(overrides: Partial<Vehicle> = {}): Vehicle {
  return {
    id: 'veh-1',
    name: '2024 Tacoma',
    year: 2024,
    make: 'Toyota',
    model: 'Tacoma',
    vehicleType: 'vehicle',
    fuelType: 'Regular',
    initialOdometer: 10000,
    color: '#87968D',
    isActive: true,
    syncStatus: 'synced',
    createdAt: nowIso,
    updatedAt: nowIso,
    ...overrides,
  };
}

function makeTrailer(overrides: Partial<Vehicle> = {}): Vehicle {
  return {
    id: 'trl-1',
    name: 'Escape 17B',
    year: 2009,
    make: 'Escape',
    model: '17B',
    vehicleType: 'trailer',
    trailerType: 'travel',
    fuelType: 'Regular',
    initialOdometer: 2000,
    initialOdometerDate: '2025-01-01',
    color: '#C96F43',
    isActive: true,
    syncStatus: 'synced',
    createdAt: nowIso,
    updatedAt: nowIso,
    ...overrides,
  };
}

describe('Wave 2: Unified Brake & Consumable Wear Tracker', () => {
  it('appends chronological wear readings and links expenseId cleanly', () => {
    const first = appendWearReadingToJson('[]', {
      date: '2026-03-01',
      odometer: 25000,
      value: 8.5,
      expenseId: 'exp-2',
    });
    const second = appendWearReadingToJson(first, {
      date: '2025-10-01',
      odometer: 15000,
      value: 10.5,
      expenseId: 'exp-1',
    });
    const parsed = parseWearReadings(second);
    expect(parsed).toHaveLength(2);
    expect(parsed[0]).toMatchObject({ date: '2025-10-01', odometer: 15000, value: 10.5, expenseId: 'exp-1' });
    expect(parsed[1]).toMatchObject({ date: '2026-03-01', odometer: 25000, value: 8.5, expenseId: 'exp-2' });
  });

  it('projects front brake pad wear rate, usable life %, and low/replace status', () => {
    const vehicle = makeVehicle();
    const item: WearItem = {
      id: 'wear-front-pads',
      vehicleId: vehicle.id,
      name: 'Front Brake Pads',
      category: 'brakes',
      position: 'Front',
      unit: 'mm',
      startingValue: 12,
      minThreshold: 3,
      installedDate: '2025-01-01',
      installedOdometer: 10000,
      readingsJson: serializeWearReadings([
        { date: '2025-09-01', odometer: 25000, value: 7.5 },
        { date: '2026-04-01', odometer: 35000, value: 4.5 },
      ]),
      isActive: true,
      syncStatus: 'synced',
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    const { projection } = calculateWearItemProjection(item, { vehicle });
    // Started at 12 mm (10k km), now 4.5 mm (35k km) => 7.5 mm worn over 25k km = 3.0 mm / 10k km
    // Remaining usable = 4.5 - 3 = 1.5 mm => 1.5 / 9 = 17% (<= 20% -> 'low'), projected remaining = 5,000 km
    expect(projection.currentValue).toBe(4.5);
    expect(projection.usableLifeRemainingPct).toBe(17);
    expect(projection.wearRatePer10kKm).toBe(3);
    expect(projection.projectedRemainingKm).toBe(5000);
    expect(projection.status).toBe('low');
  });

  it('resolves trailer electric brake shoe mileage chronologically from towing trips when odometer is 0', () => {
    const trailer = makeTrailer({ initialOdometer: 2000, initialOdometerDate: '2025-01-01' });
    const trips: Trip[] = [
      {
        id: 'trip-1',
        vehicleId: 'veh-1',
        trailerId: trailer.id,
        name: 'Rockies Loop',
        category: 'towing',
        startDate: '2025-06-01',
        endDate: '2025-06-15',
        startOdometer: 10000,
        endOdometer: 13000,
        distanceKm: 3000,
        status: 'completed',
        notes: '',
        syncStatus: 'synced',
        createdAt: nowIso,
        updatedAt: nowIso,
      },
    ];

    const shoes: WearItem = {
      id: 'wear-trailer-shoes',
      vehicleId: trailer.id,
      name: 'Electric Brake Shoes',
      category: 'trailer_brakes',
      position: 'All',
      unit: 'mm',
      startingValue: 5.5,
      minThreshold: 1.5,
      installedDate: '2025-02-01',
      readingsJson: serializeWearReadings([
        { date: '2025-07-01', odometer: 0, value: 4.5 },
      ]),
      isActive: true,
      syncStatus: 'synced',
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    const { projection } = calculateWearItemProjection(shoes, {
      vehicle: trailer,
      trips,
      expenses: [],
    });
    // Baseline at 2025-02-01 = 2,000 km; reading at 2025-07-01 = 2,000 + 3,000 = 5,000 km (span 3,000 km >= 1,000 km)
    expect(projection.spanKm).toBe(3000);
    expect(projection.hasEnoughData).toBe(true);
    expect(projection.projectedRemainingKm).toBe(9000); // 3.0 mm left / (1.0 mm / 3000 km)
    expect(projection.status).toBe('ok');
  });

  it('honors user-defined tire set startingTreadDepth, minTreadDepth, and 32nds unit', () => {
    const tireSet: TireSet = {
      id: 'ts-1',
      vehicleId: 'veh-1',
      name: 'KO2 All-Terrain',
      season: 'all_terrain',
      brand: 'BFGoodrich',
      model: 'KO2',
      size: '265/70R17',
      rotationIntervalKm: 10000,
      startingTreadDepth: 15,
      minTreadDepth: 4,
      treadUnit: '32nds',
      installedDate: '2025-01-01',
      installedOdometer: 10000,
      status: 'mounted',
      notes: '',
      syncStatus: 'synced',
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    const events: TireEvent[] = [
      {
        id: 'te-1',
        vehicleId: 'veh-1',
        tireSetId: 'ts-1',
        eventType: 'inspect',
        date: '2026-01-01',
        odometer: 40000,
        treadDepthFL: 5,
        treadDepthFR: 5,
        treadDepthRL: 6,
        treadDepthRR: 6,
        notes: '',
        submittedBy: 'Driver',
        syncStatus: 'synced',
        createdAt: nowIso,
        updatedAt: nowIso,
      },
    ];

    const stats = calculateTireSetStats(tireSet, events, 42000);
    expect(stats.wearProjection?.unit).toBe('32nds');
    expect(stats.wearProjection?.startingValue).toBe(15);
    expect(stats.wearProjection?.minThreshold).toBe(4);
    expect(stats.wearProjection?.currentValue).toBe(5.5);
    // (5.5 - 4) / (15 - 4) = 1.5 / 11 = 14% -> low
    expect(stats.wearProjection?.usableLifeRemainingPct).toBe(14);
    expect(stats.wearProjection?.status).toBe('low');
  });
});

describe('Wave 2: DIY Parts Shelf Deduction', () => {
  it('deducts stock, clamps quantityOnHand at 0, and formats notes without mutating costs', () => {
    const parts: PartInventoryItem[] = [
      {
        id: 'part-filter',
        vehicleId: 'veh-1',
        name: 'OEM Oil Filter',
        partNumber: '90915-YZZD3',
        category: 'filters',
        quantityOnHand: 2,
        unitCost: 12.5,
        currency: 'CAD',
        vendor: 'Toyota',
        notes: '',
        syncStatus: 'synced',
        createdAt: nowIso,
        updatedAt: nowIso,
      },
      {
        id: 'part-washer',
        name: 'Crush Washer',
        partNumber: '90430-12031',
        category: 'hardware',
        quantityOnHand: 1,
        unitCost: 1.25,
        currency: 'CAD',
        vendor: 'Toyota',
        notes: '',
        syncStatus: 'synced',
        createdAt: nowIso,
        updatedAt: nowIso,
      },
    ];

    const outcome = applyPartInventoryDeductions(
      parts,
      [
        { partId: 'part-filter', quantity: 1 },
        { partId: 'part-washer', quantity: 5 }, // exceeds stock -> clamps to 0
      ],
      { now: '2026-06-02T00:00:00.000Z', syncStatus: 'pending' }
    );

    expect(outcome.changedParts).toHaveLength(2);
    expect(outcome.updatedParts.find((p) => p.id === 'part-filter')?.quantityOnHand).toBe(1);
    expect(outcome.updatedParts.find((p) => p.id === 'part-washer')?.quantityOnHand).toBe(0);
    expect(outcome.summaryLines).toEqual([
      '1× OEM Oil Filter (90915-YZZD3)',
      '1× Crush Washer (90430-12031)',
    ]);

    const mergedNotes = appendPartsUsedToNotes('DIY 8,000 km oil change', outcome.summaryLines);
    expect(mergedNotes).toBe(
      'DIY 8,000 km oil change\nParts used from shelf: 1× OEM Oil Filter (90915-YZZD3), 1× Crush Washer (90430-12031)'
    );
  });
});

describe('Wave 2: Dashboard Wear Alerts & Cross-Device Reminder Snooze', () => {
  it('evaluates snooze active state and automatic expiry once today >= snoozedUntil', () => {
    expect(isReminderSnoozed('2026-06-10', '2026-06-05')).toBe(true);
    expect(isReminderSnoozed('2026-06-10', '2026-06-10')).toBe(false);
    expect(isReminderSnoozed('2026-06-10', '2026-06-11')).toBe(false);
    expect(isReminderSnoozed(null, '2026-06-05')).toBe(false);
    expect(computeSnoozeUntilDate('2026-06-01', 7)).toBe('2026-06-08');
    expect(computeSnoozeUntilDate('2026-06-01', 30)).toBe('2026-07-01');
  });

  it('filters snoozed maintenance plans by default, restores them after expiry, and surfaces low wear alerts', () => {
    const vehicle = makeVehicle({ initialOdometer: 10000 });
    const expenses: Expense[] = [
      {
        id: 'exp-odo',
        vehicleId: vehicle.id,
        date: '2026-06-01',
        type: 'fuel',
        odometer: 20500,
        totalCost: 90,
        currency: 'CAD',
        litres: 55,
        vendor: 'Shell',
        notes: '',
        submittedBy: 'Driver',
        syncStatus: 'synced',
        createdAt: nowIso,
        updatedAt: nowIso,
      },
    ];
    const plan: MaintenancePlanItem = {
      id: 'plan-oil',
      vehicleId: vehicle.id,
      title: 'Engine Oil & Filter',
      subCategory: 'Oil Change',
      intervalKm: 8000,
      lastDoneOdometer: 12000,
      lastDoneDate: '2026-01-01',
      matchKeywords: 'oil',
      notes: '',
      isEnabled: true,
      sortOrder: 0,
      snoozedUntil: '2026-06-15',
      syncStatus: 'synced',
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    const wornBrakes: WearItem = {
      id: 'wear-rear',
      vehicleId: vehicle.id,
      name: 'Rear Brake Pads',
      category: 'brakes',
      position: 'Rear',
      unit: 'mm',
      startingValue: 10,
      minThreshold: 3,
      installedDate: '2025-01-01',
      installedOdometer: 10000,
      readingsJson: serializeWearReadings([{ date: '2026-06-01', odometer: 20500, value: 2.8 }]),
      isActive: true,
      syncStatus: 'synced',
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    // Before snooze expiry (2026-06-05): plan is hidden by default, worn brake item is emitted as overdue
    const activeBeforeExpiry = calculateUpcomingMaintenanceAlerts(
      [vehicle],
      expenses,
      [],
      [],
      'all',
      '2026-06-05',
      [plan],
      [wornBrakes],
      []
    );
    expect(activeBeforeExpiry.some((a) => a.planItemId === plan.id)).toBe(false);
    const wearAlert = activeBeforeExpiry.find((a) => a.source === 'wear_item');
    expect(wearAlert).toBeDefined();
    expect(wearAlert?.status).toBe('overdue');
    expect(wearAlert?.wearItemId).toBe(wornBrakes.id);

    // With includeSnoozed: plan is returned with snoozedUntil intact for the Snoozed drawer
    const withSnoozed = calculateUpcomingMaintenanceAlerts(
      [vehicle],
      expenses,
      [],
      [],
      'all',
      '2026-06-05',
      [plan],
      [wornBrakes],
      [],
      { includeSnoozed: true }
    );
    expect(withSnoozed.find((a) => a.planItemId === plan.id)?.snoozedUntil).toBe('2026-06-15');

    // On/after snooze expiry (2026-06-15): plan resurfaces automatically
    const afterExpiry = calculateUpcomingMaintenanceAlerts(
      [vehicle],
      expenses,
      [],
      [],
      'all',
      '2026-06-15',
      [plan],
      [],
      []
    );
    expect(afterExpiry.some((a) => a.planItemId === plan.id)).toBe(true);
  });

  it('marks snoozed checklist templates as isSnoozed until expiry date', () => {
    const vehicle = makeVehicle();
    const template: ChecklistTemplate = {
      id: 'chk-spring',
      title: 'Spring Prep',
      category: 'seasonal',
      assetScope: 'vehicle',
      dueMonth: 5,
      itemsJson: '[]',
      isPreset: false,
      snoozedUntil: '2026-06-20',
      syncStatus: 'synced',
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    const beforeExpiry = calculateChecklistDueItems([template], [], [vehicle], [], [], '2026-06-05');
    expect(beforeExpiry[0]?.isSnoozed).toBe(true);
    expect(beforeExpiry[0]?.snoozedUntil).toBe('2026-06-20');

    const afterExpiry = calculateChecklistDueItems([template], [], [vehicle], [], [], '2026-06-20');
    expect(afterExpiry[0]?.isSnoozed).toBe(false);
  });
});

describe('Age-Based Life Expectancy (Tires & Batteries)', () => {
  it('encodes and parses battery expected lifespan metadata inside existing position field cleanly', () => {
    const formatted = formatBatteryPositionMetadata('Engine Bay', 5);
    expect(formatted).toBe('Engine Bay · 5 yr');
    expect(parseBatteryPositionMetadata(formatted)).toEqual({
      location: 'Engine Bay',
      expectedLifespanYears: 5,
    });
    expect(parseBatteryPositionMetadata('Tongue Box · 3 yr')).toEqual({
      location: 'Tongue Box',
      expectedLifespanYears: 3,
    });
    expect(inferDefaultBatteryLifespanYears('12V Starter Battery')).toBe(5);
    expect(inferDefaultBatteryLifespanYears('Breakaway Battery')).toBe(3);
    expect(inferDefaultBatteryLifespanYears('LiFePO4 House Bank')).toBe(10);
    expect(inferDefaultBatteryLifespanYears('AGM House Battery')).toBe(5);
  });

  it('evaluates battery age status (ok, low within 6 months, replace past expiry) without D1 schema changes', () => {
    const vehicle = makeVehicle();
    const okStatus = calculateAgeExpectancyStatus('2024-06-01', 5, '2026-06-01');
    expect(okStatus?.status).toBe('ok');
    expect(okStatus?.replaceByDate).toBe('2029-06-01');

    const lowBattery: WearItem = {
      id: 'bat-starter',
      vehicleId: vehicle.id,
      name: '12V Starter Battery',
      category: 'battery',
      position: formatBatteryPositionMetadata('Engine Bay', 5),
      unit: '%',
      startingValue: 100,
      minThreshold: 20,
      installedDate: '2021-09-01', // replaceBy 2026-09-01 => 3 months left on 2026-06-01 -> 'low'
      readingsJson: '[]',
      isActive: true,
      syncStatus: 'synced',
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    expect(isBatteryWearItem(lowBattery)).toBe(true);
    const lowAge = calculateBatteryAgeStatus(lowBattery, '2026-06-01');
    expect(lowAge?.status).toBe('low');
    expect(lowAge?.maxAgeYears).toBe(5);
    expect(lowAge?.replaceByDate).toBe('2026-09-01');

    const expiredBattery: WearItem = {
      ...lowBattery,
      id: 'bat-expired',
      installedDate: '2020-01-01', // replaceBy 2025-01-01 => past expiry
    };
    const expiredAge = calculateBatteryAgeStatus(expiredBattery, '2026-06-01');
    expect(expiredAge?.status).toBe('replace');

    // Surfaces in calculateUpcomingMaintenanceAlerts alongside mounted tire age alerts
    const trailer = makeTrailer();
    const agedTrailerTires: TireSet = {
      id: 'ts-trl-aged',
      vehicleId: trailer.id,
      name: 'Goodyear Endurance ST',
      season: 'all_season',
      brand: 'Goodyear',
      model: 'Endurance',
      size: 'ST205/75R14',
      rotationIntervalKm: 10000,
      installedDate: '2021-01-15', // > 5 years old on 2026-06-01 -> 'replace'
      status: 'mounted',
      notes: '',
      syncStatus: 'synced',
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    const trailerTireAge = calculateTireAgeStatus(agedTrailerTires, [], trailer, '2026-06-01');
    expect(trailerTireAge?.maxAgeYears).toBe(5);
    expect(trailerTireAge?.status).toBe('replace');

    const alerts = calculateUpcomingMaintenanceAlerts(
      [vehicle, trailer],
      [],
      [agedTrailerTires],
      [],
      'all',
      '2026-06-01',
      [],
      [lowBattery, expiredBattery],
      []
    );

    const tireAgeAlert = alerts.find((a) => a.source === 'tire_age');
    expect(tireAgeAlert).toBeDefined();
    expect(tireAgeAlert?.status).toBe('overdue');
    expect(tireAgeAlert?.vehicleId).toBe(trailer.id);

    const lowBatAlert = alerts.find((a) => a.id === `wear-item:${lowBattery.id}`);
    expect(lowBatAlert?.status).toBe('due_soon');

    const expBatAlert = alerts.find((a) => a.id === `wear-item:${expiredBattery.id}`);
    expect(expBatAlert?.status).toBe('overdue');
  });

  it('includes trailer towed trip distance in maintenance plan statuses, scoped alerts, and checklist intervalKm checks', () => {
    const towTruck = makeVehicle({ id: 'truck-1', initialOdometer: 20000 });
    const trailer = makeTrailer({
      id: 'trl-1',
      initialOdometer: 1000,
    });
    const towingTrips: Trip[] = [
      {
        id: 'trip-1',
        vehicleId: towTruck.id,
        trailerId: trailer.id,
        name: 'Banff Haul',
        category: 'towing',
        status: 'completed',
        startDate: '2026-04-01',
        endDate: '2026-04-05',
        startOdometer: 20000,
        endOdometer: 24200,
        distanceKm: 4200,
        towing: true,
        isOffRoad: false,
        notes: '',
        syncStatus: 'synced',
        createdAt: nowIso,
        updatedAt: nowIso,
      },
      {
        id: 'trip-2',
        vehicleId: towTruck.id,
        trailerId: trailer.id,
        name: 'Okanagan Loop',
        category: 'towing',
        status: 'completed',
        startDate: '2026-05-01',
        endDate: '2026-05-03',
        distanceKm: 1300,
        towing: true,
        isOffRoad: false,
        notes: '',
        syncStatus: 'synced',
        createdAt: nowIso,
        updatedAt: nowIso,
      },
    ];

    const trailerPlan: MaintenancePlanItem = {
      id: 'plan-trl-bearings',
      vehicleId: trailer.id,
      title: 'Wheel Bearing Repack',
      subCategory: 'Brakes & Hubs · Wheel Bearings',
      matchKeywords: 'bearing',
      triggerMode: 'distance_only',
      intervalKm: 5000,
      lastDoneOdometer: 1000,
      sortOrder: 1,
      isEnabled: true,
      notes: '',
      syncStatus: 'synced',
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    const [planStatus] = calculateVehicleMaintenancePlanStatuses(
      trailer,
      [trailerPlan],
      [],
      [],
      '2026-06-01',
      undefined,
      { trips: towingTrips, vehicles: [towTruck, trailer] }
    );
    expect(planStatus.nextDueOdometer).toBe(6000);
    expect(planStatus.kmRemaining).toBe(-500);
    expect(planStatus.status).toBe('overdue');

    // Scoped `[trailer]` alerts still calculate towed distance when allVehicles is supplied
    const scopedAlerts = calculateUpcomingMaintenanceAlerts(
      [trailer],
      [],
      [],
      [],
      trailer.id,
      '2026-06-01',
      [trailerPlan],
      [],
      towingTrips,
      { allVehicles: [towTruck, trailer] }
    );
    const bearingAlert = scopedAlerts.find((a) => a.id === `plan:${trailerPlan.id}`);
    expect(bearingAlert).toBeDefined();
    expect(bearingAlert?.isTrailer).toBe(true);
    expect(bearingAlert?.latestOdometer).toBe(6500);
    expect(bearingAlert?.kmRemaining).toBe(-500);
    expect(bearingAlert?.status).toBe('overdue');

    const checklistTemplate: ChecklistTemplate = {
      id: 'tpl-trl-5k',
      title: 'Trailer 5,000 km Hub & Brake Check',
      category: 'maintenance',
      assetScope: 'trailer',
      vehicleId: trailer.id,
      intervalKm: 5000,
      itemsJson: '[]',
      isPreset: false,
      syncStatus: 'synced',
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    const [dueItem] = calculateChecklistDueItems(
      [checklistTemplate],
      [],
      [trailer],
      [],
      [],
      '2026-06-01',
      towingTrips,
      [towTruck, trailer]
    );
    expect(dueItem.dueState).toBe('overdue');
    expect(dueItem.nextDueOdometer).toBe(6000);
    expect(dueItem.kmRemaining).toBe(-500);
  });
});
