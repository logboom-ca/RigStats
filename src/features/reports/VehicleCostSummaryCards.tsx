import React, { useState } from 'react';
import { Pencil, X } from 'lucide-react';
import {
  CURRENCY_CODES,
  getTrailerTypeLabel,
  type CurrencyCode,
  type Expense,
  type KpiSummary,
  type MaintenancePlanItemStatus,
  type TireSet,
  type TireSetComputedStats,
  type TrailerMileageSummary,
  type Vehicle,
} from '../../types';
import {
  formatCurrency,
  formatNumber,
  type VehicleInsuranceExpirySummary,
} from '../../utils/calculations';
import { IsoDateInput } from '../../components/IsoDateInput';
import { AccessibleModal } from '../../components/ui/AccessibleModal';

export interface RotationDisplay {
  kmRemaining: number;
  dueOdo: number | null;
  status: 'overdue' | 'due_soon' | 'upcoming' | 'ok';
  subtitle: string;
}

export interface PlanSummaryCounts {
  overdue: number;
  dueSoon: number;
  ok: number;
  total: number;
}

interface VehicleCostSummaryCardsProps {
  selectedVehicle: Vehicle;
  todayIso: string;
  activePresetLabel: string | null;
  kmPerDay: number | null;
  latestOdometer: number;
  nextOilChange: MaintenancePlanItemStatus | null;
  rotationDisplay: RotationDisplay | null;
  mountedTireSummary?: { set: TireSet; stats: TireSetComputedStats } | null;
  trailerSummary?: TrailerMileageSummary | null;
  openIssuesCount?: number;
  checklistsDueCount?: number;
  summaryCounts: PlanSummaryCounts;
  lifetimeKpis: KpiSummary | null;
  accessoriesTotal: number;
  accessoriesCount: number;
  insuranceExpiry: VehicleInsuranceExpirySummary | null;
  onEditVehicle: (id: string, patch: Partial<Vehicle>) => Promise<void>;
  onEditExpense?: (expense: Expense) => void;
}

export const VehicleCostSummaryCards: React.FC<VehicleCostSummaryCardsProps> = ({
  selectedVehicle,
  todayIso,
  activePresetLabel,
  kmPerDay,
  latestOdometer,
  nextOilChange,
  rotationDisplay,
  mountedTireSummary,
  trailerSummary,
  openIssuesCount = 0,
  checklistsDueCount = 0,
  summaryCounts,
  lifetimeKpis,
  accessoriesTotal,
  accessoriesCount,
  insuranceExpiry,
  onEditVehicle,
  onEditExpense,
}) => {
  const isTrailer = selectedVehicle.vehicleType === 'trailer';
  const [purchaseModalOpen, setPurchaseModalOpen] = useState(false);
  const [pDate, setPDate] = useState('');
  const [pPrice, setPPrice] = useState('');
  const [pCurrency, setPCurrency] = useState<CurrencyCode>('CAD');
  const [pOdo, setPOdo] = useState('');
  const [pOdoDate, setPOdoDate] = useState('');
  const [pDealer, setPDealer] = useState('');
  const [pVin, setPVin] = useState('');
  const [pPlate, setPPlate] = useState('');
  const [savingPurchase, setSavingPurchase] = useState(false);

  const openPurchaseModal = () => {
    setPDate(selectedVehicle.purchaseDate || '');
    setPPrice(
      typeof selectedVehicle.purchasePrice === 'number'
        ? String(selectedVehicle.purchasePrice)
        : ''
    );
    setPCurrency(selectedVehicle.purchaseCurrency || 'CAD');
    setPOdo(String(selectedVehicle.initialOdometer || 0));
    setPOdoDate(selectedVehicle.initialOdometerDate || '');
    setPDealer(selectedVehicle.purchaseDealer || '');
    setPVin(selectedVehicle.vin || '');
    setPPlate(selectedVehicle.licensePlate || '');
    setPurchaseModalOpen(true);
  };

  const handleSavePurchaseInfo = async (e: React.FormEvent) => {
    e.preventDefault();
    const parsedPrice =
      pPrice.trim() !== '' && Number.isFinite(Number(pPrice))
        ? Math.max(0, Number(Number(pPrice).toFixed(2)))
        : undefined;
    const trimmedDate = pDate.trim() || undefined;
    const trimmedOdoDate = pOdoDate.trim() || trimmedDate || undefined;
    setSavingPurchase(true);
    try {
      await onEditVehicle(selectedVehicle.id, {
        purchaseDate: trimmedDate,
        purchasePrice: parsedPrice,
        purchaseCurrency: parsedPrice !== undefined ? pCurrency : undefined,
        initialOdometer: Math.max(0, parseInt(pOdo, 10) || 0),
        initialOdometerDate: trimmedOdoDate,
        purchaseDealer: pDealer.trim() || undefined,
        vin: pVin.trim().toUpperCase().replace(/[^A-Z0-9-]/g, '').slice(0, 24) || undefined,
        licensePlate: pPlate.trim().toUpperCase().slice(0, 20) || undefined,
      });
      setPurchaseModalOpen(false);
    } finally {
      setSavingPurchase(false);
    }
  };

  return (
    <>
      <section
        aria-label="Vehicle report overview"
        className="rounded-xl bg-[#F7F5F0] dark:bg-[#242825] border border-[#D4CEC2] dark:border-[#343A35] p-4 sm:p-6 space-y-5"
      >
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3 pb-4 border-b border-[#D4CEC2]/80 dark:border-[#343A35]/80">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2 text-xs text-[#555B55] dark:text-[#9FA6A0]">
              <span>
                {isTrailer
                  ? 'Trailer Health & Maintenance Report'
                  : 'Vehicle Health & Maintenance Report'}
              </span>
              <span aria-hidden="true">·</span>
              <span className="font-mono tabular-nums">Generated {todayIso}</span>
              {activePresetLabel && (
                <>
                  <span aria-hidden="true">·</span>
                  <span>{activePresetLabel}</span>
                </>
              )}
            </div>
            <div className="flex items-center gap-2.5">
              <span
                className="w-3 h-3 rounded-full shrink-0"
                style={{ backgroundColor: selectedVehicle.color }}
              />
              <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-[#1A1D1A] dark:text-[#F2EFE9]">
                {selectedVehicle.name}
              </h1>
            </div>
            <p className="text-xs text-[#555B55] dark:text-[#9FA6A0]">
              {selectedVehicle.year} {selectedVehicle.make} {selectedVehicle.model}
              <span aria-hidden="true"> · </span>
              {isTrailer
                ? getTrailerTypeLabel(selectedVehicle.trailerType)
                : `${selectedVehicle.fuelType} Fuel`}
              {!isTrailer && kmPerDay !== null && (
                <>
                  <span aria-hidden="true"> · </span>
                  <span className="font-mono tabular-nums">
                    Avg pace {formatNumber(kmPerDay, 1)} km/day (~
                    {formatNumber(Math.round(kmPerDay * 365))} km/yr)
                  </span>
                </>
              )}
            </p>
          </div>

          <div className="text-left sm:text-right">
            <span className="block text-xs text-[#555B55] dark:text-[#9FA6A0]">
              {isTrailer ? 'Cumulative Towed' : 'Current Odometer'}
            </span>
            <span className="font-mono tabular-nums text-2xl sm:text-3xl font-bold text-[#1A1D1A] dark:text-[#F2EFE9]">
              {formatNumber(latestOdometer)}{' '}
              <span className="text-sm font-normal text-[#555B55] dark:text-[#9FA6A0]">km</span>
            </span>
          </div>
        </div>

        {/* 4-Column Quantitative Next-Service & Operating Strip */}
        {isTrailer ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4 sm:gap-5">
            {/* 1. Total Towed & Off-Road Distance */}
            <div className="space-y-1.5 sm:pr-4 xl:border-r border-[#D4CEC2]/70 dark:border-[#343A35]/70">
              <span className="block text-xs font-medium text-[#555B55] dark:text-[#9FA6A0]">
                Towed &amp; Off-Road Distance
              </span>
              <p className="font-mono tabular-nums text-2xl font-bold text-[#C96F43]">
                {formatNumber(latestOdometer)} km
              </p>
              <p className="text-xs font-mono tabular-nums text-[#555B55] dark:text-[#9FA6A0]">
                {trailerSummary?.tripCount ?? 0} trips ·{' '}
                {formatNumber(trailerSummary?.offRoadDistanceKm ?? 0)} km off-road
              </p>
            </div>

            {/* 2. Tire Set Mileage & Rotation */}
            <div className="space-y-1.5 sm:pr-4 xl:border-r border-[#D4CEC2]/70 dark:border-[#343A35]/70">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-medium text-[#555B55] dark:text-[#9FA6A0]">
                  Tire Set Mileage
                </span>
                {rotationDisplay && (
                  <span
                    className={`text-xs font-semibold ${
                      rotationDisplay.status === 'overdue'
                        ? 'text-[#B8432E] dark:text-[#F07E68]'
                        : rotationDisplay.status === 'due_soon'
                        ? 'text-[#C96F43]'
                        : 'text-[#4E5E55] dark:text-[#B5C4BB]'
                    }`}
                  >
                    {rotationDisplay.status === 'overdue'
                      ? 'Overdue'
                      : rotationDisplay.status === 'due_soon'
                      ? 'Due Soon'
                      : 'On Track'}
                  </span>
                )}
              </div>
              {mountedTireSummary ? (
                <>
                  <p className="font-mono tabular-nums text-2xl font-bold text-[#1A1D1A] dark:text-[#F2EFE9]">
                    {formatNumber(mountedTireSummary.stats.totalKm)} km
                  </p>
                  <p className="text-xs text-[#555B55] dark:text-[#9FA6A0] truncate">
                    {mountedTireSummary.set.name}
                    {rotationDisplay
                      ? ` · ${
                          rotationDisplay.kmRemaining <= 0
                            ? `${formatNumber(Math.abs(rotationDisplay.kmRemaining))} km past`
                            : `${formatNumber(rotationDisplay.kmRemaining)} km to rot.`
                        }`
                      : ''}
                  </p>
                </>
              ) : (
                <>
                  <p className="font-mono tabular-nums text-2xl font-bold text-[#555B55] dark:text-[#9FA6A0]">
                    —
                  </p>
                  <p className="text-xs text-[#555B55] dark:text-[#9FA6A0]">
                    Add a trailer tire set in Tires tab
                  </p>
                </>
              )}
            </div>

            {/* 3. Schedule, Open Issues & Checklists */}
            <div className="space-y-1.5 sm:pr-4 xl:border-r border-[#D4CEC2]/70 dark:border-[#343A35]/70">
              <span className="block text-xs font-medium text-[#555B55] dark:text-[#9FA6A0]">
                Maintenance, Issues &amp; Checks
              </span>
              <p className="font-mono tabular-nums text-2xl font-bold text-[#1A1D1A] dark:text-[#F2EFE9]">
                {summaryCounts.total > 0 ? `${summaryCounts.ok} / ${summaryCounts.total}` : '0'}
                <span className="text-xs font-sans font-normal text-[#555B55] dark:text-[#9FA6A0] ml-1.5">
                  on track
                </span>
              </p>
              <p className="text-xs font-mono tabular-nums text-[#555B55] dark:text-[#9FA6A0]">
                {openIssuesCount} open {openIssuesCount === 1 ? 'issue' : 'issues'} ·{' '}
                {checklistsDueCount} due {checklistsDueCount === 1 ? 'check' : 'checks'}
              </p>
            </div>

            {/* 4. Lifetime Maintenance & Operating Spend */}
            <div className="space-y-1.5">
              <span className="block text-xs font-medium text-[#555B55] dark:text-[#9FA6A0]">
                Lifetime Maint. &amp; Operating
              </span>
              <p className="font-mono tabular-nums text-2xl font-bold text-[#1A1D1A] dark:text-[#F2EFE9]">
                {lifetimeKpis ? formatCurrency(lifetimeKpis.totalSpend) : '$0.00'}
              </p>
              <p className="text-xs font-mono tabular-nums text-[#555B55] dark:text-[#9FA6A0]">
                Maint {lifetimeKpis ? formatCurrency(lifetimeKpis.maintenanceSpend) : '$0.00'} ·
                Ins/Op{' '}
                {lifetimeKpis
                  ? formatCurrency(lifetimeKpis.insuranceSpend + lifetimeKpis.operatingSpend)
                  : '$0.00'}
              </p>
            </div>
          </div>
        ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4 sm:gap-5">
          {/* 1. Distance to Next Oil Change */}
          <div className="space-y-1.5 sm:pr-4 xl:border-r border-[#D4CEC2]/70 dark:border-[#343A35]/70">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-medium text-[#555B55] dark:text-[#9FA6A0]">
                Distance to Next Oil Change
              </span>
              {nextOilChange && (
                <span
                  className={`text-xs font-semibold ${
                    nextOilChange.status === 'overdue'
                      ? 'text-[#B8432E] dark:text-[#F07E68]'
                      : nextOilChange.status === 'due_soon'
                      ? 'text-[#C96F43]'
                      : 'text-[#4E5E55] dark:text-[#B5C4BB]'
                  }`}
                >
                  {nextOilChange.status === 'overdue'
                    ? 'Overdue'
                    : nextOilChange.status === 'due_soon'
                    ? 'Due Soon'
                    : 'On Track'}
                </span>
              )}
            </div>
            {nextOilChange && nextOilChange.kmRemaining !== null ? (
              <>
                <p
                  className={`font-mono tabular-nums text-2xl font-bold ${
                    nextOilChange.status === 'overdue'
                      ? 'text-[#B8432E] dark:text-[#F07E68]'
                      : nextOilChange.status === 'due_soon'
                      ? 'text-[#C96F43]'
                      : 'text-[#1A1D1A] dark:text-[#F2EFE9]'
                  }`}
                >
                  {nextOilChange.kmRemaining <= 0
                    ? `${formatNumber(Math.abs(nextOilChange.kmRemaining))} km past`
                    : `${formatNumber(nextOilChange.kmRemaining)} km`}
                </p>
                <p className="text-xs font-mono tabular-nums text-[#555B55] dark:text-[#9FA6A0]">
                  Due at {formatNumber(nextOilChange.nextDueOdometer || 0)} km
                  {nextOilChange.nextDueDate
                    ? ` · ${nextOilChange.nextDueDate}`
                    : nextOilChange.estimatedDateByUsage
                    ? ` · Est. ${nextOilChange.estimatedDateByUsage}`
                    : ''}
                </p>
              </>
            ) : (
              <>
                <p className="font-mono tabular-nums text-2xl font-bold text-[#555B55] dark:text-[#9FA6A0]">
                  —
                </p>
                <p className="text-xs text-[#555B55] dark:text-[#9FA6A0]">
                  Apply a manufacturer plan to track oil intervals
                </p>
              </>
            )}
          </div>

          {/* 2. Next Tire Rotation */}
          <div className="space-y-1.5 sm:pr-4 xl:border-r border-[#D4CEC2]/70 dark:border-[#343A35]/70">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-medium text-[#555B55] dark:text-[#9FA6A0]">
                Next Tire Rotation
              </span>
              {rotationDisplay && (
                <span
                  className={`text-xs font-semibold ${
                    rotationDisplay.status === 'overdue'
                      ? 'text-[#B8432E] dark:text-[#F07E68]'
                      : rotationDisplay.status === 'due_soon'
                      ? 'text-[#C96F43]'
                      : 'text-[#4E5E55] dark:text-[#B5C4BB]'
                  }`}
                >
                  {rotationDisplay.status === 'overdue'
                    ? 'Overdue'
                    : rotationDisplay.status === 'due_soon'
                    ? 'Due Soon'
                    : 'On Track'}
                </span>
              )}
            </div>
            {rotationDisplay ? (
              <>
                <p
                  className={`font-mono tabular-nums text-2xl font-bold ${
                    rotationDisplay.status === 'overdue'
                      ? 'text-[#B8432E] dark:text-[#F07E68]'
                      : rotationDisplay.status === 'due_soon'
                      ? 'text-[#C96F43]'
                      : 'text-[#1A1D1A] dark:text-[#F2EFE9]'
                  }`}
                >
                  {rotationDisplay.kmRemaining <= 0
                    ? `${formatNumber(Math.abs(rotationDisplay.kmRemaining))} km past`
                    : `${formatNumber(rotationDisplay.kmRemaining)} km`}
                </p>
                <p className="text-xs text-[#555B55] dark:text-[#9FA6A0] truncate">
                  {rotationDisplay.dueOdo
                    ? `Due at ${formatNumber(rotationDisplay.dueOdo)} km · `
                    : ''}
                  {rotationDisplay.subtitle}
                </p>
              </>
            ) : (
              <>
                <p className="font-mono tabular-nums text-2xl font-bold text-[#555B55] dark:text-[#9FA6A0]">
                  —
                </p>
                <p className="text-xs text-[#555B55] dark:text-[#9FA6A0]">
                  Log a tire set or maintenance plan
                </p>
              </>
            )}
          </div>

          {/* 3. Schedule Compliance */}
          <div className="space-y-1.5 sm:pr-4 xl:border-r border-[#D4CEC2]/70 dark:border-[#343A35]/70">
            <span className="block text-xs font-medium text-[#555B55] dark:text-[#9FA6A0]">
              Manufacturer Schedule Status
            </span>
            <p className="font-mono tabular-nums text-2xl font-bold text-[#1A1D1A] dark:text-[#F2EFE9]">
              {summaryCounts.total > 0 ? `${summaryCounts.ok} / ${summaryCounts.total}` : '0'}
              <span className="text-xs font-sans font-normal text-[#555B55] dark:text-[#9FA6A0] ml-1.5">
                on track
              </span>
            </p>
            <p className="text-xs font-mono tabular-nums text-[#555B55] dark:text-[#9FA6A0]">
              <span
                className={
                  summaryCounts.overdue > 0 ? 'text-[#B8432E] dark:text-[#F07E68] font-semibold' : ''
                }
              >
                {summaryCounts.overdue} overdue
              </span>
              <span aria-hidden="true"> · </span>
              <span className={summaryCounts.dueSoon > 0 ? 'text-[#C96F43] font-semibold' : ''}>
                {summaryCounts.dueSoon} due soon
              </span>
            </p>
          </div>

          {/* 4. Lifetime Operating & Maintenance Spend */}
          <div className="space-y-1.5">
            <span className="block text-xs font-medium text-[#555B55] dark:text-[#9FA6A0]">
              Lifetime Maintenance &amp; Cost / km
            </span>
            <p className="font-mono tabular-nums text-2xl font-bold text-[#1A1D1A] dark:text-[#F2EFE9]">
              {lifetimeKpis ? formatCurrency(lifetimeKpis.maintenanceSpend) : '$0.00'}
            </p>
            <p className="text-xs font-mono tabular-nums text-[#555B55] dark:text-[#9FA6A0]">
              {lifetimeKpis?.totalCostPerKm !== null && lifetimeKpis?.totalCostPerKm !== undefined
                ? `$${lifetimeKpis.totalCostPerKm.toFixed(2)}/km total`
                : 'No distance span yet'}
              {lifetimeKpis?.avgLPer100Km !== null && lifetimeKpis?.avgLPer100Km !== undefined
                ? ` · ${lifetimeKpis.avgLPer100Km.toFixed(1)} L/100km`
                : ''}
            </p>
          </div>
        </div>
        )}

        {/* Acquisition & Ownership Profile Strip */}
        <div className="pt-4 border-t border-[#D4CEC2]/80 dark:border-[#343A35]/80 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-[#1A1D1A] dark:text-[#F2EFE9]">
              Purchase &amp; Ownership Profile
            </span>
            <button
              type="button"
              onClick={openPurchaseModal}
              className="print:hidden min-h-[44px] sm:min-h-[32px] px-2 -mr-2 inline-flex items-center gap-1 text-xs font-semibold text-[#C96F43] hover:underline whitespace-nowrap"
            >
              <Pencil className="w-3 h-3" />
              {selectedVehicle.purchaseDate || typeof selectedVehicle.purchasePrice === 'number'
                ? 'Edit Purchase Info'
                : 'Add Purchase Info'}
            </button>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3 text-xs">
            <div>
              <span className="block text-[11px] text-[#555B55] dark:text-[#9FA6A0]">
                Purchase Date
              </span>
              <span className="font-mono tabular-nums font-semibold text-[#1A1D1A] dark:text-[#F2EFE9]">
                {selectedVehicle.purchaseDate || '—'}
              </span>
            </div>
            <div>
              <span className="block text-[11px] text-[#555B55] dark:text-[#9FA6A0]">
                Insurance Expiry
              </span>
              {insuranceExpiry ? (
                <>
                  {onEditExpense ? (
                    <button
                      type="button"
                      onClick={() => onEditExpense(insuranceExpiry.expense)}
                      className={`font-mono tabular-nums font-semibold hover:underline text-left ${
                        insuranceExpiry.status === 'overdue'
                          ? 'text-[#B8432E] dark:text-[#F07E68]'
                          : insuranceExpiry.status === 'due_soon'
                          ? 'text-[#C96F43]'
                          : 'text-[#1A1D1A] dark:text-[#F2EFE9]'
                      }`}
                    >
                      {insuranceExpiry.expiryDate}
                    </button>
                  ) : (
                    <span
                      className={`font-mono tabular-nums font-semibold ${
                        insuranceExpiry.status === 'overdue'
                          ? 'text-[#B8432E] dark:text-[#F07E68]'
                          : insuranceExpiry.status === 'due_soon'
                          ? 'text-[#C96F43]'
                          : 'text-[#1A1D1A] dark:text-[#F2EFE9]'
                      }`}
                    >
                      {insuranceExpiry.expiryDate}
                    </span>
                  )}
                  <span
                    className={`block font-mono tabular-nums text-[10px] truncate ${
                      insuranceExpiry.status === 'overdue'
                        ? 'text-[#B8432E] dark:text-[#F07E68]'
                        : insuranceExpiry.status === 'due_soon'
                        ? 'text-[#C96F43]'
                        : 'text-[#555B55] dark:text-[#9FA6A0]'
                    }`}
                  >
                    {insuranceExpiry.daysLeft !== null && insuranceExpiry.daysLeft < 0
                      ? `Expired ${Math.abs(insuranceExpiry.daysLeft)}d ago`
                      : insuranceExpiry.daysLeft === 0
                      ? 'Expires today'
                      : insuranceExpiry.daysLeft !== null
                      ? `${insuranceExpiry.daysLeft}d left`
                      : 'Active'}
                    {insuranceExpiry.vendor ? ` · ${insuranceExpiry.vendor}` : ''}
                  </span>
                </>
              ) : (
                <span className="font-mono tabular-nums font-semibold text-[#555B55] dark:text-[#9FA6A0]">
                  —
                </span>
              )}
            </div>
            <div>
              <span className="block text-[11px] text-[#555B55] dark:text-[#9FA6A0]">
                {isTrailer ? 'Starting Towed km' : 'Purchase Odometer'}
              </span>
              <span className="font-mono tabular-nums font-semibold text-[#1A1D1A] dark:text-[#F2EFE9]">
                {formatNumber(selectedVehicle.initialOdometer)} km
              </span>
              {latestOdometer > selectedVehicle.initialOdometer && (
                <span className="block font-mono tabular-nums text-[10px] text-[#555B55] dark:text-[#9FA6A0]">
                  +{formatNumber(latestOdometer - selectedVehicle.initialOdometer)} km{' '}
                  {isTrailer ? 'tracked' : 'owned'}
                </span>
              )}
            </div>
            <div>
              <span className="block text-[11px] text-[#555B55] dark:text-[#9FA6A0]">
                Accessories &amp; Upgrades
              </span>
              <span className="font-mono tabular-nums font-semibold text-[#1A1D1A] dark:text-[#F2EFE9]">
                {formatCurrency(accessoriesTotal)}
              </span>
              <span className="block text-[10px] text-[#555B55] dark:text-[#9FA6A0]">
                {accessoriesCount} {accessoriesCount === 1 ? 'item' : 'items'}
              </span>
            </div>
            <div>
              <span className="block text-[11px] text-[#555B55] dark:text-[#9FA6A0]">
                Dealer / Seller
              </span>
              <span className="font-medium text-[#1A1D1A] dark:text-[#F2EFE9] block truncate">
                {selectedVehicle.purchaseDealer || '—'}
              </span>
            </div>
            <div>
              <span className="block text-[11px] text-[#555B55] dark:text-[#9FA6A0]">
                Plate / VIN
              </span>
              <span className="font-mono tabular-nums font-semibold text-[#1A1D1A] dark:text-[#F2EFE9] block truncate">
                {selectedVehicle.licensePlate || '—'}
              </span>
              {selectedVehicle.vin && (
                <span className="block font-mono text-[10px] text-[#555B55] dark:text-[#9FA6A0] truncate">
                  {selectedVehicle.vin}
                </span>
              )}
            </div>
          </div>
        </div>
      </section>

      {/* Edit Vehicle Purchase & Ownership Info Modal */}
      <AccessibleModal
        open={purchaseModalOpen}
        onClose={() => setPurchaseModalOpen(false)}
        labelledBy="purchase-modal-title"
        panelClassName="w-full max-w-lg max-h-[90vh] flex flex-col rounded-xl bg-[#F7F5F0] dark:bg-[#242825] border border-[#D4CEC2] dark:border-[#343A35] shadow-xl overflow-hidden"
      >
        <div className="px-5 py-4 border-b border-[#D4CEC2] dark:border-[#343A35] flex items-center justify-between gap-3">
          <div>
            <h2
              id="purchase-modal-title"
              className="text-base font-semibold text-[#1A1D1A] dark:text-[#F2EFE9]"
            >
              Purchase &amp; Ownership Details
            </h2>
            <p className="text-xs text-[#555B55] dark:text-[#9FA6A0] mt-0.5">
              {selectedVehicle.name}
            </p>
          </div>
          <button
            type="button"
            onClick={() => setPurchaseModalOpen(false)}
            aria-label="Close modal"
            className="min-h-[44px] min-w-[44px] sm:min-h-[36px] sm:min-w-[36px] flex items-center justify-center rounded-lg text-[#555B55] dark:text-[#9FA6A0] hover:bg-[#EBE7DF] dark:hover:bg-[#181A18]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSavePurchaseInfo} className="p-5 overflow-y-auto space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div>
              <label className="block text-xs font-medium text-[#555B55] dark:text-[#9FA6A0] mb-1">
                Purchase Date (yyyy-mm-dd)
              </label>
              <IsoDateInput
                value={pDate}
                onChange={(val) => {
                  setPDate(val);
                  if (!pOdoDate && val) setPOdoDate(val);
                }}
                ariaLabel="Purchase date"
                className="w-full h-11 sm:h-10 px-3 rounded-lg bg-[#EBE7DF]/70 dark:bg-[#181A18] border border-[#D4CEC2] dark:border-[#343A35] text-sm text-[#1A1D1A] dark:text-[#F2EFE9]"
              />
            </div>

            <div>
              <div className="flex items-center justify-between gap-2 mb-1">
                <label className="text-xs font-medium text-[#555B55] dark:text-[#9FA6A0]">
                  Purchase Price
                </label>
                <div className="inline-flex rounded bg-[#E3DED4] dark:bg-[#1E211F] p-0.5">
                  {CURRENCY_CODES.map((code) => (
                    <button
                      key={code}
                      type="button"
                      onClick={() => setPCurrency(code)}
                      className={`px-1.5 py-0.5 rounded text-[10px] font-mono font-semibold ${
                        pCurrency === code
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
                min="0"
                step="0.01"
                placeholder="e.g. 68950"
                value={pPrice}
                onChange={(e) => setPPrice(e.target.value)}
                className="w-full h-11 sm:h-10 px-3 rounded-lg bg-[#EBE7DF]/70 dark:bg-[#181A18] border border-[#D4CEC2] dark:border-[#343A35] text-sm font-mono tabular-nums text-[#1A1D1A] dark:text-[#F2EFE9]"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-[#555B55] dark:text-[#9FA6A0] mb-1">
                Purchase / Starting Odometer (km)
              </label>
              <input
                type="number"
                min="0"
                step="1"
                value={pOdo}
                onChange={(e) => setPOdo(e.target.value)}
                className="w-full h-11 sm:h-10 px-3 rounded-lg bg-[#EBE7DF]/70 dark:bg-[#181A18] border border-[#D4CEC2] dark:border-[#343A35] text-sm font-mono tabular-nums text-[#1A1D1A] dark:text-[#F2EFE9]"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-[#555B55] dark:text-[#9FA6A0] mb-1">
                Starting Odometer Date
              </label>
              <IsoDateInput
                value={pOdoDate}
                onChange={setPOdoDate}
                ariaLabel="Starting odometer baseline date"
                className="w-full h-11 sm:h-10 px-3 rounded-lg bg-[#EBE7DF]/70 dark:bg-[#181A18] border border-[#D4CEC2] dark:border-[#343A35] text-sm text-[#1A1D1A] dark:text-[#F2EFE9]"
              />
            </div>

            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-[#555B55] dark:text-[#9FA6A0] mb-1">
                Dealer / Private Seller
              </label>
              <input
                type="text"
                maxLength={100}
                placeholder="e.g. OpenRoad Toyota or Private Sale"
                value={pDealer}
                onChange={(e) => setPDealer(e.target.value)}
                className="w-full h-11 sm:h-10 px-3 rounded-lg bg-[#EBE7DF]/70 dark:bg-[#181A18] border border-[#D4CEC2] dark:border-[#343A35] text-sm text-[#1A1D1A] dark:text-[#F2EFE9]"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-[#555B55] dark:text-[#9FA6A0] mb-1">
                VIN
              </label>
              <input
                type="text"
                maxLength={24}
                placeholder="17-character VIN"
                value={pVin}
                onChange={(e) => setPVin(e.target.value.toUpperCase())}
                className="w-full h-11 sm:h-10 px-3 rounded-lg bg-[#EBE7DF]/70 dark:bg-[#181A18] border border-[#D4CEC2] dark:border-[#343A35] text-sm font-mono uppercase text-[#1A1D1A] dark:text-[#F2EFE9]"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-[#555B55] dark:text-[#9FA6A0] mb-1">
                License Plate
              </label>
              <input
                type="text"
                maxLength={20}
                placeholder="e.g. TRD-26T"
                value={pPlate}
                onChange={(e) => setPPlate(e.target.value.toUpperCase())}
                className="w-full h-11 sm:h-10 px-3 rounded-lg bg-[#EBE7DF]/70 dark:bg-[#181A18] border border-[#D4CEC2] dark:border-[#343A35] text-sm font-mono uppercase text-[#1A1D1A] dark:text-[#F2EFE9]"
              />
            </div>
          </div>

          <div className="flex items-center justify-end gap-2 pt-2 border-t border-[#D4CEC2]/70 dark:border-[#343A35]/70">
            <button
              type="button"
              onClick={() => setPurchaseModalOpen(false)}
              className="min-h-[44px] sm:min-h-[38px] px-4 py-2 rounded-lg border border-[#D4CEC2] dark:border-[#343A35] text-xs font-medium text-[#555B55] dark:text-[#9FA6A0]"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={savingPurchase}
              className="min-h-[44px] sm:min-h-[38px] px-4 py-2 rounded-lg bg-[#C96F43] hover:bg-[#B05B32] disabled:opacity-60 text-white text-xs font-semibold"
            >
              {savingPurchase ? 'Saving…' : 'Save Purchase Info'}
            </button>
          </div>
        </form>
      </AccessibleModal>
    </>
  );
};
