import React, { useState } from 'react';
import { AlertTriangle, Check, Clock, CloudDownload, Upload, X } from 'lucide-react';
import { useSync } from '../context/SyncContext';
import { AccessibleModal } from './ui/AccessibleModal';
import type { SyncConflict } from '../types';

const ENTITY_LABELS: Record<SyncConflict['entityType'], string> = {
  vehicle: 'Fleet Asset',
  trip: 'Trip',
  expense: 'Expense Entry',
  tireSet: 'Tire Set',
  tireEvent: 'Tire Event',
  maintenancePlan: 'Maintenance Plan Item',
  vehicleIssue: 'Vehicle / Trailer Issue',
  checklistTemplate: 'Checklist Template',
  checklistRun: 'Inspection Checklist Run',
  wearItem: 'Wear Item',
  partInventory: 'DIY Shelf Part',
};

const IGNORED_DIFF_KEYS = new Set([
  'id',
  'householdId',
  'syncStatus',
  'createdAt',
  'updatedAt',
  'version',
  'deletedAt',
  'hasLocalReceipt',
]);

function summarizeRecordTitle(
  rec: Record<string, unknown>,
  entityType: SyncConflict['entityType']
): string {
  if (typeof rec.name === 'string' && rec.name.trim()) return rec.name;
  if (typeof rec.title === 'string' && rec.title.trim()) return rec.title;
  if (entityType === 'expense') {
    const date = typeof rec.date === 'string' ? rec.date : '';
    const vendor =
      typeof rec.vendor === 'string' && rec.vendor ? rec.vendor : String(rec.type || 'Expense');
    return `${date} · ${vendor}`;
  }
  if (entityType === 'tireEvent') {
    const date = typeof rec.date === 'string' ? rec.date : '';
    const evType = typeof rec.eventType === 'string' ? rec.eventType : 'tire event';
    return `${date} · ${evType}`;
  }
  return String(rec.id || '').slice(0, 8);
}

function formatConflictValue(key: string, val: unknown): string {
  if (val === undefined || val === null || val === '') return '—';
  if (key === 'specsJson' && typeof val === 'string') {
    try {
      const parsed = JSON.parse(val) as {
        fields?: Record<string, string>;
        partNumbers?: Record<string, string>;
        customSpecs?: unknown[];
      };
      const fieldCount = parsed.fields ? Object.keys(parsed.fields).length : 0;
      const partCount = parsed.partNumbers ? Object.keys(parsed.partNumbers).length : 0;
      const customCount = Array.isArray(parsed.customSpecs) ? parsed.customSpecs.length : 0;
      return `${fieldCount} specs · ${partCount} part #s · ${customCount} custom`;
    } catch {
      return 'Specs updated';
    }
  }
  if (key === 'itemsJson' && typeof val === 'string') {
    try {
      const parsed = JSON.parse(val) as unknown[];
      return Array.isArray(parsed) ? `${parsed.length} checklist steps` : 'Steps updated';
    } catch {
      return 'Steps updated';
    }
  }
  if (key === 'resultsJson' && typeof val === 'string') {
    try {
      const parsed = JSON.parse(val) as Array<{ status?: string }>;
      if (!Array.isArray(parsed)) return 'Results updated';
      const pass = parsed.filter((r) => r.status === 'pass').length;
      const flagged = parsed.filter((r) => r.status === 'flagged').length;
      const na = parsed.filter((r) => r.status === 'na').length;
      return `${pass} pass · ${flagged} flagged · ${na} N/A (${parsed.length} total)`;
    } catch {
      return 'Results updated';
    }
  }
  return typeof val === 'object' ? JSON.stringify(val) : String(val);
}

function getDiffFields(
  localRec: Record<string, unknown>,
  serverRec: Record<string, unknown>
): Array<{ key: string; localVal: string; serverVal: string }> {
  const keys = Array.from(new Set([...Object.keys(localRec), ...Object.keys(serverRec)]));
  const diffs: Array<{ key: string; localVal: string; serverVal: string }> = [];

  for (const key of keys) {
    if (IGNORED_DIFF_KEYS.has(key)) continue;
    const lv = localRec[key];
    const sv = serverRec[key];
    const rawL =
      lv === undefined || lv === null
        ? ''
        : typeof lv === 'object'
        ? JSON.stringify(lv)
        : String(lv);
    const rawS =
      sv === undefined || sv === null
        ? ''
        : typeof sv === 'object'
        ? JSON.stringify(sv)
        : String(sv);
    if (rawL !== rawS) {
      const displayKey =
        key === 'specsJson'
          ? 'specs'
          : key === 'itemsJson'
          ? 'steps'
          : key === 'resultsJson'
          ? 'results'
          : key;
      diffs.push({
        key: displayKey,
        localVal: formatConflictValue(key, lv),
        serverVal: formatConflictValue(key, sv),
      });
    }
  }
  return diffs.slice(0, 8);
}

export const ConflictResolutionModal: React.FC = () => {
  const { syncConflicts, conflictModalOpen, isOnline, resolveSyncConflict, deferSyncConflicts } =
    useSync();
  const [busyKey, setBusyKey] = useState<string | null>(null);

  const active = syncConflicts[0] || null;
  const activeKey = active ? `${active.entityType}:${active.id}` : '';
  const title = active
    ? summarizeRecordTitle(active.localRecord || active.serverRecord, active.entityType)
    : '';
  const diffs = active ? getDiffFields(active.localRecord || {}, active.serverRecord || {}) : [];

  const handleResolve = async (choice: 'keep_local' | 'use_server') => {
    if (!active) return;
    setBusyKey(activeKey);
    try {
      await resolveSyncConflict(active, choice);
    } finally {
      setBusyKey(null);
    }
  };

  return (
    <AccessibleModal
      open={Boolean(active && conflictModalOpen)}
      dismissible={busyKey === null}
      onClose={deferSyncConflicts}
      labelledBy="sync-conflict-title"
      panelClassName="w-full max-w-xl max-h-[90dvh] rounded-xl border border-[#D4CEC2] dark:border-[#343A35] bg-[#F7F5F0] dark:bg-[#242825] shadow-xl flex flex-col overflow-hidden"
    >
      {active && (
        <>
          <div className="px-4 sm:px-5 py-4 border-b border-[#D4CEC2] dark:border-[#343A35] flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <AlertTriangle className="w-4 h-4 text-[#C96F43] shrink-0" />
              <div className="min-w-0">
                <h2
                  id="sync-conflict-title"
                  className="font-display text-base font-bold text-[#1A1D1A] dark:text-[#F2EFE9] truncate"
                >
                  Sync Version Conflict
                </h2>
                <p className="text-[11px] text-[#555B55] dark:text-[#9FA6A0] truncate">
                  {ENTITY_LABELS[active.entityType]} · {title}
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <span className="font-mono tabular-nums text-[11px] font-semibold text-[#C96F43]">
                1 of {syncConflicts.length}
              </span>
              <button
                type="button"
                disabled={busyKey === activeKey}
                onClick={deferSyncConflicts}
                title="Resolve later and continue logging"
                aria-label="Resolve later"
                className="p-1.5 rounded-lg text-[#555B55] dark:text-[#9FA6A0] hover:text-[#1A1D1A] dark:hover:text-[#F2EFE9] hover:bg-[#EBE7DF] dark:hover:bg-[#181A18] disabled:opacity-50 transition-colors"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          <div className="p-4 sm:p-5 space-y-4 overflow-y-auto">
            <p className="text-xs leading-relaxed text-[#555B55] dark:text-[#9FA6A0]">
              Another household device saved a newer revision (
              <span className="font-mono font-semibold text-[#1A1D1A] dark:text-[#F2EFE9]">
                v{active.serverVersion}
              </span>
              ) while this device edited{' '}
              <span className="font-mono font-semibold text-[#1A1D1A] dark:text-[#F2EFE9]">
                v{active.localVersion}
              </span>
              . Choose which version to keep so no edits are silently lost.
            </p>

            {!isOnline && (
              <div
                role="status"
                className="rounded-lg border border-[#C96F43]/50 bg-[#C96F43]/10 px-3 py-2 text-xs text-[#C96F43]"
              >
                Offline right now — tap <span className="font-semibold">Resolve Later</span> to keep
                logging offline and resolve once reconnected.
              </div>
            )}

            <div className="rounded-lg border border-[#D4CEC2] dark:border-[#343A35] overflow-hidden">
              <div className="grid grid-cols-3 bg-[#EBE7DF] dark:bg-[#181A18] px-3 py-2 text-[10px] font-semibold uppercase tracking-wider text-[#555B55] dark:text-[#9FA6A0]">
                <span>Field</span>
                <span>This Device (v{active.localVersion})</span>
                <span>Server (v{active.serverVersion})</span>
              </div>
              <div className="divide-y divide-[#D4CEC2] dark:divide-[#343A35] max-h-56 overflow-y-auto">
                {diffs.length === 0 ? (
                  <div className="px-3 py-3 text-xs text-[#555B55] dark:text-[#9FA6A0]">
                    Only timestamps or metadata changed between versions.
                  </div>
                ) : (
                  diffs.map((d) => (
                    <div
                      key={d.key}
                      className="grid grid-cols-3 gap-2 px-3 py-2 text-xs items-start"
                    >
                      <span className="font-mono text-[11px] text-[#555B55] dark:text-[#9FA6A0] truncate">
                        {d.key}
                      </span>
                      <span className="font-mono tabular-nums text-[#C96F43] break-all">
                        {d.localVal}
                      </span>
                      <span className="font-mono tabular-nums text-[#1A1D1A] dark:text-[#F2EFE9] break-all">
                        {d.serverVal}
                      </span>
                    </div>
                  ))
                )}
              </div>
            </div>

            <div className="flex flex-col sm:flex-row sm:flex-wrap items-stretch sm:items-center justify-end gap-2.5 pt-1">
              <button
                type="button"
                disabled={busyKey === activeKey}
                onClick={deferSyncConflicts}
                className="min-h-[44px] inline-flex items-center justify-center gap-2 px-4 rounded-lg border border-[#D4CEC2] dark:border-[#343A35] text-xs font-semibold text-[#555B55] dark:text-[#9FA6A0] hover:text-[#1A1D1A] dark:hover:text-[#F2EFE9] hover:bg-[#EBE7DF] dark:hover:bg-[#181A18] disabled:opacity-50 transition-colors sm:mr-auto"
              >
                <Clock className="w-4 h-4" />
                Resolve Later
              </button>
              <button
                type="button"
                disabled={busyKey === activeKey}
                onClick={() => void handleResolve('use_server')}
                className="min-h-[44px] inline-flex items-center justify-center gap-2 px-4 rounded-lg border border-[#D4CEC2] dark:border-[#343A35] text-xs font-semibold text-[#1A1D1A] dark:text-[#F2EFE9] hover:bg-[#EBE7DF] dark:hover:bg-[#181A18] disabled:opacity-50 transition-colors"
              >
                <CloudDownload className="w-4 h-4 text-[#87968D]" />
                Use Latest Server (v{active.serverVersion})
              </button>
              <button
                type="button"
                disabled={busyKey === activeKey}
                onClick={() => void handleResolve('keep_local')}
                className="min-h-[44px] inline-flex items-center justify-center gap-2 px-4 rounded-lg bg-[#C96F43] hover:bg-[#B05B32] text-white text-xs font-semibold disabled:opacity-50 transition-colors"
              >
                {busyKey === activeKey ? (
                  <Check className="w-4 h-4 animate-pulse" />
                ) : (
                  <Upload className="w-4 h-4" />
                )}
                Keep My Changes
              </button>
            </div>
          </div>
        </>
      )}
    </AccessibleModal>
  );
};
