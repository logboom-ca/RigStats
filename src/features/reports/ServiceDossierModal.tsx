import React, { useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  ClipboardCheck,
  FileText,
  Printer,
  ShieldCheck,
  Wrench,
  X,
} from 'lucide-react';
import {
  CHECKLIST_CATEGORY_LABELS,
  ISSUE_CATEGORY_LABELS,
  ISSUE_STATUS_META,
  TIRE_SEASON_META,
  getTrailerTypeLabel,
  isUnresolvedIssueStatus,
  type ChecklistRun,
  type ChecklistRunItemResult,
  type ChecklistTemplate,
  type Expense,
  type TireEvent,
  type TireSet,
  type TrailerMileageSummary,
  type Vehicle,
  type VehicleIssue,
} from '../../types';
import {
  calculateTireSetStats,
  formatCurrency,
  formatNumber,
  type TrailerTireMileageContext,
} from '../../utils/calculations';

interface ServiceDossierModalProps {
  vehicle: Vehicle;
  latestOdometer: number;
  trailerSummary: TrailerMileageSummary | null;
  vehicleExpenses: Expense[];
  allExpenses: Expense[];
  vehicleTireSets: TireSet[];
  tireEvents: TireEvent[];
  trailerTireContext?: TrailerTireMileageContext;
  checklistTemplates: ChecklistTemplate[];
  checklistRuns: ChecklistRun[];
  vehicleIssues: VehicleIssue[];
  onClose: () => void;
}

export const ServiceDossierModal: React.FC<ServiceDossierModalProps> = ({
  vehicle,
  latestOdometer,
  trailerSummary,
  vehicleExpenses,
  allExpenses,
  vehicleTireSets,
  tireEvents,
  trailerTireContext,
  checklistTemplates,
  checklistRuns,
  vehicleIssues,
  onClose,
}) => {
  // Buyer-ready privacy toggles (defaults per spec)
  const [hideFuelLogs, setHideFuelLogs] = useState(true);
  const [hideDollarAmounts, setHideDollarAmounts] = useState(false);
  const [hideOpenSnags, setHideOpenSnags] = useState(true);

  const isTrailer = vehicle.vehicleType === 'trailer';
  const todayIso = new Date().toISOString().slice(0, 10);

  // Flag body while open so @media print prints ONLY the clean dossier sheet
  useEffect(() => {
    document.body.classList.add('dossier-print-active');
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKey);
    return () => {
      document.body.classList.remove('dossier-print-active');
      window.removeEventListener('keydown', handleKey);
    };
  }, [onClose]);

  const maintenanceRecords = useMemo(
    () =>
      vehicleExpenses
        .filter((e) => e.type === 'maintenance')
        .sort((a, b) => b.date.localeCompare(a.date) || b.odometer - a.odometer),
    [vehicleExpenses]
  );

  const fuelRecords = useMemo(
    () =>
      vehicleExpenses
        .filter((e) => e.type === 'fuel')
        .sort((a, b) => b.date.localeCompare(a.date) || b.odometer - a.odometer),
    [vehicleExpenses]
  );

  const maintenanceTotal = useMemo(
    () => maintenanceRecords.reduce((sum, e) => sum + e.totalCost, 0),
    [maintenanceRecords]
  );

  const tireRows = useMemo(
    () =>
      vehicleTireSets.map((set) => ({
        set,
        stats: calculateTireSetStats(
          set,
          tireEvents,
          latestOdometer,
          allExpenses,
          [],
          trailerTireContext
        ),
      })),
    [vehicleTireSets, tireEvents, latestOdometer, allExpenses, trailerTireContext]
  );

  const templateMap = useMemo(
    () => new Map(checklistTemplates.map((t) => [t.id, t])),
    [checklistTemplates]
  );

  const completedChecklists = useMemo(
    () =>
      checklistRuns
        .filter((r) => r.vehicleId === vehicle.id && r.status === 'completed')
        .sort((a, b) =>
          (b.completedDate || b.startedDate).localeCompare(a.completedDate || a.startedDate)
        ),
    [checklistRuns, vehicle.id]
  );

  const displayedIssues = useMemo(
    () =>
      vehicleIssues
        .filter((i) => i.vehicleId === vehicle.id)
        .filter((i) => (hideOpenSnags ? !isUnresolvedIssueStatus(i.status) : true))
        .sort((a, b) =>
          (b.resolvedDate || b.reportedDate).localeCompare(a.resolvedDate || a.reportedDate)
        ),
    [vehicleIssues, vehicle.id, hideOpenSnags]
  );

  const openSnagCount = useMemo(
    () =>
      vehicleIssues.filter((i) => i.vehicleId === vehicle.id && isUnresolvedIssueStatus(i.status))
        .length,
    [vehicleIssues, vehicle.id]
  );

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`${vehicle.name} Service Dossier Print Preview`}
      className="service-dossier-overlay fixed inset-0 z-50 overflow-y-auto bg-[#181A18]/75 backdrop-blur-xs print:static print:inset-auto print:z-auto print:overflow-visible print:bg-white print:backdrop-blur-none"
    >
      {/* Non-printing Sticky Control Bar */}
      <div className="print:hidden sticky top-0 z-20 bg-[#F7F5F0] dark:bg-[#242825] border-b border-[#D4CEC2] dark:border-[#343A35] px-4 sm:px-6 py-3 shadow-sm">
        <div className="max-w-4xl mx-auto flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2 min-w-0">
              <FileText className="w-4 h-4 text-[#C96F43] shrink-0" />
              <div className="min-w-0">
                <h2 className="text-sm font-bold text-[#1A1D1A] dark:text-[#F2EFE9] truncate">
                  Buyer-Ready Service Dossier
                </h2>
                <p className="text-[11px] text-[#555B55] dark:text-[#9FA6A0] truncate">
                  {vehicle.year} {vehicle.make} {vehicle.model} · Print / Save as PDF preview
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close Service Dossier preview"
              className="lg:hidden p-1.5 rounded-lg text-[#555B55] dark:text-[#9FA6A0] hover:bg-[#EBE7DF] dark:hover:bg-[#181A18]"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
            <label className="inline-flex items-center gap-2 text-xs font-medium text-[#1A1D1A] dark:text-[#F2EFE9] cursor-pointer select-none">
              <input
                type="checkbox"
                checked={hideFuelLogs}
                onChange={(e) => setHideFuelLogs(e.target.checked)}
                className="w-4 h-4 rounded accent-[#C96F43]"
              />
              Hide Fuel Logs
            </label>

            <label className="inline-flex items-center gap-2 text-xs font-medium text-[#1A1D1A] dark:text-[#F2EFE9] cursor-pointer select-none">
              <input
                type="checkbox"
                checked={hideDollarAmounts}
                onChange={(e) => setHideDollarAmounts(e.target.checked)}
                className="w-4 h-4 rounded accent-[#C96F43]"
              />
              Hide Dollar Amounts
            </label>

            <label className="inline-flex items-center gap-2 text-xs font-medium text-[#1A1D1A] dark:text-[#F2EFE9] cursor-pointer select-none">
              <input
                type="checkbox"
                checked={hideOpenSnags}
                onChange={(e) => setHideOpenSnags(e.target.checked)}
                className="w-4 h-4 rounded accent-[#C96F43]"
              />
              Hide Open / Internal Snags
              {openSnagCount > 0 && (
                <span className="font-mono text-[10px] text-[#555B55] dark:text-[#9FA6A0]">
                  ({openSnagCount})
                </span>
              )}
            </label>

            <div className="flex items-center gap-2 ml-auto">
              <button
                type="button"
                onClick={() => window.print()}
                className="min-h-[38px] px-4 rounded-lg bg-[#C96F43] hover:bg-[#B05B32] text-white text-xs font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
              >
                <Printer className="w-3.5 h-3.5" />
                Print / Save as PDF
              </button>
              <button
                type="button"
                onClick={onClose}
                aria-label="Close Service Dossier preview"
                className="hidden lg:inline-flex p-2 rounded-lg text-[#555B55] dark:text-[#9FA6A0] hover:bg-[#EBE7DF] dark:hover:bg-[#181A18]"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Printable White-Paper Service Dossier Sheet */}
      <div className="py-6 px-3 sm:px-6 print:p-0">
        <article className="service-dossier-sheet max-w-4xl mx-auto bg-white text-[#1A1D1A] rounded-xl shadow-2xl border border-[#D4CEC2] p-6 sm:p-10 space-y-7 print:max-w-none print:rounded-none print:shadow-none print:border-0 print:p-0">
          {/* Document Header */}
          <header className="border-b-2 border-[#1A1D1A] pb-5 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-2">
              <div>
                <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[#555B55]">
                  Vehicle Service &amp; Maintenance Dossier
                  {isTrailer ? ` · ${getTrailerTypeLabel(vehicle.trailerType)}` : ''}
                </p>
                <h1 className="font-display text-2xl sm:text-3xl font-bold text-[#1A1D1A] mt-1">
                  {vehicle.year} {vehicle.make} {vehicle.model}
                </h1>
                {vehicle.name &&
                  vehicle.name.toLowerCase() !==
                    `${vehicle.year} ${vehicle.make} ${vehicle.model}`.toLowerCase() && (
                    <p className="text-sm text-[#555B55] mt-0.5">{vehicle.name}</p>
                  )}
              </div>
              <div className="text-left sm:text-right font-mono tabular-nums text-xs text-[#555B55]">
                <p className="font-semibold text-[#1A1D1A]">Prepared {todayIso}</p>
                <p>Verified Maintenance Record</p>
              </div>
            </div>

            {/* Key Rig Identification Strip */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-2">
              <div className="rounded-lg border border-[#D4CEC2] bg-[#F7F5F0] px-3 py-2.5">
                <span className="block text-[10px] uppercase tracking-wider text-[#555B55]">
                  VIN / Serial
                </span>
                <span className="font-mono text-xs sm:text-sm font-semibold text-[#1A1D1A] break-all">
                  {vehicle.vin || 'Not recorded'}
                </span>
              </div>

              <div className="rounded-lg border border-[#D4CEC2] bg-[#F7F5F0] px-3 py-2.5">
                <span className="block text-[10px] uppercase tracking-wider text-[#555B55]">
                  {isTrailer ? 'Cumulative Towed' : 'Current Odometer'}
                </span>
                <span className="font-mono tabular-nums text-xs sm:text-sm font-semibold text-[#1A1D1A]">
                  {formatNumber(latestOdometer)} km
                </span>
                {isTrailer && trailerSummary && trailerSummary.offRoadDistanceKm > 0 && (
                  <span className="block font-mono tabular-nums text-[10px] text-[#555B55]">
                    {formatNumber(trailerSummary.offRoadDistanceKm)} km off-road
                  </span>
                )}
              </div>

              <div className="rounded-lg border border-[#D4CEC2] bg-[#F7F5F0] px-3 py-2.5">
                <span className="block text-[10px] uppercase tracking-wider text-[#555B55]">
                  License Plate
                </span>
                <span className="font-mono text-xs sm:text-sm font-semibold text-[#1A1D1A]">
                  {vehicle.licensePlate || '—'}
                </span>
              </div>

              <div className="rounded-lg border border-[#D4CEC2] bg-[#F7F5F0] px-3 py-2.5">
                <span className="block text-[10px] uppercase tracking-wider text-[#555B55]">
                  Service Records
                </span>
                <span className="font-mono tabular-nums text-xs sm:text-sm font-semibold text-[#1A1D1A]">
                  {maintenanceRecords.length}{' '}
                  {maintenanceRecords.length === 1 ? 'service' : 'services'}
                </span>
                {!hideDollarAmounts && maintenanceTotal > 0 && (
                  <span className="block font-mono tabular-nums text-[10px] text-[#555B55]">
                    {formatCurrency(maintenanceTotal)} total
                  </span>
                )}
              </div>
            </div>
          </header>

          {/* Section 1: Tire Sets & Wear Summary */}
          <section className="space-y-2.5">
            <h2 className="font-display text-sm font-bold uppercase tracking-wider text-[#1A1D1A] border-b border-[#D4CEC2] pb-1.5 flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-[#5C6B63]" />
              Tire Sets &amp; Tread Summary
            </h2>
            {tireRows.length === 0 ? (
              <p className="text-xs text-[#555B55]">No tire sets recorded.</p>
            ) : (
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-[#D4CEC2] text-[11px] uppercase tracking-wider text-[#555B55]">
                    <th className="py-2 pr-3">Tire Set</th>
                    <th className="py-2 px-2">Season / Size</th>
                    <th className="py-2 px-2">Status</th>
                    <th className="py-2 px-2 text-right">Distance</th>
                    <th className="py-2 pl-2 text-right">Tread / Wear</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E3DED4]">
                  {tireRows.map(({ set, stats }) => (
                    <tr key={set.id}>
                      <td className="py-2 pr-3 font-semibold text-[#1A1D1A]">
                        {set.name}
                        {set.dotCode ? (
                          <span className="ml-1.5 font-mono font-normal text-[10px] text-[#555B55]">
                            (DOT {set.dotCode})
                          </span>
                        ) : null}
                      </td>
                      <td className="py-2 px-2 font-mono text-[#555B55]">
                        {TIRE_SEASON_META[set.season].shortLabel}
                        {set.size ? ` · ${set.size}` : ''}
                      </td>
                      <td className="py-2 px-2 capitalize text-[#1A1D1A]">{set.status}</td>
                      <td className="py-2 px-2 text-right font-mono tabular-nums text-[#1A1D1A]">
                        {formatNumber(stats.totalKm)} km
                        {set.status === 'mounted' && stats.isTrailerDateScoped && stats.activeMountDate
                          ? ` (since ${stats.activeMountDate})`
                          : ''}
                      </td>
                      <td className="py-2 pl-2 text-right font-mono tabular-nums text-[#555B55]">
                        {stats.latestTreadAvgMm !== null ? `${stats.latestTreadAvgMm} mm` : '—'}
                        {stats.wearProjection?.usableLifeRemainingPct !== null &&
                        stats.wearProjection?.usableLifeRemainingPct !== undefined
                          ? ` (${stats.wearProjection.usableLifeRemainingPct}% life)`
                          : ''}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </section>

          {/* Section 2: Chronological Maintenance History */}
          <section className="space-y-2.5">
            <h2 className="font-display text-sm font-bold uppercase tracking-wider text-[#1A1D1A] border-b border-[#D4CEC2] pb-1.5 flex items-center gap-2">
              <Wrench className="w-4 h-4 text-[#5C6B63]" />
              Chronological Maintenance &amp; Service History ({maintenanceRecords.length})
            </h2>
            {maintenanceRecords.length === 0 ? (
              <p className="text-xs text-[#555B55]">No maintenance records logged.</p>
            ) : (
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-[#D4CEC2] text-[11px] uppercase tracking-wider text-[#555B55]">
                    <th className="py-2 pr-2 whitespace-nowrap">Date</th>
                    <th className="py-2 px-2 text-right whitespace-nowrap">Odometer</th>
                    <th className="py-2 px-2 whitespace-nowrap">Service</th>
                    <th className="py-2 px-2 whitespace-nowrap">Shop / Vendor</th>
                    <th className="py-2 px-2">Details &amp; Warranty</th>
                    {!hideDollarAmounts && (
                      <th className="py-2 pl-2 text-right whitespace-nowrap">Cost</th>
                    )}
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E3DED4]">
                  {maintenanceRecords.map((exp) => (
                    <tr key={exp.id}>
                      <td className="py-2 pr-2 font-mono tabular-nums whitespace-nowrap align-top">
                        {exp.date}
                      </td>
                      <td className="py-2 px-2 text-right font-mono tabular-nums text-[#555B55] whitespace-nowrap align-top">
                        {exp.odometer > 0 ? `${formatNumber(exp.odometer)} km` : '—'}
                      </td>
                      <td className="py-2 px-2 font-semibold text-[#1A1D1A] whitespace-nowrap align-top">
                        {exp.subCategory || 'Maintenance'}
                      </td>
                      <td className="py-2 px-2 text-[#555B55] align-top">{exp.vendor || '—'}</td>
                      <td className="py-2 px-2 text-[#1A1D1A] align-top">
                        <span>{exp.notes || '—'}</span>
                        {exp.warrantyExpires && (
                          <span className="block font-mono text-[10px] text-[#555B55] mt-0.5">
                            Warranty until {exp.warrantyExpires}
                          </span>
                        )}
                      </td>
                      {!hideDollarAmounts && (
                        <td className="py-2 pl-2 text-right font-mono font-semibold tabular-nums whitespace-nowrap align-top">
                          {formatCurrency(exp.totalCost, exp.currency || 'CAD')}
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </section>

          {/* Section 3: Inspection Checklists */}
          <section className="space-y-2.5">
            <h2 className="font-display text-sm font-bold uppercase tracking-wider text-[#1A1D1A] border-b border-[#D4CEC2] pb-1.5 flex items-center gap-2">
              <ClipboardCheck className="w-4 h-4 text-[#5C6B63]" />
              Completed Inspection Checklists ({completedChecklists.length})
            </h2>
            {completedChecklists.length === 0 ? (
              <p className="text-xs text-[#555B55]">No completed inspection checklists recorded.</p>
            ) : (
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-[#D4CEC2] text-[11px] uppercase tracking-wider text-[#555B55]">
                    <th className="py-2 pr-2 whitespace-nowrap">Completed</th>
                    <th className="py-2 px-2">Checklist</th>
                    <th className="py-2 px-2 text-right whitespace-nowrap">Odometer</th>
                    <th className="py-2 px-2 whitespace-nowrap">Summary</th>
                    <th className="py-2 pl-2">Notes</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E3DED4]">
                  {completedChecklists.map((run) => {
                    const tpl = templateMap.get(run.templateId);
                    let parsedResults: ChecklistRunItemResult[] = [];
                    try {
                      const raw = JSON.parse(run.resultsJson || '[]');
                      if (Array.isArray(raw)) {
                        parsedResults = raw as ChecklistRunItemResult[];
                      }
                    } catch {
                      parsedResults = [];
                    }
                    const passed = parsedResults.filter((r) => r.status === 'pass').length;
                    const flagged = parsedResults.filter((r) => r.status === 'flagged').length;
                    const completedDate = (run.completedDate || run.startedDate).slice(0, 10);
                    return (
                      <tr key={run.id}>
                        <td className="py-2 pr-2 font-mono tabular-nums whitespace-nowrap align-top">
                          {completedDate}
                        </td>
                        <td className="py-2 px-2 font-semibold text-[#1A1D1A] align-top">
                          {run.title || tpl?.title || 'Inspection Checklist'}
                          {tpl?.category && (
                            <span className="block font-normal text-[10px] text-[#555B55]">
                              {CHECKLIST_CATEGORY_LABELS[tpl.category]}
                            </span>
                          )}
                        </td>
                        <td className="py-2 px-2 text-right font-mono tabular-nums text-[#555B55] whitespace-nowrap align-top">
                          {run.odometer ? `${formatNumber(run.odometer)} km` : '—'}
                        </td>
                        <td className="py-2 px-2 font-mono tabular-nums whitespace-nowrap align-top">
                          {passed} passed
                          {flagged > 0 ? ` · ${flagged} flagged` : ''}
                        </td>
                        <td className="py-2 pl-2 text-[#555B55] align-top">
                          {run.notes || '—'}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </section>

          {/* Section 4: Resolved Issues (and optionally Open Snags when toggled) */}
          <section className="space-y-2.5">
            <h2 className="font-display text-sm font-bold uppercase tracking-wider text-[#1A1D1A] border-b border-[#D4CEC2] pb-1.5 flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-[#5C6B63]" />
              {hideOpenSnags
                ? `Resolved Issues & Completed Repairs (${displayedIssues.length})`
                : `Issues & Repair Log (${displayedIssues.length})`}
            </h2>
            {displayedIssues.length === 0 ? (
              <p className="text-xs text-[#555B55]">
                {hideOpenSnags
                  ? 'No resolved issue records logged.'
                  : 'No issues recorded for this asset.'}
              </p>
            ) : (
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-[#D4CEC2] text-[11px] uppercase tracking-wider text-[#555B55]">
                    <th className="py-2 pr-2 whitespace-nowrap">Date</th>
                    <th className="py-2 px-2">Issue &amp; Category</th>
                    <th className="py-2 px-2 whitespace-nowrap">Status</th>
                    <th className="py-2 pl-2">Resolution / Notes</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E3DED4]">
                  {displayedIssues.map((issue) => (
                    <tr key={issue.id}>
                      <td className="py-2 pr-2 font-mono tabular-nums whitespace-nowrap align-top">
                        {issue.resolvedDate || issue.reportedDate}
                      </td>
                      <td className="py-2 px-2 align-top">
                        <span className="font-semibold text-[#1A1D1A] block">{issue.title}</span>
                        <span className="text-[10px] text-[#555B55]">
                          {ISSUE_CATEGORY_LABELS[issue.category]}
                          {issue.resolvedOdometer
                            ? ` · ${formatNumber(issue.resolvedOdometer)} km`
                            : issue.reportedOdometer
                            ? ` · ${formatNumber(issue.reportedOdometer)} km`
                            : ''}
                        </span>
                      </td>
                      <td className="py-2 px-2 font-mono whitespace-nowrap align-top">
                        {ISSUE_STATUS_META[issue.status].shortLabel}
                      </td>
                      <td className="py-2 pl-2 text-[#555B55] align-top">
                        {issue.troubleshootingNotes || issue.symptoms || '—'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </section>

          {/* Optional Section 5: Fuel Logs (shown only when Hide Fuel Logs is OFF) */}
          {!hideFuelLogs && !isTrailer && (
            <section className="space-y-2.5">
              <h2 className="font-display text-sm font-bold uppercase tracking-wider text-[#1A1D1A] border-b border-[#D4CEC2] pb-1.5">
                Fuel Fill-Up History ({fuelRecords.length})
              </h2>
              {fuelRecords.length === 0 ? (
                <p className="text-xs text-[#555B55]">No fuel fill-ups logged.</p>
              ) : (
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-[#D4CEC2] text-[11px] uppercase tracking-wider text-[#555B55]">
                      <th className="py-2 pr-2 whitespace-nowrap">Date</th>
                      <th className="py-2 px-2 text-right whitespace-nowrap">Odometer</th>
                      <th className="py-2 px-2 text-right whitespace-nowrap">Volume</th>
                      <th className="py-2 px-2">Station</th>
                      {!hideDollarAmounts && (
                        <th className="py-2 pl-2 text-right whitespace-nowrap">Cost</th>
                      )}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E3DED4]">
                    {fuelRecords.map((exp) => (
                      <tr key={exp.id}>
                        <td className="py-2 pr-2 font-mono tabular-nums whitespace-nowrap">
                          {exp.date}
                        </td>
                        <td className="py-2 px-2 text-right font-mono tabular-nums text-[#555B55]">
                          {exp.odometer > 0 ? `${formatNumber(exp.odometer)} km` : '—'}
                        </td>
                        <td className="py-2 px-2 text-right font-mono tabular-nums">
                          {typeof exp.litres === 'number' ? `${exp.litres.toFixed(1)} L` : '—'}
                        </td>
                        <td className="py-2 px-2 text-[#555B55]">{exp.vendor || '—'}</td>
                        {!hideDollarAmounts && (
                          <td className="py-2 pl-2 text-right font-mono font-semibold tabular-nums whitespace-nowrap">
                            {formatCurrency(exp.totalCost, exp.currency || 'CAD')}
                          </td>
                        )}
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </section>
          )}

          {/* Printable Footer */}
          <footer className="pt-4 border-t border-[#D4CEC2] flex flex-wrap items-center justify-between gap-2 text-[10px] font-mono text-[#555B55]">
            <span>RigStats Vehicle Service Dossier</span>
            <span>
              {vehicle.year} {vehicle.make} {vehicle.model}
              {vehicle.vin ? ` · VIN ${vehicle.vin}` : ''} · Generated {todayIso}
            </span>
          </footer>
        </article>
      </div>
    </div>
  );
};
