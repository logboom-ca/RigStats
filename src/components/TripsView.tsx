import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  CalendarRange,
  Caravan,
  Check,
  ChevronDown,
  ChevronUp,
  Layers,
  Mountain,
  Plus,
  RotateCcw,
  Route,
  Sparkles,
  X,
} from 'lucide-react';
import { useFleet } from '../context/FleetContext';
import { useRecords } from '../context/RecordsContext';
import { useSync } from '../context/SyncContext';
import {
  buildUnifiedTripTimeline,
  calculateTripStats,
  compareExpensesAsc,
  detectSuggestedTripsWithMeta,
  exportTripReportToCsv,
  findDateRangeCandidateExpenses,
  formatCurrency,
  formatNumber,
  isBulkMileageEstimateTrip,
  triggerFileDownload,
} from '../utils/calculations';
import { getLocalDateString } from '../utils/telemetry';
import {
  TRIP_CATEGORY_META,
  type Expense,
  type SuggestedTrip,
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
import { UnifiedTripTimeline } from '../features/trips/UnifiedTripTimeline';
import type { IncomingLegInfo } from './TripRouteMaplet';

interface TripsViewProps {
  onEditExpense: (expense: Expense) => void;
  initialTripId?: string | null;
  navigationSeq?: number;
}

const DISMISSED_SUGGESTED_TRIPS_KEY = 'rigstats_dismissed_suggested_trips_v1';

function loadDismissedSuggestedTrips(): string[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(DISMISSED_SUGGESTED_TRIPS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((k): k is string => typeof k === 'string') : [];
  } catch {
    return [];
  }
}

function saveDismissedSuggestedTrips(keys: string[]): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(DISMISSED_SUGGESTED_TRIPS_KEY, JSON.stringify(keys));
  } catch {
    // ignore storage errors
  }
}

export const TripsView: React.FC<TripsViewProps> = ({
  onEditExpense,
  initialTripId = null,
  navigationSeq = 0,
}) => {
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

  const [selectedTripId, setSelectedTripId] = useState<string | null>(initialTripId);
  const prevNavSeqRef = useRef(navigationSeq);
  const prevActiveVehicleIdRef = useRef(activeVehicleId);
  const [categoryFilter, setCategoryFilter] = useState<TripCategory | 'all'>('all');
  const [statusFilter, setStatusFilter] = useState<TripStatus | 'all'>('all');
  const [showMotorizedBulkEstimates, setShowMotorizedBulkEstimates] = useState(false);

  // Detected road trip suggestions state
  const [suggestionsExpanded, setSuggestionsExpanded] = useState(true);
  const [dismissedSuggestionKeys, setDismissedSuggestionKeys] = useState<string[]>(() =>
    loadDismissedSuggestedTrips()
  );

  // Create / Edit Trip Modal State
  const [tripModalOpen, setTripModalOpen] = useState(false);
  const [editingTrip, setEditingTrip] = useState<Trip | null>(null);
  const [prefillDraft, setPrefillDraft] = useState<Partial<TripDraft> | null>(null);
  const [pendingLinkExpenseIds, setPendingLinkExpenseIds] = useState<string[]>([]);

  // Date-range backfill panel state
  const [showAssignPanel, setShowAssignPanel] = useState(false);
  const [assignStartDate, setAssignStartDate] = useState<string>('');
  const [assignEndDate, setAssignEndDate] = useState<string>('');
  const [checkedIds, setCheckedIds] = useState<Set<string>>(new Set());

  // Two-way Map Pin ↔ Unified Trip Timeline selection & leg metrics sync
  const [selectedStopId, setSelectedStopId] = useState<string | null>(null);
  const [selectionOrigin, setSelectionOrigin] = useState<'map' | 'timeline' | null>(null);
  const [legInfoByStopId, setLegInfoByStopId] = useState<Map<string, IncomingLegInfo>>(
    () => new Map()
  );

  const handleSelectStopFromMap = useCallback((stopId: string | null) => {
    setSelectedStopId(stopId);
    setSelectionOrigin(stopId ? 'map' : null);
  }, []);

  const handleSelectStopFromTimeline = useCallback((stopId: string) => {
    setSelectedStopId(stopId);
    setSelectionOrigin('timeline');
  }, []);

  const handleLegInfoChange = useCallback((nextLegs: Map<string, IncomingLegInfo>) => {
    setLegInfoByStopId(nextLegs);
  }, []);

  useEffect(() => {
    setSelectedStopId(null);
    setSelectionOrigin(null);
    setLegInfoByStopId(new Map());
  }, [selectedTripId]);

  const isTrailerActive = activeVehicle?.vehicleType === 'trailer';

  // Open deep-linked trip when navigated to from Trailer / Tire mileage audit trails
  useEffect(() => {
    if (navigationSeq !== prevNavSeqRef.current) {
      prevNavSeqRef.current = navigationSeq;
      if (initialTripId) {
        setSelectedTripId(initialTripId);
        setShowAssignPanel(false);
      }
    }
  }, [initialTripId, navigationSeq]);

  // Reset detail selection only when the user actually switches the global active vehicle
  useEffect(() => {
    if (prevActiveVehicleIdRef.current !== activeVehicleId) {
      prevActiveVehicleIdRef.current = activeVehicleId;
      if (selectedTripId) {
        const sel = trips.find((t) => t.id === selectedTripId);
        const belongsToActive =
          !sel || !activeVehicleId
            ? true
            : isTrailerActive
            ? sel.trailerId === activeVehicleId
            : sel.vehicleId === activeVehicleId;
        if (!belongsToActive) {
          setSelectedTripId(null);
          setShowAssignPanel(false);
        }
      }
    }
  }, [activeVehicleId, isTrailerActive, selectedTripId, trips]);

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
    () =>
      activeVehicleId
        ? trips.filter((t) =>
            isTrailerActive ? t.trailerId === activeVehicleId : t.vehicleId === activeVehicleId
          )
        : trips,
    [trips, activeVehicleId, isTrailerActive]
  );

  // When viewing a motorized vehicle, hide historical trailer bulk period estimates by default
  // so they don't clutter the tow vehicle's road-trip log.
  const hiddenMotorizedBulkCount = useMemo(() => {
    if (!activeVehicleId || isTrailerActive) return 0;
    return activeVehicleTrips.filter((t) => isBulkMileageEstimateTrip(t)).length;
  }, [activeVehicleId, isTrailerActive, activeVehicleTrips]);

  const filteredTrips = useMemo(() => {
    return activeVehicleTrips.filter((t) => {
      if (
        activeVehicleId &&
        !isTrailerActive &&
        !showMotorizedBulkEstimates &&
        isBulkMileageEstimateTrip(t)
      ) {
        return false;
      }
      if (categoryFilter !== 'all' && t.category !== categoryFilter) return false;
      if (statusFilter !== 'all' && t.status !== statusFilter) return false;
      return true;
    });
  }, [
    activeVehicleTrips,
    activeVehicleId,
    isTrailerActive,
    showMotorizedBulkEstimates,
    categoryFilter,
    statusFilter,
  ]);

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

  const selectedTripTimeline = useMemo(
    () =>
      selectedTrip
        ? buildUnifiedTripTimeline(selectedTrip, selectedTripWaypoints, selectedTripFuelStops)
        : [],
    [selectedTrip, selectedTripWaypoints, selectedTripFuelStops]
  );

  const detectionVehicle = useMemo(() => {
    if (isTrailerActive) return null;
    return (
      activeVehicle ||
      (activeVehicleId ? motorizedVehicles.find((v) => v.id === activeVehicleId) : null) ||
      motorizedVehicles[0] ||
      null
    );
  }, [isTrailerActive, activeVehicle, activeVehicleId, motorizedVehicles]);

  const detectedTripResult = useMemo(
    () =>
      detectSuggestedTripsWithMeta(expenses, trips, detectionVehicle, {
        dismissedKeys: dismissedSuggestionKeys,
      }),
    [expenses, trips, detectionVehicle, dismissedSuggestionKeys]
  );

  const dismissedForActiveVehicleCount = useMemo(() => {
    if (!detectionVehicle) return 0;
    const prefix = `${detectionVehicle.id}:`;
    return dismissedSuggestionKeys.filter((k) => k.startsWith(prefix)).length;
  }, [detectionVehicle, dismissedSuggestionKeys]);

  const handleDismissSuggestion = (key: string) => {
    setDismissedSuggestionKeys((prev) => {
      if (prev.includes(key)) return prev;
      const next = [...prev, key];
      saveDismissedSuggestedTrips(next);
      return next;
    });
  };

  const handleResetDismissedSuggestions = () => {
    if (!detectionVehicle) return;
    const prefix = `${detectionVehicle.id}:`;
    setDismissedSuggestionKeys((prev) => {
      const next = prev.filter((k) => !k.startsWith(prefix));
      saveDismissedSuggestedTrips(next);
      return next;
    });
    setSuggestionsExpanded(true);
  };

  const openCreateFromSuggestion = (suggestion: SuggestedTrip) => {
    setEditingTrip(null);
    setPrefillDraft({
      vehicleId: suggestion.vehicleId,
      name: suggestion.suggestedName,
      category: suggestion.hasTowing ? 'towing' : 'road_trip',
      status: 'completed',
      startDate: suggestion.startDate,
      endDate: suggestion.endDate,
      startOdometer: suggestion.startOdometer ?? undefined,
      endOdometer: suggestion.endOdometer ?? undefined,
      towing: suggestion.hasTowing,
      isOffRoad: suggestion.hasOffRoad,
      notes: '',
    });
    setPendingLinkExpenseIds(suggestion.expenseIds);
    setTripModalOpen(true);
  };

  const openCreateForm = () => {
    setEditingTrip(null);
    if (isTrailerActive && activeVehicleId) {
      setPrefillDraft({
        vehicleId: motorizedVehicles[0]?.id || '',
        category: 'towing',
        towing: true,
        trailerId: activeVehicleId,
      });
    } else {
      setPrefillDraft(null);
    }
    setPendingLinkExpenseIds([]);
    setTripModalOpen(true);
  };

  const openEditForm = (trip: Trip) => {
    setEditingTrip(trip);
    setPrefillDraft(null);
    setPendingLinkExpenseIds([]);
    setTripModalOpen(true);
  };

  const closeTripForm = () => {
    setTripModalOpen(false);
    setEditingTrip(null);
    setPrefillDraft(null);
    setPendingLinkExpenseIds([]);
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

    const idsToLink = [...pendingLinkExpenseIds];
    const newId = await addTrip(draft);
    if (idsToLink.length > 0) {
      await assignExpensesToTrip(idsToLink, newId);
    }
    closeTripForm();
    setSelectedTripId(newId);

    if (idsToLink.length > 0) {
      setShowAssignPanel(false);
      return;
    }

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
      initialDraft={prefillDraft}
      pendingLinkStopCount={pendingLinkExpenseIds.length}
      activeVehicleId={activeVehicleId}
      motorizedVehicles={motorizedVehicles}
      trailers={trailers}
      expenses={expenses}
      isOnline={isOnline}
      onClose={closeTripForm}
      onSaveTrip={handleSaveTrip}
    />
  );

  // --- ISOLATED TRIP DETAIL VIEW ---
  if (selectedTrip && selectedTripStats) {
    const vehicle = vehicleMap.get(selectedTrip.vehicleId);
    const trailer = selectedTrip.trailerId ? trailerMap.get(selectedTrip.trailerId) : undefined;
    const hasOperatingExpenses = selectedTripExpenses.some((e) => e.type === 'operating');

    const timelineAndCompanionSlot = (
      <div className="space-y-5">
        {showAssignPanel && (
          <TripStopsList
            trip={selectedTrip}
            stats={selectedTripStats}
            vehicle={vehicle}
            allExpenses={expenses}
            tripExpenses={[]}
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
            mode="operating-only"
          />
        )}

        <UnifiedTripTimeline
          timeline={selectedTripTimeline}
          waypoints={selectedTripWaypoints}
          stats={selectedTripStats}
          isOnline={isOnline}
          selectedStopId={selectedStopId}
          selectionOrigin={selectionOrigin}
          legInfoByStopId={legInfoByStopId}
          onSelectStop={handleSelectStopFromTimeline}
          onUpdateWaypoints={async (nextWaypoints) => {
            await editTrip(selectedTrip.id, {
              waypointsJson: nextWaypoints.length > 0 ? JSON.stringify(nextWaypoints) : undefined,
            });
          }}
          onOpenAssignPanel={() => openDateRangeAssign(selectedTrip)}
          onEditExpense={onEditExpense}
          onSaveExpenseLocation={editExpense}
          onUnassignExpense={unassignExpenseFromTrip}
        />

        {hasOperatingExpenses && (
          <TripStopsList
            trip={selectedTrip}
            stats={selectedTripStats}
            vehicle={vehicle}
            allExpenses={expenses}
            tripExpenses={selectedTripExpenses}
            tripMap={tripMap}
            isOnline={isOnline}
            showAssignPanel={false}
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
            mode="operating-only"
          />
        )}
      </div>
    );

    return (
      <div className="space-y-5">
        <TripSummaryHeader
          trip={selectedTrip}
          stats={selectedTripStats}
          vehicle={vehicle}
          trailer={trailer}
          waypoints={selectedTripWaypoints}
          fuelStops={selectedTripFuelStops}
          timeline={selectedTripTimeline}
          selectedStopId={selectedStopId}
          selectionOrigin={selectionOrigin}
          onSelectStopFromMap={handleSelectStopFromMap}
          onLegInfoChange={handleLegInfoChange}
          afterMapSlot={timelineAndCompanionSlot}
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

      {/* Collapsible Detected Road Trips Queue */}
      {detectedTripResult.suggestions.length > 0 ? (
        <section
          aria-label="Detected road trips"
          className="rounded-xl bg-[#F7F5F0] dark:bg-[#242825] border border-[#C96F43]/40 overflow-hidden"
        >
          <button
            type="button"
            onClick={() => setSuggestionsExpanded((prev) => !prev)}
            aria-expanded={suggestionsExpanded}
            className="w-full px-4 sm:px-5 py-3.5 flex flex-wrap items-center justify-between gap-2 text-left hover:bg-[#EBE7DF]/50 dark:hover:bg-[#1E211F]/60 transition-colors"
          >
            <div className="flex flex-wrap items-center gap-2 min-w-0">
              <Sparkles className="w-4 h-4 text-[#C96F43] shrink-0" />
              <h2 className="text-sm font-semibold text-[#1A1D1A] dark:text-[#F2EFE9]">
                Detected Road Trips
              </h2>
              <span className="px-2 py-0.5 rounded-md bg-[#C96F43]/15 text-[#C96F43] font-mono text-[11px] font-bold tabular-nums">
                {detectedTripResult.suggestions.length}
              </span>
              <span className="text-[11px] font-mono tabular-nums text-[#555B55] dark:text-[#9FA6A0]">
                Baseline: ~{Math.round(detectedTripResult.baselineKmPerDay)} km/day
              </span>
            </div>
            <span className="inline-flex items-center gap-1 text-xs font-medium text-[#555B55] dark:text-[#9FA6A0]">
              {suggestionsExpanded ? 'Hide' : 'Show'}
              {suggestionsExpanded ? (
                <ChevronUp className="w-4 h-4" />
              ) : (
                <ChevronDown className="w-4 h-4" />
              )}
            </span>
          </button>

          {suggestionsExpanded && (
            <div className="px-4 sm:px-5 pb-4 pt-1 border-t border-[#D4CEC2]/70 dark:border-[#343A35]/70 space-y-3">
              <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3 pt-2">
                {detectedTripResult.suggestions.map((sug) => {
                  const paceMultiplier =
                    sug.baselineKmPerDay > 0
                      ? (sug.avgKmPerDay / sug.baselineKmPerDay).toFixed(1)
                      : null;
                  return (
                    <div
                      key={sug.key}
                      className="rounded-lg border border-[#D4CEC2] dark:border-[#343A35] bg-[#FFFFFF] dark:bg-[#1E211F] p-3.5 flex flex-col justify-between gap-3"
                    >
                      <div className="space-y-2">
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <h3 className="text-sm font-bold text-[#1A1D1A] dark:text-[#F2EFE9] truncate">
                              {sug.suggestedName}
                            </h3>
                            <p className="text-[11px] font-mono tabular-nums text-[#555B55] dark:text-[#9FA6A0]">
                              {sug.startDate} → {sug.endDate} ({sug.days}{' '}
                              {sug.days === 1 ? 'day' : 'days'})
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={() => handleDismissSuggestion(sug.key)}
                            aria-label={`Dismiss ${sug.suggestedName}`}
                            title="Dismiss suggestion"
                            className="min-h-[32px] min-w-[32px] flex items-center justify-center rounded-md text-[#555B55] dark:text-[#9FA6A0] hover:text-[#C96F43] hover:bg-[#EBE7DF] dark:hover:bg-[#242825] shrink-0"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        </div>

                        <div className="grid grid-cols-2 gap-2 text-xs font-mono tabular-nums">
                          <div>
                            <span className="block font-sans text-[10px] text-[#555B55] dark:text-[#9FA6A0]">
                              Distance
                            </span>
                            <span className="font-bold text-[#1A1D1A] dark:text-[#F2EFE9]">
                              {formatNumber(sug.distanceKm)} km
                            </span>
                          </div>
                          <div>
                            <span className="block font-sans text-[10px] text-[#555B55] dark:text-[#9FA6A0]">
                              Pace vs. Normal
                            </span>
                            <span className="font-semibold text-[#C96F43]">
                              {Math.round(sug.avgKmPerDay)} km/d
                              {paceMultiplier ? ` · ${paceMultiplier}×` : ''}
                            </span>
                          </div>
                          <div>
                            <span className="block font-sans text-[10px] text-[#555B55] dark:text-[#9FA6A0]">
                              Fuel Stops
                            </span>
                            <span className="font-semibold text-[#1A1D1A] dark:text-[#F2EFE9]">
                              {sug.fuelStopCount} stop{sug.fuelStopCount === 1 ? '' : 's'}
                            </span>
                          </div>
                          <div>
                            <span className="block font-sans text-[10px] text-[#555B55] dark:text-[#9FA6A0]">
                              Fuel Spend
                            </span>
                            <span className="font-semibold text-[#1A1D1A] dark:text-[#F2EFE9]">
                              {formatCurrency(sug.totalFuelCost)}
                            </span>
                          </div>
                        </div>

                        {(sug.hasUsd || sug.hasTowing || sug.hasOffRoad) && (
                          <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                            {sug.hasUsd && (
                              <span className="px-2 py-0.5 rounded bg-[#4B6B7A]/15 text-[#4B6B7A] dark:text-[#96B8C8] text-[10px] font-semibold">
                                USD
                              </span>
                            )}
                            {sug.hasTowing && (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[#C96F43]/15 text-[#C96F43] text-[10px] font-semibold">
                                <Caravan className="w-3 h-3" />
                                Towing
                              </span>
                            )}
                            {sug.hasOffRoad && (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[#87968D]/20 text-[#4E5E55] dark:text-[#B5C4BB] text-[10px] font-semibold">
                                <Mountain className="w-3 h-3" />
                                Off-Road
                              </span>
                            )}
                          </div>
                        )}
                      </div>

                      <div className="flex items-center gap-2 pt-2 border-t border-[#D4CEC2]/60 dark:border-[#343A35]/60">
                        <button
                          type="button"
                          onClick={() => openCreateFromSuggestion(sug)}
                          className="flex-1 min-h-[36px] px-3 rounded-lg bg-[#C96F43] hover:bg-[#B05B32] text-white text-xs font-semibold transition-colors whitespace-nowrap"
                        >
                          Create Trip &amp; Link Stops
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDismissSuggestion(sug.key)}
                          className="min-h-[36px] px-2.5 rounded-lg border border-[#D4CEC2] dark:border-[#343A35] text-xs font-medium text-[#555B55] dark:text-[#9FA6A0] hover:text-[#1A1D1A] dark:hover:text-[#F2EFE9]"
                        >
                          Dismiss
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>

              {dismissedForActiveVehicleCount > 0 && (
                <div className="flex items-center justify-end pt-1">
                  <button
                    type="button"
                    onClick={handleResetDismissedSuggestions}
                    className="inline-flex items-center gap-1 text-[11px] font-medium text-[#555B55] dark:text-[#9FA6A0] hover:text-[#C96F43] underline underline-offset-2"
                  >
                    <RotateCcw className="w-3 h-3" />
                    Reset dismissed suggestions ({dismissedForActiveVehicleCount})
                  </button>
                </div>
              )}
            </div>
          )}
        </section>
      ) : dismissedForActiveVehicleCount > 0 ? (
        <div className="flex items-center justify-between gap-2 rounded-lg border border-[#D4CEC2]/70 dark:border-[#343A35]/70 bg-[#F7F5F0]/70 dark:bg-[#242825]/60 px-3.5 py-2 text-xs text-[#555B55] dark:text-[#9FA6A0]">
          <span>
            {dismissedForActiveVehicleCount} detected road trip suggestion
            {dismissedForActiveVehicleCount === 1 ? '' : 's'} dismissed for{' '}
            {detectionVehicle?.name || 'this vehicle'}.
          </span>
          <button
            type="button"
            onClick={handleResetDismissedSuggestions}
            className="inline-flex items-center gap-1 font-semibold text-[#C96F43] hover:underline whitespace-nowrap"
          >
            <RotateCcw className="w-3 h-3" />
            Reset dismissed suggestions
          </button>
        </div>
      ) : null}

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

        <div className="lg:col-span-7 flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
          <div className="grid grid-cols-4 p-1 rounded-lg bg-[#E3DED4] dark:bg-[#1E211F] h-11 flex-1">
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

          {hiddenMotorizedBulkCount > 0 && (
            <button
              type="button"
              onClick={() => setShowMotorizedBulkEstimates((prev) => !prev)}
              className={`h-11 px-3 rounded-lg border text-xs font-semibold inline-flex items-center justify-center gap-1.5 whitespace-nowrap transition-colors shrink-0 ${
                showMotorizedBulkEstimates
                  ? 'border-[#C98A3A]/55 bg-[#C98A3A]/15 text-[#8C5A1E] dark:text-[#E5B87B]'
                  : 'border-[#D4CEC2] dark:border-[#343A35] bg-[#F7F5F0] dark:bg-[#242825] text-[#555B55] dark:text-[#9FA6A0] hover:text-[#1A1D1A] dark:hover:text-[#F2EFE9]'
              }`}
            >
              <Layers className="w-3.5 h-3.5 shrink-0" />
              <span>
                {showMotorizedBulkEstimates ? 'Hide' : 'Show'} Trailer Bulk Est. (
                {hiddenMotorizedBulkCount})
              </span>
            </button>
          )}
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
            const isBulkEstimate = isBulkMileageEstimateTrip(trip);

            return (
              <article
                key={trip.id}
                className={`rounded-xl bg-[#F7F5F0] dark:bg-[#242825] border transition-colors flex flex-col justify-between ${
                  isBulkEstimate
                    ? 'border-dashed border-[#C98A3A]/60 dark:border-[#C98A3A]/50 bg-[#F7F5F0]/85 dark:bg-[#242825]/85'
                    : isActive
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
                      <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                        <h2 className="text-base font-bold text-[#1A1D1A] dark:text-[#F2EFE9] leading-snug">
                          {trip.name}
                        </h2>
                        {isBulkEstimate && (
                          <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded border text-[10px] font-semibold text-[#8C5A1E] dark:text-[#E5B87B] bg-[#C98A3A]/15 border-[#C98A3A]/35 shrink-0">
                            <Layers className="w-2.5 h-2.5" />
                            Bulk Est.
                          </span>
                        )}
                      </div>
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
