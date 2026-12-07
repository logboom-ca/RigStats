import React from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { formatCurrency, formatNumber } from '../../utils/calculations';
import type {
  CumulativeCostPerKmPoint,
  Expense,
  FuelEconomyPoint,
  MonthlyCostPoint,
  Vehicle,
} from '../../types';
import { FuelEconomyChart } from './FuelEconomyChart';
import { FuelPriceHistoryChart } from './FuelPriceHistoryChart';
import { MonthlyCostsChart } from './MonthlyCostsChart';

export type PrimaryChartMode = 'economy' | 'cost_per_km' | 'maint_vs_fuel';

interface DashboardAnalyticsChartsProps {
  expenses: Expense[];
  vehicles: Vehicle[];
  activeVehicle: Vehicle | null;
  isTrailerActive?: boolean;
  onQuickAdd: () => void;
  chartMode: PrimaryChartMode;
  onChartModeChange: (mode: PrimaryChartMode) => void;
  fuelEconomyPoints: FuelEconomyPoint[];
  cumulativeCostSeries: CumulativeCostPerKmPoint[];
  monthlyData: MonthlyCostPoint[];
  amortizeCoverage: boolean;
  theme: 'light' | 'dark';
}

export const DashboardAnalyticsCharts: React.FC<DashboardAnalyticsChartsProps> = ({
  expenses,
  vehicles,
  activeVehicle,
  isTrailerActive = false,
  onQuickAdd,
  chartMode,
  onChartModeChange,
  fuelEconomyPoints,
  cumulativeCostSeries,
  monthlyData,
  amortizeCoverage,
  theme,
}) => {
  if (isTrailerActive) {
    return (
      <section className="rounded-xl bg-[#F7F5F0] dark:bg-[#242825] border border-[#D4CEC2] dark:border-[#343A35] p-4 sm:p-5">
        <div className="mb-4">
          <h2 className="text-base font-semibold text-[#1A1D1A] dark:text-[#F2EFE9]">
            Monthly Operating Costs
          </h2>
          <p className="text-xs text-[#555B55] dark:text-[#9FA6A0] mt-0.5">
            Stacked CAD breakdown across Maintenance, Insurance, and Operating
          </p>
        </div>
        <MonthlyCostsChart data={monthlyData} amortizeCoverage={amortizeCoverage} />
      </section>
    );
  }

  return (
    <>
      {/* Historical Fuel Prices Trend (with Time Period Options) */}
      <FuelPriceHistoryChart
        expenses={expenses}
        vehicles={vehicles}
        activeVehicle={activeVehicle}
        onQuickAdd={onQuickAdd}
      />

      {/* Primary Charts Row: 3-Way Analytics Switcher + Monthly Operating Costs */}
      <section className="grid grid-cols-1 xl:grid-cols-2 gap-5">
        <div className="rounded-xl bg-[#F7F5F0] dark:bg-[#242825] border border-[#D4CEC2] dark:border-[#343A35] p-4 sm:p-5">
          <div className="mb-4 flex flex-col sm:flex-row sm:items-start justify-between gap-2.5">
            <div>
              <h2 className="text-base font-semibold text-[#1A1D1A] dark:text-[#F2EFE9]">
                {chartMode === 'economy'
                  ? 'Fuel Economy Trend (L/100km)'
                  : chartMode === 'cost_per_km'
                  ? 'Cumulative Cost / km Trend'
                  : 'Maintenance vs. Fuel Spend'}
              </h2>
              <p className="text-xs text-[#555B55] dark:text-[#9FA6A0] mt-0.5">
                {chartMode === 'economy'
                  ? 'Full-tank intervals with partial fills rolled forward · Lower is more efficient'
                  : chartMode === 'cost_per_km'
                  ? 'Running all-in CAD/km vs fuel-only CAD/km across tracked mileage'
                  : 'Side-by-side monthly fuel expenditure compared with maintenance costs'}
              </p>
            </div>

            <div className="inline-flex items-center p-1 rounded-lg bg-[#E3DED4] dark:bg-[#1E211F] shrink-0">
              {(
                [
                  { id: 'economy', label: 'Economy' },
                  { id: 'cost_per_km', label: 'Cost / km' },
                  { id: 'maint_vs_fuel', label: 'Maint vs Fuel' },
                ] as { id: PrimaryChartMode; label: string }[]
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => onChartModeChange(tab.id)}
                  className={`min-h-[32px] px-2.5 py-1 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                    chartMode === tab.id
                      ? 'bg-[#F7F5F0] dark:bg-[#242825] text-[#1A1D1A] dark:text-[#F2EFE9] shadow-xs'
                      : 'text-[#555B55] dark:text-[#9FA6A0] hover:text-[#1A1D1A] dark:hover:text-[#F2EFE9]'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>

          {chartMode === 'economy' ? (
            <FuelEconomyChart
              points={fuelEconomyPoints}
              vehicles={activeVehicle ? [activeVehicle] : vehicles}
              showComparisonOverlay={false}
            />
          ) : chartMode === 'cost_per_km' ? (
            cumulativeCostSeries.length < 2 ? (
              <div className="h-[260px] flex flex-col items-center justify-center text-center px-4">
                <p className="text-sm font-medium text-[#1A1D1A] dark:text-[#F2EFE9]">
                  Not enough odometer span yet
                </p>
                <p className="text-xs text-[#555B55] dark:text-[#9FA6A0] mt-1 max-w-xs">
                  Log at least two entries spanning 50+ km to plot cumulative CAD/km trends.
                </p>
              </div>
            ) : (
              <div className="space-y-3">
                <div className="flex items-center gap-4 text-xs text-[#555B55] dark:text-[#9FA6A0]">
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-2.5 h-2.5 rounded-full bg-[#C96F43]" />
                    Total $/km
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-2.5 h-2.5 rounded-full bg-[#87968D]" />
                    Fuel $/km
                  </span>
                </div>
                <div className="h-[220px] sm:h-[260px] w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <LineChart
                      data={cumulativeCostSeries}
                      margin={{ top: 10, right: 10, left: -6, bottom: 4 }}
                    >
                      <CartesianGrid
                        strokeDasharray="3 3"
                        stroke={theme === 'dark' ? 'rgba(242,239,233,0.08)' : 'rgba(26,29,26,0.08)'}
                        vertical={false}
                      />
                      <XAxis
                        dataKey="date"
                        tick={{ fill: theme === 'dark' ? '#9FA6A0' : '#555B55', fontSize: 11 }}
                        tickLine={false}
                        minTickGap={24}
                      />
                      <YAxis
                        width={46}
                        tick={{ fill: theme === 'dark' ? '#9FA6A0' : '#555B55', fontSize: 11 }}
                        axisLine={false}
                        tickLine={false}
                        tickFormatter={(v: number) => `$${v.toFixed(2)}`}
                      />
                      <Tooltip
                        content={({ active, payload }) => {
                          if (!active || !payload || payload.length === 0) return null;
                          const pt = payload[0].payload as CumulativeCostPerKmPoint;
                          return (
                            <div className="rounded-lg border border-[#D4CEC2] dark:border-[#343A35] bg-[#F7F5F0] dark:bg-[#242825] px-3 py-2 shadow-sm text-xs font-mono tabular-nums space-y-1">
                              <p className="font-semibold text-[#1A1D1A] dark:text-[#F2EFE9]">
                                {pt.date} · {formatNumber(pt.odometer)} km
                              </p>
                              <p className="text-[#C96F43]">
                                Total: ${pt.cumulativeCostPerKm.toFixed(3)}/km
                              </p>
                              <p className="text-[#87968D]">
                                Fuel: ${pt.fuelOnlyCostPerKm.toFixed(3)}/km
                              </p>
                              <p className="text-[11px] text-[#555B55] dark:text-[#9FA6A0]">
                                {formatCurrency(pt.cumulativeSpend)} over{' '}
                                {formatNumber(pt.cumulativeDistanceKm)} km
                              </p>
                            </div>
                          );
                        }}
                      />
                      <Line
                        type="monotone"
                        dataKey="cumulativeCostPerKm"
                        name="Total $/km"
                        stroke="#C96F43"
                        strokeWidth={2.2}
                        dot={false}
                      />
                      <Line
                        type="monotone"
                        dataKey="fuelOnlyCostPerKm"
                        name="Fuel $/km"
                        stroke="#87968D"
                        strokeWidth={2}
                        dot={false}
                      />
                    </LineChart>
                  </ResponsiveContainer>
                </div>
              </div>
            )
          ) : monthlyData.length === 0 ? (
            <div className="h-[260px] flex items-center justify-center text-xs text-[#555B55] dark:text-[#9FA6A0]">
              No monthly fuel or maintenance spend logged in this date range.
            </div>
          ) : (
            <div className="space-y-3">
              <div className="flex items-center gap-4 text-xs text-[#555B55] dark:text-[#9FA6A0]">
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-[2px] bg-[#87968D]" />
                  Fuel
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-[2px] bg-[#C96F43]" />
                  Maintenance
                </span>
              </div>
              <div className="h-[220px] sm:h-[260px] w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={monthlyData} margin={{ top: 10, right: 10, left: -6, bottom: 4 }}>
                    <CartesianGrid
                      strokeDasharray="3 3"
                      stroke={theme === 'dark' ? 'rgba(242,239,233,0.08)' : 'rgba(26,29,26,0.08)'}
                      vertical={false}
                    />
                    <XAxis
                      dataKey="label"
                      tick={{ fill: theme === 'dark' ? '#9FA6A0' : '#555B55', fontSize: 11 }}
                      tickLine={false}
                    />
                    <YAxis
                      width={48}
                      tick={{ fill: theme === 'dark' ? '#9FA6A0' : '#555B55', fontSize: 11 }}
                      axisLine={false}
                      tickLine={false}
                      tickFormatter={(v: number) => `$${v}`}
                    />
                    <Tooltip
                      content={({ active, payload }) => {
                        if (!active || !payload || payload.length === 0) return null;
                        const row = payload[0].payload as MonthlyCostPoint;
                        return (
                          <div className="rounded-lg border border-[#D4CEC2] dark:border-[#343A35] bg-[#F7F5F0] dark:bg-[#242825] px-3 py-2 shadow-sm text-xs font-mono tabular-nums space-y-1">
                            <p className="font-semibold text-[#1A1D1A] dark:text-[#F2EFE9]">
                              {row.monthKey}
                            </p>
                            <p className="text-[#87968D]">Fuel: {formatCurrency(row.fuel)}</p>
                            <p className="text-[#C96F43]">
                              Maintenance: {formatCurrency(row.maintenance)}
                            </p>
                          </div>
                        );
                      }}
                    />
                    <Bar dataKey="fuel" name="Fuel" fill="#87968D" radius={[3, 3, 0, 0]} />
                    <Bar
                      dataKey="maintenance"
                      name="Maintenance"
                      fill="#C96F43"
                      radius={[3, 3, 0, 0]}
                    />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>
          )}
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
          <MonthlyCostsChart data={monthlyData} amortizeCoverage={amortizeCoverage} />
        </div>
      </section>
    </>
  );
};
