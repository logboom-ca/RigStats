import React, {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  fetchAttachmentBlobRemote,
  fetchReceiptRemote,
  scanReceiptRemote,
  upsertExpensesRemote,
} from '../services/apiClient';
import {
  DEMO_HOUSEHOLD_ID,
  buildHouseholdBackupJson,
  clearDemoHistoryBundle,
  generateUuid,
  mergeBundlesById,
  parseAndNormalizeHouseholdBackup,
  resetDemoBundle,
  type BackupImportResult,
} from '../services/backupService';
import {
  clearExpenseReferencesLocal,
  clearTripReferencesLocal,
  deleteAttachmentLocal,
  deleteChecklistRunLocal,
  deleteChecklistRunsForTemplateLocal,
  deleteChecklistTemplateLocal,
  deleteExpenseLocal,
  deleteMaintenancePlanLocal,
  deletePendingAttachmentBlobLocal,
  deleteReceiptBlobLocal,
  deleteTireEventLocal,
  deleteTireSetLocal,
  deleteTripLocal,
  deleteVehicleIssueLocal,
  getPendingAttachmentBlobLocal,
  getReceiptBlobLocal,
  putAttachmentLocal,
  putAttachmentsBulkLocal,
  putChecklistRunLocal,
  putChecklistRunsBulkLocal,
  putChecklistTemplateLocal,
  putChecklistTemplatesBulkLocal,
  putExpenseLocal,
  putExpensesBulkLocal,
  putMaintenancePlanLocal,
  putMaintenancePlansBulkLocal,
  putPendingAttachmentBlobLocal,
  putPendingDeleteLocal,
  putTireEventLocal,
  putTireEventsBulkLocal,
  putTireSetLocal,
  putTireSetsBulkLocal,
  putTripLocal,
  putTripsBulkLocal,
  putVehicleIssueLocal,
  putVehicleIssuesBulkLocal,
  putVehiclesBulkLocal,
  sortChecklistRunsDesc,
  sortChecklistTemplates,
  sortExpensesDesc,
  sortMaintenancePlans,
  sortTireEventsDesc,
  sortTripsDesc,
  sortVehicleIssuesDesc,
} from '../services/localDb';
import { BATCH_CHUNK_SIZE } from '../services/syncEngine';
import {
  CHECKLIST_STARTER_PRESETS,
  findMatchingTemplateForPreset,
  presetToTemplateDraft,
} from '../data/checklists';
import {
  applyExpenseBulkEditPatch,
  applyExpenseRowPatch,
  getServiceRotationEventId,
  isTireRotationExpense,
} from '../utils/calculations';
import {
  resolveMaintenanceTriggerMode,
  validateIssueMediaFile,
  type Attachment,
  type AttachmentEntityType,
  type ChecklistRun,
  type ChecklistRunDraft,
  type ChecklistTemplate,
  type ChecklistTemplateDraft,
  type Expense,
  type ExpenseBatchRowPatch,
  type ExpenseBulkEditPatch,
  type ExpenseDraft,
  type MaintenancePlanItem,
  type MaintenancePlanItemDraft,
  type MaintenancePlanPreset,
  type ScannedReceiptData,
  type TireEvent,
  type TireEventDraft,
  type TireSet,
  type TireSetDraft,
  type Trip,
  type TripDraft,
  type VehicleIssue,
  type VehicleIssueDraft,
} from '../types';
import { useSyncBridge, useUiPreferences } from './SyncContext';

export interface RecordsContextValue {
  // Entities
  expenses: Expense[];
  trips: Trip[];
  tireSets: TireSet[];
  tireEvents: TireEvent[];
  maintenancePlans: MaintenancePlanItem[];
  vehicleIssues: VehicleIssue[];
  checklistTemplates: ChecklistTemplate[];
  checklistRuns: ChecklistRun[];
  attachments: Attachment[];

  // Receipt AI Scan & Polymorphic Attachments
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

  // Entity CRUD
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
  addTrip: (draft: TripDraft) => Promise<string>;
  editTrip: (tripId: string, draft: Partial<TripDraft>) => Promise<void>;
  removeTrip: (tripId: string) => Promise<void>;
  assignExpensesToTrip: (expenseIds: string[], tripId: string) => Promise<number>;
  unassignExpenseFromTrip: (expenseId: string) => Promise<void>;
  addTireSet: (draft: TireSetDraft) => Promise<string>;
  editTireSet: (tireSetId: string, draft: Partial<TireSetDraft>) => Promise<void>;
  removeTireSet: (tireSetId: string) => Promise<void>;
  addTireEvent: (
    draft: TireEventDraft,
    options?: { updateSetStatus?: TireSet['status'] }
  ) => Promise<string>;
  removeTireEvent: (eventId: string) => Promise<void>;
  performSeasonalTireSwap: (input: {
    vehicleId: string;
    removeSetId?: string;
    mountSetId: string;
    date: string;
    time?: string;
    odometer: number;
    removedTread?: { fl?: number; fr?: number; rl?: number; rr?: number };
    rotationPattern?: string;
    notes?: string;
  }) => Promise<void>;
  addMaintenancePlanItem: (draft: MaintenancePlanItemDraft) => Promise<string>;
  editMaintenancePlanItem: (
    itemId: string,
    draft: Partial<MaintenancePlanItemDraft>
  ) => Promise<void>;
  removeMaintenancePlanItem: (itemId: string) => Promise<void>;
  applyMaintenancePreset: (
    vehicleId: string,
    preset: MaintenancePlanPreset,
    options?: { replaceExisting?: boolean; preserveCustomItems?: boolean }
  ) => Promise<number>;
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
  addChecklistTemplate: (draft: ChecklistTemplateDraft) => Promise<string>;
  editChecklistTemplate: (
    templateId: string,
    draft: Partial<ChecklistTemplateDraft>
  ) => Promise<void>;
  removeChecklistTemplate: (templateId: string) => Promise<void>;
  loadStarterChecklistPresets: (presetKeys?: string[]) => Promise<number>;
  refreshChecklistPreset: (presetKey: string) => Promise<boolean>;
  addChecklistRun: (draft: ChecklistRunDraft) => Promise<string>;
  editChecklistRun: (runId: string, draft: Partial<ChecklistRunDraft>) => Promise<void>;
  removeChecklistRun: (runId: string) => Promise<void>;

  // Backup / Restore & Demo Reset
  exportHouseholdBackupJson: () => string;
  importHouseholdBackupJson: (rawJson: string) => Promise<BackupImportResult>;
  clearDemoHistory: () => void;
  resetDemoHistory: () => void;
}

function normalizeFilesArg(input?: File | File[] | null): File[] {
  if (!input) return [];
  return Array.isArray(input) ? input.filter(Boolean) : [input];
}

function sanitizeExpenseDraft(draft: ExpenseDraft): ExpenseDraft {
  const clean: ExpenseDraft = { ...draft };
  if (clean.type !== 'maintenance') {
    delete clean.nextDueOdometer;
    delete clean.warrantyExpires;
    delete clean.maintenancePlanIds;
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

const RecordsContext = createContext<RecordsContextValue | null>(null);

export const RecordsProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const bridge = useSyncBridge();
  const { pushToast } = useUiPreferences();

  const [expenses, setExpenses] = useState<Expense[]>([]);
  const [trips, setTrips] = useState<Trip[]>([]);
  const [tireSets, setTireSets] = useState<TireSet[]>([]);
  const [tireEvents, setTireEvents] = useState<TireEvent[]>([]);
  const [maintenancePlans, setMaintenancePlans] = useState<MaintenancePlanItem[]>([]);
  const [vehicleIssues, setVehicleIssues] = useState<VehicleIssue[]>([]);
  const [checklistTemplates, setChecklistTemplates] = useState<ChecklistTemplate[]>([]);
  const [checklistRuns, setChecklistRuns] = useState<ChecklistRun[]>([]);
  const [attachments, setAttachments] = useState<Attachment[]>([]);

  const expensesRef = useRef<Expense[]>(expenses);
  const tripsRef = useRef<Trip[]>(trips);
  const tireSetsRef = useRef<TireSet[]>(tireSets);
  const tireEventsRef = useRef<TireEvent[]>(tireEvents);
  const maintenancePlansRef = useRef<MaintenancePlanItem[]>(maintenancePlans);
  const vehicleIssuesRef = useRef<VehicleIssue[]>(vehicleIssues);
  const checklistTemplatesRef = useRef<ChecklistTemplate[]>(checklistTemplates);
  const checklistRunsRef = useRef<ChecklistRun[]>(checklistRuns);
  const attachmentsRef = useRef<Attachment[]>(attachments);

  expensesRef.current = expenses;
  tripsRef.current = trips;
  tireSetsRef.current = tireSets;
  tireEventsRef.current = tireEvents;
  maintenancePlansRef.current = maintenancePlans;
  vehicleIssuesRef.current = vehicleIssues;
  checklistTemplatesRef.current = checklistTemplates;
  checklistRunsRef.current = checklistRuns;
  attachmentsRef.current = attachments;

  bridge.registerRecordsHandler({
    applyRecords: (bundle) => {
      expensesRef.current = bundle.expenses;
      tripsRef.current = bundle.trips;
      tireSetsRef.current = bundle.tireSets;
      tireEventsRef.current = bundle.tireEvents;
      maintenancePlansRef.current = bundle.maintenancePlans;
      vehicleIssuesRef.current = bundle.vehicleIssues;
      checklistTemplatesRef.current = bundle.checklistTemplates;
      checklistRunsRef.current = bundle.checklistRuns;
      attachmentsRef.current = bundle.attachments;

      setExpenses(bundle.expenses);
      setTrips(bundle.trips);
      setTireSets(bundle.tireSets);
      setTireEvents(bundle.tireEvents);
      setMaintenancePlans(bundle.maintenancePlans);
      setVehicleIssues(bundle.vehicleIssues);
      setChecklistTemplates(bundle.checklistTemplates);
      setChecklistRuns(bundle.checklistRuns);
      setAttachments(bundle.attachments);
    },
    getRecordsBundle: () => ({
      expenses: expensesRef.current,
      trips: tripsRef.current,
      tireSets: tireSetsRef.current,
      tireEvents: tireEventsRef.current,
      maintenancePlans: maintenancePlansRef.current,
      vehicleIssues: vehicleIssuesRef.current,
      checklistTemplates: checklistTemplatesRef.current,
      checklistRuns: checklistRunsRef.current,
      attachments: attachmentsRef.current,
    }),
    getRecordByTypeAndId: (entityType, id) => {
      if (entityType === 'trip') return tripsRef.current.find((t) => t.id === id);
      if (entityType === 'expense') return expensesRef.current.find((e) => e.id === id);
      if (entityType === 'tireSet') return tireSetsRef.current.find((s) => s.id === id);
      if (entityType === 'tireEvent') return tireEventsRef.current.find((ev) => ev.id === id);
      if (entityType === 'maintenancePlan') {
        return maintenancePlansRef.current.find((p) => p.id === id);
      }
      if (entityType === 'vehicleIssue') {
        return vehicleIssuesRef.current.find((i) => i.id === id);
      }
      if (entityType === 'checklistTemplate') {
        return checklistTemplatesRef.current.find((t) => t.id === id);
      }
      if (entityType === 'checklistRun') {
        return checklistRunsRef.current.find((r) => r.id === id);
      }
      return undefined;
    },
    getLinkedAttachmentsForVehicle: (vehicleId) => {
      const removedIssueIds = new Set(
        vehicleIssuesRef.current.filter((i) => i.vehicleId === vehicleId).map((i) => i.id)
      );
      return attachmentsRef.current.filter(
        (a) =>
          (a.entityType === 'vehicle' && a.entityId === vehicleId) ||
          (a.entityType === 'issue' && removedIssueIds.has(a.entityId))
      );
    },
    cascadeRemoveVehicleInDemo: async (vehicleId, isTrailer) => {
      const removedIssueIds = new Set(
        vehicleIssuesRef.current.filter((i) => i.vehicleId === vehicleId).map((i) => i.id)
      );
      const linkedAtts = attachmentsRef.current.filter(
        (a) =>
          (a.entityType === 'vehicle' && a.entityId === vehicleId) ||
          (a.entityType === 'issue' && removedIssueIds.has(a.entityId))
      );
      for (const a of linkedAtts) {
        await deletePendingAttachmentBlobLocal(a.id).catch(() => undefined);
      }
      const nextIssues = vehicleIssuesRef.current.filter((i) => i.vehicleId !== vehicleId);
      const nextChecklistRuns = checklistRunsRef.current.filter((r) => r.vehicleId !== vehicleId);
      const nextChecklistTemplates = checklistTemplatesRef.current.map((t) =>
        t.vehicleId === vehicleId ? { ...t, vehicleId: undefined } : t
      );
      const nextAttachments = attachmentsRef.current.filter(
        (a) =>
          !(a.entityType === 'vehicle' && a.entityId === vehicleId) &&
          !(a.entityType === 'issue' && removedIssueIds.has(a.entityId))
      );
      let nextTrips = tripsRef.current;
      let nextExpenses = expensesRef.current;
      if (isTrailer) {
        nextTrips = tripsRef.current.map((t) =>
          t.trailerId === vehicleId ? { ...t, trailerId: undefined } : t
        );
        nextExpenses = expensesRef.current.map((e) =>
          e.trailerId === vehicleId ? { ...e, trailerId: undefined } : e
        );
      }
      tripsRef.current = nextTrips;
      expensesRef.current = nextExpenses;
      vehicleIssuesRef.current = nextIssues;
      checklistTemplatesRef.current = nextChecklistTemplates;
      checklistRunsRef.current = nextChecklistRuns;
      attachmentsRef.current = nextAttachments;

      setTrips(nextTrips);
      setExpenses(nextExpenses);
      setVehicleIssues(nextIssues);
      setChecklistTemplates(nextChecklistTemplates);
      setChecklistRuns(nextChecklistRuns);
      setAttachments(nextAttachments);

      bridge.persistDemoSnapshot({
        trips: nextTrips,
        expenses: nextExpenses,
        vehicleIssues: nextIssues,
        checklistTemplates: nextChecklistTemplates,
        checklistRuns: nextChecklistRuns,
        attachments: nextAttachments,
      });
    },
  });

  // --- Receipt AI Scan & Polymorphic Attachments ---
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

  // --- Maintenance Expense -> Plan Auto-Sync helper ---
  const syncMaintenancePlansForExpense = useCallback(
    async (expense: Expense): Promise<MaintenancePlanItem[]> => {
      if (
        expense.type !== 'maintenance' ||
        !expense.maintenancePlanIds ||
        expense.maintenancePlanIds.length === 0
      ) {
        return maintenancePlansRef.current;
      }

      const { mode } = bridge.getSession();
      const now = new Date().toISOString();
      const targetIds = new Set(expense.maintenancePlanIds);
      const toUpdate: MaintenancePlanItem[] = [];

      const nextPlans = maintenancePlansRef.current.map((item) => {
        if (!targetIds.has(item.id) || item.vehicleId !== expense.vehicleId) return item;
        const updated: MaintenancePlanItem = {
          ...item,
          lastDoneOdometer:
            expense.odometer > 0
              ? Math.max(expense.odometer, item.lastDoneOdometer || 0)
              : item.lastDoneOdometer,
          lastDoneDate: expense.date || item.lastDoneDate,
          overrideNextDueOdometer: undefined,
          overrideNextDueDate: undefined,
          updatedAt: now,
          syncStatus: mode === 'demo' ? 'synced' : 'pending',
        };
        toUpdate.push(updated);
        return updated;
      });

      if (toUpdate.length === 0) return maintenancePlansRef.current;

      if (mode === 'demo') {
        maintenancePlansRef.current = nextPlans;
        setMaintenancePlans(sortMaintenancePlans(nextPlans));
      } else {
        await putMaintenancePlansBulkLocal(toUpdate);
      }

      return nextPlans;
    },
    [bridge]
  );

  // --- Maintenance Expense -> Vehicle Issue Auto-Resolution helper ---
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

  // --- Maintenance Expense -> Tire Rotation Event Auto-Sync helper ---
  const syncTireRotationForExpense = useCallback(
    async (expense: Expense): Promise<TireEvent[]> => {
      const { mode, profile, driverDisplayName } = bridge.getSession();
      const now = new Date().toISOString();
      const linkedEventId = getServiceRotationEventId(expense.id);
      const existingLinked = tireEventsRef.current.find((ev) => ev.id === linkedEventId);
      const isRotation = isTireRotationExpense(expense, maintenancePlansRef.current);

      if (isRotation && expense.odometer > 0) {
        let targetSet =
          existingLinked && existingLinked.vehicleId === expense.vehicleId
            ? tireSetsRef.current.find((s) => s.id === existingLinked.tireSetId)
            : undefined;
        if (!targetSet) {
          targetSet = tireSetsRef.current.find(
            (s) => s.vehicleId === expense.vehicleId && s.status === 'mounted'
          );
        }
        if (!targetSet) {
          return tireEventsRef.current;
        }

        // Avoid attaching a pre-install historical service expense onto a newer tire set
        if (
          !existingLinked &&
          typeof targetSet.installedOdometer === 'number' &&
          expense.odometer < targetSet.installedOdometer
        ) {
          return tireEventsRef.current;
        }

        // Avoid duplicating an explicit manual rotation event already logged for this visit
        if (
          !existingLinked &&
          tireEventsRef.current.some(
            (ev) =>
              ev.id !== linkedEventId &&
              ev.tireSetId === targetSet!.id &&
              ev.eventType === 'rotate' &&
              ev.date === expense.date &&
              Math.abs(ev.odometer - expense.odometer) <= 5
          )
        ) {
          return tireEventsRef.current;
        }

        const detailParts = [
          expense.vendor?.trim(),
          expense.subCategory?.trim() || 'Maintenance',
          expense.notes?.trim(),
        ].filter(Boolean);
        const notes = `Service visit: ${detailParts.join(' · ')}`.slice(0, 500);

        const nextEvent: TireEvent = {
          id: linkedEventId,
          householdId:
            mode === 'demo' ? DEMO_HOUSEHOLD_ID : profile.householdId || 'pending-household',
          vehicleId: expense.vehicleId,
          tireSetId: targetSet.id,
          eventType: 'rotate',
          date: expense.date,
          time: expense.time,
          odometer: Math.round(expense.odometer),
          rotationPattern: existingLinked?.rotationPattern,
          treadDepthFL: existingLinked?.treadDepthFL,
          treadDepthFR: existingLinked?.treadDepthFR,
          treadDepthRL: existingLinked?.treadDepthRL,
          treadDepthRR: existingLinked?.treadDepthRR,
          notes,
          submittedBy: expense.submittedBy || driverDisplayName,
          version: existingLinked?.version ?? 1,
          syncStatus: mode === 'demo' ? 'synced' : 'pending',
          createdAt: existingLinked?.createdAt || now,
          updatedAt: now,
        };

        const nextEvents = sortTireEventsDesc(
          existingLinked
            ? tireEventsRef.current.map((ev) => (ev.id === linkedEventId ? nextEvent : ev))
            : [nextEvent, ...tireEventsRef.current]
        );
        tireEventsRef.current = nextEvents;

        if (mode === 'demo') {
          setTireEvents(nextEvents);
        } else {
          await putTireEventLocal(nextEvent);
        }
        return nextEvents;
      }

      if (existingLinked) {
        const nextEvents = tireEventsRef.current.filter((ev) => ev.id !== linkedEventId);
        tireEventsRef.current = nextEvents;
        if (mode === 'demo') {
          setTireEvents(nextEvents);
        } else {
          await deleteTireEventLocal(linkedEventId);
          await putPendingDeleteLocal('tireEvent', linkedEventId);
        }
        return nextEvents;
      }

      return tireEventsRef.current;
    },
    [bridge]
  );

  // --- Expense CRUD ---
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

        const nextPlans = await syncMaintenancePlansForExpense(next);
        const nextIssues = await resolveVehicleIssuesForExpense(next, resolvedIssueIds);
        const nextTireEvents = await syncTireRotationForExpense(next);
        const nextExpenses = sortExpensesDesc([next, ...expensesRef.current]);
        const nextAttachments = [...newAttachments, ...attachmentsRef.current];
        expensesRef.current = nextExpenses;
        attachmentsRef.current = nextAttachments;
        setExpenses(nextExpenses);
        setAttachments(nextAttachments);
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
      await syncMaintenancePlansForExpense(next);
      await resolveVehicleIssuesForExpense(next, resolvedIssueIds);
      await syncTireRotationForExpense(next);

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
    [
      bridge,
      pushToast,
      resolveVehicleIssuesForExpense,
      syncMaintenancePlansForExpense,
      syncTireRotationForExpense,
    ]
  );

  const addExpensesBatch = useCallback(
    async (
      drafts: ExpenseDraft[],
      onProgress?: (completed: number, total: number) => void
    ): Promise<number> => {
      if (drafts.length === 0) return 0;
      const { mode, profile, isOnline, isConnected, driverDisplayName } = bridge.getSession();
      const now = new Date().toISOString();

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
        let nextTireEvents = tireEventsRef.current;
        for (const exp of created) {
          if (isTireRotationExpense(exp, maintenancePlansRef.current)) {
            nextTireEvents = await syncTireRotationForExpense(exp);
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
        if (isTireRotationExpense(exp, maintenancePlansRef.current)) {
          await syncTireRotationForExpense(exp);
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
    [bridge, pushToast, syncTireRotationForExpense]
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
        } else {
          if (cleanDraft.nextDueOdometer === undefined) delete next.nextDueOdometer;
          if (!cleanDraft.nextDueDate) delete next.nextDueDate;
          if (!cleanDraft.warrantyExpires) delete next.warrantyExpires;
          if (!cleanDraft.maintenancePlanIds || cleanDraft.maintenancePlanIds.length === 0) {
            delete next.maintenancePlanIds;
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

        const nextPlans = await syncMaintenancePlansForExpense(updatedExpense);
        const nextIssues = await resolveVehicleIssuesForExpense(updatedExpense, resolvedIssueIds);
        const nextTireEvents = await syncTireRotationForExpense(updatedExpense);
        const nextExpenses = sortExpensesDesc(
          expensesRef.current.map((e) => (e.id === expenseId ? updatedExpense : e))
        );
        const nextAttachments = [...newAttachments, ...attachmentsRef.current];
        expensesRef.current = nextExpenses;
        attachmentsRef.current = nextAttachments;
        setExpenses(nextExpenses);
        setAttachments(nextAttachments);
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
      await syncMaintenancePlansForExpense(updatedExpense);
      await resolveVehicleIssuesForExpense(updatedExpense, resolvedIssueIds);
      await syncTireRotationForExpense(updatedExpense);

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
    [
      bridge,
      pushToast,
      resolveVehicleIssuesForExpense,
      syncMaintenancePlansForExpense,
      syncTireRotationForExpense,
    ]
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
        let nextTireEvents = tireEventsRef.current;
        for (const orig of originalTargets) {
          const updated = updatedById.get(orig.id)!;
          if (orig.type === 'maintenance' || updated.type === 'maintenance') {
            nextTireEvents = await syncTireRotationForExpense(updated);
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
          await syncTireRotationForExpense(updated);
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
    [bridge, pushToast, syncTireRotationForExpense]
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
        let nextTireEvents = tireEventsRef.current;
        for (const orig of originalTargets) {
          const updated = updatedById.get(orig.id)!;
          if (orig.type === 'maintenance' || updated.type === 'maintenance') {
            nextTireEvents = await syncTireRotationForExpense(updated);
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
          await syncTireRotationForExpense(updated);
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
    [bridge, pushToast, syncTireRotationForExpense]
  );

  const removeExpense = useCallback(
    async (expenseId: string) => {
      const { mode, isOnline, isConnected } = bridge.getSession();
      const linkedAtts = attachmentsRef.current.filter(
        (a) => a.entityType === 'expense' && a.entityId === expenseId
      );
      const linkedRotationEventId = getServiceRotationEventId(expenseId);
      const hasLinkedRotationEvent = tireEventsRef.current.some(
        (ev) => ev.id === linkedRotationEventId
      );

      if (mode === 'demo') {
        await deleteReceiptBlobLocal(expenseId).catch(() => undefined);
        for (const a of linkedAtts) {
          await deletePendingAttachmentBlobLocal(a.id).catch(() => undefined);
        }
        const nextExpenses = expensesRef.current.filter((e) => e.id !== expenseId);
        const nextIssues = vehicleIssuesRef.current.map((issue) =>
          issue.resolvedExpenseId === expenseId
            ? { ...issue, resolvedExpenseId: undefined }
            : issue
        );
        const nextAttachments = attachmentsRef.current.filter(
          (a) => !(a.entityType === 'expense' && a.entityId === expenseId)
        );
        const nextTireEvents = hasLinkedRotationEvent
          ? tireEventsRef.current.filter((ev) => ev.id !== linkedRotationEventId)
          : tireEventsRef.current;
        expensesRef.current = nextExpenses;
        vehicleIssuesRef.current = nextIssues;
        attachmentsRef.current = nextAttachments;
        tireEventsRef.current = nextTireEvents;
        setExpenses(nextExpenses);
        setVehicleIssues(nextIssues);
        setAttachments(nextAttachments);
        if (hasLinkedRotationEvent) setTireEvents(nextTireEvents);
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
    [bridge, pushToast]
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

      const linkedAtts = attachmentsRef.current.filter(
        (a) => a.entityType === 'expense' && targetIdSet.has(a.entityId)
      );
      const linkedRotationEventIds = new Set(
        targetIds.map((id) => getServiceRotationEventId(id))
      );
      const matchingRotationIds = tireEventsRef.current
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
        const nextIssues = vehicleIssuesRef.current.map((issue) =>
          issue.resolvedExpenseId && targetIdSet.has(issue.resolvedExpenseId)
            ? { ...issue, resolvedExpenseId: undefined }
            : issue
        );
        const nextAttachments = attachmentsRef.current.filter(
          (a) => !(a.entityType === 'expense' && targetIdSet.has(a.entityId))
        );
        const nextTireEvents =
          matchingRotationIds.length > 0
            ? tireEventsRef.current.filter((ev) => !linkedRotationEventIds.has(ev.id))
            : tireEventsRef.current;

        expensesRef.current = nextExpenses;
        vehicleIssuesRef.current = nextIssues;
        attachmentsRef.current = nextAttachments;
        tireEventsRef.current = nextTireEvents;

        setExpenses(nextExpenses);
        setVehicleIssues(nextIssues);
        setAttachments(nextAttachments);
        if (matchingRotationIds.length > 0) setTireEvents(nextTireEvents);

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
    [bridge, pushToast]
  );

  // --- Trip CRUD & Batch Assignment ---
  const addTrip = useCallback(
    async (draft: TripDraft): Promise<string> => {
      const { mode, profile, isOnline, isConnected } = bridge.getSession();
      const now = new Date().toISOString();
      const id = generateUuid();

      if (mode === 'demo') {
        const next: Trip = {
          ...draft,
          id,
          householdId: DEMO_HOUSEHOLD_ID,
          version: 1,
          syncStatus: 'synced',
          createdAt: now,
          updatedAt: now,
        };
        const updated = sortTripsDesc([next, ...tripsRef.current]);
        tripsRef.current = updated;
        setTrips(updated);
        bridge.persistDemoSnapshot({ trips: updated });
        pushToast(`Created trip "${draft.name}".`);
        return id;
      }

      const next: Trip = {
        ...draft,
        id,
        householdId: profile.householdId || 'pending-household',
        version: 1,
        syncStatus: 'pending',
        createdAt: now,
        updatedAt: now,
      };
      await putTripLocal(next);
      await bridge.refreshFromIndexedDb();

      if (isOnline && isConnected) {
        pushToast(`Created trip "${draft.name}" — syncing…`);
        void bridge.triggerBackgroundSync({ silent: true });
      } else {
        pushToast(`Created trip "${draft.name}" offline — queued for sync.`, 'info');
      }
      return id;
    },
    [bridge, pushToast]
  );

  const editTrip = useCallback(
    async (tripId: string, draft: Partial<TripDraft>) => {
      const { mode, isOnline, isConnected } = bridge.getSession();
      const now = new Date().toISOString();

      const mergeTrip = (t: Trip, syncStatus: 'synced' | 'pending'): Trip => {
        const merged: Trip = { ...t, ...draft, syncStatus, updatedAt: now };
        if ('endDate' in draft && !draft.endDate) delete merged.endDate;
        if ('startOdometer' in draft && draft.startOdometer === undefined) {
          delete merged.startOdometer;
        }
        if ('endOdometer' in draft && draft.endOdometer === undefined) {
          delete merged.endOdometer;
        }
        if ('trailerId' in draft && !draft.trailerId) delete merged.trailerId;
        if ('waypointsJson' in draft && !draft.waypointsJson) delete merged.waypointsJson;
        return merged;
      };

      if (mode === 'demo') {
        const updated = sortTripsDesc(
          tripsRef.current.map((t) => (t.id === tripId ? mergeTrip(t, 'synced') : t))
        );
        tripsRef.current = updated;
        setTrips(updated);
        bridge.persistDemoSnapshot({ trips: updated });
        pushToast('Trip updated.');
        return;
      }

      const existing = tripsRef.current.find((t) => t.id === tripId);
      if (!existing) return;

      await putTripLocal(mergeTrip(existing, 'pending'));
      await bridge.refreshFromIndexedDb();

      if (isOnline && isConnected) {
        pushToast('Trip updated — syncing…');
        void bridge.triggerBackgroundSync({ silent: true });
      } else {
        pushToast('Trip updated offline — queued for sync.', 'info');
      }
    },
    [bridge, pushToast]
  );

  const removeTrip = useCallback(
    async (tripId: string) => {
      const { mode, isOnline, isConnected } = bridge.getSession();
      const linkedAtts = attachmentsRef.current.filter(
        (a) => a.entityType === 'trip' && a.entityId === tripId
      );

      if (mode === 'demo') {
        for (const a of linkedAtts) {
          await deletePendingAttachmentBlobLocal(a.id).catch(() => undefined);
        }
        const nextTrips = tripsRef.current.filter((t) => t.id !== tripId);
        const nextExpenses = expensesRef.current.map((e) => {
          if (e.tripId !== tripId) return e;
          const copy = { ...e };
          delete copy.tripId;
          return copy;
        });
        const nextIssues = vehicleIssuesRef.current.map((issue) => {
          if (issue.tripId !== tripId) return issue;
          const copy = { ...issue };
          delete copy.tripId;
          return copy;
        });
        const nextAttachments = attachmentsRef.current.filter(
          (a) => !(a.entityType === 'trip' && a.entityId === tripId)
        );
        tripsRef.current = nextTrips;
        expensesRef.current = nextExpenses;
        vehicleIssuesRef.current = nextIssues;
        attachmentsRef.current = nextAttachments;
        setTrips(nextTrips);
        setExpenses(nextExpenses);
        setVehicleIssues(nextIssues);
        setAttachments(nextAttachments);
        bridge.persistDemoSnapshot({
          trips: nextTrips,
          expenses: nextExpenses,
          vehicleIssues: nextIssues,
          attachments: nextAttachments,
        });
        pushToast('Trip deleted. Linked expenses kept in ledger.', 'info');
        return;
      }

      await clearTripReferencesLocal(tripId);
      for (const a of linkedAtts) {
        await deleteAttachmentLocal(a.id);
      }
      await deleteTripLocal(tripId);
      await putPendingDeleteLocal('trip', tripId);
      await bridge.refreshFromIndexedDb();

      if (isOnline && isConnected) {
        pushToast('Trip deleted. Linked expenses kept in ledger.', 'info');
        void bridge.triggerBackgroundSync({ silent: true });
      } else {
        pushToast('Trip deleted offline — queued for sync.', 'info');
      }
    },
    [bridge, pushToast]
  );

  const assignExpensesToTrip = useCallback(
    async (expenseIds: string[], tripId: string): Promise<number> => {
      if (expenseIds.length === 0) return 0;
      const { mode, isOnline, isConnected } = bridge.getSession();
      const now = new Date().toISOString();
      const idSet = new Set(expenseIds);

      if (mode === 'demo') {
        const updated = expensesRef.current.map((e) =>
          idSet.has(e.id) ? { ...e, tripId, updatedAt: now } : e
        );
        expensesRef.current = updated;
        setExpenses(updated);
        bridge.persistDemoSnapshot({ expenses: updated });
        pushToast(
          `Assigned ${expenseIds.length} record${expenseIds.length === 1 ? '' : 's'} to trip.`
        );
        return expenseIds.length;
      }

      const targets = expensesRef.current.filter((e) => idSet.has(e.id));
      await putExpensesBulkLocal(
        targets.map((e) => ({ ...e, tripId, syncStatus: 'pending', updatedAt: now }))
      );
      await bridge.refreshFromIndexedDb();

      if (isOnline && isConnected) {
        void bridge.triggerBackgroundSync({ silent: true });
      }
      pushToast(`Assigned ${targets.length} record${targets.length === 1 ? '' : 's'} to trip.`);
      return targets.length;
    },
    [bridge, pushToast]
  );

  const unassignExpenseFromTrip = useCallback(
    async (expenseId: string) => {
      const { mode, isOnline, isConnected } = bridge.getSession();
      const now = new Date().toISOString();

      if (mode === 'demo') {
        const updated = expensesRef.current.map((e) => {
          if (e.id !== expenseId) return e;
          const copy: Expense = { ...e, updatedAt: now };
          delete copy.tripId;
          return copy;
        });
        expensesRef.current = updated;
        setExpenses(updated);
        bridge.persistDemoSnapshot({ expenses: updated });
        pushToast('Removed stop from trip.', 'info');
        return;
      }

      const target = expensesRef.current.find((e) => e.id === expenseId);
      if (!target) return;

      const copy: Expense = { ...target, syncStatus: 'pending', updatedAt: now };
      delete copy.tripId;
      await putExpenseLocal(copy);
      await bridge.refreshFromIndexedDb();

      if (isOnline && isConnected) {
        void bridge.triggerBackgroundSync({ silent: true });
      }
      pushToast('Removed stop from trip.', 'info');
    },
    [bridge, pushToast]
  );

  // --- Seasonal Tire Sets & Events CRUD ---
  const addTireSet = useCallback(
    async (draft: TireSetDraft): Promise<string> => {
      const { mode, profile, isOnline, isConnected } = bridge.getSession();
      const now = new Date().toISOString();
      const id = generateUuid();

      if (mode === 'demo') {
        const next: TireSet = {
          ...draft,
          id,
          householdId: DEMO_HOUSEHOLD_ID,
          version: 1,
          syncStatus: 'synced',
          createdAt: now,
          updatedAt: now,
        };
        const updated = [...tireSetsRef.current, next];
        tireSetsRef.current = updated;
        setTireSets(updated);
        bridge.persistDemoSnapshot({ tireSets: updated });
        pushToast(`Added tire set "${draft.name}".`);
        return id;
      }

      const next: TireSet = {
        ...draft,
        id,
        householdId: profile.householdId || 'pending-household',
        version: 1,
        syncStatus: 'pending',
        createdAt: now,
        updatedAt: now,
      };
      await putTireSetLocal(next);
      await bridge.refreshFromIndexedDb();

      if (isOnline && isConnected) {
        pushToast(`Added tire set "${draft.name}" — syncing…`);
        void bridge.triggerBackgroundSync({ silent: true });
      } else {
        pushToast(`Added tire set "${draft.name}" offline — queued for sync.`, 'info');
      }
      return id;
    },
    [bridge, pushToast]
  );

  const editTireSet = useCallback(
    async (tireSetId: string, draft: Partial<TireSetDraft>) => {
      const { mode, isOnline, isConnected } = bridge.getSession();
      const now = new Date().toISOString();
      const existing = tireSetsRef.current.find((s) => s.id === tireSetId);
      if (!existing) return;

      const updatedSet: TireSet = {
        ...existing,
        ...draft,
        syncStatus: mode === 'demo' ? 'synced' : 'pending',
        updatedAt: now,
      };

      const installChanged =
        'installedOdometer' in draft || 'installedDate' in draft || 'installedTime' in draft;
      let updatedMountEvent: TireEvent | null = null;
      if (installChanged) {
        const latestMount = sortTireEventsDesc(
          tireEventsRef.current.filter(
            (ev) => ev.tireSetId === tireSetId && ev.eventType === 'mount'
          )
        )[0];
        if (latestMount) {
          updatedMountEvent = {
            ...latestMount,
            date: updatedSet.installedDate || latestMount.date,
            time: updatedSet.installedTime ?? latestMount.time,
            odometer:
              typeof updatedSet.installedOdometer === 'number' &&
              updatedSet.installedOdometer >= 0
                ? Math.round(updatedSet.installedOdometer)
                : latestMount.odometer,
            syncStatus: mode === 'demo' ? 'synced' : 'pending',
            updatedAt: now,
          };
        }
      }

      if (mode === 'demo') {
        const nextSets = tireSetsRef.current.map((s) => (s.id === tireSetId ? updatedSet : s));
        const nextEvents = updatedMountEvent
          ? sortTireEventsDesc(
              tireEventsRef.current.map((ev) =>
                ev.id === updatedMountEvent!.id ? updatedMountEvent! : ev
              )
            )
          : tireEventsRef.current;
        tireSetsRef.current = nextSets;
        tireEventsRef.current = nextEvents;
        setTireSets(nextSets);
        setTireEvents(nextEvents);
        bridge.persistDemoSnapshot({ tireSets: nextSets, tireEvents: nextEvents });
        pushToast('Tire set updated.');
        return;
      }

      await putTireSetLocal(updatedSet);
      if (updatedMountEvent) {
        await putTireEventLocal(updatedMountEvent);
      }
      await bridge.refreshFromIndexedDb();

      if (isOnline && isConnected) {
        pushToast('Tire set updated — syncing…');
        void bridge.triggerBackgroundSync({ silent: true });
      } else {
        pushToast('Tire set updated offline — queued for sync.', 'info');
      }
    },
    [bridge, pushToast]
  );

  const removeTireSet = useCallback(
    async (tireSetId: string) => {
      const { mode, isOnline, isConnected } = bridge.getSession();
      const linkedAtts = attachmentsRef.current.filter(
        (a) => a.entityType === 'tire_set' && a.entityId === tireSetId
      );

      if (mode === 'demo') {
        for (const a of linkedAtts) {
          await deletePendingAttachmentBlobLocal(a.id).catch(() => undefined);
        }
        const nextSets = tireSetsRef.current.filter((s) => s.id !== tireSetId);
        const nextEvents = tireEventsRef.current.filter((ev) => ev.tireSetId !== tireSetId);
        const nextAttachments = attachmentsRef.current.filter(
          (a) => !(a.entityType === 'tire_set' && a.entityId === tireSetId)
        );
        tireSetsRef.current = nextSets;
        tireEventsRef.current = nextEvents;
        attachmentsRef.current = nextAttachments;
        setTireSets(nextSets);
        setTireEvents(nextEvents);
        setAttachments(nextAttachments);
        bridge.persistDemoSnapshot({
          tireSets: nextSets,
          tireEvents: nextEvents,
          attachments: nextAttachments,
        });
        pushToast('Tire set removed.', 'info');
        return;
      }

      for (const a of linkedAtts) {
        await deleteAttachmentLocal(a.id);
      }
      const linkedEvents = tireEventsRef.current.filter((ev) => ev.tireSetId === tireSetId);
      for (const ev of linkedEvents) {
        await deleteTireEventLocal(ev.id);
      }
      await deleteTireSetLocal(tireSetId);
      await putPendingDeleteLocal('tireSet', tireSetId);
      await bridge.refreshFromIndexedDb();

      if (isOnline && isConnected) {
        pushToast('Tire set removed.', 'info');
        void bridge.triggerBackgroundSync({ silent: true });
      } else {
        pushToast('Tire set removed offline — queued for sync.', 'info');
      }
    },
    [bridge, pushToast]
  );

  const addTireEvent = useCallback(
    async (
      draft: TireEventDraft,
      options?: { updateSetStatus?: TireSet['status'] }
    ): Promise<string> => {
      const { mode, profile, isOnline, isConnected, driverDisplayName } = bridge.getSession();
      const now = new Date().toISOString();
      const id = generateUuid();
      const nextStatus =
        options?.updateSetStatus ??
        (draft.eventType === 'mount'
          ? 'mounted'
          : draft.eventType === 'remove'
          ? 'stored'
          : undefined);

      const updateSetFields = (s: TireSet, syncStatus: 'synced' | 'pending'): TireSet => {
        if (s.id !== draft.tireSetId) return s;
        const next: TireSet = { ...s, syncStatus, updatedAt: now };
        if (nextStatus) next.status = nextStatus;
        if (draft.eventType === 'mount') {
          next.installedDate = draft.date;
          if (draft.time) next.installedTime = draft.time;
          next.installedOdometer = Math.round(draft.odometer);
        }
        return next;
      };

      if (mode === 'demo') {
        const nextEvent: TireEvent = {
          ...draft,
          id,
          householdId: DEMO_HOUSEHOLD_ID,
          submittedBy: draft.submittedBy || driverDisplayName,
          version: 1,
          syncStatus: 'synced',
          createdAt: now,
          updatedAt: now,
        };
        const updatedEvents = sortTireEventsDesc([nextEvent, ...tireEventsRef.current]);
        const updatedSets =
          nextStatus || draft.eventType === 'mount'
            ? tireSetsRef.current.map((s) => updateSetFields(s, 'synced'))
            : tireSetsRef.current;
        tireEventsRef.current = updatedEvents;
        tireSetsRef.current = updatedSets;
        setTireEvents(updatedEvents);
        setTireSets(updatedSets);
        bridge.persistDemoSnapshot({ tireSets: updatedSets, tireEvents: updatedEvents });
        pushToast('Tire event logged.');
        return id;
      }

      const nextEvent: TireEvent = {
        ...draft,
        id,
        householdId: profile.householdId || 'pending-household',
        submittedBy: draft.submittedBy || driverDisplayName,
        version: 1,
        syncStatus: 'pending',
        createdAt: now,
        updatedAt: now,
      };
      await putTireEventLocal(nextEvent);

      if (nextStatus || draft.eventType === 'mount') {
        const existingSet = tireSetsRef.current.find((s) => s.id === draft.tireSetId);
        if (existingSet) {
          await putTireSetLocal(updateSetFields(existingSet, 'pending'));
        }
      }

      await bridge.refreshFromIndexedDb();

      if (isOnline && isConnected) {
        pushToast('Tire event logged — syncing…');
        void bridge.triggerBackgroundSync({ silent: true });
      } else {
        pushToast('Tire event saved offline — queued for sync.', 'info');
      }
      return id;
    },
    [bridge, pushToast]
  );

  const removeTireEvent = useCallback(
    async (eventId: string) => {
      const { mode, isOnline, isConnected } = bridge.getSession();
      if (mode === 'demo') {
        const nextEvents = tireEventsRef.current.filter((ev) => ev.id !== eventId);
        tireEventsRef.current = nextEvents;
        setTireEvents(nextEvents);
        bridge.persistDemoSnapshot({ tireEvents: nextEvents });
        pushToast('Tire log entry deleted.', 'info');
        return;
      }

      await deleteTireEventLocal(eventId);
      await putPendingDeleteLocal('tireEvent', eventId);
      await bridge.refreshFromIndexedDb();

      if (isOnline && isConnected) {
        pushToast('Tire log entry deleted.', 'info');
        void bridge.triggerBackgroundSync({ silent: true });
      } else {
        pushToast('Tire log entry deleted offline — queued for sync.', 'info');
      }
    },
    [bridge, pushToast]
  );

  const performSeasonalTireSwap = useCallback(
    async (input: {
      vehicleId: string;
      removeSetId?: string;
      mountSetId: string;
      date: string;
      time?: string;
      odometer: number;
      removedTread?: { fl?: number; fr?: number; rl?: number; rr?: number };
      rotationPattern?: string;
      notes?: string;
    }) => {
      const { mode, profile, isOnline, isConnected, driverDisplayName } = bridge.getSession();
      const now = new Date().toISOString();
      const baseTime = input.time?.trim() || undefined;
      const eventsToCreate: TireEvent[] = [];
      const setsToUpdate: TireSet[] = [];
      const householdId =
        mode === 'demo' ? DEMO_HOUSEHOLD_ID : profile.householdId || 'pending-household';
      const syncStatus = mode === 'demo' ? ('synced' as const) : ('pending' as const);

      if (input.removeSetId) {
        const outgoing = tireSetsRef.current.find((s) => s.id === input.removeSetId);
        if (outgoing) {
          setsToUpdate.push({
            ...outgoing,
            status: 'stored',
            syncStatus,
            updatedAt: now,
          });
          eventsToCreate.push({
            id: generateUuid(),
            householdId,
            vehicleId: input.vehicleId,
            tireSetId: outgoing.id,
            eventType: 'remove',
            date: input.date,
            time: baseTime,
            odometer: Math.round(input.odometer),
            treadDepthFL: input.removedTread?.fl,
            treadDepthFR: input.removedTread?.fr,
            treadDepthRL: input.removedTread?.rl,
            treadDepthRR: input.removedTread?.rr,
            notes: input.notes?.trim()
              ? `Seasonal swap removal — ${input.notes.trim()}`
              : 'Removed during seasonal changeover.',
            submittedBy: driverDisplayName,
            syncStatus,
            createdAt: now,
            updatedAt: now,
          });
        }
      }

      const incoming = tireSetsRef.current.find((s) => s.id === input.mountSetId);
      if (incoming) {
        setsToUpdate.push({
          ...incoming,
          status: 'mounted',
          installedDate: input.date,
          installedTime: baseTime,
          installedOdometer: Math.round(input.odometer),
          syncStatus,
          updatedAt: now,
        });
        eventsToCreate.push({
          id: generateUuid(),
          householdId,
          vehicleId: input.vehicleId,
          tireSetId: incoming.id,
          eventType: 'mount',
          date: input.date,
          time: baseTime,
          odometer: Math.round(input.odometer),
          rotationPattern: input.rotationPattern?.trim() || 'Seasonal Swap',
          notes: input.notes?.trim() || 'Installed during seasonal changeover.',
          submittedBy: driverDisplayName,
          syncStatus,
          createdAt: new Date(Date.now() + 10).toISOString(),
          updatedAt: now,
        });
      }

      if (mode === 'demo') {
        const updatedMap = new Map(setsToUpdate.map((s) => [s.id, s]));
        const nextSets = tireSetsRef.current.map((s) => updatedMap.get(s.id) ?? s);
        const nextEvents = sortTireEventsDesc([...eventsToCreate, ...tireEventsRef.current]);
        tireSetsRef.current = nextSets;
        tireEventsRef.current = nextEvents;
        setTireSets(nextSets);
        setTireEvents(nextEvents);
        bridge.persistDemoSnapshot({ tireSets: nextSets, tireEvents: nextEvents });
        pushToast('Seasonal tire changeover recorded.');
        return;
      }

      if (setsToUpdate.length > 0) await putTireSetsBulkLocal(setsToUpdate);
      if (eventsToCreate.length > 0) await putTireEventsBulkLocal(eventsToCreate);
      await bridge.refreshFromIndexedDb();

      if (isOnline && isConnected) {
        pushToast('Seasonal tire swap recorded — syncing…');
        void bridge.triggerBackgroundSync({ silent: true });
      } else {
        pushToast('Seasonal tire swap saved offline — queued for sync.', 'info');
      }
    },
    [bridge, pushToast]
  );

  // --- Manufacturer Maintenance Plans CRUD ---
  const addMaintenancePlanItem = useCallback(
    async (draft: MaintenancePlanItemDraft): Promise<string> => {
      const { mode, profile, isOnline, isConnected } = bridge.getSession();
      const now = new Date().toISOString();
      const id = generateUuid();
      const normalizedTriggerMode = resolveMaintenanceTriggerMode(draft);

      if (mode === 'demo') {
        const nextItem: MaintenancePlanItem = {
          ...draft,
          triggerMode: normalizedTriggerMode,
          id,
          householdId: DEMO_HOUSEHOLD_ID,
          version: 1,
          syncStatus: 'synced',
          createdAt: now,
          updatedAt: now,
        };
        const nextPlans = sortMaintenancePlans([...maintenancePlansRef.current, nextItem]);
        maintenancePlansRef.current = nextPlans;
        setMaintenancePlans(nextPlans);
        bridge.persistDemoSnapshot({ maintenancePlans: nextPlans });
        pushToast(`Added "${draft.title}" to maintenance plan.`);
        return id;
      }

      const nextItem: MaintenancePlanItem = {
        ...draft,
        triggerMode: normalizedTriggerMode,
        id,
        householdId: profile.householdId || 'pending-household',
        version: 1,
        syncStatus: 'pending',
        createdAt: now,
        updatedAt: now,
      };
      await putMaintenancePlanLocal(nextItem);
      await bridge.refreshFromIndexedDb();

      if (isOnline && isConnected) {
        pushToast(`Added "${draft.title}" — syncing…`);
        void bridge.triggerBackgroundSync({ silent: true });
      } else {
        pushToast(`Added "${draft.title}" offline — queued for sync.`, 'info');
      }
      return id;
    },
    [bridge, pushToast]
  );

  const editMaintenancePlanItem = useCallback(
    async (itemId: string, draft: Partial<MaintenancePlanItemDraft>) => {
      const { mode, isOnline, isConnected } = bridge.getSession();
      const now = new Date().toISOString();
      const existing = maintenancePlansRef.current.find((p) => p.id === itemId);
      if (!existing) return;

      const merged: MaintenancePlanItem = {
        ...existing,
        ...draft,
        updatedAt: now,
        syncStatus: mode === 'demo' ? 'synced' : 'pending',
      };
      const updated: MaintenancePlanItem = {
        ...merged,
        triggerMode: resolveMaintenanceTriggerMode(merged),
      };

      if (mode === 'demo') {
        const nextPlans = sortMaintenancePlans(
          maintenancePlansRef.current.map((p) => (p.id === itemId ? updated : p))
        );
        maintenancePlansRef.current = nextPlans;
        setMaintenancePlans(nextPlans);
        bridge.persistDemoSnapshot({ maintenancePlans: nextPlans });
        pushToast('Maintenance plan item updated.');
        return;
      }

      await putMaintenancePlanLocal(updated);
      await bridge.refreshFromIndexedDb();

      if (isOnline && isConnected) {
        pushToast('Maintenance plan item updated.');
        void bridge.triggerBackgroundSync({ silent: true });
      } else {
        pushToast('Plan update saved offline — queued for sync.', 'info');
      }
    },
    [bridge, pushToast]
  );

  const removeMaintenancePlanItem = useCallback(
    async (itemId: string) => {
      const { mode, isOnline, isConnected } = bridge.getSession();
      if (mode === 'demo') {
        const nextPlans = maintenancePlansRef.current.filter((p) => p.id !== itemId);
        maintenancePlansRef.current = nextPlans;
        setMaintenancePlans(nextPlans);
        bridge.persistDemoSnapshot({ maintenancePlans: nextPlans });
        pushToast('Maintenance item removed.', 'info');
        return;
      }

      await deleteMaintenancePlanLocal(itemId);
      await putPendingDeleteLocal('maintenancePlan', itemId);
      await bridge.refreshFromIndexedDb();

      if (isOnline && isConnected) {
        pushToast('Maintenance item removed.', 'info');
        void bridge.triggerBackgroundSync({ silent: true });
      } else {
        pushToast('Maintenance item removed offline — queued for sync.', 'info');
      }
    },
    [bridge, pushToast]
  );

  const applyMaintenancePreset = useCallback(
    async (
      vehicleId: string,
      preset: MaintenancePlanPreset,
      options?: { replaceExisting?: boolean; preserveCustomItems?: boolean }
    ): Promise<number> => {
      const { mode, profile, isOnline, isConnected } = bridge.getSession();
      const now = new Date().toISOString();
      const replaceExisting = options?.replaceExisting !== false;
      const preserveCustomItems = options?.preserveCustomItems === true;
      const existingForVehicle = maintenancePlansRef.current.filter(
        (p) => p.vehicleId === vehicleId
      );
      const toRemove = replaceExisting
        ? existingForVehicle.filter((p) => (preserveCustomItems ? Boolean(p.presetId) : true))
        : [];
      const toRemoveIds = new Set(toRemove.map((p) => p.id));
      const keptForVehicle = existingForVehicle.filter((p) => !toRemoveIds.has(p.id));
      const householdId =
        mode === 'demo' ? DEMO_HOUSEHOLD_ID : profile.householdId || 'pending-household';
      const syncStatus = mode === 'demo' ? ('synced' as const) : ('pending' as const);

      const startOrder = replaceExisting ? 0 : existingForVehicle.length;
      const created: MaintenancePlanItem[] = preset.items.map((tpl, idx) => ({
        id: generateUuid(),
        householdId,
        vehicleId,
        presetId: preset.id,
        title: tpl.title,
        subCategory: tpl.subCategory,
        intervalKm: tpl.intervalKm,
        intervalMonths: tpl.intervalMonths,
        triggerMode: resolveMaintenanceTriggerMode(tpl),
        matchKeywords: tpl.matchKeywords,
        notes: tpl.notes,
        isEnabled: true,
        sortOrder: startOrder + idx,
        version: 1,
        syncStatus,
        createdAt: now,
        updatedAt: now,
      }));

      if (mode === 'demo') {
        const remaining = maintenancePlansRef.current.filter((p) => !toRemoveIds.has(p.id));
        const nextPlans = sortMaintenancePlans([...remaining, ...created]);
        maintenancePlansRef.current = nextPlans;
        setMaintenancePlans(nextPlans);
        bridge.persistDemoSnapshot({ maintenancePlans: nextPlans });
        pushToast(
          preserveCustomItems && keptForVehicle.length > 0
            ? `Switched to ${preset.name} (${created.length} intervals; kept ${keptForVehicle.length} custom).`
            : `Applied ${preset.name} (${created.length} intervals).`
        );
        return created.length;
      }

      if (toRemove.length > 0) {
        for (const old of toRemove) {
          await deleteMaintenancePlanLocal(old.id);
          await putPendingDeleteLocal('maintenancePlan', old.id);
        }
      }
      await putMaintenancePlansBulkLocal(created);
      await bridge.refreshFromIndexedDb();

      if (isOnline && isConnected) {
        pushToast(`Applied ${preset.name} — syncing…`);
        void bridge.triggerBackgroundSync({ silent: true });
      } else {
        pushToast(`Applied ${preset.name} offline — queued for sync.`, 'info');
      }
      return created.length;
    },
    [bridge, pushToast]
  );

  // --- Vehicle & Trailer Issues / Snag Tracking CRUD ---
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
        const nextAttachments = [...newAttachments, ...attachmentsRef.current];
        vehicleIssuesRef.current = nextIssues;
        attachmentsRef.current = nextAttachments;
        setVehicleIssues(nextIssues);
        setAttachments(nextAttachments);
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
    [bridge, pushToast]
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
        const nextAttachments = [...newAttachments, ...attachmentsRef.current];
        vehicleIssuesRef.current = nextIssues;
        attachmentsRef.current = nextAttachments;
        setVehicleIssues(nextIssues);
        setAttachments(nextAttachments);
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
    [bridge, pushToast]
  );

  const removeVehicleIssue = useCallback(
    async (issueId: string) => {
      const { mode, isOnline, isConnected } = bridge.getSession();
      const linkedAtts = attachmentsRef.current.filter(
        (a) => a.entityType === 'issue' && a.entityId === issueId
      );

      if (mode === 'demo') {
        for (const a of linkedAtts) {
          await deletePendingAttachmentBlobLocal(a.id).catch(() => undefined);
        }
        const nextIssues = vehicleIssuesRef.current.filter((i) => i.id !== issueId);
        const nextAttachments = attachmentsRef.current.filter(
          (a) => !(a.entityType === 'issue' && a.entityId === issueId)
        );
        vehicleIssuesRef.current = nextIssues;
        attachmentsRef.current = nextAttachments;
        setVehicleIssues(nextIssues);
        setAttachments(nextAttachments);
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
    [bridge, pushToast]
  );

  // --- Inspection Checklists CRUD ---
  const addChecklistTemplate = useCallback(
    async (draft: ChecklistTemplateDraft): Promise<string> => {
      const { mode, profile, isOnline, isConnected } = bridge.getSession();
      const now = new Date().toISOString();
      const id = generateUuid();
      const title = draft.title.trim();
      if (!title) throw new Error('Checklist title is required.');

      const record: ChecklistTemplate = {
        id,
        householdId:
          mode === 'demo' ? DEMO_HOUSEHOLD_ID : profile.householdId || 'pending-household',
        ...(draft.vehicleId ? { vehicleId: draft.vehicleId } : {}),
        title,
        category: draft.category || 'seasonal',
        assetScope: draft.assetScope || 'all',
        ...(typeof draft.intervalMonths === 'number' && draft.intervalMonths > 0
          ? { intervalMonths: Math.round(draft.intervalMonths) }
          : {}),
        ...(typeof draft.intervalKm === 'number' && draft.intervalKm > 0
          ? { intervalKm: Math.round(draft.intervalKm) }
          : {}),
        ...(typeof draft.dueMonth === 'number' && draft.dueMonth >= 1 && draft.dueMonth <= 12
          ? { dueMonth: Math.round(draft.dueMonth) }
          : {}),
        itemsJson: draft.itemsJson || '[]',
        isPreset: Boolean(draft.isPreset),
        version: 1,
        syncStatus: mode === 'demo' ? 'synced' : 'pending',
        createdAt: now,
        updatedAt: now,
      };

      if (mode === 'demo') {
        const nextTemplates = sortChecklistTemplates([...checklistTemplatesRef.current, record]);
        checklistTemplatesRef.current = nextTemplates;
        setChecklistTemplates(nextTemplates);
        bridge.persistDemoSnapshot({ checklistTemplates: nextTemplates });
        pushToast(`Saved checklist template "${title}".`);
        return id;
      }

      await putChecklistTemplateLocal(record);
      await bridge.refreshFromIndexedDb();
      if (isOnline && isConnected) {
        pushToast(`Saved checklist template "${title}".`);
        void bridge.triggerBackgroundSync({ silent: true });
      } else {
        pushToast('Checklist template saved offline — queued for sync.', 'info');
      }
      return id;
    },
    [bridge, pushToast]
  );

  const editChecklistTemplate = useCallback(
    async (templateId: string, patch: Partial<ChecklistTemplateDraft>) => {
      const existing = checklistTemplatesRef.current.find((t) => t.id === templateId);
      if (!existing) return;
      const { mode, isOnline, isConnected } = bridge.getSession();
      const now = new Date().toISOString();
      const merged: ChecklistTemplate = {
        ...existing,
        ...(patch.title !== undefined ? { title: patch.title.trim() || existing.title } : {}),
        ...(patch.category !== undefined ? { category: patch.category } : {}),
        ...(patch.assetScope !== undefined ? { assetScope: patch.assetScope } : {}),
        vehicleId: patch.vehicleId !== undefined ? patch.vehicleId || undefined : existing.vehicleId,
        intervalMonths:
          patch.intervalMonths !== undefined
            ? patch.intervalMonths && patch.intervalMonths > 0
              ? Math.round(patch.intervalMonths)
              : undefined
            : existing.intervalMonths,
        intervalKm:
          patch.intervalKm !== undefined
            ? patch.intervalKm && patch.intervalKm > 0
              ? Math.round(patch.intervalKm)
              : undefined
            : existing.intervalKm,
        dueMonth:
          patch.dueMonth !== undefined
            ? patch.dueMonth && patch.dueMonth >= 1 && patch.dueMonth <= 12
              ? Math.round(patch.dueMonth)
              : undefined
            : existing.dueMonth,
        ...(patch.itemsJson !== undefined ? { itemsJson: patch.itemsJson } : {}),
        ...(patch.isPreset !== undefined ? { isPreset: patch.isPreset } : {}),
        syncStatus: mode === 'demo' ? 'synced' : 'pending',
        updatedAt: now,
      };

      if (mode === 'demo') {
        const nextTemplates = sortChecklistTemplates(
          checklistTemplatesRef.current.map((t) => (t.id === templateId ? merged : t))
        );
        checklistTemplatesRef.current = nextTemplates;
        setChecklistTemplates(nextTemplates);
        bridge.persistDemoSnapshot({ checklistTemplates: nextTemplates });
        pushToast('Checklist template updated.');
        return;
      }

      await putChecklistTemplateLocal(merged);
      await bridge.refreshFromIndexedDb();
      if (isOnline && isConnected) {
        pushToast('Checklist template updated.');
        void bridge.triggerBackgroundSync({ silent: true });
      } else {
        pushToast('Checklist template updated offline — queued for sync.', 'info');
      }
    },
    [bridge, pushToast]
  );

  const removeChecklistTemplate = useCallback(
    async (templateId: string) => {
      const { mode, isOnline, isConnected } = bridge.getSession();
      if (mode === 'demo') {
        const nextTemplates = checklistTemplatesRef.current.filter((t) => t.id !== templateId);
        const nextRuns = checklistRunsRef.current.filter((r) => r.templateId !== templateId);
        checklistTemplatesRef.current = nextTemplates;
        checklistRunsRef.current = nextRuns;
        setChecklistTemplates(nextTemplates);
        setChecklistRuns(nextRuns);
        bridge.persistDemoSnapshot({ checklistTemplates: nextTemplates, checklistRuns: nextRuns });
        pushToast('Checklist template deleted.', 'info');
        return;
      }

      await deleteChecklistRunsForTemplateLocal(templateId);
      await deleteChecklistTemplateLocal(templateId);
      await putPendingDeleteLocal('checklistTemplate', templateId);
      await bridge.refreshFromIndexedDb();

      if (isOnline && isConnected) {
        pushToast('Checklist template deleted.', 'info');
        void bridge.triggerBackgroundSync({ silent: true });
      } else {
        pushToast('Checklist template deleted offline — queued for sync.', 'info');
      }
    },
    [bridge, pushToast]
  );

  const loadStarterChecklistPresets = useCallback(
    async (presetKeys?: string[]): Promise<number> => {
      const candidates =
        presetKeys && presetKeys.length > 0
          ? CHECKLIST_STARTER_PRESETS.filter((p) => presetKeys.includes(p.key))
          : CHECKLIST_STARTER_PRESETS;
      const toCreate = candidates.filter(
        (p) => !findMatchingTemplateForPreset(p, checklistTemplatesRef.current)
      );
      if (toCreate.length === 0) {
        pushToast('All selected starter checklists are already in your library.', 'info');
        return 0;
      }

      const { mode, profile, isOnline, isConnected } = bridge.getSession();
      const now = new Date().toISOString();
      const targetHouseholdId =
        mode === 'demo' ? DEMO_HOUSEHOLD_ID : profile.householdId || 'pending-household';
      const targetSyncStatus = mode === 'demo' ? ('synced' as const) : ('pending' as const);

      const created: ChecklistTemplate[] = toCreate.map((preset) => {
        const draft = presetToTemplateDraft(preset);
        return {
          ...draft,
          id: generateUuid(),
          householdId: targetHouseholdId,
          isPreset: true,
          version: 1,
          syncStatus: targetSyncStatus,
          createdAt: now,
          updatedAt: now,
        };
      });

      if (mode === 'demo') {
        const nextTemplates = sortChecklistTemplates([
          ...checklistTemplatesRef.current,
          ...created,
        ]);
        checklistTemplatesRef.current = nextTemplates;
        setChecklistTemplates(nextTemplates);
        bridge.persistDemoSnapshot({ checklistTemplates: nextTemplates });
        pushToast(
          `Added ${created.length} starter checklist${created.length === 1 ? '' : 's'}.`
        );
        return created.length;
      }

      await putChecklistTemplatesBulkLocal(created);
      await bridge.refreshFromIndexedDb();
      if (isOnline && isConnected) {
        pushToast(
          `Added ${created.length} starter checklist${created.length === 1 ? '' : 's'}.`
        );
        void bridge.triggerBackgroundSync({ silent: true });
      } else {
        pushToast(
          `Added ${created.length} starter checklist${created.length === 1 ? '' : 's'} offline — queued for sync.`,
          'info'
        );
      }
      return created.length;
    },
    [bridge, pushToast]
  );

  const refreshChecklistPreset = useCallback(
    async (presetKey: string): Promise<boolean> => {
      const preset = CHECKLIST_STARTER_PRESETS.find((p) => p.key === presetKey);
      if (!preset) return false;
      const existing = findMatchingTemplateForPreset(preset, checklistTemplatesRef.current);
      if (!existing) return false;

      const draft = presetToTemplateDraft(preset);
      await editChecklistTemplate(existing.id, {
        ...draft,
        ...(existing.vehicleId ? { vehicleId: existing.vehicleId } : {}),
        isPreset: true,
      });
      return true;
    },
    [editChecklistTemplate]
  );

  const addChecklistRun = useCallback(
    async (draft: ChecklistRunDraft): Promise<string> => {
      const { mode, profile, isOnline, isConnected, driverDisplayName } = bridge.getSession();
      const now = new Date().toISOString();
      const id = generateUuid();
      const record: ChecklistRun = {
        id,
        householdId:
          mode === 'demo' ? DEMO_HOUSEHOLD_ID : profile.householdId || 'pending-household',
        templateId: draft.templateId,
        vehicleId: draft.vehicleId,
        title: draft.title.trim() || 'Inspection Checklist',
        status: draft.status === 'completed' ? 'completed' : 'in_progress',
        startedDate: draft.startedDate || new Date().toISOString().slice(0, 10),
        ...(draft.completedDate ? { completedDate: draft.completedDate } : {}),
        ...(typeof draft.odometer === 'number' && Number.isFinite(draft.odometer)
          ? { odometer: Math.round(draft.odometer) }
          : {}),
        resultsJson: draft.resultsJson || '[]',
        notes: draft.notes || '',
        completedBy: (draft.completedBy || driverDisplayName || 'Driver').trim(),
        version: 1,
        syncStatus: mode === 'demo' ? 'synced' : 'pending',
        createdAt: now,
        updatedAt: now,
      };

      if (mode === 'demo') {
        const nextRuns = sortChecklistRunsDesc([record, ...checklistRunsRef.current]);
        checklistRunsRef.current = nextRuns;
        setChecklistRuns(nextRuns);
        bridge.persistDemoSnapshot({ checklistRuns: nextRuns });
        return id;
      }

      await putChecklistRunLocal(record);
      await bridge.refreshFromIndexedDb();
      if (isOnline && isConnected) {
        void bridge.triggerBackgroundSync({ silent: true });
      }
      return id;
    },
    [bridge]
  );

  const editChecklistRun = useCallback(
    async (runId: string, patch: Partial<ChecklistRunDraft>) => {
      const existing = checklistRunsRef.current.find((r) => r.id === runId);
      if (!existing) return;
      const { mode, isOnline, isConnected } = bridge.getSession();
      const now = new Date().toISOString();
      const nextStatus =
        patch.status !== undefined
          ? patch.status === 'completed'
            ? 'completed'
            : 'in_progress'
          : existing.status;

      const merged: ChecklistRun = {
        ...existing,
        ...(patch.title !== undefined ? { title: patch.title.trim() || existing.title } : {}),
        status: nextStatus,
        ...(patch.startedDate !== undefined ? { startedDate: patch.startedDate } : {}),
        completedDate:
          patch.completedDate !== undefined
            ? patch.completedDate || undefined
            : nextStatus === 'in_progress'
            ? undefined
            : existing.completedDate,
        odometer:
          patch.odometer !== undefined
            ? typeof patch.odometer === 'number' && Number.isFinite(patch.odometer)
              ? Math.round(patch.odometer)
              : undefined
            : existing.odometer,
        ...(patch.resultsJson !== undefined ? { resultsJson: patch.resultsJson } : {}),
        ...(patch.notes !== undefined ? { notes: patch.notes } : {}),
        ...(patch.completedBy !== undefined
          ? { completedBy: patch.completedBy.trim() || 'Driver' }
          : {}),
        syncStatus: mode === 'demo' ? 'synced' : 'pending',
        updatedAt: now,
      };

      if (mode === 'demo') {
        const nextRuns = sortChecklistRunsDesc(
          checklistRunsRef.current.map((r) => (r.id === runId ? merged : r))
        );
        checklistRunsRef.current = nextRuns;
        setChecklistRuns(nextRuns);
        bridge.persistDemoSnapshot({ checklistRuns: nextRuns });
        return;
      }

      await putChecklistRunLocal(merged);
      await bridge.refreshFromIndexedDb();
      if (isOnline && isConnected) {
        void bridge.triggerBackgroundSync({ silent: true });
      }
    },
    [bridge]
  );

  const removeChecklistRun = useCallback(
    async (runId: string) => {
      const { mode, isOnline, isConnected } = bridge.getSession();
      if (mode === 'demo') {
        const nextRuns = checklistRunsRef.current.filter((r) => r.id !== runId);
        checklistRunsRef.current = nextRuns;
        setChecklistRuns(nextRuns);
        bridge.persistDemoSnapshot({ checklistRuns: nextRuns });
        pushToast('Inspection report deleted.', 'info');
        return;
      }

      await deleteChecklistRunLocal(runId);
      await putPendingDeleteLocal('checklistRun', runId);
      await bridge.refreshFromIndexedDb();

      if (isOnline && isConnected) {
        pushToast('Inspection report deleted.', 'info');
        void bridge.triggerBackgroundSync({ silent: true });
      } else {
        pushToast('Inspection report deleted offline — queued for sync.', 'info');
      }
    },
    [bridge, pushToast]
  );

  // --- Backup JSON Export / Restore & Demo History Controls ---
  const exportHouseholdBackupJson = useCallback((): string => {
    const { mode, profile } = bridge.getSession();
    return buildHouseholdBackupJson({
      mode,
      householdName: profile.householdName ?? undefined,
      bundle: bridge.getFullBundleFromState(),
    });
  }, [bridge]);

  const importHouseholdBackupJson = useCallback(
    async (rawJson: string): Promise<BackupImportResult> => {
      const { mode, profile, isOnline, isConnected, driverDisplayName } = bridge.getSession();
      const targetHouseholdId =
        mode === 'demo' ? DEMO_HOUSEHOLD_ID : profile.householdId || 'pending-household';
      const targetSyncStatus = mode === 'demo' ? ('synced' as const) : ('pending' as const);

      const { bundle: migrated, counts } = parseAndNormalizeHouseholdBackup(rawJson, {
        targetHouseholdId,
        targetSyncStatus,
        driverDisplayName,
      });

      if (mode === 'demo') {
        const merged = mergeBundlesById(bridge.getFullBundleFromState(), migrated);
        bridge.applyFullBundleToState(merged);
        bridge.persistDemoSnapshot(merged);
      } else {
        await putVehiclesBulkLocal(migrated.vehicles);
        await putTripsBulkLocal(migrated.trips);
        await putExpensesBulkLocal(migrated.expenses);
        await putTireSetsBulkLocal(migrated.tireSets);
        await putTireEventsBulkLocal(migrated.tireEvents);
        await putMaintenancePlansBulkLocal(migrated.maintenancePlans);
        await putVehicleIssuesBulkLocal(migrated.vehicleIssues);
        await putChecklistTemplatesBulkLocal(migrated.checklistTemplates);
        await putChecklistRunsBulkLocal(migrated.checklistRuns);
        await putAttachmentsBulkLocal(migrated.attachments);
        await bridge.refreshFromIndexedDb();
        if (isOnline && isConnected) {
          void bridge.triggerBackgroundSync({ silent: true });
        }
      }

      pushToast(
        `Restored ${counts.vehicles} assets, ${counts.expenses} expenses, ${counts.trips} trips${
          counts.vehicleIssues > 0 ? `, ${counts.vehicleIssues} issues` : ''
        }${
          counts.checklistTemplates > 0 || counts.checklistRuns > 0
            ? `, ${counts.checklistTemplates} checklists`
            : ''
        }${counts.attachments > 0 ? `, ${counts.attachments} attachments` : ''}.`
      );

      return counts;
    },
    [bridge, pushToast]
  );

  const clearDemoHistory = useCallback(() => {
    void clearDemoHistoryBundle(bridge.getFullBundleFromState()).then((empty) => {
      expensesRef.current = empty.expenses;
      tripsRef.current = empty.trips;
      vehicleIssuesRef.current = empty.vehicleIssues;
      setExpenses(empty.expenses);
      setTrips(empty.trips);
      setVehicleIssues(empty.vehicleIssues);
      pushToast('Cleared sample expense & trip history.', 'info');
    });
  }, [bridge, pushToast]);

  const resetDemoHistory = useCallback(() => {
    void resetDemoBundle().then((fresh) => {
      bridge.applyFullBundleToState(fresh);
      pushToast(
        'Restored 12-month sample history, trailer, trips, tire sets, plans, issues, and checklists.'
      );
    });
  }, [bridge, pushToast]);

  const value = useMemo<RecordsContextValue>(
    () => ({
      expenses,
      trips,
      tireSets,
      tireEvents,
      maintenancePlans,
      vehicleIssues,
      checklistTemplates,
      checklistRuns,
      attachments,
      scanReceipt,
      getEntityAttachments,
      uploadAttachment,
      deleteAttachment,
      loadAttachmentFile,
      loadReceiptForExpense,
      addExpense,
      addExpensesBatch,
      editExpense,
      bulkEditExpenses,
      batchUpdateExpenses,
      removeExpense,
      removeExpensesBatch,
      addTrip,
      editTrip,
      removeTrip,
      assignExpensesToTrip,
      unassignExpenseFromTrip,
      addTireSet,
      editTireSet,
      removeTireSet,
      addTireEvent,
      removeTireEvent,
      performSeasonalTireSwap,
      addMaintenancePlanItem,
      editMaintenancePlanItem,
      removeMaintenancePlanItem,
      applyMaintenancePreset,
      addVehicleIssue,
      editVehicleIssue,
      removeVehicleIssue,
      addChecklistTemplate,
      editChecklistTemplate,
      removeChecklistTemplate,
      loadStarterChecklistPresets,
      refreshChecklistPreset,
      addChecklistRun,
      editChecklistRun,
      removeChecklistRun,
      exportHouseholdBackupJson,
      importHouseholdBackupJson,
      clearDemoHistory,
      resetDemoHistory,
    }),
    [
      expenses,
      trips,
      tireSets,
      tireEvents,
      maintenancePlans,
      vehicleIssues,
      checklistTemplates,
      checklistRuns,
      attachments,
      scanReceipt,
      getEntityAttachments,
      uploadAttachment,
      deleteAttachment,
      loadAttachmentFile,
      loadReceiptForExpense,
      addExpense,
      addExpensesBatch,
      editExpense,
      bulkEditExpenses,
      batchUpdateExpenses,
      removeExpense,
      removeExpensesBatch,
      addTrip,
      editTrip,
      removeTrip,
      assignExpensesToTrip,
      unassignExpenseFromTrip,
      addTireSet,
      editTireSet,
      removeTireSet,
      addTireEvent,
      removeTireEvent,
      performSeasonalTireSwap,
      addMaintenancePlanItem,
      editMaintenancePlanItem,
      removeMaintenancePlanItem,
      applyMaintenancePreset,
      addVehicleIssue,
      editVehicleIssue,
      removeVehicleIssue,
      addChecklistTemplate,
      editChecklistTemplate,
      removeChecklistTemplate,
      loadStarterChecklistPresets,
      refreshChecklistPreset,
      addChecklistRun,
      editChecklistRun,
      removeChecklistRun,
      exportHouseholdBackupJson,
      importHouseholdBackupJson,
      clearDemoHistory,
      resetDemoHistory,
    ]
  );

  return <RecordsContext.Provider value={value}>{children}</RecordsContext.Provider>;
};

export function useRecords(): RecordsContextValue {
  const ctx = useContext(RecordsContext);
  if (!ctx) throw new Error('useRecords must be used inside RecordsProvider');
  return ctx;
}
