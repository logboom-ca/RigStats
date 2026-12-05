import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Camera,
  Caravan,
  Check,
  ChevronDown,
  ChevronUp,
  Clock,
  Crosshair,
  FileText,
  FileUp,
  Fuel,
  Loader2,
  MapPin,
  Mountain,
  Paperclip,
  Receipt,
  RefreshCw,
  Route,
  Search,
  ShieldCheck,
  Sparkles,
  Truck,
  Wrench,
  X,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { IsoDateInput } from './IsoDateInput';
import { ReceiptReviewDrawer } from './ReceiptReviewDrawer';
import { formatPricePerLitre, getLatestOdometer } from '../utils/calculations';
import { prepareReceiptFile, type PreparedReceiptFile } from '../utils/receiptMedia';
import {
  findNearestLoggedStation,
  formatCoordinates,
  getLocalDateString,
  getLocalTimeString,
} from '../utils/telemetry';
import {
  REGION_OPTIONS,
  formatLocationLabel,
  isRawCoordinateLabel,
  lookupCityProvinceOnline,
  resolveCityProvinceOffline,
  resolveCoordinatesOffline,
  resolveCoordinatesToPlace,
  searchLocationCatalog,
  type KnownLocation,
} from '../data/locationCatalog';
import {
  ACCESSORY_ITEM_PRESETS,
  CONSUMABLE_ITEM_PRESETS,
  CURRENCY_CODES,
  FUEL_GRADES,
  INSURANCE_OPERATING_SUBCATEGORIES,
  ISSUE_SEVERITY_META,
  MAINTENANCE_SUBCATEGORIES,
  NORTH_AMERICAN_FUEL_BRANDS,
  US_GALLON_TO_LITRES,
  getTrailerTypeLabel,
  isUnresolvedIssueStatus,
  type CurrencyCode,
  type Expense,
  type ExpenseDraft,
  type ExpenseType,
  type FuelGrade,
  type ScannedReceiptData,
  type VolumeUnit,
} from '../types';

interface ExpenseFormProps {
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

type FuelCalcField = 'litres' | 'pricePerLitre' | 'totalCost';
type GpsState = 'idle' | 'locating' | 'locked' | 'override' | 'unavailable';

export const ExpenseForm: React.FC<ExpenseFormProps> = ({
  initialExpense,
  defaultVehicleId,
  defaultType,
  defaultSubCategory,
  defaultNotes,
  preselectedIssueIds,
  compact = false,
  onSuccess,
  onCancel,
}) => {
  const {
    vehicles: allFleetVehicles,
    motorizedVehicles: vehicles,
    trailers,
    activeVehicleId,
    expenses,
    trips,
    tireEvents,
    maintenancePlans,
    vehicleIssues,
    mode,
    profile,
    isOnline,
    driverDisplayName,
    autoCaptureGps,
    addExpense,
    editExpense,
    scanReceipt,
    getEntityAttachments,
    setHasUnsavedFormChanges,
  } = useApp();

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
  const [selectedIssueIds, setSelectedIssueIds] = useState<string[]>(
    preselectedIssueIds || []
  );
  const [coverageMonths, setCoverageMonths] = useState<string>(
    initialExpense?.coverageMonths ? String(initialExpense.coverageMonths) : ''
  );
  const [nextDueOdometer, setNextDueOdometer] = useState<string>(
    initialExpense?.type === 'maintenance' && initialExpense?.nextDueOdometer
      ? String(initialExpense.nextDueOdometer)
      : ''
  );
  const [nextDueDate, setNextDueDate] = useState<string>(
    initialExpense?.type === 'maintenance' ? initialExpense?.nextDueDate || '' : ''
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

  const snapInputRef = useRef<HTMLInputElement | null>(null);
  const importInputRef = useRef<HTMLInputElement | null>(null);
  const manualAttachInputRef = useRef<HTMLInputElement | null>(null);

  // Tracks the last two user-edited numeric fuel fields for deterministic bi-directional auto-calc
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

  const handleReceiptSelectedForScan = async (
    event: React.ChangeEvent<HTMLInputElement>
  ) => {
    const rawFile = event.target.files?.[0];
    event.target.value = '';
    if (!rawFile) return;

    setScanError(null);
    setScanningReceipt(true);

    try {
      const prepared = await prepareReceiptFile(rawFile);

      // Can run AI scan when online and connected to a Household session
      const canAiScan =
        mode === 'synced' && Boolean(profile.householdId || profile.householdPin) && isOnline;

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
        // Fallback gracefully to manual review with file attached so user never loses their photo/PDF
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
  };

  const handleManualAttachmentChange = async (
    event: React.ChangeEvent<HTMLInputElement>
  ) => {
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
  };

  const requestGpsFix = useCallback((isManualTrigger = false) => {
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
  }, [isOnline]);

  // Automatically prepopulate GPS when starting a fresh daily entry (controlled by autoCaptureGps preference)
  useEffect(() => {
    if (initialExpense || !autoCaptureGps || autoGpsRequestedRef.current) return;
    autoGpsRequestedRef.current = true;
    requestGpsFix(false);
  }, [initialExpense, autoCaptureGps, requestGpsFix]);

  // Keep new entries locked to the global activeVehicleId
  useEffect(() => {
    if (initialExpense) return;
    const nextId = defaultVehicleId || activeVehicleId || activeVehicles[0]?.id || '';
    if (nextId && nextId !== vehicleId) {
      setVehicleId(nextId);
    }
  }, [initialExpense, defaultVehicleId, activeVehicleId, activeVehicles, vehicleId]);

  // Report unsaved form edits so the global vehicle-switch modal can highlight them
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

  // Auto-preselect the vehicle's active trip on new Fuel/Operating entries unless the user explicitly overrides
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

  // Historical vendor & brand lists for native autocomplete (merged with North American chains)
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

  // Offline nearby-station match purely from the user's own historical GPS logs
  const nearbyStation = useMemo(() => {
    if (initialExpense) return null;
    const latNum = parseFloat(latitude);
    const lonNum = parseFloat(longitude);
    if (!Number.isFinite(latNum) || !Number.isFinite(lonNum)) return null;
    const match = findNearestLoggedStation(latNum, lonNum, expenses, 250);
    if (!match) return null;
    // Hide suggestion once already applied
    if (vendor.trim() === match.vendor && (!match.brand || brand.trim() === match.brand)) {
      return null;
    }
    return match;
  }, [initialExpense, latitude, longitude, expenses, vendor, brand]);

  const handleSetNow = () => {
    setDate(getLocalDateString());
    setTime(getLocalTimeString());
  };

  const handleClearGps = () => {
    setLatitude('');
    setLongitude('');
    setGpsAccuracy(null);
    setGpsState('idle');
    setGpsHint(null);
    setOverrideCity('');
    setOverrideRegion('');
    setOverrideLabel(null);
    setOverrideStatusMsg(null);
  };

  const locationSuggestions = useMemo(() => {
    if (!showLocationOverride) return [];
    const q = overrideCity.trim();
    if (q.length < 2 && !overrideRegion.trim()) return [];
    return searchLocationCatalog(q, overrideRegion, 6);
  }, [showLocationOverride, overrideCity, overrideRegion]);

  const applyKnownLocationOverride = (loc: KnownLocation) => {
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
  };

  const handleResolveCityProvince = async () => {
    const cityTrim = overrideCity.trim();
    const regionTrim = overrideRegion.trim();
    if (!cityTrim) {
      setOverrideStatusMsg('Enter a city (e.g. Hope) and province/state (e.g. BC).');
      return;
    }

    setOverrideStatusMsg(null);
    // 1. Instant offline catalog recognition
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

    // 2. Online lookup fallback for smaller towns not in built-in catalog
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
  };

  const handleRelookupPlaceName = async () => {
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
  };

  // Update default subCategory cleanly when switching category type
  const handleTypeChange = (nextType: ExpenseType) => {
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
  };

  const latestOdoHint = useMemo(() => {
    const veh = vehicles.find((v) => v.id === vehicleId);
    return getLatestOdometer(expenses, vehicleId, veh?.initialOdometer || 0, tireEvents);
  }, [expenses, vehicles, vehicleId, tireEvents]);

  const handleFuelNumberChange = (field: FuelCalcField, raw: string) => {
    const nextPair = [field, ...editedPairRef.current.filter((f) => f !== field)].slice(
      0,
      2
    ) as FuelCalcField[];
    editedPairRef.current = nextPair;

    const lStr = field === 'litres' ? raw : litres;
    const pStr = field === 'pricePerLitre' ? raw : pricePerLitre;
    const tStr = field === 'totalCost' ? raw : totalCost;

    if (field === 'litres') setLitres(raw);
    if (field === 'pricePerLitre') setPricePerLitre(raw);
    if (field === 'totalCost') setTotalCost(raw);

    const lNum = parseFloat(lStr);
    const pNum = parseFloat(pStr);
    const tNum = parseFloat(tStr);

    const target: FuelCalcField = (['litres', 'pricePerLitre', 'totalCost'] as FuelCalcField[]).find(
      (f) => !nextPair.includes(f)
    )!;

    if (target === 'totalCost' && Number.isFinite(lNum) && Number.isFinite(pNum) && lNum >= 0 && pNum >= 0) {
      setTotalCost((lNum * pNum).toFixed(2));
    } else if (
      target === 'pricePerLitre' &&
      Number.isFinite(tNum) &&
      Number.isFinite(lNum) &&
      lNum > 0 &&
      tNum >= 0
    ) {
      setPricePerLitre((tNum / lNum).toFixed(3));
    } else if (
      target === 'litres' &&
      Number.isFinite(tNum) &&
      Number.isFinite(pNum) &&
      pNum > 0 &&
      tNum >= 0
    ) {
      setLitres((tNum / pNum).toFixed(3));
    }
  };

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
          : Number((canonicalCostCad / canonicalLitres).toFixed(4))
        : undefined;

    const parsedDiscount = pumpDiscountPerLitre.trim() ? parseFloat(pumpDiscountPerLitre) : 0;
    const validDiscount =
      Number.isFinite(parsedDiscount) && parsedDiscount > 0
        ? Number(parsedDiscount.toFixed(4))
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

    const trimmedNextDueDate = type === 'maintenance' ? nextDueDate.trim() : '';
    const trimmedWarrantyExpires = type === 'maintenance' ? warrantyExpires.trim() : '';

    const draft: ExpenseDraft = {
      vehicleId,
      date,
      ...(trimmedTime && /^[0-2][0-9]:[0-5][0-9]$/.test(trimmedTime) ? { time: trimmedTime } : {}),
      type,
      odometer: Math.round(parsedOdo),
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
            ...(type === 'maintenance' && trimmedNextDueDate
              ? { nextDueDate: trimmedNextDueDate }
              : {}),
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
        // Reset for rapid next pump entry with fresh local date, time, and GPS readiness
        setHasUnsavedFormChanges(false);
        setDate(getLocalDateString());
        setTime(getLocalTimeString());
        setOdometer('');
        setTotalCost('');
        setLitres('');
        setPricePerLitre('');
        setPumpDiscountPerLitre('');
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

  const inputClass =
    'w-full rounded-lg border border-[#D4CEC2] dark:border-[#343A35] bg-[#FFFFFF] dark:bg-[#1E211F] px-3 sm:px-3.5 text-[#1A1D1A] dark:text-[#F2EFE9] placeholder:text-[#555B55]/60 dark:placeholder:text-[#9FA6A0]/50 focus:outline-none focus:border-[#C96F43] focus:ring-2 focus:ring-[#C96F43]/20 transition-colors';

  const typeOptions: { id: ExpenseType; label: string; Icon: React.FC<{ className?: string }> }[] = [
    { id: 'fuel', label: 'Fuel', Icon: Fuel },
    { id: 'maintenance', label: 'Maint.', Icon: Wrench },
    { id: 'insurance', label: 'Insurance', Icon: ShieldCheck },
    { id: 'operating', label: 'Operating', Icon: Receipt },
  ];

  const subCategories =
    type === 'maintenance' ? MAINTENANCE_SUBCATEGORIES : INSURANCE_OPERATING_SUBCATEGORIES;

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

  return (
    <>
      <form onSubmit={handleSubmit} className="space-y-4">
        {/* AI Photo & PDF Receipt Capture Bar (New Entries) */}
        {!initialExpense && (
          <div className="rounded-xl border border-[#D4CEC2] dark:border-[#343A35] bg-[#EBE7DF]/65 dark:bg-[#181A18]/65 p-3 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-[#1A1D1A] dark:text-[#F2EFE9]">
                <Sparkles className="w-3.5 h-3.5 text-[#C96F43] shrink-0" />
                <span>Scan or Attach Receipt (Photo / PDF)</span>
              </div>
              <span className="text-[11px] text-[#555B55] dark:text-[#9FA6A0]">
                {mode === 'synced' && (profile.householdId || profile.householdPin) && isOnline
                  ? 'AI Review & Approve'
                  : 'Offline / Manual Attach'}
              </span>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <input
                ref={snapInputRef}
                type="file"
                accept="image/*"
                capture="environment"
                onChange={handleReceiptSelectedForScan}
                className="hidden"
              />
              <input
                ref={importInputRef}
                type="file"
                accept="image/*,application/pdf"
                onChange={handleReceiptSelectedForScan}
                className="hidden"
              />
              <button
                type="button"
                disabled={scanningReceipt}
                onClick={() => snapInputRef.current?.click()}
                className="min-h-[44px] inline-flex items-center justify-center gap-2 px-3 rounded-lg bg-[#C96F43] hover:bg-[#B05B32] disabled:opacity-60 text-white text-xs font-semibold transition-colors"
              >
                {scanningReceipt ? (
                  <Loader2 className="w-4 h-4 animate-spin shrink-0" />
                ) : (
                  <Camera className="w-4 h-4 shrink-0" />
                )}
                <span>{scanningReceipt ? 'Scanning…' : 'Snap Receipt'}</span>
              </button>
              <button
                type="button"
                disabled={scanningReceipt}
                onClick={() => importInputRef.current?.click()}
                className="min-h-[44px] inline-flex items-center justify-center gap-2 px-3 rounded-lg border border-[#D4CEC2] dark:border-[#343A35] bg-[#F7F5F0] dark:bg-[#242825] hover:border-[#87968D] disabled:opacity-60 text-xs font-semibold text-[#1A1D1A] dark:text-[#F2EFE9] transition-colors"
              >
                <FileUp className="w-4 h-4 text-[#87968D] shrink-0" />
                <span>Import Photo / PDF</span>
              </button>
            </div>

            {scanError && (
              <p className="text-xs font-medium text-[#C96F43]" role="alert">
                {scanError}
              </p>
            )}
          </div>
        )}

        {/* Active Vehicle Context (Locked to Global Vehicle for New Entries; Editable on Existing) */}
        <div>
          <label className="block text-xs font-medium text-[#555B55] dark:text-[#9FA6A0] mb-1.5">
            Active Vehicle
          </label>
          {allFleetVehicles.length === 0 ? (
            <div className="rounded-lg border border-[#C96F43]/40 bg-[#C96F43]/10 px-3.5 py-2.5 text-xs text-[#C96F43]">
              No vehicles configured for this household yet. Open Fleet to add your first vehicle.
            </div>
          ) : !initialExpense && selectedVehicle ? (
            <div className="flex items-center justify-between gap-2 rounded-lg border border-[#D4CEC2] dark:border-[#343A35] bg-[#EBE7DF]/55 dark:bg-[#181A18]/60 px-3.5 py-2.5">
              <div className="flex items-center gap-2 min-w-0">
                <span
                  className="w-2.5 h-2.5 rounded-full shrink-0"
                  style={{ backgroundColor: selectedVehicle.color }}
                />
                <span className="text-sm font-semibold text-[#1A1D1A] dark:text-[#F2EFE9] truncate">
                  {selectedVehicle.name}
                </span>
                {selectedVehicle.vehicleType === 'trailer' ? (
                  <span className="text-[11px] text-[#555B55] dark:text-[#9FA6A0] shrink-0">
                    · {getTrailerTypeLabel(selectedVehicle.trailerType)}
                  </span>
                ) : selectedVehicle.fuelTankCapacityLitres ? (
                  <span className="text-[11px] font-mono text-[#555B55] dark:text-[#9FA6A0] shrink-0">
                    · {selectedVehicle.fuelTankCapacityLitres}L tank
                  </span>
                ) : null}
              </div>
              <span className="text-[11px] text-[#555B55] dark:text-[#9FA6A0] shrink-0">
                {selectedVehicle.vehicleType === 'trailer' ? 'Trailer asset' : 'Switch in header'}
              </span>
            </div>
          ) : (
            <div
              className={`grid gap-1.5 p-1 rounded-lg bg-[#E3DED4] dark:bg-[#1E211F] ${
                (selectedVehicle?.vehicleType === 'trailer' ? allFleetVehicles : vehicles).length <= 2
                  ? 'grid-cols-2'
                  : 'grid-cols-2 sm:grid-cols-3'
              }`}
            >
              {(selectedVehicle?.vehicleType === 'trailer' ? allFleetVehicles : vehicles).map(
                (veh) => {
                  const active = vehicleId === veh.id;
                  return (
                    <button
                      key={veh.id}
                      type="button"
                      onClick={() => setVehicleId(veh.id)}
                      className={`min-h-[46px] px-2.5 sm:px-3 py-2 rounded-md text-xs sm:text-sm font-medium transition-colors ${
                        active
                          ? 'bg-[#F7F5F0] dark:bg-[#242825] text-[#1A1D1A] dark:text-[#F2EFE9] shadow-xs border border-[#D4CEC2] dark:border-[#343A35]'
                          : 'text-[#555B55] dark:text-[#9FA6A0] hover:text-[#1A1D1A] dark:hover:text-[#F2EFE9]'
                      }`}
                    >
                      <span className="inline-flex items-center justify-center gap-1.5 sm:gap-2 max-w-full">
                        <span
                          className="w-2 h-2 rounded-full shrink-0"
                          style={{ backgroundColor: veh.color }}
                        />
                        <span className="truncate">{veh.name}</span>
                      </span>
                    </button>
                  );
                }
              )}
            </div>
          )}
        </div>

      {/* Expense Category Segmented Tabs */}
      <div>
        <label className="block text-xs font-medium text-[#555B55] dark:text-[#9FA6A0] mb-1.5">
          Transaction Category
        </label>
        <div className="grid grid-cols-4 gap-1 p-1 rounded-lg bg-[#E3DED4] dark:bg-[#1E211F]">
          {typeOptions.map(({ id, label, Icon }) => {
            const active = type === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => handleTypeChange(id)}
                className={`min-h-[44px] flex items-center justify-center gap-1.5 rounded-md px-1.5 sm:px-2 text-xs sm:text-sm font-medium transition-colors whitespace-nowrap ${
                  active
                    ? 'bg-[#C96F43] text-white'
                    : 'text-[#555B55] dark:text-[#9FA6A0] hover:text-[#1A1D1A] dark:hover:text-[#F2EFE9]'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0 hidden sm:inline" />
                <span>{label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Auto-Prepopulated Date, Time & Odometer Row */}
      <div className="grid grid-cols-12 gap-2.5 sm:gap-3">
        <div className="col-span-7 sm:col-span-4">
          <label
            htmlFor="exp-date"
            className="block text-xs font-medium text-[#555B55] dark:text-[#9FA6A0] mb-1.5"
          >
            Date
          </label>
          <IsoDateInput
            id="exp-date"
            required
            ariaLabel="Expense Date (yyyy-mm-dd)"
            value={date}
            onChange={setDate}
            className={`${inputClass} ${compact ? 'h-11 text-base sm:text-sm' : 'h-12 text-base'}`}
          />
        </div>

        <div className="col-span-5 sm:col-span-3">
          <div className="flex items-center justify-between gap-1 mb-1.5">
            <label
              htmlFor="exp-time"
              className="text-xs font-medium text-[#555B55] dark:text-[#9FA6A0] whitespace-nowrap"
            >
              Time
            </label>
            <button
              type="button"
              onClick={handleSetNow}
              className="inline-flex items-center gap-0.5 text-[11px] font-medium text-[#C96F43] hover:underline whitespace-nowrap"
              title="Refresh to current local date & time"
            >
              <Clock className="w-3 h-3" />
              Now
            </button>
          </div>
          <input
            id="exp-time"
            type="time"
            value={time}
            onChange={(e) => setTime(e.target.value)}
            className={`${inputClass} ${compact ? 'h-11 text-base sm:text-sm' : 'h-12 text-base'} font-mono tabular-nums`}
          />
        </div>

        <div className="col-span-12 sm:col-span-5">
          <div className="flex items-center justify-between gap-2 mb-1.5">
            <label
              htmlFor="exp-odo"
              className="text-xs font-medium text-[#555B55] dark:text-[#9FA6A0] whitespace-nowrap"
            >
              Odometer (km)
            </label>
            {latestOdoHint > 0 && !initialExpense && (
              <span className="text-[11px] font-mono tabular-nums text-[#555B55] dark:text-[#9FA6A0] whitespace-nowrap">
                Last {latestOdoHint.toLocaleString()} km
              </span>
            )}
          </div>
          <input
            id="exp-odo"
            type="number"
            inputMode="numeric"
            min="0"
            step="1"
            placeholder={latestOdoHint > 0 ? String(latestOdoHint + 500) : 'e.g. 8450'}
            value={odometer}
            onChange={(e) => setOdometer(e.target.value)}
            className={`${inputClass} ${compact ? 'h-11 text-base sm:text-sm' : 'h-12 text-base'} font-mono tabular-nums`}
          />
        </div>
      </div>

      {/* Inline Non-Blocking Odometer Sanity Warning */}
      {!initialExpense &&
        odometer.trim() !== '' &&
        latestOdoHint > 0 &&
        Number.isFinite(parseFloat(odometer)) &&
        parseFloat(odometer) > 0 &&
        parseFloat(odometer) < latestOdoHint && (
          <div className="flex items-start gap-2 rounded-lg border border-[#C96F43]/40 bg-[#C96F43]/10 px-3 py-2 text-xs text-[#C96F43]">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>
              Entered odometer ({Number(odometer).toLocaleString()} km) is lower than the latest
              logged reading ({latestOdoHint.toLocaleString()} km). Backdated entries are allowed,
              just double-check for typos.
            </span>
          </div>
        )}

      {/* Fuel-Specific Bi-Directional Math Block */}
      {type === 'fuel' ? (
        <div className="space-y-3 pt-1">
          <div className="grid grid-cols-2 sm:grid-cols-12 gap-2.5 sm:gap-3">
            <div className="sm:col-span-4">
              <div className="flex items-center justify-between gap-1 mb-1.5">
                <label
                  htmlFor="exp-litres"
                  className="text-xs font-medium text-[#555B55] dark:text-[#9FA6A0] whitespace-nowrap"
                >
                  Volume ({volumeUnit})
                </label>
                <div className="inline-flex rounded-md bg-[#E3DED4] dark:bg-[#1E211F] p-0.5">
                  {(['L', 'gal'] as const).map((unit) => (
                    <button
                      key={unit}
                      type="button"
                      onClick={() => setVolumeUnit(unit)}
                      className={`px-1.5 py-0.5 rounded text-[10px] font-mono font-semibold transition-colors ${
                        volumeUnit === unit
                          ? 'bg-[#F7F5F0] dark:bg-[#242825] text-[#1A1D1A] dark:text-[#F2EFE9]'
                          : 'text-[#555B55] dark:text-[#9FA6A0]'
                      }`}
                    >
                      {unit}
                    </button>
                  ))}
                </div>
              </div>
              <input
                id="exp-litres"
                type="number"
                inputMode="decimal"
                step="0.001"
                min="0"
                placeholder={volumeUnit === 'gal' ? '19.800' : '74.924'}
                value={litres}
                onChange={(e) => handleFuelNumberChange('litres', e.target.value)}
                className={`${inputClass} ${compact ? 'h-11 text-base sm:text-sm' : 'h-12 text-base'} font-mono tabular-nums`}
              />
            </div>

            <div className="sm:col-span-3">
              <label
                htmlFor="exp-ppl"
                className="block text-xs font-medium text-[#555B55] dark:text-[#9FA6A0] mb-1.5 whitespace-nowrap"
              >
                Price / {volumeUnit} ($)
              </label>
              <input
                id="exp-ppl"
                type="number"
                inputMode="decimal"
                step="0.001"
                min="0"
                placeholder={volumeUnit === 'gal' ? '3.899' : '1.929'}
                value={pricePerLitre}
                onChange={(e) => handleFuelNumberChange('pricePerLitre', e.target.value)}
                className={`${inputClass} ${compact ? 'h-11 text-base sm:text-sm' : 'h-12 text-base'} font-mono tabular-nums`}
              />
            </div>

            <div className="col-span-2 sm:col-span-5">
              <div className="flex items-center justify-between gap-2 mb-1.5">
                <label
                  htmlFor="exp-total"
                  className="text-xs font-medium text-[#555B55] dark:text-[#9FA6A0] whitespace-nowrap"
                >
                  Total Amount
                </label>
                <div className="inline-flex rounded-md bg-[#E3DED4] dark:bg-[#1E211F] p-0.5">
                  {CURRENCY_CODES.map((code) => (
                    <button
                      key={code}
                      type="button"
                      onClick={() => setCurrency(code)}
                      className={`px-2 py-0.5 rounded text-[11px] font-mono font-semibold transition-colors ${
                        currency === code
                          ? 'bg-[#F7F5F0] dark:bg-[#242825] text-[#1A1D1A] dark:text-[#F2EFE9]'
                          : 'text-[#555B55] dark:text-[#9FA6A0]'
                      }`}
                    >
                      {code}
                    </button>
                  ))}
                </div>
              </div>
              <input
                id="exp-total"
                type="number"
                inputMode="decimal"
                step="0.01"
                min="0"
                required
                placeholder="144.53"
                value={totalCost}
                onChange={(e) => handleFuelNumberChange('totalCost', e.target.value)}
                className={`${inputClass} ${compact ? 'h-11 text-base sm:text-sm' : 'h-12 text-base'} font-mono font-semibold tabular-nums`}
              />
            </div>
          </div>

          {/* USD FX Rate + Pump Discount Row */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            {currency === 'USD' && (
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label
                    htmlFor="exp-fx"
                    className="text-[11px] font-medium text-[#555B55] dark:text-[#9FA6A0]"
                  >
                    FX Rate (USD → CAD)
                  </label>
                  {Number.isFinite(parseFloat(totalCost)) &&
                    Number.isFinite(parseFloat(exchangeRateToCad)) &&
                    parseFloat(exchangeRateToCad) > 0 && (
                      <span className="text-[11px] font-mono tabular-nums text-[#87968D]">
                        ≈ ${(parseFloat(totalCost) * parseFloat(exchangeRateToCad)).toFixed(2)} CAD
                      </span>
                    )}
                </div>
                <input
                  id="exp-fx"
                  type="number"
                  inputMode="decimal"
                  step="0.0001"
                  min="0.1"
                  value={exchangeRateToCad}
                  onChange={(e) => setExchangeRateToCad(e.target.value)}
                  className={`${inputClass} h-10 text-xs font-mono tabular-nums`}
                />
              </div>
            )}

            <div className={currency === 'USD' ? '' : 'sm:col-span-2'}>
              <div className="flex items-center justify-between mb-1">
                <label
                  htmlFor="exp-discount"
                  className="text-[11px] font-medium text-[#555B55] dark:text-[#9FA6A0]"
                >
                  Pump Discount ($/L, optional)
                </label>
                {Number.isFinite(parseFloat(pricePerLitre)) &&
                  parseFloat(pricePerLitre) > 0 &&
                  Number.isFinite(parseFloat(pumpDiscountPerLitre)) &&
                  parseFloat(pumpDiscountPerLitre) > 0 && (
                    <span className="text-[11px] font-mono tabular-nums text-[#87968D]">
                      Net{' '}
                      {formatPricePerLitre(
                        Math.max(
                          0,
                          (parseFloat(pricePerLitre) *
                            (currency === 'USD' ? parseFloat(exchangeRateToCad) || 1.38 : 1)) /
                            (volumeUnit === 'gal' ? US_GALLON_TO_LITRES : 1) -
                            parseFloat(pumpDiscountPerLitre)
                        )
                      )}
                    </span>
                  )}
              </div>
              <input
                id="exp-discount"
                type="number"
                inputMode="decimal"
                step="0.001"
                min="0"
                placeholder="e.g. 0.070 for 7¢/L off (Journie, Chevron, Co-op)"
                value={pumpDiscountPerLitre}
                onChange={(e) => setPumpDiscountPerLitre(e.target.value)}
                className={`${inputClass} h-10 text-xs font-mono tabular-nums`}
              />
            </div>
          </div>

          {/* Non-Blocking Tank Capacity Sanity Warning */}
          {(() => {
            const rawV = parseFloat(litres);
            const equivL =
              Number.isFinite(rawV) && rawV > 0
                ? volumeUnit === 'gal'
                  ? rawV * US_GALLON_TO_LITRES
                  : rawV
                : 0;
            if (
              selectedVehicle?.fuelTankCapacityLitres &&
              equivL > selectedVehicle.fuelTankCapacityLitres * 1.05
            ) {
              return (
                <div className="flex items-start gap-2 rounded-lg border border-[#C96F43]/40 bg-[#C96F43]/10 px-3 py-2 text-xs text-[#C96F43]">
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>
                    {equivL.toFixed(1)} L exceeds {selectedVehicle.name}&rsquo;s{' '}
                    {selectedVehicle.fuelTankCapacityLitres} L tank capacity. Save is still allowed
                    (e.g., if filling jerry cans).
                  </span>
                </div>
              );
            }
            return null;
          })()}

          <p className="text-[11px] text-[#555B55] dark:text-[#9FA6A0]">
            Enter any two of Volume, Price/{volumeUnit}, or Total — the third calculates
            automatically.
            {volumeUnit === 'gal' && Number.isFinite(parseFloat(litres)) && parseFloat(litres) > 0
              ? ` (${(parseFloat(litres) * US_GALLON_TO_LITRES).toFixed(2)} L metric)`
              : ''}
          </p>

          {/* Fuel Grade & Quick Toggles */}
          <div className="space-y-2.5">
            <div>
              <label className="block text-xs font-medium text-[#555B55] dark:text-[#9FA6A0] mb-1.5">
                Fuel Grade
              </label>
              <div className="grid grid-cols-4 gap-1 p-1 rounded-lg bg-[#E3DED4] dark:bg-[#1E211F]">
                {FUEL_GRADES.map((g) => (
                  <button
                    key={g}
                    type="button"
                    onClick={() => setFuelGrade(g)}
                    className={`min-h-[44px] px-1 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                      fuelGrade === g
                        ? 'bg-[#87968D] text-white'
                        : 'text-[#555B55] dark:text-[#9FA6A0] hover:text-[#1A1D1A] dark:hover:text-[#F2EFE9]'
                    }`}
                  >
                    {g}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              <button
                type="button"
                onClick={() => setIsFullTank((prev) => !prev)}
                className={`min-h-[46px] flex items-center justify-center gap-1.5 rounded-lg border px-2.5 text-xs font-medium transition-colors ${
                  isFullTank
                    ? 'border-[#87968D] bg-[#87968D]/15 text-[#1A1D1A] dark:text-[#F2EFE9]'
                    : 'border-[#C96F43] bg-[#C96F43]/10 text-[#C96F43]'
                }`}
              >
                <Check
                  className={`w-3.5 h-3.5 ${
                    isFullTank ? 'text-[#87968D] opacity-100' : 'opacity-30'
                  }`}
                />
                <span>{isFullTank ? 'Full Tank' : 'Partial'}</span>
              </button>

              <button
                type="button"
                onClick={() => setMissedFillUp((prev) => !prev)}
                className={`min-h-[46px] flex items-center justify-center gap-1.5 rounded-lg border px-2.5 text-xs font-medium transition-colors ${
                  missedFillUp
                    ? 'border-[#C96F43] bg-[#C96F43]/15 text-[#C96F43]'
                    : 'border-[#D4CEC2] dark:border-[#343A35] bg-transparent text-[#555B55] dark:text-[#9FA6A0]'
                }`}
              >
                <span>{missedFillUp ? 'Missed Prev' : 'No Missed'}</span>
              </button>

              <button
                type="button"
                onClick={() => setTowing((prev) => !prev)}
                className={`min-h-[46px] flex items-center justify-center gap-1.5 rounded-lg border px-2.5 text-xs font-medium transition-colors ${
                  towing
                    ? 'border-[#C96F43] bg-[#C96F43]/15 text-[#C96F43]'
                    : 'border-[#D4CEC2] dark:border-[#343A35] bg-transparent text-[#555B55] dark:text-[#9FA6A0]'
                }`}
              >
                <Truck className="w-3.5 h-3.5" />
                <span>{towing ? 'Towing' : 'Not Towing'}</span>
              </button>

              <button
                type="button"
                onClick={() => setIsOffRoad((prev) => !prev)}
                className={`min-h-[46px] flex items-center justify-center gap-1.5 rounded-lg border px-2.5 text-xs font-medium transition-colors ${
                  isOffRoad
                    ? 'border-[#87968D] bg-[#87968D]/20 text-[#1A1D1A] dark:text-[#F2EFE9]'
                    : 'border-[#D4CEC2] dark:border-[#343A35] bg-transparent text-[#555B55] dark:text-[#9FA6A0]'
                }`}
              >
                <Mountain className="w-3.5 h-3.5" />
                <span>{isOffRoad ? 'Off-Road' : 'Paved'}</span>
              </button>
            </div>

            {towing && trailers.length > 0 && (
              <div className="rounded-lg border border-[#D4CEC2] dark:border-[#343A35] bg-[#EBE7DF]/50 dark:bg-[#181A18]/50 p-3 space-y-1.5">
                <label
                  htmlFor="exp-trailer"
                  className="inline-flex items-center gap-1.5 text-xs font-medium text-[#1A1D1A] dark:text-[#F2EFE9]"
                >
                  <Caravan className="w-3.5 h-3.5 text-[#C96F43]" />
                  <span>Trailer Attached (Optional)</span>
                </label>
                <select
                  id="exp-trailer"
                  value={trailerId}
                  onChange={(e) => setTrailerId(e.target.value)}
                  className={`${inputClass} h-10 text-sm`}
                >
                  <option value="">Unspecified Trailer</option>
                  {trailers.map((tr) => (
                    <option key={tr.id} value={tr.id}>
                      {tr.name} · {getTrailerTypeLabel(tr.trailerType)}
                    </option>
                  ))}
                </select>
              </div>
            )}
          </div>
        </div>
      ) : (
        /* Maintenance / Insurance / Operating Fields */
        <div className="space-y-3 pt-1">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label
                htmlFor="exp-subcat"
                className="block text-xs font-medium text-[#555B55] dark:text-[#9FA6A0] mb-1.5"
              >
                Sub-Category
              </label>
              <select
                id="exp-subcat"
                value={subCategory}
                onChange={(e) => setSubCategory(e.target.value)}
                className={`${inputClass} ${compact ? 'h-11 text-sm' : 'h-12 text-base'}`}
              >
                {subCategories.map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <div className="flex items-center justify-between gap-2 mb-1.5">
                <label
                  htmlFor="exp-cost-other"
                  className="text-xs font-medium text-[#555B55] dark:text-[#9FA6A0]"
                >
                  Total Cost
                </label>
                <div className="inline-flex rounded-md bg-[#E3DED4] dark:bg-[#1E211F] p-0.5">
                  {CURRENCY_CODES.map((code) => (
                    <button
                      key={code}
                      type="button"
                      onClick={() => setCurrency(code)}
                      className={`px-2 py-0.5 rounded text-[11px] font-mono font-semibold transition-colors ${
                        currency === code
                          ? 'bg-[#F7F5F0] dark:bg-[#242825] text-[#1A1D1A] dark:text-[#F2EFE9]'
                          : 'text-[#555B55] dark:text-[#9FA6A0]'
                      }`}
                    >
                      {code}
                    </button>
                  ))}
                </div>
              </div>
              <input
                id="exp-cost-other"
                type="number"
                inputMode="decimal"
                step="0.01"
                min="0"
                required
                placeholder="145.00"
                value={totalCost}
                onChange={(e) => setTotalCost(e.target.value)}
                className={`${inputClass} ${compact ? 'h-11 text-sm' : 'h-12 text-base'} font-mono font-semibold tabular-nums`}
              />
            </div>
          </div>

          {/* 1-Tap Quick-Fill Item Presets for Accessories/Upgrades & Consumables */}
          {((type === 'operating' && subCategory === 'Accessories/Upgrades') ||
            (type === 'maintenance' && subCategory === 'Consumables')) && (
            <div className="rounded-lg border border-[#D4CEC2] dark:border-[#343A35] bg-[#EBE7DF]/45 dark:bg-[#181A18]/45 p-3 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-medium text-[#1A1D1A] dark:text-[#F2EFE9]">
                  {type === 'operating'
                    ? 'Quick-Fill Accessory / Upgrade'
                    : 'Quick-Fill Consumable Item'}
                </span>
                <span className="text-[11px] text-[#555B55] dark:text-[#9FA6A0]">
                  Tap to populate details
                </span>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {(type === 'operating' ? ACCESSORY_ITEM_PRESETS : CONSUMABLE_ITEM_PRESETS).map(
                  (preset) => {
                    const selected = notes.toLowerCase().includes(preset.toLowerCase());
                    return (
                      <button
                        key={preset}
                        type="button"
                        onClick={() => {
                          if (!notes.trim()) {
                            setNotes(preset);
                          } else if (!notes.toLowerCase().includes(preset.toLowerCase())) {
                            setNotes(`${notes.trim()}, ${preset}`);
                          }
                        }}
                        className={`min-h-[32px] px-2.5 py-1 rounded-md border text-xs font-medium transition-colors ${
                          selected
                            ? 'border-[#C96F43] bg-[#C96F43]/15 text-[#C96F43]'
                            : 'border-[#D4CEC2] dark:border-[#343A35] bg-[#F7F5F0] dark:bg-[#242825] text-[#1A1D1A] dark:text-[#F2EFE9] hover:border-[#87968D]'
                        }`}
                      >
                        {preset}
                      </button>
                    );
                  }
                )}
              </div>
            </div>
          )}

          {type === 'maintenance' && vehiclePlans.length > 0 && (
            <div className="rounded-lg border border-[#D4CEC2] dark:border-[#343A35] bg-[#EBE7DF]/50 dark:bg-[#181A18]/50 p-3 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-[#1A1D1A] dark:text-[#F2EFE9]">
                  Mark Schedule Items Completed (Auto-Sync)
                </span>
                {selectedPlanIds.length > 0 && (
                  <span className="text-[11px] font-mono text-[#C96F43] font-semibold">
                    {selectedPlanIds.length} selected
                  </span>
                )}
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 max-h-40 overflow-y-auto pr-1">
                {vehiclePlans.map((plan) => {
                  const checked = selectedPlanIds.includes(plan.id);
                  return (
                    <label
                      key={plan.id}
                      className={`flex items-center gap-2 px-2.5 py-2 rounded-md border text-xs cursor-pointer transition-colors ${
                        checked
                          ? 'border-[#C96F43] bg-[#C96F43]/12 text-[#1A1D1A] dark:text-[#F2EFE9]'
                          : 'border-[#D4CEC2] dark:border-[#343A35] bg-[#F7F5F0] dark:bg-[#242825] text-[#555B55] dark:text-[#9FA6A0]'
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() =>
                          setSelectedPlanIds((prev) =>
                            prev.includes(plan.id)
                              ? prev.filter((id) => id !== plan.id)
                              : [...prev, plan.id]
                          )
                        }
                        className="w-4 h-4 accent-[#C96F43] shrink-0"
                      />
                      <span className="truncate font-medium">{plan.title}</span>
                    </label>
                  );
                })}
              </div>
            </div>
          )}

          {type === 'maintenance' && openIssuesForVehicle.length > 0 && (
            <div className="rounded-lg border border-[#C96F43]/45 bg-[#C96F43]/8 p-3 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-[#1A1D1A] dark:text-[#F2EFE9]">
                  Resolve Open Issues (Auto-Close &amp; Link on Save)
                </span>
                {selectedIssueIds.length > 0 && (
                  <span className="text-[11px] font-mono text-[#C96F43] font-semibold">
                    {selectedIssueIds.length} selected
                  </span>
                )}
              </div>
              <div className="space-y-1.5 max-h-40 overflow-y-auto pr-1">
                {openIssuesForVehicle.map((issue) => {
                  const checked = selectedIssueIds.includes(issue.id);
                  return (
                    <label
                      key={issue.id}
                      className={`flex items-center gap-2 px-2.5 py-2 rounded-md border text-xs cursor-pointer transition-colors ${
                        checked
                          ? 'border-[#C96F43] bg-[#F7F5F0] dark:bg-[#242825] text-[#1A1D1A] dark:text-[#F2EFE9]'
                          : 'border-[#D4CEC2] dark:border-[#343A35] bg-[#F7F5F0]/80 dark:bg-[#242825]/80 text-[#555B55] dark:text-[#9FA6A0]'
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() =>
                          setSelectedIssueIds((prev) =>
                            prev.includes(issue.id)
                              ? prev.filter((id) => id !== issue.id)
                              : [...prev, issue.id]
                          )
                        }
                        className="w-4 h-4 accent-[#C96F43] shrink-0"
                      />
                      <span className="truncate font-medium flex-1">{issue.title}</span>
                      <span className="text-[11px] font-mono text-[#555B55] dark:text-[#9FA6A0] shrink-0">
                        {ISSUE_SEVERITY_META[issue.severity].label} · {issue.reportedDate}
                      </span>
                    </label>
                  );
                })}
              </div>
            </div>
          )}

          {type === 'maintenance' && (
            <div className="rounded-lg border border-[#D4CEC2] dark:border-[#343A35] bg-[#EBE7DF]/50 dark:bg-[#181A18]/50 p-3 space-y-3">
              <button
                type="button"
                onClick={() => setShowIntervalSection((prev) => !prev)}
                className="w-full flex items-center justify-between gap-2 text-left"
              >
                <div className="min-w-0">
                  <span className="text-xs font-semibold text-[#1A1D1A] dark:text-[#F2EFE9]">
                    Interval &amp; Warranty Tracking (Optional)
                  </span>
                  <span className="block text-[11px] text-[#555B55] dark:text-[#9FA6A0]">
                    {nextDueOdometer || nextDueDate || warrantyExpires
                      ? [
                          nextDueOdometer
                            ? `Due at ${Number(nextDueOdometer).toLocaleString()} km`
                            : null,
                          nextDueDate ? `Due ${nextDueDate}` : null,
                          warrantyExpires ? `Warranty until ${warrantyExpires}` : null,
                        ]
                          .filter(Boolean)
                          .join(' · ')
                      : 'Set next service odometer, due date, or part/labour warranty'}
                  </span>
                </div>
                {showIntervalSection ? (
                  <ChevronUp className="w-4 h-4 text-[#555B55] dark:text-[#9FA6A0] shrink-0" />
                ) : (
                  <ChevronDown className="w-4 h-4 text-[#555B55] dark:text-[#9FA6A0] shrink-0" />
                )}
              </button>

              {showIntervalSection && (
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 pt-2 border-t border-[#D4CEC2]/70 dark:border-[#343A35]/70">
                  <div>
                    <label
                      htmlFor="exp-next-due-odo"
                      className="block text-[11px] font-medium text-[#555B55] dark:text-[#9FA6A0] mb-1"
                    >
                      Next Service Due Odometer (km)
                    </label>
                    <input
                      id="exp-next-due-odo"
                      type="number"
                      inputMode="numeric"
                      min="1"
                      step="1"
                      placeholder={
                        odometer.trim() && Number.isFinite(parseInt(odometer, 10))
                          ? `e.g. ${(parseInt(odometer, 10) + 8000).toLocaleString()}`
                          : latestOdoHint > 0
                          ? `e.g. ${(latestOdoHint + 8000).toLocaleString()}`
                          : 'Odometer + 8,000 km'
                      }
                      value={nextDueOdometer}
                      onChange={(e) => setNextDueOdometer(e.target.value)}
                      className={`${inputClass} h-10 text-sm font-mono tabular-nums`}
                    />
                  </div>

                  <div>
                    <label
                      htmlFor="exp-next-due-date"
                      className="block text-[11px] font-medium text-[#555B55] dark:text-[#9FA6A0] mb-1"
                    >
                      Next Service Due Date
                    </label>
                    <IsoDateInput
                      id="exp-next-due-date"
                      ariaLabel="Next Service Due Date (yyyy-mm-dd)"
                      value={nextDueDate}
                      onChange={setNextDueDate}
                      className={`${inputClass} h-10 text-sm`}
                    />
                  </div>

                  <div>
                    <label
                      htmlFor="exp-warranty-exp"
                      className="block text-[11px] font-medium text-[#555B55] dark:text-[#9FA6A0] mb-1"
                    >
                      Warranty Expiration Date
                    </label>
                    <IsoDateInput
                      id="exp-warranty-exp"
                      ariaLabel="Warranty Expiration Date (yyyy-mm-dd)"
                      value={warrantyExpires}
                      onChange={setWarrantyExpires}
                      className={`${inputClass} h-10 text-sm`}
                    />
                  </div>
                </div>
              )}
            </div>
          )}

          {(type === 'insurance' || type === 'operating') && (
            <div>
              <div className="flex flex-wrap items-center justify-between gap-1 mb-1.5">
                <label
                  htmlFor="exp-coverage"
                  className="text-xs font-medium text-[#555B55] dark:text-[#9FA6A0]"
                >
                  Coverage Period (Optional, months)
                </label>
                <span className="text-[11px] text-[#555B55] dark:text-[#9FA6A0]">
                  Amortizes across monthly charts
                </span>
              </div>
              <input
                id="exp-coverage"
                type="number"
                inputMode="numeric"
                min="1"
                max="60"
                placeholder="e.g. 12 for annual policy"
                value={coverageMonths}
                onChange={(e) => setCoverageMonths(e.target.value)}
                className={`${inputClass} ${compact ? 'h-11 text-base sm:text-sm' : 'h-12 text-base'} font-mono tabular-nums`}
              />
            </div>
          )}
        </div>
      )}

      {/* Trip Assignment (Fuel & Operating) — Auto-Selects Active Trip with 1-Tap Override */}
      {(type === 'fuel' || type === 'operating') && vehicleTrips.length > 0 && (
        <div className="rounded-lg border border-[#D4CEC2] dark:border-[#343A35] bg-[#EBE7DF]/50 dark:bg-[#181A18]/50 p-3 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <label
              htmlFor="exp-trip"
              className="inline-flex items-center gap-1.5 text-xs font-medium text-[#1A1D1A] dark:text-[#F2EFE9]"
            >
              <Route className="w-3.5 h-3.5 text-[#87968D] shrink-0" />
              <span>Assign to Trip</span>
              {!initialExpense &&
                tripId &&
                activeTripForVehicle?.id === tripId &&
                !tripTouchedByUser && (
                  <span className="text-[11px] font-normal text-[#C96F43]">
                    · Active trip auto-selected
                  </span>
                )}
            </label>
            {tripId && (
              <button
                type="button"
                onClick={() => {
                  setTripId('');
                  setTripTouchedByUser(true);
                }}
                className="min-h-[30px] px-2 rounded-md text-[11px] font-medium text-[#555B55] dark:text-[#9FA6A0] hover:text-[#C96F43]"
              >
                No Trip
              </button>
            )}
          </div>
          <select
            id="exp-trip"
            value={tripId}
            onChange={(e) => {
              setTripId(e.target.value);
              setTripTouchedByUser(true);
            }}
            className={`${inputClass} h-10 text-sm`}
          >
            <option value="">No Trip (General Ledger Only)</option>
            {vehicleTrips.map((t) => (
              <option key={t.id} value={t.id}>
                {t.status === 'active' ? '● ' : ''}
                {t.name} ({t.startDate}
                {t.endDate ? ` → ${t.endDate}` : ' · Active'})
              </option>
            ))}
          </select>
        </div>
      )}

      {/* Auto-Captured GPS Telemetry Strip + Offline Nearby Station Suggestion */}
      <div className="rounded-lg border border-[#D4CEC2] dark:border-[#343A35] bg-[#EBE7DF]/50 dark:bg-[#181A18]/50 p-3 space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0 text-xs">
            {gpsState === 'locating' || lookingUpLocation || relookingUpCoords ? (
              <Loader2 className="w-3.5 h-3.5 text-[#C96F43] animate-spin shrink-0" />
            ) : (
              <MapPin
                className={`w-3.5 h-3.5 shrink-0 ${
                  gpsState === 'override'
                    ? 'text-[#C96F43]'
                    : hasCoords
                    ? 'text-[#87968D]'
                    : 'text-[#555B55] dark:text-[#9FA6A0]'
                }`}
              />
            )}
            <span className="font-medium text-[#1A1D1A] dark:text-[#F2EFE9] shrink-0">
              {gpsState === 'override' ? 'Location Override' : 'GPS Location'}
            </span>
            <span className="text-[11px] text-[#555B55] dark:text-[#9FA6A0] truncate">
              {gpsState === 'locating' ? (
                'Acquiring coordinates…'
              ) : relookingUpCoords ? (
                'Looking up place name…'
              ) : hasCoords ? (
                <>
                  {recognizedLocationLabel && (
                    <strong className="font-semibold text-[#1A1D1A] dark:text-[#F2EFE9] mr-1.5">
                      {recognizedLocationLabel}
                    </strong>
                  )}
                  <span className="font-mono tabular-nums">
                    {formatCoordinates(parseFloat(latitude), parseFloat(longitude))}
                    {gpsAccuracy !== null ? ` (±${gpsAccuracy}m)` : ''}
                  </span>
                </>
              ) : (
                'Not set'
              )}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-1.5 shrink-0">
            {hasCoords && (
              <button
                type="button"
                onClick={() => void handleRelookupPlaceName()}
                disabled={relookingUpCoords || gpsState === 'locating'}
                title="Resolve GPS coordinates against the offline northern/overland catalog (25 km radius) and OpenStreetMap when online"
                className="min-h-[34px] inline-flex items-center gap-1 px-2.5 rounded-md border border-[#C96F43]/60 bg-[#C96F43]/10 hover:bg-[#C96F43]/20 text-[11px] font-semibold text-[#C96F43] disabled:opacity-50 transition-colors"
              >
                {relookingUpCoords ? (
                  <Loader2 className="w-3 h-3 animate-spin" />
                ) : (
                  <Search className="w-3 h-3" />
                )}
                <span>Re-lookup Place Name</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => requestGpsFix(true)}
              disabled={gpsState === 'locating'}
              className="min-h-[34px] inline-flex items-center gap-1 px-2.5 rounded-md border border-[#D4CEC2] dark:border-[#343A35] bg-[#F7F5F0] dark:bg-[#242825] text-[11px] font-medium text-[#1A1D1A] dark:text-[#F2EFE9] hover:border-[#87968D] disabled:opacity-50"
            >
              {hasCoords ? <RefreshCw className="w-3 h-3" /> : <Crosshair className="w-3 h-3" />}
              {hasCoords ? 'GPS' : 'Locate'}
            </button>
            <button
              type="button"
              onClick={() => setShowLocationOverride((prev) => !prev)}
              aria-expanded={showLocationOverride}
              className={`min-h-[34px] inline-flex items-center gap-1 px-2.5 rounded-md border text-[11px] font-medium transition-colors ${
                showLocationOverride || gpsState === 'override'
                  ? 'border-[#C96F43] bg-[#C96F43]/12 text-[#C96F43]'
                  : 'border-[#D4CEC2] dark:border-[#343A35] bg-[#F7F5F0] dark:bg-[#242825] text-[#555B55] dark:text-[#9FA6A0] hover:text-[#1A1D1A] dark:hover:text-[#F2EFE9]'
              }`}
            >
              <span>City / Prov</span>
              {showLocationOverride ? (
                <ChevronUp className="w-3.5 h-3.5" />
              ) : (
                <ChevronDown className="w-3.5 h-3.5" />
              )}
            </button>
            {hasCoords && (
              <button
                type="button"
                onClick={handleClearGps}
                aria-label="Clear location"
                className="min-h-[34px] px-2 rounded-md text-[#555B55] dark:text-[#9FA6A0] hover:text-[#C96F43]"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>

        {gpsHint && (
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-[11px] text-[#555B55] dark:text-[#9FA6A0]">{gpsHint}</p>
            {recognizedLocationLabel &&
              vendor.trim() !== '' &&
              !vendor.toLowerCase().includes(recognizedLocationLabel.split(',')[0].toLowerCase()) && (
                <button
                  type="button"
                  onClick={() => setVendor(recognizedLocationLabel)}
                  className="text-[11px] font-semibold text-[#C96F43] hover:underline shrink-0"
                >
                  Use &ldquo;{recognizedLocationLabel}&rdquo; as Location / Vendor
                </button>
              )}
          </div>
        )}

        {nearbyStation && (
          <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[#D4CEC2]/70 dark:border-[#343A35]/70">
            <span className="text-xs text-[#1A1D1A] dark:text-[#F2EFE9]">
              Previously logged{' '}
              <strong>
                {nearbyStation.brand && nearbyStation.brand !== nearbyStation.vendor
                  ? `${nearbyStation.brand} · ${nearbyStation.vendor}`
                  : nearbyStation.vendor}
              </strong>{' '}
              <span className="font-mono text-[11px] text-[#555B55] dark:text-[#9FA6A0]">
                ({nearbyStation.distanceMeters}m away)
              </span>
            </span>
            <button
              type="button"
              onClick={() => {
                setVendor(nearbyStation.vendor);
                if (nearbyStation.brand) setBrand(nearbyStation.brand);
              }}
              className="min-h-[32px] px-2.5 rounded-md bg-[#87968D] hover:bg-[#697870] text-white text-[11px] font-semibold"
            >
              Use Station
            </button>
          </div>
        )}

        {showLocationOverride && (
          <div className="space-y-2.5 pt-2.5 border-t border-[#D4CEC2]/70 dark:border-[#343A35]/70">
            <div className="grid grid-cols-1 sm:grid-cols-[1fr_130px_auto] gap-2 items-end">
              <div>
                <label
                  htmlFor="exp-override-city"
                  className="block text-[11px] font-medium text-[#555B55] dark:text-[#9FA6A0] mb-1"
                >
                  City (or &ldquo;City, Province&rdquo;)
                </label>
                <input
                  id="exp-override-city"
                  type="text"
                  maxLength={80}
                  placeholder="e.g. Hope, BC or Kamloops"
                  value={overrideCity}
                  onChange={(e) => {
                    setOverrideCity(e.target.value);
                    setOverrideStatusMsg(null);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      void handleResolveCityProvince();
                    }
                  }}
                  className={`${inputClass} h-9 text-xs`}
                />
              </div>

              <div>
                <label
                  htmlFor="exp-override-region"
                  className="block text-[11px] font-medium text-[#555B55] dark:text-[#9FA6A0] mb-1"
                >
                  Province / State
                </label>
                <input
                  id="exp-override-region"
                  type="text"
                  list="rigstats-region-list"
                  maxLength={30}
                  placeholder="BC, AB, WA…"
                  value={overrideRegion}
                  onChange={(e) => {
                    setOverrideRegion(e.target.value);
                    setOverrideStatusMsg(null);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      void handleResolveCityProvince();
                    }
                  }}
                  className={`${inputClass} h-9 text-xs uppercase`}
                />
                <datalist id="rigstats-region-list">
                  {REGION_OPTIONS.map((r) => (
                    <option key={r.code} value={r.code}>
                      {r.name}
                    </option>
                  ))}
                </datalist>
              </div>

              <button
                type="button"
                disabled={lookingUpLocation || !overrideCity.trim()}
                onClick={() => void handleResolveCityProvince()}
                className="h-9 px-3 rounded-lg bg-[#C96F43] hover:bg-[#B05B32] disabled:opacity-50 text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 whitespace-nowrap"
              >
                {lookingUpLocation ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    Finding…
                  </>
                ) : (
                  'Set Location'
                )}
              </button>
            </div>

            {/* Instant Recognized City Suggestions (Offline Catalog) */}
            {locationSuggestions.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-[11px] text-[#555B55] dark:text-[#9FA6A0]">
                  Matches:
                </span>
                {locationSuggestions.map((loc) => {
                  const label = formatLocationLabel(loc.city, loc.region);
                  const isSelected = overrideLabel === label && gpsState === 'override';
                  return (
                    <button
                      key={`${loc.city}-${loc.region}`}
                      type="button"
                      onClick={() => applyKnownLocationOverride(loc)}
                      className={`px-2 py-1 rounded-md border text-[11px] font-medium transition-colors ${
                        isSelected
                          ? 'border-[#C96F43] bg-[#C96F43]/15 text-[#C96F43]'
                          : 'border-[#D4CEC2] dark:border-[#343A35] bg-[#F7F5F0] dark:bg-[#242825] text-[#1A1D1A] dark:text-[#F2EFE9] hover:border-[#C96F43]'
                      }`}
                    >
                      {label}
                    </button>
                  );
                })}
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
              <span className="text-[#555B55] dark:text-[#9FA6A0]">
                {overrideStatusMsg ||
                  'Works offline for 180+ Canadian & US cities, with online lookup for smaller towns.'}
              </span>
              <button
                type="button"
                onClick={() => setShowRawCoords((prev) => !prev)}
                className="font-medium text-[#555B55] dark:text-[#9FA6A0] hover:text-[#1A1D1A] dark:hover:text-[#F2EFE9] underline underline-offset-2 shrink-0"
              >
                {showRawCoords ? 'Hide raw lat/lng' : 'Edit raw lat/lng'}
              </button>
            </div>

            {showRawCoords && (
              <div className="grid grid-cols-1 sm:grid-cols-[1fr_1fr_auto] gap-2.5 pt-1 items-end">
                <div>
                  <label
                    htmlFor="exp-lat"
                    className="block text-[11px] font-medium text-[#555B55] dark:text-[#9FA6A0] mb-1"
                  >
                    Latitude
                  </label>
                  <input
                    id="exp-lat"
                    type="number"
                    inputMode="decimal"
                    step="0.000001"
                    min="-90"
                    max="90"
                    placeholder="66.373000"
                    value={latitude}
                    onChange={(e) => {
                      setLatitude(e.target.value);
                      setGpsAccuracy(null);
                      setOverrideLabel(null);
                      setGpsState(e.target.value.trim() ? 'override' : 'idle');
                    }}
                    className={`${inputClass} h-9 text-xs font-mono tabular-nums`}
                  />
                </div>
                <div>
                  <label
                    htmlFor="exp-lon"
                    className="block text-[11px] font-medium text-[#555B55] dark:text-[#9FA6A0] mb-1"
                  >
                    Longitude
                  </label>
                  <input
                    id="exp-lon"
                    type="number"
                    inputMode="decimal"
                    step="0.000001"
                    min="-180"
                    max="180"
                    placeholder="-136.718000"
                    value={longitude}
                    onChange={(e) => {
                      setLongitude(e.target.value);
                      setGpsAccuracy(null);
                      setOverrideLabel(null);
                      setGpsState(e.target.value.trim() ? 'override' : 'idle');
                    }}
                    className={`${inputClass} h-9 text-xs font-mono tabular-nums`}
                  />
                </div>
                <button
                  type="button"
                  disabled={!hasCoords || relookingUpCoords}
                  onClick={() => void handleRelookupPlaceName()}
                  className="h-9 px-3 rounded-lg border border-[#C96F43]/60 bg-[#C96F43]/10 hover:bg-[#C96F43]/20 disabled:opacity-50 text-[#C96F43] text-xs font-semibold inline-flex items-center justify-center gap-1.5 whitespace-nowrap"
                >
                  {relookingUpCoords ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Search className="w-3.5 h-3.5" />
                  )}
                  <span>Re-lookup Place Name</span>
                </button>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Location / Vendor, Brand & Notes */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div>
          <label
            htmlFor="exp-vendor"
            className="block text-xs font-medium text-[#555B55] dark:text-[#9FA6A0] mb-1.5"
          >
            Location / Vendor
          </label>
          <input
            id="exp-vendor"
            type="text"
            list="rigstats-vendor-list"
            maxLength={120}
            placeholder={
              type === 'fuel' ? 'e.g. Chevron Hope, Costco Burnaby…' : 'Shop or provider'
            }
            value={vendor}
            onChange={(e) => setVendor(e.target.value)}
            className={`${inputClass} ${compact ? 'h-11 text-sm' : 'h-12 text-base'}`}
          />
          <datalist id="rigstats-vendor-list">
            {knownVendors.map((v) => (
              <option key={v} value={v} />
            ))}
          </datalist>
        </div>

        <div>
          <label
            htmlFor="exp-brand"
            className="block text-xs font-medium text-[#555B55] dark:text-[#9FA6A0] mb-1.5"
          >
            Brand (Optional)
          </label>
          <input
            id="exp-brand"
            type="text"
            list="rigstats-brand-list"
            maxLength={60}
            placeholder={type === 'fuel' ? 'Chevron, Shell, Petro-Canada, Costco…' : 'Brand / Chain'}
            value={brand}
            onChange={(e) => setBrand(e.target.value)}
            className={`${inputClass} ${compact ? 'h-11 text-sm' : 'h-12 text-base'}`}
          />
          <datalist id="rigstats-brand-list">
            {knownBrands.map((b) => (
              <option key={b} value={b} />
            ))}
          </datalist>
        </div>
      </div>

      <div>
        <label
          htmlFor="exp-notes"
          className="block text-xs font-medium text-[#555B55] dark:text-[#9FA6A0] mb-1.5"
        >
          Additional Notes / Details
        </label>
        <input
          id="exp-notes"
          type="text"
          maxLength={500}
          placeholder={
            type === 'operating' && subCategory === 'Accessories/Upgrades'
              ? 'e.g. WeatherTech floor mats, Leer truck canopy, running boards…'
              : type === 'maintenance' && subCategory === 'Consumables'
              ? 'e.g. Bosch Icon wiper blades 26"/22", -40°C washer fluid, cabin filter…'
              : 'e.g. 87 Regular, highway towing, specific repair details…'
          }
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          className={`${inputClass} ${compact ? 'h-11 text-sm' : 'h-12 text-base'}`}
        />
      </div>

        {/* Multi-File Receipt & Invoice Attachments (Works Offline Without AI Scan) */}
        <div className="rounded-lg border border-[#D4CEC2] dark:border-[#343A35] bg-[#EBE7DF]/45 dark:bg-[#181A18]/45 px-3 py-2.5 space-y-2">
          <div className="flex items-center justify-between gap-3">
            <input
              ref={manualAttachInputRef}
              type="file"
              accept="image/*,application/pdf"
              multiple
              onChange={handleManualAttachmentChange}
              className="hidden"
            />
            <div className="flex items-center gap-2 min-w-0 text-xs">
              <Paperclip className="w-4 h-4 text-[#87968D] shrink-0" />
              <span className="truncate text-[#1A1D1A] dark:text-[#F2EFE9]">
                {manualAttachments.length > 0
                  ? `${manualAttachments.length} new file${
                      manualAttachments.length === 1 ? '' : 's'
                    } queued`
                  : existingAttachmentCount > 0 ||
                    initialExpense?.receiptKey ||
                    initialExpense?.hasLocalReceipt
                  ? `${Math.max(1, existingAttachmentCount)} file${
                      existingAttachmentCount > 1 ? 's' : ''
                    } attached (add more below)`
                  : 'Attach photos or PDF invoices without AI scan (optional)'}
              </span>
            </div>
            <button
              type="button"
              onClick={() => manualAttachInputRef.current?.click()}
              className="min-h-[34px] px-2.5 rounded-md border border-[#D4CEC2] dark:border-[#343A35] bg-[#F7F5F0] dark:bg-[#242825] text-[11px] font-semibold text-[#1A1D1A] dark:text-[#F2EFE9] hover:border-[#87968D] shrink-0"
            >
              Add Files
            </button>
          </div>

          {manualAttachments.length > 0 && (
            <div className="flex flex-wrap gap-1.5 pt-1 border-t border-[#D4CEC2]/60 dark:border-[#343A35]/60">
              {manualAttachments.map((att, idx) => (
                <span
                  key={`${att.fileName}-${idx}`}
                  className="inline-flex items-center gap-1.5 max-w-full rounded-md border border-[#D4CEC2] dark:border-[#343A35] bg-[#F7F5F0] dark:bg-[#242825] px-2 py-1 text-[11px] text-[#1A1D1A] dark:text-[#F2EFE9]"
                >
                  {att.isPdf ? (
                    <FileText className="w-3.5 h-3.5 text-[#C96F43] shrink-0" />
                  ) : (
                    <Paperclip className="w-3.5 h-3.5 text-[#87968D] shrink-0" />
                  )}
                  <span className="truncate max-w-[180px]">{att.fileName}</span>
                  <button
                    type="button"
                    onClick={() => {
                      setManualAttachments((prev) => {
                        const target = prev[idx];
                        if (target?.previewUrl) URL.revokeObjectURL(target.previewUrl);
                        return prev.filter((_, i) => i !== idx);
                      });
                    }}
                    aria-label={`Remove ${att.fileName}`}
                    className="text-[#555B55] hover:text-[#C96F43]"
                  >
                    <X className="w-3 h-3" />
                  </button>
                </span>
              ))}
            </div>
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

        {/* Action Buttons */}
        <div className="flex items-center gap-3 pt-2">
          {onCancel && (
            <button
              type="button"
              onClick={onCancel}
              className="min-h-[48px] px-4 rounded-lg border border-[#D4CEC2] dark:border-[#343A35] text-sm font-medium text-[#1A1D1A] dark:text-[#F2EFE9] hover:bg-[#E3DED4] dark:hover:bg-[#1E211F] transition-colors"
            >
              Cancel
            </button>
          )}
          <button
            type="submit"
            disabled={submitting || vehicles.length === 0}
            className="flex-1 min-h-[48px] px-5 rounded-lg bg-[#C96F43] hover:bg-[#B05B32] disabled:opacity-60 text-white text-sm font-semibold transition-colors active:scale-[0.99]"
          >
            {submitting
              ? 'Saving…'
              : initialExpense
              ? 'Save Changes'
              : type === 'fuel'
              ? 'Log Fuel Entry'
              : 'Save Expense'}
          </button>
        </div>
      </form>

      {/* Mandatory Human-in-the-Loop Receipt Review & Approve Drawer */}
      <ReceiptReviewDrawer
        open={reviewOpen}
        preparedFile={reviewFile}
        extracted={reviewExtracted}
        scanMode={reviewScanMode}
        scanNotice={reviewNotice}
        defaultVehicleId={vehicleId}
        onClose={closeReviewDrawer}
        onSaved={onSuccess}
      />
    </>
  );
};
