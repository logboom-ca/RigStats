import type { Expense, Trip, Vehicle } from '../types';

export const DEMO_HOUSEHOLD_ID = 'demo-household';
const DEMO_STORAGE_KEY = 'rigstats_demo_state_v2';

export const DEFAULT_VEHICLES_BLUEPRINT = [
  {
    id: 'veh-tundra-2026',
    name: '2026 Toyota Tundra',
    year: 2026,
    make: 'Toyota',
    model: 'Tundra',
    fuelType: 'Regular' as const,
    color: '#C96F43', // Canyon Terracotta
    initialOdometer: 1200,
    isActive: true,
  },
  {
    id: 'veh-4runner-2012',
    name: '2012 Toyota 4Runner',
    year: 2012,
    make: 'Toyota',
    model: '4Runner',
    fuelType: 'Regular' as const,
    color: '#87968D', // Lunar Rock Sage
    initialOdometer: 184200,
    isActive: true,
  },
];

export function createDefaultDemoVehicles(): Vehicle[] {
  const now = new Date().toISOString();
  return DEFAULT_VEHICLES_BLUEPRINT.map((v) => ({
    ...v,
    householdId: DEMO_HOUSEHOLD_ID,
    syncStatus: 'synced' as const,
    createdAt: now,
    updatedAt: now,
  }));
}

function isoDaysAgo(daysAgo: number): string {
  const d = new Date();
  d.setDate(d.getDate() - daysAgo);
  return d.toISOString().slice(0, 10);
}

/**
 * Generates 12 months of realistic Canadian (km, L, CAD $) history for
 * the 2026 Toyota Tundra and 2012 Toyota 4Runner, including:
 * - Full-tank fills, partial top-ups (to validate L/100km accumulation math)
 * - Towing trips on the Tundra (~21-24 L/100km vs ~13.8-15.2 unloaded)
 * - Maintenance invoices (oil changes, winter tires, brakes, service)
 * - 12-month insurance & registration records with coverageMonths for amortization
 */
export function createDemoExpenses(): Expense[] {
  const now = new Date().toISOString();
  const base = {
    householdId: DEMO_HOUSEHOLD_ID,
    syncStatus: 'synced' as const,
    createdAt: now,
    updatedAt: now,
  };

  const rows: Omit<Expense, keyof typeof base>[] = [
    // --- Annual Insurance Policies (12 months coverage for amortization demo) ---
    {
      id: 'exp-tundra-ins-1',
      vehicleId: 'veh-tundra-2026',
      date: isoDaysAgo(330),
      type: 'insurance',
      subCategory: 'Insurance',
      odometer: 1450,
      totalCost: 2280.0,
      coverageMonths: 12,
      vendor: 'Intact Insurance',
      notes: 'Annual comprehensive + collision policy (12 mo)',
      submittedBy: 'Michael',
    },
    {
      id: 'exp-4runner-ins-1',
      vehicleId: 'veh-4runner-2012',
      date: isoDaysAgo(315),
      type: 'insurance',
      subCategory: 'Insurance',
      odometer: 184450,
      totalCost: 1540.0,
      coverageMonths: 12,
      vendor: 'Intact Insurance',
      notes: 'Annual policy renewal (12 mo)',
      submittedBy: 'Sarah',
    },
    {
      id: 'exp-tundra-reg-1',
      vehicleId: 'veh-tundra-2026',
      date: isoDaysAgo(325),
      type: 'operating',
      subCategory: 'Registration/Licensing',
      odometer: 1520,
      totalCost: 145.0,
      coverageMonths: 12,
      vendor: 'Registry Express',
      notes: 'Annual plate renewal',
      submittedBy: 'Michael',
    },
    {
      id: 'exp-4runner-reg-1',
      vehicleId: 'veh-4runner-2012',
      date: isoDaysAgo(290),
      type: 'operating',
      subCategory: 'Registration/Licensing',
      odometer: 185100,
      totalCost: 145.0,
      coverageMonths: 12,
      vendor: 'Registry Express',
      notes: 'Annual plate renewal',
      submittedBy: 'Sarah',
    },

    // --- 2026 Toyota Tundra Fuel & Service Timeline ---
    {
      id: 'exp-tundra-f1',
      vehicleId: 'veh-tundra-2026',
      date: isoDaysAgo(320),
      type: 'fuel',
      odometer: 1820,
      litres: 88.4,
      pricePerLitre: 1.549,
      totalCost: 136.93,
      isFullTank: true,
      fuelGrade: 'Regular',
      towing: false,
      vendor: 'Costco Gas',
      notes: 'Initial baseline full tank',
      submittedBy: 'Michael',
    },
    {
      id: 'exp-tundra-f2',
      vehicleId: 'veh-tundra-2026',
      date: isoDaysAgo(296),
      type: 'fuel',
      odometer: 2445,
      litres: 91.2,
      pricePerLitre: 1.589,
      totalCost: 144.92,
      isFullTank: true,
      fuelGrade: 'Regular',
      towing: false,
      vendor: 'Shell',
      notes: 'Highway + town mix',
      submittedBy: 'Michael',
    },
    {
      id: 'exp-tundra-f3',
      vehicleId: 'veh-tundra-2026',
      date: isoDaysAgo(268),
      type: 'fuel',
      odometer: 3090,
      litres: 92.0,
      pricePerLitre: 1.619,
      totalCost: 148.95,
      isFullTank: true,
      fuelGrade: 'Regular',
      towing: false,
      vendor: 'Petro-Canada',
      notes: 'Cold snap commuting',
      submittedBy: 'Michael',
    },
    {
      id: 'exp-tundra-m1',
      vehicleId: 'veh-tundra-2026',
      date: isoDaysAgo(250),
      type: 'maintenance',
      subCategory: 'Tires',
      odometer: 3420,
      totalCost: 1485.0,
      vendor: 'Kal Tire',
      notes: 'Nokian Hakkapeliitta winter tire set + mount',
      submittedBy: 'Michael',
    },
    // Partial top-up on Tundra before long trip (tests accumulation math!)
    {
      id: 'exp-tundra-f4-partial',
      vehicleId: 'veh-tundra-2026',
      date: isoDaysAgo(238),
      type: 'fuel',
      odometer: 3710,
      litres: 42.5,
      pricePerLitre: 1.659,
      totalCost: 70.51,
      isFullTank: false,
      fuelGrade: 'Regular',
      towing: false,
      vendor: 'Esso',
      notes: 'Quick partial splash before highway run',
      submittedBy: 'Sarah',
    },
    {
      id: 'exp-tundra-f5',
      vehicleId: 'veh-tundra-2026',
      date: isoDaysAgo(222),
      type: 'fuel',
      odometer: 4280,
      litres: 124.8,
      pricePerLitre: 1.629,
      totalCost: 203.3,
      isFullTank: true,
      fuelGrade: 'Regular',
      towing: false,
      vendor: 'Costco Gas',
      notes: 'Full fill-up absorbing earlier partial',
      submittedBy: 'Michael',
    },
    {
      id: 'exp-tundra-f6-tow',
      vehicleId: 'veh-tundra-2026',
      date: isoDaysAgo(195),
      type: 'fuel',
      odometer: 4710,
      litres: 96.8,
      pricePerLitre: 1.719,
      totalCost: 166.4,
      isFullTank: true,
      fuelGrade: 'Mid',
      towing: true,
      vendor: 'Chevron',
      notes: 'Towing 6,500 lb travel trailer to mountain pass',
      submittedBy: 'Michael',
      tripId: 'trip-demo-rockies',
    },
    {
      id: 'exp-tundra-m2',
      vehicleId: 'veh-tundra-2026',
      date: isoDaysAgo(172),
      type: 'maintenance',
      subCategory: 'Oil Change',
      odometer: 5250,
      totalCost: 138.5,
      vendor: 'Toyota Service',
      notes: 'First 0W-20 synthetic oil change + multi-point check',
      submittedBy: 'Michael',
    },
    {
      id: 'exp-tundra-f7',
      vehicleId: 'veh-tundra-2026',
      date: isoDaysAgo(160),
      type: 'fuel',
      odometer: 5420,
      litres: 97.6,
      pricePerLitre: 1.769,
      totalCost: 172.65,
      isFullTank: true,
      fuelGrade: 'Regular',
      towing: false,
      vendor: 'Costco Gas',
      notes: 'Summer highway run, unloaded',
      submittedBy: 'Michael',
      tripId: 'trip-demo-rockies',
    },
    {
      id: 'exp-tundra-f8-tow',
      vehicleId: 'veh-tundra-2026',
      date: isoDaysAgo(132),
      type: 'fuel',
      odometer: 5865,
      litres: 98.4,
      pricePerLitre: 1.819,
      totalCost: 178.99,
      isFullTank: true,
      fuelGrade: 'Premium',
      towing: true,
      vendor: 'Shell',
      notes: 'Lake weekend towing trailer + kayaks',
      submittedBy: 'Michael',
      tripId: 'trip-demo-rockies',
    },
    {
      id: 'exp-tundra-op1',
      vehicleId: 'veh-tundra-2026',
      date: isoDaysAgo(118),
      type: 'operating',
      subCategory: 'Accessories/Upgrades',
      odometer: 6150,
      totalCost: 342.0,
      vendor: 'Action Car & Truck',
      notes: 'All-weather floor liners + bed tie-down cleats',
      submittedBy: 'Michael',
    },
    {
      id: 'exp-tundra-f9',
      vehicleId: 'veh-tundra-2026',
      date: isoDaysAgo(102),
      type: 'fuel',
      odometer: 6590,
      litres: 99.1,
      pricePerLitre: 1.749,
      totalCost: 173.33,
      isFullTank: true,
      fuelGrade: 'Regular',
      towing: false,
      vendor: 'Petro-Canada',
      notes: 'Smooth highway cruise',
      submittedBy: 'Sarah',
    },
    {
      id: 'exp-tundra-f10-tow',
      vehicleId: 'veh-tundra-2026',
      date: isoDaysAgo(74),
      type: 'fuel',
      odometer: 7020,
      litres: 93.2,
      pricePerLitre: 1.699,
      totalCost: 158.35,
      isFullTank: true,
      fuelGrade: 'Mid',
      towing: true,
      vendor: 'Co-op Gas',
      notes: 'Autumn hauling utility trailer with firewood',
      submittedBy: 'Michael',
    },
    {
      id: 'exp-tundra-op2',
      vehicleId: 'veh-tundra-2026',
      date: isoDaysAgo(58),
      type: 'operating',
      subCategory: 'Car Wash',
      odometer: 7340,
      totalCost: 24.5,
      vendor: 'Mint Smartwash',
      notes: 'Undercarriage mud rinse after trail road',
      submittedBy: 'Michael',
    },
    {
      id: 'exp-tundra-f11',
      vehicleId: 'veh-tundra-2026',
      date: isoDaysAgo(42),
      type: 'fuel',
      odometer: 7740,
      litres: 101.8,
      pricePerLitre: 1.629,
      totalCost: 165.83,
      isFullTank: true,
      fuelGrade: 'Regular',
      towing: false,
      vendor: 'Costco Gas',
      notes: 'Daily commute + hardware store runs',
      submittedBy: 'Michael',
    },
    {
      id: 'exp-tundra-m3',
      vehicleId: 'veh-tundra-2026',
      date: isoDaysAgo(26),
      type: 'maintenance',
      subCategory: 'Scheduled Service',
      odometer: 8120,
      totalCost: 264.0,
      vendor: 'Toyota Service',
      notes: '8,000 km service + tire rotation + cabin filter',
      submittedBy: 'Michael',
    },
    {
      id: 'exp-tundra-f12',
      vehicleId: 'veh-tundra-2026',
      date: isoDaysAgo(10),
      type: 'fuel',
      odometer: 8450,
      litres: 103.5,
      pricePerLitre: 1.599,
      totalCost: 165.5,
      isFullTank: true,
      fuelGrade: 'Regular',
      towing: false,
      vendor: 'Shell',
      notes: 'Cold morning warm-ups included',
      submittedBy: 'Michael',
    },

    // --- 2012 Toyota 4Runner Fuel & Service Timeline ---
    {
      id: 'exp-4r-f1',
      vehicleId: 'veh-4runner-2012',
      date: isoDaysAgo(310),
      type: 'fuel',
      odometer: 184600,
      litres: 68.5,
      pricePerLitre: 1.559,
      totalCost: 106.79,
      isFullTank: true,
      fuelGrade: 'Regular',
      towing: false,
      vendor: 'Costco Gas',
      notes: 'Baseline full fill-up',
      submittedBy: 'Sarah',
    },
    {
      id: 'exp-4r-f2',
      vehicleId: 'veh-4runner-2012',
      date: isoDaysAgo(282),
      type: 'fuel',
      odometer: 185185,
      litres: 73.2,
      pricePerLitre: 1.599,
      totalCost: 117.05,
      isFullTank: true,
      fuelGrade: 'Regular',
      towing: false,
      vendor: 'Esso',
      notes: 'City winter driving',
      submittedBy: 'Sarah',
    },
    {
      id: 'exp-4r-m1',
      vehicleId: 'veh-4runner-2012',
      date: isoDaysAgo(260),
      type: 'maintenance',
      subCategory: 'Brakes',
      odometer: 185510,
      totalCost: 695.0,
      vendor: 'Alpine Auto Tech',
      notes: 'Rear rotors, ceramic pads, and brake fluid flush',
      submittedBy: 'Michael',
    },
    {
      id: 'exp-4r-f3',
      vehicleId: 'veh-4runner-2012',
      date: isoDaysAgo(245),
      type: 'fuel',
      odometer: 185790,
      litres: 74.1,
      pricePerLitre: 1.639,
      totalCost: 121.45,
      isFullTank: true,
      fuelGrade: 'Regular',
      towing: false,
      vendor: 'Shell',
      notes: 'Mixed town + ski hill highway',
      submittedBy: 'Sarah',
    },
    {
      id: 'exp-4r-f4',
      vehicleId: 'veh-4runner-2012',
      date: isoDaysAgo(210),
      type: 'fuel',
      odometer: 186415,
      litres: 74.8,
      pricePerLitre: 1.679,
      totalCost: 125.59,
      isFullTank: true,
      fuelGrade: 'Regular',
      towing: false,
      vendor: 'Costco Gas',
      notes: 'Spring commuting',
      submittedBy: 'Sarah',
    },
    {
      id: 'exp-4r-m2',
      vehicleId: 'veh-4runner-2012',
      date: isoDaysAgo(188),
      type: 'maintenance',
      subCategory: 'Oil Change',
      odometer: 186780,
      totalCost: 112.0,
      vendor: 'Alpine Auto Tech',
      notes: 'Synthetic oil + transfer case check',
      submittedBy: 'Sarah',
    },
    // Partial fill on 4Runner
    {
      id: 'exp-4r-f5-partial',
      vehicleId: 'veh-4runner-2012',
      date: isoDaysAgo(168),
      type: 'fuel',
      odometer: 186960,
      litres: 31.0,
      pricePerLitre: 1.759,
      totalCost: 54.53,
      isFullTank: false,
      fuelGrade: 'Regular',
      towing: false,
      vendor: 'Petro-Canada',
      notes: 'Half tank before ferry crossing',
      submittedBy: 'Sarah',
      tripId: 'trip-demo-coastal',
    },
    {
      id: 'exp-4r-f6',
      vehicleId: 'veh-4runner-2012',
      date: isoDaysAgo(150),
      type: 'fuel',
      odometer: 187465,
      litres: 92.6,
      pricePerLitre: 1.739,
      totalCost: 161.03,
      isFullTank: true,
      fuelGrade: 'Regular',
      towing: false,
      vendor: 'Costco Gas',
      notes: 'Full tank after coastal trip',
      submittedBy: 'Sarah',
      tripId: 'trip-demo-coastal',
    },
    {
      id: 'exp-4r-op1',
      vehicleId: 'veh-4runner-2012',
      date: isoDaysAgo(135),
      type: 'operating',
      subCategory: 'Parking/Tolls',
      odometer: 187720,
      totalCost: 68.5,
      vendor: 'BC Parks & Ferry',
      notes: 'Weekend park pass + bridge tolls',
      submittedBy: 'Sarah',
      tripId: 'trip-demo-coastal',
    },
    {
      id: 'exp-4r-f7',
      vehicleId: 'veh-4runner-2012',
      date: isoDaysAgo(112),
      type: 'fuel',
      odometer: 188120,
      litres: 75.9,
      pricePerLitre: 1.729,
      totalCost: 131.23,
      isFullTank: true,
      fuelGrade: 'Regular',
      towing: false,
      vendor: 'Chevron',
      notes: 'Backcountry gravel + highway',
      submittedBy: 'Michael',
    },
    {
      id: 'exp-4r-m3',
      vehicleId: 'veh-4runner-2012',
      date: isoDaysAgo(82),
      type: 'maintenance',
      subCategory: 'Parts/DIY',
      odometer: 188540,
      totalCost: 184.25,
      vendor: 'Lordco Auto Parts',
      notes: 'New wiper blades, air filter, and sway bar bushings (DIY)',
      submittedBy: 'Michael',
    },
    {
      id: 'exp-4r-f8',
      vehicleId: 'veh-4runner-2012',
      date: isoDaysAgo(68),
      type: 'fuel',
      odometer: 188760,
      litres: 76.2,
      pricePerLitre: 1.659,
      totalCost: 126.42,
      isFullTank: true,
      fuelGrade: 'Regular',
      towing: false,
      vendor: 'Costco Gas',
      notes: 'Autumn errands & school runs',
      submittedBy: 'Sarah',
    },
    {
      id: 'exp-4r-op2',
      vehicleId: 'veh-4runner-2012',
      date: isoDaysAgo(35),
      type: 'operating',
      subCategory: 'Car Wash',
      odometer: 189140,
      totalCost: 19.0,
      vendor: 'Mint Smartwash',
      notes: 'Exterior wash + wax',
      submittedBy: 'Sarah',
    },
    {
      id: 'exp-4r-f9',
      vehicleId: 'veh-4runner-2012',
      date: isoDaysAgo(16),
      type: 'fuel',
      odometer: 189385,
      litres: 78.4,
      pricePerLitre: 1.609,
      totalCost: 126.15,
      isFullTank: true,
      fuelGrade: 'Regular',
      towing: false,
      vendor: 'Esso',
      notes: 'Winter tires mounted, cooler temps',
      submittedBy: 'Sarah',
    },
  ];

  return rows.map((row) => ({ ...base, ...row }));
}

export function createDemoTrips(): Trip[] {
  const now = new Date().toISOString();
  const base = {
    householdId: DEMO_HOUSEHOLD_ID,
    syncStatus: 'synced' as const,
    createdAt: now,
    updatedAt: now,
  };

  return [
    {
      ...base,
      id: 'trip-demo-rockies',
      vehicleId: 'veh-tundra-2026',
      name: 'Rocky Mountain Trailer Loop',
      category: 'towing',
      status: 'completed',
      startDate: isoDaysAgo(198),
      endDate: isoDaysAgo(130),
      startOdometer: 4280,
      endOdometer: 5865,
      notes: 'Summer 6,500 lb travel trailer loop across mountain passes and lake campsites.',
    },
    {
      ...base,
      id: 'trip-demo-coastal',
      vehicleId: 'veh-4runner-2012',
      name: 'Coastal Ferry & Park Run',
      category: 'road_trip',
      status: 'completed',
      startDate: isoDaysAgo(170),
      endDate: isoDaysAgo(134),
      startOdometer: 186415,
      notes: 'Coastal highway getaway including ferry crossing, park pass, and bridge tolls.',
    },
  ];
}

// --- Local Demo Mode Persistence Helpers ---
export interface DemoStateBundle {
  vehicles: Vehicle[];
  expenses: Expense[];
  trips: Trip[];
}

export function loadDemoState(): DemoStateBundle {
  try {
    const raw = localStorage.getItem(DEMO_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<DemoStateBundle>;
      if (Array.isArray(parsed.vehicles) && Array.isArray(parsed.expenses)) {
        return {
          vehicles: parsed.vehicles,
          expenses: parsed.expenses,
          trips: Array.isArray(parsed.trips) ? parsed.trips : createDemoTrips(),
        };
      }
    }
  } catch {
    // fallback to seed
  }
  const seeded: DemoStateBundle = {
    vehicles: createDefaultDemoVehicles(),
    expenses: createDemoExpenses(),
    trips: createDemoTrips(),
  };
  saveDemoState(seeded.vehicles, seeded.expenses, seeded.trips);
  return seeded;
}

export function saveDemoState(vehicles: Vehicle[], expenses: Expense[], trips: Trip[]): void {
  try {
    localStorage.setItem(DEMO_STORAGE_KEY, JSON.stringify({ vehicles, expenses, trips }));
  } catch {
    // ignore storage quota errors in demo mode
  }
}

export function clearDemoExpensesOnly(currentVehicles: Vehicle[]): DemoStateBundle {
  const next: DemoStateBundle = {
    vehicles: currentVehicles,
    expenses: [],
    trips: [],
  };
  saveDemoState(next.vehicles, next.expenses, next.trips);
  return next;
}

export function resetDemoToSampleData(): DemoStateBundle {
  const fresh: DemoStateBundle = {
    vehicles: createDefaultDemoVehicles(),
    expenses: createDemoExpenses(),
    trips: createDemoTrips(),
  };
  saveDemoState(fresh.vehicles, fresh.expenses, fresh.trips);
  return fresh;
}

