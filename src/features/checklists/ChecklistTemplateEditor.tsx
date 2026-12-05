import React, { useMemo, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  CheckCircle2,
  Plus,
  RefreshCw,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import {
  CHECKLIST_STARTER_PRESETS,
  findMatchingTemplateForPreset,
  parseChecklistItems,
  presetNeedsUpgrade,
  serializeChecklistItems,
} from '../../data/checklists';
import {
  CHECKLIST_ASSET_SCOPE_LABELS,
  CHECKLIST_CATEGORIES,
  MONTH_NAMES_LONG,
  type ChecklistAssetScope,
  type ChecklistCategory,
  type ChecklistTemplate,
  type ChecklistTemplateItem,
  type Vehicle,
} from '../../types';
import { AccessibleModal } from '../../components/ui/AccessibleModal';

function makeTempId(): string {
  return `step-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
}

export interface ChecklistTemplateEditorProps {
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

export const ChecklistTemplateEditor: React.FC<ChecklistTemplateEditorProps> = ({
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
    <AccessibleModal
      open
      onClose={onClose}
      labelledBy="template-builder-title"
      overlayClassName="print:hidden fixed inset-0 z-50 flex items-end sm:items-center justify-center sm:p-4"
      panelClassName="w-full max-w-3xl h-[92vh] sm:h-auto sm:max-h-[90vh] flex flex-col rounded-t-2xl sm:rounded-xl border border-[#D4CEC2] dark:border-[#343A35] bg-[#F7F5F0] dark:bg-[#242825] shadow-2xl overflow-hidden"
    >
      <form
        onSubmit={(e) => void handleSubmit(e)}
        className="flex flex-col h-full max-h-[92vh] sm:max-h-[90vh]"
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
            className="min-h-[44px] min-w-[44px] sm:min-h-[36px] sm:min-w-[36px] inline-flex items-center justify-center rounded-lg text-[#555B55] hover:text-[#1A1D1A] dark:text-[#9FA6A0] dark:hover:text-[#F2EFE9]"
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
                className="w-full min-h-[44px] sm:min-h-[42px] px-3 rounded-lg border border-[#D4CEC2] dark:border-[#343A35] bg-[#EBE7DF]/50 dark:bg-[#181A18] text-sm text-[#1A1D1A] dark:text-[#F2EFE9] focus:outline-none focus:ring-2 focus:ring-[#C96F43]/40"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#1A1D1A] dark:text-[#F2EFE9] mb-1">
                Category
              </label>
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value as ChecklistCategory)}
                className="w-full min-h-[44px] sm:min-h-[42px] px-3 rounded-lg border border-[#D4CEC2] dark:border-[#343A35] bg-[#EBE7DF]/50 dark:bg-[#181A18] text-xs text-[#1A1D1A] dark:text-[#F2EFE9] focus:outline-none focus:ring-2 focus:ring-[#C96F43]/40"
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
                className="w-full min-h-[44px] sm:min-h-[42px] px-3 rounded-lg border border-[#D4CEC2] dark:border-[#343A35] bg-[#EBE7DF]/50 dark:bg-[#181A18] text-xs text-[#1A1D1A] dark:text-[#F2EFE9] focus:outline-none focus:ring-2 focus:ring-[#C96F43]/40"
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
                className="w-full min-h-[44px] sm:min-h-[42px] px-3 rounded-lg border border-[#D4CEC2] dark:border-[#343A35] bg-[#EBE7DF]/50 dark:bg-[#181A18] text-xs text-[#1A1D1A] dark:text-[#F2EFE9] focus:outline-none focus:ring-2 focus:ring-[#C96F43]/40"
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
                  className="w-full min-h-[44px] sm:min-h-[42px] px-3 rounded-lg border border-[#D4CEC2] dark:border-[#343A35] bg-[#EBE7DF]/50 dark:bg-[#181A18] text-xs font-mono tabular-nums text-[#1A1D1A] dark:text-[#F2EFE9]"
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
                  className="w-full min-h-[44px] sm:min-h-[42px] px-3 rounded-lg border border-[#D4CEC2] dark:border-[#343A35] bg-[#EBE7DF]/50 dark:bg-[#181A18] text-xs font-mono tabular-nums text-[#1A1D1A] dark:text-[#F2EFE9]"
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
                className="min-h-[44px] sm:min-h-[34px] px-3 rounded-lg border border-[#D4CEC2] dark:border-[#343A35] hover:bg-[#EBE7DF] dark:hover:bg-[#1E211F] text-xs font-semibold text-[#1A1D1A] dark:text-[#F2EFE9] inline-flex items-center gap-1 whitespace-nowrap"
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
                      className="flex-1 min-h-[44px] sm:min-h-[38px] px-2.5 rounded-lg border border-[#D4CEC2] dark:border-[#343A35] bg-[#F7F5F0] dark:bg-[#242825] text-xs text-[#1A1D1A] dark:text-[#F2EFE9]"
                    />
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        disabled={idx === 0}
                        onClick={() => moveStep(idx, -1)}
                        aria-label="Move step up"
                        className="min-h-[40px] min-w-[36px] sm:min-h-[34px] sm:min-w-[30px] inline-flex items-center justify-center rounded border border-[#D4CEC2] dark:border-[#343A35] text-[#555B55] dark:text-[#9FA6A0] disabled:opacity-30"
                      >
                        <ArrowUp className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        disabled={idx === items.length - 1}
                        onClick={() => moveStep(idx, 1)}
                        aria-label="Move step down"
                        className="min-h-[40px] min-w-[36px] sm:min-h-[34px] sm:min-w-[30px] inline-flex items-center justify-center rounded border border-[#D4CEC2] dark:border-[#343A35] text-[#555B55] dark:text-[#9FA6A0] disabled:opacity-30"
                      >
                        <ArrowDown className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        disabled={items.length <= 1}
                        onClick={() => removeStep(idx)}
                        aria-label="Remove step"
                        className="min-h-[40px] min-w-[36px] sm:min-h-[34px] sm:min-w-[30px] inline-flex items-center justify-center rounded border border-[#D4CEC2] dark:border-[#343A35] text-[#555B55] hover:text-[#B5473A] disabled:opacity-30"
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
                      className="min-h-[38px] sm:min-h-[34px] px-2.5 rounded-md border border-[#D4CEC2] dark:border-[#343A35] bg-[#F7F5F0] dark:bg-[#242825] text-[11px] text-[#1A1D1A] dark:text-[#F2EFE9]"
                    />
                    <input
                      type="text"
                      value={step.readingLabel || ''}
                      onChange={(e) => updateStep(idx, { readingLabel: e.target.value })}
                      placeholder="Reading label (e.g., Voltage)"
                      className="min-h-[38px] sm:min-h-[34px] px-2.5 rounded-md border border-[#D4CEC2] dark:border-[#343A35] bg-[#F7F5F0] dark:bg-[#242825] text-[11px] text-[#1A1D1A] dark:text-[#F2EFE9]"
                    />
                    <input
                      type="text"
                      value={step.readingUnit || ''}
                      onChange={(e) => updateStep(idx, { readingUnit: e.target.value })}
                      placeholder="Unit (e.g., V, PSI, ft-lb)"
                      className="min-h-[38px] sm:min-h-[34px] px-2.5 rounded-md border border-[#D4CEC2] dark:border-[#343A35] bg-[#F7F5F0] dark:bg-[#242825] text-[11px] font-mono text-[#1A1D1A] dark:text-[#F2EFE9]"
                    />
                  </div>

                  <div className="pl-8">
                    <input
                      type="text"
                      maxLength={240}
                      value={step.guidance || ''}
                      onChange={(e) => updateStep(idx, { guidance: e.target.value })}
                      aria-label={`Guidance or specs for step ${idx + 1}`}
                      placeholder="Guidance, specs, or safety warning (optional, max 240 chars)"
                      className="w-full min-h-[38px] sm:min-h-[34px] px-2.5 rounded-md border border-[#D4CEC2] dark:border-[#343A35] bg-[#F7F5F0] dark:bg-[#242825] text-[11px] text-[#555B55] dark:text-[#9FA6A0] focus:text-[#1A1D1A] dark:focus:text-[#F2EFE9] focus:outline-none focus:ring-2 focus:ring-[#C96F43]/40"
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
            className="min-h-[44px] sm:min-h-[40px] px-4 rounded-lg border border-[#D4CEC2] dark:border-[#343A35] text-xs font-semibold text-[#555B55] dark:text-[#9FA6A0]"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={saving}
            className="min-h-[44px] sm:min-h-[40px] px-4 rounded-lg bg-[#C96F43] hover:bg-[#B05B32] text-white text-xs font-semibold disabled:opacity-50"
          >
            {saving ? 'Saving…' : initial ? 'Save Template' : 'Create Template'}
          </button>
        </div>
      </form>
    </AccessibleModal>
  );
};

/* -------------------------------------------------------------------------- */
/* Starter Presets Modal                                                      */
/* -------------------------------------------------------------------------- */

export interface StarterPresetsModalProps {
  existingTemplates: ChecklistTemplate[];
  onClose: () => void;
  onAddPresets: (presetKeys?: string[]) => Promise<void>;
  onRefreshPreset?: (presetKey: string) => Promise<boolean | void>;
}

export const StarterPresetsModal: React.FC<StarterPresetsModalProps> = ({
  existingTemplates,
  onClose,
  onAddPresets,
  onRefreshPreset,
}) => {
  const [busyKey, setBusyKey] = useState<string | null>(null);

  const presetStates = useMemo(
    () =>
      CHECKLIST_STARTER_PRESETS.map((preset) => {
        const matched = findMatchingTemplateForPreset(preset, existingTemplates);
        const needsUpgrade = matched ? presetNeedsUpgrade(preset, matched) : false;
        return { preset, matched, needsUpgrade };
      }),
    [existingTemplates]
  );

  const missingCount = presetStates.filter((entry) => !entry.matched).length;

  return (
    <AccessibleModal
      open
      onClose={onClose}
      labelledBy="starter-presets-title"
      overlayClassName="print:hidden fixed inset-0 z-50 flex items-center justify-center p-4"
      panelClassName="w-full max-w-2xl max-h-[86vh] flex flex-col rounded-xl border border-[#D4CEC2] dark:border-[#343A35] bg-[#F7F5F0] dark:bg-[#242825] shadow-2xl overflow-hidden"
    >
      <div className="px-5 py-4 border-b border-[#D4CEC2] dark:border-[#343A35] flex items-center justify-between gap-2 shrink-0">
        <div>
          <h3
            id="starter-presets-title"
            className="font-display text-base font-bold text-[#1A1D1A] dark:text-[#F2EFE9]"
          >
            Starter Checklist Presets
          </h3>
          <p className="text-xs text-[#555B55] dark:text-[#9FA6A0]">
            Ready-to-use Escape trailer, seasonal, and tow-vehicle templates — updating a preset preserves past inspection runs.
          </p>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close"
          className="min-h-[44px] min-w-[44px] sm:min-h-[36px] sm:min-w-[36px] inline-flex items-center justify-center rounded-lg text-[#555B55] hover:text-[#1A1D1A] dark:text-[#9FA6A0]"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <div className="flex-1 overflow-y-auto divide-y divide-[#D4CEC2] dark:divide-[#343A35]">
        {presetStates.map(({ preset, matched, needsUpgrade }) => {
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
                  {preset.intervalKm ? ` · Every ${preset.intervalKm.toLocaleString()} km` : ''}
                </div>
              </div>
              <div className="shrink-0">
                {matched && needsUpgrade && onRefreshPreset ? (
                  <button
                    type="button"
                    disabled={busyKey !== null}
                    title="Updates template steps & specs in place without affecting past inspection runs"
                    onClick={async () => {
                      setBusyKey(preset.key);
                      try {
                        await onRefreshPreset(preset.key);
                      } finally {
                        setBusyKey(null);
                      }
                    }}
                    className="min-h-[44px] sm:min-h-[38px] px-3.5 rounded-lg border border-[#C96F43]/50 bg-[#C96F43]/10 hover:bg-[#C96F43]/20 text-xs font-semibold text-[#C96F43] inline-flex items-center gap-1.5 whitespace-nowrap disabled:opacity-50 transition-colors"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    {busyKey === preset.key ? 'Updating…' : 'Refresh Preset Details'}
                  </button>
                ) : matched ? (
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
                    className="min-h-[44px] sm:min-h-[38px] px-3.5 rounded-lg border border-[#D4CEC2] dark:border-[#343A35] hover:bg-[#EBE7DF] dark:hover:bg-[#1E211F] text-xs font-semibold text-[#1A1D1A] dark:text-[#F2EFE9] whitespace-nowrap disabled:opacity-50"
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
          className="min-h-[44px] sm:min-h-[40px] px-4 rounded-lg border border-[#D4CEC2] dark:border-[#343A35] text-xs font-semibold text-[#555B55] dark:text-[#9FA6A0]"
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
            className="min-h-[44px] sm:min-h-[40px] px-4 rounded-lg bg-[#C96F43] hover:bg-[#B05B32] text-white text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap disabled:opacity-50"
          >
            <Sparkles className="w-3.5 h-3.5" />
            Add All Missing ({missingCount})
          </button>
        )}
      </div>
    </AccessibleModal>
  );
};
