import 'dotenv/config';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
import express, { type Request, type Response, type NextFunction } from 'express';
import multer from 'multer';
import { GoogleGenAI, Type } from '@google/genai';

const PORT = 3000;
const DATA_DIR = path.resolve(process.cwd(), '.rigstats-dev-data');
const DB_FILE = path.join(DATA_DIR, 'db.json');
const RECEIPTS_ROOT = path.join(DATA_DIR, 'receipts');
const MAX_RECEIPT_BYTES = 15 * 1024 * 1024;

const ALLOWED_MIME: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/jpg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/heic': 'heic',
  'image/heif': 'heif',
  'application/pdf': 'pdf',
};

const VALID_TYPES = new Set(['fuel', 'maintenance', 'insurance', 'operating']);
const VALID_FUEL_GRADES = new Set(['Regular', 'Mid', 'Premium', 'Diesel']);
const VALID_CURRENCIES = new Set(['CAD', 'USD']);
const VALID_TRIP_CATEGORIES = new Set(['road_trip', 'business', 'towing', 'personal']);
const VALID_TRIP_STATUSES = new Set(['active', 'completed']);
const VALID_TIRE_SEASONS = new Set(['all_season', 'winter', 'all_terrain', 'summer']);
const VALID_TIRE_STATUSES = new Set(['mounted', 'stored', 'retired']);
const VALID_TIRE_EVENT_TYPES = new Set(['mount', 'remove', 'rotate', 'inspect']);
const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const TIME_RE = /^([01][0-9]|2[0-3]):[0-5][0-9]$/;

interface HouseholdRow {
  id: string;
  name: string;
  pinHash: string;
  createdAt: string;
}

interface StoreData {
  households: HouseholdRow[];
  vehicles: Record<string, unknown>[];
  trips: Record<string, unknown>[];
  expenses: Record<string, unknown>[];
  tireSets: Record<string, unknown>[];
  tireEvents: Record<string, unknown>[];
  maintenancePlans: Record<string, unknown>[];
}

interface AuthedRequest extends Request {
  household?: { householdId: string; householdName: string };
}

function sha256Hex(input: string): string {
  return crypto.createHash('sha256').update(input, 'utf8').digest('hex').toLowerCase();
}

function isValidId(value: unknown): value is string {
  return typeof value === 'string' && /^[a-zA-Z0-9_-]{4,128}$/.test(value);
}

let writeQueue = Promise.resolve();

async function ensureDataDir(): Promise<void> {
  await fs.mkdir(RECEIPTS_ROOT, { recursive: true });
}

async function readStore(): Promise<StoreData> {
  await ensureDataDir();
  let data: StoreData;
  try {
    const raw = await fs.readFile(DB_FILE, 'utf8');
    const parsed = JSON.parse(raw) as Partial<StoreData>;
    data = {
      households: Array.isArray(parsed.households) ? parsed.households : [],
      vehicles: Array.isArray(parsed.vehicles) ? parsed.vehicles : [],
      trips: Array.isArray(parsed.trips) ? parsed.trips : [],
      expenses: Array.isArray(parsed.expenses) ? parsed.expenses : [],
      tireSets: Array.isArray(parsed.tireSets) ? parsed.tireSets : [],
      tireEvents: Array.isArray(parsed.tireEvents) ? parsed.tireEvents : [],
      maintenancePlans: Array.isArray(parsed.maintenancePlans) ? parsed.maintenancePlans : [],
    };
  } catch {
    data = {
      households: [],
      vehicles: [],
      trips: [],
      expenses: [],
      tireSets: [],
      tireEvents: [],
      maintenancePlans: [],
    };
  }

  // Optional env-configured household for local preview
  const envPin = process.env.LOCAL_HOUSEHOLD_PIN?.trim();
  const envName = process.env.LOCAL_HOUSEHOLD_NAME?.trim() || 'Local Household';
  if (envPin && envPin.length >= 4) {
    const pinHash = sha256Hex(envPin);
    if (!data.households.some((h) => h.pinHash === pinHash)) {
      data.households.push({
        id: crypto.randomUUID(),
        name: envName,
        pinHash,
        createdAt: new Date().toISOString(),
      });
      await writeStore(data);
    }
  }

  return data;
}

async function writeStore(data: StoreData): Promise<void> {
  await ensureDataDir();
  const tmpFile = `${DB_FILE}.${process.pid}.${Date.now()}.tmp`;
  await fs.writeFile(tmpFile, JSON.stringify(data, null, 2), 'utf8');
  await fs.rename(tmpFile, DB_FILE);
}

function withStoreLock<T>(fn: () => Promise<T>): Promise<T> {
  const next = writeQueue.then(fn, fn);
  writeQueue = next.then(
    () => undefined,
    () => undefined
  );
  return next;
}

function resolveReceiptFilePath(receiptKey: string, householdId: string): string | null {
  const expectedPrefix = `receipts/${householdId}/`;
  if (!receiptKey.startsWith(expectedPrefix)) return null;
  const relativePath = receiptKey.slice('receipts/'.length);
  const resolved = path.resolve(RECEIPTS_ROOT, relativePath);
  if (!resolved.startsWith(RECEIPTS_ROOT + path.sep)) return null;
  return resolved;
}

async function requireHouseholdAuth(
  req: AuthedRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  const rawPin = req.header('X-Household-Pin')?.trim();
  if (!rawPin) {
    res.status(401).json({ error: 'Missing X-Household-Pin header.' });
    return;
  }

  const pinHash = sha256Hex(rawPin);
  const store = await readStore();
  const matched = store.households.find((h) => h.pinHash === pinHash);

  if (!matched) {
    res.status(401).json({ error: 'Invalid household PIN.' });
    return;
  }

  req.household = {
    householdId: matched.id,
    householdName: matched.name,
  };
  next();
}

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_RECEIPT_BYTES },
});

const EXTRACTION_PROMPT = `You are a vehicle expense receipt and dealership invoice parser for RigStats.
Analyze the attached receipt photo or PDF document (fuel receipt, mechanic/dealership service invoice, tire shop bill, insurance renewal, registration, parking/toll receipt, or parts bill) and extract structured JSON fields.

Rules:
- date: Transaction date in YYYY-MM-DD format if visible, else null.
- type: One of "fuel", "maintenance", "insurance", or "operating".
- subCategory: For maintenance use one of ["Oil Change","Tires","Brakes","Scheduled Service","Consumables","Repairs","Parts/DIY","Inspection","Other"] (use "Consumables" for wiper blades, washer fluid, bulbs, air/cabin filters, key fob batteries, or DEF). For insurance use "Insurance". For operating use one of ["Registration/Licensing","Parking/Tolls","Car Wash","Accessories/Upgrades","Other"] (use "Accessories/Upgrades" for floor mats, truck canopies, running boards, tonneau covers, roof racks, mud flaps, hitches, or dash cams). For fuel set null.
- odometer: Integer odometer reading in km if printed on the receipt/work order, else null.
- totalCost: Final total amount paid as a decimal number (including taxes), else null.
- currency: "CAD" or "USD" if detectable, else "CAD".
- litres: Fuel volume in litres as a decimal number (convert US gallons via * 3.78541 and note in notes), else null.
- pricePerLitre: Fuel price per litre in dollars (e.g. 1.659), else null.
- fuelGrade: One of "Regular", "Mid", "Premium", "Diesel" if fuel receipt, else null.
- vendor: Store, gas station, dealership, or insurer name (max 100 chars), else "".
- brand: Fuel chain or brand name if applicable, else null.
- notes: Concise plain-text summary (max 450 chars). For multi-line mechanic/dealership PDFs, summarize all major services and parts performed.
- nextDueOdometer: For maintenance receipts only, integer next service due odometer in km if printed on the invoice/sticker, else null.
- nextDueDate: For maintenance receipts only, next service due date in YYYY-MM-DD format if printed, else null.
- warrantyExpires: For maintenance receipts only, parts/labor warranty expiration date in YYYY-MM-DD format if explicitly stated, else null.

Return valid JSON only matching the requested schema.`;

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '4mb' }));

  // --- Local preview bootstrap helpers (not present in Cloudflare production) ---
  app.get('/api/auth/bootstrap-status', async (_req, res) => {
    const store = await readStore();
    res.json({
      supported: true,
      hasHouseholds: store.households.length > 0,
      householdCount: store.households.length,
    });
  });

  app.post('/api/auth/bootstrap', async (req, res) => {
    const name = String(req.body?.householdName || '').trim().slice(0, 80);
    const pin = String(req.body?.pin || '').trim();
    if (!name || pin.length < 4 || pin.length > 64) {
      res.status(400).json({ error: 'Household name and a PIN (4–64 characters) are required.' });
      return;
    }

    const pinHash = sha256Hex(pin);
    try {
      const created = await withStoreLock(async () => {
        const store = await readStore();
        if (store.households.some((h) => h.pinHash === pinHash)) {
          throw new Error('PIN_TAKEN');
        }
        const household: HouseholdRow = {
          id: crypto.randomUUID(),
          name,
          pinHash,
          createdAt: new Date().toISOString(),
        };
        store.households.push(household);
        await writeStore(store);
        return household;
      });

      res.status(201).json({
        householdId: created.id,
        householdName: created.name,
      });
    } catch (err) {
      if (err instanceof Error && err.message === 'PIN_TAKEN') {
        res.status(409).json({ error: 'That PIN is already registered to a household.' });
        return;
      }
      res.status(500).json({ error: 'Could not create local household.' });
    }
  });

  // --- /api/auth/verify ---
  app.get('/api/auth/verify', requireHouseholdAuth, (req: AuthedRequest, res) => {
    res.json({
      householdId: req.household!.householdId,
      householdName: req.household!.householdName,
    });
  });

  // --- /api/vehicles ---
  app.get('/api/vehicles', requireHouseholdAuth, async (req: AuthedRequest, res) => {
    const store = await readStore();
    const householdId = req.household!.householdId;
    const records = store.vehicles
      .filter((v) => v.householdId === householdId)
      .sort((a, b) => String(a.name || '').localeCompare(String(b.name || '')))
      .map((v) => ({ ...v, syncStatus: 'synced' }));
    res.json({ records });
  });

  app.post('/api/vehicles', requireHouseholdAuth, async (req: AuthedRequest, res) => {
    const rawList = Array.isArray(req.body?.records) ? req.body.records : [req.body];
    if (rawList.length > 50) {
      res.status(400).json({ error: 'Batch limit exceeded (max 50 vehicles per request).' });
      return;
    }

    const householdId = req.household!.householdId;
    const now = new Date().toISOString();
    const syncedIds: string[] = [];

    try {
      await withStoreLock(async () => {
        const store = await readStore();
        for (const item of rawList) {
          if (!item || typeof item !== 'object') throw new Error('Invalid vehicle object.');
          const v = item as Record<string, unknown>;
          if (!isValidId(v.id)) throw new Error('Valid vehicle id is required.');
          const name = String(v.name || '').trim().slice(0, 80);
          if (!name) throw new Error('Vehicle name is required.');

          const existingIdx = store.vehicles.findIndex((row) => row.id === v.id);
          if (existingIdx >= 0 && store.vehicles[existingIdx].householdId !== householdId) {
            // Respect household isolation — never overwrite another household's UUID
            continue;
          }

          const rawPrice =
            v.purchasePrice !== undefined && v.purchasePrice !== null && v.purchasePrice !== ''
              ? Number(v.purchasePrice)
              : NaN;
          const cleanVin =
            typeof v.vin === 'string' && v.vin.trim()
              ? v.vin.trim().toUpperCase().replace(/[^A-Z0-9-]/g, '').slice(0, 24)
              : '';

          const record: Record<string, unknown> = {
            id: v.id,
            householdId,
            name,
            year: Math.min(2035, Math.max(1950, Number(v.year) || new Date().getFullYear())),
            make: String(v.make || '').trim().slice(0, 50),
            model: String(v.model || '').trim().slice(0, 60),
            fuelType: VALID_FUEL_GRADES.has(String(v.fuelType)) ? String(v.fuelType) : 'Regular',
            color:
              typeof v.color === 'string' && /^#[0-9A-Fa-f]{6}$/.test(v.color)
                ? v.color
                : '#87968D',
            initialOdometer: Math.max(0, Math.round(Number(v.initialOdometer) || 0)),
            ...(typeof v.initialOdometerDate === 'string' &&
            ISO_DATE_RE.test(v.initialOdometerDate.trim())
              ? { initialOdometerDate: v.initialOdometerDate.trim() }
              : {}),
            ...(typeof v.purchaseDate === 'string' && ISO_DATE_RE.test(v.purchaseDate.trim())
              ? { purchaseDate: v.purchaseDate.trim() }
              : {}),
            ...(Number.isFinite(rawPrice) && rawPrice >= 0 && rawPrice <= 10_000_000
              ? { purchasePrice: Number(rawPrice.toFixed(2)) }
              : {}),
            ...(VALID_CURRENCIES.has(String(v.purchaseCurrency))
              ? { purchaseCurrency: String(v.purchaseCurrency) }
              : {}),
            ...(typeof v.purchaseDealer === 'string' && v.purchaseDealer.trim()
              ? { purchaseDealer: v.purchaseDealer.trim().slice(0, 100) }
              : {}),
            ...(cleanVin ? { vin: cleanVin } : {}),
            ...(typeof v.licensePlate === 'string' && v.licensePlate.trim()
              ? { licensePlate: v.licensePlate.trim().toUpperCase().slice(0, 20) }
              : {}),
            isActive: v.isActive !== false,
            createdAt: typeof v.createdAt === 'string' && v.createdAt ? v.createdAt : now,
            updatedAt: typeof v.updatedAt === 'string' && v.updatedAt ? v.updatedAt : now,
          };

          if (existingIdx >= 0) {
            store.vehicles[existingIdx] = record;
          } else {
            store.vehicles.push(record);
          }
          syncedIds.push(v.id);
        }
        await writeStore(store);
      });
      res.json({ syncedIds });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Vehicle upsert failed.' });
    }
  });

  app.delete('/api/vehicles', requireHouseholdAuth, async (req: AuthedRequest, res) => {
    const id = String(req.query.id || req.body?.id || '');
    if (!isValidId(id)) {
      res.status(400).json({ error: 'Valid vehicle id is required.' });
      return;
    }
    const householdId = req.household!.householdId;
    await withStoreLock(async () => {
      const store = await readStore();
      store.vehicles = store.vehicles.filter(
        (v) => !(v.id === id && v.householdId === householdId)
      );
      await writeStore(store);
    });
    res.json({ deletedId: id });
  });

  // --- /api/trips ---
  app.get('/api/trips', requireHouseholdAuth, async (req: AuthedRequest, res) => {
    const store = await readStore();
    const householdId = req.household!.householdId;
    const records = store.trips
      .filter((t) => t.householdId === householdId)
      .sort((a, b) => String(b.startDate || '').localeCompare(String(a.startDate || '')))
      .map((t) => ({ ...t, syncStatus: 'synced' }));
    res.json({ records });
  });

  app.post('/api/trips', requireHouseholdAuth, async (req: AuthedRequest, res) => {
    const rawList = Array.isArray(req.body?.records) ? req.body.records : [req.body];
    if (rawList.length > 50) {
      res.status(400).json({ error: 'Batch limit exceeded (max 50 trips per request).' });
      return;
    }

    const householdId = req.household!.householdId;
    const now = new Date().toISOString();
    const syncedIds: string[] = [];

    try {
      await withStoreLock(async () => {
        const store = await readStore();
        for (const item of rawList) {
          if (!item || typeof item !== 'object') throw new Error('Invalid trip object.');
          const t = item as Record<string, unknown>;
          if (!isValidId(t.id) || !isValidId(t.vehicleId)) {
            throw new Error('Valid trip id and vehicleId are required.');
          }
          const name = String(t.name || '').trim().slice(0, 100);
          const startDate = String(t.startDate || '').trim();
          if (!name || !/^\d{4}-\d{2}-\d{2}$/.test(startDate)) {
            throw new Error('Trip name and YYYY-MM-DD startDate are required.');
          }

          const existingIdx = store.trips.findIndex((row) => row.id === t.id);
          if (existingIdx >= 0 && store.trips[existingIdx].householdId !== householdId) {
            continue;
          }

          const record: Record<string, unknown> = {
            id: t.id,
            householdId,
            vehicleId: t.vehicleId,
            name,
            category: VALID_TRIP_CATEGORIES.has(String(t.category))
              ? String(t.category)
              : 'road_trip',
            status: VALID_TRIP_STATUSES.has(String(t.status)) ? String(t.status) : 'active',
            startDate,
            ...(typeof t.endDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(t.endDate)
              ? { endDate: t.endDate }
              : {}),
            ...(t.startOdometer !== undefined &&
            t.startOdometer !== null &&
            Number.isFinite(Number(t.startOdometer))
              ? { startOdometer: Math.max(0, Math.round(Number(t.startOdometer))) }
              : {}),
            ...(t.endOdometer !== undefined &&
            t.endOdometer !== null &&
            Number.isFinite(Number(t.endOdometer))
              ? { endOdometer: Math.max(0, Math.round(Number(t.endOdometer))) }
              : {}),
            notes: String(t.notes || '').trim().slice(0, 500),
            createdAt: typeof t.createdAt === 'string' && t.createdAt ? t.createdAt : now,
            updatedAt: typeof t.updatedAt === 'string' && t.updatedAt ? t.updatedAt : now,
          };

          if (existingIdx >= 0) {
            store.trips[existingIdx] = record;
          } else {
            store.trips.push(record);
          }
          syncedIds.push(t.id);
        }
        await writeStore(store);
      });
      res.json({ syncedIds });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Trip upsert failed.' });
    }
  });

  app.delete('/api/trips', requireHouseholdAuth, async (req: AuthedRequest, res) => {
    const id = String(req.query.id || req.body?.id || '');
    if (!isValidId(id)) {
      res.status(400).json({ error: 'Valid trip id is required.' });
      return;
    }
    const householdId = req.household!.householdId;
    await withStoreLock(async () => {
      const store = await readStore();
      store.trips = store.trips.filter((t) => !(t.id === id && t.householdId === householdId));
      store.expenses = store.expenses.map((e) => {
        if (e.householdId === householdId && e.tripId === id) {
          const copy = { ...e };
          delete copy.tripId;
          return copy;
        }
        return e;
      });
      await writeStore(store);
    });
    res.json({ deletedId: id });
  });

  // --- /api/expenses ---
  app.get('/api/expenses', requireHouseholdAuth, async (req: AuthedRequest, res) => {
    const store = await readStore();
    const householdId = req.household!.householdId;
    const records = store.expenses
      .filter((e) => e.householdId === householdId)
      .sort((a, b) => {
        const cmp = String(b.date || '').localeCompare(String(a.date || ''));
        if (cmp !== 0) return cmp;
        return String(b.createdAt || '').localeCompare(String(a.createdAt || ''));
      })
      .map((e) => ({
        ...e,
        ...(e.type === 'fuel'
          ? { isFullTank: e.isFullTank !== false && e.isFullTank !== 0, towing: Boolean(e.towing) }
          : {}),
        syncStatus: 'synced',
      }));
    res.json({ records });
  });

  app.post('/api/expenses', requireHouseholdAuth, async (req: AuthedRequest, res) => {
    if (!Array.isArray(req.body?.records)) {
      res.status(400).json({ error: 'Request body must include a records array.' });
      return;
    }
    if (req.body.records.length > 50) {
      res.status(400).json({ error: 'Batch limit exceeded (max 50 expenses per request).' });
      return;
    }

    const householdId = req.household!.householdId;
    const expectedPrefix = `receipts/${householdId}/`;
    const now = new Date().toISOString();
    const syncedIds: string[] = [];

    try {
      await withStoreLock(async () => {
        const store = await readStore();
        for (const item of req.body.records as unknown[]) {
          if (!item || typeof item !== 'object') throw new Error('Invalid expense object.');
          const e = item as Record<string, unknown>;
          if (!isValidId(e.id) || !isValidId(e.vehicleId)) {
            throw new Error('Each expense requires valid id and vehicleId.');
          }
          const date = String(e.date || '').trim();
          if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
            throw new Error(`Invalid YYYY-MM-DD date on expense ${e.id}.`);
          }

          const existingIdx = store.expenses.findIndex((row) => row.id === e.id);
          if (existingIdx >= 0 && store.expenses[existingIdx].householdId !== householdId) {
            continue;
          }

          const existing = existingIdx >= 0 ? store.expenses[existingIdx] : null;
          const type = VALID_TYPES.has(String(e.type)) ? String(e.type) : 'operating';
          const rawReceiptKey = typeof e.receiptKey === 'string' ? e.receiptKey.trim() : '';
          const receiptKey = rawReceiptKey.startsWith(expectedPrefix)
            ? rawReceiptKey
            : typeof existing?.receiptKey === 'string' &&
              existing.receiptKey.startsWith(expectedPrefix)
            ? existing.receiptKey
            : undefined;
          const receiptMimeType = receiptKey
            ? typeof e.receiptMimeType === 'string' && e.receiptMimeType.trim()
              ? e.receiptMimeType.trim().slice(0, 80)
              : typeof existing?.receiptMimeType === 'string'
              ? existing.receiptMimeType
              : undefined
            : undefined;

          const latRaw = e.latitude !== undefined && e.latitude !== null ? Number(e.latitude) : NaN;
          const lonRaw =
            e.longitude !== undefined && e.longitude !== null ? Number(e.longitude) : NaN;
          const hasValidCoords =
            Number.isFinite(latRaw) &&
            Number.isFinite(lonRaw) &&
            latRaw >= -90 &&
            latRaw <= 90 &&
            lonRaw >= -180 &&
            lonRaw <= 180;

          const record: Record<string, unknown> = {
            id: e.id,
            householdId,
            vehicleId: e.vehicleId,
            ...((type === 'fuel' || type === 'operating') && isValidId(e.tripId)
              ? { tripId: e.tripId }
              : {}),
            date,
            ...(typeof e.time === 'string' && /^([01][0-9]|2[0-3]):[0-5][0-9]$/.test(e.time.trim())
              ? { time: e.time.trim() }
              : {}),
            type,
            odometer: Math.max(0, Math.round(Number(e.odometer) || 0)),
            totalCost: Math.max(0, Number((Number(e.totalCost) || 0).toFixed(2))),
            currency: VALID_CURRENCIES.has(String(e.currency)) ? String(e.currency) : 'CAD',
            vendor: String(e.vendor || '').trim().slice(0, 120),
            ...(typeof e.brand === 'string' && e.brand.trim()
              ? { brand: e.brand.trim().slice(0, 60) }
              : {}),
            ...(hasValidCoords
              ? { latitude: Number(latRaw.toFixed(6)), longitude: Number(lonRaw.toFixed(6)) }
              : {}),
            notes: String(e.notes || '').trim().slice(0, 500),
            submittedBy: String(e.submittedBy || 'Driver').trim().slice(0, 80) || 'Driver',
            ...(type === 'fuel'
              ? {
                  ...(e.litres !== undefined && e.litres !== null && Number(e.litres) > 0
                    ? { litres: Number(Number(e.litres).toFixed(3)) }
                    : {}),
                  ...(e.pricePerLitre !== undefined &&
                  e.pricePerLitre !== null &&
                  Number(e.pricePerLitre) >= 0
                    ? { pricePerLitre: Number(Number(e.pricePerLitre).toFixed(4)) }
                    : {}),
                  isFullTank: e.isFullTank !== false,
                  fuelGrade: VALID_FUEL_GRADES.has(String(e.fuelGrade))
                    ? String(e.fuelGrade)
                    : 'Regular',
                  towing: e.towing === true,
                }
              : {
                  ...(typeof e.subCategory === 'string' && e.subCategory.trim()
                    ? { subCategory: e.subCategory.trim().slice(0, 60) }
                    : {}),
                  ...((type === 'insurance' || type === 'operating') &&
                  e.coverageMonths !== undefined &&
                  e.coverageMonths !== null &&
                  Number.isFinite(Number(e.coverageMonths)) &&
                  Number(e.coverageMonths) >= 1
                    ? { coverageMonths: Math.min(60, Math.round(Number(e.coverageMonths))) }
                    : {}),
                  ...(type === 'maintenance' &&
                  e.nextDueOdometer !== undefined &&
                  e.nextDueOdometer !== null &&
                  e.nextDueOdometer !== '' &&
                  Number.isFinite(Number(e.nextDueOdometer)) &&
                  Number(e.nextDueOdometer) >= 1
                    ? { nextDueOdometer: Math.min(10_000_000, Math.round(Number(e.nextDueOdometer))) }
                    : {}),
                  ...(type === 'maintenance' &&
                  typeof e.nextDueDate === 'string' &&
                  ISO_DATE_RE.test(e.nextDueDate.trim())
                    ? { nextDueDate: e.nextDueDate.trim() }
                    : {}),
                  ...(type === 'maintenance' &&
                  typeof e.warrantyExpires === 'string' &&
                  ISO_DATE_RE.test(e.warrantyExpires.trim())
                    ? { warrantyExpires: e.warrantyExpires.trim() }
                    : {}),
                }),
            ...(receiptKey ? { receiptKey } : {}),
            ...(receiptMimeType ? { receiptMimeType } : {}),
            createdAt: typeof e.createdAt === 'string' && e.createdAt ? e.createdAt : now,
            updatedAt: typeof e.updatedAt === 'string' && e.updatedAt ? e.updatedAt : now,
          };

          if (existingIdx >= 0) {
            store.expenses[existingIdx] = record;
          } else {
            store.expenses.push(record);
          }
          syncedIds.push(e.id);
        }
        await writeStore(store);
      });
      res.json({ syncedIds });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Expense upsert failed.' });
    }
  });

  app.delete('/api/expenses', requireHouseholdAuth, async (req: AuthedRequest, res) => {
    const id = String(req.query.id || req.body?.id || '');
    if (!isValidId(id)) {
      res.status(400).json({ error: 'Valid expense id is required.' });
      return;
    }

    const householdId = req.household!.householdId;
    let deletedReceiptKey: string | null = null;

    await withStoreLock(async () => {
      const store = await readStore();
      const target = store.expenses.find((e) => e.id === id && e.householdId === householdId);
      if (target && typeof target.receiptKey === 'string') {
        deletedReceiptKey = target.receiptKey;
      }
      store.expenses = store.expenses.filter(
        (e) => !(e.id === id && e.householdId === householdId)
      );
      await writeStore(store);
    });

    if (deletedReceiptKey) {
      const safePath = resolveReceiptFilePath(deletedReceiptKey, householdId);
      if (safePath) {
        await fs.unlink(safePath).catch(() => undefined);
      }
    }

    res.json({ deletedId: id });
  });

  // --- /api/tires ---
  const parseOptionalTread = (val: unknown): number | undefined => {
    if (val === undefined || val === null || val === '') return undefined;
    const n = Number(val);
    if (!Number.isFinite(n) || n < 0 || n > 30) return undefined;
    return Number(n.toFixed(1));
  };

  app.get('/api/tires', requireHouseholdAuth, async (req: AuthedRequest, res) => {
    const store = await readStore();
    const householdId = req.household!.householdId;
    const tireSets = store.tireSets
      .filter((s) => s.householdId === householdId)
      .sort((a, b) => String(a.name || '').localeCompare(String(b.name || '')))
      .map((s) => ({ ...s, syncStatus: 'synced' }));
    const tireEvents = store.tireEvents
      .filter((ev) => ev.householdId === householdId)
      .sort((a, b) => {
        const dCmp = String(b.date || '').localeCompare(String(a.date || ''));
        if (dCmp !== 0) return dCmp;
        const tCmp = String(b.time || '').localeCompare(String(a.time || ''));
        if (tCmp !== 0) return tCmp;
        return Number(b.odometer || 0) - Number(a.odometer || 0);
      })
      .map((ev) => ({ ...ev, syncStatus: 'synced' }));
    res.json({ tireSets, tireEvents });
  });

  app.post('/api/tires', requireHouseholdAuth, async (req: AuthedRequest, res) => {
    const rawSets = Array.isArray(req.body?.tireSets) ? req.body.tireSets : [];
    const rawEvents = Array.isArray(req.body?.tireEvents) ? req.body.tireEvents : [];

    if (rawSets.length + rawEvents.length > 50) {
      res.status(400).json({ error: 'Batch limit exceeded (max 50 tire records per request).' });
      return;
    }

    const householdId = req.household!.householdId;
    const now = new Date().toISOString();
    const syncedSetIds: string[] = [];
    const syncedEventIds: string[] = [];

    try {
      await withStoreLock(async () => {
        const store = await readStore();

        for (const item of rawSets as unknown[]) {
          if (!item || typeof item !== 'object') throw new Error('Invalid tire set object.');
          const s = item as Record<string, unknown>;
          if (!isValidId(s.id) || !isValidId(s.vehicleId)) {
            throw new Error('Each tire set requires valid id and vehicleId.');
          }
          const name = String(s.name || '').trim().slice(0, 100);
          if (!name) throw new Error('Tire set name is required.');

          const existingIdx = store.tireSets.findIndex((row) => row.id === s.id);
          if (existingIdx >= 0 && store.tireSets[existingIdx].householdId !== householdId) {
            continue;
          }

          const purchaseCostRaw =
            s.purchaseCost !== undefined && s.purchaseCost !== null && s.purchaseCost !== ''
              ? Number(s.purchaseCost)
              : NaN;
          const warrantyRaw =
            s.warrantyKm !== undefined && s.warrantyKm !== null && s.warrantyKm !== ''
              ? Number(s.warrantyKm)
              : NaN;
          const rotRaw = Number(s.rotationIntervalKm);
          const initTread = parseOptionalTread(s.initialTreadDepthMm);

          const record: Record<string, unknown> = {
            id: s.id,
            householdId,
            vehicleId: s.vehicleId,
            name,
            season: VALID_TIRE_SEASONS.has(String(s.season)) ? String(s.season) : 'all_season',
            brand: String(s.brand || '').trim().slice(0, 60),
            model: String(s.model || '').trim().slice(0, 80),
            size: String(s.size || '').trim().slice(0, 40),
            ...(typeof s.dotCode === 'string' && s.dotCode.trim()
              ? { dotCode: s.dotCode.trim().slice(0, 32) }
              : {}),
            ...(typeof s.purchaseDate === 'string' && ISO_DATE_RE.test(s.purchaseDate.trim())
              ? { purchaseDate: s.purchaseDate.trim() }
              : {}),
            ...(Number.isFinite(purchaseCostRaw) && purchaseCostRaw >= 0
              ? { purchaseCost: Number(purchaseCostRaw.toFixed(2)) }
              : {}),
            ...(Number.isFinite(warrantyRaw) && warrantyRaw >= 1000
              ? { warrantyKm: Math.min(500_000, Math.round(warrantyRaw)) }
              : {}),
            rotationIntervalKm:
              Number.isFinite(rotRaw) && rotRaw >= 1000 ? Math.min(100_000, Math.round(rotRaw)) : 10000,
            ...(initTread !== undefined ? { initialTreadDepthMm: initTread } : {}),
            status: VALID_TIRE_STATUSES.has(String(s.status)) ? String(s.status) : 'stored',
            notes: String(s.notes || '').trim().slice(0, 500),
            createdAt: typeof s.createdAt === 'string' && s.createdAt ? s.createdAt : now,
            updatedAt: typeof s.updatedAt === 'string' && s.updatedAt ? s.updatedAt : now,
          };

          if (existingIdx >= 0) {
            store.tireSets[existingIdx] = record;
          } else {
            store.tireSets.push(record);
          }
          syncedSetIds.push(s.id);
        }

        for (const item of rawEvents as unknown[]) {
          if (!item || typeof item !== 'object') throw new Error('Invalid tire event object.');
          const ev = item as Record<string, unknown>;
          if (!isValidId(ev.id) || !isValidId(ev.vehicleId) || !isValidId(ev.tireSetId)) {
            throw new Error('Each tire event requires valid id, vehicleId, and tireSetId.');
          }
          const date = String(ev.date || '').trim();
          if (!ISO_DATE_RE.test(date)) {
            throw new Error(`Invalid YYYY-MM-DD date on tire event ${ev.id}.`);
          }

          const existingIdx = store.tireEvents.findIndex((row) => row.id === ev.id);
          if (existingIdx >= 0 && store.tireEvents[existingIdx].householdId !== householdId) {
            continue;
          }

          const fl = parseOptionalTread(ev.treadDepthFL);
          const fr = parseOptionalTread(ev.treadDepthFR);
          const rl = parseOptionalTread(ev.treadDepthRL);
          const rr = parseOptionalTread(ev.treadDepthRR);

          const record: Record<string, unknown> = {
            id: ev.id,
            householdId,
            vehicleId: ev.vehicleId,
            tireSetId: ev.tireSetId,
            eventType: VALID_TIRE_EVENT_TYPES.has(String(ev.eventType))
              ? String(ev.eventType)
              : 'inspect',
            date,
            ...(typeof ev.time === 'string' && TIME_RE.test(ev.time.trim())
              ? { time: ev.time.trim() }
              : {}),
            odometer: Math.max(0, Math.round(Number(ev.odometer) || 0)),
            ...(fl !== undefined ? { treadDepthFL: fl } : {}),
            ...(fr !== undefined ? { treadDepthFR: fr } : {}),
            ...(rl !== undefined ? { treadDepthRL: rl } : {}),
            ...(rr !== undefined ? { treadDepthRR: rr } : {}),
            ...(typeof ev.rotationPattern === 'string' && ev.rotationPattern.trim()
              ? { rotationPattern: ev.rotationPattern.trim().slice(0, 60) }
              : {}),
            notes: String(ev.notes || '').trim().slice(0, 500),
            submittedBy: String(ev.submittedBy || 'Driver').trim().slice(0, 80) || 'Driver',
            createdAt: typeof ev.createdAt === 'string' && ev.createdAt ? ev.createdAt : now,
            updatedAt: typeof ev.updatedAt === 'string' && ev.updatedAt ? ev.updatedAt : now,
          };

          if (existingIdx >= 0) {
            store.tireEvents[existingIdx] = record;
          } else {
            store.tireEvents.push(record);
          }
          syncedEventIds.push(ev.id);
        }

        await writeStore(store);
      });
      res.json({ syncedSetIds, syncedEventIds });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Tire upsert failed.' });
    }
  });

  app.delete('/api/tires', requireHouseholdAuth, async (req: AuthedRequest, res) => {
    const id = String(req.query.id || req.body?.id || '');
    const kind = String(req.query.kind || req.body?.kind || '');
    if (!isValidId(id) || (kind !== 'set' && kind !== 'event')) {
      res.status(400).json({ error: 'Valid id and kind (set|event) are required.' });
      return;
    }

    const householdId = req.household!.householdId;
    await withStoreLock(async () => {
      const store = await readStore();
      if (kind === 'set') {
        store.tireSets = store.tireSets.filter(
          (s) => !(s.id === id && s.householdId === householdId)
        );
        store.tireEvents = store.tireEvents.filter(
          (ev) => !(ev.tireSetId === id && ev.householdId === householdId)
        );
      } else {
        store.tireEvents = store.tireEvents.filter(
          (ev) => !(ev.id === id && ev.householdId === householdId)
        );
      }
      await writeStore(store);
    });
    res.json({ deletedId: id, kind });
  });

  // --- Manufacturer Maintenance Plans ---
  app.get('/api/maintenance-plans', requireHouseholdAuth, async (req: AuthedRequest, res) => {
    const store = await readStore();
    const householdId = req.household!.householdId;
    const records = store.maintenancePlans
      .filter((p) => p.householdId === householdId)
      .sort((a, b) => {
        const orderCmp = Number(a.sortOrder || 0) - Number(b.sortOrder || 0);
        if (orderCmp !== 0) return orderCmp;
        return String(a.title || '').localeCompare(String(b.title || ''));
      })
      .map((p) => ({ ...p, syncStatus: 'synced' }));
    res.json({ records });
  });

  app.post('/api/maintenance-plans', requireHouseholdAuth, async (req: AuthedRequest, res) => {
    const rawRecords = req.body?.records;
    if (!Array.isArray(rawRecords)) {
      res.status(400).json({ error: 'Body must contain a records array.' });
      return;
    }
    if (rawRecords.length === 0) {
      res.json({ syncedIds: [] });
      return;
    }
    if (rawRecords.length > 50) {
      res.status(400).json({ error: 'Batch limit exceeded (max 50 maintenance plan items per request).' });
      return;
    }

    const householdId = req.household!.householdId;
    const now = new Date().toISOString();
    const syncedIds: string[] = [];

    try {
      await withStoreLock(async () => {
        const store = await readStore();
        for (const item of rawRecords as unknown[]) {
          if (!item || typeof item !== 'object') {
            throw new Error('Each maintenance plan item must be an object.');
          }
          const r = item as Record<string, unknown>;
          if (!isValidId(r.id) || !isValidId(r.vehicleId)) {
            throw new Error('Each maintenance plan item requires valid id and vehicleId.');
          }
          const title = String(r.title || '').trim().slice(0, 100);
          if (!title) {
            throw new Error('Maintenance item title is required.');
          }

          const existingIdx = store.maintenancePlans.findIndex((row) => row.id === r.id);
          if (existingIdx >= 0 && store.maintenancePlans[existingIdx].householdId !== householdId) {
            continue;
          }

          const kmRaw =
            r.intervalKm !== undefined && r.intervalKm !== null && r.intervalKm !== ''
              ? Number(r.intervalKm)
              : NaN;
          const intervalKm =
            Number.isFinite(kmRaw) && kmRaw >= 1 ? Math.min(500_000, Math.round(kmRaw)) : undefined;

          const moRaw =
            r.intervalMonths !== undefined && r.intervalMonths !== null && r.intervalMonths !== ''
              ? Number(r.intervalMonths)
              : NaN;
          const intervalMonths =
            Number.isFinite(moRaw) && moRaw >= 1 ? Math.min(240, Math.round(moRaw)) : undefined;

          if (intervalKm === undefined && intervalMonths === undefined) {
            throw new Error(`Maintenance item "${title}" requires an interval in km or months.`);
          }

          const lastOdoRaw =
            r.lastDoneOdometer !== undefined &&
            r.lastDoneOdometer !== null &&
            r.lastDoneOdometer !== ''
              ? Number(r.lastDoneOdometer)
              : NaN;
          const lastDoneOdometer =
            Number.isFinite(lastOdoRaw) && lastOdoRaw >= 0
              ? Math.min(5_000_000, Math.round(lastOdoRaw))
              : undefined;

          const overrideOdoRaw =
            r.overrideNextDueOdometer !== undefined &&
            r.overrideNextDueOdometer !== null &&
            r.overrideNextDueOdometer !== ''
              ? Number(r.overrideNextDueOdometer)
              : NaN;
          const overrideNextDueOdometer =
            Number.isFinite(overrideOdoRaw) && overrideOdoRaw >= 1
              ? Math.min(10_000_000, Math.round(overrideOdoRaw))
              : undefined;

          const record: Record<string, unknown> = {
            id: r.id,
            householdId,
            vehicleId: r.vehicleId,
            ...(typeof r.presetId === 'string' && r.presetId.trim()
              ? { presetId: r.presetId.trim().slice(0, 60) }
              : {}),
            title,
            subCategory:
              String(r.subCategory || 'Scheduled Service').trim().slice(0, 60) ||
              'Scheduled Service',
            ...(intervalKm !== undefined ? { intervalKm } : {}),
            ...(intervalMonths !== undefined ? { intervalMonths } : {}),
            ...(lastDoneOdometer !== undefined ? { lastDoneOdometer } : {}),
            ...(typeof r.lastDoneDate === 'string' && ISO_DATE_RE.test(r.lastDoneDate.trim())
              ? { lastDoneDate: r.lastDoneDate.trim() }
              : {}),
            ...(overrideNextDueOdometer !== undefined ? { overrideNextDueOdometer } : {}),
            ...(typeof r.overrideNextDueDate === 'string' &&
            ISO_DATE_RE.test(r.overrideNextDueDate.trim())
              ? { overrideNextDueDate: r.overrideNextDueDate.trim() }
              : {}),
            matchKeywords: String(r.matchKeywords || '').trim().slice(0, 240),
            notes: String(r.notes || '').trim().slice(0, 500),
            isEnabled: r.isEnabled === false || r.isEnabled === 0 ? false : true,
            sortOrder: Math.max(0, Math.min(999, Math.round(Number(r.sortOrder) || 0))),
            createdAt: typeof r.createdAt === 'string' && r.createdAt ? r.createdAt : now,
            updatedAt: typeof r.updatedAt === 'string' && r.updatedAt ? r.updatedAt : now,
          };

          if (existingIdx >= 0) {
            store.maintenancePlans[existingIdx] = record;
          } else {
            store.maintenancePlans.push(record);
          }
          syncedIds.push(r.id);
        }
        await writeStore(store);
      });
      res.json({ syncedIds });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Maintenance plan upsert failed.',
      });
    }
  });

  app.delete('/api/maintenance-plans', requireHouseholdAuth, async (req: AuthedRequest, res) => {
    const id = String(req.query.id || req.body?.id || '');
    if (!isValidId(id)) {
      res.status(400).json({ error: 'Valid maintenance plan item id is required.' });
      return;
    }

    const householdId = req.household!.householdId;
    await withStoreLock(async () => {
      const store = await readStore();
      store.maintenancePlans = store.maintenancePlans.filter(
        (p) => !(p.id === id && p.householdId === householdId)
      );
      await writeStore(store);
    });
    res.json({ deletedId: id });
  });

  // --- /api/receipts ---
  app.post(
    '/api/receipts',
    requireHouseholdAuth,
    upload.single('file'),
    async (req: AuthedRequest, res) => {
      const file = req.file;
      const expenseId = String(req.body?.expenseId || '');
      const rawDate = String(req.body?.date || '');

      if (!file) {
        res.status(400).json({ error: 'Receipt file is required.' });
        return;
      }
      if (!isValidId(expenseId)) {
        res.status(400).json({ error: 'Valid expenseId is required.' });
        return;
      }

      const mimeType = (file.mimetype || '').toLowerCase();
      const ext = ALLOWED_MIME[mimeType];
      if (!ext) {
        res.status(400).json({
          error: 'Unsupported receipt format. Allowed: JPEG, PNG, WebP, HEIC, PDF.',
        });
        return;
      }

      const yearMatch = rawDate.match(/^(\d{4})-\d{2}-\d{2}$/);
      const year = yearMatch ? yearMatch[1] : String(new Date().getFullYear());
      const householdId = req.household!.householdId;
      const key = `receipts/${householdId}/${year}/${expenseId}.${ext}`;
      const normalizedMime = mimeType === 'image/jpg' ? 'image/jpeg' : mimeType;

      const targetPath = resolveReceiptFilePath(key, householdId);
      if (!targetPath) {
        res.status(400).json({ error: 'Invalid receipt path.' });
        return;
      }

      await fs.mkdir(path.dirname(targetPath), { recursive: true });
      await fs.writeFile(targetPath, file.buffer);

      await withStoreLock(async () => {
        const store = await readStore();
        store.expenses = store.expenses.map((e) =>
          e.id === expenseId && e.householdId === householdId
            ? { ...e, receiptKey: key, receiptMimeType: normalizedMime }
            : e
        );
        await writeStore(store);
      });

      res.json({ receiptKey: key, receiptMimeType: normalizedMime });
    }
  );

  app.get('/api/receipts', requireHouseholdAuth, async (req: AuthedRequest, res) => {
    const expenseId = String(req.query.expenseId || '');
    if (!isValidId(expenseId)) {
      res.status(400).json({ error: 'Valid expenseId query parameter is required.' });
      return;
    }

    const householdId = req.household!.householdId;
    const store = await readStore();
    const row = store.expenses.find((e) => e.id === expenseId && e.householdId === householdId);

    if (!row || typeof row.receiptKey !== 'string') {
      res.status(404).json({ error: 'Receipt not found for this household.' });
      return;
    }

    const targetPath = resolveReceiptFilePath(row.receiptKey, householdId);
    if (!targetPath) {
      res.status(404).json({ error: 'Receipt not found for this household.' });
      return;
    }

    try {
      const bytes = await fs.readFile(targetPath);
      const contentType =
        typeof row.receiptMimeType === 'string' && row.receiptMimeType
          ? row.receiptMimeType
          : 'application/octet-stream';
      res.setHeader('Content-Type', contentType);
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Cache-Control', 'private, max-age=300');
      res.send(bytes);
    } catch {
      res.status(404).json({ error: 'Receipt file missing from local storage.' });
    }
  });

  // --- /api/scan-receipt ---
  app.post(
    '/api/scan-receipt',
    requireHouseholdAuth,
    upload.single('file'),
    async (req: AuthedRequest, res) => {
      const apiKey = process.env.GEMINI_API_KEY?.trim();
      if (!apiKey) {
        res.status(500).json({ error: 'GEMINI_API_KEY is not configured on the server.' });
        return;
      }

      const file = req.file;
      if (!file) {
        res.status(400).json({ error: 'No receipt file uploaded.' });
        return;
      }

      const mimeType = (file.mimetype || '').toLowerCase();
      if (!ALLOWED_MIME[mimeType]) {
        res.status(400).json({
          error: 'Unsupported file type. Upload a JPEG, PNG, WebP, HEIC image, or PDF.',
        });
        return;
      }

      try {
        const ai = new GoogleGenAI({
          apiKey,
          httpOptions: {
            headers: {
              'User-Agent': 'aistudio-build',
            },
          },
        });

        const response = await ai.models.generateContent({
          model: 'gemini-2.5-flash',
          contents: {
            parts: [
              {
                inlineData: {
                  mimeType: mimeType === 'image/jpg' ? 'image/jpeg' : mimeType,
                  data: file.buffer.toString('base64'),
                },
              },
              {
                text: EXTRACTION_PROMPT,
              },
            ],
          },
          config: {
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                date: { type: Type.STRING, nullable: true },
                type: {
                  type: Type.STRING,
                  enum: ['fuel', 'maintenance', 'insurance', 'operating'],
                },
                subCategory: { type: Type.STRING, nullable: true },
                odometer: { type: Type.NUMBER, nullable: true },
                totalCost: { type: Type.NUMBER, nullable: true },
                currency: { type: Type.STRING, enum: ['CAD', 'USD'], nullable: true },
                litres: { type: Type.NUMBER, nullable: true },
                pricePerLitre: { type: Type.NUMBER, nullable: true },
                fuelGrade: {
                  type: Type.STRING,
                  enum: ['Regular', 'Mid', 'Premium', 'Diesel'],
                  nullable: true,
                },
                vendor: { type: Type.STRING, nullable: true },
                brand: { type: Type.STRING, nullable: true },
                notes: { type: Type.STRING, nullable: true },
                nextDueOdometer: { type: Type.NUMBER, nullable: true },
                nextDueDate: { type: Type.STRING, nullable: true },
                warrantyExpires: { type: Type.STRING, nullable: true },
              },
              required: ['type'],
            },
          },
        });

        const rawText = (response.text ?? '').trim();
        if (!rawText) {
          res.status(502).json({ error: 'Gemini returned an empty extraction response.' });
          return;
        }
        const extracted = JSON.parse(rawText);
        res.json({ extracted });
      } catch (err) {
        res.status(502).json({
          error: err instanceof Error ? err.message : 'Receipt scanning failed.',
        });
      }
    }
  );

  // Multer file-size error handler
  app.use((err: unknown, _req: Request, res: Response, next: NextFunction) => {
    if (err && typeof err === 'object' && 'code' in err && err.code === 'LIMIT_FILE_SIZE') {
      res.status(413).json({ error: 'File exceeds the 15 MB maximum limit.' });
      return;
    }
    next(err);
  });

  const httpServer = http.createServer(app);

  // Mount Vite middleware in development or static dist/ in production
  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: process.env.DISABLE_HMR === 'true' ? false : { server: httpServer },
        ws: { server: httpServer },
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`RigStats server running on http://0.0.0.0:${PORT}`);
  });
}

void startServer();
