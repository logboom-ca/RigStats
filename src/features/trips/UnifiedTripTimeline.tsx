import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  CalendarRange,
  Check,
  ChevronDown,
  ChevronUp,
  Compass,
  Edit3,
  Fuel,
  GripVertical,
  Loader2,
  MapPin,
  Plus,
  Route,
  Search,
  Truck,
  Unlink,
  X,
} from 'lucide-react';
import {
  KNOWN_LOCATIONS,
  formatLocationLabel,
  isRawCoordinateLabel,
  resolveCityProvinceOffline,
  resolveCoordinatesOffline,
  resolveCoordinatesToPlace,
  searchLocationCatalog,
  type KnownLocation,
} from '../../data/locationCatalog';
import {
  applyWaypointDateTimeEdit,
  formatCurrency,
  formatDriveDuration,
  formatNumber,
  formatPricePerLitre,
  reorderWaypointInTimeline,
  type UnifiedTripTimelineEntry,
} from '../../utils/calculations';
import {
  isValidGeoCoords,
  searchWaypointLocation,
  type GeoCoords,
  type WaypointGeocodeCandidate,
} from '../../utils/geocoding';
import { formatCoordinates } from '../../utils/telemetry';
import { IsoDateInput } from '../../components/IsoDateInput';
import type { Expense, ExpenseDraft, TripSummaryStats, TripWaypoint } from '../../types';

export interface TimelineLegBadgeInfo {
  fromLabel: string;
  straightKm: number;
  roadKm?: number;
  roadMinutes?: number;
}

interface UnifiedTripTimelineProps {
  timeline: UnifiedTripTimelineEntry[];
  waypoints: TripWaypoint[];
  stats: TripSummaryStats;
  isOnline: boolean;
  selectedStopId: string | null;
  selectionOrigin: 'map' | 'timeline' | null;
  legInfoByStopId: Map<string, TimelineLegBadgeInfo>;
  onSelectStop: (stopId: string) => void;
  onUpdateWaypoints: (nextWaypoints: TripWaypoint[]) => Promise<void> | void;
  onOpenAssignPanel: () => void;
  onEditExpense: (expense: Expense) => void;
  onSaveExpenseLocation: (expenseId: string, draft: ExpenseDraft) => Promise<void>;
  onUnassignExpense: (expenseId: string) => Promise<void>;
}

interface WaypointEditDraft {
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
    if (hasWaypointCoords(wp)) return { lat: wp.lat!, lng: wp.lng! };
  }
  for (let i = targetIndex + 1; i < waypoints.length; i += 1) {
    const wp = waypoints[i];
    if (hasWaypointCoords(wp)) return { lat: wp.lat!, lng: wp.lng! };
  }
  return undefined;
}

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

export const UnifiedTripTimeline: React.FC<UnifiedTripTimelineProps> = ({
  timeline,
  waypoints,
  stats,
  isOnline,
  selectedStopId,
  selectionOrigin,
  legInfoByStopId,
  onSelectStop,
  onUpdateWaypoints,
  onOpenAssignPanel,
  onEditExpense,
  onSaveExpenseLocation,
  onUnassignExpense,
}) => {
  // Add waypoint bar state
  const [wpInputName, setWpInputName] = useState('');
  const [wpInputDate, setWpInputDate] = useState('');
  const [wpInputTime, setWpInputTime] = useState('');
  const [wpInputOdo, setWpInputOdo] = useState('');

  // Inline waypoint editor state
  const [editingWpId, setEditingWpId] = useState<string | null>(null);
  const [wpEditDraft, setWpEditDraft] = useState<WaypointEditDraft>({
    name: '',
    date: '',
    time: '',
    odometer: '',
    lat: '',
    lng: '',
  });
  const [wpEditError, setWpEditError] = useState<string | null>(null);

  // Waypoint GPS lookup state
  const [lookingUpWpId, setLookingUpWpId] = useState<string | null>(null);
  const [pickerWpId, setPickerWpId] = useState<string | null>(null);
  const [pickerCandidates, setPickerCandidates] = useState<WaypointGeocodeCandidate[]>([]);
  const [rowNoticeByWpId, setRowNoticeByWpId] = useState<Record<string, string>>({});
  const [unresolvedWpIds, setUnresolvedWpIds] = useState<Set<string>>(new Set());

  // Batch lookup state
  const [batchProgress, setBatchProgress] = useState<{ current: number; total: number } | null>(
    null
  );
  const batchAbortRef = useRef<AbortController | null>(null);

  // Fuel stop inline location editor state
  const [editingFuelLocId, setEditingFuelLocId] = useState<string | null>(null);
  const [locSearchQuery, setLocSearchQuery] = useState('');
  const [locPlaceName, setLocPlaceName] = useState('');
  const [locLat, setLocLat] = useState('');
  const [locLng, setLocLng] = useState('');
  const [locSaving, setLocSaving] = useState(false);
  const [locLookingUp, setLocLookingUp] = useState(false);
  const [locStatusMsg, setLocStatusMsg] = useState<string | null>(null);
  const [locErrorMsg, setLocErrorMsg] = useState<string | null>(null);

  // HTML5 drag-and-drop state (waypoints only)
  const [draggingWpId, setDraggingWpId] = useState<string | null>(null);
  const [dropInsertIndex, setDropInsertIndex] = useState<number | null>(null);

  // Toast status banner
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Row element refs for map → timeline scroll-into-view
  const rowRefs = useRef<Map<string, HTMLLIElement>>(new Map());

  useEffect(() => {
    return () => {
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
      if (batchAbortRef.current) batchAbortRef.current.abort();
    };
  }, []);

  // Scroll highlighted row gently into view when selected from the map
  useEffect(() => {
    if (!selectedStopId || selectionOrigin !== 'map') return;
    const el = rowRefs.current.get(selectedStopId);
    if (el && typeof el.scrollIntoView === 'function') {
      el.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
  }, [selectedStopId, selectionOrigin]);

  const showToast = (msg: string) => {
    setToastMessage(msg);
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(() => setToastMessage(null), 4500);
  };

  const missingGpsCount = useMemo(
    () => waypoints.filter((w) => !hasWaypointCoords(w)).length,
    [waypoints]
  );

  const fuelCount = useMemo(
    () => timeline.filter((entry) => entry.kind === 'fuel').length,
    [timeline]
  );

  const locCatalogSuggestions = useMemo(() => {
    if (!editingFuelLocId) return [];
    const q = locSearchQuery.trim();
    if (q.length < 2) return [];
    return searchLocationCatalog(q, '', 6);
  }, [editingFuelLocId, locSearchQuery]);

  // --- Waypoint Add / Edit / Lookup / Reorder Handlers ---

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
    void onUpdateWaypoints([...waypoints, nextWp]);
    setWpInputName('');
    setWpInputDate('');
    setWpInputTime('');
    setWpInputOdo('');
  };

  const handleMoveWaypointInTimeline = (wpId: string, targetInsertIndex: number) => {
    const updated = reorderWaypointInTimeline(timeline, waypoints, wpId, targetInsertIndex);
    if (updated !== waypoints) {
      void onUpdateWaypoints(updated);
    }
  };

  const removeWaypoint = (wpId: string) => {
    if (editingWpId === wpId) setEditingWpId(null);
    if (pickerWpId === wpId) {
      setPickerWpId(null);
      setPickerCandidates([]);
    }
    void onUpdateWaypoints(waypoints.filter((w) => w.id !== wpId));
  };

  const startWaypointInlineEdit = (wp: TripWaypoint) => {
    setEditingFuelLocId(null);
    setEditingWpId(wp.id);
    setWpEditDraft({
      name: wp.name,
      date: wp.date || '',
      time: wp.time || '',
      odometer: typeof wp.odometer === 'number' ? String(wp.odometer) : '',
      lat: typeof wp.lat === 'number' && Number.isFinite(wp.lat) ? String(wp.lat) : '',
      lng: typeof wp.lng === 'number' && Number.isFinite(wp.lng) ? String(wp.lng) : '',
    });
    setWpEditError(null);
    setPickerWpId(null);
    setPickerCandidates([]);
  };

  const cancelWaypointInlineEdit = () => {
    setEditingWpId(null);
    setWpEditError(null);
    if (pickerWpId === editingWpId) {
      setPickerWpId(null);
      setPickerCandidates([]);
    }
  };

  const saveWaypointInlineEdit = (wpId: string) => {
    const trimmedName = wpEditDraft.name.trim();
    if (!trimmedName) {
      setWpEditError('Enter a waypoint name.');
      return;
    }

    const parsedOdo = wpEditDraft.odometer.trim() ? Math.round(Number(wpEditDraft.odometer)) : undefined;
    if (parsedOdo !== undefined && (!Number.isFinite(parsedOdo) || parsedOdo < 0)) {
      setWpEditError('Odometer must be 0 or greater.');
      return;
    }

    const hasLatText = wpEditDraft.lat.trim() !== '';
    const hasLngText = wpEditDraft.lng.trim() !== '';
    let parsedLat: number | undefined;
    let parsedLng: number | undefined;
    if (hasLatText || hasLngText) {
      const latNum = Number(wpEditDraft.lat);
      const lngNum = Number(wpEditDraft.lng);
      if (!isValidGeoCoords({ lat: latNum, lng: lngNum })) {
        setWpEditError('Enter valid GPS coordinates (Lat -90 to 90, Lng -180 to 180).');
        return;
      }
      parsedLat = Number(latNum.toFixed(6));
      parsedLng = Number(lngNum.toFixed(6));
    }

    const next = waypoints.map((wp) => {
      if (wp.id !== wpId) return wp;
      const withTimestamp = applyWaypointDateTimeEdit(wp, wpEditDraft.date, wpEditDraft.time);
      return {
        ...withTimestamp,
        name: trimmedName.slice(0, 80),
        odometer: parsedOdo,
        lat: parsedLat,
        lng: parsedLng,
      };
    });

    void onUpdateWaypoints(next);
    if (parsedLat !== undefined && parsedLng !== undefined) {
      setUnresolvedWpIds((prev) => {
        const copy = new Set(prev);
        copy.delete(wpId);
        return copy;
      });
    }
    setRowNoticeByWpId((prev) => {
      const copy = { ...prev };
      delete copy[wpId];
      return copy;
    });
    setEditingWpId(null);
    setWpEditError(null);
    setPickerWpId(null);
    setPickerCandidates([]);
  };

  const applyCandidateToWaypoint = (wpId: string, candidate: WaypointGeocodeCandidate) => {
    if (editingWpId === wpId) {
      setWpEditDraft((prev) => ({
        ...prev,
        lat: String(candidate.lat),
        lng: String(candidate.lng),
      }));
      setPickerWpId(null);
      setPickerCandidates([]);
      setWpEditError(null);
      showToast(
        `GPS found for ${wpEditDraft.name || candidate.label} (${candidate.lat.toFixed(2)}, ${candidate.lng.toFixed(2)}) — click Save to apply.`
      );
      return;
    }

    const target = waypoints.find((w) => w.id === wpId);
    const next = waypoints.map((wp) =>
      wp.id === wpId
        ? {
            ...wp,
            lat: candidate.lat,
            lng: candidate.lng,
          }
        : wp
    );
    void onUpdateWaypoints(next);
    setPickerWpId(null);
    setPickerCandidates([]);
    setUnresolvedWpIds((prev) => {
      const copy = new Set(prev);
      copy.delete(wpId);
      return copy;
    });
    setRowNoticeByWpId((prev) => {
      const copy = { ...prev };
      delete copy[wpId];
      return copy;
    });
    showToast(
      `Updated GPS for ${target?.name || candidate.label} (${candidate.lat.toFixed(2)}, ${candidate.lng.toFixed(2)})`
    );
  };

  const handleLookupSingleWaypoint = async (wp: TripWaypoint, customQuery?: string) => {
    const query = (customQuery ?? wp.name).trim();
    if (!query) return;

    const wpIdx = waypoints.findIndex((w) => w.id === wp.id);
    setLookingUpWpId(wp.id);
    setRowNoticeByWpId((prev) => {
      const copy = { ...prev };
      delete copy[wp.id];
      return copy;
    });
    setPickerWpId(null);
    setPickerCandidates([]);

    try {
      const nearCoords = getPreviousResolvedCoords(waypoints, wpIdx >= 0 ? wpIdx : 0);
      const candidates = await searchWaypointLocation(query, nearCoords, {
        allowOnline: isOnline,
      });

      if (candidates.length === 0) {
        setUnresolvedWpIds((prev) => new Set(prev).add(wp.id));
        setRowNoticeByWpId((prev) => ({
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
        applyCandidateToWaypoint(wp.id, best);
        return;
      }

      setPickerWpId(wp.id);
      setPickerCandidates(candidates);
    } finally {
      setLookingUpWpId(null);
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
    const failedIds = new Set<string>(unresolvedWpIds);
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
            itemIdx === idx ? { ...item, lat: best.lat, lng: best.lng } : item
          );
          failedIds.delete(wp.id);
          resolvedCount += 1;
          await onUpdateWaypoints(working);
        } else {
          failedIds.add(wp.id);
        }
      }
    } finally {
      setUnresolvedWpIds(failedIds);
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

  // --- Fuel Stop Inline Location Editor Handlers ---

  const openFuelLocationEditor = (exp: Expense) => {
    setEditingWpId(null);
    if (editingFuelLocId === exp.id) {
      setEditingFuelLocId(null);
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
    setEditingFuelLocId(exp.id);
    setLocSearchQuery('');
    setLocPlaceName(initialLabel);
    setLocLat(exp.latitude !== undefined ? String(exp.latitude) : '');
    setLocLng(exp.longitude !== undefined ? String(exp.longitude) : '');
    setLocStatusMsg(null);
    setLocErrorMsg(null);
  };

  const closeFuelLocationEditor = () => {
    setEditingFuelLocId(null);
    setLocSearchQuery('');
    setLocStatusMsg(null);
    setLocErrorMsg(null);
  };

  const applyCatalogLocationToFuelStop = (loc: KnownLocation) => {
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

  const handleRelookupFuelLocation = async (exp: Expense) => {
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

  const handleSaveFuelLocation = async (exp: Expense) => {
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
      closeFuelLocationEditor();
    } catch (err) {
      setLocErrorMsg(err instanceof Error ? err.message : 'Could not update stop location.');
    } finally {
      setLocSaving(false);
    }
  };

  // --- HTML5 Drag-and-Drop Handlers (Waypoints Only) ---

  const handleRowDragStart = (e: React.DragEvent<HTMLLIElement>, wpId: string) => {
    setDraggingWpId(wpId);
    e.dataTransfer.effectAllowed = 'move';
    try {
      e.dataTransfer.setData('text/plain', wpId);
    } catch {
      // ignore restricted dataTransfer environments
    }
  };

  const handleRowDragOver = (e: React.DragEvent<HTMLLIElement>, rowIndex: number) => {
    if (!draggingWpId) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    const rect = e.currentTarget.getBoundingClientRect();
    const isTopHalf = e.clientY < rect.top + rect.height / 2;
    const targetGap = isTopHalf ? rowIndex : rowIndex + 1;
    if (dropInsertIndex !== targetGap) {
      setDropInsertIndex(targetGap);
    }
  };

  const handleRowDrop = (e: React.DragEvent<HTMLLIElement>, rowIndex: number) => {
    if (!draggingWpId) return;
    e.preventDefault();
    const rect = e.currentTarget.getBoundingClientRect();
    const isTopHalf = e.clientY < rect.top + rect.height / 2;
    const targetGap = dropInsertIndex ?? (isTopHalf ? rowIndex : rowIndex + 1);
    const draggedId = draggingWpId;
    setDraggingWpId(null);
    setDropInsertIndex(null);
    handleMoveWaypointInTimeline(draggedId, targetGap);
  };

  const handleRowDragEnd = () => {
    setDraggingWpId(null);
    setDropInsertIndex(null);
  };

  const renderDropIndicator = () => (
    <div
      aria-hidden="true"
      className="relative h-0.5 bg-[#C96F43] mx-3 my-0.5 rounded-full pointer-events-none"
    >
      <span className="absolute -left-1 -top-[3px] w-2 h-2 rounded-full bg-[#C96F43]" />
      <span className="absolute -right-1 -top-[3px] w-2 h-2 rounded-full bg-[#C96F43]" />
    </div>
  );

  const renderFuelLocationEditor = (exp: Expense) => {
    const canRelookup =
      (locLat.trim() !== '' &&
        locLng.trim() !== '' &&
        Number.isFinite(parseFloat(locLat)) &&
        Number.isFinite(parseFloat(locLng))) ||
      (exp.latitude !== undefined && exp.longitude !== undefined);

    return (
      <div
        onClick={(e) => e.stopPropagation()}
        className="mt-2.5 rounded-lg border border-[#C96F43]/45 bg-[#EBE7DF]/75 dark:bg-[#181A18]/85 p-3.5 space-y-3 text-xs"
      >
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 font-semibold text-[#1A1D1A] dark:text-[#F2EFE9]">
            <MapPin className="w-3.5 h-3.5 text-[#C96F43]" />
            <span>Edit Stop Location</span>
          </div>
          <button
            type="button"
            onClick={closeFuelLocationEditor}
            aria-label="Close stop location editor"
            className="min-h-[32px] min-w-[32px] flex items-center justify-center rounded text-[#555B55] dark:text-[#9FA6A0] hover:text-[#1A1D1A] dark:hover:text-[#F2EFE9]"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>

        <div className="space-y-1.5">
          <label className="block text-[11px] font-medium text-[#555B55] dark:text-[#9FA6A0]">
            Search Location Catalog (auto-fills place name &amp; GPS)
          </label>
          <input
            type="text"
            placeholder="Search e.g. Eagle Plains, Inuvik, Whitehorse, Banff…"
            value={locSearchQuery}
            onChange={(e) => setLocSearchQuery(e.target.value)}
            className="w-full h-9 rounded-lg border border-[#D4CEC2] dark:border-[#343A35] bg-[#FFFFFF] dark:bg-[#1E211F] px-3 text-xs text-[#1A1D1A] dark:text-[#F2EFE9]"
          />
          {locCatalogSuggestions.length > 0 && (
            <div className="flex flex-wrap gap-1.5 pt-0.5">
              {locCatalogSuggestions.map((loc) => {
                const label = formatLocationLabel(loc.city, loc.region);
                return (
                  <button
                    key={`${loc.city}-${loc.region}`}
                    type="button"
                    onClick={() => applyCatalogLocationToFuelStop(loc)}
                    className="px-2.5 py-1 rounded-md border border-[#D4CEC2] dark:border-[#343A35] bg-[#F7F5F0] dark:bg-[#242825] hover:border-[#C96F43] text-[11px] font-medium text-[#1A1D1A] dark:text-[#F2EFE9] transition-colors"
                  >
                    {label}
                  </button>
                );
              })}
            </div>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5">
          <div className="sm:col-span-6">
            <label className="block text-[11px] font-medium text-[#555B55] dark:text-[#9FA6A0] mb-1">
              Place Name / Stop Label
            </label>
            <input
              type="text"
              maxLength={120}
              placeholder="e.g. Eagle Plains, YT"
              value={locPlaceName}
              onChange={(e) => setLocPlaceName(e.target.value)}
              className="w-full h-9 rounded-lg border border-[#D4CEC2] dark:border-[#343A35] bg-[#FFFFFF] dark:bg-[#1E211F] px-3 text-xs text-[#1A1D1A] dark:text-[#F2EFE9]"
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
              className="w-full h-9 rounded-lg border border-[#D4CEC2] dark:border-[#343A35] bg-[#FFFFFF] dark:bg-[#1E211F] px-2.5 text-xs font-mono tabular-nums text-[#1A1D1A] dark:text-[#F2EFE9]"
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
              className="w-full h-9 rounded-lg border border-[#D4CEC2] dark:border-[#343A35] bg-[#FFFFFF] dark:bg-[#1E211F] px-2.5 text-xs font-mono tabular-nums text-[#1A1D1A] dark:text-[#F2EFE9]"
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
              onClick={() => void handleRelookupFuelLocation(exp)}
              className="min-h-[36px] inline-flex items-center gap-1.5 px-3 rounded-lg border border-[#C96F43]/60 bg-[#C96F43]/10 hover:bg-[#C96F43]/20 disabled:opacity-50 text-[#C96F43] text-xs font-semibold"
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
                className="min-h-[36px] px-2.5 rounded-lg text-[11px] font-medium text-[#555B55] dark:text-[#9FA6A0] hover:text-[#C96F43]"
              >
                Clear GPS
              </button>
            )}
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={closeFuelLocationEditor}
              className="min-h-[36px] px-3 rounded-lg border border-[#D4CEC2] dark:border-[#343A35] text-xs font-medium text-[#1A1D1A] dark:text-[#F2EFE9]"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={locSaving || locLookingUp}
              onClick={() => void handleSaveFuelLocation(exp)}
              className="min-h-[36px] px-3.5 rounded-lg bg-[#C96F43] hover:bg-[#B05B32] disabled:opacity-50 text-white text-xs font-semibold"
            >
              {locSaving ? 'Saving…' : 'Save Location'}
            </button>
          </div>
        </div>
      </div>
    );
  };

  let waypointVisualSeq = 0;

  return (
    <section
      aria-label="Unified Trip Timeline"
      className="rounded-xl bg-[#F7F5F0] dark:bg-[#242825] border border-[#D4CEC2] dark:border-[#343A35] overflow-hidden"
    >
      {/* Header */}
      <div className="px-4 sm:px-5 py-3.5 border-b border-[#D4CEC2] dark:border-[#343A35] flex flex-wrap items-start justify-between gap-2.5">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-sm font-semibold text-[#1A1D1A] dark:text-[#F2EFE9] flex items-center gap-1.5">
              <Route className="w-4 h-4 text-[#C96F43]" />
              Unified Trip Timeline ({timeline.length})
            </h2>
            <span className="text-[11px] font-mono tabular-nums text-[#555B55] dark:text-[#9FA6A0]">
              {waypoints.length} waypoint{waypoints.length === 1 ? '' : 's'} · {fuelCount} fuel stop
              {fuelCount === 1 ? '' : 's'}
            </span>
          </div>
          <p className="text-xs text-[#555B55] dark:text-[#9FA6A0] mt-0.5">
            Drag waypoints or use Move Up / Down to sort around fixed fuel stops. Click any stop to
            focus its map pin.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {batchProgress ? (
            <div className="inline-flex items-center gap-2">
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[#C96F43]/15 text-[#C96F43] text-xs font-semibold font-mono tabular-nums">
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                Looking up {batchProgress.current} of {batchProgress.total}…
              </span>
              <button
                type="button"
                onClick={() => batchAbortRef.current?.abort()}
                className="min-h-[34px] px-2.5 rounded-lg border border-[#D4CEC2] dark:border-[#343A35] text-xs font-medium text-[#555B55] dark:text-[#9FA6A0]"
              >
                Stop
              </button>
            </div>
          ) : missingGpsCount > 0 ? (
            <button
              type="button"
              onClick={() => void handleBatchLookupMissing()}
              className="min-h-[34px] px-3 rounded-lg bg-[#C96F43]/15 hover:bg-[#C96F43]/25 text-[#C96F43] text-xs font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
            >
              <Compass className="w-3.5 h-3.5" />
              Lookup Missing GPS ({missingGpsCount})
            </button>
          ) : null}

          <button
            type="button"
            onClick={onOpenAssignPanel}
            className="min-h-[34px] px-2.5 rounded-lg border border-[#D4CEC2] dark:border-[#343A35] bg-[#FFFFFF] dark:bg-[#1E211F] hover:border-[#C96F43] text-xs font-semibold text-[#C96F43] inline-flex items-center gap-1.5 whitespace-nowrap"
          >
            <CalendarRange className="w-3.5 h-3.5" />
            Assign Records
          </button>
        </div>
      </div>

      {/* Add Waypoint Quick Bar */}
      <div className="px-4 sm:px-5 py-3 bg-[#EBE7DF]/45 dark:bg-[#181A18]/40 border-b border-[#D4CEC2]/80 dark:border-[#343A35]/80 space-y-2.5">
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

        <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
          <div className="sm:col-span-4">
            <input
              type="text"
              list="unified-timeline-waypoint-cities"
              placeholder="Add waypoint (e.g. Banff, AB or campground)"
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
              className="w-full h-10 sm:h-9 rounded-lg bg-[#C96F43] hover:bg-[#B05B32] text-white text-xs font-semibold inline-flex items-center justify-center gap-1 transition-colors"
            >
              <Plus className="w-3.5 h-3.5" />
              Add Stop
            </button>
          </div>
        </div>

        <datalist id="unified-timeline-waypoint-cities">
          {KNOWN_LOCATIONS.map((loc) => (
            <option key={`${loc.city}-${loc.region}`} value={`${loc.city}, ${loc.region}`} />
          ))}
        </datalist>
      </div>

      {/* Spliced Timeline List */}
      {timeline.length === 0 ? (
        <div className="p-8 text-center space-y-3">
          <p className="text-sm font-medium text-[#1A1D1A] dark:text-[#F2EFE9]">
            No waypoints or fuel stops in this trip yet.
          </p>
          <p className="text-xs text-[#555B55] dark:text-[#9FA6A0] max-w-md mx-auto">
            Add a departure/destination waypoint above, or assign existing fuel records from your
            ledger by date range.
          </p>
          <button
            type="button"
            onClick={onOpenAssignPanel}
            className="min-h-[40px] inline-flex items-center gap-1.5 px-4 rounded-lg bg-[#C96F43] hover:bg-[#B05B32] text-white text-xs font-semibold"
          >
            <CalendarRange className="w-3.5 h-3.5" />
            Assign Existing Records by Date Range
          </button>
        </div>
      ) : (
        <ol className="divide-y divide-[#D4CEC2]/70 dark:divide-[#343A35]/70 bg-[#FFFFFF] dark:bg-[#1E211F]">
          {timeline.map((entry, rowIndex) => {
            const isSelected = selectedStopId === entry.id;
            const legInfo = legInfoByStopId.get(entry.id);
            const showTopDropLine = dropInsertIndex === rowIndex && draggingWpId !== null;
            const showBottomDropLine =
              rowIndex === timeline.length - 1 &&
              dropInsertIndex === timeline.length &&
              draggingWpId !== null;

            if (entry.kind === 'waypoint' && entry.waypoint) {
              const wp = entry.waypoint;
              waypointVisualSeq += 1;
              const currentWpSeq = waypointVisualSeq;
              const isEditing = editingWpId === wp.id;
              const hasCoords = hasWaypointCoords(wp);
              const isLookingUp = lookingUpWpId === wp.id;
              const isUnresolved = !hasCoords && unresolvedWpIds.has(wp.id);
              const rowNotice = rowNoticeByWpId[wp.id];
              const showPicker = pickerWpId === wp.id && pickerCandidates.length > 0;
              const isBeingDragged = draggingWpId === wp.id;

              return (
                <React.Fragment key={entry.id}>
                  {showTopDropLine && renderDropIndicator()}
                  <li
                    ref={(node) => {
                      if (node) rowRefs.current.set(entry.id, node);
                      else rowRefs.current.delete(entry.id);
                    }}
                    draggable={!isEditing && !batchProgress}
                    onDragStart={(e) => handleRowDragStart(e, wp.id)}
                    onDragOver={(e) => handleRowDragOver(e, rowIndex)}
                    onDrop={(e) => handleRowDrop(e, rowIndex)}
                    onDragEnd={handleRowDragEnd}
                    onClick={() => {
                      if (!isEditing) onSelectStop(entry.id);
                    }}
                    className={`px-3 sm:px-4 py-3 text-xs transition-colors ${
                      isBeingDragged ? 'opacity-45 bg-[#EBE7DF]/50 dark:bg-[#242825]/60' : ''
                    } ${
                      isSelected
                        ? 'bg-[#C96F43]/10 dark:bg-[#C96F43]/15 ring-1 ring-inset ring-[#C96F43]/60'
                        : 'hover:bg-[#EBE7DF]/45 dark:hover:bg-[#242825]/60'
                    } ${!isEditing ? 'cursor-pointer' : ''}`}
                  >
                    {isEditing ? (
                      <div onClick={(e) => e.stopPropagation()} className="space-y-2.5">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[11px] font-semibold text-[#C96F43]">
                            Editing Waypoint #{currentWpSeq}
                          </span>
                          <button
                            type="button"
                            onClick={cancelWaypointInlineEdit}
                            className="text-[11px] text-[#555B55] dark:text-[#9FA6A0] hover:underline"
                          >
                            Cancel
                          </button>
                        </div>

                        <div className="flex flex-col sm:flex-row gap-2">
                          <input
                            type="text"
                            list="unified-timeline-waypoint-cities"
                            value={wpEditDraft.name}
                            onChange={(e) =>
                              setWpEditDraft((prev) => ({ ...prev, name: e.target.value }))
                            }
                            placeholder="City or stop name"
                            aria-label="Waypoint name"
                            className="flex-1 h-9 rounded-lg border border-[#D4CEC2] dark:border-[#343A35] bg-[#F7F5F0] dark:bg-[#242825] px-2.5 text-xs text-[#1A1D1A] dark:text-[#F2EFE9]"
                          />
                          <button
                            type="button"
                            disabled={isLookingUp || !wpEditDraft.name.trim()}
                            onClick={() => void handleLookupSingleWaypoint(wp, wpEditDraft.name)}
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
                              value={wpEditDraft.date}
                              onChange={(val) =>
                                setWpEditDraft((prev) => ({ ...prev, date: val }))
                              }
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
                              value={wpEditDraft.time}
                              onChange={(e) =>
                                setWpEditDraft((prev) => ({ ...prev, time: e.target.value }))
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
                              value={wpEditDraft.odometer}
                              onChange={(e) =>
                                setWpEditDraft((prev) => ({ ...prev, odometer: e.target.value }))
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
                              value={wpEditDraft.lat}
                              onChange={(e) =>
                                setWpEditDraft((prev) => ({ ...prev, lat: e.target.value }))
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
                              value={wpEditDraft.lng}
                              onChange={(e) =>
                                setWpEditDraft((prev) => ({ ...prev, lng: e.target.value }))
                              }
                              className="w-full h-9 rounded-lg border border-[#D4CEC2] dark:border-[#343A35] bg-[#F7F5F0] dark:bg-[#242825] px-2 text-xs font-mono tabular-nums text-[#1A1D1A] dark:text-[#F2EFE9]"
                            />
                          </div>
                        </div>

                        {wpEditError && (
                          <p className="text-[11px] font-medium text-[#B8432E] dark:text-[#F07E68]">
                            {wpEditError}
                          </p>
                        )}

                        <div className="flex items-center justify-end gap-2">
                          <button
                            type="button"
                            onClick={cancelWaypointInlineEdit}
                            className="h-8 px-3 rounded-md border border-[#D4CEC2] dark:border-[#343A35] text-xs font-medium text-[#555B55] dark:text-[#9FA6A0]"
                          >
                            Cancel
                          </button>
                          <button
                            type="button"
                            onClick={() => saveWaypointInlineEdit(wp.id)}
                            className="h-8 px-3 rounded-md bg-[#C96F43] hover:bg-[#B05B32] text-white text-xs font-semibold inline-flex items-center gap-1"
                          >
                            <Check className="w-3.5 h-3.5" />
                            Save Stop
                          </button>
                        </div>
                      </div>
                    ) : (
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                        <div className="flex items-start gap-2 min-w-0">
                          <span
                            title="Drag to reorder waypoint"
                            aria-hidden="true"
                            className="mt-0.5 text-[#87968D] hover:text-[#C96F43] cursor-grab active:cursor-grabbing shrink-0"
                          >
                            <GripVertical className="w-4 h-4" />
                          </span>

                          <span className="mt-0.5 w-5 h-5 rounded-full bg-[#C96F43] text-white font-mono font-bold text-[10px] flex items-center justify-center shrink-0">
                            {currentWpSeq}
                          </span>

                          <div className="min-w-0 space-y-0.5">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="px-1.5 py-0.5 rounded bg-[#C96F43]/15 text-[#C96F43] text-[10px] font-semibold uppercase tracking-wide shrink-0">
                                Waypoint
                              </span>
                              <span className="font-semibold text-[#1A1D1A] dark:text-[#F2EFE9] truncate">
                                {wp.name}
                              </span>
                              {legInfo && (
                                <span
                                  title={`Leg from ${legInfo.fromLabel}`}
                                  className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded font-mono text-[10px] tabular-nums shrink-0 ${
                                    legInfo.roadKm !== undefined
                                      ? 'bg-[#C96F43]/15 text-[#C96F43] font-semibold'
                                      : 'bg-[#EBE7DF] dark:bg-[#242825] text-[#555B55] dark:text-[#9FA6A0]'
                                  }`}
                                >
                                  {legInfo.roadKm !== undefined ? (
                                    <>
                                      +{formatNumber(legInfo.roadKm, 0)} km
                                      {legInfo.roadMinutes !== undefined
                                        ? ` · ${formatDriveDuration(legInfo.roadMinutes)}`
                                        : ''}
                                    </>
                                  ) : (
                                    <>~{formatNumber(legInfo.straightKm, 0)} km</>
                                  )}
                                </span>
                              )}
                            </div>

                            <div className="text-[11px] font-mono tabular-nums text-[#555B55] dark:text-[#9FA6A0] flex flex-wrap items-center gap-x-2 gap-y-0.5">
                              {(wp.date || wp.time) && (
                                <span>
                                  {wp.date || ''}
                                  {wp.date && wp.time ? ' ' : ''}
                                  {wp.time || ''}
                                </span>
                              )}
                              {typeof wp.odometer === 'number' && (
                                <span>{formatNumber(wp.odometer)} km</span>
                              )}
                              {hasCoords ? (
                                <span>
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
                                  <AlertTriangle className="w-3 h-3 shrink-0" />
                                  {isUnresolved ? 'Unresolved — edit or lookup GPS' : 'Missing GPS'}
                                </span>
                              )}
                            </div>
                          </div>
                        </div>

                        <div
                          onClick={(e) => e.stopPropagation()}
                          className="flex items-center justify-end gap-1 shrink-0 pl-6 sm:pl-0"
                        >
                          <button
                            type="button"
                            disabled={isLookingUp || Boolean(batchProgress)}
                            onClick={() => void handleLookupSingleWaypoint(wp)}
                            title="Lookup GPS coordinates"
                            aria-label={`Lookup GPS for ${wp.name}`}
                            className="min-h-[34px] sm:min-h-[28px] px-2 inline-flex items-center justify-center gap-1 rounded border border-[#D4CEC2] dark:border-[#343A35] hover:border-[#C96F43] text-[11px] font-medium text-[#1A1D1A] dark:text-[#F2EFE9] disabled:opacity-40"
                          >
                            {isLookingUp ? (
                              <Loader2 className="w-3 h-3 animate-spin text-[#C96F43]" />
                            ) : (
                              <Compass className="w-3 h-3 text-[#C96F43]" />
                            )}
                            <span className="hidden md:inline">GPS</span>
                          </button>
                          <button
                            type="button"
                            disabled={Boolean(batchProgress)}
                            onClick={() => startWaypointInlineEdit(wp)}
                            title="Edit waypoint details, time, or coordinates"
                            aria-label={`Edit ${wp.name}`}
                            className="min-h-[34px] min-w-[34px] sm:min-h-[28px] sm:min-w-[28px] flex items-center justify-center rounded border border-[#D4CEC2] dark:border-[#343A35] text-[#555B55] dark:text-[#9FA6A0] hover:text-[#1A1D1A] dark:hover:text-[#F2EFE9] hover:border-[#87968D] disabled:opacity-40"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            disabled={rowIndex === 0 || Boolean(batchProgress)}
                            onClick={() => handleMoveWaypointInTimeline(wp.id, rowIndex - 1)}
                            title="Move waypoint up in timeline"
                            aria-label={`Move ${wp.name} up`}
                            className="min-h-[34px] min-w-[34px] sm:min-h-[28px] sm:min-w-[28px] flex items-center justify-center rounded hover:bg-[#EBE7DF] dark:hover:bg-[#242825] text-[#555B55] dark:text-[#9FA6A0] disabled:opacity-30"
                          >
                            <ChevronUp className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            disabled={rowIndex === timeline.length - 1 || Boolean(batchProgress)}
                            onClick={() => handleMoveWaypointInTimeline(wp.id, rowIndex + 2)}
                            title="Move waypoint down in timeline"
                            aria-label={`Move ${wp.name} down`}
                            className="min-h-[34px] min-w-[34px] sm:min-h-[28px] sm:min-w-[28px] flex items-center justify-center rounded hover:bg-[#EBE7DF] dark:hover:bg-[#242825] text-[#555B55] dark:text-[#9FA6A0] disabled:opacity-30"
                          >
                            <ChevronDown className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            disabled={Boolean(batchProgress)}
                            onClick={() => removeWaypoint(wp.id)}
                            title="Remove waypoint"
                            aria-label={`Remove ${wp.name}`}
                            className="min-h-[34px] min-w-[34px] sm:min-h-[28px] sm:min-w-[28px] flex items-center justify-center rounded text-[#555B55] hover:text-[#C96F43] disabled:opacity-30"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    )}

                    {rowNotice && (
                      <p className="text-[11px] text-[#C96F43] font-medium pl-11 mt-1">
                        {rowNotice}
                      </p>
                    )}

                    {showPicker && (
                      <div
                        onClick={(e) => e.stopPropagation()}
                        className="mt-2 ml-0 sm:ml-11 rounded-lg border border-[#C96F43]/40 bg-[#F7F5F0] dark:bg-[#242825] p-2.5 space-y-1.5"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[11px] font-semibold text-[#1A1D1A] dark:text-[#F2EFE9]">
                            Select GPS match for &ldquo;{isEditing ? wpEditDraft.name : wp.name}
                            &rdquo;
                          </span>
                          <button
                            type="button"
                            onClick={() => {
                              setPickerWpId(null);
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
                              onClick={() => applyCandidateToWaypoint(wp.id, cand)}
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
                  {showBottomDropLine && renderDropIndicator()}
                </React.Fragment>
              );
            }

            // Locked Fuel Stop Row
            if (entry.kind === 'fuel' && entry.expense) {
              const exp = entry.expense;
              const pt = stats.economyByExpenseId[exp.id];
              const resolvedPlace =
                exp.latitude !== undefined && exp.longitude !== undefined
                  ? resolveCoordinatesOffline(exp.latitude, exp.longitude)
                  : null;
              const isEditingLoc = editingFuelLocId === exp.id;
              const displayLabel =
                exp.brand && exp.vendor && exp.brand.toLowerCase() !== exp.vendor.toLowerCase()
                  ? `${exp.brand} — ${exp.vendor}`
                  : exp.vendor || resolvedPlace?.label || exp.brand || 'Fuel Stop';

              return (
                <React.Fragment key={entry.id}>
                  {showTopDropLine && renderDropIndicator()}
                  <li
                    ref={(node) => {
                      if (node) rowRefs.current.set(entry.id, node);
                      else rowRefs.current.delete(entry.id);
                    }}
                    draggable={false}
                    onDragOver={(e) => handleRowDragOver(e, rowIndex)}
                    onDrop={(e) => handleRowDrop(e, rowIndex)}
                    onClick={() => onSelectStop(entry.id)}
                    className={`px-3 sm:px-4 py-3 text-xs cursor-pointer transition-colors ${
                      isSelected
                        ? 'bg-[#87968D]/15 dark:bg-[#87968D]/20 ring-1 ring-inset ring-[#87968D]/70'
                        : 'hover:bg-[#EBE7DF]/45 dark:hover:bg-[#242825]/60'
                    }`}
                  >
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                      <div className="flex items-start gap-2 min-w-0">
                        {/* Spacer aligning with waypoint drag grip (fuel stops are fixed chronological anchors) */}
                        <span className="w-4 shrink-0" aria-hidden="true" />

                        <span className="mt-0.5 w-5 h-5 rounded-full bg-[#87968D]/20 text-[#4E5E55] dark:text-[#B5C4BB] flex items-center justify-center shrink-0">
                          <Fuel className="w-3 h-3" />
                        </span>

                        <div className="min-w-0 space-y-0.5">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="px-1.5 py-0.5 rounded bg-[#87968D]/20 text-[#4E5E55] dark:text-[#B5C4BB] text-[10px] font-semibold uppercase tracking-wide shrink-0">
                              Fuel
                            </span>
                            {exp.towing && (
                              <Truck
                                className="w-3.5 h-3.5 text-[#C96F43] shrink-0"
                                aria-label="Towing"
                              />
                            )}
                            <span className="font-semibold text-[#1A1D1A] dark:text-[#F2EFE9] truncate">
                              {displayLabel}
                            </span>
                            {exp.isFullTank === false && (
                              <span className="text-[11px] text-[#C96F43] shrink-0">· Partial</span>
                            )}
                            {legInfo && (
                              <span
                                title={`Leg from ${legInfo.fromLabel}`}
                                className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded font-mono text-[10px] tabular-nums shrink-0 ${
                                  legInfo.roadKm !== undefined
                                    ? 'bg-[#C96F43]/15 text-[#C96F43] font-semibold'
                                    : 'bg-[#EBE7DF] dark:bg-[#242825] text-[#555B55] dark:text-[#9FA6A0]'
                                }`}
                              >
                                {legInfo.roadKm !== undefined ? (
                                  <>
                                    +{formatNumber(legInfo.roadKm, 0)} km
                                    {legInfo.roadMinutes !== undefined
                                      ? ` · ${formatDriveDuration(legInfo.roadMinutes)}`
                                      : ''}
                                  </>
                                ) : (
                                  <>~{formatNumber(legInfo.straightKm, 0)} km</>
                                )}
                              </span>
                            )}
                          </div>

                          <div className="text-[11px] font-mono tabular-nums text-[#555B55] dark:text-[#9FA6A0] flex flex-wrap items-center gap-x-2 gap-y-0.5">
                            <span>
                              {exp.date}
                              {exp.time ? ` ${exp.time}` : ''}
                            </span>
                            {exp.odometer > 0 && <span>{formatNumber(exp.odometer)} km</span>}
                            {typeof exp.litres === 'number' && exp.litres > 0 && (
                              <span>
                                {exp.litres.toFixed(1)} L
                                {exp.pricePerLitre
                                  ? ` @ ${formatPricePerLitre(
                                      Math.max(
                                        0,
                                        exp.pricePerLitre - (exp.pumpDiscountPerLitre || 0)
                                      )
                                    )}`
                                  : ''}
                              </span>
                            )}
                            {pt && (
                              <span
                                className={`font-semibold ${
                                  pt.towing
                                    ? 'text-[#C96F43]'
                                    : 'text-[#1A1D1A] dark:text-[#F2EFE9]'
                                }`}
                              >
                                {pt.lPer100Km.toFixed(1)} L/100km
                              </span>
                            )}
                          </div>

                          <div
                            onClick={(e) => e.stopPropagation()}
                            className="flex flex-wrap items-center gap-2 text-[11px] text-[#555B55] dark:text-[#9FA6A0] pt-0.5"
                          >
                            <button
                              type="button"
                              onClick={() => openFuelLocationEditor(exp)}
                              title={
                                exp.latitude !== undefined && exp.longitude !== undefined
                                  ? `Edit or re-lookup location · GPS: ${formatCoordinates(
                                      exp.latitude,
                                      exp.longitude
                                    )}`
                                  : 'Set fuel stop location or GPS coordinates'
                              }
                              className={`inline-flex items-center gap-1 tabular-nums rounded px-1 -ml-1 py-0.5 transition-colors hover:bg-[#E3DED4] dark:hover:bg-[#242825] ${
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
                                  Add GPS location
                                </span>
                              )}
                            </button>
                            {exp.notes && <span className="truncate max-w-xs">{exp.notes}</span>}
                          </div>
                        </div>
                      </div>

                      <div
                        onClick={(e) => e.stopPropagation()}
                        className="flex items-center justify-between sm:justify-end gap-2 shrink-0 pl-11 sm:pl-0"
                      >
                        <span className="font-mono text-sm font-semibold tabular-nums text-[#1A1D1A] dark:text-[#F2EFE9]">
                          {formatCurrency(exp.totalCost, exp.currency || 'CAD')}
                        </span>
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => openFuelLocationEditor(exp)}
                            aria-label="Edit stop location"
                            title="Edit / Re-lookup location"
                            className={`min-h-[34px] min-w-[34px] sm:min-h-[28px] sm:min-w-[28px] flex items-center justify-center rounded transition-colors ${
                              isEditingLoc
                                ? 'bg-[#C96F43]/15 text-[#C96F43]'
                                : 'text-[#555B55] dark:text-[#9FA6A0] hover:text-[#C96F43] hover:bg-[#E3DED4] dark:hover:bg-[#242825]'
                            }`}
                          >
                            <MapPin className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => onEditExpense(exp)}
                            aria-label="Edit fuel expense"
                            title="Edit full expense"
                            className="min-h-[34px] min-w-[34px] sm:min-h-[28px] sm:min-w-[28px] flex items-center justify-center rounded text-[#555B55] dark:text-[#9FA6A0] hover:text-[#1A1D1A] dark:hover:text-[#F2EFE9] hover:bg-[#E3DED4] dark:hover:bg-[#242825]"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => void onUnassignExpense(exp.id)}
                            aria-label="Unassign from trip"
                            title="Remove from this trip (keeps expense in ledger)"
                            className="min-h-[34px] min-w-[34px] sm:min-h-[28px] sm:min-w-[28px] flex items-center justify-center rounded text-[#555B55] dark:text-[#9FA6A0] hover:text-[#C96F43] hover:bg-[#E3DED4] dark:hover:bg-[#242825]"
                          >
                            <Unlink className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    </div>

                    {isEditingLoc && renderFuelLocationEditor(exp)}
                  </li>
                  {showBottomDropLine && renderDropIndicator()}
                </React.Fragment>
              );
            }

            return null;
          })}
        </ol>
      )}
    </section>
  );
};
