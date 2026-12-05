import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertOctagon,
  AlertTriangle,
  CalendarClock,
  Caravan,
  Check,
  CheckCircle2,
  CircleDot,
  ClipboardCheck,
  Clock,
  Download,
  Droplets,
  Edit3,
  Gauge,
  ListChecks,
  Package,
  Pencil,
  Plus,
  Printer,
  RotateCcw,
  Search,
  ShieldCheck,
  SlidersHorizontal,
  Trash2,
  Wrench,
  X,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import {
  MANUFACTURER_MAINTENANCE_PRESETS,
  getToyotaDutyPair,
  isPresetRecommendedForVehicle,
  suggestPresetForVehicle,
} from '../data/maintenancePresets';
import {
  addMonthsToIsoDate,
  calculateKpis,
  calculateTireSetStats,
  calculateTrailerMileage,
  calculateVehicleMaintenancePlanStatuses,
  estimateVehicleKmPerDay,
  exportVehicleReportToCsv,
  formatCurrency,
  formatNumber,
  getLatestOdometer,
  triggerFileDownload,
} from '../utils/calculations';
import { IsoDateInput } from './IsoDateInput';
import { ViewLoadingSkeleton } from './ViewLoadingSkeleton';
import { calculateChecklistDueItems } from '../data/checklists';
import { countPopulatedSpecs } from '../data/vehicleSpecs';

const ChecklistsView = React.lazy(() =>
  import('./ChecklistsView').then((m) => ({ default: m.ChecklistsView }))
);
const IssuesView = React.lazy(() =>
  import('./IssuesView').then((m) => ({ default: m.IssuesView }))
);
const TiresView = React.lazy(() =>
  import('./TiresView').then((m) => ({ default: m.TiresView }))
);
const VehicleSpecsPanel = React.lazy(() =>
  import('./VehicleSpecsPanel').then((m) => ({ default: m.VehicleSpecsPanel }))
);
import {
  CURRENCY_CODES,
  MAINTENANCE_SUBCATEGORIES,
  MAINTENANCE_TRIGGER_MODES,
  TIRE_SEASON_META,
  TRAILER_TYPE_LABELS,
  isUnresolvedIssueStatus,
  resolveMaintenanceTriggerMode,
  type CurrencyCode,
  type DashboardFilters,
  type Expense,
  type ExpenseType,
  type MaintenancePlanItem,
  type MaintenancePlanItemStatus,
  type MaintenancePlanPreset,
  type MaintenanceTriggerMode,
  type TrailerType,
  type VehicleIssue,
  type VehicleReportTab,
} from '../types';

interface VehicleReportViewProps {
  initialVehicleId?: string | null;
  initialTab?: VehicleReportTab;
  navigationSeq?: number;
  onEditExpense?: (expense: Expense) => void;
  onQuickLogExpense?: (opts: {
    vehicleId: string;
    type: ExpenseType;
    subCategory: string;
  }) => void;
  onLogRepairForIssue?: (issue: VehicleIssue) => void;
}

type PlanStatusFilter = 'all' | 'attention' | 'ok';

interface PlanRowOverrideDraft {
  triggerMode: MaintenanceTriggerMode;
  intervalKm: string;
  intervalMonths: string;
  overrideNextDueOdometer: string;
  overrideNextDueDate: string;
  isEnabled: boolean;
}

const todayIso = () => new Date().toISOString().slice(0, 10);

export const VehicleReportView: React.FC<VehicleReportViewProps> = ({
  initialVehicleId,
  initialTab = 'overview',
  navigationSeq = 0,
  onEditExpense,
  onQuickLogExpense,
  onLogRepairForIssue,
}) => {
  const {
    vehicles,
    motorizedVehicles,
    trailers,
    activeVehicleId,
    expenses,
    trips,
    tireSets,
    tireEvents,
    maintenancePlans,
    vehicleIssues,
    checklistTemplates,
    checklistRuns,
    driverDisplayName,
    addExpense,
    editVehicle,
    addMaintenancePlanItem,
    editMaintenancePlanItem,
    removeMaintenancePlanItem,
    applyMaintenancePreset,
    dataLoading,
  } = useApp();

  const [activeSubTab, setActiveSubTab] = useState<VehicleReportTab>(initialTab);

  useEffect(() => {
    setActiveSubTab(initialTab);
  }, [initialTab, navigationSeq]);

  const effectiveVehicleId =
    (activeVehicleId && motorizedVehicles.some((v) => v.id === activeVehicleId)
      ? activeVehicleId
      : initialVehicleId && motorizedVehicles.some((v) => v.id === initialVehicleId)
      ? initialVehicleId
      : motorizedVehicles[0]?.id) || '';

  const selectedVehicle = useMemo(
    () =>
      motorizedVehicles.find((v) => v.id === effectiveVehicleId) ||
      motorizedVehicles[0] ||
      null,
    [motorizedVehicles, effectiveVehicleId]
  );

  const selectedVehicleOpenIssuesCount = useMemo(() => {
    if (!selectedVehicle) return 0;
    return vehicleIssues.filter(
      (i) => i.vehicleId === selectedVehicle.id && isUnresolvedIssueStatus(i.status)
    ).length;
  }, [vehicleIssues, selectedVehicle]);

  const selectedVehicleSpecsCount = useMemo(
    () => (selectedVehicle ? countPopulatedSpecs(selectedVehicle.specsJson) : 0),
    [selectedVehicle]
  );

  const selectedVehicleChecklistsDueCount = useMemo(() => {
    if (!selectedVehicle) return 0;
    return calculateChecklistDueItems(
      checklistTemplates,
      checklistRuns,
      [selectedVehicle],
      expenses,
      tireEvents
    ).filter(
      (item) =>
        Boolean(item.activeRun) || item.dueState === 'overdue' || item.dueState === 'due_soon'
    ).length;
  }, [selectedVehicle, checklistTemplates, checklistRuns, expenses, tireEvents]);

  // Bulk selection state for Maintenance Schedule table
  const [selectedPlanIds, setSelectedPlanIds] = useState<Set<string>>(new Set());
  const [confirmBulkDelete, setConfirmBulkDelete] = useState(false);
  const [runningBulkAction, setRunningBulkAction] = useState(false);
  const selectAllRef = useRef<HTMLInputElement | null>(null);
  const editSelectAllRef = useRef<HTMLInputElement | null>(null);

  const [statusFilter, setStatusFilter] = useState<PlanStatusFilter>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [showDisabled, setShowDisabled] = useState(false);

  // Modals & Inline Edit Plan Mode
  const [presetModalOpen, setPresetModalOpen] = useState(false);
  const [replaceOnPreset, setReplaceOnPreset] = useState(true);
  const [itemModalOpen, setItemModalOpen] = useState(false);
  const [editingItem, setEditingItem] = useState<MaintenancePlanItem | null>(null);
  const [logServiceTarget, setLogServiceTarget] = useState<MaintenancePlanItemStatus | null>(null);

  // Inline Plan Override Editor State
  const [editPlanMode, setEditPlanMode] = useState(false);
  const [planDrafts, setPlanDrafts] = useState<Record<string, PlanRowOverrideDraft>>({});
  const [savingBulkPlan, setSavingBulkPlan] = useState(false);
  const [bulkPlanError, setBulkPlanError] = useState('');

  // Purchase Info Quick Edit Modal State
  const [purchaseModalOpen, setPurchaseModalOpen] = useState(false);
  const [pDate, setPDate] = useState('');
  const [pPrice, setPPrice] = useState('');
  const [pCurrency, setPCurrency] = useState<CurrencyCode>('CAD');
  const [pOdo, setPOdo] = useState('');
  const [pOdoDate, setPOdoDate] = useState('');
  const [pDealer, setPDealer] = useState('');
  const [pVin, setPVin] = useState('');
  const [pPlate, setPPlate] = useState('');
  const [savingPurchase, setSavingPurchase] = useState(false);

  // Plan Item Form State
  const [itemTitle, setItemTitle] = useState('');
  const [itemSubCategory, setItemSubCategory] = useState<string>('Scheduled Service');
  const [itemTriggerMode, setItemTriggerMode] = useState<MaintenanceTriggerMode>('whichever_first');
  const [itemIntervalKm, setItemIntervalKm] = useState('');
  const [itemIntervalMonths, setItemIntervalMonths] = useState('');
  const [itemLastDoneOdo, setItemLastDoneOdo] = useState('');
  const [itemLastDoneDate, setItemLastDoneDate] = useState('');
  const [itemOverrideNextOdo, setItemOverrideNextOdo] = useState('');
  const [itemOverrideNextDate, setItemOverrideNextDate] = useState('');
  const [itemKeywords, setItemKeywords] = useState('');
  const [itemNotes, setItemNotes] = useState('');
  const [itemEnabled, setItemEnabled] = useState(true);
  const [itemError, setItemError] = useState('');
  const [savingItem, setSavingItem] = useState(false);

  // Quick Log Completed Service Form State
  const [svcDate, setSvcDate] = useState(todayIso());
  const [svcOdometer, setSvcOdometer] = useState('');
  const [svcCost, setSvcCost] = useState('');
  const [svcCurrency, setSvcCurrency] = useState<CurrencyCode>('CAD');
  const [svcVendor, setSvcVendor] = useState('');
  const [svcNotes, setSvcNotes] = useState('');
  const [svcNextDueOdo, setSvcNextDueOdo] = useState('');
  const [svcNextDueDate, setSvcNextDueDate] = useState('');
  const [svcWarrantyExpires, setSvcWarrantyExpires] = useState('');
  const [svcError, setSvcError] = useState('');
  const [savingSvc, setSavingSvc] = useState(false);

  const latestOdometer = useMemo(() => {
    if (!selectedVehicle) return 0;
    return getLatestOdometer(expenses, selectedVehicle.id, selectedVehicle.initialOdometer, tireEvents);
  }, [selectedVehicle, expenses, tireEvents]);

  const kmPerDay = useMemo(() => {
    if (!selectedVehicle) return null;
    return estimateVehicleKmPerDay(selectedVehicle, expenses, tireEvents);
  }, [selectedVehicle, expenses, tireEvents]);

  const vehiclePlanItems = useMemo(() => {
    if (!selectedVehicle) return [];
    return maintenancePlans.filter((p) => p.vehicleId === selectedVehicle.id);
  }, [maintenancePlans, selectedVehicle]);

  const planStatuses = useMemo(() => {
    if (!selectedVehicle) return [];
    return calculateVehicleMaintenancePlanStatuses(
      selectedVehicle,
      vehiclePlanItems,
      expenses,
      tireEvents
    );
  }, [selectedVehicle, vehiclePlanItems, expenses, tireEvents]);

  const enabledPlanStatuses = useMemo(
    () => planStatuses.filter((s) => s.item.isEnabled !== false),
    [planStatuses]
  );

  const filteredPlanStatuses = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return planStatuses.filter((s) => {
      if (!showDisabled && !s.item.isEnabled) return false;
      if (statusFilter === 'attention' && s.status === 'ok') return false;
      if (statusFilter === 'ok' && s.status !== 'ok') return false;
      if (q) {
        const hay = `${s.item.title} ${s.item.subCategory} ${s.item.notes} ${s.lastVendor || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [planStatuses, showDisabled, statusFilter, searchQuery]);

  const summaryCounts = useMemo(() => {
    let overdue = 0;
    let dueSoon = 0;
    let ok = 0;
    for (const s of enabledPlanStatuses) {
      if (s.status === 'overdue') overdue += 1;
      else if (s.status === 'due_soon') dueSoon += 1;
      else ok += 1;
    }
    return { overdue, dueSoon, ok, total: enabledPlanStatuses.length };
  }, [enabledPlanStatuses]);

  const nextOilChange = useMemo(() => {
    return (
      enabledPlanStatuses.find(
        (s) =>
          s.item.subCategory.toLowerCase() === 'oil change' ||
          s.item.title.toLowerCase().includes('oil')
      ) || null
    );
  }, [enabledPlanStatuses]);

  const vehicleTireSets = useMemo(() => {
    if (!selectedVehicle) return [];
    return tireSets.filter((t) => t.vehicleId === selectedVehicle.id);
  }, [tireSets, selectedVehicle]);

  const mountedTireSummary = useMemo(() => {
    const mounted = vehicleTireSets.find((t) => t.status === 'mounted') || null;
    if (!mounted) return null;
    return {
      set: mounted,
      stats: calculateTireSetStats(mounted, tireEvents, latestOdometer),
    };
  }, [vehicleTireSets, tireEvents, latestOdometer]);

  const trailerReportRows = useMemo(
    () =>
      trailers.map((tr) => ({
        trailer: tr,
        summary: calculateTrailerMileage(tr.id, trips, expenses, motorizedVehicles, tr),
      })),
    [trailers, trips, expenses, motorizedVehicles]
  );

  const nextTireRotationPlan = useMemo(() => {
    return (
      enabledPlanStatuses.find(
        (s) =>
          s.item.subCategory.toLowerCase() === 'tires' ||
          s.item.title.toLowerCase().includes('rotat')
      ) || null
    );
  }, [enabledPlanStatuses]);

  const vehicleAllExpenses = useMemo(() => {
    if (!selectedVehicle) return [];
    return expenses.filter((e) => e.vehicleId === selectedVehicle.id);
  }, [expenses, selectedVehicle]);

  const vehicleMaintenanceHistory = useMemo(
    () =>
      vehicleAllExpenses
        .filter((e) => e.type === 'maintenance')
        .sort((a, b) => b.date.localeCompare(a.date) || b.odometer - a.odometer),
    [vehicleAllExpenses]
  );

  const vehicleAccessories = useMemo(
    () =>
      vehicleAllExpenses
        .filter((e) => e.type === 'operating' && e.subCategory === 'Accessories/Upgrades')
        .sort((a, b) => b.date.localeCompare(a.date) || b.odometer - a.odometer),
    [vehicleAllExpenses]
  );

  const vehicleConsumables = useMemo(
    () =>
      vehicleMaintenanceHistory.filter(
        (e) => (e.subCategory || '').toLowerCase() === 'consumables'
      ),
    [vehicleMaintenanceHistory]
  );

  const accessoriesTotal = useMemo(
    () => vehicleAccessories.reduce((sum, e) => sum + e.totalCost, 0),
    [vehicleAccessories]
  );

  const consumablesTotal = useMemo(
    () => vehicleConsumables.reduce((sum, e) => sum + e.totalCost, 0),
    [vehicleConsumables]
  );

  // Exit inline edit mode & clear row selection when switching vehicles
  useEffect(() => {
    setEditPlanMode(false);
    setPlanDrafts({});
    setBulkPlanError('');
    setSelectedPlanIds(new Set());
    setConfirmBulkDelete(false);
  }, [effectiveVehicleId]);

  // Sync Select All checkbox indeterminate state (Standard Mode & Edit Plan Mode)
  const visiblePlanIds = useMemo(
    () => filteredPlanStatuses.map((ps) => ps.item.id),
    [filteredPlanStatuses]
  );
  const selectedVisibleCount = useMemo(
    () => visiblePlanIds.filter((id) => selectedPlanIds.has(id)).length,
    [visiblePlanIds, selectedPlanIds]
  );
  const allVisibleSelected =
    visiblePlanIds.length > 0 && selectedVisibleCount === visiblePlanIds.length;
  const someVisibleSelected =
    selectedVisibleCount > 0 && selectedVisibleCount < visiblePlanIds.length;

  const editEnabledVisibleCount = useMemo(
    () =>
      visiblePlanIds.filter((id) => {
        const d = planDrafts[id];
        return d ? d.isEnabled : true;
      }).length,
    [visiblePlanIds, planDrafts]
  );
  const allEditVisibleEnabled =
    visiblePlanIds.length > 0 && editEnabledVisibleCount === visiblePlanIds.length;
  const someEditVisibleEnabled =
    editEnabledVisibleCount > 0 && editEnabledVisibleCount < visiblePlanIds.length;

  useEffect(() => {
    if (selectAllRef.current) {
      selectAllRef.current.indeterminate = someVisibleSelected;
    }
  }, [someVisibleSelected]);

  useEffect(() => {
    if (editSelectAllRef.current) {
      editSelectAllRef.current.indeterminate = someEditVisibleEnabled;
    }
  }, [someEditVisibleEnabled]);

  const toggleSelectAllVisible = () => {
    if (allVisibleSelected) {
      setSelectedPlanIds((prev) => {
        const next = new Set(prev);
        for (const id of visiblePlanIds) next.delete(id);
        return next;
      });
    } else {
      setSelectedPlanIds((prev) => {
        const next = new Set(prev);
        for (const id of visiblePlanIds) next.add(id);
        return next;
      });
    }
    setConfirmBulkDelete(false);
  };

  const toggleSelectSinglePlan = (id: string) => {
    setSelectedPlanIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
    setConfirmBulkDelete(false);
  };

  const toggleEditSelectAllVisible = () => {
    const nextVal = !allEditVisibleEnabled;
    setPlanDrafts((prev) => {
      const copy = { ...prev };
      for (const id of visiblePlanIds) {
        if (copy[id]) {
          copy[id] = { ...copy[id], isEnabled: nextVal };
        }
      }
      return copy;
    });
  };

  const handleBulkToggleEnabled = async (enable: boolean) => {
    const ids = Array.from(selectedPlanIds);
    if (ids.length === 0) return;
    setRunningBulkAction(true);
    try {
      for (const id of ids) {
        await editMaintenancePlanItem(id, { isEnabled: enable });
      }
      setSelectedPlanIds(new Set());
      if (!enable) setShowDisabled(true);
    } finally {
      setRunningBulkAction(false);
    }
  };

  const handleBulkDeleteSelected = async () => {
    const ids = Array.from(selectedPlanIds);
    if (ids.length === 0) return;
    setRunningBulkAction(true);
    try {
      for (const id of ids) {
        await removeMaintenancePlanItem(id);
      }
      setSelectedPlanIds(new Set());
      setConfirmBulkDelete(false);
    } finally {
      setRunningBulkAction(false);
    }
  };

  const activeWarranties = useMemo(() => {
    const today = todayIso();
    return vehicleMaintenanceHistory
      .filter((e) => Boolean(e.warrantyExpires))
      .map((e) => {
        const expMs = Date.parse(`${e.warrantyExpires}T00:00:00Z`);
        const todayMs = Date.parse(`${today}T00:00:00Z`);
        const daysLeft =
          !Number.isNaN(expMs) && !Number.isNaN(todayMs)
            ? Math.round((expMs - todayMs) / 86_400_000)
            : null;
        return { expense: e, daysLeft };
      })
      .sort((a, b) => (a.daysLeft ?? 99999) - (b.daysLeft ?? 99999));
  }, [vehicleMaintenanceHistory]);

  const lifetimeKpis = useMemo(() => {
    if (!selectedVehicle) return null;
    const allTimeFilters: DashboardFilters = {
      vehicleScope: selectedVehicle.id,
      dateRange: 'all',
      specificYear: new Date().getFullYear(),
      categories: { fuel: true, maintenance: true, insurance: true, operating: true },
      amortizeCoverage: false,
    };
    return calculateKpis(vehicleAllExpenses, expenses, vehicles, allTimeFilters);
  }, [selectedVehicle, vehicleAllExpenses, expenses, vehicles]);

  const suggestedPreset = useMemo(
    () => suggestPresetForVehicle(selectedVehicle),
    [selectedVehicle]
  );

  const activePresetId = useMemo(() => {
    const presetIds = new Set(vehiclePlanItems.map((p) => p.presetId).filter(Boolean));
    if (presetIds.size === 1) {
      return Array.from(presetIds)[0] || null;
    }
    return null;
  }, [vehiclePlanItems]);

  const activePresetLabel = useMemo(() => {
    if (!activePresetId) return null;
    return MANUFACTURER_MAINTENANCE_PRESETS.find((p) => p.id === activePresetId)?.name || null;
  }, [activePresetId]);

  const toyotaDutyPair = useMemo(
    () => getToyotaDutyPair(selectedVehicle, activePresetId),
    [selectedVehicle, activePresetId]
  );

  // Helper to find matching manufacturer preset default for a plan item
  const findPresetDefaultForItem = (item: MaintenancePlanItem) => {
    if (!item.presetId) return null;
    const preset = MANUFACTURER_MAINTENANCE_PRESETS.find((p) => p.id === item.presetId);
    if (!preset) return null;
    return (
      preset.items.find(
        (tpl) => tpl.title.toLowerCase() === item.title.toLowerCase()
      ) || null
    );
  };

  // --- Purchase Info Modal Handlers ---
  const openPurchaseModal = () => {
    if (!selectedVehicle) return;
    setPDate(selectedVehicle.purchaseDate || '');
    setPPrice(
      typeof selectedVehicle.purchasePrice === 'number'
        ? String(selectedVehicle.purchasePrice)
        : ''
    );
    setPCurrency(selectedVehicle.purchaseCurrency || 'CAD');
    setPOdo(String(selectedVehicle.initialOdometer || 0));
    setPOdoDate(selectedVehicle.initialOdometerDate || '');
    setPDealer(selectedVehicle.purchaseDealer || '');
    setPVin(selectedVehicle.vin || '');
    setPPlate(selectedVehicle.licensePlate || '');
    setPurchaseModalOpen(true);
  };

  const handleSavePurchaseInfo = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedVehicle) return;
    const parsedPrice =
      pPrice.trim() !== '' && Number.isFinite(Number(pPrice))
        ? Math.max(0, Number(Number(pPrice).toFixed(2)))
        : undefined;
    const trimmedDate = pDate.trim() || undefined;
    const trimmedOdoDate = pOdoDate.trim() || trimmedDate || undefined;
    setSavingPurchase(true);
    try {
      await editVehicle(selectedVehicle.id, {
        purchaseDate: trimmedDate,
        purchasePrice: parsedPrice,
        purchaseCurrency: parsedPrice !== undefined ? pCurrency : undefined,
        initialOdometer: Math.max(0, parseInt(pOdo, 10) || 0),
        initialOdometerDate: trimmedOdoDate,
        purchaseDealer: pDealer.trim() || undefined,
        vin: pVin.trim().toUpperCase().replace(/[^A-Z0-9-]/g, '').slice(0, 24) || undefined,
        licensePlate: pPlate.trim().toUpperCase().slice(0, 20) || undefined,
      });
      setPurchaseModalOpen(false);
    } finally {
      setSavingPurchase(false);
    }
  };

  // --- Inline Maintenance Plan Editor Handlers ---
  const enterEditPlanMode = () => {
    const drafts: Record<string, PlanRowOverrideDraft> = {};
    for (const item of vehiclePlanItems) {
      drafts[item.id] = {
        triggerMode: resolveMaintenanceTriggerMode(item),
        intervalKm: item.intervalKm ? String(item.intervalKm) : '',
        intervalMonths: item.intervalMonths ? String(item.intervalMonths) : '',
        overrideNextDueOdometer: item.overrideNextDueOdometer
          ? String(item.overrideNextDueOdometer)
          : '',
        overrideNextDueDate: item.overrideNextDueDate || '',
        isEnabled: item.isEnabled !== false,
      };
    }
    setPlanDrafts(drafts);
    setBulkPlanError('');
    setShowDisabled(true);
    setEditPlanMode(true);
  };

  const updatePlanDraft = (itemId: string, patch: Partial<PlanRowOverrideDraft>) => {
    setPlanDrafts((prev) => ({
      ...prev,
      [itemId]: {
        ...(prev[itemId] || {
          triggerMode: 'whichever_first',
          intervalKm: '',
          intervalMonths: '',
          overrideNextDueOdometer: '',
          overrideNextDueDate: '',
          isEnabled: true,
        }),
        ...patch,
      },
    }));
  };

  const resetRowDraftToDefault = (item: MaintenancePlanItem) => {
    const presetDefault = findPresetDefaultForItem(item);
    updatePlanDraft(item.id, {
      triggerMode: presetDefault
        ? resolveMaintenanceTriggerMode(presetDefault)
        : resolveMaintenanceTriggerMode(item),
      intervalKm: presetDefault
        ? presetDefault.intervalKm
          ? String(presetDefault.intervalKm)
          : ''
        : item.intervalKm
        ? String(item.intervalKm)
        : '',
      intervalMonths: presetDefault
        ? presetDefault.intervalMonths
          ? String(presetDefault.intervalMonths)
          : ''
        : item.intervalMonths
        ? String(item.intervalMonths)
        : '',
      overrideNextDueOdometer: '',
      overrideNextDueDate: '',
      isEnabled: true,
    });
  };

  const handleSaveBulkPlanEdits = async () => {
    setBulkPlanError('');
    const updates: Array<{ id: string; patch: Partial<MaintenancePlanItem> }> = [];

    for (const item of vehiclePlanItems) {
      const draft = planDrafts[item.id];
      if (!draft) continue;

      const kmNum = draft.intervalKm.trim() ? Math.round(Number(draft.intervalKm)) : undefined;
      const moNum = draft.intervalMonths.trim()
        ? Math.round(Number(draft.intervalMonths))
        : undefined;
      const hasValidKm = kmNum !== undefined && Number.isFinite(kmNum) && kmNum >= 1;
      const hasValidMo = moNum !== undefined && Number.isFinite(moNum) && moNum >= 1;

      if (draft.triggerMode === 'distance_only' && !hasValidKm) {
        setBulkPlanError(
          `"${item.title}" uses Distance Only and needs an odometer interval (km).`
        );
        return;
      }
      if (draft.triggerMode === 'time_only' && !hasValidMo) {
        setBulkPlanError(
          `"${item.title}" uses Time Only and needs a time interval (months).`
        );
        return;
      }
      if (draft.triggerMode === 'whichever_first' && !hasValidKm && !hasValidMo) {
        setBulkPlanError(
          `"${item.title}" needs at least an odometer interval (km) or a time interval (months).`
        );
        return;
      }

      const ovOdoNum = draft.overrideNextDueOdometer.trim()
        ? Math.round(Number(draft.overrideNextDueOdometer))
        : undefined;
      if (ovOdoNum !== undefined && (!Number.isFinite(ovOdoNum) || ovOdoNum < 1)) {
        setBulkPlanError(`Override Next Due km for "${item.title}" must be a positive number.`);
        return;
      }

      const ovDateStr = draft.overrideNextDueDate.trim() || undefined;
      if (ovDateStr && !/^\d{4}-\d{2}-\d{2}$/.test(ovDateStr)) {
        setBulkPlanError(`Override Next Due Date for "${item.title}" must be YYYY-MM-DD.`);
        return;
      }

      const currentTriggerMode = resolveMaintenanceTriggerMode(item);
      const changed =
        currentTriggerMode !== draft.triggerMode ||
        (item.intervalKm ?? undefined) !== (hasValidKm ? kmNum : undefined) ||
        (item.intervalMonths ?? undefined) !== (hasValidMo ? moNum : undefined) ||
        (item.overrideNextDueOdometer ?? undefined) !== ovOdoNum ||
        (item.overrideNextDueDate ?? undefined) !== ovDateStr ||
        (item.isEnabled !== false) !== draft.isEnabled;

      if (changed) {
        updates.push({
          id: item.id,
          patch: {
            triggerMode: draft.triggerMode,
            intervalKm: hasValidKm ? kmNum : undefined,
            intervalMonths: hasValidMo ? moNum : undefined,
            overrideNextDueOdometer: ovOdoNum,
            overrideNextDueDate: ovDateStr,
            isEnabled: draft.isEnabled,
          },
        });
      }
    }

    if (updates.length === 0) {
      setEditPlanMode(false);
      return;
    }

    setSavingBulkPlan(true);
    try {
      for (const u of updates) {
        await editMaintenancePlanItem(u.id, u.patch);
      }
      setEditPlanMode(false);
    } finally {
      setSavingBulkPlan(false);
    }
  };

  // --- Handlers ---
  const openAddItemModal = () => {
    setEditingItem(null);
    setItemTitle('');
    setItemSubCategory('Scheduled Service');
    setItemTriggerMode('whichever_first');
    setItemIntervalKm('8000');
    setItemIntervalMonths('6');
    setItemLastDoneOdo('');
    setItemLastDoneDate('');
    setItemOverrideNextOdo('');
    setItemOverrideNextDate('');
    setItemKeywords('');
    setItemNotes('');
    setItemEnabled(true);
    setItemError('');
    setItemModalOpen(true);
  };

  const openEditItemModal = (item: MaintenancePlanItem) => {
    setEditingItem(item);
    setItemTitle(item.title);
    setItemSubCategory(item.subCategory || 'Scheduled Service');
    setItemTriggerMode(resolveMaintenanceTriggerMode(item));
    setItemIntervalKm(item.intervalKm ? String(item.intervalKm) : '');
    setItemIntervalMonths(item.intervalMonths ? String(item.intervalMonths) : '');
    setItemLastDoneOdo(
      typeof item.lastDoneOdometer === 'number' ? String(item.lastDoneOdometer) : ''
    );
    setItemLastDoneDate(item.lastDoneDate || '');
    setItemOverrideNextOdo(
      typeof item.overrideNextDueOdometer === 'number'
        ? String(item.overrideNextDueOdometer)
        : ''
    );
    setItemOverrideNextDate(item.overrideNextDueDate || '');
    setItemKeywords(item.matchKeywords || '');
    setItemNotes(item.notes || '');
    setItemEnabled(item.isEnabled !== false);
    setItemError('');
    setItemModalOpen(true);
  };

  const handleSavePlanItem = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedVehicle) return;
    setItemError('');

    const title = itemTitle.trim();
    if (!title) {
      setItemError('Enter a service name (e.g. Engine Oil & Filter).');
      return;
    }

    const kmNum = itemIntervalKm.trim() ? Math.round(Number(itemIntervalKm)) : undefined;
    const moNum = itemIntervalMonths.trim() ? Math.round(Number(itemIntervalMonths)) : undefined;
    const hasValidKm = kmNum !== undefined && Number.isFinite(kmNum) && kmNum >= 1;
    const hasValidMo = moNum !== undefined && Number.isFinite(moNum) && moNum >= 1;

    if (itemTriggerMode === 'distance_only' && !hasValidKm) {
      setItemError('Distance Only items require an odometer interval (km).');
      return;
    }
    if (itemTriggerMode === 'time_only' && !hasValidMo) {
      setItemError('Time Only items require a time interval (months).');
      return;
    }
    if (itemTriggerMode === 'whichever_first' && !hasValidKm && !hasValidMo) {
      setItemError('Provide at least an odometer interval (km) or a time interval (months).');
      return;
    }

    const lastOdoNum = itemLastDoneOdo.trim() ? Math.round(Number(itemLastDoneOdo)) : undefined;
    if (lastOdoNum !== undefined && (!Number.isFinite(lastOdoNum) || lastOdoNum < 0)) {
      setItemError('Last performed odometer must be 0 or greater.');
      return;
    }
    const lastDateStr = itemLastDoneDate.trim() || undefined;
    if (lastDateStr && !/^\d{4}-\d{2}-\d{2}$/.test(lastDateStr)) {
      setItemError('Last performed date must be in YYYY-MM-DD format.');
      return;
    }

    const overrideOdoNum = itemOverrideNextOdo.trim()
      ? Math.round(Number(itemOverrideNextOdo))
      : undefined;
    if (overrideOdoNum !== undefined && (!Number.isFinite(overrideOdoNum) || overrideOdoNum < 1)) {
      setItemError('Override next due odometer must be a positive whole number (km).');
      return;
    }
    const overrideDateStr = itemOverrideNextDate.trim() || undefined;
    if (overrideDateStr && !/^\d{4}-\d{2}-\d{2}$/.test(overrideDateStr)) {
      setItemError('Override next due date must be in YYYY-MM-DD format.');
      return;
    }

    setSavingItem(true);
    try {
      const payload = {
        vehicleId: selectedVehicle.id,
        presetId: editingItem?.presetId,
        title,
        subCategory: itemSubCategory,
        triggerMode: itemTriggerMode,
        intervalKm: hasValidKm ? kmNum : undefined,
        intervalMonths: hasValidMo ? moNum : undefined,
        lastDoneOdometer: lastOdoNum,
        lastDoneDate: lastDateStr,
        overrideNextDueOdometer: overrideOdoNum,
        overrideNextDueDate: overrideDateStr,
        matchKeywords: itemKeywords.trim(),
        notes: itemNotes.trim(),
        isEnabled: itemEnabled,
        sortOrder: editingItem ? editingItem.sortOrder : vehiclePlanItems.length,
      };
      if (editingItem) {
        await editMaintenancePlanItem(editingItem.id, payload);
      } else {
        await addMaintenancePlanItem(payload);
      }
      setItemModalOpen(false);
    } finally {
      setSavingItem(false);
    }
  };

  const openLogServiceModal = (ps: MaintenancePlanItemStatus) => {
    const today = todayIso();
    const odo = latestOdometer > 0 ? latestOdometer : selectedVehicle?.initialOdometer || 0;
    const computedNextOdo =
      ps.triggerMode !== 'time_only' &&
      ps.item.intervalKm &&
      ps.item.intervalKm >= 1 &&
      odo > 0
        ? String(odo + ps.item.intervalKm)
        : '';
    const computedNextDate =
      ps.triggerMode !== 'distance_only' &&
      ps.item.intervalMonths &&
      ps.item.intervalMonths >= 1
        ? addMonthsToIsoDate(today, ps.item.intervalMonths) || ''
        : '';

    setLogServiceTarget(ps);
    setSvcDate(today);
    setSvcOdometer(odo > 0 ? String(odo) : '');
    setSvcCost('');
    setSvcCurrency('CAD');
    setSvcVendor(ps.lastVendor || '');
    setSvcNotes(`${ps.item.title} completed per maintenance plan.`);
    setSvcNextDueOdo(computedNextOdo);
    setSvcNextDueDate(computedNextDate);
    setSvcWarrantyExpires('');
    setSvcError('');
  };

  const handleLogServiceOdoOrDateChange = (nextOdoStr: string, nextDateStr: string) => {
    if (!logServiceTarget) return;
    const odoVal = Number(nextOdoStr);
    if (
      logServiceTarget.triggerMode !== 'time_only' &&
      logServiceTarget.item.intervalKm &&
      Number.isFinite(odoVal) &&
      odoVal > 0
    ) {
      setSvcNextDueOdo(String(Math.round(odoVal + logServiceTarget.item.intervalKm)));
    }
    if (
      logServiceTarget.triggerMode !== 'distance_only' &&
      logServiceTarget.item.intervalMonths &&
      /^\d{4}-\d{2}-\d{2}$/.test(nextDateStr)
    ) {
      const nextDt = addMonthsToIsoDate(nextDateStr, logServiceTarget.item.intervalMonths);
      if (nextDt) setSvcNextDueDate(nextDt);
    }
  };

  const handleSaveCompletedService = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedVehicle || !logServiceTarget) return;
    setSvcError('');

    const odo = Math.round(Number(svcOdometer));
    const cost = Number(svcCost);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(svcDate)) {
      setSvcError('Enter a valid service date (YYYY-MM-DD).');
      return;
    }
    if (!Number.isFinite(odo) || odo < 0) {
      setSvcError('Enter a valid odometer reading.');
      return;
    }
    if (!Number.isFinite(cost) || cost < 0) {
      setSvcError('Enter a valid total cost (0 for DIY/warranty).');
      return;
    }

    const nextDueOdoNum = svcNextDueOdo.trim() ? Math.round(Number(svcNextDueOdo)) : undefined;
    const nextDueDateVal = svcNextDueDate.trim() || undefined;
    const warrantyVal = svcWarrantyExpires.trim() || undefined;

    setSavingSvc(true);
    try {
      await addExpense({
        vehicleId: selectedVehicle.id,
        date: svcDate,
        type: 'maintenance',
        subCategory: logServiceTarget.item.subCategory || 'Scheduled Service',
        odometer: odo,
        totalCost: Number(cost.toFixed(2)),
        currency: svcCurrency,
        vendor: svcVendor.trim() || 'Service Shop',
        notes: svcNotes.trim() || logServiceTarget.item.title,
        submittedBy: driverDisplayName,
        nextDueOdometer:
          nextDueOdoNum && Number.isFinite(nextDueOdoNum) && nextDueOdoNum >= 1
            ? nextDueOdoNum
            : undefined,
        nextDueDate: nextDueDateVal,
        warrantyExpires: warrantyVal,
      });

      // Also update manual baseline on the plan item and clear any one-time user overrides
      await editMaintenancePlanItem(logServiceTarget.item.id, {
        lastDoneOdometer: odo,
        lastDoneDate: svcDate,
        overrideNextDueOdometer: undefined,
        overrideNextDueDate: undefined,
      });

      setLogServiceTarget(null);
    } finally {
      setSavingSvc(false);
    }
  };

  const handleApplyPreset = async (
    preset: MaintenancePlanPreset,
    options?: { preserveCustomItems?: boolean; replaceExisting?: boolean }
  ) => {
    if (!selectedVehicle) return;
    await applyMaintenancePreset(selectedVehicle.id, preset, {
      replaceExisting: options?.replaceExisting ?? replaceOnPreset,
      preserveCustomItems: options?.preserveCustomItems ?? false,
    });
    setPresetModalOpen(false);
  };

  const handleExportReportCsv = () => {
    if (!selectedVehicle || !lifetimeKpis) return;
    const csv = exportVehicleReportToCsv(
      selectedVehicle,
      latestOdometer,
      lifetimeKpis,
      planStatuses,
      vehicleMaintenanceHistory,
      tireSets,
      tireEvents,
      vehicleAccessories
    );
    const slug = selectedVehicle.name.toLowerCase().replace(/[^a-z0-9]+/g, '-');
    triggerFileDownload(
      csv,
      `rigstats-vehicle-report-${slug}-${todayIso()}.csv`,
      'text/csv;charset=utf-8'
    );
  };

  const handlePrintReport = () => {
    window.print();
  };

  if (dataLoading) {
    return (
      <div className="space-y-5 animate-pulse">
        <div className="h-14 rounded-xl bg-[#E3DED4] dark:bg-[#242825]" />
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
          {Array.from({ length: 4 }).map((_, i) => (
            <div key={i} className="h-28 rounded-xl bg-[#E3DED4] dark:bg-[#242825]" />
          ))}
        </div>
        <div className="h-96 rounded-xl bg-[#E3DED4] dark:bg-[#242825]" />
      </div>
    );
  }

  if (!selectedVehicle) {
    return (
      <section className="rounded-xl bg-[#F7F5F0] dark:bg-[#242825] border border-[#D4CEC2] dark:border-[#343A35] p-8 text-center space-y-2">
        <ClipboardCheck className="w-8 h-8 text-[#87968D] mx-auto" />
        <h2 className="text-base font-semibold text-[#1A1D1A] dark:text-[#F2EFE9]">
          No Vehicles Configured
        </h2>
        <p className="text-xs text-[#555B55] dark:text-[#9FA6A0]">
          Add a vehicle in Settings & Garage to generate a vehicle report and manufacturer maintenance schedule.
        </p>
      </section>
    );
  }

  // Resolve next rotation readout (prefer live mounted tire set stats if available, else plan item)
  const rotationDisplay = (() => {
    if (mountedTireSummary && mountedTireSummary.stats.rotationDueInKm !== null) {
      const rem = mountedTireSummary.stats.rotationDueInKm;
      return {
        kmRemaining: rem,
        dueOdo: latestOdometer + rem,
        status:
          rem <= 0 ? ('overdue' as const) : rem <= 1000 ? ('due_soon' as const) : ('ok' as const),
        subtitle: mountedTireSummary.set.name,
      };
    }
    if (nextTireRotationPlan && nextTireRotationPlan.kmRemaining !== null) {
      return {
        kmRemaining: nextTireRotationPlan.kmRemaining,
        dueOdo: nextTireRotationPlan.nextDueOdometer,
        status: nextTireRotationPlan.status,
        subtitle: nextTireRotationPlan.item.title,
      };
    }
    return null;
  })();

  return (
    <div className="space-y-6 vehicle-report-root">
      {/* Top Vehicle Selector, Sub-Module Switcher & Report Actions Bar (Hidden on print) */}
      <section
        aria-label="Vehicle report selector and sub-modules"
        className="print:hidden rounded-xl bg-[#F7F5F0] dark:bg-[#242825] border border-[#D4CEC2] dark:border-[#343A35] p-3.5 sm:p-4 space-y-3"
      >
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <span
              className="w-3 h-3 rounded-full shrink-0"
              style={{ backgroundColor: selectedVehicle.color }}
            />
            <div className="min-w-0">
              <p className="text-sm font-bold text-[#1A1D1A] dark:text-[#F2EFE9] truncate">
                {selectedVehicle.name}
              </p>
              <p className="text-[11px] text-[#555B55] dark:text-[#9FA6A0] truncate">
                {selectedVehicle.year} {selectedVehicle.make} {selectedVehicle.model}
                {selectedVehicle.licensePlate ? ` · ${selectedVehicle.licensePlate}` : ''}
              </p>
            </div>
          </div>

          {activeSubTab === 'overview' && (
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setPresetModalOpen(true)}
                className="min-h-[38px] px-3.5 py-2 rounded-lg bg-[#C96F43] hover:bg-[#B05B32] text-white text-xs font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0"
              >
                <SlidersHorizontal className="w-3.5 h-3.5" />
                Manufacturer Plan
              </button>
              <button
                type="button"
                onClick={openAddItemModal}
                className="min-h-[38px] px-3.5 py-2 rounded-lg border border-[#D4CEC2] dark:border-[#343A35] bg-[#EBE7DF]/60 dark:bg-[#181A18] hover:border-[#87968D] text-xs font-semibold text-[#1A1D1A] dark:text-[#F2EFE9] inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0"
              >
                <Plus className="w-3.5 h-3.5 text-[#87968D]" />
                Add Interval
              </button>
              <button
                type="button"
                onClick={handleExportReportCsv}
                className="min-h-[38px] px-3 py-2 rounded-lg border border-[#D4CEC2] dark:border-[#343A35] hover:border-[#87968D] text-xs font-medium text-[#1A1D1A] dark:text-[#F2EFE9] inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0"
              >
                <Download className="w-3.5 h-3.5 text-[#87968D]" />
                Export CSV
              </button>
              <button
                type="button"
                onClick={handlePrintReport}
                className="min-h-[38px] px-3 py-2 rounded-lg border border-[#D4CEC2] dark:border-[#343A35] hover:border-[#87968D] text-xs font-medium text-[#1A1D1A] dark:text-[#F2EFE9] inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0"
              >
                <Printer className="w-3.5 h-3.5 text-[#87968D]" />
                Print / PDF
              </button>
            </div>
          )}
        </div>

        {/* Vehicle-Tied Sub-Module Tabs */}
        <div
          role="tablist"
          aria-label={`${selectedVehicle.name} report sections`}
          className="flex items-center gap-4 pt-2.5 border-t border-[#D4CEC2]/70 dark:border-[#343A35]/70 overflow-x-auto"
        >
          <button
            type="button"
            role="tab"
            aria-selected={activeSubTab === 'overview'}
            onClick={() => setActiveSubTab('overview')}
            className={`relative pb-2 text-xs sm:text-sm font-semibold inline-flex items-center gap-2 whitespace-nowrap shrink-0 transition-colors ${
              activeSubTab === 'overview'
                ? 'text-[#1A1D1A] dark:text-[#F2EFE9]'
                : 'text-[#555B55] dark:text-[#9FA6A0] hover:text-[#1A1D1A] dark:hover:text-[#F2EFE9]'
            }`}
          >
            <ClipboardCheck
              className={`w-4 h-4 shrink-0 ${
                activeSubTab === 'overview' ? 'text-[#C96F43]' : 'text-[#87968D]'
              }`}
            />
            <span>Report &amp; Maintenance Plan</span>
            {summaryCounts.overdue + summaryCounts.dueSoon > 0 && (
              <span className="text-[11px] font-mono tabular-nums text-[#C96F43]">
                ({summaryCounts.overdue + summaryCounts.dueSoon} due)
              </span>
            )}
            {activeSubTab === 'overview' && (
              <span className="absolute inset-x-0 bottom-0 h-0.5 rounded-full bg-[#C96F43]" />
            )}
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={activeSubTab === 'tires'}
            onClick={() => setActiveSubTab('tires')}
            className={`relative pb-2 text-xs sm:text-sm font-semibold inline-flex items-center gap-2 whitespace-nowrap shrink-0 transition-colors ${
              activeSubTab === 'tires'
                ? 'text-[#1A1D1A] dark:text-[#F2EFE9]'
                : 'text-[#555B55] dark:text-[#9FA6A0] hover:text-[#1A1D1A] dark:hover:text-[#F2EFE9]'
            }`}
          >
            <CircleDot
              className={`w-4 h-4 shrink-0 ${
                activeSubTab === 'tires' ? 'text-[#C96F43]' : 'text-[#87968D]'
              }`}
            />
            <span>Tires &amp; Seasonal Swaps</span>
            <span className="text-[11px] font-mono tabular-nums text-[#555B55] dark:text-[#9FA6A0]">
              ({vehicleTireSets.length} {vehicleTireSets.length === 1 ? 'set' : 'sets'})
            </span>
            {activeSubTab === 'tires' && (
              <span className="absolute inset-x-0 bottom-0 h-0.5 rounded-full bg-[#C96F43]" />
            )}
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={activeSubTab === 'issues'}
            onClick={() => setActiveSubTab('issues')}
            className={`relative pb-2 text-xs sm:text-sm font-semibold inline-flex items-center gap-2 whitespace-nowrap shrink-0 transition-colors ${
              activeSubTab === 'issues'
                ? 'text-[#1A1D1A] dark:text-[#F2EFE9]'
                : 'text-[#555B55] dark:text-[#9FA6A0] hover:text-[#1A1D1A] dark:hover:text-[#F2EFE9]'
            }`}
          >
            <AlertOctagon
              className={`w-4 h-4 shrink-0 ${
                activeSubTab === 'issues' ? 'text-[#C96F43]' : 'text-[#87968D]'
              }`}
            />
            <span>Issues &amp; Snags</span>
            {selectedVehicleOpenIssuesCount > 0 && (
              <span className="text-[11px] font-mono tabular-nums text-[#C96F43]">
                ({selectedVehicleOpenIssuesCount} open)
              </span>
            )}
            {activeSubTab === 'issues' && (
              <span className="absolute inset-x-0 bottom-0 h-0.5 rounded-full bg-[#C96F43]" />
            )}
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={activeSubTab === 'specs'}
            onClick={() => setActiveSubTab('specs')}
            className={`relative pb-2 text-xs sm:text-sm font-semibold inline-flex items-center gap-2 whitespace-nowrap shrink-0 transition-colors ${
              activeSubTab === 'specs'
                ? 'text-[#1A1D1A] dark:text-[#F2EFE9]'
                : 'text-[#555B55] dark:text-[#9FA6A0] hover:text-[#1A1D1A] dark:hover:text-[#F2EFE9]'
            }`}
          >
            <Wrench
              className={`w-4 h-4 shrink-0 ${
                activeSubTab === 'specs' ? 'text-[#C96F43]' : 'text-[#87968D]'
              }`}
            />
            <span>Specs &amp; Notes</span>
            {selectedVehicleSpecsCount > 0 && (
              <span className="text-[11px] font-mono tabular-nums text-[#555B55] dark:text-[#9FA6A0]">
                ({selectedVehicleSpecsCount})
              </span>
            )}
            {activeSubTab === 'specs' && (
              <span className="absolute inset-x-0 bottom-0 h-0.5 rounded-full bg-[#C96F43]" />
            )}
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={activeSubTab === 'checklists'}
            onClick={() => setActiveSubTab('checklists')}
            className={`relative pb-2 text-xs sm:text-sm font-semibold inline-flex items-center gap-2 whitespace-nowrap shrink-0 transition-colors ${
              activeSubTab === 'checklists'
                ? 'text-[#1A1D1A] dark:text-[#F2EFE9]'
                : 'text-[#555B55] dark:text-[#9FA6A0] hover:text-[#1A1D1A] dark:hover:text-[#F2EFE9]'
            }`}
          >
            <ListChecks
              className={`w-4 h-4 shrink-0 ${
                activeSubTab === 'checklists' ? 'text-[#C96F43]' : 'text-[#87968D]'
              }`}
            />
            <span>Checklists</span>
            {selectedVehicleChecklistsDueCount > 0 && (
              <span className="text-[11px] font-mono tabular-nums text-[#C96F43]">
                ({selectedVehicleChecklistsDueCount} due)
              </span>
            )}
            {activeSubTab === 'checklists' && (
              <span className="absolute inset-x-0 bottom-0 h-0.5 rounded-full bg-[#C96F43]" />
            )}
          </button>
        </div>
      </section>

      {activeSubTab === 'tires' ? (
        <React.Suspense fallback={<ViewLoadingSkeleton variant="section" />}>
          <TiresView vehicleId={selectedVehicle.id} embedded />
        </React.Suspense>
      ) : activeSubTab === 'issues' ? (
        <React.Suspense fallback={<ViewLoadingSkeleton variant="section" />}>
          <IssuesView
            embedded
            initialVehicleId={selectedVehicle.id}
            onLogRepairForIssue={onLogRepairForIssue}
            onViewExpense={onEditExpense}
          />
        </React.Suspense>
      ) : activeSubTab === 'specs' ? (
        <React.Suspense fallback={<ViewLoadingSkeleton variant="section" />}>
          <VehicleSpecsPanel vehicle={selectedVehicle} variant="embedded" />
        </React.Suspense>
      ) : activeSubTab === 'checklists' ? (
        <React.Suspense fallback={<ViewLoadingSkeleton variant="section" />}>
          <ChecklistsView
            embedded
            initialVehicleId={selectedVehicle.id}
            onOpenIssues={() => setActiveSubTab('issues')}
          />
        </React.Suspense>
      ) : (
        <>
          {/* Vehicle Health Report Header & Focal Next-Service KPIs */}
          <section
            aria-label="Vehicle report overview"
            className="rounded-xl bg-[#F7F5F0] dark:bg-[#242825] border border-[#D4CEC2] dark:border-[#343A35] p-4 sm:p-6 space-y-5"
          >
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3 pb-4 border-b border-[#D4CEC2]/80 dark:border-[#343A35]/80">
          <div className="space-y-1">
            <div className="flex items-center gap-2 text-xs text-[#555B55] dark:text-[#9FA6A0]">
              <span>Vehicle Health & Maintenance Report</span>
              <span aria-hidden="true">·</span>
              <span className="font-mono tabular-nums">Generated {todayIso()}</span>
              {activePresetLabel && (
                <>
                  <span aria-hidden="true">·</span>
                  <span>{activePresetLabel}</span>
                </>
              )}
            </div>
            <div className="flex items-center gap-2.5">
              <span
                className="w-3 h-3 rounded-full shrink-0"
                style={{ backgroundColor: selectedVehicle.color }}
              />
              <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-[#1A1D1A] dark:text-[#F2EFE9]">
                {selectedVehicle.name}
              </h1>
            </div>
            <p className="text-xs text-[#555B55] dark:text-[#9FA6A0]">
              {selectedVehicle.year} {selectedVehicle.make} {selectedVehicle.model}
              <span aria-hidden="true"> · </span>
              {selectedVehicle.fuelType} Fuel
              {kmPerDay !== null && (
                <>
                  <span aria-hidden="true"> · </span>
                  <span className="font-mono tabular-nums">
                    Avg pace {formatNumber(kmPerDay, 1)} km/day (~{formatNumber(Math.round(kmPerDay * 365))} km/yr)
                  </span>
                </>
              )}
            </p>
          </div>

          <div className="text-left sm:text-right">
            <span className="block text-xs text-[#555B55] dark:text-[#9FA6A0]">
              Current Odometer
            </span>
            <span className="font-mono tabular-nums text-2xl sm:text-3xl font-bold text-[#1A1D1A] dark:text-[#F2EFE9]">
              {formatNumber(latestOdometer)} <span className="text-sm font-normal text-[#555B55] dark:text-[#9FA6A0]">km</span>
            </span>
          </div>
        </div>

        {/* 4-Column Quantitative Next-Service & Operating Strip */}
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4 sm:gap-5">
          {/* 1. Distance to Next Oil Change */}
          <div className="space-y-1.5 sm:pr-4 xl:border-r border-[#D4CEC2]/70 dark:border-[#343A35]/70">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-medium text-[#555B55] dark:text-[#9FA6A0]">
                Distance to Next Oil Change
              </span>
              {nextOilChange && (
                <span
                  className={`text-xs font-semibold ${
                    nextOilChange.status === 'overdue'
                      ? 'text-[#B8432E] dark:text-[#F07E68]'
                      : nextOilChange.status === 'due_soon'
                      ? 'text-[#C96F43]'
                      : 'text-[#4E5E55] dark:text-[#B5C4BB]'
                  }`}
                >
                  {nextOilChange.status === 'overdue'
                    ? 'Overdue'
                    : nextOilChange.status === 'due_soon'
                    ? 'Due Soon'
                    : 'On Track'}
                </span>
              )}
            </div>
            {nextOilChange && nextOilChange.kmRemaining !== null ? (
              <>
                <p
                  className={`font-mono tabular-nums text-2xl font-bold ${
                    nextOilChange.status === 'overdue'
                      ? 'text-[#B8432E] dark:text-[#F07E68]'
                      : nextOilChange.status === 'due_soon'
                      ? 'text-[#C96F43]'
                      : 'text-[#1A1D1A] dark:text-[#F2EFE9]'
                  }`}
                >
                  {nextOilChange.kmRemaining <= 0
                    ? `${formatNumber(Math.abs(nextOilChange.kmRemaining))} km past`
                    : `${formatNumber(nextOilChange.kmRemaining)} km`}
                </p>
                <p className="text-xs font-mono tabular-nums text-[#555B55] dark:text-[#9FA6A0]">
                  Due at {formatNumber(nextOilChange.nextDueOdometer || 0)} km
                  {nextOilChange.nextDueDate
                    ? ` · ${nextOilChange.nextDueDate}`
                    : nextOilChange.estimatedDateByUsage
                    ? ` · Est. ${nextOilChange.estimatedDateByUsage}`
                    : ''}
                </p>
              </>
            ) : (
              <>
                <p className="font-mono tabular-nums text-2xl font-bold text-[#555B55] dark:text-[#9FA6A0]">
                  —
                </p>
                <p className="text-xs text-[#555B55] dark:text-[#9FA6A0]">
                  Apply a manufacturer plan to track oil intervals
                </p>
              </>
            )}
          </div>

          {/* 2. Next Tire Rotation */}
          <div className="space-y-1.5 sm:pr-4 xl:border-r border-[#D4CEC2]/70 dark:border-[#343A35]/70">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-medium text-[#555B55] dark:text-[#9FA6A0]">
                Next Tire Rotation
              </span>
              {rotationDisplay && (
                <span
                  className={`text-xs font-semibold ${
                    rotationDisplay.status === 'overdue'
                      ? 'text-[#B8432E] dark:text-[#F07E68]'
                      : rotationDisplay.status === 'due_soon'
                      ? 'text-[#C96F43]'
                      : 'text-[#4E5E55] dark:text-[#B5C4BB]'
                  }`}
                >
                  {rotationDisplay.status === 'overdue'
                    ? 'Overdue'
                    : rotationDisplay.status === 'due_soon'
                    ? 'Due Soon'
                    : 'On Track'}
                </span>
              )}
            </div>
            {rotationDisplay ? (
              <>
                <p
                  className={`font-mono tabular-nums text-2xl font-bold ${
                    rotationDisplay.status === 'overdue'
                      ? 'text-[#B8432E] dark:text-[#F07E68]'
                      : rotationDisplay.status === 'due_soon'
                      ? 'text-[#C96F43]'
                      : 'text-[#1A1D1A] dark:text-[#F2EFE9]'
                  }`}
                >
                  {rotationDisplay.kmRemaining <= 0
                    ? `${formatNumber(Math.abs(rotationDisplay.kmRemaining))} km past`
                    : `${formatNumber(rotationDisplay.kmRemaining)} km`}
                </p>
                <p className="text-xs text-[#555B55] dark:text-[#9FA6A0] truncate">
                  {rotationDisplay.dueOdo
                    ? `Due at ${formatNumber(rotationDisplay.dueOdo)} km · `
                    : ''}
                  {rotationDisplay.subtitle}
                </p>
              </>
            ) : (
              <>
                <p className="font-mono tabular-nums text-2xl font-bold text-[#555B55] dark:text-[#9FA6A0]">
                  —
                </p>
                <p className="text-xs text-[#555B55] dark:text-[#9FA6A0]">
                  Log a tire set or maintenance plan
                </p>
              </>
            )}
          </div>

          {/* 3. Schedule Compliance */}
          <div className="space-y-1.5 sm:pr-4 xl:border-r border-[#D4CEC2]/70 dark:border-[#343A35]/70">
            <span className="block text-xs font-medium text-[#555B55] dark:text-[#9FA6A0]">
              Manufacturer Schedule Status
            </span>
            <p className="font-mono tabular-nums text-2xl font-bold text-[#1A1D1A] dark:text-[#F2EFE9]">
              {summaryCounts.total > 0 ? `${summaryCounts.ok} / ${summaryCounts.total}` : '0'}
              <span className="text-xs font-sans font-normal text-[#555B55] dark:text-[#9FA6A0] ml-1.5">
                on track
              </span>
            </p>
            <p className="text-xs font-mono tabular-nums text-[#555B55] dark:text-[#9FA6A0]">
              <span className={summaryCounts.overdue > 0 ? 'text-[#B8432E] dark:text-[#F07E68] font-semibold' : ''}>
                {summaryCounts.overdue} overdue
              </span>
              <span aria-hidden="true"> · </span>
              <span className={summaryCounts.dueSoon > 0 ? 'text-[#C96F43] font-semibold' : ''}>
                {summaryCounts.dueSoon} due soon
              </span>
            </p>
          </div>

          {/* 4. Lifetime Operating & Maintenance Spend */}
          <div className="space-y-1.5">
            <span className="block text-xs font-medium text-[#555B55] dark:text-[#9FA6A0]">
              Lifetime Maintenance & Cost / km
            </span>
            <p className="font-mono tabular-nums text-2xl font-bold text-[#1A1D1A] dark:text-[#F2EFE9]">
              {lifetimeKpis ? formatCurrency(lifetimeKpis.maintenanceSpend) : '$0.00'}
            </p>
            <p className="text-xs font-mono tabular-nums text-[#555B55] dark:text-[#9FA6A0]">
              {lifetimeKpis?.totalCostPerKm !== null && lifetimeKpis?.totalCostPerKm !== undefined
                ? `$${lifetimeKpis.totalCostPerKm.toFixed(2)}/km total`
                : 'No distance span yet'}
              {lifetimeKpis?.avgLPer100Km !== null && lifetimeKpis?.avgLPer100Km !== undefined
                ? ` · ${lifetimeKpis.avgLPer100Km.toFixed(1)} L/100km`
                : ''}
            </p>
          </div>
        </div>

        {/* Acquisition & Ownership Profile Strip */}
        <div className="pt-4 border-t border-[#D4CEC2]/80 dark:border-[#343A35]/80 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-[#1A1D1A] dark:text-[#F2EFE9]">
              Purchase &amp; Ownership Profile
            </span>
            <button
              type="button"
              onClick={openPurchaseModal}
              className="print:hidden inline-flex items-center gap-1 text-xs font-semibold text-[#C96F43] hover:underline whitespace-nowrap"
            >
              <Pencil className="w-3 h-3" />
              {selectedVehicle.purchaseDate || typeof selectedVehicle.purchasePrice === 'number'
                ? 'Edit Purchase Info'
                : 'Add Purchase Info'}
            </button>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3 text-xs">
            <div>
              <span className="block text-[11px] text-[#555B55] dark:text-[#9FA6A0]">
                Purchase Date
              </span>
              <span className="font-mono tabular-nums font-semibold text-[#1A1D1A] dark:text-[#F2EFE9]">
                {selectedVehicle.purchaseDate || '—'}
              </span>
            </div>
            <div>
              <span className="block text-[11px] text-[#555B55] dark:text-[#9FA6A0]">
                Purchase Price
              </span>
              <span className="font-mono tabular-nums font-semibold text-[#1A1D1A] dark:text-[#F2EFE9]">
                {typeof selectedVehicle.purchasePrice === 'number'
                  ? formatCurrency(
                      selectedVehicle.purchasePrice,
                      selectedVehicle.purchaseCurrency || 'CAD'
                    )
                  : '—'}
              </span>
            </div>
            <div>
              <span className="block text-[11px] text-[#555B55] dark:text-[#9FA6A0]">
                Purchase Odometer
              </span>
              <span className="font-mono tabular-nums font-semibold text-[#1A1D1A] dark:text-[#F2EFE9]">
                {formatNumber(selectedVehicle.initialOdometer)} km
              </span>
              {latestOdometer > selectedVehicle.initialOdometer && (
                <span className="block font-mono tabular-nums text-[10px] text-[#555B55] dark:text-[#9FA6A0]">
                  +{formatNumber(latestOdometer - selectedVehicle.initialOdometer)} km owned
                </span>
              )}
            </div>
            <div>
              <span className="block text-[11px] text-[#555B55] dark:text-[#9FA6A0]">
                Accessories &amp; Upgrades
              </span>
              <span className="font-mono tabular-nums font-semibold text-[#1A1D1A] dark:text-[#F2EFE9]">
                {formatCurrency(accessoriesTotal)}
              </span>
              <span className="block text-[10px] text-[#555B55] dark:text-[#9FA6A0]">
                {vehicleAccessories.length} {vehicleAccessories.length === 1 ? 'item' : 'items'}
              </span>
            </div>
            <div>
              <span className="block text-[11px] text-[#555B55] dark:text-[#9FA6A0]">
                Dealer / Seller
              </span>
              <span className="font-medium text-[#1A1D1A] dark:text-[#F2EFE9] block truncate">
                {selectedVehicle.purchaseDealer || '—'}
              </span>
            </div>
            <div>
              <span className="block text-[11px] text-[#555B55] dark:text-[#9FA6A0]">
                Plate / VIN
              </span>
              <span className="font-mono tabular-nums font-semibold text-[#1A1D1A] dark:text-[#F2EFE9] block truncate">
                {selectedVehicle.licensePlate || '—'}
              </span>
              {selectedVehicle.vin && (
                <span className="block font-mono text-[10px] text-[#555B55] dark:text-[#9FA6A0] truncate">
                  {selectedVehicle.vin}
                </span>
              )}
            </div>
          </div>
        </div>
      </section>

      {/* Manufacturer Maintenance Plan Schedule Table */}
      <section
        aria-label="Manufacturer maintenance plan schedule"
        className="rounded-xl bg-[#F7F5F0] dark:bg-[#242825] border border-[#D4CEC2] dark:border-[#343A35] p-4 sm:p-5 space-y-4"
      >
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div className="space-y-1.5">
            <div>
              <h2 className="text-base font-semibold text-[#1A1D1A] dark:text-[#F2EFE9]">
                Manufacturer Recommended Maintenance Schedule
              </h2>
              <p className="text-xs text-[#555B55] dark:text-[#9FA6A0] mt-0.5">
                Automatically matched against your logged maintenance expenses & tire rotations
              </p>
            </div>

            {toyotaDutyPair && vehiclePlanItems.length > 0 && !editPlanMode && (
              <div className="print:hidden flex flex-wrap items-center gap-2 pt-0.5">
                <span className="text-[11px] font-semibold uppercase tracking-wide text-[#555B55] dark:text-[#9FA6A0]">
                  Toyota Service Duty:
                </span>
                <div
                  role="group"
                  aria-label="Toyota manufacturer schedule duty level"
                  className="inline-flex items-center gap-1 p-0.5 rounded-lg bg-[#E3DED4] dark:bg-[#1E211F]"
                >
                  <button
                    type="button"
                    onClick={() => {
                      if (activePresetId !== toyotaDutyPair.standard.id) {
                        void handleApplyPreset(toyotaDutyPair.standard, {
                          replaceExisting: true,
                          preserveCustomItems: true,
                        });
                      }
                    }}
                    className={`min-h-[30px] px-2.5 py-1 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                      activePresetId === toyotaDutyPair.standard.id
                        ? 'bg-[#F7F5F0] dark:bg-[#242825] text-[#1A1D1A] dark:text-[#F2EFE9] shadow-xs font-semibold'
                        : 'text-[#555B55] dark:text-[#9FA6A0] hover:text-[#1A1D1A] dark:hover:text-[#F2EFE9]'
                    }`}
                  >
                    {toyotaDutyPair.standardLabel}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      if (activePresetId !== toyotaDutyPair.severe.id) {
                        void handleApplyPreset(toyotaDutyPair.severe, {
                          replaceExisting: true,
                          preserveCustomItems: true,
                        });
                      }
                    }}
                    className={`min-h-[30px] px-2.5 py-1 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                      activePresetId === toyotaDutyPair.severe.id
                        ? 'bg-[#C96F43] text-white shadow-xs font-semibold'
                        : 'text-[#555B55] dark:text-[#9FA6A0] hover:text-[#1A1D1A] dark:hover:text-[#F2EFE9]'
                    }`}
                  >
                    {toyotaDutyPair.severeLabel}
                  </button>
                </div>
              </div>
            )}
          </div>

          {vehiclePlanItems.length > 0 && (
            <div className="print:hidden flex flex-wrap items-center gap-2">
              {!editPlanMode ? (
                <>
                  {/* Status Filter Segmented Buttons */}
                  <div className="inline-flex items-center gap-1 p-1 rounded-lg bg-[#E3DED4] dark:bg-[#1E211F]">
                    {(
                      [
                        { id: 'all', label: `All (${summaryCounts.total})` },
                        {
                          id: 'attention',
                          label: `Action Needed (${summaryCounts.overdue + summaryCounts.dueSoon})`,
                        },
                        { id: 'ok', label: `On Track (${summaryCounts.ok})` },
                      ] as { id: PlanStatusFilter; label: string }[]
                    ).map((tab) => (
                      <button
                        key={tab.id}
                        type="button"
                        onClick={() => setStatusFilter(tab.id)}
                        className={`min-h-[32px] px-2.5 py-1 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                          statusFilter === tab.id
                            ? 'bg-[#F7F5F0] dark:bg-[#242825] text-[#1A1D1A] dark:text-[#F2EFE9] shadow-xs font-semibold'
                            : 'text-[#555B55] dark:text-[#9FA6A0] hover:text-[#1A1D1A] dark:hover:text-[#F2EFE9]'
                        }`}
                      >
                        {tab.label}
                      </button>
                    ))}
                  </div>

                  {/* Quick Search */}
                  <div className="relative flex-1 sm:flex-initial min-w-[160px]">
                    <Search className="w-3.5 h-3.5 text-[#555B55] dark:text-[#9FA6A0] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="text"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      placeholder="Filter services..."
                      aria-label="Filter maintenance services"
                      className="w-full h-9 pl-8 pr-3 rounded-lg bg-[#EBE7DF]/70 dark:bg-[#181A18] border border-[#D4CEC2] dark:border-[#343A35] text-xs text-[#1A1D1A] dark:text-[#F2EFE9] placeholder:text-[#555B55]/70 dark:placeholder:text-[#9FA6A0]/70 focus:outline-none focus:border-[#C96F43]"
                    />
                  </div>

                  {planStatuses.some((s) => !s.item.isEnabled) && (
                    <label className="inline-flex items-center gap-1.5 text-xs text-[#555B55] dark:text-[#9FA6A0] cursor-pointer whitespace-nowrap">
                      <input
                        type="checkbox"
                        checked={showDisabled}
                        onChange={(e) => setShowDisabled(e.target.checked)}
                        className="rounded border-[#D4CEC2] accent-[#C96F43]"
                      />
                      Show paused
                    </label>
                  )}

                  <button
                    type="button"
                    onClick={enterEditPlanMode}
                    className="min-h-[36px] px-3 py-1.5 rounded-lg border border-[#D4CEC2] dark:border-[#343A35] bg-[#EBE7DF]/70 dark:bg-[#181A18] hover:border-[#C96F43] text-xs font-semibold text-[#1A1D1A] dark:text-[#F2EFE9] inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
                  >
                    <Pencil className="w-3.5 h-3.5 text-[#C96F43]" />
                    Edit Plan / Overrides
                  </button>
                </>
              ) : (
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setEditPlanMode(false);
                      setBulkPlanError('');
                    }}
                    className="min-h-[36px] px-3 py-1.5 rounded-lg border border-[#D4CEC2] dark:border-[#343A35] text-xs font-medium text-[#555B55] dark:text-[#9FA6A0] whitespace-nowrap"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    disabled={savingBulkPlan}
                    onClick={() => void handleSaveBulkPlanEdits()}
                    className="min-h-[36px] px-3.5 py-1.5 rounded-lg bg-[#C96F43] hover:bg-[#B05B32] disabled:opacity-60 text-white text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap"
                  >
                    <Check className="w-3.5 h-3.5" />
                    {savingBulkPlan ? 'Saving…' : 'Save Overrides'}
                  </button>
                </div>
              )}
            </div>
          )}
        </div>

        {editPlanMode && (
          <div className="print:hidden rounded-lg border border-[#C96F43]/40 bg-[#C96F43]/10 px-3.5 py-2.5 text-xs text-[#1A1D1A] dark:text-[#F2EFE9] flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <span>
              <strong>Inline Override Mode:</strong> Adjust any km or month interval, pause items,
              or set an explicit Next Due km / Date override (takes priority over automatic
              estimates until cleared or logged done).
            </span>
            {bulkPlanError && (
              <span className="font-semibold text-[#B8432E] dark:text-[#F07E68]">
                {bulkPlanError}
              </span>
            )}
          </div>
        )}

        {!editPlanMode && selectedPlanIds.size > 0 && (
          <div className="print:hidden rounded-lg border border-[#C96F43]/40 bg-[#C96F43]/10 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="font-semibold text-[#1A1D1A] dark:text-[#F2EFE9]">
              {selectedPlanIds.size} service item{selectedPlanIds.size === 1 ? '' : 's'} selected
            </span>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={runningBulkAction}
                onClick={() => void handleBulkToggleEnabled(true)}
                className="min-h-[32px] px-2.5 rounded-md border border-[#D4CEC2] dark:border-[#343A35] bg-[#F7F5F0] dark:bg-[#242825] font-medium hover:border-[#87968D]"
              >
                Enable Selected
              </button>
              <button
                type="button"
                disabled={runningBulkAction}
                onClick={() => void handleBulkToggleEnabled(false)}
                className="min-h-[32px] px-2.5 rounded-md border border-[#D4CEC2] dark:border-[#343A35] bg-[#F7F5F0] dark:bg-[#242825] font-medium hover:border-[#87968D]"
              >
                Pause Selected
              </button>
              {confirmBulkDelete ? (
                <button
                  type="button"
                  disabled={runningBulkAction}
                  onClick={() => void handleBulkDeleteSelected()}
                  className="min-h-[32px] px-2.5 rounded-md bg-[#B8432E] text-white font-semibold"
                >
                  Confirm Delete ({selectedPlanIds.size})
                </button>
              ) : (
                <button
                  type="button"
                  disabled={runningBulkAction}
                  onClick={() => setConfirmBulkDelete(true)}
                  className="min-h-[32px] px-2.5 rounded-md text-[#B8432E] dark:text-[#F07E68] border border-[#B8432E]/40 hover:bg-[#B8432E]/10 font-semibold"
                >
                  Delete Selected
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  setSelectedPlanIds(new Set());
                  setConfirmBulkDelete(false);
                }}
                className="min-h-[32px] px-2 text-[#555B55] dark:text-[#9FA6A0] hover:underline"
              >
                Clear
              </button>
            </div>
          </div>
        )}

        {/* Empty State: No Plan Applied Yet */}
        {vehiclePlanItems.length === 0 ? (
          <div className="rounded-lg border border-dashed border-[#D4CEC2] dark:border-[#343A35] px-5 py-8 text-center space-y-3">
            <Wrench className="w-7 h-7 text-[#87968D] mx-auto" />
            <div className="space-y-1 max-w-md mx-auto">
              <h3 className="text-sm font-semibold text-[#1A1D1A] dark:text-[#F2EFE9]">
                No Manufacturer Maintenance Plan Yet
              </h3>
              <p className="text-xs text-[#555B55] dark:text-[#9FA6A0]">
                Apply a factory schedule for your {selectedVehicle.year} {selectedVehicle.make}{' '}
                {selectedVehicle.model} to track distance and time to your next oil change, tire
                rotation, fluid flushes, and brake service.
              </p>
            </div>
            <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
              <button
                type="button"
                onClick={() => void handleApplyPreset(suggestedPreset)}
                className="min-h-[40px] px-4 py-2 rounded-lg bg-[#C96F43] hover:bg-[#B05B32] text-white text-xs font-semibold transition-colors whitespace-nowrap"
              >
                Apply {suggestedPreset.name}
              </button>
              {toyotaDutyPair && suggestedPreset.id !== toyotaDutyPair.severe.id && (
                <button
                  type="button"
                  onClick={() => void handleApplyPreset(toyotaDutyPair.severe)}
                  className="min-h-[40px] px-4 py-2 rounded-lg border border-[#C96F43] text-[#C96F43] hover:bg-[#C96F43]/10 text-xs font-semibold transition-colors whitespace-nowrap"
                >
                  Apply {toyotaDutyPair.severe.name}
                </button>
              )}
              <button
                type="button"
                onClick={() => setPresetModalOpen(true)}
                className="min-h-[40px] px-4 py-2 rounded-lg border border-[#D4CEC2] dark:border-[#343A35] hover:border-[#87968D] text-xs font-semibold text-[#1A1D1A] dark:text-[#F2EFE9] transition-colors whitespace-nowrap"
              >
                Browse All Plans
              </button>
            </div>
          </div>
        ) : filteredPlanStatuses.length === 0 ? (
          <div className="rounded-lg border border-dashed border-[#D4CEC2] dark:border-[#343A35] px-4 py-6 text-center text-xs text-[#555B55] dark:text-[#9FA6A0]">
            No maintenance intervals match your current filter.
          </div>
        ) : (
          <>
            {/* Mobile Stacked Maintenance Plan List (< 768px) */}
            <div className="md:hidden divide-y divide-[#D4CEC2]/70 dark:divide-[#343A35]/70">
              <div className="print:hidden pb-2.5 flex items-center justify-between text-xs text-[#555B55] dark:text-[#9FA6A0]">
                <label className="inline-flex items-center gap-2 cursor-pointer font-medium">
                  <input
                    type="checkbox"
                    checked={editPlanMode ? allEditVisibleEnabled : allVisibleSelected}
                    onChange={editPlanMode ? toggleEditSelectAllVisible : toggleSelectAllVisible}
                    className="rounded border-[#D4CEC2] accent-[#C96F43]"
                  />
                  {editPlanMode ? 'Enable / Pause All Visible' : 'Select All Visible'}
                </label>
                <span className="font-mono text-[11px]">{filteredPlanStatuses.length} items</span>
              </div>
              {filteredPlanStatuses.map((ps) => {
                const draft = planDrafts[ps.item.id];
                const presetDefault = findPresetDefaultForItem(ps.item);
                const hasIntervalDiff = Boolean(
                  presetDefault &&
                    (presetDefault.intervalKm !== ps.item.intervalKm ||
                      presetDefault.intervalMonths !== ps.item.intervalMonths ||
                      resolveMaintenanceTriggerMode(presetDefault) !== ps.triggerMode)
                );
                const barWidth = Math.max(4, Math.min(100, ps.progressPct));
                const barColor =
                  ps.status === 'overdue'
                    ? 'bg-[#B8432E]'
                    : ps.status === 'due_soon'
                    ? 'bg-[#C96F43]'
                    : 'bg-[#87968D]';
                const statusText = !ps.item.isEnabled
                  ? 'Paused'
                  : ps.status === 'overdue'
                  ? 'Overdue'
                  : ps.status === 'due_soon'
                  ? 'Due Soon'
                  : 'On Track';
                const statusColor = !ps.item.isEnabled
                  ? 'text-[#555B55] dark:text-[#9FA6A0]'
                  : ps.status === 'overdue'
                  ? 'text-[#B8432E] dark:text-[#F07E68]'
                  : ps.status === 'due_soon'
                  ? 'text-[#C96F43]'
                  : 'text-[#4E5E55] dark:text-[#B5C4BB]';
                const kmColor = !ps.item.isEnabled
                  ? 'text-[#555B55] dark:text-[#9FA6A0]'
                  : ps.kmRemaining !== null && ps.kmRemaining <= 0
                  ? 'text-[#B8432E] dark:text-[#F07E68]'
                  : ps.kmRemaining !== null && ps.kmRemaining <= 1000
                  ? 'text-[#C96F43]'
                  : 'text-[#4E5E55] dark:text-[#B5C4BB]';

                if (editPlanMode && draft) {
                  return (
                    <div key={ps.item.id} className="py-4 first:pt-1 last:pb-1 space-y-2.5">
                      <div className="flex items-center justify-between gap-2">
                        <label className="inline-flex items-center gap-2 text-sm font-semibold text-[#1A1D1A] dark:text-[#F2EFE9] cursor-pointer min-w-0">
                          <input
                            type="checkbox"
                            checked={draft.isEnabled}
                            onChange={(e) =>
                              updatePlanDraft(ps.item.id, { isEnabled: e.target.checked })
                            }
                            className="rounded border-[#D4CEC2] accent-[#C96F43]"
                          />
                          <span className="truncate">{ps.item.title}</span>
                        </label>
                        <button
                          type="button"
                          onClick={() => resetRowDraftToDefault(ps.item)}
                          className="text-[11px] font-medium text-[#C96F43] hover:underline inline-flex items-center gap-1 shrink-0"
                        >
                          <RotateCcw className="w-3 h-3" />
                          Reset
                        </button>
                      </div>
                      <div className="grid grid-cols-2 gap-2.5">
                        <div className="col-span-2">
                          <label className="block text-[11px] text-[#555B55] dark:text-[#9FA6A0] mb-1">
                            Schedule Rule
                          </label>
                          <select
                            value={draft.triggerMode}
                            onChange={(e) =>
                              updatePlanDraft(ps.item.id, {
                                triggerMode: e.target.value as MaintenanceTriggerMode,
                              })
                            }
                            aria-label={`${ps.item.title} schedule rule`}
                            className="w-full h-9 px-2.5 rounded-lg bg-[#EBE7DF]/70 dark:bg-[#181A18] border border-[#D4CEC2] dark:border-[#343A35] text-xs text-[#1A1D1A] dark:text-[#F2EFE9]"
                          >
                            {MAINTENANCE_TRIGGER_MODES.map((m) => (
                              <option key={m.id} value={m.id}>
                                {m.label}
                              </option>
                            ))}
                          </select>
                        </div>
                        <div>
                          <label className="block text-[11px] text-[#555B55] dark:text-[#9FA6A0] mb-1">
                            Interval (km)
                          </label>
                          <input
                            type="number"
                            min="1"
                            value={draft.intervalKm}
                            onChange={(e) =>
                              updatePlanDraft(ps.item.id, { intervalKm: e.target.value })
                            }
                            className="w-full h-9 px-2.5 rounded-lg bg-[#EBE7DF]/70 dark:bg-[#181A18] border border-[#D4CEC2] dark:border-[#343A35] text-xs font-mono tabular-nums"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] text-[#555B55] dark:text-[#9FA6A0] mb-1">
                            Interval (months)
                          </label>
                          <input
                            type="number"
                            min="1"
                            max="240"
                            value={draft.intervalMonths}
                            onChange={(e) =>
                              updatePlanDraft(ps.item.id, { intervalMonths: e.target.value })
                            }
                            placeholder={draft.triggerMode === 'distance_only' ? 'Ignored' : ''}
                            className="w-full h-9 px-2.5 rounded-lg bg-[#EBE7DF]/70 dark:bg-[#181A18] border border-[#D4CEC2] dark:border-[#343A35] text-xs font-mono tabular-nums"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] text-[#555B55] dark:text-[#9FA6A0] mb-1">
                            Override Due (km)
                          </label>
                          <input
                            type="number"
                            min="1"
                            placeholder="Auto"
                            value={draft.overrideNextDueOdometer}
                            onChange={(e) =>
                              updatePlanDraft(ps.item.id, {
                                overrideNextDueOdometer: e.target.value,
                              })
                            }
                            className="w-full h-9 px-2.5 rounded-lg bg-[#EBE7DF]/70 dark:bg-[#181A18] border border-[#D4CEC2] dark:border-[#343A35] text-xs font-mono tabular-nums"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] text-[#555B55] dark:text-[#9FA6A0] mb-1">
                            Override Due Date
                          </label>
                          <IsoDateInput
                            value={draft.overrideNextDueDate}
                            onChange={(val) =>
                              updatePlanDraft(ps.item.id, { overrideNextDueDate: val })
                            }
                            ariaLabel={`Override next due date for ${ps.item.title}`}
                            className="w-full h-9 px-2.5 rounded-lg bg-[#EBE7DF]/70 dark:bg-[#181A18] border border-[#D4CEC2] dark:border-[#343A35] text-xs"
                          />
                        </div>
                      </div>
                    </div>
                  );
                }

                return (
                  <div
                    key={ps.item.id}
                    className={`py-4 first:pt-1 last:pb-1 space-y-2.5 ${
                      !ps.item.isEnabled ? 'opacity-60' : ''
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-start gap-2.5 min-w-0">
                        <input
                          type="checkbox"
                          aria-label={`Select ${ps.item.title}`}
                          checked={selectedPlanIds.has(ps.item.id)}
                          onChange={() => toggleSelectSinglePlan(ps.item.id)}
                          className="print:hidden mt-1 rounded border-[#D4CEC2] accent-[#C96F43] shrink-0"
                        />
                        <div className="min-w-0">
                          <p className="text-sm font-semibold text-[#1A1D1A] dark:text-[#F2EFE9]">
                            {ps.item.title}
                          </p>
                        <p className="text-xs text-[#555B55] dark:text-[#9FA6A0] mt-0.5">
                          {ps.item.subCategory}
                          {ps.triggerMode !== 'time_only' && ps.item.intervalKm && (
                            <>
                              <span aria-hidden="true"> · </span>
                              <span className="font-mono tabular-nums">
                                Every {formatNumber(ps.item.intervalKm)} km
                              </span>
                            </>
                          )}
                          {ps.triggerMode !== 'distance_only' && ps.item.intervalMonths && (
                            <>
                              <span aria-hidden="true"> · </span>
                              <span className="font-mono tabular-nums">
                                {ps.item.intervalMonths} mo
                              </span>
                            </>
                          )}
                          {ps.triggerMode === 'distance_only' && (
                            <span> · Distance only</span>
                          )}
                          {ps.triggerMode === 'time_only' && (
                            <span> · Time only</span>
                          )}
                          {(ps.hasDueOverride || hasIntervalDiff) && (
                            <span className="text-[#C96F43] font-medium"> · User override</span>
                          )}
                        </p>
                        </div>
                      </div>
                      <span className={`text-xs font-semibold whitespace-nowrap shrink-0 ${statusColor}`}>
                        {statusText}
                      </span>
                    </div>

                    {/* Progress bar */}
                    <div className="h-1.5 w-full rounded-full bg-[#E3DED4] dark:bg-[#1E211F] overflow-hidden">
                      <div
                        className={`h-full rounded-full transition-all ${barColor}`}
                        style={{ width: `${barWidth}%` }}
                      />
                    </div>

                    <div className="grid grid-cols-2 gap-3 text-xs font-mono tabular-nums">
                      <div>
                        <span className="block font-sans text-[11px] text-[#555B55] dark:text-[#9FA6A0]">
                          Next Due Distance
                        </span>
                        {ps.kmRemaining !== null ? (
                          <span className={`font-semibold ${kmColor}`}>
                            {ps.kmRemaining <= 0
                              ? `${formatNumber(Math.abs(ps.kmRemaining))} km overdue`
                              : `${formatNumber(ps.kmRemaining)} km left`}
                          </span>
                        ) : (
                          <span className="text-[#555B55] dark:text-[#9FA6A0]">Time-based</span>
                        )}
                        {ps.nextDueOdometer !== null && (
                          <span className="block text-[11px] text-[#555B55] dark:text-[#9FA6A0]">
                            at {formatNumber(ps.nextDueOdometer)} km
                          </span>
                        )}
                      </div>

                      <div>
                        <span className="block font-sans text-[11px] text-[#555B55] dark:text-[#9FA6A0]">
                          Due Date / Pace
                        </span>
                        {ps.nextDueDate ? (
                          <span className="font-semibold text-[#1A1D1A] dark:text-[#F2EFE9]">
                            {ps.nextDueDate}
                          </span>
                        ) : ps.estimatedDateByUsage ? (
                          <>
                            <span className="text-[#555B55] dark:text-[#9FA6A0]">
                              Est. {ps.estimatedDateByUsage}
                            </span>
                            <span className="block font-sans text-[11px] text-[#555B55] dark:text-[#9FA6A0]">
                              By driving pace
                            </span>
                          </>
                        ) : (
                          <span className="text-[#555B55] dark:text-[#9FA6A0]">—</span>
                        )}
                        {ps.daysRemaining !== null && (
                          <span
                            className={`block text-[11px] ${
                              ps.daysRemaining < 0
                                ? 'text-[#B8432E] dark:text-[#F07E68] font-semibold'
                                : ps.daysRemaining <= 30
                                ? 'text-[#C96F43] font-semibold'
                                : 'text-[#555B55] dark:text-[#9FA6A0]'
                            }`}
                          >
                            {ps.daysRemaining < 0
                              ? `${Math.abs(ps.daysRemaining)}d past due`
                              : ps.daysRemaining === 0
                              ? 'Due today'
                              : `in ${ps.daysRemaining}d`}
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center justify-between gap-2 pt-1 text-xs">
                      <span className="text-[#555B55] dark:text-[#9FA6A0] truncate font-mono tabular-nums">
                        {ps.lastDoneOdometer !== null || ps.lastDoneDate
                          ? `Last: ${ps.lastDoneDate || '—'}${
                              ps.lastDoneOdometer !== null
                                ? ` · ${formatNumber(ps.lastDoneOdometer)} km`
                                : ''
                            }`
                          : 'Est. factory milestone (not logged)'}
                      </span>
                      <div className="print:hidden flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() => openLogServiceModal(ps)}
                          className="min-h-[34px] px-2.5 py-1 rounded-md bg-[#C96F43]/15 text-[#C96F43] font-semibold text-xs whitespace-nowrap"
                        >
                          Log Done
                        </button>
                        <button
                          type="button"
                          onClick={() => openEditItemModal(ps.item)}
                          aria-label={`Edit ${ps.item.title}`}
                          className="min-h-[34px] min-w-[34px] flex items-center justify-center rounded-md border border-[#D4CEC2] dark:border-[#343A35] text-[#555B55] dark:text-[#9FA6A0]"
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Tablet & Desktop Schedule Table (>= 768px) */}
            <div className="hidden md:block overflow-x-auto -mx-2 px-2">
              <table className="w-full text-left border-collapse text-xs sm:text-sm">
                <thead>
                  <tr className="border-b border-[#D4CEC2] dark:border-[#343A35] text-xs font-medium text-[#555B55] dark:text-[#9FA6A0]">
                    {editPlanMode ? (
                      <>
                        <th className="py-2.5 pr-3">
                          <label className="inline-flex items-center gap-2 cursor-pointer">
                            <input
                              ref={editSelectAllRef}
                              type="checkbox"
                              aria-label="Toggle all visible maintenance items active"
                              checked={allEditVisibleEnabled}
                              onChange={toggleEditSelectAllVisible}
                              className="rounded border-[#D4CEC2] accent-[#C96F43]"
                            />
                            <span>Active / Service</span>
                          </label>
                        </th>
                        <th className="py-2.5 px-3 whitespace-nowrap">Schedule Rule</th>
                        <th className="py-2.5 px-3 whitespace-nowrap">Interval (km)</th>
                        <th className="py-2.5 px-3 whitespace-nowrap">Interval (mo)</th>
                        <th className="py-2.5 px-3 whitespace-nowrap">Override Next Due (km)</th>
                        <th className="py-2.5 px-3 whitespace-nowrap">Override Next Due Date</th>
                        <th className="py-2.5 pl-3 text-right whitespace-nowrap">Reset / Full</th>
                      </>
                    ) : (
                      <>
                        <th className="print:hidden py-2.5 pr-2 w-8">
                          <input
                            ref={selectAllRef}
                            type="checkbox"
                            aria-label="Select all visible maintenance items"
                            checked={allVisibleSelected}
                            onChange={toggleSelectAllVisible}
                            className="rounded border-[#D4CEC2] accent-[#C96F43]"
                          />
                        </th>
                        <th className="py-2.5 pr-3">Service Item</th>
                        <th className="py-2.5 px-3 whitespace-nowrap">Interval</th>
                        <th className="py-2.5 px-3 whitespace-nowrap">Last Completed</th>
                        <th className="py-2.5 px-3 whitespace-nowrap">Distance Remaining</th>
                        <th className="py-2.5 px-3 whitespace-nowrap">Time / Pace</th>
                        <th className="py-2.5 px-3 whitespace-nowrap">Status</th>
                        <th className="print:hidden py-2.5 pl-3 text-right whitespace-nowrap">
                          Actions
                        </th>
                      </>
                    )}
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#D4CEC2]/70 dark:divide-[#343A35]/70">
                  {filteredPlanStatuses.map((ps) => {
                    const draft = planDrafts[ps.item.id];
                    const presetDefault = findPresetDefaultForItem(ps.item);
                    const hasIntervalDiff = Boolean(
                      presetDefault &&
                        (presetDefault.intervalKm !== ps.item.intervalKm ||
                          presetDefault.intervalMonths !== ps.item.intervalMonths ||
                          resolveMaintenanceTriggerMode(presetDefault) !== ps.triggerMode)
                    );

                    if (editPlanMode && draft) {
                      return (
                        <tr key={ps.item.id} className="align-middle">
                          <td className="py-2.5 pr-3 max-w-[240px]">
                            <label className="inline-flex items-center gap-2 cursor-pointer">
                              <input
                                type="checkbox"
                                checked={draft.isEnabled}
                                onChange={(e) =>
                                  updatePlanDraft(ps.item.id, { isEnabled: e.target.checked })
                                }
                                className="rounded border-[#D4CEC2] accent-[#C96F43]"
                              />
                              <span
                                className={`font-semibold text-xs ${
                                  draft.isEnabled
                                    ? 'text-[#1A1D1A] dark:text-[#F2EFE9]'
                                    : 'text-[#555B55] dark:text-[#9FA6A0] line-through'
                                }`}
                              >
                                {ps.item.title}
                              </span>
                            </label>
                          </td>
                          <td className="py-2.5 px-3">
                            <select
                              value={draft.triggerMode}
                              onChange={(e) =>
                                updatePlanDraft(ps.item.id, {
                                  triggerMode: e.target.value as MaintenanceTriggerMode,
                                })
                              }
                              aria-label={`${ps.item.title} schedule rule`}
                              className="w-36 h-8 px-2 rounded-md bg-[#EBE7DF]/70 dark:bg-[#181A18] border border-[#D4CEC2] dark:border-[#343A35] text-xs text-[#1A1D1A] dark:text-[#F2EFE9]"
                            >
                              {MAINTENANCE_TRIGGER_MODES.map((m) => (
                                <option key={m.id} value={m.id}>
                                  {m.shortLabel}
                                </option>
                              ))}
                            </select>
                          </td>
                          <td className="py-2.5 px-3">
                            <input
                              type="number"
                              min="1"
                              value={draft.intervalKm}
                              onChange={(e) =>
                                updatePlanDraft(ps.item.id, { intervalKm: e.target.value })
                              }
                              aria-label={`${ps.item.title} interval km`}
                              className="w-24 h-8 px-2 rounded-md bg-[#EBE7DF]/70 dark:bg-[#181A18] border border-[#D4CEC2] dark:border-[#343A35] text-xs font-mono tabular-nums"
                            />
                          </td>
                          <td className="py-2.5 px-3">
                            <input
                              type="number"
                              min="1"
                              max="240"
                              value={draft.intervalMonths}
                              onChange={(e) =>
                                updatePlanDraft(ps.item.id, { intervalMonths: e.target.value })
                              }
                              placeholder={draft.triggerMode === 'distance_only' ? '—' : ''}
                              aria-label={`${ps.item.title} interval months`}
                              className="w-20 h-8 px-2 rounded-md bg-[#EBE7DF]/70 dark:bg-[#181A18] border border-[#D4CEC2] dark:border-[#343A35] text-xs font-mono tabular-nums"
                            />
                          </td>
                          <td className="py-2.5 px-3">
                            <input
                              type="number"
                              min="1"
                              placeholder="Auto"
                              value={draft.overrideNextDueOdometer}
                              onChange={(e) =>
                                updatePlanDraft(ps.item.id, {
                                  overrideNextDueOdometer: e.target.value,
                                })
                              }
                              aria-label={`${ps.item.title} override next due km`}
                              className="w-28 h-8 px-2 rounded-md bg-[#EBE7DF]/70 dark:bg-[#181A18] border border-[#D4CEC2] dark:border-[#343A35] text-xs font-mono tabular-nums"
                            />
                          </td>
                          <td className="py-2.5 px-3">
                            <IsoDateInput
                              value={draft.overrideNextDueDate}
                              onChange={(val) =>
                                updatePlanDraft(ps.item.id, { overrideNextDueDate: val })
                              }
                              ariaLabel={`${ps.item.title} override next due date`}
                              className="w-36 h-8 px-2 rounded-md bg-[#EBE7DF]/70 dark:bg-[#181A18] border border-[#D4CEC2] dark:border-[#343A35] text-xs"
                            />
                          </td>
                          <td className="py-2.5 pl-3 text-right whitespace-nowrap">
                            <div className="inline-flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => resetRowDraftToDefault(ps.item)}
                                title="Clear overrides & reset to manufacturer default"
                                className="h-8 px-2 rounded-md border border-[#D4CEC2] dark:border-[#343A35] text-[11px] font-medium text-[#555B55] dark:text-[#9FA6A0] hover:text-[#C96F43] inline-flex items-center gap-1"
                              >
                                <RotateCcw className="w-3 h-3" />
                                Reset
                              </button>
                              <button
                                type="button"
                                onClick={() => openEditItemModal(ps.item)}
                                title="Edit title, baseline, keywords, or delete"
                                className="h-8 w-8 inline-flex items-center justify-center rounded-md border border-[#D4CEC2] dark:border-[#343A35] text-[#555B55] dark:text-[#9FA6A0] hover:text-[#1A1D1A] dark:hover:text-[#F2EFE9]"
                              >
                                <Edit3 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    }

                    const barWidth = Math.max(4, Math.min(100, ps.progressPct));
                    const barColor =
                      ps.status === 'overdue'
                        ? 'bg-[#B8432E]'
                        : ps.status === 'due_soon'
                        ? 'bg-[#C96F43]'
                        : 'bg-[#87968D]';
                    const statusLabel = !ps.item.isEnabled
                      ? 'Paused'
                      : ps.status === 'overdue'
                      ? 'Overdue'
                      : ps.status === 'due_soon'
                      ? 'Due Soon'
                      : 'On Track';
                    const statusTextClass = !ps.item.isEnabled
                      ? 'text-[#555B55] dark:text-[#9FA6A0]'
                      : ps.status === 'overdue'
                      ? 'text-[#B8432E] dark:text-[#F07E68]'
                      : ps.status === 'due_soon'
                      ? 'text-[#C96F43]'
                      : 'text-[#4E5E55] dark:text-[#B5C4BB]';

                    return (
                      <tr
                        key={ps.item.id}
                        className={`hover:bg-[#EBE7DF]/50 dark:hover:bg-[#1E211F]/60 transition-colors ${
                          !ps.item.isEnabled ? 'opacity-60' : ''
                        }`}
                      >
                        <td className="print:hidden py-3.5 pr-2 align-top">
                          <input
                            type="checkbox"
                            aria-label={`Select ${ps.item.title}`}
                            checked={selectedPlanIds.has(ps.item.id)}
                            onChange={() => toggleSelectSinglePlan(ps.item.id)}
                            className="mt-0.5 rounded border-[#D4CEC2] accent-[#C96F43]"
                          />
                        </td>
                        <td className="py-3.5 pr-3 align-top max-w-[260px]">
                          <p className="font-semibold text-[#1A1D1A] dark:text-[#F2EFE9]">
                            {ps.item.title}
                          </p>
                          <p className="text-[11px] text-[#555B55] dark:text-[#9FA6A0] mt-0.5 line-clamp-1">
                            {ps.item.subCategory}
                            {ps.item.notes ? ` · ${ps.item.notes}` : ''}
                          </p>
                          <div className="mt-2 h-1.5 w-36 rounded-full bg-[#E3DED4] dark:bg-[#1E211F] overflow-hidden">
                            <div
                              className={`h-full rounded-full ${barColor}`}
                              style={{ width: `${barWidth}%` }}
                            />
                          </div>
                        </td>

                        <td className="py-3.5 px-3 align-top font-mono tabular-nums text-xs text-[#555B55] dark:text-[#9FA6A0] whitespace-nowrap">
                          {ps.triggerMode !== 'time_only' && ps.item.intervalKm
                            ? `${formatNumber(ps.item.intervalKm)} km`
                            : ps.triggerMode === 'time_only' && ps.item.intervalMonths
                            ? `${ps.item.intervalMonths} months`
                            : '—'}
                          {ps.triggerMode === 'whichever_first' && ps.item.intervalMonths && (
                            <span className="block text-[11px]">
                              {ps.item.intervalMonths} months
                            </span>
                          )}
                          {ps.triggerMode === 'distance_only' && (
                            <span className="block font-sans text-[10px] text-[#555B55] dark:text-[#9FA6A0]">
                              Distance only
                            </span>
                          )}
                          {ps.triggerMode === 'time_only' && (
                            <span className="block font-sans text-[10px] text-[#555B55] dark:text-[#9FA6A0]">
                              Time only
                            </span>
                          )}
                          {hasIntervalDiff && (
                            <span className="block font-sans text-[10px] font-medium text-[#C96F43]">
                              Custom interval
                            </span>
                          )}
                        </td>

                        <td className="py-3.5 px-3 align-top font-mono tabular-nums text-xs whitespace-nowrap">
                          {ps.lastDoneOdometer !== null || ps.lastDoneDate ? (
                            <>
                              <span className="text-[#1A1D1A] dark:text-[#F2EFE9]">
                                {ps.lastDoneOdometer !== null
                                  ? `${formatNumber(ps.lastDoneOdometer)} km`
                                  : '—'}
                              </span>
                              <span className="block text-[11px] text-[#555B55] dark:text-[#9FA6A0]">
                                {ps.lastDoneDate || 'Date unset'}
                                {ps.lastSource === 'manual_baseline'
                                  ? ' · Baseline'
                                  : ps.lastSource === 'tire_event'
                                  ? ' · Tire Log'
                                  : ps.lastVendor
                                  ? ` · ${ps.lastVendor}`
                                  : ''}
                              </span>
                            </>
                          ) : (
                            <span className="font-sans text-[11px] text-[#555B55] dark:text-[#9FA6A0]">
                              Not logged yet
                              <span className="block">Using factory multiple</span>
                            </span>
                          )}
                        </td>

                        <td className="py-3.5 px-3 align-top font-mono tabular-nums text-xs whitespace-nowrap">
                          {ps.kmRemaining !== null ? (
                            <>
                              <span
                                className={`font-semibold ${
                                  !ps.item.isEnabled
                                    ? 'text-[#555B55] dark:text-[#9FA6A0]'
                                    : ps.kmRemaining <= 0
                                    ? 'text-[#B8432E] dark:text-[#F07E68]'
                                    : ps.kmRemaining <= 1000
                                    ? 'text-[#C96F43]'
                                    : 'text-[#4E5E55] dark:text-[#B5C4BB]'
                                }`}
                              >
                                {ps.kmRemaining <= 0
                                  ? `${formatNumber(Math.abs(ps.kmRemaining))} km overdue`
                                  : `${formatNumber(ps.kmRemaining)} km`}
                              </span>
                              {ps.nextDueOdometer !== null && (
                                <span className="block text-[11px] text-[#555B55] dark:text-[#9FA6A0]">
                                  Due at {formatNumber(ps.nextDueOdometer)} km
                                </span>
                              )}
                              {ps.item.overrideNextDueOdometer && (
                                <span className="block font-sans text-[10px] font-medium text-[#C96F43]">
                                  User override
                                </span>
                              )}
                            </>
                          ) : (
                            <span className="font-sans text-[#555B55] dark:text-[#9FA6A0]">
                              Time-based
                            </span>
                          )}
                        </td>

                        <td className="py-3.5 px-3 align-top font-mono tabular-nums text-xs whitespace-nowrap">
                          {ps.nextDueDate ? (
                            <>
                              <span className="text-[#1A1D1A] dark:text-[#F2EFE9]">
                                {ps.nextDueDate}
                              </span>
                              {ps.daysRemaining !== null && (
                                <span
                                  className={`block text-[11px] ${
                                    ps.daysRemaining < 0
                                      ? 'text-[#B8432E] dark:text-[#F07E68] font-semibold'
                                      : ps.daysRemaining <= 30
                                      ? 'text-[#C96F43] font-semibold'
                                      : 'text-[#555B55] dark:text-[#9FA6A0]'
                                  }`}
                                >
                                  {ps.daysRemaining < 0
                                    ? `${Math.abs(ps.daysRemaining)}d overdue`
                                    : ps.daysRemaining === 0
                                    ? 'Due today'
                                    : `${ps.daysRemaining}d left`}
                                </span>
                              )}
                              {ps.item.overrideNextDueDate && (
                                <span className="block font-sans text-[10px] font-medium text-[#C96F43]">
                                  User override
                                </span>
                              )}
                            </>
                          ) : ps.estimatedDateByUsage ? (
                            <>
                              <span className="text-[#555B55] dark:text-[#9FA6A0]">
                                Est. {ps.estimatedDateByUsage}
                              </span>
                              <span className="block font-sans text-[11px] text-[#555B55] dark:text-[#9FA6A0]">
                                By driving pace
                              </span>
                            </>
                          ) : (
                            <span className="text-[#555B55] dark:text-[#9FA6A0]">—</span>
                          )}
                        </td>

                        <td className="py-3.5 px-3 align-top whitespace-nowrap">
                          <span
                            className={`inline-flex items-center gap-1.5 text-xs font-semibold ${statusTextClass}`}
                          >
                            {ps.status === 'overdue' && ps.item.isEnabled ? (
                              <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                            ) : ps.status === 'due_soon' && ps.item.isEnabled ? (
                              <Clock className="w-3.5 h-3.5 shrink-0" />
                            ) : (
                              <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                            )}
                            {statusLabel}
                          </span>
                        </td>

                        <td className="print:hidden py-3.5 pl-3 align-top text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => openLogServiceModal(ps)}
                              className="h-8 px-2.5 rounded-md bg-[#C96F43]/15 hover:bg-[#C96F43]/25 text-[#C96F43] text-xs font-semibold transition-colors whitespace-nowrap"
                            >
                              Log Done
                            </button>
                            <button
                              type="button"
                              onClick={() => openEditItemModal(ps.item)}
                              aria-label={`Edit ${ps.item.title}`}
                              title="Edit interval, baseline, or user override"
                              className="h-8 w-8 inline-flex items-center justify-center rounded-md border border-[#D4CEC2] dark:border-[#343A35] text-[#555B55] dark:text-[#9FA6A0] hover:text-[#1A1D1A] dark:hover:text-[#F2EFE9] hover:border-[#87968D] transition-colors"
                            >
                              <Edit3 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </>
        )}
      </section>

      {/* Secondary Report Split: Active Warranties & Seasonal Tire Status */}
      <section className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        {/* Active Warranties */}
        <div className="rounded-xl bg-[#F7F5F0] dark:bg-[#242825] border border-[#D4CEC2] dark:border-[#343A35] p-4 sm:p-5 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-semibold text-[#1A1D1A] dark:text-[#F2EFE9]">
                Parts & Service Warranties
              </h2>
              <p className="text-xs text-[#555B55] dark:text-[#9FA6A0] mt-0.5">
                Tracked warranty expiration dates from logged maintenance records
              </p>
            </div>
            <ShieldCheck className="w-4 h-4 text-[#87968D] shrink-0" />
          </div>

          {activeWarranties.length === 0 ? (
            <p className="text-xs text-[#555B55] dark:text-[#9FA6A0] py-4 border-t border-[#D4CEC2]/60 dark:border-[#343A35]/60">
              No warranty expiration dates recorded for this vehicle yet.
            </p>
          ) : (
            <div className="divide-y divide-[#D4CEC2]/70 dark:divide-[#343A35]/70 border-t border-[#D4CEC2]/70 dark:border-[#343A35]/70">
              {activeWarranties.map(({ expense, daysLeft }) => {
                const expired = daysLeft !== null && daysLeft < 0;
                const soon = daysLeft !== null && daysLeft >= 0 && daysLeft <= 30;
                return (
                  <div
                    key={expense.id}
                    className="py-3 flex items-start justify-between gap-3 text-xs"
                  >
                    <div className="min-w-0">
                      <p className="font-semibold text-[#1A1D1A] dark:text-[#F2EFE9] truncate">
                        {expense.subCategory || 'Maintenance'} · {expense.vendor || 'Service Shop'}
                      </p>
                      <p className="text-[11px] text-[#555B55] dark:text-[#9FA6A0] mt-0.5 line-clamp-1">
                        Performed {expense.date} at {formatNumber(expense.odometer)} km
                        {expense.notes ? ` · ${expense.notes}` : ''}
                      </p>
                    </div>
                    <div className="text-right font-mono tabular-nums shrink-0">
                      <span
                        className={`block font-semibold ${
                          expired
                            ? 'text-[#B8432E] dark:text-[#F07E68]'
                            : soon
                            ? 'text-[#C96F43]'
                            : 'text-[#4E5E55] dark:text-[#B5C4BB]'
                        }`}
                      >
                        {expired
                          ? 'Expired'
                          : soon
                          ? `${daysLeft}d left`
                          : 'Active'}
                      </span>
                      <span className="text-[11px] text-[#555B55] dark:text-[#9FA6A0]">
                        Until {expense.warrantyExpires}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Seasonal Tire Sets Summary */}
        <div className="rounded-xl bg-[#F7F5F0] dark:bg-[#242825] border border-[#D4CEC2] dark:border-[#343A35] p-4 sm:p-5 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-semibold text-[#1A1D1A] dark:text-[#F2EFE9]">
                Tire Sets & Wear Summary
              </h2>
              <p className="text-xs text-[#555B55] dark:text-[#9FA6A0] mt-0.5">
                Mounted & stored seasonal sets with lifetime km and tread depth
              </p>
            </div>
            <button
              type="button"
              onClick={() => setActiveSubTab('tires')}
              className="print:hidden text-xs font-semibold text-[#C96F43] hover:underline whitespace-nowrap shrink-0"
            >
              Open Tires &amp; Swaps
            </button>
          </div>

          {vehicleTireSets.length === 0 ? (
            <p className="text-xs text-[#555B55] dark:text-[#9FA6A0] py-4 border-t border-[#D4CEC2]/60 dark:border-[#343A35]/60">
              No tire sets registered for this vehicle yet.
            </p>
          ) : (
            <div className="divide-y divide-[#D4CEC2]/70 dark:divide-[#343A35]/70 border-t border-[#D4CEC2]/70 dark:border-[#343A35]/70">
              {vehicleTireSets.map((set) => {
                const stats = calculateTireSetStats(set, tireEvents, latestOdometer);
                return (
                  <div
                    key={set.id}
                    className="py-3 flex items-start justify-between gap-3 text-xs"
                  >
                    <div className="min-w-0">
                      <p className="font-semibold text-[#1A1D1A] dark:text-[#F2EFE9] truncate">
                        {set.name}
                      </p>
                      <p className="text-[11px] text-[#555B55] dark:text-[#9FA6A0] mt-0.5 font-mono tabular-nums">
                        {TIRE_SEASON_META[set.season].label}
                        {set.size ? ` · ${set.size}` : ''}
                        {stats.latestTreadAvgMm !== null
                          ? ` · Avg tread ${stats.latestTreadAvgMm.toFixed(1)} mm`
                          : ''}
                      </p>
                    </div>
                    <div className="text-right font-mono tabular-nums shrink-0">
                      <span
                        className={`block font-semibold ${
                          set.status === 'mounted'
                            ? 'text-[#C96F43]'
                            : 'text-[#555B55] dark:text-[#9FA6A0]'
                        }`}
                      >
                        {set.status === 'mounted'
                          ? 'Mounted'
                          : set.status === 'stored'
                          ? 'Stored'
                          : 'Retired'}
                      </span>
                      <span className="text-[11px] text-[#555B55] dark:text-[#9FA6A0]">
                        {formatNumber(stats.totalKm)} km total
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </section>

      {/* Household Trailers & Travel Nights Rollup */}
      {trailerReportRows.length > 0 && (
        <section
          aria-label="Trailers and travel nights summary"
          className="rounded-xl bg-[#F7F5F0] dark:bg-[#242825] border border-[#D4CEC2] dark:border-[#343A35] p-4 sm:p-5 space-y-3"
        >
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-semibold text-[#1A1D1A] dark:text-[#F2EFE9] inline-flex items-center gap-2">
                <Caravan className="w-4 h-4 text-[#87968D] shrink-0" />
                Trailers &amp; Towing Rollup
              </h2>
              <p className="text-xs text-[#555B55] dark:text-[#9FA6A0] mt-0.5">
                Cumulative towed distance, off-road towing, and linked trips across fleet trailers
              </p>
            </div>
          </div>

          <div className="divide-y divide-[#D4CEC2]/70 dark:divide-[#343A35]/70 border-t border-[#D4CEC2]/70 dark:border-[#343A35]/70">
            {trailerReportRows.map(({ trailer, summary }) => {
              const subtype: TrailerType = trailer.trailerType || 'travel';
              const lifetimeKm = (trailer.initialOdometer || 0) + summary.totalKm;
              return (
                <div
                  key={trailer.id}
                  className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span
                      className="w-2.5 h-2.5 rounded-full shrink-0"
                      style={{ backgroundColor: trailer.color }}
                    />
                    <div className="min-w-0">
                      <p className="font-semibold text-[#1A1D1A] dark:text-[#F2EFE9] truncate">
                        {trailer.name}{' '}
                        <span className="font-normal text-[#555B55] dark:text-[#9FA6A0]">
                          · {TRAILER_TYPE_LABELS[subtype]}
                        </span>
                      </p>
                      <p className="text-[11px] text-[#555B55] dark:text-[#9FA6A0] font-mono tabular-nums mt-0.5">
                        {trailer.year} {trailer.make} {trailer.model}
                      </p>
                    </div>
                  </div>

                  <div className="grid grid-cols-3 gap-4 sm:text-right font-mono tabular-nums shrink-0">
                    <div>
                      <span className="block text-[10px] uppercase font-sans text-[#555B55] dark:text-[#9FA6A0]">
                        Total Towed
                      </span>
                      <span className="font-semibold text-[#C96F43]">
                        {formatNumber(lifetimeKm)} km
                      </span>
                    </div>
                    <div>
                      <span className="block text-[10px] uppercase font-sans text-[#555B55] dark:text-[#9FA6A0]">
                        Off-Road
                      </span>
                      <span className="font-semibold text-[#1A1D1A] dark:text-[#F2EFE9]">
                        {formatNumber(summary.offRoadDistanceKm)} km
                      </span>
                    </div>
                    <div>
                      <span className="block text-[10px] uppercase font-sans text-[#555B55] dark:text-[#9FA6A0]">
                        Trips
                      </span>
                      <span className="font-semibold text-[#1A1D1A] dark:text-[#F2EFE9]">
                        {summary.tripCount}
                      </span>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Accessories, Upgrades & Consumables Split Section */}
      <section className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        {/* Accessories & Upgrades */}
        <div className="rounded-xl bg-[#F7F5F0] dark:bg-[#242825] border border-[#D4CEC2] dark:border-[#343A35] p-4 sm:p-5 space-y-3">
          <div className="flex items-start justify-between gap-2">
            <div>
              <h2 className="text-base font-semibold text-[#1A1D1A] dark:text-[#F2EFE9] inline-flex items-center gap-2">
                <Package className="w-4 h-4 text-[#87968D] shrink-0" />
                Accessories &amp; Upgrades
              </h2>
              <p className="text-xs text-[#555B55] dark:text-[#9FA6A0] mt-0.5 font-mono tabular-nums">
                {vehicleAccessories.length}{' '}
                {vehicleAccessories.length === 1 ? 'item' : 'items'} ·{' '}
                {formatCurrency(accessoriesTotal)} invested
              </p>
            </div>
            {onQuickLogExpense && (
              <button
                type="button"
                onClick={() =>
                  onQuickLogExpense({
                    vehicleId: selectedVehicle.id,
                    type: 'operating',
                    subCategory: 'Accessories/Upgrades',
                  })
                }
                className="print:hidden min-h-[32px] px-2.5 py-1 rounded-md bg-[#C96F43]/15 hover:bg-[#C96F43]/25 text-[#C96F43] text-xs font-semibold inline-flex items-center gap-1 whitespace-nowrap shrink-0"
              >
                <Plus className="w-3.5 h-3.5" />
                Log Accessory
              </button>
            )}
          </div>

          {vehicleAccessories.length === 0 ? (
            <p className="text-xs text-[#555B55] dark:text-[#9FA6A0] py-4 border-t border-[#D4CEC2]/60 dark:border-[#343A35]/60">
              No accessories logged yet. Track floor mats, truck canopies, running boards, tonneau
              covers, racks, and hitches here.
            </p>
          ) : (
            <div className="divide-y divide-[#D4CEC2]/70 dark:divide-[#343A35]/70 border-t border-[#D4CEC2]/70 dark:border-[#343A35]/70">
              {vehicleAccessories.map((exp) => (
                <div
                  key={exp.id}
                  onClick={() => onEditExpense?.(exp)}
                  className={`py-3 flex items-start justify-between gap-3 text-xs ${
                    onEditExpense
                      ? 'cursor-pointer hover:bg-[#EBE7DF]/50 dark:hover:bg-[#1E211F]/60 -mx-2 px-2 rounded-md'
                      : ''
                  }`}
                >
                  <div className="min-w-0">
                    <p className="font-semibold text-[#1A1D1A] dark:text-[#F2EFE9]">
                      {exp.notes || 'Accessory / Upgrade'}
                    </p>
                    <p className="text-[11px] text-[#555B55] dark:text-[#9FA6A0] mt-0.5 font-mono tabular-nums">
                      {exp.date}
                      {exp.odometer > 0 ? ` · ${formatNumber(exp.odometer)} km` : ''}
                      {exp.brand ? ` · ${exp.brand}` : ''}
                      {exp.vendor ? ` · ${exp.vendor}` : ''}
                    </p>
                  </div>
                  <span className="font-mono font-semibold tabular-nums text-[#1A1D1A] dark:text-[#F2EFE9] shrink-0">
                    {formatCurrency(exp.totalCost, exp.currency || 'CAD')}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Consumables (Wiper Blades, Washer Fluid, Bulbs, Filters) */}
        <div className="rounded-xl bg-[#F7F5F0] dark:bg-[#242825] border border-[#D4CEC2] dark:border-[#343A35] p-4 sm:p-5 space-y-3">
          <div className="flex items-start justify-between gap-2">
            <div>
              <h2 className="text-base font-semibold text-[#1A1D1A] dark:text-[#F2EFE9] inline-flex items-center gap-2">
                <Droplets className="w-4 h-4 text-[#87968D] shrink-0" />
                Consumables Log
              </h2>
              <p className="text-xs text-[#555B55] dark:text-[#9FA6A0] mt-0.5 font-mono tabular-nums">
                {vehicleConsumables.length}{' '}
                {vehicleConsumables.length === 1 ? 'entry' : 'entries'} ·{' '}
                {formatCurrency(consumablesTotal)} spent
              </p>
            </div>
            {onQuickLogExpense && (
              <button
                type="button"
                onClick={() =>
                  onQuickLogExpense({
                    vehicleId: selectedVehicle.id,
                    type: 'maintenance',
                    subCategory: 'Consumables',
                  })
                }
                className="print:hidden min-h-[32px] px-2.5 py-1 rounded-md bg-[#C96F43]/15 hover:bg-[#C96F43]/25 text-[#C96F43] text-xs font-semibold inline-flex items-center gap-1 whitespace-nowrap shrink-0"
              >
                <Plus className="w-3.5 h-3.5" />
                Log Consumable
              </button>
            )}
          </div>

          {vehicleConsumables.length === 0 ? (
            <p className="text-xs text-[#555B55] dark:text-[#9FA6A0] py-4 border-t border-[#D4CEC2]/60 dark:border-[#343A35]/60">
              No consumables logged yet. Track wiper blades, washer fluid, bulbs, air filters, and
              fob batteries with optional replacement reminders.
            </p>
          ) : (
            <div className="divide-y divide-[#D4CEC2]/70 dark:divide-[#343A35]/70 border-t border-[#D4CEC2]/70 dark:border-[#343A35]/70">
              {vehicleConsumables.map((exp) => (
                <div
                  key={exp.id}
                  onClick={() => onEditExpense?.(exp)}
                  className={`py-3 flex items-start justify-between gap-3 text-xs ${
                    onEditExpense
                      ? 'cursor-pointer hover:bg-[#EBE7DF]/50 dark:hover:bg-[#1E211F]/60 -mx-2 px-2 rounded-md'
                      : ''
                  }`}
                >
                  <div className="min-w-0">
                    <p className="font-semibold text-[#1A1D1A] dark:text-[#F2EFE9]">
                      {exp.notes || 'Consumable'}
                    </p>
                    <p className="text-[11px] text-[#555B55] dark:text-[#9FA6A0] mt-0.5 font-mono tabular-nums">
                      {exp.date}
                      {exp.odometer > 0 ? ` · ${formatNumber(exp.odometer)} km` : ''}
                      {exp.vendor ? ` · ${exp.vendor}` : ''}
                      {exp.nextDueDate ? ` · Next ${exp.nextDueDate}` : ''}
                    </p>
                  </div>
                  <span className="font-mono font-semibold tabular-nums text-[#1A1D1A] dark:text-[#F2EFE9] shrink-0">
                    {formatCurrency(exp.totalCost, exp.currency || 'CAD')}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      </section>

      {/* Complete Chronological Maintenance History Dossier */}
      <section
        aria-label="Vehicle maintenance service history"
        className="rounded-xl bg-[#F7F5F0] dark:bg-[#242825] border border-[#D4CEC2] dark:border-[#343A35] p-4 sm:p-5 space-y-3"
      >
        <div className="flex items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-semibold text-[#1A1D1A] dark:text-[#F2EFE9]">
              Service & Maintenance History
            </h2>
            <p className="text-xs text-[#555B55] dark:text-[#9FA6A0] mt-0.5">
              {vehicleMaintenanceHistory.length}{' '}
              {vehicleMaintenanceHistory.length === 1 ? 'record' : 'records'} ·{' '}
              {formatCurrency(
                vehicleMaintenanceHistory.reduce((sum, e) => sum + e.totalCost, 0)
              )}{' '}
              total maintenance spend
            </p>
          </div>
          <Gauge className="w-4 h-4 text-[#87968D] shrink-0" />
        </div>

        {vehicleMaintenanceHistory.length === 0 ? (
          <p className="text-xs text-[#555B55] dark:text-[#9FA6A0] py-4 border-t border-[#D4CEC2]/60 dark:border-[#343A35]/60">
            No maintenance records logged for this vehicle yet.
          </p>
        ) : (
          <div className="overflow-x-auto -mx-2 px-2">
            <table className="w-full text-left border-collapse text-xs sm:text-sm">
              <thead>
                <tr className="border-b border-[#D4CEC2] dark:border-[#343A35] text-xs font-medium text-[#555B55] dark:text-[#9FA6A0]">
                  <th className="py-2.5 pr-3 whitespace-nowrap">Date</th>
                  <th className="py-2.5 px-3 text-right whitespace-nowrap">Odometer</th>
                  <th className="py-2.5 px-3 whitespace-nowrap">Category</th>
                  <th className="py-2.5 px-3 whitespace-nowrap">Vendor</th>
                  <th className="py-2.5 px-3">Notes & Intervals</th>
                  <th className="py-2.5 pl-3 text-right whitespace-nowrap">Cost</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#D4CEC2]/70 dark:divide-[#343A35]/70">
                {vehicleMaintenanceHistory.map((exp) => (
                  <tr
                    key={exp.id}
                    onClick={() => onEditExpense?.(exp)}
                    className={`${
                      onEditExpense ? 'cursor-pointer hover:bg-[#EBE7DF]/50 dark:hover:bg-[#1E211F]/60' : ''
                    } transition-colors`}
                  >
                    <td className="py-3 pr-3 font-mono tabular-nums text-xs text-[#1A1D1A] dark:text-[#F2EFE9] whitespace-nowrap align-top">
                      {exp.date}
                    </td>
                    <td className="py-3 px-3 text-right font-mono tabular-nums text-xs text-[#555B55] dark:text-[#9FA6A0] whitespace-nowrap align-top">
                      {formatNumber(exp.odometer)} km
                    </td>
                    <td className="py-3 px-3 text-xs font-medium text-[#1A1D1A] dark:text-[#F2EFE9] whitespace-nowrap align-top">
                      {exp.subCategory || 'Maintenance'}
                    </td>
                    <td className="py-3 px-3 text-xs text-[#555B55] dark:text-[#9FA6A0] whitespace-nowrap align-top">
                      {exp.vendor || '—'}
                    </td>
                    <td className="py-3 px-3 text-xs text-[#555B55] dark:text-[#9FA6A0] align-top">
                      <span className="text-[#1A1D1A] dark:text-[#F2EFE9]">{exp.notes || '—'}</span>
                      {(exp.nextDueOdometer || exp.nextDueDate || exp.warrantyExpires) && (
                        <span className="block font-mono tabular-nums text-[11px] text-[#555B55] dark:text-[#9FA6A0] mt-0.5">
                          {[
                            exp.nextDueOdometer
                              ? `Next at ${formatNumber(exp.nextDueOdometer)} km`
                              : null,
                            exp.nextDueDate ? `Next ${exp.nextDueDate}` : null,
                            exp.warrantyExpires ? `Warranty until ${exp.warrantyExpires}` : null,
                          ]
                            .filter(Boolean)
                            .join(' · ')}
                        </span>
                      )}
                    </td>
                    <td className="py-3 pl-3 text-right font-mono font-semibold tabular-nums text-xs text-[#1A1D1A] dark:text-[#F2EFE9] whitespace-nowrap align-top">
                      {formatCurrency(exp.totalCost, exp.currency || 'CAD')}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
        </>
      )}

      {/* MODAL 1: Manufacturer Maintenance Plan Preset Picker */}
      {presetModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="preset-modal-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4"
        >
          <div className="w-full max-w-2xl max-h-[88vh] flex flex-col rounded-xl bg-[#F7F5F0] dark:bg-[#242825] border border-[#D4CEC2] dark:border-[#343A35] shadow-xl overflow-hidden">
            <div className="px-5 py-4 border-b border-[#D4CEC2] dark:border-[#343A35] flex items-center justify-between gap-3">
              <div>
                <h2
                  id="preset-modal-title"
                  className="text-base font-semibold text-[#1A1D1A] dark:text-[#F2EFE9]"
                >
                  Apply Manufacturer Maintenance Plan
                </h2>
                <p className="text-xs text-[#555B55] dark:text-[#9FA6A0] mt-0.5">
                  Choose a recommended schedule for {selectedVehicle.name} — every interval can be edited afterward
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPresetModalOpen(false)}
                aria-label="Close modal"
                className="p-2 rounded-lg text-[#555B55] dark:text-[#9FA6A0] hover:bg-[#EBE7DF] dark:hover:bg-[#181A18]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 overflow-y-auto space-y-3">
              {vehiclePlanItems.length > 0 && (
                <label className="flex items-center gap-2 text-xs text-[#1A1D1A] dark:text-[#F2EFE9] pb-2 border-b border-[#D4CEC2]/70 dark:border-[#343A35]/70 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={replaceOnPreset}
                    onChange={(e) => setReplaceOnPreset(e.target.checked)}
                    className="rounded border-[#D4CEC2] accent-[#C96F43]"
                  />
                  Replace existing {vehiclePlanItems.length} plan items for {selectedVehicle.name}
                </label>
              )}

              {MANUFACTURER_MAINTENANCE_PRESETS.map((preset) => {
                const isRecommended = isPresetRecommendedForVehicle(preset, selectedVehicle);
                const isActivePreset = activePresetId === preset.id;
                return (
                  <div
                    key={preset.id}
                    className={`rounded-lg border p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
                      isActivePreset
                        ? 'border-[#C96F43] bg-[#C96F43]/8 dark:bg-[#C96F43]/10'
                        : 'border-[#D4CEC2] dark:border-[#343A35] bg-[#EBE7DF]/45 dark:bg-[#181A18]/50'
                    }`}
                  >
                    <div className="space-y-1 min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="text-sm font-semibold text-[#1A1D1A] dark:text-[#F2EFE9]">
                          {preset.name}
                        </h3>
                        {isActivePreset && (
                          <span className="text-xs font-semibold text-[#4B7B58] dark:text-[#86B392]">
                            Current Plan
                          </span>
                        )}
                        {!isActivePreset && isRecommended && (
                          <span className="text-xs font-semibold text-[#C96F43]">
                            Recommended for {selectedVehicle.make}
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-[#555B55] dark:text-[#9FA6A0]">
                        {preset.dutyProfile} · {preset.items.length} scheduled services
                      </p>
                      <p className="text-xs text-[#555B55] dark:text-[#9FA6A0]">
                        {preset.description}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => void handleApplyPreset(preset)}
                      className="min-h-[38px] px-4 py-2 rounded-lg bg-[#C96F43] hover:bg-[#B05B32] text-white text-xs font-semibold transition-colors whitespace-nowrap shrink-0"
                    >
                      {isActivePreset ? 'Re-apply Defaults' : 'Apply Plan'}
                    </button>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* MODAL 2: Add / Edit Maintenance Plan Item */}
      {itemModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="plan-item-modal-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4"
        >
          <div className="w-full max-w-lg max-h-[90vh] flex flex-col rounded-xl bg-[#F7F5F0] dark:bg-[#242825] border border-[#D4CEC2] dark:border-[#343A35] shadow-xl overflow-hidden">
            <div className="px-5 py-4 border-b border-[#D4CEC2] dark:border-[#343A35] flex items-center justify-between gap-3">
              <h2
                id="plan-item-modal-title"
                className="text-base font-semibold text-[#1A1D1A] dark:text-[#F2EFE9]"
              >
                {editingItem ? 'Edit Maintenance Interval' : 'Add Maintenance Interval'}
              </h2>
              <button
                type="button"
                onClick={() => setItemModalOpen(false)}
                aria-label="Close modal"
                className="p-2 rounded-lg text-[#555B55] dark:text-[#9FA6A0] hover:bg-[#EBE7DF] dark:hover:bg-[#181A18]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSavePlanItem} className="p-5 overflow-y-auto space-y-4">
              {itemError && (
                <div className="rounded-lg bg-[#C96F43]/15 border border-[#C96F43]/40 px-3 py-2 text-xs font-medium text-[#B8432E] dark:text-[#F07E68]">
                  {itemError}
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-[#555B55] dark:text-[#9FA6A0] mb-1">
                    Service Title
                  </label>
                  <input
                    type="text"
                    required
                    maxLength={100}
                    value={itemTitle}
                    onChange={(e) => setItemTitle(e.target.value)}
                    placeholder="e.g. Engine Oil & Filter"
                    className="w-full h-10 px-3 rounded-lg bg-[#EBE7DF]/70 dark:bg-[#181A18] border border-[#D4CEC2] dark:border-[#343A35] text-sm text-[#1A1D1A] dark:text-[#F2EFE9]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-[#555B55] dark:text-[#9FA6A0] mb-1">
                    Expense Category
                  </label>
                  <select
                    value={itemSubCategory}
                    onChange={(e) => setItemSubCategory(e.target.value)}
                    className="w-full h-10 px-3 rounded-lg bg-[#EBE7DF]/70 dark:bg-[#181A18] border border-[#D4CEC2] dark:border-[#343A35] text-sm text-[#1A1D1A] dark:text-[#F2EFE9]"
                  >
                    {MAINTENANCE_SUBCATEGORIES.map((cat) => (
                      <option key={cat} value={cat}>
                        {cat}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="flex items-end pb-2">
                  <label className="inline-flex items-center gap-2 text-xs font-medium text-[#1A1D1A] dark:text-[#F2EFE9] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={itemEnabled}
                      onChange={(e) => setItemEnabled(e.target.checked)}
                      className="rounded border-[#D4CEC2] accent-[#C96F43]"
                    />
                    Active in schedule & alerts
                  </label>
                </div>

                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-[#555B55] dark:text-[#9FA6A0] mb-1">
                    Schedule Rule
                  </label>
                  <select
                    value={itemTriggerMode}
                    onChange={(e) =>
                      setItemTriggerMode(e.target.value as MaintenanceTriggerMode)
                    }
                    className="w-full h-10 px-3 rounded-lg bg-[#EBE7DF]/70 dark:bg-[#181A18] border border-[#D4CEC2] dark:border-[#343A35] text-sm text-[#1A1D1A] dark:text-[#F2EFE9]"
                  >
                    {MAINTENANCE_TRIGGER_MODES.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.label}
                      </option>
                    ))}
                  </select>
                  <p className="text-[11px] text-[#555B55] dark:text-[#9FA6A0] mt-1">
                    {itemTriggerMode === 'distance_only'
                      ? 'Evaluated strictly by odometer km; calendar due dates are ignored (estimated pace date is shown for reference only).'
                      : itemTriggerMode === 'time_only'
                      ? 'Evaluated strictly by calendar months; odometer distance is ignored.'
                      : 'Alerts trigger when either the odometer km or calendar months limit is reached first.'}
                  </p>
                </div>

                <div>
                  <label className="block text-xs font-medium text-[#555B55] dark:text-[#9FA6A0] mb-1">
                    Interval Distance (km)
                  </label>
                  <input
                    type="number"
                    min="1"
                    step="1"
                    value={itemIntervalKm}
                    onChange={(e) => setItemIntervalKm(e.target.value)}
                    placeholder={itemTriggerMode === 'time_only' ? 'Ignored (time only)' : 'e.g. 8000'}
                    className="w-full h-10 px-3 rounded-lg bg-[#EBE7DF]/70 dark:bg-[#181A18] border border-[#D4CEC2] dark:border-[#343A35] text-sm font-mono tabular-nums text-[#1A1D1A] dark:text-[#F2EFE9]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-[#555B55] dark:text-[#9FA6A0] mb-1">
                    Interval Time (months)
                  </label>
                  <input
                    type="number"
                    min="1"
                    max="240"
                    step="1"
                    value={itemIntervalMonths}
                    onChange={(e) => setItemIntervalMonths(e.target.value)}
                    placeholder={itemTriggerMode === 'distance_only' ? 'Optional / ignored' : 'e.g. 6'}
                    className="w-full h-10 px-3 rounded-lg bg-[#EBE7DF]/70 dark:bg-[#181A18] border border-[#D4CEC2] dark:border-[#343A35] text-sm font-mono tabular-nums text-[#1A1D1A] dark:text-[#F2EFE9]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-[#555B55] dark:text-[#9FA6A0] mb-1">
                    Last Done Odometer (optional baseline)
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="1"
                    value={itemLastDoneOdo}
                    onChange={(e) => setItemLastDoneOdo(e.target.value)}
                    placeholder={`e.g. ${Math.max(0, latestOdometer - 2000)}`}
                    className="w-full h-10 px-3 rounded-lg bg-[#EBE7DF]/70 dark:bg-[#181A18] border border-[#D4CEC2] dark:border-[#343A35] text-sm font-mono tabular-nums text-[#1A1D1A] dark:text-[#F2EFE9]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-[#555B55] dark:text-[#9FA6A0] mb-1">
                    Last Done Date (optional baseline)
                  </label>
                  <IsoDateInput
                    value={itemLastDoneDate}
                    onChange={setItemLastDoneDate}
                    ariaLabel="Last performed date"
                    className="w-full h-10 px-3 rounded-lg bg-[#EBE7DF]/70 dark:bg-[#181A18] border border-[#D4CEC2] dark:border-[#343A35] text-sm text-[#1A1D1A] dark:text-[#F2EFE9]"
                  />
                </div>

                {/* Explicit User Overrides */}
                <div className="sm:col-span-2 pt-2 border-t border-[#D4CEC2]/70 dark:border-[#343A35]/70 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-[#1A1D1A] dark:text-[#F2EFE9]">
                      User Due Overrides (Optional)
                    </span>
                    {(itemOverrideNextOdo || itemOverrideNextDate) && (
                      <button
                        type="button"
                        onClick={() => {
                          setItemOverrideNextOdo('');
                          setItemOverrideNextDate('');
                        }}
                        className="text-[11px] font-medium text-[#C96F43] hover:underline"
                      >
                        Clear Overrides
                      </button>
                    )}
                  </div>
                  <p className="text-[11px] text-[#555B55] dark:text-[#9FA6A0]">
                    Explicitly pin the next due odometer or date. Overrides take top priority over
                    automatic interval calculations until cleared or logged done.
                  </p>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-medium text-[#555B55] dark:text-[#9FA6A0] mb-1">
                        Override Next Due Odometer (km)
                      </label>
                      <input
                        type="number"
                        min="1"
                        step="1"
                        value={itemOverrideNextOdo}
                        onChange={(e) => setItemOverrideNextOdo(e.target.value)}
                        placeholder="Auto-calculated if blank"
                        className="w-full h-10 px-3 rounded-lg bg-[#EBE7DF]/70 dark:bg-[#181A18] border border-[#D4CEC2] dark:border-[#343A35] text-sm font-mono tabular-nums text-[#1A1D1A] dark:text-[#F2EFE9]"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-[#555B55] dark:text-[#9FA6A0] mb-1">
                        Override Next Due Date
                      </label>
                      <IsoDateInput
                        value={itemOverrideNextDate}
                        onChange={setItemOverrideNextDate}
                        ariaLabel="Override next due date"
                        className="w-full h-10 px-3 rounded-lg bg-[#EBE7DF]/70 dark:bg-[#181A18] border border-[#D4CEC2] dark:border-[#343A35] text-sm text-[#1A1D1A] dark:text-[#F2EFE9]"
                      />
                    </div>
                  </div>
                </div>

                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-[#555B55] dark:text-[#9FA6A0] mb-1">
                    Auto-Match Keywords (comma-separated)
                  </label>
                  <input
                    type="text"
                    maxLength={240}
                    value={itemKeywords}
                    onChange={(e) => setItemKeywords(e.target.value)}
                    placeholder="e.g. oil, 0w-20, oil filter"
                    className="w-full h-10 px-3 rounded-lg bg-[#EBE7DF]/70 dark:bg-[#181A18] border border-[#D4CEC2] dark:border-[#343A35] text-xs font-mono text-[#1A1D1A] dark:text-[#F2EFE9]"
                  />
                  <p className="text-[11px] text-[#555B55] dark:text-[#9FA6A0] mt-1">
                    Matches maintenance log notes, vendor, or subcategory to automatically reset the countdown.
                  </p>
                </div>

                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-[#555B55] dark:text-[#9FA6A0] mb-1">
                    Notes / Spec
                  </label>
                  <textarea
                    rows={2}
                    maxLength={500}
                    value={itemNotes}
                    onChange={(e) => setItemNotes(e.target.value)}
                    placeholder="Fluid spec, torque value, or dealer notes..."
                    className="w-full px-3 py-2 rounded-lg bg-[#EBE7DF]/70 dark:bg-[#181A18] border border-[#D4CEC2] dark:border-[#343A35] text-xs text-[#1A1D1A] dark:text-[#F2EFE9]"
                  />
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[#D4CEC2]/70 dark:border-[#343A35]/70">
                <div className="flex items-center gap-2">
                  {editingItem && (
                    <button
                      type="button"
                      onClick={async () => {
                        await removeMaintenancePlanItem(editingItem.id);
                        setItemModalOpen(false);
                      }}
                      className="min-h-[38px] px-3 py-2 rounded-lg text-xs font-semibold text-[#B8432E] dark:text-[#F07E68] hover:bg-[#B8432E]/10 inline-flex items-center gap-1.5"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      Delete
                    </button>
                  )}
                  {editingItem && findPresetDefaultForItem(editingItem) && (
                    <button
                      type="button"
                      onClick={() => {
                        const def = findPresetDefaultForItem(editingItem);
                        if (!def) return;
                        setItemTriggerMode(resolveMaintenanceTriggerMode(def));
                        setItemIntervalKm(def.intervalKm ? String(def.intervalKm) : '');
                        setItemIntervalMonths(def.intervalMonths ? String(def.intervalMonths) : '');
                        setItemOverrideNextOdo('');
                        setItemOverrideNextDate('');
                        setItemEnabled(true);
                      }}
                      className="min-h-[38px] px-3 py-2 rounded-lg text-xs font-medium text-[#555B55] dark:text-[#9FA6A0] hover:text-[#C96F43] inline-flex items-center gap-1"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      Reset Default
                    </button>
                  )}
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setItemModalOpen(false)}
                    className="min-h-[38px] px-4 py-2 rounded-lg border border-[#D4CEC2] dark:border-[#343A35] text-xs font-medium text-[#555B55] dark:text-[#9FA6A0]"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={savingItem}
                    className="min-h-[38px] px-4 py-2 rounded-lg bg-[#C96F43] hover:bg-[#B05B32] disabled:opacity-60 text-white text-xs font-semibold"
                  >
                    {savingItem ? 'Saving…' : editingItem ? 'Save Changes' : 'Add Interval'}
                  </button>
                </div>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL 3: Quick Log Completed Service from Plan */}
      {logServiceTarget && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="log-service-modal-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4"
        >
          <div className="w-full max-w-lg max-h-[90vh] flex flex-col rounded-xl bg-[#F7F5F0] dark:bg-[#242825] border border-[#D4CEC2] dark:border-[#343A35] shadow-xl overflow-hidden">
            <div className="px-5 py-4 border-b border-[#D4CEC2] dark:border-[#343A35] flex items-center justify-between gap-3">
              <div>
                <h2
                  id="log-service-modal-title"
                  className="text-base font-semibold text-[#1A1D1A] dark:text-[#F2EFE9]"
                >
                  Log Completed Service
                </h2>
                <p className="text-xs text-[#555B55] dark:text-[#9FA6A0] mt-0.5">
                  {selectedVehicle.name} · {logServiceTarget.item.title}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setLogServiceTarget(null)}
                aria-label="Close modal"
                className="p-2 rounded-lg text-[#555B55] dark:text-[#9FA6A0] hover:bg-[#EBE7DF] dark:hover:bg-[#181A18]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveCompletedService} className="p-5 overflow-y-auto space-y-4">
              {svcError && (
                <div className="rounded-lg bg-[#C96F43]/15 border border-[#C96F43]/40 px-3 py-2 text-xs font-medium text-[#B8432E] dark:text-[#F07E68]">
                  {svcError}
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label className="block text-xs font-medium text-[#555B55] dark:text-[#9FA6A0] mb-1">
                    Service Date
                  </label>
                  <IsoDateInput
                    required
                    value={svcDate}
                    onChange={(val) => {
                      setSvcDate(val);
                      handleLogServiceOdoOrDateChange(svcOdometer, val);
                    }}
                    ariaLabel="Service date"
                    className="w-full h-10 px-3 rounded-lg bg-[#EBE7DF]/70 dark:bg-[#181A18] border border-[#D4CEC2] dark:border-[#343A35] text-sm text-[#1A1D1A] dark:text-[#F2EFE9]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-[#555B55] dark:text-[#9FA6A0] mb-1">
                    Odometer (km)
                  </label>
                  <input
                    type="number"
                    required
                    min="0"
                    step="1"
                    value={svcOdometer}
                    onChange={(e) => {
                      setSvcOdometer(e.target.value);
                      handleLogServiceOdoOrDateChange(e.target.value, svcDate);
                    }}
                    className="w-full h-10 px-3 rounded-lg bg-[#EBE7DF]/70 dark:bg-[#181A18] border border-[#D4CEC2] dark:border-[#343A35] text-sm font-mono tabular-nums text-[#1A1D1A] dark:text-[#F2EFE9]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-[#555B55] dark:text-[#9FA6A0] mb-1">
                    Total Cost ({svcCurrency})
                  </label>
                  <div className="flex gap-1.5">
                    <input
                      type="number"
                      required
                      min="0"
                      step="0.01"
                      value={svcCost}
                      onChange={(e) => setSvcCost(e.target.value)}
                      placeholder="0.00"
                      className="flex-1 min-w-0 h-10 px-3 rounded-lg bg-[#EBE7DF]/70 dark:bg-[#181A18] border border-[#D4CEC2] dark:border-[#343A35] text-sm font-mono tabular-nums text-[#1A1D1A] dark:text-[#F2EFE9]"
                    />
                    <select
                      value={svcCurrency}
                      onChange={(e) => setSvcCurrency(e.target.value as CurrencyCode)}
                      className="h-10 px-2 rounded-lg bg-[#EBE7DF]/70 dark:bg-[#181A18] border border-[#D4CEC2] dark:border-[#343A35] text-xs font-mono text-[#1A1D1A] dark:text-[#F2EFE9]"
                    >
                      <option value="CAD">CAD</option>
                      <option value="USD">USD</option>
                    </select>
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-medium text-[#555B55] dark:text-[#9FA6A0] mb-1">
                    Vendor / Shop
                  </label>
                  <input
                    type="text"
                    maxLength={100}
                    value={svcVendor}
                    onChange={(e) => setSvcVendor(e.target.value)}
                    placeholder="e.g. Toyota Service or DIY"
                    className="w-full h-10 px-3 rounded-lg bg-[#EBE7DF]/70 dark:bg-[#181A18] border border-[#D4CEC2] dark:border-[#343A35] text-sm text-[#1A1D1A] dark:text-[#F2EFE9]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-[#555B55] dark:text-[#9FA6A0] mb-1">
                    Next Service Due Odometer (km)
                  </label>
                  <input
                    type="number"
                    min="1"
                    step="1"
                    value={svcNextDueOdo}
                    onChange={(e) => setSvcNextDueOdo(e.target.value)}
                    className="w-full h-10 px-3 rounded-lg bg-[#EBE7DF]/70 dark:bg-[#181A18] border border-[#D4CEC2] dark:border-[#343A35] text-sm font-mono tabular-nums text-[#1A1D1A] dark:text-[#F2EFE9]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-[#555B55] dark:text-[#9FA6A0] mb-1">
                    Next Service Due Date
                  </label>
                  <IsoDateInput
                    value={svcNextDueDate}
                    onChange={setSvcNextDueDate}
                    ariaLabel="Next service due date"
                    className="w-full h-10 px-3 rounded-lg bg-[#EBE7DF]/70 dark:bg-[#181A18] border border-[#D4CEC2] dark:border-[#343A35] text-sm text-[#1A1D1A] dark:text-[#F2EFE9]"
                  />
                </div>

                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-[#555B55] dark:text-[#9FA6A0] mb-1">
                    Warranty Expiration Date (optional)
                  </label>
                  <IsoDateInput
                    value={svcWarrantyExpires}
                    onChange={setSvcWarrantyExpires}
                    ariaLabel="Warranty expiration date"
                    className="w-full h-10 px-3 rounded-lg bg-[#EBE7DF]/70 dark:bg-[#181A18] border border-[#D4CEC2] dark:border-[#343A35] text-sm text-[#1A1D1A] dark:text-[#F2EFE9]"
                  />
                </div>

                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-[#555B55] dark:text-[#9FA6A0] mb-1">
                    Service Notes
                  </label>
                  <textarea
                    rows={2}
                    maxLength={500}
                    value={svcNotes}
                    onChange={(e) => setSvcNotes(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg bg-[#EBE7DF]/70 dark:bg-[#181A18] border border-[#D4CEC2] dark:border-[#343A35] text-xs text-[#1A1D1A] dark:text-[#F2EFE9]"
                  />
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-[#D4CEC2]/70 dark:border-[#343A35]/70">
                <button
                  type="button"
                  onClick={() => setLogServiceTarget(null)}
                  className="min-h-[38px] px-4 py-2 rounded-lg border border-[#D4CEC2] dark:border-[#343A35] text-xs font-medium text-[#555B55] dark:text-[#9FA6A0]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingSvc}
                  className="min-h-[38px] px-4 py-2 rounded-lg bg-[#C96F43] hover:bg-[#B05B32] disabled:opacity-60 text-white text-xs font-semibold inline-flex items-center gap-1.5"
                >
                  <CalendarClock className="w-3.5 h-3.5" />
                  {savingSvc ? 'Recording…' : 'Save Service & Reset Interval'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL 4: Edit Vehicle Purchase & Ownership Info */}
      {purchaseModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="purchase-modal-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4"
        >
          <div className="w-full max-w-lg max-h-[90vh] flex flex-col rounded-xl bg-[#F7F5F0] dark:bg-[#242825] border border-[#D4CEC2] dark:border-[#343A35] shadow-xl overflow-hidden">
            <div className="px-5 py-4 border-b border-[#D4CEC2] dark:border-[#343A35] flex items-center justify-between gap-3">
              <div>
                <h2
                  id="purchase-modal-title"
                  className="text-base font-semibold text-[#1A1D1A] dark:text-[#F2EFE9]"
                >
                  Purchase &amp; Ownership Details
                </h2>
                <p className="text-xs text-[#555B55] dark:text-[#9FA6A0] mt-0.5">
                  {selectedVehicle.name}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPurchaseModalOpen(false)}
                aria-label="Close modal"
                className="p-2 rounded-lg text-[#555B55] dark:text-[#9FA6A0] hover:bg-[#EBE7DF] dark:hover:bg-[#181A18]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSavePurchaseInfo} className="p-5 overflow-y-auto space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label className="block text-xs font-medium text-[#555B55] dark:text-[#9FA6A0] mb-1">
                    Purchase Date (yyyy-mm-dd)
                  </label>
                  <IsoDateInput
                    value={pDate}
                    onChange={(val) => {
                      setPDate(val);
                      if (!pOdoDate && val) setPOdoDate(val);
                    }}
                    ariaLabel="Purchase date"
                    className="w-full h-10 px-3 rounded-lg bg-[#EBE7DF]/70 dark:bg-[#181A18] border border-[#D4CEC2] dark:border-[#343A35] text-sm text-[#1A1D1A] dark:text-[#F2EFE9]"
                  />
                </div>

                <div>
                  <div className="flex items-center justify-between gap-2 mb-1">
                    <label className="text-xs font-medium text-[#555B55] dark:text-[#9FA6A0]">
                      Purchase Price
                    </label>
                    <div className="inline-flex rounded bg-[#E3DED4] dark:bg-[#1E211F] p-0.5">
                      {CURRENCY_CODES.map((code) => (
                        <button
                          key={code}
                          type="button"
                          onClick={() => setPCurrency(code)}
                          className={`px-1.5 py-0.5 rounded text-[10px] font-mono font-semibold ${
                            pCurrency === code
                              ? 'bg-[#F7F5F0] dark:bg-[#242825] text-[#1A1D1A] dark:text-[#F2EFE9]'
                              : 'text-[#555B55] dark:text-[#9FA6A0]'
                          }`}
                        >
                          {code}
                        </button>
                      ))}
                    </div>
                  </div>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    placeholder="e.g. 68950"
                    value={pPrice}
                    onChange={(e) => setPPrice(e.target.value)}
                    className="w-full h-10 px-3 rounded-lg bg-[#EBE7DF]/70 dark:bg-[#181A18] border border-[#D4CEC2] dark:border-[#343A35] text-sm font-mono tabular-nums text-[#1A1D1A] dark:text-[#F2EFE9]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-[#555B55] dark:text-[#9FA6A0] mb-1">
                    Purchase / Starting Odometer (km)
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="1"
                    value={pOdo}
                    onChange={(e) => setPOdo(e.target.value)}
                    className="w-full h-10 px-3 rounded-lg bg-[#EBE7DF]/70 dark:bg-[#181A18] border border-[#D4CEC2] dark:border-[#343A35] text-sm font-mono tabular-nums text-[#1A1D1A] dark:text-[#F2EFE9]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-[#555B55] dark:text-[#9FA6A0] mb-1">
                    Starting Odometer Date
                  </label>
                  <IsoDateInput
                    value={pOdoDate}
                    onChange={setPOdoDate}
                    ariaLabel="Starting odometer baseline date"
                    className="w-full h-10 px-3 rounded-lg bg-[#EBE7DF]/70 dark:bg-[#181A18] border border-[#D4CEC2] dark:border-[#343A35] text-sm text-[#1A1D1A] dark:text-[#F2EFE9]"
                  />
                </div>

                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-[#555B55] dark:text-[#9FA6A0] mb-1">
                    Dealer / Private Seller
                  </label>
                  <input
                    type="text"
                    maxLength={100}
                    placeholder="e.g. OpenRoad Toyota or Private Sale"
                    value={pDealer}
                    onChange={(e) => setPDealer(e.target.value)}
                    className="w-full h-10 px-3 rounded-lg bg-[#EBE7DF]/70 dark:bg-[#181A18] border border-[#D4CEC2] dark:border-[#343A35] text-sm text-[#1A1D1A] dark:text-[#F2EFE9]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-[#555B55] dark:text-[#9FA6A0] mb-1">
                    VIN
                  </label>
                  <input
                    type="text"
                    maxLength={24}
                    placeholder="17-character VIN"
                    value={pVin}
                    onChange={(e) => setPVin(e.target.value.toUpperCase())}
                    className="w-full h-10 px-3 rounded-lg bg-[#EBE7DF]/70 dark:bg-[#181A18] border border-[#D4CEC2] dark:border-[#343A35] text-sm font-mono uppercase text-[#1A1D1A] dark:text-[#F2EFE9]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-[#555B55] dark:text-[#9FA6A0] mb-1">
                    License Plate
                  </label>
                  <input
                    type="text"
                    maxLength={20}
                    placeholder="e.g. TRD-26T"
                    value={pPlate}
                    onChange={(e) => setPPlate(e.target.value.toUpperCase())}
                    className="w-full h-10 px-3 rounded-lg bg-[#EBE7DF]/70 dark:bg-[#181A18] border border-[#D4CEC2] dark:border-[#343A35] text-sm font-mono uppercase text-[#1A1D1A] dark:text-[#F2EFE9]"
                  />
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-[#D4CEC2]/70 dark:border-[#343A35]/70">
                <button
                  type="button"
                  onClick={() => setPurchaseModalOpen(false)}
                  className="min-h-[38px] px-4 py-2 rounded-lg border border-[#D4CEC2] dark:border-[#343A35] text-xs font-medium text-[#555B55] dark:text-[#9FA6A0]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingPurchase}
                  className="min-h-[38px] px-4 py-2 rounded-lg bg-[#C96F43] hover:bg-[#B05B32] disabled:opacity-60 text-white text-xs font-semibold"
                >
                  {savingPurchase ? 'Saving…' : 'Save Purchase Info'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
