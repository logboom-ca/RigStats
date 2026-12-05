import React from 'react';
import { Download, PlusSquare, Share, X } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';
import { AccessibleModal } from './ui/AccessibleModal';

export const IOSInstallSteps: React.FC<{ compact?: boolean }> = ({ compact = false }) => {
  if (compact) {
    return (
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
    );
  }

  return (
    <ol className="space-y-2.5 text-sm text-[#555B55] dark:text-[#9FA6A0] list-decimal list-inside">
      <li>
        Tap the <strong className="text-[#1A1D1A] dark:text-[#F2EFE9]">Share</strong> icon in
        Safari&apos;s bottom toolbar.
      </li>
      <li>
        Scroll down and tap{' '}
        <strong className="text-[#1A1D1A] dark:text-[#F2EFE9]">Add to Home Screen</strong>.
      </li>
      <li>
        Tap <strong className="text-[#1A1D1A] dark:text-[#F2EFE9]">Add</strong> to launch RigStats
        full-screen offline.
      </li>
    </ol>
  );
};

interface PWAInstallButtonProps {
  compact?: boolean;
}

export const PWAInstallButton: React.FC<PWAInstallButtonProps> = ({ compact = false }) => {
  const {
    isInstallable,
    isInstalled,
    isIOS,
    isInstalling,
    showIOSGuide,
    openIOSGuide,
    closeIOSGuide,
    install,
  } = usePWAInstall();

  if (isInstalled) return null;

  if (isInstallable) {
    return (
      <button
        type="button"
        disabled={isInstalling}
        onClick={() => void install()}
        className={
          compact
            ? 'inline-flex items-center gap-1.5 min-h-[44px] sm:min-h-[36px] rounded-lg border border-[#D4CEC2] dark:border-[#343A35] bg-[#F7F5F0] dark:bg-[#242825] px-3 py-1.5 text-xs font-medium text-[#1A1D1A] dark:text-[#F2EFE9] hover:border-[#87968D] disabled:opacity-60 transition-colors whitespace-nowrap shrink-0'
            : 'inline-flex items-center justify-center gap-2 w-full min-h-[44px] rounded-lg bg-[#87968D] hover:bg-[#697870] disabled:opacity-60 px-4 py-2.5 text-sm font-medium text-white transition-colors whitespace-nowrap'
        }
      >
        <Download className="w-4 h-4 shrink-0" />
        {isInstalling ? 'Installing…' : 'Install App'}
      </button>
    );
  }

  if (isIOS) {
    return (
      <>
        <button
          type="button"
          onClick={openIOSGuide}
          className={
            compact
              ? 'inline-flex items-center gap-1.5 min-h-[44px] sm:min-h-[36px] rounded-lg border border-[#D4CEC2] dark:border-[#343A35] bg-[#F7F5F0] dark:bg-[#242825] px-3 py-1.5 text-xs font-medium text-[#1A1D1A] dark:text-[#F2EFE9] hover:border-[#87968D] transition-colors whitespace-nowrap shrink-0'
              : 'inline-flex items-center justify-center gap-2 w-full min-h-[44px] rounded-lg border border-[#D4CEC2] dark:border-[#343A35] bg-[#F7F5F0] dark:bg-[#242825] px-4 py-2.5 text-sm font-medium text-[#1A1D1A] dark:text-[#F2EFE9] hover:border-[#87968D] transition-colors whitespace-nowrap'
          }
        >
          <Share className="w-4 h-4 shrink-0" />
          Install on iOS
        </button>

        <AccessibleModal
          open={showIOSGuide}
          onClose={closeIOSGuide}
          labelledBy="ios-install-guide-title"
          panelClassName="w-full max-w-sm rounded-xl bg-[#F7F5F0] dark:bg-[#242825] border border-[#D4CEC2] dark:border-[#343A35] p-5 sm:p-6 space-y-4 shadow-xl"
        >
          <div className="flex items-center justify-between gap-2">
            <h3
              id="ios-install-guide-title"
              className="text-base font-semibold text-[#1A1D1A] dark:text-[#F2EFE9]"
            >
              Add RigStats to Home Screen
            </h3>
            <button
              type="button"
              onClick={closeIOSGuide}
              aria-label="Close install instructions"
              className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-lg text-[#555B55] dark:text-[#9FA6A0] hover:bg-[#E3DED4] dark:hover:bg-[#1E211F] transition-colors"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
          <IOSInstallSteps />
          <button
            type="button"
            onClick={closeIOSGuide}
            className="w-full min-h-[44px] rounded-lg bg-[#C96F43] hover:bg-[#B05B32] text-sm font-medium text-white transition-colors"
          >
            Got it
          </button>
        </AccessibleModal>
      </>
    );
  }

  return null;
};
