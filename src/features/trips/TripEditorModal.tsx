import React, { useEffect, useMemo, useState } from 'react';
import { Mountain, Truck, X } from 'lucide-react';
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
import { getLatestOdometer, isBulkMileageEstimateTrip } from '../../utils/calculations';
import { getLocalDateString } from '../../utils/telemetry';
import { IsoDateInput } from '../../components/IsoDateInput';
import { AccessibleModal } from '../../components/ui/AccessibleModal';
import { RouteWaypointsEditor } from './RouteWaypointsEditor';

import { parseTripWaypoints as parseSharedTripWaypoints } from '../../domain/shared';

export const TRIP_CATEGORIES: TripCategory[] = ['road_trip', 'business', 'towing', 'personal'];

export function parseTripWaypoints(raw?: string): TripWaypoint[] {
  return parseSharedTripWaypoints(raw).filter((w) => Boolean(w.name.trim()));
}

interface TripEditorModalProps {
  isOpen: boolean;
  editingTrip: Trip | null;
  initialDraft?: Partial<TripDraft> | null;
  pendingLinkStopCount?: number;
  activeVehicleId: string | null;
  motorizedVehicles: Vehicle[];
  trailers: Vehicle[];
  expenses: Expense[];
  isOnline?: boolean;
  onClose: () => void;
  onSaveTrip: (draft: TripDraft, editingTripId: string | null) => Promise<void>;
}

const inputClass =
  'w-full h-11 rounded-lg border border-[#D4CEC2] dark:border-[#343A35] bg-[#FFFFFF] dark:bg-[#1E211F] px-3 text-base sm:text-sm text-[#1A1D1A] dark:text-[#F2EFE9] placeholder:text-[#555B55]/60 dark:placeholder:text-[#9FA6A0]/50 focus:outline-none focus:border-[#C96F43] focus:ring-2 focus:ring-[#C96F43]/20 transition-colors';

export const TripEditorModal: React.FC<TripEditorModalProps> = ({
  isOpen,
  editingTrip,
  initialDraft = null,
  pendingLinkStopCount = 0,
  activeVehicleId,
  motorizedVehicles,
  trailers,
  expenses,
  isOnline = true,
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
  const [tDistanceKm, setTDistanceKm] = useState<string>('');
  const [tTowing, setTTowing] = useState(false);
  const [tTrailerId, setTTrailerId] = useState('');
  const [tIsOffRoad, setTIsOffRoad] = useState(false);
  const [tWaypoints, setTWaypoints] = useState<TripWaypoint[]>([]);
  const [tNotes, setTNotes] = useState<string>('');
  const [savingTrip, setSavingTrip] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const isEditingBulkEstimate = isBulkMileageEstimateTrip(editingTrip || initialDraft);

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
      setTDistanceKm(editingTrip.distanceKm !== undefined ? String(editingTrip.distanceKm) : '');
      setTTowing(Boolean(editingTrip.towing || editingTrip.trailerId || editingTrip.category === 'towing'));
      setTTrailerId(editingTrip.trailerId || '');
      setTIsOffRoad(Boolean(editingTrip.isOffRoad));
      setTWaypoints(parseTripWaypoints(editingTrip.waypointsJson));
      setTNotes(editingTrip.notes || '');
    } else if (initialDraft) {
      setTName(initialDraft.name || '');
      setTVehicleId(initialDraft.vehicleId || activeVehicleId || motorizedVehicles[0]?.id || '');
      setTCategory(initialDraft.category || (initialDraft.towing ? 'towing' : 'road_trip'));
      setTStatus(initialDraft.status || 'completed');
      setTStartDate(initialDraft.startDate || getLocalDateString());
      setTEndDate(initialDraft.endDate || '');
      setTStartOdo(
        initialDraft.startOdometer !== undefined ? String(initialDraft.startOdometer) : ''
      );
      setTEndOdo(initialDraft.endOdometer !== undefined ? String(initialDraft.endOdometer) : '');
      setTDistanceKm(
        initialDraft.distanceKm !== undefined ? String(initialDraft.distanceKm) : ''
      );
      setTTowing(Boolean(initialDraft.towing || initialDraft.trailerId || initialDraft.category === 'towing'));
      setTTrailerId(initialDraft.trailerId || '');
      setTIsOffRoad(Boolean(initialDraft.isOffRoad));
      setTWaypoints(parseTripWaypoints(initialDraft.waypointsJson));
      setTNotes(initialDraft.notes || '');
    } else {
      setTName('');
      setTVehicleId(activeVehicleId || motorizedVehicles[0]?.id || '');
      setTCategory('road_trip');
      setTStatus('active');
      setTStartDate(getLocalDateString());
      setTEndDate('');
      setTStartOdo('');
      setTEndOdo('');
      setTDistanceKm('');
      setTTowing(false);
      setTTrailerId('');
      setTIsOffRoad(false);
      setTWaypoints([]);
      setTNotes('');
    }
    setFormError(null);
  }, [isOpen, editingTrip, initialDraft, activeVehicleId, motorizedVehicles]);

  const latestVehicleOdo = useMemo(() => {
    const vehId = tVehicleId || activeVehicleId || motorizedVehicles[0]?.id || '';
    const veh = motorizedVehicles.find((v) => v.id === vehId);
    return getLatestOdometer(expenses, vehId, veh?.initialOdometer || 0);
  }, [tVehicleId, activeVehicleId, motorizedVehicles, expenses]);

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
    const parsedDistanceKm = tDistanceKm.trim() ? parseFloat(tDistanceKm) : undefined;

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
    if (
      parsedDistanceKm !== undefined &&
      (!Number.isFinite(parsedDistanceKm) || parsedDistanceKm < 0 || parsedDistanceKm > 1_000_000)
    ) {
      setFormError('Enter a valid estimated distance in km (0 – 1,000,000).');
      return;
    }

    const effectiveTowing = tTowing || Boolean(tTrailerId) || tCategory === 'towing';
    const preservedExternalRef = editingTrip?.externalRef ?? initialDraft?.externalRef;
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
      distanceKm: parsedDistanceKm !== undefined ? Math.round(parsedDistanceKm) : undefined,
      towing: effectiveTowing,
      isOffRoad: tIsOffRoad,
      waypointsJson: tWaypoints.length > 0 ? JSON.stringify(tWaypoints) : undefined,
      ...(preservedExternalRef ? { externalRef: preservedExternalRef } : {}),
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
            {pendingLinkStopCount > 0 && !editingTrip
              ? `Saving will create this trip and automatically link ${pendingLinkStopCount} detected fuel stop${
                  pendingLinkStopCount === 1 ? '' : 's'
                }.`
              : 'Active trips auto-attach to new fuel & operating entries for that vehicle.'}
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

          <div>
            <label
              htmlFor="trip-distance-km"
              className="block text-xs font-medium text-[#555B55] dark:text-[#9FA6A0] mb-1"
            >
              {isEditingBulkEstimate
                ? 'Estimated Period Distance (km)'
                : 'Estimated / Manual Distance (km)'}
            </label>
            <input
              id="trip-distance-km"
              type="number"
              inputMode="numeric"
              min="0"
              max="1000000"
              step="1"
              placeholder="Optional manual km"
              value={tDistanceKm}
              onChange={(e) => setTDistanceKm(e.target.value)}
              className={`${inputClass} font-mono tabular-nums`}
            />
          </div>

          <div className="sm:col-span-2 lg:col-span-2">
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
        <RouteWaypointsEditor
          waypoints={tWaypoints}
          onChange={setTWaypoints}
          isOnline={isOnline}
          variant="modal"
        />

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
