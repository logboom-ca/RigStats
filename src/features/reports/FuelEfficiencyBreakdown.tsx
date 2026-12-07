import React, { useMemo } from 'react';
import { Caravan, Fuel } from 'lucide-react';
import {
  TRAILER_TYPE_LABELS,
  type Expense,
  type TrailerMileageSummary,
  type TrailerType,
  type Trip,
  type Vehicle,
} from '../../types';
import {
  calculateFuelEconomySeries,
  formatNumber,
  lPer100KmToMpgUs,
} from '../../utils/calculations';
import { TrailerMileageHistoryPanel } from '../../components/TrailerMileageHistoryPanel';

export interface TrailerReportRow {
  trailer: Vehicle;
  summary: TrailerMileageSummary;
}

interface FuelEfficiencyBreakdownProps {
  selectedVehicle: Vehicle;
  vehicleAllExpenses: Expense[];
  trailerReportRows: TrailerReportRow[];
  trips?: Trip[];
  allExpenses?: Expense[];
  vehicles?: Vehicle[];
  onOpenTrip?: (tripId: string) => void;
  onEditExpense?: (expense: Expense) => void;
}

interface EconomyBucketStats {
  count: number;
  distanceKm: number;
  litresUsed: number;
  lPer100Km: number | null;
  mpgUs: number | null;
}

function summarizeBucket(
  points: ReturnType<typeof calculateFuelEconomySeries>
): EconomyBucketStats {
  if (points.length === 0) {
    return { count: 0, distanceKm: 0, litresUsed: 0, lPer100Km: null, mpgUs: null };
  }
  const distanceKm = points.reduce((sum, p) => sum + p.distanceKm, 0);
  const litresUsed = points.reduce((sum, p) => sum + p.litresUsed, 0);
  const lPer100Km = distanceKm > 0 ? (litresUsed / distanceKm) * 100 : null;
  return {
    count: points.length,
    distanceKm,
    litresUsed,
    lPer100Km,
    mpgUs: lPer100Km !== null ? lPer100KmToMpgUs(lPer100Km) : null,
  };
}

export const FuelEfficiencyBreakdown: React.FC<FuelEfficiencyBreakdownProps> = ({
  selectedVehicle,
  vehicleAllExpenses,
  trailerReportRows,
  trips = [],
  allExpenses,
  vehicles = [],
  onOpenTrip,
  onEditExpense,
}) => {
  const isTrailer = selectedVehicle.vehicleType === 'trailer';
  const timelineExpenses = allExpenses ?? vehicleAllExpenses;

  const economyBreakdown = useMemo(() => {
    if (isTrailer) {
      const empty = summarizeBucket([]);
      return { totalIntervals: 0, paved: empty, towing: empty, offRoad: empty };
    }
    const series = calculateFuelEconomySeries(vehicleAllExpenses, [selectedVehicle]);
    const paved = summarizeBucket(series.filter((p) => !p.towing && !p.isOffRoad));
    const towing = summarizeBucket(series.filter((p) => p.towing));
    const offRoad = summarizeBucket(series.filter((p) => p.isOffRoad));
    return { totalIntervals: series.length, paved, towing, offRoad };
  }, [vehicleAllExpenses, selectedVehicle, isTrailer]);

  const showFuelBreakdown = !isTrailer && economyBreakdown.totalIntervals > 0;
  const showTrailerRollup = trailerReportRows.length > 0;

  if (!showFuelBreakdown && !showTrailerRollup) return null;

  return (
    <div className="space-y-6">
      {showFuelBreakdown && (
        <section
          aria-label="Fuel efficiency breakdown by driving condition"
          className="rounded-xl bg-[#F7F5F0] dark:bg-[#242825] border border-[#D4CEC2] dark:border-[#343A35] p-4 sm:p-5 space-y-3"
        >
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-semibold text-[#1A1D1A] dark:text-[#F2EFE9] inline-flex items-center gap-2">
                <Fuel className="w-4 h-4 text-[#87968D] shrink-0" />
                Fuel Efficiency Breakdown
              </h2>
              <p className="text-xs text-[#555B55] dark:text-[#9FA6A0] mt-0.5">
                Weighted full-tank economy separated by paved unladen, towing, and off-road duty
              </p>
            </div>
            <span className="text-xs font-mono tabular-nums text-[#555B55] dark:text-[#9FA6A0] shrink-0">
              {economyBreakdown.totalIntervals}{' '}
              {economyBreakdown.totalIntervals === 1 ? 'interval' : 'intervals'}
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5 pt-3 border-t border-[#D4CEC2]/70 dark:border-[#343A35]/70">
            {(
              [
                {
                  id: 'paved',
                  label: 'Paved / Unladen',
                  accent: 'text-[#1A1D1A] dark:text-[#F2EFE9]',
                  stats: economyBreakdown.paved,
                },
                {
                  id: 'towing',
                  label: 'Towing Duty',
                  accent: 'text-[#C96F43]',
                  stats: economyBreakdown.towing,
                },
                {
                  id: 'offroad',
                  label: 'Off-Road / Trail',
                  accent: 'text-[#4E5E55] dark:text-[#B5C4BB]',
                  stats: economyBreakdown.offRoad,
                },
              ] as const
            ).map((bucket) => (
              <div
                key={bucket.id}
                className="rounded-lg bg-[#EBE7DF]/55 dark:bg-[#181A18]/60 border border-[#D4CEC2]/70 dark:border-[#343A35]/70 p-3 space-y-1"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-medium text-[#555B55] dark:text-[#9FA6A0]">
                    {bucket.label}
                  </span>
                  <span className="text-[11px] font-mono tabular-nums text-[#555B55] dark:text-[#9FA6A0]">
                    {bucket.stats.count} {bucket.stats.count === 1 ? 'tank' : 'tanks'}
                  </span>
                </div>
                {bucket.stats.lPer100Km !== null ? (
                  <>
                    <p className={`font-mono tabular-nums text-xl font-bold ${bucket.accent}`}>
                      {bucket.stats.lPer100Km.toFixed(1)}{' '}
                      <span className="text-xs font-normal text-[#555B55] dark:text-[#9FA6A0]">
                        L/100km
                      </span>
                    </p>
                    <p className="text-[11px] font-mono tabular-nums text-[#555B55] dark:text-[#9FA6A0]">
                      {bucket.stats.mpgUs !== null ? `${bucket.stats.mpgUs.toFixed(1)} US MPG · ` : ''}
                      {formatNumber(Math.round(bucket.stats.distanceKm))} km ·{' '}
                      {formatNumber(bucket.stats.litresUsed, 0)} L
                    </p>
                  </>
                ) : (
                  <p className="text-xs text-[#555B55] dark:text-[#9FA6A0] pt-1">
                    No full-tank intervals logged
                  </p>
                )}
              </div>
            ))}
          </div>
        </section>
      )}

      {showTrailerRollup && (
        <section
          aria-label="Trailers and travel nights summary"
          className="rounded-xl bg-[#F7F5F0] dark:bg-[#242825] border border-[#D4CEC2] dark:border-[#343A35] p-4 sm:p-5 space-y-3"
        >
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-semibold text-[#1A1D1A] dark:text-[#F2EFE9] inline-flex items-center gap-2">
                <Caravan className="w-4 h-4 text-[#87968D] shrink-0" />
                {isTrailer ? 'Towing & Mileage Breakdown' : 'Trailers & Towing Rollup'}
              </h2>
              <p className="text-xs text-[#555B55] dark:text-[#9FA6A0] mt-0.5">
                {isTrailer
                  ? 'Cumulative towed distance, off-road towing, and linked trips recorded for this trailer'
                  : 'Cumulative towed distance, off-road towing, and linked trips across fleet trailers'}
              </p>
            </div>
          </div>

          <div className="divide-y divide-[#D4CEC2]/70 dark:divide-[#343A35]/70 border-t border-[#D4CEC2]/70 dark:border-[#343A35]/70">
            {trailerReportRows.map(({ trailer, summary }) => {
              const subtype: TrailerType = trailer.trailerType || 'travel';
              const lifetimeKm = (trailer.initialOdometer || 0) + summary.totalKm;
              return (
                <div key={trailer.id} className="py-3 space-y-2.5 text-xs">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span
                        className="w-2.5 h-2.5 rounded-full shrink-0"
                        style={{ backgroundColor: trailer.color }}
                      />
                      <div className="min-w-0">
                        <p className="font-semibold text-[#1A1D1A] dark:text-[#F2EFE9] truncate">
                          {trailer.name}{' '}
                          <span className="font-normal text-[#555B55] dark:text-[#9FA6A0]">
                            · {TRAILER_TYPE_LABELS[subtype]}
                          </span>
                        </p>
                        <p className="text-[11px] text-[#555B55] dark:text-[#9FA6A0] font-mono tabular-nums mt-0.5">
                          {trailer.year} {trailer.make} {trailer.model}
                        </p>
                      </div>
                    </div>

                    <div className="grid grid-cols-3 gap-4 sm:text-right font-mono tabular-nums shrink-0">
                      <div>
                        <span className="block text-[10px] uppercase font-sans text-[#555B55] dark:text-[#9FA6A0]">
                          Total Towed
                        </span>
                        <span className="font-semibold text-[#C96F43]">
                          {formatNumber(lifetimeKm)} km
                        </span>
                      </div>
                      <div>
                        <span className="block text-[10px] uppercase font-sans text-[#555B55] dark:text-[#9FA6A0]">
                          Off-Road
                        </span>
                        <span className="font-semibold text-[#1A1D1A] dark:text-[#F2EFE9]">
                          {formatNumber(summary.offRoadDistanceKm)} km
                        </span>
                      </div>
                      <div>
                        <span className="block text-[10px] uppercase font-sans text-[#555B55] dark:text-[#9FA6A0]">
                          Trips
                        </span>
                        <span className="font-semibold text-[#1A1D1A] dark:text-[#F2EFE9]">
                          {summary.tripCount}
                        </span>
                      </div>
                    </div>
                  </div>

                  <TrailerMileageHistoryPanel
                    trailer={trailer}
                    trips={trips}
                    expenses={timelineExpenses}
                    vehicles={vehicles}
                    onOpenTrip={onOpenTrip}
                    onEditExpense={onEditExpense}
                  />
                </div>
              );
            })}
          </div>
        </section>
      )}
    </div>
  );
};
