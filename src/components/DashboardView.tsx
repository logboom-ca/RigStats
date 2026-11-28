import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Bell,
  BellOff,
  BellRing,
  CalendarRange,
  CheckCircle2,
  CircleDot,
  ClipboardCheck,
  Clock,
  Gauge,
  Plus,
  ShieldCheck,
  SlidersHorizontal,
  Truck,
  Wrench,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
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
  calculateFuelEconomySeries,
  calculateKpis,
  calculateMonthlyOperatingCosts,
  calculateUpcomingMaintenanceAlerts,
  calculateVehicleComparison,
  filterExpenses,
  formatCurrency,
  formatNumber,
  getAvailableYears,
  getDateRangeBounds,
} from '../utils/calculations';
import { FuelEconomyChart } from './charts/FuelEconomyChart';
import { MonthlyCostsChart } from './charts/MonthlyCostsChart';
import { CostBreakdownChart } from './charts/CostBreakdownChart';
import {
  CATEGORY_META,
  type DashboardFilters,
  type DateRangePreset,
  type Expense,
  type ExpenseType,
  type MaintenanceAlertItem,
  type VehicleReportTab,
} from '../types';

interface DashboardViewProps {
  onQuickAdd: () => void;
  onEditExpense?: (expense: Expense) => void;
  onOpenReport?: (vehicleId?: string, tab?: VehicleReportTab) => void;
}

export const DashboardView: React.FC<DashboardViewProps> = ({
  onQuickAdd,
  onEditExpense,
  onOpenReport,
}) => {
  const { vehicles, expenses, tireSets, tireEvents, maintenancePlans, dataLoading, pushToast } =
    useApp();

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

  const filteredExpenses = useMemo(
    () => filterExpenses(expenses, filters),
    [expenses, filters]
  );

  const dateBounds = useMemo(
    () => getDateRangeBounds(filters.dateRange, filters.specificYear),
    [filters.dateRange, filters.specificYear]
  );

  const scopedAllExpenses = useMemo(() => {
    if (filters.vehicleScope !== 'all' && filters.vehicleScope !== 'compare') {
      return expenses.filter((e) => e.vehicleId === filters.vehicleScope);
    }
    return expenses;
  }, [expenses, filters.vehicleScope]);

  const kpis = useMemo(
    () => calculateKpis(filteredExpenses, expenses, vehicles, filters),
    [filteredExpenses, expenses, vehicles, filters]
  );

  const fuelEconomyPoints = useMemo(
    () => calculateFuelEconomySeries(scopedAllExpenses, vehicles, dateBounds),
    [scopedAllExpenses, vehicles, dateBounds]
  );

  const monthlyData = useMemo(
    () => calculateMonthlyOperatingCosts(expenses, filters),
    [expenses, filters]
  );

  const categoryData = useMemo(
    () => calculateCategoryBreakdown(filteredExpenses),
    [filteredExpenses]
  );

  const comparisonRows = useMemo(
    () => calculateVehicleComparison(expenses, vehicles, filters),
    [expenses, vehicles, filters]
  );

  const maintenanceAlerts = useMemo(
    () =>
      calculateUpcomingMaintenanceAlerts(
        vehicles,
        expenses,
        tireSets,
        tireEvents,
        filters.vehicleScope,
        undefined,
        maintenancePlans
      ),
    [vehicles, expenses, tireSets, tireEvents, filters.vehicleScope, maintenancePlans]
  );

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
          {/* Vehicle Scope Selector — horizontal scroll on mobile, inline on tablet/desktop */}
          <div className="flex items-center gap-1 p-1 rounded-lg bg-[#E3DED4] dark:bg-[#1E211F] overflow-x-auto max-w-full">
            <button
              type="button"
              onClick={() => setFilters((f) => ({ ...f, vehicleScope: 'all' }))}
              className={`min-h-[36px] sm:min-h-[32px] px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                filters.vehicleScope === 'all'
                  ? 'bg-[#F7F5F0] dark:bg-[#242825] text-[#1A1D1A] dark:text-[#F2EFE9] shadow-xs'
                  : 'text-[#555B55] dark:text-[#9FA6A0] hover:text-[#1A1D1A] dark:hover:text-[#F2EFE9]'
              }`}
            >
              All Vehicles
            </button>
            {vehicles.map((v) => (
              <button
                key={v.id}
                type="button"
                onClick={() => setFilters((f) => ({ ...f, vehicleScope: v.id }))}
                className={`min-h-[36px] sm:min-h-[32px] px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 inline-flex items-center gap-1.5 ${
                  filters.vehicleScope === v.id
                    ? 'bg-[#F7F5F0] dark:bg-[#242825] text-[#1A1D1A] dark:text-[#F2EFE9] shadow-xs'
                    : 'text-[#555B55] dark:text-[#9FA6A0] hover:text-[#1A1D1A] dark:hover:text-[#F2EFE9]'
                }`}
              >
                <span
                  className="w-2 h-2 rounded-full shrink-0"
                  style={{ backgroundColor: v.color }}
                />
                <span>{v.name}</span>
              </button>
            ))}
            {vehicles.length >= 2 && (
              <button
                type="button"
                onClick={() => setFilters((f) => ({ ...f, vehicleScope: 'compare' }))}
                className={`min-h-[36px] sm:min-h-[32px] px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  filters.vehicleScope === 'compare'
                    ? 'bg-[#C96F43] text-white'
                    : 'text-[#555B55] dark:text-[#9FA6A0] hover:text-[#1A1D1A] dark:hover:text-[#F2EFE9]'
                }`}
              >
                Side-by-Side
              </button>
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
            {(['fuel', 'maintenance', 'insurance', 'operating'] as ExpenseType[]).map((cat) => {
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
                    style={{ backgroundColor: CATEGORY_META[cat].color, opacity: active ? 1 : 0.35 }}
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

      {/* 5 KPI Summary Cards — Mobile: 1 hero + 2x2 | Tablet: 3 + 2 | Desktop: 5 across */}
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
            {kpis.towingLPer100Km !== null
              ? `Unloaded ${kpis.unloadedLPer100Km?.toFixed(1) ?? '—'} · Tow ${kpis.towingLPer100Km.toFixed(1)}`
              : `${kpis.fuelEconomyPointsCount} full-tank spans`}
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
            {kpis.fuelCostPerKm !== null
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

      {/* Upcoming Maintenance, Warranties & Tire Rotations Card */}
      {vehicles.length > 0 && (
        <section
          aria-label="Upcoming maintenance and warranties"
          className="rounded-xl bg-[#F7F5F0] dark:bg-[#242825] border border-[#D4CEC2] dark:border-[#343A35] p-4 sm:p-5 space-y-4"
        >
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
            <div className="flex items-start gap-2.5">
              <Wrench className="w-4 h-4 text-[#C96F43] shrink-0 mt-1" />
              <div>
                <h2 className="text-sm sm:text-base font-semibold text-[#1A1D1A] dark:text-[#F2EFE9]">
                  Upcoming Maintenance &amp; Warranties
                </h2>
                <p className="text-xs text-[#555B55] dark:text-[#9FA6A0] mt-0.5">
                  Compared against each vehicle&apos;s latest odometer &amp; today&apos;s date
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
                  onClick={() =>
                    onOpenReport(
                      filters.vehicleScope !== 'all' && filters.vehicleScope !== 'compare'
                        ? filters.vehicleScope
                        : undefined
                    )
                  }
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
              No service intervals or warranties scheduled yet. Apply a Manufacturer Maintenance
              Plan in Vehicle Report or add a due odometer / date on any Maintenance entry.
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
                      Current {formatNumber(group.latestOdometer)} km
                    </span>
                  </div>

                  <div className="divide-y divide-[#D4CEC2]/60 dark:divide-[#343A35]/60">
                    {group.items.map((alert) => {
                      const isWarranty = alert.source === 'warranty';
                      const isTireRot = alert.source === 'tire_rotation';
                      const isPlan = alert.source === 'plan';
                      const statusLabel =
                        alert.status === 'overdue'
                          ? isWarranty
                            ? 'Expired'
                            : 'Overdue'
                          : alert.status === 'due_soon'
                          ? isWarranty
                            ? 'Expiring Soon'
                            : 'Due Soon'
                          : isWarranty
                          ? 'Active'
                          : 'Scheduled';

                      const statusStyle =
                        alert.status === 'overdue'
                          ? 'text-[#B8432E] dark:text-[#F07E68] bg-[#B8432E]/10 border-[#B8432E]/30'
                          : alert.status === 'due_soon'
                          ? 'text-[#C96F43] bg-[#C96F43]/12 border-[#C96F43]/30'
                          : 'text-[#4E5E55] dark:text-[#B5C4BB] bg-[#87968D]/15 border-[#87968D]/30';

                      const detailParts: string[] = [];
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
                      if (alert.nextDueDate) {
                        const d = alert.daysUntilDue ?? 0;
                        detailParts.push(
                          d < 0
                            ? `Past due ${Math.abs(d)}d (${alert.nextDueDate})`
                            : d === 0
                            ? `Due today (${alert.nextDueDate})`
                            : `Due ${alert.nextDueDate} (${d}d)`
                        );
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
                          (isTireRot && onOpenReport) ||
                          (isPlan && onOpenReport)
                      );

                      return (
                        <div
                          key={alert.id}
                          className="py-2.5 first:pt-0.5 last:pb-0 flex items-start justify-between gap-2.5"
                        >
                          <div className="min-w-0 space-y-0.5">
                            <div className="flex items-center gap-1.5 min-w-0">
                              {isWarranty ? (
                                <ShieldCheck className="w-3.5 h-3.5 text-[#87968D] shrink-0" />
                              ) : isTireRot ? (
                                <CircleDot className="w-3.5 h-3.5 text-[#C96F43] shrink-0" />
                              ) : isPlan ? (
                                <ClipboardCheck className="w-3.5 h-3.5 text-[#C96F43] shrink-0" />
                              ) : (
                                <Wrench className="w-3.5 h-3.5 text-[#C96F43] shrink-0" />
                              )}
                              {clickable ? (
                                <button
                                  type="button"
                                  onClick={() => {
                                    if (isPlan && onOpenReport) {
                                      onOpenReport(alert.vehicleId, 'overview');
                                    } else if (isTireRot && onOpenReport) {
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

                          <span
                            className={`px-2 py-0.5 rounded border text-[10px] font-semibold whitespace-nowrap shrink-0 ${statusStyle}`}
                          >
                            {statusLabel}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {/* Towing vs. Unloaded Economy Range & Trip Pace Summary */}
      {(kpis.fuelEconomyPointsCount > 0 || kpis.fillUpCount > 0) && (
        <section
          aria-label="Towing economy and trip pace summary"
          className="grid grid-cols-1 xl:grid-cols-12 gap-4 sm:gap-5"
        >
          {/* Towing vs. Unloaded Min / Avg / Max L/100km */}
          <div className="xl:col-span-7 rounded-xl bg-[#F7F5F0] dark:bg-[#242825] border border-[#D4CEC2] dark:border-[#343A35] p-4 sm:p-5">
            <div className="flex items-center justify-between gap-2 mb-3.5">
              <div>
                <h2 className="text-sm sm:text-base font-semibold text-[#1A1D1A] dark:text-[#F2EFE9]">
                  Towing vs. Unloaded Economy (L/100km)
                </h2>
                <p className="text-xs text-[#555B55] dark:text-[#9FA6A0] mt-0.5">
                  Min, distance-weighted average, and max full-tank consumption
                </p>
              </div>
              <Gauge className="w-4 h-4 text-[#87968D] shrink-0 hidden sm:block" />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {/* Not Towing (Unloaded) */}
              <div className="rounded-lg border border-[#D4CEC2] dark:border-[#343A35] bg-[#EBE7DF]/50 dark:bg-[#181A18]/50 p-3.5">
                <div className="flex items-center justify-between gap-2 pb-2 mb-2.5 border-b border-[#D4CEC2]/70 dark:border-[#343A35]/70">
                  <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#1A1D1A] dark:text-[#F2EFE9]">
                    <span className="w-2 h-2 rounded-full bg-[#87968D]" />
                    Not Towing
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
              </div>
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

      {/* Primary Charts Row: Full width on Mobile/Tablet, 2-col on Desktop (>= 1280px) */}
      <section className="grid grid-cols-1 xl:grid-cols-2 gap-5">
        <div className="rounded-xl bg-[#F7F5F0] dark:bg-[#242825] border border-[#D4CEC2] dark:border-[#343A35] p-4 sm:p-5">
          <div className="mb-4">
            <h2 className="text-base font-semibold text-[#1A1D1A] dark:text-[#F2EFE9]">
              Fuel Economy Trend (L/100km)
            </h2>
            <p className="text-xs text-[#555B55] dark:text-[#9FA6A0] mt-0.5">
              Full-tank intervals with partial fills rolled forward · Lower is more efficient
            </p>
          </div>
          <FuelEconomyChart
            points={fuelEconomyPoints}
            vehicles={vehicles}
            showComparisonOverlay={
              filters.vehicleScope === 'all' || filters.vehicleScope === 'compare'
            }
          />
        </div>

        <div className="rounded-xl bg-[#F7F5F0] dark:bg-[#242825] border border-[#D4CEC2] dark:border-[#343A35] p-4 sm:p-5">
          <div className="mb-4">
            <h2 className="text-base font-semibold text-[#1A1D1A] dark:text-[#F2EFE9]">
              Monthly Operating Costs
            </h2>
            <p className="text-xs text-[#555B55] dark:text-[#9FA6A0] mt-0.5">
              Stacked CAD breakdown across Fuel, Maintenance, Insurance, and Operating
            </p>
          </div>
          <MonthlyCostsChart data={monthlyData} amortizeCoverage={filters.amortizeCoverage} />
        </div>
      </section>

      {/* Secondary Row: Full width on Mobile/Tablet, 12-col split on Desktop (>= 1280px) */}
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
          <CostBreakdownChart data={categoryData} totalSpend={kpis.totalSpend} />
        </div>

        {/* Vehicle Comparison: Stacked Cards on Mobile (< 640px), Full Table on Tablet & Desktop */}
        <div className="xl:col-span-7 rounded-xl bg-[#F7F5F0] dark:bg-[#242825] border border-[#D4CEC2] dark:border-[#343A35] p-4 sm:p-5">
          <div className="mb-4 flex items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-semibold text-[#1A1D1A] dark:text-[#F2EFE9]">
                Vehicle Comparison
              </h2>
              <p className="text-xs text-[#555B55] dark:text-[#9FA6A0] mt-0.5">
                Side-by-side efficiency and per-kilometre operating metrics
              </p>
            </div>
          </div>

          {/* Mobile Stacked Vehicle Comparison Cards (< 640px) */}
          <div className="sm:hidden divide-y divide-[#D4CEC2]/70 dark:divide-[#343A35]/70">
            {comparisonRows.map((row) => (
              <div key={row.vehicleId} className="py-3.5 first:pt-0 last:pb-0 space-y-2.5">
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <span
                      className="w-2.5 h-2.5 rounded-full shrink-0"
                      style={{ backgroundColor: row.color }}
                    />
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-[#1A1D1A] dark:text-[#F2EFE9] truncate">
                        {row.vehicleName}
                      </p>
                      <p className="text-[11px] font-mono tabular-nums text-[#555B55] dark:text-[#9FA6A0]">
                        {formatNumber(row.distanceKm)} km · {row.entryCount} logs
                      </p>
                    </div>
                  </div>
                  <div className="text-right font-mono tabular-nums shrink-0">
                    <p className="text-sm font-bold text-[#1A1D1A] dark:text-[#F2EFE9]">
                      {formatCurrency(row.totalSpend)}
                    </p>
                    <p className="text-[11px] text-[#555B55] dark:text-[#9FA6A0]">
                      {formatCurrency(row.annualizedCost)}/yr
                    </p>
                  </div>
                </div>

                <div className="grid grid-cols-3 gap-2 pt-1 text-xs font-mono tabular-nums">
                  <div className="rounded-lg bg-[#EBE7DF]/55 dark:bg-[#181A18]/55 px-2.5 py-2">
                    <span className="block font-sans text-[10px] text-[#555B55] dark:text-[#9FA6A0]">
                      Avg L/100km
                    </span>
                    <span className="font-semibold text-[#C96F43]">
                      {row.avgLPer100Km !== null ? row.avgLPer100Km.toFixed(1) : '—'}
                    </span>
                    {row.towingLPer100Km !== null && (
                      <span className="block text-[10px] text-[#555B55] dark:text-[#9FA6A0]">
                        Tow {row.towingLPer100Km.toFixed(1)}
                      </span>
                    )}
                  </div>
                  <div className="rounded-lg bg-[#EBE7DF]/55 dark:bg-[#181A18]/55 px-2.5 py-2">
                    <span className="block font-sans text-[10px] text-[#555B55] dark:text-[#9FA6A0]">
                      Fuel / km
                    </span>
                    <span className="font-semibold text-[#1A1D1A] dark:text-[#F2EFE9]">
                      {row.fuelCostPerKm !== null ? `$${row.fuelCostPerKm.toFixed(2)}` : '—'}
                    </span>
                  </div>
                  <div className="rounded-lg bg-[#EBE7DF]/55 dark:bg-[#181A18]/55 px-2.5 py-2">
                    <span className="block font-sans text-[10px] text-[#555B55] dark:text-[#9FA6A0]">
                      Total / km
                    </span>
                    <span className="font-semibold text-[#1A1D1A] dark:text-[#F2EFE9]">
                      {row.totalCostPerKm !== null ? `$${row.totalCostPerKm.toFixed(2)}` : '—'}
                    </span>
                  </div>
                </div>
              </div>
            ))}
          </div>

          {/* Tablet & Desktop Vehicle Comparison Table (>= 640px) */}
          <div className="hidden sm:block overflow-x-auto -mx-2 px-2">
            <table className="w-full text-left border-collapse text-xs sm:text-sm">
              <thead>
                <tr className="border-b border-[#D4CEC2] dark:border-[#343A35] text-xs font-medium text-[#555B55] dark:text-[#9FA6A0]">
                  <th className="py-2.5 pr-3">Vehicle</th>
                  <th className="py-2.5 px-2 text-right whitespace-nowrap">Total Spend</th>
                  <th className="py-2.5 px-2 text-right whitespace-nowrap">Annualized</th>
                  <th className="py-2.5 px-2 text-right whitespace-nowrap">Avg L/100km</th>
                  <th className="py-2.5 px-2 text-right whitespace-nowrap">Fuel $/km</th>
                  <th className="py-2.5 px-2 text-right whitespace-nowrap">Maint $/km</th>
                  <th className="py-2.5 pl-2 text-right whitespace-nowrap">Total $/km</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#D4CEC2]/70 dark:divide-[#343A35]/70">
                {comparisonRows.map((row) => (
                  <tr
                    key={row.vehicleId}
                    className="hover:bg-[#EBE7DF]/50 dark:hover:bg-[#1E211F]/60 transition-colors"
                  >
                    <td className="py-3 pr-3">
                      <div className="flex items-center gap-2">
                        <span
                          className="w-2.5 h-2.5 rounded-full shrink-0"
                          style={{ backgroundColor: row.color }}
                        />
                        <div>
                          <p className="font-semibold text-[#1A1D1A] dark:text-[#F2EFE9] whitespace-nowrap">
                            {row.vehicleName}
                          </p>
                          <p className="text-[11px] font-mono tabular-nums text-[#555B55] dark:text-[#9FA6A0]">
                            {formatNumber(row.distanceKm)} km · {row.entryCount} logs
                          </p>
                        </div>
                      </div>
                    </td>
                    <td className="py-3 px-2 text-right font-mono font-semibold tabular-nums text-[#1A1D1A] dark:text-[#F2EFE9] whitespace-nowrap">
                      {formatCurrency(row.totalSpend)}
                    </td>
                    <td className="py-3 px-2 text-right font-mono tabular-nums text-[#555B55] dark:text-[#9FA6A0] whitespace-nowrap">
                      {formatCurrency(row.annualizedCost)}
                    </td>
                    <td className="py-3 px-2 text-right font-mono tabular-nums whitespace-nowrap">
                      <span className="font-semibold text-[#C96F43]">
                        {row.avgLPer100Km !== null ? row.avgLPer100Km.toFixed(1) : '—'}
                      </span>
                      {row.towingLPer100Km !== null && (
                        <span className="block text-[10px] text-[#555B55] dark:text-[#9FA6A0]">
                          Tow {row.towingLPer100Km.toFixed(1)}
                        </span>
                      )}
                    </td>
                    <td className="py-3 px-2 text-right font-mono tabular-nums text-[#1A1D1A] dark:text-[#F2EFE9] whitespace-nowrap">
                      {row.fuelCostPerKm !== null ? `$${row.fuelCostPerKm.toFixed(2)}` : '—'}
                    </td>
                    <td className="py-3 px-2 text-right font-mono tabular-nums text-[#1A1D1A] dark:text-[#F2EFE9] whitespace-nowrap">
                      {row.maintenanceCostPerKm !== null
                        ? `$${row.maintenanceCostPerKm.toFixed(2)}`
                        : '—'}
                    </td>
                    <td className="py-3 pl-2 text-right font-mono font-semibold tabular-nums text-[#1A1D1A] dark:text-[#F2EFE9] whitespace-nowrap">
                      {row.totalCostPerKm !== null ? `$${row.totalCostPerKm.toFixed(2)}` : '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </section>
    </div>
  );
};
