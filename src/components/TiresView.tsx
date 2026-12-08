import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeftRight,
  ArrowUpRight,
  CalendarClock,
  Caravan,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  CircleDot,
  Clock,
  Edit3,
  Fuel,
  Gauge,
  History,
  Layers,
  Mountain,
  Plus,
  RefreshCw,
  Route,
  Ruler,
  Snowflake,
  Sun,
  Trash2,
  Wrench,
  X,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { IsoDateInput } from './IsoDateInput';
import {
  calculateTireAgeStatus,
  calculateTireSetStats,
  formatBulkPeriodLabel,
  formatCurrency,
  formatNumber,
  getEffectiveAssetOdometer,
  getTireSetMileageBreakdown,
  getTrailerOdometerAtDate,
  getUnlinkedServiceRotationsForVehicle,
  isServiceSyncedRotationEventId,
  type AgeExpectancyStatus,
  type TireMileageTransactionKind,
  type TireSetMileageBreakdown,
} from '../utils/calculations';
import { getLocalDateString, getLocalTimeString } from '../utils/telemetry';
import {
  TIRE_ROTATION_PATTERNS,
  TIRE_SEASON_META,
  getTrailerTypeLabel,
  type Expense,
  type TireEvent,
  type TireEventType,
  type TireSeason,
  type TireSet,
  type TireSetStatus,
  type TireTreadUnit,
} from '../types';
import { formatWearValue } from '../domain/wear';

const SEASON_ORDER: TireSeason[] = ['all_season', 'winter', 'all_terrain', 'summer'];

const EVENT_LABELS: Record<TireEventType, { label: string; colorClass: string }> = {
  mount: {
    label: 'Mounted / Installed',
    colorClass: 'text-[#4E5E55] dark:text-[#B5C4BB] bg-[#87968D]/15 border-[#87968D]/30',
  },
  remove: {
    label: 'Removed / Stored',
    colorClass: 'text-[#4B6B7A] dark:text-[#96B8C8] bg-[#4B6B7A]/12 border-[#4B6B7A]/30',
  },
  rotate: {
    label: 'Rotated',
    colorClass: 'text-[#C96F43] bg-[#C96F43]/12 border-[#C96F43]/30',
  },
  inspect: {
    label: 'Tread Check',
    colorClass: 'text-[#555B55] dark:text-[#9FA6A0] bg-[#E3DED4]/70 dark:bg-[#1E211F] border-[#D4CEC2] dark:border-[#343A35]',
  },
};

function parseOptionalFloat(val: string): number | undefined {
  const trimmed = val.trim();
  if (!trimmed) return undefined;
  const num = Number(trimmed);
  return Number.isFinite(num) && num >= 0 ? Number(num.toFixed(1)) : undefined;
}

interface TiresViewProps {
  vehicleId?: string;
  embedded?: boolean;
  onOpenTrip?: (tripId: string) => void;
  onEditExpense?: (expense: Expense) => void;
}

export const TiresView: React.FC<TiresViewProps> = ({
  vehicleId,
  embedded = false,
  onOpenTrip,
  onEditExpense,
}) => {
  const {
    vehicles,
    motorizedVehicles,
    activeVehicleId,
    trips,
    expenses,
    maintenancePlans,
    tireSets,
    tireEvents,
    driverDisplayName,
    addTireSet,
    editTireSet,
    removeTireSet,
    addTireEvent,
    removeTireEvent,
    performSeasonalTireSwap,
  } = useApp();

  const [selectedVehicleId, setSelectedVehicleId] = useState<string>(
    vehicleId || activeVehicleId || vehicles[0]?.id || ''
  );
  const [historySetFilter, setHistorySetFilter] = useState<string>('all');
  const [confirmDeleteSetId, setConfirmDeleteSetId] = useState<string | null>(null);
  const [confirmDeleteEventId, setConfirmDeleteEventId] = useState<string | null>(null);
  const [expandedBreakdownSetIds, setExpandedBreakdownSetIds] = useState<Set<string>>(
    () => new Set()
  );

  const toggleBreakdownSet = (setId: string) => {
    setExpandedBreakdownSetIds((prev) => {
      const next = new Set(prev);
      if (next.has(setId)) next.delete(setId);
      else next.add(setId);
      return next;
    });
  };

  // Sync vehicle/trailer scope with parent Vehicle Report module or global active asset
  useEffect(() => {
    if (vehicleId) {
      setSelectedVehicleId(vehicleId);
      setHistorySetFilter('all');
      return;
    }
    if (activeVehicleId && vehicles.some((v) => v.id === activeVehicleId)) {
      setSelectedVehicleId(activeVehicleId);
      setHistorySetFilter('all');
      return;
    }
    if (vehicles.length === 0) {
      setSelectedVehicleId('');
      return;
    }
    if (!vehicles.some((v) => v.id === selectedVehicleId)) {
      setSelectedVehicleId(vehicles[0].id);
    }
  }, [vehicleId, activeVehicleId, vehicles, selectedVehicleId]);

  const effectiveVehicleId = vehicleId || activeVehicleId || selectedVehicleId;

  const activeVehicle = useMemo(
    () => vehicles.find((v) => v.id === effectiveVehicleId) || vehicles[0] || null,
    [vehicles, effectiveVehicleId]
  );

  const isTrailerActive = activeVehicle?.vehicleType === 'trailer';

  const latestOdo = useMemo(() => {
    if (!activeVehicle) return 0;
    return getEffectiveAssetOdometer(
      activeVehicle,
      trips,
      expenses,
      motorizedVehicles,
      tireEvents
    );
  }, [activeVehicle, trips, expenses, motorizedVehicles, tireEvents]);

  const vehicleTireSets = useMemo(() => {
    if (!activeVehicle) return [];
    const statusRank: Record<TireSetStatus, number> = { mounted: 0, stored: 1, retired: 2 };
    return tireSets
      .filter((s) => s.vehicleId === activeVehicle.id)
      .sort((a, b) => {
        if (statusRank[a.status] !== statusRank[b.status]) {
          return statusRank[a.status] - statusRank[b.status];
        }
        return a.name.localeCompare(b.name);
      });
  }, [tireSets, activeVehicle]);

  const mountedSet = useMemo(
    () => vehicleTireSets.find((s) => s.status === 'mounted') || null,
    [vehicleTireSets]
  );

  const storedSets = useMemo(
    () => vehicleTireSets.filter((s) => s.status === 'stored'),
    [vehicleTireSets]
  );

  const trailerTireContext = useMemo(
    () =>
      isTrailerActive && activeVehicle
        ? { trailer: activeVehicle, trips, vehicles: motorizedVehicles }
        : undefined,
    [isTrailerActive, activeVehicle, trips, motorizedVehicles]
  );

  const statsBySetId = useMemo(() => {
    const map = new Map<string, ReturnType<typeof calculateTireSetStats>>();
    for (const set of vehicleTireSets) {
      map.set(
        set.id,
        calculateTireSetStats(
          set,
          tireEvents,
          latestOdo,
          expenses,
          maintenancePlans,
          trailerTireContext
        )
      );
    }
    return map;
  }, [vehicleTireSets, tireEvents, latestOdo, expenses, maintenancePlans, trailerTireContext]);

  const todayIso = getLocalDateString();

  const ageBySetId = useMemo(() => {
    const map = new Map<string, AgeExpectancyStatus | null>();
    for (const set of vehicleTireSets) {
      map.set(set.id, calculateTireAgeStatus(set, tireEvents, activeVehicle, todayIso));
    }
    return map;
  }, [vehicleTireSets, tireEvents, activeVehicle, todayIso]);

  const breakdownBySetId = useMemo(() => {
    const map = new Map<string, TireSetMileageBreakdown>();
    for (const set of vehicleTireSets) {
      map.set(
        set.id,
        getTireSetMileageBreakdown(
          set,
          tireEvents,
          activeVehicle,
          trips,
          expenses,
          motorizedVehicles,
          latestOdo
        )
      );
    }
    return map;
  }, [vehicleTireSets, tireEvents, activeVehicle, trips, expenses, motorizedVehicles, latestOdo]);

  const expenseMap = useMemo(() => new Map(expenses.map((exp) => [exp.id, exp])), [expenses]);

  const tireSetById = useMemo(() => new Map(tireSets.map((s) => [s.id, s])), [tireSets]);

  type TimelineEntry =
    | { kind: 'tire_event'; date: string; time?: string; odometer: number; event: TireEvent }
    | {
        kind: 'service_expense';
        date: string;
        time?: string;
        odometer: number;
        tireSetId: string;
        expense: Expense;
      };

  const historyTimeline = useMemo<TimelineEntry[]>(() => {
    if (!activeVehicle) return [];
    const entries: TimelineEntry[] = [];

    for (const ev of tireEvents) {
      if (ev.vehicleId !== activeVehicle.id) continue;
      if (historySetFilter !== 'all' && ev.tireSetId !== historySetFilter) continue;
      entries.push({
        kind: 'tire_event',
        date: ev.date,
        time: ev.time,
        odometer: ev.odometer,
        event: ev,
      });
    }

    const unlinkedServiceRotations = getUnlinkedServiceRotationsForVehicle(
      activeVehicle.id,
      vehicleTireSets,
      tireEvents,
      expenses,
      maintenancePlans
    );
    for (const match of unlinkedServiceRotations) {
      if (historySetFilter !== 'all' && match.tireSetId !== historySetFilter) continue;
      entries.push({
        kind: 'service_expense',
        date: match.expense.date,
        time: match.expense.time,
        odometer: match.expense.odometer,
        tireSetId: match.tireSetId,
        expense: match.expense,
      });
    }

    return entries.sort((a, b) => {
      const dCmp = b.date.localeCompare(a.date);
      if (dCmp !== 0) return dCmp;
      const tCmp = (b.time || '').localeCompare(a.time || '');
      if (tCmp !== 0) return tCmp;
      return b.odometer - a.odometer;
    });
  }, [
    tireEvents,
    activeVehicle,
    historySetFilter,
    vehicleTireSets,
    expenses,
    maintenancePlans,
  ]);

  // --- Add / Edit Tire Set Modal State ---
  const [setModalOpen, setSetModalOpen] = useState(false);
  const [editingSet, setEditingSet] = useState<TireSet | null>(null);
  const [setName, setSetName] = useState('');
  const [setSeason, setSetSeason] = useState<TireSeason>('all_season');
  const [setBrand, setSetBrand] = useState('');
  const [setModel, setSetModel] = useState('');
  const [setSize, setSetSize] = useState('');
  const [setDot, setSetDot] = useState('');
  const [setPurchaseDate, setSetPurchaseDate] = useState('');
  const [setPurchaseCost, setSetPurchaseCost] = useState('');
  const [setWarrantyKm, setSetWarrantyKm] = useState('');
  const [setRotationIntervalKm, setSetRotationIntervalKm] = useState('10000');
  const [setInitialTread, setSetInitialTread] = useState('');
  const [setMinTread, setSetMinTread] = useState('');
  const [setTreadUnit, setSetTreadUnit] = useState<TireTreadUnit>('mm');
  const [setInstalledDate, setSetInstalledDate] = useState('');
  const [setInstalledTime, setSetInstalledTime] = useState('');
  const [setInstalledOdometer, setSetInstalledOdometer] = useState('');
  const [setStatus, setSetStatus] = useState<TireSetStatus>('stored');
  const [setNotes, setSetNotes] = useState('');
  const [savingSet, setSavingSet] = useState(false);
  const [setError, setSetError] = useState<string | null>(null);

  const getDefaultMinTread = (season: TireSeason, unit: TireTreadUnit): string => {
    if (unit === '32nds') {
      return !isTrailerActive && season === 'winter' ? '5' : '3';
    }
    return !isTrailerActive && season === 'winter' ? '4.0' : '2.5';
  };

  const openAddSetModal = (presetSeason: TireSeason = 'all_season') => {
    const defaultMounted = !mountedSet;
    setEditingSet(null);
    setSetName('');
    setSetSeason(presetSeason);
    setSetBrand('');
    setSetModel('');
    setSetSize('');
    setSetDot('');
    setSetPurchaseDate(getLocalDateString());
    setSetPurchaseCost('');
    setSetWarrantyKm('');
    setSetRotationIntervalKm(presetSeason === 'winter' ? '8000' : '10000');
    setSetTreadUnit('mm');
    setSetInitialTread('');
    setSetMinTread(getDefaultMinTread(presetSeason, 'mm'));
    const today = getLocalDateString();
    const nowTime = getLocalTimeString();
    const initialSuggestedOdo =
      defaultMounted && isTrailerActive && activeVehicle
        ? getTrailerOdometerAtDate(activeVehicle, today, trips, expenses, nowTime, motorizedVehicles)
        : latestOdo;
    setSetInstalledDate(defaultMounted ? today : '');
    setSetInstalledTime(defaultMounted ? nowTime : '');
    setSetInstalledOdometer(
      defaultMounted && (initialSuggestedOdo > 0 || isTrailerActive)
        ? String(initialSuggestedOdo)
        : ''
    );
    setSetStatus(defaultMounted ? 'mounted' : 'stored');
    setSetNotes('');
    setSetError(null);
    setSetModalOpen(true);
  };

  const openEditSetModal = (set: TireSet) => {
    const stats = statsBySetId.get(set.id);
    const unit: TireTreadUnit = set.treadUnit === '32nds' ? '32nds' : 'mm';
    setEditingSet(set);
    setSetName(set.name);
    setSetSeason(set.season);
    setSetBrand(set.brand);
    setSetModel(set.model);
    setSetSize(set.size);
    setSetDot(set.dotCode || '');
    setSetPurchaseDate(set.purchaseDate || '');
    setSetPurchaseCost(set.purchaseCost !== undefined ? String(set.purchaseCost) : '');
    setSetWarrantyKm(set.warrantyKm !== undefined ? String(set.warrantyKm) : '');
    setSetRotationIntervalKm(String(set.rotationIntervalKm || 10000));
    setSetTreadUnit(unit);
    const existingStart = set.startingTreadDepth ?? set.initialTreadDepthMm;
    setSetInitialTread(existingStart !== undefined ? String(existingStart) : '');
    setSetMinTread(
      set.minTreadDepth !== undefined
        ? String(set.minTreadDepth)
        : getDefaultMinTread(set.season, unit)
    );
    setSetInstalledDate(set.installedDate || stats?.lastMountEvent?.date || '');
    setSetInstalledTime(set.installedTime || stats?.lastMountEvent?.time || '');
    const effectiveInstalledOdo =
      set.installedOdometer !== undefined
        ? set.installedOdometer
        : stats?.lastMountEvent?.odometer;
    setSetInstalledOdometer(
      effectiveInstalledOdo !== undefined ? String(effectiveInstalledOdo) : ''
    );
    setSetStatus(set.status);
    setSetNotes(set.notes);
    setSetError(null);
    setSetModalOpen(true);
  };

  const handleSaveTireSet = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeVehicle) return;
    setSetError(null);

    const displayName =
      setName.trim() ||
      [setBrand.trim(), setModel.trim(), `(${TIRE_SEASON_META[setSeason].shortLabel})`]
        .filter(Boolean)
        .join(' ');
    if (!displayName) {
      setSetError('Enter a name or brand/model for this tire set.');
      return;
    }

    const rotInterval = parseInt(setRotationIntervalKm, 10);
    if (!Number.isFinite(rotInterval) || rotInterval < 1000) {
      setSetError('Rotation interval must be at least 1,000 km.');
      return;
    }

    const costNum = setPurchaseCost.trim() ? parseFloat(setPurchaseCost) : undefined;
    const warrantyNum = setWarrantyKm.trim() ? parseInt(setWarrantyKm, 10) : undefined;
    const initTreadNum = parseOptionalFloat(setInitialTread);
    const minTreadNum = parseOptionalFloat(setMinTread);
    if (
      initTreadNum !== undefined &&
      minTreadNum !== undefined &&
      minTreadNum >= initTreadNum
    ) {
      setSetError('Minimum replace threshold must be less than starting tread depth.');
      return;
    }
    const installedOdoNum = setInstalledOdometer.trim()
      ? Math.round(Number(setInstalledOdometer))
      : undefined;
    if (
      installedOdoNum !== undefined &&
      (!Number.isFinite(installedOdoNum) || installedOdoNum < 0)
    ) {
      setSetError('Installed odometer must be 0 or greater.');
      return;
    }

    const draft = {
      vehicleId: activeVehicle.id,
      name: displayName.slice(0, 100),
      season: setSeason,
      brand: setBrand.trim().slice(0, 60),
      model: setModel.trim().slice(0, 80),
      size: setSize.trim().slice(0, 40),
      ...(setDot.trim() ? { dotCode: setDot.trim().slice(0, 20) } : {}),
      ...(setPurchaseDate.trim() ? { purchaseDate: setPurchaseDate.trim() } : {}),
      ...(costNum !== undefined && Number.isFinite(costNum) && costNum >= 0
        ? { purchaseCost: Number(costNum.toFixed(2)) }
        : {}),
      ...(warrantyNum !== undefined && Number.isFinite(warrantyNum) && warrantyNum > 0
        ? { warrantyKm: warrantyNum }
        : {}),
      rotationIntervalKm: rotInterval,
      initialTreadDepthMm: initTreadNum,
      startingTreadDepth: initTreadNum,
      minTreadDepth: minTreadNum,
      treadUnit: setTreadUnit,
      installedDate: setInstalledDate.trim() || undefined,
      installedTime: setInstalledTime.trim() || undefined,
      installedOdometer: installedOdoNum,
      status: setStatus,
      notes: setNotes.trim().slice(0, 500),
    };

    try {
      setSavingSet(true);
      if (editingSet) {
        await editTireSet(editingSet.id, draft);
      } else {
        const newId = await addTireSet(draft);
        // If created as Mounted and we have an install or current odometer, log initial mount baseline
        const mountOdo = installedOdoNum !== undefined ? installedOdoNum : latestOdo;
        if (setStatus === 'mounted' && mountOdo >= 0) {
          await addTireEvent(
            {
              vehicleId: activeVehicle.id,
              tireSetId: newId,
              eventType: 'mount',
              date: setInstalledDate.trim() || getLocalDateString(),
              time: setInstalledTime.trim() || getLocalTimeString(),
              odometer: mountOdo,
              treadDepthFL: initTreadNum,
              treadDepthFR: initTreadNum,
              treadDepthRL: initTreadNum,
              treadDepthRR: initTreadNum,
              notes: 'Initial mounted baseline recorded when adding tire set.',
              submittedBy: driverDisplayName,
            },
            { updateSetStatus: 'mounted' }
          );
        }
      }
      setSetModalOpen(false);
    } catch (err) {
      setSetError(err instanceof Error ? err.message : 'Could not save tire set.');
    } finally {
      setSavingSet(false);
    }
  };

  // --- Seasonal Swap Modal State ---
  const [swapModalOpen, setSwapModalOpen] = useState(false);
  const [swapRemoveSetId, setSwapRemoveSetId] = useState('');
  const [swapMountSetId, setSwapMountSetId] = useState('');
  const [swapDate, setSwapDate] = useState(getLocalDateString());
  const [swapTime, setSwapTime] = useState(getLocalTimeString());
  const [swapOdo, setSwapOdo] = useState('');
  const [swapFl, setSwapFl] = useState('');
  const [swapFr, setSwapFr] = useState('');
  const [swapRl, setSwapRl] = useState('');
  const [swapRr, setSwapRr] = useState('');
  const [swapPattern, setSwapPattern] = useState<string>('Front-to-Rear');
  const [swapNotes, setSwapNotes] = useState('');
  const [savingSwap, setSavingSwap] = useState(false);
  const [swapError, setSwapError] = useState<string | null>(null);

  const openSwapModal = (preferredMountId?: string) => {
    const outgoingId = mountedSet?.id || '';
    const incomingId =
      preferredMountId ||
      storedSets.find((s) => s.id !== outgoingId)?.id ||
      vehicleTireSets.find((s) => s.id !== outgoingId)?.id ||
      '';
    setSwapRemoveSetId(outgoingId);
    setSwapMountSetId(incomingId);
    setSwapDate(getLocalDateString());
    setSwapTime(getLocalTimeString());
    setSwapOdo(latestOdo > 0 ? String(latestOdo) : '');
    setSwapFl('');
    setSwapFr('');
    setSwapRl('');
    setSwapRr('');
    setSwapPattern('Front-to-Rear');
    setSwapNotes('');
    setSwapError(null);
    setSwapModalOpen(true);
  };

  const handleConfirmSwap = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeVehicle) return;
    setSwapError(null);

    if (!swapMountSetId) {
      setSwapError('Select the tire set being installed.');
      return;
    }
    if (swapRemoveSetId && swapRemoveSetId === swapMountSetId) {
      setSwapError('Outgoing and incoming tire sets must be different.');
      return;
    }
    const parsedOdo = parseInt(swapOdo, 10);
    if (!Number.isFinite(parsedOdo) || parsedOdo < 0) {
      setSwapError('Enter the current vehicle odometer in km.');
      return;
    }

    try {
      setSavingSwap(true);
      await performSeasonalTireSwap({
        vehicleId: activeVehicle.id,
        removeSetId: swapRemoveSetId || undefined,
        mountSetId: swapMountSetId,
        date: swapDate,
        time: swapTime.trim() || undefined,
        odometer: parsedOdo,
        removedTread: {
          fl: parseOptionalFloat(swapFl),
          fr: parseOptionalFloat(swapFr),
          rl: parseOptionalFloat(swapRl),
          rr: parseOptionalFloat(swapRr),
        },
        rotationPattern: swapPattern,
        notes: swapNotes.trim(),
      });
      setSwapModalOpen(false);
    } catch (err) {
      setSwapError(err instanceof Error ? err.message : 'Could not record seasonal swap.');
    } finally {
      setSavingSwap(false);
    }
  };

  // --- Log Single Tire Event (Rotation / Tread Check / Mount / Remove) Modal State ---
  const [eventModalOpen, setEventModalOpen] = useState(false);
  const [evTireSetId, setEvTireSetId] = useState('');
  const [evType, setEvType] = useState<TireEventType>('rotate');
  const [evDate, setEvDate] = useState(getLocalDateString());
  const [evTime, setEvTime] = useState(getLocalTimeString());
  const [evOdo, setEvOdo] = useState('');
  const [evFl, setEvFl] = useState('');
  const [evFr, setEvFr] = useState('');
  const [evRl, setEvRl] = useState('');
  const [evRr, setEvRr] = useState('');
  const [evPattern, setEvPattern] = useState<string>('Front-to-Rear');
  const [evNotes, setEvNotes] = useState('');
  const [savingEvent, setSavingEvent] = useState(false);
  const [eventError, setEventError] = useState<string | null>(null);

  const openEventModal = (set: TireSet, defaultType: TireEventType) => {
    setEvTireSetId(set.id);
    setEvType(defaultType);
    setEvDate(getLocalDateString());
    setEvTime(getLocalTimeString());
    setEvOdo(latestOdo > 0 ? String(latestOdo) : '');
    setEvFl('');
    setEvFr('');
    setEvRl('');
    setEvRr('');
    setEvPattern(defaultType === 'rotate' ? 'Front-to-Rear' : '');
    setEvNotes('');
    setEventError(null);
    setEventModalOpen(true);
  };

  const handleSaveTireEvent = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeVehicle || !evTireSetId) return;
    setEventError(null);

    const parsedOdo = parseInt(evOdo, 10);
    if (!Number.isFinite(parsedOdo) || parsedOdo < 0) {
      setEventError('Enter a valid odometer reading in km.');
      return;
    }

    try {
      setSavingEvent(true);
      await addTireEvent({
        vehicleId: activeVehicle.id,
        tireSetId: evTireSetId,
        eventType: evType,
        date: evDate,
        time: evTime.trim() || undefined,
        odometer: parsedOdo,
        treadDepthFL: parseOptionalFloat(evFl),
        treadDepthFR: parseOptionalFloat(evFr),
        treadDepthRL: parseOptionalFloat(evRl),
        treadDepthRR: parseOptionalFloat(evRr),
        rotationPattern:
          evType === 'rotate' || evType === 'mount' ? evPattern.trim() || undefined : undefined,
        notes: evNotes.trim(),
        submittedBy: driverDisplayName,
      });
      setEventModalOpen(false);
    } catch (err) {
      setEventError(err instanceof Error ? err.message : 'Could not log tire event.');
    } finally {
      setSavingEvent(false);
    }
  };

  const inputClass =
    'w-full h-10 rounded-lg border border-[#D4CEC2] dark:border-[#343A35] bg-[#FFFFFF] dark:bg-[#1E211F] px-3 text-sm text-[#1A1D1A] dark:text-[#F2EFE9] placeholder:text-[#555B55]/60 dark:placeholder:text-[#9FA6A0]/50 focus:outline-none focus:border-[#C96F43] focus:ring-2 focus:ring-[#C96F43]/20';

  if (vehicles.length === 0) {
    return (
      <div className="rounded-xl bg-[#F7F5F0] dark:bg-[#242825] border border-[#D4CEC2] dark:border-[#343A35] p-8 text-center space-y-2">
        <CircleDot className="w-8 h-8 text-[#87968D] mx-auto" />
        <h1 className="text-lg font-semibold text-[#1A1D1A] dark:text-[#F2EFE9]">
          No Vehicles Configured
        </h1>
        <p className="text-xs text-[#555B55] dark:text-[#9FA6A0] max-w-md mx-auto">
          Add a vehicle or trailer in Fleet or Settings first to track tire sets, seasonal swaps,
          rotations, and tread wear.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {embedded ? (
        /* Embedded Vehicle-Scoped Sub-Module Action Bar */
        <div className="rounded-xl bg-[#F7F5F0] dark:bg-[#242825] border border-[#D4CEC2] dark:border-[#343A35] p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="space-y-0.5 min-w-0">
            <div className="flex items-center gap-2">
              <span
                className="w-2.5 h-2.5 rounded-full shrink-0"
                style={{ backgroundColor: activeVehicle?.color }}
              />
              <h2 className="text-base font-semibold text-[#1A1D1A] dark:text-[#F2EFE9] truncate">
                {activeVehicle?.name} — Tires &amp; Seasonal Swaps
              </h2>
            </div>
            <p className="text-xs font-mono tabular-nums text-[#555B55] dark:text-[#9FA6A0]">
              {isTrailerActive ? 'Towed Odo' : 'Current Odometer'} {formatNumber(latestOdo)} km ·{' '}
              {vehicleTireSets.length} {vehicleTireSets.length === 1 ? 'tire set' : 'tire sets'}
              {mountedSet ? ` · Mounted: ${mountedSet.name}` : ' · None mounted'}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {vehicleTireSets.length >= 2 && (
              <button
                type="button"
                onClick={() => openSwapModal()}
                className="min-h-[40px] sm:min-h-[38px] inline-flex items-center gap-1.5 px-3.5 rounded-lg bg-[#C96F43] hover:bg-[#B05B32] text-white text-xs font-semibold transition-colors whitespace-nowrap"
              >
                <ArrowLeftRight className="w-4 h-4 shrink-0" />
                Seasonal Swap
              </button>
            )}
            <button
              type="button"
              onClick={() =>
                openAddSetModal(
                  vehicleTireSets.some((s) => s.season === 'all_season') ? 'winter' : 'all_season'
                )
              }
              className={`min-h-[40px] sm:min-h-[38px] inline-flex items-center gap-1.5 px-3.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
                vehicleTireSets.length < 2
                  ? 'bg-[#C96F43] hover:bg-[#B05B32] text-white'
                  : 'border border-[#D4CEC2] dark:border-[#343A35] bg-[#EBE7DF]/60 dark:bg-[#181A18] text-[#1A1D1A] dark:text-[#F2EFE9] hover:border-[#87968D]'
              }`}
            >
              <Plus className="w-4 h-4 shrink-0" />
              Add Tire Set
            </button>
          </div>
        </div>
      ) : (
        <>
          {/* Standalone Header + Primary Actions */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-[#1A1D1A] dark:text-[#F2EFE9]">
                Seasonal Tire Tracker
              </h1>
              <p className="text-xs sm:text-sm text-[#555B55] dark:text-[#9FA6A0] mt-0.5">
                Track All-Season &amp; Winter sets, exact removal/reinstall date &amp; time, rotation
                intervals, and corner tread wear.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              {vehicleTireSets.length >= 2 && (
                <button
                  type="button"
                  onClick={() => openSwapModal()}
                  className="min-h-[42px] sm:min-h-[38px] inline-flex items-center gap-1.5 px-3.5 rounded-lg bg-[#C96F43] hover:bg-[#B05B32] text-white text-xs font-semibold transition-colors whitespace-nowrap"
                >
                  <ArrowLeftRight className="w-4 h-4 shrink-0" />
                  Seasonal Swap
                </button>
              )}
              <button
                type="button"
                onClick={() =>
                  openAddSetModal(
                    vehicleTireSets.some((s) => s.season === 'all_season') ? 'winter' : 'all_season'
                  )
                }
                className={`min-h-[42px] sm:min-h-[38px] inline-flex items-center gap-1.5 px-3.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
                  vehicleTireSets.length < 2
                    ? 'bg-[#C96F43] hover:bg-[#B05B32] text-white'
                    : 'border border-[#D4CEC2] dark:border-[#343A35] bg-[#F7F5F0] dark:bg-[#242825] text-[#1A1D1A] dark:text-[#F2EFE9] hover:border-[#87968D]'
                }`}
              >
                <Plus className="w-4 h-4 shrink-0" />
                Add Tire Set
              </button>
            </div>
          </div>

          {/* Active Vehicle / Trailer Scope Readout + Latest Odometer Anchor */}
          <div className="rounded-xl bg-[#F7F5F0] dark:bg-[#242825] border border-[#D4CEC2] dark:border-[#343A35] p-3 sm:p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
            <div className="inline-flex flex-wrap items-center gap-2 text-xs font-semibold text-[#1A1D1A] dark:text-[#F2EFE9] px-1">
              <span
                className="w-2.5 h-2.5 rounded-full shrink-0"
                style={{ backgroundColor: activeVehicle?.color || '#87968D' }}
              />
              <span>{activeVehicle?.name}</span>
              {isTrailerActive && activeVehicle && (
                <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-[#E3DED4] dark:bg-[#1E211F] text-[10px] font-medium text-[#555B55] dark:text-[#9FA6A0]">
                  <Caravan className="w-3 h-3 text-[#87968D]" />
                  {getTrailerTypeLabel(activeVehicle.trailerType)}
                </span>
              )}
              <span className="font-normal text-[#555B55] dark:text-[#9FA6A0]">
                ({activeVehicle?.year} {activeVehicle?.make} {activeVehicle?.model})
              </span>
            </div>

            <div className="flex items-center gap-3 text-xs font-mono tabular-nums text-[#555B55] dark:text-[#9FA6A0] px-1 shrink-0">
              <span className="inline-flex items-center gap-1.5">
                <Gauge className="w-3.5 h-3.5 text-[#87968D]" />
                {isTrailerActive ? 'Towed Odo:' : 'Latest Odo:'}{' '}
                <strong className="text-[#1A1D1A] dark:text-[#F2EFE9]">
                  {formatNumber(latestOdo)} km
                </strong>
              </span>
              <span>·</span>
              <span>
                {vehicleTireSets.length} {vehicleTireSets.length === 1 ? 'set' : 'sets'}
              </span>
            </div>
          </div>
        </>
      )}

      {/* Tire Sets Grid */}
      {vehicleTireSets.length === 0 ? (
        <div className="rounded-xl bg-[#F7F5F0] dark:bg-[#242825] border border-dashed border-[#D4CEC2] dark:border-[#343A35] p-8 text-center space-y-3">
          <div className="inline-flex items-center justify-center gap-2 text-[#87968D]">
            <Sun className="w-5 h-5" />
            <ArrowLeftRight className="w-4 h-4" />
            <Snowflake className="w-5 h-5 text-[#4B6B7A]" />
          </div>
          <h2 className="text-base font-semibold text-[#1A1D1A] dark:text-[#F2EFE9]">
            Set up {activeVehicle?.name}&apos;s tire sets
          </h2>
          <p className="text-xs text-[#555B55] dark:text-[#9FA6A0] max-w-md mx-auto">
            Add your All-Season and Winter tire sets to log exact seasonal swap dates/times,
            track cumulative kilometres per set, and monitor rotation intervals and tread wear.
          </p>
          <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
            <button
              type="button"
              onClick={() => openAddSetModal('all_season')}
              className="px-3.5 py-2 rounded-lg bg-[#87968D] hover:bg-[#697870] text-white text-xs font-semibold"
            >
              + Add All-Season Set
            </button>
            <button
              type="button"
              onClick={() => openAddSetModal('winter')}
              className="px-3.5 py-2 rounded-lg bg-[#4B6B7A] hover:bg-[#3A5663] text-white text-xs font-semibold"
            >
              + Add Winter Set
            </button>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {vehicleTireSets.map((set) => {
            const stats = statsBySetId.get(set.id)!;
            const seasonMeta = TIRE_SEASON_META[set.season];
            const isMounted = set.status === 'mounted';
            const rotPct =
              isMounted && set.rotationIntervalKm > 0
                ? Math.min(100, Math.round((stats.kmSinceLastRotation / set.rotationIntervalKm) * 100))
                : 0;

            return (
              <div
                key={set.id}
                className={`rounded-xl bg-[#F7F5F0] dark:bg-[#242825] border p-4 sm:p-5 flex flex-col justify-between gap-4 ${
                  isMounted
                    ? 'border-[#87968D] ring-1 ring-[#87968D]/25'
                    : 'border-[#D4CEC2] dark:border-[#343A35]'
                }`}
              >
                <div className="space-y-3.5">
                  {/* Card Top Row */}
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold">
                          <span
                            className="w-2 h-2 rounded-full shrink-0"
                            style={{ backgroundColor: seasonMeta.color }}
                          />
                          <span style={{ color: seasonMeta.color }}>{seasonMeta.label}</span>
                        </span>
                        <span className="text-[#D4CEC2] dark:text-[#343A35]">·</span>
                        <span
                          className={`text-[11px] font-semibold ${
                            isMounted
                              ? 'text-[#4E5E55] dark:text-[#A7C1B2]'
                              : set.status === 'retired'
                              ? 'text-[#555B55] dark:text-[#9FA6A0] line-through'
                              : 'text-[#555B55] dark:text-[#9FA6A0]'
                          }`}
                        >
                          {isMounted
                            ? 'Currently Mounted'
                            : set.status === 'stored'
                            ? 'In Storage'
                            : 'Retired'}
                        </span>
                        {set.syncStatus === 'pending' && (
                          <span
                            title="Pending sync"
                            className="inline-flex items-center gap-0.5 text-[10px] font-mono text-[#C96F43]"
                          >
                            <Clock className="w-3 h-3" />
                            Pending
                          </span>
                        )}
                      </div>

                      <h2 className="text-base font-bold text-[#1A1D1A] dark:text-[#F2EFE9] leading-snug">
                        {set.name}
                      </h2>

                      <p className="text-xs font-mono tabular-nums text-[#555B55] dark:text-[#9FA6A0]">
                        {[
                          set.size || null,
                          set.brand && set.model ? `${set.brand} ${set.model}` : set.brand || set.model || null,
                          set.dotCode ? `DOT ${set.dotCode}` : null,
                          set.purchaseCost ? formatCurrency(set.purchaseCost) : null,
                        ]
                          .filter(Boolean)
                          .join(' · ') || 'No specs entered'}
                      </p>
                    </div>

                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => openEditSetModal(set)}
                        aria-label={`Edit ${set.name}`}
                        className="p-1.5 rounded-lg text-[#555B55] dark:text-[#9FA6A0] hover:text-[#1A1D1A] dark:hover:text-[#F2EFE9] hover:bg-[#EBE7DF] dark:hover:bg-[#181A18]"
                      >
                        <Edit3 className="w-4 h-4" />
                      </button>
                      {confirmDeleteSetId === set.id ? (
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={async () => {
                              await removeTireSet(set.id);
                              setConfirmDeleteSetId(null);
                            }}
                            className="px-2 py-1 rounded bg-[#C96F43] text-white text-[11px] font-semibold"
                          >
                            Delete
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteSetId(null)}
                            className="px-2 py-1 rounded border border-[#D4CEC2] dark:border-[#343A35] text-[11px]"
                          >
                            Cancel
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteSetId(set.id)}
                          aria-label={`Delete ${set.name}`}
                          className="p-1.5 rounded-lg text-[#555B55] dark:text-[#9FA6A0] hover:text-[#C96F43] hover:bg-[#EBE7DF] dark:hover:bg-[#181A18]"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Telemetry Strip */}
                  <div className="grid grid-cols-3 gap-2.5 rounded-lg bg-[#EBE7DF]/55 dark:bg-[#181A18]/55 border border-[#D4CEC2]/80 dark:border-[#343A35]/80 p-3 font-mono tabular-nums">
                    <div>
                      <span className="block font-sans text-[11px] text-[#555B55] dark:text-[#9FA6A0]">
                        Lifetime Dist.
                      </span>
                      <span className="text-sm sm:text-base font-bold text-[#1A1D1A] dark:text-[#F2EFE9]">
                        {formatNumber(stats.totalKm)} km
                      </span>
                      {stats.remainingWarrantyKm !== null && (
                        <span className="block text-[10px] text-[#555B55] dark:text-[#9FA6A0]">
                          {stats.remainingWarrantyKm > 0
                            ? `${formatNumber(stats.remainingWarrantyKm)} km warr.`
                            : 'Warranty reached'}
                        </span>
                      )}
                    </div>

                    <div>
                      <span className="block font-sans text-[11px] text-[#555B55] dark:text-[#9FA6A0]">
                        {isMounted
                          ? stats.isTrailerDateScoped
                            ? 'Towed Since Mount'
                            : 'Current Stint'
                          : 'Seasons Used'}
                      </span>
                      <span className="text-sm sm:text-base font-bold text-[#1A1D1A] dark:text-[#F2EFE9]">
                        {isMounted
                          ? `${formatNumber(stats.currentStintKm)} km`
                          : `${stats.mountCount} ${stats.mountCount === 1 ? 'mount' : 'mounts'}`}
                      </span>
                      <span className="block text-[10px] text-[#555B55] dark:text-[#9FA6A0]">
                        {isMounted
                          ? stats.isTrailerDateScoped && stats.activeMountDate
                            ? `Since ${stats.activeMountDate}`
                            : `${stats.mountCount} ${stats.mountCount === 1 ? 'install' : 'installs'}`
                          : 'Stored off-vehicle'}
                      </span>
                    </div>

                    <div>
                      <span className="block font-sans text-[11px] text-[#555B55] dark:text-[#9FA6A0]">
                        Tread Depth
                      </span>
                      {(() => {
                        const unit: TireTreadUnit = set.treadUnit === '32nds' ? '32nds' : 'mm';
                        const unitSuffix = unit === '32nds' ? '/32"' : ' mm';
                        const startTread = set.startingTreadDepth ?? set.initialTreadDepthMm;
                        return (
                          <>
                            <span className="text-sm sm:text-base font-bold text-[#1A1D1A] dark:text-[#F2EFE9]">
                              {stats.latestTreadAvgMm !== null
                                ? formatWearValue(stats.latestTreadAvgMm, unit)
                                : '—'}
                            </span>
                            <span className="block text-[10px] text-[#555B55] dark:text-[#9FA6A0]">
                              {stats.wearRateMmPer10kKm !== null
                                ? `${stats.wearRateMmPer10kKm}${unitSuffix}/10k`
                                : stats.latestTreadMinMm !== null
                                ? `Min ${formatWearValue(stats.latestTreadMinMm, unit)}`
                                : startTread
                                ? `New ${formatWearValue(startTread, unit)}`
                                : 'No gauge log'}
                            </span>
                          </>
                        );
                      })()}
                    </div>
                  </div>

                  {/* Tread Wear Projection */}
                  {(() => {
                    const wp = stats.wearProjection;
                    if (!wp) return null;
                    const unitSuffix = wp.unit === '32nds' ? '/32"' : ' mm';
                    const barColor =
                      wp.status === 'replace'
                        ? 'bg-[#B8432E]'
                        : wp.status === 'low'
                        ? 'bg-[#C96F43]'
                        : 'bg-[#87968D]';
                    const textColor =
                      wp.status === 'replace'
                        ? 'text-[#B8432E] dark:text-[#F07E68]'
                        : wp.status === 'low'
                        ? 'text-[#C96F43]'
                        : 'text-[#4E5E55] dark:text-[#B5C4BB]';

                    if (wp.currentValue === null) {
                      return (
                        <p className="text-[11px] text-[#555B55] dark:text-[#9FA6A0]">
                          Log tread depth checks (2+ readings ≥ 1,000 km apart) to project usable
                          life &amp; remaining km.
                        </p>
                      );
                    }

                    return (
                      <div className="space-y-1.5">
                        <div className="flex items-center justify-between gap-2 text-xs font-mono tabular-nums">
                          <span className="font-sans text-[#555B55] dark:text-[#9FA6A0]">
                            Usable Tread Life (min {formatWearValue(wp.minThreshold, wp.unit)})
                          </span>
                          <span className={`font-semibold ${textColor}`}>
                            {wp.status === 'replace'
                              ? 'Replace Now (0%)'
                              : wp.status === 'low'
                              ? `Low · ${wp.usableLifeRemainingPct ?? 0}% left`
                              : `${wp.usableLifeRemainingPct ?? 0}% left`}
                          </span>
                        </div>
                        <div className="h-2 w-full rounded-full bg-[#E3DED4] dark:bg-[#181A18] overflow-hidden">
                          <div
                            className={`h-full transition-all ${barColor}`}
                            style={{ width: `${wp.usableLifeRemainingPct ?? 0}%` }}
                          />
                        </div>
                        <p className="text-[11px] font-mono tabular-nums text-[#555B55] dark:text-[#9FA6A0]">
                          {wp.hasEnoughData && wp.projectedRemainingKm !== null ? (
                            <>
                              ~{formatNumber(wp.projectedRemainingKm)} km remaining
                              {wp.wearRatePer10kKm !== null
                                ? ` · ${wp.wearRatePer10kKm}${unitSuffix} / 10k km`
                                : ''}
                            </>
                          ) : wp.hasEnoughData && wp.wearRatePer10kKm === 0 ? (
                            <>
                              Minimal measurable wear across {formatNumber(wp.spanKm)} km
                            </>
                          ) : (
                            <span className="font-sans">
                              Log another tread check ≥ 1,000 km later to project remaining km
                            </span>
                          )}
                        </p>
                      </div>
                    );
                  })()}

                  {/* Rotation Interval Progress (Mounted Sets) */}
                  {isMounted && (
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between gap-2 text-xs font-mono tabular-nums">
                        <span className="font-sans text-[#555B55] dark:text-[#9FA6A0]">
                          Rotation Interval ({formatNumber(set.rotationIntervalKm)} km)
                        </span>
                        {stats.rotationStatus === 'overdue' ? (
                          <span className="inline-flex items-center gap-1 font-semibold text-[#B8432E] dark:text-[#F07E68]">
                            <AlertTriangle className="w-3.5 h-3.5" />
                            Overdue by {formatNumber(Math.abs(stats.rotationDueInKm || 0))} km
                          </span>
                        ) : stats.rotationStatus === 'due_soon' ? (
                          <span className="inline-flex items-center gap-1 font-semibold text-[#C96F43]">
                            <Clock className="w-3.5 h-3.5" />
                            Due in {formatNumber(stats.rotationDueInKm || 0)} km
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-[#4E5E55] dark:text-[#B5C4BB]">
                            <CheckCircle2 className="w-3.5 h-3.5 text-[#87968D]" />
                            {stats.rotationDueInKm !== null
                              ? `${formatNumber(stats.rotationDueInKm)} km until next`
                              : 'Ready'}
                          </span>
                        )}
                      </div>
                      <div className="h-2 w-full rounded-full bg-[#E3DED4] dark:bg-[#181A18] overflow-hidden">
                        <div
                          className={`h-full transition-all ${
                            stats.rotationStatus === 'overdue'
                              ? 'bg-[#B8432E]'
                              : stats.rotationStatus === 'due_soon'
                              ? 'bg-[#C96F43]'
                              : 'bg-[#87968D]'
                          }`}
                          style={{ width: `${rotPct}%` }}
                        />
                      </div>
                      <p className="text-[11px] font-mono tabular-nums text-[#555B55] dark:text-[#9FA6A0]">
                        {typeof stats.lastRotationOdometer === 'number' ? (
                          <>
                            Last rotated at{' '}
                            <strong className="text-[#1A1D1A] dark:text-[#F2EFE9]">
                              {formatNumber(stats.lastRotationOdometer)} km
                            </strong>
                            {stats.lastRotationDate ? ` (${stats.lastRotationDate})` : ''}
                            {stats.lastRotationSource === 'service_expense'
                              ? ' · Service visit'
                              : ''}
                            {' · '}
                            {formatNumber(stats.kmSinceLastRotation)} km since
                            {stats.rotationDueInKm !== null && stats.rotationDueInKm > 0
                              ? ` · ${formatNumber(stats.rotationDueInKm)} km remaining`
                              : ''}
                          </>
                        ) : typeof stats.activeMountOdometer === 'number' ? (
                          <>
                            Never rotated since install @{' '}
                            <strong className="text-[#1A1D1A] dark:text-[#F2EFE9]">
                              {formatNumber(stats.activeMountOdometer)} km
                            </strong>
                            {' · '}
                            {formatNumber(stats.kmSinceLastRotation)} km since
                          </>
                        ) : (
                          'No rotation recorded yet'
                        )}
                      </p>
                    </div>
                  )}

                  {/* Tire Age & Expiration Expectancy (5 yrs Trailer / 10 yrs Vehicle) */}
                  {(() => {
                    const age = ageBySetId.get(set.id);
                    if (!age) return null;
                    const wp = stats.wearProjection;
                    const ageIsLimiting =
                      (age.status === 'replace' || age.status === 'low') &&
                      (!wp || wp.currentValue === null || wp.status === 'ok');
                    const ageBarColor =
                      age.status === 'replace'
                        ? 'bg-[#B8432E]'
                        : age.status === 'low'
                        ? 'bg-[#C96F43]'
                        : 'bg-[#87968D]';
                    const ageTextColor =
                      age.status === 'replace'
                        ? 'text-[#B8432E] dark:text-[#F07E68]'
                        : age.status === 'low'
                        ? 'text-[#C96F43]'
                        : 'text-[#4E5E55] dark:text-[#B5C4BB]';
                    const replaceByMonth = age.replaceByDate.slice(0, 7);

                    return (
                      <div
                        className={`space-y-1.5 rounded-lg p-2.5 border ${
                          age.status === 'replace'
                            ? 'border-[#B8432E]/40 bg-[#B8432E]/8'
                            : age.status === 'low'
                            ? 'border-[#C96F43]/40 bg-[#C96F43]/8'
                            : 'border-[#D4CEC2]/70 dark:border-[#343A35]/70 bg-[#EBE7DF]/35 dark:bg-[#181A18]/35'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2 text-xs font-mono tabular-nums">
                          <span className="font-sans text-[#555B55] dark:text-[#9FA6A0] inline-flex items-center gap-1.5">
                            <CalendarClock className="w-3.5 h-3.5 text-[#87968D] shrink-0" />
                            <span>
                              Age: <strong className="text-[#1A1D1A] dark:text-[#F2EFE9]">{age.ageYears.toFixed(1)}</strong> /{' '}
                              {age.maxAgeYears} yrs
                            </span>
                          </span>
                          <span className={`font-semibold ${ageTextColor}`}>
                            {age.status === 'replace'
                              ? 'Past Age Limit'
                              : age.status === 'low'
                              ? `Replace Soon (${age.remainingYears.toFixed(1)}y left)`
                              : `Est. replace by ${replaceByMonth}`}
                          </span>
                        </div>
                        <div className="h-1.5 w-full rounded-full bg-[#E3DED4] dark:bg-[#181A18] overflow-hidden">
                          <div
                            className={`h-full transition-all ${ageBarColor}`}
                            style={{ width: `${age.remainingPct}%` }}
                          />
                        </div>
                        <p className="text-[11px] font-mono tabular-nums text-[#555B55] dark:text-[#9FA6A0]">
                          Est. replace by {replaceByMonth} ·{' '}
                          {isTrailerActive ? '5-yr trailer tire limit' : '10-yr tire age limit'}
                        </p>
                        {ageIsLimiting && (
                          <p className="text-[11px] font-medium text-[#B8432E] dark:text-[#F07E68] flex items-center gap-1.5 pt-0.5">
                            <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                            <span>
                              Age is the limiting factor — rubber ages out even with remaining tread.
                            </span>
                          </p>
                        )}
                      </div>
                    );
                  })()}

                  {/* Last Install / Removal Timestamps */}
                  <div className="flex flex-wrap gap-x-4 gap-y-1 text-[11px] font-mono tabular-nums text-[#555B55] dark:text-[#9FA6A0]">
                    {(set.installedDate ||
                      typeof set.installedOdometer === 'number' ||
                      stats.lastMountEvent) && (
                      <span className="inline-flex items-center gap-1">
                        <CalendarClock className="w-3 h-3 text-[#87968D] shrink-0" />
                        Installed {set.installedDate || stats.lastMountEvent?.date || '—'}
                        {set.installedTime || stats.lastMountEvent?.time
                          ? ` ${set.installedTime || stats.lastMountEvent?.time}`
                          : ''}{' '}
                        @{' '}
                        {formatNumber(
                          typeof set.installedOdometer === 'number'
                            ? set.installedOdometer
                            : stats.lastMountEvent?.odometer || 0
                        )}{' '}
                        km
                      </span>
                    )}
                    {stats.lastRemoveEvent && (
                      <span className="inline-flex items-center gap-1">
                        <CalendarClock className="w-3 h-3 text-[#4B6B7A] shrink-0" />
                        Removed {stats.lastRemoveEvent.date}
                        {stats.lastRemoveEvent.time ? ` ${stats.lastRemoveEvent.time}` : ''} @{' '}
                        {formatNumber(stats.lastRemoveEvent.odometer)} km
                      </span>
                    )}
                  </div>

                  {/* Collapsible Tire Mileage Audit Breakdown */}
                  {(() => {
                    const breakdown = breakdownBySetId.get(set.id);
                    if (!breakdown) return null;
                    const isBreakdownOpen = expandedBreakdownSetIds.has(set.id);
                    const kindBadgeMeta: Record<
                      TireMileageTransactionKind,
                      { label: string; classes: string }
                    > = {
                      mount: {
                        label: 'Mount',
                        classes:
                          'text-[#4E5E55] dark:text-[#B5C4BB] bg-[#87968D]/15 border-[#87968D]/35',
                      },
                      remove: {
                        label: 'Remove',
                        classes:
                          'text-[#4B6B7A] dark:text-[#96B8C8] bg-[#4B6B7A]/12 border-[#4B6B7A]/30',
                      },
                      rotate: {
                        label: 'Rotate',
                        classes: 'text-[#C96F43] bg-[#C96F43]/12 border-[#C96F43]/30',
                      },
                      inspect: {
                        label: 'Inspect',
                        classes:
                          'text-[#555B55] dark:text-[#9FA6A0] bg-[#EBE7DF] dark:bg-[#181A18] border-[#D4CEC2] dark:border-[#343A35]',
                      },
                      trip: {
                        label: 'Trip',
                        classes: 'text-[#C96F43] bg-[#C96F43]/12 border-[#C96F43]/30',
                      },
                      fuel: {
                        label: 'Fuel',
                        classes:
                          'text-[#4E5E55] dark:text-[#B5C4BB] bg-[#87968D]/15 border-[#87968D]/35',
                      },
                      bulk_estimate: {
                        label: 'Bulk Est.',
                        classes:
                          'text-[#8C5A1E] dark:text-[#E5B87B] bg-[#C98A3A]/15 border-[#C98A3A]/35',
                      },
                      service: {
                        label: 'Service',
                        classes:
                          'text-[#555B55] dark:text-[#9FA6A0] bg-[#EBE7DF] dark:bg-[#181A18] border-[#D4CEC2] dark:border-[#343A35]',
                      },
                      current: {
                        label: 'Current',
                        classes:
                          'text-[#4E5E55] dark:text-[#B5C4BB] bg-[#87968D]/15 border-[#87968D]/35',
                      },
                    };

                    return (
                      <div className="rounded-lg border border-[#D4CEC2]/80 dark:border-[#343A35]/80 bg-[#EBE7DF]/45 dark:bg-[#181A18]/50 overflow-hidden">
                        <button
                          type="button"
                          onClick={() => toggleBreakdownSet(set.id)}
                          aria-expanded={isBreakdownOpen}
                          className="w-full min-h-[38px] px-3 py-2 flex items-center justify-between gap-2 text-left hover:bg-[#EBE7DF]/80 dark:hover:bg-[#181A18]/80 transition-colors"
                        >
                          <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#1A1D1A] dark:text-[#F2EFE9]">
                            <History className="w-3.5 h-3.5 text-[#C96F43] shrink-0" />
                            <span>
                              View Mileage Breakdown ({breakdown.transactionCount}{' '}
                              {breakdown.isTrailer ? 'legs' : 'entries'} ·{' '}
                              {breakdown.stints.length}{' '}
                              {breakdown.stints.length === 1 ? 'stint' : 'stints'})
                            </span>
                          </span>
                          <span className="inline-flex items-center gap-1 text-[11px] font-mono tabular-nums text-[#555B55] dark:text-[#9FA6A0] shrink-0">
                            <span>{formatNumber(breakdown.totalKm)} km</span>
                            {isBreakdownOpen ? (
                              <ChevronUp className="w-3.5 h-3.5" />
                            ) : (
                              <ChevronDown className="w-3.5 h-3.5" />
                            )}
                          </span>
                        </button>

                        {isBreakdownOpen && (
                          <div className="border-t border-[#D4CEC2]/70 dark:border-[#343A35]/70 bg-[#F7F5F0]/80 dark:bg-[#242825]/70 divide-y divide-[#D4CEC2]/70 dark:divide-[#343A35]/70">
                            {breakdown.stints.length === 0 ? (
                              <p className="px-3 py-3 text-xs text-[#555B55] dark:text-[#9FA6A0]">
                                No mounted stints recorded for this tire set yet. Log a Mount event
                                or set an installed date/odometer to audit contributing mileage.
                              </p>
                            ) : (
                              breakdown.stints.map((stint) => (
                                <div key={`${set.id}-stint-${stint.stintIndex}`} className="p-3 space-y-2">
                                  <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono tabular-nums">
                                    <span className="font-semibold text-[#1A1D1A] dark:text-[#F2EFE9]">
                                      Stint #{stint.stintIndex} · Mounted {stint.mountDate || '—'} →{' '}
                                      {stint.isCurrent ? 'Current' : stint.removeDate || 'Removed'}
                                    </span>
                                    <span className="font-semibold text-[#C96F43]">
                                      {formatNumber(stint.stintKm)} km
                                    </span>
                                  </div>

                                  {stint.transactions.length === 0 ? (
                                    <p className="text-[11px] text-[#555B55] dark:text-[#9FA6A0]">
                                      No contributing{' '}
                                      {breakdown.isTrailer
                                        ? 'towing legs logged during this date window.'
                                        : 'odometer checkpoints logged during this stint.'}
                                    </p>
                                  ) : (
                                    <ul className="divide-y divide-[#D4CEC2]/55 dark:divide-[#343A35]/55 border-t border-[#D4CEC2]/55 dark:border-[#343A35]/55">
                                      {stint.transactions.map((tx) => {
                                        const badge = kindBadgeMeta[tx.kind];
                                        const linkedExpense =
                                          (tx.kind === 'fuel' || tx.kind === 'service') && tx.sourceId
                                            ? expenseMap.get(tx.sourceId)
                                            : undefined;
                                        const canOpenTrip =
                                          (tx.kind === 'trip' || tx.kind === 'bulk_estimate') &&
                                          Boolean(tx.sourceId && onOpenTrip);
                                        const canOpenExpense =
                                          Boolean(linkedExpense && onEditExpense);
                                        const bulkReconcileText =
                                          tx.kind === 'bulk_estimate'
                                            ? (() => {
                                                const gross = tx.grossEstimateKm ?? tx.deltaKm;
                                                const deducted = tx.deductedKm ?? 0;
                                                const period = formatBulkPeriodLabel(
                                                  tx.windowStartDate,
                                                  tx.windowEndDate
                                                );
                                                if (tx.deltaKm === 0 && deducted > 0) {
                                                  return `Fully covered by logged trips (${formatNumber(gross)} km est. · ${formatNumber(deducted)} km logged in ${period})`;
                                                }
                                                if (deducted > 0) {
                                                  return `${formatNumber(gross)} km est. − ${formatNumber(deducted)} km logged in ${period}`;
                                                }
                                                return `${formatNumber(gross)} km est. in ${period}`;
                                              })()
                                            : null;

                                        return (
                                          <li
                                            key={tx.id}
                                            className="py-1.5 flex flex-col sm:flex-row sm:items-center justify-between gap-1 sm:gap-2 text-[11px]"
                                          >
                                            <div className="flex items-start sm:items-center gap-2 min-w-0">
                                              <span className="font-mono tabular-nums text-[#555B55] dark:text-[#9FA6A0] w-[74px] shrink-0">
                                                {tx.date || '—'}
                                              </span>
                                              <span
                                                className={`inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded border text-[10px] font-semibold shrink-0 ${badge.classes}`}
                                              >
                                                {tx.kind === 'trip' && (
                                                  <Route className="w-2.5 h-2.5" />
                                                )}
                                                {tx.kind === 'fuel' && (
                                                  <Fuel className="w-2.5 h-2.5" />
                                                )}
                                                {tx.kind === 'bulk_estimate' && (
                                                  <Layers className="w-2.5 h-2.5" />
                                                )}
                                                {tx.kind === 'service' && (
                                                  <Wrench className="w-2.5 h-2.5" />
                                                )}
                                                {badge.label}
                                              </span>
                                              <div className="min-w-0">
                                                <div className="flex items-center gap-1 min-w-0 flex-wrap">
                                                  {canOpenTrip ? (
                                                    <button
                                                      type="button"
                                                      onClick={() => onOpenTrip?.(tx.sourceId!)}
                                                      className="inline-flex items-center gap-0.5 font-semibold text-[#1A1D1A] dark:text-[#F2EFE9] hover:text-[#C96F43] text-left truncate max-w-full"
                                                    >
                                                      <span className="truncate">{tx.label}</span>
                                                      <ArrowUpRight className="w-3 h-3 text-[#C96F43] shrink-0" />
                                                    </button>
                                                  ) : canOpenExpense ? (
                                                    <button
                                                      type="button"
                                                      onClick={() => onEditExpense?.(linkedExpense!)}
                                                      className="inline-flex items-center gap-0.5 font-semibold text-[#1A1D1A] dark:text-[#F2EFE9] hover:text-[#C96F43] text-left truncate max-w-full"
                                                    >
                                                      <span className="truncate">{tx.label}</span>
                                                      <ArrowUpRight className="w-3 h-3 text-[#C96F43] shrink-0" />
                                                    </button>
                                                  ) : (
                                                    <span className="font-medium text-[#1A1D1A] dark:text-[#F2EFE9] truncate">
                                                      {tx.label}
                                                    </span>
                                                  )}
                                                  {tx.isOffRoad && (
                                                    <span className="inline-flex items-center gap-0.5 px-1 py-0.5 rounded bg-[#87968D]/20 text-[#4E5E55] dark:text-[#B5C4BB] text-[9px] font-semibold">
                                                      <Mountain className="w-2.5 h-2.5" />
                                                      Off-Road
                                                    </span>
                                                  )}
                                                </div>
                                                {bulkReconcileText && (
                                                  <p className="text-[10px] font-mono tabular-nums text-[#8C5A1E] dark:text-[#E5B87B]">
                                                    {bulkReconcileText}
                                                  </p>
                                                )}
                                                {tx.detail && (
                                                  <p className="text-[10px] font-mono tabular-nums text-[#555B55] dark:text-[#9FA6A0] truncate">
                                                    {tx.detail}
                                                  </p>
                                                )}
                                              </div>
                                            </div>

                                            <div className="flex items-center justify-end gap-3 font-mono tabular-nums shrink-0 pl-[82px] sm:pl-0">
                                              <span
                                                className={
                                                  tx.deltaKm > 0
                                                    ? 'font-semibold text-[#C96F43]'
                                                    : 'text-[#555B55] dark:text-[#9FA6A0]'
                                                }
                                              >
                                                {tx.deltaKm > 0 || tx.kind === 'bulk_estimate'
                                                  ? `+${formatNumber(tx.deltaKm)} km`
                                                  : '—'}
                                              </span>
                                              <span className="text-[#1A1D1A] dark:text-[#F2EFE9] font-semibold min-w-[68px] text-right">
                                                {formatNumber(tx.stintCumulativeKm)} km
                                              </span>
                                            </div>
                                          </li>
                                        );
                                      })}
                                    </ul>
                                  )}
                                </div>
                              ))
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })()}

                  {set.notes && (
                    <p className="text-xs text-[#555B55] dark:text-[#9FA6A0]">{set.notes}</p>
                  )}
                </div>

                {/* Action Strip */}
                <div className="flex flex-wrap items-center gap-2 pt-3 border-t border-[#D4CEC2]/70 dark:border-[#343A35]/70">
                  {isMounted ? (
                    <>
                      <button
                        type="button"
                        onClick={() => openEventModal(set, 'rotate')}
                        className="min-h-[38px] inline-flex items-center gap-1.5 px-3 rounded-lg bg-[#87968D]/15 hover:bg-[#87968D]/25 text-[#1A1D1A] dark:text-[#F2EFE9] text-xs font-semibold transition-colors"
                      >
                        <RefreshCw className="w-3.5 h-3.5 text-[#87968D]" />
                        Log Rotation / Tread
                      </button>
                      {storedSets.length > 0 ? (
                        <button
                          type="button"
                          onClick={() => openSwapModal()}
                          className="min-h-[38px] inline-flex items-center gap-1.5 px-3 rounded-lg border border-[#C96F43]/50 text-[#C96F43] hover:bg-[#C96F43]/10 text-xs font-semibold transition-colors"
                        >
                          <ArrowLeftRight className="w-3.5 h-3.5" />
                          Seasonal Swap
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => openEventModal(set, 'remove')}
                          className="min-h-[38px] inline-flex items-center gap-1.5 px-3 rounded-lg border border-[#D4CEC2] dark:border-[#343A35] text-[#555B55] dark:text-[#9FA6A0] hover:text-[#1A1D1A] dark:hover:text-[#F2EFE9] text-xs font-medium"
                        >
                          Remove Set
                        </button>
                      )}
                    </>
                  ) : set.status === 'stored' ? (
                    <>
                      <button
                        type="button"
                        onClick={() =>
                          mountedSet ? openSwapModal(set.id) : openEventModal(set, 'mount')
                        }
                        className="min-h-[38px] inline-flex items-center gap-1.5 px-3 rounded-lg bg-[#C96F43] hover:bg-[#B05B32] text-white text-xs font-semibold transition-colors"
                      >
                        <ArrowLeftRight className="w-3.5 h-3.5" />
                        {mountedSet ? 'Swap Onto Vehicle' : 'Mount Set'}
                      </button>
                      <button
                        type="button"
                        onClick={() => openEventModal(set, 'inspect')}
                        className="min-h-[38px] inline-flex items-center gap-1.5 px-3 rounded-lg border border-[#D4CEC2] dark:border-[#343A35] text-xs font-medium text-[#1A1D1A] dark:text-[#F2EFE9] hover:border-[#87968D]"
                      >
                        <Ruler className="w-3.5 h-3.5 text-[#87968D]" />
                        Tread Check
                      </button>
                    </>
                  ) : null}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Chronological Changeover, Rotation & Tread History */}
      <section className="rounded-xl bg-[#F7F5F0] dark:bg-[#242825] border border-[#D4CEC2] dark:border-[#343A35] p-4 sm:p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-[#1A1D1A] dark:text-[#F2EFE9]">
              Removal, Reinstall &amp; Rotation History
            </h2>
            <p className="text-xs text-[#555B55] dark:text-[#9FA6A0] mt-0.5">
              Timestamped log of every changeover, rotation pattern, and FL/FR/RL/RR tread gauge
              reading
            </p>
          </div>

          {vehicleTireSets.length > 0 && (
            <select
              aria-label="Filter tire history by set"
              value={historySetFilter}
              onChange={(e) => setHistorySetFilter(e.target.value)}
              className="h-9 rounded-lg border border-[#D4CEC2] dark:border-[#343A35] bg-[#FFFFFF] dark:bg-[#1E211F] px-3 text-xs text-[#1A1D1A] dark:text-[#F2EFE9]"
            >
              <option value="all">All Tire Sets ({vehicleTireSets.length})</option>
              {vehicleTireSets.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          )}
        </div>

        {historyTimeline.length === 0 ? (
          <div className="rounded-lg border border-dashed border-[#D4CEC2] dark:border-[#343A35] py-8 text-center text-xs text-[#555B55] dark:text-[#9FA6A0]">
            No mount, removal, or rotation events logged for this vehicle yet.
          </div>
        ) : (
          <div className="divide-y divide-[#D4CEC2]/70 dark:divide-[#343A35]/70">
            {historyTimeline.map((entry) => {
              if (entry.kind === 'service_expense') {
                const { expense, tireSetId } = entry;
                const set = tireSetById.get(tireSetId);
                return (
                  <div
                    key={`svc-${expense.id}`}
                    className="py-3 first:pt-0 last:pb-0 flex flex-col sm:flex-row sm:items-start justify-between gap-2.5"
                  >
                    <div className="space-y-1 min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span
                          className={`px-2 py-0.5 rounded border text-[11px] font-semibold ${EVENT_LABELS.rotate.colorClass}`}
                        >
                          Rotated · Service
                        </span>
                        <span className="text-xs font-semibold text-[#1A1D1A] dark:text-[#F2EFE9]">
                          {set?.name || 'Tire Set'}
                        </span>
                        {expense.vendor && (
                          <span className="text-[11px] text-[#555B55] dark:text-[#9FA6A0]">
                            · {expense.vendor}
                          </span>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs font-mono tabular-nums text-[#555B55] dark:text-[#9FA6A0]">
                        <span>
                          {expense.date}
                          {expense.time ? ` ${expense.time}` : ''}
                        </span>
                        <span>·</span>
                        <span className="font-semibold text-[#1A1D1A] dark:text-[#F2EFE9]">
                          {formatNumber(expense.odometer)} km
                        </span>
                        <span>·</span>
                        <span className="font-sans">{expense.submittedBy}</span>
                      </div>

                      {(expense.subCategory || expense.notes) && (
                        <p className="text-xs text-[#555B55] dark:text-[#9FA6A0]">
                          {[expense.subCategory, expense.notes].filter(Boolean).join(' — ')}
                        </p>
                      )}
                    </div>

                    <div className="shrink-0 self-end sm:self-start">
                      <span className="text-[11px] text-[#555B55] dark:text-[#9FA6A0]">
                        From service log
                      </span>
                    </div>
                  </div>
                );
              }

              const ev = entry.event;
              const set = tireSetById.get(ev.tireSetId);
              const evMeta = EVENT_LABELS[ev.eventType];
              const isFromService = isServiceSyncedRotationEventId(ev.id);
              const hasCorners =
                ev.treadDepthFL !== undefined ||
                ev.treadDepthFR !== undefined ||
                ev.treadDepthRL !== undefined ||
                ev.treadDepthRR !== undefined;

              return (
                <div
                  key={ev.id}
                  className="py-3 first:pt-0 last:pb-0 flex flex-col sm:flex-row sm:items-start justify-between gap-2.5"
                >
                  <div className="space-y-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className={`px-2 py-0.5 rounded border text-[11px] font-semibold ${evMeta.colorClass}`}
                      >
                        {isFromService ? 'Rotated · Service' : evMeta.label}
                      </span>
                      <span className="text-xs font-semibold text-[#1A1D1A] dark:text-[#F2EFE9]">
                        {set?.name || 'Tire Set'}
                      </span>
                      {ev.rotationPattern && (
                        <span className="text-[11px] text-[#555B55] dark:text-[#9FA6A0]">
                          · {ev.rotationPattern}
                        </span>
                      )}
                      {ev.syncStatus === 'pending' && (
                        <Clock
                          className="w-3 h-3 text-[#C96F43]"
                          aria-label="Pending sync"
                        />
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs font-mono tabular-nums text-[#555B55] dark:text-[#9FA6A0]">
                      <span>
                        {ev.date}
                        {ev.time ? ` ${ev.time}` : ''}
                      </span>
                      <span>·</span>
                      <span className="font-semibold text-[#1A1D1A] dark:text-[#F2EFE9]">
                        {formatNumber(ev.odometer)} km
                      </span>
                      {hasCorners && (
                        <>
                          <span>·</span>
                          <span>
                            Tread ({set?.treadUnit === '32nds' ? '32nds' : 'mm'}): FL{' '}
                            {ev.treadDepthFL ?? '—'} / FR {ev.treadDepthFR ?? '—'} / RL{' '}
                            {ev.treadDepthRL ?? '—'} / RR {ev.treadDepthRR ?? '—'}
                          </span>
                        </>
                      )}
                      <span>·</span>
                      <span className="font-sans">{ev.submittedBy}</span>
                    </div>

                    {ev.notes && (
                      <p className="text-xs text-[#555B55] dark:text-[#9FA6A0]">{ev.notes}</p>
                    )}
                  </div>

                  <div className="shrink-0 self-end sm:self-start">
                    {confirmDeleteEventId === ev.id ? (
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={async () => {
                            await removeTireEvent(ev.id);
                            setConfirmDeleteEventId(null);
                          }}
                          className="px-2 py-1 rounded bg-[#C96F43] text-white text-[11px] font-semibold"
                        >
                          Delete
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteEventId(null)}
                          className="px-2 py-1 rounded border border-[#D4CEC2] dark:border-[#343A35] text-[11px]"
                        >
                          Cancel
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteEventId(ev.id)}
                        aria-label="Delete tire log entry"
                        className="p-1.5 rounded-lg text-[#555B55] dark:text-[#9FA6A0] hover:text-[#C96F43] hover:bg-[#EBE7DF] dark:hover:bg-[#181A18]"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Modal 1: Add / Edit Tire Set */}
      {setModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4" role="dialog" aria-modal="true">
          <div
            className="fixed inset-0 bg-[#181A18]/60 backdrop-blur-[2px]"
            onClick={() => !savingSet && setSetModalOpen(false)}
          />
          <div className="relative z-10 w-full max-w-xl max-h-[90vh] overflow-y-auto rounded-xl bg-[#F7F5F0] dark:bg-[#242825] border border-[#D4CEC2] dark:border-[#343A35] shadow-2xl">
            <div className="flex items-center justify-between px-5 py-4 border-b border-[#D4CEC2] dark:border-[#343A35]">
              <h3 className="text-base font-semibold text-[#1A1D1A] dark:text-[#F2EFE9]">
                {editingSet ? 'Edit Tire Set' : `Add Tire Set — ${activeVehicle?.name}`}
              </h3>
              <button
                type="button"
                onClick={() => setSetModalOpen(false)}
                aria-label="Close"
                className="p-1.5 rounded-lg text-[#555B55] dark:text-[#9FA6A0] hover:bg-[#EBE7DF] dark:hover:bg-[#181A18]"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveTireSet} className="p-5 space-y-4">
              {/* Season Selector */}
              <div>
                <label className="block text-xs font-medium text-[#555B55] dark:text-[#9FA6A0] mb-1.5">
                  Season / Compound
                </label>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5 p-1 rounded-lg bg-[#E3DED4] dark:bg-[#1E211F]">
                  {SEASON_ORDER.map((seasonKey) => {
                    const active = setSeason === seasonKey;
                    return (
                      <button
                        key={seasonKey}
                        type="button"
                        onClick={() => setSetSeason(seasonKey)}
                        className={`min-h-[38px] px-2 rounded-md text-xs font-medium transition-colors ${
                          active
                            ? 'bg-[#F7F5F0] dark:bg-[#242825] text-[#1A1D1A] dark:text-[#F2EFE9] shadow-xs font-semibold'
                            : 'text-[#555B55] dark:text-[#9FA6A0]'
                        }`}
                      >
                        {TIRE_SEASON_META[seasonKey].shortLabel}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-[#555B55] dark:text-[#9FA6A0] mb-1">
                    Set Display Name
                  </label>
                  <input
                    type="text"
                    required
                    maxLength={100}
                    placeholder="e.g. Nokian Hakkapeliitta LT3 (Winter)"
                    value={setName}
                    onChange={(e) => setSetName(e.target.value)}
                    className={inputClass}
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#555B55] dark:text-[#9FA6A0] mb-1">
                    Brand
                  </label>
                  <input
                    type="text"
                    maxLength={60}
                    placeholder="e.g. Nokian, Michelin, Falken"
                    value={setBrand}
                    onChange={(e) => setSetBrand(e.target.value)}
                    className={inputClass}
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#555B55] dark:text-[#9FA6A0] mb-1">
                    Model
                  </label>
                  <input
                    type="text"
                    maxLength={80}
                    placeholder="e.g. X-Ice Snow, Wildpeak A/T3W"
                    value={setModel}
                    onChange={(e) => setSetModel(e.target.value)}
                    className={inputClass}
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#555B55] dark:text-[#9FA6A0] mb-1">
                    Tire Size
                  </label>
                  <input
                    type="text"
                    maxLength={40}
                    placeholder="e.g. 265/70R18"
                    value={setSize}
                    onChange={(e) => setSetSize(e.target.value)}
                    className={`${inputClass} font-mono`}
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#555B55] dark:text-[#9FA6A0] mb-1">
                    DOT Date Code (Optional)
                  </label>
                  <input
                    type="text"
                    maxLength={20}
                    placeholder="e.g. 3425"
                    value={setDot}
                    onChange={(e) => setSetDot(e.target.value)}
                    className={`${inputClass} font-mono`}
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#555B55] dark:text-[#9FA6A0] mb-1">
                    Rotation Interval (km)
                  </label>
                  <input
                    type="number"
                    min="1000"
                    step="500"
                    required
                    value={setRotationIntervalKm}
                    onChange={(e) => setSetRotationIntervalKm(e.target.value)}
                    className={`${inputClass} font-mono tabular-nums`}
                  />
                </div>
                {/* Tread Depth & Wear Threshold Settings */}
                <div className="sm:col-span-2 rounded-lg border border-[#D4CEC2] dark:border-[#343A35] bg-[#EBE7DF]/50 dark:bg-[#181A18]/50 p-3 space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-[#1A1D1A] dark:text-[#F2EFE9]">
                      Tread Depth &amp; Wear Thresholds
                    </span>
                    <div className="inline-flex rounded-md bg-[#E3DED4] dark:bg-[#1E211F] p-0.5">
                      {(['mm', '32nds'] as TireTreadUnit[]).map((u) => (
                        <button
                          key={u}
                          type="button"
                          onClick={() => {
                            if (u === setTreadUnit) return;
                            const prevDefaultMin = getDefaultMinTread(setSeason, setTreadUnit);
                            setSetTreadUnit(u);
                            if (!setMinTread.trim() || setMinTread.trim() === prevDefaultMin) {
                              setSetMinTread(getDefaultMinTread(setSeason, u));
                            }
                          }}
                          className={`min-h-[26px] px-2.5 rounded text-[11px] font-mono font-semibold transition-colors ${
                            setTreadUnit === u
                              ? 'bg-[#F7F5F0] dark:bg-[#242825] text-[#1A1D1A] dark:text-[#F2EFE9]'
                              : 'text-[#555B55] dark:text-[#9FA6A0]'
                          }`}
                        >
                          {u === '32nds' ? '32nds"' : 'mm'}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <div>
                      <label className="block text-[11px] font-medium text-[#555B55] dark:text-[#9FA6A0] mb-1">
                        Starting Tread Depth ({setTreadUnit === '32nds' ? '32nds"' : 'mm'})
                      </label>
                      <input
                        type="number"
                        min="0"
                        max={setTreadUnit === '32nds' ? '32' : '25'}
                        step="0.1"
                        placeholder={setTreadUnit === '32nds' ? 'e.g. 12' : 'e.g. 10.5'}
                        value={setInitialTread}
                        onChange={(e) => setSetInitialTread(e.target.value)}
                        className={`${inputClass} font-mono tabular-nums`}
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-medium text-[#555B55] dark:text-[#9FA6A0] mb-1">
                        Min Replace Threshold ({setTreadUnit === '32nds' ? '32nds"' : 'mm'})
                      </label>
                      <input
                        type="number"
                        min="0"
                        max={setTreadUnit === '32nds' ? '20' : '15'}
                        step="0.1"
                        placeholder={getDefaultMinTread(setSeason, setTreadUnit)}
                        value={setMinTread}
                        onChange={(e) => setSetMinTread(e.target.value)}
                        className={`${inputClass} font-mono tabular-nums`}
                      />
                    </div>
                  </div>
                  <p className="text-[11px] text-[#555B55] dark:text-[#9FA6A0]">
                    Powers the wear projection bar and Dashboard low-tread alerts. Defaults: Winter{' '}
                    {setTreadUnit === '32nds' ? '5/32"' : '4.0 mm'}, All-Season / Trailer{' '}
                    {setTreadUnit === '32nds' ? '3/32"' : '2.5 mm'}.
                  </p>
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#555B55] dark:text-[#9FA6A0] mb-1">
                    Purchase Date (Optional)
                  </label>
                  <IsoDateInput
                    ariaLabel="Tire Set Purchase Date"
                    value={setPurchaseDate}
                    onChange={setSetPurchaseDate}
                    className={inputClass}
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#555B55] dark:text-[#9FA6A0] mb-1">
                    Purchase Cost (Optional)
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    placeholder="e.g. 1450.00"
                    value={setPurchaseCost}
                    onChange={(e) => setSetPurchaseCost(e.target.value)}
                    className={`${inputClass} font-mono tabular-nums`}
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#555B55] dark:text-[#9FA6A0] mb-1">
                    Treadwear Warranty (km)
                  </label>
                  <input
                    type="number"
                    min="1000"
                    step="1000"
                    placeholder="e.g. 80000"
                    value={setWarrantyKm}
                    onChange={(e) => setSetWarrantyKm(e.target.value)}
                    className={`${inputClass} font-mono tabular-nums`}
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#555B55] dark:text-[#9FA6A0] mb-1">
                    Current Status
                  </label>
                  <select
                    value={setStatus}
                    onChange={(e) => setSetStatus(e.target.value as TireSetStatus)}
                    className={inputClass}
                  >
                    <option value="mounted">Currently Mounted</option>
                    <option value="stored">In Storage</option>
                    <option value="retired">Retired</option>
                  </select>
                </div>

                {/* Editable Installation Details (Date, Time & Odometer) */}
                <div className="sm:col-span-2 rounded-lg border border-[#D4CEC2] dark:border-[#343A35] bg-[#EBE7DF]/50 dark:bg-[#181A18]/50 p-3 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-[#1A1D1A] dark:text-[#F2EFE9]">
                      Installation Baseline (Editable Anytime)
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        const today = getLocalDateString();
                        const nowTime = getLocalTimeString();
                        setSetInstalledDate(today);
                        setSetInstalledTime(nowTime);
                        if (isTrailerActive && activeVehicle) {
                          const computed = getTrailerOdometerAtDate(
                            activeVehicle,
                            today,
                            trips,
                            expenses,
                            nowTime,
                            motorizedVehicles
                          );
                          setSetInstalledOdometer(String(computed));
                        } else if (latestOdo > 0) {
                          setSetInstalledOdometer(String(latestOdo));
                        }
                      }}
                      className="text-[11px] font-medium text-[#C96F43] hover:underline"
                    >
                      {isTrailerActive ? 'Fill Now & Towed Odo' : 'Fill Now & Latest Odo'}
                    </button>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                    <div>
                      <label className="block text-[11px] font-medium text-[#555B55] dark:text-[#9FA6A0] mb-1">
                        {isTrailerActive ? 'Mounted Date' : 'Installed Date'}
                      </label>
                      <IsoDateInput
                        ariaLabel="Tire Set Installed Date"
                        value={setInstalledDate}
                        onChange={(nextDate) => {
                          setSetInstalledDate(nextDate);
                          if (isTrailerActive && activeVehicle && nextDate) {
                            const suggested = getTrailerOdometerAtDate(
                              activeVehicle,
                              nextDate,
                              trips,
                              expenses,
                              setInstalledTime || undefined,
                              motorizedVehicles
                            );
                            setSetInstalledOdometer(String(suggested));
                          }
                        }}
                        className={inputClass}
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-medium text-[#555B55] dark:text-[#9FA6A0] mb-1">
                        Installed Time
                      </label>
                      <input
                        type="time"
                        value={setInstalledTime}
                        onChange={(e) => setSetInstalledTime(e.target.value)}
                        className={`${inputClass} font-mono tabular-nums`}
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-medium text-[#555B55] dark:text-[#9FA6A0] mb-1">
                        {isTrailerActive ? 'Towed Odo at Mount (km)' : 'Installed Odometer (km)'}
                      </label>
                      <input
                        type="number"
                        min="0"
                        step="1"
                        placeholder={latestOdo > 0 ? String(latestOdo) : '0'}
                        value={setInstalledOdometer}
                        onChange={(e) => setSetInstalledOdometer(e.target.value)}
                        className={`${inputClass} font-mono tabular-nums`}
                      />
                    </div>
                  </div>
                  <p className="text-[11px] text-[#555B55] dark:text-[#9FA6A0]">
                    {isTrailerActive
                      ? 'Trailer tire mileage is computed chronologically from towed trips and standalone towing legs on or after the Mounted Date.'
                      : 'Editing the installed odometer immediately recalculates current stint and lifetime tire mileage.'}
                  </p>
                </div>

                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-[#555B55] dark:text-[#9FA6A0] mb-1">
                    Notes (Wheel set, TPMS, torque spec, storage location)
                  </label>
                  <textarea
                    rows={2}
                    maxLength={500}
                    placeholder="e.g. Dedicated 18 in steel wheels, lug torque 131 Nm, stored on garage rack"
                    value={setNotes}
                    onChange={(e) => setSetNotes(e.target.value)}
                    className="w-full rounded-lg border border-[#D4CEC2] dark:border-[#343A35] bg-[#FFFFFF] dark:bg-[#1E211F] p-3 text-sm text-[#1A1D1A] dark:text-[#F2EFE9]"
                  />
                </div>
              </div>

              {setError && (
                <p role="alert" className="text-xs font-medium text-[#C96F43]">
                  {setError}
                </p>
              )}

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setSetModalOpen(false)}
                  className="h-10 px-4 rounded-lg border border-[#D4CEC2] dark:border-[#343A35] text-xs font-medium"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingSet}
                  className="h-10 px-5 rounded-lg bg-[#C96F43] hover:bg-[#B05B32] disabled:opacity-50 text-white text-xs font-semibold"
                >
                  {savingSet ? 'Saving…' : editingSet ? 'Update Tire Set' : 'Save Tire Set'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal 2: 1-Click Seasonal Tire Swap */}
      {swapModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4" role="dialog" aria-modal="true">
          <div
            className="fixed inset-0 bg-[#181A18]/60 backdrop-blur-[2px]"
            onClick={() => !savingSwap && setSwapModalOpen(false)}
          />
          <div className="relative z-10 w-full max-w-xl max-h-[90vh] overflow-y-auto rounded-xl bg-[#F7F5F0] dark:bg-[#242825] border border-[#D4CEC2] dark:border-[#343A35] shadow-2xl">
            <div className="flex items-center justify-between px-5 py-4 border-b border-[#D4CEC2] dark:border-[#343A35]">
              <div>
                <h3 className="text-base font-semibold text-[#1A1D1A] dark:text-[#F2EFE9]">
                  Seasonal Tire Changeover
                </h3>
                <p className="text-xs text-[#555B55] dark:text-[#9FA6A0]">
                  Logs removal of outgoing set and reinstall of incoming set at exact date, time,
                  and odometer
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSwapModalOpen(false)}
                aria-label="Close"
                className="p-1.5 rounded-lg text-[#555B55] dark:text-[#9FA6A0] hover:bg-[#EBE7DF] dark:hover:bg-[#181A18]"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleConfirmSwap} className="p-5 space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-[#555B55] dark:text-[#9FA6A0] mb-1">
                    Removing (Going to Storage)
                  </label>
                  <select
                    value={swapRemoveSetId}
                    onChange={(e) => setSwapRemoveSetId(e.target.value)}
                    className={inputClass}
                  >
                    <option value="">None (Mount Only)</option>
                    {vehicleTireSets.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name} ({s.status})
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#555B55] dark:text-[#9FA6A0] mb-1">
                    Installing (Mounting Now)
                  </label>
                  <select
                    required
                    value={swapMountSetId}
                    onChange={(e) => setSwapMountSetId(e.target.value)}
                    className={inputClass}
                  >
                    <option value="">Select incoming set…</option>
                    {vehicleTireSets.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name} ({TIRE_SEASON_META[s.season].shortLabel})
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-12 gap-2.5">
                <div className="col-span-6 sm:col-span-4">
                  <label className="block text-xs font-medium text-[#555B55] dark:text-[#9FA6A0] mb-1">
                    Changeover Date
                  </label>
                  <IsoDateInput
                    required
                    ariaLabel="Swap Date"
                    value={swapDate}
                    onChange={setSwapDate}
                    className={inputClass}
                  />
                </div>
                <div className="col-span-6 sm:col-span-3">
                  <div className="flex items-center justify-between mb-1">
                    <label className="text-xs font-medium text-[#555B55] dark:text-[#9FA6A0]">
                      Time
                    </label>
                    <button
                      type="button"
                      onClick={() => {
                        setSwapDate(getLocalDateString());
                        setSwapTime(getLocalTimeString());
                      }}
                      className="text-[11px] font-medium text-[#C96F43] hover:underline"
                    >
                      Now
                    </button>
                  </div>
                  <input
                    type="time"
                    value={swapTime}
                    onChange={(e) => setSwapTime(e.target.value)}
                    className={`${inputClass} font-mono tabular-nums`}
                  />
                </div>
                <div className="col-span-12 sm:col-span-5">
                  <label className="block text-xs font-medium text-[#555B55] dark:text-[#9FA6A0] mb-1">
                    Odometer (km)
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="1"
                    required
                    value={swapOdo}
                    onChange={(e) => setSwapOdo(e.target.value)}
                    className={`${inputClass} font-mono tabular-nums`}
                  />
                </div>
              </div>

              {swapRemoveSetId && (() => {
                const outgoingUnit =
                  tireSetById.get(swapRemoveSetId)?.treadUnit === '32nds' ? '32nds' : 'mm';
                const unitLabel = outgoingUnit === '32nds' ? '32nds"' : 'mm';
                return (
                  <div className="rounded-lg border border-[#D4CEC2] dark:border-[#343A35] bg-[#EBE7DF]/50 dark:bg-[#181A18]/50 p-3 space-y-2">
                    <span className="block text-xs font-semibold text-[#1A1D1A] dark:text-[#F2EFE9]">
                      Outgoing Set Tread Depth on Removal (Optional, {unitLabel})
                    </span>
                    <div className="grid grid-cols-4 gap-2">
                      {[
                        { label: 'FL', val: swapFl, set: setSwapFl },
                        { label: 'FR', val: swapFr, set: setSwapFr },
                        { label: 'RL', val: swapRl, set: setSwapRl },
                        { label: 'RR', val: swapRr, set: setSwapRr },
                      ].map((c) => (
                        <div key={c.label}>
                          <label className="block text-[11px] font-mono text-[#555B55] dark:text-[#9FA6A0] mb-1">
                            {c.label}
                          </label>
                          <input
                            type="number"
                            min="0"
                            max={outgoingUnit === '32nds' ? '32' : '25'}
                            step="0.1"
                            placeholder={unitLabel}
                            value={c.val}
                            onChange={(e) => c.set(e.target.value)}
                            className={`${inputClass} font-mono tabular-nums px-2`}
                          />
                        </div>
                      ))}
                    </div>
                  </div>
                );
              })()}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-[#555B55] dark:text-[#9FA6A0] mb-1">
                    Install Rotation Pattern
                  </label>
                  <select
                    value={swapPattern}
                    onChange={(e) => setSwapPattern(e.target.value)}
                    className={inputClass}
                  >
                    {TIRE_ROTATION_PATTERNS.map((pat) => (
                      <option key={pat} value={pat}>
                        {pat}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#555B55] dark:text-[#9FA6A0] mb-1">
                    Notes (Torque, PSI, Shop)
                  </label>
                  <input
                    type="text"
                    maxLength={250}
                    placeholder="e.g. Torqued 131 Nm, 35 PSI cold"
                    value={swapNotes}
                    onChange={(e) => setSwapNotes(e.target.value)}
                    className={inputClass}
                  />
                </div>
              </div>

              {swapError && (
                <p role="alert" className="text-xs font-medium text-[#C96F43]">
                  {swapError}
                </p>
              )}

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setSwapModalOpen(false)}
                  className="h-10 px-4 rounded-lg border border-[#D4CEC2] dark:border-[#343A35] text-xs font-medium"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingSwap}
                  className="h-10 px-5 rounded-lg bg-[#C96F43] hover:bg-[#B05B32] disabled:opacity-50 text-white text-xs font-semibold"
                >
                  {savingSwap ? 'Recording Swap…' : 'Record Seasonal Swap'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal 3: Log Tire Rotation / Tread Check / Mount / Remove */}
      {eventModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4" role="dialog" aria-modal="true">
          <div
            className="fixed inset-0 bg-[#181A18]/60 backdrop-blur-[2px]"
            onClick={() => !savingEvent && setEventModalOpen(false)}
          />
          <div className="relative z-10 w-full max-w-lg max-h-[90vh] overflow-y-auto rounded-xl bg-[#F7F5F0] dark:bg-[#242825] border border-[#D4CEC2] dark:border-[#343A35] shadow-2xl">
            <div className="flex items-center justify-between px-5 py-4 border-b border-[#D4CEC2] dark:border-[#343A35]">
              <div>
                <h3 className="text-base font-semibold text-[#1A1D1A] dark:text-[#F2EFE9]">
                  Log Tire Event
                </h3>
                <p className="text-xs text-[#555B55] dark:text-[#9FA6A0]">
                  {tireSetById.get(evTireSetId)?.name || 'Selected Tire Set'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEventModalOpen(false)}
                aria-label="Close"
                className="p-1.5 rounded-lg text-[#555B55] dark:text-[#9FA6A0] hover:bg-[#EBE7DF] dark:hover:bg-[#181A18]"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveTireEvent} className="p-5 space-y-4">
              <div>
                <label className="block text-xs font-medium text-[#555B55] dark:text-[#9FA6A0] mb-1.5">
                  Event Type
                </label>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-1 p-1 rounded-lg bg-[#E3DED4] dark:bg-[#1E211F]">
                  {(
                    [
                      { id: 'rotate', label: 'Rotate' },
                      { id: 'inspect', label: 'Tread Check' },
                      { id: 'mount', label: 'Mount' },
                      { id: 'remove', label: 'Remove' },
                    ] as { id: TireEventType; label: string }[]
                  ).map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setEvType(opt.id)}
                      className={`min-h-[36px] rounded-md text-xs font-medium transition-colors ${
                        evType === opt.id
                          ? 'bg-[#C96F43] text-white font-semibold'
                          : 'text-[#555B55] dark:text-[#9FA6A0]'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-12 gap-2.5">
                <div className="col-span-6 sm:col-span-4">
                  <label className="block text-xs font-medium text-[#555B55] dark:text-[#9FA6A0] mb-1">
                    Date
                  </label>
                  <IsoDateInput
                    required
                    ariaLabel="Event Date"
                    value={evDate}
                    onChange={setEvDate}
                    className={inputClass}
                  />
                </div>
                <div className="col-span-6 sm:col-span-3">
                  <div className="flex items-center justify-between mb-1">
                    <label className="text-xs font-medium text-[#555B55] dark:text-[#9FA6A0]">
                      Time
                    </label>
                    <button
                      type="button"
                      onClick={() => {
                        setEvDate(getLocalDateString());
                        setEvTime(getLocalTimeString());
                      }}
                      className="text-[11px] font-medium text-[#C96F43] hover:underline"
                    >
                      Now
                    </button>
                  </div>
                  <input
                    type="time"
                    value={evTime}
                    onChange={(e) => setEvTime(e.target.value)}
                    className={`${inputClass} font-mono tabular-nums`}
                  />
                </div>
                <div className="col-span-12 sm:col-span-5">
                  <label className="block text-xs font-medium text-[#555B55] dark:text-[#9FA6A0] mb-1">
                    Odometer (km)
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="1"
                    required
                    value={evOdo}
                    onChange={(e) => setEvOdo(e.target.value)}
                    className={`${inputClass} font-mono tabular-nums`}
                  />
                </div>
              </div>

              {(evType === 'rotate' || evType === 'mount') && (
                <div>
                  <label className="block text-xs font-medium text-[#555B55] dark:text-[#9FA6A0] mb-1">
                    Rotation Pattern (Optional)
                  </label>
                  <select
                    value={evPattern}
                    onChange={(e) => setEvPattern(e.target.value)}
                    className={inputClass}
                  >
                    <option value="">None / Same Position</option>
                    {TIRE_ROTATION_PATTERNS.map((pat) => (
                      <option key={pat} value={pat}>
                        {pat}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {(() => {
                const evUnit =
                  tireSetById.get(evTireSetId)?.treadUnit === '32nds' ? '32nds' : 'mm';
                const unitLabel = evUnit === '32nds' ? '32nds"' : 'mm';
                return (
                  <div className="rounded-lg border border-[#D4CEC2] dark:border-[#343A35] bg-[#EBE7DF]/50 dark:bg-[#181A18]/50 p-3 space-y-2">
                    <span className="block text-xs font-semibold text-[#1A1D1A] dark:text-[#F2EFE9]">
                      Corner Tread Depth (Optional, {unitLabel})
                    </span>
                    <div className="grid grid-cols-4 gap-2">
                      {[
                        { label: 'FL', val: evFl, set: setEvFl },
                        { label: 'FR', val: evFr, set: setEvFr },
                        { label: 'RL', val: evRl, set: setEvRl },
                        { label: 'RR', val: evRr, set: setEvRr },
                      ].map((c) => (
                        <div key={c.label}>
                          <label className="block text-[11px] font-mono text-[#555B55] dark:text-[#9FA6A0] mb-1">
                            {c.label}
                          </label>
                          <input
                            type="number"
                            min="0"
                            max={evUnit === '32nds' ? '32' : '25'}
                            step="0.1"
                            placeholder={unitLabel}
                            value={c.val}
                            onChange={(e) => c.set(e.target.value)}
                            className={`${inputClass} font-mono tabular-nums px-2`}
                          />
                        </div>
                      ))}
                    </div>
                  </div>
                );
              })()}

              <div>
                <label className="block text-xs font-medium text-[#555B55] dark:text-[#9FA6A0] mb-1">
                  Notes
                </label>
                <input
                  type="text"
                  maxLength={300}
                  placeholder="e.g. Even wear across all four corners, balanced & torqued"
                  value={evNotes}
                  onChange={(e) => setEvNotes(e.target.value)}
                  className={inputClass}
                />
              </div>

              {eventError && (
                <p role="alert" className="text-xs font-medium text-[#C96F43]">
                  {eventError}
                </p>
              )}

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setEventModalOpen(false)}
                  className="h-10 px-4 rounded-lg border border-[#D4CEC2] dark:border-[#343A35] text-xs font-medium"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingEvent}
                  className="h-10 px-5 rounded-lg bg-[#C96F43] hover:bg-[#B05B32] disabled:opacity-50 text-white text-xs font-semibold"
                >
                  {savingEvent ? 'Saving…' : 'Save Tire Event'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
