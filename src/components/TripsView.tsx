import React, { useEffect, useMemo, useState } from 'react';
import { CalendarRange, Caravan, Check, Mountain, Plus, Route } from 'lucide-react';
import { useFleet } from '../context/FleetContext';
import { useRecords } from '../context/RecordsContext';
import { useSync } from '../context/SyncContext';
import {
  calculateTripStats,
  compareExpensesAsc,
  exportTripReportToCsv,
  findDateRangeCandidateExpenses,
  formatCurrency,
  formatNumber,
  triggerFileDownload,
} from '../utils/calculations';
import { getLocalDateString } from '../utils/telemetry';
import {
  TRIP_CATEGORY_META,
  type Expense,
  type Trip,
  type TripCategory,
  type TripDraft,
  type TripStatus,
} from '../types';
import {
  TRIP_CATEGORIES,
  TripEditorModal,
  parseTripWaypoints,
} from '../features/trips/TripEditorModal';
import { TripSummaryHeader } from '../features/trips/TripSummaryHeader';
import { TripStopsList } from '../features/trips/TripStopsList';

interface TripsViewProps {
  onEditExpense: (expense: Expense) => void;
}

export const TripsView: React.FC<TripsViewProps> = ({ onEditExpense }) => {
  const { vehicles, motorizedVehicles, trailers, activeVehicleId, activeVehicle } = useFleet();
  const {
    expenses,
    trips,
    addTrip,
    editTrip,
    removeTrip,
    editExpense,
    assignExpensesToTrip,
    unassignExpenseFromTrip,
  } = useRecords();
  const { isOnline } = useSync();

  const [selectedTripId, setSelectedTripId] = useState<string | null>(null);
  const [categoryFilter, setCategoryFilter] = useState<TripCategory | 'all'>('all');
  const [statusFilter, setStatusFilter] = useState<TripStatus | 'all'>('all');

  // Create / Edit Trip Modal State
  const [tripModalOpen, setTripModalOpen] = useState(false);
  const [editingTrip, setEditingTrip] = useState<Trip | null>(null);

  // Date-range backfill panel state
  const [showAssignPanel, setShowAssignPanel] = useState(false);
  const [assignStartDate, setAssignStartDate] = useState<string>('');
  const [assignEndDate, setAssignEndDate] = useState<string>('');
  const [checkedIds, setCheckedIds] = useState<Set<string>>(new Set());

  // Reset detail selection if global active vehicle switches to a different rig
  useEffect(() => {
    if (selectedTripId) {
      const sel = trips.find((t) => t.id === selectedTripId);
      if (sel && activeVehicleId && sel.vehicleId !== activeVehicleId) {
        setSelectedTripId(null);
        setShowAssignPanel(false);
      }
    }
  }, [activeVehicleId, selectedTripId, trips]);

  const vehicleMap = useMemo(() => new Map(vehicles.map((v) => [v.id, v])), [vehicles]);
  const trailerMap = useMemo(() => new Map(trailers.map((t) => [t.id, t])), [trailers]);
  const tripMap = useMemo(() => new Map(trips.map((t) => [t.id, t])), [trips]);

  const tripStatsMap = useMemo(() => {
    const map = new Map<string, ReturnType<typeof calculateTripStats>>();
    for (const t of trips) {
      map.set(t.id, calculateTripStats(t, expenses, vehicleMap.get(t.vehicleId)));
    }
    return map;
  }, [trips, expenses, vehicleMap]);

  const activeVehicleTrips = useMemo(
    () => (activeVehicleId ? trips.filter((t) => t.vehicleId === activeVehicleId) : trips),
    [trips, activeVehicleId]
  );

  const filteredTrips = useMemo(() => {
    return activeVehicleTrips.filter((t) => {
      if (categoryFilter !== 'all' && t.category !== categoryFilter) return false;
      if (statusFilter !== 'all' && t.status !== statusFilter) return false;
      return true;
    });
  }, [activeVehicleTrips, categoryFilter, statusFilter]);

  const selectedTrip = useMemo(
    () => (selectedTripId ? trips.find((t) => t.id === selectedTripId) || null : null),
    [trips, selectedTripId]
  );

  const selectedTripStats = useMemo(
    () => (selectedTrip ? tripStatsMap.get(selectedTrip.id) || null : null),
    [selectedTrip, tripStatsMap]
  );

  const selectedTripExpenses = useMemo(() => {
    if (!selectedTrip) return [];
    return expenses
      .filter((e) => e.tripId === selectedTrip.id && (e.type === 'fuel' || e.type === 'operating'))
      .sort(compareExpensesAsc);
  }, [expenses, selectedTrip]);

  const selectedTripWaypoints = useMemo(
    () => (selectedTrip ? parseTripWaypoints(selectedTrip.waypointsJson) : []),
    [selectedTrip]
  );

  const selectedTripFuelStops = useMemo(
    () => selectedTripExpenses.filter((e) => e.type === 'fuel'),
    [selectedTripExpenses]
  );

  const openCreateForm = () => {
    setEditingTrip(null);
    setTripModalOpen(true);
  };

  const openEditForm = (trip: Trip) => {
    setEditingTrip(trip);
    setTripModalOpen(true);
  };

  const closeTripForm = () => {
    setTripModalOpen(false);
    setEditingTrip(null);
  };

  const openDateRangeAssign = (trip: Trip) => {
    const start = trip.startDate;
    const end = trip.endDate || getLocalDateString();
    setAssignStartDate(start);
    setAssignEndDate(end);
    const candidates = findDateRangeCandidateExpenses(trip, expenses, start, end);
    setCheckedIds(new Set(candidates.filter((c) => !c.tripId).map((c) => c.id)));
    setShowAssignPanel(true);
  };

  const handleRangeDateChange = (nextStart: string, nextEnd: string) => {
    setAssignStartDate(nextStart);
    setAssignEndDate(nextEnd);
    if (!selectedTrip) return;
    const candidates = findDateRangeCandidateExpenses(selectedTrip, expenses, nextStart, nextEnd);
    setCheckedIds(new Set(candidates.filter((c) => !c.tripId).map((c) => c.id)));
  };

  const toggleCandidateCheck = (id: string) => {
    setCheckedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleApplyDateRangeAssign = async () => {
    if (!selectedTrip || checkedIds.size === 0) return;
    await assignExpensesToTrip(Array.from(checkedIds), selectedTrip.id);
    setShowAssignPanel(false);
    setCheckedIds(new Set());
  };

  const handleSaveTrip = async (draft: TripDraft, editingId: string | null) => {
    if (editingId) {
      await editTrip(editingId, draft);
      closeTripForm();
      return;
    }

    const newId = await addTrip(draft);
    closeTripForm();
    setSelectedTripId(newId);

    const endForScan = draft.endDate || getLocalDateString();
    const matches = findDateRangeCandidateExpenses(
      { vehicleId: draft.vehicleId },
      expenses,
      draft.startDate,
      endForScan
    ).filter((c) => !c.tripId);

    if (matches.length > 0) {
      setAssignStartDate(draft.startDate);
      setAssignEndDate(endForScan);
      setCheckedIds(new Set(matches.map((m) => m.id)));
      setShowAssignPanel(true);
    } else {
      setShowAssignPanel(false);
    }
  };

  const handleToggleStatus = async (trip: Trip) => {
    const nextStatus: TripStatus = trip.status === 'active' ? 'completed' : 'active';
    const nextEndDate =
      nextStatus === 'completed' && !trip.endDate ? getLocalDateString() : trip.endDate;
    await editTrip(trip.id, { status: nextStatus, endDate: nextEndDate });
  };

  const handleDeleteTrip = async (tripId: string) => {
    await removeTrip(tripId);
    if (selectedTripId === tripId) {
      setSelectedTripId(null);
      setShowAssignPanel(false);
    }
  };

  const handleExportTripCsv = () => {
    if (!selectedTrip || !selectedTripStats) return;
    const csv = exportTripReportToCsv(
      selectedTrip,
      selectedTripStats,
      selectedTripExpenses,
      vehicleMap.get(selectedTrip.vehicleId)
    );
    const slug = selectedTrip.name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 40);
    triggerFileDownload(
      csv,
      `rigstats-trip-${slug || selectedTrip.id}-${selectedTrip.startDate}.csv`,
      'text/csv;charset=utf-8;'
    );
  };

  const editorModal = (
    <TripEditorModal
      isOpen={tripModalOpen}
      editingTrip={editingTrip}
      activeVehicleId={activeVehicleId}
      motorizedVehicles={motorizedVehicles}
      trailers={trailers}
      expenses={expenses}
      onClose={closeTripForm}
      onSaveTrip={handleSaveTrip}
    />
  );

  // --- ISOLATED TRIP DETAIL VIEW ---
  if (selectedTrip && selectedTripStats) {
    const vehicle = vehicleMap.get(selectedTrip.vehicleId);
    const trailer = selectedTrip.trailerId ? trailerMap.get(selectedTrip.trailerId) : undefined;

    return (
      <div className="space-y-5">
        <TripSummaryHeader
          trip={selectedTrip}
          stats={selectedTripStats}
          vehicle={vehicle}
          trailer={trailer}
          waypoints={selectedTripWaypoints}
          fuelStops={selectedTripFuelStops}
          onBack={() => {
            setSelectedTripId(null);
            setShowAssignPanel(false);
            closeTripForm();
          }}
          onOpenAssignPanel={() => openDateRangeAssign(selectedTrip)}
          onToggleStatus={() => void handleToggleStatus(selectedTrip)}
          onOpenEdit={() => openEditForm(selectedTrip)}
          onExportCsv={handleExportTripCsv}
          onDeleteTrip={() => void handleDeleteTrip(selectedTrip.id)}
        />

        <TripStopsList
          trip={selectedTrip}
          stats={selectedTripStats}
          vehicle={vehicle}
          allExpenses={expenses}
          tripExpenses={selectedTripExpenses}
          tripMap={tripMap}
          isOnline={isOnline}
          showAssignPanel={showAssignPanel}
          assignStartDate={assignStartDate}
          assignEndDate={assignEndDate}
          checkedIds={checkedIds}
          onOpenAssignPanel={() => openDateRangeAssign(selectedTrip)}
          onCloseAssignPanel={() => setShowAssignPanel(false)}
          onAssignDatesChange={handleRangeDateChange}
          onToggleCandidateCheck={toggleCandidateCheck}
          onSelectUnassignedCandidates={(ids) => setCheckedIds(new Set(ids))}
          onApplyDateRangeAssign={handleApplyDateRangeAssign}
          onEditExpense={onEditExpense}
          onSaveExpenseLocation={editExpense}
          onUnassignExpense={unassignExpenseFromTrip}
        />

        {editorModal}
      </div>
    );
  }

  // --- TRIPS DIRECTORY VIEW ---
  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-[#1A1D1A] dark:text-[#F2EFE9]">
            Trips &amp; Road Logs{activeVehicle ? ` · ${activeVehicle.name}` : ''}
          </h1>
          <p className="text-xs sm:text-sm text-[#555B55] dark:text-[#9FA6A0] mt-0.5">
            Track fuel economy, route waypoints, towing, off-road spans, and trip costs for your
            active vehicle.
          </p>
        </div>

        <button
          type="button"
          onClick={openCreateForm}
          className="min-h-[44px] sm:min-h-[40px] inline-flex items-center justify-center gap-1.5 px-4 rounded-lg bg-[#C96F43] hover:bg-[#B05B32] text-white text-xs font-semibold transition-colors whitespace-nowrap shrink-0"
        >
          <Plus className="w-4 h-4" />
          New Trip
        </button>
      </div>

      {/* Filter Toolbar */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-3">
        <div className="lg:col-span-5">
          <select
            aria-label="Filter trips by category"
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value as TripCategory | 'all')}
            className="w-full h-11 px-3 rounded-lg border border-[#D4CEC2] dark:border-[#343A35] bg-[#F7F5F0] dark:bg-[#242825] text-sm text-[#1A1D1A] dark:text-[#F2EFE9]"
          >
            <option value="all">All Trip Types</option>
            {TRIP_CATEGORIES.map((cat) => (
              <option key={cat} value={cat}>
                {TRIP_CATEGORY_META[cat].label}
              </option>
            ))}
          </select>
        </div>

        <div className="lg:col-span-7">
          <div className="grid grid-cols-4 p-1 rounded-lg bg-[#E3DED4] dark:bg-[#1E211F] h-11">
            {(
              [
                { id: 'all', label: 'All' },
                { id: 'planned', label: 'Planned' },
                { id: 'active', label: 'Active' },
                { id: 'completed', label: 'Completed' },
              ] as const
            ).map(({ id, label }) => (
              <button
                key={id}
                type="button"
                onClick={() => setStatusFilter(id)}
                className={`rounded-md text-xs font-medium transition-colors ${
                  statusFilter === id
                    ? 'bg-[#F7F5F0] dark:bg-[#242825] text-[#1A1D1A] dark:text-[#F2EFE9] shadow-xs'
                    : 'text-[#555B55] dark:text-[#9FA6A0]'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Trip Cards Grid */}
      {filteredTrips.length === 0 ? (
        <div className="rounded-xl bg-[#F7F5F0] dark:bg-[#242825] border border-[#D4CEC2] dark:border-[#343A35] p-10 text-center space-y-3">
          <Route className="w-8 h-8 text-[#87968D] mx-auto" />
          <div className="space-y-1">
            <p className="text-sm font-semibold text-[#1A1D1A] dark:text-[#F2EFE9]">
              {trips.length === 0 ? 'No trips created yet' : 'No trips match your current filters'}
            </p>
            <p className="text-xs text-[#555B55] dark:text-[#9FA6A0] max-w-md mx-auto">
              Create a trip to automatically attach pump entries while you travel, or backfill an
              earlier trip from your existing fuel records by date range.
            </p>
          </div>
          <button
            type="button"
            onClick={openCreateForm}
            className="min-h-[44px] sm:min-h-[42px] inline-flex items-center gap-1.5 px-4 rounded-lg bg-[#C96F43] hover:bg-[#B05B32] text-white text-xs font-semibold"
          >
            <Plus className="w-4 h-4" />
            Create Your First Trip
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {filteredTrips.map((trip) => {
            const stats = tripStatsMap.get(trip.id);
            const veh = vehicleMap.get(trip.vehicleId);
            const catMeta = TRIP_CATEGORY_META[trip.category];
            const isActive = trip.status === 'active';

            return (
              <article
                key={trip.id}
                className={`rounded-xl bg-[#F7F5F0] dark:bg-[#242825] border transition-colors flex flex-col justify-between ${
                  isActive
                    ? 'border-[#C96F43]/70'
                    : 'border-[#D4CEC2] dark:border-[#343A35] hover:border-[#87968D]'
                }`}
              >
                <button
                  type="button"
                  onClick={() => {
                    setSelectedTripId(trip.id);
                    setShowAssignPanel(false);
                    closeTripForm();
                  }}
                  className="w-full text-left p-4 sm:p-5 space-y-3.5"
                >
                  <div className="space-y-1">
                    <div className="flex items-start justify-between gap-2">
                      <h2 className="text-base font-bold text-[#1A1D1A] dark:text-[#F2EFE9] leading-snug">
                        {trip.name}
                      </h2>
                      {isActive ? (
                        <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-[#C96F43] shrink-0 mt-0.5">
                          <span className="w-2 h-2 rounded-full bg-[#C96F43]" />
                          Active
                        </span>
                      ) : trip.status === 'planned' ? (
                        <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#4B6B7A] dark:text-[#96B8C8] shrink-0 mt-0.5">
                          Planned
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-[11px] font-medium text-[#555B55] dark:text-[#9FA6A0] shrink-0 mt-0.5">
                          <Check className="w-3 h-3 text-[#87968D]" />
                          Done
                        </span>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-[#555B55] dark:text-[#9FA6A0]">
                      <span className="inline-flex items-center gap-1.5 font-medium text-[#1A1D1A] dark:text-[#F2EFE9]">
                        <span
                          className="w-2 h-2 rounded-full shrink-0"
                          style={{ backgroundColor: veh?.color || '#87968D' }}
                        />
                        {veh?.name || 'Vehicle'}
                      </span>
                      <span>·</span>
                      <span style={{ color: catMeta.color }} className="font-medium">
                        {catMeta.shortLabel}
                      </span>
                      {(trip.towing || trip.trailerId) && (
                        <span className="inline-flex items-center gap-0.5 text-[#C96F43] font-medium">
                          · <Caravan className="w-3 h-3" />
                          {trip.trailerId && trailerMap.get(trip.trailerId)
                            ? trailerMap.get(trip.trailerId)!.name
                            : 'Tow'}
                        </span>
                      )}
                      {trip.isOffRoad && (
                        <span className="inline-flex items-center gap-0.5 text-[#4E5E55] dark:text-[#B5C4BB] font-medium">
                          · <Mountain className="w-3 h-3" />
                          4x4
                        </span>
                      )}
                    </div>

                    <p className="text-[11px] font-mono tabular-nums text-[#555B55] dark:text-[#9FA6A0]">
                      {trip.startDate} → {trip.endDate || 'Ongoing'}
                    </p>
                  </div>

                  {/* 4 Key Trip Metrics */}
                  <div className="grid grid-cols-2 gap-3 pt-2 border-t border-[#D4CEC2]/70 dark:border-[#343A35]/70">
                    <div>
                      <p className="text-[11px] text-[#555B55] dark:text-[#9FA6A0]">Distance</p>
                      <p className="text-sm font-bold font-mono tabular-nums text-[#1A1D1A] dark:text-[#F2EFE9]">
                        {stats && stats.distanceKm > 0
                          ? `${formatNumber(stats.distanceKm)} km`
                          : '—'}
                      </p>
                    </div>
                    <div>
                      <p className="text-[11px] text-[#555B55] dark:text-[#9FA6A0]">Total Cost</p>
                      <p className="text-sm font-bold font-mono tabular-nums text-[#1A1D1A] dark:text-[#F2EFE9]">
                        {stats ? formatCurrency(stats.totalSpend) : '$0.00'}
                      </p>
                    </div>
                    <div>
                      <p className="text-[11px] text-[#555B55] dark:text-[#9FA6A0]">Avg Economy</p>
                      <p className="text-sm font-bold font-mono tabular-nums text-[#1A1D1A] dark:text-[#F2EFE9]">
                        {stats && stats.avgLPer100Km !== null
                          ? `${stats.avgLPer100Km.toFixed(1)} L/100km`
                          : '—'}
                      </p>
                    </div>
                    <div>
                      <p className="text-[11px] text-[#555B55] dark:text-[#9FA6A0]">Stops</p>
                      <p className="text-sm font-bold font-mono tabular-nums text-[#1A1D1A] dark:text-[#F2EFE9]">
                        {stats ? stats.stopCount : 0}
                        {stats && stats.operatingCount > 0
                          ? ` (${stats.fillUpCount}F/${stats.operatingCount}O)`
                          : ''}
                      </p>
                    </div>
                  </div>
                </button>

                {/* Quick Footer Actions */}
                <div className="px-4 sm:px-5 py-2.5 border-t border-[#D4CEC2]/70 dark:border-[#343A35]/70 flex items-center justify-between gap-2 text-xs">
                  <button
                    type="button"
                    onClick={() => void handleToggleStatus(trip)}
                    className="min-h-[44px] sm:min-h-[34px] text-[#555B55] dark:text-[#9FA6A0] hover:text-[#1A1D1A] dark:hover:text-[#F2EFE9] font-medium"
                  >
                    {isActive ? 'Mark Completed' : 'Set Active'}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedTripId(trip.id);
                      openDateRangeAssign(trip);
                    }}
                    className="min-h-[44px] sm:min-h-[34px] inline-flex items-center gap-1 text-[#C96F43] hover:underline font-semibold"
                  >
                    <CalendarRange className="w-3.5 h-3.5" />
                    Assign Records
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {editorModal}
    </div>
  );
};
