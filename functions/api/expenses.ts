import {
  bindValues,
  isValidId,
  jsonResponse,
  parseJsonBody,
  parseRequestUrl,
  parseUpdatedAfterParam,
  requireDbBinding,
  requireHouseholdAuth,
  withApiErrorHandling,
} from './_auth';
import type { PagesContext, SyncConflictRecord } from './_types';

const ENDPOINT = '/api/expenses';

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
  // Joined from fuel_entries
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

const VALID_TYPES = new Set(['fuel', 'maintenance', 'insurance', 'operating']);
const VALID_FUEL_GRADES = new Set(['Regular', 'Mid', 'Premium', 'Diesel']);
const VALID_CURRENCIES = new Set(['CAD', 'USD']);
const VALID_VOLUME_UNITS = new Set(['L', 'gal', 'kWh', 'kg']);
const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const TIME_RE = /^([01][0-9]|2[0-3]):[0-5][0-9]$/;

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

function mapExpenseRow(row: ExpenseJoinRow) {
  const type = VALID_TYPES.has(row.type) ? row.type : 'operating';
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
    ...(row.latitude !== null && row.latitude !== undefined
      ? { latitude: Number(row.latitude) }
      : {}),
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

export const onRequestGet = withApiErrorHandling(
  ENDPOINT,
  async (context: PagesContext): Promise<Response> => {
    const auth = await requireHouseholdAuth(context.request, context.env);
    if ('response' in auth) return auth.response;

    const dbCheck = requireDbBinding(context.env, ENDPOINT);
    if ('response' in dbCheck) return dbCheck.response;
    const db = dbCheck.db;

    const url = parseRequestUrl(context.request);
    if (!url) {
      return jsonResponse({ error: 'Invalid request URL.', code: 'INVALID_URL', endpoint: ENDPOINT }, 400);
    }

    const updatedAfterCheck = parseUpdatedAfterParam(url.searchParams.get('updatedAfter'));
    if (!updatedAfterCheck.valid) {
      return jsonResponse({ error: updatedAfterCheck.error, code: 'INVALID_QUERY', endpoint: ENDPOINT }, 400);
    }

    const serverTime = new Date().toISOString();
    const stmt = updatedAfterCheck.value
      ? bindValues(
          db.prepare(SELECT_EXPENSES_JOIN_DELTA),
          auth.household.householdId,
          updatedAfterCheck.value,
          updatedAfterCheck.value
        )
      : bindValues(db.prepare(SELECT_EXPENSES_JOIN), auth.household.householdId);

    const { results } = await stmt.all<ExpenseJoinRow>();

    const records = [];
    const deletedIds: string[] = [];

    for (const row of results || []) {
      if (row.deleted_at) {
        deletedIds.push(row.id);
      } else {
        records.push(mapExpenseRow(row));
      }
    }

    return jsonResponse({ records, deletedIds, serverTime });
  }
);

export const onRequestPost = withApiErrorHandling(
  ENDPOINT,
  async (context: PagesContext): Promise<Response> => {
    const auth = await requireHouseholdAuth(context.request, context.env);
    if ('response' in auth) return auth.response;

    const dbCheck = requireDbBinding(context.env, ENDPOINT);
    if ('response' in dbCheck) return dbCheck.response;
    const db = dbCheck.db;

    const parsed = await parseJsonBody<{ records?: unknown[]; forceOverwriteIds?: unknown[] }>(
      context.request,
      ENDPOINT
    );
    if ('response' in parsed) return parsed.response;
    const body = parsed.data;

    if (!Array.isArray(body.records)) {
      return jsonResponse(
        { error: 'Request body must include a records array.', code: 'INVALID_BODY', endpoint: ENDPOINT },
        400
      );
    }
    if (body.records.length === 0) {
      return jsonResponse({ syncedIds: [], updatedVersions: {}, conflicts: [] });
    }
    if (body.records.length > 50) {
      return jsonResponse(
        {
          error: 'Batch limit exceeded (max 50 expenses per request).',
          code: 'BATCH_LIMIT_EXCEEDED',
          endpoint: ENDPOINT,
        },
        400
      );
    }

    const forceOverwrite = new Set(
      Array.isArray(body.forceOverwriteIds)
        ? (body.forceOverwriteIds.filter(isValidId) as string[])
        : []
    );

    const now = new Date().toISOString();
    const householdId = auth.household.householdId;
    const defaultDriver = auth.household.driverName || 'Driver';

    const existingRes = await bindValues(
      db.prepare(SELECT_EXPENSES_JOIN),
      householdId
    ).all<ExpenseJoinRow>();
    const existingById = new Map<string, ExpenseJoinRow>();
    for (const r of existingRes.results || []) {
      existingById.set(r.id, r);
    }

    const statements = [];
    const syncedIds: string[] = [];
    const updatedVersions: Record<string, number> = {};
    const conflicts: SyncConflictRecord[] = [];

    for (const item of body.records) {
      if (!item || typeof item !== 'object' || Array.isArray(item)) {
        return jsonResponse(
          { error: 'Each expense record must be an object.', code: 'INVALID_RECORD', endpoint: ENDPOINT },
          400
        );
      }
      const e = item as Record<string, unknown>;
      if (!isValidId(e.id) || !isValidId(e.vehicleId)) {
        return jsonResponse(
          { error: 'Each expense requires valid id and vehicleId.', code: 'INVALID_ID', endpoint: ENDPOINT },
          400
        );
      }

      const date = String(e.date || '').trim();
      if (!ISO_DATE_RE.test(date)) {
        return jsonResponse(
          { error: `Invalid YYYY-MM-DD date on expense ${e.id}.`, code: 'INVALID_DATE', endpoint: ENDPOINT },
          400
        );
      }

      const existing = existingById.get(e.id);
      const clientVersion = Math.max(1, Math.round(Number(e.version) || 1));
      if (existing && !existing.deleted_at && !forceOverwrite.has(e.id)) {
        const serverVersion = Math.max(1, Math.round(Number(existing.version) || 1));
        if (clientVersion < serverVersion) {
          conflicts.push({
            id: e.id,
            entityType: 'expense',
            localVersion: clientVersion,
            serverVersion,
            localRecord: e,
            serverRecord: mapExpenseRow(existing),
          });
          continue;
        }
      }

      const nextVersion = existing
        ? Math.max(clientVersion, Math.round(Number(existing.version) || 1)) + 1
        : 1;

      const type = VALID_TYPES.has(String(e.type)) ? String(e.type) : 'operating';
      const time =
        typeof e.time === 'string' && TIME_RE.test(e.time.trim()) ? e.time.trim() : null;
      const odometer = Math.max(0, Math.round(Number(e.odometer) || 0));
      const rawEstimated = e.odometerEstimated ?? e.isOdometerEstimated ?? 0;
      const isOdometerEstimated: 0 | 1 = rawEstimated === true || rawEstimated === 1 ? 1 : 0;
      const rawDraft = e.isDraft ?? 0;
      const isDraft: 0 | 1 = type === 'fuel' && (rawDraft === true || rawDraft === 1) ? 1 : 0;
      const totalCost = Math.max(0, Number((Number(e.totalCost) || 0).toFixed(2)));
      const currency = VALID_CURRENCIES.has(String(e.currency)) ? String(e.currency) : 'CAD';

      const origCostRaw =
        e.originalTotalCost !== undefined &&
        e.originalTotalCost !== null &&
        e.originalTotalCost !== ''
          ? Number(e.originalTotalCost)
          : NaN;
      const originalTotalCost =
        Number.isFinite(origCostRaw) && origCostRaw >= 0
          ? Number(origCostRaw.toFixed(2))
          : null;

      const fxRaw =
        e.exchangeRateToCad !== undefined &&
        e.exchangeRateToCad !== null &&
        e.exchangeRateToCad !== ''
          ? Number(e.exchangeRateToCad)
          : NaN;
      const exchangeRateToCad =
        Number.isFinite(fxRaw) && fxRaw > 0 && fxRaw <= 50 ? Number(fxRaw.toFixed(5)) : null;

      const vendor = String(e.vendor || '').trim().slice(0, 120);
      const brand =
        typeof e.brand === 'string' && e.brand.trim() ? e.brand.trim().slice(0, 60) : null;

      const latRaw = e.latitude !== undefined && e.latitude !== null ? Number(e.latitude) : NaN;
      const lonRaw = e.longitude !== undefined && e.longitude !== null ? Number(e.longitude) : NaN;
      const hasValidCoords =
        Number.isFinite(latRaw) &&
        Number.isFinite(lonRaw) &&
        latRaw >= -90 &&
        latRaw <= 90 &&
        lonRaw >= -180 &&
        lonRaw <= 180;
      const latitude = hasValidCoords ? Number(latRaw.toFixed(6)) : null;
      const longitude = hasValidCoords ? Number(lonRaw.toFixed(6)) : null;

      const notes = String(e.notes || '').trim().slice(0, 500);
      const submittedBy =
        String(e.submittedBy || defaultDriver).trim().slice(0, 80) || defaultDriver;

      const subCategory = mergeSubCategoryWithPositions(
        e.subCategory,
        type,
        sanitizeWheelPositions(e.positions)
      );
      const coverageMonths =
        (type === 'insurance' || type === 'operating') &&
        e.coverageMonths !== undefined &&
        e.coverageMonths !== null &&
        Number.isFinite(Number(e.coverageMonths)) &&
        Number(e.coverageMonths) >= 1
          ? Math.min(60, Math.round(Number(e.coverageMonths)))
          : null;

      const rawNextDueOdo =
        type === 'maintenance' &&
        e.nextDueOdometer !== undefined &&
        e.nextDueOdometer !== null &&
        e.nextDueOdometer !== ''
          ? Number(e.nextDueOdometer)
          : NaN;
      const nextDueOdometer =
        Number.isFinite(rawNextDueOdo) && rawNextDueOdo >= 1
          ? Math.min(10_000_000, Math.round(rawNextDueOdo))
          : null;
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
        (type === 'fuel' || type === 'operating') && isValidId(e.tripId) ? e.tripId : null;

      const createdAt = typeof e.createdAt === 'string' && e.createdAt ? e.createdAt : now;
      const updatedAt = typeof e.updatedAt === 'string' && e.updatedAt ? e.updatedAt : now;

      // 1. Upsert core expense row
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
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?)
            ON CONFLICT(id) DO UPDATE SET
              vehicle_id = excluded.vehicle_id,
              trip_id = excluded.trip_id,
              date = excluded.date,
              time = excluded.time,
              type = excluded.type,
              sub_category = excluded.sub_category,
              odometer = excluded.odometer,
              is_odometer_estimated = excluded.is_odometer_estimated,
              is_draft = excluded.is_draft,
              total_cost = excluded.total_cost,
              currency = excluded.currency,
              original_total_cost = excluded.original_total_cost,
              exchange_rate_to_cad = excluded.exchange_rate_to_cad,
              vendor = excluded.vendor,
              brand = excluded.brand,
              latitude = excluded.latitude,
              longitude = excluded.longitude,
              coverage_months = excluded.coverage_months,
              next_due_odometer = excluded.next_due_odometer,
              next_due_date = excluded.next_due_date,
              warranty_expires = excluded.warranty_expires,
              maintenance_plan_ids_json = excluded.maintenance_plan_ids_json,
              line_items_json = excluded.line_items_json,
              notes = excluded.notes,
              submitted_by = excluded.submitted_by,
              version = excluded.version,
              deleted_at = NULL,
              updated_at = excluded.updated_at
            WHERE expenses.household_id = excluded.household_id`
          ),
          e.id,
          householdId,
          e.vehicleId,
          tripId ?? null,
          date,
          time ?? null,
          type,
          subCategory ?? null,
          odometer,
          isOdometerEstimated,
          isDraft,
          totalCost,
          currency,
          originalTotalCost ?? null,
          exchangeRateToCad ?? null,
          vendor,
          brand ?? null,
          latitude ?? null,
          longitude ?? null,
          coverageMonths ?? null,
          nextDueOdometer ?? null,
          nextDueDate ?? null,
          warrantyExpires ?? null,
          maintenancePlanIdsJson ?? null,
          lineItemsJson ?? null,
          notes,
          submittedBy,
          nextVersion,
          createdAt,
          updatedAt
        )
      );

      // 2. Atomic 1:1 fuel_entries extension row upsert (or delete if converted to non-fuel)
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
        const trailerId = towing === 1 && isValidId(e.trailerId) ? e.trailerId : null;

        statements.push(
          bindValues(
            db.prepare(
              `INSERT INTO fuel_entries (
                expense_id, trailer_id, litres, price_per_litre, pump_discount_per_litre,
                original_volume, original_volume_unit, fuel_grade,
                is_full_tank, missed_fill_up, towing, is_off_road
              ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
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
                is_off_road = excluded.is_off_road`
            ),
            e.id,
            trailerId ?? null,
            litres,
            pricePerLitre,
            pumpDiscountPerLitre,
            originalVolume ?? null,
            originalVolumeUnit,
            fuelGrade,
            isFullTank,
            missedFillUp,
            towing,
            isOffRoad
          )
        );
      } else {
        statements.push(
          bindValues(db.prepare('DELETE FROM fuel_entries WHERE expense_id = ?'), e.id)
        );
      }

      syncedIds.push(e.id);
      updatedVersions[e.id] = nextVersion;
    }

    if (statements.length > 0) {
      await db.batch(statements);
    }

    return jsonResponse(
      { syncedIds, updatedVersions, conflicts },
      conflicts.length > 0 ? 409 : 200
    );
  }
);

export const onRequestDelete = withApiErrorHandling(
  ENDPOINT,
  async (context: PagesContext): Promise<Response> => {
    const auth = await requireHouseholdAuth(context.request, context.env);
    if ('response' in auth) return auth.response;

    const dbCheck = requireDbBinding(context.env, ENDPOINT);
    if ('response' in dbCheck) return dbCheck.response;
    const db = dbCheck.db;

    const url = parseRequestUrl(context.request);
    if (!url) {
      return jsonResponse({ error: 'Invalid request URL.', code: 'INVALID_URL', endpoint: ENDPOINT }, 400);
    }

    let id = url.searchParams.get('id');
    if (!id) {
      const parsed = await parseJsonBody<{ id?: string }>(context.request, ENDPOINT);
      if ('data' in parsed && typeof parsed.data.id === 'string') {
        id = parsed.data.id;
      }
    }

    if (!isValidId(id)) {
      return jsonResponse(
        { error: 'Valid expense id is required.', code: 'INVALID_ID', endpoint: ENDPOINT },
        400
      );
    }

    const householdId = auth.household.householdId;
    const now = new Date().toISOString();

    await db.batch([
      bindValues(
        db.prepare(
          'UPDATE expenses SET deleted_at = ?, updated_at = ?, version = version + 1 WHERE id = ? AND household_id = ?'
        ),
        now,
        now,
        id,
        householdId
      ),
      bindValues(
        db.prepare(
          "UPDATE attachments SET deleted_at = ? WHERE entity_type = 'expense' AND entity_id = ? AND household_id = ?"
        ),
        now,
        id,
        householdId
      ),
    ]);

    return jsonResponse({ deletedId: id });
  }
);
