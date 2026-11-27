import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import {
  browserPopupRedirectResolver,
  createUserWithEmailAndPassword,
  getRedirectResult,
  onAuthStateChanged,
  sendEmailVerification,
  signInWithEmailAndPassword,
  signInWithPopup,
  signInWithRedirect,
  signOut,
  updateProfile,
  type User,
} from 'firebase/auth';
import {
  auth,
  ensurePersistentAuth,
  firebaseConfig,
  googleProvider,
  isFirebaseConfigured,
} from '../firebase';
import {
  clearPendingGoogleRedirect,
  detectAuthEnvironment,
  formatGoogleAuthError,
  getPendingGoogleRedirect,
  markPendingGoogleRedirect,
  shouldFallbackToRedirect,
  type AuthEnvironment,
  type GoogleSignInMethod,
} from '../utils/authEnvironment';
import {
  batchAssignExpensesToTripInCloud,
  batchImportExpensesToCloud,
  clearDemoExpensesOnly,
  createExpenseInCloud,
  createTripInCloud,
  createVehicleInCloud,
  deleteExpenseInCloud,
  deleteTripInCloud,
  deleteVehicleInCloud,
  ensureHouseholdGarage,
  loadDemoState,
  normalizeEmail,
  resetDemoToSampleData,
  saveDemoState,
  SHARED_GARAGE_ID,
  sortTripsList,
  subscribeExpenses,
  subscribeGarage,
  subscribeTrips,
  subscribeVehicles,
  syncHouseholdMemberAccess,
  updateExpenseInCloud,
  updateGarageAccessInCloud,
  updateTripInCloud,
  updateVehicleInCloud,
  upsertUserProfile,
} from '../services/firestore';
import { DEMO_GARAGE_ID, DEMO_OWNER_ID } from '../data/demoSeed';
import { useOnlineStatus } from '../hooks/usePWAInstall';
import type {
  DataMode,
  Expense,
  ExpenseDraft,
  Garage,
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

interface AppContextValue {
  // Theme & Telemetry Preferences
  theme: 'light' | 'dark';
  themePreference: ThemePreference;
  setThemePreference: (pref: ThemePreference) => void;
  toggleTheme: () => void;
  autoCaptureGps: boolean;
  setAutoCaptureGps: (enabled: boolean) => void;
  // Data Mode & Auth
  mode: DataMode;
  setMode: (mode: DataMode) => void;
  isFirebaseReady: boolean;
  user: User | null;
  authLoading: boolean;
  authEnvironment: AuthEnvironment;
  completingGoogleRedirect: boolean;
  authRedirectError: string | null;
  clearAuthRedirectError: () => void;
  needsEmailVerification: boolean;
  driverDisplayName: string;
  // Connectivity & Sync
  isOnline: boolean;
  hasPendingWrites: boolean;
  dataLoading: boolean;
  syncError: string | null;
  // Entities
  garage: Garage | null;
  vehicles: Vehicle[];
  expenses: Expense[];
  trips: Trip[];
  // Auth actions
  signInGoogle: (options?: { method?: 'auto' | GoogleSignInMethod }) => Promise<GoogleSignInMethod>;
  signInEmail: (email: string, password: string) => Promise<void>;
  signUpEmail: (name: string, email: string, password: string) => Promise<void>;
  refreshVerification: () => Promise<boolean>;
  resendVerification: () => Promise<void>;
  logout: () => Promise<void>;
  // Data actions
  addExpense: (draft: ExpenseDraft) => Promise<void>;
  addExpensesBatch: (
    drafts: ExpenseDraft[],
    onProgress?: (completed: number, total: number) => void
  ) => Promise<number>;
  editExpense: (expenseId: string, draft: ExpenseDraft) => Promise<void>;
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
  syncHouseholdNow: () => Promise<void>;
  inviteHouseholdEmail: (email: string) => Promise<void>;
  removeInvitedEmail: (email: string) => Promise<void>;
  revokeHouseholdMember: (memberUid: string) => Promise<void>;
  // Toasts
  toasts: ToastMessage[];
  pushToast: (text: string, variant?: ToastMessage['variant']) => void;
  dismissToast: (id: string) => void;
}

const THEME_STORAGE_KEY = 'rigstats_theme_v1';
const MODE_STORAGE_KEY = 'rigstats_mode_v1';
const AUTO_GPS_STORAGE_KEY = 'rigstats_auto_gps_v1';

const AppContext = createContext<AppContextValue | null>(null);

function getSystemDarkPreference(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return false;
  }
  return window.matchMedia('(prefers-color-scheme: dark)').matches;
}

export const AppProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const isOnline = useOnlineStatus();

  const [themePreference, setThemePreferenceState] = useState<ThemePreference>(() => {
    try {
      const stored = localStorage.getItem(THEME_STORAGE_KEY);
      if (stored === 'dark' || stored === 'light' || stored === 'system') return stored;
    } catch {
      // ignore storage errors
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

  const [mode, setModeState] = useState<DataMode>(() => {
    try {
      const stored = localStorage.getItem(MODE_STORAGE_KEY);
      if (stored === 'cloud' && isFirebaseConfigured) return 'cloud';
    } catch {
      // ignore
    }
    return 'demo';
  });

  const authEnvironment = useMemo(() => detectAuthEnvironment(firebaseConfig.authDomain), []);
  const [user, setUser] = useState<User | null>(null);
  const [authLoading, setAuthLoading] = useState<boolean>(isFirebaseConfigured);
  const [completingGoogleRedirect, setCompletingGoogleRedirect] = useState<boolean>(() =>
    Boolean(isFirebaseConfigured && getPendingGoogleRedirect())
  );
  const [authRedirectError, setAuthRedirectError] = useState<string | null>(null);
  const [garage, setGarage] = useState<Garage | null>(null);
  const [vehicles, setVehicles] = useState<Vehicle[]>([]);
  const [expenses, setExpenses] = useState<Expense[]>([]);
  const [trips, setTrips] = useState<Trip[]>([]);
  const [vehiclesPending, setVehiclesPending] = useState(false);
  const [expensesPending, setExpensesPending] = useState(false);
  const [tripsPending, setTripsPending] = useState(false);
  const [dataLoading, setDataLoading] = useState(false);
  const [syncError, setSyncError] = useState<string | null>(null);
  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  const clearAuthRedirectError = useCallback(() => {
    setAuthRedirectError(null);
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
      if (nextMode === 'cloud' && !isFirebaseConfigured) {
        pushToast('Firebase credentials are not configured. Staying in Demo Mode.', 'error');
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
    [pushToast]
  );

  // Firebase Auth listener + Google redirect completion on reload (PWA / mobile / popup fallback)
  useEffect(() => {
    if (!auth || !isFirebaseConfigured) {
      setAuthLoading(false);
      setCompletingGoogleRedirect(false);
      return;
    }

    const activeAuth = auth;
    let cancelled = false;
    let handledInitialRestore = false;
    let authStateSettled = false;
    let redirectSettled = false;

    const finishLoadingIfReady = () => {
      if (!cancelled && authStateSettled && redirectSettled) {
        setAuthLoading(false);
      }
    };

    const unsub = onAuthStateChanged(activeAuth, (fbUser) => {
      if (cancelled) return;
      setUser(fbUser);
      authStateSettled = true;
      finishLoadingIfReady();

      if (!handledInitialRestore) {
        handledInitialRestore = true;
        if (fbUser) {
          try {
            const explicitMode = localStorage.getItem(MODE_STORAGE_KEY);
            if (explicitMode !== 'demo') {
              setModeState('cloud');
              localStorage.setItem(MODE_STORAGE_KEY, 'cloud');
            }
          } catch {
            setModeState('cloud');
          }
        }
      }
    });

    const resolveRedirect = async () => {
      const pendingRedirect = getPendingGoogleRedirect();
      if (pendingRedirect) {
        setCompletingGoogleRedirect(true);
      }

      try {
        const result = await getRedirectResult(activeAuth, browserPopupRedirectResolver);
        if (cancelled) return;

        if (result?.user) {
          clearPendingGoogleRedirect();
          setAuthRedirectError(null);
          setModeState('cloud');
          try {
            localStorage.setItem(MODE_STORAGE_KEY, 'cloud');
          } catch {
            // ignore storage errors
          }
          pushToast('Signed in with Google — persistent Cloud Sync active.');
        } else if (pendingRedirect) {
          await activeAuth.authStateReady();
          if (cancelled) return;
          clearPendingGoogleRedirect();

          if (activeAuth.currentUser) {
            setAuthRedirectError(null);
            setModeState('cloud');
            try {
              localStorage.setItem(MODE_STORAGE_KEY, 'cloud');
            } catch {
              // ignore storage errors
            }
          } else {
            const msg = authEnvironment.isSameOriginAuthDomain
              ? 'Google redirect sign-in did not complete. Please try again or sign in with Email & Password.'
              : 'Google redirect sign-in returned without a session. Your browser may be blocking cross-site sign-in storage in this mode — try Popup Sign-In below or sign in with Email & Password.';
            setAuthRedirectError(msg);
            pushToast('Google redirect sign-in could not complete. See Settings to retry.', 'error');
          }
        }
      } catch (err) {
        if (cancelled) return;
        clearPendingGoogleRedirect();
        if (pendingRedirect) {
          const msg = formatGoogleAuthError(err, authEnvironment);
          setAuthRedirectError(msg);
          pushToast(msg, 'error');
        }
      } finally {
        if (!cancelled) {
          setCompletingGoogleRedirect(false);
          redirectSettled = true;
          finishLoadingIfReady();
        }
      }
    };

    void resolveRedirect();

    return () => {
      cancelled = true;
      unsub();
    };
  }, [authEnvironment, pushToast]);

  const needsEmailVerification = Boolean(
    mode === 'cloud' && user && !user.emailVerified
  );

  // Demo Mode loader
  useEffect(() => {
    if (mode !== 'demo') return;
    setSyncError(null);
    setVehiclesPending(false);
    setExpensesPending(false);
    setTripsPending(false);
    setDataLoading(false);
    const { vehicles: demoVehicles, expenses: demoExpenses, trips: demoTrips } = loadDemoState();
    setGarage({
      id: DEMO_GARAGE_ID,
      name: 'Demo Household Garage',
      ownerId: DEMO_OWNER_ID,
      memberUids: [DEMO_OWNER_ID],
    });
    setVehicles(demoVehicles);
    setExpenses(demoExpenses);
    setTrips(demoTrips);
  }, [mode]);

  // Cloud Firestore real-time subscriptions (strictly gated on auth ready + verified user)
  useEffect(() => {
    if (mode !== 'cloud') return;
    if (authLoading) return;

    if (!user || !user.emailVerified) {
      setGarage(null);
      setVehicles([]);
      setExpenses([]);
      setTrips([]);
      setDataLoading(false);
      return;
    }

    let cancelled = false;
    let unsubGarage: (() => void) | null = null;
    let unsubVehicles: (() => void) | null = null;
    let unsubExpenses: (() => void) | null = null;
    let unsubTrips: (() => void) | null = null;

    setDataLoading(true);
    setSyncError(null);

    const bootstrap = async () => {
      try {
        const activeGarage = await ensureHouseholdGarage(user.uid, user.email || '');
        await upsertUserProfile({
          uid: user.uid,
          displayName: user.displayName || user.email?.split('@')[0] || 'Driver',
          email: user.email || '',
          activeGarageId: activeGarage.id,
        });

        if (cancelled) return;
        setGarage(activeGarage);

        unsubGarage = subscribeGarage(
          SHARED_GARAGE_ID,
          (g) => {
            if (!cancelled && g) setGarage(g);
          },
          (err) => {
            if (!cancelled) setSyncError(err.message);
          }
        );

        unsubVehicles = subscribeVehicles(
          user.uid,
          (list, pending) => {
            if (!cancelled) {
              setVehicles(list);
              setVehiclesPending(pending);
              setDataLoading(false);
            }
          },
          (err) => {
            if (!cancelled) {
              setSyncError(err.message);
              setDataLoading(false);
            }
          }
        );

        unsubExpenses = subscribeExpenses(
          user.uid,
          (list, pending) => {
            if (!cancelled) {
              setExpenses(list);
              setExpensesPending(pending);
              setDataLoading(false);
            }
          },
          (err) => {
            if (!cancelled) {
              setSyncError(err.message);
              setDataLoading(false);
            }
          }
        );

        unsubTrips = subscribeTrips(
          user.uid,
          (list, pending) => {
            if (!cancelled) {
              setTrips(list);
              setTripsPending(pending);
            }
          },
          (err) => {
            if (!cancelled) {
              setSyncError(err.message);
            }
          }
        );
      } catch (err) {
        if (!cancelled) {
          setSyncError(err instanceof Error ? err.message : 'Failed to connect to household garage.');
          setDataLoading(false);
        }
      }
    };

    void bootstrap();

    return () => {
      cancelled = true;
      unsubGarage?.();
      unsubVehicles?.();
      unsubExpenses?.();
      unsubTrips?.();
    };
  }, [mode, authLoading, user]);

  // Automatically propagate updated household memberUids (joins or revocations) when online
  useEffect(() => {
    if (mode !== 'cloud' || !garage || !user?.emailVerified || !isOnline) return;
    const targetKey = [...garage.memberUids].sort().join(',');
    const needsSync =
      vehicles.some((v) => [...v.memberUids].sort().join(',') !== targetKey) ||
      expenses.some((e) => [...e.memberUids].sort().join(',') !== targetKey) ||
      trips.some((t) => [...t.memberUids].sort().join(',') !== targetKey);
    if (needsSync) {
      void syncHouseholdMemberAccess(garage, vehicles, expenses, trips).catch((err) => {
        console.error('Background household access sync skipped:', err);
      });
    }
  }, [mode, garage, vehicles, expenses, trips, user, isOnline]);

  const driverDisplayName = useMemo(() => {
    if (mode === 'cloud' && user) {
      return user.displayName || user.email?.split('@')[0] || 'Driver';
    }
    return 'Michael (Demo)';
  }, [mode, user]);

  // --- Auth Actions ---
  const signInGoogle = useCallback(
    async (options?: { method?: 'auto' | GoogleSignInMethod }): Promise<GoogleSignInMethod> => {
      if (!auth) throw new Error('Firebase Auth is not initialized.');
      if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        throw new Error(
          'You are currently offline. Connect to the internet to sign in with Google.'
        );
      }

      setAuthRedirectError(null);
      const env = detectAuthEnvironment(firebaseConfig.authDomain);
      const requestedMethod = options?.method ?? 'auto';
      const useRedirectFirst =
        requestedMethod === 'redirect' ||
        (requestedMethod === 'auto' && env.preferredGoogleMethod === 'redirect');

      if (useRedirectFirst) {
        if (!env.canFallbackToRedirect) {
          throw new Error(
            'Redirect sign-in is not supported inside an embedded view. Use popup sign-in, or open the app directly in its own browser tab.'
          );
        }
        markPendingGoogleRedirect(requestedMethod === 'redirect' ? 'manual' : 'preferred');
        try {
          await signInWithRedirect(auth, googleProvider, browserPopupRedirectResolver);
          return 'redirect';
        } catch (err) {
          clearPendingGoogleRedirect();
          throw new Error(formatGoogleAuthError(err, env));
        }
      }

      // IMPORTANT: Call signInWithPopup synchronously (no preceding await) so mobile browsers,
      // Safari, and installed PWAs preserve the user-gesture token and allow the popup window.
      // Persistence is already configured at initializeAuth() time.
      try {
        await signInWithPopup(auth, googleProvider, browserPopupRedirectResolver);
        clearPendingGoogleRedirect();
        setMode('cloud');
        pushToast('Signed in with Google — persistent Cloud Sync active.');
        return 'popup';
      } catch (err) {
        if (
          requestedMethod === 'auto' &&
          shouldFallbackToRedirect(err) &&
          env.canFallbackToRedirect
        ) {
          markPendingGoogleRedirect('fallback');
          pushToast('Popup was blocked — continuing with Google redirect…', 'info');
          try {
            await signInWithRedirect(auth, googleProvider, browserPopupRedirectResolver);
            return 'redirect';
          } catch (redirectErr) {
            clearPendingGoogleRedirect();
            throw new Error(formatGoogleAuthError(redirectErr, env));
          }
        }
        throw new Error(formatGoogleAuthError(err, env));
      }
    },
    [setMode, pushToast]
  );

  const signInEmail = useCallback(
    async (email: string, password: string) => {
      if (!auth) throw new Error('Firebase Auth is not initialized.');
      await ensurePersistentAuth();
      await signInWithEmailAndPassword(auth, email.trim(), password);
      setMode('cloud');
      pushToast('Signed in to persistent Cloud Sync.');
    },
    [setMode, pushToast]
  );

  const signUpEmail = useCallback(
    async (name: string, email: string, password: string) => {
      if (!auth) throw new Error('Firebase Auth is not initialized.');
      await ensurePersistentAuth();
      const cred = await createUserWithEmailAndPassword(auth, email.trim(), password);
      if (name.trim()) {
        await updateProfile(cred.user, { displayName: name.trim().slice(0, 80) });
      }
      await sendEmailVerification(cred.user);
      setMode('cloud');
      pushToast('Account created. Please verify your email link to enable cloud writes.', 'info');
    },
    [setMode, pushToast]
  );

  const refreshVerification = useCallback(async () => {
    if (!auth?.currentUser) return false;
    await auth.currentUser.reload();
    const verified = Boolean(auth.currentUser.emailVerified);
    setUser({ ...auth.currentUser } as User);
    if (verified) {
      pushToast('Email verified! Syncing your household garage.');
    }
    return verified;
  }, [pushToast]);

  const resendVerification = useCallback(async () => {
    if (!auth?.currentUser) return;
    await sendEmailVerification(auth.currentUser);
    pushToast('Verification email resent.', 'info');
  }, [pushToast]);

  const logout = useCallback(async () => {
    clearPendingGoogleRedirect();
    setAuthRedirectError(null);
    if (auth) {
      await signOut(auth);
    }
    setMode('demo');
    pushToast('Signed out. Switched back to Demo Mode.', 'info');
  }, [setMode, pushToast]);

  // --- Expense CRUD ---
  const addExpense = useCallback(
    async (draft: ExpenseDraft) => {
      if (mode === 'demo') {
        const now = new Date().toISOString();
        const next: Expense = {
          ...draft,
          id: `demo-exp-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          garageId: DEMO_GARAGE_ID,
          ownerId: DEMO_OWNER_ID,
          memberUids: [DEMO_OWNER_ID],
          submittedBy: draft.submittedBy || driverDisplayName,
          submittedByUid: DEMO_OWNER_ID,
          createdAt: now,
          updatedAt: now,
        };
        setExpenses((prev) => {
          const updated = [next, ...prev].sort((a, b) => {
            const cmp = b.date.localeCompare(a.date);
            if (cmp !== 0) return cmp;
            const timeCmp = (b.time || '').localeCompare(a.time || '');
            return timeCmp !== 0 ? timeCmp : b.odometer - a.odometer;
          });
          saveDemoState(vehicles, updated, trips);
          return updated;
        });
        pushToast('Expense saved locally.');
        return;
      }

      if (!garage || !user) throw new Error('Sign in to save expenses to Cloud Sync.');
      await createExpenseInCloud(
        { ...draft, submittedBy: draft.submittedBy || driverDisplayName },
        garage,
        user.uid
      );
      pushToast(isOnline ? 'Expense saved & synced.' : 'Saved offline — queued for sync.');
    },
    [mode, garage, user, vehicles, trips, driverDisplayName, isOnline, pushToast]
  );

  const addExpensesBatch = useCallback(
    async (
      drafts: ExpenseDraft[],
      onProgress?: (completed: number, total: number) => void
    ): Promise<number> => {
      if (drafts.length === 0) return 0;

      if (mode === 'demo') {
        const now = new Date().toISOString();
        const created: Expense[] = drafts.map((d, idx) => ({
          ...d,
          id: `demo-imp-${Date.now()}-${idx}`,
          garageId: DEMO_GARAGE_ID,
          ownerId: DEMO_OWNER_ID,
          memberUids: [DEMO_OWNER_ID],
          submittedBy: d.submittedBy || driverDisplayName,
          submittedByUid: DEMO_OWNER_ID,
          createdAt: now,
          updatedAt: now,
        }));
        onProgress?.(created.length, created.length);
        setExpenses((prev) => {
          const merged = [...created, ...prev].sort((a, b) => {
            const cmp = b.date.localeCompare(a.date);
            if (cmp !== 0) return cmp;
            const timeCmp = (b.time || '').localeCompare(a.time || '');
            return timeCmp !== 0 ? timeCmp : b.odometer - a.odometer;
          });
          saveDemoState(vehicles, merged, trips);
          return merged;
        });
        pushToast(`Imported ${created.length} entries locally.`);
        return created.length;
      }

      if (!garage || !user) throw new Error('Sign in to import into Cloud Sync.');
      const count = await batchImportExpensesToCloud(drafts, garage, user.uid, onProgress);
      pushToast(`Imported ${count} entries to Firestore.`);
      return count;
    },
    [mode, garage, user, vehicles, trips, driverDisplayName, pushToast]
  );

  const editExpense = useCallback(
    async (expenseId: string, draft: ExpenseDraft) => {
      if (mode === 'demo') {
        const now = new Date().toISOString();
        setExpenses((prev) => {
          const updated = prev
            .map((e) => {
              if (e.id !== expenseId) return e;
              const next: Expense = { ...e, ...draft, updatedAt: now };
              if (!draft.tripId || (draft.type !== 'fuel' && draft.type !== 'operating')) {
                delete next.tripId;
              }
              return next;
            })
            .sort((a, b) => {
              const cmp = b.date.localeCompare(a.date);
              if (cmp !== 0) return cmp;
              const timeCmp = (b.time || '').localeCompare(a.time || '');
              return timeCmp !== 0 ? timeCmp : b.odometer - a.odometer;
            });
          saveDemoState(vehicles, updated, trips);
          return updated;
        });
        pushToast('Expense updated.');
        return;
      }

      const existing = expenses.find((e) => e.id === expenseId);
      if (!existing) return;
      await updateExpenseInCloud(expenseId, draft, existing);
      pushToast('Expense updated.');
    },
    [mode, vehicles, expenses, trips, pushToast]
  );

  const removeExpense = useCallback(
    async (expenseId: string) => {
      if (mode === 'demo') {
        setExpenses((prev) => {
          const updated = prev.filter((e) => e.id !== expenseId);
          saveDemoState(vehicles, updated, trips);
          return updated;
        });
        pushToast('Expense deleted.', 'info');
        return;
      }

      await deleteExpenseInCloud(expenseId);
      pushToast('Expense deleted.', 'info');
    },
    [mode, vehicles, trips, pushToast]
  );

  // --- Vehicle CRUD ---
  const addVehicle = useCallback(
    async (draft: VehicleDraft) => {
      if (mode === 'demo') {
        const now = new Date().toISOString();
        const next: Vehicle = {
          ...draft,
          id: `demo-veh-${Date.now()}`,
          garageId: DEMO_GARAGE_ID,
          ownerId: DEMO_OWNER_ID,
          memberUids: [DEMO_OWNER_ID],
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

      if (!garage) throw new Error('Sign in to add vehicles.');
      await createVehicleInCloud(draft, garage);
      pushToast(`Added ${draft.name}.`);
    },
    [mode, garage, expenses, trips, pushToast]
  );

  const editVehicle = useCallback(
    async (vehicleId: string, draft: Partial<VehicleDraft>) => {
      if (mode === 'demo') {
        const now = new Date().toISOString();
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

      await updateVehicleInCloud(vehicleId, draft);
      pushToast('Vehicle updated.');
    },
    [mode, expenses, trips, pushToast]
  );

  const removeVehicle = useCallback(
    async (vehicleId: string) => {
      if (mode === 'demo') {
        setVehicles((prev) => {
          const updated = prev.filter((v) => v.id !== vehicleId);
          saveDemoState(updated, expenses, trips);
          return updated;
        });
        pushToast('Vehicle removed.', 'info');
        return;
      }

      await deleteVehicleInCloud(vehicleId);
      pushToast('Vehicle removed.', 'info');
    },
    [mode, expenses, trips, pushToast]
  );

  // --- Trip CRUD & Batch Assignment ---
  const addTrip = useCallback(
    async (draft: TripDraft): Promise<string> => {
      if (mode === 'demo') {
        const now = new Date().toISOString();
        const id = `demo-trip-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
        const next: Trip = {
          ...draft,
          id,
          garageId: DEMO_GARAGE_ID,
          ownerId: DEMO_OWNER_ID,
          memberUids: [DEMO_OWNER_ID],
          createdAt: now,
          updatedAt: now,
        };
        setTrips((prev) => {
          const updated = sortTripsList([next, ...prev]);
          saveDemoState(vehicles, expenses, updated);
          return updated;
        });
        pushToast(`Created trip "${draft.name}".`);
        return id;
      }

      if (!garage) throw new Error('Sign in to create trips in Cloud Sync.');
      const id = await createTripInCloud(draft, garage);
      pushToast(`Created trip "${draft.name}".`);
      return id;
    },
    [mode, garage, vehicles, expenses, pushToast]
  );

  const editTrip = useCallback(
    async (tripId: string, draft: Partial<TripDraft>) => {
      if (mode === 'demo') {
        const now = new Date().toISOString();
        setTrips((prev) => {
          const updated = sortTripsList(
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
      await updateTripInCloud(tripId, draft, existing);
      pushToast('Trip updated.');
    },
    [mode, vehicles, expenses, trips, pushToast]
  );

  const removeTrip = useCallback(
    async (tripId: string) => {
      const linkedIds = expenses.filter((e) => e.tripId === tripId).map((e) => e.id);

      if (mode === 'demo') {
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

      await deleteTripInCloud(tripId, linkedIds);
      pushToast('Trip deleted. Linked expenses kept in ledger.', 'info');
    },
    [mode, vehicles, expenses, trips, pushToast]
  );

  const assignExpensesToTrip = useCallback(
    async (expenseIds: string[], tripId: string): Promise<number> => {
      if (expenseIds.length === 0) return 0;

      if (mode === 'demo') {
        const idSet = new Set(expenseIds);
        const now = new Date().toISOString();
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

      const count = await batchAssignExpensesToTripInCloud(expenseIds, tripId);
      pushToast(`Assigned ${count} record${count === 1 ? '' : 's'} to trip.`);
      return count;
    },
    [mode, vehicles, trips, pushToast]
  );

  const unassignExpenseFromTrip = useCallback(
    async (expenseId: string) => {
      if (mode === 'demo') {
        const now = new Date().toISOString();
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

      await batchAssignExpensesToTripInCloud([expenseId], null);
      pushToast('Removed stop from trip.', 'info');
    },
    [mode, vehicles, trips, pushToast]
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
    setExpenses(fresh.expenses);
    setTrips(fresh.trips);
    pushToast('Restored 12-month sample history & trips.');
  }, [pushToast]);

  const syncHouseholdNow = useCallback(async () => {
    if (mode !== 'cloud' || !garage) return;
    const updated = await syncHouseholdMemberAccess(garage, vehicles, expenses, trips);
    pushToast(
      updated > 0
        ? `Synced household access across ${updated} records.`
        : 'All household records are already synced.',
      'info'
    );
  }, [mode, garage, vehicles, expenses, trips, pushToast]);

  const inviteHouseholdEmail = useCallback(
    async (rawEmail: string) => {
      if (mode !== 'cloud' || !garage || !user || garage.ownerId !== user.uid) return;
      const email = normalizeEmail(rawEmail);
      if (!email) {
        pushToast('Enter a valid email address.', 'error');
        return;
      }
      const existing = garage.allowedEmails || [];
      if (existing.includes(email)) {
        pushToast(`${email} is already invited.`, 'info');
        return;
      }
      if (existing.length >= 10) {
        pushToast('Maximum of 10 invited household emails reached.', 'error');
        return;
      }
      await updateGarageAccessInCloud(garage.id, { allowedEmails: [...existing, email] });
      pushToast(`Invited ${email} to ${garage.name}.`);
    },
    [mode, garage, user, pushToast]
  );

  const removeInvitedEmail = useCallback(
    async (emailToRemove: string) => {
      if (mode !== 'cloud' || !garage || !user || garage.ownerId !== user.uid) return;
      const target = emailToRemove.toLowerCase();
      if (user.email && target === user.email.toLowerCase()) {
        pushToast('Garage owner email cannot be removed.', 'info');
        return;
      }
      const next = (garage.allowedEmails || []).filter((e) => e.toLowerCase() !== target);
      await updateGarageAccessInCloud(garage.id, { allowedEmails: next });
      pushToast(`Removed ${target} from invite allowlist.`, 'info');
    },
    [mode, garage, user, pushToast]
  );

  const revokeHouseholdMember = useCallback(
    async (memberUid: string) => {
      if (mode !== 'cloud' || !garage || !user || garage.ownerId !== user.uid) return;
      if (memberUid === garage.ownerId) {
        pushToast('Garage owner cannot be revoked.', 'info');
        return;
      }
      const nextMembers = garage.memberUids.filter((id) => id !== memberUid);
      await updateGarageAccessInCloud(garage.id, { memberUids: nextMembers });
      const updatedGarage: Garage = { ...garage, memberUids: nextMembers };
      await syncHouseholdMemberAccess(updatedGarage, vehicles, expenses, trips);
      pushToast('Revoked driver access across all garage records.', 'info');
    },
    [mode, garage, user, vehicles, expenses, trips, pushToast]
  );

  const value: AppContextValue = {
    theme,
    themePreference,
    setThemePreference,
    toggleTheme,
    autoCaptureGps,
    setAutoCaptureGps,
    mode,
    setMode,
    isFirebaseReady: isFirebaseConfigured,
    user,
    authLoading,
    authEnvironment,
    completingGoogleRedirect,
    authRedirectError,
    clearAuthRedirectError,
    needsEmailVerification,
    driverDisplayName,
    isOnline,
    hasPendingWrites: vehiclesPending || expensesPending || tripsPending,
    dataLoading,
    syncError,
    garage,
    vehicles,
    expenses,
    trips,
    signInGoogle,
    signInEmail,
    signUpEmail,
    refreshVerification,
    resendVerification,
    logout,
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
    syncHouseholdNow,
    inviteHouseholdEmail,
    removeInvitedEmail,
    revokeHouseholdMember,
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
