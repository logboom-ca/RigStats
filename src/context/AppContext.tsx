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
  deleteAttachmentRemote,
  deleteChecklistRemote,
  deleteExpenseRemote,
  deleteMaintenancePlanRemote,
  deleteTireEventRemote,
  deleteTireSetRemote,
  deleteTripRemote,
  deleteVehicleIssueRemote,
  deleteVehicleRemote,
  fetchAttachmentBlobRemote,
  fetchAttachmentsRemote,
  fetchChecklistsRemote,
  fetchExpensesRemote,
  fetchMaintenancePlansRemote,
  fetchReceiptRemote,
  fetchTiresRemote,
  fetchTripsRemote,
  fetchVehicleIssuesRemote,
  fetchVehiclesRemote,
  scanReceiptRemote,
  uploadAttachmentRemote,
  uploadReceiptRemote,
  upsertChecklistsRemote,
  upsertExpensesRemote,
  upsertMaintenancePlansRemote,
  upsertTiresRemote,
  upsertTripsRemote,
  upsertVehicleIssuesRemote,
  upsertVehiclesRemote,
  verifyHouseholdPin,
} from '../services/apiClient';
import {
  clearAllHouseholdIndexedDb,
  clearExpenseReferencesLocal,
  clearTrailerReferencesLocal,
  clearTripReferencesLocal,
  deleteAttachmentLocal,
  deleteChecklistRunLocal,
  deleteChecklistRunsForTemplateLocal,
  deleteChecklistRunsForVehicleLocal,
  deleteChecklistTemplateLocal,
  deleteExpenseLocal,
  deleteMaintenancePlanLocal,
  deletePendingAttachmentBlobLocal,
  deleteReceiptBlobLocal,
  deleteTireEventLocal,
  deleteTireSetLocal,
  deleteTripLocal,
  deleteVehicleIssueLocal,
  deleteVehicleIssuesForVehicleLocal,
  deleteVehicleLocal,
  getAllAttachmentsLocal,
  getAllChecklistRunsLocal,
  getAllChecklistTemplatesLocal,
  getAllExpensesLocal,
  getAllMaintenancePlansLocal,
  getAllPendingAttachmentBlobsLocal,
  getAllPendingDeletesLocal,
  getAllReceiptBlobsLocal,
  getAllTireEventsLocal,
  getAllTireSetsLocal,
  getAllTripsLocal,
  getAllVehicleIssuesLocal,
  getAllVehiclesLocal,
  getPendingAttachmentBlobLocal,
  getReceiptBlobLocal,
  putAttachmentLocal,
  putAttachmentsBulkLocal,
  putChecklistRunLocal,
  putChecklistRunsBulkLocal,
  putChecklistTemplateLocal,
  putChecklistTemplatesBulkLocal,
  putExpenseLocal,
  putExpensesBulkLocal,
  putMaintenancePlanLocal,
  putMaintenancePlansBulkLocal,
  putPendingAttachmentBlobLocal,
  putPendingDeleteLocal,
  putTireEventLocal,
  putTireEventsBulkLocal,
  putTireSetLocal,
  putTireSetsBulkLocal,
  putTripLocal,
  putTripsBulkLocal,
  putVehicleIssueLocal,
  putVehicleIssuesBulkLocal,
  putVehicleLocal,
  putVehiclesBulkLocal,
  removePendingDeleteLocal,
  requestPersistentStorage,
  sortChecklistRunsDesc,
  sortChecklistTemplates,
  sortExpensesDesc,
  sortMaintenancePlans,
  sortTireEventsDesc,
  sortTripsDesc,
  sortVehicleIssuesDesc,
  unbindChecklistTemplatesForVehicleLocal,
} from '../services/localDb';
const DEMO_HOUSEHOLD_ID = 'demo-household';
type DemoSeedModule = typeof import('../data/demoSeed');
let demoSeedPromise: Promise<DemoSeedModule> | null = null;
function loadDemoSeedModule(): Promise<DemoSeedModule> {
  if (!demoSeedPromise) {
    demoSeedPromise = import('../data/demoSeed');
  }
  return demoSeedPromise;
}
import { CHECKLIST_STARTER_PRESETS, presetToTemplateDraft } from '../data/checklists';
import { useOnlineStatus } from '../hooks/usePWAInstall';
import {
  resolveMaintenanceTriggerMode,
  validateIssueMediaFile,
  type Attachment,
  type AttachmentEntityType,
  type ChecklistRun,
  type ChecklistRunDraft,
  type ChecklistTemplate,
  type ChecklistTemplateDraft,
  type DataMode,
  type Expense,
  type ExpenseDraft,
  type HouseholdProfile,
  type IssueCategory,
  type IssueSeverity,
  type IssueStatus,
  type MaintenancePlanItem,
  type MaintenancePlanItemDraft,
  type MaintenancePlanPreset,
  type ScannedReceiptData,
  type SyncConflict,
  type TireEvent,
  type TireEventDraft,
  type TireSet,
  type TireSetDraft,
  type Trip,
  type TripDraft,
  type Vehicle,
  type VehicleDraft,
  type VehicleIssue,
  type VehicleIssueDraft,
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

export interface BackupImportResult {
  vehicles: number;
  trips: number;
  expenses: number;
  tireSets: number;
  tireEvents: number;
  maintenancePlans: number;
  vehicleIssues: number;
  checklistTemplates: number;
  checklistRuns: number;
  attachments: number;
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

  // Connectivity, Sync Engine & Optimistic Concurrency Conflicts
  isOnline: boolean;
  isSyncing: boolean;
  pendingCount: number;
  lastSyncedAt: string | null;
  dataLoading: boolean;
  syncError: string | null;
  syncConflicts: SyncConflict[];
  resolveSyncConflict: (
    conflict: SyncConflict,
    resolution: 'keep_local' | 'use_server'
  ) => Promise<void>;

  // Sticky Single-Vehicle Focus
  motorizedVehicles: Vehicle[];
  trailers: Vehicle[];
  activeVehicleId: string;
  activeVehicle: Vehicle | null;
  hasUnsavedFormChanges: boolean;
  setHasUnsavedFormChanges: (dirty: boolean) => void;
  pendingVehicleSwitchId: string | null;
  requestVehicleSwitch: (vehicleId: string) => void;
  confirmVehicleSwitch: () => void;
  cancelVehicleSwitch: () => void;

  // Entities
  vehicles: Vehicle[];
  expenses: Expense[];
  trips: Trip[];
  tireSets: TireSet[];
  tireEvents: TireEvent[];
  maintenancePlans: MaintenancePlanItem[];
  vehicleIssues: VehicleIssue[];
  checklistTemplates: ChecklistTemplate[];
  checklistRuns: ChecklistRun[];
  attachments: Attachment[];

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

  // Receipt AI Scan & Polymorphic Attachments
  scanReceipt: (file: File) => Promise<ScannedReceiptData>;
  getEntityAttachments: (entityType: AttachmentEntityType, entityId: string) => Attachment[];
  uploadAttachment: (
    entityType: AttachmentEntityType,
    entityId: string,
    file: File,
    date?: string
  ) => Promise<Attachment>;
  deleteAttachment: (attachmentId: string) => Promise<void>;
  loadAttachmentFile: (
    attachment: Attachment
  ) => Promise<{ blob: Blob; contentType: string; fileName: string }>;
  loadReceiptForExpense: (
    expense: Expense
  ) => Promise<{ blob: Blob; contentType: string; fileName: string }>;

  // Entity CRUD
  addExpense: (
    draft: ExpenseDraft,
    receiptFiles?: File | File[] | null,
    resolvedIssueIds?: string[]
  ) => Promise<string>;
  addExpensesBatch: (
    drafts: ExpenseDraft[],
    onProgress?: (completed: number, total: number) => void
  ) => Promise<number>;
  editExpense: (
    expenseId: string,
    draft: ExpenseDraft,
    receiptFiles?: File | File[] | null,
    resolvedIssueIds?: string[]
  ) => Promise<void>;
  removeExpense: (expenseId: string) => Promise<void>;
  addVehicle: (draft: VehicleDraft) => Promise<string>;
  editVehicle: (vehicleId: string, draft: Partial<VehicleDraft>) => Promise<void>;
  removeVehicle: (vehicleId: string) => Promise<void>;
  addTrip: (draft: TripDraft) => Promise<string>;
  editTrip: (tripId: string, draft: Partial<TripDraft>) => Promise<void>;
  removeTrip: (tripId: string) => Promise<void>;
  assignExpensesToTrip: (expenseIds: string[], tripId: string) => Promise<number>;
  unassignExpenseFromTrip: (expenseId: string) => Promise<void>;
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
  addVehicleIssue: (
    draft: VehicleIssueDraft,
    mediaFiles?: File | File[] | null
  ) => Promise<string>;
  editVehicleIssue: (
    issueId: string,
    draft: Partial<VehicleIssueDraft>,
    mediaFiles?: File | File[] | null
  ) => Promise<void>;
  removeVehicleIssue: (issueId: string) => Promise<void>;
  addChecklistTemplate: (draft: ChecklistTemplateDraft) => Promise<string>;
  editChecklistTemplate: (
    templateId: string,
    draft: Partial<ChecklistTemplateDraft>
  ) => Promise<void>;
  removeChecklistTemplate: (templateId: string) => Promise<void>;
  loadStarterChecklistPresets: (presetKeys?: string[]) => Promise<number>;
  addChecklistRun: (draft: ChecklistRunDraft) => Promise<string>;
  editChecklistRun: (runId: string, draft: Partial<ChecklistRunDraft>) => Promise<void>;
  removeChecklistRun: (runId: string) => Promise<void>;

  // Backup / Restore & Demo Reset
  exportHouseholdBackupJson: () => string;
  importHouseholdBackupJson: (rawJson: string) => Promise<BackupImportResult>;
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
const ACTIVE_VEHICLE_STORAGE_KEY = 'rigstats_active_vehicle_id_v2';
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

function normalizeFilesArg(input?: File | File[] | null): File[] {
  if (!input) return [];
  return Array.isArray(input) ? input.filter(Boolean) : [input];
}

function conflictKey(c: Pick<SyncConflict, 'entityType' | 'id'>): string {
  return `${c.entityType}:${c.id}`;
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

  // Request persistent storage on mount so offline receipts and IndexedDB resist Safari/browser eviction
  useEffect(() => {
    void requestPersistentStorage();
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
  const [tireSets, setTireSets] = useState<TireSet[]>([]);
  const [tireEvents, setTireEvents] = useState<TireEvent[]>([]);
  const [maintenancePlans, setMaintenancePlans] = useState<MaintenancePlanItem[]>([]);
  const [vehicleIssues, setVehicleIssues] = useState<VehicleIssue[]>([]);
  const [checklistTemplates, setChecklistTemplates] = useState<ChecklistTemplate[]>([]);
  const [checklistRuns, setChecklistRuns] = useState<ChecklistRun[]>([]);
  const [attachments, setAttachments] = useState<Attachment[]>([]);

  const [activeVehicleIdState, setActiveVehicleIdState] = useState<string>(loadStoredActiveVehicleId);
  const [hasUnsavedFormChanges, setHasUnsavedFormChanges] = useState<boolean>(false);
  const [pendingVehicleSwitchId, setPendingVehicleSwitchId] = useState<string | null>(null);

  const [pendingCount, setPendingCount] = useState<number>(0);
  const [isSyncing, setIsSyncing] = useState<boolean>(false);
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(null);
  const [dataLoading, setDataLoading] = useState<boolean>(false);
  const [syncError, setSyncError] = useState<string | null>(null);
  const [syncConflicts, setSyncConflicts] = useState<SyncConflict[]>([]);
  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  const syncInFlightRef = useRef<boolean>(false);
  const syncQueuedRef = useRef<boolean>(false);
  const profileRef = useRef<HouseholdProfile>(profile);
  const modeRef = useRef<DataMode>(mode);
  const isOnlineRef = useRef<boolean>(isOnline);

  // Refs to latest arrays for atomic demo persistence
  const vehiclesRef = useRef<Vehicle[]>(vehicles);
  const expensesRef = useRef<Expense[]>(expenses);
  const tripsRef = useRef<Trip[]>(trips);
  const tireSetsRef = useRef<TireSet[]>(tireSets);
  const tireEventsRef = useRef<TireEvent[]>(tireEvents);
  const maintenancePlansRef = useRef<MaintenancePlanItem[]>(maintenancePlans);
  const vehicleIssuesRef = useRef<VehicleIssue[]>(vehicleIssues);
  const checklistTemplatesRef = useRef<ChecklistTemplate[]>(checklistTemplates);
  const checklistRunsRef = useRef<ChecklistRun[]>(checklistRuns);
  const attachmentsRef = useRef<Attachment[]>(attachments);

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
    vehiclesRef.current = vehicles;
  }, [vehicles]);
  useEffect(() => {
    expensesRef.current = expenses;
  }, [expenses]);
  useEffect(() => {
    tripsRef.current = trips;
  }, [trips]);
  useEffect(() => {
    tireSetsRef.current = tireSets;
  }, [tireSets]);
  useEffect(() => {
    tireEventsRef.current = tireEvents;
  }, [tireEvents]);
  useEffect(() => {
    maintenancePlansRef.current = maintenancePlans;
  }, [maintenancePlans]);
  useEffect(() => {
    vehicleIssuesRef.current = vehicleIssues;
  }, [vehicleIssues]);
  useEffect(() => {
    checklistTemplatesRef.current = checklistTemplates;
  }, [checklistTemplates]);
  useEffect(() => {
    checklistRunsRef.current = checklistRuns;
  }, [checklistRuns]);
  useEffect(() => {
    attachmentsRef.current = attachments;
  }, [attachments]);

  // Derived Fleet partitions (Motorized Vehicles vs Trailers)
  const motorizedVehicles = useMemo(
    () => vehicles.filter((v) => (v.vehicleType || 'vehicle') !== 'trailer'),
    [vehicles]
  );

  const trailers = useMemo(
    () => vehicles.filter((v) => v.vehicleType === 'trailer'),
    [vehicles]
  );

  // Resolve sticky activeVehicleId (always points to a motorized vehicle when available)
  const activeVehicle = useMemo(() => {
    if (motorizedVehicles.length === 0) return null;
    const found = motorizedVehicles.find((v) => v.id === activeVehicleIdState);
    if (found) return found;
    return motorizedVehicles.find((v) => v.isActive) || motorizedVehicles[0];
  }, [motorizedVehicles, activeVehicleIdState]);

  const activeVehicleId = activeVehicle?.id || '';

  useEffect(() => {
    if (activeVehicle && activeVehicle.id !== activeVehicleIdState) {
      setActiveVehicleIdState(activeVehicle.id);
      saveStoredActiveVehicleId(activeVehicle.id);
    }
  }, [activeVehicle, activeVehicleIdState]);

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

  const requestVehicleSwitch = useCallback(
    (vehicleId: string) => {
      if (!vehicleId || vehicleId === activeVehicleId) return;
      const target = motorizedVehicles.find((v) => v.id === vehicleId);
      if (!target) return;
      setPendingVehicleSwitchId(vehicleId);
    },
    [activeVehicleId, motorizedVehicles]
  );

  const confirmVehicleSwitch = useCallback(() => {
    if (!pendingVehicleSwitchId) return;
    const target = motorizedVehicles.find((v) => v.id === pendingVehicleSwitchId);
    if (target) {
      setActiveVehicleIdState(target.id);
      saveStoredActiveVehicleId(target.id);
      setHasUnsavedFormChanges(false);
      pushToast(`Switched active vehicle to ${target.name}.`, 'info');
    }
    setPendingVehicleSwitchId(null);
  }, [pendingVehicleSwitchId, motorizedVehicles, pushToast]);

  const cancelVehicleSwitch = useCallback(() => {
    setPendingVehicleSwitchId(null);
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

  const setMode = useCallback((nextMode: DataMode) => {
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
  }, []);

  const persistDemoBundle = useCallback(
    (overrides?: {
      vehicles?: Vehicle[];
      expenses?: Expense[];
      trips?: Trip[];
      tireSets?: TireSet[];
      tireEvents?: TireEvent[];
      maintenancePlans?: MaintenancePlanItem[];
      vehicleIssues?: VehicleIssue[];
      checklistTemplates?: ChecklistTemplate[];
      checklistRuns?: ChecklistRun[];
      attachments?: Attachment[];
    }) => {
      const nextVehicles = overrides?.vehicles ?? vehiclesRef.current;
      const nextExpenses = overrides?.expenses ?? expensesRef.current;
      const nextTrips = overrides?.trips ?? tripsRef.current;
      const nextTireSets = overrides?.tireSets ?? tireSetsRef.current;
      const nextTireEvents = overrides?.tireEvents ?? tireEventsRef.current;
      const nextMaintenancePlans = overrides?.maintenancePlans ?? maintenancePlansRef.current;
      const nextAttachments = overrides?.attachments ?? attachmentsRef.current;
      const nextVehicleIssues = overrides?.vehicleIssues ?? vehicleIssuesRef.current;
      const nextChecklistTemplates = overrides?.checklistTemplates ?? checklistTemplatesRef.current;
      const nextChecklistRuns = overrides?.checklistRuns ?? checklistRunsRef.current;

      void loadDemoSeedModule()
        .then((mod) => {
          mod.saveDemoState(
            nextVehicles,
            nextExpenses,
            nextTrips,
            nextTireSets,
            nextTireEvents,
            nextMaintenancePlans,
            nextAttachments,
            nextVehicleIssues,
            nextChecklistTemplates,
            nextChecklistRuns
          );
        })
        .catch(() => {
          // ignore dynamic demo module load failure
        });
    },
    []
  );

  // Reload React state from IndexedDB and recompute pending count
  const refreshFromIndexedDb = useCallback(async () => {
    const [
      localVehicles,
      localExpenses,
      localTrips,
      localTireSets,
      localTireEvents,
      localPlans,
      localIssues,
      localChecklistTemplates,
      localChecklistRuns,
      localAttachments,
      localBlobs,
      localPendingAttBlobs,
      localDeletes,
    ] = await Promise.all([
      getAllVehiclesLocal(),
      getAllExpensesLocal(),
      getAllTripsLocal(),
      getAllTireSetsLocal(),
      getAllTireEventsLocal(),
      getAllMaintenancePlansLocal(),
      getAllVehicleIssuesLocal(),
      getAllChecklistTemplatesLocal(),
      getAllChecklistRunsLocal(),
      getAllAttachmentsLocal(),
      getAllReceiptBlobsLocal(),
      getAllPendingAttachmentBlobsLocal(),
      getAllPendingDeletesLocal(),
    ]);

    const blobExpenseIds = new Set(localBlobs.map((b) => b.expenseId));
    const pendingAttIds = new Set(localPendingAttBlobs.map((b) => b.attachmentId));

    const hydratedAttachments = [...localAttachments]
      .map((a) => ({ ...a, hasLocalBlob: pendingAttIds.has(a.id) }))
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));

    const expenseAttCounts = new Set(
      hydratedAttachments.filter((a) => a.entityType === 'expense').map((a) => a.entityId)
    );

    const hydratedExpenses = sortExpensesDesc(
      localExpenses.map((e) => ({
        ...e,
        hasLocalReceipt: blobExpenseIds.has(e.id) || expenseAttCounts.has(e.id),
      }))
    );

    const normalizedVehicles = localVehicles.map((v) => ({
      ...v,
      vehicleType: v.vehicleType || ('vehicle' as const),
    }));

    const pendingVehCount = normalizedVehicles.filter((v) => v.syncStatus === 'pending').length;
    const pendingTripCount = localTrips.filter((t) => t.syncStatus === 'pending').length;
    const pendingTireSetCount = localTireSets.filter((s) => s.syncStatus === 'pending').length;
    const pendingTireEventCount = localTireEvents.filter((ev) => ev.syncStatus === 'pending').length;
    const pendingPlanCount = localPlans.filter((p) => p.syncStatus === 'pending').length;
    const pendingIssueCount = localIssues.filter((i) => i.syncStatus === 'pending').length;
    const pendingTemplateCount = localChecklistTemplates.filter(
      (t) => t.syncStatus === 'pending'
    ).length;
    const pendingRunCount = localChecklistRuns.filter((r) => r.syncStatus === 'pending').length;
    const pendingExpIds = new Set(
      hydratedExpenses.filter((e) => e.syncStatus === 'pending').map((e) => e.id)
    );
    const extraBlobCount = localBlobs.filter((b) => !pendingExpIds.has(b.expenseId)).length;
    const totalPending =
      pendingVehCount +
      pendingTripCount +
      pendingTireSetCount +
      pendingTireEventCount +
      pendingPlanCount +
      pendingIssueCount +
      pendingTemplateCount +
      pendingRunCount +
      pendingExpIds.size +
      extraBlobCount +
      localPendingAttBlobs.length +
      localDeletes.length;

    setVehicles(normalizedVehicles);
    setExpenses(hydratedExpenses);
    setTrips(sortTripsDesc(localTrips));
    setTireSets(localTireSets);
    setTireEvents(sortTireEventsDesc(localTireEvents));
    setMaintenancePlans(sortMaintenancePlans(localPlans));
    setVehicleIssues(sortVehicleIssuesDesc(localIssues));
    setChecklistTemplates(sortChecklistTemplates(localChecklistTemplates));
    setChecklistRuns(sortChecklistRunsDesc(localChecklistRuns));
    setAttachments(hydratedAttachments);
    setPendingCount(totalPending);
  }, []);

  // Core Push-Before-Pull Sync Engine with Optimistic Concurrency & Tombstones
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

      const detectedConflicts: SyncConflict[] = [];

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
            } else if (item.entityType === 'tireSet') {
              await deleteTireSetRemote(pin, item.id);
            } else if (item.entityType === 'tireEvent') {
              await deleteTireEventRemote(pin, item.id);
            } else if (item.entityType === 'maintenancePlan') {
              await deleteMaintenancePlanRemote(pin, item.id);
            } else if (item.entityType === 'vehicleIssue') {
              await deleteVehicleIssueRemote(pin, item.id);
            } else if (item.entityType === 'checklistTemplate') {
              await deleteChecklistRemote(pin, 'template', item.id);
            } else if (item.entityType === 'checklistRun') {
              await deleteChecklistRemote(pin, 'run', item.id);
            } else if (item.entityType === 'attachment') {
              await deleteAttachmentRemote(pin, item.id);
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

        // 2. Push pending vehicles (50/batch)
        const localVehicles = await getAllVehiclesLocal();
        const pendingVehicles = localVehicles.filter((v) => v.syncStatus === 'pending');
        for (let i = 0; i < pendingVehicles.length; i += BATCH_CHUNK_SIZE) {
          const chunk = pendingVehicles.slice(i, i + BATCH_CHUNK_SIZE);
          const res = await upsertVehiclesRemote(pin, chunk);
          const syncedSet = new Set(res.syncedIds);
          const syncedChunk = chunk
            .filter((v) => syncedSet.has(v.id))
            .map((v) => ({
              ...v,
              householdId: verified.householdId,
              version: res.updatedVersions[v.id] ?? v.version ?? 1,
              syncStatus: 'synced' as const,
            }));
          if (syncedChunk.length > 0) await putVehiclesBulkLocal(syncedChunk);
          for (const c of res.conflicts) {
            const localRec = chunk.find((v) => v.id === c.id);
            detectedConflicts.push({
              ...c,
              localRecord: (localRec as unknown as Record<string, unknown>) || c.localRecord,
            });
          }
        }

        // 3. Push pending trips (50/batch)
        const localTrips = await getAllTripsLocal();
        const pendingTrips = localTrips.filter((t) => t.syncStatus === 'pending');
        for (let i = 0; i < pendingTrips.length; i += BATCH_CHUNK_SIZE) {
          const chunk = pendingTrips.slice(i, i + BATCH_CHUNK_SIZE);
          const res = await upsertTripsRemote(pin, chunk);
          const syncedSet = new Set(res.syncedIds);
          const syncedChunk = chunk
            .filter((t) => syncedSet.has(t.id))
            .map((t) => ({
              ...t,
              householdId: verified.householdId,
              version: res.updatedVersions[t.id] ?? t.version ?? 1,
              syncStatus: 'synced' as const,
            }));
          if (syncedChunk.length > 0) await putTripsBulkLocal(syncedChunk);
          for (const c of res.conflicts) {
            const localRec = chunk.find((t) => t.id === c.id);
            detectedConflicts.push({
              ...c,
              localRecord: (localRec as unknown as Record<string, unknown>) || c.localRecord,
            });
          }
        }

        // 4. Push pending expenses (50/batch)
        const localExpenses = await getAllExpensesLocal();
        const pendingExpenses = localExpenses.filter((e) => e.syncStatus === 'pending');
        for (let i = 0; i < pendingExpenses.length; i += BATCH_CHUNK_SIZE) {
          const chunk = pendingExpenses.slice(i, i + BATCH_CHUNK_SIZE);
          const res = await upsertExpensesRemote(pin, chunk);
          const syncedSet = new Set(res.syncedIds);
          const syncedChunk = chunk
            .filter((e) => syncedSet.has(e.id))
            .map((e) => ({
              ...e,
              householdId: verified.householdId,
              version: res.updatedVersions[e.id] ?? e.version ?? 1,
              syncStatus: 'synced' as const,
            }));
          if (syncedChunk.length > 0) await putExpensesBulkLocal(syncedChunk);
          for (const c of res.conflicts) {
            const localRec = chunk.find((e) => e.id === c.id);
            detectedConflicts.push({
              ...c,
              localRecord: (localRec as unknown as Record<string, unknown>) || c.localRecord,
            });
          }
        }

        // 5. Push pending tire sets & tire events (50/batch)
        const localTireSets = await getAllTireSetsLocal();
        const pendingTireSets = localTireSets.filter((s) => s.syncStatus === 'pending');
        for (let i = 0; i < pendingTireSets.length; i += BATCH_CHUNK_SIZE) {
          const chunk = pendingTireSets.slice(i, i + BATCH_CHUNK_SIZE);
          const res = await upsertTiresRemote(pin, { tireSets: chunk });
          const syncedSet = new Set(res.syncedSetIds);
          const syncedChunk = chunk
            .filter((s) => syncedSet.has(s.id))
            .map((s) => ({
              ...s,
              householdId: verified.householdId,
              version: res.updatedSetVersions[s.id] ?? s.version ?? 1,
              syncStatus: 'synced' as const,
            }));
          if (syncedChunk.length > 0) await putTireSetsBulkLocal(syncedChunk);
          for (const c of res.conflicts) {
            const localRec = chunk.find((s) => s.id === c.id);
            detectedConflicts.push({
              ...c,
              localRecord: (localRec as unknown as Record<string, unknown>) || c.localRecord,
            });
          }
        }

        const localTireEvents = await getAllTireEventsLocal();
        const pendingTireEvents = localTireEvents.filter((ev) => ev.syncStatus === 'pending');
        for (let i = 0; i < pendingTireEvents.length; i += BATCH_CHUNK_SIZE) {
          const chunk = pendingTireEvents.slice(i, i + BATCH_CHUNK_SIZE);
          const res = await upsertTiresRemote(pin, { tireEvents: chunk });
          const syncedSet = new Set(res.syncedEventIds);
          const syncedChunk = chunk
            .filter((ev) => syncedSet.has(ev.id))
            .map((ev) => ({
              ...ev,
              householdId: verified.householdId,
              version: res.updatedEventVersions[ev.id] ?? ev.version ?? 1,
              syncStatus: 'synced' as const,
            }));
          if (syncedChunk.length > 0) await putTireEventsBulkLocal(syncedChunk);
          for (const c of res.conflicts) {
            const localRec = chunk.find((ev) => ev.id === c.id);
            detectedConflicts.push({
              ...c,
              localRecord: (localRec as unknown as Record<string, unknown>) || c.localRecord,
            });
          }
        }

        // 6. Push pending manufacturer maintenance plans (50/batch)
        const localPlans = await getAllMaintenancePlansLocal();
        const pendingPlans = localPlans.filter((p) => p.syncStatus === 'pending');
        for (let i = 0; i < pendingPlans.length; i += BATCH_CHUNK_SIZE) {
          const chunk = pendingPlans.slice(i, i + BATCH_CHUNK_SIZE);
          const res = await upsertMaintenancePlansRemote(pin, chunk);
          const syncedSet = new Set(res.syncedIds);
          const syncedChunk = chunk
            .filter((p) => syncedSet.has(p.id))
            .map((p) => ({
              ...p,
              householdId: verified.householdId,
              version: res.updatedVersions[p.id] ?? p.version ?? 1,
              syncStatus: 'synced' as const,
            }));
          if (syncedChunk.length > 0) await putMaintenancePlansBulkLocal(syncedChunk);
          for (const c of res.conflicts) {
            const localRec = chunk.find((p) => p.id === c.id);
            detectedConflicts.push({
              ...c,
              localRecord: (localRec as unknown as Record<string, unknown>) || c.localRecord,
            });
          }
        }

        // 6b. Push pending vehicle & trailer issues (50/batch — BEFORE attachment blobs upload)
        const localIssues = await getAllVehicleIssuesLocal();
        const pendingIssues = localIssues.filter((i) => i.syncStatus === 'pending');
        for (let i = 0; i < pendingIssues.length; i += BATCH_CHUNK_SIZE) {
          const chunk = pendingIssues.slice(i, i + BATCH_CHUNK_SIZE);
          const res = await upsertVehicleIssuesRemote(pin, chunk);
          const syncedSet = new Set(res.syncedIds);
          const syncedChunk = chunk
            .filter((item) => syncedSet.has(item.id))
            .map((item) => ({
              ...item,
              householdId: verified.householdId,
              version: res.updatedVersions[item.id] ?? item.version ?? 1,
              syncStatus: 'synced' as const,
            }));
          if (syncedChunk.length > 0) await putVehicleIssuesBulkLocal(syncedChunk);
          for (const c of res.conflicts) {
            const localRec = chunk.find((item) => item.id === c.id);
            detectedConflicts.push({
              ...c,
              localRecord: (localRec as unknown as Record<string, unknown>) || c.localRecord,
            });
          }
        }

        // 6c. Push pending inspection checklist templates & runs
        const [localChecklistTemplates, localChecklistRuns] = await Promise.all([
          getAllChecklistTemplatesLocal(),
          getAllChecklistRunsLocal(),
        ]);
        const pendingChecklistTemplates = localChecklistTemplates.filter(
          (t) => t.syncStatus === 'pending'
        );
        const pendingChecklistRuns = localChecklistRuns.filter((r) => r.syncStatus === 'pending');
        if (pendingChecklistTemplates.length > 0 || pendingChecklistRuns.length > 0) {
          const res = await upsertChecklistsRemote(pin, {
            templates: pendingChecklistTemplates,
            runs: pendingChecklistRuns,
          });
          const syncedTplSet = new Set(res.syncedTemplateIds);
          const syncedRunSet = new Set(res.syncedRunIds);
          const syncedTpls = pendingChecklistTemplates
            .filter((t) => syncedTplSet.has(t.id))
            .map((t) => ({
              ...t,
              householdId: verified.householdId,
              version: res.updatedTemplateVersions[t.id] ?? t.version ?? 1,
              syncStatus: 'synced' as const,
            }));
          const syncedRuns = pendingChecklistRuns
            .filter((r) => syncedRunSet.has(r.id))
            .map((r) => ({
              ...r,
              householdId: verified.householdId,
              version: res.updatedRunVersions[r.id] ?? r.version ?? 1,
              syncStatus: 'synced' as const,
            }));
          if (syncedTpls.length > 0) await putChecklistTemplatesBulkLocal(syncedTpls);
          if (syncedRuns.length > 0) await putChecklistRunsBulkLocal(syncedRuns);
          for (const c of res.conflicts) {
            const localRec =
              c.entityType === 'checklistTemplate'
                ? pendingChecklistTemplates.find((t) => t.id === c.id)
                : pendingChecklistRuns.find((r) => r.id === c.id);
            detectedConflicts.push({
              ...c,
              localRecord: (localRec as unknown as Record<string, unknown>) || c.localRecord,
            });
          }
        }

        // 7. Upload pending polymorphic attachment blobs (parents now exist on server)
        const pendingAttBlobs = await getAllPendingAttachmentBlobsLocal();
        for (const rec of pendingAttBlobs) {
          try {
            const uploaded = await uploadAttachmentRemote(
              pin,
              rec.entityType,
              rec.entityId,
              rec.blob,
              rec.fileName,
              rec.date,
              rec.attachmentId
            );
            await putAttachmentLocal({
              ...uploaded,
              hasLocalBlob: false,
              syncStatus: 'synced',
            });
            await deletePendingAttachmentBlobLocal(rec.attachmentId);
          } catch (err) {
            if (err instanceof ApiError && err.status === 404) {
              // Parent record was deleted before attachment uploaded
              await deleteAttachmentLocal(rec.attachmentId);
            } else {
              throw err;
            }
          }
        }

        // 7b. Upload any legacy receiptBlobs queued from v1
        const legacyBlobs = await getAllReceiptBlobsLocal();
        if (legacyBlobs.length > 0) {
          const currentExpenses = await getAllExpensesLocal();
          const expById = new Map(currentExpenses.map((e) => [e.id, e]));
          for (const rec of legacyBlobs) {
            const linkedExp = expById.get(rec.expenseId);
            if (!linkedExp) {
              await deleteReceiptBlobLocal(rec.expenseId);
              continue;
            }
            try {
              const uploaded = await uploadReceiptRemote(
                pin,
                rec.expenseId,
                rec.blob,
                rec.fileName,
                linkedExp.date
              );
              if (uploaded.attachment) {
                await putAttachmentLocal({
                  ...uploaded.attachment,
                  hasLocalBlob: false,
                  syncStatus: 'synced',
                });
              }
              await deleteReceiptBlobLocal(rec.expenseId);
            } catch (err) {
              if (err instanceof ApiError && err.status === 404) {
                await deleteReceiptBlobLocal(rec.expenseId);
              } else {
                throw err;
              }
            }
          }
        }

        // 8. Pull fresh canonical state & tombstones from D1
        const [
          remoteVehiclesRes,
          remoteTripsRes,
          remoteExpensesRes,
          remoteTiresRes,
          remotePlansRes,
          remoteIssuesRes,
          remoteChecklistsRes,
          remoteAttachmentsRes,
        ] = await Promise.all([
          fetchVehiclesRemote(pin),
          fetchTripsRemote(pin),
          fetchExpensesRemote(pin),
          fetchTiresRemote(pin).catch(() => ({
            tireSets: [] as TireSet[],
            tireEvents: [] as TireEvent[],
            deletedTireSetIds: [] as string[],
            deletedTireEventIds: [] as string[],
          })),
          fetchMaintenancePlansRemote(pin).catch(() => ({
            records: [] as MaintenancePlanItem[],
            deletedIds: [] as string[],
          })),
          fetchVehicleIssuesRemote(pin).catch(() => ({
            records: [] as VehicleIssue[],
            deletedIds: [] as string[],
          })),
          fetchChecklistsRemote(pin).catch(() => ({
            templates: [] as ChecklistTemplate[],
            runs: [] as ChecklistRun[],
            deletedTemplateIds: [] as string[],
            deletedRunIds: [] as string[],
          })),
          fetchAttachmentsRemote(pin).catch(() => ({
            records: [] as Attachment[],
            deletedIds: [] as string[],
          })),
        ]);

        const [
          afterVehicles,
          afterTrips,
          afterExpenses,
          afterTireSets,
          afterTireEvents,
          afterPlans,
          afterIssues,
          afterChecklistTemplates,
          afterChecklistRuns,
          afterAttachments,
          remainingDeletes,
          remainingBlobs,
          remainingAttBlobs,
        ] = await Promise.all([
          getAllVehiclesLocal(),
          getAllTripsLocal(),
          getAllExpensesLocal(),
          getAllTireSetsLocal(),
          getAllTireEventsLocal(),
          getAllMaintenancePlansLocal(),
          getAllVehicleIssuesLocal(),
          getAllChecklistTemplatesLocal(),
          getAllChecklistRunsLocal(),
          getAllAttachmentsLocal(),
          getAllPendingDeletesLocal(),
          getAllReceiptBlobsLocal(),
          getAllPendingAttachmentBlobsLocal(),
        ]);

        const deleteKeys = new Set(remainingDeletes.map((d) => d.key));
        const blobSet = new Set(remainingBlobs.map((b) => b.expenseId));
        const pendingAttBlobIds = new Set(remainingAttBlobs.map((b) => b.attachmentId));

        // Honor remote tombstones + cascade local trailer/trip references
        const deletedVehicleIds = new Set(remoteVehiclesRes.deletedIds);
        for (const vid of deletedVehicleIds) {
          const localMatch = afterVehicles.find((v) => v.id === vid);
          if (localMatch?.vehicleType === 'trailer') {
            await clearTrailerReferencesLocal(vid);
          }
          await deleteVehicleIssuesForVehicleLocal(vid);
          await deleteChecklistRunsForVehicleLocal(vid);
          await unbindChecklistTemplatesForVehicleLocal(vid);
          await deleteVehicleLocal(vid);
        }

        const deletedTripIds = new Set(remoteTripsRes.deletedIds);
        for (const tid of deletedTripIds) {
          await clearTripReferencesLocal(tid);
          await deleteTripLocal(tid);
        }

        for (const eid of remoteExpensesRes.deletedIds) {
          await clearExpenseReferencesLocal(eid);
          await deleteExpenseLocal(eid);
        }
        for (const sid of remoteTiresRes.deletedTireSetIds) {
          await deleteTireSetLocal(sid);
        }
        for (const evId of remoteTiresRes.deletedTireEventIds) {
          await deleteTireEventLocal(evId);
        }
        for (const pid of remotePlansRes.deletedIds) {
          await deleteMaintenancePlanLocal(pid);
        }
        for (const iid of remoteIssuesRes.deletedIds) {
          await deleteVehicleIssueLocal(iid);
        }
        for (const tplId of remoteChecklistsRes.deletedTemplateIds) {
          await deleteChecklistRunsForTemplateLocal(tplId);
          await deleteChecklistTemplateLocal(tplId);
        }
        for (const runId of remoteChecklistsRes.deletedRunIds) {
          await deleteChecklistRunLocal(runId);
        }
        for (const aid of remoteAttachmentsRes.deletedIds) {
          await deleteAttachmentLocal(aid);
        }

        // Merge vehicles
        const remoteVehicles = remoteVehiclesRes.records;
        const remoteVehicleIds = new Set(remoteVehicles.map((v) => v.id));
        const pendingVehicleIds = new Set(
          afterVehicles.filter((v) => v.syncStatus === 'pending').map((v) => v.id)
        );
        for (const lv of afterVehicles) {
          if (lv.syncStatus === 'synced' && !remoteVehicleIds.has(lv.id)) {
            if (lv.vehicleType === 'trailer') await clearTrailerReferencesLocal(lv.id);
            await deleteVehicleLocal(lv.id);
          }
        }
        const vehiclesToWrite = remoteVehicles
          .filter((rv) => !pendingVehicleIds.has(rv.id) && !deleteKeys.has(`vehicle:${rv.id}`))
          .map((rv) => ({
            ...rv,
            vehicleType: rv.vehicleType || ('vehicle' as const),
            syncStatus: 'synced' as const,
          }));
        await putVehiclesBulkLocal(vehiclesToWrite);

        // Merge trips
        const remoteTrips = remoteTripsRes.records;
        const remoteTripIds = new Set(remoteTrips.map((t) => t.id));
        const pendingTripIds = new Set(
          afterTrips.filter((t) => t.syncStatus === 'pending').map((t) => t.id)
        );
        for (const lt of afterTrips) {
          if (lt.syncStatus === 'synced' && !remoteTripIds.has(lt.id)) {
            await clearTripReferencesLocal(lt.id);
            await deleteTripLocal(lt.id);
          }
        }
        const tripsToWrite = remoteTrips
          .filter((rt) => !pendingTripIds.has(rt.id) && !deleteKeys.has(`trip:${rt.id}`))
          .map((rt) => ({ ...rt, syncStatus: 'synced' as const }));
        await putTripsBulkLocal(tripsToWrite);

        // Merge expenses
        const remoteExpenses = remoteExpensesRes.records;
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

        // Merge tire sets
        const remoteTireSetIds = new Set(remoteTiresRes.tireSets.map((s) => s.id));
        const pendingTireSetIds = new Set(
          afterTireSets.filter((s) => s.syncStatus === 'pending').map((s) => s.id)
        );
        for (const ls of afterTireSets) {
          if (ls.syncStatus === 'synced' && !remoteTireSetIds.has(ls.id)) {
            await deleteTireSetLocal(ls.id);
          }
        }
        const tireSetsToWrite = remoteTiresRes.tireSets
          .filter((rs) => !pendingTireSetIds.has(rs.id) && !deleteKeys.has(`tireSet:${rs.id}`))
          .map((rs) => ({ ...rs, syncStatus: 'synced' as const }));
        await putTireSetsBulkLocal(tireSetsToWrite);

        // Merge tire events
        const remoteTireEventIds = new Set(remoteTiresRes.tireEvents.map((ev) => ev.id));
        const pendingTireEventIds = new Set(
          afterTireEvents.filter((ev) => ev.syncStatus === 'pending').map((ev) => ev.id)
        );
        for (const le of afterTireEvents) {
          if (le.syncStatus === 'synced' && !remoteTireEventIds.has(le.id)) {
            await deleteTireEventLocal(le.id);
          }
        }
        const tireEventsToWrite = remoteTiresRes.tireEvents
          .filter((re) => !pendingTireEventIds.has(re.id) && !deleteKeys.has(`tireEvent:${re.id}`))
          .map((re) => ({ ...re, syncStatus: 'synced' as const }));
        await putTireEventsBulkLocal(tireEventsToWrite);

        // Merge manufacturer maintenance plans
        const remotePlans = remotePlansRes.records;
        const remotePlanIds = new Set(remotePlans.map((p) => p.id));
        const pendingPlanIds = new Set(
          afterPlans.filter((p) => p.syncStatus === 'pending').map((p) => p.id)
        );
        for (const lp of afterPlans) {
          if (lp.syncStatus === 'synced' && !remotePlanIds.has(lp.id)) {
            await deleteMaintenancePlanLocal(lp.id);
          }
        }
        const plansToWrite = remotePlans
          .filter((rp) => !pendingPlanIds.has(rp.id) && !deleteKeys.has(`maintenancePlan:${rp.id}`))
          .map((rp) => ({ ...rp, syncStatus: 'synced' as const }));
        await putMaintenancePlansBulkLocal(plansToWrite);

        // Merge vehicle & trailer issues
        const remoteIssues = remoteIssuesRes.records;
        const remoteIssueIds = new Set(remoteIssues.map((i) => i.id));
        const pendingIssueIds = new Set(
          afterIssues.filter((i) => i.syncStatus === 'pending').map((i) => i.id)
        );
        for (const li of afterIssues) {
          if (li.syncStatus === 'synced' && !remoteIssueIds.has(li.id)) {
            await deleteVehicleIssueLocal(li.id);
          }
        }
        const issuesToWrite = remoteIssues
          .filter((ri) => !pendingIssueIds.has(ri.id) && !deleteKeys.has(`vehicleIssue:${ri.id}`))
          .map((ri) => ({ ...ri, syncStatus: 'synced' as const }));
        await putVehicleIssuesBulkLocal(issuesToWrite);

        // Merge inspection checklist templates
        const remoteTemplates = remoteChecklistsRes.templates;
        const remoteTemplateIds = new Set(remoteTemplates.map((t) => t.id));
        const pendingTemplateIds = new Set(
          afterChecklistTemplates.filter((t) => t.syncStatus === 'pending').map((t) => t.id)
        );
        for (const lt of afterChecklistTemplates) {
          if (lt.syncStatus === 'synced' && !remoteTemplateIds.has(lt.id)) {
            await deleteChecklistTemplateLocal(lt.id);
          }
        }
        const templatesToWrite = remoteTemplates
          .filter(
            (rt) => !pendingTemplateIds.has(rt.id) && !deleteKeys.has(`checklistTemplate:${rt.id}`)
          )
          .map((rt) => ({ ...rt, syncStatus: 'synced' as const }));
        await putChecklistTemplatesBulkLocal(templatesToWrite);

        // Merge inspection checklist runs
        const remoteRuns = remoteChecklistsRes.runs;
        const remoteRunIds = new Set(remoteRuns.map((r) => r.id));
        const pendingRunIds = new Set(
          afterChecklistRuns.filter((r) => r.syncStatus === 'pending').map((r) => r.id)
        );
        for (const lr of afterChecklistRuns) {
          if (lr.syncStatus === 'synced' && !remoteRunIds.has(lr.id)) {
            await deleteChecklistRunLocal(lr.id);
          }
        }
        const runsToWrite = remoteRuns
          .filter((rr) => !pendingRunIds.has(rr.id) && !deleteKeys.has(`checklistRun:${rr.id}`))
          .map((rr) => ({ ...rr, syncStatus: 'synced' as const }));
        await putChecklistRunsBulkLocal(runsToWrite);

        // Merge polymorphic attachments
        const remoteAttachments = remoteAttachmentsRes.records;
        const remoteAttIds = new Set(remoteAttachments.map((a) => a.id));
        for (const la of afterAttachments) {
          if (la.syncStatus === 'synced' && !pendingAttBlobIds.has(la.id) && !remoteAttIds.has(la.id)) {
            await deleteAttachmentLocal(la.id);
          }
        }
        const attachmentsToWrite = remoteAttachments
          .filter((ra) => !pendingAttBlobIds.has(ra.id) && !deleteKeys.has(`attachment:${ra.id}`))
          .map((ra) => ({
            ...ra,
            hasLocalBlob: false,
            syncStatus: 'synced' as const,
          }));
        await putAttachmentsBulkLocal(attachmentsToWrite);

        await refreshFromIndexedDb();
        setLastSyncedAt(new Date().toISOString());

        if (detectedConflicts.length > 0) {
          setSyncConflicts((prev) => {
            const map = new Map(prev.map((c) => [conflictKey(c), c]));
            for (const c of detectedConflicts) map.set(conflictKey(c), c);
            return Array.from(map.values());
          });
          pushToast(
            `${detectedConflicts.length} version conflict${detectedConflicts.length === 1 ? '' : 's'} detected — review required.`,
            'info'
          );
        } else if (!options?.silent) {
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

  const resolveSyncConflict = useCallback(
    async (conflict: SyncConflict, resolution: 'keep_local' | 'use_server') => {
      const pin = profileRef.current.householdPin.trim();
      const key = conflictKey(conflict);

      if (resolution === 'use_server') {
        const serverRec = conflict.serverRecord;
        if (conflict.entityType === 'vehicle') {
          await putVehicleLocal({ ...(serverRec as unknown as Vehicle), syncStatus: 'synced' });
        } else if (conflict.entityType === 'trip') {
          await putTripLocal({ ...(serverRec as unknown as Trip), syncStatus: 'synced' });
        } else if (conflict.entityType === 'expense') {
          await putExpenseLocal({ ...(serverRec as unknown as Expense), syncStatus: 'synced' });
        } else if (conflict.entityType === 'tireSet') {
          await putTireSetLocal({ ...(serverRec as unknown as TireSet), syncStatus: 'synced' });
        } else if (conflict.entityType === 'tireEvent') {
          await putTireEventLocal({
            ...(serverRec as unknown as TireEvent),
            syncStatus: 'synced',
          });
        } else if (conflict.entityType === 'maintenancePlan') {
          await putMaintenancePlanLocal({
            ...(serverRec as unknown as MaintenancePlanItem),
            syncStatus: 'synced',
          });
        } else if (conflict.entityType === 'vehicleIssue') {
          await putVehicleIssueLocal({
            ...(serverRec as unknown as VehicleIssue),
            syncStatus: 'synced',
          });
        } else if (conflict.entityType === 'checklistTemplate') {
          await putChecklistTemplateLocal({
            ...(serverRec as unknown as ChecklistTemplate),
            syncStatus: 'synced',
          });
        } else if (conflict.entityType === 'checklistRun') {
          await putChecklistRunLocal({
            ...(serverRec as unknown as ChecklistRun),
            syncStatus: 'synced',
          });
        }
        setSyncConflicts((prev) => prev.filter((c) => conflictKey(c) !== key));
        await refreshFromIndexedDb();
        pushToast('Kept latest server version.', 'info');
        return;
      }

      // keep_local: force overwrite with server's latest version acknowledged
      if (!pin) {
        pushToast('Connect Household PIN before overwriting server version.', 'error');
        return;
      }

      if (conflict.entityType === 'vehicle') {
        const local = vehiclesRef.current.find((v) => v.id === conflict.id);
        if (local) {
          const res = await upsertVehiclesRemote(pin, [local], [conflict.id]);
          await putVehicleLocal({
            ...local,
            version: res.updatedVersions[local.id] ?? conflict.serverVersion + 1,
            syncStatus: 'synced',
          });
        }
      } else if (conflict.entityType === 'trip') {
        const local = tripsRef.current.find((t) => t.id === conflict.id);
        if (local) {
          const res = await upsertTripsRemote(pin, [local], [conflict.id]);
          await putTripLocal({
            ...local,
            version: res.updatedVersions[local.id] ?? conflict.serverVersion + 1,
            syncStatus: 'synced',
          });
        }
      } else if (conflict.entityType === 'expense') {
        const local = expensesRef.current.find((e) => e.id === conflict.id);
        if (local) {
          const res = await upsertExpensesRemote(pin, [local], [conflict.id]);
          await putExpenseLocal({
            ...local,
            version: res.updatedVersions[local.id] ?? conflict.serverVersion + 1,
            syncStatus: 'synced',
          });
        }
      } else if (conflict.entityType === 'tireSet') {
        const local = tireSetsRef.current.find((s) => s.id === conflict.id);
        if (local) {
          const res = await upsertTiresRemote(pin, {
            tireSets: [local],
            forceOverwriteIds: [conflict.id],
          });
          await putTireSetLocal({
            ...local,
            version: res.updatedSetVersions[local.id] ?? conflict.serverVersion + 1,
            syncStatus: 'synced',
          });
        }
      } else if (conflict.entityType === 'tireEvent') {
        const local = tireEventsRef.current.find((ev) => ev.id === conflict.id);
        if (local) {
          const res = await upsertTiresRemote(pin, {
            tireEvents: [local],
            forceOverwriteIds: [conflict.id],
          });
          await putTireEventLocal({
            ...local,
            version: res.updatedEventVersions[local.id] ?? conflict.serverVersion + 1,
            syncStatus: 'synced',
          });
        }
      } else if (conflict.entityType === 'maintenancePlan') {
        const local = maintenancePlansRef.current.find((p) => p.id === conflict.id);
        if (local) {
          const res = await upsertMaintenancePlansRemote(pin, [local], [conflict.id]);
          await putMaintenancePlanLocal({
            ...local,
            version: res.updatedVersions[local.id] ?? conflict.serverVersion + 1,
            syncStatus: 'synced',
          });
        }
      } else if (conflict.entityType === 'vehicleIssue') {
        const local = vehicleIssuesRef.current.find((i) => i.id === conflict.id);
        if (local) {
          const res = await upsertVehicleIssuesRemote(pin, [local], [conflict.id]);
          await putVehicleIssueLocal({
            ...local,
            version: res.updatedVersions[local.id] ?? conflict.serverVersion + 1,
            syncStatus: 'synced',
          });
        }
      } else if (conflict.entityType === 'checklistTemplate') {
        const local = checklistTemplatesRef.current.find((t) => t.id === conflict.id);
        if (local) {
          const res = await upsertChecklistsRemote(pin, {
            templates: [local],
            forceOverwriteIds: [conflict.id],
          });
          await putChecklistTemplateLocal({
            ...local,
            version: res.updatedTemplateVersions[local.id] ?? conflict.serverVersion + 1,
            syncStatus: 'synced',
          });
        }
      } else if (conflict.entityType === 'checklistRun') {
        const local = checklistRunsRef.current.find((r) => r.id === conflict.id);
        if (local) {
          const res = await upsertChecklistsRemote(pin, {
            runs: [local],
            forceOverwriteIds: [conflict.id],
          });
          await putChecklistRunLocal({
            ...local,
            version: res.updatedRunVersions[local.id] ?? conflict.serverVersion + 1,
            syncStatus: 'synced',
          });
        }
      }

      setSyncConflicts((prev) => prev.filter((c) => conflictKey(c) !== key));
      await refreshFromIndexedDb();
      pushToast('Saved your local version to the server.');
    },
    [pushToast, refreshFromIndexedDb]
  );

  // Load Demo Mode or IndexedDB state whenever mode changes
  useEffect(() => {
    let cancelled = false;

    if (mode === 'demo') {
      setSyncError(null);
      setSyncConflicts([]);
      setPendingCount(0);
      setDataLoading(true);

      void loadDemoSeedModule()
        .then((mod) => {
          if (cancelled) return;
          const {
            vehicles: demoVehicles,
            expenses: demoExpenses,
            trips: demoTrips,
            tireSets: demoTireSets,
            tireEvents: demoTireEvents,
            maintenancePlans: demoPlans,
            vehicleIssues: demoIssues,
            checklistTemplates: demoChecklistTemplates,
            checklistRuns: demoChecklistRuns,
            attachments: demoAttachments,
          } = mod.loadDemoState();
          setVehicles(demoVehicles);
          setExpenses(sortExpensesDesc(demoExpenses));
          setTrips(sortTripsDesc(demoTrips));
          setTireSets(demoTireSets);
          setTireEvents(sortTireEventsDesc(demoTireEvents));
          setMaintenancePlans(sortMaintenancePlans(demoPlans));
          setVehicleIssues(sortVehicleIssuesDesc(demoIssues || []));
          setChecklistTemplates(sortChecklistTemplates(demoChecklistTemplates || []));
          setChecklistRuns(sortChecklistRunsDesc(demoChecklistRuns || []));
          setAttachments(demoAttachments || []);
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

      const verified = await verifyHouseholdPin(trimmedPin);

      const previousPin = profileRef.current.householdPin.trim();
      const pinChanged = previousPin !== trimmedPin;
      const householdChanged =
        Boolean(profileRef.current.householdId) &&
        profileRef.current.householdId !== verified.householdId;

      if (pinChanged || householdChanged) {
        await clearAllHouseholdIndexedDb();
        setVehicles([]);
        setExpenses([]);
        setTrips([]);
        setTireSets([]);
        setTireEvents([]);
        setMaintenancePlans([]);
        setVehicleIssues([]);
        setChecklistTemplates([]);
        setChecklistRuns([]);
        setAttachments([]);
        setSyncConflicts([]);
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

      await clearAllHouseholdIndexedDb();
      setVehicles([]);
      setExpenses([]);
      setTrips([]);
      setTireSets([]);
      setTireEvents([]);
      setMaintenancePlans([]);
      setVehicleIssues([]);
      setChecklistTemplates([]);
      setChecklistRuns([]);
      setAttachments([]);
      setSyncConflicts([]);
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
    setSyncConflicts([]);
    setPendingCount(0);
    setLastSyncedAt(null);
    setSyncError(null);
    pushToast('Disconnected household & cleared local cache. Switched to Demo Mode.', 'info');
  }, [pushToast]);

  // --- Receipt AI Scan & Polymorphic Attachments ---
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

  const getEntityAttachments = useCallback(
    (entityType: AttachmentEntityType, entityId: string): Attachment[] =>
      attachments.filter((a) => a.entityType === entityType && a.entityId === entityId),
    [attachments]
  );

  const uploadAttachment = useCallback(
    async (
      entityType: AttachmentEntityType,
      entityId: string,
      file: File,
      date?: string
    ): Promise<Attachment> => {
      if (entityType === 'issue') {
        const validationErr = validateIssueMediaFile(file);
        if (validationErr) {
          pushToast(validationErr, 'error');
          throw new Error(validationErr);
        }
      }
      const now = new Date().toISOString();
      const id = generateUuid();
      const householdId =
        modeRef.current === 'demo'
          ? DEMO_HOUSEHOLD_ID
          : profileRef.current.householdId || 'pending-household';

      const nextAtt: Attachment = {
        id,
        householdId,
        entityType,
        entityId,
        r2Key: '',
        fileName: file.name || `attachment-${id.slice(0, 6)}`,
        mimeType: file.type || 'application/octet-stream',
        byteSize: file.size,
        hasLocalBlob: true,
        syncStatus: modeRef.current === 'demo' ? 'synced' : 'pending',
        createdAt: now,
      };

      await putPendingAttachmentBlobLocal({
        attachmentId: id,
        entityType,
        entityId,
        fileName: nextAtt.fileName,
        mimeType: nextAtt.mimeType,
        date: date || now.slice(0, 10),
        blob: file,
        createdAt: now,
      });

      if (modeRef.current === 'demo') {
        const nextList = [nextAtt, ...attachmentsRef.current];
        attachmentsRef.current = nextList;
        setAttachments(nextList);
        persistDemoBundle({ attachments: nextList });
        pushToast(`Attached "${nextAtt.fileName}".`);
        return nextAtt;
      }

      await putAttachmentLocal(nextAtt);
      await refreshFromIndexedDb();

      if (isOnlineRef.current && profileRef.current.householdPin) {
        void runSync({ silent: true });
      }
      return nextAtt;
    },
    [persistDemoBundle, pushToast, refreshFromIndexedDb, runSync]
  );

  const deleteAttachment = useCallback(
    async (attachmentId: string) => {
      await deletePendingAttachmentBlobLocal(attachmentId).catch(() => undefined);

      if (modeRef.current === 'demo') {
        const nextList = attachmentsRef.current.filter((a) => a.id !== attachmentId);
        attachmentsRef.current = nextList;
        setAttachments(nextList);
        persistDemoBundle({ attachments: nextList });
        pushToast('Attachment removed.', 'info');
        return;
      }

      await deleteAttachmentLocal(attachmentId);
      await putPendingDeleteLocal('attachment', attachmentId);
      await refreshFromIndexedDb();

      if (isOnlineRef.current && profileRef.current.householdPin) {
        void runSync({ silent: true });
      }
      pushToast('Attachment removed.', 'info');
    },
    [persistDemoBundle, pushToast, refreshFromIndexedDb, runSync]
  );

  const loadAttachmentFile = useCallback(
    async (
      attachment: Attachment
    ): Promise<{ blob: Blob; contentType: string; fileName: string }> => {
      const local = await getPendingAttachmentBlobLocal(attachment.id);
      if (local) {
        return {
          blob: local.blob,
          contentType: local.mimeType || local.blob.type || 'application/octet-stream',
          fileName: local.fileName || attachment.fileName,
        };
      }
      const pin = profileRef.current.householdPin.trim();
      if (!pin) {
        throw new Error('Attachment file is not available locally.');
      }
      const remote = await fetchAttachmentBlobRemote(pin, attachment.id);
      return {
        blob: remote.blob,
        contentType: remote.contentType,
        fileName: attachment.fileName || `attachment-${attachment.id.slice(0, 6)}`,
      };
    },
    []
  );

  const loadReceiptForExpense = useCallback(
    async (
      expense: Expense
    ): Promise<{ blob: Blob; contentType: string; fileName: string }> => {
      const linked = attachmentsRef.current.find(
        (a) => a.entityType === 'expense' && a.entityId === expense.id
      );
      if (linked) {
        return loadAttachmentFile(linked);
      }

      const localBlob = await getReceiptBlobLocal(expense.id);
      if (localBlob) {
        return {
          blob: localBlob.blob,
          contentType: localBlob.mimeType || localBlob.blob.type || 'application/octet-stream',
          fileName: localBlob.fileName || `receipt-${expense.date}`,
        };
      }

      const pin = profileRef.current.householdPin.trim();
      if (!pin) {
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
    [loadAttachmentFile]
  );

  // --- Maintenance Expense -> Plan Auto-Sync helper ---
  const syncMaintenancePlansForExpense = useCallback(
    async (expense: Expense): Promise<MaintenancePlanItem[]> => {
      if (
        expense.type !== 'maintenance' ||
        !expense.maintenancePlanIds ||
        expense.maintenancePlanIds.length === 0
      ) {
        return maintenancePlansRef.current;
      }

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
          updatedAt: now,
          syncStatus: modeRef.current === 'demo' ? 'synced' : 'pending',
        };
        toUpdate.push(updated);
        return updated;
      });

      if (toUpdate.length === 0) return maintenancePlansRef.current;

      if (modeRef.current === 'demo') {
        maintenancePlansRef.current = nextPlans;
        setMaintenancePlans(sortMaintenancePlans(nextPlans));
      } else {
        await putMaintenancePlansBulkLocal(toUpdate);
      }

      return nextPlans;
    },
    []
  );

  // --- Maintenance Expense -> Vehicle Issue Auto-Resolution helper ---
  const resolveVehicleIssuesForExpense = useCallback(
    async (expense: Expense, issueIds?: string[]): Promise<VehicleIssue[]> => {
      if (expense.type !== 'maintenance' || !issueIds || issueIds.length === 0) {
        return vehicleIssuesRef.current;
      }

      const now = new Date().toISOString();
      const targetIds = new Set(issueIds);
      const toUpdate: VehicleIssue[] = [];

      const nextIssues = vehicleIssuesRef.current.map((issue) => {
        if (!targetIds.has(issue.id) || issue.vehicleId !== expense.vehicleId) return issue;
        const updated: VehicleIssue = {
          ...issue,
          status: 'resolved',
          resolvedDate: expense.date || now.slice(0, 10),
          resolvedOdometer:
            expense.odometer > 0 ? Math.round(expense.odometer) : issue.resolvedOdometer,
          resolvedExpenseId: expense.id,
          updatedAt: now,
          syncStatus: modeRef.current === 'demo' ? 'synced' : 'pending',
        };
        toUpdate.push(updated);
        return updated;
      });

      if (toUpdate.length === 0) return vehicleIssuesRef.current;

      const sorted = sortVehicleIssuesDesc(nextIssues);
      if (modeRef.current === 'demo') {
        vehicleIssuesRef.current = sorted;
        setVehicleIssues(sorted);
      } else {
        await putVehicleIssuesBulkLocal(toUpdate);
      }

      return sorted;
    },
    []
  );

  // --- Expense CRUD ---
  const sanitizeExpenseDraft = (draft: ExpenseDraft): ExpenseDraft => {
    const clean: ExpenseDraft = { ...draft };
    if (clean.type !== 'maintenance') {
      delete clean.nextDueOdometer;
      delete clean.nextDueDate;
      delete clean.warrantyExpires;
      delete clean.maintenancePlanIds;
    } else {
      if (
        typeof clean.nextDueOdometer !== 'number' ||
        !Number.isFinite(clean.nextDueOdometer) ||
        clean.nextDueOdometer < 1
      ) {
        delete clean.nextDueOdometer;
      } else {
        clean.nextDueOdometer = Math.round(clean.nextDueOdometer);
      }
      if (!clean.nextDueDate?.trim()) delete clean.nextDueDate;
      if (!clean.warrantyExpires?.trim()) delete clean.warrantyExpires;
      if (clean.maintenancePlanIds && clean.maintenancePlanIds.length === 0) {
        delete clean.maintenancePlanIds;
      }
    }

    if (clean.type !== 'fuel') {
      delete clean.litres;
      delete clean.pricePerLitre;
      delete clean.pumpDiscountPerLitre;
      delete clean.originalVolume;
      delete clean.originalVolumeUnit;
      delete clean.fuelGrade;
      delete clean.isFullTank;
      delete clean.missedFillUp;
      delete clean.towing;
      delete clean.isOffRoad;
      delete clean.trailerId;
    } else {
      if (!clean.towing) {
        delete clean.trailerId;
      }
      if (
        typeof clean.pumpDiscountPerLitre !== 'number' ||
        !Number.isFinite(clean.pumpDiscountPerLitre) ||
        clean.pumpDiscountPerLitre <= 0
      ) {
        clean.pumpDiscountPerLitre = 0;
      }
      if (!clean.originalVolumeUnit) {
        clean.originalVolumeUnit = 'L';
      }
    }

    if (clean.currency === 'CAD') {
      delete clean.originalTotalCost;
      delete clean.exchangeRateToCad;
    }

    return clean;
  };

  const addExpense = useCallback(
    async (
      draft: ExpenseDraft,
      receiptFiles?: File | File[] | null,
      resolvedIssueIds?: string[]
    ): Promise<string> => {
      const now = new Date().toISOString();
      const id = generateUuid();
      const cleanDraft = sanitizeExpenseDraft(draft);
      const files = normalizeFilesArg(receiptFiles);

      if (modeRef.current === 'demo') {
        const next: Expense = {
          ...cleanDraft,
          id,
          householdId: DEMO_HOUSEHOLD_ID,
          submittedBy: cleanDraft.submittedBy || driverDisplayName,
          hasLocalReceipt: files.length > 0,
          receiptMimeType: files[0]?.type || cleanDraft.receiptMimeType,
          version: 1,
          syncStatus: 'synced',
          createdAt: now,
          updatedAt: now,
        };

        const newAttachments: Attachment[] = [];
        for (const f of files) {
          const attId = generateUuid();
          const att: Attachment = {
            id: attId,
            householdId: DEMO_HOUSEHOLD_ID,
            entityType: 'expense',
            entityId: id,
            r2Key: '',
            fileName: f.name || `receipt-${cleanDraft.date}`,
            mimeType: f.type || 'application/octet-stream',
            byteSize: f.size,
            hasLocalBlob: true,
            syncStatus: 'synced',
            createdAt: now,
          };
          await putPendingAttachmentBlobLocal({
            attachmentId: attId,
            entityType: 'expense',
            entityId: id,
            fileName: att.fileName,
            mimeType: att.mimeType,
            date: cleanDraft.date,
            blob: f,
            createdAt: now,
          });
          newAttachments.push(att);
        }

        const nextPlans = await syncMaintenancePlansForExpense(next);
        const nextIssues = await resolveVehicleIssuesForExpense(next, resolvedIssueIds);
        const nextExpenses = sortExpensesDesc([next, ...expensesRef.current]);
        const nextAttachments = [...newAttachments, ...attachmentsRef.current];
        expensesRef.current = nextExpenses;
        attachmentsRef.current = nextAttachments;
        setExpenses(nextExpenses);
        setAttachments(nextAttachments);
        persistDemoBundle({
          expenses: nextExpenses,
          maintenancePlans: nextPlans,
          vehicleIssues: nextIssues,
          attachments: nextAttachments,
        });
        const resolvedCount = resolvedIssueIds?.length || 0;
        pushToast(
          resolvedCount > 0
            ? `Repair saved & ${resolvedCount} issue${resolvedCount === 1 ? '' : 's'} marked resolved.`
            : files.length > 0
            ? `Expense & ${files.length} attachment${files.length === 1 ? '' : 's'} saved locally.`
            : 'Expense saved locally.'
        );
        return id;
      }

      const next: Expense = {
        ...cleanDraft,
        id,
        householdId: profileRef.current.householdId || 'pending-household',
        submittedBy: cleanDraft.submittedBy || driverDisplayName,
        hasLocalReceipt: files.length > 0,
        receiptMimeType: files[0]?.type || cleanDraft.receiptMimeType,
        version: 1,
        syncStatus: 'pending',
        createdAt: now,
        updatedAt: now,
      };

      await putExpenseLocal(next);
      await syncMaintenancePlansForExpense(next);
      await resolveVehicleIssuesForExpense(next, resolvedIssueIds);

      for (const f of files) {
        const attId = generateUuid();
        const att: Attachment = {
          id: attId,
          householdId: next.householdId,
          entityType: 'expense',
          entityId: id,
          r2Key: '',
          fileName: f.name || `receipt-${cleanDraft.date}`,
          mimeType: f.type || 'application/octet-stream',
          byteSize: f.size,
          hasLocalBlob: true,
          syncStatus: 'pending',
          createdAt: now,
        };
        await putAttachmentLocal(att);
        await putPendingAttachmentBlobLocal({
          attachmentId: attId,
          entityType: 'expense',
          entityId: id,
          fileName: att.fileName,
          mimeType: att.mimeType,
          date: cleanDraft.date,
          blob: f,
          createdAt: now,
        });
      }

      await refreshFromIndexedDb();

      const resolvedCount = resolvedIssueIds?.length || 0;
      if (isOnlineRef.current && profileRef.current.householdPin) {
        pushToast(
          resolvedCount > 0
            ? `Repair saved & ${resolvedCount} issue${resolvedCount === 1 ? '' : 's'} resolved — syncing…`
            : files.length > 0
            ? 'Saved — uploading attachments & syncing…'
            : 'Saved — syncing…'
        );
        void runSync({ silent: true });
      } else {
        pushToast(
          resolvedCount > 0
            ? `Repair saved & ${resolvedCount} issue${resolvedCount === 1 ? '' : 's'} resolved offline — queued for sync.`
            : 'Saved offline — queued in IndexedDB for sync.',
          'info'
        );
      }
      return id;
    },
    [
      driverDisplayName,
      persistDemoBundle,
      pushToast,
      refreshFromIndexedDb,
      resolveVehicleIssuesForExpense,
      runSync,
      syncMaintenancePlansForExpense,
    ]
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
          ...sanitizeExpenseDraft(d),
          id: generateUuid(),
          householdId: DEMO_HOUSEHOLD_ID,
          submittedBy: d.submittedBy || driverDisplayName,
          version: 1,
          syncStatus: 'synced',
          createdAt: now,
          updatedAt: now,
        }));
        onProgress?.(created.length, created.length);
        const merged = sortExpensesDesc([...created, ...expensesRef.current]);
        expensesRef.current = merged;
        setExpenses(merged);
        persistDemoBundle({ expenses: merged });
        pushToast(`Imported ${created.length} entries locally.`);
        return created.length;
      }

      const created: Expense[] = drafts.map((d) => ({
        ...sanitizeExpenseDraft(d),
        id: generateUuid(),
        householdId: profileRef.current.householdId || 'pending-household',
        submittedBy: d.submittedBy || driverDisplayName,
        version: 1,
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
          const res = await upsertExpensesRemote(pin, chunk);
          const syncedSet = new Set(res.syncedIds);
          await putExpensesBulkLocal(
            chunk
              .filter((e) => syncedSet.has(e.id))
              .map((e) => ({
                ...e,
                version: res.updatedVersions[e.id] ?? 1,
                syncStatus: 'synced' as const,
              }))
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
    [driverDisplayName, persistDemoBundle, pushToast, refreshFromIndexedDb]
  );

  const editExpense = useCallback(
    async (
      expenseId: string,
      draft: ExpenseDraft,
      receiptFiles?: File | File[] | null,
      resolvedIssueIds?: string[]
    ) => {
      const now = new Date().toISOString();
      const cleanDraft = sanitizeExpenseDraft(draft);
      const files = normalizeFilesArg(receiptFiles);

      const applyEditedExpense = (base: Expense): Expense => {
        const next: Expense = {
          ...base,
          ...cleanDraft,
          hasLocalReceipt: files.length > 0 ? true : base.hasLocalReceipt,
          receiptKey: base.receiptKey,
          receiptMimeType: files[0]?.type || cleanDraft.receiptMimeType || base.receiptMimeType,
          updatedAt: now,
        };
        if (!cleanDraft.tripId || (cleanDraft.type !== 'fuel' && cleanDraft.type !== 'operating')) {
          delete next.tripId;
        }
        if (cleanDraft.type !== 'maintenance') {
          delete next.nextDueOdometer;
          delete next.nextDueDate;
          delete next.warrantyExpires;
          delete next.maintenancePlanIds;
        } else {
          if (cleanDraft.nextDueOdometer === undefined) delete next.nextDueOdometer;
          if (!cleanDraft.nextDueDate) delete next.nextDueDate;
          if (!cleanDraft.warrantyExpires) delete next.warrantyExpires;
          if (!cleanDraft.maintenancePlanIds || cleanDraft.maintenancePlanIds.length === 0) {
            delete next.maintenancePlanIds;
          }
        }
        if (cleanDraft.type !== 'fuel') {
          delete next.litres;
          delete next.pricePerLitre;
          delete next.pumpDiscountPerLitre;
          delete next.originalVolume;
          delete next.originalVolumeUnit;
          delete next.fuelGrade;
          delete next.isFullTank;
          delete next.missedFillUp;
          delete next.towing;
          delete next.isOffRoad;
          delete next.trailerId;
        } else if (!cleanDraft.towing) {
          delete next.trailerId;
        }
        if (cleanDraft.currency === 'CAD') {
          delete next.originalTotalCost;
          delete next.exchangeRateToCad;
        }
        if (cleanDraft.latitude === undefined) {
          delete next.latitude;
        }
        if (cleanDraft.longitude === undefined) {
          delete next.longitude;
        }
        return next;
      };

      const existing = expensesRef.current.find((e) => e.id === expenseId);
      if (!existing) return;

      const updatedExpense: Expense = {
        ...applyEditedExpense(existing),
        syncStatus: modeRef.current === 'demo' ? 'synced' : 'pending',
      };

      if (modeRef.current === 'demo') {
        const newAttachments: Attachment[] = [];
        for (const f of files) {
          const attId = generateUuid();
          const att: Attachment = {
            id: attId,
            householdId: DEMO_HOUSEHOLD_ID,
            entityType: 'expense',
            entityId: expenseId,
            r2Key: '',
            fileName: f.name || `receipt-${cleanDraft.date}`,
            mimeType: f.type || 'application/octet-stream',
            byteSize: f.size,
            hasLocalBlob: true,
            syncStatus: 'synced',
            createdAt: now,
          };
          await putPendingAttachmentBlobLocal({
            attachmentId: attId,
            entityType: 'expense',
            entityId: expenseId,
            fileName: att.fileName,
            mimeType: att.mimeType,
            date: cleanDraft.date,
            blob: f,
            createdAt: now,
          });
          newAttachments.push(att);
        }

        const nextPlans = await syncMaintenancePlansForExpense(updatedExpense);
        const nextIssues = await resolveVehicleIssuesForExpense(updatedExpense, resolvedIssueIds);
        const nextExpenses = sortExpensesDesc(
          expensesRef.current.map((e) => (e.id === expenseId ? updatedExpense : e))
        );
        const nextAttachments = [...newAttachments, ...attachmentsRef.current];
        expensesRef.current = nextExpenses;
        attachmentsRef.current = nextAttachments;
        setExpenses(nextExpenses);
        setAttachments(nextAttachments);
        persistDemoBundle({
          expenses: nextExpenses,
          maintenancePlans: nextPlans,
          vehicleIssues: nextIssues,
          attachments: nextAttachments,
        });
        pushToast('Expense updated.');
        return;
      }

      await putExpenseLocal(updatedExpense);
      await syncMaintenancePlansForExpense(updatedExpense);
      await resolveVehicleIssuesForExpense(updatedExpense, resolvedIssueIds);

      for (const f of files) {
        const attId = generateUuid();
        const att: Attachment = {
          id: attId,
          householdId: updatedExpense.householdId,
          entityType: 'expense',
          entityId: expenseId,
          r2Key: '',
          fileName: f.name || `receipt-${cleanDraft.date}`,
          mimeType: f.type || 'application/octet-stream',
          byteSize: f.size,
          hasLocalBlob: true,
          syncStatus: 'pending',
          createdAt: now,
        };
        await putAttachmentLocal(att);
        await putPendingAttachmentBlobLocal({
          attachmentId: attId,
          entityType: 'expense',
          entityId: expenseId,
          fileName: att.fileName,
          mimeType: att.mimeType,
          date: cleanDraft.date,
          blob: f,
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
    [
      persistDemoBundle,
      pushToast,
      refreshFromIndexedDb,
      resolveVehicleIssuesForExpense,
      runSync,
      syncMaintenancePlansForExpense,
    ]
  );

  const removeExpense = useCallback(
    async (expenseId: string) => {
      const linkedAtts = attachmentsRef.current.filter(
        (a) => a.entityType === 'expense' && a.entityId === expenseId
      );

      if (modeRef.current === 'demo') {
        await deleteReceiptBlobLocal(expenseId).catch(() => undefined);
        for (const a of linkedAtts) {
          await deletePendingAttachmentBlobLocal(a.id).catch(() => undefined);
        }
        const nextExpenses = expensesRef.current.filter((e) => e.id !== expenseId);
        const nextIssues = vehicleIssuesRef.current.map((issue) =>
          issue.resolvedExpenseId === expenseId ? { ...issue, resolvedExpenseId: undefined } : issue
        );
        const nextAttachments = attachmentsRef.current.filter(
          (a) => !(a.entityType === 'expense' && a.entityId === expenseId)
        );
        expensesRef.current = nextExpenses;
        vehicleIssuesRef.current = nextIssues;
        attachmentsRef.current = nextAttachments;
        setExpenses(nextExpenses);
        setVehicleIssues(nextIssues);
        setAttachments(nextAttachments);
        persistDemoBundle({
          expenses: nextExpenses,
          vehicleIssues: nextIssues,
          attachments: nextAttachments,
        });
        pushToast('Expense deleted.', 'info');
        return;
      }

      for (const a of linkedAtts) {
        await deleteAttachmentLocal(a.id);
      }
      await clearExpenseReferencesLocal(expenseId);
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
    [persistDemoBundle, pushToast, refreshFromIndexedDb, runSync]
  );

  // --- Vehicle & Trailer CRUD ---
  const normalizeTrailerType = (
    vehicleType: 'vehicle' | 'trailer' | undefined,
    raw?: string
  ): Vehicle['trailerType'] => {
    if (vehicleType !== 'trailer') return undefined;
    if (
      raw === 'travel' ||
      raw === 'utility' ||
      raw === 'flatbed' ||
      raw === 'boat' ||
      raw === 'cargo' ||
      raw === 'other'
    ) {
      return raw;
    }
    return 'travel';
  };

  const addVehicle = useCallback(
    async (draft: VehicleDraft): Promise<string> => {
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

      if (modeRef.current === 'demo') {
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
        persistDemoBundle({ vehicles: updated });
        pushToast(`Added ${draft.name}.`);
        return id;
      }

      const next: Vehicle = {
        ...normalizedDraft,
        id,
        householdId: profileRef.current.householdId || 'pending-household',
        version: 1,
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
      return id;
    },
    [persistDemoBundle, pushToast, refreshFromIndexedDb, runSync]
  );

  const editVehicle = useCallback(
    async (vehicleId: string, draft: Partial<VehicleDraft>) => {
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

      if (modeRef.current === 'demo') {
        const updated = vehiclesRef.current.map((v) =>
          v.id === vehicleId ? applyVehicleUpdate(v) : v
        );
        vehiclesRef.current = updated;
        setVehicles(updated);
        persistDemoBundle({ vehicles: updated });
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
      await refreshFromIndexedDb();

      if (isOnlineRef.current && profileRef.current.householdPin) {
        pushToast('Fleet asset updated — syncing…');
        void runSync({ silent: true });
      } else {
        pushToast('Fleet asset updated offline — queued for sync.', 'info');
      }
    },
    [persistDemoBundle, pushToast, refreshFromIndexedDb, runSync]
  );

  const removeVehicle = useCallback(
    async (vehicleId: string) => {
      const target = vehiclesRef.current.find((v) => v.id === vehicleId);
      const isTrailer = target?.vehicleType === 'trailer';
      const removedIssueIds = new Set(
        vehicleIssuesRef.current.filter((i) => i.vehicleId === vehicleId).map((i) => i.id)
      );
      const linkedAtts = attachmentsRef.current.filter(
        (a) =>
          (a.entityType === 'vehicle' && a.entityId === vehicleId) ||
          (a.entityType === 'issue' && removedIssueIds.has(a.entityId))
      );

      if (modeRef.current === 'demo') {
        for (const a of linkedAtts) {
          await deletePendingAttachmentBlobLocal(a.id).catch(() => undefined);
        }
        const nextVehicles = vehiclesRef.current.filter((v) => v.id !== vehicleId);
        const nextIssues = vehicleIssuesRef.current.filter((i) => i.vehicleId !== vehicleId);
        const nextChecklistRuns = checklistRunsRef.current.filter((r) => r.vehicleId !== vehicleId);
        const nextChecklistTemplates = checklistTemplatesRef.current.map((t) =>
          t.vehicleId === vehicleId ? { ...t, vehicleId: undefined } : t
        );
        const nextAttachments = attachmentsRef.current.filter(
          (a) =>
            !(a.entityType === 'vehicle' && a.entityId === vehicleId) &&
            !(a.entityType === 'issue' && removedIssueIds.has(a.entityId))
        );
        let nextTrips = tripsRef.current;
        let nextExpenses = expensesRef.current;
        if (isTrailer) {
          nextTrips = tripsRef.current.map((t) =>
            t.trailerId === vehicleId ? { ...t, trailerId: undefined } : t
          );
          nextExpenses = expensesRef.current.map((e) =>
            e.trailerId === vehicleId ? { ...e, trailerId: undefined } : e
          );
        }
        vehiclesRef.current = nextVehicles;
        tripsRef.current = nextTrips;
        expensesRef.current = nextExpenses;
        vehicleIssuesRef.current = nextIssues;
        checklistTemplatesRef.current = nextChecklistTemplates;
        checklistRunsRef.current = nextChecklistRuns;
        attachmentsRef.current = nextAttachments;
        setVehicles(nextVehicles);
        setTrips(nextTrips);
        setExpenses(nextExpenses);
        setVehicleIssues(nextIssues);
        setChecklistTemplates(nextChecklistTemplates);
        setChecklistRuns(nextChecklistRuns);
        setAttachments(nextAttachments);
        persistDemoBundle({
          vehicles: nextVehicles,
          trips: nextTrips,
          expenses: nextExpenses,
          vehicleIssues: nextIssues,
          checklistTemplates: nextChecklistTemplates,
          checklistRuns: nextChecklistRuns,
          attachments: nextAttachments,
        });
        pushToast(isTrailer ? 'Trailer removed.' : 'Vehicle removed.', 'info');
        return;
      }

      if (isTrailer) {
        await clearTrailerReferencesLocal(vehicleId);
      }
      await deleteVehicleIssuesForVehicleLocal(vehicleId);
      await deleteChecklistRunsForVehicleLocal(vehicleId);
      await unbindChecklistTemplatesForVehicleLocal(vehicleId);
      for (const a of linkedAtts) {
        await deleteAttachmentLocal(a.id);
      }
      await deleteVehicleLocal(vehicleId);
      await putPendingDeleteLocal('vehicle', vehicleId);
      await refreshFromIndexedDb();

      if (isOnlineRef.current && profileRef.current.householdPin) {
        pushToast(isTrailer ? 'Trailer removed.' : 'Vehicle removed.', 'info');
        void runSync({ silent: true });
      } else {
        pushToast('Removed locally — queued for sync.', 'info');
      }
    },
    [persistDemoBundle, pushToast, refreshFromIndexedDb, runSync]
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
          version: 1,
          syncStatus: 'synced',
          createdAt: now,
          updatedAt: now,
        };
        const updated = sortTripsDesc([next, ...tripsRef.current]);
        tripsRef.current = updated;
        setTrips(updated);
        persistDemoBundle({ trips: updated });
        pushToast(`Created trip "${draft.name}".`);
        return id;
      }

      const next: Trip = {
        ...draft,
        id,
        householdId: profileRef.current.householdId || 'pending-household',
        version: 1,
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
    [persistDemoBundle, pushToast, refreshFromIndexedDb, runSync]
  );

  const editTrip = useCallback(
    async (tripId: string, draft: Partial<TripDraft>) => {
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
        if ('trailerId' in draft && !draft.trailerId) {
          delete merged.trailerId;
        }
        if ('waypointsJson' in draft && !draft.waypointsJson) {
          delete merged.waypointsJson;
        }
        return merged;
      };

      if (modeRef.current === 'demo') {
        const updated = sortTripsDesc(
          tripsRef.current.map((t) => (t.id === tripId ? mergeTrip(t, 'synced') : t))
        );
        tripsRef.current = updated;
        setTrips(updated);
        persistDemoBundle({ trips: updated });
        pushToast('Trip updated.');
        return;
      }

      const existing = tripsRef.current.find((t) => t.id === tripId);
      if (!existing) return;

      await putTripLocal(mergeTrip(existing, 'pending'));
      await refreshFromIndexedDb();

      if (isOnlineRef.current && profileRef.current.householdPin) {
        pushToast('Trip updated — syncing…');
        void runSync({ silent: true });
      } else {
        pushToast('Trip updated offline — queued for sync.', 'info');
      }
    },
    [persistDemoBundle, pushToast, refreshFromIndexedDb, runSync]
  );

  const removeTrip = useCallback(
    async (tripId: string) => {
      const linkedAtts = attachmentsRef.current.filter(
        (a) => a.entityType === 'trip' && a.entityId === tripId
      );

      if (modeRef.current === 'demo') {
        for (const a of linkedAtts) {
          await deletePendingAttachmentBlobLocal(a.id).catch(() => undefined);
        }
        const nextTrips = tripsRef.current.filter((t) => t.id !== tripId);
        const nextExpenses = expensesRef.current.map((e) => {
          if (e.tripId !== tripId) return e;
          const copy = { ...e };
          delete copy.tripId;
          return copy;
        });
        const nextIssues = vehicleIssuesRef.current.map((issue) => {
          if (issue.tripId !== tripId) return issue;
          const copy = { ...issue };
          delete copy.tripId;
          return copy;
        });
        const nextAttachments = attachmentsRef.current.filter(
          (a) => !(a.entityType === 'trip' && a.entityId === tripId)
        );
        tripsRef.current = nextTrips;
        expensesRef.current = nextExpenses;
        vehicleIssuesRef.current = nextIssues;
        attachmentsRef.current = nextAttachments;
        setTrips(nextTrips);
        setExpenses(nextExpenses);
        setVehicleIssues(nextIssues);
        setAttachments(nextAttachments);
        persistDemoBundle({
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
      await refreshFromIndexedDb();

      if (isOnlineRef.current && profileRef.current.householdPin) {
        pushToast('Trip deleted. Linked expenses kept in ledger.', 'info');
        void runSync({ silent: true });
      } else {
        pushToast('Trip deleted offline — queued for sync.', 'info');
      }
    },
    [persistDemoBundle, pushToast, refreshFromIndexedDb, runSync]
  );

  const assignExpensesToTrip = useCallback(
    async (expenseIds: string[], tripId: string): Promise<number> => {
      if (expenseIds.length === 0) return 0;
      const now = new Date().toISOString();
      const idSet = new Set(expenseIds);

      if (modeRef.current === 'demo') {
        const updated = expensesRef.current.map((e) =>
          idSet.has(e.id) ? { ...e, tripId, updatedAt: now } : e
        );
        expensesRef.current = updated;
        setExpenses(updated);
        persistDemoBundle({ expenses: updated });
        pushToast(
          `Assigned ${expenseIds.length} record${expenseIds.length === 1 ? '' : 's'} to trip.`
        );
        return expenseIds.length;
      }

      const targets = expensesRef.current.filter((e) => idSet.has(e.id));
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
    [persistDemoBundle, pushToast, refreshFromIndexedDb, runSync]
  );

  const unassignExpenseFromTrip = useCallback(
    async (expenseId: string) => {
      const now = new Date().toISOString();

      if (modeRef.current === 'demo') {
        const updated = expensesRef.current.map((e) => {
          if (e.id !== expenseId) return e;
          const copy: Expense = { ...e, updatedAt: now };
          delete copy.tripId;
          return copy;
        });
        expensesRef.current = updated;
        setExpenses(updated);
        persistDemoBundle({ expenses: updated });
        pushToast('Removed stop from trip.', 'info');
        return;
      }

      const target = expensesRef.current.find((e) => e.id === expenseId);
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
    [persistDemoBundle, pushToast, refreshFromIndexedDb, runSync]
  );

  // --- Seasonal Tire Sets & Changeover / Rotation Events CRUD ---
  const addTireSet = useCallback(
    async (draft: TireSetDraft): Promise<string> => {
      const now = new Date().toISOString();
      const id = generateUuid();

      if (modeRef.current === 'demo') {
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
        persistDemoBundle({ tireSets: updated });
        pushToast(`Added tire set "${draft.name}".`);
        return id;
      }

      const next: TireSet = {
        ...draft,
        id,
        householdId: profileRef.current.householdId || 'pending-household',
        version: 1,
        syncStatus: 'pending',
        createdAt: now,
        updatedAt: now,
      };
      await putTireSetLocal(next);
      await refreshFromIndexedDb();

      if (isOnlineRef.current && profileRef.current.householdPin) {
        pushToast(`Added tire set "${draft.name}" — syncing…`);
        void runSync({ silent: true });
      } else {
        pushToast(`Added tire set "${draft.name}" offline — queued for sync.`, 'info');
      }
      return id;
    },
    [persistDemoBundle, pushToast, refreshFromIndexedDb, runSync]
  );

  const editTireSet = useCallback(
    async (tireSetId: string, draft: Partial<TireSetDraft>) => {
      const now = new Date().toISOString();
      const existing = tireSetsRef.current.find((s) => s.id === tireSetId);
      if (!existing) return;

      const updatedSet: TireSet = {
        ...existing,
        ...draft,
        syncStatus: modeRef.current === 'demo' ? 'synced' : 'pending',
        updatedAt: now,
      };

      // If user edited installedDate / installedTime / installedOdometer, sync latest mount event too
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
              typeof updatedSet.installedOdometer === 'number' && updatedSet.installedOdometer >= 0
                ? Math.round(updatedSet.installedOdometer)
                : latestMount.odometer,
            syncStatus: modeRef.current === 'demo' ? 'synced' : 'pending',
            updatedAt: now,
          };
        }
      }

      if (modeRef.current === 'demo') {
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
        persistDemoBundle({ tireSets: nextSets, tireEvents: nextEvents });
        pushToast('Tire set updated.');
        return;
      }

      await putTireSetLocal(updatedSet);
      if (updatedMountEvent) {
        await putTireEventLocal(updatedMountEvent);
      }
      await refreshFromIndexedDb();

      if (isOnlineRef.current && profileRef.current.householdPin) {
        pushToast('Tire set updated — syncing…');
        void runSync({ silent: true });
      } else {
        pushToast('Tire set updated offline — queued for sync.', 'info');
      }
    },
    [persistDemoBundle, pushToast, refreshFromIndexedDb, runSync]
  );

  const removeTireSet = useCallback(
    async (tireSetId: string) => {
      const linkedAtts = attachmentsRef.current.filter(
        (a) => a.entityType === 'tire_set' && a.entityId === tireSetId
      );

      if (modeRef.current === 'demo') {
        for (const a of linkedAtts) {
          await deletePendingAttachmentBlobLocal(a.id).catch(() => undefined);
        }
        const nextSets = tireSetsRef.current.filter((s) => s.id !== tireSetId);
        const nextEvents = tireEventsRef.current.filter((ev) => ev.tireSetId !== tireSetId);
        const nextAttachments = attachmentsRef.current.filter(
          (a) => !(a.entityType === 'tire_set' && a.entityId === tireSetId)
        );
        tireSetsRef.current = nextSets;
        tireEventsRef.current = nextEvents;
        attachmentsRef.current = nextAttachments;
        setTireSets(nextSets);
        setTireEvents(nextEvents);
        setAttachments(nextAttachments);
        persistDemoBundle({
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
      await refreshFromIndexedDb();

      if (isOnlineRef.current && profileRef.current.householdPin) {
        pushToast('Tire set removed.', 'info');
        void runSync({ silent: true });
      } else {
        pushToast('Tire set removed offline — queued for sync.', 'info');
      }
    },
    [persistDemoBundle, pushToast, refreshFromIndexedDb, runSync]
  );

  const addTireEvent = useCallback(
    async (
      draft: TireEventDraft,
      options?: { updateSetStatus?: TireSet['status'] }
    ): Promise<string> => {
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

      if (modeRef.current === 'demo') {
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
        persistDemoBundle({ tireSets: updatedSets, tireEvents: updatedEvents });
        pushToast('Tire event logged.');
        return id;
      }

      const nextEvent: TireEvent = {
        ...draft,
        id,
        householdId: profileRef.current.householdId || 'pending-household',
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

      await refreshFromIndexedDb();

      if (isOnlineRef.current && profileRef.current.householdPin) {
        pushToast('Tire event logged — syncing…');
        void runSync({ silent: true });
      } else {
        pushToast('Tire event saved offline — queued for sync.', 'info');
      }
      return id;
    },
    [driverDisplayName, persistDemoBundle, pushToast, refreshFromIndexedDb, runSync]
  );

  const removeTireEvent = useCallback(
    async (eventId: string) => {
      if (modeRef.current === 'demo') {
        const nextEvents = tireEventsRef.current.filter((ev) => ev.id !== eventId);
        tireEventsRef.current = nextEvents;
        setTireEvents(nextEvents);
        persistDemoBundle({ tireEvents: nextEvents });
        pushToast('Tire log entry deleted.', 'info');
        return;
      }

      await deleteTireEventLocal(eventId);
      await putPendingDeleteLocal('tireEvent', eventId);
      await refreshFromIndexedDb();

      if (isOnlineRef.current && profileRef.current.householdPin) {
        pushToast('Tire log entry deleted.', 'info');
        void runSync({ silent: true });
      } else {
        pushToast('Tire log entry deleted offline — queued for sync.', 'info');
      }
    },
    [persistDemoBundle, pushToast, refreshFromIndexedDb, runSync]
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
      const now = new Date().toISOString();
      const baseTime = input.time?.trim() || undefined;
      const eventsToCreate: TireEvent[] = [];
      const setsToUpdate: TireSet[] = [];
      const householdId =
        modeRef.current === 'demo'
          ? DEMO_HOUSEHOLD_ID
          : profileRef.current.householdId || 'pending-household';
      const syncStatus = modeRef.current === 'demo' ? ('synced' as const) : ('pending' as const);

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

      if (modeRef.current === 'demo') {
        const updatedMap = new Map(setsToUpdate.map((s) => [s.id, s]));
        const nextSets = tireSetsRef.current.map((s) => updatedMap.get(s.id) ?? s);
        const nextEvents = sortTireEventsDesc([...eventsToCreate, ...tireEventsRef.current]);
        tireSetsRef.current = nextSets;
        tireEventsRef.current = nextEvents;
        setTireSets(nextSets);
        setTireEvents(nextEvents);
        persistDemoBundle({ tireSets: nextSets, tireEvents: nextEvents });
        pushToast('Seasonal tire changeover recorded.');
        return;
      }

      if (setsToUpdate.length > 0) await putTireSetsBulkLocal(setsToUpdate);
      if (eventsToCreate.length > 0) await putTireEventsBulkLocal(eventsToCreate);
      await refreshFromIndexedDb();

      if (isOnlineRef.current && profileRef.current.householdPin) {
        pushToast('Seasonal tire swap recorded — syncing…');
        void runSync({ silent: true });
      } else {
        pushToast('Seasonal tire swap saved offline — queued for sync.', 'info');
      }
    },
    [driverDisplayName, persistDemoBundle, pushToast, refreshFromIndexedDb, runSync]
  );

  // --- Manufacturer Maintenance Plans CRUD ---
  const addMaintenancePlanItem = useCallback(
    async (draft: MaintenancePlanItemDraft): Promise<string> => {
      const now = new Date().toISOString();
      const id = generateUuid();

      const normalizedTriggerMode = resolveMaintenanceTriggerMode(draft);
      if (modeRef.current === 'demo') {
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
        persistDemoBundle({ maintenancePlans: nextPlans });
        pushToast(`Added "${draft.title}" to maintenance plan.`);
        return id;
      }

      const nextItem: MaintenancePlanItem = {
        ...draft,
        triggerMode: normalizedTriggerMode,
        id,
        householdId: profileRef.current.householdId || 'pending-household',
        version: 1,
        syncStatus: 'pending',
        createdAt: now,
        updatedAt: now,
      };
      await putMaintenancePlanLocal(nextItem);
      await refreshFromIndexedDb();

      if (isOnlineRef.current && profileRef.current.householdPin) {
        pushToast(`Added "${draft.title}" — syncing…`);
        void runSync({ silent: true });
      } else {
        pushToast(`Added "${draft.title}" offline — queued for sync.`, 'info');
      }
      return id;
    },
    [persistDemoBundle, pushToast, refreshFromIndexedDb, runSync]
  );

  const editMaintenancePlanItem = useCallback(
    async (itemId: string, draft: Partial<MaintenancePlanItemDraft>) => {
      const now = new Date().toISOString();
      const existing = maintenancePlansRef.current.find((p) => p.id === itemId);
      if (!existing) return;

      const merged: MaintenancePlanItem = {
        ...existing,
        ...draft,
        updatedAt: now,
        syncStatus: modeRef.current === 'demo' ? 'synced' : 'pending',
      };
      const updated: MaintenancePlanItem = {
        ...merged,
        triggerMode: resolveMaintenanceTriggerMode(merged),
      };

      if (modeRef.current === 'demo') {
        const nextPlans = sortMaintenancePlans(
          maintenancePlansRef.current.map((p) => (p.id === itemId ? updated : p))
        );
        maintenancePlansRef.current = nextPlans;
        setMaintenancePlans(nextPlans);
        persistDemoBundle({ maintenancePlans: nextPlans });
        pushToast('Maintenance plan item updated.');
        return;
      }

      await putMaintenancePlanLocal(updated);
      await refreshFromIndexedDb();

      if (isOnlineRef.current && profileRef.current.householdPin) {
        pushToast('Maintenance plan item updated.');
        void runSync({ silent: true });
      } else {
        pushToast('Plan update saved offline — queued for sync.', 'info');
      }
    },
    [persistDemoBundle, pushToast, refreshFromIndexedDb, runSync]
  );

  const removeMaintenancePlanItem = useCallback(
    async (itemId: string) => {
      if (modeRef.current === 'demo') {
        const nextPlans = maintenancePlansRef.current.filter((p) => p.id !== itemId);
        maintenancePlansRef.current = nextPlans;
        setMaintenancePlans(nextPlans);
        persistDemoBundle({ maintenancePlans: nextPlans });
        pushToast('Maintenance item removed.', 'info');
        return;
      }

      await deleteMaintenancePlanLocal(itemId);
      await putPendingDeleteLocal('maintenancePlan', itemId);
      await refreshFromIndexedDb();

      if (isOnlineRef.current && profileRef.current.householdPin) {
        pushToast('Maintenance item removed.', 'info');
        void runSync({ silent: true });
      } else {
        pushToast('Maintenance item removed offline — queued for sync.', 'info');
      }
    },
    [persistDemoBundle, pushToast, refreshFromIndexedDb, runSync]
  );

  const applyMaintenancePreset = useCallback(
    async (
      vehicleId: string,
      preset: MaintenancePlanPreset,
      options?: { replaceExisting?: boolean; preserveCustomItems?: boolean }
    ): Promise<number> => {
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
        modeRef.current === 'demo'
          ? DEMO_HOUSEHOLD_ID
          : profileRef.current.householdId || 'pending-household';
      const syncStatus = modeRef.current === 'demo' ? ('synced' as const) : ('pending' as const);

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

      if (modeRef.current === 'demo') {
        const remaining = maintenancePlansRef.current.filter((p) => !toRemoveIds.has(p.id));
        const nextPlans = sortMaintenancePlans([...remaining, ...created]);
        maintenancePlansRef.current = nextPlans;
        setMaintenancePlans(nextPlans);
        persistDemoBundle({ maintenancePlans: nextPlans });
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
      await refreshFromIndexedDb();

      if (isOnlineRef.current && profileRef.current.householdPin) {
        pushToast(`Applied ${preset.name} — syncing…`);
        void runSync({ silent: true });
      } else {
        pushToast(`Applied ${preset.name} offline — queued for sync.`, 'info');
      }
      return created.length;
    },
    [persistDemoBundle, pushToast, refreshFromIndexedDb, runSync]
  );

  // --- Vehicle & Trailer Issues / Snag Tracking CRUD ---
  const addVehicleIssue = useCallback(
    async (draft: VehicleIssueDraft, mediaFiles?: File | File[] | null): Promise<string> => {
      const files = normalizeFilesArg(mediaFiles);
      for (const f of files) {
        const err = validateIssueMediaFile(f);
        if (err) {
          pushToast(err, 'error');
          throw new Error(err);
        }
      }

      const now = new Date().toISOString();
      const id = generateUuid();
      const isResolved = draft.status === 'resolved';
      const cleaned: VehicleIssueDraft = {
        ...draft,
        title: draft.title.trim(),
        symptoms: (draft.symptoms || '').trim(),
        troubleshootingNotes: (draft.troubleshootingNotes || '').trim(),
        reportedBy: (draft.reportedBy || driverDisplayName).trim() || driverDisplayName,
        reportedDate: draft.reportedDate || now.slice(0, 10),
        reportedOdometer:
          typeof draft.reportedOdometer === 'number' &&
          Number.isFinite(draft.reportedOdometer) &&
          draft.reportedOdometer >= 0
            ? Math.round(draft.reportedOdometer)
            : undefined,
        resolvedDate: isResolved ? draft.resolvedDate || now.slice(0, 10) : undefined,
        resolvedOdometer:
          isResolved &&
          typeof draft.resolvedOdometer === 'number' &&
          Number.isFinite(draft.resolvedOdometer) &&
          draft.resolvedOdometer >= 0
            ? Math.round(draft.resolvedOdometer)
            : undefined,
        resolvedExpenseId: isResolved ? draft.resolvedExpenseId || undefined : undefined,
        tripId: draft.tripId || undefined,
      };

      const householdId =
        modeRef.current === 'demo'
          ? DEMO_HOUSEHOLD_ID
          : profileRef.current.householdId || 'pending-household';

      const next: VehicleIssue = {
        ...cleaned,
        id,
        householdId,
        version: 1,
        syncStatus: modeRef.current === 'demo' ? 'synced' : 'pending',
        createdAt: now,
        updatedAt: now,
      };

      if (modeRef.current === 'demo') {
        const newAttachments: Attachment[] = [];
        for (const f of files) {
          const attId = generateUuid();
          const att: Attachment = {
            id: attId,
            householdId: DEMO_HOUSEHOLD_ID,
            entityType: 'issue',
            entityId: id,
            r2Key: '',
            fileName: f.name || `issue-${cleaned.reportedDate}`,
            mimeType: f.type || 'application/octet-stream',
            byteSize: f.size,
            hasLocalBlob: true,
            syncStatus: 'synced',
            createdAt: now,
          };
          await putPendingAttachmentBlobLocal({
            attachmentId: attId,
            entityType: 'issue',
            entityId: id,
            fileName: att.fileName,
            mimeType: att.mimeType,
            date: cleaned.reportedDate,
            blob: f,
            createdAt: now,
          });
          newAttachments.push(att);
        }
        const nextIssues = sortVehicleIssuesDesc([next, ...vehicleIssuesRef.current]);
        const nextAttachments = [...newAttachments, ...attachmentsRef.current];
        vehicleIssuesRef.current = nextIssues;
        attachmentsRef.current = nextAttachments;
        setVehicleIssues(nextIssues);
        setAttachments(nextAttachments);
        persistDemoBundle({
          vehicleIssues: nextIssues,
          attachments: nextAttachments,
        });
        pushToast(`Logged issue "${cleaned.title}".`);
        return id;
      }

      await putVehicleIssueLocal(next);
      for (const f of files) {
        const attId = generateUuid();
        const att: Attachment = {
          id: attId,
          householdId,
          entityType: 'issue',
          entityId: id,
          r2Key: '',
          fileName: f.name || `issue-${cleaned.reportedDate}`,
          mimeType: f.type || 'application/octet-stream',
          byteSize: f.size,
          hasLocalBlob: true,
          syncStatus: 'pending',
          createdAt: now,
        };
        await putAttachmentLocal(att);
        await putPendingAttachmentBlobLocal({
          attachmentId: attId,
          entityType: 'issue',
          entityId: id,
          fileName: att.fileName,
          mimeType: att.mimeType,
          date: cleaned.reportedDate,
          blob: f,
          createdAt: now,
        });
      }

      await refreshFromIndexedDb();
      if (isOnlineRef.current && profileRef.current.householdPin) {
        pushToast(
          files.length > 0
            ? `Logged "${cleaned.title}" — uploading media & syncing…`
            : `Logged "${cleaned.title}" — syncing…`
        );
        void runSync({ silent: true });
      } else {
        pushToast(`Logged "${cleaned.title}" offline — queued for sync.`, 'info');
      }
      return id;
    },
    [driverDisplayName, persistDemoBundle, pushToast, refreshFromIndexedDb, runSync]
  );

  const editVehicleIssue = useCallback(
    async (
      issueId: string,
      draft: Partial<VehicleIssueDraft>,
      mediaFiles?: File | File[] | null
    ) => {
      const files = normalizeFilesArg(mediaFiles);
      for (const f of files) {
        const err = validateIssueMediaFile(f);
        if (err) {
          pushToast(err, 'error');
          throw new Error(err);
        }
      }

      const existing = vehicleIssuesRef.current.find((i) => i.id === issueId);
      if (!existing) return;

      const now = new Date().toISOString();
      const merged: VehicleIssue = {
        ...existing,
        ...draft,
        updatedAt: now,
        syncStatus: modeRef.current === 'demo' ? 'synced' : 'pending',
      };

      if (typeof merged.title === 'string') merged.title = merged.title.trim();
      if (merged.status === 'resolved') {
        if (!merged.resolvedDate) merged.resolvedDate = now.slice(0, 10);
      } else if ('status' in draft) {
        delete merged.resolvedDate;
        delete merged.resolvedOdometer;
        delete merged.resolvedExpenseId;
      }
      if ('tripId' in draft && !draft.tripId) delete merged.tripId;
      if ('reportedOdometer' in draft && draft.reportedOdometer === undefined) {
        delete merged.reportedOdometer;
      }
      if ('resolvedOdometer' in draft && draft.resolvedOdometer === undefined) {
        delete merged.resolvedOdometer;
      }
      if ('resolvedExpenseId' in draft && !draft.resolvedExpenseId) {
        delete merged.resolvedExpenseId;
      }

      if (modeRef.current === 'demo') {
        const newAttachments: Attachment[] = [];
        for (const f of files) {
          const attId = generateUuid();
          const att: Attachment = {
            id: attId,
            householdId: DEMO_HOUSEHOLD_ID,
            entityType: 'issue',
            entityId: issueId,
            r2Key: '',
            fileName: f.name || `issue-${merged.reportedDate}`,
            mimeType: f.type || 'application/octet-stream',
            byteSize: f.size,
            hasLocalBlob: true,
            syncStatus: 'synced',
            createdAt: now,
          };
          await putPendingAttachmentBlobLocal({
            attachmentId: attId,
            entityType: 'issue',
            entityId: issueId,
            fileName: att.fileName,
            mimeType: att.mimeType,
            date: merged.reportedDate,
            blob: f,
            createdAt: now,
          });
          newAttachments.push(att);
        }

        const nextIssues = sortVehicleIssuesDesc(
          vehicleIssuesRef.current.map((i) => (i.id === issueId ? merged : i))
        );
        const nextAttachments = [...newAttachments, ...attachmentsRef.current];
        vehicleIssuesRef.current = nextIssues;
        attachmentsRef.current = nextAttachments;
        setVehicleIssues(nextIssues);
        setAttachments(nextAttachments);
        persistDemoBundle({
          vehicleIssues: nextIssues,
          attachments: nextAttachments,
        });
        pushToast('Issue updated.');
        return;
      }

      await putVehicleIssueLocal(merged);
      for (const f of files) {
        const attId = generateUuid();
        const att: Attachment = {
          id: attId,
          householdId: merged.householdId,
          entityType: 'issue',
          entityId: issueId,
          r2Key: '',
          fileName: f.name || `issue-${merged.reportedDate}`,
          mimeType: f.type || 'application/octet-stream',
          byteSize: f.size,
          hasLocalBlob: true,
          syncStatus: 'pending',
          createdAt: now,
        };
        await putAttachmentLocal(att);
        await putPendingAttachmentBlobLocal({
          attachmentId: attId,
          entityType: 'issue',
          entityId: issueId,
          fileName: att.fileName,
          mimeType: att.mimeType,
          date: merged.reportedDate,
          blob: f,
          createdAt: now,
        });
      }

      await refreshFromIndexedDb();
      if (isOnlineRef.current && profileRef.current.householdPin) {
        pushToast('Issue updated — syncing…');
        void runSync({ silent: true });
      } else {
        pushToast('Issue updated offline — queued for sync.', 'info');
      }
    },
    [persistDemoBundle, pushToast, refreshFromIndexedDb, runSync]
  );

  const removeVehicleIssue = useCallback(
    async (issueId: string) => {
      const linkedAtts = attachmentsRef.current.filter(
        (a) => a.entityType === 'issue' && a.entityId === issueId
      );

      if (modeRef.current === 'demo') {
        for (const a of linkedAtts) {
          await deletePendingAttachmentBlobLocal(a.id).catch(() => undefined);
        }
        const nextIssues = vehicleIssuesRef.current.filter((i) => i.id !== issueId);
        const nextAttachments = attachmentsRef.current.filter(
          (a) => !(a.entityType === 'issue' && a.entityId === issueId)
        );
        vehicleIssuesRef.current = nextIssues;
        attachmentsRef.current = nextAttachments;
        setVehicleIssues(nextIssues);
        setAttachments(nextAttachments);
        persistDemoBundle({
          vehicleIssues: nextIssues,
          attachments: nextAttachments,
        });
        pushToast('Issue deleted.', 'info');
        return;
      }

      for (const a of linkedAtts) {
        await deleteAttachmentLocal(a.id);
      }
      await deleteVehicleIssueLocal(issueId);
      await putPendingDeleteLocal('vehicleIssue', issueId);
      await refreshFromIndexedDb();

      if (isOnlineRef.current && profileRef.current.householdPin) {
        pushToast('Issue deleted.', 'info');
        void runSync({ silent: true });
      } else {
        pushToast('Issue deleted offline — queued for sync.', 'info');
      }
    },
    [persistDemoBundle, pushToast, refreshFromIndexedDb, runSync]
  );

  // --- Inspection Checklists & Recurring Seasonal Reports CRUD ---
  const addChecklistTemplate = useCallback(
    async (draft: ChecklistTemplateDraft): Promise<string> => {
      const now = new Date().toISOString();
      const id = generateUuid();
      const title = draft.title.trim();
      if (!title) throw new Error('Checklist title is required.');

      const record: ChecklistTemplate = {
        id,
        householdId:
          modeRef.current === 'demo'
            ? DEMO_HOUSEHOLD_ID
            : profileRef.current.householdId || 'pending-household',
        ...(draft.vehicleId ? { vehicleId: draft.vehicleId } : {}),
        title,
        category: draft.category || 'seasonal',
        assetScope: draft.assetScope || 'all',
        ...(typeof draft.intervalMonths === 'number' && draft.intervalMonths > 0
          ? { intervalMonths: Math.round(draft.intervalMonths) }
          : {}),
        ...(typeof draft.intervalKm === 'number' && draft.intervalKm > 0
          ? { intervalKm: Math.round(draft.intervalKm) }
          : {}),
        ...(typeof draft.dueMonth === 'number' && draft.dueMonth >= 1 && draft.dueMonth <= 12
          ? { dueMonth: Math.round(draft.dueMonth) }
          : {}),
        itemsJson: draft.itemsJson || '[]',
        isPreset: Boolean(draft.isPreset),
        version: 1,
        syncStatus: modeRef.current === 'demo' ? 'synced' : 'pending',
        createdAt: now,
        updatedAt: now,
      };

      if (modeRef.current === 'demo') {
        const nextTemplates = sortChecklistTemplates([...checklistTemplatesRef.current, record]);
        checklistTemplatesRef.current = nextTemplates;
        setChecklistTemplates(nextTemplates);
        persistDemoBundle({ checklistTemplates: nextTemplates });
        pushToast(`Saved checklist template "${title}".`);
        return id;
      }

      await putChecklistTemplateLocal(record);
      await refreshFromIndexedDb();
      if (isOnlineRef.current && profileRef.current.householdPin) {
        pushToast(`Saved checklist template "${title}".`);
        void runSync({ silent: true });
      } else {
        pushToast('Checklist template saved offline — queued for sync.', 'info');
      }
      return id;
    },
    [persistDemoBundle, pushToast, refreshFromIndexedDb, runSync]
  );

  const editChecklistTemplate = useCallback(
    async (templateId: string, patch: Partial<ChecklistTemplateDraft>) => {
      const existing = checklistTemplatesRef.current.find((t) => t.id === templateId);
      if (!existing) return;
      const now = new Date().toISOString();
      const merged: ChecklistTemplate = {
        ...existing,
        ...(patch.title !== undefined ? { title: patch.title.trim() || existing.title } : {}),
        ...(patch.category !== undefined ? { category: patch.category } : {}),
        ...(patch.assetScope !== undefined ? { assetScope: patch.assetScope } : {}),
        vehicleId: patch.vehicleId !== undefined ? patch.vehicleId || undefined : existing.vehicleId,
        intervalMonths:
          patch.intervalMonths !== undefined
            ? patch.intervalMonths && patch.intervalMonths > 0
              ? Math.round(patch.intervalMonths)
              : undefined
            : existing.intervalMonths,
        intervalKm:
          patch.intervalKm !== undefined
            ? patch.intervalKm && patch.intervalKm > 0
              ? Math.round(patch.intervalKm)
              : undefined
            : existing.intervalKm,
        dueMonth:
          patch.dueMonth !== undefined
            ? patch.dueMonth && patch.dueMonth >= 1 && patch.dueMonth <= 12
              ? Math.round(patch.dueMonth)
              : undefined
            : existing.dueMonth,
        ...(patch.itemsJson !== undefined ? { itemsJson: patch.itemsJson } : {}),
        ...(patch.isPreset !== undefined ? { isPreset: patch.isPreset } : {}),
        syncStatus: modeRef.current === 'demo' ? 'synced' : 'pending',
        updatedAt: now,
      };

      if (modeRef.current === 'demo') {
        const nextTemplates = sortChecklistTemplates(
          checklistTemplatesRef.current.map((t) => (t.id === templateId ? merged : t))
        );
        checklistTemplatesRef.current = nextTemplates;
        setChecklistTemplates(nextTemplates);
        persistDemoBundle({ checklistTemplates: nextTemplates });
        pushToast('Checklist template updated.');
        return;
      }

      await putChecklistTemplateLocal(merged);
      await refreshFromIndexedDb();
      if (isOnlineRef.current && profileRef.current.householdPin) {
        pushToast('Checklist template updated.');
        void runSync({ silent: true });
      } else {
        pushToast('Checklist template updated offline — queued for sync.', 'info');
      }
    },
    [persistDemoBundle, pushToast, refreshFromIndexedDb, runSync]
  );

  const removeChecklistTemplate = useCallback(
    async (templateId: string) => {
      if (modeRef.current === 'demo') {
        const nextTemplates = checklistTemplatesRef.current.filter((t) => t.id !== templateId);
        const nextRuns = checklistRunsRef.current.filter((r) => r.templateId !== templateId);
        checklistTemplatesRef.current = nextTemplates;
        checklistRunsRef.current = nextRuns;
        setChecklistTemplates(nextTemplates);
        setChecklistRuns(nextRuns);
        persistDemoBundle({ checklistTemplates: nextTemplates, checklistRuns: nextRuns });
        pushToast('Checklist template deleted.', 'info');
        return;
      }

      await deleteChecklistRunsForTemplateLocal(templateId);
      await deleteChecklistTemplateLocal(templateId);
      await putPendingDeleteLocal('checklistTemplate', templateId);
      await refreshFromIndexedDb();

      if (isOnlineRef.current && profileRef.current.householdPin) {
        pushToast('Checklist template deleted.', 'info');
        void runSync({ silent: true });
      } else {
        pushToast('Checklist template deleted offline — queued for sync.', 'info');
      }
    },
    [persistDemoBundle, pushToast, refreshFromIndexedDb, runSync]
  );

  const loadStarterChecklistPresets = useCallback(
    async (presetKeys?: string[]): Promise<number> => {
      const candidates =
        presetKeys && presetKeys.length > 0
          ? CHECKLIST_STARTER_PRESETS.filter((p) => presetKeys.includes(p.key))
          : CHECKLIST_STARTER_PRESETS;
      const existingTitles = new Set(
        checklistTemplatesRef.current.map((t) => t.title.trim().toLowerCase())
      );
      const toCreate = candidates.filter((p) => !existingTitles.has(p.title.trim().toLowerCase()));
      if (toCreate.length === 0) {
        pushToast('All selected starter checklists are already in your library.', 'info');
        return 0;
      }

      const now = new Date().toISOString();
      const targetHouseholdId =
        modeRef.current === 'demo'
          ? DEMO_HOUSEHOLD_ID
          : profileRef.current.householdId || 'pending-household';
      const targetSyncStatus =
        modeRef.current === 'demo' ? ('synced' as const) : ('pending' as const);

      const created: ChecklistTemplate[] = toCreate.map((preset) => {
        const draft = presetToTemplateDraft(preset);
        return {
          ...draft,
          id: generateUuid(),
          householdId: targetHouseholdId,
          isPreset: true,
          version: 1,
          syncStatus: targetSyncStatus,
          createdAt: now,
          updatedAt: now,
        };
      });

      if (modeRef.current === 'demo') {
        const nextTemplates = sortChecklistTemplates([
          ...checklistTemplatesRef.current,
          ...created,
        ]);
        checklistTemplatesRef.current = nextTemplates;
        setChecklistTemplates(nextTemplates);
        persistDemoBundle({ checklistTemplates: nextTemplates });
        pushToast(
          `Added ${created.length} starter checklist${created.length === 1 ? '' : 's'}.`
        );
        return created.length;
      }

      await putChecklistTemplatesBulkLocal(created);
      await refreshFromIndexedDb();
      if (isOnlineRef.current && profileRef.current.householdPin) {
        pushToast(
          `Added ${created.length} starter checklist${created.length === 1 ? '' : 's'}.`
        );
        void runSync({ silent: true });
      } else {
        pushToast(
          `Added ${created.length} starter checklist${created.length === 1 ? '' : 's'} offline — queued for sync.`,
          'info'
        );
      }
      return created.length;
    },
    [persistDemoBundle, pushToast, refreshFromIndexedDb, runSync]
  );

  const addChecklistRun = useCallback(
    async (draft: ChecklistRunDraft): Promise<string> => {
      const now = new Date().toISOString();
      const id = generateUuid();
      const record: ChecklistRun = {
        id,
        householdId:
          modeRef.current === 'demo'
            ? DEMO_HOUSEHOLD_ID
            : profileRef.current.householdId || 'pending-household',
        templateId: draft.templateId,
        vehicleId: draft.vehicleId,
        title: draft.title.trim() || 'Inspection Checklist',
        status: draft.status === 'completed' ? 'completed' : 'in_progress',
        startedDate: draft.startedDate || new Date().toISOString().slice(0, 10),
        ...(draft.completedDate ? { completedDate: draft.completedDate } : {}),
        ...(typeof draft.odometer === 'number' && Number.isFinite(draft.odometer)
          ? { odometer: Math.round(draft.odometer) }
          : {}),
        resultsJson: draft.resultsJson || '[]',
        notes: draft.notes || '',
        completedBy: (draft.completedBy || driverDisplayName || 'Driver').trim(),
        version: 1,
        syncStatus: modeRef.current === 'demo' ? 'synced' : 'pending',
        createdAt: now,
        updatedAt: now,
      };

      if (modeRef.current === 'demo') {
        const nextRuns = sortChecklistRunsDesc([record, ...checklistRunsRef.current]);
        checklistRunsRef.current = nextRuns;
        setChecklistRuns(nextRuns);
        persistDemoBundle({ checklistRuns: nextRuns });
        return id;
      }

      await putChecklistRunLocal(record);
      await refreshFromIndexedDb();
      if (isOnlineRef.current && profileRef.current.householdPin) {
        void runSync({ silent: true });
      }
      return id;
    },
    [driverDisplayName, persistDemoBundle, refreshFromIndexedDb, runSync]
  );

  const editChecklistRun = useCallback(
    async (runId: string, patch: Partial<ChecklistRunDraft>) => {
      const existing = checklistRunsRef.current.find((r) => r.id === runId);
      if (!existing) return;
      const now = new Date().toISOString();
      const nextStatus =
        patch.status !== undefined
          ? patch.status === 'completed'
            ? 'completed'
            : 'in_progress'
          : existing.status;

      const merged: ChecklistRun = {
        ...existing,
        ...(patch.title !== undefined ? { title: patch.title.trim() || existing.title } : {}),
        status: nextStatus,
        ...(patch.startedDate !== undefined ? { startedDate: patch.startedDate } : {}),
        completedDate:
          patch.completedDate !== undefined
            ? patch.completedDate || undefined
            : nextStatus === 'in_progress'
            ? undefined
            : existing.completedDate,
        odometer:
          patch.odometer !== undefined
            ? typeof patch.odometer === 'number' && Number.isFinite(patch.odometer)
              ? Math.round(patch.odometer)
              : undefined
            : existing.odometer,
        ...(patch.resultsJson !== undefined ? { resultsJson: patch.resultsJson } : {}),
        ...(patch.notes !== undefined ? { notes: patch.notes } : {}),
        ...(patch.completedBy !== undefined ? { completedBy: patch.completedBy.trim() || 'Driver' } : {}),
        syncStatus: modeRef.current === 'demo' ? 'synced' : 'pending',
        updatedAt: now,
      };

      if (modeRef.current === 'demo') {
        const nextRuns = sortChecklistRunsDesc(
          checklistRunsRef.current.map((r) => (r.id === runId ? merged : r))
        );
        checklistRunsRef.current = nextRuns;
        setChecklistRuns(nextRuns);
        persistDemoBundle({ checklistRuns: nextRuns });
        return;
      }

      await putChecklistRunLocal(merged);
      await refreshFromIndexedDb();
      if (isOnlineRef.current && profileRef.current.householdPin) {
        void runSync({ silent: true });
      }
    },
    [persistDemoBundle, refreshFromIndexedDb, runSync]
  );

  const removeChecklistRun = useCallback(
    async (runId: string) => {
      if (modeRef.current === 'demo') {
        const nextRuns = checklistRunsRef.current.filter((r) => r.id !== runId);
        checklistRunsRef.current = nextRuns;
        setChecklistRuns(nextRuns);
        persistDemoBundle({ checklistRuns: nextRuns });
        pushToast('Inspection report deleted.', 'info');
        return;
      }

      await deleteChecklistRunLocal(runId);
      await putPendingDeleteLocal('checklistRun', runId);
      await refreshFromIndexedDb();

      if (isOnlineRef.current && profileRef.current.householdPin) {
        pushToast('Inspection report deleted.', 'info');
        void runSync({ silent: true });
      } else {
        pushToast('Inspection report deleted offline — queued for sync.', 'info');
      }
    },
    [persistDemoBundle, pushToast, refreshFromIndexedDb, runSync]
  );

  // --- Backup JSON Export & Legacy v1 -> v2 Restore ---
  const exportHouseholdBackupJson = useCallback((): string => {
    const payload = {
      schemaVersion: 2,
      exportedAt: new Date().toISOString(),
      mode: modeRef.current,
      householdName: profileRef.current.householdName || 'RigStats Demo',
      vehicles: vehiclesRef.current,
      trips: tripsRef.current,
      expenses: expensesRef.current,
      tireSets: tireSetsRef.current,
      tireEvents: tireEventsRef.current,
      maintenancePlans: maintenancePlansRef.current,
      vehicleIssues: vehicleIssuesRef.current,
      checklistTemplates: checklistTemplatesRef.current,
      checklistRuns: checklistRunsRef.current,
      attachments: attachmentsRef.current,
    };
    return JSON.stringify(payload, null, 2);
  }, []);

  const importHouseholdBackupJson = useCallback(
    async (rawJson: string): Promise<BackupImportResult> => {
      let parsed: Record<string, unknown>;
      try {
        parsed = JSON.parse(rawJson) as Record<string, unknown>;
      } catch {
        throw new Error('Invalid JSON file. Please choose a valid RigStats backup file.');
      }

      const now = new Date().toISOString();
      const targetHouseholdId =
        modeRef.current === 'demo'
          ? DEMO_HOUSEHOLD_ID
          : profileRef.current.householdId || 'pending-household';
      const targetSyncStatus =
        modeRef.current === 'demo' ? ('synced' as const) : ('pending' as const);

      const rawVehicles = Array.isArray(parsed.vehicles) ? (parsed.vehicles as Partial<Vehicle>[]) : [];
      const rawTrips = Array.isArray(parsed.trips) ? (parsed.trips as Partial<Trip>[]) : [];
      const rawExpenses = Array.isArray(parsed.expenses) ? (parsed.expenses as Partial<Expense>[]) : [];
      const rawTireSets = Array.isArray(parsed.tireSets) ? (parsed.tireSets as Partial<TireSet>[]) : [];
      const rawTireEvents = Array.isArray(parsed.tireEvents)
        ? (parsed.tireEvents as Partial<TireEvent>[])
        : [];
      const rawPlans = Array.isArray(parsed.maintenancePlans)
        ? (parsed.maintenancePlans as Partial<MaintenancePlanItem>[])
        : [];
      const rawIssues = Array.isArray(parsed.vehicleIssues)
        ? (parsed.vehicleIssues as Partial<VehicleIssue>[])
        : [];
      const rawChecklistTemplates = Array.isArray(parsed.checklistTemplates)
        ? (parsed.checklistTemplates as Partial<ChecklistTemplate>[])
        : [];
      const rawChecklistRuns = Array.isArray(parsed.checklistRuns)
        ? (parsed.checklistRuns as Partial<ChecklistRun>[])
        : [];
      const rawAttachments = Array.isArray(parsed.attachments)
        ? (parsed.attachments as Partial<Attachment>[])
        : [];

      const migratedVehicles: Vehicle[] = rawVehicles
        .filter((v) => v && typeof v.name === 'string')
        .map((v) => {
          const vType: 'vehicle' | 'trailer' = v.vehicleType === 'trailer' ? 'trailer' : 'vehicle';
          const tType = normalizeTrailerType(vType, v.trailerType);
          return {
            id: v.id || generateUuid(),
            householdId: targetHouseholdId,
            vehicleType: vType,
            ...(tType ? { trailerType: tType } : {}),
            name: v.name!,
          year: Number(v.year) || new Date().getFullYear(),
          make: v.make || '',
          model: v.model || '',
          fuelType: v.fuelType || 'Regular',
          fuelTankCapacityLitres:
            typeof v.fuelTankCapacityLitres === 'number' ? v.fuelTankCapacityLitres : undefined,
          color: v.color || '#87968D',
          initialOdometer: Number(v.initialOdometer) || 0,
          initialOdometerDate: v.initialOdometerDate,
          purchaseDate: v.purchaseDate,
          purchasePrice: typeof v.purchasePrice === 'number' ? v.purchasePrice : undefined,
          purchaseCurrency: v.purchaseCurrency === 'USD' ? 'USD' : 'CAD',
          purchaseDealer: v.purchaseDealer,
          vin: v.vin,
          licensePlate: v.licensePlate,
          ...(typeof v.specsJson === 'string' && v.specsJson.trim()
            ? { specsJson: v.specsJson }
            : {}),
          notes: typeof v.notes === 'string' ? v.notes : '',
          isActive: v.isActive !== false,
          version: Number(v.version) || 1,
          syncStatus: targetSyncStatus,
            createdAt: v.createdAt || now,
            updatedAt: now,
          };
        });

      const migratedTrips: Trip[] = rawTrips
        .filter((t) => t && typeof t.name === 'string' && typeof t.vehicleId === 'string')
        .map((t) => ({
          id: t.id || generateUuid(),
          householdId: targetHouseholdId,
          vehicleId: t.vehicleId!,
          trailerId: t.trailerId,
          name: t.name!,
          category: t.category || 'road_trip',
          status:
            t.status === 'planned' || t.status === 'completed' ? t.status : 'active',
          startDate: t.startDate || now.slice(0, 10),
          endDate: t.endDate,
          startOdometer: typeof t.startOdometer === 'number' ? t.startOdometer : undefined,
          endOdometer: typeof t.endOdometer === 'number' ? t.endOdometer : undefined,
          towing: Boolean(t.towing),
          isOffRoad: Boolean(t.isOffRoad),
          waypointsJson: t.waypointsJson,
          notes: t.notes || '',
          version: Number(t.version) || 1,
          syncStatus: targetSyncStatus,
          createdAt: t.createdAt || now,
          updatedAt: now,
        }));

      const migratedExpenses: Expense[] = rawExpenses
        .filter((e) => e && typeof e.vehicleId === 'string' && typeof e.date === 'string')
        .map((e) => ({
          id: e.id || generateUuid(),
          householdId: targetHouseholdId,
          vehicleId: e.vehicleId!,
          tripId: e.tripId,
          date: e.date!,
          time: e.time,
          type:
            e.type === 'maintenance' || e.type === 'insurance' || e.type === 'operating'
              ? e.type
              : 'fuel',
          subCategory: e.subCategory,
          odometer: Number(e.odometer) || 0,
          totalCost: Number(e.totalCost) || 0,
          currency: e.currency === 'USD' ? 'USD' : 'CAD',
          originalTotalCost:
            typeof e.originalTotalCost === 'number' ? e.originalTotalCost : undefined,
          exchangeRateToCad:
            typeof e.exchangeRateToCad === 'number' ? e.exchangeRateToCad : undefined,
          vendor: e.vendor || '',
          brand: e.brand,
          latitude: typeof e.latitude === 'number' ? e.latitude : undefined,
          longitude: typeof e.longitude === 'number' ? e.longitude : undefined,
          coverageMonths: typeof e.coverageMonths === 'number' ? e.coverageMonths : undefined,
          nextDueOdometer: typeof e.nextDueOdometer === 'number' ? e.nextDueOdometer : undefined,
          nextDueDate: e.nextDueDate,
          warrantyExpires: e.warrantyExpires,
          maintenancePlanIds: Array.isArray(e.maintenancePlanIds)
            ? e.maintenancePlanIds
            : undefined,
          litres: typeof e.litres === 'number' ? e.litres : undefined,
          pricePerLitre: typeof e.pricePerLitre === 'number' ? e.pricePerLitre : undefined,
          pumpDiscountPerLitre:
            typeof e.pumpDiscountPerLitre === 'number' ? e.pumpDiscountPerLitre : 0,
          originalVolume: typeof e.originalVolume === 'number' ? e.originalVolume : undefined,
          originalVolumeUnit: e.originalVolumeUnit || 'L',
          fuelGrade: e.fuelGrade,
          isFullTank: e.isFullTank !== false,
          missedFillUp: Boolean(e.missedFillUp),
          towing: Boolean(e.towing),
          isOffRoad: Boolean(e.isOffRoad),
          trailerId: e.trailerId,
          notes: e.notes || '',
          submittedBy: e.submittedBy || driverDisplayName,
          version: Number(e.version) || 1,
          syncStatus: targetSyncStatus,
          createdAt: e.createdAt || now,
          updatedAt: now,
        }));

      const migratedTireSets: TireSet[] = rawTireSets
        .filter((s) => s && typeof s.vehicleId === 'string' && typeof s.name === 'string')
        .map((s) => ({
          id: s.id || generateUuid(),
          householdId: targetHouseholdId,
          vehicleId: s.vehicleId!,
          name: s.name!,
          season: s.season || 'all_season',
          brand: s.brand || '',
          model: s.model || '',
          size: s.size || '',
          dotCode: s.dotCode,
          purchaseDate: s.purchaseDate,
          purchaseCost: typeof s.purchaseCost === 'number' ? s.purchaseCost : undefined,
          warrantyKm: typeof s.warrantyKm === 'number' ? s.warrantyKm : undefined,
          rotationIntervalKm: Number(s.rotationIntervalKm) || 10000,
          initialTreadDepthMm:
            typeof s.initialTreadDepthMm === 'number' ? s.initialTreadDepthMm : undefined,
          installedDate: s.installedDate,
          installedTime: s.installedTime,
          installedOdometer:
            typeof s.installedOdometer === 'number' ? s.installedOdometer : undefined,
          status: s.status === 'mounted' || s.status === 'retired' ? s.status : 'stored',
          notes: s.notes || '',
          version: Number(s.version) || 1,
          syncStatus: targetSyncStatus,
          createdAt: s.createdAt || now,
          updatedAt: now,
        }));

      const migratedTireEvents: TireEvent[] = rawTireEvents
        .filter((ev) => ev && typeof ev.vehicleId === 'string' && typeof ev.tireSetId === 'string')
        .map((ev) => ({
          id: ev.id || generateUuid(),
          householdId: targetHouseholdId,
          vehicleId: ev.vehicleId!,
          tireSetId: ev.tireSetId!,
          eventType: ev.eventType || 'inspect',
          date: ev.date || now.slice(0, 10),
          time: ev.time,
          odometer: Number(ev.odometer) || 0,
          treadDepthFL: typeof ev.treadDepthFL === 'number' ? ev.treadDepthFL : undefined,
          treadDepthFR: typeof ev.treadDepthFR === 'number' ? ev.treadDepthFR : undefined,
          treadDepthRL: typeof ev.treadDepthRL === 'number' ? ev.treadDepthRL : undefined,
          treadDepthRR: typeof ev.treadDepthRR === 'number' ? ev.treadDepthRR : undefined,
          rotationPattern: ev.rotationPattern,
          notes: ev.notes || '',
          submittedBy: ev.submittedBy || driverDisplayName,
          syncStatus: targetSyncStatus,
          createdAt: ev.createdAt || now,
          updatedAt: now,
        }));

      const migratedPlans: MaintenancePlanItem[] = rawPlans
        .filter((p) => p && typeof p.vehicleId === 'string' && typeof p.title === 'string')
        .map((p, idx) => ({
          id: p.id || generateUuid(),
          householdId: targetHouseholdId,
          vehicleId: p.vehicleId!,
          presetId: p.presetId,
          title: p.title!,
          subCategory: p.subCategory || 'General Service',
          intervalKm: typeof p.intervalKm === 'number' ? p.intervalKm : undefined,
          intervalMonths: typeof p.intervalMonths === 'number' ? p.intervalMonths : undefined,
          triggerMode: resolveMaintenanceTriggerMode({
            triggerMode: p.triggerMode,
            intervalKm: typeof p.intervalKm === 'number' ? p.intervalKm : undefined,
            intervalMonths: typeof p.intervalMonths === 'number' ? p.intervalMonths : undefined,
          }),
          matchKeywords: p.matchKeywords || '',
          notes: p.notes || '',
          isEnabled: p.isEnabled !== false,
          lastDoneOdometer: typeof p.lastDoneOdometer === 'number' ? p.lastDoneOdometer : undefined,
          lastDoneDate: p.lastDoneDate,
          overrideNextDueOdometer:
            typeof p.overrideNextDueOdometer === 'number' ? p.overrideNextDueOdometer : undefined,
          overrideNextDueDate: p.overrideNextDueDate,
          sortOrder: typeof p.sortOrder === 'number' ? p.sortOrder : idx,
          version: Number(p.version) || 1,
          syncStatus: targetSyncStatus,
          createdAt: p.createdAt || now,
          updatedAt: now,
        }));

      const validCategories = new Set<IssueCategory>([
        'mechanical',
        'body_seals',
        'electrical',
        'hvac',
        'suspension_tires',
        'plumbing_camper',
        'interior',
        'other',
      ]);
      const validSeverities = new Set<IssueSeverity>(['low', 'medium', 'high', 'critical']);
      const validStatuses = new Set<IssueStatus>([
        'open',
        'monitoring',
        'parts_ordered',
        'resolved',
      ]);

      const migratedIssues: VehicleIssue[] = rawIssues
        .filter((i) => i && typeof i.vehicleId === 'string' && typeof i.title === 'string')
        .map((i) => ({
          id: i.id || generateUuid(),
          householdId: targetHouseholdId,
          vehicleId: i.vehicleId!,
          tripId: i.tripId || undefined,
          title: i.title!.trim(),
          category:
            i.category && validCategories.has(i.category) ? i.category : 'mechanical',
          severity:
            i.severity && validSeverities.has(i.severity) ? i.severity : 'medium',
          status: i.status && validStatuses.has(i.status) ? i.status : 'open',
          reportedDate: i.reportedDate || now.slice(0, 10),
          reportedOdometer:
            typeof i.reportedOdometer === 'number' ? Math.round(i.reportedOdometer) : undefined,
          symptoms: i.symptoms || '',
          troubleshootingNotes: i.troubleshootingNotes || '',
          resolvedDate: i.resolvedDate || undefined,
          resolvedOdometer:
            typeof i.resolvedOdometer === 'number' ? Math.round(i.resolvedOdometer) : undefined,
          resolvedExpenseId: i.resolvedExpenseId || undefined,
          reportedBy: i.reportedBy || driverDisplayName,
          version: Number(i.version) || 1,
          syncStatus: targetSyncStatus,
          createdAt: i.createdAt || now,
          updatedAt: now,
        }));

      const migratedAttachments: Attachment[] = rawAttachments
        .filter((a) => a && typeof a.entityId === 'string' && typeof a.r2Key === 'string')
        .map((a) => ({
          id: a.id || generateUuid(),
          householdId: targetHouseholdId,
          entityType:
            a.entityType === 'vehicle' ||
            a.entityType === 'trip' ||
            a.entityType === 'tire_set' ||
            a.entityType === 'issue' ||
            a.entityType === 'checklist_run'
              ? a.entityType
              : 'expense',
          entityId: a.entityId!,
          r2Key: a.r2Key!,
          fileName: a.fileName || a.r2Key!.split('/').pop() || 'attachment',
          mimeType: a.mimeType || 'image/jpeg',
          byteSize: typeof a.byteSize === 'number' ? a.byteSize : 0,
          createdAt: a.createdAt || now,
          syncStatus: targetSyncStatus,
        }));

      // Migrate legacy v1 flat expense receiptKey / receiptMimeType fields into v2 polymorphic attachments
      const existingAttKeys = new Set(
        migratedAttachments.map((a) => `${a.entityType}:${a.entityId}:${a.r2Key}`)
      );
      for (let i = 0; i < rawExpenses.length; i += 1) {
        const rawExp = rawExpenses[i];
        const legacyKey = typeof rawExp?.receiptKey === 'string' ? rawExp.receiptKey.trim() : '';
        if (!legacyKey) continue;
        const matchedExpense = migratedExpenses.find(
          (e) => (rawExp.id && e.id === rawExp.id) || (e.vehicleId === rawExp.vehicleId && e.date === rawExp.date && e.odometer === (Number(rawExp.odometer) || 0))
        );
        if (!matchedExpense) continue;
        const dedupeKey = `expense:${matchedExpense.id}:${legacyKey}`;
        if (existingAttKeys.has(dedupeKey)) continue;
        existingAttKeys.add(dedupeKey);
        migratedAttachments.push({
          id: generateUuid(),
          householdId: targetHouseholdId,
          entityType: 'expense',
          entityId: matchedExpense.id,
          r2Key: legacyKey,
          fileName: legacyKey.split('/').pop() || 'receipt',
          mimeType:
            typeof rawExp.receiptMimeType === 'string' && rawExp.receiptMimeType
              ? rawExp.receiptMimeType
              : 'image/jpeg',
          byteSize: 0,
          createdAt: matchedExpense.createdAt || now,
          syncStatus: targetSyncStatus,
        });
      }

      const migratedChecklistTemplates: ChecklistTemplate[] = rawChecklistTemplates
        .filter((t) => t && typeof t.title === 'string' && t.title.trim())
        .map((t) => ({
          id: t.id || generateUuid(),
          householdId: targetHouseholdId,
          ...(t.vehicleId ? { vehicleId: t.vehicleId } : {}),
          title: t.title!.trim(),
          category:
            t.category === 'seasonal' ||
            t.category === 'pre_trip' ||
            t.category === 'battery' ||
            t.category === 'safety' ||
            t.category === 'maintenance' ||
            t.category === 'other'
              ? t.category
              : 'seasonal',
          assetScope:
            t.assetScope === 'vehicle' || t.assetScope === 'trailer' ? t.assetScope : 'all',
          ...(typeof t.intervalMonths === 'number' && t.intervalMonths > 0
            ? { intervalMonths: Math.round(t.intervalMonths) }
            : {}),
          ...(typeof t.intervalKm === 'number' && t.intervalKm > 0
            ? { intervalKm: Math.round(t.intervalKm) }
            : {}),
          ...(typeof t.dueMonth === 'number' && t.dueMonth >= 1 && t.dueMonth <= 12
            ? { dueMonth: Math.round(t.dueMonth) }
            : {}),
          itemsJson: typeof t.itemsJson === 'string' ? t.itemsJson : '[]',
          isPreset: Boolean(t.isPreset),
          version: Number(t.version) || 1,
          syncStatus: targetSyncStatus,
          createdAt: t.createdAt || now,
          updatedAt: now,
        }));

      const migratedChecklistRuns: ChecklistRun[] = rawChecklistRuns
        .filter(
          (r) =>
            r &&
            typeof r.templateId === 'string' &&
            typeof r.vehicleId === 'string' &&
            typeof r.title === 'string'
        )
        .map((r) => ({
          id: r.id || generateUuid(),
          householdId: targetHouseholdId,
          templateId: r.templateId!,
          vehicleId: r.vehicleId!,
          title: r.title!.trim() || 'Inspection Checklist',
          status: r.status === 'completed' ? 'completed' : 'in_progress',
          startedDate: r.startedDate || now.slice(0, 10),
          ...(r.completedDate ? { completedDate: r.completedDate } : {}),
          ...(typeof r.odometer === 'number' && Number.isFinite(r.odometer)
            ? { odometer: Math.round(r.odometer) }
            : {}),
          resultsJson: typeof r.resultsJson === 'string' ? r.resultsJson : '[]',
          notes: typeof r.notes === 'string' ? r.notes : '',
          completedBy: r.completedBy || driverDisplayName,
          version: Number(r.version) || 1,
          syncStatus: targetSyncStatus,
          createdAt: r.createdAt || now,
          updatedAt: now,
        }));

      if (modeRef.current === 'demo') {
        const mergeById = <T extends { id: string }>(prev: T[], incoming: T[]): T[] => {
          const map = new Map(prev.map((x) => [x.id, x]));
          for (const item of incoming) map.set(item.id, item);
          return Array.from(map.values());
        };
        const nextVehicles = mergeById(vehiclesRef.current, migratedVehicles);
        const nextTrips = sortTripsDesc(mergeById(tripsRef.current, migratedTrips));
        const nextExpenses = sortExpensesDesc(mergeById(expensesRef.current, migratedExpenses));
        const nextTireSets = mergeById(tireSetsRef.current, migratedTireSets);
        const nextTireEvents = sortTireEventsDesc(
          mergeById(tireEventsRef.current, migratedTireEvents)
        );
        const nextPlans = sortMaintenancePlans(
          mergeById(maintenancePlansRef.current, migratedPlans)
        );
        const nextIssues = sortVehicleIssuesDesc(
          mergeById(vehicleIssuesRef.current, migratedIssues)
        );
        const nextChecklistTemplates = sortChecklistTemplates(
          mergeById(checklistTemplatesRef.current, migratedChecklistTemplates)
        );
        const nextChecklistRuns = sortChecklistRunsDesc(
          mergeById(checklistRunsRef.current, migratedChecklistRuns)
        );
        const nextAttachments = mergeById(attachmentsRef.current, migratedAttachments);
        vehiclesRef.current = nextVehicles;
        tripsRef.current = nextTrips;
        expensesRef.current = nextExpenses;
        tireSetsRef.current = nextTireSets;
        tireEventsRef.current = nextTireEvents;
        maintenancePlansRef.current = nextPlans;
        vehicleIssuesRef.current = nextIssues;
        checklistTemplatesRef.current = nextChecklistTemplates;
        checklistRunsRef.current = nextChecklistRuns;
        attachmentsRef.current = nextAttachments;
        setVehicles(nextVehicles);
        setTrips(nextTrips);
        setExpenses(nextExpenses);
        setTireSets(nextTireSets);
        setTireEvents(nextTireEvents);
        setMaintenancePlans(nextPlans);
        setVehicleIssues(nextIssues);
        setChecklistTemplates(nextChecklistTemplates);
        setChecklistRuns(nextChecklistRuns);
        setAttachments(nextAttachments);
        persistDemoBundle({
          vehicles: nextVehicles,
          trips: nextTrips,
          expenses: nextExpenses,
          tireSets: nextTireSets,
          tireEvents: nextTireEvents,
          maintenancePlans: nextPlans,
          vehicleIssues: nextIssues,
          checklistTemplates: nextChecklistTemplates,
          checklistRuns: nextChecklistRuns,
          attachments: nextAttachments,
        });
      } else {
        await putVehiclesBulkLocal(migratedVehicles);
        await putTripsBulkLocal(migratedTrips);
        await putExpensesBulkLocal(migratedExpenses);
        await putTireSetsBulkLocal(migratedTireSets);
        await putTireEventsBulkLocal(migratedTireEvents);
        await putMaintenancePlansBulkLocal(migratedPlans);
        await putVehicleIssuesBulkLocal(migratedIssues);
        await putChecklistTemplatesBulkLocal(migratedChecklistTemplates);
        await putChecklistRunsBulkLocal(migratedChecklistRuns);
        await putAttachmentsBulkLocal(migratedAttachments);
        await refreshFromIndexedDb();
        if (isOnlineRef.current && profileRef.current.householdPin) {
          void runSync({ silent: true });
        }
      }

      pushToast(
        `Restored ${migratedVehicles.length} assets, ${migratedExpenses.length} expenses, ${migratedTrips.length} trips${
          migratedIssues.length > 0 ? `, ${migratedIssues.length} issues` : ''
        }${
          migratedChecklistTemplates.length > 0 || migratedChecklistRuns.length > 0
            ? `, ${migratedChecklistTemplates.length} checklists`
            : ''
        }${
          migratedAttachments.length > 0 ? `, ${migratedAttachments.length} attachments` : ''
        }.`
      );

      return {
        vehicles: migratedVehicles.length,
        trips: migratedTrips.length,
        expenses: migratedExpenses.length,
        tireSets: migratedTireSets.length,
        tireEvents: migratedTireEvents.length,
        maintenancePlans: migratedPlans.length,
        vehicleIssues: migratedIssues.length,
        checklistTemplates: migratedChecklistTemplates.length,
        checklistRuns: migratedChecklistRuns.length,
        attachments: migratedAttachments.length,
      };
    },
    [driverDisplayName, persistDemoBundle, pushToast, refreshFromIndexedDb, runSync]
  );

  const clearDemoHistory = useCallback(() => {
    void loadDemoSeedModule().then((mod) => {
      const empty = mod.clearDemoExpensesOnly(
        vehiclesRef.current,
        tireSetsRef.current,
        tireEventsRef.current,
        maintenancePlansRef.current,
        attachmentsRef.current,
        vehicleIssuesRef.current,
        checklistTemplatesRef.current,
        checklistRunsRef.current
      );
      expensesRef.current = empty.expenses;
      tripsRef.current = empty.trips;
      vehicleIssuesRef.current = sortVehicleIssuesDesc(empty.vehicleIssues);
      setExpenses(empty.expenses);
      setTrips(empty.trips);
      setVehicleIssues(vehicleIssuesRef.current);
      pushToast('Cleared sample expense & trip history.', 'info');
    });
  }, [pushToast]);

  const resetDemoHistory = useCallback(() => {
    void loadDemoSeedModule().then((mod) => {
      const fresh = mod.resetDemoToSampleData();
      vehiclesRef.current = fresh.vehicles;
      expensesRef.current = sortExpensesDesc(fresh.expenses);
      tripsRef.current = sortTripsDesc(fresh.trips);
      tireSetsRef.current = fresh.tireSets;
      tireEventsRef.current = sortTireEventsDesc(fresh.tireEvents);
      maintenancePlansRef.current = sortMaintenancePlans(fresh.maintenancePlans);
      vehicleIssuesRef.current = sortVehicleIssuesDesc(fresh.vehicleIssues);
      checklistTemplatesRef.current = sortChecklistTemplates(fresh.checklistTemplates);
      checklistRunsRef.current = sortChecklistRunsDesc(fresh.checklistRuns);
      attachmentsRef.current = fresh.attachments;
      setVehicles(fresh.vehicles);
      setExpenses(expensesRef.current);
      setTrips(tripsRef.current);
      setTireSets(fresh.tireSets);
      setTireEvents(tireEventsRef.current);
      setMaintenancePlans(maintenancePlansRef.current);
      setVehicleIssues(vehicleIssuesRef.current);
      setChecklistTemplates(checklistTemplatesRef.current);
      setChecklistRuns(checklistRunsRef.current);
      setAttachments(fresh.attachments);
      pushToast(
        'Restored 12-month sample history, trailer, trips, tire sets, plans, issues, and checklists.'
      );
    });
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
    syncConflicts,
    resolveSyncConflict,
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
    vehicles,
    expenses,
    trips,
    tireSets,
    tireEvents,
    maintenancePlans,
    vehicleIssues,
    checklistTemplates,
    checklistRuns,
    attachments,
    updateDriverName,
    configureHousehold,
    createLocalHousehold,
    continueInDemoMode,
    disconnectHousehold,
    syncNow,
    scanReceipt,
    getEntityAttachments,
    uploadAttachment,
    deleteAttachment,
    loadAttachmentFile,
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
    addTireSet,
    editTireSet,
    removeTireSet,
    addTireEvent,
    removeTireEvent,
    performSeasonalTireSwap,
    addMaintenancePlanItem,
    editMaintenancePlanItem,
    removeMaintenancePlanItem,
    applyMaintenancePreset,
    addVehicleIssue,
    editVehicleIssue,
    removeVehicleIssue,
    addChecklistTemplate,
    editChecklistTemplate,
    removeChecklistTemplate,
    loadStarterChecklistPresets,
    addChecklistRun,
    editChecklistRun,
    removeChecklistRun,
    exportHouseholdBackupJson,
    importHouseholdBackupJson,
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
