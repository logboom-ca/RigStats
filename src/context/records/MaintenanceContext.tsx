import React, { createContext, useCallback, useContext, useMemo, useRef, useState } from 'react';
import { DEMO_HOUSEHOLD_ID, generateUuid } from '../../services/backupService';
import {
  deleteMaintenancePlanLocal,
  putMaintenancePlanLocal,
  putMaintenancePlansBulkLocal,
  putPendingDeleteLocal,
  sortMaintenancePlans,
} from '../../services/localDb';
import {
  resolveMaintenanceTriggerMode,
  type Expense,
  type MaintenancePlanItem,
  type MaintenancePlanItemDraft,
  type MaintenancePlanPreset,
} from '../../types';
import { useSyncBridge, useUiPreferences } from '../SyncContext';
import { useRecordsBridge } from './RecordsBridgeContext';

export interface MaintenanceContextValue {
  maintenancePlans: MaintenancePlanItem[];
  addMaintenancePlanItem: (draft: MaintenancePlanItemDraft) => Promise<string>;
  editMaintenancePlanItem: (
    itemId: string,
    draft: Partial<MaintenancePlanItemDraft>
  ) => Promise<void>;
  removeMaintenancePlanItem: (itemId: string) => Promise<void>;
  applyMaintenancePreset: (
    vehicleId: string,
    preset: MaintenancePlanPreset,
    options?: { replaceExisting?: boolean; preserveCustomItems?: boolean }
  ) => Promise<number>;
}

const MaintenanceContext = createContext<MaintenanceContextValue | null>(null);

export const MaintenanceProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const bridge = useSyncBridge();
  const recordsBridge = useRecordsBridge();
  const { pushToast } = useUiPreferences();

  const [maintenancePlans, setMaintenancePlans] = useState<MaintenancePlanItem[]>([]);
  const maintenancePlansRef = useRef<MaintenancePlanItem[]>(maintenancePlans);
  maintenancePlansRef.current = maintenancePlans;

  recordsBridge.registerMaintenancePlansSlice({
    get: () => maintenancePlansRef.current,
    set: (next) => {
      maintenancePlansRef.current = next;
      setMaintenancePlans(next);
    },
  });

  const syncMaintenancePlansForExpense = useCallback(
    async (expense: Expense): Promise<MaintenancePlanItem[]> => {
      if (
        expense.type !== 'maintenance' ||
        !expense.maintenancePlanIds ||
        expense.maintenancePlanIds.length === 0
      ) {
        return maintenancePlansRef.current;
      }

      const { mode } = bridge.getSession();
      const now = new Date().toISOString();
      const targetIds = new Set(expense.maintenancePlanIds);
      const toUpdate: MaintenancePlanItem[] = [];

      const nextPlans = maintenancePlansRef.current.map((item) => {
        if (!targetIds.has(item.id) || item.vehicleId !== expense.vehicleId) return item;
        const updated: MaintenancePlanItem = {
          ...item,
          lastDoneOdometer:
            expense.odometer > 0
              ? Math.max(expense.odometer, item.lastDoneOdometer || 0)
              : item.lastDoneOdometer,
          lastDoneDate: expense.date || item.lastDoneDate,
          overrideNextDueOdometer: undefined,
          overrideNextDueDate: undefined,
          snoozedUntil: undefined,
          updatedAt: now,
          syncStatus: mode === 'demo' ? 'synced' : 'pending',
        };
        toUpdate.push(updated);
        return updated;
      });

      if (toUpdate.length === 0) return maintenancePlansRef.current;

      if (mode === 'demo') {
        const sorted = sortMaintenancePlans(nextPlans);
        maintenancePlansRef.current = sorted;
        setMaintenancePlans(sorted);
        return sorted;
      }

      await putMaintenancePlansBulkLocal(toUpdate);
      return nextPlans;
    },
    [bridge]
  );

  recordsBridge.registerMaintenancePlanSyncer(syncMaintenancePlansForExpense);

  const addMaintenancePlanItem = useCallback(
    async (draft: MaintenancePlanItemDraft): Promise<string> => {
      const { mode, profile, isOnline, isConnected } = bridge.getSession();
      const now = new Date().toISOString();
      const id = generateUuid();
      const normalizedTriggerMode = resolveMaintenanceTriggerMode(draft);

      if (mode === 'demo') {
        const nextItem: MaintenancePlanItem = {
          ...draft,
          triggerMode: normalizedTriggerMode,
          id,
          householdId: DEMO_HOUSEHOLD_ID,
          version: 1,
          syncStatus: 'synced',
          createdAt: now,
          updatedAt: now,
        };
        const nextPlans = sortMaintenancePlans([...maintenancePlansRef.current, nextItem]);
        maintenancePlansRef.current = nextPlans;
        setMaintenancePlans(nextPlans);
        bridge.persistDemoSnapshot({ maintenancePlans: nextPlans });
        pushToast(`Added "${draft.title}" to maintenance plan.`);
        return id;
      }

      const nextItem: MaintenancePlanItem = {
        ...draft,
        triggerMode: normalizedTriggerMode,
        id,
        householdId: profile.householdId || 'pending-household',
        version: 1,
        syncStatus: 'pending',
        createdAt: now,
        updatedAt: now,
      };
      await putMaintenancePlanLocal(nextItem);
      await bridge.refreshFromIndexedDb();

      if (isOnline && isConnected) {
        pushToast(`Added "${draft.title}" — syncing…`);
        void bridge.triggerBackgroundSync({ silent: true });
      } else {
        pushToast(`Added "${draft.title}" offline — queued for sync.`, 'info');
      }
      return id;
    },
    [bridge, pushToast]
  );

  const editMaintenancePlanItem = useCallback(
    async (itemId: string, draft: Partial<MaintenancePlanItemDraft>) => {
      const { mode, isOnline, isConnected } = bridge.getSession();
      const now = new Date().toISOString();
      const existing = maintenancePlansRef.current.find((p) => p.id === itemId);
      if (!existing) return;

      const merged: MaintenancePlanItem = {
        ...existing,
        ...draft,
        updatedAt: now,
        syncStatus: mode === 'demo' ? 'synced' : 'pending',
      };
      if ('snoozedUntil' in draft && !draft.snoozedUntil) {
        delete merged.snoozedUntil;
      }
      const updated: MaintenancePlanItem = {
        ...merged,
        triggerMode: resolveMaintenanceTriggerMode(merged),
      };

      if (mode === 'demo') {
        const nextPlans = sortMaintenancePlans(
          maintenancePlansRef.current.map((p) => (p.id === itemId ? updated : p))
        );
        maintenancePlansRef.current = nextPlans;
        setMaintenancePlans(nextPlans);
        bridge.persistDemoSnapshot({ maintenancePlans: nextPlans });
        pushToast('Maintenance plan item updated.');
        return;
      }

      await putMaintenancePlanLocal(updated);
      await bridge.refreshFromIndexedDb();

      if (isOnline && isConnected) {
        pushToast('Maintenance plan item updated.');
        void bridge.triggerBackgroundSync({ silent: true });
      } else {
        pushToast('Plan update saved offline — queued for sync.', 'info');
      }
    },
    [bridge, pushToast]
  );

  const removeMaintenancePlanItem = useCallback(
    async (itemId: string) => {
      const { mode, isOnline, isConnected } = bridge.getSession();
      if (mode === 'demo') {
        const nextPlans = maintenancePlansRef.current.filter((p) => p.id !== itemId);
        maintenancePlansRef.current = nextPlans;
        setMaintenancePlans(nextPlans);
        bridge.persistDemoSnapshot({ maintenancePlans: nextPlans });
        pushToast('Maintenance item removed.', 'info');
        return;
      }

      await deleteMaintenancePlanLocal(itemId);
      await putPendingDeleteLocal('maintenancePlan', itemId);
      await bridge.refreshFromIndexedDb();

      if (isOnline && isConnected) {
        pushToast('Maintenance item removed.', 'info');
        void bridge.triggerBackgroundSync({ silent: true });
      } else {
        pushToast('Maintenance item removed offline — queued for sync.', 'info');
      }
    },
    [bridge, pushToast]
  );

  const applyMaintenancePreset = useCallback(
    async (
      vehicleId: string,
      preset: MaintenancePlanPreset,
      options?: { replaceExisting?: boolean; preserveCustomItems?: boolean }
    ): Promise<number> => {
      const { mode, profile, isOnline, isConnected } = bridge.getSession();
      const now = new Date().toISOString();
      const replaceExisting = options?.replaceExisting !== false;
      const preserveCustomItems = options?.preserveCustomItems === true;
      const existingForVehicle = maintenancePlansRef.current.filter(
        (p) => p.vehicleId === vehicleId
      );
      const toRemove = replaceExisting
        ? existingForVehicle.filter((p) => (preserveCustomItems ? Boolean(p.presetId) : true))
        : [];
      const toRemoveIds = new Set(toRemove.map((p) => p.id));
      const keptForVehicle = existingForVehicle.filter((p) => !toRemoveIds.has(p.id));
      const householdId =
        mode === 'demo' ? DEMO_HOUSEHOLD_ID : profile.householdId || 'pending-household';
      const syncStatus = mode === 'demo' ? ('synced' as const) : ('pending' as const);

      const startOrder = replaceExisting ? 0 : existingForVehicle.length;
      const created: MaintenancePlanItem[] = preset.items.map((tpl, idx) => ({
        id: generateUuid(),
        householdId,
        vehicleId,
        presetId: preset.id,
        title: tpl.title,
        subCategory: tpl.subCategory,
        intervalKm: tpl.intervalKm,
        intervalMonths: tpl.intervalMonths,
        triggerMode: resolveMaintenanceTriggerMode(tpl),
        matchKeywords: tpl.matchKeywords,
        notes: tpl.notes,
        isEnabled: true,
        sortOrder: startOrder + idx,
        version: 1,
        syncStatus,
        createdAt: now,
        updatedAt: now,
      }));

      if (mode === 'demo') {
        const remaining = maintenancePlansRef.current.filter((p) => !toRemoveIds.has(p.id));
        const nextPlans = sortMaintenancePlans([...remaining, ...created]);
        maintenancePlansRef.current = nextPlans;
        setMaintenancePlans(nextPlans);
        bridge.persistDemoSnapshot({ maintenancePlans: nextPlans });
        pushToast(
          preserveCustomItems && keptForVehicle.length > 0
            ? `Switched to ${preset.name} (${created.length} intervals; kept ${keptForVehicle.length} custom).`
            : `Applied ${preset.name} (${created.length} intervals).`
        );
        return created.length;
      }

      if (toRemove.length > 0) {
        for (const old of toRemove) {
          await deleteMaintenancePlanLocal(old.id);
          await putPendingDeleteLocal('maintenancePlan', old.id);
        }
      }
      await putMaintenancePlansBulkLocal(created);
      await bridge.refreshFromIndexedDb();

      if (isOnline && isConnected) {
        pushToast(`Applied ${preset.name} — syncing…`);
        void bridge.triggerBackgroundSync({ silent: true });
      } else {
        pushToast(`Applied ${preset.name} offline — queued for sync.`, 'info');
      }
      return created.length;
    },
    [bridge, pushToast]
  );

  const value = useMemo<MaintenanceContextValue>(
    () => ({
      maintenancePlans,
      addMaintenancePlanItem,
      editMaintenancePlanItem,
      removeMaintenancePlanItem,
      applyMaintenancePreset,
    }),
    [
      maintenancePlans,
      addMaintenancePlanItem,
      editMaintenancePlanItem,
      removeMaintenancePlanItem,
      applyMaintenancePreset,
    ]
  );

  return <MaintenanceContext.Provider value={value}>{children}</MaintenanceContext.Provider>;
};

export function useMaintenance(): MaintenanceContextValue {
  const ctx = useContext(MaintenanceContext);
  if (!ctx) throw new Error('useMaintenance must be used inside MaintenanceProvider');
  return ctx;
}
