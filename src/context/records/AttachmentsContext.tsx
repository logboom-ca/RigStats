import React, { createContext, useCallback, useContext, useMemo, useRef, useState } from 'react';
import {
  fetchAttachmentBlobRemote,
  fetchReceiptRemote,
  scanReceiptRemote,
} from '../../services/apiClient';
import { DEMO_HOUSEHOLD_ID, generateUuid } from '../../services/backupService';
import {
  deleteAttachmentLocal,
  deletePendingAttachmentBlobLocal,
  getPendingAttachmentBlobLocal,
  getReceiptBlobLocal,
  putAttachmentLocal,
  putPendingAttachmentBlobLocal,
  putPendingDeleteLocal,
} from '../../services/localDb';
import {
  validateIssueMediaFile,
  type Attachment,
  type AttachmentEntityType,
  type Expense,
  type ScannedReceiptData,
} from '../../types';
import { useSyncBridge, useUiPreferences } from '../SyncContext';
import { useRecordsBridge } from './RecordsBridgeContext';

export interface AttachmentsContextValue {
  attachments: Attachment[];
  scanReceipt: (file: File) => Promise<ScannedReceiptData>;
  getEntityAttachments: (entityType: AttachmentEntityType, entityId: string) => Attachment[];
  uploadAttachment: (
    entityType: AttachmentEntityType,
    entityId: string,
    file: File,
    date?: string
  ) => Promise<Attachment>;
  deleteAttachment: (attachmentId: string) => Promise<void>;
  loadAttachmentFile: (
    attachment: Attachment
  ) => Promise<{ blob: Blob; contentType: string; fileName: string }>;
  loadReceiptForExpense: (
    expense: Expense
  ) => Promise<{ blob: Blob; contentType: string; fileName: string }>;
}

const AttachmentsContext = createContext<AttachmentsContextValue | null>(null);

export const AttachmentsProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const bridge = useSyncBridge();
  const recordsBridge = useRecordsBridge();
  const { pushToast } = useUiPreferences();

  const [attachments, setAttachments] = useState<Attachment[]>([]);
  const attachmentsRef = useRef<Attachment[]>(attachments);
  attachmentsRef.current = attachments;

  recordsBridge.registerAttachmentsSlice({
    get: () => attachmentsRef.current,
    set: (next) => {
      attachmentsRef.current = next;
      setAttachments(next);
    },
  });

  const scanReceipt = useCallback(
    async (file: File): Promise<ScannedReceiptData> => {
      const { isOnline, isConnected, profile } = bridge.getSession();
      if (!isOnline) {
        throw new Error('Offline — AI scanning requires an internet connection.');
      }
      if (!isConnected) {
        throw new Error('Connect a Household PIN in Settings to use AI receipt scanning.');
      }
      return scanReceiptRemote(profile.householdPin.trim(), file);
    },
    [bridge]
  );

  const getEntityAttachments = useCallback(
    (entityType: AttachmentEntityType, entityId: string): Attachment[] =>
      attachments.filter((a) => a.entityType === entityType && a.entityId === entityId),
    [attachments]
  );

  const uploadAttachment = useCallback(
    async (
      entityType: AttachmentEntityType,
      entityId: string,
      file: File,
      date?: string
    ): Promise<Attachment> => {
      if (entityType === 'issue') {
        const validationErr = validateIssueMediaFile(file);
        if (validationErr) {
          pushToast(validationErr, 'error');
          throw new Error(validationErr);
        }
      }
      const { mode, profile, isOnline, isConnected } = bridge.getSession();
      const now = new Date().toISOString();
      const id = generateUuid();
      const householdId =
        mode === 'demo' ? DEMO_HOUSEHOLD_ID : profile.householdId || 'pending-household';

      const nextAtt: Attachment = {
        id,
        householdId,
        entityType,
        entityId,
        r2Key: '',
        fileName: file.name || `attachment-${id.slice(0, 6)}`,
        mimeType: file.type || 'application/octet-stream',
        byteSize: file.size,
        hasLocalBlob: true,
        syncStatus: mode === 'demo' ? 'synced' : 'pending',
        createdAt: now,
      };

      await putPendingAttachmentBlobLocal({
        attachmentId: id,
        entityType,
        entityId,
        fileName: nextAtt.fileName,
        mimeType: nextAtt.mimeType,
        date: date || now.slice(0, 10),
        blob: file,
        createdAt: now,
      });

      if (mode === 'demo') {
        const nextList = [nextAtt, ...attachmentsRef.current];
        attachmentsRef.current = nextList;
        setAttachments(nextList);
        bridge.persistDemoSnapshot({ attachments: nextList });
        pushToast(`Attached "${nextAtt.fileName}".`);
        return nextAtt;
      }

      await putAttachmentLocal(nextAtt);
      await bridge.refreshFromIndexedDb();

      if (isOnline && isConnected) {
        void bridge.triggerBackgroundSync({ silent: true });
      }
      return nextAtt;
    },
    [bridge, pushToast]
  );

  const deleteAttachment = useCallback(
    async (attachmentId: string) => {
      const { mode, isOnline, isConnected } = bridge.getSession();
      await deletePendingAttachmentBlobLocal(attachmentId).catch(() => undefined);

      if (mode === 'demo') {
        const nextList = attachmentsRef.current.filter((a) => a.id !== attachmentId);
        attachmentsRef.current = nextList;
        setAttachments(nextList);
        bridge.persistDemoSnapshot({ attachments: nextList });
        pushToast('Attachment removed.', 'info');
        return;
      }

      await deleteAttachmentLocal(attachmentId);
      await putPendingDeleteLocal('attachment', attachmentId);
      await bridge.refreshFromIndexedDb();

      if (isOnline && isConnected) {
        void bridge.triggerBackgroundSync({ silent: true });
      }
      pushToast('Attachment removed.', 'info');
    },
    [bridge, pushToast]
  );

  const loadAttachmentFile = useCallback(
    async (
      attachment: Attachment
    ): Promise<{ blob: Blob; contentType: string; fileName: string }> => {
      const local = await getPendingAttachmentBlobLocal(attachment.id);
      if (local) {
        return {
          blob: local.blob,
          contentType: local.mimeType || local.blob.type || 'application/octet-stream',
          fileName: local.fileName || attachment.fileName,
        };
      }
      const { isConnected, profile } = bridge.getSession();
      if (!isConnected) {
        throw new Error('Attachment file is not available locally.');
      }
      const remote = await fetchAttachmentBlobRemote(profile.householdPin.trim(), attachment.id);
      return {
        blob: remote.blob,
        contentType: remote.contentType,
        fileName: attachment.fileName || `attachment-${attachment.id.slice(0, 6)}`,
      };
    },
    [bridge]
  );

  const loadReceiptForExpense = useCallback(
    async (
      expense: Expense
    ): Promise<{ blob: Blob; contentType: string; fileName: string }> => {
      const linked = attachmentsRef.current.find(
        (a) => a.entityType === 'expense' && a.entityId === expense.id
      );
      if (linked) {
        return loadAttachmentFile(linked);
      }

      const localBlob = await getReceiptBlobLocal(expense.id);
      if (localBlob) {
        return {
          blob: localBlob.blob,
          contentType: localBlob.mimeType || localBlob.blob.type || 'application/octet-stream',
          fileName: localBlob.fileName || `receipt-${expense.date}`,
        };
      }

      const { isConnected, profile } = bridge.getSession();
      if (!isConnected) {
        throw new Error('Receipt file is not available locally.');
      }
      const remote = await fetchReceiptRemote(profile.householdPin.trim(), expense.id);
      const ext = remote.contentType.includes('pdf') ? 'pdf' : 'jpg';
      return {
        blob: remote.blob,
        contentType: remote.contentType,
        fileName: `rigstats-receipt-${expense.date}-${expense.id.slice(0, 6)}.${ext}`,
      };
    },
    [bridge, loadAttachmentFile]
  );

  const value = useMemo<AttachmentsContextValue>(
    () => ({
      attachments,
      scanReceipt,
      getEntityAttachments,
      uploadAttachment,
      deleteAttachment,
      loadAttachmentFile,
      loadReceiptForExpense,
    }),
    [
      attachments,
      scanReceipt,
      getEntityAttachments,
      uploadAttachment,
      deleteAttachment,
      loadAttachmentFile,
      loadReceiptForExpense,
    ]
  );

  return <AttachmentsContext.Provider value={value}>{children}</AttachmentsContext.Provider>;
};

export function useAttachments(): AttachmentsContextValue {
  const ctx = useContext(AttachmentsContext);
  if (!ctx) throw new Error('useAttachments must be used inside AttachmentsProvider');
  return ctx;
}
