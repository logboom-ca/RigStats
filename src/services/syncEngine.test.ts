import { describe, expect, it, vi } from 'vitest';
import type {
  Attachment,
  ChecklistRun,
  ChecklistTemplate,
  Expense,
  MaintenancePlanItem,
  PendingAttachmentBlob,
  PendingDelete,
  PendingReceiptBlob,
  SyncConflict,
  TireEvent,
  TireSet,
  Trip,
  Vehicle,
  VehicleIssue,
} from '../types';
import { ApiError, formatApiErrorMessage } from './apiClient';
import { CURRENT_SYNC_SCHEMA_VERSION, type SyncWatermark } from './localDb';
import {
  computeNextWatermark,
  executeSyncCycle,
  resolveSyncConflictRecord,
  resolveSyncPullMode,
  type SyncApiDeps,
  type SyncLocalDeps,
} from './syncEngine';

interface InMemoryLocalState {
  vehicles: Map<string, Vehicle>;
  trips: Map<string, Trip>;
  expenses: Map<string, Expense>;
  tireSets: Map<string, TireSet>;
  tireEvents: Map<string, TireEvent>;
  maintenancePlans: Map<string, MaintenancePlanItem>;
  vehicleIssues: Map<string, VehicleIssue>;
  checklistTemplates: Map<string, ChecklistTemplate>;
  checklistRuns: Map<string, ChecklistRun>;
  attachments: Map<string, Attachment>;
  receiptBlobs: Map<string, PendingReceiptBlob>;
  pendingAttachmentBlobs: Map<string, PendingAttachmentBlob>;
  pendingDeletes: Map<string, PendingDelete>;
  watermarks: Map<string, SyncWatermark>;
}

function createInMemoryLocalDeps(seed?: Partial<InMemoryLocalState>): {
  state: InMemoryLocalState;
  local: SyncLocalDeps;
} {
  const state: InMemoryLocalState = {
    vehicles: seed?.vehicles ?? new Map(),
    trips: seed?.trips ?? new Map(),
    expenses: seed?.expenses ?? new Map(),
    tireSets: seed?.tireSets ?? new Map(),
    tireEvents: seed?.tireEvents ?? new Map(),
    maintenancePlans: seed?.maintenancePlans ?? new Map(),
    vehicleIssues: seed?.vehicleIssues ?? new Map(),
    checklistTemplates: seed?.checklistTemplates ?? new Map(),
    checklistRuns: seed?.checklistRuns ?? new Map(),
    attachments: seed?.attachments ?? new Map(),
    receiptBlobs: seed?.receiptBlobs ?? new Map(),
    pendingAttachmentBlobs: seed?.pendingAttachmentBlobs ?? new Map(),
    pendingDeletes: seed?.pendingDeletes ?? new Map(),
    watermarks: seed?.watermarks ?? new Map(),
  };

  const local: SyncLocalDeps = {
    getAllVehiclesLocal: async () => Array.from(state.vehicles.values()),
    putVehicleLocal: async (v) => {
      state.vehicles.set(v.id, v);
    },
    putVehiclesBulkLocal: async (list) => {
      for (const v of list) state.vehicles.set(v.id, v);
    },
    deleteVehicleLocal: async (id) => {
      state.vehicles.delete(id);
    },

    getAllTripsLocal: async () => Array.from(state.trips.values()),
    putTripLocal: async (t) => {
      state.trips.set(t.id, t);
    },
    putTripsBulkLocal: async (list) => {
      for (const t of list) state.trips.set(t.id, t);
    },
    deleteTripLocal: async (id) => {
      state.trips.delete(id);
    },

    getAllExpensesLocal: async () => Array.from(state.expenses.values()),
    putExpenseLocal: async (e) => {
      state.expenses.set(e.id, e);
    },
    putExpensesBulkLocal: async (list) => {
      for (const e of list) state.expenses.set(e.id, e);
    },
    deleteExpenseLocal: async (id) => {
      state.expenses.delete(id);
      state.receiptBlobs.delete(id);
    },

    getAllTireSetsLocal: async () => Array.from(state.tireSets.values()),
    putTireSetLocal: async (s) => {
      state.tireSets.set(s.id, s);
    },
    putTireSetsBulkLocal: async (list) => {
      for (const s of list) state.tireSets.set(s.id, s);
    },
    deleteTireSetLocal: async (id) => {
      state.tireSets.delete(id);
    },

    getAllTireEventsLocal: async () => Array.from(state.tireEvents.values()),
    putTireEventLocal: async (ev) => {
      state.tireEvents.set(ev.id, ev);
    },
    putTireEventsBulkLocal: async (list) => {
      for (const ev of list) state.tireEvents.set(ev.id, ev);
    },
    deleteTireEventLocal: async (id) => {
      state.tireEvents.delete(id);
    },

    getAllMaintenancePlansLocal: async () => Array.from(state.maintenancePlans.values()),
    putMaintenancePlanLocal: async (p) => {
      state.maintenancePlans.set(p.id, p);
    },
    putMaintenancePlansBulkLocal: async (list) => {
      for (const p of list) state.maintenancePlans.set(p.id, p);
    },
    deleteMaintenancePlanLocal: async (id) => {
      state.maintenancePlans.delete(id);
    },

    getAllVehicleIssuesLocal: async () => Array.from(state.vehicleIssues.values()),
    putVehicleIssueLocal: async (i) => {
      state.vehicleIssues.set(i.id, i);
    },
    putVehicleIssuesBulkLocal: async (list) => {
      for (const i of list) state.vehicleIssues.set(i.id, i);
    },
    deleteVehicleIssueLocal: async (id) => {
      state.vehicleIssues.delete(id);
    },

    getAllChecklistTemplatesLocal: async () => Array.from(state.checklistTemplates.values()),
    putChecklistTemplateLocal: async (t) => {
      state.checklistTemplates.set(t.id, t);
    },
    putChecklistTemplatesBulkLocal: async (list) => {
      for (const t of list) state.checklistTemplates.set(t.id, t);
    },
    deleteChecklistTemplateLocal: async (id) => {
      state.checklistTemplates.delete(id);
    },

    getAllChecklistRunsLocal: async () => Array.from(state.checklistRuns.values()),
    putChecklistRunLocal: async (r) => {
      state.checklistRuns.set(r.id, r);
    },
    putChecklistRunsBulkLocal: async (list) => {
      for (const r of list) state.checklistRuns.set(r.id, r);
    },
    deleteChecklistRunLocal: async (id) => {
      state.checklistRuns.delete(id);
    },

    getAllAttachmentsLocal: async () => Array.from(state.attachments.values()),
    putAttachmentLocal: async (a) => {
      state.attachments.set(a.id, a);
    },
    putAttachmentsBulkLocal: async (list) => {
      for (const a of list) state.attachments.set(a.id, a);
    },
    deleteAttachmentLocal: async (id) => {
      state.attachments.delete(id);
      state.pendingAttachmentBlobs.delete(id);
    },

    getAllReceiptBlobsLocal: async () => Array.from(state.receiptBlobs.values()),
    deleteReceiptBlobLocal: async (expenseId) => {
      state.receiptBlobs.delete(expenseId);
    },
    getAllPendingAttachmentBlobsLocal: async () => Array.from(state.pendingAttachmentBlobs.values()),
    deletePendingAttachmentBlobLocal: async (attachmentId) => {
      state.pendingAttachmentBlobs.delete(attachmentId);
    },
    getAllPendingDeletesLocal: async () => Array.from(state.pendingDeletes.values()),
    removePendingDeleteLocal: async (key) => {
      state.pendingDeletes.delete(key);
    },

    clearTrailerReferencesLocal: async (trailerId) => {
      for (const [id, t] of state.trips) {
        if (t.trailerId === trailerId) state.trips.set(id, { ...t, trailerId: undefined });
      }
      for (const [id, e] of state.expenses) {
        if (e.trailerId === trailerId) state.expenses.set(id, { ...e, trailerId: undefined });
      }
    },
    clearTripReferencesLocal: async (tripId) => {
      for (const [id, e] of state.expenses) {
        if (e.tripId === tripId) state.expenses.set(id, { ...e, tripId: undefined });
      }
      for (const [id, i] of state.vehicleIssues) {
        if (i.tripId === tripId) state.vehicleIssues.set(id, { ...i, tripId: undefined });
      }
    },
    clearExpenseReferencesLocal: async (expenseId) => {
      for (const [id, i] of state.vehicleIssues) {
        if (i.resolvedExpenseId === expenseId) {
          state.vehicleIssues.set(id, { ...i, resolvedExpenseId: undefined });
        }
      }
    },
    deleteVehicleIssuesForVehicleLocal: async (vehicleId) => {
      for (const [id, i] of state.vehicleIssues) {
        if (i.vehicleId === vehicleId) state.vehicleIssues.delete(id);
      }
    },
    deleteChecklistRunsForVehicleLocal: async (vehicleId) => {
      for (const [id, r] of state.checklistRuns) {
        if (r.vehicleId === vehicleId) state.checklistRuns.delete(id);
      }
    },
    unbindChecklistTemplatesForVehicleLocal: async (vehicleId) => {
      for (const [id, t] of state.checklistTemplates) {
        if (t.vehicleId === vehicleId) {
          state.checklistTemplates.set(id, { ...t, vehicleId: undefined });
        }
      }
    },
    deleteChecklistRunsForTemplateLocal: async (templateId) => {
      for (const [id, r] of state.checklistRuns) {
        if (r.templateId === templateId) state.checklistRuns.delete(id);
      }
    },
    getSyncWatermarkLocal: async (householdId) => state.watermarks.get(householdId) ?? null,
    setSyncWatermarkLocal: async (wm) => {
      state.watermarks.set(wm.householdId, wm);
    },
  };

  return { state, local };
}

function createMockApiDeps(overrides?: Partial<SyncApiDeps>): SyncApiDeps {
  const defaultServerTime = '2026-06-01T12:00:05.000Z';
  return {
    verifyHouseholdPin: vi.fn(async () => ({
      householdId: 'hh-1',
      householdName: 'Sweet Family Garage',
      sessionActive: true,
    })),
    deleteExpenseRemote: vi.fn(async () => undefined),
    deleteTripRemote: vi.fn(async () => undefined),
    deleteVehicleRemote: vi.fn(async () => undefined),
    deleteTireSetRemote: vi.fn(async () => undefined),
    deleteTireEventRemote: vi.fn(async () => undefined),
    deleteMaintenancePlanRemote: vi.fn(async () => undefined),
    deleteVehicleIssueRemote: vi.fn(async () => undefined),
    deleteChecklistRemote: vi.fn(async () => undefined),
    deleteAttachmentRemote: vi.fn(async () => undefined),
    upsertVehiclesRemote: vi.fn(async () => ({
      syncedIds: [],
      updatedVersions: {},
      conflicts: [],
    })),
    upsertTripsRemote: vi.fn(async () => ({
      syncedIds: [],
      updatedVersions: {},
      conflicts: [],
    })),
    upsertExpensesRemote: vi.fn(async () => ({
      syncedIds: [],
      updatedVersions: {},
      conflicts: [],
    })),
    upsertTiresRemote: vi.fn(async () => ({
      syncedSetIds: [],
      syncedEventIds: [],
      updatedSetVersions: {},
      updatedEventVersions: {},
      conflicts: [],
    })),
    upsertMaintenancePlansRemote: vi.fn(async () => ({
      syncedIds: [],
      updatedVersions: {},
      conflicts: [],
    })),
    upsertVehicleIssuesRemote: vi.fn(async () => ({
      syncedIds: [],
      updatedVersions: {},
      conflicts: [],
    })),
    upsertChecklistsRemote: vi.fn(async () => ({
      syncedTemplateIds: [],
      syncedRunIds: [],
      updatedTemplateVersions: {},
      updatedRunVersions: {},
      conflicts: [],
    })),
    uploadAttachmentRemote: vi.fn(),
    uploadReceiptRemote: vi.fn(),
    fetchVehiclesRemote: vi.fn(async () => ({
      records: [],
      deletedIds: [],
      serverTime: defaultServerTime,
    })),
    fetchTripsRemote: vi.fn(async () => ({
      records: [],
      deletedIds: [],
      serverTime: defaultServerTime,
    })),
    fetchExpensesRemote: vi.fn(async () => ({
      records: [],
      deletedIds: [],
      serverTime: defaultServerTime,
    })),
    fetchTiresRemote: vi.fn(async () => ({
      tireSets: [],
      tireEvents: [],
      deletedTireSetIds: [],
      deletedTireEventIds: [],
      serverTime: defaultServerTime,
    })),
    fetchMaintenancePlansRemote: vi.fn(async () => ({
      records: [],
      deletedIds: [],
      serverTime: defaultServerTime,
    })),
    fetchVehicleIssuesRemote: vi.fn(async () => ({
      records: [],
      deletedIds: [],
      serverTime: defaultServerTime,
    })),
    fetchChecklistsRemote: vi.fn(async () => ({
      templates: [],
      runs: [],
      deletedTemplateIds: [],
      deletedRunIds: [],
      serverTime: defaultServerTime,
    })),
    fetchAttachmentsRemote: vi.fn(async () => ({
      records: [],
      deletedIds: [],
      serverTime: defaultServerTime,
    })),
    ...overrides,
  };
}

function makeVehicle(overrides: Partial<Vehicle>): Vehicle {
  return {
    id: 'v-1',
    householdId: 'hh-1',
    vehicleType: 'vehicle',
    name: '2026 Tundra',
    year: 2026,
    make: 'Toyota',
    model: 'Tundra',
    fuelType: 'Regular',
    color: '#87968D',
    initialOdometer: 100,
    isActive: true,
    version: 1,
    syncStatus: 'synced',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  };
}

function makeExpense(overrides: Partial<Expense>): Expense {
  return {
    id: 'e-1',
    householdId: 'hh-1',
    vehicleId: 'v-1',
    date: '2026-05-15',
    type: 'fuel',
    odometer: 12000,
    totalCost: 95.5,
    currency: 'CAD',
    vendor: 'Shell',
    notes: '',
    submittedBy: 'Michael',
    version: 1,
    syncStatus: 'synced',
    createdAt: '2026-05-15T10:00:00.000Z',
    updatedAt: '2026-05-15T10:00:00.000Z',
    ...overrides,
  };
}

describe('syncEngine — watermark resolution & progression', () => {
  it('falls back to full sync when watermark is missing, forceFull is true, or schema version mismatches', () => {
    expect(resolveSyncPullMode(null, { householdId: 'hh-1' })).toEqual({ isFullSync: true });

    const validWm: SyncWatermark = {
      householdId: 'hh-1',
      lastSyncedAt: '2026-06-01T10:00:00.000Z',
      dbSchemaVersion: CURRENT_SYNC_SCHEMA_VERSION,
      updatedAt: '2026-06-01T10:00:00.000Z',
    };
    expect(resolveSyncPullMode(validWm, { householdId: 'hh-1' })).toEqual({
      isFullSync: false,
      updatedAfter: '2026-06-01T10:00:00.000Z',
    });
    expect(resolveSyncPullMode(validWm, { householdId: 'hh-1', forceFull: true })).toEqual({
      isFullSync: true,
    });
    expect(
      resolveSyncPullMode({ ...validWm, dbSchemaVersion: 8 }, { householdId: 'hh-1' })
    ).toEqual({ isFullSync: true });
    expect(resolveSyncPullMode(validWm, { householdId: 'hh-other' })).toEqual({
      isFullSync: true,
    });
  });

  it('computes next watermark from the earliest serverTime minus skew buffer', () => {
    const next = computeNextWatermark(
      ['2026-06-01T12:00:08.000Z', '2026-06-01T12:00:05.000Z', undefined],
      '2026-06-01T12:00:00.000Z',
      1000
    );
    expect(next).toBe('2026-06-01T12:00:04.000Z');
  });

  it('passes ?updatedAfter= on incremental sync, preserves untouched rows, applies deletedIds tombstones with cascade cleanup, and advances watermark', async () => {
    const existingWatermark: SyncWatermark = {
      householdId: 'hh-1',
      lastSyncedAt: '2026-06-01T10:00:00.000Z',
      dbSchemaVersion: CURRENT_SYNC_SCHEMA_VERSION,
      updatedAt: '2026-06-01T10:00:00.000Z',
    };

    const { state, local } = createInMemoryLocalDeps({
      vehicles: new Map([
        ['v-1', makeVehicle({ id: 'v-1', name: 'Old Name' })],
        ['v-untouched', makeVehicle({ id: 'v-untouched', name: 'Unchanged Truck' })],
        ['tr-1', makeVehicle({ id: 'tr-1', vehicleType: 'trailer', name: 'Camp Trailer' })],
      ]),
      expenses: new Map([
        ['e-1', makeExpense({ id: 'e-1', towing: true, trailerId: 'tr-1' })],
        ['e-untouched', makeExpense({ id: 'e-untouched', totalCost: 60 })],
      ]),
      watermarks: new Map([['hh-1', existingWatermark]]),
    });

    const api = createMockApiDeps({
      fetchVehiclesRemote: vi.fn(async () => ({
        records: [makeVehicle({ id: 'v-1', name: 'Renamed 2026 Tundra', version: 2 })],
        deletedIds: ['tr-1'],
        serverTime: '2026-06-01T12:00:05.000Z',
      })),
      fetchExpensesRemote: vi.fn(async () => ({
        records: [],
        deletedIds: [],
        serverTime: '2026-06-01T12:00:06.000Z',
      })),
    });

    const result = await executeSyncCycle(
      {},
      { api, local, now: () => '2026-06-01T12:00:07.000Z', skewBufferMs: 1000 }
    );

    expect(result.isFullSync).toBe(false);
    expect(result.hadLocalChanges).toBe(true);
    expect(result.nextWatermark).toBe('2026-06-01T12:00:04.000Z');
    expect(state.watermarks.get('hh-1')?.lastSyncedAt).toBe('2026-06-01T12:00:04.000Z');

    // Every pull endpoint received the household's prior watermark
    expect(api.fetchVehiclesRemote).toHaveBeenCalledWith('', '2026-06-01T10:00:00.000Z');
    expect(api.fetchTripsRemote).toHaveBeenCalledWith('', '2026-06-01T10:00:00.000Z');
    expect(api.fetchExpensesRemote).toHaveBeenCalledWith('', '2026-06-01T10:00:00.000Z');
    expect(api.fetchTiresRemote).toHaveBeenCalledWith('', '2026-06-01T10:00:00.000Z');
    expect(api.fetchMaintenancePlansRemote).toHaveBeenCalledWith('', '2026-06-01T10:00:00.000Z');
    expect(api.fetchVehicleIssuesRemote).toHaveBeenCalledWith('', '2026-06-01T10:00:00.000Z');
    expect(api.fetchChecklistsRemote).toHaveBeenCalledWith('', '2026-06-01T10:00:00.000Z');
    expect(api.fetchAttachmentsRemote).toHaveBeenCalledWith('', {
      updatedAfter: '2026-06-01T10:00:00.000Z',
    });

    // Delta update applied, untouched synced records preserved, trailer tombstone cascaded
    expect(state.vehicles.get('v-1')?.name).toBe('Renamed 2026 Tundra');
    expect(state.vehicles.get('v-untouched')?.name).toBe('Unchanged Truck');
    expect(state.vehicles.has('tr-1')).toBe(false);
    expect(state.expenses.get('e-1')?.trailerId).toBeUndefined();
    expect(state.expenses.get('e-untouched')?.totalCost).toBe(60);
  });

  it('skips snapshot hydration on a quiet incremental sync with zero changes', async () => {
    const { local } = createInMemoryLocalDeps({
      vehicles: new Map([['v-1', makeVehicle({ id: 'v-1' })]]),
      watermarks: new Map([
        [
          'hh-1',
          {
            householdId: 'hh-1',
            lastSyncedAt: '2026-06-01T10:00:00.000Z',
            dbSchemaVersion: CURRENT_SYNC_SCHEMA_VERSION,
            updatedAt: '2026-06-01T10:00:00.000Z',
          },
        ],
      ]),
    });
    const api = createMockApiDeps();

    const result = await executeSyncCycle({}, { api, local });
    expect(result.isFullSync).toBe(false);
    expect(result.hadLocalChanges).toBe(false);
    expect(result.snapshot).toBeUndefined();
  });

  it('falls back to full sync when no watermark exists and prunes stale synced rows', async () => {
    const { state, local } = createInMemoryLocalDeps({
      vehicles: new Map([
        ['v-keep', makeVehicle({ id: 'v-keep', syncStatus: 'synced' })],
        ['v-stale', makeVehicle({ id: 'v-stale', syncStatus: 'synced' })],
      ]),
    });

    const api = createMockApiDeps({
      fetchVehiclesRemote: vi.fn(async () => ({
        records: [makeVehicle({ id: 'v-keep', name: 'Canonical Tundra' })],
        deletedIds: [],
        serverTime: '2026-06-01T15:00:00.000Z',
      })),
    });

    const result = await executeSyncCycle({}, { api, local, skewBufferMs: 1000 });

    expect(result.isFullSync).toBe(true);
    expect(api.fetchVehiclesRemote).toHaveBeenCalledWith('', undefined);
    expect(api.fetchAttachmentsRemote).toHaveBeenCalledWith('', undefined);
    expect(state.vehicles.has('v-keep')).toBe(true);
    expect(state.vehicles.has('v-stale')).toBe(false);
    // Earliest serverTime across all 8 endpoints is 2026-06-01T12:00:05.000Z minus 1000ms skew buffer
    expect(state.watermarks.get('hh-1')?.lastSyncedAt).toBe('2026-06-01T12:00:04.000Z');
  });

  it('does not advance watermark if any pull endpoint fails', async () => {
    const initialWatermark: SyncWatermark = {
      householdId: 'hh-1',
      lastSyncedAt: '2026-06-01T10:00:00.000Z',
      dbSchemaVersion: CURRENT_SYNC_SCHEMA_VERSION,
      updatedAt: '2026-06-01T10:00:00.000Z',
    };
    const { state, local } = createInMemoryLocalDeps({
      watermarks: new Map([['hh-1', initialWatermark]]),
    });
    const api = createMockApiDeps({
      fetchTripsRemote: vi.fn(async () => {
        throw new Error('D1 transient timeout');
      }),
    });

    await expect(executeSyncCycle({}, { api, local })).rejects.toThrow('D1 transient timeout');
    expect(state.watermarks.get('hh-1')?.lastSyncedAt).toBe('2026-06-01T10:00:00.000Z');
  });
});

describe('syncEngine — HTTP 409 conflict preservation & resolution', () => {
  it('surfaces 409 conflicts without silently clobbering local pending edits during pull', async () => {
    const localPending = makeExpense({
      id: 'e-conflict',
      totalCost: 115.5,
      vendor: 'Local Edit Shell',
      version: 2,
      syncStatus: 'pending',
    });
    const serverVersion = makeExpense({
      id: 'e-conflict',
      totalCost: 110.0,
      vendor: 'Spouse Edit Petro-Canada',
      version: 3,
      syncStatus: 'synced',
    });

    const { state, local } = createInMemoryLocalDeps({
      expenses: new Map([['e-conflict', localPending]]),
    });

    const conflict: SyncConflict = {
      entityType: 'expense',
      id: 'e-conflict',
      localVersion: 2,
      serverVersion: 3,
      localRecord: localPending as unknown as Record<string, unknown>,
      serverRecord: serverVersion as unknown as Record<string, unknown>,
    };

    const api = createMockApiDeps({
      upsertExpensesRemote: vi.fn(async () => ({
        syncedIds: [],
        updatedVersions: {},
        conflicts: [conflict],
      })),
      fetchExpensesRemote: vi.fn(async () => ({
        records: [serverVersion],
        deletedIds: [],
        serverTime: '2026-06-01T12:00:05.000Z',
      })),
    });

    const result = await executeSyncCycle({}, { api, local });

    expect(result.conflicts).toHaveLength(1);
    expect(result.conflicts[0].id).toBe('e-conflict');
    expect(result.conflicts[0].localRecord?.vendor).toBe('Local Edit Shell');
    expect(result.conflicts[0].serverRecord.vendor).toBe('Spouse Edit Petro-Canada');

    // Crucial: local pending edit was NOT overwritten by serverVersion during pull!
    const stored = state.expenses.get('e-conflict');
    expect(stored?.syncStatus).toBe('pending');
    expect(stored?.totalCost).toBe(115.5);
    expect(stored?.vendor).toBe('Local Edit Shell');
  });

  it('resolves conflicts cleanly for both keep_local (forceOverwriteIds) and use_server', async () => {
    const localPending = makeExpense({
      id: 'e-conflict',
      totalCost: 115.5,
      version: 2,
      syncStatus: 'pending',
    });
    const serverVersion = makeExpense({
      id: 'e-conflict',
      totalCost: 110.0,
      version: 3,
      syncStatus: 'synced',
    });
    const conflict: SyncConflict = {
      entityType: 'expense',
      id: 'e-conflict',
      localVersion: 2,
      serverVersion: 3,
      localRecord: localPending as unknown as Record<string, unknown>,
      serverRecord: serverVersion as unknown as Record<string, unknown>,
    };

    // 1. keep_local
    const { state: s1, local: l1 } = createInMemoryLocalDeps({
      expenses: new Map([['e-conflict', localPending]]),
    });
    const api1 = createMockApiDeps({
      upsertExpensesRemote: vi.fn(async () => ({
        syncedIds: ['e-conflict'],
        updatedVersions: { 'e-conflict': 4 },
        conflicts: [],
      })),
    });
    const keepRes = await resolveSyncConflictRecord(
      {
        conflict,
        resolution: 'keep_local',
        pin: '',
        isConnected: true,
        getLocalRecord: () => localPending,
      },
      { api: api1, local: l1 }
    );
    expect(keepRes.resolved).toBe(true);
    expect(api1.upsertExpensesRemote).toHaveBeenCalledWith('', [localPending], ['e-conflict']);
    expect(s1.expenses.get('e-conflict')?.version).toBe(4);
    expect(s1.expenses.get('e-conflict')?.syncStatus).toBe('synced');

    // 2. use_server
    const { state: s2, local: l2 } = createInMemoryLocalDeps({
      expenses: new Map([['e-conflict', localPending]]),
    });
    const useServerRes = await resolveSyncConflictRecord(
      {
        conflict,
        resolution: 'use_server',
        pin: '',
        isConnected: true,
        getLocalRecord: () => localPending,
      },
      { local: l2 }
    );
    expect(useServerRes.resolved).toBe(true);
    expect(s2.expenses.get('e-conflict')?.totalCost).toBe(110.0);
    expect(s2.expenses.get('e-conflict')?.version).toBe(3);
    expect(s2.expenses.get('e-conflict')?.syncStatus).toBe('synced');
  });
});

describe('syncEngine — checklist batching & 503 schema-out-of-date handling', () => {
  it('chunks pending checklist templates before runs in batches of 50 to stay within API limits', async () => {
    const templates = new Map<string, ChecklistTemplate>();
    const runs = new Map<string, ChecklistRun>();

    for (let i = 0; i < 65; i += 1) {
      const id = `tpl-${i}`;
      templates.set(id, {
        id,
        householdId: 'hh-1',
        title: `Template ${i}`,
        category: 'seasonal',
        assetScope: 'all',
        itemsJson: '[]',
        isPreset: false,
        version: 1,
        syncStatus: 'pending',
        createdAt: '2026-06-01T00:00:00.000Z',
        updatedAt: '2026-06-01T00:00:00.000Z',
      });
    }
    for (let i = 0; i < 55; i += 1) {
      const id = `run-${i}`;
      runs.set(id, {
        id,
        householdId: 'hh-1',
        templateId: 'tpl-0',
        vehicleId: 'v-1',
        title: `Run ${i}`,
        status: 'in_progress',
        startedDate: '2026-06-01',
        resultsJson: '[]',
        notes: '',
        completedBy: 'Michael',
        version: 1,
        syncStatus: 'pending',
        createdAt: '2026-06-01T00:00:00.000Z',
        updatedAt: '2026-06-01T00:00:00.000Z',
      });
    }

    const { state, local } = createInMemoryLocalDeps({
      checklistTemplates: templates,
      checklistRuns: runs,
    });

    const callOrder: { templates: number; runs: number }[] = [];
    const api = createMockApiDeps({
      upsertChecklistsRemote: vi.fn(async (_pin, payload) => {
        const tList: ChecklistTemplate[] = payload.templates || [];
        const rList: ChecklistRun[] = payload.runs || [];
        callOrder.push({ templates: tList.length, runs: rList.length });
        return {
          syncedTemplateIds: tList.map((t) => t.id),
          syncedRunIds: rList.map((r) => r.id),
          updatedTemplateVersions: Object.fromEntries(tList.map((t) => [t.id, 2])),
          updatedRunVersions: Object.fromEntries(rList.map((r) => [r.id, 2])),
          conflicts: [],
        };
      }),
    });

    await executeSyncCycle({}, { api, local });

    // Templates pushed in 2 chunks (50, 15) BEFORE runs pushed in 2 chunks (50, 5)
    expect(callOrder).toEqual([
      { templates: 50, runs: 0 },
      { templates: 15, runs: 0 },
      { templates: 0, runs: 50 },
      { templates: 0, runs: 5 },
    ]);
    expect(Array.from(state.checklistTemplates.values()).every((t) => t.syncStatus === 'synced')).toBe(
      true
    );
    expect(Array.from(state.checklistRuns.values()).every((r) => r.syncStatus === 'synced')).toBe(
      true
    );
  });

  it('halts sync without advancing watermark on 503 SCHEMA_OUT_OF_DATE and formats migration hint clearly', async () => {
    const initialWatermark: SyncWatermark = {
      householdId: 'hh-1',
      lastSyncedAt: '2026-06-01T10:00:00.000Z',
      dbSchemaVersion: CURRENT_SYNC_SCHEMA_VERSION,
      updatedAt: '2026-06-01T10:00:00.000Z',
    };
    const { state, local } = createInMemoryLocalDeps({
      watermarks: new Map([['hh-1', initialWatermark]]),
    });

    const schemaError = new ApiError(
      'Database table "checklist_templates" is missing on /api/checklists.',
      503,
      {
        code: 'SCHEMA_OUT_OF_DATE',
        hint: 'Apply pending Cloudflare D1 migrations with: wrangler d1 migrations apply rigstats-db --remote',
        endpoint: '/api/checklists',
      }
    );

    const api = createMockApiDeps({
      fetchChecklistsRemote: vi.fn(async () => {
        throw schemaError;
      }),
    });

    let caught: unknown;
    try {
      await executeSyncCycle({}, { api, local });
    } catch (err) {
      caught = err;
    }

    expect(caught).toBeInstanceOf(ApiError);
    expect(state.watermarks.get('hh-1')?.lastSyncedAt).toBe('2026-06-01T10:00:00.000Z');
    const formatted = formatApiErrorMessage(caught);
    expect(formatted).toContain('checklist_templates');
    expect(formatted).toContain('wrangler d1 migrations apply rigstats-db --remote');
  });
});

