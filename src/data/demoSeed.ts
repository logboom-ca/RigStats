import type {
  Expense,
  MaintenancePlanItem,
  TireEvent,
  TireSet,
  Trip,
  Vehicle,
} from '../types';
import { MANUFACTURER_MAINTENANCE_PRESETS } from './maintenancePresets';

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
    purchasePrice: 68950,
    purchaseCurrency: 'CAD' as const,
    purchaseDealer: 'OpenRoad Toyota',
    vin: '5TFJA5DB9TX048219',
    licensePlate: 'TRD-26T',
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
    purchasePrice: 24500,
    purchaseCurrency: 'CAD' as const,
    purchaseDealer: 'Private Sale · Kelowna, BC',
    vin: 'JTEBU5JR7C5081942',
    licensePlate: '4RN-12X',
    isActive: true,
  },
];

export function createDefaultDemoVehicles(): Vehicle[] {
  const now = new Date().toISOString();
  return DEFAULT_VEHICLES_BLUEPRINT.map((v) => {
    const purchaseDate = v.id === 'veh-tundra-2026' ? isoDaysAgo(340) : isoDaysAgo(1420);
    return {
      ...v,
      initialOdometerDate: v.id === 'veh-tundra-2026' ? purchaseDate : isoDaysAgo(320),
      purchaseDate,
      householdId: DEMO_HOUSEHOLD_ID,
      syncStatus: 'synced' as const,
      createdAt: now,
      updatedAt: now,
    };
  });
}

function isoDaysAgo(daysAgo: number): string {
  const d = new Date();
  d.setDate(d.getDate() - daysAgo);
  return d.toISOString().slice(0, 10);
}

function isoDaysFromNow(daysAhead: number): string {
  const d = new Date();
  d.setDate(d.getDate() + daysAhead);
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
      warrantyExpires: isoDaysFromNow(480),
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
      nextDueOdometer: 13250,
      nextDueDate: isoDaysFromNow(22),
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
      brand: 'WeatherTech',
      notes: 'All-Weather Floor Mats + bed tie-down cleats',
      submittedBy: 'Michael',
    },
    {
      id: 'exp-tundra-acc-canopy',
      vehicleId: 'veh-tundra-2026',
      date: isoDaysAgo(285),
      type: 'operating',
      subCategory: 'Accessories/Upgrades',
      odometer: 2680,
      totalCost: 3650.0,
      vendor: 'Canopy West Truck Accessories',
      brand: 'Leer',
      notes: 'Truck Canopy / Camper Shell — color-matched 100XR with sliding side windows',
      submittedBy: 'Michael',
    },
    {
      id: 'exp-tundra-acc-steps',
      vehicleId: 'veh-tundra-2026',
      date: isoDaysAgo(275),
      type: 'operating',
      subCategory: 'Accessories/Upgrades',
      odometer: 2890,
      totalCost: 785.0,
      vendor: 'OpenRoad Toyota',
      brand: 'Toyota OEM',
      notes: 'Running Boards / Side Steps — cast aluminum crewmax boards',
      submittedBy: 'Michael',
    },
    {
      id: 'exp-tundra-cons-wipers',
      vehicleId: 'veh-tundra-2026',
      date: isoDaysAgo(38),
      type: 'maintenance',
      subCategory: 'Consumables',
      odometer: 7890,
      totalCost: 74.95,
      vendor: 'Canadian Tire',
      brand: 'Bosch Icon',
      notes: 'Wiper Blades (front pair 26"/22") + -40°C winter washer fluid',
      submittedBy: 'Michael',
      nextDueDate: isoDaysFromNow(327),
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
      nextDueOdometer: 16120,
      nextDueDate: isoDaysFromNow(155),
      warrantyExpires: isoDaysFromNow(339),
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
      warrantyExpires: isoDaysFromNow(18),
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
      nextDueOdometer: 189800,
      nextDueDate: isoDaysAgo(4),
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
      subCategory: 'Consumables',
      odometer: 188540,
      totalCost: 89.5,
      vendor: 'Lordco Auto Parts',
      brand: 'Bosch / Fram',
      notes: 'Wiper Blades (front & rear), Cabin Air Filter, and Washer Fluid',
      submittedBy: 'Michael',
      nextDueDate: isoDaysFromNow(283),
    },
    {
      id: 'exp-4r-acc-mats',
      vehicleId: 'veh-4runner-2012',
      date: isoDaysAgo(220),
      type: 'operating',
      subCategory: 'Accessories/Upgrades',
      odometer: 186100,
      totalCost: 268.0,
      vendor: 'Action Car & Truck',
      brand: 'Husky Liners',
      notes: 'All-Weather Floor Mats + rear cargo tray',
      submittedBy: 'Sarah',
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

export function createDemoTireSets(): TireSet[] {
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
      id: 'tire-tundra-winter',
      vehicleId: 'veh-tundra-2026',
      name: 'Nokian Hakkapeliitta LT3 (Winter)',
      season: 'winter',
      brand: 'Nokian',
      model: 'Hakkapeliitta LT3',
      size: '265/70R18',
      dotCode: '3425',
      purchaseDate: isoDaysAgo(250),
      purchaseCost: 1485,
      warrantyKm: 65000,
      rotationIntervalKm: 8000,
      initialTreadDepthMm: 10.5,
      status: 'mounted',
      notes: 'Studless winter set on dedicated 18" steel wheels.',
    },
    {
      ...base,
      id: 'tire-tundra-allseason',
      vehicleId: 'veh-tundra-2026',
      name: 'Bridgestone Dueler H/T (All-Season)',
      season: 'all_season',
      brand: 'Bridgestone',
      model: 'Dueler H/T 685',
      size: '265/70R18',
      dotCode: '1825',
      purchaseDate: isoDaysAgo(340),
      warrantyKm: 80000,
      rotationIntervalKm: 10000,
      initialTreadDepthMm: 9.5,
      status: 'stored',
      notes: 'Factory OEM all-season set stored on garage rack.',
    },
    {
      ...base,
      id: 'tire-4r-winter',
      vehicleId: 'veh-4runner-2012',
      name: 'Michelin X-Ice Snow SUV (Winter)',
      season: 'winter',
      brand: 'Michelin',
      model: 'X-Ice Snow SUV',
      size: '265/70R17',
      dotCode: '4124',
      purchaseDate: isoDaysAgo(380),
      purchaseCost: 1290,
      warrantyKm: 60000,
      rotationIntervalKm: 8000,
      initialTreadDepthMm: 9.0,
      status: 'mounted',
      notes: 'Dedicated winter set with TPMS cloned.',
    },
    {
      ...base,
      id: 'tire-4r-allseason',
      vehicleId: 'veh-4runner-2012',
      name: 'Falken Wildpeak A/T3W (All-Season)',
      season: 'all_season',
      brand: 'Falken',
      model: 'Wildpeak A/T3W',
      size: '265/70R17',
      dotCode: '2223',
      purchaseDate: isoDaysAgo(520),
      purchaseCost: 1180,
      warrantyKm: 88000,
      rotationIntervalKm: 10000,
      initialTreadDepthMm: 11.0,
      status: 'stored',
      notes: '3PMSF all-season/all-terrain set stored in shed.',
    },
  ];
}

export function createDemoTireEvents(): TireEvent[] {
  const now = new Date().toISOString();
  const base = {
    householdId: DEMO_HOUSEHOLD_ID,
    syncStatus: 'synced' as const,
    createdAt: now,
    updatedAt: now,
  };

  return [
    // Tundra seasonal swaps: All-Season -> Winter -> All-Season -> Winter
    {
      ...base,
      id: 'tev-tundra-1',
      vehicleId: 'veh-tundra-2026',
      tireSetId: 'tire-tundra-allseason',
      eventType: 'mount',
      date: isoDaysAgo(330),
      time: '10:15',
      odometer: 1200,
      treadDepthFL: 9.5,
      treadDepthFR: 9.5,
      treadDepthRL: 9.5,
      treadDepthRR: 9.5,
      notes: 'Factory delivery baseline on OEM All-Seasons.',
      submittedBy: 'Michael',
    },
    {
      ...base,
      id: 'tev-tundra-2',
      vehicleId: 'veh-tundra-2026',
      tireSetId: 'tire-tundra-allseason',
      eventType: 'remove',
      date: isoDaysAgo(250),
      time: '14:30',
      odometer: 3420,
      treadDepthFL: 9.1,
      treadDepthFR: 9.1,
      treadDepthRL: 9.2,
      treadDepthRR: 9.2,
      notes: 'Removed for winter season, washed and stacked.',
      submittedBy: 'Michael',
    },
    {
      ...base,
      id: 'tev-tundra-3',
      vehicleId: 'veh-tundra-2026',
      tireSetId: 'tire-tundra-winter',
      eventType: 'mount',
      date: isoDaysAgo(250),
      time: '14:45',
      odometer: 3420,
      treadDepthFL: 10.5,
      treadDepthFR: 10.5,
      treadDepthRL: 10.5,
      treadDepthRR: 10.5,
      rotationPattern: 'Seasonal Swap',
      notes: 'Installed new Nokian winter set at Kal Tire, torqued to 131 Nm.',
      submittedBy: 'Michael',
    },
    {
      ...base,
      id: 'tev-tundra-4',
      vehicleId: 'veh-tundra-2026',
      tireSetId: 'tire-tundra-winter',
      eventType: 'remove',
      date: isoDaysAgo(180),
      time: '09:20',
      odometer: 5100,
      treadDepthFL: 10.1,
      treadDepthFR: 10.1,
      treadDepthRL: 10.2,
      treadDepthRR: 10.2,
      notes: 'Spring changeover — minimal wear after first winter.',
      submittedBy: 'Michael',
    },
    {
      ...base,
      id: 'tev-tundra-5',
      vehicleId: 'veh-tundra-2026',
      tireSetId: 'tire-tundra-allseason',
      eventType: 'mount',
      date: isoDaysAgo(180),
      time: '09:40',
      odometer: 5100,
      treadDepthFL: 9.1,
      treadDepthFR: 9.1,
      treadDepthRL: 9.2,
      treadDepthRR: 9.2,
      rotationPattern: 'Front-to-Rear',
      notes: 'Reinstalled OEM All-Seasons rotated front-to-rear.',
      submittedBy: 'Michael',
    },
    {
      ...base,
      id: 'tev-tundra-6',
      vehicleId: 'veh-tundra-2026',
      tireSetId: 'tire-tundra-allseason',
      eventType: 'remove',
      date: isoDaysAgo(32),
      time: '16:10',
      odometer: 7980,
      treadDepthFL: 8.6,
      treadDepthFR: 8.5,
      treadDepthRL: 8.7,
      treadDepthRR: 8.7,
      notes: 'Removed All-Seasons ahead of mountain pass snow.',
      submittedBy: 'Michael',
    },
    {
      ...base,
      id: 'tev-tundra-7',
      vehicleId: 'veh-tundra-2026',
      tireSetId: 'tire-tundra-winter',
      eventType: 'mount',
      date: isoDaysAgo(32),
      time: '16:35',
      odometer: 7980,
      treadDepthFL: 10.1,
      treadDepthFR: 10.1,
      treadDepthRL: 10.2,
      treadDepthRR: 10.2,
      rotationPattern: 'Front-to-Rear',
      notes: 'Reinstalled Nokian winters rotated front-to-rear, 35 PSI cold.',
      submittedBy: 'Michael',
    },

    // 4Runner seasonal swaps
    {
      ...base,
      id: 'tev-4r-1',
      vehicleId: 'veh-4runner-2012',
      tireSetId: 'tire-4r-winter',
      eventType: 'mount',
      date: isoDaysAgo(310),
      time: '11:00',
      odometer: 184200,
      treadDepthFL: 8.8,
      treadDepthFR: 8.8,
      treadDepthRL: 8.9,
      treadDepthRR: 8.9,
      notes: 'Winter set mounted for ski season.',
      submittedBy: 'Sarah',
    },
    {
      ...base,
      id: 'tev-4r-2',
      vehicleId: 'veh-4runner-2012',
      tireSetId: 'tire-4r-winter',
      eventType: 'remove',
      date: isoDaysAgo(195),
      time: '15:15',
      odometer: 186600,
      treadDepthFL: 8.2,
      treadDepthFR: 8.2,
      treadDepthRL: 8.4,
      treadDepthRR: 8.4,
      notes: 'Removed winter set for spring.',
      submittedBy: 'Sarah',
    },
    {
      ...base,
      id: 'tev-4r-3',
      vehicleId: 'veh-4runner-2012',
      tireSetId: 'tire-4r-allseason',
      eventType: 'mount',
      date: isoDaysAgo(195),
      time: '15:40',
      odometer: 186600,
      treadDepthFL: 9.4,
      treadDepthFR: 9.3,
      treadDepthRL: 9.5,
      treadDepthRR: 9.5,
      rotationPattern: 'X-Pattern',
      notes: 'Reinstalled Wildpeaks with X-pattern rotation.',
      submittedBy: 'Michael',
    },
    {
      ...base,
      id: 'tev-4r-4',
      vehicleId: 'veh-4runner-2012',
      tireSetId: 'tire-4r-allseason',
      eventType: 'remove',
      date: isoDaysAgo(24),
      time: '13:05',
      odometer: 189220,
      treadDepthFL: 8.9,
      treadDepthFR: 8.8,
      treadDepthRL: 9.0,
      treadDepthRR: 9.0,
      notes: 'Stored All-Seasons clean and marked FL/FR/RL/RR.',
      submittedBy: 'Michael',
    },
    {
      ...base,
      id: 'tev-4r-5',
      vehicleId: 'veh-4runner-2012',
      tireSetId: 'tire-4r-winter',
      eventType: 'mount',
      date: isoDaysAgo(24),
      time: '13:30',
      odometer: 189220,
      treadDepthFL: 8.2,
      treadDepthFR: 8.2,
      treadDepthRL: 8.4,
      treadDepthRR: 8.4,
      rotationPattern: 'Front-to-Rear',
      notes: 'Mounted Michelin X-Ice winters, re-torqued after 100 km.',
      submittedBy: 'Michael',
    },
  ];
}

export function createDemoMaintenancePlans(): MaintenancePlanItem[] {
  const now = new Date().toISOString();
  const tundraPreset = MANUFACTURER_MAINTENANCE_PRESETS[0];
  const fourRunnerPreset =
    MANUFACTURER_MAINTENANCE_PRESETS.find((p) => p.id === 'toyota-4runner-v6') || tundraPreset;
  const items: MaintenancePlanItem[] = [];

  // 2026 Tundra — Toyota Canada Standard Schedule (16,000 km oil, 8,000 km rotations, 64k turbo plugs)
  tundraPreset.items.forEach((tpl, idx) => {
    items.push({
      id: `mplan-tundra-${idx + 1}`,
      householdId: DEMO_HOUSEHOLD_ID,
      vehicleId: 'veh-tundra-2026',
      presetId: tundraPreset.id,
      title: tpl.title,
      subCategory: tpl.subCategory,
      intervalKm: tpl.intervalKm,
      intervalMonths: tpl.intervalMonths,
      matchKeywords: tpl.matchKeywords,
      notes: tpl.notes,
      isEnabled: true,
      sortOrder: idx,
      syncStatus: 'synced',
      createdAt: now,
      updatedAt: now,
    });
  });

  // 2012 4Runner — Toyota Canada 5th-Gen 4Runner 4.0L V6 Schedule (8,000 km oil & driveshaft grease, 192k plugs)
  fourRunnerPreset.items.forEach((tpl, idx) => {
    let lastDoneOdometer: number | undefined;
    let lastDoneDate: string | undefined;

    if (tpl.title.includes('Differential')) {
      lastDoneOdometer = 144000;
      lastDoneDate = isoDaysAgo(820);
    } else if (tpl.title.includes('Transfer Case')) {
      lastDoneOdometer = 144000;
      lastDoneDate = isoDaysAgo(820);
    } else if (tpl.title.includes('Transmission')) {
      lastDoneOdometer = 152000;
      lastDoneDate = isoDaysAgo(680);
    } else if (tpl.title.includes('Spark Plugs')) {
      lastDoneOdometer = 160000;
      lastDoneDate = isoDaysAgo(540);
    } else if (tpl.title.includes('Coolant')) {
      lastDoneOdometer = 160000;
      lastDoneDate = isoDaysAgo(540);
    } else if (tpl.title.includes('Cabin Air Filter')) {
      lastDoneOdometer = 172000;
      lastDoneDate = isoDaysAgo(410);
    }

    items.push({
      id: `mplan-4r-${idx + 1}`,
      householdId: DEMO_HOUSEHOLD_ID,
      vehicleId: 'veh-4runner-2012',
      presetId: fourRunnerPreset.id,
      title: tpl.title,
      subCategory: tpl.subCategory,
      intervalKm: tpl.intervalKm,
      intervalMonths: tpl.intervalMonths,
      ...(lastDoneOdometer !== undefined ? { lastDoneOdometer } : {}),
      ...(lastDoneDate ? { lastDoneDate } : {}),
      matchKeywords: tpl.matchKeywords,
      notes: tpl.notes,
      isEnabled: true,
      sortOrder: idx,
      syncStatus: 'synced',
      createdAt: now,
      updatedAt: now,
    });
  });

  return items;
}

// --- Local Demo Mode Persistence Helpers ---
export interface DemoStateBundle {
  vehicles: Vehicle[];
  expenses: Expense[];
  trips: Trip[];
  tireSets: TireSet[];
  tireEvents: TireEvent[];
  maintenancePlans: MaintenancePlanItem[];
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
          tireSets: Array.isArray(parsed.tireSets) ? parsed.tireSets : createDemoTireSets(),
          tireEvents: Array.isArray(parsed.tireEvents) ? parsed.tireEvents : createDemoTireEvents(),
          maintenancePlans: Array.isArray(parsed.maintenancePlans)
            ? parsed.maintenancePlans
            : createDemoMaintenancePlans(),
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
    tireSets: createDemoTireSets(),
    tireEvents: createDemoTireEvents(),
    maintenancePlans: createDemoMaintenancePlans(),
  };
  saveDemoState(
    seeded.vehicles,
    seeded.expenses,
    seeded.trips,
    seeded.tireSets,
    seeded.tireEvents,
    seeded.maintenancePlans
  );
  return seeded;
}

export function saveDemoState(
  vehicles: Vehicle[],
  expenses: Expense[],
  trips: Trip[],
  tireSets: TireSet[] = [],
  tireEvents: TireEvent[] = [],
  maintenancePlans?: MaintenancePlanItem[]
): void {
  try {
    let plansToSave = maintenancePlans;
    if (plansToSave === undefined) {
      const existingRaw = localStorage.getItem(DEMO_STORAGE_KEY);
      if (existingRaw) {
        const parsed = JSON.parse(existingRaw) as Partial<DemoStateBundle>;
        plansToSave = Array.isArray(parsed.maintenancePlans) ? parsed.maintenancePlans : [];
      } else {
        plansToSave = [];
      }
    }
    localStorage.setItem(
      DEMO_STORAGE_KEY,
      JSON.stringify({ vehicles, expenses, trips, tireSets, tireEvents, maintenancePlans: plansToSave })
    );
  } catch {
    // ignore storage quota errors in demo mode
  }
}

export function clearDemoExpensesOnly(
  currentVehicles: Vehicle[],
  currentTireSets: TireSet[] = [],
  currentTireEvents: TireEvent[] = [],
  currentMaintenancePlans: MaintenancePlanItem[] = []
): DemoStateBundle {
  const next: DemoStateBundle = {
    vehicles: currentVehicles,
    expenses: [],
    trips: [],
    tireSets: currentTireSets,
    tireEvents: currentTireEvents,
    maintenancePlans: currentMaintenancePlans,
  };
  saveDemoState(
    next.vehicles,
    next.expenses,
    next.trips,
    next.tireSets,
    next.tireEvents,
    next.maintenancePlans
  );
  return next;
}

export function resetDemoToSampleData(): DemoStateBundle {
  const fresh: DemoStateBundle = {
    vehicles: createDefaultDemoVehicles(),
    expenses: createDemoExpenses(),
    trips: createDemoTrips(),
    tireSets: createDemoTireSets(),
    tireEvents: createDemoTireEvents(),
    maintenancePlans: createDemoMaintenancePlans(),
  };
  saveDemoState(
    fresh.vehicles,
    fresh.expenses,
    fresh.trips,
    fresh.tireSets,
    fresh.tireEvents,
    fresh.maintenancePlans
  );
  return fresh;
}

