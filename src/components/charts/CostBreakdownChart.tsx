import React from 'react';
import { Cell, Pie, PieChart, ResponsiveContainer, Tooltip } from 'recharts';
import { formatCurrency } from '../../utils/calculations';
import type { CategoryBreakdownItem } from '../../types';

interface CostBreakdownChartProps {
  data: CategoryBreakdownItem[];
  totalSpend: number;
}

export const CostBreakdownChart: React.FC<CostBreakdownChartProps> = ({
  data,
  totalSpend,
}) => {
  if (data.length === 0) {
    return (
      <div className="h-[240px] flex items-center justify-center text-xs text-[#555B55] dark:text-[#9FA6A0]">
        No spending data for current filters.
      </div>
    );
  }

  return (
    <div className="grid grid-cols-1 sm:grid-cols-[200px_1fr] xl:grid-cols-[164px_1fr] 2xl:grid-cols-[190px_1fr] gap-4 items-center">
      <div className="relative h-[196px] sm:h-[204px] w-full max-w-[220px] mx-auto">
        <ResponsiveContainer width="100%" height="100%">
          <PieChart>
            <Pie
              data={data}
              dataKey="value"
              nameKey="label"
              cx="50%"
              cy="50%"
              innerRadius={52}
              outerRadius={74}
              paddingAngle={2}
              stroke="none"
            >
              {data.map((entry) => (
                <Cell key={entry.type} fill={entry.color} />
              ))}
            </Pie>
            <Tooltip
              content={({ active, payload }) => {
                if (!active || !payload || payload.length === 0) return null;
                const item = payload[0].payload as CategoryBreakdownItem;
                return (
                  <div className="rounded-lg border border-[#D4CEC2] dark:border-[#343A35] bg-[#F7F5F0] dark:bg-[#242825] px-3 py-2 shadow-sm text-xs">
                    <p className="font-semibold text-[#1A1D1A] dark:text-[#F2EFE9]">{item.label}</p>
                    <p className="font-mono tabular-nums text-[#555B55] dark:text-[#9FA6A0] mt-0.5">
                      {formatCurrency(item.value)} ({item.percentage}%)
                    </p>
                  </div>
                );
              }}
            />
          </PieChart>
        </ResponsiveContainer>

        {/* Center Readout */}
        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center px-4">
          <span className="text-[11px] text-[#555B55] dark:text-[#9FA6A0]">Total</span>
          <span className="text-sm sm:text-base font-bold font-mono tabular-nums text-[#1A1D1A] dark:text-[#F2EFE9]">
            {formatCurrency(totalSpend)}
          </span>
        </div>
      </div>

      {/* Clean Tabular Breakdown List (Zero Pills) */}
      <div className="divide-y divide-[#D4CEC2]/70 dark:divide-[#343A35]/70">
        {data.map((item) => (
          <div key={item.type} className="py-2.5 flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <span
                className="w-2.5 h-2.5 rounded-[3px] shrink-0"
                style={{ backgroundColor: item.color }}
              />
              <span className="text-sm font-medium text-[#1A1D1A] dark:text-[#F2EFE9] truncate">
                {item.label}
              </span>
            </div>
            <div className="text-right font-mono tabular-nums shrink-0">
              <p className="text-sm font-semibold text-[#1A1D1A] dark:text-[#F2EFE9]">
                {formatCurrency(item.value)}
              </p>
              <p className="text-[11px] text-[#555B55] dark:text-[#9FA6A0]">
                {item.percentage.toFixed(1)}%
              </p>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
};
