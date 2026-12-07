import React, { createContext, useCallback, useContext, useMemo, useRef, useState } from 'react';
import { DEMO_HOUSEHOLD_ID, generateUuid } from '../../services/backupService';
import {
  deleteAttachmentLocal,
  deletePendingAttachmentBlobLocal,
  deleteVehicleIssueLocal,
  putAttachmentLocal,
  putPendingAttachmentBlobLocal,
  putPendingDeleteLocal,
  putVehicleIssueLocal,
  putVehicleIssuesBulkLocal,
  sortVehicleIssuesDesc,
} from '../../services/localDb';
import {
  validateIssueMediaFile,
  type Attachment,
  type Expense,
  type VehicleIssue,
  type VehicleIssueDraft,
} from '../../types';
import { useSyncBridge, useUiPreferences } from '../SyncContext';
import { normalizeFilesArg, useRecordsBridge } from './RecordsBridgeContext';

export interface IssuesContextValue {
  vehicleIssues: VehicleIssue[];
  addVehicleIssue: (
    draft: VehicleIssueDraft,
    mediaFiles?: File | File[] | null
  ) => Promise<string>;
  editVehicleIssue: (
    issueId: string,
    draft: Partial<VehicleIssueDraft>,
    mediaFiles?: File | File[] | null
  ) => Promise<void>;
  removeVehicleIssue: (issueId: string) => Promise<void>;
}

const IssuesContext = createContext<IssuesContextValue | null>(null);

export const IssuesProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const bridge = useSyncBridge();
  const recordsBridge = useRecordsBridge();
  const { pushToast } = useUiPreferences();

  const [vehicleIssues, setVehicleIssues] = useState<VehicleIssue[]>([]);
  const vehicleIssuesRef = useRef<VehicleIssue[]>(vehicleIssues);
  vehicleIssuesRef.current = vehicleIssues;

  recordsBridge.registerVehicleIssuesSlice({
    get: () => vehicleIssuesRef.current,
    set: (next) => {
      vehicleIssuesRef.current = next;
      setVehicleIssues(next);
    },
  });

  const resolveVehicleIssuesForExpense = useCallback(
    async (expense: Expense, issueIds?: string[]): Promise<VehicleIssue[]> => {
      if (expense.type !== 'maintenance' || !issueIds || issueIds.length === 0) {
        return vehicleIssuesRef.current;
      }

      const { mode } = bridge.getSession();
      const now = new Date().toISOString();
      const targetIds = new Set(issueIds);
      const toUpdate: VehicleIssue[] = [];

      const nextIssues = vehicleIssuesRef.current.map((issue) => {
        if (!targetIds.has(issue.id) || issue.vehicleId !== expense.vehicleId) return issue;
        const updated: VehicleIssue = {
          ...issue,
          status: 'resolved',
          resolvedDate: expense.date || now.slice(0, 10),
          resolvedOdometer:
            expense.odometer > 0 ? Math.round(expense.odometer) : issue.resolvedOdometer,
          resolvedExpenseId: expense.id,
          updatedAt: now,
          syncStatus: mode === 'demo' ? 'synced' : 'pending',
        };
        toUpdate.push(updated);
        return updated;
      });

      if (toUpdate.length === 0) return vehicleIssuesRef.current;

      const sorted = sortVehicleIssuesDesc(nextIssues);
      if (mode === 'demo') {
        vehicleIssuesRef.current = sorted;
        setVehicleIssues(sorted);
      } else {
        await putVehicleIssuesBulkLocal(toUpdate);
      }

      return sorted;
    },
    [bridge]
  );

  recordsBridge.registerIssueResolver(resolveVehicleIssuesForExpense);

  const addVehicleIssue = useCallback(
    async (draft: VehicleIssueDraft, mediaFiles?: File | File[] | null): Promise<string> => {
      const files = normalizeFilesArg(mediaFiles);
      for (const f of files) {
        const err = validateIssueMediaFile(f);
        if (err) {
          pushToast(err, 'error');
          throw new Error(err);
        }
      }

      const { mode, profile, isOnline, isConnected, driverDisplayName } = bridge.getSession();
      const now = new Date().toISOString();
      const id = generateUuid();
      const isResolved = draft.status === 'resolved';
      const cleaned: VehicleIssueDraft = {
        ...draft,
        title: draft.title.trim(),
        symptoms: (draft.symptoms || '').trim(),
        troubleshootingNotes: (draft.troubleshootingNotes || '').trim(),
        reportedBy: (draft.reportedBy || driverDisplayName).trim() || driverDisplayName,
        reportedDate: draft.reportedDate || now.slice(0, 10),
        reportedOdometer:
          typeof draft.reportedOdometer === 'number' &&
          Number.isFinite(draft.reportedOdometer) &&
          draft.reportedOdometer >= 0
            ? Math.round(draft.reportedOdometer)
            : undefined,
        resolvedDate: isResolved ? draft.resolvedDate || now.slice(0, 10) : undefined,
        resolvedOdometer:
          isResolved &&
          typeof draft.resolvedOdometer === 'number' &&
          Number.isFinite(draft.resolvedOdometer) &&
          draft.resolvedOdometer >= 0
            ? Math.round(draft.resolvedOdometer)
            : undefined,
        resolvedExpenseId: isResolved ? draft.resolvedExpenseId || undefined : undefined,
        tripId: draft.tripId || undefined,
      };

      const householdId =
        mode === 'demo' ? DEMO_HOUSEHOLD_ID : profile.householdId || 'pending-household';

      const next: VehicleIssue = {
        ...cleaned,
        id,
        householdId,
        version: 1,
        syncStatus: mode === 'demo' ? 'synced' : 'pending',
        createdAt: now,
        updatedAt: now,
      };

      if (mode === 'demo') {
        const newAttachments: Attachment[] = [];
        for (const f of files) {
          const attId = generateUuid();
          const att: Attachment = {
            id: attId,
            householdId: DEMO_HOUSEHOLD_ID,
            entityType: 'issue',
            entityId: id,
            r2Key: '',
            fileName: f.name || `issue-${cleaned.reportedDate}`,
            mimeType: f.type || 'application/octet-stream',
            byteSize: f.size,
            hasLocalBlob: true,
            syncStatus: 'synced',
            createdAt: now,
          };
          await putPendingAttachmentBlobLocal({
            attachmentId: attId,
            entityType: 'issue',
            entityId: id,
            fileName: att.fileName,
            mimeType: att.mimeType,
            date: cleaned.reportedDate,
            blob: f,
            createdAt: now,
          });
          newAttachments.push(att);
        }
        const nextIssues = sortVehicleIssuesDesc([next, ...vehicleIssuesRef.current]);
        const nextAttachments = [...newAttachments, ...recordsBridge.getAttachments()];
        vehicleIssuesRef.current = nextIssues;
        setVehicleIssues(nextIssues);
        recordsBridge.setAttachments(nextAttachments);
        bridge.persistDemoSnapshot({
          vehicleIssues: nextIssues,
          attachments: nextAttachments,
        });
        pushToast(`Logged issue "${cleaned.title}".`);
        return id;
      }

      await putVehicleIssueLocal(next);
      for (const f of files) {
        const attId = generateUuid();
        const att: Attachment = {
          id: attId,
          householdId,
          entityType: 'issue',
          entityId: id,
          r2Key: '',
          fileName: f.name || `issue-${cleaned.reportedDate}`,
          mimeType: f.type || 'application/octet-stream',
          byteSize: f.size,
          hasLocalBlob: true,
          syncStatus: 'pending',
          createdAt: now,
        };
        await putAttachmentLocal(att);
        await putPendingAttachmentBlobLocal({
          attachmentId: attId,
          entityType: 'issue',
          entityId: id,
          fileName: att.fileName,
          mimeType: att.mimeType,
          date: cleaned.reportedDate,
          blob: f,
          createdAt: now,
        });
      }

      await bridge.refreshFromIndexedDb();
      if (isOnline && isConnected) {
        pushToast(
          files.length > 0
            ? `Logged "${cleaned.title}" — uploading media & syncing…`
            : `Logged "${cleaned.title}" — syncing…`
        );
        void bridge.triggerBackgroundSync({ silent: true });
      } else {
        pushToast(`Logged "${cleaned.title}" offline — queued for sync.`, 'info');
      }
      return id;
    },
    [bridge, recordsBridge, pushToast]
  );

  const editVehicleIssue = useCallback(
    async (
      issueId: string,
      draft: Partial<VehicleIssueDraft>,
      mediaFiles?: File | File[] | null
    ) => {
      const files = normalizeFilesArg(mediaFiles);
      for (const f of files) {
        const err = validateIssueMediaFile(f);
        if (err) {
          pushToast(err, 'error');
          throw new Error(err);
        }
      }

      const existing = vehicleIssuesRef.current.find((i) => i.id === issueId);
      if (!existing) return;

      const { mode, isOnline, isConnected } = bridge.getSession();
      const now = new Date().toISOString();
      const merged: VehicleIssue = {
        ...existing,
        ...draft,
        vehicleId:
          typeof draft.vehicleId === 'string' && draft.vehicleId.trim()
            ? draft.vehicleId.trim()
            : existing.vehicleId,
        updatedAt: now,
        syncStatus: mode === 'demo' ? 'synced' : 'pending',
      };

      if (typeof merged.title === 'string') merged.title = merged.title.trim();
      if (merged.status === 'resolved') {
        if (!merged.resolvedDate) merged.resolvedDate = now.slice(0, 10);
      } else if ('status' in draft) {
        delete merged.resolvedDate;
        delete merged.resolvedOdometer;
        delete merged.resolvedExpenseId;
      }
      if ('tripId' in draft && !draft.tripId) delete merged.tripId;
      if ('reportedOdometer' in draft && draft.reportedOdometer === undefined) {
        delete merged.reportedOdometer;
      }
      if ('resolvedOdometer' in draft && draft.resolvedOdometer === undefined) {
        delete merged.resolvedOdometer;
      }
      if ('resolvedExpenseId' in draft && !draft.resolvedExpenseId) {
        delete merged.resolvedExpenseId;
      }

      if (mode === 'demo') {
        const newAttachments: Attachment[] = [];
        for (const f of files) {
          const attId = generateUuid();
          const att: Attachment = {
            id: attId,
            householdId: DEMO_HOUSEHOLD_ID,
            entityType: 'issue',
            entityId: issueId,
            r2Key: '',
            fileName: f.name || `issue-${merged.reportedDate}`,
            mimeType: f.type || 'application/octet-stream',
            byteSize: f.size,
            hasLocalBlob: true,
            syncStatus: 'synced',
            createdAt: now,
          };
          await putPendingAttachmentBlobLocal({
            attachmentId: attId,
            entityType: 'issue',
            entityId: issueId,
            fileName: att.fileName,
            mimeType: att.mimeType,
            date: merged.reportedDate,
            blob: f,
            createdAt: now,
          });
          newAttachments.push(att);
        }

        const nextIssues = sortVehicleIssuesDesc(
          vehicleIssuesRef.current.map((i) => (i.id === issueId ? merged : i))
        );
        const nextAttachments = [...newAttachments, ...recordsBridge.getAttachments()];
        vehicleIssuesRef.current = nextIssues;
        setVehicleIssues(nextIssues);
        recordsBridge.setAttachments(nextAttachments);
        bridge.persistDemoSnapshot({
          vehicleIssues: nextIssues,
          attachments: nextAttachments,
        });
        pushToast('Issue updated.');
        return;
      }

      await putVehicleIssueLocal(merged);
      for (const f of files) {
        const attId = generateUuid();
        const att: Attachment = {
          id: attId,
          householdId: merged.householdId,
          entityType: 'issue',
          entityId: issueId,
          r2Key: '',
          fileName: f.name || `issue-${merged.reportedDate}`,
          mimeType: f.type || 'application/octet-stream',
          byteSize: f.size,
          hasLocalBlob: true,
          syncStatus: 'pending',
          createdAt: now,
        };
        await putAttachmentLocal(att);
        await putPendingAttachmentBlobLocal({
          attachmentId: attId,
          entityType: 'issue',
          entityId: issueId,
          fileName: att.fileName,
          mimeType: att.mimeType,
          date: merged.reportedDate,
          blob: f,
          createdAt: now,
        });
      }

      await bridge.refreshFromIndexedDb();
      if (isOnline && isConnected) {
        pushToast('Issue updated — syncing…');
        void bridge.triggerBackgroundSync({ silent: true });
      } else {
        pushToast('Issue updated offline — queued for sync.', 'info');
      }
    },
    [bridge, recordsBridge, pushToast]
  );

  const removeVehicleIssue = useCallback(
    async (issueId: string) => {
      const { mode, isOnline, isConnected } = bridge.getSession();
      const linkedAtts = recordsBridge
        .getAttachments()
        .filter((a) => a.entityType === 'issue' && a.entityId === issueId);

      if (mode === 'demo') {
        for (const a of linkedAtts) {
          await deletePendingAttachmentBlobLocal(a.id).catch(() => undefined);
        }
        const nextIssues = vehicleIssuesRef.current.filter((i) => i.id !== issueId);
        const nextAttachments = recordsBridge
          .getAttachments()
          .filter((a) => !(a.entityType === 'issue' && a.entityId === issueId));
        vehicleIssuesRef.current = nextIssues;
        setVehicleIssues(nextIssues);
        recordsBridge.setAttachments(nextAttachments);
        bridge.persistDemoSnapshot({
          vehicleIssues: nextIssues,
          attachments: nextAttachments,
        });
        pushToast('Issue deleted.', 'info');
        return;
      }

      for (const a of linkedAtts) {
        await deleteAttachmentLocal(a.id);
      }
      await deleteVehicleIssueLocal(issueId);
      await putPendingDeleteLocal('vehicleIssue', issueId);
      await bridge.refreshFromIndexedDb();

      if (isOnline && isConnected) {
        pushToast('Issue deleted.', 'info');
        void bridge.triggerBackgroundSync({ silent: true });
      } else {
        pushToast('Issue deleted offline — queued for sync.', 'info');
      }
    },
    [bridge, recordsBridge, pushToast]
  );

  const value = useMemo<IssuesContextValue>(
    () => ({
      vehicleIssues,
      addVehicleIssue,
      editVehicleIssue,
      removeVehicleIssue,
    }),
    [vehicleIssues, addVehicleIssue, editVehicleIssue, removeVehicleIssue]
  );

  return <IssuesContext.Provider value={value}>{children}</IssuesContext.Provider>;
};

export function useIssues(): IssuesContextValue {
  const ctx = useContext(IssuesContext);
  if (!ctx) throw new Error('useIssues must be used inside IssuesProvider');
  return ctx;
}
