import React, { createContext, useCallback, useContext, useMemo, useRef, useState } from 'react';
import { applyExpenseBulkEditPatch, applyExpenseRowPatch } from '../../domain/shared';
import { getServiceRotationEventId, isTireRotationExpense } from '../../domain/tires';
import { upsertExpensesRemote } from '../../services/apiClient';
import { DEMO_HOUSEHOLD_ID, generateUuid } from '../../services/backupService';
import {
  clearExpenseReferencesLocal,
  deleteAttachmentLocal,
  deleteExpenseLocal,
  deletePendingAttachmentBlobLocal,
  deleteReceiptBlobLocal,
  deleteTireEventLocal,
  putAttachmentLocal,
  putExpenseLocal,
  putExpensesBulkLocal,
  putPendingAttachmentBlobLocal,
  putPendingDeleteLocal,
  sortExpensesDesc,
} from '../../services/localDb';
import { BATCH_CHUNK_SIZE } from '../../services/syncEngine';
import { normalizeWheelPositions } from '../../data/expenseTaxonomy';
import {
  validateAttachmentFile,
  type Attachment,
  type Expense,
  type ExpenseBatchRowPatch,
  type ExpenseBulkEditPatch,
  type ExpenseDraft,
} from '../../types';
import { useSyncBridge, useUiPreferences } from '../SyncContext';
import { normalizeFilesArg, useRecordsBridge } from './RecordsBridgeContext';

export interface ExpensesContextValue {
  expenses: Expense[];
  addExpense: (
    draft: ExpenseDraft,
    receiptFiles?: File | File[] | null,
    resolvedIssueIds?: string[]
  ) => Promise<string>;
  addExpensesBatch: (
    drafts: ExpenseDraft[],
    onProgress?: (completed: number, total: number) => void
  ) => Promise<number>;
  editExpense: (
    expenseId: string,
    draft: ExpenseDraft,
    receiptFiles?: File | File[] | null,
    resolvedIssueIds?: string[]
  ) => Promise<void>;
  bulkEditExpenses: (expenseIds: string[], patch: ExpenseBulkEditPatch) => Promise<number>;
  batchUpdateExpenses: (
    updates: Array<{ id: string; patch: ExpenseBatchRowPatch }>
  ) => Promise<number>;
  removeExpense: (expenseId: string) => Promise<void>;
  removeExpensesBatch: (expenseIds: string[]) => Promise<number>;
}

export function sanitizeExpenseDraft(draft: ExpenseDraft): ExpenseDraft {
  const clean: ExpenseDraft = { ...draft };
  if (clean.type !== 'maintenance') {
    delete clean.nextDueOdometer;
    delete clean.warrantyExpires;
    delete clean.maintenancePlanIds;
    delete clean.positions;
    if (clean.type === 'fuel') {
      delete clean.nextDueDate;
    }
  } else {
    if (
      typeof clean.nextDueOdometer !== 'number' ||
      !Number.isFinite(clean.nextDueOdometer) ||
      clean.nextDueOdometer < 1
    ) {
      delete clean.nextDueOdometer;
    } else {
      clean.nextDueOdometer = Math.round(clean.nextDueOdometer);
    }
    if (!clean.nextDueDate?.trim()) delete clean.nextDueDate;
    if (!clean.warrantyExpires?.trim()) delete clean.warrantyExpires;
    if (clean.maintenancePlanIds && clean.maintenancePlanIds.length === 0) {
      delete clean.maintenancePlanIds;
    }
    if (clean.positions !== undefined) {
      const normalizedPositions = normalizeWheelPositions(clean.positions);
      if (normalizedPositions.length > 0) {
        clean.positions = normalizedPositions;
      } else {
        delete clean.positions;
      }
    }
  }

  if (clean.type !== 'fuel') {
    delete clean.litres;
    delete clean.pricePerLitre;
    delete clean.pumpDiscountPerLitre;
    delete clean.originalVolume;
    delete clean.originalVolumeUnit;
    delete clean.fuelGrade;
    delete clean.isFullTank;
    delete clean.missedFillUp;
    delete clean.towing;
    delete clean.isOffRoad;
    delete clean.trailerId;
    delete clean.isDraft;

    if (Array.isArray(clean.lineItems)) {
      const cleanedItems = clean.lineItems
        .slice(0, 50)
        .map((li, idx) => {
          const label = String(li.label || '').trim().slice(0, 120);
          if (!label) return null;
          const amountRaw = Number(li.amount);
          const amount =
            Number.isFinite(amountRaw) && amountRaw >= 0
              ? Number(amountRaw.toFixed(2))
              : 0;
          const subCategory = li.subCategory?.trim().slice(0, 60) || undefined;
          const positions =
            clean.type === 'maintenance' ? normalizeWheelPositions(li.positions) : [];
          const maintenancePlanId =
            clean.type === 'maintenance' && li.maintenancePlanId?.trim()
              ? li.maintenancePlanId.trim()
              : undefined;
          const notes = li.notes?.trim().slice(0, 250) || undefined;
          return {
            id: li.id?.trim() || `li-${idx + 1}`,
            label,
            amount,
            ...(subCategory ? { subCategory } : {}),
            ...(positions.length > 0 ? { positions } : {}),
            ...(maintenancePlanId ? { maintenancePlanId } : {}),
            ...(notes ? { notes } : {}),
          };
        })
        .filter((item): item is NonNullable<typeof item> => item !== null);

      if (cleanedItems.length > 0) {
        clean.lineItems = cleanedItems;
        if (clean.type === 'maintenance') {
          const mergedPlanIds = new Set<string>(clean.maintenancePlanIds || []);
          for (const li of cleanedItems) {
            if (li.maintenancePlanId) mergedPlanIds.add(li.maintenancePlanId);
          }
          if (mergedPlanIds.size > 0) {
            clean.maintenancePlanIds = Array.from(mergedPlanIds);
          }
        }
      } else {
        delete clean.lineItems;
      }
    } else {
      delete clean.lineItems;
    }
  } else {
    delete clean.lineItems;
    if (clean.isDraft) {
      clean.isDraft = true;
    } else {
      delete clean.isDraft;
    }
    if (!clean.towing) {
      delete clean.trailerId;
    }
    if (
      typeof clean.pumpDiscountPerLitre !== 'number' ||
      !Number.isFinite(clean.pumpDiscountPerLitre) ||
      clean.pumpDiscountPerLitre <= 0
    ) {
      clean.pumpDiscountPerLitre = 0;
    }
    if (!clean.originalVolumeUnit) {
      clean.originalVolumeUnit = 'L';
    }
  }

  if (clean.currency === 'CAD') {
    delete clean.originalTotalCost;
    delete clean.exchangeRateToCad;
  }

  return clean;
}

const ExpensesContext = createContext<ExpensesContextValue | null>(null);

export const ExpensesProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const bridge = useSyncBridge();
  const recordsBridge = useRecordsBridge();
  const { pushToast } = useUiPreferences();

  const [expenses, setExpenses] = useState<Expense[]>([]);
  const expensesRef = useRef<Expense[]>(expenses);
  expensesRef.current = expenses;

  recordsBridge.registerExpensesSlice({
    get: () => expensesRef.current,
    set: (next) => {
      expensesRef.current = next;
      setExpenses(next);
    },
  });

  const addExpense = useCallback(
    async (
      draft: ExpenseDraft,
      receiptFiles?: File | File[] | null,
      resolvedIssueIds?: string[]
    ): Promise<string> => {
      const { mode, profile, isOnline, isConnected, driverDisplayName } = bridge.getSession();
      const now = new Date().toISOString();
      const id = generateUuid();
      const cleanDraft = sanitizeExpenseDraft(draft);
      const files = normalizeFilesArg(receiptFiles);
      for (const f of files) {
        const validationErr = validateAttachmentFile(f, 'expense');
        if (validationErr) {
          pushToast(validationErr, 'error');
          throw new Error(validationErr);
        }
      }

      if (mode === 'demo') {
        const next: Expense = {
          ...cleanDraft,
          id,
          householdId: DEMO_HOUSEHOLD_ID,
          submittedBy: cleanDraft.submittedBy || driverDisplayName,
          hasLocalReceipt: files.length > 0,
          receiptMimeType: files[0]?.type || cleanDraft.receiptMimeType,
          version: 1,
          syncStatus: 'synced',
          createdAt: now,
          updatedAt: now,
        };

        const newAttachments: Attachment[] = [];
        for (const f of files) {
          const attId = generateUuid();
          const att: Attachment = {
            id: attId,
            householdId: DEMO_HOUSEHOLD_ID,
            entityType: 'expense',
            entityId: id,
            r2Key: '',
            fileName: f.name || `receipt-${cleanDraft.date}`,
            mimeType: f.type || 'application/octet-stream',
            byteSize: f.size,
            hasLocalBlob: true,
            syncStatus: 'synced',
            createdAt: now,
          };
          await putPendingAttachmentBlobLocal({
            attachmentId: attId,
            entityType: 'expense',
            entityId: id,
            fileName: att.fileName,
            mimeType: att.mimeType,
            date: cleanDraft.date,
            blob: f,
            createdAt: now,
          });
          newAttachments.push(att);
        }

        const nextPlans = await recordsBridge.syncMaintenancePlansForExpense(next);
        const nextIssues = await recordsBridge.resolveVehicleIssuesForExpense(
          next,
          resolvedIssueIds
        );
        const nextTireEvents = await recordsBridge.syncTireRotationForExpense(next);
        const nextExpenses = sortExpensesDesc([next, ...expensesRef.current]);
        const nextAttachments = [...newAttachments, ...recordsBridge.getAttachments()];
        expensesRef.current = nextExpenses;
        setExpenses(nextExpenses);
        recordsBridge.setAttachments(nextAttachments);
        bridge.persistDemoSnapshot({
          expenses: nextExpenses,
          maintenancePlans: nextPlans,
          vehicleIssues: nextIssues,
          tireEvents: nextTireEvents,
          attachments: nextAttachments,
        });
        const resolvedCount = resolvedIssueIds?.length || 0;
        pushToast(
          resolvedCount > 0
            ? `Repair saved & ${resolvedCount} issue${resolvedCount === 1 ? '' : 's'} marked resolved.`
            : files.length > 0
            ? `Expense & ${files.length} attachment${files.length === 1 ? '' : 's'} saved locally.`
            : 'Expense saved locally.'
        );
        return id;
      }

      const next: Expense = {
        ...cleanDraft,
        id,
        householdId: profile.householdId || 'pending-household',
        submittedBy: cleanDraft.submittedBy || driverDisplayName,
        hasLocalReceipt: files.length > 0,
        receiptMimeType: files[0]?.type || cleanDraft.receiptMimeType,
        version: 1,
        syncStatus: 'pending',
        createdAt: now,
        updatedAt: now,
      };

      await putExpenseLocal(next);
      await recordsBridge.syncMaintenancePlansForExpense(next);
      await recordsBridge.resolveVehicleIssuesForExpense(next, resolvedIssueIds);
      await recordsBridge.syncTireRotationForExpense(next);

      for (const f of files) {
        const attId = generateUuid();
        const att: Attachment = {
          id: attId,
          householdId: next.householdId,
          entityType: 'expense',
          entityId: id,
          r2Key: '',
          fileName: f.name || `receipt-${cleanDraft.date}`,
          mimeType: f.type || 'application/octet-stream',
          byteSize: f.size,
          hasLocalBlob: true,
          syncStatus: 'pending',
          createdAt: now,
        };
        await putAttachmentLocal(att);
        await putPendingAttachmentBlobLocal({
          attachmentId: attId,
          entityType: 'expense',
          entityId: id,
          fileName: att.fileName,
          mimeType: att.mimeType,
          date: cleanDraft.date,
          blob: f,
          createdAt: now,
        });
      }

      await bridge.refreshFromIndexedDb();

      const resolvedCount = resolvedIssueIds?.length || 0;
      if (isOnline && isConnected) {
        pushToast(
          resolvedCount > 0
            ? `Repair saved & ${resolvedCount} issue${resolvedCount === 1 ? '' : 's'} resolved — syncing…`
            : files.length > 0
            ? 'Saved — uploading attachments & syncing…'
            : 'Saved — syncing…'
        );
        void bridge.triggerBackgroundSync({ silent: true });
      } else {
        pushToast(
          resolvedCount > 0
            ? `Repair saved & ${resolvedCount} issue${resolvedCount === 1 ? '' : 's'} resolved offline — queued for sync.`
            : 'Saved offline — queued in IndexedDB for sync.',
          'info'
        );
      }
      return id;
    },
    [bridge, recordsBridge, pushToast]
  );

  const addExpensesBatch = useCallback(
    async (
      drafts: ExpenseDraft[],
      onProgress?: (completed: number, total: number) => void
    ): Promise<number> => {
      if (drafts.length === 0) return 0;
      const { mode, profile, isOnline, isConnected, driverDisplayName } = bridge.getSession();
      const now = new Date().toISOString();
      const currentPlans = recordsBridge.getMaintenancePlans();

      if (mode === 'demo') {
        const created: Expense[] = drafts.map((d) => ({
          ...sanitizeExpenseDraft(d),
          id: generateUuid(),
          householdId: DEMO_HOUSEHOLD_ID,
          submittedBy: d.submittedBy || driverDisplayName,
          version: 1,
          syncStatus: 'synced',
          createdAt: now,
          updatedAt: now,
        }));
        let nextTireEvents = recordsBridge.getTireEvents();
        for (const exp of created) {
          if (isTireRotationExpense(exp, currentPlans)) {
            nextTireEvents = await recordsBridge.syncTireRotationForExpense(exp);
          }
        }
        onProgress?.(created.length, created.length);
        const merged = sortExpensesDesc([...created, ...expensesRef.current]);
        expensesRef.current = merged;
        setExpenses(merged);
        bridge.persistDemoSnapshot({ expenses: merged, tireEvents: nextTireEvents });
        pushToast(`Imported ${created.length} entries locally.`);
        return created.length;
      }

      const created: Expense[] = drafts.map((d) => ({
        ...sanitizeExpenseDraft(d),
        id: generateUuid(),
        householdId: profile.householdId || 'pending-household',
        submittedBy: d.submittedBy || driverDisplayName,
        version: 1,
        syncStatus: 'pending',
        createdAt: now,
        updatedAt: now,
      }));

      await putExpensesBulkLocal(created);
      let createdRotationEvents = false;
      for (const exp of created) {
        if (isTireRotationExpense(exp, currentPlans)) {
          await recordsBridge.syncTireRotationForExpense(exp);
          createdRotationEvents = true;
        }
      }
      await bridge.refreshFromIndexedDb();

      const pin = profile.householdPin.trim();
      if (isOnline && isConnected) {
        let completed = 0;
        for (let i = 0; i < created.length; i += BATCH_CHUNK_SIZE) {
          const chunk = created.slice(i, i + BATCH_CHUNK_SIZE);
          const res = await upsertExpensesRemote(pin, chunk);
          const syncedSet = new Set(res.syncedIds);
          await putExpensesBulkLocal(
            chunk
              .filter((e) => syncedSet.has(e.id))
              .map((e) => ({
                ...e,
                version: res.updatedVersions[e.id] ?? 1,
                syncStatus: 'synced' as const,
              }))
          );
          completed += chunk.length;
          onProgress?.(completed, created.length);
        }
        await bridge.refreshFromIndexedDb();
        bridge.setLastSyncedAtDirect(new Date().toISOString());
        if (createdRotationEvents) {
          void bridge.triggerBackgroundSync({ silent: true });
        }
        pushToast(`Imported & synced ${created.length} entries.`);
      } else {
        onProgress?.(created.length, created.length);
        pushToast(`Saved ${created.length} imported entries offline — queued for sync.`, 'info');
      }

      return created.length;
    },
    [bridge, recordsBridge, pushToast]
  );

  const editExpense = useCallback(
    async (
      expenseId: string,
      draft: ExpenseDraft,
      receiptFiles?: File | File[] | null,
      resolvedIssueIds?: string[]
    ) => {
      const { mode, isOnline, isConnected } = bridge.getSession();
      const now = new Date().toISOString();
      const cleanDraft = sanitizeExpenseDraft(draft);
      const files = normalizeFilesArg(receiptFiles);
      for (const f of files) {
        const validationErr = validateAttachmentFile(f, 'expense');
        if (validationErr) {
          pushToast(validationErr, 'error');
          throw new Error(validationErr);
        }
      }

      const applyEditedExpense = (base: Expense): Expense => {
        const next: Expense = {
          ...base,
          ...cleanDraft,
          hasLocalReceipt: files.length > 0 ? true : base.hasLocalReceipt,
          receiptKey: base.receiptKey,
          receiptMimeType: files[0]?.type || cleanDraft.receiptMimeType || base.receiptMimeType,
          updatedAt: now,
        };
        if (!cleanDraft.tripId || (cleanDraft.type !== 'fuel' && cleanDraft.type !== 'operating')) {
          delete next.tripId;
        }
        if (cleanDraft.type !== 'maintenance') {
          delete next.nextDueOdometer;
          delete next.nextDueDate;
          delete next.warrantyExpires;
          delete next.maintenancePlanIds;
          delete next.positions;
        } else {
          if (cleanDraft.nextDueOdometer === undefined) delete next.nextDueOdometer;
          if (!cleanDraft.nextDueDate) delete next.nextDueDate;
          if (!cleanDraft.warrantyExpires) delete next.warrantyExpires;
          if (!cleanDraft.maintenancePlanIds || cleanDraft.maintenancePlanIds.length === 0) {
            delete next.maintenancePlanIds;
          }
          if (!cleanDraft.positions || cleanDraft.positions.length === 0) {
            delete next.positions;
          }
        }
        if (cleanDraft.type !== 'fuel') {
          delete next.litres;
          delete next.pricePerLitre;
          delete next.pumpDiscountPerLitre;
          delete next.originalVolume;
          delete next.originalVolumeUnit;
          delete next.fuelGrade;
          delete next.isFullTank;
          delete next.missedFillUp;
          delete next.towing;
          delete next.isOffRoad;
          delete next.trailerId;
          delete next.isDraft;
          if (!cleanDraft.lineItems || cleanDraft.lineItems.length === 0) {
            delete next.lineItems;
          }
        } else {
          delete next.lineItems;
          if (!cleanDraft.isDraft) delete next.isDraft;
          if (!cleanDraft.towing) {
            delete next.trailerId;
          }
        }
        if (cleanDraft.currency === 'CAD') {
          delete next.originalTotalCost;
          delete next.exchangeRateToCad;
        }
        if (cleanDraft.latitude === undefined) delete next.latitude;
        if (cleanDraft.longitude === undefined) delete next.longitude;
        if (!cleanDraft.odometerEstimated) delete next.odometerEstimated;
        return next;
      };

      const existing = expensesRef.current.find((e) => e.id === expenseId);
      if (!existing) return;

      const updatedExpense: Expense = {
        ...applyEditedExpense(existing),
        syncStatus: mode === 'demo' ? 'synced' : 'pending',
      };

      if (mode === 'demo') {
        const newAttachments: Attachment[] = [];
        for (const f of files) {
          const attId = generateUuid();
          const att: Attachment = {
            id: attId,
            householdId: DEMO_HOUSEHOLD_ID,
            entityType: 'expense',
            entityId: expenseId,
            r2Key: '',
            fileName: f.name || `receipt-${cleanDraft.date}`,
            mimeType: f.type || 'application/octet-stream',
            byteSize: f.size,
            hasLocalBlob: true,
            syncStatus: 'synced',
            createdAt: now,
          };
          await putPendingAttachmentBlobLocal({
            attachmentId: attId,
            entityType: 'expense',
            entityId: expenseId,
            fileName: att.fileName,
            mimeType: att.mimeType,
            date: cleanDraft.date,
            blob: f,
            createdAt: now,
          });
          newAttachments.push(att);
        }

        const nextPlans = await recordsBridge.syncMaintenancePlansForExpense(updatedExpense);
        const nextIssues = await recordsBridge.resolveVehicleIssuesForExpense(
          updatedExpense,
          resolvedIssueIds
        );
        const nextTireEvents = await recordsBridge.syncTireRotationForExpense(updatedExpense);
        const nextExpenses = sortExpensesDesc(
          expensesRef.current.map((e) => (e.id === expenseId ? updatedExpense : e))
        );
        const nextAttachments = [...newAttachments, ...recordsBridge.getAttachments()];
        expensesRef.current = nextExpenses;
        setExpenses(nextExpenses);
        recordsBridge.setAttachments(nextAttachments);
        bridge.persistDemoSnapshot({
          expenses: nextExpenses,
          maintenancePlans: nextPlans,
          vehicleIssues: nextIssues,
          tireEvents: nextTireEvents,
          attachments: nextAttachments,
        });
        pushToast('Expense updated.');
        return;
      }

      await putExpenseLocal(updatedExpense);
      await recordsBridge.syncMaintenancePlansForExpense(updatedExpense);
      await recordsBridge.resolveVehicleIssuesForExpense(updatedExpense, resolvedIssueIds);
      await recordsBridge.syncTireRotationForExpense(updatedExpense);

      for (const f of files) {
        const attId = generateUuid();
        const att: Attachment = {
          id: attId,
          householdId: updatedExpense.householdId,
          entityType: 'expense',
          entityId: expenseId,
          r2Key: '',
          fileName: f.name || `receipt-${cleanDraft.date}`,
          mimeType: f.type || 'application/octet-stream',
          byteSize: f.size,
          hasLocalBlob: true,
          syncStatus: 'pending',
          createdAt: now,
        };
        await putAttachmentLocal(att);
        await putPendingAttachmentBlobLocal({
          attachmentId: attId,
          entityType: 'expense',
          entityId: expenseId,
          fileName: att.fileName,
          mimeType: att.mimeType,
          date: cleanDraft.date,
          blob: f,
          createdAt: now,
        });
      }

      await bridge.refreshFromIndexedDb();

      if (isOnline && isConnected) {
        pushToast('Expense updated — syncing…');
        void bridge.triggerBackgroundSync({ silent: true });
      } else {
        pushToast('Updated offline — queued for sync.', 'info');
      }
    },
    [bridge, recordsBridge, pushToast]
  );

  const bulkEditExpenses = useCallback(
    async (expenseIds: string[], patch: ExpenseBulkEditPatch): Promise<number> => {
      if (expenseIds.length === 0) return 0;
      const { mode, isOnline, isConnected } = bridge.getSession();
      const now = new Date().toISOString();
      const idSet = new Set(expenseIds);

      const originalTargets = expensesRef.current.filter((e) => idSet.has(e.id));
      if (originalTargets.length === 0) return 0;

      const updatedById = new Map<string, Expense>();
      for (const exp of originalTargets) {
        updatedById.set(
          exp.id,
          applyExpenseBulkEditPatch(exp, patch, now, mode === 'demo' ? 'synced' : 'pending')
        );
      }

      if (mode === 'demo') {
        let nextTireEvents = recordsBridge.getTireEvents();
        for (const orig of originalTargets) {
          const updated = updatedById.get(orig.id)!;
          if (orig.type === 'maintenance' || updated.type === 'maintenance') {
            nextTireEvents = await recordsBridge.syncTireRotationForExpense(updated);
          }
        }
        const nextExpenses = sortExpensesDesc(
          expensesRef.current.map((e) => updatedById.get(e.id) || e)
        );
        expensesRef.current = nextExpenses;
        setExpenses(nextExpenses);
        bridge.persistDemoSnapshot({
          expenses: nextExpenses,
          tireEvents: nextTireEvents,
        });
        pushToast(
          `Updated ${originalTargets.length} expense ${
            originalTargets.length === 1 ? 'entry' : 'entries'
          }.`
        );
        return originalTargets.length;
      }

      const updatedList = Array.from(updatedById.values());
      await putExpensesBulkLocal(updatedList);
      for (const orig of originalTargets) {
        const updated = updatedById.get(orig.id)!;
        if (orig.type === 'maintenance' || updated.type === 'maintenance') {
          await recordsBridge.syncTireRotationForExpense(updated);
        }
      }
      await bridge.refreshFromIndexedDb();

      if (isOnline && isConnected) {
        pushToast(
          `Updated ${updatedList.length} ${
            updatedList.length === 1 ? 'entry' : 'entries'
          } — syncing…`
        );
        void bridge.triggerBackgroundSync({ silent: true });
      } else {
        pushToast(
          `Updated ${updatedList.length} ${
            updatedList.length === 1 ? 'entry' : 'entries'
          } offline — queued for sync.`,
          'info'
        );
      }

      return updatedList.length;
    },
    [bridge, recordsBridge, pushToast]
  );

  const batchUpdateExpenses = useCallback(
    async (updates: Array<{ id: string; patch: ExpenseBatchRowPatch }>): Promise<number> => {
      if (updates.length === 0) return 0;
      const { mode, isOnline, isConnected } = bridge.getSession();
      const now = new Date().toISOString();
      const patchById = new Map(updates.map((u) => [u.id, u.patch]));

      const originalTargets = expensesRef.current.filter((e) => patchById.has(e.id));
      if (originalTargets.length === 0) return 0;

      const updatedById = new Map<string, Expense>();
      for (const exp of originalTargets) {
        const patch = patchById.get(exp.id)!;
        updatedById.set(
          exp.id,
          applyExpenseRowPatch(exp, patch, now, mode === 'demo' ? 'synced' : 'pending')
        );
      }

      if (mode === 'demo') {
        let nextTireEvents = recordsBridge.getTireEvents();
        for (const orig of originalTargets) {
          const updated = updatedById.get(orig.id)!;
          if (orig.type === 'maintenance' || updated.type === 'maintenance') {
            nextTireEvents = await recordsBridge.syncTireRotationForExpense(updated);
          }
        }
        const nextExpenses = sortExpensesDesc(
          expensesRef.current.map((e) => updatedById.get(e.id) || e)
        );
        expensesRef.current = nextExpenses;
        setExpenses(nextExpenses);
        bridge.persistDemoSnapshot({
          expenses: nextExpenses,
          tireEvents: nextTireEvents,
        });
        pushToast(
          `Saved ${originalTargets.length} edited ${
            originalTargets.length === 1 ? 'row' : 'rows'
          }.`
        );
        return originalTargets.length;
      }

      const updatedList = Array.from(updatedById.values());
      await putExpensesBulkLocal(updatedList);
      for (const orig of originalTargets) {
        const updated = updatedById.get(orig.id)!;
        if (orig.type === 'maintenance' || updated.type === 'maintenance') {
          await recordsBridge.syncTireRotationForExpense(updated);
        }
      }
      await bridge.refreshFromIndexedDb();

      if (isOnline && isConnected) {
        pushToast(
          `Saved ${updatedList.length} edited ${
            updatedList.length === 1 ? 'row' : 'rows'
          } — syncing…`
        );
        void bridge.triggerBackgroundSync({ silent: true });
      } else {
        pushToast(
          `Saved ${updatedList.length} edited ${
            updatedList.length === 1 ? 'row' : 'rows'
          } offline — queued for sync.`,
          'info'
        );
      }

      return updatedList.length;
    },
    [bridge, recordsBridge, pushToast]
  );

  const removeExpense = useCallback(
    async (expenseId: string) => {
      const { mode, isOnline, isConnected } = bridge.getSession();
      const linkedAtts = recordsBridge
        .getAttachments()
        .filter((a) => a.entityType === 'expense' && a.entityId === expenseId);
      const linkedRotationEventId = getServiceRotationEventId(expenseId);
      const currentTireEvents = recordsBridge.getTireEvents();
      const hasLinkedRotationEvent = currentTireEvents.some(
        (ev) => ev.id === linkedRotationEventId
      );

      if (mode === 'demo') {
        await deleteReceiptBlobLocal(expenseId).catch(() => undefined);
        for (const a of linkedAtts) {
          await deletePendingAttachmentBlobLocal(a.id).catch(() => undefined);
        }
        const nextExpenses = expensesRef.current.filter((e) => e.id !== expenseId);
        const nextIssues = recordsBridge
          .getVehicleIssues()
          .map((issue) =>
            issue.resolvedExpenseId === expenseId
              ? { ...issue, resolvedExpenseId: undefined }
              : issue
          );
        const nextAttachments = recordsBridge
          .getAttachments()
          .filter((a) => !(a.entityType === 'expense' && a.entityId === expenseId));
        const nextTireEvents = hasLinkedRotationEvent
          ? currentTireEvents.filter((ev) => ev.id !== linkedRotationEventId)
          : currentTireEvents;
        expensesRef.current = nextExpenses;
        setExpenses(nextExpenses);
        recordsBridge.setVehicleIssues(nextIssues);
        recordsBridge.setAttachments(nextAttachments);
        if (hasLinkedRotationEvent) recordsBridge.setTireEvents(nextTireEvents);
        bridge.persistDemoSnapshot({
          expenses: nextExpenses,
          vehicleIssues: nextIssues,
          tireEvents: nextTireEvents,
          attachments: nextAttachments,
        });
        pushToast('Expense deleted.', 'info');
        return;
      }

      for (const a of linkedAtts) {
        await deleteAttachmentLocal(a.id);
      }
      if (hasLinkedRotationEvent) {
        await deleteTireEventLocal(linkedRotationEventId);
        await putPendingDeleteLocal('tireEvent', linkedRotationEventId);
      }
      await clearExpenseReferencesLocal(expenseId);
      await deleteExpenseLocal(expenseId);
      await putPendingDeleteLocal('expense', expenseId);
      await bridge.refreshFromIndexedDb();

      if (isOnline && isConnected) {
        pushToast('Expense deleted.', 'info');
        void bridge.triggerBackgroundSync({ silent: true });
      } else {
        pushToast('Deleted locally — will sync removal when online.', 'info');
      }
    },
    [bridge, recordsBridge, pushToast]
  );

  const removeExpensesBatch = useCallback(
    async (expenseIds: string[]): Promise<number> => {
      const uniqueIds = Array.from(new Set(expenseIds)).filter(Boolean);
      if (uniqueIds.length === 0) return 0;

      const existingIds = new Set(expensesRef.current.map((e) => e.id));
      const targetIds = uniqueIds.filter((id) => existingIds.has(id));
      if (targetIds.length === 0) return 0;

      const targetIdSet = new Set(targetIds);
      const { mode, isOnline, isConnected } = bridge.getSession();

      const linkedAtts = recordsBridge
        .getAttachments()
        .filter((a) => a.entityType === 'expense' && targetIdSet.has(a.entityId));
      const linkedRotationEventIds = new Set(
        targetIds.map((id) => getServiceRotationEventId(id))
      );
      const currentTireEvents = recordsBridge.getTireEvents();
      const matchingRotationIds = currentTireEvents
        .filter((ev) => linkedRotationEventIds.has(ev.id))
        .map((ev) => ev.id);

      if (mode === 'demo') {
        for (const expenseId of targetIds) {
          await deleteReceiptBlobLocal(expenseId).catch(() => undefined);
        }
        for (const a of linkedAtts) {
          await deletePendingAttachmentBlobLocal(a.id).catch(() => undefined);
        }

        const nextExpenses = expensesRef.current.filter((e) => !targetIdSet.has(e.id));
        const nextIssues = recordsBridge
          .getVehicleIssues()
          .map((issue) =>
            issue.resolvedExpenseId && targetIdSet.has(issue.resolvedExpenseId)
              ? { ...issue, resolvedExpenseId: undefined }
              : issue
          );
        const nextAttachments = recordsBridge
          .getAttachments()
          .filter((a) => !(a.entityType === 'expense' && targetIdSet.has(a.entityId)));
        const nextTireEvents =
          matchingRotationIds.length > 0
            ? currentTireEvents.filter((ev) => !linkedRotationEventIds.has(ev.id))
            : currentTireEvents;

        expensesRef.current = nextExpenses;
        setExpenses(nextExpenses);
        recordsBridge.setVehicleIssues(nextIssues);
        recordsBridge.setAttachments(nextAttachments);
        if (matchingRotationIds.length > 0) recordsBridge.setTireEvents(nextTireEvents);

        bridge.persistDemoSnapshot({
          expenses: nextExpenses,
          vehicleIssues: nextIssues,
          tireEvents: nextTireEvents,
          attachments: nextAttachments,
        });
        pushToast(
          `Deleted ${targetIds.length} expense ${targetIds.length === 1 ? 'entry' : 'entries'}.`,
          'info'
        );
        return targetIds.length;
      }

      for (const a of linkedAtts) {
        await deleteAttachmentLocal(a.id);
      }
      for (const evId of matchingRotationIds) {
        await deleteTireEventLocal(evId);
        await putPendingDeleteLocal('tireEvent', evId);
      }
      for (const expenseId of targetIds) {
        await clearExpenseReferencesLocal(expenseId);
        await deleteExpenseLocal(expenseId);
        await putPendingDeleteLocal('expense', expenseId);
      }
      await bridge.refreshFromIndexedDb();

      if (isOnline && isConnected) {
        pushToast(
          `Deleted ${targetIds.length} expense ${targetIds.length === 1 ? 'entry' : 'entries'}.`,
          'info'
        );
        void bridge.triggerBackgroundSync({ silent: true });
      } else {
        pushToast(
          `Deleted ${targetIds.length} ${
            targetIds.length === 1 ? 'entry' : 'entries'
          } locally — will sync removal when online.`,
          'info'
        );
      }

      return targetIds.length;
    },
    [bridge, recordsBridge, pushToast]
  );

  const value = useMemo<ExpensesContextValue>(
    () => ({
      expenses,
      addExpense,
      addExpensesBatch,
      editExpense,
      bulkEditExpenses,
      batchUpdateExpenses,
      removeExpense,
      removeExpensesBatch,
    }),
    [
      expenses,
      addExpense,
      addExpensesBatch,
      editExpense,
      bulkEditExpenses,
      batchUpdateExpenses,
      removeExpense,
      removeExpensesBatch,
    ]
  );

  return <ExpensesContext.Provider value={value}>{children}</ExpensesContext.Provider>;
};

export function useExpenses(): ExpensesContextValue {
  const ctx = useContext(ExpensesContext);
  if (!ctx) throw new Error('useExpenses must be used inside ExpensesProvider');
  return ctx;
}
