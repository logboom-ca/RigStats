import React, { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, CalendarRange, Layers, Mountain, Route, X } from 'lucide-react';
import type { Expense, Trip, TripDraft, Vehicle } from '../../types';
import {
  BULK_MILEAGE_ESTIMATE_REF,
  formatBulkPeriodLabel,
  formatNumber,
  previewTrailerBulkWindow,
} from '../../utils/calculations';
import { IsoDateInput } from '../../components/IsoDateInput';
import { AccessibleModal } from '../../components/ui/AccessibleModal';

export type HistoricalMileageMode = 'bulk' | 'single';

interface HistoricalTrailerMileageModalProps {
  isOpen: boolean;
  trailer: Vehicle;
  motorizedVehicles: Vehicle[];
  trips: Trip[];
  expenses: Expense[];
  onClose: () => void;
  onSaveTrip: (draft: TripDraft) => Promise<void>;
}

const inputClass =
  'w-full h-11 rounded-lg border border-[#D4CEC2] dark:border-[#343A35] bg-[#FFFFFF] dark:bg-[#1E211F] px-3 text-base sm:text-sm text-[#1A1D1A] dark:text-[#F2EFE9] placeholder:text-[#555B55]/60 dark:placeholder:text-[#9FA6A0]/50 focus:outline-none focus:border-[#C96F43] focus:ring-2 focus:ring-[#C96F43]/20 transition-colors';

export const HistoricalTrailerMileageModal: React.FC<HistoricalTrailerMileageModalProps> = ({
  isOpen,
  trailer,
  motorizedVehicles,
  trips,
  expenses,
  onClose,
  onSaveTrip,
}) => {
  const currentYear = new Date().getFullYear();

  const quickYears = useMemo(() => {
    const startYear = Math.max(
      2015,
      Math.min(
        2018,
        trailer.year && trailer.year >= 1995 && trailer.year <= currentYear
          ? trailer.year
          : 2018
      )
    );
    const years: number[] = [];
    for (let y = startYear; y <= currentYear; y += 1) {
      years.push(y);
    }
    return years;
  }, [trailer.year, currentYear]);

  const defaultBulkYear = useMemo(() => {
    // Pick the earliest year in quickYears that doesn't already have a bulk estimate, else currentYear - 1
    const existingBulkYears = new Set<number>();
    for (const t of trips) {
      if (t.deletedAt || t.trailerId !== trailer.id) continue;
      if (!t.externalRef?.startsWith(BULK_MILEAGE_ESTIMATE_REF)) continue;
      const m = /^(\d{4})-01-01$/.exec(t.startDate || '');
      const e = /^(\d{4})-12-31$/.exec(t.endDate || '');
      if (m && e && m[1] === e[1]) existingBulkYears.add(Number(m[1]));
    }
    const candidate = quickYears.find((y) => y < currentYear && !existingBulkYears.has(y));
    return candidate ?? Math.max(quickYears[0] ?? 2018, currentYear - 1);
  }, [quickYears, currentYear, trips, trailer.id]);

  const [mode, setMode] = useState<HistoricalMileageMode>('bulk');
  const [label, setLabel] = useState('');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [distanceInput, setDistanceInput] = useState('');
  const [towVehicleId, setTowVehicleId] = useState('');
  const [isOffRoad, setIsOffRoad] = useState(false);
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    setMode('bulk');
    setLabel(`${defaultBulkYear} Annual Estimate`);
    setStartDate(`${defaultBulkYear}-01-01`);
    setEndDate(`${defaultBulkYear}-12-31`);
    setDistanceInput('');
    setTowVehicleId(motorizedVehicles[0]?.id || '');
    setIsOffRoad(false);
    setNotes('');
    setFormError(null);
  }, [isOpen, defaultBulkYear, motorizedVehicles]);

  const handleModeChange = (nextMode: HistoricalMileageMode) => {
    if (nextMode === mode) return;
    setMode(nextMode);
    setFormError(null);
    if (nextMode === 'bulk') {
      const yr =
        /^(\d{4})-/.exec(startDate)?.[1] ? Number(/^(\d{4})-/.exec(startDate)![1]) : defaultBulkYear;
      setStartDate(`${yr}-01-01`);
      setEndDate(`${yr}-12-31`);
      if (!label.trim() || !/estimate/i.test(label)) {
        setLabel(`${yr} Annual Estimate`);
      }
    } else {
      if (/^\d{4}\s+Annual Estimate$/i.test(label.trim())) {
        setLabel('');
      }
      if (/^\d{4}-01-01$/.test(startDate) && /^\d{4}-12-31$/.test(endDate)) {
        setEndDate('');
      }
    }
  };

  const handlePickYear = (year: number) => {
    setStartDate(`${year}-01-01`);
    setEndDate(`${year}-12-31`);
    setLabel(`${year} Annual Estimate`);
    setFormError(null);
  };

  const selectedQuickYear = useMemo(() => {
    const startMatch = /^(\d{4})-01-01$/.exec(startDate);
    const endMatch = /^(\d{4})-12-31$/.exec(endDate);
    if (startMatch && endMatch && startMatch[1] === endMatch[1]) {
      return Number(startMatch[1]);
    }
    return null;
  }, [startDate, endDate]);

  const parsedDistanceKm = useMemo(() => {
    const raw = parseFloat(distanceInput);
    return Number.isFinite(raw) && raw > 0 ? Math.round(raw) : 0;
  }, [distanceInput]);

  const bulkPreview = useMemo(() => {
    if (mode !== 'bulk' || !startDate) {
      return { loggedInWindowKm: 0, loggedLegCount: 0, overlappingBulkTrips: [] as Trip[] };
    }
    return previewTrailerBulkWindow(
      trailer,
      startDate,
      endDate || startDate,
      trips,
      expenses,
      motorizedVehicles
    );
  }, [mode, trailer, startDate, endDate, trips, expenses, motorizedVehicles]);

  const previewNetAddedKm = Math.max(0, parsedDistanceKm - bulkPreview.loggedInWindowKm);
  const previewPeriodLabel = formatBulkPeriodLabel(startDate, endDate || startDate);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    const trimmedLabel = label.trim();
    if (!trimmedLabel) {
      setFormError(
        mode === 'bulk' ? 'Enter a label for this period estimate.' : 'Enter a trip label.'
      );
      return;
    }

    if (!startDate) {
      setFormError('Select a start date.');
      return;
    }

    const effectiveEndDate = mode === 'bulk' ? endDate.trim() || startDate : endDate.trim();
    if (effectiveEndDate && effectiveEndDate < startDate) {
      setFormError('End date cannot be earlier than start date.');
      return;
    }

    const parsedKm = parseFloat(distanceInput);
    if (!Number.isFinite(parsedKm) || parsedKm <= 0) {
      setFormError('Enter an estimated distance greater than 0 km.');
      return;
    }
    if (parsedKm > 1_000_000) {
      setFormError('Estimated distance must be 1,000,000 km or less.');
      return;
    }

    // D1 trips.vehicle_id is NOT NULL REFERENCES vehicles(id)
    const resolvedVehicleId =
      (mode === 'single' && towVehicleId) || motorizedVehicles[0]?.id || trailer.id;

    const draft: TripDraft = {
      vehicleId: resolvedVehicleId,
      trailerId: trailer.id,
      name: trimmedLabel.slice(0, 80),
      category: 'towing',
      status: 'completed',
      startDate,
      ...(effectiveEndDate ? { endDate: effectiveEndDate } : {}),
      distanceKm: Math.round(parsedKm),
      towing: true,
      isOffRoad,
      ...(mode === 'bulk' ? { externalRef: BULK_MILEAGE_ESTIMATE_REF } : {}),
      notes: notes.trim().slice(0, 500),
    };

    setSaving(true);
    try {
      await onSaveTrip(draft);
      onClose();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Could not save historical mileage.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <AccessibleModal
      open={isOpen}
      onClose={onClose}
      labelledBy="historical-mileage-modal-title"
      panelClassName="w-full max-w-xl max-h-[92vh] flex flex-col rounded-xl bg-[#F7F5F0] dark:bg-[#242825] border border-[#D4CEC2] dark:border-[#343A35] shadow-xl overflow-hidden"
    >
      <div className="px-5 py-4 border-b border-[#D4CEC2] dark:border-[#343A35] flex items-center justify-between gap-2 shrink-0">
        <div className="min-w-0">
          <h2
            id="historical-mileage-modal-title"
            className="text-base font-semibold text-[#1A1D1A] dark:text-[#F2EFE9] truncate"
          >
            Add Historical Mileage · {trailer.name}
          </h2>
          <p className="text-xs text-[#555B55] dark:text-[#9FA6A0]">
            Backfill pre-RigStats trailer mileage without double-counting logged trips.
          </p>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close historical mileage modal"
          className="min-h-[44px] min-w-[44px] sm:min-h-[36px] sm:min-w-[36px] flex items-center justify-center rounded-lg text-[#555B55] dark:text-[#9FA6A0] hover:bg-[#EBE7DF] dark:hover:bg-[#181A18]"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <form onSubmit={handleSubmit} className="p-4 sm:p-5 overflow-y-auto space-y-4">
        {/* Mode Toggle */}
        <div
          role="tablist"
          aria-label="Historical mileage entry mode"
          className="grid grid-cols-2 gap-1 p-1 rounded-lg bg-[#E3DED4] dark:bg-[#1E211F]"
        >
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'bulk'}
            onClick={() => handleModeChange('bulk')}
            className={`min-h-[40px] px-3 rounded-md text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors ${
              mode === 'bulk'
                ? 'bg-[#F7F5F0] dark:bg-[#242825] text-[#1A1D1A] dark:text-[#F2EFE9] shadow-xs'
                : 'text-[#555B55] dark:text-[#9FA6A0] hover:text-[#1A1D1A] dark:hover:text-[#F2EFE9]'
            }`}
          >
            <Layers className="w-3.5 h-3.5 text-[#C96F43] shrink-0" />
            <span>Bulk / Annual Period</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'single'}
            onClick={() => handleModeChange('single')}
            className={`min-h-[40px] px-3 rounded-md text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors ${
              mode === 'single'
                ? 'bg-[#F7F5F0] dark:bg-[#242825] text-[#1A1D1A] dark:text-[#F2EFE9] shadow-xs'
                : 'text-[#555B55] dark:text-[#9FA6A0] hover:text-[#1A1D1A] dark:hover:text-[#F2EFE9]'
            }`}
          >
            <Route className="w-3.5 h-3.5 text-[#C96F43] shrink-0" />
            <span>Single Trip Estimate</span>
          </button>
        </div>

        {/* Quick Year Picker (Bulk Mode) */}
        {mode === 'bulk' && (
          <div className="space-y-1.5">
            <span className="block text-xs font-medium text-[#555B55] dark:text-[#9FA6A0]">
              Quick Year Picker
            </span>
            <div className="flex flex-wrap gap-1.5">
              {quickYears.map((yr) => {
                const isSelected = selectedQuickYear === yr;
                return (
                  <button
                    key={yr}
                    type="button"
                    onClick={() => handlePickYear(yr)}
                    className={`min-h-[34px] px-2.5 rounded-md border font-mono text-xs font-semibold tabular-nums transition-colors ${
                      isSelected
                        ? 'border-[#C96F43] bg-[#C96F43] text-white'
                        : 'border-[#D4CEC2] dark:border-[#343A35] bg-[#FFFFFF] dark:bg-[#1E211F] text-[#1A1D1A] dark:text-[#F2EFE9] hover:border-[#C96F43]/70'
                    }`}
                  >
                    {yr}
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* Label & Distance */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label
              htmlFor="hist-label"
              className="block text-xs font-medium text-[#555B55] dark:text-[#9FA6A0] mb-1"
            >
              {mode === 'bulk' ? 'Period Label' : 'Trip Label'}
            </label>
            <input
              id="hist-label"
              type="text"
              required
              maxLength={80}
              placeholder={
                mode === 'bulk' ? 'e.g. 2018 Annual Estimate' : 'e.g. Banff & Kootenays Loop'
              }
              value={label}
              onChange={(e) => setLabel(e.target.value)}
              className={inputClass}
            />
          </div>

          <div>
            <label
              htmlFor="hist-distance"
              className="block text-xs font-medium text-[#555B55] dark:text-[#9FA6A0] mb-1"
            >
              {mode === 'bulk'
                ? 'Estimated Total Distance for Period (km)'
                : 'Estimated Distance (km)'}
            </label>
            <input
              id="hist-distance"
              type="number"
              inputMode="numeric"
              required
              min="1"
              max="1000000"
              step="1"
              placeholder={mode === 'bulk' ? 'e.g. 15000' : 'e.g. 1250'}
              value={distanceInput}
              onChange={(e) => setDistanceInput(e.target.value)}
              className={`${inputClass} font-mono tabular-nums`}
            />
          </div>
        </div>

        {/* Date Window */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label
              htmlFor="hist-start-date"
              className="block text-xs font-medium text-[#555B55] dark:text-[#9FA6A0] mb-1"
            >
              Start Date
            </label>
            <IsoDateInput
              id="hist-start-date"
              required
              ariaLabel="Start Date (yyyy-mm-dd)"
              value={startDate}
              onChange={setStartDate}
              className={inputClass}
            />
          </div>

          <div>
            <label
              htmlFor="hist-end-date"
              className="block text-xs font-medium text-[#555B55] dark:text-[#9FA6A0] mb-1"
            >
              {mode === 'bulk' ? 'End Date' : 'End Date (Optional)'}
            </label>
            <IsoDateInput
              id="hist-end-date"
              required={mode === 'bulk'}
              ariaLabel="End Date (yyyy-mm-dd)"
              min={startDate}
              value={endDate}
              onChange={setEndDate}
              className={inputClass}
            />
          </div>
        </div>

        {/* Live Deduction Preview (Bulk Mode) */}
        {mode === 'bulk' && startDate && (
          <div className="rounded-lg border border-[#D4CEC2] dark:border-[#343A35] bg-[#EBE7DF]/55 dark:bg-[#181A18]/65 p-3 space-y-2">
            <div className="flex items-start gap-2 text-xs">
              <CalendarRange className="w-4 h-4 text-[#C96F43] shrink-0 mt-0.5" />
              <div className="space-y-1 min-w-0">
                <p className="font-semibold text-[#1A1D1A] dark:text-[#F2EFE9]">
                  Live Deduction Preview ({previewPeriodLabel})
                </p>
                <p className="font-mono tabular-nums text-[11px] text-[#555B55] dark:text-[#9FA6A0]">
                  <strong className="text-[#1A1D1A] dark:text-[#F2EFE9]">
                    {formatNumber(bulkPreview.loggedInWindowKm)} km
                  </strong>{' '}
                  already logged in this window
                  {bulkPreview.loggedLegCount > 0
                    ? ` (${bulkPreview.loggedLegCount} ${
                        bulkPreview.loggedLegCount === 1 ? 'leg' : 'legs'
                      })`
                    : ''}{' '}
                  → Net added to lifetime total:{' '}
                  <strong className="text-[#C96F43]">
                    {parsedDistanceKm > 0 ? `${formatNumber(previewNetAddedKm)} km` : '—'}
                  </strong>
                </p>
                {parsedDistanceKm > 0 && previewNetAddedKm === 0 && (
                  <p className="text-[11px] text-[#4E5E55] dark:text-[#B5C4BB]">
                    Logged trips and towing fuel already cover this estimate — it will be saved as
                    +0 km for your audit trail.
                  </p>
                )}
              </div>
            </div>

            {bulkPreview.overlappingBulkTrips.length > 0 && (
              <div className="flex items-start gap-2 rounded-md border border-[#C96F43]/45 bg-[#C96F43]/10 px-2.5 py-2 text-[11px] text-[#9A4D28] dark:text-[#F2A781]">
                <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                <span>
                  Overlaps existing bulk estimate
                  {bulkPreview.overlappingBulkTrips.length === 1 ? '' : 's'}:{' '}
                  <strong>
                    {bulkPreview.overlappingBulkTrips.map((t) => t.name).join(', ')}
                  </strong>
                  . Detailed trips are deducted once across overlapping windows; verify your date
                  range to avoid double-estimating.
                </span>
              </div>
            )}
          </div>
        )}

        {/* Optional Tow Vehicle (Single Trip Mode) */}
        {mode === 'single' && motorizedVehicles.length > 0 && (
          <div>
            <label
              htmlFor="hist-tow-vehicle"
              className="block text-xs font-medium text-[#555B55] dark:text-[#9FA6A0] mb-1"
            >
              Tow Vehicle (Optional)
            </label>
            <select
              id="hist-tow-vehicle"
              value={towVehicleId}
              onChange={(e) => setTowVehicleId(e.target.value)}
              className={inputClass}
            >
              {motorizedVehicles.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.name}
                </option>
              ))}
            </select>
          </div>
        )}

        {/* Off-Road Toggle & Notes */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <label className="min-h-[44px] flex items-center gap-2.5 rounded-lg border border-[#D4CEC2] dark:border-[#343A35] bg-[#FFFFFF] dark:bg-[#1E211F] px-3 py-2.5 text-xs font-medium text-[#1A1D1A] dark:text-[#F2EFE9] cursor-pointer">
            <input
              type="checkbox"
              checked={isOffRoad}
              onChange={(e) => setIsOffRoad(e.target.checked)}
              className="w-4 h-4 rounded accent-[#C96F43]"
            />
            <Mountain className="w-3.5 h-3.5 text-[#87968D] shrink-0" />
            <span>Off-Road / Gravel</span>
          </label>

          <div>
            <label htmlFor="hist-notes" className="sr-only">
              Notes (Optional)
            </label>
            <input
              id="hist-notes"
              type="text"
              maxLength={500}
              placeholder="Optional notes (e.g. estimated from service records)…"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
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

        <div className="flex items-center justify-end gap-2 pt-2 border-t border-[#D4CEC2]/70 dark:border-[#343A35]/70">
          <button
            type="button"
            onClick={onClose}
            className="min-h-[44px] sm:min-h-[40px] px-4 rounded-lg border border-[#D4CEC2] dark:border-[#343A35] text-xs font-medium text-[#1A1D1A] dark:text-[#F2EFE9]"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={saving}
            className="min-h-[44px] sm:min-h-[40px] px-5 rounded-lg bg-[#C96F43] hover:bg-[#B05B32] disabled:opacity-60 text-white text-xs font-semibold transition-colors"
          >
            {saving
              ? 'Saving…'
              : mode === 'bulk'
              ? 'Save Bulk Period Estimate'
              : 'Save Historical Trip'}
          </button>
        </div>
      </form>
    </AccessibleModal>
  );
};
