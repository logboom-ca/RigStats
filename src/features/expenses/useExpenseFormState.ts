import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useFleet } from '../../context/FleetContext';
import { useRecords } from '../../context/RecordsContext';
import { useSync, useUiPreferences } from '../../context/SyncContext';
import {
  calculateFuelTriFields,
  calculateTrailerMileage,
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
  extractPositionsFromText,
  getDefaultSubCategoryForType,
  isValidSubCategoryForType,
  normalizeWheelPositions,
  parseMaintenanceSubCategory,
  resolveNonFuelSubCategory,
} from '../../data/expenseTaxonomy';
import { appendPartsUsedToNotes, applyPartInventoryDeductions } from '../../domain/parts';
import { isBatteryWearItem } from '../../domain/wear';
import {
  NORTH_AMERICAN_FUEL_BRANDS,
  US_GALLON_TO_LITRES,
  isUnresolvedIssueStatus,
  type CurrencyCode,
  type Expense,
  type ExpenseDraft,
  type ExpenseLineItem,
  type ExpenseType,
  type FuelAnomaly,
  type FuelGrade,
  type ScannedReceiptData,
  type VolumeUnit,
  type WheelPosition,
} from '../../types';
import type { LineItemDraftRow } from './SplitLineItemsSection';

export interface ExpenseFormProps {
  initialExpense?: Expense | null;
  defaultVehicleId?: string;
  defaultType?: ExpenseType;
  defaultSubCategory?: string;
  defaultNotes?: string;
  preselectedIssueIds?: string[];
  preselectedPlanIds?: string[];
  compact?: boolean;
  onSuccess?: () => void;
  onCancel?: () => void;
}

export type FuelCalcField = 'litres' | 'pricePerLitre' | 'totalCost';

export const DEFAULT_PUMP_DISCOUNT_PER_LITRE = '0.03';

/**
 * Resolves the pump discount input value when toggling the Off / Disc control:
 * - Turning Disc ON defaults empty / 0 / invalid values to `'0.03'` while preserving any existing >0 value.
 * - Turning Disc OFF resets the discount back to `''` (0).
 */
export function resolvePumpDiscountToggleValue(
  enabled: boolean,
  currentValue: string,
  defaultDiscount = DEFAULT_PUMP_DISCOUNT_PER_LITRE
): string {
  if (!enabled) return '';
  const trimmed = currentValue.trim();
  const parsed = trimmed ? parseFloat(trimmed) : NaN;
  if (!trimmed || !Number.isFinite(parsed) || parsed <= 0) {
    return defaultDiscount;
  }
  return currentValue;
}
export type GpsState = 'idle' | 'locating' | 'locked' | 'override' | 'unavailable';

export function useExpenseFormState({
  initialExpense,
  defaultVehicleId,
  defaultType,
  defaultSubCategory,
  defaultNotes,
  preselectedIssueIds,
  preselectedPlanIds,
  onSuccess,
}: ExpenseFormProps) {
  const {
    vehicles: allFleetVehicles,
    motorizedVehicles: vehicles,
    trailers,
    activeVehicleId,
    requestVehicleSwitch,
    setHasUnsavedFormChanges,
  } = useFleet();
  const {
    expenses,
    trips,
    tireEvents,
    maintenancePlans,
    vehicleIssues,
    wearItems,
    partsInventory,
    addExpense,
    editExpense,
    appendWearReading,
    resetWearItemToNew,
    deductPartsForMaintenance,
    scanReceipt,
    getEntityAttachments,
  } = useRecords();
  const { mode, profile, isOnline, driverDisplayName } = useSync();
  const { autoCaptureGps, pushToast } = useUiPreferences();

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
    allFleetVehicles[0]?.id ||
    '';

  const initialAssetObj = allFleetVehicles.find((v) => v.id === initialVehId);
  const initialIsTrailer = initialAssetObj?.vehicleType === 'trailer';
  const resolvedInitialType: ExpenseType =
    initialExpense?.type ||
    (initialIsTrailer
      ? defaultType && defaultType !== 'fuel'
        ? defaultType
        : 'maintenance'
      : defaultType || 'fuel');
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
  const [isDraft, setIsDraft] = useState<boolean>(
    Boolean(initialExpense?.type === 'fuel' && initialExpense?.isDraft)
  );
  const [fuelGrade, setFuelGrade] = useState<FuelGrade>(
    initialExpense?.fuelGrade ||
      vehicles.find((v) => v.id === initialVehId)?.fuelType ||
      'Regular'
  );
  const [towing, setTowing] = useState<boolean>(Boolean(initialExpense?.towing));
  const [trailerId, setTrailerId] = useState<string>(initialExpense?.trailerId || '');
  const [isOffRoad, setIsOffRoad] = useState<boolean>(Boolean(initialExpense?.isOffRoad));
  const [subCategory, setSubCategory] = useState<string>(() => {
    if (initialExpense?.subCategory) return initialExpense.subCategory;
    if (defaultSubCategory) {
      return resolvedInitialType === 'fuel'
        ? defaultSubCategory
        : resolveNonFuelSubCategory(resolvedInitialType, defaultSubCategory, initialAssetObj);
    }
    return getDefaultSubCategoryForType(resolvedInitialType, initialAssetObj);
  });
  const [positions, setPositions] = useState<WheelPosition[]>(() => {
    if (initialExpense?.type !== 'maintenance') return [];
    const explicit = normalizeWheelPositions(initialExpense.positions);
    if (explicit.length > 0) return explicit;
    return extractPositionsFromText(initialExpense.subCategory).positions;
  });
  const [selectedPlanIds, setSelectedPlanIds] = useState<string[]>(
    initialExpense?.maintenancePlanIds || preselectedPlanIds || []
  );
  const [selectedIssueIds, setSelectedIssueIds] = useState<string[]>(preselectedIssueIds || []);
  const [splitEnabled, setSplitEnabled] = useState<boolean>(
    Boolean(
      initialExpense &&
        initialExpense.type !== 'fuel' &&
        initialExpense.lineItems &&
        initialExpense.lineItems.length > 0
    )
  );
  const [lineItems, setLineItems] = useState<LineItemDraftRow[]>(() => {
    if (
      initialExpense &&
      initialExpense.type !== 'fuel' &&
      initialExpense.lineItems &&
      initialExpense.lineItems.length > 0
    ) {
      return initialExpense.lineItems.map((li, idx) => {
        const sub =
          li.subCategory ||
          initialExpense.subCategory ||
          getDefaultSubCategoryForType(initialExpense.type, initialAssetObj);
        const explicitPos = normalizeWheelPositions(li.positions);
        const parsedPos =
          initialExpense.type === 'maintenance'
            ? explicitPos.length > 0
              ? explicitPos
              : extractPositionsFromText(sub).positions
            : [];
        return {
          id: li.id || `li-${idx + 1}`,
          label: li.label || '',
          subCategory: sub,
          positions: parsedPos,
          amount: Number.isFinite(li.amount) ? li.amount.toFixed(2) : '',
          maintenancePlanId: li.maintenancePlanId || '',
          notes: li.notes || '',
        };
      });
    }
    return [];
  });
  const [lineItemsAutoSumTotal, setLineItemsAutoSumTotal] = useState<boolean>(() => {
    if (
      initialExpense &&
      initialExpense.type !== 'fuel' &&
      initialExpense.lineItems &&
      initialExpense.lineItems.length > 0
    ) {
      const sum = initialExpense.lineItems.reduce((acc, li) => acc + (li.amount || 0), 0);
      const baseCost =
        initialExpense.currency === 'USD' && typeof initialExpense.originalTotalCost === 'number'
          ? initialExpense.originalTotalCost
          : initialExpense.totalCost;
      return Math.abs(sum - baseCost) <= 0.01;
    }
    return true;
  });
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
  const [showWearMeasurements, setShowWearMeasurements] = useState<boolean>(false);
  const [wearReadingInputs, setWearReadingInputs] = useState<Record<string, string>>({});
  const [resetWearItemIds, setResetWearItemIds] = useState<string[]>([]);
  const [showPartsShelfPicker, setShowPartsShelfPicker] = useState<boolean>(false);
  const [selectedShelfParts, setSelectedShelfParts] = useState<Record<string, number>>({});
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
  const [scanReviewWarnings, setScanReviewWarnings] = useState<string[]>([]);
  const [scanNeedsReview, setScanNeedsReview] = useState(false);
  const [scanHasTankOverflow, setScanHasTankOverflow] = useState(false);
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

  const dismissScanReviewBanner = useCallback(() => {
    setScanReviewWarnings([]);
    setScanNeedsReview(false);
    setScanHasTankOverflow(false);
  }, []);

  const applyScannedReceiptToForm = useCallback(
    (extracted: ScannedReceiptData, attachedFile: PreparedReceiptFile | null) => {
      const currentAsset = allFleetVehicles.find((v) => v.id === vehicleId);
      const currentIsTrailer = currentAsset?.vehicleType === 'trailer';
      const rawNextType: ExpenseType = extracted.type || (currentIsTrailer ? 'maintenance' : 'fuel');
      const nextType: ExpenseType =
        currentIsTrailer && rawNextType === 'fuel' ? 'maintenance' : rawNextType;
      setType(nextType);
      if (extracted.date) setDate(extracted.date);
      if (extracted.time) setTime(extracted.time);
      if (extracted.odometer !== undefined && extracted.odometer !== null) {
        setOdometer(String(Math.round(extracted.odometer)));
        setOdometerEstimated(false);
        setOdometerEstimateHint(null);
      }

      const nextCurrency: CurrencyCode = extracted.entryCurrency || extracted.currency || 'CAD';
      setCurrency(nextCurrency);

      const rawTotal =
        extracted.originalTotalCost !== undefined && extracted.originalTotalCost !== null
          ? extracted.originalTotalCost
          : extracted.totalCost;
      if (rawTotal !== undefined && rawTotal !== null) {
        setTotalCost(rawTotal.toFixed(2));
      }

      const warningsList: string[] = Array.isArray(extracted.warnings) ? [...extracted.warnings] : [];
      if (currentIsTrailer && rawNextType === 'fuel') {
        warningsList.push(
          'Fuel fill-ups are logged on the tow vehicle with Towing enabled — switched category to Maintenance for this trailer.'
        );
      }
      let tankOverflow = false;

      if (nextType === 'fuel') {
        const unit: VolumeUnit = extracted.originalVolumeUnit === 'gal' ? 'gal' : 'L';
        setVolumeUnit(unit);
        const nativeVol =
          extracted.originalVolume !== undefined && extracted.originalVolume !== null
            ? extracted.originalVolume
            : extracted.litres;
        if (nativeVol !== undefined && nativeVol !== null) {
          setLitres(String(nativeVol));
        }

        const nativePrice =
          extracted.pricePerUnit !== undefined && extracted.pricePerUnit !== null
            ? extracted.pricePerUnit
            : extracted.pricePerLitre;
        if (nativePrice !== undefined && nativePrice !== null) {
          setPricePerLitre(String(nativePrice));
        }

        if (
          extracted.pumpDiscountPerLitre !== undefined &&
          extracted.pumpDiscountPerLitre !== null &&
          extracted.pumpDiscountPerLitre > 0
        ) {
          setPumpDiscountPerLitre(String(extracted.pumpDiscountPerLitre));
          setShowPumpDiscount(true);
        }

        if (extracted.fuelGrade) setFuelGrade(extracted.fuelGrade);

        if (
          nativeVol !== undefined &&
          nativeVol !== null &&
          nativeVol > 0 &&
          rawTotal !== undefined &&
          rawTotal !== null &&
          rawTotal > 0
        ) {
          setIsDraft(false);
        }

        const canonicalScannedLitres =
          extracted.litres !== undefined && extracted.litres !== null
            ? extracted.litres
            : nativeVol !== undefined && nativeVol !== null
            ? unit === 'gal'
              ? nativeVol * US_GALLON_TO_LITRES
              : nativeVol
            : null;
        const activeVeh = allFleetVehicles.find((v) => v.id === vehicleId);
        const cap = activeVeh?.fuelTankCapacityLitres;
        if (
          canonicalScannedLitres !== null &&
          typeof cap === 'number' &&
          cap > 0 &&
          canonicalScannedLitres > cap * 1.05
        ) {
          tankOverflow = true;
          const capWarning = `Scanned fuel volume (${canonicalScannedLitres.toFixed(
            1
          )} L) exceeds ${activeVeh?.name || 'vehicle'} tank capacity (${cap} L) by >5% — verify volume and L vs. gal unit.`;
          if (!warningsList.some((w) => w.toLowerCase().includes('tank capacity'))) {
            warningsList.push(capWarning);
          }
        }
      } else {
        setIsDraft(false);
        const resolvedSub = resolveNonFuelSubCategory(nextType, extracted.subCategory);
        setSubCategory(resolvedSub);
        setPositions(
          nextType === 'maintenance' ? extractPositionsFromText(resolvedSub).positions : []
        );

        if (nextType === 'maintenance') {
          if (extracted.nextDueOdometer) {
            setNextDueOdometer(String(Math.round(extracted.nextDueOdometer)));
            setShowIntervalSection(true);
          }
          if (extracted.nextDueDate) {
            setNextDueDate(extracted.nextDueDate);
            setShowIntervalSection(true);
          }
          if (extracted.warrantyExpires) {
            setWarrantyExpires(extracted.warrantyExpires);
            setShowIntervalSection(true);
          }
        }

        if (
          (nextType === 'maintenance' || nextType === 'operating') &&
          Array.isArray(extracted.lineItems) &&
          extracted.lineItems.length >= 2
        ) {
          setSplitEnabled(true);
          setLineItems(
            extracted.lineItems.map((li, idx) => {
              const liSub = li.subCategory
                ? resolveNonFuelSubCategory(nextType, li.subCategory)
                : resolvedSub;
              return {
                id: `li-scan-${Date.now()}-${idx + 1}`,
                label: li.label,
                subCategory: liSub,
                positions:
                  nextType === 'maintenance' ? extractPositionsFromText(liSub).positions : [],
                amount: Number.isFinite(li.amount) ? li.amount.toFixed(2) : '',
                maintenancePlanId: '',
                notes: '',
              };
            })
          );
          if (rawTotal !== undefined && rawTotal !== null && rawTotal > 0) {
            setLineItemsAutoSumTotal(false);
          }
        }
      }

      if (extracted.vendor) setVendor(extracted.vendor);
      if (extracted.brand) setBrand(extracted.brand);
      if (extracted.notes) setNotes(extracted.notes);

      // Preserve preselectedPlanIds (never wipe linked maintenance schedule items)
      if (attachedFile) {
        setManualAttachments((prev) => [...prev, attachedFile]);
      }

      setScanReviewWarnings(warningsList);
      setScanNeedsReview(Boolean(extracted.needsReview) || warningsList.length > 0 || tankOverflow);
      setScanHasTankOverflow(tankOverflow);

      // Close drawer without revoking attachedFile.previewUrl since it was transferred to manualAttachments
      setReviewOpen(false);
      setReviewFile(null);
      setReviewExtracted(null);
      setReviewNotice(null);
    },
    [allFleetVehicles, vehicleId]
  );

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
    const nextId =
      defaultVehicleId ||
      activeVehicleId ||
      activeVehicles[0]?.id ||
      allFleetVehicles[0]?.id ||
      '';
    if (nextId && nextId !== vehicleId) {
      setVehicleId(nextId);
    }
  }, [initialExpense, defaultVehicleId, activeVehicleId, activeVehicles, allFleetVehicles, vehicleId]);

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

  const isTrailerAsset = selectedVehicle?.vehicleType === 'trailer';
  const primaryTowVehicle = useMemo(
    () => activeVehicles[0] || vehicles[0] || null,
    [activeVehicles, vehicles]
  );

  const trailerMileageSummary = useMemo(() => {
    if (!isTrailerAsset || !selectedVehicle) return null;
    return calculateTrailerMileage(selectedVehicle.id, trips, expenses, vehicles);
  }, [isTrailerAsset, selectedVehicle, trips, expenses, vehicles]);

  const trailerTowedOdometer = useMemo(() => {
    if (!isTrailerAsset || !selectedVehicle) return 0;
    return (selectedVehicle.initialOdometer || 0) + (trailerMileageSummary?.totalKm || 0);
  }, [isTrailerAsset, selectedVehicle, trailerMileageSummary]);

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

  const activeWearItemsForVehicle = useMemo(
    () => wearItems.filter((w) => w.vehicleId === vehicleId && w.isActive),
    [wearItems, vehicleId]
  );

  const parsedMaintTaxonomy = useMemo(
    () =>
      type === 'maintenance'
        ? parseMaintenanceSubCategory(subCategory, positions, selectedVehicle)
        : null,
    [type, subCategory, positions, selectedVehicle]
  );

  const showWearCheckInSection = useMemo(() => {
    if (type !== 'maintenance' || activeWearItemsForVehicle.length === 0 || !parsedMaintTaxonomy) {
      return false;
    }
    return (
      parsedMaintTaxonomy.systemLabel === 'Brakes' ||
      parsedMaintTaxonomy.systemLabel === 'Running Gear & Brakes' ||
      parsedMaintTaxonomy.systemLabel === 'Scheduled Service & Inspection' ||
      parsedMaintTaxonomy.systemLabel === 'Electrical & Battery' ||
      parsedMaintTaxonomy.systemLabel === 'Electrical, Solar & Battery' ||
      parsedMaintTaxonomy.systemLabel === 'Electrical & Lighting'
    );
  }, [type, activeWearItemsForVehicle.length, parsedMaintTaxonomy]);

  const resettableWearItems = useMemo(() => {
    if (type !== 'maintenance' || !parsedMaintTaxonomy) return [];
    const comp = parsedMaintTaxonomy.componentLabel;
    const compLower = comp.toLowerCase();
    const subLower = subCategory.toLowerCase();

    // 1. Battery replacement → offer one-tap reset of matching active battery wear tracker(s)
    const isBatteryReplacement =
      compLower.includes('battery') ||
      /\b(12v starter battery|house \/ agm battery|house battery|breakaway switch & battery)\b/i.test(
        subLower
      );
    if (isBatteryReplacement) {
      const batteryItems = activeWearItemsForVehicle.filter((w) => isBatteryWearItem(w));
      if (batteryItems.length === 0) return [];
      if (compLower.includes('breakaway')) {
        const breakawayMatches = batteryItems.filter((w) =>
          /breakaway/i.test(`${w.name} ${w.position}`)
        );
        if (breakawayMatches.length > 0) return breakawayMatches;
      } else if (compLower.includes('house') || compLower.includes('agm') || compLower.includes('lithium')) {
        const houseMatches = batteryItems.filter((w) =>
          /house|coach|deep[- ]cycle|agm|lithium|lifepo4/i.test(`${w.name} ${w.position}`)
        );
        if (houseMatches.length > 0) return houseMatches;
      } else if (compLower.includes('starter')) {
        const starterMatches = batteryItems.filter((w) =>
          /starter|cranking|engine/i.test(`${w.name} ${w.position}`)
        );
        if (starterMatches.length > 0) return starterMatches;
      }
      return batteryItems;
    }

    // 2. Brake pads / Trailer electric brake shoes replacement
    const isBrakeSystem =
      parsedMaintTaxonomy.systemLabel === 'Brakes' ||
      parsedMaintTaxonomy.systemLabel === 'Running Gear & Brakes';
    if (!isBrakeSystem) return [];

    const isPads = comp === 'Brake Pads';
    const isTrailerBrakes =
      comp === 'Trailer Electric Brakes / Magnets' ||
      comp === 'Electric Brake Shoes / Assemblies';
    if (!isPads && !isTrailerBrakes) return [];

    const brakeItems = activeWearItemsForVehicle.filter(
      (w) => w.category === 'brakes' || w.category === 'trailer_brakes'
    );
    if (brakeItems.length === 0) return [];
    if (isTrailerBrakes) return brakeItems;

    if (positions.length > 0) {
      const hasFront = positions.some((p) => p === 'FL' || p === 'FR');
      const hasRear = positions.some((p) => p === 'RL' || p === 'RR');
      if (hasFront && !hasRear) {
        const frontMatches = brakeItems.filter((w) =>
          /front|fl|fr|all/i.test(`${w.position} ${w.name}`)
        );
        if (frontMatches.length > 0) return frontMatches;
      } else if (hasRear && !hasFront) {
        const rearMatches = brakeItems.filter((w) =>
          /rear|rl|rr|all/i.test(`${w.position} ${w.name}`)
        );
        if (rearMatches.length > 0) return rearMatches;
      }
    }
    return brakeItems;
  }, [type, parsedMaintTaxonomy, subCategory, activeWearItemsForVehicle, positions]);

  const availableShelfParts = useMemo(
    () =>
      partsInventory
        .filter((p) => p.quantityOnHand > 0 && (!p.vehicleId || p.vehicleId === vehicleId))
        .sort((a, b) => {
          const aOwn = a.vehicleId === vehicleId ? 0 : 1;
          const bOwn = b.vehicleId === vehicleId ? 0 : 1;
          if (aOwn !== bOwn) return aOwn - bOwn;
          return a.name.localeCompare(b.name);
        }),
    [partsInventory, vehicleId]
  );

  // Clear vehicle-scoped wear & shelf selections when vehicle changes on a fresh entry
  useEffect(() => {
    if (initialExpense) return;
    setWearReadingInputs({});
    setResetWearItemIds([]);
    setSelectedShelfParts({});
  }, [vehicleId, initialExpense]);

  const existingAttachmentCount = useMemo(
    () => (initialExpense ? getEntityAttachments('expense', initialExpense.id).length : 0),
    [initialExpense, getEntityAttachments]
  );

  const vehicleTrips = useMemo(
    () =>
      isTrailerAsset
        ? trips.filter((t) => t.trailerId === vehicleId)
        : trips.filter((t) => t.vehicleId === vehicleId),
    [trips, vehicleId, isTrailerAsset]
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
      const prevType = type;
      setType(nextType);

      // Clear fuel-only fields when leaving fuel
      if (prevType === 'fuel' && nextType !== 'fuel') {
        setLitres('');
        setPricePerLitre('');
        setPumpDiscountPerLitre('');
        setShowPumpDiscount(false);
        setIsDraft(false);
      } else if (nextType !== 'fuel') {
        setIsDraft(false);
      }

      // Clear insurance coverage & renewal fields when leaving insurance
      if (prevType === 'insurance' && nextType !== 'insurance') {
        setCoverageMonths('');
        setNextDueDate('');
      }

      // Reset corner positions and split items cleanly on category switch
      setPositions([]);
      if (nextType !== 'maintenance') {
        setWearReadingInputs({});
        setResetWearItemIds([]);
        setSelectedShelfParts({});
      }
      if (nextType === 'fuel' || nextType === 'insurance') {
        setSplitEnabled(false);
      }

      // Reset subCategory to the first valid option for the chosen top-level category
      if (nextType === 'fuel') {
        setSubCategory('');
      } else {
        setSubCategory(getDefaultSubCategoryForType(nextType, selectedVehicle));
        if (nextType === 'insurance' && !coverageMonths) {
          setCoverageMonths('12');
        }
      }

      // Reset any open split line items to valid sub-categories for the new type
      if (prevType !== nextType && (nextType === 'maintenance' || nextType === 'operating')) {
        const nextDefault = getDefaultSubCategoryForType(nextType, selectedVehicle);
        setLineItems((prev) =>
          prev.map((row) => ({
            ...row,
            subCategory: nextDefault,
            positions: [],
            maintenancePlanId: nextType === 'maintenance' ? row.maintenancePlanId : '',
          }))
        );
      }
    },
    [type, coverageMonths, selectedVehicle]
  );

  // Ensure new trailer entries never remain on the 'fuel' category tab
  useEffect(() => {
    if (!initialExpense && isTrailerAsset && type === 'fuel') {
      handleTypeChange('maintenance');
    }
  }, [initialExpense, isTrailerAsset, type, handleTypeChange]);

  // Reset invalid subCategory & split line items when switching activeVehicleId between vehicle and trailer
  useEffect(() => {
    if (initialExpense || type === 'fuel' || !selectedVehicle) return;
    if (!isValidSubCategoryForType(type, subCategory, selectedVehicle)) {
      const nextDefault = getDefaultSubCategoryForType(type, selectedVehicle);
      setSubCategory(nextDefault);
      setPositions([]);
    }
    if (type === 'maintenance' || type === 'operating') {
      const nextDefault = getDefaultSubCategoryForType(type, selectedVehicle);
      setLineItems((prev) => {
        const needsUpdate = prev.some(
          (row) => !isValidSubCategoryForType(type, row.subCategory, selectedVehicle)
        );
        if (!needsUpdate) return prev;
        return prev.map((row) =>
          isValidSubCategoryForType(type, row.subCategory, selectedVehicle)
            ? row
            : { ...row, subCategory: nextDefault, positions: [] }
        );
      });
    }
  }, [initialExpense, selectedVehicle, type, subCategory]);

  const handleSwitchToTowVehicleForFuel = useCallback(() => {
    if (!primaryTowVehicle) return;
    const currentTrailerId = isTrailerAsset ? vehicleId : '';
    if (!initialExpense) {
      requestVehicleSwitch(primaryTowVehicle.id, { immediate: true });
    }
    setVehicleId(primaryTowVehicle.id);
    handleTypeChange('fuel');
    setTowing(true);
    if (currentTrailerId) {
      setTrailerId(currentTrailerId);
    }
  }, [
    primaryTowVehicle,
    isTrailerAsset,
    vehicleId,
    initialExpense,
    requestVehicleSwitch,
    handleTypeChange,
  ]);

  const createEmptyLineItemRow = useCallback(
    (defaultSub?: string): LineItemDraftRow => {
      const resolvedSub =
        defaultSub ||
        (type === 'maintenance'
          ? subCategory || getDefaultSubCategoryForType('maintenance', selectedVehicle)
          : subCategory || getDefaultSubCategoryForType('operating', selectedVehicle));
      return {
        id: `li-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        label: '',
        subCategory: resolvedSub,
        positions:
          type === 'maintenance' ? extractPositionsFromText(resolvedSub).positions : [],
        amount: '',
        maintenancePlanId: '',
        notes: '',
      };
    },
    [type, subCategory, selectedVehicle]
  );

  const recomputeAutoSumFromRows = useCallback(
    (rows: LineItemDraftRow[], shouldAutoSum: boolean) => {
      if (!shouldAutoSum) return;
      const sum = rows.reduce((acc, r) => {
        const n = parseFloat(r.amount);
        return acc + (Number.isFinite(n) && n >= 0 ? n : 0);
      }, 0);
      setTotalCost(sum > 0 ? sum.toFixed(2) : '');
    },
    []
  );

  const handleToggleSplit = useCallback(
    (enabled: boolean) => {
      setSplitEnabled(enabled);
      if (enabled) {
        if (lineItems.length === 0) {
          const parsedExistingTotal = parseFloat(totalCost);
          const hasExistingTotal = Number.isFinite(parsedExistingTotal) && parsedExistingTotal > 0;
          const initialRows: LineItemDraftRow[] = [
            {
              ...createEmptyLineItemRow(),
              label: notes.trim().slice(0, 120),
              amount: hasExistingTotal ? parsedExistingTotal.toFixed(2) : '',
            },
            createEmptyLineItemRow(),
          ];
          setLineItems(initialRows);
          setLineItemsAutoSumTotal(!hasExistingTotal);
        }
      }
    },
    [lineItems.length, totalCost, notes, createEmptyLineItemRow]
  );

  const handleAddLineItem = useCallback(() => {
    setLineItems((prev) => [...prev, createEmptyLineItemRow()]);
  }, [createEmptyLineItemRow]);

  const handleUpdateLineItem = useCallback(
    (id: string, patch: Partial<LineItemDraftRow>) => {
      setLineItems((prev) => {
        const next = prev.map((row) => (row.id === id ? { ...row, ...patch } : row));
        if (patch.amount !== undefined) {
          recomputeAutoSumFromRows(next, lineItemsAutoSumTotal);
        }
        return next;
      });
      if (patch.maintenancePlanId) {
        const planId = patch.maintenancePlanId;
        setSelectedPlanIds((prev) => (prev.includes(planId) ? prev : [...prev, planId]));
      }
    },
    [lineItemsAutoSumTotal, recomputeAutoSumFromRows]
  );

  const handleRemoveLineItem = useCallback(
    (id: string) => {
      setLineItems((prev) => {
        const next = prev.filter((row) => row.id !== id);
        recomputeAutoSumFromRows(next, lineItemsAutoSumTotal);
        if (next.length === 0) {
          setSplitEnabled(false);
        }
        return next;
      });
    },
    [lineItemsAutoSumTotal, recomputeAutoSumFromRows]
  );

  const handleSyncTotalToLineItemsSum = useCallback(() => {
    setLineItemsAutoSumTotal(true);
    recomputeAutoSumFromRows(lineItems, true);
  }, [lineItems, recomputeAutoSumFromRows]);

  const handleNonFuelTotalCostChange = useCallback(
    (value: string) => {
      setTotalCost(value);
      if (splitEnabled) {
        setLineItemsAutoSumTotal(false);
      }
    },
    [splitEnabled]
  );

  const latestOdoHint = useMemo(() => {
    const veh = allFleetVehicles.find((v) => v.id === vehicleId);
    const logged = getLatestOdometer(expenses, vehicleId, veh?.initialOdometer || 0, tireEvents);
    if (veh?.vehicleType === 'trailer') {
      return Math.max(logged, trailerTowedOdometer);
    }
    return logged;
  }, [expenses, allFleetVehicles, vehicleId, tireEvents, trailerTowedOdometer]);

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
      ...(isDraft ? { isDraft: true } : {}),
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
      if (flag.code === 'draft_receipt') return false;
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
    isDraft,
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

      // Automatically uncheck Draft once both volume (> 0) and total cost (> 0) are entered
      const nextVol = parseFloat(next.litres);
      const nextTot = parseFloat(next.totalCost);
      if (isDraft && Number.isFinite(nextVol) && nextVol > 0 && Number.isFinite(nextTot) && nextTot > 0) {
        setIsDraft(false);
      }
    },
    [
      litres,
      pricePerLitre,
      totalCost,
      pumpDiscountPerLitre,
      volumeUnit,
      currency,
      exchangeRateToCad,
      isDraft,
    ]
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
      const nextValue = resolvePumpDiscountToggleValue(enabled, pumpDiscountPerLitre);
      if (nextValue !== pumpDiscountPerLitre) {
        handlePumpDiscountChange(nextValue);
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

    if (type === 'fuel' && isTrailerAsset) {
      setErrorMsg('Fuel fill-ups must be logged on a tow vehicle with Towing enabled.');
      return;
    }

    const isFuelDraft = type === 'fuel' && isDraft;
    const rawTotalTrim = totalCost.trim();
    const parsedInputCost = rawTotalTrim === '' && isFuelDraft ? 0 : parseFloat(rawTotalTrim);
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

    const parsedRawVolume = litres.trim() === '' && isFuelDraft ? 0 : parseFloat(litres);
    const canonicalLitres =
      Number.isFinite(parsedRawVolume) && parsedRawVolume > 0
        ? volumeUnit === 'gal'
          ? Number((parsedRawVolume * US_GALLON_TO_LITRES).toFixed(3))
          : Number(parsedRawVolume.toFixed(3))
        : isFuelDraft
        ? 0
        : NaN;

    if (type === 'fuel' && !isFuelDraft) {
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

    const trimmedNextDueDate =
      type === 'maintenance' || type === 'insurance' ? nextDueDate.trim() : '';
    const trimmedWarrantyExpires = type === 'maintenance' ? warrantyExpires.trim() : '';
    const normalizedExpensePositions =
      type === 'maintenance' ? normalizeWheelPositions(positions) : [];

    let cleanLineItems: ExpenseLineItem[] | undefined;
    if (splitEnabled && (type === 'maintenance' || type === 'operating')) {
      const built: ExpenseLineItem[] = [];
      for (const row of lineItems) {
        const trimmedLabel = row.label.trim();
        const trimmedAmt = row.amount.trim();
        const trimmedNotes = row.notes.trim();
        if (!trimmedLabel && !trimmedAmt && !trimmedNotes && !row.maintenancePlanId) {
          continue;
        }
        if (!trimmedLabel) {
          setErrorMsg('Enter a description for each split line item (or remove blank rows).');
          return;
        }
        const parsedAmt = trimmedAmt === '' ? 0 : parseFloat(trimmedAmt);
        if (!Number.isFinite(parsedAmt) || parsedAmt < 0) {
          setErrorMsg(`Enter a valid amount for line item "${trimmedLabel}".`);
          return;
        }
        const canonicalAmt =
          currency === 'USD'
            ? Number((parsedAmt * parsedFx).toFixed(2))
            : Number(parsedAmt.toFixed(2));
        const rowPositions =
          type === 'maintenance' ? normalizeWheelPositions(row.positions) : [];
        built.push({
          id: row.id,
          label: trimmedLabel.slice(0, 120),
          amount: canonicalAmt,
          ...(row.subCategory ? { subCategory: row.subCategory } : {}),
          ...(rowPositions.length > 0 ? { positions: rowPositions } : {}),
          ...(type === 'maintenance' && row.maintenancePlanId
            ? { maintenancePlanId: row.maintenancePlanId }
            : {}),
          ...(trimmedNotes ? { notes: trimmedNotes.slice(0, 250) } : {}),
        });
      }
      if (built.length > 0) {
        cleanLineItems = built;
      }
    }

    const mergedPlanIds = new Set<string>(type === 'maintenance' ? selectedPlanIds : []);
    if (type === 'maintenance' && cleanLineItems) {
      for (const li of cleanLineItems) {
        if (li.maintenancePlanId) mergedPlanIds.add(li.maintenancePlanId);
      }
    }
    const finalPlanIds = Array.from(mergedPlanIds);

    const partsSelections =
      !initialExpense && type === 'maintenance'
        ? Object.entries(selectedShelfParts)
            .filter(([, qty]) => Number.isFinite(qty) && qty > 0)
            .map(([partId, quantity]) => ({ partId, quantity }))
        : [];

    let finalNotes = notes.trim();
    if (partsSelections.length > 0) {
      const preview = applyPartInventoryDeductions(partsInventory, partsSelections, {
        now: new Date().toISOString(),
        syncStatus: 'pending',
      });
      if (preview.summaryLines.length > 0) {
        finalNotes = appendPartsUsedToNotes(finalNotes, preview.summaryLines);
      }
    }

    const draft: ExpenseDraft = {
      vehicleId,
      date,
      ...(trimmedTime && /^[0-2][0-9]:[0-5][0-9]$/.test(trimmedTime) ? { time: trimmedTime } : {}),
      type,
      odometer: Math.round(parsedOdo),
      ...(odometerEstimated ? { odometerEstimated: true } : {}),
      ...(isFuelDraft ? { isDraft: true } : {}),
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
      notes: finalNotes,
      submittedBy: initialExpense?.submittedBy || driverDisplayName,
      ...((type === 'fuel' || type === 'operating') && tripId ? { tripId } : {}),
      ...(type === 'fuel'
        ? {
            litres: Number.isFinite(canonicalLitres) ? canonicalLitres : 0,
            ...(volumeUnit === 'gal' && Number.isFinite(parsedRawVolume) && parsedRawVolume > 0
              ? { originalVolume: Number(parsedRawVolume.toFixed(3)) }
              : {}),
            originalVolumeUnit: volumeUnit,
            pricePerLitre: isFuelDraft ? canonicalPricePerLitreCad ?? 0 : canonicalPricePerLitreCad,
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
            ...(normalizedExpensePositions.length > 0
              ? { positions: normalizedExpensePositions }
              : {}),
            ...(type === 'maintenance' && finalPlanIds.length > 0
              ? { maintenancePlanIds: finalPlanIds }
              : {}),
            ...(cleanLineItems ? { lineItems: cleanLineItems } : {}),
            ...(type === 'insurance' && Number.isFinite(parsedMonths) && parsedMonths >= 1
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

    // Check whether saving this completed fuel entry sits right before a Missed Fill-Up entry (< 600 km)
    let showMissedNeighborHint = false;
    if (type === 'fuel' && !isFuelDraft && Math.round(parsedOdo) > 0) {
      const savedOdo = Math.round(parsedOdo);
      const savedKey = `${date}T${trimmedTime || '00:00'}`;
      const followingFuel = expenses
        .filter(
          (item) =>
            item.vehicleId === vehicleId &&
            item.type === 'fuel' &&
            !item.deletedAt &&
            item.id !== initialExpense?.id &&
            !item.isDraft
        )
        .sort((a, b) => {
          const dCmp = a.date.localeCompare(b.date);
          if (dCmp !== 0) return dCmp;
          const tCmp = (a.time || '00:00').localeCompare(b.time || '00:00');
          if (tCmp !== 0) return tCmp;
          return a.odometer - b.odometer;
        })
        .find((item) => {
          const itemKey = `${item.date}T${item.time || '00:00'}`;
          return itemKey > savedKey || (itemKey === savedKey && item.odometer > savedOdo);
        });

      if (
        followingFuel &&
        followingFuel.missedFillUp === true &&
        followingFuel.odometer > savedOdo &&
        followingFuel.odometer - savedOdo < 600
      ) {
        showMissedNeighborHint = true;
      }
    }

    try {
      setSubmitting(true);
      const attachedFiles = manualAttachments.map((a) => a.file);
      const issuesToResolve =
        type === 'maintenance' && selectedIssueIds.length > 0 ? selectedIssueIds : undefined;
      let savedExpenseId: string;
      if (initialExpense) {
        await editExpense(
          initialExpense.id,
          draft,
          attachedFiles.length > 0 ? attachedFiles : null,
          issuesToResolve
        );
        savedExpenseId = initialExpense.id;
      } else {
        savedExpenseId = await addExpense(
          draft,
          attachedFiles.length > 0 ? attachedFiles : null,
          issuesToResolve
        );
      }

      // Wave 2: Post-save DIY parts deduction & brake/consumable wear check-ins/resets
      if (type === 'maintenance') {
        if (partsSelections.length > 0) {
          await deductPartsForMaintenance(partsSelections);
        }

        const effectiveWearOdo =
          Math.round(parsedOdo) > 0
            ? Math.round(parsedOdo)
            : isTrailerAsset
            ? trailerTowedOdometer
            : latestOdoHint;
        const resetSet = new Set(resetWearItemIds);
        for (const wearId of resetSet) {
          await resetWearItemToNew(
            wearId,
            {
              date,
              odometer: effectiveWearOdo,
              expenseId: savedExpenseId,
              notes: subCategory || 'Replaced',
            },
            { silent: true }
          );
        }
        for (const [wearId, rawVal] of Object.entries(wearReadingInputs)) {
          if (resetSet.has(wearId)) continue;
          const trimmedVal = rawVal.trim();
          if (!trimmedVal) continue;
          const parsedVal = parseFloat(trimmedVal);
          if (Number.isFinite(parsedVal) && parsedVal >= 0) {
            await appendWearReading(
              wearId,
              {
                date,
                odometer: effectiveWearOdo,
                value: parsedVal,
                expenseId: savedExpenseId,
              },
              { silent: true }
            );
          }
        }
      }

      if (!initialExpense) {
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
        setIsDraft(false);
        setSelectedPlanIds([]);
        setSelectedIssueIds([]);
        setPositions([]);
        setSplitEnabled(false);
        setLineItems([]);
        setLineItemsAutoSumTotal(true);
        setScanReviewWarnings([]);
        setScanNeedsReview(false);
        setScanHasTankOverflow(false);
        setNextDueOdometer('');
        setNextDueDate('');
        setWarrantyExpires('');
        setShowIntervalSection(false);
        setShowWearMeasurements(false);
        setWearReadingInputs({});
        setResetWearItemIds([]);
        setShowPartsShelfPicker(false);
        setSelectedShelfParts({});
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
      if (showMissedNeighborHint) {
        pushToast(
          'The next fill-up is marked Missed Fill-Up. Uncheck it if this entry closed the gap.',
          'info'
        );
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
    isTrailerAsset,
    trailerTowedOdometer,
    trailerMileageSummary,
    primaryTowVehicle,
    handleSwitchToTowVehicleForFuel,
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
    setTotalCost: handleNonFuelTotalCostChange,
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
    isDraft,
    setIsDraft,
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
    positions,
    setPositions,
    vehiclePlans,
    selectedPlanIds,
    setSelectedPlanIds,
    openIssuesForVehicle,
    selectedIssueIds,
    setSelectedIssueIds,
    splitEnabled,
    handleToggleSplit,
    lineItems,
    handleAddLineItem,
    handleUpdateLineItem,
    handleRemoveLineItem,
    lineItemsAutoSumTotal,
    handleSyncTotalToLineItemsSum,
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
    activeWearItemsForVehicle,
    showWearCheckInSection,
    resettableWearItems,
    showWearMeasurements,
    setShowWearMeasurements,
    wearReadingInputs,
    setWearReadingInputs,
    resetWearItemIds,
    setResetWearItemIds,
    availableShelfParts,
    showPartsShelfPicker,
    setShowPartsShelfPicker,
    selectedShelfParts,
    setSelectedShelfParts,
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
    scanReviewWarnings,
    scanNeedsReview,
    scanHasTankOverflow,
    dismissScanReviewBanner,
    applyScannedReceiptToForm,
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
