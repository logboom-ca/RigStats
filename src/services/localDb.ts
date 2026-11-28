import type { Expense, PendingDelete, PendingReceiptBlob, Trip, Vehicle } from '../types';

const DB_NAME = 'rigstats_offline_v1';
const DB_VERSION = 1;

const STORES = {
  vehicles: 'vehicles',
  expenses: 'expenses',
  trips: 'trips',
  receiptBlobs: 'receiptBlobs',
  pendingDeletes: 'pendingDeletes',
} as const;

let dbPromise: Promise<IDBDatabase> | null = null;

function openDb(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORES.vehicles)) {
        db.createObjectStore(STORES.vehicles, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORES.expenses)) {
        db.createObjectStore(STORES.expenses, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORES.trips)) {
        db.createObjectStore(STORES.trips, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORES.receiptBlobs)) {
        db.createObjectStore(STORES.receiptBlobs, { keyPath: 'expenseId' });
      }
      if (!db.objectStoreNames.contains(STORES.pendingDeletes)) {
        db.createObjectStore(STORES.pendingDeletes, { keyPath: 'key' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('Failed to open IndexedDB.'));
  });
  return dbPromise;
}

function runTx<T>(
  storeNames: string | string[],
  mode: IDBTransactionMode,
  executor: (tx: IDBTransaction) => Promise<T> | IDBRequest<T>
): Promise<T> {
  return openDb().then(
    (db) =>
      new Promise<T>((resolve, reject) => {
        const tx = db.transaction(storeNames, mode);
        let resultValue: T;
        let hasResult = false;

        tx.oncomplete = () => {
          resolve(resultValue);
        };
        tx.onerror = () => reject(tx.error || new Error('IndexedDB transaction failed.'));
        tx.onabort = () => reject(tx.error || new Error('IndexedDB transaction aborted.'));

        try {
          const out = executor(tx);
          if (out instanceof IDBRequest) {
            out.onsuccess = () => {
              resultValue = out.result;
              hasResult = true;
            };
            out.onerror = () => reject(out.error);
          } else {
            out
              .then((val) => {
                if (!hasResult) {
                  resultValue = val;
                  hasResult = true;
                }
              })
              .catch(reject);
          }
        } catch (err) {
          reject(err);
        }
      })
  );
}

// --- Vehicles ---
export async function getAllVehiclesLocal(): Promise<Vehicle[]> {
  return runTx<Vehicle[]>(STORES.vehicles, 'readonly', (tx) =>
    tx.objectStore(STORES.vehicles).getAll()
  );
}

export async function putVehicleLocal(vehicle: Vehicle): Promise<void> {
  await runTx(STORES.vehicles, 'readwrite', (tx) => tx.objectStore(STORES.vehicles).put(vehicle));
}

export async function putVehiclesBulkLocal(vehicles: Vehicle[]): Promise<void> {
  if (vehicles.length === 0) return;
  await runTx(STORES.vehicles, 'readwrite', async (tx) => {
    const store = tx.objectStore(STORES.vehicles);
    for (const v of vehicles) store.put(v);
  });
}

export async function deleteVehicleLocal(id: string): Promise<void> {
  await runTx(STORES.vehicles, 'readwrite', (tx) => tx.objectStore(STORES.vehicles).delete(id));
}

// --- Trips ---
export async function getAllTripsLocal(): Promise<Trip[]> {
  return runTx<Trip[]>(STORES.trips, 'readonly', (tx) => tx.objectStore(STORES.trips).getAll());
}

export async function putTripLocal(trip: Trip): Promise<void> {
  await runTx(STORES.trips, 'readwrite', (tx) => tx.objectStore(STORES.trips).put(trip));
}

export async function putTripsBulkLocal(trips: Trip[]): Promise<void> {
  if (trips.length === 0) return;
  await runTx(STORES.trips, 'readwrite', async (tx) => {
    const store = tx.objectStore(STORES.trips);
    for (const t of trips) store.put(t);
  });
}

export async function deleteTripLocal(id: string): Promise<void> {
  await runTx(STORES.trips, 'readwrite', (tx) => tx.objectStore(STORES.trips).delete(id));
}

// --- Expenses ---
export async function getAllExpensesLocal(): Promise<Expense[]> {
  return runTx<Expense[]>(STORES.expenses, 'readonly', (tx) =>
    tx.objectStore(STORES.expenses).getAll()
  );
}

export async function putExpenseLocal(expense: Expense): Promise<void> {
  await runTx(STORES.expenses, 'readwrite', (tx) => tx.objectStore(STORES.expenses).put(expense));
}

export async function putExpensesBulkLocal(expenses: Expense[]): Promise<void> {
  if (expenses.length === 0) return;
  await runTx(STORES.expenses, 'readwrite', async (tx) => {
    const store = tx.objectStore(STORES.expenses);
    for (const e of expenses) store.put(e);
  });
}

export async function deleteExpenseLocal(id: string): Promise<void> {
  await runTx([STORES.expenses, STORES.receiptBlobs], 'readwrite', async (tx) => {
    tx.objectStore(STORES.expenses).delete(id);
    tx.objectStore(STORES.receiptBlobs).delete(id);
  });
}

// --- Receipt Blobs (Offline Queue) ---
export async function putReceiptBlobLocal(record: PendingReceiptBlob): Promise<void> {
  await runTx(STORES.receiptBlobs, 'readwrite', (tx) =>
    tx.objectStore(STORES.receiptBlobs).put(record)
  );
}

export async function getReceiptBlobLocal(
  expenseId: string
): Promise<PendingReceiptBlob | undefined> {
  return runTx<PendingReceiptBlob | undefined>(STORES.receiptBlobs, 'readonly', (tx) =>
    tx.objectStore(STORES.receiptBlobs).get(expenseId)
  );
}

export async function getAllReceiptBlobsLocal(): Promise<PendingReceiptBlob[]> {
  return runTx<PendingReceiptBlob[]>(STORES.receiptBlobs, 'readonly', (tx) =>
    tx.objectStore(STORES.receiptBlobs).getAll()
  );
}

export async function deleteReceiptBlobLocal(expenseId: string): Promise<void> {
  await runTx(STORES.receiptBlobs, 'readwrite', (tx) =>
    tx.objectStore(STORES.receiptBlobs).delete(expenseId)
  );
}

// --- Pending Deletes (Offline Tombstones) ---
export async function putPendingDeleteLocal(
  entityType: PendingDelete['entityType'],
  id: string
): Promise<void> {
  const item: PendingDelete = {
    key: `${entityType}:${id}`,
    entityType,
    id,
    createdAt: new Date().toISOString(),
  };
  await runTx(STORES.pendingDeletes, 'readwrite', (tx) =>
    tx.objectStore(STORES.pendingDeletes).put(item)
  );
}

export async function getAllPendingDeletesLocal(): Promise<PendingDelete[]> {
  return runTx<PendingDelete[]>(STORES.pendingDeletes, 'readonly', (tx) =>
    tx.objectStore(STORES.pendingDeletes).getAll()
  );
}

export async function removePendingDeleteLocal(key: string): Promise<void> {
  await runTx(STORES.pendingDeletes, 'readwrite', (tx) =>
    tx.objectStore(STORES.pendingDeletes).delete(key)
  );
}

/**
 * Atomically clears all local IndexedDB stores when switching Household PINs
 * so records and receipt blobs never leak between households.
 */
export async function clearAllHouseholdIndexedDb(): Promise<void> {
  const allStores = Object.values(STORES);
  await runTx(allStores, 'readwrite', async (tx) => {
    for (const storeName of allStores) {
      tx.objectStore(storeName).clear();
    }
  });
}

// --- Sorting helpers ---
export function sortExpensesDesc(list: Expense[]): Expense[] {
  return [...list].sort((a, b) => {
    const cmp = b.date.localeCompare(a.date);
    if (cmp !== 0) return cmp;
    const timeCmp = (b.time || '').localeCompare(a.time || '');
    if (timeCmp !== 0) return timeCmp;
    return b.odometer - a.odometer;
  });
}

export function sortTripsDesc(list: Trip[]): Trip[] {
  return [...list].sort((a, b) => {
    if (a.status !== b.status) return a.status === 'active' ? -1 : 1;
    const cmp = b.startDate.localeCompare(a.startDate);
    return cmp !== 0 ? cmp : b.createdAt.localeCompare(a.createdAt);
  });
}
