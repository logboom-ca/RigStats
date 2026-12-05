import React, { useEffect, useMemo, useState } from 'react';
import { ChevronDown, ChevronUp, MapPin, Mountain, Plus, Truck, X } from 'lucide-react';
import {
  TRIP_CATEGORY_META,
  getTrailerTypeLabel,
  type Expense,
  type Trip,
  type TripCategory,
  type TripDraft,
  type TripStatus,
  type TripWaypoint,
  type Vehicle,
} from '../../types';
import { formatNumber, getLatestOdometer } from '../../utils/calculations';
import { getLocalDateString } from '../../utils/telemetry';
import { KNOWN_LOCATIONS, resolveCityProvinceOffline } from '../../data/locationCatalog';
import { IsoDateInput } from '../../components/IsoDateInput';
import { AccessibleModal } from '../../components/ui/AccessibleModal';

export const TRIP_CATEGORIES: TripCategory[] = ['road_trip', 'business', 'towing', 'personal'];

export function parseTripWaypoints(raw?: string): TripWaypoint[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((w): w is Partial<TripWaypoint> => Boolean(w && typeof w === 'object'))
      .map((w, idx) => ({
        id: typeof w.id === 'string' && w.id ? w.id : `wp-${idx}`,
        name: typeof w.name === 'string' ? w.name : '',
        lat: typeof w.lat === 'number' && Number.isFinite(w.lat) ? w.lat : undefined,
        lng: typeof w.lng === 'number' && Number.isFinite(w.lng) ? w.lng : undefined,
        date: typeof w.date === 'string' && w.date ? w.date : undefined,
        odometer:
          typeof w.odometer === 'number' && Number.isFinite(w.odometer) ? w.odometer : undefined,
      }))
      .filter((w) => Boolean(w.name));
  } catch {
    return [];
  }
}

interface TripEditorModalProps {
  isOpen: boolean;
  editingTrip: Trip | null;
  activeVehicleId: string | null;
  motorizedVehicles: Vehicle[];
  trailers: Vehicle[];
  expenses: Expense[];
  onClose: () => void;
  onSaveTrip: (draft: TripDraft, editingTripId: string | null) => Promise<void>;
}

const inputClass =
  'w-full h-11 rounded-lg border border-[#D4CEC2] dark:border-[#343A35] bg-[#FFFFFF] dark:bg-[#1E211F] px-3 text-base sm:text-sm text-[#1A1D1A] dark:text-[#F2EFE9] placeholder:text-[#555B55]/60 dark:placeholder:text-[#9FA6A0]/50 focus:outline-none focus:border-[#C96F43] focus:ring-2 focus:ring-[#C96F43]/20 transition-colors';

export const TripEditorModal: React.FC<TripEditorModalProps> = ({
  isOpen,
  editingTrip,
  activeVehicleId,
  motorizedVehicles,
  trailers,
  expenses,
  onClose,
  onSaveTrip,
}) => {
  const [tName, setTName] = useState('');
  const [tVehicleId, setTVehicleId] = useState<string>(
    activeVehicleId || motorizedVehicles[0]?.id || ''
  );
  const [tCategory, setTCategory] = useState<TripCategory>('road_trip');
  const [tStatus, setTStatus] = useState<TripStatus>('active');
  const [tStartDate, setTStartDate] = useState<string>(getLocalDateString());
  const [tEndDate, setTEndDate] = useState<string>('');
  const [tStartOdo, setTStartOdo] = useState<string>('');
  const [tEndOdo, setTEndOdo] = useState<string>('');
  const [tTowing, setTTowing] = useState(false);
  const [tTrailerId, setTTrailerId] = useState('');
  const [tIsOffRoad, setTIsOffRoad] = useState(false);
  const [tWaypoints, setTWaypoints] = useState<TripWaypoint[]>([]);
  const [wpInputName, setWpInputName] = useState('');
  const [wpInputDate, setWpInputDate] = useState('');
  const [wpInputOdo, setWpInputOdo] = useState('');
  const [tNotes, setTNotes] = useState<string>('');
  const [savingTrip, setSavingTrip] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    if (editingTrip) {
      setTName(editingTrip.name);
      setTVehicleId(editingTrip.vehicleId);
      setTCategory(editingTrip.category);
      setTStatus(editingTrip.status);
      setTStartDate(editingTrip.startDate);
      setTEndDate(editingTrip.endDate || '');
      setTStartOdo(editingTrip.startOdometer !== undefined ? String(editingTrip.startOdometer) : '');
      setTEndOdo(editingTrip.endOdometer !== undefined ? String(editingTrip.endOdometer) : '');
      setTTowing(Boolean(editingTrip.towing || editingTrip.trailerId || editingTrip.category === 'towing'));
      setTTrailerId(editingTrip.trailerId || '');
      setTIsOffRoad(Boolean(editingTrip.isOffRoad));
      setTWaypoints(parseTripWaypoints(editingTrip.waypointsJson));
      setTNotes(editingTrip.notes || '');
    } else {
      setTName('');
      setTVehicleId(activeVehicleId || motorizedVehicles[0]?.id || '');
      setTCategory('road_trip');
      setTStatus('active');
      setTStartDate(getLocalDateString());
      setTEndDate('');
      setTStartOdo('');
      setTEndOdo('');
      setTTowing(false);
      setTTrailerId('');
      setTIsOffRoad(false);
      setTWaypoints([]);
      setTNotes('');
    }
    setWpInputName('');
    setWpInputDate('');
    setWpInputOdo('');
    setFormError(null);
  }, [isOpen, editingTrip, activeVehicleId, motorizedVehicles]);

  const latestVehicleOdo = useMemo(() => {
    const vehId = tVehicleId || activeVehicleId || motorizedVehicles[0]?.id || '';
    const veh = motorizedVehicles.find((v) => v.id === vehId);
    return getLatestOdometer(expenses, vehId, veh?.initialOdometer || 0);
  }, [tVehicleId, activeVehicleId, motorizedVehicles, expenses]);

  const handleAddWaypoint = () => {
    const trimmed = wpInputName.trim();
    if (!trimmed) return;
    const resolvedOffline = resolveCityProvinceOffline(trimmed);
    const parsedOdo = wpInputOdo.trim() ? Math.round(Number(wpInputOdo)) : undefined;
    const nextWp: TripWaypoint = {
      id: `wp-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      name: resolvedOffline ? resolvedOffline.label : trimmed.slice(0, 80),
      lat: resolvedOffline?.latitude,
      lng: resolvedOffline?.longitude,
      date: wpInputDate.trim() || undefined,
      odometer:
        parsedOdo !== undefined && Number.isFinite(parsedOdo) && parsedOdo >= 0
          ? parsedOdo
          : undefined,
    };
    setTWaypoints((prev) => [...prev, nextWp]);
    setWpInputName('');
    setWpInputDate('');
    setWpInputOdo('');
  };

  const moveWaypoint = (index: number, delta: -1 | 1) => {
    setTWaypoints((prev) => {
      const target = index + delta;
      if (target < 0 || target >= prev.length) return prev;
      const copy = [...prev];
      const [item] = copy.splice(index, 1);
      copy.splice(target, 0, item);
      return copy;
    });
  };

  const removeWaypoint = (id: string) => {
    setTWaypoints((prev) => prev.filter((w) => w.id !== id));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    const trimmedName = tName.trim();
    if (!trimmedName) {
      setFormError('Enter a trip name.');
      return;
    }
    const chosenVehicle = tVehicleId || activeVehicleId || motorizedVehicles[0]?.id;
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

    const effectiveTowing = tTowing || Boolean(tTrailerId) || tCategory === 'towing';
    const draft: TripDraft = {
      vehicleId: chosenVehicle,
      trailerId: effectiveTowing && tTrailerId ? tTrailerId : undefined,
      name: trimmedName.slice(0, 80),
      category: tCategory,
      status: tStatus,
      startDate: tStartDate,
      endDate: tEndDate.trim() || undefined,
      startOdometer: parsedStartOdo !== undefined ? Math.round(parsedStartOdo) : undefined,
      endOdometer: parsedEndOdo !== undefined ? Math.round(parsedEndOdo) : undefined,
      towing: effectiveTowing,
      isOffRoad: tIsOffRoad,
      waypointsJson: tWaypoints.length > 0 ? JSON.stringify(tWaypoints) : undefined,
      notes: tNotes.trim().slice(0, 500),
    };

    setSavingTrip(true);
    try {
      await onSaveTrip(draft, editingTrip?.id ?? null);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Could not save trip.');
    } finally {
      setSavingTrip(false);
    }
  };

  return (
    <AccessibleModal
      open={isOpen}
      onClose={onClose}
      labelledBy="trip-editor-modal-title"
      panelClassName="w-full max-w-3xl max-h-[92vh] flex flex-col rounded-xl bg-[#F7F5F0] dark:bg-[#242825] border border-[#D4CEC2] dark:border-[#343A35] shadow-xl overflow-hidden"
    >
      <div className="px-5 py-4 border-b border-[#D4CEC2] dark:border-[#343A35] flex items-center justify-between gap-2 shrink-0">
        <div>
          <h2
            id="trip-editor-modal-title"
            className="text-base font-semibold text-[#1A1D1A] dark:text-[#F2EFE9]"
          >
            {editingTrip ? 'Edit Trip Details' : 'Create New Trip'}
          </h2>
          <p className="text-xs text-[#555B55] dark:text-[#9FA6A0]">
            Active trips auto-attach to new fuel &amp; operating entries for that vehicle.
          </p>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close trip form"
          className="min-h-[44px] min-w-[44px] sm:min-h-[36px] sm:min-w-[36px] flex items-center justify-center rounded-lg text-[#555B55] dark:text-[#9FA6A0] hover:bg-[#EBE7DF] dark:hover:bg-[#181A18]"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <form onSubmit={handleSubmit} className="p-4 sm:p-5 overflow-y-auto space-y-4">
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
              {motorizedVehicles.map((v) => (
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
              onChange={(e) => {
                const nextCat = e.target.value as TripCategory;
                setTCategory(nextCat);
                if (nextCat === 'towing') setTTowing(true);
              }}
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
            <div className="grid grid-cols-3 gap-1 p-1 rounded-lg bg-[#E3DED4] dark:bg-[#1E211F] h-11">
              {(['planned', 'active', 'completed'] as TripStatus[]).map((st) => (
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
                  {st === 'planned' ? 'Planned' : st === 'active' ? 'Active' : 'Completed'}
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
              {latestVehicleOdo > 0 && !editingTrip && (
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

        {/* Towing, Trailer & Off-Road Toggles */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-1">
          <label className="min-h-[44px] flex items-center gap-2.5 rounded-lg border border-[#D4CEC2] dark:border-[#343A35] bg-[#FFFFFF] dark:bg-[#1E211F] px-3 py-2.5 text-xs font-medium text-[#1A1D1A] dark:text-[#F2EFE9] cursor-pointer">
            <input
              type="checkbox"
              checked={tTowing}
              onChange={(e) => {
                setTTowing(e.target.checked);
                if (!e.target.checked) setTTrailerId('');
              }}
              className="w-4 h-4 rounded accent-[#C96F43]"
            />
            <Truck className="w-3.5 h-3.5 text-[#C96F43] shrink-0" />
            <span>Towing Trailer / Heavy Load</span>
          </label>

          <label className="min-h-[44px] flex items-center gap-2.5 rounded-lg border border-[#D4CEC2] dark:border-[#343A35] bg-[#FFFFFF] dark:bg-[#1E211F] px-3 py-2.5 text-xs font-medium text-[#1A1D1A] dark:text-[#F2EFE9] cursor-pointer">
            <input
              type="checkbox"
              checked={tIsOffRoad}
              onChange={(e) => setTIsOffRoad(e.target.checked)}
              className="w-4 h-4 rounded accent-[#C96F43]"
            />
            <Mountain className="w-3.5 h-3.5 text-[#87968D] shrink-0" />
            <span>Off-Road / Backcountry / Gravel</span>
          </label>

          {tTowing && (
            <div>
              <select
                aria-label="Assigned trailer"
                value={tTrailerId}
                onChange={(e) => setTTrailerId(e.target.value)}
                className={inputClass}
              >
                <option value="">No specific trailer asset</option>
                {trailers.map((tr) => (
                  <option key={tr.id} value={tr.id}>
                    {tr.name} · {getTrailerTypeLabel(tr.trailerType)}
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>

        {/* Ordered Route Waypoints Editor */}
        <div className="rounded-lg border border-[#D4CEC2] dark:border-[#343A35] bg-[#EBE7DF]/45 dark:bg-[#181A18]/50 p-3.5 space-y-3">
          <div>
            <p className="text-xs font-semibold text-[#1A1D1A] dark:text-[#F2EFE9] flex items-center gap-1.5">
              <MapPin className="w-3.5 h-3.5 text-[#C96F43]" />
              Route Waypoints ({tWaypoints.length})
            </p>
            <p className="text-[11px] text-[#555B55] dark:text-[#9FA6A0]">
              Add cities or stops in order to plot this route on the offline-ready maplet.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
            <div className="sm:col-span-5">
              <input
                type="text"
                list="trip-waypoint-cities"
                placeholder="City or stop (e.g. Banff, AB)"
                value={wpInputName}
                onChange={(e) => setWpInputName(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    handleAddWaypoint();
                  }
                }}
                className="w-full h-10 sm:h-9 rounded-lg border border-[#D4CEC2] dark:border-[#343A35] bg-[#FFFFFF] dark:bg-[#1E211F] px-3 text-xs text-[#1A1D1A] dark:text-[#F2EFE9]"
              />
            </div>
            <div className="sm:col-span-3">
              <IsoDateInput
                compact
                ariaLabel="Waypoint Date"
                value={wpInputDate}
                onChange={setWpInputDate}
                className="w-full h-10 sm:h-9 rounded-lg border border-[#D4CEC2] dark:border-[#343A35] bg-[#FFFFFF] dark:bg-[#1E211F] px-2.5 text-xs text-[#1A1D1A] dark:text-[#F2EFE9]"
              />
            </div>
            <div className="sm:col-span-2">
              <input
                type="number"
                min="0"
                placeholder="Odo km"
                value={wpInputOdo}
                onChange={(e) => setWpInputOdo(e.target.value)}
                className="w-full h-10 sm:h-9 rounded-lg border border-[#D4CEC2] dark:border-[#343A35] bg-[#FFFFFF] dark:bg-[#1E211F] px-2.5 text-xs font-mono tabular-nums text-[#1A1D1A] dark:text-[#F2EFE9]"
              />
            </div>
            <div className="sm:col-span-2">
              <button
                type="button"
                onClick={handleAddWaypoint}
                className="w-full h-10 sm:h-9 rounded-lg bg-[#87968D] hover:bg-[#697870] text-white text-xs font-semibold inline-flex items-center justify-center gap-1"
              >
                <Plus className="w-3.5 h-3.5" />
                Add Stop
              </button>
            </div>
          </div>

          <datalist id="trip-waypoint-cities">
            {KNOWN_LOCATIONS.map((loc) => (
              <option key={`${loc.city}-${loc.region}`} value={`${loc.city}, ${loc.region}`} />
            ))}
          </datalist>

          {tWaypoints.length > 0 && (
            <ol className="divide-y divide-[#D4CEC2]/70 dark:divide-[#343A35]/70 rounded-lg border border-[#D4CEC2] dark:border-[#343A35] bg-[#FFFFFF] dark:bg-[#1E211F]">
              {tWaypoints.map((wp, idx) => (
                <li
                  key={wp.id}
                  className="flex items-center justify-between gap-2 px-3 py-2 text-xs"
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="w-5 h-5 rounded-full bg-[#C96F43]/15 text-[#C96F43] font-mono font-bold text-[10px] flex items-center justify-center shrink-0">
                      {idx + 1}
                    </span>
                    <div className="min-w-0">
                      <span className="font-semibold text-[#1A1D1A] dark:text-[#F2EFE9] truncate block">
                        {wp.name}
                      </span>
                      <span className="text-[10px] font-mono text-[#555B55] dark:text-[#9FA6A0]">
                        {[
                          wp.date || null,
                          typeof wp.odometer === 'number' ? `${formatNumber(wp.odometer)} km` : null,
                          typeof wp.lat === 'number' && typeof wp.lng === 'number'
                            ? `${wp.lat.toFixed(2)}, ${wp.lng.toFixed(2)}`
                            : 'No GPS coords',
                        ]
                          .filter(Boolean)
                          .join(' · ')}
                      </span>
                    </div>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      disabled={idx === 0}
                      onClick={() => moveWaypoint(idx, -1)}
                      aria-label="Move waypoint up"
                      className="min-h-[36px] min-w-[36px] sm:min-h-[28px] sm:min-w-[28px] flex items-center justify-center rounded hover:bg-[#EBE7DF] dark:hover:bg-[#242825] disabled:opacity-30"
                    >
                      <ChevronUp className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      disabled={idx === tWaypoints.length - 1}
                      onClick={() => moveWaypoint(idx, 1)}
                      aria-label="Move waypoint down"
                      className="min-h-[36px] min-w-[36px] sm:min-h-[28px] sm:min-w-[28px] flex items-center justify-center rounded hover:bg-[#EBE7DF] dark:hover:bg-[#242825] disabled:opacity-30"
                    >
                      <ChevronDown className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => removeWaypoint(wp.id)}
                      aria-label="Remove waypoint"
                      className="min-h-[36px] min-w-[36px] sm:min-h-[28px] sm:min-w-[28px] flex items-center justify-center rounded text-[#555B55] hover:text-[#C96F43]"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </li>
              ))}
            </ol>
          )}
        </div>

        {formError && (
          <div
            role="alert"
            className="rounded-lg border border-[#C96F43] bg-[#C96F43]/10 px-3.5 py-2.5 text-xs font-medium text-[#C96F43]"
          >
            {formError}
          </div>
        )}

        <div className="flex items-center justify-end gap-2 pt-2 border-t border-[#D4CEC2]/70 dark:border-[#343A35]/70">
          <button
            type="button"
            onClick={onClose}
            className="min-h-[44px] sm:min-h-[42px] px-4 rounded-lg border border-[#D4CEC2] dark:border-[#343A35] text-xs font-medium text-[#1A1D1A] dark:text-[#F2EFE9]"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={savingTrip}
            className="min-h-[44px] sm:min-h-[42px] px-5 rounded-lg bg-[#C96F43] hover:bg-[#B05B32] disabled:opacity-60 text-white text-xs font-semibold"
          >
            {savingTrip ? 'Saving…' : editingTrip ? 'Save Trip Changes' : 'Create Trip'}
          </button>
        </div>
      </form>
    </AccessibleModal>
  );
};
