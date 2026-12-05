import React from 'react';
import { Cloud, CloudOff, Database, RefreshCw } from 'lucide-react';
import { useSync } from '../context/SyncContext';

interface SyncStatusBadgeProps {
  onClick?: () => void;
}

export const SyncStatusBadge: React.FC<SyncStatusBadgeProps> = ({ onClick }) => {
  const { mode, profile, isOnline, isSyncing, pendingCount, syncNow } = useSync();

  if (mode === 'demo') {
    return (
      <div className="inline-flex items-center shrink-0">
        <span className="sr-only" role="status" aria-live="polite" aria-atomic="true">
          Running in Local Demo Mode
        </span>
        <button
          type="button"
          onClick={onClick}
          title="Running in Local Demo Mode. Click to configure Household PIN Sync."
          className="inline-flex items-center gap-1.5 min-h-[44px] md:min-h-[36px] px-2.5 rounded-full border border-[#D4CEC2] dark:border-[#343A35] bg-[#EBE7DF]/80 dark:bg-[#181A18]/80 text-xs font-medium text-[#555B55] dark:text-[#9FA6A0] hover:text-[#1A1D1A] dark:hover:text-[#F2EFE9] transition-colors whitespace-nowrap shrink-0"
        >
          <Database className="w-3.5 h-3.5 text-[#87968D] shrink-0" />
          <span className="hidden xs:inline sm:inline">Demo Local</span>
          <span className="xs:hidden sm:hidden">Demo</span>
        </button>
      </div>
    );
  }

  if (!profile.householdId && !profile.householdPin) {
    return (
      <div className="inline-flex items-center shrink-0">
        <span className="sr-only" role="status" aria-live="polite" aria-atomic="true">
          Household PIN not configured
        </span>
        <button
          type="button"
          onClick={onClick}
          className="inline-flex items-center gap-1.5 min-h-[44px] md:min-h-[36px] px-2.5 rounded-full border border-[#C96F43]/40 bg-[#C96F43]/10 text-xs font-medium text-[#C96F43] hover:bg-[#C96F43]/15 transition-colors whitespace-nowrap shrink-0"
        >
          <CloudOff className="w-3.5 h-3.5 shrink-0" />
          <span className="hidden sm:inline">Set Household PIN</span>
          <span className="sm:hidden">Set PIN</span>
        </button>
      </div>
    );
  }

  const statusLabel = !isOnline
    ? pendingCount > 0
      ? `Offline · ${pendingCount} pending`
      : 'Offline'
    : isSyncing
    ? 'Syncing…'
    : pendingCount > 0
    ? `Online · ${pendingCount} pending`
    : 'Online · Synced';

  const compactMobileLabel = !isOnline
    ? pendingCount > 0
      ? `Off (${pendingCount})`
      : 'Offline'
    : isSyncing
    ? 'Sync…'
    : pendingCount > 0
    ? `${pendingCount} pend`
    : 'Synced';

  const statusTone =
    !isOnline || pendingCount > 0
      ? 'border-[#C96F43]/40 bg-[#C96F43]/10 text-[#C96F43]'
      : 'border-[#87968D]/40 bg-[#87968D]/10 text-[#1A1D1A] dark:text-[#F2EFE9]';

  return (
    <div className="inline-flex items-center gap-1 sm:gap-1.5 shrink-0">
      <span className="sr-only" role="status" aria-live="polite" aria-atomic="true">
        Sync status: {statusLabel}
      </span>
      <button
        type="button"
        onClick={onClick}
        title={
          profile.householdName
            ? `${profile.householdName} — ${statusLabel}. Click to open Sync Settings.`
            : statusLabel
        }
        aria-label={`Sync status: ${statusLabel}. Open sync settings.`}
        className={`inline-flex items-center gap-1.5 min-h-[44px] md:min-h-[36px] px-2.5 rounded-full border text-xs font-medium transition-colors whitespace-nowrap ${statusTone}`}
      >
        {!isOnline ? (
          <CloudOff className="w-3.5 h-3.5 shrink-0" />
        ) : isSyncing ? (
          <RefreshCw className="w-3.5 h-3.5 animate-spin shrink-0 text-[#C96F43]" />
        ) : (
          <Cloud className="w-3.5 h-3.5 text-[#87968D] shrink-0" />
        )}
        <span className="font-mono tabular-nums text-[11px] sm:hidden">{compactMobileLabel}</span>
        <span className="hidden sm:inline font-mono tabular-nums text-xs">{statusLabel}</span>
      </button>

      <button
        type="button"
        onClick={() => void syncNow()}
        disabled={!isOnline || isSyncing}
        title={isOnline ? 'Sync Now with Cloudflare D1 & R2' : 'Sync unavailable while offline'}
        aria-label="Sync Now"
        className="inline-flex items-center justify-center gap-1 min-h-[44px] min-w-[44px] md:min-h-[36px] md:min-w-[36px] sm:px-2.5 rounded-lg border border-[#D4CEC2] dark:border-[#343A35] bg-[#F7F5F0] dark:bg-[#242825] hover:border-[#87968D] disabled:opacity-45 text-xs font-semibold text-[#1A1D1A] dark:text-[#F2EFE9] transition-colors whitespace-nowrap shrink-0"
      >
        <RefreshCw className={`w-3.5 h-3.5 ${isSyncing ? 'animate-spin text-[#C96F43]' : ''}`} />
        <span className="hidden sm:inline">Sync Now</span>
      </button>
    </div>
  );
};
