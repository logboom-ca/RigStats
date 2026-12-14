import {
  bindValues,
  isValidId,
  jsonResponse,
  parseJsonBody,
  parseUpdatedAfterParam,
  requireDbBinding,
  requireHouseholdAuth,
  withApiErrorHandling,
} from './_auth';
import type {
  D1PreparedStatement,
  PagesContext,
  SyncConflictRecord,
  SyncEntityKind,
} from './_types';

const ENDPOINT = '/api/sync';
const MAX_ENTITY_BATCH = 250;
const MAX_TOTAL_MUTATIONS = 600;

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const TIME_RE = /^([01][0-9]|2[0-3]):[0-5][0-9]$/;

const VALID_VEHICLE_TYPES = new Set(['vehicle', 'trailer']);
const VALID_TRAILER_TYPES = new Set(['travel', 'utility', 'flatbed', 'boat', 'cargo', 'other']);
const VALID_FUEL_GRADES = new Set(['Regular', 'Mid', 'Premium', 'Diesel']);
const VALID_CURRENCIES = new Set(['CAD', 'USD']);
const VALID_VOLUME_UNITS = new Set(['L', 'gal', 'kWh', 'kg']);
const VALID_TRIP_CATEGORIES = new Set(['road_trip', 'business', 'towing', 'personal']);
const VALID_TRIP_STATUSES = new Set(['planned', 'active', 'completed']);
const VALID_EXPENSE_TYPES = new Set(['fuel', 'maintenance', 'insurance', 'operating']);
const VALID_TRIGGER_MODES = new Set(['distance_only', 'time_only', 'whichever_first']);
const VALID_TIRE_SEASONS = new Set(['all_season', 'winter', 'all_terrain', 'summer']);
const VALID_TIRE_STATUSES = new Set(['mounted', 'stored', 'retired']);
const VALID_TIRE_EVENT_TYPES = new Set(['mount', 'remove', 'rotate', 'inspect']);
const VALID_CHECKLIST_CATEGORIES = new Set([
  'seasonal',
  'pre_trip',
  'battery',
  'safety',
  'maintenance',
  'other',
]);
const VALID_ASSET_SCOPES = new Set(['all', 'vehicle', 'trailer']);
const VALID_RUN_STATUSES = new Set(['in_progress', 'completed']);
const VALID_ITEM_STATUSES = new Set(['pending', 'pass', 'flagged', 'na']);
const VALID_ISSUE_SEVERITIES = new Set(['low', 'medium', 'high', 'critical']);
const VALID_ISSUE_STATUSES = new Set(['open', 'monitoring', 'parts_ordered', 'resolved']);
const VALID_ISSUE_CATEGORIES = new Set([
  'mechanical',
  'body_seals',
  'electrical',
  'hvac',
  'suspension_tires',
  'plumbing_camper',
  'interior',
  'other',
]);
const VALID_TREAD_UNITS = new Set(['mm', '32nds']);
const VALID_WEAR_UNITS = new Set(['mm', '32nds', '%']);

// --- DB Row Interfaces ---
interface VehicleRow {
  id: string;
  household_id: string;
  asset_type: string;
  trailer_type: string | null;
  name: string;
  year: number;
  make: string;
  model: string;
  fuel_type: string;
  fuel_tank_capacity_l: number | null;
  color: string;
  initial_odometer: number;
  initial_odometer_date: string | null;
  initial_nights: number | null;
  purchase_date: string | null;
  purchase_price: number | null;
  purchase_currency: string | null;
  purchase_dealer: string | null;
  vin: string | null;
  license_plate: string | null;
  specs_json: string | null;
  notes: string | null;
  is_active: number;
  version: number;
  deleted_at: string | null;
  created_at: string;
  updated_at: string;
}

interface TripRow {
  id: string;
  household_id: string;
  vehicle_id: string;
  trailer_id: string | null;
  name: string;
  category: string;
  status: string;
  start_date: string;
  end_date: string | null;
  start_odometer: number | null;
  end_odometer: number | null;
  distance_km: number | null;
  towing: number;
  is_off_road: number;
  waypoints_json: string | null;
  external_ref: string | null;
  notes: string;
  version: number;
  deleted_at: string | null;
  created_at: string;
  updated_at: string;
}

interface ExpenseJoinRow {
  id: string;
  household_id: string;
  vehicle_id: string;
  trip_id: string | null;
  date: string;
  time: string | null;
  type: string;
  sub_category: string | null;
  odometer: number;
  is_odometer_estimated?: number | null;
  is_draft?: number | null;
  total_cost: number;
  currency: string | null;
  original_total_cost: number | null;
  exchange_rate_to_cad: number | null;
  vendor: string;
  brand: string | null;
  latitude: number | null;
  longitude: number | null;
  coverage_months: number | null;
  next_due_odometer: number | null;
  next_due_date: string | null;
  warranty_expires: string | null;
  maintenance_plan_ids_json: string | null;
  line_items_json?: string | null;
  notes: string;
  submitted_by: string;
  version: number;
  deleted_at: string | null;
  created_at: string;
  updated_at: string;
  fe_trailer_id: string | null;
  fe_litres: number | null;
  fe_price_per_litre: number | null;
  fe_pump_discount_per_litre: number | null;
  fe_original_volume: number | null;
  fe_original_volume_unit: string | null;
  fe_fuel_grade: string | null;
  fe_is_full_tank: number | null;
  fe_missed_fill_up: number | null;
  fe_towing: number | null;
  fe_is_off_road: number | null;
}

interface MaintenancePlanRow {
  id: string;
  household_id: string;
  vehicle_id: string;
  preset_id: string | null;
  title: string;
  sub_category: string;
  interval_km: number | null;
  interval_months: number | null;
  trigger_mode: string | null;
  last_done_odometer: number | null;
  last_done_date: string | null;
  override_next_due_odometer: number | null;
  override_next_due_date: string | null;
  match_keywords: string;
  notes: string;
  is_enabled: number;
  sort_order: number;
  version: number;
  deleted_at: string | null;
  created_at: string;
  updated_at: string;
  snoozed_until?: string | null;
}

interface TireSetRow {
  id: string;
  household_id: string;
  vehicle_id: string;
  name: string;
  season: string;
  brand: string;
  model: string;
  size: string;
  dot_code: string | null;
  purchase_date: string | null;
  purchase_cost: number | null;
  warranty_km: number | null;
  rotation_interval_km: number;
  initial_tread_depth_mm: number | null;
  installed_date: string | null;
  installed_time: string | null;
  installed_odometer: number | null;
  status: string;
  notes: string;
  version: number;
  deleted_at: string | null;
  created_at: string;
  updated_at: string;
  starting_tread_depth?: number | null;
  min_tread_depth?: number | null;
  tread_unit?: string | null;
}

interface TireEventRow {
  id: string;
  household_id: string;
  vehicle_id: string;
  tire_set_id: string;
  event_type: string;
  date: string;
  time: string | null;
  odometer: number;
  tread_depth_fl: number | null;
  tread_depth_fr: number | null;
  tread_depth_rl: number | null;
  tread_depth_rr: number | null;
  rotation_pattern: string | null;
  notes: string;
  submitted_by: string;
  version: number;
  deleted_at: string | null;
  created_at: string;
  updated_at: string;
}

interface ChecklistTemplateRow {
  id: string;
  household_id: string;
  vehicle_id: string | null;
  title: string;
  category: string;
  asset_scope: string;
  interval_months: number | null;
  interval_km: number | null;
  due_month: number | null;
  items_json: string;
  is_preset: number;
  version: number;
  deleted_at: string | null;
  created_at: string;
  updated_at: string;
  snoozed_until?: string | null;
}

interface ChecklistRunRow {
  id: string;
  household_id: string;
  template_id: string;
  vehicle_id: string;
  title: string;
  status: string;
  started_date: string;
  completed_date: string | null;
  odometer: number | null;
  results_json: string;
  notes: string;
  submitted_by: string;
  version: number;
  deleted_at: string | null;
  created_at: string;
  updated_at: string;
}

interface VehicleIssueRow {
  id: string;
  household_id: string;
  vehicle_id: string;
  trip_id: string | null;
  checklist_run_id: string | null;
  title: string;
  category: string;
  severity: string;
  status: string;
  reported_date: string;
  reported_odometer: number | null;
  symptoms: string;
  troubleshooting_notes: string;
  resolved_date: string | null;
  resolved_odometer: number | null;
  resolved_expense_id: string | null;
  submitted_by: string;
  version: number;
  deleted_at: string | null;
  created_at: string;
  updated_at: string;
}

interface AttachmentRow {
  id: string;
  household_id: string;
  entity_type: string;
  entity_id: string;
  r2_key: string;
  file_name: string;
  mime_type: string;
  byte_size: number | null;
  uploaded_by: string | null;
  deleted_at: string | null;
  r2_purged_at: string | null;
  created_at: string;
}

interface WearItemRow {
  id: string;
  household_id: string;
  vehicle_id: string;
  name: string;
  category: string;
  position: string;
  unit: string;
  starting_value: number;
  min_threshold: number;
  installed_date: string | null;
  installed_odometer: number | null;
  readings_json: string;
  is_active: number;
  version: number;
  deleted_at: string | null;
  created_at: string;
  updated_at: string;
}

interface PartInventoryRow {
  id: string;
  household_id: string;
  vehicle_id: string | null;
  name: string;
  part_number: string;
  category: string;
  quantity_on_hand: number;
  unit_cost: number | null;
  currency: string;
  vendor: string;
  notes: string;
  version: number;
  deleted_at: string | null;
  created_at: string;
  updated_at: string;
}

// --- Sanitizers & Row Mappers ---
function parseOptionalIntRange(val: unknown, min: number, max: number): number | null {
  if (val === undefined || val === null || val === '') return null;
  const n = Number(val);
  if (!Number.isFinite(n)) return null;
  const rounded = Math.round(n);
  if (rounded < min || rounded > max) return null;
  return rounded;
}

function parseOptionalNonNegInt(val: unknown, max: number): number | null {
  return parseOptionalIntRange(val, 0, max);
}

function parseOptionalPositiveInt(val: unknown, max: number): number | null {
  return parseOptionalIntRange(val, 1, max);
}

function parseOptionalTread(val: unknown): number | null {
  if (val === undefined || val === null || val === '') return null;
  const n = Number(val);
  if (!Number.isFinite(n) || n < 0 || n > 50) return null;
  return Number(n.toFixed(2));
}

function parseOptionalIsoDate(val: unknown): string | null {
  if (typeof val !== 'string') return null;
  const trimmed = val.trim();
  return ISO_DATE_RE.test(trimmed) ? trimmed : null;
}

function sanitizeWearReadingsJson(raw: unknown): string {
  let list: unknown[] = [];
  if (typeof raw === 'string') {
    try {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) list = parsed;
    } catch {
      return '[]';
    }
  } else if (Array.isArray(raw)) {
    list = raw;
  }
  const clean: Array<Record<string, unknown>> = [];
  for (const entry of list.slice(0, 500)) {
    if (!entry || typeof entry !== 'object') continue;
    const obj = entry as Record<string, unknown>;
    const date = parseOptionalIsoDate(obj.date);
    const odometer = Number(obj.odometer);
    const value = Number(obj.value);
    if (!date || !Number.isFinite(odometer) || odometer < 0 || !Number.isFinite(value) || value < 0) {
      continue;
    }
    const item: Record<string, unknown> = {
      date,
      odometer: Math.round(odometer),
      value: Number(value.toFixed(2)),
    };
    if (isValidId(obj.expenseId)) {
      item.expenseId = obj.expenseId;
    }
    if (typeof obj.notes === 'string' && obj.notes.trim()) {
      item.notes = obj.notes.trim().slice(0, 300);
    }
    clean.push(item);
  }
  return JSON.stringify(clean);
}

function parseClientVersion(raw: unknown): number {
  const n = Number(raw);
  return Number.isFinite(n) && n >= 1 ? Math.round(n) : 1;
}

function sanitizeSpecsJson(raw: unknown): string | null {
  if (raw === undefined || raw === null || raw === '') return null;
  let parsed: unknown;
  if (typeof raw === 'string') {
    if (raw.length > 32_000) return null;
    try {
      parsed = JSON.parse(raw);
    } catch {
      return null;
    }
  } else if (typeof raw === 'object' && !Array.isArray(raw)) {
    parsed = raw;
  } else {
    return null;
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
  const obj = parsed as Record<string, unknown>;
  const cleaned: Record<string, unknown> = { schemaVersion: 1 };

  const cleanFieldMap = (src: unknown): Record<string, string> => {
    const out: Record<string, string> = {};
    if (!src || typeof src !== 'object' || Array.isArray(src)) return out;
    for (const [k, val] of Object.entries(src as Record<string, unknown>).slice(0, 60)) {
      const key = String(k).trim().slice(0, 64);
      const str = typeof val === 'string' ? val.trim().slice(0, 240) : '';
      if (key && str) out[key] = str;
    }
    return out;
  };

  const fields = cleanFieldMap(obj.fields);
  if (Object.keys(fields).length > 0) cleaned.fields = fields;
  const partNumbers = cleanFieldMap(obj.partNumbers);
  if (Object.keys(partNumbers).length > 0) cleaned.partNumbers = partNumbers;

  if (Array.isArray(obj.customSpecs)) {
    const customSpecs = obj.customSpecs
      .slice(0, 40)
      .map((item, idx) => {
        if (!item || typeof item !== 'object') return null;
        const rec = item as Record<string, unknown>;
        const label = String(rec.label || '').trim().slice(0, 80);
        const value = String(rec.value || '').trim().slice(0, 200);
        const partNumber = String(rec.partNumber || '').trim().slice(0, 80);
        const category = String(rec.category || '').trim().slice(0, 40);
        const notes = String(rec.notes || '').trim().slice(0, 200);
        if (!label && !value && !partNumber) return null;
        return {
          id:
            typeof rec.id === 'string' && rec.id.trim()
              ? rec.id.trim().slice(0, 64)
              : `spec-${idx + 1}`,
          label: label || `Custom Spec ${idx + 1}`,
          value,
          ...(partNumber ? { partNumber } : {}),
          ...(category ? { category } : {}),
          ...(notes ? { notes } : {}),
        };
      })
      .filter(Boolean);
    if (customSpecs.length > 0) cleaned.customSpecs = customSpecs;
  }

  if (!cleaned.fields && !cleaned.partNumbers && !cleaned.customSpecs) return null;
  const serialized = JSON.stringify(cleaned);
  return serialized.length <= 32_000 ? serialized : null;
}

function sanitizeWaypointsJson(raw: unknown): string | null {
  if (raw === undefined || raw === null || raw === '') return null;
  let parsed: unknown;
  if (typeof raw === 'string') {
    if (raw.length > 32_000) return null;
    try {
      parsed = JSON.parse(raw);
    } catch {
      return null;
    }
  } else if (Array.isArray(raw)) {
    parsed = raw;
  } else {
    return null;
  }
  if (!Array.isArray(parsed)) return null;
  const cleaned = parsed.slice(0, 60).map((wp, idx) => {
    const obj = (wp && typeof wp === 'object' ? wp : {}) as Record<string, unknown>;
    const lat = obj.lat !== undefined && obj.lat !== null && obj.lat !== '' ? Number(obj.lat) : NaN;
    const lng = obj.lng !== undefined && obj.lng !== null && obj.lng !== '' ? Number(obj.lng) : NaN;
    const hasCoords =
      Number.isFinite(lat) && Number.isFinite(lng) && lat >= -90 && lat <= 90 && lng >= -180 && lng <= 180;
    const odo =
      obj.odometer !== undefined && obj.odometer !== null && obj.odometer !== ''
        ? Number(obj.odometer)
        : NaN;
    const rawTime = typeof obj.time === 'string' ? obj.time.trim() : '';
    const hasTime = TIME_RE.test(rawTime);
    const rawAnchorId = typeof obj.anchorExpenseId === 'string' ? obj.anchorExpenseId.trim() : '';
    const rawAnchorPos = obj.anchorPosition;
    const hasAnchor =
      isValidId(rawAnchorId) && (rawAnchorPos === 'before' || rawAnchorPos === 'after');
    return {
      id: typeof obj.id === 'string' && obj.id.trim() ? obj.id.trim().slice(0, 64) : `wp-${idx + 1}`,
      name: String(obj.name || `Stop ${idx + 1}`).trim().slice(0, 120),
      ...(hasCoords ? { lat: Number(lat.toFixed(6)), lng: Number(lng.toFixed(6)) } : {}),
      ...(typeof obj.date === 'string' && ISO_DATE_RE.test(obj.date.trim())
        ? { date: obj.date.trim() }
        : {}),
      ...(hasTime ? { time: rawTime } : {}),
      ...(Number.isFinite(odo) && odo >= 0 ? { odometer: Math.round(odo) } : {}),
      ...(typeof obj.notes === 'string' && obj.notes.trim()
        ? { notes: obj.notes.trim().slice(0, 200) }
        : {}),
      ...(hasAnchor
        ? {
            anchorExpenseId: rawAnchorId,
            anchorPosition: rawAnchorPos as 'before' | 'after',
          }
        : {}),
    };
  });
  return cleaned.length > 0 ? JSON.stringify(cleaned) : null;
}

function parsePlanIdsJson(raw: string | null): string[] | undefined {
  if (!raw) return undefined;
  try {
    const arr = JSON.parse(raw);
    if (!Array.isArray(arr)) return undefined;
    const valid = arr.filter(isValidId);
    return valid.length > 0 ? valid : undefined;
  } catch {
    return undefined;
  }
}

const WHEEL_POSITIONS = ['FL', 'FR', 'RL', 'RR'] as const;
type WheelPosition = (typeof WHEEL_POSITIONS)[number];
const WHEEL_POSITION_SET = new Set<string>(WHEEL_POSITIONS);
const MAX_EXPENSE_SUBCATEGORY_LEN = 60;

function sanitizeWheelPositions(raw: unknown): WheelPosition[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const set = new Set<WheelPosition>();
  for (const item of raw) {
    if (typeof item !== 'string') continue;
    const norm = item.trim().toUpperCase();
    if (WHEEL_POSITION_SET.has(norm)) {
      set.add(norm as WheelPosition);
    }
  }
  if (set.size === 0) return undefined;
  return WHEEL_POSITIONS.filter((p) => set.has(p));
}

function extractPositionsFromSubCategory(raw?: string | null): {
  baseText: string;
  positions: WheelPosition[];
} {
  const text = (raw || '').trim();
  if (!text) return { baseText: '', positions: [] };
  const trailingParen = text.match(/^(.*?)\s*\(([^()]+)\)\s*$/);
  if (!trailingParen) return { baseText: text, positions: [] };

  const baseCandidate = trailingParen[1].trim();
  const inside = trailingParen[2].trim();

  if (/^left$/i.test(inside)) return { baseText: baseCandidate, positions: ['FL'] };
  if (/^right$/i.test(inside)) return { baseText: baseCandidate, positions: ['FR'] };
  if (/^both$/i.test(inside)) return { baseText: baseCandidate, positions: ['FL', 'FR'] };
  if (/^all\s*4$/i.test(inside)) {
    return { baseText: baseCandidate, positions: [...WHEEL_POSITIONS] };
  }
  if (/^front(?:\s*axle)?$/i.test(inside)) {
    return { baseText: baseCandidate, positions: ['FL', 'FR'] };
  }
  if (/^rear(?:\s*axle)?$/i.test(inside)) {
    return { baseText: baseCandidate, positions: ['RL', 'RR'] };
  }

  const stripped = inside.replace(/^(?:front|rear)\s*:\s*/i, '');
  const tokens = stripped
    .split(/[\s,/]+/)
    .map((t) => t.trim().toUpperCase())
    .filter(Boolean);
  if (tokens.length > 0 && tokens.every((t) => WHEEL_POSITION_SET.has(t))) {
    const unique = new Set(tokens as WheelPosition[]);
    return {
      baseText: baseCandidate,
      positions: WHEEL_POSITIONS.filter((p) => unique.has(p)),
    };
  }

  return { baseText: text, positions: [] };
}

function formatPositionTagForStorage(positions: readonly WheelPosition[], compact = false): string {
  if (positions.length === 4) return 'All 4';
  if (!compact) {
    if (positions.length === 2 && positions[0] === 'FL' && positions[1] === 'FR') {
      return 'Front: FL, FR';
    }
    if (positions.length === 2 && positions[0] === 'RL' && positions[1] === 'RR') {
      return 'Rear: RL, RR';
    }
    return positions.join(', ');
  }
  return positions.join(',');
}

function mergeSubCategoryWithPositions(
  rawSubCategory: unknown,
  type: string,
  positions?: WheelPosition[]
): string | null {
  const trimmed =
    type !== 'fuel' && typeof rawSubCategory === 'string' ? rawSubCategory.trim() : '';
  if (type !== 'maintenance' || !positions || positions.length === 0) {
    return trimmed ? trimmed.slice(0, MAX_EXPENSE_SUBCATEGORY_LEN) : null;
  }

  if (trimmed) {
    const parsed = extractPositionsFromSubCategory(trimmed);
    const samePositions =
      parsed.positions.length === positions.length &&
      parsed.positions.every((p, idx) => p === positions[idx]);
    if (samePositions && trimmed.length <= MAX_EXPENSE_SUBCATEGORY_LEN) {
      return trimmed;
    }
    const base = parsed.positions.length > 0 ? parsed.baseText : trimmed;
    if (!base) {
      const fullOnly = `(${formatPositionTagForStorage(positions, false)})`;
      return fullOnly.length <= MAX_EXPENSE_SUBCATEGORY_LEN
        ? fullOnly
        : `(${formatPositionTagForStorage(positions, true)})`.slice(
            0,
            MAX_EXPENSE_SUBCATEGORY_LEN
          );
    }
    const normalCandidate = `${base} (${formatPositionTagForStorage(positions, false)})`;
    if (normalCandidate.length <= MAX_EXPENSE_SUBCATEGORY_LEN) {
      return normalCandidate;
    }
    const tightSuffix = ` (${formatPositionTagForStorage(positions, true)})`;
    const compactCandidate = `${base}${tightSuffix}`;
    if (compactCandidate.length <= MAX_EXPENSE_SUBCATEGORY_LEN) {
      return compactCandidate;
    }
    const maxBaseLen = Math.max(1, MAX_EXPENSE_SUBCATEGORY_LEN - tightSuffix.length);
    return `${base.slice(0, maxBaseLen).trim()}${tightSuffix}`;
  }

  const standalone = `(${formatPositionTagForStorage(positions, false)})`;
  return standalone.length <= MAX_EXPENSE_SUBCATEGORY_LEN
    ? standalone
    : `(${formatPositionTagForStorage(positions, true)})`.slice(0, MAX_EXPENSE_SUBCATEGORY_LEN);
}

interface SanitizedLineItem {
  id: string;
  label: string;
  subCategory?: string;
  amount: number;
  maintenancePlanId?: string;
  positions?: WheelPosition[];
  notes?: string;
}

function sanitizeLineItems(raw: unknown, type: string): SanitizedLineItem[] | undefined {
  if (type === 'fuel') return undefined;
  let parsed: unknown = raw;
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (!trimmed) return undefined;
    try {
      parsed = JSON.parse(trimmed);
    } catch {
      return undefined;
    }
  }
  if (!Array.isArray(parsed)) return undefined;

  const out: SanitizedLineItem[] = [];
  for (let i = 0; i < Math.min(parsed.length, 50); i += 1) {
    const item = parsed[i];
    if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
    const obj = item as Record<string, unknown>;
    const label = typeof obj.label === 'string' ? obj.label.trim().slice(0, 120) : '';
    if (!label) continue;
    const amountRaw = Number(obj.amount);
    const amount =
      Number.isFinite(amountRaw) && amountRaw >= 0
        ? Math.min(10_000_000, Number(amountRaw.toFixed(2)))
        : 0;
    const id =
      typeof obj.id === 'string' && obj.id.trim().length > 0
        ? obj.id.trim().slice(0, 80)
        : `li-${i + 1}`;
    const subCategory =
      typeof obj.subCategory === 'string' && obj.subCategory.trim()
        ? obj.subCategory.trim().slice(0, 60)
        : undefined;
    const maintenancePlanId =
      type === 'maintenance' && isValidId(obj.maintenancePlanId)
        ? obj.maintenancePlanId
        : undefined;
    const positions = type === 'maintenance' ? sanitizeWheelPositions(obj.positions) : undefined;
    const notes =
      typeof obj.notes === 'string' && obj.notes.trim()
        ? obj.notes.trim().slice(0, 250)
        : undefined;
    out.push({
      id,
      label,
      amount,
      ...(subCategory ? { subCategory } : {}),
      ...(maintenancePlanId ? { maintenancePlanId } : {}),
      ...(positions ? { positions } : {}),
      ...(notes ? { notes } : {}),
    });
  }
  return out.length > 0 ? out : undefined;
}

function sanitizeChecklistItemsJson(raw: unknown): string {
  let parsed: unknown;
  if (typeof raw === 'string') {
    if (raw.length > 32_000) return '[]';
    try {
      parsed = JSON.parse(raw);
    } catch {
      return '[]';
    }
  } else if (Array.isArray(raw)) {
    parsed = raw;
  } else {
    return '[]';
  }
  if (!Array.isArray(parsed)) return '[]';
  const cleaned = parsed
    .slice(0, 80)
    .map((entry, idx) => {
      if (!entry || typeof entry !== 'object') return null;
      const obj = entry as Record<string, unknown>;
      const label = String(obj.label || '').trim().slice(0, 160);
      if (!label) return null;
      const section = String(obj.section || '').trim().slice(0, 60);
      const readingLabel = String(obj.readingLabel || '').trim().slice(0, 40);
      const readingUnit = String(obj.readingUnit || '').trim().slice(0, 20);
      const guidance = String(obj.guidance || '').trim().slice(0, 240);
      return {
        id:
          typeof obj.id === 'string' && obj.id.trim()
            ? obj.id.trim().slice(0, 64)
            : `item-${idx + 1}`,
        label,
        ...(section ? { section } : {}),
        ...(readingLabel ? { readingLabel } : {}),
        ...(readingUnit ? { readingUnit } : {}),
        ...(guidance ? { guidance } : {}),
      };
    })
    .filter(Boolean);
  const serialized = JSON.stringify(cleaned);
  return serialized.length <= 32_000 ? serialized : '[]';
}

function sanitizeChecklistResultsJson(raw: unknown): string {
  let parsed: unknown;
  if (typeof raw === 'string') {
    if (raw.length > 32_000) return '[]';
    try {
      parsed = JSON.parse(raw);
    } catch {
      return '[]';
    }
  } else if (Array.isArray(raw)) {
    parsed = raw;
  } else {
    return '[]';
  }
  if (!Array.isArray(parsed)) return '[]';
  const cleaned = parsed
    .slice(0, 80)
    .map((entry, idx) => {
      if (!entry || typeof entry !== 'object') return null;
      const obj = entry as Record<string, unknown>;
      const label = String(obj.label || '').trim().slice(0, 160);
      if (!label) return null;
      const section = String(obj.section || '').trim().slice(0, 60);
      const readingLabel = String(obj.readingLabel || '').trim().slice(0, 40);
      const readingUnit = String(obj.readingUnit || '').trim().slice(0, 20);
      const guidance = String(obj.guidance || '').trim().slice(0, 240);
      const status = VALID_ITEM_STATUSES.has(String(obj.status)) ? String(obj.status) : 'pending';
      const reading = String(obj.reading || '').trim().slice(0, 60);
      const notes = String(obj.notes || '').trim().slice(0, 300);
      const linkedIssueId = isValidId(obj.linkedIssueId) ? obj.linkedIssueId : undefined;
      return {
        itemId:
          typeof obj.itemId === 'string' && obj.itemId.trim()
            ? obj.itemId.trim().slice(0, 64)
            : `item-${idx + 1}`,
        label,
        ...(section ? { section } : {}),
        ...(readingLabel ? { readingLabel } : {}),
        ...(readingUnit ? { readingUnit } : {}),
        ...(guidance ? { guidance } : {}),
        status,
        ...(reading ? { reading } : {}),
        ...(notes ? { notes } : {}),
        ...(linkedIssueId ? { linkedIssueId } : {}),
      };
    })
    .filter(Boolean);
  const serialized = JSON.stringify(cleaned);
  return serialized.length <= 32_000 ? serialized : '[]';
}

function normalizeTriggerMode(
  raw: unknown,
  intervalKm: number | null,
  intervalMonths: number | null
): 'distance_only' | 'time_only' | 'whichever_first' {
  if (typeof raw === 'string' && VALID_TRIGGER_MODES.has(raw)) {
    return raw as 'distance_only' | 'time_only' | 'whichever_first';
  }
  if (intervalMonths === null && intervalKm !== null) return 'distance_only';
  if (intervalKm === null && intervalMonths !== null) return 'time_only';
  return 'whichever_first';
}

function mapVehicleRow(row: VehicleRow) {
  const vehicleType = VALID_VEHICLE_TYPES.has(row.asset_type) ? row.asset_type : 'vehicle';
  const trailerType =
    vehicleType === 'trailer'
      ? row.trailer_type && VALID_TRAILER_TYPES.has(row.trailer_type)
        ? row.trailer_type
        : 'travel'
      : undefined;
  return {
    id: row.id,
    householdId: row.household_id,
    vehicleType,
    ...(trailerType ? { trailerType } : {}),
    name: row.name,
    year: Number(row.year) || new Date().getFullYear(),
    make: row.make || '',
    model: row.model || '',
    fuelType: VALID_FUEL_GRADES.has(row.fuel_type) ? row.fuel_type : 'Regular',
    ...(row.fuel_tank_capacity_l !== null &&
    row.fuel_tank_capacity_l !== undefined &&
    Number.isFinite(Number(row.fuel_tank_capacity_l)) &&
    Number(row.fuel_tank_capacity_l) > 0
      ? { fuelTankCapacityLitres: Number(Number(row.fuel_tank_capacity_l).toFixed(1)) }
      : {}),
    color: row.color || '#87968D',
    initialOdometer: Number(row.initial_odometer) || 0,
    ...(row.initial_odometer_date ? { initialOdometerDate: row.initial_odometer_date } : {}),
    ...(row.initial_nights !== null &&
    row.initial_nights !== undefined &&
    Number(row.initial_nights) > 0
      ? { initialNights: Math.round(Number(row.initial_nights)) }
      : {}),
    ...(row.purchase_date ? { purchaseDate: row.purchase_date } : {}),
    ...(row.purchase_price !== null &&
    row.purchase_price !== undefined &&
    Number.isFinite(Number(row.purchase_price))
      ? { purchasePrice: Number(Number(row.purchase_price).toFixed(2)) }
      : {}),
    ...(row.purchase_currency && VALID_CURRENCIES.has(row.purchase_currency)
      ? { purchaseCurrency: row.purchase_currency }
      : {}),
    ...(row.purchase_dealer ? { purchaseDealer: row.purchase_dealer } : {}),
    ...(row.vin ? { vin: row.vin } : {}),
    ...(row.license_plate ? { licensePlate: row.license_plate } : {}),
    ...(row.specs_json ? { specsJson: row.specs_json } : {}),
    notes: typeof row.notes === 'string' ? row.notes : '',
    isActive: row.is_active !== 0,
    version: Math.max(1, Math.round(Number(row.version) || 1)),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    syncStatus: 'synced' as const,
  };
}

function mapTripRow(row: TripRow) {
  return {
    id: row.id,
    householdId: row.household_id,
    vehicleId: row.vehicle_id,
    ...(row.trailer_id ? { trailerId: row.trailer_id } : {}),
    name: row.name,
    category: VALID_TRIP_CATEGORIES.has(row.category) ? row.category : 'road_trip',
    status: VALID_TRIP_STATUSES.has(row.status) ? row.status : 'active',
    startDate: row.start_date,
    ...(row.end_date ? { endDate: row.end_date } : {}),
    ...(row.start_odometer !== null && row.start_odometer !== undefined
      ? { startOdometer: Number(row.start_odometer) }
      : {}),
    ...(row.end_odometer !== null && row.end_odometer !== undefined
      ? { endOdometer: Number(row.end_odometer) }
      : {}),
    ...(row.distance_km !== null && row.distance_km !== undefined
      ? { distanceKm: Number(row.distance_km) }
      : {}),
    towing: Number(row.towing) === 1,
    isOffRoad: Number(row.is_off_road) === 1,
    ...(row.waypoints_json ? { waypointsJson: row.waypoints_json } : {}),
    ...(row.external_ref ? { externalRef: row.external_ref } : {}),
    notes: row.notes || '',
    version: Math.max(1, Math.round(Number(row.version) || 1)),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    syncStatus: 'synced' as const,
  };
}

function mapExpenseRow(row: ExpenseJoinRow) {
  const type = VALID_EXPENSE_TYPES.has(row.type) ? row.type : 'operating';
  const planIds = parsePlanIdsJson(row.maintenance_plan_ids_json);
  const lineItems = sanitizeLineItems(row.line_items_json ?? null, type);
  const positions =
    type === 'maintenance' && row.sub_category
      ? extractPositionsFromSubCategory(row.sub_category).positions
      : [];
  return {
    id: row.id,
    householdId: row.household_id,
    vehicleId: row.vehicle_id,
    ...(row.trip_id ? { tripId: row.trip_id } : {}),
    date: row.date,
    ...(row.time ? { time: row.time } : {}),
    type,
    odometer: Number(row.odometer) || 0,
    ...(Number(row.is_odometer_estimated ?? 0) === 1 ? { odometerEstimated: true } : {}),
    ...(type === 'fuel' && Number(row.is_draft ?? 0) === 1 ? { isDraft: true } : {}),
    totalCost: Number(row.total_cost) || 0,
    currency: row.currency && VALID_CURRENCIES.has(row.currency) ? row.currency : 'CAD',
    ...(row.original_total_cost !== null &&
    row.original_total_cost !== undefined &&
    Number.isFinite(Number(row.original_total_cost))
      ? { originalTotalCost: Number(row.original_total_cost) }
      : {}),
    ...(row.exchange_rate_to_cad !== null &&
    row.exchange_rate_to_cad !== undefined &&
    Number.isFinite(Number(row.exchange_rate_to_cad))
      ? { exchangeRateToCad: Number(row.exchange_rate_to_cad) }
      : {}),
    vendor: row.vendor || '',
    ...(row.brand ? { brand: row.brand } : {}),
    ...(row.latitude !== null && row.latitude !== undefined ? { latitude: Number(row.latitude) } : {}),
    ...(row.longitude !== null && row.longitude !== undefined
      ? { longitude: Number(row.longitude) }
      : {}),
    notes: row.notes || '',
    submittedBy: row.submitted_by || 'Driver',
    ...(type === 'fuel'
      ? {
          ...(row.fe_litres !== null && row.fe_litres !== undefined
            ? { litres: Number(row.fe_litres) }
            : {}),
          ...(row.fe_price_per_litre !== null && row.fe_price_per_litre !== undefined
            ? { pricePerLitre: Number(row.fe_price_per_litre) }
            : {}),
          ...(row.fe_pump_discount_per_litre !== null &&
          row.fe_pump_discount_per_litre !== undefined &&
          Number(row.fe_pump_discount_per_litre) > 0
            ? { pumpDiscountPerLitre: Number(row.fe_pump_discount_per_litre) }
            : {}),
          ...(row.fe_original_volume !== null && row.fe_original_volume !== undefined
            ? { originalVolume: Number(row.fe_original_volume) }
            : {}),
          ...(row.fe_original_volume_unit && VALID_VOLUME_UNITS.has(row.fe_original_volume_unit)
            ? { originalVolumeUnit: row.fe_original_volume_unit }
            : { originalVolumeUnit: 'L' }),
          isFullTank: row.fe_is_full_tank !== 0,
          missedFillUp: Number(row.fe_missed_fill_up) === 1,
          ...(row.fe_fuel_grade && VALID_FUEL_GRADES.has(row.fe_fuel_grade)
            ? { fuelGrade: row.fe_fuel_grade }
            : {}),
          towing: Number(row.fe_towing) === 1,
          isOffRoad: Number(row.fe_is_off_road) === 1,
          ...(row.fe_trailer_id ? { trailerId: row.fe_trailer_id } : {}),
        }
      : {
          ...(row.sub_category ? { subCategory: row.sub_category } : {}),
          ...(type === 'maintenance' && positions.length > 0 ? { positions } : {}),
          ...(row.coverage_months !== null && row.coverage_months !== undefined
            ? { coverageMonths: Number(row.coverage_months) }
            : {}),
          ...(type === 'maintenance' &&
          row.next_due_odometer !== null &&
          row.next_due_odometer !== undefined &&
          Number(row.next_due_odometer) >= 1
            ? { nextDueOdometer: Math.round(Number(row.next_due_odometer)) }
            : {}),
          ...(row.next_due_date && ISO_DATE_RE.test(row.next_due_date)
            ? { nextDueDate: row.next_due_date }
            : {}),
          ...(type === 'maintenance' &&
          row.warranty_expires &&
          ISO_DATE_RE.test(row.warranty_expires)
            ? { warrantyExpires: row.warranty_expires }
            : {}),
          ...(type === 'maintenance' && planIds ? { maintenancePlanIds: planIds } : {}),
          ...(lineItems ? { lineItems } : {}),
        }),
    version: Math.max(1, Math.round(Number(row.version) || 1)),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    syncStatus: 'synced' as const,
  };
}

function mapMaintenancePlanRow(row: MaintenancePlanRow) {
  const intervalKm =
    row.interval_km !== null && row.interval_km !== undefined && Number(row.interval_km) >= 1
      ? Math.round(Number(row.interval_km))
      : null;
  const intervalMonths =
    row.interval_months !== null &&
    row.interval_months !== undefined &&
    Number(row.interval_months) >= 1
      ? Math.round(Number(row.interval_months))
      : null;
  return {
    id: row.id,
    householdId: row.household_id,
    vehicleId: row.vehicle_id,
    ...(row.preset_id ? { presetId: row.preset_id } : {}),
    title: row.title,
    subCategory: row.sub_category || 'Scheduled Service',
    ...(intervalKm !== null ? { intervalKm } : {}),
    ...(intervalMonths !== null ? { intervalMonths } : {}),
    triggerMode: normalizeTriggerMode(row.trigger_mode, intervalKm, intervalMonths),
    ...(row.last_done_odometer !== null &&
    row.last_done_odometer !== undefined &&
    Number(row.last_done_odometer) >= 0
      ? { lastDoneOdometer: Math.round(Number(row.last_done_odometer)) }
      : {}),
    ...(row.last_done_date && ISO_DATE_RE.test(row.last_done_date)
      ? { lastDoneDate: row.last_done_date }
      : {}),
    ...(row.override_next_due_odometer !== null &&
    row.override_next_due_odometer !== undefined &&
    Number(row.override_next_due_odometer) >= 1
      ? { overrideNextDueOdometer: Math.round(Number(row.override_next_due_odometer)) }
      : {}),
    ...(row.override_next_due_date && ISO_DATE_RE.test(row.override_next_due_date)
      ? { overrideNextDueDate: row.override_next_due_date }
      : {}),
    matchKeywords: row.match_keywords || '',
    notes: row.notes || '',
    isEnabled: Number(row.is_enabled) !== 0,
    sortOrder: Math.round(Number(row.sort_order) || 0),
    ...(row.snoozed_until && ISO_DATE_RE.test(row.snoozed_until)
      ? { snoozedUntil: row.snoozed_until }
      : {}),
    version: Math.max(1, Math.round(Number(row.version) || 1)),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    syncStatus: 'synced' as const,
  };
}

function mapTireSetRow(row: TireSetRow) {
  return {
    id: row.id,
    householdId: row.household_id,
    vehicleId: row.vehicle_id,
    name: row.name,
    season: VALID_TIRE_SEASONS.has(row.season) ? row.season : 'all_season',
    brand: row.brand || '',
    model: row.model || '',
    size: row.size || '',
    ...(row.dot_code ? { dotCode: row.dot_code } : {}),
    ...(row.purchase_date && ISO_DATE_RE.test(row.purchase_date)
      ? { purchaseDate: row.purchase_date }
      : {}),
    ...(row.purchase_cost !== null && row.purchase_cost !== undefined
      ? { purchaseCost: Number(row.purchase_cost) }
      : {}),
    ...(row.warranty_km !== null && row.warranty_km !== undefined
      ? { warrantyKm: Math.round(Number(row.warranty_km)) }
      : {}),
    rotationIntervalKm: Math.max(1000, Math.round(Number(row.rotation_interval_km) || 10000)),
    ...(row.initial_tread_depth_mm !== null && row.initial_tread_depth_mm !== undefined
      ? { initialTreadDepthMm: Number(row.initial_tread_depth_mm) }
      : {}),
    ...(row.starting_tread_depth !== null && row.starting_tread_depth !== undefined
      ? { startingTreadDepth: Number(row.starting_tread_depth) }
      : {}),
    ...(row.min_tread_depth !== null && row.min_tread_depth !== undefined
      ? { minTreadDepth: Number(row.min_tread_depth) }
      : {}),
    treadUnit: VALID_TREAD_UNITS.has(String(row.tread_unit)) ? String(row.tread_unit) : 'mm',
    ...(row.installed_date && ISO_DATE_RE.test(row.installed_date)
      ? { installedDate: row.installed_date }
      : {}),
    ...(row.installed_time && TIME_RE.test(row.installed_time)
      ? { installedTime: row.installed_time }
      : {}),
    ...(row.installed_odometer !== null && row.installed_odometer !== undefined
      ? { installedOdometer: Math.max(0, Math.round(Number(row.installed_odometer))) }
      : {}),
    status: VALID_TIRE_STATUSES.has(row.status) ? row.status : 'stored',
    notes: row.notes || '',
    version: Math.max(1, Math.round(Number(row.version) || 1)),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    syncStatus: 'synced' as const,
  };
}

function mapTireEventRow(row: TireEventRow) {
  return {
    id: row.id,
    householdId: row.household_id,
    vehicleId: row.vehicle_id,
    tireSetId: row.tire_set_id,
    eventType: VALID_TIRE_EVENT_TYPES.has(row.event_type) ? row.event_type : 'inspect',
    date: row.date,
    ...(row.time ? { time: row.time } : {}),
    odometer: Math.max(0, Math.round(Number(row.odometer) || 0)),
    ...(row.tread_depth_fl !== null && row.tread_depth_fl !== undefined
      ? { treadDepthFL: Number(row.tread_depth_fl) }
      : {}),
    ...(row.tread_depth_fr !== null && row.tread_depth_fr !== undefined
      ? { treadDepthFR: Number(row.tread_depth_fr) }
      : {}),
    ...(row.tread_depth_rl !== null && row.tread_depth_rl !== undefined
      ? { treadDepthRL: Number(row.tread_depth_rl) }
      : {}),
    ...(row.tread_depth_rr !== null && row.tread_depth_rr !== undefined
      ? { treadDepthRR: Number(row.tread_depth_rr) }
      : {}),
    ...(row.rotation_pattern ? { rotationPattern: row.rotation_pattern } : {}),
    notes: row.notes || '',
    submittedBy: row.submitted_by || 'Driver',
    version: Math.max(1, Math.round(Number(row.version) || 1)),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    syncStatus: 'synced' as const,
  };
}

function mapTemplateRow(row: ChecklistTemplateRow) {
  return {
    id: row.id,
    householdId: row.household_id,
    ...(row.vehicle_id ? { vehicleId: row.vehicle_id } : {}),
    title: row.title,
    category: VALID_CHECKLIST_CATEGORIES.has(row.category) ? row.category : 'seasonal',
    assetScope: VALID_ASSET_SCOPES.has(row.asset_scope) ? row.asset_scope : 'all',
    ...(row.interval_months !== null &&
    row.interval_months !== undefined &&
    Number(row.interval_months) >= 1
      ? { intervalMonths: Math.round(Number(row.interval_months)) }
      : {}),
    ...(row.interval_km !== null && row.interval_km !== undefined && Number(row.interval_km) >= 1
      ? { intervalKm: Math.round(Number(row.interval_km)) }
      : {}),
    ...(row.due_month !== null &&
    row.due_month !== undefined &&
    Number(row.due_month) >= 1 &&
    Number(row.due_month) <= 12
      ? { dueMonth: Math.round(Number(row.due_month)) }
      : {}),
    itemsJson: row.items_json || '[]',
    isPreset: row.is_preset === 1,
    ...(row.snoozed_until && ISO_DATE_RE.test(row.snoozed_until)
      ? { snoozedUntil: row.snoozed_until }
      : {}),
    version: Math.max(1, Math.round(Number(row.version) || 1)),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    syncStatus: 'synced' as const,
  };
}

function mapRunRow(row: ChecklistRunRow) {
  return {
    id: row.id,
    householdId: row.household_id,
    templateId: row.template_id,
    vehicleId: row.vehicle_id,
    title: row.title,
    status: VALID_RUN_STATUSES.has(row.status) ? row.status : 'in_progress',
    startedDate: row.started_date,
    ...(row.completed_date && ISO_DATE_RE.test(row.completed_date)
      ? { completedDate: row.completed_date }
      : {}),
    ...(row.odometer !== null && row.odometer !== undefined && Number(row.odometer) >= 0
      ? { odometer: Math.round(Number(row.odometer)) }
      : {}),
    resultsJson: row.results_json || '[]',
    notes: row.notes || '',
    completedBy: row.submitted_by || 'Driver',
    version: Math.max(1, Math.round(Number(row.version) || 1)),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    syncStatus: 'synced' as const,
  };
}

function mapIssueRow(row: VehicleIssueRow) {
  return {
    id: row.id,
    householdId: row.household_id,
    vehicleId: row.vehicle_id,
    ...(row.trip_id ? { tripId: row.trip_id } : {}),
    ...(row.checklist_run_id ? { checklistRunId: row.checklist_run_id } : {}),
    title: row.title,
    category: VALID_ISSUE_CATEGORIES.has(row.category) ? row.category : 'mechanical',
    severity: VALID_ISSUE_SEVERITIES.has(row.severity) ? row.severity : 'medium',
    status: VALID_ISSUE_STATUSES.has(row.status) ? row.status : 'open',
    reportedDate: row.reported_date,
    ...(row.reported_odometer !== null &&
    row.reported_odometer !== undefined &&
    Number(row.reported_odometer) >= 0
      ? { reportedOdometer: Math.round(Number(row.reported_odometer)) }
      : {}),
    symptoms: row.symptoms || '',
    troubleshootingNotes: row.troubleshooting_notes || '',
    ...(row.resolved_date && ISO_DATE_RE.test(row.resolved_date)
      ? { resolvedDate: row.resolved_date }
      : {}),
    ...(row.resolved_odometer !== null &&
    row.resolved_odometer !== undefined &&
    Number(row.resolved_odometer) >= 0
      ? { resolvedOdometer: Math.round(Number(row.resolved_odometer)) }
      : {}),
    ...(row.resolved_expense_id ? { resolvedExpenseId: row.resolved_expense_id } : {}),
    reportedBy: row.submitted_by || 'Driver',
    version: Math.max(1, Math.round(Number(row.version) || 1)),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    syncStatus: 'synced' as const,
  };
}

function mapAttachmentRow(row: AttachmentRow) {
  return {
    id: row.id,
    householdId: row.household_id,
    entityType: row.entity_type,
    entityId: row.entity_id,
    r2Key: row.r2_key,
    fileName: row.file_name,
    mimeType: row.mime_type,
    ...(row.byte_size !== null && row.byte_size !== undefined
      ? { byteSize: Number(row.byte_size) }
      : {}),
    ...(row.uploaded_by ? { uploadedBy: row.uploaded_by } : {}),
    createdAt: row.created_at,
    syncStatus: 'synced' as const,
  };
}

function mapWearItemRow(row: WearItemRow) {
  return {
    id: row.id,
    householdId: row.household_id,
    vehicleId: row.vehicle_id,
    name: row.name,
    category: row.category || 'brakes',
    position: row.position || 'All',
    unit: VALID_WEAR_UNITS.has(row.unit) ? row.unit : 'mm',
    startingValue: Number(row.starting_value),
    minThreshold: Number(row.min_threshold),
    ...(row.installed_date && ISO_DATE_RE.test(row.installed_date)
      ? { installedDate: row.installed_date }
      : {}),
    ...(row.installed_odometer !== null && row.installed_odometer !== undefined
      ? { installedOdometer: Math.max(0, Math.round(Number(row.installed_odometer))) }
      : {}),
    readingsJson: row.readings_json || '[]',
    isActive: Number(row.is_active) !== 0,
    version: Math.max(1, Math.round(Number(row.version) || 1)),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    syncStatus: 'synced' as const,
  };
}

function mapPartInventoryRow(row: PartInventoryRow) {
  return {
    id: row.id,
    householdId: row.household_id,
    ...(row.vehicle_id ? { vehicleId: row.vehicle_id } : { vehicleId: null }),
    name: row.name,
    partNumber: row.part_number || '',
    category: row.category || 'filters',
    quantityOnHand: Math.max(0, Number(row.quantity_on_hand) || 0),
    ...(row.unit_cost !== null && row.unit_cost !== undefined
      ? { unitCost: Number(row.unit_cost) }
      : { unitCost: null }),
    currency: VALID_CURRENCIES.has(row.currency) ? row.currency : 'CAD',
    vendor: row.vendor || '',
    notes: row.notes || '',
    version: Math.max(1, Math.round(Number(row.version) || 1)),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    syncStatus: 'synced' as const,
  };
}

const SELECT_EXPENSES_JOIN = `
  SELECT
    e.*,
    fe.trailer_id AS fe_trailer_id,
    fe.litres AS fe_litres,
    fe.price_per_litre AS fe_price_per_litre,
    fe.pump_discount_per_litre AS fe_pump_discount_per_litre,
    fe.original_volume AS fe_original_volume,
    fe.original_volume_unit AS fe_original_volume_unit,
    fe.fuel_grade AS fe_fuel_grade,
    fe.is_full_tank AS fe_is_full_tank,
    fe.missed_fill_up AS fe_missed_fill_up,
    fe.towing AS fe_towing,
    fe.is_off_road AS fe_is_off_road
  FROM expenses e
  LEFT JOIN fuel_entries fe ON fe.expense_id = e.id
  WHERE e.household_id = ?
  ORDER BY e.date DESC, e.created_at DESC
`;

const SELECT_EXPENSES_JOIN_DELTA = `
  SELECT
    e.*,
    fe.trailer_id AS fe_trailer_id,
    fe.litres AS fe_litres,
    fe.price_per_litre AS fe_price_per_litre,
    fe.pump_discount_per_litre AS fe_pump_discount_per_litre,
    fe.original_volume AS fe_original_volume,
    fe.original_volume_unit AS fe_original_volume_unit,
    fe.fuel_grade AS fe_fuel_grade,
    fe.is_full_tank AS fe_is_full_tank,
    fe.missed_fill_up AS fe_missed_fill_up,
    fe.towing AS fe_towing,
    fe.is_off_road AS fe_is_off_road
  FROM expenses e
  LEFT JOIN fuel_entries fe ON fe.expense_id = e.id
  WHERE e.household_id = ?
    AND (e.updated_at > ? OR (e.deleted_at IS NOT NULL AND e.deleted_at > ?))
  ORDER BY e.date DESC, e.created_at DESC
`;

type SyncBucketKey =
  | 'vehicles'
  | 'trips'
  | 'expenses'
  | 'maintenancePlans'
  | 'tireSets'
  | 'tireEvents'
  | 'checklistTemplates'
  | 'checklistRuns'
  | 'vehicleIssues'
  | 'wearItems'
  | 'partsInventory';

interface SyncRequestPayload extends Record<string, unknown> {
  updatedAfter?: string | null;
  includeDeltas?: boolean;
  changes?: Partial<Record<SyncBucketKey, unknown[]>>;
  deletes?: Partial<Record<SyncBucketKey | 'attachments', unknown[]>>;
  forceOverwriteIds?: Partial<Record<SyncBucketKey, unknown[]>>;
}

function asArray(val: unknown): unknown[] {
  return Array.isArray(val) ? val : [];
}

function asValidIdSet(val: unknown): Set<string> {
  const out = new Set<string>();
  if (!Array.isArray(val)) return out;
  for (const item of val) {
    if (isValidId(item)) out.add(item);
  }
  return out;
}

function isMarkedDeleted(rec: Record<string, unknown>): boolean {
  return typeof rec.deletedAt === 'string' && rec.deletedAt.trim().length > 0;
}

interface TrackedMutation {
  statementIndex: number;
  bucket: SyncBucketKey;
  entityType: SyncEntityKind;
  id: string;
  localVersion: number;
  localRecord: Record<string, unknown>;
}

export const onRequestPost = withApiErrorHandling(
  ENDPOINT,
  async (context: PagesContext): Promise<Response> => {
    const auth = await requireHouseholdAuth(context.request, context.env);
    if ('response' in auth) return auth.response;

    const dbCheck = requireDbBinding(context.env, ENDPOINT);
    if ('response' in dbCheck) return dbCheck.response;
    const db = dbCheck.db;

    const parsed = await parseJsonBody<SyncRequestPayload>(context.request, ENDPOINT);
    if ('response' in parsed) return parsed.response;
    const body = parsed.data;

    const updatedAfterCheck = parseUpdatedAfterParam(
      typeof body.updatedAfter === 'string' ? body.updatedAfter : null
    );
    if (!updatedAfterCheck.valid) {
      return jsonResponse(
        { error: updatedAfterCheck.error, code: 'INVALID_QUERY', endpoint: ENDPOINT },
        400
      );
    }

    const changes =
      body.changes && typeof body.changes === 'object' && !Array.isArray(body.changes)
        ? body.changes
        : {};
    const deletes =
      body.deletes && typeof body.deletes === 'object' && !Array.isArray(body.deletes)
        ? body.deletes
        : {};
    const forceMap =
      body.forceOverwriteIds &&
      typeof body.forceOverwriteIds === 'object' &&
      !Array.isArray(body.forceOverwriteIds)
        ? body.forceOverwriteIds
        : {};

    const bucketKeys: SyncBucketKey[] = [
      'vehicles',
      'trips',
      'expenses',
      'maintenancePlans',
      'tireSets',
      'tireEvents',
      'checklistTemplates',
      'checklistRuns',
      'vehicleIssues',
      'wearItems',
      'partsInventory',
    ];

    let totalMutations = 0;
    for (const key of bucketKeys) {
      const cLen = asArray(changes[key]).length;
      const dLen = asArray(deletes[key]).length;
      if (cLen > MAX_ENTITY_BATCH || dLen > MAX_ENTITY_BATCH) {
        return jsonResponse(
          {
            error: `Batch limit exceeded for ${key} (max ${MAX_ENTITY_BATCH} items per request).`,
            code: 'BATCH_LIMIT_EXCEEDED',
            endpoint: ENDPOINT,
          },
          400
        );
      }
      totalMutations += cLen + dLen;
    }
    const rawAttachmentDeletes = asArray(deletes.attachments);
    if (rawAttachmentDeletes.length > MAX_ENTITY_BATCH) {
      return jsonResponse(
        {
          error: `Batch limit exceeded for attachments (max ${MAX_ENTITY_BATCH} items per request).`,
          code: 'BATCH_LIMIT_EXCEEDED',
          endpoint: ENDPOINT,
        },
        400
      );
    }
    totalMutations += rawAttachmentDeletes.length;

    if (totalMutations > MAX_TOTAL_MUTATIONS) {
      return jsonResponse(
        {
          error: `Batch limit exceeded (max ${MAX_TOTAL_MUTATIONS} total mutations per sync request).`,
          code: 'BATCH_LIMIT_EXCEEDED',
          endpoint: ENDPOINT,
        },
        400
      );
    }

    const householdId = auth.household.householdId;
    const defaultDriver = auth.household.driverName || 'Driver';
    const now = new Date().toISOString();

    // Partition incoming `changes` into upserts vs inline `deletedAt` soft-deletes
    const upsertBuckets: Record<SyncBucketKey, Record<string, unknown>[]> = {
      vehicles: [],
      trips: [],
      expenses: [],
      maintenancePlans: [],
      tireSets: [],
      tireEvents: [],
      checklistTemplates: [],
      checklistRuns: [],
      vehicleIssues: [],
      wearItems: [],
      partsInventory: [],
    };
    const deleteIds: Record<SyncBucketKey | 'attachments', Set<string>> = {
      vehicles: asValidIdSet(deletes.vehicles),
      trips: asValidIdSet(deletes.trips),
      expenses: asValidIdSet(deletes.expenses),
      maintenancePlans: asValidIdSet(deletes.maintenancePlans),
      tireSets: asValidIdSet(deletes.tireSets),
      tireEvents: asValidIdSet(deletes.tireEvents),
      checklistTemplates: asValidIdSet(deletes.checklistTemplates),
      checklistRuns: asValidIdSet(deletes.checklistRuns),
      vehicleIssues: asValidIdSet(deletes.vehicleIssues),
      wearItems: asValidIdSet(deletes.wearItems),
      partsInventory: asValidIdSet(deletes.partsInventory),
      attachments: asValidIdSet(deletes.attachments),
    };

    for (const key of bucketKeys) {
      for (const item of asArray(changes[key])) {
        if (!item || typeof item !== 'object' || Array.isArray(item)) {
          return jsonResponse(
            {
              error: `Each record in changes.${key} must be an object.`,
              code: 'INVALID_RECORD',
              endpoint: ENDPOINT,
            },
            400
          );
        }
        const rec = item as Record<string, unknown>;
        if (!isValidId(rec.id)) {
          return jsonResponse(
            {
              error: `Each record in changes.${key} requires a valid id.`,
              code: 'INVALID_ID',
              endpoint: ENDPOINT,
            },
            400
          );
        }
        if (isMarkedDeleted(rec)) {
          deleteIds[key].add(rec.id);
        } else {
          upsertBuckets[key].push(rec);
        }
      }
    }

    // Load current household state for optimistic concurrency & FK validation when mutations exist
    const hasAnyMutation = totalMutations > 0;
    const existingVehicles = new Map<string, VehicleRow>();
    const existingTrips = new Map<string, TripRow>();
    const existingExpenses = new Map<string, ExpenseJoinRow>();
    const existingPlans = new Map<string, MaintenancePlanRow>();
    const existingTireSets = new Map<string, TireSetRow>();
    const existingTireEvents = new Map<string, TireEventRow>();
    const existingTemplates = new Map<string, ChecklistTemplateRow>();
    const existingRuns = new Map<string, ChecklistRunRow>();
    const existingIssues = new Map<string, VehicleIssueRow>();
    const existingWearItems = new Map<string, WearItemRow>();
    const existingParts = new Map<string, PartInventoryRow>();

    if (hasAnyMutation) {
      const [
        vehRes,
        tripRes,
        expRes,
        planRes,
        setRes,
        evRes,
        tplRes,
        runRes,
        issueRes,
        wearRes,
        partRes,
      ] = await Promise.all([
        bindValues(db.prepare('SELECT * FROM vehicles WHERE household_id = ?'), householdId).all<VehicleRow>(),
        bindValues(db.prepare('SELECT * FROM trips WHERE household_id = ?'), householdId).all<TripRow>(),
        bindValues(db.prepare(SELECT_EXPENSES_JOIN), householdId).all<ExpenseJoinRow>(),
        bindValues(
          db.prepare('SELECT * FROM maintenance_plans WHERE household_id = ?'),
          householdId
        ).all<MaintenancePlanRow>(),
        bindValues(db.prepare('SELECT * FROM tire_sets WHERE household_id = ?'), householdId).all<TireSetRow>(),
        bindValues(db.prepare('SELECT * FROM tire_events WHERE household_id = ?'), householdId).all<TireEventRow>(),
        bindValues(
          db.prepare('SELECT * FROM checklist_templates WHERE household_id = ?'),
          householdId
        ).all<ChecklistTemplateRow>(),
        bindValues(
          db.prepare('SELECT * FROM checklist_runs WHERE household_id = ?'),
          householdId
        ).all<ChecklistRunRow>(),
        bindValues(
          db.prepare('SELECT * FROM vehicle_issues WHERE household_id = ?'),
          householdId
        ).all<VehicleIssueRow>(),
        bindValues(
          db.prepare('SELECT * FROM wear_items WHERE household_id = ?'),
          householdId
        ).all<WearItemRow>(),
        bindValues(
          db.prepare('SELECT * FROM parts_inventory WHERE household_id = ?'),
          householdId
        ).all<PartInventoryRow>(),
      ]);

      for (const r of vehRes.results || []) existingVehicles.set(r.id, r);
      for (const r of tripRes.results || []) existingTrips.set(r.id, r);
      for (const r of expRes.results || []) existingExpenses.set(r.id, r);
      for (const r of planRes.results || []) existingPlans.set(r.id, r);
      for (const r of setRes.results || []) existingTireSets.set(r.id, r);
      for (const r of evRes.results || []) existingTireEvents.set(r.id, r);
      for (const r of tplRes.results || []) existingTemplates.set(r.id, r);
      for (const r of runRes.results || []) existingRuns.set(r.id, r);
      for (const r of issueRes.results || []) existingIssues.set(r.id, r);
      for (const r of wearRes.results || []) existingWearItems.set(r.id, r);
      for (const r of partRes.results || []) existingParts.set(r.id, r);
    }

    const statements: D1PreparedStatement[] = [];
    const trackedUpdates: TrackedMutation[] = [];
    const conflicts: SyncConflictRecord[] = [];
    const synced: Record<SyncBucketKey, string[]> = {
      vehicles: [],
      trips: [],
      expenses: [],
      maintenancePlans: [],
      tireSets: [],
      tireEvents: [],
      checklistTemplates: [],
      checklistRuns: [],
      vehicleIssues: [],
      wearItems: [],
      partsInventory: [],
    };
    const deletedAck: Record<SyncBucketKey | 'attachments', string[]> = {
      vehicles: [],
      trips: [],
      expenses: [],
      maintenancePlans: [],
      tireSets: [],
      tireEvents: [],
      checklistTemplates: [],
      checklistRuns: [],
      vehicleIssues: [],
      wearItems: [],
      partsInventory: [],
      attachments: [],
    };
    const updatedVersions: Record<SyncBucketKey, Record<string, number>> = {
      vehicles: {},
      trips: {},
      expenses: {},
      maintenancePlans: {},
      tireSets: {},
      tireEvents: {},
      checklistTemplates: {},
      checklistRuns: {},
      vehicleIssues: {},
      wearItems: {},
      partsInventory: {},
    };

    // --- PHASE A: Soft-Deletes (child -> parent order) ---
    for (const aid of deleteIds.attachments) {
      statements.push(
        bindValues(
          db.prepare(
            'UPDATE attachments SET deleted_at = ? WHERE id = ? AND household_id = ? AND deleted_at IS NULL'
          ),
          now,
          aid,
          householdId
        )
      );
      deletedAck.attachments.push(aid);
    }

    for (const wid of deleteIds.wearItems) {
      statements.push(
        bindValues(
          db.prepare(
            'UPDATE wear_items SET deleted_at = ?, updated_at = ?, version = version + 1 WHERE id = ? AND household_id = ?'
          ),
          now,
          now,
          wid,
          householdId
        )
      );
      deletedAck.wearItems.push(wid);
    }

    for (const pid of deleteIds.partsInventory) {
      statements.push(
        bindValues(
          db.prepare(
            'UPDATE parts_inventory SET deleted_at = ?, updated_at = ?, version = version + 1 WHERE id = ? AND household_id = ?'
          ),
          now,
          now,
          pid,
          householdId
        )
      );
      deletedAck.partsInventory.push(pid);
    }

    for (const iid of deleteIds.vehicleIssues) {
      statements.push(
        bindValues(
          db.prepare(
            'UPDATE vehicle_issues SET deleted_at = ?, updated_at = ?, version = version + 1 WHERE id = ? AND household_id = ?'
          ),
          now,
          now,
          iid,
          householdId
        ),
        bindValues(
          db.prepare(
            "UPDATE attachments SET deleted_at = ? WHERE entity_type = 'issue' AND entity_id = ? AND household_id = ?"
          ),
          now,
          iid,
          householdId
        )
      );
      deletedAck.vehicleIssues.push(iid);
    }

    for (const rid of deleteIds.checklistRuns) {
      statements.push(
        bindValues(
          db.prepare(
            'UPDATE vehicle_issues SET checklist_run_id = NULL, updated_at = ? WHERE checklist_run_id = ? AND household_id = ?'
          ),
          now,
          rid,
          householdId
        ),
        bindValues(
          db.prepare(
            'UPDATE checklist_runs SET deleted_at = ?, updated_at = ?, version = version + 1 WHERE id = ? AND household_id = ?'
          ),
          now,
          now,
          rid,
          householdId
        ),
        bindValues(
          db.prepare(
            "UPDATE attachments SET deleted_at = ? WHERE entity_type = 'checklist_run' AND entity_id = ? AND household_id = ?"
          ),
          now,
          rid,
          householdId
        )
      );
      deletedAck.checklistRuns.push(rid);
    }

    for (const tid of deleteIds.checklistTemplates) {
      statements.push(
        bindValues(
          db.prepare(
            'UPDATE checklist_runs SET deleted_at = ?, updated_at = ?, version = version + 1 WHERE template_id = ? AND household_id = ? AND deleted_at IS NULL'
          ),
          now,
          now,
          tid,
          householdId
        ),
        bindValues(
          db.prepare(
            'UPDATE checklist_templates SET deleted_at = ?, updated_at = ?, version = version + 1 WHERE id = ? AND household_id = ?'
          ),
          now,
          now,
          tid,
          householdId
        )
      );
      deletedAck.checklistTemplates.push(tid);
    }

    for (const evId of deleteIds.tireEvents) {
      statements.push(
        bindValues(
          db.prepare(
            'UPDATE tire_events SET deleted_at = ?, updated_at = ?, version = version + 1 WHERE id = ? AND household_id = ?'
          ),
          now,
          now,
          evId,
          householdId
        )
      );
      deletedAck.tireEvents.push(evId);
    }

    for (const sid of deleteIds.tireSets) {
      statements.push(
        bindValues(
          db.prepare(
            'UPDATE tire_events SET deleted_at = ?, updated_at = ?, version = version + 1 WHERE tire_set_id = ? AND household_id = ? AND deleted_at IS NULL'
          ),
          now,
          now,
          sid,
          householdId
        ),
        bindValues(
          db.prepare(
            'UPDATE tire_sets SET deleted_at = ?, updated_at = ?, version = version + 1 WHERE id = ? AND household_id = ?'
          ),
          now,
          now,
          sid,
          householdId
        ),
        bindValues(
          db.prepare(
            "UPDATE attachments SET deleted_at = ? WHERE entity_type = 'tire_set' AND entity_id = ? AND household_id = ?"
          ),
          now,
          sid,
          householdId
        )
      );
      deletedAck.tireSets.push(sid);
    }

    for (const pid of deleteIds.maintenancePlans) {
      statements.push(
        bindValues(
          db.prepare(
            'UPDATE maintenance_plans SET deleted_at = ?, updated_at = ?, version = version + 1 WHERE id = ? AND household_id = ?'
          ),
          now,
          now,
          pid,
          householdId
        )
      );
      deletedAck.maintenancePlans.push(pid);
    }

    for (const eid of deleteIds.expenses) {
      statements.push(
        bindValues(
          db.prepare(
            'UPDATE vehicle_issues SET resolved_expense_id = NULL, updated_at = ? WHERE resolved_expense_id = ? AND household_id = ?'
          ),
          now,
          eid,
          householdId
        ),
        bindValues(
          db.prepare(
            'UPDATE expenses SET deleted_at = ?, updated_at = ?, version = version + 1 WHERE id = ? AND household_id = ?'
          ),
          now,
          now,
          eid,
          householdId
        ),
        bindValues(
          db.prepare(
            "UPDATE attachments SET deleted_at = ? WHERE entity_type = 'expense' AND entity_id = ? AND household_id = ?"
          ),
          now,
          eid,
          householdId
        )
      );
      deletedAck.expenses.push(eid);
    }

    for (const trId of deleteIds.trips) {
      statements.push(
        bindValues(
          db.prepare(
            'UPDATE expenses SET trip_id = NULL, updated_at = ? WHERE trip_id = ? AND household_id = ?'
          ),
          now,
          trId,
          householdId
        ),
        bindValues(
          db.prepare(
            'UPDATE vehicle_issues SET trip_id = NULL, updated_at = ? WHERE trip_id = ? AND household_id = ?'
          ),
          now,
          trId,
          householdId
        ),
        bindValues(
          db.prepare(
            'UPDATE trips SET deleted_at = ?, updated_at = ?, version = version + 1 WHERE id = ? AND household_id = ?'
          ),
          now,
          now,
          trId,
          householdId
        ),
        bindValues(
          db.prepare(
            "UPDATE attachments SET deleted_at = ? WHERE entity_type = 'trip' AND entity_id = ? AND household_id = ?"
          ),
          now,
          trId,
          householdId
        )
      );
      deletedAck.trips.push(trId);
    }

    for (const vid of deleteIds.vehicles) {
      const existing = existingVehicles.get(vid);
      if (existing?.asset_type === 'trailer') {
        statements.push(
          bindValues(
            db.prepare(
              'UPDATE trips SET trailer_id = NULL, updated_at = ? WHERE trailer_id = ? AND household_id = ?'
            ),
            now,
            vid,
            householdId
          ),
          bindValues(
            db.prepare(
              'UPDATE fuel_entries SET trailer_id = NULL WHERE trailer_id = ? AND expense_id IN (SELECT id FROM expenses WHERE household_id = ?)'
            ),
            vid,
            householdId
          )
        );
      }
      statements.push(
        bindValues(
          db.prepare(
            'UPDATE vehicles SET deleted_at = ?, updated_at = ?, version = version + 1 WHERE id = ? AND household_id = ?'
          ),
          now,
          now,
          vid,
          householdId
        ),
        bindValues(
          db.prepare(
            'UPDATE trips SET deleted_at = ?, updated_at = ?, version = version + 1 WHERE vehicle_id = ? AND household_id = ? AND deleted_at IS NULL'
          ),
          now,
          now,
          vid,
          householdId
        ),
        bindValues(
          db.prepare(
            'UPDATE expenses SET deleted_at = ?, updated_at = ?, version = version + 1 WHERE vehicle_id = ? AND household_id = ? AND deleted_at IS NULL'
          ),
          now,
          now,
          vid,
          householdId
        ),
        bindValues(
          db.prepare(
            'UPDATE tire_sets SET deleted_at = ?, updated_at = ?, version = version + 1 WHERE vehicle_id = ? AND household_id = ? AND deleted_at IS NULL'
          ),
          now,
          now,
          vid,
          householdId
        ),
        bindValues(
          db.prepare(
            'UPDATE tire_events SET deleted_at = ?, updated_at = ?, version = version + 1 WHERE vehicle_id = ? AND household_id = ? AND deleted_at IS NULL'
          ),
          now,
          now,
          vid,
          householdId
        ),
        bindValues(
          db.prepare(
            'UPDATE maintenance_plans SET deleted_at = ?, updated_at = ?, version = version + 1 WHERE vehicle_id = ? AND household_id = ? AND deleted_at IS NULL'
          ),
          now,
          now,
          vid,
          householdId
        ),
        bindValues(
          db.prepare(
            'UPDATE vehicle_issues SET deleted_at = ?, updated_at = ?, version = version + 1 WHERE vehicle_id = ? AND household_id = ? AND deleted_at IS NULL'
          ),
          now,
          now,
          vid,
          householdId
        ),
        bindValues(
          db.prepare(
            'UPDATE checklist_runs SET deleted_at = ?, updated_at = ?, version = version + 1 WHERE vehicle_id = ? AND household_id = ? AND deleted_at IS NULL'
          ),
          now,
          now,
          vid,
          householdId
        ),
        bindValues(
          db.prepare(
            'UPDATE checklist_templates SET vehicle_id = NULL, updated_at = ?, version = version + 1 WHERE vehicle_id = ? AND household_id = ? AND deleted_at IS NULL'
          ),
          now,
          vid,
          householdId
        ),
        bindValues(
          db.prepare(
            'UPDATE wear_items SET deleted_at = ?, updated_at = ?, version = version + 1 WHERE vehicle_id = ? AND household_id = ? AND deleted_at IS NULL'
          ),
          now,
          now,
          vid,
          householdId
        ),
        bindValues(
          db.prepare(
            'UPDATE parts_inventory SET vehicle_id = NULL, updated_at = ?, version = version + 1 WHERE vehicle_id = ? AND household_id = ? AND deleted_at IS NULL'
          ),
          now,
          vid,
          householdId
        ),
        bindValues(
          db.prepare(
            "UPDATE attachments SET deleted_at = ? WHERE entity_type = 'vehicle' AND entity_id = ? AND household_id = ?"
          ),
          now,
          vid,
          householdId
        )
      );
      deletedAck.vehicles.push(vid);
    }

    // Track valid parent IDs (existing + newly inserted in this batch) for FK safety
    const validVehicleIds = new Set<string>(existingVehicles.keys());
    const validTripIds = new Set<string>(existingTrips.keys());
    const validExpenseIds = new Set<string>(existingExpenses.keys());
    const validTireSetIds = new Set<string>(existingTireSets.keys());
    const validTemplateIds = new Set<string>(existingTemplates.keys());
    const validRunIds = new Set<string>(existingRuns.keys());

    // --- PHASE B: Upserts in Parent -> Child FK order ---

    // 1. Vehicles
    const forceVehicles = asValidIdSet(forceMap.vehicles);
    for (const v of upsertBuckets.vehicles) {
      const id = String(v.id);
      const name = String(v.name || '').trim().slice(0, 80);
      if (!name) {
        return jsonResponse(
          { error: 'Vehicle name is required.', code: 'MISSING_NAME', endpoint: ENDPOINT },
          400
        );
      }
      const existing = existingVehicles.get(id);
      const clientVersion = parseClientVersion(v.version);
      if (existing && !forceVehicles.has(id)) {
        const serverVersion = Math.max(1, Math.round(Number(existing.version) || 1));
        if (clientVersion !== serverVersion) {
          conflicts.push({
            id,
            entityType: 'vehicle',
            localVersion: clientVersion,
            serverVersion,
            localRecord: v,
            serverRecord: mapVehicleRow(existing),
          });
          continue;
        }
      }

      const rawYear = Number(v.year);
      const year =
        Number.isFinite(rawYear) && rawYear >= 1950 && rawYear <= 2050
          ? Math.round(rawYear)
          : new Date().getFullYear();
      const assetType = VALID_VEHICLE_TYPES.has(String(v.vehicleType))
        ? String(v.vehicleType)
        : 'vehicle';
      const trailerType =
        assetType === 'trailer'
          ? VALID_TRAILER_TYPES.has(String(v.trailerType))
            ? String(v.trailerType)
            : 'travel'
          : null;
      const make = String(v.make || '').trim().slice(0, 60);
      const model = String(v.model || '').trim().slice(0, 60);
      const fuelType = VALID_FUEL_GRADES.has(String(v.fuelType)) ? String(v.fuelType) : 'Regular';
      const tankRaw =
        v.fuelTankCapacityLitres !== undefined &&
        v.fuelTankCapacityLitres !== null &&
        v.fuelTankCapacityLitres !== ''
          ? Number(v.fuelTankCapacityLitres)
          : NaN;
      const fuelTankCapacityL =
        assetType === 'vehicle' && Number.isFinite(tankRaw) && tankRaw > 0 && tankRaw <= 1000
          ? Number(tankRaw.toFixed(1))
          : null;
      const color =
        typeof v.color === 'string' && /^#[0-9a-fA-F]{6}$/.test(v.color.trim())
          ? v.color.trim()
          : '#87968D';
      const initOdo = Number(v.initialOdometer);
      const initialOdometer = Number.isFinite(initOdo) && initOdo >= 0 ? Math.round(initOdo) : 0;
      const initialOdometerDate =
        typeof v.initialOdometerDate === 'string' && ISO_DATE_RE.test(v.initialOdometerDate.trim())
          ? v.initialOdometerDate.trim()
          : null;
      const initNights = Number(v.initialNights);
      const initialNights =
        assetType === 'trailer' && Number.isFinite(initNights) && initNights >= 0
          ? Math.min(50_000, Math.round(initNights))
          : 0;
      const purchaseDate =
        typeof v.purchaseDate === 'string' && ISO_DATE_RE.test(v.purchaseDate.trim())
          ? v.purchaseDate.trim()
          : null;
      const priceRaw =
        v.purchasePrice !== undefined && v.purchasePrice !== null && v.purchasePrice !== ''
          ? Number(v.purchasePrice)
          : NaN;
      const purchasePrice =
        Number.isFinite(priceRaw) && priceRaw >= 0 && priceRaw <= 10_000_000
          ? Number(priceRaw.toFixed(2))
          : null;
      const purchaseCurrency = VALID_CURRENCIES.has(String(v.purchaseCurrency))
        ? String(v.purchaseCurrency)
        : 'CAD';
      const purchaseDealer =
        typeof v.purchaseDealer === 'string' && v.purchaseDealer.trim()
          ? v.purchaseDealer.trim().slice(0, 120)
          : null;
      const vin =
        typeof v.vin === 'string' && v.vin.trim() ? v.vin.trim().toUpperCase().slice(0, 24) : null;
      const licensePlate =
        typeof v.licensePlate === 'string' && v.licensePlate.trim()
          ? v.licensePlate.trim().toUpperCase().slice(0, 20)
          : null;
      const specsJson = sanitizeSpecsJson(v.specsJson);
      const notes = typeof v.notes === 'string' ? v.notes.trim().slice(0, 2000) : '';
      const isActive = v.isActive === false || v.isActive === 0 ? 0 : 1;
      const createdAt = typeof v.createdAt === 'string' && v.createdAt ? v.createdAt : now;
      const nextVersion = existing
        ? Math.max(1, Math.round(Number(existing.version) || 1)) + 1
        : 1;

      if (existing) {
        const expectedVersion = Math.max(1, Math.round(Number(existing.version) || 1));
        const stmtIdx = statements.length;
        const useVersionGuard = !forceVehicles.has(id);
        statements.push(
          useVersionGuard
            ? bindValues(
                db.prepare(
                  `UPDATE vehicles SET
                    asset_type = ?, trailer_type = ?, name = ?, year = ?, make = ?, model = ?,
                    fuel_type = ?, fuel_tank_capacity_l = ?, color = ?,
                    initial_odometer = ?, initial_odometer_date = ?, initial_nights = ?,
                    purchase_date = ?, purchase_price = ?, purchase_currency = ?, purchase_dealer = ?,
                    vin = ?, license_plate = ?, specs_json = ?, notes = ?, is_active = ?,
                    version = version + 1, deleted_at = NULL, updated_at = ?
                   WHERE id = ? AND household_id = ? AND version = ?`
                ),
                assetType,
                trailerType,
                name,
                year,
                make,
                model,
                fuelType,
                fuelTankCapacityL,
                color,
                initialOdometer,
                initialOdometerDate,
                initialNights,
                purchaseDate,
                purchasePrice,
                purchaseCurrency,
                purchaseDealer,
                vin,
                licensePlate,
                specsJson,
                notes,
                isActive,
                now,
                id,
                householdId,
                expectedVersion
              )
            : bindValues(
                db.prepare(
                  `UPDATE vehicles SET
                    asset_type = ?, trailer_type = ?, name = ?, year = ?, make = ?, model = ?,
                    fuel_type = ?, fuel_tank_capacity_l = ?, color = ?,
                    initial_odometer = ?, initial_odometer_date = ?, initial_nights = ?,
                    purchase_date = ?, purchase_price = ?, purchase_currency = ?, purchase_dealer = ?,
                    vin = ?, license_plate = ?, specs_json = ?, notes = ?, is_active = ?,
                    version = version + 1, deleted_at = NULL, updated_at = ?
                   WHERE id = ? AND household_id = ?`
                ),
                assetType,
                trailerType,
                name,
                year,
                make,
                model,
                fuelType,
                fuelTankCapacityL,
                color,
                initialOdometer,
                initialOdometerDate,
                initialNights,
                purchaseDate,
                purchasePrice,
                purchaseCurrency,
                purchaseDealer,
                vin,
                licensePlate,
                specsJson,
                notes,
                isActive,
                now,
                id,
                householdId
              )
        );
        if (useVersionGuard) {
          trackedUpdates.push({
            statementIndex: stmtIdx,
            bucket: 'vehicles',
            entityType: 'vehicle',
            id,
            localVersion: clientVersion,
            localRecord: v,
          });
        }
      } else {
        statements.push(
          bindValues(
            db.prepare(
              `INSERT INTO vehicles (
                id, household_id, asset_type, trailer_type, name, year, make, model,
                fuel_type, fuel_tank_capacity_l, color, initial_odometer, initial_odometer_date,
                initial_nights, purchase_date, purchase_price, purchase_currency, purchase_dealer,
                vin, license_plate, specs_json, notes, is_active, version, deleted_at, created_at, updated_at
              ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, NULL, ?, ?)`
            ),
            id,
            householdId,
            assetType,
            trailerType,
            name,
            year,
            make,
            model,
            fuelType,
            fuelTankCapacityL,
            color,
            initialOdometer,
            initialOdometerDate,
            initialNights,
            purchaseDate,
            purchasePrice,
            purchaseCurrency,
            purchaseDealer,
            vin,
            licensePlate,
            specsJson,
            notes,
            isActive,
            createdAt,
            now
          )
        );
      }

      validVehicleIds.add(id);
      synced.vehicles.push(id);
      updatedVersions.vehicles[id] = nextVersion;
    }

    // 2. Trips
    const forceTrips = asValidIdSet(forceMap.trips);
    for (const t of upsertBuckets.trips) {
      const id = String(t.id);
      if (!isValidId(t.vehicleId) || !validVehicleIds.has(t.vehicleId)) {
        return jsonResponse(
          {
            error: 'Each trip requires a valid vehicleId in this household.',
            code: 'MISSING_PARENT_VEHICLE',
            endpoint: ENDPOINT,
          },
          400
        );
      }
      const name = String(t.name || '').trim().slice(0, 100);
      const startDate = String(t.startDate || '').trim();
      if (!name || !ISO_DATE_RE.test(startDate)) {
        return jsonResponse(
          {
            error: 'Trip name and YYYY-MM-DD startDate are required.',
            code: 'INVALID_TRIP_FIELDS',
            endpoint: ENDPOINT,
          },
          400
        );
      }
      const existing = existingTrips.get(id);
      const clientVersion = parseClientVersion(t.version);
      if (existing && !forceTrips.has(id)) {
        const serverVersion = Math.max(1, Math.round(Number(existing.version) || 1));
        if (clientVersion !== serverVersion) {
          conflicts.push({
            id,
            entityType: 'trip',
            localVersion: clientVersion,
            serverVersion,
            localRecord: t,
            serverRecord: mapTripRow(existing),
          });
          continue;
        }
      }

      const category = VALID_TRIP_CATEGORIES.has(String(t.category))
        ? String(t.category)
        : 'road_trip';
      const status = VALID_TRIP_STATUSES.has(String(t.status)) ? String(t.status) : 'active';
      const endDate =
        typeof t.endDate === 'string' && ISO_DATE_RE.test(t.endDate.trim())
          ? t.endDate.trim()
          : null;
      const startOdometer = parseOptionalNonNegInt(t.startOdometer, 5_000_000);
      const endOdometer = parseOptionalNonNegInt(t.endOdometer, 5_000_000);
      const distanceKm = parseOptionalNonNegInt(t.distanceKm, 1_000_000);
      const towing = t.towing === true || t.towing === 1 ? 1 : 0;
      const isOffRoad = t.isOffRoad === true || t.isOffRoad === 1 ? 1 : 0;
      const trailerId =
        towing === 1 && isValidId(t.trailerId) && validVehicleIds.has(t.trailerId)
          ? t.trailerId
          : null;
      const waypointsJson = sanitizeWaypointsJson(t.waypointsJson);
      const externalRef =
        typeof t.externalRef === 'string' && t.externalRef.trim()
          ? t.externalRef.trim().slice(0, 200)
          : null;
      const notes = String(t.notes || '').trim().slice(0, 1000);
      const createdAt = typeof t.createdAt === 'string' && t.createdAt ? t.createdAt : now;
      const nextVersion = existing
        ? Math.max(1, Math.round(Number(existing.version) || 1)) + 1
        : 1;

      if (existing) {
        const expectedVersion = Math.max(1, Math.round(Number(existing.version) || 1));
        const stmtIdx = statements.length;
        const useVersionGuard = !forceTrips.has(id);
        statements.push(
          useVersionGuard
            ? bindValues(
                db.prepare(
                  `UPDATE trips SET
                    vehicle_id = ?, trailer_id = ?, name = ?, category = ?, status = ?,
                    start_date = ?, end_date = ?, start_odometer = ?, end_odometer = ?, distance_km = ?,
                    towing = ?, is_off_road = ?, waypoints_json = ?, external_ref = ?, notes = ?,
                    version = version + 1, deleted_at = NULL, updated_at = ?
                   WHERE id = ? AND household_id = ? AND version = ?`
                ),
                t.vehicleId,
                trailerId,
                name,
                category,
                status,
                startDate,
                endDate,
                startOdometer,
                endOdometer,
                distanceKm,
                towing,
                isOffRoad,
                waypointsJson,
                externalRef,
                notes,
                now,
                id,
                householdId,
                expectedVersion
              )
            : bindValues(
                db.prepare(
                  `UPDATE trips SET
                    vehicle_id = ?, trailer_id = ?, name = ?, category = ?, status = ?,
                    start_date = ?, end_date = ?, start_odometer = ?, end_odometer = ?, distance_km = ?,
                    towing = ?, is_off_road = ?, waypoints_json = ?, external_ref = ?, notes = ?,
                    version = version + 1, deleted_at = NULL, updated_at = ?
                   WHERE id = ? AND household_id = ?`
                ),
                t.vehicleId,
                trailerId,
                name,
                category,
                status,
                startDate,
                endDate,
                startOdometer,
                endOdometer,
                distanceKm,
                towing,
                isOffRoad,
                waypointsJson,
                externalRef,
                notes,
                now,
                id,
                householdId
              )
        );
        if (useVersionGuard) {
          trackedUpdates.push({
            statementIndex: stmtIdx,
            bucket: 'trips',
            entityType: 'trip',
            id,
            localVersion: clientVersion,
            localRecord: t,
          });
        }
      } else {
        statements.push(
          bindValues(
            db.prepare(
              `INSERT INTO trips (
                id, household_id, vehicle_id, trailer_id, name, category, status,
                start_date, end_date, start_odometer, end_odometer, distance_km,
                towing, is_off_road, waypoints_json, external_ref, notes,
                version, deleted_at, created_at, updated_at
              ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, NULL, ?, ?)`
            ),
            id,
            householdId,
            t.vehicleId,
            trailerId,
            name,
            category,
            status,
            startDate,
            endDate,
            startOdometer,
            endOdometer,
            distanceKm,
            towing,
            isOffRoad,
            waypointsJson,
            externalRef,
            notes,
            createdAt,
            now
          )
        );
      }

      validTripIds.add(id);
      synced.trips.push(id);
      updatedVersions.trips[id] = nextVersion;
    }

    // 3. Expenses (+ atomic 1:1 fuel_entries upsert/delete in the same batch)
    const forceExpenses = asValidIdSet(forceMap.expenses);
    for (const e of upsertBuckets.expenses) {
      const id = String(e.id);
      if (!isValidId(e.vehicleId) || !validVehicleIds.has(e.vehicleId)) {
        return jsonResponse(
          {
            error: 'Each expense requires a valid vehicleId in this household.',
            code: 'MISSING_PARENT_VEHICLE',
            endpoint: ENDPOINT,
          },
          400
        );
      }
      const date = String(e.date || '').trim();
      const type = String(e.type || '').trim();
      if (!ISO_DATE_RE.test(date) || !VALID_EXPENSE_TYPES.has(type)) {
        return jsonResponse(
          {
            error: 'Expense requires YYYY-MM-DD date and valid type.',
            code: 'INVALID_EXPENSE_FIELDS',
            endpoint: ENDPOINT,
          },
          400
        );
      }
      const existing = existingExpenses.get(id);
      const clientVersion = parseClientVersion(e.version);
      if (existing && !forceExpenses.has(id)) {
        const serverVersion = Math.max(1, Math.round(Number(existing.version) || 1));
        if (clientVersion !== serverVersion) {
          conflicts.push({
            id,
            entityType: 'expense',
            localVersion: clientVersion,
            serverVersion,
            localRecord: e,
            serverRecord: mapExpenseRow(existing),
          });
          continue;
        }
      }

      const rawTime = typeof e.time === 'string' ? e.time.trim() : '';
      const time = TIME_RE.test(rawTime) ? rawTime : null;
      const odoRaw = Number(e.odometer);
      const odometer = Number.isFinite(odoRaw) && odoRaw >= 0 ? Math.round(odoRaw) : 0;
      const isOdometerEstimated: 0 | 1 =
        e.odometerEstimated === true || e.odometerEstimated === 1 ? 1 : 0;
      const isDraft: 0 | 1 =
        type === 'fuel' && (e.isDraft === true || e.isDraft === 1) ? 1 : 0;
      const costRaw = Number(e.totalCost);
      const totalCost =
        Number.isFinite(costRaw) && costRaw >= 0
          ? Math.min(10_000_000, Number(costRaw.toFixed(2)))
          : 0;
      const currency = VALID_CURRENCIES.has(String(e.currency)) ? String(e.currency) : 'CAD';
      const origCostRaw =
        e.originalTotalCost !== undefined && e.originalTotalCost !== null && e.originalTotalCost !== ''
          ? Number(e.originalTotalCost)
          : NaN;
      const originalTotalCost =
        currency === 'USD' && Number.isFinite(origCostRaw) && origCostRaw >= 0
          ? Number(origCostRaw.toFixed(2))
          : null;
      const fxRaw =
        e.exchangeRateToCad !== undefined && e.exchangeRateToCad !== null && e.exchangeRateToCad !== ''
          ? Number(e.exchangeRateToCad)
          : NaN;
      const exchangeRateToCad =
        currency === 'USD' && Number.isFinite(fxRaw) && fxRaw > 0 && fxRaw <= 10
          ? Number(fxRaw.toFixed(4))
          : null;
      const vendor = String(e.vendor || '').trim().slice(0, 120);
      const brand =
        typeof e.brand === 'string' && e.brand.trim() ? e.brand.trim().slice(0, 60) : null;
      const latRaw =
        e.latitude !== undefined && e.latitude !== null && e.latitude !== ''
          ? Number(e.latitude)
          : NaN;
      const lngRaw =
        e.longitude !== undefined && e.longitude !== null && e.longitude !== ''
          ? Number(e.longitude)
          : NaN;
      const hasCoords =
        Number.isFinite(latRaw) &&
        Number.isFinite(lngRaw) &&
        latRaw >= -90 &&
        latRaw <= 90 &&
        lngRaw >= -180 &&
        lngRaw <= 180;
      const latitude = hasCoords ? Number(latRaw.toFixed(6)) : null;
      const longitude = hasCoords ? Number(lngRaw.toFixed(6)) : null;
      const notes = String(e.notes || '').trim().slice(0, 2000);
      const submittedBy =
        String(e.submittedBy || defaultDriver).trim().slice(0, 60) || defaultDriver;
      const subCategory = mergeSubCategoryWithPositions(
        e.subCategory,
        type,
        sanitizeWheelPositions(e.positions)
      );
      const coverageMonths =
        type !== 'fuel' ? parseOptionalIntRange(e.coverageMonths, 1, 120) : null;
      const nextDueOdometer =
        type === 'maintenance' ? parseOptionalPositiveInt(e.nextDueOdometer, 5_000_000) : null;
      const nextDueDate =
        type !== 'fuel' &&
        typeof e.nextDueDate === 'string' &&
        ISO_DATE_RE.test(e.nextDueDate.trim())
          ? e.nextDueDate.trim()
          : null;
      const warrantyExpires =
        type === 'maintenance' &&
        typeof e.warrantyExpires === 'string' &&
        ISO_DATE_RE.test(e.warrantyExpires.trim())
          ? e.warrantyExpires.trim()
          : null;
      const sanitizedLineItems = sanitizeLineItems(e.lineItems ?? e.lineItemsJson, type);
      const lineItemsJson = sanitizedLineItems ? JSON.stringify(sanitizedLineItems) : null;
      const rawPlanIdsSet = new Set<string>(
        Array.isArray(e.maintenancePlanIds) ? e.maintenancePlanIds.filter(isValidId) : []
      );
      if (type === 'maintenance' && sanitizedLineItems) {
        for (const li of sanitizedLineItems) {
          if (li.maintenancePlanId && isValidId(li.maintenancePlanId)) {
            rawPlanIdsSet.add(li.maintenancePlanId);
          }
        }
      }
      const rawPlanIds = Array.from(rawPlanIdsSet).slice(0, 40);
      const maintenancePlanIdsJson =
        type === 'maintenance' && rawPlanIds.length > 0 ? JSON.stringify(rawPlanIds) : null;
      const tripId =
        (type === 'fuel' || type === 'operating') &&
        isValidId(e.tripId) &&
        validTripIds.has(e.tripId)
          ? e.tripId
          : null;
      const createdAt = typeof e.createdAt === 'string' && e.createdAt ? e.createdAt : now;
      const nextVersion = existing
        ? Math.max(1, Math.round(Number(existing.version) || 1)) + 1
        : 1;

      if (existing) {
        const expectedVersion = Math.max(1, Math.round(Number(existing.version) || 1));
        const stmtIdx = statements.length;
        const useVersionGuard = !forceExpenses.has(id);
        statements.push(
          useVersionGuard
            ? bindValues(
                db.prepare(
                  `UPDATE expenses SET
                    vehicle_id = ?, trip_id = ?, date = ?, time = ?, type = ?, sub_category = ?,
                    odometer = ?, is_odometer_estimated = ?, is_draft = ?, total_cost = ?, currency = ?,
                    original_total_cost = ?, exchange_rate_to_cad = ?,
                    vendor = ?, brand = ?, latitude = ?, longitude = ?, coverage_months = ?,
                    next_due_odometer = ?, next_due_date = ?, warranty_expires = ?,
                    maintenance_plan_ids_json = ?, line_items_json = ?,
                    notes = ?, submitted_by = ?, version = version + 1, deleted_at = NULL, updated_at = ?
                   WHERE id = ? AND household_id = ? AND version = ?`
                ),
                e.vehicleId,
                tripId,
                date,
                time,
                type,
                subCategory,
                odometer,
                isOdometerEstimated,
                isDraft,
                totalCost,
                currency,
                originalTotalCost,
                exchangeRateToCad,
                vendor,
                brand,
                latitude,
                longitude,
                coverageMonths,
                nextDueOdometer,
                nextDueDate,
                warrantyExpires,
                maintenancePlanIdsJson,
                lineItemsJson,
                notes,
                submittedBy,
                now,
                id,
                householdId,
                expectedVersion
              )
            : bindValues(
                db.prepare(
                  `UPDATE expenses SET
                    vehicle_id = ?, trip_id = ?, date = ?, time = ?, type = ?, sub_category = ?,
                    odometer = ?, is_odometer_estimated = ?, is_draft = ?, total_cost = ?, currency = ?,
                    original_total_cost = ?, exchange_rate_to_cad = ?,
                    vendor = ?, brand = ?, latitude = ?, longitude = ?, coverage_months = ?,
                    next_due_odometer = ?, next_due_date = ?, warranty_expires = ?,
                    maintenance_plan_ids_json = ?, line_items_json = ?,
                    notes = ?, submitted_by = ?, version = version + 1, deleted_at = NULL, updated_at = ?
                   WHERE id = ? AND household_id = ?`
                ),
                e.vehicleId,
                tripId,
                date,
                time,
                type,
                subCategory,
                odometer,
                isOdometerEstimated,
                isDraft,
                totalCost,
                currency,
                originalTotalCost,
                exchangeRateToCad,
                vendor,
                brand,
                latitude,
                longitude,
                coverageMonths,
                nextDueOdometer,
                nextDueDate,
                warrantyExpires,
                maintenancePlanIdsJson,
                lineItemsJson,
                notes,
                submittedBy,
                now,
                id,
                householdId
              )
        );
        if (useVersionGuard) {
          trackedUpdates.push({
            statementIndex: stmtIdx,
            bucket: 'expenses',
            entityType: 'expense',
            id,
            localVersion: clientVersion,
            localRecord: e,
          });
        }
      } else {
        statements.push(
          bindValues(
            db.prepare(
              `INSERT INTO expenses (
                id, household_id, vehicle_id, trip_id, date, time, type, sub_category,
                odometer, is_odometer_estimated, is_draft, total_cost, currency,
                original_total_cost, exchange_rate_to_cad,
                vendor, brand, latitude, longitude, coverage_months,
                next_due_odometer, next_due_date, warranty_expires,
                maintenance_plan_ids_json, line_items_json,
                notes, submitted_by, version, deleted_at, created_at, updated_at
              ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, NULL, ?, ?)`
            ),
            id,
            householdId,
            e.vehicleId,
            tripId,
            date,
            time,
            type,
            subCategory,
            odometer,
            isOdometerEstimated,
            isDraft,
            totalCost,
            currency,
            originalTotalCost,
            exchangeRateToCad,
            vendor,
            brand,
            latitude,
            longitude,
            coverageMonths,
            nextDueOdometer,
            nextDueDate,
            warrantyExpires,
            maintenancePlanIdsJson,
            lineItemsJson,
            notes,
            submittedBy,
            createdAt,
            now
          )
        );
      }

      // Atomic 1:1 fuel_entries pairing inside the same DB.batch()
      if (type === 'fuel') {
        const litres =
          e.litres !== undefined && e.litres !== null && Number.isFinite(Number(e.litres))
            ? Math.max(0, Number(Number(e.litres).toFixed(3)))
            : 0;
        const pricePerLitre =
          e.pricePerLitre !== undefined &&
          e.pricePerLitre !== null &&
          Number.isFinite(Number(e.pricePerLitre))
            ? Math.max(0, Number(Number(e.pricePerLitre).toFixed(4)))
            : litres > 0
            ? Number((totalCost / litres).toFixed(4))
            : 0;
        const discountRaw =
          e.pumpDiscountPerLitre !== undefined &&
          e.pumpDiscountPerLitre !== null &&
          e.pumpDiscountPerLitre !== ''
            ? Number(e.pumpDiscountPerLitre)
            : 0;
        const pumpDiscountPerLitre =
          Number.isFinite(discountRaw) && discountRaw >= 0 && discountRaw <= 5
            ? Number(discountRaw.toFixed(4))
            : 0;
        const origVolRaw =
          e.originalVolume !== undefined &&
          e.originalVolume !== null &&
          e.originalVolume !== ''
            ? Number(e.originalVolume)
            : NaN;
        const originalVolume =
          Number.isFinite(origVolRaw) && origVolRaw >= 0
            ? Number(origVolRaw.toFixed(3))
            : null;
        const originalVolumeUnit = VALID_VOLUME_UNITS.has(String(e.originalVolumeUnit))
          ? String(e.originalVolumeUnit)
          : 'L';
        const fuelGrade = VALID_FUEL_GRADES.has(String(e.fuelGrade))
          ? String(e.fuelGrade)
          : 'Regular';
        const isFullTank: 0 | 1 = e.isFullTank === false || e.isFullTank === 0 ? 0 : 1;
        const missedFillUp: 0 | 1 = e.missedFillUp === true || e.missedFillUp === 1 ? 1 : 0;
        const towing: 0 | 1 = e.towing === true || e.towing === 1 ? 1 : 0;
        const isOffRoad: 0 | 1 = e.isOffRoad === true || e.isOffRoad === 1 ? 1 : 0;
        const trailerId =
          towing === 1 && isValidId(e.trailerId) && validVehicleIds.has(e.trailerId)
            ? e.trailerId
            : null;

        statements.push(
          bindValues(
            db.prepare(
              `INSERT INTO fuel_entries (
                expense_id, trailer_id, litres, price_per_litre, pump_discount_per_litre,
                original_volume, original_volume_unit, fuel_grade,
                is_full_tank, missed_fill_up, towing, is_off_road
              )
              SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?
              WHERE EXISTS (
                SELECT 1 FROM expenses WHERE id = ? AND household_id = ? AND updated_at = ?
              )
              ON CONFLICT(expense_id) DO UPDATE SET
                trailer_id = excluded.trailer_id,
                litres = excluded.litres,
                price_per_litre = excluded.price_per_litre,
                pump_discount_per_litre = excluded.pump_discount_per_litre,
                original_volume = excluded.original_volume,
                original_volume_unit = excluded.original_volume_unit,
                fuel_grade = excluded.fuel_grade,
                is_full_tank = excluded.is_full_tank,
                missed_fill_up = excluded.missed_fill_up,
                towing = excluded.towing,
                is_off_road = excluded.is_off_road
              WHERE EXISTS (
                SELECT 1 FROM expenses WHERE id = ? AND household_id = ? AND updated_at = ?
              )`
            ),
            id,
            trailerId,
            litres,
            pricePerLitre,
            pumpDiscountPerLitre,
            originalVolume,
            originalVolumeUnit,
            fuelGrade,
            isFullTank,
            missedFillUp,
            towing,
            isOffRoad,
            id,
            householdId,
            now,
            id,
            householdId,
            now
          )
        );
      } else {
        statements.push(
          bindValues(
            db.prepare(
              `DELETE FROM fuel_entries
               WHERE expense_id = ?
                 AND EXISTS (
                   SELECT 1 FROM expenses WHERE id = ? AND household_id = ? AND updated_at = ?
                 )`
            ),
            id,
            id,
            householdId,
            now
          )
        );
      }

      validExpenseIds.add(id);
      synced.expenses.push(id);
      updatedVersions.expenses[id] = nextVersion;
    }

    // 4. Maintenance Plans
    const forcePlans = asValidIdSet(forceMap.maintenancePlans);
    for (const r of upsertBuckets.maintenancePlans) {
      const id = String(r.id);
      if (!isValidId(r.vehicleId) || !validVehicleIds.has(r.vehicleId)) {
        return jsonResponse(
          {
            error: 'Each maintenance plan requires a valid vehicleId in this household.',
            code: 'MISSING_PARENT_VEHICLE',
            endpoint: ENDPOINT,
          },
          400
        );
      }
      const title = String(r.title || '').trim().slice(0, 100);
      if (!title) {
        return jsonResponse(
          { error: 'Maintenance item title is required.', code: 'MISSING_TITLE', endpoint: ENDPOINT },
          400
        );
      }
      const existing = existingPlans.get(id);
      const clientVersion = parseClientVersion(r.version);
      if (existing && !forcePlans.has(id)) {
        const serverVersion = Math.max(1, Math.round(Number(existing.version) || 1));
        if (clientVersion !== serverVersion) {
          conflicts.push({
            id,
            entityType: 'maintenancePlan',
            localVersion: clientVersion,
            serverVersion,
            localRecord: r,
            serverRecord: mapMaintenancePlanRow(existing),
          });
          continue;
        }
      }

      const presetId =
        typeof r.presetId === 'string' && r.presetId.trim()
          ? r.presetId.trim().slice(0, 64)
          : null;
      const subCategory =
        String(r.subCategory || 'Scheduled Service').trim().slice(0, 60) || 'Scheduled Service';
      const intervalKm = parseOptionalPositiveInt(r.intervalKm, 1_000_000);
      const intervalMonths = parseOptionalPositiveInt(r.intervalMonths, 600);
      const triggerMode = normalizeTriggerMode(r.triggerMode, intervalKm, intervalMonths);
      const lastDoneOdometer = parseOptionalNonNegInt(r.lastDoneOdometer, 5_000_000);
      const lastDoneDate =
        typeof r.lastDoneDate === 'string' && ISO_DATE_RE.test(r.lastDoneDate.trim())
          ? r.lastDoneDate.trim()
          : null;
      const overrideNextDueOdometer = parseOptionalPositiveInt(
        r.overrideNextDueOdometer,
        5_000_000
      );
      const overrideNextDueDate =
        typeof r.overrideNextDueDate === 'string' && ISO_DATE_RE.test(r.overrideNextDueDate.trim())
          ? r.overrideNextDueDate.trim()
          : null;
      const matchKeywords = String(r.matchKeywords || '').trim().slice(0, 300);
      const notes = String(r.notes || '').trim().slice(0, 1000);
      const isEnabled = r.isEnabled === false || r.isEnabled === 0 ? 0 : 1;
      const sortOrder = Math.max(0, Math.min(1000, Math.round(Number(r.sortOrder) || 0)));
      const snoozedUntil = parseOptionalIsoDate(r.snoozedUntil);
      const createdAt = typeof r.createdAt === 'string' && r.createdAt ? r.createdAt : now;
      const nextVersion = existing
        ? Math.max(1, Math.round(Number(existing.version) || 1)) + 1
        : 1;

      if (existing) {
        const expectedVersion = Math.max(1, Math.round(Number(existing.version) || 1));
        const stmtIdx = statements.length;
        const useVersionGuard = !forcePlans.has(id);
        statements.push(
          useVersionGuard
            ? bindValues(
                db.prepare(
                  `UPDATE maintenance_plans SET
                    vehicle_id = ?, preset_id = ?, title = ?, sub_category = ?,
                    trigger_mode = ?, interval_km = ?, interval_months = ?,
                    last_done_odometer = ?, last_done_date = ?,
                    override_next_due_odometer = ?, override_next_due_date = ?,
                    match_keywords = ?, notes = ?, is_enabled = ?, sort_order = ?,
                    snoozed_until = ?,
                    version = version + 1, deleted_at = NULL, updated_at = ?
                   WHERE id = ? AND household_id = ? AND version = ?`
                ),
                r.vehicleId,
                presetId,
                title,
                subCategory,
                triggerMode,
                intervalKm,
                intervalMonths,
                lastDoneOdometer,
                lastDoneDate,
                overrideNextDueOdometer,
                overrideNextDueDate,
                matchKeywords,
                notes,
                isEnabled,
                sortOrder,
                snoozedUntil ?? null,
                now,
                id,
                householdId,
                expectedVersion
              )
            : bindValues(
                db.prepare(
                  `UPDATE maintenance_plans SET
                    vehicle_id = ?, preset_id = ?, title = ?, sub_category = ?,
                    trigger_mode = ?, interval_km = ?, interval_months = ?,
                    last_done_odometer = ?, last_done_date = ?,
                    override_next_due_odometer = ?, override_next_due_date = ?,
                    match_keywords = ?, notes = ?, is_enabled = ?, sort_order = ?,
                    snoozed_until = ?,
                    version = version + 1, deleted_at = NULL, updated_at = ?
                   WHERE id = ? AND household_id = ?`
                ),
                r.vehicleId,
                presetId,
                title,
                subCategory,
                triggerMode,
                intervalKm,
                intervalMonths,
                lastDoneOdometer,
                lastDoneDate,
                overrideNextDueOdometer,
                overrideNextDueDate,
                matchKeywords,
                notes,
                isEnabled,
                sortOrder,
                snoozedUntil ?? null,
                now,
                id,
                householdId
              )
        );
        if (useVersionGuard) {
          trackedUpdates.push({
            statementIndex: stmtIdx,
            bucket: 'maintenancePlans',
            entityType: 'maintenancePlan',
            id,
            localVersion: clientVersion,
            localRecord: r,
          });
        }
      } else {
        statements.push(
          bindValues(
            db.prepare(
              `INSERT INTO maintenance_plans (
                id, household_id, vehicle_id, preset_id, title, sub_category,
                trigger_mode, interval_km, interval_months,
                last_done_odometer, last_done_date,
                override_next_due_odometer, override_next_due_date,
                match_keywords, notes, is_enabled, sort_order,
                version, deleted_at, created_at, updated_at, snoozed_until
              ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, NULL, ?, ?, ?)`
            ),
            id,
            householdId,
            r.vehicleId,
            presetId,
            title,
            subCategory,
            triggerMode,
            intervalKm,
            intervalMonths,
            lastDoneOdometer,
            lastDoneDate,
            overrideNextDueOdometer,
            overrideNextDueDate,
            matchKeywords,
            notes,
            isEnabled,
            sortOrder,
            createdAt,
            now,
            snoozedUntil ?? null
          )
        );
      }

      synced.maintenancePlans.push(id);
      updatedVersions.maintenancePlans[id] = nextVersion;
    }

    // 5. Tire Sets
    const forceTireSets = asValidIdSet(forceMap.tireSets);
    for (const s of upsertBuckets.tireSets) {
      const id = String(s.id);
      if (!isValidId(s.vehicleId) || !validVehicleIds.has(s.vehicleId)) {
        return jsonResponse(
          {
            error: 'Each tire set requires a valid vehicleId in this household.',
            code: 'MISSING_PARENT_VEHICLE',
            endpoint: ENDPOINT,
          },
          400
        );
      }
      const name = String(s.name || '').trim().slice(0, 100);
      if (!name) {
        return jsonResponse(
          { error: 'Tire set name is required.', code: 'MISSING_NAME', endpoint: ENDPOINT },
          400
        );
      }
      const existing = existingTireSets.get(id);
      const clientVersion = parseClientVersion(s.version);
      if (existing && !forceTireSets.has(id)) {
        const serverVersion = Math.max(1, Math.round(Number(existing.version) || 1));
        if (clientVersion !== serverVersion) {
          conflicts.push({
            id,
            entityType: 'tireSet',
            localVersion: clientVersion,
            serverVersion,
            localRecord: s,
            serverRecord: mapTireSetRow(existing),
          });
          continue;
        }
      }

      const season = VALID_TIRE_SEASONS.has(String(s.season)) ? String(s.season) : 'all_season';
      const brand = String(s.brand || '').trim().slice(0, 60);
      const model = String(s.model || '').trim().slice(0, 60);
      const size = String(s.size || '').trim().slice(0, 40);
      const dotCode =
        typeof s.dotCode === 'string' && s.dotCode.trim() ? s.dotCode.trim().slice(0, 20) : null;
      const purchaseDate =
        typeof s.purchaseDate === 'string' && ISO_DATE_RE.test(s.purchaseDate.trim())
          ? s.purchaseDate.trim()
          : null;
      const costRaw =
        s.purchaseCost !== undefined && s.purchaseCost !== null && s.purchaseCost !== ''
          ? Number(s.purchaseCost)
          : NaN;
      const purchaseCost =
        Number.isFinite(costRaw) && costRaw >= 0 ? Number(costRaw.toFixed(2)) : null;
      const warrantyKm = parseOptionalNonNegInt(s.warrantyKm, 500_000);
      const rotRaw = Number(s.rotationIntervalKm);
      const rotationIntervalKm =
        Number.isFinite(rotRaw) && rotRaw >= 1000 ? Math.round(rotRaw) : 10000;
      const initialTreadDepthMm = parseOptionalTread(s.initialTreadDepthMm);
      const startingTreadDepth = parseOptionalTread(s.startingTreadDepth);
      const minTreadDepth = parseOptionalTread(s.minTreadDepth);
      const treadUnit = VALID_TREAD_UNITS.has(String(s.treadUnit)) ? String(s.treadUnit) : 'mm';
      const installedDate =
        typeof s.installedDate === 'string' && ISO_DATE_RE.test(s.installedDate.trim())
          ? s.installedDate.trim()
          : null;
      const installedTime =
        typeof s.installedTime === 'string' && TIME_RE.test(s.installedTime.trim())
          ? s.installedTime.trim()
          : null;
      const installedOdometer = parseOptionalNonNegInt(s.installedOdometer, 5_000_000);
      const status = VALID_TIRE_STATUSES.has(String(s.status)) ? String(s.status) : 'stored';
      const notes = String(s.notes || '').trim().slice(0, 1000);
      const createdAt = typeof s.createdAt === 'string' && s.createdAt ? s.createdAt : now;
      const nextVersion = existing
        ? Math.max(1, Math.round(Number(existing.version) || 1)) + 1
        : 1;

      if (existing) {
        const expectedVersion = Math.max(1, Math.round(Number(existing.version) || 1));
        const stmtIdx = statements.length;
        const useVersionGuard = !forceTireSets.has(id);
        statements.push(
          useVersionGuard
            ? bindValues(
                db.prepare(
                  `UPDATE tire_sets SET
                    vehicle_id = ?, name = ?, season = ?, brand = ?, model = ?, size = ?,
                    dot_code = ?, purchase_date = ?, purchase_cost = ?, warranty_km = ?,
                    rotation_interval_km = ?, initial_tread_depth_mm = ?,
                    installed_date = ?, installed_time = ?, installed_odometer = ?,
                    status = ?, notes = ?,
                    starting_tread_depth = ?, min_tread_depth = ?, tread_unit = ?,
                    version = version + 1, deleted_at = NULL, updated_at = ?
                   WHERE id = ? AND household_id = ? AND version = ?`
                ),
                s.vehicleId,
                name,
                season,
                brand,
                model,
                size,
                dotCode,
                purchaseDate,
                purchaseCost,
                warrantyKm,
                rotationIntervalKm,
                initialTreadDepthMm,
                installedDate,
                installedTime,
                installedOdometer,
                status,
                notes,
                startingTreadDepth ?? null,
                minTreadDepth ?? null,
                treadUnit,
                now,
                id,
                householdId,
                expectedVersion
              )
            : bindValues(
                db.prepare(
                  `UPDATE tire_sets SET
                    vehicle_id = ?, name = ?, season = ?, brand = ?, model = ?, size = ?,
                    dot_code = ?, purchase_date = ?, purchase_cost = ?, warranty_km = ?,
                    rotation_interval_km = ?, initial_tread_depth_mm = ?,
                    installed_date = ?, installed_time = ?, installed_odometer = ?,
                    status = ?, notes = ?,
                    starting_tread_depth = ?, min_tread_depth = ?, tread_unit = ?,
                    version = version + 1, deleted_at = NULL, updated_at = ?
                   WHERE id = ? AND household_id = ?`
                ),
                s.vehicleId,
                name,
                season,
                brand,
                model,
                size,
                dotCode,
                purchaseDate,
                purchaseCost,
                warrantyKm,
                rotationIntervalKm,
                initialTreadDepthMm,
                installedDate,
                installedTime,
                installedOdometer,
                status,
                notes,
                startingTreadDepth ?? null,
                minTreadDepth ?? null,
                treadUnit,
                now,
                id,
                householdId
              )
        );
        if (useVersionGuard) {
          trackedUpdates.push({
            statementIndex: stmtIdx,
            bucket: 'tireSets',
            entityType: 'tireSet',
            id,
            localVersion: clientVersion,
            localRecord: s,
          });
        }
      } else {
        statements.push(
          bindValues(
            db.prepare(
              `INSERT INTO tire_sets (
                id, household_id, vehicle_id, name, season, brand, model, size,
                dot_code, purchase_date, purchase_cost, warranty_km,
                rotation_interval_km, initial_tread_depth_mm,
                installed_date, installed_time, installed_odometer,
                status, notes, version, deleted_at, created_at, updated_at,
                starting_tread_depth, min_tread_depth, tread_unit
              ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, NULL, ?, ?, ?, ?, ?)`
            ),
            id,
            householdId,
            s.vehicleId,
            name,
            season,
            brand,
            model,
            size,
            dotCode,
            purchaseDate,
            purchaseCost,
            warrantyKm,
            rotationIntervalKm,
            initialTreadDepthMm,
            installedDate,
            installedTime,
            installedOdometer,
            status,
            notes,
            createdAt,
            now,
            startingTreadDepth ?? null,
            minTreadDepth ?? null,
            treadUnit
          )
        );
      }

      validTireSetIds.add(id);
      synced.tireSets.push(id);
      updatedVersions.tireSets[id] = nextVersion;
    }

    // 6. Tire Events
    const forceTireEvents = asValidIdSet(forceMap.tireEvents);
    for (const ev of upsertBuckets.tireEvents) {
      const id = String(ev.id);
      if (
        !isValidId(ev.vehicleId) ||
        !validVehicleIds.has(ev.vehicleId) ||
        !isValidId(ev.tireSetId) ||
        !validTireSetIds.has(ev.tireSetId)
      ) {
        return jsonResponse(
          {
            error: 'Each tire event requires valid vehicleId and tireSetId in this household.',
            code: 'MISSING_PARENT_TIRE_SET',
            endpoint: ENDPOINT,
          },
          400
        );
      }
      const date = String(ev.date || '').trim();
      const eventType = String(ev.eventType || '').trim();
      if (!ISO_DATE_RE.test(date) || !VALID_TIRE_EVENT_TYPES.has(eventType)) {
        return jsonResponse(
          {
            error: 'Tire event requires YYYY-MM-DD date and valid eventType.',
            code: 'INVALID_TIRE_EVENT_FIELDS',
            endpoint: ENDPOINT,
          },
          400
        );
      }
      const existing = existingTireEvents.get(id);
      const clientVersion = parseClientVersion(ev.version);
      if (existing && !forceTireEvents.has(id)) {
        const serverVersion = Math.max(1, Math.round(Number(existing.version) || 1));
        if (clientVersion !== serverVersion) {
          conflicts.push({
            id,
            entityType: 'tireEvent',
            localVersion: clientVersion,
            serverVersion,
            localRecord: ev,
            serverRecord: mapTireEventRow(existing),
          });
          continue;
        }
      }

      const rawTime = typeof ev.time === 'string' ? ev.time.trim() : '';
      const time = TIME_RE.test(rawTime) ? rawTime : null;
      const odometer = parseOptionalNonNegInt(ev.odometer, 5_000_000) ?? 0;
      const treadFL = parseOptionalTread(ev.treadDepthFL);
      const treadFR = parseOptionalTread(ev.treadDepthFR);
      const treadRL = parseOptionalTread(ev.treadDepthRL);
      const treadRR = parseOptionalTread(ev.treadDepthRR);
      const rotationPattern =
        typeof ev.rotationPattern === 'string' && ev.rotationPattern.trim()
          ? ev.rotationPattern.trim().slice(0, 60)
          : null;
      const notes = String(ev.notes || '').trim().slice(0, 1000);
      const submittedBy =
        String(ev.submittedBy || defaultDriver).trim().slice(0, 60) || defaultDriver;
      const createdAt = typeof ev.createdAt === 'string' && ev.createdAt ? ev.createdAt : now;
      const nextVersion = existing
        ? Math.max(1, Math.round(Number(existing.version) || 1)) + 1
        : 1;

      if (existing) {
        const expectedVersion = Math.max(1, Math.round(Number(existing.version) || 1));
        const stmtIdx = statements.length;
        const useVersionGuard = !forceTireEvents.has(id);
        statements.push(
          useVersionGuard
            ? bindValues(
                db.prepare(
                  `UPDATE tire_events SET
                    vehicle_id = ?, tire_set_id = ?, event_type = ?, date = ?, time = ?, odometer = ?,
                    tread_depth_fl = ?, tread_depth_fr = ?, tread_depth_rl = ?, tread_depth_rr = ?,
                    rotation_pattern = ?, notes = ?, submitted_by = ?,
                    version = version + 1, deleted_at = NULL, updated_at = ?
                   WHERE id = ? AND household_id = ? AND version = ?`
                ),
                ev.vehicleId,
                ev.tireSetId,
                eventType,
                date,
                time,
                odometer,
                treadFL,
                treadFR,
                treadRL,
                treadRR,
                rotationPattern,
                notes,
                submittedBy,
                now,
                id,
                householdId,
                expectedVersion
              )
            : bindValues(
                db.prepare(
                  `UPDATE tire_events SET
                    vehicle_id = ?, tire_set_id = ?, event_type = ?, date = ?, time = ?, odometer = ?,
                    tread_depth_fl = ?, tread_depth_fr = ?, tread_depth_rl = ?, tread_depth_rr = ?,
                    rotation_pattern = ?, notes = ?, submitted_by = ?,
                    version = version + 1, deleted_at = NULL, updated_at = ?
                   WHERE id = ? AND household_id = ?`
                ),
                ev.vehicleId,
                ev.tireSetId,
                eventType,
                date,
                time,
                odometer,
                treadFL,
                treadFR,
                treadRL,
                treadRR,
                rotationPattern,
                notes,
                submittedBy,
                now,
                id,
                householdId
              )
        );
        if (useVersionGuard) {
          trackedUpdates.push({
            statementIndex: stmtIdx,
            bucket: 'tireEvents',
            entityType: 'tireEvent',
            id,
            localVersion: clientVersion,
            localRecord: ev,
          });
        }
      } else {
        statements.push(
          bindValues(
            db.prepare(
              `INSERT INTO tire_events (
                id, household_id, vehicle_id, tire_set_id, event_type, date, time, odometer,
                tread_depth_fl, tread_depth_fr, tread_depth_rl, tread_depth_rr,
                rotation_pattern, notes, submitted_by, version, deleted_at, created_at, updated_at
              ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, NULL, ?, ?)`
            ),
            id,
            householdId,
            ev.vehicleId,
            ev.tireSetId,
            eventType,
            date,
            time,
            odometer,
            treadFL,
            treadFR,
            treadRL,
            treadRR,
            rotationPattern,
            notes,
            submittedBy,
            createdAt,
            now
          )
        );
      }

      synced.tireEvents.push(id);
      updatedVersions.tireEvents[id] = nextVersion;
    }

    // 7. Checklist Templates
    const forceTemplates = asValidIdSet(forceMap.checklistTemplates);
    for (const tpl of upsertBuckets.checklistTemplates) {
      const id = String(tpl.id);
      const title = String(tpl.title || '').trim().slice(0, 120);
      if (!title) {
        return jsonResponse(
          { error: 'Checklist template title is required.', code: 'MISSING_TITLE', endpoint: ENDPOINT },
          400
        );
      }
      const existing = existingTemplates.get(id);
      const clientVersion = parseClientVersion(tpl.version);
      if (existing && !forceTemplates.has(id)) {
        const serverVersion = Math.max(1, Math.round(Number(existing.version) || 1));
        if (clientVersion !== serverVersion) {
          conflicts.push({
            id,
            entityType: 'checklistTemplate',
            localVersion: clientVersion,
            serverVersion,
            localRecord: tpl,
            serverRecord: mapTemplateRow(existing),
          });
          continue;
        }
      }

      const vehicleId =
        isValidId(tpl.vehicleId) && validVehicleIds.has(tpl.vehicleId) ? tpl.vehicleId : null;
      const category = VALID_CHECKLIST_CATEGORIES.has(String(tpl.category))
        ? String(tpl.category)
        : 'seasonal';
      const assetScope = VALID_ASSET_SCOPES.has(String(tpl.assetScope))
        ? String(tpl.assetScope)
        : 'all';
      const intervalMonths = parseOptionalIntRange(tpl.intervalMonths, 1, 120);
      const intervalKm = parseOptionalIntRange(tpl.intervalKm, 1, 1_000_000);
      const dueMonth = parseOptionalIntRange(tpl.dueMonth, 1, 12);
      const itemsJson = sanitizeChecklistItemsJson(tpl.itemsJson);
      const isPreset = tpl.isPreset === true || tpl.isPreset === 1 ? 1 : 0;
      const snoozedUntil = parseOptionalIsoDate(tpl.snoozedUntil);
      const createdAt = typeof tpl.createdAt === 'string' && tpl.createdAt ? tpl.createdAt : now;
      const nextVersion = existing
        ? Math.max(1, Math.round(Number(existing.version) || 1)) + 1
        : 1;

      if (existing) {
        const expectedVersion = Math.max(1, Math.round(Number(existing.version) || 1));
        const stmtIdx = statements.length;
        const useVersionGuard = !forceTemplates.has(id);
        statements.push(
          useVersionGuard
            ? bindValues(
                db.prepare(
                  `UPDATE checklist_templates SET
                    vehicle_id = ?, title = ?, category = ?, asset_scope = ?,
                    interval_months = ?, interval_km = ?, due_month = ?,
                    items_json = ?, is_preset = ?, snoozed_until = ?,
                    version = version + 1, deleted_at = NULL, updated_at = ?
                   WHERE id = ? AND household_id = ? AND version = ?`
                ),
                vehicleId,
                title,
                category,
                assetScope,
                intervalMonths,
                intervalKm,
                dueMonth,
                itemsJson,
                isPreset,
                snoozedUntil ?? null,
                now,
                id,
                householdId,
                expectedVersion
              )
            : bindValues(
                db.prepare(
                  `UPDATE checklist_templates SET
                    vehicle_id = ?, title = ?, category = ?, asset_scope = ?,
                    interval_months = ?, interval_km = ?, due_month = ?,
                    items_json = ?, is_preset = ?, snoozed_until = ?,
                    version = version + 1, deleted_at = NULL, updated_at = ?
                   WHERE id = ? AND household_id = ?`
                ),
                vehicleId,
                title,
                category,
                assetScope,
                intervalMonths,
                intervalKm,
                dueMonth,
                itemsJson,
                isPreset,
                snoozedUntil ?? null,
                now,
                id,
                householdId
              )
        );
        if (useVersionGuard) {
          trackedUpdates.push({
            statementIndex: stmtIdx,
            bucket: 'checklistTemplates',
            entityType: 'checklistTemplate',
            id,
            localVersion: clientVersion,
            localRecord: tpl,
          });
        }
      } else {
        statements.push(
          bindValues(
            db.prepare(
              `INSERT INTO checklist_templates (
                id, household_id, vehicle_id, title, category, asset_scope,
                interval_months, interval_km, due_month, items_json, is_preset,
                version, deleted_at, created_at, updated_at, snoozed_until
              ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, NULL, ?, ?, ?)`
            ),
            id,
            householdId,
            vehicleId,
            title,
            category,
            assetScope,
            intervalMonths,
            intervalKm,
            dueMonth,
            itemsJson,
            isPreset,
            createdAt,
            now,
            snoozedUntil ?? null
          )
        );
      }

      validTemplateIds.add(id);
      synced.checklistTemplates.push(id);
      updatedVersions.checklistTemplates[id] = nextVersion;
    }

    // 8. Checklist Runs
    const forceRuns = asValidIdSet(forceMap.checklistRuns);
    for (const run of upsertBuckets.checklistRuns) {
      const id = String(run.id);
      if (
        !isValidId(run.templateId) ||
        !validTemplateIds.has(run.templateId) ||
        !isValidId(run.vehicleId) ||
        !validVehicleIds.has(run.vehicleId)
      ) {
        return jsonResponse(
          {
            error: 'Each checklist run requires valid templateId and vehicleId in this household.',
            code: 'MISSING_PARENT_TEMPLATE',
            endpoint: ENDPOINT,
          },
          400
        );
      }
      const title = String(run.title || '').trim().slice(0, 120);
      const startedDate =
        typeof run.startedDate === 'string' && ISO_DATE_RE.test(run.startedDate.trim())
          ? run.startedDate.trim()
          : null;
      if (!title || !startedDate) {
        return jsonResponse(
          {
            error: 'Checklist run requires title and YYYY-MM-DD startedDate.',
            code: 'INVALID_CHECKLIST_RUN',
            endpoint: ENDPOINT,
          },
          400
        );
      }
      const existing = existingRuns.get(id);
      const clientVersion = parseClientVersion(run.version);
      if (existing && !forceRuns.has(id)) {
        const serverVersion = Math.max(1, Math.round(Number(existing.version) || 1));
        if (clientVersion !== serverVersion) {
          conflicts.push({
            id,
            entityType: 'checklistRun',
            localVersion: clientVersion,
            serverVersion,
            localRecord: run,
            serverRecord: mapRunRow(existing),
          });
          continue;
        }
      }

      const status = VALID_RUN_STATUSES.has(String(run.status)) ? String(run.status) : 'in_progress';
      const completedDate =
        typeof run.completedDate === 'string' && ISO_DATE_RE.test(run.completedDate.trim())
          ? run.completedDate.trim()
          : null;
      const odometer = parseOptionalNonNegInt(run.odometer, 5_000_000);
      const resultsJson = sanitizeChecklistResultsJson(run.resultsJson);
      const notes = String(run.notes || '').trim().slice(0, 2000);
      const submittedBy =
        String(run.completedBy || run.submittedBy || defaultDriver).trim().slice(0, 60) ||
        defaultDriver;
      const createdAt = typeof run.createdAt === 'string' && run.createdAt ? run.createdAt : now;
      const nextVersion = existing
        ? Math.max(1, Math.round(Number(existing.version) || 1)) + 1
        : 1;

      if (existing) {
        const expectedVersion = Math.max(1, Math.round(Number(existing.version) || 1));
        const stmtIdx = statements.length;
        const useVersionGuard = !forceRuns.has(id);
        statements.push(
          useVersionGuard
            ? bindValues(
                db.prepare(
                  `UPDATE checklist_runs SET
                    template_id = ?, vehicle_id = ?, title = ?, status = ?,
                    started_date = ?, completed_date = ?, odometer = ?,
                    results_json = ?, notes = ?, submitted_by = ?,
                    version = version + 1, deleted_at = NULL, updated_at = ?
                   WHERE id = ? AND household_id = ? AND version = ?`
                ),
                run.templateId,
                run.vehicleId,
                title,
                status,
                startedDate,
                completedDate,
                odometer,
                resultsJson,
                notes,
                submittedBy,
                now,
                id,
                householdId,
                expectedVersion
              )
            : bindValues(
                db.prepare(
                  `UPDATE checklist_runs SET
                    template_id = ?, vehicle_id = ?, title = ?, status = ?,
                    started_date = ?, completed_date = ?, odometer = ?,
                    results_json = ?, notes = ?, submitted_by = ?,
                    version = version + 1, deleted_at = NULL, updated_at = ?
                   WHERE id = ? AND household_id = ?`
                ),
                run.templateId,
                run.vehicleId,
                title,
                status,
                startedDate,
                completedDate,
                odometer,
                resultsJson,
                notes,
                submittedBy,
                now,
                id,
                householdId
              )
        );
        if (useVersionGuard) {
          trackedUpdates.push({
            statementIndex: stmtIdx,
            bucket: 'checklistRuns',
            entityType: 'checklistRun',
            id,
            localVersion: clientVersion,
            localRecord: run,
          });
        }
      } else {
        statements.push(
          bindValues(
            db.prepare(
              `INSERT INTO checklist_runs (
                id, household_id, template_id, vehicle_id, title, status,
                started_date, completed_date, odometer, results_json, notes,
                submitted_by, version, deleted_at, created_at, updated_at
              ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, NULL, ?, ?)`
            ),
            id,
            householdId,
            run.templateId,
            run.vehicleId,
            title,
            status,
            startedDate,
            completedDate,
            odometer,
            resultsJson,
            notes,
            submittedBy,
            createdAt,
            now
          )
        );
      }

      validRunIds.add(id);
      synced.checklistRuns.push(id);
      updatedVersions.checklistRuns[id] = nextVersion;
    }

    // 9. Vehicle Issues
    const forceIssues = asValidIdSet(forceMap.vehicleIssues);
    for (const r of upsertBuckets.vehicleIssues) {
      const id = String(r.id);
      if (!isValidId(r.vehicleId) || !validVehicleIds.has(r.vehicleId)) {
        return jsonResponse(
          {
            error: 'Each issue requires a valid vehicleId in this household.',
            code: 'MISSING_PARENT_VEHICLE',
            endpoint: ENDPOINT,
          },
          400
        );
      }
      const title = String(r.title || '').trim().slice(0, 140);
      const reportedDate =
        typeof r.reportedDate === 'string' && ISO_DATE_RE.test(r.reportedDate.trim())
          ? r.reportedDate.trim()
          : null;
      if (!title || !reportedDate) {
        return jsonResponse(
          {
            error: 'Issue title and YYYY-MM-DD reportedDate are required.',
            code: 'INVALID_ISSUE_FIELDS',
            endpoint: ENDPOINT,
          },
          400
        );
      }
      const existing = existingIssues.get(id);
      const clientVersion = parseClientVersion(r.version);
      if (existing && !forceIssues.has(id)) {
        const serverVersion = Math.max(1, Math.round(Number(existing.version) || 1));
        if (clientVersion !== serverVersion) {
          conflicts.push({
            id,
            entityType: 'vehicleIssue',
            localVersion: clientVersion,
            serverVersion,
            localRecord: r,
            serverRecord: mapIssueRow(existing),
          });
          continue;
        }
      }

      const tripId = isValidId(r.tripId) && validTripIds.has(r.tripId) ? r.tripId : null;
      const checklistRunId =
        isValidId(r.checklistRunId) && validRunIds.has(r.checklistRunId)
          ? r.checklistRunId
          : null;
      const category = VALID_ISSUE_CATEGORIES.has(String(r.category))
        ? String(r.category)
        : 'mechanical';
      const severity = VALID_ISSUE_SEVERITIES.has(String(r.severity))
        ? String(r.severity)
        : 'medium';
      const status = VALID_ISSUE_STATUSES.has(String(r.status)) ? String(r.status) : 'open';
      const reportedOdometer = parseOptionalNonNegInt(r.reportedOdometer, 5_000_000);
      const symptoms = String(r.symptoms || '').trim().slice(0, 2000);
      const troubleshootingNotes = String(r.troubleshootingNotes || '').trim().slice(0, 3000);
      const resolvedDate =
        typeof r.resolvedDate === 'string' && ISO_DATE_RE.test(r.resolvedDate.trim())
          ? r.resolvedDate.trim()
          : null;
      const resolvedOdometer = parseOptionalNonNegInt(r.resolvedOdometer, 5_000_000);
      const resolvedExpenseId =
        isValidId(r.resolvedExpenseId) && validExpenseIds.has(r.resolvedExpenseId)
          ? r.resolvedExpenseId
          : null;
      const submittedBy =
        String(r.reportedBy || r.submittedBy || defaultDriver).trim().slice(0, 60) || defaultDriver;
      const createdAt = typeof r.createdAt === 'string' && r.createdAt ? r.createdAt : now;
      const nextVersion = existing
        ? Math.max(1, Math.round(Number(existing.version) || 1)) + 1
        : 1;

      if (existing) {
        const expectedVersion = Math.max(1, Math.round(Number(existing.version) || 1));
        const stmtIdx = statements.length;
        const useVersionGuard = !forceIssues.has(id);
        statements.push(
          useVersionGuard
            ? bindValues(
                db.prepare(
                  `UPDATE vehicle_issues SET
                    vehicle_id = ?, trip_id = ?, checklist_run_id = ?, title = ?,
                    category = ?, severity = ?, status = ?, reported_date = ?, reported_odometer = ?,
                    symptoms = ?, troubleshooting_notes = ?,
                    resolved_date = ?, resolved_odometer = ?, resolved_expense_id = ?,
                    submitted_by = ?, version = version + 1, deleted_at = NULL, updated_at = ?
                   WHERE id = ? AND household_id = ? AND version = ?`
                ),
                r.vehicleId,
                tripId,
                checklistRunId,
                title,
                category,
                severity,
                status,
                reportedDate,
                reportedOdometer,
                symptoms,
                troubleshootingNotes,
                resolvedDate,
                resolvedOdometer,
                resolvedExpenseId,
                submittedBy,
                now,
                id,
                householdId,
                expectedVersion
              )
            : bindValues(
                db.prepare(
                  `UPDATE vehicle_issues SET
                    vehicle_id = ?, trip_id = ?, checklist_run_id = ?, title = ?,
                    category = ?, severity = ?, status = ?, reported_date = ?, reported_odometer = ?,
                    symptoms = ?, troubleshooting_notes = ?,
                    resolved_date = ?, resolved_odometer = ?, resolved_expense_id = ?,
                    submitted_by = ?, version = version + 1, deleted_at = NULL, updated_at = ?
                   WHERE id = ? AND household_id = ?`
                ),
                r.vehicleId,
                tripId,
                checklistRunId,
                title,
                category,
                severity,
                status,
                reportedDate,
                reportedOdometer,
                symptoms,
                troubleshootingNotes,
                resolvedDate,
                resolvedOdometer,
                resolvedExpenseId,
                submittedBy,
                now,
                id,
                householdId
              )
        );
        if (useVersionGuard) {
          trackedUpdates.push({
            statementIndex: stmtIdx,
            bucket: 'vehicleIssues',
            entityType: 'vehicleIssue',
            id,
            localVersion: clientVersion,
            localRecord: r,
          });
        }
      } else {
        statements.push(
          bindValues(
            db.prepare(
              `INSERT INTO vehicle_issues (
                id, household_id, vehicle_id, trip_id, checklist_run_id, title,
                category, severity, status, reported_date, reported_odometer,
                symptoms, troubleshooting_notes,
                resolved_date, resolved_odometer, resolved_expense_id,
                submitted_by, version, deleted_at, created_at, updated_at
              ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, NULL, ?, ?)`
            ),
            id,
            householdId,
            r.vehicleId,
            tripId,
            checklistRunId,
            title,
            category,
            severity,
            status,
            reportedDate,
            reportedOdometer,
            symptoms,
            troubleshootingNotes,
            resolvedDate,
            resolvedOdometer,
            resolvedExpenseId,
            submittedBy,
            createdAt,
            now
          )
        );
      }

      synced.vehicleIssues.push(id);
      updatedVersions.vehicleIssues[id] = nextVersion;
    }

    // 10. Wear Items (Brakes & Consumables)
    const forceWearItems = asValidIdSet(forceMap.wearItems);
    for (const w of upsertBuckets.wearItems) {
      const id = String(w.id);
      if (!isValidId(w.vehicleId) || !validVehicleIds.has(w.vehicleId)) {
        return jsonResponse(
          {
            error: 'Each wear item requires a valid vehicleId in this household.',
            code: 'MISSING_PARENT_VEHICLE',
            endpoint: ENDPOINT,
          },
          400
        );
      }
      const name = String(w.name || '').trim().slice(0, 120);
      if (!name) {
        return jsonResponse(
          { error: 'Wear item name is required.', code: 'MISSING_NAME', endpoint: ENDPOINT },
          400
        );
      }
      const existing = existingWearItems.get(id);
      const clientVersion = parseClientVersion(w.version);
      if (existing && !forceWearItems.has(id)) {
        const serverVersion = Math.max(1, Math.round(Number(existing.version) || 1));
        if (clientVersion !== serverVersion) {
          conflicts.push({
            id,
            entityType: 'wearItem',
            localVersion: clientVersion,
            serverVersion,
            localRecord: w,
            serverRecord: mapWearItemRow(existing),
          });
          continue;
        }
      }

      const category = String(w.category || 'brakes').trim().slice(0, 60) || 'brakes';
      const position = String(w.position || 'All').trim().slice(0, 40) || 'All';
      const unit = VALID_WEAR_UNITS.has(String(w.unit)) ? String(w.unit) : 'mm';
      const rawStart = Number(w.startingValue);
      const rawMin = Number(w.minThreshold);
      const startingValue =
        Number.isFinite(rawStart) && rawStart >= 0 && rawStart <= 1000
          ? Number(rawStart.toFixed(2))
          : unit === '%'
          ? 100
          : 12;
      const minThreshold =
        Number.isFinite(rawMin) && rawMin >= 0 && rawMin <= 1000
          ? Number(rawMin.toFixed(2))
          : unit === '%'
          ? 20
          : 3;
      const installedDate = parseOptionalIsoDate(w.installedDate);
      const installedOdometer = parseOptionalNonNegInt(w.installedOdometer, 5_000_000);
      const readingsJson = sanitizeWearReadingsJson(w.readingsJson);
      const isActive = w.isActive === false || w.isActive === 0 ? 0 : 1;
      const createdAt = typeof w.createdAt === 'string' && w.createdAt ? w.createdAt : now;
      const nextVersion = existing
        ? Math.max(1, Math.round(Number(existing.version) || 1)) + 1
        : 1;

      if (existing) {
        const expectedVersion = Math.max(1, Math.round(Number(existing.version) || 1));
        const stmtIdx = statements.length;
        const useVersionGuard = !forceWearItems.has(id);
        statements.push(
          useVersionGuard
            ? bindValues(
                db.prepare(
                  `UPDATE wear_items SET
                    vehicle_id = ?, name = ?, category = ?, position = ?, unit = ?,
                    starting_value = ?, min_threshold = ?,
                    installed_date = ?, installed_odometer = ?,
                    readings_json = ?, is_active = ?,
                    version = version + 1, deleted_at = NULL, updated_at = ?
                   WHERE id = ? AND household_id = ? AND version = ?`
                ),
                w.vehicleId,
                name,
                category,
                position,
                unit,
                startingValue,
                minThreshold,
                installedDate ?? null,
                installedOdometer ?? null,
                readingsJson,
                isActive,
                now,
                id,
                householdId,
                expectedVersion
              )
            : bindValues(
                db.prepare(
                  `UPDATE wear_items SET
                    vehicle_id = ?, name = ?, category = ?, position = ?, unit = ?,
                    starting_value = ?, min_threshold = ?,
                    installed_date = ?, installed_odometer = ?,
                    readings_json = ?, is_active = ?,
                    version = version + 1, deleted_at = NULL, updated_at = ?
                   WHERE id = ? AND household_id = ?`
                ),
                w.vehicleId,
                name,
                category,
                position,
                unit,
                startingValue,
                minThreshold,
                installedDate ?? null,
                installedOdometer ?? null,
                readingsJson,
                isActive,
                now,
                id,
                householdId
              )
        );
        if (useVersionGuard) {
          trackedUpdates.push({
            statementIndex: stmtIdx,
            bucket: 'wearItems',
            entityType: 'wearItem',
            id,
            localVersion: clientVersion,
            localRecord: w,
          });
        }
      } else {
        statements.push(
          bindValues(
            db.prepare(
              `INSERT INTO wear_items (
                id, household_id, vehicle_id, name, category, position, unit,
                starting_value, min_threshold, installed_date, installed_odometer,
                readings_json, is_active, version, deleted_at, created_at, updated_at
              ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, NULL, ?, ?)`
            ),
            id,
            householdId,
            w.vehicleId,
            name,
            category,
            position,
            unit,
            startingValue,
            minThreshold,
            installedDate ?? null,
            installedOdometer ?? null,
            readingsJson,
            isActive,
            createdAt,
            now
          )
        );
      }

      synced.wearItems.push(id);
      updatedVersions.wearItems[id] = nextVersion;
    }

    // 11. DIY Parts & Supplies Inventory
    const forceParts = asValidIdSet(forceMap.partsInventory);
    for (const p of upsertBuckets.partsInventory) {
      const id = String(p.id);
      const name = String(p.name || '').trim().slice(0, 120);
      if (!name) {
        return jsonResponse(
          { error: 'Part name is required.', code: 'MISSING_NAME', endpoint: ENDPOINT },
          400
        );
      }
      const existing = existingParts.get(id);
      const clientVersion = parseClientVersion(p.version);
      if (existing && !forceParts.has(id)) {
        const serverVersion = Math.max(1, Math.round(Number(existing.version) || 1));
        if (clientVersion !== serverVersion) {
          conflicts.push({
            id,
            entityType: 'partInventory',
            localVersion: clientVersion,
            serverVersion,
            localRecord: p,
            serverRecord: mapPartInventoryRow(existing),
          });
          continue;
        }
      }

      const vehicleId =
        isValidId(p.vehicleId) && validVehicleIds.has(p.vehicleId) ? p.vehicleId : null;
      const partNumber = String(p.partNumber || '').trim().slice(0, 80);
      const category = String(p.category || 'filters').trim().slice(0, 60) || 'filters';
      const rawQty = Number(p.quantityOnHand);
      const quantityOnHand =
        Number.isFinite(rawQty) && rawQty >= 0 ? Number(rawQty.toFixed(2)) : 0;
      const rawCost =
        p.unitCost !== undefined && p.unitCost !== null && p.unitCost !== ''
          ? Number(p.unitCost)
          : NaN;
      const unitCost =
        Number.isFinite(rawCost) && rawCost >= 0 ? Number(rawCost.toFixed(2)) : null;
      const currency = VALID_CURRENCIES.has(String(p.currency)) ? String(p.currency) : 'CAD';
      const vendor = String(p.vendor || '').trim().slice(0, 100);
      const notes = String(p.notes || '').trim().slice(0, 1000);
      const createdAt = typeof p.createdAt === 'string' && p.createdAt ? p.createdAt : now;
      const nextVersion = existing
        ? Math.max(1, Math.round(Number(existing.version) || 1)) + 1
        : 1;

      if (existing) {
        const expectedVersion = Math.max(1, Math.round(Number(existing.version) || 1));
        const stmtIdx = statements.length;
        const useVersionGuard = !forceParts.has(id);
        statements.push(
          useVersionGuard
            ? bindValues(
                db.prepare(
                  `UPDATE parts_inventory SET
                    vehicle_id = ?, name = ?, part_number = ?, category = ?,
                    quantity_on_hand = ?, unit_cost = ?, currency = ?,
                    vendor = ?, notes = ?,
                    version = version + 1, deleted_at = NULL, updated_at = ?
                   WHERE id = ? AND household_id = ? AND version = ?`
                ),
                vehicleId ?? null,
                name,
                partNumber,
                category,
                quantityOnHand,
                unitCost ?? null,
                currency,
                vendor,
                notes,
                now,
                id,
                householdId,
                expectedVersion
              )
            : bindValues(
                db.prepare(
                  `UPDATE parts_inventory SET
                    vehicle_id = ?, name = ?, part_number = ?, category = ?,
                    quantity_on_hand = ?, unit_cost = ?, currency = ?,
                    vendor = ?, notes = ?,
                    version = version + 1, deleted_at = NULL, updated_at = ?
                   WHERE id = ? AND household_id = ?`
                ),
                vehicleId ?? null,
                name,
                partNumber,
                category,
                quantityOnHand,
                unitCost ?? null,
                currency,
                vendor,
                notes,
                now,
                id,
                householdId
              )
        );
        if (useVersionGuard) {
          trackedUpdates.push({
            statementIndex: stmtIdx,
            bucket: 'partsInventory',
            entityType: 'partInventory',
            id,
            localVersion: clientVersion,
            localRecord: p,
          });
        }
      } else {
        statements.push(
          bindValues(
            db.prepare(
              `INSERT INTO parts_inventory (
                id, household_id, vehicle_id, name, part_number, category,
                quantity_on_hand, unit_cost, currency, vendor, notes,
                version, deleted_at, created_at, updated_at
              ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, NULL, ?, ?)`
            ),
            id,
            householdId,
            vehicleId ?? null,
            name,
            partNumber,
            category,
            quantityOnHand,
            unitCost ?? null,
            currency,
            vendor,
            notes,
            createdAt,
            now
          )
        );
      }

      synced.partsInventory.push(id);
      updatedVersions.partsInventory[id] = nextVersion;
    }

    // --- PHASE C: Atomic D1 Batch Execution + Concurrent Race Verification ---
    if (statements.length > 0) {
      const batchResults = await db.batch<{ meta?: { changes?: number } }>(statements);
      for (const tracked of trackedUpdates) {
        const res = batchResults[tracked.statementIndex];
        const changesCount =
          res && res.meta && typeof res.meta.changes === 'number' ? res.meta.changes : 1;
        if (changesCount === 0) {
          // Concurrent update won between pre-read and batch execution; surface as conflict
          synced[tracked.bucket] = synced[tracked.bucket].filter((x) => x !== tracked.id);
          delete updatedVersions[tracked.bucket][tracked.id];
          conflicts.push({
            id: tracked.id,
            entityType: tracked.entityType,
            localVersion: tracked.localVersion,
            serverVersion: tracked.localVersion + 1,
            localRecord: tracked.localRecord,
            serverRecord: {},
          });
        }
      }
    }

    // --- PHASE D: Pull Deltas (or Full Snapshot when updatedAfter is omitted) ---
    const serverTimestamp = new Date().toISOString();
    const after = updatedAfterCheck.value;
    const includeDeltas = body.includeDeltas !== false;

    if (!includeDeltas) {
      return jsonResponse({
        synced,
        deleted: deletedAck,
        updatedVersions,
        conflicts,
        deltas: null,
        serverTimestamp,
      });
    }

    const [
      vehDeltaRes,
      tripDeltaRes,
      expDeltaRes,
      planDeltaRes,
      setDeltaRes,
      evDeltaRes,
      tplDeltaRes,
      runDeltaRes,
      issueDeltaRes,
      wearDeltaRes,
      partDeltaRes,
      attDeltaRes,
    ] = await Promise.all([
      after
        ? bindValues(
            db.prepare(
              'SELECT * FROM vehicles WHERE household_id = ? AND (updated_at > ? OR (deleted_at IS NOT NULL AND deleted_at > ?)) ORDER BY asset_type ASC, name ASC'
            ),
            householdId,
            after,
            after
          ).all<VehicleRow>()
        : bindValues(
            db.prepare('SELECT * FROM vehicles WHERE household_id = ? ORDER BY asset_type ASC, name ASC'),
            householdId
          ).all<VehicleRow>(),
      after
        ? bindValues(
            db.prepare(
              'SELECT * FROM trips WHERE household_id = ? AND (updated_at > ? OR (deleted_at IS NOT NULL AND deleted_at > ?)) ORDER BY start_date DESC, created_at DESC'
            ),
            householdId,
            after,
            after
          ).all<TripRow>()
        : bindValues(
            db.prepare('SELECT * FROM trips WHERE household_id = ? ORDER BY start_date DESC, created_at DESC'),
            householdId
          ).all<TripRow>(),
      after
        ? bindValues(
            db.prepare(SELECT_EXPENSES_JOIN_DELTA),
            householdId,
            after,
            after
          ).all<ExpenseJoinRow>()
        : bindValues(db.prepare(SELECT_EXPENSES_JOIN), householdId).all<ExpenseJoinRow>(),
      after
        ? bindValues(
            db.prepare(
              'SELECT * FROM maintenance_plans WHERE household_id = ? AND (updated_at > ? OR (deleted_at IS NOT NULL AND deleted_at > ?)) ORDER BY sort_order ASC, title ASC'
            ),
            householdId,
            after,
            after
          ).all<MaintenancePlanRow>()
        : bindValues(
            db.prepare(
              'SELECT * FROM maintenance_plans WHERE household_id = ? ORDER BY sort_order ASC, title ASC'
            ),
            householdId
          ).all<MaintenancePlanRow>(),
      after
        ? bindValues(
            db.prepare(
              'SELECT * FROM tire_sets WHERE household_id = ? AND (updated_at > ? OR (deleted_at IS NOT NULL AND deleted_at > ?)) ORDER BY name ASC'
            ),
            householdId,
            after,
            after
          ).all<TireSetRow>()
        : bindValues(
            db.prepare('SELECT * FROM tire_sets WHERE household_id = ? ORDER BY name ASC'),
            householdId
          ).all<TireSetRow>(),
      after
        ? bindValues(
            db.prepare(
              'SELECT * FROM tire_events WHERE household_id = ? AND (updated_at > ? OR (deleted_at IS NOT NULL AND deleted_at > ?)) ORDER BY date DESC, time DESC, odometer DESC'
            ),
            householdId,
            after,
            after
          ).all<TireEventRow>()
        : bindValues(
            db.prepare(
              'SELECT * FROM tire_events WHERE household_id = ? ORDER BY date DESC, time DESC, odometer DESC'
            ),
            householdId
          ).all<TireEventRow>(),
      after
        ? bindValues(
            db.prepare(
              'SELECT * FROM checklist_templates WHERE household_id = ? AND (updated_at > ? OR (deleted_at IS NOT NULL AND deleted_at > ?)) ORDER BY title ASC'
            ),
            householdId,
            after,
            after
          ).all<ChecklistTemplateRow>()
        : bindValues(
            db.prepare('SELECT * FROM checklist_templates WHERE household_id = ? ORDER BY title ASC'),
            householdId
          ).all<ChecklistTemplateRow>(),
      after
        ? bindValues(
            db.prepare(
              'SELECT * FROM checklist_runs WHERE household_id = ? AND (updated_at > ? OR (deleted_at IS NOT NULL AND deleted_at > ?)) ORDER BY started_date DESC, created_at DESC'
            ),
            householdId,
            after,
            after
          ).all<ChecklistRunRow>()
        : bindValues(
            db.prepare(
              'SELECT * FROM checklist_runs WHERE household_id = ? ORDER BY started_date DESC, created_at DESC'
            ),
            householdId
          ).all<ChecklistRunRow>(),
      after
        ? bindValues(
            db.prepare(
              'SELECT * FROM vehicle_issues WHERE household_id = ? AND (updated_at > ? OR (deleted_at IS NOT NULL AND deleted_at > ?)) ORDER BY reported_date DESC, created_at DESC'
            ),
            householdId,
            after,
            after
          ).all<VehicleIssueRow>()
        : bindValues(
            db.prepare(
              'SELECT * FROM vehicle_issues WHERE household_id = ? ORDER BY reported_date DESC, created_at DESC'
            ),
            householdId
          ).all<VehicleIssueRow>(),
      after
        ? bindValues(
            db.prepare(
              'SELECT * FROM wear_items WHERE household_id = ? AND (updated_at > ? OR (deleted_at IS NOT NULL AND deleted_at > ?)) ORDER BY is_active DESC, name ASC'
            ),
            householdId,
            after,
            after
          ).all<WearItemRow>()
        : bindValues(
            db.prepare(
              'SELECT * FROM wear_items WHERE household_id = ? ORDER BY is_active DESC, name ASC'
            ),
            householdId
          ).all<WearItemRow>(),
      after
        ? bindValues(
            db.prepare(
              'SELECT * FROM parts_inventory WHERE household_id = ? AND (updated_at > ? OR (deleted_at IS NOT NULL AND deleted_at > ?)) ORDER BY category ASC, name ASC'
            ),
            householdId,
            after,
            after
          ).all<PartInventoryRow>()
        : bindValues(
            db.prepare(
              'SELECT * FROM parts_inventory WHERE household_id = ? ORDER BY category ASC, name ASC'
            ),
            householdId
          ).all<PartInventoryRow>(),
      after
        ? bindValues(
            db.prepare(
              'SELECT * FROM attachments WHERE household_id = ? AND (created_at > ? OR (deleted_at IS NOT NULL AND deleted_at > ?)) ORDER BY created_at DESC'
            ),
            householdId,
            after,
            after
          ).all<AttachmentRow>()
        : bindValues(
            db.prepare('SELECT * FROM attachments WHERE household_id = ? ORDER BY created_at DESC'),
            householdId
          ).all<AttachmentRow>(),
    ]);

    function partition<TRow extends { id: string; deleted_at: string | null }, TOut>(
      rows: TRow[] | undefined,
      mapper: (r: TRow) => TOut
    ): { records: TOut[]; deletedIds: string[] } {
      const records: TOut[] = [];
      const deleted: string[] = [];
      for (const row of rows || []) {
        if (row.deleted_at) deleted.push(row.id);
        else records.push(mapper(row));
      }
      return { records, deletedIds: deleted };
    }

    const deltas = {
      vehicles: partition(vehDeltaRes.results, mapVehicleRow),
      trips: partition(tripDeltaRes.results, mapTripRow),
      expenses: partition(expDeltaRes.results, mapExpenseRow),
      maintenancePlans: partition(planDeltaRes.results, mapMaintenancePlanRow),
      tireSets: partition(setDeltaRes.results, mapTireSetRow),
      tireEvents: partition(evDeltaRes.results, mapTireEventRow),
      checklistTemplates: partition(tplDeltaRes.results, mapTemplateRow),
      checklistRuns: partition(runDeltaRes.results, mapRunRow),
      vehicleIssues: partition(issueDeltaRes.results, mapIssueRow),
      wearItems: partition(wearDeltaRes.results, mapWearItemRow),
      partsInventory: partition(partDeltaRes.results, mapPartInventoryRow),
      attachments: partition(attDeltaRes.results, mapAttachmentRow),
    };

    // Hydrate any concurrent-race conflict serverRecord from the fresh delta query if present
    for (const c of conflicts) {
      if (Object.keys(c.serverRecord).length === 0) {
        const lookupMap: Record<SyncEntityKind, Array<Record<string, unknown>>> = {
          vehicle: deltas.vehicles.records,
          trip: deltas.trips.records,
          expense: deltas.expenses.records,
          maintenancePlan: deltas.maintenancePlans.records,
          tireSet: deltas.tireSets.records,
          tireEvent: deltas.tireEvents.records,
          checklistTemplate: deltas.checklistTemplates.records,
          checklistRun: deltas.checklistRuns.records,
          vehicleIssue: deltas.vehicleIssues.records,
          wearItem: deltas.wearItems.records,
          partInventory: deltas.partsInventory.records,
        };
        const match = lookupMap[c.entityType]?.find((r) => r.id === c.id);
        if (match) {
          c.serverRecord = match;
          if (typeof match.version === 'number') {
            c.serverVersion = match.version;
          }
        }
      }
    }

    return jsonResponse({
      synced,
      deleted: deletedAck,
      updatedVersions,
      conflicts,
      deltas,
      serverTimestamp,
    });
  }
);
