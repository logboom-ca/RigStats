import React, { useEffect, useRef, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { registerSW } from 'virtual:pwa-register';

const UPDATE_CHECK_INTERVAL_MS = 5 * 60 * 1000; // Check every 5 minutes while active
const RELOAD_GUARD_KEY = 'rigstats_sw_last_reload_ts';

export const PWAUpdateBanner: React.FC = () => {
  const [updating, setUpdating] = useState(false);
  const reloadingRef = useRef(false);

  useEffect(() => {
    if (typeof window === 'undefined' || !('serviceWorker' in navigator)) {
      return;
    }

    // Track whether a controller was already active on initial page load.
    // This ensures first-time SW installation does not trigger an unnecessary reload,
    // while every subsequent version upgrade reloads cleanly and automatically.
    const hadInitialController = Boolean(navigator.serviceWorker.controller);

    const triggerSafeReload = () => {
      if (reloadingRef.current) return;
      try {
        const lastReload = Number(window.sessionStorage.getItem(RELOAD_GUARD_KEY) || '0');
        if (Number.isFinite(lastReload) && Date.now() - lastReload < 8000) {
          return;
        }
        window.sessionStorage.setItem(RELOAD_GUARD_KEY, String(Date.now()));
      } catch {
        // ignore sessionStorage restrictions
      }
      reloadingRef.current = true;
      setUpdating(true);
      window.setTimeout(() => {
        window.location.reload();
      }, 650);
    };

    const handleControllerChange = () => {
      if (!hadInitialController) return;
      triggerSafeReload();
    };

    navigator.serviceWorker.addEventListener('controllerchange', handleControllerChange);

    let registrationRef: ServiceWorkerRegistration | undefined;
    let intervalId: number | undefined;

    const checkForUpdate = () => {
      if (!registrationRef || !navigator.onLine) return;
      registrationRef.update().catch(() => {
        // Ignore transient network errors during background update check
      });
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        checkForUpdate();
      }
    };

    const handleOnline = () => {
      checkForUpdate();
    };

    const updateSW = registerSW({
      immediate: true,
      onNeedRefresh() {
        setUpdating(true);
        void updateSW(true);
      },
      onRegisteredSW(_swUrl, registration) {
        registrationRef = registration;
        if (registration) {
          // Run an immediate check shortly after mount, then periodically
          window.setTimeout(checkForUpdate, 4000);
          intervalId = window.setInterval(checkForUpdate, UPDATE_CHECK_INTERVAL_MS);
        }
      },
    });

    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('online', handleOnline);

    return () => {
      navigator.serviceWorker.removeEventListener('controllerchange', handleControllerChange);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('online', handleOnline);
      if (intervalId !== undefined) {
        window.clearInterval(intervalId);
      }
    };
  }, []);

  if (!updating) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className="print:hidden fixed top-4 left-1/2 -translate-x-1/2 z-50 inline-flex items-center gap-2 rounded-lg bg-[#181A18] dark:bg-[#F7F5F0] text-[#F2EFE9] dark:text-[#1A1D1A] border border-[#343A35] dark:border-[#D4CEC2] shadow-lg px-4 py-2.5 text-xs font-semibold whitespace-nowrap"
    >
      <RefreshCw className="w-3.5 h-3.5 text-[#C96F43] animate-spin shrink-0" />
      <span>New RigStats update ready — reloading…</span>
    </div>
  );
};
