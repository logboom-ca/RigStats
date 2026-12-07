import React, { useEffect, useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { IsoDateInput } from './IsoDateInput';
import { ExpenseForm } from './ExpenseForm';
import { getLocalDateString, getLocalTimeString } from '../utils/telemetry';
import {
  INSURANCE_SUBCATEGORIES,
  formatMaintenanceSubCategory,
  getDefaultSubCategoryForType,
  getMaintenanceSystemsForAsset,
  getOperatingSubCategoriesForAsset,
  isValidSubCategoryForType,
} from '../data/expenseTaxonomy';
import {
  CURRENCY_CODES,
  NORTH_AMERICAN_FUEL_BRANDS,
  US_GALLON_TO_LITRES,
  type CurrencyCode,
  type ExpenseDraft,
  type ExpenseType,
} from '../types';

interface BatchRow {
  tempId: string;
  vehicleId: string;
  date: string;
  time: string;
  type: ExpenseType;
  subCategory: string;
  odometer: string;
  volume: string;
  volumeUnit: 'L' | 'gal';
  pumpDiscountPerLitre: string;
  totalCost: string;
  currency: CurrencyCode;
  exchangeRateToCad: string;
  isFullTank: boolean;
  missedFillUp: boolean;
  towing: boolean;
  isOffRoad: boolean;
  trailerId: string;
  coverageMonths: string;
  vendor: string;
  brand: string;
  notes: string;
}

export const BatchEntryView: React.FC = () => {
  const {
    motorizedVehicles,
    trailers,
    activeVehicle,
    activeVehicleId,
    driverDisplayName,
    addExpensesBatch,
    setHasUnsavedFormChanges,
    pushToast,
  } = useApp();
  const [desktopMode, setDesktopMode] = useState<'single' | 'batch'>('single');

  const createEmptyRow = (vehId?: string): BatchRow => ({
    tempId: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    vehicleId: vehId || activeVehicleId || motorizedVehicles[0]?.id || '',
    date: getLocalDateString(),
    time: getLocalTimeString(),
    type: 'maintenance',
    subCategory: getDefaultSubCategoryForType('maintenance', activeVehicle),
    odometer: '',
    volume: '',
    volumeUnit: 'L',
    pumpDiscountPerLitre: '',
    totalCost: '',
    currency: 'CAD',
    exchangeRateToCad: '1.38',
    isFullTank: true,
    missedFillUp: false,
    towing: false,
    isOffRoad: false,
    trailerId: '',
    coverageMonths: '',
    vendor: '',
    brand: '',
    notes: '',
  });

  const [rows, setRows] = useState<BatchRow[]>(() => [createEmptyRow(), createEmptyRow()]);
  const [savingBatch, setSavingBatch] = useState(false);

  const hasUnsavedBatch = rows.some((r) =>
    Boolean(
      r.totalCost.trim() ||
        r.odometer.trim() ||
        r.vendor.trim() ||
        r.notes.trim() ||
        r.volume.trim()
    )
  );

  const isTrailerActive = activeVehicle?.vehicleType === 'trailer';
  const assetMaintenanceSystems = getMaintenanceSystemsForAsset(activeVehicle);
  const assetOperatingSubCategories = getOperatingSubCategoriesForAsset(activeVehicle);

  // Sync active vehicle to batch rows whenever activeVehicleId changes
  useEffect(() => {
    if (!activeVehicleId) return;
    setRows((prev) =>
      prev.map((r) => {
        const coercedType = isTrailerActive && r.type === 'fuel' ? 'maintenance' : r.type;
        const needsSubReset =
          coercedType !== r.type ||
          (coercedType !== 'fuel' &&
            !isValidSubCategoryForType(coercedType, r.subCategory, activeVehicle));
        return {
          ...r,
          vehicleId: activeVehicleId,
          type: coercedType,
          ...(needsSubReset
            ? {
                subCategory: getDefaultSubCategoryForType(coercedType, activeVehicle),
              }
            : {}),
          ...(coercedType !== r.type
            ? {
                volume: '',
                pumpDiscountPerLitre: '',
              }
            : {}),
        };
      })
    );
  }, [activeVehicleId, activeVehicle, isTrailerActive]);

  useEffect(() => {
    if (desktopMode === 'batch') {
      setHasUnsavedFormChanges(hasUnsavedBatch);
    }
    return () => {
      if (desktopMode === 'batch') {
        setHasUnsavedFormChanges(false);
      }
    };
  }, [desktopMode, hasUnsavedBatch, setHasUnsavedFormChanges]);

  const updateRow = (tempId: string, patch: Partial<BatchRow>) => {
    setRows((prev) =>
      prev.map((row) => {
        if (row.tempId !== tempId) return row;
        const next = { ...row, ...patch };
        if (patch.type) {
          next.subCategory = getDefaultSubCategoryForType(patch.type, activeVehicle);
          if (patch.type !== 'insurance') {
            next.coverageMonths = '';
          }
          if (patch.type !== 'fuel') {
            next.volume = '';
            next.pumpDiscountPerLitre = '';
          }
        }
        if (patch.towing === false) {
          next.trailerId = '';
        }
        return next;
      })
    );
  };

  const removeRow = (tempId: string) => {
    setRows((prev) => (prev.length > 1 ? prev.filter((r) => r.tempId !== tempId) : prev));
  };

  const handleSaveBatch = async () => {
    const validDrafts: ExpenseDraft[] = [];

    for (const row of rows) {
      const rawCost = parseFloat(row.totalCost);
      const targetVehicleId = activeVehicleId || row.vehicleId;
      if (!targetVehicleId || !row.date || !Number.isFinite(rawCost) || rawCost <= 0) continue;

      const fxRate =
        row.currency === 'USD'
          ? Math.max(0.1, parseFloat(row.exchangeRateToCad) || 1.38)
          : 1;
      const canonicalCadCost = Number((rawCost * fxRate).toFixed(2));
      const odo = parseFloat(row.odometer) || 0;
      const rawVol = parseFloat(row.volume);
      const canonicalLitres =
        Number.isFinite(rawVol) && rawVol > 0
          ? Number(
              (row.volumeUnit === 'gal' ? rawVol * US_GALLON_TO_LITRES : rawVol).toFixed(3)
            )
          : undefined;
      const discountNum = parseFloat(row.pumpDiscountPerLitre);
      const monthsNum = parseInt(row.coverageMonths, 10);

      const effectiveRowType: ExpenseType =
        isTrailerActive && row.type === 'fuel' ? 'maintenance' : row.type;

      validDrafts.push({
        vehicleId: targetVehicleId,
        date: row.date,
        ...(row.time && /^[0-2][0-9]:[0-5][0-9]$/.test(row.time) ? { time: row.time } : {}),
        type: effectiveRowType,
        odometer: Math.round(odo),
        totalCost: canonicalCadCost,
        currency: row.currency,
        ...(row.currency === 'USD'
          ? {
              originalTotalCost: Number(rawCost.toFixed(2)),
              exchangeRateToCad: Number(fxRate.toFixed(4)),
            }
          : {}),
        vendor: row.vendor.trim(),
        ...(row.brand.trim() ? { brand: row.brand.trim().slice(0, 60) } : {}),
        notes: row.notes.trim(),
        submittedBy: driverDisplayName,
        ...(effectiveRowType === 'fuel'
          ? {
              litres: canonicalLitres,
              originalVolume:
                Number.isFinite(rawVol) && rawVol > 0 ? Number(rawVol.toFixed(3)) : undefined,
              originalVolumeUnit: row.volumeUnit,
              pricePerLitre:
                canonicalLitres && canonicalLitres > 0
                  ? Number(
                      (
                        canonicalCadCost / canonicalLitres +
                        (Number.isFinite(discountNum) && discountNum > 0 ? discountNum : 0)
                      ).toFixed(3)
                    )
                  : undefined,
              pumpDiscountPerLitre:
                Number.isFinite(discountNum) && discountNum > 0
                  ? Number(discountNum.toFixed(3))
                  : 0,
              isFullTank: row.isFullTank,
              missedFillUp: row.missedFillUp,
              fuelGrade:
                motorizedVehicles.find((v) => v.id === targetVehicleId)?.fuelType || 'Regular',
              towing: row.towing,
              isOffRoad: row.isOffRoad,
              ...(row.towing && row.trailerId ? { trailerId: row.trailerId } : {}),
            }
          : {
              subCategory:
                row.subCategory || getDefaultSubCategoryForType(row.type, activeVehicle),
              ...(row.type === 'insurance' && Number.isFinite(monthsNum) && monthsNum >= 1
                ? { coverageMonths: Math.min(60, monthsNum) }
                : {}),
            }),
      });
    }

    if (validDrafts.length === 0) {
      pushToast('Fill in at least one row with a valid total cost before saving.', 'error');
      return;
    }

    try {
      setSavingBatch(true);
      await addExpensesBatch(validDrafts);
      setRows([createEmptyRow(activeVehicleId), createEmptyRow(activeVehicleId)]);
      setHasUnsavedFormChanges(false);
    } finally {
      setSavingBatch(false);
    }
  };

  const cellInput =
    'w-full h-9 rounded-md border border-[#D4CEC2] dark:border-[#343A35] bg-[#FFFFFF] dark:bg-[#1E211F] px-2.5 text-xs text-[#1A1D1A] dark:text-[#F2EFE9] focus:outline-none focus:border-[#C96F43]';

  return (
    <div className="space-y-6">
      {/* Header Row */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-[#1A1D1A] dark:text-[#F2EFE9]">
            <span className="md:hidden">Quick Entry</span>
            <span className="hidden md:inline">
              Entry &amp; Batch Logging{activeVehicle ? ` · ${activeVehicle.name}` : ''}
            </span>
          </h1>
          <p className="text-xs sm:text-sm text-[#555B55] dark:text-[#9FA6A0] mt-0.5">
            <span className="md:hidden">
              Optimized for fast pump logging — works completely offline.
            </span>
            <span className="hidden md:inline">
              Log single invoices in detail or enter multiple fuel, maintenance, and insurance receipts rapidly by keyboard.
            </span>
          </p>
        </div>

        {/* Tablet & Desktop Mode Switcher */}
        <div className="hidden md:inline-flex items-center p-1 rounded-lg bg-[#E3DED4] dark:bg-[#1E211F] self-start shrink-0">
          <button
            type="button"
            onClick={() => setDesktopMode('single')}
            className={`min-h-[38px] lg:min-h-[34px] px-3.5 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
              desktopMode === 'single'
                ? 'bg-[#F7F5F0] dark:bg-[#242825] text-[#1A1D1A] dark:text-[#F2EFE9] shadow-xs'
                : 'text-[#555B55] dark:text-[#9FA6A0] hover:text-[#1A1D1A] dark:hover:text-[#F2EFE9]'
            }`}
          >
            Single Invoice Form
          </button>
          <button
            type="button"
            onClick={() => setDesktopMode('batch')}
            className={`min-h-[38px] lg:min-h-[34px] px-3.5 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
              desktopMode === 'batch'
                ? 'bg-[#F7F5F0] dark:bg-[#242825] text-[#1A1D1A] dark:text-[#F2EFE9] shadow-xs'
                : 'text-[#555B55] dark:text-[#9FA6A0] hover:text-[#1A1D1A] dark:hover:text-[#F2EFE9]'
            }`}
          >
            Batch Keyboard Grid
          </button>
        </div>
      </div>

      {/* Single Entry Card (Always shown on Mobile, or Tablet/Desktop single mode) */}
      <div className={desktopMode === 'batch' ? 'md:hidden' : ''}>
        <div className="max-w-3xl lg:max-w-4xl rounded-xl bg-[#F7F5F0] dark:bg-[#242825] border border-[#D4CEC2] dark:border-[#343A35] p-4 sm:p-6">
          <ExpenseForm />
        </div>
      </div>

      {/* Tablet & Desktop Full-Width Batch Keyboard Grid */}
      {desktopMode === 'batch' && (
        <div className="hidden md:block rounded-xl bg-[#F7F5F0] dark:bg-[#242825] border border-[#D4CEC2] dark:border-[#343A35] overflow-hidden">
          <div className="px-4 py-2 border-b border-[#D4CEC2] dark:border-[#343A35] bg-[#EBE7DF]/50 dark:bg-[#181A18]/50 flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#555B55] dark:text-[#9FA6A0]">
            <span>
              Logging to active vehicle:{' '}
              <strong className="text-[#1A1D1A] dark:text-[#F2EFE9]">
                {activeVehicle?.name || 'Select a vehicle in header'}
              </strong>
            </span>
            <span className="lg:hidden">Swipe horizontally to access Vendor, Flags, and Notes.</span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[1260px] text-left border-collapse">
              <thead>
                <tr className="border-b border-[#D4CEC2] dark:border-[#343A35] text-xs font-medium text-[#555B55] dark:text-[#9FA6A0] bg-[#EBE7DF]/50 dark:bg-[#181A18]/50">
                  <th className="py-3 px-3">Date &amp; Time</th>
                  <th className="py-3 px-2.5">Type</th>
                  <th className="py-3 px-2.5">Sub-Cat / Volume &amp; Disc</th>
                  <th className="py-3 px-2.5 text-right">Odometer</th>
                  <th className="py-3 px-2.5 text-right">Total &amp; FX</th>
                  <th className="py-3 px-2.5">Fuel Flags / Trailer</th>
                  <th className="py-3 px-2.5">Vendor / Brand</th>
                  <th className="py-3 px-2.5">Notes / Mo</th>
                  <th className="py-3 px-2 w-10"></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#D4CEC2]/70 dark:divide-[#343A35]/70">
                {rows.map((row) => (
                  <tr key={row.tempId} className="align-top">
                    <td className="p-2 w-44 min-w-[164px] space-y-1">
                      <IsoDateInput
                        compact
                        required
                        ariaLabel="Row Date (yyyy-mm-dd)"
                        value={row.date}
                        onChange={(val) => updateRow(row.tempId, { date: val })}
                        className={cellInput}
                      />
                      <input
                        type="time"
                        aria-label="Row Time"
                        value={row.time}
                        onChange={(e) => updateRow(row.tempId, { time: e.target.value })}
                        className={`${cellInput} font-mono tabular-nums px-1.5`}
                      />
                    </td>
                    <td className="p-2 w-32">
                      <select
                        aria-label="Row Expense Type"
                        value={row.type}
                        onChange={(e) =>
                          updateRow(row.tempId, { type: e.target.value as ExpenseType })
                        }
                        className={cellInput}
                      >
                        {!isTrailerActive && <option value="fuel">Fuel</option>}
                        <option value="maintenance">Maintenance</option>
                        <option value="insurance">Insurance</option>
                        <option value="operating">Operating</option>
                      </select>
                    </td>
                    <td className="p-2 w-48">
                      {row.type === 'fuel' ? (
                        <div className="space-y-1">
                          <div className="flex gap-1">
                            <input
                              type="number"
                              step="0.01"
                              placeholder={row.volumeUnit === 'gal' ? 'US Gal' : 'Litres'}
                              value={row.volume}
                              onChange={(e) => updateRow(row.tempId, { volume: e.target.value })}
                              className={`${cellInput} font-mono tabular-nums`}
                            />
                            <select
                              aria-label="Volume Unit"
                              value={row.volumeUnit}
                              onChange={(e) =>
                                updateRow(row.tempId, {
                                  volumeUnit: e.target.value as 'L' | 'gal',
                                })
                              }
                              className={`${cellInput} w-16 px-1.5 font-mono`}
                            >
                              <option value="L">L</option>
                              <option value="gal">gal</option>
                            </select>
                          </div>
                          <input
                            type="number"
                            step="0.001"
                            min="0"
                            placeholder="Disc $/L (opt)"
                            value={row.pumpDiscountPerLitre}
                            onChange={(e) =>
                              updateRow(row.tempId, { pumpDiscountPerLitre: e.target.value })
                            }
                            className={`${cellInput} font-mono tabular-nums text-[11px]`}
                          />
                        </div>
                      ) : (
                        <select
                          aria-label="Row Sub-category"
                          value={row.subCategory}
                          onChange={(e) => updateRow(row.tempId, { subCategory: e.target.value })}
                          className={cellInput}
                        >
                          {row.type === 'maintenance'
                            ? assetMaintenanceSystems.map((sys) => (
                                <optgroup key={sys.id} label={sys.label}>
                                  {sys.components.map((comp) => {
                                    const formatted = formatMaintenanceSubCategory(
                                      sys.label,
                                      comp.label,
                                      undefined,
                                      activeVehicle ?? undefined
                                    );
                                    return (
                                      <option key={formatted} value={formatted}>
                                        {comp.label}
                                      </option>
                                    );
                                  })}
                                </optgroup>
                              ))
                            : (row.type === 'insurance'
                                ? INSURANCE_SUBCATEGORIES
                                : assetOperatingSubCategories
                              ).map((cat) => (
                                <option key={cat} value={cat}>
                                  {cat}
                                </option>
                              ))}
                        </select>
                      )}
                    </td>
                    <td className="p-2 w-28">
                      <input
                        type="number"
                        placeholder="km"
                        value={row.odometer}
                        onChange={(e) => updateRow(row.tempId, { odometer: e.target.value })}
                        className={`${cellInput} text-right font-mono tabular-nums`}
                      />
                    </td>
                    <td className="p-2 w-40 space-y-1">
                      <div className="flex gap-1">
                        <input
                          type="number"
                          step="0.01"
                          placeholder="0.00"
                          value={row.totalCost}
                          onChange={(e) => updateRow(row.tempId, { totalCost: e.target.value })}
                          className={`${cellInput} text-right font-mono font-semibold tabular-nums`}
                        />
                        <select
                          aria-label="Currency"
                          value={row.currency}
                          onChange={(e) =>
                            updateRow(row.tempId, { currency: e.target.value as CurrencyCode })
                          }
                          className={`${cellInput} w-[66px] font-mono px-1`}
                        >
                          {CURRENCY_CODES.map((c) => (
                            <option key={c} value={c}>
                              {c}
                            </option>
                          ))}
                        </select>
                      </div>
                      {row.currency === 'USD' && (
                        <input
                          type="number"
                          step="0.001"
                          min="0.1"
                          placeholder="FX → CAD"
                          title="USD to CAD exchange rate"
                          value={row.exchangeRateToCad}
                          onChange={(e) =>
                            updateRow(row.tempId, { exchangeRateToCad: e.target.value })
                          }
                          className={`${cellInput} font-mono tabular-nums text-[11px]`}
                        />
                      )}
                    </td>
                    <td className="p-2 w-52">
                      {row.type === 'fuel' ? (
                        <div className="space-y-1.5">
                          <div className="flex flex-wrap gap-x-2.5 gap-y-1 text-[11px] text-[#1A1D1A] dark:text-[#F2EFE9]">
                            <label className="inline-flex items-center gap-1 cursor-pointer">
                              <input
                                type="checkbox"
                                checked={row.isFullTank}
                                onChange={(e) =>
                                  updateRow(row.tempId, { isFullTank: e.target.checked })
                                }
                                className="accent-[#C96F43]"
                              />
                              Full
                            </label>
                            <label className="inline-flex items-center gap-1 cursor-pointer">
                              <input
                                type="checkbox"
                                checked={row.missedFillUp}
                                onChange={(e) =>
                                  updateRow(row.tempId, { missedFillUp: e.target.checked })
                                }
                                className="accent-[#C96F43]"
                              />
                              Missed
                            </label>
                            <label className="inline-flex items-center gap-1 cursor-pointer">
                              <input
                                type="checkbox"
                                checked={row.towing}
                                onChange={(e) =>
                                  updateRow(row.tempId, { towing: e.target.checked })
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
                                  updateRow(row.tempId, { isOffRoad: e.target.checked })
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
                              onChange={(e) => updateRow(row.tempId, { trailerId: e.target.value })}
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
                        <span className="text-[11px] text-[#555B55] dark:text-[#9FA6A0]">—</span>
                      )}
                    </td>
                    <td className="p-2 min-w-[180px] space-y-1">
                      <input
                        type="text"
                        placeholder="Vendor"
                        value={row.vendor}
                        onChange={(e) => updateRow(row.tempId, { vendor: e.target.value })}
                        className={cellInput}
                      />
                      <input
                        type="text"
                        list="batch-fuel-brands"
                        placeholder="Brand"
                        value={row.brand}
                        onChange={(e) => updateRow(row.tempId, { brand: e.target.value })}
                        className={cellInput}
                      />
                    </td>
                    <td className="p-2 min-w-[160px] space-y-1">
                      <input
                        type="text"
                        placeholder="Notes"
                        value={row.notes}
                        onChange={(e) => updateRow(row.tempId, { notes: e.target.value })}
                        className={cellInput}
                      />
                      {row.type === 'insurance' && (
                        <input
                          type="number"
                          min="1"
                          max="60"
                          placeholder="Coverage Months"
                          title="Coverage months for amortization"
                          value={row.coverageMonths}
                          onChange={(e) =>
                            updateRow(row.tempId, { coverageMonths: e.target.value })
                          }
                          className={`${cellInput} font-mono tabular-nums`}
                        />
                      )}
                    </td>
                    <td className="p-2 text-center">
                      <button
                        type="button"
                        onClick={() => removeRow(row.tempId)}
                        aria-label="Remove row"
                        className="p-1.5 rounded-md text-[#555B55] hover:text-[#C96F43] hover:bg-[#E3DED4] dark:hover:bg-[#1E211F] transition-colors"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 border-t border-[#D4CEC2] dark:border-[#343A35] bg-[#EBE7DF]/40 dark:bg-[#181A18]/40">
            <button
              type="button"
              onClick={() => setRows((prev) => [...prev, createEmptyRow(activeVehicleId)])}
              className="min-h-[42px] inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-[#D4CEC2] dark:border-[#343A35] bg-[#F7F5F0] dark:bg-[#242825] text-xs font-medium text-[#1A1D1A] dark:text-[#F2EFE9] hover:border-[#87968D] transition-colors"
            >
              <Plus className="w-4 h-4" />
              Add Row
            </button>

            <button
              type="button"
              disabled={savingBatch}
              onClick={() => void handleSaveBatch()}
              className="min-h-[42px] inline-flex items-center gap-2 px-5 py-2 rounded-lg bg-[#C96F43] hover:bg-[#B05B32] disabled:opacity-60 text-white text-xs font-semibold transition-colors"
            >
              {savingBatch
                ? 'Saving Batch…'
                : `Save All Valid Rows (${rows.filter((r) => parseFloat(r.totalCost) > 0).length})`}
            </button>
          </div>
          <datalist id="batch-fuel-brands">
            {NORTH_AMERICAN_FUEL_BRANDS.map((b) => (
              <option key={b} value={b} />
            ))}
          </datalist>
        </div>
      )}
    </div>
  );
};

