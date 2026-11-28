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
  deleteExpenseRemote,
  deleteTripRemote,
  deleteVehicleRemote,
  fetchExpensesRemote,
  fetchReceiptRemote,
  fetchTripsRemote,
  fetchVehiclesRemote,
  scanReceiptRemote,
  uploadReceiptRemote,
  upsertExpensesRemote,
  upsertTripsRemote,
  upsertVehiclesRemote,
  verifyHouseholdPin,
} from '../services/apiClient';
import {
  clearAllHouseholdIndexedDb,
  deleteExpenseLocal,
  deleteReceiptBlobLocal,
  deleteTripLocal,
  deleteVehicleLocal,
  getAllExpensesLocal,
  getAllPendingDeletesLocal,
  getAllReceiptBlobsLocal,
  getAllTripsLocal,
  getAllVehiclesLocal,
  getReceiptBlobLocal,
  putExpenseLocal,
  putExpensesBulkLocal,
  putPendingDeleteLocal,
  putReceiptBlobLocal,
  putTripLocal,
  putTripsBulkLocal,
  putVehicleLocal,
  putVehiclesBulkLocal,
  removePendingDeleteLocal,
  sortExpensesDesc,
  sortTripsDesc,
} from '../services/localDb';
import {
  clearDemoExpensesOnly,
  DEMO_HOUSEHOLD_ID,
  loadDemoState,
  resetDemoToSampleData,
  saveDemoState,
} from '../data/demoSeed';
import { useOnlineStatus } from '../hooks/usePWAInstall';
import type {
  DataMode,
  Expense,
  ExpenseDraft,
  HouseholdProfile,
  ScannedReceiptData,
  Trip,
  TripDraft,
  Vehicle,
  VehicleDraft,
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

interface AppContextValue {
  // Theme & Telemetry Preferences
  theme: 'light' | 'dark';
  themePreference: ThemePreference;
  setThemePreference: (pref: ThemePreference) => void;
  toggleTheme: () => void;
  autoCaptureGps: boolean;
  setAutoCaptureGps: (enabled: boolean) => void;

  // Data Mode & Household Profile
  mode: DataMode;
  setMode: (mode: DataMode) => void;
  profile: HouseholdProfile;
  driverDisplayName: string;
  showOnboardingModal: boolean;
  setShowOnboardingModal: (open: boolean) => void;
  bootstrapStatus: LocalBootstrapStatus;

  // Connectivity & Sync Engine
  isOnline: boolean;
  isSyncing: boolean;
  pendingCount: number;
  lastSyncedAt: string | null;
  dataLoading: boolean;
  syncError: string | null;

  // Entities
  vehicles: Vehicle[];
  expenses: Expense[];
  trips: Trip[];

  // Household & Sync Actions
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
  syncNow: (options?: { silent?: boolean }) => Promise<void>;

  // Receipt AI Scan & Viewer
  scanReceipt: (file: File) => Promise<ScannedReceiptData>;
  loadReceiptForExpense: (
    expense: Expense
  ) => Promise<{ blob: Blob; contentType: string; fileName: string }>;

  // Entity CRUD
  addExpense: (draft: ExpenseDraft, receiptFile?: File | null) => Promise<string>;
  addExpensesBatch: (
    drafts: ExpenseDraft[],
    onProgress?: (completed: number, total: number) => void
  ) => Promise<number>;
  editExpense: (
    expenseId: string,
    draft: ExpenseDraft,
    receiptFile?: File | null
  ) => Promise<void>;
  removeExpense: (expenseId: string) => Promise<void>;
  addVehicle: (draft: VehicleDraft) => Promise<void>;
  editVehicle: (vehicleId: string, draft: Partial<VehicleDraft>) => Promise<void>;
  removeVehicle: (vehicleId: string) => Promise<void>;
  addTrip: (draft: TripDraft) => Promise<string>;
  editTrip: (tripId: string, draft: Partial<TripDraft>) => Promise<void>;
  removeTrip: (tripId: string) => Promise<void>;
  assignExpensesToTrip: (expenseIds: string[], tripId: string) => Promise<number>;
  unassignExpenseFromTrip: (expenseId: string) => Promise<void>;
  clearDemoHistory: () => void;
  resetDemoHistory: () => void;

  // Toasts
  toasts: ToastMessage[];
  pushToast: (text: string, variant?: ToastMessage['variant']) => void;
  dismissToast: (id: string) => void;
}

const THEME_STORAGE_KEY = 'rigstats_theme_v1';
const MODE_STORAGE_KEY = 'rigstats_mode_v2';
const AUTO_GPS_STORAGE_KEY = 'rigstats_auto_gps_v1';
const PROFILE_STORAGE_KEY = 'rigstats_household_profile_v1';
const BATCH_CHUNK_SIZE = 50;

const DEFAULT_PROFILE: HouseholdProfile = {
  driverName: '',
  householdPin: '',
  householdId: '',
  householdName: '',
  onboardingCompleted: false,
};

const AppContext = createContext<AppContextValue | null>(null);

function generateUuid(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}-${Math.random()
    .toString(36)
    .slice(2, 10)}`;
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
    localStorage.setItem(PROFILE_STORAGE_KEY, JSON.stringify(profile));
  } catch {
    // ignore storage quota errors
  }
}

export const AppProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const isOnline = useOnlineStatus();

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

  const [autoCaptureGps, setAutoCaptureGpsState] = useState<boolean>(() => {
    try {
      const stored = localStorage.getItem(AUTO_GPS_STORAGE_KEY);
      if (stored === 'false') return false;
    } catch {
      // ignore
    }
    return true;
  });

  const [profile, setProfile] = useState<HouseholdProfile>(loadStoredProfile);
  const [mode, setModeState] = useState<DataMode>(() => {
    try {
      const storedMode = localStorage.getItem(MODE_STORAGE_KEY);
      if (storedMode === 'synced' || storedMode === 'demo') return storedMode;
    } catch {
      // ignore
    }
    return loadStoredProfile().householdPin ? 'synced' : 'demo';
  });

  const [showOnboardingModal, setShowOnboardingModal] = useState<boolean>(() => {
    const initial = loadStoredProfile();
    return !initial.onboardingCompleted && !initial.householdPin;
  });

  const [bootstrapStatus, setBootstrapStatus] = useState<LocalBootstrapStatus>({
    checked: false,
    supported: false,
    hasHouseholds: true,
  });

  const [vehicles, setVehicles] = useState<Vehicle[]>([]);
  const [expenses, setExpenses] = useState<Expense[]>([]);
  const [trips, setTrips] = useState<Trip[]>([]);
  const [pendingCount, setPendingCount] = useState<number>(0);
  const [isSyncing, setIsSyncing] = useState<boolean>(false);
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(null);
  const [dataLoading, setDataLoading] = useState<boolean>(false);
  const [syncError, setSyncError] = useState<string | null>(null);
  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  const syncInFlightRef = useRef<boolean>(false);
  const syncQueuedRef = useRef<boolean>(false);
  const profileRef = useRef<HouseholdProfile>(profile);
  const modeRef = useRef<DataMode>(mode);
  const isOnlineRef = useRef<boolean>(isOnline);

  useEffect(() => {
    profileRef.current = profile;
  }, [profile]);

  useEffect(() => {
    modeRef.current = mode;
  }, [mode]);

  useEffect(() => {
    isOnlineRef.current = isOnline;
  }, [isOnline]);

  // Check if local preview dev server bootstrap endpoint is available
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

  // Apply Tailwind v4 `.dark` class cleanly to documentElement
  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
  }, [theme]);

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

  const setMode = useCallback(
    (nextMode: DataMode) => {
      if (nextMode === 'synced' && !profileRef.current.householdPin) {
        setShowOnboardingModal(true);
        return;
      }
      setSyncError(null);
      setModeState(nextMode);
      try {
        localStorage.setItem(MODE_STORAGE_KEY, nextMode);
      } catch {
        // ignore
      }
    },
    []
  );

  // Reload React state from IndexedDB and recompute pending count
  const refreshFromIndexedDb = useCallback(async () => {
    const [localVehicles, localExpenses, localTrips, localBlobs, localDeletes] =
      await Promise.all([
        getAllVehiclesLocal(),
        getAllExpensesLocal(),
        getAllTripsLocal(),
        getAllReceiptBlobsLocal(),
        getAllPendingDeletesLocal(),
      ]);

    const blobExpenseIds = new Set(localBlobs.map((b) => b.expenseId));
    const hydratedExpenses = sortExpensesDesc(
      localExpenses.map((e) => ({
        ...e,
        hasLocalReceipt: blobExpenseIds.has(e.id),
      }))
    );

    const pendingVehCount = localVehicles.filter((v) => v.syncStatus === 'pending').length;
    const pendingTripCount = localTrips.filter((t) => t.syncStatus === 'pending').length;
    const pendingExpIds = new Set(
      hydratedExpenses.filter((e) => e.syncStatus === 'pending').map((e) => e.id)
    );
    const extraBlobCount = localBlobs.filter((b) => !pendingExpIds.has(b.expenseId)).length;
    const totalPending =
      pendingVehCount +
      pendingTripCount +
      pendingExpIds.size +
      extraBlobCount +
      localDeletes.length;

    setVehicles(localVehicles);
    setExpenses(hydratedExpenses);
    setTrips(sortTripsDesc(localTrips));
    setPendingCount(totalPending);
  }, []);

  // Core Push-Before-Pull Sync Engine
  const runSync = useCallback(
    async (options?: { silent?: boolean; overridePin?: string; overrideHouseholdId?: string }) => {
      const pin = (options?.overridePin ?? profileRef.current.householdPin).trim();
      if (!pin) return;
      if (!isOnlineRef.current) {
        if (!options?.silent) {
          pushToast('Device is offline — changes stay queued in IndexedDB.', 'info');
        }
        return;
      }

      if (syncInFlightRef.current) {
        syncQueuedRef.current = true;
        return;
      }

      syncInFlightRef.current = true;
      setIsSyncing(true);
      setSyncError(null);

      try {
        // Verify PIN & ensure active household name is fresh
        const verified = await verifyHouseholdPin(pin);
        if (
          verified.householdId !== profileRef.current.householdId ||
          verified.householdName !== profileRef.current.householdName
        ) {
          const updatedProfile: HouseholdProfile = {
            ...profileRef.current,
            householdId: verified.householdId,
            householdName: verified.householdName,
          };
          profileRef.current = updatedProfile;
          setProfile(updatedProfile);
          saveStoredProfile(updatedProfile);
        }

        // 1. Flush pending deletes first
        const pendingDeletes = await getAllPendingDeletesLocal();
        for (const item of pendingDeletes) {
          try {
            if (item.entityType === 'expense') {
              await deleteExpenseRemote(pin, item.id);
            } else if (item.entityType === 'trip') {
              await deleteTripRemote(pin, item.id);
            } else if (item.entityType === 'vehicle') {
              await deleteVehicleRemote(pin, item.id);
            }
            await removePendingDeleteLocal(item.key);
          } catch (err) {
            if (err instanceof ApiError && err.status === 404) {
              await removePendingDeleteLocal(item.key);
            } else {
              throw err;
            }
          }
        }

        // 2. Upload pending receipt blobs to R2 & attach receiptKey to local expenses
        const pendingBlobs = await getAllReceiptBlobsLocal();
        if (pendingBlobs.length > 0) {
          const currentExpenses = await getAllExpensesLocal();
          const expById = new Map(currentExpenses.map((e) => [e.id, e]));

          for (const rec of pendingBlobs) {
            const linkedExp = expById.get(rec.expenseId);
            if (!linkedExp) {
              // Expense was deleted before upload; clean up orphaned blob
              await deleteReceiptBlobLocal(rec.expenseId);
              continue;
            }
            const uploaded = await uploadReceiptRemote(
              pin,
              rec.expenseId,
              rec.blob,
              rec.fileName,
              linkedExp.date
            );
            const updatedExp: Expense = {
              ...linkedExp,
              receiptKey: uploaded.receiptKey,
              receiptMimeType: uploaded.receiptMimeType,
              hasLocalReceipt: false,
              syncStatus: 'pending',
              updatedAt: new Date().toISOString(),
            };
            await putExpenseLocal(updatedExp);
            await deleteReceiptBlobLocal(rec.expenseId);
            expById.set(updatedExp.id, updatedExp);
          }
        }

        // 3. Push pending vehicles (50/batch)
        const localVehicles = await getAllVehiclesLocal();
        const pendingVehicles = localVehicles.filter((v) => v.syncStatus === 'pending');
        for (let i = 0; i < pendingVehicles.length; i += BATCH_CHUNK_SIZE) {
          const chunk = pendingVehicles.slice(i, i + BATCH_CHUNK_SIZE);
          await upsertVehiclesRemote(pin, chunk);
          await putVehiclesBulkLocal(
            chunk.map((v) => ({
              ...v,
              householdId: verified.householdId,
              syncStatus: 'synced' as const,
            }))
          );
        }

        // 4. Push pending trips (50/batch)
        const localTrips = await getAllTripsLocal();
        const pendingTrips = localTrips.filter((t) => t.syncStatus === 'pending');
        for (let i = 0; i < pendingTrips.length; i += BATCH_CHUNK_SIZE) {
          const chunk = pendingTrips.slice(i, i + BATCH_CHUNK_SIZE);
          await upsertTripsRemote(pin, chunk);
          await putTripsBulkLocal(
            chunk.map((t) => ({
              ...t,
              householdId: verified.householdId,
              syncStatus: 'synced' as const,
            }))
          );
        }

        // 5. Push pending expenses (50/batch)
        const localExpenses = await getAllExpensesLocal();
        const pendingExpenses = localExpenses.filter((e) => e.syncStatus === 'pending');
        for (let i = 0; i < pendingExpenses.length; i += BATCH_CHUNK_SIZE) {
          const chunk = pendingExpenses.slice(i, i + BATCH_CHUNK_SIZE);
          await upsertExpensesRemote(pin, chunk);
          await putExpensesBulkLocal(
            chunk.map((e) => ({
              ...e,
              householdId: verified.householdId,
              syncStatus: 'synced' as const,
            }))
          );
        }

        // 6. Pull fresh canonical state from D1 and merge with any mid-sync local pending items
        const [remoteVehicles, remoteTrips, remoteExpenses] = await Promise.all([
          fetchVehiclesRemote(pin),
          fetchTripsRemote(pin),
          fetchExpensesRemote(pin),
        ]);

        const [afterVehicles, afterTrips, afterExpenses, remainingDeletes, remainingBlobs] =
          await Promise.all([
            getAllVehiclesLocal(),
            getAllTripsLocal(),
            getAllExpensesLocal(),
            getAllPendingDeletesLocal(),
            getAllReceiptBlobsLocal(),
          ]);

        const deleteKeys = new Set(remainingDeletes.map((d) => d.key));
        const blobSet = new Set(remainingBlobs.map((b) => b.expenseId));

        // Merge vehicles
        const remoteVehicleIds = new Set(remoteVehicles.map((v) => v.id));
        const pendingVehicleIds = new Set(
          afterVehicles.filter((v) => v.syncStatus === 'pending').map((v) => v.id)
        );
        for (const lv of afterVehicles) {
          if (lv.syncStatus === 'synced' && !remoteVehicleIds.has(lv.id)) {
            await deleteVehicleLocal(lv.id);
          }
        }
        const vehiclesToWrite = remoteVehicles
          .filter((rv) => !pendingVehicleIds.has(rv.id) && !deleteKeys.has(`vehicle:${rv.id}`))
          .map((rv) => ({ ...rv, syncStatus: 'synced' as const }));
        await putVehiclesBulkLocal(vehiclesToWrite);

        // Merge trips
        const remoteTripIds = new Set(remoteTrips.map((t) => t.id));
        const pendingTripIds = new Set(
          afterTrips.filter((t) => t.syncStatus === 'pending').map((t) => t.id)
        );
        for (const lt of afterTrips) {
          if (lt.syncStatus === 'synced' && !remoteTripIds.has(lt.id)) {
            await deleteTripLocal(lt.id);
          }
        }
        const tripsToWrite = remoteTrips
          .filter((rt) => !pendingTripIds.has(rt.id) && !deleteKeys.has(`trip:${rt.id}`))
          .map((rt) => ({ ...rt, syncStatus: 'synced' as const }));
        await putTripsBulkLocal(tripsToWrite);

        // Merge expenses
        const remoteExpenseIds = new Set(remoteExpenses.map((e) => e.id));
        const pendingExpenseIds = new Set(
          afterExpenses.filter((e) => e.syncStatus === 'pending').map((e) => e.id)
        );
        for (const le of afterExpenses) {
          if (le.syncStatus === 'synced' && !remoteExpenseIds.has(le.id)) {
            await deleteExpenseLocal(le.id);
          }
        }
        const expensesToWrite = remoteExpenses
          .filter((re) => !pendingExpenseIds.has(re.id) && !deleteKeys.has(`expense:${re.id}`))
          .map((re) => ({
            ...re,
            hasLocalReceipt: blobSet.has(re.id),
            syncStatus: 'synced' as const,
          }));
        await putExpensesBulkLocal(expensesToWrite);

        await refreshFromIndexedDb();
        setLastSyncedAt(new Date().toISOString());

        if (!options?.silent) {
          pushToast(`Synced with ${verified.householdName}.`);
        }
      } catch (err) {
        const msg =
          err instanceof Error ? err.message : 'Unable to sync with household database.';
        setSyncError(msg);
        if (!options?.silent) {
          pushToast(msg, 'error');
        }
      } finally {
        syncInFlightRef.current = false;
        setIsSyncing(false);
        if (syncQueuedRef.current) {
          syncQueuedRef.current = false;
          void runSync({ silent: true });
        }
      }
    },
    [pushToast, refreshFromIndexedDb]
  );

  const syncNow = useCallback(
    async (options?: { silent?: boolean }) => {
      if (modeRef.current !== 'synced') return;
      await runSync(options);
    },
    [runSync]
  );

  // Load Demo Mode or IndexedDB state whenever mode changes
  useEffect(() => {
    if (mode === 'demo') {
      setSyncError(null);
      setPendingCount(0);
      setDataLoading(false);
      const { vehicles: demoVehicles, expenses: demoExpenses, trips: demoTrips } =
        loadDemoState();
      setVehicles(demoVehicles);
      setExpenses(sortExpensesDesc(demoExpenses));
      setTrips(sortTripsDesc(demoTrips));
      return;
    }

    let cancelled = false;
    setDataLoading(true);
    setSyncError(null);

    const hydrate = async () => {
      try {
        await refreshFromIndexedDb();
      } catch (err) {
        if (!cancelled) {
          setSyncError(err instanceof Error ? err.message : 'Could not read offline storage.');
        }
      } finally {
        if (!cancelled) setDataLoading(false);
      }

      if (!cancelled && isOnlineRef.current && profileRef.current.householdPin) {
        await runSync({ silent: true });
      }
    };

    void hydrate();

    return () => {
      cancelled = true;
    };
  }, [mode, refreshFromIndexedDb, runSync]);

  // Automatically sync when returning online in synced mode
  useEffect(() => {
    if (mode === 'synced' && isOnline && profile.householdPin) {
      void runSync({ silent: true });
    }
  }, [mode, isOnline, profile.householdPin, runSync]);

  const driverDisplayName = useMemo(() => {
    if (profile.driverName.trim()) return profile.driverName.trim();
    return mode === 'demo' ? 'Driver (Demo)' : 'Household Driver';
  }, [profile.driverName, mode]);

  // --- Household Profile & PIN Configuration ---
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

      // Verify PIN with server first before wiping current local cache
      const verified = await verifyHouseholdPin(trimmedPin);

      const previousPin = profileRef.current.householdPin.trim();
      const pinChanged = previousPin !== trimmedPin;
      const householdChanged =
        Boolean(profileRef.current.householdId) &&
        profileRef.current.householdId !== verified.householdId;

      // CRITICAL: Clear local IndexedDB before pulling new household's data so records never leak
      if (pinChanged || householdChanged) {
        await clearAllHouseholdIndexedDb();
        setVehicles([]);
        setExpenses([]);
        setTrips([]);
        setPendingCount(0);
      }

      const nextProfile: HouseholdProfile = {
        driverName: trimmedDriver || profileRef.current.driverName || 'Driver',
        householdPin: trimmedPin,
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
        overridePin: trimmedPin,
        overrideHouseholdId: verified.householdId,
      });
      pushToast(`Connected to ${verified.householdName}.`);
      return verified;
    },
    [pushToast, runSync]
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

      // Clear IndexedDB before switching into the newly created household
      await clearAllHouseholdIndexedDb();
      setVehicles([]);
      setExpenses([]);
      setTrips([]);
      setPendingCount(0);

      const nextProfile: HouseholdProfile = {
        driverName: trimmedDriver || profileRef.current.driverName || 'Driver',
        householdPin: trimmedPin,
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
        overridePin: trimmedPin,
        overrideHouseholdId: created.householdId,
      });
      pushToast(`Created and connected to ${created.householdName}.`);
      return created;
    },
    [pushToast, runSync]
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
    setPendingCount(0);
    setLastSyncedAt(null);
    setSyncError(null);
    pushToast('Disconnected household & cleared local cache. Switched to Demo Mode.', 'info');
  }, [pushToast]);

  // --- Receipt AI Scan & Viewer ---
  const scanReceipt = useCallback(async (file: File): Promise<ScannedReceiptData> => {
    if (!isOnlineRef.current) {
      throw new Error('Offline — AI scanning requires an internet connection.');
    }
    const pin = profileRef.current.householdPin.trim();
    if (!pin) {
      throw new Error('Connect a Household PIN in Settings to use AI receipt scanning.');
    }
    return scanReceiptRemote(pin, file);
  }, []);

  const loadReceiptForExpense = useCallback(
    async (
      expense: Expense
    ): Promise<{ blob: Blob; contentType: string; fileName: string }> => {
      // 1. Check local IndexedDB receiptBlobs first (offline queue or Demo Mode attachment)
      const localBlob = await getReceiptBlobLocal(expense.id);
      if (localBlob) {
        return {
          blob: localBlob.blob,
          contentType: localBlob.mimeType || localBlob.blob.type || 'application/octet-stream',
          fileName: localBlob.fileName || `receipt-${expense.date}`,
        };
      }

      // 2. Fetch from R2 via authenticated /api/receipts?expenseId=<id>
      const pin = profileRef.current.householdPin.trim();
      if (!pin || !expense.receiptKey) {
        throw new Error('Receipt file is not available locally.');
      }
      const remote = await fetchReceiptRemote(pin, expense.id);
      const ext = remote.contentType.includes('pdf') ? 'pdf' : 'jpg';
      return {
        blob: remote.blob,
        contentType: remote.contentType,
        fileName: `rigstats-receipt-${expense.date}-${expense.id.slice(0, 6)}.${ext}`,
      };
    },
    []
  );

  // --- Expense CRUD ---
  const addExpense = useCallback(
    async (draft: ExpenseDraft, receiptFile?: File | null): Promise<string> => {
      const now = new Date().toISOString();
      const id = generateUuid();

      if (modeRef.current === 'demo') {
        if (receiptFile) {
          await putReceiptBlobLocal({
            expenseId: id,
            fileName: receiptFile.name,
            mimeType: receiptFile.type || 'application/octet-stream',
            year: draft.date.slice(0, 4) || String(new Date().getFullYear()),
            blob: receiptFile,
            createdAt: now,
          });
        }
        const next: Expense = {
          ...draft,
          id,
          householdId: DEMO_HOUSEHOLD_ID,
          submittedBy: draft.submittedBy || driverDisplayName,
          hasLocalReceipt: Boolean(receiptFile),
          receiptMimeType: receiptFile?.type || draft.receiptMimeType,
          syncStatus: 'synced',
          createdAt: now,
          updatedAt: now,
        };
        setExpenses((prev) => {
          const updated = sortExpensesDesc([next, ...prev]);
          saveDemoState(vehicles, updated, trips);
          return updated;
        });
        pushToast(receiptFile ? 'Expense & receipt saved locally.' : 'Expense saved locally.');
        return id;
      }

      const next: Expense = {
        ...draft,
        id,
        householdId: profileRef.current.householdId || 'pending-household',
        submittedBy: draft.submittedBy || driverDisplayName,
        hasLocalReceipt: Boolean(receiptFile),
        receiptMimeType: receiptFile?.type || draft.receiptMimeType,
        syncStatus: 'pending',
        createdAt: now,
        updatedAt: now,
      };

      await putExpenseLocal(next);
      if (receiptFile) {
        await putReceiptBlobLocal({
          expenseId: id,
          fileName: receiptFile.name,
          mimeType: receiptFile.type || 'application/octet-stream',
          year: draft.date.slice(0, 4) || String(new Date().getFullYear()),
          blob: receiptFile,
          createdAt: now,
        });
      }
      await refreshFromIndexedDb();

      if (isOnlineRef.current && profileRef.current.householdPin) {
        pushToast(receiptFile ? 'Saved — uploading receipt & syncing…' : 'Saved — syncing…');
        void runSync({ silent: true });
      } else {
        pushToast('Saved offline — queued in IndexedDB for sync.', 'info');
      }
      return id;
    },
    [vehicles, trips, driverDisplayName, pushToast, refreshFromIndexedDb, runSync]
  );

  const addExpensesBatch = useCallback(
    async (
      drafts: ExpenseDraft[],
      onProgress?: (completed: number, total: number) => void
    ): Promise<number> => {
      if (drafts.length === 0) return 0;
      const now = new Date().toISOString();

      if (modeRef.current === 'demo') {
        const created: Expense[] = drafts.map((d) => ({
          ...d,
          id: generateUuid(),
          householdId: DEMO_HOUSEHOLD_ID,
          submittedBy: d.submittedBy || driverDisplayName,
          syncStatus: 'synced',
          createdAt: now,
          updatedAt: now,
        }));
        onProgress?.(created.length, created.length);
        setExpenses((prev) => {
          const merged = sortExpensesDesc([...created, ...prev]);
          saveDemoState(vehicles, merged, trips);
          return merged;
        });
        pushToast(`Imported ${created.length} entries locally.`);
        return created.length;
      }

      const created: Expense[] = drafts.map((d) => ({
        ...d,
        id: generateUuid(),
        householdId: profileRef.current.householdId || 'pending-household',
        submittedBy: d.submittedBy || driverDisplayName,
        syncStatus: 'pending',
        createdAt: now,
        updatedAt: now,
      }));

      await putExpensesBulkLocal(created);
      await refreshFromIndexedDb();

      const pin = profileRef.current.householdPin.trim();
      if (isOnlineRef.current && pin) {
        let completed = 0;
        for (let i = 0; i < created.length; i += BATCH_CHUNK_SIZE) {
          const chunk = created.slice(i, i + BATCH_CHUNK_SIZE);
          await upsertExpensesRemote(pin, chunk);
          await putExpensesBulkLocal(
            chunk.map((e) => ({ ...e, syncStatus: 'synced' as const }))
          );
          completed += chunk.length;
          onProgress?.(completed, created.length);
        }
        await refreshFromIndexedDb();
        setLastSyncedAt(new Date().toISOString());
        pushToast(`Imported & synced ${created.length} entries.`);
      } else {
        onProgress?.(created.length, created.length);
        pushToast(`Saved ${created.length} imported entries offline — queued for sync.`, 'info');
      }

      return created.length;
    },
    [vehicles, trips, driverDisplayName, pushToast, refreshFromIndexedDb]
  );

  const editExpense = useCallback(
    async (expenseId: string, draft: ExpenseDraft, receiptFile?: File | null) => {
      const now = new Date().toISOString();

      if (modeRef.current === 'demo') {
        if (receiptFile) {
          await putReceiptBlobLocal({
            expenseId,
            fileName: receiptFile.name,
            mimeType: receiptFile.type || 'application/octet-stream',
            year: draft.date.slice(0, 4) || String(new Date().getFullYear()),
            blob: receiptFile,
            createdAt: now,
          });
        }
        setExpenses((prev) => {
          const updated = sortExpensesDesc(
            prev.map((e) => {
              if (e.id !== expenseId) return e;
              const next: Expense = {
                ...e,
                ...draft,
                hasLocalReceipt: receiptFile ? true : e.hasLocalReceipt,
                receiptMimeType: receiptFile?.type || draft.receiptMimeType || e.receiptMimeType,
                updatedAt: now,
              };
              if (!draft.tripId || (draft.type !== 'fuel' && draft.type !== 'operating')) {
                delete next.tripId;
              }
              return next;
            })
          );
          saveDemoState(vehicles, updated, trips);
          return updated;
        });
        pushToast('Expense updated.');
        return;
      }

      const existing = expenses.find((e) => e.id === expenseId);
      if (!existing) return;

      const updated: Expense = {
        ...existing,
        ...draft,
        hasLocalReceipt: receiptFile ? true : existing.hasLocalReceipt,
        receiptKey: existing.receiptKey,
        receiptMimeType: receiptFile?.type || existing.receiptMimeType,
        syncStatus: 'pending',
        updatedAt: now,
      };
      if (!draft.tripId || (draft.type !== 'fuel' && draft.type !== 'operating')) {
        delete updated.tripId;
      }

      await putExpenseLocal(updated);
      if (receiptFile) {
        await putReceiptBlobLocal({
          expenseId,
          fileName: receiptFile.name,
          mimeType: receiptFile.type || 'application/octet-stream',
          year: draft.date.slice(0, 4) || String(new Date().getFullYear()),
          blob: receiptFile,
          createdAt: now,
        });
      }
      await refreshFromIndexedDb();

      if (isOnlineRef.current && profileRef.current.householdPin) {
        pushToast('Expense updated — syncing…');
        void runSync({ silent: true });
      } else {
        pushToast('Updated offline — queued for sync.', 'info');
      }
    },
    [vehicles, expenses, trips, pushToast, refreshFromIndexedDb, runSync]
  );

  const removeExpense = useCallback(
    async (expenseId: string) => {
      if (modeRef.current === 'demo') {
        await deleteReceiptBlobLocal(expenseId).catch(() => undefined);
        setExpenses((prev) => {
          const updated = prev.filter((e) => e.id !== expenseId);
          saveDemoState(vehicles, updated, trips);
          return updated;
        });
        pushToast('Expense deleted.', 'info');
        return;
      }

      await deleteExpenseLocal(expenseId);
      await putPendingDeleteLocal('expense', expenseId);
      await refreshFromIndexedDb();

      if (isOnlineRef.current && profileRef.current.householdPin) {
        pushToast('Expense deleted.', 'info');
        void runSync({ silent: true });
      } else {
        pushToast('Deleted locally — will sync removal when online.', 'info');
      }
    },
    [vehicles, trips, pushToast, refreshFromIndexedDb, runSync]
  );

  // --- Vehicle CRUD ---
  const addVehicle = useCallback(
    async (draft: VehicleDraft) => {
      const now = new Date().toISOString();
      const id = generateUuid();

      if (modeRef.current === 'demo') {
        const next: Vehicle = {
          ...draft,
          id,
          householdId: DEMO_HOUSEHOLD_ID,
          syncStatus: 'synced',
          createdAt: now,
          updatedAt: now,
        };
        setVehicles((prev) => {
          const updated = [...prev, next];
          saveDemoState(updated, expenses, trips);
          return updated;
        });
        pushToast(`Added ${draft.name}.`);
        return;
      }

      const next: Vehicle = {
        ...draft,
        id,
        householdId: profileRef.current.householdId || 'pending-household',
        syncStatus: 'pending',
        createdAt: now,
        updatedAt: now,
      };
      await putVehicleLocal(next);
      await refreshFromIndexedDb();

      if (isOnlineRef.current && profileRef.current.householdPin) {
        pushToast(`Added ${draft.name} — syncing…`);
        void runSync({ silent: true });
      } else {
        pushToast(`Added ${draft.name} offline — queued for sync.`, 'info');
      }
    },
    [expenses, trips, pushToast, refreshFromIndexedDb, runSync]
  );

  const editVehicle = useCallback(
    async (vehicleId: string, draft: Partial<VehicleDraft>) => {
      const now = new Date().toISOString();

      if (modeRef.current === 'demo') {
        setVehicles((prev) => {
          const updated = prev.map((v) =>
            v.id === vehicleId ? { ...v, ...draft, updatedAt: now } : v
          );
          saveDemoState(updated, expenses, trips);
          return updated;
        });
        pushToast('Vehicle updated.');
        return;
      }

      const existing = vehicles.find((v) => v.id === vehicleId);
      if (!existing) return;

      const updated: Vehicle = {
        ...existing,
        ...draft,
        syncStatus: 'pending',
        updatedAt: now,
      };
      await putVehicleLocal(updated);
      await refreshFromIndexedDb();

      if (isOnlineRef.current && profileRef.current.householdPin) {
        pushToast('Vehicle updated — syncing…');
        void runSync({ silent: true });
      } else {
        pushToast('Vehicle updated offline — queued for sync.', 'info');
      }
    },
    [vehicles, expenses, trips, pushToast, refreshFromIndexedDb, runSync]
  );

  const removeVehicle = useCallback(
    async (vehicleId: string) => {
      if (modeRef.current === 'demo') {
        setVehicles((prev) => {
          const updated = prev.filter((v) => v.id !== vehicleId);
          saveDemoState(updated, expenses, trips);
          return updated;
        });
        pushToast('Vehicle removed.', 'info');
        return;
      }

      await deleteVehicleLocal(vehicleId);
      await putPendingDeleteLocal('vehicle', vehicleId);
      await refreshFromIndexedDb();

      if (isOnlineRef.current && profileRef.current.householdPin) {
        pushToast('Vehicle removed.', 'info');
        void runSync({ silent: true });
      } else {
        pushToast('Vehicle removed locally — queued for sync.', 'info');
      }
    },
    [expenses, trips, pushToast, refreshFromIndexedDb, runSync]
  );

  // --- Trip CRUD & Batch Assignment ---
  const addTrip = useCallback(
    async (draft: TripDraft): Promise<string> => {
      const now = new Date().toISOString();
      const id = generateUuid();

      if (modeRef.current === 'demo') {
        const next: Trip = {
          ...draft,
          id,
          householdId: DEMO_HOUSEHOLD_ID,
          syncStatus: 'synced',
          createdAt: now,
          updatedAt: now,
        };
        setTrips((prev) => {
          const updated = sortTripsDesc([next, ...prev]);
          saveDemoState(vehicles, expenses, updated);
          return updated;
        });
        pushToast(`Created trip "${draft.name}".`);
        return id;
      }

      const next: Trip = {
        ...draft,
        id,
        householdId: profileRef.current.householdId || 'pending-household',
        syncStatus: 'pending',
        createdAt: now,
        updatedAt: now,
      };
      await putTripLocal(next);
      await refreshFromIndexedDb();

      if (isOnlineRef.current && profileRef.current.householdPin) {
        pushToast(`Created trip "${draft.name}" — syncing…`);
        void runSync({ silent: true });
      } else {
        pushToast(`Created trip "${draft.name}" offline — queued for sync.`, 'info');
      }
      return id;
    },
    [vehicles, expenses, pushToast, refreshFromIndexedDb, runSync]
  );

  const editTrip = useCallback(
    async (tripId: string, draft: Partial<TripDraft>) => {
      const now = new Date().toISOString();

      if (modeRef.current === 'demo') {
        setTrips((prev) => {
          const updated = sortTripsDesc(
            prev.map((t) => {
              if (t.id !== tripId) return t;
              const merged: Trip = { ...t, ...draft, updatedAt: now };
              if ('endDate' in draft && !draft.endDate) delete merged.endDate;
              if ('startOdometer' in draft && draft.startOdometer === undefined) {
                delete merged.startOdometer;
              }
              if ('endOdometer' in draft && draft.endOdometer === undefined) {
                delete merged.endOdometer;
              }
              return merged;
            })
          );
          saveDemoState(vehicles, expenses, updated);
          return updated;
        });
        pushToast('Trip updated.');
        return;
      }

      const existing = trips.find((t) => t.id === tripId);
      if (!existing) return;

      const merged: Trip = {
        ...existing,
        ...draft,
        syncStatus: 'pending',
        updatedAt: now,
      };
      if ('endDate' in draft && !draft.endDate) delete merged.endDate;
      if ('startOdometer' in draft && draft.startOdometer === undefined) {
        delete merged.startOdometer;
      }
      if ('endOdometer' in draft && draft.endOdometer === undefined) {
        delete merged.endOdometer;
      }

      await putTripLocal(merged);
      await refreshFromIndexedDb();

      if (isOnlineRef.current && profileRef.current.householdPin) {
        pushToast('Trip updated — syncing…');
        void runSync({ silent: true });
      } else {
        pushToast('Trip updated offline — queued for sync.', 'info');
      }
    },
    [vehicles, expenses, trips, pushToast, refreshFromIndexedDb, runSync]
  );

  const removeTrip = useCallback(
    async (tripId: string) => {
      const now = new Date().toISOString();

      if (modeRef.current === 'demo') {
        const nextTrips = trips.filter((t) => t.id !== tripId);
        const nextExpenses = expenses.map((e) => {
          if (e.tripId !== tripId) return e;
          const copy = { ...e };
          delete copy.tripId;
          return copy;
        });
        setTrips(nextTrips);
        setExpenses(nextExpenses);
        saveDemoState(vehicles, nextExpenses, nextTrips);
        pushToast('Trip deleted. Linked expenses kept in ledger.', 'info');
        return;
      }

      const linked = expenses.filter((e) => e.tripId === tripId);
      if (linked.length > 0) {
        await putExpensesBulkLocal(
          linked.map((e) => {
            const copy: Expense = { ...e, syncStatus: 'pending', updatedAt: now };
            delete copy.tripId;
            return copy;
          })
        );
      }
      await deleteTripLocal(tripId);
      await putPendingDeleteLocal('trip', tripId);
      await refreshFromIndexedDb();

      if (isOnlineRef.current && profileRef.current.householdPin) {
        pushToast('Trip deleted. Linked expenses kept in ledger.', 'info');
        void runSync({ silent: true });
      } else {
        pushToast('Trip deleted offline — queued for sync.', 'info');
      }
    },
    [vehicles, expenses, trips, pushToast, refreshFromIndexedDb, runSync]
  );

  const assignExpensesToTrip = useCallback(
    async (expenseIds: string[], tripId: string): Promise<number> => {
      if (expenseIds.length === 0) return 0;
      const now = new Date().toISOString();
      const idSet = new Set(expenseIds);

      if (modeRef.current === 'demo') {
        setExpenses((prev) => {
          const updated = prev.map((e) =>
            idSet.has(e.id) ? { ...e, tripId, updatedAt: now } : e
          );
          saveDemoState(vehicles, updated, trips);
          return updated;
        });
        pushToast(
          `Assigned ${expenseIds.length} record${expenseIds.length === 1 ? '' : 's'} to trip.`
        );
        return expenseIds.length;
      }

      const targets = expenses.filter((e) => idSet.has(e.id));
      await putExpensesBulkLocal(
        targets.map((e) => ({ ...e, tripId, syncStatus: 'pending', updatedAt: now }))
      );
      await refreshFromIndexedDb();

      if (isOnlineRef.current && profileRef.current.householdPin) {
        void runSync({ silent: true });
      }
      pushToast(`Assigned ${targets.length} record${targets.length === 1 ? '' : 's'} to trip.`);
      return targets.length;
    },
    [vehicles, expenses, trips, pushToast, refreshFromIndexedDb, runSync]
  );

  const unassignExpenseFromTrip = useCallback(
    async (expenseId: string) => {
      const now = new Date().toISOString();

      if (modeRef.current === 'demo') {
        setExpenses((prev) => {
          const updated = prev.map((e) => {
            if (e.id !== expenseId) return e;
            const copy: Expense = { ...e, updatedAt: now };
            delete copy.tripId;
            return copy;
          });
          saveDemoState(vehicles, updated, trips);
          return updated;
        });
        pushToast('Removed stop from trip.', 'info');
        return;
      }

      const target = expenses.find((e) => e.id === expenseId);
      if (!target) return;

      const copy: Expense = { ...target, syncStatus: 'pending', updatedAt: now };
      delete copy.tripId;
      await putExpenseLocal(copy);
      await refreshFromIndexedDb();

      if (isOnlineRef.current && profileRef.current.householdPin) {
        void runSync({ silent: true });
      }
      pushToast('Removed stop from trip.', 'info');
    },
    [vehicles, expenses, trips, pushToast, refreshFromIndexedDb, runSync]
  );

  const clearDemoHistory = useCallback(() => {
    const empty = clearDemoExpensesOnly(vehicles);
    setExpenses(empty.expenses);
    setTrips(empty.trips);
    pushToast('Cleared sample expense & trip history.', 'info');
  }, [vehicles, pushToast]);

  const resetDemoHistory = useCallback(() => {
    const fresh = resetDemoToSampleData();
    setVehicles(fresh.vehicles);
    setExpenses(sortExpensesDesc(fresh.expenses));
    setTrips(sortTripsDesc(fresh.trips));
    pushToast('Restored 12-month sample history & trips.');
  }, [pushToast]);

  const value: AppContextValue = {
    theme,
    themePreference,
    setThemePreference,
    toggleTheme,
    autoCaptureGps,
    setAutoCaptureGps,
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
    vehicles,
    expenses,
    trips,
    updateDriverName,
    configureHousehold,
    createLocalHousehold,
    continueInDemoMode,
    disconnectHousehold,
    syncNow,
    scanReceipt,
    loadReceiptForExpense,
    addExpense,
    addExpensesBatch,
    editExpense,
    removeExpense,
    addVehicle,
    editVehicle,
    removeVehicle,
    addTrip,
    editTrip,
    removeTrip,
    assignExpensesToTrip,
    unassignExpenseFromTrip,
    clearDemoHistory,
    resetDemoHistory,
    toasts,
    pushToast,
    dismissToast,
  };

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
};

export function useApp(): AppContextValue {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useApp must be used inside AppProvider');
  return ctx;
}
