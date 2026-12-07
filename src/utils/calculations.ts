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
} from '../domain/tires';

export {
  findDateRangeCandidateExpenses,
  calculateTripStats,
  calculateTrailerMileage,
  getEffectiveAssetOdometer,
  calculateVehicleMileageBreakdown,
  detectSuggestedTripsWithMeta,
  detectSuggestedTrips,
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
