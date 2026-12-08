import React, { useState } from 'react';
import {
  ArrowLeft,
  CalendarRange,
  Caravan,
  CheckCircle2,
  Download,
  Edit3,
  Layers,
  Mountain,
  RotateCcw,
  Trash2,
} from 'lucide-react';
import {
  TRIP_CATEGORY_META,
  type Expense,
  type Trip,
  type TripSummaryStats,
  type TripWaypoint,
  type Vehicle,
} from '../../types';
import {
  formatCurrency,
  formatNumber,
  isBulkMileageEstimateTrip,
  type UnifiedTripTimelineEntry,
} from '../../utils/calculations';
import { TripRouteMaplet, type IncomingLegInfo } from '../../components/TripRouteMaplet';

interface TripSummaryHeaderProps {
  trip: Trip;
  stats: TripSummaryStats;
  vehicle?: Vehicle;
  trailer?: Vehicle;
  waypoints: TripWaypoint[];
  fuelStops: Expense[];
  timeline?: UnifiedTripTimelineEntry[];
  selectedStopId?: string | null;
  selectionOrigin?: 'map' | 'timeline' | null;
  onSelectStopFromMap?: (stopId: string | null) => void;
  onLegInfoChange?: (legsByStopId: Map<string, IncomingLegInfo>) => void;
  afterMapSlot?: React.ReactNode;
  onBack: () => void;
  onOpenAssignPanel: () => void;
  onToggleStatus: () => void;
  onOpenEdit: () => void;
  onExportCsv: () => void;
  onDeleteTrip: () => void;
}

export const TripSummaryHeader: React.FC<TripSummaryHeaderProps> = ({
  trip,
  stats,
  vehicle,
  trailer,
  waypoints,
  fuelStops,
  timeline,
  selectedStopId,
  selectionOrigin,
  onSelectStopFromMap,
  onLegInfoChange,
  afterMapSlot,
  onBack,
  onOpenAssignPanel,
  onToggleStatus,
  onOpenEdit,
  onExportCsv,
  onDeleteTrip,
}) => {
  const [confirmDelete, setConfirmDelete] = useState(false);

  const catMeta = TRIP_CATEGORY_META[trip.category];
  const isBulkEstimate = isBulkMileageEstimateTrip(trip);
  const distanceCaption =
    stats.distanceSource === 'odometer_bounds' &&
    stats.anchorOdometer !== null &&
    stats.endOdometerUsed !== null
      ? `Odo ${formatNumber(stats.anchorOdometer)} → ${formatNumber(stats.endOdometerUsed)} km`
      : stats.distanceSource === 'fillups_with_anchor' &&
        stats.anchorOdometer !== null &&
        stats.endOdometerUsed !== null
      ? `Anchored ${formatNumber(stats.anchorOdometer)} → ${formatNumber(stats.endOdometerUsed)} km`
      : stats.distanceSource === 'fillups_span'
      ? 'Calculated across assigned fill-ups'
      : stats.distanceSource === 'manual_estimate'
      ? isBulkEstimate
        ? 'Bulk period estimate (auto-deducted on trailer)'
        : 'Manual / estimated trip distance'
      : 'Add fill-ups or start/end odometer';

  return (
    <div className="space-y-5">
      {/* Top Navigation & Trip Header */}
      <div className="space-y-3">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-1.5 text-xs font-medium text-[#555B55] dark:text-[#9FA6A0] hover:text-[#1A1D1A] dark:hover:text-[#F2EFE9] min-h-[44px] sm:min-h-[36px]"
        >
          <ArrowLeft className="w-4 h-4" />
          All Trips
        </button>

        <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-4">
          <div className="min-w-0 space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-[#1A1D1A] dark:text-[#F2EFE9]">
                {trip.name}
              </h1>
              {isBulkEstimate && (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded border text-xs font-semibold text-[#8C5A1E] dark:text-[#E5B87B] bg-[#C98A3A]/15 border-[#C98A3A]/35">
                  <Layers className="w-3 h-3" />
                  Bulk Est.
                </span>
              )}
              {trip.status === 'active' && (
                <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#C96F43]">
                  <span className="w-2 h-2 rounded-full bg-[#C96F43]" />
                  Active
                </span>
              )}
              {trip.status === 'planned' && (
                <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#4B6B7A] dark:text-[#96B8C8]">
                  Planned
                </span>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-[#555B55] dark:text-[#9FA6A0]">
              <span className="inline-flex items-center gap-1.5 font-medium text-[#1A1D1A] dark:text-[#F2EFE9]">
                <span
                  className="w-2 h-2 rounded-full shrink-0"
                  style={{ backgroundColor: vehicle?.color || '#87968D' }}
                />
                {vehicle?.name || 'Vehicle'}
              </span>
              <span>·</span>
              <span className="font-medium" style={{ color: catMeta.color }}>
                {catMeta.label}
              </span>
              {(trip.towing || trip.trailerId) && (
                <>
                  <span>·</span>
                  <span className="inline-flex items-center gap-1 font-medium text-[#C96F43]">
                    <Caravan className="w-3.5 h-3.5" />
                    {trailer ? trailer.name : 'Towing'}
                  </span>
                </>
              )}
              {trip.isOffRoad && (
                <>
                  <span>·</span>
                  <span className="inline-flex items-center gap-1 font-medium text-[#4E5E55] dark:text-[#B5C4BB]">
                    <Mountain className="w-3.5 h-3.5" />
                    Off-Road
                  </span>
                </>
              )}
              <span>·</span>
              <span className="font-mono tabular-nums">
                {trip.startDate} → {trip.endDate || 'Ongoing'}
              </span>
            </div>
            {trip.notes && (
              <p className="text-xs text-[#555B55] dark:text-[#9FA6A0] pt-0.5 max-w-2xl">
                {trip.notes}
              </p>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={onOpenAssignPanel}
              className="min-h-[44px] sm:min-h-[40px] inline-flex items-center gap-1.5 px-3.5 rounded-lg bg-[#C96F43] hover:bg-[#B05B32] text-white text-xs font-semibold whitespace-nowrap"
            >
              <CalendarRange className="w-3.5 h-3.5" />
              Assign by Date Range
            </button>
            <button
              type="button"
              onClick={onToggleStatus}
              className="min-h-[44px] sm:min-h-[40px] inline-flex items-center gap-1.5 px-3 rounded-lg border border-[#D4CEC2] dark:border-[#343A35] bg-[#F7F5F0] dark:bg-[#242825] text-xs font-medium text-[#1A1D1A] dark:text-[#F2EFE9] hover:border-[#87968D] whitespace-nowrap"
            >
              {trip.status === 'active' ? (
                <>
                  <CheckCircle2 className="w-3.5 h-3.5 text-[#87968D]" />
                  Mark Completed
                </>
              ) : (
                <>
                  <RotateCcw className="w-3.5 h-3.5 text-[#C96F43]" />
                  Reopen Active
                </>
              )}
            </button>
            <button
              type="button"
              onClick={onOpenEdit}
              className="min-h-[44px] sm:min-h-[40px] inline-flex items-center gap-1.5 px-3 rounded-lg border border-[#D4CEC2] dark:border-[#343A35] bg-[#F7F5F0] dark:bg-[#242825] text-xs font-medium text-[#1A1D1A] dark:text-[#F2EFE9] hover:border-[#87968D]"
            >
              <Edit3 className="w-3.5 h-3.5" />
              Edit
            </button>
            <button
              type="button"
              onClick={onExportCsv}
              className="min-h-[44px] sm:min-h-[40px] inline-flex items-center gap-1.5 px-3 rounded-lg border border-[#D4CEC2] dark:border-[#343A35] bg-[#F7F5F0] dark:bg-[#242825] text-xs font-medium text-[#1A1D1A] dark:text-[#F2EFE9] hover:border-[#87968D]"
            >
              <Download className="w-3.5 h-3.5" />
              CSV
            </button>
            {confirmDelete ? (
              <div className="inline-flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    setConfirmDelete(false);
                    onDeleteTrip();
                  }}
                  className="min-h-[44px] sm:min-h-[40px] px-3 rounded-lg bg-[#C96F43] text-white text-xs font-semibold"
                >
                  Confirm Delete
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmDelete(false)}
                  className="min-h-[44px] sm:min-h-[40px] px-3 rounded-lg border border-[#D4CEC2] dark:border-[#343A35] text-xs"
                >
                  Cancel
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setConfirmDelete(true)}
                aria-label="Delete trip"
                className="min-h-[44px] min-w-[44px] sm:min-h-[40px] sm:min-w-[40px] inline-flex items-center justify-center rounded-lg border border-[#D4CEC2] dark:border-[#343A35] text-[#555B55] dark:text-[#9FA6A0] hover:text-[#C96F43] hover:border-[#C96F43]"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Headline Trip KPI Row */}
      <section className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <div className="rounded-xl bg-[#F7F5F0] dark:bg-[#242825] border border-[#D4CEC2] dark:border-[#343A35] p-4 sm:p-5">
          <p className="text-xs font-medium text-[#555B55] dark:text-[#9FA6A0]">Trip Distance</p>
          <p className="text-xl sm:text-2xl font-bold font-mono tabular-nums text-[#1A1D1A] dark:text-[#F2EFE9] mt-1.5">
            {stats.distanceKm > 0 ? `${formatNumber(stats.distanceKm)} km` : '—'}
          </p>
          <p className="text-[11px] text-[#555B55] dark:text-[#9FA6A0] mt-1 truncate">
            {distanceCaption}
          </p>
        </div>

        <div className="rounded-xl bg-[#F7F5F0] dark:bg-[#242825] border border-[#D4CEC2] dark:border-[#343A35] p-4 sm:p-5">
          <p className="text-xs font-medium text-[#555B55] dark:text-[#9FA6A0]">Total Trip Cost</p>
          <p className="text-xl sm:text-2xl font-bold font-mono tabular-nums text-[#1A1D1A] dark:text-[#F2EFE9] mt-1.5">
            {formatCurrency(stats.totalSpend)}
          </p>
          <p className="text-[11px] font-mono tabular-nums text-[#555B55] dark:text-[#9FA6A0] mt-1">
            Fuel {formatCurrency(stats.fuelSpend)}
            {stats.operatingSpend > 0 ? ` · Op ${formatCurrency(stats.operatingSpend)}` : ''}
          </p>
        </div>

        <div className="rounded-xl bg-[#F7F5F0] dark:bg-[#242825] border border-[#D4CEC2] dark:border-[#343A35] p-4 sm:p-5">
          <p className="text-xs font-medium text-[#555B55] dark:text-[#9FA6A0]">Trip Avg Economy</p>
          <p className="text-xl sm:text-2xl font-bold font-mono tabular-nums text-[#1A1D1A] dark:text-[#F2EFE9] mt-1.5">
            {stats.avgLPer100Km !== null ? `${stats.avgLPer100Km.toFixed(1)} L/100km` : '—'}
          </p>
          <p className="text-[11px] font-mono tabular-nums text-[#555B55] dark:text-[#9FA6A0] mt-1">
            {formatNumber(stats.totalLitres, 1)} L · {stats.fillUpCount} fill-up
            {stats.fillUpCount === 1 ? '' : 's'}
          </p>
        </div>

        <div className="rounded-xl bg-[#F7F5F0] dark:bg-[#242825] border border-[#D4CEC2] dark:border-[#343A35] p-4 sm:p-5">
          <p className="text-xs font-medium text-[#555B55] dark:text-[#9FA6A0]">Cost / km</p>
          <p className="text-xl sm:text-2xl font-bold font-mono tabular-nums text-[#1A1D1A] dark:text-[#F2EFE9] mt-1.5">
            {stats.totalCostPerKm !== null ? `$${stats.totalCostPerKm.toFixed(2)}` : '—'}
          </p>
          <p className="text-[11px] font-mono tabular-nums text-[#555B55] dark:text-[#9FA6A0] mt-1">
            {stats.fuelCostPerKm !== null
              ? `Fuel $${stats.fuelCostPerKm.toFixed(2)} / km`
              : `${stats.stopCount} assigned stop${stats.stopCount === 1 ? '' : 's'}`}
          </p>
        </div>
      </section>

      {/* Interactive / Offline-Capable Route Maplet */}
      <TripRouteMaplet
        tripId={trip.id}
        tripName={trip.name}
        tripDescription={
          trip.notes?.trim() || `${trip.startDate} to ${trip.endDate || 'Ongoing'}`
        }
        waypoints={waypoints}
        fuelStops={fuelStops}
        timeline={timeline}
        selectedStopId={selectedStopId}
        selectionOrigin={selectionOrigin}
        onSelectStop={onSelectStopFromMap}
        onLegInfoChange={onLegInfoChange}
      />

      {/* Unified Trip Timeline & Companion Panels placed directly beneath the maplet */}
      {afterMapSlot}

      {/* Towing vs. Unloaded Economy & Trip Pace */}
      <section className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="rounded-xl bg-[#F7F5F0] dark:bg-[#242825] border border-[#D4CEC2] dark:border-[#343A35] p-4 sm:p-5 space-y-3">
          <div>
            <h2 className="text-sm font-semibold text-[#1A1D1A] dark:text-[#F2EFE9]">
              Towing vs. Unloaded Economy (L/100km)
            </h2>
            <p className="text-xs text-[#555B55] dark:text-[#9FA6A0]">
              Min / Avg / Max across full-tank spans on this trip
            </p>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="rounded-lg bg-[#EBE7DF]/60 dark:bg-[#181A18]/60 border border-[#D4CEC2]/70 dark:border-[#343A35]/70 p-3 space-y-1.5">
              <div className="flex items-center justify-between text-xs">
                <span className="font-semibold text-[#87968D]">Unloaded</span>
                <span className="font-mono text-[11px] text-[#555B55] dark:text-[#9FA6A0]">
                  {stats.unloadedSpanCount} span{stats.unloadedSpanCount === 1 ? '' : 's'}
                </span>
              </div>
              <p className="text-lg font-bold font-mono tabular-nums text-[#1A1D1A] dark:text-[#F2EFE9]">
                {stats.unloadedLPer100Km !== null ? `${stats.unloadedLPer100Km.toFixed(1)}` : '—'}
              </p>
              <p className="text-[11px] font-mono tabular-nums text-[#555B55] dark:text-[#9FA6A0]">
                Min {stats.unloadedMinLPer100Km?.toFixed(1) ?? '—'} · Max{' '}
                {stats.unloadedMaxLPer100Km?.toFixed(1) ?? '—'}
              </p>
            </div>

            <div className="rounded-lg bg-[#EBE7DF]/60 dark:bg-[#181A18]/60 border border-[#D4CEC2]/70 dark:border-[#343A35]/70 p-3 space-y-1.5">
              <div className="flex items-center justify-between text-xs">
                <span className="font-semibold text-[#C96F43]">Towing</span>
                <span className="font-mono text-[11px] text-[#555B55] dark:text-[#9FA6A0]">
                  {stats.towingSpanCount} span{stats.towingSpanCount === 1 ? '' : 's'}
                </span>
              </div>
              <p className="text-lg font-bold font-mono tabular-nums text-[#1A1D1A] dark:text-[#F2EFE9]">
                {stats.towingLPer100Km !== null ? `${stats.towingLPer100Km.toFixed(1)}` : '—'}
              </p>
              <p className="text-[11px] font-mono tabular-nums text-[#555B55] dark:text-[#9FA6A0]">
                Min {stats.towingMinLPer100Km?.toFixed(1) ?? '—'} · Max{' '}
                {stats.towingMaxLPer100Km?.toFixed(1) ?? '—'}
              </p>
            </div>
          </div>
        </div>

        <div className="rounded-xl bg-[#F7F5F0] dark:bg-[#242825] border border-[#D4CEC2] dark:border-[#343A35] p-4 sm:p-5 space-y-3">
          <div>
            <h2 className="text-sm font-semibold text-[#1A1D1A] dark:text-[#F2EFE9]">
              Trip Pace &amp; Averages
            </h2>
            <p className="text-xs text-[#555B55] dark:text-[#9FA6A0]">
              Daily travel pace and per-stop spend for this trip
            </p>
          </div>
          <div className="grid grid-cols-3 gap-3">
            <div>
              <p className="text-[11px] text-[#555B55] dark:text-[#9FA6A0]">Trip Days</p>
              <p className="text-base font-bold font-mono tabular-nums text-[#1A1D1A] dark:text-[#F2EFE9] mt-0.5">
                {stats.tripDays}
              </p>
            </div>
            <div>
              <p className="text-[11px] text-[#555B55] dark:text-[#9FA6A0]">Cost / Day</p>
              <p className="text-base font-bold font-mono tabular-nums text-[#1A1D1A] dark:text-[#F2EFE9] mt-0.5">
                {stats.costPerDay !== null ? formatCurrency(stats.costPerDay) : '—'}
              </p>
            </div>
            <div>
              <p className="text-[11px] text-[#555B55] dark:text-[#9FA6A0]">km / Day</p>
              <p className="text-base font-bold font-mono tabular-nums text-[#1A1D1A] dark:text-[#F2EFE9] mt-0.5">
                {stats.kmPerDay !== null ? formatNumber(stats.kmPerDay, 1) : '—'}
              </p>
            </div>
            <div>
              <p className="text-[11px] text-[#555B55] dark:text-[#9FA6A0]">Total Litres</p>
              <p className="text-base font-bold font-mono tabular-nums text-[#1A1D1A] dark:text-[#F2EFE9] mt-0.5">
                {formatNumber(stats.totalLitres, 1)} L
              </p>
            </div>
            <div>
              <p className="text-[11px] text-[#555B55] dark:text-[#9FA6A0]">Avg / Fill-Up</p>
              <p className="text-base font-bold font-mono tabular-nums text-[#1A1D1A] dark:text-[#F2EFE9] mt-0.5">
                {stats.avgCostPerFillUp !== null ? formatCurrency(stats.avgCostPerFillUp) : '—'}
              </p>
            </div>
            <div>
              <p className="text-[11px] text-[#555B55] dark:text-[#9FA6A0]">Operating Stops</p>
              <p className="text-base font-bold font-mono tabular-nums text-[#1A1D1A] dark:text-[#F2EFE9] mt-0.5">
                {stats.operatingCount}
              </p>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
};
