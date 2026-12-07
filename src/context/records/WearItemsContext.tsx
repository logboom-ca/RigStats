import React, { createContext, useCallback, useContext, useMemo, useRef, useState } from 'react';
import { appendWearReadingToJson, serializeWearReadings } from '../../domain/wear';
import { DEMO_HOUSEHOLD_ID, generateUuid } from '../../services/backupService';
import {
  deleteWearItemLocal,
  putPendingDeleteLocal,
  putWearItemLocal,
  putWearItemsBulkLocal,
  sortWearItems,
} from '../../services/localDb';
import type { WearItem, WearItemDraft, WearItemReadingEntry } from '../../types';
import { useSyncBridge, useUiPreferences } from '../SyncContext';
import { useRecordsBridge } from './RecordsBridgeContext';

export interface WearItemsContextValue {
  wearItems: WearItem[];
  addWearItem: (draft: WearItemDraft) => Promise<string>;
  editWearItem: (wearItemId: string, draft: Partial<WearItemDraft>) => Promise<void>;
  removeWearItem: (wearItemId: string) => Promise<void>;
  appendWearReading: (
    wearItemId: string,
    reading: WearItemReadingEntry,
    options?: { silent?: boolean }
  ) => Promise<void>;
  resetWearItemToNew: (
    wearItemId: string,
    input: { date: string; odometer?: number; expenseId?: string; notes?: string },
    options?: { silent?: boolean }
  ) => Promise<string | null>;
}

const WearItemsContext = createContext<WearItemsContextValue | null>(null);

export const WearItemsProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const bridge = useSyncBridge();
  const recordsBridge = useRecordsBridge();
  const { pushToast } = useUiPreferences();

  const [wearItems, setWearItems] = useState<WearItem[]>([]);
  const wearItemsRef = useRef<WearItem[]>(wearItems);
  wearItemsRef.current = wearItems;

  recordsBridge.registerWearItemsSlice({
    get: () => wearItemsRef.current,
    set: (next) => {
      wearItemsRef.current = next;
      setWearItems(next);
    },
  });

  const addWearItem = useCallback(
    async (draft: WearItemDraft): Promise<string> => {
      const { mode, profile, isOnline, isConnected } = bridge.getSession();
      const now = new Date().toISOString();
      const id = generateUuid();
      const householdId =
        mode === 'demo' ? DEMO_HOUSEHOLD_ID : profile.householdId || 'pending-household';

      const next: WearItem = {
        ...draft,
        id,
        householdId,
        name: draft.name.trim().slice(0, 100),
        position: (draft.position || 'All').trim() || 'All',
        startingValue: Number(Number(draft.startingValue).toFixed(2)),
        minThreshold: Number(Number(draft.minThreshold).toFixed(2)),
        ...(draft.installedDate ? { installedDate: draft.installedDate } : {}),
        ...(typeof draft.installedOdometer === 'number' &&
        Number.isFinite(draft.installedOdometer) &&
        draft.installedOdometer >= 0
          ? { installedOdometer: Math.round(draft.installedOdometer) }
          : {}),
        readingsJson: draft.readingsJson?.trim() || '[]',
        isActive: draft.isActive !== false,
        version: 1,
        syncStatus: mode === 'demo' ? 'synced' : 'pending',
        createdAt: now,
        updatedAt: now,
      };

      if (mode === 'demo') {
        const updated = sortWearItems([next, ...wearItemsRef.current]);
        wearItemsRef.current = updated;
        setWearItems(updated);
        bridge.persistDemoSnapshot({ wearItems: updated });
        pushToast(`Added wear tracker "${next.name}".`);
        return id;
      }

      await putWearItemLocal(next);
      await bridge.refreshFromIndexedDb();
      if (isOnline && isConnected) {
        pushToast(`Added "${next.name}" — syncing…`);
        void bridge.triggerBackgroundSync({ silent: true });
      } else {
        pushToast(`Added "${next.name}" offline — queued for sync.`, 'info');
      }
      return id;
    },
    [bridge, pushToast]
  );

  const editWearItem = useCallback(
    async (wearItemId: string, draft: Partial<WearItemDraft>) => {
      const existing = wearItemsRef.current.find((w) => w.id === wearItemId);
      if (!existing) return;

      const { mode, isOnline, isConnected } = bridge.getSession();
      const now = new Date().toISOString();
      const merged: WearItem = {
        ...existing,
        ...draft,
        name: typeof draft.name === 'string' ? draft.name.trim().slice(0, 100) : existing.name,
        position:
          typeof draft.position === 'string'
            ? draft.position.trim() || 'All'
            : existing.position,
        startingValue:
          typeof draft.startingValue === 'number' && Number.isFinite(draft.startingValue)
            ? Number(draft.startingValue.toFixed(2))
            : existing.startingValue,
        minThreshold:
          typeof draft.minThreshold === 'number' && Number.isFinite(draft.minThreshold)
            ? Number(draft.minThreshold.toFixed(2))
            : existing.minThreshold,
        updatedAt: now,
        syncStatus: mode === 'demo' ? 'synced' : 'pending',
      };

      if ('installedDate' in draft && !draft.installedDate) {
        delete merged.installedDate;
      }
      if ('installedOdometer' in draft) {
        if (
          typeof draft.installedOdometer === 'number' &&
          Number.isFinite(draft.installedOdometer) &&
          draft.installedOdometer >= 0
        ) {
          merged.installedOdometer = Math.round(draft.installedOdometer);
        } else {
          delete merged.installedOdometer;
        }
      }

      if (mode === 'demo') {
        const updated = sortWearItems(
          wearItemsRef.current.map((w) => (w.id === wearItemId ? merged : w))
        );
        wearItemsRef.current = updated;
        setWearItems(updated);
        bridge.persistDemoSnapshot({ wearItems: updated });
        pushToast('Wear tracker updated.');
        return;
      }

      await putWearItemLocal(merged);
      await bridge.refreshFromIndexedDb();
      if (isOnline && isConnected) {
        pushToast('Wear tracker updated — syncing…');
        void bridge.triggerBackgroundSync({ silent: true });
      } else {
        pushToast('Wear tracker updated offline — queued for sync.', 'info');
      }
    },
    [bridge, pushToast]
  );

  const removeWearItem = useCallback(
    async (wearItemId: string) => {
      const { mode, isOnline, isConnected } = bridge.getSession();

      if (mode === 'demo') {
        const updated = wearItemsRef.current.filter((w) => w.id !== wearItemId);
        wearItemsRef.current = updated;
        setWearItems(updated);
        bridge.persistDemoSnapshot({ wearItems: updated });
        pushToast('Wear tracker removed.', 'info');
        return;
      }

      await deleteWearItemLocal(wearItemId);
      await putPendingDeleteLocal('wearItem', wearItemId);
      await bridge.refreshFromIndexedDb();
      if (isOnline && isConnected) {
        pushToast('Wear tracker removed.', 'info');
        void bridge.triggerBackgroundSync({ silent: true });
      } else {
        pushToast('Wear tracker removed offline — queued for sync.', 'info');
      }
    },
    [bridge, pushToast]
  );

  const appendWearReading = useCallback(
    async (
      wearItemId: string,
      reading: WearItemReadingEntry,
      options?: { silent?: boolean }
    ) => {
      const existing = wearItemsRef.current.find((w) => w.id === wearItemId);
      if (!existing) return;

      const { mode, isOnline, isConnected } = bridge.getSession();
      const now = new Date().toISOString();
      const nextJson = appendWearReadingToJson(existing.readingsJson, reading);

      const updatedItem: WearItem = {
        ...existing,
        readingsJson: nextJson,
        updatedAt: now,
        syncStatus: mode === 'demo' ? 'synced' : 'pending',
      };

      if (mode === 'demo') {
        const nextList = sortWearItems(
          wearItemsRef.current.map((w) => (w.id === wearItemId ? updatedItem : w))
        );
        wearItemsRef.current = nextList;
        setWearItems(nextList);
        bridge.persistDemoSnapshot({ wearItems: nextList });
        if (!options?.silent) {
          pushToast(`Recorded measurement for ${existing.name}.`);
        }
        return;
      }

      await putWearItemLocal(updatedItem);
      await bridge.refreshFromIndexedDb();
      if (isOnline && isConnected) {
        if (!options?.silent) {
          pushToast(`Recorded measurement for ${existing.name} — syncing…`);
        }
        void bridge.triggerBackgroundSync({ silent: true });
      } else if (!options?.silent) {
        pushToast(`Recorded measurement offline — queued for sync.`, 'info');
      }
    },
    [bridge, pushToast]
  );

  const resetWearItemToNew = useCallback(
    async (
      wearItemId: string,
      input: { date: string; odometer?: number; expenseId?: string; notes?: string },
      options?: { silent?: boolean }
    ): Promise<string | null> => {
      const existing = wearItemsRef.current.find((w) => w.id === wearItemId);
      if (!existing) return null;

      const { mode, profile, isOnline, isConnected } = bridge.getSession();
      const now = new Date().toISOString();
      const newId = generateUuid();
      const householdId =
        mode === 'demo' ? DEMO_HOUSEHOLD_ID : profile.householdId || existing.householdId;
      const syncStatus = mode === 'demo' ? ('synced' as const) : ('pending' as const);

      const archived: WearItem = {
        ...existing,
        isActive: false,
        updatedAt: now,
        syncStatus,
      };

      const cleanOdo =
        typeof input.odometer === 'number' && Number.isFinite(input.odometer) && input.odometer >= 0
          ? Math.round(input.odometer)
          : undefined;

      const freshReading: WearItemReadingEntry = {
        date: input.date || now.slice(0, 10),
        odometer: cleanOdo ?? 0,
        value: existing.startingValue,
        ...(input.expenseId ? { expenseId: input.expenseId } : {}),
        notes: input.notes?.trim() || 'Replaced — fresh baseline',
      };

      const replacement: WearItem = {
        id: newId,
        householdId,
        vehicleId: existing.vehicleId,
        name: existing.name,
        category: existing.category,
        position: existing.position,
        unit: existing.unit,
        startingValue: existing.startingValue,
        minThreshold: existing.minThreshold,
        installedDate: input.date || now.slice(0, 10),
        ...(cleanOdo !== undefined ? { installedOdometer: cleanOdo } : {}),
        readingsJson: serializeWearReadings([freshReading]),
        isActive: true,
        version: 1,
        syncStatus,
        createdAt: now,
        updatedAt: now,
      };

      if (mode === 'demo') {
        const nextList = sortWearItems([
          replacement,
          ...wearItemsRef.current.map((w) => (w.id === wearItemId ? archived : w)),
        ]);
        wearItemsRef.current = nextList;
        setWearItems(nextList);
        bridge.persistDemoSnapshot({ wearItems: nextList });
        if (!options?.silent) {
          pushToast(`Reset "${existing.name}" to new baseline (previous set archived).`);
        }
        return newId;
      }

      await putWearItemsBulkLocal([archived, replacement]);
      await bridge.refreshFromIndexedDb();
      if (isOnline && isConnected) {
        if (!options?.silent) {
          pushToast(`Reset "${existing.name}" to new baseline — syncing…`);
        }
        void bridge.triggerBackgroundSync({ silent: true });
      } else if (!options?.silent) {
        pushToast(`Reset "${existing.name}" offline — queued for sync.`, 'info');
      }
      return newId;
    },
    [bridge, pushToast]
  );

  const value = useMemo<WearItemsContextValue>(
    () => ({
      wearItems,
      addWearItem,
      editWearItem,
      removeWearItem,
      appendWearReading,
      resetWearItemToNew,
    }),
    [
      wearItems,
      addWearItem,
      editWearItem,
      removeWearItem,
      appendWearReading,
      resetWearItemToNew,
    ]
  );

  return <WearItemsContext.Provider value={value}>{children}</WearItemsContext.Provider>;
};

export function useWearItems(): WearItemsContextValue {
  const ctx = useContext(WearItemsContext);
  if (!ctx) throw new Error('useWearItems must be used inside WearItemsProvider');
  return ctx;
}
