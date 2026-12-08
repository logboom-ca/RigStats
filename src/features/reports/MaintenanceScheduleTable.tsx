import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  CalendarClock,
  Check,
  CheckCircle2,
  Clock,
  Edit3,
  History,
  Pencil,
  RotateCcw,
  Search,
  Trash2,
  Wrench,
  X,
} from 'lucide-react';
import {
  formatMaintenanceSubCategory,
  getDefaultSubCategoryForType,
  getMaintenanceFlatSubCategories,
  getMaintenanceSystemsForAsset,
} from '../../data/expenseTaxonomy';
import {
  MAINTENANCE_TRIGGER_MODES,
  resolveMaintenanceTriggerMode,
  type CurrencyCode,
  type Expense,
  type ExpenseDraft,
  type MaintenancePlanItem,
  type MaintenancePlanItemDraft,
  type MaintenancePlanItemStatus,
  type MaintenancePlanPreset,
  type MaintenanceTriggerMode,
  type Vehicle,
} from '../../types';
import {
  MANUFACTURER_MAINTENANCE_PRESETS,
  getMaintenancePresetsForVehicle,
  getToyotaDutyPair,
  isPresetRecommendedForVehicle,
  suggestPresetForVehicle,
} from '../../data/maintenancePresets';
import {
  addMonthsToIsoDate,
  formatNumber,
  getMaintenanceItemMatchedTransactions,
} from '../../utils/calculations';
import { IsoDateInput } from '../../components/IsoDateInput';
import { AccessibleModal } from '../../components/ui/AccessibleModal';
import type { PlanSummaryCounts } from './VehicleCostSummaryCards';
import { MaintenanceItemHistoryDrawer } from './MaintenanceItemHistoryDrawer';

type PlanStatusFilter = 'all' | 'attention' | 'ok';

interface PlanRowOverrideDraft {
  triggerMode: MaintenanceTriggerMode;
  intervalKm: string;
  intervalMonths: string;
  overrideNextDueOdometer: string;
  overrideNextDueDate: string;
  isEnabled: boolean;
}

interface MaintenanceScheduleTableProps {
  selectedVehicle: Vehicle;
  todayIso: string;
  latestOdometer: number;
  driverDisplayName: string;
  vehiclePlanItems: MaintenancePlanItem[];
  planStatuses: MaintenancePlanItemStatus[];
  vehicleMaintenanceHistory: Expense[];
  excludedFallbackByPlanId: Record<string, string[]>;
  summaryCounts: PlanSummaryCounts;
  activePresetId: string | null;
  presetModalOpen: boolean;
  onOpenPresetModal: () => void;
  onClosePresetModal: () => void;
  addItemRequestSeq: number;
  onAddExpense: (expense: ExpenseDraft) => Promise<string | void>;
  onEditExpense?: (expense: Expense) => void;
  onUnlinkMaintenanceTransaction: (
    planItemId: string,
    expense: Expense,
    matchKind: 'explicit' | 'fallback'
  ) => Promise<void> | void;
  onLogReplacement?: (item: MaintenancePlanItem) => void;
  onAddMaintenancePlanItem: (item: MaintenancePlanItemDraft) => Promise<string | void>;
  onEditMaintenancePlanItem: (
    id: string,
    patch: Partial<MaintenancePlanItem>
  ) => Promise<void>;
  onRemoveMaintenancePlanItem: (id: string) => Promise<void>;
  onApplyMaintenancePreset: (
    vehicleId: string,
    preset: MaintenancePlanPreset,
    options?: { replaceExisting?: boolean; preserveCustomItems?: boolean }
  ) => Promise<number | void>;
}

export const MaintenanceScheduleTable: React.FC<MaintenanceScheduleTableProps> = ({
  selectedVehicle,
  todayIso,
  latestOdometer,
  driverDisplayName,
  vehiclePlanItems,
  planStatuses,
  vehicleMaintenanceHistory,
  excludedFallbackByPlanId,
  summaryCounts,
  activePresetId,
  presetModalOpen,
  onOpenPresetModal,
  onClosePresetModal,
  addItemRequestSeq,
  onAddExpense,
  onEditExpense,
  onUnlinkMaintenanceTransaction,
  onLogReplacement,
  onAddMaintenancePlanItem,
  onEditMaintenancePlanItem,
  onRemoveMaintenancePlanItem,
  onApplyMaintenancePreset,
}) => {
  // Bulk selection state
  const [selectedPlanIds, setSelectedPlanIds] = useState<Set<string>>(new Set());
  const [confirmBulkDelete, setConfirmBulkDelete] = useState(false);
  const [runningBulkAction, setRunningBulkAction] = useState(false);
  const selectAllRef = useRef<HTMLInputElement | null>(null);
  const editSelectAllRef = useRef<HTMLInputElement | null>(null);

  const [statusFilter, setStatusFilter] = useState<PlanStatusFilter>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [showDisabled, setShowDisabled] = useState(false);

  // Modals & Inline Edit Plan Mode
  const [replaceOnPreset, setReplaceOnPreset] = useState(true);
  const [itemModalOpen, setItemModalOpen] = useState(false);
  const [editingItem, setEditingItem] = useState<MaintenancePlanItem | null>(null);
  const [logServiceTarget, setLogServiceTarget] = useState<MaintenancePlanItemStatus | null>(null);
  const [historyTargetItemId, setHistoryTargetItemId] = useState<string | null>(null);

  // Inline Plan Override Editor State
  const [editPlanMode, setEditPlanMode] = useState(false);
  const [planDrafts, setPlanDrafts] = useState<Record<string, PlanRowOverrideDraft>>({});
  const [savingBulkPlan, setSavingBulkPlan] = useState(false);
  const [bulkPlanError, setBulkPlanError] = useState('');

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
  const [svcDate, setSvcDate] = useState(todayIso);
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

  const isTrailer = selectedVehicle.vehicleType === 'trailer';
  const availablePresets = useMemo(
    () => getMaintenancePresetsForVehicle(selectedVehicle),
    [selectedVehicle]
  );
  const assetMaintenanceSystems = useMemo(
    () => getMaintenanceSystemsForAsset(selectedVehicle),
    [selectedVehicle]
  );
  const assetFlatSubCategories = useMemo(
    () => getMaintenanceFlatSubCategories(selectedVehicle),
    [selectedVehicle]
  );

  const suggestedPreset = useMemo(
    () => suggestPresetForVehicle(selectedVehicle),
    [selectedVehicle]
  );

  const toyotaDutyPair = useMemo(
    () => getToyotaDutyPair(selectedVehicle, activePresetId),
    [selectedVehicle, activePresetId]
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

  const matchedTransactionsByPlanId = useMemo(() => {
    const map = new Map<string, ReturnType<typeof getMaintenanceItemMatchedTransactions>>();
    for (const ps of planStatuses) {
      map.set(
        ps.item.id,
        getMaintenanceItemMatchedTransactions(
          ps.item,
          vehicleMaintenanceHistory,
          excludedFallbackByPlanId[ps.item.id]
        )
      );
    }
    return map;
  }, [planStatuses, vehicleMaintenanceHistory, excludedFallbackByPlanId]);

  const activeHistoryStatus = useMemo(
    () =>
      historyTargetItemId
        ? planStatuses.find((ps) => ps.item.id === historyTargetItemId) || null
        : null,
    [historyTargetItemId, planStatuses]
  );

  // Reset inline edit mode & selection when switching vehicles
  useEffect(() => {
    setEditPlanMode(false);
    setPlanDrafts({});
    setBulkPlanError('');
    setSelectedPlanIds(new Set());
    setConfirmBulkDelete(false);
    setHistoryTargetItemId(null);
  }, [selectedVehicle.id]);

  // Open Add Interval modal when triggered from ReportExportPanel
  const prevAddSeqRef = useRef(addItemRequestSeq);
  useEffect(() => {
    if (addItemRequestSeq !== prevAddSeqRef.current) {
      prevAddSeqRef.current = addItemRequestSeq;
      openAddItemModal();
    }
  }, [addItemRequestSeq]);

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

  const findPresetDefaultForItem = (item: MaintenancePlanItem) => {
    if (!item.presetId) return null;
    const preset = MANUFACTURER_MAINTENANCE_PRESETS.find((p) => p.id === item.presetId);
    if (!preset) return null;
    return (
      preset.items.find((tpl) => tpl.title.toLowerCase() === item.title.toLowerCase()) || null
    );
  };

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
        await onEditMaintenancePlanItem(id, { isEnabled: enable });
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
        await onRemoveMaintenancePlanItem(id);
      }
      setSelectedPlanIds(new Set());
      setConfirmBulkDelete(false);
    } finally {
      setRunningBulkAction(false);
    }
  };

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
        setBulkPlanError(`"${item.title}" uses Time Only and needs a time interval (months).`);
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
        await onEditMaintenancePlanItem(u.id, u.patch);
      }
      setEditPlanMode(false);
    } finally {
      setSavingBulkPlan(false);
    }
  };

  function openAddItemModal() {
    setEditingItem(null);
    setItemTitle('');
    setItemSubCategory(getDefaultSubCategoryForType('maintenance', selectedVehicle));
    setItemTriggerMode('whichever_first');
    setItemIntervalKm(isTrailer ? '15000' : '8000');
    setItemIntervalMonths(isTrailer ? '12' : '6');
    setItemLastDoneOdo('');
    setItemLastDoneDate('');
    setItemOverrideNextOdo('');
    setItemOverrideNextDate('');
    setItemKeywords('');
    setItemNotes('');
    setItemEnabled(true);
    setItemError('');
    setItemModalOpen(true);
  }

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
        await onEditMaintenancePlanItem(editingItem.id, payload);
      } else {
        await onAddMaintenancePlanItem(payload);
      }
      setItemModalOpen(false);
    } finally {
      setSavingItem(false);
    }
  };

  const openLogServiceModal = (ps: MaintenancePlanItemStatus) => {
    const odo = latestOdometer > 0 ? latestOdometer : selectedVehicle.initialOdometer || 0;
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
        ? addMonthsToIsoDate(todayIso, ps.item.intervalMonths) || ''
        : '';

    setLogServiceTarget(ps);
    setSvcDate(todayIso);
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
    if (!logServiceTarget) return;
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
      await onAddExpense({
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
        maintenancePlanIds: [logServiceTarget.item.id],
      });

      await onEditMaintenancePlanItem(logServiceTarget.item.id, {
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
    await onApplyMaintenancePreset(selectedVehicle.id, preset, {
      replaceExisting: options?.replaceExisting ?? replaceOnPreset,
      preserveCustomItems: options?.preserveCustomItems ?? false,
    });
    onClosePresetModal();
  };

  return (
    <>
      <section
        aria-label="Manufacturer maintenance plan schedule"
        className="min-w-0 max-w-full rounded-xl bg-[#F7F5F0] dark:bg-[#242825] border border-[#D4CEC2] dark:border-[#343A35] p-4 sm:p-5 space-y-4"
      >
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 min-w-0 max-w-full">
          <div className="space-y-1.5 min-w-0 max-w-full">
            <div>
              <h2 className="text-base font-semibold text-[#1A1D1A] dark:text-[#F2EFE9]">
                {isTrailer
                  ? 'Trailer Maintenance Schedule'
                  : 'Manufacturer Recommended Maintenance Schedule'}
              </h2>
              <p className="text-xs text-[#555B55] dark:text-[#9FA6A0] mt-0.5">
                {isTrailer
                  ? 'Automatically matched against logged trailer maintenance expenses & towed mileage'
                  : 'Automatically matched against your logged maintenance expenses & tire rotations'}
              </p>
            </div>

            {toyotaDutyPair && vehiclePlanItems.length > 0 && !editPlanMode && (
              <div className="print:hidden flex flex-col sm:flex-row sm:flex-wrap sm:items-center gap-1.5 sm:gap-2 pt-0.5 min-w-0 max-w-full">
                <span className="text-[11px] font-semibold uppercase tracking-wide text-[#555B55] dark:text-[#9FA6A0]">
                  Toyota Service Duty:
                </span>
                <div
                  role="group"
                  aria-label="Toyota manufacturer schedule duty level"
                  className="grid grid-cols-2 gap-1.5 w-full sm:w-auto sm:inline-flex sm:items-center sm:gap-1 p-1 sm:p-0.5 rounded-lg bg-[#E3DED4] dark:bg-[#1E211F]"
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
                    className={`min-h-[38px] sm:min-h-[30px] px-2 sm:px-2.5 py-1.5 sm:py-1 rounded-md text-xs leading-tight text-center font-medium transition-colors whitespace-normal sm:whitespace-nowrap ${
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
                    className={`min-h-[38px] sm:min-h-[30px] px-2 sm:px-2.5 py-1.5 sm:py-1 rounded-md text-xs leading-tight text-center font-medium transition-colors whitespace-normal sm:whitespace-nowrap ${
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
            <div className="print:hidden flex flex-wrap items-center gap-2 min-w-0 max-w-full">
              {!editPlanMode ? (
                <>
                  <div className="flex flex-wrap items-center gap-1.5 w-full sm:w-auto p-1 rounded-lg bg-[#E3DED4] dark:bg-[#1E211F] max-w-full">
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
                        className={`min-h-[36px] sm:min-h-[32px] px-2.5 py-1 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                          statusFilter === tab.id
                            ? 'bg-[#F7F5F0] dark:bg-[#242825] text-[#1A1D1A] dark:text-[#F2EFE9] shadow-xs font-semibold'
                            : 'text-[#555B55] dark:text-[#9FA6A0] hover:text-[#1A1D1A] dark:hover:text-[#F2EFE9]'
                        }`}
                      >
                        {tab.label}
                      </button>
                    ))}
                  </div>

                  <div className="relative flex-1 sm:flex-initial min-w-0 w-full sm:w-auto sm:min-w-[160px]">
                    <Search className="w-3.5 h-3.5 text-[#555B55] dark:text-[#9FA6A0] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="text"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      placeholder="Filter services..."
                      aria-label="Filter maintenance services"
                      className="w-full h-10 sm:h-9 pl-8 pr-3 rounded-lg bg-[#EBE7DF]/70 dark:bg-[#181A18] border border-[#D4CEC2] dark:border-[#343A35] text-xs text-[#1A1D1A] dark:text-[#F2EFE9] placeholder:text-[#555B55]/70 dark:placeholder:text-[#9FA6A0]/70 focus:outline-none focus:border-[#C96F43]"
                    />
                  </div>

                  {planStatuses.some((s) => !s.item.isEnabled) && (
                    <label className="inline-flex items-center gap-1.5 text-xs text-[#555B55] dark:text-[#9FA6A0] cursor-pointer whitespace-nowrap min-h-[36px]">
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
                    className="min-h-[44px] sm:min-h-[36px] px-3 py-1.5 rounded-lg border border-[#D4CEC2] dark:border-[#343A35] bg-[#EBE7DF]/70 dark:bg-[#181A18] hover:border-[#C96F43] text-xs font-semibold text-[#1A1D1A] dark:text-[#F2EFE9] inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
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
                    className="min-h-[44px] sm:min-h-[36px] px-3 py-1.5 rounded-lg border border-[#D4CEC2] dark:border-[#343A35] text-xs font-medium text-[#555B55] dark:text-[#9FA6A0] whitespace-nowrap"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    disabled={savingBulkPlan}
                    onClick={() => void handleSaveBulkPlanEdits()}
                    className="min-h-[44px] sm:min-h-[36px] px-3.5 py-1.5 rounded-lg bg-[#C96F43] hover:bg-[#B05B32] disabled:opacity-60 text-white text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap"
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
                className="min-h-[36px] sm:min-h-[32px] px-2.5 rounded-md border border-[#D4CEC2] dark:border-[#343A35] bg-[#F7F5F0] dark:bg-[#242825] font-medium hover:border-[#87968D]"
              >
                Enable Selected
              </button>
              <button
                type="button"
                disabled={runningBulkAction}
                onClick={() => void handleBulkToggleEnabled(false)}
                className="min-h-[36px] sm:min-h-[32px] px-2.5 rounded-md border border-[#D4CEC2] dark:border-[#343A35] bg-[#F7F5F0] dark:bg-[#242825] font-medium hover:border-[#87968D]"
              >
                Pause Selected
              </button>
              {confirmBulkDelete ? (
                <button
                  type="button"
                  disabled={runningBulkAction}
                  onClick={() => void handleBulkDeleteSelected()}
                  className="min-h-[36px] sm:min-h-[32px] px-2.5 rounded-md bg-[#B8432E] text-white font-semibold"
                >
                  Confirm Delete ({selectedPlanIds.size})
                </button>
              ) : (
                <button
                  type="button"
                  disabled={runningBulkAction}
                  onClick={() => setConfirmBulkDelete(true)}
                  className="min-h-[36px] sm:min-h-[32px] px-2.5 rounded-md text-[#B8432E] dark:text-[#F07E68] border border-[#B8432E]/40 hover:bg-[#B8432E]/10 font-semibold"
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
                className="min-h-[36px] sm:min-h-[32px] px-2 text-[#555B55] dark:text-[#9FA6A0] hover:underline"
              >
                Clear
              </button>
            </div>
          </div>
        )}

        {vehiclePlanItems.length === 0 ? (
          <div className="rounded-lg border border-dashed border-[#D4CEC2] dark:border-[#343A35] px-5 py-8 text-center space-y-3">
            <Wrench className="w-7 h-7 text-[#87968D] mx-auto" />
            <div className="space-y-1 max-w-md mx-auto">
              <h3 className="text-sm font-semibold text-[#1A1D1A] dark:text-[#F2EFE9]">
                {isTrailer ? 'No Trailer Maintenance Plan Yet' : 'No Manufacturer Maintenance Plan Yet'}
              </h3>
              <p className="text-xs text-[#555B55] dark:text-[#9FA6A0]">
                {isTrailer
                  ? `Apply a trailer maintenance pack for ${selectedVehicle.name} to track wheel bearings, electric brakes, tire age, hitch hardware${
                      (selectedVehicle.trailerType ?? 'travel') === 'travel'
                        ? ', roof seals, anode rods, and seasonal winterization'
                        : ''
                    }.`
                  : `Apply a factory schedule for your ${selectedVehicle.year} ${selectedVehicle.make} ${selectedVehicle.model} to track distance and time to your next oil change, tire rotation, fluid flushes, and brake service.`}
              </p>
            </div>
            <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
              <button
                type="button"
                onClick={() => void handleApplyPreset(suggestedPreset)}
                className="min-h-[44px] sm:min-h-[40px] px-4 py-2 rounded-lg bg-[#C96F43] hover:bg-[#B05B32] text-white text-xs font-semibold transition-colors whitespace-nowrap"
              >
                Apply {suggestedPreset.name}
              </button>
              {toyotaDutyPair && suggestedPreset.id !== toyotaDutyPair.severe.id && (
                <button
                  type="button"
                  onClick={() => void handleApplyPreset(toyotaDutyPair.severe)}
                  className="min-h-[44px] sm:min-h-[40px] px-4 py-2 rounded-lg border border-[#C96F43] text-[#C96F43] hover:bg-[#C96F43]/10 text-xs font-semibold transition-colors whitespace-nowrap"
                >
                  Apply {toyotaDutyPair.severe.name}
                </button>
              )}
              <button
                type="button"
                onClick={onOpenPresetModal}
                className="min-h-[44px] sm:min-h-[40px] px-4 py-2 rounded-lg border border-[#D4CEC2] dark:border-[#343A35] hover:border-[#87968D] text-xs font-semibold text-[#1A1D1A] dark:text-[#F2EFE9] transition-colors whitespace-nowrap"
              >
                {isTrailer ? 'Browse Trailer Packs' : 'Browse All Plans'}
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
                <label className="inline-flex items-center gap-2 cursor-pointer font-medium min-h-[36px]">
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
                          className="min-h-[36px] px-2 text-[11px] font-medium text-[#C96F43] hover:underline inline-flex items-center gap-1 shrink-0"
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
                            className="w-full h-10 px-2.5 rounded-lg bg-[#EBE7DF]/70 dark:bg-[#181A18] border border-[#D4CEC2] dark:border-[#343A35] text-xs text-[#1A1D1A] dark:text-[#F2EFE9]"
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
                            className="w-full h-10 px-2.5 rounded-lg bg-[#EBE7DF]/70 dark:bg-[#181A18] border border-[#D4CEC2] dark:border-[#343A35] text-xs font-mono tabular-nums"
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
                            className="w-full h-10 px-2.5 rounded-lg bg-[#EBE7DF]/70 dark:bg-[#181A18] border border-[#D4CEC2] dark:border-[#343A35] text-xs font-mono tabular-nums"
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
                            className="w-full h-10 px-2.5 rounded-lg bg-[#EBE7DF]/70 dark:bg-[#181A18] border border-[#D4CEC2] dark:border-[#343A35] text-xs font-mono tabular-nums"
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
                            className="w-full h-10 px-2.5 rounded-lg bg-[#EBE7DF]/70 dark:bg-[#181A18] border border-[#D4CEC2] dark:border-[#343A35] text-xs"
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
                          <button
                            type="button"
                            onClick={() => setHistoryTargetItemId(ps.item.id)}
                            className="text-left group inline-flex items-center gap-1.5 text-sm font-semibold text-[#1A1D1A] dark:text-[#F2EFE9] hover:text-[#C96F43] transition-colors"
                          >
                            <span className="group-hover:underline underline-offset-2">
                              {ps.item.title}
                            </span>
                            {(matchedTransactionsByPlanId.get(ps.item.id)?.length || 0) > 0 && (
                              <span className="inline-flex items-center gap-0.5 text-[10px] font-mono tabular-nums px-1.5 py-0.5 rounded bg-[#E3DED4] dark:bg-[#1E211F] text-[#555B55] dark:text-[#9FA6A0]">
                                <History className="w-2.5 h-2.5" />
                                {matchedTransactionsByPlanId.get(ps.item.id)?.length}
                              </span>
                            )}
                          </button>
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
                            {ps.triggerMode === 'distance_only' && <span> · Distance only</span>}
                            {ps.triggerMode === 'time_only' && <span> · Time only</span>}
                            {(ps.hasDueOverride || hasIntervalDiff) && (
                              <span className="text-[#C96F43] font-medium"> · User override</span>
                            )}
                          </p>
                        </div>
                      </div>
                      <span
                        className={`text-xs font-semibold whitespace-nowrap shrink-0 ${statusColor}`}
                      >
                        {statusText}
                      </span>
                    </div>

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
                          className="min-h-[44px] px-3 py-1 rounded-md bg-[#C96F43]/15 text-[#C96F43] font-semibold text-xs whitespace-nowrap"
                        >
                          Log Done
                        </button>
                        <button
                          type="button"
                          onClick={() => openEditItemModal(ps.item)}
                          aria-label={`Edit ${ps.item.title}`}
                          className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-md border border-[#D4CEC2] dark:border-[#343A35] text-[#555B55] dark:text-[#9FA6A0]"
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
            <div className="hidden md:block overflow-x-auto max-w-full">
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
                                aria-label={`Edit ${ps.item.title}`}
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
                          <button
                            type="button"
                            onClick={() => setHistoryTargetItemId(ps.item.id)}
                            className="text-left group inline-flex items-center gap-1.5 font-semibold text-[#1A1D1A] dark:text-[#F2EFE9] hover:text-[#C96F43] transition-colors"
                          >
                            <span className="group-hover:underline underline-offset-2">
                              {ps.item.title}
                            </span>
                            {(matchedTransactionsByPlanId.get(ps.item.id)?.length || 0) > 0 && (
                              <span
                                title="View service history"
                                className="inline-flex items-center gap-0.5 text-[10px] font-mono tabular-nums px-1.5 py-0.5 rounded bg-[#E3DED4] dark:bg-[#1E211F] text-[#555B55] dark:text-[#9FA6A0] group-hover:text-[#C96F43]"
                              >
                                <History className="w-2.5 h-2.5" />
                                {matchedTransactionsByPlanId.get(ps.item.id)?.length}
                              </span>
                            )}
                          </button>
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

      {/* MODAL 1: Manufacturer Maintenance Plan Preset Picker */}
      <AccessibleModal
        open={presetModalOpen}
        onClose={onClosePresetModal}
        labelledBy="preset-modal-title"
        panelClassName="w-full max-w-2xl max-h-[88vh] flex flex-col rounded-xl bg-[#F7F5F0] dark:bg-[#242825] border border-[#D4CEC2] dark:border-[#343A35] shadow-xl overflow-hidden"
      >
        <div className="px-5 py-4 border-b border-[#D4CEC2] dark:border-[#343A35] flex items-center justify-between gap-3">
          <div>
            <h2
              id="preset-modal-title"
              className="text-base font-semibold text-[#1A1D1A] dark:text-[#F2EFE9]"
            >
              {isTrailer
                ? 'Apply Trailer Maintenance Preset Pack'
                : 'Apply Manufacturer Maintenance Plan'}
            </h2>
            <p className="text-xs text-[#555B55] dark:text-[#9FA6A0] mt-0.5">
              Choose a recommended schedule for {selectedVehicle.name} — every interval can be
              edited afterward
            </p>
          </div>
          <button
            type="button"
            onClick={onClosePresetModal}
            aria-label="Close modal"
            className="min-h-[44px] min-w-[44px] sm:min-h-[36px] sm:min-w-[36px] flex items-center justify-center rounded-lg text-[#555B55] dark:text-[#9FA6A0] hover:bg-[#EBE7DF] dark:hover:bg-[#181A18]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 overflow-y-auto space-y-3">
          {vehiclePlanItems.length > 0 && (
            <label className="flex items-center gap-2 text-xs text-[#1A1D1A] dark:text-[#F2EFE9] pb-2 border-b border-[#D4CEC2]/70 dark:border-[#343A35]/70 cursor-pointer min-h-[36px]">
              <input
                type="checkbox"
                checked={replaceOnPreset}
                onChange={(e) => setReplaceOnPreset(e.target.checked)}
                className="rounded border-[#D4CEC2] accent-[#C96F43]"
              />
              Replace existing {vehiclePlanItems.length} plan items for {selectedVehicle.name}
            </label>
          )}

          {availablePresets.map((preset) => {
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
                        {isTrailer
                          ? 'Recommended for this trailer'
                          : `Recommended for ${selectedVehicle.make}`}
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-[#555B55] dark:text-[#9FA6A0]">
                    {preset.dutyProfile} · {preset.items.length} scheduled services
                  </p>
                  <p className="text-xs text-[#555B55] dark:text-[#9FA6A0]">{preset.description}</p>
                </div>
                <button
                  type="button"
                  onClick={() => void handleApplyPreset(preset)}
                  className="min-h-[44px] sm:min-h-[38px] px-4 py-2 rounded-lg bg-[#C96F43] hover:bg-[#B05B32] text-white text-xs font-semibold transition-colors whitespace-nowrap shrink-0"
                >
                  {isActivePreset ? 'Re-apply Defaults' : 'Apply Plan'}
                </button>
              </div>
            );
          })}
        </div>
      </AccessibleModal>

      {/* MODAL 2: Add / Edit Maintenance Plan Item */}
      <AccessibleModal
        open={itemModalOpen}
        onClose={() => setItemModalOpen(false)}
        labelledBy="plan-item-modal-title"
        panelClassName="w-full max-w-lg max-h-[90vh] flex flex-col rounded-xl bg-[#F7F5F0] dark:bg-[#242825] border border-[#D4CEC2] dark:border-[#343A35] shadow-xl overflow-hidden"
      >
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
            className="min-h-[44px] min-w-[44px] sm:min-h-[36px] sm:min-w-[36px] flex items-center justify-center rounded-lg text-[#555B55] dark:text-[#9FA6A0] hover:bg-[#EBE7DF] dark:hover:bg-[#181A18]"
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
                placeholder={
                  isTrailer
                    ? 'e.g. Wheel Bearing Repack & Seal Inspection'
                    : 'e.g. Engine Oil & Filter'
                }
                className="w-full h-11 sm:h-10 px-3 rounded-lg bg-[#EBE7DF]/70 dark:bg-[#181A18] border border-[#D4CEC2] dark:border-[#343A35] text-sm text-[#1A1D1A] dark:text-[#F2EFE9]"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-[#555B55] dark:text-[#9FA6A0] mb-1">
                Expense Category
              </label>
              <select
                value={itemSubCategory}
                onChange={(e) => setItemSubCategory(e.target.value)}
                className="w-full h-11 sm:h-10 px-3 rounded-lg bg-[#EBE7DF]/70 dark:bg-[#181A18] border border-[#D4CEC2] dark:border-[#343A35] text-sm text-[#1A1D1A] dark:text-[#F2EFE9]"
              >
                {itemSubCategory && !assetFlatSubCategories.includes(itemSubCategory) && (
                  <option value={itemSubCategory}>{itemSubCategory}</option>
                )}
                {assetMaintenanceSystems.map((sys) => (
                  <optgroup key={sys.id} label={sys.label}>
                    {sys.components.map((comp) => {
                      const formatted = formatMaintenanceSubCategory(
                        sys.label,
                        comp.label,
                        undefined,
                        selectedVehicle
                      );
                      return (
                        <option key={formatted} value={formatted}>
                          {comp.label}
                        </option>
                      );
                    })}
                  </optgroup>
                ))}
              </select>
            </div>

            <div className="flex items-end pb-2">
              <label className="inline-flex items-center gap-2 text-xs font-medium text-[#1A1D1A] dark:text-[#F2EFE9] cursor-pointer min-h-[36px]">
                <input
                  type="checkbox"
                  checked={itemEnabled}
                  onChange={(e) => setItemEnabled(e.target.checked)}
                  className="rounded border-[#D4CEC2] accent-[#C96F43]"
                />
                Active in schedule &amp; alerts
              </label>
            </div>

            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-[#555B55] dark:text-[#9FA6A0] mb-1">
                Schedule Rule
              </label>
              <select
                value={itemTriggerMode}
                onChange={(e) => setItemTriggerMode(e.target.value as MaintenanceTriggerMode)}
                className="w-full h-11 sm:h-10 px-3 rounded-lg bg-[#EBE7DF]/70 dark:bg-[#181A18] border border-[#D4CEC2] dark:border-[#343A35] text-sm text-[#1A1D1A] dark:text-[#F2EFE9]"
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
                className="w-full h-11 sm:h-10 px-3 rounded-lg bg-[#EBE7DF]/70 dark:bg-[#181A18] border border-[#D4CEC2] dark:border-[#343A35] text-sm font-mono tabular-nums text-[#1A1D1A] dark:text-[#F2EFE9]"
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
                placeholder={
                  itemTriggerMode === 'distance_only' ? 'Optional / ignored' : 'e.g. 6'
                }
                className="w-full h-11 sm:h-10 px-3 rounded-lg bg-[#EBE7DF]/70 dark:bg-[#181A18] border border-[#D4CEC2] dark:border-[#343A35] text-sm font-mono tabular-nums text-[#1A1D1A] dark:text-[#F2EFE9]"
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
                className="w-full h-11 sm:h-10 px-3 rounded-lg bg-[#EBE7DF]/70 dark:bg-[#181A18] border border-[#D4CEC2] dark:border-[#343A35] text-sm font-mono tabular-nums text-[#1A1D1A] dark:text-[#F2EFE9]"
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
                className="w-full h-11 sm:h-10 px-3 rounded-lg bg-[#EBE7DF]/70 dark:bg-[#181A18] border border-[#D4CEC2] dark:border-[#343A35] text-sm text-[#1A1D1A] dark:text-[#F2EFE9]"
              />
            </div>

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
                    className="w-full h-11 sm:h-10 px-3 rounded-lg bg-[#EBE7DF]/70 dark:bg-[#181A18] border border-[#D4CEC2] dark:border-[#343A35] text-sm font-mono tabular-nums text-[#1A1D1A] dark:text-[#F2EFE9]"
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
                    className="w-full h-11 sm:h-10 px-3 rounded-lg bg-[#EBE7DF]/70 dark:bg-[#181A18] border border-[#D4CEC2] dark:border-[#343A35] text-sm text-[#1A1D1A] dark:text-[#F2EFE9]"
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
                className="w-full h-11 sm:h-10 px-3 rounded-lg bg-[#EBE7DF]/70 dark:bg-[#181A18] border border-[#D4CEC2] dark:border-[#343A35] text-xs font-mono text-[#1A1D1A] dark:text-[#F2EFE9]"
              />
              <p className="text-[11px] text-[#555B55] dark:text-[#9FA6A0] mt-1">
                Matches maintenance log notes, vendor, or subcategory to automatically reset the
                countdown.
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
                    await onRemoveMaintenancePlanItem(editingItem.id);
                    setItemModalOpen(false);
                  }}
                  className="min-h-[44px] sm:min-h-[38px] px-3 py-2 rounded-lg text-xs font-semibold text-[#B8432E] dark:text-[#F07E68] hover:bg-[#B8432E]/10 inline-flex items-center gap-1.5"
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
                  className="min-h-[44px] sm:min-h-[38px] px-3 py-2 rounded-lg text-xs font-medium text-[#555B55] dark:text-[#9FA6A0] hover:text-[#C96F43] inline-flex items-center gap-1"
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
                className="min-h-[44px] sm:min-h-[38px] px-4 py-2 rounded-lg border border-[#D4CEC2] dark:border-[#343A35] text-xs font-medium text-[#555B55] dark:text-[#9FA6A0]"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={savingItem}
                className="min-h-[44px] sm:min-h-[38px] px-4 py-2 rounded-lg bg-[#C96F43] hover:bg-[#B05B32] disabled:opacity-60 text-white text-xs font-semibold"
              >
                {savingItem ? 'Saving…' : editingItem ? 'Save Changes' : 'Add Interval'}
              </button>
            </div>
          </div>
        </form>
      </AccessibleModal>

      {/* MODAL 3: Quick Log Completed Service from Plan */}
      <AccessibleModal
        open={Boolean(logServiceTarget)}
        onClose={() => setLogServiceTarget(null)}
        labelledBy="log-service-modal-title"
        panelClassName="w-full max-w-lg max-h-[90vh] flex flex-col rounded-xl bg-[#F7F5F0] dark:bg-[#242825] border border-[#D4CEC2] dark:border-[#343A35] shadow-xl overflow-hidden"
      >
        {logServiceTarget && (
          <>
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
                className="min-h-[44px] min-w-[44px] sm:min-h-[36px] sm:min-w-[36px] flex items-center justify-center rounded-lg text-[#555B55] dark:text-[#9FA6A0] hover:bg-[#EBE7DF] dark:hover:bg-[#181A18]"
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
                    className="w-full h-11 sm:h-10 px-3 rounded-lg bg-[#EBE7DF]/70 dark:bg-[#181A18] border border-[#D4CEC2] dark:border-[#343A35] text-sm text-[#1A1D1A] dark:text-[#F2EFE9]"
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
                    className="w-full h-11 sm:h-10 px-3 rounded-lg bg-[#EBE7DF]/70 dark:bg-[#181A18] border border-[#D4CEC2] dark:border-[#343A35] text-sm font-mono tabular-nums text-[#1A1D1A] dark:text-[#F2EFE9]"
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
                      className="flex-1 min-w-0 h-11 sm:h-10 px-3 rounded-lg bg-[#EBE7DF]/70 dark:bg-[#181A18] border border-[#D4CEC2] dark:border-[#343A35] text-sm font-mono tabular-nums text-[#1A1D1A] dark:text-[#F2EFE9]"
                    />
                    <select
                      value={svcCurrency}
                      onChange={(e) => setSvcCurrency(e.target.value as CurrencyCode)}
                      aria-label="Service cost currency"
                      className="h-11 sm:h-10 px-2 rounded-lg bg-[#EBE7DF]/70 dark:bg-[#181A18] border border-[#D4CEC2] dark:border-[#343A35] text-xs font-mono text-[#1A1D1A] dark:text-[#F2EFE9]"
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
                    className="w-full h-11 sm:h-10 px-3 rounded-lg bg-[#EBE7DF]/70 dark:bg-[#181A18] border border-[#D4CEC2] dark:border-[#343A35] text-sm text-[#1A1D1A] dark:text-[#F2EFE9]"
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
                    className="w-full h-11 sm:h-10 px-3 rounded-lg bg-[#EBE7DF]/70 dark:bg-[#181A18] border border-[#D4CEC2] dark:border-[#343A35] text-sm font-mono tabular-nums text-[#1A1D1A] dark:text-[#F2EFE9]"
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
                    className="w-full h-11 sm:h-10 px-3 rounded-lg bg-[#EBE7DF]/70 dark:bg-[#181A18] border border-[#D4CEC2] dark:border-[#343A35] text-sm text-[#1A1D1A] dark:text-[#F2EFE9]"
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
                    className="w-full h-11 sm:h-10 px-3 rounded-lg bg-[#EBE7DF]/70 dark:bg-[#181A18] border border-[#D4CEC2] dark:border-[#343A35] text-sm text-[#1A1D1A] dark:text-[#F2EFE9]"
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
                  className="min-h-[44px] sm:min-h-[38px] px-4 py-2 rounded-lg border border-[#D4CEC2] dark:border-[#343A35] text-xs font-medium text-[#555B55] dark:text-[#9FA6A0]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingSvc}
                  className="min-h-[44px] sm:min-h-[38px] px-4 py-2 rounded-lg bg-[#C96F43] hover:bg-[#B05B32] disabled:opacity-60 text-white text-xs font-semibold inline-flex items-center gap-1.5"
                >
                  <CalendarClock className="w-3.5 h-3.5" />
                  {savingSvc ? 'Recording…' : 'Save Service & Reset Interval'}
                </button>
              </div>
            </form>
          </>
        )}
      </AccessibleModal>

      {/* DRAWER: Maintenance Item Transaction History */}
      <MaintenanceItemHistoryDrawer
        open={Boolean(activeHistoryStatus)}
        status={activeHistoryStatus}
        matchedTransactions={
          activeHistoryStatus
            ? matchedTransactionsByPlanId.get(activeHistoryStatus.item.id) || []
            : []
        }
        latestOdometer={latestOdometer}
        todayIso={todayIso}
        onClose={() => setHistoryTargetItemId(null)}
        onEditExpense={onEditExpense}
        onUnlinkTransaction={onUnlinkMaintenanceTransaction}
        onLogReplacement={(item) => {
          if (onLogReplacement) {
            onLogReplacement(item);
          } else {
            const ps = planStatuses.find((s) => s.item.id === item.id);
            if (ps) openLogServiceModal(ps);
          }
        }}
      />
    </>
  );
};
