import React, { Suspense, lazy } from 'react';
import { X } from 'lucide-react';
import { AccessibleModal } from './ui/AccessibleModal';
import { ViewLoadingSkeleton } from './ViewLoadingSkeleton';
import type { Expense, ExpenseType } from '../types';

const ExpenseForm = lazy(() =>
  import('./ExpenseForm').then((m) => ({ default: m.ExpenseForm }))
);

export interface QuickAddDefaults {
  vehicleId?: string;
  type?: ExpenseType;
  subCategory?: string;
  defaultNotes?: string;
  preselectedIssueIds?: string[];
  preselectedPlanIds?: string[];
}

interface QuickAddDrawerProps {
  open: boolean;
  onClose: () => void;
  editingExpense?: Expense | null;
  defaults?: QuickAddDefaults | null;
}

export const QuickAddDrawer: React.FC<QuickAddDrawerProps> = ({
  open,
  onClose,
  editingExpense = null,
  defaults = null,
}) => {
  const formKey = editingExpense
    ? editingExpense.id
    : `quick-new-${defaults?.vehicleId || 'any'}-${defaults?.type || 'fuel'}-${
        defaults?.subCategory || 'none'
      }-${defaults?.preselectedIssueIds?.join(',') || 'no-issues'}-${
        defaults?.preselectedPlanIds?.join(',') || 'no-plans'
      }`;

  return (
    <AccessibleModal
      open={open}
      onClose={onClose}
      variant="drawer"
      labelledBy="quick-add-drawer-title"
      panelClassName="w-full max-w-lg h-full bg-[#F7F5F0] dark:bg-[#242825] border-l border-[#D4CEC2] dark:border-[#343A35] flex flex-col overflow-hidden"
    >
      <div className="flex items-center justify-between px-4 sm:px-6 py-4 border-b border-[#D4CEC2] dark:border-[#343A35]">
        <div className="min-w-0 pr-2">
          <h2
            id="quick-add-drawer-title"
            className="text-base font-semibold text-[#1A1D1A] dark:text-[#F2EFE9]"
          >
            {editingExpense
              ? 'Edit Expense'
              : defaults?.preselectedIssueIds && defaults.preselectedIssueIds.length > 0
              ? 'Log Issue Repair'
              : defaults?.preselectedPlanIds && defaults.preselectedPlanIds.length > 0
              ? 'Log Maintenance Replacement'
              : defaults?.subCategory === 'Accessories/Upgrades'
              ? 'Log Accessory / Upgrade'
              : defaults?.subCategory === 'Consumables'
              ? 'Log Consumable'
              : 'Quick Add Expense'}
          </h2>
          <p className="text-xs text-[#555B55] dark:text-[#9FA6A0] mt-0.5">
            {editingExpense
              ? 'Update figures and recalculate analytics automatically.'
              : defaults?.preselectedIssueIds && defaults.preselectedIssueIds.length > 0
              ? 'Save this repair expense to automatically close and link the selected issue.'
              : defaults?.preselectedPlanIds && defaults.preselectedPlanIds.length > 0
              ? 'Save this maintenance record to update the linked schedule item.'
              : 'Log fuel, service, accessories, or consumables without leaving your current view.'}
          </p>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close drawer"
          className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-lg text-[#555B55] dark:text-[#9FA6A0] hover:bg-[#E3DED4] dark:hover:bg-[#1E211F] transition-colors shrink-0"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      <div className="flex-1 overflow-y-auto px-4 sm:px-6 py-4 sm:py-5 pb-safe">
        <Suspense fallback={<ViewLoadingSkeleton variant="drawer" />}>
          <ExpenseForm
            key={formKey}
            initialExpense={editingExpense}
            defaultVehicleId={defaults?.vehicleId}
            defaultType={defaults?.type}
            defaultSubCategory={defaults?.subCategory}
            defaultNotes={defaults?.defaultNotes}
            preselectedIssueIds={defaults?.preselectedIssueIds}
            preselectedPlanIds={defaults?.preselectedPlanIds}
            compact
            onSuccess={onClose}
            onCancel={onClose}
          />
        </Suspense>
      </div>
    </AccessibleModal>
  );
};
