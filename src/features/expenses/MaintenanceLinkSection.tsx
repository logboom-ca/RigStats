import React from 'react';
import { CalendarClock, ChevronDown, ChevronUp } from 'lucide-react';
import { IsoDateInput } from '../../components/IsoDateInput';
import {
  addMonthsToIsoDate,
  clearQuickFillPresetsFromNotes,
  isQuickFillPresetSelected,
  toggleQuickFillPresetInNotes,
} from '../../utils/calculations';
import {
  INSURANCE_SUBCATEGORIES,
  OPERATING_SUBCATEGORIES,
  isAccessorySubCategory,
  isConsumableSubCategory,
} from '../../data/expenseTaxonomy';
import {
  ACCESSORY_ITEM_PRESETS,
  CONSUMABLE_ITEM_PRESETS,
  CURRENCY_CODES,
  ISSUE_SEVERITY_META,
  type CurrencyCode,
  type ExpenseType,
  type MaintenancePlanItem,
  type VehicleIssue,
  type WheelPosition,
} from '../../types';
import { MaintenanceTaxonomyPicker } from './MaintenanceTaxonomyPicker';
import { SplitLineItemsSection, type LineItemDraftRow } from './SplitLineItemsSection';

interface MaintenanceLinkSectionProps {
  compact: boolean;
  inputClass: string;
  date: string;
  type: Exclude<ExpenseType, 'fuel'>;
  subCategory: string;
  setSubCategory: (v: string) => void;
  positions: WheelPosition[];
  setPositions: (v: WheelPosition[]) => void;
  currency: CurrencyCode;
  setCurrency: (c: CurrencyCode) => void;
  totalCost: string;
  setTotalCost: (v: string) => void;
  notes: string;
  setNotes: (v: string) => void;
  odometer: string;
  latestOdoHint: number;
  vehiclePlans: MaintenancePlanItem[];
  selectedPlanIds: string[];
  setSelectedPlanIds: React.Dispatch<React.SetStateAction<string[]>>;
  openIssuesForVehicle: VehicleIssue[];
  selectedIssueIds: string[];
  setSelectedIssueIds: React.Dispatch<React.SetStateAction<string[]>>;
  showIntervalSection: boolean;
  setShowIntervalSection: React.Dispatch<React.SetStateAction<boolean>>;
  nextDueOdometer: string;
  setNextDueOdometer: (v: string) => void;
  nextDueDate: string;
  setNextDueDate: (v: string) => void;
  warrantyExpires: string;
  setWarrantyExpires: (v: string) => void;
  coverageMonths: string;
  setCoverageMonths: (v: string) => void;
  splitEnabled: boolean;
  onToggleSplit: (enabled: boolean) => void;
  lineItems: LineItemDraftRow[];
  onAddLineItem: () => void;
  onUpdateLineItem: (id: string, patch: Partial<LineItemDraftRow>) => void;
  onRemoveLineItem: (id: string) => void;
  autoSumTotal: boolean;
  onSyncTotalToSum: () => void;
}

export const MaintenanceLinkSection: React.FC<MaintenanceLinkSectionProps> = ({
  compact,
  inputClass,
  date,
  type,
  subCategory,
  setSubCategory,
  positions,
  setPositions,
  currency,
  setCurrency,
  totalCost,
  setTotalCost,
  notes,
  setNotes,
  odometer,
  latestOdoHint,
  vehiclePlans,
  selectedPlanIds,
  setSelectedPlanIds,
  openIssuesForVehicle,
  selectedIssueIds,
  setSelectedIssueIds,
  showIntervalSection,
  setShowIntervalSection,
  nextDueOdometer,
  setNextDueOdometer,
  nextDueDate,
  setNextDueDate,
  warrantyExpires,
  setWarrantyExpires,
  coverageMonths,
  setCoverageMonths,
  splitEnabled,
  onToggleSplit,
  lineItems,
  onAddLineItem,
  onUpdateLineItem,
  onRemoveLineItem,
  autoSumTotal,
  onSyncTotalToSum,
}) => {
  const flatSubCategories =
    type === 'insurance' ? INSURANCE_SUBCATEGORIES : OPERATING_SUBCATEGORIES;
  const hasLegacyFlatSubCategory =
    type !== 'maintenance' &&
    Boolean(subCategory) &&
    !(flatSubCategories as readonly string[]).includes(subCategory);

  const totalCostBlock = (
    <div>
      <div className="flex items-center justify-between gap-2 mb-1.5">
        <label
          htmlFor="exp-cost-other"
          className="text-xs font-medium text-[#555B55] dark:text-[#9FA6A0]"
        >
          Total Cost
        </label>
        <div className="inline-flex rounded-md bg-[#E3DED4] dark:bg-[#1E211F] p-0.5">
          {CURRENCY_CODES.map((code) => (
            <button
              key={code}
              type="button"
              onClick={() => setCurrency(code)}
              className={`min-h-[28px] px-2 py-0.5 rounded text-[11px] font-mono font-semibold transition-colors ${
                currency === code
                  ? 'bg-[#F7F5F0] dark:bg-[#242825] text-[#1A1D1A] dark:text-[#F2EFE9]'
                  : 'text-[#555B55] dark:text-[#9FA6A0]'
              }`}
            >
              {code}
            </button>
          ))}
        </div>
      </div>
      <input
        id="exp-cost-other"
        type="number"
        inputMode="decimal"
        step="0.01"
        min="0"
        required
        placeholder="145.00"
        value={totalCost}
        onChange={(e) => setTotalCost(e.target.value)}
        className={`${inputClass} ${compact ? 'h-11 text-sm' : 'h-12 text-base'} font-mono font-semibold tabular-nums`}
      />
    </div>
  );

  return (
    <div className="space-y-3 pt-1">
      {type === 'maintenance' ? (
        <div className="space-y-3">
          <MaintenanceTaxonomyPicker
            subCategory={subCategory}
            positions={positions}
            onChange={(nextSub, nextPos) => {
              setSubCategory(nextSub);
              setPositions(nextPos);
            }}
            inputClass={inputClass}
            compact={compact}
            idPrefix="exp-maint"
          />
          {totalCostBlock}
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label
              htmlFor="exp-subcat"
              className="block text-xs font-medium text-[#555B55] dark:text-[#9FA6A0] mb-1.5"
            >
              Sub-Category
            </label>
            <select
              id="exp-subcat"
              value={subCategory}
              onChange={(e) => setSubCategory(e.target.value)}
              className={`${inputClass} ${compact ? 'h-11 text-sm' : 'h-12 text-base'}`}
            >
              {hasLegacyFlatSubCategory && (
                <option value={subCategory}>{subCategory} (Legacy)</option>
              )}
              {flatSubCategories.map((cat) => (
                <option key={cat} value={cat}>
                  {cat}
                </option>
              ))}
            </select>
          </div>
          {totalCostBlock}
        </div>
      )}

      {/* Optional Split Line Items (Maintenance & Operating) */}
      {(type === 'maintenance' || type === 'operating') && (
        <SplitLineItemsSection
          type={type}
          inputClass={inputClass}
          currency={currency}
          totalCost={totalCost}
          splitEnabled={splitEnabled}
          onToggleSplit={onToggleSplit}
          lineItems={lineItems}
          onAddLineItem={onAddLineItem}
          onUpdateLineItem={onUpdateLineItem}
          onRemoveLineItem={onRemoveLineItem}
          autoSumTotal={autoSumTotal}
          onSyncTotalToSum={onSyncTotalToSum}
          vehiclePlans={vehiclePlans}
        />
      )}

      {/* 1-Tap Toggleable Quick-Fill Item Presets for Accessories & Upgrades / Consumables */}
      {((type === 'operating' && isAccessorySubCategory(subCategory)) ||
        (type === 'maintenance' && isConsumableSubCategory(subCategory))) && (() => {
        const activePresets =
          type === 'operating' ? ACCESSORY_ITEM_PRESETS : CONSUMABLE_ITEM_PRESETS;
        const selectedCount = activePresets.filter((preset) =>
          isQuickFillPresetSelected(notes, preset)
        ).length;

        return (
          <div className="rounded-lg border border-[#D4CEC2] dark:border-[#343A35] bg-[#EBE7DF]/45 dark:bg-[#181A18]/45 p-3 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-medium text-[#1A1D1A] dark:text-[#F2EFE9]">
                {type === 'operating'
                  ? 'Quick-Fill Accessory / Upgrade'
                  : 'Quick-Fill Consumable Item'}
              </span>
              <div className="flex items-center gap-2">
                <span className="text-[11px] text-[#555B55] dark:text-[#9FA6A0]">
                  Tap to toggle tags
                </span>
                {selectedCount > 0 && (
                  <button
                    type="button"
                    onClick={() => setNotes(clearQuickFillPresetsFromNotes(notes, activePresets))}
                    className="text-[11px] font-semibold text-[#C96F43] hover:underline"
                  >
                    Clear
                  </button>
                )}
              </div>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {activePresets.map((preset) => {
                const selected = isQuickFillPresetSelected(notes, preset);
                return (
                  <button
                    key={preset}
                    type="button"
                    aria-pressed={selected}
                    onClick={() => setNotes(toggleQuickFillPresetInNotes(notes, preset))}
                    className={`min-h-[36px] px-2.5 py-1 rounded-md border text-xs font-medium transition-colors ${
                      selected
                        ? 'border-[#C96F43] bg-[#C96F43]/15 text-[#C96F43]'
                        : 'border-[#D4CEC2] dark:border-[#343A35] bg-[#F7F5F0] dark:bg-[#242825] text-[#1A1D1A] dark:text-[#F2EFE9] hover:border-[#87968D]'
                    }`}
                  >
                    {preset}
                  </button>
                );
              })}
            </div>
          </div>
        );
      })()}

      {/* Multi-Select Maintenance Plans */}
      {type === 'maintenance' && vehiclePlans.length > 0 && (
        <div className="rounded-lg border border-[#D4CEC2] dark:border-[#343A35] bg-[#EBE7DF]/50 dark:bg-[#181A18]/50 p-3 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-[#1A1D1A] dark:text-[#F2EFE9]">
              Mark Schedule Items Completed (Auto-Sync)
            </span>
            {selectedPlanIds.length > 0 && (
              <span className="text-[11px] font-mono text-[#C96F43] font-semibold">
                {selectedPlanIds.length} selected
              </span>
            )}
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 max-h-40 overflow-y-auto pr-1">
            {vehiclePlans.map((plan) => {
              const checked = selectedPlanIds.includes(plan.id);
              return (
                <label
                  key={plan.id}
                  className={`flex items-center gap-2 min-h-[40px] px-2.5 py-2 rounded-md border text-xs cursor-pointer transition-colors ${
                    checked
                      ? 'border-[#C96F43] bg-[#C96F43]/12 text-[#1A1D1A] dark:text-[#F2EFE9]'
                      : 'border-[#D4CEC2] dark:border-[#343A35] bg-[#F7F5F0] dark:bg-[#242825] text-[#555B55] dark:text-[#9FA6A0]'
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() =>
                      setSelectedPlanIds((prev) =>
                        prev.includes(plan.id)
                          ? prev.filter((id) => id !== plan.id)
                          : [...prev, plan.id]
                      )
                    }
                    className="w-4 h-4 accent-[#C96F43] shrink-0"
                  />
                  <span className="truncate font-medium">{plan.title}</span>
                </label>
              );
            })}
          </div>
        </div>
      )}

      {/* Resolve Open Vehicle Issues */}
      {type === 'maintenance' && openIssuesForVehicle.length > 0 && (
        <div className="rounded-lg border border-[#C96F43]/45 bg-[#C96F43]/8 p-3 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-[#1A1D1A] dark:text-[#F2EFE9]">
              Resolve Open Issues (Auto-Close &amp; Link on Save)
            </span>
            {selectedIssueIds.length > 0 && (
              <span className="text-[11px] font-mono text-[#C96F43] font-semibold">
                {selectedIssueIds.length} selected
              </span>
            )}
          </div>
          <div className="space-y-1.5 max-h-40 overflow-y-auto pr-1">
            {openIssuesForVehicle.map((issue) => {
              const checked = selectedIssueIds.includes(issue.id);
              return (
                <label
                  key={issue.id}
                  className={`flex items-center gap-2 min-h-[40px] px-2.5 py-2 rounded-md border text-xs cursor-pointer transition-colors ${
                    checked
                      ? 'border-[#C96F43] bg-[#F7F5F0] dark:bg-[#242825] text-[#1A1D1A] dark:text-[#F2EFE9]'
                      : 'border-[#D4CEC2] dark:border-[#343A35] bg-[#F7F5F0]/80 dark:bg-[#242825]/80 text-[#555B55] dark:text-[#9FA6A0]'
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() =>
                      setSelectedIssueIds((prev) =>
                        prev.includes(issue.id)
                          ? prev.filter((id) => id !== issue.id)
                          : [...prev, issue.id]
                      )
                    }
                    className="w-4 h-4 accent-[#C96F43] shrink-0"
                  />
                  <span className="truncate font-medium flex-1">{issue.title}</span>
                  <span className="text-[11px] font-mono text-[#555B55] dark:text-[#9FA6A0] shrink-0">
                    {ISSUE_SEVERITY_META[issue.severity].label} · {issue.reportedDate}
                  </span>
                </label>
              );
            })}
          </div>
        </div>
      )}

      {/* Interval & Warranty Tracking */}
      {type === 'maintenance' && (
        <div className="rounded-lg border border-[#D4CEC2] dark:border-[#343A35] bg-[#EBE7DF]/50 dark:bg-[#181A18]/50 p-3 space-y-3">
          <button
            type="button"
            onClick={() => setShowIntervalSection((prev) => !prev)}
            className="w-full min-h-[36px] flex items-center justify-between gap-2 text-left"
          >
            <div className="min-w-0">
              <span className="text-xs font-semibold text-[#1A1D1A] dark:text-[#F2EFE9]">
                Interval &amp; Warranty Tracking (Optional)
              </span>
              <span className="block text-[11px] text-[#555B55] dark:text-[#9FA6A0]">
                {nextDueOdometer || nextDueDate || warrantyExpires
                  ? [
                      nextDueOdometer
                        ? `Due at ${Number(nextDueOdometer).toLocaleString()} km`
                        : null,
                      nextDueDate ? `Due ${nextDueDate}` : null,
                      warrantyExpires ? `Warranty until ${warrantyExpires}` : null,
                    ]
                      .filter(Boolean)
                      .join(' · ')
                  : 'Set next service odometer, due date, or part/labour warranty'}
              </span>
            </div>
            {showIntervalSection ? (
              <ChevronUp className="w-4 h-4 text-[#555B55] dark:text-[#9FA6A0] shrink-0" />
            ) : (
              <ChevronDown className="w-4 h-4 text-[#555B55] dark:text-[#9FA6A0] shrink-0" />
            )}
          </button>

          {showIntervalSection && (
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 pt-2 border-t border-[#D4CEC2]/70 dark:border-[#343A35]/70">
              <div>
                <label
                  htmlFor="exp-next-due-odo"
                  className="block text-[11px] font-medium text-[#555B55] dark:text-[#9FA6A0] mb-1"
                >
                  Next Service Due Odometer (km)
                </label>
                <input
                  id="exp-next-due-odo"
                  type="number"
                  inputMode="numeric"
                  min="1"
                  step="1"
                  placeholder={
                    odometer.trim() && Number.isFinite(parseInt(odometer, 10))
                      ? `e.g. ${(parseInt(odometer, 10) + 8000).toLocaleString()}`
                      : latestOdoHint > 0
                      ? `e.g. ${(latestOdoHint + 8000).toLocaleString()}`
                      : 'Odometer + 8,000 km'
                  }
                  value={nextDueOdometer}
                  onChange={(e) => setNextDueOdometer(e.target.value)}
                  className={`${inputClass} min-h-[44px] sm:min-h-[40px] text-sm font-mono tabular-nums`}
                />
              </div>

              <div>
                <label
                  htmlFor="exp-next-due-date"
                  className="block text-[11px] font-medium text-[#555B55] dark:text-[#9FA6A0] mb-1"
                >
                  Next Service Due Date
                </label>
                <IsoDateInput
                  id="exp-next-due-date"
                  ariaLabel="Next Service Due Date (yyyy-mm-dd)"
                  value={nextDueDate}
                  onChange={setNextDueDate}
                  className={`${inputClass} h-11 sm:h-10 text-sm`}
                />
              </div>

              <div>
                <label
                  htmlFor="exp-warranty-exp"
                  className="block text-[11px] font-medium text-[#555B55] dark:text-[#9FA6A0] mb-1"
                >
                  Warranty Expiration Date
                </label>
                <IsoDateInput
                  id="exp-warranty-exp"
                  ariaLabel="Warranty Expiration Date (yyyy-mm-dd)"
                  value={warrantyExpires}
                  onChange={setWarrantyExpires}
                  className={`${inputClass} h-11 sm:h-10 text-sm`}
                />
              </div>
            </div>
          )}
        </div>
      )}

      {/* Coverage Period & Renewal Expiry Reminder (Insurance Only) */}
      {type === 'insurance' && (() => {
        const isRegistration = /registration|licen[cs]ing|plate|permit/i.test(subCategory || '');
        const parsedMonths = parseInt(coverageMonths, 10);
        const autoExpiryPreview =
          Number.isFinite(parsedMonths) && parsedMonths >= 1 && date
            ? addMonthsToIsoDate(date, Math.min(60, parsedMonths))
            : null;
        const expiryLabel = isRegistration
          ? 'Registration Expiry Date'
          : 'Policy Expiry / Renewal Date';

        const applyMonthsQuick = (months: number) => {
          setCoverageMonths(String(months));
          if (date) {
            const computed = addMonthsToIsoDate(date, months);
            if (computed) setNextDueDate(computed);
          }
        };

        return (
          <div className="rounded-lg border border-[#D4CEC2] dark:border-[#343A35] bg-[#EBE7DF]/50 dark:bg-[#181A18]/50 p-3 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#1A1D1A] dark:text-[#F2EFE9]">
                <CalendarClock className="w-3.5 h-3.5 text-[#C96F43] shrink-0" />
                {isRegistration
                  ? 'Registration Coverage & Expiry Reminder'
                  : 'Policy Coverage & Renewal Reminder'}
              </span>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => applyMonthsQuick(6)}
                  className="min-h-[28px] px-2 rounded border border-[#D4CEC2] dark:border-[#343A35] bg-[#F7F5F0] dark:bg-[#242825] hover:border-[#C96F43] text-[11px] font-mono font-medium text-[#1A1D1A] dark:text-[#F2EFE9] transition-colors"
                >
                  +6 mo
                </button>
                <button
                  type="button"
                  onClick={() => applyMonthsQuick(12)}
                  className="min-h-[28px] px-2 rounded border border-[#D4CEC2] dark:border-[#343A35] bg-[#F7F5F0] dark:bg-[#242825] hover:border-[#C96F43] text-[11px] font-mono font-medium text-[#1A1D1A] dark:text-[#F2EFE9] transition-colors"
                >
                  +12 mo
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label
                  htmlFor="exp-renewal-expiry"
                  className="block text-[11px] font-medium text-[#555B55] dark:text-[#9FA6A0] mb-1"
                >
                  {expiryLabel}
                </label>
                <IsoDateInput
                  id="exp-renewal-expiry"
                  ariaLabel={`${expiryLabel} (yyyy-mm-dd)`}
                  value={nextDueDate}
                  onChange={setNextDueDate}
                  className={`${inputClass} ${compact ? 'h-11 text-sm' : 'h-12 text-base'}`}
                />
              </div>

              <div>
                <label
                  htmlFor="exp-coverage"
                  className="block text-[11px] font-medium text-[#555B55] dark:text-[#9FA6A0] mb-1"
                >
                  Coverage Term (months · amortizes charts)
                </label>
                <input
                  id="exp-coverage"
                  type="number"
                  inputMode="numeric"
                  min="1"
                  max="60"
                  placeholder="e.g. 12 for annual policy"
                  value={coverageMonths}
                  onChange={(e) => setCoverageMonths(e.target.value)}
                  className={`${inputClass} ${compact ? 'h-11 text-base sm:text-sm' : 'h-12 text-base'} font-mono tabular-nums`}
                />
              </div>
            </div>

            <p className="text-[11px] text-[#555B55] dark:text-[#9FA6A0]">
              {nextDueDate.trim() ? (
                <>
                  Dashboard &amp; browser reminder alerts will flag this{' '}
                  <strong className="font-mono text-[#1A1D1A] dark:text-[#F2EFE9]">
                    30 days before {nextDueDate.trim()}
                  </strong>
                  .
                </>
              ) : autoExpiryPreview ? (
                <>
                  No exact date set — RigStats will automatically remind you based on{' '}
                  <strong className="font-mono text-[#1A1D1A] dark:text-[#F2EFE9]">
                    {autoExpiryPreview}
                  </strong>{' '}
                  ({parsedMonths} mo from entry date).
                </>
              ) : (
                'Set an expiry date (or coverage term) to get Dashboard & browser renewal alerts 30 days before expiration.'
              )}
            </p>
          </div>
        );
      })()}
    </div>
  );
};
