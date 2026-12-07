import React, { useMemo } from 'react';
import {
  AttachmentsProvider,
  useAttachments,
  type AttachmentsContextValue,
} from './records/AttachmentsContext';
import {
  ChecklistsProvider,
  useChecklists,
  type ChecklistsContextValue,
} from './records/ChecklistsContext';
import {
  ExpensesProvider,
  useExpenses,
  type ExpensesContextValue,
} from './records/ExpensesContext';
import {
  IssuesProvider,
  useIssues,
  type IssuesContextValue,
} from './records/IssuesContext';
import {
  MaintenanceProvider,
  useMaintenance,
  type MaintenanceContextValue,
} from './records/MaintenanceContext';
import {
  RecordsBridgeProvider,
  useRecordsBackup,
  type RecordsBackupContextValue,
} from './records/RecordsBridgeContext';
import {
  TiresProvider,
  useTires,
  type TiresContextValue,
} from './records/TiresContext';
import {
  TripsProvider,
  useTrips,
  type TripsContextValue,
} from './records/TripsContext';

export type {
  AttachmentsContextValue,
  ChecklistsContextValue,
  ExpensesContextValue,
  IssuesContextValue,
  MaintenanceContextValue,
  RecordsBackupContextValue,
  TiresContextValue,
  TripsContextValue,
};

export {
  useAttachments,
  useChecklists,
  useExpenses,
  useIssues,
  useMaintenance,
  useRecordsBackup,
  useTires,
  useTrips,
};

export type RecordsContextValue = AttachmentsContextValue &
  ExpensesContextValue &
  TripsContextValue &
  TiresContextValue &
  MaintenanceContextValue &
  IssuesContextValue &
  ChecklistsContextValue &
  RecordsBackupContextValue;

/**
 * Composes entity-scoped record sub-providers backed by a ref-coordinated bridge so
 * mutations in one domain (e.g. Checklists or Issues) never force re-renders in
 * unrelated consumers (e.g. Expenses or Tires).
 */
export const RecordsProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <RecordsBridgeProvider>
    <AttachmentsProvider>
      <MaintenanceProvider>
        <TiresProvider>
          <IssuesProvider>
            <ChecklistsProvider>
              <TripsProvider>
                <ExpensesProvider>{children}</ExpensesProvider>
              </TripsProvider>
            </ChecklistsProvider>
          </IssuesProvider>
        </TiresProvider>
      </MaintenanceProvider>
    </AttachmentsProvider>
  </RecordsBridgeProvider>
);

/**
 * Backward-compatible facade combining all entity-scoped record contexts.
 * Prefer granular hooks (`useExpenses`, `useTrips`, `useTires`, `useMaintenance`,
 * `useIssues`, `useChecklists`, `useAttachments`, `useRecordsBackup`) in new or
 * performance-sensitive views.
 */
export function useRecords(): RecordsContextValue {
  const attachmentsCtx = useAttachments();
  const expensesCtx = useExpenses();
  const tripsCtx = useTrips();
  const tiresCtx = useTires();
  const maintenanceCtx = useMaintenance();
  const issuesCtx = useIssues();
  const checklistsCtx = useChecklists();
  const backupCtx = useRecordsBackup();

  return useMemo<RecordsContextValue>(
    () => ({
      ...attachmentsCtx,
      ...expensesCtx,
      ...tripsCtx,
      ...tiresCtx,
      ...maintenanceCtx,
      ...issuesCtx,
      ...checklistsCtx,
      ...backupCtx,
    }),
    [
      attachmentsCtx,
      expensesCtx,
      tripsCtx,
      tiresCtx,
      maintenanceCtx,
      issuesCtx,
      checklistsCtx,
      backupCtx,
    ]
  );
}
