import React, { useMemo, useState } from 'react';
import {
  ArrowUpRight,
  ChevronDown,
  ChevronUp,
  Flag,
  Fuel,
  Gauge,
  History,
  Layers,
  Mountain,
  Plus,
  Route,
} from 'lucide-react';
import type { Expense, Trip, TripDraft, Vehicle } from '../types';
import { useTrips } from '../context/records/TripsContext';
import {
  buildTrailerMileageTimeline,
  formatBulkPeriodLabel,
  formatNumber,
  type TrailerMileageLeg,
} from '../utils/calculations';
import { HistoricalTrailerMileageModal } from '../features/trips/HistoricalTrailerMileageModal';

interface TrailerMileageHistoryPanelProps {
  trailer: Vehicle;
  trips: Trip[];
  expenses: Expense[];
  vehicles: Vehicle[];
  onOpenTrip?: (tripId: string) => void;
  onEditExpense?: (expense: Expense) => void;
  onAddTrip?: (draft: TripDraft) => Promise<string | void>;
  defaultExpanded?: boolean;
  className?: string;
}

function getBulkReconciliationSubtext(leg: TrailerMileageLeg): string {
  const gross = leg.grossEstimateKm ?? leg.distanceKm;
  const deducted = leg.deductedKm ?? 0;
  const period = formatBulkPeriodLabel(leg.windowStartDate, leg.windowEndDate);

  if (leg.distanceKm === 0 && deducted > 0) {
    return `Fully covered by logged trips (${formatNumber(gross)} km est. · ${formatNumber(deducted)} km logged in ${period})`;
  }
  if (deducted > 0) {
    return `${formatNumber(gross)} km est. − ${formatNumber(deducted)} km logged in ${period}`;
  }
  return `${formatNumber(gross)} km est. in ${period}`;
}

export const TrailerMileageHistoryPanel: React.FC<TrailerMileageHistoryPanelProps> = ({
  trailer,
  trips,
  expenses,
  vehicles,
  onOpenTrip,
  onEditExpense,
  onAddTrip,
  defaultExpanded = false,
  className = '',
}) => {
  const { addTrip } = useTrips();
  const [expanded, setExpanded] = useState(defaultExpanded);
  const [historicalModalOpen, setHistoricalModalOpen] = useState(false);

  const motorizedVehicles = useMemo(
    () => vehicles.filter((v) => v.vehicleType !== 'trailer' && !v.deletedAt),
    [vehicles]
  );

  const timeline = useMemo(
    () =>
      buildTrailerMileageTimeline(trailer, trips, expenses, vehicles, {
        includeBaseline: true,
      }),
    [trailer, trips, expenses, vehicles]
  );

  const contributingLegsCount = useMemo(
    () => timeline.filter((leg) => leg.sourceType !== 'baseline').length,
    [timeline]
  );

  const expenseMap = useMemo(
    () => new Map(expenses.map((exp) => [exp.id, exp])),
    [expenses]
  );

  const totalTowedAdded = useMemo(
    () =>
      timeline.reduce(
        (sum, leg) => (leg.sourceType === 'baseline' ? sum : sum + leg.distanceKm),
        0
      ),
    [timeline]
  );

  const handleRowAction = (leg: TrailerMileageLeg) => {
    if ((leg.sourceType === 'trip' || leg.sourceType === 'bulk_estimate') && onOpenTrip) {
      onOpenTrip(leg.sourceId);
      return;
    }
    if (leg.sourceType === 'fuel' && onEditExpense) {
      const exp = expenseMap.get(leg.sourceId);
      if (exp) onEditExpense(exp);
    }
  };

  const handleSaveHistoricalTrip = async (draft: TripDraft) => {
    if (onAddTrip) {
      await onAddTrip(draft);
    } else {
      await addTrip(draft);
    }
    setExpanded(true);
  };

  return (
    <div
      className={`rounded-lg border border-[#D4CEC2]/80 dark:border-[#343A35]/80 bg-[#EBE7DF]/45 dark:bg-[#181A18]/50 overflow-hidden ${className}`}
    >
      <div className="flex items-center justify-between gap-2 px-3 py-1.5">
        <button
          type="button"
          onClick={() => setExpanded((prev) => !prev)}
          aria-expanded={expanded}
          className="flex-1 min-h-[36px] py-1 flex items-center justify-between gap-2 text-left rounded-md hover:bg-[#EBE7DF]/80 dark:hover:bg-[#181A18]/80 px-1 -mx-1 transition-colors min-w-0"
        >
          <span className="inline-flex items-center gap-2 text-xs font-semibold text-[#1A1D1A] dark:text-[#F2EFE9] min-w-0">
            <History className="w-3.5 h-3.5 text-[#C96F43] shrink-0" />
            <span className="truncate">
              Mileage History · Contributing Legs ({contributingLegsCount})
            </span>
          </span>
          <span className="inline-flex items-center gap-1.5 text-[11px] font-mono tabular-nums text-[#555B55] dark:text-[#9FA6A0] shrink-0">
            {contributingLegsCount > 0 && (
              <span className="hidden sm:inline">+{formatNumber(totalTowedAdded)} km</span>
            )}
            {expanded ? (
              <ChevronUp className="w-3.5 h-3.5" />
            ) : (
              <ChevronDown className="w-3.5 h-3.5" />
            )}
          </span>
        </button>

        <button
          type="button"
          onClick={() => setHistoricalModalOpen(true)}
          className="min-h-[32px] px-2.5 rounded-md border border-[#C96F43]/45 bg-[#C96F43]/10 hover:bg-[#C96F43]/20 text-[#C96F43] text-[11px] font-semibold inline-flex items-center gap-1 shrink-0 transition-colors whitespace-nowrap"
        >
          <Plus className="w-3 h-3" />
          <span>Add Historical Mileage</span>
        </button>
      </div>

      {expanded && (
        <div className="border-t border-[#D4CEC2]/70 dark:border-[#343A35]/70 bg-[#F7F5F0]/75 dark:bg-[#242825]/65">
          {timeline.length === 0 ? (
            <div className="px-3.5 py-4 text-xs text-[#555B55] dark:text-[#9FA6A0] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <span>
                No trips, towing fuel legs, historical estimates, or initial odometer baseline
                recorded for{' '}
                <span className="font-medium text-[#1A1D1A] dark:text-[#F2EFE9]">
                  {trailer.name}
                </span>{' '}
                yet.
              </span>
              <button
                type="button"
                onClick={() => setHistoricalModalOpen(true)}
                className="min-h-[36px] px-3 rounded-lg bg-[#C96F43] hover:bg-[#B05B32] text-white text-xs font-semibold inline-flex items-center justify-center gap-1 shrink-0"
              >
                <Plus className="w-3.5 h-3.5" />
                Add Historical Mileage
              </button>
            </div>
          ) : (
            <>
              {/* Desktop Header Row */}
              <div className="hidden sm:grid sm:grid-cols-[92px_98px_1fr_92px_102px] gap-2 px-3.5 py-2 border-b border-[#D4CEC2]/60 dark:border-[#343A35]/60 text-[10px] uppercase tracking-wider font-semibold text-[#555B55] dark:text-[#9FA6A0]">
                <span>Date</span>
                <span>Source</span>
                <span>Trip / Tow Leg</span>
                <span className="text-right">Leg km</span>
                <span className="text-right">Running Odo</span>
              </div>

              <ul className="divide-y divide-[#D4CEC2]/60 dark:divide-[#343A35]/60">
                {timeline.map((leg) => {
                  const isTrip = leg.sourceType === 'trip';
                  const isFuel = leg.sourceType === 'fuel';
                  const isBulk = leg.sourceType === 'bulk_estimate';
                  const isBaseline = leg.sourceType === 'baseline';
                  const canJump =
                    ((isTrip || isBulk) && Boolean(onOpenTrip)) ||
                    (isFuel && Boolean(onEditExpense && expenseMap.has(leg.sourceId)));

                  const sourceMeta = isBaseline
                    ? {
                        label: 'Baseline',
                        Icon: Flag,
                        classes:
                          'text-[#555B55] dark:text-[#9FA6A0] bg-[#EBE7DF] dark:bg-[#181A18] border-[#D4CEC2] dark:border-[#343A35]',
                      }
                    : isBulk
                    ? {
                        label: 'Bulk Est.',
                        Icon: Layers,
                        classes:
                          'text-[#8C5A1E] dark:text-[#E5B87B] bg-[#C98A3A]/15 border-[#C98A3A]/35',
                      }
                    : isTrip
                    ? {
                        label: 'Trip',
                        Icon: Route,
                        classes: 'text-[#C96F43] bg-[#C96F43]/12 border-[#C96F43]/30',
                      }
                    : {
                        label: 'Towing Fuel',
                        Icon: Fuel,
                        classes:
                          'text-[#4E5E55] dark:text-[#B5C4BB] bg-[#87968D]/15 border-[#87968D]/35',
                      };

                  const SourceIcon = sourceMeta.Icon;
                  const hasOdoSpan =
                    typeof leg.startOdometer === 'number' &&
                    typeof leg.endOdometer === 'number' &&
                    leg.endOdometer > leg.startOdometer;
                  const bulkSubtext = isBulk ? getBulkReconciliationSubtext(leg) : null;

                  return (
                    <li
                      key={leg.id}
                      className="px-3.5 py-2.5 text-xs hover:bg-[#EBE7DF]/35 dark:hover:bg-[#181A18]/35 transition-colors"
                    >
                      <div className="flex flex-col sm:grid sm:grid-cols-[92px_98px_1fr_92px_102px] sm:items-center gap-1.5 sm:gap-2">
                        {/* Date */}
                        <div className="flex items-center justify-between sm:block gap-2">
                          <span className="font-mono tabular-nums text-[11px] text-[#555B55] dark:text-[#9FA6A0]">
                            {leg.date || 'Initial'}
                          </span>
                          {/* Mobile Source Badge */}
                          <span
                            className={`sm:hidden inline-flex items-center gap-1 px-1.5 py-0.5 rounded border text-[10px] font-semibold ${sourceMeta.classes}`}
                          >
                            <SourceIcon className="w-3 h-3 shrink-0" />
                            {sourceMeta.label}
                          </span>
                        </div>

                        {/* Desktop Source Badge */}
                        <div className="hidden sm:flex items-center">
                          <span
                            className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded border text-[10px] font-semibold whitespace-nowrap ${sourceMeta.classes}`}
                          >
                            <SourceIcon className="w-3 h-3 shrink-0" />
                            {sourceMeta.label}
                          </span>
                        </div>

                        {/* Label, Reconciliation Subtext, Tow Vehicle & Detail */}
                        <div className="min-w-0 space-y-0.5">
                          <div className="flex items-center gap-1.5 min-w-0 flex-wrap">
                            {canJump ? (
                              <button
                                type="button"
                                onClick={() => handleRowAction(leg)}
                                className="inline-flex items-center gap-1 font-semibold text-[#1A1D1A] dark:text-[#F2EFE9] hover:text-[#C96F43] dark:hover:text-[#E28A5D] transition-colors text-left truncate max-w-full"
                                title={
                                  isBulk
                                    ? `Edit bulk estimate: ${leg.label}`
                                    : isTrip
                                    ? `Open trip: ${leg.label}`
                                    : `Inspect towing fuel entry: ${leg.label}`
                                }
                              >
                                <span className="truncate">{leg.label}</span>
                                <ArrowUpRight className="w-3 h-3 text-[#C96F43] shrink-0" />
                              </button>
                            ) : (
                              <span className="font-semibold text-[#1A1D1A] dark:text-[#F2EFE9] truncate">
                                {leg.label}
                              </span>
                            )}
                            {leg.isOffRoad && (
                              <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-[#87968D]/20 text-[#4E5E55] dark:text-[#B5C4BB] text-[10px] font-semibold shrink-0">
                                <Mountain className="w-2.5 h-2.5" />
                                Off-Road
                              </span>
                            )}
                          </div>

                          {bulkSubtext && (
                            <p className="text-[11px] font-mono tabular-nums text-[#8C5A1E] dark:text-[#E5B87B]">
                              {bulkSubtext}
                            </p>
                          )}

                          {(leg.towVehicleName || hasOdoSpan || leg.notes) && (
                            <p className="text-[11px] text-[#555B55] dark:text-[#9FA6A0] flex flex-wrap items-center gap-x-2 gap-y-0.5">
                              {leg.towVehicleName && (
                                <span className="font-medium text-[#3A403A] dark:text-[#C5CCC6]">
                                  Tow: {leg.towVehicleName}
                                </span>
                              )}
                              {hasOdoSpan && (
                                <span className="font-mono tabular-nums inline-flex items-center gap-1">
                                  <Gauge className="w-3 h-3 text-[#87968D] shrink-0" />
                                  {formatNumber(leg.startOdometer!)} →{' '}
                                  {formatNumber(leg.endOdometer!)} km
                                </span>
                              )}
                              {leg.notes && (
                                <span className="truncate max-w-[260px]" title={leg.notes}>
                                  · {leg.notes}
                                </span>
                              )}
                            </p>
                          )}
                        </div>

                        {/* Mobile Distance + Running Odo Row / Desktop Aligned Columns */}
                        <div className="flex items-center justify-between sm:contents pt-0.5 sm:pt-0 font-mono tabular-nums">
                          <span
                            className={`text-right font-semibold ${
                              isBaseline || leg.distanceKm === 0
                                ? 'text-[#555B55] dark:text-[#9FA6A0]'
                                : 'text-[#C96F43]'
                            }`}
                          >
                            {isBaseline ? '—' : `+${formatNumber(leg.distanceKm)} km`}
                          </span>
                          <span className="text-right font-semibold text-[#1A1D1A] dark:text-[#F2EFE9]">
                            <span className="sm:hidden font-sans font-normal text-[10px] uppercase text-[#555B55] dark:text-[#9FA6A0] mr-1">
                              Odo
                            </span>
                            {formatNumber(leg.cumulativeOdometer)} km
                          </span>
                        </div>
                      </div>
                    </li>
                  );
                })}
              </ul>
            </>
          )}

          <div className="px-3.5 py-2 border-t border-[#D4CEC2]/60 dark:border-[#343A35]/60 bg-[#EBE7DF]/35 dark:bg-[#181A18]/40 text-[11px] text-[#555B55] dark:text-[#9FA6A0]">
            Calculated from towing fuel legs (excluding unhitched legs inside trips), towing trips
            without tagged fuel records, and bulk period estimates (automatically reduced by any
            trips or towing fuel logged inside each period).
          </div>
        </div>
      )}

      <HistoricalTrailerMileageModal
        isOpen={historicalModalOpen}
        trailer={trailer}
        motorizedVehicles={motorizedVehicles}
        trips={trips}
        expenses={expenses}
        onClose={() => setHistoricalModalOpen(false)}
        onSaveTrip={handleSaveHistoricalTrip}
      />
    </div>
  );
};
