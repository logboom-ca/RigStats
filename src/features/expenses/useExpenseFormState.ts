import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useFleet } from '../../context/FleetContext';
import { useRecords } from '../../context/RecordsContext';
import { useSync, useUiPreferences } from '../../context/SyncContext';
import {
  calculateFuelTriFields,
  detectFuelAnomalies,
  estimateMissingOdometer,
  getLatestOdometer,
  getVehicleMedianLPer100Km,
} from '../../utils/calculations';
import { prepareReceiptFile, type PreparedReceiptFile } from '../../utils/receiptMedia';
import {
  findNearestLoggedStation,
  getLocalDateString,
  getLocalTimeString,
} from '../../utils/telemetry';
import {
  formatLocationLabel,
  isRawCoordinateLabel,
  lookupCityProvinceOnline,
  resolveCityProvinceOffline,
  resolveCoordinatesOffline,
  resolveCoordinatesToPlace,
  searchLocationCatalog,
  type KnownLocation,
} from '../../data/locationCatalog';
import {
  INSURANCE_OPERATING_SUBCATEGORIES,
  MAINTENANCE_SUBCATEGORIES,
  NORTH_AMERICAN_FUEL_BRANDS,
  US_GALLON_TO_LITRES,
  isUnresolvedIssueStatus,
  type CurrencyCode,
  type Expense,
  type ExpenseDraft,
  type ExpenseType,
  type FuelAnomaly,
  type FuelGrade,
  type ScannedReceiptData,
  type VolumeUnit,
} from '../../types';

export interface ExpenseFormProps {
  initialExpense?: Expense | null;
  defaultVehicleId?: string;
  defaultType?: ExpenseType;
  defaultSubCategory?: string;
  defaultNotes?: string;
  preselectedIssueIds?: string[];
  compact?: boolean;
  onSuccess?: () => void;
  onCancel?: () => void;
}

export type FuelCalcField = 'litres' | 'pricePerLitre' | 'totalCost';
export type GpsState = 'idle' | 'locating' | 'locked' | 'override' | 'unavailable';

export function useExpenseFormState({
  initialExpense,
  defaultVehicleId,
  defaultType,
  defaultSubCategory,
  defaultNotes,
  preselectedIssueIds,
  onSuccess,
}: ExpenseFormProps) {
  const {
    vehicles: allFleetVehicles,
    motorizedVehicles: vehicles,
    trailers,
    activeVehicleId,
    setHasUnsavedFormChanges,
  } = useFleet();
  const {
    expenses,
    trips,
    tireEvents,
    maintenancePlans,
    vehicleIssues,
    addExpense,
    editExpense,
    scanReceipt,
    getEntityAttachments,
  } = useRecords();
  const { mode, profile, isOnline, driverDisplayName } = useSync();
  const { autoCaptureGps } = useUiPreferences();

  const activeVehicles = useMemo(
    () => vehicles.filter((v) => v.isActive !== false),
    [vehicles]
  );

  const initialVehId =
    initialExpense?.vehicleId ||
    defaultVehicleId ||
    activeVehicleId ||
    activeVehicles[0]?.id ||
    vehicles[0]?.id ||
    '';

  const resolvedInitialType: ExpenseType = initialExpense?.type || defaultType || 'fuel';
  const [vehicleId, setVehicleId] = useState<string>(initialVehId);
  const [type, setType] = useState<ExpenseType>(resolvedInitialType);
  const [date, setDate] = useState<string>(initialExpense?.date || getLocalDateString());
  const [time, setTime] = useState<string>(
    initialExpense ? initialExpense.time || '' : getLocalTimeString()
  );
  const [odometer, setOdometer] = useState<string>(
    initialExpense ? String(initialExpense.odometer) : ''
  );
  const [odometerEstimated, setOdometerEstimated] = useState<boolean>(
    Boolean(initialExpense?.odometerEstimated)
  );
  const [odometerEstimateHint, setOdometerEstimateHint] = useState<string | null>(null);
  const [currency, setCurrency] = useState<CurrencyCode>(initialExpense?.currency || 'CAD');
  const [exchangeRateToCad, setExchangeRateToCad] = useState<string>(
    initialExpense?.exchangeRateToCad ? String(initialExpense.exchangeRateToCad) : '1.38'
  );
  const [totalCost, setTotalCost] = useState<string>(
    initialExpense
      ? initialExpense.currency === 'USD' && typeof initialExpense.originalTotalCost === 'number'
        ? initialExpense.originalTotalCost.toFixed(2)
        : initialExpense.totalCost.toFixed(2)
      : ''
  );
  const [volumeUnit, setVolumeUnit] = useState<VolumeUnit>(
    initialExpense?.originalVolumeUnit === 'gal' ? 'gal' : 'L'
  );
  const [litres, setLitres] = useState<string>(
    initialExpense?.originalVolumeUnit === 'gal' && typeof initialExpense.originalVolume === 'number'
      ? String(initialExpense.originalVolume)
      : initialExpense?.litres !== undefined
      ? String(initialExpense.litres)
      : ''
  );
  const [pricePerLitre, setPricePerLitre] = useState<string>(() => {
    if (!initialExpense?.pricePerLitre) return '';
    if (initialExpense.originalVolumeUnit === 'gal') {
      const fx =
        initialExpense.currency === 'USD' && initialExpense.exchangeRateToCad
          ? initialExpense.exchangeRateToCad
          : 1;
      return ((initialExpense.pricePerLitre * US_GALLON_TO_LITRES) / fx).toFixed(3);
    }
    return String(initialExpense.pricePerLitre);
  });
  const [pumpDiscountPerLitre, setPumpDiscountPerLitre] = useState<string>(
    initialExpense?.pumpDiscountPerLitre ? String(initialExpense.pumpDiscountPerLitre) : ''
  );
  const [showPumpDiscount, setShowPumpDiscount] = useState<boolean>(
    Boolean(initialExpense?.pumpDiscountPerLitre && initialExpense.pumpDiscountPerLitre > 0)
  );
  const [isFullTank, setIsFullTank] = useState<boolean>(
    initialExpense?.isFullTank !== undefined ? initialExpense.isFullTank : true
  );
  const [missedFillUp, setMissedFillUp] = useState<boolean>(Boolean(initialExpense?.missedFillUp));
  const [fuelGrade, setFuelGrade] = useState<FuelGrade>(
    initialExpense?.fuelGrade ||
      vehicles.find((v) => v.id === initialVehId)?.fuelType ||
      'Regular'
  );
  const [towing, setTowing] = useState<boolean>(Boolean(initialExpense?.towing));
  const [trailerId, setTrailerId] = useState<string>(initialExpense?.trailerId || '');
  const [isOffRoad, setIsOffRoad] = useState<boolean>(Boolean(initialExpense?.isOffRoad));
  const [subCategory, setSubCategory] = useState<string>(
    initialExpense?.subCategory ||
      defaultSubCategory ||
      (resolvedInitialType === 'maintenance'
        ? 'Oil Change'
        : resolvedInitialType === 'insurance'
        ? 'Insurance'
        : 'Parking/Tolls')
  );
  const [selectedPlanIds, setSelectedPlanIds] = useState<string[]>(
    initialExpense?.maintenancePlanIds || []
  );
  const [selectedIssueIds, setSelectedIssueIds] = useState<string[]>(preselectedIssueIds || []);
  const [coverageMonths, setCoverageMonths] = useState<string>(
    initialExpense?.coverageMonths ? String(initialExpense.coverageMonths) : ''
  );
  const [nextDueOdometer, setNextDueOdometer] = useState<string>(
    initialExpense?.type === 'maintenance' && initialExpense?.nextDueOdometer
      ? String(initialExpense.nextDueOdometer)
      : ''
  );
  const [nextDueDate, setNextDueDate] = useState<string>(
    initialExpense && initialExpense.type !== 'fuel' ? initialExpense.nextDueDate || '' : ''
  );
  const [warrantyExpires, setWarrantyExpires] = useState<string>(
    initialExpense?.type === 'maintenance' ? initialExpense?.warrantyExpires || '' : ''
  );
  const [showIntervalSection, setShowIntervalSection] = useState<boolean>(
    Boolean(
      initialExpense?.type === 'maintenance' &&
        (initialExpense.nextDueOdometer ||
          initialExpense.nextDueDate ||
          initialExpense.warrantyExpires)
    )
  );
  const [vendor, setVendor] = useState<string>(initialExpense?.vendor || '');
  const [brand, setBrand] = useState<string>(initialExpense?.brand || '');
  const [latitude, setLatitude] = useState<string>(
    initialExpense?.latitude !== undefined ? String(initialExpense.latitude) : ''
  );
  const [longitude, setLongitude] = useState<string>(
    initialExpense?.longitude !== undefined ? String(initialExpense.longitude) : ''
  );
  const [gpsAccuracy, setGpsAccuracy] = useState<number | null>(null);
  const [gpsState, setGpsState] = useState<GpsState>(
    initialExpense?.latitude !== undefined && initialExpense?.longitude !== undefined
      ? 'locked'
      : 'idle'
  );
  const [gpsHint, setGpsHint] = useState<string | null>(null);
  const [showLocationOverride, setShowLocationOverride] = useState<boolean>(false);
  const [showRawCoords, setShowRawCoords] = useState<boolean>(false);
  const [overrideCity, setOverrideCity] = useState<string>(() => {
    if (initialExpense?.latitude !== undefined && initialExpense?.longitude !== undefined) {
      const resolved = resolveCoordinatesOffline(initialExpense.latitude, initialExpense.longitude);
      if (resolved) return resolved.city;
    }
    return '';
  });
  const [overrideRegion, setOverrideRegion] = useState<string>(() => {
    if (initialExpense?.latitude !== undefined && initialExpense?.longitude !== undefined) {
      const resolved = resolveCoordinatesOffline(initialExpense.latitude, initialExpense.longitude);
      if (resolved) return resolved.region;
    }
    return '';
  });
  const [overrideLabel, setOverrideLabel] = useState<string | null>(() => {
    if (initialExpense?.latitude !== undefined && initialExpense?.longitude !== undefined) {
      const resolved = resolveCoordinatesOffline(initialExpense.latitude, initialExpense.longitude);
      if (resolved) return resolved.label;
    }
    return null;
  });
  const [lookingUpLocation, setLookingUpLocation] = useState<boolean>(false);
  const [relookingUpCoords, setRelookingUpCoords] = useState<boolean>(false);
  const [overrideStatusMsg, setOverrideStatusMsg] = useState<string | null>(null);
  const [notes, setNotes] = useState<string>(initialExpense?.notes || defaultNotes || '');
  const [tripId, setTripId] = useState<string>(initialExpense?.tripId || '');
  const [tripTouchedByUser, setTripTouchedByUser] = useState<boolean>(Boolean(initialExpense));
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Receipt AI Scan & Offline Attachment state
  const [scanningReceipt, setScanningReceipt] = useState(false);
  const [scanError, setScanError] = useState<string | null>(null);
  const [reviewOpen, setReviewOpen] = useState(false);
  const [reviewFile, setReviewFile] = useState<PreparedReceiptFile | null>(null);
  const [reviewExtracted, setReviewExtracted] = useState<ScannedReceiptData | null>(null);
  const [reviewScanMode, setReviewScanMode] = useState<'ai' | 'manual'>('ai');
  const [reviewNotice, setReviewNotice] = useState<string | null>(null);
  const [manualAttachments, setManualAttachments] = useState<PreparedReceiptFile[]>([]);

  const editedPairRef = useRef<FuelCalcField[]>(['litres', 'pricePerLitre']);
  const autoGpsRequestedRef = useRef<boolean>(false);

  // Cleanup object URLs on unmount
  useEffect(() => {
    return () => {
      if (reviewFile?.previewUrl) URL.revokeObjectURL(reviewFile.previewUrl);
      for (const att of manualAttachments) {
        if (att.previewUrl) URL.revokeObjectURL(att.previewUrl);
      }
    };
  }, [reviewFile, manualAttachments]);

  const closeReviewDrawer = useCallback(() => {
    setReviewOpen(false);
    setReviewFile((prev) => {
      if (prev?.previewUrl) URL.revokeObjectURL(prev.previewUrl);
      return null;
    });
    setReviewExtracted(null);
    setReviewNotice(null);
  }, []);

  const canAiScan =
    mode === 'synced' && Boolean(profile.householdId || profile.householdPin) && isOnline;

  const handleReceiptSelectedForScan = useCallback(
    async (event: React.ChangeEvent<HTMLInputElement>) => {
      const rawFile = event.target.files?.[0];
      event.target.value = '';
      if (!rawFile) return;

      setScanError(null);
      setScanningReceipt(true);

      try {
        const prepared = await prepareReceiptFile(rawFile);

        if (!canAiScan) {
          setReviewFile(prepared);
          setReviewExtracted(null);
          setReviewScanMode('manual');
          setReviewNotice(
            !isOnline
              ? 'Offline mode — receipt attached locally without AI scanning. Enter the details below and click Approve & Save to queue upload.'
              : 'Demo / Local mode — receipt attached without AI scanning. Connect a Household PIN in Settings to enable Gemini AI extraction.'
          );
          setReviewOpen(true);
          return;
        }

        try {
          const extracted = await scanReceipt(prepared.file);
          setReviewFile(prepared);
          setReviewExtracted(extracted);
          setReviewScanMode('ai');
          setReviewNotice(null);
          setReviewOpen(true);
        } catch (aiErr) {
          setReviewFile(prepared);
          setReviewExtracted(null);
          setReviewScanMode('manual');
          setReviewNotice(
            `AI scan unavailable (${
              aiErr instanceof Error ? aiErr.message : 'network error'
            }). Your receipt is attached — enter the fields manually and click Approve & Save.`
          );
          setReviewOpen(true);
        }
      } catch (prepErr) {
        setScanError(prepErr instanceof Error ? prepErr.message : 'Could not read receipt file.');
      } finally {
        setScanningReceipt(false);
      }
    },
    [canAiScan, isOnline, scanReceipt]
  );

  const handleManualAttachmentChange = useCallback(
    async (event: React.ChangeEvent<HTMLInputElement>) => {
      const rawFiles = event.target.files ? Array.from(event.target.files) : [];
      event.target.value = '';
      if (rawFiles.length === 0) return;
      setErrorMsg(null);
      try {
        const preparedList: PreparedReceiptFile[] = [];
        for (const rawFile of rawFiles) {
          preparedList.push(await prepareReceiptFile(rawFile));
        }
        setManualAttachments((prev) => [...prev, ...preparedList]);
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : 'Could not attach file.');
      }
    },
    []
  );

  const removeManualAttachment = useCallback((idx: number) => {
    setManualAttachments((prev) => {
      const target = prev[idx];
      if (target?.previewUrl) URL.revokeObjectURL(target.previewUrl);
      return prev.filter((_, i) => i !== idx);
    });
  }, []);

  const requestGpsFix = useCallback(
    (isManualTrigger = false) => {
      if (typeof navigator === 'undefined' || !navigator.geolocation) {
        setGpsState('unavailable');
        setShowLocationOverride(true);
        setGpsHint(
          isManualTrigger
            ? 'Location services are unavailable — enter City & Province below to set location.'
            : 'GPS unavailable — enter City & Province below if you want to tag location.'
        );
        return;
      }

      setGpsState('locating');
      setGpsHint(null);
      setOverrideStatusMsg(null);

      navigator.geolocation.getCurrentPosition(
        (pos) => {
          const lat = Number(pos.coords.latitude.toFixed(6));
          const lon = Number(pos.coords.longitude.toFixed(6));
          setLatitude(String(lat));
          setLongitude(String(lon));
          setGpsAccuracy(
            Number.isFinite(pos.coords.accuracy) ? Math.round(pos.coords.accuracy) : null
          );
          const offline = resolveCoordinatesOffline(lat, lon);
          if (offline) {
            setOverrideCity(offline.city);
            setOverrideRegion(offline.region);
            setOverrideLabel(offline.label);
          } else {
            setOverrideLabel(null);
            if (isOnline) {
              void resolveCoordinatesToPlace(lat, lon, { allowOnline: true }).then((online) => {
                if (online) {
                  setOverrideCity(online.city);
                  setOverrideRegion(online.region);
                  setOverrideLabel(online.label);
                }
              });
            }
          }
          setGpsState('locked');
          setGpsHint(null);
        },
        (err) => {
          setGpsState('unavailable');
          setShowLocationOverride(true);
          setGpsHint(
            err.code === err.PERMISSION_DENIED
              ? 'GPS permission denied — enter City & Province below to override location.'
              : 'Could not acquire GPS fix — enter City & Province below to set location.'
          );
        },
        {
          enableHighAccuracy: true,
          timeout: 9000,
          maximumAge: 60_000,
        }
      );
    },
    [isOnline]
  );

  // Auto-prepopulate GPS when starting a fresh daily entry
  useEffect(() => {
    if (initialExpense || !autoCaptureGps || autoGpsRequestedRef.current) return;
    autoGpsRequestedRef.current = true;
    requestGpsFix(false);
  }, [initialExpense, autoCaptureGps, requestGpsFix]);

  // Keep new entries locked to global activeVehicleId
  useEffect(() => {
    if (initialExpense) return;
    const nextId = defaultVehicleId || activeVehicleId || activeVehicles[0]?.id || '';
    if (nextId && nextId !== vehicleId) {
      setVehicleId(nextId);
    }
  }, [initialExpense, defaultVehicleId, activeVehicleId, activeVehicles, vehicleId]);

  // Report unsaved form edits so the global vehicle-switch modal highlights them
  useEffect(() => {
    if (initialExpense) return;
    const dirty = Boolean(
      odometer.trim() ||
        totalCost.trim() ||
        litres.trim() ||
        vendor.trim() ||
        notes.trim() ||
        manualAttachments.length > 0
    );
    setHasUnsavedFormChanges(dirty);
    return () => setHasUnsavedFormChanges(false);
  }, [
    initialExpense,
    odometer,
    totalCost,
    litres,
    vendor,
    notes,
    manualAttachments.length,
    setHasUnsavedFormChanges,
  ]);

  // Suggest default fuel grade when switching vehicle on a new entry
  useEffect(() => {
    if (initialExpense) return;
    const veh = vehicles.find((v) => v.id === vehicleId);
    if (veh) setFuelGrade(veh.fuelType);
  }, [vehicleId, vehicles, initialExpense]);

  const selectedVehicle = useMemo(
    () => allFleetVehicles.find((v) => v.id === vehicleId) || null,
    [allFleetVehicles, vehicleId]
  );

  const vehiclePlans = useMemo(
    () =>
      maintenancePlans
        .filter((p) => p.vehicleId === vehicleId && p.isEnabled)
        .sort((a, b) => a.title.localeCompare(b.title)),
    [maintenancePlans, vehicleId]
  );

  const openIssuesForVehicle = useMemo(
    () =>
      vehicleIssues.filter(
        (i) =>
          i.vehicleId === vehicleId &&
          (isUnresolvedIssueStatus(i.status) || selectedIssueIds.includes(i.id))
      ),
    [vehicleIssues, vehicleId, selectedIssueIds]
  );

  const existingAttachmentCount = useMemo(
    () => (initialExpense ? getEntityAttachments('expense', initialExpense.id).length : 0),
    [initialExpense, getEntityAttachments]
  );

  const vehicleTrips = useMemo(
    () => trips.filter((t) => t.vehicleId === vehicleId),
    [trips, vehicleId]
  );

  const activeTripForVehicle = useMemo(
    () => vehicleTrips.find((t) => t.status === 'active') || null,
    [vehicleTrips]
  );

  useEffect(() => {
    if (initialExpense) return;
    if (type !== 'fuel' && type !== 'operating') {
      return;
    }
    if (!tripTouchedByUser) {
      setTripId(activeTripForVehicle?.id || '');
    } else if (tripId && !vehicleTrips.some((t) => t.id === tripId)) {
      setTripId(activeTripForVehicle?.id || '');
      setTripTouchedByUser(false);
    }
  }, [initialExpense, type, activeTripForVehicle, tripTouchedByUser, tripId, vehicleTrips]);

  const knownVendors = useMemo(() => {
    const set = new Set<string>();
    for (const e of expenses) {
      if (e.vendor?.trim()) set.add(e.vendor.trim());
    }
    return Array.from(set).sort().slice(0, 40);
  }, [expenses]);

  const knownBrands = useMemo(() => {
    const set = new Set<string>(NORTH_AMERICAN_FUEL_BRANDS);
    for (const e of expenses) {
      if (e.brand?.trim()) set.add(e.brand.trim());
    }
    return Array.from(set).sort();
  }, [expenses]);

  const nearbyStation = useMemo(() => {
    if (initialExpense) return null;
    const latNum = parseFloat(latitude);
    const lonNum = parseFloat(longitude);
    if (!Number.isFinite(latNum) || !Number.isFinite(lonNum)) return null;
    const match = findNearestLoggedStation(latNum, lonNum, expenses, 250);
    if (!match) return null;
    if (vendor.trim() === match.vendor && (!match.brand || brand.trim() === match.brand)) {
      return null;
    }
    return match;
  }, [initialExpense, latitude, longitude, expenses, vendor, brand]);

  const handleSetNow = useCallback(() => {
    setDate(getLocalDateString());
    setTime(getLocalTimeString());
  }, []);

  const handleClearGps = useCallback(() => {
    setLatitude('');
    setLongitude('');
    setGpsAccuracy(null);
    setGpsState('idle');
    setGpsHint(null);
    setOverrideCity('');
    setOverrideRegion('');
    setOverrideLabel(null);
    setOverrideStatusMsg(null);
  }, []);

  const locationSuggestions = useMemo(() => {
    if (!showLocationOverride) return [];
    const q = overrideCity.trim();
    if (q.length < 2 && !overrideRegion.trim()) return [];
    return searchLocationCatalog(q, overrideRegion, 6);
  }, [showLocationOverride, overrideCity, overrideRegion]);

  const applyKnownLocationOverride = useCallback((loc: KnownLocation) => {
    const label = formatLocationLabel(loc.city, loc.region);
    setLatitude(loc.lat.toFixed(6));
    setLongitude(loc.lon.toFixed(6));
    setGpsAccuracy(null);
    setGpsState('override');
    setGpsHint(null);
    setOverrideCity(loc.city);
    setOverrideRegion(loc.region);
    setOverrideLabel(label);
    setOverrideStatusMsg(`Location set to ${label}`);
  }, []);

  const handleResolveCityProvince = useCallback(async () => {
    const cityTrim = overrideCity.trim();
    const regionTrim = overrideRegion.trim();
    if (!cityTrim) {
      setOverrideStatusMsg('Enter a city (e.g. Hope) and province/state (e.g. BC).');
      return;
    }

    setOverrideStatusMsg(null);
    const offlineMatch = resolveCityProvinceOffline(cityTrim, regionTrim);
    if (offlineMatch) {
      setLatitude(offlineMatch.latitude.toFixed(6));
      setLongitude(offlineMatch.longitude.toFixed(6));
      setGpsAccuracy(null);
      setGpsState('override');
      setGpsHint(null);
      setOverrideCity(offlineMatch.city);
      setOverrideRegion(offlineMatch.region);
      setOverrideLabel(offlineMatch.label);
      setOverrideStatusMsg(`Recognized ${offlineMatch.label} (offline catalog)`);
      return;
    }

    if (!isOnline) {
      setOverrideStatusMsg(
        'Not in offline city catalog while offline — pick a nearby city from suggestions or enter raw coordinates below.'
      );
      setShowRawCoords(true);
      return;
    }

    setLookingUpLocation(true);
    try {
      const onlineMatch = await lookupCityProvinceOnline(cityTrim, regionTrim);
      if (onlineMatch) {
        setLatitude(onlineMatch.latitude.toFixed(6));
        setLongitude(onlineMatch.longitude.toFixed(6));
        setGpsAccuracy(null);
        setGpsState('override');
        setGpsHint(null);
        setOverrideCity(onlineMatch.city);
        setOverrideRegion(onlineMatch.region);
        setOverrideLabel(onlineMatch.label);
        setOverrideStatusMsg(`Recognized ${onlineMatch.label}`);
      } else {
        setOverrideStatusMsg(
          'Could not find that city/province — check spelling, pick a nearby city, or enter raw coordinates below.'
        );
      }
    } finally {
      setLookingUpLocation(false);
    }
  }, [overrideCity, overrideRegion, isOnline]);

  const handleRelookupPlaceName = useCallback(async () => {
    const latNum = parseFloat(latitude);
    const lonNum = parseFloat(longitude);
    if (!Number.isFinite(latNum) || !Number.isFinite(lonNum)) {
      setGpsHint('Enter valid latitude and longitude coordinates first.');
      return;
    }

    setRelookingUpCoords(true);
    setGpsHint(null);
    setOverrideStatusMsg(null);
    try {
      const resolved = await resolveCoordinatesToPlace(latNum, lonNum, {
        allowOnline: isOnline,
        skipCache: true,
      });
      if (resolved) {
        setOverrideCity(resolved.city);
        setOverrideRegion(resolved.region);
        setOverrideLabel(resolved.label);
        const sourceTag = resolved.source === 'catalog' ? 'offline catalog' : 'OpenStreetMap';
        const statusMsg = `Resolved to ${resolved.label} (${sourceTag})`;
        setOverrideStatusMsg(statusMsg);
        setGpsHint(statusMsg);
        if (!vendor.trim() || isRawCoordinateLabel(vendor)) {
          setVendor(resolved.label);
        }
      } else {
        const missMsg = isOnline
          ? 'No place name found for these coordinates — pick a nearby city or type a custom label below.'
          : 'No community matched within 25 km offline — pick a city below or retry when online.';
        setOverrideStatusMsg(missMsg);
        setGpsHint(missMsg);
        setShowLocationOverride(true);
      }
    } finally {
      setRelookingUpCoords(false);
    }
  }, [latitude, longitude, isOnline, vendor]);

  const handleTypeChange = useCallback(
    (nextType: ExpenseType) => {
      setType(nextType);
      if (nextType === 'maintenance') {
        if (!MAINTENANCE_SUBCATEGORIES.includes(subCategory as never)) {
          setSubCategory('Oil Change');
        }
      } else if (nextType === 'insurance') {
        setSubCategory('Insurance');
        if (!coverageMonths) setCoverageMonths('12');
      } else if (nextType === 'operating') {
        if (
          !INSURANCE_OPERATING_SUBCATEGORIES.includes(subCategory as never) ||
          subCategory === 'Insurance'
        ) {
          setSubCategory('Parking/Tolls');
        }
      }
    },
    [subCategory, coverageMonths]
  );

  const latestOdoHint = useMemo(() => {
    const veh = vehicles.find((v) => v.id === vehicleId);
    return getLatestOdometer(expenses, vehicleId, veh?.initialOdometer || 0, tireEvents);
  }, [expenses, vehicles, vehicleId, tireEvents]);

  const handleOdometerChange = useCallback((value: string) => {
    setOdometer(value);
    setOdometerEstimated(false);
    setOdometerEstimateHint(null);
  }, []);

  const handleEstimateOdometer = useCallback(() => {
    if (!vehicleId) return;
    const otherExpenses = expenses.filter(
      (e) => e.vehicleId === vehicleId && !e.deletedAt && e.id !== initialExpense?.id
    );
    const parsedVol = parseFloat(litres);
    const canonicalLitres =
      Number.isFinite(parsedVol) && parsedVol > 0
        ? volumeUnit === 'gal'
          ? parsedVol * US_GALLON_TO_LITRES
          : parsedVol
        : 0;
    const median = getVehicleMedianLPer100Km(
      otherExpenses,
      allFleetVehicles,
      vehicleId
    );
    const estimated = estimateMissingOdometer(date, canonicalLitres, otherExpenses, median);
    if (estimated !== null && estimated > 0) {
      setOdometer(String(estimated));
      setOdometerEstimated(true);
      setOdometerEstimateHint(
        `Estimated ~${estimated.toLocaleString()} km from neighboring entries — mark verified by editing anytime.`
      );
    } else {
      setOdometerEstimateHint(
        'No real odometer readings logged for this vehicle yet — enter a starting reading first.'
      );
    }
  }, [vehicleId, expenses, initialExpense?.id, litres, volumeUnit, allFleetVehicles, date]);

  const fuelAnomalies = useMemo<FuelAnomaly[]>(() => {
    if (type !== 'fuel' || !vehicleId) return [];
    const parsedOdo = odometer.trim() ? parseFloat(odometer) : 0;
    const parsedRawVol = parseFloat(litres);
    const canonicalLitres =
      Number.isFinite(parsedRawVol) && parsedRawVol > 0
        ? volumeUnit === 'gal'
          ? Number((parsedRawVol * US_GALLON_TO_LITRES).toFixed(3))
          : Number(parsedRawVol.toFixed(3))
        : 0;
    const parsedInputCost = parseFloat(totalCost);
    const parsedFx = currency === 'USD' ? parseFloat(exchangeRateToCad) : 1;
    const fx = Number.isFinite(parsedFx) && parsedFx > 0 ? parsedFx : 1.38;
    const canonicalCostCad =
      Number.isFinite(parsedInputCost) && parsedInputCost >= 0
        ? currency === 'USD'
          ? Number((parsedInputCost * fx).toFixed(2))
          : Number(parsedInputCost.toFixed(2))
        : 0;
    const parsedDiscount = pumpDiscountPerLitre.trim() ? parseFloat(pumpDiscountPerLitre) : 0;
    const validDiscount = Number.isFinite(parsedDiscount) && parsedDiscount > 0 ? parsedDiscount : 0;
    const parsedRawPrice = parseFloat(pricePerLitre);
    const canonicalPriceCad =
      Number.isFinite(parsedRawPrice) && parsedRawPrice > 0
        ? Number(
            (
              (parsedRawPrice * (currency === 'USD' ? fx : 1)) /
              (volumeUnit === 'gal' ? US_GALLON_TO_LITRES : 1)
            ).toFixed(4)
          )
        : canonicalLitres > 0 && canonicalCostCad > 0
        ? Number((canonicalCostCad / canonicalLitres + validDiscount).toFixed(4))
        : undefined;

    if (parsedOdo <= 0 && canonicalLitres <= 0 && canonicalCostCad <= 0 && !canonicalPriceCad) {
      return [];
    }

    const candidateId = '__form_candidate__';
    const candidate: Expense = {
      id: candidateId,
      vehicleId,
      date: date || getLocalDateString(),
      ...(time.trim() ? { time: time.trim() } : {}),
      type: 'fuel',
      odometer: Number.isFinite(parsedOdo) && parsedOdo > 0 ? Math.round(parsedOdo) : 0,
      ...(odometerEstimated ? { odometerEstimated: true } : {}),
      totalCost: canonicalCostCad,
      currency,
      litres: canonicalLitres > 0 ? canonicalLitres : undefined,
      pricePerLitre: canonicalPriceCad,
      ...(validDiscount > 0 ? { pumpDiscountPerLitre: validDiscount } : {}),
      isFullTank,
      missedFillUp,
      fuelGrade,
      towing,
      isOffRoad,
      vendor: vendor.trim(),
      notes: '',
      submittedBy: driverDisplayName,
      createdAt: '',
      updatedAt: '',
      syncStatus: 'pending',
    };

    const peerExpenses = expenses.filter(
      (e) => e.vehicleId === vehicleId && !e.deletedAt && e.id !== initialExpense?.id
    );
    const anomalyMap = detectFuelAnomalies([...peerExpenses, candidate], allFleetVehicles);
    const rawFlags = anomalyMap.get(candidateId) || [];

    return rawFlags.filter((flag) => {
      if (flag.code === 'odometer_estimated') return false;
      if (flag.code === 'zero_volume' && litres.trim() === '') return false;
      if (flag.code === 'odometer_regression' && odometer.trim() === '') return false;
      if (
        (flag.code === 'price_low' || flag.code === 'price_high') &&
        pricePerLitre.trim() === '' &&
        totalCost.trim() === ''
      ) {
        return false;
      }
      return true;
    });
  }, [
    type,
    vehicleId,
    odometer,
    odometerEstimated,
    litres,
    volumeUnit,
    totalCost,
    currency,
    exchangeRateToCad,
    pumpDiscountPerLitre,
    pricePerLitre,
    date,
    time,
    isFullTank,
    missedFillUp,
    fuelGrade,
    towing,
    isOffRoad,
    vendor,
    driverDisplayName,
    expenses,
    initialExpense?.id,
    allFleetVehicles,
  ]);

  const handleFuelNumberChange = useCallback(
    (field: FuelCalcField, raw: string) => {
      const nextPair = [field, ...editedPairRef.current.filter((f) => f !== field)].slice(
        0,
        2
      ) as FuelCalcField[];
      editedPairRef.current = nextPair;

      const lStr = field === 'litres' ? raw : litres;
      const pStr = field === 'pricePerLitre' ? raw : pricePerLitre;
      const tStr = field === 'totalCost' ? raw : totalCost;

      const target: FuelCalcField = (
        ['litres', 'pricePerLitre', 'totalCost'] as FuelCalcField[]
      ).find((f) => !nextPair.includes(f))!;

      const next = calculateFuelTriFields({
        litres: lStr,
        pricePerLitre: pStr,
        totalCost: tStr,
        pumpDiscountPerLitre,
        volumeUnit,
        currency,
        exchangeRateToCad,
        target,
      });

      setLitres(next.litres);
      setPricePerLitre(next.pricePerLitre);
      setTotalCost(next.totalCost);
    },
    [litres, pricePerLitre, totalCost, pumpDiscountPerLitre, volumeUnit, currency, exchangeRateToCad]
  );

  const handlePumpDiscountChange = useCallback(
    (raw: string) => {
      setPumpDiscountPerLitre(raw);
      const next = calculateFuelTriFields({
        litres,
        pricePerLitre,
        totalCost,
        pumpDiscountPerLitre: raw,
        volumeUnit,
        currency,
        exchangeRateToCad,
        target: 'totalCost',
      });
      if (next.totalCost !== totalCost) {
        setTotalCost(next.totalCost);
      }
    },
    [litres, pricePerLitre, totalCost, volumeUnit, currency, exchangeRateToCad]
  );

  const handleTogglePumpDiscount = useCallback(
    (enabled: boolean) => {
      setShowPumpDiscount(enabled);
      if (!enabled && pumpDiscountPerLitre !== '') {
        handlePumpDiscountChange('');
      }
    },
    [handlePumpDiscountChange, pumpDiscountPerLitre]
  );

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    if (!vehicleId) {
      setErrorMsg('Select a vehicle first.');
      return;
    }

    const parsedInputCost = parseFloat(totalCost);
    if (!Number.isFinite(parsedInputCost) || parsedInputCost < 0) {
      setErrorMsg(`Enter a valid total cost (${currency}).`);
      return;
    }

    const parsedFx = currency === 'USD' ? parseFloat(exchangeRateToCad) : 1;
    if (currency === 'USD' && (!Number.isFinite(parsedFx) || parsedFx <= 0)) {
      setErrorMsg('Enter a valid USD → CAD exchange rate (e.g. 1.38).');
      return;
    }

    const canonicalCostCad =
      currency === 'USD'
        ? Number((parsedInputCost * parsedFx).toFixed(2))
        : Number(parsedInputCost.toFixed(2));

    const parsedOdo = odometer.trim() ? parseFloat(odometer) : 0;
    if (!Number.isFinite(parsedOdo) || parsedOdo < 0) {
      setErrorMsg('Enter a valid odometer reading in km.');
      return;
    }

    const parsedRawVolume = parseFloat(litres);
    const canonicalLitres =
      Number.isFinite(parsedRawVolume) && parsedRawVolume > 0
        ? volumeUnit === 'gal'
          ? Number((parsedRawVolume * US_GALLON_TO_LITRES).toFixed(3))
          : Number(parsedRawVolume.toFixed(3))
        : NaN;

    if (type === 'fuel') {
      if (!Number.isFinite(canonicalLitres) || canonicalLitres <= 0) {
        setErrorMsg(`Enter fuel volume in ${volumeUnit === 'gal' ? 'US gallons' : 'litres'}.`);
        return;
      }
      if (parsedOdo <= 0) {
        setErrorMsg('Enter current odometer (km) to calculate L/100km.');
        return;
      }
    }

    let parsedLat = latitude.trim() ? parseFloat(latitude) : undefined;
    let parsedLon = longitude.trim() ? parseFloat(longitude) : undefined;
    if (parsedLat === undefined && parsedLon === undefined && overrideCity.trim()) {
      const resolved =
        resolveCityProvinceOffline(overrideCity, overrideRegion) ||
        (isOnline ? await lookupCityProvinceOnline(overrideCity, overrideRegion) : null);
      if (resolved) {
        parsedLat = resolved.latitude;
        parsedLon = resolved.longitude;
      }
    }
    if (
      parsedLat !== undefined &&
      (!Number.isFinite(parsedLat) || parsedLat < -90 || parsedLat > 90)
    ) {
      setErrorMsg('Latitude must be between -90 and 90.');
      return;
    }
    if (
      parsedLon !== undefined &&
      (!Number.isFinite(parsedLon) || parsedLon < -180 || parsedLon > 180)
    ) {
      setErrorMsg('Longitude must be between -180 and 180.');
      return;
    }

    const parsedDiscount = pumpDiscountPerLitre.trim() ? parseFloat(pumpDiscountPerLitre) : 0;
    const validDiscount =
      Number.isFinite(parsedDiscount) && parsedDiscount > 0
        ? Number(parsedDiscount.toFixed(4))
        : undefined;

    const parsedRawPrice = parseFloat(pricePerLitre);
    const canonicalPricePerLitreCad =
      Number.isFinite(canonicalLitres) && canonicalLitres > 0
        ? Number.isFinite(parsedRawPrice) && parsedRawPrice > 0
          ? Number(
              (
                (parsedRawPrice * (currency === 'USD' ? parsedFx : 1)) /
                (volumeUnit === 'gal' ? US_GALLON_TO_LITRES : 1)
              ).toFixed(4)
            )
          : Number((canonicalCostCad / canonicalLitres + (validDiscount || 0)).toFixed(4))
        : undefined;

    const parsedMonths = parseInt(coverageMonths, 10);
    const trimmedTime = time.trim();

    let parsedNextDueOdo: number | undefined;
    if (type === 'maintenance' && nextDueOdometer.trim() !== '') {
      const rawNextOdo = Number(nextDueOdometer.trim());
      if (!Number.isInteger(rawNextOdo) || rawNextOdo < 1) {
        setErrorMsg('Next Service Due Odometer must be a positive whole number (km).');
        return;
      }
      parsedNextDueOdo = rawNextOdo;
    }

    const trimmedNextDueDate = type !== 'fuel' ? nextDueDate.trim() : '';
    const trimmedWarrantyExpires = type === 'maintenance' ? warrantyExpires.trim() : '';

    const draft: ExpenseDraft = {
      vehicleId,
      date,
      ...(trimmedTime && /^[0-2][0-9]:[0-5][0-9]$/.test(trimmedTime) ? { time: trimmedTime } : {}),
      type,
      odometer: Math.round(parsedOdo),
      ...(odometerEstimated ? { odometerEstimated: true } : {}),
      totalCost: canonicalCostCad,
      currency,
      ...(currency === 'USD'
        ? {
            originalTotalCost: Number(parsedInputCost.toFixed(2)),
            exchangeRateToCad: Number(parsedFx.toFixed(4)),
          }
        : {}),
      vendor: vendor.trim(),
      ...(brand.trim() ? { brand: brand.trim().slice(0, 60) } : {}),
      ...(parsedLat !== undefined ? { latitude: Number(parsedLat.toFixed(6)) } : {}),
      ...(parsedLon !== undefined ? { longitude: Number(parsedLon.toFixed(6)) } : {}),
      notes: notes.trim(),
      submittedBy: initialExpense?.submittedBy || driverDisplayName,
      ...((type === 'fuel' || type === 'operating') && tripId ? { tripId } : {}),
      ...(type === 'fuel'
        ? {
            litres: Number.isFinite(canonicalLitres) ? canonicalLitres : undefined,
            ...(volumeUnit === 'gal' && Number.isFinite(parsedRawVolume)
              ? { originalVolume: Number(parsedRawVolume.toFixed(3)) }
              : {}),
            originalVolumeUnit: volumeUnit,
            pricePerLitre: canonicalPricePerLitreCad,
            ...(validDiscount !== undefined ? { pumpDiscountPerLitre: validDiscount } : {}),
            isFullTank,
            missedFillUp,
            fuelGrade,
            towing,
            ...(towing && trailerId ? { trailerId } : {}),
            isOffRoad,
          }
        : {
            subCategory,
            ...(type === 'maintenance' && selectedPlanIds.length > 0
              ? { maintenancePlanIds: selectedPlanIds }
              : {}),
            ...((type === 'insurance' || type === 'operating') &&
            Number.isFinite(parsedMonths) &&
            parsedMonths >= 1
              ? { coverageMonths: Math.min(60, parsedMonths) }
              : {}),
            ...(type === 'maintenance' && parsedNextDueOdo !== undefined
              ? { nextDueOdometer: parsedNextDueOdo }
              : {}),
            ...(trimmedNextDueDate ? { nextDueDate: trimmedNextDueDate } : {}),
            ...(type === 'maintenance' && trimmedWarrantyExpires
              ? { warrantyExpires: trimmedWarrantyExpires }
              : {}),
          }),
    };

    try {
      setSubmitting(true);
      const attachedFiles = manualAttachments.map((a) => a.file);
      const issuesToResolve =
        type === 'maintenance' && selectedIssueIds.length > 0 ? selectedIssueIds : undefined;
      if (initialExpense) {
        await editExpense(
          initialExpense.id,
          draft,
          attachedFiles.length > 0 ? attachedFiles : null,
          issuesToResolve
        );
      } else {
        await addExpense(
          draft,
          attachedFiles.length > 0 ? attachedFiles : null,
          issuesToResolve
        );
        setHasUnsavedFormChanges(false);
        setDate(getLocalDateString());
        setTime(getLocalTimeString());
        setOdometer('');
        setOdometerEstimated(false);
        setOdometerEstimateHint(null);
        setTotalCost('');
        setLitres('');
        setPricePerLitre('');
        setPumpDiscountPerLitre('');
        setShowPumpDiscount(false);
        setVendor('');
        setBrand('');
        setNotes('');
        setTowing(false);
        setTrailerId('');
        setIsOffRoad(false);
        setIsFullTank(true);
        setMissedFillUp(false);
        setSelectedPlanIds([]);
        setSelectedIssueIds([]);
        setNextDueOdometer('');
        setNextDueDate('');
        setWarrantyExpires('');
        setShowIntervalSection(false);
        setTripTouchedByUser(false);
        setTripId(activeTripForVehicle?.id || '');
        setManualAttachments((prev) => {
          for (const item of prev) {
            if (item.previewUrl) URL.revokeObjectURL(item.previewUrl);
          }
          return [];
        });
        setOverrideCity('');
        setOverrideRegion('');
        setOverrideLabel(null);
        setOverrideStatusMsg(null);
        setShowLocationOverride(false);
        if (autoCaptureGps) {
          requestGpsFix(false);
        } else {
          setLatitude('');
          setLongitude('');
          setGpsAccuracy(null);
          setGpsState('idle');
        }
      }
      onSuccess?.();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not save expense.');
    } finally {
      setSubmitting(false);
    }
  };

  const hasCoords =
    latitude.trim() !== '' &&
    longitude.trim() !== '' &&
    Number.isFinite(parseFloat(latitude)) &&
    Number.isFinite(parseFloat(longitude));

  const recognizedLocationLabel = useMemo(() => {
    if (overrideLabel && hasCoords) return overrideLabel;
    if (!hasCoords) return null;
    const resolved = resolveCoordinatesOffline(parseFloat(latitude), parseFloat(longitude));
    return resolved ? resolved.label : null;
  }, [overrideLabel, hasCoords, latitude, longitude]);

  return {
    allFleetVehicles,
    vehicles,
    trailers,
    selectedVehicle,
    vehicleId,
    setVehicleId,
    type,
    handleTypeChange,
    date,
    setDate,
    time,
    setTime,
    handleSetNow,
    odometer,
    setOdometer,
    handleOdometerChange,
    odometerEstimated,
    setOdometerEstimated,
    odometerEstimateHint,
    handleEstimateOdometer,
    fuelAnomalies,
    latestOdoHint,
    currency,
    setCurrency,
    exchangeRateToCad,
    setExchangeRateToCad,
    totalCost,
    setTotalCost,
    volumeUnit,
    setVolumeUnit,
    litres,
    pricePerLitre,
    handleFuelNumberChange,
    pumpDiscountPerLitre,
    setPumpDiscountPerLitre: handlePumpDiscountChange,
    showPumpDiscount,
    setShowPumpDiscount: handleTogglePumpDiscount,
    isFullTank,
    setIsFullTank,
    missedFillUp,
    setMissedFillUp,
    fuelGrade,
    setFuelGrade,
    towing,
    setTowing,
    trailerId,
    setTrailerId,
    isOffRoad,
    setIsOffRoad,
    subCategory,
    setSubCategory,
    vehiclePlans,
    selectedPlanIds,
    setSelectedPlanIds,
    openIssuesForVehicle,
    selectedIssueIds,
    setSelectedIssueIds,
    coverageMonths,
    setCoverageMonths,
    nextDueOdometer,
    setNextDueOdometer,
    nextDueDate,
    setNextDueDate,
    warrantyExpires,
    setWarrantyExpires,
    showIntervalSection,
    setShowIntervalSection,
    vendor,
    setVendor,
    brand,
    setBrand,
    knownVendors,
    knownBrands,
    latitude,
    setLatitude,
    longitude,
    setLongitude,
    gpsAccuracy,
    setGpsAccuracy,
    gpsState,
    setGpsState,
    gpsHint,
    hasCoords,
    recognizedLocationLabel,
    showLocationOverride,
    setShowLocationOverride,
    showRawCoords,
    setShowRawCoords,
    overrideCity,
    setOverrideCity,
    overrideRegion,
    setOverrideRegion,
    overrideLabel,
    setOverrideLabel,
    lookingUpLocation,
    relookingUpCoords,
    overrideStatusMsg,
    setOverrideStatusMsg,
    locationSuggestions,
    nearbyStation,
    requestGpsFix,
    handleClearGps,
    applyKnownLocationOverride,
    handleResolveCityProvince,
    handleRelookupPlaceName,
    notes,
    setNotes,
    tripId,
    setTripId,
    tripTouchedByUser,
    setTripTouchedByUser,
    vehicleTrips,
    activeTripForVehicle,
    submitting,
    errorMsg,
    canAiScan,
    scanningReceipt,
    scanError,
    reviewOpen,
    reviewFile,
    reviewExtracted,
    reviewScanMode,
    reviewNotice,
    closeReviewDrawer,
    handleReceiptSelectedForScan,
    manualAttachments,
    existingAttachmentCount,
    handleManualAttachmentChange,
    removeManualAttachment,
    handleSubmit,
  };
}
