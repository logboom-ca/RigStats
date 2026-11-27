import { initializeApp, getApps, getApp, type FirebaseApp } from 'firebase/app';
import {
  browserLocalPersistence,
  browserPopupRedirectResolver,
  browserSessionPersistence,
  getAuth,
  GoogleAuthProvider,
  indexedDBLocalPersistence,
  initializeAuth,
  setPersistence,
  type Auth,
} from 'firebase/auth';
import {
  doc,
  getDocFromServer,
  getFirestore,
  initializeFirestore,
  persistentLocalCache,
  persistentMultipleTabManager,
  type Firestore,
} from 'firebase/firestore';
import appletConfig from '../firebase-applet-config.json';

interface ResolvedFirebaseConfig {
  apiKey: string;
  authDomain: string;
  projectId: string;
  storageBucket: string;
  messagingSenderId: string;
  appId: string;
  firestoreDatabaseId?: string;
}

function resolveFirebaseConfig(): ResolvedFirebaseConfig {
  const env = import.meta.env;
  const hasEnvOverride = Boolean(env.VITE_FIREBASE_API_KEY && env.VITE_FIREBASE_PROJECT_ID);

  if (hasEnvOverride) {
    return {
      apiKey: String(env.VITE_FIREBASE_API_KEY),
      authDomain: String(env.VITE_FIREBASE_AUTH_DOMAIN || ''),
      projectId: String(env.VITE_FIREBASE_PROJECT_ID),
      storageBucket: String(env.VITE_FIREBASE_STORAGE_BUCKET || ''),
      messagingSenderId: String(env.VITE_FIREBASE_MESSAGING_SENDER_ID || ''),
      appId: String(env.VITE_FIREBASE_APP_ID || ''),
      firestoreDatabaseId: env.VITE_FIREBASE_DATABASE_ID
        ? String(env.VITE_FIREBASE_DATABASE_ID)
        : undefined,
    };
  }

  return {
    apiKey: appletConfig.apiKey || '',
    authDomain: appletConfig.authDomain || '',
    projectId: appletConfig.projectId || '',
    storageBucket: appletConfig.storageBucket || '',
    messagingSenderId: appletConfig.messagingSenderId || '',
    appId: appletConfig.appId || '',
    firestoreDatabaseId: appletConfig.firestoreDatabaseId || undefined,
  };
}

export const firebaseConfig = resolveFirebaseConfig();

export const isFirebaseConfigured = Boolean(
  firebaseConfig.apiKey &&
    firebaseConfig.projectId &&
    firebaseConfig.projectId !== 'remixed-project-id'
);

let appInstance: FirebaseApp | null = null;
let dbInstance: Firestore | null = null;
let authInstance: Auth | null = null;

if (isFirebaseConfigured) {
  appInstance = getApps().length > 0 ? getApp() : initializeApp(firebaseConfig);

  // Explicitly prioritize IndexedDB persistence (with localStorage and session fallbacks)
  // for offline-first PWA sessions so signInWithPopup can run synchronously inside click handlers
  try {
    authInstance = initializeAuth(appInstance, {
      persistence: [
        indexedDBLocalPersistence,
        browserLocalPersistence,
        browserSessionPersistence,
      ],
      popupRedirectResolver: browserPopupRedirectResolver,
    });
  } catch {
    authInstance = getAuth(appInstance);
  }

  // Initialize Firestore with multi-tab IndexedDB persistent local cache for true offline-first PWA behavior
  try {
    dbInstance = initializeFirestore(
      appInstance,
      {
        localCache: persistentLocalCache({
          tabManager: persistentMultipleTabManager(),
        }),
      },
      firebaseConfig.firestoreDatabaseId
    );
  } catch {
    // Fallback if Firestore was already initialized during a hot module reload
    dbInstance = firebaseConfig.firestoreDatabaseId
      ? getFirestore(appInstance, firebaseConfig.firestoreDatabaseId)
      : getFirestore(appInstance);
  }
}

export const app = appInstance;
export const db = dbInstance;
export const auth = authInstance;

export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });

/**
 * Guarantees IndexedDB (or localStorage fallback) persistence is active for Email/Password
 * sign-in flows. Avoid awaiting this immediately before signInWithPopup, because an async
 * boundary breaks synchronous user-gesture popup allowance on mobile Safari and PWAs.
 */
export async function ensurePersistentAuth(): Promise<void> {
  if (!auth) return;
  try {
    await setPersistence(auth, indexedDBLocalPersistence);
  } catch {
    try {
      await setPersistence(auth, browserLocalPersistence);
    } catch {
      // Fall back to default browser persistence if storage is restricted
    }
  }
}

/**
 * Startup connectivity validation required to detect misconfigured Firebase projects
 * or offline-initialization issues early without leaking permissions.
 */
export async function testConnection(): Promise<void> {
  if (!db) return;
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration: client appears offline.');
    }
    // Permission-denied on /test/connection is expected and confirms server reachability.
  }
}

if (typeof window !== 'undefined' && isFirebaseConfigured) {
  void testConnection();
}
