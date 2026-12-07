import type { ExpenseType, TrailerType, VehicleType, WheelPosition } from '../types';

export const WHEEL_POSITIONS: readonly WheelPosition[] = ['FL', 'FR', 'RL', 'RR'] as const;

const MAX_API_SUBCATEGORY_LEN = 60;
const POSITION_SET = new Set<string>(WHEEL_POSITIONS);

export const WHEEL_POSITION_LABELS: Record<WheelPosition, string> = {
  FL: 'Front Left',
  FR: 'Front Right',
  RL: 'Rear Left',
  RR: 'Rear Right',
};

export interface AssetTaxonomyContext {
  assetType?: VehicleType;
  vehicleType?: VehicleType;
  trailerType?: TrailerType;
}

export type TrailerAxleStyle = 'single' | 'tandem';

export function isTrailerTaxonomyContext(ctx?: AssetTaxonomyContext | null): boolean {
  if (!ctx) return false;
  return ctx.assetType === 'trailer' || ctx.vehicleType === 'trailer';
}

export function resolveTrailerTypeForTaxonomy(ctx?: AssetTaxonomyContext | null): TrailerType {
  return ctx?.trailerType ?? 'travel';
}

export const INSURANCE_SUBCATEGORIES = [
  'Auto / Trailer Insurance',
  'Registration / Plates',
  'Roadside Assistance',
  'Extended Warranty',
] as const;

export const OPERATING_SUBCATEGORIES = [
  'Parking & Tolls',
  'Car Wash & Detailing',
  'Accessories & Upgrades',
  'Camping / Ferry / Permits',
  'Recovery & Gear',
  'Other Operating',
] as const;

export const TRAILER_OPERATING_SUBCATEGORIES = [
  'Trailer Accessories & Upgrades',
  'Towing & Hitch Gear',
  'Propane Refills & Cylinders',
  'Storage / Moorage / Winter Parking',
  'Wash, Wax & Exterior Care',
  'Camping / Site / Ferry Fees',
  'Other Trailer Operating',
] as const;

export type InsuranceSubCategory = (typeof INSURANCE_SUBCATEGORIES)[number];
export type OperatingSubCategory = (typeof OPERATING_SUBCATEGORIES)[number];
export type TrailerOperatingSubCategory = (typeof TRAILER_OPERATING_SUBCATEGORIES)[number];

export interface MaintenanceComponentDef {
  label: string;
  supportsPositions?: boolean;
}

export interface MaintenanceSystemDef {
  id: string;
  label: string;
  shortLabel: string;
  trailerTypes?: readonly TrailerType[];
  components: readonly MaintenanceComponentDef[];
}

export const MAINTENANCE_SYSTEMS: readonly MaintenanceSystemDef[] = [
  {
    id: 'brakes',
    label: 'Brakes',
    shortLabel: 'Brakes',
    components: [
      { label: 'Brake Pads', supportsPositions: true },
      { label: 'Brake Rotors / Drums', supportsPositions: true },
      { label: 'Brake Calipers', supportsPositions: true },
      { label: 'Brake Lines / Hoses', supportsPositions: true },
      { label: 'Brake Fluid Flush' },
      { label: 'Parking Brake / Shoes / Cable', supportsPositions: true },
      { label: 'Trailer Electric Brakes / Magnets' },
      { label: 'Brake Inspection & Slide Pins' },
    ],
  },
  {
    id: 'engine_drivetrain',
    label: 'Engine & Drivetrain',
    shortLabel: 'Engine',
    components: [
      { label: 'Engine Oil & Filter' },
      { label: 'Engine Air Filter' },
      { label: 'Spark Plugs / Ignition' },
      { label: 'Serpentine Belt & Pulleys' },
      { label: 'Cooling System / Radiator / Water Pump' },
      { label: 'Transmission Fluid (ATF)' },
      { label: 'Front / Rear Differential Fluid' },
      { label: 'Transfer Case Fluid' },
      { label: 'Propeller Shaft / U-Joints' },
      { label: 'Exhaust / Emissions' },
    ],
  },
  {
    id: 'tires_wheels',
    label: 'Tires & Wheels',
    shortLabel: 'Tires',
    components: [
      { label: 'New Tire Set' },
      { label: 'Tire Rotation & Torque' },
      { label: 'Seasonal Swap (Mount/Balance)' },
      { label: 'Flat Repair / Patch', supportsPositions: true },
      { label: 'Wheel Alignment' },
      { label: 'Wheel Bearings / Hubs', supportsPositions: true },
      { label: 'TPMS Sensor', supportsPositions: true },
    ],
  },
  {
    id: 'suspension_steering',
    label: 'Suspension & Steering',
    shortLabel: 'Suspension',
    components: [
      { label: 'Shocks / Struts', supportsPositions: true },
      { label: 'Springs / Helper Springs', supportsPositions: true },
      { label: 'Control Arms / Ball Joints', supportsPositions: true },
      { label: 'Tie Rods / Steering Rack', supportsPositions: true },
      { label: 'Sway Bar Links / Bushings' },
    ],
  },
  {
    id: 'electrical_battery',
    label: 'Electrical & Battery',
    shortLabel: 'Electrical',
    components: [
      { label: '12V Starter Battery' },
      { label: 'House / AGM Battery' },
      { label: 'Alternator / Charging' },
      { label: 'Lighting / Bulbs / LED' },
      { label: '7-Pin / Trailer Wiring' },
      { label: 'Fuses / Relays / Sensors' },
    ],
  },
  {
    id: 'body_glass_canopy',
    label: 'Body, Glass & Canopy',
    shortLabel: 'Body & Glass',
    components: [
      { label: 'Wiper Blades & Washer Fluid' },
      { label: 'Cabin Air Filter' },
      { label: 'Windshield / Glass' },
      { label: 'Underbody Rust / Corrosion Coating' },
      { label: 'Canopy Seals / Latches / Struts' },
      { label: 'Trailer Roof / Window Seals & Caulking' },
    ],
  },
  {
    id: 'scheduled_service',
    label: 'Scheduled Service & Inspection',
    shortLabel: 'Service',
    components: [
      { label: 'Factory Multi-Point Inspection' },
      { label: 'Pre-Trip / Seasonal Inspection' },
      { label: 'Diagnostic / Shop Labour' },
      { label: 'Other Maintenance' },
    ],
  },
] as const;

export const TRAILER_MAINTENANCE_SYSTEMS: readonly MaintenanceSystemDef[] = [
  {
    id: 'trailer_running_gear',
    label: 'Running Gear & Brakes',
    shortLabel: 'Running Gear',
    components: [
      { label: 'Electric Brake Shoes / Assemblies', supportsPositions: true },
      { label: 'Brake Magnets', supportsPositions: true },
      { label: 'Brake Drums / Hubs', supportsPositions: true },
      { label: 'Wheel Bearings & Grease Seals', supportsPositions: true },
      { label: 'Breakaway Switch & Battery' },
      { label: 'Axle & Springs / Torsion Axle', supportsPositions: true },
      { label: 'Brake Wiring & Adjustment' },
    ],
  },
  {
    id: 'trailer_tires_wheels',
    label: 'Tires & Wheels',
    shortLabel: 'Tires',
    components: [
      { label: 'New Trailer Tire Set' },
      { label: 'Spare Tire / Carrier' },
      { label: 'Flat Repair / Valve Stem', supportsPositions: true },
      { label: 'Wheel / Rim Replacement', supportsPositions: true },
      { label: 'Lug Torque & Tire Inspection' },
      { label: 'TPMS Sensor', supportsPositions: true },
    ],
  },
  {
    id: 'trailer_hitch_frame',
    label: 'Hitch, Coupler & Frame',
    shortLabel: 'Hitch & Frame',
    components: [
      { label: 'Coupler Latch & Jack' },
      { label: 'Safety Chains & Hooks' },
      { label: 'Weight Distribution / Sway Control' },
      { label: 'Stabilizer / Scissor Jacks' },
      { label: 'Frame / Tongue / Underbelly' },
    ],
  },
  {
    id: 'trailer_exterior',
    label: 'Exterior Shell & Seals',
    shortLabel: 'Exterior',
    components: [
      { label: 'Roof & Lap Sealant (Dicor / Sikaflex)' },
      { label: 'Window / Door / Vent Seals' },
      { label: 'Awning / Slide-Out / Trim' },
      { label: 'Exterior Wash / Wax / Coatings' },
    ],
  },
  {
    id: 'trailer_electrical',
    label: 'Electrical, Solar & Battery',
    shortLabel: 'Electrical',
    components: [
      { label: '7-Pin Harness & Marker Lights' },
      { label: 'House Battery / Lithium Upgrade' },
      { label: 'Solar Panels / Controller / Inverter' },
      { label: '12V / 120V Converter & Breakers' },
    ],
  },
  {
    id: 'trailer_plumbing',
    label: 'Plumbing & Water',
    shortLabel: 'Plumbing',
    trailerTypes: ['travel', 'other'],
    components: [
      { label: 'Water Heater & Anode Rod' },
      { label: 'Water Pump & Lines' },
      { label: 'Fresh / Grey / Black Tanks & Valves' },
      { label: 'Winterizing / Antifreeze Flush' },
    ],
  },
  {
    id: 'trailer_propane',
    label: 'Propane & Heating',
    shortLabel: 'Propane',
    trailerTypes: ['travel', 'other'],
    components: [
      { label: 'Propane Regulator / Hoses / Leak Test' },
      { label: 'Furnace / Water Heater Burner' },
      { label: 'LP Tanks / Recertification' },
    ],
  },
  {
    id: 'trailer_interior',
    label: 'Interior & Appliances',
    shortLabel: 'Interior',
    trailerTypes: ['travel', 'other'],
    components: [
      { label: 'Fridge / Stove / AC / Vent Fan' },
      { label: 'Cabinetry / Flooring / Hardware' },
    ],
  },
  {
    id: 'trailer_scheduled',
    label: 'Scheduled Service & Inspection',
    shortLabel: 'Service',
    components: [
      { label: 'Annual Bearing Repack & Brake Service' },
      { label: 'Pre-Season De-Winterize / Winterize' },
      { label: 'Safety / DOT Inspection' },
      { label: 'Other Trailer Maintenance' },
    ],
  },
] as const;

const ALL_MAINTENANCE_SYSTEMS: readonly MaintenanceSystemDef[] = [
  ...MAINTENANCE_SYSTEMS,
  ...TRAILER_MAINTENANCE_SYSTEMS,
];

export function getMaintenanceSystemsForAsset(
  asset?: AssetTaxonomyContext | null
): readonly MaintenanceSystemDef[] {
  if (!isTrailerTaxonomyContext(asset)) {
    return MAINTENANCE_SYSTEMS;
  }
  const tType = resolveTrailerTypeForTaxonomy(asset);
  return TRAILER_MAINTENANCE_SYSTEMS.filter(
    (sys) => !sys.trailerTypes || sys.trailerTypes.includes(tType)
  );
}

export function getOperatingSubCategoriesForAsset(
  asset?: AssetTaxonomyContext | null
): readonly string[] {
  return isTrailerTaxonomyContext(asset)
    ? TRAILER_OPERATING_SUBCATEGORIES
    : OPERATING_SUBCATEGORIES;
}

export const DEFAULT_MAINTENANCE_SYSTEM = 'Engine & Drivetrain';
export const DEFAULT_MAINTENANCE_COMPONENT = 'Engine Oil & Filter';
export const DEFAULT_MAINTENANCE_SUBCATEGORY = formatMaintenanceSubCategory(
  DEFAULT_MAINTENANCE_SYSTEM,
  DEFAULT_MAINTENANCE_COMPONENT
);

export const DEFAULT_TRAILER_MAINTENANCE_SYSTEM = 'Running Gear & Brakes';
export const DEFAULT_TRAILER_MAINTENANCE_COMPONENT = 'Wheel Bearings & Grease Seals';
export const DEFAULT_TRAILER_MAINTENANCE_SUBCATEGORY = formatMaintenanceSubCategory(
  DEFAULT_TRAILER_MAINTENANCE_SYSTEM,
  DEFAULT_TRAILER_MAINTENANCE_COMPONENT,
  undefined,
  { assetType: 'trailer' }
);

const LEGACY_INSURANCE_ALIASES: Record<string, InsuranceSubCategory> = {
  insurance: 'Auto / Trailer Insurance',
  'auto / trailer insurance': 'Auto / Trailer Insurance',
  'registration/licensing': 'Registration / Plates',
  'registration / licensing': 'Registration / Plates',
  'registration / plates': 'Registration / Plates',
  registration: 'Registration / Plates',
  'roadside assistance': 'Roadside Assistance',
  'extended warranty': 'Extended Warranty',
};

const LEGACY_OPERATING_ALIASES: Record<string, OperatingSubCategory> = {
  'parking/tolls': 'Parking & Tolls',
  'parking & tolls': 'Parking & Tolls',
  'car wash': 'Car Wash & Detailing',
  'car wash & detailing': 'Car Wash & Detailing',
  'accessories/upgrades': 'Accessories & Upgrades',
  'accessories & upgrades': 'Accessories & Upgrades',
  'camping / ferry / permits': 'Camping / Ferry / Permits',
  'recovery & gear': 'Recovery & Gear',
  other: 'Other Operating',
  'other operating': 'Other Operating',
};

const LEGACY_TRAILER_OPERATING_ALIASES: Record<string, TrailerOperatingSubCategory> = {
  'accessories/upgrades': 'Trailer Accessories & Upgrades',
  'accessories & upgrades': 'Trailer Accessories & Upgrades',
  'trailer accessories & upgrades': 'Trailer Accessories & Upgrades',
  'towing & hitch gear': 'Towing & Hitch Gear',
  'propane refills & cylinders': 'Propane Refills & Cylinders',
  'storage / moorage / winter parking': 'Storage / Moorage / Winter Parking',
  'car wash': 'Wash, Wax & Exterior Care',
  'car wash & detailing': 'Wash, Wax & Exterior Care',
  'wash, wax & exterior care': 'Wash, Wax & Exterior Care',
  'camping / ferry / permits': 'Camping / Site / Ferry Fees',
  'camping / site / ferry fees': 'Camping / Site / Ferry Fees',
  other: 'Other Trailer Operating',
  'other operating': 'Other Trailer Operating',
  'other trailer operating': 'Other Trailer Operating',
};

const LEGACY_MAINTENANCE_MAP: Record<string, { system: string; component: string }> = {
  'oil change': { system: 'Engine & Drivetrain', component: 'Engine Oil & Filter' },
  tires: { system: 'Tires & Wheels', component: 'Tire Rotation & Torque' },
  brakes: { system: 'Brakes', component: 'Brake Pads' },
  'scheduled service': {
    system: 'Scheduled Service & Inspection',
    component: 'Factory Multi-Point Inspection',
  },
  consumables: { system: 'Body, Glass & Canopy', component: 'Wiper Blades & Washer Fluid' },
  repairs: { system: 'Scheduled Service & Inspection', component: 'Diagnostic / Shop Labour' },
  'parts/diy': { system: 'Scheduled Service & Inspection', component: 'Other Maintenance' },
  inspection: {
    system: 'Scheduled Service & Inspection',
    component: 'Pre-Trip / Seasonal Inspection',
  },
  other: { system: 'Scheduled Service & Inspection', component: 'Other Maintenance' },
};

export function normalizeWheelPositions(
  positions?: readonly (WheelPosition | string)[] | null
): WheelPosition[] {
  if (!Array.isArray(positions) || positions.length === 0) return [];
  const selected = new Set<string>();
  for (const raw of positions) {
    const upper = String(raw || '')
      .trim()
      .toUpperCase();
    if (POSITION_SET.has(upper)) selected.add(upper);
  }
  return WHEEL_POSITIONS.filter((p) => selected.has(p));
}

export function toggleCornerPosition(
  current: readonly WheelPosition[],
  corner: WheelPosition
): WheelPosition[] {
  const normalized = normalizeWheelPositions(current);
  if (normalized.includes(corner)) {
    return normalized.filter((p) => p !== corner);
  }
  return normalizeWheelPositions([...normalized, corner]);
}

export type AxlePreset = 'front' | 'rear' | 'all4';

export function isAxlePresetActive(
  current: readonly WheelPosition[],
  preset: AxlePreset
): boolean {
  const set = new Set(normalizeWheelPositions(current));
  if (preset === 'front') return set.has('FL') && set.has('FR') && set.size === 2;
  if (preset === 'rear') return set.has('RL') && set.has('RR') && set.size === 2;
  return set.size === 4;
}

export function toggleAxlePreset(
  current: readonly WheelPosition[],
  preset: AxlePreset
): WheelPosition[] {
  const set = new Set(normalizeWheelPositions(current));
  if (preset === 'all4') {
    return set.size === 4 ? [] : [...WHEEL_POSITIONS];
  }
  const pair: WheelPosition[] = preset === 'front' ? ['FL', 'FR'] : ['RL', 'RR'];
  const hasBoth = pair.every((c) => set.has(c));
  if (hasBoth) {
    pair.forEach((c) => set.delete(c));
  } else {
    pair.forEach((c) => set.add(c));
  }
  return normalizeWheelPositions(Array.from(set));
}

export function formatPositionTag(
  positions?: readonly WheelPosition[] | null,
  options?: { singleAxle?: boolean }
): string {
  const norm = normalizeWheelPositions(positions);
  if (norm.length === 0) return '';
  if (options?.singleAxle) {
    const hasLeft = norm.includes('FL') || norm.includes('RL');
    const hasRight = norm.includes('FR') || norm.includes('RR');
    if (hasLeft && hasRight) return 'Both';
    if (hasLeft) return 'Left';
    if (hasRight) return 'Right';
  }
  if (norm.length === 4) return 'All 4';
  if (norm.length === 2 && norm[0] === 'FL' && norm[1] === 'FR') return 'Front: FL, FR';
  if (norm.length === 2 && norm[0] === 'RL' && norm[1] === 'RR') return 'Rear: RL, RR';
  return norm.join(', ');
}

export function extractPositionsFromText(text?: string | null): {
  baseText: string;
  positions: WheelPosition[];
  axleStyle?: TrailerAxleStyle;
} {
  const raw = (text || '').trim();
  if (!raw) return { baseText: '', positions: [] };

  const trailingParen = raw.match(/^(.*?)\s*\(([^()]+)\)\s*$/);
  if (!trailingParen) return { baseText: raw, positions: [] };

  const baseCandidate = trailingParen[1].trim();
  const inside = trailingParen[2].trim();

  if (/^left$/i.test(inside)) {
    return { baseText: baseCandidate, positions: ['FL'], axleStyle: 'single' };
  }
  if (/^right$/i.test(inside)) {
    return { baseText: baseCandidate, positions: ['FR'], axleStyle: 'single' };
  }
  if (/^both$/i.test(inside)) {
    return { baseText: baseCandidate, positions: ['FL', 'FR'], axleStyle: 'single' };
  }
  if (/^all\s*4$/i.test(inside)) {
    return { baseText: baseCandidate, positions: [...WHEEL_POSITIONS], axleStyle: 'tandem' };
  }
  if (/^front(?:\s*axle)?$/i.test(inside)) {
    return { baseText: baseCandidate, positions: ['FL', 'FR'], axleStyle: 'tandem' };
  }
  if (/^rear(?:\s*axle)?$/i.test(inside)) {
    return { baseText: baseCandidate, positions: ['RL', 'RR'], axleStyle: 'tandem' };
  }

  // Strip optional "Front:" or "Rear:" prefix inside parens, e.g. "Front: FL, FR"
  const stripped = inside.replace(/^(?:front|rear)\s*:\s*/i, '');
  const tokens = stripped
    .split(/[\s,/]+/)
    .map((t) => t.trim().toUpperCase())
    .filter(Boolean);

  if (tokens.length > 0 && tokens.every((t) => POSITION_SET.has(t))) {
    return {
      baseText: baseCandidate,
      positions: normalizeWheelPositions(tokens as WheelPosition[]),
      axleStyle: 'tandem',
    };
  }

  return { baseText: raw, positions: [] };
}

export function findMaintenanceSystem(
  labelOrShort?: string | null,
  asset?: AssetTaxonomyContext | null
): MaintenanceSystemDef | null {
  const key = (labelOrShort || '').trim().toLowerCase();
  if (!key) return null;

  const primaryList = asset ? getMaintenanceSystemsForAsset(asset) : MAINTENANCE_SYSTEMS;
  const primaryHit = primaryList.find(
    (s) => s.label.toLowerCase() === key || s.shortLabel.toLowerCase() === key || s.id === key
  );
  if (primaryHit) return primaryHit;

  if (!asset) {
    return (
      TRAILER_MAINTENANCE_SYSTEMS.find(
        (s) => s.label.toLowerCase() === key || s.shortLabel.toLowerCase() === key || s.id === key
      ) || null
    );
  }
  return null;
}

export function isPositionSensitiveComponent(
  systemLabel?: string | null,
  componentLabel?: string | null,
  asset?: AssetTaxonomyContext | null
): boolean {
  const compKey = (componentLabel || '').trim().toLowerCase();
  if (!compKey) return false;
  const sys = findMaintenanceSystem(systemLabel, asset);
  if (sys) {
    const match = sys.components.find((c) => c.label.toLowerCase() === compKey);
    if (match) return Boolean(match.supportsPositions);
  }
  const searchPool = asset ? getMaintenanceSystemsForAsset(asset) : ALL_MAINTENANCE_SYSTEMS;
  for (const s of searchPool) {
    const match = s.components.find((c) => c.label.toLowerCase() === compKey);
    if (match) return Boolean(match.supportsPositions);
  }
  return false;
}

export function formatMaintenanceSubCategory(
  systemLabel: string,
  componentLabel: string,
  positions?: readonly WheelPosition[] | null,
  options?: AssetTaxonomyContext & { singleAxle?: boolean }
): string {
  const sys =
    findMaintenanceSystem(systemLabel, options) || findMaintenanceSystem(systemLabel);
  const fullPrefix = sys ? sys.label : systemLabel.trim();
  const shortPrefix = sys ? sys.shortLabel : fullPrefix;
  const comp = componentLabel.trim();
  const posTag = formatPositionTag(positions, { singleAxle: options?.singleAxle });
  const suffix = posTag ? ` (${posTag})` : '';

  const fullFormatted = `${fullPrefix} · ${comp}${suffix}`;
  if (fullFormatted.length <= MAX_API_SUBCATEGORY_LEN) {
    return fullFormatted;
  }

  const compactFormatted = `${shortPrefix} · ${comp}${suffix}`;
  if (compactFormatted.length <= MAX_API_SUBCATEGORY_LEN) {
    return compactFormatted;
  }

  // Fallback for ultra-long combinations: drop Front:/Rear: prefix inside parens
  const norm = normalizeWheelPositions(positions);
  const tightTag = options?.singleAxle
    ? posTag
    : norm.length === 4
    ? 'All 4'
    : norm.join(',');
  const tightFormatted = `${shortPrefix} · ${comp}${tightTag ? ` (${tightTag})` : ''}`;
  return tightFormatted.slice(0, MAX_API_SUBCATEGORY_LEN);
}

export interface ParsedMaintenanceSubCategory {
  systemLabel: string;
  componentLabel: string;
  positions: WheelPosition[];
  axleStyle?: TrailerAxleStyle;
  isLegacy: boolean;
  legacyLabel?: string;
}

export function parseMaintenanceSubCategory(
  rawSubCategory?: string | null,
  explicitPositions?: readonly WheelPosition[] | null,
  asset?: AssetTaxonomyContext | null
): ParsedMaintenanceSubCategory {
  const raw = (rawSubCategory || '').trim();
  const explicitNorm = normalizeWheelPositions(explicitPositions);
  const isTrailer = isTrailerTaxonomyContext(asset);
  const systemsPool = asset ? getMaintenanceSystemsForAsset(asset) : ALL_MAINTENANCE_SYSTEMS;

  if (!raw) {
    return {
      systemLabel: isTrailer ? DEFAULT_TRAILER_MAINTENANCE_SYSTEM : DEFAULT_MAINTENANCE_SYSTEM,
      componentLabel: isTrailer
        ? DEFAULT_TRAILER_MAINTENANCE_COMPONENT
        : DEFAULT_MAINTENANCE_COMPONENT,
      positions: explicitNorm,
      isLegacy: false,
    };
  }

  const { baseText, positions: parsedPositions, axleStyle } = extractPositionsFromText(raw);
  const mergedPositions = explicitNorm.length > 0 ? explicitNorm : parsedPositions;

  // Match "System · Component" (middle dot or " • " / " > ")
  const sepMatch = baseText.match(/^(.+?)\s*(?:·|•|>)\s*(.+)$/);
  if (sepMatch) {
    const sysCandidate = sepMatch[1].trim();
    const compCandidate = sepMatch[2].trim();
    const sysKey = sysCandidate.toLowerCase();
    const matchingSystems = systemsPool.filter(
      (s) =>
        s.label.toLowerCase() === sysKey ||
        s.shortLabel.toLowerCase() === sysKey ||
        s.id === sysKey
    );

    for (const sys of matchingSystems) {
      const comp = sys.components.find(
        (c) => c.label.toLowerCase() === compCandidate.toLowerCase()
      );
      if (comp) {
        return {
          systemLabel: sys.label,
          componentLabel: comp.label,
          positions: mergedPositions,
          axleStyle,
          isLegacy: false,
        };
      }
      // Handle truncated or slightly customized component within a known system
      const prefixComp = sys.components.find((c) =>
        c.label.toLowerCase().startsWith(compCandidate.toLowerCase())
      );
      if (prefixComp) {
        return {
          systemLabel: sys.label,
          componentLabel: prefixComp.label,
          positions: mergedPositions,
          axleStyle,
          isLegacy: false,
        };
      }
    }
  }

  // Direct match against a component name without system prefix
  for (const sys of systemsPool) {
    const comp = sys.components.find((c) => c.label.toLowerCase() === baseText.toLowerCase());
    if (comp) {
      return {
        systemLabel: sys.label,
        componentLabel: comp.label,
        positions: mergedPositions,
        axleStyle,
        isLegacy: false,
      };
    }
  }

  // Known legacy flat maintenance string (e.g., "Brakes", "Oil Change", "Tires")
  if (!isTrailer) {
    const legacyHit = LEGACY_MAINTENANCE_MAP[baseText.toLowerCase()];
    if (legacyHit) {
      return {
        systemLabel: legacyHit.system,
        componentLabel: legacyHit.component,
        positions: mergedPositions,
        axleStyle,
        isLegacy: true,
        legacyLabel: baseText,
      };
    }
  }

  // Unknown custom or cross-asset legacy label — preserve cleanly without overwriting
  return {
    systemLabel: 'Scheduled Service & Inspection',
    componentLabel: isTrailer ? 'Other Trailer Maintenance' : 'Other Maintenance',
    positions: mergedPositions,
    axleStyle,
    isLegacy: true,
    legacyLabel: baseText,
  };
}

export function getDefaultSubCategoryForType(
  type: ExpenseType,
  asset?: AssetTaxonomyContext | null
): string {
  const isTrailer = isTrailerTaxonomyContext(asset);
  if (type === 'maintenance') {
    return isTrailer
      ? DEFAULT_TRAILER_MAINTENANCE_SUBCATEGORY
      : DEFAULT_MAINTENANCE_SUBCATEGORY;
  }
  if (type === 'insurance') return INSURANCE_SUBCATEGORIES[0];
  if (type === 'operating') {
    return isTrailer ? TRAILER_OPERATING_SUBCATEGORIES[0] : OPERATING_SUBCATEGORIES[0];
  }
  return '';
}

export function getMaintenanceFlatSubCategories(
  asset?: AssetTaxonomyContext | null
): string[] {
  const out: string[] = [];
  for (const sys of getMaintenanceSystemsForAsset(asset)) {
    for (const comp of sys.components) {
      out.push(formatMaintenanceSubCategory(sys.label, comp.label, undefined, asset ?? undefined));
    }
  }
  return out;
}

export function getSubCategoriesForType(
  type: ExpenseType,
  asset?: AssetTaxonomyContext | null
): string[] {
  if (type === 'maintenance') return getMaintenanceFlatSubCategories(asset);
  if (type === 'insurance') return [...INSURANCE_SUBCATEGORIES];
  if (type === 'operating') return [...getOperatingSubCategoriesForAsset(asset)];
  return [];
}

export function isValidSubCategoryForType(
  type: ExpenseType,
  value?: string | null,
  asset?: AssetTaxonomyContext | null
): boolean {
  const trimmed = (value || '').trim();
  if (!trimmed) return false;
  if (type === 'insurance') {
    return (INSURANCE_SUBCATEGORIES as readonly string[]).includes(trimmed);
  }
  if (type === 'operating') {
    const allowed = asset
      ? getOperatingSubCategoriesForAsset(asset)
      : OPERATING_SUBCATEGORIES;
    return allowed.includes(trimmed);
  }
  if (type === 'maintenance') {
    const parsed = parseMaintenanceSubCategory(trimmed, undefined, asset);
    return !parsed.isLegacy;
  }
  return false;
}

export function resolveNonFuelSubCategory(
  type: Exclude<ExpenseType, 'fuel'>,
  raw?: string | null,
  asset?: AssetTaxonomyContext | null
): string {
  const trimmed = (raw || '').trim();
  if (!trimmed) return getDefaultSubCategoryForType(type, asset);
  const lower = trimmed.toLowerCase();

  if (type === 'insurance') {
    if ((INSURANCE_SUBCATEGORIES as readonly string[]).includes(trimmed)) return trimmed;
    if (LEGACY_INSURANCE_ALIASES[lower]) return LEGACY_INSURANCE_ALIASES[lower];
    return trimmed;
  }
  if (type === 'operating') {
    if (isTrailerTaxonomyContext(asset)) {
      if ((TRAILER_OPERATING_SUBCATEGORIES as readonly string[]).includes(trimmed)) {
        return trimmed;
      }
      if (LEGACY_TRAILER_OPERATING_ALIASES[lower]) {
        return LEGACY_TRAILER_OPERATING_ALIASES[lower];
      }
      return trimmed;
    }
    if ((OPERATING_SUBCATEGORIES as readonly string[]).includes(trimmed)) return trimmed;
    if (LEGACY_OPERATING_ALIASES[lower]) return LEGACY_OPERATING_ALIASES[lower];
    return trimmed;
  }
  // Maintenance: preserve exact legacy string if not already formatted, or return formatted
  const parsed = parseMaintenanceSubCategory(trimmed, undefined, asset);
  if (!parsed.isLegacy) {
    return formatMaintenanceSubCategory(
      parsed.systemLabel,
      parsed.componentLabel,
      parsed.positions,
      {
        ...(asset ?? {}),
        singleAxle: parsed.axleStyle === 'single',
      }
    );
  }
  return trimmed;
}

export function isAccessorySubCategory(subCategory?: string | null): boolean {
  const lower = (subCategory || '').trim().toLowerCase();
  return (
    lower === 'accessories & upgrades' ||
    lower === 'accessories/upgrades' ||
    lower === 'trailer accessories & upgrades'
  );
}

export function isConsumableSubCategory(subCategory?: string | null): boolean {
  const lower = (subCategory || '').trim().toLowerCase();
  return (
    lower === 'consumables' ||
    lower.includes('wiper blades') ||
    lower.includes('cabin air filter') ||
    lower.includes('washer fluid')
  );
}

export interface SubCategoryDisplayParts {
  baseLabel: string;
  systemLabel?: string;
  componentLabel?: string;
  positions: WheelPosition[];
  positionBadge: string;
}

export function formatExpenseSubCategoryDisplay(
  subCategory?: string | null,
  explicitPositions?: readonly WheelPosition[] | null
): SubCategoryDisplayParts {
  const raw = (subCategory || '').trim();
  const explicitNorm = normalizeWheelPositions(explicitPositions);
  if (!raw) {
    return {
      baseLabel: '',
      positions: explicitNorm,
      positionBadge: formatPositionTag(explicitNorm),
    };
  }
  const { baseText, positions: parsedPositions, axleStyle } = extractPositionsFromText(raw);
  const positions = explicitNorm.length > 0 ? explicitNorm : parsedPositions;
  const singleAxle = axleStyle === 'single';
  const parsed = parseMaintenanceSubCategory(raw, positions);
  if (!parsed.isLegacy) {
    return {
      baseLabel: `${parsed.systemLabel} · ${parsed.componentLabel}`,
      systemLabel: parsed.systemLabel,
      componentLabel: parsed.componentLabel,
      positions,
      positionBadge: formatPositionTag(positions, { singleAxle }),
    };
  }
  return {
    baseLabel: baseText,
    positions,
    positionBadge: formatPositionTag(positions, { singleAxle }),
  };
}
