import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Loader2, MapPin, RotateCcw, Search, Trash2, X } from 'lucide-react';
import { IsoDateInput } from './IsoDateInput';
import {
  KNOWN_LOCATIONS,
  formatLocationLabel,
  lookupCityProvinceOnline,
  resolveCityProvinceOffline,
  resolveCoordinatesOffline,
} from '../data/locationCatalog';
import {
  INSURANCE_SUBCATEGORIES,
  OPERATING_SUBCATEGORIES,
  TRAILER_OPERATING_SUBCATEGORIES,
  getMaintenanceFlatSubCategories,
} from '../data/expenseTaxonomy';
import {
  FUEL_GRADES,
  NORTH_AMERICAN_FUEL_BRANDS,
  type Expense,
  type ExpenseBatchRowPatch,
  type ExpenseType,
  type FuelGrade,
  type Trip,
  type Vehicle,
} from '../types';

export interface LedgerSpreadsheetEditorProps {
  expenses: Expense[];
  allExpenses: Expense[];
  trips: Trip[];
  trailers: Vehicle[];
  activeVehicleName?: string;
  onSaveBatch: (updates: Array<{ id: string; patch: ExpenseBatchRowPatch }>) => Promise<number>;
  onDeleteBatch?: (expenseIds: string[]) => Promise<number>;
  onDirtyChange?: (hasDirty: boolean) => void;
  onNotify?: (message: string, variant?: 'success' | 'info' | 'error') => void;
}

interface SheetRowDraft {
  date: string;
  time: string;
  type: ExpenseType;
  subCategory: string;
  fuelGrade: FuelGrade;
  odometer: string;
  litres: string;
  pricePerLitre: string;
  totalCost: string;
  isFullTank: boolean;
  towing: boolean;
  isOffRoad: boolean;
  trailerId: string;
  tripId: string;
  vendor: string;
  brand: string;
  locationText: string;
  resolvedCoords: { latitude: number; longitude: number } | null;
  locationTouched: boolean;
  submittedBy: string;
  notes: string;
}

const RAW_COORDS_REGEX = /^\s*(-?\d{1,3}(?:\.\d+)?)\s*,\s*(-?\d{1,3}(?:\.\d+)?)\s*$/;
const PAGE_STEP = 50;

function parseRawCoordinates(value: string): { latitude: number; longitude: number } | null {
  const match = value.match(RAW_COORDS_REGEX);
  if (!match) return null;
  const lat = Number(match[1]);
  const lon = Number(match[2]);
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;
  if (lat < -90 || lat > 90 || lon < -180 || lon > 180) return null;
  return {
    latitude: Number(lat.toFixed(6)),
    longitude: Number(lon.toFixed(6)),
  };
}

function getInitialLocationDisplay(exp: Expense): {
  text: string;
  coords: { latitude: number; longitude: number } | null;
} {
  if (typeof exp.latitude === 'number' && typeof exp.longitude === 'number') {
    const resolved = resolveCoordinatesOffline(exp.latitude, exp.longitude);
    return {
      text: resolved?.label || `${exp.latitude.toFixed(4)}, ${exp.longitude.toFixed(4)}`,
      coords: { latitude: exp.latitude, longitude: exp.longitude },
    };
  }
  return { text: '', coords: null };
}

function createDraftFromExpense(exp: Expense): SheetRowDraft {
  const loc = getInitialLocationDisplay(exp);
  return {
    date: exp.date,
    time: exp.time || '',
    type: exp.type,
    subCategory: exp.subCategory || '',
    fuelGrade: exp.fuelGrade || 'Regular',
    odometer: exp.odometer > 0 ? String(exp.odometer) : '',
    litres: typeof exp.litres === 'number' && exp.litres > 0 ? String(exp.litres) : '',
    pricePerLitre:
      typeof exp.pricePerLitre === 'number' && exp.pricePerLitre > 0
        ? exp.pricePerLitre.toFixed(3)
        : '',
    totalCost: Number.isFinite(exp.totalCost) ? exp.totalCost.toFixed(2) : '',
    isFullTank: exp.isFullTank !== false,
    towing: Boolean(exp.towing),
    isOffRoad: Boolean(exp.isOffRoad),
    trailerId: exp.trailerId || '',
    tripId: exp.tripId || '',
    vendor: exp.vendor || '',
    brand: exp.brand || '',
    locationText: loc.text,
    resolvedCoords: loc.coords,
    locationTouched: false,
    submittedBy: exp.submittedBy || '',
    notes: exp.notes || '',
  };
}

function buildPatchIfChanged(
  exp: Expense,
  draft: SheetRowDraft
): ExpenseBatchRowPatch | null {
  const patch: ExpenseBatchRowPatch = {};
  let changed = false;

  if (draft.date !== exp.date && /^\d{4}-\d{2}-\d{2}$/.test(draft.date)) {
    patch.date = draft.date;
    changed = true;
  }

  const origTime = exp.time || '';
  if (draft.time !== origTime) {
    patch.time = draft.time.trim() ? draft.time.trim() : null;
    changed = true;
  }

  if (draft.type !== exp.type) {
    patch.type = draft.type;
    changed = true;
  }

  const parsedOdo = draft.odometer.trim() === '' ? 0 : Math.round(Number(draft.odometer));
  if (Number.isFinite(parsedOdo) && parsedOdo >= 0 && parsedOdo !== exp.odometer) {
    patch.odometer = parsedOdo;
    changed = true;
  }

  const parsedCost = Number(draft.totalCost);
  if (
    draft.totalCost.trim() !== '' &&
    Number.isFinite(parsedCost) &&
    parsedCost >= 0 &&
    Number(parsedCost.toFixed(2)) !== Number(exp.totalCost.toFixed(2))
  ) {
    patch.totalCost = Number(parsedCost.toFixed(2));
    changed = true;
  }

  const trimmedVendor = draft.vendor.trim();
  if (trimmedVendor !== (exp.vendor || '').trim()) {
    patch.vendor = trimmedVendor;
    changed = true;
  }

  const trimmedBrand = draft.brand.trim();
  if (trimmedBrand !== (exp.brand || '').trim()) {
    patch.brand = trimmedBrand || null;
    changed = true;
  }

  if (draft.locationTouched) {
    const hadCoords = typeof exp.latitude === 'number' && typeof exp.longitude === 'number';
    if (draft.resolvedCoords) {
      if (
        !hadCoords ||
        Math.abs(draft.resolvedCoords.latitude - (exp.latitude as number)) > 1e-6 ||
        Math.abs(draft.resolvedCoords.longitude - (exp.longitude as number)) > 1e-6
      ) {
        patch.location = draft.resolvedCoords;
        changed = true;
      }
    } else if (draft.locationText.trim() === '' && hadCoords) {
      patch.location = null;
      changed = true;
    }
  }

  const origTripId = exp.tripId || '';
  if (draft.tripId !== origTripId) {
    patch.tripId = draft.tripId || null;
    changed = true;
  }

  const trimmedDriver = draft.submittedBy.trim();
  if (trimmedDriver && trimmedDriver !== (exp.submittedBy || '').trim()) {
    patch.submittedBy = trimmedDriver;
    changed = true;
  }

  const trimmedNotes = draft.notes.trim();
  if (trimmedNotes !== (exp.notes || '').trim()) {
    patch.notes = trimmedNotes;
    changed = true;
  }

  if (draft.type === 'fuel') {
    const parsedLitres = draft.litres.trim() === '' ? null : Number(draft.litres);
    const origLitres = typeof exp.litres === 'number' && exp.litres > 0 ? exp.litres : null;
    if (
      (parsedLitres === null && origLitres !== null) ||
      (parsedLitres !== null &&
        Number.isFinite(parsedLitres) &&
        parsedLitres > 0 &&
        (origLitres === null || Math.abs(parsedLitres - origLitres) > 1e-4))
    ) {
      patch.litres = parsedLitres !== null ? Number(parsedLitres.toFixed(3)) : null;
      changed = true;
    }

    const parsedPpl = draft.pricePerLitre.trim() === '' ? null : Number(draft.pricePerLitre);
    const origPpl =
      typeof exp.pricePerLitre === 'number' && exp.pricePerLitre > 0 ? exp.pricePerLitre : null;
    if (
      (parsedPpl === null && origPpl !== null) ||
      (parsedPpl !== null &&
        Number.isFinite(parsedPpl) &&
        parsedPpl > 0 &&
        (origPpl === null || Math.abs(parsedPpl - origPpl) > 1e-4))
    ) {
      patch.pricePerLitre = parsedPpl !== null ? Number(parsedPpl.toFixed(3)) : null;
      changed = true;
    }

    const origGrade = exp.fuelGrade || 'Regular';
    if (draft.fuelGrade !== origGrade || draft.type !== exp.type) {
      patch.fuelGrade = draft.fuelGrade;
      changed = true;
    }

    const origFull = exp.isFullTank !== false;
    if (draft.isFullTank !== origFull || draft.type !== exp.type) {
      patch.isFullTank = draft.isFullTank;
      changed = true;
    }

    const origTowing = Boolean(exp.towing);
    if (draft.towing !== origTowing) {
      patch.towing = draft.towing;
      changed = true;
    }

    const origOffRoad = Boolean(exp.isOffRoad);
    if (draft.isOffRoad !== origOffRoad) {
      patch.isOffRoad = draft.isOffRoad;
      changed = true;
    }

    const origTrailerId = exp.trailerId || '';
    const nextTrailerId = draft.towing ? draft.trailerId : '';
    if (nextTrailerId !== origTrailerId) {
      patch.trailerId = nextTrailerId || null;
      changed = true;
    }
  } else {
    const trimmedSub = draft.subCategory.trim();
    const origSub = (exp.subCategory || '').trim();
    if (trimmedSub !== origSub || draft.type !== exp.type) {
      patch.subCategory = trimmedSub || null;
      changed = true;
    }
  }

  return changed ? patch : null;
}

export const LedgerSpreadsheetEditor: React.FC<LedgerSpreadsheetEditorProps> = ({
  expenses,
  allExpenses,
  trips,
  trailers,
  activeVehicleName,
  onSaveBatch,
  onDeleteBatch,
  onDirtyChange,
  onNotify,
}) => {
  const tableRef = useRef<HTMLTableElement>(null);
  const selectAllCheckboxRef = useRef<HTMLInputElement>(null);
  const lastToggledIdRef = useRef<string | null>(null);
  const [drafts, setDrafts] = useState<Record<string, SheetRowDraft>>({});
  const [resolvingIds, setResolvingIds] = useState<Set<string>>(() => new Set());
  const [showModifiedOnly, setShowModifiedOnly] = useState(false);
  const [visibleLimit, setVisibleLimit] = useState(PAGE_STEP);
  const [saving, setSaving] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const [confirmDeleteIds, setConfirmDeleteIds] = useState<string[] | null>(null);
  const [deleting, setDeleting] = useState(false);

  const expenseMap = useMemo(() => new Map(expenses.map((e) => [e.id, e])), [expenses]);

  // Known datalists derived from ledger history + catalogs
  const locationSuggestions = useMemo(
    () => KNOWN_LOCATIONS.map((loc) => formatLocationLabel(loc.city, loc.region)),
    []
  );

  const vendorSuggestions = useMemo(() => {
    const set = new Set<string>();
    for (const e of allExpenses) {
      if (e.vendor && e.vendor.trim()) set.add(e.vendor.trim());
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [allExpenses]);

  const brandSuggestions = useMemo(() => {
    const set = new Set<string>(NORTH_AMERICAN_FUEL_BRANDS);
    for (const e of allExpenses) {
      if (e.brand && e.brand.trim()) set.add(e.brand.trim());
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [allExpenses]);

  const driverSuggestions = useMemo(() => {
    const set = new Set<string>();
    for (const e of allExpenses) {
      if (e.submittedBy && e.submittedBy.trim()) set.add(e.submittedBy.trim());
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [allExpenses]);

  // Identify which drafted rows actually differ from their source expense
  const dirtyIds = useMemo(() => {
    const set = new Set<string>();
    for (const [id, draft] of Object.entries(drafts)) {
      const source = expenseMap.get(id);
      if (!source) continue;
      if (buildPatchIfChanged(source, draft) !== null) {
        set.add(id);
      } else if (
        draft.locationTouched &&
        draft.locationText.trim() !== '' &&
        !draft.resolvedCoords
      ) {
        // User typed a town name that hasn't been online-resolved yet — still count as dirty
        set.add(id);
      }
    }
    return set;
  }, [drafts, expenseMap]);

  const dirtyCount = dirtyIds.size;

  useEffect(() => {
    onDirtyChange?.(dirtyCount > 0);
  }, [dirtyCount, onDirtyChange]);

  useEffect(() => {
    return () => {
      onDirtyChange?.(false);
    };
  }, [onDirtyChange]);

  // If user clears all modified rows while "Modified only" filter is active, return to all rows
  useEffect(() => {
    if (showModifiedOnly && dirtyCount === 0) {
      setShowModifiedOnly(false);
    }
  }, [showModifiedOnly, dirtyCount]);

  const displayExpenses = useMemo(() => {
    if (!showModifiedOnly) return expenses;
    return expenses.filter((e) => dirtyIds.has(e.id));
  }, [expenses, showModifiedOnly, dirtyIds]);

  const visibleExpenses = useMemo(
    () => displayExpenses.slice(0, visibleLimit),
    [displayExpenses, visibleLimit]
  );

  // Prune selected IDs and stale drafts if expenses are removed externally or filtered out
  useEffect(() => {
    const validIds = new Set(expenses.map((e) => e.id));
    setSelectedIds((prev) => {
      if (prev.size === 0) return prev;
      let changed = false;
      const next = new Set<string>();
      for (const id of prev) {
        if (validIds.has(id)) next.add(id);
        else changed = true;
      }
      return changed ? next : prev;
    });
    setConfirmDeleteIds((prev) => {
      if (!prev) return prev;
      const filtered = prev.filter((id) => validIds.has(id));
      return filtered.length > 0 ? (filtered.length === prev.length ? prev : filtered) : null;
    });
  }, [expenses]);

  const selectedInDisplayCount = useMemo(() => {
    if (selectedIds.size === 0) return 0;
    let count = 0;
    for (const e of displayExpenses) {
      if (selectedIds.has(e.id)) count += 1;
    }
    return count;
  }, [displayExpenses, selectedIds]);

  const allDisplaySelected =
    displayExpenses.length > 0 && selectedInDisplayCount === displayExpenses.length;
  const someDisplaySelected =
    selectedInDisplayCount > 0 && selectedInDisplayCount < displayExpenses.length;

  useEffect(() => {
    if (selectAllCheckboxRef.current) {
      selectAllCheckboxRef.current.indeterminate = someDisplaySelected;
    }
  }, [someDisplaySelected]);

  const handleToggleSelectRow = useCallback(
    (id: string, shiftKey: boolean) => {
      setConfirmDeleteIds(null);
      setSelectedIds((prev) => {
        const next = new Set(prev);
        if (shiftKey && lastToggledIdRef.current) {
          const startIdx = displayExpenses.findIndex((e) => e.id === lastToggledIdRef.current);
          const endIdx = displayExpenses.findIndex((e) => e.id === id);
          if (startIdx !== -1 && endIdx !== -1) {
            const [lo, hi] = startIdx < endIdx ? [startIdx, endIdx] : [endIdx, startIdx];
            const shouldSelect = !prev.has(id);
            for (let i = lo; i <= hi; i += 1) {
              if (shouldSelect) next.add(displayExpenses[i].id);
              else next.delete(displayExpenses[i].id);
            }
            return next;
          }
        }
        if (next.has(id)) next.delete(id);
        else next.add(id);
        return next;
      });
      lastToggledIdRef.current = id;
    },
    [displayExpenses]
  );

  const handleToggleSelectAllDisplay = useCallback(() => {
    setConfirmDeleteIds(null);
    if (allDisplaySelected) {
      setSelectedIds((prev) => {
        const next = new Set(prev);
        for (const e of displayExpenses) next.delete(e.id);
        return next;
      });
    } else {
      setSelectedIds((prev) => {
        const next = new Set(prev);
        for (const e of displayExpenses) next.add(e.id);
        return next;
      });
    }
  }, [allDisplaySelected, displayExpenses]);

  const handleClearSelection = useCallback(() => {
    setSelectedIds(new Set());
    setConfirmDeleteIds(null);
    lastToggledIdRef.current = null;
  }, []);

  const handleConfirmDeleteBatch = useCallback(async () => {
    if (!onDeleteBatch || !confirmDeleteIds || confirmDeleteIds.length === 0 || deleting) return;
    const idsToDelete = [...confirmDeleteIds];
    setDeleting(true);
    try {
      await onDeleteBatch(idsToDelete);
      const deletedSet = new Set(idsToDelete);
      setDrafts((prev) => {
        let changed = false;
        const next: Record<string, SheetRowDraft> = {};
        for (const [k, v] of Object.entries(prev)) {
          if (deletedSet.has(k)) {
            changed = true;
          } else {
            next[k] = v;
          }
        }
        return changed ? next : prev;
      });
      setSelectedIds((prev) => {
        const next = new Set(prev);
        for (const id of idsToDelete) next.delete(id);
        return next;
      });
      setConfirmDeleteIds(null);
      if (lastToggledIdRef.current && deletedSet.has(lastToggledIdRef.current)) {
        lastToggledIdRef.current = null;
      }
    } finally {
      setDeleting(false);
    }
  }, [onDeleteBatch, confirmDeleteIds, deleting]);

  const getRowDraft = useCallback(
    (exp: Expense): SheetRowDraft => drafts[exp.id] || createDraftFromExpense(exp),
    [drafts]
  );

  const updateRow = useCallback(
    (exp: Expense, updater: (prev: SheetRowDraft) => SheetRowDraft) => {
      setDrafts((prev) => {
        const base = prev[exp.id] || createDraftFromExpense(exp);
        return { ...prev, [exp.id]: updater(base) };
      });
    },
    []
  );

  const revertRow = useCallback((id: string) => {
    setDrafts((prev) => {
      if (!(id in prev)) return prev;
      const next = { ...prev };
      delete next[id];
      return next;
    });
  }, []);

  const discardAll = useCallback(() => {
    setDrafts({});
    setShowModifiedOnly(false);
  }, []);

  const handleTypeChange = useCallback(
    (exp: Expense, nextType: ExpenseType) => {
      updateRow(exp, (prev) => {
        let nextSub = prev.subCategory;
        if (nextType === 'fuel') {
          nextSub = '';
        } else if (nextType === 'maintenance' && !nextSub) {
          nextSub = 'Oil Change';
        } else if (nextType === 'insurance' && !nextSub) {
          nextSub = 'Insurance';
        } else if (nextType === 'operating' && !nextSub) {
          nextSub = 'Parking/Tolls';
        }
        return {
          ...prev,
          type: nextType,
          subCategory: nextSub,
        };
      });
    },
    [updateRow]
  );

  const handleLocationInputChange = useCallback(
    (exp: Expense, value: string) => {
      const trimmed = value.trim();
      let resolvedCoords: { latitude: number; longitude: number } | null = null;
      if (trimmed) {
        const raw = parseRawCoordinates(trimmed);
        if (raw) {
          resolvedCoords = raw;
        } else {
          const offline = resolveCityProvinceOffline(trimmed);
          if (offline) {
            resolvedCoords = {
              latitude: offline.latitude,
              longitude: offline.longitude,
            };
          }
        }
      }

      updateRow(exp, (prev) => ({
        ...prev,
        locationText: value,
        resolvedCoords,
        locationTouched: true,
      }));
    },
    [updateRow]
  );

  const handleResolveLocationOnline = useCallback(
    async (exp: Expense) => {
      const current = drafts[exp.id] || createDraftFromExpense(exp);
      const query = current.locationText.trim();
      if (!query) return;

      const raw = parseRawCoordinates(query);
      if (raw) {
        updateRow(exp, (prev) => ({
          ...prev,
          resolvedCoords: raw,
          locationTouched: true,
        }));
        return;
      }

      const offline = resolveCityProvinceOffline(query);
      if (offline) {
        updateRow(exp, (prev) => ({
          ...prev,
          locationText: offline.label,
          resolvedCoords: { latitude: offline.latitude, longitude: offline.longitude },
          locationTouched: true,
        }));
        return;
      }

      setResolvingIds((prev) => new Set(prev).add(exp.id));
      try {
        const online = await lookupCityProvinceOnline(query);
        if (online) {
          updateRow(exp, (prev) => ({
            ...prev,
            locationText: online.label,
            resolvedCoords: { latitude: online.latitude, longitude: online.longitude },
            locationTouched: true,
          }));
        } else {
          onNotify?.(
            `Could not find GPS coordinates for "${query}". Try "City, PR" or "lat, lon".`,
            'info'
          );
        }
      } finally {
        setResolvingIds((prev) => {
          const next = new Set(prev);
          next.delete(exp.id);
          return next;
        });
      }
    },
    [drafts, onNotify, updateRow]
  );

  const handleClearLocation = useCallback(
    (exp: Expense) => {
      updateRow(exp, (prev) => ({
        ...prev,
        locationText: '',
        resolvedCoords: null,
        locationTouched: true,
      }));
    },
    [updateRow]
  );

  const handleLitresChange = useCallback(
    (exp: Expense, value: string) => {
      updateRow(exp, (prev) => {
        const next = { ...prev, litres: value };
        const l = Number(value);
        const ppl = Number(prev.pricePerLitre);
        const total = Number(prev.totalCost);
        if (Number.isFinite(l) && l > 0) {
          if (Number.isFinite(ppl) && ppl > 0) {
            next.totalCost = (l * ppl).toFixed(2);
          } else if (Number.isFinite(total) && total > 0) {
            next.pricePerLitre = (total / l).toFixed(3);
          }
        }
        return next;
      });
    },
    [updateRow]
  );

  const handlePricePerLitreChange = useCallback(
    (exp: Expense, value: string) => {
      updateRow(exp, (prev) => {
        const next = { ...prev, pricePerLitre: value };
        const ppl = Number(value);
        const l = Number(prev.litres);
        if (Number.isFinite(ppl) && ppl > 0 && Number.isFinite(l) && l > 0) {
          next.totalCost = (l * ppl).toFixed(2);
        }
        return next;
      });
    },
    [updateRow]
  );

  const handleTotalCostChange = useCallback(
    (exp: Expense, value: string) => {
      updateRow(exp, (prev) => {
        const next = { ...prev, totalCost: value };
        if (prev.type === 'fuel') {
          const total = Number(value);
          const l = Number(prev.litres);
          if (Number.isFinite(total) && total > 0 && Number.isFinite(l) && l > 0) {
            next.pricePerLitre = (total / l).toFixed(3);
          }
        }
        return next;
      });
    },
    [updateRow]
  );

  // Excel-style Enter / Shift+Enter vertical navigation across the same column
  const handleCellKeyDown = useCallback(
    (e: React.KeyboardEvent<HTMLInputElement | HTMLSelectElement>, rowIdx: number, colKey: string) => {
      if (e.key !== 'Enter') return;
      e.preventDefault();
      const targetRow = e.shiftKey ? rowIdx - 1 : rowIdx + 1;
      if (targetRow < 0 || !tableRef.current) return;
      const selector = `[data-sheet-row="${targetRow}"][data-sheet-col="${colKey}"]`;
      const nextEl = tableRef.current.querySelector<HTMLElement>(selector);
      if (nextEl) {
        nextEl.focus();
        if (nextEl instanceof HTMLInputElement && nextEl.type !== 'checkbox') {
          nextEl.select();
        }
      }
    },
    []
  );

  const handleSaveAll = async () => {
    if (dirtyCount === 0 || saving) return;

    setSaving(true);
    try {
      const updates: Array<{ id: string; patch: ExpenseBatchRowPatch }> = [];
      const unresolvedLabels: string[] = [];
      const updatedDraftsSnapshot = { ...drafts };

      for (const id of dirtyIds) {
        const exp = expenseMap.get(id);
        const draft = updatedDraftsSnapshot[id];
        if (!exp || !draft) continue;

        let effectiveDraft = draft;
        // Auto-resolve typed city/town names that weren't explicitly clicked with "Find GPS"
        if (
          draft.locationTouched &&
          draft.locationText.trim() !== '' &&
          !draft.resolvedCoords
        ) {
          const raw = parseRawCoordinates(draft.locationText.trim());
          if (raw) {
            effectiveDraft = { ...draft, resolvedCoords: raw };
          } else {
            const offline = resolveCityProvinceOffline(draft.locationText.trim());
            if (offline) {
              effectiveDraft = {
                ...draft,
                locationText: offline.label,
                resolvedCoords: { latitude: offline.latitude, longitude: offline.longitude },
              };
            } else {
              const online = await lookupCityProvinceOnline(draft.locationText.trim());
              if (online) {
                effectiveDraft = {
                  ...draft,
                  locationText: online.label,
                  resolvedCoords: { latitude: online.latitude, longitude: online.longitude },
                };
              } else {
                unresolvedLabels.push(draft.locationText.trim());
              }
            }
          }
          updatedDraftsSnapshot[id] = effectiveDraft;
        }

        const patch = buildPatchIfChanged(exp, effectiveDraft);
        if (patch) {
          updates.push({ id, patch });
        }
      }

      if (unresolvedLabels.length > 0 && updates.length === 0) {
        onNotify?.(
          `Could not resolve location "${unresolvedLabels[0]}". Use "City, PR" or "lat, lon".`,
          'error'
        );
        return;
      }

      if (updates.length > 0) {
        await onSaveBatch(updates);
        // Clear saved drafts; keep any row whose location failed to resolve so user can fix it
        setDrafts((prev) => {
          const savedIds = new Set(updates.map((u) => u.id));
          const remaining: Record<string, SheetRowDraft> = {};
          for (const [k, v] of Object.entries(prev)) {
            if (!savedIds.has(k)) remaining[k] = v;
          }
          return remaining;
        });
        if (unresolvedLabels.length > 0) {
          onNotify?.(
            `Saved changes, but couldn't resolve GPS for: ${unresolvedLabels.slice(0, 2).join(', ')}.`,
            'info'
          );
        }
      }
    } finally {
      setSaving(false);
    }
  };

  const cellInput =
    'w-full h-9 rounded-md border border-[#D4CEC2] dark:border-[#343A35] bg-[#FFFFFF] dark:bg-[#1E211F] px-2.5 text-xs text-[#1A1D1A] dark:text-[#F2EFE9] focus:outline-none focus:border-[#C96F43]';

  if (expenses.length === 0) {
    return (
      <div className="rounded-xl bg-[#F7F5F0] dark:bg-[#242825] border border-[#D4CEC2] dark:border-[#343A35] p-10 text-center text-sm text-[#555B55] dark:text-[#9FA6A0]">
        No matching expense records to edit.
      </div>
    );
  }

  return (
    <div className="rounded-xl bg-[#F7F5F0] dark:bg-[#242825] border border-[#D4CEC2] dark:border-[#343A35] overflow-hidden">
      {/* Top Context & Filter Bar (mirrors BatchEntryView) */}
      <div className="px-4 py-2.5 border-b border-[#D4CEC2] dark:border-[#343A35] bg-[#EBE7DF]/50 dark:bg-[#181A18]/50 flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#555B55] dark:text-[#9FA6A0]">
        <div className="flex flex-wrap items-center gap-2.5">
          <span>
            Editing{' '}
            <strong className="text-[#1A1D1A] dark:text-[#F2EFE9] font-mono tabular-nums">
              {displayExpenses.length}
            </strong>{' '}
            {displayExpenses.length === 1 ? 'entry' : 'entries'}
            {activeVehicleName ? (
              <>
                {' '}
                for{' '}
                <strong className="text-[#1A1D1A] dark:text-[#F2EFE9]">
                  {activeVehicleName}
                </strong>
              </>
            ) : null}
          </span>
          {dirtyCount > 0 && (
            <>
              <span className="font-mono tabular-nums font-semibold text-[#C96F43]">
                · {dirtyCount} modified
              </span>
              <button
                type="button"
                onClick={() => setShowModifiedOnly((prev) => !prev)}
                className={`px-2 py-0.5 rounded border text-[11px] font-medium transition-colors whitespace-nowrap ${
                  showModifiedOnly
                    ? 'border-[#C96F43] bg-[#C96F43]/15 text-[#C96F43]'
                    : 'border-[#D4CEC2] dark:border-[#343A35] bg-[#F7F5F0] dark:bg-[#242825] text-[#1A1D1A] dark:text-[#F2EFE9] hover:border-[#87968D]'
                }`}
              >
                {showModifiedOnly ? 'Show all rows' : 'Modified only'}
              </button>
            </>
          )}
          {onDeleteBatch && selectedIds.size > 0 && (
            <>
              <span className="font-mono tabular-nums font-semibold text-[#1A1D1A] dark:text-[#F2EFE9]">
                · {selectedIds.size} selected
              </span>
              <button
                type="button"
                onClick={handleClearSelection}
                className="text-[11px] font-medium text-[#555B55] dark:text-[#9FA6A0] hover:text-[#1A1D1A] dark:hover:text-[#F2EFE9] hover:underline whitespace-nowrap"
              >
                Clear
              </button>
              <button
                type="button"
                disabled={saving || deleting}
                onClick={() => setConfirmDeleteIds(Array.from(selectedIds))}
                className="px-2 py-0.5 rounded border border-[#B8432E]/45 dark:border-[#F07E68]/45 bg-[#B8432E]/10 dark:bg-[#F07E68]/15 hover:bg-[#B8432E]/18 dark:hover:bg-[#F07E68]/25 disabled:opacity-50 text-[#B8432E] dark:text-[#F07E68] text-[11px] font-semibold inline-flex items-center gap-1 transition-colors whitespace-nowrap"
              >
                <Trash2 className="w-3 h-3" />
                Delete Selected ({selectedIds.size})
              </button>
            </>
          )}
        </div>
        <span className="text-[11px]">
          Scroll horizontally for Vendor, Trip, Flags &amp; Notes · Press Enter for next row.
        </span>
      </div>

      {/* Inline Bulk Delete Confirmation Banner */}
      {onDeleteBatch && confirmDeleteIds && confirmDeleteIds.length > 0 && (
        <div
          role="alert"
          className="px-4 py-2.5 border-b border-[#B8432E]/40 dark:border-[#F07E68]/40 bg-[#B8432E]/10 dark:bg-[#F07E68]/12 flex flex-wrap items-center justify-between gap-2.5 text-xs"
        >
          <span className="text-[#1A1D1A] dark:text-[#F2EFE9] font-medium">
            {confirmDeleteIds.length === 1 ? (
              <>
                Permanently delete{' '}
                <strong className="font-mono tabular-nums">
                  {expenseMap.get(confirmDeleteIds[0])?.date || 'selected'}
                </strong>
                {expenseMap.get(confirmDeleteIds[0])?.vendor
                  ? ` (${expenseMap.get(confirmDeleteIds[0])?.vendor})`
                  : ''}{' '}
                entry?
              </>
            ) : (
              <>
                Permanently delete{' '}
                <strong className="font-mono tabular-nums">{confirmDeleteIds.length}</strong>{' '}
                selected entries? Unsaved edits on other rows will be kept.
              </>
            )}
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={deleting}
              onClick={() => setConfirmDeleteIds(null)}
              className="min-h-[34px] px-3 rounded-lg border border-[#D4CEC2] dark:border-[#343A35] bg-[#F7F5F0] dark:bg-[#242825] text-xs font-medium text-[#1A1D1A] dark:text-[#F2EFE9] hover:border-[#87968D]"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={deleting}
              onClick={() => void handleConfirmDeleteBatch()}
              className="min-h-[34px] px-3.5 rounded-lg bg-[#B8432E] hover:bg-[#993523] disabled:opacity-50 text-white text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap"
            >
              {deleting ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  Deleting…
                </>
              ) : (
                <>
                  <Trash2 className="w-3.5 h-3.5" />
                  Confirm Delete ({confirmDeleteIds.length})
                </>
              )}
            </button>
          </div>
        </div>
      )}

      {/* Horizontally Scrollable Batch Edit Grid */}
      <div className="overflow-x-auto">
        <table ref={tableRef} className="w-full min-w-[1680px] text-left border-collapse">
          <thead>
            <tr className="border-b border-[#D4CEC2] dark:border-[#343A35] text-xs font-medium text-[#555B55] dark:text-[#9FA6A0] bg-[#EBE7DF]/50 dark:bg-[#181A18]/50">
              {onDeleteBatch && (
                <th className="py-3 px-2 w-[40px] min-w-[40px] text-center lg:sticky lg:left-0 lg:z-10 bg-[#F0ECE4] dark:bg-[#1D201E]">
                  <input
                    ref={selectAllCheckboxRef}
                    type="checkbox"
                    checked={allDisplaySelected}
                    onChange={handleToggleSelectAllDisplay}
                    aria-label={
                      allDisplaySelected
                        ? 'Deselect all rows in grid'
                        : 'Select all rows in grid'
                    }
                    className="w-4 h-4 rounded accent-[#C96F43] cursor-pointer align-middle"
                  />
                </th>
              )}
              <th
                className={`py-3 px-3 lg:sticky ${
                  onDeleteBatch ? 'lg:left-[40px]' : 'lg:left-0'
                } lg:z-10 bg-[#F0ECE4] dark:bg-[#1D201E] lg:border-r lg:border-[#D4CEC2]/70 lg:dark:border-[#343A35]/70`}
              >
                Date &amp; Time
              </th>
              <th className="py-3 px-2.5">Type &amp; Grade / Sub-Cat</th>
              <th className="py-3 px-2.5">Location (City / GPS)</th>
              <th className="py-3 px-2.5">Vendor &amp; Brand</th>
              <th className="py-3 px-2.5 text-right">Odometer</th>
              <th className="py-3 px-2.5 text-right">Volume &amp; $/L</th>
              <th className="py-3 px-2.5 text-right">Total (CAD)</th>
              <th className="py-3 px-2.5">Trip &amp; Driver</th>
              <th className="py-3 px-2.5">Fuel Flags / Trailer</th>
              <th className="py-3 px-2.5">Notes</th>
              <th className="py-3 px-2 w-[68px] text-center" aria-label="Row actions"></th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#D4CEC2]/70 dark:divide-[#343A35]/70">
            {visibleExpenses.map((exp, rowIdx) => {
              const row = getRowDraft(exp);
              const isDirty = dirtyIds.has(exp.id);
              const isSelected = selectedIds.has(exp.id);
              const isPendingDelete = confirmDeleteIds?.includes(exp.id) ?? false;
              const isResolving = resolvingIds.has(exp.id);
              const needsLookup =
                row.locationTouched &&
                row.locationText.trim() !== '' &&
                !row.resolvedCoords;

              const stickyCellBg = isPendingDelete
                ? 'bg-[#F5E4E0] dark:bg-[#32211F]'
                : isSelected
                ? 'bg-[#F5EBE3] dark:bg-[#2E2722]'
                : isDirty
                ? 'bg-[#F5EBE3] dark:bg-[#2E2722]'
                : 'bg-[#F7F5F0] dark:bg-[#242825]';

              return (
                <tr
                  key={exp.id}
                  className={`align-top transition-colors ${
                    isPendingDelete
                      ? 'bg-[#B8432E]/[0.09] dark:bg-[#F07E68]/[0.14]'
                      : isSelected
                      ? 'bg-[#C96F43]/[0.09] dark:bg-[#C96F43]/[0.14]'
                      : isDirty
                      ? 'bg-[#C96F43]/[0.06] dark:bg-[#C96F43]/[0.11]'
                      : 'hover:bg-[#EBE7DF]/35 dark:hover:bg-[#1E211F]/40'
                  }`}
                >
                  {/* 0. Selection Checkbox (Sticky left on lg+) */}
                  {onDeleteBatch && (
                    <td
                      className={`p-2 pt-3.5 w-[40px] min-w-[40px] text-center lg:sticky lg:left-0 lg:z-[5] ${stickyCellBg}`}
                    >
                      <input
                        type="checkbox"
                        checked={isSelected}
                        onChange={() => undefined}
                        onClick={(e) => {
                          e.stopPropagation();
                          handleToggleSelectRow(exp.id, e.shiftKey);
                        }}
                        aria-label={`Select ${exp.date} entry (${exp.vendor || exp.type})`}
                        className="w-4 h-4 rounded accent-[#C96F43] cursor-pointer"
                      />
                    </td>
                  )}

                  {/* 1. Date & Time (Sticky left on lg+) */}
                  <td
                    className={`p-2 w-[166px] min-w-[166px] space-y-1 lg:sticky ${
                      onDeleteBatch ? 'lg:left-[40px]' : 'lg:left-0'
                    } lg:z-[5] lg:border-r lg:border-[#D4CEC2]/70 lg:dark:border-[#343A35]/70 ${stickyCellBg}`}
                  >
                    <IsoDateInput
                      compact
                      required
                      ariaLabel="Row Date (yyyy-mm-dd)"
                      value={row.date}
                      onChange={(val) => updateRow(exp, (prev) => ({ ...prev, date: val }))}
                      className={cellInput}
                    />
                    <input
                      type="time"
                      aria-label="Row Time"
                      data-sheet-row={rowIdx}
                      data-sheet-col="time"
                      value={row.time}
                      onChange={(e) =>
                        updateRow(exp, (prev) => ({ ...prev, time: e.target.value }))
                      }
                      onKeyDown={(e) => handleCellKeyDown(e, rowIdx, 'time')}
                      className={`${cellInput} font-mono tabular-nums px-1.5`}
                    />
                  </td>

                  {/* 2. Type & Grade / Sub-Category */}
                  <td className="p-2 w-[176px] min-w-[176px] space-y-1">
                    <select
                      aria-label="Row Expense Type"
                      data-sheet-row={rowIdx}
                      data-sheet-col="type"
                      value={row.type}
                      onChange={(e) => handleTypeChange(exp, e.target.value as ExpenseType)}
                      onKeyDown={(e) => handleCellKeyDown(e, rowIdx, 'type')}
                      className={cellInput}
                    >
                      <option value="fuel">Fuel</option>
                      <option value="maintenance">Maintenance</option>
                      <option value="insurance">Insurance</option>
                      <option value="operating">Operating</option>
                    </select>
                    {row.type === 'fuel' ? (
                      <select
                        aria-label="Row Fuel Grade"
                        data-sheet-row={rowIdx}
                        data-sheet-col="detail"
                        value={row.fuelGrade}
                        onChange={(e) =>
                          updateRow(exp, (prev) => ({
                            ...prev,
                            fuelGrade: e.target.value as FuelGrade,
                          }))
                        }
                        onKeyDown={(e) => handleCellKeyDown(e, rowIdx, 'detail')}
                        className={cellInput}
                      >
                        {FUEL_GRADES.map((g) => (
                          <option key={g} value={g}>
                            {g}
                          </option>
                        ))}
                      </select>
                    ) : (
                      <input
                        type="text"
                        aria-label="Row Sub-category"
                        list={
                          row.type === 'maintenance'
                            ? trailers.some((t) => t.id === exp.vehicleId)
                              ? 'ledger-sheet-trailer-maint-subcats'
                              : 'ledger-sheet-maint-subcats'
                            : row.type === 'insurance'
                            ? 'ledger-sheet-insurance-subcats'
                            : trailers.some((t) => t.id === exp.vehicleId)
                            ? 'ledger-sheet-trailer-operating-subcats'
                            : 'ledger-sheet-operating-subcats'
                        }
                        placeholder="Sub-category"
                        data-sheet-row={rowIdx}
                        data-sheet-col="detail"
                        value={row.subCategory}
                        onChange={(e) =>
                          updateRow(exp, (prev) => ({ ...prev, subCategory: e.target.value }))
                        }
                        onKeyDown={(e) => handleCellKeyDown(e, rowIdx, 'detail')}
                        className={cellInput}
                      />
                    )}
                  </td>

                  {/* 3. Location (City / GPS) */}
                  <td className="p-2 w-[224px] min-w-[224px] space-y-1">
                    <div className="relative flex items-center">
                      <input
                        type="text"
                        aria-label="Row Location (City, PR or GPS)"
                        list="ledger-sheet-locations"
                        placeholder="City, PR or lat, lon"
                        data-sheet-row={rowIdx}
                        data-sheet-col="location"
                        value={row.locationText}
                        onChange={(e) => handleLocationInputChange(exp, e.target.value)}
                        onKeyDown={(e) => handleCellKeyDown(e, rowIdx, 'location')}
                        className={`${cellInput} pr-7`}
                      />
                      {row.locationText && (
                        <button
                          type="button"
                          onClick={() => handleClearLocation(exp)}
                          aria-label="Clear location"
                          title="Clear GPS location"
                          className="absolute right-1.5 p-1 rounded text-[#555B55] hover:text-[#C96F43]"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                    <div className="flex items-center justify-between gap-1.5 min-h-[20px] px-0.5 text-[10px]">
                      {isResolving ? (
                        <span className="inline-flex items-center gap-1 text-[#555B55] dark:text-[#9FA6A0]">
                          <Loader2 className="w-3 h-3 animate-spin text-[#C96F43]" />
                          Looking up GPS…
                        </span>
                      ) : row.resolvedCoords ? (
                        <span
                          className="inline-flex items-center gap-1 font-mono tabular-nums text-[#52655A] dark:text-[#A4B5AA] truncate"
                          title={`GPS: ${row.resolvedCoords.latitude.toFixed(5)}, ${row.resolvedCoords.longitude.toFixed(5)}`}
                        >
                          <MapPin className="w-3 h-3 shrink-0 text-[#87968D]" />
                          {row.resolvedCoords.latitude.toFixed(3)},{' '}
                          {row.resolvedCoords.longitude.toFixed(3)}
                        </span>
                      ) : needsLookup ? (
                        <button
                          type="button"
                          onClick={() => void handleResolveLocationOnline(exp)}
                          className="inline-flex items-center gap-1 font-medium text-[#C96F43] hover:underline"
                        >
                          <Search className="w-3 h-3 shrink-0" />
                          Find GPS online
                        </button>
                      ) : (
                        <span className="text-[#555B55]/70 dark:text-[#9FA6A0]/60">
                          No GPS pinned
                        </span>
                      )}
                    </div>
                  </td>

                  {/* 4. Vendor & Brand */}
                  <td className="p-2 w-[192px] min-w-[192px] space-y-1">
                    <input
                      type="text"
                      aria-label="Row Vendor"
                      list="ledger-sheet-vendors"
                      placeholder="Vendor / Station"
                      data-sheet-row={rowIdx}
                      data-sheet-col="vendor"
                      value={row.vendor}
                      onChange={(e) =>
                        updateRow(exp, (prev) => ({ ...prev, vendor: e.target.value }))
                      }
                      onKeyDown={(e) => handleCellKeyDown(e, rowIdx, 'vendor')}
                      className={cellInput}
                    />
                    <input
                      type="text"
                      aria-label="Row Brand"
                      list="ledger-sheet-brands"
                      placeholder="Brand (opt)"
                      data-sheet-row={rowIdx}
                      data-sheet-col="brand"
                      value={row.brand}
                      onChange={(e) =>
                        updateRow(exp, (prev) => ({ ...prev, brand: e.target.value }))
                      }
                      onKeyDown={(e) => handleCellKeyDown(e, rowIdx, 'brand')}
                      className={cellInput}
                    />
                  </td>

                  {/* 5. Odometer */}
                  <td className="p-2 w-[118px] min-w-[118px]">
                    <input
                      type="number"
                      aria-label="Row Odometer (km)"
                      placeholder="km"
                      min="0"
                      data-sheet-row={rowIdx}
                      data-sheet-col="odometer"
                      value={row.odometer}
                      onChange={(e) =>
                        updateRow(exp, (prev) => ({ ...prev, odometer: e.target.value }))
                      }
                      onKeyDown={(e) => handleCellKeyDown(e, rowIdx, 'odometer')}
                      className={`${cellInput} text-right font-mono tabular-nums`}
                    />
                  </td>

                  {/* 6. Volume & $/L (Fuel only) */}
                  <td className="p-2 w-[144px] min-w-[144px] space-y-1">
                    {row.type === 'fuel' ? (
                      <>
                        <input
                          type="number"
                          step="0.01"
                          min="0"
                          aria-label="Row Litres"
                          placeholder="Litres (L)"
                          data-sheet-row={rowIdx}
                          data-sheet-col="litres"
                          value={row.litres}
                          onChange={(e) => handleLitresChange(exp, e.target.value)}
                          onKeyDown={(e) => handleCellKeyDown(e, rowIdx, 'litres')}
                          className={`${cellInput} text-right font-mono tabular-nums`}
                        />
                        <input
                          type="number"
                          step="0.001"
                          min="0"
                          aria-label="Row Price per Litre"
                          placeholder="$/L"
                          data-sheet-row={rowIdx}
                          data-sheet-col="ppl"
                          value={row.pricePerLitre}
                          onChange={(e) => handlePricePerLitreChange(exp, e.target.value)}
                          onKeyDown={(e) => handleCellKeyDown(e, rowIdx, 'ppl')}
                          className={`${cellInput} text-right font-mono tabular-nums`}
                        />
                      </>
                    ) : (
                      <div className="h-9 flex items-center justify-end pr-2 text-xs text-[#555B55] dark:text-[#9FA6A0]">
                        —
                      </div>
                    )}
                  </td>

                  {/* 7. Total (CAD) */}
                  <td className="p-2 w-[118px] min-w-[118px]">
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      aria-label="Row Total Cost (CAD)"
                      placeholder="0.00"
                      data-sheet-row={rowIdx}
                      data-sheet-col="total"
                      value={row.totalCost}
                      onChange={(e) => handleTotalCostChange(exp, e.target.value)}
                      onKeyDown={(e) => handleCellKeyDown(e, rowIdx, 'total')}
                      className={`${cellInput} text-right font-mono font-semibold tabular-nums`}
                    />
                  </td>

                  {/* 8. Trip & Driver */}
                  <td className="p-2 w-[168px] min-w-[168px] space-y-1">
                    <select
                      aria-label="Row Trip"
                      data-sheet-row={rowIdx}
                      data-sheet-col="trip"
                      value={row.tripId}
                      onChange={(e) =>
                        updateRow(exp, (prev) => ({ ...prev, tripId: e.target.value }))
                      }
                      onKeyDown={(e) => handleCellKeyDown(e, rowIdx, 'trip')}
                      className={cellInput}
                    >
                      <option value="">No Trip</option>
                      {trips.map((t) => (
                        <option key={t.id} value={t.id}>
                          {t.name}
                        </option>
                      ))}
                    </select>
                    <input
                      type="text"
                      aria-label="Row Driver"
                      list="ledger-sheet-drivers"
                      placeholder="Driver"
                      data-sheet-row={rowIdx}
                      data-sheet-col="driver"
                      value={row.submittedBy}
                      onChange={(e) =>
                        updateRow(exp, (prev) => ({ ...prev, submittedBy: e.target.value }))
                      }
                      onKeyDown={(e) => handleCellKeyDown(e, rowIdx, 'driver')}
                      className={cellInput}
                    />
                  </td>

                  {/* 9. Fuel Flags / Trailer */}
                  <td className="p-2 w-[186px] min-w-[186px]">
                    {row.type === 'fuel' ? (
                      <div className="space-y-1.5">
                        <div className="flex flex-wrap gap-x-2.5 gap-y-1 pt-1 text-[11px] text-[#1A1D1A] dark:text-[#F2EFE9]">
                          <label className="inline-flex items-center gap-1 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={row.isFullTank}
                              onChange={(e) =>
                                updateRow(exp, (prev) => ({
                                  ...prev,
                                  isFullTank: e.target.checked,
                                }))
                              }
                              className="accent-[#C96F43]"
                            />
                            Full
                          </label>
                          <label className="inline-flex items-center gap-1 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={row.towing}
                              onChange={(e) =>
                                updateRow(exp, (prev) => ({
                                  ...prev,
                                  towing: e.target.checked,
                                  trailerId: e.target.checked ? prev.trailerId : '',
                                }))
                              }
                              className="accent-[#C96F43]"
                            />
                            Tow
                          </label>
                          <label className="inline-flex items-center gap-1 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={row.isOffRoad}
                              onChange={(e) =>
                                updateRow(exp, (prev) => ({
                                  ...prev,
                                  isOffRoad: e.target.checked,
                                }))
                              }
                              className="accent-[#C96F43]"
                            />
                            Off-Rd
                          </label>
                        </div>
                        {row.towing && trailers.length > 0 && (
                          <select
                            aria-label="Row Trailer"
                            value={row.trailerId}
                            onChange={(e) =>
                              updateRow(exp, (prev) => ({
                                ...prev,
                                trailerId: e.target.value,
                              }))
                            }
                            className={`${cellInput} h-8 text-[11px]`}
                          >
                            <option value="">No specific trailer</option>
                            {trailers.map((tr) => (
                              <option key={tr.id} value={tr.id}>
                                {tr.name}
                              </option>
                            ))}
                          </select>
                        )}
                      </div>
                    ) : (
                      <div className="h-9 flex items-center text-[11px] text-[#555B55] dark:text-[#9FA6A0]">
                        —
                      </div>
                    )}
                  </td>

                  {/* 10. Notes */}
                  <td className="p-2 min-w-[190px]">
                    <input
                      type="text"
                      aria-label="Row Notes"
                      placeholder="Notes"
                      data-sheet-row={rowIdx}
                      data-sheet-col="notes"
                      value={row.notes}
                      onChange={(e) =>
                        updateRow(exp, (prev) => ({ ...prev, notes: e.target.value }))
                      }
                      onKeyDown={(e) => handleCellKeyDown(e, rowIdx, 'notes')}
                      className={cellInput}
                    />
                  </td>

                  {/* 11. Row Actions (Revert & Delete) */}
                  <td className="p-2 text-center">
                    <div className="inline-flex items-center justify-center gap-0.5">
                      {isDirty && (
                        <button
                          type="button"
                          onClick={() => revertRow(exp.id)}
                          aria-label={`Revert changes to ${exp.date} entry`}
                          title="Revert this row"
                          className="p-1.5 rounded-md text-[#C96F43] hover:bg-[#C96F43]/12 transition-colors"
                        >
                          <RotateCcw className="w-4 h-4" />
                        </button>
                      )}
                      {onDeleteBatch && (
                        <button
                          type="button"
                          disabled={saving || deleting}
                          onClick={() => setConfirmDeleteIds([exp.id])}
                          aria-label={`Delete ${exp.date} entry`}
                          title="Delete this row"
                          className="p-1.5 rounded-md text-[#555B55] dark:text-[#9FA6A0] hover:text-[#B8432E] dark:hover:text-[#F07E68] hover:bg-[#B8432E]/10 dark:hover:bg-[#F07E68]/12 transition-colors disabled:opacity-50"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {/* Bottom Footer Bar (mirrors BatchEntryView) */}
      <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 border-t border-[#D4CEC2] dark:border-[#343A35] bg-[#EBE7DF]/40 dark:bg-[#181A18]/40">
        <div className="flex flex-wrap items-center gap-2">
          {displayExpenses.length > visibleExpenses.length && (
            <>
              <button
                type="button"
                onClick={() => setVisibleLimit((prev) => prev + PAGE_STEP)}
                className="min-h-[40px] inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-[#D4CEC2] dark:border-[#343A35] bg-[#F7F5F0] dark:bg-[#242825] text-xs font-medium text-[#1A1D1A] dark:text-[#F2EFE9] hover:border-[#87968D] transition-colors whitespace-nowrap"
              >
                Show {Math.min(PAGE_STEP, displayExpenses.length - visibleExpenses.length)} More
              </button>
              <button
                type="button"
                onClick={() => setVisibleLimit(displayExpenses.length)}
                className="min-h-[40px] px-2.5 text-xs font-medium text-[#555B55] dark:text-[#9FA6A0] hover:text-[#1A1D1A] dark:hover:text-[#F2EFE9] whitespace-nowrap"
              >
                Show all ({displayExpenses.length})
              </button>
            </>
          )}
          {dirtyCount > 0 && (
            <button
              type="button"
              disabled={saving || deleting}
              onClick={discardAll}
              className="min-h-[40px] inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-[#D4CEC2] dark:border-[#343A35] bg-[#F7F5F0] dark:bg-[#242825] text-xs font-medium text-[#555B55] dark:text-[#9FA6A0] hover:text-[#1A1D1A] dark:hover:text-[#F2EFE9] hover:border-[#87968D] transition-colors whitespace-nowrap"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Discard ({dirtyCount})
            </button>
          )}
          {onDeleteBatch && selectedIds.size > 0 && (
            <button
              type="button"
              disabled={saving || deleting}
              onClick={() => setConfirmDeleteIds(Array.from(selectedIds))}
              className="min-h-[40px] inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-[#B8432E]/45 dark:border-[#F07E68]/45 bg-[#B8432E]/8 dark:bg-[#F07E68]/10 hover:bg-[#B8432E]/15 dark:hover:bg-[#F07E68]/20 disabled:opacity-50 text-[#B8432E] dark:text-[#F07E68] text-xs font-semibold transition-colors whitespace-nowrap"
            >
              <Trash2 className="w-3.5 h-3.5" />
              Delete Selected ({selectedIds.size})
            </button>
          )}
        </div>

        <button
          type="button"
          disabled={saving || deleting || dirtyCount === 0}
          onClick={() => void handleSaveAll()}
          className="min-h-[42px] inline-flex items-center gap-2 px-5 py-2 rounded-lg bg-[#C96F43] hover:bg-[#B05B32] disabled:opacity-50 text-white text-xs font-semibold transition-colors whitespace-nowrap"
        >
          {saving ? (
            <>
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
              Saving Changes…
            </>
          ) : (
            `Save Modified Rows (${dirtyCount})`
          )}
        </button>
      </div>

      {/* Shared Datalists */}
      <datalist id="ledger-sheet-locations">
        {locationSuggestions.map((label) => (
          <option key={label} value={label} />
        ))}
      </datalist>
      <datalist id="ledger-sheet-vendors">
        {vendorSuggestions.map((v) => (
          <option key={v} value={v} />
        ))}
      </datalist>
      <datalist id="ledger-sheet-brands">
        {brandSuggestions.map((b) => (
          <option key={b} value={b} />
        ))}
      </datalist>
      <datalist id="ledger-sheet-drivers">
        {driverSuggestions.map((d) => (
          <option key={d} value={d} />
        ))}
      </datalist>
      <datalist id="ledger-sheet-maint-subcats">
        {getMaintenanceFlatSubCategories().map((s) => (
          <option key={s} value={s} />
        ))}
      </datalist>
      <datalist id="ledger-sheet-trailer-maint-subcats">
        {getMaintenanceFlatSubCategories({ assetType: 'trailer', trailerType: 'travel' }).map(
          (s) => (
            <option key={s} value={s} />
          )
        )}
      </datalist>
      <datalist id="ledger-sheet-insurance-subcats">
        {INSURANCE_SUBCATEGORIES.map((s) => (
          <option key={s} value={s} />
        ))}
      </datalist>
      <datalist id="ledger-sheet-operating-subcats">
        {OPERATING_SUBCATEGORIES.map((s) => (
          <option key={s} value={s} />
        ))}
      </datalist>
      <datalist id="ledger-sheet-trailer-operating-subcats">
        {TRAILER_OPERATING_SUBCATEGORIES.map((s) => (
          <option key={s} value={s} />
        ))}
      </datalist>
    </div>
  );
};
