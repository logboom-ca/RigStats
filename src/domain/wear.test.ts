import { describe, expect, it } from 'vitest';
import { calculateWearProjection } from './wear';
import {
  buildTrailerMileageTimeline,
  calculateTrailerMileage,
  getTrailerDistanceBetweenDates,
  getTrailerOdometerAtDate,
} from './trips';
import { calculateTireSetStats } from './tires';
import { calculateFuelTriFields } from './fuel';
import {
  DEFAULT_PUMP_DISCOUNT_PER_LITRE,
  resolvePumpDiscountToggleValue,
} from '../features/expenses/useExpenseFormState';
import {
  isValidVin,
  parseTransportCanadaComment,
  parseTransportCanadaResultSet,
} from '../services/nhtsaClient';
import type { Expense, TireEvent, TireSet, Trip, Vehicle } from '../types';

const makeVehicle = (overrides: Partial<Vehicle> = {}): Vehicle => ({
  id: 'veh-1',
  vehicleType: 'vehicle',
  name: '2021 Tundra',
  year: 2021,
  make: 'Toyota',
  model: 'Tundra',
  fuelType: 'Regular',
  color: '#87968D',
  initialOdometer: 10000,
  isActive: true,
  syncStatus: 'synced',
  createdAt: '2025-01-01T00:00:00Z',
  updatedAt: '2025-01-01T00:00:00Z',
  ...overrides,
});

const makeTrailer = (overrides: Partial<Vehicle> = {}): Vehicle => ({
  id: 'trl-1',
  vehicleType: 'trailer',
  trailerType: 'travel',
  name: '2009 Escape 17B',
  year: 2009,
  make: 'Escape',
  model: '17B',
  fuelType: 'Regular',
  color: '#A89F91',
  initialOdometer: 10000,
  initialOdometerDate: '2025-01-01',
  isActive: true,
  syncStatus: 'synced',
  createdAt: '2025-01-01T00:00:00Z',
  updatedAt: '2025-01-01T00:00:00Z',
  ...overrides,
});

const makeExpense = (overrides: Partial<Expense> = {}): Expense => ({
  id: 'exp-1',
  vehicleId: 'veh-1',
  date: '2025-05-01',
  type: 'fuel',
  odometer: 50000,
  totalCost: 100,
  vendor: 'Shell',
  notes: '',
  submittedBy: 'Driver',
  syncStatus: 'synced',
  createdAt: '2025-05-01T00:00:00Z',
  updatedAt: '2025-05-01T00:00:00Z',
  ...overrides,
});

const makeTrip = (overrides: Partial<Trip> = {}): Trip => ({
  id: 'trip-1',
  vehicleId: 'veh-1',
  trailerId: 'trl-1',
  name: 'Okanagan Loop',
  category: 'towing',
  status: 'completed',
  startDate: '2025-05-10',
  endDate: '2025-05-14',
  startOdometer: 50000,
  endOdometer: 50650,
  towing: true,
  notes: '',
  syncStatus: 'synced',
  createdAt: '2025-05-10T00:00:00Z',
  updatedAt: '2025-05-14T00:00:00Z',
  ...overrides,
});

const makeTireSet = (overrides: Partial<TireSet> = {}): TireSet => ({
  id: 'ts-1',
  vehicleId: 'trl-1',
  name: 'Goodyear Endurance ST',
  season: 'all_season',
  brand: 'Goodyear',
  model: 'Endurance',
  size: 'ST205/75R15',
  rotationIntervalKm: 10000,
  status: 'mounted',
  notes: '',
  syncStatus: 'synced',
  createdAt: '2025-05-01T00:00:00Z',
  updatedAt: '2025-05-01T00:00:00Z',
  ...overrides,
});

const makeTireEvent = (overrides: Partial<TireEvent> = {}): TireEvent => ({
  id: 'te-1',
  vehicleId: 'trl-1',
  tireSetId: 'ts-1',
  eventType: 'inspect',
  date: '2025-06-01',
  odometer: 10650,
  notes: '',
  submittedBy: 'Driver',
  syncStatus: 'synced',
  createdAt: '2025-06-01T00:00:00Z',
  updatedAt: '2025-06-01T00:00:00Z',
  ...overrides,
});

describe('Shared Wear Projection Engine (src/domain/wear.ts)', () => {
  it('returns null projection metrics when fewer than 2 readings exist', () => {
    const res = calculateWearProjection({
      startingValue: 10,
      minThreshold: 2.5,
      unit: 'mm',
      readings: [{ date: '2025-05-01', odometer: 0, value: 8.5 }],
    });
    expect(res.currentValue).toBe(8.5);
    expect(res.usableLifeRemainingPct).toBe(80);
    expect(res.hasEnoughData).toBe(false);
    expect(res.wearRatePer10kKm).toBeNull();
    expect(res.projectedRemainingKm).toBeNull();
    expect(res.status).toBe('ok');
  });

  it('requires >= 1,000 km separation between readings to compute wear rate and remaining km', () => {
    const res = calculateWearProjection({
      startingValue: 10,
      minThreshold: 2.5,
      unit: 'mm',
      readings: [
        { date: '2025-05-01', odometer: 50000, value: 10 },
        { date: '2025-05-20', odometer: 50800, value: 9.5 },
      ],
    });
    expect(res.hasEnoughData).toBe(false);
    expect(res.spanKm).toBe(800);
    expect(res.wearRatePer10kKm).toBeNull();
    expect(res.projectedRemainingKm).toBeNull();
  });

  it('calculates accurate mm/10k wear rate, remaining km, and ok/low/replace statuses', () => {
    const ok = calculateWearProjection({
      startingValue: 10.0,
      minThreshold: 2.5,
      unit: 'mm',
      readings: [
        { date: '2025-01-01', odometer: 0, value: 10.0 },
        { date: '2025-09-01', odometer: 20000, value: 8.0 },
      ],
    });
    // 2 mm lost over 20,000 km => 1.0 mm / 10k km; 5.5 mm left above 2.5 mm => 55,000 km
    expect(ok.hasEnoughData).toBe(true);
    expect(ok.wearRatePer10kKm).toBe(1);
    expect(ok.projectedRemainingKm).toBe(55000);
    expect(ok.usableLifeRemainingPct).toBe(73);
    expect(ok.status).toBe('ok');

    // Low by <= 5,000 km remaining
    const low = calculateWearProjection({
      startingValue: 10.0,
      minThreshold: 4.0,
      unit: 'mm',
      readings: [
        { date: '2025-01-01', odometer: 0, value: 10.0 },
        { date: '2026-01-01', odometer: 25000, value: 5.0 },
      ],
    });
    // 5 mm lost over 25k km => 2.0 mm / 10k km; 1 mm left => 5,000 km & 17% life
    expect(low.projectedRemainingKm).toBe(5000);
    expect(low.usableLifeRemainingPct).toBe(17);
    expect(low.status).toBe('low');

    // Replace when at or below threshold
    const replace = calculateWearProjection({
      startingValue: 12,
      minThreshold: 3,
      unit: '32nds',
      readings: [
        { date: '2025-01-01', odometer: 0, value: 12 },
        { date: '2026-01-01', odometer: 40000, value: 2.8 },
      ],
    });
    expect(replace.usableLifeRemainingPct).toBe(0);
    expect(replace.projectedRemainingKm).toBe(0);
    expect(replace.status).toBe('replace');
  });

  it('supports % unit readings (e.g. brake pads or battery health)', () => {
    const res = calculateWearProjection({
      startingValue: 100,
      minThreshold: 15,
      unit: '%',
      readings: [
        { date: '2025-01-01', odometer: 10000, value: 100 },
        { date: '2025-12-01', odometer: 30000, value: 60 },
      ],
    });
    expect(res.unit).toBe('%');
    expect(res.wearRatePer10kKm).toBe(20);
    expect(res.projectedRemainingKm).toBe(22500);
    expect(res.usableLifeRemainingPct).toBe(53);
    expect(res.status).toBe('ok');
  });
});

describe('Date-Ordered Trailer Mileage Timeline & Trailer Tire Mileage', () => {
  const towVehicle = makeVehicle();
  const trailer = makeTrailer({ initialOdometer: 10000, initialOdometerDate: '2025-01-01' });

  const trips: Trip[] = [
    // Pre-baseline trip should be excluded when initialOdometer > 0 & initialOdometerDate set
    makeTrip({
      id: 'trip-pre',
      startDate: '2024-09-01',
      endDate: '2024-09-05',
      startOdometer: 45000,
      endOdometer: 45500,
    }),
    makeTrip({
      id: 'trip-may',
      startDate: '2025-05-10',
      endDate: '2025-05-14',
      startOdometer: 50000,
      endOdometer: 50650, // 650 km
      isOffRoad: true,
    }),
    makeTrip({
      id: 'trip-aug',
      startDate: '2025-08-01',
      endDate: '2025-08-04',
      startOdometer: 53000,
      endOdometer: 53900, // 900 km
      isOffRoad: false,
    }),
  ];

  const expenses: Expense[] = [
    // Tow vehicle fill-up inside trip-may -> MUST NOT be double-counted
    makeExpense({
      id: 'fuel-in-trip',
      date: '2025-05-12',
      odometer: 50320,
      trailerId: 'trl-1',
      tripId: 'trip-may',
    }),
    // Tow vehicle service baseline before standalone towing leg
    makeExpense({
      id: 'svc-base',
      type: 'maintenance',
      date: '2025-06-15',
      odometer: 51500,
    }),
    // Standalone unlinked towing fill-up (51500 -> 51850 = 350 km)
    makeExpense({
      id: 'fuel-standalone',
      type: 'fuel',
      date: '2025-06-20',
      time: '14:30',
      odometer: 51850,
      trailerId: 'trl-1',
      towing: true,
    }),
  ];

  it('orders legs chronologically without double-counting trip-linked fuel fill-ups', () => {
    const timeline = buildTrailerMileageTimeline(trailer, trips, expenses, [towVehicle]);
    expect(timeline.map((l) => l.sourceId)).toEqual(['trip-may', 'fuel-standalone', 'trip-aug']);
    expect(timeline.map((l) => l.distanceKm)).toEqual([650, 350, 900]);
    expect(timeline.map((l) => l.cumulativeOdometer)).toEqual([10650, 11000, 11900]);

    const summary = calculateTrailerMileage('trl-1', trips, expenses, [towVehicle], trailer);
    expect(summary.totalKm).toBe(1900);
    expect(summary.tripKm).toBe(1550);
    expect(summary.standaloneFuelKm).toBe(350);
    expect(summary.offRoadDistanceKm).toBe(650);
  });

  it('computes getTrailerOdometerAtDate and getTrailerDistanceBetweenDates accurately', () => {
    expect(getTrailerOdometerAtDate(trailer, '2025-05-01', trips, expenses)).toBe(10000);
    expect(getTrailerOdometerAtDate(trailer, '2025-05-15', trips, expenses)).toBe(10650);
    expect(getTrailerOdometerAtDate(trailer, '2025-06-20', trips, expenses, '12:00')).toBe(10650);
    expect(getTrailerOdometerAtDate(trailer, '2025-06-20', trips, expenses, '15:00')).toBe(11000);
    expect(getTrailerOdometerAtDate(trailer, '2025-09-01', trips, expenses)).toBe(11900);

    expect(getTrailerDistanceBetweenDates(trailer, '2025-06-01', '2025-08-31', trips, expenses)).toBe(
      1250
    );
  });

  it('calculates date-scoped trailer tire mileage and wear projection with 2.5 mm trailer threshold', () => {
    const trailerSet = makeTireSet({
      installedDate: '2025-06-01',
      installedOdometer: 10650,
      initialTreadDepthMm: 9.0,
    });
    const tireEvents: TireEvent[] = [
      makeTireEvent({
        id: 'te-mount',
        eventType: 'mount',
        date: '2025-06-01',
        odometer: 10650,
        treadDepthFL: 9.0,
        treadDepthFR: 9.0,
      }),
      makeTireEvent({
        id: 'te-insp',
        eventType: 'inspect',
        date: '2025-08-10',
        odometer: 11900,
        treadDepthFL: 8.5,
        treadDepthFR: 8.5,
      }),
    ];

    const stats = calculateTireSetStats(
      trailerSet,
      tireEvents,
      11900,
      expenses,
      [],
      { trailer, trips, vehicles: [towVehicle] }
    );

    // Mounted June 1 -> includes June 20 (350 km) + Aug 4 (900 km) = 1,250 km (excludes May 14 trip!)
    expect(stats.isTrailerDateScoped).toBe(true);
    expect(stats.currentStintKm).toBe(1250);
    expect(stats.totalKm).toBe(1250);
    expect(stats.activeMountDate).toBe('2025-06-01');
    expect(stats.wearProjection?.minThreshold).toBe(2.5);
    expect(stats.wearProjection?.hasEnoughData).toBe(true);
    expect(stats.wearProjection?.spanKm).toBe(1250);
    expect(stats.wearProjection?.wearRatePer10kKm).toBe(4);
  });

  it('defaults winter motorized tires to 4.0 mm minimum threshold', () => {
    const winterSet = makeTireSet({
      vehicleId: 'veh-1',
      season: 'winter',
      installedOdometer: 50000,
      initialTreadDepthMm: 10.0,
    });
    const stats = calculateTireSetStats(
      winterSet,
      [
        makeTireEvent({
          vehicleId: 'veh-1',
          eventType: 'inspect',
          date: '2025-12-01',
          odometer: 55000,
          treadDepthFL: 8.0,
          treadDepthFR: 8.0,
          treadDepthRL: 8.0,
          treadDepthRR: 8.0,
        }),
      ],
      55000
    );
    expect(stats.wearProjection?.minThreshold).toBe(4.0);
    expect(stats.wearProjection?.usableLifeRemainingPct).toBe(67);
  });
});

describe('Fuel Discount Toggle Default (3¢/L)', () => {
  it('defaults to 0.03 when toggled ON from empty or 0, clears on OFF, and preserves existing >0 values', () => {
    expect(resolvePumpDiscountToggleValue(true, '')).toBe(DEFAULT_PUMP_DISCOUNT_PER_LITRE);
    expect(resolvePumpDiscountToggleValue(true, '0')).toBe('0.03');
    expect(resolvePumpDiscountToggleValue(true, '0.07')).toBe('0.07');
    expect(resolvePumpDiscountToggleValue(false, '0.03')).toBe('');

    const discounted = calculateFuelTriFields({
      litres: '50',
      pricePerLitre: '1.60',
      totalCost: '80.00',
      pumpDiscountPerLitre: resolvePumpDiscountToggleValue(true, ''),
      volumeUnit: 'L',
      currency: 'CAD',
      exchangeRateToCad: '1',
      target: 'totalCost',
    });
    expect(discounted.totalCost).toBe('78.50');
  });
});

describe('VIN Validation & Transport Canada VRDB Parsing', () => {
  it('validates 17-character North American VINs strictly', () => {
    expect(isValidVin('5TFDY5F15MX123456')).toBe(true);
    expect(isValidVin('5tfdy5f15mx123456')).toBe(true);
    expect(isValidVin('5TFDY5F15MX12345O')).toBe(false); // O forbidden in VINs
    expect(isValidVin('SHORT123')).toBe(false);
  });

  it('parses Transport Canada VRDB ResultSet rows and structured recall comments', () => {
    const parsed = parseTransportCanadaResultSet([
      [
        { Name: 'Recall number', Value: { Literal: '2020321' } },
        { Name: 'Make name', Value: { Literal: 'TOYOTA' } },
        { Name: 'Year', Value: { Literal: '2020' } },
      ],
    ]);
    expect(parsed).toEqual([
      { 'Recall number': '2020321', 'Make name': 'TOYOTA', Year: '2020' },
    ]);

    const comment = parseTransportCanadaComment(
      'Issue:\r\nTurn signal bulb may fail.\r\n\r\nSafety Risk:\r\nReduced visibility to other drivers.\r\n\r\nCorrective Action:\r\nDealer will replace the assembly free of charge.'
    );
    expect(comment.summary).toBe('Turn signal bulb may fail.');
    expect(comment.consequence).toBe('Reduced visibility to other drivers.');
    expect(comment.remedy).toBe('Dealer will replace the assembly free of charge.');
  });
});
