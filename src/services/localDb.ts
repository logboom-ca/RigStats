import type {
  Attachment,
  ChecklistRun,
  ChecklistTemplate,
  Expense,
  MaintenancePlanItem,
  PartInventoryItem,
  PendingAttachmentBlob,
  PendingDelete,
  PendingReceiptBlob,
  TireEvent,
  TireSet,
  Trip,
  Vehicle,
  VehicleIssue,
  WearItem,
} from '../types';

const DB_NAME = 'rigstats_offline_v1';
const DB_VERSION = 12;
export const CURRENT_SYNC_SCHEMA_VERSION = DB_VERSION;

export interface SyncWatermark {
  householdId: string;
  lastSyncedAt: string;
  dbSchemaVersion: number;
  updatedAt: string;
}

interface MetadataRecord<T = unknown> {
  key: string;
  value: T;
  updatedAt: string;
}

const STORES = {
  vehicles: 'vehicles',
  expenses: 'expenses',
  trips: 'trips',
  tireSets: 'tireSets',
  tireEvents: 'tireEvents',
  maintenancePlans: 'maintenancePlans',
  vehicleIssues: 'vehicleIssues',
  checklistTemplates: 'checklistTemplates',
  checklistRuns: 'checklistRuns',
  wearItems: 'wearItems',
  partsInventory: 'partsInventory',
  attachments: 'attachments',
  receiptBlobs: 'receiptBlobs',
  pendingAttachmentBlobs: 'pendingAttachmentBlobs',
  pendingDeletes: 'pendingDeletes',
  metadata: 'metadata',
} as const;

let dbPromise: Promise<IDBDatabase> | null = null;

export async function requestPersistentStorage(): Promise<boolean> {
  try {
    if (typeof navigator === 'undefined' || !navigator.storage?.persist) return false;
    const already = await navigator.storage.persisted?.();
    if (already) return true;
    return await navigator.storage.persist();
  } catch {
    return false;
  }
}

function ensureIndex(
  store: IDBObjectStore,
  name: string,
  keyPath: string | string[],
  options?: IDBIndexParameters
) {
  if (!store.indexNames.contains(name)) {
    store.createIndex(name, keyPath, options);
  }
}

function openDb(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      const tx = req.transaction;

      const vehiclesStore = db.objectStoreNames.contains(STORES.vehicles)
        ? tx!.objectStore(STORES.vehicles)
        : db.createObjectStore(STORES.vehicles, { keyPath: 'id' });
      ensureIndex(vehiclesStore, 'vehicleType', 'vehicleType');

      const expensesStore = db.objectStoreNames.contains(STORES.expenses)
        ? tx!.objectStore(STORES.expenses)
        : db.createObjectStore(STORES.expenses, { keyPath: 'id' });
      ensureIndex(expensesStore, 'vehicleId', 'vehicleId');
      ensureIndex(expensesStore, 'tripId', 'tripId');
      ensureIndex(expensesStore, 'trailerId', 'trailerId');

      const tripsStore = db.objectStoreNames.contains(STORES.trips)
        ? tx!.objectStore(STORES.trips)
        : db.createObjectStore(STORES.trips, { keyPath: 'id' });
      ensureIndex(tripsStore, 'vehicleId', 'vehicleId');
      ensureIndex(tripsStore, 'trailerId', 'trailerId');

      if (!db.objectStoreNames.contains(STORES.tireSets)) {
        db.createObjectStore(STORES.tireSets, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORES.tireEvents)) {
        db.createObjectStore(STORES.tireEvents, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORES.maintenancePlans)) {
        db.createObjectStore(STORES.maintenancePlans, { keyPath: 'id' });
      }
      const vehicleIssuesStore = db.objectStoreNames.contains(STORES.vehicleIssues)
        ? tx!.objectStore(STORES.vehicleIssues)
        : db.createObjectStore(STORES.vehicleIssues, { keyPath: 'id' });
      ensureIndex(vehicleIssuesStore, 'vehicleId', 'vehicleId');
      ensureIndex(vehicleIssuesStore, 'status', 'status');
      ensureIndex(vehicleIssuesStore, 'checklistRunId', 'checklistRunId');

      const checklistTemplatesStore = db.objectStoreNames.contains(STORES.checklistTemplates)
        ? tx!.objectStore(STORES.checklistTemplates)
        : db.createObjectStore(STORES.checklistTemplates, { keyPath: 'id' });
      ensureIndex(checklistTemplatesStore, 'vehicleId', 'vehicleId');
      ensureIndex(checklistTemplatesStore, 'category', 'category');

      const checklistRunsStore = db.objectStoreNames.contains(STORES.checklistRuns)
        ? tx!.objectStore(STORES.checklistRuns)
        : db.createObjectStore(STORES.checklistRuns, { keyPath: 'id' });
      ensureIndex(checklistRunsStore, 'vehicleId', 'vehicleId');
      ensureIndex(checklistRunsStore, 'templateId', 'templateId');
      ensureIndex(checklistRunsStore, 'status', 'status');

      const wearItemsStore = db.objectStoreNames.contains(STORES.wearItems)
        ? tx!.objectStore(STORES.wearItems)
        : db.createObjectStore(STORES.wearItems, { keyPath: 'id' });
      ensureIndex(wearItemsStore, 'vehicleId', 'vehicleId');

      const partsInventoryStore = db.objectStoreNames.contains(STORES.partsInventory)
        ? tx!.objectStore(STORES.partsInventory)
        : db.createObjectStore(STORES.partsInventory, { keyPath: 'id' });
      ensureIndex(partsInventoryStore, 'vehicleId', 'vehicleId');
      ensureIndex(partsInventoryStore, 'category', 'category');

      const attachmentsStore = db.objectStoreNames.contains(STORES.attachments)
        ? tx!.objectStore(STORES.attachments)
        : db.createObjectStore(STORES.attachments, { keyPath: 'id' });
      ensureIndex(attachmentsStore, 'entityId', 'entityId');
      ensureIndex(attachmentsStore, 'entityType', 'entityType');

      if (!db.objectStoreNames.contains(STORES.receiptBlobs)) {
        db.createObjectStore(STORES.receiptBlobs, { keyPath: 'expenseId' });
      }
      if (!db.objectStoreNames.contains(STORES.pendingAttachmentBlobs)) {
        db.createObjectStore(STORES.pendingAttachmentBlobs, { keyPath: 'attachmentId' });
      }
      if (!db.objectStoreNames.contains(STORES.pendingDeletes)) {
        db.createObjectStore(STORES.pendingDeletes, { keyPath: 'key' });
      }
      if (!db.objectStoreNames.contains(STORES.metadata)) {
        db.createObjectStore(STORES.metadata, { keyPath: 'key' });
      }
    };
    req.onsuccess = () => {
      const db = req.result;
      db.onversionchange = () => {
        db.close();
        dbPromise = null;
      };
      db.onclose = () => {
        dbPromise = null;
      };
      resolve(db);
    };
    req.onerror = () => {
      dbPromise = null;
      reject(req.error || new Error('Failed to open IndexedDB.'));
    };
    req.onblocked = () => {
      dbPromise = null;
      reject(
        new Error(
          'Local offline storage upgrade is blocked by another open RigStats tab. Close other tabs and retry.'
        )
      );
    };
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

function requestToPromise<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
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

// --- Cascade cleanup helpers for soft-deleted trailers & trips ---
export async function clearTrailerReferencesLocal(trailerId: string): Promise<void> {
  await runTx([STORES.trips, STORES.expenses], 'readwrite', async (tx) => {
    const tripStore = tx.objectStore(STORES.trips);
    const allTrips = (await requestToPromise(tripStore.getAll())) as Trip[];
    for (const t of allTrips) {
      if (t.trailerId === trailerId) {
        tripStore.put({ ...t, trailerId: undefined });
      }
    }
    const expStore = tx.objectStore(STORES.expenses);
    const allExpenses = (await requestToPromise(expStore.getAll())) as Expense[];
    for (const e of allExpenses) {
      if (e.trailerId === trailerId) {
        expStore.put({ ...e, trailerId: undefined });
      }
    }
  });
}

export async function clearTripReferencesLocal(tripId: string): Promise<void> {
  await runTx([STORES.expenses, STORES.vehicleIssues], 'readwrite', async (tx) => {
    const expStore = tx.objectStore(STORES.expenses);
    const allExpenses = (await requestToPromise(expStore.getAll())) as Expense[];
    for (const e of allExpenses) {
      if (e.tripId === tripId) {
        expStore.put({ ...e, tripId: undefined });
      }
    }
    const issueStore = tx.objectStore(STORES.vehicleIssues);
    const allIssues = (await requestToPromise(issueStore.getAll())) as VehicleIssue[];
    for (const issue of allIssues) {
      if (issue.tripId === tripId) {
        issueStore.put({ ...issue, tripId: undefined });
      }
    }
  });
}

export async function clearExpenseReferencesLocal(expenseId: string): Promise<void> {
  await runTx(STORES.vehicleIssues, 'readwrite', async (tx) => {
    const issueStore = tx.objectStore(STORES.vehicleIssues);
    const allIssues = (await requestToPromise(issueStore.getAll())) as VehicleIssue[];
    for (const issue of allIssues) {
      if (issue.resolvedExpenseId === expenseId) {
        issueStore.put({ ...issue, resolvedExpenseId: undefined });
      }
    }
  });
}

export async function deleteVehicleIssuesForVehicleLocal(vehicleId: string): Promise<void> {
  await runTx(STORES.vehicleIssues, 'readwrite', async (tx) => {
    const issueStore = tx.objectStore(STORES.vehicleIssues);
    const allIssues = (await requestToPromise(issueStore.getAll())) as VehicleIssue[];
    for (const issue of allIssues) {
      if (issue.vehicleId === vehicleId) {
        issueStore.delete(issue.id);
      }
    }
  });
}

export async function deleteChecklistRunsForVehicleLocal(vehicleId: string): Promise<void> {
  await runTx(STORES.checklistRuns, 'readwrite', async (tx) => {
    const runStore = tx.objectStore(STORES.checklistRuns);
    const allRuns = (await requestToPromise(runStore.getAll())) as ChecklistRun[];
    for (const run of allRuns) {
      if (run.vehicleId === vehicleId) {
        runStore.delete(run.id);
      }
    }
  });
}

export async function unbindChecklistTemplatesForVehicleLocal(vehicleId: string): Promise<void> {
  await runTx(STORES.checklistTemplates, 'readwrite', async (tx) => {
    const tplStore = tx.objectStore(STORES.checklistTemplates);
    const allTemplates = (await requestToPromise(tplStore.getAll())) as ChecklistTemplate[];
    for (const tpl of allTemplates) {
      if (tpl.vehicleId === vehicleId) {
        tplStore.put({ ...tpl, vehicleId: undefined });
      }
    }
  });
}

export async function deleteChecklistRunsForTemplateLocal(templateId: string): Promise<void> {
  await runTx(STORES.checklistRuns, 'readwrite', async (tx) => {
    const runStore = tx.objectStore(STORES.checklistRuns);
    const allRuns = (await requestToPromise(runStore.getAll())) as ChecklistRun[];
    for (const run of allRuns) {
      if (run.templateId === templateId) {
        runStore.delete(run.id);
      }
    }
  });
}

export async function deleteWearItemsForVehicleLocal(vehicleId: string): Promise<void> {
  await runTx(STORES.wearItems, 'readwrite', async (tx) => {
    const store = tx.objectStore(STORES.wearItems);
    const all = (await requestToPromise(store.getAll())) as WearItem[];
    for (const item of all) {
      if (item.vehicleId === vehicleId) {
        store.delete(item.id);
      }
    }
  });
}

export async function unbindPartsForVehicleLocal(vehicleId: string): Promise<void> {
  await runTx(STORES.partsInventory, 'readwrite', async (tx) => {
    const store = tx.objectStore(STORES.partsInventory);
    const all = (await requestToPromise(store.getAll())) as PartInventoryItem[];
    for (const part of all) {
      if (part.vehicleId === vehicleId) {
        store.put({ ...part, vehicleId: null });
      }
    }
  });
}

// --- Polymorphic Attachments ---
export async function getAllAttachmentsLocal(): Promise<Attachment[]> {
  return runTx<Attachment[]>(STORES.attachments, 'readonly', (tx) =>
    tx.objectStore(STORES.attachments).getAll()
  );
}

export async function putAttachmentLocal(att: Attachment): Promise<void> {
  await runTx(STORES.attachments, 'readwrite', (tx) =>
    tx.objectStore(STORES.attachments).put(att)
  );
}

export async function putAttachmentsBulkLocal(list: Attachment[]): Promise<void> {
  if (list.length === 0) return;
  await runTx(STORES.attachments, 'readwrite', async (tx) => {
    const store = tx.objectStore(STORES.attachments);
    for (const item of list) store.put(item);
  });
}

export async function deleteAttachmentLocal(id: string): Promise<void> {
  await runTx([STORES.attachments, STORES.pendingAttachmentBlobs], 'readwrite', async (tx) => {
    tx.objectStore(STORES.attachments).delete(id);
    tx.objectStore(STORES.pendingAttachmentBlobs).delete(id);
  });
}

export async function putPendingAttachmentBlobLocal(
  record: PendingAttachmentBlob
): Promise<void> {
  await requestPersistentStorage();
  await runTx(STORES.pendingAttachmentBlobs, 'readwrite', (tx) =>
    tx.objectStore(STORES.pendingAttachmentBlobs).put(record)
  );
}

export async function getPendingAttachmentBlobLocal(
  attachmentId: string
): Promise<PendingAttachmentBlob | undefined> {
  return runTx<PendingAttachmentBlob | undefined>(
    STORES.pendingAttachmentBlobs,
    'readonly',
    (tx) => tx.objectStore(STORES.pendingAttachmentBlobs).get(attachmentId)
  );
}

export async function getAllPendingAttachmentBlobsLocal(): Promise<PendingAttachmentBlob[]> {
  return runTx<PendingAttachmentBlob[]>(STORES.pendingAttachmentBlobs, 'readonly', (tx) =>
    tx.objectStore(STORES.pendingAttachmentBlobs).getAll()
  );
}

export async function deletePendingAttachmentBlobLocal(attachmentId: string): Promise<void> {
  await runTx(STORES.pendingAttachmentBlobs, 'readwrite', (tx) =>
    tx.objectStore(STORES.pendingAttachmentBlobs).delete(attachmentId)
  );
}

// --- Legacy Receipt Blobs (Offline Queue) ---
export async function putReceiptBlobLocal(record: PendingReceiptBlob): Promise<void> {
  await requestPersistentStorage();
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

// --- Sync Watermark Metadata (Delta Sync Cursors) ---
function syncWatermarkKey(householdId: string): string {
  return `syncWatermark:${householdId}`;
}

export async function getSyncWatermarkLocal(householdId: string): Promise<SyncWatermark | null> {
  if (!householdId.trim()) return null;
  const record = await runTx<MetadataRecord<SyncWatermark> | undefined>(
    STORES.metadata,
    'readonly',
    (tx) => tx.objectStore(STORES.metadata).get(syncWatermarkKey(householdId.trim()))
  );
  if (!record || !record.value || typeof record.value.lastSyncedAt !== 'string') {
    return null;
  }
  return record.value;
}

export async function setSyncWatermarkLocal(watermark: SyncWatermark): Promise<void> {
  if (!watermark.householdId.trim()) return;
  const record: MetadataRecord<SyncWatermark> = {
    key: syncWatermarkKey(watermark.householdId.trim()),
    value: watermark,
    updatedAt: watermark.updatedAt || new Date().toISOString(),
  };
  await runTx(STORES.metadata, 'readwrite', (tx) => tx.objectStore(STORES.metadata).put(record));
}

export async function clearSyncWatermarkLocal(householdId?: string): Promise<void> {
  if (householdId && householdId.trim()) {
    await runTx(STORES.metadata, 'readwrite', (tx) =>
      tx.objectStore(STORES.metadata).delete(syncWatermarkKey(householdId.trim()))
    );
    return;
  }
  await runTx(STORES.metadata, 'readwrite', (tx) => tx.objectStore(STORES.metadata).clear());
}

// --- Tire Sets ---
export async function getAllTireSetsLocal(): Promise<TireSet[]> {
  return runTx<TireSet[]>(STORES.tireSets, 'readonly', (tx) =>
    tx.objectStore(STORES.tireSets).getAll()
  );
}

export async function putTireSetLocal(set: TireSet): Promise<void> {
  await runTx(STORES.tireSets, 'readwrite', (tx) => tx.objectStore(STORES.tireSets).put(set));
}

export async function putTireSetsBulkLocal(sets: TireSet[]): Promise<void> {
  if (sets.length === 0) return;
  await runTx(STORES.tireSets, 'readwrite', async (tx) => {
    const store = tx.objectStore(STORES.tireSets);
    for (const s of sets) store.put(s);
  });
}

export async function deleteTireSetLocal(id: string): Promise<void> {
  await runTx(STORES.tireSets, 'readwrite', (tx) => tx.objectStore(STORES.tireSets).delete(id));
}

// --- Tire Events ---
export async function getAllTireEventsLocal(): Promise<TireEvent[]> {
  return runTx<TireEvent[]>(STORES.tireEvents, 'readonly', (tx) =>
    tx.objectStore(STORES.tireEvents).getAll()
  );
}

export async function putTireEventLocal(event: TireEvent): Promise<void> {
  await runTx(STORES.tireEvents, 'readwrite', (tx) =>
    tx.objectStore(STORES.tireEvents).put(event)
  );
}

export async function putTireEventsBulkLocal(events: TireEvent[]): Promise<void> {
  if (events.length === 0) return;
  await runTx(STORES.tireEvents, 'readwrite', async (tx) => {
    const store = tx.objectStore(STORES.tireEvents);
    for (const ev of events) store.put(ev);
  });
}

export async function deleteTireEventLocal(id: string): Promise<void> {
  await runTx(STORES.tireEvents, 'readwrite', (tx) => tx.objectStore(STORES.tireEvents).delete(id));
}

// --- Maintenance Plans ---
export async function getAllMaintenancePlansLocal(): Promise<MaintenancePlanItem[]> {
  return runTx<MaintenancePlanItem[]>(STORES.maintenancePlans, 'readonly', (tx) =>
    tx.objectStore(STORES.maintenancePlans).getAll()
  );
}

export async function putMaintenancePlanLocal(item: MaintenancePlanItem): Promise<void> {
  await runTx(STORES.maintenancePlans, 'readwrite', (tx) =>
    tx.objectStore(STORES.maintenancePlans).put(item)
  );
}

export async function putMaintenancePlansBulkLocal(items: MaintenancePlanItem[]): Promise<void> {
  if (items.length === 0) return;
  await runTx(STORES.maintenancePlans, 'readwrite', async (tx) => {
    const store = tx.objectStore(STORES.maintenancePlans);
    for (const item of items) store.put(item);
  });
}

export async function deleteMaintenancePlanLocal(id: string): Promise<void> {
  await runTx(STORES.maintenancePlans, 'readwrite', (tx) =>
    tx.objectStore(STORES.maintenancePlans).delete(id)
  );
}

// --- Vehicle & Trailer Issues ---
export async function getAllVehicleIssuesLocal(): Promise<VehicleIssue[]> {
  return runTx<VehicleIssue[]>(STORES.vehicleIssues, 'readonly', (tx) =>
    tx.objectStore(STORES.vehicleIssues).getAll()
  );
}

export async function putVehicleIssueLocal(issue: VehicleIssue): Promise<void> {
  await runTx(STORES.vehicleIssues, 'readwrite', (tx) =>
    tx.objectStore(STORES.vehicleIssues).put(issue)
  );
}

export async function putVehicleIssuesBulkLocal(items: VehicleIssue[]): Promise<void> {
  if (items.length === 0) return;
  await runTx(STORES.vehicleIssues, 'readwrite', async (tx) => {
    const store = tx.objectStore(STORES.vehicleIssues);
    for (const item of items) store.put(item);
  });
}

export async function deleteVehicleIssueLocal(id: string): Promise<void> {
  await runTx(STORES.vehicleIssues, 'readwrite', (tx) =>
    tx.objectStore(STORES.vehicleIssues).delete(id)
  );
}

// --- Inspection Checklist Templates & Runs ---
export async function getAllChecklistTemplatesLocal(): Promise<ChecklistTemplate[]> {
  return runTx<ChecklistTemplate[]>(STORES.checklistTemplates, 'readonly', (tx) =>
    tx.objectStore(STORES.checklistTemplates).getAll()
  );
}

export async function putChecklistTemplateLocal(tpl: ChecklistTemplate): Promise<void> {
  await runTx(STORES.checklistTemplates, 'readwrite', (tx) =>
    tx.objectStore(STORES.checklistTemplates).put(tpl)
  );
}

export async function putChecklistTemplatesBulkLocal(list: ChecklistTemplate[]): Promise<void> {
  if (list.length === 0) return;
  await runTx(STORES.checklistTemplates, 'readwrite', async (tx) => {
    const store = tx.objectStore(STORES.checklistTemplates);
    for (const item of list) store.put(item);
  });
}

export async function deleteChecklistTemplateLocal(id: string): Promise<void> {
  await runTx(STORES.checklistTemplates, 'readwrite', (tx) =>
    tx.objectStore(STORES.checklistTemplates).delete(id)
  );
}

export async function getAllChecklistRunsLocal(): Promise<ChecklistRun[]> {
  return runTx<ChecklistRun[]>(STORES.checklistRuns, 'readonly', (tx) =>
    tx.objectStore(STORES.checklistRuns).getAll()
  );
}

export async function putChecklistRunLocal(run: ChecklistRun): Promise<void> {
  await runTx(STORES.checklistRuns, 'readwrite', (tx) =>
    tx.objectStore(STORES.checklistRuns).put(run)
  );
}

export async function putChecklistRunsBulkLocal(list: ChecklistRun[]): Promise<void> {
  if (list.length === 0) return;
  await runTx(STORES.checklistRuns, 'readwrite', async (tx) => {
    const store = tx.objectStore(STORES.checklistRuns);
    for (const item of list) store.put(item);
  });
}

export async function deleteChecklistRunLocal(id: string): Promise<void> {
  await runTx(STORES.checklistRuns, 'readwrite', (tx) =>
    tx.objectStore(STORES.checklistRuns).delete(id)
  );
}

// --- Wear Items (Brakes & Consumables) ---
export async function getAllWearItemsLocal(): Promise<WearItem[]> {
  return runTx<WearItem[]>(STORES.wearItems, 'readonly', (tx) =>
    tx.objectStore(STORES.wearItems).getAll()
  );
}

export async function putWearItemLocal(item: WearItem): Promise<void> {
  await runTx(STORES.wearItems, 'readwrite', (tx) =>
    tx.objectStore(STORES.wearItems).put(item)
  );
}

export async function putWearItemsBulkLocal(list: WearItem[]): Promise<void> {
  if (list.length === 0) return;
  await runTx(STORES.wearItems, 'readwrite', async (tx) => {
    const store = tx.objectStore(STORES.wearItems);
    for (const item of list) store.put(item);
  });
}

export async function deleteWearItemLocal(id: string): Promise<void> {
  await runTx(STORES.wearItems, 'readwrite', (tx) =>
    tx.objectStore(STORES.wearItems).delete(id)
  );
}

// --- DIY Parts & Supplies Shelf ---
export async function getAllPartsInventoryLocal(): Promise<PartInventoryItem[]> {
  return runTx<PartInventoryItem[]>(STORES.partsInventory, 'readonly', (tx) =>
    tx.objectStore(STORES.partsInventory).getAll()
  );
}

export async function putPartInventoryLocal(part: PartInventoryItem): Promise<void> {
  await runTx(STORES.partsInventory, 'readwrite', (tx) =>
    tx.objectStore(STORES.partsInventory).put(part)
  );
}

export async function putPartsInventoryBulkLocal(list: PartInventoryItem[]): Promise<void> {
  if (list.length === 0) return;
  await runTx(STORES.partsInventory, 'readwrite', async (tx) => {
    const store = tx.objectStore(STORES.partsInventory);
    for (const part of list) store.put(part);
  });
}

export async function deletePartInventoryLocal(id: string): Promise<void> {
  await runTx(STORES.partsInventory, 'readwrite', (tx) =>
    tx.objectStore(STORES.partsInventory).delete(id)
  );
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
  const rank = (s: Trip['status']) => (s === 'active' ? 0 : s === 'planned' ? 1 : 2);
  return [...list].sort((a, b) => {
    if (a.status !== b.status) return rank(a.status) - rank(b.status);
    const cmp = b.startDate.localeCompare(a.startDate);
    return cmp !== 0 ? cmp : b.createdAt.localeCompare(a.createdAt);
  });
}

export function sortTireEventsDesc(list: TireEvent[]): TireEvent[] {
  return [...list].sort((a, b) => {
    const cmp = b.date.localeCompare(a.date);
    if (cmp !== 0) return cmp;
    const timeCmp = (b.time || '').localeCompare(a.time || '');
    if (timeCmp !== 0) return timeCmp;
    if (b.odometer !== a.odometer) return b.odometer - a.odometer;
    return b.createdAt.localeCompare(a.createdAt);
  });
}

export function sortMaintenancePlans(list: MaintenancePlanItem[]): MaintenancePlanItem[] {
  return [...list].sort((a, b) => {
    if (a.sortOrder !== b.sortOrder) return a.sortOrder - b.sortOrder;
    return a.title.localeCompare(b.title);
  });
}

export function sortVehicleIssuesDesc(list: VehicleIssue[]): VehicleIssue[] {
  const statusRank = (s: VehicleIssue['status']) =>
    s === 'open' ? 0 : s === 'parts_ordered' ? 1 : s === 'monitoring' ? 2 : 3;
  const sevRank = (s: VehicleIssue['severity']) =>
    s === 'critical' ? 0 : s === 'high' ? 1 : s === 'medium' ? 2 : 3;
  return [...list].sort((a, b) => {
    const aResolved = a.status === 'resolved';
    const bResolved = b.status === 'resolved';
    if (aResolved !== bResolved) return aResolved ? 1 : -1;
    if (!aResolved && !bResolved) {
      const sDiff = sevRank(a.severity) - sevRank(b.severity);
      if (sDiff !== 0) return sDiff;
      const stDiff = statusRank(a.status) - statusRank(b.status);
      if (stDiff !== 0) return stDiff;
    }
    const dateA = aResolved ? a.resolvedDate || a.reportedDate : a.reportedDate;
    const dateB = bResolved ? b.resolvedDate || b.reportedDate : b.reportedDate;
    const cmp = dateB.localeCompare(dateA);
    return cmp !== 0 ? cmp : b.createdAt.localeCompare(a.createdAt);
  });
}

export function sortChecklistTemplates(list: ChecklistTemplate[]): ChecklistTemplate[] {
  return [...list].sort((a, b) => {
    const catCmp = a.category.localeCompare(b.category);
    if (catCmp !== 0) return catCmp;
    return a.title.localeCompare(b.title);
  });
}

export function sortChecklistRunsDesc(list: ChecklistRun[]): ChecklistRun[] {
  return [...list].sort((a, b) => {
    if (a.status !== b.status) return a.status === 'in_progress' ? -1 : 1;
    const dateA = a.completedDate || a.startedDate;
    const dateB = b.completedDate || b.startedDate;
    const cmp = dateB.localeCompare(dateA);
    return cmp !== 0 ? cmp : b.updatedAt.localeCompare(a.updatedAt);
  });
}

export function sortWearItems(list: WearItem[]): WearItem[] {
  return [...list].sort((a, b) => {
    if (a.isActive !== b.isActive) return a.isActive ? -1 : 1;
    const nameCmp = a.name.localeCompare(b.name);
    if (nameCmp !== 0) return nameCmp;
    return (b.installedDate || b.createdAt).localeCompare(a.installedDate || a.createdAt);
  });
}

export function sortPartsInventory(list: PartInventoryItem[]): PartInventoryItem[] {
  return [...list].sort((a, b) => {
    const catCmp = a.category.localeCompare(b.category);
    if (catCmp !== 0) return catCmp;
    return a.name.localeCompare(b.name);
  });
}


