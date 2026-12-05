import type {
  CustomSpecItem,
  SpecGroupDef,
  Vehicle,
  VehicleSpecsData,
  VehicleSpecTemplate,
  VehicleType,
} from '../types';

export const MOTORIZED_SPEC_GROUPS: SpecGroupDef[] = [
  {
    id: 'fluids',
    title: 'Fluids & Capacities',
    description: 'Viscosity grades, OEM fluid specs, and service fill capacities.',
    fields: [
      {
        key: 'engineOilGrade',
        label: 'Engine Oil Grade & Spec',
        shortLabel: 'Oil',
        placeholder: 'e.g., 0W-20 Full Synthetic (ILSAC GF-6A)',
      },
      {
        key: 'engineOilCapacity',
        label: 'Engine Oil Capacity (with Filter)',
        shortLabel: 'Oil Cap.',
        placeholder: 'e.g., 7.3 L (7.7 qt)',
      },
      {
        key: 'frontDiffFluid',
        label: 'Front Differential Fluid',
        shortLabel: 'Front Diff',
        placeholder: 'e.g., 75W-85 GL-5 · 1.6 L',
      },
      {
        key: 'rearDiffFluid',
        label: 'Rear Differential Fluid',
        shortLabel: 'Rear Diff',
        placeholder: 'e.g., 75W-85 GL-5 · 3.8 L',
      },
      {
        key: 'transferCaseFluid',
        label: 'Transfer Case Fluid',
        shortLabel: 'T-Case',
        placeholder: 'e.g., 75W LF / 75W-90 · 1.4 L',
      },
      {
        key: 'transmissionFluid',
        label: 'Transmission / ATF',
        shortLabel: 'ATF',
        placeholder: 'e.g., Toyota WS ATF · 3.5 L drain & fill',
      },
      {
        key: 'coolantType',
        label: 'Engine Coolant',
        shortLabel: 'Coolant',
        placeholder: 'e.g., Toyota Super Long Life Pink (50/50)',
      },
      {
        key: 'brakeFluid',
        label: 'Brake Fluid',
        shortLabel: 'Brake Fluid',
        placeholder: 'e.g., DOT 3 / DOT 4',
      },
    ],
  },
  {
    id: 'filters_parts',
    title: 'Filters, Wipers & Parts',
    description: 'Exact OEM or aftermarket part numbers for fast parts-counter lookup.',
    fields: [
      {
        key: 'oilFilterPart',
        label: 'Engine Oil Filter',
        shortLabel: 'Oil Filter',
        placeholder: 'e.g., Spin-on / Cartridge + drain plug gasket',
        supportsPartNumber: true,
        partNumberPlaceholder: 'e.g., 90915-YZZN1',
      },
      {
        key: 'airFilterPart',
        label: 'Engine Air Filter',
        shortLabel: 'Air Filter',
        placeholder: 'e.g., OEM paper panel (qty 2 on twin-turbo)',
        supportsPartNumber: true,
        partNumberPlaceholder: 'e.g., 17801-F4010',
      },
      {
        key: 'cabinFilterPart',
        label: 'Cabin Air Filter',
        shortLabel: 'Cabin Filter',
        placeholder: 'e.g., Activated charcoal cabin filter',
        supportsPartNumber: true,
        partNumberPlaceholder: 'e.g., 87139-0E040',
      },
      {
        key: 'wiperDriverSize',
        label: 'Driver Wiper Blade',
        shortLabel: 'Driver Wiper',
        placeholder: 'e.g., 24" (J-Hook / Pinch Tab)',
        supportsPartNumber: true,
        partNumberPlaceholder: 'Optional part #',
      },
      {
        key: 'wiperPassengerSize',
        label: 'Passenger Wiper Blade',
        shortLabel: 'Pass. Wiper',
        placeholder: 'e.g., 22"',
        supportsPartNumber: true,
        partNumberPlaceholder: 'Optional part #',
      },
      {
        key: 'wiperRearSize',
        label: 'Rear Wiper Blade',
        shortLabel: 'Rear Wiper',
        placeholder: 'e.g., 12" (SUVs / Hatchbacks)',
        supportsPartNumber: true,
        partNumberPlaceholder: 'Optional part #',
      },
      {
        key: 'sparkPlugPart',
        label: 'Spark Plugs',
        shortLabel: 'Spark Plugs',
        placeholder: 'e.g., Iridium (qty 6, gap pre-set)',
        supportsPartNumber: true,
        partNumberPlaceholder: 'e.g., 90919-01298',
      },
      {
        key: 'batteryGroupSize',
        label: '12V Battery Group & CCA',
        shortLabel: 'Battery',
        placeholder: 'e.g., Group H7 / 94R AGM · 800 CCA',
        supportsPartNumber: true,
        partNumberPlaceholder: 'Optional part #',
      },
    ],
  },
  {
    id: 'wheels_torque',
    title: 'Wheels, Tires & Torque',
    description: 'Cold inflation pressures, towing PSI, lug nut torque, and bolt pattern.',
    fields: [
      {
        key: 'tirePressureFront',
        label: 'Cold Tire Pressure — Front',
        shortLabel: 'Front PSI',
        placeholder: 'e.g., 36 PSI (250 kPa)',
      },
      {
        key: 'tirePressureRear',
        label: 'Cold Tire Pressure — Rear',
        shortLabel: 'Rear PSI',
        placeholder: 'e.g., 36 PSI (250 kPa)',
      },
      {
        key: 'tirePressureTowing',
        label: 'Towing / Heavy Load Rear PSI',
        shortLabel: 'Tow PSI',
        placeholder: 'e.g., 42–45 PSI (LT tires)',
      },
      {
        key: 'tirePressureSpare',
        label: 'Spare Tire Pressure',
        shortLabel: 'Spare PSI',
        placeholder: 'e.g., 36 PSI (full-size spare)',
      },
      {
        key: 'lugNutTorque',
        label: 'Lug Nut Torque',
        shortLabel: 'Lugs',
        placeholder: 'e.g., 154 ft-lb (209 Nm) · M14x1.5',
      },
      {
        key: 'wheelBoltPattern',
        label: 'Wheel Size & Bolt Pattern',
        shortLabel: 'Bolt Pattern',
        placeholder: 'e.g., 6x139.7 mm (6x5.5") · 95.1 mm bore',
      },
    ],
  },
];

export const TRAILER_SPEC_GROUPS: SpecGroupDef[] = [
  {
    id: 'running_gear',
    title: 'Running Gear, Bearings & Brakes',
    description: 'Wheel bearing cones/cups, grease seals, brake assemblies, and axle ratings.',
    fields: [
      {
        key: 'innerBearingPart',
        label: 'Inner Wheel Bearing & Race',
        shortLabel: 'Inner Bearing',
        placeholder: 'e.g., L68149 cone / L68111 race',
        supportsPartNumber: true,
        partNumberPlaceholder: 'e.g., L68149 / L68111',
      },
      {
        key: 'outerBearingPart',
        label: 'Outer Wheel Bearing & Race',
        shortLabel: 'Outer Bearing',
        placeholder: 'e.g., L44649 cone / L44610 race',
        supportsPartNumber: true,
        partNumberPlaceholder: 'e.g., L44649 / L44610',
      },
      {
        key: 'greaseSealPart',
        label: 'Double-Lip Grease Seal',
        shortLabel: 'Grease Seal',
        placeholder: 'e.g., 1.719" ID x 2.565" OD',
        supportsPartNumber: true,
        partNumberPlaceholder: 'e.g., 10-19 (171255TB)',
      },
      {
        key: 'bearingGreaseType',
        label: 'Wheel Bearing Grease',
        shortLabel: 'Grease',
        placeholder: 'e.g., NLGI #2 High-Temp Lithium Complex (Red)',
      },
      {
        key: 'brakeSpec',
        label: 'Brake Assembly & Size',
        shortLabel: 'Brakes',
        placeholder: 'e.g., 10" x 2.25" Dexter Nev-R-Adjust Electric',
        supportsPartNumber: true,
        partNumberPlaceholder: 'Optional part #',
      },
      {
        key: 'axleRating',
        label: 'Axle Rating & Suspension',
        shortLabel: 'Axle',
        placeholder: 'e.g., Single 3,500 lb Dexter Torflex Torsion',
      },
    ],
  },
  {
    id: 'trailer_wheels_torque',
    title: 'Wheels, Tires & Torque',
    description: 'Cold trailer tire inflation, load range, lug torque, and bolt pattern.',
    fields: [
      {
        key: 'trailerTirePressure',
        label: 'Cold Tire Pressure (Max Load)',
        shortLabel: 'Cold PSI',
        placeholder: 'e.g., 65 PSI (Load Range D)',
      },
      {
        key: 'trailerTireSize',
        label: 'Tire Size & Load Range',
        shortLabel: 'Tire Size',
        placeholder: 'e.g., ST205/75R15 Load Range D',
      },
      {
        key: 'trailerLugTorque',
        label: 'Lug Nut Torque',
        shortLabel: 'Lugs',
        placeholder: 'e.g., 100 ft-lb (re-check at 15, 40, 80 km)',
      },
      {
        key: 'trailerBoltPattern',
        label: 'Wheel Bolt Pattern',
        shortLabel: 'Bolt Pattern',
        placeholder: 'e.g., 5 on 4.5" (5x114.3 mm) · 1/2"-20 studs',
      },
    ],
  },
  {
    id: 'hitch_systems',
    title: 'Hitch, Weights & Camp Systems',
    description: 'Coupler ball size, weights, 7-way wiring, propane, water, and sealant specs.',
    fields: [
      {
        key: 'hitchBallSize',
        label: 'Coupler & Hitch Ball Size',
        shortLabel: 'Ball',
        placeholder: 'e.g., 2" Ball · 19" loaded ball height',
      },
      {
        key: 'hitchShankDrop',
        label: 'Hitch Shank / Weight Distribution',
        shortLabel: 'Hitch Setup',
        placeholder: 'e.g., 2" drop shank · Anderson WDH / Sway control',
      },
      {
        key: 'gvwrDryWeight',
        label: 'GVWR & Dry Weight',
        shortLabel: 'GVWR',
        placeholder: 'e.g., 3,500 lb GVWR · 2,950 lb dry',
      },
      {
        key: 'tongueWeight',
        label: 'Tongue Weight',
        shortLabel: 'Tongue Wt.',
        placeholder: 'e.g., ~340 lb dry / 420 lb loaded',
      },
      {
        key: 'electricalPlug',
        label: 'Electrical Plug & Breakaway Battery',
        shortLabel: 'Electrical',
        placeholder: 'e.g., 7-Way RV Blade · Dual 6V / 12V LiFePO4 house bank',
      },
      {
        key: 'propaneAndWaterSpecs',
        label: 'Propane, Water & Roof Sealant',
        shortLabel: 'Camp Specs',
        placeholder: 'e.g., Dual 20 lb LP · 3/4" NPT anode rod · Dicor Self-Leveling',
        supportsPartNumber: true,
        partNumberPlaceholder: 'Optional filter / anode #',
      },
    ],
  },
];

export const CUSTOM_SPEC_CATEGORIES = [
  'Parts & Filters',
  'Fluids',
  'Torque & Fasteners',
  'Electrical & Bulbs',
  'Camp & Towing',
  'Other',
] as const;

export function getSpecGroupsForAsset(vehicleType?: VehicleType): SpecGroupDef[] {
  return vehicleType === 'trailer' ? TRAILER_SPEC_GROUPS : MOTORIZED_SPEC_GROUPS;
}

export function createEmptyVehicleSpecs(): VehicleSpecsData {
  return {
    schemaVersion: 1,
    fields: {},
    partNumbers: {},
    customSpecs: [],
  };
}

export function parseVehicleSpecs(specsJson?: string | null): VehicleSpecsData {
  if (!specsJson || typeof specsJson !== 'string') {
    return createEmptyVehicleSpecs();
  }
  try {
    const parsed = JSON.parse(specsJson) as Partial<VehicleSpecsData>;
    if (!parsed || typeof parsed !== 'object') {
      return createEmptyVehicleSpecs();
    }
    const fields: Record<string, string> = {};
    if (parsed.fields && typeof parsed.fields === 'object') {
      for (const [k, v] of Object.entries(parsed.fields)) {
        if (typeof v === 'string' && v.trim()) {
          fields[k] = v.trim();
        }
      }
    }
    const partNumbers: Record<string, string> = {};
    if (parsed.partNumbers && typeof parsed.partNumbers === 'object') {
      for (const [k, v] of Object.entries(parsed.partNumbers)) {
        if (typeof v === 'string' && v.trim()) {
          partNumbers[k] = v.trim();
        }
      }
    }
    const customSpecs: CustomSpecItem[] = Array.isArray(parsed.customSpecs)
      ? parsed.customSpecs
          .filter((item): item is CustomSpecItem => Boolean(item && typeof item === 'object'))
          .map((item, idx) => ({
            id: typeof item.id === 'string' && item.id.trim() ? item.id.trim() : `spec-${idx + 1}`,
            label: typeof item.label === 'string' ? item.label.trim() : '',
            value: typeof item.value === 'string' ? item.value.trim() : '',
            ...(typeof item.partNumber === 'string' && item.partNumber.trim()
              ? { partNumber: item.partNumber.trim() }
              : {}),
            ...(typeof item.category === 'string' && item.category.trim()
              ? { category: item.category.trim() }
              : {}),
            ...(typeof item.notes === 'string' && item.notes.trim()
              ? { notes: item.notes.trim() }
              : {}),
          }))
          .filter((item) => Boolean(item.label || item.value || item.partNumber))
      : [];

    return {
      schemaVersion: 1,
      fields,
      partNumbers,
      customSpecs,
    };
  } catch {
    return createEmptyVehicleSpecs();
  }
}

export function serializeVehicleSpecs(data: VehicleSpecsData): string | undefined {
  const fields: Record<string, string> = {};
  for (const [k, v] of Object.entries(data.fields || {})) {
    const trimmed = v.trim();
    if (trimmed) fields[k] = trimmed.slice(0, 240);
  }
  const partNumbers: Record<string, string> = {};
  for (const [k, v] of Object.entries(data.partNumbers || {})) {
    const trimmed = v.trim();
    if (trimmed) partNumbers[k] = trimmed.slice(0, 240);
  }
  const customSpecs: CustomSpecItem[] = (data.customSpecs || [])
    .slice(0, 40)
    .map((item, idx) => ({
      id: item.id?.trim() || `spec-${idx + 1}`,
      label: item.label.trim().slice(0, 80),
      value: item.value.trim().slice(0, 200),
      ...(item.partNumber?.trim() ? { partNumber: item.partNumber.trim().slice(0, 80) } : {}),
      ...(item.category?.trim() ? { category: item.category.trim().slice(0, 40) } : {}),
      ...(item.notes?.trim() ? { notes: item.notes.trim().slice(0, 200) } : {}),
    }))
    .filter((item) => Boolean(item.label || item.value || item.partNumber));

  if (
    Object.keys(fields).length === 0 &&
    Object.keys(partNumbers).length === 0 &&
    customSpecs.length === 0
  ) {
    return undefined;
  }

  return JSON.stringify({
    schemaVersion: 1,
    ...(Object.keys(fields).length > 0 ? { fields } : {}),
    ...(Object.keys(partNumbers).length > 0 ? { partNumbers } : {}),
    ...(customSpecs.length > 0 ? { customSpecs } : {}),
  });
}

export function countPopulatedSpecs(specsJson?: string | null): number {
  const parsed = parseVehicleSpecs(specsJson);
  const guidedKeys = new Set([
    ...Object.keys(parsed.fields),
    ...Object.keys(parsed.partNumbers),
  ]);
  return guidedKeys.size + parsed.customSpecs.length;
}

export function getFleetSpecPreviewItems(
  vehicle: Pick<Vehicle, 'vehicleType' | 'specsJson'>
): Array<{ label: string; value: string }> {
  const parsed = parseVehicleSpecs(vehicle.specsJson);
  const items: Array<{ label: string; value: string }> = [];

  if (vehicle.vehicleType === 'trailer') {
    if (parsed.fields.trailerTirePressure) {
      items.push({ label: 'PSI', value: parsed.fields.trailerTirePressure });
    }
    if (parsed.fields.trailerLugTorque) {
      items.push({ label: 'Lugs', value: parsed.fields.trailerLugTorque });
    }
    if (parsed.fields.hitchBallSize) {
      items.push({ label: 'Ball', value: parsed.fields.hitchBallSize });
    }
    if (items.length < 3 && (parsed.partNumbers.innerBearingPart || parsed.fields.innerBearingPart)) {
      items.push({
        label: 'Bearings',
        value: parsed.partNumbers.innerBearingPart || parsed.fields.innerBearingPart,
      });
    }
  } else {
    if (parsed.fields.engineOilGrade) {
      const oilCompact = parsed.fields.engineOilCapacity
        ? `${parsed.fields.engineOilGrade.split(' ')[0]} (${parsed.fields.engineOilCapacity.split('(')[0].trim()})`
        : parsed.fields.engineOilGrade;
      items.push({ label: 'Oil', value: oilCompact });
    }
    if (parsed.partNumbers.oilFilterPart || parsed.fields.oilFilterPart) {
      items.push({
        label: 'Filter',
        value: parsed.partNumbers.oilFilterPart || parsed.fields.oilFilterPart,
      });
    }
    if (parsed.fields.lugNutTorque) {
      items.push({ label: 'Lugs', value: parsed.fields.lugNutTorque.split('·')[0].trim() });
    }
    if (items.length < 3 && parsed.fields.tirePressureFront) {
      items.push({
        label: 'PSI',
        value: parsed.fields.tirePressureFront.split('(')[0].trim(),
      });
    }
  }

  return items.slice(0, 3);
}

export function applySpecTemplateToData(
  current: VehicleSpecsData,
  template: VehicleSpecTemplate,
  mode: 'fill_empty' | 'replace_guided'
): VehicleSpecsData {
  if (mode === 'replace_guided') {
    return {
      schemaVersion: 1,
      fields: { ...template.specs.fields },
      partNumbers: { ...template.specs.partNumbers },
      customSpecs:
        current.customSpecs.length > 0
          ? current.customSpecs
          : template.specs.customSpecs.map((item) => ({ ...item })),
    };
  }

  const mergedFields: Record<string, string> = { ...current.fields };
  for (const [k, v] of Object.entries(template.specs.fields)) {
    if (!mergedFields[k]?.trim()) {
      mergedFields[k] = v;
    }
  }
  const mergedPartNumbers: Record<string, string> = { ...current.partNumbers };
  for (const [k, v] of Object.entries(template.specs.partNumbers)) {
    if (!mergedPartNumbers[k]?.trim()) {
      mergedPartNumbers[k] = v;
    }
  }

  const existingLabels = new Set(current.customSpecs.map((c) => c.label.trim().toLowerCase()));
  const appendedCustom = template.specs.customSpecs
    .filter((c) => !existingLabels.has(c.label.trim().toLowerCase()))
    .map((c) => ({ ...c }));

  return {
    schemaVersion: 1,
    fields: mergedFields,
    partNumbers: mergedPartNumbers,
    customSpecs: [...current.customSpecs, ...appendedCustom],
  };
}

export const VEHICLE_SPEC_TEMPLATES: VehicleSpecTemplate[] = [
  {
    id: 'toyota-tundra-3g',
    name: 'Toyota Tundra (3rd Gen · 2022+)',
    vehicleType: 'vehicle',
    subtitle: '3.4L Twin-Turbo V6 (V35A-FTS) · 10-Speed Auto · Verify against owner’s manual',
    matchKeywords: ['tundra', 'v35a'],
    specs: {
      schemaVersion: 1,
      fields: {
        engineOilGrade: '0W-20 Full Synthetic (ILSAC GF-6A / API SP)',
        engineOilCapacity: '7.3 L (7.7 US qt) w/ filter',
        frontDiffFluid: 'Toyota LT 75W-85 GL-5 · 1.6 L',
        rearDiffFluid: 'Toyota LX 75W-85 GL-5 · 3.8 L',
        transferCaseFluid: 'Toyota LF 75W · 1.4 L',
        transmissionFluid: 'Toyota Genuine ATF WS (sealed; ~3.5 L drain/fill)',
        coolantType: 'Toyota Super Long Life Coolant (Pink 50/50)',
        brakeFluid: 'DOT 3',
        oilFilterPart: 'OEM Spin-On Filter + Crush Washer',
        airFilterPart: 'Dual Engine Air Filters (Qty 2 Required)',
        cabinFilterPart: 'Activated Charcoal Cabin Air Filter',
        wiperDriverSize: '24" Beam Blade',
        wiperPassengerSize: '24" Beam Blade',
        sparkPlugPart: 'Denso Iridium (Qty 6)',
        batteryGroupSize: 'Group H7 / 94R AGM (under rear seat on hybrid)',
        tirePressureFront: '36 PSI cold (250 kPa)',
        tirePressureRear: '36 PSI cold (250 kPa)',
        tirePressureTowing: '42–45 PSI cold (check LT tire sidewall)',
        tirePressureSpare: '36 PSI cold (full-size spare)',
        lugNutTorque: '154 ft-lb (209 Nm) · M14x1.5',
        wheelBoltPattern: '6x139.7 mm (6x5.5") · 95.1 mm hub bore',
      },
      partNumbers: {
        oilFilterPart: '90915-10010',
        airFilterPart: '17801-F4010',
        cabinFilterPart: '87139-0E040',
        sparkPlugPart: '90919-01298',
      },
      customSpecs: [
        {
          id: 'tundra-drain-gasket',
          label: 'Oil Drain Plug Crush Washer',
          value: '12 mm Blue Fiber Washer · Torque 27 ft-lb',
          partNumber: '90430-12031',
          category: 'Parts & Filters',
        },
        {
          id: 'tundra-diff-washers',
          label: 'Diff Drain & Fill Plug Gaskets',
          value: '24 mm Crush Washers (Front & Rear)',
          partNumber: '12157-10010',
          category: 'Parts & Filters',
        },
      ],
    },
    defaultNotes:
      '• Twin-turbo V6 takes TWO engine air filters (left & right boxes).\n• Re-torque wheel lug nuts to 154 ft-lb after 100 km following seasonal tire swaps.\n• Always verify oil & diff capacities against build sheet / owner’s manual.',
  },
  {
    id: 'toyota-4runner-5g',
    name: 'Toyota 4Runner (5th Gen · 2010–2024)',
    vehicleType: 'vehicle',
    subtitle: '4.0L V6 (1GR-FE) · 5-Speed Auto · Verify against owner’s manual',
    matchKeywords: ['4runner', '1gr'],
    specs: {
      schemaVersion: 1,
      fields: {
        engineOilGrade: '0W-20 Full Synthetic (ILSAC GF-6A)',
        engineOilCapacity: '6.2 L (6.6 US qt) w/ filter',
        frontDiffFluid: '75W-85 GL-5 Synthetic · 1.55 L',
        rearDiffFluid: '75W-85 GL-5 Synthetic · 2.7 L',
        transferCaseFluid: '75W-90 GL-4/GL-5 (or 75W LF) · 1.4 L',
        transmissionFluid: 'Toyota Genuine ATF WS (~3.0 L drain & fill)',
        coolantType: 'Toyota Super Long Life Coolant (Pink 50/50)',
        brakeFluid: 'DOT 3',
        oilFilterPart: 'Cartridge Element Filter + O-Rings (64 mm wrench)',
        airFilterPart: 'Engine Intake Paper Panel Filter',
        cabinFilterPart: 'Cabin Air Filter (behind glovebox)',
        wiperDriverSize: '24" J-Hook',
        wiperPassengerSize: '20" J-Hook',
        wiperRearSize: '12" Rear Hatch Blade',
        sparkPlugPart: 'Denso SK20HR11 / NGK Iridium (Qty 6)',
        batteryGroupSize: 'Group 24F · 700+ CCA',
        tirePressureFront: '32 PSI cold (220 kPa)',
        tirePressureRear: '32 PSI cold (220 kPa)',
        tirePressureTowing: '36–38 PSI cold when loaded',
        tirePressureSpare: '35 PSI cold (underbody full-size)',
        lugNutTorque: '83 ft-lb (112 Nm) · M12x1.5',
        wheelBoltPattern: '6x139.7 mm (6x5.5") · 106.1 mm hub bore',
      },
      partNumbers: {
        oilFilterPart: '04152-YZZA5',
        airFilterPart: '17801-38051',
        cabinFilterPart: '87139-YZZ20',
        sparkPlugPart: '90919-01235',
      },
      customSpecs: [
        {
          id: '4r-drain-gasket',
          label: 'Oil Drain Plug Crush Washer',
          value: '12 mm Gasket · Torque 27 ft-lb',
          partNumber: '90430-12031',
          category: 'Parts & Filters',
        },
        {
          id: '4r-driveshaft-grease',
          label: 'Propeller Shaft Zerk Grease',
          value: 'NLGI #2 Moly-Fortified Lithium (6 zerks on 4WD)',
          category: 'Fluids',
        },
      ],
    },
    defaultNotes:
      '• Grease all 6 driveshaft / propeller shaft zerk fittings every oil change or after deep water/mud crossings.\n• Oil filter housing uses 64 mm 14-flute wrench (torque housing to 18 ft-lb, drain plug to 27 ft-lb).',
  },
  {
    id: 'travel-trailer-single-axle',
    name: 'Travel Trailer / Fiberglass Camper (3,500 lb Axle)',
    vehicleType: 'trailer',
    subtitle: 'Common Dexter 3,500 lb Torflex / Leaf Axle (#84 Spindle) · Verify hub stamp',
    matchKeywords: ['escape', 'travel', 'camper', 'fiberglass', 'casita', 'scamp', 'airstream', 'trailer'],
    specs: {
      schemaVersion: 1,
      fields: {
        innerBearingPart: 'L68149 Cone / L68111 Race (#84 Spindle)',
        outerBearingPart: 'L44649 Cone / L44610 Race (#84 Spindle)',
        greaseSealPart: '1.719" ID x 2.565" OD Double-Lip Seal',
        bearingGreaseType: 'NLGI #2 High-Temp Lithium Complex (Water-Resistant Red/Blue)',
        brakeSpec: '10" x 2.25" Electric Drum (Dexter Nev-R-Adjust)',
        axleRating: '3,500 lb Dexter Torflex Torsion Axle',
        trailerTirePressure: '65 PSI cold (Load Range D · check sidewall)',
        trailerTireSize: 'ST205/75R15 Load Range D',
        trailerLugTorque: '100 ft-lb (star pattern; re-check at 15, 40, 80 km)',
        trailerBoltPattern: '5 on 4.5" (5x114.3 mm) · 1/2"-20 studs',
        hitchBallSize: '2" Hitch Ball · ~19" loaded ball height',
        hitchShankDrop: '2" Receiver · Fastway e2 / Andersen WDH',
        gvwrDryWeight: '3,500 lb GVWR · ~2,950 lb dry',
        tongueWeight: '~340–420 lb loaded (10–15% target)',
        electricalPlug: '7-Way RV Blade · Breakaway Switch + House Battery',
        propaneAndWaterSpecs: 'Dual 20 lb LP · Suburban 3/4" NPT Anode Rod · Dicor Sealant',
      },
      partNumbers: {
        innerBearingPart: 'L68149 / L68111',
        outerBearingPart: 'L44649 / L44610',
        greaseSealPart: '10-19 (171255TB)',
        brakeSpec: 'K23-468-00 / K23-469-00',
        propaneAndWaterSpecs: '232767',
      },
      customSpecs: [
        {
          id: 'trl-brake-gain',
          label: 'Trailer Brake Controller Gain',
          value: 'Gain 4.5–5.5 on dry pavement (test before highway)',
          category: 'Camp & Towing',
        },
        {
          id: 'trl-roof-check',
          label: 'Roof & Window Sealant Inspection',
          value: 'Inspect seams every 6 months; clean with mineral spirits before resealing',
          category: 'Camp & Towing',
        },
      ],
    },
    defaultNotes:
      '• Pack wheel bearings & inspect brake magnets every 15,000–20,000 km or annually.\n• Carry spare pre-greased bearing kit (L68149/L44649 + 10-19 seal), cotter pins, and 19 mm / 3/4" socket in tow vehicle.\n• Verify tire pressure cold before every departure and inspect date codes (replace ST tires at 5–6 years).',
  },
  {
    id: 'utility-tandem-trailer',
    name: 'Utility / Equipment Trailer (Tandem 3,500–5,200 lb)',
    vehicleType: 'trailer',
    subtitle: 'Common Utility, Flatbed & Cargo Trailer Reference · Verify axle tags',
    matchKeywords: ['utility', 'flatbed', 'cargo', 'equipment', 'boat'],
    specs: {
      schemaVersion: 1,
      fields: {
        innerBearingPart: '25580 Cone / 25520 Race (5.2K) or L68149 (3.5K)',
        outerBearingPart: '15123 Cone / 15245 Race (5.2K) or L44649 (3.5K)',
        greaseSealPart: '2.250" ID (5.2K) or 1.719" ID (3.5K) Double-Lip',
        bearingGreaseType: 'NLGI #2 Marine / High-Temp Wheel Bearing Grease',
        brakeSpec: '12" x 2" Electric Drum (5.2K) or 10" x 2.25" (3.5K)',
        axleRating: 'Tandem Leaf Spring Axles w/ Equalizer',
        trailerTirePressure: '80 PSI cold (Load Range E) or 65 PSI (Load Range D)',
        trailerTireSize: 'ST225/75R15 Load Range E',
        trailerLugTorque: '100–120 ft-lb (verify stud diameter)',
        trailerBoltPattern: '6 on 5.5" (5.2K) or 5 on 4.5" (3.5K)',
        hitchBallSize: '2-5/16" Ball (7,000+ lb) or 2" Ball',
        electricalPlug: '7-Way RV Blade · Sealed LED Marker & Tail Lights',
      },
      partNumbers: {
        innerBearingPart: '25580 / 25520',
        outerBearingPart: '15123 / 15245',
        greaseSealPart: '10-36 (22333TB)',
      },
      customSpecs: [],
    },
    defaultNotes:
      '• Inspect leaf spring equalizer bushings, shackle bolts, and U-bolt torque before heavy hauls.\n• Test breakaway battery voltage and pull-pin brake lockup prior to trips.',
  },
];

export function suggestSpecTemplateForVehicle(vehicle: Vehicle): VehicleSpecTemplate | null {
  const isTrailer = vehicle.vehicleType === 'trailer';
  const hay = `${vehicle.name} ${vehicle.make} ${vehicle.model} ${vehicle.trailerType || ''}`.toLowerCase();
  const candidates = VEHICLE_SPEC_TEMPLATES.filter((t) =>
    isTrailer ? t.vehicleType === 'trailer' : t.vehicleType === 'vehicle'
  );
  for (const tpl of candidates) {
    if (tpl.matchKeywords.some((kw) => hay.includes(kw))) {
      return tpl;
    }
  }
  return candidates[0] || null;
}
