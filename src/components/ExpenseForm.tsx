import React from 'react';
import {
  AlertTriangle,
  ArrowRight,
  ChevronDown,
  ChevronUp,
  Clock,
  Crosshair,
  Fuel,
  Loader2,
  MapPin,
  Receipt,
  RefreshCw,
  Route,
  Search,
  ShieldCheck,
  Sparkles,
  Wrench,
  X,
} from 'lucide-react';
import { IsoDateInput } from './IsoDateInput';
import { formatCoordinates } from '../utils/telemetry';
import { REGION_OPTIONS, formatLocationLabel } from '../data/locationCatalog';
import { getTrailerTypeLabel, type ExpenseType } from '../types';
import {
  useExpenseFormState,
  type ExpenseFormProps,
} from '../features/expenses/useExpenseFormState';
import { FuelDetailsSection } from '../features/expenses/FuelDetailsSection';
import { MaintenanceLinkSection } from '../features/expenses/MaintenanceLinkSection';
import {
  ReceiptAttachmentSection,
  ReceiptScanBar,
} from '../features/expenses/ReceiptAttachmentSection';

export const ExpenseForm: React.FC<ExpenseFormProps> = (props) => {
  const { initialExpense, compact = false, onSuccess, onCancel } = props;
  const state = useExpenseFormState(props);

  const inputClass =
    'w-full rounded-lg border border-[#D4CEC2] dark:border-[#343A35] bg-[#FFFFFF] dark:bg-[#1E211F] px-3 sm:px-3.5 text-[#1A1D1A] dark:text-[#F2EFE9] placeholder:text-[#555B55]/60 dark:placeholder:text-[#9FA6A0]/50 focus:outline-none focus:border-[#C96F43] focus:ring-2 focus:ring-[#C96F43]/20 transition-colors';
  const dateTimeInputClass =
    'w-full rounded-lg border border-[#D4CEC2] dark:border-[#343A35] bg-[#FFFFFF] dark:bg-[#1E211F] px-2.5 sm:px-3.5 text-[#1A1D1A] dark:text-[#F2EFE9] placeholder:text-[#555B55]/60 dark:placeholder:text-[#9FA6A0]/50 focus:outline-none focus:border-[#C96F43] focus:ring-2 focus:ring-[#C96F43]/20 transition-colors';

  const typeOptions: { id: ExpenseType; label: string; Icon: React.FC<{ className?: string }> }[] = [
    { id: 'fuel', label: 'Fuel', Icon: Fuel },
    { id: 'maintenance', label: 'Maint.', Icon: Wrench },
    { id: 'insurance', label: 'Insurance', Icon: ShieldCheck },
    { id: 'operating', label: 'Operating', Icon: Receipt },
  ];

  return (
    <form onSubmit={state.handleSubmit} className="space-y-4">
      {/* AI Photo & PDF Receipt Capture Bar (New Entries) */}
      {!initialExpense && (
        <ReceiptScanBar
          canAiScan={state.canAiScan}
          scanningReceipt={state.scanningReceipt}
          scanError={state.scanError}
          onReceiptSelected={state.handleReceiptSelectedForScan}
        />
      )}

      {/* Amber Receipt Scan Review Banner */}
      {(state.scanNeedsReview || state.scanReviewWarnings.length > 0 || state.scanHasTankOverflow) && (
        <div
          role="status"
          className="rounded-lg border border-amber-500/60 bg-amber-500/12 px-3.5 py-3 text-xs text-amber-950 dark:text-amber-200 space-y-1.5"
        >
          <div className="flex items-start justify-between gap-2">
            <div className="flex items-start gap-2 min-w-0">
              <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
              <div className="space-y-1 min-w-0">
                <p className="font-semibold">
                  Review scanned receipt fields before saving
                </p>
                {state.scanReviewWarnings.length > 0 ? (
                  <ul className="list-disc pl-4 space-y-0.5 text-[11px]">
                    {state.scanReviewWarnings.map((warning, idx) => (
                      <li key={idx}>{warning}</li>
                    ))}
                  </ul>
                ) : (
                  <p className="text-[11px]">
                    Double-check extracted volume, unit price, currency, odometer, and total cost
                    before saving.
                  </p>
                )}
              </div>
            </div>
            <button
              type="button"
              onClick={state.dismissScanReviewBanner}
              aria-label="Dismiss receipt scan review banner"
              className="min-h-[28px] min-w-[28px] flex items-center justify-center rounded-md text-amber-800 dark:text-amber-300 hover:bg-amber-500/20 shrink-0"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* Active Vehicle Context (Locked to Global Vehicle for New Entries; Editable on Existing) */}
      <div>
        <label className="block text-xs font-medium text-[#555B55] dark:text-[#9FA6A0] mb-1.5">
          Active Vehicle
        </label>
        {state.allFleetVehicles.length === 0 ? (
          <div className="rounded-lg border border-[#C96F43]/40 bg-[#C96F43]/10 px-3.5 py-2.5 text-xs text-[#C96F43]">
            No vehicles configured for this household yet. Open Fleet to add your first vehicle.
          </div>
        ) : !initialExpense && state.selectedVehicle ? (
          <div className="flex items-center justify-between gap-2 rounded-lg border border-[#D4CEC2] dark:border-[#343A35] bg-[#EBE7DF]/55 dark:bg-[#181A18]/60 px-3.5 py-2.5">
            <div className="flex items-center gap-2 min-w-0">
              <span
                className="w-2.5 h-2.5 rounded-full shrink-0"
                style={{ backgroundColor: state.selectedVehicle.color }}
              />
              <span className="text-sm font-semibold text-[#1A1D1A] dark:text-[#F2EFE9] truncate">
                {state.selectedVehicle.name}
              </span>
              {state.selectedVehicle.vehicleType === 'trailer' ? (
                <span className="text-[11px] text-[#555B55] dark:text-[#9FA6A0] shrink-0">
                  · {getTrailerTypeLabel(state.selectedVehicle.trailerType)}
                </span>
              ) : state.selectedVehicle.fuelTankCapacityLitres ? (
                <span className="text-[11px] font-mono text-[#555B55] dark:text-[#9FA6A0] shrink-0">
                  · {state.selectedVehicle.fuelTankCapacityLitres}L tank
                </span>
              ) : null}
            </div>
            <span className="text-[11px] text-[#555B55] dark:text-[#9FA6A0] shrink-0">
              {state.selectedVehicle.vehicleType === 'trailer' ? 'Trailer asset' : 'Switch in header'}
            </span>
          </div>
        ) : (
          <div
            className={`grid gap-1.5 p-1 rounded-lg bg-[#E3DED4] dark:bg-[#1E211F] ${
              (state.type !== 'fuel' || state.isTrailerAsset
                ? state.allFleetVehicles
                : state.vehicles
              ).length <= 2
                ? 'grid-cols-2'
                : 'grid-cols-2 sm:grid-cols-3'
            }`}
          >
            {(state.type !== 'fuel' || state.isTrailerAsset
              ? state.allFleetVehicles
              : state.vehicles
            ).map((veh) => {
              const active = state.vehicleId === veh.id;
              return (
                <button
                  key={veh.id}
                  type="button"
                  onClick={() => state.setVehicleId(veh.id)}
                  className={`min-h-[46px] px-2.5 sm:px-3 py-2 rounded-md text-xs sm:text-sm font-medium transition-colors ${
                    active
                      ? 'bg-[#F7F5F0] dark:bg-[#242825] text-[#1A1D1A] dark:text-[#F2EFE9] shadow-xs border border-[#D4CEC2] dark:border-[#343A35]'
                      : 'text-[#555B55] dark:text-[#9FA6A0] hover:text-[#1A1D1A] dark:hover:text-[#F2EFE9]'
                  }`}
                >
                  <span className="inline-flex items-center justify-center gap-1.5 sm:gap-2 max-w-full">
                    <span
                      className="w-2 h-2 rounded-full shrink-0"
                      style={{ backgroundColor: veh.color }}
                    />
                    <span className="truncate">{veh.name}</span>
                  </span>
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* Expense Category Segmented Tabs */}
      <div>
        <label className="block text-xs font-medium text-[#555B55] dark:text-[#9FA6A0] mb-1.5">
          Transaction Category
        </label>
        <div className="grid grid-cols-4 gap-1 p-1 rounded-lg bg-[#E3DED4] dark:bg-[#1E211F]">
          {typeOptions.map(({ id, label, Icon }) => {
            const active = state.type === id;
            const disabled = id === 'fuel' && state.isTrailerAsset;
            return (
              <button
                key={id}
                type="button"
                disabled={disabled}
                title={
                  disabled
                    ? 'Fuel fill-ups are logged on the tow vehicle with Towing enabled'
                    : undefined
                }
                onClick={() => {
                  if (!disabled) state.handleTypeChange(id);
                }}
                className={`min-h-[44px] flex items-center justify-center gap-1.5 rounded-md px-1.5 sm:px-2 text-xs sm:text-sm font-medium transition-colors whitespace-nowrap ${
                  active
                    ? 'bg-[#C96F43] text-white'
                    : disabled
                    ? 'text-[#555B55]/45 dark:text-[#9FA6A0]/40 cursor-not-allowed'
                    : 'text-[#555B55] dark:text-[#9FA6A0] hover:text-[#1A1D1A] dark:hover:text-[#F2EFE9]'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0 hidden sm:inline" />
                <span>{label}</span>
              </button>
            );
          })}
        </div>
        {state.isTrailerAsset && (
          <div className="mt-2 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#D4CEC2] dark:border-[#343A35] bg-[#EBE7DF]/55 dark:bg-[#181A18]/60 px-3 py-2 text-[11px] text-[#555B55] dark:text-[#9FA6A0]">
            <span>
              Fuel fill-ups are logged on the tow vehicle with{' '}
              <strong className="font-semibold text-[#1A1D1A] dark:text-[#F2EFE9]">Towing</strong>{' '}
              enabled.
            </span>
            {state.primaryTowVehicle && (
              <button
                type="button"
                onClick={state.handleSwitchToTowVehicleForFuel}
                className="min-h-[30px] px-2.5 rounded-md border border-[#C96F43]/40 bg-[#C96F43]/10 hover:bg-[#C96F43]/18 text-[#C96F43] font-semibold inline-flex items-center gap-1 whitespace-nowrap transition-colors"
              >
                <span>Switch to {state.primaryTowVehicle.name}</span>
                <ArrowRight className="w-3 h-3 shrink-0" />
              </button>
            )}
          </div>
        )}
      </div>

      {/* Auto-Prepopulated Date, Time & Odometer Row */}
      <div className="grid grid-cols-[1.35fr_1fr] sm:grid-cols-12 gap-2 sm:gap-3">
        <div className="col-span-1 sm:col-span-4 min-w-0">
          <label
            htmlFor="exp-date"
            className="block text-xs font-medium text-[#555B55] dark:text-[#9FA6A0] mb-1.5"
          >
            Date
          </label>
          <IsoDateInput
            id="exp-date"
            required
            ariaLabel="Expense Date (yyyy-mm-dd)"
            value={state.date}
            onChange={state.setDate}
            className={`${dateTimeInputClass} ${compact ? 'h-11 text-sm' : 'h-12 text-sm sm:text-base'}`}
          />
        </div>

        <div className="col-span-1 sm:col-span-3 min-w-0">
          <div className="flex items-center justify-between gap-1 mb-1.5">
            <label
              htmlFor="exp-time"
              className="text-xs font-medium text-[#555B55] dark:text-[#9FA6A0] whitespace-nowrap"
            >
              Time
            </label>
            <button
              type="button"
              onClick={state.handleSetNow}
              className="inline-flex items-center gap-0.5 text-[11px] font-medium text-[#C96F43] hover:underline whitespace-nowrap shrink-0"
              title="Refresh to current local date & time"
            >
              <Clock className="w-3 h-3" />
              Now
            </button>
          </div>
          <input
            id="exp-time"
            type="time"
            value={state.time}
            onChange={(e) => state.setTime(e.target.value)}
            className={`${dateTimeInputClass} ${compact ? 'h-11 text-sm' : 'h-12 text-sm sm:text-base'} font-mono tabular-nums`}
          />
        </div>

        <div className="col-span-2 sm:col-span-5 min-w-0">
          <div className="flex items-center justify-between gap-2 mb-1.5">
            <label
              htmlFor="exp-odo"
              className="text-xs font-medium text-[#555B55] dark:text-[#9FA6A0] whitespace-nowrap"
            >
              {state.isTrailerAsset ? 'Odometer (km, optional)' : 'Odometer (km)'}
            </label>
            {state.isTrailerAsset ? (
              <span
                className="text-[11px] font-mono tabular-nums text-[#555B55] dark:text-[#9FA6A0] whitespace-nowrap"
                title="Cumulative towed distance recorded from linked trips and towing fill-ups"
              >
                Towed odo: {state.trailerTowedOdometer.toLocaleString()} km
              </span>
            ) : state.latestOdoHint > 0 && !initialExpense ? (
              <span className="text-[11px] font-mono tabular-nums text-[#555B55] dark:text-[#9FA6A0] whitespace-nowrap">
                Last {state.latestOdoHint.toLocaleString()} km
              </span>
            ) : null}
          </div>
          <div className="flex items-center gap-1.5">
            <input
              id="exp-odo"
              type="number"
              inputMode="numeric"
              min="0"
              step="1"
              placeholder={
                state.isTrailerAsset
                  ? 'Optional (0 allowed)'
                  : state.latestOdoHint > 0
                  ? String(state.latestOdoHint + 500)
                  : 'e.g. 8450'
              }
              value={state.odometer}
              onChange={(e) => state.handleOdometerChange(e.target.value)}
              className={`${inputClass} ${compact ? 'h-11 text-base sm:text-sm' : 'h-12 text-base'} font-mono tabular-nums`}
            />
            {!state.isTrailerAsset && (
              <button
                type="button"
                onClick={state.handleEstimateOdometer}
                title="Estimate missing odometer from surrounding entries and vehicle fuel economy"
                className={`${compact ? 'h-11' : 'h-12'} px-2.5 rounded-lg border border-[#D4CEC2] dark:border-[#343A35] bg-[#EBE7DF]/70 dark:bg-[#1E211F] hover:border-[#C96F43] text-[#1A1D1A] dark:text-[#F2EFE9] hover:text-[#C96F43] text-[11px] font-medium inline-flex items-center gap-1 whitespace-nowrap shrink-0 transition-colors`}
              >
                <Sparkles className="w-3.5 h-3.5 text-[#C96F43] shrink-0" />
                <span>Estimate</span>
              </button>
            )}
          </div>
          {!state.isTrailerAsset && (
            <div className="flex flex-wrap items-center justify-between gap-2 mt-1.5">
              <label className="inline-flex items-center gap-1.5 text-[11px] text-[#555B55] dark:text-[#9FA6A0] cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={state.odometerEstimated}
                  onChange={(e) => state.setOdometerEstimated(e.target.checked)}
                  className="w-3.5 h-3.5 rounded accent-[#C96F43]"
                />
                <span>
                  Estimated reading
                  {state.odometerEstimated && (
                    <span className="ml-1 px-1 py-0.5 rounded bg-[#C96F43]/15 text-[#C96F43] text-[9px] font-semibold">
                      Est.
                    </span>
                  )}
                </span>
              </label>
            </div>
          )}
          {state.odometerEstimateHint && (
            <p className="text-[11px] text-[#C96F43] mt-1">{state.odometerEstimateHint}</p>
          )}
        </div>
      </div>

      {/* Inline Non-Blocking Odometer Sanity Warning (shown when not already covered by fuel anomaly banner) */}
      {!initialExpense &&
        !state.isTrailerAsset &&
        state.odometer.trim() !== '' &&
        state.latestOdoHint > 0 &&
        Number.isFinite(parseFloat(state.odometer)) &&
        parseFloat(state.odometer) > 0 &&
        parseFloat(state.odometer) < state.latestOdoHint &&
        !state.fuelAnomalies.some((a) => a.code === 'odometer_regression') && (
          <div className="flex items-start gap-2 rounded-lg border border-[#C96F43]/40 bg-[#C96F43]/10 px-3 py-2 text-xs text-[#C96F43]">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>
              Entered odometer ({Number(state.odometer).toLocaleString()} km) is lower than the
              latest logged reading ({state.latestOdoHint.toLocaleString()} km). Backdated entries
              are allowed, just double-check for typos.
            </span>
          </div>
        )}

      {/* Fuel or Maintenance/Insurance/Operating Details */}
      {state.type === 'fuel' ? (
        <FuelDetailsSection
          compact={compact}
          inputClass={inputClass}
          selectedVehicle={state.selectedVehicle}
          trailers={state.trailers}
          volumeUnit={state.volumeUnit}
          setVolumeUnit={state.setVolumeUnit}
          litres={state.litres}
          pricePerLitre={state.pricePerLitre}
          totalCost={state.totalCost}
          onFuelNumberChange={state.handleFuelNumberChange}
          currency={state.currency}
          setCurrency={state.setCurrency}
          exchangeRateToCad={state.exchangeRateToCad}
          setExchangeRateToCad={state.setExchangeRateToCad}
          pumpDiscountPerLitre={state.pumpDiscountPerLitre}
          setPumpDiscountPerLitre={state.setPumpDiscountPerLitre}
          showPumpDiscount={state.showPumpDiscount}
          setShowPumpDiscount={state.setShowPumpDiscount}
          fuelGrade={state.fuelGrade}
          setFuelGrade={state.setFuelGrade}
          isFullTank={state.isFullTank}
          setIsFullTank={state.setIsFullTank}
          missedFillUp={state.missedFillUp}
          setMissedFillUp={state.setMissedFillUp}
          isDraft={state.isDraft}
          setIsDraft={state.setIsDraft}
          towing={state.towing}
          setTowing={state.setTowing}
          isOffRoad={state.isOffRoad}
          setIsOffRoad={state.setIsOffRoad}
          trailerId={state.trailerId}
          setTrailerId={state.setTrailerId}
        />
      ) : (
        <MaintenanceLinkSection
          compact={compact}
          inputClass={inputClass}
          date={state.date}
          type={state.type}
          subCategory={state.subCategory}
          setSubCategory={state.setSubCategory}
          positions={state.positions}
          setPositions={state.setPositions}
          currency={state.currency}
          setCurrency={state.setCurrency}
          totalCost={state.totalCost}
          setTotalCost={state.setTotalCost}
          notes={state.notes}
          setNotes={state.setNotes}
          odometer={state.odometer}
          latestOdoHint={state.latestOdoHint}
          vehiclePlans={state.vehiclePlans}
          selectedPlanIds={state.selectedPlanIds}
          setSelectedPlanIds={state.setSelectedPlanIds}
          openIssuesForVehicle={state.openIssuesForVehicle}
          selectedIssueIds={state.selectedIssueIds}
          setSelectedIssueIds={state.setSelectedIssueIds}
          showIntervalSection={state.showIntervalSection}
          setShowIntervalSection={state.setShowIntervalSection}
          nextDueOdometer={state.nextDueOdometer}
          setNextDueOdometer={state.setNextDueOdometer}
          nextDueDate={state.nextDueDate}
          setNextDueDate={state.setNextDueDate}
          warrantyExpires={state.warrantyExpires}
          setWarrantyExpires={state.setWarrantyExpires}
          coverageMonths={state.coverageMonths}
          setCoverageMonths={state.setCoverageMonths}
          splitEnabled={state.splitEnabled}
          onToggleSplit={state.handleToggleSplit}
          lineItems={state.lineItems}
          onAddLineItem={state.handleAddLineItem}
          onUpdateLineItem={state.handleUpdateLineItem}
          onRemoveLineItem={state.handleRemoveLineItem}
          autoSumTotal={state.lineItemsAutoSumTotal}
          onSyncTotalToSum={state.handleSyncTotalToLineItemsSum}
          isEditing={Boolean(initialExpense)}
          activeWearItemsForVehicle={state.activeWearItemsForVehicle}
          showWearCheckInSection={state.showWearCheckInSection}
          resettableWearItems={state.resettableWearItems}
          showWearMeasurements={state.showWearMeasurements}
          setShowWearMeasurements={state.setShowWearMeasurements}
          wearReadingInputs={state.wearReadingInputs}
          setWearReadingInputs={state.setWearReadingInputs}
          resetWearItemIds={state.resetWearItemIds}
          setResetWearItemIds={state.setResetWearItemIds}
          availableShelfParts={state.availableShelfParts}
          showPartsShelfPicker={state.showPartsShelfPicker}
          setShowPartsShelfPicker={state.setShowPartsShelfPicker}
          selectedShelfParts={state.selectedShelfParts}
          setSelectedShelfParts={state.setSelectedShelfParts}
          assetType={state.selectedVehicle?.vehicleType || 'vehicle'}
          trailerType={state.selectedVehicle?.trailerType}
        />
      )}

      {/* Non-Blocking Inline Fuel Anomaly Warning Banner */}
      {state.type === 'fuel' && state.fuelAnomalies.length > 0 && (() => {
        const hasError = state.fuelAnomalies.some((a) => a.severity === 'error');
        const hasL100Km = state.fuelAnomalies.some(
          (a) => a.code === 'l100km_low' || a.code === 'l100km_high'
        );
        return (
          <div
            role="status"
            className={`rounded-lg border px-3.5 py-2.5 text-xs space-y-2 ${
              hasError
                ? 'border-[#B8432E]/45 bg-[#B8432E]/10 text-[#B8432E] dark:border-[#F07E68]/45 dark:bg-[#F07E68]/12 dark:text-[#F07E68]'
                : 'border-[#C96F43]/45 bg-[#C96F43]/10 text-[#C96F43]'
            }`}
          >
            <div className="flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <div className="space-y-1 min-w-0">
                <p className="font-semibold">
                  Check entry before saving ({state.fuelAnomalies.length}{' '}
                  {state.fuelAnomalies.length === 1 ? 'flag' : 'flags'})
                </p>
                <ul className="space-y-0.5 text-[11px]">
                  {state.fuelAnomalies.map((flag) => (
                    <li key={`${flag.code}-${flag.reason}`}>
                      <span className="font-semibold">{flag.label}:</span> {flag.reason}
                    </li>
                  ))}
                </ul>
              </div>
            </div>
            {hasL100Km && (state.isFullTank || !state.missedFillUp) && (
              <div className="flex flex-wrap items-center gap-2 pl-6">
                {state.isFullTank && (
                  <button
                    type="button"
                    onClick={() => state.setIsFullTank(false)}
                    className="min-h-[30px] px-2.5 rounded-md border border-current/40 bg-[#F7F5F0]/80 dark:bg-[#242825]/80 text-[11px] font-semibold hover:opacity-90"
                  >
                    Mark as Partial Tank
                  </button>
                )}
                {!state.missedFillUp && (
                  <button
                    type="button"
                    onClick={() => state.setMissedFillUp(true)}
                    className="min-h-[30px] px-2.5 rounded-md border border-current/40 bg-[#F7F5F0]/80 dark:bg-[#242825]/80 text-[11px] font-semibold hover:opacity-90"
                  >
                    Mark Missed Fill-Up
                  </button>
                )}
              </div>
            )}
          </div>
        );
      })()}

      {/* Trip Assignment (Fuel & Operating) */}
      {(state.type === 'fuel' || state.type === 'operating') && state.vehicleTrips.length > 0 && (
        <div className="rounded-lg border border-[#D4CEC2] dark:border-[#343A35] bg-[#EBE7DF]/50 dark:bg-[#181A18]/50 p-3 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <label
              htmlFor="exp-trip"
              className="inline-flex items-center gap-1.5 text-xs font-medium text-[#1A1D1A] dark:text-[#F2EFE9]"
            >
              <Route className="w-3.5 h-3.5 text-[#87968D] shrink-0" />
              <span>Assign to Trip</span>
              {!initialExpense &&
                state.tripId &&
                state.activeTripForVehicle?.id === state.tripId &&
                !state.tripTouchedByUser && (
                  <span className="text-[11px] font-normal text-[#C96F43]">
                    · Active trip auto-selected
                  </span>
                )}
            </label>
            {state.tripId && (
              <button
                type="button"
                onClick={() => {
                  state.setTripId('');
                  state.setTripTouchedByUser(true);
                }}
                className="min-h-[34px] px-2 rounded-md text-[11px] font-medium text-[#555B55] dark:text-[#9FA6A0] hover:text-[#C96F43]"
              >
                No Trip
              </button>
            )}
          </div>
          <select
            id="exp-trip"
            value={state.tripId}
            onChange={(e) => {
              state.setTripId(e.target.value);
              state.setTripTouchedByUser(true);
            }}
            className={`${inputClass} min-h-[44px] sm:min-h-[40px] text-sm`}
          >
            <option value="">No Trip (General Ledger Only)</option>
            {state.vehicleTrips.map((t) => (
              <option key={t.id} value={t.id}>
                {t.status === 'active' ? '● ' : ''}
                {t.name} ({t.startDate}
                {t.endDate ? ` → ${t.endDate}` : ' · Active'})
              </option>
            ))}
          </select>
        </div>
      )}

      {/* Auto-Captured GPS Telemetry Strip + Offline Nearby Station Suggestion */}
      <div className="rounded-lg border border-[#D4CEC2] dark:border-[#343A35] bg-[#EBE7DF]/50 dark:bg-[#181A18]/50 p-3 space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0 text-xs">
            {state.gpsState === 'locating' || state.lookingUpLocation || state.relookingUpCoords ? (
              <Loader2 className="w-3.5 h-3.5 text-[#C96F43] animate-spin shrink-0" />
            ) : (
              <MapPin
                className={`w-3.5 h-3.5 shrink-0 ${
                  state.gpsState === 'override'
                    ? 'text-[#C96F43]'
                    : state.hasCoords
                    ? 'text-[#87968D]'
                    : 'text-[#555B55] dark:text-[#9FA6A0]'
                }`}
              />
            )}
            <span className="font-medium text-[#1A1D1A] dark:text-[#F2EFE9] shrink-0">
              {state.gpsState === 'override' ? 'Location Override' : 'GPS Location'}
            </span>
            <span className="text-[11px] text-[#555B55] dark:text-[#9FA6A0] truncate">
              {state.gpsState === 'locating' ? (
                'Acquiring coordinates…'
              ) : state.relookingUpCoords ? (
                'Looking up place name…'
              ) : state.hasCoords ? (
                <>
                  {state.recognizedLocationLabel && (
                    <strong className="font-semibold text-[#1A1D1A] dark:text-[#F2EFE9] mr-1.5">
                      {state.recognizedLocationLabel}
                    </strong>
                  )}
                  <span className="font-mono tabular-nums">
                    {formatCoordinates(parseFloat(state.latitude), parseFloat(state.longitude))}
                    {state.gpsAccuracy !== null ? ` (±${state.gpsAccuracy}m)` : ''}
                  </span>
                </>
              ) : (
                'Not set'
              )}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-1.5 shrink-0">
            {state.hasCoords && (
              <button
                type="button"
                onClick={() => void state.handleRelookupPlaceName()}
                disabled={state.relookingUpCoords || state.gpsState === 'locating'}
                title="Resolve GPS coordinates against the offline northern/overland catalog (25 km radius) and OpenStreetMap when online"
                className="min-h-[38px] sm:min-h-[34px] inline-flex items-center gap-1 px-2.5 rounded-md border border-[#C96F43]/60 bg-[#C96F43]/10 hover:bg-[#C96F43]/20 text-[11px] font-semibold text-[#C96F43] disabled:opacity-50 transition-colors"
              >
                {state.relookingUpCoords ? (
                  <Loader2 className="w-3 h-3 animate-spin" />
                ) : (
                  <Search className="w-3 h-3" />
                )}
                <span>Re-lookup Place Name</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => state.requestGpsFix(true)}
              disabled={state.gpsState === 'locating'}
              className="min-h-[38px] sm:min-h-[34px] inline-flex items-center gap-1 px-2.5 rounded-md border border-[#D4CEC2] dark:border-[#343A35] bg-[#F7F5F0] dark:bg-[#242825] text-[11px] font-medium text-[#1A1D1A] dark:text-[#F2EFE9] hover:border-[#87968D] disabled:opacity-50"
            >
              {state.hasCoords ? (
                <RefreshCw className="w-3 h-3" />
              ) : (
                <Crosshair className="w-3 h-3" />
              )}
              {state.hasCoords ? 'GPS' : 'Locate'}
            </button>
            <button
              type="button"
              onClick={() => state.setShowLocationOverride((prev) => !prev)}
              aria-expanded={state.showLocationOverride}
              className={`min-h-[38px] sm:min-h-[34px] inline-flex items-center gap-1 px-2.5 rounded-md border text-[11px] font-medium transition-colors ${
                state.showLocationOverride || state.gpsState === 'override'
                  ? 'border-[#C96F43] bg-[#C96F43]/12 text-[#C96F43]'
                  : 'border-[#D4CEC2] dark:border-[#343A35] bg-[#F7F5F0] dark:bg-[#242825] text-[#555B55] dark:text-[#9FA6A0] hover:text-[#1A1D1A] dark:hover:text-[#F2EFE9]'
              }`}
            >
              <span>City / Prov</span>
              {state.showLocationOverride ? (
                <ChevronUp className="w-3.5 h-3.5" />
              ) : (
                <ChevronDown className="w-3.5 h-3.5" />
              )}
            </button>
            {state.hasCoords && (
              <button
                type="button"
                onClick={state.handleClearGps}
                aria-label="Clear location"
                className="min-h-[38px] min-w-[38px] sm:min-h-[34px] sm:min-w-[34px] flex items-center justify-center rounded-md text-[#555B55] dark:text-[#9FA6A0] hover:text-[#C96F43]"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>

        {state.gpsHint && (
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-[11px] text-[#555B55] dark:text-[#9FA6A0]">{state.gpsHint}</p>
            {state.recognizedLocationLabel &&
              state.vendor.trim() !== '' &&
              !state.vendor
                .toLowerCase()
                .includes(state.recognizedLocationLabel.split(',')[0].toLowerCase()) && (
                <button
                  type="button"
                  onClick={() => state.setVendor(state.recognizedLocationLabel!)}
                  className="text-[11px] font-semibold text-[#C96F43] hover:underline shrink-0"
                >
                  Use &ldquo;{state.recognizedLocationLabel}&rdquo; as Location / Vendor
                </button>
              )}
          </div>
        )}

        {state.nearbyStation && (
          <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[#D4CEC2]/70 dark:border-[#343A35]/70">
            <span className="text-xs text-[#1A1D1A] dark:text-[#F2EFE9]">
              Previously logged{' '}
              <strong>
                {state.nearbyStation.brand &&
                state.nearbyStation.brand !== state.nearbyStation.vendor
                  ? `${state.nearbyStation.brand} · ${state.nearbyStation.vendor}`
                  : state.nearbyStation.vendor}
              </strong>{' '}
              <span className="font-mono text-[11px] text-[#555B55] dark:text-[#9FA6A0]">
                ({state.nearbyStation.distanceMeters}m away)
              </span>
            </span>
            <button
              type="button"
              onClick={() => {
                if (!state.nearbyStation) return;
                state.setVendor(state.nearbyStation.vendor);
                if (state.nearbyStation.brand) state.setBrand(state.nearbyStation.brand);
              }}
              className="min-h-[36px] px-2.5 rounded-md bg-[#87968D] hover:bg-[#697870] text-white text-[11px] font-semibold"
            >
              Use Station
            </button>
          </div>
        )}

        {state.showLocationOverride && (
          <div className="space-y-2.5 pt-2.5 border-t border-[#D4CEC2]/70 dark:border-[#343A35]/70">
            <div className="grid grid-cols-1 sm:grid-cols-[1fr_130px_auto] gap-2 items-end">
              <div>
                <label
                  htmlFor="exp-override-city"
                  className="block text-[11px] font-medium text-[#555B55] dark:text-[#9FA6A0] mb-1"
                >
                  City (or &ldquo;City, Province&rdquo;)
                </label>
                <input
                  id="exp-override-city"
                  type="text"
                  maxLength={80}
                  placeholder="e.g. Hope, BC or Kamloops"
                  value={state.overrideCity}
                  onChange={(e) => {
                    state.setOverrideCity(e.target.value);
                    state.setOverrideStatusMsg(null);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      void state.handleResolveCityProvince();
                    }
                  }}
                  className={`${inputClass} h-10 sm:h-9 text-xs`}
                />
              </div>

              <div>
                <label
                  htmlFor="exp-override-region"
                  className="block text-[11px] font-medium text-[#555B55] dark:text-[#9FA6A0] mb-1"
                >
                  Province / State
                </label>
                <input
                  id="exp-override-region"
                  type="text"
                  list="rigstats-region-list"
                  maxLength={30}
                  placeholder="BC, AB, WA…"
                  value={state.overrideRegion}
                  onChange={(e) => {
                    state.setOverrideRegion(e.target.value);
                    state.setOverrideStatusMsg(null);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      void state.handleResolveCityProvince();
                    }
                  }}
                  className={`${inputClass} h-10 sm:h-9 text-xs uppercase`}
                />
                <datalist id="rigstats-region-list">
                  {REGION_OPTIONS.map((r) => (
                    <option key={r.code} value={r.code}>
                      {r.name}
                    </option>
                  ))}
                </datalist>
              </div>

              <button
                type="button"
                disabled={state.lookingUpLocation || !state.overrideCity.trim()}
                onClick={() => void state.handleResolveCityProvince()}
                className="min-h-[40px] sm:min-h-[36px] px-3 rounded-lg bg-[#C96F43] hover:bg-[#B05B32] disabled:opacity-50 text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 whitespace-nowrap"
              >
                {state.lookingUpLocation ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    Finding…
                  </>
                ) : (
                  'Set Location'
                )}
              </button>
            </div>

            {state.locationSuggestions.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-[11px] text-[#555B55] dark:text-[#9FA6A0]">Matches:</span>
                {state.locationSuggestions.map((loc) => {
                  const label = formatLocationLabel(loc.city, loc.region);
                  const isSelected = state.overrideLabel === label && state.gpsState === 'override';
                  return (
                    <button
                      key={`${loc.city}-${loc.region}`}
                      type="button"
                      onClick={() => state.applyKnownLocationOverride(loc)}
                      className={`px-2 py-1 rounded-md border text-[11px] font-medium transition-colors ${
                        isSelected
                          ? 'border-[#C96F43] bg-[#C96F43]/15 text-[#C96F43]'
                          : 'border-[#D4CEC2] dark:border-[#343A35] bg-[#F7F5F0] dark:bg-[#242825] text-[#1A1D1A] dark:text-[#F2EFE9] hover:border-[#C96F43]'
                      }`}
                    >
                      {label}
                    </button>
                  );
                })}
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
              <span className="text-[#555B55] dark:text-[#9FA6A0]">
                {state.overrideStatusMsg ||
                  'Works offline for 180+ Canadian & US cities, with online lookup for smaller towns.'}
              </span>
              <button
                type="button"
                onClick={() => state.setShowRawCoords((prev) => !prev)}
                className="font-medium text-[#555B55] dark:text-[#9FA6A0] hover:text-[#1A1D1A] dark:hover:text-[#F2EFE9] underline underline-offset-2 shrink-0"
              >
                {state.showRawCoords ? 'Hide raw lat/lng' : 'Edit raw lat/lng'}
              </button>
            </div>

            {state.showRawCoords && (
              <div className="grid grid-cols-1 sm:grid-cols-[1fr_1fr_auto] gap-2.5 pt-1 items-end">
                <div>
                  <label
                    htmlFor="exp-lat"
                    className="block text-[11px] font-medium text-[#555B55] dark:text-[#9FA6A0] mb-1"
                  >
                    Latitude
                  </label>
                  <input
                    id="exp-lat"
                    type="number"
                    inputMode="decimal"
                    step="0.000001"
                    min="-90"
                    max="90"
                    placeholder="66.373000"
                    value={state.latitude}
                    onChange={(e) => {
                      state.setLatitude(e.target.value);
                      state.setGpsAccuracy(null);
                      state.setOverrideLabel(null);
                      state.setGpsState(e.target.value.trim() ? 'override' : 'idle');
                    }}
                    className={`${inputClass} h-10 sm:h-9 text-xs font-mono tabular-nums`}
                  />
                </div>
                <div>
                  <label
                    htmlFor="exp-lon"
                    className="block text-[11px] font-medium text-[#555B55] dark:text-[#9FA6A0] mb-1"
                  >
                    Longitude
                  </label>
                  <input
                    id="exp-lon"
                    type="number"
                    inputMode="decimal"
                    step="0.000001"
                    min="-180"
                    max="180"
                    placeholder="-136.718000"
                    value={state.longitude}
                    onChange={(e) => {
                      state.setLongitude(e.target.value);
                      state.setGpsAccuracy(null);
                      state.setOverrideLabel(null);
                      state.setGpsState(e.target.value.trim() ? 'override' : 'idle');
                    }}
                    className={`${inputClass} h-10 sm:h-9 text-xs font-mono tabular-nums`}
                  />
                </div>
                <button
                  type="button"
                  disabled={!state.hasCoords || state.relookingUpCoords}
                  onClick={() => void state.handleRelookupPlaceName()}
                  className="min-h-[40px] sm:min-h-[36px] px-3 rounded-lg border border-[#C96F43]/60 bg-[#C96F43]/10 hover:bg-[#C96F43]/20 disabled:opacity-50 text-[#C96F43] text-xs font-semibold inline-flex items-center justify-center gap-1.5 whitespace-nowrap"
                >
                  {state.relookingUpCoords ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Search className="w-3.5 h-3.5" />
                  )}
                  <span>Re-lookup Place Name</span>
                </button>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Location / Vendor, Brand & Notes */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div>
          <label
            htmlFor="exp-vendor"
            className="block text-xs font-medium text-[#555B55] dark:text-[#9FA6A0] mb-1.5"
          >
            Location / Vendor
          </label>
          <input
            id="exp-vendor"
            type="text"
            list="rigstats-vendor-list"
            maxLength={120}
            placeholder={
              state.type === 'fuel' ? 'e.g. Chevron Hope, Costco Burnaby…' : 'Shop or provider'
            }
            value={state.vendor}
            onChange={(e) => state.setVendor(e.target.value)}
            className={`${inputClass} ${compact ? 'h-11 text-sm' : 'h-12 text-base'}`}
          />
          <datalist id="rigstats-vendor-list">
            {state.knownVendors.map((v) => (
              <option key={v} value={v} />
            ))}
          </datalist>
        </div>

        <div>
          <label
            htmlFor="exp-brand"
            className="block text-xs font-medium text-[#555B55] dark:text-[#9FA6A0] mb-1.5"
          >
            Brand (Optional)
          </label>
          <input
            id="exp-brand"
            type="text"
            list="rigstats-brand-list"
            maxLength={60}
            placeholder={
              state.type === 'fuel' ? 'Chevron, Shell, Petro-Canada, Costco…' : 'Brand / Chain'
            }
            value={state.brand}
            onChange={(e) => state.setBrand(e.target.value)}
            className={`${inputClass} ${compact ? 'h-11 text-sm' : 'h-12 text-base'}`}
          />
          <datalist id="rigstats-brand-list">
            {state.knownBrands.map((b) => (
              <option key={b} value={b} />
            ))}
          </datalist>
        </div>
      </div>

      <div>
        <label
          htmlFor="exp-notes"
          className="block text-xs font-medium text-[#555B55] dark:text-[#9FA6A0] mb-1.5"
        >
          Additional Notes / Details
        </label>
        <input
          id="exp-notes"
          type="text"
          maxLength={500}
          placeholder={
            state.type === 'operating' && state.subCategory === 'Accessories/Upgrades'
              ? 'e.g. WeatherTech floor mats, Leer truck canopy, running boards…'
              : state.type === 'maintenance' && state.subCategory === 'Consumables'
              ? 'e.g. Bosch Icon wiper blades 26"/22", -40°C washer fluid, cabin filter…'
              : 'e.g. 87 Regular, highway towing, specific repair details…'
          }
          value={state.notes}
          onChange={(e) => state.setNotes(e.target.value)}
          className={`${inputClass} ${compact ? 'h-11 text-sm' : 'h-12 text-base'}`}
        />
      </div>

      {/* Multi-File Receipt & Invoice Attachments + Review Drawer */}
      <ReceiptAttachmentSection
        initialExpense={initialExpense}
        existingAttachmentCount={state.existingAttachmentCount}
        manualAttachments={state.manualAttachments}
        onManualAttachmentChange={state.handleManualAttachmentChange}
        onRemoveManualAttachment={state.removeManualAttachment}
        reviewOpen={state.reviewOpen}
        reviewFile={state.reviewFile}
        reviewExtracted={state.reviewExtracted}
        reviewScanMode={state.reviewScanMode}
        reviewNotice={state.reviewNotice}
        vehicleId={state.vehicleId}
        onCloseReview={state.closeReviewDrawer}
        onReviewSaved={onSuccess}
        onApplyToForm={state.applyScannedReceiptToForm}
      />

      {state.errorMsg && (
        <div
          role="alert"
          className="rounded-lg border border-[#C96F43] bg-[#C96F43]/10 px-3.5 py-2.5 text-xs font-medium text-[#C96F43]"
        >
          {state.errorMsg}
        </div>
      )}

      {/* Action Buttons */}
      <div className="flex items-center gap-3 pt-2">
        {onCancel && (
          <button
            type="button"
            onClick={onCancel}
            className="min-h-[48px] px-4 rounded-lg border border-[#D4CEC2] dark:border-[#343A35] text-sm font-medium text-[#1A1D1A] dark:text-[#F2EFE9] hover:bg-[#E3DED4] dark:hover:bg-[#1E211F] transition-colors"
          >
            Cancel
          </button>
        )}
        <button
          type="submit"
          disabled={state.submitting || state.allFleetVehicles.length === 0}
          className="flex-1 min-h-[48px] px-5 rounded-lg bg-[#C96F43] hover:bg-[#B05B32] disabled:opacity-60 text-white text-sm font-semibold transition-colors active:scale-[0.99]"
        >
          {state.submitting
            ? 'Saving…'
            : initialExpense
            ? state.type === 'fuel' && state.isDraft
              ? 'Save Draft Changes'
              : 'Save Changes'
            : state.type === 'fuel'
            ? state.isDraft
              ? 'Save Fuel Draft'
              : 'Log Fuel Entry'
            : 'Save Expense'}
        </button>
      </div>
    </form>
  );
};
