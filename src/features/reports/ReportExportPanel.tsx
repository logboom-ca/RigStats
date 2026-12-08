import React from 'react';
import {
  AlertOctagon,
  Caravan,
  CircleDot,
  ClipboardCheck,
  Download,
  Droplets,
  Gauge,
  ListChecks,
  Package,
  Plus,
  Printer,
  ShieldCheck,
  SlidersHorizontal,
  Wrench,
} from 'lucide-react';
import {
  TIRE_SEASON_META,
  getTrailerTypeLabel,
  type Expense,
  type ExpenseType,
  type TireEvent,
  type TireSet,
  type Vehicle,
  type VehicleReportTab,
} from '../../types';
import { calculateTireSetStats, formatCurrency, formatNumber } from '../../utils/calculations';
import type { PlanSummaryCounts } from './VehicleCostSummaryCards';

interface ReportExportPanelProps {
  selectedVehicle: Vehicle;
  activeSubTab: VehicleReportTab;
  onSelectSubTab: (tab: VehicleReportTab) => void;
  summaryCounts: PlanSummaryCounts;
  vehicleTireSetsCount: number;
  openIssuesCount: number;
  specsCount: number;
  checklistsDueCount: number;
  onOpenPresetModal: () => void;
  onOpenAddItemModal: () => void;
  onExportCsv: () => void;
  onPrintReport: () => void;
  onOpenDossierModal: () => void;
}

export const ReportExportPanel: React.FC<ReportExportPanelProps> = ({
  selectedVehicle,
  activeSubTab,
  onSelectSubTab,
  summaryCounts,
  vehicleTireSetsCount,
  openIssuesCount,
  specsCount,
  checklistsDueCount,
  onOpenPresetModal,
  onOpenAddItemModal,
  onExportCsv,
  onPrintReport,
  onOpenDossierModal,
}) => {
  return (
    <section
      aria-label="Vehicle report selector and sub-modules"
      className="print:hidden rounded-xl bg-[#F7F5F0] dark:bg-[#242825] border border-[#D4CEC2] dark:border-[#343A35] p-3.5 sm:p-4 space-y-3"
    >
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <span
            className="w-3 h-3 rounded-full shrink-0"
            style={{ backgroundColor: selectedVehicle.color }}
          />
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <p className="text-sm font-bold text-[#1A1D1A] dark:text-[#F2EFE9] truncate">
                {selectedVehicle.name}
              </p>
              {selectedVehicle.vehicleType === 'trailer' && (
                <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-[#E3DED4] dark:bg-[#1E211F] text-[10px] font-medium text-[#555B55] dark:text-[#9FA6A0] shrink-0">
                  <Caravan className="w-3 h-3 text-[#87968D]" />
                  {getTrailerTypeLabel(selectedVehicle.trailerType)}
                </span>
              )}
            </div>
            <p className="text-[11px] text-[#555B55] dark:text-[#9FA6A0] truncate">
              {selectedVehicle.year} {selectedVehicle.make} {selectedVehicle.model}
              {selectedVehicle.licensePlate ? ` · ${selectedVehicle.licensePlate}` : ''}
            </p>
          </div>
        </div>

        {activeSubTab === 'overview' && (
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={onOpenPresetModal}
              className="min-h-[44px] sm:min-h-[38px] px-3.5 py-2 rounded-lg bg-[#C96F43] hover:bg-[#B05B32] text-white text-xs font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0"
            >
              <SlidersHorizontal className="w-3.5 h-3.5" />
              Manufacturer Plan
            </button>
            <button
              type="button"
              onClick={onOpenAddItemModal}
              className="min-h-[44px] sm:min-h-[38px] px-3.5 py-2 rounded-lg border border-[#D4CEC2] dark:border-[#343A35] bg-[#EBE7DF]/60 dark:bg-[#181A18] hover:border-[#87968D] text-xs font-semibold text-[#1A1D1A] dark:text-[#F2EFE9] inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0"
            >
              <Plus className="w-3.5 h-3.5 text-[#87968D]" />
              Add Interval
            </button>
            <button
              type="button"
              onClick={onExportCsv}
              className="min-h-[44px] sm:min-h-[38px] px-3 py-2 rounded-lg border border-[#D4CEC2] dark:border-[#343A35] hover:border-[#87968D] text-xs font-medium text-[#1A1D1A] dark:text-[#F2EFE9] inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0"
            >
              <Download className="w-3.5 h-3.5 text-[#87968D]" />
              Export CSV
            </button>
            <button
              type="button"
              onClick={onOpenDossierModal}
              className="min-h-[44px] sm:min-h-[38px] px-3 py-2 rounded-lg border border-[#87968D] bg-[#87968D]/12 hover:bg-[#87968D]/20 text-xs font-semibold text-[#1A1D1A] dark:text-[#F2EFE9] inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0"
            >
              <Printer className="w-3.5 h-3.5 text-[#87968D]" />
              Service Dossier (Print / PDF)
            </button>
            <button
              type="button"
              onClick={onPrintReport}
              className="min-h-[44px] sm:min-h-[38px] px-3 py-2 rounded-lg border border-[#D4CEC2] dark:border-[#343A35] hover:border-[#87968D] text-xs font-medium text-[#1A1D1A] dark:text-[#F2EFE9] inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0"
            >
              <Printer className="w-3.5 h-3.5 text-[#87968D]" />
              Quick Print
            </button>
          </div>
        )}
      </div>

      {/* Vehicle-Tied Sub-Module Tabs */}
      <div
        role="tablist"
        aria-label={`${selectedVehicle.name} report sections`}
        className="flex items-center gap-4 pt-2.5 border-t border-[#D4CEC2]/70 dark:border-[#343A35]/70 overflow-x-auto"
      >
        <button
          type="button"
          role="tab"
          aria-selected={activeSubTab === 'overview'}
          onClick={() => onSelectSubTab('overview')}
          className={`relative min-h-[44px] sm:min-h-0 pb-2 text-xs sm:text-sm font-semibold inline-flex items-center gap-2 whitespace-nowrap shrink-0 transition-colors ${
            activeSubTab === 'overview'
              ? 'text-[#1A1D1A] dark:text-[#F2EFE9]'
              : 'text-[#555B55] dark:text-[#9FA6A0] hover:text-[#1A1D1A] dark:hover:text-[#F2EFE9]'
          }`}
        >
          <ClipboardCheck
            className={`w-4 h-4 shrink-0 ${
              activeSubTab === 'overview' ? 'text-[#C96F43]' : 'text-[#87968D]'
            }`}
          />
          <span>Report &amp; Maintenance Plan</span>
          {summaryCounts.overdue + summaryCounts.dueSoon > 0 && (
            <span className="text-[11px] font-mono tabular-nums text-[#C96F43]">
              ({summaryCounts.overdue + summaryCounts.dueSoon} due)
            </span>
          )}
          {activeSubTab === 'overview' && (
            <span className="absolute inset-x-0 bottom-0 h-0.5 rounded-full bg-[#C96F43]" />
          )}
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={activeSubTab === 'tires'}
          onClick={() => onSelectSubTab('tires')}
          className={`relative min-h-[44px] sm:min-h-0 pb-2 text-xs sm:text-sm font-semibold inline-flex items-center gap-2 whitespace-nowrap shrink-0 transition-colors ${
            activeSubTab === 'tires'
              ? 'text-[#1A1D1A] dark:text-[#F2EFE9]'
              : 'text-[#555B55] dark:text-[#9FA6A0] hover:text-[#1A1D1A] dark:hover:text-[#F2EFE9]'
          }`}
        >
          <CircleDot
            className={`w-4 h-4 shrink-0 ${
              activeSubTab === 'tires' ? 'text-[#C96F43]' : 'text-[#87968D]'
            }`}
          />
          <span>Tires &amp; Seasonal Swaps</span>
          <span className="text-[11px] font-mono tabular-nums text-[#555B55] dark:text-[#9FA6A0]">
            ({vehicleTireSetsCount} {vehicleTireSetsCount === 1 ? 'set' : 'sets'})
          </span>
          {activeSubTab === 'tires' && (
            <span className="absolute inset-x-0 bottom-0 h-0.5 rounded-full bg-[#C96F43]" />
          )}
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={activeSubTab === 'issues'}
          onClick={() => onSelectSubTab('issues')}
          className={`relative min-h-[44px] sm:min-h-0 pb-2 text-xs sm:text-sm font-semibold inline-flex items-center gap-2 whitespace-nowrap shrink-0 transition-colors ${
            activeSubTab === 'issues'
              ? 'text-[#1A1D1A] dark:text-[#F2EFE9]'
              : 'text-[#555B55] dark:text-[#9FA6A0] hover:text-[#1A1D1A] dark:hover:text-[#F2EFE9]'
          }`}
        >
          <AlertOctagon
            className={`w-4 h-4 shrink-0 ${
              activeSubTab === 'issues' ? 'text-[#C96F43]' : 'text-[#87968D]'
            }`}
          />
          <span>Issues &amp; Snags</span>
          {openIssuesCount > 0 && (
            <span className="text-[11px] font-mono tabular-nums text-[#C96F43]">
              ({openIssuesCount} open)
            </span>
          )}
          {activeSubTab === 'issues' && (
            <span className="absolute inset-x-0 bottom-0 h-0.5 rounded-full bg-[#C96F43]" />
          )}
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={activeSubTab === 'specs'}
          onClick={() => onSelectSubTab('specs')}
          className={`relative min-h-[44px] sm:min-h-0 pb-2 text-xs sm:text-sm font-semibold inline-flex items-center gap-2 whitespace-nowrap shrink-0 transition-colors ${
            activeSubTab === 'specs'
              ? 'text-[#1A1D1A] dark:text-[#F2EFE9]'
              : 'text-[#555B55] dark:text-[#9FA6A0] hover:text-[#1A1D1A] dark:hover:text-[#F2EFE9]'
          }`}
        >
          <Wrench
            className={`w-4 h-4 shrink-0 ${
              activeSubTab === 'specs' ? 'text-[#C96F43]' : 'text-[#87968D]'
            }`}
          />
          <span>Specs &amp; Notes</span>
          {specsCount > 0 && (
            <span className="text-[11px] font-mono tabular-nums text-[#555B55] dark:text-[#9FA6A0]">
              ({specsCount})
            </span>
          )}
          {activeSubTab === 'specs' && (
            <span className="absolute inset-x-0 bottom-0 h-0.5 rounded-full bg-[#C96F43]" />
          )}
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={activeSubTab === 'checklists'}
          onClick={() => onSelectSubTab('checklists')}
          className={`relative min-h-[44px] sm:min-h-0 pb-2 text-xs sm:text-sm font-semibold inline-flex items-center gap-2 whitespace-nowrap shrink-0 transition-colors ${
            activeSubTab === 'checklists'
              ? 'text-[#1A1D1A] dark:text-[#F2EFE9]'
              : 'text-[#555B55] dark:text-[#9FA6A0] hover:text-[#1A1D1A] dark:hover:text-[#F2EFE9]'
          }`}
        >
          <ListChecks
            className={`w-4 h-4 shrink-0 ${
              activeSubTab === 'checklists' ? 'text-[#C96F43]' : 'text-[#87968D]'
            }`}
          />
          <span>Checklists</span>
          {checklistsDueCount > 0 && (
            <span className="text-[11px] font-mono tabular-nums text-[#C96F43]">
              ({checklistsDueCount} due)
            </span>
          )}
          {activeSubTab === 'checklists' && (
            <span className="absolute inset-x-0 bottom-0 h-0.5 rounded-full bg-[#C96F43]" />
          )}
        </button>
      </div>
    </section>
  );
};

interface ActiveWarrantyRow {
  expense: Expense;
  daysLeft: number | null;
}

interface VehicleDossierSectionsProps {
  selectedVehicle: Vehicle;
  latestOdometer: number;
  activeWarranties: ActiveWarrantyRow[];
  vehicleTireSets: TireSet[];
  tireEvents: TireEvent[];
  expenses?: Expense[];
  trailerTireContext?: import('../../utils/calculations').TrailerTireMileageContext;
  vehicleAccessories: Expense[];
  accessoriesTotal: number;
  vehicleConsumables: Expense[];
  consumablesTotal: number;
  vehicleMaintenanceHistory: Expense[];
  onOpenTiresTab: () => void;
  onEditExpense?: (expense: Expense) => void;
  onQuickLogExpense?: (opts: {
    vehicleId: string;
    type: ExpenseType;
    subCategory: string;
  }) => void;
}

export const VehicleDossierSections: React.FC<VehicleDossierSectionsProps> = ({
  selectedVehicle,
  latestOdometer,
  activeWarranties,
  vehicleTireSets,
  tireEvents,
  expenses = [],
  trailerTireContext,
  vehicleAccessories,
  accessoriesTotal,
  vehicleConsumables,
  consumablesTotal,
  vehicleMaintenanceHistory,
  onOpenTiresTab,
  onEditExpense,
  onQuickLogExpense,
}) => {
  return (
    <>
      {/* Secondary Report Split: Active Warranties & Seasonal Tire Status */}
      <section className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <div className="rounded-xl bg-[#F7F5F0] dark:bg-[#242825] border border-[#D4CEC2] dark:border-[#343A35] p-4 sm:p-5 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-semibold text-[#1A1D1A] dark:text-[#F2EFE9]">
                Parts &amp; Service Warranties
              </h2>
              <p className="text-xs text-[#555B55] dark:text-[#9FA6A0] mt-0.5">
                Tracked warranty expiration dates from logged maintenance records
              </p>
            </div>
            <ShieldCheck className="w-4 h-4 text-[#87968D] shrink-0" />
          </div>

          {activeWarranties.length === 0 ? (
            <p className="text-xs text-[#555B55] dark:text-[#9FA6A0] py-4 border-t border-[#D4CEC2]/60 dark:border-[#343A35]/60">
              No warranty expiration dates recorded for this vehicle yet.
            </p>
          ) : (
            <div className="divide-y divide-[#D4CEC2]/70 dark:divide-[#343A35]/70 border-t border-[#D4CEC2]/70 dark:border-[#343A35]/70">
              {activeWarranties.map(({ expense, daysLeft }) => {
                const expired = daysLeft !== null && daysLeft < 0;
                const soon = daysLeft !== null && daysLeft >= 0 && daysLeft <= 30;
                return (
                  <div
                    key={expense.id}
                    className="py-3 flex items-start justify-between gap-3 text-xs"
                  >
                    <div className="min-w-0">
                      <p className="font-semibold text-[#1A1D1A] dark:text-[#F2EFE9] truncate">
                        {expense.subCategory || 'Maintenance'} · {expense.vendor || 'Service Shop'}
                      </p>
                      <p className="text-[11px] text-[#555B55] dark:text-[#9FA6A0] mt-0.5 line-clamp-1">
                        Performed {expense.date} at {formatNumber(expense.odometer)} km
                        {expense.notes ? ` · ${expense.notes}` : ''}
                      </p>
                    </div>
                    <div className="text-right font-mono tabular-nums shrink-0">
                      <span
                        className={`block font-semibold ${
                          expired
                            ? 'text-[#B8432E] dark:text-[#F07E68]'
                            : soon
                            ? 'text-[#C96F43]'
                            : 'text-[#4E5E55] dark:text-[#B5C4BB]'
                        }`}
                      >
                        {expired ? 'Expired' : soon ? `${daysLeft}d left` : 'Active'}
                      </span>
                      <span className="text-[11px] text-[#555B55] dark:text-[#9FA6A0]">
                        Until {expense.warrantyExpires}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Seasonal Tire Sets Summary */}
        <div className="rounded-xl bg-[#F7F5F0] dark:bg-[#242825] border border-[#D4CEC2] dark:border-[#343A35] p-4 sm:p-5 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-semibold text-[#1A1D1A] dark:text-[#F2EFE9]">
                Tire Sets &amp; Wear Summary
              </h2>
              <p className="text-xs text-[#555B55] dark:text-[#9FA6A0] mt-0.5">
                Mounted &amp; stored seasonal sets with lifetime km and tread depth
              </p>
            </div>
            <button
              type="button"
              onClick={onOpenTiresTab}
              className="print:hidden min-h-[44px] sm:min-h-0 px-1 text-xs font-semibold text-[#C96F43] hover:underline whitespace-nowrap shrink-0"
            >
              Open Tires &amp; Swaps
            </button>
          </div>

          {vehicleTireSets.length === 0 ? (
            <p className="text-xs text-[#555B55] dark:text-[#9FA6A0] py-4 border-t border-[#D4CEC2]/60 dark:border-[#343A35]/60">
              No tire sets registered for this vehicle yet.
            </p>
          ) : (
            <div className="divide-y divide-[#D4CEC2]/70 dark:divide-[#343A35]/70 border-t border-[#D4CEC2]/70 dark:border-[#343A35]/70">
              {vehicleTireSets.map((set) => {
                const stats = calculateTireSetStats(
                  set,
                  tireEvents,
                  latestOdometer,
                  expenses,
                  [],
                  trailerTireContext
                );
                return (
                  <div
                    key={set.id}
                    className="py-3 flex items-start justify-between gap-3 text-xs"
                  >
                    <div className="min-w-0">
                      <p className="font-semibold text-[#1A1D1A] dark:text-[#F2EFE9] truncate">
                        {set.name}
                      </p>
                      <p className="text-[11px] text-[#555B55] dark:text-[#9FA6A0] mt-0.5 font-mono tabular-nums">
                        {TIRE_SEASON_META[set.season].label}
                        {set.size ? ` · ${set.size}` : ''}
                        {stats.latestTreadAvgMm !== null
                          ? ` · Avg tread ${stats.latestTreadAvgMm.toFixed(1)} mm`
                          : ''}
                      </p>
                    </div>
                    <div className="text-right font-mono tabular-nums shrink-0">
                      <span
                        className={`block font-semibold ${
                          set.status === 'mounted'
                            ? 'text-[#C96F43]'
                            : 'text-[#555B55] dark:text-[#9FA6A0]'
                        }`}
                      >
                        {set.status === 'mounted'
                          ? 'Mounted'
                          : set.status === 'stored'
                          ? 'Stored'
                          : 'Retired'}
                      </span>
                      <span className="text-[11px] text-[#555B55] dark:text-[#9FA6A0]">
                        {formatNumber(stats.totalKm)} km total
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </section>

      {/* Accessories, Upgrades & Consumables Split Section */}
      <section className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        {/* Accessories & Upgrades */}
        <div className="rounded-xl bg-[#F7F5F0] dark:bg-[#242825] border border-[#D4CEC2] dark:border-[#343A35] p-4 sm:p-5 space-y-3">
          <div className="flex items-start justify-between gap-2">
            <div>
              <h2 className="text-base font-semibold text-[#1A1D1A] dark:text-[#F2EFE9] inline-flex items-center gap-2">
                <Package className="w-4 h-4 text-[#87968D] shrink-0" />
                Accessories &amp; Upgrades
              </h2>
              <p className="text-xs text-[#555B55] dark:text-[#9FA6A0] mt-0.5 font-mono tabular-nums">
                {vehicleAccessories.length}{' '}
                {vehicleAccessories.length === 1 ? 'item' : 'items'} ·{' '}
                {formatCurrency(accessoriesTotal)} invested
              </p>
            </div>
            {onQuickLogExpense && (
              <button
                type="button"
                onClick={() =>
                  onQuickLogExpense({
                    vehicleId: selectedVehicle.id,
                    type: 'operating',
                    subCategory: 'Accessories/Upgrades',
                  })
                }
                className="print:hidden min-h-[44px] sm:min-h-[32px] px-2.5 py-1 rounded-md bg-[#C96F43]/15 hover:bg-[#C96F43]/25 text-[#C96F43] text-xs font-semibold inline-flex items-center gap-1 whitespace-nowrap shrink-0"
              >
                <Plus className="w-3.5 h-3.5" />
                Log Accessory
              </button>
            )}
          </div>

          {vehicleAccessories.length === 0 ? (
            <p className="text-xs text-[#555B55] dark:text-[#9FA6A0] py-4 border-t border-[#D4CEC2]/60 dark:border-[#343A35]/60">
              No accessories logged yet. Track floor mats, truck canopies, running boards, tonneau
              covers, racks, and hitches here.
            </p>
          ) : (
            <div className="divide-y divide-[#D4CEC2]/70 dark:divide-[#343A35]/70 border-t border-[#D4CEC2]/70 dark:border-[#343A35]/70">
              {vehicleAccessories.map((exp) => (
                <div
                  key={exp.id}
                  onClick={() => onEditExpense?.(exp)}
                  className={`py-3 flex items-start justify-between gap-3 text-xs ${
                    onEditExpense
                      ? 'cursor-pointer hover:bg-[#EBE7DF]/50 dark:hover:bg-[#1E211F]/60 -mx-2 px-2 rounded-md'
                      : ''
                  }`}
                >
                  <div className="min-w-0">
                    <p className="font-semibold text-[#1A1D1A] dark:text-[#F2EFE9]">
                      {exp.notes || 'Accessory / Upgrade'}
                    </p>
                    <p className="text-[11px] text-[#555B55] dark:text-[#9FA6A0] mt-0.5 font-mono tabular-nums">
                      {exp.date}
                      {exp.odometer > 0 ? ` · ${formatNumber(exp.odometer)} km` : ''}
                      {exp.brand ? ` · ${exp.brand}` : ''}
                      {exp.vendor ? ` · ${exp.vendor}` : ''}
                    </p>
                  </div>
                  <span className="font-mono font-semibold tabular-nums text-[#1A1D1A] dark:text-[#F2EFE9] shrink-0">
                    {formatCurrency(exp.totalCost, exp.currency || 'CAD')}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Consumables */}
        <div className="rounded-xl bg-[#F7F5F0] dark:bg-[#242825] border border-[#D4CEC2] dark:border-[#343A35] p-4 sm:p-5 space-y-3">
          <div className="flex items-start justify-between gap-2">
            <div>
              <h2 className="text-base font-semibold text-[#1A1D1A] dark:text-[#F2EFE9] inline-flex items-center gap-2">
                <Droplets className="w-4 h-4 text-[#87968D] shrink-0" />
                Consumables Log
              </h2>
              <p className="text-xs text-[#555B55] dark:text-[#9FA6A0] mt-0.5 font-mono tabular-nums">
                {vehicleConsumables.length}{' '}
                {vehicleConsumables.length === 1 ? 'entry' : 'entries'} ·{' '}
                {formatCurrency(consumablesTotal)} spent
              </p>
            </div>
            {onQuickLogExpense && (
              <button
                type="button"
                onClick={() =>
                  onQuickLogExpense({
                    vehicleId: selectedVehicle.id,
                    type: 'maintenance',
                    subCategory: 'Consumables',
                  })
                }
                className="print:hidden min-h-[44px] sm:min-h-[32px] px-2.5 py-1 rounded-md bg-[#C96F43]/15 hover:bg-[#C96F43]/25 text-[#C96F43] text-xs font-semibold inline-flex items-center gap-1 whitespace-nowrap shrink-0"
              >
                <Plus className="w-3.5 h-3.5" />
                Log Consumable
              </button>
            )}
          </div>

          {vehicleConsumables.length === 0 ? (
            <p className="text-xs text-[#555B55] dark:text-[#9FA6A0] py-4 border-t border-[#D4CEC2]/60 dark:border-[#343A35]/60">
              No consumables logged yet. Track wiper blades, washer fluid, bulbs, air filters, and
              fob batteries with optional replacement reminders.
            </p>
          ) : (
            <div className="divide-y divide-[#D4CEC2]/70 dark:divide-[#343A35]/70 border-t border-[#D4CEC2]/70 dark:border-[#343A35]/70">
              {vehicleConsumables.map((exp) => (
                <div
                  key={exp.id}
                  onClick={() => onEditExpense?.(exp)}
                  className={`py-3 flex items-start justify-between gap-3 text-xs ${
                    onEditExpense
                      ? 'cursor-pointer hover:bg-[#EBE7DF]/50 dark:hover:bg-[#1E211F]/60 -mx-2 px-2 rounded-md'
                      : ''
                  }`}
                >
                  <div className="min-w-0">
                    <p className="font-semibold text-[#1A1D1A] dark:text-[#F2EFE9]">
                      {exp.notes || 'Consumable'}
                    </p>
                    <p className="text-[11px] text-[#555B55] dark:text-[#9FA6A0] mt-0.5 font-mono tabular-nums">
                      {exp.date}
                      {exp.odometer > 0 ? ` · ${formatNumber(exp.odometer)} km` : ''}
                      {exp.vendor ? ` · ${exp.vendor}` : ''}
                      {exp.nextDueDate ? ` · Next ${exp.nextDueDate}` : ''}
                    </p>
                  </div>
                  <span className="font-mono font-semibold tabular-nums text-[#1A1D1A] dark:text-[#F2EFE9] shrink-0">
                    {formatCurrency(exp.totalCost, exp.currency || 'CAD')}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      </section>

      {/* Complete Chronological Maintenance History Dossier */}
      <section
        aria-label="Vehicle maintenance service history"
        className="min-w-0 max-w-full rounded-xl bg-[#F7F5F0] dark:bg-[#242825] border border-[#D4CEC2] dark:border-[#343A35] p-4 sm:p-5 space-y-3"
      >
        <div className="flex items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-semibold text-[#1A1D1A] dark:text-[#F2EFE9]">
              Service &amp; Maintenance History
            </h2>
            <p className="text-xs text-[#555B55] dark:text-[#9FA6A0] mt-0.5">
              {vehicleMaintenanceHistory.length}{' '}
              {vehicleMaintenanceHistory.length === 1 ? 'record' : 'records'} ·{' '}
              {formatCurrency(vehicleMaintenanceHistory.reduce((sum, e) => sum + e.totalCost, 0))}{' '}
              total maintenance spend
            </p>
          </div>
          <Gauge className="w-4 h-4 text-[#87968D] shrink-0" />
        </div>

        {vehicleMaintenanceHistory.length === 0 ? (
          <p className="text-xs text-[#555B55] dark:text-[#9FA6A0] py-4 border-t border-[#D4CEC2]/60 dark:border-[#343A35]/60">
            No maintenance records logged for this vehicle yet.
          </p>
        ) : (
          <div className="overflow-x-auto max-w-full">
            <table className="w-full text-left border-collapse text-xs sm:text-sm">
              <thead>
                <tr className="border-b border-[#D4CEC2] dark:border-[#343A35] text-xs font-medium text-[#555B55] dark:text-[#9FA6A0]">
                  <th className="py-2.5 pr-3 whitespace-nowrap">Date</th>
                  <th className="py-2.5 px-3 text-right whitespace-nowrap">Odometer</th>
                  <th className="py-2.5 px-3 whitespace-nowrap">Category</th>
                  <th className="py-2.5 px-3 whitespace-nowrap">Vendor</th>
                  <th className="py-2.5 px-3">Notes &amp; Intervals</th>
                  <th className="py-2.5 pl-3 text-right whitespace-nowrap">Cost</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#D4CEC2]/70 dark:divide-[#343A35]/70">
                {vehicleMaintenanceHistory.map((exp) => (
                  <tr
                    key={exp.id}
                    onClick={() => onEditExpense?.(exp)}
                    className={`${
                      onEditExpense
                        ? 'cursor-pointer hover:bg-[#EBE7DF]/50 dark:hover:bg-[#1E211F]/60'
                        : ''
                    } transition-colors`}
                  >
                    <td className="py-3 pr-3 font-mono tabular-nums text-xs text-[#1A1D1A] dark:text-[#F2EFE9] whitespace-nowrap align-top">
                      {exp.date}
                    </td>
                    <td className="py-3 px-3 text-right font-mono tabular-nums text-xs text-[#555B55] dark:text-[#9FA6A0] whitespace-nowrap align-top">
                      {formatNumber(exp.odometer)} km
                    </td>
                    <td className="py-3 px-3 text-xs font-medium text-[#1A1D1A] dark:text-[#F2EFE9] whitespace-nowrap align-top">
                      {exp.subCategory || 'Maintenance'}
                    </td>
                    <td className="py-3 px-3 text-xs text-[#555B55] dark:text-[#9FA6A0] whitespace-nowrap align-top">
                      {exp.vendor || '—'}
                    </td>
                    <td className="py-3 px-3 text-xs text-[#555B55] dark:text-[#9FA6A0] align-top">
                      <span className="text-[#1A1D1A] dark:text-[#F2EFE9]">
                        {exp.notes || '—'}
                      </span>
                      {(exp.nextDueOdometer || exp.nextDueDate || exp.warrantyExpires) && (
                        <span className="block font-mono tabular-nums text-[11px] text-[#555B55] dark:text-[#9FA6A0] mt-0.5">
                          {[
                            exp.nextDueOdometer
                              ? `Next at ${formatNumber(exp.nextDueOdometer)} km`
                              : null,
                            exp.nextDueDate ? `Next ${exp.nextDueDate}` : null,
                            exp.warrantyExpires ? `Warranty until ${exp.warrantyExpires}` : null,
                          ]
                            .filter(Boolean)
                            .join(' · ')}
                        </span>
                      )}
                    </td>
                    <td className="py-3 pl-3 text-right font-mono font-semibold tabular-nums text-xs text-[#1A1D1A] dark:text-[#F2EFE9] whitespace-nowrap align-top">
                      {formatCurrency(exp.totalCost, exp.currency || 'CAD')}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </>
  );
};
