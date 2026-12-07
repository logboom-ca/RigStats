import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  DEMO_HOUSEHOLD_ID,
  generateUuid,
  normalizeTrailerType,
} from '../services/backupService';
import {
  clearTrailerReferencesLocal,
  deleteAttachmentLocal,
  deleteChecklistRunsForVehicleLocal,
  deleteVehicleIssuesForVehicleLocal,
  deleteVehicleLocal,
  deleteWearItemsForVehicleLocal,
  putPendingDeleteLocal,
  putVehicleLocal,
  unbindChecklistTemplatesForVehicleLocal,
  unbindPartsForVehicleLocal,
} from '../services/localDb';
import type { Vehicle, VehicleDraft } from '../types';
import { useSyncBridge, useUiPreferences } from './SyncContext';

export interface FleetContextValue {
  vehicles: Vehicle[];
  motorizedVehicles: Vehicle[];
  trailers: Vehicle[];
  activeVehicleId: string;
  activeVehicle: Vehicle | null;
  hasUnsavedFormChanges: boolean;
  setHasUnsavedFormChanges: (dirty: boolean) => void;
  pendingVehicleSwitchId: string | null;
  requestVehicleSwitch: (vehicleId: string, options?: { immediate?: boolean }) => void;
  confirmVehicleSwitch: () => void;
  cancelVehicleSwitch: () => void;
  addVehicle: (draft: VehicleDraft) => Promise<string>;
  editVehicle: (vehicleId: string, draft: Partial<VehicleDraft>) => Promise<void>;
  removeVehicle: (vehicleId: string) => Promise<void>;
}

const ACTIVE_VEHICLE_STORAGE_KEY = 'rigstats_active_vehicle_id_v2';

function loadStoredActiveVehicleId(): string {
  try {
    return localStorage.getItem(ACTIVE_VEHICLE_STORAGE_KEY) || '';
  } catch {
    return '';
  }
}

function saveStoredActiveVehicleId(id: string): void {
  try {
    if (id) {
      localStorage.setItem(ACTIVE_VEHICLE_STORAGE_KEY, id);
    } else {
      localStorage.removeItem(ACTIVE_VEHICLE_STORAGE_KEY);
    }
  } catch {
    // ignore
  }
}

const FleetContext = createContext<FleetContextValue | null>(null);

export function areVehicleListsEqual(prev: Vehicle[], next: Vehicle[]): boolean {
  if (prev === next) return true;
  if (prev.length !== next.length) return false;
  for (let i = 0; i < prev.length; i += 1) {
    const a = prev[i];
    const b = next[i];
    if (
      a.id !== b.id ||
      a.updatedAt !== b.updatedAt ||
      a.version !== b.version ||
      a.syncStatus !== b.syncStatus ||
      a.name !== b.name ||
      a.vehicleType !== b.vehicleType ||
      a.trailerType !== b.trailerType ||
      a.isActive !== b.isActive ||
      a.color !== b.color ||
      a.initialOdometer !== b.initialOdometer ||
      a.notes !== b.notes ||
      a.specsJson !== b.specsJson
    ) {
      return false;
    }
  }
  return true;
}

export function resolveActiveVehicle(
  vehicles: Vehicle[],
  motorizedVehicles: Vehicle[],
  selectedVehicleId: string
): Vehicle | null {
  if (vehicles.length === 0) return null;
  if (selectedVehicleId) {
    const exactMatch = vehicles.find((v) => v.id === selectedVehicleId);
    if (exactMatch) return exactMatch;
  }
  return (
    motorizedVehicles.find((v) => v.isActive) ||
    motorizedVehicles[0] ||
    vehicles.find((v) => v.isActive) ||
    vehicles[0] ||
    null
  );
}

export const FleetProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const bridge = useSyncBridge();
  const { pushToast } = useUiPreferences();

  const [vehicles, setVehicles] = useState<Vehicle[]>([]);
  const [activeVehicleIdState, setActiveVehicleIdState] = useState<string>(
    loadStoredActiveVehicleId
  );
  const [hasUnsavedFormChanges, setHasUnsavedFormChanges] = useState<boolean>(false);
  const [pendingVehicleSwitchId, setPendingVehicleSwitchId] = useState<string | null>(null);

  const vehiclesRef = useRef<Vehicle[]>(vehicles);
  vehiclesRef.current = vehicles;

  // Register synchronously via effect/ref so SyncProvider can always hydrate & inspect vehicles
  bridge.registerFleetHandler({
    applyVehicles: (nextVehicles) => {
      if (areVehicleListsEqual(vehiclesRef.current, nextVehicles)) {
        return;
      }
      vehiclesRef.current = nextVehicles;
      setVehicles(nextVehicles);
    },
    getVehicles: () => vehiclesRef.current,
  });

  const motorizedVehicles = useMemo(
    () => vehicles.filter((v) => (v.vehicleType || 'vehicle') !== 'trailer'),
    [vehicles]
  );

  const trailers = useMemo(
    () => vehicles.filter((v) => v.vehicleType === 'trailer'),
    [vehicles]
  );

  const activeVehicle = useMemo(
    () => resolveActiveVehicle(vehicles, motorizedVehicles, activeVehicleIdState),
    [vehicles, motorizedVehicles, activeVehicleIdState]
  );

  const activeVehicleId = activeVehicle?.id || '';

  useEffect(() => {
    if (vehicles.length === 0) return;
    if (activeVehicle && activeVehicle.id !== activeVehicleIdState) {
      setActiveVehicleIdState(activeVehicle.id);
      saveStoredActiveVehicleId(activeVehicle.id);
    }
  }, [vehicles.length, activeVehicle, activeVehicleIdState]);

  const requestVehicleSwitch = useCallback(
    (vehicleId: string, options?: { immediate?: boolean }) => {
      if (!vehicleId || vehicleId === activeVehicleId) return;
      const target = vehicles.find((v) => v.id === vehicleId);
      if (!target) return;
      if (options?.immediate) {
        setActiveVehicleIdState(target.id);
        saveStoredActiveVehicleId(target.id);
        setHasUnsavedFormChanges(false);
        setPendingVehicleSwitchId(null);
        const assetWord = target.vehicleType === 'trailer' ? 'trailer' : 'vehicle';
        pushToast(`Switched active ${assetWord} to ${target.name}.`, 'info');
        return;
      }
      setPendingVehicleSwitchId(vehicleId);
    },
    [activeVehicleId, vehicles, pushToast]
  );

  const confirmVehicleSwitch = useCallback(() => {
    if (!pendingVehicleSwitchId) return;
    const target = vehicles.find((v) => v.id === pendingVehicleSwitchId);
    if (target) {
      setActiveVehicleIdState(target.id);
      saveStoredActiveVehicleId(target.id);
      setHasUnsavedFormChanges(false);
      const assetWord = target.vehicleType === 'trailer' ? 'trailer' : 'vehicle';
      pushToast(`Switched active ${assetWord} to ${target.name}.`, 'info');
    }
    setPendingVehicleSwitchId(null);
  }, [pendingVehicleSwitchId, vehicles, pushToast]);

  const cancelVehicleSwitch = useCallback(() => {
    setPendingVehicleSwitchId(null);
  }, []);

  const addVehicle = useCallback(
    async (draft: VehicleDraft): Promise<string> => {
      const { mode, profile, isOnline, isConnected } = bridge.getSession();
      const now = new Date().toISOString();
      const id = generateUuid();
      const resolvedVehicleType = draft.vehicleType || 'vehicle';
      const resolvedTrailerType = normalizeTrailerType(resolvedVehicleType, draft.trailerType);
      const normalizedDraft: VehicleDraft = {
        ...draft,
        vehicleType: resolvedVehicleType,
        ...(resolvedTrailerType ? { trailerType: resolvedTrailerType } : {}),
      };
      if (resolvedVehicleType !== 'trailer') {
        delete normalizedDraft.trailerType;
      }

      if (mode === 'demo') {
        const next: Vehicle = {
          ...normalizedDraft,
          id,
          householdId: DEMO_HOUSEHOLD_ID,
          version: 1,
          syncStatus: 'synced',
          createdAt: now,
          updatedAt: now,
        };
        const updated = [...vehiclesRef.current, next];
        vehiclesRef.current = updated;
        setVehicles(updated);
        bridge.persistDemoSnapshot({ vehicles: updated });
        pushToast(`Added ${draft.name}.`);
        return id;
      }

      const next: Vehicle = {
        ...normalizedDraft,
        id,
        householdId: profile.householdId || 'pending-household',
        version: 1,
        syncStatus: 'pending',
        createdAt: now,
        updatedAt: now,
      };
      await putVehicleLocal(next);
      await bridge.refreshFromIndexedDb();

      if (isOnline && isConnected) {
        pushToast(`Added ${draft.name} — syncing…`);
        void bridge.triggerBackgroundSync({ silent: true });
      } else {
        pushToast(`Added ${draft.name} offline — queued for sync.`, 'info');
      }
      return id;
    },
    [bridge, pushToast]
  );

  const editVehicle = useCallback(
    async (vehicleId: string, draft: Partial<VehicleDraft>) => {
      const { mode, isOnline, isConnected } = bridge.getSession();
      const now = new Date().toISOString();

      const applyVehicleUpdate = (v: Vehicle): Vehicle => {
        const merged: Vehicle = { ...v, ...draft, updatedAt: now };
        const nextType = merged.vehicleType || 'vehicle';
        if (nextType === 'trailer') {
          merged.trailerType = normalizeTrailerType('trailer', merged.trailerType);
        } else {
          delete merged.trailerType;
        }
        if ('specsJson' in draft && !draft.specsJson) {
          delete merged.specsJson;
        }
        if ('notes' in draft) {
          merged.notes = typeof draft.notes === 'string' ? draft.notes : '';
        }
        return merged;
      };

      if (mode === 'demo') {
        const updated = vehiclesRef.current.map((v) =>
          v.id === vehicleId ? applyVehicleUpdate(v) : v
        );
        vehiclesRef.current = updated;
        setVehicles(updated);
        bridge.persistDemoSnapshot({ vehicles: updated });
        pushToast('Fleet asset updated.');
        return;
      }

      const existing = vehiclesRef.current.find((v) => v.id === vehicleId);
      if (!existing) return;

      const updated: Vehicle = {
        ...applyVehicleUpdate(existing),
        syncStatus: 'pending',
      };
      await putVehicleLocal(updated);
      await bridge.refreshFromIndexedDb();

      if (isOnline && isConnected) {
        pushToast('Fleet asset updated — syncing…');
        void bridge.triggerBackgroundSync({ silent: true });
      } else {
        pushToast('Fleet asset updated offline — queued for sync.', 'info');
      }
    },
    [bridge, pushToast]
  );

  const removeVehicle = useCallback(
    async (vehicleId: string) => {
      const { mode, isOnline, isConnected } = bridge.getSession();
      const target = vehiclesRef.current.find((v) => v.id === vehicleId);
      const isTrailer = target?.vehicleType === 'trailer';
      const linkedAtts = bridge.getLinkedAttachmentsForVehicle(vehicleId);

      if (mode === 'demo') {
        const nextVehicles = vehiclesRef.current.filter((v) => v.id !== vehicleId);
        vehiclesRef.current = nextVehicles;
        setVehicles(nextVehicles);
        await bridge.cascadeRemoveVehicleInDemo(vehicleId, isTrailer);
        pushToast(isTrailer ? 'Trailer removed.' : 'Vehicle removed.', 'info');
        return;
      }

      if (isTrailer) {
        await clearTrailerReferencesLocal(vehicleId);
      }
      await deleteVehicleIssuesForVehicleLocal(vehicleId);
      await deleteChecklistRunsForVehicleLocal(vehicleId);
      await unbindChecklistTemplatesForVehicleLocal(vehicleId);
      await deleteWearItemsForVehicleLocal(vehicleId);
      await unbindPartsForVehicleLocal(vehicleId);
      for (const a of linkedAtts) {
        await deleteAttachmentLocal(a.id);
      }
      await deleteVehicleLocal(vehicleId);
      await putPendingDeleteLocal('vehicle', vehicleId);
      await bridge.refreshFromIndexedDb();

      if (isOnline && isConnected) {
        pushToast(isTrailer ? 'Trailer removed.' : 'Vehicle removed.', 'info');
        void bridge.triggerBackgroundSync({ silent: true });
      } else {
        pushToast('Removed locally — queued for sync.', 'info');
      }
    },
    [bridge, pushToast]
  );

  const value = useMemo<FleetContextValue>(
    () => ({
      vehicles,
      motorizedVehicles,
      trailers,
      activeVehicleId,
      activeVehicle,
      hasUnsavedFormChanges,
      setHasUnsavedFormChanges,
      pendingVehicleSwitchId,
      requestVehicleSwitch,
      confirmVehicleSwitch,
      cancelVehicleSwitch,
      addVehicle,
      editVehicle,
      removeVehicle,
    }),
    [
      vehicles,
      motorizedVehicles,
      trailers,
      activeVehicleId,
      activeVehicle,
      hasUnsavedFormChanges,
      pendingVehicleSwitchId,
      requestVehicleSwitch,
      confirmVehicleSwitch,
      cancelVehicleSwitch,
      addVehicle,
      editVehicle,
      removeVehicle,
    ]
  );

  return <FleetContext.Provider value={value}>{children}</FleetContext.Provider>;
};

export function useFleet(): FleetContextValue {
  const ctx = useContext(FleetContext);
  if (!ctx) throw new Error('useFleet must be used inside FleetProvider');
  return ctx;
}
