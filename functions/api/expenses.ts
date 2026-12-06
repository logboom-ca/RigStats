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
  householdId: string;
  vehicleId: string;
  tripId: string | null;
  date: string;
  time: string | null;
  type: string;
  subCategory: string | null;
  odometer: number;
  odometerEstimated?: number | null;
  isDraft?: number | null;
  totalCost: number;
  currency: string | null;
  originalTotalCost: number | null;
  exchangeRateToCad: number | null;
  vendor: string;
  brand: string | null;
  latitude: number | null;
  longitude: number | null;
  coverageMonths: number | null;
  nextDueOdometer: number | null;
  nextDueDate: string | null;
  warrantyExpires: string | null;
  maintenancePlanIds: string | null;
  lineItemsJson?: string | null;
  notes: string;
  submittedBy: string;
  version: number;
  deletedAt: string | null;
  createdAt: string;
  updatedAt: string;
  // Joined from fuel_details
  fdTrailerId: string | null;
  fdLitres: number | null;
  fdPricePerLitre: number | null;
  fdPumpDiscountPerLitre: number | null;
  fdOriginalVolume: number | null;
  fdOriginalVolumeUnit: string | null;
  fdFuelGrade: string | null;
  fdIsFullTank: number | null;
  fdMissedFillUp: number | null;
  fdTowing: number | null;
  fdIsOffRoad: number | null;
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

interface SanitizedLineItem {
  id: string;
  label: string;
  subCategory?: string;
  amount: number;
  maintenancePlanId?: string;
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
      ...(notes ? { notes } : {}),
    });
  }
  return out.length > 0 ? out : undefined;
}

function mapExpenseRow(row: ExpenseJoinRow) {
  const type = VALID_TYPES.has(row.type) ? row.type : 'operating';
  const planIds = parsePlanIdsJson(row.maintenancePlanIds);
  const lineItems = sanitizeLineItems(row.lineItemsJson ?? null, type);
  return {
    id: row.id,
    householdId: row.householdId,
    vehicleId: row.vehicleId,
    ...(row.tripId ? { tripId: row.tripId } : {}),
    date: row.date,
    ...(row.time ? { time: row.time } : {}),
    type,
    odometer: Number(row.odometer) || 0,
    ...(Number(row.odometerEstimated ?? 0) === 1 ? { odometerEstimated: true } : {}),
    ...(type === 'fuel' && Number(row.isDraft ?? 0) === 1 ? { isDraft: true } : {}),
    totalCost: Number(row.totalCost) || 0,
    currency: row.currency && VALID_CURRENCIES.has(row.currency) ? row.currency : 'CAD',
    ...(row.originalTotalCost !== null &&
    row.originalTotalCost !== undefined &&
    Number.isFinite(Number(row.originalTotalCost))
      ? { originalTotalCost: Number(row.originalTotalCost) }
      : {}),
    ...(row.exchangeRateToCad !== null &&
    row.exchangeRateToCad !== undefined &&
    Number.isFinite(Number(row.exchangeRateToCad))
      ? { exchangeRateToCad: Number(row.exchangeRateToCad) }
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
    submittedBy: row.submittedBy || 'Driver',
    ...(type === 'fuel'
      ? {
          ...(row.fdLitres !== null && row.fdLitres !== undefined
            ? { litres: Number(row.fdLitres) }
            : {}),
          ...(row.fdPricePerLitre !== null && row.fdPricePerLitre !== undefined
            ? { pricePerLitre: Number(row.fdPricePerLitre) }
            : {}),
          ...(row.fdPumpDiscountPerLitre !== null &&
          row.fdPumpDiscountPerLitre !== undefined &&
          Number(row.fdPumpDiscountPerLitre) > 0
            ? { pumpDiscountPerLitre: Number(row.fdPumpDiscountPerLitre) }
            : {}),
          ...(row.fdOriginalVolume !== null && row.fdOriginalVolume !== undefined
            ? { originalVolume: Number(row.fdOriginalVolume) }
            : {}),
          ...(row.fdOriginalVolumeUnit && VALID_VOLUME_UNITS.has(row.fdOriginalVolumeUnit)
            ? { originalVolumeUnit: row.fdOriginalVolumeUnit }
            : { originalVolumeUnit: 'L' }),
          isFullTank: row.fdIsFullTank !== 0,
          missedFillUp: Number(row.fdMissedFillUp) === 1,
          ...(row.fdFuelGrade && VALID_FUEL_GRADES.has(row.fdFuelGrade)
            ? { fuelGrade: row.fdFuelGrade }
            : {}),
          towing: Number(row.fdTowing) === 1,
          isOffRoad: Number(row.fdIsOffRoad) === 1,
          ...(row.fdTrailerId ? { trailerId: row.fdTrailerId } : {}),
        }
      : {
          ...(row.subCategory ? { subCategory: row.subCategory } : {}),
          ...(row.coverageMonths !== null && row.coverageMonths !== undefined
            ? { coverageMonths: Number(row.coverageMonths) }
            : {}),
          ...(type === 'maintenance' &&
          row.nextDueOdometer !== null &&
          row.nextDueOdometer !== undefined &&
          Number(row.nextDueOdometer) >= 1
            ? { nextDueOdometer: Math.round(Number(row.nextDueOdometer)) }
            : {}),
          ...(row.nextDueDate && ISO_DATE_RE.test(row.nextDueDate)
            ? { nextDueDate: row.nextDueDate }
            : {}),
          ...(type === 'maintenance' &&
          row.warrantyExpires &&
          ISO_DATE_RE.test(row.warrantyExpires)
            ? { warrantyExpires: row.warrantyExpires }
            : {}),
          ...(type === 'maintenance' && planIds ? { maintenancePlanIds: planIds } : {}),
          ...(lineItems ? { lineItems } : {}),
        }),
    version: Math.max(1, Math.round(Number(row.version) || 1)),
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
    syncStatus: 'synced' as const,
  };
}

const SELECT_EXPENSES_JOIN = `
  SELECT
    e.*,
    fd.trailerId AS fdTrailerId,
    fd.litres AS fdLitres,
    fd.pricePerLitre AS fdPricePerLitre,
    fd.pumpDiscountPerLitre AS fdPumpDiscountPerLitre,
    fd.originalVolume AS fdOriginalVolume,
    fd.originalVolumeUnit AS fdOriginalVolumeUnit,
    fd.fuelGrade AS fdFuelGrade,
    fd.isFullTank AS fdIsFullTank,
    fd.missedFillUp AS fdMissedFillUp,
    fd.towing AS fdTowing,
    fd.isOffRoad AS fdIsOffRoad
  FROM expenses e
  LEFT JOIN fuel_details fd ON fd.expenseId = e.id
  WHERE e.householdId = ?
  ORDER BY e.date DESC, e.createdAt DESC
`;

const SELECT_EXPENSES_JOIN_DELTA = `
  SELECT
    e.*,
    fd.trailerId AS fdTrailerId,
    fd.litres AS fdLitres,
    fd.pricePerLitre AS fdPricePerLitre,
    fd.pumpDiscountPerLitre AS fdPumpDiscountPerLitre,
    fd.originalVolume AS fdOriginalVolume,
    fd.originalVolumeUnit AS fdOriginalVolumeUnit,
    fd.fuelGrade AS fdFuelGrade,
    fd.isFullTank AS fdIsFullTank,
    fd.missedFillUp AS fdMissedFillUp,
    fd.towing AS fdTowing,
    fd.isOffRoad AS fdIsOffRoad
  FROM expenses e
  LEFT JOIN fuel_details fd ON fd.expenseId = e.id
  WHERE e.householdId = ?
    AND (e.updatedAt > ? OR (e.deletedAt IS NOT NULL AND e.deletedAt > ?))
  ORDER BY e.date DESC, e.createdAt DESC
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
      if (row.deletedAt) {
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
      if (existing && !existing.deletedAt && !forceOverwrite.has(e.id)) {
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
      const rawEstimated = e.odometerEstimated ?? 0;
      const odometerEstimated: 0 | 1 = rawEstimated === true || rawEstimated === 1 ? 1 : 0;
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
      const submittedBy = String(e.submittedBy || 'Driver').trim().slice(0, 80) || 'Driver';

      const subCategory =
        type !== 'fuel' && typeof e.subCategory === 'string' && e.subCategory.trim()
          ? e.subCategory.trim().slice(0, 60)
          : null;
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
      const maintenancePlanIds =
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
              id, householdId, vehicleId, tripId, date, time, type, subCategory,
              odometer, odometerEstimated, isDraft, totalCost, currency, originalTotalCost, exchangeRateToCad,
              vendor, brand, latitude, longitude, coverageMonths,
              nextDueOdometer, nextDueDate, warrantyExpires, maintenancePlanIds, lineItemsJson,
              notes, submittedBy, version, deletedAt, createdAt, updatedAt
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?)
            ON CONFLICT(id) DO UPDATE SET
              vehicleId = excluded.vehicleId,
              tripId = excluded.tripId,
              date = excluded.date,
              time = excluded.time,
              type = excluded.type,
              subCategory = excluded.subCategory,
              odometer = excluded.odometer,
              odometerEstimated = excluded.odometerEstimated,
              isDraft = excluded.isDraft,
              totalCost = excluded.totalCost,
              currency = excluded.currency,
              originalTotalCost = excluded.originalTotalCost,
              exchangeRateToCad = excluded.exchangeRateToCad,
              vendor = excluded.vendor,
              brand = excluded.brand,
              latitude = excluded.latitude,
              longitude = excluded.longitude,
              coverageMonths = excluded.coverageMonths,
              nextDueOdometer = excluded.nextDueOdometer,
              nextDueDate = excluded.nextDueDate,
              warrantyExpires = excluded.warrantyExpires,
              maintenancePlanIds = excluded.maintenancePlanIds,
              lineItemsJson = excluded.lineItemsJson,
              notes = excluded.notes,
              submittedBy = excluded.submittedBy,
              version = excluded.version,
              deletedAt = NULL,
              updatedAt = excluded.updatedAt
            WHERE expenses.householdId = excluded.householdId`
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
          odometerEstimated ?? 0,
          isDraft ?? 0,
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
          maintenancePlanIds ?? null,
          lineItemsJson ?? null,
          notes,
          submittedBy,
          nextVersion,
          createdAt,
          updatedAt
        )
      );

      // 2. Atomic 1:1 fuel_details extension row upsert (or delete if converted to non-fuel)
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
        const isFullTank = e.isFullTank === false || e.isFullTank === 0 ? 0 : 1;
        const missedFillUp = e.missedFillUp === true || e.missedFillUp === 1 ? 1 : 0;
        const towing = e.towing === true || e.towing === 1 ? 1 : 0;
        const isOffRoad = e.isOffRoad === true || e.isOffRoad === 1 ? 1 : 0;
        const trailerId = towing === 1 && isValidId(e.trailerId) ? e.trailerId : null;

        statements.push(
          bindValues(
            db.prepare(
              `INSERT INTO fuel_details (
                expenseId, trailerId, litres, pricePerLitre, pumpDiscountPerLitre,
                originalVolume, originalVolumeUnit, fuelGrade,
                isFullTank, missedFillUp, towing, isOffRoad
              ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
              ON CONFLICT(expenseId) DO UPDATE SET
                trailerId = excluded.trailerId,
                litres = excluded.litres,
                pricePerLitre = excluded.pricePerLitre,
                pumpDiscountPerLitre = excluded.pumpDiscountPerLitre,
                originalVolume = excluded.originalVolume,
                originalVolumeUnit = excluded.originalVolumeUnit,
                fuelGrade = excluded.fuelGrade,
                isFullTank = excluded.isFullTank,
                missedFillUp = excluded.missedFillUp,
                towing = excluded.towing,
                isOffRoad = excluded.isOffRoad`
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
          bindValues(db.prepare('DELETE FROM fuel_details WHERE expenseId = ?'), e.id)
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
          'UPDATE expenses SET deletedAt = ?, updatedAt = ?, version = version + 1 WHERE id = ? AND householdId = ?'
        ),
        now,
        now,
        id,
        householdId
      ),
      bindValues(
        db.prepare(
          "UPDATE attachments SET deletedAt = ? WHERE entityType = 'expense' AND entityId = ? AND householdId = ?"
        ),
        now,
        id,
        householdId
      ),
    ]);

    return jsonResponse({ deletedId: id });
  }
);
