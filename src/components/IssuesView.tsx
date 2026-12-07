import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertOctagon,
  Caravan,
  Check,
  CheckCircle2,
  ClipboardList,
  ExternalLink,
  FileText,
  Film,
  Image as ImageIcon,
  Loader2,
  MessageSquarePlus,
  Paperclip,
  Pencil,
  Plus,
  RotateCcw,
  Route,
  Search,
  Trash2,
  Truck,
  Upload,
  Wrench,
  X,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { IsoDateInput } from './IsoDateInput';
import { ViewLoadingSkeleton } from './ViewLoadingSkeleton';
import { formatCurrency, formatNumber, getLatestOdometer } from '../utils/calculations';

const ReceiptViewerModal = React.lazy(() =>
  import('./ReceiptViewerModal').then((m) => ({ default: m.ReceiptViewerModal }))
);
import {
  ISSUE_CATEGORIES,
  ISSUE_CATEGORY_LABELS,
  ISSUE_SEVERITY_META,
  ISSUE_STATUS_META,
  getTrailerTypeLabel,
  isUnresolvedIssueStatus,
  isVideoAttachment,
  validateIssueMediaFile,
  type Expense,
  type IssueCategory,
  type IssueSeverity,
  type IssueStatus,
  type Vehicle,
  type VehicleIssue,
  type VehicleIssueDraft,
} from '../types';

export interface IssuesViewProps {
  initialVehicleId?: string | null;
  embedded?: boolean;
  onLogRepairForIssue?: (issue: VehicleIssue) => void;
  onViewExpense?: (expense: Expense) => void;
}

type StatusViewFilter = 'open' | 'resolved' | 'all';
type SeverityFilter = 'all' | IssueSeverity;

const todayIso = () => new Date().toISOString().slice(0, 10);

function daysBetweenIso(startIso: string, endIso: string): number {
  const start = Date.parse(`${startIso}T00:00:00Z`);
  const end = Date.parse(`${endIso}T00:00:00Z`);
  if (!Number.isFinite(start) || !Number.isFinite(end)) return 0;
  return Math.max(0, Math.round((end - start) / 86_400_000));
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

const SEVERITY_DOT_CLASS: Record<IssueSeverity, string> = {
  critical: 'bg-[#B5473A]',
  high: 'bg-[#C96F43]',
  medium: 'bg-[#C9A043]',
  low: 'bg-[#87968D]',
};

const SEVERITY_TEXT_CLASS: Record<IssueSeverity, string> = {
  critical: 'text-[#B5473A] dark:text-[#F07E68] font-semibold',
  high: 'text-[#C96F43] font-semibold',
  medium: 'text-[#8C6D1F] dark:text-[#DFB962] font-medium',
  low: 'text-[#555B55] dark:text-[#9FA6A0]',
};

const SEVERITY_SORT_RANK: Record<IssueSeverity, number> = {
  critical: 0,
  high: 1,
  medium: 2,
  low: 3,
};

export const IssuesView: React.FC<IssuesViewProps> = ({
  initialVehicleId,
  embedded = false,
  onLogRepairForIssue,
  onViewExpense,
}) => {
  const {
    vehicles,
    motorizedVehicles,
    trailers,
    activeVehicleId,
    vehicleIssues,
    expenses,
    trips,
    tireEvents,
    driverDisplayName,
    dataLoading,
    addVehicleIssue,
    editVehicleIssue,
    removeVehicleIssue,
    getEntityAttachments,
    uploadAttachment,
  } = useApp();

  // Default to activeVehicleId (or initialVehicleId), allowing instant switching to trailers or All Fleet
  const [selectedAssetId, setSelectedAssetId] = useState<string>(
    () => initialVehicleId || activeVehicleId || vehicles[0]?.id || 'all'
  );

  const prevInitialVehicleIdRef = useRef<string | null | undefined>(initialVehicleId);
  const prevActiveVehicleIdRef = useRef<string>(activeVehicleId);

  // Only re-sync selectedAssetId when initialVehicleId or sticky header activeVehicleId
  // actually changes — never reset the user's trailer or All Fleet filter when vehicles
  // refresh from IndexedDB or background sync completes.
  useEffect(() => {
    const initialChanged = prevInitialVehicleIdRef.current !== initialVehicleId;
    const activeChanged = prevActiveVehicleIdRef.current !== activeVehicleId;
    prevInitialVehicleIdRef.current = initialVehicleId;
    prevActiveVehicleIdRef.current = activeVehicleId;

    if (initialChanged && initialVehicleId && vehicles.some((v) => v.id === initialVehicleId)) {
      setSelectedAssetId(initialVehicleId);
      return;
    }

    if (
      !embedded &&
      activeChanged &&
      activeVehicleId &&
      vehicles.some((v) => v.id === activeVehicleId)
    ) {
      setSelectedAssetId(activeVehicleId);
      return;
    }

    // Preserve current selection whenever it is 'all' or still exists in vehicles (including trailers)
    if (selectedAssetId === 'all' || vehicles.some((v) => v.id === selectedAssetId)) {
      return;
    }

    // Fallback only on initial cold hydration or if the selected asset was deleted
    if (vehicles.length > 0) {
      const target = initialVehicleId || activeVehicleId;
      if (target && vehicles.some((v) => v.id === target)) {
        setSelectedAssetId(target);
      } else {
        setSelectedAssetId(vehicles[0].id);
      }
    }
  }, [initialVehicleId, activeVehicleId, vehicles, embedded, selectedAssetId]);

  const [statusFilter, setStatusFilter] = useState<StatusViewFilter>('open');
  const [severityFilter, setSeverityFilter] = useState<SeverityFilter>('all');
  const [searchQuery, setSearchQuery] = useState('');

  // Modal state for Create / Edit Issue
  const [modalOpen, setModalOpen] = useState(false);
  const [editingIssue, setEditingIssue] = useState<VehicleIssue | null>(null);
  const [formVehicleId, setFormVehicleId] = useState('');
  const [formTitle, setFormTitle] = useState('');
  const [formCategory, setFormCategory] = useState<IssueCategory>('mechanical');
  const [formSeverity, setFormSeverity] = useState<IssueSeverity>('medium');
  const [formStatus, setFormStatus] = useState<IssueStatus>('open');
  const [formReportedDate, setFormReportedDate] = useState(todayIso());
  const [formReportedOdo, setFormReportedOdo] = useState('');
  const [formTripId, setFormTripId] = useState('');
  const [formSymptoms, setFormSymptoms] = useState('');
  const [formNotes, setFormNotes] = useState('');
  const [formResolvedDate, setFormResolvedDate] = useState('');
  const [formResolvedOdo, setFormResolvedOdo] = useState('');
  const [formFiles, setFormFiles] = useState<File[]>([]);
  const [formError, setFormError] = useState<string | null>(null);
  const [savingForm, setSavingForm] = useState(false);

  // Inline troubleshooting note composer state
  const [noteComposerIssueId, setNoteComposerIssueId] = useState<string | null>(null);
  const [noteDraft, setNoteDraft] = useState('');
  const [savingNoteId, setSavingNoteId] = useState<string | null>(null);

  // Inline manual resolve panel state
  const [resolvePanelIssueId, setResolvePanelIssueId] = useState<string | null>(null);
  const [resolveDateDraft, setResolveDateDraft] = useState(todayIso());
  const [resolveOdoDraft, setResolveOdoDraft] = useState('');
  const [resolveNoteDraft, setResolveNoteDraft] = useState('');
  const [resolvingIssueId, setResolvingIssueId] = useState<string | null>(null);

  // Delete confirmation & quick media upload state
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [uploadingIssueId, setUploadingIssueId] = useState<string | null>(null);
  const [uploadErrorByIssue, setUploadErrorByIssue] = useState<Record<string, string>>({});
  const quickMediaInputRef = useRef<HTMLInputElement | null>(null);
  const quickMediaTargetIssueRef = useRef<string | null>(null);
  const modalFileInputRef = useRef<HTMLInputElement | null>(null);

  // Media Lightbox state
  const [viewerIssue, setViewerIssue] = useState<VehicleIssue | null>(null);

  const vehicleMap = useMemo(() => {
    const map = new Map<string, Vehicle>();
    for (const v of vehicles) map.set(v.id, v);
    return map;
  }, [vehicles]);

  const expenseMap = useMemo(() => {
    const map = new Map<string, Expense>();
    for (const e of expenses) map.set(e.id, e);
    return map;
  }, [expenses]);

  const tripMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const t of trips) map.set(t.id, t.name);
    return map;
  }, [trips]);

  // Order asset switcher: Active motorized vehicle first, then other motorized vehicles, then trailers
  const orderedAssets = useMemo(() => {
    const sortedMotorized = [...motorizedVehicles].sort((a, b) => {
      if (a.id === activeVehicleId) return -1;
      if (b.id === activeVehicleId) return 1;
      return a.name.localeCompare(b.name);
    });
    const sortedTrailers = [...trailers].sort((a, b) => a.name.localeCompare(b.name));
    return [...sortedMotorized, ...sortedTrailers];
  }, [motorizedVehicles, trailers, activeVehicleId]);

  const openCountByVehicle = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const issue of vehicleIssues) {
      if (isUnresolvedIssueStatus(issue.status)) {
        counts[issue.vehicleId] = (counts[issue.vehicleId] || 0) + 1;
      }
    }
    return counts;
  }, [vehicleIssues]);

  const totalFleetOpenCount = useMemo(
    () => vehicleIssues.filter((i) => isUnresolvedIssueStatus(i.status)).length,
    [vehicleIssues]
  );

  // Issues scoped to the selected asset (or all fleet)
  const assetScopedIssues = useMemo(() => {
    if (selectedAssetId === 'all') return vehicleIssues;
    return vehicleIssues.filter((i) => i.vehicleId === selectedAssetId);
  }, [vehicleIssues, selectedAssetId]);

  const counts = useMemo(() => {
    let open = 0;
    let resolved = 0;
    for (const i of assetScopedIssues) {
      if (isUnresolvedIssueStatus(i.status)) open += 1;
      else resolved += 1;
    }
    return { open, resolved, all: assetScopedIssues.length };
  }, [assetScopedIssues]);

  const filteredIssues = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return assetScopedIssues
      .filter((issue) => {
        if (statusFilter === 'open' && !isUnresolvedIssueStatus(issue.status)) return false;
        if (statusFilter === 'resolved' && isUnresolvedIssueStatus(issue.status)) return false;
        if (severityFilter !== 'all' && issue.severity !== severityFilter) return false;
        if (q) {
          const vehName = vehicleMap.get(issue.vehicleId)?.name.toLowerCase() || '';
          const catLabel = (ISSUE_CATEGORY_LABELS[issue.category] || issue.category).toLowerCase();
          const haystack = `${issue.title} ${issue.symptoms} ${issue.troubleshootingNotes} ${catLabel} ${vehName}`.toLowerCase();
          if (!haystack.includes(q)) return false;
        }
        return true;
      })
      .sort((a, b) => {
        const aOpen = isUnresolvedIssueStatus(a.status);
        const bOpen = isUnresolvedIssueStatus(b.status);
        if (aOpen !== bOpen) return aOpen ? -1 : 1;
        if (aOpen && bOpen) {
          const sevDiff = SEVERITY_SORT_RANK[a.severity] - SEVERITY_SORT_RANK[b.severity];
          if (sevDiff !== 0) return sevDiff;
        }
        return b.reportedDate.localeCompare(a.reportedDate);
      });
  }, [assetScopedIssues, statusFilter, severityFilter, searchQuery, vehicleMap]);

  const selectedAsset = selectedAssetId !== 'all' ? vehicleMap.get(selectedAssetId) || null : null;

  const getSuggestedOdometerForAsset = (vehId: string): string => {
    const asset = vehicleMap.get(vehId);
    if (!asset || asset.vehicleType === 'trailer') return '';
    const latest = getLatestOdometer(
      expenses,
      vehId,
      asset.initialOdometer || 0,
      tireEvents
    );
    return latest > 0 ? String(latest) : '';
  };

  const openCreateModal = () => {
    const defaultVeh =
      selectedAssetId !== 'all'
        ? selectedAssetId
        : activeVehicleId || vehicles[0]?.id || '';
    setEditingIssue(null);
    setFormVehicleId(defaultVeh);
    setFormTitle('');
    setFormCategory('mechanical');
    setFormSeverity('medium');
    setFormStatus('open');
    setFormReportedDate(todayIso());
    setFormReportedOdo(getSuggestedOdometerForAsset(defaultVeh));
    setFormTripId('');
    setFormSymptoms('');
    setFormNotes('');
    setFormResolvedDate('');
    setFormResolvedOdo('');
    setFormFiles([]);
    setFormError(null);
    setModalOpen(true);
  };

  const openEditModal = (issue: VehicleIssue) => {
    setEditingIssue(issue);
    setFormVehicleId(issue.vehicleId);
    setFormTitle(issue.title);
    setFormCategory(issue.category);
    setFormSeverity(issue.severity);
    setFormStatus(issue.status);
    setFormReportedDate(issue.reportedDate);
    setFormReportedOdo(
      issue.reportedOdometer !== undefined ? String(issue.reportedOdometer) : ''
    );
    setFormTripId(issue.tripId || '');
    setFormSymptoms(issue.symptoms || '');
    setFormNotes(issue.troubleshootingNotes || '');
    setFormResolvedDate(issue.resolvedDate || '');
    setFormResolvedOdo(
      issue.resolvedOdometer !== undefined ? String(issue.resolvedOdometer) : ''
    );
    setFormFiles([]);
    setFormError(null);
    setModalOpen(true);
  };

  const handleModalFilesPicked = (e: React.ChangeEvent<HTMLInputElement>) => {
    const picked = e.target.files ? Array.from(e.target.files) : [];
    e.target.value = '';
    if (picked.length === 0) return;

    setFormError(null);
    const valid: File[] = [];
    for (const file of picked) {
      const err = validateIssueMediaFile(file);
      if (err) {
        setFormError(err);
        return;
      }
      valid.push(file);
    }
    setFormFiles((prev) => [...prev, ...valid]);
  };

  const handleSaveModal = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    const targetVehicleId = formVehicleId || editingIssue?.vehicleId || '';
    if (!targetVehicleId) {
      setFormError('Select a vehicle or trailer for this issue.');
      return;
    }
    if (!formTitle.trim()) {
      setFormError('Enter a short, clear title for the issue (e.g., "Sunroof draining slow").');
      return;
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(formReportedDate)) {
      setFormError('Enter a valid reported date (YYYY-MM-DD).');
      return;
    }

    const parsedReportedOdo = formReportedOdo.trim()
      ? Math.round(Number(formReportedOdo.trim()))
      : undefined;
    if (
      parsedReportedOdo !== undefined &&
      (!Number.isFinite(parsedReportedOdo) || parsedReportedOdo < 0)
    ) {
      setFormError('Reported odometer must be a valid non-negative number.');
      return;
    }

    const parsedResolvedOdo = formResolvedOdo.trim()
      ? Math.round(Number(formResolvedOdo.trim()))
      : undefined;
    if (
      parsedResolvedOdo !== undefined &&
      (!Number.isFinite(parsedResolvedOdo) || parsedResolvedOdo < 0)
    ) {
      setFormError('Resolved odometer must be a valid non-negative number.');
      return;
    }

    const isResolved = formStatus === 'resolved';
    const resolvedDateVal = isResolved
      ? formResolvedDate.trim() || todayIso()
      : undefined;

    const draft: VehicleIssueDraft = {
      vehicleId: targetVehicleId,
      tripId: formTripId || undefined,
      title: formTitle.trim(),
      category: formCategory,
      severity: formSeverity,
      status: formStatus,
      reportedDate: formReportedDate,
      reportedOdometer: parsedReportedOdo,
      symptoms: formSymptoms.trim(),
      troubleshootingNotes: formNotes.trim(),
      resolvedDate: resolvedDateVal,
      resolvedOdometer: isResolved ? parsedResolvedOdo : undefined,
      resolvedExpenseId: isResolved ? editingIssue?.resolvedExpenseId : undefined,
      reportedBy: editingIssue?.reportedBy || driverDisplayName,
    };

    try {
      setSavingForm(true);
      if (editingIssue) {
        await editVehicleIssue(
          editingIssue.id,
          draft,
          formFiles.length > 0 ? formFiles : null
        );
      } else {
        await addVehicleIssue(draft, formFiles.length > 0 ? formFiles : null);
      }
      setSelectedAssetId((prev) => (prev === 'all' ? 'all' : targetVehicleId));
      setModalOpen(false);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Could not save issue.');
    } finally {
      setSavingForm(false);
    }
  };

  const handleInlineStatusChange = async (issue: VehicleIssue, nextStatus: IssueStatus) => {
    if (issue.status === nextStatus) return;
    if (nextStatus === 'resolved') {
      // Open inline resolve helper so user can confirm date/odometer cleanly
      setResolvePanelIssueId(issue.id);
      setResolveDateDraft(todayIso());
      setResolveOdoDraft(getSuggestedOdometerForAsset(issue.vehicleId));
      setResolveNoteDraft('');
      return;
    }
    await editVehicleIssue(issue.id, {
      vehicleId: issue.vehicleId,
      tripId: issue.tripId,
      title: issue.title,
      category: issue.category,
      severity: issue.severity,
      status: nextStatus,
      reportedDate: issue.reportedDate,
      reportedOdometer: issue.reportedOdometer,
      symptoms: issue.symptoms,
      troubleshootingNotes: issue.troubleshootingNotes,
      resolvedDate: undefined,
      resolvedOdometer: undefined,
      resolvedExpenseId: undefined,
      reportedBy: issue.reportedBy,
    });
  };

  const handleConfirmManualResolve = async (issue: VehicleIssue) => {
    setResolvingIssueId(issue.id);
    try {
      const parsedOdo = resolveOdoDraft.trim()
        ? Math.round(Number(resolveOdoDraft.trim()))
        : undefined;
      const validOdo =
        parsedOdo !== undefined && Number.isFinite(parsedOdo) && parsedOdo >= 0
          ? parsedOdo
          : undefined;
      const dateStr = /^\d{4}-\d{2}-\d{2}$/.test(resolveDateDraft.trim())
        ? resolveDateDraft.trim()
        : todayIso();

      const extraNote = resolveNoteDraft.trim();
      const updatedNotes = extraNote
        ? `${issue.troubleshootingNotes ? `${issue.troubleshootingNotes}\n` : ''}[${dateStr} · Resolved] ${extraNote}`
        : issue.troubleshootingNotes;

      await editVehicleIssue(issue.id, {
        vehicleId: issue.vehicleId,
        tripId: issue.tripId,
        title: issue.title,
        category: issue.category,
        severity: issue.severity,
        status: 'resolved',
        reportedDate: issue.reportedDate,
        reportedOdometer: issue.reportedOdometer,
        symptoms: issue.symptoms,
        troubleshootingNotes: updatedNotes,
        resolvedDate: dateStr,
        resolvedOdometer: validOdo,
        resolvedExpenseId: issue.resolvedExpenseId,
        reportedBy: issue.reportedBy,
      });
      setResolvePanelIssueId(null);
      setResolveNoteDraft('');
    } finally {
      setResolvingIssueId(null);
    }
  };

  const handleAppendTroubleshootingNote = async (issue: VehicleIssue) => {
    const trimmed = noteDraft.trim();
    if (!trimmed) return;
    setSavingNoteId(issue.id);
    try {
      const stamped = `[${todayIso()}] ${trimmed}`;
      const nextNotes = issue.troubleshootingNotes
        ? `${issue.troubleshootingNotes}\n${stamped}`
        : stamped;
      await editVehicleIssue(issue.id, {
        vehicleId: issue.vehicleId,
        tripId: issue.tripId,
        title: issue.title,
        category: issue.category,
        severity: issue.severity,
        status: issue.status,
        reportedDate: issue.reportedDate,
        reportedOdometer: issue.reportedOdometer,
        symptoms: issue.symptoms,
        troubleshootingNotes: nextNotes,
        resolvedDate: issue.resolvedDate,
        resolvedOdometer: issue.resolvedOdometer,
        resolvedExpenseId: issue.resolvedExpenseId,
        reportedBy: issue.reportedBy,
      });
      setNoteComposerIssueId(null);
      setNoteDraft('');
    } finally {
      setSavingNoteId(null);
    }
  };

  const handleTriggerQuickMedia = (issueId: string) => {
    quickMediaTargetIssueRef.current = issueId;
    setUploadErrorByIssue((prev) => {
      if (!prev[issueId]) return prev;
      const next = { ...prev };
      delete next[issueId];
      return next;
    });
    quickMediaInputRef.current?.click();
  };

  const handleQuickMediaPicked = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const picked = e.target.files ? Array.from(e.target.files) : [];
    e.target.value = '';
    const issueId = quickMediaTargetIssueRef.current;
    if (!issueId || picked.length === 0) return;

    for (const file of picked) {
      const validationError = validateIssueMediaFile(file);
      if (validationError) {
        setUploadErrorByIssue((prev) => ({ ...prev, [issueId]: validationError }));
        return;
      }
    }

    setUploadingIssueId(issueId);
    try {
      for (const file of picked) {
        await uploadAttachment('issue', issueId, file, todayIso());
      }
      setUploadErrorByIssue((prev) => {
        const next = { ...prev };
        delete next[issueId];
        return next;
      });
    } catch (err) {
      setUploadErrorByIssue((prev) => ({
        ...prev,
        [issueId]: err instanceof Error ? err.message : 'Upload failed.',
      }));
    } finally {
      setUploadingIssueId(null);
    }
  };

  const handleDeleteIssue = async (issueId: string) => {
    setDeletingId(issueId);
    try {
      await removeVehicleIssue(issueId);
      setConfirmDeleteId(null);
    } finally {
      setDeletingId(null);
    }
  };

  const modalEligibleTrips = useMemo(() => {
    if (!formVehicleId) return [];
    return trips
      .filter((t) => t.vehicleId === formVehicleId || t.trailerId === formVehicleId)
      .sort((a, b) => b.startDate.localeCompare(a.startDate));
  }, [trips, formVehicleId]);

  const inputClass =
    'w-full rounded-lg border border-[#D4CEC2] dark:border-[#343A35] bg-[#FFFFFF] dark:bg-[#1E211F] px-3 text-sm text-[#1A1D1A] dark:text-[#F2EFE9] placeholder:text-[#555B55]/60 dark:placeholder:text-[#9FA6A0]/50 focus:outline-none focus:border-[#C96F43] focus:ring-2 focus:ring-[#C96F43]/20 transition-colors';

  if (dataLoading) {
    return (
      <div className="py-16 text-center text-sm text-[#555B55] dark:text-[#9FA6A0]">
        Loading vehicle &amp; trailer issues…
      </div>
    );
  }

  return (
    <div className="space-y-4 sm:space-y-5">
      {/* Hidden shared file picker for inline card media uploads */}
      <input
        ref={quickMediaInputRef}
        type="file"
        multiple
        accept="image/*,application/pdf,video/mp4,video/quicktime,video/webm"
        onChange={handleQuickMediaPicked}
        className="hidden"
      />

      {/* Header & Asset Switcher Card */}
      <section className="rounded-xl bg-[#F7F5F0] dark:bg-[#242825] border border-[#D4CEC2] dark:border-[#343A35] p-4 sm:p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="space-y-1 min-w-0">
            <div className="flex items-center gap-2">
              <AlertOctagon className="w-4 h-4 text-[#C96F43] shrink-0" />
              <h2 className="text-base sm:text-lg font-semibold text-[#1A1D1A] dark:text-[#F2EFE9]">
                {embedded ? 'Issues & Snag Log' : 'Vehicle & Trailer Issues'}
              </h2>
            </div>
            <p className="text-xs text-[#555B55] dark:text-[#9FA6A0]">
              Track unresolved snags, troubleshooting notes, photos/video clips, and link final repair invoices.
            </p>
          </div>

          <button
            type="button"
            onClick={openCreateModal}
            disabled={vehicles.length === 0}
            className="min-h-[42px] inline-flex items-center justify-center gap-1.5 px-4 rounded-lg bg-[#C96F43] hover:bg-[#B05B32] disabled:opacity-50 text-white text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap shrink-0"
          >
            <Plus className="w-4 h-4" />
            <span>Log Issue</span>
          </button>
        </div>

        {/* Inline Asset Switcher (Active Vehicle + Fleet Trailers + All Fleet) */}
        {vehicles.length > 0 && (
          <div className="pt-3 border-t border-[#D4CEC2]/80 dark:border-[#343A35]/80 space-y-2">
            <span className="block text-[11px] font-medium text-[#555B55] dark:text-[#9FA6A0]">
              Filter by Vehicle or Trailer
            </span>
            <div className="flex flex-wrap items-center gap-1.5">
              {orderedAssets.map((asset) => {
                const isSelected = selectedAssetId === asset.id;
                const openN = openCountByVehicle[asset.id] || 0;
                const isTrailer = asset.vehicleType === 'trailer';
                return (
                  <button
                    key={asset.id}
                    type="button"
                    onClick={() => setSelectedAssetId(asset.id)}
                    className={`min-h-[38px] inline-flex items-center gap-2 px-3 py-1.5 rounded-lg border text-xs font-medium transition-colors ${
                      isSelected
                        ? 'border-[#C96F43] bg-[#EBE7DF] dark:bg-[#181A18] text-[#1A1D1A] dark:text-[#F2EFE9] font-semibold'
                        : 'border-[#D4CEC2] dark:border-[#343A35] bg-transparent text-[#555B55] dark:text-[#9FA6A0] hover:border-[#87968D] hover:text-[#1A1D1A] dark:hover:text-[#F2EFE9]'
                    }`}
                  >
                    <span
                      className="w-2 h-2 rounded-full shrink-0"
                      style={{ backgroundColor: asset.color }}
                    />
                    {isTrailer ? (
                      <Caravan className="w-3.5 h-3.5 text-[#87968D] shrink-0" />
                    ) : (
                      <Truck className="w-3.5 h-3.5 text-[#87968D] shrink-0" />
                    )}
                    <span className="truncate max-w-[160px]">{asset.name}</span>
                    {openN > 0 && (
                      <span className="font-mono tabular-nums text-[11px] font-semibold text-[#C96F43]">
                        ({openN})
                      </span>
                    )}
                  </button>
                );
              })}

              <button
                type="button"
                onClick={() => setSelectedAssetId('all')}
                className={`min-h-[38px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-medium transition-colors ${
                  selectedAssetId === 'all'
                    ? 'border-[#C96F43] bg-[#EBE7DF] dark:bg-[#181A18] text-[#1A1D1A] dark:text-[#F2EFE9] font-semibold'
                    : 'border-[#D4CEC2] dark:border-[#343A35] bg-transparent text-[#555B55] dark:text-[#9FA6A0] hover:border-[#87968D] hover:text-[#1A1D1A] dark:hover:text-[#F2EFE9]'
                }`}
              >
                <span>All Fleet</span>
                {totalFleetOpenCount > 0 && (
                  <span className="font-mono tabular-nums text-[11px] font-semibold text-[#C96F43]">
                    ({totalFleetOpenCount})
                  </span>
                )}
              </button>
            </div>
          </div>
        )}

        {/* Filter Strip: Status Segmented Tabs + Severity + Search */}
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-2.5 pt-2">
          <div className="inline-flex items-center p-1 rounded-lg bg-[#EBE7DF] dark:bg-[#181A18] border border-[#D4CEC2]/70 dark:border-[#343A35]/70 self-start">
            {(
              [
                { id: 'open', label: 'Open / Active', count: counts.open },
                { id: 'resolved', label: 'Resolved', count: counts.resolved },
                { id: 'all', label: 'All', count: counts.all },
              ] as const
            ).map((tab) => {
              const active = statusFilter === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setStatusFilter(tab.id)}
                  className={`min-h-[34px] px-3 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                    active
                      ? 'bg-[#F7F5F0] dark:bg-[#242825] text-[#1A1D1A] dark:text-[#F2EFE9] font-semibold shadow-xs'
                      : 'text-[#555B55] dark:text-[#9FA6A0] hover:text-[#1A1D1A] dark:hover:text-[#F2EFE9]'
                  }`}
                >
                  {tab.label}{' '}
                  <span className="font-mono tabular-nums opacity-80">({tab.count})</span>
                </button>
              );
            })}
          </div>

          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 flex-1 md:max-w-md">
            <select
              aria-label="Filter by severity"
              value={severityFilter}
              onChange={(e) => setSeverityFilter(e.target.value as SeverityFilter)}
              className={`${inputClass} h-9 sm:w-36 shrink-0 text-xs`}
            >
              <option value="all">All Severities</option>
              <option value="critical">Critical</option>
              <option value="high">High</option>
              <option value="medium">Medium</option>
              <option value="low">Low</option>
            </select>

            <div className="relative flex-1">
              <Search className="w-3.5 h-3.5 text-[#87968D] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search title, symptoms, notes…"
                className={`${inputClass} h-9 pl-8 pr-8 text-xs`}
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  aria-label="Clear search"
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#555B55] dark:text-[#9FA6A0] hover:text-[#1A1D1A]"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </div>
        </div>
      </section>

      {/* Empty States */}
      {vehicles.length === 0 ? (
        <div className="rounded-xl bg-[#F7F5F0] dark:bg-[#242825] border border-[#D4CEC2] dark:border-[#343A35] p-8 text-center space-y-2">
          <p className="text-sm font-semibold text-[#1A1D1A] dark:text-[#F2EFE9]">
            No vehicles or trailers configured yet
          </p>
          <p className="text-xs text-[#555B55] dark:text-[#9FA6A0]">
            Add a vehicle or trailer in Fleet &amp; Trailers to start logging issues and snags.
          </p>
        </div>
      ) : filteredIssues.length === 0 ? (
        <div className="rounded-xl bg-[#F7F5F0] dark:bg-[#242825] border border-[#D4CEC2] dark:border-[#343A35] p-8 text-center space-y-3">
          <CheckCircle2 className="w-7 h-7 text-[#87968D] mx-auto" />
          <div className="space-y-1">
            <p className="text-sm font-semibold text-[#1A1D1A] dark:text-[#F2EFE9]">
              {searchQuery.trim() || severityFilter !== 'all'
                ? 'No matching issues found'
                : statusFilter === 'open'
                ? `No open snags for ${selectedAsset ? selectedAsset.name : 'your fleet'}`
                : statusFilter === 'resolved'
                ? `No resolved issues recorded yet`
                : `No issues logged yet for ${selectedAsset ? selectedAsset.name : 'your fleet'}`}
            </p>
            <p className="text-xs text-[#555B55] dark:text-[#9FA6A0]">
              {searchQuery.trim() || severityFilter !== 'all'
                ? 'Try clearing your search or severity filter.'
                : 'Log a snag whenever you spot a leak, rattle, warning light, or trailer defect to keep track until it is repaired.'}
            </p>
          </div>
          {!searchQuery.trim() && severityFilter === 'all' && statusFilter !== 'resolved' && (
            <button
              type="button"
              onClick={openCreateModal}
              className="min-h-[38px] inline-flex items-center gap-1.5 px-3.5 rounded-lg border border-[#D4CEC2] dark:border-[#343A35] hover:border-[#C96F43] text-xs font-semibold text-[#1A1D1A] dark:text-[#F2EFE9] transition-colors"
            >
              <Plus className="w-3.5 h-3.5 text-[#C96F43]" />
              <span>Log First Issue</span>
            </button>
          )}
        </div>
      ) : (
        /* Issue Cards List */
        <div className="space-y-3">
          {filteredIssues.map((issue) => {
            const asset = vehicleMap.get(issue.vehicleId);
            const unresolved = isUnresolvedIssueStatus(issue.status);
            const attachments = getEntityAttachments('issue', issue.id);
            const videoCount = attachments.filter((a) => isVideoAttachment(a.mimeType)).length;
            const linkedExpense = issue.resolvedExpenseId
              ? expenseMap.get(issue.resolvedExpenseId) || null
              : null;
            const linkedTripName = issue.tripId ? tripMap.get(issue.tripId) || null : null;
            const elapsedDays = unresolved
              ? daysBetweenIso(issue.reportedDate, todayIso())
              : daysBetweenIso(issue.reportedDate, issue.resolvedDate || todayIso());
            const uploadErr = uploadErrorByIssue[issue.id];

            return (
              <article
                key={issue.id}
                className="rounded-xl bg-[#F7F5F0] dark:bg-[#242825] border border-[#D4CEC2] dark:border-[#343A35] p-4 sm:p-5 space-y-3"
              >
                {/* Top Row: Title + Inline Status Selector + Edit/Delete */}
                <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-2.5">
                  <div className="min-w-0 space-y-1">
                    <div className="flex items-start gap-2.5">
                      <span
                        className={`w-2.5 h-2.5 rounded-full mt-1.5 shrink-0 ${
                          unresolved ? SEVERITY_DOT_CLASS[issue.severity] : 'bg-[#87968D]'
                        }`}
                        title={`Severity: ${ISSUE_SEVERITY_META[issue.severity].label}`}
                      />
                      <h3 className="text-sm sm:text-base font-semibold text-[#1A1D1A] dark:text-[#F2EFE9] leading-snug">
                        {issue.title}
                      </h3>
                    </div>

                    {/* Inline ·-separated Metadata Line (Zero Pill Soup) */}
                    <p className="text-xs text-[#555B55] dark:text-[#9FA6A0] flex flex-wrap items-center gap-x-1.5 gap-y-0.5 pl-5">
                      {(selectedAssetId === 'all' || asset?.vehicleType === 'trailer') && asset && (
                        <>
                          <span className="font-medium text-[#1A1D1A] dark:text-[#F2EFE9]">
                            {asset.name}
                            {asset.vehicleType === 'trailer' && asset.trailerType
                              ? ` (${getTrailerTypeLabel(asset.trailerType)})`
                              : ''}
                          </span>
                          <span aria-hidden="true">·</span>
                        </>
                      )}
                      <span>{ISSUE_CATEGORY_LABELS[issue.category] || issue.category}</span>
                      <span aria-hidden="true">·</span>
                      <span className={SEVERITY_TEXT_CLASS[issue.severity]}>
                        {ISSUE_SEVERITY_META[issue.severity].label}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono tabular-nums">
                        Reported {issue.reportedDate}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono tabular-nums">
                        {unresolved
                          ? elapsedDays === 0
                            ? 'Today'
                            : `${elapsedDays}d open`
                          : `Resolved in ${elapsedDays}d`}
                      </span>
                      {issue.reportedOdometer !== undefined && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="font-mono tabular-nums">
                            {formatNumber(issue.reportedOdometer)} km
                          </span>
                        </>
                      )}
                      {linkedTripName && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="inline-flex items-center gap-1">
                            <Route className="w-3 h-3 text-[#87968D]" />
                            {linkedTripName}
                          </span>
                        </>
                      )}
                    </p>
                  </div>

                  {/* Right Controls: Status Dropdown + Edit + Delete */}
                  <div className="flex items-center gap-1.5 shrink-0 pl-5 sm:pl-0">
                    <select
                      aria-label={`Status for ${issue.title}`}
                      value={issue.status}
                      onChange={(e) =>
                        void handleInlineStatusChange(issue, e.target.value as IssueStatus)
                      }
                      className="h-9 rounded-lg border border-[#D4CEC2] dark:border-[#343A35] bg-[#EBE7DF]/70 dark:bg-[#181A18] px-2.5 text-xs font-semibold text-[#1A1D1A] dark:text-[#F2EFE9] focus:outline-none focus:border-[#C96F43] cursor-pointer"
                    >
                      {(Object.keys(ISSUE_STATUS_META) as IssueStatus[]).map((st) => (
                        <option key={st} value={st}>
                          {ISSUE_STATUS_META[st].label}
                        </option>
                      ))}
                    </select>

                    <button
                      type="button"
                      onClick={() => openEditModal(issue)}
                      title="Edit issue details"
                      aria-label={`Edit ${issue.title}`}
                      className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg border border-[#D4CEC2] dark:border-[#343A35] text-[#555B55] dark:text-[#9FA6A0] hover:text-[#1A1D1A] dark:hover:text-[#F2EFE9] hover:border-[#87968D] transition-colors"
                    >
                      <Pencil className="w-3.5 h-3.5" />
                    </button>

                    {confirmDeleteId === issue.id ? (
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          disabled={deletingId === issue.id}
                          onClick={() => void handleDeleteIssue(issue.id)}
                          className="min-h-[36px] px-2.5 rounded-lg bg-[#B5473A] hover:bg-[#99382D] text-white text-xs font-semibold transition-colors"
                        >
                          {deletingId === issue.id ? 'Deleting…' : 'Confirm'}
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(null)}
                          className="min-h-[36px] px-2 rounded-lg border border-[#D4CEC2] dark:border-[#343A35] text-xs text-[#555B55] dark:text-[#9FA6A0]"
                        >
                          Cancel
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(issue.id)}
                        title="Delete issue"
                        aria-label={`Delete ${issue.title}`}
                        className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg border border-[#D4CEC2] dark:border-[#343A35] text-[#555B55] dark:text-[#9FA6A0] hover:text-[#B5473A] hover:border-[#B5473A]/50 transition-colors"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>

                {/* Symptoms & Troubleshooting Notes */}
                {(issue.symptoms || issue.troubleshootingNotes) && (
                  <div className="pl-5 space-y-2.5">
                    {issue.symptoms && (
                      <div className="text-xs sm:text-[13px] text-[#1A1D1A] dark:text-[#F2EFE9] leading-relaxed">
                        <span className="font-semibold text-[#555B55] dark:text-[#9FA6A0] mr-1.5">
                          Symptoms:
                        </span>
                        {issue.symptoms}
                      </div>
                    )}

                    {issue.troubleshootingNotes && (
                      <div className="rounded-lg bg-[#EBE7DF]/65 dark:bg-[#181A18]/65 border border-[#D4CEC2]/70 dark:border-[#343A35]/70 px-3 py-2.5 space-y-1">
                        <div className="flex items-center gap-1.5 text-[11px] font-semibold text-[#555B55] dark:text-[#9FA6A0]">
                          <ClipboardList className="w-3.5 h-3.5 text-[#87968D]" />
                          <span>Troubleshooting Log</span>
                        </div>
                        <p className="text-xs text-[#1A1D1A] dark:text-[#F2EFE9] whitespace-pre-line leading-relaxed">
                          {issue.troubleshootingNotes}
                        </p>
                      </div>
                    )}
                  </div>
                )}

                {/* Inline Quick Append Troubleshooting Note Composer */}
                {noteComposerIssueId === issue.id && (
                  <div className="pl-5">
                    <div className="rounded-lg border border-[#C96F43]/50 bg-[#EBE7DF]/70 dark:bg-[#181A18]/70 p-3 space-y-2">
                      <label
                        htmlFor={`note-input-${issue.id}`}
                        className="block text-[11px] font-semibold text-[#1A1D1A] dark:text-[#F2EFE9]"
                      >
                        Append Troubleshooting Note (auto-stamped {todayIso()})
                      </label>
                      <textarea
                        id={`note-input-${issue.id}`}
                        rows={2}
                        value={noteDraft}
                        onChange={(e) => setNoteDraft(e.target.value)}
                        placeholder="e.g. Blew out driver-side drain tube with compressed air; testing after next rain."
                        className={`${inputClass} py-2 text-xs`}
                      />
                      <div className="flex items-center justify-end gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            setNoteComposerIssueId(null);
                            setNoteDraft('');
                          }}
                          className="min-h-[34px] px-3 rounded-lg border border-[#D4CEC2] dark:border-[#343A35] text-xs font-medium text-[#555B55] dark:text-[#9FA6A0]"
                        >
                          Cancel
                        </button>
                        <button
                          type="button"
                          disabled={!noteDraft.trim() || savingNoteId === issue.id}
                          onClick={() => void handleAppendTroubleshootingNote(issue)}
                          className="min-h-[34px] px-3 rounded-lg bg-[#C96F43] hover:bg-[#B05B32] disabled:opacity-50 text-white text-xs font-semibold"
                        >
                          {savingNoteId === issue.id ? 'Saving…' : 'Add Note'}
                        </button>
                      </div>
                    </div>
                  </div>
                )}

                {/* Inline Manual Resolve Panel */}
                {resolvePanelIssueId === issue.id && unresolved && (
                  <div className="pl-5">
                    <div className="rounded-lg border border-[#87968D] bg-[#EBE7DF]/75 dark:bg-[#181A18]/75 p-3.5 space-y-3">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-[#1A1D1A] dark:text-[#F2EFE9]">
                          Mark Issue Resolved (Manual)
                        </span>
                        <button
                          type="button"
                          onClick={() => setResolvePanelIssueId(null)}
                          className="text-xs text-[#555B55] dark:text-[#9FA6A0] hover:text-[#1A1D1A]"
                        >
                          Cancel
                        </button>
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                        <div>
                          <label className="block text-[11px] font-medium text-[#555B55] dark:text-[#9FA6A0] mb-1">
                            Resolved Date
                          </label>
                          <IsoDateInput
                            value={resolveDateDraft}
                            onChange={setResolveDateDraft}
                            ariaLabel="Resolved Date"
                            className={`${inputClass} h-9 text-xs`}
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] font-medium text-[#555B55] dark:text-[#9FA6A0] mb-1">
                            Resolved Odometer (Optional, km)
                          </label>
                          <input
                            type="number"
                            inputMode="numeric"
                            min="0"
                            value={resolveOdoDraft}
                            onChange={(e) => setResolveOdoDraft(e.target.value)}
                            placeholder={
                              asset?.vehicleType === 'trailer' ? 'Not required for trailers' : 'e.g. 9250'
                            }
                            className={`${inputClass} h-9 text-xs font-mono tabular-nums`}
                          />
                        </div>
                      </div>
                      <div>
                        <label className="block text-[11px] font-medium text-[#555B55] dark:text-[#9FA6A0] mb-1">
                          Resolution Summary (Optional)
                        </label>
                        <input
                          type="text"
                          value={resolveNoteDraft}
                          onChange={(e) => setResolveNoteDraft(e.target.value)}
                          placeholder="e.g. DIY drain tube clear — verified dry after heavy rain"
                          className={`${inputClass} h-9 text-xs`}
                        />
                      </div>
                      <div className="flex flex-wrap items-center justify-end gap-2">
                        <button
                          type="button"
                          disabled={resolvingIssueId === issue.id}
                          onClick={() => void handleConfirmManualResolve(issue)}
                          className="min-h-[36px] inline-flex items-center gap-1.5 px-3.5 rounded-lg bg-[#87968D] hover:bg-[#718278] text-white text-xs font-semibold transition-colors"
                        >
                          <Check className="w-3.5 h-3.5" />
                          <span>
                            {resolvingIssueId === issue.id ? 'Resolving…' : 'Confirm Resolved'}
                          </span>
                        </button>
                      </div>
                    </div>
                  </div>
                )}

                {/* Upload Validation Error Banner */}
                {uploadErr && (
                  <div className="pl-5">
                    <p className="text-xs text-[#B5473A] dark:text-[#F07E68] font-medium">
                      {uploadErr}
                    </p>
                  </div>
                )}

                {/* Footer Action Bar: Media + Notes + Resolution / Linked Invoice */}
                <div className="pl-5 pt-2.5 border-t border-[#D4CEC2]/70 dark:border-[#343A35]/70 flex flex-wrap items-center justify-between gap-2.5">
                  <div className="flex flex-wrap items-center gap-2">
                    {/* View Media Lightbox Button */}
                    {attachments.length > 0 && (
                      <button
                        type="button"
                        onClick={() => setViewerIssue(issue)}
                        className="min-h-[34px] inline-flex items-center gap-1.5 px-2.5 rounded-lg border border-[#D4CEC2] dark:border-[#343A35] bg-[#EBE7DF]/60 dark:bg-[#181A18]/60 hover:border-[#C96F43] text-xs font-medium text-[#1A1D1A] dark:text-[#F2EFE9] transition-colors"
                      >
                        {videoCount > 0 ? (
                          <Film className="w-3.5 h-3.5 text-[#C96F43]" />
                        ) : (
                          <Paperclip className="w-3.5 h-3.5 text-[#87968D]" />
                        )}
                        <span className="font-mono tabular-nums">
                          {attachments.length} {attachments.length === 1 ? 'file' : 'files'}
                        </span>
                        {videoCount > 0 && (
                          <span className="text-[11px] text-[#555B55] dark:text-[#9FA6A0]">
                            ({videoCount} video)
                          </span>
                        )}
                      </button>
                    )}

                    {/* Quick Attach Photo / Video Button */}
                    <button
                      type="button"
                      disabled={uploadingIssueId === issue.id}
                      onClick={() => handleTriggerQuickMedia(issue.id)}
                      className="min-h-[34px] inline-flex items-center gap-1.5 px-2.5 rounded-lg border border-[#D4CEC2] dark:border-[#343A35] hover:border-[#87968D] text-xs font-medium text-[#555B55] dark:text-[#9FA6A0] hover:text-[#1A1D1A] dark:hover:text-[#F2EFE9] transition-colors"
                    >
                      {uploadingIssueId === issue.id ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin text-[#C96F43]" />
                      ) : (
                        <Upload className="w-3.5 h-3.5 text-[#87968D]" />
                      )}
                      <span>{uploadingIssueId === issue.id ? 'Attaching…' : 'Photo / Video'}</span>
                    </button>

                    {/* Add Troubleshooting Note */}
                    <button
                      type="button"
                      onClick={() => {
                        setNoteComposerIssueId((prev) => (prev === issue.id ? null : issue.id));
                        setNoteDraft('');
                      }}
                      className="min-h-[34px] inline-flex items-center gap-1.5 px-2.5 rounded-lg border border-[#D4CEC2] dark:border-[#343A35] hover:border-[#87968D] text-xs font-medium text-[#555B55] dark:text-[#9FA6A0] hover:text-[#1A1D1A] dark:hover:text-[#F2EFE9] transition-colors"
                    >
                      <MessageSquarePlus className="w-3.5 h-3.5 text-[#87968D]" />
                      <span>Add Note</span>
                    </button>
                  </div>

                  {/* Right Side: Resolution Controls or Linked Repair Expense */}
                  <div className="flex flex-wrap items-center gap-2">
                    {unresolved ? (
                      <>
                        <button
                          type="button"
                          onClick={() => {
                            setResolvePanelIssueId((prev) =>
                              prev === issue.id ? null : issue.id
                            );
                            setResolveDateDraft(todayIso());
                            setResolveOdoDraft(getSuggestedOdometerForAsset(issue.vehicleId));
                            setResolveNoteDraft('');
                          }}
                          className="min-h-[34px] inline-flex items-center gap-1.5 px-3 rounded-lg border border-[#D4CEC2] dark:border-[#343A35] hover:border-[#87968D] text-xs font-semibold text-[#1A1D1A] dark:text-[#F2EFE9] transition-colors"
                        >
                          <CheckCircle2 className="w-3.5 h-3.5 text-[#87968D]" />
                          <span>Mark Resolved</span>
                        </button>

                        {onLogRepairForIssue && (
                          <button
                            type="button"
                            onClick={() => onLogRepairForIssue(issue)}
                            className="min-h-[34px] inline-flex items-center gap-1.5 px-3 rounded-lg bg-[#C96F43] hover:bg-[#B05B32] text-white text-xs font-semibold transition-colors"
                          >
                            <Wrench className="w-3.5 h-3.5" />
                            <span>Log Repair</span>
                          </button>
                        )}
                      </>
                    ) : (
                      <>
                        <span className="text-xs text-[#555B55] dark:text-[#9FA6A0] font-mono tabular-nums">
                          Resolved {issue.resolvedDate || '—'}
                          {issue.resolvedOdometer !== undefined
                            ? ` · ${formatNumber(issue.resolvedOdometer)} km`
                            : ''}
                        </span>

                        {linkedExpense && onViewExpense && (
                          <button
                            type="button"
                            onClick={() => onViewExpense(linkedExpense)}
                            className="min-h-[34px] inline-flex items-center gap-1.5 px-2.5 rounded-lg border border-[#87968D]/60 bg-[#87968D]/10 hover:border-[#C96F43] text-xs font-semibold text-[#1A1D1A] dark:text-[#F2EFE9] transition-colors"
                          >
                            <ExternalLink className="w-3.5 h-3.5 text-[#C96F43]" />
                            <span className="font-mono tabular-nums">
                              {formatCurrency(linkedExpense.totalCost)}
                            </span>
                            {linkedExpense.vendor && (
                              <span className="truncate max-w-[140px] font-normal text-[#555B55] dark:text-[#9FA6A0]">
                                · {linkedExpense.vendor}
                              </span>
                            )}
                          </button>
                        )}

                        <button
                          type="button"
                          onClick={() => void handleInlineStatusChange(issue, 'open')}
                          className="min-h-[34px] inline-flex items-center gap-1 px-2.5 rounded-lg border border-[#D4CEC2] dark:border-[#343A35] hover:border-[#87968D] text-xs font-medium text-[#555B55] dark:text-[#9FA6A0] hover:text-[#1A1D1A] dark:hover:text-[#F2EFE9] transition-colors"
                        >
                          <RotateCcw className="w-3.5 h-3.5" />
                          <span>Reopen</span>
                        </button>
                      </>
                    )}
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* Create / Edit Issue Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4">
          <div
            className="fixed inset-0 bg-[#181A18]/60 backdrop-blur-[2px]"
            onClick={() => !savingForm && setModalOpen(false)}
            aria-hidden="true"
          />
          <div
            role="dialog"
            aria-modal="true"
            aria-label={editingIssue ? 'Edit Issue' : 'Log Vehicle or Trailer Issue'}
            className="relative z-10 w-full max-w-xl max-h-[90vh] flex flex-col rounded-xl bg-[#F7F5F0] dark:bg-[#242825] border border-[#D4CEC2] dark:border-[#343A35] shadow-xl overflow-hidden"
          >
            <div className="flex items-center justify-between px-4 sm:px-5 py-3.5 border-b border-[#D4CEC2] dark:border-[#343A35]">
              <h3 className="text-sm sm:text-base font-semibold text-[#1A1D1A] dark:text-[#F2EFE9]">
                {editingIssue ? 'Edit Issue / Snag' : 'Log Vehicle or Trailer Issue'}
              </h3>
              <button
                type="button"
                disabled={savingForm}
                onClick={() => setModalOpen(false)}
                aria-label="Close modal"
                className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-lg text-[#555B55] dark:text-[#9FA6A0] hover:bg-[#EBE7DF] dark:hover:bg-[#181A18]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form
              onSubmit={handleSaveModal}
              className="flex-1 overflow-y-auto px-4 sm:px-5 py-4 space-y-3.5"
            >
              {formError && (
                <div className="rounded-lg border border-[#B5473A]/40 bg-[#B5473A]/10 px-3 py-2 text-xs font-medium text-[#B5473A] dark:text-[#F07E68]">
                  {formError}
                </div>
              )}

              {/* Asset & Title */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label
                    htmlFor="issue-asset"
                    className="block text-xs font-medium text-[#555B55] dark:text-[#9FA6A0] mb-1"
                  >
                    Vehicle / Trailer *
                  </label>
                  <select
                    id="issue-asset"
                    value={formVehicleId}
                    onChange={(e) => {
                      const nextId = e.target.value;
                      setFormVehicleId(nextId);
                      setFormTripId('');
                      if (!editingIssue) {
                        setFormReportedOdo(getSuggestedOdometerForAsset(nextId));
                      }
                    }}
                    className={`${inputClass} h-10`}
                    required
                  >
                    <option value="">Select asset…</option>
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
                            {t.trailerType ? ` · ${getTrailerTypeLabel(t.trailerType)}` : ''}
                          </option>
                        ))}
                      </optgroup>
                    )}
                  </select>
                </div>

                <div>
                  <label
                    htmlFor="issue-category"
                    className="block text-xs font-medium text-[#555B55] dark:text-[#9FA6A0] mb-1"
                  >
                    Category
                  </label>
                  <select
                    id="issue-category"
                    value={formCategory}
                    onChange={(e) => setFormCategory(e.target.value as IssueCategory)}
                    className={`${inputClass} h-10`}
                  >
                    {ISSUE_CATEGORIES.map((cat) => (
                      <option key={cat.id} value={cat.id}>
                        {cat.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label
                  htmlFor="issue-title"
                  className="block text-xs font-medium text-[#555B55] dark:text-[#9FA6A0] mb-1"
                >
                  Issue Title *
                </label>
                <input
                  id="issue-title"
                  type="text"
                  maxLength={140}
                  required
                  value={formTitle}
                  onChange={(e) => setFormTitle(e.target.value)}
                  placeholder="e.g. Sunroof leaking into driver A-pillar"
                  className={`${inputClass} h-10`}
                />
              </div>

              {/* Severity, Status, Date */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label
                    htmlFor="issue-severity"
                    className="block text-xs font-medium text-[#555B55] dark:text-[#9FA6A0] mb-1"
                  >
                    Severity
                  </label>
                  <select
                    id="issue-severity"
                    value={formSeverity}
                    onChange={(e) => setFormSeverity(e.target.value as IssueSeverity)}
                    className={`${inputClass} h-10`}
                  >
                    <option value="low">Low</option>
                    <option value="medium">Medium</option>
                    <option value="high">High</option>
                    <option value="critical">Critical</option>
                  </select>
                </div>

                <div>
                  <label
                    htmlFor="issue-status"
                    className="block text-xs font-medium text-[#555B55] dark:text-[#9FA6A0] mb-1"
                  >
                    Status
                  </label>
                  <select
                    id="issue-status"
                    value={formStatus}
                    onChange={(e) => {
                      const st = e.target.value as IssueStatus;
                      setFormStatus(st);
                      if (st === 'resolved' && !formResolvedDate) {
                        setFormResolvedDate(todayIso());
                      }
                    }}
                    className={`${inputClass} h-10`}
                  >
                    {(Object.keys(ISSUE_STATUS_META) as IssueStatus[]).map((st) => (
                      <option key={st} value={st}>
                        {ISSUE_STATUS_META[st].label}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label
                    htmlFor="issue-reported-date"
                    className="block text-xs font-medium text-[#555B55] dark:text-[#9FA6A0] mb-1"
                  >
                    Reported Date *
                  </label>
                  <IsoDateInput
                    id="issue-reported-date"
                    ariaLabel="Reported Date"
                    value={formReportedDate}
                    onChange={setFormReportedDate}
                    className={`${inputClass} h-10`}
                  />
                </div>
              </div>

              {/* Reported Odometer & Linked Trip */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label
                    htmlFor="issue-reported-odo"
                    className="block text-xs font-medium text-[#555B55] dark:text-[#9FA6A0] mb-1"
                  >
                    Reported Odometer (Optional, km)
                  </label>
                  <input
                    id="issue-reported-odo"
                    type="number"
                    inputMode="numeric"
                    min="0"
                    value={formReportedOdo}
                    onChange={(e) => setFormReportedOdo(e.target.value)}
                    placeholder={
                      vehicleMap.get(formVehicleId)?.vehicleType === 'trailer'
                        ? 'Not required for trailers'
                        : 'e.g. 8380'
                    }
                    className={`${inputClass} h-10 font-mono tabular-nums`}
                  />
                </div>

                <div>
                  <label
                    htmlFor="issue-trip"
                    className="block text-xs font-medium text-[#555B55] dark:text-[#9FA6A0] mb-1"
                  >
                    Discovered on Trip (Optional)
                  </label>
                  <select
                    id="issue-trip"
                    value={formTripId}
                    onChange={(e) => setFormTripId(e.target.value)}
                    className={`${inputClass} h-10`}
                  >
                    <option value="">No Trip Linked</option>
                    {modalEligibleTrips.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.name} ({t.startDate})
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Symptoms */}
              <div>
                <label
                  htmlFor="issue-symptoms"
                  className="block text-xs font-medium text-[#555B55] dark:text-[#9FA6A0] mb-1"
                >
                  Symptoms / What You Observed
                </label>
                <textarea
                  id="issue-symptoms"
                  rows={2}
                  value={formSymptoms}
                  onChange={(e) => setFormSymptoms(e.target.value)}
                  placeholder="Describe when it happens, noises, water ingress, warning codes…"
                  className={`${inputClass} py-2`}
                />
              </div>

              {/* Troubleshooting Notes */}
              <div>
                <label
                  htmlFor="issue-notes"
                  className="block text-xs font-medium text-[#555B55] dark:text-[#9FA6A0] mb-1"
                >
                  Troubleshooting Notes &amp; Next Steps
                </label>
                <textarea
                  id="issue-notes"
                  rows={3}
                  value={formNotes}
                  onChange={(e) => setFormNotes(e.target.value)}
                  placeholder="Steps tried, parts needed, dealer quotes…"
                  className={`${inputClass} py-2`}
                />
              </div>

              {/* Resolved Fields when Status is Resolved */}
              {formStatus === 'resolved' && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 rounded-lg border border-[#87968D]/50 bg-[#EBE7DF]/50 dark:bg-[#181A18]/50 p-3">
                  <div>
                    <label
                      htmlFor="issue-resolved-date"
                      className="block text-xs font-medium text-[#555B55] dark:text-[#9FA6A0] mb-1"
                    >
                      Resolved Date
                    </label>
                    <IsoDateInput
                      id="issue-resolved-date"
                      ariaLabel="Resolved Date"
                      value={formResolvedDate}
                      onChange={setFormResolvedDate}
                      className={`${inputClass} h-9 text-xs`}
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="issue-resolved-odo"
                      className="block text-xs font-medium text-[#555B55] dark:text-[#9FA6A0] mb-1"
                    >
                      Resolved Odometer (km)
                    </label>
                    <input
                      id="issue-resolved-odo"
                      type="number"
                      inputMode="numeric"
                      min="0"
                      value={formResolvedOdo}
                      onChange={(e) => setFormResolvedOdo(e.target.value)}
                      className={`${inputClass} h-9 text-xs font-mono tabular-nums`}
                    />
                  </div>
                </div>
              )}

              {/* Media Attachment Picker (Photos 15 MB max, Video Clips 25 MB max) */}
              <div className="rounded-lg border border-[#D4CEC2] dark:border-[#343A35] bg-[#EBE7DF]/50 dark:bg-[#181A18]/50 p-3 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <span className="block text-xs font-semibold text-[#1A1D1A] dark:text-[#F2EFE9]">
                      Photos, PDFs &amp; Video Clips (Optional)
                    </span>
                    <span className="block text-[11px] text-[#555B55] dark:text-[#9FA6A0]">
                      Photos/PDFs up to 15 MB · MP4, MOV, WebM video clips up to 25 MB
                    </span>
                  </div>
                  <input
                    ref={modalFileInputRef}
                    type="file"
                    multiple
                    accept="image/*,application/pdf,video/mp4,video/quicktime,video/webm"
                    onChange={handleModalFilesPicked}
                    className="hidden"
                  />
                  <button
                    type="button"
                    onClick={() => modalFileInputRef.current?.click()}
                    className="min-h-[34px] inline-flex items-center gap-1.5 px-3 rounded-lg border border-[#D4CEC2] dark:border-[#343A35] bg-[#F7F5F0] dark:bg-[#242825] hover:border-[#C96F43] text-xs font-semibold text-[#1A1D1A] dark:text-[#F2EFE9] shrink-0"
                  >
                    <Upload className="w-3.5 h-3.5 text-[#C96F43]" />
                    <span>Add Files</span>
                  </button>
                </div>

                {formFiles.length > 0 && (
                  <ul className="space-y-1.5 pt-1">
                    {formFiles.map((file, idx) => {
                      const isVid = isVideoAttachment(file.type);
                      const isPdf = file.type === 'application/pdf';
                      return (
                        <li
                          key={`${file.name}-${idx}`}
                          className="flex items-center justify-between gap-2 rounded-md bg-[#F7F5F0] dark:bg-[#242825] border border-[#D4CEC2]/70 dark:border-[#343A35]/70 px-2.5 py-1.5 text-xs"
                        >
                          <div className="flex items-center gap-2 min-w-0">
                            {isVid ? (
                              <Film className="w-3.5 h-3.5 text-[#C96F43] shrink-0" />
                            ) : isPdf ? (
                              <FileText className="w-3.5 h-3.5 text-[#87968D] shrink-0" />
                            ) : (
                              <ImageIcon className="w-3.5 h-3.5 text-[#87968D] shrink-0" />
                            )}
                            <span className="truncate text-[#1A1D1A] dark:text-[#F2EFE9]">
                              {file.name}
                            </span>
                            <span className="text-[11px] font-mono text-[#555B55] dark:text-[#9FA6A0] shrink-0">
                              {formatBytes(file.size)}
                            </span>
                          </div>
                          <button
                            type="button"
                            onClick={() =>
                              setFormFiles((prev) => prev.filter((_, i) => i !== idx))
                            }
                            aria-label={`Remove ${file.name}`}
                            className="text-[#555B55] dark:text-[#9FA6A0] hover:text-[#B5473A] p-0.5"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-[#D4CEC2] dark:border-[#343A35]">
                <button
                  type="button"
                  disabled={savingForm}
                  onClick={() => setModalOpen(false)}
                  className="min-h-[40px] px-4 rounded-lg border border-[#D4CEC2] dark:border-[#343A35] text-xs font-semibold text-[#555B55] dark:text-[#9FA6A0] hover:text-[#1A1D1A] dark:hover:text-[#F2EFE9]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingForm}
                  className="min-h-[40px] inline-flex items-center gap-1.5 px-4 rounded-lg bg-[#C96F43] hover:bg-[#B05B32] disabled:opacity-50 text-white text-xs font-semibold"
                >
                  {savingForm && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  <span>
                    {savingForm
                      ? 'Saving…'
                      : editingIssue
                      ? 'Save Changes'
                      : 'Log Issue'}
                  </span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Photo / Video / PDF Attachment Lightbox */}
      {viewerIssue && (
        <React.Suspense fallback={<ViewLoadingSkeleton variant="modal" />}>
          <ReceiptViewerModal
            entityType="issue"
            entityId={viewerIssue.id}
            title={`${viewerIssue.title} · ${
              vehicleMap.get(viewerIssue.vehicleId)?.name || 'Vehicle'
            }`}
            onClose={() => setViewerIssue(null)}
          />
        </React.Suspense>
      )}
    </div>
  );
};
