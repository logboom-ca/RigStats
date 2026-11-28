import React, { useEffect, useState } from 'react';
import { Download, PlusSquare, Share, X } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { usePWAInstall } from '../hooks/usePWAInstall';

export const PWAInstallPrompt: React.FC = () => {
  const { showOnboardingModal } = useApp();
  const { isInstallable, isInstalled, isIOS, isDismissed, dismissPrompt, install } =
    usePWAInstall();
  const [readyToShow, setReadyToShow] = useState(false);
  const [installing, setInstalling] = useState(false);
  const [showIOSSteps, setShowIOSSteps] = useState(false);

  // Brief delay so the pop-up feels intentional and doesn't flash during initial hydration
  useEffect(() => {
    if (isInstalled || isDismissed || showOnboardingModal) {
      setReadyToShow(false);
      return;
    }
    if (!isInstallable && !isIOS) {
      setReadyToShow(false);
      return;
    }

    const timer = window.setTimeout(() => {
      setReadyToShow(true);
    }, isInstallable ? 900 : 2200);

    return () => window.clearTimeout(timer);
  }, [isInstallable, isIOS, isInstalled, isDismissed, showOnboardingModal]);

  if (!readyToShow || isInstalled || isDismissed || showOnboardingModal) {
    return null;
  }

  const handleInstallClick = async () => {
    if (isInstallable) {
      setInstalling(true);
      try {
        const accepted = await install();
        if (!accepted) {
          dismissPrompt();
        }
      } finally {
        setInstalling(false);
      }
      return;
    }
    if (isIOS) {
      setShowIOSSteps((prev) => !prev);
    }
  };

  return (
    <aside
      role="dialog"
      aria-label="Install RigStats app"
      className="print:hidden fixed bottom-20 md:bottom-6 inset-x-3.5 sm:inset-x-auto sm:right-6 z-40 sm:w-[368px] rounded-xl bg-[#F7F5F0] dark:bg-[#242825] border border-[#D4CEC2] dark:border-[#343A35] shadow-lg p-4 space-y-3"
    >
      <div className="flex items-start gap-3">
        {/* RigStats App Icon */}
        <svg viewBox="0 0 36 36" className="w-10 h-10 shrink-0 mt-0.5" aria-hidden="true">
          <rect width="36" height="36" rx="8" fill="#181A18" />
          <path
            d="M 8 23 A 10 10 0 1 1 28 23"
            fill="none"
            stroke="#87968D"
            strokeWidth="3.2"
            strokeLinecap="round"
          />
          <path
            d="M 23.5 11.5 A 10 10 0 0 1 28 23"
            fill="none"
            stroke="#C96F43"
            strokeWidth="3.2"
            strokeLinecap="round"
          />
          <line
            x1="18"
            y1="21"
            x2="24"
            y2="14"
            stroke="#EBE7DF"
            strokeWidth="2.2"
            strokeLinecap="round"
          />
          <circle cx="18" cy="21" r="2.4" fill="#C96F43" />
        </svg>

        <div className="flex-1 min-w-0">
          <div className="flex items-start justify-between gap-2">
            <h2 className="font-display text-sm font-bold text-[#1A1D1A] dark:text-[#F2EFE9] leading-snug">
              Install RigStats
            </h2>
            <button
              type="button"
              onClick={dismissPrompt}
              aria-label="Dismiss install prompt"
              className="p-1 -mr-1 -mt-1 rounded-md text-[#555B55] dark:text-[#9FA6A0] hover:text-[#1A1D1A] dark:hover:text-[#F2EFE9] hover:bg-[#EBE7DF] dark:hover:bg-[#181A18] transition-colors"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          <p className="text-xs text-[#555B55] dark:text-[#9FA6A0] mt-0.5 leading-relaxed">
            Add to your home screen for full-screen fuel logging, offline access, and automatic
            updates.
          </p>
        </div>
      </div>

      {isIOS && showIOSSteps && (
        <ol className="rounded-lg bg-[#EBE7DF]/70 dark:bg-[#181A18]/70 border border-[#D4CEC2]/80 dark:border-[#343A35] px-3 py-2.5 space-y-1.5 text-xs text-[#1A1D1A] dark:text-[#F2EFE9]">
          <li className="flex items-center gap-2">
            <Share className="w-3.5 h-3.5 text-[#C96F43] shrink-0" />
            <span>
              1. Tap <strong>Share</strong> in Safari&apos;s toolbar.
            </span>
          </li>
          <li className="flex items-center gap-2">
            <PlusSquare className="w-3.5 h-3.5 text-[#87968D] shrink-0" />
            <span>
              2. Scroll and tap <strong>Add to Home Screen</strong>, then <strong>Add</strong>.
            </span>
          </li>
        </ol>
      )}

      <div className="flex items-center justify-end gap-2 pt-0.5">
        <button
          type="button"
          onClick={dismissPrompt}
          className="min-h-[38px] px-3 rounded-lg text-xs font-medium text-[#555B55] dark:text-[#9FA6A0] hover:text-[#1A1D1A] dark:hover:text-[#F2EFE9] hover:bg-[#EBE7DF]/70 dark:hover:bg-[#181A18]/70 transition-colors"
        >
          Not now
        </button>
        <button
          type="button"
          disabled={installing}
          onClick={() => void handleInstallClick()}
          className="min-h-[38px] inline-flex items-center gap-1.5 px-4 rounded-lg bg-[#C96F43] hover:bg-[#B05B32] disabled:opacity-60 text-white text-xs font-semibold transition-colors whitespace-nowrap"
        >
          {isInstallable ? (
            <>
              <Download className="w-3.5 h-3.5 shrink-0" />
              {installing ? 'Installing…' : 'Install App'}
            </>
          ) : (
            <>
              <Share className="w-3.5 h-3.5 shrink-0" />
              {showIOSSteps ? 'Hide Steps' : 'How to Install'}
            </>
          )}
        </button>
      </div>
    </aside>
  );
};
