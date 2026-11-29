import React, { useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { ExpenseForm } from './ExpenseForm';
import { IsoDateInput } from './IsoDateInput';
import { getLocalDateString, getLocalTimeString } from '../utils/telemetry';
import {
  CURRENCY_CODES,
  INSURANCE_OPERATING_SUBCATEGORIES,
  MAINTENANCE_SUBCATEGORIES,
  NORTH_AMERICAN_FUEL_BRANDS,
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
  litres: string;
  totalCost: string;
  currency: CurrencyCode;
  coverageMonths: string;
  vendor: string;
  brand: string;
  notes: string;
}

export const BatchEntryView: React.FC = () => {
  const { motorizedVehicles, activeVehicleId, driverDisplayName, addExpensesBatch, pushToast } =
    useApp();
  const [desktopMode, setDesktopMode] = useState<'single' | 'batch'>('single');

  const createEmptyRow = (): BatchRow => ({
    tempId: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    vehicleId: activeVehicleId || motorizedVehicles[0]?.id || '',
    date: getLocalDateString(),
    time: getLocalTimeString(),
    type: 'maintenance',
    subCategory: 'Oil Change',
    odometer: '',
    litres: '',
    totalCost: '',
    currency: 'CAD',
    coverageMonths: '',
    vendor: '',
    brand: '',
    notes: '',
  });

  const [rows, setRows] = useState<BatchRow[]>(() => [createEmptyRow(), createEmptyRow()]);
  const [savingBatch, setSavingBatch] = useState(false);

  const updateRow = (tempId: string, patch: Partial<BatchRow>) => {
    setRows((prev) =>
      prev.map((row) => {
        if (row.tempId !== tempId) return row;
        const next = { ...row, ...patch };
        if (patch.type) {
          if (patch.type === 'maintenance') next.subCategory = 'Oil Change';
          else if (patch.type === 'insurance') next.subCategory = 'Insurance';
          else if (patch.type === 'operating') next.subCategory = 'Parking/Tolls';
          else next.subCategory = '';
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
      const cost = parseFloat(row.totalCost);
      if (!row.vehicleId || !row.date || !Number.isFinite(cost) || cost <= 0) continue;

      const odo = parseFloat(row.odometer) || 0;
      const litresNum = parseFloat(row.litres);
      const monthsNum = parseInt(row.coverageMonths, 10);

      validDrafts.push({
        vehicleId: row.vehicleId,
        date: row.date,
        ...(row.time && /^[0-2][0-9]:[0-5][0-9]$/.test(row.time) ? { time: row.time } : {}),
        type: row.type,
        odometer: Math.round(odo),
        totalCost: Number(cost.toFixed(2)),
        currency: row.currency,
        vendor: row.vendor.trim(),
        ...(row.brand.trim() ? { brand: row.brand.trim().slice(0, 60) } : {}),
        notes: row.notes.trim(),
        submittedBy: driverDisplayName,
        ...(row.type === 'fuel'
          ? {
              litres: Number.isFinite(litresNum) && litresNum > 0 ? litresNum : undefined,
              pricePerLitre:
                Number.isFinite(litresNum) && litresNum > 0
                  ? Number((cost / litresNum).toFixed(3))
                  : undefined,
              isFullTank: true,
              fuelGrade:
                motorizedVehicles.find((v) => v.id === row.vehicleId)?.fuelType || 'Regular',
              towing: false,
            }
          : {
              subCategory: row.subCategory || 'Other',
              ...(Number.isFinite(monthsNum) && monthsNum >= 1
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
      setRows([createEmptyRow(), createEmptyRow()]);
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
            <span className="hidden md:inline">Entry &amp; Batch Logging</span>
          </h1>
          <p className="text-xs sm:text-sm text-[#555B55] dark:text-[#9FA6A0] mt-0.5">
            <span className="md:hidden">
              Optimized for fast pump logging — works completely offline.
            </span>
            <span className="hidden md:inline">
              Log single invoices in detail or enter multiple maintenance and insurance receipts rapidly by keyboard.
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
          <div className="lg:hidden px-4 py-2 border-b border-[#D4CEC2] dark:border-[#343A35] bg-[#EBE7DF]/50 dark:bg-[#181A18]/50 text-[11px] text-[#555B55] dark:text-[#9FA6A0]">
            Swipe horizontally to access Vendor and Notes columns.
          </div>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[1140px] text-left border-collapse">
              <thead>
                <tr className="border-b border-[#D4CEC2] dark:border-[#343A35] text-xs font-medium text-[#555B55] dark:text-[#9FA6A0] bg-[#EBE7DF]/50 dark:bg-[#181A18]/50">
                  <th className="py-3 px-3">Date</th>
                  <th className="py-3 px-2">Time</th>
                  <th className="py-3 px-3">Vehicle</th>
                  <th className="py-3 px-3">Type</th>
                  <th className="py-3 px-3">Sub-Cat / Litres</th>
                  <th className="py-3 px-3 text-right">Odometer (km)</th>
                  <th className="py-3 px-3 text-right">Total</th>
                  <th className="py-3 px-2">Cur</th>
                  <th className="py-3 px-3">Vendor / Brand</th>
                  <th className="py-3 px-3">Notes / Months</th>
                  <th className="py-3 px-2 w-10"></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#D4CEC2]/70 dark:divide-[#343A35]/70">
                {rows.map((row) => (
                  <tr key={row.tempId} className="align-middle">
                    <td className="p-2 w-40 min-w-[156px]">
                      <IsoDateInput
                        compact
                        required
                        ariaLabel="Row Date (yyyy-mm-dd)"
                        value={row.date}
                        onChange={(val) => updateRow(row.tempId, { date: val })}
                        className={cellInput}
                      />
                    </td>
                    <td className="p-2 w-24">
                      <input
                        type="time"
                        value={row.time}
                        onChange={(e) => updateRow(row.tempId, { time: e.target.value })}
                        className={`${cellInput} font-mono tabular-nums px-1.5`}
                      />
                    </td>
                    <td className="p-2 min-w-[165px]">
                      <select
                        value={row.vehicleId}
                        onChange={(e) => updateRow(row.tempId, { vehicleId: e.target.value })}
                        className={cellInput}
                      >
                        {motorizedVehicles.map((v) => (
                          <option key={v.id} value={v.id}>
                            {v.name}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td className="p-2 w-32">
                      <select
                        value={row.type}
                        onChange={(e) =>
                          updateRow(row.tempId, { type: e.target.value as ExpenseType })
                        }
                        className={cellInput}
                      >
                        <option value="fuel">Fuel</option>
                        <option value="maintenance">Maintenance</option>
                        <option value="insurance">Insurance</option>
                        <option value="operating">Operating</option>
                      </select>
                    </td>
                    <td className="p-2 w-40">
                      {row.type === 'fuel' ? (
                        <input
                          type="number"
                          step="0.01"
                          placeholder="Litres (L)"
                          value={row.litres}
                          onChange={(e) => updateRow(row.tempId, { litres: e.target.value })}
                          className={`${cellInput} font-mono tabular-nums`}
                        />
                      ) : (
                        <select
                          value={row.subCategory}
                          onChange={(e) => updateRow(row.tempId, { subCategory: e.target.value })}
                          className={cellInput}
                        >
                          {(row.type === 'maintenance'
                            ? MAINTENANCE_SUBCATEGORIES
                            : INSURANCE_OPERATING_SUBCATEGORIES
                          ).map((cat) => (
                            <option key={cat} value={cat}>
                              {cat}
                            </option>
                          ))}
                        </select>
                      )}
                    </td>
                    <td className="p-2 w-32">
                      <input
                        type="number"
                        placeholder="km"
                        value={row.odometer}
                        onChange={(e) => updateRow(row.tempId, { odometer: e.target.value })}
                        className={`${cellInput} text-right font-mono tabular-nums`}
                      />
                    </td>
                    <td className="p-2 w-28">
                      <input
                        type="number"
                        step="0.01"
                        placeholder="0.00"
                        value={row.totalCost}
                        onChange={(e) => updateRow(row.tempId, { totalCost: e.target.value })}
                        className={`${cellInput} text-right font-mono font-semibold tabular-nums`}
                      />
                    </td>
                    <td className="p-2 w-20">
                      <select
                        aria-label="Currency"
                        value={row.currency}
                        onChange={(e) =>
                          updateRow(row.tempId, { currency: e.target.value as CurrencyCode })
                        }
                        className={`${cellInput} font-mono px-1.5`}
                      >
                        {CURRENCY_CODES.map((c) => (
                          <option key={c} value={c}>
                            {c}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td className="p-2 min-w-[190px]">
                      <div className="flex gap-1.5">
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
                          className={`${cellInput} w-24`}
                        />
                      </div>
                    </td>
                    <td className="p-2 min-w-[160px]">
                      <div className="flex gap-1.5">
                        <input
                          type="text"
                          placeholder="Notes"
                          value={row.notes}
                          onChange={(e) => updateRow(row.tempId, { notes: e.target.value })}
                          className={cellInput}
                        />
                        {(row.type === 'insurance' || row.type === 'operating') && (
                          <input
                            type="number"
                            min="1"
                            max="60"
                            placeholder="Mo"
                            title="Coverage months for amortization"
                            value={row.coverageMonths}
                            onChange={(e) =>
                              updateRow(row.tempId, { coverageMonths: e.target.value })
                            }
                            className={`${cellInput} w-16 font-mono tabular-nums`}
                          />
                        )}
                      </div>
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
              onClick={() => setRows((prev) => [...prev, createEmptyRow()])}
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
              {savingBatch ? 'Saving Batch…' : `Save All Valid Rows (${rows.filter((r) => parseFloat(r.totalCost) > 0).length})`}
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
