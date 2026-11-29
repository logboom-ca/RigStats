import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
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
  CURRENCY_CODES,
  FUEL_GRADES,
  INSURANCE_OPERATING_SUBCATEGORIES,
  MAINTENANCE_SUBCATEGORIES,
  type CurrencyCode,
  type ExpenseDraft,
  type ExpenseType,
  type FuelGrade,
  type ScannedReceiptData,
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
}) => {
  const { motorizedVehicles: vehicles, activeVehicleId, trips, driverDisplayName, addExpense } =
    useApp();

  const activeVehicles = useMemo(
    () => vehicles.filter((v) => v.isActive !== false),
    [vehicles]
  );

  const [vehicleId, setVehicleId] = useState<string>('');
  const [type, setType] = useState<ExpenseType>('fuel');
  const [subCategory, setSubCategory] = useState<string>('Oil Change');
  const [date, setDate] = useState<string>(getLocalDateString());
  const [time, setTime] = useState<string>(getLocalTimeString());
  const [odometer, setOdometer] = useState<string>('');
  const [totalCost, setTotalCost] = useState<string>('');
  const [currency, setCurrency] = useState<CurrencyCode>('CAD');
  const [litres, setLitres] = useState<string>('');
  const [pricePerLitre, setPricePerLitre] = useState<string>('');
  const [fuelGrade, setFuelGrade] = useState<FuelGrade>('Regular');
  const [isFullTank, setIsFullTank] = useState<boolean>(true);
  const [towing, setTowing] = useState<boolean>(false);
  const [vendor, setVendor] = useState<string>('');
  const [brand, setBrand] = useState<string>('');
  const [notes, setNotes] = useState<string>('');
  const [nextDueOdometer, setNextDueOdometer] = useState<string>('');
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
      defaultVehicleId || activeVehicleId || activeVehicles[0]?.id || vehicles[0]?.id || '';
    const vehObj = vehicles.find((v) => v.id === fallbackVehicle);
    const nextType: ExpenseType = extracted?.type || 'fuel';

    setVehicleId(fallbackVehicle);
    setType(nextType);
    setDate(extracted?.date || getLocalDateString());
    setTime(getLocalTimeString());
    setOdometer(
      extracted?.odometer !== undefined && extracted.odometer !== null
        ? String(extracted.odometer)
        : ''
    );
    setTotalCost(
      extracted?.totalCost !== undefined && extracted.totalCost !== null
        ? extracted.totalCost.toFixed(2)
        : ''
    );
    setCurrency(extracted?.currency || 'CAD');
    setLitres(
      extracted?.litres !== undefined && extracted.litres !== null ? String(extracted.litres) : ''
    );
    setPricePerLitre(
      extracted?.pricePerLitre !== undefined && extracted.pricePerLitre !== null
        ? String(extracted.pricePerLitre)
        : ''
    );
    setFuelGrade(extracted?.fuelGrade || vehObj?.fuelType || 'Regular');
    setIsFullTank(true);
    setTowing(false);

    if (nextType === 'maintenance') {
      setSubCategory(extracted?.subCategory || 'Oil Change');
    } else if (nextType === 'insurance') {
      setSubCategory(extracted?.subCategory || 'Insurance');
    } else if (nextType === 'operating') {
      setSubCategory(extracted?.subCategory || 'Parking/Tolls');
    } else {
      setSubCategory('Oil Change');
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
    const activeTrip = trips.find(
      (t) => t.vehicleId === fallbackVehicle && t.status === 'active'
    );
    setTripId(nextType === 'fuel' || nextType === 'operating' ? activeTrip?.id || '' : '');
  }, [open, extracted, preparedFile, defaultVehicleId, activeVehicles, vehicles, trips]);

  // Escape key closes review without saving
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !saving) onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, saving, onClose]);

  const vehicleTrips = useMemo(
    () => trips.filter((t) => t.vehicleId === vehicleId),
    [trips, vehicleId]
  );

  if (!open) return null;

  const handleTypeChange = (nextType: ExpenseType) => {
    setType(nextType);
    if (nextType === 'maintenance') {
      if (!MAINTENANCE_SUBCATEGORIES.includes(subCategory as never)) {
        setSubCategory('Oil Change');
      }
    } else if (nextType === 'insurance') {
      setSubCategory('Insurance');
    } else if (nextType === 'operating') {
      if (
        !INSURANCE_OPERATING_SUBCATEGORIES.includes(subCategory as never) ||
        subCategory === 'Insurance'
      ) {
        setSubCategory('Parking/Tolls');
      }
    }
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

    const parsedCost = parseFloat(totalCost);
    if (!Number.isFinite(parsedCost) || parsedCost < 0) {
      setErrorMsg(`Enter a valid total cost (${currency}).`);
      return;
    }

    const parsedOdo = odometer.trim() ? parseFloat(odometer) : 0;
    if (!Number.isFinite(parsedOdo) || parsedOdo < 0) {
      setErrorMsg('Enter a valid odometer reading in km.');
      return;
    }

    const parsedLitres = parseFloat(litres);
    const parsedPrice = parseFloat(pricePerLitre);
    if (type === 'fuel') {
      if (!Number.isFinite(parsedLitres) || parsedLitres <= 0) {
        setErrorMsg('Enter fuel volume in litres (L).');
        return;
      }
      if (parsedOdo <= 0) {
        setErrorMsg('Enter current odometer (km) for fuel economy calculations.');
        return;
      }
    }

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
      ...(time.trim() && /^[0-2][0-9]:[0-5][0-9]$/.test(time.trim()) ? { time: time.trim() } : {}),
      type,
      odometer: Math.round(parsedOdo),
      totalCost: Number(parsedCost.toFixed(2)),
      currency,
      vendor: vendor.trim(),
      ...(brand.trim() ? { brand: brand.trim().slice(0, 60) } : {}),
      notes: notes.trim(),
      submittedBy: driverDisplayName,
      ...((type === 'fuel' || type === 'operating') && tripId ? { tripId } : {}),
      ...(type === 'fuel'
        ? {
            litres: Number.isFinite(parsedLitres) ? Number(parsedLitres.toFixed(3)) : undefined,
            pricePerLitre: Number.isFinite(parsedPrice)
              ? Number(parsedPrice.toFixed(4))
              : Number.isFinite(parsedLitres) && parsedLitres > 0
              ? Number((parsedCost / parsedLitres).toFixed(3))
              : undefined,
            isFullTank,
            fuelGrade,
            towing,
          }
        : {
            subCategory,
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

  const subCategories =
    type === 'maintenance' ? MAINTENANCE_SUBCATEGORIES : INSURANCE_OPERATING_SUBCATEGORIES;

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

          {/* Vehicle Selector */}
          <div>
            <label className="block text-xs font-medium text-[#555B55] dark:text-[#9FA6A0] mb-1.5">
              Vehicle
            </label>
            {vehicles.length === 0 ? (
              <p className="rounded-lg border border-[#C96F43]/50 bg-[#C96F43]/10 p-3 text-xs text-[#C96F43]">
                No vehicles found in this household yet. Add a vehicle in Settings first.
              </p>
            ) : (
              <select
                value={vehicleId}
                onChange={(e) => setVehicleId(e.target.value)}
                required
                className={inputClass}
              >
                {vehicles.map((veh) => (
                  <option key={veh.id} value={veh.id}>
                    {veh.name} ({veh.year} {veh.make} {veh.model})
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
                return (
                  <button
                    key={id}
                    type="button"
                    onClick={() => handleTypeChange(id)}
                    className={`min-h-[38px] flex items-center justify-center gap-1 rounded-md text-xs font-medium transition-colors ${
                      active
                        ? 'bg-[#C96F43] text-white'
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
                  <label className="block text-xs font-medium text-[#555B55] dark:text-[#9FA6A0] mb-1">
                    Litres (L)
                  </label>
                  <input
                    type="number"
                    inputMode="decimal"
                    step="0.001"
                    min="0"
                    placeholder="74.500"
                    value={litres}
                    onChange={(e) => handleFuelNumberChange('litres', e.target.value)}
                    className={`${inputClass} font-mono tabular-nums`}
                  />
                </div>
                <div className="sm:col-span-3">
                  <label className="block text-xs font-medium text-[#555B55] dark:text-[#9FA6A0] mb-1">
                    Price / L
                  </label>
                  <input
                    type="number"
                    inputMode="decimal"
                    step="0.001"
                    min="0"
                    placeholder="1.789"
                    value={pricePerLitre}
                    onChange={(e) => handleFuelNumberChange('pricePerLitre', e.target.value)}
                    className={`${inputClass} font-mono tabular-nums`}
                  />
                </div>
                <div className="col-span-2 sm:col-span-5">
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
                    placeholder="133.28"
                    value={totalCost}
                    onChange={(e) => handleFuelNumberChange('totalCost', e.target.value)}
                    className={`${inputClass} font-mono font-semibold tabular-nums`}
                  />
                </div>
              </div>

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
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-[#555B55] dark:text-[#9FA6A0] mb-1">
                    Sub-Category
                  </label>
                  <select
                    value={subCategory}
                    onChange={(e) => setSubCategory(e.target.value)}
                    className={inputClass}
                  >
                    {subCategories.map((cat) => (
                      <option key={cat} value={cat}>
                        {cat}
                      </option>
                    ))}
                  </select>
                </div>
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
          <div className="flex items-center gap-3 pt-2 pb-4">
            <button
              type="button"
              disabled={saving}
              onClick={onClose}
              className="min-h-[46px] px-4 rounded-lg border border-[#D4CEC2] dark:border-[#343A35] text-sm font-medium text-[#1A1D1A] dark:text-[#F2EFE9] hover:bg-[#EBE7DF] dark:hover:bg-[#181A18]"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving || vehicles.length === 0}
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
