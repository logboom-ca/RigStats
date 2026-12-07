import React, { useEffect, useMemo, useState } from 'react';
import {
  ChevronDown,
  ChevronUp,
  Crosshair,
  Loader2,
  MapPin,
  Trash2,
  X,
} from 'lucide-react';
import {
  REGION_OPTIONS,
  formatLocationLabel,
  lookupCityProvinceOnline,
  resolveCityProvinceOffline,
  resolveCoordinatesToPlace,
  searchLocationCatalog,
  type KnownLocation,
} from '../data/locationCatalog';
import { formatCurrency } from '../utils/calculations';
import { formatCoordinates } from '../utils/telemetry';
import {
  INSURANCE_SUBCATEGORIES,
  OPERATING_SUBCATEGORIES,
  TRAILER_OPERATING_SUBCATEGORIES,
  getMaintenanceFlatSubCategories,
  getOperatingSubCategoriesForAsset,
} from '../data/expenseTaxonomy';
import {
  CATEGORY_META,
  FUEL_GRADES,
  NORTH_AMERICAN_FUEL_BRANDS,
  type Expense,
  type ExpenseBulkEditNotesMode,
  type ExpenseBulkEditPatch,
  type ExpenseType,
  type FuelGrade,
  type Trip,
  type Vehicle,
} from '../types';

interface BulkEditExpensesModalProps {
  selectedExpenses: Expense[];
  allExpenses: Expense[];
  vehicles: Vehicle[];
  trailers: Vehicle[];
  trips: Trip[];
  onApply: (patch: ExpenseBulkEditPatch) => Promise<void>;
  onDeleteSelected?: () => Promise<void>;
  onClose: () => void;
}

export const BulkEditExpensesModal: React.FC<BulkEditExpensesModalProps> = ({
  selectedExpenses,
  allExpenses,
  vehicles,
  trailers,
  trips,
  onApply,
  onDeleteSelected,
  onClose,
}) => {
  const inputClass =
    'w-full rounded-lg border border-[#D4CEC2] dark:border-[#343A35] bg-[#FFFFFF] dark:bg-[#1E211F] px-3 text-sm text-[#1A1D1A] dark:text-[#F2EFE9] placeholder:text-[#555B55]/60 dark:placeholder:text-[#9FA6A0]/50 focus:outline-none focus:border-[#C96F43] focus:ring-2 focus:ring-[#C96F43]/20 transition-colors';

  // Opt-in toggles for each field group
  const [enableLocation, setEnableLocation] = useState(false);
  const [locationAction, setLocationAction] = useState<'set' | 'clear'>('set');
  const [cityInput, setCityInput] = useState('');
  const [regionInput, setRegionInput] = useState('');
  const [latitude, setLatitude] = useState('');
  const [longitude, setLongitude] = useState('');
  const [resolvedLabel, setResolvedLabel] = useState<string | null>(null);
  const [locationStatus, setLocationStatus] = useState<string | null>(null);
  const [lookingUpLocation, setLookingUpLocation] = useState(false);
  const [capturingGps, setCapturingGps] = useState(false);
  const [showRawCoords, setShowRawCoords] = useState(false);
  const [alsoSetVendorFromLocation, setAlsoSetVendorFromLocation] = useState(false);

  const [enableVendor, setEnableVendor] = useState(false);
  const [vendorValue, setVendorValue] = useState('');

  const [enableBrand, setEnableBrand] = useState(false);
  const [brandValue, setBrandValue] = useState('');

  const [enableVehicle, setEnableVehicle] = useState(false);
  const [vehicleId, setVehicleId] = useState(
    selectedExpenses[0]?.vehicleId || vehicles[0]?.id || ''
  );

  const [enableType, setEnableType] = useState(false);
  const [expenseType, setExpenseType] = useState<ExpenseType>(
    selectedExpenses[0]?.type || 'fuel'
  );

  const [enableSubCategory, setEnableSubCategory] = useState(false);
  const [subCategoryValue, setSubCategoryValue] = useState('');

  const [enableTrip, setEnableTrip] = useState(false);
  const [tripId, setTripId] = useState(''); // '' = unassign

  const [enableDriver, setEnableDriver] = useState(false);
  const [driverValue, setDriverValue] = useState('');

  // Fuel-specific opt-in fields
  const [enableFuelGrade, setEnableFuelGrade] = useState(false);
  const [fuelGrade, setFuelGrade] = useState<FuelGrade>('Regular');

  const [enableTowing, setEnableTowing] = useState(false);
  const [towingValue, setTowingValue] = useState(true);
  const [enableTrailer, setEnableTrailer] = useState(false);
  const [trailerId, setTrailerId] = useState(''); // '' = clear trailer

  const [enableOffRoad, setEnableOffRoad] = useState(false);
  const [offRoadValue, setOffRoadValue] = useState(true);

  const [enableFullTank, setEnableFullTank] = useState(false);
  const [fullTankValue, setFullTankValue] = useState(true);

  // Notes
  const [enableNotes, setEnableNotes] = useState(false);
  const [notesMode, setNotesMode] = useState<ExpenseBulkEditNotesMode>('append');
  const [notesText, setNotesText] = useState('');

  const [submitting, setSubmitting] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !submitting) {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose, submitting]);

  const selectionSummary = useMemo(() => {
    const counts: Record<ExpenseType, number> = {
      fuel: 0,
      maintenance: 0,
      insurance: 0,
      operating: 0,
    };
    let totalCost = 0;
    for (const exp of selectedExpenses) {
      counts[exp.type] += 1;
      totalCost += exp.totalCost;
    }
    const parts = (Object.keys(counts) as ExpenseType[])
      .filter((k) => counts[k] > 0)
      .map((k) => `${counts[k]} ${CATEGORY_META[k].shortLabel.toLowerCase()}`);
    return {
      counts,
      hasFuel: counts.fuel > 0,
      totalCost,
      parts,
    };
  }, [selectedExpenses]);

  const showFuelSection = selectionSummary.hasFuel || (enableType && expenseType === 'fuel');
  const showSubCategorySection =
    !enableType || expenseType !== 'fuel';

  const knownVendors = useMemo(() => {
    const set = new Set<string>();
    for (const e of allExpenses) {
      if (e.vendor?.trim()) set.add(e.vendor.trim());
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [allExpenses]);

  const knownBrands = useMemo(() => {
    const set = new Set<string>(NORTH_AMERICAN_FUEL_BRANDS);
    for (const e of allExpenses) {
      if (e.brand?.trim()) set.add(e.brand.trim());
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [allExpenses]);

  const knownDrivers = useMemo(() => {
    const set = new Set<string>();
    for (const e of allExpenses) {
      if (e.submittedBy?.trim()) set.add(e.submittedBy.trim());
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [allExpenses]);

  const targetAssetScope = useMemo(() => {
    const allAssets = [...vehicles, ...trailers];
    const assetById = new Map(allAssets.map((a) => [a.id, a]));
    if (enableVehicle && vehicleId) {
      const target = assetById.get(vehicleId);
      if (target) {
        return {
          mode: target.vehicleType === 'trailer' ? ('trailer' as const) : ('vehicle' as const),
          asset: target,
        };
      }
    }
    const matchedAssets = selectedExpenses
      .map((e) => assetById.get(e.vehicleId))
      .filter((a): a is Vehicle => Boolean(a));
    if (matchedAssets.length > 0 && matchedAssets.every((a) => a.vehicleType === 'trailer')) {
      const distinctTrailerTypes = new Set(matchedAssets.map((a) => a.trailerType || 'travel'));
      return {
        mode: 'trailer' as const,
        asset:
          distinctTrailerTypes.size === 1
            ? matchedAssets[0]
            : ({ vehicleType: 'trailer', trailerType: 'travel' } as const),
      };
    }
    if (matchedAssets.length > 0 && matchedAssets.every((a) => a.vehicleType !== 'trailer')) {
      return { mode: 'vehicle' as const, asset: matchedAssets[0] };
    }
    return { mode: 'mixed' as const, asset: null };
  }, [vehicles, trailers, enableVehicle, vehicleId, selectedExpenses]);

  const subCategoryOptions = useMemo(() => {
    const maintOptions =
      targetAssetScope.mode === 'mixed'
        ? Array.from(
            new Set([
              ...getMaintenanceFlatSubCategories(),
              ...getMaintenanceFlatSubCategories({ assetType: 'trailer', trailerType: 'travel' }),
            ])
          )
        : getMaintenanceFlatSubCategories(targetAssetScope.asset);
    const operatingOptions =
      targetAssetScope.mode === 'mixed'
        ? Array.from(new Set([...OPERATING_SUBCATEGORIES, ...TRAILER_OPERATING_SUBCATEGORIES]))
        : [...getOperatingSubCategoriesForAsset(targetAssetScope.asset)];

    if (enableType && expenseType === 'maintenance') return maintOptions;
    if (enableType && expenseType === 'insurance') return [...INSURANCE_SUBCATEGORIES];
    if (enableType && expenseType === 'operating') return operatingOptions;
    return Array.from(
      new Set([...maintOptions, ...INSURANCE_SUBCATEGORIES, ...operatingOptions])
    );
  }, [enableType, expenseType, targetAssetScope]);

  const locationSuggestions = useMemo(() => {
    if (!enableLocation || locationAction !== 'set') return [];
    return searchLocationCatalog(cityInput, regionInput, 6);
  }, [enableLocation, locationAction, cityInput, regionInput]);

  const parsedCoords = useMemo(() => {
    const lat = Number.parseFloat(latitude);
    const lon = Number.parseFloat(longitude);
    if (
      latitude.trim() !== '' &&
      longitude.trim() !== '' &&
      Number.isFinite(lat) &&
      Number.isFinite(lon) &&
      lat >= -90 &&
      lat <= 90 &&
      lon >= -180 &&
      lon <= 180
    ) {
      return { latitude: lat, longitude: lon };
    }
    return null;
  }, [latitude, longitude]);

  const applyCatalogLocation = (loc: KnownLocation) => {
    const label = formatLocationLabel(loc.city, loc.region);
    setCityInput(loc.city);
    setRegionInput(loc.region);
    setLatitude(loc.lat.toFixed(6));
    setLongitude(loc.lon.toFixed(6));
    setResolvedLabel(label);
    setLocationStatus(`Matched ${label} (${formatCoordinates(loc.lat, loc.lon)})`);
    setErrorMsg(null);
  };

  const handleResolveCityProvince = async () => {
    if (!cityInput.trim()) return;
    setErrorMsg(null);

    const offline = resolveCityProvinceOffline(cityInput, regionInput);
    if (offline) {
      setCityInput(offline.city);
      setRegionInput(offline.region);
      setLatitude(offline.latitude.toFixed(6));
      setLongitude(offline.longitude.toFixed(6));
      setResolvedLabel(offline.label);
      setLocationStatus(
        `Matched ${offline.label} (${formatCoordinates(offline.latitude, offline.longitude)})`
      );
      return;
    }

    setLookingUpLocation(true);
    setLocationStatus('Looking up coordinates online…');
    try {
      const online = await lookupCityProvinceOnline(cityInput, regionInput);
      if (online) {
        setCityInput(online.city);
        setRegionInput(online.region);
        setLatitude(online.latitude.toFixed(6));
        setLongitude(online.longitude.toFixed(6));
        setResolvedLabel(online.label);
        setLocationStatus(
          `Found ${online.label} (${formatCoordinates(online.latitude, online.longitude)})`
        );
      } else {
        setLocationStatus(
          'Could not find that town. Try adding a province/state or enter raw lat/lng.'
        );
      }
    } finally {
      setLookingUpLocation(false);
    }
  };

  const handleUseCurrentGps = () => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      setLocationStatus('Geolocation is not supported in this browser.');
      return;
    }
    setCapturingGps(true);
    setLocationStatus('Acquiring GPS position…');
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        const lat = pos.coords.latitude;
        const lon = pos.coords.longitude;
        setLatitude(lat.toFixed(6));
        setLongitude(lon.toFixed(6));
        const place = await resolveCoordinatesToPlace(lat, lon);
        if (place) {
          setCityInput(place.city);
          setRegionInput(place.region);
          setResolvedLabel(place.label);
          setLocationStatus(`GPS locked near ${place.label} (${formatCoordinates(lat, lon)})`);
        } else {
          setResolvedLabel(null);
          setLocationStatus(`GPS locked at ${formatCoordinates(lat, lon)}`);
        }
        setCapturingGps(false);
      },
      (err) => {
        setLocationStatus(err.message || 'Unable to acquire current GPS position.');
        setCapturingGps(false);
      },
      { enableHighAccuracy: true, timeout: 10_000, maximumAge: 30_000 }
    );
  };

  const enabledFieldCount = useMemo(() => {
    let count = 0;
    if (enableLocation) count += 1;
    if (enableVendor || (enableLocation && locationAction === 'set' && alsoSetVendorFromLocation && resolvedLabel)) {
      count += 1;
    }
    if (enableBrand) count += 1;
    if (enableVehicle) count += 1;
    if (enableType) count += 1;
    if (enableSubCategory && showSubCategorySection) count += 1;
    if (enableTrip) count += 1;
    if (enableDriver) count += 1;
    if (showFuelSection) {
      if (enableFuelGrade) count += 1;
      if (enableTowing) count += 1;
      if (enableTrailer) count += 1;
      if (enableOffRoad) count += 1;
      if (enableFullTank) count += 1;
    }
    if (enableNotes) count += 1;
    return count;
  }, [
    enableLocation,
    locationAction,
    alsoSetVendorFromLocation,
    resolvedLabel,
    enableVendor,
    enableBrand,
    enableVehicle,
    enableType,
    enableSubCategory,
    showSubCategorySection,
    enableTrip,
    enableDriver,
    showFuelSection,
    enableFuelGrade,
    enableTowing,
    enableTrailer,
    enableOffRoad,
    enableFullTank,
    enableNotes,
  ]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    const patch: ExpenseBulkEditPatch = {};

    if (enableLocation) {
      if (locationAction === 'clear') {
        patch.location = null;
      } else {
        if (!parsedCoords) {
          setErrorMsg(
            'Choose a city/province match, click Find, use Current GPS, or enter valid latitude & longitude.'
          );
          return;
        }
        patch.location = parsedCoords;
        if (alsoSetVendorFromLocation && resolvedLabel && !enableVendor) {
          patch.vendor = resolvedLabel;
        }
      }
    }

    if (enableVendor) {
      patch.vendor = vendorValue.trim();
    }

    if (enableBrand) {
      patch.brand = brandValue.trim() ? brandValue.trim() : null;
    }

    if (enableVehicle) {
      if (!vehicleId) {
        setErrorMsg('Please select a target vehicle.');
        return;
      }
      patch.vehicleId = vehicleId;
    }

    if (enableType) {
      patch.type = expenseType;
    }

    if (enableSubCategory && showSubCategorySection) {
      patch.subCategory = subCategoryValue.trim() ? subCategoryValue.trim() : null;
    }

    if (enableTrip) {
      patch.tripId = tripId ? tripId : null;
    }

    if (enableDriver) {
      if (!driverValue.trim()) {
        setErrorMsg('Enter a driver name or uncheck Update Driver.');
        return;
      }
      patch.submittedBy = driverValue.trim();
    }

    if (showFuelSection) {
      if (enableFuelGrade) {
        patch.fuelGrade = fuelGrade;
      }
      if (enableTowing) {
        patch.towing = towingValue;
      }
      if (enableTrailer) {
        patch.trailerId = trailerId ? trailerId : null;
      }
      if (enableOffRoad) {
        patch.isOffRoad = offRoadValue;
      }
      if (enableFullTank) {
        patch.isFullTank = fullTankValue;
      }
    }

    if (enableNotes) {
      if (notesMode === 'append' && !notesText.trim()) {
        setErrorMsg('Enter text to append to notes, or switch Notes mode to Replace or Clear.');
        return;
      }
      patch.notesMode = notesMode;
      patch.notesText = notesText;
    }

    if (Object.keys(patch).length === 0) {
      setErrorMsg('Select at least one field to update before applying.');
      return;
    }

    setSubmitting(true);
    try {
      await onApply(patch);
      onClose();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to apply bulk edit.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleConfirmBulkDelete = async () => {
    if (!onDeleteSelected || submitting) return;
    setErrorMsg(null);
    setSubmitting(true);
    try {
      await onDeleteSelected();
      onClose();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to delete selected entries.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/55 backdrop-blur-[2px] p-0 sm:p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget && !submitting) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="bulk-edit-modal-title"
        className="w-full sm:max-w-2xl max-h-[92vh] flex flex-col rounded-t-2xl sm:rounded-xl bg-[#F7F5F0] dark:bg-[#242825] border border-[#D4CEC2] dark:border-[#343A35] shadow-xl overflow-hidden"
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-3 px-4 sm:px-5 py-4 border-b border-[#D4CEC2] dark:border-[#343A35] shrink-0">
          <div className="min-w-0">
            <h2
              id="bulk-edit-modal-title"
              className="text-base sm:text-lg font-semibold text-[#1A1D1A] dark:text-[#F2EFE9]"
            >
              Bulk Edit {selectedExpenses.length}{' '}
              {selectedExpenses.length === 1 ? 'Entry' : 'Entries'}
            </h2>
            <p className="text-xs text-[#555B55] dark:text-[#9FA6A0] mt-0.5 font-mono tabular-nums">
              {selectionSummary.parts.join(' · ')} · Total{' '}
              {formatCurrency(selectionSummary.totalCost)} CAD
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={submitting}
            aria-label="Close bulk edit dialog"
            className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg text-[#555B55] dark:text-[#9FA6A0] hover:text-[#1A1D1A] dark:hover:text-[#F2EFE9] hover:bg-[#E3DED4] dark:hover:bg-[#1E211F] transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Scrollable Body */}
        <form onSubmit={handleSubmit} className="flex flex-col min-h-0 flex-1">
          <div className="overflow-y-auto px-4 sm:px-5 py-4 space-y-4 flex-1">
            <p className="text-xs text-[#555B55] dark:text-[#9FA6A0]">
              Check only the fields you want to change. Unchecked fields remain untouched on every
              selected entry.
            </p>

            {/* 1. Location (GPS Coordinates & City/Province Lookup) */}
            <div className="pt-1 pb-4 border-b border-[#D4CEC2]/70 dark:border-[#343A35]/70 space-y-3">
              <div className="flex items-center justify-between gap-3">
                <label className="inline-flex items-center gap-2.5 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={enableLocation}
                    onChange={(e) => setEnableLocation(e.target.checked)}
                    className="w-4 h-4 rounded accent-[#C96F43]"
                  />
                  <span className="inline-flex items-center gap-1.5 text-sm font-semibold text-[#1A1D1A] dark:text-[#F2EFE9]">
                    <MapPin className="w-4 h-4 text-[#C96F43]" />
                    Location (GPS / City)
                  </span>
                </label>

                {enableLocation && (
                  <div className="inline-flex items-center p-0.5 rounded-lg bg-[#E3DED4] dark:bg-[#1E211F]">
                    <button
                      type="button"
                      onClick={() => setLocationAction('set')}
                      className={`min-h-[28px] px-2.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                        locationAction === 'set'
                          ? 'bg-[#F7F5F0] dark:bg-[#242825] text-[#1A1D1A] dark:text-[#F2EFE9]'
                          : 'text-[#555B55] dark:text-[#9FA6A0]'
                      }`}
                    >
                      Set Location
                    </button>
                    <button
                      type="button"
                      onClick={() => setLocationAction('clear')}
                      className={`min-h-[28px] px-2.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                        locationAction === 'clear'
                          ? 'bg-[#F7F5F0] dark:bg-[#242825] text-[#C96F43]'
                          : 'text-[#555B55] dark:text-[#9FA6A0]'
                      }`}
                    >
                      Clear GPS
                    </button>
                  </div>
                )}
              </div>

              {enableLocation && locationAction === 'clear' && (
                <p className="text-xs text-[#555B55] dark:text-[#9FA6A0] pl-6">
                  Clears saved GPS coordinates on all selected entries. Location / Vendor text is
                  only changed if you also check that field below.
                </p>
              )}

              {enableLocation && locationAction === 'set' && (
                <div className="pl-0 sm:pl-6 space-y-2.5">
                  <div className="grid grid-cols-1 sm:grid-cols-[1fr_112px_auto] gap-2 items-end">
                    <div>
                      <label
                        htmlFor="bulk-city"
                        className="block text-[11px] font-medium text-[#555B55] dark:text-[#9FA6A0] mb-1"
                      >
                        City (or &ldquo;City, Province&rdquo;)
                      </label>
                      <input
                        id="bulk-city"
                        type="text"
                        maxLength={80}
                        placeholder="e.g. Hope, BC or Kamloops"
                        value={cityInput}
                        onChange={(e) => {
                          setCityInput(e.target.value);
                          setLocationStatus(null);
                        }}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            void handleResolveCityProvince();
                          }
                        }}
                        className={`${inputClass} h-10 text-xs`}
                      />
                    </div>

                    <div>
                      <label
                        htmlFor="bulk-region"
                        className="block text-[11px] font-medium text-[#555B55] dark:text-[#9FA6A0] mb-1"
                      >
                        Prov / State
                      </label>
                      <input
                        id="bulk-region"
                        type="text"
                        list="bulk-region-list"
                        maxLength={30}
                        placeholder="BC, AB…"
                        value={regionInput}
                        onChange={(e) => {
                          setRegionInput(e.target.value);
                          setLocationStatus(null);
                        }}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            void handleResolveCityProvince();
                          }
                        }}
                        className={`${inputClass} h-10 text-xs uppercase`}
                      />
                      <datalist id="bulk-region-list">
                        {REGION_OPTIONS.map((r) => (
                          <option key={r.code} value={r.code}>
                            {r.name}
                          </option>
                        ))}
                      </datalist>
                    </div>

                    <button
                      type="button"
                      disabled={lookingUpLocation || !cityInput.trim()}
                      onClick={() => void handleResolveCityProvince()}
                      className="min-h-[40px] px-3.5 rounded-lg bg-[#C96F43] hover:bg-[#B05B32] disabled:opacity-50 text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 whitespace-nowrap"
                    >
                      {lookingUpLocation ? (
                        <>
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          Finding…
                        </>
                      ) : (
                        'Find'
                      )}
                    </button>
                  </div>

                  {locationSuggestions.length > 0 && (
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-[11px] text-[#555B55] dark:text-[#9FA6A0]">
                        Matches:
                      </span>
                      {locationSuggestions.map((loc) => {
                        const label = formatLocationLabel(loc.city, loc.region);
                        const active = resolvedLabel === label;
                        return (
                          <button
                            key={`${loc.city}-${loc.region}`}
                            type="button"
                            onClick={() => applyCatalogLocation(loc)}
                            className={`px-2 py-1 rounded-md border text-[11px] font-medium transition-colors whitespace-nowrap ${
                              active
                                ? 'border-[#C96F43] bg-[#C96F43]/15 text-[#C96F43]'
                                : 'border-[#D4CEC2] dark:border-[#343A35] bg-[#FFFFFF] dark:bg-[#1E211F] text-[#1A1D1A] dark:text-[#F2EFE9] hover:border-[#C96F43]'
                            }`}
                          >
                            {label}
                          </button>
                        );
                      })}
                    </div>
                  )}

                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        disabled={capturingGps}
                        onClick={handleUseCurrentGps}
                        className="min-h-[34px] px-2.5 rounded-md border border-[#D4CEC2] dark:border-[#343A35] bg-[#FFFFFF] dark:bg-[#1E211F] hover:border-[#C96F43] text-xs font-medium text-[#1A1D1A] dark:text-[#F2EFE9] inline-flex items-center gap-1.5 whitespace-nowrap"
                      >
                        {capturingGps ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin text-[#C96F43]" />
                        ) : (
                          <Crosshair className="w-3.5 h-3.5 text-[#C96F43]" />
                        )}
                        Use Current GPS
                      </button>

                      <button
                        type="button"
                        onClick={() => setShowRawCoords((prev) => !prev)}
                        className="min-h-[34px] px-2 text-xs text-[#555B55] dark:text-[#9FA6A0] hover:text-[#1A1D1A] dark:hover:text-[#F2EFE9] inline-flex items-center gap-1 whitespace-nowrap"
                      >
                        <span>{showRawCoords ? 'Hide raw lat/lng' : 'Raw lat/lng'}</span>
                        {showRawCoords ? (
                          <ChevronUp className="w-3.5 h-3.5" />
                        ) : (
                          <ChevronDown className="w-3.5 h-3.5" />
                        )}
                      </button>
                    </div>

                    {parsedCoords && (
                      <span className="text-[11px] font-mono tabular-nums text-[#4E6B58] dark:text-[#9BB5A4]">
                        {resolvedLabel ? `${resolvedLabel} · ` : ''}
                        {formatCoordinates(parsedCoords.latitude, parsedCoords.longitude)}
                      </span>
                    )}
                  </div>

                  {locationStatus && (
                    <p className="text-[11px] text-[#555B55] dark:text-[#9FA6A0]">
                      {locationStatus}
                    </p>
                  )}

                  {showRawCoords && (
                    <div className="grid grid-cols-2 gap-2.5 pt-1">
                      <div>
                        <label
                          htmlFor="bulk-lat"
                          className="block text-[11px] font-medium text-[#555B55] dark:text-[#9FA6A0] mb-1"
                        >
                          Latitude
                        </label>
                        <input
                          id="bulk-lat"
                          type="number"
                          inputMode="decimal"
                          step="0.000001"
                          min="-90"
                          max="90"
                          placeholder="49.385800"
                          value={latitude}
                          onChange={(e) => {
                            setLatitude(e.target.value);
                            setResolvedLabel(null);
                          }}
                          className={`${inputClass} h-9 text-xs font-mono tabular-nums`}
                        />
                      </div>
                      <div>
                        <label
                          htmlFor="bulk-lon"
                          className="block text-[11px] font-medium text-[#555B55] dark:text-[#9FA6A0] mb-1"
                        >
                          Longitude
                        </label>
                        <input
                          id="bulk-lon"
                          type="number"
                          inputMode="decimal"
                          step="0.000001"
                          min="-180"
                          max="180"
                          placeholder="-121.441900"
                          value={longitude}
                          onChange={(e) => {
                            setLongitude(e.target.value);
                            setResolvedLabel(null);
                          }}
                          className={`${inputClass} h-9 text-xs font-mono tabular-nums`}
                        />
                      </div>
                    </div>
                  )}

                  {resolvedLabel && !enableVendor && (
                    <label className="inline-flex items-center gap-2 text-xs text-[#1A1D1A] dark:text-[#F2EFE9] cursor-pointer select-none pt-0.5">
                      <input
                        type="checkbox"
                        checked={alsoSetVendorFromLocation}
                        onChange={(e) => setAlsoSetVendorFromLocation(e.target.checked)}
                        className="w-3.5 h-3.5 rounded accent-[#C96F43]"
                      />
                      <span>
                        Also set Location / Vendor text to &ldquo;{resolvedLabel}&rdquo;
                      </span>
                    </label>
                  )}
                </div>
              )}
            </div>

            {/* 2. Location / Vendor & Brand */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pb-4 border-b border-[#D4CEC2]/70 dark:border-[#343A35]/70">
              <div className="space-y-2">
                <label className="inline-flex items-center gap-2.5 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={enableVendor}
                    onChange={(e) => setEnableVendor(e.target.checked)}
                    className="w-4 h-4 rounded accent-[#C96F43]"
                  />
                  <span className="text-sm font-medium text-[#1A1D1A] dark:text-[#F2EFE9]">
                    Location / Vendor
                  </span>
                </label>
                {enableVendor && (
                  <>
                    <input
                      type="text"
                      list="bulk-vendor-list"
                      maxLength={120}
                      placeholder="e.g. Costco Burnaby (leave blank to clear)"
                      value={vendorValue}
                      onChange={(e) => setVendorValue(e.target.value)}
                      className={`${inputClass} h-10 text-xs`}
                    />
                    <datalist id="bulk-vendor-list">
                      {knownVendors.map((v) => (
                        <option key={v} value={v} />
                      ))}
                    </datalist>
                  </>
                )}
              </div>

              <div className="space-y-2">
                <label className="inline-flex items-center gap-2.5 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={enableBrand}
                    onChange={(e) => setEnableBrand(e.target.checked)}
                    className="w-4 h-4 rounded accent-[#C96F43]"
                  />
                  <span className="text-sm font-medium text-[#1A1D1A] dark:text-[#F2EFE9]">
                    Brand
                  </span>
                </label>
                {enableBrand && (
                  <>
                    <input
                      type="text"
                      list="bulk-brand-list"
                      maxLength={60}
                      placeholder="e.g. Chevron, Shell (blank clears)"
                      value={brandValue}
                      onChange={(e) => setBrandValue(e.target.value)}
                      className={`${inputClass} h-10 text-xs`}
                    />
                    <datalist id="bulk-brand-list">
                      {knownBrands.map((b) => (
                        <option key={b} value={b} />
                      ))}
                    </datalist>
                  </>
                )}
              </div>
            </div>

            {/* 3. Classification & Assignment (Vehicle, Category, Sub-Category, Trip, Driver) */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pb-4 border-b border-[#D4CEC2]/70 dark:border-[#343A35]/70">
              {vehicles.length > 1 && (
                <div className="space-y-2">
                  <label className="inline-flex items-center gap-2.5 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={enableVehicle}
                      onChange={(e) => setEnableVehicle(e.target.checked)}
                      className="w-4 h-4 rounded accent-[#C96F43]"
                    />
                    <span className="text-sm font-medium text-[#1A1D1A] dark:text-[#F2EFE9]">
                      Vehicle
                    </span>
                  </label>
                  {enableVehicle && (
                    <select
                      aria-label="Target vehicle"
                      value={vehicleId}
                      onChange={(e) => setVehicleId(e.target.value)}
                      className={`${inputClass} h-10 text-xs`}
                    >
                      {vehicles.map((v) => (
                        <option key={v.id} value={v.id}>
                          {v.name}
                        </option>
                      ))}
                    </select>
                  )}
                </div>
              )}

              <div className="space-y-2">
                <label className="inline-flex items-center gap-2.5 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={enableType}
                    onChange={(e) => setEnableType(e.target.checked)}
                    className="w-4 h-4 rounded accent-[#C96F43]"
                  />
                  <span className="text-sm font-medium text-[#1A1D1A] dark:text-[#F2EFE9]">
                    Category
                  </span>
                </label>
                {enableType && (
                  <select
                    aria-label="Target category"
                    value={expenseType}
                    onChange={(e) => setExpenseType(e.target.value as ExpenseType)}
                    className={`${inputClass} h-10 text-xs`}
                  >
                    <option value="fuel">Fuel</option>
                    <option value="maintenance">Maintenance</option>
                    <option value="insurance">Insurance</option>
                    <option value="operating">Operating</option>
                  </select>
                )}
              </div>

              {showSubCategorySection && (
                <div className="space-y-2">
                  <label className="inline-flex items-center gap-2.5 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={enableSubCategory}
                      onChange={(e) => setEnableSubCategory(e.target.checked)}
                      className="w-4 h-4 rounded accent-[#C96F43]"
                    />
                    <span className="text-sm font-medium text-[#1A1D1A] dark:text-[#F2EFE9]">
                      Sub-Category
                    </span>
                  </label>
                  {enableSubCategory && (
                    <>
                      <input
                        type="text"
                        list="bulk-subcat-list"
                        maxLength={60}
                        placeholder="e.g. Brakes · Brake Pads (blank clears)"
                        value={subCategoryValue}
                        onChange={(e) => setSubCategoryValue(e.target.value)}
                        className={`${inputClass} h-10 text-xs`}
                      />
                      <datalist id="bulk-subcat-list">
                        {subCategoryOptions.map((sc) => (
                          <option key={sc} value={sc} />
                        ))}
                      </datalist>
                    </>
                  )}
                </div>
              )}

              <div className="space-y-2">
                <label className="inline-flex items-center gap-2.5 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={enableTrip}
                    onChange={(e) => setEnableTrip(e.target.checked)}
                    className="w-4 h-4 rounded accent-[#C96F43]"
                  />
                  <span className="text-sm font-medium text-[#1A1D1A] dark:text-[#F2EFE9]">
                    Trip Link
                  </span>
                </label>
                {enableTrip && (
                  <select
                    aria-label="Target trip"
                    value={tripId}
                    onChange={(e) => setTripId(e.target.value)}
                    className={`${inputClass} h-10 text-xs`}
                  >
                    <option value="">Unassign from trip</option>
                    {trips.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.name} ({t.startDate})
                      </option>
                    ))}
                  </select>
                )}
              </div>

              <div className="space-y-2">
                <label className="inline-flex items-center gap-2.5 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={enableDriver}
                    onChange={(e) => setEnableDriver(e.target.checked)}
                    className="w-4 h-4 rounded accent-[#C96F43]"
                  />
                  <span className="text-sm font-medium text-[#1A1D1A] dark:text-[#F2EFE9]">
                    Driver
                  </span>
                </label>
                {enableDriver && (
                  <>
                    <input
                      type="text"
                      list="bulk-driver-list"
                      maxLength={60}
                      placeholder="Driver name"
                      value={driverValue}
                      onChange={(e) => setDriverValue(e.target.value)}
                      className={`${inputClass} h-10 text-xs`}
                    />
                    <datalist id="bulk-driver-list">
                      {knownDrivers.map((d) => (
                        <option key={d} value={d} />
                      ))}
                    </datalist>
                  </>
                )}
              </div>
            </div>

            {/* 4. Fuel-Specific Fields (applies only to fuel entries) */}
            {showFuelSection && (
              <div className="space-y-3 pb-4 border-b border-[#D4CEC2]/70 dark:border-[#343A35]/70">
                <div className="flex items-baseline justify-between gap-2">
                  <h3 className="text-xs font-semibold text-[#555B55] dark:text-[#9FA6A0]">
                    Fuel-Only Fields
                  </h3>
                  <span className="text-[11px] text-[#555B55] dark:text-[#9FA6A0]">
                    Applied only to fuel entries
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  <div className="space-y-2">
                    <label className="inline-flex items-center gap-2.5 cursor-pointer select-none">
                      <input
                        type="checkbox"
                        checked={enableFuelGrade}
                        onChange={(e) => setEnableFuelGrade(e.target.checked)}
                        className="w-4 h-4 rounded accent-[#C96F43]"
                      />
                      <span className="text-sm font-medium text-[#1A1D1A] dark:text-[#F2EFE9]">
                        Fuel Grade
                      </span>
                    </label>
                    {enableFuelGrade && (
                      <select
                        aria-label="Fuel grade"
                        value={fuelGrade}
                        onChange={(e) => setFuelGrade(e.target.value as FuelGrade)}
                        className={`${inputClass} h-9 text-xs`}
                      >
                        {FUEL_GRADES.map((g) => (
                          <option key={g} value={g}>
                            {g}
                          </option>
                        ))}
                      </select>
                    )}
                  </div>

                  <div className="space-y-2">
                    <label className="inline-flex items-center gap-2.5 cursor-pointer select-none">
                      <input
                        type="checkbox"
                        checked={enableTowing}
                        onChange={(e) => setEnableTowing(e.target.checked)}
                        className="w-4 h-4 rounded accent-[#C96F43]"
                      />
                      <span className="text-sm font-medium text-[#1A1D1A] dark:text-[#F2EFE9]">
                        Towing Flag
                      </span>
                    </label>
                    {enableTowing && (
                      <div className="inline-flex items-center p-0.5 rounded-lg bg-[#E3DED4] dark:bg-[#1E211F]">
                        <button
                          type="button"
                          onClick={() => setTowingValue(true)}
                          className={`min-h-[30px] px-3 rounded-md text-xs font-medium ${
                            towingValue
                              ? 'bg-[#F7F5F0] dark:bg-[#242825] text-[#C96F43]'
                              : 'text-[#555B55] dark:text-[#9FA6A0]'
                          }`}
                        >
                          Yes (Towing)
                        </button>
                        <button
                          type="button"
                          onClick={() => setTowingValue(false)}
                          className={`min-h-[30px] px-3 rounded-md text-xs font-medium ${
                            !towingValue
                              ? 'bg-[#F7F5F0] dark:bg-[#242825] text-[#1A1D1A] dark:text-[#F2EFE9]'
                              : 'text-[#555B55] dark:text-[#9FA6A0]'
                          }`}
                        >
                          No (Unloaded)
                        </button>
                      </div>
                    )}
                  </div>

                  {trailers.length > 0 && (
                    <div className="space-y-2">
                      <label className="inline-flex items-center gap-2.5 cursor-pointer select-none">
                        <input
                          type="checkbox"
                          checked={enableTrailer}
                          onChange={(e) => setEnableTrailer(e.target.checked)}
                          className="w-4 h-4 rounded accent-[#C96F43]"
                        />
                        <span className="text-sm font-medium text-[#1A1D1A] dark:text-[#F2EFE9]">
                          Linked Trailer
                        </span>
                      </label>
                      {enableTrailer && (
                        <select
                          aria-label="Linked trailer"
                          value={trailerId}
                          onChange={(e) => setTrailerId(e.target.value)}
                          className={`${inputClass} h-9 text-xs`}
                        >
                          <option value="">Clear trailer link</option>
                          {trailers.map((tr) => (
                            <option key={tr.id} value={tr.id}>
                              {tr.name}
                            </option>
                          ))}
                        </select>
                      )}
                    </div>
                  )}

                  <div className="space-y-2">
                    <label className="inline-flex items-center gap-2.5 cursor-pointer select-none">
                      <input
                        type="checkbox"
                        checked={enableOffRoad}
                        onChange={(e) => setEnableOffRoad(e.target.checked)}
                        className="w-4 h-4 rounded accent-[#C96F43]"
                      />
                      <span className="text-sm font-medium text-[#1A1D1A] dark:text-[#F2EFE9]">
                        Off-Road / 4x4
                      </span>
                    </label>
                    {enableOffRoad && (
                      <div className="inline-flex items-center p-0.5 rounded-lg bg-[#E3DED4] dark:bg-[#1E211F]">
                        <button
                          type="button"
                          onClick={() => setOffRoadValue(true)}
                          className={`min-h-[30px] px-3 rounded-md text-xs font-medium ${
                            offRoadValue
                              ? 'bg-[#F7F5F0] dark:bg-[#242825] text-[#4B6B7A] dark:text-[#8FB4C4]'
                              : 'text-[#555B55] dark:text-[#9FA6A0]'
                          }`}
                        >
                          Yes
                        </button>
                        <button
                          type="button"
                          onClick={() => setOffRoadValue(false)}
                          className={`min-h-[30px] px-3 rounded-md text-xs font-medium ${
                            !offRoadValue
                              ? 'bg-[#F7F5F0] dark:bg-[#242825] text-[#1A1D1A] dark:text-[#F2EFE9]'
                              : 'text-[#555B55] dark:text-[#9FA6A0]'
                          }`}
                        >
                          No
                        </button>
                      </div>
                    )}
                  </div>

                  <div className="space-y-2">
                    <label className="inline-flex items-center gap-2.5 cursor-pointer select-none">
                      <input
                        type="checkbox"
                        checked={enableFullTank}
                        onChange={(e) => setEnableFullTank(e.target.checked)}
                        className="w-4 h-4 rounded accent-[#C96F43]"
                      />
                      <span className="text-sm font-medium text-[#1A1D1A] dark:text-[#F2EFE9]">
                        Full Tank Flag
                      </span>
                    </label>
                    {enableFullTank && (
                      <div className="inline-flex items-center p-0.5 rounded-lg bg-[#E3DED4] dark:bg-[#1E211F]">
                        <button
                          type="button"
                          onClick={() => setFullTankValue(true)}
                          className={`min-h-[30px] px-3 rounded-md text-xs font-medium ${
                            fullTankValue
                              ? 'bg-[#F7F5F0] dark:bg-[#242825] text-[#1A1D1A] dark:text-[#F2EFE9]'
                              : 'text-[#555B55] dark:text-[#9FA6A0]'
                          }`}
                        >
                          Full Tank
                        </button>
                        <button
                          type="button"
                          onClick={() => setFullTankValue(false)}
                          className={`min-h-[30px] px-3 rounded-md text-xs font-medium ${
                            !fullTankValue
                              ? 'bg-[#F7F5F0] dark:bg-[#242825] text-[#C96F43]'
                              : 'text-[#555B55] dark:text-[#9FA6A0]'
                          }`}
                        >
                          Partial Fill
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              </div>
            )}

            {/* 5. Notes */}
            <div className="space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="inline-flex items-center gap-2.5 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={enableNotes}
                    onChange={(e) => setEnableNotes(e.target.checked)}
                    className="w-4 h-4 rounded accent-[#C96F43]"
                  />
                  <span className="text-sm font-medium text-[#1A1D1A] dark:text-[#F2EFE9]">
                    Notes
                  </span>
                </label>

                {enableNotes && (
                  <div className="inline-flex items-center p-0.5 rounded-lg bg-[#E3DED4] dark:bg-[#1E211F]">
                    {(
                      [
                        { id: 'append', label: 'Append' },
                        { id: 'replace', label: 'Replace' },
                        { id: 'clear', label: 'Clear' },
                      ] as { id: ExpenseBulkEditNotesMode; label: string }[]
                    ).map((m) => (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => setNotesMode(m.id)}
                        className={`min-h-[28px] px-2.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                          notesMode === m.id
                            ? 'bg-[#F7F5F0] dark:bg-[#242825] text-[#1A1D1A] dark:text-[#F2EFE9]'
                            : 'text-[#555B55] dark:text-[#9FA6A0]'
                        }`}
                      >
                        {m.label}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {enableNotes && notesMode !== 'clear' && (
                <input
                  type="text"
                  maxLength={500}
                  placeholder={
                    notesMode === 'append'
                      ? 'Text appended to existing notes with " · "'
                      : 'Replaces notes on all selected entries'
                  }
                  value={notesText}
                  onChange={(e) => setNotesText(e.target.value)}
                  className={`${inputClass} h-10 text-xs`}
                />
              )}
            </div>

            {errorMsg && (
              <div
                role="alert"
                className="rounded-lg border border-[#C96F43] bg-[#C96F43]/10 px-3.5 py-2.5 text-xs font-medium text-[#C96F43]"
              >
                {errorMsg}
              </div>
            )}
          </div>

          {/* Sticky Footer */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 px-4 sm:px-5 py-3.5 border-t border-[#D4CEC2] dark:border-[#343A35] bg-[#EBE7DF]/55 dark:bg-[#181A18]/55 shrink-0">
            <div className="flex flex-wrap items-center gap-2.5">
              {onDeleteSelected && !confirmDelete && (
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => setConfirmDelete(true)}
                  className="min-h-[36px] px-3 rounded-lg border border-[#B8432E]/45 dark:border-[#F07E68]/45 bg-[#B8432E]/8 dark:bg-[#F07E68]/10 hover:bg-[#B8432E]/15 dark:hover:bg-[#F07E68]/20 disabled:opacity-50 text-[#B8432E] dark:text-[#F07E68] text-xs font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  Delete Selected ({selectedExpenses.length})
                </button>
              )}
              {!confirmDelete && (
                <span className="text-xs font-mono tabular-nums text-[#555B55] dark:text-[#9FA6A0]">
                  {enabledFieldCount === 0
                    ? 'Select one or more fields above'
                    : `${enabledFieldCount} ${
                        enabledFieldCount === 1 ? 'field' : 'fields'
                      } → ${selectedExpenses.length} ${
                        selectedExpenses.length === 1 ? 'entry' : 'entries'
                      }`}
                </span>
              )}
              {confirmDelete && (
                <span className="text-xs font-semibold text-[#B8432E] dark:text-[#F07E68]">
                  Permanently delete {selectedExpenses.length}{' '}
                  {selectedExpenses.length === 1 ? 'entry' : 'entries'}?
                </span>
              )}
            </div>

            <div className="flex items-center gap-2.5">
              {confirmDelete ? (
                <>
                  <button
                    type="button"
                    onClick={() => setConfirmDelete(false)}
                    disabled={submitting}
                    className="min-h-[42px] px-4 rounded-lg border border-[#D4CEC2] dark:border-[#343A35] text-xs font-semibold text-[#1A1D1A] dark:text-[#F2EFE9] hover:bg-[#E3DED4] dark:hover:bg-[#1E211F] transition-colors whitespace-nowrap"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={() => void handleConfirmBulkDelete()}
                    className="flex-1 sm:flex-initial min-h-[42px] px-5 rounded-lg bg-[#B8432E] hover:bg-[#993523] disabled:opacity-50 text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    {submitting
                      ? 'Deleting…'
                      : `Confirm Delete (${selectedExpenses.length})`}
                  </button>
                </>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={onClose}
                    disabled={submitting}
                    className="min-h-[42px] px-4 rounded-lg border border-[#D4CEC2] dark:border-[#343A35] text-xs font-semibold text-[#1A1D1A] dark:text-[#F2EFE9] hover:bg-[#E3DED4] dark:hover:bg-[#1E211F] transition-colors whitespace-nowrap"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={submitting || enabledFieldCount === 0}
                    className="flex-1 sm:flex-initial min-h-[42px] px-5 rounded-lg bg-[#C96F43] hover:bg-[#B05B32] disabled:opacity-50 text-white text-xs font-semibold transition-colors whitespace-nowrap"
                  >
                    {submitting
                      ? 'Applying…'
                      : `Apply to ${selectedExpenses.length} ${
                          selectedExpenses.length === 1 ? 'Entry' : 'Entries'
                        }`}
                  </button>
                </>
              )}
            </div>
          </div>
        </form>
      </div>
    </div>
  );
};
