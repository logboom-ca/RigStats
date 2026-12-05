import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Flag,
  MinusCircle,
  Printer,
  RotateCcw,
  Save,
  Trash2,
  Wrench,
  X,
} from 'lucide-react';
import {
  inferIssueCategoryForChecklistItem,
  parseChecklistResults,
  serializeChecklistResults,
  summarizeRunResults,
} from '../../data/checklists';
import {
  CHECKLIST_CATEGORY_LABELS,
  type ChecklistRun,
  type ChecklistRunItemResult,
  type ChecklistTemplate,
  type Vehicle,
  type VehicleIssueDraft,
} from '../../types';
import { IsoDateInput } from '../../components/IsoDateInput';
import { AccessibleModal } from '../../components/ui/AccessibleModal';

function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

export interface ChecklistRunnerProps {
  run: ChecklistRun;
  vehicle: Vehicle | null;
  template: ChecklistTemplate | null;
  issueMap: Map<string, { id: string; title: string; status: string }>;
  driverDisplayName: string;
  onClose: () => void;
  onSave: (runId: string, patch: Partial<ChecklistRun>) => Promise<void>;
  onDelete: (runId: string) => Promise<void>;
  onPrint: () => void;
  onCreateIssue: (draft: VehicleIssueDraft) => Promise<string>;
  onOpenIssues?: (vehicleId?: string) => void;
  pushToast: (text: string, variant?: 'success' | 'info' | 'error') => void;
}

export const ChecklistRunner: React.FC<ChecklistRunnerProps> = ({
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
    [
      completedBy,
      completedDate,
      isTrailer,
      notes,
      odometerInput,
      results,
      run.completedDate,
      run.status,
      startedDate,
    ]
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

  const handleCloseWithSave = useCallback(async () => {
    if (dirty) {
      await persistNow();
    }
    onClose();
  }, [dirty, onClose, persistNow]);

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
    <AccessibleModal
      open
      onClose={() => void handleCloseWithSave()}
      labelledBy="runner-modal-title"
      overlayClassName="print:hidden fixed inset-0 z-50 flex items-end sm:items-center justify-center sm:p-4"
      panelClassName="w-full max-w-4xl h-[92vh] sm:h-auto sm:max-h-[90vh] flex flex-col rounded-t-2xl sm:rounded-xl border border-[#D4CEC2] dark:border-[#343A35] bg-[#EBE7DF] dark:bg-[#181A18] shadow-2xl overflow-hidden"
    >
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
            className="min-h-[44px] sm:min-h-[38px] px-3 rounded-lg border border-[#D4CEC2] dark:border-[#343A35] hover:bg-[#EBE7DF] dark:hover:bg-[#1E211F] text-xs font-semibold text-[#1A1D1A] dark:text-[#F2EFE9] inline-flex items-center gap-1.5 whitespace-nowrap transition-colors"
          >
            <Printer className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Print Report</span>
          </button>
          <button
            type="button"
            onClick={() => void handleCloseWithSave()}
            aria-label="Close inspection runner"
            className="min-h-[44px] min-w-[44px] sm:min-h-[38px] sm:min-w-[38px] inline-flex items-center justify-center rounded-lg border border-[#D4CEC2] dark:border-[#343A35] hover:bg-[#EBE7DF] dark:hover:bg-[#1E211F] text-[#555B55] dark:text-[#9FA6A0]"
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
                className="w-full min-h-[44px] sm:min-h-[40px] px-3 rounded-lg border border-[#D4CEC2] dark:border-[#343A35] bg-[#EBE7DF]/50 dark:bg-[#181A18] text-xs font-mono tabular-nums text-[#1A1D1A] dark:text-[#F2EFE9] focus:outline-none focus:ring-2 focus:ring-[#C96F43]/40"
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
              className="w-full min-h-[44px] sm:min-h-[40px] px-3 rounded-lg border border-[#D4CEC2] dark:border-[#343A35] bg-[#EBE7DF]/50 dark:bg-[#181A18] text-xs text-[#1A1D1A] dark:text-[#F2EFE9] focus:outline-none focus:ring-2 focus:ring-[#C96F43]/40"
            />
          </div>

          <div className="flex items-end">
            {stats.pending > 0 && !isCompleted ? (
              <button
                type="button"
                onClick={handleMarkAllRemainingPass}
                className="w-full min-h-[44px] sm:min-h-[40px] px-3 rounded-lg border border-[#D4CEC2] dark:border-[#343A35] hover:bg-[#EBE7DF] dark:hover:bg-[#1E211F] text-xs font-semibold text-[#5C6B63] dark:text-[#87968D] inline-flex items-center justify-center gap-1.5 whitespace-nowrap transition-colors"
              >
                <CheckCircle2 className="w-3.5 h-3.5" />
                Pass Remaining ({stats.pending})
              </button>
            ) : (
              <div className="w-full min-h-[44px] sm:min-h-[40px] px-3 rounded-lg bg-[#EBE7DF]/60 dark:bg-[#181A18] flex items-center justify-between text-[11px] font-mono tabular-nums text-[#555B55] dark:text-[#9FA6A0]">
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
                        {item.guidance &&
                          (/^(CRITICAL|DANGER):/i.test(item.guidance.trim()) ? (
                            <div className="mt-1 border-l-2 border-[#B5473A] bg-[#B5473A]/[0.07] dark:bg-[#B5473A]/[0.14] px-2.5 py-1.5 rounded-r-md flex items-start gap-1.5 text-[11px] leading-relaxed font-medium text-[#B5473A] dark:text-[#E57368]">
                              <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                              <span>{item.guidance}</span>
                            </div>
                          ) : (
                            <p className="text-[11px] leading-relaxed text-[#555B55] dark:text-[#9FA6A0]">
                              {item.guidance}
                            </p>
                          ))}
                      </div>

                      {/* Pass / Flagged / N/A Controls */}
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => handleSetStatus(item.itemId, 'pass')}
                          aria-pressed={item.status === 'pass'}
                          className={`min-h-[44px] sm:min-h-[40px] px-3 rounded-lg border text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap transition-colors ${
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
                          className={`min-h-[44px] sm:min-h-[40px] px-3 rounded-lg border text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap transition-colors ${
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
                          className={`min-h-[44px] sm:min-h-[40px] px-3 rounded-lg border text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap transition-colors ${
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
                              className="w-full min-h-[40px] sm:min-h-[36px] px-2.5 pr-10 rounded-lg border border-[#D4CEC2] dark:border-[#343A35] bg-[#EBE7DF]/50 dark:bg-[#181A18] text-xs font-mono tabular-nums text-[#1A1D1A] dark:text-[#F2EFE9] focus:outline-none focus:ring-2 focus:ring-[#C96F43]/40"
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
                          className="flex-1 min-h-[40px] sm:min-h-[36px] px-2.5 rounded-lg border border-[#D4CEC2] dark:border-[#343A35] bg-[#EBE7DF]/50 dark:bg-[#181A18] text-xs text-[#1A1D1A] dark:text-[#F2EFE9] focus:outline-none focus:ring-2 focus:ring-[#C96F43]/40"
                        />
                      ) : (
                        <button
                          type="button"
                          onClick={() =>
                            setExpandedNoteIds((prev) => new Set(prev).add(item.itemId))
                          }
                          className="min-h-[36px] sm:min-h-0 py-1 text-[11px] font-medium text-[#555B55] dark:text-[#9FA6A0] hover:text-[#1A1D1A] dark:hover:text-[#F2EFE9] self-start"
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
                            className="min-h-[44px] sm:min-h-[36px] px-3 rounded-lg bg-[#C96F43]/15 hover:bg-[#C96F43]/25 text-[#C96F43] text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap disabled:opacity-50 transition-colors"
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
                className="min-h-[44px] sm:min-h-[38px] px-3 rounded-lg bg-[#B5473A] text-white text-xs font-semibold whitespace-nowrap"
              >
                Confirm Delete
              </button>
              <button
                type="button"
                onClick={() => setConfirmDelete(false)}
                className="min-h-[44px] sm:min-h-[38px] px-3 rounded-lg border border-[#D4CEC2] dark:border-[#343A35] text-xs font-semibold text-[#555B55] dark:text-[#9FA6A0] whitespace-nowrap"
              >
                Cancel
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setConfirmDelete(true)}
              className="min-h-[44px] sm:min-h-[40px] px-3 rounded-lg text-xs font-semibold text-[#555B55] dark:text-[#9FA6A0] hover:text-[#B5473A] inline-flex items-center gap-1.5 whitespace-nowrap"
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
            className="min-h-[44px] sm:min-h-[40px] px-3.5 rounded-lg border border-[#D4CEC2] dark:border-[#343A35] hover:bg-[#EBE7DF] dark:hover:bg-[#1E211F] text-xs font-semibold text-[#1A1D1A] dark:text-[#F2EFE9] inline-flex items-center gap-1.5 whitespace-nowrap transition-colors"
          >
            <Save className="w-3.5 h-3.5" />
            Save Progress
          </button>

          {isCompleted ? (
            <button
              type="button"
              disabled={saving}
              onClick={() => void handleReopenReport()}
              className="min-h-[44px] sm:min-h-[40px] px-4 rounded-lg bg-[#5C6B63] hover:bg-[#4B5851] text-white text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap transition-colors"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Reopen Run
            </button>
          ) : (
            <button
              type="button"
              disabled={saving}
              onClick={() => void handleCompleteReport()}
              className="min-h-[44px] sm:min-h-[40px] px-4 rounded-lg bg-[#C96F43] hover:bg-[#B05B32] text-white text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap transition-colors"
            >
              <CheckCircle2 className="w-4 h-4" />
              Complete Report
            </button>
          )}
        </div>
      </div>
    </AccessibleModal>
  );
};

/* -------------------------------------------------------------------------- */
/* Printable Inspection Report Sheet (rendered only in @media print)          */
/* -------------------------------------------------------------------------- */

export interface PrintableInspectionSheetProps {
  run: ChecklistRun;
  vehicle: Vehicle | null;
  template: ChecklistTemplate | null;
}

export const PrintableInspectionSheet: React.FC<PrintableInspectionSheetProps> = ({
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
