import React, { createContext, useCallback, useContext, useMemo, useRef } from 'react';
import {
  DEMO_HOUSEHOLD_ID,
  buildHouseholdBackupJson,
  clearDemoHistoryBundle,
  mergeBundlesById,
  parseAndNormalizeHouseholdBackup,
  resetDemoBundle,
  type BackupImportResult,
} from '../../services/backupService';
import {
  deletePendingAttachmentBlobLocal,
  putAttachmentsBulkLocal,
  putChecklistRunsBulkLocal,
  putChecklistTemplatesBulkLocal,
  putExpensesBulkLocal,
  putMaintenancePlansBulkLocal,
  putPartsInventoryBulkLocal,
  putTireEventsBulkLocal,
  putTireSetsBulkLocal,
  putTripsBulkLocal,
  putVehicleIssuesBulkLocal,
  putVehiclesBulkLocal,
  putWearItemsBulkLocal,
} from '../../services/localDb';
import type {
  Attachment,
  ChecklistRun,
  ChecklistTemplate,
  Expense,
  MaintenancePlanItem,
  PartInventoryItem,
  TireEvent,
  TireSet,
  Trip,
  VehicleIssue,
  WearItem,
} from '../../types';
import { useSyncBridge, useUiPreferences } from '../SyncContext';

export function normalizeFilesArg(input?: File | File[] | null): File[] {
  if (!input) return [];
  return Array.isArray(input) ? input.filter(Boolean) : [input];
}

export interface EntitySliceHandle<T> {
  get: () => T[];
  set: (next: T[]) => void;
}

export interface RecordsBridgeApi {
  // Slice registration (called synchronously during render by each entity provider)
  registerExpensesSlice: (slice: EntitySliceHandle<Expense>) => void;
  registerTripsSlice: (slice: EntitySliceHandle<Trip>) => void;
  registerTireSetsSlice: (slice: EntitySliceHandle<TireSet>) => void;
  registerTireEventsSlice: (slice: EntitySliceHandle<TireEvent>) => void;
  registerMaintenancePlansSlice: (slice: EntitySliceHandle<MaintenancePlanItem>) => void;
  registerVehicleIssuesSlice: (slice: EntitySliceHandle<VehicleIssue>) => void;
  registerChecklistTemplatesSlice: (slice: EntitySliceHandle<ChecklistTemplate>) => void;
  registerChecklistRunsSlice: (slice: EntitySliceHandle<ChecklistRun>) => void;
  registerAttachmentsSlice: (slice: EntitySliceHandle<Attachment>) => void;
  registerWearItemsSlice: (slice: EntitySliceHandle<WearItem>) => void;
  registerPartsInventorySlice: (slice: EntitySliceHandle<PartInventoryItem>) => void;

  // Cross-entity hook registration
  registerMaintenancePlanSyncer: (
    fn: (expense: Expense) => Promise<MaintenancePlanItem[]>
  ) => void;
  registerIssueResolver: (
    fn: (expense: Expense, issueIds?: string[]) => Promise<VehicleIssue[]>
  ) => void;
  registerTireRotationSyncer: (fn: (expense: Expense) => Promise<TireEvent[]>) => void;

  // Cross-entity readers & writers
  getExpenses: () => Expense[];
  setExpenses: (next: Expense[]) => void;
  getTrips: () => Trip[];
  setTrips: (next: Trip[]) => void;
  getTireSets: () => TireSet[];
  setTireSets: (next: TireSet[]) => void;
  getTireEvents: () => TireEvent[];
  setTireEvents: (next: TireEvent[]) => void;
  getMaintenancePlans: () => MaintenancePlanItem[];
  setMaintenancePlans: (next: MaintenancePlanItem[]) => void;
  getVehicleIssues: () => VehicleIssue[];
  setVehicleIssues: (next: VehicleIssue[]) => void;
  getChecklistTemplates: () => ChecklistTemplate[];
  setChecklistTemplates: (next: ChecklistTemplate[]) => void;
  getChecklistRuns: () => ChecklistRun[];
  setChecklistRuns: (next: ChecklistRun[]) => void;
  getAttachments: () => Attachment[];
  setAttachments: (next: Attachment[]) => void;
  getWearItems: () => WearItem[];
  setWearItems: (next: WearItem[]) => void;
  getPartsInventory: () => PartInventoryItem[];
  setPartsInventory: (next: PartInventoryItem[]) => void;

  // Cross-entity side effects
  syncMaintenancePlansForExpense: (expense: Expense) => Promise<MaintenancePlanItem[]>;
  resolveVehicleIssuesForExpense: (
    expense: Expense,
    issueIds?: string[]
  ) => Promise<VehicleIssue[]>;
  syncTireRotationForExpense: (expense: Expense) => Promise<TireEvent[]>;
}

export interface RecordsBackupContextValue {
  exportHouseholdBackupJson: () => string;
  importHouseholdBackupJson: (rawJson: string) => Promise<BackupImportResult>;
  clearDemoHistory: () => void;
  resetDemoHistory: () => void;
}

const RecordsBridgeContext = createContext<RecordsBridgeApi | null>(null);
const RecordsBackupContext = createContext<RecordsBackupContextValue | null>(null);

export const RecordsBridgeProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const syncBridge = useSyncBridge();
  const { pushToast } = useUiPreferences();

  const expensesSliceRef = useRef<EntitySliceHandle<Expense> | null>(null);
  const tripsSliceRef = useRef<EntitySliceHandle<Trip> | null>(null);
  const tireSetsSliceRef = useRef<EntitySliceHandle<TireSet> | null>(null);
  const tireEventsSliceRef = useRef<EntitySliceHandle<TireEvent> | null>(null);
  const maintenancePlansSliceRef = useRef<EntitySliceHandle<MaintenancePlanItem> | null>(null);
  const vehicleIssuesSliceRef = useRef<EntitySliceHandle<VehicleIssue> | null>(null);
  const checklistTemplatesSliceRef = useRef<EntitySliceHandle<ChecklistTemplate> | null>(null);
  const checklistRunsSliceRef = useRef<EntitySliceHandle<ChecklistRun> | null>(null);
  const attachmentsSliceRef = useRef<EntitySliceHandle<Attachment> | null>(null);
  const wearItemsSliceRef = useRef<EntitySliceHandle<WearItem> | null>(null);
  const partsInventorySliceRef = useRef<EntitySliceHandle<PartInventoryItem> | null>(null);

  const syncPlansFnRef = useRef<((expense: Expense) => Promise<MaintenancePlanItem[]>) | null>(
    null
  );
  const resolveIssuesFnRef = useRef<
    ((expense: Expense, issueIds?: string[]) => Promise<VehicleIssue[]>) | null
  >(null);
  const syncTireRotationFnRef = useRef<((expense: Expense) => Promise<TireEvent[]>) | null>(null);

  const api = useMemo<RecordsBridgeApi>(
    () => ({
      registerExpensesSlice: (slice) => {
        expensesSliceRef.current = slice;
      },
      registerTripsSlice: (slice) => {
        tripsSliceRef.current = slice;
      },
      registerTireSetsSlice: (slice) => {
        tireSetsSliceRef.current = slice;
      },
      registerTireEventsSlice: (slice) => {
        tireEventsSliceRef.current = slice;
      },
      registerMaintenancePlansSlice: (slice) => {
        maintenancePlansSliceRef.current = slice;
      },
      registerVehicleIssuesSlice: (slice) => {
        vehicleIssuesSliceRef.current = slice;
      },
      registerChecklistTemplatesSlice: (slice) => {
        checklistTemplatesSliceRef.current = slice;
      },
      registerChecklistRunsSlice: (slice) => {
        checklistRunsSliceRef.current = slice;
      },
      registerAttachmentsSlice: (slice) => {
        attachmentsSliceRef.current = slice;
      },
      registerWearItemsSlice: (slice) => {
        wearItemsSliceRef.current = slice;
      },
      registerPartsInventorySlice: (slice) => {
        partsInventorySliceRef.current = slice;
      },
      registerMaintenancePlanSyncer: (fn) => {
        syncPlansFnRef.current = fn;
      },
      registerIssueResolver: (fn) => {
        resolveIssuesFnRef.current = fn;
      },
      registerTireRotationSyncer: (fn) => {
        syncTireRotationFnRef.current = fn;
      },
      getExpenses: () => expensesSliceRef.current?.get() ?? [],
      setExpenses: (next) => expensesSliceRef.current?.set(next),
      getTrips: () => tripsSliceRef.current?.get() ?? [],
      setTrips: (next) => tripsSliceRef.current?.set(next),
      getTireSets: () => tireSetsSliceRef.current?.get() ?? [],
      setTireSets: (next) => tireSetsSliceRef.current?.set(next),
      getTireEvents: () => tireEventsSliceRef.current?.get() ?? [],
      setTireEvents: (next) => tireEventsSliceRef.current?.set(next),
      getMaintenancePlans: () => maintenancePlansSliceRef.current?.get() ?? [],
      setMaintenancePlans: (next) => maintenancePlansSliceRef.current?.set(next),
      getVehicleIssues: () => vehicleIssuesSliceRef.current?.get() ?? [],
      setVehicleIssues: (next) => vehicleIssuesSliceRef.current?.set(next),
      getChecklistTemplates: () => checklistTemplatesSliceRef.current?.get() ?? [],
      setChecklistTemplates: (next) => checklistTemplatesSliceRef.current?.set(next),
      getChecklistRuns: () => checklistRunsSliceRef.current?.get() ?? [],
      setChecklistRuns: (next) => checklistRunsSliceRef.current?.set(next),
      getAttachments: () => attachmentsSliceRef.current?.get() ?? [],
      setAttachments: (next) => attachmentsSliceRef.current?.set(next),
      getWearItems: () => wearItemsSliceRef.current?.get() ?? [],
      setWearItems: (next) => wearItemsSliceRef.current?.set(next),
      getPartsInventory: () => partsInventorySliceRef.current?.get() ?? [],
      setPartsInventory: (next) => partsInventorySliceRef.current?.set(next),
      syncMaintenancePlansForExpense: async (expense) =>
        syncPlansFnRef.current
          ? syncPlansFnRef.current(expense)
          : maintenancePlansSliceRef.current?.get() ?? [],
      resolveVehicleIssuesForExpense: async (expense, issueIds) =>
        resolveIssuesFnRef.current
          ? resolveIssuesFnRef.current(expense, issueIds)
          : vehicleIssuesSliceRef.current?.get() ?? [],
      syncTireRotationForExpense: async (expense) =>
        syncTireRotationFnRef.current
          ? syncTireRotationFnRef.current(expense)
          : tireEventsSliceRef.current?.get() ?? [],
    }),
    []
  );

  // Connect the composed entity sub-providers to SyncBridgeContext
  syncBridge.registerRecordsHandler({
    applyRecords: (bundle) => {
      api.setExpenses(bundle.expenses);
      api.setTrips(bundle.trips);
      api.setTireSets(bundle.tireSets);
      api.setTireEvents(bundle.tireEvents);
      api.setMaintenancePlans(bundle.maintenancePlans);
      api.setVehicleIssues(bundle.vehicleIssues);
      api.setChecklistTemplates(bundle.checklistTemplates);
      api.setChecklistRuns(bundle.checklistRuns);
      api.setAttachments(bundle.attachments);
      api.setWearItems(bundle.wearItems);
      api.setPartsInventory(bundle.partsInventory);
    },
    getRecordsBundle: () => ({
      expenses: api.getExpenses(),
      trips: api.getTrips(),
      tireSets: api.getTireSets(),
      tireEvents: api.getTireEvents(),
      maintenancePlans: api.getMaintenancePlans(),
      vehicleIssues: api.getVehicleIssues(),
      checklistTemplates: api.getChecklistTemplates(),
      checklistRuns: api.getChecklistRuns(),
      attachments: api.getAttachments(),
      wearItems: api.getWearItems(),
      partsInventory: api.getPartsInventory(),
    }),
    getRecordByTypeAndId: (entityType, id) => {
      if (entityType === 'trip') return api.getTrips().find((t) => t.id === id);
      if (entityType === 'expense') return api.getExpenses().find((e) => e.id === id);
      if (entityType === 'tireSet') return api.getTireSets().find((s) => s.id === id);
      if (entityType === 'tireEvent') return api.getTireEvents().find((ev) => ev.id === id);
      if (entityType === 'maintenancePlan') {
        return api.getMaintenancePlans().find((p) => p.id === id);
      }
      if (entityType === 'vehicleIssue') {
        return api.getVehicleIssues().find((i) => i.id === id);
      }
      if (entityType === 'checklistTemplate') {
        return api.getChecklistTemplates().find((t) => t.id === id);
      }
      if (entityType === 'checklistRun') {
        return api.getChecklistRuns().find((r) => r.id === id);
      }
      if (entityType === 'wearItem') {
        return api.getWearItems().find((w) => w.id === id);
      }
      if (entityType === 'partInventory') {
        return api.getPartsInventory().find((p) => p.id === id);
      }
      return undefined;
    },
    getLinkedAttachmentsForVehicle: (vehicleId) => {
      const removedIssueIds = new Set(
        api
          .getVehicleIssues()
          .filter((i) => i.vehicleId === vehicleId)
          .map((i) => i.id)
      );
      return api
        .getAttachments()
        .filter(
          (a) =>
            (a.entityType === 'vehicle' && a.entityId === vehicleId) ||
            (a.entityType === 'issue' && removedIssueIds.has(a.entityId))
        );
    },
    cascadeRemoveVehicleInDemo: async (vehicleId, isTrailer) => {
      const currentIssues = api.getVehicleIssues();
      const currentAttachments = api.getAttachments();
      const currentTrips = api.getTrips();
      const currentExpenses = api.getExpenses();
      const currentTemplates = api.getChecklistTemplates();
      const currentRuns = api.getChecklistRuns();
      const currentWearItems = api.getWearItems();
      const currentPartsInventory = api.getPartsInventory();

      const removedIssueIds = new Set(
        currentIssues.filter((i) => i.vehicleId === vehicleId).map((i) => i.id)
      );
      const linkedAtts = currentAttachments.filter(
        (a) =>
          (a.entityType === 'vehicle' && a.entityId === vehicleId) ||
          (a.entityType === 'issue' && removedIssueIds.has(a.entityId))
      );
      for (const a of linkedAtts) {
        await deletePendingAttachmentBlobLocal(a.id).catch(() => undefined);
      }
      const nextIssues = currentIssues.filter((i) => i.vehicleId !== vehicleId);
      const nextChecklistRuns = currentRuns.filter((r) => r.vehicleId !== vehicleId);
      const nextChecklistTemplates = currentTemplates.map((t) =>
        t.vehicleId === vehicleId ? { ...t, vehicleId: undefined } : t
      );
      const nextWearItems = currentWearItems.filter((w) => w.vehicleId !== vehicleId);
      const nextPartsInventory = currentPartsInventory.map((p) =>
        p.vehicleId === vehicleId ? { ...p, vehicleId: undefined } : p
      );
      const nextAttachments = currentAttachments.filter(
        (a) =>
          !(a.entityType === 'vehicle' && a.entityId === vehicleId) &&
          !(a.entityType === 'issue' && removedIssueIds.has(a.entityId))
      );
      let nextTrips = currentTrips;
      let nextExpenses = currentExpenses;
      if (isTrailer) {
        nextTrips = currentTrips.map((t) =>
          t.trailerId === vehicleId ? { ...t, trailerId: undefined } : t
        );
        nextExpenses = currentExpenses.map((e) =>
          e.trailerId === vehicleId ? { ...e, trailerId: undefined } : e
        );
      }

      api.setTrips(nextTrips);
      api.setExpenses(nextExpenses);
      api.setVehicleIssues(nextIssues);
      api.setChecklistTemplates(nextChecklistTemplates);
      api.setChecklistRuns(nextChecklistRuns);
      api.setAttachments(nextAttachments);
      api.setWearItems(nextWearItems);
      api.setPartsInventory(nextPartsInventory);

      syncBridge.persistDemoSnapshot({
        trips: nextTrips,
        expenses: nextExpenses,
        vehicleIssues: nextIssues,
        checklistTemplates: nextChecklistTemplates,
        checklistRuns: nextChecklistRuns,
        attachments: nextAttachments,
        wearItems: nextWearItems,
        partsInventory: nextPartsInventory,
      });
    },
  });

  // Backup JSON Export / Restore & Demo History Controls
  const exportHouseholdBackupJson = useCallback((): string => {
    const { mode, profile } = syncBridge.getSession();
    return buildHouseholdBackupJson({
      mode,
      householdName: profile.householdName ?? undefined,
      bundle: syncBridge.getFullBundleFromState(),
    });
  }, [syncBridge]);

  const importHouseholdBackupJson = useCallback(
    async (rawJson: string): Promise<BackupImportResult> => {
      const { mode, profile, isOnline, isConnected, driverDisplayName } = syncBridge.getSession();
      const targetHouseholdId =
        mode === 'demo' ? DEMO_HOUSEHOLD_ID : profile.householdId || 'pending-household';
      const targetSyncStatus = mode === 'demo' ? ('synced' as const) : ('pending' as const);

      const { bundle: migrated, counts } = parseAndNormalizeHouseholdBackup(rawJson, {
        targetHouseholdId,
        targetSyncStatus,
        driverDisplayName,
      });

      if (mode === 'demo') {
        const merged = mergeBundlesById(syncBridge.getFullBundleFromState(), migrated);
        syncBridge.applyFullBundleToState(merged);
        syncBridge.persistDemoSnapshot(merged);
      } else {
        await putVehiclesBulkLocal(migrated.vehicles);
        await putTripsBulkLocal(migrated.trips);
        await putExpensesBulkLocal(migrated.expenses);
        await putTireSetsBulkLocal(migrated.tireSets);
        await putTireEventsBulkLocal(migrated.tireEvents);
        await putMaintenancePlansBulkLocal(migrated.maintenancePlans);
        await putVehicleIssuesBulkLocal(migrated.vehicleIssues);
        await putChecklistTemplatesBulkLocal(migrated.checklistTemplates);
        await putChecklistRunsBulkLocal(migrated.checklistRuns);
        await putAttachmentsBulkLocal(migrated.attachments);
        await putWearItemsBulkLocal(migrated.wearItems);
        await putPartsInventoryBulkLocal(migrated.partsInventory);
        await syncBridge.refreshFromIndexedDb();
        if (isOnline && isConnected) {
          void syncBridge.triggerBackgroundSync({ silent: true });
        }
      }

      pushToast(
        `Restored ${counts.vehicles} assets, ${counts.expenses} expenses, ${counts.trips} trips${
          counts.vehicleIssues > 0 ? `, ${counts.vehicleIssues} issues` : ''
        }${
          counts.checklistTemplates > 0 || counts.checklistRuns > 0
            ? `, ${counts.checklistTemplates} checklists`
            : ''
        }${counts.wearItems > 0 ? `, ${counts.wearItems} wear trackers` : ''}${
          counts.partsInventory > 0 ? `, ${counts.partsInventory} parts` : ''
        }${counts.attachments > 0 ? `, ${counts.attachments} attachments` : ''}.`
      );

      return counts;
    },
    [syncBridge, pushToast]
  );

  const clearDemoHistory = useCallback(() => {
    void clearDemoHistoryBundle(syncBridge.getFullBundleFromState()).then((empty) => {
      api.setExpenses(empty.expenses);
      api.setTrips(empty.trips);
      api.setVehicleIssues(empty.vehicleIssues);
      pushToast('Cleared sample expense & trip history.', 'info');
    });
  }, [api, syncBridge, pushToast]);

  const resetDemoHistory = useCallback(() => {
    void resetDemoBundle().then((fresh) => {
      syncBridge.applyFullBundleToState(fresh);
      pushToast(
        'Restored 12-month sample history, trailer, trips, tire sets, plans, issues, and checklists.'
      );
    });
  }, [syncBridge, pushToast]);

  const backupValue = useMemo<RecordsBackupContextValue>(
    () => ({
      exportHouseholdBackupJson,
      importHouseholdBackupJson,
      clearDemoHistory,
      resetDemoHistory,
    }),
    [exportHouseholdBackupJson, importHouseholdBackupJson, clearDemoHistory, resetDemoHistory]
  );

  return (
    <RecordsBridgeContext.Provider value={api}>
      <RecordsBackupContext.Provider value={backupValue}>{children}</RecordsBackupContext.Provider>
    </RecordsBridgeContext.Provider>
  );
};

export function useRecordsBridge(): RecordsBridgeApi {
  const ctx = useContext(RecordsBridgeContext);
  if (!ctx) throw new Error('useRecordsBridge must be used inside RecordsBridgeProvider');
  return ctx;
}

export function useRecordsBackup(): RecordsBackupContextValue {
  const ctx = useContext(RecordsBackupContext);
  if (!ctx) throw new Error('useRecordsBackup must be used inside RecordsBridgeProvider');
  return ctx;
}
