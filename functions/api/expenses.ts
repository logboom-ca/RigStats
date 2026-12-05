import { isValidId, jsonResponse, parseUpdatedAfterParam, requireHouseholdAuth } from './_auth';
import type { PagesContext, SyncConflictRecord } from './_types';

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

function mapExpenseRow(row: ExpenseJoinRow) {
  const type = VALID_TYPES.has(row.type) ? row.type : 'operating';
  const planIds = parsePlanIdsJson(row.maintenancePlanIds);
  return {
    id: row.id,
    householdId: row.householdId,
    vehicleId: row.vehicleId,
    ...(row.tripId ? { tripId: row.tripId } : {}),
    date: row.date,
    ...(row.time ? { time: row.time } : {}),
    type,
    odometer: Number(row.odometer) || 0,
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
          ...(type === 'maintenance' && row.nextDueDate && ISO_DATE_RE.test(row.nextDueDate)
            ? { nextDueDate: row.nextDueDate }
            : {}),
          ...(type === 'maintenance' &&
          row.warrantyExpires &&
          ISO_DATE_RE.test(row.warrantyExpires)
            ? { warrantyExpires: row.warrantyExpires }
            : {}),
          ...(type === 'maintenance' && planIds ? { maintenancePlanIds: planIds } : {}),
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

export async function onRequestGet(context: PagesContext): Promise<Response> {
  const auth = await requireHouseholdAuth(context.request, context.env);
  if ('response' in auth) return auth.response;

  const url = new URL(context.request.url);
  const updatedAfterCheck = parseUpdatedAfterParam(url.searchParams.get('updatedAfter'));
  if (!updatedAfterCheck.valid) {
    return jsonResponse({ error: updatedAfterCheck.error }, 400);
  }

  const serverTime = new Date().toISOString();
  const stmt = updatedAfterCheck.value
    ? context.env.DB.prepare(SELECT_EXPENSES_JOIN_DELTA).bind(
        auth.household.householdId,
        updatedAfterCheck.value,
        updatedAfterCheck.value
      )
    : context.env.DB.prepare(SELECT_EXPENSES_JOIN).bind(auth.household.householdId);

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

export async function onRequestPost(context: PagesContext): Promise<Response> {
  const auth = await requireHouseholdAuth(context.request, context.env);
  if ('response' in auth) return auth.response;

  let body: { records?: unknown[]; forceOverwriteIds?: unknown[] };
  try {
    body = (await context.request.json()) as {
      records?: unknown[];
      forceOverwriteIds?: unknown[];
    };
  } catch {
    return jsonResponse({ error: 'Invalid JSON body.' }, 400);
  }

  if (!Array.isArray(body?.records)) {
    return jsonResponse({ error: 'Request body must include a records array.' }, 400);
  }
  if (body.records.length === 0) {
    return jsonResponse({ syncedIds: [], updatedVersions: {}, conflicts: [] });
  }
  if (body.records.length > 50) {
    return jsonResponse({ error: 'Batch limit exceeded (max 50 expenses per request).' }, 400);
  }

  const forceOverwrite = new Set(
    Array.isArray(body.forceOverwriteIds)
      ? (body.forceOverwriteIds.filter(isValidId) as string[])
      : []
  );

  const now = new Date().toISOString();
  const householdId = auth.household.householdId;

  const existingRes = await context.env.DB.prepare(SELECT_EXPENSES_JOIN)
    .bind(householdId)
    .all<ExpenseJoinRow>();
  const existingById = new Map<string, ExpenseJoinRow>();
  for (const r of existingRes.results || []) {
    existingById.set(r.id, r);
  }

  const statements = [];
  const syncedIds: string[] = [];
  const updatedVersions: Record<string, number> = {};
  const conflicts: SyncConflictRecord[] = [];

  for (const item of body.records) {
    if (!item || typeof item !== 'object') {
      return jsonResponse({ error: 'Each expense record must be an object.' }, 400);
    }
    const e = item as Record<string, unknown>;
    if (!isValidId(e.id) || !isValidId(e.vehicleId)) {
      return jsonResponse({ error: 'Each expense requires valid id and vehicleId.' }, 400);
    }

    const date = String(e.date || '').trim();
    if (!ISO_DATE_RE.test(date)) {
      return jsonResponse({ error: `Invalid YYYY-MM-DD date on expense ${e.id}.` }, 400);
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
      type === 'maintenance' &&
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

    const rawPlanIds = Array.isArray(e.maintenancePlanIds)
      ? e.maintenancePlanIds.filter(isValidId).slice(0, 40)
      : [];
    const maintenancePlanIds =
      type === 'maintenance' && rawPlanIds.length > 0 ? JSON.stringify(rawPlanIds) : null;

    const tripId =
      (type === 'fuel' || type === 'operating') && isValidId(e.tripId) ? e.tripId : null;

    const createdAt = typeof e.createdAt === 'string' && e.createdAt ? e.createdAt : now;
    const updatedAt = typeof e.updatedAt === 'string' && e.updatedAt ? e.updatedAt : now;

    // 1. Upsert core expense row
    statements.push(
      context.env.DB.prepare(
        `INSERT INTO expenses (
          id, householdId, vehicleId, tripId, date, time, type, subCategory,
          odometer, totalCost, currency, originalTotalCost, exchangeRateToCad,
          vendor, brand, latitude, longitude, coverageMonths,
          nextDueOdometer, nextDueDate, warrantyExpires, maintenancePlanIds,
          notes, submittedBy, version, deletedAt, createdAt, updatedAt
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?)
        ON CONFLICT(id) DO UPDATE SET
          vehicleId = excluded.vehicleId,
          tripId = excluded.tripId,
          date = excluded.date,
          time = excluded.time,
          type = excluded.type,
          subCategory = excluded.subCategory,
          odometer = excluded.odometer,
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
          notes = excluded.notes,
          submittedBy = excluded.submittedBy,
          version = excluded.version,
          deletedAt = NULL,
          updatedAt = excluded.updatedAt
        WHERE expenses.householdId = excluded.householdId`
      ).bind(
        e.id,
        householdId,
        e.vehicleId,
        tripId ?? null,
        date,
        time ?? null,
        type,
        subCategory ?? null,
        odometer,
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
        context.env.DB.prepare(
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
        ).bind(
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
        context.env.DB.prepare('DELETE FROM fuel_details WHERE expenseId = ?').bind(e.id)
      );
    }

    syncedIds.push(e.id);
    updatedVersions[e.id] = nextVersion;
  }

  if (statements.length > 0) {
    await context.env.DB.batch(statements);
  }

  return jsonResponse(
    { syncedIds, updatedVersions, conflicts },
    conflicts.length > 0 ? 409 : 200
  );
}

export async function onRequestDelete(context: PagesContext): Promise<Response> {
  const auth = await requireHouseholdAuth(context.request, context.env);
  if ('response' in auth) return auth.response;

  const url = new URL(context.request.url);
  let id = url.searchParams.get('id');

  if (!id) {
    try {
      const body = (await context.request.json()) as { id?: string };
      id = body?.id || null;
    } catch {
      // ignore empty body
    }
  }

  if (!isValidId(id)) {
    return jsonResponse({ error: 'Valid expense id is required.' }, 400);
  }

  const householdId = auth.household.householdId;
  const now = new Date().toISOString();

  await context.env.DB.batch([
    context.env.DB.prepare(
      'UPDATE expenses SET deletedAt = ?, updatedAt = ?, version = version + 1 WHERE id = ? AND householdId = ?'
    ).bind(now, now, id, householdId),
    context.env.DB.prepare(
      "UPDATE attachments SET deletedAt = ? WHERE entityType = 'expense' AND entityId = ? AND householdId = ?"
    ).bind(now, id, householdId),
  ]);

  return jsonResponse({ deletedId: id });
}
