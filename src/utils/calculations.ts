// Barrel re-export for backward compatibility across all views and tests.
// Domain implementations now live in focused modules under src/domain/.

export {
  formatCurrency,
  formatPricePerLitre,
  formatNumber,
  addMonthsToIsoDate,
  addDaysToIsoDate,
  parseTripWaypoints,
  getDateRangeBounds,
  getAvailableYears,
  filterExpenses,
  compareExpensesAsc,
  getLatestOdometer,
  escapeCsvCell,
  triggerFileDownload,
  applyExpenseBulkEditPatch,
  applyExpenseRowPatch,
  formatElapsedSinceIsoDate,
  isQuickFillPresetSelected,
  toggleQuickFillPresetInNotes,
  clearQuickFillPresetsFromNotes,
} from '../domain/shared';

export {
  lPer100KmToMpgUs,
  getEffectivePricePerLitre,
  getPumpDiscountInInputUnit,
  calculateFuelTriFields,
  getVehicleMedianLPer100Km,
  detectFuelAnomalies,
  getExpenseReviewFlags,
  calculateFuelEconomySeries,
  getFuelPricePeriodBounds,
  calculateFuelPriceHistory,
  type FuelTriFieldInput,
  type FuelTriFieldResult,
} from '../domain/fuel';

export {
  TIRE_ROTATION_KEYWORD_RE,
  getServiceRotationEventId,
  isServiceSyncedRotationEventId,
  isTireRotationPlanTitleMatch,
  isTireRotationExpense,
  getUnlinkedServiceRotationsForVehicle,
  calculateTireSetStats,
  type MatchedServiceRotationEntry,
  type TrailerTireMileageContext,
} from '../domain/tires';

export {
  calculateWearProjection,
  calculateWearItemProjection,
  parseWearReadings,
  serializeWearReadings,
  appendWearReadingToJson,
  formatWearValue,
  WEAR_ITEM_STARTER_PRESETS,
  MIN_WEAR_PROJECTION_SPAN_KM,
  LOW_WEAR_PCT_THRESHOLD,
  LOW_WEAR_REMAINING_KM_THRESHOLD,
  type WearUnit,
  type WearStatus,
  type WearReading,
  type WearProjectionInput,
  type WearProjectionResult,
  type WearItemStarterPreset,
  type WearItemProjectionContext,
  type WearItemProjectionSummary,
} from '../domain/wear';

export {
  applyPartInventoryDeductions,
  appendPartsUsedToNotes,
  type PartUsageSelection,
  type PartDeductionOutcome,
} from '../domain/parts';

export {
  findDateRangeCandidateExpenses,
  calculateTripStats,
  buildTrailerMileageTimeline,
  getTrailerOdometerAtDate,
  getTrailerDistanceBetweenDates,
  calculateTrailerMileage,
  getEffectiveAssetOdometer,
  calculateVehicleMileageBreakdown,
  detectSuggestedTripsWithMeta,
  detectSuggestedTrips,
  type TrailerMileageLeg,
  type TrailerBaselineRef,
  type DetectSuggestedTripsOptions,
  type SuggestedTripsDetectionResult,
} from '../domain/trips';

export {
  estimateMissingOdometer,
  estimateVehicleKmPerDay,
  calculateVehicleMaintenancePlanStatuses,
  isInsuranceRenewalExpense,
  isRegistrationRenewalExpense,
  getEffectiveRenewalExpiryDate,
  getVehicleInsuranceExpiry,
  calculateUpcomingMaintenanceAlerts,
  isReminderSnoozed,
  computeSnoozeUntilDate,
  MAINTENANCE_EXCLUDED_MATCHES_STORAGE_KEY,
  loadExcludedMaintenanceMatches,
  saveExcludedMaintenanceMatches,
  getMaintenanceItemMatchedTransactions,
  getMatchedLineItemsForMaintenanceItem,
  type VehicleInsuranceExpirySummary,
  type MaintenanceItemMatchedTransaction,
} from '../domain/maintenance';

export {
  calculateKpis,
  calculateCumulativeCostPerKmSeries,
  calculateMonthlyOperatingCosts,
  calculateCategoryBreakdown,
  calculateVehicleComparison,
  exportExpensesToCsv,
  exportTripReportToCsv,
  exportVehicleReportToCsv,
} from '../domain/kpis';
