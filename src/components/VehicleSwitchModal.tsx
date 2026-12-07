import React from 'react';
import { AlertTriangle, ArrowRightLeft, Caravan, X } from 'lucide-react';
import { useFleet } from '../context/FleetContext';
import { getTrailerTypeLabel } from '../types';
import { AccessibleModal } from './ui/AccessibleModal';

export const VehicleSwitchModal: React.FC = () => {
  const {
    vehicles,
    activeVehicle,
    hasUnsavedFormChanges,
    pendingVehicleSwitchId,
    confirmVehicleSwitch,
    cancelVehicleSwitch,
  } = useFleet();

  const target = pendingVehicleSwitchId
    ? vehicles.find((v) => v.id === pendingVehicleSwitchId) || null
    : null;

  const isTargetTrailer = target?.vehicleType === 'trailer';
  const isActiveTrailer = activeVehicle?.vehicleType === 'trailer';

  return (
    <AccessibleModal
      open={Boolean(target)}
      onClose={cancelVehicleSwitch}
      labelledBy="vehicle-switch-title"
      panelClassName="w-full max-w-md rounded-xl border border-[#D4CEC2] dark:border-[#343A35] bg-[#F7F5F0] dark:bg-[#242825] shadow-xl overflow-hidden"
    >
      {target && (
        <>
          <div className="px-4 sm:px-5 py-3.5 border-b border-[#D4CEC2] dark:border-[#343A35] flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <ArrowRightLeft className="w-4 h-4 text-[#C96F43] shrink-0" />
              <h2
                id="vehicle-switch-title"
                className="font-display text-base font-bold text-[#1A1D1A] dark:text-[#F2EFE9] truncate"
              >
                {isTargetTrailer ? 'Switch to Trailer?' : 'Switch Active Vehicle?'}
              </h2>
            </div>
            <button
              type="button"
              onClick={cancelVehicleSwitch}
              aria-label="Cancel switch"
              className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-lg text-[#555B55] dark:text-[#9FA6A0] hover:bg-[#EBE7DF] dark:hover:bg-[#181A18] transition-colors shrink-0"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          <div className="p-4 sm:p-5 space-y-4">
            <p className="text-sm text-[#555B55] dark:text-[#9FA6A0]">
              {isTargetTrailer
                ? 'Switch your active workspace to this trailer across Dashboard, Reports, Checklists, Issues, Entry, and Ledger:'
                : 'Change your active workspace vehicle across Dashboard, Reports, Entry, Trips, and Ledger:'}
            </p>

            <div className="flex items-center justify-between gap-3 rounded-lg border border-[#D4CEC2] dark:border-[#343A35] bg-[#EBE7DF]/60 dark:bg-[#181A18]/70 px-3.5 py-3">
              <div className="min-w-0">
                <p className="text-[10px] uppercase tracking-wider font-semibold text-[#555B55] dark:text-[#9FA6A0]">
                  Current
                </p>
                <div className="flex items-center gap-2 mt-0.5">
                  <span
                    className="w-2.5 h-2.5 rounded-full shrink-0"
                    style={{ backgroundColor: activeVehicle?.color || '#87968D' }}
                  />
                  <span className="text-xs font-semibold text-[#1A1D1A] dark:text-[#F2EFE9] truncate">
                    {activeVehicle?.name || 'None'}
                  </span>
                </div>
                {isActiveTrailer && activeVehicle && (
                  <p className="inline-flex items-center gap-1 text-[10px] text-[#555B55] dark:text-[#9FA6A0] mt-0.5">
                    <Caravan className="w-3 h-3 text-[#87968D] shrink-0" />
                    <span>{getTrailerTypeLabel(activeVehicle.trailerType)}</span>
                  </p>
                )}
              </div>

              <ArrowRightLeft className="w-4 h-4 text-[#87968D] shrink-0" />

              <div className="min-w-0 text-right">
                <p className="text-[10px] uppercase tracking-wider font-semibold text-[#C96F43]">
                  Switch To
                </p>
                <div className="flex items-center justify-end gap-2 mt-0.5">
                  <span
                    className="w-2.5 h-2.5 rounded-full shrink-0"
                    style={{ backgroundColor: target.color }}
                  />
                  <span className="text-xs font-semibold text-[#1A1D1A] dark:text-[#F2EFE9] truncate">
                    {target.name}
                  </span>
                </div>
                {isTargetTrailer && (
                  <p className="inline-flex items-center justify-end gap-1 text-[10px] text-[#C96F43] font-medium mt-0.5">
                    <Caravan className="w-3 h-3 shrink-0" />
                    <span>{getTrailerTypeLabel(target.trailerType)}</span>
                  </p>
                )}
              </div>
            </div>

            {hasUnsavedFormChanges && (
              <div className="flex items-start gap-2.5 rounded-lg border border-[#C96F43]/50 bg-[#C96F43]/10 px-3.5 py-2.5 text-xs text-[#1A1D1A] dark:text-[#F2EFE9]">
                <AlertTriangle className="w-4 h-4 text-[#C96F43] shrink-0 mt-0.5" />
                <span>
                  You have unsaved edits open in an entry form. Switching assets will re-target or
                  discard unsaved inputs for the previous selection.
                </span>
              </div>
            )}

            <div className="flex flex-col-reverse sm:flex-row items-stretch sm:items-center justify-end gap-2.5 pt-1">
              <button
                type="button"
                onClick={cancelVehicleSwitch}
                className="min-h-[44px] px-4 rounded-lg border border-[#D4CEC2] dark:border-[#343A35] text-xs font-semibold text-[#555B55] dark:text-[#9FA6A0] hover:bg-[#EBE7DF] dark:hover:bg-[#181A18] transition-colors"
              >
                Keep {activeVehicle?.name || 'Current'}
              </button>
              <button
                type="button"
                onClick={confirmVehicleSwitch}
                className="min-h-[44px] px-4 rounded-lg bg-[#C96F43] hover:bg-[#B05B32] text-white text-xs font-semibold transition-colors"
              >
                Switch to {target.name}
              </button>
            </div>
          </div>
        </>
      )}
    </AccessibleModal>
  );
};
