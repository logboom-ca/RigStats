import { useCallback, useEffect, useState } from 'react';

export interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

const DISMISS_STORAGE_KEY = 'rigstats_pwa_install_dismissed_at_v1';
const DISMISS_COOLDOWN_MS = 7 * 24 * 60 * 60 * 1000; // 7 days

// Module-level shared reactive store so PWAInstallButton and PWAInstallPrompt
// always stay in sync and never miss `beforeinstallprompt`.
let capturedDeferredPrompt: BeforeInstallPromptEvent | null = null;
let capturedInstalled = false;
let capturedDismissed = false;
let capturedInstalling = false;
let capturedIOSGuideOpen = false;
let listenersInitialized = false;
const subscribers = new Set<() => void>();

function notifySubscribers() {
  for (const listener of subscribers) {
    listener();
  }
}

function detectStandalone(): boolean {
  if (typeof window === 'undefined') return false;
  return (
    window.matchMedia('(display-mode: standalone)').matches ||
    window.matchMedia('(display-mode: minimal-ui)').matches ||
    (window.navigator as unknown as { standalone?: boolean }).standalone === true ||
    document.referrer.startsWith('android-app://')
  );
}

function detectIOS(): boolean {
  if (typeof window === 'undefined') return false;
  const ua = window.navigator.userAgent.toLowerCase();
  const isClassicIOS = /iphone|ipad|ipod/.test(ua);
  // iPadOS 13+ reports Macintosh with touch points
  const isIPadOS =
    window.navigator.platform === 'MacIntel' && (window.navigator.maxTouchPoints || 0) > 1;
  return isClassicIOS || isIPadOS;
}

function readDismissedState(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    const raw = window.localStorage.getItem(DISMISS_STORAGE_KEY);
    if (!raw) return false;
    const ts = Number(raw);
    if (!Number.isFinite(ts)) return false;
    return Date.now() - ts < DISMISS_COOLDOWN_MS;
  } catch {
    return false;
  }
}

export function initPWAInstallListeners(): void {
  if (typeof window === 'undefined' || listenersInitialized) return;
  listenersInitialized = true;
  capturedInstalled = detectStandalone();
  capturedDismissed = readDismissedState();

  window.addEventListener('beforeinstallprompt', (e: Event) => {
    e.preventDefault();
    capturedDeferredPrompt = e as BeforeInstallPromptEvent;
    notifySubscribers();
  });

  window.addEventListener('appinstalled', () => {
    capturedInstalled = true;
    capturedDeferredPrompt = null;
    capturedInstalling = false;
    capturedIOSGuideOpen = false;
    notifySubscribers();
  });

  const standaloneMedia = window.matchMedia('(display-mode: standalone)');
  const onDisplayModeChange = (e: MediaQueryListEvent) => {
    if (e.matches) {
      capturedInstalled = true;
      capturedDeferredPrompt = null;
      capturedInstalling = false;
      capturedIOSGuideOpen = false;
      notifySubscribers();
    }
  };
  if (typeof standaloneMedia.addEventListener === 'function') {
    standaloneMedia.addEventListener('change', onDisplayModeChange);
  }
}

// Initialize immediately on module load
initPWAInstallListeners();

export function usePWAInstall() {
  const [, forceUpdate] = useState(0);
  const [isIOS] = useState<boolean>(() => detectIOS());

  useEffect(() => {
    initPWAInstallListeners();
    const sync = () => forceUpdate((n) => n + 1);
    subscribers.add(sync);
    sync();
    return () => {
      subscribers.delete(sync);
    };
  }, []);

  const dismissPrompt = useCallback(() => {
    capturedDismissed = true;
    capturedIOSGuideOpen = false;
    try {
      window.localStorage.setItem(DISMISS_STORAGE_KEY, String(Date.now()));
    } catch {
      // ignore storage errors
    }
    notifySubscribers();
  }, []);

  const openIOSGuide = useCallback(() => {
    capturedIOSGuideOpen = true;
    notifySubscribers();
  }, []);

  const closeIOSGuide = useCallback(() => {
    capturedIOSGuideOpen = false;
    notifySubscribers();
  }, []);

  const toggleIOSGuide = useCallback(() => {
    capturedIOSGuideOpen = !capturedIOSGuideOpen;
    notifySubscribers();
  }, []);

  const install = useCallback(async (): Promise<boolean> => {
    if (!capturedDeferredPrompt || capturedInstalling) return false;
    const promptEvent = capturedDeferredPrompt;
    capturedInstalling = true;
    notifySubscribers();
    try {
      await promptEvent.prompt();
      const { outcome } = await promptEvent.userChoice;
      capturedDeferredPrompt = null;
      if (outcome === 'accepted') {
        capturedInstalled = true;
        return true;
      }
      return false;
    } finally {
      capturedInstalling = false;
      notifySubscribers();
    }
  }, []);

  return {
    isInstallable: Boolean(capturedDeferredPrompt),
    isInstalled: capturedInstalled,
    isIOS,
    isDismissed: capturedDismissed,
    isInstalling: capturedInstalling,
    showIOSGuide: capturedIOSGuideOpen,
    openIOSGuide,
    closeIOSGuide,
    toggleIOSGuide,
    dismissPrompt,
    install,
  };
}

export function useOnlineStatus(): boolean {
  const [isOnline, setIsOnline] = useState(
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );

  useEffect(() => {
    const handleOnline = () => setIsOnline(true);
    const handleOffline = () => setIsOnline(false);

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);

    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  return isOnline;
}
