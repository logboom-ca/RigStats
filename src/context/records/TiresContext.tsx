import React, { createContext, useCallback, useContext, useMemo, useRef, useState } from 'react';
import { getServiceRotationEventId, isTireRotationExpense } from '../../domain/tires';
import { DEMO_HOUSEHOLD_ID, generateUuid } from '../../services/backupService';
import {
  deleteAttachmentLocal,
  deletePendingAttachmentBlobLocal,
  deleteTireEventLocal,
  deleteTireSetLocal,
  putPendingDeleteLocal,
  putTireEventLocal,
  putTireEventsBulkLocal,
  putTireSetLocal,
  putTireSetsBulkLocal,
  sortTireEventsDesc,
} from '../../services/localDb';
import type {
  Expense,
  TireEvent,
  TireEventDraft,
  TireSet,
  TireSetDraft,
} from '../../types';
import { useSyncBridge, useUiPreferences } from '../SyncContext';
import { useRecordsBridge } from './RecordsBridgeContext';

export interface TiresContextValue {
  tireSets: TireSet[];
  tireEvents: TireEvent[];
  addTireSet: (draft: TireSetDraft) => Promise<string>;
  editTireSet: (tireSetId: string, draft: Partial<TireSetDraft>) => Promise<void>;
  removeTireSet: (tireSetId: string) => Promise<void>;
  addTireEvent: (
    draft: TireEventDraft,
    options?: { updateSetStatus?: TireSet['status'] }
  ) => Promise<string>;
  removeTireEvent: (eventId: string) => Promise<void>;
  performSeasonalTireSwap: (input: {
    vehicleId: string;
    removeSetId?: string;
    mountSetId: string;
    date: string;
    time?: string;
    odometer: number;
    removedTread?: { fl?: number; fr?: number; rl?: number; rr?: number };
    rotationPattern?: string;
    notes?: string;
  }) => Promise<void>;
}

const TiresContext = createContext<TiresContextValue | null>(null);

export const TiresProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const bridge = useSyncBridge();
  const recordsBridge = useRecordsBridge();
  const { pushToast } = useUiPreferences();

  const [tireSets, setTireSets] = useState<TireSet[]>([]);
  const [tireEvents, setTireEvents] = useState<TireEvent[]>([]);

  const tireSetsRef = useRef<TireSet[]>(tireSets);
  const tireEventsRef = useRef<TireEvent[]>(tireEvents);
  tireSetsRef.current = tireSets;
  tireEventsRef.current = tireEvents;

  recordsBridge.registerTireSetsSlice({
    get: () => tireSetsRef.current,
    set: (next) => {
      tireSetsRef.current = next;
      setTireSets(next);
    },
  });

  recordsBridge.registerTireEventsSlice({
    get: () => tireEventsRef.current,
    set: (next) => {
      tireEventsRef.current = next;
      setTireEvents(next);
    },
  });

  const syncTireRotationForExpense = useCallback(
    async (expense: Expense): Promise<TireEvent[]> => {
      const { mode, profile, driverDisplayName } = bridge.getSession();
      const now = new Date().toISOString();
      const linkedEventId = getServiceRotationEventId(expense.id);
      const existingLinked = tireEventsRef.current.find((ev) => ev.id === linkedEventId);
      const isRotation = isTireRotationExpense(expense, recordsBridge.getMaintenancePlans());

      if (isRotation && expense.odometer > 0) {
        let targetSet =
          existingLinked && existingLinked.vehicleId === expense.vehicleId
            ? tireSetsRef.current.find((s) => s.id === existingLinked.tireSetId)
            : undefined;
        if (!targetSet) {
          targetSet = tireSetsRef.current.find(
            (s) => s.vehicleId === expense.vehicleId && s.status === 'mounted'
          );
        }
        if (!targetSet) {
          return tireEventsRef.current;
        }

        // Avoid attaching a pre-install historical service expense onto a newer tire set
        if (
          !existingLinked &&
          typeof targetSet.installedOdometer === 'number' &&
          expense.odometer < targetSet.installedOdometer
        ) {
          return tireEventsRef.current;
        }

        // Avoid duplicating an explicit manual rotation event already logged for this visit
        if (
          !existingLinked &&
          tireEventsRef.current.some(
            (ev) =>
              ev.id !== linkedEventId &&
              ev.tireSetId === targetSet!.id &&
              ev.eventType === 'rotate' &&
              ev.date === expense.date &&
              Math.abs(ev.odometer - expense.odometer) <= 5
          )
        ) {
          return tireEventsRef.current;
        }

        const detailParts = [
          expense.vendor?.trim(),
          expense.subCategory?.trim() || 'Maintenance',
          expense.notes?.trim(),
        ].filter(Boolean);
        const notes = `Service visit: ${detailParts.join(' · ')}`.slice(0, 500);

        const nextEvent: TireEvent = {
          id: linkedEventId,
          householdId:
            mode === 'demo' ? DEMO_HOUSEHOLD_ID : profile.householdId || 'pending-household',
          vehicleId: expense.vehicleId,
          tireSetId: targetSet.id,
          eventType: 'rotate',
          date: expense.date,
          time: expense.time,
          odometer: Math.round(expense.odometer),
          rotationPattern: existingLinked?.rotationPattern,
          treadDepthFL: existingLinked?.treadDepthFL,
          treadDepthFR: existingLinked?.treadDepthFR,
          treadDepthRL: existingLinked?.treadDepthRL,
          treadDepthRR: existingLinked?.treadDepthRR,
          notes,
          submittedBy: expense.submittedBy || driverDisplayName,
          version: existingLinked?.version ?? 1,
          syncStatus: mode === 'demo' ? 'synced' : 'pending',
          createdAt: existingLinked?.createdAt || now,
          updatedAt: now,
        };

        const nextEvents = sortTireEventsDesc(
          existingLinked
            ? tireEventsRef.current.map((ev) => (ev.id === linkedEventId ? nextEvent : ev))
            : [nextEvent, ...tireEventsRef.current]
        );
        tireEventsRef.current = nextEvents;

        if (mode === 'demo') {
          setTireEvents(nextEvents);
        } else {
          await putTireEventLocal(nextEvent);
        }
        return nextEvents;
      }

      if (existingLinked) {
        const nextEvents = tireEventsRef.current.filter((ev) => ev.id !== linkedEventId);
        tireEventsRef.current = nextEvents;
        if (mode === 'demo') {
          setTireEvents(nextEvents);
        } else {
          await deleteTireEventLocal(linkedEventId);
          await putPendingDeleteLocal('tireEvent', linkedEventId);
        }
        return nextEvents;
      }

      return tireEventsRef.current;
    },
    [bridge, recordsBridge]
  );

  recordsBridge.registerTireRotationSyncer(syncTireRotationForExpense);

  const addTireSet = useCallback(
    async (draft: TireSetDraft): Promise<string> => {
      const { mode, profile, isOnline, isConnected } = bridge.getSession();
      const now = new Date().toISOString();
      const id = generateUuid();

      if (mode === 'demo') {
        const next: TireSet = {
          ...draft,
          id,
          householdId: DEMO_HOUSEHOLD_ID,
          version: 1,
          syncStatus: 'synced',
          createdAt: now,
          updatedAt: now,
        };
        const updated = [...tireSetsRef.current, next];
        tireSetsRef.current = updated;
        setTireSets(updated);
        bridge.persistDemoSnapshot({ tireSets: updated });
        pushToast(`Added tire set "${draft.name}".`);
        return id;
      }

      const next: TireSet = {
        ...draft,
        id,
        householdId: profile.householdId || 'pending-household',
        version: 1,
        syncStatus: 'pending',
        createdAt: now,
        updatedAt: now,
      };
      await putTireSetLocal(next);
      await bridge.refreshFromIndexedDb();

      if (isOnline && isConnected) {
        pushToast(`Added tire set "${draft.name}" — syncing…`);
        void bridge.triggerBackgroundSync({ silent: true });
      } else {
        pushToast(`Added tire set "${draft.name}" offline — queued for sync.`, 'info');
      }
      return id;
    },
    [bridge, pushToast]
  );

  const editTireSet = useCallback(
    async (tireSetId: string, draft: Partial<TireSetDraft>) => {
      const { mode, isOnline, isConnected } = bridge.getSession();
      const now = new Date().toISOString();
      const existing = tireSetsRef.current.find((s) => s.id === tireSetId);
      if (!existing) return;

      const updatedSet: TireSet = {
        ...existing,
        ...draft,
        syncStatus: mode === 'demo' ? 'synced' : 'pending',
        updatedAt: now,
      };

      const installChanged =
        'installedOdometer' in draft || 'installedDate' in draft || 'installedTime' in draft;
      let updatedMountEvent: TireEvent | null = null;
      if (installChanged) {
        const latestMount = sortTireEventsDesc(
          tireEventsRef.current.filter(
            (ev) => ev.tireSetId === tireSetId && ev.eventType === 'mount'
          )
        )[0];
        if (latestMount) {
          updatedMountEvent = {
            ...latestMount,
            date: updatedSet.installedDate || latestMount.date,
            time: updatedSet.installedTime ?? latestMount.time,
            odometer:
              typeof updatedSet.installedOdometer === 'number' &&
              updatedSet.installedOdometer >= 0
                ? Math.round(updatedSet.installedOdometer)
                : latestMount.odometer,
            syncStatus: mode === 'demo' ? 'synced' : 'pending',
            updatedAt: now,
          };
        }
      }

      if (mode === 'demo') {
        const nextSets = tireSetsRef.current.map((s) => (s.id === tireSetId ? updatedSet : s));
        const nextEvents = updatedMountEvent
          ? sortTireEventsDesc(
              tireEventsRef.current.map((ev) =>
                ev.id === updatedMountEvent!.id ? updatedMountEvent! : ev
              )
            )
          : tireEventsRef.current;
        tireSetsRef.current = nextSets;
        tireEventsRef.current = nextEvents;
        setTireSets(nextSets);
        setTireEvents(nextEvents);
        bridge.persistDemoSnapshot({ tireSets: nextSets, tireEvents: nextEvents });
        pushToast('Tire set updated.');
        return;
      }

      await putTireSetLocal(updatedSet);
      if (updatedMountEvent) {
        await putTireEventLocal(updatedMountEvent);
      }
      await bridge.refreshFromIndexedDb();

      if (isOnline && isConnected) {
        pushToast('Tire set updated — syncing…');
        void bridge.triggerBackgroundSync({ silent: true });
      } else {
        pushToast('Tire set updated offline — queued for sync.', 'info');
      }
    },
    [bridge, pushToast]
  );

  const removeTireSet = useCallback(
    async (tireSetId: string) => {
      const { mode, isOnline, isConnected } = bridge.getSession();
      const linkedAtts = recordsBridge
        .getAttachments()
        .filter((a) => a.entityType === 'tire_set' && a.entityId === tireSetId);

      if (mode === 'demo') {
        for (const a of linkedAtts) {
          await deletePendingAttachmentBlobLocal(a.id).catch(() => undefined);
        }
        const nextSets = tireSetsRef.current.filter((s) => s.id !== tireSetId);
        const nextEvents = tireEventsRef.current.filter((ev) => ev.tireSetId !== tireSetId);
        const nextAttachments = recordsBridge
          .getAttachments()
          .filter((a) => !(a.entityType === 'tire_set' && a.entityId === tireSetId));
        tireSetsRef.current = nextSets;
        tireEventsRef.current = nextEvents;
        setTireSets(nextSets);
        setTireEvents(nextEvents);
        recordsBridge.setAttachments(nextAttachments);
        bridge.persistDemoSnapshot({
          tireSets: nextSets,
          tireEvents: nextEvents,
          attachments: nextAttachments,
        });
        pushToast('Tire set removed.', 'info');
        return;
      }

      for (const a of linkedAtts) {
        await deleteAttachmentLocal(a.id);
      }
      const linkedEvents = tireEventsRef.current.filter((ev) => ev.tireSetId === tireSetId);
      for (const ev of linkedEvents) {
        await deleteTireEventLocal(ev.id);
      }
      await deleteTireSetLocal(tireSetId);
      await putPendingDeleteLocal('tireSet', tireSetId);
      await bridge.refreshFromIndexedDb();

      if (isOnline && isConnected) {
        pushToast('Tire set removed.', 'info');
        void bridge.triggerBackgroundSync({ silent: true });
      } else {
        pushToast('Tire set removed offline — queued for sync.', 'info');
      }
    },
    [bridge, recordsBridge, pushToast]
  );

  const addTireEvent = useCallback(
    async (
      draft: TireEventDraft,
      options?: { updateSetStatus?: TireSet['status'] }
    ): Promise<string> => {
      const { mode, profile, isOnline, isConnected, driverDisplayName } = bridge.getSession();
      const now = new Date().toISOString();
      const id = generateUuid();
      const nextStatus =
        options?.updateSetStatus ??
        (draft.eventType === 'mount'
          ? 'mounted'
          : draft.eventType === 'remove'
          ? 'stored'
          : undefined);

      const updateSetFields = (s: TireSet, syncStatus: 'synced' | 'pending'): TireSet => {
        if (s.id !== draft.tireSetId) return s;
        const next: TireSet = { ...s, syncStatus, updatedAt: now };
        if (nextStatus) next.status = nextStatus;
        if (draft.eventType === 'mount') {
          next.installedDate = draft.date;
          if (draft.time) next.installedTime = draft.time;
          next.installedOdometer = Math.round(draft.odometer);
        }
        return next;
      };

      if (mode === 'demo') {
        const nextEvent: TireEvent = {
          ...draft,
          id,
          householdId: DEMO_HOUSEHOLD_ID,
          submittedBy: draft.submittedBy || driverDisplayName,
          version: 1,
          syncStatus: 'synced',
          createdAt: now,
          updatedAt: now,
        };
        const updatedEvents = sortTireEventsDesc([nextEvent, ...tireEventsRef.current]);
        const updatedSets =
          nextStatus || draft.eventType === 'mount'
            ? tireSetsRef.current.map((s) => updateSetFields(s, 'synced'))
            : tireSetsRef.current;
        tireEventsRef.current = updatedEvents;
        tireSetsRef.current = updatedSets;
        setTireEvents(updatedEvents);
        setTireSets(updatedSets);
        bridge.persistDemoSnapshot({ tireSets: updatedSets, tireEvents: updatedEvents });
        pushToast('Tire event logged.');
        return id;
      }

      const nextEvent: TireEvent = {
        ...draft,
        id,
        householdId: profile.householdId || 'pending-household',
        submittedBy: draft.submittedBy || driverDisplayName,
        version: 1,
        syncStatus: 'pending',
        createdAt: now,
        updatedAt: now,
      };
      await putTireEventLocal(nextEvent);

      if (nextStatus || draft.eventType === 'mount') {
        const existingSet = tireSetsRef.current.find((s) => s.id === draft.tireSetId);
        if (existingSet) {
          await putTireSetLocal(updateSetFields(existingSet, 'pending'));
        }
      }

      await bridge.refreshFromIndexedDb();

      if (isOnline && isConnected) {
        pushToast('Tire event logged — syncing…');
        void bridge.triggerBackgroundSync({ silent: true });
      } else {
        pushToast('Tire event saved offline — queued for sync.', 'info');
      }
      return id;
    },
    [bridge, pushToast]
  );

  const removeTireEvent = useCallback(
    async (eventId: string) => {
      const { mode, isOnline, isConnected } = bridge.getSession();
      if (mode === 'demo') {
        const nextEvents = tireEventsRef.current.filter((ev) => ev.id !== eventId);
        tireEventsRef.current = nextEvents;
        setTireEvents(nextEvents);
        bridge.persistDemoSnapshot({ tireEvents: nextEvents });
        pushToast('Tire log entry deleted.', 'info');
        return;
      }

      await deleteTireEventLocal(eventId);
      await putPendingDeleteLocal('tireEvent', eventId);
      await bridge.refreshFromIndexedDb();

      if (isOnline && isConnected) {
        pushToast('Tire log entry deleted.', 'info');
        void bridge.triggerBackgroundSync({ silent: true });
      } else {
        pushToast('Tire log entry deleted offline — queued for sync.', 'info');
      }
    },
    [bridge, pushToast]
  );

  const performSeasonalTireSwap = useCallback(
    async (input: {
      vehicleId: string;
      removeSetId?: string;
      mountSetId: string;
      date: string;
      time?: string;
      odometer: number;
      removedTread?: { fl?: number; fr?: number; rl?: number; rr?: number };
      rotationPattern?: string;
      notes?: string;
    }) => {
      const { mode, profile, isOnline, isConnected, driverDisplayName } = bridge.getSession();
      const now = new Date().toISOString();
      const baseTime = input.time?.trim() || undefined;
      const eventsToCreate: TireEvent[] = [];
      const setsToUpdate: TireSet[] = [];
      const householdId =
        mode === 'demo' ? DEMO_HOUSEHOLD_ID : profile.householdId || 'pending-household';
      const syncStatus = mode === 'demo' ? ('synced' as const) : ('pending' as const);

      if (input.removeSetId) {
        const outgoing = tireSetsRef.current.find((s) => s.id === input.removeSetId);
        if (outgoing) {
          setsToUpdate.push({
            ...outgoing,
            status: 'stored',
            syncStatus,
            updatedAt: now,
          });
          eventsToCreate.push({
            id: generateUuid(),
            householdId,
            vehicleId: input.vehicleId,
            tireSetId: outgoing.id,
            eventType: 'remove',
            date: input.date,
            time: baseTime,
            odometer: Math.round(input.odometer),
            treadDepthFL: input.removedTread?.fl,
            treadDepthFR: input.removedTread?.fr,
            treadDepthRL: input.removedTread?.rl,
            treadDepthRR: input.removedTread?.rr,
            notes: input.notes?.trim()
              ? `Seasonal swap removal — ${input.notes.trim()}`
              : 'Removed during seasonal changeover.',
            submittedBy: driverDisplayName,
            syncStatus,
            createdAt: now,
            updatedAt: now,
          });
        }
      }

      const incoming = tireSetsRef.current.find((s) => s.id === input.mountSetId);
      if (incoming) {
        setsToUpdate.push({
          ...incoming,
          status: 'mounted',
          installedDate: input.date,
          installedTime: baseTime,
          installedOdometer: Math.round(input.odometer),
          syncStatus,
          updatedAt: now,
        });
        eventsToCreate.push({
          id: generateUuid(),
          householdId,
          vehicleId: input.vehicleId,
          tireSetId: incoming.id,
          eventType: 'mount',
          date: input.date,
          time: baseTime,
          odometer: Math.round(input.odometer),
          rotationPattern: input.rotationPattern?.trim() || 'Seasonal Swap',
          notes: input.notes?.trim() || 'Installed during seasonal changeover.',
          submittedBy: driverDisplayName,
          syncStatus,
          createdAt: new Date(Date.now() + 10).toISOString(),
          updatedAt: now,
        });
      }

      if (mode === 'demo') {
        const updatedMap = new Map(setsToUpdate.map((s) => [s.id, s]));
        const nextSets = tireSetsRef.current.map((s) => updatedMap.get(s.id) ?? s);
        const nextEvents = sortTireEventsDesc([...eventsToCreate, ...tireEventsRef.current]);
        tireSetsRef.current = nextSets;
        tireEventsRef.current = nextEvents;
        setTireSets(nextSets);
        setTireEvents(nextEvents);
        bridge.persistDemoSnapshot({ tireSets: nextSets, tireEvents: nextEvents });
        pushToast('Seasonal tire changeover recorded.');
        return;
      }

      if (setsToUpdate.length > 0) await putTireSetsBulkLocal(setsToUpdate);
      if (eventsToCreate.length > 0) await putTireEventsBulkLocal(eventsToCreate);
      await bridge.refreshFromIndexedDb();

      if (isOnline && isConnected) {
        pushToast('Seasonal tire swap recorded — syncing…');
        void bridge.triggerBackgroundSync({ silent: true });
      } else {
        pushToast('Seasonal tire swap saved offline — queued for sync.', 'info');
      }
    },
    [bridge, pushToast]
  );

  const value = useMemo<TiresContextValue>(
    () => ({
      tireSets,
      tireEvents,
      addTireSet,
      editTireSet,
      removeTireSet,
      addTireEvent,
      removeTireEvent,
      performSeasonalTireSwap,
    }),
    [
      tireSets,
      tireEvents,
      addTireSet,
      editTireSet,
      removeTireSet,
      addTireEvent,
      removeTireEvent,
      performSeasonalTireSwap,
    ]
  );

  return <TiresContext.Provider value={value}>{children}</TiresContext.Provider>;
};

export function useTires(): TiresContextValue {
  const ctx = useContext(TiresContext);
  if (!ctx) throw new Error('useTires must be used inside TiresProvider');
  return ctx;
}
