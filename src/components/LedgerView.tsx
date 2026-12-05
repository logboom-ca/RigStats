import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  CalendarClock,
  Caravan,
  Clock,
  Download,
  Edit3,
  FileJson,
  FileText,
  Gauge,
  MapPin,
  Mountain,
  Paperclip,
  Route,
  Search,
  ShieldCheck,
  Tag,
  Trash2,
  Truck,
} from 'lucide-react';
import { useFleet } from '../context/FleetContext';
import { useRecords } from '../context/RecordsContext';
import { ReceiptViewerModal } from './ReceiptViewerModal';
import {
  exportExpensesToCsv,
  formatCurrency,
  formatNumber,
  formatPricePerLitre,
  getExpenseReviewFlags,
  triggerFileDownload,
} from '../utils/calculations';
import { formatCoordinates } from '../utils/telemetry';
import { resolveCoordinatesOffline } from '../data/locationCatalog';
import { CATEGORY_META, type Expense, type ExpenseType } from '../types';

interface LedgerViewProps {
  onEditExpense: (expense: Expense) => void;
}

type SortKey = 'date' | 'odometer' | 'totalCost' | 'type';
type QuickFlagFilter = 'towing' | 'offRoad' | 'missed' | 'review' | 'usd';

export const LedgerView: React.FC<LedgerViewProps> = ({ onEditExpense }) => {
  const { vehicles, trailers, activeVehicleId, activeVehicle } = useFleet();
  const {
    expenses,
    trips,
    maintenancePlans,
    removeExpense,
    getEntityAttachments,
    deleteAttachment,
    exportHouseholdBackupJson,
  } = useRecords();

  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState<ExpenseType | 'all'>('all');
  const [tripFilter, setTripFilter] = useState<string>('all');
  const [trailerFilter, setTrailerFilter] = useState<string>('all');
  const [maintenanceTagFilter, setMaintenanceTagFilter] = useState<string>('all');
  const [quickFlags, setQuickFlags] = useState<QuickFlagFilter[]>([]);
  const [sortKey, setSortKey] = useState<SortKey>('date');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [viewingReceiptExpense, setViewingReceiptExpense] = useState<Expense | null>(null);

  const trailerMap = useMemo(() => new Map(trailers.map((t) => [t.id, t])), [trailers]);
  const planMap = useMemo(
    () => new Map(maintenancePlans.map((p) => [p.id, p])),
    [maintenancePlans]
  );
  const vehicleTrips = useMemo(
    () => trips.filter((t) => !activeVehicleId || t.vehicleId === activeVehicleId),
    [trips, activeVehicleId]
  );
  const tripMap = useMemo(() => new Map(trips.map((t) => [t.id, t])), [trips]);

  const vehicleExpenses = useMemo(
    () => (activeVehicleId ? expenses.filter((e) => e.vehicleId === activeVehicleId) : expenses),
    [expenses, activeVehicleId]
  );

  const maintenanceTagOptions = useMemo(() => {
    const tagSet = new Set<string>();
    for (const exp of vehicleExpenses) {
      if (exp.type === 'maintenance') {
        if (exp.subCategory) tagSet.add(exp.subCategory);
        for (const pid of exp.maintenancePlanIds || []) {
          const plan = planMap.get(pid);
          if (plan) tagSet.add(plan.title);
        }
      }
    }
    return Array.from(tagSet).sort((a, b) => a.localeCompare(b));
  }, [vehicleExpenses, planMap]);

  const reviewFlagsById = useMemo(() => {
    const map = new Map<string, ReturnType<typeof getExpenseReviewFlags>>();
    for (const exp of vehicleExpenses) {
      const flags = getExpenseReviewFlags(exp, vehicleExpenses, vehicles);
      if (flags.length > 0) map.set(exp.id, flags);
    }
    return map;
  }, [vehicleExpenses, vehicles]);

  const toggleQuickFlag = (flag: QuickFlagFilter) => {
    setQuickFlags((prev) =>
      prev.includes(flag) ? prev.filter((f) => f !== flag) : [...prev, flag]
    );
  };

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return vehicleExpenses
      .filter((e) => {
        if (typeFilter !== 'all' && e.type !== typeFilter) return false;
        if (tripFilter === 'unassigned' && e.tripId) return false;
        if (tripFilter !== 'all' && tripFilter !== 'unassigned' && e.tripId !== tripFilter) {
          return false;
        }
        if (trailerFilter !== 'all' && e.trailerId !== trailerFilter) return false;
        if (maintenanceTagFilter !== 'all') {
          const planTitles = (e.maintenancePlanIds || [])
            .map((pid) => planMap.get(pid)?.title)
            .filter(Boolean);
          if (e.subCategory !== maintenanceTagFilter && !planTitles.includes(maintenanceTagFilter)) {
            return false;
          }
        }
        if (quickFlags.includes('towing') && !e.towing) return false;
        if (quickFlags.includes('offRoad') && !e.isOffRoad) return false;
        if (quickFlags.includes('missed') && !e.missedFillUp) return false;
        if (quickFlags.includes('usd') && e.currency !== 'USD') return false;
        if (quickFlags.includes('review') && !reviewFlagsById.has(e.id)) return false;
        if (!q) return true;
        const tName = e.tripId ? tripMap.get(e.tripId)?.name.toLowerCase() || '' : '';
        const trName = e.trailerId ? trailerMap.get(e.trailerId)?.name.toLowerCase() || '' : '';
        const planText = (e.maintenancePlanIds || [])
          .map((pid) => planMap.get(pid)?.title || '')
          .join(' ')
          .toLowerCase();
        return (
          tName.includes(q) ||
          trName.includes(q) ||
          planText.includes(q) ||
          e.vendor.toLowerCase().includes(q) ||
          (e.brand || '').toLowerCase().includes(q) ||
          (e.currency || 'CAD').toLowerCase().includes(q) ||
          e.notes.toLowerCase().includes(q) ||
          (e.subCategory || '').toLowerCase().includes(q) ||
          e.submittedBy.toLowerCase().includes(q) ||
          e.date.includes(q)
        );
      })
      .sort((a, b) => {
        const dir = sortDir === 'asc' ? 1 : -1;
        if (sortKey === 'date') {
          const cmp = a.date.localeCompare(b.date);
          if (cmp !== 0) return cmp * dir;
          const timeCmp = (a.time || '').localeCompare(b.time || '');
          if (timeCmp !== 0) return timeCmp * dir;
          return (a.odometer - b.odometer) * dir;
        }
        if (sortKey === 'odometer') return (a.odometer - b.odometer) * dir;
        if (sortKey === 'totalCost') return (a.totalCost - b.totalCost) * dir;
        return a.type.localeCompare(b.type) * dir;
      });
  }, [
    vehicleExpenses,
    search,
    typeFilter,
    tripFilter,
    trailerFilter,
    maintenanceTagFilter,
    quickFlags,
    reviewFlagsById,
    sortKey,
    sortDir,
    tripMap,
    trailerMap,
    planMap,
  ]);

  const toggleSort = (key: SortKey) => {
    if (sortKey === key) {
      setSortDir((prev) => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortKey(key);
      setSortDir('desc');
    }
  };

  const handleExportCsv = () => {
    const csv = exportExpensesToCsv(filtered, vehicles, trips);
    const stamp = new Date().toISOString().slice(0, 10);
    triggerFileDownload(csv, `rigstats-expenses-${stamp}.csv`, 'text/csv;charset=utf-8;');
  };

  const handleExportJson = () => {
    const payload = exportHouseholdBackupJson();
    const stamp = new Date().toISOString().slice(0, 10);
    triggerFileDownload(payload, `rigstats-backup-${stamp}.json`, 'application/json');
  };

  const handleDelete = async (id: string) => {
    await removeExpense(id);
    setConfirmDeleteId(null);
  };

  const SortIndicator = ({ col }: { col: SortKey }) =>
    sortKey === col ? (
      sortDir === 'asc' ? (
        <ArrowUp className="w-3 h-3 inline ml-1" />
      ) : (
        <ArrowDown className="w-3 h-3 inline ml-1" />
      )
    ) : null;

  return (
    <div className="space-y-5">
      {/* Header & Exports */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-[#1A1D1A] dark:text-[#F2EFE9]">
            Expense Ledger{activeVehicle ? ` · ${activeVehicle.name}` : ''}
          </h1>
          <p className="text-xs sm:text-sm text-[#555B55] dark:text-[#9FA6A0] mt-0.5 font-mono tabular-nums">
            {filtered.length} of {vehicleExpenses.length} entries · Total{' '}
            {formatCurrency(filtered.reduce((sum, e) => sum + e.totalCost, 0))} CAD
            {reviewFlagsById.size > 0 && (
              <span className="text-[#C96F43]"> · {reviewFlagsById.size} review warning{reviewFlagsById.size === 1 ? '' : 's'}</span>
            )}
          </p>
        </div>

        <div className="flex items-center gap-2 w-full sm:w-auto">
          <button
            type="button"
            onClick={handleExportCsv}
            className="flex-1 sm:flex-initial justify-center inline-flex items-center gap-1.5 min-h-[42px] sm:h-10 px-3.5 rounded-lg border border-[#D4CEC2] dark:border-[#343A35] bg-[#F7F5F0] dark:bg-[#242825] text-xs font-medium text-[#1A1D1A] dark:text-[#F2EFE9] hover:border-[#87968D] transition-colors whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5" />
            Export CSV
          </button>
          <button
            type="button"
            onClick={handleExportJson}
            className="flex-1 sm:flex-initial justify-center inline-flex items-center gap-1.5 min-h-[42px] sm:h-10 px-3.5 rounded-lg border border-[#D4CEC2] dark:border-[#343A35] bg-[#F7F5F0] dark:bg-[#242825] text-xs font-medium text-[#1A1D1A] dark:text-[#F2EFE9] hover:border-[#87968D] transition-colors whitespace-nowrap"
          >
            <FileJson className="w-3.5 h-3.5" />
            Backup JSON
          </button>
        </div>
      </div>

      {/* Search & Filter Toolbar */}
      <div className="space-y-2.5">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-3">
          <div className="sm:col-span-2 lg:col-span-6 relative">
            <Search className="w-4 h-4 text-[#555B55] dark:text-[#9FA6A0] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search vendor, brand, trip, trailer, notes, driver, or date…"
              className="w-full h-11 pl-10 pr-3.5 rounded-lg border border-[#D4CEC2] dark:border-[#343A35] bg-[#F7F5F0] dark:bg-[#242825] text-base sm:text-sm text-[#1A1D1A] dark:text-[#F2EFE9] placeholder:text-[#555B55]/60 dark:placeholder:text-[#9FA6A0]/50 focus:outline-none focus:border-[#C96F43]"
            />
          </div>

          <div className="lg:col-span-3">
            <select
              aria-label="Filter by category"
              value={typeFilter}
              onChange={(e) => setTypeFilter(e.target.value as ExpenseType | 'all')}
              className="w-full h-11 px-3 rounded-lg border border-[#D4CEC2] dark:border-[#343A35] bg-[#F7F5F0] dark:bg-[#242825] text-sm text-[#1A1D1A] dark:text-[#F2EFE9]"
            >
              <option value="all">All Categories</option>
              <option value="fuel">Fuel</option>
              <option value="maintenance">Maintenance</option>
              <option value="insurance">Insurance</option>
              <option value="operating">Operating</option>
            </select>
          </div>

          <div className="lg:col-span-3">
            <select
              aria-label="Filter by trip"
              value={tripFilter}
              onChange={(e) => setTripFilter(e.target.value)}
              className="w-full h-11 px-3 rounded-lg border border-[#D4CEC2] dark:border-[#343A35] bg-[#F7F5F0] dark:bg-[#242825] text-sm text-[#1A1D1A] dark:text-[#F2EFE9]"
            >
              <option value="all">All Trips</option>
              <option value="unassigned">Unassigned Only</option>
              {vehicleTrips.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Quick Filter Toggles */}
        <div className="flex flex-wrap items-center gap-1.5">
          {(
            [
              { id: 'towing', label: 'Towing' },
              { id: 'offRoad', label: 'Off-Road' },
              { id: 'missed', label: 'Missed Fill-Up' },
              {
                id: 'review',
                label: `Review Warnings${reviewFlagsById.size > 0 ? ` (${reviewFlagsById.size})` : ''}`,
              },
              { id: 'usd', label: 'USD' },
            ] as { id: QuickFlagFilter; label: string }[]
          ).map((chip) => {
            const active = quickFlags.includes(chip.id);
            return (
              <button
                key={chip.id}
                type="button"
                onClick={() => toggleQuickFlag(chip.id)}
                className={`min-h-[34px] px-2.5 rounded-md border text-xs font-medium transition-colors ${
                  active
                    ? 'border-[#C96F43] bg-[#C96F43]/15 text-[#C96F43]'
                    : 'border-[#D4CEC2] dark:border-[#343A35] bg-[#F7F5F0] dark:bg-[#242825] text-[#555B55] dark:text-[#9FA6A0] hover:text-[#1A1D1A] dark:hover:text-[#F2EFE9]'
                }`}
              >
                {chip.label}
              </button>
            );
          })}
          {trailers.length > 0 && (
            <select
              aria-label="Filter by trailer"
              value={trailerFilter}
              onChange={(e) => setTrailerFilter(e.target.value)}
              className="min-h-[34px] px-2.5 rounded-md border border-[#D4CEC2] dark:border-[#343A35] bg-[#F7F5F0] dark:bg-[#242825] text-xs text-[#1A1D1A] dark:text-[#F2EFE9]"
            >
              <option value="all">All Trailers</option>
              {trailers.map((tr) => (
                <option key={tr.id} value={tr.id}>
                  Trailer: {tr.name}
                </option>
              ))}
            </select>
          )}
          {maintenanceTagOptions.length > 0 && (
            <select
              aria-label="Filter by maintenance tag"
              value={maintenanceTagFilter}
              onChange={(e) => setMaintenanceTagFilter(e.target.value)}
              className="min-h-[34px] px-2.5 rounded-md border border-[#D4CEC2] dark:border-[#343A35] bg-[#F7F5F0] dark:bg-[#242825] text-xs text-[#1A1D1A] dark:text-[#F2EFE9]"
            >
              <option value="all">All Service Tags</option>
              {maintenanceTagOptions.map((tag) => (
                <option key={tag} value={tag}>
                  {tag}
                </option>
              ))}
            </select>
          )}
          {(quickFlags.length > 0 || trailerFilter !== 'all' || maintenanceTagFilter !== 'all') && (
            <button
              type="button"
              onClick={() => {
                setQuickFlags([]);
                setTrailerFilter('all');
                setMaintenanceTagFilter('all');
              }}
              className="min-h-[34px] px-2 text-xs text-[#C96F43] hover:underline"
            >
              Clear filters
            </button>
          )}
        </div>
      </div>

      {/* Landscape Tablet & Desktop High-Density Table (>= 1024px) */}
      <div className="hidden lg:block rounded-xl bg-[#F7F5F0] dark:bg-[#242825] border border-[#D4CEC2] dark:border-[#343A35] overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-sm">
            <thead>
              <tr className="border-b border-[#D4CEC2] dark:border-[#343A35] bg-[#EBE7DF]/50 dark:bg-[#181A18]/50 text-xs font-medium text-[#555B55] dark:text-[#9FA6A0]">
                <th className="py-3 px-4">
                  <button
                    type="button"
                    onClick={() => toggleSort('date')}
                    className="hover:text-[#1A1D1A] dark:hover:text-[#F2EFE9] whitespace-nowrap"
                  >
                    Date
                    <SortIndicator col="date" />
                  </button>
                </th>
                <th className="py-3 px-4">
                  <button
                    type="button"
                    onClick={() => toggleSort('type')}
                    className="hover:text-[#1A1D1A] dark:hover:text-[#F2EFE9] whitespace-nowrap"
                  >
                    Category
                    <SortIndicator col="type" />
                  </button>
                </th>
                <th className="py-3 px-4">Details &amp; Vendor</th>
                <th className="py-3 px-4 text-right">
                  <button
                    type="button"
                    onClick={() => toggleSort('odometer')}
                    className="hover:text-[#1A1D1A] dark:hover:text-[#F2EFE9] whitespace-nowrap"
                  >
                    Odometer
                    <SortIndicator col="odometer" />
                  </button>
                </th>
                <th className="py-3 px-4 text-right">
                  <button
                    type="button"
                    onClick={() => toggleSort('totalCost')}
                    className="hover:text-[#1A1D1A] dark:hover:text-[#F2EFE9] whitespace-nowrap"
                  >
                    Total
                    <SortIndicator col="totalCost" />
                  </button>
                </th>
                <th className="py-3 px-4 hidden xl:table-cell">Driver</th>
                <th className="py-3 px-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#D4CEC2]/70 dark:divide-[#343A35]/70">
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-12 text-center text-sm text-[#555B55] dark:text-[#9FA6A0]">
                    No matching expense records found.
                  </td>
                </tr>
              ) : (
                filtered.map((exp) => {
                  const flags = reviewFlagsById.get(exp.id) || [];
                  const expAttachments = getEntityAttachments('expense', exp.id);
                  const hasAttachment =
                    expAttachments.length > 0 || Boolean(exp.receiptKey || exp.hasLocalReceipt);
                  const linkedTrailer = exp.trailerId ? trailerMap.get(exp.trailerId) : undefined;
                  const effectivePpl =
                    exp.type === 'fuel' && exp.pricePerLitre
                      ? Math.max(0, exp.pricePerLitre - (exp.pumpDiscountPerLitre || 0))
                      : undefined;

                  return (
                    <tr
                      key={exp.id}
                      className={`hover:bg-[#EBE7DF]/55 dark:hover:bg-[#1E211F]/65 transition-colors ${
                        flags.length > 0 ? 'bg-[#C96F43]/5' : ''
                      }`}
                    >
                      <td className="py-3 px-4 font-mono text-xs tabular-nums whitespace-nowrap text-[#1A1D1A] dark:text-[#F2EFE9]">
                        <span className="inline-flex items-center gap-1.5">
                          <span>{exp.date}</span>
                          {exp.syncStatus === 'pending' && (
                            <span
                              title="Pending sync to household database"
                              className="inline-flex items-center text-[#C96F43]"
                            >
                              <Clock className="w-3 h-3" />
                            </span>
                          )}
                        </span>
                        {exp.time && (
                          <span className="block text-[11px] text-[#555B55] dark:text-[#9FA6A0]">
                            {exp.time}
                          </span>
                        )}
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap">
                        <div className="text-xs">
                          <span
                            className="font-semibold"
                            style={{ color: CATEGORY_META[exp.type].color }}
                          >
                            {CATEGORY_META[exp.type].label}
                          </span>
                          {exp.subCategory && (
                            <span className="text-[#555B55] dark:text-[#9FA6A0]">
                              {' '}
                              · {exp.subCategory}
                            </span>
                          )}
                          {exp.type === 'fuel' && (
                            <span className="text-[#555B55] dark:text-[#9FA6A0]">
                              {' '}
                              · {exp.fuelGrade || 'Regular'}
                              {exp.isFullTank === false ? ' · Partial' : ''}
                              {exp.missedFillUp ? ' · Missed' : ''}
                            </span>
                          )}
                        </div>
                        {flags.length > 0 && (
                          <span
                            title={flags.map((f) => f.detail).join(' | ')}
                            className="mt-1 inline-flex items-center gap-1 text-[10px] font-semibold text-[#C96F43]"
                          >
                            <AlertTriangle className="w-3 h-3 shrink-0" />
                            Review ({flags.length})
                          </span>
                        )}
                      </td>
                      <td className="py-3 px-4 max-w-sm">
                        <div className="flex items-center gap-1.5 text-xs font-medium text-[#1A1D1A] dark:text-[#F2EFE9] truncate">
                          {exp.towing && (
                            <Truck
                              className="w-3.5 h-3.5 text-[#C96F43] shrink-0"
                              aria-label="Towing"
                            />
                          )}
                          {exp.isOffRoad && (
                            <Mountain
                              className="w-3.5 h-3.5 text-[#87968D] shrink-0"
                              aria-label="Off-Road"
                            />
                          )}
                          <span className="truncate">
                            {exp.brand &&
                            exp.vendor &&
                            exp.brand.toLowerCase() !== exp.vendor.toLowerCase()
                              ? `${exp.brand} — ${exp.vendor}`
                              : exp.vendor ||
                                exp.brand ||
                                (exp.type === 'fuel' ? 'Fuel Station' : '—')}
                          </span>
                          {exp.type === 'fuel' && exp.litres && (
                            <span className="font-mono tabular-nums text-[#555B55] dark:text-[#9FA6A0] shrink-0">
                              · {exp.litres.toFixed(1)}L
                              {exp.originalVolumeUnit === 'gal' && exp.originalVolume
                                ? ` (${exp.originalVolume.toFixed(2)} gal)`
                                : ''}{' '}
                              @ {effectivePpl !== undefined ? formatPricePerLitre(effectivePpl) : '—'}
                            </span>
                          )}
                          {exp.coverageMonths && exp.coverageMonths > 1 && (
                            <span className="font-mono text-[#555B55] dark:text-[#9FA6A0] shrink-0">
                              · {exp.coverageMonths} mo
                            </span>
                          )}
                        </div>
                        {exp.type === 'fuel' && exp.pumpDiscountPerLitre && exp.pumpDiscountPerLitre > 0 && (
                          <div className="text-[10px] font-mono text-[#87968D] mt-0.5">
                            Pump discount −${exp.pumpDiscountPerLitre.toFixed(3)}/L applied
                          </div>
                        )}
                        {(exp.notes ||
                          exp.tripId ||
                          linkedTrailer ||
                          (exp.latitude !== undefined && exp.longitude !== undefined)) && (
                          <div className="flex flex-wrap items-center gap-2 text-[11px] text-[#555B55] dark:text-[#9FA6A0] mt-0.5">
                            {exp.tripId && tripMap.get(exp.tripId) && (
                              <span className="inline-flex items-center gap-1 font-medium text-[#C96F43] shrink-0">
                                <Route className="w-3 h-3" />
                                {tripMap.get(exp.tripId)!.name}
                              </span>
                            )}
                            {linkedTrailer && (
                              <span className="inline-flex items-center gap-1 font-medium text-[#555B55] dark:text-[#9FA6A0] shrink-0">
                                <Caravan className="w-3 h-3 text-[#87968D]" />
                                {linkedTrailer.name}
                              </span>
                            )}
                            {exp.latitude !== undefined && exp.longitude !== undefined && (
                              <span
                                className="inline-flex items-center gap-0.5 tabular-nums shrink-0"
                                title={`GPS: ${formatCoordinates(exp.latitude, exp.longitude)}`}
                              >
                                <MapPin className="w-3 h-3 text-[#87968D]" />
                                {resolveCoordinatesOffline(exp.latitude, exp.longitude)?.label || (
                                  <span className="font-mono">
                                    {exp.latitude.toFixed(3)}, {exp.longitude.toFixed(3)}
                                  </span>
                                )}
                              </span>
                            )}
                            {exp.notes && <span className="truncate max-w-[220px]">{exp.notes}</span>}
                          </div>
                        )}
                        {flags.length > 0 && (
                          <p className="text-[10px] text-[#C96F43] mt-0.5">
                            {flags.map((f) => f.detail).join(' · ')}
                          </p>
                        )}
                        {exp.type === 'maintenance' &&
                          (exp.nextDueOdometer ||
                            exp.nextDueDate ||
                            exp.warrantyExpires ||
                            (exp.maintenancePlanIds && exp.maintenancePlanIds.length > 0)) && (
                            <div className="flex flex-wrap items-center gap-1.5 mt-1 font-mono tabular-nums text-[10px]">
                              {(exp.maintenancePlanIds || []).map((pid) => {
                                const plan = planMap.get(pid);
                                if (!plan) return null;
                                return (
                                  <span
                                    key={pid}
                                    className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-[#87968D]/15 text-[#4E5E55] dark:text-[#B5C4BB] border border-[#87968D]/30 font-sans"
                                  >
                                    <Tag className="w-2.5 h-2.5 shrink-0" />
                                    {plan.title}
                                  </span>
                                );
                              })}
                              {exp.nextDueOdometer && (
                                <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-[#C96F43]/12 text-[#C96F43] border border-[#C96F43]/25">
                                  <Gauge className="w-2.5 h-2.5 shrink-0" />
                                  Due at {formatNumber(exp.nextDueOdometer)} km
                                </span>
                              )}
                              {exp.nextDueDate && (
                                <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-[#C96F43]/12 text-[#C96F43] border border-[#C96F43]/25">
                                  <CalendarClock className="w-2.5 h-2.5 shrink-0" />
                                  Due {exp.nextDueDate}
                                </span>
                              )}
                              {exp.warrantyExpires && (
                                <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-[#87968D]/15 text-[#4E5E55] dark:text-[#B5C4BB] border border-[#87968D]/30">
                                  <ShieldCheck className="w-2.5 h-2.5 shrink-0" />
                                  Warranty until {exp.warrantyExpires}
                                </span>
                              )}
                            </div>
                          )}
                      </td>
                      <td className="py-3 px-4 text-right font-mono text-xs tabular-nums whitespace-nowrap text-[#555B55] dark:text-[#9FA6A0]">
                        {exp.odometer > 0 ? `${formatNumber(exp.odometer)} km` : '—'}
                      </td>
                      <td className="py-3 px-4 text-right font-mono font-semibold text-sm tabular-nums whitespace-nowrap text-[#1A1D1A] dark:text-[#F2EFE9]">
                        <div>{formatCurrency(exp.totalCost, 'CAD')}</div>
                        {exp.currency === 'USD' && typeof exp.originalTotalCost === 'number' && (
                          <div className="text-[10px] font-normal text-[#555B55] dark:text-[#9FA6A0]">
                            US${exp.originalTotalCost.toFixed(2)}
                          </div>
                        )}
                      </td>
                      <td className="py-3 px-4 text-xs text-[#555B55] dark:text-[#9FA6A0] whitespace-nowrap hidden xl:table-cell">
                        {exp.submittedBy}
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        {confirmDeleteId === exp.id ? (
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => void handleDelete(exp.id)}
                              className="px-2 py-1 rounded bg-[#C96F43] text-white text-xs font-medium"
                            >
                              Delete
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(null)}
                              className="px-2 py-1 rounded border border-[#D4CEC2] dark:border-[#343A35] text-xs"
                            >
                              Cancel
                            </button>
                          </div>
                        ) : (
                          <div className="inline-flex items-center gap-1">
                            {hasAttachment && (
                              <button
                                type="button"
                                onClick={() => setViewingReceiptExpense(exp)}
                                aria-label="View attached receipt"
                                title={`View ${Math.max(1, expAttachments.length)} attachment${
                                  expAttachments.length > 1 ? 's' : ''
                                }`}
                                className="inline-flex items-center gap-0.5 p-1.5 rounded-md text-[#C96F43] hover:bg-[#C96F43]/10 font-mono text-[11px]"
                              >
                                {exp.receiptMimeType?.includes('pdf') ? (
                                  <FileText className="w-4 h-4" />
                                ) : (
                                  <Paperclip className="w-4 h-4" />
                                )}
                                {expAttachments.length > 1 && <span>{expAttachments.length}</span>}
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => onEditExpense(exp)}
                              aria-label="Edit entry"
                              className="p-1.5 rounded-md text-[#555B55] dark:text-[#9FA6A0] hover:text-[#1A1D1A] dark:hover:text-[#F2EFE9] hover:bg-[#E3DED4] dark:hover:bg-[#1E211F]"
                            >
                              <Edit3 className="w-4 h-4" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(exp.id)}
                              aria-label="Delete entry"
                              className="p-1.5 rounded-md text-[#555B55] dark:text-[#9FA6A0] hover:text-[#C96F43] hover:bg-[#E3DED4] dark:hover:bg-[#1E211F]"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Mobile (1-col) & Portrait Tablet (2-col) Card Grid (< 1024px) */}
      <div className="lg:hidden grid grid-cols-1 md:grid-cols-2 gap-3">
        {filtered.length === 0 ? (
          <div className="md:col-span-2 rounded-xl bg-[#F7F5F0] dark:bg-[#242825] border border-[#D4CEC2] dark:border-[#343A35] p-8 text-center text-sm text-[#555B55] dark:text-[#9FA6A0]">
            No matching expense records found.
          </div>
        ) : (
          filtered.map((exp) => {
            const flags = reviewFlagsById.get(exp.id) || [];
            const expAttachments = getEntityAttachments('expense', exp.id);
            const hasAttachment =
              expAttachments.length > 0 || Boolean(exp.receiptKey || exp.hasLocalReceipt);
            const linkedTrailer = exp.trailerId ? trailerMap.get(exp.trailerId) : undefined;
            const effectivePpl =
              exp.type === 'fuel' && exp.pricePerLitre
                ? Math.max(0, exp.pricePerLitre - (exp.pumpDiscountPerLitre || 0))
                : undefined;

            return (
              <div
                key={exp.id}
                className={`rounded-xl bg-[#F7F5F0] dark:bg-[#242825] border p-4 space-y-2 ${
                  flags.length > 0
                    ? 'border-[#C96F43]/60'
                    : 'border-[#D4CEC2] dark:border-[#343A35]'
                }`}
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-[#1A1D1A] dark:text-[#F2EFE9] truncate">
                      {exp.brand && exp.vendor && exp.brand.toLowerCase() !== exp.vendor.toLowerCase()
                        ? `${exp.brand} — ${exp.vendor}`
                        : exp.vendor || exp.brand || exp.subCategory || CATEGORY_META[exp.type].label}
                    </p>
                    <p className="text-xs text-[#555B55] dark:text-[#9FA6A0] mt-0.5">
                      <span style={{ color: CATEGORY_META[exp.type].color }} className="font-medium">
                        {CATEGORY_META[exp.type].label}
                      </span>
                      {exp.towing ? ' · Towing' : ''}
                      {exp.isOffRoad ? ' · Off-Road' : ''}
                      {exp.missedFillUp ? ' · Missed' : ''}
                    </p>
                  </div>
                  <div className="text-right shrink-0">
                    <p className="text-base font-bold font-mono tabular-nums text-[#1A1D1A] dark:text-[#F2EFE9]">
                      {formatCurrency(exp.totalCost, 'CAD')}
                    </p>
                    {exp.currency === 'USD' && typeof exp.originalTotalCost === 'number' && (
                      <p className="text-[10px] font-mono text-[#555B55] dark:text-[#9FA6A0]">
                        US${exp.originalTotalCost.toFixed(2)}
                      </p>
                    )}
                  </div>
                </div>

                {flags.length > 0 && (
                  <div className="flex items-start gap-1.5 rounded-lg bg-[#C96F43]/10 border border-[#C96F43]/30 px-2.5 py-1.5 text-[11px] text-[#C96F43]">
                    <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                    <span>{flags.map((f) => f.detail).join(' · ')}</span>
                  </div>
                )}

                <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs font-mono tabular-nums text-[#555B55] dark:text-[#9FA6A0]">
                  <span>
                    {exp.date}
                    {exp.time ? ` ${exp.time}` : ''}
                  </span>
                  {exp.odometer > 0 && (
                    <>
                      <span>·</span>
                      <span>{formatNumber(exp.odometer)} km</span>
                    </>
                  )}
                  {exp.type === 'fuel' && exp.litres && (
                    <>
                      <span>·</span>
                      <span>
                        {exp.litres.toFixed(1)}L
                        {exp.originalVolumeUnit === 'gal' && exp.originalVolume
                          ? ` (${exp.originalVolume.toFixed(2)}g)`
                          : ''}
                        {effectivePpl !== undefined ? ` @ ${formatPricePerLitre(effectivePpl)}` : ''}
                        {exp.isFullTank === false ? ' (Partial)' : ''}
                      </span>
                    </>
                  )}
                  {exp.latitude !== undefined && exp.longitude !== undefined && (
                    <>
                      <span>·</span>
                      <span
                        className="inline-flex items-center gap-0.5"
                        title={`GPS: ${formatCoordinates(exp.latitude, exp.longitude)}`}
                      >
                        <MapPin className="w-3 h-3 text-[#87968D]" />
                        {resolveCoordinatesOffline(exp.latitude, exp.longitude)?.label ||
                          `${exp.latitude.toFixed(3)}, ${exp.longitude.toFixed(3)}`}
                      </span>
                    </>
                  )}
                  <span>·</span>
                  <span className="font-sans">{exp.submittedBy}</span>
                </div>

                <div className="flex flex-wrap items-center gap-3">
                  {exp.tripId && tripMap.get(exp.tripId) && (
                    <p className="inline-flex items-center gap-1 text-xs font-medium text-[#C96F43]">
                      <Route className="w-3.5 h-3.5 shrink-0" />
                      <span>{tripMap.get(exp.tripId)!.name}</span>
                    </p>
                  )}
                  {linkedTrailer && (
                    <p className="inline-flex items-center gap-1 text-xs font-medium text-[#555B55] dark:text-[#9FA6A0]">
                      <Caravan className="w-3.5 h-3.5 text-[#87968D] shrink-0" />
                      <span>{linkedTrailer.name}</span>
                    </p>
                  )}
                </div>

                {exp.notes && (
                  <p className="text-xs text-[#555B55] dark:text-[#9FA6A0]">{exp.notes}</p>
                )}

                {exp.type === 'maintenance' &&
                  (exp.nextDueOdometer ||
                    exp.nextDueDate ||
                    exp.warrantyExpires ||
                    (exp.maintenancePlanIds && exp.maintenancePlanIds.length > 0)) && (
                    <div className="flex flex-wrap items-center gap-1.5 font-mono tabular-nums text-[11px]">
                      {(exp.maintenancePlanIds || []).map((pid) => {
                        const plan = planMap.get(pid);
                        if (!plan) return null;
                        return (
                          <span
                            key={pid}
                            className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[#87968D]/15 text-[#4E5E55] dark:text-[#B5C4BB] border border-[#87968D]/30 font-sans"
                          >
                            <Tag className="w-3 h-3 shrink-0" />
                            {plan.title}
                          </span>
                        );
                      })}
                      {exp.nextDueOdometer && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[#C96F43]/12 text-[#C96F43] border border-[#C96F43]/25">
                          <Gauge className="w-3 h-3 shrink-0" />
                          Due at {formatNumber(exp.nextDueOdometer)} km
                        </span>
                      )}
                      {exp.nextDueDate && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[#C96F43]/12 text-[#C96F43] border border-[#C96F43]/25">
                          <CalendarClock className="w-3 h-3 shrink-0" />
                          Due {exp.nextDueDate}
                        </span>
                      )}
                      {exp.warrantyExpires && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[#87968D]/15 text-[#4E5E55] dark:text-[#B5C4BB] border border-[#87968D]/30">
                          <ShieldCheck className="w-3 h-3 shrink-0" />
                          Warranty until {exp.warrantyExpires}
                        </span>
                      )}
                    </div>
                  )}

                <div className="flex items-center justify-between gap-2 pt-2 border-t border-[#D4CEC2]/60 dark:border-[#343A35]/60">
                  <div className="flex items-center gap-2">
                    {hasAttachment && (
                      <button
                        type="button"
                        onClick={() => setViewingReceiptExpense(exp)}
                        className="min-h-[40px] px-3 inline-flex items-center gap-1.5 rounded-lg bg-[#C96F43]/10 text-xs font-semibold text-[#C96F43] hover:bg-[#C96F43]/15"
                      >
                        {exp.receiptMimeType?.includes('pdf') ? (
                          <FileText className="w-3.5 h-3.5" />
                        ) : (
                          <Paperclip className="w-3.5 h-3.5" />
                        )}
                        {expAttachments.length > 1
                          ? `Files (${expAttachments.length})`
                          : 'Receipt'}
                      </button>
                    )}
                    {exp.syncStatus === 'pending' && (
                      <span className="inline-flex items-center gap-1 text-[11px] font-medium text-[#C96F43]">
                        <Clock className="w-3 h-3" />
                        Pending
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => onEditExpense(exp)}
                      className="min-h-[40px] px-3 inline-flex items-center gap-1.5 rounded-lg text-xs font-medium text-[#1A1D1A] dark:text-[#F2EFE9] hover:bg-[#E3DED4] dark:hover:bg-[#1E211F]"
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                      Edit
                    </button>
                    {confirmDeleteId === exp.id ? (
                      <>
                        <button
                          type="button"
                          onClick={() => void handleDelete(exp.id)}
                          className="min-h-[40px] px-3 rounded-lg bg-[#C96F43] text-white text-xs font-medium"
                        >
                          Confirm Delete
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(null)}
                          className="min-h-[40px] px-3 rounded-lg border border-[#D4CEC2] dark:border-[#343A35] text-xs"
                        >
                          Cancel
                        </button>
                      </>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(exp.id)}
                        className="min-h-[40px] px-3 inline-flex items-center gap-1.5 rounded-lg text-xs font-medium text-[#C96F43] hover:bg-[#C96F43]/10"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        Delete
                      </button>
                    )}
                  </div>
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* Archived Receipt / Multi-Attachment Viewer Modal */}
      {viewingReceiptExpense && (
        <ReceiptViewerModal
          entityType="expense"
          entityId={viewingReceiptExpense.id}
          expense={viewingReceiptExpense}
          onClose={() => setViewingReceiptExpense(null)}
          onDeleteAttachment={deleteAttachment}
        />
      )}
    </div>
  );
};
