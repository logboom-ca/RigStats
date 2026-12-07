import React, { useMemo, useState } from 'react';
import {
  WHEEL_POSITIONS,
  WHEEL_POSITION_LABELS,
  findMaintenanceSystem,
  formatMaintenanceSubCategory,
  formatPositionTag,
  getMaintenanceSystemsForAsset,
  isAxlePresetActive,
  isPositionSensitiveComponent,
  normalizeWheelPositions,
  parseMaintenanceSubCategory,
  toggleAxlePreset,
  toggleCornerPosition,
  type AssetTaxonomyContext,
  type AxlePreset,
  type TrailerAxleStyle,
} from '../../data/expenseTaxonomy';
import type { TrailerType, VehicleType, WheelPosition } from '../../types';

interface MaintenanceTaxonomyPickerProps {
  subCategory: string;
  positions: WheelPosition[];
  onChange: (nextSubCategory: string, nextPositions: WheelPosition[]) => void;
  inputClass: string;
  compact?: boolean;
  inlineRow?: boolean;
  idPrefix?: string;
  assetType?: VehicleType;
  trailerType?: TrailerType;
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
  assetType = 'vehicle',
  trailerType,
}) => {
  const isTrailer = assetType === 'trailer';
  const assetCtx = useMemo<AssetTaxonomyContext>(
    () => ({ assetType, trailerType }),
    [assetType, trailerType]
  );
  const systems = useMemo(() => getMaintenanceSystemsForAsset(assetCtx), [assetCtx]);

  const parsed = parseMaintenanceSubCategory(subCategory, positions, assetCtx);
  const activeSystem =
    findMaintenanceSystem(parsed.systemLabel, assetCtx) || systems[0];
  const activePositions = normalizeWheelPositions(
    positions.length > 0 ? positions : parsed.positions
  );
  const showLegacyOption = Boolean(parsed.isLegacy && parsed.legacyLabel);
  const selectedComponentValue = showLegacyOption
    ? LEGACY_OPTION_VALUE
    : parsed.componentLabel;

  const hasRearCorners = activePositions.includes('RL') || activePositions.includes('RR');
  const [preferredTrailerAxle, setPreferredTrailerAxle] = useState<TrailerAxleStyle>(
    parsed.axleStyle === 'tandem' || hasRearCorners ? 'tandem' : 'single'
  );
  const effectiveTrailerAxle: TrailerAxleStyle =
    hasRearCorners
      ? 'tandem'
      : parsed.axleStyle === 'single'
      ? 'single'
      : preferredTrailerAxle;
  const useSingleAxleTags = isTrailer && effectiveTrailerAxle === 'single';

  const supportsPositions =
    (!showLegacyOption &&
      isPositionSensitiveComponent(activeSystem.label, parsed.componentLabel, assetCtx)) ||
    activePositions.length > 0;

  const handleSystemChange = (nextSystemLabel: string) => {
    const nextSys = findMaintenanceSystem(nextSystemLabel, assetCtx) || systems[0];
    const firstComp = nextSys.components[0];
    const nextPositions = firstComp.supportsPositions ? activePositions : [];
    const nextFormatted = formatMaintenanceSubCategory(
      nextSys.label,
      firstComp.label,
      nextPositions,
      { ...assetCtx, singleAxle: useSingleAxleTags }
    );
    onChange(nextFormatted, nextPositions);
  };

  const handleComponentChange = (nextCompValue: string) => {
    if (nextCompValue === LEGACY_OPTION_VALUE && parsed.legacyLabel) {
      onChange(parsed.legacyLabel, activePositions);
      return;
    }
    const nextSupports = isPositionSensitiveComponent(
      activeSystem.label,
      nextCompValue,
      assetCtx
    );
    const nextPositions = nextSupports ? activePositions : [];
    const nextFormatted = formatMaintenanceSubCategory(
      activeSystem.label,
      nextCompValue,
      nextPositions,
      { ...assetCtx, singleAxle: useSingleAxleTags }
    );
    onChange(nextFormatted, nextPositions);
  };

  const applyPositions = (
    nextPositions: WheelPosition[],
    overrideSingleAxle?: boolean
  ) => {
    const clean = normalizeWheelPositions(nextPositions);
    const singleMode =
      overrideSingleAxle !== undefined ? overrideSingleAxle : useSingleAxleTags;
    if (showLegacyOption && parsed.legacyLabel) {
      const suffix = formatPositionTag(clean, { singleAxle: singleMode });
      onChange(suffix ? `${parsed.legacyLabel} (${suffix})` : parsed.legacyLabel, clean);
      return;
    }
    const nextFormatted = formatMaintenanceSubCategory(
      activeSystem.label,
      parsed.componentLabel,
      clean,
      { ...assetCtx, singleAxle: singleMode }
    );
    onChange(nextFormatted, clean);
  };

  const handleTrailerAxleStyleChange = (nextStyle: TrailerAxleStyle) => {
    setPreferredTrailerAxle(nextStyle);
    if (nextStyle === 'single') {
      // Collapse any tandem rear-axle corners into Left/Right/Both cleanly
      const hasLeft = activePositions.includes('FL') || activePositions.includes('RL');
      const hasRight = activePositions.includes('FR') || activePositions.includes('RR');
      const collapsed: WheelPosition[] = [
        ...(hasLeft ? (['FL'] as const) : []),
        ...(hasRight ? (['FR'] as const) : []),
      ];
      applyPositions(collapsed, true);
    } else {
      applyPositions(activePositions, false);
    }
  };

  const handleSingleAxleToggle = (choice: 'left' | 'right' | 'both') => {
    const hasLeft = activePositions.includes('FL');
    const hasRight = activePositions.includes('FR');
    if (choice === 'both') {
      applyPositions(hasLeft && hasRight ? [] : ['FL', 'FR'], true);
      return;
    }
    if (choice === 'left') {
      applyPositions(
        hasLeft && !hasRight ? [] : hasRight ? (hasLeft ? ['FR'] : ['FL', 'FR']) : ['FL'],
        true
      );
      return;
    }
    applyPositions(
      hasRight && !hasLeft ? [] : hasLeft ? (hasRight ? ['FL'] : ['FL', 'FR']) : ['FR'],
      true
    );
  };

  const handleAxleToggle = (preset: AxlePreset) => {
    applyPositions(toggleAxlePreset(activePositions, preset), false);
  };

  const handleCornerToggle = (corner: WheelPosition) => {
    applyPositions(toggleCornerPosition(activePositions, corner), false);
  };

  const selectHeightClass = inlineRow
    ? 'h-9 text-xs'
    : compact
    ? 'h-11 text-sm'
    : 'h-12 text-base';

  const labelClass = inlineRow
    ? 'block text-[10px] font-medium text-[#555B55] dark:text-[#9FA6A0] mb-0.5'
    : 'block text-xs font-medium text-[#555B55] dark:text-[#9FA6A0] mb-1.5';

  const chipHeightClass = inlineRow
    ? 'min-h-[28px] px-2 text-[11px]'
    : 'min-h-[32px] px-2.5 text-xs';
  const positionTagPreview = formatPositionTag(activePositions, {
    singleAxle: useSingleAxleTags,
  });

  const singleLeftActive = activePositions.includes('FL') && !activePositions.includes('FR');
  const singleRightActive = activePositions.includes('FR') && !activePositions.includes('FL');
  const singleBothActive = activePositions.includes('FL') && activePositions.includes('FR');

  return (
    <div className="space-y-2">
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
        <div>
          <label htmlFor={`${idPrefix}-system`} className={labelClass}>
            {isTrailer ? 'Trailer System' : 'System Category'}
          </label>
          <select
            id={`${idPrefix}-system`}
            value={activeSystem.label}
            onChange={(e) => handleSystemChange(e.target.value)}
            className={`${inputClass} ${selectHeightClass}`}
          >
            {systems.map((sys) => (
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
              {isTrailer ? 'Axle & Side Position' : 'Axle & Corner Position'}
              {positionTagPreview ? (
                <span className="ml-1.5 font-mono font-semibold text-[#C96F43]">
                  ({positionTagPreview})
                </span>
              ) : (
                <span className="ml-1 opacity-75">(Optional)</span>
              )}
            </span>
            <div className="flex items-center gap-2">
              {isTrailer && (
                <div
                  role="group"
                  aria-label="Trailer axle layout"
                  className="inline-flex rounded-md bg-[#E3DED4] dark:bg-[#1E211F] p-0.5 text-[10px]"
                >
                  <button
                    type="button"
                    onClick={() => handleTrailerAxleStyleChange('single')}
                    className={`px-2 py-0.5 rounded font-medium transition-colors ${
                      useSingleAxleTags
                        ? 'bg-[#F7F5F0] dark:bg-[#242825] text-[#1A1D1A] dark:text-[#F2EFE9] shadow-xs'
                        : 'text-[#555B55] dark:text-[#9FA6A0]'
                    }`}
                  >
                    Single Axle
                  </button>
                  <button
                    type="button"
                    onClick={() => handleTrailerAxleStyleChange('tandem')}
                    className={`px-2 py-0.5 rounded font-medium transition-colors ${
                      !useSingleAxleTags
                        ? 'bg-[#F7F5F0] dark:bg-[#242825] text-[#1A1D1A] dark:text-[#F2EFE9] shadow-xs'
                        : 'text-[#555B55] dark:text-[#9FA6A0]'
                    }`}
                  >
                    Tandem Axle
                  </button>
                </div>
              )}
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
          </div>

          {useSingleAxleTags ? (
            <div className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  { id: 'left', label: 'Left', active: singleLeftActive },
                  { id: 'right', label: 'Right', active: singleRightActive },
                  { id: 'both', label: 'Both', active: singleBothActive },
                ] as const
              ).map((chip) => (
                <button
                  key={chip.id}
                  type="button"
                  aria-pressed={chip.active}
                  onClick={() => handleSingleAxleToggle(chip.id)}
                  className={`${chipHeightClass} rounded-md border font-medium transition-colors ${
                    chip.active
                      ? 'border-[#C96F43] bg-[#C96F43] text-white'
                      : 'border-[#D4CEC2] dark:border-[#343A35] bg-[#F7F5F0] dark:bg-[#242825] text-[#1A1D1A] dark:text-[#F2EFE9] hover:border-[#C96F43]'
                  }`}
                >
                  {chip.label}
                </button>
              ))}
            </div>
          ) : (
            <div className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  { id: 'front', label: isTrailer ? 'Front Axle' : 'Front' },
                  { id: 'rear', label: isTrailer ? 'Rear Axle' : 'Rear' },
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
          )}
        </div>
      )}
    </div>
  );
};
