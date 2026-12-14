import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ClipboardCheck } from 'lucide-react';
import { useFleet } from '../context/FleetContext';
import { useRecords } from '../context/RecordsContext';
import { useSync } from '../context/SyncContext';
import { MANUFACTURER_MAINTENANCE_PRESETS } from '../data/maintenancePresets';
import {
  calculateKpis,
  calculateTireSetStats,
  calculateTrailerMileage,
  calculateVehicleMaintenancePlanStatuses,
  estimateVehicleKmPerDay,
  exportVehicleReportToCsv,
  getEffectiveAssetOdometer,
  getVehicleInsuranceExpiry,
  loadExcludedMaintenanceMatches,
  saveExcludedMaintenanceMatches,
  triggerFileDownload,
} from '../utils/calculations';
import { ViewLoadingSkeleton } from './ViewLoadingSkeleton';
import { calculateChecklistDueItems } from '../data/checklists';
import { countPopulatedSpecs } from '../data/vehicleSpecs';
import {
  isUnresolvedIssueStatus,
  type DashboardFilters,
  type Expense,
  type VehicleIssue,
  type VehicleReportTab,
} from '../types';
import { ReportExportPanel, VehicleDossierSections } from '../features/reports/ReportExportPanel';
import { ServiceDossierModal } from '../features/reports/ServiceDossierModal';
import { VehicleCostSummaryCards } from '../features/reports/VehicleCostSummaryCards';
import { FuelEfficiencyBreakdown } from '../features/reports/FuelEfficiencyBreakdown';
import { MaintenanceScheduleTable } from '../features/reports/MaintenanceScheduleTable';
import { WearItemsSection } from '../features/reports/WearItemsSection';
import type { QuickAddDefaults } from './QuickAddDrawer';

const ChecklistsView = React.lazy(() =>
  import('./ChecklistsView').then((m) => ({ default: m.ChecklistsView }))
);
const IssuesView = React.lazy(() =>
  import('./IssuesView').then((m) => ({ default: m.IssuesView }))
);
const TiresView = React.lazy(() =>
  import('./TiresView').then((m) => ({ default: m.TiresView }))
);
const VehicleSpecsPanel = React.lazy(() =>
  import('./VehicleSpecsPanel').then((m) => ({ default: m.VehicleSpecsPanel }))
);

interface VehicleReportViewProps {
  initialVehicleId?: string | null;
  initialTab?: VehicleReportTab;
  navigationSeq?: number;
  onEditExpense?: (expense: Expense) => void;
  onOpenTrip?: (tripId: string) => void;
  onQuickLogExpense?: (opts: QuickAddDefaults) => void;
  onLogRepairForIssue?: (issue: VehicleIssue) => void;
}

const getTodayIso = () => new Date().toISOString().slice(0, 10);

export const VehicleReportView: React.FC<VehicleReportViewProps> = ({
  initialVehicleId,
  initialTab = 'overview',
  navigationSeq = 0,
  onEditExpense,
  onOpenTrip,
  onQuickLogExpense,
  onLogRepairForIssue,
}) => {
  const { vehicles, motorizedVehicles, trailers, activeVehicleId, editVehicle } = useFleet();
  const {
    expenses,
    trips,
    tireSets,
    tireEvents,
    maintenancePlans,
    vehicleIssues,
    checklistTemplates,
    checklistRuns,
    wearItems,
    addExpense,
    editExpense,
    addMaintenancePlanItem,
    editMaintenancePlanItem,
    removeMaintenancePlanItem,
    applyMaintenancePreset,
    addWearItem,
    editWearItem,
    removeWearItem,
    appendWearReading,
    resetWearItemToNew,
  } = useRecords();
  const { dataLoading, driverDisplayName } = useSync();

  const [activeSubTab, setActiveSubTab] = useState<VehicleReportTab>(initialTab);
  const [presetModalOpen, setPresetModalOpen] = useState(false);
  const [dossierModalOpen, setDossierModalOpen] = useState(false);
  const [addItemRequestSeq, setAddItemRequestSeq] = useState(0);
  const [excludedFallbackByPlanId, setExcludedFallbackByPlanId] = useState<Record<string, string[]>>(
    () => loadExcludedMaintenanceMatches()
  );

  const [navOverrideVehicleId, setNavOverrideVehicleId] = useState<string | null>(
    initialVehicleId || null
  );
  const prevActiveVehicleIdRef = useRef(activeVehicleId);
  const prevNavSeqRef = useRef(navigationSeq);

  const todayIso = getTodayIso();

  useEffect(() => {
    setActiveSubTab(initialTab);
    if (navigationSeq !== prevNavSeqRef.current) {
      prevNavSeqRef.current = navigationSeq;
      if (initialVehicleId) {
        setNavOverrideVehicleId(initialVehicleId);
      }
    }
  }, [initialTab, initialVehicleId, navigationSeq]);

  useEffect(() => {
    if (prevActiveVehicleIdRef.current !== activeVehicleId) {
      prevActiveVehicleIdRef.current = activeVehicleId;
      setNavOverrideVehicleId(null);
    }
  }, [activeVehicleId]);

  const effectiveVehicleId =
    (navOverrideVehicleId && vehicles.some((v) => v.id === navOverrideVehicleId)
      ? navOverrideVehicleId
      : activeVehicleId && vehicles.some((v) => v.id === activeVehicleId)
      ? activeVehicleId
      : initialVehicleId && vehicles.some((v) => v.id === initialVehicleId)
      ? initialVehicleId
      : vehicles[0]?.id) || '';

  const selectedVehicle = useMemo(
    () => vehicles.find((v) => v.id === effectiveVehicleId) || vehicles[0] || null,
    [vehicles, effectiveVehicleId]
  );

  const isSelectedTrailer = selectedVehicle?.vehicleType === 'trailer';

  const selectedVehicleOpenIssuesCount = useMemo(() => {
    if (!selectedVehicle) return 0;
    return vehicleIssues.filter(
      (i) => i.vehicleId === selectedVehicle.id && isUnresolvedIssueStatus(i.status)
    ).length;
  }, [vehicleIssues, selectedVehicle]);

  const selectedVehicleSpecsCount = useMemo(
    () => (selectedVehicle ? countPopulatedSpecs(selectedVehicle.specsJson) : 0),
    [selectedVehicle]
  );

  const selectedVehicleChecklistsDueCount = useMemo(() => {
    if (!selectedVehicle) return 0;
    return calculateChecklistDueItems(
      checklistTemplates,
      checklistRuns,
      [selectedVehicle],
      expenses,
      tireEvents,
      todayIso,
      trips,
      vehicles
    ).filter(
      (item) =>
        Boolean(item.activeRun) || item.dueState === 'overdue' || item.dueState === 'due_soon'
    ).length;
  }, [
    selectedVehicle,
    checklistTemplates,
    checklistRuns,
    expenses,
    tireEvents,
    todayIso,
    trips,
    vehicles,
  ]);

  const latestOdometer = useMemo(() => {
    if (!selectedVehicle) return 0;
    return getEffectiveAssetOdometer(
      selectedVehicle,
      trips,
      expenses,
      motorizedVehicles,
      tireEvents
    );
  }, [selectedVehicle, trips, expenses, motorizedVehicles, tireEvents]);

  const kmPerDay = useMemo(() => {
    if (!selectedVehicle || isSelectedTrailer) return null;
    return estimateVehicleKmPerDay(selectedVehicle, expenses, tireEvents);
  }, [selectedVehicle, isSelectedTrailer, expenses, tireEvents]);

  const vehiclePlanItems = useMemo(() => {
    if (!selectedVehicle) return [];
    return maintenancePlans.filter((p) => p.vehicleId === selectedVehicle.id);
  }, [maintenancePlans, selectedVehicle]);

  const planStatuses = useMemo(() => {
    if (!selectedVehicle) return [];
    return calculateVehicleMaintenancePlanStatuses(
      selectedVehicle,
      vehiclePlanItems,
      expenses,
      tireEvents,
      todayIso,
      excludedFallbackByPlanId,
      { trips, vehicles, effectiveOdometer: latestOdometer }
    );
  }, [
    selectedVehicle,
    vehiclePlanItems,
    expenses,
    tireEvents,
    todayIso,
    excludedFallbackByPlanId,
    trips,
    vehicles,
    latestOdometer,
  ]);

  const handleUnlinkMaintenanceTransaction = async (
    planItemId: string,
    expense: Expense,
    matchKind: 'explicit' | 'fallback'
  ) => {
    if (
      matchKind === 'explicit' &&
      Array.isArray(expense.maintenancePlanIds) &&
      expense.maintenancePlanIds.includes(planItemId)
    ) {
      const remaining = expense.maintenancePlanIds.filter((id) => id !== planItemId);
      await editExpense(expense.id, {
        ...expense,
        maintenancePlanIds: remaining,
      });
    }
    // Always exclude this expense from keyword fallback on this plan item so unlinking sticks cleanly
    setExcludedFallbackByPlanId((prev) => {
      const existing = prev[planItemId] || [];
      if (existing.includes(expense.id)) return prev;
      const next = { ...prev, [planItemId]: [...existing, expense.id] };
      saveExcludedMaintenanceMatches(next);
      return next;
    });
  };

  const enabledPlanStatuses = useMemo(
    () => planStatuses.filter((s) => s.item.isEnabled !== false),
    [planStatuses]
  );

  const summaryCounts = useMemo(() => {
    let overdue = 0;
    let dueSoon = 0;
    let ok = 0;
    for (const s of enabledPlanStatuses) {
      if (s.status === 'overdue') overdue += 1;
      else if (s.status === 'due_soon') dueSoon += 1;
      else ok += 1;
    }
    return { overdue, dueSoon, ok, total: enabledPlanStatuses.length };
  }, [enabledPlanStatuses]);

  const nextOilChange = useMemo(() => {
    return (
      enabledPlanStatuses.find(
        (s) =>
          s.item.subCategory.toLowerCase() === 'oil change' ||
          s.item.title.toLowerCase().includes('oil')
      ) || null
    );
  }, [enabledPlanStatuses]);

  const vehicleTireSets = useMemo(() => {
    if (!selectedVehicle) return [];
    return tireSets.filter((t) => t.vehicleId === selectedVehicle.id);
  }, [tireSets, selectedVehicle]);

  const trailerTireContext = useMemo(
    () =>
      isSelectedTrailer && selectedVehicle
        ? { trailer: selectedVehicle, trips, vehicles: motorizedVehicles }
        : undefined,
    [isSelectedTrailer, selectedVehicle, trips, motorizedVehicles]
  );

  const mountedTireSummary = useMemo(() => {
    const mounted = vehicleTireSets.find((t) => t.status === 'mounted') || null;
    if (!mounted) return null;
    return {
      set: mounted,
      stats: calculateTireSetStats(
        mounted,
        tireEvents,
        latestOdometer,
        expenses,
        maintenancePlans,
        trailerTireContext
      ),
    };
  }, [vehicleTireSets, tireEvents, latestOdometer, expenses, maintenancePlans, trailerTireContext]);

  const nextTireRotationPlan = useMemo(() => {
    return (
      enabledPlanStatuses.find(
        (s) =>
          s.item.subCategory.toLowerCase() === 'tires' ||
          s.item.title.toLowerCase().includes('rotat')
      ) || null
    );
  }, [enabledPlanStatuses]);

  const trailerReportRows = useMemo(
    () =>
      trailers.map((tr) => ({
        trailer: tr,
        summary: calculateTrailerMileage(tr.id, trips, expenses, motorizedVehicles, tr),
      })),
    [trailers, trips, expenses, motorizedVehicles]
  );

  const selectedTrailerSummary = useMemo(() => {
    if (!selectedVehicle || !isSelectedTrailer) return null;
    return (
      trailerReportRows.find((row) => row.trailer.id === selectedVehicle.id)?.summary ||
      calculateTrailerMileage(selectedVehicle.id, trips, expenses, motorizedVehicles, selectedVehicle)
    );
  }, [selectedVehicle, isSelectedTrailer, trailerReportRows, trips, expenses, motorizedVehicles]);

  const visibleTrailerReportRows = useMemo(() => {
    if (!isSelectedTrailer || !selectedVehicle) return trailerReportRows;
    return trailerReportRows.filter((row) => row.trailer.id === selectedVehicle.id);
  }, [isSelectedTrailer, selectedVehicle, trailerReportRows]);

  const vehicleAllExpenses = useMemo(() => {
    if (!selectedVehicle) return [];
    return expenses.filter((e) => e.vehicleId === selectedVehicle.id);
  }, [expenses, selectedVehicle]);

  const vehicleMaintenanceHistory = useMemo(
    () =>
      vehicleAllExpenses
        .filter((e) => e.type === 'maintenance')
        .sort((a, b) => b.date.localeCompare(a.date) || b.odometer - a.odometer),
    [vehicleAllExpenses]
  );

  const vehicleAccessories = useMemo(
    () =>
      vehicleAllExpenses
        .filter((e) => e.type === 'operating' && e.subCategory === 'Accessories/Upgrades')
        .sort((a, b) => b.date.localeCompare(a.date) || b.odometer - a.odometer),
    [vehicleAllExpenses]
  );

  const vehicleConsumables = useMemo(
    () =>
      vehicleMaintenanceHistory.filter(
        (e) => (e.subCategory || '').toLowerCase() === 'consumables'
      ),
    [vehicleMaintenanceHistory]
  );

  const accessoriesTotal = useMemo(
    () => vehicleAccessories.reduce((sum, e) => sum + e.totalCost, 0),
    [vehicleAccessories]
  );

  const consumablesTotal = useMemo(
    () => vehicleConsumables.reduce((sum, e) => sum + e.totalCost, 0),
    [vehicleConsumables]
  );

  const activeWarranties = useMemo(() => {
    return vehicleMaintenanceHistory
      .filter((e) => Boolean(e.warrantyExpires))
      .map((e) => {
        const expMs = Date.parse(`${e.warrantyExpires}T00:00:00Z`);
        const todayMs = Date.parse(`${todayIso}T00:00:00Z`);
        const daysLeft =
          !Number.isNaN(expMs) && !Number.isNaN(todayMs)
            ? Math.round((expMs - todayMs) / 86_400_000)
            : null;
        return { expense: e, daysLeft };
      })
      .sort((a, b) => (a.daysLeft ?? 99999) - (b.daysLeft ?? 99999));
  }, [vehicleMaintenanceHistory, todayIso]);

  const lifetimeKpis = useMemo(() => {
    if (!selectedVehicle) return null;
    const allTimeFilters: DashboardFilters = {
      vehicleScope: selectedVehicle.id,
      dateRange: 'all',
      specificYear: new Date().getFullYear(),
      categories: { fuel: true, maintenance: true, insurance: true, operating: true },
      amortizeCoverage: false,
    };
    return calculateKpis(vehicleAllExpenses, expenses, vehicles, allTimeFilters);
  }, [selectedVehicle, vehicleAllExpenses, expenses, vehicles]);

  const activePresetId = useMemo(() => {
    const presetIds = new Set(vehiclePlanItems.map((p) => p.presetId).filter(Boolean));
    if (presetIds.size === 1) {
      return Array.from(presetIds)[0] || null;
    }
    return null;
  }, [vehiclePlanItems]);

  const activePresetLabel = useMemo(() => {
    if (!activePresetId) return null;
    return MANUFACTURER_MAINTENANCE_PRESETS.find((p) => p.id === activePresetId)?.name || null;
  }, [activePresetId]);

  const handleExportReportCsv = () => {
    if (!selectedVehicle || !lifetimeKpis) return;
    const csv = exportVehicleReportToCsv(
      selectedVehicle,
      latestOdometer,
      lifetimeKpis,
      planStatuses,
      vehicleMaintenanceHistory,
      tireSets,
      tireEvents,
      vehicleAccessories
    );
    const slug = selectedVehicle.name.toLowerCase().replace(/[^a-z0-9]+/g, '-');
    triggerFileDownload(
      csv,
      `rigstats-vehicle-report-${slug}-${todayIso}.csv`,
      'text/csv;charset=utf-8'
    );
  };

  const handlePrintReport = () => {
    window.print();
  };

  if (dataLoading) {
    return (
      <div className="space-y-5 animate-pulse">
        <div className="h-14 rounded-xl bg-[#E3DED4] dark:bg-[#242825]" />
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
          {Array.from({ length: 4 }).map((_, i) => (
            <div key={i} className="h-28 rounded-xl bg-[#E3DED4] dark:bg-[#242825]" />
          ))}
        </div>
        <div className="h-96 rounded-xl bg-[#E3DED4] dark:bg-[#242825]" />
      </div>
    );
  }

  if (!selectedVehicle) {
    return (
      <section className="rounded-xl bg-[#F7F5F0] dark:bg-[#242825] border border-[#D4CEC2] dark:border-[#343A35] p-8 text-center space-y-2">
        <ClipboardCheck className="w-8 h-8 text-[#87968D] mx-auto" />
        <h2 className="text-base font-semibold text-[#1A1D1A] dark:text-[#F2EFE9]">
          No Vehicles Configured
        </h2>
        <p className="text-xs text-[#555B55] dark:text-[#9FA6A0]">
          Add a vehicle in Settings &amp; Garage to generate a vehicle report and manufacturer
          maintenance schedule.
        </p>
      </section>
    );
  }

  const rotationDisplay = (() => {
    if (mountedTireSummary && mountedTireSummary.stats.rotationDueInKm !== null) {
      const rem = mountedTireSummary.stats.rotationDueInKm;
      return {
        kmRemaining: rem,
        dueOdo: latestOdometer + rem,
        status:
          rem <= 0 ? ('overdue' as const) : rem <= 1000 ? ('due_soon' as const) : ('ok' as const),
        subtitle: mountedTireSummary.set.name,
      };
    }
    if (nextTireRotationPlan && nextTireRotationPlan.kmRemaining !== null) {
      return {
        kmRemaining: nextTireRotationPlan.kmRemaining,
        dueOdo: nextTireRotationPlan.nextDueOdometer,
        status: nextTireRotationPlan.status,
        subtitle: nextTireRotationPlan.item.title,
      };
    }
    return null;
  })();

  return (
    <div className="space-y-6 vehicle-report-root min-w-0 max-w-full">
      <div className="dossier-print-hide-when-open space-y-6 min-w-0 max-w-full">
        <ReportExportPanel
          selectedVehicle={selectedVehicle}
          activeSubTab={activeSubTab}
          onSelectSubTab={setActiveSubTab}
          summaryCounts={summaryCounts}
          vehicleTireSetsCount={vehicleTireSets.length}
          openIssuesCount={selectedVehicleOpenIssuesCount}
          specsCount={selectedVehicleSpecsCount}
          checklistsDueCount={selectedVehicleChecklistsDueCount}
          onOpenPresetModal={() => setPresetModalOpen(true)}
          onOpenAddItemModal={() => setAddItemRequestSeq((n) => n + 1)}
          onExportCsv={handleExportReportCsv}
          onPrintReport={handlePrintReport}
          onOpenDossierModal={() => setDossierModalOpen(true)}
        />

      {activeSubTab === 'tires' ? (
        <React.Suspense fallback={<ViewLoadingSkeleton variant="section" />}>
          <TiresView
            vehicleId={selectedVehicle.id}
            embedded
            onOpenTrip={onOpenTrip}
            onEditExpense={onEditExpense}
          />
        </React.Suspense>
      ) : activeSubTab === 'issues' ? (
        <React.Suspense fallback={<ViewLoadingSkeleton variant="section" />}>
          <IssuesView
            embedded
            initialVehicleId={selectedVehicle.id}
            onLogRepairForIssue={onLogRepairForIssue}
            onViewExpense={onEditExpense}
          />
        </React.Suspense>
      ) : activeSubTab === 'specs' ? (
        <React.Suspense fallback={<ViewLoadingSkeleton variant="section" />}>
          <VehicleSpecsPanel vehicle={selectedVehicle} variant="embedded" />
        </React.Suspense>
      ) : activeSubTab === 'checklists' ? (
        <React.Suspense fallback={<ViewLoadingSkeleton variant="section" />}>
          <ChecklistsView
            embedded
            initialVehicleId={selectedVehicle.id}
            onOpenIssues={() => setActiveSubTab('issues')}
          />
        </React.Suspense>
      ) : (
        <>
          <VehicleCostSummaryCards
            selectedVehicle={selectedVehicle}
            todayIso={todayIso}
            activePresetLabel={activePresetLabel}
            kmPerDay={kmPerDay}
            latestOdometer={latestOdometer}
            nextOilChange={nextOilChange}
            rotationDisplay={rotationDisplay}
            mountedTireSummary={mountedTireSummary}
            trailerSummary={selectedTrailerSummary}
            openIssuesCount={selectedVehicleOpenIssuesCount}
            checklistsDueCount={selectedVehicleChecklistsDueCount}
            summaryCounts={summaryCounts}
            lifetimeKpis={lifetimeKpis}
            accessoriesTotal={accessoriesTotal}
            accessoriesCount={vehicleAccessories.length}
            insuranceExpiry={getVehicleInsuranceExpiry(selectedVehicle.id, expenses, todayIso)}
            onEditVehicle={editVehicle}
            onEditExpense={onEditExpense}
          />

          <MaintenanceScheduleTable
            selectedVehicle={selectedVehicle}
            todayIso={todayIso}
            latestOdometer={latestOdometer}
            driverDisplayName={driverDisplayName}
            vehiclePlanItems={vehiclePlanItems}
            planStatuses={planStatuses}
            vehicleMaintenanceHistory={vehicleMaintenanceHistory}
            excludedFallbackByPlanId={excludedFallbackByPlanId}
            summaryCounts={summaryCounts}
            activePresetId={activePresetId}
            presetModalOpen={presetModalOpen}
            onOpenPresetModal={() => setPresetModalOpen(true)}
            onClosePresetModal={() => setPresetModalOpen(false)}
            addItemRequestSeq={addItemRequestSeq}
            onAddExpense={addExpense}
            onEditExpense={onEditExpense}
            onUnlinkMaintenanceTransaction={handleUnlinkMaintenanceTransaction}
            onLogReplacement={(item) =>
              onQuickLogExpense?.({
                vehicleId: selectedVehicle.id,
                type: 'maintenance',
                subCategory: item.subCategory || 'Scheduled Service',
                defaultNotes: item.title,
                preselectedPlanIds: [item.id],
              })
            }
            onAddMaintenancePlanItem={addMaintenancePlanItem}
            onEditMaintenancePlanItem={editMaintenancePlanItem}
            onRemoveMaintenancePlanItem={removeMaintenancePlanItem}
            onApplyMaintenancePreset={applyMaintenancePreset}
          />

          <WearItemsSection
            selectedVehicle={selectedVehicle}
            latestOdometer={latestOdometer}
            trips={trips}
            expenses={expenses}
            wearItems={wearItems}
            onAddWearItem={addWearItem}
            onEditWearItem={editWearItem}
            onRemoveWearItem={removeWearItem}
            onAppendWearReading={appendWearReading}
            onResetWearItemToNew={resetWearItemToNew}
          />

          <FuelEfficiencyBreakdown
            selectedVehicle={selectedVehicle}
            vehicleAllExpenses={vehicleAllExpenses}
            trailerReportRows={visibleTrailerReportRows}
            trips={trips}
            allExpenses={expenses}
            vehicles={motorizedVehicles}
            onOpenTrip={onOpenTrip}
            onEditExpense={onEditExpense}
          />

          <VehicleDossierSections
            selectedVehicle={selectedVehicle}
            latestOdometer={latestOdometer}
            activeWarranties={activeWarranties}
            vehicleTireSets={vehicleTireSets}
            tireEvents={tireEvents}
            expenses={expenses}
            trailerTireContext={trailerTireContext}
            vehicleAccessories={vehicleAccessories}
            accessoriesTotal={accessoriesTotal}
            vehicleConsumables={vehicleConsumables}
            consumablesTotal={consumablesTotal}
            vehicleMaintenanceHistory={vehicleMaintenanceHistory}
            onOpenTiresTab={() => setActiveSubTab('tires')}
            onEditExpense={onEditExpense}
            onQuickLogExpense={onQuickLogExpense}
          />
        </>
      )}
      </div>

      {dossierModalOpen && (
        <ServiceDossierModal
          vehicle={selectedVehicle}
          latestOdometer={latestOdometer}
          trailerSummary={selectedTrailerSummary}
          vehicleExpenses={vehicleAllExpenses}
          allExpenses={expenses}
          vehicleTireSets={vehicleTireSets}
          tireEvents={tireEvents}
          trailerTireContext={trailerTireContext}
          checklistTemplates={checklistTemplates}
          checklistRuns={checklistRuns}
          vehicleIssues={vehicleIssues}
          onClose={() => setDossierModalOpen(false)}
        />
      )}
    </div>
  );
};
