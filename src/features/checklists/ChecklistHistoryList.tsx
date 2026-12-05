import React from 'react';
import {
  AlertTriangle,
  CalendarClock,
  CheckCircle2,
  ClipboardCheck,
  Edit3,
  Layers,
  Play,
  Printer,
  Trash2,
  X,
} from 'lucide-react';
import {
  formatTemplateScheduleLabel,
  parseChecklistItems,
  parseChecklistResults,
  summarizeRunResults,
  templateAppliesToVehicle,
} from '../../data/checklists';
import {
  CHECKLIST_ASSET_SCOPE_LABELS,
  CHECKLIST_CATEGORY_LABELS,
  type ChecklistDueItem,
  type ChecklistDueState,
  type ChecklistRun,
  type ChecklistTemplate,
  type Vehicle,
} from '../../types';
import { AccessibleModal } from '../../components/ui/AccessibleModal';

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

export interface ChecklistHistoryListProps {
  subTab: 'schedule' | 'history';
  embedded: boolean;
  vehicleMap: Map<string, Vehicle>;
  scopedVehicles: Vehicle[];
  dueItems: ChecklistDueItem[];
  activeInProgressRuns: ChecklistRun[];
  scopedTemplates: ChecklistTemplate[];
  checklistRuns: ChecklistRun[];
  filteredHistoryRuns: ChecklistRun[];
  historyStatusFilter: 'all' | 'in_progress' | 'completed';
  onChangeHistoryStatusFilter: (status: 'all' | 'in_progress' | 'completed') => void;
  onChangeSubTab: (tab: 'schedule' | 'history') => void;
  onOpenRun: (runId: string) => void;
  onStartOrResumeRun: (template: ChecklistTemplate, vehicle: Vehicle) => Promise<void>;
  onLaunchTemplate: (template: ChecklistTemplate) => void;
  onEditTemplate: (template: ChecklistTemplate) => void;
  confirmDeleteTemplateId: string | null;
  onSetConfirmDeleteTemplateId: (id: string | null) => void;
  onRemoveTemplate: (id: string) => Promise<void>;
  confirmDeleteRunId: string | null;
  onSetConfirmDeleteRunId: (id: string | null) => void;
  onRemoveRun: (id: string) => Promise<void>;
  onPrintRun: (runId: string) => void;
  startPickerTemplate: ChecklistTemplate | null;
  onCloseStartPicker: () => void;
}

export const ChecklistHistoryList: React.FC<ChecklistHistoryListProps> = ({
  subTab,
  embedded,
  vehicleMap,
  scopedVehicles,
  dueItems,
  activeInProgressRuns,
  scopedTemplates,
  checklistRuns,
  filteredHistoryRuns,
  historyStatusFilter,
  onChangeHistoryStatusFilter,
  onChangeSubTab,
  onOpenRun,
  onStartOrResumeRun,
  onLaunchTemplate,
  onEditTemplate,
  confirmDeleteTemplateId,
  onSetConfirmDeleteTemplateId,
  onRemoveTemplate,
  confirmDeleteRunId,
  onSetConfirmDeleteRunId,
  onRemoveRun,
  onPrintRun,
  startPickerTemplate,
  onCloseStartPicker,
}) => {
  return (
    <>
      {subTab === 'schedule' ? (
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
                          onClick={() => onOpenRun(run.id)}
                          className="min-h-[44px] sm:min-h-[40px] px-3.5 rounded-lg bg-[#C96F43] hover:bg-[#B05B32] text-white text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap transition-colors"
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
                  Seasonal &amp; Recurring Schedule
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
                            onClick={() => onOpenRun(item.lastCompletedRun!.id)}
                            className="min-h-[44px] sm:min-h-[38px] px-3 rounded-lg border border-[#D4CEC2] dark:border-[#343A35] hover:bg-[#E3DED4] dark:hover:bg-[#1E211F] text-xs font-semibold text-[#555B55] dark:text-[#9FA6A0] hover:text-[#1A1D1A] dark:hover:text-[#F2EFE9] whitespace-nowrap transition-colors"
                          >
                            Last Report
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => void onStartOrResumeRun(item.template, item.vehicle)}
                          className={`min-h-[44px] sm:min-h-[38px] px-3.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap transition-colors ${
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
                              void onRemoveTemplate(tpl.id);
                              onSetConfirmDeleteTemplateId(null);
                            }}
                            className="min-h-[44px] sm:min-h-[36px] px-2.5 rounded-lg bg-[#B5473A] text-white text-xs font-semibold whitespace-nowrap"
                          >
                            Delete
                          </button>
                          <button
                            type="button"
                            onClick={() => onSetConfirmDeleteTemplateId(null)}
                            className="min-h-[44px] sm:min-h-[36px] px-2.5 rounded-lg border border-[#D4CEC2] dark:border-[#343A35] text-xs font-semibold text-[#555B55] dark:text-[#9FA6A0] whitespace-nowrap"
                          >
                            Cancel
                          </button>
                        </div>
                      ) : (
                        <>
                          <button
                            type="button"
                            onClick={() => onLaunchTemplate(tpl)}
                            className="min-h-[44px] sm:min-h-[36px] px-3 rounded-lg border border-[#D4CEC2] dark:border-[#343A35] hover:bg-[#E3DED4] dark:hover:bg-[#1E211F] text-xs font-semibold text-[#1A1D1A] dark:text-[#F2EFE9] inline-flex items-center gap-1.5 whitespace-nowrap transition-colors"
                          >
                            <Play className="w-3.5 h-3.5 text-[#C96F43]" />
                            Run
                          </button>
                          <button
                            type="button"
                            onClick={() => onEditTemplate(tpl)}
                            aria-label={`Edit ${tpl.title}`}
                            className="min-h-[44px] min-w-[44px] sm:min-h-[36px] sm:min-w-[36px] inline-flex items-center justify-center rounded-lg border border-[#D4CEC2] dark:border-[#343A35] hover:bg-[#E3DED4] dark:hover:bg-[#1E211F] text-[#555B55] dark:text-[#9FA6A0] hover:text-[#1A1D1A] dark:hover:text-[#F2EFE9] transition-colors"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => onSetConfirmDeleteTemplateId(tpl.id)}
                            aria-label={`Delete ${tpl.title}`}
                            className="min-h-[44px] min-w-[44px] sm:min-h-[36px] sm:min-w-[36px] inline-flex items-center justify-center rounded-lg border border-[#D4CEC2] dark:border-[#343A35] hover:bg-[#B5473A]/10 text-[#555B55] dark:text-[#9FA6A0] hover:text-[#B5473A] transition-colors"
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
                  onClick={() => onChangeHistoryStatusFilter(st)}
                  className={`min-h-[40px] sm:min-h-[34px] px-2.5 rounded-md text-[11px] font-semibold whitespace-nowrap transition-colors ${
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
                onClick={() => onChangeSubTab('schedule')}
                className="min-h-[44px] sm:min-h-[38px] px-3.5 rounded-lg bg-[#C96F43] hover:bg-[#B05B32] text-white text-xs font-semibold whitespace-nowrap"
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
                          {isDone
                            ? `Completed ${run.completedDate || run.startedDate}`
                            : `In Progress (started ${run.startedDate})`}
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
                              void onRemoveRun(run.id);
                              onSetConfirmDeleteRunId(null);
                            }}
                            className="min-h-[44px] sm:min-h-[36px] px-2.5 rounded-lg bg-[#B5473A] text-white text-xs font-semibold whitespace-nowrap"
                          >
                            Delete
                          </button>
                          <button
                            type="button"
                            onClick={() => onSetConfirmDeleteRunId(null)}
                            className="min-h-[44px] sm:min-h-[36px] px-2.5 rounded-lg border border-[#D4CEC2] dark:border-[#343A35] text-xs font-semibold text-[#555B55] dark:text-[#9FA6A0] whitespace-nowrap"
                          >
                            Cancel
                          </button>
                        </div>
                      ) : (
                        <>
                          <button
                            type="button"
                            onClick={() => onOpenRun(run.id)}
                            className="min-h-[44px] sm:min-h-[36px] px-3 rounded-lg border border-[#D4CEC2] dark:border-[#343A35] hover:bg-[#E3DED4] dark:hover:bg-[#1E211F] text-xs font-semibold text-[#1A1D1A] dark:text-[#F2EFE9] whitespace-nowrap transition-colors"
                          >
                            {isDone ? 'Open Report' : 'Resume'}
                          </button>
                          <button
                            type="button"
                            onClick={() => onPrintRun(run.id)}
                            aria-label={`Print ${run.title}`}
                            className="min-h-[44px] min-w-[44px] sm:min-h-[36px] sm:min-w-[36px] inline-flex items-center justify-center rounded-lg border border-[#D4CEC2] dark:border-[#343A35] hover:bg-[#E3DED4] dark:hover:bg-[#1E211F] text-[#555B55] dark:text-[#9FA6A0] hover:text-[#1A1D1A] dark:hover:text-[#F2EFE9] transition-colors"
                          >
                            <Printer className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => onSetConfirmDeleteRunId(run.id)}
                            aria-label={`Delete ${run.title}`}
                            className="min-h-[44px] min-w-[44px] sm:min-h-[36px] sm:min-w-[36px] inline-flex items-center justify-center rounded-lg border border-[#D4CEC2] dark:border-[#343A35] hover:bg-[#B5473A]/10 text-[#555B55] dark:text-[#9FA6A0] hover:text-[#B5473A] transition-colors"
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

      {/* Start Run Rig Picker Modal */}
      {startPickerTemplate && (
        <AccessibleModal
          open
          onClose={onCloseStartPicker}
          labelledBy="pick-rig-title"
          overlayClassName="print:hidden fixed inset-0 z-50 flex items-center justify-center p-4"
          panelClassName="w-full max-w-md rounded-xl border border-[#D4CEC2] dark:border-[#343A35] bg-[#F7F5F0] dark:bg-[#242825] shadow-xl overflow-hidden"
        >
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
              onClick={onCloseStartPicker}
              aria-label="Close"
              className="min-h-[44px] min-w-[44px] sm:min-h-[36px] sm:min-w-[36px] inline-flex items-center justify-center rounded-lg text-[#555B55] hover:text-[#1A1D1A] dark:text-[#9FA6A0] dark:hover:text-[#F2EFE9]"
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
                      onCloseStartPicker();
                      void onStartOrResumeRun(tpl, veh);
                    }}
                    className="w-full min-h-[48px] py-3 px-2 flex items-center justify-between gap-3 text-left hover:bg-[#EBE7DF] dark:hover:bg-[#1E211F] rounded-lg transition-colors"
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
        </AccessibleModal>
      )}
    </>
  );
};
