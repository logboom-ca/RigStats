import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Caravan,
  Edit3,
  Minus,
  Package,
  Plus,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { useFleet } from '../context/FleetContext';
import { useRecords } from '../context/RecordsContext';
import {
  CURRENCY_CODES,
  PART_CATEGORIES,
  PART_CATEGORY_LABELS,
  type CurrencyCode,
  type PartInventoryDraft,
  type PartInventoryItem,
} from '../types';

type ShelfScopeFilter = 'all' | 'active_rig' | 'universal';

interface PartFormState {
  vehicleId: string;
  name: string;
  partNumber: string;
  category: string;
  quantityOnHand: string;
  unitCost: string;
  currency: CurrencyCode;
  vendor: string;
  notes: string;
}

const inputClass =
  'w-full rounded-lg border border-[#D4CEC2] dark:border-[#343A35] bg-[#FFFFFF] dark:bg-[#1E211F] px-3 text-sm text-[#1A1D1A] dark:text-[#F2EFE9] placeholder:text-[#555B55]/60 dark:placeholder:text-[#9FA6A0]/50 focus:outline-none focus:border-[#C96F43] focus:ring-2 focus:ring-[#C96F43]/20 transition-colors';

interface PartQuickPreset {
  name: string;
  category: string;
  notes?: string;
}

const TRAILER_PART_PRESETS: readonly PartQuickPreset[] = [
  { name: 'Wheel Bearing & Seal Kit', category: 'trailer', notes: 'Inner/outer bearings, races & grease seals' },
  { name: 'Electric Brake Shoes / Magnets', category: 'brakes', notes: 'Left/right backing plate or shoe kit' },
  { name: 'Roof / Lap Sealant (Dicor / Sikaflex)', category: 'trailer', notes: 'Self-leveling / non-sag exterior sealant' },
  { name: 'RV Antifreeze (-50°C)', category: 'fluids', notes: 'Non-toxic propylene glycol plumbing antifreeze' },
  { name: 'Water Heater Anode Rod', category: 'trailer', notes: 'Magnesium/aluminum sacrificial rod + Teflon tape' },
  { name: '12V Marker / LED Bulbs & Fuses', category: 'electrical', notes: 'Spare clearance lamps & ATC blade fuses' },
  { name: 'Sewer Caps / Seals', category: 'trailer', notes: 'Bayonet cap, gaskets & hose seals' },
  { name: 'Breakaway Pin / Lanyard', category: 'trailer', notes: 'Spare emergency breakaway switch pin/cable' },
  { name: 'Hitch Pins & Grease', category: 'hardware', notes: 'Locking pins, clips & marine axle grease' },
];

const TRAILER_PART_CATEGORY_ORDER = [
  'trailer',
  'brakes',
  'electrical',
  'hardware',
  'fluids',
  'other',
  'filters',
  'wipers_bulbs',
  'belts_hoses',
] as const;

function formatMoney(amount: number, currency: CurrencyCode = 'CAD'): string {
  const prefix = currency === 'USD' ? 'US$' : '$';
  return `${prefix}${amount.toLocaleString(undefined, {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

export const PartsShelfView: React.FC = () => {
  const { vehicles, motorizedVehicles, trailers, activeVehicle } = useFleet();
  const {
    partsInventory,
    addPartInventoryItem,
    editPartInventoryItem,
    removePartInventoryItem,
    adjustPartQuantity,
  } = useRecords();

  const [scope, setScope] = useState<ShelfScopeFilter>('all');
  const [categoryFilter, setCategoryFilter] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [showOutOfStockOnly, setShowOutOfStockOnly] = useState<boolean>(false);

  const [modalOpen, setModalOpen] = useState<boolean>(false);
  const [editingPart, setEditingPart] = useState<PartInventoryItem | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState<boolean>(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const [form, setForm] = useState<PartFormState>({
    vehicleId: '',
    name: '',
    partNumber: '',
    category: 'filters',
    quantityOnHand: '1',
    unitCost: '',
    currency: 'CAD',
    vendor: '',
    notes: '',
  });

  const vehicleMap = useMemo(() => {
    const map = new Map<string, (typeof vehicles)[number]>();
    for (const v of vehicles) map.set(v.id, v);
    return map;
  }, [vehicles]);

  const filteredParts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return partsInventory
      .filter((part) => {
        if (scope === 'active_rig' && activeVehicle) {
          if (part.vehicleId !== activeVehicle.id) return false;
        } else if (scope === 'universal') {
          if (part.vehicleId) return false;
        }
        if (categoryFilter !== 'all' && part.category !== categoryFilter) {
          return false;
        }
        if (showOutOfStockOnly && part.quantityOnHand > 0) {
          return false;
        }
        if (q) {
          const vehName = part.vehicleId ? vehicleMap.get(part.vehicleId)?.name || '' : 'universal';
          const haystack = `${part.name} ${part.partNumber} ${part.vendor} ${part.notes} ${vehName}`.toLowerCase();
          if (!haystack.includes(q)) return false;
        }
        return true;
      })
      .sort((a, b) => {
        // Keep in-stock parts above empty ones, then alphabetically
        const aOut = a.quantityOnHand <= 0 ? 1 : 0;
        const bOut = b.quantityOnHand <= 0 ? 1 : 0;
        if (aOut !== bOut) return aOut - bOut;
        return a.name.localeCompare(b.name);
      });
  }, [partsInventory, scope, activeVehicle, categoryFilter, showOutOfStockOnly, searchQuery, vehicleMap]);

  const summary = useMemo(() => {
    let totalUnits = 0;
    let inStockSkus = 0;
    let outOfStockSkus = 0;
    let cadValue = 0;
    let usdValue = 0;

    for (const part of partsInventory) {
      const qty = Math.max(0, part.quantityOnHand || 0);
      totalUnits += qty;
      if (qty > 0) {
        inStockSkus += 1;
        if (typeof part.unitCost === 'number' && Number.isFinite(part.unitCost) && part.unitCost > 0) {
          if (part.currency === 'USD') {
            usdValue += qty * part.unitCost;
          } else {
            cadValue += qty * part.unitCost;
          }
        }
      } else {
        outOfStockSkus += 1;
      }
    }

    return {
      totalSkus: partsInventory.length,
      inStockSkus,
      outOfStockSkus,
      totalUnits: Number(totalUnits.toFixed(1)),
      cadValue,
      usdValue,
    };
  }, [partsInventory]);

  const isTrailerActive = activeVehicle?.vehicleType === 'trailer';
  const formSelectedVehicle = form.vehicleId ? vehicleMap.get(form.vehicleId) || null : null;
  const isTrailerFormContext =
    formSelectedVehicle?.vehicleType === 'trailer' ||
    (!formSelectedVehicle && isTrailerActive);

  const orderedPartCategories = useMemo(() => {
    if (!isTrailerActive && !isTrailerFormContext) return PART_CATEGORIES;
    const rank = new Map<string, number>(
      TRAILER_PART_CATEGORY_ORDER.map((id, idx) => [id, idx])
    );
    return [...PART_CATEGORIES].sort(
      (a, b) => (rank.get(a.id) ?? 99) - (rank.get(b.id) ?? 99)
    );
  }, [isTrailerActive, isTrailerFormContext]);

  const openAddModal = (preset?: PartQuickPreset) => {
    setEditingPart(null);
    setFormError(null);
    const defaultVehId =
      preset && isTrailerActive && activeVehicle
        ? activeVehicle.id
        : scope === 'active_rig' && activeVehicle
        ? activeVehicle.id
        : '';
    const defaultCat = preset
      ? preset.category
      : categoryFilter !== 'all'
      ? categoryFilter
      : isTrailerActive
      ? 'trailer'
      : 'filters';
    setForm({
      vehicleId: defaultVehId,
      name: preset?.name || '',
      partNumber: '',
      category: defaultCat,
      quantityOnHand: '1',
      unitCost: '',
      currency: 'CAD',
      vendor: '',
      notes: preset?.notes || '',
    });
    setModalOpen(true);
  };

  const openEditModal = (part: PartInventoryItem) => {
    setEditingPart(part);
    setFormError(null);
    setForm({
      vehicleId: part.vehicleId || '',
      name: part.name,
      partNumber: part.partNumber || '',
      category: part.category || 'filters',
      quantityOnHand: String(part.quantityOnHand),
      unitCost: typeof part.unitCost === 'number' ? String(part.unitCost) : '',
      currency: part.currency === 'USD' ? 'USD' : 'CAD',
      vendor: part.vendor || '',
      notes: part.notes || '',
    });
    setModalOpen(true);
  };

  const handleSavePart = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    const trimmedName = form.name.trim();
    if (!trimmedName) {
      setFormError('Enter a part or supply name.');
      return;
    }
    const parsedQty = parseFloat(form.quantityOnHand);
    if (!Number.isFinite(parsedQty) || parsedQty < 0) {
      setFormError('Enter a valid quantity on hand (0 or higher).');
      return;
    }

    let parsedCost: number | undefined;
    if (form.unitCost.trim() !== '') {
      const n = parseFloat(form.unitCost);
      if (!Number.isFinite(n) || n < 0) {
        setFormError('Enter a valid unit cost (or leave blank).');
        return;
      }
      parsedCost = Number(n.toFixed(2));
    }

    const draft: PartInventoryDraft = {
      vehicleId: form.vehicleId.trim() || undefined,
      name: trimmedName,
      partNumber: form.partNumber.trim(),
      category: form.category || 'filters',
      quantityOnHand: Number(parsedQty.toFixed(2)),
      unitCost: parsedCost,
      currency: form.currency,
      vendor: form.vendor.trim(),
      notes: form.notes.trim(),
    };

    try {
      setSaving(true);
      if (editingPart) {
        await editPartInventoryItem(editingPart.id, draft);
      } else {
        await addPartInventoryItem(draft);
      }
      setModalOpen(false);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Could not save part.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* Page Header */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="font-display text-xl sm:text-2xl font-bold text-[#1A1D1A] dark:text-[#F2EFE9]">
            DIY Parts &amp; Supplies Shelf
          </h1>
          <p className="text-xs sm:text-sm text-[#555B55] dark:text-[#9FA6A0] mt-0.5">
            Track spare filters, fluids, wipers, anodes, and hardware on hand. Deduct directly when
            logging DIY maintenance without double-counting bulk purchase costs.
          </p>
        </div>
        <button
          type="button"
          onClick={() => openAddModal()}
          className="min-h-[42px] px-4 rounded-lg bg-[#C96F43] hover:bg-[#B05B32] text-white text-xs sm:text-sm font-semibold inline-flex items-center gap-1.5 transition-colors shrink-0"
        >
          <Plus className="w-4 h-4" />
          <span>Add Part / Supply</span>
        </button>
      </div>

      {/* Trailer Quick-Add Supplies Strip (when active rig is a trailer) */}
      {isTrailerActive && activeVehicle && (
        <div className="rounded-xl border border-dashed border-[#D4CEC2] dark:border-[#343A35] bg-[#F7F5F0] dark:bg-[#242825] p-3.5 space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#1A1D1A] dark:text-[#F2EFE9]">
              <Caravan className="w-3.5 h-3.5 text-[#C96F43]" />
              Trailer Quick-Add Supplies for {activeVehicle.name}
            </span>
            <span className="text-[11px] text-[#555B55] dark:text-[#9FA6A0]">
              Tap a preset to prefill your shelf
            </span>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {TRAILER_PART_PRESETS.map((preset) => (
              <button
                key={preset.name}
                type="button"
                onClick={() => openAddModal(preset)}
                className="min-h-[34px] px-2.5 py-1 rounded-md border border-[#D4CEC2] dark:border-[#343A35] bg-[#EBE7DF]/55 dark:bg-[#181A18]/60 hover:border-[#C96F43] text-xs font-medium text-[#1A1D1A] dark:text-[#F2EFE9] inline-flex items-center gap-1.5 transition-colors"
              >
                <Plus className="w-3 h-3 text-[#C96F43]" />
                <span>{preset.name}</span>
              </button>
            ))}
          </div>
        </div>
      )}

      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="rounded-xl border border-[#D4CEC2] dark:border-[#343A35] bg-[#F7F5F0] dark:bg-[#242825] p-3.5">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-[#555B55] dark:text-[#9FA6A0]">
            In-Stock SKUs
          </p>
          <p className="mt-1 font-mono text-xl font-bold tabular-nums text-[#1A1D1A] dark:text-[#F2EFE9]">
            {summary.inStockSkus}
            <span className="text-xs font-normal text-[#555B55] dark:text-[#9FA6A0]">
              {' '}
              / {summary.totalSkus}
            </span>
          </p>
        </div>

        <div className="rounded-xl border border-[#D4CEC2] dark:border-[#343A35] bg-[#F7F5F0] dark:bg-[#242825] p-3.5">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-[#555B55] dark:text-[#9FA6A0]">
            Units on Hand
          </p>
          <p className="mt-1 font-mono text-xl font-bold tabular-nums text-[#1A1D1A] dark:text-[#F2EFE9]">
            {summary.totalUnits}
          </p>
        </div>

        <div className="rounded-xl border border-[#D4CEC2] dark:border-[#343A35] bg-[#F7F5F0] dark:bg-[#242825] p-3.5">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-[#555B55] dark:text-[#9FA6A0]">
            Shelf Value
          </p>
          <p className="mt-1 font-mono text-xl font-bold tabular-nums text-[#1A1D1A] dark:text-[#F2EFE9]">
            {summary.cadValue > 0 || summary.usdValue === 0
              ? formatMoney(summary.cadValue, 'CAD')
              : formatMoney(summary.usdValue, 'USD')}
          </p>
          {summary.cadValue > 0 && summary.usdValue > 0 && (
            <p className="text-[11px] font-mono tabular-nums text-[#555B55] dark:text-[#9FA6A0]">
              + {formatMoney(summary.usdValue, 'USD')}
            </p>
          )}
        </div>

        <button
          type="button"
          onClick={() => setShowOutOfStockOnly((prev) => !prev)}
          className={`text-left rounded-xl border p-3.5 transition-colors ${
            showOutOfStockOnly
              ? 'border-[#C96F43] bg-[#C96F43]/10'
              : 'border-[#D4CEC2] dark:border-[#343A35] bg-[#F7F5F0] dark:bg-[#242825] hover:border-[#87968D]'
          }`}
        >
          <p className="text-[11px] font-semibold uppercase tracking-wider text-[#555B55] dark:text-[#9FA6A0]">
            Out of Stock
          </p>
          <p
            className={`mt-1 font-mono text-xl font-bold tabular-nums ${
              summary.outOfStockSkus > 0
                ? 'text-[#C96F43]'
                : 'text-[#1A1D1A] dark:text-[#F2EFE9]'
            }`}
          >
            {summary.outOfStockSkus}
          </p>
          {summary.outOfStockSkus > 0 && (
            <p className="text-[11px] text-[#555B55] dark:text-[#9FA6A0]">
              {showOutOfStockOnly ? 'Showing empty only' : 'Tap to filter'}
            </p>
          )}
        </button>
      </div>

      {/* Filter Bar */}
      <div className="rounded-xl border border-[#D4CEC2] dark:border-[#343A35] bg-[#F7F5F0] dark:bg-[#242825] p-3 flex flex-col lg:flex-row lg:items-center gap-2.5">
        {/* Scope Switch */}
        <div className="inline-flex rounded-lg bg-[#E3DED4] dark:bg-[#1E211F] p-1 shrink-0">
          {(
            [
              { id: 'all', label: 'All Stock' },
              ...(activeVehicle
                ? [{ id: 'active_rig' as const, label: activeVehicle.name }]
                : []),
              { id: 'universal', label: 'Universal' },
            ] as Array<{ id: ShelfScopeFilter; label: string }>
          ).map((opt) => (
            <button
              key={opt.id}
              type="button"
              onClick={() => setScope(opt.id)}
              className={`min-h-[36px] px-3 rounded-md text-xs font-medium transition-colors truncate max-w-[160px] ${
                scope === opt.id
                  ? 'bg-[#F7F5F0] dark:bg-[#242825] text-[#1A1D1A] dark:text-[#F2EFE9] shadow-xs font-semibold'
                  : 'text-[#555B55] dark:text-[#9FA6A0] hover:text-[#1A1D1A] dark:hover:text-[#F2EFE9]'
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>

        {/* Category Dropdown */}
        <select
          aria-label="Filter by part category"
          value={categoryFilter}
          onChange={(e) => setCategoryFilter(e.target.value)}
          className={`${inputClass} h-10 lg:w-56 shrink-0`}
        >
          <option value="all">All Categories</option>
          {orderedPartCategories.map((cat) => (
            <option key={cat.id} value={cat.id}>
              {cat.label}
            </option>
          ))}
        </select>

        {/* Search Input */}
        <div className="relative flex-1 min-w-0">
          <Search className="w-4 h-4 text-[#555B55] dark:text-[#9FA6A0] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search name, part #, vendor, or notes…"
            className={`${inputClass} h-10 pl-9 pr-8`}
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              aria-label="Clear search"
              className="absolute right-2 top-1/2 -translate-y-1/2 p-1 text-[#555B55] dark:text-[#9FA6A0] hover:text-[#C96F43]"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Parts Grid / List */}
      {filteredParts.length === 0 ? (
        <div className="rounded-xl border border-dashed border-[#D4CEC2] dark:border-[#343A35] bg-[#F7F5F0]/70 dark:bg-[#242825]/60 p-8 text-center space-y-3">
          <Package className="w-8 h-8 text-[#87968D] mx-auto" />
          <div className="space-y-1">
            <p className="text-sm font-semibold text-[#1A1D1A] dark:text-[#F2EFE9]">
              {partsInventory.length === 0
                ? 'Your DIY Parts Shelf is empty'
                : 'No parts match the current filter'}
            </p>
            <p className="text-xs text-[#555B55] dark:text-[#9FA6A0] max-w-md mx-auto">
              {partsInventory.length === 0
                ? 'Add spare oil filters, crush washers, synthetic oil jugs, trailer anode rods, or wiper blades so you can deduct them straight from maintenance entries.'
                : 'Try switching scope, clearing your search, or adding a new stocked part.'}
            </p>
          </div>
          {partsInventory.length === 0 && (
            <button
              type="button"
              onClick={() => openAddModal()}
              className="min-h-[40px] px-4 rounded-lg bg-[#C96F43] hover:bg-[#B05B32] text-white text-xs font-semibold inline-flex items-center gap-1.5"
            >
              <Plus className="w-4 h-4" />
              Add First Part
            </button>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {filteredParts.map((part) => {
            const assignedVeh = part.vehicleId ? vehicleMap.get(part.vehicleId) : null;
            const isOutOfStock = part.quantityOnHand <= 0;
            const isConfirmingDelete = confirmDeleteId === part.id;
            const lineTotal =
              typeof part.unitCost === 'number' && part.unitCost > 0 && part.quantityOnHand > 0
                ? part.unitCost * part.quantityOnHand
                : null;

            return (
              <div
                key={part.id}
                className={`rounded-xl border p-4 flex flex-col justify-between gap-3 transition-colors ${
                  isOutOfStock
                    ? 'border-[#C96F43]/40 bg-[#F7F5F0]/75 dark:bg-[#242825]/70'
                    : 'border-[#D4CEC2] dark:border-[#343A35] bg-[#F7F5F0] dark:bg-[#242825]'
                }`}
              >
                <div className="space-y-2">
                  {/* Top Row: Title & Qty Stepper */}
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <h2 className="text-sm font-semibold text-[#1A1D1A] dark:text-[#F2EFE9] leading-snug">
                        {part.name}
                      </h2>
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 mt-1 text-[11px] text-[#555B55] dark:text-[#9FA6A0]">
                        {part.partNumber && (
                          <span className="font-mono font-semibold text-[#1A1D1A] dark:text-[#F2EFE9]">
                            #{part.partNumber}
                          </span>
                        )}
                        <span>{PART_CATEGORY_LABELS[part.category] || part.category}</span>
                        {assignedVeh ? (
                          <span className="inline-flex items-center gap-1 text-[#1A1D1A] dark:text-[#F2EFE9] font-medium">
                            <span
                              className="w-2 h-2 rounded-full shrink-0"
                              style={{ backgroundColor: assignedVeh.color }}
                            />
                            {assignedVeh.vehicleType === 'trailer' && (
                              <Caravan className="w-3 h-3 text-[#87968D]" />
                            )}
                            {assignedVeh.name}
                          </span>
                        ) : (
                          <span>Universal</span>
                        )}
                      </div>
                    </div>

                    {/* Inline - / + Quantity Stepper */}
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        disabled={part.quantityOnHand <= 0}
                        aria-label={`Remove 1 ${part.name}`}
                        onClick={() => void adjustPartQuantity(part.id, -1)}
                        className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg border border-[#D4CEC2] dark:border-[#343A35] bg-[#EBE7DF] dark:bg-[#181A18] hover:border-[#C96F43] disabled:opacity-40 text-[#1A1D1A] dark:text-[#F2EFE9] transition-colors"
                      >
                        <Minus className="w-3.5 h-3.5" />
                      </button>
                      <div className="min-w-[44px] text-center px-1">
                        <span
                          className={`block font-mono text-base font-bold tabular-nums leading-none ${
                            isOutOfStock
                              ? 'text-[#C96F43]'
                              : 'text-[#1A1D1A] dark:text-[#F2EFE9]'
                          }`}
                        >
                          {part.quantityOnHand}
                        </span>
                        <span className="text-[10px] text-[#555B55] dark:text-[#9FA6A0]">
                          {isOutOfStock ? 'Empty' : 'On hand'}
                        </span>
                      </div>
                      <button
                        type="button"
                        aria-label={`Add 1 ${part.name}`}
                        onClick={() => void adjustPartQuantity(part.id, 1)}
                        className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg border border-[#D4CEC2] dark:border-[#343A35] bg-[#EBE7DF] dark:bg-[#181A18] hover:border-[#C96F43] text-[#1A1D1A] dark:text-[#F2EFE9] transition-colors"
                      >
                        <Plus className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>

                  {/* Vendor & Unit Cost Metadata */}
                  {(part.vendor || typeof part.unitCost === 'number') && (
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[#555B55] dark:text-[#9FA6A0]">
                      {part.vendor && <span>Vendor: {part.vendor}</span>}
                      {typeof part.unitCost === 'number' && part.unitCost > 0 && (
                        <span className="font-mono tabular-nums">
                          {formatMoney(part.unitCost, part.currency)} ea
                          {lineTotal !== null && part.quantityOnHand > 1
                            ? ` (${formatMoney(lineTotal, part.currency)} total)`
                            : ''}
                        </span>
                      )}
                    </div>
                  )}

                  {part.notes && (
                    <p className="text-xs text-[#555B55] dark:text-[#9FA6A0] leading-relaxed">
                      {part.notes}
                    </p>
                  )}
                </div>

                {/* Card Footer Actions */}
                <div className="flex items-center justify-between gap-2 pt-2.5 border-t border-[#D4CEC2]/70 dark:border-[#343A35]/70">
                  {isOutOfStock ? (
                    <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#C96F43]">
                      <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                      Restock needed
                    </span>
                  ) : (
                    <span className="text-[11px] text-[#555B55] dark:text-[#9FA6A0]">
                      Ready for DIY log deduction
                    </span>
                  )}

                  <div className="flex items-center gap-1.5">
                    {isConfirmingDelete ? (
                      <>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(null)}
                          className="min-h-[34px] px-2.5 rounded-md border border-[#D4CEC2] dark:border-[#343A35] text-xs font-medium text-[#555B55] dark:text-[#9FA6A0]"
                        >
                          Cancel
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setConfirmDeleteId(null);
                            void removePartInventoryItem(part.id);
                          }}
                          className="min-h-[34px] px-2.5 rounded-md bg-[#B5473A] hover:bg-[#99392E] text-white text-xs font-semibold"
                        >
                          Remove
                        </button>
                      </>
                    ) : (
                      <>
                        <button
                          type="button"
                          onClick={() => openEditModal(part)}
                          className="min-h-[34px] px-2.5 rounded-md border border-[#D4CEC2] dark:border-[#343A35] hover:border-[#87968D] text-xs font-medium text-[#1A1D1A] dark:text-[#F2EFE9] inline-flex items-center gap-1"
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                          Edit
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(part.id)}
                          aria-label={`Delete ${part.name}`}
                          className="min-h-[34px] min-w-[34px] flex items-center justify-center rounded-md border border-transparent hover:border-[#B5473A]/40 text-[#555B55] dark:text-[#9FA6A0] hover:text-[#B5473A]"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Add / Edit Part Modal */}
      {modalOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-label={editingPart ? 'Edit part on shelf' : 'Add part to shelf'}
        >
          <div className="w-full sm:max-w-lg rounded-t-2xl sm:rounded-2xl border border-[#D4CEC2] dark:border-[#343A35] bg-[#F7F5F0] dark:bg-[#242825] shadow-xl max-h-[90vh] overflow-y-auto">
            <div className="sticky top-0 z-10 flex items-center justify-between gap-2 px-5 py-4 border-b border-[#D4CEC2] dark:border-[#343A35] bg-[#F7F5F0] dark:bg-[#242825]">
              <h2 className="font-display text-base font-bold text-[#1A1D1A] dark:text-[#F2EFE9]">
                {editingPart ? 'Edit Stocked Part' : 'Add Part / Supply to Shelf'}
              </h2>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                aria-label="Close modal"
                className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg text-[#555B55] dark:text-[#9FA6A0] hover:bg-[#EBE7DF] dark:hover:bg-[#181A18]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={(e) => void handleSavePart(e)} className="p-5 space-y-4">
              <div>
                <label
                  htmlFor="part-name"
                  className="block text-xs font-medium text-[#555B55] dark:text-[#9FA6A0] mb-1"
                >
                  Part / Supply Name *
                </label>
                <input
                  id="part-name"
                  type="text"
                  required
                  maxLength={120}
                  placeholder={
                    isTrailerFormContext
                      ? 'e.g. Wheel Bearing & Seal Kit, Dicor Lap Sealant, Water Heater Anode Rod'
                      : 'e.g. OEM Oil Filter, 0W-20 Synthetic (5L), Wiper Blades'
                  }
                  value={form.name}
                  onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
                  className={`${inputClass} h-11`}
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label
                    htmlFor="part-number"
                    className="block text-xs font-medium text-[#555B55] dark:text-[#9FA6A0] mb-1"
                  >
                    Part Number / SKU
                  </label>
                  <input
                    id="part-number"
                    type="text"
                    maxLength={80}
                    placeholder={isTrailerFormContext ? 'e.g. L68149 / 501LSW' : 'e.g. 90915-YZZD3'}
                    value={form.partNumber}
                    onChange={(e) => setForm((f) => ({ ...f, partNumber: e.target.value }))}
                    className={`${inputClass} h-11 font-mono`}
                  />
                </div>

                <div>
                  <label
                    htmlFor="part-category"
                    className="block text-xs font-medium text-[#555B55] dark:text-[#9FA6A0] mb-1"
                  >
                    Category
                  </label>
                  <select
                    id="part-category"
                    value={form.category}
                    onChange={(e) => setForm((f) => ({ ...f, category: e.target.value }))}
                    className={`${inputClass} h-11`}
                  >
                    {orderedPartCategories.map((cat) => (
                      <option key={cat.id} value={cat.id}>
                        {cat.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label
                  htmlFor="part-vehicle"
                  className="block text-xs font-medium text-[#555B55] dark:text-[#9FA6A0] mb-1"
                >
                  Assigned Rig (Optional)
                </label>
                <select
                  id="part-vehicle"
                  value={form.vehicleId}
                  onChange={(e) => setForm((f) => ({ ...f, vehicleId: e.target.value }))}
                  className={`${inputClass} h-11`}
                >
                  <option value="">Universal (All Vehicles &amp; Trailers)</option>
                  {motorizedVehicles.length > 0 && (
                    <optgroup label="Vehicles">
                      {motorizedVehicles.map((v) => (
                        <option key={v.id} value={v.id}>
                          {v.name}
                        </option>
                      ))}
                    </optgroup>
                  )}
                  {trailers.length > 0 && (
                    <optgroup label="Trailers">
                      {trailers.map((t) => (
                        <option key={t.id} value={t.id}>
                          {t.name}
                        </option>
                      ))}
                    </optgroup>
                  )}
                </select>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label
                    htmlFor="part-qty"
                    className="block text-xs font-medium text-[#555B55] dark:text-[#9FA6A0] mb-1"
                  >
                    Quantity on Hand *
                  </label>
                  <input
                    id="part-qty"
                    type="number"
                    inputMode="decimal"
                    step="0.5"
                    min="0"
                    required
                    value={form.quantityOnHand}
                    onChange={(e) => setForm((f) => ({ ...f, quantityOnHand: e.target.value }))}
                    className={`${inputClass} h-11 font-mono tabular-nums`}
                  />
                </div>

                <div>
                  <label
                    htmlFor="part-cost"
                    className="block text-xs font-medium text-[#555B55] dark:text-[#9FA6A0] mb-1"
                  >
                    Unit Cost (Ref.)
                  </label>
                  <input
                    id="part-cost"
                    type="number"
                    inputMode="decimal"
                    step="0.01"
                    min="0"
                    placeholder="e.g. 14.50"
                    value={form.unitCost}
                    onChange={(e) => setForm((f) => ({ ...f, unitCost: e.target.value }))}
                    className={`${inputClass} h-11 font-mono tabular-nums`}
                  />
                </div>

                <div>
                  <label
                    htmlFor="part-currency"
                    className="block text-xs font-medium text-[#555B55] dark:text-[#9FA6A0] mb-1"
                  >
                    Currency
                  </label>
                  <select
                    id="part-currency"
                    value={form.currency}
                    onChange={(e) =>
                      setForm((f) => ({ ...f, currency: e.target.value as CurrencyCode }))
                    }
                    className={`${inputClass} h-11 font-mono`}
                  >
                    {CURRENCY_CODES.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label
                  htmlFor="part-vendor"
                  className="block text-xs font-medium text-[#555B55] dark:text-[#9FA6A0] mb-1"
                >
                  Vendor / Store (Optional)
                </label>
                <input
                  id="part-vendor"
                  type="text"
                  maxLength={100}
                  placeholder="e.g. RockAuto, Canadian Tire, Costco, Dealership"
                  value={form.vendor}
                  onChange={(e) => setForm((f) => ({ ...f, vendor: e.target.value }))}
                  className={`${inputClass} h-11`}
                />
              </div>

              <div>
                <label
                  htmlFor="part-notes"
                  className="block text-xs font-medium text-[#555B55] dark:text-[#9FA6A0] mb-1"
                >
                  Notes / Shelf Location (Optional)
                </label>
                <textarea
                  id="part-notes"
                  rows={2}
                  maxLength={500}
                  placeholder={
                    isTrailerFormContext
                      ? 'e.g. Stored in tongue box or trailer pass-through bin'
                      : 'e.g. Fits 15mm drain plug, stored in garage bin #2'
                  }
                  value={form.notes}
                  onChange={(e) => setForm((f) => ({ ...f, notes: e.target.value }))}
                  className={`${inputClass} py-2.5`}
                />
              </div>

              {formError && (
                <div
                  role="alert"
                  className="rounded-lg border border-[#C96F43] bg-[#C96F43]/10 px-3 py-2 text-xs font-medium text-[#C96F43]"
                >
                  {formError}
                </div>
              )}

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="min-h-[42px] px-4 rounded-lg border border-[#D4CEC2] dark:border-[#343A35] text-xs font-medium text-[#1A1D1A] dark:text-[#F2EFE9]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="min-h-[42px] px-5 rounded-lg bg-[#C96F43] hover:bg-[#B05B32] disabled:opacity-60 text-white text-xs font-semibold"
                >
                  {saving ? 'Saving…' : editingPart ? 'Save Changes' : 'Add to Shelf'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
