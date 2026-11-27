import {
  collection,
  deleteDoc,
  deleteField,
  doc,
  getDoc,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
  type Unsubscribe,
} from 'firebase/firestore';
import { auth, db } from '../firebase';
import {
  createDefaultDemoVehicles,
  createDemoExpenses,
  createDemoTrips,
  DEFAULT_VEHICLES_BLUEPRINT,
} from '../data/demoSeed';
import type {
  Expense,
  ExpenseDraft,
  Garage,
  Trip,
  TripDraft,
  Vehicle,
  VehicleDraft,
} from '../types';

export const SHARED_GARAGE_ID = 'household-main';
const DEMO_VEHICLES_KEY = 'rigstats_demo_vehicles_v1';
const DEMO_EXPENSES_KEY = 'rigstats_demo_expenses_v1';
const DEMO_TRIPS_KEY = 'rigstats_demo_trips_v1';
const DEMO_CLEARED_KEY = 'rigstats_demo_cleared_v1';

// --- Structured Firestore Error Handling ---
export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth?.currentUser?.uid,
      email: auth?.currentUser?.email,
      emailVerified: auth?.currentUser?.emailVerified,
      isAnonymous: auth?.currentUser?.isAnonymous,
      tenantId: auth?.currentUser?.tenantId,
      providerInfo:
        auth?.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

// --- Helpers ---
function generateSafeId(prefix: string): string {
  const rand =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().replace(/-/g, '').slice(0, 14)
      : Math.random().toString(36).slice(2, 14);
  return `${prefix}-${Date.now().toString(36)}-${rand}`;
}

function timestampToIso(value: unknown): string {
  if (value instanceof Timestamp) {
    return value.toDate().toISOString();
  }
  if (typeof value === 'string') return value;
  return new Date().toISOString();
}

function clampString(val: string | undefined, maxLen: number, fallback = ''): string {
  const trimmed = (val ?? fallback).trim();
  return trimmed.slice(0, maxLen);
}

function clampNumber(val: number | undefined, min: number, max: number, fallback = 0): number {
  if (typeof val !== 'number' || !Number.isFinite(val)) return fallback;
  return Math.min(max, Math.max(min, val));
}

function normalizeHexColor(color: string | undefined): string {
  if (color && /^#[0-9A-Fa-f]{6}$/.test(color)) return color;
  return '#87968D';
}

function normalizeTime(val: string | undefined): string | undefined {
  if (!val) return undefined;
  const trimmed = val.trim();
  if (/^([01][0-9]|2[0-3]):[0-5][0-9]$/.test(trimmed)) return trimmed;
  return undefined;
}

export function normalizeEmail(val: string | undefined): string | undefined {
  if (!val) return undefined;
  const trimmed = val.trim().toLowerCase().slice(0, 160);
  if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed)) return trimmed;
  return undefined;
}

function normalizeDateOptional(val: string | undefined): string | undefined {
  if (!val) return undefined;
  const trimmed = val.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return trimmed;
  return undefined;
}

function normalizeCurrency(val: string | undefined): 'CAD' | 'USD' | undefined {
  if (val === 'CAD' || val === 'USD') return val;
  return undefined;
}

function sanitizeExpensePayload(
  draft: ExpenseDraft,
  garage: Garage,
  uid: string
): Record<string, unknown> {
  const safeDate = /^\d{4}-\d{2}-\d{2}$/.test(draft.date)
    ? draft.date
    : new Date().toISOString().slice(0, 10);

  const payload: Record<string, unknown> = {
    garageId: garage.id,
    ownerId: garage.ownerId,
    memberUids: garage.memberUids.slice(0, 10),
    vehicleId: clampString(draft.vehicleId, 128),
    date: safeDate,
    type: draft.type,
    odometer: clampNumber(draft.odometer, 0, 5_000_000, 0),
    totalCost: Number(clampNumber(draft.totalCost, 0, 500_000, 0).toFixed(2)),
    vendor: clampString(draft.vendor, 120),
    notes: clampString(draft.notes, 500),
    submittedBy: clampString(draft.submittedBy, 80, 'Driver') || 'Driver',
    submittedByUid: uid,
  };

  const safeTime = normalizeTime(draft.time);
  if (safeTime) payload.time = safeTime;

  const safeCurrency = normalizeCurrency(draft.currency);
  if (safeCurrency) payload.currency = safeCurrency;

  const safeBrand = clampString(draft.brand, 60);
  if (safeBrand) payload.brand = safeBrand;

  const hasValidLat =
    typeof draft.latitude === 'number' &&
    Number.isFinite(draft.latitude) &&
    draft.latitude >= -90 &&
    draft.latitude <= 90;
  const hasValidLng =
    typeof draft.longitude === 'number' &&
    Number.isFinite(draft.longitude) &&
    draft.longitude >= -180 &&
    draft.longitude <= 180;
  if (hasValidLat && hasValidLng) {
    payload.latitude = Number(draft.latitude!.toFixed(6));
    payload.longitude = Number(draft.longitude!.toFixed(6));
  }

  if (draft.type === 'fuel') {
    if (typeof draft.litres === 'number' && Number.isFinite(draft.litres) && draft.litres >= 0) {
      payload.litres = Number(clampNumber(draft.litres, 0, 2000, 0).toFixed(3));
    }
    if (
      typeof draft.pricePerLitre === 'number' &&
      Number.isFinite(draft.pricePerLitre) &&
      draft.pricePerLitre >= 0
    ) {
      payload.pricePerLitre = Number(clampNumber(draft.pricePerLitre, 0, 50, 0).toFixed(4));
    }
    payload.isFullTank = draft.isFullTank !== false;
    payload.fuelGrade = draft.fuelGrade || 'Regular';
    payload.towing = Boolean(draft.towing);
  } else {
    if (draft.subCategory && draft.subCategory.trim()) {
      payload.subCategory = clampString(draft.subCategory, 60);
    }
    if (
      (draft.type === 'insurance' || draft.type === 'operating') &&
      typeof draft.coverageMonths === 'number' &&
      Number.isFinite(draft.coverageMonths) &&
      draft.coverageMonths >= 1
    ) {
      payload.coverageMonths = Math.round(clampNumber(draft.coverageMonths, 1, 60, 1));
    }
  }

  if ((draft.type === 'fuel' || draft.type === 'operating') && draft.tripId?.trim()) {
    const safeTripId = clampString(draft.tripId, 128);
    if (/^[a-zA-Z0-9_-]+$/.test(safeTripId)) {
      payload.tripId = safeTripId;
    }
  }

  return payload;
}

function normalizeTripCategory(val: string | undefined): Trip['category'] {
  if (val === 'road_trip' || val === 'business' || val === 'towing' || val === 'personal') {
    return val;
  }
  return 'road_trip';
}

function normalizeTripStatus(val: string | undefined): Trip['status'] {
  return val === 'completed' ? 'completed' : 'active';
}

function sanitizeTripPayload(draft: TripDraft, garage: Garage): Record<string, unknown> {
  const safeStartDate = /^\d{4}-\d{2}-\d{2}$/.test(draft.startDate)
    ? draft.startDate
    : new Date().toISOString().slice(0, 10);

  const payload: Record<string, unknown> = {
    garageId: garage.id,
    ownerId: garage.ownerId,
    memberUids: garage.memberUids.slice(0, 10),
    vehicleId: clampString(draft.vehicleId, 128),
    name: clampString(draft.name, 80, 'Untitled Trip') || 'Untitled Trip',
    category: normalizeTripCategory(draft.category),
    status: normalizeTripStatus(draft.status),
    startDate: safeStartDate,
    notes: clampString(draft.notes, 500),
  };

  const safeEndDate = normalizeDateOptional(draft.endDate);
  if (safeEndDate && safeEndDate >= safeStartDate) {
    payload.endDate = safeEndDate;
  }

  let safeStartOdo: number | undefined;
  if (
    typeof draft.startOdometer === 'number' &&
    Number.isFinite(draft.startOdometer) &&
    draft.startOdometer >= 0
  ) {
    safeStartOdo = Math.round(clampNumber(draft.startOdometer, 0, 5_000_000, 0));
    payload.startOdometer = safeStartOdo;
  }

  if (
    typeof draft.endOdometer === 'number' &&
    Number.isFinite(draft.endOdometer) &&
    draft.endOdometer >= 0
  ) {
    const safeEndOdo = Math.round(clampNumber(draft.endOdometer, 0, 5_000_000, 0));
    if (safeStartOdo === undefined || safeEndOdo >= safeStartOdo) {
      payload.endOdometer = safeEndOdo;
    }
  }

  return payload;
}

export function sortTripsList(list: Trip[]): Trip[] {
  return [...list].sort((a, b) => {
    if (a.status !== b.status) {
      return a.status === 'active' ? -1 : 1;
    }
    const dateCmp = b.startDate.localeCompare(a.startDate);
    if (dateCmp !== 0) return dateCmp;
    return a.name.localeCompare(b.name);
  });
}

// --- Demo / Local-Only Storage Operations ---
export function loadDemoState(): { vehicles: Vehicle[]; expenses: Expense[]; trips: Trip[] } {
  try {
    const rawVehicles = localStorage.getItem(DEMO_VEHICLES_KEY);
    const rawExpenses = localStorage.getItem(DEMO_EXPENSES_KEY);
    const rawTrips = localStorage.getItem(DEMO_TRIPS_KEY);
    const wasCleared = localStorage.getItem(DEMO_CLEARED_KEY) === 'true';

    if (rawVehicles && rawExpenses) {
      const vehicles = JSON.parse(rawVehicles) as Vehicle[];
      const expenses = JSON.parse(rawExpenses) as Expense[];
      const trips = rawTrips
        ? (JSON.parse(rawTrips) as Trip[])
        : wasCleared
        ? []
        : createDemoTrips();
      if (!rawTrips) {
        localStorage.setItem(DEMO_TRIPS_KEY, JSON.stringify(trips));
      }
      return { vehicles, expenses, trips: sortTripsList(trips) };
    }

    const vehicles = createDefaultDemoVehicles();
    const expenses = wasCleared ? [] : createDemoExpenses();
    const trips = wasCleared ? [] : createDemoTrips();
    saveDemoState(vehicles, expenses, trips);
    return { vehicles, expenses, trips: sortTripsList(trips) };
  } catch {
    return {
      vehicles: createDefaultDemoVehicles(),
      expenses: createDemoExpenses(),
      trips: sortTripsList(createDemoTrips()),
    };
  }
}

export function saveDemoState(vehicles: Vehicle[], expenses: Expense[], trips?: Trip[]): void {
  try {
    localStorage.setItem(DEMO_VEHICLES_KEY, JSON.stringify(vehicles));
    localStorage.setItem(DEMO_EXPENSES_KEY, JSON.stringify(expenses));
    if (trips !== undefined) {
      localStorage.setItem(DEMO_TRIPS_KEY, JSON.stringify(trips));
    }
  } catch (err) {
    console.error('Failed to persist demo data to localStorage:', err);
  }
}

export function clearDemoExpensesOnly(vehicles: Vehicle[]): {
  expenses: Expense[];
  trips: Trip[];
} {
  localStorage.setItem(DEMO_CLEARED_KEY, 'true');
  saveDemoState(vehicles, [], []);
  return { expenses: [], trips: [] };
}

export function resetDemoToSampleData(): {
  vehicles: Vehicle[];
  expenses: Expense[];
  trips: Trip[];
} {
  localStorage.removeItem(DEMO_CLEARED_KEY);
  const vehicles = createDefaultDemoVehicles();
  const expenses = createDemoExpenses();
  const trips = sortTripsList(createDemoTrips());
  saveDemoState(vehicles, expenses, trips);
  return { vehicles, expenses, trips };
}

// --- Cloud Firestore Operations ---
export async function upsertUserProfile(params: {
  uid: string;
  displayName: string;
  email: string;
  activeGarageId: string;
}): Promise<void> {
  if (!db) return;
  const path = `users/${params.uid}`;
  try {
    await setDoc(doc(db, 'users', params.uid), {
      uid: params.uid,
      displayName: clampString(params.displayName, 80, 'Driver') || 'Driver',
      email: clampString(params.email, 160),
      activeGarageId: clampString(params.activeGarageId, 128, SHARED_GARAGE_ID),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

/**
 * Ensures the invite-only household garage exists and includes the current verified user.
 * Only the bootstrapped owner can initialize `household-main`; additional drivers must be
 * explicitly invited by email in Settings -> Household Access.
 */
export async function ensureHouseholdGarage(uid: string, userEmail?: string): Promise<Garage> {
  if (!db) {
    throw new Error('Firestore is not initialized.');
  }

  const garagePath = `garages/${SHARED_GARAGE_ID}`;
  const garageRef = doc(db, 'garages', SHARED_GARAGE_ID);
  const normalizedEmail = normalizeEmail(userEmail);

  try {
    const snap = await getDoc(garageRef);

    if (!snap.exists()) {
      const initialAllowedEmails = normalizedEmail ? [normalizedEmail] : [];
      await setDoc(garageRef, {
        name: 'Household Garage',
        ownerId: uid,
        memberUids: [uid],
        allowedEmails: initialAllowedEmails,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      // Seed the two default vehicles in Firestore so first-time users start ready to log
      const batch = writeBatch(db);
      for (const blueprint of DEFAULT_VEHICLES_BLUEPRINT) {
        const vehRef = doc(db, 'vehicles', blueprint.id);
        batch.set(vehRef, {
          garageId: SHARED_GARAGE_ID,
          ownerId: uid,
          memberUids: [uid],
          name: blueprint.name,
          year: blueprint.year,
          make: blueprint.make,
          model: blueprint.model,
          fuelType: blueprint.fuelType,
          color: blueprint.color,
          initialOdometer: blueprint.initialOdometer,
          isActive: true,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
      await batch.commit();

      return {
        id: SHARED_GARAGE_ID,
        name: 'Household Garage',
        ownerId: uid,
        memberUids: [uid],
        allowedEmails: initialAllowedEmails,
      };
    }

    const data = snap.data();
    const existingMembers: string[] = Array.isArray(data.memberUids) ? data.memberUids : [];
    const existingAllowed: string[] = Array.isArray(data.allowedEmails)
      ? data.allowedEmails.map((e: unknown) => String(e).toLowerCase())
      : [];

    // Migrate pre-hardening owner garage to include allowedEmails automatically
    if (!Array.isArray(data.allowedEmails) && String(data.ownerId) === uid && normalizedEmail) {
      const seededAllowed = [normalizedEmail];
      await updateDoc(garageRef, {
        allowedEmails: seededAllowed,
        updatedAt: serverTimestamp(),
      });
      return {
        id: SHARED_GARAGE_ID,
        name: String(data.name || 'Household Garage'),
        ownerId: String(data.ownerId),
        memberUids: existingMembers,
        allowedEmails: seededAllowed,
      };
    }

    if (!existingMembers.includes(uid)) {
      const isInvited = Boolean(normalizedEmail && existingAllowed.includes(normalizedEmail));
      if (!isInvited) {
        throw new Error(
          'This household garage is invite-only. Ask the garage owner to add your email under Settings → Household Access.'
        );
      }
      if (existingMembers.length >= 10) {
        throw new Error('This household garage has reached the maximum of 10 connected drivers.');
      }

      const updatedMembers = [...existingMembers, uid];
      await updateDoc(garageRef, {
        memberUids: updatedMembers,
        updatedAt: serverTimestamp(),
      });
      return {
        id: SHARED_GARAGE_ID,
        name: String(data.name || 'Household Garage'),
        ownerId: String(data.ownerId),
        memberUids: updatedMembers,
        allowedEmails: existingAllowed,
      };
    }

    return {
      id: SHARED_GARAGE_ID,
      name: String(data.name || 'Household Garage'),
      ownerId: String(data.ownerId),
      memberUids: existingMembers,
      allowedEmails: existingAllowed,
    };
  } catch (error) {
    const msg = error instanceof Error ? error.message : String(error);
    if (msg.includes('invite-only') || msg.includes('maximum of 10')) {
      throw error;
    }
    if (/permission[- ]denied|insufficient permissions/i.test(msg)) {
      throw new Error(
        'This household garage is invite-only. Ask the garage owner to add your email under Settings → Household Access.'
      );
    }
    handleFirestoreError(error, OperationType.WRITE, garagePath);
  }
}

export async function updateGarageAccessInCloud(
  garageId: string,
  updates: { allowedEmails?: string[]; memberUids?: string[] }
): Promise<void> {
  if (!db) throw new Error('Firestore not initialized');
  const path = `garages/${garageId}`;
  const payload: Record<string, unknown> = {
    updatedAt: serverTimestamp(),
  };

  if (updates.allowedEmails !== undefined) {
    const normalized = Array.from(
      new Set(
        updates.allowedEmails
          .map((e) => normalizeEmail(e))
          .filter((e): e is string => Boolean(e))
      )
    ).slice(0, 10);
    payload.allowedEmails = normalized;
  }

  if (updates.memberUids !== undefined) {
    payload.memberUids = Array.from(new Set(updates.memberUids)).slice(0, 10);
  }

  try {
    await updateDoc(doc(db, 'garages', garageId), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export function subscribeGarage(
  garageId: string,
  onData: (garage: Garage | null) => void,
  onError: (error: Error) => void
): Unsubscribe {
  if (!db) return () => {};
  const path = `garages/${garageId}`;
  return onSnapshot(
    doc(db, 'garages', garageId),
    (snapshot) => {
      if (!snapshot.exists()) {
        onData(null);
        return;
      }
      const d = snapshot.data();
      onData({
        id: snapshot.id,
        name: String(d.name || 'Household Garage'),
        ownerId: String(d.ownerId),
        memberUids: Array.isArray(d.memberUids) ? d.memberUids : [],
        allowedEmails: Array.isArray(d.allowedEmails)
          ? d.allowedEmails.map((e: unknown) => String(e).toLowerCase())
          : [],
        createdAt: timestampToIso(d.createdAt),
        updatedAt: timestampToIso(d.updatedAt),
      });
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.GET, path);
      } catch (wrapped) {
        onError(wrapped as Error);
      }
    }
  );
}

export function subscribeVehicles(
  uid: string,
  onData: (vehicles: Vehicle[], hasPendingWrites: boolean) => void,
  onError: (error: Error) => void
): Unsubscribe {
  if (!db) return () => {};
  const path = 'vehicles';
  const q = query(collection(db, 'vehicles'), where('memberUids', 'array-contains', uid));

  return onSnapshot(
    q,
    { includeMetadataChanges: true },
    (snapshot) => {
      const list: Vehicle[] = snapshot.docs.map((docSnap) => {
        const d = docSnap.data();
        return {
          id: docSnap.id,
          garageId: String(d.garageId || SHARED_GARAGE_ID),
          ownerId: String(d.ownerId || uid),
          memberUids: Array.isArray(d.memberUids) ? d.memberUids : [uid],
          name: String(d.name || 'Vehicle'),
          year: Number(d.year || new Date().getFullYear()),
          make: String(d.make || ''),
          model: String(d.model || ''),
          fuelType: (d.fuelType || 'Regular') as Vehicle['fuelType'],
          color: normalizeHexColor(d.color),
          initialOdometer: Number(d.initialOdometer || 0),
          initialOdometerDate:
            typeof d.initialOdometerDate === 'string' && d.initialOdometerDate
              ? d.initialOdometerDate
              : undefined,
          isActive: d.isActive !== false,
          createdAt: timestampToIso(d.createdAt),
          updatedAt: timestampToIso(d.updatedAt),
        };
      });

      list.sort((a, b) => a.name.localeCompare(b.name));
      onData(list, snapshot.metadata.hasPendingWrites);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (wrapped) {
        onError(wrapped as Error);
      }
    }
  );
}

export function subscribeExpenses(
  uid: string,
  onData: (expenses: Expense[], hasPendingWrites: boolean) => void,
  onError: (error: Error) => void
): Unsubscribe {
  if (!db) return () => {};
  const path = 'expenses';
  const q = query(collection(db, 'expenses'), where('memberUids', 'array-contains', uid));

  return onSnapshot(
    q,
    { includeMetadataChanges: true },
    (snapshot) => {
      const list: Expense[] = snapshot.docs.map((docSnap) => {
        const d = docSnap.data();
        return {
          id: docSnap.id,
          garageId: String(d.garageId || SHARED_GARAGE_ID),
          ownerId: String(d.ownerId || uid),
          memberUids: Array.isArray(d.memberUids) ? d.memberUids : [uid],
          vehicleId: String(d.vehicleId || ''),
          date: String(d.date || ''),
          time: typeof d.time === 'string' && d.time ? d.time : undefined,
          type: d.type as Expense['type'],
          odometer: Number(d.odometer || 0),
          totalCost: Number(d.totalCost || 0),
          currency: d.currency === 'USD' || d.currency === 'CAD' ? d.currency : undefined,
          vendor: String(d.vendor || ''),
          brand: typeof d.brand === 'string' && d.brand ? d.brand : undefined,
          latitude: typeof d.latitude === 'number' ? d.latitude : undefined,
          longitude: typeof d.longitude === 'number' ? d.longitude : undefined,
          notes: String(d.notes || ''),
          submittedBy: String(d.submittedBy || 'Driver'),
          submittedByUid: String(d.submittedByUid || ''),
          litres: typeof d.litres === 'number' ? d.litres : undefined,
          pricePerLitre: typeof d.pricePerLitre === 'number' ? d.pricePerLitre : undefined,
          isFullTank: typeof d.isFullTank === 'boolean' ? d.isFullTank : undefined,
          fuelGrade: d.fuelGrade as Expense['fuelGrade'],
          towing: typeof d.towing === 'boolean' ? d.towing : undefined,
          subCategory: typeof d.subCategory === 'string' ? d.subCategory : undefined,
          coverageMonths: typeof d.coverageMonths === 'number' ? d.coverageMonths : undefined,
          tripId: typeof d.tripId === 'string' && d.tripId ? d.tripId : undefined,
          createdAt: timestampToIso(d.createdAt),
          updatedAt: timestampToIso(d.updatedAt),
        };
      });

      list.sort((a, b) => {
        const dateCmp = b.date.localeCompare(a.date);
        if (dateCmp !== 0) return dateCmp;
        const timeCmp = (b.time || '').localeCompare(a.time || '');
        if (timeCmp !== 0) return timeCmp;
        return b.odometer - a.odometer;
      });
      onData(list, snapshot.metadata.hasPendingWrites);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (wrapped) {
        onError(wrapped as Error);
      }
    }
  );
}

export function subscribeTrips(
  uid: string,
  onData: (trips: Trip[], hasPendingWrites: boolean) => void,
  onError: (error: Error) => void
): Unsubscribe {
  if (!db) return () => {};
  const path = 'trips';
  const q = query(collection(db, 'trips'), where('memberUids', 'array-contains', uid));

  return onSnapshot(
    q,
    { includeMetadataChanges: true },
    (snapshot) => {
      const list: Trip[] = snapshot.docs.map((docSnap) => {
        const d = docSnap.data();
        return {
          id: docSnap.id,
          garageId: String(d.garageId || SHARED_GARAGE_ID),
          ownerId: String(d.ownerId || uid),
          memberUids: Array.isArray(d.memberUids) ? d.memberUids : [uid],
          vehicleId: String(d.vehicleId || ''),
          name: String(d.name || 'Untitled Trip'),
          category: normalizeTripCategory(d.category),
          status: normalizeTripStatus(d.status),
          startDate: String(d.startDate || ''),
          endDate: typeof d.endDate === 'string' && d.endDate ? d.endDate : undefined,
          startOdometer: typeof d.startOdometer === 'number' ? d.startOdometer : undefined,
          endOdometer: typeof d.endOdometer === 'number' ? d.endOdometer : undefined,
          notes: String(d.notes || ''),
          createdAt: timestampToIso(d.createdAt),
          updatedAt: timestampToIso(d.updatedAt),
        };
      });

      onData(sortTripsList(list), snapshot.metadata.hasPendingWrites);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (wrapped) {
        onError(wrapped as Error);
      }
    }
  );
}

/**
 * Propagates updated garage memberUids to existing vehicles, expenses, and trips in chunked
 * batches of 450 so newly joined household drivers automatically inherit full history.
 */
export async function syncHouseholdMemberAccess(
  garage: Garage,
  vehicles: Vehicle[],
  expenses: Expense[],
  trips: Trip[] = []
): Promise<number> {
  if (!db) return 0;
  const targetKey = [...garage.memberUids].sort().join(',');

  const staleVehicles = vehicles.filter((v) => [...v.memberUids].sort().join(',') !== targetKey);
  const staleExpenses = expenses.filter((e) => [...e.memberUids].sort().join(',') !== targetKey);
  const staleTrips = trips.filter((t) => [...t.memberUids].sort().join(',') !== targetKey);

  const refs = [
    ...staleVehicles.map((v) => doc(db!, 'vehicles', v.id)),
    ...staleExpenses.map((e) => doc(db!, 'expenses', e.id)),
    ...staleTrips.map((t) => doc(db!, 'trips', t.id)),
  ];

  if (refs.length === 0) return 0;

  const CHUNK_SIZE = 450;
  try {
    for (let i = 0; i < refs.length; i += CHUNK_SIZE) {
      const chunk = refs.slice(i, i + CHUNK_SIZE);
      const batch = writeBatch(db);
      for (const ref of chunk) {
        batch.update(ref, {
          memberUids: garage.memberUids.slice(0, 10),
          updatedAt: serverTimestamp(),
        });
      }
      await batch.commit();
    }
    return refs.length;
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, 'garages/sync');
  }
}

export async function createVehicleInCloud(
  draft: VehicleDraft,
  garage: Garage
): Promise<string> {
  if (!db) throw new Error('Firestore not initialized');
  const id = generateSafeId('veh');
  const path = `vehicles/${id}`;

  try {
    const safeBaselineDate = normalizeDateOptional(draft.initialOdometerDate);
    await setDoc(doc(db, 'vehicles', id), {
      garageId: garage.id,
      ownerId: garage.ownerId,
      memberUids: garage.memberUids.slice(0, 10),
      name: clampString(draft.name, 80, `${draft.year} ${draft.make} ${draft.model}`),
      year: Math.round(clampNumber(draft.year, 1950, 2035, new Date().getFullYear())),
      make: clampString(draft.make, 50, 'Toyota'),
      model: clampString(draft.model, 60, 'Vehicle'),
      fuelType: draft.fuelType || 'Regular',
      color: normalizeHexColor(draft.color),
      initialOdometer: clampNumber(draft.initialOdometer, 0, 5_000_000, 0),
      ...(safeBaselineDate ? { initialOdometerDate: safeBaselineDate } : {}),
      isActive: draft.isActive !== false,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateVehicleInCloud(
  vehicleId: string,
  draft: Partial<VehicleDraft>
): Promise<void> {
  if (!db) throw new Error('Firestore not initialized');
  const path = `vehicles/${vehicleId}`;
  const updates: Record<string, unknown> = {
    updatedAt: serverTimestamp(),
  };

  if (draft.name !== undefined) updates.name = clampString(draft.name, 80, 'Vehicle');
  if (draft.year !== undefined) updates.year = Math.round(clampNumber(draft.year, 1950, 2035, 2024));
  if (draft.make !== undefined) updates.make = clampString(draft.make, 50, 'Toyota');
  if (draft.model !== undefined) updates.model = clampString(draft.model, 60, 'Model');
  if (draft.fuelType !== undefined) updates.fuelType = draft.fuelType;
  if (draft.color !== undefined) updates.color = normalizeHexColor(draft.color);
  if (draft.initialOdometer !== undefined) {
    updates.initialOdometer = clampNumber(draft.initialOdometer, 0, 5_000_000, 0);
  }
  if ('initialOdometerDate' in draft) {
    const safeBaselineDate = normalizeDateOptional(draft.initialOdometerDate);
    updates.initialOdometerDate = safeBaselineDate ? safeBaselineDate : deleteField();
  }
  if (draft.isActive !== undefined) updates.isActive = Boolean(draft.isActive);

  try {
    await updateDoc(doc(db, 'vehicles', vehicleId), updates);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteVehicleInCloud(vehicleId: string): Promise<void> {
  if (!db) throw new Error('Firestore not initialized');
  const path = `vehicles/${vehicleId}`;
  try {
    await deleteDoc(doc(db, 'vehicles', vehicleId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function createExpenseInCloud(
  draft: ExpenseDraft,
  garage: Garage,
  uid: string
): Promise<string> {
  if (!db) throw new Error('Firestore not initialized');
  const id = generateSafeId('exp');
  const path = `expenses/${id}`;
  const sanitized = sanitizeExpensePayload(draft, garage, uid);

  try {
    await setDoc(doc(db, 'expenses', id), {
      ...sanitized,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateExpenseInCloud(
  expenseId: string,
  draft: ExpenseDraft,
  existing: Expense
): Promise<void> {
  if (!db) throw new Error('Firestore not initialized');
  const path = `expenses/${expenseId}`;
  const safeDate = /^\d{4}-\d{2}-\d{2}$/.test(draft.date) ? draft.date : existing.date;

  const updates: Record<string, unknown> = {
    vehicleId: clampString(draft.vehicleId, 128, existing.vehicleId),
    date: safeDate,
    type: draft.type,
    odometer: clampNumber(draft.odometer, 0, 5_000_000, 0),
    totalCost: Number(clampNumber(draft.totalCost, 0, 500_000, 0).toFixed(2)),
    vendor: clampString(draft.vendor, 120),
    notes: clampString(draft.notes, 500),
    updatedAt: serverTimestamp(),
  };

  const safeTime = normalizeTime(draft.time);
  updates.time = safeTime ? safeTime : deleteField();

  const safeCurrency = normalizeCurrency(draft.currency);
  updates.currency = safeCurrency ? safeCurrency : deleteField();

  const safeBrand = clampString(draft.brand, 60);
  updates.brand = safeBrand ? safeBrand : deleteField();

  const hasValidLat =
    typeof draft.latitude === 'number' &&
    Number.isFinite(draft.latitude) &&
    draft.latitude >= -90 &&
    draft.latitude <= 90;
  const hasValidLng =
    typeof draft.longitude === 'number' &&
    Number.isFinite(draft.longitude) &&
    draft.longitude >= -180 &&
    draft.longitude <= 180;
  if (hasValidLat && hasValidLng) {
    updates.latitude = Number(draft.latitude!.toFixed(6));
    updates.longitude = Number(draft.longitude!.toFixed(6));
  } else {
    updates.latitude = deleteField();
    updates.longitude = deleteField();
  }

  if (draft.type === 'fuel') {
    if (typeof draft.litres === 'number' && Number.isFinite(draft.litres)) {
      updates.litres = Number(clampNumber(draft.litres, 0, 2000, 0).toFixed(3));
    } else {
      updates.litres = deleteField();
    }
    if (typeof draft.pricePerLitre === 'number' && Number.isFinite(draft.pricePerLitre)) {
      updates.pricePerLitre = Number(clampNumber(draft.pricePerLitre, 0, 50, 0).toFixed(4));
    } else {
      updates.pricePerLitre = deleteField();
    }
    updates.isFullTank = draft.isFullTank !== false;
    updates.fuelGrade = draft.fuelGrade || 'Regular';
    updates.towing = Boolean(draft.towing);
    updates.subCategory = deleteField();
    updates.coverageMonths = deleteField();
  } else {
    updates.litres = deleteField();
    updates.pricePerLitre = deleteField();
    updates.isFullTank = deleteField();
    updates.fuelGrade = deleteField();
    updates.towing = deleteField();
    if (draft.subCategory && draft.subCategory.trim()) {
      updates.subCategory = clampString(draft.subCategory, 60);
    } else {
      updates.subCategory = deleteField();
    }
    if (
      (draft.type === 'insurance' || draft.type === 'operating') &&
      typeof draft.coverageMonths === 'number' &&
      draft.coverageMonths >= 1
    ) {
      updates.coverageMonths = Math.round(clampNumber(draft.coverageMonths, 1, 60, 1));
    } else {
      updates.coverageMonths = deleteField();
    }
  }

  if ((draft.type === 'fuel' || draft.type === 'operating') && draft.tripId?.trim()) {
    const safeTripId = clampString(draft.tripId, 128);
    updates.tripId = /^[a-zA-Z0-9_-]+$/.test(safeTripId) ? safeTripId : deleteField();
  } else {
    updates.tripId = deleteField();
  }

  try {
    await updateDoc(doc(db, 'expenses', expenseId), updates);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteExpenseInCloud(expenseId: string): Promise<void> {
  if (!db) throw new Error('Firestore not initialized');
  const path = `expenses/${expenseId}`;
  try {
    await deleteDoc(doc(db, 'expenses', expenseId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function createTripInCloud(draft: TripDraft, garage: Garage): Promise<string> {
  if (!db) throw new Error('Firestore not initialized');
  const id = generateSafeId('trip');
  const path = `trips/${id}`;
  const sanitized = sanitizeTripPayload(draft, garage);

  try {
    await setDoc(doc(db, 'trips', id), {
      ...sanitized,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateTripInCloud(
  tripId: string,
  draft: Partial<TripDraft>,
  existing: Trip
): Promise<void> {
  if (!db) throw new Error('Firestore not initialized');
  const path = `trips/${tripId}`;
  const updates: Record<string, unknown> = {
    updatedAt: serverTimestamp(),
  };

  if (draft.vehicleId !== undefined) {
    updates.vehicleId = clampString(draft.vehicleId, 128, existing.vehicleId);
  }
  if (draft.name !== undefined) {
    updates.name = clampString(draft.name, 80, existing.name) || existing.name;
  }
  if (draft.category !== undefined) {
    updates.category = normalizeTripCategory(draft.category);
  }
  if (draft.status !== undefined) {
    updates.status = normalizeTripStatus(draft.status);
  }
  const effectiveStartDate =
    draft.startDate !== undefined && /^\d{4}-\d{2}-\d{2}$/.test(draft.startDate)
      ? draft.startDate
      : existing.startDate;

  if (draft.startDate !== undefined && /^\d{4}-\d{2}-\d{2}$/.test(draft.startDate)) {
    updates.startDate = draft.startDate;
  }
  if ('endDate' in draft) {
    const safeEnd = normalizeDateOptional(draft.endDate);
    updates.endDate = safeEnd && safeEnd >= effectiveStartDate ? safeEnd : deleteField();
  } else if (existing.endDate && existing.endDate < effectiveStartDate) {
    updates.endDate = deleteField();
  }

  let effectiveStartOdo = existing.startOdometer;
  if ('startOdometer' in draft) {
    if (
      typeof draft.startOdometer === 'number' &&
      Number.isFinite(draft.startOdometer) &&
      draft.startOdometer >= 0
    ) {
      effectiveStartOdo = Math.round(clampNumber(draft.startOdometer, 0, 5_000_000, 0));
      updates.startOdometer = effectiveStartOdo;
    } else {
      effectiveStartOdo = undefined;
      updates.startOdometer = deleteField();
    }
  }
  if ('endOdometer' in draft) {
    if (
      typeof draft.endOdometer === 'number' &&
      Number.isFinite(draft.endOdometer) &&
      draft.endOdometer >= 0
    ) {
      const safeEndOdo = Math.round(clampNumber(draft.endOdometer, 0, 5_000_000, 0));
      updates.endOdometer =
        effectiveStartOdo === undefined || safeEndOdo >= effectiveStartOdo
          ? safeEndOdo
          : deleteField();
    } else {
      updates.endOdometer = deleteField();
    }
  } else if (
    effectiveStartOdo !== undefined &&
    existing.endOdometer !== undefined &&
    existing.endOdometer < effectiveStartOdo
  ) {
    updates.endOdometer = deleteField();
  }
  if (draft.notes !== undefined) {
    updates.notes = clampString(draft.notes, 500);
  }

  try {
    await updateDoc(doc(db, 'trips', tripId), updates);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

/**
 * Chunked batch assignment / unassignment of expenses to a trip.
 * Pass `tripId = null` to unlink expenses without deleting them.
 */
export async function batchAssignExpensesToTripInCloud(
  expenseIds: string[],
  tripId: string | null
): Promise<number> {
  if (!db) throw new Error('Firestore not initialized');
  if (expenseIds.length === 0) return 0;

  const CHUNK_SIZE = 450;
  try {
    for (let i = 0; i < expenseIds.length; i += CHUNK_SIZE) {
      const slice = expenseIds.slice(i, i + CHUNK_SIZE);
      const batch = writeBatch(db);
      for (const expId of slice) {
        batch.update(doc(db, 'expenses', expId), {
          tripId: tripId ? clampString(tripId, 128) : deleteField(),
          updatedAt: serverTimestamp(),
        });
      }
      await batch.commit();
    }
    return expenseIds.length;
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, 'expenses/batch-trip');
  }
}

export async function deleteTripInCloud(
  tripId: string,
  linkedExpenseIds: string[]
): Promise<void> {
  if (!db) throw new Error('Firestore not initialized');
  const path = `trips/${tripId}`;
  try {
    // Unlink assigned expenses first so no expense references a deleted trip
    if (linkedExpenseIds.length > 0) {
      await batchAssignExpensesToTripInCloud(linkedExpenseIds, null);
    }
    await deleteDoc(doc(db, 'trips', tripId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

/**
 * Chunked Firestore writeBatch uploader (450 documents per batch, safely under Firestore's 500-op limit)
 * with live progress callback for Historical CSV Ingestion.
 */
export async function batchImportExpensesToCloud(
  drafts: ExpenseDraft[],
  garage: Garage,
  uid: string,
  onProgress?: (completed: number, total: number) => void
): Promise<number> {
  if (!db) throw new Error('Firestore not initialized');
  const BATCH_CHUNK_SIZE = 450;
  let completed = 0;
  const total = drafts.length;

  try {
    for (let i = 0; i < total; i += BATCH_CHUNK_SIZE) {
      const slice = drafts.slice(i, i + BATCH_CHUNK_SIZE);
      const batch = writeBatch(db);

      for (const draft of slice) {
        const id = generateSafeId('imp');
        const sanitized = sanitizeExpensePayload(draft, garage, uid);
        batch.set(doc(db, 'expenses', id), {
          ...sanitized,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }

      await batch.commit();
      completed += slice.length;
      onProgress?.(completed, total);
    }

    return completed;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'expenses/batch-import');
  }
}
