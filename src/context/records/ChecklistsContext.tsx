import React, { createContext, useCallback, useContext, useMemo, useRef, useState } from 'react';
import {
  CHECKLIST_STARTER_PRESETS,
  findMatchingTemplateForPreset,
  presetToTemplateDraft,
} from '../../data/checklists';
import { DEMO_HOUSEHOLD_ID, generateUuid } from '../../services/backupService';
import {
  deleteChecklistRunLocal,
  deleteChecklistRunsForTemplateLocal,
  deleteChecklistTemplateLocal,
  putChecklistRunLocal,
  putChecklistTemplateLocal,
  putChecklistTemplatesBulkLocal,
  putPendingDeleteLocal,
  sortChecklistRunsDesc,
  sortChecklistTemplates,
} from '../../services/localDb';
import type {
  ChecklistRun,
  ChecklistRunDraft,
  ChecklistTemplate,
  ChecklistTemplateDraft,
} from '../../types';
import { useSyncBridge, useUiPreferences } from '../SyncContext';
import { useRecordsBridge } from './RecordsBridgeContext';

export interface ChecklistsContextValue {
  checklistTemplates: ChecklistTemplate[];
  checklistRuns: ChecklistRun[];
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
}

const ChecklistsContext = createContext<ChecklistsContextValue | null>(null);

export const ChecklistsProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const bridge = useSyncBridge();
  const recordsBridge = useRecordsBridge();
  const { pushToast } = useUiPreferences();

  const [checklistTemplates, setChecklistTemplates] = useState<ChecklistTemplate[]>([]);
  const [checklistRuns, setChecklistRuns] = useState<ChecklistRun[]>([]);

  const checklistTemplatesRef = useRef<ChecklistTemplate[]>(checklistTemplates);
  const checklistRunsRef = useRef<ChecklistRun[]>(checklistRuns);
  checklistTemplatesRef.current = checklistTemplates;
  checklistRunsRef.current = checklistRuns;

  recordsBridge.registerChecklistTemplatesSlice({
    get: () => checklistTemplatesRef.current,
    set: (next) => {
      checklistTemplatesRef.current = next;
      setChecklistTemplates(next);
    },
  });

  recordsBridge.registerChecklistRunsSlice({
    get: () => checklistRunsRef.current,
    set: (next) => {
      checklistRunsRef.current = next;
      setChecklistRuns(next);
    },
  });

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
        ...(draft.snoozedUntil?.trim() ? { snoozedUntil: draft.snoozedUntil.trim() } : {}),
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
        snoozedUntil:
          'snoozedUntil' in patch
            ? patch.snoozedUntil?.trim() || undefined
            : existing.snoozedUntil,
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

  const value = useMemo<ChecklistsContextValue>(
    () => ({
      checklistTemplates,
      checklistRuns,
      addChecklistTemplate,
      editChecklistTemplate,
      removeChecklistTemplate,
      loadStarterChecklistPresets,
      refreshChecklistPreset,
      addChecklistRun,
      editChecklistRun,
      removeChecklistRun,
    }),
    [
      checklistTemplates,
      checklistRuns,
      addChecklistTemplate,
      editChecklistTemplate,
      removeChecklistTemplate,
      loadStarterChecklistPresets,
      refreshChecklistPreset,
      addChecklistRun,
      editChecklistRun,
      removeChecklistRun,
    ]
  );

  return <ChecklistsContext.Provider value={value}>{children}</ChecklistsContext.Provider>;
};

export function useChecklists(): ChecklistsContextValue {
  const ctx = useContext(ChecklistsContext);
  if (!ctx) throw new Error('useChecklists must be used inside ChecklistsProvider');
  return ctx;
}
