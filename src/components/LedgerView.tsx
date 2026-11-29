import React, { useMemo, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  CalendarClock,
  Clock,
  Download,
  Edit3,
  FileJson,
  FileText,
  Gauge,
  MapPin,
  Paperclip,
  Route,
  Search,
  ShieldCheck,
  Trash2,
  Truck,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { ReceiptViewerModal } from './ReceiptViewerModal';
import {
  exportExpensesToCsv,
  formatCurrency,
  formatNumber,
  triggerFileDownload,
} from '../utils/calculations';
import { formatCoordinates } from '../utils/telemetry';
import { findNearestKnownCity } from '../data/locationCatalog';
import { CATEGORY_META, type Expense, type ExpenseType } from '../types';

interface LedgerViewProps {
  onEditExpense: (expense: Expense) => void;
}

type SortKey = 'date' | 'odometer' | 'totalCost' | 'type';

export const LedgerView: React.FC<LedgerViewProps> = ({ onEditExpense }) => {
  const { expenses, vehicles, trips, tireSets, tireEvents, maintenancePlans, removeExpense } =
    useApp();

  const [search, setSearch] = useState('');
  const [vehicleFilter, setVehicleFilter] = useState<string>('all');
  const [typeFilter, setTypeFilter] = useState<ExpenseType | 'all'>('all');
  const [tripFilter, setTripFilter] = useState<string>('all');
  const [sortKey, setSortKey] = useState<SortKey>('date');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [viewingReceiptExpense, setViewingReceiptExpense] = useState<Expense | null>(null);

  const vehicleMap = useMemo(() => new Map(vehicles.map((v) => [v.id, v])), [vehicles]);
  const tripMap = useMemo(() => new Map(trips.map((t) => [t.id, t])), [trips]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return expenses
      .filter((e) => {
        if (vehicleFilter !== 'all' && e.vehicleId !== vehicleFilter) return false;
        if (typeFilter !== 'all' && e.type !== typeFilter) return false;
        if (tripFilter === 'unassigned' && e.tripId) return false;
        if (tripFilter !== 'all' && tripFilter !== 'unassigned' && e.tripId !== tripFilter) {
          return false;
        }
        if (!q) return true;
        const vName = vehicleMap.get(e.vehicleId)?.name.toLowerCase() || '';
        const tName = e.tripId ? tripMap.get(e.tripId)?.name.toLowerCase() || '' : '';
        return (
          vName.includes(q) ||
          tName.includes(q) ||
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
  }, [expenses, search, vehicleFilter, typeFilter, tripFilter, sortKey, sortDir, vehicleMap, tripMap]);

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
    const payload = JSON.stringify(
      {
        exportedAt: new Date().toISOString(),
        vehicles,
        trips,
        tireSets,
        tireEvents,
        maintenancePlans,
        expenses: filtered,
      },
      null,
      2
    );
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
            Expense Ledger
          </h1>
          <p className="text-xs sm:text-sm text-[#555B55] dark:text-[#9FA6A0] mt-0.5 font-mono tabular-nums">
            {filtered.length} of {expenses.length} entries · Total{' '}
            {formatCurrency(filtered.reduce((sum, e) => sum + e.totalCost, 0))}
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
      <div className="grid grid-cols-1 sm:grid-cols-3 lg:grid-cols-12 gap-3">
        <div className="sm:col-span-3 lg:col-span-5 relative">
          <Search className="w-4 h-4 text-[#555B55] dark:text-[#9FA6A0] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search vendor, brand, trip, notes, driver, or date…"
            className="w-full h-11 pl-10 pr-3.5 rounded-lg border border-[#D4CEC2] dark:border-[#343A35] bg-[#F7F5F0] dark:bg-[#242825] text-base sm:text-sm text-[#1A1D1A] dark:text-[#F2EFE9] placeholder:text-[#555B55]/60 dark:placeholder:text-[#9FA6A0]/50 focus:outline-none focus:border-[#C96F43]"
          />
        </div>

        <div className="lg:col-span-2">
          <select
            aria-label="Filter by vehicle"
            value={vehicleFilter}
            onChange={(e) => setVehicleFilter(e.target.value)}
            className="w-full h-11 px-3 rounded-lg border border-[#D4CEC2] dark:border-[#343A35] bg-[#F7F5F0] dark:bg-[#242825] text-sm text-[#1A1D1A] dark:text-[#F2EFE9]"
          >
            <option value="all">All Vehicles</option>
            {vehicles.map((v) => (
              <option key={v.id} value={v.id}>
                {v.name}
              </option>
            ))}
          </select>
        </div>

        <div className="lg:col-span-2">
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
            {trips.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </select>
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
                <th className="py-3 px-4">Vehicle</th>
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
                  <td colSpan={8} className="py-12 text-center text-sm text-[#555B55] dark:text-[#9FA6A0]">
                    No matching expense records found.
                  </td>
                </tr>
              ) : (
                filtered.map((exp) => {
                  const vehicle = vehicleMap.get(exp.vehicleId);
                  return (
                    <tr
                      key={exp.id}
                      className="hover:bg-[#EBE7DF]/55 dark:hover:bg-[#1E211F]/65 transition-colors"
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
                        <span className="inline-flex items-center gap-2 text-xs font-medium text-[#1A1D1A] dark:text-[#F2EFE9]">
                          <span
                            className="w-2 h-2 rounded-full shrink-0"
                            style={{ backgroundColor: vehicle?.color || '#87968D' }}
                          />
                          {vehicle?.name || 'Unknown'}
                        </span>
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
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="py-3 px-4 max-w-xs">
                        <div className="flex items-center gap-1.5 text-xs font-medium text-[#1A1D1A] dark:text-[#F2EFE9] truncate">
                          {exp.towing && (
                            <Truck
                              className="w-3.5 h-3.5 text-[#C96F43] shrink-0"
                              aria-label="Towing"
                            />
                          )}
                          <span className="truncate">
                            {exp.brand && exp.vendor && exp.brand.toLowerCase() !== exp.vendor.toLowerCase()
                              ? `${exp.brand} — ${exp.vendor}`
                              : exp.vendor || exp.brand || (exp.type === 'fuel' ? 'Fuel Station' : '—')}
                          </span>
                          {exp.type === 'fuel' && exp.litres && (
                            <span className="font-mono tabular-nums text-[#555B55] dark:text-[#9FA6A0] shrink-0">
                              · {exp.litres.toFixed(1)}L @ ${exp.pricePerLitre?.toFixed(3) ?? '—'}
                            </span>
                          )}
                          {exp.coverageMonths && exp.coverageMonths > 1 && (
                            <span className="font-mono text-[#555B55] dark:text-[#9FA6A0] shrink-0">
                              · {exp.coverageMonths} mo
                            </span>
                          )}
                        </div>
                        {(exp.notes ||
                          exp.tripId ||
                          (exp.latitude !== undefined && exp.longitude !== undefined)) && (
                          <div className="flex items-center gap-2 text-[11px] text-[#555B55] dark:text-[#9FA6A0] mt-0.5 truncate">
                            {exp.tripId && tripMap.get(exp.tripId) && (
                              <span className="inline-flex items-center gap-1 font-medium text-[#C96F43] shrink-0">
                                <Route className="w-3 h-3" />
                                {tripMap.get(exp.tripId)!.name}
                              </span>
                            )}
                            {exp.latitude !== undefined && exp.longitude !== undefined && (
                              <span
                                className="inline-flex items-center gap-0.5 tabular-nums shrink-0"
                                title={`GPS: ${formatCoordinates(exp.latitude, exp.longitude)}`}
                              >
                                <MapPin className="w-3 h-3 text-[#87968D]" />
                                {findNearestKnownCity(exp.latitude, exp.longitude)?.label || (
                                  <span className="font-mono">
                                    {exp.latitude.toFixed(3)}, {exp.longitude.toFixed(3)}
                                  </span>
                                )}
                              </span>
                            )}
                            {exp.notes && <span className="truncate">{exp.notes}</span>}
                          </div>
                        )}
                        {exp.type === 'maintenance' &&
                          (exp.nextDueOdometer || exp.nextDueDate || exp.warrantyExpires) && (
                            <div className="flex flex-wrap items-center gap-1.5 mt-1 font-mono tabular-nums text-[10px]">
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
                        {formatCurrency(exp.totalCost, exp.currency || 'CAD')}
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
                            {(exp.receiptKey || exp.hasLocalReceipt) && (
                              <button
                                type="button"
                                onClick={() => setViewingReceiptExpense(exp)}
                                aria-label="View attached receipt"
                                title={
                                  exp.receiptMimeType?.includes('pdf')
                                    ? 'View attached PDF receipt'
                                    : 'View attached receipt photo'
                                }
                                className="p-1.5 rounded-md text-[#C96F43] hover:bg-[#C96F43]/10"
                              >
                                {exp.receiptMimeType?.includes('pdf') ? (
                                  <FileText className="w-4 h-4" />
                                ) : (
                                  <Paperclip className="w-4 h-4" />
                                )}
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
            const vehicle = vehicleMap.get(exp.vehicleId);
            return (
              <div
                key={exp.id}
                className="rounded-xl bg-[#F7F5F0] dark:bg-[#242825] border border-[#D4CEC2] dark:border-[#343A35] p-4 space-y-2"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-[#1A1D1A] dark:text-[#F2EFE9] truncate">
                      {exp.brand && exp.vendor && exp.brand.toLowerCase() !== exp.vendor.toLowerCase()
                        ? `${exp.brand} — ${exp.vendor}`
                        : exp.vendor || exp.brand || exp.subCategory || CATEGORY_META[exp.type].label}
                    </p>
                    <p className="text-xs text-[#555B55] dark:text-[#9FA6A0] mt-0.5">
                      <span>{vehicle?.name || 'Vehicle'}</span>
                      <span aria-hidden="true"> · </span>
                      <span style={{ color: CATEGORY_META[exp.type].color }} className="font-medium">
                        {CATEGORY_META[exp.type].label}
                      </span>
                      {exp.towing ? ' · Towing' : ''}
                    </p>
                  </div>
                  <p className="text-base font-bold font-mono tabular-nums text-[#1A1D1A] dark:text-[#F2EFE9] shrink-0">
                    {formatCurrency(exp.totalCost, exp.currency || 'CAD')}
                  </p>
                </div>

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
                        {findNearestKnownCity(exp.latitude, exp.longitude)?.label ||
                          `${exp.latitude.toFixed(3)}, ${exp.longitude.toFixed(3)}`}
                      </span>
                    </>
                  )}
                  <span>·</span>
                  <span className="font-sans">{exp.submittedBy}</span>
                </div>

                {exp.tripId && tripMap.get(exp.tripId) && (
                  <p className="inline-flex items-center gap-1 text-xs font-medium text-[#C96F43]">
                    <Route className="w-3.5 h-3.5 shrink-0" />
                    <span>{tripMap.get(exp.tripId)!.name}</span>
                  </p>
                )}

                {exp.notes && (
                  <p className="text-xs text-[#555B55] dark:text-[#9FA6A0]">{exp.notes}</p>
                )}

                {exp.type === 'maintenance' &&
                  (exp.nextDueOdometer || exp.nextDueDate || exp.warrantyExpires) && (
                    <div className="flex flex-wrap items-center gap-1.5 font-mono tabular-nums text-[11px]">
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
                    {(exp.receiptKey || exp.hasLocalReceipt) && (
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
                        Receipt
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

      {/* Archived Receipt Photo / PDF Viewer Modal */}
      <ReceiptViewerModal
        expense={viewingReceiptExpense}
        onClose={() => setViewingReceiptExpense(null)}
      />
    </div>
  );
};
