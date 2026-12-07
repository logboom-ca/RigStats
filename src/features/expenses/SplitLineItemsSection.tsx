import React from 'react';
import { ListPlus, Plus, Split, Trash2 } from 'lucide-react';
import { getOperatingSubCategoriesForAsset } from '../../data/expenseTaxonomy';
import type {
  CurrencyCode,
  ExpenseType,
  MaintenancePlanItem,
  TrailerType,
  VehicleType,
  WheelPosition,
} from '../../types';
import { MaintenanceTaxonomyPicker } from './MaintenanceTaxonomyPicker';

export interface LineItemDraftRow {
  id: string;
  label: string;
  subCategory: string;
  positions: WheelPosition[];
  amount: string;
  maintenancePlanId: string;
  notes: string;
}

interface SplitLineItemsSectionProps {
  type: Exclude<ExpenseType, 'fuel'>;
  inputClass: string;
  currency: CurrencyCode;
  totalCost: string;
  splitEnabled: boolean;
  onToggleSplit: (enabled: boolean) => void;
  lineItems: LineItemDraftRow[];
  onAddLineItem: () => void;
  onUpdateLineItem: (id: string, patch: Partial<LineItemDraftRow>) => void;
  onRemoveLineItem: (id: string) => void;
  autoSumTotal: boolean;
  onSyncTotalToSum: () => void;
  vehiclePlans: MaintenancePlanItem[];
  assetType?: VehicleType;
  trailerType?: TrailerType;
}

export const SplitLineItemsSection: React.FC<SplitLineItemsSectionProps> = ({
  type,
  inputClass,
  currency,
  totalCost,
  splitEnabled,
  onToggleSplit,
  lineItems,
  onAddLineItem,
  onUpdateLineItem,
  onRemoveLineItem,
  autoSumTotal,
  onSyncTotalToSum,
  vehiclePlans,
  assetType = 'vehicle',
  trailerType,
}) => {
  if (type !== 'maintenance' && type !== 'operating') return null;

  const operatingSubCategories = getOperatingSubCategoriesForAsset({ assetType, trailerType });
  const isTrailer = assetType === 'trailer';

  const allocatedSum = lineItems.reduce((acc, row) => {
    const val = parseFloat(row.amount);
    return acc + (Number.isFinite(val) && val >= 0 ? val : 0);
  }, 0);
  const parsedTotal = parseFloat(totalCost);
  const hasReceiptTotal = Number.isFinite(parsedTotal) && parsedTotal > 0;
  const delta = hasReceiptTotal ? Number((parsedTotal - allocatedSum).toFixed(2)) : 0;
  const isExact = hasReceiptTotal && Math.abs(delta) <= 0.005;

  return (
    <div className="rounded-lg border border-[#D4CEC2] dark:border-[#343A35] bg-[#EBE7DF]/50 dark:bg-[#181A18]/50 p-3 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <Split className="w-4 h-4 text-[#C96F43] shrink-0" />
          <div className="min-w-0">
            <span className="text-xs font-semibold text-[#1A1D1A] dark:text-[#F2EFE9]">
              Split into Line Items
            </span>
            <span className="block text-[11px] text-[#555B55] dark:text-[#9FA6A0]">
              Itemize multi-part shop invoices or bundled accessories on one receipt
            </span>
          </div>
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={splitEnabled}
          onClick={() => onToggleSplit(!splitEnabled)}
          className={`min-h-[34px] px-3 rounded-md border text-xs font-semibold transition-colors shrink-0 ${
            splitEnabled
              ? 'border-[#C96F43] bg-[#C96F43] text-white'
              : 'border-[#D4CEC2] dark:border-[#343A35] bg-[#F7F5F0] dark:bg-[#242825] text-[#1A1D1A] dark:text-[#F2EFE9] hover:border-[#C96F43]'
          }`}
        >
          {splitEnabled ? `Split On (${lineItems.length})` : 'Split Receipt'}
        </button>
      </div>

      {splitEnabled && (
        <div className="space-y-2.5 pt-2 border-t border-[#D4CEC2]/70 dark:border-[#343A35]/70">
          <div className="space-y-2">
            {lineItems.map((row, idx) => {
              const hasLegacyOperatingSub =
                type === 'operating' &&
                Boolean(row.subCategory) &&
                !operatingSubCategories.includes(row.subCategory);

              return (
                <div
                  key={row.id}
                  className="rounded-lg border border-[#D4CEC2] dark:border-[#343A35] bg-[#F7F5F0] dark:bg-[#242825] p-2.5 space-y-2"
                >
                  <div className="grid grid-cols-12 gap-2 items-center">
                    <div
                      className={
                        type === 'maintenance'
                          ? 'col-span-12 sm:col-span-7'
                          : 'col-span-12 sm:col-span-5'
                      }
                    >
                      <label
                        htmlFor={`li-label-${row.id}`}
                        className="block text-[10px] font-medium text-[#555B55] dark:text-[#9FA6A0] mb-0.5"
                      >
                        Item #{idx + 1} Description
                      </label>
                      <input
                        id={`li-label-${row.id}`}
                        type="text"
                        maxLength={120}
                        placeholder={
                          type === 'maintenance'
                            ? isTrailer
                              ? 'e.g. Electric Brake Shoes & Bearings'
                              : 'e.g. Front Brake Pads & Rotors'
                            : isTrailer
                            ? 'e.g. Wheel Chocks & Leveling Blocks'
                            : 'e.g. All-Weather Floor Mats'
                        }
                        value={row.label}
                        onChange={(e) => onUpdateLineItem(row.id, { label: e.target.value })}
                        className={`${inputClass} h-9 text-xs`}
                      />
                    </div>

                    {type === 'operating' && (
                      <div className="col-span-7 sm:col-span-3">
                        <label
                          htmlFor={`li-cat-${row.id}`}
                          className="block text-[10px] font-medium text-[#555B55] dark:text-[#9FA6A0] mb-0.5"
                        >
                          Category
                        </label>
                        <select
                          id={`li-cat-${row.id}`}
                          value={row.subCategory}
                          onChange={(e) =>
                            onUpdateLineItem(row.id, { subCategory: e.target.value, positions: [] })
                          }
                          className={`${inputClass} h-9 text-xs`}
                        >
                          {hasLegacyOperatingSub && (
                            <option value={row.subCategory}>{row.subCategory} (Legacy)</option>
                          )}
                          {operatingSubCategories.map((cat) => (
                            <option key={cat} value={cat}>
                              {cat}
                            </option>
                          ))}
                        </select>
                      </div>
                    )}

                    <div
                      className={
                        type === 'maintenance'
                          ? 'col-span-10 sm:col-span-4'
                          : 'col-span-4 sm:col-span-3'
                      }
                    >
                      <label
                        htmlFor={`li-amt-${row.id}`}
                        className="block text-[10px] font-medium text-[#555B55] dark:text-[#9FA6A0] mb-0.5"
                      >
                        Amount ({currency})
                      </label>
                      <input
                        id={`li-amt-${row.id}`}
                        type="number"
                        inputMode="decimal"
                        step="0.01"
                        min="0"
                        placeholder="0.00"
                        value={row.amount}
                        onChange={(e) => onUpdateLineItem(row.id, { amount: e.target.value })}
                        className={`${inputClass} h-9 text-xs font-mono tabular-nums`}
                      />
                    </div>

                    <div className="col-span-2 sm:col-span-1 flex justify-end self-end">
                      <button
                        type="button"
                        onClick={() => onRemoveLineItem(row.id)}
                        aria-label={`Remove line item ${idx + 1}`}
                        className="min-h-[36px] min-w-[32px] flex items-center justify-center rounded-md text-[#555B55] dark:text-[#9FA6A0] hover:text-[#B8432E] dark:hover:text-[#F07E68] hover:bg-[#E3DED4]/70 dark:hover:bg-[#1E211F]"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>

                  {type === 'maintenance' && (
                    <MaintenanceTaxonomyPicker
                      subCategory={row.subCategory}
                      positions={row.positions}
                      onChange={(nextSubCategory, nextPositions) =>
                        onUpdateLineItem(row.id, {
                          subCategory: nextSubCategory,
                          positions: nextPositions,
                        })
                      }
                      inputClass={inputClass}
                      inlineRow
                      idPrefix={`li-${row.id}`}
                      assetType={assetType}
                      trailerType={trailerType}
                    />
                  )}

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {type === 'maintenance' && vehiclePlans.length > 0 && (
                      <div>
                        <label
                          htmlFor={`li-plan-${row.id}`}
                          className="block text-[10px] font-medium text-[#555B55] dark:text-[#9FA6A0] mb-0.5"
                        >
                          Link Maintenance Plan (Optional)
                        </label>
                        <select
                          id={`li-plan-${row.id}`}
                          value={row.maintenancePlanId}
                          onChange={(e) =>
                            onUpdateLineItem(row.id, { maintenancePlanId: e.target.value })
                          }
                          className={`${inputClass} h-9 text-xs`}
                        >
                          <option value="">No linked schedule item</option>
                          {vehiclePlans.map((plan) => (
                            <option key={plan.id} value={plan.id}>
                              {plan.title}
                            </option>
                          ))}
                        </select>
                      </div>
                    )}

                    <div
                      className={
                        type === 'maintenance' && vehiclePlans.length > 0 ? '' : 'sm:col-span-2'
                      }
                    >
                      <label
                        htmlFor={`li-notes-${row.id}`}
                        className="block text-[10px] font-medium text-[#555B55] dark:text-[#9FA6A0] mb-0.5"
                      >
                        Line Note (Optional)
                      </label>
                      <input
                        id={`li-notes-${row.id}`}
                        type="text"
                        maxLength={250}
                        placeholder="Part number, brand, warranty note…"
                        value={row.notes}
                        onChange={(e) => onUpdateLineItem(row.id, { notes: e.target.value })}
                        className={`${inputClass} h-9 text-xs`}
                      />
                    </div>
                  </div>
                </div>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <button
              type="button"
              onClick={onAddLineItem}
              className="min-h-[36px] inline-flex items-center gap-1.5 px-3 rounded-md border border-[#D4CEC2] dark:border-[#343A35] bg-[#F7F5F0] dark:bg-[#242825] hover:border-[#C96F43] text-xs font-medium text-[#1A1D1A] dark:text-[#F2EFE9] transition-colors"
            >
              <Plus className="w-3.5 h-3.5 text-[#C96F43]" />
              <span>Add Line Item</span>
            </button>

            <div className="flex flex-wrap items-center gap-2 text-xs font-mono tabular-nums">
              {autoSumTotal ? (
                <span className="inline-flex items-center gap-1.5 text-[#555B55] dark:text-[#9FA6A0]">
                  <ListPlus className="w-3.5 h-3.5 text-[#87968D]" />
                  <span>
                    Auto-sum:{' '}
                    <strong className="text-[#1A1D1A] dark:text-[#F2EFE9]">
                      ${allocatedSum.toFixed(2)}
                    </strong>
                  </span>
                </span>
              ) : hasReceiptTotal ? (
                <>
                  <span
                    className={
                      isExact
                        ? 'text-[#5C6B63] dark:text-[#87968D]'
                        : delta < 0
                        ? 'text-[#B8432E] dark:text-[#F07E68]'
                        : 'text-[#C96F43]'
                    }
                  >
                    Allocated: ${allocatedSum.toFixed(2)} / ${parsedTotal.toFixed(2)}
                    {isExact
                      ? ' · Exact match'
                      : delta > 0
                      ? ` · $${delta.toFixed(2)} unallocated / tax`
                      : ` · Over by $${Math.abs(delta).toFixed(2)}`}
                  </span>
                  {!isExact && (
                    <button
                      type="button"
                      onClick={onSyncTotalToSum}
                      className="min-h-[28px] px-2 rounded border border-[#C96F43]/50 bg-[#C96F43]/10 text-[11px] font-sans font-semibold text-[#C96F43] hover:bg-[#C96F43]/20"
                    >
                      Set Total to ${allocatedSum.toFixed(2)}
                    </button>
                  )}
                </>
              ) : (
                <span className="text-[#555B55] dark:text-[#9FA6A0]">
                  Sum: ${allocatedSum.toFixed(2)}
                </span>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
