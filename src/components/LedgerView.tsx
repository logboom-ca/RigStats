import React, { Suspense, lazy, useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { useWindowVirtualizer } from '@tanstack/react-virtual';
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  CalendarClock,
  Caravan,
  CheckSquare,
  ChevronDown,
  ChevronUp,
  Clock,
  Download,
  Edit3,
  FileEdit,
  FileJson,
  FileText,
  Gauge,
  ListTree,
  MapPin,
  Mountain,
  Paperclip,
  Route,
  Search,
  ShieldCheck,
  SlidersHorizontal,
  Tag,
  Trash2,
  Truck,
  X,
} from 'lucide-react';
import { useFleet } from '../context/FleetContext';
import { useRecords } from '../context/RecordsContext';
import { useUiPreferences } from '../context/SyncContext';
import { ViewLoadingSkeleton } from './ViewLoadingSkeleton';

const BulkEditExpensesModal = lazy(() =>
  import('./BulkEditExpensesModal').then((m) => ({ default: m.BulkEditExpensesModal }))
);
const LedgerSpreadsheetEditor = lazy(() =>
  import('./LedgerSpreadsheetEditor').then((m) => ({ default: m.LedgerSpreadsheetEditor }))
);
const ReceiptViewerModal = lazy(() =>
  import('./ReceiptViewerModal').then((m) => ({ default: m.ReceiptViewerModal }))
);
import {
  detectFuelAnomalies,
  exportExpensesToCsv,
  formatCurrency,
  formatNumber,
  formatPricePerLitre,
  getEffectiveRenewalExpiryDate,
  triggerFileDownload,
} from '../utils/calculations';
import { formatCoordinates } from '../utils/telemetry';
import { resolveCoordinatesOffline } from '../data/locationCatalog';
import { formatExpenseSubCategoryDisplay } from '../data/expenseTaxonomy';
import {
  CATEGORY_META,
  type Expense,
  type ExpenseBatchRowPatch,
  type ExpenseBulkEditPatch,
  type ExpenseType,
  type FuelAnomaly,
  type MaintenancePlanItem,
  type Trip,
  type Vehicle,
} from '../types';

interface LedgerViewProps {
  onEditExpense: (expense: Expense) => void;
}

type SortKey = 'date' | 'odometer' | 'totalCost' | 'type';
type QuickFlagFilter = 'towing' | 'offRoad' | 'missed' | 'review' | 'usd';
type ViewportMode = 'mobile' | 'tablet' | 'desktop';

function getViewportMode(): ViewportMode {
  if (typeof window === 'undefined') return 'desktop';
  if (window.innerWidth >= 1024) return 'desktop';
  if (window.innerWidth >= 768) return 'tablet';
  return 'mobile';
}

function useViewportMode(): ViewportMode {
  const [mode, setMode] = useState<ViewportMode>(getViewportMode);

  useEffect(() => {
    const update = () => setMode(getViewportMode());
    const mqDesktop = window.matchMedia('(min-width: 1024px)');
    const mqTablet = window.matchMedia('(min-width: 768px)');
    mqDesktop.addEventListener('change', update);
    mqTablet.addEventListener('change', update);
    return () => {
      mqDesktop.removeEventListener('change', update);
      mqTablet.removeEventListener('change', update);
    };
  }, []);

  return mode;
}

interface LedgerRowItemProps {
  exp: Expense;
  flags: FuelAnomaly[];
  attachmentCount: number;
  linkedTrip?: Trip;
  linkedTrailer?: Vehicle;
  planMap: Map<string, MaintenancePlanItem>;
  isSelected: boolean;
  showSelectionCheckbox: boolean;
  isConfirmingDelete: boolean;
  onToggleSelect: (id: string, shiftKey: boolean) => void;
  onEdit: (exp: Expense) => void;
  onQuickFix: (id: string, patch: ExpenseBatchRowPatch) => void;
  onViewReceipt: (exp: Expense) => void;
  onRequestDelete: (id: string) => void;
  onConfirmDelete: (id: string) => void;
  onCancelDelete: () => void;
}

const LedgerDesktopRow: React.FC<LedgerRowItemProps> = React.memo(
  ({
    exp,
    flags,
    attachmentCount,
    linkedTrip,
    linkedTrailer,
    planMap,
    isSelected,
    isConfirmingDelete,
    onToggleSelect,
    onEdit,
    onQuickFix,
    onViewReceipt,
    onRequestDelete,
    onConfirmDelete,
    onCancelDelete,
  }) => {
    const [showFlagDetails, setShowFlagDetails] = useState(false);
    const [showLineItems, setShowLineItems] = useState(false);
    const hasAttachment =
      attachmentCount > 0 || Boolean(exp.receiptKey || exp.hasLocalReceipt);
    const effectivePpl =
      exp.type === 'fuel' && exp.pricePerLitre
        ? Math.max(0, exp.pricePerLitre - (exp.pumpDiscountPerLitre || 0))
        : undefined;
    const isDraftFuel = exp.type === 'fuel' && exp.isDraft === true;
    const lineItems =
      exp.type !== 'fuel' && Array.isArray(exp.lineItems) && exp.lineItems.length > 0
        ? exp.lineItems
        : null;
    const subCatDisplay =
      exp.type !== 'fuel'
        ? formatExpenseSubCategoryDisplay(exp.subCategory, exp.positions)
        : null;
    const hasErrorFlag = flags.some((f) => f.severity === 'error');
    const hasL100KmFlag = flags.some(
      (f) => f.code === 'l100km_low' || f.code === 'l100km_high'
    );
    const tooltipText = flags.map((f) => `${f.label}: ${f.reason}`).join('\n');

    return (
      <div
        role="row"
        aria-selected={isSelected}
        className={`grid grid-cols-[44px_118px_168px_minmax(200px,1fr)_136px_118px_124px] xl:grid-cols-[44px_118px_168px_minmax(220px,1fr)_136px_118px_100px_124px] items-start border-b hover:bg-[#EBE7DF]/55 dark:hover:bg-[#1E211F]/65 transition-colors text-sm ${
          isDraftFuel
            ? 'border-dashed border-[#C96F43]/55 dark:border-[#C96F43]/50'
            : 'border-[#D4CEC2]/70 dark:border-[#343A35]/70'
        } ${
          isSelected
            ? 'bg-[#C96F43]/10 dark:bg-[#C96F43]/15'
            : hasErrorFlag
            ? 'bg-[#B8432E]/6 dark:bg-[#F07E68]/8'
            : flags.length > 0 || isDraftFuel
            ? 'bg-[#C96F43]/5'
            : ''
        }`}
      >
        {/* Selection Checkbox */}
        <div role="cell" className="py-3 pl-3.5 pr-1 flex items-center justify-center">
          <input
            type="checkbox"
            checked={isSelected}
            onChange={() => undefined}
            onClick={(e) => {
              e.stopPropagation();
              onToggleSelect(exp.id, e.shiftKey);
            }}
            aria-label={`Select entry from ${exp.date} (${exp.vendor || CATEGORY_META[exp.type].label})`}
            className="w-4 h-4 rounded accent-[#C96F43] cursor-pointer"
          />
        </div>

        {/* Date */}
        <div
          role="cell"
          className="py-3 px-4 font-mono text-xs tabular-nums whitespace-nowrap text-[#1A1D1A] dark:text-[#F2EFE9]"
        >
          <span className="inline-flex items-center gap-1.5">
            <span>{exp.date}</span>
            {exp.syncStatus === 'pending' && (
              <span
                title="Pending sync to household database"
                className="inline-flex items-center text-[#C96F43]"
              >
                <Clock className="w-3 h-3" />
              </span>
            )}
          </span>
          {exp.time && (
            <span className="block text-[11px] text-[#555B55] dark:text-[#9FA6A0]">
              {exp.time}
            </span>
          )}
        </div>

        {/* Category */}
        <div role="cell" className="py-3 px-4 min-w-0">
          <div className="text-xs truncate">
            <span className="font-semibold" style={{ color: CATEGORY_META[exp.type].color }}>
              {CATEGORY_META[exp.type].label}
            </span>
            {subCatDisplay?.baseLabel && (
              <span
                title={subCatDisplay.baseLabel}
                className="text-[#555B55] dark:text-[#9FA6A0]"
              >
                {' '}
                · {subCatDisplay.baseLabel}
              </span>
            )}
            {exp.type === 'fuel' && (
              <span className="text-[#555B55] dark:text-[#9FA6A0]">
                {' '}
                · {exp.fuelGrade || 'Regular'}
                {exp.isFullTank === false ? ' · Partial' : ''}
                {exp.missedFillUp ? ' · Missed' : ''}
              </span>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-1 mt-1">
            {subCatDisplay?.positionBadge && (
              <span
                title={`Axle / corner position: ${subCatDisplay.positionBadge}`}
                className="inline-flex items-center px-1.5 py-0.5 rounded border border-[#C96F43]/40 bg-[#C96F43]/10 text-[#C96F43] font-mono text-[10px] font-semibold"
              >
                {subCatDisplay.positionBadge}
              </span>
            )}
            {isDraftFuel && (
              <span
                title="Draft fuel receipt — add volume and cost to complete"
                className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded border border-dashed border-[#C96F43]/60 bg-[#C96F43]/10 text-[#C96F43] text-[10px] font-semibold"
              >
                <FileEdit className="w-2.5 h-2.5 shrink-0" />
                Draft
              </span>
            )}
            {lineItems && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setShowLineItems((prev) => !prev);
                }}
                aria-expanded={showLineItems}
                className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded border border-[#87968D]/45 bg-[#87968D]/12 text-[#4E5E55] dark:text-[#B5C4BB] text-[10px] font-semibold hover:bg-[#87968D]/20 transition-colors"
              >
                <ListTree className="w-2.5 h-2.5 shrink-0" />
                {lineItems.length} {lineItems.length === 1 ? 'item' : 'items'}
                {showLineItems ? (
                  <ChevronUp className="w-2.5 h-2.5 shrink-0" />
                ) : (
                  <ChevronDown className="w-2.5 h-2.5 shrink-0" />
                )}
              </button>
            )}
            {flags.length > 0 && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setShowFlagDetails((prev) => !prev);
                }}
                aria-expanded={showFlagDetails}
                title={tooltipText}
                className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded border text-[10px] font-semibold transition-colors ${
                  hasErrorFlag
                    ? 'border-[#B8432E]/45 bg-[#B8432E]/12 text-[#B8432E] dark:border-[#F07E68]/45 dark:bg-[#F07E68]/15 dark:text-[#F07E68]'
                    : 'border-[#C96F43]/45 bg-[#C96F43]/12 text-[#C96F43]'
                }`}
              >
                <AlertTriangle className="w-3 h-3 shrink-0" />
                Review{flags.length > 1 ? ` (${flags.length})` : ''}
              </button>
            )}
          </div>
        </div>

        {/* Details & Vendor */}
        <div role="cell" className="py-3 px-4 min-w-0">
          <div className="flex items-center gap-1.5 text-xs font-medium text-[#1A1D1A] dark:text-[#F2EFE9] min-w-0">
            {exp.towing && (
              <Truck className="w-3.5 h-3.5 text-[#C96F43] shrink-0" aria-label="Towing" />
            )}
            {exp.isOffRoad && (
              <Mountain className="w-3.5 h-3.5 text-[#87968D] shrink-0" aria-label="Off-Road" />
            )}
            <span className="truncate">
              {exp.brand &&
              exp.vendor &&
              exp.brand.toLowerCase() !== exp.vendor.toLowerCase()
                ? `${exp.brand} — ${exp.vendor}`
                : exp.vendor || exp.brand || (exp.type === 'fuel' ? 'Fuel Station' : '—')}
            </span>
            {exp.type === 'fuel' && exp.litres && (
              <span className="font-mono tabular-nums text-[#555B55] dark:text-[#9FA6A0] shrink-0">
                · {exp.litres.toFixed(1)}L
                {exp.originalVolumeUnit === 'gal' && exp.originalVolume
                  ? ` (${exp.originalVolume.toFixed(2)} gal)`
                  : ''}{' '}
                @ {effectivePpl !== undefined ? formatPricePerLitre(effectivePpl) : '—'}
              </span>
            )}
            {exp.coverageMonths && exp.coverageMonths > 1 && (
              <span className="font-mono text-[#555B55] dark:text-[#9FA6A0] shrink-0">
                · {exp.coverageMonths} mo
              </span>
            )}
          </div>
          {exp.type === 'fuel' && exp.pumpDiscountPerLitre && exp.pumpDiscountPerLitre > 0 && (
            <div className="text-[10px] font-mono text-[#87968D] mt-0.5">
              Pump discount −${exp.pumpDiscountPerLitre.toFixed(3)}/L applied
            </div>
          )}
          {(exp.notes ||
            linkedTrip ||
            linkedTrailer ||
            (exp.latitude !== undefined && exp.longitude !== undefined)) && (
            <div className="flex flex-wrap items-center gap-2 text-[11px] text-[#555B55] dark:text-[#9FA6A0] mt-0.5">
              {linkedTrip && (
                <span className="inline-flex items-center gap-1 font-medium text-[#C96F43] shrink-0">
                  <Route className="w-3 h-3" />
                  {linkedTrip.name}
                </span>
              )}
              {linkedTrailer && (
                <span className="inline-flex items-center gap-1 font-medium text-[#555B55] dark:text-[#9FA6A0] shrink-0">
                  <Caravan className="w-3 h-3 text-[#87968D]" />
                  {linkedTrailer.name}
                </span>
              )}
              {exp.latitude !== undefined && exp.longitude !== undefined && (
                <span
                  className="inline-flex items-center gap-0.5 tabular-nums shrink-0"
                  title={`GPS: ${formatCoordinates(exp.latitude, exp.longitude)}`}
                >
                  <MapPin className="w-3 h-3 text-[#87968D]" />
                  {resolveCoordinatesOffline(exp.latitude, exp.longitude)?.label || (
                    <span className="font-mono">
                      {exp.latitude.toFixed(3)}, {exp.longitude.toFixed(3)}
                    </span>
                  )}
                </span>
              )}
              {exp.notes && <span className="truncate max-w-[220px]">{exp.notes}</span>}
            </div>
          )}
          {flags.length > 0 && (
            <div className="mt-1 space-y-1">
              {showFlagDetails ? (
                <ul className="space-y-0.5 rounded-md border border-[#C96F43]/30 bg-[#C96F43]/8 px-2 py-1.5 text-[11px]">
                  {flags.map((f) => (
                    <li
                      key={`${f.code}-${f.reason}`}
                      className={
                        f.severity === 'error'
                          ? 'text-[#B8432E] dark:text-[#F07E68]'
                          : 'text-[#C96F43]'
                      }
                    >
                      <span className="font-semibold">{f.label}:</span> {f.reason}
                    </li>
                  ))}
                </ul>
              ) : (
                <p
                  className={`text-[10px] ${
                    hasErrorFlag
                      ? 'text-[#B8432E] dark:text-[#F07E68]'
                      : 'text-[#C96F43]'
                  }`}
                >
                  {flags.map((f) => f.reason).join(' · ')}
                </p>
              )}
              <div className="flex flex-wrap items-center gap-1.5">
                {exp.type === 'fuel' && hasL100KmFlag && exp.isFullTank !== false && (
                  <button
                    type="button"
                    onClick={() => onQuickFix(exp.id, { isFullTank: false })}
                    className="px-1.5 py-0.5 rounded border border-[#C96F43]/40 bg-[#F7F5F0] dark:bg-[#242825] text-[10px] font-medium text-[#C96F43] hover:bg-[#C96F43]/12 transition-colors"
                  >
                    Mark Partial
                  </button>
                )}
                {exp.type === 'fuel' && hasL100KmFlag && !exp.missedFillUp && (
                  <button
                    type="button"
                    onClick={() => onQuickFix(exp.id, { missedFillUp: true })}
                    className="px-1.5 py-0.5 rounded border border-[#C96F43]/40 bg-[#F7F5F0] dark:bg-[#242825] text-[10px] font-medium text-[#C96F43] hover:bg-[#C96F43]/12 transition-colors"
                  >
                    Mark Missed Fill-Up
                  </button>
                )}
                {isDraftFuel && (
                  <button
                    type="button"
                    onClick={() => onEdit(exp)}
                    className="px-1.5 py-0.5 rounded border border-[#C96F43]/50 bg-[#C96F43]/10 text-[10px] font-semibold text-[#C96F43] hover:bg-[#C96F43]/20 transition-colors"
                  >
                    Complete Draft
                  </button>
                )}
                {exp.odometerEstimated && (
                  <button
                    type="button"
                    onClick={() => onEdit(exp)}
                    className="px-1.5 py-0.5 rounded border border-[#C96F43]/40 bg-[#F7F5F0] dark:bg-[#242825] text-[10px] font-medium text-[#C96F43] hover:bg-[#C96F43]/12 transition-colors"
                  >
                    Verify Odo
                  </button>
                )}
              </div>
            </div>
          )}
          {lineItems && showLineItems && (
            <ul className="mt-1.5 rounded-md border border-[#D4CEC2] dark:border-[#343A35] bg-[#EBE7DF]/55 dark:bg-[#1E211F]/80 divide-y divide-[#D4CEC2]/60 dark:divide-[#343A35]/60 text-[11px]">
              {lineItems.map((li) => {
                const linkedPlan = li.maintenancePlanId
                  ? planMap.get(li.maintenancePlanId)
                  : undefined;
                const liDisplay = formatExpenseSubCategoryDisplay(li.subCategory, li.positions);
                return (
                  <li
                    key={li.id}
                    className="px-2.5 py-1.5 flex items-start justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <span className="font-medium text-[#1A1D1A] dark:text-[#F2EFE9]">
                        {li.label}
                      </span>
                      {(liDisplay.baseLabel || linkedPlan) && (
                        <span className="text-[#555B55] dark:text-[#9FA6A0]">
                          {' '}
                          · {linkedPlan ? linkedPlan.title : liDisplay.baseLabel}
                        </span>
                      )}
                      {liDisplay.positionBadge && (
                        <span className="ml-1.5 inline-flex items-center px-1.5 py-0.2 rounded border border-[#C96F43]/40 bg-[#C96F43]/10 text-[#C96F43] font-mono text-[9px] font-semibold align-middle">
                          {liDisplay.positionBadge}
                        </span>
                      )}
                      {li.notes && (
                        <span className="block text-[10px] text-[#555B55] dark:text-[#9FA6A0]">
                          {li.notes}
                        </span>
                      )}
                    </div>
                    <span className="font-mono tabular-nums font-semibold text-[#1A1D1A] dark:text-[#F2EFE9] shrink-0">
                      {formatCurrency(li.amount, 'CAD')}
                    </span>
                  </li>
                );
              })}
            </ul>
          )}
          {exp.type === 'maintenance' &&
            (exp.nextDueOdometer ||
              exp.nextDueDate ||
              exp.warrantyExpires ||
              (exp.maintenancePlanIds && exp.maintenancePlanIds.length > 0)) && (
              <div className="flex flex-wrap items-center gap-1.5 mt-1 font-mono tabular-nums text-[10px]">
                {(exp.maintenancePlanIds || []).map((pid) => {
                  const plan = planMap.get(pid);
                  if (!plan) return null;
                  return (
                    <span
                      key={pid}
                      className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-[#87968D]/15 text-[#4E5E55] dark:text-[#B5C4BB] border border-[#87968D]/30 font-sans"
                    >
                      <Tag className="w-2.5 h-2.5 shrink-0" />
                      {plan.title}
                    </span>
                  );
                })}
                {exp.nextDueOdometer && (
                  <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-[#C96F43]/12 text-[#C96F43] border border-[#C96F43]/25">
                    <Gauge className="w-2.5 h-2.5 shrink-0" />
                    Due at {formatNumber(exp.nextDueOdometer)} km
                  </span>
                )}
                {exp.nextDueDate && (
                  <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-[#C96F43]/12 text-[#C96F43] border border-[#C96F43]/25">
                    <CalendarClock className="w-2.5 h-2.5 shrink-0" />
                    Due {exp.nextDueDate}
                  </span>
                )}
                {exp.warrantyExpires && (
                  <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-[#87968D]/15 text-[#4E5E55] dark:text-[#B5C4BB] border border-[#87968D]/30">
                    <ShieldCheck className="w-2.5 h-2.5 shrink-0" />
                    Warranty until {exp.warrantyExpires}
                  </span>
                )}
              </div>
            )}
          {(exp.type === 'insurance' || exp.type === 'operating') && (() => {
            const renewal = getEffectiveRenewalExpiryDate(exp);
            if (!renewal) return null;
            return (
              <div className="flex flex-wrap items-center gap-1.5 mt-1 font-mono tabular-nums text-[10px]">
                <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-[#C96F43]/12 text-[#C96F43] border border-[#C96F43]/25">
                  <CalendarClock className="w-2.5 h-2.5 shrink-0" />
                  {renewal.isEstimated ? 'Est. expires' : 'Expires'} {renewal.expiryDate}
                </span>
              </div>
            );
          })()}
        </div>

        {/* Odometer */}
        <div
          role="cell"
          className="py-3 px-4 text-right font-mono text-xs tabular-nums whitespace-nowrap text-[#555B55] dark:text-[#9FA6A0]"
        >
          {exp.odometer > 0 ? (
            <span className="inline-flex items-center justify-end gap-1">
              <span>
                {exp.odometerEstimated ? '~' : ''}
                {formatNumber(exp.odometer)} km
              </span>
              {exp.odometerEstimated && (
                <span
                  title="Estimated odometer reading — verify or enter actual reading"
                  className="px-1 py-0.5 rounded bg-[#C96F43]/15 border border-[#C96F43]/35 text-[#C96F43] font-sans text-[9px] font-semibold leading-none"
                >
                  Est.
                </span>
              )}
            </span>
          ) : (
            '—'
          )}
        </div>

        {/* Total */}
        <div
          role="cell"
          className="py-3 px-4 text-right font-mono font-semibold text-sm tabular-nums whitespace-nowrap text-[#1A1D1A] dark:text-[#F2EFE9]"
        >
          <div>{formatCurrency(exp.totalCost, 'CAD')}</div>
          {exp.currency === 'USD' && typeof exp.originalTotalCost === 'number' && (
            <div className="text-[10px] font-normal text-[#555B55] dark:text-[#9FA6A0]">
              US${exp.originalTotalCost.toFixed(2)}
            </div>
          )}
        </div>

        {/* Driver (xl+) */}
        <div
          role="cell"
          className="py-3 px-4 text-xs text-[#555B55] dark:text-[#9FA6A0] whitespace-nowrap hidden xl:block truncate"
        >
          {exp.submittedBy}
        </div>

        {/* Actions */}
        <div role="cell" className="py-2.5 px-3 text-right whitespace-nowrap">
          {isConfirmingDelete ? (
            <div className="inline-flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => onConfirmDelete(exp.id)}
                className="min-h-[32px] px-2.5 py-1 rounded bg-[#C96F43] text-white text-xs font-medium"
              >
                Delete
              </button>
              <button
                type="button"
                onClick={onCancelDelete}
                className="min-h-[32px] px-2.5 py-1 rounded border border-[#D4CEC2] dark:border-[#343A35] text-xs"
              >
                Cancel
              </button>
            </div>
          ) : (
            <div className="inline-flex items-center gap-1">
              {hasAttachment && (
                <button
                  type="button"
                  onClick={() => onViewReceipt(exp)}
                  aria-label="View attached receipt"
                  title={`View ${Math.max(1, attachmentCount)} attachment${
                    attachmentCount > 1 ? 's' : ''
                  }`}
                  className="inline-flex items-center gap-0.5 p-1.5 rounded-md text-[#C96F43] hover:bg-[#C96F43]/10 font-mono text-[11px]"
                >
                  {exp.receiptMimeType?.includes('pdf') ? (
                    <FileText className="w-4 h-4" />
                  ) : (
                    <Paperclip className="w-4 h-4" />
                  )}
                  {attachmentCount > 1 && <span>{attachmentCount}</span>}
                </button>
              )}
              <button
                type="button"
                onClick={() => onEdit(exp)}
                aria-label="Edit entry"
                className="p-1.5 rounded-md text-[#555B55] dark:text-[#9FA6A0] hover:text-[#1A1D1A] dark:hover:text-[#F2EFE9] hover:bg-[#E3DED4] dark:hover:bg-[#1E211F]"
              >
                <Edit3 className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => onRequestDelete(exp.id)}
                aria-label="Delete entry"
                className="p-1.5 rounded-md text-[#555B55] dark:text-[#9FA6A0] hover:text-[#C96F43] hover:bg-[#E3DED4] dark:hover:bg-[#1E211F]"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            </div>
          )}
        </div>
      </div>
    );
  }
);
LedgerDesktopRow.displayName = 'LedgerDesktopRow';

const LedgerCard: React.FC<LedgerRowItemProps> = React.memo(
  ({
    exp,
    flags,
    attachmentCount,
    linkedTrip,
    linkedTrailer,
    planMap,
    isSelected,
    showSelectionCheckbox,
    isConfirmingDelete,
    onToggleSelect,
    onEdit,
    onQuickFix,
    onViewReceipt,
    onRequestDelete,
    onConfirmDelete,
    onCancelDelete,
  }) => {
    const [showFlagDetails, setShowFlagDetails] = useState(false);
    const [showLineItems, setShowLineItems] = useState(false);
    const hasAttachment =
      attachmentCount > 0 || Boolean(exp.receiptKey || exp.hasLocalReceipt);
    const effectivePpl =
      exp.type === 'fuel' && exp.pricePerLitre
        ? Math.max(0, exp.pricePerLitre - (exp.pumpDiscountPerLitre || 0))
        : undefined;
    const isDraftFuel = exp.type === 'fuel' && exp.isDraft === true;
    const lineItems =
      exp.type !== 'fuel' && Array.isArray(exp.lineItems) && exp.lineItems.length > 0
        ? exp.lineItems
        : null;
    const subCatDisplay =
      exp.type !== 'fuel'
        ? formatExpenseSubCategoryDisplay(exp.subCategory, exp.positions)
        : null;
    const hasErrorFlag = flags.some((f) => f.severity === 'error');
    const hasL100KmFlag = flags.some(
      (f) => f.code === 'l100km_low' || f.code === 'l100km_high'
    );
    const tooltipText = flags.map((f) => `${f.label}: ${f.reason}`).join('\n');

    return (
      <div
        className={`rounded-xl bg-[#F7F5F0] dark:bg-[#242825] border p-4 space-y-2 h-full flex flex-col justify-between transition-colors ${
          isDraftFuel ? 'border-dashed' : ''
        } ${
          isSelected
            ? 'border-[#C96F43] bg-[#C96F43]/8 dark:bg-[#C96F43]/12'
            : hasErrorFlag
            ? 'border-[#B8432E]/60 dark:border-[#F07E68]/60'
            : flags.length > 0 || isDraftFuel
            ? 'border-[#C96F43]/60'
            : 'border-[#D4CEC2] dark:border-[#343A35]'
        }`}
      >
        <div className="space-y-2">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-start gap-2.5 min-w-0">
              {showSelectionCheckbox && (
                <label className="pt-0.5 flex items-center justify-center min-w-[28px] min-h-[28px] cursor-pointer shrink-0">
                  <input
                    type="checkbox"
                    checked={isSelected}
                    onChange={() => undefined}
                    onClick={(e) => {
                      e.stopPropagation();
                      onToggleSelect(exp.id, e.shiftKey);
                    }}
                    aria-label={`Select entry from ${exp.date}`}
                    className="w-4 h-4 rounded accent-[#C96F43]"
                  />
                </label>
              )}
              <div className="min-w-0">
                <p className="text-sm font-semibold text-[#1A1D1A] dark:text-[#F2EFE9] truncate">
                  {exp.brand && exp.vendor && exp.brand.toLowerCase() !== exp.vendor.toLowerCase()
                    ? `${exp.brand} — ${exp.vendor}`
                    : exp.vendor ||
                      exp.brand ||
                      subCatDisplay?.baseLabel ||
                      CATEGORY_META[exp.type].label}
                </p>
                <div className="flex flex-wrap items-center gap-1.5 mt-0.5">
                  <p className="text-xs text-[#555B55] dark:text-[#9FA6A0]">
                    <span style={{ color: CATEGORY_META[exp.type].color }} className="font-medium">
                      {CATEGORY_META[exp.type].label}
                    </span>
                    {subCatDisplay?.baseLabel && (exp.vendor || exp.brand)
                      ? ` · ${subCatDisplay.baseLabel}`
                      : ''}
                    {exp.towing ? ' · Towing' : ''}
                    {exp.isOffRoad ? ' · Off-Road' : ''}
                    {exp.missedFillUp ? ' · Missed' : ''}
                  </p>
                  {subCatDisplay?.positionBadge && (
                    <span
                      title={`Axle / corner position: ${subCatDisplay.positionBadge}`}
                      className="inline-flex items-center px-1.5 py-0.5 rounded border border-[#C96F43]/40 bg-[#C96F43]/10 text-[#C96F43] font-mono text-[10px] font-semibold"
                    >
                      {subCatDisplay.positionBadge}
                    </span>
                  )}
                  {isDraftFuel && (
                    <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded border border-dashed border-[#C96F43]/60 bg-[#C96F43]/10 text-[#C96F43] text-[10px] font-semibold">
                      <FileEdit className="w-2.5 h-2.5 shrink-0" />
                      Draft
                    </span>
                  )}
                  {lineItems && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setShowLineItems((prev) => !prev);
                      }}
                      aria-expanded={showLineItems}
                      className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded border border-[#87968D]/45 bg-[#87968D]/12 text-[#4E5E55] dark:text-[#B5C4BB] text-[10px] font-semibold"
                    >
                      <ListTree className="w-2.5 h-2.5 shrink-0" />
                      {lineItems.length} {lineItems.length === 1 ? 'item' : 'items'}
                      {showLineItems ? (
                        <ChevronUp className="w-2.5 h-2.5 shrink-0" />
                      ) : (
                        <ChevronDown className="w-2.5 h-2.5 shrink-0" />
                      )}
                    </button>
                  )}
                </div>
              </div>
            </div>
            <div className="text-right shrink-0">
              <p className="text-base font-bold font-mono tabular-nums text-[#1A1D1A] dark:text-[#F2EFE9]">
                {formatCurrency(exp.totalCost, 'CAD')}
              </p>
              {exp.currency === 'USD' && typeof exp.originalTotalCost === 'number' && (
                <p className="text-[10px] font-mono text-[#555B55] dark:text-[#9FA6A0]">
                  US${exp.originalTotalCost.toFixed(2)}
                </p>
              )}
            </div>
          </div>

          {flags.length > 0 && (
            <div
              className={`rounded-lg border px-2.5 py-2 space-y-1.5 text-[11px] ${
                hasErrorFlag
                  ? 'bg-[#B8432E]/10 border-[#B8432E]/35 text-[#B8432E] dark:bg-[#F07E68]/12 dark:border-[#F07E68]/35 dark:text-[#F07E68]'
                  : 'bg-[#C96F43]/10 border-[#C96F43]/30 text-[#C96F43]'
              }`}
            >
              <div className="flex items-start justify-between gap-2">
                <button
                  type="button"
                  onClick={() => setShowFlagDetails((prev) => !prev)}
                  title={tooltipText}
                  aria-expanded={showFlagDetails}
                  className="inline-flex items-center gap-1.5 font-semibold text-left"
                >
                  <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                  <span>
                    Review{flags.length > 1 ? ` (${flags.length} flags)` : `: ${flags[0].label}`}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => setShowFlagDetails((prev) => !prev)}
                  className="text-[10px] underline underline-offset-2 shrink-0"
                >
                  {showFlagDetails ? 'Hide' : 'Details'}
                </button>
              </div>
              {showFlagDetails ? (
                <ul className="space-y-0.5 pl-1">
                  {flags.map((f) => (
                    <li key={`${f.code}-${f.reason}`}>• {f.reason}</li>
                  ))}
                </ul>
              ) : (
                <p className="leading-snug">{flags.map((f) => f.reason).join(' · ')}</p>
              )}
              {(hasL100KmFlag || exp.odometerEstimated || isDraftFuel) && (
                <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                  {isDraftFuel && (
                    <button
                      type="button"
                      onClick={() => onEdit(exp)}
                      className="min-h-[30px] px-2.5 rounded border border-current/50 bg-[#F7F5F0]/90 dark:bg-[#242825]/90 text-[11px] font-semibold"
                    >
                      Complete Draft
                    </button>
                  )}
                  {exp.type === 'fuel' && hasL100KmFlag && exp.isFullTank !== false && (
                    <button
                      type="button"
                      onClick={() => onQuickFix(exp.id, { isFullTank: false })}
                      className="min-h-[30px] px-2 rounded border border-current/40 bg-[#F7F5F0]/80 dark:bg-[#242825]/80 text-[11px] font-medium"
                    >
                      Mark Partial
                    </button>
                  )}
                  {exp.type === 'fuel' && hasL100KmFlag && !exp.missedFillUp && (
                    <button
                      type="button"
                      onClick={() => onQuickFix(exp.id, { missedFillUp: true })}
                      className="min-h-[30px] px-2 rounded border border-current/40 bg-[#F7F5F0]/80 dark:bg-[#242825]/80 text-[11px] font-medium"
                    >
                      Mark Missed Fill-Up
                    </button>
                  )}
                  {exp.odometerEstimated && (
                    <button
                      type="button"
                      onClick={() => onEdit(exp)}
                      className="min-h-[30px] px-2 rounded border border-current/40 bg-[#F7F5F0]/80 dark:bg-[#242825]/80 text-[11px] font-medium"
                    >
                      Verify Odo
                    </button>
                  )}
                </div>
              )}
            </div>
          )}

          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs font-mono tabular-nums text-[#555B55] dark:text-[#9FA6A0]">
            <span>
              {exp.date}
              {exp.time ? ` ${exp.time}` : ''}
            </span>
            {exp.odometer > 0 && (
              <>
                <span>·</span>
                <span className="inline-flex items-center gap-1">
                  <span>
                    {exp.odometerEstimated ? '~' : ''}
                    {formatNumber(exp.odometer)} km
                  </span>
                  {exp.odometerEstimated && (
                    <span
                      title="Estimated odometer reading — verify or enter actual reading"
                      className="px-1 py-0.5 rounded bg-[#C96F43]/15 border border-[#C96F43]/35 text-[#C96F43] font-sans text-[9px] font-semibold leading-none"
                    >
                      Est.
                    </span>
                  )}
                </span>
              </>
            )}
            {exp.type === 'fuel' && exp.litres && (
              <>
                <span>·</span>
                <span>
                  {exp.litres.toFixed(1)}L
                  {exp.originalVolumeUnit === 'gal' && exp.originalVolume
                    ? ` (${exp.originalVolume.toFixed(2)}g)`
                    : ''}
                  {effectivePpl !== undefined ? ` @ ${formatPricePerLitre(effectivePpl)}` : ''}
                  {exp.isFullTank === false ? ' (Partial)' : ''}
                </span>
              </>
            )}
            {exp.latitude !== undefined && exp.longitude !== undefined && (
              <>
                <span>·</span>
                <span
                  className="inline-flex items-center gap-0.5"
                  title={`GPS: ${formatCoordinates(exp.latitude, exp.longitude)}`}
                >
                  <MapPin className="w-3 h-3 text-[#87968D]" />
                  {resolveCoordinatesOffline(exp.latitude, exp.longitude)?.label ||
                    `${exp.latitude.toFixed(3)}, ${exp.longitude.toFixed(3)}`}
                </span>
              </>
            )}
            <span>·</span>
            <span className="font-sans">{exp.submittedBy}</span>
          </div>

          {(linkedTrip || linkedTrailer) && (
            <div className="flex flex-wrap items-center gap-3">
              {linkedTrip && (
                <p className="inline-flex items-center gap-1 text-xs font-medium text-[#C96F43]">
                  <Route className="w-3.5 h-3.5 shrink-0" />
                  <span>{linkedTrip.name}</span>
                </p>
              )}
              {linkedTrailer && (
                <p className="inline-flex items-center gap-1 text-xs font-medium text-[#555B55] dark:text-[#9FA6A0]">
                  <Caravan className="w-3.5 h-3.5 text-[#87968D] shrink-0" />
                  <span>{linkedTrailer.name}</span>
                </p>
              )}
            </div>
          )}

          {exp.notes && (
            <p className="text-xs text-[#555B55] dark:text-[#9FA6A0]">{exp.notes}</p>
          )}

          {lineItems && showLineItems && (
            <ul className="rounded-lg border border-[#D4CEC2] dark:border-[#343A35] bg-[#EBE7DF]/55 dark:bg-[#1E211F]/80 divide-y divide-[#D4CEC2]/60 dark:divide-[#343A35]/60 text-xs">
              {lineItems.map((li) => {
                const linkedPlan = li.maintenancePlanId
                  ? planMap.get(li.maintenancePlanId)
                  : undefined;
                const liDisplay = formatExpenseSubCategoryDisplay(li.subCategory, li.positions);
                return (
                  <li
                    key={li.id}
                    className="px-2.5 py-2 flex items-start justify-between gap-2.5"
                  >
                    <div className="min-w-0">
                      <p className="font-medium text-[#1A1D1A] dark:text-[#F2EFE9]">{li.label}</p>
                      {(liDisplay.baseLabel || linkedPlan || liDisplay.positionBadge) && (
                        <div className="flex flex-wrap items-center gap-1.5 mt-0.5">
                          {(liDisplay.baseLabel || linkedPlan) && (
                            <p className="text-[11px] text-[#555B55] dark:text-[#9FA6A0]">
                              {linkedPlan ? linkedPlan.title : liDisplay.baseLabel}
                            </p>
                          )}
                          {liDisplay.positionBadge && (
                            <span className="inline-flex items-center px-1.5 py-0.2 rounded border border-[#C96F43]/40 bg-[#C96F43]/10 text-[#C96F43] font-mono text-[9px] font-semibold">
                              {liDisplay.positionBadge}
                            </span>
                          )}
                        </div>
                      )}
                      {li.notes && (
                        <p className="text-[11px] text-[#555B55] dark:text-[#9FA6A0] mt-0.5">
                          {li.notes}
                        </p>
                      )}
                    </div>
                    <span className="font-mono tabular-nums font-semibold text-[#1A1D1A] dark:text-[#F2EFE9] shrink-0">
                      {formatCurrency(li.amount, 'CAD')}
                    </span>
                  </li>
                );
              })}
            </ul>
          )}

          {exp.type === 'maintenance' &&
            (exp.nextDueOdometer ||
              exp.nextDueDate ||
              exp.warrantyExpires ||
              (exp.maintenancePlanIds && exp.maintenancePlanIds.length > 0)) && (
              <div className="flex flex-wrap items-center gap-1.5 font-mono tabular-nums text-[11px]">
                {(exp.maintenancePlanIds || []).map((pid) => {
                  const plan = planMap.get(pid);
                  if (!plan) return null;
                  return (
                    <span
                      key={pid}
                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[#87968D]/15 text-[#4E5E55] dark:text-[#B5C4BB] border border-[#87968D]/30 font-sans"
                    >
                      <Tag className="w-3 h-3 shrink-0" />
                      {plan.title}
                    </span>
                  );
                })}
                {exp.nextDueOdometer && (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[#C96F43]/12 text-[#C96F43] border border-[#C96F43]/25">
                    <Gauge className="w-3 h-3 shrink-0" />
                    Due at {formatNumber(exp.nextDueOdometer)} km
                  </span>
                )}
                {exp.nextDueDate && (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[#C96F43]/12 text-[#C96F43] border border-[#C96F43]/25">
                    <CalendarClock className="w-3 h-3 shrink-0" />
                    Due {exp.nextDueDate}
                  </span>
                )}
                {exp.warrantyExpires && (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[#87968D]/15 text-[#4E5E55] dark:text-[#B5C4BB] border border-[#87968D]/30">
                    <ShieldCheck className="w-3 h-3 shrink-0" />
                    Warranty until {exp.warrantyExpires}
                  </span>
                )}
              </div>
            )}
          {(exp.type === 'insurance' || exp.type === 'operating') && (() => {
            const renewal = getEffectiveRenewalExpiryDate(exp);
            if (!renewal) return null;
            return (
              <div className="flex flex-wrap items-center gap-1.5 font-mono tabular-nums text-[11px]">
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[#C96F43]/12 text-[#C96F43] border border-[#C96F43]/25">
                  <CalendarClock className="w-3 h-3 shrink-0" />
                  {renewal.isEstimated ? 'Est. expires' : 'Expires'} {renewal.expiryDate}
                </span>
              </div>
            );
          })()}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[#D4CEC2]/60 dark:border-[#343A35]/60">
          <div className="flex items-center gap-2">
            {hasAttachment && (
              <button
                type="button"
                onClick={() => onViewReceipt(exp)}
                className="min-h-[44px] px-3 inline-flex items-center gap-1.5 rounded-lg bg-[#C96F43]/10 text-xs font-semibold text-[#C96F43] hover:bg-[#C96F43]/15"
              >
                {exp.receiptMimeType?.includes('pdf') ? (
                  <FileText className="w-3.5 h-3.5" />
                ) : (
                  <Paperclip className="w-3.5 h-3.5" />
                )}
                {attachmentCount > 1 ? `Files (${attachmentCount})` : 'Receipt'}
              </button>
            )}
            {exp.syncStatus === 'pending' && (
              <span className="inline-flex items-center gap-1 text-[11px] font-medium text-[#C96F43]">
                <Clock className="w-3 h-3" />
                Pending
              </span>
            )}
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => onEdit(exp)}
              className="min-h-[44px] px-3 inline-flex items-center gap-1.5 rounded-lg text-xs font-medium text-[#1A1D1A] dark:text-[#F2EFE9] hover:bg-[#E3DED4] dark:hover:bg-[#1E211F]"
            >
              <Edit3 className="w-3.5 h-3.5" />
              Edit
            </button>
            {isConfirmingDelete ? (
              <>
                <button
                  type="button"
                  onClick={() => onConfirmDelete(exp.id)}
                  className="min-h-[44px] px-3 rounded-lg bg-[#C96F43] text-white text-xs font-medium"
                >
                  Confirm
                </button>
                <button
                  type="button"
                  onClick={onCancelDelete}
                  className="min-h-[44px] px-3 rounded-lg border border-[#D4CEC2] dark:border-[#343A35] text-xs"
                >
                  Cancel
                </button>
              </>
            ) : (
              <button
                type="button"
                onClick={() => onRequestDelete(exp.id)}
                className="min-h-[44px] px-3 inline-flex items-center gap-1.5 rounded-lg text-xs font-medium text-[#C96F43] hover:bg-[#C96F43]/10"
              >
                <Trash2 className="w-3.5 h-3.5" />
                Delete
              </button>
            )}
          </div>
        </div>
      </div>
    );
  }
);
LedgerCard.displayName = 'LedgerCard';

const EMPTY_FLAGS: FuelAnomaly[] = [];

export const LedgerView: React.FC<LedgerViewProps> = ({ onEditExpense }) => {
  const { vehicles, trailers, activeVehicleId, activeVehicle, setHasUnsavedFormChanges } =
    useFleet();
  const {
    expenses,
    trips,
    maintenancePlans,
    attachments,
    bulkEditExpenses,
    batchUpdateExpenses,
    removeExpense,
    removeExpensesBatch,
    deleteAttachment,
    exportHouseholdBackupJson,
  } = useRecords();
  const { pushToast } = useUiPreferences();

  const viewportMode = useViewportMode();
  const listContainerRef = useRef<HTMLDivElement>(null);
  const selectAllCheckboxRef = useRef<HTMLInputElement>(null);
  const lastToggledIdRef = useRef<string | null>(null);

  const [search, setSearch] = useState('');
  const deferredSearch = useDeferredValue(search);
  const [typeFilter, setTypeFilter] = useState<ExpenseType | 'all'>('all');
  const [tripFilter, setTripFilter] = useState<string>('all');
  const [trailerFilter, setTrailerFilter] = useState<string>('all');
  const [maintenanceTagFilter, setMaintenanceTagFilter] = useState<string>('all');
  const [quickFlags, setQuickFlags] = useState<QuickFlagFilter[]>([]);
  const [sortKey, setSortKey] = useState<SortKey>('date');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [viewingReceiptExpense, setViewingReceiptExpense] = useState<Expense | null>(null);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const [selectionMode, setSelectionMode] = useState(false);
  const [showBulkEditModal, setShowBulkEditModal] = useState(false);
  const [confirmBulkDelete, setConfirmBulkDelete] = useState(false);
  const [deletingBulk, setDeletingBulk] = useState(false);
  const [viewMode, setViewMode] = useState<'ledger' | 'batchEdit'>('ledger');
  const [batchHasDirtyRows, setBatchHasDirtyRows] = useState(false);
  const [confirmExitBatchEdit, setConfirmExitBatchEdit] = useState(false);

  const handleBatchDirtyChange = useCallback(
    (dirty: boolean) => {
      setBatchHasDirtyRows(dirty);
      setHasUnsavedFormChanges(dirty);
      if (!dirty) setConfirmExitBatchEdit(false);
    },
    [setHasUnsavedFormChanges]
  );

  const handleSwitchViewMode = useCallback(
    (nextMode: 'ledger' | 'batchEdit') => {
      if (nextMode === viewMode) return;
      if (nextMode === 'ledger' && batchHasDirtyRows) {
        setConfirmExitBatchEdit(true);
        return;
      }
      setConfirmExitBatchEdit(false);
      setViewMode(nextMode);
    },
    [viewMode, batchHasDirtyRows]
  );

  const trailerMap = useMemo(() => new Map(trailers.map((t) => [t.id, t])), [trailers]);
  const planMap = useMemo(
    () => new Map(maintenancePlans.map((p) => [p.id, p])),
    [maintenancePlans]
  );
  const isTrailerActive = activeVehicle?.vehicleType === 'trailer';
  const vehicleTrips = useMemo(
    () =>
      trips.filter((t) =>
        !activeVehicleId
          ? true
          : isTrailerActive
          ? t.trailerId === activeVehicleId
          : t.vehicleId === activeVehicleId
      ),
    [trips, activeVehicleId, isTrailerActive]
  );
  const tripMap = useMemo(() => new Map(trips.map((t) => [t.id, t])), [trips]);

  const attachmentCountByExpenseId = useMemo(() => {
    const counts = new Map<string, number>();
    for (const att of attachments) {
      if (att.entityType === 'expense') {
        counts.set(att.entityId, (counts.get(att.entityId) || 0) + 1);
      }
    }
    return counts;
  }, [attachments]);

  const vehicleExpenses = useMemo(
    () => (activeVehicleId ? expenses.filter((e) => e.vehicleId === activeVehicleId) : expenses),
    [expenses, activeVehicleId]
  );

  const maintenanceTagOptions = useMemo(() => {
    const tagSet = new Set<string>();
    for (const exp of vehicleExpenses) {
      if (exp.type === 'maintenance') {
        if (exp.subCategory) tagSet.add(exp.subCategory);
        for (const pid of exp.maintenancePlanIds || []) {
          const plan = planMap.get(pid);
          if (plan) tagSet.add(plan.title);
        }
      }
    }
    return Array.from(tagSet).sort((a, b) => a.localeCompare(b));
  }, [vehicleExpenses, planMap]);

  const reviewFlagsById = useMemo(
    () => detectFuelAnomalies(vehicleExpenses, vehicles),
    [vehicleExpenses, vehicles]
  );

  const handleQuickFixExpense = useCallback(
    (id: string, patch: ExpenseBatchRowPatch) => {
      void batchUpdateExpenses([{ id, patch }]);
    },
    [batchUpdateExpenses]
  );

  const filtered = useMemo(() => {
    const q = deferredSearch.trim().toLowerCase();
    return vehicleExpenses
      .filter((e) => {
        if (typeFilter !== 'all' && e.type !== typeFilter) return false;
        if (tripFilter === 'unassigned' && e.tripId) return false;
        if (tripFilter !== 'all' && tripFilter !== 'unassigned' && e.tripId !== tripFilter) {
          return false;
        }
        if (trailerFilter !== 'all' && e.trailerId !== trailerFilter) return false;
        if (maintenanceTagFilter !== 'all') {
          const planTitles = (e.maintenancePlanIds || [])
            .map((pid) => planMap.get(pid)?.title)
            .filter(Boolean);
          if (e.subCategory !== maintenanceTagFilter && !planTitles.includes(maintenanceTagFilter)) {
            return false;
          }
        }
        if (quickFlags.includes('towing') && !e.towing) return false;
        if (quickFlags.includes('offRoad') && !e.isOffRoad) return false;
        if (quickFlags.includes('missed') && !e.missedFillUp) return false;
        if (quickFlags.includes('usd') && e.currency !== 'USD') return false;
        if (quickFlags.includes('review') && !reviewFlagsById.has(e.id)) return false;
        if (!q) return true;
        const tName = e.tripId ? tripMap.get(e.tripId)?.name.toLowerCase() || '' : '';
        const trName = e.trailerId ? trailerMap.get(e.trailerId)?.name.toLowerCase() || '' : '';
        const planText = (e.maintenancePlanIds || [])
          .map((pid) => planMap.get(pid)?.title || '')
          .join(' ')
          .toLowerCase();
        const lineItemsText = (e.lineItems || [])
          .map((li) => {
            const disp = formatExpenseSubCategoryDisplay(li.subCategory, li.positions);
            return `${li.label} ${li.subCategory || ''} ${disp.baseLabel} ${disp.positionBadge} ${(li.positions || []).join(' ')} ${li.notes || ''}`;
          })
          .join(' ')
          .toLowerCase();
        const subDisplaySearch =
          e.type !== 'fuel'
            ? (() => {
                const disp = formatExpenseSubCategoryDisplay(e.subCategory, e.positions);
                return `${disp.baseLabel} ${disp.positionBadge} ${(e.positions || []).join(' ')}`.toLowerCase();
              })()
            : '';
        const locLabel =
          typeof e.latitude === 'number' && typeof e.longitude === 'number'
            ? (resolveCoordinatesOffline(e.latitude, e.longitude)?.label || '').toLowerCase()
            : '';
        return (
          tName.includes(q) ||
          trName.includes(q) ||
          planText.includes(q) ||
          lineItemsText.includes(q) ||
          subDisplaySearch.includes(q) ||
          locLabel.includes(q) ||
          e.vendor.toLowerCase().includes(q) ||
          (e.brand || '').toLowerCase().includes(q) ||
          (e.currency || 'CAD').toLowerCase().includes(q) ||
          e.notes.toLowerCase().includes(q) ||
          (e.subCategory || '').toLowerCase().includes(q) ||
          e.submittedBy.toLowerCase().includes(q) ||
          e.date.includes(q)
        );
      })
      .sort((a, b) => {
        const dir = sortDir === 'asc' ? 1 : -1;
        if (sortKey === 'date') {
          const cmp = a.date.localeCompare(b.date);
          if (cmp !== 0) return cmp * dir;
          const timeCmp = (a.time || '').localeCompare(b.time || '');
          if (timeCmp !== 0) return timeCmp * dir;
          return (a.odometer - b.odometer) * dir;
        }
        if (sortKey === 'odometer') return (a.odometer - b.odometer) * dir;
        if (sortKey === 'totalCost') return (a.totalCost - b.totalCost) * dir;
        return a.type.localeCompare(b.type) * dir;
      });
  }, [
    vehicleExpenses,
    deferredSearch,
    typeFilter,
    tripFilter,
    trailerFilter,
    maintenanceTagFilter,
    quickFlags,
    reviewFlagsById,
    sortKey,
    sortDir,
    tripMap,
    trailerMap,
    planMap,
  ]);

  const filteredTotalCost = useMemo(
    () => filtered.reduce((sum, e) => sum + e.totalCost, 0),
    [filtered]
  );

  // Prune any selected IDs that no longer exist in the current vehicle's expenses
  useEffect(() => {
    const validIds = new Set(vehicleExpenses.map((e) => e.id));
    setSelectedIds((prev) => {
      if (prev.size === 0) return prev;
      let changed = false;
      const next = new Set<string>();
      for (const id of prev) {
        if (validIds.has(id)) {
          next.add(id);
        } else {
          changed = true;
        }
      }
      return changed ? next : prev;
    });
  }, [vehicleExpenses]);

  const selectedExpenses = useMemo(
    () => vehicleExpenses.filter((e) => selectedIds.has(e.id)),
    [vehicleExpenses, selectedIds]
  );

  const selectedInFilteredCount = useMemo(() => {
    if (selectedIds.size === 0) return 0;
    let count = 0;
    for (const e of filtered) {
      if (selectedIds.has(e.id)) count += 1;
    }
    return count;
  }, [filtered, selectedIds]);

  const allFilteredSelected =
    filtered.length > 0 && selectedInFilteredCount === filtered.length;
  const someFilteredSelected =
    selectedInFilteredCount > 0 && selectedInFilteredCount < filtered.length;

  useEffect(() => {
    if (selectAllCheckboxRef.current) {
      selectAllCheckboxRef.current.indeterminate = someFilteredSelected;
    }
  }, [someFilteredSelected]);

  const handleToggleSelect = useCallback(
    (id: string, shiftKey: boolean) => {
      setSelectedIds((prev) => {
        const next = new Set(prev);
        if (shiftKey && lastToggledIdRef.current) {
          const startIdx = filtered.findIndex((e) => e.id === lastToggledIdRef.current);
          const endIdx = filtered.findIndex((e) => e.id === id);
          if (startIdx !== -1 && endIdx !== -1) {
            const [lo, hi] = startIdx < endIdx ? [startIdx, endIdx] : [endIdx, startIdx];
            const shouldSelect = !prev.has(id);
            for (let i = lo; i <= hi; i += 1) {
              if (shouldSelect) next.add(filtered[i].id);
              else next.delete(filtered[i].id);
            }
            return next;
          }
        }
        if (next.has(id)) {
          next.delete(id);
        } else {
          next.add(id);
        }
        return next;
      });
      lastToggledIdRef.current = id;
    },
    [filtered]
  );

  const handleToggleSelectAllFiltered = useCallback(() => {
    if (allFilteredSelected) {
      setSelectedIds((prev) => {
        const next = new Set(prev);
        for (const e of filtered) next.delete(e.id);
        return next;
      });
    } else {
      setSelectedIds((prev) => {
        const next = new Set(prev);
        for (const e of filtered) next.add(e.id);
        return next;
      });
    }
  }, [allFilteredSelected, filtered]);

  const handleClearSelection = useCallback(() => {
    setSelectedIds(new Set());
    setSelectionMode(false);
    setConfirmBulkDelete(false);
    lastToggledIdRef.current = null;
  }, []);

  useEffect(() => {
    if (selectedIds.size === 0 && confirmBulkDelete) {
      setConfirmBulkDelete(false);
    }
  }, [selectedIds.size, confirmBulkDelete]);

  const handleApplyBulkEdit = useCallback(
    async (patch: ExpenseBulkEditPatch) => {
      const ids = Array.from(selectedIds);
      if (ids.length === 0) return;
      await bulkEditExpenses(ids, patch);
      setSelectedIds(new Set());
      setSelectionMode(false);
      setConfirmBulkDelete(false);
      lastToggledIdRef.current = null;
    },
    [bulkEditExpenses, selectedIds]
  );

  const handleBulkDeleteSelected = useCallback(async () => {
    const ids = Array.from(selectedIds);
    if (ids.length === 0 || deletingBulk) return;
    setDeletingBulk(true);
    try {
      await removeExpensesBatch(ids);
      setSelectedIds(new Set());
      setSelectionMode(false);
      setConfirmBulkDelete(false);
      setShowBulkEditModal(false);
      lastToggledIdRef.current = null;
    } finally {
      setDeletingBulk(false);
    }
  }, [selectedIds, deletingBulk, removeExpensesBatch]);

  const showMobileCheckboxes = selectionMode || selectedIds.size > 0;

  // Pair cards 2-per-row on portrait tablet (768–1023px); 1-per-row on mobile & desktop
  const virtualRowCount =
    viewportMode === 'tablet' ? Math.ceil(filtered.length / 2) : filtered.length;

  const [scrollMargin, setScrollMargin] = useState(0);
  useEffect(() => {
    const updateMargin = () => {
      if (listContainerRef.current) {
        setScrollMargin(listContainerRef.current.offsetTop);
      }
    };
    updateMargin();
    window.addEventListener('resize', updateMargin);
    return () => window.removeEventListener('resize', updateMargin);
  }, [quickFlags.length, trailerFilter, maintenanceTagFilter, viewportMode, selectedIds.size > 0, selectionMode]);

  const virtualizer = useWindowVirtualizer({
    count: virtualRowCount,
    estimateSize: () => (viewportMode === 'desktop' ? 68 : 196),
    overscan: 8,
    scrollMargin,
  });

  const toggleQuickFlag = useCallback((flag: QuickFlagFilter) => {
    setQuickFlags((prev) =>
      prev.includes(flag) ? prev.filter((f) => f !== flag) : [...prev, flag]
    );
  }, []);

  const toggleSort = useCallback(
    (key: SortKey) => {
      if (sortKey === key) {
        setSortDir((prev) => (prev === 'asc' ? 'desc' : 'asc'));
      } else {
        setSortKey(key);
        setSortDir('desc');
      }
    },
    [sortKey]
  );

  const handleExportCsv = useCallback(() => {
    const csv = exportExpensesToCsv(filtered, vehicles, trips);
    const stamp = new Date().toISOString().slice(0, 10);
    triggerFileDownload(csv, `rigstats-expenses-${stamp}.csv`, 'text/csv;charset=utf-8;');
  }, [filtered, vehicles, trips]);

  const handleExportJson = useCallback(() => {
    const payload = exportHouseholdBackupJson();
    const stamp = new Date().toISOString().slice(0, 10);
    triggerFileDownload(payload, `rigstats-backup-${stamp}.json`, 'application/json');
  }, [exportHouseholdBackupJson]);

  const handleConfirmDelete = useCallback(
    (id: string) => {
      void removeExpense(id).then(() => {
        setConfirmDeleteId(null);
      });
    },
    [removeExpense]
  );

  const handleRequestDelete = useCallback((id: string) => {
    setConfirmDeleteId(id);
  }, []);

  const handleCancelDelete = useCallback(() => {
    setConfirmDeleteId(null);
  }, []);

  const handleViewReceipt = useCallback((exp: Expense) => {
    setViewingReceiptExpense(exp);
  }, []);

  const handleCloseReceipt = useCallback(() => {
    setViewingReceiptExpense(null);
  }, []);

  const SortIndicator = ({ col }: { col: SortKey }) =>
    sortKey === col ? (
      sortDir === 'asc' ? (
        <ArrowUp className="w-3 h-3 inline ml-1" />
      ) : (
        <ArrowDown className="w-3 h-3 inline ml-1" />
      )
    ) : null;

  const virtualItems = virtualizer.getVirtualItems();

  return (
    <div className="space-y-5">
      {/* Header & Exports */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-[#1A1D1A] dark:text-[#F2EFE9] truncate">
            Expense Ledger{activeVehicle ? ` · ${activeVehicle.name}` : ''}
          </h1>
          <p className="text-xs sm:text-sm text-[#555B55] dark:text-[#9FA6A0] mt-0.5 font-mono tabular-nums">
            {filtered.length} of {vehicleExpenses.length} entries · Total{' '}
            {formatCurrency(filteredTotalCost)} CAD
            {reviewFlagsById.size > 0 && (
              <span className="text-[#C96F43]">
                {' '}
                · {reviewFlagsById.size} need{reviewFlagsById.size === 1 ? 's' : ''} review
              </span>
            )}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
          {/* Mode Switcher (mirrors Entry & Batch Logging) */}
          <div className="inline-flex items-center p-1 rounded-lg bg-[#E3DED4] dark:bg-[#1E211F] shrink-0">
            <button
              type="button"
              onClick={() => handleSwitchViewMode('ledger')}
              className={`min-h-[38px] lg:min-h-[34px] px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                viewMode === 'ledger'
                  ? 'bg-[#F7F5F0] dark:bg-[#242825] text-[#1A1D1A] dark:text-[#F2EFE9] shadow-xs'
                  : 'text-[#555B55] dark:text-[#9FA6A0] hover:text-[#1A1D1A] dark:hover:text-[#F2EFE9]'
              }`}
            >
              Ledger View
            </button>
            <button
              type="button"
              onClick={() => handleSwitchViewMode('batchEdit')}
              className={`min-h-[38px] lg:min-h-[34px] px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                viewMode === 'batchEdit'
                  ? 'bg-[#F7F5F0] dark:bg-[#242825] text-[#1A1D1A] dark:text-[#F2EFE9] shadow-xs'
                  : 'text-[#555B55] dark:text-[#9FA6A0] hover:text-[#1A1D1A] dark:hover:text-[#F2EFE9]'
              }`}
            >
              Batch Edit Grid
            </button>
          </div>

          {viewMode === 'ledger' && filtered.length > 0 && (
            <button
              type="button"
              onClick={() => {
                if (selectedIds.size > 0) {
                  setShowBulkEditModal(true);
                } else if (viewportMode !== 'desktop') {
                  setSelectionMode((prev) => !prev);
                } else {
                  handleToggleSelectAllFiltered();
                }
              }}
              className={`flex-1 sm:flex-initial justify-center inline-flex items-center gap-1.5 min-h-[44px] sm:min-h-[40px] px-3.5 rounded-lg border text-xs font-medium transition-colors whitespace-nowrap ${
                selectedIds.size > 0
                  ? 'border-[#C96F43] bg-[#C96F43] text-white hover:bg-[#B05B32]'
                  : selectionMode
                  ? 'border-[#C96F43] bg-[#C96F43]/12 text-[#C96F43]'
                  : 'border-[#D4CEC2] dark:border-[#343A35] bg-[#F7F5F0] dark:bg-[#242825] text-[#1A1D1A] dark:text-[#F2EFE9] hover:border-[#87968D]'
              }`}
            >
              {selectedIds.size > 0 ? (
                <>
                  <SlidersHorizontal className="w-3.5 h-3.5" />
                  Bulk Edit ({selectedIds.size})
                </>
              ) : selectionMode ? (
                <>
                  <X className="w-3.5 h-3.5" />
                  Done Selecting
                </>
              ) : (
                <>
                  <CheckSquare className="w-3.5 h-3.5" />
                  Bulk Select
                </>
              )}
            </button>
          )}
          <button
            type="button"
            onClick={handleExportCsv}
            className="flex-1 sm:flex-initial justify-center inline-flex items-center gap-1.5 min-h-[44px] sm:min-h-[40px] px-3.5 rounded-lg border border-[#D4CEC2] dark:border-[#343A35] bg-[#F7F5F0] dark:bg-[#242825] text-xs font-medium text-[#1A1D1A] dark:text-[#F2EFE9] hover:border-[#87968D] transition-colors whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5" />
            Export CSV
          </button>
          <button
            type="button"
            onClick={handleExportJson}
            className="flex-1 sm:flex-initial justify-center inline-flex items-center gap-1.5 min-h-[44px] sm:min-h-[40px] px-3.5 rounded-lg border border-[#D4CEC2] dark:border-[#343A35] bg-[#F7F5F0] dark:bg-[#242825] text-xs font-medium text-[#1A1D1A] dark:text-[#F2EFE9] hover:border-[#87968D] transition-colors whitespace-nowrap"
          >
            <FileJson className="w-3.5 h-3.5" />
            Backup JSON
          </button>
        </div>
      </div>

      {/* Inline Unsaved Batch Changes Prompt */}
      {confirmExitBatchEdit && viewMode === 'batchEdit' && (
        <div
          role="alert"
          className="rounded-xl border border-[#C96F43]/50 bg-[#C96F43]/10 px-4 py-2.5 flex flex-wrap items-center justify-between gap-2.5 text-xs"
        >
          <span className="text-[#1A1D1A] dark:text-[#F2EFE9] font-medium">
            You have unsaved edits in the Batch Edit Grid. Discard them and return to Ledger View?
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setConfirmExitBatchEdit(false)}
              className="min-h-[34px] px-3 rounded-lg border border-[#D4CEC2] dark:border-[#343A35] bg-[#F7F5F0] dark:bg-[#242825] text-xs font-medium text-[#1A1D1A] dark:text-[#F2EFE9]"
            >
              Keep Editing
            </button>
            <button
              type="button"
              onClick={() => {
                setConfirmExitBatchEdit(false);
                setBatchHasDirtyRows(false);
                setHasUnsavedFormChanges(false);
                setViewMode('ledger');
              }}
              className="min-h-[34px] px-3 rounded-lg bg-[#C96F43] hover:bg-[#B05B32] text-white text-xs font-semibold"
            >
              Discard &amp; Exit
            </button>
          </div>
        </div>
      )}

      {/* Search & Filter Toolbar */}
      <div className="space-y-2.5">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-3">
          <div className="sm:col-span-2 lg:col-span-6 relative">
            <Search className="w-4 h-4 text-[#555B55] dark:text-[#9FA6A0] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search vendor, brand, trip, trailer, notes, driver, or date…"
              aria-label="Search ledger entries"
              className="w-full min-h-[44px] pl-10 pr-3.5 rounded-lg border border-[#D4CEC2] dark:border-[#343A35] bg-[#F7F5F0] dark:bg-[#242825] text-base sm:text-sm text-[#1A1D1A] dark:text-[#F2EFE9] placeholder:text-[#555B55]/60 dark:placeholder:text-[#9FA6A0]/50 focus:outline-none focus:border-[#C96F43]"
            />
          </div>

          <div className="lg:col-span-3">
            <select
              aria-label="Filter by category"
              value={typeFilter}
              onChange={(e) => setTypeFilter(e.target.value as ExpenseType | 'all')}
              className="w-full min-h-[44px] px-3 rounded-lg border border-[#D4CEC2] dark:border-[#343A35] bg-[#F7F5F0] dark:bg-[#242825] text-sm text-[#1A1D1A] dark:text-[#F2EFE9]"
            >
              <option value="all">All Categories</option>
              <option value="fuel">Fuel</option>
              <option value="maintenance">Maintenance</option>
              <option value="insurance">Insurance</option>
              <option value="operating">Operating</option>
            </select>
          </div>

          <div className="lg:col-span-3">
            <select
              aria-label="Filter by trip"
              value={tripFilter}
              onChange={(e) => setTripFilter(e.target.value)}
              className="w-full min-h-[44px] px-3 rounded-lg border border-[#D4CEC2] dark:border-[#343A35] bg-[#F7F5F0] dark:bg-[#242825] text-sm text-[#1A1D1A] dark:text-[#F2EFE9]"
            >
              <option value="all">All Trips</option>
              <option value="unassigned">Unassigned Only</option>
              {vehicleTrips.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Quick Filter Toggles */}
        <div className="flex flex-wrap items-center gap-1.5">
          {(
            [
              { id: 'towing', label: 'Towing' },
              { id: 'offRoad', label: 'Off-Road' },
              { id: 'missed', label: 'Missed Fill-Up' },
              { id: 'review', label: 'Needs Review' },
              { id: 'usd', label: 'USD' },
            ] as { id: QuickFlagFilter; label: string }[]
          ).map((chip) => {
            const active = quickFlags.includes(chip.id);
            const isReview = chip.id === 'review';
            return (
              <button
                key={chip.id}
                type="button"
                aria-pressed={active}
                onClick={() => toggleQuickFlag(chip.id)}
                className={`min-h-[38px] sm:min-h-[34px] px-2.5 rounded-md border text-xs font-medium transition-colors inline-flex items-center gap-1.5 ${
                  active
                    ? 'border-[#C96F43] bg-[#C96F43]/15 text-[#C96F43]'
                    : isReview && reviewFlagsById.size > 0
                    ? 'border-[#C96F43]/45 bg-[#C96F43]/8 text-[#C96F43] hover:bg-[#C96F43]/14'
                    : 'border-[#D4CEC2] dark:border-[#343A35] bg-[#F7F5F0] dark:bg-[#242825] text-[#555B55] dark:text-[#9FA6A0] hover:text-[#1A1D1A] dark:hover:text-[#F2EFE9]'
                }`}
              >
                {isReview && <AlertTriangle className="w-3.5 h-3.5 shrink-0" />}
                <span>{chip.label}</span>
                {isReview && reviewFlagsById.size > 0 && (
                  <span
                    className={`px-1.5 py-0.5 rounded-full font-mono text-[10px] leading-none font-semibold ${
                      active ? 'bg-[#C96F43] text-white' : 'bg-[#C96F43]/18 text-[#C96F43]'
                    }`}
                  >
                    {reviewFlagsById.size}
                  </span>
                )}
              </button>
            );
          })}
          {trailers.length > 0 && (
            <select
              aria-label="Filter by trailer"
              value={trailerFilter}
              onChange={(e) => setTrailerFilter(e.target.value)}
              className="min-h-[38px] sm:min-h-[34px] px-2.5 rounded-md border border-[#D4CEC2] dark:border-[#343A35] bg-[#F7F5F0] dark:bg-[#242825] text-xs text-[#1A1D1A] dark:text-[#F2EFE9]"
            >
              <option value="all">All Trailers</option>
              {trailers.map((tr) => (
                <option key={tr.id} value={tr.id}>
                  Trailer: {tr.name}
                </option>
              ))}
            </select>
          )}
          {maintenanceTagOptions.length > 0 && (
            <select
              aria-label="Filter by maintenance tag"
              value={maintenanceTagFilter}
              onChange={(e) => setMaintenanceTagFilter(e.target.value)}
              className="min-h-[38px] sm:min-h-[34px] px-2.5 rounded-md border border-[#D4CEC2] dark:border-[#343A35] bg-[#F7F5F0] dark:bg-[#242825] text-xs text-[#1A1D1A] dark:text-[#F2EFE9]"
            >
              <option value="all">All Service Tags</option>
              {maintenanceTagOptions.map((tag) => (
                <option key={tag} value={tag}>
                  {tag}
                </option>
              ))}
            </select>
          )}
          {(quickFlags.length > 0 ||
            trailerFilter !== 'all' ||
            maintenanceTagFilter !== 'all') && (
            <button
              type="button"
              onClick={() => {
                setQuickFlags([]);
                setTrailerFilter('all');
                setMaintenanceTagFilter('all');
              }}
              className="min-h-[38px] sm:min-h-[34px] px-2 text-xs text-[#C96F43] hover:underline"
            >
              Clear filters
            </button>
          )}
        </div>
      </div>

      {/* Contextual Bulk Edit Action Bar (Ledger View only) */}
      {viewMode === 'ledger' &&
        (selectedIds.size > 0 || (selectionMode && viewportMode !== 'desktop')) && (
        <div
          role="region"
          aria-label="Bulk selection actions"
          className="lg:sticky lg:top-2 z-20 rounded-xl border border-[#C96F43]/50 bg-[#F7F5F0] dark:bg-[#242825] px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2.5 shadow-sm"
        >
          <div className="flex flex-wrap items-center gap-2.5 text-xs">
            <span className="font-semibold font-mono tabular-nums text-[#1A1D1A] dark:text-[#F2EFE9]">
              {selectedIds.size} selected
            </span>
            {filtered.length > 0 && (
              <button
                type="button"
                onClick={handleToggleSelectAllFiltered}
                className="font-medium text-[#C96F43] hover:underline whitespace-nowrap"
              >
                {allFilteredSelected
                  ? `Deselect all ${filtered.length} filtered`
                  : `Select all ${filtered.length} filtered`}
              </button>
            )}
            {viewportMode === 'desktop' && (
              <span className="hidden xl:inline text-[11px] text-[#555B55] dark:text-[#9FA6A0]">
                · Hold Shift to select a range
              </span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {confirmBulkDelete ? (
              <>
                <span className="text-xs font-semibold text-[#B8432E] dark:text-[#F07E68] mr-1">
                  Delete {selectedIds.size} {selectedIds.size === 1 ? 'entry' : 'entries'}?
                </span>
                <button
                  type="button"
                  disabled={deletingBulk}
                  onClick={() => setConfirmBulkDelete(false)}
                  className="min-h-[34px] px-3 rounded-lg border border-[#D4CEC2] dark:border-[#343A35] text-xs font-medium text-[#555B55] dark:text-[#9FA6A0] hover:text-[#1A1D1A] dark:hover:text-[#F2EFE9] transition-colors whitespace-nowrap"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={deletingBulk || selectedIds.size === 0}
                  onClick={() => void handleBulkDeleteSelected()}
                  className="min-h-[34px] px-3.5 rounded-lg bg-[#B8432E] hover:bg-[#993523] disabled:opacity-50 text-white text-xs font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  {deletingBulk ? 'Deleting…' : `Confirm Delete (${selectedIds.size})`}
                </button>
              </>
            ) : (
              <>
                <button
                  type="button"
                  onClick={handleClearSelection}
                  className="min-h-[34px] px-3 rounded-lg border border-[#D4CEC2] dark:border-[#343A35] text-xs font-medium text-[#555B55] dark:text-[#9FA6A0] hover:text-[#1A1D1A] dark:hover:text-[#F2EFE9] transition-colors whitespace-nowrap"
                >
                  Clear
                </button>
                <button
                  type="button"
                  disabled={selectedIds.size === 0}
                  onClick={() => setConfirmBulkDelete(true)}
                  className="min-h-[34px] px-3 rounded-lg border border-[#B8432E]/45 dark:border-[#F07E68]/45 bg-[#B8432E]/8 dark:bg-[#F07E68]/10 hover:bg-[#B8432E]/15 dark:hover:bg-[#F07E68]/20 disabled:opacity-50 text-[#B8432E] dark:text-[#F07E68] text-xs font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  Delete Selected
                </button>
                <button
                  type="button"
                  disabled={selectedIds.size === 0}
                  onClick={() => setShowBulkEditModal(true)}
                  className="min-h-[34px] px-3.5 rounded-lg bg-[#C96F43] hover:bg-[#B05B32] disabled:opacity-50 text-white text-xs font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
                >
                  <SlidersHorizontal className="w-3.5 h-3.5" />
                  Bulk Edit Fields
                </button>
              </>
            )}
          </div>
        </div>
      )}

      {/* Batch Edit Grid OR Virtualized Ledger Viewport */}
      {viewMode === 'batchEdit' ? (
        <Suspense fallback={<ViewLoadingSkeleton variant="section" />}>
          <LedgerSpreadsheetEditor
            expenses={filtered}
            allExpenses={expenses}
            trips={vehicleTrips}
            trailers={trailers}
            activeVehicleName={activeVehicle?.name}
            onSaveBatch={batchUpdateExpenses}
            onDeleteBatch={removeExpensesBatch}
            onDirtyChange={handleBatchDirtyChange}
            onNotify={pushToast}
          />
        </Suspense>
      ) : (
      <div ref={listContainerRef}>
        {filtered.length === 0 ? (
          <div className="rounded-xl bg-[#F7F5F0] dark:bg-[#242825] border border-[#D4CEC2] dark:border-[#343A35] p-10 text-center text-sm text-[#555B55] dark:text-[#9FA6A0]">
            No matching expense records found.
          </div>
        ) : viewportMode === 'desktop' ? (
          /* Desktop High-Density Virtualized Table (>= 1024px) */
          <div
            role="table"
            aria-label="Expense ledger table"
            className="rounded-xl bg-[#F7F5F0] dark:bg-[#242825] border border-[#D4CEC2] dark:border-[#343A35] overflow-hidden"
          >
            {/* Column Headers */}
            <div
              role="rowgroup"
              className="border-b border-[#D4CEC2] dark:border-[#343A35] bg-[#EBE7DF]/50 dark:bg-[#181A18]/50 text-xs font-medium text-[#555B55] dark:text-[#9FA6A0]"
            >
              <div
                role="row"
                className="grid grid-cols-[44px_118px_168px_minmax(200px,1fr)_136px_118px_124px] xl:grid-cols-[44px_118px_168px_minmax(220px,1fr)_136px_118px_100px_124px]"
              >
                <div role="columnheader" className="py-3 pl-3.5 pr-1 flex items-center justify-center">
                  <input
                    ref={selectAllCheckboxRef}
                    type="checkbox"
                    checked={allFilteredSelected}
                    onChange={handleToggleSelectAllFiltered}
                    aria-label={
                      allFilteredSelected
                        ? 'Deselect all filtered entries'
                        : 'Select all filtered entries'
                    }
                    className="w-4 h-4 rounded accent-[#C96F43] cursor-pointer"
                  />
                </div>
                <div role="columnheader" className="py-3 px-4">
                  <button
                    type="button"
                    onClick={() => toggleSort('date')}
                    className="hover:text-[#1A1D1A] dark:hover:text-[#F2EFE9] whitespace-nowrap"
                  >
                    Date
                    <SortIndicator col="date" />
                  </button>
                </div>
                <div role="columnheader" className="py-3 px-4">
                  <button
                    type="button"
                    onClick={() => toggleSort('type')}
                    className="hover:text-[#1A1D1A] dark:hover:text-[#F2EFE9] whitespace-nowrap"
                  >
                    Category
                    <SortIndicator col="type" />
                  </button>
                </div>
                <div role="columnheader" className="py-3 px-4">
                  Details &amp; Vendor
                </div>
                <div role="columnheader" className="py-3 px-4 text-right">
                  <button
                    type="button"
                    onClick={() => toggleSort('odometer')}
                    className="hover:text-[#1A1D1A] dark:hover:text-[#F2EFE9] whitespace-nowrap"
                  >
                    Odometer
                    <SortIndicator col="odometer" />
                  </button>
                </div>
                <div role="columnheader" className="py-3 px-4 text-right">
                  <button
                    type="button"
                    onClick={() => toggleSort('totalCost')}
                    className="hover:text-[#1A1D1A] dark:hover:text-[#F2EFE9] whitespace-nowrap"
                  >
                    Total
                    <SortIndicator col="totalCost" />
                  </button>
                </div>
                <div role="columnheader" className="py-3 px-4 hidden xl:block">
                  Driver
                </div>
                <div role="columnheader" className="py-3 px-4 text-right">
                  Actions
                </div>
              </div>
            </div>

            {/* Virtualized Body */}
            <div
              role="rowgroup"
              style={{
                height: `${virtualizer.getTotalSize()}px`,
                width: '100%',
                position: 'relative',
              }}
            >
              {virtualItems.map((virtualRow) => {
                const exp = filtered[virtualRow.index];
                if (!exp) return null;
                return (
                  <div
                    key={exp.id}
                    data-index={virtualRow.index}
                    ref={virtualizer.measureElement}
                    style={{
                      position: 'absolute',
                      top: 0,
                      left: 0,
                      width: '100%',
                      transform: `translateY(${virtualRow.start - virtualizer.options.scrollMargin}px)`,
                    }}
                  >
                    <LedgerDesktopRow
                      exp={exp}
                      flags={reviewFlagsById.get(exp.id) || EMPTY_FLAGS}
                      attachmentCount={attachmentCountByExpenseId.get(exp.id) || 0}
                      linkedTrip={exp.tripId ? tripMap.get(exp.tripId) : undefined}
                      linkedTrailer={exp.trailerId ? trailerMap.get(exp.trailerId) : undefined}
                      planMap={planMap}
                      isSelected={selectedIds.has(exp.id)}
                      showSelectionCheckbox={true}
                      isConfirmingDelete={confirmDeleteId === exp.id}
                      onToggleSelect={handleToggleSelect}
                      onEdit={onEditExpense}
                      onQuickFix={handleQuickFixExpense}
                      onViewReceipt={handleViewReceipt}
                      onRequestDelete={handleRequestDelete}
                      onConfirmDelete={handleConfirmDelete}
                      onCancelDelete={handleCancelDelete}
                    />
                  </div>
                );
              })}
            </div>
          </div>
        ) : (
          /* Mobile (1-col) & Portrait Tablet (2-col) Virtualized Cards (< 1024px) */
          <div
            style={{
              height: `${virtualizer.getTotalSize()}px`,
              width: '100%',
              position: 'relative',
            }}
          >
            {virtualItems.map((virtualRow) => {
              if (viewportMode === 'tablet') {
                const firstIdx = virtualRow.index * 2;
                const pair = [filtered[firstIdx], filtered[firstIdx + 1]].filter(
                  Boolean
                ) as Expense[];
                if (pair.length === 0) return null;
                return (
                  <div
                    key={pair[0].id}
                    data-index={virtualRow.index}
                    ref={virtualizer.measureElement}
                    style={{
                      position: 'absolute',
                      top: 0,
                      left: 0,
                      width: '100%',
                      transform: `translateY(${virtualRow.start - virtualizer.options.scrollMargin}px)`,
                    }}
                    className="pb-3 grid grid-cols-2 gap-3"
                  >
                    {pair.map((exp) => (
                      <LedgerCard
                        key={exp.id}
                        exp={exp}
                        flags={reviewFlagsById.get(exp.id) || EMPTY_FLAGS}
                        attachmentCount={attachmentCountByExpenseId.get(exp.id) || 0}
                        linkedTrip={exp.tripId ? tripMap.get(exp.tripId) : undefined}
                        linkedTrailer={exp.trailerId ? trailerMap.get(exp.trailerId) : undefined}
                        planMap={planMap}
                        isSelected={selectedIds.has(exp.id)}
                        showSelectionCheckbox={showMobileCheckboxes}
                        isConfirmingDelete={confirmDeleteId === exp.id}
                        onToggleSelect={handleToggleSelect}
                        onEdit={onEditExpense}
                        onQuickFix={handleQuickFixExpense}
                        onViewReceipt={handleViewReceipt}
                        onRequestDelete={handleRequestDelete}
                        onConfirmDelete={handleConfirmDelete}
                        onCancelDelete={handleCancelDelete}
                      />
                    ))}
                  </div>
                );
              }

              const exp = filtered[virtualRow.index];
              if (!exp) return null;
              return (
                <div
                  key={exp.id}
                  data-index={virtualRow.index}
                  ref={virtualizer.measureElement}
                  style={{
                    position: 'absolute',
                    top: 0,
                    left: 0,
                    width: '100%',
                    transform: `translateY(${virtualRow.start - virtualizer.options.scrollMargin}px)`,
                  }}
                  className="pb-3"
                >
                  <LedgerCard
                    exp={exp}
                    flags={reviewFlagsById.get(exp.id) || EMPTY_FLAGS}
                    attachmentCount={attachmentCountByExpenseId.get(exp.id) || 0}
                    linkedTrip={exp.tripId ? tripMap.get(exp.tripId) : undefined}
                    linkedTrailer={exp.trailerId ? trailerMap.get(exp.trailerId) : undefined}
                    planMap={planMap}
                    isSelected={selectedIds.has(exp.id)}
                    showSelectionCheckbox={showMobileCheckboxes}
                    isConfirmingDelete={confirmDeleteId === exp.id}
                    onToggleSelect={handleToggleSelect}
                    onEdit={onEditExpense}
                    onQuickFix={handleQuickFixExpense}
                    onViewReceipt={handleViewReceipt}
                    onRequestDelete={handleRequestDelete}
                    onConfirmDelete={handleConfirmDelete}
                    onCancelDelete={handleCancelDelete}
                  />
                </div>
              );
            })}
          </div>
        )}
      </div>
      )}

      {/* Bulk Edit Selected Expenses Modal */}
      {showBulkEditModal && selectedExpenses.length > 0 && (
        <Suspense fallback={<ViewLoadingSkeleton variant="modal" />}>
          <BulkEditExpensesModal
            selectedExpenses={selectedExpenses}
            allExpenses={expenses}
            vehicles={vehicles}
            trailers={trailers}
            trips={vehicleTrips}
            onApply={handleApplyBulkEdit}
            onDeleteSelected={handleBulkDeleteSelected}
            onClose={() => setShowBulkEditModal(false)}
          />
        </Suspense>
      )}

      {/* Archived Receipt / Multi-Attachment Viewer Modal */}
      {viewingReceiptExpense && (
        <Suspense fallback={<ViewLoadingSkeleton variant="modal" />}>
          <ReceiptViewerModal
            entityType="expense"
            entityId={viewingReceiptExpense.id}
            expense={viewingReceiptExpense}
            onClose={handleCloseReceipt}
            onDeleteAttachment={deleteAttachment}
          />
        </Suspense>
      )}
    </div>
  );
};
