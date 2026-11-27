import React, { useState } from 'react';
import { Download, Share, X } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';

interface PWAInstallButtonProps {
  compact?: boolean;
}

export const PWAInstallButton: React.FC<PWAInstallButtonProps> = ({ compact = false }) => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  if (isInstalled) return null;

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={() => void install()}
        className={
          compact
            ? 'inline-flex items-center gap-1.5 rounded-lg border border-[#D4CEC2] dark:border-[#343A35] bg-[#F7F5F0] dark:bg-[#242825] px-3 py-1.5 text-xs font-medium text-[#1A1D1A] dark:text-[#F2EFE9] hover:border-[#87968D] transition-colors whitespace-nowrap shrink-0'
            : 'inline-flex items-center justify-center gap-2 w-full rounded-lg bg-[#87968D] hover:bg-[#697870] px-4 py-2.5 text-sm font-medium text-white transition-colors whitespace-nowrap'
        }
      >
        <Download className="w-4 h-4 shrink-0" />
        Install App
      </button>
    );
  }

  if (isIOS) {
    return (
      <>
        <button
          type="button"
          onClick={() => setShowIOSGuide(true)}
          className={
            compact
              ? 'inline-flex items-center gap-1.5 rounded-lg border border-[#D4CEC2] dark:border-[#343A35] bg-[#F7F5F0] dark:bg-[#242825] px-3 py-1.5 text-xs font-medium text-[#1A1D1A] dark:text-[#F2EFE9] hover:border-[#87968D] transition-colors whitespace-nowrap shrink-0'
              : 'inline-flex items-center justify-center gap-2 w-full rounded-lg border border-[#D4CEC2] dark:border-[#343A35] bg-[#F7F5F0] dark:bg-[#242825] px-4 py-2.5 text-sm font-medium text-[#1A1D1A] dark:text-[#F2EFE9] hover:border-[#87968D] transition-colors whitespace-nowrap'
          }
        >
          <Share className="w-4 h-4 shrink-0" />
          Install on iOS
        </button>

        {showIOSGuide && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4">
            <div className="w-full max-w-sm rounded-xl bg-[#F7F5F0] dark:bg-[#242825] border border-[#D4CEC2] dark:border-[#343A35] p-6 space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="text-base font-semibold text-[#1A1D1A] dark:text-[#F2EFE9]">
                  Add RigStats to Home Screen
                </h3>
                <button
                  type="button"
                  onClick={() => setShowIOSGuide(false)}
                  aria-label="Close install instructions"
                  className="p-1.5 rounded-lg text-[#555B55] dark:text-[#9FA6A0] hover:bg-[#E3DED4] dark:hover:bg-[#1E211F]"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <ol className="space-y-2.5 text-sm text-[#555B55] dark:text-[#9FA6A0] list-decimal list-inside">
                <li>
                  Tap the <strong className="text-[#1A1D1A] dark:text-[#F2EFE9]">Share</strong> icon
                  in Safari&apos;s bottom toolbar.
                </li>
                <li>
                  Scroll down and tap{' '}
                  <strong className="text-[#1A1D1A] dark:text-[#F2EFE9]">Add to Home Screen</strong>.
                </li>
                <li>
                  Tap <strong className="text-[#1A1D1A] dark:text-[#F2EFE9]">Add</strong> to launch
                  RigStats full-screen offline.
                </li>
              </ol>
              <button
                type="button"
                onClick={() => setShowIOSGuide(false)}
                className="w-full h-11 rounded-lg bg-[#C96F43] hover:bg-[#B05B32] text-sm font-medium text-white transition-colors"
              >
                Got it
              </button>
            </div>
          </div>
        )}
      </>
    );
  }

  return null;
};
