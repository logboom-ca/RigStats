import React, { Suspense, lazy, useEffect, useMemo, useState } from 'react';
import {
  AlarmClock,
  AlertOctagon,
  AlertTriangle,
  Bell,
  BellOff,
  BellRing,
  CalendarRange,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  CircleDot,
  ClipboardCheck,
  Clock,
  Gauge,
  ListChecks,
  Mountain,
  Play,
  Plus,
  RotateCcw,
  ShieldCheck,
  SlidersHorizontal,
  Truck,
  Wrench,
} from 'lucide-react';
import { IsoDateInput } from './IsoDateInput';
import { getLocalDateString } from '../utils/telemetry';
import { useFleet } from '../context/FleetContext';
import { useRecords } from '../context/RecordsContext';
import { useDataLoading, useUiPreferences } from '../context/SyncContext';
import {
  clearSentNotificationHistory,
  dispatchMaintenanceAlertsIfNeeded,
  getNotificationPermission,
  isNotificationSupported,
  loadNotificationPrefs,
  NOTIF_PREFS_EVENT,
  requestNotificationPermission,
  saveNotificationPrefs,
  sendTestMaintenanceNotification,
  type MaintenanceNotificationPrefs,
  type NotificationPermissionState,
} from '../services/maintenanceNotifications';
import {
  calculateCategoryBreakdown,
  calculateCumulativeCostPerKmSeries,
  calculateFuelEconomySeries,
  calculateKpis,
  calculateMonthlyOperatingCosts,
  calculateTireSetStats,
  calculateTrailerMileage,
  calculateUpcomingMaintenanceAlerts,
  calculateVehicleMileageBreakdown,
  computeSnoozeUntilDate,
  filterExpenses,
  formatCurrency,
  formatNumber,
  formatPricePerLitre,
  getAvailableYears,
  getDateRangeBounds,
  getEffectiveAssetOdometer,
  isReminderSnoozed,
  lPer100KmToMpgUs,
  loadLocalAlertSnoozes,
  saveLocalAlertSnoozes,
} from '../utils/calculations';
import { TrailerMileageHistoryPanel } from './TrailerMileageHistoryPanel';
import { ViewLoadingSkeleton } from './ViewLoadingSkeleton';
import type { PrimaryChartMode } from './charts/DashboardAnalyticsCharts';
import {
  CATEGORY_META,
  ISSUE_CATEGORY_LABELS,
  ISSUE_SEVERITY_META,
  getTrailerTypeLabel,
  isUnresolvedIssueStatus,
  type DashboardFilters,
  type DateRangePreset,
  type Expense,
  type ExpenseType,
  type MaintenanceAlertItem,
  type VehicleIssue,
  type VehicleReportTab,
} from '../types';

import {
  calculateChecklistDueItems,
  parseChecklistResults,
  summarizeRunResults,
} from '../data/checklistDue';

const DashboardAnalyticsCharts = lazy(() =>
  import('./charts/DashboardAnalyticsCharts').then((m) => ({
    default: m.DashboardAnalyticsCharts,
  }))
);
const CostBreakdownChart = lazy(() =>
  import('./charts/CostBreakdownChart').then((m) => ({ default: m.CostBreakdownChart }))
);

interface DashboardViewProps {
  onQuickAdd: () => void;
  onEditExpense?: (expense: Expense) => void;
  onOpenReport?: (vehicleId?: string, tab?: VehicleReportTab) => void;
  onOpenIssues?: (vehicleId?: string) => void;
  onOpenChecklists?: (opts?: { vehicleId?: string; runId?: string; templateId?: string }) => void;
  onOpenTrip?: (tripId: string) => void;
  onLogRepairForIssue?: (issue: VehicleIssue) => void;
}

export const DashboardView: React.FC<DashboardViewProps> = ({
  onQuickAdd,
  onEditExpense,
  onOpenReport,
  onOpenIssues,
  onOpenChecklists,
  onOpenTrip,
  onLogRepairForIssue,
}) => {
  const {
    vehicles: allFleetVehicles,
    motorizedVehicles: vehicles,
    trailers,
    activeVehicleId,
    activeVehicle,
  } = useFleet();
  const {
    trips,
    expenses,
    tireSets,
    tireEvents,
    maintenancePlans,
    vehicleIssues,
    checklistTemplates,
    checklistRuns,
    wearItems,
    editMaintenancePlanItem,
    editChecklistTemplate,
  } = useRecords();
  const { theme, pushToast } = useUiPreferences();
  const dataLoading = useDataLoading();

  const [chartMode, setChartMode] = useState<PrimaryChartMode>('economy');
  const [localAlertSnoozes, setLocalAlertSnoozes] = useState<Record<string, string>>(() =>
    loadLocalAlertSnoozes()
  );
  const [snoozeTarget, setSnoozeTarget] = useState<{
    kind: 'plan' | 'checklist' | 'local';
    id: string;
    key: string;
  } | null>(null);
  const [customSnoozeDate, setCustomSnoozeDate] = useState<string>('');
  const [showSnoozedDrawer, setShowSnoozedDrawer] = useState<boolean>(false);
  const todayIso = getLocalDateString();

  const handleSnoozeReminder = async (
    kind: 'plan' | 'checklist' | 'local',
    id: string,
    untilDate: string
  ) => {
    const trimmed = untilDate.trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return;
    if (kind === 'plan') {
      await editMaintenancePlanItem(id, { snoozedUntil: trimmed });
    } else if (kind === 'checklist') {
      await editChecklistTemplate(id, { snoozedUntil: trimmed });
    } else {
      setLocalAlertSnoozes((prev) => {
        const next = { ...prev, [id]: trimmed };
        saveLocalAlertSnoozes(next);
        return next;
      });
    }
    setSnoozeTarget(null);
    setCustomSnoozeDate('');
  };

  const handleUnsnoozeReminder = async (kind: 'plan' | 'checklist' | 'local', id: string) => {
    if (kind === 'plan') {
      await editMaintenancePlanItem(id, { snoozedUntil: null });
    } else if (kind === 'checklist') {
      await editChecklistTemplate(id, { snoozedUntil: null });
    } else {
      setLocalAlertSnoozes((prev) => {
        if (!(id in prev)) return prev;
        const next = { ...prev };
        delete next[id];
        saveLocalAlertSnoozes(next);
        return next;
      });
    }
  };

  const [notifPrefs, setNotifPrefs] = useState<MaintenanceNotificationPrefs>(() =>
    loadNotificationPrefs()
  );
  const [notifPerm, setNotifPerm] = useState<NotificationPermissionState>(() =>
    getNotificationPermission()
  );

  useEffect(() => {
    const syncNotifs = () => {
      setNotifPrefs(loadNotificationPrefs());
      setNotifPerm(getNotificationPermission());
    };
    window.addEventListener(NOTIF_PREFS_EVENT, syncNotifs);
    window.addEventListener('focus', syncNotifs);
    return () => {
      window.removeEventListener(NOTIF_PREFS_EVENT, syncNotifs);
      window.removeEventListener('focus', syncNotifs);
    };
  }, []);

  const availableYears = useMemo(() => getAvailableYears(expenses), [expenses]);

  const [filters, setFilters] = useState<DashboardFilters>({
    vehicleScope: 'all',
    dateRange: 'last12',
    specificYear: new Date().getFullYear(),
    categories: {
      fuel: true,
      maintenance: true,
      insurance: true,
      operating: true,
    },
    amortizeCoverage: true,
  });

  const toggleCategory = (cat: ExpenseType) => {
    setFilters((prev) => {
      const next = { ...prev.categories, [cat]: !prev.categories[cat] };
      // Prevent disabling all 4 categories at once
      if (!Object.values(next).some(Boolean)) return prev;
      return { ...prev, categories: next };
    });
  };

  const isTrailerActive = activeVehicle?.vehicleType === 'trailer';
  const effectiveVehicleScope =
    activeVehicleId || vehicles[0]?.id || allFleetVehicles[0]?.id || 'all';

  const scopedFilters = useMemo<DashboardFilters>(
    () => ({
      ...filters,
      vehicleScope: effectiveVehicleScope,
    }),
    [filters, effectiveVehicleScope]
  );

  const filteredExpenses = useMemo(
    () => filterExpenses(expenses, scopedFilters),
    [expenses, scopedFilters]
  );

  const dateBounds = useMemo(
    () => getDateRangeBounds(scopedFilters.dateRange, scopedFilters.specificYear),
    [scopedFilters.dateRange, scopedFilters.specificYear]
  );

  const scopedAllExpenses = useMemo(() => {
    if (effectiveVehicleScope !== 'all') {
      return expenses.filter((e) => e.vehicleId === effectiveVehicleScope);
    }
    return expenses;
  }, [expenses, effectiveVehicleScope]);

  const dashboardOpenIssues = useMemo(() => {
    const trailerIdSet = new Set(trailers.map((t) => t.id));
    const severityOrder = { critical: 0, high: 1, medium: 2, low: 3 };
    return vehicleIssues
      .filter((issue) => {
        if (!isUnresolvedIssueStatus(issue.status)) return false;
        if (effectiveVehicleScope === 'all') return true;
        if (isTrailerActive) return issue.vehicleId === effectiveVehicleScope;
        return issue.vehicleId === effectiveVehicleScope || trailerIdSet.has(issue.vehicleId);
      })
      .sort((a, b) => {
        const sevDiff = severityOrder[a.severity] - severityOrder[b.severity];
        if (sevDiff !== 0) return sevDiff;
        return b.reportedDate.localeCompare(a.reportedDate);
      });
  }, [vehicleIssues, trailers, effectiveVehicleScope, isTrailerActive]);

  const allChecklistDueItems = useMemo(() => {
    const trailerIdSet = new Set(trailers.map((t) => t.id));
    const relevantAssets =
      effectiveVehicleScope === 'all'
        ? allFleetVehicles
        : isTrailerActive
        ? allFleetVehicles.filter((v) => v.id === effectiveVehicleScope)
        : allFleetVehicles.filter(
            (v) => v.id === effectiveVehicleScope || trailerIdSet.has(v.id)
          );
    return calculateChecklistDueItems(
      checklistTemplates,
      checklistRuns,
      relevantAssets,
      expenses,
      tireEvents,
      todayIso,
      trips,
      allFleetVehicles
    );
  }, [
    checklistTemplates,
    checklistRuns,
    allFleetVehicles,
    trailers,
    effectiveVehicleScope,
    isTrailerActive,
    expenses,
    tireEvents,
    todayIso,
    trips,
  ]);

  const dashboardChecklistAlerts = useMemo(
    () =>
      allChecklistDueItems.filter(
        (item) =>
          !item.isSnoozed &&
          (Boolean(item.activeRun) || item.dueState === 'overdue' || item.dueState === 'due_soon')
      ),
    [allChecklistDueItems]
  );

  const snoozedChecklistItems = useMemo(() => {
    const byTemplateId = new Map<
      string,
      { templateId: string; title: string; snoozedUntil: string; assetNames: string[] }
    >();
    for (const item of allChecklistDueItems) {
      if (!item.isSnoozed || !item.snoozedUntil) continue;
      const existing = byTemplateId.get(item.template.id);
      if (existing) {
        if (!existing.assetNames.includes(item.vehicle.name)) {
          existing.assetNames.push(item.vehicle.name);
        }
      } else {
        byTemplateId.set(item.template.id, {
          templateId: item.template.id,
          title: item.template.title,
          snoozedUntil: item.snoozedUntil,
          assetNames: [item.vehicle.name],
        });
      }
    }
    return Array.from(byTemplateId.values()).sort((a, b) =>
      a.snoozedUntil.localeCompare(b.snoozedUntil)
    );
  }, [allChecklistDueItems]);

  const kpis = useMemo(
    () => calculateKpis(filteredExpenses, expenses, allFleetVehicles, scopedFilters),
    [filteredExpenses, expenses, allFleetVehicles, scopedFilters]
  );

  const fuelEconomyPoints = useMemo(
    () => calculateFuelEconomySeries(scopedAllExpenses, vehicles, dateBounds),
    [scopedAllExpenses, vehicles, dateBounds]
  );

  const cumulativeCostSeries = useMemo(
    () => calculateCumulativeCostPerKmSeries(filteredExpenses, activeVehicle || undefined),
    [filteredExpenses, activeVehicle]
  );

  const monthlyData = useMemo(
    () => calculateMonthlyOperatingCosts(expenses, scopedFilters),
    [expenses, scopedFilters]
  );

  const categoryData = useMemo(
    () => calculateCategoryBreakdown(filteredExpenses),
    [filteredExpenses]
  );

  const activeMileageBreakdown = useMemo(
    () =>
      activeVehicle && !isTrailerActive
        ? calculateVehicleMileageBreakdown(activeVehicle, trips, expenses)
        : null,
    [activeVehicle, isTrailerActive, trips, expenses]
  );

  const activeTrailerSummary = useMemo(
    () =>
      activeVehicle && isTrailerActive
        ? calculateTrailerMileage(activeVehicle.id, trips, expenses, vehicles, activeVehicle)
        : null,
    [activeVehicle, isTrailerActive, trips, expenses, vehicles]
  );

  const activeLatestOdometer = useMemo(
    () =>
      activeVehicle
        ? getEffectiveAssetOdometer(activeVehicle, trips, expenses, vehicles, tireEvents)
        : 0,
    [activeVehicle, trips, expenses, vehicles, tireEvents]
  );

  const mountedTrailerTireSummary = useMemo(() => {
    if (!activeVehicle || !isTrailerActive) return null;
    const mounted =
      tireSets.find((t) => t.vehicleId === activeVehicle.id && t.status === 'mounted') || null;
    if (!mounted) return null;
    return {
      set: mounted,
      stats: calculateTireSetStats(
        mounted,
        tireEvents,
        activeLatestOdometer,
        expenses,
        maintenancePlans,
        { trailer: activeVehicle, trips, vehicles }
      ),
    };
  }, [
    activeVehicle,
    isTrailerActive,
    tireSets,
    tireEvents,
    activeLatestOdometer,
    expenses,
    maintenancePlans,
    trips,
    vehicles,
  ]);

  const allMaintenanceAlerts = useMemo(() => {
    const trailerIdSet = new Set(trailers.map((t) => t.id));
    const alertAssets =
      effectiveVehicleScope === 'all'
        ? allFleetVehicles
        : isTrailerActive
        ? allFleetVehicles.filter((v) => v.id === effectiveVehicleScope)
        : allFleetVehicles.filter(
            (v) => v.id === effectiveVehicleScope || trailerIdSet.has(v.id)
          );
    const computed = calculateUpcomingMaintenanceAlerts(
      alertAssets,
      expenses,
      tireSets,
      tireEvents,
      'all',
      todayIso,
      maintenancePlans,
      wearItems,
      trips,
      { includeSnoozed: true, allVehicles: allFleetVehicles }
    );
    return computed.map((alert) => {
      if (alert.snoozedUntil) return alert;
      const localUntil = localAlertSnoozes[alert.id];
      return localUntil ? { ...alert, snoozedUntil: localUntil } : alert;
    });
  }, [
    allFleetVehicles,
    trailers,
    expenses,
    tireSets,
    tireEvents,
    effectiveVehicleScope,
    isTrailerActive,
    todayIso,
    maintenancePlans,
    wearItems,
    trips,
    localAlertSnoozes,
  ]);

  const maintenanceAlerts = useMemo(
    () => allMaintenanceAlerts.filter((a) => !isReminderSnoozed(a.snoozedUntil, todayIso)),
    [allMaintenanceAlerts, todayIso]
  );

  const snoozedMaintenanceAlerts = useMemo(
    () => allMaintenanceAlerts.filter((a) => isReminderSnoozed(a.snoozedUntil, todayIso)),
    [allMaintenanceAlerts, todayIso]
  );

  const totalSnoozedCount = snoozedMaintenanceAlerts.length + snoozedChecklistItems.length;

  const alertCounts = useMemo(() => {
    let overdue = 0;
    let dueSoon = 0;
    let upcoming = 0;
    for (const item of maintenanceAlerts) {
      if (item.status === 'overdue') overdue += 1;
      else if (item.status === 'due_soon') dueSoon += 1;
      else upcoming += 1;
    }
    return { overdue, dueSoon, upcoming };
  }, [maintenanceAlerts]);

  const alertsByVehicle = useMemo(() => {
    const groups: {
      vehicleId: string;
      vehicleName: string;
      vehicleColor: string;
      isTrailer: boolean;
      latestOdometer: number;
      items: MaintenanceAlertItem[];
    }[] = [];
    const byVeh = new Map<string, (typeof groups)[number]>();
    for (const alert of maintenanceAlerts) {
      let grp = byVeh.get(alert.vehicleId);
      if (!grp) {
        grp = {
          vehicleId: alert.vehicleId,
          vehicleName: alert.vehicleName,
          vehicleColor: alert.vehicleColor,
          isTrailer: Boolean(alert.isTrailer),
          latestOdometer: alert.latestOdometer,
          items: [],
        };
        byVeh.set(alert.vehicleId, grp);
        groups.push(grp);
      }
      grp.items.push(alert);
    }
    return groups;
  }, [maintenanceAlerts]);

  const expenseById = useMemo(() => new Map(expenses.map((e) => [e.id, e])), [expenses]);

  if (dataLoading) {
    return (
      <div className="space-y-6 animate-pulse">
        <div className="h-14 rounded-xl bg-[#E3DED4] dark:bg-[#242825]" />
        <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-5 gap-3 sm:gap-3.5">
          {Array.from({ length: 5 }).map((_, i) => (
            <div key={i} className="h-28 rounded-xl bg-[#E3DED4] dark:bg-[#242825]" />
          ))}
        </div>
        <div className="grid grid-cols-1 xl:grid-cols-2 gap-5">
          <div className="h-80 rounded-xl bg-[#E3DED4] dark:bg-[#242825]" />
          <div className="h-80 rounded-xl bg-[#E3DED4] dark:bg-[#242825]" />
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Global Filter Bar */}
      <section
        aria-label="Dashboard filters"
        className="rounded-xl bg-[#F7F5F0] dark:bg-[#242825] border border-[#D4CEC2] dark:border-[#343A35] p-3.5 sm:p-4 space-y-3"
      >
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-2.5 sm:gap-3">
          {/* Active Vehicle Scope Context */}
          <div className="flex items-center gap-2.5 min-w-0">
            {activeVehicle ? (
              <>
                <span
                  className="w-3 h-3 rounded-full shrink-0"
                  style={{ backgroundColor: activeVehicle.color }}
                />
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-[#1A1D1A] dark:text-[#F2EFE9] truncate">
                    {activeVehicle.name}
                    {isTrailerActive && (
                      <span className="ml-2 text-[11px] font-medium text-[#555B55] dark:text-[#9FA6A0]">
                        · {getTrailerTypeLabel(activeVehicle.trailerType)}
                      </span>
                    )}
                  </p>
                  <p className="text-[11px] font-mono tabular-nums text-[#555B55] dark:text-[#9FA6A0] truncate">
                    {activeVehicle.year} {activeVehicle.make} {activeVehicle.model} ·{' '}
                    {formatNumber(activeLatestOdometer)} {isTrailerActive ? 'km towed' : 'km'}
                    {!isTrailerActive && activeVehicle.fuelTankCapacityLitres
                      ? ` · ${activeVehicle.fuelTankCapacityLitres} L tank`
                      : ''}
                  </p>
                </div>
              </>
            ) : (
              <p className="text-xs font-medium text-[#555B55] dark:text-[#9FA6A0]">
                No fleet asset selected
              </p>
            )}
          </div>

          {/* Date Range Controls */}
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <div className="inline-flex items-center gap-1 p-1 rounded-lg bg-[#E3DED4] dark:bg-[#1E211F] w-full sm:w-auto">
              <CalendarRange className="w-3.5 h-3.5 text-[#555B55] dark:text-[#9FA6A0] ml-2 mr-1 hidden sm:block shrink-0" />
              {(
                [
                  { id: 'ytd', label: 'YTD' },
                  { id: 'last12', label: '12M' },
                  { id: 'year', label: 'Year' },
                  { id: 'all', label: 'All Time' },
                ] as { id: DateRangePreset; label: string }[]
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setFilters((f) => ({ ...f, dateRange: opt.id }))}
                  className={`flex-1 sm:flex-initial min-h-[36px] sm:min-h-[32px] px-2.5 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                    filters.dateRange === opt.id
                      ? 'bg-[#F7F5F0] dark:bg-[#242825] text-[#1A1D1A] dark:text-[#F2EFE9] shadow-xs'
                      : 'text-[#555B55] dark:text-[#9FA6A0] hover:text-[#1A1D1A] dark:hover:text-[#F2EFE9]'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            {filters.dateRange === 'year' && (
              <select
                aria-label="Select year"
                value={filters.specificYear}
                onChange={(e) =>
                  setFilters((f) => ({ ...f, specificYear: Number(e.target.value) }))
                }
                className="h-10 sm:h-9 rounded-lg border border-[#D4CEC2] dark:border-[#343A35] bg-[#FFFFFF] dark:bg-[#1E211F] px-2.5 text-xs font-mono tabular-nums text-[#1A1D1A] dark:text-[#F2EFE9]"
              >
                {availableYears.map((y) => (
                  <option key={y} value={y}>
                    {y}
                  </option>
                ))}
              </select>
            )}
          </div>
        </div>

        {/* Category Toggles + Amortization Toggle */}
        <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center justify-between gap-2.5 sm:gap-3 pt-2.5 border-t border-[#D4CEC2]/70 dark:border-[#343A35]/70">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="inline-flex items-center gap-1 text-xs text-[#555B55] dark:text-[#9FA6A0] mr-1">
              <SlidersHorizontal className="w-3.5 h-3.5" />
              Categories:
            </span>
            {(['fuel', 'maintenance', 'insurance', 'operating'] as ExpenseType[])
              .filter((cat) => !(isTrailerActive && cat === 'fuel'))
              .map((cat) => {
                const active = filters.categories[cat];
                return (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => toggleCategory(cat)}
                    className={`min-h-[34px] sm:min-h-[30px] px-2.5 py-1 rounded-md text-xs font-medium border transition-colors whitespace-nowrap inline-flex items-center gap-1.5 ${
                      active
                        ? 'border-[#87968D] bg-[#87968D]/15 text-[#1A1D1A] dark:text-[#F2EFE9]'
                        : 'border-[#D4CEC2] dark:border-[#343A35] text-[#555B55]/60 dark:text-[#9FA6A0]/50 line-through'
                    }`}
                  >
                    <span
                      className="w-2 h-2 rounded-[2px]"
                      style={{
                        backgroundColor: CATEGORY_META[cat].color,
                        opacity: active ? 1 : 0.35,
                      }}
                    />
                    {CATEGORY_META[cat].label}
                  </button>
                );
              })}
          </div>

          <label className="inline-flex items-center gap-2 text-xs text-[#555B55] dark:text-[#9FA6A0] cursor-pointer select-none min-h-[32px]">
            <input
              type="checkbox"
              checked={filters.amortizeCoverage}
              onChange={(e) =>
                setFilters((f) => ({ ...f, amortizeCoverage: e.target.checked }))
              }
              className="w-4 h-4 rounded accent-[#C96F43] shrink-0"
            />
            <span>Amortize multi-month insurance &amp; registration</span>
          </label>
        </div>
      </section>

      {/* Empty State Banner when garage has zero expenses */}
      {expenses.length === 0 && (
        <div className="rounded-xl bg-[#F7F5F0] dark:bg-[#242825] border border-[#D4CEC2] dark:border-[#343A35] p-8 text-center space-y-3">
          <h2 className="text-lg font-semibold text-[#1A1D1A] dark:text-[#F2EFE9]">
            Your operating ledger is empty
          </h2>
          <p className="text-sm text-[#555B55] dark:text-[#9FA6A0] max-w-md mx-auto">
            Log your first fuel fill-up or import historical spreadsheets from Settings to unlock
            L/100km trends and cost-per-km breakdowns.
          </p>
          <button
            type="button"
            onClick={onQuickAdd}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-[#C96F43] hover:bg-[#B05B32] text-white text-sm font-medium transition-colors"
          >
            <Plus className="w-4 h-4" />
            Log First Entry
          </button>
        </div>
      )}

      {/* 5 KPI Summary Cards — Trailer-specific or Motorized Vehicle */}
      {isTrailerActive ? (
        <section
          aria-label="Key trailer operating metrics"
          className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-5 gap-3 sm:gap-3.5"
        >
          {/* Trailer KPI 1: Total Towed Distance */}
          <div className="col-span-2 md:col-span-1 rounded-xl bg-[#F7F5F0] dark:bg-[#242825] border border-[#D4CEC2] dark:border-[#343A35] p-3.5 sm:p-4 flex flex-col justify-between">
            <span className="text-xs font-medium text-[#555B55] dark:text-[#9FA6A0]">
              Total Towed
            </span>
            <p className="text-2xl xl:text-[22px] 2xl:text-2xl font-bold font-mono tabular-nums text-[#C96F43] mt-1.5 sm:mt-2">
              {formatNumber(activeLatestOdometer)}
              <span className="text-[11px] sm:text-xs font-normal text-[#555B55] dark:text-[#9FA6A0] ml-1">
                km
              </span>
            </p>
            <p className="text-[11px] sm:text-xs text-[#555B55] dark:text-[#9FA6A0] mt-1.5 font-mono tabular-nums">
              {activeTrailerSummary?.tripCount ?? 0} trips ·{' '}
              {formatNumber(activeTrailerSummary?.offRoadDistanceKm ?? 0)} km off-road
            </p>
          </div>

          {/* Trailer KPI 2: Maintenance & Operating Spend */}
          <div className="rounded-xl bg-[#F7F5F0] dark:bg-[#242825] border border-[#D4CEC2] dark:border-[#343A35] p-3.5 sm:p-4 flex flex-col justify-between">
            <span className="text-xs font-medium text-[#555B55] dark:text-[#9FA6A0]">
              Maint. &amp; Operating
            </span>
            <p className="text-xl sm:text-2xl xl:text-[22px] 2xl:text-2xl font-bold font-mono tabular-nums text-[#1A1D1A] dark:text-[#F2EFE9] mt-1.5 sm:mt-2">
              {formatCurrency(kpis.totalSpend)}
            </p>
            <p className="text-[11px] sm:text-xs text-[#555B55] dark:text-[#9FA6A0] mt-1.5 font-mono tabular-nums">
              Maint {formatCurrency(kpis.maintenanceSpend)} · Ins/Op{' '}
              {formatCurrency(kpis.insuranceSpend + kpis.operatingSpend)}
            </p>
          </div>

          {/* Trailer KPI 3: Tire Set Mileage */}
          <div className="rounded-xl bg-[#F7F5F0] dark:bg-[#242825] border border-[#D4CEC2] dark:border-[#343A35] p-3.5 sm:p-4 flex flex-col justify-between">
            <span className="text-xs font-medium text-[#555B55] dark:text-[#9FA6A0]">
              Tire Set Mileage
            </span>
            <p className="text-xl sm:text-2xl xl:text-[22px] 2xl:text-2xl font-bold font-mono tabular-nums text-[#1A1D1A] dark:text-[#F2EFE9] mt-1.5 sm:mt-2">
              {mountedTrailerTireSummary ? (
                <>
                  {formatNumber(mountedTrailerTireSummary.stats.totalKm)}
                  <span className="text-[11px] sm:text-xs font-normal text-[#555B55] dark:text-[#9FA6A0] ml-1">
                    km
                  </span>
                </>
              ) : (
                '—'
              )}
            </p>
            <p className="text-[11px] sm:text-xs text-[#555B55] dark:text-[#9FA6A0] mt-1.5 truncate">
              {mountedTrailerTireSummary
                ? mountedTrailerTireSummary.set.name
                : 'No mounted tire set'}
            </p>
          </div>

          {/* Trailer KPI 4: Upcoming Maintenance */}
          <div className="rounded-xl bg-[#F7F5F0] dark:bg-[#242825] border border-[#D4CEC2] dark:border-[#343A35] p-3.5 sm:p-4 flex flex-col justify-between">
            <span className="text-xs font-medium text-[#555B55] dark:text-[#9FA6A0]">
              Upcoming Maintenance
            </span>
            <p
              className={`text-xl sm:text-2xl xl:text-[22px] 2xl:text-2xl font-bold font-mono tabular-nums mt-1.5 sm:mt-2 ${
                alertCounts.overdue > 0
                  ? 'text-[#B8432E] dark:text-[#F07E68]'
                  : alertCounts.dueSoon > 0
                  ? 'text-[#C96F43]'
                  : 'text-[#1A1D1A] dark:text-[#F2EFE9]'
              }`}
            >
              {alertCounts.overdue + alertCounts.dueSoon}
              <span className="text-[11px] sm:text-xs font-normal text-[#555B55] dark:text-[#9FA6A0] ml-1">
                due
              </span>
            </p>
            <p className="text-[11px] sm:text-xs text-[#555B55] dark:text-[#9FA6A0] mt-1.5 font-mono tabular-nums">
              {alertCounts.overdue} overdue · {alertCounts.dueSoon} soon · {alertCounts.upcoming}{' '}
              upcoming
            </p>
          </div>

          {/* Trailer KPI 5: Open Issues & Due Checklists */}
          <div className="md:col-span-2 xl:col-span-1 rounded-xl bg-[#F7F5F0] dark:bg-[#242825] border border-[#D4CEC2] dark:border-[#343A35] p-3.5 sm:p-4 flex flex-col justify-between">
            <span className="text-xs font-medium text-[#555B55] dark:text-[#9FA6A0]">
              Issues &amp; Checklists
            </span>
            <p className="text-xl sm:text-2xl xl:text-[22px] 2xl:text-2xl font-bold font-mono tabular-nums text-[#1A1D1A] dark:text-[#F2EFE9] mt-1.5 sm:mt-2">
              {dashboardOpenIssues.length}
              <span className="text-[11px] sm:text-xs font-normal text-[#555B55] dark:text-[#9FA6A0] ml-1">
                open
              </span>
              <span className="mx-1.5 text-sm font-normal text-[#555B55]/60 dark:text-[#9FA6A0]/60">
                ·
              </span>
              {dashboardChecklistAlerts.length}
              <span className="text-[11px] sm:text-xs font-normal text-[#555B55] dark:text-[#9FA6A0] ml-1">
                due
              </span>
            </p>
            <p className="text-[11px] sm:text-xs text-[#555B55] dark:text-[#9FA6A0] mt-1.5">
              {dashboardOpenIssues.length === 0 && dashboardChecklistAlerts.length === 0
                ? 'All clear for towing'
                : 'Active trailer snags & checks'}
            </p>
          </div>
        </section>
      ) : (
        <section
          aria-label="Key operating metrics"
          className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-5 gap-3 sm:gap-3.5"
        >
          {/* KPI 1: Total Spend */}
          <div className="col-span-2 md:col-span-1 rounded-xl bg-[#F7F5F0] dark:bg-[#242825] border border-[#D4CEC2] dark:border-[#343A35] p-3.5 sm:p-4 flex flex-col justify-between">
            <span className="text-xs font-medium text-[#555B55] dark:text-[#9FA6A0]">
              Total Spend
            </span>
            <p className="text-2xl xl:text-[22px] 2xl:text-2xl font-bold font-mono tabular-nums text-[#1A1D1A] dark:text-[#F2EFE9] mt-1.5 sm:mt-2">
              {formatCurrency(kpis.totalSpend)}
            </p>
            <p className="text-[11px] sm:text-xs text-[#555B55] dark:text-[#9FA6A0] mt-1.5 font-mono tabular-nums">
              {kpis.entryCount} entries · Fuel {formatCurrency(kpis.fuelSpend)}
            </p>
          </div>

          {/* KPI 2: Average Fuel Economy */}
          <div className="rounded-xl bg-[#F7F5F0] dark:bg-[#242825] border border-[#D4CEC2] dark:border-[#343A35] p-3.5 sm:p-4 flex flex-col justify-between">
            <span className="text-xs font-medium text-[#555B55] dark:text-[#9FA6A0]">
              Avg Fuel Economy
            </span>
            <p className="text-xl sm:text-2xl xl:text-[22px] 2xl:text-2xl font-bold font-mono tabular-nums text-[#C96F43] mt-1.5 sm:mt-2">
              {kpis.avgLPer100Km !== null ? `${kpis.avgLPer100Km.toFixed(1)}` : '—'}
              <span className="text-[11px] sm:text-xs font-normal text-[#555B55] dark:text-[#9FA6A0] ml-1">
                L/100km
              </span>
            </p>
            <p className="text-[11px] sm:text-xs text-[#555B55] dark:text-[#9FA6A0] mt-1.5 font-mono tabular-nums">
              {kpis.avgMpgUs !== null
                ? `${kpis.avgMpgUs.toFixed(1)} MPG (US)`
                : `${kpis.fuelEconomyPointsCount} full-tank spans`}
              {kpis.towingLPer100Km !== null ? ` · Tow ${kpis.towingLPer100Km.toFixed(1)}` : ''}
            </p>
          </div>

          {/* KPI 3: Fuel Cost per km */}
          <div className="rounded-xl bg-[#F7F5F0] dark:bg-[#242825] border border-[#D4CEC2] dark:border-[#343A35] p-3.5 sm:p-4 flex flex-col justify-between">
            <span className="text-xs font-medium text-[#555B55] dark:text-[#9FA6A0]">
              Fuel Cost / km
            </span>
            <p className="text-xl sm:text-2xl xl:text-[22px] 2xl:text-2xl font-bold font-mono tabular-nums text-[#1A1D1A] dark:text-[#F2EFE9] mt-1.5 sm:mt-2">
              {kpis.fuelCostPerKm !== null ? `$${kpis.fuelCostPerKm.toFixed(2)}` : '—'}
              <span className="text-[11px] sm:text-xs font-normal text-[#555B55] dark:text-[#9FA6A0] ml-1">
                /km
              </span>
            </p>
            <p className="text-[11px] sm:text-xs text-[#555B55] dark:text-[#9FA6A0] mt-1.5 font-mono tabular-nums">
              {kpis.avgEffectivePricePerLitre !== null
                ? `Avg ${formatPricePerLitre(kpis.avgEffectivePricePerLitre)}`
                : kpis.fuelCostPerKm !== null
                ? `${(kpis.fuelCostPerKm * 100).toFixed(1)}¢ per km`
                : 'Needs odometer span'}
            </p>
          </div>

          {/* KPI 4: Total Operating Cost per km */}
          <div className="rounded-xl bg-[#F7F5F0] dark:bg-[#242825] border border-[#D4CEC2] dark:border-[#343A35] p-3.5 sm:p-4 flex flex-col justify-between">
            <span className="text-xs font-medium text-[#555B55] dark:text-[#9FA6A0]">
              Total Operating / km
            </span>
            <p className="text-xl sm:text-2xl xl:text-[22px] 2xl:text-2xl font-bold font-mono tabular-nums text-[#1A1D1A] dark:text-[#F2EFE9] mt-1.5 sm:mt-2">
              {kpis.totalCostPerKm !== null ? `$${kpis.totalCostPerKm.toFixed(2)}` : '—'}
              <span className="text-[11px] sm:text-xs font-normal text-[#555B55] dark:text-[#9FA6A0] ml-1">
                /km
              </span>
            </p>
            <p className="text-[11px] sm:text-xs text-[#555B55] dark:text-[#9FA6A0] mt-1.5 font-mono tabular-nums">
              All-in incl. service &amp; ins.
            </p>
          </div>

          {/* KPI 5: Total Distance Driven */}
          <div className="md:col-span-2 xl:col-span-1 rounded-xl bg-[#F7F5F0] dark:bg-[#242825] border border-[#D4CEC2] dark:border-[#343A35] p-3.5 sm:p-4 flex flex-col justify-between">
            <span className="text-xs font-medium text-[#555B55] dark:text-[#9FA6A0]">
              Distance Driven
            </span>
            <p className="text-xl sm:text-2xl xl:text-[22px] 2xl:text-2xl font-bold font-mono tabular-nums text-[#1A1D1A] dark:text-[#F2EFE9] mt-1.5 sm:mt-2">
              {formatNumber(kpis.totalDistanceKm)}
              <span className="text-[11px] sm:text-xs font-normal text-[#555B55] dark:text-[#9FA6A0] ml-1">
                km
              </span>
            </p>
            <p className="text-[11px] sm:text-xs text-[#555B55] dark:text-[#9FA6A0] mt-1.5 font-mono tabular-nums">
              {kpis.trackedDays > 0
                ? `${formatNumber(kpis.trackedDays)} days · ${
                    kpis.kmPerDay !== null ? `${kpis.kmPerDay.toFixed(1)} km/day` : '—'
                  }`
                : 'Tracked odometer span'}
            </p>
          </div>
        </section>
      )}

      {/* Open Vehicle & Trailer Issues Alert Panel */}
      {dashboardOpenIssues.length > 0 && (
        <section
          aria-label="Open vehicle and trailer issues"
          className="rounded-xl bg-[#F7F5F0] dark:bg-[#242825] border border-[#D4CEC2] dark:border-[#343A35] p-4 sm:p-5 space-y-3"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-start gap-2.5">
              <AlertOctagon className="w-4 h-4 text-[#C96F43] shrink-0 mt-0.5" />
              <div>
                <h2 className="text-sm sm:text-base font-semibold text-[#1A1D1A] dark:text-[#F2EFE9]">
                  {isTrailerActive ? 'Open Trailer Issues' : 'Open Vehicle & Trailer Issues'}{' '}
                  <span className="font-mono tabular-nums text-xs text-[#C96F43]">
                    ({dashboardOpenIssues.length})
                  </span>
                </h2>
                <p className="text-xs text-[#555B55] dark:text-[#9FA6A0] mt-0.5">
                  {isTrailerActive
                    ? `Unresolved snags for ${activeVehicle?.name}`
                    : `Unresolved snags for ${activeVehicle?.name || 'your active vehicle'} and fleet trailers`}
                </p>
              </div>
            </div>
            {onOpenIssues && (
              <button
                type="button"
                onClick={() =>
                  onOpenIssues(effectiveVehicleScope !== 'all' ? effectiveVehicleScope : undefined)
                }
                className="min-h-[34px] inline-flex items-center gap-1.5 px-3 rounded-lg border border-[#D4CEC2] dark:border-[#343A35] hover:border-[#C96F43] text-xs font-semibold text-[#1A1D1A] dark:text-[#F2EFE9] transition-colors"
              >
                View All Issues
              </button>
            )}
          </div>

          <div className="divide-y divide-[#D4CEC2]/70 dark:divide-[#343A35]/70">
            {dashboardOpenIssues.slice(0, 4).map((issue) => {
              const asset = allFleetVehicles.find((v) => v.id === issue.vehicleId);
              const daysOpen = Math.max(
                0,
                Math.round(
                  (Date.now() - Date.parse(`${issue.reportedDate}T00:00:00Z`)) / 86_400_000
                )
              );
              const dotClass =
                issue.severity === 'critical'
                  ? 'bg-[#B5473A]'
                  : issue.severity === 'high'
                  ? 'bg-[#C96F43]'
                  : issue.severity === 'medium'
                  ? 'bg-[#C9A043]'
                  : 'bg-[#87968D]';

              return (
                <div
                  key={issue.id}
                  className="py-2.5 first:pt-1 last:pb-0 flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className={`w-2 h-2 rounded-full shrink-0 ${dotClass}`} />
                      <button
                        type="button"
                        onClick={() => onOpenIssues?.(issue.vehicleId)}
                        className="text-left text-xs sm:text-sm font-semibold text-[#1A1D1A] dark:text-[#F2EFE9] hover:text-[#C96F43] transition-colors truncate"
                      >
                        {issue.title}
                      </button>
                    </div>
                    <p className="text-[11px] text-[#555B55] dark:text-[#9FA6A0] pl-4 mt-0.5">
                      {asset && (
                        <>
                          <span className="font-medium text-[#1A1D1A] dark:text-[#F2EFE9]">
                            {asset.name}
                          </span>
                          {' · '}
                        </>
                      )}
                      {ISSUE_CATEGORY_LABELS[issue.category] || issue.category}
                      {' · '}
                      <span
                        className={
                          issue.severity === 'critical'
                            ? 'text-[#B5473A] dark:text-[#F07E68] font-semibold'
                            : issue.severity === 'high'
                            ? 'text-[#C96F43] font-semibold'
                            : ''
                        }
                      >
                        {ISSUE_SEVERITY_META[issue.severity].label}
                      </span>
                      {' · '}
                      <span className="font-mono tabular-nums">
                        Open since {issue.reportedDate} ({daysOpen === 0 ? 'today' : `${daysOpen}d`})
                      </span>
                    </p>
                  </div>

                  {onLogRepairForIssue && (
                    <button
                      type="button"
                      onClick={() => onLogRepairForIssue(issue)}
                      className="min-h-[32px] self-start sm:self-center inline-flex items-center gap-1.5 px-2.5 rounded-lg border border-[#D4CEC2] dark:border-[#343A35] hover:border-[#C96F43] text-xs font-semibold text-[#1A1D1A] dark:text-[#F2EFE9] transition-colors shrink-0 ml-4 sm:ml-0"
                    >
                      <Wrench className="w-3 h-3 text-[#C96F43]" />
                      <span>Log Repair</span>
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Seasonal & Inspection Checklists Alert Panel */}
      {dashboardChecklistAlerts.length > 0 && (
        <section
          aria-label="Seasonal and inspection checklists"
          className="rounded-xl bg-[#F7F5F0] dark:bg-[#242825] border border-[#D4CEC2] dark:border-[#343A35] p-4 sm:p-5 space-y-3"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-start gap-2.5">
              <ListChecks className="w-4 h-4 text-[#C96F43] shrink-0 mt-0.5" />
              <div>
                <h2 className="text-sm sm:text-base font-semibold text-[#1A1D1A] dark:text-[#F2EFE9]">
                  Seasonal &amp; Inspection Checklists{' '}
                  <span className="font-mono tabular-nums text-xs text-[#C96F43]">
                    ({dashboardChecklistAlerts.length})
                  </span>
                </h2>
                <p className="text-xs text-[#555B55] dark:text-[#9FA6A0] mt-0.5">
                  {isTrailerActive
                    ? `Active runs and due seasonal inspections for ${activeVehicle?.name}`
                    : `Active runs and due seasonal inspections for ${activeVehicle?.name || 'your active vehicle'} and fleet trailers`}
                </p>
              </div>
            </div>
            {onOpenChecklists && (
              <button
                type="button"
                onClick={() => onOpenChecklists()}
                className="min-h-[34px] inline-flex items-center gap-1.5 px-3 rounded-lg border border-[#D4CEC2] dark:border-[#343A35] hover:border-[#C96F43] text-xs font-semibold text-[#1A1D1A] dark:text-[#F2EFE9] transition-colors whitespace-nowrap"
              >
                All Checklists
              </button>
            )}
          </div>

          <div className="divide-y divide-[#D4CEC2]/70 dark:divide-[#343A35]/70">
            {dashboardChecklistAlerts.slice(0, 4).map((item) => {
              const isInProgress = Boolean(item.activeRun);
              const isOverdue = !isInProgress && item.dueState === 'overdue';
              const activeStats = item.activeRun
                ? summarizeRunResults(parseChecklistResults(item.activeRun.resultsJson))
                : null;
              const dotClass = isOverdue ? 'bg-[#B5473A]' : 'bg-[#C96F43]';
              const statusLabel = isInProgress
                ? `In Progress (${activeStats?.checked ?? 0}/${activeStats?.total ?? 0})`
                : isOverdue
                ? 'Overdue'
                : 'Due Soon';

              return (
                <div
                  key={item.key}
                  className="py-2.5 first:pt-1 last:pb-0 flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className={`w-2 h-2 rounded-full shrink-0 ${dotClass}`} />
                      <button
                        type="button"
                        onClick={() =>
                          onOpenChecklists?.(
                            item.activeRun
                              ? { vehicleId: item.vehicle.id, runId: item.activeRun.id }
                              : { vehicleId: item.vehicle.id, templateId: item.template.id }
                          )
                        }
                        className="text-left text-xs sm:text-sm font-semibold text-[#1A1D1A] dark:text-[#F2EFE9] hover:text-[#C96F43] transition-colors truncate"
                      >
                        {item.template.title}
                      </button>
                    </div>
                    <p className="text-[11px] text-[#555B55] dark:text-[#9FA6A0] pl-4 mt-0.5">
                      <span className="font-medium text-[#1A1D1A] dark:text-[#F2EFE9]">
                        {item.vehicle.name}
                      </span>
                      {' · '}
                      <span
                        className={
                          isOverdue
                            ? 'text-[#B5473A] dark:text-[#F07E68] font-semibold'
                            : 'text-[#C96F43] font-semibold'
                        }
                      >
                        {statusLabel}
                      </span>
                      {' · '}
                      <span className="font-mono tabular-nums">{item.reasonText}</span>
                    </p>
                  </div>

                  <div className="flex items-center gap-1.5 self-start sm:self-center shrink-0 ml-4 sm:ml-0">
                    <button
                      type="button"
                      onClick={() => {
                        const isSame = snoozeTarget?.key === `chk:${item.key}`;
                        setSnoozeTarget(
                          isSame
                            ? null
                            : { kind: 'checklist', id: item.template.id, key: `chk:${item.key}` }
                        );
                        setCustomSnoozeDate(computeSnoozeUntilDate(todayIso, 14));
                      }}
                      title="Snooze checklist reminder across devices"
                      className={`min-h-[32px] inline-flex items-center gap-1 px-2 rounded-lg border text-xs font-medium transition-colors whitespace-nowrap ${
                        snoozeTarget?.key === `chk:${item.key}`
                          ? 'border-[#C96F43] bg-[#C96F43]/12 text-[#C96F43]'
                          : 'border-[#D4CEC2] dark:border-[#343A35] hover:border-[#87968D] text-[#555B55] dark:text-[#9FA6A0] hover:text-[#1A1D1A] dark:hover:text-[#F2EFE9]'
                      }`}
                    >
                      <AlarmClock className="w-3.5 h-3.5 shrink-0" />
                      <span>Snooze</span>
                    </button>
                    {onOpenChecklists && (
                      <button
                        type="button"
                        onClick={() =>
                          onOpenChecklists(
                            item.activeRun
                              ? { vehicleId: item.vehicle.id, runId: item.activeRun.id }
                              : { vehicleId: item.vehicle.id, templateId: item.template.id }
                          )
                        }
                        className="min-h-[32px] inline-flex items-center gap-1.5 px-2.5 rounded-lg border border-[#D4CEC2] dark:border-[#343A35] hover:border-[#C96F43] text-xs font-semibold text-[#1A1D1A] dark:text-[#F2EFE9] transition-colors whitespace-nowrap"
                      >
                        <Play className="w-3 h-3 text-[#C96F43]" />
                        <span>{isInProgress ? 'Resume Run' : 'Start Run'}</span>
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
          {snoozeTarget?.kind === 'checklist' && (
            <div className="rounded-lg border border-[#C96F43]/40 bg-[#EBE7DF]/70 dark:bg-[#181A18]/70 p-2.5 flex flex-wrap items-center gap-2 text-xs">
              <span className="font-medium text-[#1A1D1A] dark:text-[#F2EFE9] inline-flex items-center gap-1">
                <AlarmClock className="w-3.5 h-3.5 text-[#C96F43]" />
                Snooze reminder:
              </span>
              <button
                type="button"
                onClick={() =>
                  void handleSnoozeReminder(
                    'checklist',
                    snoozeTarget.id,
                    computeSnoozeUntilDate(todayIso, 7)
                  )
                }
                className="min-h-[30px] px-2.5 rounded-md border border-[#D4CEC2] dark:border-[#343A35] bg-[#F7F5F0] dark:bg-[#242825] hover:border-[#C96F43] font-mono font-semibold text-[#1A1D1A] dark:text-[#F2EFE9]"
              >
                +7 days
              </button>
              <button
                type="button"
                onClick={() =>
                  void handleSnoozeReminder(
                    'checklist',
                    snoozeTarget.id,
                    computeSnoozeUntilDate(todayIso, 30)
                  )
                }
                className="min-h-[30px] px-2.5 rounded-md border border-[#D4CEC2] dark:border-[#343A35] bg-[#F7F5F0] dark:bg-[#242825] hover:border-[#C96F43] font-mono font-semibold text-[#1A1D1A] dark:text-[#F2EFE9]"
              >
                +30 days
              </button>
              <div className="flex items-center gap-1.5">
                <IsoDateInput
                  ariaLabel="Custom snooze date (yyyy-mm-dd)"
                  value={customSnoozeDate}
                  onChange={setCustomSnoozeDate}
                  className="h-8 w-32 rounded-md border border-[#D4CEC2] dark:border-[#343A35] bg-[#FFFFFF] dark:bg-[#1E211F] px-2 text-xs font-mono text-[#1A1D1A] dark:text-[#F2EFE9]"
                />
                <button
                  type="button"
                  disabled={!customSnoozeDate || customSnoozeDate <= todayIso}
                  onClick={() =>
                    void handleSnoozeReminder('checklist', snoozeTarget.id, customSnoozeDate)
                  }
                  className="min-h-[30px] px-2.5 rounded-md bg-[#C96F43] hover:bg-[#B05B32] disabled:opacity-45 text-white font-semibold"
                >
                  Set
                </button>
                <button
                  type="button"
                  onClick={() => setSnoozeTarget(null)}
                  className="min-h-[30px] px-2 text-[#555B55] dark:text-[#9FA6A0] hover:text-[#1A1D1A] dark:hover:text-[#F2EFE9]"
                >
                  Cancel
                </button>
              </div>
            </div>
          )}
        </section>
      )}

      {/* Upcoming Maintenance, Warranties & Tire Rotations Card */}
      {allFleetVehicles.length > 0 && (
        <section
          aria-label="Upcoming maintenance and warranties"
          className="rounded-xl bg-[#F7F5F0] dark:bg-[#242825] border border-[#D4CEC2] dark:border-[#343A35] p-4 sm:p-5 space-y-4"
        >
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
            <div className="flex items-start gap-2.5">
              <Wrench className="w-4 h-4 text-[#C96F43] shrink-0 mt-1" />
              <div>
                <h2 className="text-sm sm:text-base font-semibold text-[#1A1D1A] dark:text-[#F2EFE9]">
                  Upcoming Maintenance, Renewals &amp; Warranties
                </h2>
                <p className="text-xs text-[#555B55] dark:text-[#9FA6A0] mt-0.5">
                  Tracks service intervals, insurance &amp; registration renewals, and warranties
                  (flags due within 1,000 km or 30 days)
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-3 shrink-0">
              {maintenanceAlerts.length > 0 && (
                <div className="flex flex-wrap items-center gap-3 text-xs font-mono tabular-nums">
                  {alertCounts.overdue > 0 && (
                    <span className="inline-flex items-center gap-1 font-semibold text-[#B8432E] dark:text-[#F07E68]">
                      <AlertTriangle className="w-3.5 h-3.5" />
                      {alertCounts.overdue} Overdue / Expired
                    </span>
                  )}
                  {alertCounts.dueSoon > 0 && (
                    <span className="inline-flex items-center gap-1 font-semibold text-[#C96F43]">
                      <Clock className="w-3.5 h-3.5" />
                      {alertCounts.dueSoon} Due Soon
                    </span>
                  )}
                  {alertCounts.upcoming > 0 && (
                    <span className="inline-flex items-center gap-1 text-[#555B55] dark:text-[#9FA6A0]">
                      <CheckCircle2 className="w-3.5 h-3.5 text-[#87968D]" />
                      {alertCounts.upcoming} Upcoming
                    </span>
                  )}
                </div>
              )}
              {isNotificationSupported() && (
                <button
                  type="button"
                  onClick={async () => {
                    if (notifPrefs.enabled && notifPerm === 'granted') {
                      const next = { ...notifPrefs, enabled: false };
                      saveNotificationPrefs(next);
                      setNotifPrefs(next);
                      pushToast('Browser maintenance popups paused.');
                      return;
                    }
                    const perm = await requestNotificationPermission();
                    setNotifPerm(perm);
                    if (perm === 'granted') {
                      const next = { ...notifPrefs, enabled: true };
                      clearSentNotificationHistory();
                      saveNotificationPrefs(next);
                      setNotifPrefs(next);
                      const sent = await dispatchMaintenanceAlertsIfNeeded(
                        maintenanceAlerts,
                        next,
                        onOpenReport
                      );
                      if (sent === 0) {
                        await sendTestMaintenanceNotification(maintenanceAlerts, onOpenReport);
                      }
                      pushToast('Browser maintenance reminder popups enabled.');
                    } else if (perm === 'denied') {
                      pushToast(
                        'Notifications are blocked in your browser settings. Allow notifications for RigStats to enable popups.',
                        'error'
                      );
                    }
                  }}
                  title={
                    notifPerm === 'denied'
                      ? 'Notifications blocked in browser settings'
                      : notifPrefs.enabled && notifPerm === 'granted'
                      ? 'Browser maintenance popup reminders are on (click to pause)'
                      : 'Enable browser popup notifications for maintenance reminders'
                  }
                  className={`min-h-[34px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-semibold transition-colors whitespace-nowrap ${
                    notifPrefs.enabled && notifPerm === 'granted'
                      ? 'border-[#87968D] bg-[#87968D]/15 text-[#1A1D1A] dark:text-[#F2EFE9]'
                      : 'border-[#D4CEC2] dark:border-[#343A35] bg-[#EBE7DF]/60 dark:bg-[#181A18]/60 hover:border-[#87968D] text-[#555B55] dark:text-[#9FA6A0] hover:text-[#1A1D1A] dark:hover:text-[#F2EFE9]'
                  }`}
                >
                  {notifPerm === 'denied' ? (
                    <BellOff className="w-3.5 h-3.5 text-[#B8432E] shrink-0" />
                  ) : notifPrefs.enabled && notifPerm === 'granted' ? (
                    <BellRing className="w-3.5 h-3.5 text-[#C96F43] shrink-0" />
                  ) : (
                    <Bell className="w-3.5 h-3.5 text-[#87968D] shrink-0" />
                  )}
                  <span>
                    {notifPerm === 'denied'
                      ? 'Popups Blocked'
                      : notifPrefs.enabled && notifPerm === 'granted'
                      ? 'Popups On'
                      : 'Enable Popups'}
                  </span>
                </button>
              )}
              {onOpenReport && (
                <button
                  type="button"
                  onClick={() => onOpenReport(activeVehicleId || undefined)}
                  className="min-h-[34px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#D4CEC2] dark:border-[#343A35] bg-[#EBE7DF]/60 dark:bg-[#181A18]/60 hover:border-[#87968D] text-xs font-semibold text-[#1A1D1A] dark:text-[#F2EFE9] transition-colors whitespace-nowrap"
                >
                  <ClipboardCheck className="w-3.5 h-3.5 text-[#C96F43]" />
                  Vehicle Report
                </button>
              )}
            </div>
          </div>

          {alertsByVehicle.length === 0 ? (
            <div className="rounded-lg border border-dashed border-[#D4CEC2] dark:border-[#343A35] px-4 py-5 text-center text-xs text-[#555B55] dark:text-[#9FA6A0]">
              No service intervals, renewals, or warranties scheduled yet. Add an expiry date or
              coverage term on an Insurance / Registration entry, or apply a Manufacturer
              Maintenance Plan in Vehicle Report.
            </div>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              {alertsByVehicle.map((group) => (
                <div
                  key={group.vehicleId}
                  className="rounded-lg border border-[#D4CEC2] dark:border-[#343A35] bg-[#EBE7DF]/45 dark:bg-[#181A18]/45 p-3.5 space-y-2.5"
                >
                  <div className="flex items-center justify-between gap-2 pb-2 border-b border-[#D4CEC2]/70 dark:border-[#343A35]/70">
                    {onOpenReport ? (
                      <button
                        type="button"
                        onClick={() => onOpenReport(group.vehicleId)}
                        className="inline-flex items-center gap-2 text-xs font-semibold text-[#1A1D1A] dark:text-[#F2EFE9] hover:text-[#C96F43] truncate transition-colors"
                      >
                        <span
                          className="w-2.5 h-2.5 rounded-full shrink-0"
                          style={{ backgroundColor: group.vehicleColor }}
                        />
                        <span className="truncate">{group.vehicleName}</span>
                      </button>
                    ) : (
                      <span className="inline-flex items-center gap-2 text-xs font-semibold text-[#1A1D1A] dark:text-[#F2EFE9] truncate">
                        <span
                          className="w-2.5 h-2.5 rounded-full shrink-0"
                          style={{ backgroundColor: group.vehicleColor }}
                        />
                        <span className="truncate">{group.vehicleName}</span>
                      </span>
                    )}
                    <span className="text-[11px] font-mono tabular-nums text-[#555B55] dark:text-[#9FA6A0] shrink-0">
                      {group.isTrailer
                        ? 'Trailer'
                        : `Current ${formatNumber(group.latestOdometer)} km`}
                    </span>
                  </div>

                  <div className="divide-y divide-[#D4CEC2]/60 dark:divide-[#343A35]/60">
                    {group.items.map((alert) => {
                      const isWarranty = alert.source === 'warranty';
                      const isInsurance = alert.source === 'insurance';
                      const isRegistration = alert.source === 'registration';
                      const isRenewal = isInsurance || isRegistration;
                      const isExpiryAlert = isWarranty || isRenewal;
                      const isTireRot = alert.source === 'tire_rotation';
                      const isTireWear = alert.source === 'tire_wear';
                      const isTireAge = alert.source === 'tire_age';
                      const isWearItem = alert.source === 'wear_item';
                      const isAgeAlert = isTireAge;
                      const isWearAlert = isTireWear || isWearItem || isTireAge;
                      const isPlan = alert.source === 'plan';
                      const canSnoozeLocal =
                        !isPlan && (isTireAge || isTireWear || isTireRot || isWearItem);
                      const statusLabel = isAgeAlert
                        ? alert.status === 'overdue'
                          ? 'Past Age Limit'
                          : 'Age Warning'
                        : isWearAlert
                        ? alert.status === 'overdue'
                          ? 'Replace Now'
                          : 'Low Wear'
                        : alert.status === 'overdue'
                        ? isExpiryAlert
                          ? 'Expired'
                          : 'Overdue'
                        : alert.status === 'due_soon'
                        ? isExpiryAlert
                          ? 'Expiring Soon'
                          : 'Due Soon'
                        : isExpiryAlert
                        ? 'Active'
                        : 'Scheduled';

                      const statusStyle =
                        alert.status === 'overdue'
                          ? 'text-[#B8432E] dark:text-[#F07E68] bg-[#B8432E]/10 border-[#B8432E]/30'
                          : alert.status === 'due_soon'
                          ? 'text-[#C96F43] bg-[#C96F43]/12 border-[#C96F43]/30'
                          : 'text-[#4E5E55] dark:text-[#B5C4BB] bg-[#87968D]/15 border-[#87968D]/30';

                      const detailParts: string[] = [];
                      const overdueByDateWithKmLeft =
                        !isRenewal &&
                        !isWearAlert &&
                        alert.triggerMode !== 'distance_only' &&
                        Boolean(alert.nextDueDate) &&
                        alert.daysUntilDue !== undefined &&
                        alert.daysUntilDue < 0 &&
                        alert.kmRemaining !== undefined &&
                        alert.kmRemaining > 0;

                      if (isWearAlert) {
                        if (alert.subtitle) detailParts.push(alert.subtitle);
                      } else if (isRenewal && alert.nextDueDate) {
                        const d = alert.daysUntilDue ?? 0;
                        detailParts.push(
                          d < 0
                            ? `Expired ${Math.abs(d)}d ago (${alert.nextDueDate})`
                            : d === 0
                            ? `Expires today (${alert.nextDueDate})`
                            : `Expires ${alert.nextDueDate} (${d}d left)`
                        );
                      } else if (overdueByDateWithKmLeft) {
                        detailParts.push(
                          `Overdue by date (${Math.abs(alert.daysUntilDue!)}d past ${
                            alert.nextDueDate
                          })`,
                          `${formatNumber(alert.kmRemaining!)} km remaining`
                        );
                      } else {
                        if (alert.nextDueOdometer !== undefined) {
                          const rem = alert.kmRemaining ?? 0;
                          detailParts.push(
                            rem <= 0
                              ? `${formatNumber(Math.abs(rem))} km overdue (due ${formatNumber(
                                  alert.nextDueOdometer
                                )} km)`
                              : `Due at ${formatNumber(alert.nextDueOdometer)} km (${formatNumber(
                                  rem
                                )} km left)`
                          );
                        }
                        if (alert.nextDueDate && alert.triggerMode !== 'distance_only') {
                          const d = alert.daysUntilDue ?? 0;
                          detailParts.push(
                            d < 0
                              ? `Overdue by date (${Math.abs(d)}d past ${alert.nextDueDate})`
                              : d === 0
                              ? `Due today (${alert.nextDueDate})`
                              : `Due ${alert.nextDueDate} (${d}d)`
                          );
                        } else if (alert.estimatedDateByUsage) {
                          detailParts.push(`Est. ${alert.estimatedDateByUsage} by pace`);
                        }
                      }
                      if (alert.warrantyExpires) {
                        const d = alert.daysUntilWarrantyExpires ?? 0;
                        detailParts.push(
                          d < 0
                            ? `Expired ${Math.abs(d)}d ago (${alert.warrantyExpires})`
                            : `Warranty until ${alert.warrantyExpires} (${d}d left)`
                        );
                      }

                      const linkedExpense = alert.expenseId
                        ? expenseById.get(alert.expenseId)
                        : undefined;
                      const clickable = Boolean(
                        (linkedExpense && onEditExpense) ||
                          ((isTireRot || isTireWear || isTireAge || isWearItem || isPlan) &&
                            onOpenReport)
                      );
                      const snoozeKind: 'plan' | 'local' | null =
                        isPlan && alert.planItemId
                          ? 'plan'
                          : canSnoozeLocal
                          ? 'local'
                          : null;
                      const snoozeItemId =
                        snoozeKind === 'plan' ? alert.planItemId! : alert.id;
                      const isSnoozePickerOpen =
                        Boolean(snoozeKind) &&
                        snoozeTarget?.kind === snoozeKind &&
                        snoozeTarget.key === alert.id;

                      return (
                        <div key={alert.id} className="py-2.5 first:pt-0.5 last:pb-0 space-y-2">
                          <div className="flex items-start justify-between gap-2.5">
                            <div className="min-w-0 space-y-0.5">
                              <div className="flex items-center gap-1.5 min-w-0">
                                {isInsurance ? (
                                  <ShieldCheck className="w-3.5 h-3.5 text-[#C96F43] shrink-0" />
                                ) : isRegistration ? (
                                  <ClipboardCheck className="w-3.5 h-3.5 text-[#C96F43] shrink-0" />
                                ) : isWarranty ? (
                                  <ShieldCheck className="w-3.5 h-3.5 text-[#87968D] shrink-0" />
                                ) : isTireRot || isTireWear || isTireAge ? (
                                  <CircleDot className="w-3.5 h-3.5 text-[#C96F43] shrink-0" />
                                ) : isWearItem ? (
                                  <Gauge className="w-3.5 h-3.5 text-[#C96F43] shrink-0" />
                                ) : isPlan ? (
                                  <ClipboardCheck className="w-3.5 h-3.5 text-[#C96F43] shrink-0" />
                                ) : (
                                  <Wrench className="w-3.5 h-3.5 text-[#C96F43] shrink-0" />
                                )}
                                {clickable ? (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      if ((isPlan || isWearItem) && onOpenReport) {
                                        onOpenReport(alert.vehicleId, 'overview');
                                      } else if ((isTireRot || isTireWear || isTireAge) && onOpenReport) {
                                        onOpenReport(alert.vehicleId, 'tires');
                                      } else if (linkedExpense && onEditExpense) {
                                        onEditExpense(linkedExpense);
                                      }
                                    }}
                                    className="text-xs font-semibold text-[#1A1D1A] dark:text-[#F2EFE9] hover:text-[#C96F43] text-left truncate"
                                  >
                                    {alert.title}
                                  </button>
                                ) : (
                                  <span className="text-xs font-semibold text-[#1A1D1A] dark:text-[#F2EFE9] truncate">
                                    {alert.title}
                                  </span>
                                )}
                              </div>
                              <p className="text-[11px] font-mono tabular-nums text-[#555B55] dark:text-[#9FA6A0]">
                                {detailParts.join(' · ')}
                              </p>
                            </div>

                            <div className="flex items-center gap-1.5 shrink-0">
                              {snoozeKind && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setSnoozeTarget(
                                      isSnoozePickerOpen
                                        ? null
                                        : { kind: snoozeKind, id: snoozeItemId, key: alert.id }
                                    );
                                    setCustomSnoozeDate(computeSnoozeUntilDate(todayIso, 14));
                                  }}
                                  title={
                                    snoozeKind === 'plan'
                                      ? 'Snooze reminder across devices'
                                      : 'Snooze alert on this device'
                                  }
                                  aria-label={`Snooze ${alert.title}`}
                                  className={`min-h-[26px] min-w-[26px] inline-flex items-center justify-center px-1.5 rounded border text-[10px] font-medium transition-colors ${
                                    isSnoozePickerOpen
                                      ? 'border-[#C96F43] bg-[#C96F43]/15 text-[#C96F43]'
                                      : 'border-[#D4CEC2] dark:border-[#343A35] bg-[#F7F5F0] dark:bg-[#242825] text-[#555B55] dark:text-[#9FA6A0] hover:border-[#87968D] hover:text-[#1A1D1A] dark:hover:text-[#F2EFE9]'
                                  }`}
                                >
                                  <AlarmClock className="w-3 h-3" />
                                </button>
                              )}
                              <span
                                className={`px-2 py-0.5 rounded border text-[10px] font-semibold whitespace-nowrap shrink-0 ${statusStyle}`}
                              >
                                {statusLabel}
                              </span>
                            </div>
                          </div>

                          {isSnoozePickerOpen && snoozeKind && (
                            <div className="rounded-md border border-[#C96F43]/40 bg-[#F7F5F0] dark:bg-[#242825] p-2 flex flex-wrap items-center gap-1.5 text-[11px]">
                              <span className="font-medium text-[#555B55] dark:text-[#9FA6A0]">
                                Snooze:
                              </span>
                              <button
                                type="button"
                                onClick={() =>
                                  void handleSnoozeReminder(
                                    snoozeKind,
                                    snoozeItemId,
                                    computeSnoozeUntilDate(todayIso, 7)
                                  )
                                }
                                className="min-h-[28px] px-2 rounded border border-[#D4CEC2] dark:border-[#343A35] hover:border-[#C96F43] font-mono font-semibold text-[#1A1D1A] dark:text-[#F2EFE9]"
                              >
                                +7d
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  void handleSnoozeReminder(
                                    snoozeKind,
                                    snoozeItemId,
                                    computeSnoozeUntilDate(todayIso, 30)
                                  )
                                }
                                className="min-h-[28px] px-2 rounded border border-[#D4CEC2] dark:border-[#343A35] hover:border-[#C96F43] font-mono font-semibold text-[#1A1D1A] dark:text-[#F2EFE9]"
                              >
                                +30d
                              </button>
                              <IsoDateInput
                                ariaLabel="Custom snooze date (yyyy-mm-dd)"
                                value={customSnoozeDate}
                                onChange={setCustomSnoozeDate}
                                className="h-7 w-28 rounded border border-[#D4CEC2] dark:border-[#343A35] bg-[#FFFFFF] dark:bg-[#1E211F] px-1.5 text-[11px] font-mono text-[#1A1D1A] dark:text-[#F2EFE9]"
                              />
                              <button
                                type="button"
                                disabled={!customSnoozeDate || customSnoozeDate <= todayIso}
                                onClick={() =>
                                  void handleSnoozeReminder(
                                    snoozeKind,
                                    snoozeItemId,
                                    customSnoozeDate
                                  )
                                }
                                className="min-h-[28px] px-2 rounded bg-[#C96F43] hover:bg-[#B05B32] disabled:opacity-45 text-white font-semibold"
                              >
                                Set
                              </button>
                              <button
                                type="button"
                                onClick={() => setSnoozeTarget(null)}
                                className="min-h-[28px] px-1.5 text-[#555B55] dark:text-[#9FA6A0]"
                              >
                                Cancel
                              </button>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
          )}

          {/* Collapsible Snoozed Reminders Drawer (Maintenance Plans, Tire/Wear Alerts & Checklists) */}
          {totalSnoozedCount > 0 && (
            <div className="rounded-lg border border-[#D4CEC2] dark:border-[#343A35] bg-[#EBE7DF]/50 dark:bg-[#181A18]/50">
              <button
                type="button"
                onClick={() => setShowSnoozedDrawer((prev) => !prev)}
                aria-expanded={showSnoozedDrawer}
                className="w-full min-h-[38px] px-3.5 py-2 flex items-center justify-between gap-2 text-xs font-semibold text-[#555B55] dark:text-[#9FA6A0] hover:text-[#1A1D1A] dark:hover:text-[#F2EFE9] transition-colors"
              >
                <span className="inline-flex items-center gap-1.5">
                  <AlarmClock className="w-3.5 h-3.5 text-[#87968D]" />
                  <span>Snoozed ({totalSnoozedCount})</span>
                </span>
                {showSnoozedDrawer ? (
                  <ChevronUp className="w-4 h-4 shrink-0" />
                ) : (
                  <ChevronDown className="w-4 h-4 shrink-0" />
                )}
              </button>

              {showSnoozedDrawer && (
                <div className="px-3.5 pb-3 pt-1 border-t border-[#D4CEC2]/70 dark:border-[#343A35]/70 divide-y divide-[#D4CEC2]/60 dark:divide-[#343A35]/60">
                  {snoozedMaintenanceAlerts.map((alert) => {
                    const isPlanSnooze = Boolean(alert.planItemId);
                    const sourceDesc =
                      alert.source === 'tire_age'
                        ? 'Tire age'
                        : alert.source === 'tire_wear'
                        ? 'Tire wear'
                        : alert.source === 'tire_rotation'
                        ? 'Tire rotation'
                        : alert.source === 'wear_item'
                        ? 'Wear / battery item'
                        : 'Maintenance plan';
                    return (
                      <div
                        key={`snoozed-${alert.id}`}
                        className="py-2 first:pt-1.5 last:pb-0 flex items-center justify-between gap-2 text-xs"
                      >
                        <div className="min-w-0">
                          <p className="font-medium text-[#1A1D1A] dark:text-[#F2EFE9] truncate">
                            {alert.title}
                            <span className="ml-1.5 text-[11px] font-normal text-[#555B55] dark:text-[#9FA6A0]">
                              · {alert.vehicleName}
                            </span>
                          </p>
                          <p className="text-[11px] font-mono tabular-nums text-[#555B55] dark:text-[#9FA6A0]">
                            {sourceDesc} · Snoozed until {alert.snoozedUntil}
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() =>
                            void handleUnsnoozeReminder(
                              isPlanSnooze ? 'plan' : 'local',
                              isPlanSnooze ? alert.planItemId! : alert.id
                            )
                          }
                          className="min-h-[30px] px-2.5 rounded-md border border-[#D4CEC2] dark:border-[#343A35] bg-[#F7F5F0] dark:bg-[#242825] hover:border-[#C96F43] text-[11px] font-semibold text-[#1A1D1A] dark:text-[#F2EFE9] inline-flex items-center gap-1 shrink-0"
                        >
                          <RotateCcw className="w-3 h-3 text-[#C96F43]" />
                          Un-snooze
                        </button>
                      </div>
                    );
                  })}
                  {snoozedChecklistItems.map((chk) => (
                    <div
                      key={`snoozed-chk-${chk.templateId}`}
                      className="py-2 first:pt-1.5 last:pb-0 flex items-center justify-between gap-2 text-xs"
                    >
                      <div className="min-w-0">
                        <p className="font-medium text-[#1A1D1A] dark:text-[#F2EFE9] truncate">
                          {chk.title}
                          <span className="ml-1.5 text-[11px] font-normal text-[#555B55] dark:text-[#9FA6A0]">
                            · {chk.assetNames.join(', ')}
                          </span>
                        </p>
                        <p className="text-[11px] font-mono tabular-nums text-[#555B55] dark:text-[#9FA6A0]">
                          Inspection checklist · Snoozed until {chk.snoozedUntil}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => void handleUnsnoozeReminder('checklist', chk.templateId)}
                        className="min-h-[30px] px-2.5 rounded-md border border-[#D4CEC2] dark:border-[#343A35] bg-[#F7F5F0] dark:bg-[#242825] hover:border-[#C96F43] text-[11px] font-semibold text-[#1A1D1A] dark:text-[#F2EFE9] inline-flex items-center gap-1 shrink-0"
                      >
                        <RotateCcw className="w-3 h-3 text-[#C96F43]" />
                        Un-snooze
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </section>
      )}

      {/* Towing vs. Unloaded Economy Range & Trip Pace Summary */}
      {!isTrailerActive && (kpis.fuelEconomyPointsCount > 0 || kpis.fillUpCount > 0) && (
        <section
          aria-label="Towing economy and trip pace summary"
          className="grid grid-cols-1 xl:grid-cols-12 gap-4 sm:gap-5"
        >
          {/* Driving Condition Economy Range (Unloaded / Towing / Off-Road) */}
          <div className="xl:col-span-7 rounded-xl bg-[#F7F5F0] dark:bg-[#242825] border border-[#D4CEC2] dark:border-[#343A35] p-4 sm:p-5">
            <div className="flex items-center justify-between gap-2 mb-3.5">
              <div>
                <h2 className="text-sm sm:text-base font-semibold text-[#1A1D1A] dark:text-[#F2EFE9]">
                  Economy by Driving Condition (L/100km)
                </h2>
                <p className="text-xs text-[#555B55] dark:text-[#9FA6A0] mt-0.5">
                  Min, distance-weighted average, and max full-tank consumption
                </p>
              </div>
              <Gauge className="w-4 h-4 text-[#87968D] shrink-0 hidden sm:block" />
            </div>

            <div
              className={`grid grid-cols-1 gap-3 ${
                kpis.offRoadSpanCount > 0 ? 'sm:grid-cols-3' : 'sm:grid-cols-2'
              }`}
            >
              {/* Not Towing (Unloaded) */}
              <div className="rounded-lg border border-[#D4CEC2] dark:border-[#343A35] bg-[#EBE7DF]/50 dark:bg-[#181A18]/50 p-3.5">
                <div className="flex items-center justify-between gap-2 pb-2 mb-2.5 border-b border-[#D4CEC2]/70 dark:border-[#343A35]/70">
                  <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#1A1D1A] dark:text-[#F2EFE9]">
                    <span className="w-2 h-2 rounded-full bg-[#87968D]" />
                    Unloaded
                  </span>
                  <span className="text-[11px] font-mono tabular-nums text-[#555B55] dark:text-[#9FA6A0]">
                    {kpis.unloadedSpanCount} {kpis.unloadedSpanCount === 1 ? 'span' : 'spans'}
                  </span>
                </div>
                <div className="grid grid-cols-3 gap-2 font-mono tabular-nums">
                  <div>
                    <span className="block font-sans text-[11px] text-[#555B55] dark:text-[#9FA6A0]">
                      Min
                    </span>
                    <span className="text-base sm:text-lg font-semibold text-[#1A1D1A] dark:text-[#F2EFE9]">
                      {kpis.unloadedMinLPer100Km !== null
                        ? kpis.unloadedMinLPer100Km.toFixed(1)
                        : '—'}
                    </span>
                  </div>
                  <div>
                    <span className="block font-sans text-[11px] text-[#555B55] dark:text-[#9FA6A0]">
                      Avg
                    </span>
                    <span className="text-base sm:text-lg font-bold text-[#87968D]">
                      {kpis.unloadedLPer100Km !== null
                        ? kpis.unloadedLPer100Km.toFixed(1)
                        : '—'}
                    </span>
                  </div>
                  <div>
                    <span className="block font-sans text-[11px] text-[#555B55] dark:text-[#9FA6A0]">
                      Max
                    </span>
                    <span className="text-base sm:text-lg font-semibold text-[#1A1D1A] dark:text-[#F2EFE9]">
                      {kpis.unloadedMaxLPer100Km !== null
                        ? kpis.unloadedMaxLPer100Km.toFixed(1)
                        : '—'}
                    </span>
                  </div>
                </div>
                {kpis.unloadedLPer100Km !== null && (
                  <p className="text-[11px] font-mono tabular-nums text-[#555B55] dark:text-[#9FA6A0] mt-2">
                    {lPer100KmToMpgUs(kpis.unloadedLPer100Km).toFixed(1)} MPG (US) avg
                  </p>
                )}
              </div>

              {/* Towing */}
              <div className="rounded-lg border border-[#D4CEC2] dark:border-[#343A35] bg-[#EBE7DF]/50 dark:bg-[#181A18]/50 p-3.5">
                <div className="flex items-center justify-between gap-2 pb-2 mb-2.5 border-b border-[#D4CEC2]/70 dark:border-[#343A35]/70">
                  <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#1A1D1A] dark:text-[#F2EFE9]">
                    <Truck className="w-3.5 h-3.5 text-[#C96F43]" />
                    Towing
                  </span>
                  <span className="text-[11px] font-mono tabular-nums text-[#555B55] dark:text-[#9FA6A0]">
                    {kpis.towingSpanCount} {kpis.towingSpanCount === 1 ? 'span' : 'spans'}
                  </span>
                </div>
                <div className="grid grid-cols-3 gap-2 font-mono tabular-nums">
                  <div>
                    <span className="block font-sans text-[11px] text-[#555B55] dark:text-[#9FA6A0]">
                      Min
                    </span>
                    <span className="text-base sm:text-lg font-semibold text-[#1A1D1A] dark:text-[#F2EFE9]">
                      {kpis.towingMinLPer100Km !== null
                        ? kpis.towingMinLPer100Km.toFixed(1)
                        : '—'}
                    </span>
                  </div>
                  <div>
                    <span className="block font-sans text-[11px] text-[#555B55] dark:text-[#9FA6A0]">
                      Avg
                    </span>
                    <span className="text-base sm:text-lg font-bold text-[#C96F43]">
                      {kpis.towingLPer100Km !== null ? kpis.towingLPer100Km.toFixed(1) : '—'}
                    </span>
                  </div>
                  <div>
                    <span className="block font-sans text-[11px] text-[#555B55] dark:text-[#9FA6A0]">
                      Max
                    </span>
                    <span className="text-base sm:text-lg font-semibold text-[#1A1D1A] dark:text-[#F2EFE9]">
                      {kpis.towingMaxLPer100Km !== null
                        ? kpis.towingMaxLPer100Km.toFixed(1)
                        : '—'}
                    </span>
                  </div>
                </div>
                {kpis.towingLPer100Km !== null && (
                  <p className="text-[11px] font-mono tabular-nums text-[#555B55] dark:text-[#9FA6A0] mt-2">
                    {lPer100KmToMpgUs(kpis.towingLPer100Km).toFixed(1)} MPG (US) avg
                  </p>
                )}
              </div>

              {/* Off-Road (shown when logged) */}
              {kpis.offRoadSpanCount > 0 && (
                <div className="rounded-lg border border-[#D4CEC2] dark:border-[#343A35] bg-[#EBE7DF]/50 dark:bg-[#181A18]/50 p-3.5">
                  <div className="flex items-center justify-between gap-2 pb-2 mb-2.5 border-b border-[#D4CEC2]/70 dark:border-[#343A35]/70">
                    <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#1A1D1A] dark:text-[#F2EFE9]">
                      <Mountain className="w-3.5 h-3.5 text-[#4B6B7A]" />
                      Off-Road
                    </span>
                    <span className="text-[11px] font-mono tabular-nums text-[#555B55] dark:text-[#9FA6A0]">
                      {kpis.offRoadSpanCount} {kpis.offRoadSpanCount === 1 ? 'span' : 'spans'}
                    </span>
                  </div>
                  <div className="grid grid-cols-3 gap-2 font-mono tabular-nums">
                    <div>
                      <span className="block font-sans text-[11px] text-[#555B55] dark:text-[#9FA6A0]">
                        Min
                      </span>
                      <span className="text-base sm:text-lg font-semibold text-[#1A1D1A] dark:text-[#F2EFE9]">
                        {kpis.offRoadMinLPer100Km !== null
                          ? kpis.offRoadMinLPer100Km.toFixed(1)
                          : '—'}
                      </span>
                    </div>
                    <div>
                      <span className="block font-sans text-[11px] text-[#555B55] dark:text-[#9FA6A0]">
                        Avg
                      </span>
                      <span className="text-base sm:text-lg font-bold text-[#4B6B7A]">
                        {kpis.offRoadLPer100Km !== null ? kpis.offRoadLPer100Km.toFixed(1) : '—'}
                      </span>
                    </div>
                    <div>
                      <span className="block font-sans text-[11px] text-[#555B55] dark:text-[#9FA6A0]">
                        Max
                      </span>
                      <span className="text-base sm:text-lg font-semibold text-[#1A1D1A] dark:text-[#F2EFE9]">
                        {kpis.offRoadMaxLPer100Km !== null
                          ? kpis.offRoadMaxLPer100Km.toFixed(1)
                          : '—'}
                      </span>
                    </div>
                  </div>
                  {kpis.offRoadLPer100Km !== null && (
                    <p className="text-[11px] font-mono tabular-nums text-[#555B55] dark:text-[#9FA6A0] mt-2">
                      {lPer100KmToMpgUs(kpis.offRoadLPer100Km).toFixed(1)} MPG (US) avg
                    </p>
                  )}
                </div>
              )}
            </div>
          </div>

          {/* Fuel & Trip Pace Summary Stats */}
          <div className="xl:col-span-5 rounded-xl bg-[#F7F5F0] dark:bg-[#242825] border border-[#D4CEC2] dark:border-[#343A35] p-4 sm:p-5 flex flex-col justify-between">
            <div className="mb-3.5">
              <h2 className="text-sm sm:text-base font-semibold text-[#1A1D1A] dark:text-[#F2EFE9]">
                Fuel &amp; Trip Pace
              </h2>
              <p className="text-xs text-[#555B55] dark:text-[#9FA6A0] mt-0.5">
                Volume, fill-up averages, and daily operating cadence
              </p>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 gap-x-4 gap-y-3.5 font-mono tabular-nums">
              <div>
                <span className="block font-sans text-[11px] text-[#555B55] dark:text-[#9FA6A0]">
                  Total Litres
                </span>
                <span className="text-base font-semibold text-[#1A1D1A] dark:text-[#F2EFE9]">
                  {formatNumber(kpis.totalLitres, 2)} L
                </span>
              </div>
              <div>
                <span className="block font-sans text-[11px] text-[#555B55] dark:text-[#9FA6A0]">
                  Total Fill-Ups
                </span>
                <span className="text-base font-semibold text-[#1A1D1A] dark:text-[#F2EFE9]">
                  {formatNumber(kpis.fillUpCount)}
                </span>
              </div>
              <div>
                <span className="block font-sans text-[11px] text-[#555B55] dark:text-[#9FA6A0]">
                  Avg / Fill-Up
                </span>
                <span className="text-base font-semibold text-[#1A1D1A] dark:text-[#F2EFE9]">
                  {kpis.avgCostPerFillUp !== null ? formatCurrency(kpis.avgCostPerFillUp) : '—'}
                </span>
              </div>
              <div>
                <span className="block font-sans text-[11px] text-[#555B55] dark:text-[#9FA6A0]">
                  Total Days
                </span>
                <span className="text-base font-semibold text-[#1A1D1A] dark:text-[#F2EFE9]">
                  {kpis.trackedDays > 0 ? formatNumber(kpis.trackedDays) : '—'}
                </span>
              </div>
              <div>
                <span className="block font-sans text-[11px] text-[#555B55] dark:text-[#9FA6A0]">
                  Fuel / Day
                </span>
                <span className="text-base font-semibold text-[#1A1D1A] dark:text-[#F2EFE9]">
                  {kpis.fuelCostPerDay !== null ? formatCurrency(kpis.fuelCostPerDay) : '—'}
                </span>
              </div>
              <div>
                <span className="block font-sans text-[11px] text-[#555B55] dark:text-[#9FA6A0]">
                  km / Day
                </span>
                <span className="text-base font-semibold text-[#1A1D1A] dark:text-[#F2EFE9]">
                  {kpis.kmPerDay !== null ? `${formatNumber(kpis.kmPerDay, 1)}` : '—'}
                </span>
              </div>
            </div>
          </div>
        </section>
      )}

      {/* Below-the-Fold Interactive Recharts Analytics (streamed lazily after KPI paint) */}
      <Suspense fallback={<ViewLoadingSkeleton variant="section" />}>
        <DashboardAnalyticsCharts
          expenses={expenses}
          vehicles={vehicles}
          activeVehicle={activeVehicle}
          isTrailerActive={isTrailerActive}
          onQuickAdd={onQuickAdd}
          chartMode={chartMode}
          onChartModeChange={setChartMode}
          fuelEconomyPoints={fuelEconomyPoints}
          cumulativeCostSeries={cumulativeCostSeries}
          monthlyData={monthlyData}
          amortizeCoverage={filters.amortizeCoverage}
          theme={theme}
        />
      </Suspense>

      {/* Secondary Row: Cost Breakdown + Active Vehicle/Trailer Mileage & Cost Profile */}
      <section className="grid grid-cols-1 xl:grid-cols-12 gap-5">
        <div className="xl:col-span-5 rounded-xl bg-[#F7F5F0] dark:bg-[#242825] border border-[#D4CEC2] dark:border-[#343A35] p-4 sm:p-5">
          <div className="mb-4">
            <h2 className="text-base font-semibold text-[#1A1D1A] dark:text-[#F2EFE9]">
              Cost Breakdown
            </h2>
            <p className="text-xs text-[#555B55] dark:text-[#9FA6A0] mt-0.5">
              Share of total spend by expense category
            </p>
          </div>
          <Suspense fallback={<ViewLoadingSkeleton variant="section" />}>
            <CostBreakdownChart data={categoryData} totalSpend={kpis.totalSpend} />
          </Suspense>
        </div>

        {/* Active Vehicle / Trailer Lifetime Mileage & Operating Breakdown */}
        <div className="xl:col-span-7 rounded-xl bg-[#F7F5F0] dark:bg-[#242825] border border-[#D4CEC2] dark:border-[#343A35] p-4 sm:p-5 flex flex-col justify-between gap-4">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h2 className="text-base font-semibold text-[#1A1D1A] dark:text-[#F2EFE9]">
                {activeVehicle
                  ? `${activeVehicle.name} — ${
                      isTrailerActive ? 'Towing & Operating Profile' : 'Operating Profile'
                    }`
                  : 'Operating Profile'}
              </h2>
              <p className="text-xs text-[#555B55] dark:text-[#9FA6A0] mt-0.5">
                {isTrailerActive
                  ? 'Cumulative towed mileage, off-road towing, and operating spend for this trailer'
                  : 'Cumulative driving condition split and spend efficiency for the active vehicle'}
              </p>
            </div>
            {onOpenReport && activeVehicle && (
              <button
                type="button"
                onClick={() => onOpenReport(activeVehicle.id)}
                className="min-h-[34px] px-3 py-1.5 rounded-lg border border-[#D4CEC2] dark:border-[#343A35] hover:border-[#87968D] text-xs font-semibold text-[#1A1D1A] dark:text-[#F2EFE9] whitespace-nowrap shrink-0"
              >
                Full Report
              </button>
            )}
          </div>

          {isTrailerActive && activeTrailerSummary && activeVehicle ? (
            <div className="space-y-3">
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 font-mono tabular-nums">
                <div className="rounded-lg border border-[#D4CEC2] dark:border-[#343A35] bg-[#EBE7DF]/50 dark:bg-[#181A18]/50 p-3">
                  <span className="block font-sans text-[11px] text-[#555B55] dark:text-[#9FA6A0]">
                    Total Towed
                  </span>
                  <span className="text-base font-bold text-[#C96F43] mt-1 block">
                    {formatNumber(activeLatestOdometer)} km
                  </span>
                </div>
                <div className="rounded-lg border border-[#D4CEC2] dark:border-[#343A35] bg-[#EBE7DF]/50 dark:bg-[#181A18]/50 p-3">
                  <span className="block font-sans text-[11px] text-[#555B55] dark:text-[#9FA6A0]">
                    Paved Towed
                  </span>
                  <span className="text-base font-bold text-[#87968D] mt-1 block">
                    {formatNumber(
                      Math.max(
                        0,
                        activeTrailerSummary.totalKm - activeTrailerSummary.offRoadDistanceKm
                      )
                    )}{' '}
                    km
                  </span>
                </div>
                <div className="rounded-lg border border-[#D4CEC2] dark:border-[#343A35] bg-[#EBE7DF]/50 dark:bg-[#181A18]/50 p-3">
                  <span className="block font-sans text-[11px] text-[#555B55] dark:text-[#9FA6A0]">
                    Off-Road Towed
                  </span>
                  <span className="text-base font-bold text-[#4B6B7A] mt-1 block">
                    {formatNumber(activeTrailerSummary.offRoadDistanceKm)} km
                  </span>
                </div>
                <div className="rounded-lg border border-[#D4CEC2] dark:border-[#343A35] bg-[#EBE7DF]/50 dark:bg-[#181A18]/50 p-3">
                  <span className="block font-sans text-[11px] text-[#555B55] dark:text-[#9FA6A0]">
                    Linked Trips
                  </span>
                  <span className="text-base font-bold text-[#1A1D1A] dark:text-[#F2EFE9] mt-1 block">
                    {activeTrailerSummary.tripCount}
                  </span>
                </div>
              </div>
              <TrailerMileageHistoryPanel
                trailer={activeVehicle}
                trips={trips}
                expenses={expenses}
                vehicles={vehicles}
                onOpenTrip={onOpenTrip}
                onEditExpense={onEditExpense}
              />
            </div>
          ) : activeMileageBreakdown ? (
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 font-mono tabular-nums">
              <div className="rounded-lg border border-[#D4CEC2] dark:border-[#343A35] bg-[#EBE7DF]/50 dark:bg-[#181A18]/50 p-3">
                <span className="block font-sans text-[11px] text-[#555B55] dark:text-[#9FA6A0]">
                  Tracked Lifetime
                </span>
                <span className="text-base font-bold text-[#1A1D1A] dark:text-[#F2EFE9] mt-1 block">
                  {formatNumber(activeMileageBreakdown.totalTrackedKm)} km
                </span>
              </div>
              <div className="rounded-lg border border-[#D4CEC2] dark:border-[#343A35] bg-[#EBE7DF]/50 dark:bg-[#181A18]/50 p-3">
                <span className="block font-sans text-[11px] text-[#555B55] dark:text-[#9FA6A0]">
                  Paved Unladen
                </span>
                <span className="text-base font-bold text-[#87968D] mt-1 block">
                  {formatNumber(activeMileageBreakdown.pavedUnladenKm)} km
                </span>
              </div>
              <div className="rounded-lg border border-[#D4CEC2] dark:border-[#343A35] bg-[#EBE7DF]/50 dark:bg-[#181A18]/50 p-3">
                <span className="block font-sans text-[11px] text-[#555B55] dark:text-[#9FA6A0]">
                  Towing Mileage
                </span>
                <span className="text-base font-bold text-[#C96F43] mt-1 block">
                  {formatNumber(activeMileageBreakdown.towingKm)} km
                </span>
              </div>
              <div className="rounded-lg border border-[#D4CEC2] dark:border-[#343A35] bg-[#EBE7DF]/50 dark:bg-[#181A18]/50 p-3">
                <span className="block font-sans text-[11px] text-[#555B55] dark:text-[#9FA6A0]">
                  Off-Road / 4x4
                </span>
                <span className="text-base font-bold text-[#4B6B7A] mt-1 block">
                  {formatNumber(activeMileageBreakdown.offRoadKm)} km
                </span>
              </div>
            </div>
          ) : null}

          <div
            className={`grid grid-cols-2 ${
              isTrailerActive ? 'sm:grid-cols-3' : 'sm:grid-cols-4'
            } gap-3 pt-3 border-t border-[#D4CEC2]/70 dark:border-[#343A35]/70 font-mono tabular-nums text-xs`}
          >
            {!isTrailerActive && (
              <div>
                <span className="block font-sans text-[11px] text-[#555B55] dark:text-[#9FA6A0]">
                  Fuel Spend
                </span>
                <span className="text-sm font-semibold text-[#1A1D1A] dark:text-[#F2EFE9]">
                  {formatCurrency(kpis.fuelSpend)}
                </span>
              </div>
            )}
            <div>
              <span className="block font-sans text-[11px] text-[#555B55] dark:text-[#9FA6A0]">
                Maintenance
              </span>
              <span className="text-sm font-semibold text-[#1A1D1A] dark:text-[#F2EFE9]">
                {formatCurrency(kpis.maintenanceSpend)}
              </span>
            </div>
            <div>
              <span className="block font-sans text-[11px] text-[#555B55] dark:text-[#9FA6A0]">
                Insurance
              </span>
              <span className="text-sm font-semibold text-[#1A1D1A] dark:text-[#F2EFE9]">
                {formatCurrency(kpis.insuranceSpend)}
              </span>
            </div>
            <div>
              <span className="block font-sans text-[11px] text-[#555B55] dark:text-[#9FA6A0]">
                Operating / Other
              </span>
              <span className="text-sm font-semibold text-[#1A1D1A] dark:text-[#F2EFE9]">
                {formatCurrency(kpis.operatingSpend)}
              </span>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
};
