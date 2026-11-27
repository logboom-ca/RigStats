export type GoogleSignInMethod = 'popup' | 'redirect';

export interface AuthEnvironment {
  isStandalonePwa: boolean;
  isMobile: boolean;
  isIOS: boolean;
  isInIframe: boolean;
  isSameOriginAuthDomain: boolean;
  preferredGoogleMethod: GoogleSignInMethod;
  canFallbackToRedirect: boolean;
}

export interface PendingGoogleRedirect {
  startedAt: number;
  reason: 'preferred' | 'fallback' | 'manual';
}

const PENDING_REDIRECT_KEY = 'rigstats_pending_google_redirect_v1';
const PENDING_REDIRECT_TTL_MS = 10 * 60 * 1000; // 10 minutes

const POPUP_FALLBACK_ERROR_CODES = new Set([
  'auth/popup-blocked',
  'auth/operation-not-supported-in-this-environment',
]);

export function detectAuthEnvironment(authDomain?: string): AuthEnvironment {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') {
    return {
      isStandalonePwa: false,
      isMobile: false,
      isIOS: false,
      isInIframe: false,
      isSameOriginAuthDomain: false,
      preferredGoogleMethod: 'popup',
      canFallbackToRedirect: false,
    };
  }

  const nav = navigator as Navigator & {
    standalone?: boolean;
    userAgentData?: { mobile?: boolean };
  };

  const ua = navigator.userAgent || '';

  const isStandalonePwa =
    (typeof window.matchMedia === 'function' &&
      (window.matchMedia('(display-mode: standalone)').matches ||
        window.matchMedia('(display-mode: fullscreen)').matches ||
        window.matchMedia('(display-mode: minimal-ui)').matches)) ||
    nav.standalone === true ||
    document.referrer.startsWith('android-app://');

  const isIOS =
    /iPhone|iPad|iPod/i.test(ua) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

  const isMobile =
    nav.userAgentData?.mobile === true ||
    isIOS ||
    /Android|webOS|BlackBerry|IEMobile|Opera Mini|Mobile/i.test(ua);

  let isInIframe = false;
  try {
    isInIframe = window.self !== window.top;
  } catch {
    isInIframe = true;
  }

  const normalizedAuthDomain = (authDomain || '').trim().toLowerCase();
  const currentHost = window.location.hostname.trim().toLowerCase();
  const isSameOriginAuthDomain = Boolean(
    normalizedAuthDomain && currentHost && currentHost === normalizedAuthDomain
  );

  // Embedded iframes cannot safely perform full-page OAuth redirects (blocked by X-Frame-Options).
  // On mobile or installed PWAs, prefer redirect when authDomain is same-origin (no third-party
  // storage partitioning). When authDomain is cross-origin (e.g. *.firebaseapp.com), use a
  // synchronous user-gesture popup first so modern Safari/Chrome/Firefox storage partitioning
  // does not drop the redirect state, and fall back to redirect automatically if blocked.
  const canFallbackToRedirect = !isInIframe;
  const preferredGoogleMethod: GoogleSignInMethod =
    !isInIframe && (isStandalonePwa || isMobile) && isSameOriginAuthDomain
      ? 'redirect'
      : 'popup';

  return {
    isStandalonePwa,
    isMobile,
    isIOS,
    isInIframe,
    isSameOriginAuthDomain,
    preferredGoogleMethod,
    canFallbackToRedirect,
  };
}

export function markPendingGoogleRedirect(reason: PendingGoogleRedirect['reason']): void {
  try {
    const payload: PendingGoogleRedirect = { startedAt: Date.now(), reason };
    localStorage.setItem(PENDING_REDIRECT_KEY, JSON.stringify(payload));
  } catch {
    // Ignore restricted storage errors
  }
}

export function getPendingGoogleRedirect(): PendingGoogleRedirect | null {
  try {
    const raw = localStorage.getItem(PENDING_REDIRECT_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<PendingGoogleRedirect>;
    if (typeof parsed.startedAt !== 'number') {
      localStorage.removeItem(PENDING_REDIRECT_KEY);
      return null;
    }
    if (Date.now() - parsed.startedAt > PENDING_REDIRECT_TTL_MS) {
      localStorage.removeItem(PENDING_REDIRECT_KEY);
      return null;
    }
    const reason =
      parsed.reason === 'preferred' || parsed.reason === 'fallback' || parsed.reason === 'manual'
        ? parsed.reason
        : 'fallback';
    return { startedAt: parsed.startedAt, reason };
  } catch {
    return null;
  }
}

export function clearPendingGoogleRedirect(): void {
  try {
    localStorage.removeItem(PENDING_REDIRECT_KEY);
  } catch {
    // Ignore restricted storage errors
  }
}

export function getFirebaseAuthErrorCode(error: unknown): string {
  if (typeof error === 'object' && error !== null && 'code' in error) {
    const code = (error as { code?: unknown }).code;
    if (typeof code === 'string') return code;
  }
  return '';
}

export function shouldFallbackToRedirect(error: unknown): boolean {
  const code = getFirebaseAuthErrorCode(error);
  return POPUP_FALLBACK_ERROR_CODES.has(code);
}

export function formatGoogleAuthError(error: unknown, env: AuthEnvironment): string {
  const code = getFirebaseAuthErrorCode(error);
  const host = typeof window !== 'undefined' ? window.location.hostname : '';

  switch (code) {
    case 'auth/popup-blocked':
      if (env.isInIframe) {
        return 'Your browser blocked the Google Sign-In popup inside this embedded view. Allow popups for this site, open the app directly in its own browser tab, or sign in with Email & Password below.';
      }
      return 'Your browser blocked the Google Sign-In popup. Allow popups for this site or use redirect sign-in below.';
    case 'auth/popup-closed-by-user':
      if (env.isStandalonePwa || env.isMobile) {
        return 'The Google Sign-In window closed before finishing. Tap Continue with Google again, or use redirect sign-in below.';
      }
      return 'Google Sign-In was cancelled before completing.';
    case 'auth/cancelled-popup-request':
      return 'A sign-in popup is already open. Complete it or try again.';
    case 'auth/operation-not-supported-in-this-environment':
      return env.isInIframe
        ? 'Popup sign-in is not supported in this embedded browser context. Open the app in a standalone tab or use Email & Password.'
        : 'Popup sign-in is not supported in this browser mode. Use redirect sign-in or Email & Password below.';
    case 'auth/unauthorized-domain':
      return host
        ? `This domain (${host}) is not authorized for Firebase Auth yet. Add it in Firebase Console → Authentication → Settings → Authorized domains.`
        : 'This domain is not authorized for Firebase Auth. Add it under Authorized domains in your Firebase Console.';
    case 'auth/network-request-failed':
      return 'Unable to reach Google Sign-In. Check your internet connection and try again.';
    case 'auth/operation-not-allowed':
      return 'Google Sign-In is not enabled for this Firebase project. Enable it in Firebase Console → Authentication → Sign-in method.';
    default:
      return error instanceof Error ? error.message : 'Google Sign-In failed.';
  }
}
