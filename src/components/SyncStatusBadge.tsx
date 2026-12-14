import React from 'react';
import { AlertTriangle, Cloud, CloudOff, Database, RefreshCw } from 'lucide-react';
import { useSync } from '../context/SyncContext';

interface SyncStatusBadgeProps {
  onClick?: () => void;
}

export interface DeriveSyncBadgeInput {
  isOnline: boolean;
  isSyncing: boolean;
  pendingCount: number;
  syncError: string | null;
  syncAuthRequired: boolean;
  householdName?: string | null;
}

export interface SyncBadgeViewModel {
  kind: 'offline' | 'syncing' | 'auth_required' | 'error' | 'pending' | 'synced';
  statusLabel: string;
  statusTone: string;
  mobileDotTone: string;
  titleText: string;
  ariaLabel: string;
}

export function deriveSyncBadgeState({
  isOnline,
  isSyncing,
  pendingCount,
  syncError,
  syncAuthRequired,
  householdName,
}: DeriveSyncBadgeInput): SyncBadgeViewModel {
  const prefix = householdName ? `${householdName} — ` : '';

  if (!isOnline) {
    const statusLabel = pendingCount > 0 ? `Offline · ${pendingCount} pending` : 'Offline';
    return {
      kind: 'offline',
      statusLabel,
      statusTone: 'border-[#C96F43]/40 bg-[#C96F43]/10 text-[#C96F43]',
      mobileDotTone: 'bg-red-500',
      titleText: householdName ? `${prefix}${statusLabel}. Click to open Sync Settings.` : statusLabel,
      ariaLabel: `Sync status: ${statusLabel}. Open sync settings.`,
    };
  }

  if (isSyncing) {
    const statusLabel = 'Syncing…';
    return {
      kind: 'syncing',
      statusLabel,
      statusTone:
        pendingCount > 0
          ? 'border-[#C96F43]/40 bg-[#C96F43]/10 text-[#C96F43]'
          : 'border-[#87968D]/40 bg-[#87968D]/10 text-[#1A1D1A] dark:text-[#F2EFE9]',
      mobileDotTone: 'bg-amber-500',
      titleText: householdName ? `${prefix}${statusLabel}. Click to open Sync Settings.` : statusLabel,
      ariaLabel: `Sync status: ${statusLabel}. Open sync settings.`,
    };
  }

  if (syncAuthRequired) {
    const statusLabel = pendingCount > 0 ? `Re-enter PIN · ${pendingCount} pending` : 'Re-enter PIN';
    const detail = syncError || 'Household session expired. Re-enter PIN in Sync Settings.';
    return {
      kind: 'auth_required',
      statusLabel,
      statusTone: 'border-[#C96F43]/60 bg-[#C96F43]/15 text-[#C96F43]',
      mobileDotTone: 'bg-red-500',
      titleText: `${detail} Click to open Sync Settings.`,
      ariaLabel: `Sync authentication required: ${detail} Open sync settings.`,
    };
  }

  if (syncError) {
    const statusLabel = pendingCount > 0 ? `Sync Error · ${pendingCount} pending` : 'Sync Error';
    return {
      kind: 'error',
      statusLabel,
      statusTone: 'border-[#C96F43]/60 bg-[#C96F43]/15 text-[#C96F43]',
      mobileDotTone: 'bg-red-500',
      titleText: `${prefix}Sync error: ${syncError}. Click to open Sync Settings.`,
      ariaLabel: `Sync error: ${syncError}. Open sync settings.`,
    };
  }

  if (pendingCount > 0) {
    const statusLabel = `Online · ${pendingCount} pending`;
    return {
      kind: 'pending',
      statusLabel,
      statusTone: 'border-[#C96F43]/40 bg-[#C96F43]/10 text-[#C96F43]',
      mobileDotTone: 'bg-amber-500',
      titleText: householdName ? `${prefix}${statusLabel}. Click to open Sync Settings.` : statusLabel,
      ariaLabel: `Sync status: ${statusLabel}. Open sync settings.`,
    };
  }

  const statusLabel = 'Online · Synced';
  return {
    kind: 'synced',
    statusLabel,
    statusTone: 'border-[#87968D]/40 bg-[#87968D]/10 text-[#1A1D1A] dark:text-[#F2EFE9]',
    mobileDotTone: 'bg-emerald-500',
    titleText: householdName ? `${prefix}${statusLabel}. Click to open Sync Settings.` : statusLabel,
    ariaLabel: `Sync status: ${statusLabel}. Open sync settings.`,
  };
}

export const SyncStatusBadge: React.FC<SyncStatusBadgeProps> = ({ onClick }) => {
  const { mode, profile, isOnline, isSyncing, pendingCount, syncError, syncAuthRequired, syncNow } =
    useSync();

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
          aria-label="Local Demo Mode. Open sync settings."
          className="relative inline-flex items-center justify-center gap-1.5 min-h-[38px] min-w-[34px] sm:min-h-[36px] sm:min-w-0 px-1.5 sm:px-2.5 rounded-full border border-[#D4CEC2] dark:border-[#343A35] bg-[#EBE7DF]/80 dark:bg-[#181A18]/80 text-xs font-medium text-[#555B55] dark:text-[#9FA6A0] hover:text-[#1A1D1A] dark:hover:text-[#F2EFE9] transition-colors whitespace-nowrap shrink-0"
        >
          <Database className="w-4 h-4 sm:w-3.5 sm:h-3.5 text-[#87968D] shrink-0" />
          <span
            aria-hidden="true"
            className="sm:hidden absolute top-1.5 right-1 w-2 h-2 rounded-full bg-[#87968D] ring-2 ring-[#F7F5F0] dark:ring-[#242825]"
          />
          <span className="hidden sm:inline">Demo Local</span>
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
          title="Household PIN not configured. Click to open Sync Settings."
          aria-label="Set Household PIN in sync settings"
          className="relative inline-flex items-center justify-center gap-1.5 min-h-[38px] min-w-[34px] sm:min-h-[36px] sm:min-w-0 px-1.5 sm:px-2.5 rounded-full border border-[#C96F43]/40 bg-[#C96F43]/10 text-xs font-medium text-[#C96F43] hover:bg-[#C96F43]/15 transition-colors whitespace-nowrap shrink-0"
        >
          <CloudOff className="w-4 h-4 sm:w-3.5 sm:h-3.5 shrink-0" />
          <span
            aria-hidden="true"
            className="sm:hidden absolute top-1.5 right-1 w-2 h-2 rounded-full bg-amber-500 ring-2 ring-[#F7F5F0] dark:ring-[#242825]"
          />
          <span className="hidden sm:inline">Set Household PIN</span>
        </button>
      </div>
    );
  }

  const badge = deriveSyncBadgeState({
    isOnline,
    isSyncing,
    pendingCount,
    syncError,
    syncAuthRequired,
    householdName: profile.householdName,
  });

  const isErrorLike = badge.kind === 'auth_required' || badge.kind === 'error';

  return (
    <div className="inline-flex items-center gap-1.5 shrink-0">
      <span className="sr-only" role="status" aria-live="polite" aria-atomic="true">
        Sync status: {badge.statusLabel}
        {isOnline && !isSyncing && syncError ? ` — ${syncError}` : ''}
      </span>
      <button
        type="button"
        onClick={onClick}
        title={badge.titleText}
        aria-label={badge.ariaLabel}
        className={`relative inline-flex items-center justify-center gap-1 sm:gap-1.5 min-h-[38px] min-w-[34px] sm:min-h-[36px] sm:min-w-0 px-1.5 sm:px-2.5 rounded-full border text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${badge.statusTone}`}
      >
        {!isOnline ? (
          <CloudOff className="w-4 h-4 sm:w-3.5 sm:h-3.5 shrink-0" />
        ) : isSyncing ? (
          <RefreshCw className="w-4 h-4 sm:w-3.5 sm:h-3.5 animate-spin shrink-0 text-[#C96F43]" />
        ) : isErrorLike ? (
          <AlertTriangle className="w-4 h-4 sm:w-3.5 sm:h-3.5 text-[#C96F43] shrink-0" />
        ) : (
          <Cloud className="w-4 h-4 sm:w-3.5 sm:h-3.5 text-[#87968D] shrink-0" />
        )}
        {pendingCount > 0 ? (
          <span
            aria-hidden="true"
            className={`sm:hidden inline-flex items-center justify-center min-w-[16px] h-4 px-1 rounded-full ${
              isErrorLike ? 'bg-red-500' : 'bg-amber-500'
            } text-white font-mono tabular-nums text-[10px] font-bold leading-none`}
          >
            {pendingCount > 99 ? '99+' : pendingCount}
          </span>
        ) : (
          <span
            aria-hidden="true"
            className={`sm:hidden absolute top-1.5 right-1 w-2 h-2 rounded-full ring-2 ring-[#F7F5F0] dark:ring-[#242825] ${badge.mobileDotTone}`}
          />
        )}
        <span className="hidden sm:inline font-mono tabular-nums text-xs">{badge.statusLabel}</span>
      </button>

      <button
        type="button"
        onClick={() => void syncNow()}
        disabled={!isOnline || isSyncing}
        title={isOnline ? 'Sync Now with Cloudflare D1 & R2' : 'Sync unavailable while offline'}
        aria-label="Sync Now"
        className="inline-flex items-center justify-center gap-1 min-h-[38px] min-w-[34px] sm:min-h-[36px] sm:min-w-[36px] sm:px-2.5 rounded-lg border border-[#D4CEC2] dark:border-[#343A35] bg-[#F7F5F0] dark:bg-[#242825] hover:border-[#87968D] disabled:opacity-45 text-xs font-semibold text-[#1A1D1A] dark:text-[#F2EFE9] transition-colors whitespace-nowrap shrink-0"
      >
        <RefreshCw className={`w-4 h-4 sm:w-3.5 sm:h-3.5 ${isSyncing ? 'animate-spin text-[#C96F43]' : ''}`} />
        <span className="hidden sm:inline">Sync Now</span>
      </button>
    </div>
  );
};
