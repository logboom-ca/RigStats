import React from 'react';
import { Cloud, CloudOff, Database, RefreshCw } from 'lucide-react';
import { useApp } from '../context/AppContext';

interface SyncStatusBadgeProps {
  onClick?: () => void;
}

export const SyncStatusBadge: React.FC<SyncStatusBadgeProps> = ({ onClick }) => {
  const { mode, isOnline, hasPendingWrites, user, needsEmailVerification } = useApp();

  if (mode === 'demo') {
    return (
      <button
        type="button"
        onClick={onClick}
        title="Running in Demo / Local-Only Mode. Click to configure Cloud Sync."
        className="inline-flex items-center gap-1.5 text-xs font-medium text-[#555B55] dark:text-[#9FA6A0] hover:text-[#1A1D1A] dark:hover:text-[#F2EFE9] transition-colors whitespace-nowrap shrink-0"
      >
        <Database className="w-3.5 h-3.5 text-[#87968D] shrink-0" />
        <span>Demo Local</span>
      </button>
    );
  }

  if (!user) {
    return (
      <button
        type="button"
        onClick={onClick}
        className="inline-flex items-center gap-1.5 text-xs font-medium text-[#C96F43] hover:text-[#B05B32] transition-colors whitespace-nowrap shrink-0"
      >
        <CloudOff className="w-3.5 h-3.5 shrink-0" />
        <span>Sign in to sync</span>
      </button>
    );
  }

  if (needsEmailVerification) {
    return (
      <button
        type="button"
        onClick={onClick}
        className="inline-flex items-center gap-1.5 text-xs font-medium text-[#C96F43] hover:text-[#B05B32] transition-colors whitespace-nowrap shrink-0"
      >
        <CloudOff className="w-3.5 h-3.5 shrink-0" />
        <span>Verify email</span>
      </button>
    );
  }

  if (!isOnline) {
    return (
      <button
        type="button"
        onClick={onClick}
        title="Device is offline. Entries are cached locally and will sync automatically."
        className="inline-flex items-center gap-1.5 text-xs font-medium text-[#C96F43] whitespace-nowrap shrink-0"
      >
        <CloudOff className="w-3.5 h-3.5 shrink-0" />
        <span>{hasPendingWrites ? 'Offline · Pending' : 'Offline'}</span>
      </button>
    );
  }

  if (hasPendingWrites) {
    return (
      <button
        type="button"
        onClick={onClick}
        title="Uploading local changes to Firestore."
        className="inline-flex items-center gap-1.5 text-xs font-medium text-[#C96F43] whitespace-nowrap shrink-0"
      >
        <RefreshCw className="w-3.5 h-3.5 animate-spin shrink-0" />
        <span>Syncing</span>
      </button>
    );
  }

  return (
    <button
      type="button"
      onClick={onClick}
      title="Connected to Firebase Firestore with offline multi-tab cache active."
      className="inline-flex items-center gap-1.5 text-xs font-medium text-[#555B55] dark:text-[#9FA6A0] hover:text-[#1A1D1A] dark:hover:text-[#F2EFE9] transition-colors whitespace-nowrap shrink-0"
    >
      <Cloud className="w-3.5 h-3.5 text-[#87968D] shrink-0" />
      <span>Synced</span>
    </button>
  );
};
