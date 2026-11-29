import React from 'react';
import { AlertTriangle, ArrowRightLeft, X } from 'lucide-react';
import { useApp } from '../context/AppContext';

export const VehicleSwitchModal: React.FC = () => {
  const {
    motorizedVehicles,
    activeVehicle,
    pendingVehicleSwitchId,
    hasUnsavedFormChanges,
    confirmVehicleSwitch,
    cancelVehicleSwitch,
  } = useApp();

  if (!pendingVehicleSwitchId) return null;

  const target = motorizedVehicles.find((v) => v.id === pendingVehicleSwitchId);
  if (!target) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="vehicle-switch-title"
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#181A18]/60 backdrop-blur-xs"
      onClick={cancelVehicleSwitch}
    >
      <div
        className="w-full max-w-md rounded-xl border border-[#D4CEC2] dark:border-[#343A35] bg-[#F7F5F0] dark:bg-[#242825] shadow-xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 py-4 border-b border-[#D4CEC2] dark:border-[#343A35] flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <ArrowRightLeft className="w-4 h-4 text-[#C96F43] shrink-0" />
            <h2
              id="vehicle-switch-title"
              className="font-display text-base font-bold text-[#1A1D1A] dark:text-[#F2EFE9]"
            >
              Switch Active Vehicle?
            </h2>
          </div>
          <button
            type="button"
            onClick={cancelVehicleSwitch}
            aria-label="Cancel switch"
            className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg text-[#555B55] dark:text-[#9FA6A0] hover:bg-[#EBE7DF] dark:hover:bg-[#181A18]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          <p className="text-sm text-[#555B55] dark:text-[#9FA6A0]">
            Change your active workspace vehicle across Dashboard, Reports, Entry, Trips, and Ledger:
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
            </div>
          </div>

          {hasUnsavedFormChanges && (
            <div className="flex items-start gap-2.5 rounded-lg border border-[#C96F43]/50 bg-[#C96F43]/10 px-3.5 py-2.5 text-xs text-[#1A1D1A] dark:text-[#F2EFE9]">
              <AlertTriangle className="w-4 h-4 text-[#C96F43] shrink-0 mt-0.5" />
              <span>
                You have unsaved edits open in an entry form. Switching vehicles will re-target or
                discard unsaved inputs for the previous vehicle.
              </span>
            </div>
          )}

          <div className="flex items-center justify-end gap-2.5 pt-1">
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
      </div>
    </div>
  );
};
