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
  ApiError,
  checkLocalBootstrapStatus,
  createLocalPreviewHousehold,
  formatApiErrorMessage,
  logoutHouseholdSession,
  verifyHouseholdPin,
} from '../services/apiClient';
import {
  loadDemoBundle,
  persistDemoBundleToStorage,
  type HouseholdDataBundle,
} from '../services/backupService';
import {
  clearAllHouseholdIndexedDb,
  getSyncWatermarkLocal,
  requestPersistentStorage,
} from '../services/localDb';
import {
  conflictKey,
  executeSyncCycle,
  loadHydratedLocalSnapshot,
  mergeConflicts,
  resolveSyncConflictRecord,
  type HydratedLocalSnapshot,
} from '../services/syncEngine';
import { useOnlineStatus } from '../hooks/usePWAInstall';
import type {
  Attachment,
  DataMode,
  HouseholdProfile,
  SyncConflict,
  Vehicle,
} from '../types';

export type ThemePreference = 'system' | 'light' | 'dark';

export interface ToastMessage {
  id: string;
  text: string;
  variant: 'success' | 'info' | 'error';
}

export interface LocalBootstrapStatus {
  checked: boolean;
  supported: boolean;
  hasHouseholds: boolean;
}

export interface SyncNowOptions {
  silent?: boolean;
  forceFull?: boolean;
}

export interface UiPreferencesContextValue {
  theme: 'light' | 'dark';
  themePreference: ThemePreference;
  setThemePreference: (pref: ThemePreference) => void;
  toggleTheme: () => void;
  autoCaptureGps: boolean;
  setAutoCaptureGps: (enabled: boolean) => void;
  pushToast: (text: string, variant?: ToastMessage['variant']) => void;
  dismissToast: (id: string) => void;
}

export interface ToastContextValue {
  toasts: ToastMessage[];
  dismissToast: (id: string) => void;
}

export interface SyncContextValue {
  mode: DataMode;
  setMode: (mode: DataMode) => void;
  profile: HouseholdProfile;
  driverDisplayName: string;
  showOnboardingModal: boolean;
  setShowOnboardingModal: (open: boolean) => void;
  bootstrapStatus: LocalBootstrapStatus;
  isOnline: boolean;
  isSyncing: boolean;
  pendingCount: number;
  lastSyncedAt: string | null;
  dataLoading: boolean;
  syncError: string | null;
  syncAuthRequired: boolean;
  syncConflicts: SyncConflict[];
  conflictModalOpen: boolean;
  updateDriverName: (name: string) => void;
  configureHousehold: (input: {
    driverName: string;
    householdPin: string;
  }) => Promise<{ householdId: string; householdName: string }>;
  createLocalHousehold: (input: {
    driverName: string;
    householdName: string;
    pin: string;
  }) => Promise<{ householdId: string; householdName: string }>;
  continueInDemoMode: (driverName?: string) => void;
  disconnectHousehold: () => Promise<void>;
  syncNow: (options?: SyncNowOptions) => Promise<void>;
  openConflictModal: () => void;
  deferSyncConflicts: () => void;
  resolveSyncConflict: (
    conflict: SyncConflict,
    resolution: 'keep_local' | 'use_server'
  ) => Promise<void>;
}

export interface FleetSyncBridgeHandler {
  applyVehicles: (vehicles: Vehicle[]) => void;
  getVehicles: () => Vehicle[];
}

export interface RecordsSyncBridgeHandler {
  applyRecords: (bundle: Omit<HouseholdDataBundle, 'vehicles'>) => void;
  getRecordsBundle: () => Omit<HouseholdDataBundle, 'vehicles'>;
  getRecordByTypeAndId: (entityType: SyncConflict['entityType'], id: string) => unknown;
  cascadeRemoveVehicleInDemo: (vehicleId: string, isTrailer: boolean) => Promise<void>;
  getLinkedAttachmentsForVehicle: (vehicleId: string) => Attachment[];
}

export interface SyncSessionSnapshot {
  mode: DataMode;
  profile: HouseholdProfile;
  isOnline: boolean;
  driverDisplayName: string;
  isConnected: boolean;
}

/**
 * Stable ref-backed bridge consumed by FleetProvider & RecordsProvider.
 * Its context reference NEVER changes, guaranteeing that high-frequency sync state
 * (`isSyncing`, `pendingCount`, `lastSyncedAt`, `toasts`) never cascades re-renders
 * down into FleetContext or RecordsContext.
 */
export interface SyncBridgeValue {
  getSession: () => SyncSessionSnapshot;
  triggerBackgroundSync: (options?: SyncNowOptions) => Promise<void>;
  refreshFromIndexedDb: () => Promise<void>;
  setLastSyncedAtDirect: (iso: string) => void;
  registerFleetHandler: (handler: FleetSyncBridgeHandler) => void;
  registerRecordsHandler: (handler: RecordsSyncBridgeHandler) => void;
  applyFullBundleToState: (bundle: HouseholdDataBundle) => void;
  getFullBundleFromState: () => HouseholdDataBundle;
  persistDemoSnapshot: (overrides?: Partial<HouseholdDataBundle>) => void;
  cascadeRemoveVehicleInDemo: (vehicleId: string, isTrailer: boolean) => Promise<void>;
  getLinkedAttachmentsForVehicle: (vehicleId: string) => Attachment[];
}

const THEME_STORAGE_KEY = 'rigstats_theme_v1';
const MODE_STORAGE_KEY = 'rigstats_mode_v2';
const AUTO_GPS_STORAGE_KEY = 'rigstats_auto_gps_v1';
const PROFILE_STORAGE_KEY = 'rigstats_household_profile_v1';

const DEFAULT_PROFILE: HouseholdProfile = {
  driverName: '',
  householdPin: '',
  householdId: '',
  householdName: '',
  onboardingCompleted: false,
};

const EMPTY_BUNDLE: HouseholdDataBundle = {
  vehicles: [],
  trips: [],
  expenses: [],
  tireSets: [],
  tireEvents: [],
  maintenancePlans: [],
  vehicleIssues: [],
  checklistTemplates: [],
  checklistRuns: [],
  attachments: [],
  wearItems: [],
  partsInventory: [],
};

export function isHouseholdConnected(
  p: Pick<HouseholdProfile, 'householdId' | 'householdPin'>
): boolean {
  return Boolean(p.householdId?.trim() || p.householdPin?.trim());
}

/**
 * Only clear IndexedDB when switching from one verified household to a DIFFERENT household.
 * Re-authenticating with the same PIN after session cookie expiry (when householdPin was cleared to '')
 * must keep all unsynced offline IndexedDB records and queued receipts intact.
 */
export function shouldClearHouseholdCacheOnConfigure(
  previousHouseholdId: string | null | undefined,
  verifiedHouseholdId: string
): boolean {
  const prev = (previousHouseholdId || '').trim();
  const next = verifiedHouseholdId.trim();
  return Boolean(prev) && prev !== next;
}

export function hasNonDeferredConflict(
  incoming: SyncConflict[],
  deferredVersions: ReadonlyMap<string, number>
): boolean {
  return incoming.some((c) => deferredVersions.get(conflictKey(c)) !== c.serverVersion);
}

function getSystemDarkPreference(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return false;
  }
  return window.matchMedia('(prefers-color-scheme: dark)').matches;
}

function loadStoredProfile(): HouseholdProfile {
  try {
    const raw = localStorage.getItem(PROFILE_STORAGE_KEY);
    if (!raw) return DEFAULT_PROFILE;
    const parsed = JSON.parse(raw) as Partial<HouseholdProfile>;
    return {
      driverName: typeof parsed.driverName === 'string' ? parsed.driverName : '',
      householdPin: typeof parsed.householdPin === 'string' ? parsed.householdPin : '',
      householdId: typeof parsed.householdId === 'string' ? parsed.householdId : '',
      householdName: typeof parsed.householdName === 'string' ? parsed.householdName : '',
      onboardingCompleted: Boolean(parsed.onboardingCompleted),
    };
  } catch {
    return DEFAULT_PROFILE;
  }
}

function saveStoredProfile(profile: HouseholdProfile): void {
  try {
    // Never persist plaintext PIN in localStorage once a verified household session exists
    const toPersist: HouseholdProfile = profile.householdId
      ? { ...profile, householdPin: '' }
      : profile;
    localStorage.setItem(PROFILE_STORAGE_KEY, JSON.stringify(toPersist));
  } catch {
    // ignore storage quota errors
  }
}

const UiPreferencesContext = createContext<UiPreferencesContextValue | null>(null);
const ToastContext = createContext<ToastContextValue | null>(null);
const SyncContext = createContext<SyncContextValue | null>(null);
const SyncBridgeContext = createContext<SyncBridgeValue | null>(null);
const DataLoadingContext = createContext<boolean>(false);

export const UiPreferencesProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [themePreference, setThemePreferenceState] = useState<ThemePreference>(() => {
    try {
      const stored = localStorage.getItem(THEME_STORAGE_KEY);
      if (stored === 'dark' || stored === 'light' || stored === 'system') return stored;
    } catch {
      // ignore
    }
    return 'system';
  });

  const [systemPrefersDark, setSystemPrefersDark] = useState<boolean>(getSystemDarkPreference);

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const handleChange = (e: MediaQueryListEvent) => setSystemPrefersDark(e.matches);
    setSystemPrefersDark(mq.matches);
    mq.addEventListener('change', handleChange);
    return () => mq.removeEventListener('change', handleChange);
  }, []);

  const theme: 'light' | 'dark' =
    themePreference === 'system' ? (systemPrefersDark ? 'dark' : 'light') : themePreference;

  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
  }, [theme]);

  const [autoCaptureGps, setAutoCaptureGpsState] = useState<boolean>(() => {
    try {
      const stored = localStorage.getItem(AUTO_GPS_STORAGE_KEY);
      if (stored === 'false') return false;
    } catch {
      // ignore
    }
    return true;
  });

  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  const setThemePreference = useCallback((pref: ThemePreference) => {
    setThemePreferenceState(pref);
    try {
      localStorage.setItem(THEME_STORAGE_KEY, pref);
    } catch {
      // ignore
    }
  }, []);

  const toggleTheme = useCallback(() => {
    setThemePreference(theme === 'light' ? 'dark' : 'light');
  }, [theme, setThemePreference]);

  const setAutoCaptureGps = useCallback((enabled: boolean) => {
    setAutoCaptureGpsState(enabled);
    try {
      localStorage.setItem(AUTO_GPS_STORAGE_KEY, String(enabled));
    } catch {
      // ignore
    }
  }, []);

  const pushToast = useCallback((text: string, variant: ToastMessage['variant'] = 'success') => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    setToasts((prev) => [...prev.slice(-3), { id, text, variant }]);
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 3600);
  }, []);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const uiValue = useMemo<UiPreferencesContextValue>(
    () => ({
      theme,
      themePreference,
      setThemePreference,
      toggleTheme,
      autoCaptureGps,
      setAutoCaptureGps,
      pushToast,
      dismissToast,
    }),
    [
      theme,
      themePreference,
      setThemePreference,
      toggleTheme,
      autoCaptureGps,
      setAutoCaptureGps,
      pushToast,
      dismissToast,
    ]
  );

  const toastValue = useMemo<ToastContextValue>(
    () => ({ toasts, dismissToast }),
    [toasts, dismissToast]
  );

  return (
    <UiPreferencesContext.Provider value={uiValue}>
      <ToastContext.Provider value={toastValue}>{children}</ToastContext.Provider>
    </UiPreferencesContext.Provider>
  );
};

export const SyncProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const isOnline = useOnlineStatus();
  const { pushToast } = useUiPreferences();

  useEffect(() => {
    void requestPersistentStorage();
  }, []);

  const [profile, setProfile] = useState<HouseholdProfile>(loadStoredProfile);
  const [mode, setModeState] = useState<DataMode>(() => {
    try {
      const storedMode = localStorage.getItem(MODE_STORAGE_KEY);
      if (storedMode === 'synced' || storedMode === 'demo') return storedMode;
    } catch {
      // ignore
    }
    return isHouseholdConnected(loadStoredProfile()) ? 'synced' : 'demo';
  });

  const [showOnboardingModal, setShowOnboardingModal] = useState<boolean>(() => {
    const initial = loadStoredProfile();
    return !initial.onboardingCompleted && !isHouseholdConnected(initial);
  });

  const [bootstrapStatus, setBootstrapStatus] = useState<LocalBootstrapStatus>({
    checked: false,
    supported: false,
    hasHouseholds: true,
  });

  const [pendingCount, setPendingCount] = useState<number>(0);
  const [isSyncing, setIsSyncing] = useState<boolean>(false);
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(null);
  const [dataLoading, setDataLoading] = useState<boolean>(false);
  const [syncError, setSyncError] = useState<string | null>(null);
  const [syncAuthRequired, setSyncAuthRequired] = useState<boolean>(false);
  const [syncConflicts, setSyncConflicts] = useState<SyncConflict[]>([]);
  const [conflictModalOpen, setConflictModalOpen] = useState<boolean>(false);

  const syncInFlightRef = useRef<boolean>(false);
  const syncQueuedRef = useRef<boolean>(false);
  const syncQueuedForceFullRef = useRef<boolean>(false);
  const profileRef = useRef<HouseholdProfile>(profile);
  const modeRef = useRef<DataMode>(mode);
  const isOnlineRef = useRef<boolean>(isOnline);
  const syncConflictsRef = useRef<SyncConflict[]>(syncConflicts);
  const deferredConflictVersionsRef = useRef<Map<string, number>>(new Map());

  const fleetHandlerRef = useRef<FleetSyncBridgeHandler | null>(null);
  const recordsHandlerRef = useRef<RecordsSyncBridgeHandler | null>(null);

  useEffect(() => {
    profileRef.current = profile;
  }, [profile]);
  useEffect(() => {
    modeRef.current = mode;
  }, [mode]);
  useEffect(() => {
    isOnlineRef.current = isOnline;
  }, [isOnline]);
  useEffect(() => {
    syncConflictsRef.current = syncConflicts;
  }, [syncConflicts]);

  useEffect(() => {
    let active = true;
    void checkLocalBootstrapStatus().then((res) => {
      if (!active) return;
      setBootstrapStatus({
        checked: true,
        supported: res.supported,
        hasHouseholds: res.hasHouseholds,
      });
    });
    return () => {
      active = false;
    };
  }, []);

  const driverDisplayName = useMemo(() => {
    if (profile.driverName.trim()) return profile.driverName.trim();
    return mode === 'demo' ? 'Driver (Demo)' : 'Household Driver';
  }, [profile.driverName, mode]);

  const applyFullBundleToState = useCallback((bundle: HouseholdDataBundle) => {
    fleetHandlerRef.current?.applyVehicles(bundle.vehicles);
    recordsHandlerRef.current?.applyRecords({
      trips: bundle.trips,
      expenses: bundle.expenses,
      tireSets: bundle.tireSets,
      tireEvents: bundle.tireEvents,
      maintenancePlans: bundle.maintenancePlans,
      vehicleIssues: bundle.vehicleIssues,
      checklistTemplates: bundle.checklistTemplates,
      checklistRuns: bundle.checklistRuns,
      attachments: bundle.attachments,
      wearItems: bundle.wearItems,
      partsInventory: bundle.partsInventory,
    });
  }, []);

  const applySnapshot = useCallback(
    (snapshot: HydratedLocalSnapshot) => {
      applyFullBundleToState(snapshot);
      setPendingCount(snapshot.pendingCount);
    },
    [applyFullBundleToState]
  );

  const refreshFromIndexedDb = useCallback(async () => {
    const snapshot = await loadHydratedLocalSnapshot();
    applySnapshot(snapshot);
  }, [applySnapshot]);

  const openConflictModal = useCallback(() => {
    if (syncConflictsRef.current.length > 0) {
      setConflictModalOpen(true);
    }
  }, []);

  const deferSyncConflicts = useCallback(() => {
    for (const c of syncConflictsRef.current) {
      deferredConflictVersionsRef.current.set(conflictKey(c), c.serverVersion);
    }
    setConflictModalOpen(false);
  }, []);

  const runSync = useCallback(
    async (options?: {
      silent?: boolean;
      forceFull?: boolean;
      overridePin?: string;
      overrideHouseholdId?: string;
    }) => {
      const explicitPin = (options?.overridePin ?? profileRef.current.householdPin).trim();
      const connected = Boolean(
        explicitPin || options?.overrideHouseholdId || profileRef.current.householdId
      );
      if (!connected) return;
      if (!isOnlineRef.current) {
        if (!options?.silent) {
          pushToast('Device is offline — changes stay queued in IndexedDB.', 'info');
        }
        return;
      }

      if (syncInFlightRef.current) {
        syncQueuedRef.current = true;
        if (options?.forceFull) syncQueuedForceFullRef.current = true;
        return;
      }

      syncInFlightRef.current = true;
      setIsSyncing(true);
      setSyncError(null);
      setSyncAuthRequired(false);

      try {
        const result = await executeSyncCycle({
          explicitPin,
          forceFull: options?.forceFull,
        });

        const { verified } = result;
        if (
          verified.householdId !== profileRef.current.householdId ||
          verified.householdName !== profileRef.current.householdName ||
          (verified.sessionActive && profileRef.current.householdPin)
        ) {
          const updatedProfile: HouseholdProfile = {
            ...profileRef.current,
            householdPin: verified.sessionActive ? '' : profileRef.current.householdPin,
            householdId: verified.householdId,
            householdName: verified.householdName,
          };
          profileRef.current = updatedProfile;
          setProfile(updatedProfile);
          saveStoredProfile(updatedProfile);
        }

        // Only update Fleet/Records state when local DB changed or a full sync ran
        if (result.snapshot) {
          applySnapshot(result.snapshot);
        }
        setLastSyncedAt(result.lastSyncedAt);

        if (result.rejectedAttachments.length > 0) {
          const first = result.rejectedAttachments[0];
          const rejectionMsg =
            result.rejectedAttachments.length === 1
              ? `Attachment "${first.fileName}" could not be uploaded (${first.reason}). Other records synced.`
              : `${result.rejectedAttachments.length} attachments could not be uploaded (e.g. "${first.fileName}": ${first.reason}). Other records synced.`;
          setSyncError(rejectionMsg);
          pushToast(rejectionMsg, 'error');
        }

        if (result.conflicts.length > 0) {
          const hasNew = hasNonDeferredConflict(
            result.conflicts,
            deferredConflictVersionsRef.current
          );
          setSyncConflicts((prev) => mergeConflicts(prev, result.conflicts));
          if (hasNew) {
            setConflictModalOpen(true);
          }
          if (hasNew || !options?.silent) {
            pushToast(
              `${result.conflicts.length} version conflict${result.conflicts.length === 1 ? '' : 's'} detected — review required.`,
              'info'
            );
          }
        } else if (!options?.silent && result.rejectedAttachments.length === 0) {
          pushToast(
            options?.forceFull
              ? `Full sync completed with ${verified.householdName}.`
              : `Synced with ${verified.householdName}.`
          );
        }
      } catch (err) {
        const isAuthErr = err instanceof ApiError && err.status === 401;
        setSyncAuthRequired(isAuthErr);
        const msg = formatApiErrorMessage(err, 'Unable to sync with household database.');
        setSyncError(msg);
        if (!options?.silent) {
          pushToast(msg, 'error');
        }
      } finally {
        syncInFlightRef.current = false;
        setIsSyncing(false);
        if (syncQueuedRef.current) {
          const nextForceFull = syncQueuedForceFullRef.current;
          syncQueuedRef.current = false;
          syncQueuedForceFullRef.current = false;
          void runSync({ silent: true, forceFull: nextForceFull });
        }
      }
    },
    [applySnapshot, pushToast]
  );

  const syncNow = useCallback(
    async (options?: SyncNowOptions) => {
      if (modeRef.current !== 'synced') return;
      await runSync(options);
    },
    [runSync]
  );

  const resolveSyncConflict = useCallback(
    async (conflict: SyncConflict, resolution: 'keep_local' | 'use_server') => {
      const key = conflictKey(conflict);
      const res = await resolveSyncConflictRecord({
        conflict,
        resolution,
        pin: profileRef.current.householdPin.trim(),
        isConnected: isHouseholdConnected(profileRef.current),
        getLocalRecord: (entityType, id) => {
          if (entityType === 'vehicle') {
            return fleetHandlerRef.current?.getVehicles().find((v) => v.id === id);
          }
          return recordsHandlerRef.current?.getRecordByTypeAndId(entityType, id);
        },
      });

      if (!res.resolved) {
        pushToast(res.message, res.variant);
        return;
      }

      deferredConflictVersionsRef.current.delete(key);
      const remainingCount = syncConflictsRef.current.filter((c) => conflictKey(c) !== key).length;
      setSyncConflicts((prev) => prev.filter((c) => conflictKey(c) !== key));
      if (remainingCount === 0) {
        setConflictModalOpen(false);
      }
      if (res.snapshot) {
        applySnapshot(res.snapshot);
      } else {
        await refreshFromIndexedDb();
      }
      pushToast(res.message, res.variant);
    },
    [applySnapshot, pushToast, refreshFromIndexedDb]
  );

  // Hydrate Demo Mode or IndexedDB state whenever mode changes
  useEffect(() => {
    let cancelled = false;

    if (mode === 'demo') {
      setSyncError(null);
      setSyncAuthRequired(false);
      deferredConflictVersionsRef.current.clear();
      setSyncConflicts([]);
      setConflictModalOpen(false);
      setPendingCount(0);
      setDataLoading(true);

      void loadDemoBundle()
        .then((bundle) => {
          if (cancelled) return;
          applyFullBundleToState(bundle);
        })
        .catch((err) => {
          if (!cancelled) {
            setSyncError(err instanceof Error ? err.message : 'Could not load demo sample data.');
          }
        })
        .finally(() => {
          if (!cancelled) setDataLoading(false);
        });

      return () => {
        cancelled = true;
      };
    }

    setDataLoading(true);
    setSyncError(null);
    setSyncAuthRequired(false);

    const hydrate = async () => {
      try {
        await refreshFromIndexedDb();
        if (!cancelled && profileRef.current.householdId) {
          const wm = await getSyncWatermarkLocal(profileRef.current.householdId).catch(() => null);
          if (!cancelled && wm?.updatedAt) {
            setLastSyncedAt(wm.updatedAt);
          }
        }
      } catch (err) {
        if (!cancelled) {
          setSyncError(err instanceof Error ? err.message : 'Could not read offline storage.');
        }
      } finally {
        if (!cancelled) setDataLoading(false);
      }

      if (!cancelled && isOnlineRef.current && isHouseholdConnected(profileRef.current)) {
        await runSync({ silent: true });
      }
    };

    void hydrate();

    return () => {
      cancelled = true;
    };
  }, [mode, applyFullBundleToState, refreshFromIndexedDb, runSync]);

  // Automatically sync when returning online in synced mode
  useEffect(() => {
    if (mode === 'synced' && isOnline && isHouseholdConnected(profile)) {
      void runSync({ silent: true });
    }
  }, [mode, isOnline, profile, runSync]);

  const setMode = useCallback((nextMode: DataMode) => {
    if (nextMode === 'synced' && !isHouseholdConnected(profileRef.current)) {
      setShowOnboardingModal(true);
      return;
    }
    setSyncError(null);
    setSyncAuthRequired(false);
    setModeState(nextMode);
    try {
      localStorage.setItem(MODE_STORAGE_KEY, nextMode);
    } catch {
      // ignore
    }
  }, []);

  const updateDriverName = useCallback(
    (name: string) => {
      const cleaned = name.trim().slice(0, 60);
      const next: HouseholdProfile = { ...profileRef.current, driverName: cleaned };
      profileRef.current = next;
      setProfile(next);
      saveStoredProfile(next);
      pushToast('Driver name updated.');
    },
    [pushToast]
  );

  const configureHousehold = useCallback(
    async (input: { driverName: string; householdPin: string }) => {
      const trimmedPin = input.householdPin.trim();
      const trimmedDriver = input.driverName.trim().slice(0, 60);
      if (!trimmedPin) {
        throw new Error('Enter your Household PIN.');
      }

      const verified = await verifyHouseholdPin(trimmedPin, trimmedDriver);

      const previousHouseholdId = profileRef.current.householdId;
      const householdChanged = shouldClearHouseholdCacheOnConfigure(
        previousHouseholdId,
        verified.householdId
      );
      const isInitialConnect = !(previousHouseholdId || '').trim();

      if (householdChanged) {
        await clearAllHouseholdIndexedDb();
        applyFullBundleToState(EMPTY_BUNDLE);
        deferredConflictVersionsRef.current.clear();
        setSyncConflicts([]);
        setConflictModalOpen(false);
        setPendingCount(0);
        setLastSyncedAt(null);
      }
      setSyncError(null);
      setSyncAuthRequired(false);

      const nextProfile: HouseholdProfile = {
        driverName: trimmedDriver || profileRef.current.driverName || 'Driver',
        householdPin: verified.sessionActive ? '' : trimmedPin,
        householdId: verified.householdId,
        householdName: verified.householdName,
        onboardingCompleted: true,
      };

      profileRef.current = nextProfile;
      setProfile(nextProfile);
      saveStoredProfile(nextProfile);

      modeRef.current = 'synced';
      setModeState('synced');
      try {
        localStorage.setItem(MODE_STORAGE_KEY, 'synced');
      } catch {
        // ignore
      }

      setShowOnboardingModal(false);
      await runSync({
        silent: true,
        forceFull: householdChanged || isInitialConnect,
        overridePin: verified.sessionActive ? undefined : trimmedPin,
        overrideHouseholdId: verified.householdId,
      });
      pushToast(`Connected to ${verified.householdName}.`);
      return verified;
    },
    [applyFullBundleToState, pushToast, runSync]
  );

  const createLocalHousehold = useCallback(
    async (input: { driverName: string; householdName: string; pin: string }) => {
      const trimmedPin = input.pin.trim();
      const trimmedName = input.householdName.trim();
      const trimmedDriver = input.driverName.trim().slice(0, 60);

      if (!trimmedName) throw new Error('Enter a household name.');
      if (trimmedPin.length < 4) throw new Error('PIN must be at least 4 characters.');

      const created = await createLocalPreviewHousehold(trimmedName, trimmedPin);
      setBootstrapStatus({ checked: true, supported: true, hasHouseholds: true });

      await clearAllHouseholdIndexedDb();
      applyFullBundleToState(EMPTY_BUNDLE);
      deferredConflictVersionsRef.current.clear();
      setSyncConflicts([]);
      setConflictModalOpen(false);
      setPendingCount(0);
      setLastSyncedAt(null);
      setSyncError(null);
      setSyncAuthRequired(false);

      const nextProfile: HouseholdProfile = {
        driverName: trimmedDriver || profileRef.current.driverName || 'Driver',
        householdPin: created.sessionActive ? '' : trimmedPin,
        householdId: created.householdId,
        householdName: created.householdName,
        onboardingCompleted: true,
      };
      profileRef.current = nextProfile;
      setProfile(nextProfile);
      saveStoredProfile(nextProfile);

      modeRef.current = 'synced';
      setModeState('synced');
      try {
        localStorage.setItem(MODE_STORAGE_KEY, 'synced');
      } catch {
        // ignore
      }

      setShowOnboardingModal(false);
      await runSync({
        silent: true,
        forceFull: true,
        overridePin: created.sessionActive ? undefined : trimmedPin,
        overrideHouseholdId: created.householdId,
      });
      pushToast(`Created and connected to ${created.householdName}.`);
      return created;
    },
    [applyFullBundleToState, pushToast, runSync]
  );

  const continueInDemoMode = useCallback((driverName?: string) => {
    const nextProfile: HouseholdProfile = {
      ...profileRef.current,
      driverName: (driverName ?? profileRef.current.driverName).trim().slice(0, 60),
      onboardingCompleted: true,
    };
    profileRef.current = nextProfile;
    setProfile(nextProfile);
    saveStoredProfile(nextProfile);

    modeRef.current = 'demo';
    setModeState('demo');
    try {
      localStorage.setItem(MODE_STORAGE_KEY, 'demo');
    } catch {
      // ignore
    }
    setShowOnboardingModal(false);
  }, []);

  const disconnectHousehold = useCallback(async () => {
    await logoutHouseholdSession().catch(() => undefined);
    await clearAllHouseholdIndexedDb();
    const nextProfile: HouseholdProfile = {
      ...profileRef.current,
      householdPin: '',
      householdId: '',
      householdName: '',
      onboardingCompleted: true,
    };
    profileRef.current = nextProfile;
    setProfile(nextProfile);
    saveStoredProfile(nextProfile);

    modeRef.current = 'demo';
    setModeState('demo');
    try {
      localStorage.setItem(MODE_STORAGE_KEY, 'demo');
    } catch {
      // ignore
    }
    deferredConflictVersionsRef.current.clear();
    setSyncConflicts([]);
    setConflictModalOpen(false);
    setPendingCount(0);
    setLastSyncedAt(null);
    setSyncError(null);
    setSyncAuthRequired(false);
    pushToast('Disconnected household & cleared local cache. Switched to Demo Mode.', 'info');
  }, [pushToast]);

  // Ref-backed latest callbacks so SyncBridgeValue NEVER changes identity
  const runSyncRef = useRef(runSync);
  runSyncRef.current = runSync;
  const refreshRef = useRef(refreshFromIndexedDb);
  refreshRef.current = refreshFromIndexedDb;
  const applyBundleRef = useRef(applyFullBundleToState);
  applyBundleRef.current = applyFullBundleToState;

  const bridgeValue = useMemo<SyncBridgeValue>(
    () => ({
      getSession: () => {
        const p = profileRef.current;
        const m = modeRef.current;
        const driver = p.driverName.trim()
          ? p.driverName.trim()
          : m === 'demo'
          ? 'Driver (Demo)'
          : 'Household Driver';
        return {
          mode: m,
          profile: p,
          isOnline: isOnlineRef.current,
          driverDisplayName: driver,
          isConnected: isHouseholdConnected(p),
        };
      },
      triggerBackgroundSync: (options) => runSyncRef.current(options),
      refreshFromIndexedDb: () => refreshRef.current(),
      setLastSyncedAtDirect: (iso) => setLastSyncedAt(iso),
      registerFleetHandler: (handler) => {
        fleetHandlerRef.current = handler;
      },
      registerRecordsHandler: (handler) => {
        recordsHandlerRef.current = handler;
      },
      applyFullBundleToState: (bundle) => applyBundleRef.current(bundle),
      getFullBundleFromState: () => {
        const vehicles = fleetHandlerRef.current?.getVehicles() ?? [];
        const recs = recordsHandlerRef.current?.getRecordsBundle();
        return {
          vehicles,
          trips: recs?.trips ?? [],
          expenses: recs?.expenses ?? [],
          tireSets: recs?.tireSets ?? [],
          tireEvents: recs?.tireEvents ?? [],
          maintenancePlans: recs?.maintenancePlans ?? [],
          vehicleIssues: recs?.vehicleIssues ?? [],
          checklistTemplates: recs?.checklistTemplates ?? [],
          checklistRuns: recs?.checklistRuns ?? [],
          attachments: recs?.attachments ?? [],
          wearItems: recs?.wearItems ?? [],
          partsInventory: recs?.partsInventory ?? [],
        };
      },
      persistDemoSnapshot: (overrides) => {
        const vehicles = overrides?.vehicles ?? fleetHandlerRef.current?.getVehicles() ?? [];
        const recs = recordsHandlerRef.current?.getRecordsBundle();
        const bundle: HouseholdDataBundle = {
          vehicles,
          trips: overrides?.trips ?? recs?.trips ?? [],
          expenses: overrides?.expenses ?? recs?.expenses ?? [],
          tireSets: overrides?.tireSets ?? recs?.tireSets ?? [],
          tireEvents: overrides?.tireEvents ?? recs?.tireEvents ?? [],
          maintenancePlans: overrides?.maintenancePlans ?? recs?.maintenancePlans ?? [],
          vehicleIssues: overrides?.vehicleIssues ?? recs?.vehicleIssues ?? [],
          checklistTemplates: overrides?.checklistTemplates ?? recs?.checklistTemplates ?? [],
          checklistRuns: overrides?.checklistRuns ?? recs?.checklistRuns ?? [],
          attachments: overrides?.attachments ?? recs?.attachments ?? [],
          wearItems: overrides?.wearItems ?? recs?.wearItems ?? [],
          partsInventory: overrides?.partsInventory ?? recs?.partsInventory ?? [],
        };
        void persistDemoBundleToStorage(bundle).catch(() => {
          // ignore dynamic demo module load failure
        });
      },
      cascadeRemoveVehicleInDemo: async (vehicleId, isTrailer) => {
        await recordsHandlerRef.current?.cascadeRemoveVehicleInDemo(vehicleId, isTrailer);
      },
      getLinkedAttachmentsForVehicle: (vehicleId) => {
        return recordsHandlerRef.current?.getLinkedAttachmentsForVehicle(vehicleId) ?? [];
      },
    }),
    []
  );

  const syncValue = useMemo<SyncContextValue>(
    () => ({
      mode,
      setMode,
      profile,
      driverDisplayName,
      showOnboardingModal,
      setShowOnboardingModal,
      bootstrapStatus,
      isOnline,
      isSyncing,
      pendingCount,
      lastSyncedAt,
      dataLoading,
      syncError,
      syncAuthRequired,
      syncConflicts,
      conflictModalOpen,
      updateDriverName,
      configureHousehold,
      createLocalHousehold,
      continueInDemoMode,
      disconnectHousehold,
      syncNow,
      resolveSyncConflict,
      openConflictModal,
      deferSyncConflicts,
    }),
    [
      mode,
      setMode,
      profile,
      driverDisplayName,
      showOnboardingModal,
      bootstrapStatus,
      isOnline,
      isSyncing,
      pendingCount,
      lastSyncedAt,
      dataLoading,
      syncError,
      syncAuthRequired,
      syncConflicts,
      conflictModalOpen,
      updateDriverName,
      configureHousehold,
      createLocalHousehold,
      continueInDemoMode,
      disconnectHousehold,
      syncNow,
      resolveSyncConflict,
      openConflictModal,
      deferSyncConflicts,
    ]
  );

  return (
    <SyncBridgeContext.Provider value={bridgeValue}>
      <DataLoadingContext.Provider value={dataLoading}>
        <SyncContext.Provider value={syncValue}>{children}</SyncContext.Provider>
      </DataLoadingContext.Provider>
    </SyncBridgeContext.Provider>
  );
};

export function useDataLoading(): boolean {
  return useContext(DataLoadingContext);
}

export function useUiPreferences(): UiPreferencesContextValue {
  const ctx = useContext(UiPreferencesContext);
  if (!ctx) throw new Error('useUiPreferences must be used inside UiPreferencesProvider');
  return ctx;
}

export function useToasts(): ToastContextValue {
  const ctx = useContext(ToastContext);
  if (!ctx) throw new Error('useToasts must be used inside UiPreferencesProvider');
  return ctx;
}

export function useSync(): SyncContextValue {
  const ctx = useContext(SyncContext);
  if (!ctx) throw new Error('useSync must be used inside SyncProvider');
  return ctx;
}

export function useSyncBridge(): SyncBridgeValue {
  const ctx = useContext(SyncBridgeContext);
  if (!ctx) throw new Error('useSyncBridge must be used inside SyncProvider');
  return ctx;
}
