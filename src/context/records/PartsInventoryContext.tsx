import React, { createContext, useCallback, useContext, useMemo, useRef, useState } from 'react';
import { applyPartInventoryDeductions, type PartUsageSelection } from '../../domain/parts';
import { DEMO_HOUSEHOLD_ID, generateUuid } from '../../services/backupService';
import {
  deletePartInventoryLocal,
  putPartInventoryLocal,
  putPartsInventoryBulkLocal,
  putPendingDeleteLocal,
  sortPartsInventory,
} from '../../services/localDb';
import type { PartInventoryDraft, PartInventoryItem } from '../../types';
import { useSyncBridge, useUiPreferences } from '../SyncContext';
import { useRecordsBridge } from './RecordsBridgeContext';

export interface PartsInventoryContextValue {
  partsInventory: PartInventoryItem[];
  addPartInventoryItem: (draft: PartInventoryDraft) => Promise<string>;
  editPartInventoryItem: (partId: string, draft: Partial<PartInventoryDraft>) => Promise<void>;
  removePartInventoryItem: (partId: string) => Promise<void>;
  adjustPartQuantity: (partId: string, delta: number) => Promise<void>;
  deductPartsForMaintenance: (selections: PartUsageSelection[]) => Promise<string[]>;
}

const PartsInventoryContext = createContext<PartsInventoryContextValue | null>(null);

export const PartsInventoryProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const bridge = useSyncBridge();
  const recordsBridge = useRecordsBridge();
  const { pushToast } = useUiPreferences();

  const [partsInventory, setPartsInventory] = useState<PartInventoryItem[]>([]);
  const partsRef = useRef<PartInventoryItem[]>(partsInventory);
  partsRef.current = partsInventory;

  recordsBridge.registerPartsInventorySlice({
    get: () => partsRef.current,
    set: (next) => {
      partsRef.current = next;
      setPartsInventory(next);
    },
  });

  const addPartInventoryItem = useCallback(
    async (draft: PartInventoryDraft): Promise<string> => {
      const { mode, profile, isOnline, isConnected } = bridge.getSession();
      const now = new Date().toISOString();
      const id = generateUuid();
      const householdId =
        mode === 'demo' ? DEMO_HOUSEHOLD_ID : profile.householdId || 'pending-household';

      const next: PartInventoryItem = {
        id,
        householdId,
        ...(draft.vehicleId?.trim() ? { vehicleId: draft.vehicleId.trim() } : {}),
        name: draft.name.trim().slice(0, 120),
        partNumber: (draft.partNumber || '').trim().slice(0, 80),
        category: draft.category || 'filters',
        quantityOnHand: Math.max(0, Number(Number(draft.quantityOnHand || 0).toFixed(2))),
        ...(typeof draft.unitCost === 'number' &&
        Number.isFinite(draft.unitCost) &&
        draft.unitCost >= 0
          ? { unitCost: Number(draft.unitCost.toFixed(2)) }
          : {}),
        currency: draft.currency === 'USD' ? 'USD' : 'CAD',
        vendor: (draft.vendor || '').trim().slice(0, 100),
        notes: (draft.notes || '').trim().slice(0, 500),
        version: 1,
        syncStatus: mode === 'demo' ? 'synced' : 'pending',
        createdAt: now,
        updatedAt: now,
      };

      if (mode === 'demo') {
        const updated = sortPartsInventory([next, ...partsRef.current]);
        partsRef.current = updated;
        setPartsInventory(updated);
        bridge.persistDemoSnapshot({ partsInventory: updated });
        pushToast(`Added "${next.name}" to Parts Shelf.`);
        return id;
      }

      await putPartInventoryLocal(next);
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

  const editPartInventoryItem = useCallback(
    async (partId: string, draft: Partial<PartInventoryDraft>) => {
      const existing = partsRef.current.find((p) => p.id === partId);
      if (!existing) return;

      const { mode, isOnline, isConnected } = bridge.getSession();
      const now = new Date().toISOString();

      const merged: PartInventoryItem = {
        ...existing,
        ...draft,
        name: typeof draft.name === 'string' ? draft.name.trim().slice(0, 120) : existing.name,
        partNumber:
          typeof draft.partNumber === 'string'
            ? draft.partNumber.trim().slice(0, 80)
            : existing.partNumber,
        quantityOnHand:
          typeof draft.quantityOnHand === 'number' && Number.isFinite(draft.quantityOnHand)
            ? Math.max(0, Number(draft.quantityOnHand.toFixed(2)))
            : existing.quantityOnHand,
        vendor:
          typeof draft.vendor === 'string' ? draft.vendor.trim().slice(0, 100) : existing.vendor,
        notes: typeof draft.notes === 'string' ? draft.notes.trim().slice(0, 500) : existing.notes,
        updatedAt: now,
        syncStatus: mode === 'demo' ? 'synced' : 'pending',
      };

      if ('vehicleId' in draft && !draft.vehicleId?.trim()) {
        delete merged.vehicleId;
      }
      if ('unitCost' in draft) {
        if (
          typeof draft.unitCost === 'number' &&
          Number.isFinite(draft.unitCost) &&
          draft.unitCost >= 0
        ) {
          merged.unitCost = Number(draft.unitCost.toFixed(2));
        } else {
          delete merged.unitCost;
        }
      }

      if (mode === 'demo') {
        const updated = sortPartsInventory(
          partsRef.current.map((p) => (p.id === partId ? merged : p))
        );
        partsRef.current = updated;
        setPartsInventory(updated);
        bridge.persistDemoSnapshot({ partsInventory: updated });
        pushToast('Part updated.');
        return;
      }

      await putPartInventoryLocal(merged);
      await bridge.refreshFromIndexedDb();
      if (isOnline && isConnected) {
        pushToast('Part updated — syncing…');
        void bridge.triggerBackgroundSync({ silent: true });
      } else {
        pushToast('Part updated offline — queued for sync.', 'info');
      }
    },
    [bridge, pushToast]
  );

  const removePartInventoryItem = useCallback(
    async (partId: string) => {
      const { mode, isOnline, isConnected } = bridge.getSession();

      if (mode === 'demo') {
        const updated = partsRef.current.filter((p) => p.id !== partId);
        partsRef.current = updated;
        setPartsInventory(updated);
        bridge.persistDemoSnapshot({ partsInventory: updated });
        pushToast('Part removed from shelf.', 'info');
        return;
      }

      await deletePartInventoryLocal(partId);
      await putPendingDeleteLocal('partInventory', partId);
      await bridge.refreshFromIndexedDb();
      if (isOnline && isConnected) {
        pushToast('Part removed from shelf.', 'info');
        void bridge.triggerBackgroundSync({ silent: true });
      } else {
        pushToast('Part removed offline — queued for sync.', 'info');
      }
    },
    [bridge, pushToast]
  );

  const adjustPartQuantity = useCallback(
    async (partId: string, delta: number) => {
      const existing = partsRef.current.find((p) => p.id === partId);
      if (!existing || !Number.isFinite(delta) || delta === 0) return;

      const { mode, isOnline, isConnected } = bridge.getSession();
      const now = new Date().toISOString();
      const nextQty = Math.max(0, Number((existing.quantityOnHand + delta).toFixed(2)));
      if (nextQty === existing.quantityOnHand) return;

      const updatedItem: PartInventoryItem = {
        ...existing,
        quantityOnHand: nextQty,
        updatedAt: now,
        syncStatus: mode === 'demo' ? 'synced' : 'pending',
      };

      if (mode === 'demo') {
        const updated = sortPartsInventory(
          partsRef.current.map((p) => (p.id === partId ? updatedItem : p))
        );
        partsRef.current = updated;
        setPartsInventory(updated);
        bridge.persistDemoSnapshot({ partsInventory: updated });
        return;
      }

      await putPartInventoryLocal(updatedItem);
      await bridge.refreshFromIndexedDb();
      if (isOnline && isConnected) {
        void bridge.triggerBackgroundSync({ silent: true });
      }
    },
    [bridge]
  );

  const deductPartsForMaintenance = useCallback(
    async (selections: PartUsageSelection[]): Promise<string[]> => {
      if (selections.length === 0) return [];
      const { mode, isOnline, isConnected } = bridge.getSession();
      const now = new Date().toISOString();
      const syncStatus = mode === 'demo' ? ('synced' as const) : ('pending' as const);

      const { updatedParts, changedParts, summaryLines } = applyPartInventoryDeductions(
        partsRef.current,
        selections,
        { now, syncStatus }
      );

      if (changedParts.length === 0) return [];

      if (mode === 'demo') {
        const sorted = sortPartsInventory(updatedParts);
        partsRef.current = sorted;
        setPartsInventory(sorted);
        bridge.persistDemoSnapshot({ partsInventory: sorted });
        return summaryLines;
      }

      await putPartsInventoryBulkLocal(changedParts);
      await bridge.refreshFromIndexedDb();
      if (isOnline && isConnected) {
        void bridge.triggerBackgroundSync({ silent: true });
      }
      return summaryLines;
    },
    [bridge]
  );

  const value = useMemo<PartsInventoryContextValue>(
    () => ({
      partsInventory,
      addPartInventoryItem,
      editPartInventoryItem,
      removePartInventoryItem,
      adjustPartQuantity,
      deductPartsForMaintenance,
    }),
    [
      partsInventory,
      addPartInventoryItem,
      editPartInventoryItem,
      removePartInventoryItem,
      adjustPartQuantity,
      deductPartsForMaintenance,
    ]
  );

  return (
    <PartsInventoryContext.Provider value={value}>{children}</PartsInventoryContext.Provider>
  );
};

export function usePartsInventory(): PartsInventoryContextValue {
  const ctx = useContext(PartsInventoryContext);
  if (!ctx) throw new Error('usePartsInventory must be used inside PartsInventoryProvider');
  return ctx;
}
