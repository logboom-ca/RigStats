import { describe, expect, it } from 'vitest';
import type { Expense, Trip, TripWaypoint } from '../types';
import { parseTripWaypoints } from './shared';
import {
  applyWaypointDateTimeEdit,
  buildUnifiedTripTimeline,
  reorderWaypointInTimeline,
} from './trips';

function makeTrip(overrides: Partial<Trip> = {}): Trip {
  return {
    id: 'trip-1',
    vehicleId: 'veh-1',
    name: 'Rockies Loop',
    category: 'towing',
    status: 'completed',
    startDate: '2025-07-01',
    endDate: '2025-07-04',
    notes: '',
    syncStatus: 'synced',
    createdAt: '2025-07-01T00:00:00Z',
    updatedAt: '2025-07-04T00:00:00Z',
    ...overrides,
  };
}

function makeFuel(overrides: Partial<Expense> & { id: string; date: string }): Expense {
  return {
    vehicleId: 'veh-1',
    type: 'fuel',
    odometer: 10000,
    totalCost: 100,
    currency: 'CAD',
    vendor: 'Shell',
    litres: 60,
    pricePerLitre: 1.667,
    isFullTank: true,
    notes: '',
    submittedBy: 'Driver',
    syncStatus: 'synced',
    createdAt: `${overrides.date}T12:00:00Z`,
    updatedAt: `${overrides.date}T12:00:00Z`,
    tripId: 'trip-1',
    ...overrides,
  };
}

describe('parseTripWaypoints time & anchor metadata', () => {
  it('preserves valid 24h time and anchor fields while stripping invalid values', () => {
    const raw = JSON.stringify([
      {
        id: 'wp-1',
        name: 'Calgary, AB',
        date: '2025-07-01',
        time: '08:30',
        anchorExpenseId: 'fuel-1',
        anchorPosition: 'before',
      },
      {
        id: 'wp-2',
        name: 'Bad Time & Half Anchor',
        date: '2025-07-01',
        time: '25:99',
        anchorExpenseId: 'fuel-1',
        anchorPosition: 'middle',
      },
    ]);

    const parsed = parseTripWaypoints(raw);
    expect(parsed).toHaveLength(2);
    expect(parsed[0]).toMatchObject({
      id: 'wp-1',
      time: '08:30',
      anchorExpenseId: 'fuel-1',
      anchorPosition: 'before',
    });
    expect(parsed[1].time).toBeUndefined();
    expect(parsed[1].anchorExpenseId).toBeUndefined();
    expect(parsed[1].anchorPosition).toBeUndefined();
  });
});

describe('buildUnifiedTripTimeline', () => {
  it('splices explicit waypoint times and uses departure (00:00) / arrival (23:59) tie-breaking for timeless dated waypoints', () => {
    const trip = makeTrip();
    const waypoints: TripWaypoint[] = [
      { id: 'wp-depart', name: 'Calgary, AB', date: '2025-07-01' }, // arrayOrder 0 -> 00:00
      { id: 'wp-lunch', name: 'Canmore Lookout', date: '2025-07-01', time: '11:30' },
      { id: 'wp-camp', name: 'Tunnel Mountain Camp', date: '2025-07-01' }, // arrayOrder 2 -> 23:59
    ];
    const fuelStops: Expense[] = [
      makeFuel({ id: 'fuel-1', date: '2025-07-01', time: '10:00', odometer: 10050, vendor: 'Petro-Canada' }),
      makeFuel({ id: 'fuel-2', date: '2025-07-01', odometer: 10200, vendor: 'Esso Banff' }), // timeless -> 12:00
    ];

    const timeline = buildUnifiedTripTimeline(trip, waypoints, fuelStops);
    expect(timeline.map((e) => e.id)).toEqual([
      'wp:wp-depart', // 00:00
      'fuel:fuel-1', // 10:00
      'wp:wp-lunch', // 11:30
      'fuel:fuel-2', // 12:00 default
      'wp:wp-camp', // 23:59
    ]);
  });

  it('preserves relative order of undated unanchored waypoints cleanly', () => {
    const trip = makeTrip();
    const waypoints: TripWaypoint[] = [
      { id: 'wp-a', name: 'Stop A' },
      { id: 'wp-b', name: 'Stop B' },
      { id: 'wp-c', name: 'Stop C' },
    ];
    const fuelStops: Expense[] = [
      makeFuel({ id: 'fuel-1', date: '2025-07-01', odometer: 10100 }),
    ];

    const timeline = buildUnifiedTripTimeline(trip, waypoints, fuelStops);
    expect(timeline.map((e) => e.id)).toEqual([
      'fuel:fuel-1',
      'wp:wp-a',
      'wp:wp-b',
      'wp:wp-c',
    ]);
  });

  it('splices anchored waypoints around their fuel stop and falls back to chronological order if that fuel stop is unassigned', () => {
    const trip = makeTrip();
    const waypoints: TripWaypoint[] = [
      {
        id: 'wp-1',
        name: 'Scenic Pullout',
        date: '2025-07-02',
        anchorExpenseId: 'fuel-a',
        anchorPosition: 'after',
      },
      {
        id: 'wp-2',
        name: 'Glacier Viewpoint',
        date: '2025-07-02',
        anchorExpenseId: 'fuel-a',
        anchorPosition: 'after',
      },
    ];
    const fuelA = makeFuel({ id: 'fuel-a', date: '2025-07-02', odometer: 10300, vendor: 'Stop A' });
    const fuelB = makeFuel({ id: 'fuel-b', date: '2025-07-02', odometer: 10650, vendor: 'Stop B' });

    const withBoth = buildUnifiedTripTimeline(trip, waypoints, [fuelB, fuelA]);
    expect(withBoth.map((e) => e.id)).toEqual([
      'fuel:fuel-a',
      'wp:wp-1',
      'wp:wp-2',
      'fuel:fuel-b',
    ]);

    // Unassign fuel-a -> wp-1 and wp-2 gracefully fall back to chronological order on 2025-07-02
    // (wp-1 is arrayOrder 0 -> 00:00 before fuel-b; wp-2 is arrayOrder 1 -> 23:59 after fuel-b)
    const afterUnassign = buildUnifiedTripTimeline(trip, waypoints, [fuelB]);
    expect(afterUnassign.map((e) => e.id)).toEqual([
      'wp:wp-1',
      'fuel:fuel-b',
      'wp:wp-2',
    ]);
  });
});

describe('reorderWaypointInTimeline & manual timestamp override', () => {
  it('deterministically places a waypoint between two timeless same-day historical fuel stops without mutating expenses', () => {
    const trip = makeTrip();
    const fuel1 = makeFuel({ id: 'f1', date: '2025-07-02', odometer: 10000, vendor: 'Morning Stop' });
    const fuel2 = makeFuel({ id: 'f2', date: '2025-07-02', odometer: 10450, vendor: 'Afternoon Stop' });
    const waypoints: TripWaypoint[] = [
      { id: 'wp-camp', name: 'Lake Louise', date: '2025-07-02' },
    ];

    const initialTimeline = buildUnifiedTripTimeline(trip, waypoints, [fuel1, fuel2]);
    // Initial: wp-camp (arrayOrder 0 -> 00:00), f1 (12:00 odo 10000), f2 (12:00 odo 10450)
    expect(initialTimeline.map((e) => e.id)).toEqual(['wp:wp-camp', 'fuel:f1', 'fuel:f2']);

    // Drag wp-camp (index 0) into gap 2 (between f1 and f2)
    const reordered = reorderWaypointInTimeline(initialTimeline, waypoints, 'wp-camp', 2);
    expect(reordered[0].anchorExpenseId).toBe('f1');
    expect(reordered[0].anchorPosition).toBe('after');
    expect(reordered[0].date).toBe('2025-07-02');
    // Fuel stops untouched
    expect(fuel1.time).toBeUndefined();
    expect(fuel2.time).toBeUndefined();

    const nextTimeline = buildUnifiedTripTimeline(trip, reordered, [fuel1, fuel2]);
    expect(nextTimeline.map((e) => e.id)).toEqual(['fuel:f1', 'wp:wp-camp', 'fuel:f2']);

    // Now add a second waypoint and drag it between f1 and wp-camp
    const twoWaypoints: TripWaypoint[] = [
      ...reordered,
      { id: 'wp-photo', name: 'Moraine Lake', date: '2025-07-02' },
    ];
    const timelineWithTwo = buildUnifiedTripTimeline(trip, twoWaypoints, [fuel1, fuel2]);
    expect(timelineWithTwo.map((e) => e.id)).toEqual([
      'fuel:f1',
      'wp:wp-camp',
      'fuel:f2',
      'wp:wp-photo',
    ]);

    const afterSecondDrag = reorderWaypointInTimeline(timelineWithTwo, twoWaypoints, 'wp-photo', 1);
    const finalTimeline = buildUnifiedTripTimeline(trip, afterSecondDrag, [fuel1, fuel2]);
    expect(finalTimeline.map((e) => e.id)).toEqual([
      'fuel:f1',
      'wp:wp-photo',
      'wp:wp-camp',
      'fuel:f2',
    ]);
  });

  it('aligns date and clears stale time when dragging a waypoint across days', () => {
    const trip = makeTrip();
    const fuelDay1 = makeFuel({ id: 'f-day1', date: '2025-07-01', odometer: 10100 });
    const fuelDay3 = makeFuel({ id: 'f-day3', date: '2025-07-03', odometer: 10900 });
    const waypoints: TripWaypoint[] = [
      { id: 'wp-start', name: 'Start City', date: '2025-07-01' },
      { id: 'wp-end', name: 'Campground', date: '2025-07-03', time: '18:45' },
    ];

    const initialTimeline = buildUnifiedTripTimeline(trip, waypoints, [fuelDay1, fuelDay3]);
    expect(initialTimeline.map((e) => e.id)).toEqual([
      'wp:wp-start',
      'fuel:f-day1',
      'fuel:f-day3',
      'wp:wp-end',
    ]);

    // Drag wp-end (index 3) to gap 0 (before wp-start on Day 1)
    const reordered = reorderWaypointInTimeline(initialTimeline, waypoints, 'wp-end', 0);
    const movedEnd = reordered.find((w) => w.id === 'wp-end')!;
    expect(movedEnd.date).toBe('2025-07-01');
    expect(movedEnd.time).toBeUndefined();

    // Ensure wp-start did not jump past fuelDay1 even though it is no longer index 0
    const nextTimeline = buildUnifiedTripTimeline(trip, reordered, [fuelDay1, fuelDay3]);
    expect(nextTimeline.map((e) => e.id)).toEqual([
      'wp:wp-end',
      'wp:wp-start',
      'fuel:f-day1',
      'fuel:f-day3',
    ]);
  });

  it('clears fuel anchor metadata when a user manually edits date or time, while preserving anchor when unchanged', () => {
    const anchoredWp: TripWaypoint = {
      id: 'wp-1',
      name: 'Scenic Stop',
      date: '2025-07-02',
      anchorExpenseId: 'f1',
      anchorPosition: 'after',
    };

    // Unchanged date/time -> anchor preserved
    const unchanged = applyWaypointDateTimeEdit(anchoredWp, '2025-07-02', '');
    expect(unchanged.anchorExpenseId).toBe('f1');
    expect(unchanged.anchorPosition).toBe('after');

    // Manual time added -> anchor cleared so explicit time takes control
    const timed = applyWaypointDateTimeEdit(anchoredWp, '2025-07-02', '15:15');
    expect(timed.time).toBe('15:15');
    expect(timed.anchorExpenseId).toBeUndefined();
    expect(timed.anchorPosition).toBeUndefined();

    // Manual date changed -> anchor cleared
    const redated = applyWaypointDateTimeEdit(anchoredWp, '2025-07-03', '');
    expect(redated.date).toBe('2025-07-03');
    expect(redated.anchorExpenseId).toBeUndefined();
    expect(redated.anchorPosition).toBeUndefined();
  });
});
