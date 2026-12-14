import React, { Suspense, lazy, useEffect, useMemo, useState } from 'react';
import {
  AlertOctagon,
  AlertTriangle,
  BarChart3,
  BookOpen,
  Caravan,
  ChevronDown,
  ClipboardCheck,
  History,
  ListChecks,
  Package,
  Plus,
  PlusCircle,
  Route,
  Settings,
  Truck,
  WifiOff,
  X,
} from 'lucide-react';
import { useFleet } from './context/FleetContext';
import { useRecords } from './context/RecordsContext';
import { useSync, useToasts } from './context/SyncContext';
import { QuickAddDrawer, type QuickAddDefaults } from './components/QuickAddDrawer';
import { DashboardView } from './components/DashboardView';
import { LedgerView } from './components/LedgerView';
import { ErrorBoundary } from './components/ErrorBoundary';
import { ViewLoadingSkeleton } from './components/ViewLoadingSkeleton';

const FleetView = lazy(() =>
  import('./components/FleetView').then((m) => ({ default: m.FleetView }))
);
const VehicleReportView = lazy(() =>
  import('./components/VehicleReportView').then((m) => ({ default: m.VehicleReportView }))
);
const BatchEntryView = lazy(() =>
  import('./components/BatchEntryView').then((m) => ({ default: m.BatchEntryView }))
);
const TripsView = lazy(() =>
  import('./components/TripsView').then((m) => ({ default: m.TripsView }))
);
const SettingsView = lazy(() =>
  import('./components/SettingsView').then((m) => ({ default: m.SettingsView }))
);
const IssuesView = lazy(() =>
  import('./components/IssuesView').then((m) => ({ default: m.IssuesView }))
);
const ChecklistsView = lazy(() =>
  import('./components/ChecklistsView').then((m) => ({ default: m.ChecklistsView }))
);
const PartsShelfView = lazy(() =>
  import('./components/PartsShelfView').then((m) => ({ default: m.PartsShelfView }))
);
const ChangelogModal = lazy(() =>
  import('./components/ChangelogModal').then((m) => ({ default: m.ChangelogModal }))
);
const ConflictResolutionModal = lazy(() =>
  import('./components/ConflictResolutionModal').then((m) => ({
    default: m.ConflictResolutionModal,
  }))
);
import { calculateChecklistDueItems } from './data/checklistDue';
import { HouseholdSetupModal } from './components/HouseholdSetupModal';
import { SyncStatusBadge } from './components/SyncStatusBadge';
import { VehicleSwitchModal } from './components/VehicleSwitchModal';
import { PWAInstallButton } from './components/PWAInstallButton';
import { PWAInstallPrompt } from './components/PWAInstallPrompt';
import { PWAUpdateBanner } from './components/PWAUpdateBanner';
import { MaintenanceNotificationManager } from './components/MaintenanceNotificationManager';
import { APP_VERSION } from './data/changelog';
import {
  getTrailerTypeLabel,
  isUnresolvedIssueStatus,
  type AppView,
  type Expense,
  type VehicleIssue,
  type VehicleReportTab,
} from './types';

function getInitialAdaptiveView(): AppView {
  if (typeof window !== 'undefined' && window.innerWidth < 768) {
    return 'entry';
  }
  return 'dashboard';
}

const RigStatsMark: React.FC = () => (
  <svg viewBox="0 0 36 36" className="w-7 h-7 shrink-0" aria-hidden="true">
    <rect width="36" height="36" rx="8" fill="#181A18" />
    <path
      d="M 8 23 A 10 10 0 1 1 28 23"
      fill="none"
      stroke="#87968D"
      strokeWidth="3.2"
      strokeLinecap="round"
    />
    <path
      d="M 23.5 11.5 A 10 10 0 0 1 28 23"
      fill="none"
      stroke="#C96F43"
      strokeWidth="3.2"
      strokeLinecap="round"
    />
    <line
      x1="18"
      y1="21"
      x2="24"
      y2="14"
      stroke="#EBE7DF"
      strokeWidth="2.2"
      strokeLinecap="round"
    />
    <circle cx="18" cy="21" r="2.4" fill="#C96F43" />
  </svg>
);

const SidebarDriverInfo: React.FC = React.memo(() => {
  const { driverDisplayName, mode, profile } = useSync();
  return (
    <>
      <p className="text-xs font-semibold text-[#1A1D1A] dark:text-[#F2EFE9] truncate">
        {driverDisplayName}
      </p>
      {mode === 'synced' && profile.householdName && (
        <p className="text-[11px] text-[#555B55] dark:text-[#9FA6A0] truncate">
          {profile.householdName}
        </p>
      )}
    </>
  );
});
SidebarDriverInfo.displayName = 'SidebarDriverInfo';

const ConflictBadge: React.FC = React.memo(() => {
  const { syncConflicts, openConflictModal } = useSync();
  if (syncConflicts.length === 0) return null;
  return (
    <button
      type="button"
      onClick={openConflictModal}
      title="Review deferred sync conflicts"
      aria-label={`Review ${syncConflicts.length} sync conflict${syncConflicts.length === 1 ? '' : 's'}`}
      className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-[#C96F43]/15 hover:bg-[#C96F43]/25 text-[#C96F43] text-[11px] font-semibold transition-colors"
    >
      <AlertTriangle className="w-3.5 h-3.5" />
      {syncConflicts.length}
    </button>
  );
});
ConflictBadge.displayName = 'ConflictBadge';

const ConflictModalGate: React.FC = React.memo(() => {
  const { syncConflicts, conflictModalOpen } = useSync();
  if (syncConflicts.length === 0 || !conflictModalOpen) return null;
  return (
    <ErrorBoundary compact resetKey="conflict-modal">
      <Suspense fallback={<ViewLoadingSkeleton variant="modal" />}>
        <ConflictResolutionModal />
      </Suspense>
    </ErrorBoundary>
  );
});
ConflictModalGate.displayName = 'ConflictModalGate';

const OfflineBanner: React.FC = React.memo(() => {
  const { isOnline } = useSync();
  if (isOnline) return null;
  return (
    <div
      role="status"
      aria-live="polite"
      aria-atomic="true"
      className="print:hidden px-4 md:px-5 lg:px-8 py-2 bg-[#C96F43]/15 border-b border-[#C96F43]/30 flex items-center gap-2 text-xs font-medium text-[#1A1D1A] dark:text-[#F2EFE9]"
    >
      <WifiOff className="w-3.5 h-3.5 text-[#C96F43] shrink-0" />
      <span>Offline Mode — Entries save locally and sync automatically once back online.</span>
    </div>
  );
});
OfflineBanner.displayName = 'OfflineBanner';

const ToastStack: React.FC = React.memo(() => {
  const { toasts, dismissToast } = useToasts();
  if (toasts.length === 0) return null;
  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed bottom-20 md:bottom-6 inset-x-3.5 sm:inset-x-auto sm:right-6 z-50 flex flex-col gap-2 sm:max-w-sm"
    >
      {toasts.map((toast) => (
        <div
          key={toast.id}
          className={`flex items-center justify-between gap-2 rounded-lg pl-4 pr-1.5 py-1.5 sm:py-2.5 text-xs font-medium shadow-md border ${
            toast.variant === 'error'
              ? 'bg-[#C96F43] text-white border-[#B05B32]'
              : 'bg-[#181A18] dark:bg-[#F7F5F0] text-[#F2EFE9] dark:text-[#1A1D1A] border-[#343A35] dark:border-[#D4CEC2]'
          }`}
        >
          <span className="py-1">{toast.text}</span>
          <button
            type="button"
            onClick={() => dismissToast(toast.id)}
            aria-label="Dismiss notification"
            className="min-h-[44px] min-w-[44px] sm:min-h-[32px] sm:min-w-[32px] flex items-center justify-center rounded-md opacity-80 hover:opacity-100 shrink-0"
          >
            <X className="w-4 h-4 sm:w-3.5 sm:h-3.5" />
          </button>
        </div>
      ))}
    </div>
  );
});
ToastStack.displayName = 'ToastStack';

export default function App() {
  const {
    vehicles,
    motorizedVehicles,
    trailers,
    activeVehicle,
    activeVehicleId,
    requestVehicleSwitch,
  } = useFleet();
  const {
    expenses,
    trips,
    tireEvents,
    vehicleIssues,
    checklistTemplates,
    checklistRuns,
  } = useRecords();

  const [activeView, setActiveView] = useState<AppView>(getInitialAdaptiveView);
  const [issuesTargetVehicleId, setIssuesTargetVehicleId] = useState<string | null>(null);
  const [checklistsNav, setChecklistsNav] = useState<{
    vehicleId: string | null;
    runId: string | null;
    templateId: string | null;
    seq: number;
  }>({ vehicleId: null, runId: null, templateId: null, seq: 0 });
  const [reportNav, setReportNav] = useState<{
    vehicleId: string | null;
    tab: VehicleReportTab;
    seq: number;
  }>({ vehicleId: null, tab: 'overview', seq: 0 });
  const [tripNav, setTripNav] = useState<{
    tripId: string | null;
    seq: number;
  }>({ tripId: null, seq: 0 });
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [editingExpense, setEditingExpense] = useState<Expense | null>(null);
  const [quickAddDefaults, setQuickAddDefaults] = useState<QuickAddDefaults | null>(null);
  const [changelogOpen, setChangelogOpen] = useState(false);
  const [hasUnseenRelease, setHasUnseenRelease] = useState<boolean>(() => {
    try {
      const seen = localStorage.getItem('rigstats_last_seen_version_v1');
      return seen !== null && seen !== APP_VERSION;
    } catch {
      return false;
    }
  });

  useEffect(() => {
    void navigator.storage?.persist?.().catch(() => undefined);
  }, []);

  const openIssuesCount = vehicleIssues.filter((i) => isUnresolvedIssueStatus(i.status)).length;

  const checklistsAttentionCount = useMemo(() => {
    return calculateChecklistDueItems(
      checklistTemplates,
      checklistRuns,
      vehicles,
      expenses,
      tireEvents,
      undefined,
      trips
    ).filter(
      (item) =>
        !item.isSnoozed &&
        (Boolean(item.activeRun) || item.dueState === 'overdue' || item.dueState === 'due_soon')
    ).length;
  }, [checklistTemplates, checklistRuns, vehicles, expenses, tireEvents, trips]);

  const openVehicleReport = (vehicleId?: string, tab: VehicleReportTab = 'overview') => {
    setReportNav((prev) => ({
      vehicleId: vehicleId || activeVehicleId || prev.vehicleId,
      tab,
      seq: prev.seq + 1,
    }));
    setActiveView('reports');
  };

  const openIssuesView = (vehicleId?: string) => {
    setIssuesTargetVehicleId(vehicleId || activeVehicleId || null);
    setActiveView('issues');
  };

  const openChecklistsView = (opts?: {
    vehicleId?: string;
    runId?: string;
    templateId?: string;
  }) => {
    setChecklistsNav((prev) => ({
      vehicleId: opts?.vehicleId ?? null,
      runId: opts?.runId ?? null,
      templateId: opts?.templateId ?? null,
      seq: prev.seq + 1,
    }));
    setActiveView('checklists');
  };

  const openTrip = (tripId: string) => {
    setTripNav((prev) => ({
      tripId,
      seq: prev.seq + 1,
    }));
    setActiveView('trips');
  };

  const handleLogRepairForIssue = (issue: VehicleIssue) => {
    openQuickAdd({
      vehicleId: issue.vehicleId,
      type: 'maintenance',
      subCategory: 'Repairs',
      defaultNotes: `Repair: ${issue.title}`,
      preselectedIssueIds: [issue.id],
    });
  };

  const openChangelog = () => {
    setChangelogOpen(true);
    setHasUnseenRelease(false);
    try {
      localStorage.setItem('rigstats_last_seen_version_v1', APP_VERSION);
    } catch {
      // ignore storage errors
    }
  };

  const openQuickAdd = (defaults?: QuickAddDefaults) => {
    setEditingExpense(null);
    setQuickAddDefaults(defaults || null);
    setDrawerOpen(true);
  };

  const openEditExpense = (expense: Expense) => {
    setEditingExpense(expense);
    setQuickAddDefaults(null);
    setDrawerOpen(true);
  };

  const closeDrawer = () => {
    setDrawerOpen(false);
    setEditingExpense(null);
    setQuickAddDefaults(null);
  };

  const desktopNavItems: {
    id: AppView;
    label: string;
    shortLabel: string;
    Icon: React.FC<{ className?: string }>;
  }[] = [
    { id: 'dashboard', label: 'Dashboard', shortLabel: 'Stats', Icon: BarChart3 },
    { id: 'fleet', label: 'Fleet & Trailers', shortLabel: 'Fleet', Icon: Truck },
    { id: 'reports', label: 'Vehicle Report', shortLabel: 'Report', Icon: ClipboardCheck },
    { id: 'checklists', label: 'Checklists', shortLabel: 'Checks', Icon: ListChecks },
    { id: 'issues', label: 'Issues & Snags', shortLabel: 'Issues', Icon: AlertOctagon },
    { id: 'parts', label: 'Parts Shelf', shortLabel: 'Parts', Icon: Package },
    { id: 'entry', label: 'Entry & Batch', shortLabel: 'Entry', Icon: PlusCircle },
    { id: 'trips', label: 'Trips', shortLabel: 'Trips', Icon: Route },
    { id: 'ledger', label: 'Expense Ledger', shortLabel: 'Ledger', Icon: BookOpen },
  ];

  const mobileNavItems: { id: AppView; label: string; Icon: React.FC<{ className?: string }> }[] = [
    { id: 'entry', label: 'Add', Icon: PlusCircle },
    { id: 'dashboard', label: 'Stats', Icon: BarChart3 },
    { id: 'reports', label: 'Report', Icon: ClipboardCheck },
    { id: 'trips', label: 'Trips', Icon: Route },
    { id: 'ledger', label: 'Log', Icon: BookOpen },
  ];

  const pageTitle: Record<AppView, string> = {
    dashboard: 'Analytics & Reports',
    fleet: 'Fleet & Trailers',
    reports: 'Vehicle Report & Maintenance',
    checklists: 'Inspection Checklists & Seasonal Reports',
    issues: 'Issues & Snag Tracker',
    parts: 'DIY Parts & Supplies Shelf',
    entry: 'Entry & Batch Logging',
    trips: 'Trips & Road Logs',
    ledger: 'Expense Ledger',
    settings: 'Settings & Garage',
  };

  return (
    <div className="min-h-screen w-full max-w-full overflow-x-clip bg-[#EBE7DF] dark:bg-[#181A18] text-[#1A1D1A] dark:text-[#F2EFE9] flex">
      {/* Adaptive Tablet Rail (768–1023px) & Desktop Persistent Sidebar (>= 1024px) */}
      <aside className="print:hidden hidden md:flex md:w-20 lg:w-64 md:flex-col md:fixed md:inset-y-0 border-r border-[#D4CEC2] dark:border-[#343A35] bg-[#F7F5F0] dark:bg-[#242825] z-30 transition-[width] duration-150">
        {/* Brand Wordmark */}
        <div className="h-16 px-3 lg:px-5 flex items-center justify-center lg:justify-start gap-3 border-b border-[#D4CEC2] dark:border-[#343A35]">
          <RigStatsMark />
          <span className="hidden lg:inline font-display text-lg font-bold tracking-tight text-[#1A1D1A] dark:text-[#F2EFE9] whitespace-nowrap">
            RigStats
          </span>
        </div>

        {/* Sticky Active Vehicle & Trailer Switcher (Desktop Sidebar >= 1024px) */}
        {vehicles.length > 0 && (
          <div className="hidden lg:block px-3 pt-3 pb-2.5 border-b border-[#D4CEC2] dark:border-[#343A35]">
            <div className="flex items-center justify-between gap-2 mb-1 px-0.5">
              <label
                htmlFor="sidebar-active-vehicle"
                className="block text-[10px] font-semibold uppercase tracking-wider text-[#555B55] dark:text-[#9FA6A0]"
              >
                {activeVehicle?.vehicleType === 'trailer' ? 'Active Trailer' : 'Active Vehicle'}
              </label>
              {activeVehicle?.vehicleType === 'trailer' && (
                <span className="inline-flex items-center gap-1 text-[10px] font-medium text-[#C96F43] truncate">
                  <Caravan className="w-3 h-3 shrink-0" />
                  <span className="truncate">{getTrailerTypeLabel(activeVehicle.trailerType)}</span>
                </span>
              )}
            </div>
            <div className="relative flex items-center">
              <span
                className="w-2.5 h-2.5 rounded-full absolute left-2.5 pointer-events-none"
                style={{ backgroundColor: activeVehicle?.color || '#87968D' }}
              />
              <select
                id="sidebar-active-vehicle"
                value={activeVehicleId}
                onChange={(e) => requestVehicleSwitch(e.target.value)}
                className="w-full h-9 pl-7 pr-7 rounded-lg border border-[#D4CEC2] dark:border-[#343A35] bg-[#EBE7DF]/70 dark:bg-[#181A18] text-xs font-semibold text-[#1A1D1A] dark:text-[#F2EFE9] appearance-none focus:outline-none focus:border-[#C96F43] cursor-pointer truncate"
              >
                {trailers.length > 0 ? (
                  <>
                    {motorizedVehicles.length > 0 && (
                      <optgroup label="Vehicles">
                        {motorizedVehicles.map((v) => (
                          <option key={v.id} value={v.id}>
                            {v.name}
                          </option>
                        ))}
                      </optgroup>
                    )}
                    <optgroup label="Trailers">
                      {trailers.map((t) => (
                        <option key={t.id} value={t.id}>
                          {t.name} · {getTrailerTypeLabel(t.trailerType)}
                        </option>
                      ))}
                    </optgroup>
                  </>
                ) : (
                  motorizedVehicles.map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.name}
                    </option>
                  ))
                )}
              </select>
              <ChevronDown className="w-3.5 h-3.5 text-[#555B55] dark:text-[#9FA6A0] absolute right-2.5 pointer-events-none" />
            </div>
          </div>
        )}

        {/* Navigation Links */}
        <nav aria-label="Primary navigation" className="flex-1 px-2 lg:px-3 py-4 space-y-1.5 lg:space-y-1">
          {desktopNavItems.map(({ id, label, shortLabel, Icon }) => {
            const active = activeView === id;
            return (
              <button
                key={id}
                type="button"
                title={label}
                aria-current={active ? 'page' : undefined}
                onClick={() => setActiveView(id)}
                className={`w-full min-h-[52px] lg:min-h-[42px] flex flex-col lg:flex-row items-center justify-center lg:justify-start gap-1 lg:gap-3 px-1.5 lg:px-3.5 py-2 lg:py-0 rounded-lg text-[11px] lg:text-sm font-medium transition-colors whitespace-nowrap ${
                  active
                    ? 'bg-[#EBE7DF] dark:bg-[#181A18] text-[#1A1D1A] dark:text-[#F2EFE9] font-semibold'
                    : 'text-[#555B55] dark:text-[#9FA6A0] hover:bg-[#EBE7DF]/60 dark:hover:bg-[#181A18]/60 hover:text-[#1A1D1A] dark:hover:text-[#F2EFE9]'
                }`}
              >
                <Icon
                  className={`w-5 h-5 lg:w-4 lg:h-4 shrink-0 ${
                    active ? 'text-[#C96F43]' : 'text-[#87968D]'
                  }`}
                />
                <span className="lg:hidden leading-none">{shortLabel}</span>
                <span className="hidden lg:inline flex-1 text-left">{label}</span>
                {id === 'issues' && openIssuesCount > 0 && (
                  <span className="hidden lg:inline text-[11px] font-mono tabular-nums font-semibold text-[#C96F43]">
                    {openIssuesCount}
                  </span>
                )}
                {id === 'checklists' && checklistsAttentionCount > 0 && (
                  <span className="hidden lg:inline text-[11px] font-mono tabular-nums font-semibold text-[#C96F43]">
                    {checklistsAttentionCount}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        {/* Tablet Rail Compact Footer (768–1023px) */}
        <div className="p-2.5 lg:hidden border-t border-[#D4CEC2] dark:border-[#343A35] flex flex-col items-center gap-2">
          <button
            type="button"
            onClick={openChangelog}
            aria-label={`Version ${APP_VERSION} changelog`}
            title={`v${APP_VERSION} · Changelog`}
            className="min-h-[40px] min-w-[40px] flex flex-col items-center justify-center rounded-lg text-[#555B55] dark:text-[#9FA6A0] hover:text-[#C96F43] hover:bg-[#EBE7DF]/60 dark:hover:bg-[#181A18]/60 transition-colors"
          >
            <History className="w-4 h-4" />
            <span className="text-[10px] font-mono tabular-nums mt-0.5">v{APP_VERSION}</span>
          </button>
        </div>

        {/* Desktop Sidebar Footer (>= 1024px) */}
        <div className="hidden lg:block p-4 border-t border-[#D4CEC2] dark:border-[#343A35] space-y-3">
          <PWAInstallButton />
          <div className="min-w-0">
            <SidebarDriverInfo />
            <button
              type="button"
              onClick={openChangelog}
              className="inline-flex items-center gap-1.5 text-[11px] font-mono tabular-nums text-[#555B55] dark:text-[#9FA6A0] hover:text-[#C96F43] transition-colors mt-0.5"
            >
              <History className="w-3 h-3 shrink-0" />
              <span>v{APP_VERSION} · Changelog</span>
              {hasUnseenRelease && (
                <span className="text-[#C96F43] font-sans font-semibold">· New</span>
              )}
            </button>
          </div>
        </div>
      </aside>

      {/* Main Content Shell */}
      <div className="flex-1 flex flex-col min-w-0 max-w-full md:pl-20 lg:pl-64 print:pl-0">
        {/* Top Header Bar (Desktop, Tablet & Compact Mobile) */}
        <header className="print:hidden sticky top-0 z-20 w-full min-w-0 max-w-full min-h-[56px] md:h-16 px-2.5 sm:px-3.5 md:px-5 lg:px-8 border-b border-[#D4CEC2] dark:border-[#343A35] bg-[#F7F5F0]/95 dark:bg-[#242825]/95 backdrop-blur-md flex items-center justify-between gap-1.5 sm:gap-2.5">
          {/* Mobile Brand / Tablet & Desktop Page Title */}
          <div className="flex items-center gap-1.5 sm:gap-2.5 min-w-0 flex-1 lg:flex-initial">
            <div className="md:hidden flex items-center shrink-0">
              <RigStatsMark />
            </div>
            <span className="hidden lg:inline font-display text-base font-semibold text-[#1A1D1A] dark:text-[#F2EFE9] truncate">
              {pageTitle[activeView]}
            </span>

            {/* Global Active Vehicle & Trailer Picker on Mobile & Tablet Header */}
            {vehicles.length > 0 && (
              <div className="relative flex items-center lg:hidden min-w-0 flex-1 sm:max-w-[240px]">
                <span
                  className="w-2 h-2 sm:w-2.5 sm:h-2.5 rounded-full absolute left-2 pointer-events-none"
                  style={{ backgroundColor: activeVehicle?.color || '#87968D' }}
                />
                <select
                  aria-label="Active vehicle or trailer"
                  value={activeVehicleId}
                  onChange={(e) => requestVehicleSwitch(e.target.value)}
                  className="w-full min-w-0 min-h-[38px] sm:min-h-[40px] md:min-h-[38px] pl-5 pr-5 sm:pl-6 sm:pr-6 rounded-lg border border-[#D4CEC2] dark:border-[#343A35] bg-[#EBE7DF]/80 dark:bg-[#181A18] text-xs font-semibold text-[#1A1D1A] dark:text-[#F2EFE9] appearance-none focus:outline-none focus:border-[#C96F43] truncate"
                >
                  {trailers.length > 0 ? (
                    <>
                      {motorizedVehicles.length > 0 && (
                        <optgroup label="Vehicles">
                          {motorizedVehicles.map((v) => (
                            <option key={v.id} value={v.id}>
                              {v.name}
                            </option>
                          ))}
                        </optgroup>
                      )}
                      <optgroup label="Trailers">
                        {trailers.map((t) => (
                          <option key={t.id} value={t.id}>
                            {t.name} · {getTrailerTypeLabel(t.trailerType)}
                          </option>
                        ))}
                      </optgroup>
                    </>
                  ) : (
                    motorizedVehicles.map((v) => (
                      <option key={v.id} value={v.id}>
                        {v.name}
                      </option>
                    ))
                  )}
                </select>
                <ChevronDown className="w-3.5 h-3.5 text-[#555B55] dark:text-[#9FA6A0] absolute right-1.5 pointer-events-none" />
              </div>
            )}
          </div>

          {/* Right Utilities: Sync Status + Fleet (mobile) + Settings + Primary Quick Add */}
          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            <ConflictBadge />

            <SyncStatusBadge onClick={() => setActiveView('settings')} />

            <div className="hidden sm:block lg:hidden shrink-0">
              <PWAInstallButton compact />
            </div>

            {/* Dedicated Parts Shelf Shortcut in Top Bar (Mobile) */}
            <button
              type="button"
              onClick={() => setActiveView('parts')}
              aria-label="DIY Parts Shelf"
              title="Parts Shelf"
              className={`md:hidden shrink-0 min-h-[38px] min-w-[34px] sm:min-h-[40px] sm:min-w-[40px] flex items-center justify-center rounded-lg border transition-colors ${
                activeView === 'parts'
                  ? 'border-[#C96F43] bg-[#C96F43]/15 text-[#C96F43]'
                  : 'border-transparent text-[#555B55] dark:text-[#9FA6A0] hover:bg-[#EBE7DF]/60 dark:hover:bg-[#181A18]/60'
              }`}
            >
              <Package className="w-[18px] h-[18px] sm:w-5 sm:h-5" />
            </button>

            {/* Dedicated Fleet Shortcut in Top Bar (Mobile & Tablet) */}
            <button
              type="button"
              onClick={() => setActiveView('fleet')}
              aria-label="Fleet and Trailers"
              title="Fleet & Trailers"
              className={`md:hidden shrink-0 min-h-[38px] min-w-[34px] sm:min-h-[40px] sm:min-w-[40px] flex items-center justify-center rounded-lg border transition-colors ${
                activeView === 'fleet'
                  ? 'border-[#C96F43] bg-[#C96F43]/15 text-[#C96F43]'
                  : 'border-transparent text-[#555B55] dark:text-[#9FA6A0] hover:bg-[#EBE7DF]/60 dark:hover:bg-[#181A18]/60'
              }`}
            >
              <Truck className="w-[18px] h-[18px] sm:w-5 sm:h-5" />
            </button>

            {/* Upper-Bar Settings Button (All Viewports) */}
            <button
              type="button"
              onClick={() => setActiveView('settings')}
              aria-label="Settings and Garage"
              title="Settings & Garage"
              className={`shrink-0 min-h-[38px] min-w-[34px] sm:min-h-[40px] sm:min-w-[40px] md:min-h-[38px] md:min-w-[38px] lg:h-9 lg:w-9 flex items-center justify-center rounded-lg border transition-colors ${
                activeView === 'settings'
                  ? 'border-[#C96F43] bg-[#C96F43]/15 text-[#C96F43]'
                  : 'border-transparent md:border-[#D4CEC2] md:dark:border-[#343A35] text-[#555B55] dark:text-[#9FA6A0] hover:text-[#1A1D1A] dark:hover:text-[#F2EFE9] hover:bg-[#EBE7DF]/60 dark:hover:bg-[#181A18]/60'
              }`}
            >
              <Settings className="w-[18px] h-[18px] sm:w-5 sm:h-5 md:w-4 md:h-4" />
            </button>

            {/* Tablet & Desktop Primary Quick Add Action */}
            <button
              type="button"
              onClick={() => openQuickAdd()}
              className="hidden md:inline-flex items-center gap-1.5 h-10 lg:h-9 px-3.5 lg:px-4 rounded-lg bg-[#C96F43] hover:bg-[#B05B32] text-white text-xs font-semibold transition-colors whitespace-nowrap shrink-0"
            >
              <Plus className="w-4 h-4" />
              Quick Add
            </button>
          </div>
        </header>

        {/* Non-Intrusive Offline Banner */}
        <OfflineBanner />

        {/* Active View Viewport */}
        <main className="flex-1 w-full min-w-0 max-w-full lg:max-w-7xl mx-auto px-3.5 sm:px-5 lg:px-8 py-4 sm:py-6 lg:py-7 pb-24 md:pb-10 print:max-w-none print:p-0">
          <ErrorBoundary compact resetKey={activeView}>
            <div className="min-w-0 max-w-full">
              <Suspense fallback={<ViewLoadingSkeleton variant="page" />}>
                {activeView === 'dashboard' && (
                  <DashboardView
                    onQuickAdd={() => openQuickAdd()}
                    onEditExpense={openEditExpense}
                    onOpenReport={openVehicleReport}
                    onOpenIssues={openIssuesView}
                    onOpenChecklists={openChecklistsView}
                    onOpenTrip={openTrip}
                    onLogRepairForIssue={handleLogRepairForIssue}
                  />
                )}
                {activeView === 'fleet' && (
                  <FleetView
                    onOpenVehicleSpecs={(vehicleId) => openVehicleReport(vehicleId, 'specs')}
                    onOpenTrip={openTrip}
                    onEditExpense={openEditExpense}
                  />
                )}
                {activeView === 'reports' && (
                  <VehicleReportView
                    initialVehicleId={reportNav.vehicleId || activeVehicleId}
                    initialTab={reportNav.tab}
                    navigationSeq={reportNav.seq}
                    onEditExpense={openEditExpense}
                    onOpenTrip={openTrip}
                    onQuickLogExpense={(opts) => openQuickAdd(opts)}
                    onLogRepairForIssue={handleLogRepairForIssue}
                  />
                )}
                {activeView === 'checklists' && (
                  <ChecklistsView
                    initialVehicleId={checklistsNav.vehicleId}
                    initialRunId={checklistsNav.runId}
                    initialTemplateId={checklistsNav.templateId}
                    navigationSeq={checklistsNav.seq}
                    onOpenIssues={openIssuesView}
                  />
                )}
                {activeView === 'issues' && (
                  <IssuesView
                    initialVehicleId={issuesTargetVehicleId || activeVehicleId}
                    onLogRepairForIssue={handleLogRepairForIssue}
                    onViewExpense={openEditExpense}
                  />
                )}
                {activeView === 'parts' && <PartsShelfView />}
                {activeView === 'entry' && <BatchEntryView />}
                {activeView === 'trips' && (
                  <TripsView
                    onEditExpense={openEditExpense}
                    initialTripId={tripNav.tripId}
                    navigationSeq={tripNav.seq}
                  />
                )}
                {activeView === 'ledger' && <LedgerView onEditExpense={openEditExpense} />}
                {activeView === 'settings' && <SettingsView onOpenChangelog={openChangelog} />}
              </Suspense>
            </div>
          </ErrorBoundary>
        </main>
      </div>

      {/* Mobile Fixed Bottom Navigation Bar (< 768px) — 5 Core Modules */}
      <nav
        aria-label="Mobile bottom navigation"
        className="print:hidden md:hidden fixed bottom-0 inset-x-0 w-full max-w-[100vw] z-30 border-t border-[#D4CEC2] dark:border-[#343A35] bg-[#F7F5F0]/95 dark:bg-[#242825]/95 backdrop-blur-md pb-[env(safe-area-inset-bottom)]"
      >
        <div className="grid grid-cols-5 w-full h-16">
          {mobileNavItems.map(({ id, label, Icon }) => {
            const active = activeView === id;
            return (
              <button
                key={id}
                type="button"
                aria-current={active ? 'page' : undefined}
                onClick={() => setActiveView(id)}
                className={`w-full min-w-0 min-h-[44px] flex flex-col items-center justify-center gap-1 px-1 transition-colors ${
                  active
                    ? 'text-[#C96F43] font-semibold'
                    : 'text-[#555B55] dark:text-[#9FA6A0]'
                }`}
              >
                <Icon className="w-5 h-5 shrink-0" />
                <span className="text-[11px] leading-none truncate max-w-full">{label}</span>
              </button>
            );
          })}
        </div>
      </nav>

      {/* Slide-Over Quick Add / Edit Expense Drawer (eager for instant mobile logging) */}
      {drawerOpen && (
        <ErrorBoundary compact resetKey="quick-add-drawer">
          <QuickAddDrawer
            open={drawerOpen}
            onClose={closeDrawer}
            editingExpense={editingExpense}
            defaults={quickAddDefaults}
          />
        </ErrorBoundary>
      )}

      {/* Active Vehicle Switch Confirmation Modal */}
      <VehicleSwitchModal />

      {/* Optimistic Concurrency Version Conflict Modal */}
      <ConflictModalGate />

      {/* Version History & Changelog Modal */}
      {changelogOpen && (
        <ErrorBoundary compact resetKey="changelog-modal">
          <Suspense fallback={<ViewLoadingSkeleton variant="modal" />}>
            <ChangelogModal open={changelogOpen} onClose={() => setChangelogOpen(false)} />
          </Suspense>
        </ErrorBoundary>
      )}

      {/* First-Launch Household PIN / Local Demo Setup Modal */}
      <HouseholdSetupModal />

      {/* Automatic PWA Install Pop-up, Auto-Update Reload & Maintenance Reminder Popups */}
      <PWAInstallPrompt />
      <PWAUpdateBanner />
      <MaintenanceNotificationManager onOpenReport={openVehicleReport} />

      {/* Toast Stack */}
      <ToastStack />
    </div>
  );
}
