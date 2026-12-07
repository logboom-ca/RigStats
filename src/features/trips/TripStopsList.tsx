import React, { useMemo, useState } from 'react';
import {
  CalendarRange,
  Edit3,
  Fuel,
  Loader2,
  MapPin,
  Receipt,
  Search,
  Truck,
  Unlink,
  X,
} from 'lucide-react';
import type { Expense, ExpenseDraft, Trip, TripSummaryStats, Vehicle } from '../../types';
import {
  findDateRangeCandidateExpenses,
  formatCurrency,
  formatNumber,
  formatPricePerLitre,
} from '../../utils/calculations';
import { formatCoordinates } from '../../utils/telemetry';
import {
  formatLocationLabel,
  isRawCoordinateLabel,
  resolveCityProvinceOffline,
  resolveCoordinatesOffline,
  resolveCoordinatesToPlace,
  searchLocationCatalog,
  type KnownLocation,
} from '../../data/locationCatalog';
import { IsoDateInput } from '../../components/IsoDateInput';

interface TripStopsListProps {
  trip: Trip;
  stats: TripSummaryStats;
  vehicle?: Vehicle;
  allExpenses: Expense[];
  tripExpenses: Expense[];
  tripMap: Map<string, Trip>;
  isOnline: boolean;
  showAssignPanel: boolean;
  assignStartDate: string;
  assignEndDate: string;
  checkedIds: Set<string>;
  onOpenAssignPanel: () => void;
  onCloseAssignPanel: () => void;
  onAssignDatesChange: (start: string, end: string) => void;
  onToggleCandidateCheck: (id: string) => void;
  onSelectUnassignedCandidates: (ids: string[]) => void;
  onApplyDateRangeAssign: () => Promise<void>;
  onEditExpense: (expense: Expense) => void;
  onSaveExpenseLocation: (expenseId: string, draft: ExpenseDraft) => Promise<void>;
  onUnassignExpense: (expenseId: string) => Promise<void>;
  /** When `'operating-only'`, shows the Date-Range Assign panel plus linked operating expenses (fuel stops live in UnifiedTripTimeline). */
  mode?: 'all' | 'operating-only';
}

const inputClass =
  'w-full h-11 rounded-lg border border-[#D4CEC2] dark:border-[#343A35] bg-[#FFFFFF] dark:bg-[#1E211F] px-3 text-base sm:text-sm text-[#1A1D1A] dark:text-[#F2EFE9] placeholder:text-[#555B55]/60 dark:placeholder:text-[#9FA6A0]/50 focus:outline-none focus:border-[#C96F43] focus:ring-2 focus:ring-[#C96F43]/20 transition-colors';

function buildExpenseLocationDraft(
  exp: Expense,
  updates: { vendor: string; latitude?: number; longitude?: number }
): ExpenseDraft {
  return {
    vehicleId: exp.vehicleId,
    date: exp.date,
    ...(exp.time ? { time: exp.time } : {}),
    type: exp.type,
    odometer: exp.odometer,
    totalCost: exp.totalCost,
    ...(exp.currency ? { currency: exp.currency } : {}),
    ...(exp.originalTotalCost !== undefined ? { originalTotalCost: exp.originalTotalCost } : {}),
    ...(exp.exchangeRateToCad !== undefined ? { exchangeRateToCad: exp.exchangeRateToCad } : {}),
    vendor: updates.vendor,
    ...(exp.brand ? { brand: exp.brand } : {}),
    ...(updates.latitude !== undefined ? { latitude: updates.latitude } : {}),
    ...(updates.longitude !== undefined ? { longitude: updates.longitude } : {}),
    notes: exp.notes,
    submittedBy: exp.submittedBy,
    ...(exp.tripId ? { tripId: exp.tripId } : {}),
    ...(exp.type === 'fuel'
      ? {
          ...(exp.litres !== undefined ? { litres: exp.litres } : {}),
          ...(exp.pricePerLitre !== undefined ? { pricePerLitre: exp.pricePerLitre } : {}),
          ...(exp.pumpDiscountPerLitre !== undefined
            ? { pumpDiscountPerLitre: exp.pumpDiscountPerLitre }
            : {}),
          ...(exp.originalVolume !== undefined ? { originalVolume: exp.originalVolume } : {}),
          ...(exp.originalVolumeUnit ? { originalVolumeUnit: exp.originalVolumeUnit } : {}),
          isFullTank: exp.isFullTank,
          missedFillUp: exp.missedFillUp,
          ...(exp.fuelGrade ? { fuelGrade: exp.fuelGrade } : {}),
          towing: exp.towing,
          isOffRoad: exp.isOffRoad,
          ...(exp.trailerId ? { trailerId: exp.trailerId } : {}),
        }
      : {
          ...(exp.subCategory ? { subCategory: exp.subCategory } : {}),
          ...(exp.coverageMonths !== undefined ? { coverageMonths: exp.coverageMonths } : {}),
          ...(exp.nextDueOdometer !== undefined ? { nextDueOdometer: exp.nextDueOdometer } : {}),
          ...(exp.nextDueDate ? { nextDueDate: exp.nextDueDate } : {}),
          ...(exp.warrantyExpires ? { warrantyExpires: exp.warrantyExpires } : {}),
          ...(exp.maintenancePlanIds ? { maintenancePlanIds: exp.maintenancePlanIds } : {}),
        }),
    ...(exp.receiptMimeType ? { receiptMimeType: exp.receiptMimeType } : {}),
  };
}

export const TripStopsList: React.FC<TripStopsListProps> = ({
  trip,
  stats,
  vehicle,
  allExpenses,
  tripExpenses,
  tripMap,
  isOnline,
  showAssignPanel,
  assignStartDate,
  assignEndDate,
  checkedIds,
  onOpenAssignPanel,
  onCloseAssignPanel,
  onAssignDatesChange,
  onToggleCandidateCheck,
  onSelectUnassignedCandidates,
  onApplyDateRangeAssign,
  onEditExpense,
  onSaveExpenseLocation,
  onUnassignExpense,
  mode = 'all',
}) => {
  const displayedExpenses = useMemo(
    () =>
      mode === 'operating-only'
        ? tripExpenses.filter((e) => e.type === 'operating')
        : tripExpenses,
    [mode, tripExpenses]
  );
  const [assigning, setAssigning] = useState(false);

  // Inline Stop Location Edit / Re-lookup state
  const [editingLocationStopId, setEditingLocationStopId] = useState<string | null>(null);
  const [locSearchQuery, setLocSearchQuery] = useState('');
  const [locPlaceName, setLocPlaceName] = useState('');
  const [locLat, setLocLat] = useState('');
  const [locLng, setLocLng] = useState('');
  const [locSaving, setLocSaving] = useState(false);
  const [locLookingUp, setLocLookingUp] = useState(false);
  const [locStatusMsg, setLocStatusMsg] = useState<string | null>(null);
  const [locErrorMsg, setLocErrorMsg] = useState<string | null>(null);

  const dateRangeCandidates = useMemo(() => {
    if (!showAssignPanel) return [];
    return findDateRangeCandidateExpenses(trip, allExpenses, assignStartDate, assignEndDate);
  }, [trip, showAssignPanel, allExpenses, assignStartDate, assignEndDate]);

  const unassignedCandidateCount = useMemo(
    () => dateRangeCandidates.filter((c) => !c.tripId).length,
    [dateRangeCandidates]
  );

  const locCatalogSuggestions = useMemo(() => {
    if (!editingLocationStopId) return [];
    const q = locSearchQuery.trim();
    if (q.length < 2) return [];
    return searchLocationCatalog(q, '', 6);
  }, [editingLocationStopId, locSearchQuery]);

  const openStopLocationEditor = (exp: Expense) => {
    if (editingLocationStopId === exp.id) {
      setEditingLocationStopId(null);
      return;
    }
    const resolvedOffline =
      exp.latitude !== undefined && exp.longitude !== undefined
        ? resolveCoordinatesOffline(exp.latitude, exp.longitude)
        : null;
    const initialLabel =
      exp.vendor && !isRawCoordinateLabel(exp.vendor)
        ? exp.vendor
        : resolvedOffline?.label || exp.vendor || '';
    setEditingLocationStopId(exp.id);
    setLocSearchQuery('');
    setLocPlaceName(initialLabel);
    setLocLat(exp.latitude !== undefined ? String(exp.latitude) : '');
    setLocLng(exp.longitude !== undefined ? String(exp.longitude) : '');
    setLocStatusMsg(null);
    setLocErrorMsg(null);
  };

  const closeStopLocationEditor = () => {
    setEditingLocationStopId(null);
    setLocSearchQuery('');
    setLocStatusMsg(null);
    setLocErrorMsg(null);
  };

  const applyCatalogLocationToStop = (loc: KnownLocation) => {
    const label = formatLocationLabel(loc.city, loc.region);
    setLocLat(loc.lat.toFixed(6));
    setLocLng(loc.lon.toFixed(6));
    setLocPlaceName(label);
    setLocSearchQuery('');
    setLocErrorMsg(null);
    setLocStatusMsg(
      `Selected ${label} (${loc.lat.toFixed(3)}, ${loc.lon.toFixed(3)}) — click Save Location.`
    );
  };

  const handleRelookupStopLocation = async (exp: Expense) => {
    setLocErrorMsg(null);
    setLocStatusMsg(null);

    const latRaw = locLat.trim() !== '' ? parseFloat(locLat) : exp.latitude;
    const lngRaw = locLng.trim() !== '' ? parseFloat(locLng) : exp.longitude;

    if (
      latRaw === undefined ||
      lngRaw === undefined ||
      !Number.isFinite(latRaw) ||
      !Number.isFinite(lngRaw) ||
      latRaw < -90 ||
      latRaw > 90 ||
      lngRaw < -180 ||
      lngRaw > 180
    ) {
      setLocErrorMsg(
        'Enter valid latitude and longitude coordinates first, or pick a catalog stop above.'
      );
      return;
    }

    setLocLookingUp(true);
    try {
      const resolved = await resolveCoordinatesToPlace(latRaw, lngRaw, {
        allowOnline: isOnline,
        skipCache: true,
      });

      if (!resolved) {
        setLocErrorMsg(
          isOnline
            ? 'No place name found for these coordinates — pick a catalog stop or type a custom label.'
            : 'No community matched within 25 km while offline — pick a catalog stop or retry when online.'
        );
        return;
      }

      const currentName = locPlaceName.trim();
      const shouldReplace =
        !currentName ||
        isRawCoordinateLabel(currentName) ||
        currentName.toLowerCase() === 'fuel stop' ||
        Boolean(resolveCityProvinceOffline(currentName));
      const nextVendor = shouldReplace
        ? resolved.label
        : currentName.toLowerCase().includes(resolved.city.toLowerCase())
        ? currentName
        : `${currentName} — ${resolved.label}`.slice(0, 120);

      const cleanLat = Number(latRaw.toFixed(6));
      const cleanLng = Number(lngRaw.toFixed(6));

      setLocPlaceName(nextVendor);
      setLocLat(String(cleanLat));
      setLocLng(String(cleanLng));

      await onSaveExpenseLocation(
        exp.id,
        buildExpenseLocationDraft(exp, {
          vendor: nextVendor,
          latitude: cleanLat,
          longitude: cleanLng,
        })
      );

      setLocStatusMsg(
        `Resolved & saved: ${resolved.label} (${
          resolved.source === 'catalog' ? 'offline catalog' : 'OpenStreetMap'
        })`
      );
    } catch (err) {
      setLocErrorMsg(err instanceof Error ? err.message : 'Could not save resolved location.');
    } finally {
      setLocLookingUp(false);
    }
  };

  const handleSaveStopLocation = async (exp: Expense) => {
    setLocErrorMsg(null);
    setLocStatusMsg(null);

    const hasLatInput = locLat.trim() !== '';
    const hasLngInput = locLng.trim() !== '';
    if (hasLatInput !== hasLngInput) {
      setLocErrorMsg('Enter both latitude and longitude, or leave both blank.');
      return;
    }

    let parsedLat: number | undefined;
    let parsedLng: number | undefined;
    if (hasLatInput && hasLngInput) {
      const latNum = parseFloat(locLat);
      const lngNum = parseFloat(locLng);
      if (!Number.isFinite(latNum) || latNum < -90 || latNum > 90) {
        setLocErrorMsg('Latitude must be between -90 and 90.');
        return;
      }
      if (!Number.isFinite(lngNum) || lngNum < -180 || lngNum > 180) {
        setLocErrorMsg('Longitude must be between -180 and 180.');
        return;
      }
      parsedLat = Number(latNum.toFixed(6));
      parsedLng = Number(lngNum.toFixed(6));
    }

    setLocSaving(true);
    try {
      await onSaveExpenseLocation(
        exp.id,
        buildExpenseLocationDraft(exp, {
          vendor: locPlaceName.trim().slice(0, 120),
          latitude: parsedLat,
          longitude: parsedLng,
        })
      );
      closeStopLocationEditor();
    } catch (err) {
      setLocErrorMsg(err instanceof Error ? err.message : 'Could not update stop location.');
    } finally {
      setLocSaving(false);
    }
  };

  const handleConfirmAssign = async () => {
    setAssigning(true);
    try {
      await onApplyDateRangeAssign();
    } finally {
      setAssigning(false);
    }
  };

  const renderStopLocationEditor = (exp: Expense) => {
    const canRelookup =
      (locLat.trim() !== '' &&
        locLng.trim() !== '' &&
        Number.isFinite(parseFloat(locLat)) &&
        Number.isFinite(parseFloat(locLng))) ||
      (exp.latitude !== undefined && exp.longitude !== undefined);

    return (
      <div className="rounded-lg border border-[#C96F43]/45 bg-[#EBE7DF]/75 dark:bg-[#181A18]/85 p-3.5 space-y-3 text-xs">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 font-semibold text-[#1A1D1A] dark:text-[#F2EFE9]">
            <MapPin className="w-3.5 h-3.5 text-[#C96F43]" />
            <span>Edit Stop Location</span>
          </div>
          <button
            type="button"
            onClick={closeStopLocationEditor}
            aria-label="Close stop location editor"
            className="min-h-[36px] min-w-[36px] sm:min-h-[28px] sm:min-w-[28px] flex items-center justify-center rounded text-[#555B55] dark:text-[#9FA6A0] hover:text-[#1A1D1A] dark:hover:text-[#F2EFE9]"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>

        {/* Offline Catalog Autocomplete Picker */}
        <div className="space-y-1.5">
          <label className="block text-[11px] font-medium text-[#555B55] dark:text-[#9FA6A0]">
            Search Location Catalog (auto-fills place name &amp; GPS)
          </label>
          <input
            type="text"
            placeholder="Search e.g. Eagle Plains, Inuvik, Tuktoyaktuk, Muncho Lake, Whitehorse…"
            value={locSearchQuery}
            onChange={(e) => setLocSearchQuery(e.target.value)}
            className="w-full h-10 sm:h-9 rounded-lg border border-[#D4CEC2] dark:border-[#343A35] bg-[#FFFFFF] dark:bg-[#1E211F] px-3 text-xs text-[#1A1D1A] dark:text-[#F2EFE9]"
          />
          {locCatalogSuggestions.length > 0 && (
            <div className="flex flex-wrap gap-1.5 pt-0.5">
              {locCatalogSuggestions.map((loc) => {
                const label = formatLocationLabel(loc.city, loc.region);
                return (
                  <button
                    key={`${loc.city}-${loc.region}`}
                    type="button"
                    onClick={() => applyCatalogLocationToStop(loc)}
                    className="min-h-[34px] sm:min-h-0 px-2.5 py-1 rounded-md border border-[#D4CEC2] dark:border-[#343A35] bg-[#F7F5F0] dark:bg-[#242825] hover:border-[#C96F43] text-[11px] font-medium text-[#1A1D1A] dark:text-[#F2EFE9] transition-colors"
                  >
                    {label}
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Custom Place Name + Manual Latitude / Longitude */}
        <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5">
          <div className="sm:col-span-6">
            <label className="block text-[11px] font-medium text-[#555B55] dark:text-[#9FA6A0] mb-1">
              Place Name / Stop Label
            </label>
            <input
              type="text"
              maxLength={120}
              placeholder="e.g. Eagle Plains, YT or Dempster Ferry"
              value={locPlaceName}
              onChange={(e) => setLocPlaceName(e.target.value)}
              className="w-full h-10 sm:h-9 rounded-lg border border-[#D4CEC2] dark:border-[#343A35] bg-[#FFFFFF] dark:bg-[#1E211F] px-3 text-xs text-[#1A1D1A] dark:text-[#F2EFE9]"
            />
          </div>
          <div className="sm:col-span-3">
            <label className="block text-[11px] font-medium text-[#555B55] dark:text-[#9FA6A0] mb-1">
              Latitude
            </label>
            <input
              type="number"
              inputMode="decimal"
              step="0.000001"
              min="-90"
              max="90"
              placeholder="66.373000"
              value={locLat}
              onChange={(e) => setLocLat(e.target.value)}
              className="w-full h-10 sm:h-9 rounded-lg border border-[#D4CEC2] dark:border-[#343A35] bg-[#FFFFFF] dark:bg-[#1E211F] px-2.5 text-xs font-mono tabular-nums text-[#1A1D1A] dark:text-[#F2EFE9]"
            />
          </div>
          <div className="sm:col-span-3">
            <label className="block text-[11px] font-medium text-[#555B55] dark:text-[#9FA6A0] mb-1">
              Longitude
            </label>
            <input
              type="number"
              inputMode="decimal"
              step="0.000001"
              min="-180"
              max="180"
              placeholder="-136.718000"
              value={locLng}
              onChange={(e) => setLocLng(e.target.value)}
              className="w-full h-10 sm:h-9 rounded-lg border border-[#D4CEC2] dark:border-[#343A35] bg-[#FFFFFF] dark:bg-[#1E211F] px-2.5 text-xs font-mono tabular-nums text-[#1A1D1A] dark:text-[#F2EFE9]"
            />
          </div>
        </div>

        {locStatusMsg && (
          <p className="text-[11px] font-medium text-[#4E5E55] dark:text-[#9DB6A7]">
            {locStatusMsg}
          </p>
        )}
        {locErrorMsg && (
          <p className="text-[11px] font-medium text-[#C96F43]" role="alert">
            {locErrorMsg}
          </p>
        )}

        <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={!canRelookup || locLookingUp || locSaving}
              onClick={() => void handleRelookupStopLocation(exp)}
              className="min-h-[44px] sm:min-h-[36px] inline-flex items-center gap-1.5 px-3 rounded-lg border border-[#C96F43]/60 bg-[#C96F43]/10 hover:bg-[#C96F43]/20 disabled:opacity-50 text-[#C96F43] text-xs font-semibold"
            >
              {locLookingUp ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Search className="w-3.5 h-3.5" />
              )}
              <span>{locLookingUp ? 'Looking up…' : 'Re-lookup Location'}</span>
            </button>
            {(locLat.trim() !== '' || locLng.trim() !== '') && (
              <button
                type="button"
                onClick={() => {
                  setLocLat('');
                  setLocLng('');
                }}
                className="min-h-[44px] sm:min-h-[36px] px-2.5 rounded-lg text-[11px] font-medium text-[#555B55] dark:text-[#9FA6A0] hover:text-[#C96F43]"
              >
                Clear GPS
              </button>
            )}
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={closeStopLocationEditor}
              className="min-h-[44px] sm:min-h-[36px] px-3 rounded-lg border border-[#D4CEC2] dark:border-[#343A35] text-xs font-medium text-[#1A1D1A] dark:text-[#F2EFE9]"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={locSaving || locLookingUp}
              onClick={() => void handleSaveStopLocation(exp)}
              className="min-h-[44px] sm:min-h-[36px] px-3.5 rounded-lg bg-[#C96F43] hover:bg-[#B05B32] disabled:opacity-50 text-white text-xs font-semibold"
            >
              {locSaving ? 'Saving…' : 'Save Location'}
            </button>
          </div>
        </div>
      </div>
    );
  };

  return (
    <div className="space-y-5">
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
              onClick={onCloseAssignPanel}
              aria-label="Close assign panel"
              className="min-h-[44px] min-w-[44px] sm:min-h-[36px] sm:min-w-[36px] flex items-center justify-center rounded-lg text-[#555B55] dark:text-[#9FA6A0] hover:bg-[#EBE7DF] dark:hover:bg-[#181A18]"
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
                onChange={(val) => onAssignDatesChange(val, assignEndDate)}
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
                onChange={(val) => onAssignDatesChange(assignStartDate, val)}
                className={inputClass}
              />
            </div>
            <div className="sm:col-span-4 flex items-center justify-between sm:justify-end gap-2">
              {unassignedCandidateCount > 0 && (
                <button
                  type="button"
                  onClick={() =>
                    onSelectUnassignedCandidates(
                      dateRangeCandidates.filter((c) => !c.tripId).map((c) => c.id)
                    )
                  }
                  className="min-h-[44px] sm:min-h-[42px] px-3 rounded-lg border border-[#D4CEC2] dark:border-[#343A35] text-xs font-medium text-[#1A1D1A] dark:text-[#F2EFE9]"
                >
                  Unassigned ({unassignedCandidateCount})
                </button>
              )}
              <button
                type="button"
                disabled={checkedIds.size === 0 || assigning}
                onClick={() => void handleConfirmAssign()}
                className="min-h-[44px] sm:min-h-[42px] px-4 rounded-lg bg-[#C96F43] hover:bg-[#B05B32] disabled:opacity-50 text-white text-xs font-semibold whitespace-nowrap"
              >
                {assigning ? 'Assigning…' : `Assign Selected (${checkedIds.size})`}
              </button>
            </div>
          </div>

          {dateRangeCandidates.length === 0 ? (
            <div className="rounded-lg border border-[#D4CEC2] dark:border-[#343A35] bg-[#EBE7DF]/50 dark:bg-[#181A18]/50 p-5 text-center text-xs text-[#555B55] dark:text-[#9FA6A0]">
              No Fuel or Operating records found for {vehicle?.name || 'this vehicle'} in that date
              range. Try expanding the dates above.
            </div>
          ) : (
            <div className="rounded-lg border border-[#D4CEC2] dark:border-[#343A35] overflow-hidden divide-y divide-[#D4CEC2]/70 dark:divide-[#343A35]/70 max-h-80 overflow-y-auto bg-[#FFFFFF] dark:bg-[#1E211F]">
              {dateRangeCandidates.map((exp) => {
                const alreadyInThisTrip = exp.tripId === trip.id;
                const otherTrip =
                  exp.tripId && exp.tripId !== trip.id ? tripMap.get(exp.tripId) : null;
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
                        onChange={() => onToggleCandidateCheck(exp.id)}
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

      {/* Chronological Trip Stops / Operating Expenses Section */}
      {(mode === 'all' || displayedExpenses.length > 0) && (
      <section className="rounded-xl bg-[#F7F5F0] dark:bg-[#242825] border border-[#D4CEC2] dark:border-[#343A35] overflow-hidden">
        <div className="px-4 sm:px-5 py-3.5 border-b border-[#D4CEC2] dark:border-[#343A35] flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold text-[#1A1D1A] dark:text-[#F2EFE9]">
              {mode === 'operating-only'
                ? `Linked Operating Expenses (${displayedExpenses.length})`
                : `Trip Timeline (${displayedExpenses.length})`}
            </h2>
            <p className="text-xs text-[#555B55] dark:text-[#9FA6A0]">
              {mode === 'operating-only'
                ? 'Campground fees, ferries, tolls, and other trip operating costs'
                : 'Chronological fuel fill-ups and trip operating expenses'}
            </p>
          </div>
          <button
            type="button"
            onClick={onOpenAssignPanel}
            className="min-h-[44px] sm:min-h-0 text-xs font-semibold text-[#C96F43] hover:underline"
          >
            + Assign existing records
          </button>
        </div>

        {displayedExpenses.length === 0 ? (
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
              onClick={onOpenAssignPanel}
              className="min-h-[44px] sm:min-h-[40px] inline-flex items-center gap-1.5 px-4 rounded-lg bg-[#C96F43] hover:bg-[#B05B32] text-white text-xs font-semibold"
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
                  {displayedExpenses.map((exp) => {
                    const pt = stats.economyByExpenseId[exp.id];
                    const resolvedPlace =
                      exp.latitude !== undefined && exp.longitude !== undefined
                        ? resolveCoordinatesOffline(exp.latitude, exp.longitude)
                        : null;
                    const isEditingLoc = editingLocationStopId === exp.id;
                    return (
                      <React.Fragment key={exp.id}>
                        <tr className="hover:bg-[#EBE7DF]/50 dark:hover:bg-[#1E211F]/60 transition-colors">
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
                                    resolvedPlace?.label ||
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
                            <div className="flex items-center gap-2 text-[11px] text-[#555B55] dark:text-[#9FA6A0] mt-0.5 truncate">
                              <button
                                type="button"
                                onClick={() => openStopLocationEditor(exp)}
                                title={
                                  exp.latitude !== undefined && exp.longitude !== undefined
                                    ? `Click to edit or re-lookup location · GPS: ${formatCoordinates(
                                        exp.latitude,
                                        exp.longitude
                                      )}`
                                    : 'Click to set location or coordinates'
                                }
                                className={`inline-flex items-center gap-1 tabular-nums shrink-0 rounded px-1 -ml-1 py-0.5 transition-colors hover:bg-[#E3DED4] dark:hover:bg-[#1E211F] ${
                                  isEditingLoc
                                    ? 'text-[#C96F43] font-semibold'
                                    : 'hover:text-[#C96F43]'
                                }`}
                              >
                                <MapPin className="w-3 h-3 text-[#87968D] shrink-0" />
                                {exp.latitude !== undefined && exp.longitude !== undefined ? (
                                  resolvedPlace?.label ? (
                                    <span>{resolvedPlace.label}</span>
                                  ) : (
                                    <span className="font-mono">
                                      {exp.latitude.toFixed(3)}, {exp.longitude.toFixed(3)}
                                    </span>
                                  )
                                ) : (
                                  <span className="underline decoration-dotted underline-offset-2">
                                    Add location
                                  </span>
                                )}
                              </button>
                              {exp.notes && <span className="truncate">{exp.notes}</span>}
                            </div>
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
                                    @
                                    {formatPricePerLitre(
                                      Math.max(
                                        0,
                                        exp.pricePerLitre - (exp.pumpDiscountPerLitre || 0)
                                      )
                                    )}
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
                                onClick={() => openStopLocationEditor(exp)}
                                aria-label="Edit stop location"
                                title="Edit / Re-lookup location"
                                className={`p-1.5 rounded-md transition-colors ${
                                  isEditingLoc
                                    ? 'bg-[#C96F43]/15 text-[#C96F43]'
                                    : 'text-[#555B55] dark:text-[#9FA6A0] hover:text-[#C96F43] hover:bg-[#E3DED4] dark:hover:bg-[#1E211F]'
                                }`}
                              >
                                <MapPin className="w-4 h-4" />
                              </button>
                              <button
                                type="button"
                                onClick={() => onEditExpense(exp)}
                                aria-label="Edit stop"
                                title="Edit full expense"
                                className="p-1.5 rounded-md text-[#555B55] dark:text-[#9FA6A0] hover:text-[#1A1D1A] dark:hover:text-[#F2EFE9] hover:bg-[#E3DED4] dark:hover:bg-[#1E211F]"
                              >
                                <Edit3 className="w-4 h-4" />
                              </button>
                              <button
                                type="button"
                                onClick={() => void onUnassignExpense(exp.id)}
                                aria-label="Unassign from trip"
                                title="Remove from this trip (keeps expense in ledger)"
                                className="p-1.5 rounded-md text-[#555B55] dark:text-[#9FA6A0] hover:text-[#C96F43] hover:bg-[#E3DED4] dark:hover:bg-[#1E211F]"
                              >
                                <Unlink className="w-4 h-4" />
                              </button>
                            </div>
                          </td>
                        </tr>
                        {isEditingLoc && (
                          <tr>
                            <td colSpan={7} className="px-4 py-3 bg-[#F7F5F0]/80 dark:bg-[#242825]/80">
                              {renderStopLocationEditor(exp)}
                            </td>
                          </tr>
                        )}
                      </React.Fragment>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* Mobile & Tablet Stop Cards */}
            <div className="lg:hidden divide-y divide-[#D4CEC2]/70 dark:divide-[#343A35]/70">
              {displayedExpenses.map((exp) => {
                const pt = stats.economyByExpenseId[exp.id];
                const resolvedPlace =
                  exp.latitude !== undefined && exp.longitude !== undefined
                    ? resolveCoordinatesOffline(exp.latitude, exp.longitude)
                    : null;
                const isEditingLoc = editingLocationStopId === exp.id;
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
                              resolvedPlace?.label ||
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
                      {exp.type === 'fuel' && exp.litres && <span>{exp.litres.toFixed(1)} L</span>}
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

                    <div className="flex flex-wrap items-center gap-2 text-xs text-[#555B55] dark:text-[#9FA6A0]">
                      <button
                        type="button"
                        onClick={() => openStopLocationEditor(exp)}
                        className={`min-h-[36px] inline-flex items-center gap-1 rounded px-1.5 py-0.5 -ml-1.5 transition-colors ${
                          isEditingLoc
                            ? 'bg-[#C96F43]/15 text-[#C96F43] font-semibold'
                            : 'hover:bg-[#E3DED4] dark:hover:bg-[#1E211F] hover:text-[#C96F43]'
                        }`}
                      >
                        <MapPin className="w-3.5 h-3.5 text-[#87968D] shrink-0" />
                        {exp.latitude !== undefined && exp.longitude !== undefined ? (
                          resolvedPlace?.label ? (
                            <span>{resolvedPlace.label}</span>
                          ) : (
                            <span className="font-mono">
                              {exp.latitude.toFixed(3)}, {exp.longitude.toFixed(3)}
                            </span>
                          )
                        ) : (
                          <span className="underline decoration-dotted underline-offset-2">
                            Add location
                          </span>
                        )}
                      </button>
                    </div>

                    {exp.notes && (
                      <p className="text-xs text-[#555B55] dark:text-[#9FA6A0]">{exp.notes}</p>
                    )}

                    {isEditingLoc && <div className="pt-1">{renderStopLocationEditor(exp)}</div>}

                    <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => openStopLocationEditor(exp)}
                        className={`min-h-[44px] sm:min-h-[38px] px-3 inline-flex items-center gap-1.5 rounded-lg text-xs font-medium transition-colors ${
                          isEditingLoc
                            ? 'bg-[#C96F43]/15 text-[#C96F43]'
                            : 'text-[#1A1D1A] dark:text-[#F2EFE9] hover:bg-[#E3DED4] dark:hover:bg-[#1E211F]'
                        }`}
                      >
                        <MapPin className="w-3.5 h-3.5" />
                        Edit Location
                      </button>
                      <button
                        type="button"
                        onClick={() => onEditExpense(exp)}
                        className="min-h-[44px] sm:min-h-[38px] px-3 inline-flex items-center gap-1.5 rounded-lg text-xs font-medium text-[#1A1D1A] dark:text-[#F2EFE9] hover:bg-[#E3DED4] dark:hover:bg-[#1E211F]"
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                        Edit
                      </button>
                      <button
                        type="button"
                        onClick={() => void onUnassignExpense(exp.id)}
                        className="min-h-[44px] sm:min-h-[38px] px-3 inline-flex items-center gap-1.5 rounded-lg text-xs font-medium text-[#C96F43] hover:bg-[#C96F43]/10"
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
      )}
    </div>
  );
};
