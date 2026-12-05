import React, { useMemo } from 'react';
import type { BackupImportResult } from '../services/backupService';
import { FleetProvider, useFleet, type FleetContextValue } from './FleetContext';
import { RecordsProvider, useRecords, type RecordsContextValue } from './RecordsContext';
import {
  SyncProvider,
  UiPreferencesProvider,
  useDataLoading,
  useSync,
  useToasts,
  useUiPreferences,
  type LocalBootstrapStatus,
  type SyncContextValue,
  type SyncNowOptions,
  type ThemePreference,
  type ToastContextValue,
  type ToastMessage,
  type UiPreferencesContextValue,
} from './SyncContext';

export type {
  BackupImportResult,
  FleetContextValue,
  LocalBootstrapStatus,
  RecordsContextValue,
  SyncContextValue,
  SyncNowOptions,
  ThemePreference,
  ToastMessage,
  UiPreferencesContextValue,
};

export { useDataLoading, useFleet, useRecords, useSync, useToasts, useUiPreferences };

export type AppContextValue = UiPreferencesContextValue &
  ToastContextValue &
  SyncContextValue &
  FleetContextValue &
  RecordsContextValue;

/**
 * Lightweight provider composer nesting isolated domain contexts so high-frequency
 * sync ticks and toast notifications never force re-renders in Fleet or Records consumers.
 */
export const AppProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <UiPreferencesProvider>
    <SyncProvider>
      <FleetProvider>
        <RecordsProvider>{children}</RecordsProvider>
      </FleetProvider>
    </SyncProvider>
  </UiPreferencesProvider>
);

/**
 * Backward-compatible facade combining all isolated contexts for existing views.
 * High-churn components should prefer granular hooks (`useSync`, `useFleet`, `useRecords`,
 * `useUiPreferences`, `useToasts`, `useDataLoading`).
 */
export function useApp(): AppContextValue {
  const ui = useUiPreferences();
  const toasts = useToasts();
  const sync = useSync();
  const fleet = useFleet();
  const records = useRecords();

  return useMemo<AppContextValue>(
    () => ({
      ...ui,
      ...toasts,
      ...sync,
      ...fleet,
      ...records,
    }),
    [ui, toasts, sync, fleet, records]
  );
}
