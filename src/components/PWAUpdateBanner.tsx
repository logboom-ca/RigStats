import React, { useEffect, useRef, useState } from 'react';
import { RefreshCw, X } from 'lucide-react';
import { registerSW } from 'virtual:pwa-register';

const UPDATE_CHECK_INTERVAL_MS = 5 * 60 * 1000; // Check every 5 minutes while active
const RELOAD_GUARD_KEY = 'rigstats_sw_last_reload_ts';

export const PWAUpdateBanner: React.FC = React.memo(() => {
  const [needRefresh, setNeedRefresh] = useState(false);
  const [applying, setApplying] = useState(false);
  const updateSWRef = useRef<((reloadPage?: boolean) => Promise<void>) | null>(null);
  const reloadingRef = useRef(false);

  useEffect(() => {
    if (typeof window === 'undefined' || !('serviceWorker' in navigator)) {
      return;
    }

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
      setApplying(true);
      window.location.reload();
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
        setNeedRefresh(true);
      },
      onRegisteredSW(_swUrl, registration) {
        registrationRef = registration;
        if (registration) {
          if (registration.waiting) {
            setNeedRefresh(true);
          }
          window.setTimeout(checkForUpdate, 4000);
          intervalId = window.setInterval(checkForUpdate, UPDATE_CHECK_INTERVAL_MS);
        }
      },
    });
    updateSWRef.current = updateSW;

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

  const handleApplyUpdate = () => {
    setApplying(true);
    if (updateSWRef.current) {
      void updateSWRef.current(true).catch(() => {
        window.location.reload();
      });
    } else {
      window.location.reload();
    }
  };

  if (!needRefresh && !applying) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className="print:hidden fixed inset-x-3 bottom-[calc(4.5rem+env(safe-area-inset-bottom))] sm:bottom-auto sm:top-4 sm:left-auto sm:right-4 sm:max-w-md z-50 flex items-center gap-2.5 sm:gap-3 rounded-lg bg-[#181A18] dark:bg-[#F7F5F0] text-[#F2EFE9] dark:text-[#1A1D1A] border border-[#343A35] dark:border-[#D4CEC2] shadow-lg px-3.5 py-2.5 text-sm sm:text-xs font-medium"
    >
      <RefreshCw
        className={`w-4 h-4 sm:w-3.5 sm:h-3.5 text-[#C96F43] shrink-0 ${applying ? 'animate-spin' : ''}`}
      />
      <span className="min-w-0 flex-1 text-sm sm:text-xs font-semibold leading-snug">
        {applying ? 'Updating RigStats…' : 'New RigStats update available'}
      </span>
      {!applying && (
        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={handleApplyUpdate}
            className="min-h-[40px] sm:min-h-[32px] px-3 sm:px-2.5 rounded-md bg-[#C96F43] hover:bg-[#B05B32] text-white text-xs sm:text-[11px] font-semibold transition-colors whitespace-nowrap shrink-0"
          >
            Update now
          </button>
          <button
            type="button"
            onClick={() => setNeedRefresh(false)}
            aria-label="Dismiss update notification"
            className="min-h-[40px] min-w-[40px] sm:min-h-[32px] sm:min-w-[32px] flex items-center justify-center rounded-md opacity-70 hover:opacity-100 transition-opacity shrink-0"
          >
            <X className="w-4 h-4 sm:w-3.5 sm:h-3.5" />
          </button>
        </div>
      )}
    </div>
  );
});
PWAUpdateBanner.displayName = 'PWAUpdateBanner';
