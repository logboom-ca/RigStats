import React from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { useUiPreferences } from '../../context/SyncContext';
import { formatCurrency } from '../../utils/calculations';
import { CATEGORY_META, type MonthlyCostPoint } from '../../types';

interface MonthlyCostsChartProps {
  data: MonthlyCostPoint[];
  amortizeCoverage: boolean;
}

export const MonthlyCostsChart: React.FC<MonthlyCostsChartProps> = ({
  data,
  amortizeCoverage,
}) => {
  const { theme } = useUiPreferences();

  const gridColor = theme === 'dark' ? 'rgba(242,239,233,0.08)' : 'rgba(26,29,26,0.08)';
  const tickColor = theme === 'dark' ? '#9FA6A0' : '#555B55';

  if (data.length === 0) {
    return (
      <div className="h-[260px] flex flex-col items-center justify-center text-center px-4">
        <p className="text-sm font-medium text-[#1A1D1A] dark:text-[#F2EFE9]">
          No expenses in selected range
        </p>
        <p className="text-xs text-[#555B55] dark:text-[#9FA6A0] mt-1">
          Adjust your filters or log an expense to view monthly operating costs.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#555B55] dark:text-[#9FA6A0]">
        <div className="flex flex-wrap items-center gap-3.5">
          {(['fuel', 'maintenance', 'insurance', 'operating'] as const).map((cat) => (
            <span key={cat} className="inline-flex items-center gap-1.5">
              <span
                className="w-2.5 h-2.5 rounded-[3px] shrink-0"
                style={{ backgroundColor: CATEGORY_META[cat].color }}
              />
              <span>{CATEGORY_META[cat].label}</span>
            </span>
          ))}
        </div>
        <span className="text-[11px]">
          {amortizeCoverage ? 'Amortized multi-month bills' : 'Cash-flow basis'}
        </span>
      </div>

      <div className="h-[220px] sm:h-[260px] w-full">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={data} margin={{ top: 10, right: 8, left: -2, bottom: 4 }}>
            <CartesianGrid strokeDasharray="3 3" stroke={gridColor} vertical={false} />
            <XAxis
              dataKey="label"
              tick={{ fill: tickColor, fontSize: 11 }}
              axisLine={{ stroke: gridColor }}
              tickLine={false}
              minTickGap={16}
            />
            <YAxis
              width={48}
              tick={{ fill: tickColor, fontSize: 11 }}
              axisLine={false}
              tickLine={false}
              tickFormatter={(v) => `$${v}`}
            />
            <Tooltip
              cursor={{
                fill: theme === 'dark' ? 'rgba(135,150,141,0.12)' : 'rgba(135,150,141,0.15)',
              }}
              content={({ active, payload, label }) => {
                if (!active || !payload || payload.length === 0) return null;
                const row = payload[0].payload as MonthlyCostPoint;
                return (
                  <div className="rounded-lg border border-[#D4CEC2] dark:border-[#343A35] bg-[#F7F5F0] dark:bg-[#242825] px-3 py-2.5 shadow-sm text-xs space-y-1.5 min-w-[165px]">
                    <div className="flex items-center justify-between gap-3 border-b border-[#D4CEC2] dark:border-[#343A35] pb-1.5">
                      <span className="font-semibold text-[#1A1D1A] dark:text-[#F2EFE9]">
                        {label}
                      </span>
                      <span className="font-mono font-semibold tabular-nums text-[#1A1D1A] dark:text-[#F2EFE9]">
                        {formatCurrency(row.total)}
                      </span>
                    </div>
                    {(['fuel', 'maintenance', 'insurance', 'operating'] as const).map((cat) =>
                      row[cat] > 0 ? (
                        <div key={cat} className="flex items-center justify-between gap-3">
                          <span className="inline-flex items-center gap-1.5 text-[#555B55] dark:text-[#9FA6A0]">
                            <span
                              className="w-2 h-2 rounded-[2px]"
                              style={{ backgroundColor: CATEGORY_META[cat].color }}
                            />
                            {CATEGORY_META[cat].label}
                          </span>
                          <span className="font-mono tabular-nums text-[#1A1D1A] dark:text-[#F2EFE9]">
                            {formatCurrency(row[cat])}
                          </span>
                        </div>
                      ) : null
                    )}
                  </div>
                );
              }}
            />
            <Bar dataKey="fuel" stackId="a" fill="#87968D" radius={[0, 0, 0, 0]} maxBarSize={36} />
            <Bar dataKey="maintenance" stackId="a" fill="#C96F43" maxBarSize={36} />
            <Bar dataKey="insurance" stackId="a" fill="#A89F91" maxBarSize={36} />
            <Bar dataKey="operating" stackId="a" fill="#5C6B63" radius={[3, 3, 0, 0]} maxBarSize={36} />
          </BarChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
};
