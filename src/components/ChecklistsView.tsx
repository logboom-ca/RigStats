import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ListChecks, Plus, Sparkles } from 'lucide-react';
import { useFleet } from '../context/FleetContext';
import { useRecords } from '../context/RecordsContext';
import { useSync, useUiPreferences } from '../context/SyncContext';
import {
  buildInitialResultsFromTemplate,
  calculateChecklistDueItems,
  serializeChecklistResults,
  templateAppliesToVehicle,
} from '../data/checklists';
import type { ChecklistTemplate, Vehicle } from '../types';
import { getEffectiveAssetOdometer } from '../domain/trips';
import { ChecklistHistoryList } from '../features/checklists/ChecklistHistoryList';
import {
  ChecklistRunner,
  PrintableInspectionSheet,
} from '../features/checklists/ChecklistRunner';
import {
  ChecklistTemplateEditor,
  StarterPresetsModal,
} from '../features/checklists/ChecklistTemplateEditor';

export interface ChecklistsViewProps {
  embedded?: boolean;
  initialVehicleId?: string | null;
  initialRunId?: string | null;
  initialTemplateId?: string | null;
  navigationSeq?: number;
  onOpenIssues?: (vehicleId?: string) => void;
}

type AssetFilter = 'all' | 'vehicle' | 'trailer' | string;
type SubTab = 'schedule' | 'history';

function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

export const ChecklistsView: React.FC<ChecklistsViewProps> = ({
  embedded = false,
  initialVehicleId = null,
  initialRunId = null,
  initialTemplateId = null,
  navigationSeq = 0,
  onOpenIssues,
}) => {
  const { vehicles, activeVehicleId } = useFleet();
  const {
    expenses,
    trips,
    tireEvents,
    vehicleIssues,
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
    addVehicleIssue,
  } = useRecords();
  const { driverDisplayName } = useSync();
  const { pushToast } = useUiPreferences();

  const [subTab, setSubTab] = useState<SubTab>('schedule');
  const [assetFilter, setAssetFilter] = useState<AssetFilter>(
    embedded && initialVehicleId
      ? initialVehicleId
      : initialVehicleId || activeVehicleId || 'all'
  );
  const [historyStatusFilter, setHistoryStatusFilter] = useState<'all' | 'in_progress' | 'completed'>(
    'all'
  );
  const prevActiveVehicleIdRef = useRef(activeVehicleId);

  // Active inspection runner & print target
  const [activeRunId, setActiveRunId] = useState<string | null>(null);
  const [printingRunId, setPrintingRunId] = useState<string | null>(null);

  // Modals
  const [showPresetsModal, setShowPresetsModal] = useState<boolean>(false);
  const [editingTemplate, setEditingTemplate] = useState<ChecklistTemplate | 'new' | null>(null);
  const [startPickerTemplate, setStartPickerTemplate] = useState<ChecklistTemplate | null>(null);
  const [confirmDeleteTemplateId, setConfirmDeleteTemplateId] = useState<string | null>(null);
  const [confirmDeleteRunId, setConfirmDeleteRunId] = useState<string | null>(null);

  // Keep embedded filter synced with Vehicle Report selected vehicle
  useEffect(() => {
    if (embedded && initialVehicleId) {
      setAssetFilter(initialVehicleId);
    }
  }, [embedded, initialVehicleId]);

  // Sync standalone filter when global activeVehicleId changes via the switcher
  useEffect(() => {
    if (embedded) return;
    if (prevActiveVehicleIdRef.current !== activeVehicleId) {
      prevActiveVehicleIdRef.current = activeVehicleId;
      if (activeVehicleId) {
        setAssetFilter(activeVehicleId);
      }
    }
  }, [embedded, activeVehicleId]);

  const vehicleMap = useMemo(() => new Map(vehicles.map((v) => [v.id, v])), [vehicles]);
  const templateMap = useMemo(
    () => new Map(checklistTemplates.map((t) => [t.id, t])),
    [checklistTemplates]
  );
  const issueMap = useMemo(() => new Map(vehicleIssues.map((i) => [i.id, i])), [vehicleIssues]);

  const scopedVehicles = useMemo(() => {
    if (embedded && initialVehicleId) {
      return vehicles.filter((v) => v.id === initialVehicleId);
    }
    if (assetFilter === 'all') return vehicles;
    if (assetFilter === 'vehicle') {
      return vehicles.filter((v) => (v.vehicleType || 'vehicle') !== 'trailer');
    }
    if (assetFilter === 'trailer') {
      return vehicles.filter((v) => v.vehicleType === 'trailer');
    }
    return vehicles.filter((v) => v.id === assetFilter);
  }, [vehicles, embedded, initialVehicleId, assetFilter]);

  const scopedVehicleIds = useMemo(() => new Set(scopedVehicles.map((v) => v.id)), [scopedVehicles]);

  const dueItems = useMemo(
    () =>
      calculateChecklistDueItems(
        checklistTemplates,
        checklistRuns,
        scopedVehicles,
        expenses,
        tireEvents,
        undefined,
        trips,
        vehicles
      ),
    [checklistTemplates, checklistRuns, scopedVehicles, expenses, tireEvents, trips, vehicles]
  );

  const scopedRuns = useMemo(() => {
    return checklistRuns.filter((r) => scopedVehicleIds.has(r.vehicleId));
  }, [checklistRuns, scopedVehicleIds]);

  const activeInProgressRuns = useMemo(
    () => scopedRuns.filter((r) => r.status === 'in_progress'),
    [scopedRuns]
  );

  const filteredHistoryRuns = useMemo(() => {
    if (historyStatusFilter === 'all') return scopedRuns;
    return scopedRuns.filter((r) => r.status === historyStatusFilter);
  }, [scopedRuns, historyStatusFilter]);

  const scopedTemplates = useMemo(() => {
    if (embedded && initialVehicleId) {
      const targetVeh = vehicleMap.get(initialVehicleId);
      if (!targetVeh) return checklistTemplates;
      return checklistTemplates.filter((t) => templateAppliesToVehicle(t, targetVeh));
    }
    if (assetFilter === 'all') return checklistTemplates;
    if (assetFilter === 'vehicle') {
      return checklistTemplates.filter((t) => {
        if (t.vehicleId) {
          const v = vehicleMap.get(t.vehicleId);
          return v ? (v.vehicleType || 'vehicle') !== 'trailer' : true;
        }
        return t.assetScope === 'all' || t.assetScope === 'vehicle';
      });
    }
    if (assetFilter === 'trailer') {
      return checklistTemplates.filter((t) => {
        if (t.vehicleId) {
          const v = vehicleMap.get(t.vehicleId);
          return v ? v.vehicleType === 'trailer' : true;
        }
        return t.assetScope === 'all' || t.assetScope === 'trailer';
      });
    }
    const targetVeh = vehicleMap.get(assetFilter);
    if (!targetVeh) return checklistTemplates;
    return checklistTemplates.filter((t) => templateAppliesToVehicle(t, targetVeh));
  }, [checklistTemplates, embedded, initialVehicleId, assetFilter, vehicleMap]);

  const startOrResumeRun = useCallback(
    async (template: ChecklistTemplate, vehicle: Vehicle) => {
      const existingActive = checklistRuns.find(
        (r) =>
          r.templateId === template.id &&
          r.vehicleId === vehicle.id &&
          r.status === 'in_progress'
      );
      if (existingActive) {
        setActiveRunId(existingActive.id);
        return;
      }
      const latestOdo = getEffectiveAssetOdometer(
        vehicle,
        trips,
        expenses,
        vehicles,
        tireEvents
      );
      const initialResults = buildInitialResultsFromTemplate(template);
      const newRunId = await addChecklistRun({
        templateId: template.id,
        vehicleId: vehicle.id,
        title: template.title,
        status: 'in_progress',
        startedDate: todayIso(),
        ...(latestOdo > 0 ? { odometer: latestOdo } : {}),
        resultsJson: serializeChecklistResults(initialResults),
        notes: '',
        completedBy: driverDisplayName || 'Driver',
      });
      setActiveRunId(newRunId);
      pushToast(`Started "${template.title}" for ${vehicle.name}.`, 'info');
    },
    [
      addChecklistRun,
      checklistRuns,
      driverDisplayName,
      expenses,
      pushToast,
      tireEvents,
      trips,
      vehicles,
    ]
  );

  // Handle external deep-link navigation from Dashboard or Vehicle Report
  const lastHandledNavRef = useRef<number>(0);
  useEffect(() => {
    if (!navigationSeq || navigationSeq === lastHandledNavRef.current) return;
    lastHandledNavRef.current = navigationSeq;

    if (initialVehicleId && !embedded) {
      setAssetFilter(initialVehicleId);
    }
    if (initialRunId) {
      const found = checklistRuns.find((r) => r.id === initialRunId);
      if (found) {
        setActiveRunId(found.id);
      }
      return;
    }
    if (initialTemplateId && initialVehicleId) {
      const tpl = templateMap.get(initialTemplateId);
      const veh = vehicleMap.get(initialVehicleId);
      if (tpl && veh) {
        void startOrResumeRun(tpl, veh);
      }
    }
  }, [
    navigationSeq,
    initialRunId,
    initialTemplateId,
    initialVehicleId,
    embedded,
    checklistRuns,
    templateMap,
    vehicleMap,
    startOrResumeRun,
  ]);

  const handleLaunchTemplate = useCallback(
    (template: ChecklistTemplate) => {
      const eligible = scopedVehicles.filter((v) => templateAppliesToVehicle(template, v));
      if (eligible.length === 0) {
        pushToast('No matching vehicles or trailers found for this checklist scope.', 'info');
        return;
      }
      if (eligible.length === 1) {
        void startOrResumeRun(template, eligible[0]);
        return;
      }
      setStartPickerTemplate(template);
    },
    [pushToast, scopedVehicles, startOrResumeRun]
  );

  const triggerPrintRun = useCallback((runId: string) => {
    setPrintingRunId(runId);
    window.requestAnimationFrame(() => {
      window.requestAnimationFrame(() => {
        window.print();
      });
    });
  }, []);

  const activeRun = useMemo(
    () => (activeRunId ? checklistRuns.find((r) => r.id === activeRunId) || null : null),
    [activeRunId, checklistRuns]
  );

  const printRun = useMemo(() => {
    const id = printingRunId || activeRunId;
    if (!id) return null;
    return checklistRuns.find((r) => r.id === id) || null;
  }, [printingRunId, activeRunId, checklistRuns]);

  const overdueCount = useMemo(
    () => dueItems.filter((d) => d.dueState === 'overdue').length,
    [dueItems]
  );
  const dueSoonCount = useMemo(
    () => dueItems.filter((d) => d.dueState === 'due_soon').length,
    [dueItems]
  );

  return (
    <div className="space-y-5">
      {/* Interactive screen view */}
      <div className="print:hidden space-y-5">
        {/* Header Bar */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="min-w-0">
            {embedded ? (
              <h3 className="font-display text-base font-bold text-[#1A1D1A] dark:text-[#F2EFE9]">
                Inspection Checklists &amp; Seasonal Reports
              </h3>
            ) : (
              <h2 className="font-display text-lg font-bold text-[#1A1D1A] dark:text-[#F2EFE9]">
                Inspection Checklists &amp; Seasonal Reports
              </h2>
            )}
            <p className="text-xs text-[#555B55] dark:text-[#9FA6A0] mt-0.5">
              Recurring winterization, spring shakedown, battery checks, and pre-trip walkarounds with printable reports.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setShowPresetsModal(true)}
              className="min-h-[44px] sm:min-h-[40px] px-3.5 rounded-lg border border-[#D4CEC2] dark:border-[#343A35] bg-[#F7F5F0] dark:bg-[#242825] hover:bg-[#E3DED4] dark:hover:bg-[#1E211F] text-xs font-semibold text-[#1A1D1A] dark:text-[#F2EFE9] inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors"
            >
              <Sparkles className="w-3.5 h-3.5 text-[#C96F43]" />
              Starter Presets
            </button>
            <button
              type="button"
              onClick={() => setEditingTemplate('new')}
              className="min-h-[44px] sm:min-h-[40px] px-3.5 rounded-lg bg-[#C96F43] hover:bg-[#B05B32] text-white text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors"
            >
              <Plus className="w-4 h-4" />
              New Template
            </button>
          </div>
        </div>

        {/* Sub-Navigation & Scope Controls */}
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 pb-1 border-b border-[#D4CEC2] dark:border-[#343A35]">
          <div className="flex items-center gap-1 overflow-x-auto">
            <button
              type="button"
              onClick={() => setSubTab('schedule')}
              className={`min-h-[44px] sm:min-h-[40px] px-3.5 text-xs font-semibold whitespace-nowrap shrink-0 border-b-2 transition-colors ${
                subTab === 'schedule'
                  ? 'border-[#C96F43] text-[#1A1D1A] dark:text-[#F2EFE9]'
                  : 'border-transparent text-[#555B55] dark:text-[#9FA6A0] hover:text-[#1A1D1A] dark:hover:text-[#F2EFE9]'
              }`}
            >
              Due &amp; Templates
              <span className="ml-1.5 font-mono tabular-nums text-[11px] text-[#555B55] dark:text-[#9FA6A0]">
                {scopedTemplates.length}
              </span>
            </button>
            <button
              type="button"
              onClick={() => setSubTab('history')}
              className={`min-h-[44px] sm:min-h-[40px] px-3.5 text-xs font-semibold whitespace-nowrap shrink-0 border-b-2 transition-colors ${
                subTab === 'history'
                  ? 'border-[#C96F43] text-[#1A1D1A] dark:text-[#F2EFE9]'
                  : 'border-transparent text-[#555B55] dark:text-[#9FA6A0] hover:text-[#1A1D1A] dark:hover:text-[#F2EFE9]'
              }`}
            >
              Reports &amp; History
              <span className="ml-1.5 font-mono tabular-nums text-[11px] text-[#555B55] dark:text-[#9FA6A0]">
                {scopedRuns.length}
              </span>
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-3 pb-2 md:pb-1">
            {/* Compact Status Readout */}
            <div className="text-[11px] font-mono tabular-nums text-[#555B55] dark:text-[#9FA6A0] flex items-center gap-2">
              {activeInProgressRuns.length > 0 && (
                <span className="text-[#C96F43] font-semibold">
                  {activeInProgressRuns.length} in progress
                </span>
              )}
              {activeInProgressRuns.length > 0 && (overdueCount > 0 || dueSoonCount > 0) && (
                <span>·</span>
              )}
              {overdueCount > 0 && (
                <span className="text-[#B5473A] dark:text-[#E57368] font-semibold">
                  {overdueCount} overdue
                </span>
              )}
              {overdueCount > 0 && dueSoonCount > 0 && <span>·</span>}
              {dueSoonCount > 0 && (
                <span className="text-[#C96F43] font-semibold">{dueSoonCount} due soon</span>
              )}
            </div>

            {!embedded && (
              <select
                aria-label="Filter checklists by fleet asset"
                value={assetFilter}
                onChange={(e) => setAssetFilter(e.target.value)}
                className="min-h-[44px] sm:min-h-[38px] px-3 rounded-lg border border-[#D4CEC2] dark:border-[#343A35] bg-[#F7F5F0] dark:bg-[#242825] text-xs font-medium text-[#1A1D1A] dark:text-[#F2EFE9] focus:outline-none focus:ring-2 focus:ring-[#C96F43]/40"
              >
                <option value="all">All Fleet ({vehicles.length})</option>
                <option value="vehicle">Motorized Vehicles</option>
                <option value="trailer">Trailers</option>
                {vehicles.length > 0 && (
                  <optgroup label="Specific Rig">
                    {vehicles.map((v) => (
                      <option key={v.id} value={v.id}>
                        {v.name} {v.vehicleType === 'trailer' ? '(Trailer)' : ''}
                      </option>
                    ))}
                  </optgroup>
                )}
              </select>
            )}
          </div>
        </div>

        {/* Empty State if no templates exist at all */}
        {checklistTemplates.length === 0 ? (
          <div className="rounded-xl border border-[#D4CEC2] dark:border-[#343A35] bg-[#F7F5F0] dark:bg-[#242825] p-6 sm:p-8 text-center space-y-4">
            <div className="w-11 h-11 rounded-xl bg-[#EBE7DF] dark:bg-[#1E211F] border border-[#D4CEC2] dark:border-[#343A35] mx-auto flex items-center justify-center">
              <ListChecks className="w-5 h-5 text-[#C96F43]" />
            </div>
            <div className="max-w-md mx-auto space-y-1.5">
              <h3 className="font-display text-base font-bold text-[#1A1D1A] dark:text-[#F2EFE9]">
                No inspection checklists yet
              </h3>
              <p className="text-xs leading-relaxed text-[#555B55] dark:text-[#9FA6A0]">
                Load RigStats&apos; starter templates (Escape Pre-Travel, Fall Winterization, Spring Sanitization, Periodic Propane/Furnace Inspection, plus tow-vehicle Pre-Trip, Battery, and Winter Prep) or build your own custom checklist.
              </p>
            </div>
            <div className="flex flex-wrap items-center justify-center gap-2.5 pt-1">
              <button
                type="button"
                onClick={() => void loadStarterChecklistPresets()}
                className="min-h-[44px] px-4 rounded-lg bg-[#C96F43] hover:bg-[#B05B32] text-white text-xs font-semibold inline-flex items-center gap-2 whitespace-nowrap transition-colors"
              >
                <Sparkles className="w-4 h-4" />
                Load Starter Checklists
              </button>
              <button
                type="button"
                onClick={() => setEditingTemplate('new')}
                className="min-h-[44px] px-4 rounded-lg border border-[#D4CEC2] dark:border-[#343A35] hover:bg-[#EBE7DF] dark:hover:bg-[#1E211F] text-xs font-semibold text-[#1A1D1A] dark:text-[#F2EFE9] inline-flex items-center gap-2 whitespace-nowrap transition-colors"
              >
                <Plus className="w-4 h-4" />
                Create Custom Template
              </button>
            </div>
          </div>
        ) : (
          <ChecklistHistoryList
            subTab={subTab}
            embedded={embedded}
            vehicleMap={vehicleMap}
            scopedVehicles={scopedVehicles}
            dueItems={dueItems}
            activeInProgressRuns={activeInProgressRuns}
            scopedTemplates={scopedTemplates}
            checklistRuns={checklistRuns}
            filteredHistoryRuns={filteredHistoryRuns}
            historyStatusFilter={historyStatusFilter}
            onChangeHistoryStatusFilter={setHistoryStatusFilter}
            onChangeSubTab={setSubTab}
            onOpenRun={setActiveRunId}
            onStartOrResumeRun={startOrResumeRun}
            onLaunchTemplate={handleLaunchTemplate}
            onEditTemplate={(tpl) => setEditingTemplate(tpl)}
            confirmDeleteTemplateId={confirmDeleteTemplateId}
            onSetConfirmDeleteTemplateId={setConfirmDeleteTemplateId}
            onRemoveTemplate={removeChecklistTemplate}
            confirmDeleteRunId={confirmDeleteRunId}
            onSetConfirmDeleteRunId={setConfirmDeleteRunId}
            onRemoveRun={removeChecklistRun}
            onPrintRun={triggerPrintRun}
            startPickerTemplate={startPickerTemplate}
            onCloseStartPicker={() => setStartPickerTemplate(null)}
          />
        )}
      </div>

      {/* Interactive Inspection Runner Modal */}
      {activeRun && (
        <ChecklistRunner
          run={activeRun}
          vehicle={vehicleMap.get(activeRun.vehicleId) || null}
          template={templateMap.get(activeRun.templateId) || null}
          issueMap={issueMap}
          driverDisplayName={driverDisplayName}
          onClose={() => setActiveRunId(null)}
          onSave={editChecklistRun}
          onDelete={async (id) => {
            await removeChecklistRun(id);
            setActiveRunId(null);
          }}
          onPrint={() => triggerPrintRun(activeRun.id)}
          onCreateIssue={addVehicleIssue}
          onOpenIssues={onOpenIssues}
          pushToast={pushToast}
        />
      )}

      {/* Template Builder Modal */}
      {editingTemplate && (
        <ChecklistTemplateEditor
          initial={editingTemplate === 'new' ? null : editingTemplate}
          vehicles={vehicles}
          defaultVehicleId={embedded && initialVehicleId ? initialVehicleId : undefined}
          onClose={() => setEditingTemplate(null)}
          onSave={async (draft, existingId) => {
            if (existingId) {
              await editChecklistTemplate(existingId, draft);
            } else {
              await addChecklistTemplate(draft);
            }
            setEditingTemplate(null);
          }}
        />
      )}

      {/* Starter Presets Modal */}
      {showPresetsModal && (
        <StarterPresetsModal
          existingTemplates={checklistTemplates}
          onClose={() => setShowPresetsModal(false)}
          onAddPresets={async (keys) => {
            await loadStarterChecklistPresets(keys);
          }}
          onRefreshPreset={async (key) => {
            await refreshChecklistPreset(key);
          }}
        />
      )}

      {/* Dedicated Printable Inspection Report Sheet */}
      {printRun && (
        <PrintableInspectionSheet
          run={printRun}
          vehicle={vehicleMap.get(printRun.vehicleId) || null}
          template={templateMap.get(printRun.templateId) || null}
        />
      )}
    </div>
  );
};
