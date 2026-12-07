import React, { useMemo, useState } from 'react';
import {
  ArrowUpRight,
  ChevronDown,
  ChevronUp,
  Flag,
  Fuel,
  Gauge,
  History,
  Mountain,
  Route,
} from 'lucide-react';
import type { Expense, Trip, Vehicle } from '../types';
import {
  buildTrailerMileageTimeline,
  formatNumber,
  type TrailerMileageLeg,
} from '../utils/calculations';

interface TrailerMileageHistoryPanelProps {
  trailer: Vehicle;
  trips: Trip[];
  expenses: Expense[];
  vehicles: Vehicle[];
  onOpenTrip?: (tripId: string) => void;
  onEditExpense?: (expense: Expense) => void;
  defaultExpanded?: boolean;
  className?: string;
}

export const TrailerMileageHistoryPanel: React.FC<TrailerMileageHistoryPanelProps> = ({
  trailer,
  trips,
  expenses,
  vehicles,
  onOpenTrip,
  onEditExpense,
  defaultExpanded = false,
  className = '',
}) => {
  const [expanded, setExpanded] = useState(defaultExpanded);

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
    if (leg.sourceType === 'trip' && onOpenTrip) {
      onOpenTrip(leg.sourceId);
      return;
    }
    if (leg.sourceType === 'fuel' && onEditExpense) {
      const exp = expenseMap.get(leg.sourceId);
      if (exp) onEditExpense(exp);
    }
  };

  return (
    <div
      className={`rounded-lg border border-[#D4CEC2]/80 dark:border-[#343A35]/80 bg-[#EBE7DF]/45 dark:bg-[#181A18]/50 overflow-hidden ${className}`}
    >
      <button
        type="button"
        onClick={() => setExpanded((prev) => !prev)}
        aria-expanded={expanded}
        className="w-full min-h-[40px] px-3 py-2 flex items-center justify-between gap-2 text-left hover:bg-[#EBE7DF]/80 dark:hover:bg-[#181A18]/80 transition-colors"
      >
        <span className="inline-flex items-center gap-2 text-xs font-semibold text-[#1A1D1A] dark:text-[#F2EFE9] min-w-0">
          <History className="w-3.5 h-3.5 text-[#C96F43] shrink-0" />
          <span className="truncate">
            Mileage History · Contributing Trips &amp; Towing Legs ({contributingLegsCount})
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

      {expanded && (
        <div className="border-t border-[#D4CEC2]/70 dark:border-[#343A35]/70 bg-[#F7F5F0]/75 dark:bg-[#242825]/65">
          {timeline.length === 0 ? (
            <div className="px-3.5 py-4 text-xs text-[#555B55] dark:text-[#9FA6A0]">
              No trips, standalone towing fill-ups, or initial odometer baseline recorded for{' '}
              <span className="font-medium text-[#1A1D1A] dark:text-[#F2EFE9]">{trailer.name}</span>{' '}
              yet. Assign this trailer to a trip or towing fuel stop to build its mileage ledger.
            </div>
          ) : (
            <>
              {/* Desktop Header Row */}
              <div className="hidden sm:grid sm:grid-cols-[92px_96px_1fr_92px_102px] gap-2 px-3.5 py-2 border-b border-[#D4CEC2]/60 dark:border-[#343A35]/60 text-[10px] uppercase tracking-wider font-semibold text-[#555B55] dark:text-[#9FA6A0]">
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
                  const isBaseline = leg.sourceType === 'baseline';
                  const canJump =
                    (isTrip && Boolean(onOpenTrip)) ||
                    (isFuel && Boolean(onEditExpense && expenseMap.has(leg.sourceId)));

                  const sourceMeta = isBaseline
                    ? {
                        label: 'Baseline',
                        Icon: Flag,
                        classes:
                          'text-[#555B55] dark:text-[#9FA6A0] bg-[#EBE7DF] dark:bg-[#181A18] border-[#D4CEC2] dark:border-[#343A35]',
                      }
                    : isTrip
                    ? {
                        label: 'Trip',
                        Icon: Route,
                        classes:
                          'text-[#C96F43] bg-[#C96F43]/12 border-[#C96F43]/30',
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

                  return (
                    <li
                      key={leg.id}
                      className="px-3.5 py-2.5 text-xs hover:bg-[#EBE7DF]/35 dark:hover:bg-[#181A18]/35 transition-colors"
                    >
                      <div className="flex flex-col sm:grid sm:grid-cols-[92px_96px_1fr_92px_102px] sm:items-center gap-1.5 sm:gap-2">
                        {/* Date */}
                        <div className="flex items-center justify-between sm:block gap-2">
                          <span className="font-mono tabular-nums text-[11px] text-[#555B55] dark:text-[#9FA6A0]">
                            {leg.date || 'Initial'}
                          </span>
                          {/* Mobile Source Badge + Running Odo inline */}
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

                        {/* Label, Tow Vehicle & Detail */}
                        <div className="min-w-0 space-y-0.5">
                          <div className="flex items-center gap-1.5 min-w-0 flex-wrap">
                            {canJump ? (
                              <button
                                type="button"
                                onClick={() => handleRowAction(leg)}
                                className="inline-flex items-center gap-1 font-semibold text-[#1A1D1A] dark:text-[#F2EFE9] hover:text-[#C96F43] dark:hover:text-[#E28A5D] transition-colors text-left truncate max-w-full"
                                title={
                                  isTrip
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
                                  {formatNumber(leg.startOdometer!)} → {formatNumber(leg.endOdometer!)} km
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
                              isBaseline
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
            Towing fuel fill-ups inside a logged trip&apos;s date window are automatically excluded
            to prevent double-counting.
          </div>
        </div>
      )}
    </div>
  );
};
