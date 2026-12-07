import type {
  Attachment,
  ChecklistRun,
  ChecklistRunItemResult,
  ChecklistTemplate,
  Expense,
  MaintenancePlanItem,
  PartInventoryItem,
  TireEvent,
  TireSet,
  Trip,
  TripWaypoint,
  Vehicle,
  VehicleIssue,
  WearItem,
} from '../types';
import {
  CHECKLIST_STARTER_PRESETS,
  serializeChecklistItems,
  serializeChecklistResults,
} from './checklists';
import { MANUFACTURER_MAINTENANCE_PRESETS } from './maintenancePresets';
import { serializeVehicleSpecs, VEHICLE_SPEC_TEMPLATES } from './vehicleSpecs';

export const DEMO_HOUSEHOLD_ID = 'demo-household';
const DEMO_STORAGE_KEY = 'rigstats_demo_state_v3';

function getDemoSpecSeed(templateId: string): { specsJson?: string; notes: string } {
  const tpl = VEHICLE_SPEC_TEMPLATES.find((t) => t.id === templateId);
  if (!tpl) return { notes: '' };
  return {
    specsJson: serializeVehicleSpecs(tpl.specs),
    notes: tpl.defaultNotes || '',
  };
}

export const DEFAULT_VEHICLES_BLUEPRINT = [
  {
    id: 'veh-tundra-2026',
    vehicleType: 'vehicle' as const,
    name: '2026 Toyota Tundra',
    year: 2026,
    make: 'Toyota',
    model: 'Tundra',
    fuelType: 'Regular' as const,
    fuelTankCapacityLitres: 122,
    color: '#C96F43',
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
    vehicleType: 'vehicle' as const,
    name: '2012 Toyota 4Runner',
    year: 2012,
    make: 'Toyota',
    model: '4Runner',
    fuelType: 'Regular' as const,
    fuelTankCapacityLitres: 87,
    color: '#87968D',
    initialOdometer: 184200,
    purchasePrice: 24500,
    purchaseCurrency: 'CAD' as const,
    purchaseDealer: 'Private Sale · Kelowna, BC',
    vin: 'JTEBU5JR7C5081942',
    licensePlate: '4RN-12X',
    isActive: true,
  },
  {
    id: 'veh-trailer-escape',
    vehicleType: 'trailer' as const,
    name: '2024 Escape 19 Travel Trailer',
    year: 2024,
    make: 'Escape',
    model: '19TB Fiberglass',
    fuelType: 'Regular' as const,
    color: '#5C6B63',
    initialOdometer: 0,
    purchasePrice: 46500,
    purchaseCurrency: 'CAD' as const,
    purchaseDealer: 'Escape Trailer · Chilliwack, BC',
    vin: '2E919TB24R1042811',
    licensePlate: 'TRL-19E',
    isActive: true,
  },
];

export function createDefaultDemoVehicles(): Vehicle[] {
  const now = new Date().toISOString();
  return DEFAULT_VEHICLES_BLUEPRINT.map((v) => {
    const purchaseDate =
      v.id === 'veh-tundra-2026'
        ? isoDaysAgo(340)
        : v.id === 'veh-trailer-escape'
        ? isoDaysAgo(410)
        : isoDaysAgo(1420);
    const specSeed =
      v.id === 'veh-tundra-2026'
        ? getDemoSpecSeed('toyota-tundra-3g')
        : v.id === 'veh-4runner-2012'
        ? getDemoSpecSeed('toyota-4runner-5g')
        : getDemoSpecSeed('travel-trailer-single-axle');
    return {
      ...v,
      ...(specSeed.specsJson ? { specsJson: specSeed.specsJson } : {}),
      notes: specSeed.notes,
      initialOdometerDate: v.id === 'veh-tundra-2026' ? purchaseDate : isoDaysAgo(320),
      purchaseDate,
      householdId: DEMO_HOUSEHOLD_ID,
      version: 1,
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

export function createDemoExpenses(): Expense[] {
  const now = new Date().toISOString();
  const base = {
    householdId: DEMO_HOUSEHOLD_ID,
    version: 1,
    syncStatus: 'synced' as const,
    createdAt: now,
    updatedAt: now,
  };

  const rows: Omit<Expense, keyof typeof base>[] = [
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

    // --- 2026 Toyota Tundra ---
    {
      id: 'exp-tundra-f1',
      vehicleId: 'veh-tundra-2026',
      date: isoDaysAgo(320),
      type: 'fuel',
      odometer: 1820,
      litres: 88.4,
      originalVolumeUnit: 'L',
      pricePerLitre: 1.549,
      totalCost: 136.93,
      isFullTank: true,
      fuelGrade: 'Regular',
      towing: false,
      isOffRoad: false,
      vendor: 'Costco Gas · Kelowna',
      brand: 'Costco Gas',
      latitude: 49.888,
      longitude: -119.496,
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
      originalVolumeUnit: 'L',
      pricePerLitre: 1.589,
      pumpDiscountPerLitre: 0.03,
      totalCost: 142.18,
      isFullTank: true,
      fuelGrade: 'Regular',
      towing: false,
      isOffRoad: false,
      vendor: 'Shell · Kamloops',
      brand: 'Shell',
      latitude: 50.6745,
      longitude: -120.3273,
      notes: 'Highway + town mix (3¢/L AMA member discount)',
      submittedBy: 'Michael',
    },
    {
      id: 'exp-tundra-f3',
      vehicleId: 'veh-tundra-2026',
      date: isoDaysAgo(268),
      type: 'fuel',
      odometer: 3090,
      litres: 92.0,
      originalVolumeUnit: 'L',
      pricePerLitre: 1.619,
      totalCost: 148.95,
      isFullTank: true,
      fuelGrade: 'Regular',
      towing: false,
      isOffRoad: false,
      vendor: 'Petro-Canada · Vernon',
      brand: 'Petro-Canada',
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
    {
      id: 'exp-tundra-f4-partial',
      vehicleId: 'veh-tundra-2026',
      date: isoDaysAgo(238),
      type: 'fuel',
      odometer: 3710,
      litres: 42.5,
      originalVolumeUnit: 'L',
      pricePerLitre: 1.659,
      totalCost: 70.51,
      isFullTank: false,
      fuelGrade: 'Regular',
      towing: false,
      isOffRoad: false,
      vendor: 'Esso · Salmon Arm',
      brand: 'Esso',
      notes: 'Quick partial splash before highway run',
      submittedBy: 'Sarah',
    },
    {
      id: 'exp-tundra-f5',
      vehicleId: 'veh-tundra-2026',
      date: isoDaysAgo(222),
      type: 'fuel',
      odometer: 4280,
      litres: 118.4,
      originalVolumeUnit: 'L',
      pricePerLitre: 1.629,
      totalCost: 192.87,
      isFullTank: true,
      fuelGrade: 'Regular',
      towing: false,
      isOffRoad: false,
      vendor: 'Costco Gas · Kelowna',
      brand: 'Costco Gas',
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
      originalVolumeUnit: 'L',
      pricePerLitre: 1.719,
      totalCost: 166.4,
      isFullTank: true,
      fuelGrade: 'Mid',
      towing: true,
      isOffRoad: false,
      trailerId: 'veh-trailer-escape',
      vendor: 'Chevron · Revelstoke',
      brand: 'Chevron',
      latitude: 50.9981,
      longitude: -118.1957,
      notes: 'Towing Escape 19 travel trailer over Rogers Pass',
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
      maintenancePlanIds: ['mplan-tundra-1'],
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
      originalVolumeUnit: 'L',
      pricePerLitre: 1.769,
      totalCost: 172.65,
      isFullTank: true,
      fuelGrade: 'Regular',
      towing: false,
      isOffRoad: false,
      vendor: 'Petro-Canada · Golden',
      brand: 'Petro-Canada',
      latitude: 51.2986,
      longitude: -116.9631,
      notes: 'Day loop around Yoho unhitched',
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
      originalVolumeUnit: 'L',
      pricePerLitre: 1.819,
      totalCost: 178.99,
      isFullTank: true,
      fuelGrade: 'Premium',
      towing: true,
      isOffRoad: false,
      trailerId: 'veh-trailer-escape',
      vendor: 'Shell · Banff',
      brand: 'Shell',
      latitude: 51.1784,
      longitude: -115.5708,
      notes: 'Banff & Lake Louise towing Escape 19 trailer',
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
    // Sample US border fill-up (US Gallons + USD -> CAD conversion)
    {
      id: 'exp-tundra-f9-us',
      vehicleId: 'veh-tundra-2026',
      date: isoDaysAgo(102),
      type: 'fuel',
      odometer: 6590,
      litres: 99.18,
      originalVolume: 26.2,
      originalVolumeUnit: 'gal',
      pricePerLitre: 1.498,
      totalCost: 148.57,
      currency: 'USD',
      originalTotalCost: 107.66,
      exchangeRateToCad: 1.38,
      isFullTank: true,
      fuelGrade: 'Regular',
      towing: false,
      isOffRoad: false,
      vendor: 'Love\'s · Spokane, WA',
      brand: 'Love\'s',
      latitude: 47.6588,
      longitude: -117.426,
      notes: 'Cross-border US fill-up (26.2 US gal @ US$4.11/gal)',
      submittedBy: 'Sarah',
    },
    {
      id: 'exp-tundra-f10-tow',
      vehicleId: 'veh-tundra-2026',
      date: isoDaysAgo(74),
      type: 'fuel',
      odometer: 7020,
      litres: 93.2,
      originalVolumeUnit: 'L',
      pricePerLitre: 1.699,
      totalCost: 158.35,
      isFullTank: true,
      fuelGrade: 'Mid',
      towing: true,
      isOffRoad: false,
      trailerId: 'veh-trailer-escape',
      vendor: 'Co-op Gas · Penticton',
      brand: 'Co-op',
      notes: 'Autumn weekend towing Escape 19 trailer (standalone haul)',
      submittedBy: 'Michael',
    },
    {
      id: 'exp-tundra-f11-offroad',
      vehicleId: 'veh-tundra-2026',
      date: isoDaysAgo(58),
      type: 'fuel',
      odometer: 7490,
      litres: 89.6,
      originalVolumeUnit: 'L',
      pricePerLitre: 1.649,
      totalCost: 147.75,
      isFullTank: true,
      fuelGrade: 'Regular',
      towing: false,
      isOffRoad: true,
      vendor: 'Husky · Merritt',
      brand: 'Husky / Cenovus',
      notes: '4x4 forest service road & gravel backcountry scouting',
      submittedBy: 'Michael',
    },
    {
      id: 'exp-tundra-op2',
      vehicleId: 'veh-tundra-2026',
      date: isoDaysAgo(56),
      type: 'operating',
      subCategory: 'Car Wash',
      odometer: 7510,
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
      odometer: 7940,
      litres: 67.5,
      originalVolumeUnit: 'L',
      pricePerLitre: 1.629,
      pumpDiscountPerLitre: 0.04,
      totalCost: 107.26,
      isFullTank: true,
      fuelGrade: 'Regular',
      towing: false,
      isOffRoad: false,
      vendor: 'Costco Gas · Kelowna',
      brand: 'Costco Gas',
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
      litres: 78.2,
      originalVolumeUnit: 'L',
      pricePerLitre: 1.599,
      totalCost: 125.04,
      isFullTank: true,
      fuelGrade: 'Regular',
      towing: false,
      isOffRoad: false,
      vendor: 'Shell · Kelowna',
      brand: 'Shell',
      notes: 'Cold morning warm-ups included',
      submittedBy: 'Michael',
    },

    // --- 2012 Toyota 4Runner ---
    {
      id: 'exp-4r-f1',
      vehicleId: 'veh-4runner-2012',
      date: isoDaysAgo(310),
      type: 'fuel',
      odometer: 184600,
      litres: 68.5,
      originalVolumeUnit: 'L',
      pricePerLitre: 1.559,
      totalCost: 106.79,
      isFullTank: true,
      fuelGrade: 'Regular',
      towing: false,
      isOffRoad: false,
      vendor: 'Costco Gas',
      brand: 'Costco Gas',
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
      originalVolumeUnit: 'L',
      pricePerLitre: 1.599,
      totalCost: 117.05,
      isFullTank: true,
      fuelGrade: 'Regular',
      towing: false,
      isOffRoad: false,
      vendor: 'Esso',
      brand: 'Esso',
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
      originalVolumeUnit: 'L',
      pricePerLitre: 1.639,
      totalCost: 121.45,
      isFullTank: true,
      fuelGrade: 'Regular',
      towing: false,
      isOffRoad: false,
      vendor: 'Shell',
      brand: 'Shell',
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
      originalVolumeUnit: 'L',
      pricePerLitre: 1.679,
      totalCost: 125.59,
      isFullTank: true,
      fuelGrade: 'Regular',
      towing: false,
      isOffRoad: false,
      vendor: 'Costco Gas',
      brand: 'Costco Gas',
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
    {
      id: 'exp-4r-f5-partial',
      vehicleId: 'veh-4runner-2012',
      date: isoDaysAgo(168),
      type: 'fuel',
      odometer: 186960,
      litres: 31.0,
      originalVolumeUnit: 'L',
      pricePerLitre: 1.759,
      totalCost: 54.53,
      isFullTank: false,
      fuelGrade: 'Regular',
      towing: false,
      isOffRoad: false,
      vendor: 'Petro-Canada · Horseshoe Bay',
      brand: 'Petro-Canada',
      latitude: 49.376,
      longitude: -123.271,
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
      litres: 72.6,
      originalVolumeUnit: 'L',
      pricePerLitre: 1.739,
      totalCost: 126.25,
      isFullTank: true,
      fuelGrade: 'Regular',
      towing: false,
      isOffRoad: false,
      vendor: 'Costco Gas · Nanaimo',
      brand: 'Costco Gas',
      latitude: 49.222,
      longitude: -124.041,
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
      originalVolumeUnit: 'L',
      pricePerLitre: 1.729,
      totalCost: 131.23,
      isFullTank: true,
      fuelGrade: 'Regular',
      towing: false,
      isOffRoad: true,
      vendor: 'Chevron · Pemberton',
      brand: 'Chevron',
      notes: 'Backcountry gravel + 4-Hi forest roads',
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
      originalVolumeUnit: 'L',
      pricePerLitre: 1.659,
      totalCost: 126.42,
      isFullTank: true,
      fuelGrade: 'Regular',
      towing: false,
      isOffRoad: false,
      vendor: 'Costco Gas',
      brand: 'Costco Gas',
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
      originalVolumeUnit: 'L',
      pricePerLitre: 1.609,
      totalCost: 126.15,
      isFullTank: true,
      fuelGrade: 'Regular',
      towing: false,
      isOffRoad: false,
      vendor: 'Esso',
      brand: 'Esso',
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
    version: 1,
    syncStatus: 'synced' as const,
    createdAt: now,
    updatedAt: now,
  };

  const rockiesWaypoints: TripWaypoint[] = [
    { id: 'wp-r1', name: 'Kelowna, BC', lat: 49.888, lng: -119.496, odometer: 4280 },
    { id: 'wp-r2', name: 'Revelstoke, BC', lat: 50.9981, lng: -118.1957, odometer: 4710 },
    { id: 'wp-r3', name: 'Golden, BC', lat: 51.2986, lng: -116.9631, odometer: 5420 },
    { id: 'wp-r4', name: 'Banff, AB', lat: 51.1784, lng: -115.5708, odometer: 5865 },
  ];

  const coastalWaypoints: TripWaypoint[] = [
    { id: 'wp-c1', name: 'Vancouver, BC', lat: 49.2827, lng: -123.1207, odometer: 186415 },
    { id: 'wp-c2', name: 'Horseshoe Bay Ferry', lat: 49.376, lng: -123.271, odometer: 186960 },
    { id: 'wp-c3', name: 'Nanaimo, BC', lat: 49.222, lng: -124.041, odometer: 187465 },
    { id: 'wp-c4', name: 'Tofino, BC', lat: 49.153, lng: -125.9066, odometer: 187720 },
  ];

  return [
    {
      ...base,
      id: 'trip-demo-rockies',
      vehicleId: 'veh-tundra-2026',
      trailerId: 'veh-trailer-escape',
      name: 'Rocky Mountain Trailer Loop',
      category: 'towing',
      status: 'completed',
      startDate: isoDaysAgo(198),
      endDate: isoDaysAgo(130),
      startOdometer: 4280,
      endOdometer: 5865,
      towing: true,
      isOffRoad: false,
      waypointsJson: JSON.stringify(rockiesWaypoints),
      notes: 'Summer Escape 19 travel trailer loop across mountain passes and lake campsites.',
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
      endOdometer: 187720,
      towing: false,
      isOffRoad: false,
      waypointsJson: JSON.stringify(coastalWaypoints),
      notes: 'Coastal highway getaway including ferry crossing, park pass, and bridge tolls.',
    },
  ];
}

export function createDemoTireSets(): TireSet[] {
  const now = new Date().toISOString();
  const base = {
    householdId: DEMO_HOUSEHOLD_ID,
    version: 1,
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
      installedDate: isoDaysAgo(32),
      installedTime: '16:35',
      installedOdometer: 7980,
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
      installedDate: isoDaysAgo(24),
      installedTime: '13:30',
      installedOdometer: 189220,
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
      triggerMode: tpl.triggerMode,
      matchKeywords: tpl.matchKeywords,
      notes: tpl.notes,
      isEnabled: true,
      sortOrder: idx,
      version: 1,
      syncStatus: 'synced',
      createdAt: now,
      updatedAt: now,
    });
  });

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
      triggerMode: tpl.triggerMode,
      ...(lastDoneOdometer !== undefined ? { lastDoneOdometer } : {}),
      ...(lastDoneDate ? { lastDoneDate } : {}),
      matchKeywords: tpl.matchKeywords,
      notes: tpl.notes,
      isEnabled: true,
      sortOrder: idx,
      version: 1,
      syncStatus: 'synced',
      createdAt: now,
      updatedAt: now,
    });
  });

  return items;
}

export function createDemoVehicleIssues(): VehicleIssue[] {
  const now = new Date().toISOString();
  const base = {
    householdId: DEMO_HOUSEHOLD_ID,
    version: 1,
    syncStatus: 'synced' as const,
    createdAt: now,
    updatedAt: now,
  };

  return [
    {
      ...base,
      id: 'issue-demo-tundra-sunroof',
      vehicleId: 'veh-tundra-2026',
      title: 'Leaking sunroof near front passenger A-pillar',
      category: 'body_seals',
      severity: 'high',
      status: 'open',
      reportedDate: isoDaysAgo(14),
      reportedOdometer: 8380,
      symptoms:
        'Damp headliner corner and slow water drip along passenger grab handle after heavy overnight rain when parked facing slightly uphill.',
      troubleshootingNotes:
        'Checked front right sunroof drain opening; appears sluggish when pouring small cup of water into tray. Need compressed air / trimmer line clear or dealer seal inspection under warranty.',
      reportedBy: 'Michael',
    },
    {
      ...base,
      id: 'issue-demo-escape-latch',
      vehicleId: 'veh-trailer-escape',
      tripId: 'trip-demo-rockies',
      title: 'Entry door latch sticks after gravel road dust',
      category: 'body_seals',
      severity: 'medium',
      status: 'monitoring',
      reportedDate: isoDaysAgo(42),
      symptoms:
        'Outer paddle handle requires firm tug to release after dusty campground access roads; deadbolt still turns smoothly.',
      troubleshootingNotes:
        'Flushed latch striker with dry PTFE lube before storing for fall. Re-check on next spring shakedown trip.',
      reportedBy: 'Sarah',
    },
    {
      ...base,
      id: 'issue-demo-4r-brake-squeal',
      vehicleId: 'veh-4runner-2012',
      title: 'Rear brake squeal on steep mountain descents',
      category: 'mechanical',
      severity: 'medium',
      status: 'resolved',
      reportedDate: isoDaysAgo(274),
      reportedOdometer: 185290,
      symptoms: 'High-pitched squeal from right rear wheel under light braking when warm.',
      troubleshootingNotes:
        'Wear indicator contacting inner rotor face; replaced rear rotors, ceramic pads, and flushed brake fluid at Alpine Auto Tech.',
      resolvedDate: isoDaysAgo(260),
      resolvedOdometer: 185510,
      resolvedExpenseId: 'exp-4r-m1',
      reportedBy: 'Michael',
    },
  ];
}

export function createDemoChecklistTemplates(): ChecklistTemplate[] {
  const now = new Date().toISOString();
  return CHECKLIST_STARTER_PRESETS.map((preset) => ({
    id: `chk-tpl-${preset.key}`,
    householdId: DEMO_HOUSEHOLD_ID,
    title: preset.title,
    category: preset.category,
    assetScope: preset.assetScope,
    ...(preset.intervalMonths ? { intervalMonths: preset.intervalMonths } : {}),
    ...(preset.intervalKm ? { intervalKm: preset.intervalKm } : {}),
    ...(preset.dueMonth ? { dueMonth: preset.dueMonth } : {}),
    itemsJson: serializeChecklistItems(preset.items),
    isPreset: true,
    version: 1,
    syncStatus: 'synced' as const,
    createdAt: now,
    updatedAt: now,
  }));
}

export function createDemoChecklistRuns(): ChecklistRun[] {
  const now = new Date().toISOString();
  const base = {
    householdId: DEMO_HOUSEHOLD_ID,
    version: 1,
    syncStatus: 'synced' as const,
    createdAt: now,
    updatedAt: now,
  };

  const winterizationPreset = CHECKLIST_STARTER_PRESETS.find(
    (p) => p.key === 'preset-fall-trailer-winterization'
  );
  const batteryPreset = CHECKLIST_STARTER_PRESETS.find(
    (p) => p.key === 'preset-battery-health-check'
  );
  const winterVehiclePreset = CHECKLIST_STARTER_PRESETS.find(
    (p) => p.key === 'preset-winter-vehicle-prep'
  );

  const runs: ChecklistRun[] = [];

  if (winterizationPreset) {
    const results: ChecklistRunItemResult[] = winterizationPreset.items.map((item) => {
      if (item.id === 'w-6') {
        return {
          itemId: item.id,
          section: item.section,
          label: item.label,
          readingLabel: item.readingLabel,
          readingUnit: item.readingUnit,
          guidance: item.guidance,
          status: 'pass',
          reading: '3.0',
          notes: 'Pumped undiluted -50 RV antifreeze highest to lowest through kitchen, bath, shower, toilet & outdoor shower.',
        };
      }
      if (item.id === 'w-10') {
        return {
          itemId: item.id,
          section: item.section,
          label: item.label,
          readingLabel: item.readingLabel,
          readingUnit: item.readingUnit,
          guidance: item.guidance,
          status: 'pass',
          reading: '13.34',
          notes: 'House bank charged to 100%, cables disconnected for winter storage.',
        };
      }
      if (item.id === 'w-12') {
        return {
          itemId: item.id,
          section: item.section,
          label: item.label,
          readingLabel: item.readingLabel,
          readingUnit: item.readingUnit,
          guidance: item.guidance,
          status: 'pass',
          reading: '65',
          notes: 'Tires set to 65 PSI cold with vinyl wheel covers and chocks installed.',
        };
      }
      return {
        itemId: item.id,
        section: item.section,
        label: item.label,
        readingLabel: item.readingLabel,
        readingUnit: item.readingUnit,
        guidance: item.guidance,
        status: 'pass',
      };
    });

    runs.push({
      ...base,
      id: 'chk-run-demo-escape-winterize',
      templateId: `chk-tpl-${winterizationPreset.key}`,
      vehicleId: 'veh-trailer-escape',
      title: winterizationPreset.title,
      status: 'completed',
      startedDate: isoDaysAgo(46),
      completedDate: isoDaysAgo(46),
      resultsJson: serializeChecklistResults(results),
      notes: 'Stored under breathable cover in driveway; moisture tubs placed inside.',
      completedBy: 'Michael',
    });
  }

  if (winterVehiclePreset) {
    const results: ChecklistRunItemResult[] = winterVehiclePreset.items.map((item, idx) => {
      if (item.id === 'wv-1') {
        return {
          itemId: item.id,
          section: item.section,
          label: item.label,
          readingLabel: item.readingLabel,
          readingUnit: item.readingUnit,
          guidance: item.guidance,
          status: 'pass',
          reading: '10.1',
          notes: 'Nokian Hakkapeliitta LT3 mounted at 35 PSI cold.',
        };
      }
      if (item.id === 'wv-2') {
        return {
          itemId: item.id,
          section: item.section,
          label: item.label,
          readingLabel: item.readingLabel,
          readingUnit: item.readingUnit,
          guidance: item.guidance,
          status: 'pass',
          reading: '97',
          notes: 'Re-torqued after 100 km.',
        };
      }
      if (item.id === 'wv-3') {
        return {
          itemId: item.id,
          section: item.section,
          label: item.label,
          readingLabel: item.readingLabel,
          readingUnit: item.readingUnit,
          guidance: item.guidance,
          status: 'pass',
          notes: 'New Bosch Icon blades installed + -40°C washer fluid topped up.',
        };
      }
      if (item.id === 'wv-5') {
        return {
          itemId: item.id,
          section: item.section,
          label: item.label,
          readingLabel: item.readingLabel,
          readingUnit: item.readingUnit,
          guidance: item.guidance,
          status: 'flagged',
          reading: '12.35',
          notes: 'Resting voltage slightly low after cold soak; monitor before mountain trip.',
        };
      }
      return {
        itemId: item.id,
        section: item.section,
        label: item.label,
        readingLabel: item.readingLabel,
        readingUnit: item.readingUnit,
        guidance: item.guidance,
        status: idx < 3 ? 'pass' : 'pending',
      };
    });

    runs.push({
      ...base,
      id: 'chk-run-demo-tundra-winter-prep',
      templateId: `chk-tpl-${winterVehiclePreset.key}`,
      vehicleId: 'veh-tundra-2026',
      title: winterVehiclePreset.title,
      status: 'in_progress',
      startedDate: isoDaysAgo(3),
      odometer: 8450,
      resultsJson: serializeChecklistResults(results),
      notes: 'Still need to test coolant freeze point and pack recovery kit.',
      completedBy: 'Michael',
    });
  }

  if (batteryPreset) {
    const results: ChecklistRunItemResult[] = batteryPreset.items.map((item) => {
      if (item.id === 'bat-1') {
        return {
          itemId: item.id,
          section: item.section,
          label: item.label,
          readingLabel: item.readingLabel,
          readingUnit: item.readingUnit,
          guidance: item.guidance,
          status: 'pass',
          reading: '12.64',
        };
      }
      if (item.id === 'bat-2') {
        return {
          itemId: item.id,
          section: item.section,
          label: item.label,
          readingLabel: item.readingLabel,
          readingUnit: item.readingUnit,
          guidance: item.guidance,
          status: 'pass',
          reading: '14.18',
        };
      }
      if (item.id === 'bat-3') {
        return {
          itemId: item.id,
          section: item.section,
          label: item.label,
          readingLabel: item.readingLabel,
          readingUnit: item.readingUnit,
          guidance: item.guidance,
          status: 'pass',
          reading: '685',
        };
      }
      return {
        itemId: item.id,
        section: item.section,
        label: item.label,
        readingLabel: item.readingLabel,
        readingUnit: item.readingUnit,
        guidance: item.guidance,
        status: item.id === 'bat-6' ? 'na' : 'pass',
      };
    });

    runs.push({
      ...base,
      id: 'chk-run-demo-4r-battery',
      templateId: `chk-tpl-${batteryPreset.key}`,
      vehicleId: 'veh-4runner-2012',
      title: batteryPreset.title,
      status: 'completed',
      startedDate: isoDaysAgo(190),
      completedDate: isoDaysAgo(190),
      odometer: 186780,
      resultsJson: serializeChecklistResults(results),
      notes: 'Terminals cleaned and coated with dielectric grease.',
      completedBy: 'Sarah',
    });
  }

  return runs;
}

export function createDemoWearItems(): WearItem[] {
  const now = new Date().toISOString();
  const base = {
    householdId: DEMO_HOUSEHOLD_ID,
    version: 1,
    syncStatus: 'synced' as const,
    createdAt: now,
    updatedAt: now,
  };

  return [
    {
      ...base,
      id: 'wear-demo-4r-front-pads',
      vehicleId: 'veh-4runner-2012',
      name: 'Front Brake Pads',
      category: 'brakes',
      position: 'Front',
      unit: 'mm',
      startingValue: 12,
      minThreshold: 3,
      installedDate: isoDaysAgo(420),
      installedOdometer: 172000,
      readingsJson: JSON.stringify([
        { date: isoDaysAgo(420), odometer: 172000, value: 12, notes: 'New Akebono ceramic pads' },
        { date: isoDaysAgo(180), odometer: 184500, value: 7.5, notes: 'Seasonal tire swap check' },
        { date: isoDaysAgo(25), odometer: 193800, value: 4.5, notes: 'Inner pads wearing evenly' },
      ]),
      isActive: true,
    },
    {
      ...base,
      id: 'wear-demo-4r-rear-pads',
      vehicleId: 'veh-4runner-2012',
      name: 'Rear Brake Pads',
      category: 'brakes',
      position: 'Rear',
      unit: 'mm',
      startingValue: 10,
      minThreshold: 3,
      installedDate: isoDaysAgo(420),
      installedOdometer: 172000,
      readingsJson: JSON.stringify([
        { date: isoDaysAgo(420), odometer: 172000, value: 10 },
        { date: isoDaysAgo(25), odometer: 193800, value: 6.8 },
      ]),
      isActive: true,
    },
    {
      ...base,
      id: 'wear-demo-tundra-front-pads',
      vehicleId: 'veh-tundra-2026',
      name: 'Front Brake Pads',
      category: 'brakes',
      position: 'Front',
      unit: 'mm',
      startingValue: 12,
      minThreshold: 3,
      installedDate: isoDaysAgo(240),
      installedOdometer: 1200,
      readingsJson: JSON.stringify([
        { date: isoDaysAgo(240), odometer: 1200, value: 12 },
        { date: isoDaysAgo(30), odometer: 14800, value: 10.4 },
      ]),
      isActive: true,
    },
    {
      ...base,
      id: 'wear-demo-trailer-brake-shoes',
      vehicleId: 'trl-escape-2009',
      name: 'Electric Brake Shoes',
      category: 'brakes',
      position: 'All',
      unit: 'mm',
      startingValue: 5.5,
      minThreshold: 1.5,
      installedDate: isoDaysAgo(340),
      installedOdometer: 26500,
      readingsJson: JSON.stringify([
        { date: isoDaysAgo(340), odometer: 26500, value: 5.5, notes: 'Dexter 10" electric backing plates' },
        { date: isoDaysAgo(45), odometer: 32900, value: 4.1, notes: 'Bearing repack inspection' },
      ]),
      isActive: true,
    },
  ];
}

export function createDemoPartsInventory(): PartInventoryItem[] {
  const now = new Date().toISOString();
  const base = {
    householdId: DEMO_HOUSEHOLD_ID,
    version: 1,
    syncStatus: 'synced' as const,
    createdAt: now,
    updatedAt: now,
  };

  return [
    {
      ...base,
      id: 'part-demo-toyota-oil-filter',
      vehicleId: 'veh-tundra-2026',
      name: 'Toyota OEM Oil Filter',
      partNumber: '90915-YZZN1',
      category: 'filters',
      quantityOnHand: 4,
      unitCost: 9.5,
      currency: 'CAD',
      vendor: 'OpenRoad Toyota',
      notes: 'Bought 6-pack with drain plug crush washers.',
    },
    {
      ...base,
      id: 'part-demo-4r-oil-filter',
      vehicleId: 'veh-4runner-2012',
      name: '4Runner Cartridge Oil Filter',
      partNumber: '04152-YZZA5',
      category: 'filters',
      quantityOnHand: 3,
      unitCost: 8.75,
      currency: 'CAD',
      vendor: 'RockAuto',
      notes: 'Includes housing O-rings.',
    },
    {
      ...base,
      id: 'part-demo-0w20-oil',
      name: 'Kirkland 0W-20 Full Synthetic Oil (4.73L)',
      partNumber: 'KS-0W20-5QT',
      category: 'fluids',
      quantityOnHand: 3,
      unitCost: 24.99,
      currency: 'CAD',
      vendor: 'Costco',
      notes: 'Universal for Tundra & 4Runner.',
    },
    {
      ...base,
      id: 'part-demo-crush-washers',
      name: 'Toyota Drain Plug Crush Washers',
      partNumber: '90430-12031',
      category: 'hardware',
      quantityOnHand: 12,
      unitCost: 0.95,
      currency: 'CAD',
      vendor: 'Amazon.ca',
      notes: '12mm blue fibre gaskets.',
    },
    {
      ...base,
      id: 'part-demo-trailer-seals',
      vehicleId: 'trl-escape-2009',
      name: 'Dexter 3500lb Double-Lip Grease Seals',
      partNumber: '10-19 (171255TB)',
      category: 'trailer',
      quantityOnHand: 2,
      unitCost: 6.25,
      currency: 'CAD',
      vendor: 'Princess Auto',
      notes: 'Spare axle seals for annual wheel bearing repack.',
    },
  ];
}

export interface DemoStateBundle {
  vehicles: Vehicle[];
  expenses: Expense[];
  trips: Trip[];
  tireSets: TireSet[];
  tireEvents: TireEvent[];
  maintenancePlans: MaintenancePlanItem[];
  vehicleIssues: VehicleIssue[];
  checklistTemplates: ChecklistTemplate[];
  checklistRuns: ChecklistRun[];
  attachments: Attachment[];
  wearItems: WearItem[];
  partsInventory: PartInventoryItem[];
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
          vehicleIssues: Array.isArray(parsed.vehicleIssues)
            ? parsed.vehicleIssues
            : createDemoVehicleIssues(),
          checklistTemplates: Array.isArray(parsed.checklistTemplates)
            ? parsed.checklistTemplates
            : createDemoChecklistTemplates(),
          checklistRuns: Array.isArray(parsed.checklistRuns)
            ? parsed.checklistRuns
            : createDemoChecklistRuns(),
          attachments: Array.isArray(parsed.attachments) ? parsed.attachments : [],
          wearItems: Array.isArray(parsed.wearItems) ? parsed.wearItems : createDemoWearItems(),
          partsInventory: Array.isArray(parsed.partsInventory)
            ? parsed.partsInventory
            : createDemoPartsInventory(),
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
    vehicleIssues: createDemoVehicleIssues(),
    checklistTemplates: createDemoChecklistTemplates(),
    checklistRuns: createDemoChecklistRuns(),
    attachments: [],
    wearItems: createDemoWearItems(),
    partsInventory: createDemoPartsInventory(),
  };
  saveDemoState(
    seeded.vehicles,
    seeded.expenses,
    seeded.trips,
    seeded.tireSets,
    seeded.tireEvents,
    seeded.maintenancePlans,
    seeded.attachments,
    seeded.vehicleIssues,
    seeded.checklistTemplates,
    seeded.checklistRuns,
    seeded.wearItems,
    seeded.partsInventory
  );
  return seeded;
}

export function saveDemoState(
  vehicles: Vehicle[],
  expenses: Expense[],
  trips: Trip[],
  tireSets: TireSet[],
  tireEvents: TireEvent[],
  maintenancePlans: MaintenancePlanItem[],
  attachments: Attachment[] = [],
  vehicleIssues: VehicleIssue[] = [],
  checklistTemplates: ChecklistTemplate[] = [],
  checklistRuns: ChecklistRun[] = [],
  wearItems: WearItem[] = [],
  partsInventory: PartInventoryItem[] = []
): void {
  try {
    localStorage.setItem(
      DEMO_STORAGE_KEY,
      JSON.stringify({
        vehicles,
        expenses,
        trips,
        tireSets,
        tireEvents,
        maintenancePlans,
        vehicleIssues,
        checklistTemplates,
        checklistRuns,
        attachments,
        wearItems,
        partsInventory,
      })
    );
  } catch {
    // ignore storage quota errors in demo mode
  }
}

export function clearDemoExpensesOnly(
  currentVehicles: Vehicle[],
  currentTireSets: TireSet[] = [],
  currentTireEvents: TireEvent[] = [],
  currentMaintenancePlans: MaintenancePlanItem[] = [],
  currentAttachments: Attachment[] = [],
  currentVehicleIssues: VehicleIssue[] = [],
  currentChecklistTemplates: ChecklistTemplate[] = [],
  currentChecklistRuns: ChecklistRun[] = [],
  currentWearItems: WearItem[] = [],
  currentPartsInventory: PartInventoryItem[] = []
): DemoStateBundle {
  const cleanedIssues = currentVehicleIssues.map((issue) => ({
    ...issue,
    tripId: undefined,
    resolvedExpenseId: undefined,
  }));
  const next: DemoStateBundle = {
    vehicles: currentVehicles,
    expenses: [],
    trips: [],
    tireSets: currentTireSets,
    tireEvents: currentTireEvents,
    maintenancePlans: currentMaintenancePlans,
    vehicleIssues: cleanedIssues,
    checklistTemplates: currentChecklistTemplates,
    checklistRuns: currentChecklistRuns,
    attachments: currentAttachments.filter((a) => a.entityType !== 'expense' && a.entityType !== 'trip'),
    wearItems: currentWearItems,
    partsInventory: currentPartsInventory,
  };
  saveDemoState(
    next.vehicles,
    next.expenses,
    next.trips,
    next.tireSets,
    next.tireEvents,
    next.maintenancePlans,
    next.attachments,
    next.vehicleIssues,
    next.checklistTemplates,
    next.checklistRuns,
    next.wearItems,
    next.partsInventory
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
    vehicleIssues: createDemoVehicleIssues(),
    checklistTemplates: createDemoChecklistTemplates(),
    checklistRuns: createDemoChecklistRuns(),
    attachments: [],
    wearItems: createDemoWearItems(),
    partsInventory: createDemoPartsInventory(),
  };
  saveDemoState(
    fresh.vehicles,
    fresh.expenses,
    fresh.trips,
    fresh.tireSets,
    fresh.tireEvents,
    fresh.maintenancePlans,
    fresh.attachments,
    fresh.vehicleIssues,
    fresh.checklistTemplates,
    fresh.checklistRuns,
    fresh.wearItems,
    fresh.partsInventory
  );
  return fresh;
}
