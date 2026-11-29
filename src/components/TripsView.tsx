import React, { useMemo, useState } from 'react';
import {
  ArrowLeft,
  CalendarRange,
  Check,
  CheckCircle2,
  Download,
  Edit3,
  Fuel,
  MapPin,
  Plus,
  Receipt,
  RotateCcw,
  Route,
  Trash2,
  Truck,
  Unlink,
  X,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { IsoDateInput } from './IsoDateInput';
import {
  calculateTripStats,
  compareExpensesAsc,
  exportTripReportToCsv,
  findDateRangeCandidateExpenses,
  formatCurrency,
  formatNumber,
  getLatestOdometer,
  triggerFileDownload,
} from '../utils/calculations';
import { formatCoordinates, getLocalDateString } from '../utils/telemetry';
import { findNearestKnownCity } from '../data/locationCatalog';
import {
  TRIP_CATEGORY_META,
  type Expense,
  type Trip,
  type TripCategory,
  type TripDraft,
  type TripStatus,
} from '../types';

interface TripsViewProps {
  onEditExpense: (expense: Expense) => void;
}

const TRIP_CATEGORIES: TripCategory[] = ['road_trip', 'business', 'towing', 'personal'];

export const TripsView: React.FC<TripsViewProps> = ({ onEditExpense }) => {
  const {
    vehicles,
    expenses,
    trips,
    addTrip,
    editTrip,
    removeTrip,
    assignExpensesToTrip,
    unassignExpenseFromTrip,
  } = useApp();

  const [selectedTripId, setSelectedTripId] = useState<string | null>(null);

  // Directory filters
  const [vehicleFilter, setVehicleFilter] = useState<string>('all');
  const [categoryFilter, setCategoryFilter] = useState<TripCategory | 'all'>('all');
  const [statusFilter, setStatusFilter] = useState<TripStatus | 'all'>('all');

  // Create / Edit Trip form state
  const [showTripForm, setShowTripForm] = useState(false);
  const [editingTripId, setEditingTripId] = useState<string | null>(null);
  const [tName, setTName] = useState('');
  const [tVehicleId, setTVehicleId] = useState<string>(vehicles[0]?.id || '');
  const [tCategory, setTCategory] = useState<TripCategory>('road_trip');
  const [tStatus, setTStatus] = useState<TripStatus>('active');
  const [tStartDate, setTStartDate] = useState<string>(getLocalDateString());
  const [tEndDate, setTEndDate] = useState<string>('');
  const [tStartOdo, setTStartOdo] = useState<string>('');
  const [tEndOdo, setTEndOdo] = useState<string>('');
  const [tNotes, setTNotes] = useState<string>('');
  const [savingTrip, setSavingTrip] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  // Date-range backfill panel state
  const [showAssignPanel, setShowAssignPanel] = useState(false);
  const [assignStartDate, setAssignStartDate] = useState<string>('');
  const [assignEndDate, setAssignEndDate] = useState<string>('');
  const [checkedIds, setCheckedIds] = useState<Set<string>>(new Set());
  const [assigning, setAssigning] = useState(false);

  // Delete confirmation state
  const [confirmDeleteTripId, setConfirmDeleteTripId] = useState<string | null>(null);

  const vehicleMap = useMemo(() => new Map(vehicles.map((v) => [v.id, v])), [vehicles]);
  const tripMap = useMemo(() => new Map(trips.map((t) => [t.id, t])), [trips]);

  const tripStatsMap = useMemo(() => {
    const map = new Map<string, ReturnType<typeof calculateTripStats>>();
    for (const t of trips) {
      map.set(t.id, calculateTripStats(t, expenses, vehicleMap.get(t.vehicleId)));
    }
    return map;
  }, [trips, expenses, vehicleMap]);

  const filteredTrips = useMemo(() => {
    return trips.filter((t) => {
      if (vehicleFilter !== 'all' && t.vehicleId !== vehicleFilter) return false;
      if (categoryFilter !== 'all' && t.category !== categoryFilter) return false;
      if (statusFilter !== 'all' && t.status !== statusFilter) return false;
      return true;
    });
  }, [trips, vehicleFilter, categoryFilter, statusFilter]);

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

  const dateRangeCandidates = useMemo(() => {
    if (!selectedTrip || !showAssignPanel) return [];
    return findDateRangeCandidateExpenses(
      selectedTrip,
      expenses,
      assignStartDate,
      assignEndDate
    );
  }, [selectedTrip, showAssignPanel, expenses, assignStartDate, assignEndDate]);

  const latestVehicleOdo = useMemo(() => {
    const vehId = tVehicleId || vehicles[0]?.id || '';
    const veh = vehicleMap.get(vehId);
    return getLatestOdometer(expenses, vehId, veh?.initialOdometer || 0);
  }, [tVehicleId, vehicles, vehicleMap, expenses]);

  const openCreateForm = () => {
    setEditingTripId(null);
    setTName('');
    setTVehicleId(vehicleFilter !== 'all' ? vehicleFilter : vehicles[0]?.id || '');
    setTCategory('road_trip');
    setTStatus('active');
    setTStartDate(getLocalDateString());
    setTEndDate('');
    setTStartOdo('');
    setTEndOdo('');
    setTNotes('');
    setFormError(null);
    setShowTripForm(true);
  };

  const openEditForm = (trip: Trip) => {
    setEditingTripId(trip.id);
    setTName(trip.name);
    setTVehicleId(trip.vehicleId);
    setTCategory(trip.category);
    setTStatus(trip.status);
    setTStartDate(trip.startDate);
    setTEndDate(trip.endDate || '');
    setTStartOdo(trip.startOdometer !== undefined ? String(trip.startOdometer) : '');
    setTEndOdo(trip.endOdometer !== undefined ? String(trip.endOdometer) : '');
    setTNotes(trip.notes || '');
    setFormError(null);
    setShowTripForm(true);
  };

  const closeTripForm = () => {
    setShowTripForm(false);
    setEditingTripId(null);
    setFormError(null);
  };

  const openDateRangeAssign = (trip: Trip) => {
    const start = trip.startDate;
    const end = trip.endDate || getLocalDateString();
    setAssignStartDate(start);
    setAssignEndDate(end);
    const candidates = findDateRangeCandidateExpenses(trip, expenses, start, end);
    // Pre-check only unassigned matching records for safety
    const prechecked = new Set<string>(
      candidates.filter((c) => !c.tripId).map((c) => c.id)
    );
    setCheckedIds(prechecked);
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
    setAssigning(true);
    try {
      await assignExpensesToTrip(Array.from(checkedIds), selectedTrip.id);
      setShowAssignPanel(false);
      setCheckedIds(new Set());
    } finally {
      setAssigning(false);
    }
  };

  const handleSaveTrip = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    const trimmedName = tName.trim();
    if (!trimmedName) {
      setFormError('Enter a trip name.');
      return;
    }
    const chosenVehicle = tVehicleId || vehicles[0]?.id;
    if (!chosenVehicle) {
      setFormError('Select a vehicle first.');
      return;
    }
    if (tEndDate && tEndDate < tStartDate) {
      setFormError('End date cannot be earlier than start date.');
      return;
    }

    const parsedStartOdo = tStartOdo.trim() ? parseFloat(tStartOdo) : undefined;
    const parsedEndOdo = tEndOdo.trim() ? parseFloat(tEndOdo) : undefined;

    if (
      parsedStartOdo !== undefined &&
      (!Number.isFinite(parsedStartOdo) || parsedStartOdo < 0)
    ) {
      setFormError('Enter a valid start odometer in km.');
      return;
    }
    if (
      parsedEndOdo !== undefined &&
      (!Number.isFinite(parsedEndOdo) || parsedEndOdo < 0)
    ) {
      setFormError('Enter a valid end odometer in km.');
      return;
    }
    if (
      parsedStartOdo !== undefined &&
      parsedEndOdo !== undefined &&
      parsedEndOdo < parsedStartOdo
    ) {
      setFormError('End odometer must be greater than or equal to start odometer.');
      return;
    }

    const draft: TripDraft = {
      vehicleId: chosenVehicle,
      name: trimmedName.slice(0, 80),
      category: tCategory,
      status: tStatus,
      startDate: tStartDate,
      endDate: tEndDate.trim() || undefined,
      startOdometer:
        parsedStartOdo !== undefined ? Math.round(parsedStartOdo) : undefined,
      endOdometer: parsedEndOdo !== undefined ? Math.round(parsedEndOdo) : undefined,
      notes: tNotes.trim().slice(0, 500),
    };

    setSavingTrip(true);
    try {
      if (editingTripId) {
        await editTrip(editingTripId, draft);
        closeTripForm();
      } else {
        const newId = await addTrip(draft);
        closeTripForm();
        setSelectedTripId(newId);

        // If matching unassigned records exist in the trip's date window, surface backfill immediately
        const endForScan = draft.endDate || getLocalDateString();
        const matches = findDateRangeCandidateExpenses(
          { vehicleId: chosenVehicle },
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
      }
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Could not save trip.');
    } finally {
      setSavingTrip(false);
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
    setConfirmDeleteTripId(null);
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

  const inputClass =
    'w-full h-11 rounded-lg border border-[#D4CEC2] dark:border-[#343A35] bg-[#FFFFFF] dark:bg-[#1E211F] px-3 text-base sm:text-sm text-[#1A1D1A] dark:text-[#F2EFE9] placeholder:text-[#555B55]/60 dark:placeholder:text-[#9FA6A0]/50 focus:outline-none focus:border-[#C96F43] focus:ring-2 focus:ring-[#C96F43]/20 transition-colors';

  const tripFormBlock = showTripForm ? (
    <form
      onSubmit={handleSaveTrip}
      className="rounded-xl bg-[#F7F5F0] dark:bg-[#242825] border border-[#D4CEC2] dark:border-[#343A35] p-4 sm:p-5 space-y-4"
    >
      <div className="flex items-center justify-between gap-2">
        <div>
          <h2 className="text-sm font-semibold text-[#1A1D1A] dark:text-[#F2EFE9]">
            {editingTripId ? 'Edit Trip Details' : 'Create New Trip'}
          </h2>
          <p className="text-xs text-[#555B55] dark:text-[#9FA6A0]">
            Active trips auto-attach to new fuel &amp; operating entries for that vehicle.
          </p>
        </div>
        <button
          type="button"
          onClick={closeTripForm}
          aria-label="Close trip form"
          className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg text-[#555B55] dark:text-[#9FA6A0] hover:bg-[#EBE7DF] dark:hover:bg-[#181A18]"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
        <div className="sm:col-span-2 lg:col-span-1">
          <label
            htmlFor="trip-name"
            className="block text-xs font-medium text-[#555B55] dark:text-[#9FA6A0] mb-1"
          >
            Trip Name
          </label>
          <input
            id="trip-name"
            type="text"
            required
            maxLength={80}
            placeholder="e.g. Jasper Towing Loop, Q3 Client Visit…"
            value={tName}
            onChange={(e) => setTName(e.target.value)}
            className={inputClass}
          />
        </div>

        <div>
          <label
            htmlFor="trip-vehicle"
            className="block text-xs font-medium text-[#555B55] dark:text-[#9FA6A0] mb-1"
          >
            Vehicle
          </label>
          <select
            id="trip-vehicle"
            value={tVehicleId}
            onChange={(e) => setTVehicleId(e.target.value)}
            className={inputClass}
          >
            {vehicles.map((v) => (
              <option key={v.id} value={v.id}>
                {v.name}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label
            htmlFor="trip-category"
            className="block text-xs font-medium text-[#555B55] dark:text-[#9FA6A0] mb-1"
          >
            Trip Type
          </label>
          <select
            id="trip-category"
            value={tCategory}
            onChange={(e) => setTCategory(e.target.value as TripCategory)}
            className={inputClass}
          >
            {TRIP_CATEGORIES.map((cat) => (
              <option key={cat} value={cat}>
                {TRIP_CATEGORY_META[cat].label}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label
            htmlFor="trip-start-date"
            className="block text-xs font-medium text-[#555B55] dark:text-[#9FA6A0] mb-1"
          >
            Start Date
          </label>
          <IsoDateInput
            id="trip-start-date"
            required
            ariaLabel="Trip Start Date (yyyy-mm-dd)"
            value={tStartDate}
            onChange={setTStartDate}
            className={inputClass}
          />
        </div>

        <div>
          <label
            htmlFor="trip-end-date"
            className="block text-xs font-medium text-[#555B55] dark:text-[#9FA6A0] mb-1"
          >
            End Date (Optional)
          </label>
          <IsoDateInput
            id="trip-end-date"
            ariaLabel="Trip End Date (yyyy-mm-dd)"
            min={tStartDate}
            value={tEndDate}
            onChange={setTEndDate}
            className={inputClass}
          />
        </div>

        <div>
          <label className="block text-xs font-medium text-[#555B55] dark:text-[#9FA6A0] mb-1">
            Status
          </label>
          <div className="grid grid-cols-2 gap-1 p-1 rounded-lg bg-[#E3DED4] dark:bg-[#1E211F] h-11">
            {(['active', 'completed'] as TripStatus[]).map((st) => (
              <button
                key={st}
                type="button"
                onClick={() => setTStatus(st)}
                className={`rounded-md text-xs font-medium transition-colors ${
                  tStatus === st
                    ? st === 'active'
                      ? 'bg-[#C96F43] text-white'
                      : 'bg-[#F7F5F0] dark:bg-[#242825] text-[#1A1D1A] dark:text-[#F2EFE9]'
                    : 'text-[#555B55] dark:text-[#9FA6A0]'
                }`}
              >
                {st === 'active' ? 'Active' : 'Completed'}
              </button>
            ))}
          </div>
        </div>

        <div>
          <div className="flex items-center justify-between gap-1 mb-1">
            <label
              htmlFor="trip-start-odo"
              className="text-xs font-medium text-[#555B55] dark:text-[#9FA6A0]"
            >
              Start Odometer (Optional)
            </label>
            {latestVehicleOdo > 0 && !editingTripId && (
              <button
                type="button"
                onClick={() => setTStartOdo(String(latestVehicleOdo))}
                className="text-[11px] font-mono text-[#C96F43] hover:underline"
              >
                Use {latestVehicleOdo.toLocaleString()}
              </button>
            )}
          </div>
          <input
            id="trip-start-odo"
            type="number"
            inputMode="numeric"
            min="0"
            step="1"
            placeholder="Auto from fill-ups"
            value={tStartOdo}
            onChange={(e) => setTStartOdo(e.target.value)}
            className={`${inputClass} font-mono tabular-nums`}
          />
        </div>

        <div>
          <label
            htmlFor="trip-end-odo"
            className="block text-xs font-medium text-[#555B55] dark:text-[#9FA6A0] mb-1"
          >
            End Odometer (Optional)
          </label>
          <input
            id="trip-end-odo"
            type="number"
            inputMode="numeric"
            min="0"
            step="1"
            placeholder="Auto from fill-ups"
            value={tEndOdo}
            onChange={(e) => setTEndOdo(e.target.value)}
            className={`${inputClass} font-mono tabular-nums`}
          />
        </div>

        <div className="sm:col-span-2 lg:col-span-1">
          <label
            htmlFor="trip-notes"
            className="block text-xs font-medium text-[#555B55] dark:text-[#9FA6A0] mb-1"
          >
            Notes / Route
          </label>
          <input
            id="trip-notes"
            type="text"
            maxLength={500}
            placeholder="Route, trailer weight, or client reference…"
            value={tNotes}
            onChange={(e) => setTNotes(e.target.value)}
            className={inputClass}
          />
        </div>
      </div>

      {formError && (
        <div
          role="alert"
          className="rounded-lg border border-[#C96F43] bg-[#C96F43]/10 px-3.5 py-2.5 text-xs font-medium text-[#C96F43]"
        >
          {formError}
        </div>
      )}

      <div className="flex items-center justify-end gap-2 pt-1">
        <button
          type="button"
          onClick={closeTripForm}
          className="min-h-[42px] px-4 rounded-lg border border-[#D4CEC2] dark:border-[#343A35] text-xs font-medium text-[#1A1D1A] dark:text-[#F2EFE9]"
        >
          Cancel
        </button>
        <button
          type="submit"
          disabled={savingTrip}
          className="min-h-[42px] px-5 rounded-lg bg-[#C96F43] hover:bg-[#B05B32] disabled:opacity-60 text-white text-xs font-semibold"
        >
          {savingTrip ? 'Saving…' : editingTripId ? 'Save Trip Changes' : 'Create Trip'}
        </button>
      </div>
    </form>
  ) : null;

  // --- ISOLATED TRIP DETAIL VIEW ---
  if (selectedTrip && selectedTripStats) {
    const vehicle = vehicleMap.get(selectedTrip.vehicleId);
    const catMeta = TRIP_CATEGORY_META[selectedTrip.category];
    const distanceCaption =
      selectedTripStats.distanceSource === 'odometer_bounds' &&
      selectedTripStats.anchorOdometer !== null &&
      selectedTripStats.endOdometerUsed !== null
        ? `Odo ${formatNumber(selectedTripStats.anchorOdometer)} → ${formatNumber(
            selectedTripStats.endOdometerUsed
          )} km`
        : selectedTripStats.distanceSource === 'fillups_with_anchor' &&
          selectedTripStats.anchorOdometer !== null &&
          selectedTripStats.endOdometerUsed !== null
        ? `Anchored ${formatNumber(selectedTripStats.anchorOdometer)} → ${formatNumber(
            selectedTripStats.endOdometerUsed
          )} km`
        : selectedTripStats.distanceSource === 'fillups_span'
        ? 'Calculated across assigned fill-ups'
        : 'Add fill-ups or start/end odometer';

    const unassignedCandidateCount = dateRangeCandidates.filter((c) => !c.tripId).length;

    return (
      <div className="space-y-5">
        {/* Top Navigation & Trip Header */}
        <div className="space-y-3">
          <button
            type="button"
            onClick={() => {
              setSelectedTripId(null);
              setShowAssignPanel(false);
              closeTripForm();
              setConfirmDeleteTripId(null);
            }}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-[#555B55] dark:text-[#9FA6A0] hover:text-[#1A1D1A] dark:hover:text-[#F2EFE9] min-h-[36px]"
          >
            <ArrowLeft className="w-4 h-4" />
            All Trips
          </button>

          <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-4">
            <div className="min-w-0 space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-[#1A1D1A] dark:text-[#F2EFE9]">
                  {selectedTrip.name}
                </h1>
                {selectedTrip.status === 'active' && (
                  <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#C96F43]">
                    <span className="w-2 h-2 rounded-full bg-[#C96F43]" />
                    Active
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
                <span>·</span>
                <span className="font-mono tabular-nums">
                  {selectedTrip.startDate} → {selectedTrip.endDate || 'Ongoing'}
                </span>
              </div>
              {selectedTrip.notes && (
                <p className="text-xs text-[#555B55] dark:text-[#9FA6A0] pt-0.5 max-w-2xl">
                  {selectedTrip.notes}
                </p>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => openDateRangeAssign(selectedTrip)}
                className="min-h-[40px] inline-flex items-center gap-1.5 px-3.5 rounded-lg bg-[#C96F43] hover:bg-[#B05B32] text-white text-xs font-semibold whitespace-nowrap"
              >
                <CalendarRange className="w-3.5 h-3.5" />
                Assign by Date Range
              </button>
              <button
                type="button"
                onClick={() => void handleToggleStatus(selectedTrip)}
                className="min-h-[40px] inline-flex items-center gap-1.5 px-3 rounded-lg border border-[#D4CEC2] dark:border-[#343A35] bg-[#F7F5F0] dark:bg-[#242825] text-xs font-medium text-[#1A1D1A] dark:text-[#F2EFE9] hover:border-[#87968D] whitespace-nowrap"
              >
                {selectedTrip.status === 'active' ? (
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
                onClick={() => openEditForm(selectedTrip)}
                className="min-h-[40px] inline-flex items-center gap-1.5 px-3 rounded-lg border border-[#D4CEC2] dark:border-[#343A35] bg-[#F7F5F0] dark:bg-[#242825] text-xs font-medium text-[#1A1D1A] dark:text-[#F2EFE9] hover:border-[#87968D]"
              >
                <Edit3 className="w-3.5 h-3.5" />
                Edit
              </button>
              <button
                type="button"
                onClick={handleExportTripCsv}
                className="min-h-[40px] inline-flex items-center gap-1.5 px-3 rounded-lg border border-[#D4CEC2] dark:border-[#343A35] bg-[#F7F5F0] dark:bg-[#242825] text-xs font-medium text-[#1A1D1A] dark:text-[#F2EFE9] hover:border-[#87968D]"
              >
                <Download className="w-3.5 h-3.5" />
                CSV
              </button>
              {confirmDeleteTripId === selectedTrip.id ? (
                <div className="inline-flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => void handleDeleteTrip(selectedTrip.id)}
                    className="min-h-[40px] px-3 rounded-lg bg-[#C96F43] text-white text-xs font-semibold"
                  >
                    Confirm Delete
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmDeleteTripId(null)}
                    className="min-h-[40px] px-3 rounded-lg border border-[#D4CEC2] dark:border-[#343A35] text-xs"
                  >
                    Cancel
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirmDeleteTripId(selectedTrip.id)}
                  aria-label="Delete trip"
                  className="min-h-[40px] min-w-[40px] inline-flex items-center justify-center rounded-lg border border-[#D4CEC2] dark:border-[#343A35] text-[#555B55] dark:text-[#9FA6A0] hover:text-[#C96F43] hover:border-[#C96F43]"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </div>
        </div>

        {/* Inline Edit Trip Form */}
        {tripFormBlock}

        {/* Assign Existing Records by Date Range Panel */}
        {showAssignPanel && (
          <section className="rounded-xl bg-[#F7F5F0] dark:bg-[#242825] border border-[#C96F43]/50 p-4 sm:p-5 space-y-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h2 className="text-sm font-semibold text-[#1A1D1A] dark:text-[#F2EFE9]">
                  Assign Existing Records by Date Range
                </h2>
                <p className="text-xs text-[#555B55] dark:text-[#9FA6A0] mt-0.5">
                  Matching Fuel &amp; Operating records for{' '}
                  <strong className="text-[#1A1D1A] dark:text-[#F2EFE9]">
                    {vehicle?.name || 'this vehicle'}
                  </strong>{' '}
                  between the dates below.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowAssignPanel(false)}
                aria-label="Close assign panel"
                className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg text-[#555B55] dark:text-[#9FA6A0] hover:bg-[#EBE7DF] dark:hover:bg-[#181A18]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-end">
              <div className="sm:col-span-4">
                <label
                  htmlFor="assign-start"
                  className="block text-xs font-medium text-[#555B55] dark:text-[#9FA6A0] mb-1"
                >
                  From Date
                </label>
                <IsoDateInput
                  id="assign-start"
                  ariaLabel="Backfill From Date (yyyy-mm-dd)"
                  value={assignStartDate}
                  onChange={(val) => handleRangeDateChange(val, assignEndDate)}
                  className={inputClass}
                />
              </div>
              <div className="sm:col-span-4">
                <label
                  htmlFor="assign-end"
                  className="block text-xs font-medium text-[#555B55] dark:text-[#9FA6A0] mb-1"
                >
                  To Date
                </label>
                <IsoDateInput
                  id="assign-end"
                  ariaLabel="Backfill To Date (yyyy-mm-dd)"
                  min={assignStartDate}
                  value={assignEndDate}
                  onChange={(val) => handleRangeDateChange(assignStartDate, val)}
                  className={inputClass}
                />
              </div>
              <div className="sm:col-span-4 flex items-center justify-between sm:justify-end gap-2">
                {unassignedCandidateCount > 0 && (
                  <button
                    type="button"
                    onClick={() =>
                      setCheckedIds(
                        new Set(
                          dateRangeCandidates.filter((c) => !c.tripId).map((c) => c.id)
                        )
                      )
                    }
                    className="min-h-[42px] px-3 rounded-lg border border-[#D4CEC2] dark:border-[#343A35] text-xs font-medium text-[#1A1D1A] dark:text-[#F2EFE9]"
                  >
                    Unassigned ({unassignedCandidateCount})
                  </button>
                )}
                <button
                  type="button"
                  disabled={checkedIds.size === 0 || assigning}
                  onClick={() => void handleApplyDateRangeAssign()}
                  className="min-h-[42px] px-4 rounded-lg bg-[#C96F43] hover:bg-[#B05B32] disabled:opacity-50 text-white text-xs font-semibold whitespace-nowrap"
                >
                  {assigning
                    ? 'Assigning…'
                    : `Assign Selected (${checkedIds.size})`}
                </button>
              </div>
            </div>

            {dateRangeCandidates.length === 0 ? (
              <div className="rounded-lg border border-[#D4CEC2] dark:border-[#343A35] bg-[#EBE7DF]/50 dark:bg-[#181A18]/50 p-5 text-center text-xs text-[#555B55] dark:text-[#9FA6A0]">
                No Fuel or Operating records found for {vehicle?.name || 'this vehicle'} in that
                date range. Try expanding the dates above.
              </div>
            ) : (
              <div className="rounded-lg border border-[#D4CEC2] dark:border-[#343A35] overflow-hidden divide-y divide-[#D4CEC2]/70 dark:divide-[#343A35]/70 max-h-80 overflow-y-auto bg-[#FFFFFF] dark:bg-[#1E211F]">
                {dateRangeCandidates.map((exp) => {
                  const alreadyInThisTrip = exp.tripId === selectedTrip.id;
                  const otherTrip =
                    exp.tripId && exp.tripId !== selectedTrip.id
                      ? tripMap.get(exp.tripId)
                      : null;
                  const isChecked = checkedIds.has(exp.id);

                  return (
                    <label
                      key={exp.id}
                      className={`flex items-center justify-between gap-3 px-3.5 py-2.5 text-xs transition-colors ${
                        alreadyInThisTrip
                          ? 'opacity-60 cursor-default bg-[#EBE7DF]/30 dark:bg-[#181A18]/30'
                          : 'cursor-pointer hover:bg-[#EBE7DF]/45 dark:hover:bg-[#242825]'
                      }`}
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <input
                          type="checkbox"
                          disabled={alreadyInThisTrip}
                          checked={alreadyInThisTrip || isChecked}
                          onChange={() => toggleCandidateCheck(exp.id)}
                          className="w-4 h-4 rounded accent-[#C96F43] shrink-0"
                        />
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                            <span className="font-mono tabular-nums font-medium text-[#1A1D1A] dark:text-[#F2EFE9]">
                              {exp.date}
                              {exp.time ? ` ${exp.time}` : ''}
                            </span>
                            <span className="font-semibold text-[#87968D]">
                              {exp.type === 'fuel' ? 'Fuel' : exp.subCategory || 'Operating'}
                            </span>
                            <span className="text-[#1A1D1A] dark:text-[#F2EFE9] truncate">
                              {exp.brand && exp.vendor && exp.brand !== exp.vendor
                                ? `${exp.brand} — ${exp.vendor}`
                                : exp.vendor || exp.brand || '—'}
                            </span>
                          </div>
                          <div className="flex flex-wrap items-center gap-x-2 text-[11px] text-[#555B55] dark:text-[#9FA6A0] mt-0.5">
                            {exp.odometer > 0 && (
                              <span className="font-mono tabular-nums">
                                {formatNumber(exp.odometer)} km
                              </span>
                            )}
                            {exp.type === 'fuel' && exp.litres && (
                              <span className="font-mono tabular-nums">
                                · {exp.litres.toFixed(1)}L
                              </span>
                            )}
                            {alreadyInThisTrip ? (
                              <span className="text-[#87968D] font-medium">
                                · Already in this trip
                              </span>
                            ) : otherTrip ? (
                              <span className="text-[#C96F43] font-medium">
                                · Currently in &ldquo;{otherTrip.name}&rdquo; (check to move)
                              </span>
                            ) : (
                              <span>· Unassigned</span>
                            )}
                          </div>
                        </div>
                      </div>
                      <span className="font-mono font-semibold tabular-nums text-[#1A1D1A] dark:text-[#F2EFE9] shrink-0">
                        {formatCurrency(exp.totalCost, exp.currency || 'CAD')}
                      </span>
                    </label>
                  );
                })}
              </div>
            )}
          </section>
        )}

        {/* Headline Trip KPI Row */}
        <section className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
          <div className="rounded-xl bg-[#F7F5F0] dark:bg-[#242825] border border-[#D4CEC2] dark:border-[#343A35] p-4 sm:p-5">
            <p className="text-xs font-medium text-[#555B55] dark:text-[#9FA6A0]">Trip Distance</p>
            <p className="text-xl sm:text-2xl font-bold font-mono tabular-nums text-[#1A1D1A] dark:text-[#F2EFE9] mt-1.5">
              {selectedTripStats.distanceKm > 0
                ? `${formatNumber(selectedTripStats.distanceKm)} km`
                : '—'}
            </p>
            <p className="text-[11px] text-[#555B55] dark:text-[#9FA6A0] mt-1 truncate">
              {distanceCaption}
            </p>
          </div>

          <div className="rounded-xl bg-[#F7F5F0] dark:bg-[#242825] border border-[#D4CEC2] dark:border-[#343A35] p-4 sm:p-5">
            <p className="text-xs font-medium text-[#555B55] dark:text-[#9FA6A0]">Total Trip Cost</p>
            <p className="text-xl sm:text-2xl font-bold font-mono tabular-nums text-[#1A1D1A] dark:text-[#F2EFE9] mt-1.5">
              {formatCurrency(selectedTripStats.totalSpend)}
            </p>
            <p className="text-[11px] font-mono tabular-nums text-[#555B55] dark:text-[#9FA6A0] mt-1">
              Fuel {formatCurrency(selectedTripStats.fuelSpend)}
              {selectedTripStats.operatingSpend > 0
                ? ` · Op ${formatCurrency(selectedTripStats.operatingSpend)}`
                : ''}
            </p>
          </div>

          <div className="rounded-xl bg-[#F7F5F0] dark:bg-[#242825] border border-[#D4CEC2] dark:border-[#343A35] p-4 sm:p-5">
            <p className="text-xs font-medium text-[#555B55] dark:text-[#9FA6A0]">
              Trip Avg Economy
            </p>
            <p className="text-xl sm:text-2xl font-bold font-mono tabular-nums text-[#1A1D1A] dark:text-[#F2EFE9] mt-1.5">
              {selectedTripStats.avgLPer100Km !== null
                ? `${selectedTripStats.avgLPer100Km.toFixed(1)} L/100km`
                : '—'}
            </p>
            <p className="text-[11px] font-mono tabular-nums text-[#555B55] dark:text-[#9FA6A0] mt-1">
              {formatNumber(selectedTripStats.totalLitres, 1)} L · {selectedTripStats.fillUpCount}{' '}
              fill-up{selectedTripStats.fillUpCount === 1 ? '' : 's'}
            </p>
          </div>

          <div className="rounded-xl bg-[#F7F5F0] dark:bg-[#242825] border border-[#D4CEC2] dark:border-[#343A35] p-4 sm:p-5">
            <p className="text-xs font-medium text-[#555B55] dark:text-[#9FA6A0]">Cost / km</p>
            <p className="text-xl sm:text-2xl font-bold font-mono tabular-nums text-[#1A1D1A] dark:text-[#F2EFE9] mt-1.5">
              {selectedTripStats.totalCostPerKm !== null
                ? `$${selectedTripStats.totalCostPerKm.toFixed(2)}`
                : '—'}
            </p>
            <p className="text-[11px] font-mono tabular-nums text-[#555B55] dark:text-[#9FA6A0] mt-1">
              {selectedTripStats.fuelCostPerKm !== null
                ? `Fuel $${selectedTripStats.fuelCostPerKm.toFixed(2)} / km`
                : `${selectedTripStats.stopCount} assigned stop${
                    selectedTripStats.stopCount === 1 ? '' : 's'
                  }`}
            </p>
          </div>
        </section>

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
                    {selectedTripStats.unloadedSpanCount} span
                    {selectedTripStats.unloadedSpanCount === 1 ? '' : 's'}
                  </span>
                </div>
                <p className="text-lg font-bold font-mono tabular-nums text-[#1A1D1A] dark:text-[#F2EFE9]">
                  {selectedTripStats.unloadedLPer100Km !== null
                    ? `${selectedTripStats.unloadedLPer100Km.toFixed(1)}`
                    : '—'}
                </p>
                <p className="text-[11px] font-mono tabular-nums text-[#555B55] dark:text-[#9FA6A0]">
                  Min {selectedTripStats.unloadedMinLPer100Km?.toFixed(1) ?? '—'} · Max{' '}
                  {selectedTripStats.unloadedMaxLPer100Km?.toFixed(1) ?? '—'}
                </p>
              </div>

              <div className="rounded-lg bg-[#EBE7DF]/60 dark:bg-[#181A18]/60 border border-[#D4CEC2]/70 dark:border-[#343A35]/70 p-3 space-y-1.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-[#C96F43]">Towing</span>
                  <span className="font-mono text-[11px] text-[#555B55] dark:text-[#9FA6A0]">
                    {selectedTripStats.towingSpanCount} span
                    {selectedTripStats.towingSpanCount === 1 ? '' : 's'}
                  </span>
                </div>
                <p className="text-lg font-bold font-mono tabular-nums text-[#1A1D1A] dark:text-[#F2EFE9]">
                  {selectedTripStats.towingLPer100Km !== null
                    ? `${selectedTripStats.towingLPer100Km.toFixed(1)}`
                    : '—'}
                </p>
                <p className="text-[11px] font-mono tabular-nums text-[#555B55] dark:text-[#9FA6A0]">
                  Min {selectedTripStats.towingMinLPer100Km?.toFixed(1) ?? '—'} · Max{' '}
                  {selectedTripStats.towingMaxLPer100Km?.toFixed(1) ?? '—'}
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
                  {selectedTripStats.tripDays}
                </p>
              </div>
              <div>
                <p className="text-[11px] text-[#555B55] dark:text-[#9FA6A0]">Cost / Day</p>
                <p className="text-base font-bold font-mono tabular-nums text-[#1A1D1A] dark:text-[#F2EFE9] mt-0.5">
                  {selectedTripStats.costPerDay !== null
                    ? formatCurrency(selectedTripStats.costPerDay)
                    : '—'}
                </p>
              </div>
              <div>
                <p className="text-[11px] text-[#555B55] dark:text-[#9FA6A0]">km / Day</p>
                <p className="text-base font-bold font-mono tabular-nums text-[#1A1D1A] dark:text-[#F2EFE9] mt-0.5">
                  {selectedTripStats.kmPerDay !== null
                    ? formatNumber(selectedTripStats.kmPerDay, 1)
                    : '—'}
                </p>
              </div>
              <div>
                <p className="text-[11px] text-[#555B55] dark:text-[#9FA6A0]">Total Litres</p>
                <p className="text-base font-bold font-mono tabular-nums text-[#1A1D1A] dark:text-[#F2EFE9] mt-0.5">
                  {formatNumber(selectedTripStats.totalLitres, 1)} L
                </p>
              </div>
              <div>
                <p className="text-[11px] text-[#555B55] dark:text-[#9FA6A0]">Avg / Fill-Up</p>
                <p className="text-base font-bold font-mono tabular-nums text-[#1A1D1A] dark:text-[#F2EFE9] mt-0.5">
                  {selectedTripStats.avgCostPerFillUp !== null
                    ? formatCurrency(selectedTripStats.avgCostPerFillUp)
                    : '—'}
                </p>
              </div>
              <div>
                <p className="text-[11px] text-[#555B55] dark:text-[#9FA6A0]">Operating Stops</p>
                <p className="text-base font-bold font-mono tabular-nums text-[#1A1D1A] dark:text-[#F2EFE9] mt-0.5">
                  {selectedTripStats.operatingCount}
                </p>
              </div>
            </div>
          </div>
        </section>

        {/* Chronological Trip Stops Timeline */}
        <section className="rounded-xl bg-[#F7F5F0] dark:bg-[#242825] border border-[#D4CEC2] dark:border-[#343A35] overflow-hidden">
          <div className="px-4 sm:px-5 py-3.5 border-b border-[#D4CEC2] dark:border-[#343A35] flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-semibold text-[#1A1D1A] dark:text-[#F2EFE9]">
                Trip Timeline ({selectedTripExpenses.length})
              </h2>
              <p className="text-xs text-[#555B55] dark:text-[#9FA6A0]">
                Chronological fuel fill-ups and trip operating expenses
              </p>
            </div>
            <button
              type="button"
              onClick={() => openDateRangeAssign(selectedTrip)}
              className="text-xs font-semibold text-[#C96F43] hover:underline"
            >
              + Assign existing records
            </button>
          </div>

          {selectedTripExpenses.length === 0 ? (
            <div className="p-8 text-center space-y-3">
              <p className="text-sm font-medium text-[#1A1D1A] dark:text-[#F2EFE9]">
                No fuel or operating stops assigned yet.
              </p>
              <p className="text-xs text-[#555B55] dark:text-[#9FA6A0] max-w-md mx-auto">
                Assign existing records from your ledger by date range, or log a new fill-up while
                this trip is marked Active.
              </p>
              <button
                type="button"
                onClick={() => openDateRangeAssign(selectedTrip)}
                className="min-h-[40px] inline-flex items-center gap-1.5 px-4 rounded-lg bg-[#C96F43] hover:bg-[#B05B32] text-white text-xs font-semibold"
              >
                <CalendarRange className="w-3.5 h-3.5" />
                Assign Existing Records by Date Range
              </button>
            </div>
          ) : (
            <>
              {/* Desktop Table */}
              <div className="hidden lg:block overflow-x-auto">
                <table className="w-full text-left border-collapse text-sm">
                  <thead>
                    <tr className="border-b border-[#D4CEC2] dark:border-[#343A35] bg-[#EBE7DF]/50 dark:bg-[#181A18]/50 text-xs font-medium text-[#555B55] dark:text-[#9FA6A0]">
                      <th className="py-2.5 px-4">Date &amp; Time</th>
                      <th className="py-2.5 px-4">Stop &amp; Details</th>
                      <th className="py-2.5 px-4 text-right">Odometer</th>
                      <th className="py-2.5 px-4 text-right">Volume</th>
                      <th className="py-2.5 px-4 text-right">L/100km</th>
                      <th className="py-2.5 px-4 text-right">Cost</th>
                      <th className="py-2.5 px-4 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#D4CEC2]/70 dark:divide-[#343A35]/70">
                    {selectedTripExpenses.map((exp) => {
                      const pt = selectedTripStats.economyByExpenseId[exp.id];
                      return (
                        <tr
                          key={exp.id}
                          className="hover:bg-[#EBE7DF]/50 dark:hover:bg-[#1E211F]/60 transition-colors"
                        >
                          <td className="py-3 px-4 font-mono text-xs tabular-nums whitespace-nowrap text-[#1A1D1A] dark:text-[#F2EFE9]">
                            <span>{exp.date}</span>
                            {exp.time && (
                              <span className="block text-[11px] text-[#555B55] dark:text-[#9FA6A0]">
                                {exp.time}
                              </span>
                            )}
                          </td>
                          <td className="py-3 px-4 max-w-sm">
                            <div className="flex items-center gap-1.5 text-xs font-medium text-[#1A1D1A] dark:text-[#F2EFE9] truncate">
                              {exp.type === 'fuel' ? (
                                <Fuel className="w-3.5 h-3.5 text-[#87968D] shrink-0" />
                              ) : (
                                <Receipt className="w-3.5 h-3.5 text-[#5C6B63] shrink-0" />
                              )}
                              {exp.towing && (
                                <Truck
                                  className="w-3.5 h-3.5 text-[#C96F43] shrink-0"
                                  aria-label="Towing"
                                />
                              )}
                              <span className="truncate">
                                {exp.brand &&
                                exp.vendor &&
                                exp.brand.toLowerCase() !== exp.vendor.toLowerCase()
                                  ? `${exp.brand} — ${exp.vendor}`
                                  : exp.vendor ||
                                    exp.brand ||
                                    exp.subCategory ||
                                    (exp.type === 'fuel' ? 'Fuel Stop' : 'Operating')}
                              </span>
                              {exp.type === 'fuel' && exp.isFullTank === false && (
                                <span className="text-[11px] text-[#C96F43] shrink-0">
                                  · Partial
                                </span>
                              )}
                              {exp.type === 'operating' && exp.subCategory && (
                                <span className="text-[11px] text-[#555B55] dark:text-[#9FA6A0] shrink-0">
                                  · {exp.subCategory}
                                </span>
                              )}
                            </div>
                            {(exp.notes ||
                              (exp.latitude !== undefined && exp.longitude !== undefined)) && (
                              <div className="flex items-center gap-2 text-[11px] text-[#555B55] dark:text-[#9FA6A0] mt-0.5 truncate">
                                {exp.latitude !== undefined && exp.longitude !== undefined && (
                                  <span
                                    className="inline-flex items-center gap-0.5 tabular-nums shrink-0"
                                    title={`GPS: ${formatCoordinates(exp.latitude, exp.longitude)}`}
                                  >
                                    <MapPin className="w-3 h-3 text-[#87968D]" />
                                    {findNearestKnownCity(exp.latitude, exp.longitude)?.label || (
                                      <span className="font-mono">
                                        {exp.latitude.toFixed(3)}, {exp.longitude.toFixed(3)}
                                      </span>
                                    )}
                                  </span>
                                )}
                                {exp.notes && <span className="truncate">{exp.notes}</span>}
                              </div>
                            )}
                          </td>
                          <td className="py-3 px-4 text-right font-mono text-xs tabular-nums whitespace-nowrap">
                            <span className="text-[#1A1D1A] dark:text-[#F2EFE9]">
                              {exp.odometer > 0 ? `${formatNumber(exp.odometer)} km` : '—'}
                            </span>
                            {pt && (
                              <span className="block text-[11px] text-[#555B55] dark:text-[#9FA6A0]">
                                +{formatNumber(pt.distanceKm)} km
                              </span>
                            )}
                          </td>
                          <td className="py-3 px-4 text-right font-mono text-xs tabular-nums whitespace-nowrap text-[#555B55] dark:text-[#9FA6A0]">
                            {exp.type === 'fuel' && exp.litres ? (
                              <>
                                <span className="text-[#1A1D1A] dark:text-[#F2EFE9]">
                                  {exp.litres.toFixed(1)} L
                                </span>
                                {exp.pricePerLitre && (
                                  <span className="block text-[11px]">
                                    @${exp.pricePerLitre.toFixed(3)}
                                  </span>
                                )}
                              </>
                            ) : (
                              '—'
                            )}
                          </td>
                          <td className="py-3 px-4 text-right font-mono text-xs font-semibold tabular-nums whitespace-nowrap">
                            {pt ? (
                              <span
                                className={
                                  pt.towing
                                    ? 'text-[#C96F43]'
                                    : 'text-[#1A1D1A] dark:text-[#F2EFE9]'
                                }
                              >
                                {pt.lPer100Km.toFixed(1)}
                              </span>
                            ) : (
                              <span className="text-[#555B55] dark:text-[#9FA6A0]">—</span>
                            )}
                          </td>
                          <td className="py-3 px-4 text-right font-mono text-sm font-semibold tabular-nums whitespace-nowrap text-[#1A1D1A] dark:text-[#F2EFE9]">
                            {formatCurrency(exp.totalCost, exp.currency || 'CAD')}
                          </td>
                          <td className="py-3 px-4 text-right whitespace-nowrap">
                            <div className="inline-flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() => onEditExpense(exp)}
                                aria-label="Edit stop"
                                title="Edit expense"
                                className="p-1.5 rounded-md text-[#555B55] dark:text-[#9FA6A0] hover:text-[#1A1D1A] dark:hover:text-[#F2EFE9] hover:bg-[#E3DED4] dark:hover:bg-[#1E211F]"
                              >
                                <Edit3 className="w-4 h-4" />
                              </button>
                              <button
                                type="button"
                                onClick={() => void unassignExpenseFromTrip(exp.id)}
                                aria-label="Unassign from trip"
                                title="Remove from this trip (keeps expense in ledger)"
                                className="p-1.5 rounded-md text-[#555B55] dark:text-[#9FA6A0] hover:text-[#C96F43] hover:bg-[#E3DED4] dark:hover:bg-[#1E211F]"
                              >
                                <Unlink className="w-4 h-4" />
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              {/* Mobile & Tablet Stop Cards */}
              <div className="lg:hidden divide-y divide-[#D4CEC2]/70 dark:divide-[#343A35]/70">
                {selectedTripExpenses.map((exp) => {
                  const pt = selectedTripStats.economyByExpenseId[exp.id];
                  return (
                    <div key={exp.id} className="p-4 space-y-2">
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <p className="text-sm font-semibold text-[#1A1D1A] dark:text-[#F2EFE9] truncate">
                            {exp.brand &&
                            exp.vendor &&
                            exp.brand.toLowerCase() !== exp.vendor.toLowerCase()
                              ? `${exp.brand} — ${exp.vendor}`
                              : exp.vendor ||
                                exp.brand ||
                                exp.subCategory ||
                                (exp.type === 'fuel' ? 'Fuel Stop' : 'Operating')}
                          </p>
                          <p className="text-xs font-mono tabular-nums text-[#555B55] dark:text-[#9FA6A0] mt-0.5">
                            {exp.date}
                            {exp.time ? ` ${exp.time}` : ''} ·{' '}
                            {exp.type === 'fuel' ? 'Fuel' : exp.subCategory || 'Operating'}
                            {exp.towing ? ' · Towing' : ''}
                            {exp.type === 'fuel' && exp.isFullTank === false ? ' · Partial' : ''}
                          </p>
                        </div>
                        <p className="text-base font-bold font-mono tabular-nums text-[#1A1D1A] dark:text-[#F2EFE9] shrink-0">
                          {formatCurrency(exp.totalCost, exp.currency || 'CAD')}
                        </p>
                      </div>

                      <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs font-mono tabular-nums text-[#555B55] dark:text-[#9FA6A0]">
                        {exp.odometer > 0 && <span>{formatNumber(exp.odometer)} km</span>}
                        {pt && <span>+{formatNumber(pt.distanceKm)} km</span>}
                        {exp.type === 'fuel' && exp.litres && (
                          <span>{exp.litres.toFixed(1)} L</span>
                        )}
                        {pt && (
                          <span
                            className={`font-semibold ${
                              pt.towing ? 'text-[#C96F43]' : 'text-[#1A1D1A] dark:text-[#F2EFE9]'
                            }`}
                          >
                            {pt.lPer100Km.toFixed(1)} L/100km
                          </span>
                        )}
                      </div>

                      {exp.notes && (
                        <p className="text-xs text-[#555B55] dark:text-[#9FA6A0]">{exp.notes}</p>
                      )}

                      <div className="flex items-center justify-end gap-2 pt-1">
                        <button
                          type="button"
                          onClick={() => onEditExpense(exp)}
                          className="min-h-[38px] px-3 inline-flex items-center gap-1.5 rounded-lg text-xs font-medium text-[#1A1D1A] dark:text-[#F2EFE9] hover:bg-[#E3DED4] dark:hover:bg-[#1E211F]"
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                          Edit
                        </button>
                        <button
                          type="button"
                          onClick={() => void unassignExpenseFromTrip(exp.id)}
                          className="min-h-[38px] px-3 inline-flex items-center gap-1.5 rounded-lg text-xs font-medium text-[#C96F43] hover:bg-[#C96F43]/10"
                        >
                          <Unlink className="w-3.5 h-3.5" />
                          Unassign
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </>
          )}
        </section>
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
            Trips &amp; Road Logs
          </h1>
          <p className="text-xs sm:text-sm text-[#555B55] dark:text-[#9FA6A0] mt-0.5">
            Track fuel economy and trip costs separately for road trips, towing loops, and business
            travel.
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

      {/* Inline Create / Edit Trip Form */}
      {tripFormBlock}

      {/* Filter Toolbar */}
      <div className="grid grid-cols-1 sm:grid-cols-3 lg:grid-cols-12 gap-3">
        <div className="lg:col-span-4">
          <select
            aria-label="Filter trips by vehicle"
            value={vehicleFilter}
            onChange={(e) => setVehicleFilter(e.target.value)}
            className="w-full h-11 px-3 rounded-lg border border-[#D4CEC2] dark:border-[#343A35] bg-[#F7F5F0] dark:bg-[#242825] text-sm text-[#1A1D1A] dark:text-[#F2EFE9]"
          >
            <option value="all">All Vehicles</option>
            {vehicles.map((v) => (
              <option key={v.id} value={v.id}>
                {v.name}
              </option>
            ))}
          </select>
        </div>

        <div className="lg:col-span-4">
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

        <div className="lg:col-span-4">
          <div className="grid grid-cols-3 p-1 rounded-lg bg-[#E3DED4] dark:bg-[#1E211F] h-11">
            {(
              [
                { id: 'all', label: 'All' },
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
            className="min-h-[42px] inline-flex items-center gap-1.5 px-4 rounded-lg bg-[#C96F43] hover:bg-[#B05B32] text-white text-xs font-semibold"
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
                    className="min-h-[34px] text-[#555B55] dark:text-[#9FA6A0] hover:text-[#1A1D1A] dark:hover:text-[#F2EFE9] font-medium"
                  >
                    {isActive ? 'Mark Completed' : 'Set Active'}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedTripId(trip.id);
                      openDateRangeAssign(trip);
                    }}
                    className="min-h-[34px] inline-flex items-center gap-1 text-[#C96F43] hover:underline font-semibold"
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
    </div>
  );
};
