import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  ChevronDown,
  ChevronUp,
  FileText,
  Fuel,
  Loader2,
  Paperclip,
  Receipt,
  ShieldCheck,
  Sparkles,
  Trash2,
  Truck,
  Wrench,
  X,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { IsoDateInput } from './IsoDateInput';
import { getLocalDateString, getLocalTimeString } from '../utils/telemetry';
import type { PreparedReceiptFile } from '../utils/receiptMedia';
import {
  INSURANCE_SUBCATEGORIES,
  extractPositionsFromText,
  getDefaultSubCategoryForType,
  getOperatingSubCategoriesForAsset,
  isValidSubCategoryForType,
  normalizeWheelPositions,
  resolveNonFuelSubCategory,
} from '../data/expenseTaxonomy';
import { MaintenanceTaxonomyPicker } from '../features/expenses/MaintenanceTaxonomyPicker';
import {
  CURRENCY_CODES,
  FUEL_GRADES,
  US_GALLON_TO_LITRES,
  type CurrencyCode,
  type ExpenseDraft,
  type ExpenseType,
  type FuelGrade,
  type ScannedReceiptData,
  type VolumeUnit,
  type WheelPosition,
} from '../types';

interface ReceiptReviewDrawerProps {
  open: boolean;
  preparedFile: PreparedReceiptFile | null;
  extracted: ScannedReceiptData | null;
  scanMode: 'ai' | 'manual';
  scanNotice?: string | null;
  defaultVehicleId?: string;
  onClose: () => void;
  onSaved?: () => void;
  onApplyToForm?: (extracted: ScannedReceiptData, file: PreparedReceiptFile | null) => void;
}

type FuelCalcField = 'litres' | 'pricePerLitre' | 'totalCost';

export const ReceiptReviewDrawer: React.FC<ReceiptReviewDrawerProps> = ({
  open,
  preparedFile,
  extracted,
  scanMode,
  scanNotice,
  defaultVehicleId,
  onClose,
  onSaved,
  onApplyToForm,
}) => {
  const {
    vehicles: allFleetVehicles,
    motorizedVehicles,
    activeVehicleId,
    trips,
    driverDisplayName,
    addExpense,
  } = useApp();

  const activeVehicles = useMemo(
    () => motorizedVehicles.filter((v) => v.isActive !== false),
    [motorizedVehicles]
  );

  const [vehicleId, setVehicleId] = useState<string>('');
  const [type, setType] = useState<ExpenseType>('fuel');
  const [subCategory, setSubCategory] = useState<string>('Oil Change');
  const [date, setDate] = useState<string>(getLocalDateString());
  const [time, setTime] = useState<string>(getLocalTimeString());
  const [odometer, setOdometer] = useState<string>('');
  const [totalCost, setTotalCost] = useState<string>('');
  const [currency, setCurrency] = useState<CurrencyCode>('CAD');
  const [exchangeRateToCad, setExchangeRateToCad] = useState<string>('1.38');
  const [volumeUnit, setVolumeUnit] = useState<VolumeUnit>('L');
  const [litres, setLitres] = useState<string>('');
  const [pricePerLitre, setPricePerLitre] = useState<string>('');
  const [pumpDiscountPerLitre, setPumpDiscountPerLitre] = useState<string>('');
  const [fuelGrade, setFuelGrade] = useState<FuelGrade>('Regular');
  const [isFullTank, setIsFullTank] = useState<boolean>(true);
  const [towing, setTowing] = useState<boolean>(false);
  const [vendor, setVendor] = useState<string>('');
  const [brand, setBrand] = useState<string>('');
  const [notes, setNotes] = useState<string>('');
  const [nextDueOdometer, setNextDueOdometer] = useState<string>('');
  const [positions, setPositions] = useState<WheelPosition[]>([]);
  const [nextDueDate, setNextDueDate] = useState<string>('');
  const [warrantyExpires, setWarrantyExpires] = useState<string>('');
  const [showIntervalSection, setShowIntervalSection] = useState<boolean>(false);
  const [tripId, setTripId] = useState<string>('');
  const [keepAttachment, setKeepAttachment] = useState<boolean>(true);
  const [saving, setSaving] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const editedPairRef = useRef<FuelCalcField[]>(['litres', 'pricePerLitre']);

  // Hydrate editable review fields whenever a new scan or file opens the drawer
  useEffect(() => {
    if (!open) return;

    const fallbackVehicle =
      defaultVehicleId ||
      activeVehicleId ||
      activeVehicles[0]?.id ||
      allFleetVehicles[0]?.id ||
      '';
    const vehObj = allFleetVehicles.find((v) => v.id === fallbackVehicle);
    const fallbackIsTrailer = vehObj?.vehicleType === 'trailer';
    const rawType: ExpenseType = extracted?.type || (fallbackIsTrailer ? 'maintenance' : 'fuel');
    const nextType: ExpenseType = fallbackIsTrailer && rawType === 'fuel' ? 'maintenance' : rawType;
    const nextUnit: VolumeUnit = extracted?.originalVolumeUnit === 'gal' ? 'gal' : 'L';
    const nextCurrency: CurrencyCode = extracted?.entryCurrency || extracted?.currency || 'CAD';
    const nativeTotal =
      extracted?.originalTotalCost !== undefined && extracted.originalTotalCost !== null
        ? extracted.originalTotalCost
        : extracted?.totalCost;
    const nativeVol =
      extracted?.originalVolume !== undefined && extracted.originalVolume !== null
        ? extracted.originalVolume
        : extracted?.litres;
    const nativePrice =
      extracted?.pricePerUnit !== undefined && extracted.pricePerUnit !== null
        ? extracted.pricePerUnit
        : extracted?.pricePerLitre;

    setVehicleId(fallbackVehicle);
    setType(nextType);
    setDate(extracted?.date || getLocalDateString());
    // Never invent time on an AI scan when not printed on the receipt
    setTime(scanMode === 'ai' ? extracted?.time || '' : getLocalTimeString());
    setOdometer(
      extracted?.odometer !== undefined && extracted.odometer !== null
        ? String(Math.round(extracted.odometer))
        : ''
    );
    setTotalCost(nativeTotal !== undefined && nativeTotal !== null ? nativeTotal.toFixed(2) : '');
    setCurrency(nextCurrency);
    setExchangeRateToCad('1.38');
    setVolumeUnit(nextUnit);
    setLitres(nativeVol !== undefined && nativeVol !== null ? String(nativeVol) : '');
    setPricePerLitre(nativePrice !== undefined && nativePrice !== null ? String(nativePrice) : '');
    setPumpDiscountPerLitre(
      extracted?.pumpDiscountPerLitre !== undefined &&
        extracted.pumpDiscountPerLitre !== null &&
        extracted.pumpDiscountPerLitre > 0
        ? String(extracted.pumpDiscountPerLitre)
        : ''
    );
    setFuelGrade(extracted?.fuelGrade || vehObj?.fuelType || 'Regular');
    setIsFullTank(true);
    setTowing(false);

    if (nextType !== 'fuel') {
      const resolvedSub = resolveNonFuelSubCategory(nextType, extracted?.subCategory);
      setSubCategory(resolvedSub);
      setPositions(
        nextType === 'maintenance' ? extractPositionsFromText(resolvedSub).positions : []
      );
    } else {
      setSubCategory('');
      setPositions([]);
    }

    setVendor(extracted?.vendor || '');
    setBrand(extracted?.brand || '');
    setNotes(extracted?.notes || '');
    const extNextOdo =
      nextType === 'maintenance' &&
      extracted?.nextDueOdometer !== undefined &&
      extracted.nextDueOdometer !== null
        ? String(Math.round(extracted.nextDueOdometer))
        : '';
    const extNextDate = nextType === 'maintenance' ? extracted?.nextDueDate || '' : '';
    const extWarranty = nextType === 'maintenance' ? extracted?.warrantyExpires || '' : '';
    setNextDueOdometer(extNextOdo);
    setNextDueDate(extNextDate);
    setWarrantyExpires(extWarranty);
    setShowIntervalSection(Boolean(extNextOdo || extNextDate || extWarranty));
    setKeepAttachment(Boolean(preparedFile));
    setErrorMsg(null);

    // Pre-select active trip for fuel/operating if one exists
    const activeTrip = trips.find((t) =>
      fallbackIsTrailer
        ? t.trailerId === fallbackVehicle && t.status === 'active'
        : t.vehicleId === fallbackVehicle && t.status === 'active'
    );
    setTripId(nextType === 'fuel' || nextType === 'operating' ? activeTrip?.id || '' : '');
  }, [
    open,
    extracted,
    preparedFile,
    scanMode,
    defaultVehicleId,
    activeVehicleId,
    activeVehicles,
    allFleetVehicles,
    trips,
  ]);

  // Escape key closes review without saving
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !saving) onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, saving, onClose]);

  const selectedVehicle = useMemo(
    () => allFleetVehicles.find((v) => v.id === vehicleId) || null,
    [allFleetVehicles, vehicleId]
  );
  const isTrailerSelected = selectedVehicle?.vehicleType === 'trailer';

  const vehicleTrips = useMemo(
    () =>
      isTrailerSelected
        ? trips.filter((t) => t.trailerId === vehicleId)
        : trips.filter((t) => t.vehicleId === vehicleId),
    [trips, vehicleId, isTrailerSelected]
  );

  const reviewWarnings = useMemo(() => {
    const list: string[] = Array.isArray(extracted?.warnings) ? [...extracted.warnings] : [];
    const parsedVol = parseFloat(litres);
    if (type === 'fuel' && Number.isFinite(parsedVol) && parsedVol > 0) {
      const canonicalL = volumeUnit === 'gal' ? parsedVol * US_GALLON_TO_LITRES : parsedVol;
      const cap = selectedVehicle?.fuelTankCapacityLitres;
      if (typeof cap === 'number' && cap > 0 && canonicalL > cap * 1.05) {
        const capMsg = `Fuel volume (${canonicalL.toFixed(1)} L) exceeds ${
          selectedVehicle?.name || 'vehicle'
        } tank capacity (${cap} L) by >5% — verify volume and L vs. US gal.`;
        if (!list.some((w) => w.toLowerCase().includes('tank capacity'))) {
          list.push(capMsg);
        }
      }
    }
    return list;
  }, [extracted?.warnings, litres, type, volumeUnit, selectedVehicle]);

  const showAmberReviewBanner = Boolean(extracted?.needsReview || reviewWarnings.length > 0);

  if (!open) return null;

  const handleTypeChange = (nextType: ExpenseType) => {
    if (isTrailerSelected && nextType === 'fuel') return;
    const prevType = type;
    setType(nextType);
    setPositions([]);
    if (prevType === 'fuel' && nextType !== 'fuel') {
      setLitres('');
      setPricePerLitre('');
      setPumpDiscountPerLitre('');
    }
    if (prevType === 'insurance' && nextType !== 'insurance') {
      setNextDueDate('');
    }
    setSubCategory(
      nextType === 'fuel' ? '' : getDefaultSubCategoryForType(nextType, selectedVehicle)
    );
  };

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

  const handleApproveAndSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    if (!vehicleId) {
      setErrorMsg('Select a vehicle (add a vehicle in Settings if your garage is empty).');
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

    const parsedRawVol = parseFloat(litres);
    const canonicalLitres =
      Number.isFinite(parsedRawVol) && parsedRawVol > 0
        ? volumeUnit === 'gal'
          ? Number((parsedRawVol * US_GALLON_TO_LITRES).toFixed(3))
          : Number(parsedRawVol.toFixed(3))
        : NaN;
    const parsedRawPrice = parseFloat(pricePerLitre);
    const parsedDiscount = pumpDiscountPerLitre.trim() ? parseFloat(pumpDiscountPerLitre) : 0;
    const validDiscount =
      Number.isFinite(parsedDiscount) && parsedDiscount > 0
        ? Number(parsedDiscount.toFixed(4))
        : undefined;

    if (type === 'fuel') {
      if (isTrailerSelected) {
        setErrorMsg('Fuel fill-ups must be logged on a tow vehicle with Towing enabled.');
        return;
      }
      if (!Number.isFinite(canonicalLitres) || canonicalLitres <= 0) {
        setErrorMsg(`Enter fuel volume in ${volumeUnit === 'gal' ? 'US gallons' : 'litres'}.`);
        return;
      }
      if (parsedOdo <= 0) {
        setErrorMsg('Enter current odometer (km) for fuel economy calculations.');
        return;
      }
    }

    const canonicalPriceCad =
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
    const normalizedPositions =
      type === 'maintenance' ? normalizeWheelPositions(positions) : [];

    const draft: ExpenseDraft = {
      vehicleId,
      date,
      ...(time.trim() && /^[0-2][0-9]:[0-5][0-9]$/.test(time.trim()) ? { time: time.trim() } : {}),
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
      notes: notes.trim(),
      submittedBy: driverDisplayName,
      ...((type === 'fuel' || type === 'operating') && tripId ? { tripId } : {}),
      ...(type === 'fuel'
        ? {
            litres: Number.isFinite(canonicalLitres) ? canonicalLitres : undefined,
            ...(volumeUnit === 'gal' && Number.isFinite(parsedRawVol)
              ? { originalVolume: Number(parsedRawVol.toFixed(3)) }
              : {}),
            originalVolumeUnit: volumeUnit,
            pricePerLitre: canonicalPriceCad,
            ...(validDiscount !== undefined ? { pumpDiscountPerLitre: validDiscount } : {}),
            isFullTank,
            fuelGrade,
            towing,
          }
        : {
            subCategory,
            ...(normalizedPositions.length > 0 ? { positions: normalizedPositions } : {}),
            ...((type === 'maintenance' || type === 'operating') &&
            Array.isArray(extracted?.lineItems) &&
            extracted.lineItems.length >= 2
              ? {
                  lineItems: extracted.lineItems.map((li, idx) => ({
                    id: `scan-${Date.now()}-${idx}`,
                    label: li.label,
                    amount: Number(
                      (li.amount * (currency === 'USD' ? parsedFx : 1)).toFixed(2)
                    ),
                    ...(li.subCategory ? { subCategory: li.subCategory } : {}),
                  })),
                }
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
      setSaving(true);
      await addExpense(draft, keepAttachment && preparedFile ? preparedFile.file : null);
      onSaved?.();
      onClose();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not save approved entry.');
    } finally {
      setSaving(false);
    }
  };

  const inputClass =
    'w-full h-10 rounded-lg border border-[#D4CEC2] dark:border-[#343A35] bg-[#FFFFFF] dark:bg-[#1E211F] px-3 text-sm text-[#1A1D1A] dark:text-[#F2EFE9] placeholder:text-[#555B55]/60 dark:placeholder:text-[#9FA6A0]/50 focus:outline-none focus:border-[#C96F43] focus:ring-2 focus:ring-[#C96F43]/20';

  const typeOptions: { id: ExpenseType; label: string; Icon: React.FC<{ className?: string }> }[] = [
    { id: 'fuel', label: 'Fuel', Icon: Fuel },
    { id: 'maintenance', label: 'Maint.', Icon: Wrench },
    { id: 'insurance', label: 'Insurance', Icon: ShieldCheck },
    { id: 'operating', label: 'Operating', Icon: Receipt },
  ];

  const flatSubCategories =
    type === 'insurance'
      ? INSURANCE_SUBCATEGORIES
      : getOperatingSubCategoriesForAsset(selectedVehicle);
  const hasLegacyFlatSub =
    type !== 'maintenance' &&
    type !== 'fuel' &&
    Boolean(subCategory) &&
    !(flatSubCategories as readonly string[]).includes(subCategory);

  return (
    <div className="fixed inset-0 z-50 flex justify-end" role="dialog" aria-modal="true">
      <div
        className="fixed inset-0 bg-[#181A18]/60 backdrop-blur-[2px]"
        onClick={() => !saving && onClose()}
      />

      <div className="relative z-10 w-full max-w-xl bg-[#F7F5F0] dark:bg-[#242825] border-l border-[#D4CEC2] dark:border-[#343A35] h-full flex flex-col shadow-2xl">
        {/* Sticky Drawer Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-[#D4CEC2] dark:border-[#343A35] shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-lg bg-[#C96F43]/15 text-[#C96F43] flex items-center justify-center shrink-0">
              {scanMode === 'ai' ? (
                <Sparkles className="w-4 h-4" />
              ) : (
                <Paperclip className="w-4 h-4" />
              )}
            </div>
            <div className="min-w-0">
              <h2 className="text-base font-semibold text-[#1A1D1A] dark:text-[#F2EFE9] truncate">
                Review &amp; Approve Receipt
              </h2>
              <p className="text-xs text-[#555B55] dark:text-[#9FA6A0] truncate">
                {scanMode === 'ai'
                  ? 'Verify AI-extracted values before saving to your ledger'
                  : 'Fill in details for your attached receipt file'}
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={saving}
            onClick={onClose}
            aria-label="Cancel review"
            className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg text-[#555B55] dark:text-[#9FA6A0] hover:bg-[#EBE7DF] dark:hover:bg-[#181A18]"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Scrollable Form Body */}
        <form onSubmit={handleApproveAndSave} className="flex-1 overflow-y-auto p-5 space-y-4">
          {showAmberReviewBanner && (
            <div
              role="status"
              className="rounded-lg border border-amber-500/60 bg-amber-500/12 px-3.5 py-3 text-xs text-amber-950 dark:text-amber-200 space-y-1.5"
            >
              <div className="flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                <div className="space-y-1 min-w-0">
                  <p className="font-semibold">
                    Verify scanned fields before saving
                  </p>
                  {reviewWarnings.length > 0 ? (
                    <ul className="list-disc pl-4 space-y-0.5 text-[11px]">
                      {reviewWarnings.map((warn, idx) => (
                        <li key={idx}>{warn}</li>
                      ))}
                    </ul>
                  ) : (
                    <p className="text-[11px]">
                      Some receipt digits or units were unclear — double-check volume, unit price,
                      currency, and total cost before saving.
                    </p>
                  )}
                </div>
              </div>
            </div>
          )}

          {scanNotice && (
            <div className="rounded-lg border border-[#87968D]/60 bg-[#87968D]/10 px-3.5 py-2.5 text-xs text-[#1A1D1A] dark:text-[#F2EFE9]">
              {scanNotice}
            </div>
          )}

          {/* Receipt Preview Strip */}
          {preparedFile && (
            <div className="rounded-xl border border-[#D4CEC2] dark:border-[#343A35] bg-[#EBE7DF]/60 dark:bg-[#181A18]/60 p-3 flex items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                {preparedFile.isPdf ? (
                  <div className="w-14 h-14 rounded-lg bg-[#C96F43]/15 border border-[#C96F43]/30 flex flex-col items-center justify-center text-[#C96F43] shrink-0">
                    <FileText className="w-5 h-5" />
                    <span className="text-[10px] font-mono font-bold mt-0.5">PDF</span>
                  </div>
                ) : preparedFile.previewUrl ? (
                  <img
                    src={preparedFile.previewUrl}
                    alt="Receipt preview thumbnail"
                    className="w-14 h-14 rounded-lg object-cover border border-[#D4CEC2] dark:border-[#343A35] shrink-0"
                  />
                ) : null}
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-[#1A1D1A] dark:text-[#F2EFE9] truncate">
                    {preparedFile.fileName}
                  </p>
                  <p className="text-[11px] font-mono text-[#555B55] dark:text-[#9FA6A0]">
                    {(preparedFile.file.size / 1024).toFixed(0)} KB ·{' '}
                    {keepAttachment ? 'Will archive with entry' : 'Attachment removed'}
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={() => setKeepAttachment((prev) => !prev)}
                className={`min-h-[34px] px-2.5 rounded-lg text-xs font-medium inline-flex items-center gap-1 shrink-0 transition-colors ${
                  keepAttachment
                    ? 'border border-[#D4CEC2] dark:border-[#343A35] text-[#555B55] dark:text-[#9FA6A0] hover:text-[#C96F43]'
                    : 'bg-[#87968D] text-white'
                }`}
              >
                {keepAttachment ? (
                  <>
                    <Trash2 className="w-3.5 h-3.5" />
                    Detach
                  </>
                ) : (
                  <>
                    <Paperclip className="w-3.5 h-3.5" />
                    Keep File
                  </>
                )}
              </button>
            </div>
          )}

          {/* Vehicle / Asset Selector */}
          <div>
            <label className="block text-xs font-medium text-[#555B55] dark:text-[#9FA6A0] mb-1.5">
              {isTrailerSelected ? 'Trailer Asset' : 'Vehicle'}
            </label>
            {allFleetVehicles.length === 0 ? (
              <p className="rounded-lg border border-[#C96F43]/50 bg-[#C96F43]/10 p-3 text-xs text-[#C96F43]">
                No vehicles found in this household yet. Add a vehicle in Settings first.
              </p>
            ) : (
              <select
                value={vehicleId}
                onChange={(e) => {
                  const nextId = e.target.value;
                  setVehicleId(nextId);
                  const nextAsset = allFleetVehicles.find((v) => v.id === nextId);
                  if (nextAsset?.vehicleType === 'trailer' && type === 'fuel') {
                    setType('maintenance');
                    setSubCategory(getDefaultSubCategoryForType('maintenance', nextAsset));
                  } else if (
                    nextAsset &&
                    type !== 'fuel' &&
                    !isValidSubCategoryForType(type, subCategory, nextAsset)
                  ) {
                    setSubCategory(getDefaultSubCategoryForType(type, nextAsset));
                    setPositions([]);
                  }
                }}
                required
                className={inputClass}
              >
                {allFleetVehicles.map((veh) => (
                  <option key={veh.id} value={veh.id}>
                    {veh.name} ({veh.year} {veh.make} {veh.model})
                    {veh.vehicleType === 'trailer' ? ' · Trailer' : ''}
                  </option>
                ))}
              </select>
            )}
          </div>

          {/* Category */}
          <div>
            <label className="block text-xs font-medium text-[#555B55] dark:text-[#9FA6A0] mb-1.5">
              Category
            </label>
            <div className="grid grid-cols-4 gap-1 p-1 rounded-lg bg-[#E3DED4] dark:bg-[#1E211F]">
              {typeOptions.map(({ id, label, Icon }) => {
                const active = type === id;
                const disabled = id === 'fuel' && isTrailerSelected;
                return (
                  <button
                    key={id}
                    type="button"
                    disabled={disabled}
                    onClick={() => handleTypeChange(id)}
                    className={`min-h-[38px] flex items-center justify-center gap-1 rounded-md text-xs font-medium transition-colors ${
                      active
                        ? 'bg-[#C96F43] text-white'
                        : disabled
                        ? 'text-[#555B55]/45 dark:text-[#9FA6A0]/40 cursor-not-allowed'
                        : 'text-[#555B55] dark:text-[#9FA6A0] hover:text-[#1A1D1A] dark:hover:text-[#F2EFE9]'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5 hidden sm:inline shrink-0" />
                    <span>{label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Date, Time & Odometer */}
          <div className="grid grid-cols-12 gap-2.5">
            <div className="col-span-6 sm:col-span-4">
              <label className="block text-xs font-medium text-[#555B55] dark:text-[#9FA6A0] mb-1">
                Date
              </label>
              <IsoDateInput
                required
                ariaLabel="Receipt Date (yyyy-mm-dd)"
                value={date}
                onChange={setDate}
                className={inputClass}
              />
            </div>
            <div className="col-span-6 sm:col-span-3">
              <label className="block text-xs font-medium text-[#555B55] dark:text-[#9FA6A0] mb-1">
                Time
              </label>
              <input
                type="time"
                value={time}
                onChange={(e) => setTime(e.target.value)}
                className={`${inputClass} font-mono tabular-nums`}
              />
            </div>
            <div className="col-span-12 sm:col-span-5">
              <label className="block text-xs font-medium text-[#555B55] dark:text-[#9FA6A0] mb-1">
                Odometer (km)
              </label>
              <input
                type="number"
                inputMode="numeric"
                min="0"
                step="1"
                placeholder="Enter current km"
                value={odometer}
                onChange={(e) => setOdometer(e.target.value)}
                className={`${inputClass} font-mono tabular-nums`}
              />
            </div>
          </div>

          {/* Fuel vs Non-Fuel Details */}
          {type === 'fuel' ? (
            <div className="space-y-3">
              <div className="grid grid-cols-2 sm:grid-cols-12 gap-2.5">
                <div className="sm:col-span-4">
                  <div className="flex items-center justify-between mb-1">
                    <label className="text-xs font-medium text-[#555B55] dark:text-[#9FA6A0]">
                      Volume ({volumeUnit})
                    </label>
                    <div className="inline-flex rounded bg-[#E3DED4] dark:bg-[#1E211F] p-0.5">
                      {(['L', 'gal'] as VolumeUnit[]).map((u) => (
                        <button
                          key={u}
                          type="button"
                          onClick={() => setVolumeUnit(u)}
                          className={`px-1.5 py-0.5 rounded text-[10px] font-mono font-semibold ${
                            volumeUnit === u
                              ? 'bg-[#F7F5F0] dark:bg-[#242825] text-[#1A1D1A] dark:text-[#F2EFE9]'
                              : 'text-[#555B55] dark:text-[#9FA6A0]'
                          }`}
                        >
                          {u}
                        </button>
                      ))}
                    </div>
                  </div>
                  <input
                    type="number"
                    inputMode="decimal"
                    step="0.001"
                    min="0"
                    placeholder={volumeUnit === 'gal' ? '18.500' : '74.500'}
                    value={litres}
                    onChange={(e) => handleFuelNumberChange('litres', e.target.value)}
                    className={`${inputClass} font-mono tabular-nums`}
                  />
                </div>
                <div className="sm:col-span-3">
                  <label className="block text-xs font-medium text-[#555B55] dark:text-[#9FA6A0] mb-1">
                    Price / {volumeUnit}
                  </label>
                  <input
                    type="number"
                    inputMode="decimal"
                    step="0.001"
                    min="0"
                    placeholder={volumeUnit === 'gal' ? '3.899' : '1.789'}
                    value={pricePerLitre}
                    onChange={(e) => handleFuelNumberChange('pricePerLitre', e.target.value)}
                    className={`${inputClass} font-mono tabular-nums`}
                  />
                </div>
                <div className="col-span-2 sm:col-span-5">
                  <div className="flex items-center justify-between mb-1">
                    <label className="text-xs font-medium text-[#555B55] dark:text-[#9FA6A0]">
                      Total Cost ({currency})
                    </label>
                    <div className="inline-flex rounded bg-[#E3DED4] dark:bg-[#1E211F] p-0.5">
                      {CURRENCY_CODES.map((code) => (
                        <button
                          key={code}
                          type="button"
                          onClick={() => setCurrency(code)}
                          className={`px-1.5 py-0.5 rounded text-[10px] font-mono font-semibold ${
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
                    type="number"
                    inputMode="decimal"
                    step="0.01"
                    min="0"
                    required
                    placeholder="133.28"
                    value={totalCost}
                    onChange={(e) => handleFuelNumberChange('totalCost', e.target.value)}
                    className={`${inputClass} font-mono font-semibold tabular-nums`}
                  />
                </div>
              </div>

              {(currency === 'USD' || pumpDiscountPerLitre) && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div>
                    <label className="block text-[11px] font-medium text-[#555B55] dark:text-[#9FA6A0] mb-1">
                      Pump / Loyalty Discount ($/L)
                    </label>
                    <input
                      type="number"
                      inputMode="decimal"
                      step="0.001"
                      min="0"
                      placeholder="0.030"
                      value={pumpDiscountPerLitre}
                      onChange={(e) => setPumpDiscountPerLitre(e.target.value)}
                      className={`${inputClass} font-mono tabular-nums`}
                    />
                  </div>
                  {currency === 'USD' && (
                    <div>
                      <label className="block text-[11px] font-medium text-[#555B55] dark:text-[#9FA6A0] mb-1">
                        USD → CAD Rate
                      </label>
                      <input
                        type="number"
                        inputMode="decimal"
                        step="0.0001"
                        min="0.1"
                        value={exchangeRateToCad}
                        onChange={(e) => setExchangeRateToCad(e.target.value)}
                        className={`${inputClass} font-mono tabular-nums`}
                      />
                    </div>
                  )}
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div>
                  <label className="block text-xs font-medium text-[#555B55] dark:text-[#9FA6A0] mb-1">
                    Fuel Grade
                  </label>
                  <select
                    value={fuelGrade}
                    onChange={(e) => setFuelGrade(e.target.value as FuelGrade)}
                    className={inputClass}
                  >
                    {FUEL_GRADES.map((g) => (
                      <option key={g} value={g}>
                        {g}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="grid grid-cols-2 gap-2 self-end">
                  <button
                    type="button"
                    onClick={() => setIsFullTank((p) => !p)}
                    className={`h-10 flex items-center justify-center gap-1.5 rounded-lg border text-xs font-medium ${
                      isFullTank
                        ? 'border-[#87968D] bg-[#87968D]/15 text-[#1A1D1A] dark:text-[#F2EFE9]'
                        : 'border-[#C96F43] bg-[#C96F43]/10 text-[#C96F43]'
                    }`}
                  >
                    <Check className={`w-3.5 h-3.5 ${isFullTank ? 'text-[#87968D]' : 'opacity-30'}`} />
                    {isFullTank ? 'Full' : 'Partial'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setTowing((p) => !p)}
                    className={`h-10 flex items-center justify-center gap-1.5 rounded-lg border text-xs font-medium ${
                      towing
                        ? 'border-[#C96F43] bg-[#C96F43]/15 text-[#C96F43]'
                        : 'border-[#D4CEC2] dark:border-[#343A35] text-[#555B55] dark:text-[#9FA6A0]'
                    }`}
                  >
                    <Truck className="w-3.5 h-3.5" />
                    {towing ? 'Towing' : 'No Tow'}
                  </button>
                </div>
              </div>
            </div>
          ) : (
            <div className="space-y-3">
              {type === 'maintenance' && (
                <MaintenanceTaxonomyPicker
                  subCategory={subCategory}
                  positions={positions}
                  onChange={(nextSub, nextPos) => {
                    setSubCategory(nextSub);
                    setPositions(nextPos);
                  }}
                  inputClass={inputClass}
                  compact
                  idPrefix="review-maint"
                  assetType={selectedVehicle?.vehicleType || 'vehicle'}
                  trailerType={selectedVehicle?.trailerType}
                />
              )}
              <div className={type === 'maintenance' ? 'grid grid-cols-1 gap-3' : 'grid grid-cols-1 sm:grid-cols-2 gap-3'}>
                {type !== 'maintenance' && (
                  <div>
                    <label className="block text-xs font-medium text-[#555B55] dark:text-[#9FA6A0] mb-1">
                      Sub-Category
                    </label>
                    <select
                      value={subCategory}
                      onChange={(e) => setSubCategory(e.target.value)}
                      className={inputClass}
                    >
                      {hasLegacyFlatSub && (
                        <option value={subCategory}>{subCategory} (Legacy)</option>
                      )}
                      {flatSubCategories.map((cat) => (
                        <option key={cat} value={cat}>
                          {cat}
                        </option>
                      ))}
                    </select>
                  </div>
                )}
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="text-xs font-medium text-[#555B55] dark:text-[#9FA6A0]">
                      Total Cost
                    </label>
                    <div className="inline-flex rounded bg-[#E3DED4] dark:bg-[#1E211F] p-0.5">
                      {CURRENCY_CODES.map((code) => (
                        <button
                          key={code}
                          type="button"
                          onClick={() => setCurrency(code)}
                          className={`px-1.5 py-0.5 rounded text-[10px] font-mono font-semibold ${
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
                    type="number"
                    inputMode="decimal"
                    step="0.01"
                    min="0"
                    required
                    placeholder="249.50"
                    value={totalCost}
                    onChange={(e) => setTotalCost(e.target.value)}
                    className={`${inputClass} font-mono font-semibold tabular-nums`}
                  />
                </div>
              </div>

              {type === 'maintenance' && (
                <div className="rounded-lg border border-[#D4CEC2] dark:border-[#343A35] bg-[#EBE7DF]/50 dark:bg-[#181A18]/50 p-3 space-y-2.5">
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
                          : 'Optional next due km, due date, or warranty expiration'}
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
                        <label className="block text-[11px] font-medium text-[#555B55] dark:text-[#9FA6A0] mb-1">
                          Next Due Odo (km)
                        </label>
                        <input
                          type="number"
                          inputMode="numeric"
                          min="1"
                          step="1"
                          placeholder={
                            odometer.trim() && Number.isFinite(parseInt(odometer, 10))
                              ? String(parseInt(odometer, 10) + 8000)
                              : 'Odo + 8,000'
                          }
                          value={nextDueOdometer}
                          onChange={(e) => setNextDueOdometer(e.target.value)}
                          className={`${inputClass} font-mono tabular-nums`}
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-medium text-[#555B55] dark:text-[#9FA6A0] mb-1">
                          Next Due Date
                        </label>
                        <IsoDateInput
                          ariaLabel="Next Service Due Date (yyyy-mm-dd)"
                          value={nextDueDate}
                          onChange={setNextDueDate}
                          className={inputClass}
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-medium text-[#555B55] dark:text-[#9FA6A0] mb-1">
                          Warranty Expires
                        </label>
                        <IsoDateInput
                          ariaLabel="Warranty Expiration Date (yyyy-mm-dd)"
                          value={warrantyExpires}
                          onChange={setWarrantyExpires}
                          className={inputClass}
                        />
                      </div>
                    </div>
                  )}
                </div>
              )}

              {(type === 'maintenance' || type === 'operating') &&
                Array.isArray(extracted?.lineItems) &&
                extracted.lineItems.length >= 2 && (
                  <div className="rounded-lg border border-[#87968D]/40 bg-[#87968D]/10 p-3 space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-[#1A1D1A] dark:text-[#F2EFE9]">
                        Detected Split Line Items ({extracted.lineItems.length})
                      </span>
                      {onApplyToForm && (
                        <span className="text-[10px] text-[#555B55] dark:text-[#9FA6A0]">
                          Use “Fill Main Form” to edit or link plans
                        </span>
                      )}
                    </div>
                    <ul className="divide-y divide-[#D4CEC2]/60 dark:divide-[#343A35]/60 text-xs">
                      {extracted.lineItems.map((li, idx) => (
                        <li
                          key={`${li.label}-${idx}`}
                          className="py-1 flex items-center justify-between gap-2"
                        >
                          <span className="text-[#1A1D1A] dark:text-[#F2EFE9] truncate">
                            {li.label}
                            {li.subCategory ? (
                              <span className="text-[#555B55] dark:text-[#9FA6A0]">
                                {' '}
                                · {li.subCategory}
                              </span>
                            ) : null}
                          </span>
                          <span className="font-mono tabular-nums font-semibold text-[#1A1D1A] dark:text-[#F2EFE9] shrink-0">
                            ${li.amount.toFixed(2)}
                          </span>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
            </div>
          )}

          {/* Vendor & Brand */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-[#555B55] dark:text-[#9FA6A0] mb-1">
                Vendor / Station / Dealership
              </label>
              <input
                type="text"
                maxLength={120}
                placeholder="e.g. Chevron, Toyota Service…"
                value={vendor}
                onChange={(e) => setVendor(e.target.value)}
                className={inputClass}
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#555B55] dark:text-[#9FA6A0] mb-1">
                Brand (Optional)
              </label>
              <input
                type="text"
                maxLength={60}
                placeholder="e.g. Chevron, ICBC, Kal Tire…"
                value={brand}
                onChange={(e) => setBrand(e.target.value)}
                className={inputClass}
              />
            </div>
          </div>

          {/* Optional Trip assignment */}
          {(type === 'fuel' || type === 'operating') && vehicleTrips.length > 0 && (
            <div>
              <label className="block text-xs font-medium text-[#555B55] dark:text-[#9FA6A0] mb-1">
                Trip (Optional)
              </label>
              <select
                value={tripId}
                onChange={(e) => setTripId(e.target.value)}
                className={inputClass}
              >
                <option value="">No Trip</option>
                {vehicleTrips.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.status === 'active' ? '● ' : ''}
                    {t.name} ({t.startDate})
                  </option>
                ))}
              </select>
            </div>
          )}

          {/* Notes */}
          <div>
            <label className="block text-xs font-medium text-[#555B55] dark:text-[#9FA6A0] mb-1">
              Notes / Service Line-Item Summary
            </label>
            <textarea
              rows={3}
              maxLength={500}
              placeholder="Line items, invoice number, or observations…"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              className="w-full rounded-lg border border-[#D4CEC2] dark:border-[#343A35] bg-[#FFFFFF] dark:bg-[#1E211F] p-3 text-sm text-[#1A1D1A] dark:text-[#F2EFE9] placeholder:text-[#555B55]/60 dark:placeholder:text-[#9FA6A0]/50 focus:outline-none focus:border-[#C96F43] focus:ring-2 focus:ring-[#C96F43]/20"
            />
          </div>

          {errorMsg && (
            <div
              role="alert"
              className="rounded-lg border border-[#C96F43] bg-[#C96F43]/10 px-3.5 py-2.5 text-xs font-medium text-[#C96F43]"
            >
              {errorMsg}
            </div>
          )}

          {/* Sticky Footer Actions */}
          <div className="flex flex-wrap items-center gap-2.5 pt-2 pb-4">
            <button
              type="button"
              disabled={saving}
              onClick={onClose}
              className="min-h-[46px] px-4 rounded-lg border border-[#D4CEC2] dark:border-[#343A35] text-sm font-medium text-[#1A1D1A] dark:text-[#F2EFE9] hover:bg-[#EBE7DF] dark:hover:bg-[#181A18]"
            >
              Cancel
            </button>
            {onApplyToForm && extracted && (
              <button
                type="button"
                disabled={saving}
                onClick={() => {
                  const parsedVol = parseFloat(litres);
                  const parsedPrice = parseFloat(pricePerLitre);
                  const parsedTotal = parseFloat(totalCost);
                  const parsedOdo = parseFloat(odometer);
                  const parsedDisc = parseFloat(pumpDiscountPerLitre);
                  onApplyToForm(
                    {
                      ...extracted,
                      date: date || null,
                      time: time || null,
                      type,
                      subCategory: type === 'fuel' ? null : subCategory,
                      odometer: Number.isFinite(parsedOdo) && parsedOdo > 0 ? Math.round(parsedOdo) : null,
                      currency,
                      entryCurrency: currency,
                      originalTotalCost: Number.isFinite(parsedTotal) ? parsedTotal : null,
                      totalCost: Number.isFinite(parsedTotal) ? parsedTotal : null,
                      originalVolume: type === 'fuel' && Number.isFinite(parsedVol) ? parsedVol : null,
                      originalVolumeUnit: type === 'fuel' ? volumeUnit : null,
                      pricePerUnit: type === 'fuel' && Number.isFinite(parsedPrice) ? parsedPrice : null,
                      litres:
                        type === 'fuel' && Number.isFinite(parsedVol)
                          ? volumeUnit === 'gal'
                            ? Number((parsedVol * US_GALLON_TO_LITRES).toFixed(3))
                            : parsedVol
                          : null,
                      pumpDiscountPerLitre:
                        type === 'fuel' && Number.isFinite(parsedDisc) && parsedDisc > 0
                          ? parsedDisc
                          : null,
                      fuelGrade: type === 'fuel' ? fuelGrade : null,
                      vendor: vendor || null,
                      brand: brand || null,
                      notes: notes || null,
                      nextDueOdometer:
                        type === 'maintenance' && nextDueOdometer.trim()
                          ? Math.round(Number(nextDueOdometer))
                          : null,
                      nextDueDate: type === 'maintenance' ? nextDueDate || null : null,
                      warrantyExpires: type === 'maintenance' ? warrantyExpires || null : null,
                      warnings: reviewWarnings,
                      needsReview: showAmberReviewBanner,
                    },
                    keepAttachment ? preparedFile : null
                  );
                }}
                className="min-h-[46px] px-3.5 rounded-lg border border-[#C96F43]/60 bg-[#C96F43]/10 hover:bg-[#C96F43]/20 text-xs sm:text-sm font-semibold text-[#C96F43] transition-colors"
              >
                Fill Main Form
              </button>
            )}
            <button
              type="submit"
              disabled={saving || allFleetVehicles.length === 0}
              className="flex-1 min-h-[46px] inline-flex items-center justify-center gap-2 rounded-lg bg-[#C96F43] hover:bg-[#B05B32] disabled:opacity-50 text-white text-sm font-semibold transition-colors"
            >
              {saving && <Loader2 className="w-4 h-4 animate-spin" />}
              {saving ? 'Saving…' : 'Approve & Save'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
