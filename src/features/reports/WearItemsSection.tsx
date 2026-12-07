import React, { useMemo, useState } from 'react';
import {
  Activity,
  Archive,
  ChevronDown,
  ChevronUp,
  Edit3,
  Plus,
  RotateCcw,
  Ruler,
  Trash2,
  X,
} from 'lucide-react';
import { IsoDateInput } from '../../components/IsoDateInput';
import {
  calculateWearItemProjection,
  formatBatteryPositionMetadata,
  formatWearValue,
  getWearStarterPresetsForVehicle,
  isBatteryWearItem,
  parseBatteryPositionMetadata,
  type WearItemStarterPreset,
  type WearUnit,
} from '../../domain/wear';
import { formatNumber } from '../../utils/calculations';
import { getLocalDateString } from '../../utils/telemetry';
import {
  WEAR_ITEM_CATEGORIES,
  type Expense,
  type Trip,
  type Vehicle,
  type WearItem,
  type WearItemCategory,
  type WearItemDraft,
  type WearItemReadingEntry,
} from '../../types';

const CATEGORY_LABELS: Record<string, string> = Object.fromEntries(
  WEAR_ITEM_CATEGORIES.map((c) => [c.id, c.label])
);

interface WearItemsSectionProps {
  selectedVehicle: Vehicle;
  latestOdometer: number;
  trips: Trip[];
  expenses: Expense[];
  wearItems: WearItem[];
  onAddWearItem: (draft: WearItemDraft) => Promise<string>;
  onEditWearItem: (wearItemId: string, draft: Partial<WearItemDraft>) => Promise<void>;
  onRemoveWearItem: (wearItemId: string) => Promise<void>;
  onAppendWearReading: (wearItemId: string, reading: WearItemReadingEntry) => Promise<void>;
  onResetWearItemToNew: (
    wearItemId: string,
    input: { date: string; odometer?: number; notes?: string }
  ) => Promise<string | null>;
}

export const WearItemsSection: React.FC<WearItemsSectionProps> = ({
  selectedVehicle,
  latestOdometer,
  trips,
  expenses,
  wearItems,
  onAddWearItem,
  onEditWearItem,
  onRemoveWearItem,
  onAppendWearReading,
  onResetWearItemToNew,
}) => {
  const isTrailer = selectedVehicle.vehicleType === 'trailer';

  const vehicleWearItems = useMemo(
    () => wearItems.filter((w) => w.vehicleId === selectedVehicle.id),
    [wearItems, selectedVehicle.id]
  );

  const activeItems = useMemo(
    () => vehicleWearItems.filter((w) => w.isActive),
    [vehicleWearItems]
  );

  const archivedItems = useMemo(
    () => vehicleWearItems.filter((w) => !w.isActive),
    [vehicleWearItems]
  );

  const starterPresets = useMemo(
    () => getWearStarterPresetsForVehicle(selectedVehicle),
    [selectedVehicle]
  );

  const availableCategories = useMemo(
    () =>
      isTrailer
        ? WEAR_ITEM_CATEGORIES.filter((c) => c.id !== 'drivetrain' && c.id !== 'brakes')
        : WEAR_ITEM_CATEGORIES.filter((c) => c.id !== 'trailer_brakes'),
    [isTrailer]
  );

  const [showArchived, setShowArchived] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  // Add / Edit Wear Item modal
  const [itemModalOpen, setItemModalOpen] = useState(false);
  const [editingItem, setEditingItem] = useState<WearItem | null>(null);
  const [name, setName] = useState('');
  const [category, setCategory] = useState<WearItemCategory>('brakes');
  const [position, setPosition] = useState('Front');
  const [expectedLifespanYears, setExpectedLifespanYears] = useState('5');
  const [unit, setUnit] = useState<WearUnit>('mm');
  const [startingValue, setStartingValue] = useState('12');
  const [minThreshold, setMinThreshold] = useState('3');
  const [installedDate, setInstalledDate] = useState(getLocalDateString());
  const [installedOdometer, setInstalledOdometer] = useState('');
  const [savingItem, setSavingItem] = useState(false);
  const [itemError, setItemError] = useState<string | null>(null);

  // Quick Reading modal
  const [readingTarget, setReadingTarget] = useState<WearItem | null>(null);
  const [readingDate, setReadingDate] = useState(getLocalDateString());
  const [readingOdo, setReadingOdo] = useState('');
  const [readingValue, setReadingValue] = useState('');
  const [readingNotes, setReadingNotes] = useState('');
  const [savingReading, setSavingReading] = useState(false);
  const [readingError, setReadingError] = useState<string | null>(null);

  // Reset to New modal
  const [resetTarget, setResetTarget] = useState<WearItem | null>(null);
  const [resetDate, setResetDate] = useState(getLocalDateString());
  const [resetOdo, setResetOdo] = useState('');
  const [resetNotes, setResetNotes] = useState('');
  const [savingReset, setSavingReset] = useState(false);

  const inputClass =
    'w-full h-10 rounded-lg border border-[#D4CEC2] dark:border-[#343A35] bg-[#FFFFFF] dark:bg-[#1E211F] px-3 text-sm text-[#1A1D1A] dark:text-[#F2EFE9] placeholder:text-[#555B55]/60 dark:placeholder:text-[#9FA6A0]/50 focus:outline-none focus:border-[#C96F43] focus:ring-2 focus:ring-[#C96F43]/20';

  const openAddModal = () => {
    setEditingItem(null);
    setName('');
    setCategory(isTrailer ? 'trailer_brakes' : 'brakes');
    setPosition(isTrailer ? 'Left / Right' : 'Front');
    setExpectedLifespanYears('5');
    setUnit('mm');
    setStartingValue(isTrailer ? '5.5' : '12');
    setMinThreshold(isTrailer ? '1.5' : '3');
    setInstalledDate(getLocalDateString());
    setInstalledOdometer(latestOdometer > 0 ? String(latestOdometer) : '');
    setItemError(null);
    setItemModalOpen(true);
  };

  const openEditModal = (item: WearItem) => {
    setEditingItem(item);
    setName(item.name);
    const matchedCat = WEAR_ITEM_CATEGORIES.find((c) => c.id === item.category)?.id ?? 'other';
    setCategory(matchedCat);
    if (isBatteryWearItem(item)) {
      const meta = parseBatteryPositionMetadata(item.position, item.name);
      setPosition(meta.location);
      setExpectedLifespanYears(String(meta.expectedLifespanYears));
    } else {
      setPosition(item.position);
      setExpectedLifespanYears('5');
    }
    setUnit(item.unit);
    setStartingValue(String(item.startingValue));
    setMinThreshold(String(item.minThreshold));
    setInstalledDate(item.installedDate || '');
    setInstalledOdometer(
      item.installedOdometer !== undefined ? String(item.installedOdometer) : ''
    );
    setItemError(null);
    setItemModalOpen(true);
  };

  const handleQuickAddPreset = async (preset: WearItemStarterPreset) => {
    const today = getLocalDateString();
    const initOdo = latestOdometer > 0 ? Math.round(latestOdometer) : undefined;
    await onAddWearItem({
      vehicleId: selectedVehicle.id,
      name: preset.name,
      category: preset.category,
      position: preset.position,
      unit: preset.unit,
      startingValue: preset.startingValue,
      minThreshold: preset.minThreshold,
      installedDate: today,
      ...(initOdo !== undefined ? { installedOdometer: initOdo } : {}),
      readingsJson: JSON.stringify([
        {
          date: today,
          odometer: initOdo ?? 0,
          value: preset.startingValue,
          notes: 'Initial baseline',
        },
      ]),
      isActive: true,
    });
  };

  const handleSaveItem = async (e: React.FormEvent) => {
    e.preventDefault();
    setItemError(null);

    const trimmedName = name.trim();
    if (!trimmedName) {
      setItemError('Enter a name for this wear item.');
      return;
    }

    const startNum = parseFloat(startingValue);
    const minNum = parseFloat(minThreshold);
    if (!Number.isFinite(startNum) || startNum <= 0) {
      setItemError('Starting value must be greater than 0.');
      return;
    }
    if (!Number.isFinite(minNum) || minNum < 0 || minNum >= startNum) {
      setItemError('Minimum replace threshold must be 0 or greater and less than starting value.');
      return;
    }

    const odoNum = installedOdometer.trim() ? Math.round(Number(installedOdometer)) : undefined;
    if (odoNum !== undefined && (!Number.isFinite(odoNum) || odoNum < 0)) {
      setItemError('Installed odometer must be 0 or greater.');
      return;
    }

    const isBatteryForm = category === 'battery' || /\bbattery\b/i.test(trimmedName);
    let finalPosition = position.trim() || 'All';
    if (isBatteryForm) {
      const yearsNum = parseFloat(expectedLifespanYears);
      if (!Number.isFinite(yearsNum) || yearsNum < 1 || yearsNum > 30) {
        setItemError('Expected battery lifespan must be between 1 and 30 years.');
        return;
      }
      finalPosition = formatBatteryPositionMetadata(
        position.trim() || (isTrailer ? 'House Bank' : 'Engine Bay'),
        yearsNum
      );
    }

    try {
      setSavingItem(true);
      if (editingItem) {
        await onEditWearItem(editingItem.id, {
          name: trimmedName,
          category,
          position: finalPosition,
          unit,
          startingValue: startNum,
          minThreshold: minNum,
          installedDate: installedDate.trim() || undefined,
          installedOdometer: odoNum,
        });
      } else {
        const baselineDate = installedDate.trim() || getLocalDateString();
        await onAddWearItem({
          vehicleId: selectedVehicle.id,
          name: trimmedName,
          category,
          position: finalPosition,
          unit,
          startingValue: startNum,
          minThreshold: minNum,
          installedDate: baselineDate,
          ...(odoNum !== undefined ? { installedOdometer: odoNum } : {}),
          readingsJson: JSON.stringify([
            {
              date: baselineDate,
              odometer: odoNum ?? 0,
              value: startNum,
              notes: 'Initial baseline',
            },
          ]),
          isActive: true,
        });
      }
      setItemModalOpen(false);
    } catch (err) {
      setItemError(err instanceof Error ? err.message : 'Could not save wear item.');
    } finally {
      setSavingItem(false);
    }
  };

  const openReadingModal = (item: WearItem) => {
    setReadingTarget(item);
    setReadingDate(getLocalDateString());
    setReadingOdo(latestOdometer > 0 ? String(latestOdometer) : '0');
    setReadingValue('');
    setReadingNotes('');
    setReadingError(null);
  };

  const handleSaveReading = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!readingTarget) return;
    setReadingError(null);

    const val = parseFloat(readingValue);
    if (!Number.isFinite(val) || val < 0) {
      setReadingError('Enter a valid non-negative measurement.');
      return;
    }
    const odo = readingOdo.trim() ? Math.round(Number(readingOdo)) : 0;
    if (!Number.isFinite(odo) || odo < 0) {
      setReadingError('Enter a valid odometer reading (0 allowed for trailers).');
      return;
    }

    try {
      setSavingReading(true);
      await onAppendWearReading(readingTarget.id, {
        date: readingDate || getLocalDateString(),
        odometer: odo,
        value: val,
        ...(readingNotes.trim() ? { notes: readingNotes.trim() } : {}),
      });
      setReadingTarget(null);
    } catch (err) {
      setReadingError(err instanceof Error ? err.message : 'Could not save measurement.');
    } finally {
      setSavingReading(false);
    }
  };

  const openResetModal = (item: WearItem) => {
    setResetTarget(item);
    setResetDate(getLocalDateString());
    setResetOdo(latestOdometer > 0 ? String(latestOdometer) : '0');
    setResetNotes('');
  };

  const handleConfirmReset = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!resetTarget) return;
    const odo = resetOdo.trim() ? Math.round(Number(resetOdo)) : undefined;
    try {
      setSavingReset(true);
      await onResetWearItemToNew(resetTarget.id, {
        date: resetDate || getLocalDateString(),
        ...(odo !== undefined && Number.isFinite(odo) && odo >= 0 ? { odometer: odo } : {}),
        ...(resetNotes.trim() ? { notes: resetNotes.trim() } : {}),
      });
      setResetTarget(null);
    } finally {
      setSavingReset(false);
    }
  };

  const renderWearCard = (item: WearItem, archived = false) => {
    const { projection, readings, latestReading, batteryAge } = calculateWearItemProjection(item, {
      vehicle: selectedVehicle,
      trips,
      expenses,
      todayIso: getLocalDateString(),
    });
    const effectiveStatus =
      projection.status === 'replace' || batteryAge?.status === 'replace'
        ? 'replace'
        : projection.status === 'low' || batteryAge?.status === 'low'
        ? 'low'
        : 'ok';
    const pct = batteryAge
      ? Math.min(batteryAge.remainingPct, projection.usableLifeRemainingPct ?? 100)
      : projection.usableLifeRemainingPct ?? 0;
    const barColor =
      effectiveStatus === 'replace'
        ? 'bg-[#B8432E]'
        : effectiveStatus === 'low'
        ? 'bg-[#C96F43]'
        : 'bg-[#87968D]';
    const statusTextClass =
      effectiveStatus === 'replace'
        ? 'text-[#B8432E] dark:text-[#F07E68]'
        : effectiveStatus === 'low'
        ? 'text-[#C96F43]'
        : 'text-[#4E5E55] dark:text-[#B5C4BB]';
    const unitRateLabel =
      item.unit === '32nds' ? '/32"' : item.unit === '%' ? '%' : ' mm';

    return (
      <div
        key={item.id}
        className={`rounded-lg border p-3.5 space-y-2.5 ${
          archived
            ? 'border-[#D4CEC2]/70 dark:border-[#343A35]/70 bg-[#EBE7DF]/35 dark:bg-[#181A18]/40 opacity-85'
            : effectiveStatus === 'replace'
            ? 'border-[#B8432E]/50 bg-[#B8432E]/5 dark:bg-[#B8432E]/10'
            : effectiveStatus === 'low'
            ? 'border-[#C96F43]/50 bg-[#C96F43]/6'
            : 'border-[#D4CEC2] dark:border-[#343A35] bg-[#EBE7DF]/45 dark:bg-[#181A18]/45'
        }`}
      >
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-1.5">
              <h4 className="text-sm font-semibold text-[#1A1D1A] dark:text-[#F2EFE9] truncate">
                {item.name}
              </h4>
              <span className="text-[10px] font-medium px-1.5 py-0.5 rounded bg-[#E3DED4] dark:bg-[#1E211F] text-[#555B55] dark:text-[#9FA6A0]">
                {CATEGORY_LABELS[item.category] ?? item.category} · {item.position}
              </span>
              {archived && (
                <span className="text-[10px] font-medium px-1.5 py-0.5 rounded bg-[#D4CEC2]/60 dark:bg-[#343A35] text-[#555B55] dark:text-[#9FA6A0]">
                  Archived
                </span>
              )}
            </div>
            <p className="text-[11px] font-mono tabular-nums text-[#555B55] dark:text-[#9FA6A0] mt-0.5">
              New {formatWearValue(item.startingValue, item.unit)} → Min{' '}
              {formatWearValue(item.minThreshold, item.unit)}
              {item.installedDate ? ` · Installed ${item.installedDate}` : ''}
              {typeof item.installedOdometer === 'number' && item.installedOdometer > 0
                ? ` @ ${formatNumber(item.installedOdometer)} km`
                : ''}
            </p>
          </div>

          <div className="flex items-center gap-1 shrink-0">
            {!archived && (
              <>
                <button
                  type="button"
                  onClick={() => openReadingModal(item)}
                  className="min-h-[30px] px-2.5 rounded-md border border-[#C96F43]/50 bg-[#C96F43]/10 hover:bg-[#C96F43]/20 text-[#C96F43] text-[11px] font-semibold inline-flex items-center gap-1"
                >
                  <Ruler className="w-3 h-3" />
                  Log Check
                </button>
                <button
                  type="button"
                  onClick={() => openResetModal(item)}
                  title="Archive current set and start fresh replacement baseline"
                  className="p-1.5 rounded-md text-[#555B55] dark:text-[#9FA6A0] hover:text-[#1A1D1A] dark:hover:text-[#F2EFE9] hover:bg-[#E3DED4] dark:hover:bg-[#242825]"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => openEditModal(item)}
                  aria-label={`Edit ${item.name}`}
                  className="p-1.5 rounded-md text-[#555B55] dark:text-[#9FA6A0] hover:text-[#1A1D1A] dark:hover:text-[#F2EFE9] hover:bg-[#E3DED4] dark:hover:bg-[#242825]"
                >
                  <Edit3 className="w-3.5 h-3.5" />
                </button>
              </>
            )}
            {confirmDeleteId === item.id ? (
              <div className="inline-flex items-center gap-1">
                <button
                  type="button"
                  onClick={async () => {
                    await onRemoveWearItem(item.id);
                    setConfirmDeleteId(null);
                  }}
                  className="px-2 py-1 rounded bg-[#B8432E] text-white text-[10px] font-semibold"
                >
                  Delete
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmDeleteId(null)}
                  className="px-2 py-1 rounded border border-[#D4CEC2] dark:border-[#343A35] text-[10px]"
                >
                  Cancel
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setConfirmDeleteId(item.id)}
                aria-label={`Delete ${item.name}`}
                className="p-1.5 rounded-md text-[#555B55] dark:text-[#9FA6A0] hover:text-[#C96F43] hover:bg-[#E3DED4] dark:hover:bg-[#242825]"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>

        {/* Usable Life Progress Bar (Age-based for Batteries + Optional Health Check-ins) */}
        {batteryAge ? (
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-mono tabular-nums">
              <span className="font-semibold text-[#1A1D1A] dark:text-[#F2EFE9]">
                Age: {batteryAge.ageYears.toFixed(1)} / {batteryAge.maxAgeYears} yrs
                <span className="font-normal text-[11px] text-[#555B55] dark:text-[#9FA6A0] ml-1.5">
                  · Est. replace {batteryAge.replaceByDate.slice(0, 7)}
                </span>
              </span>
              <span className={`font-semibold ${statusTextClass}`}>
                {batteryAge.status === 'replace'
                  ? 'Replace Now (Age limit reached)'
                  : batteryAge.status === 'low'
                  ? `Due Soon · ${batteryAge.remainingPct}% life left`
                  : `${batteryAge.remainingPct}% expected life`}
              </span>
            </div>
            <div className="h-2 w-full rounded-full bg-[#E3DED4] dark:bg-[#1E211F] overflow-hidden">
              <div
                className={`h-full transition-all ${barColor}`}
                style={{ width: `${batteryAge.remainingPct}%` }}
              />
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono tabular-nums text-[#555B55] dark:text-[#9FA6A0]">
              <span>
                {batteryAge.remainingYears > 0
                  ? `~${batteryAge.remainingYears.toFixed(1)} yrs remaining`
                  : `Past ${batteryAge.maxAgeYears}-yr lifespan by ${Math.abs(
                      batteryAge.remainingYears
                    ).toFixed(1)} yrs`}
                {projection.currentValue !== null && readings.length > 0
                  ? ` · Health check: ${formatWearValue(projection.currentValue, item.unit)}`
                  : ''}
              </span>
              <span>
                {readings.length} {readings.length === 1 ? 'check' : 'checks'}
              </span>
            </div>
          </div>
        ) : (
          <div className="space-y-1">
            <div className="flex items-center justify-between gap-2 text-xs font-mono tabular-nums">
              <span className="font-semibold text-[#1A1D1A] dark:text-[#F2EFE9]">
                Current: {formatWearValue(projection.currentValue, item.unit)}
                {latestReading ? (
                  <span className="font-normal text-[11px] text-[#555B55] dark:text-[#9FA6A0] ml-1.5">
                    ({latestReading.date})
                  </span>
                ) : null}
              </span>
              <span className={`font-semibold ${statusTextClass}`}>
                {projection.currentValue === null
                  ? 'No readings yet'
                  : projection.status === 'replace'
                  ? 'Replace Now (0%)'
                  : projection.status === 'low'
                  ? `Low · ${pct}% left`
                  : `${pct}% usable life`}
              </span>
            </div>
            <div className="h-2 w-full rounded-full bg-[#E3DED4] dark:bg-[#1E211F] overflow-hidden">
              <div className={`h-full transition-all ${barColor}`} style={{ width: `${pct}%` }} />
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono tabular-nums text-[#555B55] dark:text-[#9FA6A0]">
              <span>
                {projection.hasEnoughData && projection.projectedRemainingKm !== null ? (
                  <>
                    ~{formatNumber(projection.projectedRemainingKm)} km remaining
                    {projection.wearRatePer10kKm !== null
                      ? ` · ${projection.wearRatePer10kKm}${unitRateLabel} / 10k km`
                      : ''}
                  </>
                ) : projection.hasEnoughData && projection.wearRatePer10kKm === 0 ? (
                  <>Minimal wear across {formatNumber(projection.spanKm)} km</>
                ) : (
                  <span className="font-sans">
                    Log 2+ checks ≥ 1,000 km apart to project remaining km
                  </span>
                )}
              </span>
              <span>
                {readings.length} {readings.length === 1 ? 'check' : 'checks'}
              </span>
            </div>
          </div>
        )}
      </div>
    );
  };

  return (
    <section className="rounded-xl bg-[#F7F5F0] dark:bg-[#242825] border border-[#D4CEC2] dark:border-[#343A35] p-4 sm:p-5 space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <Activity className="w-4 h-4 text-[#C96F43] shrink-0" />
            <h3 className="text-base font-semibold text-[#1A1D1A] dark:text-[#F2EFE9]">
              Wear Items (Brakes &amp; Consumables)
            </h3>
          </div>
          <p className="text-xs text-[#555B55] dark:text-[#9FA6A0] mt-0.5">
            Track brake pad thickness, trailer electric brake shoes, or custom wear components using
            the shared wear projection engine.
          </p>
        </div>

        <button
          type="button"
          onClick={openAddModal}
          className="min-h-[38px] px-3.5 rounded-lg bg-[#C96F43] hover:bg-[#B05B32] text-white text-xs font-semibold inline-flex items-center gap-1.5 self-start sm:self-auto whitespace-nowrap"
        >
          <Plus className="w-4 h-4" />
          Add Wear Item
        </button>
      </div>

      {/* One-Click Starter Presets (only show presets not already actively tracked by same name) */}
      {(() => {
        const activeNames = new Set(activeItems.map((i) => i.name.toLowerCase()));
        const unusedPresets = starterPresets.filter((p) => !activeNames.has(p.name.toLowerCase()));
        if (unusedPresets.length === 0) return null;
        return (
          <div className="rounded-lg border border-dashed border-[#D4CEC2] dark:border-[#343A35] bg-[#EBE7DF]/35 dark:bg-[#181A18]/35 p-3 space-y-2">
            <span className="block text-[11px] font-semibold text-[#555B55] dark:text-[#9FA6A0]">
              Quick-Add Starter Presets for {selectedVehicle.name}
            </span>
            <div className="flex flex-wrap gap-1.5">
              {unusedPresets.map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => void handleQuickAddPreset(preset)}
                  className="min-h-[34px] px-2.5 py-1 rounded-md border border-[#D4CEC2] dark:border-[#343A35] bg-[#F7F5F0] dark:bg-[#242825] hover:border-[#C96F43] text-xs text-[#1A1D1A] dark:text-[#F2EFE9] inline-flex items-center gap-1.5 transition-colors"
                >
                  <Plus className="w-3.5 h-3.5 text-[#C96F43]" />
                  <span className="font-medium">{preset.name}</span>
                  <span className="text-[10px] font-mono text-[#555B55] dark:text-[#9FA6A0]">
                    ({preset.description})
                  </span>
                </button>
              ))}
            </div>
          </div>
        );
      })()}

      {/* Active Wear Items Grid */}
      {activeItems.length === 0 ? (
        <p className="text-xs text-[#555B55] dark:text-[#9FA6A0] py-2">
          No active brake or consumable wear trackers yet. Click a starter preset above or add a
          custom wear item.
        </p>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
          {activeItems.map((item) => renderWearCard(item, false))}
        </div>
      )}

      {/* Archived Sets Drawer */}
      {archivedItems.length > 0 && (
        <div className="pt-2 border-t border-[#D4CEC2]/70 dark:border-[#343A35]/70">
          <button
            type="button"
            onClick={() => setShowArchived((v) => !v)}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-[#555B55] dark:text-[#9FA6A0] hover:text-[#1A1D1A] dark:hover:text-[#F2EFE9]"
          >
            <Archive className="w-3.5 h-3.5" />
            <span>Archived / Replaced Sets ({archivedItems.length})</span>
            {showArchived ? (
              <ChevronUp className="w-3.5 h-3.5" />
            ) : (
              <ChevronDown className="w-3.5 h-3.5" />
            )}
          </button>
          {showArchived && (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-3 mt-3">
              {archivedItems.map((item) => renderWearCard(item, true))}
            </div>
          )}
        </div>
      )}

      {/* Modal 1: Add / Edit Wear Item */}
      {itemModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4" role="dialog" aria-modal="true">
          <div
            className="fixed inset-0 bg-[#181A18]/60 backdrop-blur-[2px]"
            onClick={() => !savingItem && setItemModalOpen(false)}
          />
          <div className="relative z-10 w-full max-w-lg rounded-xl bg-[#F7F5F0] dark:bg-[#242825] border border-[#D4CEC2] dark:border-[#343A35] shadow-2xl">
            <div className="flex items-center justify-between px-5 py-4 border-b border-[#D4CEC2] dark:border-[#343A35]">
              <h4 className="text-base font-semibold text-[#1A1D1A] dark:text-[#F2EFE9]">
                {editingItem ? 'Edit Wear Item' : `Add Wear Item — ${selectedVehicle.name}`}
              </h4>
              <button
                type="button"
                onClick={() => setItemModalOpen(false)}
                aria-label="Close"
                className="p-1.5 rounded-lg text-[#555B55] dark:text-[#9FA6A0] hover:bg-[#EBE7DF] dark:hover:bg-[#181A18]"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleSaveItem} className="p-5 space-y-3.5">
              <div>
                <label className="block text-xs font-medium text-[#555B55] dark:text-[#9FA6A0] mb-1">
                  Component Name
                </label>
                <input
                  type="text"
                  required
                  maxLength={100}
                  placeholder={isTrailer ? 'e.g. Electric Brake Shoes' : 'e.g. Front Brake Pads'}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className={inputClass}
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                <div>
                  <label className="block text-xs font-medium text-[#555B55] dark:text-[#9FA6A0] mb-1">
                    Category
                  </label>
                  <select
                    value={category}
                    onChange={(e) => {
                      const nextCat = e.target.value as WearItemCategory;
                      setCategory(nextCat);
                      if (!editingItem && nextCat === 'battery') {
                        setUnit('%');
                        setStartingValue('100');
                        setMinThreshold('50');
                        setPosition(isTrailer ? 'House Bank' : 'Engine Bay');
                      }
                    }}
                    className={inputClass}
                  >
                    {availableCategories.map((cat) => (
                      <option key={cat.id} value={cat.id}>
                        {cat.label}
                      </option>
                    ))}
                    {!availableCategories.some((c) => c.id === category) && (
                      <option value={category}>{CATEGORY_LABELS[category] ?? category}</option>
                    )}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#555B55] dark:text-[#9FA6A0] mb-1">
                    {category === 'battery' ? 'Location' : 'Position / Axle'}
                  </label>
                  <input
                    type="text"
                    maxLength={40}
                    placeholder={
                      category === 'battery'
                        ? isTrailer
                          ? 'House Bank, Tongue'
                          : 'Engine Bay'
                        : isTrailer
                        ? 'Left / Right, Front Axle'
                        : 'Front, Rear, All'
                    }
                    value={position}
                    onChange={(e) => setPosition(e.target.value)}
                    className={inputClass}
                  />
                </div>
                {category === 'battery' ? (
                  <div>
                    <label className="block text-xs font-medium text-[#555B55] dark:text-[#9FA6A0] mb-1">
                      Expected Lifespan (yrs)
                    </label>
                    <input
                      type="number"
                      step="0.5"
                      min="1"
                      max="30"
                      required
                      value={expectedLifespanYears}
                      onChange={(e) => setExpectedLifespanYears(e.target.value)}
                      className={`${inputClass} font-mono tabular-nums`}
                    />
                  </div>
                ) : (
                  <div>
                    <label className="block text-xs font-medium text-[#555B55] dark:text-[#9FA6A0] mb-1">
                      Unit
                    </label>
                    <select
                      value={unit}
                      onChange={(e) => {
                        const nextUnit = e.target.value as WearUnit;
                        setUnit(nextUnit);
                        if (!editingItem) {
                          if (nextUnit === '%') {
                            setStartingValue('100');
                            setMinThreshold('20');
                          } else if (nextUnit === '32nds') {
                            setStartingValue('15');
                            setMinThreshold('4');
                          } else {
                            setStartingValue(isTrailer ? '5.5' : '12');
                            setMinThreshold(isTrailer ? '1.5' : '3');
                          }
                        }
                      }}
                      className={inputClass}
                    >
                      <option value="mm">mm</option>
                      <option value="32nds">32nds&quot;</option>
                      <option value="%">% remaining</option>
                    </select>
                  </div>
                )}
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="block text-xs font-medium text-[#555B55] dark:text-[#9FA6A0] mb-1">
                    Starting Value ({unit === '32nds' ? '32nds"' : unit})
                  </label>
                  <input
                    type="number"
                    step="0.1"
                    min="0.1"
                    required
                    value={startingValue}
                    onChange={(e) => setStartingValue(e.target.value)}
                    className={`${inputClass} font-mono tabular-nums`}
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#555B55] dark:text-[#9FA6A0] mb-1">
                    Replace Threshold ({unit === '32nds' ? '32nds"' : unit})
                  </label>
                  <input
                    type="number"
                    step="0.1"
                    min="0"
                    required
                    value={minThreshold}
                    onChange={(e) => setMinThreshold(e.target.value)}
                    className={`${inputClass} font-mono tabular-nums`}
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="block text-xs font-medium text-[#555B55] dark:text-[#9FA6A0] mb-1">
                    Installed Date
                  </label>
                  <IsoDateInput
                    ariaLabel="Wear Item Installed Date"
                    value={installedDate}
                    onChange={setInstalledDate}
                    className={inputClass}
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#555B55] dark:text-[#9FA6A0] mb-1">
                    Installed Odometer (km)
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="1"
                    placeholder={latestOdometer > 0 ? String(latestOdometer) : '0'}
                    value={installedOdometer}
                    onChange={(e) => setInstalledOdometer(e.target.value)}
                    className={`${inputClass} font-mono tabular-nums`}
                  />
                </div>
              </div>

              {itemError && (
                <p role="alert" className="text-xs font-medium text-[#C96F43]">
                  {itemError}
                </p>
              )}

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setItemModalOpen(false)}
                  className="h-10 px-4 rounded-lg border border-[#D4CEC2] dark:border-[#343A35] text-xs font-medium"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingItem}
                  className="h-10 px-5 rounded-lg bg-[#C96F43] hover:bg-[#B05B32] disabled:opacity-50 text-white text-xs font-semibold"
                >
                  {savingItem ? 'Saving…' : editingItem ? 'Update Item' : 'Save Item'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal 2: Quick Log Reading */}
      {readingTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4" role="dialog" aria-modal="true">
          <div
            className="fixed inset-0 bg-[#181A18]/60 backdrop-blur-[2px]"
            onClick={() => !savingReading && setReadingTarget(null)}
          />
          <div className="relative z-10 w-full max-w-md rounded-xl bg-[#F7F5F0] dark:bg-[#242825] border border-[#D4CEC2] dark:border-[#343A35] shadow-2xl">
            <div className="flex items-center justify-between px-5 py-4 border-b border-[#D4CEC2] dark:border-[#343A35]">
              <div>
                <h4 className="text-base font-semibold text-[#1A1D1A] dark:text-[#F2EFE9]">
                  Log Wear Measurement
                </h4>
                <p className="text-xs text-[#555B55] dark:text-[#9FA6A0]">
                  {readingTarget.name} ({readingTarget.position})
                </p>
              </div>
              <button
                type="button"
                onClick={() => setReadingTarget(null)}
                aria-label="Close"
                className="p-1.5 rounded-lg text-[#555B55] dark:text-[#9FA6A0] hover:bg-[#EBE7DF] dark:hover:bg-[#181A18]"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleSaveReading} className="p-5 space-y-3.5">
              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="block text-xs font-medium text-[#555B55] dark:text-[#9FA6A0] mb-1">
                    Date
                  </label>
                  <IsoDateInput
                    required
                    ariaLabel="Measurement Date"
                    value={readingDate}
                    onChange={setReadingDate}
                    className={inputClass}
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#555B55] dark:text-[#9FA6A0] mb-1">
                    {isTrailer ? 'Towed Odo (km)' : 'Odometer (km)'}
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="1"
                    value={readingOdo}
                    onChange={(e) => setReadingOdo(e.target.value)}
                    className={`${inputClass} font-mono tabular-nums`}
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-[#555B55] dark:text-[#9FA6A0] mb-1">
                  Measured Value ({readingTarget.unit === '32nds' ? '32nds"' : readingTarget.unit})
                </label>
                <input
                  type="number"
                  step="0.1"
                  min="0"
                  required
                  placeholder={`New ${readingTarget.startingValue}, replace ≤ ${readingTarget.minThreshold}`}
                  value={readingValue}
                  onChange={(e) => setReadingValue(e.target.value)}
                  className={`${inputClass} font-mono tabular-nums`}
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#555B55] dark:text-[#9FA6A0] mb-1">
                  Notes (Optional)
                </label>
                <input
                  type="text"
                  maxLength={200}
                  placeholder="e.g. Even inner/outer wear during tire rotation"
                  value={readingNotes}
                  onChange={(e) => setReadingNotes(e.target.value)}
                  className={inputClass}
                />
              </div>

              {readingError && (
                <p role="alert" className="text-xs font-medium text-[#C96F43]">
                  {readingError}
                </p>
              )}

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setReadingTarget(null)}
                  className="h-10 px-4 rounded-lg border border-[#D4CEC2] dark:border-[#343A35] text-xs font-medium"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingReading}
                  className="h-10 px-5 rounded-lg bg-[#C96F43] hover:bg-[#B05B32] disabled:opacity-50 text-white text-xs font-semibold"
                >
                  {savingReading ? 'Saving…' : 'Record Check'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal 3: Reset Wear Item to New */}
      {resetTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4" role="dialog" aria-modal="true">
          <div
            className="fixed inset-0 bg-[#181A18]/60 backdrop-blur-[2px]"
            onClick={() => !savingReset && setResetTarget(null)}
          />
          <div className="relative z-10 w-full max-w-md rounded-xl bg-[#F7F5F0] dark:bg-[#242825] border border-[#D4CEC2] dark:border-[#343A35] shadow-2xl">
            <div className="flex items-center justify-between px-5 py-4 border-b border-[#D4CEC2] dark:border-[#343A35]">
              <div>
                <h4 className="text-base font-semibold text-[#1A1D1A] dark:text-[#F2EFE9]">
                  Reset Wear to New
                </h4>
                <p className="text-xs text-[#555B55] dark:text-[#9FA6A0]">
                  Archives current {resetTarget.name} set and starts a fresh baseline at{' '}
                  {formatWearValue(resetTarget.startingValue, resetTarget.unit)}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setResetTarget(null)}
                aria-label="Close"
                className="p-1.5 rounded-lg text-[#555B55] dark:text-[#9FA6A0] hover:bg-[#EBE7DF] dark:hover:bg-[#181A18]"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleConfirmReset} className="p-5 space-y-3.5">
              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="block text-xs font-medium text-[#555B55] dark:text-[#9FA6A0] mb-1">
                    Replacement Date
                  </label>
                  <IsoDateInput
                    required
                    ariaLabel="Replacement Date"
                    value={resetDate}
                    onChange={setResetDate}
                    className={inputClass}
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#555B55] dark:text-[#9FA6A0] mb-1">
                    Odometer (km)
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="1"
                    value={resetOdo}
                    onChange={(e) => setResetOdo(e.target.value)}
                    className={`${inputClass} font-mono tabular-nums`}
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-[#555B55] dark:text-[#9FA6A0] mb-1">
                  Notes (Optional)
                </label>
                <input
                  type="text"
                  maxLength={200}
                  placeholder="e.g. Installed Akebono ceramic pads + rotors"
                  value={resetNotes}
                  onChange={(e) => setResetNotes(e.target.value)}
                  className={inputClass}
                />
              </div>
              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setResetTarget(null)}
                  className="h-10 px-4 rounded-lg border border-[#D4CEC2] dark:border-[#343A35] text-xs font-medium"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingReset}
                  className="h-10 px-5 rounded-lg bg-[#C96F43] hover:bg-[#B05B32] disabled:opacity-50 text-white text-xs font-semibold"
                >
                  {savingReset ? 'Resetting…' : 'Archive & Start New'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </section>
  );
};
