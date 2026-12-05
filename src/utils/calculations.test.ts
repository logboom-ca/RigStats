import { describe, expect, it } from 'vitest';
import { US_GALLON_TO_LITRES, type Expense, type Trip, type Vehicle } from '../types';
import {
  calculateFuelEconomySeries,
  calculateFuelTriFields,
  calculateTrailerMileage,
  calculateUpcomingMaintenanceAlerts,
  calculateVehicleMileageBreakdown,
  formatPricePerLitre,
  getEffectivePricePerLitre,
  getExpenseReviewFlags,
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
