import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  CalendarClock,
  Check,
  CheckCircle2,
  ClipboardCheck,
  Edit3,
  Flag,
  Layers,
  ListChecks,
  MinusCircle,
  Play,
  Plus,
  Printer,
  RotateCcw,
  Save,
  Sparkles,
  Trash2,
  Wrench,
  X,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import {
  buildInitialResultsFromTemplate,
  calculateChecklistDueItems,
  CHECKLIST_STARTER_PRESETS,
  formatTemplateScheduleLabel,
  inferIssueCategoryForChecklistItem,
  parseChecklistItems,
  parseChecklistResults,
  serializeChecklistItems,
  serializeChecklistResults,
  summarizeRunResults,
  templateAppliesToVehicle,
} from '../data/checklists';
import {
  CHECKLIST_ASSET_SCOPE_LABELS,
  CHECKLIST_CATEGORIES,
  CHECKLIST_CATEGORY_LABELS,
  MONTH_NAMES_LONG,
  type ChecklistAssetScope,
  type ChecklistCategory,
  type ChecklistDueState,
  type ChecklistRun,
  type ChecklistRunItemResult,
  type ChecklistTemplate,
  type ChecklistTemplateItem,
  type Vehicle,
} from '../types';
import { getLatestOdometer } from '../utils/calculations';
import { IsoDateInput } from './IsoDateInput';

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

function makeTempId(): string {
  return `step-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
}

function dueStateMeta(state: ChecklistDueState, hasActiveRun: boolean): {
  label: string;
  textClass: string;
  Icon: React.ComponentType<{ className?: string }>;
} {
  if (hasActiveRun) {
    return {
      label: 'In Progress',
      textClass: 'text-[#C96F43]',
      Icon: Play,
    };
  }
  switch (state) {
    case 'overdue':
      return {
        label: 'Overdue',
        textClass: 'text-[#B5473A] dark:text-[#E57368]',
        Icon: AlertTriangle,
      };
    case 'due_soon':
      return {
        label: 'Due Soon',
        textClass: 'text-[#C96F43]',
        Icon: CalendarClock,
      };
    case 'ok':
      return {
        label: 'Up to Date',
        textClass: 'text-[#5C6B63] dark:text-[#87968D]',
        Icon: CheckCircle2,
      };
    default:
      return {
        label: 'On-Demand',
        textClass: 'text-[#555B55] dark:text-[#9FA6A0]',
        Icon: ClipboardCheck,
      };
  }
}

export const ChecklistsView: React.FC<ChecklistsViewProps> = ({
  embedded = false,
  initialVehicleId = null,
  initialRunId = null,
  initialTemplateId = null,
  navigationSeq = 0,
  onOpenIssues,
}) => {
  const {
    vehicles,
    expenses,
    tireEvents,
    vehicleIssues,
    checklistTemplates,
    checklistRuns,
    driverDisplayName,
    addChecklistTemplate,
    editChecklistTemplate,
    removeChecklistTemplate,
    loadStarterChecklistPresets,
    addChecklistRun,
    editChecklistRun,
    removeChecklistRun,
    addVehicleIssue,
    pushToast,
  } = useApp();

  const [subTab, setSubTab] = useState<SubTab>('schedule');
  const [assetFilter, setAssetFilter] = useState<AssetFilter>(
    embedded && initialVehicleId ? initialVehicleId : 'all'
  );
  const [historyStatusFilter, setHistoryStatusFilter] = useState<'all' | 'in_progress' | 'completed'>(
    'all'
  );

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
        tireEvents
      ),
    [checklistTemplates, checklistRuns, scopedVehicles, expenses, tireEvents]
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
      const isTrailer = vehicle.vehicleType === 'trailer';
      const latestOdo = isTrailer
        ? undefined
        : getLatestOdometer(expenses, vehicle.id, vehicle.initialOdometer, tireEvents);
      const initialResults = buildInitialResultsFromTemplate(template);
      const newRunId = await addChecklistRun({
        templateId: template.id,
        vehicleId: vehicle.id,
        title: template.title,
        status: 'in_progress',
        startedDate: todayIso(),
        ...(latestOdo !== undefined && latestOdo > 0 ? { odometer: latestOdo } : {}),
        resultsJson: serializeChecklistResults(initialResults),
        notes: '',
        completedBy: driverDisplayName || 'Driver',
      });
      setActiveRunId(newRunId);
      pushToast(`Started "${template.title}" for ${vehicle.name}.`, 'info');
    },
    [addChecklistRun, checklistRuns, driverDisplayName, expenses, pushToast, tireEvents]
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

  const handleLaunchTemplate = (template: ChecklistTemplate) => {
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
  };

  const triggerPrintRun = (runId: string) => {
    setPrintingRunId(runId);
    window.requestAnimationFrame(() => {
      window.requestAnimationFrame(() => {
        window.print();
      });
    });
  };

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
                Inspection Checklists & Seasonal Reports
              </h3>
            ) : (
              <h2 className="font-display text-lg font-bold text-[#1A1D1A] dark:text-[#F2EFE9]">
                Inspection Checklists & Seasonal Reports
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
              className="min-h-[40px] px-3.5 rounded-lg border border-[#D4CEC2] dark:border-[#343A35] bg-[#F7F5F0] dark:bg-[#242825] hover:bg-[#E3DED4] dark:hover:bg-[#1E211F] text-xs font-semibold text-[#1A1D1A] dark:text-[#F2EFE9] inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors"
            >
              <Sparkles className="w-3.5 h-3.5 text-[#C96F43]" />
              Starter Presets
            </button>
            <button
              type="button"
              onClick={() => setEditingTemplate('new')}
              className="min-h-[40px] px-3.5 rounded-lg bg-[#C96F43] hover:bg-[#B05B32] text-white text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors"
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
              className={`min-h-[40px] px-3.5 text-xs font-semibold whitespace-nowrap shrink-0 border-b-2 transition-colors ${
                subTab === 'schedule'
                  ? 'border-[#C96F43] text-[#1A1D1A] dark:text-[#F2EFE9]'
                  : 'border-transparent text-[#555B55] dark:text-[#9FA6A0] hover:text-[#1A1D1A] dark:hover:text-[#F2EFE9]'
              }`}
            >
              Due & Templates
              <span className="ml-1.5 font-mono tabular-nums text-[11px] text-[#555B55] dark:text-[#9FA6A0]">
                {scopedTemplates.length}
              </span>
            </button>
            <button
              type="button"
              onClick={() => setSubTab('history')}
              className={`min-h-[40px] px-3.5 text-xs font-semibold whitespace-nowrap shrink-0 border-b-2 transition-colors ${
                subTab === 'history'
                  ? 'border-[#C96F43] text-[#1A1D1A] dark:text-[#F2EFE9]'
                  : 'border-transparent text-[#555B55] dark:text-[#9FA6A0] hover:text-[#1A1D1A] dark:hover:text-[#F2EFE9]'
              }`}
            >
              Reports & History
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
                className="min-h-[38px] px-3 rounded-lg border border-[#D4CEC2] dark:border-[#343A35] bg-[#F7F5F0] dark:bg-[#242825] text-xs font-medium text-[#1A1D1A] dark:text-[#F2EFE9] focus:outline-none focus:ring-2 focus:ring-[#C96F43]/40"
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
                Load RigStats&apos; 5 starter templates (Fall Trailer Winterization, Spring Shakedown, Pre-Trip Walkaround, Battery Health Check, and Winter Vehicle Prep) or build your own custom checklist.
              </p>
            </div>
            <div className="flex flex-wrap items-center justify-center gap-2.5 pt-1">
              <button
                type="button"
                onClick={() => void loadStarterChecklistPresets()}
                className="min-h-[44px] px-4 rounded-lg bg-[#C96F43] hover:bg-[#B05B32] text-white text-xs font-semibold inline-flex items-center gap-2 whitespace-nowrap transition-colors"
              >
                <Sparkles className="w-4 h-4" />
                Load 5 Starter Checklists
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
        ) : subTab === 'schedule' ? (
          <div className="space-y-6">
            {/* Active In-Progress Runs */}
            {activeInProgressRuns.length > 0 && (
              <section className="rounded-xl border border-[#C96F43]/45 bg-[#F7F5F0] dark:bg-[#242825] overflow-hidden">
                <div className="px-4 py-3 border-b border-[#D4CEC2] dark:border-[#343A35] flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Play className="w-4 h-4 text-[#C96F43]" />
                    <h3 className="font-display text-sm font-bold text-[#1A1D1A] dark:text-[#F2EFE9]">
                      Active In-Progress Inspections
                    </h3>
                  </div>
                  <span className="font-mono tabular-nums text-[11px] font-semibold text-[#C96F43]">
                    {activeInProgressRuns.length} open
                  </span>
                </div>
                <div className="divide-y divide-[#D4CEC2] dark:divide-[#343A35]">
                  {activeInProgressRuns.map((run) => {
                    const veh = vehicleMap.get(run.vehicleId);
                    const stats = summarizeRunResults(parseChecklistResults(run.resultsJson));
                    const pct = stats.total > 0 ? Math.round((stats.checked / stats.total) * 100) : 0;
                    return (
                      <div
                        key={run.id}
                        className="px-4 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                      >
                        <div className="min-w-0 space-y-1.5 flex-1">
                          <div className="flex items-center gap-2 flex-wrap">
                            {veh && (
                              <span
                                className="w-2.5 h-2.5 rounded-full shrink-0"
                                style={{ backgroundColor: veh.color || '#87968D' }}
                              />
                            )}
                            <span className="font-display text-sm font-semibold text-[#1A1D1A] dark:text-[#F2EFE9] truncate">
                              {run.title}
                            </span>
                            {veh && (
                              <span className="text-xs text-[#555B55] dark:text-[#9FA6A0]">
                                · {veh.name}
                              </span>
                            )}
                          </div>
                          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] font-mono tabular-nums text-[#555B55] dark:text-[#9FA6A0]">
                            <span>Started {run.startedDate}</span>
                            <span>·</span>
                            <span>
                              {stats.checked}/{stats.total} checked ({pct}%)
                            </span>
                            {stats.flagged > 0 && (
                              <>
                                <span>·</span>
                                <span className="text-[#B5473A] dark:text-[#E57368] font-semibold">
                                  {stats.flagged} flagged
                                </span>
                              </>
                            )}
                            {run.odometer !== undefined && (
                              <>
                                <span>·</span>
                                <span>{run.odometer.toLocaleString()} km</span>
                              </>
                            )}
                          </div>
                          <div className="w-full max-w-sm h-1.5 rounded-full bg-[#E3DED4] dark:bg-[#1E211F] overflow-hidden">
                            <div
                              className="h-full bg-[#C96F43] transition-all"
                              style={{ width: `${pct}%` }}
                            />
                          </div>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <button
                            type="button"
                            onClick={() => setActiveRunId(run.id)}
                            className="min-h-[40px] px-3.5 rounded-lg bg-[#C96F43] hover:bg-[#B05B32] text-white text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap transition-colors"
                          >
                            <Play className="w-3.5 h-3.5" />
                            Resume Run
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </section>
            )}

            {/* Schedule Status Board by Rig & Template */}
            <section className="rounded-xl border border-[#D4CEC2] dark:border-[#343A35] bg-[#F7F5F0] dark:bg-[#242825] overflow-hidden">
              <div className="px-4 py-3 border-b border-[#D4CEC2] dark:border-[#343A35] flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <CalendarClock className="w-4 h-4 text-[#5C6B63] dark:text-[#87968D]" />
                  <h3 className="font-display text-sm font-bold text-[#1A1D1A] dark:text-[#F2EFE9]">
                    Seasonal & Recurring Schedule
                  </h3>
                </div>
                <span className="font-mono tabular-nums text-[11px] text-[#555B55] dark:text-[#9FA6A0]">
                  {dueItems.length} rig-checklist pairs
                </span>
              </div>

              {dueItems.length === 0 ? (
                <div className="p-6 text-center text-xs text-[#555B55] dark:text-[#9FA6A0]">
                  No checklists match the currently selected vehicle or trailer filter.
                </div>
              ) : (
                <div className="divide-y divide-[#D4CEC2] dark:divide-[#343A35]">
                  {dueItems.map((item) => {
                    const meta = dueStateMeta(item.dueState, Boolean(item.activeRun));
                    const StatusIcon = meta.Icon;
                    const stepCount = parseChecklistItems(item.template.itemsJson).length;
                    return (
                      <div
                        key={item.key}
                        className="px-4 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-[#EBE7DF]/50 dark:hover:bg-[#1E211F]/50 transition-colors"
                      >
                        <div className="min-w-0 space-y-1">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span
                              className="w-2.5 h-2.5 rounded-full shrink-0"
                              style={{ backgroundColor: item.vehicle.color || '#87968D' }}
                            />
                            <span className="font-display text-sm font-semibold text-[#1A1D1A] dark:text-[#F2EFE9]">
                              {item.template.title}
                            </span>
                            {!embedded && (
                              <span className="text-xs text-[#555B55] dark:text-[#9FA6A0]">
                                · {item.vehicle.name}
                              </span>
                            )}
                          </div>
                          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-[#555B55] dark:text-[#9FA6A0]">
                            <span className={`inline-flex items-center gap-1 font-semibold ${meta.textClass}`}>
                              <StatusIcon className="w-3.5 h-3.5 shrink-0" />
                              {meta.label}
                            </span>
                            <span>·</span>
                            <span className="font-mono tabular-nums">{item.reasonText}</span>
                            <span>·</span>
                            <span>{CHECKLIST_CATEGORY_LABELS[item.template.category]}</span>
                            <span>·</span>
                            <span className="font-mono tabular-nums">
                              {formatTemplateScheduleLabel(item.template)}
                            </span>
                            <span>·</span>
                            <span className="font-mono tabular-nums">{stepCount} steps</span>
                          </div>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          {item.lastCompletedRun && (
                            <button
                              type="button"
                              onClick={() => setActiveRunId(item.lastCompletedRun!.id)}
                              className="min-h-[38px] px-3 rounded-lg border border-[#D4CEC2] dark:border-[#343A35] hover:bg-[#E3DED4] dark:hover:bg-[#1E211F] text-xs font-semibold text-[#555B55] dark:text-[#9FA6A0] hover:text-[#1A1D1A] dark:hover:text-[#F2EFE9] whitespace-nowrap transition-colors"
                            >
                              Last Report
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => void startOrResumeRun(item.template, item.vehicle)}
                            className={`min-h-[38px] px-3.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap transition-colors ${
                              item.activeRun ||
                              item.dueState === 'overdue' ||
                              item.dueState === 'due_soon'
                                ? 'bg-[#C96F43] hover:bg-[#B05B32] text-white'
                                : 'border border-[#D4CEC2] dark:border-[#343A35] bg-[#EBE7DF]/60 dark:bg-[#1E211F] hover:bg-[#E3DED4] dark:hover:bg-[#2B302C] text-[#1A1D1A] dark:text-[#F2EFE9]'
                            }`}
                          >
                            <Play className="w-3.5 h-3.5" />
                            {item.activeRun ? 'Resume' : 'Start Run'}
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>

            {/* Checklist Templates Library */}
            <section className="rounded-xl border border-[#D4CEC2] dark:border-[#343A35] bg-[#F7F5F0] dark:bg-[#242825] overflow-hidden">
              <div className="px-4 py-3 border-b border-[#D4CEC2] dark:border-[#343A35] flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Layers className="w-4 h-4 text-[#5C6B63] dark:text-[#87968D]" />
                  <h3 className="font-display text-sm font-bold text-[#1A1D1A] dark:text-[#F2EFE9]">
                    Checklist Templates Library
                  </h3>
                </div>
                <span className="font-mono tabular-nums text-[11px] text-[#555B55] dark:text-[#9FA6A0]">
                  {scopedTemplates.length} templates
                </span>
              </div>

              <div className="divide-y divide-[#D4CEC2] dark:divide-[#343A35]">
                {scopedTemplates.map((tpl) => {
                  const stepCount = parseChecklistItems(tpl.itemsJson).length;
                  const pinnedRig = tpl.vehicleId ? vehicleMap.get(tpl.vehicleId) : null;
                  const runCount = checklistRuns.filter((r) => r.templateId === tpl.id).length;
                  return (
                    <div
                      key={tpl.id}
                      className="px-4 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                    >
                      <div className="min-w-0 space-y-1">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="font-display text-sm font-semibold text-[#1A1D1A] dark:text-[#F2EFE9]">
                            {tpl.title}
                          </span>
                          {tpl.isPreset && (
                            <span className="text-[11px] font-medium text-[#5C6B63] dark:text-[#87968D]">
                              · Preset
                            </span>
                          )}
                        </div>
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-[#555B55] dark:text-[#9FA6A0]">
                          <span>{CHECKLIST_CATEGORY_LABELS[tpl.category]}</span>
                          <span>·</span>
                          <span>
                            {pinnedRig
                              ? pinnedRig.name
                              : CHECKLIST_ASSET_SCOPE_LABELS[tpl.assetScope]}
                          </span>
                          <span>·</span>
                          <span className="font-mono tabular-nums">
                            {formatTemplateScheduleLabel(tpl)}
                          </span>
                          <span>·</span>
                          <span className="font-mono tabular-nums">{stepCount} steps</span>
                          <span>·</span>
                          <span className="font-mono tabular-nums">
                            {runCount} {runCount === 1 ? 'report' : 'reports'}
                          </span>
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        {confirmDeleteTemplateId === tpl.id ? (
                          <div className="flex items-center gap-1.5">
                            <span className="text-[11px] text-[#B5473A] dark:text-[#E57368] font-semibold">
                              Delete template &amp; runs?
                            </span>
                            <button
                              type="button"
                              onClick={() => {
                                void removeChecklistTemplate(tpl.id);
                                setConfirmDeleteTemplateId(null);
                              }}
                              className="min-h-[36px] px-2.5 rounded-lg bg-[#B5473A] text-white text-xs font-semibold whitespace-nowrap"
                            >
                              Delete
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteTemplateId(null)}
                              className="min-h-[36px] px-2.5 rounded-lg border border-[#D4CEC2] dark:border-[#343A35] text-xs font-semibold text-[#555B55] dark:text-[#9FA6A0] whitespace-nowrap"
                            >
                              Cancel
                            </button>
                          </div>
                        ) : (
                          <>
                            <button
                              type="button"
                              onClick={() => handleLaunchTemplate(tpl)}
                              className="min-h-[36px] px-3 rounded-lg border border-[#D4CEC2] dark:border-[#343A35] hover:bg-[#E3DED4] dark:hover:bg-[#1E211F] text-xs font-semibold text-[#1A1D1A] dark:text-[#F2EFE9] inline-flex items-center gap-1.5 whitespace-nowrap transition-colors"
                            >
                              <Play className="w-3.5 h-3.5 text-[#C96F43]" />
                              Run
                            </button>
                            <button
                              type="button"
                              onClick={() => setEditingTemplate(tpl)}
                              aria-label={`Edit ${tpl.title}`}
                              className="min-h-[36px] min-w-[36px] inline-flex items-center justify-center rounded-lg border border-[#D4CEC2] dark:border-[#343A35] hover:bg-[#E3DED4] dark:hover:bg-[#1E211F] text-[#555B55] dark:text-[#9FA6A0] hover:text-[#1A1D1A] dark:hover:text-[#F2EFE9] transition-colors"
                            >
                              <Edit3 className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteTemplateId(tpl.id)}
                              aria-label={`Delete ${tpl.title}`}
                              className="min-h-[36px] min-w-[36px] inline-flex items-center justify-center rounded-lg border border-[#D4CEC2] dark:border-[#343A35] hover:bg-[#B5473A]/10 text-[#555B55] dark:text-[#9FA6A0] hover:text-[#B5473A] transition-colors"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          </div>
        ) : (
          /* Reports & History Sub-View */
          <section className="rounded-xl border border-[#D4CEC2] dark:border-[#343A35] bg-[#F7F5F0] dark:bg-[#242825] overflow-hidden">
            <div className="px-4 py-3 border-b border-[#D4CEC2] dark:border-[#343A35] flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <ClipboardCheck className="w-4 h-4 text-[#5C6B63] dark:text-[#87968D]" />
                <h3 className="font-display text-sm font-bold text-[#1A1D1A] dark:text-[#F2EFE9]">
                  Inspection Reports &amp; Run History
                </h3>
              </div>
              <div className="flex items-center gap-1">
                {(['all', 'in_progress', 'completed'] as const).map((st) => (
                  <button
                    key={st}
                    type="button"
                    onClick={() => setHistoryStatusFilter(st)}
                    className={`min-h-[34px] px-2.5 rounded-md text-[11px] font-semibold whitespace-nowrap transition-colors ${
                      historyStatusFilter === st
                        ? 'bg-[#EBE7DF] dark:bg-[#181A18] text-[#1A1D1A] dark:text-[#F2EFE9]'
                        : 'text-[#555B55] dark:text-[#9FA6A0] hover:text-[#1A1D1A] dark:hover:text-[#F2EFE9]'
                    }`}
                  >
                    {st === 'all' ? 'All' : st === 'in_progress' ? 'In Progress' : 'Completed'}
                  </button>
                ))}
              </div>
            </div>

            {filteredHistoryRuns.length === 0 ? (
              <div className="p-8 text-center space-y-2">
                <p className="text-xs text-[#555B55] dark:text-[#9FA6A0]">
                  No inspection reports recorded for this filter yet.
                </p>
                <button
                  type="button"
                  onClick={() => setSubTab('schedule')}
                  className="min-h-[38px] px-3.5 rounded-lg bg-[#C96F43] hover:bg-[#B05B32] text-white text-xs font-semibold whitespace-nowrap"
                >
                  Browse Templates to Start a Run
                </button>
              </div>
            ) : (
              <div className="divide-y divide-[#D4CEC2] dark:divide-[#343A35]">
                {filteredHistoryRuns.map((run) => {
                  const veh = vehicleMap.get(run.vehicleId);
                  const stats = summarizeRunResults(parseChecklistResults(run.resultsJson));
                  const isDone = run.status === 'completed';
                  return (
                    <div
                      key={run.id}
                      className="px-4 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-[#EBE7DF]/45 dark:hover:bg-[#1E211F]/45 transition-colors"
                    >
                      <div className="min-w-0 space-y-1">
                        <div className="flex items-center gap-2 flex-wrap">
                          {veh && (
                            <span
                              className="w-2.5 h-2.5 rounded-full shrink-0"
                              style={{ backgroundColor: veh.color || '#87968D' }}
                            />
                          )}
                          <span className="font-display text-sm font-semibold text-[#1A1D1A] dark:text-[#F2EFE9]">
                            {run.title}
                          </span>
                          {veh && !embedded && (
                            <span className="text-xs text-[#555B55] dark:text-[#9FA6A0]">
                              · {veh.name}
                            </span>
                          )}
                        </div>
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] font-mono tabular-nums text-[#555B55] dark:text-[#9FA6A0]">
                          <span
                            className={`font-semibold ${
                              isDone
                                ? 'text-[#5C6B63] dark:text-[#87968D]'
                                : 'text-[#C96F43]'
                            }`}
                          >
                            {isDone ? `Completed ${run.completedDate || run.startedDate}` : `In Progress (started ${run.startedDate})`}
                          </span>
                          <span>·</span>
                          <span>{stats.pass} pass</span>
                          <span>·</span>
                          <span
                            className={
                              stats.flagged > 0
                                ? 'text-[#B5473A] dark:text-[#E57368] font-semibold'
                                : ''
                            }
                          >
                            {stats.flagged} flagged
                          </span>
                          {stats.na > 0 && (
                            <>
                              <span>·</span>
                              <span>{stats.na} N/A</span>
                            </>
                          )}
                          {run.odometer !== undefined && (
                            <>
                              <span>·</span>
                              <span>{run.odometer.toLocaleString()} km</span>
                            </>
                          )}
                          <span>·</span>
                          <span className="font-sans">{run.completedBy || 'Driver'}</span>
                        </div>
                        {run.notes && (
                          <p className="text-xs text-[#555B55] dark:text-[#9FA6A0] line-clamp-1">
                            {run.notes}
                          </p>
                        )}
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        {confirmDeleteRunId === run.id ? (
                          <div className="flex items-center gap-1.5">
                            <span className="text-[11px] text-[#B5473A] dark:text-[#E57368] font-semibold">
                              Delete report?
                            </span>
                            <button
                              type="button"
                              onClick={() => {
                                void removeChecklistRun(run.id);
                                setConfirmDeleteRunId(null);
                              }}
                              className="min-h-[36px] px-2.5 rounded-lg bg-[#B5473A] text-white text-xs font-semibold whitespace-nowrap"
                            >
                              Delete
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteRunId(null)}
                              className="min-h-[36px] px-2.5 rounded-lg border border-[#D4CEC2] dark:border-[#343A35] text-xs font-semibold text-[#555B55] dark:text-[#9FA6A0] whitespace-nowrap"
                            >
                              Cancel
                            </button>
                          </div>
                        ) : (
                          <>
                            <button
                              type="button"
                              onClick={() => setActiveRunId(run.id)}
                              className="min-h-[36px] px-3 rounded-lg border border-[#D4CEC2] dark:border-[#343A35] hover:bg-[#E3DED4] dark:hover:bg-[#1E211F] text-xs font-semibold text-[#1A1D1A] dark:text-[#F2EFE9] whitespace-nowrap transition-colors"
                            >
                              {isDone ? 'Open Report' : 'Resume'}
                            </button>
                            <button
                              type="button"
                              onClick={() => triggerPrintRun(run.id)}
                              aria-label={`Print ${run.title}`}
                              className="min-h-[36px] min-w-[36px] inline-flex items-center justify-center rounded-lg border border-[#D4CEC2] dark:border-[#343A35] hover:bg-[#E3DED4] dark:hover:bg-[#1E211F] text-[#555B55] dark:text-[#9FA6A0] hover:text-[#1A1D1A] dark:hover:text-[#F2EFE9] transition-colors"
                            >
                              <Printer className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteRunId(run.id)}
                              aria-label={`Delete ${run.title}`}
                              className="min-h-[36px] min-w-[36px] inline-flex items-center justify-center rounded-lg border border-[#D4CEC2] dark:border-[#343A35] hover:bg-[#B5473A]/10 text-[#555B55] dark:text-[#9FA6A0] hover:text-[#B5473A] transition-colors"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        )}
      </div>

      {/* Interactive Inspection Runner Modal */}
      {activeRun && (
        <InspectionRunnerModal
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
        <TemplateBuilderModal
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
        />
      )}

      {/* Start Run Rig Picker Modal */}
      {startPickerTemplate && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="pick-rig-title"
          className="print:hidden fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#181A18]/65 backdrop-blur-xs"
        >
          <div className="w-full max-w-md rounded-xl border border-[#D4CEC2] dark:border-[#343A35] bg-[#F7F5F0] dark:bg-[#242825] shadow-xl overflow-hidden">
            <div className="px-5 py-4 border-b border-[#D4CEC2] dark:border-[#343A35] flex items-center justify-between gap-2">
              <div className="min-w-0">
                <h3
                  id="pick-rig-title"
                  className="font-display text-base font-bold text-[#1A1D1A] dark:text-[#F2EFE9] truncate"
                >
                  Select Rig for Inspection
                </h3>
                <p className="text-xs text-[#555B55] dark:text-[#9FA6A0] truncate">
                  {startPickerTemplate.title}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setStartPickerTemplate(null)}
                aria-label="Close"
                className="min-h-[36px] min-w-[36px] inline-flex items-center justify-center rounded-lg text-[#555B55] hover:text-[#1A1D1A] dark:text-[#9FA6A0] dark:hover:text-[#F2EFE9]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-4 divide-y divide-[#D4CEC2] dark:divide-[#343A35] max-h-80 overflow-y-auto">
              {scopedVehicles
                .filter((v) => templateAppliesToVehicle(startPickerTemplate, v))
                .map((veh) => {
                  const hasOpen = checklistRuns.some(
                    (r) =>
                      r.templateId === startPickerTemplate.id &&
                      r.vehicleId === veh.id &&
                      r.status === 'in_progress'
                  );
                  return (
                    <button
                      key={veh.id}
                      type="button"
                      onClick={() => {
                        const tpl = startPickerTemplate;
                        setStartPickerTemplate(null);
                        void startOrResumeRun(tpl, veh);
                      }}
                      className="w-full py-3 px-2 flex items-center justify-between gap-3 text-left hover:bg-[#EBE7DF] dark:hover:bg-[#1E211F] rounded-lg transition-colors"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <span
                          className="w-3 h-3 rounded-full shrink-0"
                          style={{ backgroundColor: veh.color || '#87968D' }}
                        />
                        <div className="min-w-0">
                          <div className="font-display text-sm font-semibold text-[#1A1D1A] dark:text-[#F2EFE9] truncate">
                            {veh.name}
                          </div>
                          <div className="text-[11px] text-[#555B55] dark:text-[#9FA6A0]">
                            {veh.vehicleType === 'trailer' ? 'Trailer' : 'Motorized Vehicle'}
                            {veh.licensePlate ? ` · ${veh.licensePlate}` : ''}
                          </div>
                        </div>
                      </div>
                      <span className="text-xs font-semibold text-[#C96F43] whitespace-nowrap shrink-0">
                        {hasOpen ? 'Resume' : 'Start Run'}
                      </span>
                    </button>
                  );
                })}
            </div>
          </div>
        </div>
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

/* -------------------------------------------------------------------------- */
/* Interactive Inspection Runner Modal                                        */
/* -------------------------------------------------------------------------- */

interface InspectionRunnerModalProps {
  run: ChecklistRun;
  vehicle: Vehicle | null;
  template: ChecklistTemplate | null;
  issueMap: Map<string, { id: string; title: string; status: string }>;
  driverDisplayName: string;
  onClose: () => void;
  onSave: (runId: string, patch: Partial<ChecklistRun>) => Promise<void>;
  onDelete: (runId: string) => Promise<void>;
  onPrint: () => void;
  onCreateIssue: ReturnType<typeof useApp>['addVehicleIssue'];
  onOpenIssues?: (vehicleId?: string) => void;
  pushToast: ReturnType<typeof useApp>['pushToast'];
}

const InspectionRunnerModal: React.FC<InspectionRunnerModalProps> = ({
  run,
  vehicle,
  template,
  issueMap,
  driverDisplayName,
  onClose,
  onSave,
  onDelete,
  onPrint,
  onCreateIssue,
  onOpenIssues,
  pushToast,
}) => {
  const [results, setResults] = useState<ChecklistRunItemResult[]>(() =>
    parseChecklistResults(run.resultsJson)
  );
  const [startedDate, setStartedDate] = useState<string>(run.startedDate);
  const [completedDate, setCompletedDate] = useState<string>(run.completedDate || todayIso());
  const [odometerInput, setOdometerInput] = useState<string>(
    run.odometer !== undefined ? String(run.odometer) : ''
  );
  const [completedBy, setCompletedBy] = useState<string>(
    run.completedBy || driverDisplayName || 'Driver'
  );
  const [notes, setNotes] = useState<string>(run.notes || '');
  const [expandedNoteIds, setExpandedNoteIds] = useState<Set<string>>(() => {
    const initial = new Set<string>();
    for (const r of parseChecklistResults(run.resultsJson)) {
      if (r.notes || r.status === 'flagged') initial.add(r.itemId);
    }
    return initial;
  });
  const [dirty, setDirty] = useState<boolean>(false);
  const [saving, setSaving] = useState<boolean>(false);
  const [creatingIssueItemId, setCreatingIssueItemId] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<boolean>(false);

  // Sync if run ID switches
  useEffect(() => {
    const parsed = parseChecklistResults(run.resultsJson);
    setResults(parsed);
    setStartedDate(run.startedDate);
    setCompletedDate(run.completedDate || todayIso());
    setOdometerInput(run.odometer !== undefined ? String(run.odometer) : '');
    setCompletedBy(run.completedBy || driverDisplayName || 'Driver');
    setNotes(run.notes || '');
    setDirty(false);
  }, [run.id]);

  const stats = useMemo(() => summarizeRunResults(results), [results]);
  const pct = stats.total > 0 ? Math.round((stats.checked / stats.total) * 100) : 0;
  const isTrailer = vehicle?.vehicleType === 'trailer';
  const isCompleted = run.status === 'completed';

  const groupedSections = useMemo(() => {
    const order: string[] = [];
    const buckets = new Map<string, ChecklistRunItemResult[]>();
    for (const item of results) {
      const sec = item.section || 'Inspection Steps';
      if (!buckets.has(sec)) {
        buckets.set(sec, []);
        order.push(sec);
      }
      buckets.get(sec)!.push(item);
    }
    return order.map((section) => ({ section, items: buckets.get(section)! }));
  }, [results]);

  const buildPatch = useCallback(
    (
      overrideResults?: ChecklistRunItemResult[],
      overrideStatus?: ChecklistRun['status'],
      overrideCompletedDate?: string
    ): Partial<ChecklistRun> => {
      const parsedOdo = odometerInput.trim() ? Number(odometerInput.trim()) : undefined;
      return {
        startedDate,
        status: overrideStatus ?? run.status,
        completedDate:
          overrideStatus === 'completed'
            ? overrideCompletedDate || completedDate || todayIso()
            : overrideStatus === 'in_progress'
            ? undefined
            : run.status === 'completed'
            ? completedDate || run.completedDate
            : undefined,
        odometer:
          !isTrailer && parsedOdo !== undefined && Number.isFinite(parsedOdo) && parsedOdo >= 0
            ? Math.round(parsedOdo)
            : undefined,
        completedBy: completedBy.trim() || 'Driver',
        notes,
        resultsJson: serializeChecklistResults(overrideResults ?? results),
      };
    },
    [completedBy, completedDate, isTrailer, notes, odometerInput, results, run.completedDate, run.status, startedDate]
  );

  const persistNow = useCallback(
    async (
      overrideResults?: ChecklistRunItemResult[],
      overrideStatus?: ChecklistRun['status'],
      toastText?: string
    ) => {
      setSaving(true);
      try {
        await onSave(run.id, buildPatch(overrideResults, overrideStatus));
        setDirty(false);
        if (toastText) pushToast(toastText);
      } finally {
        setSaving(false);
      }
    },
    [buildPatch, onSave, pushToast, run.id]
  );

  const handleSetStatus = (itemId: string, nextStatus: 'pass' | 'flagged' | 'na') => {
    const nextResults = results.map((item) => {
      if (item.itemId !== itemId) return item;
      const toggledStatus: ChecklistRunItemResult['status'] =
        item.status === nextStatus ? 'pending' : nextStatus;
      return { ...item, status: toggledStatus };
    });
    setResults(nextResults);
    if (nextStatus === 'flagged') {
      setExpandedNoteIds((prev) => new Set(prev).add(itemId));
    }
    void persistNow(nextResults);
  };

  const handleUpdateField = (itemId: string, field: 'reading' | 'notes', value: string) => {
    setResults((prev) =>
      prev.map((item) => (item.itemId === itemId ? { ...item, [field]: value } : item))
    );
    setDirty(true);
  };

  const handleCreateIssueFromItem = async (item: ChecklistRunItemResult) => {
    if (!vehicle) return;
    setCreatingIssueItemId(item.itemId);
    try {
      const readingText = item.reading?.trim()
        ? `${item.readingLabel || 'Reading'}: ${item.reading.trim()}${item.readingUnit ? ` ${item.readingUnit}` : ''}`
        : '';
      const symptomParts = [
        item.section ? `Checklist section: ${item.section}` : '',
        readingText,
        item.notes?.trim() ? `Inspector note: ${item.notes.trim()}` : '',
      ].filter(Boolean);

      const parsedOdo = odometerInput.trim() ? Number(odometerInput.trim()) : undefined;
      const newIssueId = await onCreateIssue({
        vehicleId: vehicle.id,
        title: `${item.label.slice(0, 96)}`,
        category: inferIssueCategoryForChecklistItem(template?.category || 'seasonal', item),
        severity: 'medium',
        status: 'open',
        reportedDate: isCompleted ? completedDate || startedDate : startedDate,
        ...(!isTrailer && parsedOdo !== undefined && Number.isFinite(parsedOdo) && parsedOdo > 0
          ? { reportedOdometer: Math.round(parsedOdo) }
          : {}),
        symptoms:
          symptomParts.join('\n') ||
          `Flagged during "${run.title}" inspection checklist.`,
        troubleshootingNotes: `Logged from inspection checklist "${run.title}" (${startedDate}).`,
        reportedBy: completedBy.trim() || driverDisplayName || 'Driver',
      });

      const nextResults = results.map((r) =>
        r.itemId === item.itemId ? { ...r, linkedIssueId: newIssueId } : r
      );
      setResults(nextResults);
      await persistNow(nextResults);
    } finally {
      setCreatingIssueItemId(null);
    }
  };

  const handleMarkAllRemainingPass = () => {
    const nextResults = results.map((r) =>
      r.status === 'pending' ? { ...r, status: 'pass' as const } : r
    );
    setResults(nextResults);
    void persistNow(nextResults, undefined, 'Marked remaining items as Pass.');
  };

  const handleCompleteReport = async () => {
    const doneDate = completedDate || todayIso();
    setCompletedDate(doneDate);
    await persistNow(results, 'completed', 'Inspection report marked completed.');
  };

  const handleReopenReport = async () => {
    await persistNow(results, 'in_progress', 'Inspection report reopened for edits.');
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="runner-modal-title"
      className="print:hidden fixed inset-0 z-50 flex items-end sm:items-center justify-center sm:p-4 bg-[#181A18]/65 backdrop-blur-xs"
    >
      <div className="w-full max-w-4xl h-[92vh] sm:h-auto sm:max-h-[90vh] flex flex-col rounded-t-2xl sm:rounded-xl border border-[#D4CEC2] dark:border-[#343A35] bg-[#EBE7DF] dark:bg-[#181A18] shadow-2xl overflow-hidden">
        {/* Runner Header */}
        <div className="px-4 sm:px-5 py-3.5 bg-[#F7F5F0] dark:bg-[#242825] border-b border-[#D4CEC2] dark:border-[#343A35] flex items-start justify-between gap-3 shrink-0">
          <div className="min-w-0 space-y-1">
            <div className="flex items-center gap-2 flex-wrap">
              {vehicle && (
                <span
                  className="w-2.5 h-2.5 rounded-full shrink-0"
                  style={{ backgroundColor: vehicle.color || '#87968D' }}
                />
              )}
              <h2
                id="runner-modal-title"
                className="font-display text-base sm:text-lg font-bold text-[#1A1D1A] dark:text-[#F2EFE9] truncate"
              >
                {run.title}
              </h2>
            </div>
            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] font-mono tabular-nums text-[#555B55] dark:text-[#9FA6A0]">
              <span>{vehicle?.name || 'Unknown Rig'}</span>
              <span>·</span>
              <span
                className={`font-semibold ${
                  isCompleted ? 'text-[#5C6B63] dark:text-[#87968D]' : 'text-[#C96F43]'
                }`}
              >
                {isCompleted ? 'Completed' : 'In Progress'}
              </span>
              <span>·</span>
              <span>
                {stats.checked}/{stats.total} checked ({pct}%)
              </span>
              <span>·</span>
              <span>{stats.pass} pass</span>
              {stats.flagged > 0 && (
                <>
                  <span>·</span>
                  <span className="text-[#B5473A] dark:text-[#E57368] font-semibold">
                    {stats.flagged} flagged
                  </span>
                </>
              )}
              {stats.na > 0 && (
                <>
                  <span>·</span>
                  <span>{stats.na} N/A</span>
                </>
              )}
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={onPrint}
              className="min-h-[38px] px-3 rounded-lg border border-[#D4CEC2] dark:border-[#343A35] hover:bg-[#EBE7DF] dark:hover:bg-[#1E211F] text-xs font-semibold text-[#1A1D1A] dark:text-[#F2EFE9] inline-flex items-center gap-1.5 whitespace-nowrap transition-colors"
            >
              <Printer className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Print Report</span>
            </button>
            <button
              type="button"
              onClick={async () => {
                if (dirty) await persistNow();
                onClose();
              }}
              aria-label="Close inspection runner"
              className="min-h-[38px] min-w-[38px] inline-flex items-center justify-center rounded-lg border border-[#D4CEC2] dark:border-[#343A35] hover:bg-[#EBE7DF] dark:hover:bg-[#1E211F] text-[#555B55] dark:text-[#9FA6A0]"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Progress Bar */}
        <div className="h-1.5 bg-[#E3DED4] dark:bg-[#1E211F] shrink-0">
          <div
            className="h-full transition-all"
            style={{
              width: `${pct}%`,
              backgroundColor: stats.flagged > 0 ? '#C96F43' : '#5C6B63',
            }}
          />
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-5">
          {/* Metadata Strip */}
          <div className="rounded-xl border border-[#D4CEC2] dark:border-[#343A35] bg-[#F7F5F0] dark:bg-[#242825] p-3.5 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <div>
              <label className="block text-[11px] font-semibold text-[#555B55] dark:text-[#9FA6A0] mb-1">
                {isCompleted ? 'Completed Date' : 'Inspection Date'}
              </label>
              <IsoDateInput
                value={isCompleted ? completedDate : startedDate}
                onChange={(val) => {
                  if (isCompleted) setCompletedDate(val);
                  else setStartedDate(val);
                  setDirty(true);
                }}
              />
            </div>

            {!isTrailer && (
              <div>
                <label className="block text-[11px] font-semibold text-[#555B55] dark:text-[#9FA6A0] mb-1">
                  Odometer (km)
                </label>
                <input
                  type="number"
                  inputMode="numeric"
                  min={0}
                  value={odometerInput}
                  onChange={(e) => {
                    setOdometerInput(e.target.value);
                    setDirty(true);
                  }}
                  onBlur={() => {
                    if (dirty) void persistNow();
                  }}
                  placeholder="Optional"
                  className="w-full min-h-[40px] px-3 rounded-lg border border-[#D4CEC2] dark:border-[#343A35] bg-[#EBE7DF]/50 dark:bg-[#181A18] text-xs font-mono tabular-nums text-[#1A1D1A] dark:text-[#F2EFE9] focus:outline-none focus:ring-2 focus:ring-[#C96F43]/40"
                />
              </div>
            )}

            <div>
              <label className="block text-[11px] font-semibold text-[#555B55] dark:text-[#9FA6A0] mb-1">
                Inspector
              </label>
              <input
                type="text"
                value={completedBy}
                onChange={(e) => {
                  setCompletedBy(e.target.value);
                  setDirty(true);
                }}
                onBlur={() => {
                  if (dirty) void persistNow();
                }}
                placeholder="Driver"
                className="w-full min-h-[40px] px-3 rounded-lg border border-[#D4CEC2] dark:border-[#343A35] bg-[#EBE7DF]/50 dark:bg-[#181A18] text-xs text-[#1A1D1A] dark:text-[#F2EFE9] focus:outline-none focus:ring-2 focus:ring-[#C96F43]/40"
              />
            </div>

            <div className="flex items-end">
              {stats.pending > 0 && !isCompleted ? (
                <button
                  type="button"
                  onClick={handleMarkAllRemainingPass}
                  className="w-full min-h-[40px] px-3 rounded-lg border border-[#D4CEC2] dark:border-[#343A35] hover:bg-[#EBE7DF] dark:hover:bg-[#1E211F] text-xs font-semibold text-[#5C6B63] dark:text-[#87968D] inline-flex items-center justify-center gap-1.5 whitespace-nowrap transition-colors"
                >
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  Pass Remaining ({stats.pending})
                </button>
              ) : (
                <div className="w-full min-h-[40px] px-3 rounded-lg bg-[#EBE7DF]/60 dark:bg-[#181A18] flex items-center justify-between text-[11px] font-mono tabular-nums text-[#555B55] dark:text-[#9FA6A0]">
                  <span>{saving ? 'Saving…' : dirty ? 'Unsaved' : 'Saved'}</span>
                  <span>
                    {stats.checked}/{stats.total}
                  </span>
                </div>
              )}
            </div>
          </div>

          {/* Checklist Sections & Steps */}
          {groupedSections.map(({ section, items }) => (
            <section
              key={section}
              className="rounded-xl border border-[#D4CEC2] dark:border-[#343A35] bg-[#F7F5F0] dark:bg-[#242825] overflow-hidden"
            >
              <div className="px-4 py-2.5 bg-[#E3DED4]/60 dark:bg-[#1E211F] border-b border-[#D4CEC2] dark:border-[#343A35] flex items-center justify-between">
                <h3 className="font-display text-xs font-bold uppercase tracking-wider text-[#555B55] dark:text-[#9FA6A0]">
                  {section}
                </h3>
                <span className="font-mono tabular-nums text-[11px] text-[#555B55] dark:text-[#9FA6A0]">
                  {items.filter((i) => i.status !== 'pending').length}/{items.length}
                </span>
              </div>

              <div className="divide-y divide-[#D4CEC2] dark:divide-[#343A35]">
                {items.map((item) => {
                  const showNoteInput =
                    expandedNoteIds.has(item.itemId) || Boolean(item.notes) || item.status === 'flagged';
                  const linkedIssue = item.linkedIssueId ? issueMap.get(item.linkedIssueId) : null;

                  return (
                    <div
                      key={item.itemId}
                      className={`p-3.5 sm:p-4 space-y-2.5 transition-colors ${
                        item.status === 'flagged'
                          ? 'bg-[#B5473A]/[0.05] dark:bg-[#B5473A]/[0.10]'
                          : ''
                      }`}
                    >
                      <div className="flex flex-col md:flex-row md:items-start justify-between gap-3">
                        <div className="min-w-0 flex-1 space-y-1">
                          <div
                            className={`text-sm font-medium leading-snug ${
                              item.status === 'na'
                                ? 'line-through text-[#555B55] dark:text-[#9FA6A0]'
                                : 'text-[#1A1D1A] dark:text-[#F2EFE9]'
                            }`}
                          >
                            {item.label}
                          </div>
                          {item.guidance && (
                            <p className="text-[11px] leading-relaxed text-[#555B55] dark:text-[#9FA6A0]">
                              {item.guidance}
                            </p>
                          )}
                        </div>

                        {/* Pass / Flagged / N/A Controls */}
                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={() => handleSetStatus(item.itemId, 'pass')}
                            aria-pressed={item.status === 'pass'}
                            className={`min-h-[40px] px-3 rounded-lg border text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap transition-colors ${
                              item.status === 'pass'
                                ? 'bg-[#5C6B63] border-[#5C6B63] text-white'
                                : 'border-[#D4CEC2] dark:border-[#343A35] text-[#555B55] dark:text-[#9FA6A0] hover:bg-[#EBE7DF] dark:hover:bg-[#1E211F]'
                            }`}
                          >
                            <Check className="w-3.5 h-3.5" />
                            Pass
                          </button>
                          <button
                            type="button"
                            onClick={() => handleSetStatus(item.itemId, 'flagged')}
                            aria-pressed={item.status === 'flagged'}
                            className={`min-h-[40px] px-3 rounded-lg border text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap transition-colors ${
                              item.status === 'flagged'
                                ? 'bg-[#B5473A] border-[#B5473A] text-white'
                                : 'border-[#D4CEC2] dark:border-[#343A35] text-[#555B55] dark:text-[#9FA6A0] hover:bg-[#EBE7DF] dark:hover:bg-[#1E211F]'
                            }`}
                          >
                            <Flag className="w-3.5 h-3.5" />
                            Flagged
                          </button>
                          <button
                            type="button"
                            onClick={() => handleSetStatus(item.itemId, 'na')}
                            aria-pressed={item.status === 'na'}
                            className={`min-h-[40px] px-3 rounded-lg border text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap transition-colors ${
                              item.status === 'na'
                                ? 'bg-[#555B55] border-[#555B55] text-white'
                                : 'border-[#D4CEC2] dark:border-[#343A35] text-[#555B55] dark:text-[#9FA6A0] hover:bg-[#EBE7DF] dark:hover:bg-[#1E211F]'
                            }`}
                          >
                            <MinusCircle className="w-3.5 h-3.5" />
                            N/A
                          </button>
                        </div>
                      </div>

                      {/* Optional Reading & Notes Row */}
                      <div className="flex flex-col sm:flex-row sm:items-center gap-2.5">
                        {item.readingLabel && (
                          <div className="flex items-center gap-1.5 sm:w-52 shrink-0">
                            <span className="text-[11px] font-medium text-[#555B55] dark:text-[#9FA6A0] whitespace-nowrap">
                              {item.readingLabel}:
                            </span>
                            <div className="relative flex-1">
                              <input
                                type="text"
                                value={item.reading || ''}
                                onChange={(e) =>
                                  handleUpdateField(item.itemId, 'reading', e.target.value)
                                }
                                onBlur={() => {
                                  if (dirty) void persistNow();
                                }}
                                placeholder="—"
                                className="w-full min-h-[36px] px-2.5 pr-10 rounded-lg border border-[#D4CEC2] dark:border-[#343A35] bg-[#EBE7DF]/50 dark:bg-[#181A18] text-xs font-mono tabular-nums text-[#1A1D1A] dark:text-[#F2EFE9] focus:outline-none focus:ring-2 focus:ring-[#C96F43]/40"
                              />
                              {item.readingUnit && (
                                <span className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[10px] font-mono text-[#555B55] dark:text-[#9FA6A0] pointer-events-none">
                                  {item.readingUnit}
                                </span>
                              )}
                            </div>
                          </div>
                        )}

                        {showNoteInput ? (
                          <input
                            type="text"
                            value={item.notes || ''}
                            onChange={(e) =>
                              handleUpdateField(item.itemId, 'notes', e.target.value)
                            }
                            onBlur={() => {
                              if (dirty) void persistNow();
                            }}
                            placeholder="Add inspection observation or torque/voltage note…"
                            className="flex-1 min-h-[36px] px-2.5 rounded-lg border border-[#D4CEC2] dark:border-[#343A35] bg-[#EBE7DF]/50 dark:bg-[#181A18] text-xs text-[#1A1D1A] dark:text-[#F2EFE9] focus:outline-none focus:ring-2 focus:ring-[#C96F43]/40"
                          />
                        ) : (
                          <button
                            type="button"
                            onClick={() =>
                              setExpandedNoteIds((prev) => new Set(prev).add(item.itemId))
                            }
                            className="text-[11px] font-medium text-[#555B55] dark:text-[#9FA6A0] hover:text-[#1A1D1A] dark:hover:text-[#F2EFE9] self-start"
                          >
                            + Add note
                          </button>
                        )}
                      </div>

                      {/* One-click Create Issue integration for Flagged items */}
                      {item.status === 'flagged' && (
                        <div className="pt-1 flex flex-wrap items-center justify-between gap-2 text-xs">
                          {item.linkedIssueId ? (
                            <div className="flex items-center gap-2 text-[#5C6B63] dark:text-[#87968D] font-semibold">
                              <Wrench className="w-3.5 h-3.5 shrink-0" />
                              <span>
                                Issue Logged{linkedIssue ? ` · ${linkedIssue.status}` : ''}
                              </span>
                              {onOpenIssues && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    onClose();
                                    onOpenIssues(run.vehicleId);
                                  }}
                                  className="text-[#C96F43] hover:underline ml-1"
                                >
                                  View in Issues
                                </button>
                              )}
                            </div>
                          ) : (
                            <button
                              type="button"
                              disabled={creatingIssueItemId === item.itemId || !vehicle}
                              onClick={() => void handleCreateIssueFromItem(item)}
                              className="min-h-[36px] px-3 rounded-lg bg-[#C96F43]/15 hover:bg-[#C96F43]/25 text-[#C96F43] text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap disabled:opacity-50 transition-colors"
                            >
                              <Wrench className="w-3.5 h-3.5" />
                              {creatingIssueItemId === item.itemId
                                ? 'Creating Issue…'
                                : 'Create Issue from Flagged Item'}
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </section>
          ))}

          {/* Overall Inspection Notes */}
          <div className="rounded-xl border border-[#D4CEC2] dark:border-[#343A35] bg-[#F7F5F0] dark:bg-[#242825] p-4 space-y-2">
            <label
              htmlFor="run-general-notes"
              className="block text-xs font-semibold text-[#1A1D1A] dark:text-[#F2EFE9]"
            >
              Overall Inspection Summary &amp; Storage Notes
            </label>
            <textarea
              id="run-general-notes"
              rows={3}
              value={notes}
              onChange={(e) => {
                setNotes(e.target.value);
                setDirty(true);
              }}
              onBlur={() => {
                if (dirty) void persistNow();
              }}
              placeholder="Parts to order, storage location, follow-up reminders before next season…"
              className="w-full px-3 py-2 rounded-lg border border-[#D4CEC2] dark:border-[#343A35] bg-[#EBE7DF]/50 dark:bg-[#181A18] text-xs text-[#1A1D1A] dark:text-[#F2EFE9] focus:outline-none focus:ring-2 focus:ring-[#C96F43]/40"
            />
          </div>
        </div>

        {/* Sticky Footer Actions */}
        <div className="px-4 sm:px-5 py-3 bg-[#F7F5F0] dark:bg-[#242825] border-t border-[#D4CEC2] dark:border-[#343A35] flex flex-wrap items-center justify-between gap-2.5 shrink-0">
          <div>
            {confirmDelete ? (
              <div className="flex items-center gap-2">
                <span className="text-xs font-semibold text-[#B5473A] dark:text-[#E57368]">
                  Delete this report?
                </span>
                <button
                  type="button"
                  onClick={() => void onDelete(run.id)}
                  className="min-h-[38px] px-3 rounded-lg bg-[#B5473A] text-white text-xs font-semibold whitespace-nowrap"
                >
                  Confirm Delete
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmDelete(false)}
                  className="min-h-[38px] px-3 rounded-lg border border-[#D4CEC2] dark:border-[#343A35] text-xs font-semibold text-[#555B55] dark:text-[#9FA6A0] whitespace-nowrap"
                >
                  Cancel
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setConfirmDelete(true)}
                className="min-h-[40px] px-3 rounded-lg text-xs font-semibold text-[#555B55] dark:text-[#9FA6A0] hover:text-[#B5473A] inline-flex items-center gap-1.5 whitespace-nowrap"
              >
                <Trash2 className="w-3.5 h-3.5" />
                Delete
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={saving}
              onClick={() => void persistNow(results, undefined, 'Inspection progress saved.')}
              className="min-h-[40px] px-3.5 rounded-lg border border-[#D4CEC2] dark:border-[#343A35] hover:bg-[#EBE7DF] dark:hover:bg-[#1E211F] text-xs font-semibold text-[#1A1D1A] dark:text-[#F2EFE9] inline-flex items-center gap-1.5 whitespace-nowrap transition-colors"
            >
              <Save className="w-3.5 h-3.5" />
              Save Progress
            </button>

            {isCompleted ? (
              <button
                type="button"
                disabled={saving}
                onClick={() => void handleReopenReport()}
                className="min-h-[40px] px-4 rounded-lg bg-[#5C6B63] hover:bg-[#4B5851] text-white text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap transition-colors"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Reopen Run
              </button>
            ) : (
              <button
                type="button"
                disabled={saving}
                onClick={() => void handleCompleteReport()}
                className="min-h-[40px] px-4 rounded-lg bg-[#C96F43] hover:bg-[#B05B32] text-white text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap transition-colors"
              >
                <CheckCircle2 className="w-4 h-4" />
                Complete Report
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

/* -------------------------------------------------------------------------- */
/* Template Builder Modal                                                     */
/* -------------------------------------------------------------------------- */

interface TemplateBuilderModalProps {
  initial: ChecklistTemplate | null;
  vehicles: Vehicle[];
  defaultVehicleId?: string;
  onClose: () => void;
  onSave: (
    draft: {
      title: string;
      category: ChecklistCategory;
      assetScope: ChecklistAssetScope;
      vehicleId?: string;
      intervalMonths?: number;
      intervalKm?: number;
      dueMonth?: number;
      itemsJson: string;
      isPreset: boolean;
    },
    existingId?: string
  ) => Promise<void>;
}

const TemplateBuilderModal: React.FC<TemplateBuilderModalProps> = ({
  initial,
  vehicles,
  defaultVehicleId,
  onClose,
  onSave,
}) => {
  const [title, setTitle] = useState<string>(initial?.title || '');
  const [category, setCategory] = useState<ChecklistCategory>(initial?.category || 'seasonal');
  const [assetScope, setAssetScope] = useState<ChecklistAssetScope>(
    initial?.assetScope || 'all'
  );
  const [vehicleId, setVehicleId] = useState<string>(initial?.vehicleId || defaultVehicleId || '');
  const [dueMonth, setDueMonth] = useState<string>(
    initial?.dueMonth ? String(initial.dueMonth) : ''
  );
  const [intervalMonths, setIntervalMonths] = useState<string>(
    initial?.intervalMonths ? String(initial.intervalMonths) : ''
  );
  const [intervalKm, setIntervalKm] = useState<string>(
    initial?.intervalKm ? String(initial.intervalKm) : ''
  );
  const [items, setItems] = useState<ChecklistTemplateItem[]>(() => {
    const parsed = initial ? parseChecklistItems(initial.itemsJson) : [];
    return parsed.length > 0
      ? parsed
      : [{ id: makeTempId(), section: 'General', label: '' }];
  });
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState<boolean>(false);

  const addStep = () => {
    const lastSection = items[items.length - 1]?.section || 'General';
    setItems((prev) => [...prev, { id: makeTempId(), section: lastSection, label: '' }]);
  };

  const updateStep = (idx: number, patch: Partial<ChecklistTemplateItem>) => {
    setItems((prev) => prev.map((it, i) => (i === idx ? { ...it, ...patch } : it)));
  };

  const moveStep = (idx: number, dir: -1 | 1) => {
    const target = idx + dir;
    if (target < 0 || target >= items.length) return;
    setItems((prev) => {
      const next = [...prev];
      const [moved] = next.splice(idx, 1);
      next.splice(target, 0, moved);
      return next;
    });
  };

  const removeStep = (idx: number) => {
    setItems((prev) => prev.filter((_, i) => i !== idx));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanedTitle = title.trim();
    const validItems = items.filter((it) => it.label.trim().length > 0);
    if (!cleanedTitle) {
      setError('Enter a checklist title.');
      return;
    }
    if (validItems.length === 0) {
      setError('Add at least one inspection step.');
      return;
    }

    setError(null);
    setSaving(true);
    try {
      const parsedDueMonth = dueMonth ? Number(dueMonth) : undefined;
      const parsedMonths = intervalMonths ? Number(intervalMonths) : undefined;
      const parsedKm = intervalKm ? Number(intervalKm) : undefined;

      await onSave(
        {
          title: cleanedTitle,
          category,
          assetScope,
          vehicleId: vehicleId || undefined,
          dueMonth:
            parsedDueMonth && parsedDueMonth >= 1 && parsedDueMonth <= 12
              ? parsedDueMonth
              : undefined,
          intervalMonths:
            parsedMonths && parsedMonths >= 1 ? Math.round(parsedMonths) : undefined,
          intervalKm: parsedKm && parsedKm >= 100 ? Math.round(parsedKm) : undefined,
          itemsJson: serializeChecklistItems(validItems),
          isPreset: initial?.isPreset || false,
        },
        initial?.id
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save checklist template.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="template-builder-title"
      className="print:hidden fixed inset-0 z-50 flex items-end sm:items-center justify-center sm:p-4 bg-[#181A18]/65 backdrop-blur-xs"
    >
      <form
        onSubmit={(e) => void handleSubmit(e)}
        className="w-full max-w-3xl h-[92vh] sm:h-auto sm:max-h-[90vh] flex flex-col rounded-t-2xl sm:rounded-xl border border-[#D4CEC2] dark:border-[#343A35] bg-[#F7F5F0] dark:bg-[#242825] shadow-2xl overflow-hidden"
      >
        <div className="px-5 py-4 border-b border-[#D4CEC2] dark:border-[#343A35] flex items-center justify-between gap-2 shrink-0">
          <h3
            id="template-builder-title"
            className="font-display text-base font-bold text-[#1A1D1A] dark:text-[#F2EFE9]"
          >
            {initial ? 'Edit Checklist Template' : 'New Inspection Checklist Template'}
          </h3>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="min-h-[36px] min-w-[36px] inline-flex items-center justify-center rounded-lg text-[#555B55] hover:text-[#1A1D1A] dark:text-[#9FA6A0] dark:hover:text-[#F2EFE9]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-5">
          {error && (
            <div className="rounded-lg border border-[#B5473A]/40 bg-[#B5473A]/10 px-3.5 py-2.5 text-xs font-medium text-[#B5473A] dark:text-[#E57368]">
              {error}
            </div>
          )}

          {/* Template Metadata */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div className="sm:col-span-2">
              <label className="block text-xs font-semibold text-[#1A1D1A] dark:text-[#F2EFE9] mb-1">
                Template Title
              </label>
              <input
                type="text"
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g., Fall Trailer Winterization"
                className="w-full min-h-[42px] px-3 rounded-lg border border-[#D4CEC2] dark:border-[#343A35] bg-[#EBE7DF]/50 dark:bg-[#181A18] text-sm text-[#1A1D1A] dark:text-[#F2EFE9] focus:outline-none focus:ring-2 focus:ring-[#C96F43]/40"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#1A1D1A] dark:text-[#F2EFE9] mb-1">
                Category
              </label>
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value as ChecklistCategory)}
                className="w-full min-h-[42px] px-3 rounded-lg border border-[#D4CEC2] dark:border-[#343A35] bg-[#EBE7DF]/50 dark:bg-[#181A18] text-xs text-[#1A1D1A] dark:text-[#F2EFE9] focus:outline-none focus:ring-2 focus:ring-[#C96F43]/40"
              >
                {CHECKLIST_CATEGORIES.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#1A1D1A] dark:text-[#F2EFE9] mb-1">
                Applies To
              </label>
              <select
                value={vehicleId ? `rig:${vehicleId}` : assetScope}
                onChange={(e) => {
                  const val = e.target.value;
                  if (val.startsWith('rig:')) {
                    setVehicleId(val.slice(4));
                  } else {
                    setVehicleId('');
                    setAssetScope(val as ChecklistAssetScope);
                  }
                }}
                className="w-full min-h-[42px] px-3 rounded-lg border border-[#D4CEC2] dark:border-[#343A35] bg-[#EBE7DF]/50 dark:bg-[#181A18] text-xs text-[#1A1D1A] dark:text-[#F2EFE9] focus:outline-none focus:ring-2 focus:ring-[#C96F43]/40"
              >
                <option value="all">All Fleet (Vehicles &amp; Trailers)</option>
                <option value="vehicle">Motorized Vehicles Only</option>
                <option value="trailer">Trailers Only</option>
                {vehicles.length > 0 && (
                  <optgroup label="Specific Rig Only">
                    {vehicles.map((v) => (
                      <option key={v.id} value={`rig:${v.id}`}>
                        {v.name}
                      </option>
                    ))}
                  </optgroup>
                )}
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#1A1D1A] dark:text-[#F2EFE9] mb-1">
                Seasonal Due Month (Optional)
              </label>
              <select
                value={dueMonth}
                onChange={(e) => setDueMonth(e.target.value)}
                className="w-full min-h-[42px] px-3 rounded-lg border border-[#D4CEC2] dark:border-[#343A35] bg-[#EBE7DF]/50 dark:bg-[#181A18] text-xs text-[#1A1D1A] dark:text-[#F2EFE9] focus:outline-none focus:ring-2 focus:ring-[#C96F43]/40"
              >
                <option value="">None (use interval or on-demand)</option>
                {MONTH_NAMES_LONG.map((m, i) => (
                  <option key={m} value={String(i + 1)}>
                    {m} (Annual)
                  </option>
                ))}
              </select>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="block text-xs font-semibold text-[#1A1D1A] dark:text-[#F2EFE9] mb-1">
                  Repeat (Months)
                </label>
                <input
                  type="number"
                  min={1}
                  max={60}
                  value={intervalMonths}
                  onChange={(e) => setIntervalMonths(e.target.value)}
                  placeholder="e.g., 6"
                  className="w-full min-h-[42px] px-3 rounded-lg border border-[#D4CEC2] dark:border-[#343A35] bg-[#EBE7DF]/50 dark:bg-[#181A18] text-xs font-mono tabular-nums text-[#1A1D1A] dark:text-[#F2EFE9]"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#1A1D1A] dark:text-[#F2EFE9] mb-1">
                  Repeat (km)
                </label>
                <input
                  type="number"
                  min={100}
                  step={500}
                  value={intervalKm}
                  onChange={(e) => setIntervalKm(e.target.value)}
                  placeholder="Optional"
                  className="w-full min-h-[42px] px-3 rounded-lg border border-[#D4CEC2] dark:border-[#343A35] bg-[#EBE7DF]/50 dark:bg-[#181A18] text-xs font-mono tabular-nums text-[#1A1D1A] dark:text-[#F2EFE9]"
                />
              </div>
            </div>
          </div>

          {/* Checklist Steps Editor */}
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h4 className="font-display text-xs font-bold uppercase tracking-wider text-[#555B55] dark:text-[#9FA6A0]">
                Checklist Steps ({items.length})
              </h4>
              <button
                type="button"
                onClick={addStep}
                className="min-h-[34px] px-3 rounded-lg border border-[#D4CEC2] dark:border-[#343A35] hover:bg-[#EBE7DF] dark:hover:bg-[#1E211F] text-xs font-semibold text-[#1A1D1A] dark:text-[#F2EFE9] inline-flex items-center gap-1 whitespace-nowrap"
              >
                <Plus className="w-3.5 h-3.5 text-[#C96F43]" />
                Add Step
              </button>
            </div>

            <div className="space-y-2.5">
              {items.map((step, idx) => (
                <div
                  key={step.id}
                  className="rounded-lg border border-[#D4CEC2] dark:border-[#343A35] bg-[#EBE7DF]/45 dark:bg-[#181A18] p-3 space-y-2"
                >
                  <div className="flex items-center gap-2">
                    <span className="font-mono tabular-nums text-[11px] font-semibold text-[#555B55] dark:text-[#9FA6A0] w-6 shrink-0">
                      {idx + 1}.
                    </span>
                    <input
                      type="text"
                      value={step.label}
                      onChange={(e) => updateStep(idx, { label: e.target.value })}
                      placeholder="Step instruction (e.g., Measure resting battery voltage)"
                      className="flex-1 min-h-[38px] px-2.5 rounded-lg border border-[#D4CEC2] dark:border-[#343A35] bg-[#F7F5F0] dark:bg-[#242825] text-xs text-[#1A1D1A] dark:text-[#F2EFE9]"
                    />
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        disabled={idx === 0}
                        onClick={() => moveStep(idx, -1)}
                        aria-label="Move step up"
                        className="min-h-[34px] min-w-[30px] inline-flex items-center justify-center rounded border border-[#D4CEC2] dark:border-[#343A35] text-[#555B55] dark:text-[#9FA6A0] disabled:opacity-30"
                      >
                        <ArrowUp className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        disabled={idx === items.length - 1}
                        onClick={() => moveStep(idx, 1)}
                        aria-label="Move step down"
                        className="min-h-[34px] min-w-[30px] inline-flex items-center justify-center rounded border border-[#D4CEC2] dark:border-[#343A35] text-[#555B55] dark:text-[#9FA6A0] disabled:opacity-30"
                      >
                        <ArrowDown className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        disabled={items.length <= 1}
                        onClick={() => removeStep(idx)}
                        aria-label="Remove step"
                        className="min-h-[34px] min-w-[30px] inline-flex items-center justify-center rounded border border-[#D4CEC2] dark:border-[#343A35] text-[#555B55] hover:text-[#B5473A] disabled:opacity-30"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 pl-8">
                    <input
                      type="text"
                      value={step.section || ''}
                      onChange={(e) => updateStep(idx, { section: e.target.value })}
                      placeholder="Section (e.g., Plumbing)"
                      className="min-h-[34px] px-2.5 rounded-md border border-[#D4CEC2] dark:border-[#343A35] bg-[#F7F5F0] dark:bg-[#242825] text-[11px] text-[#1A1D1A] dark:text-[#F2EFE9]"
                    />
                    <input
                      type="text"
                      value={step.readingLabel || ''}
                      onChange={(e) => updateStep(idx, { readingLabel: e.target.value })}
                      placeholder="Reading label (e.g., Voltage)"
                      className="min-h-[34px] px-2.5 rounded-md border border-[#D4CEC2] dark:border-[#343A35] bg-[#F7F5F0] dark:bg-[#242825] text-[11px] text-[#1A1D1A] dark:text-[#F2EFE9]"
                    />
                    <input
                      type="text"
                      value={step.readingUnit || ''}
                      onChange={(e) => updateStep(idx, { readingUnit: e.target.value })}
                      placeholder="Unit (e.g., V, PSI, ft-lb)"
                      className="min-h-[34px] px-2.5 rounded-md border border-[#D4CEC2] dark:border-[#343A35] bg-[#F7F5F0] dark:bg-[#242825] text-[11px] font-mono text-[#1A1D1A] dark:text-[#F2EFE9]"
                    />
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>

        <div className="px-5 py-3.5 border-t border-[#D4CEC2] dark:border-[#343A35] flex items-center justify-end gap-2 shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="min-h-[40px] px-4 rounded-lg border border-[#D4CEC2] dark:border-[#343A35] text-xs font-semibold text-[#555B55] dark:text-[#9FA6A0]"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={saving}
            className="min-h-[40px] px-4 rounded-lg bg-[#C96F43] hover:bg-[#B05B32] text-white text-xs font-semibold disabled:opacity-50"
          >
            {saving ? 'Saving…' : initial ? 'Save Template' : 'Create Template'}
          </button>
        </div>
      </form>
    </div>
  );
};

/* -------------------------------------------------------------------------- */
/* Starter Presets Modal                                                      */
/* -------------------------------------------------------------------------- */

interface StarterPresetsModalProps {
  existingTemplates: ChecklistTemplate[];
  onClose: () => void;
  onAddPresets: (presetKeys?: string[]) => Promise<void>;
}

const StarterPresetsModal: React.FC<StarterPresetsModalProps> = ({
  existingTemplates,
  onClose,
  onAddPresets,
}) => {
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const existingTitles = useMemo(
    () => new Set(existingTemplates.map((t) => t.title.trim().toLowerCase())),
    [existingTemplates]
  );

  const missingCount = CHECKLIST_STARTER_PRESETS.filter(
    (p) => !existingTitles.has(p.title.trim().toLowerCase())
  ).length;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="starter-presets-title"
      className="print:hidden fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#181A18]/65 backdrop-blur-xs"
    >
      <div className="w-full max-w-2xl max-h-[86vh] flex flex-col rounded-xl border border-[#D4CEC2] dark:border-[#343A35] bg-[#F7F5F0] dark:bg-[#242825] shadow-2xl overflow-hidden">
        <div className="px-5 py-4 border-b border-[#D4CEC2] dark:border-[#343A35] flex items-center justify-between gap-2 shrink-0">
          <div>
            <h3
              id="starter-presets-title"
              className="font-display text-base font-bold text-[#1A1D1A] dark:text-[#F2EFE9]"
            >
              Starter Checklist Presets
            </h3>
            <p className="text-xs text-[#555B55] dark:text-[#9FA6A0]">
              Ready-to-use seasonal and safety templates — editable anytime after adding.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="min-h-[36px] min-w-[36px] inline-flex items-center justify-center rounded-lg text-[#555B55] hover:text-[#1A1D1A] dark:text-[#9FA6A0]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto divide-y divide-[#D4CEC2] dark:divide-[#343A35]">
          {CHECKLIST_STARTER_PRESETS.map((preset) => {
            const alreadyAdded = existingTitles.has(preset.title.trim().toLowerCase());
            return (
              <div
                key={preset.key}
                className="px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
              >
                <div className="min-w-0 space-y-1">
                  <div className="font-display text-sm font-semibold text-[#1A1D1A] dark:text-[#F2EFE9]">
                    {preset.title}
                  </div>
                  <p className="text-xs text-[#555B55] dark:text-[#9FA6A0] leading-relaxed">
                    {preset.description}
                  </p>
                  <div className="text-[11px] font-mono tabular-nums text-[#555B55] dark:text-[#9FA6A0]">
                    {CHECKLIST_ASSET_SCOPE_LABELS[preset.assetScope]} · {preset.items.length} steps
                    {preset.dueMonth ? ` · Annual (${MONTH_NAMES_LONG[preset.dueMonth - 1]})` : ''}
                    {!preset.dueMonth && preset.intervalMonths
                      ? ` · Every ${preset.intervalMonths} mos`
                      : ''}
                  </div>
                </div>
                <div className="shrink-0">
                  {alreadyAdded ? (
                    <span className="inline-flex items-center gap-1 text-xs font-semibold text-[#5C6B63] dark:text-[#87968D] whitespace-nowrap">
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      Added
                    </span>
                  ) : (
                    <button
                      type="button"
                      disabled={busyKey !== null}
                      onClick={async () => {
                        setBusyKey(preset.key);
                        try {
                          await onAddPresets([preset.key]);
                        } finally {
                          setBusyKey(null);
                        }
                      }}
                      className="min-h-[38px] px-3.5 rounded-lg border border-[#D4CEC2] dark:border-[#343A35] hover:bg-[#EBE7DF] dark:hover:bg-[#1E211F] text-xs font-semibold text-[#1A1D1A] dark:text-[#F2EFE9] whitespace-nowrap disabled:opacity-50"
                    >
                      {busyKey === preset.key ? 'Adding…' : 'Add Template'}
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>

        <div className="px-5 py-3.5 border-t border-[#D4CEC2] dark:border-[#343A35] flex items-center justify-between gap-2 shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="min-h-[40px] px-4 rounded-lg border border-[#D4CEC2] dark:border-[#343A35] text-xs font-semibold text-[#555B55] dark:text-[#9FA6A0]"
          >
            Done
          </button>
          {missingCount > 0 && (
            <button
              type="button"
              disabled={busyKey !== null}
              onClick={async () => {
                setBusyKey('all');
                try {
                  await onAddPresets();
                } finally {
                  setBusyKey(null);
                }
              }}
              className="min-h-[40px] px-4 rounded-lg bg-[#C96F43] hover:bg-[#B05B32] text-white text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap disabled:opacity-50"
            >
              <Sparkles className="w-3.5 h-3.5" />
              Add All Missing ({missingCount})
            </button>
          )}
        </div>
      </div>
    </div>
  );
};

/* -------------------------------------------------------------------------- */
/* Printable Inspection Report Sheet (rendered only in @media print)          */
/* -------------------------------------------------------------------------- */

interface PrintableInspectionSheetProps {
  run: ChecklistRun;
  vehicle: Vehicle | null;
  template: ChecklistTemplate | null;
}

const PrintableInspectionSheet: React.FC<PrintableInspectionSheetProps> = ({
  run,
  vehicle,
  template,
}) => {
  const results = parseChecklistResults(run.resultsJson);
  const stats = summarizeRunResults(results);

  return (
    <div className="hidden print:block text-[#1A1D1A] bg-white space-y-5">
      <div className="border-b-2 border-[#1A1D1A] pb-3 flex items-start justify-between gap-4">
        <div>
          <div className="text-[10px] font-mono uppercase tracking-widest text-[#555B55]">
            RigStats Inspection &amp; Seasonal Report
          </div>
          <h1 className="font-display text-xl font-bold text-[#1A1D1A] mt-0.5">{run.title}</h1>
          <div className="text-xs text-[#333333] mt-1">
            {vehicle ? `${vehicle.year} ${vehicle.make} ${vehicle.model} (${vehicle.name})` : 'Fleet Asset'}
            {vehicle?.vin ? ` · VIN: ${vehicle.vin}` : ''}
            {vehicle?.licensePlate ? ` · Plate: ${vehicle.licensePlate}` : ''}
          </div>
        </div>
        <div className="text-right font-mono tabular-nums text-xs space-y-0.5 shrink-0">
          <div className="font-bold uppercase">
            {run.status === 'completed' ? 'COMPLETED' : 'IN PROGRESS'}
          </div>
          <div>Date: {run.completedDate || run.startedDate}</div>
          {run.odometer !== undefined && <div>Odometer: {run.odometer.toLocaleString()} km</div>}
          <div>Inspector: {run.completedBy || 'Driver'}</div>
        </div>
      </div>

      {/* Summary Strip */}
      <div className="grid grid-cols-4 gap-3 border border-[#D4CEC2] rounded-lg p-3 text-center font-mono tabular-nums">
        <div>
          <div className="text-[10px] uppercase text-[#555B55]">Total Steps</div>
          <div className="text-base font-bold">{stats.total}</div>
        </div>
        <div>
          <div className="text-[10px] uppercase text-[#555B55]">Pass</div>
          <div className="text-base font-bold">{stats.pass}</div>
        </div>
        <div>
          <div className="text-[10px] uppercase text-[#555B55]">Flagged</div>
          <div className="text-base font-bold">{stats.flagged}</div>
        </div>
        <div>
          <div className="text-[10px] uppercase text-[#555B55]">N/A / Open</div>
          <div className="text-base font-bold">
            {stats.na} / {stats.pending}
          </div>
        </div>
      </div>

      {/* Step-by-Step Table */}
      <table className="w-full border-collapse text-xs">
        <thead>
          <tr className="border-b border-[#1A1D1A] text-left text-[10px] uppercase tracking-wider text-[#555B55]">
            <th className="py-2 pr-2 w-8">#</th>
            <th className="py-2 pr-3">Inspection Step</th>
            <th className="py-2 pr-3 w-20">Status</th>
            <th className="py-2 pr-3 w-28">Reading</th>
            <th className="py-2">Notes</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-[#D4CEC2]">
          {results.map((item, idx) => (
            <tr key={item.itemId}>
              <td className="py-2 pr-2 font-mono tabular-nums align-top text-[#555B55]">
                {idx + 1}
              </td>
              <td className="py-2 pr-3 align-top">
                {item.section && (
                  <div className="text-[10px] uppercase tracking-wider text-[#555B55]">
                    {item.section}
                  </div>
                )}
                <div className="font-medium text-[#1A1D1A]">{item.label}</div>
              </td>
              <td className="py-2 pr-3 font-mono font-bold uppercase align-top">
                {item.status === 'pass'
                  ? 'PASS'
                  : item.status === 'flagged'
                  ? 'FLAGGED'
                  : item.status === 'na'
                  ? 'N/A'
                  : 'PENDING'}
              </td>
              <td className="py-2 pr-3 font-mono tabular-nums align-top">
                {item.reading
                  ? `${item.reading}${item.readingUnit ? ` ${item.readingUnit}` : ''}`
                  : '—'}
              </td>
              <td className="py-2 align-top text-[#333333]">
                {item.notes || '—'}
                {item.linkedIssueId ? ' [Issue Logged]' : ''}
              </td>
            </tr>
          ))}
        </tbody>
      </table>

      {run.notes && (
        <div className="border border-[#D4CEC2] rounded-lg p-3 space-y-1">
          <div className="text-[10px] font-mono uppercase tracking-wider text-[#555B55]">
            Overall Inspection Notes
          </div>
          <p className="text-xs whitespace-pre-wrap leading-relaxed">{run.notes}</p>
        </div>
      )}

      <div className="pt-2 border-t border-[#D4CEC2] flex items-center justify-between text-[10px] font-mono text-[#555B55]">
        <span>
          Category: {template ? CHECKLIST_CATEGORY_LABELS[template.category] : 'Inspection'}
        </span>
        <span>Generated {new Date().toISOString().slice(0, 10)} · RigStats</span>
      </div>
    </div>
  );
};
