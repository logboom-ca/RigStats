import React, { useMemo } from 'react';
import {
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { useUiPreferences } from '../../context/SyncContext';
import { formatPricePerLitre } from '../../utils/calculations';
import type { FuelEconomyPoint, Vehicle } from '../../types';

interface FuelEconomyChartProps {
  points: FuelEconomyPoint[];
  vehicles: Vehicle[];
  showComparisonOverlay: boolean;
}

interface ChartDatum {
  date: string;
  label: string;
  [key: string]: string | number | boolean | FuelEconomyPoint | undefined;
}

export const FuelEconomyChart: React.FC<FuelEconomyChartProps> = ({
  points,
  vehicles,
  showComparisonOverlay,
}) => {
  const { theme } = useUiPreferences();

  const activeVehicles = useMemo(() => {
    const ids = new Set(points.map((p) => p.vehicleId));
    return vehicles.filter((v) => ids.has(v.id));
  }, [points, vehicles]);

  const hasOffRoad = useMemo(() => points.some((p) => p.isOffRoad), [points]);

  const chartData = useMemo<ChartDatum[]>(() => {
    const byDate = new Map<string, ChartDatum>();
    for (const pt of points) {
      const key = `${pt.date}_${pt.odometer}`;
      const existing = byDate.get(key) || {
        date: pt.date,
        label: pt.date,
      };
      existing[pt.vehicleId] = pt.lPer100Km;
      existing[`meta_${pt.vehicleId}`] = pt;
      byDate.set(key, existing);
    }
    return Array.from(byDate.values()).sort((a, b) => a.date.localeCompare(b.date));
  }, [points]);

  const gridColor = theme === 'dark' ? 'rgba(242,239,233,0.08)' : 'rgba(26,29,26,0.08)';
  const tickColor = theme === 'dark' ? '#9FA6A0' : '#555B55';

  if (points.length === 0) {
    return (
      <div className="h-[260px] flex flex-col items-center justify-center text-center px-4">
        <p className="text-sm font-medium text-[#1A1D1A] dark:text-[#F2EFE9]">
          Not enough full-tank fill-ups yet
        </p>
        <p className="text-xs text-[#555B55] dark:text-[#9FA6A0] mt-1 max-w-xs">
          Log at least two full-tank fuel entries with odometer readings to plot accurate L/100km
          trends.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      {/* Custom Minimal Legend */}
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#555B55] dark:text-[#9FA6A0]">
        <div className="flex flex-wrap items-center gap-4">
          {activeVehicles.map((v) => (
            <span key={v.id} className="inline-flex items-center gap-1.5">
              <span
                className="w-2.5 h-2.5 rounded-full shrink-0"
                style={{ backgroundColor: v.color }}
              />
              <span className="font-medium text-[#1A1D1A] dark:text-[#F2EFE9]">{v.name}</span>
            </span>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-3 text-[11px]">
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2 h-2 rounded-full bg-[#87968D]" />
            Unloaded
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rotate-45 border-2 border-[#C96F43] bg-[#F7F5F0] dark:bg-[#242825]" />
            Towing
          </span>
          {hasOffRoad && (
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-[2px] border-2 border-[#4B6B7A] bg-[#F7F5F0] dark:bg-[#242825]" />
              Off-Road
            </span>
          )}
        </div>
      </div>

      <div className="h-[220px] sm:h-[260px] w-full">
        <ResponsiveContainer width="100%" height="100%">
          <LineChart data={chartData} margin={{ top: 10, right: 10, left: -6, bottom: 4 }}>
            <CartesianGrid strokeDasharray="3 3" stroke={gridColor} vertical={false} />
            <XAxis
              dataKey="label"
              tick={{ fill: tickColor, fontSize: 11 }}
              axisLine={{ stroke: gridColor }}
              tickLine={false}
              minTickGap={22}
            />
            <YAxis
              width={44}
              tick={{ fill: tickColor, fontSize: 11 }}
              axisLine={false}
              tickLine={false}
              domain={['auto', 'auto']}
              unit=" L"
            />
            <Tooltip
              content={({ active, payload }) => {
                if (!active || !payload || payload.length === 0) return null;
                const datum = payload[0].payload as ChartDatum;
                return (
                  <div className="rounded-lg border border-[#D4CEC2] dark:border-[#343A35] bg-[#F7F5F0] dark:bg-[#242825] px-3 py-2.5 shadow-sm text-xs space-y-2">
                    <p className="font-semibold text-[#1A1D1A] dark:text-[#F2EFE9] font-mono tabular-nums">
                      {datum.date}
                    </p>
                    {payload.map((entry) => {
                      const vehId = String(entry.dataKey);
                      const pt = datum[`meta_${vehId}`] as FuelEconomyPoint | undefined;
                      if (!pt) return null;
                      return (
                        <div key={vehId} className="space-y-0.5">
                          <div className="flex items-center justify-between gap-4">
                            <span className="font-medium text-[#1A1D1A] dark:text-[#F2EFE9]">
                              {pt.vehicleName}
                            </span>
                            <span className="font-mono font-semibold tabular-nums text-[#C96F43]">
                              {pt.lPer100Km.toFixed(2)} L/100km
                            </span>
                          </div>
                          <p className="text-[11px] text-[#555B55] dark:text-[#9FA6A0] font-mono tabular-nums">
                            {pt.mpgUs.toFixed(1)} MPG (US) · {pt.distanceKm.toLocaleString()} km ·{' '}
                            {pt.litresUsed.toFixed(1)} L
                          </p>
                          <p className="text-[11px] text-[#555B55] dark:text-[#9FA6A0] font-mono tabular-nums">
                            Net {formatPricePerLitre(pt.effectivePricePerLitre)}
                            {pt.towing ? ' · Towing' : ''}
                            {pt.isOffRoad ? ' · Off-Road' : ''}
                            {pt.hadPartialFillUps ? ' · Incl. partial' : ''}
                          </p>
                        </div>
                      );
                    })}
                  </div>
                );
              }}
            />

            {(showComparisonOverlay ? activeVehicles : activeVehicles.slice(0, 6)).map((v) => (
              <Line
                key={v.id}
                type="monotone"
                dataKey={v.id}
                name={v.name}
                stroke={v.color}
                strokeWidth={2.25}
                connectNulls
                dot={(dotProps) => {
                  const { cx, cy, payload } = dotProps;
                  if (typeof cx !== 'number' || typeof cy !== 'number') {
                    return <g key={`empty-${v.id}`} />;
                  }
                  const pt = (payload as ChartDatum)[`meta_${v.id}`] as
                    | FuelEconomyPoint
                    | undefined;
                  if (!pt) return <g key={`none-${v.id}-${cx}`} />;

                  if (pt.towing) {
                    return (
                      <g key={pt.expenseId} transform={`translate(${cx},${cy})`}>
                        <polygon
                          points="0,-6 6,0 0,6 -6,0"
                          fill={theme === 'dark' ? '#242825' : '#F7F5F0'}
                          stroke="#C96F43"
                          strokeWidth={2.2}
                        />
                      </g>
                    );
                  }

                  if (pt.isOffRoad) {
                    return (
                      <g key={pt.expenseId} transform={`translate(${cx},${cy})`}>
                        <rect
                          x={-4.5}
                          y={-4.5}
                          width={9}
                          height={9}
                          rx={1.5}
                          fill={theme === 'dark' ? '#242825' : '#F7F5F0'}
                          stroke="#4B6B7A"
                          strokeWidth={2}
                        />
                      </g>
                    );
                  }

                  return (
                    <circle
                      key={pt.expenseId}
                      cx={cx}
                      cy={cy}
                      r={3.5}
                      fill={v.color}
                      stroke={theme === 'dark' ? '#242825' : '#F7F5F0'}
                      strokeWidth={1.5}
                    />
                  );
                }}
                activeDot={{ r: 5.5, strokeWidth: 2 }}
              />
            ))}
          </LineChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
};
