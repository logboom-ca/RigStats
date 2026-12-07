import type { ExpenseType, WheelPosition } from '../types';

export const WHEEL_POSITIONS: readonly WheelPosition[] = ['FL', 'FR', 'RL', 'RR'] as const;

const MAX_API_SUBCATEGORY_LEN = 60;
const POSITION_SET = new Set<string>(WHEEL_POSITIONS);

export const WHEEL_POSITION_LABELS: Record<WheelPosition, string> = {
  FL: 'Front Left',
  FR: 'Front Right',
  RL: 'Rear Left',
  RR: 'Rear Right',
};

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

export type InsuranceSubCategory = (typeof INSURANCE_SUBCATEGORIES)[number];
export type OperatingSubCategory = (typeof OPERATING_SUBCATEGORIES)[number];

export interface MaintenanceComponentDef {
  label: string;
  supportsPositions?: boolean;
}

export interface MaintenanceSystemDef {
  id: string;
  label: string;
  shortLabel: string;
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

export const DEFAULT_MAINTENANCE_SYSTEM = 'Engine & Drivetrain';
export const DEFAULT_MAINTENANCE_COMPONENT = 'Engine Oil & Filter';
export const DEFAULT_MAINTENANCE_SUBCATEGORY = formatMaintenanceSubCategory(
  DEFAULT_MAINTENANCE_SYSTEM,
  DEFAULT_MAINTENANCE_COMPONENT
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

export function formatPositionTag(positions?: readonly WheelPosition[] | null): string {
  const norm = normalizeWheelPositions(positions);
  if (norm.length === 0) return '';
  if (norm.length === 4) return 'All 4';
  if (norm.length === 2 && norm[0] === 'FL' && norm[1] === 'FR') return 'Front: FL, FR';
  if (norm.length === 2 && norm[0] === 'RL' && norm[1] === 'RR') return 'Rear: RL, RR';
  return norm.join(', ');
}

export function extractPositionsFromText(text?: string | null): {
  baseText: string;
  positions: WheelPosition[];
} {
  const raw = (text || '').trim();
  if (!raw) return { baseText: '', positions: [] };

  const trailingParen = raw.match(/^(.*?)\s*\(([^()]+)\)\s*$/);
  if (!trailingParen) return { baseText: raw, positions: [] };

  const baseCandidate = trailingParen[1].trim();
  const inside = trailingParen[2].trim();

  if (/^all\s*4$/i.test(inside)) {
    return { baseText: baseCandidate, positions: [...WHEEL_POSITIONS] };
  }
  if (/^front$/i.test(inside)) {
    return { baseText: baseCandidate, positions: ['FL', 'FR'] };
  }
  if (/^rear$/i.test(inside)) {
    return { baseText: baseCandidate, positions: ['RL', 'RR'] };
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
    };
  }

  return { baseText: raw, positions: [] };
}

export function findMaintenanceSystem(labelOrShort?: string | null): MaintenanceSystemDef | null {
  const key = (labelOrShort || '').trim().toLowerCase();
  if (!key) return null;
  return (
    MAINTENANCE_SYSTEMS.find(
      (s) => s.label.toLowerCase() === key || s.shortLabel.toLowerCase() === key || s.id === key
    ) || null
  );
}

export function isPositionSensitiveComponent(
  systemLabel?: string | null,
  componentLabel?: string | null
): boolean {
  const compKey = (componentLabel || '').trim().toLowerCase();
  if (!compKey) return false;
  const sys = findMaintenanceSystem(systemLabel);
  if (sys) {
    const match = sys.components.find((c) => c.label.toLowerCase() === compKey);
    if (match) return Boolean(match.supportsPositions);
  }
  for (const s of MAINTENANCE_SYSTEMS) {
    const match = s.components.find((c) => c.label.toLowerCase() === compKey);
    if (match) return Boolean(match.supportsPositions);
  }
  return false;
}

export function formatMaintenanceSubCategory(
  systemLabel: string,
  componentLabel: string,
  positions?: readonly WheelPosition[] | null
): string {
  const sys = findMaintenanceSystem(systemLabel);
  const fullPrefix = sys ? sys.label : systemLabel.trim();
  const shortPrefix = sys ? sys.shortLabel : fullPrefix;
  const comp = componentLabel.trim();
  const posTag = formatPositionTag(positions);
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
  const tightTag = norm.length === 4 ? 'All 4' : norm.join(',');
  const tightFormatted = `${shortPrefix} · ${comp}${tightTag ? ` (${tightTag})` : ''}`;
  return tightFormatted.slice(0, MAX_API_SUBCATEGORY_LEN);
}

export interface ParsedMaintenanceSubCategory {
  systemLabel: string;
  componentLabel: string;
  positions: WheelPosition[];
  isLegacy: boolean;
  legacyLabel?: string;
}

export function parseMaintenanceSubCategory(
  rawSubCategory?: string | null,
  explicitPositions?: readonly WheelPosition[] | null
): ParsedMaintenanceSubCategory {
  const raw = (rawSubCategory || '').trim();
  const explicitNorm = normalizeWheelPositions(explicitPositions);

  if (!raw) {
    return {
      systemLabel: DEFAULT_MAINTENANCE_SYSTEM,
      componentLabel: DEFAULT_MAINTENANCE_COMPONENT,
      positions: explicitNorm,
      isLegacy: false,
    };
  }

  const { baseText, positions: parsedPositions } = extractPositionsFromText(raw);
  const mergedPositions = explicitNorm.length > 0 ? explicitNorm : parsedPositions;

  // Match "System · Component" (middle dot or " - " / " > ")
  const sepMatch = baseText.match(/^(.+?)\s*(?:·|•|>)\s*(.+)$/);
  if (sepMatch) {
    const sysCandidate = sepMatch[1].trim();
    const compCandidate = sepMatch[2].trim();
    const sys = findMaintenanceSystem(sysCandidate);
    if (sys) {
      const comp = sys.components.find(
        (c) => c.label.toLowerCase() === compCandidate.toLowerCase()
      );
      if (comp) {
        return {
          systemLabel: sys.label,
          componentLabel: comp.label,
          positions: mergedPositions,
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
          isLegacy: false,
        };
      }
    }
  }

  // Direct match against a component name without system prefix
  for (const sys of MAINTENANCE_SYSTEMS) {
    const comp = sys.components.find((c) => c.label.toLowerCase() === baseText.toLowerCase());
    if (comp) {
      return {
        systemLabel: sys.label,
        componentLabel: comp.label,
        positions: mergedPositions,
        isLegacy: false,
      };
    }
  }

  // Known legacy flat maintenance string (e.g., "Brakes", "Oil Change", "Tires")
  const legacyHit = LEGACY_MAINTENANCE_MAP[baseText.toLowerCase()];
  if (legacyHit) {
    return {
      systemLabel: legacyHit.system,
      componentLabel: legacyHit.component,
      positions: mergedPositions,
      isLegacy: true,
      legacyLabel: baseText,
    };
  }

  // Unknown custom legacy label — preserve cleanly without overwriting
  return {
    systemLabel: 'Scheduled Service & Inspection',
    componentLabel: 'Other Maintenance',
    positions: mergedPositions,
    isLegacy: true,
    legacyLabel: baseText,
  };
}

export function getDefaultSubCategoryForType(type: ExpenseType): string {
  if (type === 'maintenance') return DEFAULT_MAINTENANCE_SUBCATEGORY;
  if (type === 'insurance') return INSURANCE_SUBCATEGORIES[0];
  if (type === 'operating') return OPERATING_SUBCATEGORIES[0];
  return '';
}

export function getMaintenanceFlatSubCategories(): string[] {
  const out: string[] = [];
  for (const sys of MAINTENANCE_SYSTEMS) {
    for (const comp of sys.components) {
      out.push(formatMaintenanceSubCategory(sys.label, comp.label));
    }
  }
  return out;
}

export function getSubCategoriesForType(type: ExpenseType): string[] {
  if (type === 'maintenance') return getMaintenanceFlatSubCategories();
  if (type === 'insurance') return [...INSURANCE_SUBCATEGORIES];
  if (type === 'operating') return [...OPERATING_SUBCATEGORIES];
  return [];
}

export function isValidSubCategoryForType(type: ExpenseType, value?: string | null): boolean {
  const trimmed = (value || '').trim();
  if (!trimmed) return false;
  if (type === 'insurance') {
    return (INSURANCE_SUBCATEGORIES as readonly string[]).includes(trimmed);
  }
  if (type === 'operating') {
    return (OPERATING_SUBCATEGORIES as readonly string[]).includes(trimmed);
  }
  if (type === 'maintenance') {
    const parsed = parseMaintenanceSubCategory(trimmed);
    return !parsed.isLegacy;
  }
  return false;
}

export function resolveNonFuelSubCategory(
  type: Exclude<ExpenseType, 'fuel'>,
  raw?: string | null
): string {
  const trimmed = (raw || '').trim();
  if (!trimmed) return getDefaultSubCategoryForType(type);
  const lower = trimmed.toLowerCase();

  if (type === 'insurance') {
    if ((INSURANCE_SUBCATEGORIES as readonly string[]).includes(trimmed)) return trimmed;
    if (LEGACY_INSURANCE_ALIASES[lower]) return LEGACY_INSURANCE_ALIASES[lower];
    return trimmed;
  }
  if (type === 'operating') {
    if ((OPERATING_SUBCATEGORIES as readonly string[]).includes(trimmed)) return trimmed;
    if (LEGACY_OPERATING_ALIASES[lower]) return LEGACY_OPERATING_ALIASES[lower];
    return trimmed;
  }
  // Maintenance: preserve exact legacy string if not already formatted, or return formatted
  const parsed = parseMaintenanceSubCategory(trimmed);
  if (!parsed.isLegacy) {
    return formatMaintenanceSubCategory(
      parsed.systemLabel,
      parsed.componentLabel,
      parsed.positions
    );
  }
  return trimmed;
}

export function isAccessorySubCategory(subCategory?: string | null): boolean {
  const lower = (subCategory || '').trim().toLowerCase();
  return lower === 'accessories & upgrades' || lower === 'accessories/upgrades';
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
  const { baseText, positions: parsedPositions } = extractPositionsFromText(raw);
  const positions = explicitNorm.length > 0 ? explicitNorm : parsedPositions;
  const parsed = parseMaintenanceSubCategory(raw, positions);
  if (!parsed.isLegacy) {
    return {
      baseLabel: `${parsed.systemLabel} · ${parsed.componentLabel}`,
      systemLabel: parsed.systemLabel,
      componentLabel: parsed.componentLabel,
      positions,
      positionBadge: formatPositionTag(positions),
    };
  }
  return {
    baseLabel: baseText,
    positions,
    positionBadge: formatPositionTag(positions),
  };
}
