import 'dotenv/config';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
import express, { type Request, type Response, type NextFunction } from 'express';
import multer from 'multer';
import { GoogleGenAI, Type } from '@google/genai';
import {
  AuthRateLimiter,
  buildClearSessionCookie,
  buildContentDisposition,
  buildSessionSetCookie,
  hashPinPbkdf2,
  MAX_RECEIPT_BYTES,
  MAX_SCAN_BYTES,
  MAX_VIDEO_BYTES,
  parseCookieHeader,
  parseUpdatedAfterParam,
  resolveSessionSecret,
  sanitizeFilename,
  SESSION_COOKIE_NAME,
  signSessionToken,
  validateUploadFile,
  verifyPinAgainstHash,
  verifySameOriginHeader,
  verifySessionToken,
} from './functions/api/_security';
import {
  GEMINI_RECEIPT_MODEL,
  normalizeAndValidateScannedReceipt,
  RECEIPT_EXTRACTION_PROMPT,
} from './functions/api/_receiptScan';

const PORT = 3000;
const DATA_DIR = path.resolve(process.cwd(), '.rigstats-dev-data');
const DB_FILE = path.join(DATA_DIR, 'db.json');
const RECEIPTS_ROOT = path.join(DATA_DIR, 'receipts');
const MULTIPART_OVERHEAD_BYTES = 512 * 1024;
const localAuthRateLimiter = new AuthRateLimiter({
  maxFailures: 5,
  windowMs: 15 * 60 * 1000,
  baseLockoutMs: 60 * 1000,
});

const VALID_VEHICLE_TYPES = new Set(['vehicle', 'trailer']);
const VALID_TRAILER_TYPES = new Set(['travel', 'utility', 'flatbed', 'boat', 'cargo', 'other']);
const VALID_TYPES = new Set(['fuel', 'maintenance', 'insurance', 'operating']);
const VALID_FUEL_GRADES = new Set(['Regular', 'Mid', 'Premium', 'Diesel']);
const VALID_CURRENCIES = new Set(['CAD', 'USD']);
const VALID_VOLUME_UNITS = new Set(['L', 'gal', 'kWh', 'kg']);
const VALID_TRIP_CATEGORIES = new Set(['road_trip', 'business', 'towing', 'personal']);
const VALID_TRIP_STATUSES = new Set(['planned', 'active', 'completed']);
const VALID_TIRE_SEASONS = new Set(['all_season', 'winter', 'all_terrain', 'summer']);
const VALID_TIRE_STATUSES = new Set(['mounted', 'stored', 'retired']);
const VALID_TIRE_EVENT_TYPES = new Set(['mount', 'remove', 'rotate', 'inspect']);
const VALID_ATTACHMENT_ENTITIES = new Set([
  'expense',
  'vehicle',
  'trip',
  'tire_set',
  'issue',
  'checklist_run',
]);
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
const VALID_CHECKLIST_CATEGORIES = new Set([
  'seasonal',
  'pre_trip',
  'battery',
  'safety',
  'maintenance',
  'other',
]);
const VALID_CHECKLIST_SCOPES = new Set(['all', 'vehicle', 'trailer']);
const VALID_CHECKLIST_RUN_STATUSES = new Set(['in_progress', 'completed']);
const VALID_CHECKLIST_ITEM_STATUSES = new Set(['pending', 'pass', 'flagged', 'na']);
const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const TIME_RE = /^([01][0-9]|2[0-3]):[0-5][0-9]$/;

interface HouseholdRow {
  id: string;
  name: string;
  pinHash: string;
  defaultCurrency?: 'CAD' | 'USD';
  distanceUnit?: 'km' | 'mi';
  volumeUnit?: 'L' | 'gal';
  createdAt: string;
  updatedAt?: string;
}

interface StoreData {
  households: HouseholdRow[];
  vehicles: Record<string, unknown>[];
  trips: Record<string, unknown>[];
  expenses: Record<string, unknown>[];
  attachments: Record<string, unknown>[];
  tireSets: Record<string, unknown>[];
  tireEvents: Record<string, unknown>[];
  maintenancePlans: Record<string, unknown>[];
  vehicleIssues: Record<string, unknown>[];
  checklistTemplates: Record<string, unknown>[];
  checklistRuns: Record<string, unknown>[];
}

interface SyncConflict {
  id: string;
  entityType:
    | 'vehicle'
    | 'trip'
    | 'expense'
    | 'tireSet'
    | 'tireEvent'
    | 'maintenancePlan'
    | 'vehicleIssue'
    | 'checklistTemplate'
    | 'checklistRun';
  localVersion: number;
  serverVersion: number;
  localRecord: Record<string, unknown>;
  serverRecord: Record<string, unknown>;
}

interface AuthedRequest extends Request {
  household?: {
    householdId: string;
    householdName: string;
    defaultCurrency: 'CAD' | 'USD';
    distanceUnit: 'km' | 'mi';
    volumeUnit: 'L' | 'gal';
  };
  authMethod?: 'cookie' | 'pin';
}

function getExpressCookieOptions(req: Request) {
  const isHttps =
    req.secure || req.header('X-Forwarded-Proto')?.split(',')[0]?.trim().toLowerCase() === 'https';
  // Over HTTPS preview iframe use SameSite=None; Secure; Partitioned; on plain HTTP localhost omit Secure
  if (isHttps) {
    return { secure: true, sameSite: 'None' as const, partitioned: true };
  }
  return { secure: false, sameSite: 'Strict' as const, partitioned: false };
}

function getExpressClientIp(req: Request): string {
  const xff = req.header('X-Forwarded-For')?.split(',')[0]?.trim();
  return xff || req.ip || req.socket.remoteAddress || 'local';
}

function matchesDeltaRow(row: Record<string, unknown>, updatedAfter: string | null): boolean {
  if (!updatedAfter) return true;
  const updatedAt = typeof row.updatedAt === 'string' ? row.updatedAt : '';
  const createdAt = typeof row.createdAt === 'string' ? row.createdAt : '';
  const deletedAt = typeof row.deletedAt === 'string' ? row.deletedAt : '';
  return (
    (updatedAt !== '' && updatedAt > updatedAfter) ||
    (updatedAt === '' && createdAt !== '' && createdAt > updatedAfter) ||
    (deletedAt !== '' && deletedAt > updatedAfter)
  );
}

function isValidId(value: unknown): value is string {
  return typeof value === 'string' && /^[a-zA-Z0-9_-]{4,128}$/.test(value);
}

function sanitizeWaypointsJson(raw: unknown): string | undefined {
  if (raw === undefined || raw === null || raw === '') return undefined;
  let parsed: unknown;
  if (typeof raw === 'string') {
    if (raw.length > 32_000) return undefined;
    try {
      parsed = JSON.parse(raw);
    } catch {
      return undefined;
    }
  } else if (Array.isArray(raw)) {
    parsed = raw;
  } else {
    return undefined;
  }
  if (!Array.isArray(parsed)) return undefined;
  const cleaned = parsed.slice(0, 60).map((wp, idx) => {
    const obj = (wp && typeof wp === 'object' ? wp : {}) as Record<string, unknown>;
    const lat = obj.lat !== undefined && obj.lat !== null && obj.lat !== '' ? Number(obj.lat) : NaN;
    const lng = obj.lng !== undefined && obj.lng !== null && obj.lng !== '' ? Number(obj.lng) : NaN;
    const hasCoords =
      Number.isFinite(lat) &&
      Number.isFinite(lng) &&
      lat >= -90 &&
      lat <= 90 &&
      lng >= -180 &&
      lng <= 180;
    const odo =
      obj.odometer !== undefined && obj.odometer !== null && obj.odometer !== ''
        ? Number(obj.odometer)
        : NaN;
    return {
      id: typeof obj.id === 'string' && obj.id.trim() ? obj.id.trim().slice(0, 64) : `wp-${idx + 1}`,
      name: String(obj.name || `Stop ${idx + 1}`).trim().slice(0, 120),
      ...(hasCoords ? { lat: Number(lat.toFixed(6)), lng: Number(lng.toFixed(6)) } : {}),
      ...(typeof obj.date === 'string' && ISO_DATE_RE.test(obj.date.trim())
        ? { date: obj.date.trim() }
        : {}),
      ...(Number.isFinite(odo) && odo >= 0 ? { odometer: Math.round(odo) } : {}),
      ...(typeof obj.notes === 'string' && obj.notes.trim()
        ? { notes: obj.notes.trim().slice(0, 200) }
        : {}),
    };
  });
  return cleaned.length > 0 ? JSON.stringify(cleaned) : undefined;
}

function sanitizeSpecsJson(raw: unknown): string | undefined {
  if (raw === undefined || raw === null || raw === '') return undefined;
  let parsed: unknown;
  if (typeof raw === 'string') {
    if (raw.length > 32_000) return undefined;
    try {
      parsed = JSON.parse(raw);
    } catch {
      return undefined;
    }
  } else if (typeof raw === 'object' && !Array.isArray(raw)) {
    parsed = raw;
  } else {
    return undefined;
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return undefined;
  const obj = parsed as Record<string, unknown>;
  const cleaned: Record<string, unknown> = { schemaVersion: 1 };

  const cleanFieldMap = (src: unknown): Record<string, string> => {
    const out: Record<string, string> = {};
    if (!src || typeof src !== 'object' || Array.isArray(src)) return out;
    const entries = Object.entries(src as Record<string, unknown>).slice(0, 60);
    for (const [k, val] of entries) {
      const key = String(k).trim().slice(0, 64);
      const str = typeof val === 'string' ? val.trim().slice(0, 240) : '';
      if (key && str) out[key] = str;
    }
    return out;
  };

  const fields = cleanFieldMap(obj.fields);
  if (Object.keys(fields).length > 0) {
    cleaned.fields = fields;
  }

  const partNumbers = cleanFieldMap(obj.partNumbers);
  if (Object.keys(partNumbers).length > 0) {
    cleaned.partNumbers = partNumbers;
  }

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
    if (customSpecs.length > 0) {
      cleaned.customSpecs = customSpecs;
    }
  }

  if (!cleaned.fields && !cleaned.partNumbers && !cleaned.customSpecs) {
    return undefined;
  }

  const serialized = JSON.stringify(cleaned);
  return serialized.length <= 32_000 ? serialized : undefined;
}

let writeQueue = Promise.resolve();

async function ensureDataDir(): Promise<void> {
  await fs.mkdir(RECEIPTS_ROOT, { recursive: true });
}

function normalizeLegacyStore(parsed: Partial<StoreData>): StoreData {
  const vehicles = (Array.isArray(parsed.vehicles) ? parsed.vehicles : []).map((v) => ({
    vehicleType: 'vehicle',
    notes: '',
    version: 1,
    deletedAt: null,
    ...v,
  }));
  const trips = (Array.isArray(parsed.trips) ? parsed.trips : []).map((t) => ({
    towing: t.category === 'towing',
    isOffRoad: false,
    version: 1,
    deletedAt: null,
    ...t,
  }));
  const expenses = (Array.isArray(parsed.expenses) ? parsed.expenses : []).map((e) => ({
    version: 1,
    deletedAt: null,
    ...e,
  }));
  const tireSets = (Array.isArray(parsed.tireSets) ? parsed.tireSets : []).map((s) => ({
    version: 1,
    deletedAt: null,
    ...s,
  }));
  const tireEvents = (Array.isArray(parsed.tireEvents) ? parsed.tireEvents : []).map((ev) => ({
    deletedAt: null,
    ...ev,
  }));
  const maintenancePlans = (Array.isArray(parsed.maintenancePlans)
    ? parsed.maintenancePlans
    : []
  ).map((p) => ({
    version: 1,
    deletedAt: null,
    ...p,
  }));
  const attachments = (Array.isArray(parsed.attachments) ? parsed.attachments : []).map((a) => ({
    deletedAt: null,
    ...a,
  }));
  const vehicleIssues = (Array.isArray(parsed.vehicleIssues) ? parsed.vehicleIssues : []).map(
    (iss) => ({
      version: 1,
      deletedAt: null,
      ...iss,
    })
  );
  const checklistTemplates = (Array.isArray(parsed.checklistTemplates)
    ? parsed.checklistTemplates
    : []
  ).map((t) => ({
    version: 1,
    deletedAt: null,
    ...t,
  }));
  const checklistRuns = (Array.isArray(parsed.checklistRuns) ? parsed.checklistRuns : []).map(
    (r) => ({
      version: 1,
      deletedAt: null,
      ...r,
    })
  );

  return {
    households: Array.isArray(parsed.households) ? parsed.households : [],
    vehicles,
    trips,
    expenses,
    attachments,
    tireSets,
    tireEvents,
    maintenancePlans,
    vehicleIssues,
    checklistTemplates,
    checklistRuns,
  };
}

function parseOptionalIntRange(val: unknown, min: number, max: number): number | undefined {
  if (val === undefined || val === null || val === '') return undefined;
  const n = Number(val);
  if (!Number.isFinite(n)) return undefined;
  const rounded = Math.round(n);
  if (rounded < min || rounded > max) return undefined;
  return rounded;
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
      const status = VALID_CHECKLIST_ITEM_STATUSES.has(String(obj.status))
        ? String(obj.status)
        : 'pending';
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

async function readStore(): Promise<StoreData> {
  await ensureDataDir();
  let data: StoreData;
  try {
    const raw = await fs.readFile(DB_FILE, 'utf8');
    const parsed = JSON.parse(raw) as Partial<StoreData>;
    data = normalizeLegacyStore(parsed);
  } catch {
    data = {
      households: [],
      vehicles: [],
      trips: [],
      expenses: [],
      attachments: [],
      tireSets: [],
      tireEvents: [],
      maintenancePlans: [],
      vehicleIssues: [],
      checklistTemplates: [],
      checklistRuns: [],
    };
  }

  const envPin = process.env.LOCAL_HOUSEHOLD_PIN?.trim();
  const envName = process.env.LOCAL_HOUSEHOLD_NAME?.trim() || 'Local Household';
  if (envPin && envPin.length >= 4) {
    let matchedExisting = false;
    for (const h of data.households) {
      const check = await verifyPinAgainstHash(envPin, h.pinHash);
      if (check.valid) {
        matchedExisting = true;
        break;
      }
    }
    if (!matchedExisting) {
      const pinHash = await hashPinPbkdf2(envPin);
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

function stripDeletedFlag(row: Record<string, unknown>): Record<string, unknown> {
  const copy = { ...row };
  delete copy.deletedAt;
  return { ...copy, syncStatus: 'synced' };
}

function mapLocalHousehold(matched: HouseholdRow) {
  return {
    householdId: matched.id,
    householdName: matched.name,
    defaultCurrency: (matched.defaultCurrency === 'USD' ? 'USD' : 'CAD') as 'CAD' | 'USD',
    distanceUnit: (matched.distanceUnit === 'mi' ? 'mi' : 'km') as 'km' | 'mi',
    volumeUnit: (matched.volumeUnit === 'gal' ? 'gal' : 'L') as 'L' | 'gal',
  };
}

async function verifyLocalPinAndAutoUpgrade(rawPin: string): Promise<HouseholdRow | null> {
  const trimmedPin = rawPin.trim();
  if (!trimmedPin) return null;
  const store = await readStore();
  for (const household of store.households) {
    const check = await verifyPinAgainstHash(trimmedPin, household.pinHash);
    if (check.valid) {
      if (check.needsUpgrade) {
        try {
          const upgradedHash = await hashPinPbkdf2(trimmedPin);
          const now = new Date().toISOString();
          await withStoreLock(async () => {
            const fresh = await readStore();
            fresh.households = fresh.households.map((h) =>
              h.id === household.id ? { ...h, pinHash: upgradedHash, updatedAt: now } : h
            );
            await writeStore(fresh);
          });
        } catch {
          // Non-fatal
        }
      }
      return household;
    }
  }
  return null;
}

async function requireHouseholdAuth(
  req: AuthedRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  // 1. Check signed HttpOnly session cookie first
  const cookies = parseCookieHeader(req.header('Cookie'));
  const sessionToken = cookies[SESSION_COOKIE_NAME];
  if (sessionToken) {
    const secret = resolveSessionSecret(process.env.SESSION_SECRET);
    const verified = await verifySessionToken(sessionToken, secret);
    if (verified.valid) {
      const expectedHost = req.header('X-Forwarded-Host') || req.header('Host') || null;
      if (!verifySameOriginHeader(req.method, req.header('Origin') || null, expectedHost)) {
        res.status(403).json({ error: 'Cross-origin request rejected.' });
        return;
      }
      const store = await readStore();
      const matched = store.households.find((h) => h.id === verified.householdId);
      if (matched) {
        req.household = mapLocalHousehold(matched);
        req.authMethod = 'cookie';
        next();
        return;
      }
    }
  }

  // 2. Temporary fallback: X-Household-Pin header for cached clients
  const rawPin = req.header('X-Household-Pin')?.trim();
  if (!rawPin) {
    res.status(401).json({ error: 'Authentication required. Sign in with your Household PIN.' });
    return;
  }

  const matched = await verifyLocalPinAndAutoUpgrade(rawPin);
  if (!matched) {
    res.status(401).json({ error: 'Invalid household PIN.' });
    return;
  }

  req.household = mapLocalHousehold(matched);
  req.authMethod = 'pin';
  next();
}

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_VIDEO_BYTES },
});

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '4mb' }));

  // --- Local preview bootstrap helpers ---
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

    try {
      const created = await withStoreLock(async () => {
        const store = await readStore();
        for (const existing of store.households) {
          const check = await verifyPinAgainstHash(pin, existing.pinHash);
          if (check.valid) {
            throw new Error('PIN_TAKEN');
          }
        }
        const pinHash = await hashPinPbkdf2(pin);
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

      const secret = resolveSessionSecret(process.env.SESSION_SECRET);
      const token = await signSessionToken(created.id, secret);
      res.setHeader('Set-Cookie', buildSessionSetCookie(token, getExpressCookieOptions(req)));

      res.status(201).json({
        householdId: created.id,
        householdName: created.name,
        sessionActive: true,
      });
    } catch (err) {
      if (err instanceof Error && err.message === 'PIN_TAKEN') {
        res.status(409).json({ error: 'That PIN is already registered to a household.' });
        return;
      }
      res.status(500).json({ error: 'Could not create local household.' });
    }
  });

  // --- /api/auth/verify & /api/auth/logout ---
  app.post('/api/auth/verify', async (req, res) => {
    const clientIp = getExpressClientIp(req);
    const rateCheck = localAuthRateLimiter.check(clientIp);
    if (rateCheck.blocked) {
      res.setHeader('Retry-After', String(rateCheck.retryAfterSec));
      res.status(429).json({
        error: `Too many invalid PIN attempts. Please wait ${rateCheck.retryAfterSec} seconds and try again.`,
        retryAfter: rateCheck.retryAfterSec,
      });
      return;
    }

    const rawPin = String(req.header('X-Household-Pin') || req.body?.pin || '').trim();
    if (!rawPin) {
      res.status(400).json({ error: 'Household PIN is required.' });
      return;
    }

    const matched = await verifyLocalPinAndAutoUpgrade(rawPin);
    if (!matched) {
      const failure = localAuthRateLimiter.recordFailure(clientIp);
      if (failure.blocked) {
        res.setHeader('Retry-After', String(failure.retryAfterSec));
        res.status(429).json({
          error: `Too many invalid PIN attempts. Please wait ${failure.retryAfterSec} seconds and try again.`,
          retryAfter: failure.retryAfterSec,
        });
        return;
      }
      res.status(401).json({ error: 'Invalid household PIN.' });
      return;
    }

    localAuthRateLimiter.recordSuccess(clientIp);
    const info = mapLocalHousehold(matched);
    const secret = resolveSessionSecret(process.env.SESSION_SECRET);
    const token = await signSessionToken(info.householdId, secret);
    res.setHeader('Set-Cookie', buildSessionSetCookie(token, getExpressCookieOptions(req)));
    res.json({ ...info, sessionActive: true });
  });

  app.get('/api/auth/verify', async (req: AuthedRequest, res) => {
    const clientIp = getExpressClientIp(req);
    const hasPinHeader = Boolean(req.header('X-Household-Pin')?.trim());
    if (hasPinHeader) {
      const rateCheck = localAuthRateLimiter.check(clientIp);
      if (rateCheck.blocked) {
        res.setHeader('Retry-After', String(rateCheck.retryAfterSec));
        res.status(429).json({
          error: `Too many invalid PIN attempts. Please wait ${rateCheck.retryAfterSec} seconds and try again.`,
          retryAfter: rateCheck.retryAfterSec,
        });
        return;
      }
    }

    await requireHouseholdAuth(req, res, async () => {
      if (hasPinHeader) localAuthRateLimiter.recordSuccess(clientIp);
      if (req.authMethod === 'pin') {
        const secret = resolveSessionSecret(process.env.SESSION_SECRET);
        const token = await signSessionToken(req.household!.householdId, secret);
        res.setHeader('Set-Cookie', buildSessionSetCookie(token, getExpressCookieOptions(req)));
      }
      res.json({
        householdId: req.household!.householdId,
        householdName: req.household!.householdName,
        defaultCurrency: req.household!.defaultCurrency,
        distanceUnit: req.household!.distanceUnit,
        volumeUnit: req.household!.volumeUnit,
        sessionActive: true,
      });
    });

    if (res.statusCode === 401 && hasPinHeader) {
      localAuthRateLimiter.recordFailure(clientIp);
    }
  });

  app.post('/api/auth/logout', (req, res) => {
    res.setHeader('Set-Cookie', buildClearSessionCookie(getExpressCookieOptions(req)));
    res.json({ ok: true });
  });

  app.patch('/api/auth/verify', requireHouseholdAuth, async (req: AuthedRequest, res) => {
    const defaultCurrency =
      req.body?.defaultCurrency === 'USD'
        ? 'USD'
        : req.body?.defaultCurrency === 'CAD'
        ? 'CAD'
        : req.household!.defaultCurrency;
    const distanceUnit =
      req.body?.distanceUnit === 'mi'
        ? 'mi'
        : req.body?.distanceUnit === 'km'
        ? 'km'
        : req.household!.distanceUnit;
    const volumeUnit =
      req.body?.volumeUnit === 'gal'
        ? 'gal'
        : req.body?.volumeUnit === 'L'
        ? 'L'
        : req.household!.volumeUnit;
    const now = new Date().toISOString();

    await withStoreLock(async () => {
      const store = await readStore();
      store.households = store.households.map((h) =>
        h.id === req.household!.householdId
          ? { ...h, defaultCurrency, distanceUnit, volumeUnit, updatedAt: now }
          : h
      );
      await writeStore(store);
    });

    res.json({
      householdId: req.household!.householdId,
      householdName: req.household!.householdName,
      defaultCurrency,
      distanceUnit,
      volumeUnit,
      updatedAt: now,
    });
  });

  // --- /api/vehicles ---
  app.get('/api/vehicles', requireHouseholdAuth, async (req: AuthedRequest, res) => {
    const updatedAfterCheck = parseUpdatedAfterParam(
      typeof req.query.updatedAfter === 'string' ? req.query.updatedAfter : null
    );
    if (!updatedAfterCheck.valid) {
      res.status(400).json({ error: updatedAfterCheck.error });
      return;
    }
    const serverTime = new Date().toISOString();
    const store = await readStore();
    const householdId = req.household!.householdId;
    const rows = store.vehicles.filter(
      (v) => v.householdId === householdId && matchesDeltaRow(v, updatedAfterCheck.value)
    );
    const records = rows
      .filter((v) => !v.deletedAt)
      .sort((a, b) => {
        const typeCmp = String(a.vehicleType || 'vehicle').localeCompare(
          String(b.vehicleType || 'vehicle')
        );
        if (typeCmp !== 0) return typeCmp;
        return String(a.name || '').localeCompare(String(b.name || ''));
      })
      .map((row) => {
        const clean = stripDeletedFlag(row);
        if (clean.vehicleType === 'trailer') {
          clean.trailerType = VALID_TRAILER_TYPES.has(String(clean.trailerType))
            ? String(clean.trailerType)
            : 'travel';
        } else {
          delete clean.trailerType;
        }
        clean.notes = typeof clean.notes === 'string' ? clean.notes : '';
        if (!clean.specsJson) delete clean.specsJson;
        return clean;
      });
    const deletedIds = rows.filter((v) => Boolean(v.deletedAt)).map((v) => String(v.id));
    res.json({ records, deletedIds, serverTime });
  });

  app.post('/api/vehicles', requireHouseholdAuth, async (req: AuthedRequest, res) => {
    const rawList = Array.isArray(req.body?.records) ? req.body.records : [req.body];
    if (rawList.length > 50) {
      res.status(400).json({ error: 'Batch limit exceeded (max 50 vehicles per request).' });
      return;
    }

    const forceOverwrite = new Set(
      Array.isArray(req.body?.forceOverwriteIds)
        ? (req.body.forceOverwriteIds.filter(isValidId) as string[])
        : []
    );

    const householdId = req.household!.householdId;
    const now = new Date().toISOString();
    const syncedIds: string[] = [];
    const updatedVersions: Record<string, number> = {};
    const conflicts: SyncConflict[] = [];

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
            continue;
          }

          const existing = existingIdx >= 0 ? store.vehicles[existingIdx] : null;
          const clientVersion = Math.max(1, Math.round(Number(v.version) || 1));
          if (existing && !existing.deletedAt && !forceOverwrite.has(v.id)) {
            const serverVersion = Math.max(1, Math.round(Number(existing.version) || 1));
            if (clientVersion < serverVersion) {
              conflicts.push({
                id: v.id,
                entityType: 'vehicle',
                localVersion: clientVersion,
                serverVersion,
                localRecord: v,
                serverRecord: stripDeletedFlag(existing),
              });
              continue;
            }
          }

          const nextVersion = existing
            ? Math.max(clientVersion, Math.round(Number(existing.version) || 1)) + 1
            : 1;

          const vehicleType = VALID_VEHICLE_TYPES.has(String(v.vehicleType))
            ? String(v.vehicleType)
            : 'vehicle';
          const trailerType =
            vehicleType === 'trailer'
              ? VALID_TRAILER_TYPES.has(String(v.trailerType))
                ? String(v.trailerType)
                : 'travel'
              : null;
          const rawTank =
            v.fuelTankCapacityLitres !== undefined &&
            v.fuelTankCapacityLitres !== null &&
            v.fuelTankCapacityLitres !== ''
              ? Number(v.fuelTankCapacityLitres)
              : NaN;
          const rawPrice =
            v.purchasePrice !== undefined && v.purchasePrice !== null && v.purchasePrice !== ''
              ? Number(v.purchasePrice)
              : NaN;
          const cleanVin =
            typeof v.vin === 'string' && v.vin.trim()
              ? v.vin.trim().toUpperCase().replace(/[^A-Z0-9-]/g, '').slice(0, 24)
              : '';
          const specsJson = sanitizeSpecsJson(v.specsJson);
          const notes = typeof v.notes === 'string' ? v.notes.trim().slice(0, 4000) : '';

          const record: Record<string, unknown> = {
            id: v.id,
            householdId,
            vehicleType,
            trailerType: trailerType ?? null,
            name,
            year: Math.min(2035, Math.max(1950, Number(v.year) || new Date().getFullYear())),
            make: String(v.make || '').trim().slice(0, 50),
            model: String(v.model || '').trim().slice(0, 60),
            fuelType: VALID_FUEL_GRADES.has(String(v.fuelType)) ? String(v.fuelType) : 'Regular',
            ...(vehicleType === 'vehicle' &&
            Number.isFinite(rawTank) &&
            rawTank >= 5 &&
            rawTank <= 1500
              ? { fuelTankCapacityLitres: Number(rawTank.toFixed(1)) }
              : {}),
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
            ...(specsJson ? { specsJson } : {}),
            notes,
            isActive: v.isActive !== false && v.isActive !== 0,
            version: nextVersion,
            deletedAt: null,
            createdAt: typeof v.createdAt === 'string' && v.createdAt ? v.createdAt : now,
            updatedAt: typeof v.updatedAt === 'string' && v.updatedAt ? v.updatedAt : now,
          };

          if (existingIdx >= 0) {
            store.vehicles[existingIdx] = record;
          } else {
            store.vehicles.push(record);
          }
          syncedIds.push(v.id);
          updatedVersions[v.id] = nextVersion;
        }
        await writeStore(store);
      });
      res.status(conflicts.length > 0 ? 409 : 200).json({ syncedIds, updatedVersions, conflicts });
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
    const now = new Date().toISOString();
    await withStoreLock(async () => {
      const store = await readStore();
      const target = store.vehicles.find((v) => v.id === id && v.householdId === householdId);
      if (!target) return;

      const isTrailer = target.vehicleType === 'trailer';
      store.vehicles = store.vehicles.map((v) =>
        v.id === id && v.householdId === householdId
          ? { ...v, deletedAt: now, updatedAt: now, version: Number(v.version || 1) + 1 }
          : v
      );

      if (isTrailer) {
        store.trips = store.trips.map((t) => {
          if (t.householdId === householdId && t.trailerId === id) {
            const copy: Record<string, unknown> = { ...t, updatedAt: now };
            delete copy.trailerId;
            return copy as typeof t;
          }
          return t;
        });
        store.expenses = store.expenses.map((e) => {
          if (e.householdId === householdId && e.trailerId === id) {
            const copy: Record<string, unknown> = { ...e, updatedAt: now };
            delete copy.trailerId;
            return copy as typeof e;
          }
          return e;
        });
      } else {
        store.trips = store.trips.map((t) =>
          t.householdId === householdId && t.vehicleId === id && !t.deletedAt
            ? { ...t, deletedAt: now, updatedAt: now, version: Number(t.version || 1) + 1 }
            : t
        );
        store.expenses = store.expenses.map((e) =>
          e.householdId === householdId && e.vehicleId === id && !e.deletedAt
            ? { ...e, deletedAt: now, updatedAt: now, version: Number(e.version || 1) + 1 }
            : e
        );
        store.tireSets = store.tireSets.map((s) =>
          s.householdId === householdId && s.vehicleId === id && !s.deletedAt
            ? { ...s, deletedAt: now, updatedAt: now, version: Number(s.version || 1) + 1 }
            : s
        );
        store.tireEvents = store.tireEvents.map((ev) =>
          ev.householdId === householdId && ev.vehicleId === id && !ev.deletedAt
            ? { ...ev, deletedAt: now, updatedAt: now }
            : ev
        );
        store.maintenancePlans = store.maintenancePlans.map((p) =>
          p.householdId === householdId && p.vehicleId === id && !p.deletedAt
            ? { ...p, deletedAt: now, updatedAt: now, version: Number(p.version || 1) + 1 }
            : p
        );
      }
      store.vehicleIssues = store.vehicleIssues.map((iss) =>
        iss.householdId === householdId && iss.vehicleId === id && !iss.deletedAt
          ? { ...iss, deletedAt: now, updatedAt: now, version: Number(iss.version || 1) + 1 }
          : iss
      );
      store.checklistRuns = store.checklistRuns.map((run) =>
        run.householdId === householdId && run.vehicleId === id && !run.deletedAt
          ? { ...run, deletedAt: now, updatedAt: now, version: Number(run.version || 1) + 1 }
          : run
      );
      store.checklistTemplates = store.checklistTemplates.map((tpl) => {
        if (tpl.householdId === householdId && tpl.vehicleId === id && !tpl.deletedAt) {
          const copy: Record<string, unknown> = {
            ...tpl,
            updatedAt: now,
            version: Number(tpl.version || 1) + 1,
          };
          delete copy.vehicleId;
          return copy;
        }
        return tpl;
      });
      store.attachments = store.attachments.map((a) =>
        a.householdId === householdId && a.entityType === 'vehicle' && a.entityId === id
          ? { ...a, deletedAt: now }
          : a
      );
      await writeStore(store);
    });
    res.json({ deletedId: id });
  });

  // --- /api/trips ---
  app.get('/api/trips', requireHouseholdAuth, async (req: AuthedRequest, res) => {
    const updatedAfterCheck = parseUpdatedAfterParam(
      typeof req.query.updatedAfter === 'string' ? req.query.updatedAfter : null
    );
    if (!updatedAfterCheck.valid) {
      res.status(400).json({ error: updatedAfterCheck.error });
      return;
    }
    const serverTime = new Date().toISOString();
    const store = await readStore();
    const householdId = req.household!.householdId;
    const rows = store.trips.filter(
      (t) => t.householdId === householdId && matchesDeltaRow(t, updatedAfterCheck.value)
    );
    const records = rows
      .filter((t) => !t.deletedAt)
      .sort((a, b) => String(b.startDate || '').localeCompare(String(a.startDate || '')))
      .map(stripDeletedFlag);
    const deletedIds = rows.filter((t) => Boolean(t.deletedAt)).map((t) => String(t.id));
    res.json({ records, deletedIds, serverTime });
  });

  app.post('/api/trips', requireHouseholdAuth, async (req: AuthedRequest, res) => {
    const rawList = Array.isArray(req.body?.records) ? req.body.records : [req.body];
    if (rawList.length > 50) {
      res.status(400).json({ error: 'Batch limit exceeded (max 50 trips per request).' });
      return;
    }

    const forceOverwrite = new Set(
      Array.isArray(req.body?.forceOverwriteIds)
        ? (req.body.forceOverwriteIds.filter(isValidId) as string[])
        : []
    );

    const householdId = req.household!.householdId;
    const now = new Date().toISOString();
    const syncedIds: string[] = [];
    const updatedVersions: Record<string, number> = {};
    const conflicts: SyncConflict[] = [];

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
          if (!name || !ISO_DATE_RE.test(startDate)) {
            throw new Error('Trip name and YYYY-MM-DD startDate are required.');
          }

          const existingIdx = store.trips.findIndex((row) => row.id === t.id);
          if (existingIdx >= 0 && store.trips[existingIdx].householdId !== householdId) {
            continue;
          }

          const existing = existingIdx >= 0 ? store.trips[existingIdx] : null;
          const clientVersion = Math.max(1, Math.round(Number(t.version) || 1));
          if (existing && !existing.deletedAt && !forceOverwrite.has(t.id)) {
            const serverVersion = Math.max(1, Math.round(Number(existing.version) || 1));
            if (clientVersion < serverVersion) {
              conflicts.push({
                id: t.id,
                entityType: 'trip',
                localVersion: clientVersion,
                serverVersion,
                localRecord: t,
                serverRecord: stripDeletedFlag(existing),
              });
              continue;
            }
          }

          const nextVersion = existing
            ? Math.max(clientVersion, Math.round(Number(existing.version) || 1)) + 1
            : 1;

          const category = VALID_TRIP_CATEGORIES.has(String(t.category))
            ? String(t.category)
            : 'road_trip';
          const towing = t.towing === true || t.towing === 1 || category === 'towing';
          const waypointsJson = sanitizeWaypointsJson(t.waypointsJson);

          const record: Record<string, unknown> = {
            id: t.id,
            householdId,
            vehicleId: t.vehicleId,
            ...(towing && isValidId(t.trailerId) ? { trailerId: t.trailerId } : {}),
            name,
            category,
            status: VALID_TRIP_STATUSES.has(String(t.status)) ? String(t.status) : 'active',
            startDate,
            ...(typeof t.endDate === 'string' && ISO_DATE_RE.test(t.endDate)
              ? { endDate: t.endDate }
              : {}),
            ...(t.startOdometer !== undefined &&
            t.startOdometer !== null &&
            t.startOdometer !== '' &&
            Number.isFinite(Number(t.startOdometer))
              ? { startOdometer: Math.max(0, Math.round(Number(t.startOdometer))) }
              : {}),
            ...(t.endOdometer !== undefined &&
            t.endOdometer !== null &&
            t.endOdometer !== '' &&
            Number.isFinite(Number(t.endOdometer))
              ? { endOdometer: Math.max(0, Math.round(Number(t.endOdometer))) }
              : {}),
            towing,
            isOffRoad: t.isOffRoad === true || t.isOffRoad === 1,
            ...(waypointsJson ? { waypointsJson } : {}),
            notes: String(t.notes || '').trim().slice(0, 500),
            version: nextVersion,
            deletedAt: null,
            createdAt: typeof t.createdAt === 'string' && t.createdAt ? t.createdAt : now,
            updatedAt: typeof t.updatedAt === 'string' && t.updatedAt ? t.updatedAt : now,
          };

          if (existingIdx >= 0) {
            store.trips[existingIdx] = record;
          } else {
            store.trips.push(record);
          }
          syncedIds.push(t.id);
          updatedVersions[t.id] = nextVersion;
        }
        await writeStore(store);
      });
      res.status(conflicts.length > 0 ? 409 : 200).json({ syncedIds, updatedVersions, conflicts });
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
    const now = new Date().toISOString();
    await withStoreLock(async () => {
      const store = await readStore();
      store.trips = store.trips.map((t) =>
        t.id === id && t.householdId === householdId
          ? { ...t, deletedAt: now, updatedAt: now, version: Number(t.version || 1) + 1 }
          : t
      );
      store.expenses = store.expenses.map((e) => {
        if (e.householdId === householdId && e.tripId === id) {
          const copy: Record<string, unknown> = { ...e, updatedAt: now };
          delete copy.tripId;
          return copy as typeof e;
        }
        return e;
      });
      store.attachments = store.attachments.map((a) =>
        a.householdId === householdId && a.entityType === 'trip' && a.entityId === id
          ? { ...a, deletedAt: now }
          : a
      );
      await writeStore(store);
    });
    res.json({ deletedId: id });
  });

  const sanitizeServerLineItems = (
    raw: unknown,
    type: string
  ): Array<{
    id: string;
    label: string;
    subCategory?: string;
    amount: number;
    maintenancePlanId?: string;
    notes?: string;
  }> | undefined => {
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
    const out: Array<{
      id: string;
      label: string;
      subCategory?: string;
      amount: number;
      maintenancePlanId?: string;
      notes?: string;
    }> = [];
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
  };

  // --- /api/expenses ---
  app.get('/api/expenses', requireHouseholdAuth, async (req: AuthedRequest, res) => {
    const updatedAfterCheck = parseUpdatedAfterParam(
      typeof req.query.updatedAfter === 'string' ? req.query.updatedAfter : null
    );
    if (!updatedAfterCheck.valid) {
      res.status(400).json({ error: updatedAfterCheck.error });
      return;
    }
    const serverTime = new Date().toISOString();
    const store = await readStore();
    const householdId = req.household!.householdId;
    const rows = store.expenses.filter(
      (e) => e.householdId === householdId && matchesDeltaRow(e, updatedAfterCheck.value)
    );
    const records = rows
      .filter((e) => !e.deletedAt)
      .sort((a, b) => {
        const cmp = String(b.date || '').localeCompare(String(a.date || ''));
        if (cmp !== 0) return cmp;
        return String(b.createdAt || '').localeCompare(String(a.createdAt || ''));
      })
      .map((e) => {
        const base = stripDeletedFlag(e);
        const type = VALID_TYPES.has(String(e.type)) ? String(e.type) : 'operating';
        const lineItems = sanitizeServerLineItems(e.lineItems ?? e.lineItemsJson, type);
        return {
          ...base,
          ...(type === 'fuel'
            ? {
                ...(e.isDraft === true || e.isDraft === 1 ? { isDraft: true } : {}),
                isFullTank: e.isFullTank !== false && e.isFullTank !== 0,
                missedFillUp: e.missedFillUp === true || e.missedFillUp === 1,
                towing: e.towing === true || e.towing === 1,
                isOffRoad: e.isOffRoad === true || e.isOffRoad === 1,
                originalVolumeUnit: VALID_VOLUME_UNITS.has(String(e.originalVolumeUnit))
                  ? String(e.originalVolumeUnit)
                  : 'L',
              }
            : {
                ...(lineItems ? { lineItems } : {}),
              }),
        };
      });
    const deletedIds = rows.filter((e) => Boolean(e.deletedAt)).map((e) => String(e.id));
    res.json({ records, deletedIds, serverTime });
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

    const forceOverwrite = new Set(
      Array.isArray(req.body?.forceOverwriteIds)
        ? (req.body.forceOverwriteIds.filter(isValidId) as string[])
        : []
    );

    const householdId = req.household!.householdId;
    const now = new Date().toISOString();
    const syncedIds: string[] = [];
    const updatedVersions: Record<string, number> = {};
    const conflicts: SyncConflict[] = [];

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
          if (!ISO_DATE_RE.test(date)) {
            throw new Error(`Invalid YYYY-MM-DD date on expense ${e.id}.`);
          }

          const existingIdx = store.expenses.findIndex((row) => row.id === e.id);
          if (existingIdx >= 0 && store.expenses[existingIdx].householdId !== householdId) {
            continue;
          }

          const existing = existingIdx >= 0 ? store.expenses[existingIdx] : null;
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
                serverRecord: stripDeletedFlag(existing),
              });
              continue;
            }
          }

          const nextVersion = existing
            ? Math.max(clientVersion, Math.round(Number(existing.version) || 1)) + 1
            : 1;

          const type = VALID_TYPES.has(String(e.type)) ? String(e.type) : 'operating';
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

          const origCostRaw =
            e.originalTotalCost !== undefined &&
            e.originalTotalCost !== null &&
            e.originalTotalCost !== ''
              ? Number(e.originalTotalCost)
              : NaN;
          const fxRaw =
            e.exchangeRateToCad !== undefined &&
            e.exchangeRateToCad !== null &&
            e.exchangeRateToCad !== ''
              ? Number(e.exchangeRateToCad)
              : NaN;
          const discountRaw =
            e.pumpDiscountPerLitre !== undefined &&
            e.pumpDiscountPerLitre !== null &&
            e.pumpDiscountPerLitre !== ''
              ? Number(e.pumpDiscountPerLitre)
              : NaN;
          const origVolRaw =
            e.originalVolume !== undefined &&
            e.originalVolume !== null &&
            e.originalVolume !== ''
              ? Number(e.originalVolume)
              : NaN;
          const sanitizedLineItems = sanitizeServerLineItems(e.lineItems ?? e.lineItemsJson, type);
          const planIdsSet = new Set<string>(
            Array.isArray(e.maintenancePlanIds) ? e.maintenancePlanIds.filter(isValidId) : []
          );
          if (type === 'maintenance' && sanitizedLineItems) {
            for (const li of sanitizedLineItems) {
              if (li.maintenancePlanId && isValidId(li.maintenancePlanId)) {
                planIdsSet.add(li.maintenancePlanId);
              }
            }
          }
          const planIds = Array.from(planIdsSet).slice(0, 40);
          const isDraft = type === 'fuel' && (e.isDraft === true || e.isDraft === 1);
          const towing = type === 'fuel' && (e.towing === true || e.towing === 1);

          const record: Record<string, unknown> = {
            id: e.id,
            householdId,
            vehicleId: e.vehicleId,
            ...((type === 'fuel' || type === 'operating') && isValidId(e.tripId)
              ? { tripId: e.tripId }
              : {}),
            date,
            ...(typeof e.time === 'string' && TIME_RE.test(e.time.trim())
              ? { time: e.time.trim() }
              : {}),
            type,
            odometer: Math.max(0, Math.round(Number(e.odometer) || 0)),
            ...(e.odometerEstimated === true || e.odometerEstimated === 1
              ? { odometerEstimated: true }
              : {}),
            ...(isDraft ? { isDraft: true } : {}),
            totalCost: Math.max(0, Number((Number(e.totalCost) || 0).toFixed(2))),
            currency: VALID_CURRENCIES.has(String(e.currency)) ? String(e.currency) : 'CAD',
            ...(Number.isFinite(origCostRaw) && origCostRaw >= 0
              ? { originalTotalCost: Number(origCostRaw.toFixed(2)) }
              : {}),
            ...(Number.isFinite(fxRaw) && fxRaw > 0 && fxRaw <= 50
              ? { exchangeRateToCad: Number(fxRaw.toFixed(5)) }
              : {}),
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
                  ...(e.litres !== undefined && e.litres !== null && Number.isFinite(Number(e.litres))
                    ? { litres: Math.max(0, Number(Number(e.litres).toFixed(3))) }
                    : isDraft
                    ? { litres: 0 }
                    : {}),
                  ...(e.pricePerLitre !== undefined &&
                  e.pricePerLitre !== null &&
                  Number.isFinite(Number(e.pricePerLitre))
                    ? { pricePerLitre: Math.max(0, Number(Number(e.pricePerLitre).toFixed(4))) }
                    : isDraft
                    ? { pricePerLitre: 0 }
                    : {}),
                  ...(Number.isFinite(discountRaw) && discountRaw > 0 && discountRaw <= 5
                    ? { pumpDiscountPerLitre: Number(discountRaw.toFixed(4)) }
                    : {}),
                  ...(Number.isFinite(origVolRaw) && origVolRaw >= 0
                    ? { originalVolume: Number(origVolRaw.toFixed(3)) }
                    : {}),
                  originalVolumeUnit: VALID_VOLUME_UNITS.has(String(e.originalVolumeUnit))
                    ? String(e.originalVolumeUnit)
                    : 'L',
                  isFullTank: e.isFullTank !== false && e.isFullTank !== 0,
                  missedFillUp: e.missedFillUp === true || e.missedFillUp === 1,
                  fuelGrade: VALID_FUEL_GRADES.has(String(e.fuelGrade))
                    ? String(e.fuelGrade)
                    : 'Regular',
                  towing,
                  isOffRoad: e.isOffRoad === true || e.isOffRoad === 1,
                  ...(towing && isValidId(e.trailerId) ? { trailerId: e.trailerId } : {}),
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
                  ...(typeof e.nextDueDate === 'string' &&
                  ISO_DATE_RE.test(e.nextDueDate.trim())
                    ? { nextDueDate: e.nextDueDate.trim() }
                    : {}),
                  ...(type === 'maintenance' &&
                  typeof e.warrantyExpires === 'string' &&
                  ISO_DATE_RE.test(e.warrantyExpires.trim())
                    ? { warrantyExpires: e.warrantyExpires.trim() }
                    : {}),
                  ...(type === 'maintenance' && planIds.length > 0
                    ? { maintenancePlanIds: planIds }
                    : {}),
                  ...(sanitizedLineItems ? { lineItems: sanitizedLineItems } : {}),
                }),
            version: nextVersion,
            deletedAt: null,
            createdAt: typeof e.createdAt === 'string' && e.createdAt ? e.createdAt : now,
            updatedAt: typeof e.updatedAt === 'string' && e.updatedAt ? e.updatedAt : now,
          };

          if (existingIdx >= 0) {
            store.expenses[existingIdx] = record;
          } else {
            store.expenses.push(record);
          }
          syncedIds.push(e.id);
          updatedVersions[e.id] = nextVersion;
        }
        await writeStore(store);
      });
      res.status(conflicts.length > 0 ? 409 : 200).json({ syncedIds, updatedVersions, conflicts });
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
    const now = new Date().toISOString();

    await withStoreLock(async () => {
      const store = await readStore();
      store.expenses = store.expenses.map((e) =>
        e.id === id && e.householdId === householdId
          ? { ...e, deletedAt: now, updatedAt: now, version: Number(e.version || 1) + 1 }
          : e
      );
      store.attachments = store.attachments.map((a) =>
        a.householdId === householdId && a.entityType === 'expense' && a.entityId === id
          ? { ...a, deletedAt: now }
          : a
      );
      await writeStore(store);
    });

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
    const updatedAfterCheck = parseUpdatedAfterParam(
      typeof req.query.updatedAfter === 'string' ? req.query.updatedAfter : null
    );
    if (!updatedAfterCheck.valid) {
      res.status(400).json({ error: updatedAfterCheck.error });
      return;
    }
    const serverTime = new Date().toISOString();
    const store = await readStore();
    const householdId = req.household!.householdId;
    const setRows = store.tireSets.filter(
      (s) => s.householdId === householdId && matchesDeltaRow(s, updatedAfterCheck.value)
    );
    const eventRows = store.tireEvents.filter(
      (ev) => ev.householdId === householdId && matchesDeltaRow(ev, updatedAfterCheck.value)
    );

    const tireSets = setRows
      .filter((s) => !s.deletedAt)
      .sort((a, b) => String(a.name || '').localeCompare(String(b.name || '')))
      .map(stripDeletedFlag);
    const deletedTireSetIds = setRows.filter((s) => Boolean(s.deletedAt)).map((s) => String(s.id));

    const tireEvents = eventRows
      .filter((ev) => !ev.deletedAt)
      .sort((a, b) => {
        const dCmp = String(b.date || '').localeCompare(String(a.date || ''));
        if (dCmp !== 0) return dCmp;
        const tCmp = String(b.time || '').localeCompare(String(a.time || ''));
        if (tCmp !== 0) return tCmp;
        return Number(b.odometer || 0) - Number(a.odometer || 0);
      })
      .map(stripDeletedFlag);
    const deletedTireEventIds = eventRows
      .filter((ev) => Boolean(ev.deletedAt))
      .map((ev) => String(ev.id));

    res.json({ tireSets, tireEvents, deletedTireSetIds, deletedTireEventIds, serverTime });
  });

  app.post('/api/tires', requireHouseholdAuth, async (req: AuthedRequest, res) => {
    const rawSets = Array.isArray(req.body?.tireSets) ? req.body.tireSets : [];
    const rawEvents = Array.isArray(req.body?.tireEvents) ? req.body.tireEvents : [];

    if (rawSets.length + rawEvents.length > 50) {
      res.status(400).json({ error: 'Batch limit exceeded (max 50 tire records per request).' });
      return;
    }

    const forceOverwrite = new Set(
      Array.isArray(req.body?.forceOverwriteIds)
        ? (req.body.forceOverwriteIds.filter(isValidId) as string[])
        : []
    );

    const householdId = req.household!.householdId;
    const now = new Date().toISOString();
    const syncedSetIds: string[] = [];
    const syncedEventIds: string[] = [];
    const updatedSetVersions: Record<string, number> = {};
    const updatedEventVersions: Record<string, number> = {};
    const conflicts: SyncConflict[] = [];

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

          const existing = existingIdx >= 0 ? store.tireSets[existingIdx] : null;
          const clientVersion = Math.max(1, Math.round(Number(s.version) || 1));
          if (existing && !existing.deletedAt && !forceOverwrite.has(s.id)) {
            const serverVersion = Math.max(1, Math.round(Number(existing.version) || 1));
            if (clientVersion < serverVersion) {
              conflicts.push({
                id: s.id,
                entityType: 'tireSet',
                localVersion: clientVersion,
                serverVersion,
                localRecord: s,
                serverRecord: stripDeletedFlag(existing),
              });
              continue;
            }
          }

          const nextVersion = existing
            ? Math.max(clientVersion, Math.round(Number(existing.version) || 1)) + 1
            : 1;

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
          const instOdoRaw =
            s.installedOdometer !== undefined &&
            s.installedOdometer !== null &&
            s.installedOdometer !== ''
              ? Number(s.installedOdometer)
              : NaN;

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
              Number.isFinite(rotRaw) && rotRaw >= 1000
                ? Math.min(100_000, Math.round(rotRaw))
                : 10000,
            ...(initTread !== undefined ? { initialTreadDepthMm: initTread } : {}),
            ...(typeof s.installedDate === 'string' && ISO_DATE_RE.test(s.installedDate.trim())
              ? { installedDate: s.installedDate.trim() }
              : {}),
            ...(typeof s.installedTime === 'string' && TIME_RE.test(s.installedTime.trim())
              ? { installedTime: s.installedTime.trim() }
              : {}),
            ...(Number.isFinite(instOdoRaw) && instOdoRaw >= 0
              ? { installedOdometer: Math.min(5_000_000, Math.round(instOdoRaw)) }
              : {}),
            status: VALID_TIRE_STATUSES.has(String(s.status)) ? String(s.status) : 'stored',
            notes: String(s.notes || '').trim().slice(0, 500),
            version: nextVersion,
            deletedAt: null,
            createdAt: typeof s.createdAt === 'string' && s.createdAt ? s.createdAt : now,
            updatedAt: typeof s.updatedAt === 'string' && s.updatedAt ? s.updatedAt : now,
          };

          if (existingIdx >= 0) {
            store.tireSets[existingIdx] = record;
          } else {
            store.tireSets.push(record);
          }
          syncedSetIds.push(s.id);
          updatedSetVersions[s.id] = nextVersion;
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

          const existing = existingIdx >= 0 ? store.tireEvents[existingIdx] : null;
          const clientVersion = Math.max(1, Math.round(Number(ev.version) || 1));
          if (existing && !existing.deletedAt && !forceOverwrite.has(ev.id)) {
            const serverVersion = Math.max(1, Math.round(Number(existing.version) || 1));
            if (clientVersion < serverVersion) {
              conflicts.push({
                id: ev.id,
                entityType: 'tireEvent',
                localVersion: clientVersion,
                serverVersion,
                localRecord: ev,
                serverRecord: stripDeletedFlag(existing),
              });
              continue;
            }
          }

          const nextVersion = existing
            ? Math.max(clientVersion, Math.round(Number(existing.version) || 1)) + 1
            : 1;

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
            version: nextVersion,
            deletedAt: null,
            createdAt: typeof ev.createdAt === 'string' && ev.createdAt ? ev.createdAt : now,
            updatedAt: typeof ev.updatedAt === 'string' && ev.updatedAt ? ev.updatedAt : now,
          };

          if (existingIdx >= 0) {
            store.tireEvents[existingIdx] = record;
          } else {
            store.tireEvents.push(record);
          }
          syncedEventIds.push(ev.id);
          updatedEventVersions[ev.id] = nextVersion;
        }

        await writeStore(store);
      });
      res
        .status(conflicts.length > 0 ? 409 : 200)
        .json({ syncedSetIds, syncedEventIds, updatedSetVersions, updatedEventVersions, conflicts });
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
    const now = new Date().toISOString();
    await withStoreLock(async () => {
      const store = await readStore();
      if (kind === 'set') {
        store.tireSets = store.tireSets.map((s) =>
          s.id === id && s.householdId === householdId
            ? { ...s, deletedAt: now, updatedAt: now, version: Number(s.version || 1) + 1 }
            : s
        );
        store.tireEvents = store.tireEvents.map((ev) =>
          ev.tireSetId === id && ev.householdId === householdId
            ? { ...ev, deletedAt: now, updatedAt: now, version: Number(ev.version || 1) + 1 }
            : ev
        );
        store.attachments = store.attachments.map((a) =>
          a.householdId === householdId && a.entityType === 'tire_set' && a.entityId === id
            ? { ...a, deletedAt: now }
            : a
        );
      } else {
        store.tireEvents = store.tireEvents.map((ev) =>
          ev.id === id && ev.householdId === householdId
            ? { ...ev, deletedAt: now, updatedAt: now, version: Number(ev.version || 1) + 1 }
            : ev
        );
      }
      await writeStore(store);
    });
    res.json({ deletedId: id, kind });
  });

  // --- Manufacturer Maintenance Plans ---
  const VALID_TRIGGER_MODES = new Set(['distance_only', 'time_only', 'whichever_first']);
  const normalizeTriggerMode = (
    raw: unknown,
    intervalKm?: number,
    intervalMonths?: number
  ): 'distance_only' | 'time_only' | 'whichever_first' => {
    if (typeof raw === 'string' && VALID_TRIGGER_MODES.has(raw)) {
      return raw as 'distance_only' | 'time_only' | 'whichever_first';
    }
    if (intervalMonths === undefined && intervalKm !== undefined) return 'distance_only';
    if (intervalKm === undefined && intervalMonths !== undefined) return 'time_only';
    return 'whichever_first';
  };

  app.get('/api/maintenance-plans', requireHouseholdAuth, async (req: AuthedRequest, res) => {
    const updatedAfterCheck = parseUpdatedAfterParam(
      typeof req.query.updatedAfter === 'string' ? req.query.updatedAfter : null
    );
    if (!updatedAfterCheck.valid) {
      res.status(400).json({ error: updatedAfterCheck.error });
      return;
    }
    const serverTime = new Date().toISOString();
    const store = await readStore();
    const householdId = req.household!.householdId;
    const rows = store.maintenancePlans.filter(
      (p) => p.householdId === householdId && matchesDeltaRow(p, updatedAfterCheck.value)
    );
    const records = rows
      .filter((p) => !p.deletedAt)
      .sort((a, b) => {
        const orderCmp = Number(a.sortOrder || 0) - Number(b.sortOrder || 0);
        if (orderCmp !== 0) return orderCmp;
        return String(a.title || '').localeCompare(String(b.title || ''));
      })
      .map((p) => {
        const clean = stripDeletedFlag(p);
        const km =
          typeof clean.intervalKm === 'number' && Number.isFinite(clean.intervalKm)
            ? clean.intervalKm
            : undefined;
        const mo =
          typeof clean.intervalMonths === 'number' && Number.isFinite(clean.intervalMonths)
            ? clean.intervalMonths
            : undefined;
        return {
          ...clean,
          triggerMode: normalizeTriggerMode(clean.triggerMode, km, mo),
        };
      });
    const deletedIds = rows.filter((p) => Boolean(p.deletedAt)).map((p) => String(p.id));
    res.json({ records, deletedIds, serverTime });
  });

  app.post('/api/maintenance-plans', requireHouseholdAuth, async (req: AuthedRequest, res) => {
    const rawRecords = req.body?.records;
    if (!Array.isArray(rawRecords)) {
      res.status(400).json({ error: 'Body must contain a records array.' });
      return;
    }
    if (rawRecords.length === 0) {
      res.json({ syncedIds: [], updatedVersions: {}, conflicts: [] });
      return;
    }
    if (rawRecords.length > 50) {
      res
        .status(400)
        .json({ error: 'Batch limit exceeded (max 50 maintenance plan items per request).' });
      return;
    }

    const forceOverwrite = new Set(
      Array.isArray(req.body?.forceOverwriteIds)
        ? (req.body.forceOverwriteIds.filter(isValidId) as string[])
        : []
    );

    const householdId = req.household!.householdId;
    const now = new Date().toISOString();
    const syncedIds: string[] = [];
    const updatedVersions: Record<string, number> = {};
    const conflicts: SyncConflict[] = [];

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

          const existing = existingIdx >= 0 ? store.maintenancePlans[existingIdx] : null;
          const clientVersion = Math.max(1, Math.round(Number(r.version) || 1));
          if (existing && !existing.deletedAt && !forceOverwrite.has(r.id)) {
            const serverVersion = Math.max(1, Math.round(Number(existing.version) || 1));
            if (clientVersion < serverVersion) {
              conflicts.push({
                id: r.id,
                entityType: 'maintenancePlan',
                localVersion: clientVersion,
                serverVersion,
                localRecord: r,
                serverRecord: stripDeletedFlag(existing),
              });
              continue;
            }
          }

          const nextVersion = existing
            ? Math.max(clientVersion, Math.round(Number(existing.version) || 1)) + 1
            : 1;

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
          const triggerMode = normalizeTriggerMode(r.triggerMode, intervalKm, intervalMonths);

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
            triggerMode,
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
            version: nextVersion,
            deletedAt: null,
            createdAt: typeof r.createdAt === 'string' && r.createdAt ? r.createdAt : now,
            updatedAt: typeof r.updatedAt === 'string' && r.updatedAt ? r.updatedAt : now,
          };

          if (existingIdx >= 0) {
            store.maintenancePlans[existingIdx] = record;
          } else {
            store.maintenancePlans.push(record);
          }
          syncedIds.push(r.id);
          updatedVersions[r.id] = nextVersion;
        }
        await writeStore(store);
      });
      res.status(conflicts.length > 0 ? 409 : 200).json({ syncedIds, updatedVersions, conflicts });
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
    const now = new Date().toISOString();
    await withStoreLock(async () => {
      const store = await readStore();
      store.maintenancePlans = store.maintenancePlans.map((p) =>
        p.id === id && p.householdId === householdId
          ? { ...p, deletedAt: now, updatedAt: now, version: Number(p.version || 1) + 1 }
          : p
      );
      await writeStore(store);
    });
    res.json({ deletedId: id });
  });

  // --- /api/issues ---
  app.get('/api/issues', requireHouseholdAuth, async (req: AuthedRequest, res) => {
    const updatedAfterCheck = parseUpdatedAfterParam(
      typeof req.query.updatedAfter === 'string' ? req.query.updatedAfter : null
    );
    if (!updatedAfterCheck.valid) {
      res.status(400).json({ error: updatedAfterCheck.error });
      return;
    }
    const serverTime = new Date().toISOString();
    const store = await readStore();
    const householdId = req.household!.householdId;
    const rows = store.vehicleIssues.filter(
      (iss) => iss.householdId === householdId && matchesDeltaRow(iss, updatedAfterCheck.value)
    );
    const records = rows
      .filter((iss) => !iss.deletedAt)
      .sort((a, b) => {
        const dateCmp = String(b.reportedDate || '').localeCompare(String(a.reportedDate || ''));
        if (dateCmp !== 0) return dateCmp;
        return String(b.createdAt || '').localeCompare(String(a.createdAt || ''));
      })
      .map(stripDeletedFlag);
    const deletedIds = rows.filter((iss) => Boolean(iss.deletedAt)).map((iss) => String(iss.id));
    res.json({ records, deletedIds, serverTime });
  });

  app.post('/api/issues', requireHouseholdAuth, async (req: AuthedRequest, res) => {
    const rawRecords = Array.isArray(req.body?.records) ? req.body.records : [];
    if (rawRecords.length === 0) {
      res.json({ syncedIds: [], updatedVersions: {}, conflicts: [] });
      return;
    }
    if (rawRecords.length > 50) {
      res.status(400).json({ error: 'Batch limit exceeded (max 50 issues per request).' });
      return;
    }

    const forceOverwrite = new Set(
      Array.isArray(req.body?.forceOverwriteIds)
        ? (req.body.forceOverwriteIds.filter(isValidId) as string[])
        : []
    );

    const householdId = req.household!.householdId;
    const now = new Date().toISOString();
    const syncedIds: string[] = [];
    const updatedVersions: Record<string, number> = {};
    const conflicts: SyncConflict[] = [];

    try {
      await withStoreLock(async () => {
        const store = await readStore();
        const householdVehicleIds = new Set(
          store.vehicles
            .filter((v) => v.householdId === householdId)
            .map((v) => String(v.id))
        );
        const householdTripIds = new Set(
          store.trips
            .filter((t) => t.householdId === householdId)
            .map((t) => String(t.id))
        );
        const householdExpenseIds = new Set(
          store.expenses
            .filter((e) => e.householdId === householdId)
            .map((e) => String(e.id))
        );

        for (const item of rawRecords as unknown[]) {
          if (!item || typeof item !== 'object') {
            throw new Error('Each issue must be an object.');
          }
          const r = item as Record<string, unknown>;
          if (!isValidId(r.id) || !isValidId(r.vehicleId)) {
            throw new Error('Each issue requires valid id and vehicleId.');
          }
          if (!householdVehicleIds.has(r.vehicleId)) {
            throw new Error('Referenced vehicle or trailer was not found in this household.');
          }
          const title = String(r.title || '').trim().slice(0, 140);
          if (!title) {
            throw new Error('Issue title is required.');
          }
          const reportedDate =
            typeof r.reportedDate === 'string' && ISO_DATE_RE.test(r.reportedDate.trim())
              ? r.reportedDate.trim()
              : null;
          if (!reportedDate) {
            throw new Error('Valid reportedDate (YYYY-MM-DD) is required.');
          }

          const existingIdx = store.vehicleIssues.findIndex((row) => row.id === r.id);
          if (existingIdx >= 0 && store.vehicleIssues[existingIdx].householdId !== householdId) {
            continue;
          }

          const existing = existingIdx >= 0 ? store.vehicleIssues[existingIdx] : null;
          const clientVersion = Math.max(1, Math.round(Number(r.version) || 1));
          if (existing && !existing.deletedAt && !forceOverwrite.has(r.id)) {
            const serverVersion = Math.max(1, Math.round(Number(existing.version) || 1));
            if (clientVersion < serverVersion) {
              conflicts.push({
                id: r.id,
                entityType: 'vehicleIssue',
                localVersion: clientVersion,
                serverVersion,
                localRecord: r,
                serverRecord: stripDeletedFlag(existing),
              });
              continue;
            }
          }

          const nextVersion = existing
            ? Math.max(clientVersion, Math.round(Number(existing.version) || 1)) + 1
            : 1;

          const status = VALID_ISSUE_STATUSES.has(String(r.status)) ? String(r.status) : 'open';
          const category = VALID_ISSUE_CATEGORIES.has(String(r.category))
            ? String(r.category)
            : 'mechanical';
          const severity = VALID_ISSUE_SEVERITIES.has(String(r.severity))
            ? String(r.severity)
            : 'medium';

          const repOdoRaw =
            r.reportedOdometer !== undefined &&
            r.reportedOdometer !== null &&
            r.reportedOdometer !== ''
              ? Number(r.reportedOdometer)
              : NaN;
          const reportedOdometer =
            Number.isFinite(repOdoRaw) && repOdoRaw >= 0
              ? Math.min(5_000_000, Math.round(repOdoRaw))
              : undefined;

          const resOdoRaw =
            r.resolvedOdometer !== undefined &&
            r.resolvedOdometer !== null &&
            r.resolvedOdometer !== ''
              ? Number(r.resolvedOdometer)
              : NaN;
          const resolvedOdometer =
            status === 'resolved' && Number.isFinite(resOdoRaw) && resOdoRaw >= 0
              ? Math.min(5_000_000, Math.round(resOdoRaw))
              : undefined;

          const tripId =
            isValidId(r.tripId) && householdTripIds.has(r.tripId) ? r.tripId : undefined;
          const resolvedExpenseId =
            status === 'resolved' &&
            isValidId(r.resolvedExpenseId) &&
            householdExpenseIds.has(r.resolvedExpenseId)
              ? r.resolvedExpenseId
              : undefined;
          const resolvedDate =
            status === 'resolved' &&
            typeof r.resolvedDate === 'string' &&
            ISO_DATE_RE.test(r.resolvedDate.trim())
              ? r.resolvedDate.trim()
              : undefined;

          const record: Record<string, unknown> = {
            id: r.id,
            householdId,
            vehicleId: r.vehicleId,
            ...(tripId ? { tripId } : {}),
            title,
            category,
            severity,
            status,
            reportedDate,
            ...(reportedOdometer !== undefined ? { reportedOdometer } : {}),
            symptoms: String(r.symptoms || '').trim().slice(0, 2000),
            troubleshootingNotes: String(r.troubleshootingNotes || '').trim().slice(0, 4000),
            ...(resolvedDate ? { resolvedDate } : {}),
            ...(resolvedOdometer !== undefined ? { resolvedOdometer } : {}),
            ...(resolvedExpenseId ? { resolvedExpenseId } : {}),
            reportedBy: String(r.reportedBy || 'Driver').trim().slice(0, 60) || 'Driver',
            version: nextVersion,
            deletedAt: null,
            createdAt: typeof r.createdAt === 'string' && r.createdAt ? r.createdAt : now,
            updatedAt: typeof r.updatedAt === 'string' && r.updatedAt ? r.updatedAt : now,
          };

          if (existingIdx >= 0) {
            store.vehicleIssues[existingIdx] = record;
          } else {
            store.vehicleIssues.push(record);
          }
          syncedIds.push(r.id);
          updatedVersions[r.id] = nextVersion;
        }
        await writeStore(store);
      });
      res.status(conflicts.length > 0 ? 409 : 200).json({ syncedIds, updatedVersions, conflicts });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Issue upsert failed.',
      });
    }
  });

  app.delete('/api/issues', requireHouseholdAuth, async (req: AuthedRequest, res) => {
    const id = String(req.query.id || req.body?.id || '');
    if (!isValidId(id)) {
      res.status(400).json({ error: 'Valid issue id is required.' });
      return;
    }
    const householdId = req.household!.householdId;
    const now = new Date().toISOString();
    await withStoreLock(async () => {
      const store = await readStore();
      store.vehicleIssues = store.vehicleIssues.map((iss) =>
        iss.id === id && iss.householdId === householdId
          ? { ...iss, deletedAt: now, updatedAt: now, version: Number(iss.version || 1) + 1 }
          : iss
      );
      store.attachments = store.attachments.map((a) =>
        a.householdId === householdId && a.entityType === 'issue' && a.entityId === id
          ? { ...a, deletedAt: now }
          : a
      );
      await writeStore(store);
    });
    res.json({ deletedId: id });
  });

  // --- /api/checklists (Templates & Inspection Runs) ---
  app.get('/api/checklists', requireHouseholdAuth, async (req: AuthedRequest, res) => {
    const updatedAfterCheck = parseUpdatedAfterParam(
      typeof req.query.updatedAfter === 'string' ? req.query.updatedAfter : null
    );
    if (!updatedAfterCheck.valid) {
      res.status(400).json({ error: updatedAfterCheck.error });
      return;
    }
    const serverTime = new Date().toISOString();
    const store = await readStore();
    const householdId = req.household!.householdId;
    const tplRows = store.checklistTemplates.filter(
      (t) => t.householdId === householdId && matchesDeltaRow(t, updatedAfterCheck.value)
    );
    const runRows = store.checklistRuns.filter(
      (r) => r.householdId === householdId && matchesDeltaRow(r, updatedAfterCheck.value)
    );

    const templates = tplRows
      .filter((t) => !t.deletedAt)
      .sort((a, b) => String(a.title || '').localeCompare(String(b.title || '')))
      .map(stripDeletedFlag);
    const deletedTemplateIds = tplRows.filter((t) => Boolean(t.deletedAt)).map((t) => String(t.id));

    const runs = runRows
      .filter((r) => !r.deletedAt)
      .sort((a, b) => {
        const dCmp = String(b.startedDate || '').localeCompare(String(a.startedDate || ''));
        return dCmp !== 0
          ? dCmp
          : String(b.createdAt || '').localeCompare(String(a.createdAt || ''));
      })
      .map(stripDeletedFlag);
    const deletedRunIds = runRows.filter((r) => Boolean(r.deletedAt)).map((r) => String(r.id));

    res.json({ templates, runs, deletedTemplateIds, deletedRunIds, serverTime });
  });

  app.post('/api/checklists', requireHouseholdAuth, async (req: AuthedRequest, res) => {
    const rawTemplates = Array.isArray(req.body?.templates) ? req.body.templates : [];
    const rawRuns = Array.isArray(req.body?.runs) ? req.body.runs : [];
    if (rawTemplates.length + rawRuns.length > 60) {
      res.status(400).json({ error: 'Batch limit exceeded (max 60 checklist records per request).' });
      return;
    }

    const forceOverwrite = new Set(
      Array.isArray(req.body?.forceOverwriteIds)
        ? (req.body.forceOverwriteIds.filter(isValidId) as string[])
        : []
    );

    const householdId = req.household!.householdId;
    const now = new Date().toISOString();
    const syncedTemplateIds: string[] = [];
    const syncedRunIds: string[] = [];
    const updatedTemplateVersions: Record<string, number> = {};
    const updatedRunVersions: Record<string, number> = {};
    const conflicts: SyncConflict[] = [];

    try {
      await withStoreLock(async () => {
        const store = await readStore();

        const householdVehicleIds = new Set(
          store.vehicles
            .filter((v) => v.householdId === householdId)
            .map((v) => String(v.id))
        );
        const householdTemplateIds = new Set(
          store.checklistTemplates
            .filter((tpl) => tpl.householdId === householdId)
            .map((tpl) => String(tpl.id))
        );

        for (const item of rawTemplates as unknown[]) {
          if (!item || typeof item !== 'object') throw new Error('Invalid checklist template.');
          const t = item as Record<string, unknown>;
          if (!isValidId(t.id)) throw new Error('Each checklist template requires a valid id.');
          const title = String(t.title || '').trim().slice(0, 120);
          if (!title) throw new Error('Checklist template title is required.');

          const existingIdx = store.checklistTemplates.findIndex((row) => row.id === t.id);
          if (
            existingIdx >= 0 &&
            store.checklistTemplates[existingIdx].householdId !== householdId
          ) {
            continue;
          }

          const existing = existingIdx >= 0 ? store.checklistTemplates[existingIdx] : null;
          const clientVersion = Math.max(1, Math.round(Number(t.version) || 1));
          if (existing && !existing.deletedAt && !forceOverwrite.has(t.id)) {
            const serverVersion = Math.max(1, Math.round(Number(existing.version) || 1));
            if (clientVersion < serverVersion) {
              conflicts.push({
                id: t.id,
                entityType: 'checklistTemplate',
                localVersion: clientVersion,
                serverVersion,
                localRecord: t,
                serverRecord: stripDeletedFlag(existing),
              });
              continue;
            }
          }

          const nextVersion = existing
            ? Math.max(clientVersion, Math.round(Number(existing.version) || 1)) + 1
            : 1;

          const intervalMonths = parseOptionalIntRange(t.intervalMonths, 1, 120);
          const intervalKm = parseOptionalIntRange(t.intervalKm, 100, 1_000_000);
          const dueMonth = parseOptionalIntRange(t.dueMonth, 1, 12);
          const resolvedVehicleId =
            isValidId(t.vehicleId) && householdVehicleIds.has(String(t.vehicleId))
              ? String(t.vehicleId)
              : undefined;

          const record: Record<string, unknown> = {
            id: t.id,
            householdId,
            ...(resolvedVehicleId ? { vehicleId: resolvedVehicleId } : {}),
            title,
            category: VALID_CHECKLIST_CATEGORIES.has(String(t.category))
              ? String(t.category)
              : 'seasonal',
            assetScope: VALID_CHECKLIST_SCOPES.has(String(t.assetScope))
              ? String(t.assetScope)
              : 'all',
            ...(intervalMonths !== undefined ? { intervalMonths } : {}),
            ...(intervalKm !== undefined ? { intervalKm } : {}),
            ...(dueMonth !== undefined ? { dueMonth } : {}),
            itemsJson: sanitizeChecklistItemsJson(t.itemsJson),
            isPreset: t.isPreset === true || t.isPreset === 1,
            version: nextVersion,
            deletedAt: null,
            createdAt: typeof t.createdAt === 'string' && t.createdAt ? t.createdAt : now,
            updatedAt: typeof t.updatedAt === 'string' && t.updatedAt ? t.updatedAt : now,
          };

          if (existingIdx >= 0) store.checklistTemplates[existingIdx] = record;
          else store.checklistTemplates.push(record);
          householdTemplateIds.add(String(t.id));
          syncedTemplateIds.push(t.id);
          updatedTemplateVersions[t.id] = nextVersion;
        }

        for (const item of rawRuns as unknown[]) {
          if (!item || typeof item !== 'object') throw new Error('Invalid checklist run.');
          const r = item as Record<string, unknown>;
          if (!isValidId(r.id) || !isValidId(r.templateId) || !isValidId(r.vehicleId)) {
            throw new Error('Each checklist run requires valid id, templateId, and vehicleId.');
          }
          if (!householdVehicleIds.has(String(r.vehicleId))) {
            throw new Error(
              `Checklist run ${r.id} references vehicle ${r.vehicleId}, which was not found in this household.`
            );
          }
          if (!householdTemplateIds.has(String(r.templateId))) {
            throw new Error(
              `Checklist run ${r.id} references template ${r.templateId}, which was not found in this household.`
            );
          }
          const title = String(r.title || '').trim().slice(0, 120);
          if (!title) throw new Error('Checklist run title is required.');
          const startedDate = String(r.startedDate || '').trim();
          if (!ISO_DATE_RE.test(startedDate)) {
            throw new Error(`Invalid YYYY-MM-DD startedDate on run ${r.id}.`);
          }

          const existingIdx = store.checklistRuns.findIndex((row) => row.id === r.id);
          if (existingIdx >= 0 && store.checklistRuns[existingIdx].householdId !== householdId) {
            continue;
          }

          const existing = existingIdx >= 0 ? store.checklistRuns[existingIdx] : null;
          const clientVersion = Math.max(1, Math.round(Number(r.version) || 1));
          if (existing && !existing.deletedAt && !forceOverwrite.has(r.id)) {
            const serverVersion = Math.max(1, Math.round(Number(existing.version) || 1));
            if (clientVersion < serverVersion) {
              conflicts.push({
                id: r.id,
                entityType: 'checklistRun',
                localVersion: clientVersion,
                serverVersion,
                localRecord: r,
                serverRecord: stripDeletedFlag(existing),
              });
              continue;
            }
          }

          const nextVersion = existing
            ? Math.max(clientVersion, Math.round(Number(existing.version) || 1)) + 1
            : 1;

          const status = VALID_CHECKLIST_RUN_STATUSES.has(String(r.status))
            ? String(r.status)
            : 'in_progress';
          const completedDate =
            status === 'completed'
              ? typeof r.completedDate === 'string' && ISO_DATE_RE.test(r.completedDate.trim())
                ? r.completedDate.trim()
                : startedDate
              : undefined;
          const odometer = parseOptionalIntRange(r.odometer, 0, 10_000_000);

          const record: Record<string, unknown> = {
            id: r.id,
            householdId,
            templateId: r.templateId,
            vehicleId: r.vehicleId,
            title,
            status,
            startedDate,
            ...(completedDate ? { completedDate } : {}),
            ...(odometer !== undefined ? { odometer } : {}),
            resultsJson: sanitizeChecklistResultsJson(r.resultsJson),
            notes: String(r.notes || '').trim().slice(0, 4000),
            completedBy: String(r.completedBy || 'Driver').trim().slice(0, 80) || 'Driver',
            version: nextVersion,
            deletedAt: null,
            createdAt: typeof r.createdAt === 'string' && r.createdAt ? r.createdAt : now,
            updatedAt: typeof r.updatedAt === 'string' && r.updatedAt ? r.updatedAt : now,
          };

          if (existingIdx >= 0) store.checklistRuns[existingIdx] = record;
          else store.checklistRuns.push(record);
          syncedRunIds.push(r.id);
          updatedRunVersions[r.id] = nextVersion;
        }

        await writeStore(store);
      });

      res.status(conflicts.length > 0 ? 409 : 200).json({
        syncedTemplateIds,
        syncedRunIds,
        updatedTemplateVersions,
        updatedRunVersions,
        conflicts,
      });
    } catch (err) {
      res
        .status(400)
        .json({ error: err instanceof Error ? err.message : 'Checklist upsert failed.' });
    }
  });

  app.delete('/api/checklists', requireHouseholdAuth, async (req: AuthedRequest, res) => {
    const kind = String(req.query.kind || req.body?.kind || '');
    const id = String(req.query.id || req.body?.id || '');
    if (!isValidId(id) || (kind !== 'template' && kind !== 'run')) {
      res.status(400).json({ error: 'Valid kind (template|run) and id are required.' });
      return;
    }
    const householdId = req.household!.householdId;
    const now = new Date().toISOString();

    await withStoreLock(async () => {
      const store = await readStore();
      if (kind === 'template') {
        const affectedRunIds = new Set(
          store.checklistRuns
            .filter((r) => r.templateId === id && r.householdId === householdId && !r.deletedAt)
            .map((r) => String(r.id))
        );
        store.checklistTemplates = store.checklistTemplates.map((t) =>
          t.id === id && t.householdId === householdId
            ? { ...t, deletedAt: now, updatedAt: now, version: Number(t.version || 1) + 1 }
            : t
        );
        store.checklistRuns = store.checklistRuns.map((r) =>
          r.templateId === id && r.householdId === householdId && !r.deletedAt
            ? { ...r, deletedAt: now, updatedAt: now, version: Number(r.version || 1) + 1 }
            : r
        );
        if (affectedRunIds.size > 0) {
          store.attachments = store.attachments.map((a) =>
            a.householdId === householdId &&
            a.entityType === 'checklist_run' &&
            affectedRunIds.has(String(a.entityId))
              ? { ...a, deletedAt: now }
              : a
          );
        }
      } else {
        store.checklistRuns = store.checklistRuns.map((r) =>
          r.id === id && r.householdId === householdId
            ? { ...r, deletedAt: now, updatedAt: now, version: Number(r.version || 1) + 1 }
            : r
        );
        store.attachments = store.attachments.map((a) =>
          a.householdId === householdId && a.entityType === 'checklist_run' && a.entityId === id
            ? { ...a, deletedAt: now }
            : a
        );
      }
      await writeStore(store);
    });

    res.json({ deletedKind: kind, deletedId: id });
  });

  const rejectOversizedUpload =
    (maxBytes: number, message: string) => (req: Request, res: Response, next: NextFunction) => {
      const contentLengthHeader = req.header('Content-Length');
      if (contentLengthHeader) {
        const contentLength = Number(contentLengthHeader);
        if (Number.isFinite(contentLength) && contentLength > maxBytes + MULTIPART_OVERHEAD_BYTES) {
          res.status(413).json({ error: message });
          return;
        }
      }
      next();
    };

  // --- /api/receipts (Polymorphic R2 Attachments CRUD) ---
  app.post(
    '/api/receipts',
    requireHouseholdAuth,
    rejectOversizedUpload(
      MAX_VIDEO_BYTES,
      'Uploaded payload exceeds the maximum allowed file size.'
    ),
    upload.single('file'),
    async (req: AuthedRequest, res) => {
      const file = req.file;
      const entityType = String(req.body?.entityType || 'expense').trim();
      const entityId = String(req.body?.entityId || req.body?.expenseId || '').trim();
      const rawDate = String(req.body?.date || '');
      const rawAttachmentId = req.body?.attachmentId;

      if (!file) {
        res.status(400).json({ error: 'Attachment file is required.' });
        return;
      }
      if (!VALID_ATTACHMENT_ENTITIES.has(entityType)) {
        res.status(400).json({
          error:
            'entityType must be one of expense, vehicle, trip, tire_set, issue, or checklist_run.',
        });
        return;
      }
      if (!isValidId(entityId)) {
        res.status(400).json({ error: 'Valid entityId is required.' });
        return;
      }

      if (file.size === 0) {
        res.status(400).json({ error: 'Uploaded file cannot be empty.' });
        return;
      }

      const validation = validateUploadFile(file.mimetype, file.buffer.subarray(0, 16), {
        allowVideo: entityType === 'issue',
      });
      if (!validation.valid) {
        res.status(415).json({ error: validation.error });
        return;
      }

      const maxAllowedBytes = validation.isVideo ? MAX_VIDEO_BYTES : MAX_RECEIPT_BYTES;
      if (file.size > maxAllowedBytes) {
        res.status(413).json({
          error: validation.isVideo
            ? 'Video attachment exceeds the 25 MB maximum limit.'
            : 'Receipt or photo attachment exceeds the 10 MB maximum limit.',
        });
        return;
      }

      const householdId = req.household!.householdId;
      const storeCheck = await readStore();
      const parentCollection =
        entityType === 'expense'
          ? storeCheck.expenses
          : entityType === 'vehicle'
          ? storeCheck.vehicles
          : entityType === 'trip'
          ? storeCheck.trips
          : entityType === 'issue'
          ? storeCheck.vehicleIssues
          : entityType === 'checklist_run'
          ? storeCheck.checklistRuns
          : storeCheck.tireSets;
      const parentExists = parentCollection.some(
        (row) => row.id === entityId && row.householdId === householdId && !row.deletedAt
      );
      if (!parentExists) {
        res
          .status(404)
          .json({ error: 'Parent record not found in this household. Sync the record first.' });
        return;
      }

      const attachmentId = isValidId(rawAttachmentId) ? rawAttachmentId : crypto.randomUUID();
      const yearMatch = rawDate.match(/^(\d{4})-\d{2}-\d{2}$/);
      const year = yearMatch ? yearMatch[1] : String(new Date().getFullYear());
      const r2Key = `receipts/${householdId}/${year}/${entityId}/${attachmentId}.${validation.ext}`;
      const normalizedMime = validation.normalizedMime;
      const safeFileName = sanitizeFilename(file.originalname, validation.ext);
      const now = new Date().toISOString();

      const targetPath = resolveReceiptFilePath(r2Key, householdId);
      if (!targetPath) {
        res.status(400).json({ error: 'Invalid attachment path.' });
        return;
      }

      await fs.mkdir(path.dirname(targetPath), { recursive: true });
      await fs.writeFile(targetPath, file.buffer);

      const attachment: Record<string, unknown> = {
        id: attachmentId,
        householdId,
        entityType,
        entityId,
        r2Key,
        fileName: safeFileName,
        mimeType: normalizedMime,
        byteSize: file.size,
        deletedAt: null,
        r2PurgedAt: null,
        createdAt: now,
      };

      await withStoreLock(async () => {
        const store = await readStore();
        const existingIdx = store.attachments.findIndex((a) => a.id === attachmentId);
        if (existingIdx >= 0) {
          store.attachments[existingIdx] = attachment;
        } else {
          store.attachments.push(attachment);
        }
        await writeStore(store);
      });

      res.json({
        attachment: stripDeletedFlag(attachment),
        receiptKey: r2Key,
        receiptMimeType: normalizedMime,
      });
    }
  );

  app.get('/api/receipts', requireHouseholdAuth, async (req: AuthedRequest, res) => {
    const householdId = req.household!.householdId;
    const store = await readStore();

    if (String(req.query.list || '') === '1') {
      const updatedAfterCheck = parseUpdatedAfterParam(
        typeof req.query.updatedAfter === 'string' ? req.query.updatedAfter : null
      );
      if (!updatedAfterCheck.valid) {
        res.status(400).json({ error: updatedAfterCheck.error });
        return;
      }
      const serverTime = new Date().toISOString();
      const entityType = String(req.query.entityType || '');
      const entityId = String(req.query.entityId || '');
      const rows = store.attachments.filter((a) => {
        if (a.householdId !== householdId) return false;
        if (entityType && VALID_ATTACHMENT_ENTITIES.has(entityType) && a.entityType !== entityType) {
          return false;
        }
        if (entityId && isValidId(entityId) && a.entityId !== entityId) return false;
        return matchesDeltaRow(a, updatedAfterCheck.value);
      });
      const records = rows
        .filter((a) => !a.deletedAt)
        .sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')))
        .map(stripDeletedFlag);
      const deletedIds = rows.filter((a) => Boolean(a.deletedAt)).map((a) => String(a.id));
      res.json({ records, deletedIds, serverTime });
      return;
    }

    const attachmentId = String(req.query.attachmentId || '');
    const expenseId = String(req.query.expenseId || '');

    let row: Record<string, unknown> | undefined;
    if (isValidId(attachmentId)) {
      row = store.attachments.find(
        (a) => a.id === attachmentId && a.householdId === householdId && !a.deletedAt
      );
    } else if (isValidId(expenseId)) {
      row = store.attachments
        .filter(
          (a) =>
            a.entityType === 'expense' &&
            a.entityId === expenseId &&
            a.householdId === householdId &&
            !a.deletedAt
        )
        .sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')))[0];
    } else {
      res
        .status(400)
        .json({ error: 'Valid attachmentId, expenseId, or list=1 query parameter is required.' });
      return;
    }

    // Legacy fallback: check old expense.receiptKey if no attachment row yet
    let fileKey = typeof row?.r2Key === 'string' ? row.r2Key : '';
    let contentType = typeof row?.mimeType === 'string' ? row.mimeType : '';
    if (!fileKey && isValidId(expenseId)) {
      const exp = store.expenses.find((e) => e.id === expenseId && e.householdId === householdId);
      if (exp && typeof exp.receiptKey === 'string') {
        fileKey = exp.receiptKey;
        contentType =
          typeof exp.receiptMimeType === 'string' ? exp.receiptMimeType : 'application/octet-stream';
      }
    }

    if (!fileKey) {
      res.status(404).json({ error: 'Attachment not found for this household.' });
      return;
    }

    const targetPath = resolveReceiptFilePath(fileKey, householdId);
    if (!targetPath) {
      res.status(404).json({ error: 'Attachment not found for this household.' });
      return;
    }

    try {
      const bytes = await fs.readFile(targetPath);
      const safeName = sanitizeFilename(
        typeof row?.fileName === 'string' ? row.fileName : path.basename(targetPath),
        'bin'
      );
      const resolvedMime = contentType || 'application/octet-stream';
      res.setHeader('Content-Type', resolvedMime);
      res.setHeader('Content-Disposition', buildContentDisposition(resolvedMime, safeName));
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Cache-Control', 'private, max-age=300');
      res.send(bytes);
    } catch {
      res.status(404).json({ error: 'Attachment file missing from local storage.' });
    }
  });

  app.delete('/api/receipts', requireHouseholdAuth, async (req: AuthedRequest, res) => {
    const id = String(req.query.id || req.body?.id || '');
    if (!isValidId(id)) {
      res.status(400).json({ error: 'Valid attachment id is required.' });
      return;
    }
    const householdId = req.household!.householdId;
    const now = new Date().toISOString();
    let purgedAt: string | null = null;
    await withStoreLock(async () => {
      const store = await readStore();
      const target = store.attachments.find((a) => a.id === id && a.householdId === householdId);
      if (target && typeof target.r2Key === 'string') {
        const filePath = resolveReceiptFilePath(target.r2Key, householdId);
        if (filePath) {
          try {
            await fs.unlink(filePath);
            purgedAt = now;
          } catch {
            // File already removed or missing
          }
        }
      }
      store.attachments = store.attachments.map((a) =>
        a.id === id && a.householdId === householdId
          ? { ...a, deletedAt: now, r2PurgedAt: purgedAt || a.r2PurgedAt || null }
          : a
      );
      await writeStore(store);
    });
    res.json({ deletedId: id, r2Purged: Boolean(purgedAt) });
  });

  // --- /api/scan-receipt ---
  app.post(
    '/api/scan-receipt',
    requireHouseholdAuth,
    rejectOversizedUpload(
      MAX_SCAN_BYTES,
      'Receipt file exceeds the 8 MB maximum limit for AI scanning.'
    ),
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

      if (file.size === 0) {
        res.status(400).json({ error: 'Receipt file cannot be empty.' });
        return;
      }
      if (file.size > MAX_SCAN_BYTES) {
        res.status(413).json({
          error: 'Receipt file exceeds the 8 MB maximum limit for AI scanning.',
        });
        return;
      }

      const validation = validateUploadFile(file.mimetype, file.buffer.subarray(0, 16), {
        allowVideo: false,
      });
      if (!validation.valid) {
        res.status(415).json({ error: validation.error });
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
          model: GEMINI_RECEIPT_MODEL,
          contents: {
            parts: [
              {
                inlineData: {
                  mimeType: validation.normalizedMime,
                  data: file.buffer.toString('base64'),
                },
              },
              {
                text: RECEIPT_EXTRACTION_PROMPT,
              },
            ],
          },
          config: {
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                date: { type: Type.STRING, nullable: true },
                time: { type: Type.STRING, nullable: true },
                type: {
                  type: Type.STRING,
                  enum: ['fuel', 'maintenance', 'insurance', 'operating'],
                },
                subCategory: { type: Type.STRING, nullable: true },
                odometer: { type: Type.NUMBER, nullable: true },
                entryCurrency: { type: Type.STRING, enum: ['CAD', 'USD'], nullable: true },
                currency: { type: Type.STRING, enum: ['CAD', 'USD'], nullable: true },
                originalTotalCost: { type: Type.NUMBER, nullable: true },
                totalCost: { type: Type.NUMBER, nullable: true },
                originalVolume: { type: Type.NUMBER, nullable: true },
                originalVolumeUnit: { type: Type.STRING, enum: ['L', 'gal'], nullable: true },
                pricePerUnit: { type: Type.NUMBER, nullable: true },
                litres: { type: Type.NUMBER, nullable: true },
                pricePerLitre: { type: Type.NUMBER, nullable: true },
                pumpDiscountPerLitre: { type: Type.NUMBER, nullable: true },
                totalCostIncludesDiscount: { type: Type.BOOLEAN, nullable: true },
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
                lineItems: {
                  type: Type.ARRAY,
                  nullable: true,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      label: { type: Type.STRING },
                      amount: { type: Type.NUMBER },
                      subCategory: { type: Type.STRING, nullable: true },
                    },
                    required: ['label', 'amount'],
                  },
                },
                needsReview: { type: Type.BOOLEAN, nullable: true },
                warnings: {
                  type: Type.ARRAY,
                  items: { type: Type.STRING },
                  nullable: true,
                },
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
        const parsed = JSON.parse(rawText);
        const extracted = normalizeAndValidateScannedReceipt(parsed);
        res.json({ extracted });
      } catch (err) {
        res.status(502).json({
          error: err instanceof Error ? err.message : 'Receipt scanning failed.',
        });
      }
    }
  );

  // Return JSON 404 for unknown /api/* routes instead of falling through to SPA HTML
  app.all('/api/*', (req: Request, res: Response) => {
    res.status(404).json({
      error: `API endpoint not found: ${req.path}`,
      code: 'NOT_FOUND',
      endpoint: req.path,
    });
  });

  // Structured JSON error handler for Multer limits, malformed JSON bodies, and /api/* errors
  app.use((err: unknown, req: Request, res: Response, next: NextFunction) => {
    if (res.headersSent) {
      next(err);
      return;
    }
    if (err && typeof err === 'object' && 'code' in err && err.code === 'LIMIT_FILE_SIZE') {
      res.status(413).json({
        error: 'File exceeds the maximum upload limit (15 MB for photos/PDFs, 25 MB for videos).',
        code: 'FILE_TOO_LARGE',
        endpoint: req.path,
      });
      return;
    }
    if (
      err instanceof SyntaxError &&
      'status' in err &&
      (err as { status?: number }).status === 400 &&
      'body' in err
    ) {
      res.status(400).json({
        error: 'Invalid or malformed JSON request body.',
        code: 'INVALID_JSON',
        endpoint: req.path,
      });
      return;
    }
    if (req.path.startsWith('/api/')) {
      console.error(`[RigStats API Error] ${req.method} ${req.path}`, err);
      res.status(500).json({
        error: 'An unexpected server error occurred. Please try again.',
        code: 'INTERNAL_ERROR',
        endpoint: req.path,
      });
      return;
    }
    next(err);
  });

  const httpServer = http.createServer(app);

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
