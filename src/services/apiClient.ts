import type {
  Expense,
  MaintenancePlanItem,
  ScannedReceiptData,
  TireEvent,
  TireSet,
  Trip,
  Vehicle,
} from '../types';

export class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
  }
}

async function parseJsonOrThrow<T>(res: Response): Promise<T> {
  let body: Record<string, unknown> | null = null;
  try {
    body = (await res.json()) as Record<string, unknown>;
  } catch {
    // non-json response
  }
  if (!res.ok) {
    const msg =
      (body && typeof body.error === 'string' && body.error) ||
      `Request failed with status ${res.status}`;
    throw new ApiError(msg, res.status);
  }
  return (body ?? {}) as T;
}

function pinHeaders(pin: string, extra?: Record<string, string>): HeadersInit {
  return {
    'X-Household-Pin': pin.trim(),
    ...(extra || {}),
  };
}

export async function verifyHouseholdPin(
  pin: string
): Promise<{ householdId: string; householdName: string }> {
  const res = await fetch('/api/auth/verify', {
    method: 'GET',
    headers: pinHeaders(pin),
  });
  return parseJsonOrThrow<{ householdId: string; householdName: string }>(res);
}

export async function checkLocalBootstrapStatus(): Promise<{
  supported: boolean;
  hasHouseholds: boolean;
}> {
  try {
    const res = await fetch('/api/auth/bootstrap-status', { method: 'GET' });
    if (!res.ok) return { supported: false, hasHouseholds: true };
    const data = (await res.json()) as { supported?: boolean; hasHouseholds?: boolean };
    return {
      supported: Boolean(data.supported),
      hasHouseholds: Boolean(data.hasHouseholds),
    };
  } catch {
    return { supported: false, hasHouseholds: true };
  }
}

export async function createLocalPreviewHousehold(
  householdName: string,
  pin: string
): Promise<{ householdId: string; householdName: string }> {
  const res = await fetch('/api/auth/bootstrap', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ householdName, pin }),
  });
  return parseJsonOrThrow<{ householdId: string; householdName: string }>(res);
}

// --- Vehicles ---
export async function fetchVehiclesRemote(pin: string): Promise<Vehicle[]> {
  const res = await fetch('/api/vehicles', {
    method: 'GET',
    headers: pinHeaders(pin),
  });
  const data = await parseJsonOrThrow<{ records?: Vehicle[] }>(res);
  return Array.isArray(data.records) ? data.records : [];
}

export async function upsertVehiclesRemote(pin: string, records: Vehicle[]): Promise<string[]> {
  if (records.length === 0) return [];
  const res = await fetch('/api/vehicles', {
    method: 'POST',
    headers: pinHeaders(pin, { 'Content-Type': 'application/json' }),
    body: JSON.stringify({ records }),
  });
  const data = await parseJsonOrThrow<{ syncedIds?: string[] }>(res);
  return Array.isArray(data.syncedIds) ? data.syncedIds : [];
}

export async function deleteVehicleRemote(pin: string, id: string): Promise<void> {
  const res = await fetch(`/api/vehicles?id=${encodeURIComponent(id)}`, {
    method: 'DELETE',
    headers: pinHeaders(pin),
  });
  await parseJsonOrThrow(res);
}

// --- Trips ---
export async function fetchTripsRemote(pin: string): Promise<Trip[]> {
  const res = await fetch('/api/trips', {
    method: 'GET',
    headers: pinHeaders(pin),
  });
  const data = await parseJsonOrThrow<{ records?: Trip[] }>(res);
  return Array.isArray(data.records) ? data.records : [];
}

export async function upsertTripsRemote(pin: string, records: Trip[]): Promise<string[]> {
  if (records.length === 0) return [];
  const res = await fetch('/api/trips', {
    method: 'POST',
    headers: pinHeaders(pin, { 'Content-Type': 'application/json' }),
    body: JSON.stringify({ records }),
  });
  const data = await parseJsonOrThrow<{ syncedIds?: string[] }>(res);
  return Array.isArray(data.syncedIds) ? data.syncedIds : [];
}

export async function deleteTripRemote(pin: string, id: string): Promise<void> {
  const res = await fetch(`/api/trips?id=${encodeURIComponent(id)}`, {
    method: 'DELETE',
    headers: pinHeaders(pin),
  });
  await parseJsonOrThrow(res);
}

// --- Expenses ---
export async function fetchExpensesRemote(pin: string): Promise<Expense[]> {
  const res = await fetch('/api/expenses', {
    method: 'GET',
    headers: pinHeaders(pin),
  });
  const data = await parseJsonOrThrow<{ records?: Expense[] }>(res);
  return Array.isArray(data.records) ? data.records : [];
}

export async function upsertExpensesRemote(pin: string, records: Expense[]): Promise<string[]> {
  if (records.length === 0) return [];
  const res = await fetch('/api/expenses', {
    method: 'POST',
    headers: pinHeaders(pin, { 'Content-Type': 'application/json' }),
    body: JSON.stringify({ records }),
  });
  const data = await parseJsonOrThrow<{ syncedIds?: string[] }>(res);
  return Array.isArray(data.syncedIds) ? data.syncedIds : [];
}

export async function deleteExpenseRemote(pin: string, id: string): Promise<void> {
  const res = await fetch(`/api/expenses?id=${encodeURIComponent(id)}`, {
    method: 'DELETE',
    headers: pinHeaders(pin),
  });
  await parseJsonOrThrow(res);
}

// --- Tires (Sets & Mount/Remove/Rotation Events) ---
export async function fetchTiresRemote(
  pin: string
): Promise<{ tireSets: TireSet[]; tireEvents: TireEvent[] }> {
  const res = await fetch('/api/tires', {
    method: 'GET',
    headers: pinHeaders(pin),
  });
  const data = await parseJsonOrThrow<{ tireSets?: TireSet[]; tireEvents?: TireEvent[] }>(res);
  return {
    tireSets: Array.isArray(data.tireSets) ? data.tireSets : [],
    tireEvents: Array.isArray(data.tireEvents) ? data.tireEvents : [],
  };
}

export async function upsertTiresRemote(
  pin: string,
  payload: { tireSets?: TireSet[]; tireEvents?: TireEvent[] }
): Promise<{ syncedSetIds: string[]; syncedEventIds: string[] }> {
  const sets = payload.tireSets || [];
  const events = payload.tireEvents || [];
  if (sets.length === 0 && events.length === 0) {
    return { syncedSetIds: [], syncedEventIds: [] };
  }
  const res = await fetch('/api/tires', {
    method: 'POST',
    headers: pinHeaders(pin, { 'Content-Type': 'application/json' }),
    body: JSON.stringify({ tireSets: sets, tireEvents: events }),
  });
  const data = await parseJsonOrThrow<{ syncedSetIds?: string[]; syncedEventIds?: string[] }>(res);
  return {
    syncedSetIds: Array.isArray(data.syncedSetIds) ? data.syncedSetIds : [],
    syncedEventIds: Array.isArray(data.syncedEventIds) ? data.syncedEventIds : [],
  };
}

export async function deleteTireSetRemote(pin: string, id: string): Promise<void> {
  const res = await fetch(`/api/tires?kind=set&id=${encodeURIComponent(id)}`, {
    method: 'DELETE',
    headers: pinHeaders(pin),
  });
  await parseJsonOrThrow(res);
}

export async function deleteTireEventRemote(pin: string, id: string): Promise<void> {
  const res = await fetch(`/api/tires?kind=event&id=${encodeURIComponent(id)}`, {
    method: 'DELETE',
    headers: pinHeaders(pin),
  });
  await parseJsonOrThrow(res);
}

// --- Manufacturer Maintenance Plans ---
export async function fetchMaintenancePlansRemote(pin: string): Promise<MaintenancePlanItem[]> {
  const res = await fetch('/api/maintenance-plans', {
    method: 'GET',
    headers: pinHeaders(pin),
  });
  const data = await parseJsonOrThrow<{ records?: MaintenancePlanItem[] }>(res);
  return Array.isArray(data.records) ? data.records : [];
}

export async function upsertMaintenancePlansRemote(
  pin: string,
  records: MaintenancePlanItem[]
): Promise<string[]> {
  if (records.length === 0) return [];
  const res = await fetch('/api/maintenance-plans', {
    method: 'POST',
    headers: pinHeaders(pin, { 'Content-Type': 'application/json' }),
    body: JSON.stringify({ records }),
  });
  const data = await parseJsonOrThrow<{ syncedIds?: string[] }>(res);
  return Array.isArray(data.syncedIds) ? data.syncedIds : [];
}

export async function deleteMaintenancePlanRemote(pin: string, id: string): Promise<void> {
  const res = await fetch(`/api/maintenance-plans?id=${encodeURIComponent(id)}`, {
    method: 'DELETE',
    headers: pinHeaders(pin),
  });
  await parseJsonOrThrow(res);
}

// --- AI Receipt Scanning & R2 Receipt Archiving ---
export async function scanReceiptRemote(
  pin: string,
  file: File
): Promise<ScannedReceiptData> {
  const form = new FormData();
  form.append('file', file, file.name);
  const res = await fetch('/api/scan-receipt', {
    method: 'POST',
    headers: pinHeaders(pin),
    body: form,
  });
  const data = await parseJsonOrThrow<{ extracted: ScannedReceiptData }>(res);
  return data.extracted;
}

export async function uploadReceiptRemote(
  pin: string,
  expenseId: string,
  file: Blob,
  fileName: string,
  date?: string
): Promise<{ receiptKey: string; receiptMimeType: string }> {
  const form = new FormData();
  form.append('file', file, fileName);
  form.append('expenseId', expenseId);
  if (date) form.append('date', date);

  const res = await fetch('/api/receipts', {
    method: 'POST',
    headers: pinHeaders(pin),
    body: form,
  });
  return parseJsonOrThrow<{ receiptKey: string; receiptMimeType: string }>(res);
}

export async function fetchReceiptRemote(
  pin: string,
  expenseId: string
): Promise<{ blob: Blob; contentType: string }> {
  const res = await fetch(`/api/receipts?expenseId=${encodeURIComponent(expenseId)}`, {
    method: 'GET',
    headers: pinHeaders(pin),
  });
  if (!res.ok) {
    await parseJsonOrThrow(res);
  }
  const blob = await res.blob();
  const contentType = res.headers.get('Content-Type') || blob.type || 'application/octet-stream';
  return { blob, contentType };
}
