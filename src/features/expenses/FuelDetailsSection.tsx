import React from 'react';
import { AlertTriangle, Caravan, Check, FileEdit, Mountain, Truck } from 'lucide-react';
import { formatPricePerLitre } from '../../utils/calculations';
import {
  CURRENCY_CODES,
  FUEL_GRADES,
  US_GALLON_TO_LITRES,
  getTrailerTypeLabel,
  type CurrencyCode,
  type FuelGrade,
  type Vehicle,
  type VolumeUnit,
} from '../../types';
import type { FuelCalcField } from './useExpenseFormState';

interface FuelDetailsSectionProps {
  compact: boolean;
  inputClass: string;
  selectedVehicle: Vehicle | null;
  trailers: Vehicle[];
  volumeUnit: VolumeUnit;
  setVolumeUnit: (u: VolumeUnit) => void;
  litres: string;
  pricePerLitre: string;
  totalCost: string;
  onFuelNumberChange: (field: FuelCalcField, raw: string) => void;
  currency: CurrencyCode;
  setCurrency: (c: CurrencyCode) => void;
  exchangeRateToCad: string;
  setExchangeRateToCad: (v: string) => void;
  pumpDiscountPerLitre: string;
  setPumpDiscountPerLitre: (v: string) => void;
  showPumpDiscount: boolean;
  setShowPumpDiscount: (enabled: boolean) => void;
  fuelGrade: FuelGrade;
  setFuelGrade: (g: FuelGrade) => void;
  isFullTank: boolean;
  setIsFullTank: React.Dispatch<React.SetStateAction<boolean>>;
  missedFillUp: boolean;
  setMissedFillUp: React.Dispatch<React.SetStateAction<boolean>>;
  isDraft: boolean;
  setIsDraft: React.Dispatch<React.SetStateAction<boolean>>;
  towing: boolean;
  setTowing: React.Dispatch<React.SetStateAction<boolean>>;
  isOffRoad: boolean;
  setIsOffRoad: React.Dispatch<React.SetStateAction<boolean>>;
  trailerId: string;
  setTrailerId: (v: string) => void;
}

export const FuelDetailsSection: React.FC<FuelDetailsSectionProps> = ({
  compact,
  inputClass,
  selectedVehicle,
  trailers,
  volumeUnit,
  setVolumeUnit,
  litres,
  pricePerLitre,
  totalCost,
  onFuelNumberChange,
  currency,
  setCurrency,
  exchangeRateToCad,
  setExchangeRateToCad,
  pumpDiscountPerLitre,
  setPumpDiscountPerLitre,
  showPumpDiscount,
  setShowPumpDiscount,
  fuelGrade,
  setFuelGrade,
  isFullTank,
  setIsFullTank,
  missedFillUp,
  setMissedFillUp,
  isDraft,
  setIsDraft,
  towing,
  setTowing,
  isOffRoad,
  setIsOffRoad,
  trailerId,
  setTrailerId,
}) => {
  const rawVolume = parseFloat(litres);
  const equivLitres =
    Number.isFinite(rawVolume) && rawVolume > 0
      ? volumeUnit === 'gal'
        ? rawVolume * US_GALLON_TO_LITRES
        : rawVolume
      : 0;
  const exceedsTankCapacity = Boolean(
    selectedVehicle?.fuelTankCapacityLitres &&
      equivLitres > selectedVehicle.fuelTankCapacityLitres * 1.05
  );

  const parsedPrice = parseFloat(pricePerLitre);
  const parsedDiscount = parseFloat(pumpDiscountPerLitre);
  const hasActiveDiscount =
    showPumpDiscount && Number.isFinite(parsedDiscount) && parsedDiscount > 0;
  const netCadPerLitre =
    hasActiveDiscount && Number.isFinite(parsedPrice) && parsedPrice > 0
      ? Math.max(
          0,
          (parsedPrice * (currency === 'USD' ? parseFloat(exchangeRateToCad) || 1.38 : 1)) /
            (volumeUnit === 'gal' ? US_GALLON_TO_LITRES : 1) -
            parsedDiscount
        )
      : null;
  const savedCad = hasActiveDiscount && equivLitres > 0 ? equivLitres * parsedDiscount : null;
  const fuelInputSize = compact ? 'h-11 text-base sm:text-sm' : 'h-12 text-base';

  return (
    <div className="space-y-3 pt-1">
      {/* Row 1: Volume, Price / unit (with Discount toggle), and optional Pump Discount */}
      <div className="grid grid-cols-2 sm:grid-cols-12 gap-2.5 sm:gap-3">
        <div className={`min-w-0 ${showPumpDiscount ? 'col-span-1 sm:col-span-4' : 'col-span-1 sm:col-span-6'}`}>
          <div className="sm:min-h-[32px] flex flex-col items-start gap-1 sm:flex-row sm:items-center sm:justify-between mb-1.5">
            <label
              htmlFor="exp-litres"
              className="text-xs font-medium text-[#555B55] dark:text-[#9FA6A0] whitespace-nowrap leading-none"
            >
              Volume ({volumeUnit})
            </label>
            <div className="inline-flex rounded-md bg-[#E3DED4] dark:bg-[#1E211F] p-0.5 shrink-0">
              {(['L', 'gal'] as const).map((unit) => (
                <button
                  key={unit}
                  type="button"
                  onClick={() => setVolumeUnit(unit)}
                  className={`min-h-[28px] px-2 py-0.5 rounded text-[11px] font-mono font-semibold transition-colors ${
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
            onChange={(e) => onFuelNumberChange('litres', e.target.value)}
            className={`${inputClass} ${fuelInputSize} font-mono tabular-nums`}
          />
        </div>

        <div className={`min-w-0 ${showPumpDiscount ? 'col-span-1 sm:col-span-4' : 'col-span-1 sm:col-span-6'}`}>
          <div className="sm:min-h-[32px] flex flex-col items-start gap-1 sm:flex-row sm:items-center sm:justify-between mb-1.5">
            <label
              htmlFor="exp-ppl"
              className="text-xs font-medium text-[#555B55] dark:text-[#9FA6A0] whitespace-nowrap leading-none"
            >
              Price / {volumeUnit} ($)
            </label>
            <div
              role="group"
              aria-label="Pump discount toggle"
              className="inline-flex rounded-md bg-[#E3DED4] dark:bg-[#1E211F] p-0.5 shrink-0"
            >
              {(
                [
                  { enabled: false, label: 'Off' },
                  { enabled: true, label: 'Disc' },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.label}
                  type="button"
                  aria-pressed={showPumpDiscount === opt.enabled}
                  onClick={() => setShowPumpDiscount(opt.enabled)}
                  className={`min-h-[28px] px-2 py-0.5 rounded text-[11px] font-mono font-semibold transition-colors ${
                    showPumpDiscount === opt.enabled
                      ? 'bg-[#F7F5F0] dark:bg-[#242825] text-[#1A1D1A] dark:text-[#F2EFE9]'
                      : 'text-[#555B55] dark:text-[#9FA6A0]'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>
          <input
            id="exp-ppl"
            type="number"
            inputMode="decimal"
            step="0.001"
            min="0"
            placeholder={volumeUnit === 'gal' ? '3.899' : '1.929'}
            value={pricePerLitre}
            onChange={(e) => onFuelNumberChange('pricePerLitre', e.target.value)}
            className={`${inputClass} ${fuelInputSize} font-mono tabular-nums`}
          />
        </div>

        {showPumpDiscount && (
          <div className="col-span-2 sm:col-span-4 min-w-0">
            <div className="min-h-[32px] flex items-center justify-between gap-1 mb-1.5">
              <label
                htmlFor="exp-discount"
                className="text-xs font-medium text-[#555B55] dark:text-[#9FA6A0] whitespace-nowrap"
              >
                Discount ($/L)
              </label>
              {netCadPerLitre !== null && (
                <span className="text-[11px] font-mono tabular-nums text-[#87968D] whitespace-nowrap">
                  Net {formatPricePerLitre(netCadPerLitre)}
                </span>
              )}
            </div>
            <input
              id="exp-discount"
              type="number"
              inputMode="decimal"
              step="0.001"
              min="0"
              placeholder="0.030"
              value={pumpDiscountPerLitre}
              onChange={(e) => setPumpDiscountPerLitre(e.target.value)}
              className={`${inputClass} ${fuelInputSize} font-mono tabular-nums`}
            />
          </div>
        )}
      </div>

      {/* Row 2: Total Amount (+ FX Rate when USD) */}
      <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 sm:gap-3">
        <div className={currency === 'USD' ? 'sm:col-span-7' : 'sm:col-span-12'}>
          <div className="min-h-[32px] flex items-center justify-between gap-2 mb-1.5">
            <div className="flex items-center gap-2 min-w-0">
              <label
                htmlFor="exp-total"
                className="text-xs font-medium text-[#555B55] dark:text-[#9FA6A0] whitespace-nowrap"
              >
                Total Amount
              </label>
              {savedCad !== null && (
                <span className="text-[11px] font-mono tabular-nums text-[#87968D] whitespace-nowrap">
                  −${savedCad.toFixed(2)} saved
                </span>
              )}
            </div>
            <div className="inline-flex rounded-md bg-[#E3DED4] dark:bg-[#1E211F] p-0.5 shrink-0">
              {CURRENCY_CODES.map((code) => (
                <button
                  key={code}
                  type="button"
                  onClick={() => setCurrency(code)}
                  className={`min-h-[28px] px-2 py-0.5 rounded text-[11px] font-mono font-semibold transition-colors ${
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
            required={!isDraft}
            placeholder={isDraft ? 'Optional for draft' : '144.53'}
            value={totalCost}
            onChange={(e) => onFuelNumberChange('totalCost', e.target.value)}
            className={`${inputClass} ${fuelInputSize} font-mono font-semibold tabular-nums`}
          />
        </div>

        {currency === 'USD' && (
          <div className="sm:col-span-5">
            <div className="min-h-[32px] flex items-center justify-between gap-1 mb-1.5">
              <label
                htmlFor="exp-fx"
                className="text-xs font-medium text-[#555B55] dark:text-[#9FA6A0] whitespace-nowrap"
              >
                FX Rate (USD → CAD)
              </label>
              {Number.isFinite(parseFloat(totalCost)) &&
                Number.isFinite(parseFloat(exchangeRateToCad)) &&
                parseFloat(exchangeRateToCad) > 0 && (
                  <span className="text-[11px] font-mono tabular-nums text-[#87968D] whitespace-nowrap">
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
              className={`${inputClass} ${fuelInputSize} font-mono tabular-nums`}
            />
          </div>
        )}
      </div>

      {/* Non-Blocking Tank Capacity Sanity Warning */}
      {exceedsTankCapacity && selectedVehicle && (
        <div className="flex items-start gap-2 rounded-lg border border-[#C96F43]/40 bg-[#C96F43]/10 px-3 py-2 text-xs text-[#C96F43]">
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>
            {equivLitres.toFixed(1)} L exceeds {selectedVehicle.name}&rsquo;s{' '}
            {selectedVehicle.fuelTankCapacityLitres} L tank capacity. Save is still allowed (e.g., if
            filling jerry cans).
          </span>
        </div>
      )}

      <p className="text-[11px] text-[#555B55] dark:text-[#9FA6A0]">
        Enter any two of Volume, Price/{volumeUnit}, or Total — the third calculates automatically
        (pump discount is applied to Total).
        {volumeUnit === 'gal' && Number.isFinite(rawVolume) && rawVolume > 0
          ? ` (${(rawVolume * US_GALLON_TO_LITRES).toFixed(2)} L metric)`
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

        {/* Save as Draft (Finish Later) Toggle — kept distinct from Missed Fill-Up */}
        <label
          className={`flex items-start gap-2.5 rounded-lg border px-3 py-2.5 cursor-pointer transition-colors ${
            isDraft
              ? 'border-dashed border-[#C96F43] bg-[#C96F43]/10 text-[#1A1D1A] dark:text-[#F2EFE9]'
              : 'border-[#D4CEC2] dark:border-[#343A35] bg-[#EBE7DF]/40 dark:bg-[#181A18]/40 text-[#555B55] dark:text-[#9FA6A0]'
          }`}
        >
          <input
            type="checkbox"
            checked={isDraft}
            onChange={(e) => setIsDraft(e.target.checked)}
            className="w-4 h-4 mt-0.5 accent-[#C96F43] shrink-0"
          />
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-[#1A1D1A] dark:text-[#F2EFE9]">
              <FileEdit className="w-3.5 h-3.5 text-[#C96F43] shrink-0" />
              <span>Save as Draft (finish later)</span>
            </div>
            <p className="text-[11px] text-[#555B55] dark:text-[#9FA6A0] mt-0.5">
              Save at the pump without volume or cost and finish from your receipt later. Drafts
              are excluded from fuel economy, KPIs, and trip detection until completed.
            </p>
          </div>
        </label>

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
              className={`${inputClass} min-h-[44px] sm:min-h-[40px] text-sm`}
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
  );
};
