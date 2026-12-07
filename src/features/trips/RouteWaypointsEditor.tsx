import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  ChevronDown,
  ChevronUp,
  Compass,
  Edit3,
  Loader2,
  MapPin,
  Plus,
  Search,
  X,
} from 'lucide-react';
import { KNOWN_LOCATIONS, resolveCityProvinceOffline } from '../../data/locationCatalog';
import { applyWaypointDateTimeEdit, formatNumber } from '../../utils/calculations';
import {
  isValidGeoCoords,
  searchWaypointLocation,
  type GeoCoords,
  type WaypointGeocodeCandidate,
} from '../../utils/geocoding';
import { IsoDateInput } from '../../components/IsoDateInput';
import type { TripWaypoint } from '../../types';

interface RouteWaypointsEditorProps {
  waypoints: TripWaypoint[];
  onChange: (nextWaypoints: TripWaypoint[]) => void | Promise<void>;
  isOnline?: boolean;
  variant?: 'modal' | 'card';
}

interface RowEditDraft {
  name: string;
  date: string;
  time: string;
  odometer: string;
  lat: string;
  lng: string;
}

const NOMINATIM_RATE_LIMIT_MS = 1100;

function hasWaypointCoords(wp: TripWaypoint): boolean {
  return isValidGeoCoords({ lat: wp.lat, lng: wp.lng });
}

function getPreviousResolvedCoords(
  waypoints: TripWaypoint[],
  targetIndex: number
): GeoCoords | undefined {
  for (let i = targetIndex - 1; i >= 0; i -= 1) {
    const wp = waypoints[i];
    if (hasWaypointCoords(wp)) {
      return { lat: wp.lat!, lng: wp.lng! };
    }
  }
  for (let i = targetIndex + 1; i < waypoints.length; i += 1) {
    const wp = waypoints[i];
    if (hasWaypointCoords(wp)) {
      return { lat: wp.lat!, lng: wp.lng! };
    }
  }
  return undefined;
}

export const RouteWaypointsEditor: React.FC<RouteWaypointsEditorProps> = ({
  waypoints,
  onChange,
  isOnline = true,
  variant = 'modal',
}) => {
  const [wpInputName, setWpInputName] = useState('');
  const [wpInputDate, setWpInputDate] = useState('');
  const [wpInputTime, setWpInputTime] = useState('');
  const [wpInputOdo, setWpInputOdo] = useState('');

  // Inline row editing state
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState<RowEditDraft>({
    name: '',
    date: '',
    time: '',
    odometer: '',
    lat: '',
    lng: '',
  });
  const [editError, setEditError] = useState<string | null>(null);

  // Per-row GPS lookup state
  const [lookingUpRowId, setLookingUpRowId] = useState<string | null>(null);
  const [pickerRowId, setPickerRowId] = useState<string | null>(null);
  const [pickerCandidates, setPickerCandidates] = useState<WaypointGeocodeCandidate[]>([]);
  const [rowNoticeById, setRowNoticeById] = useState<Record<string, string>>({});
  const [unresolvedIds, setUnresolvedIds] = useState<Set<string>>(new Set());

  // Confirmation toast banner
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Batch lookup state
  const [batchProgress, setBatchProgress] = useState<{ current: number; total: number } | null>(
    null
  );
  const batchAbortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
      if (batchAbortRef.current) batchAbortRef.current.abort();
    };
  }, []);

  const showToast = (msg: string) => {
    setToastMessage(msg);
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(() => setToastMessage(null), 4500);
  };

  const missingGpsCount = useMemo(
    () => waypoints.filter((w) => !hasWaypointCoords(w)).length,
    [waypoints]
  );

  const datalistId = `trip-waypoint-cities-${variant}`;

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
      time: wpInputTime.trim() || undefined,
      odometer:
        parsedOdo !== undefined && Number.isFinite(parsedOdo) && parsedOdo >= 0
          ? parsedOdo
          : undefined,
    };
    void onChange([...waypoints, nextWp]);
    setWpInputName('');
    setWpInputDate('');
    setWpInputTime('');
    setWpInputOdo('');
  };

  const moveWaypoint = (index: number, delta: -1 | 1) => {
    const target = index + delta;
    if (target < 0 || target >= waypoints.length) return;
    const copy = [...waypoints];
    const [item] = copy.splice(index, 1);
    copy.splice(target, 0, item);
    void onChange(copy);
  };

  const removeWaypoint = (id: string) => {
    if (editingId === id) setEditingId(null);
    if (pickerRowId === id) {
      setPickerRowId(null);
      setPickerCandidates([]);
    }
    void onChange(waypoints.filter((w) => w.id !== id));
  };

  const startInlineEdit = (wp: TripWaypoint) => {
    setEditingId(wp.id);
    setEditDraft({
      name: wp.name,
      date: wp.date || '',
      time: wp.time || '',
      odometer: typeof wp.odometer === 'number' ? String(wp.odometer) : '',
      lat: typeof wp.lat === 'number' && Number.isFinite(wp.lat) ? String(wp.lat) : '',
      lng: typeof wp.lng === 'number' && Number.isFinite(wp.lng) ? String(wp.lng) : '',
    });
    setEditError(null);
    setPickerRowId(null);
    setPickerCandidates([]);
  };

  const cancelInlineEdit = () => {
    setEditingId(null);
    setEditError(null);
    if (pickerRowId === editingId) {
      setPickerRowId(null);
      setPickerCandidates([]);
    }
  };

  const saveInlineEdit = (wpId: string) => {
    const trimmedName = editDraft.name.trim();
    if (!trimmedName) {
      setEditError('Enter a waypoint name.');
      return;
    }

    const parsedOdo = editDraft.odometer.trim() ? Math.round(Number(editDraft.odometer)) : undefined;
    if (parsedOdo !== undefined && (!Number.isFinite(parsedOdo) || parsedOdo < 0)) {
      setEditError('Odometer must be 0 or greater.');
      return;
    }

    const hasLatText = editDraft.lat.trim() !== '';
    const hasLngText = editDraft.lng.trim() !== '';
    let parsedLat: number | undefined;
    let parsedLng: number | undefined;
    if (hasLatText || hasLngText) {
      const latNum = Number(editDraft.lat);
      const lngNum = Number(editDraft.lng);
      if (!isValidGeoCoords({ lat: latNum, lng: lngNum })) {
        setEditError('Enter valid GPS coordinates (Lat -90 to 90, Lng -180 to 180).');
        return;
      }
      parsedLat = Number(latNum.toFixed(6));
      parsedLng = Number(lngNum.toFixed(6));
    }

    const next = waypoints.map((wp) => {
      if (wp.id !== wpId) return wp;
      const withTimestamp = applyWaypointDateTimeEdit(wp, editDraft.date, editDraft.time);
      return {
        ...withTimestamp,
        name: trimmedName.slice(0, 80),
        odometer: parsedOdo,
        lat: parsedLat,
        lng: parsedLng,
      };
    });
    void onChange(next);
    if (parsedLat !== undefined && parsedLng !== undefined) {
      setUnresolvedIds((prev) => {
        const copy = new Set(prev);
        copy.delete(wpId);
        return copy;
      });
    }
    setRowNoticeById((prev) => {
      const copy = { ...prev };
      delete copy[wpId];
      return copy;
    });
    setEditingId(null);
    setEditError(null);
    setPickerRowId(null);
    setPickerCandidates([]);
  };

  const applyCandidateToRow = (
    wpId: string,
    candidate: WaypointGeocodeCandidate,
    preserveName = true
  ) => {
    if (editingId === wpId) {
      setEditDraft((prev) => ({
        ...prev,
        lat: String(candidate.lat),
        lng: String(candidate.lng),
      }));
      setPickerRowId(null);
      setPickerCandidates([]);
      setEditError(null);
      showToast(
        `GPS found for ${editDraft.name || candidate.label} (${candidate.lat.toFixed(2)}, ${candidate.lng.toFixed(2)}) — click Save to apply.`
      );
      return;
    }

    const target = waypoints.find((w) => w.id === wpId);
    const next = waypoints.map((wp) =>
      wp.id === wpId
        ? {
            ...wp,
            name: preserveName ? wp.name : candidate.label,
            lat: candidate.lat,
            lng: candidate.lng,
          }
        : wp
    );
    void onChange(next);
    setPickerRowId(null);
    setPickerCandidates([]);
    setUnresolvedIds((prev) => {
      const copy = new Set(prev);
      copy.delete(wpId);
      return copy;
    });
    setRowNoticeById((prev) => {
      const copy = { ...prev };
      delete copy[wpId];
      return copy;
    });
    showToast(
      `Updated GPS for ${target?.name || candidate.label} (${candidate.lat.toFixed(2)}, ${candidate.lng.toFixed(2)})`
    );
  };

  const handleLookupSingleRow = async (wp: TripWaypoint, index: number, customQuery?: string) => {
    const query = (customQuery ?? wp.name).trim();
    if (!query) return;

    setLookingUpRowId(wp.id);
    setRowNoticeById((prev) => {
      const copy = { ...prev };
      delete copy[wp.id];
      return copy;
    });
    setPickerRowId(null);
    setPickerCandidates([]);

    try {
      const nearCoords = getPreviousResolvedCoords(waypoints, index);
      const candidates = await searchWaypointLocation(query, nearCoords, {
        allowOnline: isOnline,
      });

      if (candidates.length === 0) {
        setUnresolvedIds((prev) => new Set(prev).add(wp.id));
        setRowNoticeById((prev) => ({
          ...prev,
          [wp.id]: isOnline
            ? 'No GPS match found — try adding a province/state or enter lat/lng manually.'
            : 'Offline and not in built-in city catalog — try again when online or enter lat/lng manually.',
        }));
        return;
      }

      const exactMatches = candidates.filter((c) => c.isExact);
      if (exactMatches.length === 1 || candidates.length === 1) {
        const best = exactMatches.length === 1 ? exactMatches[0] : candidates[0];
        applyCandidateToRow(wp.id, best, true);
        return;
      }

      setPickerRowId(wp.id);
      setPickerCandidates(candidates);
    } finally {
      setLookingUpRowId(null);
    }
  };

  const handleBatchLookupMissing = async () => {
    if (batchProgress) return;
    const missingIndices = waypoints
      .map((w, idx) => (!hasWaypointCoords(w) ? idx : -1))
      .filter((idx) => idx >= 0);
    if (missingIndices.length === 0) return;

    const controller = new AbortController();
    batchAbortRef.current = controller;

    let working = [...waypoints];
    let resolvedCount = 0;
    const failedIds = new Set<string>(unresolvedIds);
    let lastNetworkRequestAt = 0;

    setBatchProgress({ current: 0, total: missingIndices.length });

    try {
      for (let step = 0; step < missingIndices.length; step += 1) {
        if (controller.signal.aborted) break;
        const idx = missingIndices[step];
        const wp = working[idx];
        if (!wp) continue;

        setBatchProgress({ current: step + 1, total: missingIndices.length });

        const nearCoords = getPreviousResolvedCoords(working, idx);

        // Enforce >= 1,100 ms spacing between Nominatim requests
        if (lastNetworkRequestAt > 0) {
          const elapsed = Date.now() - lastNetworkRequestAt;
          if (elapsed < NOMINATIM_RATE_LIMIT_MS) {
            await new Promise<void>((resolve) => {
              const timer = setTimeout(resolve, NOMINATIM_RATE_LIMIT_MS - elapsed);
              controller.signal.addEventListener(
                'abort',
                () => {
                  clearTimeout(timer);
                  resolve();
                },
                { once: true }
              );
            });
          }
        }
        if (controller.signal.aborted) break;

        const candidates = await searchWaypointLocation(wp.name, nearCoords, {
          allowOnline: isOnline,
          signal: controller.signal,
        });

        if (candidates.some((c) => c.source === 'nominatim') || (candidates.length === 0 && isOnline)) {
          lastNetworkRequestAt = Date.now();
        }

        if (controller.signal.aborted) break;

        if (candidates.length > 0) {
          const best = candidates[0];
          working = working.map((item, itemIdx) =>
            itemIdx === idx
              ? {
                  ...item,
                  lat: best.lat,
                  lng: best.lng,
                }
              : item
          );
          failedIds.delete(wp.id);
          resolvedCount += 1;
          await onChange(working);
        } else {
          failedIds.add(wp.id);
        }
      }
    } finally {
      setUnresolvedIds(failedIds);
      setBatchProgress(null);
      batchAbortRef.current = null;
      if (!controller.signal.aborted) {
        const remaining = missingIndices.length - resolvedCount;
        if (resolvedCount > 0 && remaining === 0) {
          showToast(
            `Resolved GPS for all ${resolvedCount} waypoint${resolvedCount === 1 ? '' : 's'}.`
          );
        } else if (resolvedCount > 0) {
          showToast(
            `Resolved GPS for ${resolvedCount} of ${missingIndices.length} waypoints (${remaining} unresolved).`
          );
        } else {
          showToast('Could not auto-resolve missing waypoints — edit a stop to refine its name.');
        }
      }
    }
  };

  const handleCancelBatch = () => {
    batchAbortRef.current?.abort();
  };

  const containerClass =
    variant === 'card'
      ? 'rounded-xl bg-[#F7F5F0] dark:bg-[#242825] border border-[#D4CEC2] dark:border-[#343A35] p-4 sm:p-5 space-y-3.5'
      : 'rounded-lg border border-[#D4CEC2] dark:border-[#343A35] bg-[#EBE7DF]/45 dark:bg-[#181A18]/50 p-3.5 space-y-3';

  return (
    <div className={containerClass}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <p className="text-xs sm:text-sm font-semibold text-[#1A1D1A] dark:text-[#F2EFE9] flex items-center gap-1.5">
            <MapPin className="w-3.5 h-3.5 text-[#C96F43]" />
            Route Waypoints ({waypoints.length})
          </p>
          <p className="text-[11px] text-[#555B55] dark:text-[#9FA6A0]">
            Add, edit, or lookup GPS coordinates in order to plot stops on the route maplet.
          </p>
        </div>

        {batchProgress ? (
          <div className="inline-flex items-center gap-2">
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[#C96F43]/15 text-[#C96F43] text-xs font-semibold font-mono tabular-nums">
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
              Looking up {batchProgress.current} of {batchProgress.total}…
            </span>
            <button
              type="button"
              onClick={handleCancelBatch}
              className="min-h-[34px] px-2.5 rounded-lg border border-[#D4CEC2] dark:border-[#343A35] text-xs font-medium text-[#555B55] dark:text-[#9FA6A0] hover:text-[#1A1D1A] dark:hover:text-[#F2EFE9]"
            >
              Stop
            </button>
          </div>
        ) : missingGpsCount > 0 ? (
          <button
            type="button"
            onClick={() => void handleBatchLookupMissing()}
            className="min-h-[36px] sm:min-h-[32px] px-3 rounded-lg bg-[#C96F43]/15 hover:bg-[#C96F43]/25 text-[#C96F43] text-xs font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
          >
            <Compass className="w-3.5 h-3.5" />
            Lookup Missing GPS ({missingGpsCount})
          </button>
        ) : null}
      </div>

      {toastMessage && (
        <div
          role="status"
          className="rounded-lg border border-[#87968D]/50 bg-[#87968D]/15 px-3 py-2 text-xs text-[#1A1D1A] dark:text-[#F2EFE9] flex items-center justify-between gap-2"
        >
          <span className="inline-flex items-center gap-1.5">
            <Check className="w-3.5 h-3.5 text-[#4E5E55] dark:text-[#B5C4BB] shrink-0" />
            {toastMessage}
          </span>
          <button
            type="button"
            onClick={() => setToastMessage(null)}
            aria-label="Dismiss notice"
            className="text-[#555B55] dark:text-[#9FA6A0] hover:text-[#1A1D1A] dark:hover:text-[#F2EFE9]"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Add Waypoint Row */}
      <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
        <div className="sm:col-span-4">
          <input
            type="text"
            list={datalistId}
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
        <div className="sm:col-span-2">
          <IsoDateInput
            compact
            ariaLabel="Waypoint Date"
            value={wpInputDate}
            onChange={setWpInputDate}
            className="w-full h-10 sm:h-9 rounded-lg border border-[#D4CEC2] dark:border-[#343A35] bg-[#FFFFFF] dark:bg-[#1E211F] px-2 text-xs text-[#1A1D1A] dark:text-[#F2EFE9]"
          />
        </div>
        <div className="sm:col-span-2">
          <input
            type="time"
            aria-label="Waypoint Time (optional)"
            title="Optional 24-hour time"
            value={wpInputTime}
            onChange={(e) => setWpInputTime(e.target.value)}
            className="w-full h-10 sm:h-9 rounded-lg border border-[#D4CEC2] dark:border-[#343A35] bg-[#FFFFFF] dark:bg-[#1E211F] px-2 text-xs font-mono tabular-nums text-[#1A1D1A] dark:text-[#F2EFE9]"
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

      <datalist id={datalistId}>
        {KNOWN_LOCATIONS.map((loc) => (
          <option key={`${loc.city}-${loc.region}`} value={`${loc.city}, ${loc.region}`} />
        ))}
      </datalist>

      {/* Ordered Waypoints List */}
      {waypoints.length > 0 && (
        <ol className="divide-y divide-[#D4CEC2]/70 dark:divide-[#343A35]/70 rounded-lg border border-[#D4CEC2] dark:border-[#343A35] bg-[#FFFFFF] dark:bg-[#1E211F]">
          {waypoints.map((wp, idx) => {
            const isEditing = editingId === wp.id;
            const hasCoords = hasWaypointCoords(wp);
            const isLookingUp = lookingUpRowId === wp.id;
            const isUnresolved = !hasCoords && unresolvedIds.has(wp.id);
            const rowNotice = rowNoticeById[wp.id];
            const showPicker = pickerRowId === wp.id && pickerCandidates.length > 0;

            return (
              <li key={wp.id} className="px-3 py-2.5 text-xs space-y-2">
                {isEditing ? (
                  <div className="space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] font-semibold text-[#C96F43]">
                        Editing Stop #{idx + 1}
                      </span>
                      <button
                        type="button"
                        onClick={cancelInlineEdit}
                        className="text-[11px] text-[#555B55] dark:text-[#9FA6A0] hover:underline"
                      >
                        Cancel
                      </button>
                    </div>

                    <div className="flex flex-col sm:flex-row gap-2">
                      <input
                        type="text"
                        list={datalistId}
                        value={editDraft.name}
                        onChange={(e) =>
                          setEditDraft((prev) => ({ ...prev, name: e.target.value }))
                        }
                        placeholder="City or stop name"
                        aria-label="Waypoint name"
                        className="flex-1 h-9 rounded-lg border border-[#D4CEC2] dark:border-[#343A35] bg-[#F7F5F0] dark:bg-[#242825] px-2.5 text-xs text-[#1A1D1A] dark:text-[#F2EFE9]"
                      />
                      <button
                        type="button"
                        disabled={isLookingUp || !editDraft.name.trim()}
                        onClick={() => void handleLookupSingleRow(wp, idx, editDraft.name)}
                        className="h-9 px-3 rounded-lg bg-[#C96F43]/15 hover:bg-[#C96F43]/25 disabled:opacity-50 text-[#C96F43] text-xs font-semibold inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0"
                      >
                        {isLookingUp ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <Search className="w-3.5 h-3.5" />
                        )}
                        Search &amp; Update GPS
                      </button>
                    </div>

                    <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
                      <div>
                        <label className="block text-[10px] text-[#555B55] dark:text-[#9FA6A0] mb-0.5">
                          Date
                        </label>
                        <IsoDateInput
                          compact
                          ariaLabel="Edit waypoint date"
                          value={editDraft.date}
                          onChange={(val) => setEditDraft((prev) => ({ ...prev, date: val }))}
                          className="w-full h-9 rounded-lg border border-[#D4CEC2] dark:border-[#343A35] bg-[#F7F5F0] dark:bg-[#242825] px-2 text-xs text-[#1A1D1A] dark:text-[#F2EFE9]"
                        />
                      </div>
                      <div>
                        <label className="block text-[10px] text-[#555B55] dark:text-[#9FA6A0] mb-0.5">
                          Time (24h)
                        </label>
                        <input
                          type="time"
                          aria-label="Edit waypoint time"
                          value={editDraft.time}
                          onChange={(e) =>
                            setEditDraft((prev) => ({ ...prev, time: e.target.value }))
                          }
                          className="w-full h-9 rounded-lg border border-[#D4CEC2] dark:border-[#343A35] bg-[#F7F5F0] dark:bg-[#242825] px-2 text-xs font-mono tabular-nums text-[#1A1D1A] dark:text-[#F2EFE9]"
                        />
                      </div>
                      <div>
                        <label className="block text-[10px] text-[#555B55] dark:text-[#9FA6A0] mb-0.5">
                          Odometer (km)
                        </label>
                        <input
                          type="number"
                          min="0"
                          placeholder="Optional"
                          value={editDraft.odometer}
                          onChange={(e) =>
                            setEditDraft((prev) => ({ ...prev, odometer: e.target.value }))
                          }
                          className="w-full h-9 rounded-lg border border-[#D4CEC2] dark:border-[#343A35] bg-[#F7F5F0] dark:bg-[#242825] px-2 text-xs font-mono tabular-nums text-[#1A1D1A] dark:text-[#F2EFE9]"
                        />
                      </div>
                      <div>
                        <label className="block text-[10px] text-[#555B55] dark:text-[#9FA6A0] mb-0.5">
                          Latitude
                        </label>
                        <input
                          type="number"
                          step="any"
                          placeholder="e.g. 51.1784"
                          value={editDraft.lat}
                          onChange={(e) =>
                            setEditDraft((prev) => ({ ...prev, lat: e.target.value }))
                          }
                          className="w-full h-9 rounded-lg border border-[#D4CEC2] dark:border-[#343A35] bg-[#F7F5F0] dark:bg-[#242825] px-2 text-xs font-mono tabular-nums text-[#1A1D1A] dark:text-[#F2EFE9]"
                        />
                      </div>
                      <div>
                        <label className="block text-[10px] text-[#555B55] dark:text-[#9FA6A0] mb-0.5">
                          Longitude
                        </label>
                        <input
                          type="number"
                          step="any"
                          placeholder="e.g. -115.5708"
                          value={editDraft.lng}
                          onChange={(e) =>
                            setEditDraft((prev) => ({ ...prev, lng: e.target.value }))
                          }
                          className="w-full h-9 rounded-lg border border-[#D4CEC2] dark:border-[#343A35] bg-[#F7F5F0] dark:bg-[#242825] px-2 text-xs font-mono tabular-nums text-[#1A1D1A] dark:text-[#F2EFE9]"
                        />
                      </div>
                    </div>

                    {editError && (
                      <p className="text-[11px] font-medium text-[#B8432E] dark:text-[#F07E68]">
                        {editError}
                      </p>
                    )}

                    <div className="flex items-center justify-end gap-2">
                      <button
                        type="button"
                        onClick={cancelInlineEdit}
                        className="h-8 px-3 rounded-md border border-[#D4CEC2] dark:border-[#343A35] text-xs font-medium text-[#555B55] dark:text-[#9FA6A0]"
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        onClick={() => saveInlineEdit(wp.id)}
                        className="h-8 px-3 rounded-md bg-[#C96F43] hover:bg-[#B05B32] text-white text-xs font-semibold inline-flex items-center gap-1"
                      >
                        <Check className="w-3.5 h-3.5" />
                        Save Stop
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="w-5 h-5 rounded-full bg-[#C96F43]/15 text-[#C96F43] font-mono font-bold text-[10px] flex items-center justify-center shrink-0">
                        {idx + 1}
                      </span>
                      <div className="min-w-0">
                        <span className="font-semibold text-[#1A1D1A] dark:text-[#F2EFE9] truncate block">
                          {wp.name}
                        </span>
                        <span className="text-[10px] font-mono text-[#555B55] dark:text-[#9FA6A0] flex flex-wrap items-center gap-x-1.5">
                          {wp.date && (
                            <span>
                              {wp.date}
                              {wp.time ? ` ${wp.time}` : ''}
                            </span>
                          )}
                          {!wp.date && wp.time && <span>{wp.time}</span>}
                          {typeof wp.odometer === 'number' && (
                            <span>
                              {wp.date || wp.time ? '· ' : ''}
                              {formatNumber(wp.odometer)} km
                            </span>
                          )}
                          {hasCoords ? (
                            <span>
                              {wp.date || typeof wp.odometer === 'number' ? '· ' : ''}
                              {wp.lat!.toFixed(2)}, {wp.lng!.toFixed(2)}
                            </span>
                          ) : (
                            <span
                              className={`inline-flex items-center gap-1 font-sans font-medium ${
                                isUnresolved
                                  ? 'text-[#B8432E] dark:text-[#F07E68]'
                                  : 'text-[#C96F43]'
                              }`}
                            >
                              {wp.date || typeof wp.odometer === 'number' ? '· ' : ''}
                              <AlertTriangle className="w-3 h-3 shrink-0" />
                              {isUnresolved ? 'Unresolved — edit or lookup GPS' : 'Missing GPS'}
                            </span>
                          )}
                        </span>
                      </div>
                    </div>

                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        disabled={isLookingUp || Boolean(batchProgress)}
                        onClick={() => void handleLookupSingleRow(wp, idx)}
                        title="Lookup GPS coordinates"
                        aria-label={`Lookup GPS for ${wp.name}`}
                        className="min-h-[34px] sm:min-h-[28px] px-2 inline-flex items-center justify-center gap-1 rounded border border-[#D4CEC2] dark:border-[#343A35] hover:border-[#C96F43] text-[11px] font-medium text-[#1A1D1A] dark:text-[#F2EFE9] disabled:opacity-40"
                      >
                        {isLookingUp ? (
                          <Loader2 className="w-3 h-3 animate-spin text-[#C96F43]" />
                        ) : (
                          <Compass className="w-3 h-3 text-[#C96F43]" />
                        )}
                        <span className="hidden sm:inline">Lookup GPS</span>
                      </button>
                      <button
                        type="button"
                        disabled={Boolean(batchProgress)}
                        onClick={() => startInlineEdit(wp)}
                        title="Edit waypoint details or coordinates"
                        aria-label={`Edit ${wp.name}`}
                        className="min-h-[34px] min-w-[34px] sm:min-h-[28px] sm:min-w-[28px] flex items-center justify-center rounded border border-[#D4CEC2] dark:border-[#343A35] text-[#555B55] dark:text-[#9FA6A0] hover:text-[#1A1D1A] dark:hover:text-[#F2EFE9] hover:border-[#87968D] disabled:opacity-40"
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        disabled={idx === 0 || Boolean(batchProgress)}
                        onClick={() => moveWaypoint(idx, -1)}
                        aria-label="Move waypoint up"
                        className="min-h-[34px] min-w-[34px] sm:min-h-[28px] sm:min-w-[28px] flex items-center justify-center rounded hover:bg-[#EBE7DF] dark:hover:bg-[#242825] disabled:opacity-30"
                      >
                        <ChevronUp className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        disabled={idx === waypoints.length - 1 || Boolean(batchProgress)}
                        onClick={() => moveWaypoint(idx, 1)}
                        aria-label="Move waypoint down"
                        className="min-h-[34px] min-w-[34px] sm:min-h-[28px] sm:min-w-[28px] flex items-center justify-center rounded hover:bg-[#EBE7DF] dark:hover:bg-[#242825] disabled:opacity-30"
                      >
                        <ChevronDown className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        disabled={Boolean(batchProgress)}
                        onClick={() => removeWaypoint(wp.id)}
                        aria-label="Remove waypoint"
                        className="min-h-[34px] min-w-[34px] sm:min-h-[28px] sm:min-w-[28px] flex items-center justify-center rounded text-[#555B55] hover:text-[#C96F43] disabled:opacity-30"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                )}

                {rowNotice && (
                  <p className="text-[11px] text-[#C96F43] font-medium pl-7">{rowNotice}</p>
                )}

                {showPicker && (
                  <div className="ml-0 sm:ml-7 rounded-lg border border-[#C96F43]/40 bg-[#F7F5F0] dark:bg-[#242825] p-2.5 space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] font-semibold text-[#1A1D1A] dark:text-[#F2EFE9]">
                        Select GPS match for &ldquo;{isEditing ? editDraft.name : wp.name}&rdquo;
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          setPickerRowId(null);
                          setPickerCandidates([]);
                        }}
                        className="text-[11px] text-[#555B55] dark:text-[#9FA6A0] hover:underline"
                      >
                        Dismiss
                      </button>
                    </div>
                    <div className="divide-y divide-[#D4CEC2]/60 dark:divide-[#343A35]/60">
                      {pickerCandidates.map((cand, cIdx) => (
                        <button
                          key={`${cand.label}-${cand.lat}-${cand.lng}-${cIdx}`}
                          type="button"
                          onClick={() => applyCandidateToRow(wp.id, cand, true)}
                          className="w-full py-1.5 px-2 text-left rounded hover:bg-[#EBE7DF] dark:hover:bg-[#1E211F] flex items-center justify-between gap-2 transition-colors"
                        >
                          <span className="font-medium text-[#1A1D1A] dark:text-[#F2EFE9] truncate">
                            {cand.label}
                          </span>
                          <span className="font-mono text-[10px] text-[#555B55] dark:text-[#9FA6A0] shrink-0">
                            {cand.lat.toFixed(2)}, {cand.lng.toFixed(2)} ·{' '}
                            {cand.source === 'catalog' ? 'Catalog' : 'OSM'}
                          </span>
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </li>
            );
          })}
        </ol>
      )}
    </div>
  );
};
