import React, { createContext, useCallback, useContext, useMemo, useRef, useState } from 'react';
import { DEMO_HOUSEHOLD_ID, generateUuid } from '../../services/backupService';
import {
  clearTripReferencesLocal,
  deleteAttachmentLocal,
  deletePendingAttachmentBlobLocal,
  deleteTripLocal,
  putExpenseLocal,
  putExpensesBulkLocal,
  putPendingDeleteLocal,
  putTripLocal,
  sortTripsDesc,
} from '../../services/localDb';
import type { Expense, Trip, TripDraft } from '../../types';
import { useSyncBridge, useUiPreferences } from '../SyncContext';
import { useRecordsBridge } from './RecordsBridgeContext';

export interface TripsContextValue {
  trips: Trip[];
  addTrip: (draft: TripDraft) => Promise<string>;
  editTrip: (tripId: string, draft: Partial<TripDraft>) => Promise<void>;
  removeTrip: (tripId: string) => Promise<void>;
  assignExpensesToTrip: (expenseIds: string[], tripId: string) => Promise<number>;
  unassignExpenseFromTrip: (expenseId: string) => Promise<void>;
}

const TripsContext = createContext<TripsContextValue | null>(null);

export const TripsProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const bridge = useSyncBridge();
  const recordsBridge = useRecordsBridge();
  const { pushToast } = useUiPreferences();

  const [trips, setTrips] = useState<Trip[]>([]);
  const tripsRef = useRef<Trip[]>(trips);
  tripsRef.current = trips;

  recordsBridge.registerTripsSlice({
    get: () => tripsRef.current,
    set: (next) => {
      tripsRef.current = next;
      setTrips(next);
    },
  });

  const addTrip = useCallback(
    async (draft: TripDraft): Promise<string> => {
      const { mode, profile, isOnline, isConnected } = bridge.getSession();
      const now = new Date().toISOString();
      const id = generateUuid();

      if (mode === 'demo') {
        const next: Trip = {
          ...draft,
          id,
          householdId: DEMO_HOUSEHOLD_ID,
          version: 1,
          syncStatus: 'synced',
          createdAt: now,
          updatedAt: now,
        };
        const updated = sortTripsDesc([next, ...tripsRef.current]);
        tripsRef.current = updated;
        setTrips(updated);
        bridge.persistDemoSnapshot({ trips: updated });
        pushToast(`Created trip "${draft.name}".`);
        return id;
      }

      const next: Trip = {
        ...draft,
        id,
        householdId: profile.householdId || 'pending-household',
        version: 1,
        syncStatus: 'pending',
        createdAt: now,
        updatedAt: now,
      };
      await putTripLocal(next);
      await bridge.refreshFromIndexedDb();

      if (isOnline && isConnected) {
        pushToast(`Created trip "${draft.name}" — syncing…`);
        void bridge.triggerBackgroundSync({ silent: true });
      } else {
        pushToast(`Created trip "${draft.name}" offline — queued for sync.`, 'info');
      }
      return id;
    },
    [bridge, pushToast]
  );

  const editTrip = useCallback(
    async (tripId: string, draft: Partial<TripDraft>) => {
      const { mode, isOnline, isConnected } = bridge.getSession();
      const now = new Date().toISOString();

      const mergeTrip = (t: Trip, syncStatus: 'synced' | 'pending'): Trip => {
        const merged: Trip = { ...t, ...draft, syncStatus, updatedAt: now };
        if ('endDate' in draft && !draft.endDate) delete merged.endDate;
        if ('startOdometer' in draft && draft.startOdometer === undefined) {
          delete merged.startOdometer;
        }
        if ('endOdometer' in draft && draft.endOdometer === undefined) {
          delete merged.endOdometer;
        }
        if ('distanceKm' in draft && draft.distanceKm === undefined) {
          delete merged.distanceKm;
        }
        if ('trailerId' in draft && !draft.trailerId) delete merged.trailerId;
        if ('waypointsJson' in draft && !draft.waypointsJson) delete merged.waypointsJson;
        if ('externalRef' in draft && !draft.externalRef) delete merged.externalRef;
        return merged;
      };

      if (mode === 'demo') {
        const updated = sortTripsDesc(
          tripsRef.current.map((t) => (t.id === tripId ? mergeTrip(t, 'synced') : t))
        );
        tripsRef.current = updated;
        setTrips(updated);
        bridge.persistDemoSnapshot({ trips: updated });
        pushToast('Trip updated.');
        return;
      }

      const existing = tripsRef.current.find((t) => t.id === tripId);
      if (!existing) return;

      await putTripLocal(mergeTrip(existing, 'pending'));
      await bridge.refreshFromIndexedDb();

      if (isOnline && isConnected) {
        pushToast('Trip updated — syncing…');
        void bridge.triggerBackgroundSync({ silent: true });
      } else {
        pushToast('Trip updated offline — queued for sync.', 'info');
      }
    },
    [bridge, pushToast]
  );

  const removeTrip = useCallback(
    async (tripId: string) => {
      const { mode, isOnline, isConnected } = bridge.getSession();
      const linkedAtts = recordsBridge
        .getAttachments()
        .filter((a) => a.entityType === 'trip' && a.entityId === tripId);

      if (mode === 'demo') {
        for (const a of linkedAtts) {
          await deletePendingAttachmentBlobLocal(a.id).catch(() => undefined);
        }
        const nextTrips = tripsRef.current.filter((t) => t.id !== tripId);
        const nextExpenses = recordsBridge.getExpenses().map((e) => {
          if (e.tripId !== tripId) return e;
          const copy = { ...e };
          delete copy.tripId;
          return copy;
        });
        const nextIssues = recordsBridge.getVehicleIssues().map((issue) => {
          if (issue.tripId !== tripId) return issue;
          const copy = { ...issue };
          delete copy.tripId;
          return copy;
        });
        const nextAttachments = recordsBridge
          .getAttachments()
          .filter((a) => !(a.entityType === 'trip' && a.entityId === tripId));
        tripsRef.current = nextTrips;
        setTrips(nextTrips);
        recordsBridge.setExpenses(nextExpenses);
        recordsBridge.setVehicleIssues(nextIssues);
        recordsBridge.setAttachments(nextAttachments);
        bridge.persistDemoSnapshot({
          trips: nextTrips,
          expenses: nextExpenses,
          vehicleIssues: nextIssues,
          attachments: nextAttachments,
        });
        pushToast('Trip deleted. Linked expenses kept in ledger.', 'info');
        return;
      }

      await clearTripReferencesLocal(tripId);
      for (const a of linkedAtts) {
        await deleteAttachmentLocal(a.id);
      }
      await deleteTripLocal(tripId);
      await putPendingDeleteLocal('trip', tripId);
      await bridge.refreshFromIndexedDb();

      if (isOnline && isConnected) {
        pushToast('Trip deleted. Linked expenses kept in ledger.', 'info');
        void bridge.triggerBackgroundSync({ silent: true });
      } else {
        pushToast('Trip deleted offline — queued for sync.', 'info');
      }
    },
    [bridge, recordsBridge, pushToast]
  );

  const assignExpensesToTrip = useCallback(
    async (expenseIds: string[], tripId: string): Promise<number> => {
      if (expenseIds.length === 0) return 0;
      const { mode, isOnline, isConnected } = bridge.getSession();
      const now = new Date().toISOString();
      const idSet = new Set(expenseIds);

      if (mode === 'demo') {
        const updated = recordsBridge
          .getExpenses()
          .map((e) => (idSet.has(e.id) ? { ...e, tripId, updatedAt: now } : e));
        recordsBridge.setExpenses(updated);
        bridge.persistDemoSnapshot({ expenses: updated });
        pushToast(
          `Assigned ${expenseIds.length} record${expenseIds.length === 1 ? '' : 's'} to trip.`
        );
        return expenseIds.length;
      }

      const targets = recordsBridge.getExpenses().filter((e) => idSet.has(e.id));
      await putExpensesBulkLocal(
        targets.map((e) => ({ ...e, tripId, syncStatus: 'pending', updatedAt: now }))
      );
      await bridge.refreshFromIndexedDb();

      if (isOnline && isConnected) {
        void bridge.triggerBackgroundSync({ silent: true });
      }
      pushToast(`Assigned ${targets.length} record${targets.length === 1 ? '' : 's'} to trip.`);
      return targets.length;
    },
    [bridge, recordsBridge, pushToast]
  );

  const unassignExpenseFromTrip = useCallback(
    async (expenseId: string) => {
      const { mode, isOnline, isConnected } = bridge.getSession();
      const now = new Date().toISOString();

      if (mode === 'demo') {
        const updated = recordsBridge.getExpenses().map((e) => {
          if (e.id !== expenseId) return e;
          const copy: Expense = { ...e, updatedAt: now };
          delete copy.tripId;
          return copy;
        });
        recordsBridge.setExpenses(updated);
        bridge.persistDemoSnapshot({ expenses: updated });
        pushToast('Removed stop from trip.', 'info');
        return;
      }

      const target = recordsBridge.getExpenses().find((e) => e.id === expenseId);
      if (!target) return;

      const copy: Expense = { ...target, syncStatus: 'pending', updatedAt: now };
      delete copy.tripId;
      await putExpenseLocal(copy);
      await bridge.refreshFromIndexedDb();

      if (isOnline && isConnected) {
        void bridge.triggerBackgroundSync({ silent: true });
      }
      pushToast('Removed stop from trip.', 'info');
    },
    [bridge, recordsBridge, pushToast]
  );

  const value = useMemo<TripsContextValue>(
    () => ({
      trips,
      addTrip,
      editTrip,
      removeTrip,
      assignExpensesToTrip,
      unassignExpenseFromTrip,
    }),
    [trips, addTrip, editTrip, removeTrip, assignExpensesToTrip, unassignExpenseFromTrip]
  );

  return <TripsContext.Provider value={value}>{children}</TripsContext.Provider>;
};

export function useTrips(): TripsContextValue {
  const ctx = useContext(TripsContext);
  if (!ctx) throw new Error('useTrips must be used inside TripsProvider');
  return ctx;
}
