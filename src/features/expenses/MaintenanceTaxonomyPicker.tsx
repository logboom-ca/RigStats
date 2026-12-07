import React from 'react';
import {
  MAINTENANCE_SYSTEMS,
  WHEEL_POSITIONS,
  WHEEL_POSITION_LABELS,
  findMaintenanceSystem,
  formatMaintenanceSubCategory,
  formatPositionTag,
  isAxlePresetActive,
  isPositionSensitiveComponent,
  normalizeWheelPositions,
  parseMaintenanceSubCategory,
  toggleAxlePreset,
  toggleCornerPosition,
  type AxlePreset,
} from '../../data/expenseTaxonomy';
import type { WheelPosition } from '../../types';

interface MaintenanceTaxonomyPickerProps {
  subCategory: string;
  positions: WheelPosition[];
  onChange: (nextSubCategory: string, nextPositions: WheelPosition[]) => void;
  inputClass: string;
  compact?: boolean;
  inlineRow?: boolean;
  idPrefix?: string;
}

const LEGACY_OPTION_VALUE = '__legacy__';

export const MaintenanceTaxonomyPicker: React.FC<MaintenanceTaxonomyPickerProps> = ({
  subCategory,
  positions,
  onChange,
  inputClass,
  compact = false,
  inlineRow = false,
  idPrefix = 'maint',
}) => {
  const parsed = parseMaintenanceSubCategory(subCategory, positions);
  const activeSystem =
    findMaintenanceSystem(parsed.systemLabel) || MAINTENANCE_SYSTEMS[0];
  const activePositions = normalizeWheelPositions(
    positions.length > 0 ? positions : parsed.positions
  );
  const showLegacyOption = Boolean(parsed.isLegacy && parsed.legacyLabel);
  const selectedComponentValue = showLegacyOption
    ? LEGACY_OPTION_VALUE
    : parsed.componentLabel;

  const supportsPositions =
    (!showLegacyOption &&
      isPositionSensitiveComponent(activeSystem.label, parsed.componentLabel)) ||
    activePositions.length > 0;

  const handleSystemChange = (nextSystemLabel: string) => {
    const nextSys = findMaintenanceSystem(nextSystemLabel) || MAINTENANCE_SYSTEMS[0];
    const firstComp = nextSys.components[0];
    const nextPositions = firstComp.supportsPositions ? activePositions : [];
    const nextFormatted = formatMaintenanceSubCategory(
      nextSys.label,
      firstComp.label,
      nextPositions
    );
    onChange(nextFormatted, nextPositions);
  };

  const handleComponentChange = (nextCompValue: string) => {
    if (nextCompValue === LEGACY_OPTION_VALUE && parsed.legacyLabel) {
      onChange(parsed.legacyLabel, activePositions);
      return;
    }
    const nextSupports = isPositionSensitiveComponent(activeSystem.label, nextCompValue);
    const nextPositions = nextSupports ? activePositions : [];
    const nextFormatted = formatMaintenanceSubCategory(
      activeSystem.label,
      nextCompValue,
      nextPositions
    );
    onChange(nextFormatted, nextPositions);
  };

  const applyPositions = (nextPositions: WheelPosition[]) => {
    const clean = normalizeWheelPositions(nextPositions);
    if (showLegacyOption && parsed.legacyLabel) {
      const suffix = formatPositionTag(clean);
      onChange(suffix ? `${parsed.legacyLabel} (${suffix})` : parsed.legacyLabel, clean);
      return;
    }
    const nextFormatted = formatMaintenanceSubCategory(
      activeSystem.label,
      parsed.componentLabel,
      clean
    );
    onChange(nextFormatted, clean);
  };

  const handleAxleToggle = (preset: AxlePreset) => {
    applyPositions(toggleAxlePreset(activePositions, preset));
  };

  const handleCornerToggle = (corner: WheelPosition) => {
    applyPositions(toggleCornerPosition(activePositions, corner));
  };

  const selectHeightClass = inlineRow
    ? 'h-9 text-xs'
    : compact
    ? 'h-11 text-sm'
    : 'h-12 text-base';

  const labelClass = inlineRow
    ? 'block text-[10px] font-medium text-[#555B55] dark:text-[#9FA6A0] mb-0.5'
    : 'block text-xs font-medium text-[#555B55] dark:text-[#9FA6A0] mb-1.5';

  const chipHeightClass = inlineRow ? 'min-h-[28px] px-2 text-[11px]' : 'min-h-[32px] px-2.5 text-xs';
  const positionTagPreview = formatPositionTag(activePositions);

  return (
    <div className="space-y-2">
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
        <div>
          <label htmlFor={`${idPrefix}-system`} className={labelClass}>
            System Category
          </label>
          <select
            id={`${idPrefix}-system`}
            value={activeSystem.label}
            onChange={(e) => handleSystemChange(e.target.value)}
            className={`${inputClass} ${selectHeightClass}`}
          >
            {MAINTENANCE_SYSTEMS.map((sys) => (
              <option key={sys.id} value={sys.label}>
                {sys.label}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label htmlFor={`${idPrefix}-component`} className={labelClass}>
            Component / Service
          </label>
          <select
            id={`${idPrefix}-component`}
            value={selectedComponentValue}
            onChange={(e) => handleComponentChange(e.target.value)}
            className={`${inputClass} ${selectHeightClass}`}
          >
            {showLegacyOption && parsed.legacyLabel && (
              <option value={LEGACY_OPTION_VALUE}>
                {parsed.legacyLabel} (Legacy)
              </option>
            )}
            {activeSystem.components.map((comp) => (
              <option key={comp.label} value={comp.label}>
                {comp.label}
              </option>
            ))}
          </select>
        </div>
      </div>

      {supportsPositions && (
        <div
          className={`rounded-lg border border-[#D4CEC2] dark:border-[#343A35] bg-[#EBE7DF]/50 dark:bg-[#181A18]/50 ${
            inlineRow ? 'p-2' : 'p-2.5'
          } space-y-1.5`}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-[11px] font-medium text-[#555B55] dark:text-[#9FA6A0]">
              Axle &amp; Corner Position
              {positionTagPreview ? (
                <span className="ml-1.5 font-mono font-semibold text-[#C96F43]">
                  ({positionTagPreview})
                </span>
              ) : (
                <span className="ml-1 opacity-75">(Optional)</span>
              )}
            </span>
            {activePositions.length > 0 && (
              <button
                type="button"
                onClick={() => applyPositions([])}
                className="text-[11px] font-semibold text-[#C96F43] hover:underline"
              >
                Clear
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                { id: 'front', label: 'Front' },
                { id: 'rear', label: 'Rear' },
                { id: 'all4', label: 'All 4' },
              ] as const
            ).map((preset) => {
              const active = isAxlePresetActive(activePositions, preset.id);
              return (
                <button
                  key={preset.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => handleAxleToggle(preset.id)}
                  className={`${chipHeightClass} rounded-md border font-medium transition-colors ${
                    active
                      ? 'border-[#C96F43] bg-[#C96F43] text-white'
                      : 'border-[#D4CEC2] dark:border-[#343A35] bg-[#F7F5F0] dark:bg-[#242825] text-[#1A1D1A] dark:text-[#F2EFE9] hover:border-[#C96F43]'
                  }`}
                >
                  {preset.label}
                </button>
              );
            })}

            <span
              aria-hidden="true"
              className="h-4 w-px bg-[#D4CEC2] dark:bg-[#343A35] mx-0.5"
            />

            {WHEEL_POSITIONS.map((corner) => {
              const active = activePositions.includes(corner);
              return (
                <button
                  key={corner}
                  type="button"
                  aria-pressed={active}
                  title={WHEEL_POSITION_LABELS[corner]}
                  onClick={() => handleCornerToggle(corner)}
                  className={`${chipHeightClass} rounded-md border font-mono font-semibold transition-colors ${
                    active
                      ? 'border-[#C96F43] bg-[#C96F43]/15 text-[#C96F43]'
                      : 'border-[#D4CEC2] dark:border-[#343A35] bg-[#F7F5F0] dark:bg-[#242825] text-[#555B55] dark:text-[#9FA6A0] hover:border-[#87968D] hover:text-[#1A1D1A] dark:hover:text-[#F2EFE9]'
                  }`}
                >
                  {corner}
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
};
