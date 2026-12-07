import React, { useState } from 'react';
import {
  AlertTriangle,
  CalendarClock,
  CheckCircle2,
  Clock,
  Edit3,
  History,
  Link2Off,
  Plus,
  Wrench,
  X,
} from 'lucide-react';
import { AccessibleModal } from '../../components/ui/AccessibleModal';
import {
  formatCurrency,
  formatElapsedSinceIsoDate,
  formatNumber,
  getMatchedLineItemsForMaintenanceItem,
  type MaintenanceItemMatchedTransaction,
} from '../../utils/calculations';
import { formatExpenseSubCategoryDisplay } from '../../data/expenseTaxonomy';
import type { Expense, MaintenancePlanItem, MaintenancePlanItemStatus } from '../../types';

interface MaintenanceItemHistoryDrawerProps {
  open: boolean;
  status: MaintenancePlanItemStatus | null;
  matchedTransactions: MaintenanceItemMatchedTransaction[];
  latestOdometer: number;
  todayIso: string;
  onClose: () => void;
  onEditExpense?: (expense: Expense) => void;
  onUnlinkTransaction: (
    planItemId: string,
    expense: Expense,
    matchKind: 'explicit' | 'fallback'
  ) => Promise<void> | void;
  onLogReplacement: (item: MaintenancePlanItem) => void;
}

export const MaintenanceItemHistoryDrawer: React.FC<MaintenanceItemHistoryDrawerProps> = ({
  open,
  status,
  matchedTransactions,
  latestOdometer,
  todayIso,
  onClose,
  onEditExpense,
  onUnlinkTransaction,
  onLogReplacement,
}) => {
  const [unlinkingId, setUnlinkingId] = useState<string | null>(null);

  const item = status?.item || null;
  const mostRecentMatch = matchedTransactions[0]?.expense || null;

  const hasHistory =
    matchedTransactions.length > 0 ||
    status?.lastSource === 'manual_baseline' ||
    status?.lastSource === 'tire_event';

  const lastDate = mostRecentMatch?.date || status?.lastDoneDate || null;
  const lastOdo =
    mostRecentMatch && mostRecentMatch.odometer > 0
      ? mostRecentMatch.odometer
      : status?.lastDoneOdometer ?? null;

  const elapsedLabel = lastDate ? formatElapsedSinceIsoDate(lastDate, todayIso) : '';
  const odometerDelta =
    lastOdo !== null && latestOdometer > 0 && latestOdometer >= lastOdo
      ? latestOdometer - lastOdo
      : null;

  const totalSpent = matchedTransactions.reduce((sum, m) => {
    const matchedLine = getMatchedLineItemsForMaintenanceItem(m.expense, item);
    return sum + (matchedLine ? matchedLine.matchedAmount : m.expense.totalCost || 0);
  }, 0);

  const statusMeta = (() => {
    if (!status) {
      return {
        label: 'No History Yet',
        tone: 'text-[#555B55] dark:text-[#9FA6A0] bg-[#E3DED4]/80 dark:bg-[#1E211F] border-[#D4CEC2] dark:border-[#343A35]',
        Icon: History,
      };
    }
    if (!status.item.isEnabled) {
      return {
        label: 'Paused',
        tone: 'text-[#555B55] dark:text-[#9FA6A0] bg-[#E3DED4]/80 dark:bg-[#1E211F] border-[#D4CEC2] dark:border-[#343A35]',
        Icon: Clock,
      };
    }
    if (!hasHistory) {
      return {
        label: 'No History Yet',
        tone: 'text-[#555B55] dark:text-[#9FA6A0] bg-[#E3DED4]/80 dark:bg-[#1E211F] border-[#D4CEC2] dark:border-[#343A35]',
        Icon: History,
      };
    }
    if (status.status === 'overdue') {
      return {
        label: 'Overdue',
        tone: 'text-[#B8432E] dark:text-[#F07E68] bg-[#B8432E]/10 border-[#B8432E]/35',
        Icon: AlertTriangle,
      };
    }
    if (status.status === 'due_soon') {
      return {
        label: 'Due Soon',
        tone: 'text-[#C96F43] bg-[#C96F43]/10 border-[#C96F43]/35',
        Icon: Clock,
      };
    }
    return {
      label: 'On Track',
      tone: 'text-[#4E5E55] dark:text-[#B5C4BB] bg-[#87968D]/15 border-[#87968D]/35',
      Icon: CheckCircle2,
    };
  })();

  const handleUnlink = async (expense: Expense, matchKind: 'explicit' | 'fallback') => {
    if (!item) return;
    setUnlinkingId(expense.id);
    try {
      await onUnlinkTransaction(item.id, expense, matchKind);
    } finally {
      setUnlinkingId(null);
    }
  };

  const handleEdit = (expense: Expense) => {
    if (!onEditExpense) return;
    onClose();
    onEditExpense(expense);
  };

  const handleLogReplacement = () => {
    if (!item) return;
    onClose();
    onLogReplacement(item);
  };

  const StatusIcon = statusMeta.Icon;

  return (
    <AccessibleModal
      open={open && Boolean(status)}
      onClose={onClose}
      variant="drawer"
      labelledBy="maint-history-drawer-title"
      panelClassName="w-full max-w-lg h-full bg-[#F7F5F0] dark:bg-[#242825] border-l border-[#D4CEC2] dark:border-[#343A35] flex flex-col overflow-hidden"
    >
      {status && item && (
        <>
          <div className="flex items-start justify-between gap-3 px-4 sm:px-6 py-4 border-b border-[#D4CEC2] dark:border-[#343A35]">
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h2
                  id="maint-history-drawer-title"
                  className="text-base font-semibold text-[#1A1D1A] dark:text-[#F2EFE9]"
                >
                  {item.title}
                </h2>
                <span
                  className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md border text-[11px] font-semibold ${statusMeta.tone}`}
                >
                  <StatusIcon className="w-3 h-3 shrink-0" />
                  {statusMeta.label}
                </span>
              </div>
              <p className="text-xs text-[#555B55] dark:text-[#9FA6A0] mt-1">
                {formatExpenseSubCategoryDisplay(item.subCategory).baseLabel || item.subCategory}
                {status.triggerMode !== 'time_only' && item.intervalKm
                  ? ` · Every ${formatNumber(item.intervalKm)} km`
                  : ''}
                {status.triggerMode !== 'distance_only' && item.intervalMonths
                  ? ` · ${item.intervalMonths} months`
                  : ''}
              </p>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close maintenance history drawer"
              className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-lg text-[#555B55] dark:text-[#9FA6A0] hover:bg-[#E3DED4] dark:hover:bg-[#1E211F] transition-colors shrink-0"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          <div className="flex-1 overflow-y-auto px-4 sm:px-6 py-4 space-y-5">
            {/* Last Changed Summary Banner */}
            <div className="rounded-xl border border-[#D4CEC2] dark:border-[#343A35] bg-[#EBE7DF]/65 dark:bg-[#181A18] p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-semibold uppercase tracking-wide text-[#555B55] dark:text-[#9FA6A0]">
                  Last Changed Summary
                </span>
                {matchedTransactions.length > 0 && (
                  <span className="text-xs font-mono tabular-nums text-[#555B55] dark:text-[#9FA6A0]">
                    {matchedTransactions.length}{' '}
                    {matchedTransactions.length === 1 ? 'record' : 'records'} ·{' '}
                    {formatCurrency(totalSpent)}
                  </span>
                )}
              </div>

              {hasHistory ? (
                <div className="grid grid-cols-2 gap-3 text-xs">
                  <div>
                    <span className="block text-[11px] text-[#555B55] dark:text-[#9FA6A0]">
                      Most Recent Service
                    </span>
                    <span className="block font-mono tabular-nums font-semibold text-sm text-[#1A1D1A] dark:text-[#F2EFE9] mt-0.5">
                      {lastDate || 'Date unset'}
                    </span>
                    {elapsedLabel && (
                      <span className="block text-[11px] text-[#555B55] dark:text-[#9FA6A0] mt-0.5">
                        {elapsedLabel}
                      </span>
                    )}
                    {!mostRecentMatch && status.lastSource === 'manual_baseline' && (
                      <span className="block text-[11px] text-[#C96F43] mt-0.5">
                        Manual baseline entry
                      </span>
                    )}
                    {!mostRecentMatch && status.lastSource === 'tire_event' && (
                      <span className="block text-[11px] text-[#4E5E55] dark:text-[#B5C4BB] mt-0.5">
                        From tire log
                      </span>
                    )}
                  </div>

                  <div>
                    <span className="block text-[11px] text-[#555B55] dark:text-[#9FA6A0]">
                      Distance Since Change
                    </span>
                    <span className="block font-mono tabular-nums font-semibold text-sm text-[#1A1D1A] dark:text-[#F2EFE9] mt-0.5">
                      {odometerDelta !== null
                        ? `${formatNumber(odometerDelta)} km`
                        : lastOdo !== null
                        ? `${formatNumber(lastOdo)} km`
                        : '—'}
                    </span>
                    {lastOdo !== null && (
                      <span className="block font-mono tabular-nums text-[11px] text-[#555B55] dark:text-[#9FA6A0] mt-0.5">
                        Changed at {formatNumber(lastOdo)} km
                      </span>
                    )}
                  </div>
                </div>
              ) : (
                <div className="flex items-start gap-2.5 text-xs text-[#555B55] dark:text-[#9FA6A0]">
                  <CalendarClock className="w-4 h-4 text-[#87968D] shrink-0 mt-0.5" />
                  <p>
                    No logged replacements match <strong>{item.title}</strong> yet. Log a
                    replacement below or link an existing maintenance invoice to start tracking
                    exact elapsed time and distance.
                  </p>
                </div>
              )}

              {(status.nextDueOdometer !== null || status.nextDueDate) && (
                <div className="pt-2.5 border-t border-[#D4CEC2]/80 dark:border-[#343A35]/80 flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="text-[#555B55] dark:text-[#9FA6A0]">Next Due</span>
                  <span className="font-mono tabular-nums font-medium text-[#1A1D1A] dark:text-[#F2EFE9]">
                    {status.nextDueOdometer !== null
                      ? `${formatNumber(status.nextDueOdometer)} km`
                      : ''}
                    {status.nextDueOdometer !== null && status.nextDueDate ? ' · ' : ''}
                    {status.nextDueDate || ''}
                  </span>
                </div>
              )}
            </div>

            {/* Matched Transactions List */}
            <div className="space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-xs font-semibold uppercase tracking-wide text-[#555B55] dark:text-[#9FA6A0]">
                  Matched Transactions ({matchedTransactions.length})
                </h3>
                {item.matchKeywords && (
                  <span
                    className="text-[11px] text-[#555B55] dark:text-[#9FA6A0] truncate max-w-[200px]"
                    title={`Keywords: ${item.matchKeywords}`}
                  >
                    Keywords: {item.matchKeywords}
                  </span>
                )}
              </div>

              {matchedTransactions.length === 0 ? (
                <div className="rounded-xl border border-dashed border-[#D4CEC2] dark:border-[#343A35] px-4 py-8 text-center space-y-2">
                  <Wrench className="w-6 h-6 text-[#87968D] mx-auto" />
                  <p className="text-xs font-medium text-[#1A1D1A] dark:text-[#F2EFE9]">
                    No Maintenance Receipts Found
                  </p>
                  <p className="text-xs text-[#555B55] dark:text-[#9FA6A0] max-w-xs mx-auto">
                    When you log a replacement or link an expense to {item.title}, every historical
                    change will appear here.
                  </p>
                </div>
              ) : (
                <ul className="space-y-2.5">
                  {matchedTransactions.map(({ expense, matchKind }) => {
                    const matchedLine = getMatchedLineItemsForMaintenanceItem(expense, item);
                    const displayAmount = matchedLine
                      ? matchedLine.matchedAmount
                      : expense.totalCost;
                    const expSubDisplay = formatExpenseSubCategoryDisplay(
                      expense.subCategory,
                      expense.positions
                    );
                    return (
                    <li
                      key={expense.id}
                      className="rounded-xl border border-[#D4CEC2] dark:border-[#343A35] bg-[#F7F5F0] dark:bg-[#1E211F] p-3.5 space-y-2"
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="font-mono tabular-nums text-xs font-semibold text-[#1A1D1A] dark:text-[#F2EFE9]">
                              {expense.date}
                            </span>
                            {expense.odometer > 0 && (
                              <span className="font-mono tabular-nums text-xs text-[#555B55] dark:text-[#9FA6A0]">
                                {formatNumber(expense.odometer)} km
                              </span>
                            )}
                            <span
                              className={`text-[10px] font-medium px-1.5 py-0.5 rounded ${
                                matchKind === 'explicit'
                                  ? 'bg-[#87968D]/20 text-[#4E5E55] dark:text-[#B5C4BB]'
                                  : 'bg-[#E3DED4] dark:bg-[#242825] text-[#555B55] dark:text-[#9FA6A0]'
                              }`}
                            >
                              {matchKind === 'explicit' ? 'Linked' : 'Matched by keyword'}
                            </span>
                            {!matchedLine && expSubDisplay.positionBadge && (
                              <span
                                title={`Axle / corner position: ${expSubDisplay.positionBadge}`}
                                className="inline-flex items-center px-1.5 py-0.5 rounded border border-[#C96F43]/40 bg-[#C96F43]/10 text-[#C96F43] font-mono text-[10px] font-semibold"
                              >
                                {expSubDisplay.positionBadge}
                              </span>
                            )}
                          </div>
                          <p className="text-xs font-semibold text-[#1A1D1A] dark:text-[#F2EFE9] mt-1">
                            {expense.vendor || expSubDisplay.baseLabel || 'Maintenance Service'}
                          </p>
                          {matchedLine && (
                            <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-medium text-[#4E5E55] dark:text-[#B5C4BB] mt-0.5">
                              <span>
                                Line item:{' '}
                                {matchedLine.lineItems.map((li) => li.label).join(' + ')}
                              </span>
                              {matchedLine.lineItems.map((li) => {
                                const liDisp = formatExpenseSubCategoryDisplay(
                                  li.subCategory,
                                  li.positions
                                );
                                if (!liDisp.positionBadge) return null;
                                return (
                                  <span
                                    key={`${li.id}-pos`}
                                    title={`Axle / corner position: ${liDisp.positionBadge}`}
                                    className="inline-flex items-center px-1.5 py-0.2 rounded border border-[#C96F43]/40 bg-[#C96F43]/10 text-[#C96F43] font-mono text-[10px] font-semibold"
                                  >
                                    {liDisp.positionBadge}
                                  </span>
                                );
                              })}
                            </div>
                          )}
                          {expense.notes && (
                            <p className="text-xs text-[#555B55] dark:text-[#9FA6A0] mt-0.5 whitespace-pre-line">
                              {expense.notes}
                            </p>
                          )}
                        </div>
                        <div className="text-right shrink-0">
                          <span className="font-mono tabular-nums text-sm font-semibold text-[#1A1D1A] dark:text-[#F2EFE9]">
                            {formatCurrency(displayAmount)}
                          </span>
                          {matchedLine && (
                            <span className="block font-mono tabular-nums text-[10px] text-[#555B55] dark:text-[#9FA6A0] mt-0.5">
                              of {formatCurrency(expense.totalCost)} receipt
                            </span>
                          )}
                          {expSubDisplay.baseLabel && (
                            <span className="block text-[10px] text-[#555B55] dark:text-[#9FA6A0] mt-0.5">
                              {expSubDisplay.baseLabel}
                            </span>
                          )}
                        </div>
                      </div>

                      <div className="flex items-center justify-end gap-2 pt-1.5 border-t border-[#D4CEC2]/60 dark:border-[#343A35]/60">
                        {onEditExpense && (
                          <button
                            type="button"
                            onClick={() => handleEdit(expense)}
                            className="min-h-[34px] px-2.5 rounded-md border border-[#D4CEC2] dark:border-[#343A35] hover:border-[#87968D] text-xs font-medium text-[#1A1D1A] dark:text-[#F2EFE9] inline-flex items-center gap-1 transition-colors"
                          >
                            <Edit3 className="w-3 h-3" />
                            Edit
                          </button>
                        )}
                        <button
                          type="button"
                          disabled={unlinkingId === expense.id}
                          onClick={() => void handleUnlink(expense, matchKind)}
                          title={
                            matchKind === 'explicit'
                              ? 'Remove explicit link from this maintenance item'
                              : 'Exclude this auto-matched transaction from this maintenance item'
                          }
                          className="min-h-[34px] px-2.5 rounded-md border border-[#D4CEC2] dark:border-[#343A35] hover:border-[#B8432E]/50 hover:text-[#B8432E] dark:hover:text-[#F07E68] disabled:opacity-50 text-xs font-medium text-[#555B55] dark:text-[#9FA6A0] inline-flex items-center gap-1 transition-colors"
                        >
                          <Link2Off className="w-3 h-3" />
                          {unlinkingId === expense.id ? 'Unlinking…' : 'Unlink'}
                        </button>
                      </div>
                    </li>
                    );
                  })}
                </ul>
              )}
            </div>
          </div>

          <div className="px-4 sm:px-6 py-3.5 border-t border-[#D4CEC2] dark:border-[#343A35] bg-[#EBE7DF]/50 dark:bg-[#1E211F] flex items-center justify-between gap-3">
            <button
              type="button"
              onClick={onClose}
              className="min-h-[44px] sm:min-h-[38px] px-4 py-2 rounded-lg border border-[#D4CEC2] dark:border-[#343A35] text-xs font-medium text-[#555B55] dark:text-[#9FA6A0]"
            >
              Close
            </button>
            <button
              type="button"
              onClick={handleLogReplacement}
              className="min-h-[44px] sm:min-h-[38px] px-4 py-2 rounded-lg bg-[#C96F43] hover:bg-[#B05B32] text-white text-xs font-semibold inline-flex items-center gap-1.5 transition-colors"
            >
              <Plus className="w-3.5 h-3.5" />
              Log Replacement
            </button>
          </div>
        </>
      )}
    </AccessibleModal>
  );
};
