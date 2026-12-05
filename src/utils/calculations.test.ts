import { describe, expect, it } from 'vitest';
import {
  US_GALLON_TO_LITRES,
  type Expense,
  type MaintenancePlanItem,
  type TireEvent,
  type TireSet,
  type Trip,
  type Vehicle,
} from '../types';
import {
  applyExpenseBulkEditPatch,
  applyExpenseRowPatch,
  calculateFuelEconomySeries,
  calculateFuelPriceHistory,
  calculateFuelTriFields,
  calculateTireSetStats,
  calculateTrailerMileage,
  calculateUpcomingMaintenanceAlerts,
  calculateVehicleMileageBreakdown,
  formatPricePerLitre,
  getEffectivePricePerLitre,
  getEffectiveRenewalExpiryDate,
  getExpenseReviewFlags,
  getServiceRotationEventId,
  getUnlinkedServiceRotationsForVehicle,
  isTireRotationExpense,
  lPer100KmToMpgUs,
} from './calculations';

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

describe('Fuel economy calculations (L/100km & US MPG)', () => {
  it('computes accurate L/100km and MPG for full tanks, partial rollups, and missedFillUp anchor resets', () => {
    const truck = makeVehicle({ initialOdometer: 1000, initialOdometerDate: '2026-01-01' });

    const expenses: Expense[] = [
      // 1. Full tank after baseline: 500 km, 60 L => 12.00 L/100km
      makeExpense({
        id: 'f1',
        date: '2026-01-05',
        odometer: 1500,
        litres: 60,
        totalCost: 100,
        isFullTank: true,
      }),
      // 2. Partial fill-up (rolled forward): 20 L at 1750 km
      makeExpense({
        id: 'f2',
        date: '2026-01-08',
        odometer: 1750,
        litres: 20,
        totalCost: 35,
        isFullTank: false,
      }),
      // 3. Full tank closing the partial: 20 + 50 = 70 L over (2000 - 1500) = 500 km => 14.00 L/100km
      makeExpense({
        id: 'f3',
        date: '2026-01-12',
        odometer: 2000,
        litres: 50,
        totalCost: 85,
        isFullTank: true,
      }),
      // 4. Missed fill-up: resets anchor to 3200 km without producing a distorted point
      makeExpense({
        id: 'f4',
        date: '2026-01-20',
        odometer: 3200,
        litres: 65,
        totalCost: 110,
        isFullTank: true,
        missedFillUp: true,
      }),
      // 5. Next full tank after reset: 50 L over (3700 - 3200) = 500 km => 10.00 L/100km
      makeExpense({
        id: 'f5',
        date: '2026-01-25',
        odometer: 3700,
        litres: 50,
        totalCost: 85,
        isFullTank: true,
      }),
    ];

    const series = calculateFuelEconomySeries(expenses, [truck]);
    expect(series.map((p) => p.expenseId)).toEqual(['f1', 'f3', 'f5']);

    expect(series[0].distanceKm).toBe(500);
    expect(series[0].litresUsed).toBe(60);
    expect(series[0].lPer100Km).toBe(12);
    expect(series[0].mpgUs).toBe(lPer100KmToMpgUs(12));

    expect(series[1].distanceKm).toBe(500);
    expect(series[1].litresUsed).toBe(70);
    expect(series[1].lPer100Km).toBe(14);
    expect(series[1].hadPartialFillUps).toBe(true);

    expect(series[2].distanceKm).toBe(500);
    expect(series[2].litresUsed).toBe(50);
    expect(series[2].lPer100Km).toBe(10);
    expect(lPer100KmToMpgUs(10)).toBeCloseTo(23.5, 1);
  });
});

describe('Pump discounts, 3-decimal $/L formatting, US Gallons & USD-to-CAD', () => {
  it('applies pumpDiscountPerLitre and formats $/L strictly to 3 decimal places', () => {
    const effective = getEffectivePricePerLitre({
      pricePerLitre: 1.759,
      pumpDiscountPerLitre: 0.05,
      totalCost: 102.54,
      litres: 60,
    });
    expect(effective).toBeCloseTo(1.709, 4);
    expect(formatPricePerLitre(effective!)).toBe('$1.709/L');
    expect(formatPricePerLitre(1.6, 'CAD')).toBe('$1.600/L');
    expect(formatPricePerLitre(3.459, 'USD', 'gal')).toBe('US$3.459/gal');
  });

  it('converts US Gallons (3.78541 L) and USD totals to CAD accurately', () => {
    expect(US_GALLON_TO_LITRES).toBe(3.78541);
    const gallons = 20;
    const litres = Number((gallons * US_GALLON_TO_LITRES).toFixed(3));
    expect(litres).toBeCloseTo(75.708, 3);

    const usdTotal = 80.0;
    const fxRate = 1.385;
    const cadTotal = Number((usdTotal * fxRate).toFixed(2));
    expect(cadTotal).toBe(110.8);
  });

  it('applies $/L pump discount to total amount paid and keeps tri-field math consistent', () => {
    // 50 L @ $2.00/L with $0.03/L discount -> $1.97/L net -> $98.50 total paid
    const discounted = calculateFuelTriFields({
      litres: '50',
      pricePerLitre: '2',
      totalCost: '100.00',
      pumpDiscountPerLitre: '0.03',
      volumeUnit: 'L',
      currency: 'CAD',
      exchangeRateToCad: '1.38',
      target: 'totalCost',
    });
    expect(discounted.totalCost).toBe('98.50');

    // Clearing the discount restores the full $100.00 total
    const cleared = calculateFuelTriFields({
      litres: '50',
      pricePerLitre: '2',
      totalCost: '98.50',
      pumpDiscountPerLitre: '',
      volumeUnit: 'L',
      currency: 'CAD',
      exchangeRateToCad: '1.38',
      target: 'totalCost',
    });
    expect(cleared.totalCost).toBe('100.00');

    // Back-calculating posted price/L from net total ($98.50 / 50 L + $0.03 = $2.000/L)
    const derivedPrice = calculateFuelTriFields({
      litres: '50',
      pricePerLitre: '',
      totalCost: '98.50',
      pumpDiscountPerLitre: '0.03',
      volumeUnit: 'L',
      currency: 'CAD',
      exchangeRateToCad: '1.38',
      target: 'pricePerLitre',
    });
    expect(derivedPrice.pricePerLitre).toBe('2.000');

    // Back-calculating volume from net total & posted price ($98.50 / $1.97 = 50.000 L)
    const derivedVol = calculateFuelTriFields({
      litres: '',
      pricePerLitre: '2',
      totalCost: '98.50',
      pumpDiscountPerLitre: '0.03',
      volumeUnit: 'L',
      currency: 'CAD',
      exchangeRateToCad: '1.38',
      target: 'litres',
    });
    expect(derivedVol.litres).toBe('50.000');

    // Clamps net price at zero when discount exceeds posted price
    const clamped = calculateFuelTriFields({
      litres: '50',
      pricePerLitre: '1.50',
      totalCost: '',
      pumpDiscountPerLitre: '2.00',
      volumeUnit: 'L',
      currency: 'CAD',
      exchangeRateToCad: '1.38',
      target: 'totalCost',
    });
    expect(clamped.totalCost).toBe('0.00');
  });
});

describe('Non-duplicated trailer mileage & off-road attribution', () => {
  it('attributes trip towing + standalone towing without double-counting trip-linked fuel stops', () => {
    const truck = makeVehicle({ id: 'veh-tundra', initialOdometer: 10_000 });
    const trailer = makeVehicle({
      id: 'trl-camper',
      vehicleType: 'trailer',
      trailerType: 'travel',
      name: 'Lance 1985',
      initialOdometer: 0,
    });

    const trip: Trip = {
      id: 'trip-1',
      householdId: 'hh-1',
      vehicleId: truck.id,
      trailerId: trailer.id,
      name: 'Backcountry Loop',
      category: 'towing',
      status: 'completed',
      startDate: '2026-06-01',
      endDate: '2026-06-05',
      startOdometer: 10_000,
      endOdometer: 10_600,
      towing: true,
      isOffRoad: true,
      notes: '',
      version: 1,
      createdAt: BASE_TS,
      updatedAt: BASE_TS,
      syncStatus: 'synced',
    };

    const expenses: Expense[] = [
      // Anchor fuel stop at 10,000 km
      makeExpense({
        id: 'e0',
        date: '2026-06-01',
        odometer: 10_000,
        litres: 50,
        towing: false,
      }),
      // Fuel stop INSIDE trip-1 with same trailerId — must NOT be double-counted on trailer!
      makeExpense({
        id: 'e1',
        date: '2026-06-03',
        odometer: 10_400,
        litres: 70,
        tripId: trip.id,
        trailerId: trailer.id,
        towing: true,
        isOffRoad: true,
      }),
      // Anchor right after trip at 10,600 km
      makeExpense({
        id: 'e2',
        date: '2026-06-05',
        odometer: 10_600,
        litres: 35,
        tripId: trip.id,
        trailerId: trailer.id,
        towing: true,
        isOffRoad: true,
      }),
      // Standalone towing fuel stop NOT attached to any trip (+250 km off-road towing)
      makeExpense({
        id: 'e3',
        date: '2026-06-15',
        odometer: 10_850,
        litres: 45,
        trailerId: trailer.id,
        towing: true,
        isOffRoad: true,
      }),
    ];

    const trailerSummary = calculateTrailerMileage(trailer.id, [trip], expenses, [truck, trailer]);
    expect(trailerSummary.tripKm).toBe(600);
    expect(trailerSummary.standaloneFuelKm).toBe(250);
    expect(trailerSummary.totalKm).toBe(850);
    expect(trailerSummary.offRoadDistanceKm).toBe(850);

    const truckBreakdown = calculateVehicleMileageBreakdown(truck, [trip], expenses);
    expect(truckBreakdown.totalTrackedKm).toBe(850);
    expect(truckBreakdown.towingKm).toBe(850);
    expect(truckBreakdown.offRoadKm).toBe(850);
  });
});

describe('Upcoming maintenance alerts & 1.05x tank-capacity review warnings', () => {
  it('classifies overdue, due_soon, and upcoming maintenance intervals accurately', () => {
    const truck = makeVehicle({ initialOdometer: 10_000 });
    const expenses: Expense[] = [
      // Latest odometer = 20,000 km
      makeExpense({ id: 'odo', date: '2026-05-01', odometer: 20_000, litres: 55 }),
      // Overdue: due at 19,500 km (-500 km remaining)
      makeExpense({
        id: 'm-overdue',
        date: '2026-02-01',
        type: 'maintenance',
        subCategory: 'Oil Change',
        odometer: 11_500,
        nextDueOdometer: 19_500,
        litres: undefined,
      }),
      // Due soon: due at 20,800 km (+800 km <= 1,000 km threshold)
      makeExpense({
        id: 'm-soon',
        date: '2026-03-01',
        type: 'maintenance',
        subCategory: 'Tires',
        odometer: 12_800,
        nextDueOdometer: 20_800,
        litres: undefined,
      }),
      // Upcoming: due at 22,500 km (+2,500 km)
      makeExpense({
        id: 'm-upcoming',
        date: '2026-04-01',
        type: 'maintenance',
        subCategory: 'Brakes',
        odometer: 15_000,
        nextDueOdometer: 22_500,
        litres: undefined,
      }),
    ];

    const alerts = calculateUpcomingMaintenanceAlerts(
      [truck],
      expenses,
      [],
      [],
      'all',
      '2026-05-01',
      []
    );
    const byId = new Map(alerts.map((a) => [a.id, a]));

    expect(byId.get('service:m-overdue')?.status).toBe('overdue');
    expect(byId.get('service:m-soon')?.status).toBe('due_soon');
    expect(byId.get('service:m-upcoming')?.status).toBe('upcoming');
  });

  it('flags fuel entries exceeding 1.05x tank capacity while allowing up to 1.05x tolerance', () => {
    const truck = makeVehicle({ fuelTankCapacityLitres: 100 });

    const withinTolerance = makeExpense({ id: 'ok', litres: 105, odometer: 2000 });
    const overCapacity = makeExpense({ id: 'over', litres: 105.5, odometer: 2500 });

    const okFlags = getExpenseReviewFlags(withinTolerance, [withinTolerance], [truck]);
    expect(okFlags.some((f) => f.code === 'over_tank_capacity')).toBe(false);

    const overFlags = getExpenseReviewFlags(overCapacity, [withinTolerance, overCapacity], [truck]);
    expect(overFlags.some((f) => f.code === 'over_tank_capacity')).toBe(true);
  });
});

function makeTireSet(overrides: Partial<TireSet> = {}): TireSet {
  return {
    id: 'tire-set-1',
    householdId: 'hh-1',
    vehicleId: 'veh-tundra',
    name: 'KO3 All-Terrain',
    brand: 'BFGoodrich',
    model: 'All-Terrain T/A KO3',
    size: '285/70R18',
    season: 'all_terrain',
    status: 'mounted',
    installedOdometer: 5_000,
    installedDate: '2026-01-15',
    rotationIntervalKm: 8_000,
    notes: '',
    version: 1,
    createdAt: BASE_TS,
    updatedAt: BASE_TS,
    syncStatus: 'synced',
    ...overrides,
  };
}

function makeTireEvent(overrides: Partial<TireEvent> = {}): TireEvent {
  return {
    id: 'te-1',
    householdId: 'hh-1',
    tireSetId: 'tire-set-1',
    vehicleId: 'veh-tundra',
    eventType: 'rotate',
    date: '2026-03-01',
    odometer: 8_500,
    notes: '',
    submittedBy: 'Michael',
    version: 1,
    createdAt: BASE_TS,
    updatedAt: BASE_TS,
    syncStatus: 'synced',
    ...overrides,
  };
}

function makeMaintenancePlan(overrides: Partial<MaintenancePlanItem> = {}): MaintenancePlanItem {
  return {
    id: 'plan-rotate',
    householdId: 'hh-1',
    vehicleId: 'veh-tundra',
    title: 'Tire Rotation & Torque Check',
    subCategory: 'Tires',
    intervalKm: 8_000,
    intervalMonths: 6,
    triggerMode: 'whichever_first',
    matchKeywords: 'tire rotation, rotate tires',
    notes: '',
    isEnabled: true,
    sortOrder: 0,
    version: 1,
    createdAt: BASE_TS,
    updatedAt: BASE_TS,
    syncStatus: 'synced',
    ...overrides,
  };
}

describe('Unified tire rotation calculation & service expense integration', () => {
  it('identifies tire rotation maintenance expenses by keywords or plan links without false positives', () => {
    const plan = makeMaintenancePlan();

    const byNoteKeyword = makeExpense({
      id: 'svc-kw',
      type: 'maintenance',
      subCategory: 'Scheduled Service',
      notes: '16,000 km service: oil change, tire rotation & torque check',
      odometer: 16_000,
      litres: undefined,
    });
    const bySubCategory = makeExpense({
      id: 'svc-sub',
      type: 'maintenance',
      subCategory: 'Tire Rotation',
      notes: '',
      odometer: 8_500,
      litres: undefined,
    });
    const byTiresSubCatAndRotateNote = makeExpense({
      id: 'svc-tires-sub',
      type: 'maintenance',
      subCategory: 'Tires',
      notes: 'Rotated front to back and checked pressure',
      odometer: 8_500,
      litres: undefined,
    });
    const byPlanId = makeExpense({
      id: 'svc-plan',
      type: 'maintenance',
      subCategory: 'Scheduled Service',
      notes: 'Dealer 16k visit',
      maintenancePlanIds: [plan.id],
      odometer: 16_000,
      litres: undefined,
    });
    const brakeRotorsFalsePositive = makeExpense({
      id: 'svc-brakes',
      type: 'maintenance',
      subCategory: 'Brakes',
      notes: 'Replaced front brake pads and rotors',
      odometer: 15_000,
      litres: undefined,
    });
    const tirePatchFalsePositive = makeExpense({
      id: 'svc-patch',
      type: 'maintenance',
      subCategory: 'Tires',
      notes: 'Patched nail in rear passenger tire',
      odometer: 15_000,
      litres: undefined,
    });
    const fuelEntry = makeExpense({
      id: 'fuel-1',
      type: 'fuel',
      notes: 'Need tire rotation soon',
      odometer: 15_000,
    });

    expect(isTireRotationExpense(byNoteKeyword, [plan])).toBe(true);
    expect(isTireRotationExpense(bySubCategory, [plan])).toBe(true);
    expect(isTireRotationExpense(byTiresSubCatAndRotateNote, [plan])).toBe(true);
    expect(isTireRotationExpense(byPlanId, [plan])).toBe(true);
    expect(isTireRotationExpense(brakeRotorsFalsePositive, [plan])).toBe(false);
    expect(isTireRotationExpense(tirePatchFalsePositive, [plan])).toBe(false);
    expect(isTireRotationExpense(fuelEntry, [plan])).toBe(false);
  });

  it('uses service-logged rotations (8,500 km & 16,000 km) for rotation interval while preserving lifetime & stint km from 5,000 km install', () => {
    const truck = makeVehicle({ initialOdometer: 1_000 });
    const tireSet = makeTireSet({
      installedOdometer: 5_000,
      installedDate: '2026-04-20', // Deliberately later than historical service dates to verify odometer baseline robustness
      rotationIntervalKm: 8_000,
    });
    const plan = makeMaintenancePlan();

    const expenses: Expense[] = [
      makeExpense({
        id: 'svc-8500',
        date: '2026-02-15',
        type: 'maintenance',
        subCategory: 'Scheduled Service',
        notes: '8,500 km service with tire rotation & torque',
        odometer: 8_500,
        litres: undefined,
      }),
      makeExpense({
        id: 'svc-16000',
        date: '2026-04-10',
        type: 'maintenance',
        subCategory: 'Scheduled Service',
        notes: '16,000 km dealer service',
        maintenancePlanIds: [plan.id],
        odometer: 16_000,
        litres: undefined,
      }),
      makeExpense({
        id: 'fuel-latest',
        date: '2026-04-22',
        type: 'fuel',
        odometer: 16_715,
        litres: 70,
      }),
    ];

    const stats = calculateTireSetStats(tireSet, [], 16_715, expenses, [plan]);
    expect(stats.totalKm).toBe(11_715);
    expect(stats.currentStintKm).toBe(11_715);
    expect(stats.activeMountOdometer).toBe(5_000);
    expect(stats.lastRotationOdometer).toBe(16_000);
    expect(stats.lastRotationDate).toBe('2026-04-10');
    expect(stats.lastRotationSource).toBe('service_expense');
    expect(stats.lastRotationExpense?.id).toBe('svc-16000');
    expect(stats.kmSinceLastRotation).toBe(715);
    expect(stats.rotationDueInKm).toBe(7_285);
    expect(stats.rotationStatus).toBe('ok');

    // Maintenance alerts must NOT emit a false overdue tire_rotation alert
    const alerts = calculateUpcomingMaintenanceAlerts(
      [truck],
      expenses,
      [tireSet],
      [],
      'all',
      '2026-04-22',
      [plan]
    );
    expect(alerts.some((a) => a.source === 'tire_rotation')).toBe(false);
  });

  it('reports overdue when no rotation occurred after mount and ignores rotations predating the mount baseline', () => {
    const tireSet = makeTireSet({
      installedOdometer: 5_000,
      installedDate: '2026-02-01',
      rotationIntervalKm: 8_000,
    });

    const preMountExpense = makeExpense({
      id: 'svc-pre-mount',
      date: '2026-01-10',
      type: 'maintenance',
      subCategory: 'Tire Rotation',
      notes: 'Rotated previous OEM tires',
      odometer: 3_000,
      litres: undefined,
    });

    const stats = calculateTireSetStats(tireSet, [], 16_715, [preMountExpense], []);
    expect(stats.totalKm).toBe(11_715);
    expect(stats.currentStintKm).toBe(11_715);
    expect(stats.activeMountOdometer).toBe(5_000);
    expect(stats.lastRotationOdometer).toBeNull();
    expect(stats.lastRotationSource).toBeNull();
    expect(stats.kmSinceLastRotation).toBe(11_715);
    expect(stats.rotationDueInKm).toBe(-3_715);
    expect(stats.rotationStatus).toBe('overdue');
  });

  it('prefers the highest odometer between explicit tire_events and service expenses', () => {
    const tireSet = makeTireSet({
      installedOdometer: 5_000,
      rotationIntervalKm: 8_000,
    });
    const serviceAt8500 = makeExpense({
      id: 'svc-8500',
      date: '2026-02-15',
      type: 'maintenance',
      subCategory: 'Tire Rotation',
      odometer: 8_500,
      litres: undefined,
    });
    const eventAt16000 = makeTireEvent({
      id: 'te-16000',
      date: '2026-04-10',
      odometer: 16_000,
      notes: 'Manual driveway rotation',
    });

    const stats = calculateTireSetStats(tireSet, [eventAt16000], 16_715, [serviceAt8500], []);
    expect(stats.lastRotationOdometer).toBe(16_000);
    expect(stats.lastRotationSource).toBe('tire_event');
    expect(stats.kmSinceLastRotation).toBe(715);
    expect(stats.rotationStatus).toBe('ok');
  });

  it('reconciles historical unlinked service rotations and deduplicates synced or manual same-day/odometer events', () => {
    const tireSet = makeTireSet({ installedOdometer: 5_000 });
    const exp8500 = makeExpense({
      id: 'svc-8500',
      date: '2026-02-15',
      type: 'maintenance',
      subCategory: 'Tire Rotation',
      odometer: 8_500,
      litres: undefined,
    });
    const exp16000 = makeExpense({
      id: 'svc-16000',
      date: '2026-04-10',
      type: 'maintenance',
      subCategory: 'Scheduled Service',
      notes: 'Oil change + rotate tires',
      odometer: 16_000,
      litres: undefined,
    });

    // Without any tire_events, both historical service visits surface
    const bothUnlinked = getUnlinkedServiceRotationsForVehicle(
      tireSet.vehicleId,
      [tireSet],
      [],
      [exp8500, exp16000],
      []
    );
    expect(bothUnlinked.map((entry) => entry.expense.id)).toEqual(['svc-8500', 'svc-16000']);
    expect(bothUnlinked.every((entry) => entry.tireSetId === tireSet.id)).toBe(true);

    // Once exp8500 has a deterministic synced event and exp16000 has a manual same-day/odometer event, neither duplicates
    const existingEvents: TireEvent[] = [
      makeTireEvent({
        id: getServiceRotationEventId(exp8500.id),
        date: '2026-02-15',
        odometer: 8_500,
      }),
      makeTireEvent({
        id: 'manual-te-16000',
        date: '2026-04-10',
        odometer: 16_000,
      }),
    ];

    const deduplicated = getUnlinkedServiceRotationsForVehicle(
      tireSet.vehicleId,
      [tireSet],
      existingEvents,
      [exp8500, exp16000],
      []
    );
    expect(deduplicated).toEqual([]);
  });
});

describe('Historical fuel price series & time period filtering', () => {
  it('filters by time period and grade, applies pump discounts, and computes volume-weighted avg and deltas', () => {
    const truck = makeVehicle();
    const refDate = new Date('2026-06-30T12:00:00Z');

    const expenses: Expense[] = [
      // Outside 90d, inside 12m
      makeExpense({
        id: 'p-old',
        date: '2025-11-01',
        odometer: 1000,
        litres: 50,
        pricePerLitre: 1.6,
        totalCost: 80,
        fuelGrade: 'Regular',
        vendor: 'Costco Burnaby',
      }),
      // Inside 90d (with $0.05/L discount -> $1.750/L net, $2.50 saved)
      makeExpense({
        id: 'p-90d-1',
        date: '2026-05-01',
        odometer: 2000,
        litres: 50,
        pricePerLitre: 1.8,
        pumpDiscountPerLitre: 0.05,
        totalCost: 87.5,
        fuelGrade: 'Regular',
        vendor: 'Chevron Hope',
      }),
      // Inside 30d — Premium grade
      makeExpense({
        id: 'p-30d-prem',
        date: '2026-06-15',
        odometer: 2500,
        litres: 40,
        pricePerLitre: 2.05,
        totalCost: 82,
        fuelGrade: 'Premium',
        vendor: 'Shell Kamloops',
      }),
      // Inside 30d — Regular grade
      makeExpense({
        id: 'p-30d-reg',
        date: '2026-06-25',
        odometer: 3000,
        litres: 100,
        pricePerLitre: 1.9,
        totalCost: 190,
        fuelGrade: 'Regular',
        vendor: 'Petro-Canada',
      }),
      // Non-fuel expense must be ignored
      makeExpense({
        id: 'm-1',
        date: '2026-06-26',
        type: 'maintenance',
        odometer: 3050,
        totalCost: 200,
        litres: undefined,
        pricePerLitre: undefined,
      }),
    ];

    const summary30dReg = calculateFuelPriceHistory(expenses, [truck], {
      period: '30d',
      fuelGrade: 'Regular',
      referenceDate: refDate,
    });
    expect(summary30dReg.points.map((p) => p.expenseId)).toEqual(['p-30d-reg']);
    expect(summary30dReg.latestPrice).toBe(1.9);
    expect(summary30dReg.deltaFromStart).toBeNull();

    const summary90dReg = calculateFuelPriceHistory(expenses, [truck], {
      period: '90d',
      fuelGrade: 'Regular',
      referenceDate: refDate,
    });
    expect(summary90dReg.points.map((p) => p.expenseId)).toEqual(['p-90d-1', 'p-30d-reg']);
    // Weighted avg: (50 * 1.75 + 100 * 1.90) / 150 = 277.5 / 150 = 1.85
    expect(summary90dReg.averagePrice).toBeCloseTo(1.85, 4);
    expect(summary90dReg.minPrice).toBe(1.75);
    expect(summary90dReg.maxPrice).toBe(1.9);
    expect(summary90dReg.deltaFromStart).toBeCloseTo(0.15, 4);
    expect(summary90dReg.totalDiscountSaved).toBe(2.5);

    const summaryAll = calculateFuelPriceHistory(expenses, [truck], {
      period: 'all',
      referenceDate: refDate,
    });
    expect(summaryAll.points.map((p) => p.expenseId)).toEqual([
      'p-old',
      'p-90d-1',
      'p-30d-prem',
      'p-30d-reg',
    ]);
    expect(summaryAll.minPoint?.expenseId).toBe('p-old');
    expect(summaryAll.maxPoint?.expenseId).toBe('p-30d-prem');
  });
});

describe('Expense ledger bulk edit patching', () => {
  it('updates location, vendor, brand, trip, fuel flags, and appended notes while preserving untouched fields', () => {
    const fuelExp = makeExpense({
      id: 'exp-fuel',
      type: 'fuel',
      vendor: 'Old Station',
      brand: 'Shell',
      notes: 'Highway run',
      odometer: 12_500,
      litres: 64.5,
      totalCost: 112.4,
      towing: false,
      fuelGrade: 'Regular',
    });

    const updated = applyExpenseBulkEditPatch(
      fuelExp,
      {
        location: { latitude: 49.3858123, longitude: -121.4419123 },
        vendor: 'Chevron Hope',
        brand: 'Chevron',
        tripId: 'trip-99',
        fuelGrade: 'Premium',
        trailerId: 'trl-1',
        notesMode: 'append',
        notesText: 'Summer trip',
      },
      '2026-07-01T10:00:00.000Z',
      'pending'
    );

    expect(updated.latitude).toBe(49.385812);
    expect(updated.longitude).toBe(-121.441912);
    expect(updated.vendor).toBe('Chevron Hope');
    expect(updated.brand).toBe('Chevron');
    expect(updated.tripId).toBe('trip-99');
    expect(updated.fuelGrade).toBe('Premium');
    expect(updated.trailerId).toBe('trl-1');
    expect(updated.towing).toBe(true);
    expect(updated.notes).toBe('Highway run · Summer trip');
    // Untouched fields stay intact
    expect(updated.odometer).toBe(12_500);
    expect(updated.litres).toBe(64.5);
    expect(updated.totalCost).toBe(112.4);
    expect(updated.syncStatus).toBe('pending');

    // Clearing GPS coordinates and trip link removes those properties cleanly
    const cleared = applyExpenseBulkEditPatch(
      updated,
      { location: null, tripId: null, brand: null, notesMode: 'clear' },
      '2026-07-02T10:00:00.000Z',
      'synced'
    );
    expect(cleared.latitude).toBeUndefined();
    expect(cleared.longitude).toBeUndefined();
    expect(cleared.tripId).toBeUndefined();
    expect(cleared.brand).toBeUndefined();
    expect(cleared.notes).toBe('');
  });

  it('ignores fuel-only bulk fields on maintenance entries and strips fuel fields when switching category', () => {
    const maintExp = makeExpense({
      id: 'exp-maint',
      type: 'maintenance',
      subCategory: 'Oil Change',
      litres: undefined,
      pricePerLitre: undefined,
      isFullTank: undefined,
      towing: undefined,
      isOffRoad: undefined,
      notes: 'Synthetic 0W-20',
    });

    const patchedMaint = applyExpenseBulkEditPatch(
      maintExp,
      {
        location: { latitude: 50.6745, longitude: -120.3273 },
        fuelGrade: 'Diesel',
        towing: true,
        isOffRoad: true,
      },
      '2026-07-01T10:00:00.000Z',
      'pending'
    );
    expect(patchedMaint.latitude).toBe(50.6745);
    expect(patchedMaint.longitude).toBe(-120.3273);
    expect(patchedMaint.fuelGrade).toBeUndefined();
    expect(patchedMaint.towing).toBeUndefined();
    expect(patchedMaint.isOffRoad).toBeUndefined();
    expect(patchedMaint.subCategory).toBe('Oil Change');
  });

  it('applies row-by-row spreadsheet patches with distinct locations, fuel numbers, and category transitions', () => {
    const exp = makeExpense({
      id: 'exp-row-1',
      date: '2026-06-10',
      time: '09:15',
      type: 'fuel',
      vendor: 'Shell',
      brand: 'Shell',
      odometer: 14_200,
      litres: 60,
      pricePerLitre: 1.75,
      totalCost: 105,
      fuelGrade: 'Regular',
      receiptKey: 'r2-receipt-1',
      notes: 'Initial note',
    });

    const edited = applyExpenseRowPatch(
      exp,
      {
        date: '2026-06-11',
        time: '14:30',
        location: { latitude: 50.1163214, longitude: -122.9574123 },
        vendor: 'Chevron Whistler',
        brand: 'Chevron',
        odometer: 14_350,
        litres: 62.5,
        pricePerLitre: 1.829,
        totalCost: 114.31,
        fuelGrade: 'Premium',
        towing: true,
        trailerId: 'trl-camper',
        tripId: 'trip-sea-to-sky',
        submittedBy: 'Alex',
        notes: 'Updated in batch grid',
      },
      '2026-06-12T08:00:00.000Z',
      'pending'
    );

    expect(edited.date).toBe('2026-06-11');
    expect(edited.time).toBe('14:30');
    expect(edited.latitude).toBe(50.116321);
    expect(edited.longitude).toBe(-122.957412);
    expect(edited.vendor).toBe('Chevron Whistler');
    expect(edited.brand).toBe('Chevron');
    expect(edited.odometer).toBe(14_350);
    expect(edited.litres).toBe(62.5);
    expect(edited.pricePerLitre).toBe(1.829);
    expect(edited.totalCost).toBe(114.31);
    expect(edited.fuelGrade).toBe('Premium');
    expect(edited.towing).toBe(true);
    expect(edited.trailerId).toBe('trl-camper');
    expect(edited.tripId).toBe('trip-sea-to-sky');
    expect(edited.submittedBy).toBe('Alex');
    expect(edited.notes).toBe('Updated in batch grid');
    // Preserves untouched receipt metadata
    expect(edited.receiptKey).toBe('r2-receipt-1');

    // Converting fuel -> maintenance clears fuel-only fields and clears location when null
    const converted = applyExpenseRowPatch(
      edited,
      {
        type: 'maintenance',
        subCategory: 'Oil Change',
        location: null,
        time: null,
      },
      '2026-06-13T08:00:00.000Z',
      'pending'
    );
    expect(converted.type).toBe('maintenance');
    expect(converted.subCategory).toBe('Oil Change');
    expect(converted.latitude).toBeUndefined();
    expect(converted.longitude).toBeUndefined();
    expect(converted.time).toBeUndefined();
    expect(converted.litres).toBeUndefined();
    expect(converted.pricePerLitre).toBeUndefined();
    expect(converted.fuelGrade).toBeUndefined();
    expect(converted.trailerId).toBeUndefined();
  });
});

describe('Insurance & registration expiry reminders', () => {
  it('resolves explicit expiry dates and falls back to coverageMonths for insurance & registration', () => {
    const explicit = makeExpense({
      type: 'insurance',
      subCategory: 'Insurance',
      date: '2026-01-15',
      coverageMonths: 12,
      nextDueDate: '2027-01-14',
    });
    expect(getEffectiveRenewalExpiryDate(explicit)).toEqual({
      expiryDate: '2027-01-14',
      isEstimated: false,
    });

    const fromTerm = makeExpense({
      type: 'insurance',
      subCategory: 'Insurance',
      date: '2026-01-15',
      coverageMonths: 12,
      nextDueDate: undefined,
    });
    expect(getEffectiveRenewalExpiryDate(fromTerm)).toEqual({
      expiryDate: '2027-01-15',
      isEstimated: true,
    });

    const parking = makeExpense({
      type: 'operating',
      subCategory: 'Parking/Tolls',
      date: '2026-01-15',
      coverageMonths: 1,
      nextDueDate: undefined,
    });
    expect(getEffectiveRenewalExpiryDate(parking)).toBeNull();
  });

  it('tracks latest insurance & registration policies across vehicles and trailers and supersedes expired policies when renewed', () => {
    const truck = makeVehicle({ id: 'veh-truck', name: '2026 Tundra' });
    const trailer = makeVehicle({
      id: 'trl-camper',
      vehicleType: 'trailer',
      name: '2025 Camper',
    });

    const expenses: Expense[] = [
      // Old expired truck insurance (should be superseded by renewed policy below)
      makeExpense({
        id: 'ins-old',
        vehicleId: truck.id,
        type: 'insurance',
        subCategory: 'Insurance',
        date: '2025-06-01',
        nextDueDate: '2026-06-01',
        vendor: 'ICBC',
      }),
      // Renewed truck insurance expiring in 18 days from 2026-12-05 -> due_soon
      makeExpense({
        id: 'ins-current',
        vehicleId: truck.id,
        type: 'insurance',
        subCategory: 'Insurance',
        date: '2026-06-01',
        nextDueDate: '2026-12-23',
        vendor: 'ICBC',
      }),
      // Truck registration with 12-month coverage term (no explicit date) -> expired 5d ago
      makeExpense({
        id: 'reg-truck',
        vehicleId: truck.id,
        type: 'operating',
        subCategory: 'Registration/Licensing',
        date: '2025-11-30',
        coverageMonths: 12,
        vendor: 'Autoplan',
      }),
      // Trailer insurance expiring in 10 days -> due_soon on trailer
      makeExpense({
        id: 'ins-trailer',
        vehicleId: trailer.id,
        type: 'insurance',
        subCategory: 'Insurance',
        date: '2025-12-15',
        nextDueDate: '2026-12-15',
        vendor: 'TrailerGuard',
      }),
    ];

    const alerts = calculateUpcomingMaintenanceAlerts(
      [truck, trailer],
      expenses,
      [],
      [],
      'all',
      '2026-12-05',
      []
    );

    // Superseded old policy should NOT generate an alert
    expect(alerts.find((a) => a.expenseId === 'ins-old')).toBeUndefined();

    const truckIns = alerts.find((a) => a.expenseId === 'ins-current');
    expect(truckIns?.source).toBe('insurance');
    expect(truckIns?.status).toBe('due_soon');
    expect(truckIns?.nextDueDate).toBe('2026-12-23');
    expect(truckIns?.daysUntilDue).toBe(18);
    expect(truckIns?.isEstimatedExpiry).toBe(false);

    const truckReg = alerts.find((a) => a.expenseId === 'reg-truck');
    expect(truckReg?.source).toBe('registration');
    expect(truckReg?.status).toBe('overdue');
    expect(truckReg?.nextDueDate).toBe('2026-11-30');
    expect(truckReg?.daysUntilDue).toBe(-5);
    expect(truckReg?.isEstimatedExpiry).toBe(true);

    const trailerIns = alerts.find((a) => a.expenseId === 'ins-trailer');
    expect(trailerIns?.source).toBe('insurance');
    expect(trailerIns?.isTrailer).toBe(true);
    expect(trailerIns?.status).toBe('due_soon');
    expect(trailerIns?.daysUntilDue).toBe(10);
  });
});




