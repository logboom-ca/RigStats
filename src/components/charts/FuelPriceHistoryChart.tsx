import React, { useMemo, useState } from 'react';
import {
  Area,
  CartesianGrid,
  ComposedChart,
  Line,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { TrendingDown, TrendingUp } from 'lucide-react';
import { useUiPreferences } from '../../context/SyncContext';
import { resolveCoordinatesOffline } from '../../data/locationCatalog';
import {
  calculateFuelPriceHistory,
  formatCurrency,
  formatPricePerLitre,
} from '../../utils/calculations';
import type {
  Expense,
  FuelGrade,
  FuelPricePoint,
  FuelPriceTimePeriod,
  Vehicle,
} from '../../types';

interface FuelPriceHistoryChartProps {
  expenses: Expense[];
  vehicles: Vehicle[];
  activeVehicle: Vehicle | null;
  onQuickAdd?: () => void;
}

const PERIOD_OPTIONS: { id: FuelPriceTimePeriod; label: string; longLabel: string }[] = [
  { id: '30d', label: '30D', longLabel: 'Last 30 days' },
  { id: '90d', label: '90D', longLabel: 'Last 90 days' },
  { id: '6m', label: '6M', longLabel: 'Last 6 months' },
  { id: '12m', label: '12M', longLabel: 'Last 12 months' },
  { id: 'ytd', label: 'YTD', longLabel: 'Year to date' },
  { id: 'all', label: 'All', longLabel: 'All time' },
];

export const FuelPriceHistoryChart: React.FC<FuelPriceHistoryChartProps> = ({
  expenses,
  vehicles,
  activeVehicle,
  onQuickAdd,
}) => {
  const { theme } = useUiPreferences();

  const [period, setPeriod] = useState<FuelPriceTimePeriod>('12m');
  const [gradeFilter, setGradeFilter] = useState<FuelGrade | 'all'>('all');
  const [scopeAllVehicles, setScopeAllVehicles] = useState<boolean>(false);

  const hasMultipleVehicles = vehicles.length > 1;

  const scopedExpenses = useMemo(() => {
    if (scopeAllVehicles || !activeVehicle) return expenses;
    return expenses.filter((e) => e.vehicleId === activeVehicle.id);
  }, [expenses, activeVehicle, scopeAllVehicles]);

  const availableGrades = useMemo(() => {
    const found = new Set<FuelGrade>();
    for (const e of scopedExpenses) {
      if (e.type === 'fuel') {
        found.add(e.fuelGrade || 'Regular');
      }
    }
    return Array.from(found);
  }, [scopedExpenses]);

  const effectiveGrade: FuelGrade | 'all' =
    gradeFilter !== 'all' && availableGrades.includes(gradeFilter) ? gradeFilter : 'all';

  const totalFuelEntriesAllTime = useMemo(
    () =>
      scopedExpenses.filter(
        (e) =>
          e.type === 'fuel' &&
          (effectiveGrade === 'all' || (e.fuelGrade || 'Regular') === effectiveGrade) &&
          ((typeof e.pricePerLitre === 'number' && e.pricePerLitre > 0) ||
            (typeof e.litres === 'number' && e.litres > 0 && e.totalCost > 0))
      ).length,
    [scopedExpenses, effectiveGrade]
  );

  const summary = useMemo(
    () =>
      calculateFuelPriceHistory(scopedExpenses, vehicles, {
        period,
        fuelGrade: effectiveGrade,
        resolveLocationLabel: (lat, lon) => resolveCoordinatesOffline(lat, lon)?.label,
      }),
    [scopedExpenses, vehicles, period, effectiveGrade]
  );

  const chartData = useMemo(
    () =>
      summary.points.map((pt, index) => ({
        ...pt,
        index,
        shortDate: pt.date.slice(5), // MM-DD for compact ticks
      })),
    [summary.points]
  );

  const yDomain = useMemo<[number, number] | ['auto', 'auto']>(() => {
    if (summary.minPrice === null || summary.maxPrice === null) return ['auto', 'auto'];
    const span = Math.max(0.06, summary.maxPrice - summary.minPrice);
    const pad = Math.max(0.04, span * 0.18);
    const low = Math.max(0, Math.floor((summary.minPrice - pad) * 20) / 20);
    const high = Math.ceil((summary.maxPrice + pad) * 20) / 20;
    return [low, high];
  }, [summary.minPrice, summary.maxPrice]);

  const activePeriodMeta =
    PERIOD_OPTIONS.find((opt) => opt.id === period) || PERIOD_OPTIONS[3];

  const gridColor = theme === 'dark' ? 'rgba(242,239,233,0.08)' : 'rgba(26,29,26,0.08)';
  const tickColor = theme === 'dark' ? '#9FA6A0' : '#555B55';
  const showYearInTicks = period === '12m' || period === 'all';

  const formatDelta = (delta: number, pct: number | null) => {
    const sign = delta > 0 ? '+' : delta < 0 ? '−' : '';
    const abs = Math.abs(delta).toFixed(3);
    const pctStr =
      pct !== null ? ` (${delta > 0 ? '+' : delta < 0 ? '−' : ''}${Math.abs(pct).toFixed(1)}%)` : '';
    return `${sign}$${abs}/L${pctStr}`;
  };

  return (
    <section
      aria-label="Historical fuel prices"
      className="rounded-xl bg-[#F7F5F0] dark:bg-[#242825] border border-[#D4CEC2] dark:border-[#343A35] p-4 sm:p-5 space-y-4"
    >
      {/* Header & Controls */}
      <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-base font-semibold text-[#1A1D1A] dark:text-[#F2EFE9]">
            Historical Fuel Prices ($/L)
          </h2>
          <p className="text-xs text-[#555B55] dark:text-[#9FA6A0] mt-0.5 font-mono tabular-nums">
            {activePeriodMeta.longLabel} · {summary.points.length}{' '}
            {summary.points.length === 1 ? 'fill-up' : 'fill-ups'}
            {effectiveGrade !== 'all' ? ` · ${effectiveGrade}` : ''}
            {summary.totalDiscountSaved > 0
              ? ` · Saved ${formatCurrency(summary.totalDiscountSaved)} in pump discounts`
              : ' · Net CAD/L'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {hasMultipleVehicles && (
            <div
              role="group"
              aria-label="Fuel price vehicle scope"
              className="inline-flex items-center p-0.5 rounded-lg bg-[#E3DED4] dark:bg-[#1E211F]"
            >
              <button
                type="button"
                onClick={() => setScopeAllVehicles(false)}
                className={`min-h-[32px] px-2.5 py-1 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  !scopeAllVehicles
                    ? 'bg-[#F7F5F0] dark:bg-[#242825] text-[#1A1D1A] dark:text-[#F2EFE9] shadow-xs'
                    : 'text-[#555B55] dark:text-[#9FA6A0] hover:text-[#1A1D1A] dark:hover:text-[#F2EFE9]'
                }`}
              >
                {activeVehicle ? activeVehicle.name : 'Active'}
              </button>
              <button
                type="button"
                onClick={() => setScopeAllVehicles(true)}
                className={`min-h-[32px] px-2.5 py-1 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  scopeAllVehicles
                    ? 'bg-[#F7F5F0] dark:bg-[#242825] text-[#1A1D1A] dark:text-[#F2EFE9] shadow-xs'
                    : 'text-[#555B55] dark:text-[#9FA6A0] hover:text-[#1A1D1A] dark:hover:text-[#F2EFE9]'
                }`}
              >
                All Fleet
              </button>
            </div>
          )}

          {availableGrades.length > 1 && (
            <select
              aria-label="Filter fuel price history by grade"
              value={effectiveGrade}
              onChange={(e) => setGradeFilter(e.target.value as FuelGrade | 'all')}
              className="h-[34px] rounded-lg border border-[#D4CEC2] dark:border-[#343A35] bg-[#FFFFFF] dark:bg-[#1E211F] px-2.5 text-xs font-medium text-[#1A1D1A] dark:text-[#F2EFE9]"
            >
              <option value="all">All Grades</option>
              {availableGrades.map((grade) => (
                <option key={grade} value={grade}>
                  {grade}
                </option>
              ))}
            </select>
          )}

          <div
            role="group"
            aria-label="Fuel price time period"
            className="inline-flex items-center p-0.5 rounded-lg bg-[#E3DED4] dark:bg-[#1E211F] overflow-x-auto max-w-full"
          >
            {PERIOD_OPTIONS.map((opt) => (
              <button
                key={opt.id}
                type="button"
                aria-pressed={period === opt.id}
                onClick={() => setPeriod(opt.id)}
                className={`min-h-[32px] px-2.5 py-1 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  period === opt.id
                    ? 'bg-[#F7F5F0] dark:bg-[#242825] text-[#1A1D1A] dark:text-[#F2EFE9] shadow-xs'
                    : 'text-[#555B55] dark:text-[#9FA6A0] hover:text-[#1A1D1A] dark:hover:text-[#F2EFE9]'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Period Summary Strip (flat hairline dividers, tabular figures) */}
      {summary.points.length > 0 && (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-y-3 gap-x-4 py-3 border-y border-[#D4CEC2]/70 dark:border-[#343A35]/70">
          <div className="min-w-0">
            <span className="block text-[11px] text-[#555B55] dark:text-[#9FA6A0]">
              Latest Fill-Up
            </span>
            <div className="flex items-baseline gap-2 mt-0.5 flex-wrap">
              <span className="text-lg font-bold font-mono tabular-nums text-[#C96F43]">
                {summary.latestPrice !== null ? formatPricePerLitre(summary.latestPrice) : '—'}
              </span>
              {summary.deltaFromStart !== null && (
                <span
                  className={`inline-flex items-center gap-0.5 text-[11px] font-mono tabular-nums font-medium ${
                    summary.deltaFromStart > 0
                      ? 'text-[#B8432E] dark:text-[#F07E68]'
                      : summary.deltaFromStart < 0
                      ? 'text-[#4E6B58] dark:text-[#9BB5A4]'
                      : 'text-[#555B55] dark:text-[#9FA6A0]'
                  }`}
                >
                  {summary.deltaFromStart > 0 ? (
                    <TrendingUp className="w-3 h-3 shrink-0" />
                  ) : summary.deltaFromStart < 0 ? (
                    <TrendingDown className="w-3 h-3 shrink-0" />
                  ) : null}
                  {formatDelta(summary.deltaFromStart, summary.deltaPct)}
                </span>
              )}
            </div>
            {summary.latestPoint && (
              <p className="text-[11px] text-[#555B55] dark:text-[#9FA6A0] truncate mt-0.5 font-mono tabular-nums">
                {summary.latestPoint.date}
                {summary.latestPoint.vendor ? ` · ${summary.latestPoint.vendor}` : ''}
              </p>
            )}
          </div>

          <div className="min-w-0 lg:border-l lg:border-[#D4CEC2]/70 lg:dark:border-[#343A35]/70 lg:pl-4">
            <span className="block text-[11px] text-[#555B55] dark:text-[#9FA6A0]">
              Period Average
            </span>
            <span className="block text-lg font-bold font-mono tabular-nums text-[#1A1D1A] dark:text-[#F2EFE9] mt-0.5">
              {summary.averagePrice !== null ? formatPricePerLitre(summary.averagePrice) : '—'}
            </span>
            <p className="text-[11px] text-[#555B55] dark:text-[#9FA6A0] truncate mt-0.5">
              Volume-weighted net CAD/L
            </p>
          </div>

          <div className="min-w-0 lg:border-l lg:border-[#D4CEC2]/70 lg:dark:border-[#343A35]/70 lg:pl-4">
            <span className="block text-[11px] text-[#555B55] dark:text-[#9FA6A0]">
              Period Low
            </span>
            <span className="block text-lg font-bold font-mono tabular-nums text-[#4E6B58] dark:text-[#9BB5A4] mt-0.5">
              {summary.minPrice !== null ? formatPricePerLitre(summary.minPrice) : '—'}
            </span>
            {summary.minPoint && (
              <p className="text-[11px] text-[#555B55] dark:text-[#9FA6A0] truncate mt-0.5 font-mono tabular-nums">
                {summary.minPoint.date}
                {summary.minPoint.vendor ? ` · ${summary.minPoint.vendor}` : ''}
              </p>
            )}
          </div>

          <div className="min-w-0 lg:border-l lg:border-[#D4CEC2]/70 lg:dark:border-[#343A35]/70 lg:pl-4">
            <span className="block text-[11px] text-[#555B55] dark:text-[#9FA6A0]">
              Period High
            </span>
            <span className="block text-lg font-bold font-mono tabular-nums text-[#B8432E] dark:text-[#F07E68] mt-0.5">
              {summary.maxPrice !== null ? formatPricePerLitre(summary.maxPrice) : '—'}
            </span>
            {summary.maxPoint && (
              <p className="text-[11px] text-[#555B55] dark:text-[#9FA6A0] truncate mt-0.5 font-mono tabular-nums">
                {summary.maxPoint.date}
                {summary.maxPoint.vendor ? ` · ${summary.maxPoint.vendor}` : ''}
              </p>
            )}
          </div>
        </div>
      )}

      {/* Chart Body or Empty State */}
      {summary.points.length === 0 ? (
        <div className="h-[220px] flex flex-col items-center justify-center text-center px-4 space-y-2.5">
          <p className="text-sm font-medium text-[#1A1D1A] dark:text-[#F2EFE9]">
            No fuel price entries in {activePeriodMeta.longLabel.toLowerCase()}
          </p>
          <p className="text-xs text-[#555B55] dark:text-[#9FA6A0] max-w-sm">
            {totalFuelEntriesAllTime > 0
              ? `You have ${totalFuelEntriesAllTime} historical fuel ${
                  totalFuelEntriesAllTime === 1 ? 'entry' : 'entries'
                } outside this window.`
              : 'Log fuel fill-ups with $/L or volume & total cost to track pump price trends over time.'}
          </p>
          {totalFuelEntriesAllTime > 0 && period !== 'all' ? (
            <button
              type="button"
              onClick={() => setPeriod('all')}
              className="min-h-[36px] px-3.5 py-1.5 rounded-lg border border-[#D4CEC2] dark:border-[#343A35] hover:border-[#C96F43] text-xs font-semibold text-[#1A1D1A] dark:text-[#F2EFE9] transition-colors whitespace-nowrap"
            >
              Show All Time
            </button>
          ) : onQuickAdd ? (
            <button
              type="button"
              onClick={onQuickAdd}
              className="min-h-[36px] px-3.5 py-1.5 rounded-lg bg-[#C96F43] hover:bg-[#B05B32] text-white text-xs font-semibold transition-colors whitespace-nowrap"
            >
              Log Fuel Entry
            </button>
          ) : null}
        </div>
      ) : (
        <div className="space-y-2.5">
          <div className="flex flex-wrap items-center gap-4 text-xs text-[#555B55] dark:text-[#9FA6A0]">
            <span className="inline-flex items-center gap-1.5">
              <span className="w-3 h-0.5 bg-[#C96F43] rounded-full" />
              Net Price / L
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-3 h-0 border-t-2 border-dashed border-[#87968D]" />
              5-Fill Moving Avg
            </span>
            {summary.averagePrice !== null && (
              <span className="inline-flex items-center gap-1.5 font-mono tabular-nums text-[11px]">
                <span className="w-3 h-0 border-t border-dotted border-[#555B55] dark:border-[#9FA6A0]" />
                Period Avg ({formatPricePerLitre(summary.averagePrice)})
              </span>
            )}
          </div>

          <div className="h-[220px] sm:h-[260px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              <ComposedChart data={chartData} margin={{ top: 10, right: 12, left: -2, bottom: 4 }}>
                <defs>
                  <linearGradient id="rigstatsFuelPriceFill" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#C96F43" stopOpacity={theme === 'dark' ? 0.28 : 0.22} />
                    <stop offset="95%" stopColor="#C96F43" stopOpacity={0.01} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke={gridColor} vertical={false} />
                <XAxis
                  dataKey="date"
                  tick={{ fill: tickColor, fontSize: 11 }}
                  axisLine={{ stroke: gridColor }}
                  tickLine={false}
                  minTickGap={28}
                  tickFormatter={(val: string) => (showYearInTicks ? val.slice(0, 7) : val.slice(5))}
                />
                <YAxis
                  width={54}
                  tick={{ fill: tickColor, fontSize: 11 }}
                  axisLine={false}
                  tickLine={false}
                  domain={yDomain}
                  tickFormatter={(v: number) => `$${v.toFixed(2)}`}
                />
                {summary.averagePrice !== null && (
                  <ReferenceLine
                    y={summary.averagePrice}
                    stroke={theme === 'dark' ? 'rgba(159,166,160,0.45)' : 'rgba(85,91,85,0.4)'}
                    strokeDasharray="2 4"
                  />
                )}
                <Tooltip
                  content={({ active, payload }) => {
                    if (!active || !payload || payload.length === 0) return null;
                    const pt = payload[0].payload as FuelPricePoint;
                    return (
                      <div className="rounded-lg border border-[#D4CEC2] dark:border-[#343A35] bg-[#F7F5F0] dark:bg-[#242825] px-3 py-2.5 shadow-sm text-xs space-y-1.5 max-w-[260px]">
                        <div className="flex items-center justify-between gap-3 font-mono tabular-nums">
                          <span className="font-semibold text-[#1A1D1A] dark:text-[#F2EFE9]">
                            {pt.date}
                            {pt.time ? ` ${pt.time}` : ''}
                          </span>
                          <span className="text-[11px] text-[#555B55] dark:text-[#9FA6A0]">
                            {pt.fuelGrade}
                          </span>
                        </div>
                        <div className="font-mono tabular-nums space-y-0.5">
                          <p className="text-sm font-bold text-[#C96F43]">
                            {formatPricePerLitre(pt.effectivePricePerLitre)}
                          </p>
                          {pt.pumpDiscountPerLitre > 0 && (
                            <p className="text-[11px] text-[#555B55] dark:text-[#9FA6A0]">
                              Posted {formatPricePerLitre(pt.postedPricePerLitre)} · Discount −$
                              {pt.pumpDiscountPerLitre.toFixed(3)}/L
                            </p>
                          )}
                          <p className="text-[11px] text-[#87968D]">
                            5-fill avg: {formatPricePerLitre(pt.rollingAvgPricePerLitre)}
                          </p>
                        </div>
                        <div className="pt-1 border-t border-[#D4CEC2]/60 dark:border-[#343A35]/60 text-[11px] text-[#555B55] dark:text-[#9FA6A0] space-y-0.5">
                          {(pt.brand || pt.vendor) && (
                            <p className="font-medium text-[#1A1D1A] dark:text-[#F2EFE9] truncate">
                              {pt.brand &&
                              pt.vendor &&
                              pt.brand.toLowerCase() !== pt.vendor.toLowerCase()
                                ? `${pt.brand} — ${pt.vendor}`
                                : pt.vendor || pt.brand}
                            </p>
                          )}
                          {pt.locationLabel && <p className="truncate">{pt.locationLabel}</p>}
                          <p className="font-mono tabular-nums">
                            {pt.litres ? `${pt.litres.toFixed(1)} L · ` : ''}
                            {formatCurrency(pt.totalCost)}
                            {scopeAllVehicles ? ` · ${pt.vehicleName}` : ''}
                          </p>
                        </div>
                      </div>
                    );
                  }}
                />
                <Area
                  type="monotone"
                  dataKey="effectivePricePerLitre"
                  name="Net $/L"
                  stroke="#C96F43"
                  strokeWidth={2.25}
                  fill="url(#rigstatsFuelPriceFill)"
                  dot={
                    chartData.length <= 45
                      ? {
                          r: 3.2,
                          fill: '#C96F43',
                          stroke: theme === 'dark' ? '#242825' : '#F7F5F0',
                          strokeWidth: 1.5,
                        }
                      : false
                  }
                  activeDot={{ r: 5.5, strokeWidth: 2, fill: '#C96F43' }}
                />
                {chartData.length >= 3 && (
                  <Line
                    type="monotone"
                    dataKey="rollingAvgPricePerLitre"
                    name="5-Fill Moving Avg"
                    stroke="#87968D"
                    strokeWidth={1.75}
                    strokeDasharray="4 3"
                    dot={false}
                    activeDot={{ r: 4, fill: '#87968D' }}
                  />
                )}
              </ComposedChart>
            </ResponsiveContainer>
          </div>
        </div>
      )}
    </section>
  );
};
