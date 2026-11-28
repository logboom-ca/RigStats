import { isValidId, jsonResponse, requireHouseholdAuth } from './_auth';
import type { PagesContext } from './_types';

interface ExpenseRow {
  id: string;
  householdId: string;
  vehicleId: string;
  tripId: string | null;
  date: string;
  time: string | null;
  type: string;
  odometer: number;
  totalCost: number;
  currency: string | null;
  vendor: string;
  brand: string | null;
  latitude: number | null;
  longitude: number | null;
  notes: string;
  submittedBy: string;
  litres: number | null;
  pricePerLitre: number | null;
  isFullTank: number | null;
  fuelGrade: string | null;
  towing: number | null;
  subCategory: string | null;
  coverageMonths: number | null;
  nextDueOdometer: number | null;
  nextDueDate: string | null;
  warrantyExpires: string | null;
  receiptKey: string | null;
  receiptMimeType: string | null;
  createdAt: string;
  updatedAt: string;
}

const VALID_TYPES = new Set(['fuel', 'maintenance', 'insurance', 'operating']);
const VALID_FUEL_GRADES = new Set(['Regular', 'Mid', 'Premium', 'Diesel']);
const VALID_CURRENCIES = new Set(['CAD', 'USD']);
const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export async function onRequestGet(context: PagesContext): Promise<Response> {
  const auth = await requireHouseholdAuth(context.request, context.env);
  if ('response' in auth) return auth.response;

  const { results } = await context.env.DB.prepare(
    'SELECT * FROM expenses WHERE householdId = ? ORDER BY date DESC, createdAt DESC'
  )
    .bind(auth.household.householdId)
    .all<ExpenseRow>();

  const records = (results || []).map((row) => ({
    id: row.id,
    householdId: row.householdId,
    vehicleId: row.vehicleId,
    ...(row.tripId ? { tripId: row.tripId } : {}),
    date: row.date,
    ...(row.time ? { time: row.time } : {}),
    type: VALID_TYPES.has(row.type) ? row.type : 'operating',
    odometer: Number(row.odometer) || 0,
    totalCost: Number(row.totalCost) || 0,
    currency: row.currency && VALID_CURRENCIES.has(row.currency) ? row.currency : 'CAD',
    vendor: row.vendor || '',
    ...(row.brand ? { brand: row.brand } : {}),
    ...(row.latitude !== null && row.latitude !== undefined ? { latitude: Number(row.latitude) } : {}),
    ...(row.longitude !== null && row.longitude !== undefined
      ? { longitude: Number(row.longitude) }
      : {}),
    notes: row.notes || '',
    submittedBy: row.submittedBy || 'Driver',
    ...(row.litres !== null && row.litres !== undefined ? { litres: Number(row.litres) } : {}),
    ...(row.pricePerLitre !== null && row.pricePerLitre !== undefined
      ? { pricePerLitre: Number(row.pricePerLitre) }
      : {}),
    ...(row.type === 'fuel' ? { isFullTank: row.isFullTank !== 0 } : {}),
    ...(row.fuelGrade && VALID_FUEL_GRADES.has(row.fuelGrade) ? { fuelGrade: row.fuelGrade } : {}),
    ...(row.type === 'fuel' ? { towing: row.towing === 1 } : {}),
    ...(row.subCategory ? { subCategory: row.subCategory } : {}),
    ...(row.coverageMonths !== null && row.coverageMonths !== undefined
      ? { coverageMonths: Number(row.coverageMonths) }
      : {}),
    ...(row.type === 'maintenance' &&
    row.nextDueOdometer !== null &&
    row.nextDueOdometer !== undefined &&
    Number(row.nextDueOdometer) >= 1
      ? { nextDueOdometer: Math.round(Number(row.nextDueOdometer)) }
      : {}),
    ...(row.type === 'maintenance' && row.nextDueDate && ISO_DATE_RE.test(row.nextDueDate)
      ? { nextDueDate: row.nextDueDate }
      : {}),
    ...(row.type === 'maintenance' && row.warrantyExpires && ISO_DATE_RE.test(row.warrantyExpires)
      ? { warrantyExpires: row.warrantyExpires }
      : {}),
    ...(row.receiptKey ? { receiptKey: row.receiptKey } : {}),
    ...(row.receiptMimeType ? { receiptMimeType: row.receiptMimeType } : {}),
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
    syncStatus: 'synced' as const,
  }));

  return jsonResponse({ records });
}

export async function onRequestPost(context: PagesContext): Promise<Response> {
  const auth = await requireHouseholdAuth(context.request, context.env);
  if ('response' in auth) return auth.response;

  let body: { records?: unknown[] };
  try {
    body = (await context.request.json()) as { records?: unknown[] };
  } catch {
    return jsonResponse({ error: 'Invalid JSON body.' }, 400);
  }

  if (!Array.isArray(body?.records)) {
    return jsonResponse({ error: 'Request body must include a records array.' }, 400);
  }
  if (body.records.length === 0) {
    return jsonResponse({ syncedIds: [] });
  }
  if (body.records.length > 50) {
    return jsonResponse({ error: 'Batch limit exceeded (max 50 expenses per request).' }, 400);
  }

  const now = new Date().toISOString();
  const householdId = auth.household.householdId;
  const expectedPrefix = `receipts/${householdId}/`;
  const statements = [];
  const syncedIds: string[] = [];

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

    const type = VALID_TYPES.has(String(e.type)) ? String(e.type) : 'operating';
    const time =
      typeof e.time === 'string' && /^([01][0-9]|2[0-3]):[0-5][0-9]$/.test(e.time.trim())
        ? e.time.trim()
        : null;
    const odometer = Math.max(0, Math.round(Number(e.odometer) || 0));
    const totalCost = Math.max(0, Number((Number(e.totalCost) || 0).toFixed(2)));
    const currency = VALID_CURRENCIES.has(String(e.currency)) ? String(e.currency) : 'CAD';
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

    const litres =
      type === 'fuel' && e.litres !== undefined && e.litres !== null && Number(e.litres) > 0
        ? Number(Number(e.litres).toFixed(3))
        : null;
    const pricePerLitre =
      type === 'fuel' &&
      e.pricePerLitre !== undefined &&
      e.pricePerLitre !== null &&
      Number(e.pricePerLitre) >= 0
        ? Number(Number(e.pricePerLitre).toFixed(4))
        : null;
    const isFullTank = type === 'fuel' ? (e.isFullTank === false ? 0 : 1) : 1;
    const fuelGrade =
      type === 'fuel' && VALID_FUEL_GRADES.has(String(e.fuelGrade)) ? String(e.fuelGrade) : null;
    const towing = type === 'fuel' && e.towing === true ? 1 : 0;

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

    // Optional maintenance interval & warranty tracking (forced null on non-maintenance records)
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

    const tripId =
      (type === 'fuel' || type === 'operating') && isValidId(e.tripId) ? e.tripId : null;

    // Enforce household prefix isolation on receiptKey
    const rawReceiptKey = typeof e.receiptKey === 'string' ? e.receiptKey.trim() : '';
    const receiptKey = rawReceiptKey.startsWith(expectedPrefix) ? rawReceiptKey : null;
    const receiptMimeType =
      receiptKey && typeof e.receiptMimeType === 'string' && e.receiptMimeType.trim()
        ? e.receiptMimeType.trim().slice(0, 80)
        : null;

    const createdAt = typeof e.createdAt === 'string' && e.createdAt ? e.createdAt : now;
    const updatedAt = typeof e.updatedAt === 'string' && e.updatedAt ? e.updatedAt : now;

    statements.push(
      context.env.DB.prepare(
        `INSERT INTO expenses (
          id, householdId, vehicleId, tripId, date, time, type, odometer, totalCost,
          currency, vendor, brand, latitude, longitude, notes, submittedBy,
          litres, pricePerLitre, isFullTank, fuelGrade, towing, subCategory,
          coverageMonths, nextDueOdometer, nextDueDate, warrantyExpires,
          receiptKey, receiptMimeType, createdAt, updatedAt
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET
          vehicleId = excluded.vehicleId,
          tripId = excluded.tripId,
          date = excluded.date,
          time = excluded.time,
          type = excluded.type,
          odometer = excluded.odometer,
          totalCost = excluded.totalCost,
          currency = excluded.currency,
          vendor = excluded.vendor,
          brand = excluded.brand,
          latitude = excluded.latitude,
          longitude = excluded.longitude,
          notes = excluded.notes,
          submittedBy = excluded.submittedBy,
          litres = excluded.litres,
          pricePerLitre = excluded.pricePerLitre,
          isFullTank = excluded.isFullTank,
          fuelGrade = excluded.fuelGrade,
          towing = excluded.towing,
          subCategory = excluded.subCategory,
          coverageMonths = excluded.coverageMonths,
          nextDueOdometer = excluded.nextDueOdometer,
          nextDueDate = excluded.nextDueDate,
          warrantyExpires = excluded.warrantyExpires,
          receiptKey = COALESCE(excluded.receiptKey, expenses.receiptKey),
          receiptMimeType = COALESCE(excluded.receiptMimeType, expenses.receiptMimeType),
          updatedAt = excluded.updatedAt
        WHERE expenses.householdId = excluded.householdId`
      ).bind(
        e.id,
        householdId,
        e.vehicleId,
        tripId,
        date,
        time,
        type,
        odometer,
        totalCost,
        currency,
        vendor,
        brand,
        latitude,
        longitude,
        notes,
        submittedBy,
        litres,
        pricePerLitre,
        isFullTank,
        fuelGrade,
        towing,
        subCategory,
        coverageMonths,
        nextDueOdometer,
        nextDueDate,
        warrantyExpires,
        receiptKey,
        receiptMimeType,
        createdAt,
        updatedAt
      )
    );
    syncedIds.push(e.id);
  }

  await context.env.DB.batch(statements);
  return jsonResponse({ syncedIds });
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
  const existing = await context.env.DB.prepare(
    'SELECT receiptKey FROM expenses WHERE id = ? AND householdId = ?'
  )
    .bind(id, householdId)
    .first<{ receiptKey: string | null }>();

  await context.env.DB.prepare('DELETE FROM expenses WHERE id = ? AND householdId = ?')
    .bind(id, householdId)
    .run();

  const expectedPrefix = `receipts/${householdId}/`;
  if (existing?.receiptKey && existing.receiptKey.startsWith(expectedPrefix)) {
    await context.env.RECEIPTS_BUCKET.delete(existing.receiptKey);
  }

  return jsonResponse({ deletedId: id });
}
