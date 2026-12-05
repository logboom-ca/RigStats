import React, { useMemo, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  Info,
  Upload,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import {
  autoDetectColumnMapping,
  extractDistinctVehicleNames,
  isPartialColumnHeader,
  matchVehicleByHint,
  parseCsvFile,
  suggestVehicleValueMap,
  validateCsvRows,
  type ColumnMapping,
  type CsvMappableField,
  type ParsedCsvResult,
  type ValidatedCsvRow,
} from '../utils/csvImport';
import {
  detectFuelAnomalies,
  formatCurrency,
  triggerFileDownload,
} from '../utils/calculations';
import type { Expense, FuelAnomaly } from '../types';

const FIELD_DEFINITIONS: { key: CsvMappableField; label: string; required?: boolean }[] = [
  { key: 'date', label: 'Date', required: true },
  { key: 'time', label: 'Time (HH:MM)' },
  { key: 'vehicle', label: 'Vehicle Name' },
  { key: 'type', label: 'Transaction / Category' },
  { key: 'subCategory', label: 'Sub-Category' },
  { key: 'odometer', label: 'Odometer (km)' },
  { key: 'totalCost', label: 'Total Cost', required: true },
  { key: 'currency', label: 'Currency (CAD/USD)' },
  { key: 'exchangeRateToCad', label: 'FX Rate to CAD' },
  { key: 'litres', label: 'Volume (L / gal)' },
  { key: 'volumeUnit', label: 'Volume Unit (L/gal)' },
  { key: 'pricePerLitre', label: 'Price / Litre ($)' },
  { key: 'pumpDiscountPerLitre', label: 'Pump Discount ($/L)' },
  { key: 'isFullTank', label: 'Full Tank / Partial' },
  { key: 'missedFillUp', label: 'Missed Fill-Up' },
  { key: 'fuelGrade', label: 'Fuel Grade' },
  { key: 'towing', label: 'Towing (Yes/No)' },
  { key: 'isOffRoad', label: 'Off-Road (Yes/No)' },
  { key: 'coverageMonths', label: 'Coverage Months' },
  { key: 'nextDueOdometer', label: 'Next Due Odometer (km)' },
  { key: 'nextDueDate', label: 'Next Due Date' },
  { key: 'warrantyExpires', label: 'Warranty Expires' },
  { key: 'vendor', label: 'Location / Vendor' },
  { key: 'brand', label: 'Brand' },
  { key: 'latitude', label: 'Latitude' },
  { key: 'longitude', label: 'Longitude' },
  { key: 'notes', label: 'Notes' },
  { key: 'submittedBy', label: 'Driver / Submitted By' },
];

const EMPTY_MAPPING: ColumnMapping = {
  date: '',
  time: '',
  vehicle: '',
  type: '',
  subCategory: '',
  odometer: '',
  totalCost: '',
  currency: '',
  exchangeRateToCad: '',
  litres: '',
  volumeUnit: '',
  pricePerLitre: '',
  pumpDiscountPerLitre: '',
  isFullTank: '',
  missedFillUp: '',
  fuelGrade: '',
  towing: '',
  isOffRoad: '',
  coverageMonths: '',
  nextDueOdometer: '',
  nextDueDate: '',
  warrantyExpires: '',
  vendor: '',
  brand: '',
  latitude: '',
  longitude: '',
  notes: '',
  submittedBy: '',
};

export const CsvImportWizard: React.FC = () => {
  const {
    motorizedVehicles: vehicles,
    activeVehicleId,
    expenses,
    driverDisplayName,
    addExpensesBatch,
    editVehicle,
  } = useApp();

  // --- Expense CSV Wizard State ---
  const [step, setStep] = useState<1 | 2 | 3 | 4>(1);
  const [dragOver, setDragOver] = useState(false);
  const [parseError, setParseError] = useState<string | null>(null);
  const [parsed, setParsed] = useState<ParsedCsvResult | null>(null);
  const [mapping, setMapping] = useState<ColumnMapping>(EMPTY_MAPPING);
  const [defaultVehicleId, setDefaultVehicleId] = useState<string>(
    activeVehicleId || vehicles[0]?.id || ''
  );
  const [vehicleValueMap, setVehicleValueMap] = useState<Record<string, string>>({});
  const [applyBaselineToVehicle, setApplyBaselineToVehicle] = useState<boolean>(true);
  const [validatedRows, setValidatedRows] = useState<ValidatedCsvRow[]>([]);
  const [editingOdoRowIndex, setEditingOdoRowIndex] = useState<number | null>(null);
  const [editingOdoValue, setEditingOdoValue] = useState<string>('');

  const [importing, setImporting] = useState(false);
  const [progress, setProgress] = useState({ completed: 0, total: 0 });
  const [importError, setImportError] = useState<string | null>(null);
  const [importDoneCount, setImportDoneCount] = useState<number | null>(null);
  const [baselineAppliedNotice, setBaselineAppliedNotice] = useState<string | null>(null);

  const distinctCsvVehicles = useMemo(() => {
    if (!parsed || !mapping.vehicle) return [];
    return extractDistinctVehicleNames(parsed.rows, mapping.vehicle);
  }, [parsed, mapping.vehicle]);

  const partialInverted = isPartialColumnHeader(mapping.isFullTank);

  const handleFile = async (file: File) => {
    setParseError(null);
    if (!file.name.toLowerCase().endsWith('.csv') && file.type !== 'text/csv') {
      setParseError('Please upload a .csv spreadsheet file.');
      return;
    }

    try {
      const result = await parseCsvFile(file);
      if (result.rows.length === 0) {
        setParseError('The CSV file contains no transaction rows.');
        return;
      }
      const detected = autoDetectColumnMapping(result.headers);
      setParsed(result);
      setMapping(detected);
      const matchedVeh = matchVehicleByHint(result.detectedVehicleHint, vehicles);
      setDefaultVehicleId(matchedVeh);
      setApplyBaselineToVehicle(Boolean(result.detectedBaseline));

      if (detected.vehicle) {
        const distinct = extractDistinctVehicleNames(result.rows, detected.vehicle);
        setVehicleValueMap(suggestVehicleValueMap(distinct, vehicles));
      } else {
        setVehicleValueMap({});
      }
      setStep(2);
    } catch (err) {
      setParseError(err instanceof Error ? err.message : 'Failed to parse CSV file.');
    }
  };

  const handleVehicleColumnChange = (colName: string) => {
    setMapping((prev) => ({ ...prev, vehicle: colName }));
    if (parsed && colName) {
      const distinct = extractDistinctVehicleNames(parsed.rows, colName);
      setVehicleValueMap(suggestVehicleValueMap(distinct, vehicles));
    } else {
      setVehicleValueMap({});
    }
  };

  const goToPreview = () => {
    if (!parsed) return;
    const results = validateCsvRows(
      parsed.rows,
      mapping,
      vehicleValueMap,
      defaultVehicleId || activeVehicleId || vehicles[0]?.id || '',
      driverDisplayName,
      expenses,
      vehicles
    );
    setValidatedRows(results);
    setStep(3);
  };

  const toggleRowInclude = (rowIndex: number) => {
    setValidatedRows((prev) =>
      prev.map((r) => (r.rowIndex === rowIndex && r.draft ? { ...r, include: !r.include } : r))
    );
  };

  const handleSaveOverrideOdometer = (rowIndex: number) => {
    const parsedOdo = Number(editingOdoValue.trim());
    if (!Number.isFinite(parsedOdo) || parsedOdo < 0) return;
    const rounded = Math.round(parsedOdo);
    setValidatedRows((prev) =>
      prev.map((r) => {
        if (r.rowIndex !== rowIndex || !r.draft) return r;
        const nextDraft = { ...r.draft, odometer: rounded };
        delete nextDraft.odometerEstimated;
        const nextMessages = r.messages.filter(
          (m) =>
            !m.startsWith('Estimated odometer') &&
            !m.startsWith('Blank odometer')
        );
        const nextStatus: ValidatedCsvRow['status'] =
          r.status === 'error'
            ? 'error'
            : nextMessages.length > 0
            ? 'warning'
            : 'valid';
        return {
          ...r,
          draft: nextDraft,
          messages: nextMessages,
          status: nextStatus,
        };
      })
    );
    setEditingOdoRowIndex(null);
    setEditingOdoValue('');
  };

  const anomaliesByRowIndex = useMemo(() => {
    const byRow = new Map<number, FuelAnomaly[]>();
    if (validatedRows.length === 0) return byRow;
    const syntheticRows: Expense[] = [];
    for (const row of validatedRows) {
      if (!row.draft || !row.include) continue;
      syntheticRows.push({
        ...row.draft,
        id: `csv-preview-${row.rowIndex}`,
        createdAt: '',
        updatedAt: '',
        syncStatus: 'pending',
      });
    }
    if (syntheticRows.length === 0) return byRow;
    const allFlags = detectFuelAnomalies([...expenses, ...syntheticRows], vehicles);
    for (const row of validatedRows) {
      const flags = allFlags.get(`csv-preview-${row.rowIndex}`);
      if (flags && flags.length > 0) {
        byRow.set(row.rowIndex, flags);
      }
    }
    return byRow;
  }, [validatedRows, expenses, vehicles]);

  const stats = useMemo(() => {
    const valid = validatedRows.filter((r) => r.status === 'valid').length;
    const warning = validatedRows.filter((r) => r.status === 'warning').length;
    const error = validatedRows.filter((r) => r.status === 'error').length;
    const duplicates = validatedRows.filter((r) => Boolean(r.duplicateMatch)).length;
    const skippedDuplicates = validatedRows.filter(
      (r) => Boolean(r.duplicateMatch) && !r.include
    ).length;
    const estimatedOdometers = validatedRows.filter((r) =>
      Boolean(r.draft?.odometerEstimated)
    ).length;
    let anomalyRows = 0;
    for (const flags of anomaliesByRowIndex.values()) {
      if (flags.some((f) => f.code !== 'odometer_estimated')) {
        anomalyRows += 1;
      }
    }
    const selected = validatedRows.filter((r) => r.include && r.draft).length;
    return {
      valid,
      warning,
      error,
      duplicates,
      skippedDuplicates,
      estimatedOdometers,
      anomalyRows,
      selected,
    };
  }, [validatedRows, anomaliesByRowIndex]);

  const targetBaselineVehicleId = useMemo(() => {
    if (defaultVehicleId) return defaultVehicleId;
    const firstMapped = Object.values(vehicleValueMap).find(Boolean);
    return firstMapped || vehicles[0]?.id || '';
  }, [defaultVehicleId, vehicleValueMap, vehicles]);

  const handleRunImport = async () => {
    const drafts = validatedRows
      .filter((r) => r.include && r.draft)
      .map((r) => r.draft!);
    if (drafts.length === 0) return;

    setStep(4);
    setImporting(true);
    setImportError(null);
    setImportDoneCount(null);
    setBaselineAppliedNotice(null);
    setProgress({ completed: 0, total: drafts.length });

    try {
      // Apply detected Row #0 baseline odometer & date to target vehicle when enabled
      if (parsed?.detectedBaseline && applyBaselineToVehicle && targetBaselineVehicleId) {
        await editVehicle(targetBaselineVehicleId, {
          initialOdometer: parsed.detectedBaseline.odometer,
          initialOdometerDate: parsed.detectedBaseline.date,
        });
        const vName =
          vehicles.find((v) => v.id === targetBaselineVehicleId)?.name || 'selected vehicle';
        setBaselineAppliedNotice(
          `Updated ${vName} baseline anchor to ${parsed.detectedBaseline.odometer.toLocaleString()} km on ${parsed.detectedBaseline.date}.`
        );
      }

      const count = await addExpensesBatch(drafts, (completed, total) => {
        setProgress({ completed, total });
      });
      setImportDoneCount(count);
    } catch (err) {
      setImportError(err instanceof Error ? err.message : 'Batch import failed.');
    } finally {
      setImporting(false);
    }
  };

  const resetWizard = () => {
    setStep(1);
    setParsed(null);
    setValidatedRows([]);
    setParseError(null);
    setImportError(null);
    setImportDoneCount(null);
    setBaselineAppliedNotice(null);
  };

  const downloadTemplate = () => {
    const sample = [
      'Date,Time,Vehicle,Transaction,SubCategory,Odometer,TotalCost,CUR,Volume [L],Price per L,Partial,FuelGrade,Towing,CoverageMonths,NextDueOdometer_km,NextDueDate,WarrantyExpires,Location / Vendor,brand,latitude,longitude,Notes,Driver',
      '2026-05-02,14:20,2026 Toyota Tundra,Fuel,,588,144.53,CAD,74.924,1.929,No,Regular,No,,,,,Chevron Hope,Chevron,49.3818,-121.4419,First fill-up,Michael',
      '2026-06-15,09:30,2012 Toyota 4Runner,Maintenance,Oil Change,186200,118.50,CAD,,,,,,,,194200,2026-12-15,2027-06-15,Toyota Service,Toyota,,,0W-20 synthetic oil,Sarah',
      '2026-01-01,,2026 Toyota Tundra,Insurance,Insurance,0,2240.00,CAD,,,,,,,12,,,,Intact Insurance,,,,Annual policy renewal,Michael',
    ].join('\n');
    triggerFileDownload(sample, 'rigstats-import-template.csv', 'text/csv;charset=utf-8;');
  };

  const selectClass =
    'w-full h-10 rounded-lg border border-[#D4CEC2] dark:border-[#343A35] bg-[#FFFFFF] dark:bg-[#1E211F] px-2.5 text-xs text-[#1A1D1A] dark:text-[#F2EFE9]';

  const vehicleNameById = useMemo(
    () => new Map(vehicles.map((v) => [v.id, v.name])),
    [vehicles]
  );

  return (
    <div className="space-y-5">
      {/* Stepper Indicator */}
      <div className="flex items-center justify-between gap-2 text-xs border-b border-[#D4CEC2] dark:border-[#343A35] pb-3 overflow-x-auto">
            {[
              { num: 1, label: '1. Upload CSV' },
              { num: 2, label: '2. Column & Vehicle Map' },
              { num: 3, label: '3. Preview & Validate' },
              { num: 4, label: '4. Batched Upload' },
            ].map((item) => (
              <span
                key={item.num}
                className={`whitespace-nowrap font-medium ${
                  step === item.num
                    ? 'text-[#C96F43] font-semibold'
                    : step > item.num
                    ? 'text-[#87968D]'
                    : 'text-[#555B55] dark:text-[#9FA6A0]'
                }`}
              >
                {item.label}
              </span>
            ))}
          </div>

      {/* Step 1: Upload */}
      {step === 1 && (
        <div className="space-y-4">
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setDragOver(true);
            }}
            onDragLeave={() => setDragOver(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDragOver(false);
              const file = e.dataTransfer.files?.[0];
              if (file) void handleFile(file);
            }}
            className={`rounded-xl border-2 border-dashed p-8 text-center transition-colors ${
              dragOver
                ? 'border-[#C96F43] bg-[#C96F43]/10'
                : 'border-[#D4CEC2] dark:border-[#343A35] bg-[#EBE7DF]/40 dark:bg-[#181A18]/40'
            }`}
          >
            <FileSpreadsheet className="w-8 h-8 text-[#87968D] mx-auto mb-3" />
            <p className="text-sm font-semibold text-[#1A1D1A] dark:text-[#F2EFE9]">
              Drop your Google Sheets or Tundra expense workbook (.csv) here
            </p>
            <p className="text-xs text-[#555B55] dark:text-[#9FA6A0] mt-1 mb-4 max-w-lg mx-auto">
              Automatically skips top summary rows, extracts Row #0 starting odometer baselines,
              handles Partial fill-up polarity, and ignores blank template rows.
            </p>
            <label className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-[#C96F43] hover:bg-[#B05B32] text-white text-xs font-semibold cursor-pointer transition-colors">
              <Upload className="w-4 h-4" />
              Choose CSV File
              <input
                type="file"
                accept=".csv,text/csv"
                className="sr-only"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) void handleFile(file);
                }}
              />
            </label>
          </div>

          {parseError && (
            <p role="alert" className="text-xs text-[#C96F43]">
              {parseError}
            </p>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#555B55] dark:text-[#9FA6A0]">
            <span>Need an example format?</span>
            <button
              type="button"
              onClick={downloadTemplate}
              className="inline-flex items-center gap-1.5 text-[#C96F43] hover:underline font-medium"
            >
              <Download className="w-3.5 h-3.5" />
              Download sample CSV template
            </button>
          </div>
        </div>
      )}

      {/* Step 2: Column & Vehicle Value Mapping */}
      {step === 2 && parsed && (
        <div className="space-y-5">
          {/* Smart Structure Detection Summary Banner */}
          <div className="rounded-lg border border-[#87968D]/50 bg-[#87968D]/10 p-3.5 space-y-2 text-xs">
            <div className="flex items-start gap-2">
              <Info className="w-4 h-4 text-[#87968D] shrink-0 mt-0.5" />
              <div className="space-y-1 min-w-0">
                <p className="font-semibold text-[#1A1D1A] dark:text-[#F2EFE9]">
                  {parsed.fileName} — {parsed.rows.length} transaction rows ready
                  {parsed.headerRowNumber > 1
                    ? ` (headers detected on row ${parsed.headerRowNumber})`
                    : ''}
                </p>
                <div className="flex flex-wrap gap-x-3 gap-y-1 text-[#555B55] dark:text-[#9FA6A0] font-mono tabular-nums">
                  {parsed.detectedVehicleHint && (
                    <span>
                      Title hint:{' '}
                      <strong className="font-sans text-[#1A1D1A] dark:text-[#F2EFE9]">
                        {parsed.detectedVehicleHint}
                      </strong>
                    </span>
                  )}
                  {parsed.detectedBaseline && (
                    <span>
                      Baseline anchor:{' '}
                      <strong className="text-[#1A1D1A] dark:text-[#F2EFE9]">
                        {parsed.detectedBaseline.odometer.toLocaleString()} km on{' '}
                        {parsed.detectedBaseline.date}
                      </strong>
                    </span>
                  )}
                  {parsed.skippedEmptyRows > 0 && (
                    <span>{parsed.skippedEmptyRows} blank template rows ignored</span>
                  )}
                </div>
                {parsed.ignoredComputedHeaders.length > 0 && (
                  <p className="text-[11px] text-[#555B55] dark:text-[#9FA6A0] pt-1">
                    Ignored pre-calculated columns (recomputed dynamically from raw odometer &amp; fuel):{' '}
                    <span className="font-mono text-[#1A1D1A] dark:text-[#F2EFE9]">
                      {parsed.ignoredComputedHeaders.join(', ')}
                    </span>
                  </p>
                )}
              </div>
            </div>

            {parsed.detectedBaseline && (
              <label className="flex items-center gap-2 pt-2 border-t border-[#87968D]/25 text-xs text-[#1A1D1A] dark:text-[#F2EFE9] cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={applyBaselineToVehicle}
                  onChange={(e) => setApplyBaselineToVehicle(e.target.checked)}
                  className="w-4 h-4 accent-[#C96F43] shrink-0"
                />
                <span>
                  Apply detected baseline ({parsed.detectedBaseline.odometer.toLocaleString()} km on{' '}
                  {parsed.detectedBaseline.date}) to{' '}
                  <strong>
                    {vehicleNameById.get(targetBaselineVehicleId) || 'target vehicle'}
                  </strong>{' '}
                  for accurate distance, days, and first fill-up L/100km
                </span>
              </label>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {FIELD_DEFINITIONS.map((field) => (
              <div key={field.key}>
                <div className="flex items-center justify-between gap-1 mb-1">
                  <label className="text-xs font-medium text-[#555B55] dark:text-[#9FA6A0]">
                    {field.label}
                    {field.required && <span className="text-[#C96F43] ml-0.5">*</span>}
                  </label>
                  {field.key === 'isFullTank' && partialInverted && (
                    <span className="text-[10px] font-medium text-[#C96F43]">
                      Inverted (No = Full)
                    </span>
                  )}
                </div>
                <select
                  value={mapping[field.key]}
                  onChange={(e) => {
                    if (field.key === 'vehicle') {
                      handleVehicleColumnChange(e.target.value);
                    } else {
                      setMapping((prev) => ({ ...prev, [field.key]: e.target.value }));
                    }
                  }}
                  className={selectClass}
                >
                  <option value="">— Not mapped —</option>
                  {parsed.headers.map((h) => (
                    <option key={h} value={h}>
                      {h}
                    </option>
                  ))}
                </select>
              </div>
            ))}
          </div>

          {/* Vehicle Value Mapper */}
          <div className="rounded-lg border border-[#D4CEC2] dark:border-[#343A35] bg-[#EBE7DF]/45 dark:bg-[#181A18]/50 p-4 space-y-3">
            <h4 className="text-xs font-semibold text-[#1A1D1A] dark:text-[#F2EFE9]">
              Vehicle Value Mapper
            </h4>
            {distinctCsvVehicles.length > 0 ? (
              <div className="space-y-2">
                <p className="text-xs text-[#555B55] dark:text-[#9FA6A0]">
                  Match each vehicle name found in your CSV to a RigStats vehicle:
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {distinctCsvVehicles.map((rawName) => (
                    <div
                      key={rawName}
                      className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 sm:gap-3 rounded-lg bg-[#F7F5F0] dark:bg-[#242825] border border-[#D4CEC2] dark:border-[#343A35] px-3 py-2.5"
                    >
                      <span className="text-xs font-mono truncate text-[#1A1D1A] dark:text-[#F2EFE9]">
                        &ldquo;{rawName}&rdquo;
                      </span>
                      <select
                        aria-label={`Map ${rawName} to vehicle`}
                        value={vehicleValueMap[rawName] || ''}
                        onChange={(e) =>
                          setVehicleValueMap((prev) => ({ ...prev, [rawName]: e.target.value }))
                        }
                        className="w-full sm:w-auto h-9 sm:h-8 rounded border border-[#D4CEC2] dark:border-[#343A35] bg-[#FFFFFF] dark:bg-[#1E211F] px-2 text-xs text-[#1A1D1A] dark:text-[#F2EFE9]"
                      >
                        <option value="">Skip / Unmapped</option>
                        {vehicles.map((v) => (
                          <option key={v.id} value={v.id}>
                            {v.name}
                          </option>
                        ))}
                      </select>
                    </div>
                  ))}
                </div>
              </div>
            ) : (
              <div className="flex flex-col sm:flex-row sm:items-center gap-2.5">
                <span className="text-xs text-[#555B55] dark:text-[#9FA6A0]">
                  No Vehicle column mapped — assign all imported rows to:
                </span>
                <select
                  value={defaultVehicleId}
                  onChange={(e) => setDefaultVehicleId(e.target.value)}
                  className="h-10 sm:h-9 rounded-lg border border-[#D4CEC2] dark:border-[#343A35] bg-[#FFFFFF] dark:bg-[#1E211F] px-3 text-xs text-[#1A1D1A] dark:text-[#F2EFE9]"
                >
                  {vehicles.map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.name}
                    </option>
                  ))}
                </select>
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
            <button
              type="button"
              onClick={resetWizard}
              className="min-h-[40px] inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-[#D4CEC2] dark:border-[#343A35] text-xs font-medium text-[#1A1D1A] dark:text-[#F2EFE9]"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              Back
            </button>
            <button
              type="button"
              onClick={goToPreview}
              disabled={!mapping.date}
              className="min-h-[40px] inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#C96F43] hover:bg-[#B05B32] disabled:opacity-50 text-white text-xs font-semibold"
            >
              Validate &amp; Preview
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* Step 3: Preview & Validation */}
      {step === 3 && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-mono tabular-nums">
            <div className="flex flex-wrap items-center gap-3">
              <span className="text-[#87968D] font-semibold">{stats.valid} valid</span>
              <span>·</span>
              <span className="text-[#C96F43] font-semibold">{stats.warning} warnings</span>
              {stats.estimatedOdometers > 0 && (
                <>
                  <span>·</span>
                  <span className="text-[#C96F43] font-semibold">
                    {stats.estimatedOdometers} est. odo
                  </span>
                </>
              )}
              {stats.anomalyRows > 0 && (
                <>
                  <span>·</span>
                  <span className="text-[#B8432E] dark:text-[#F07E68] font-semibold">
                    {stats.anomalyRows} fuel anomal{stats.anomalyRows === 1 ? 'y' : 'ies'}
                  </span>
                </>
              )}
              {stats.duplicates > 0 && (
                <>
                  <span>·</span>
                  <span className="text-[#C96F43] font-semibold">
                    {stats.skippedDuplicates}/{stats.duplicates} duplicates skipped
                  </span>
                </>
              )}
              <span>·</span>
              <span className="text-red-600 dark:text-red-400 font-semibold">
                {stats.error} errors (skipped)
              </span>
            </div>
            <span className="text-[#1A1D1A] dark:text-[#F2EFE9] font-semibold">
              {stats.selected} ready to import
            </span>
          </div>

          {stats.duplicates > 0 && (
            <div className="rounded-lg border border-[#C96F43]/40 bg-[#C96F43]/10 px-3.5 py-2.5 text-xs text-[#1A1D1A] dark:text-[#F2EFE9]">
              <strong className="text-[#C96F43]">
                {stats.duplicates} potential duplicate{stats.duplicates === 1 ? '' : 's'} detected
              </strong>{' '}
              and automatically unchecked to prevent double-importing. Check any row below if you
              intentionally want to import it anyway.
            </div>
          )}

          {(stats.estimatedOdometers > 0 || stats.anomalyRows > 0) && (
            <div className="rounded-lg border border-[#C96F43]/40 bg-[#C96F43]/8 px-3.5 py-2.5 text-xs text-[#1A1D1A] dark:text-[#F2EFE9] space-y-1">
              {stats.estimatedOdometers > 0 && (
                <p>
                  <strong className="text-[#C96F43]">
                    {stats.estimatedOdometers} fuel row
                    {stats.estimatedOdometers === 1 ? '' : 's'} had blank odometer readings
                  </strong>{' '}
                  — estimated automatically from neighboring entries. Click any{' '}
                  <span className="px-1 py-0.5 rounded bg-[#C96F43]/15 text-[#C96F43] font-semibold text-[10px]">
                    Est. Odometer
                  </span>{' '}
                  value below to override before importing.
                </p>
              )}
              {stats.anomalyRows > 0 && (
                <p>
                  <strong className="text-[#B8432E] dark:text-[#F07E68]">
                    {stats.anomalyRows} suspicious fuel row
                    {stats.anomalyRows === 1 ? '' : 's'} flagged
                  </strong>{' '}
                  against your combined household history (economy outliers, unit price outliers,
                  tank capacity, or odometer drops). Review diagnostics before committing.
                </p>
              )}
            </div>
          )}

          <div className="max-h-96 overflow-auto rounded-lg border border-[#D4CEC2] dark:border-[#343A35]">
            <table className="w-full min-w-[780px] text-left border-collapse text-xs">
              <thead className="sticky top-0 bg-[#EBE7DF] dark:bg-[#181A18] border-b border-[#D4CEC2] dark:border-[#343A35] text-[#555B55] dark:text-[#9FA6A0]">
                <tr>
                  <th className="py-2 px-2.5 w-10">Inc</th>
                  <th className="py-2 px-2.5">Row</th>
                  <th className="py-2 px-2.5">Status</th>
                  <th className="py-2 px-2.5">Date &amp; Time</th>
                  <th className="py-2 px-2.5">Vehicle</th>
                  <th className="py-2 px-2.5">Type</th>
                  <th className="py-2 px-2.5 text-right">Odo</th>
                  <th className="py-2 px-2.5 text-right">Total</th>
                  <th className="py-2 px-2.5">Diagnostics</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#D4CEC2]/70 dark:divide-[#343A35]/70">
                {validatedRows.slice(0, 150).map((row) => {
                  const rowAnomalies = anomaliesByRowIndex.get(row.rowIndex) || [];
                  const nonEstAnomalies = rowAnomalies.filter(
                    (a) => a.code !== 'odometer_estimated'
                  );
                  const hasErrorAnomaly = nonEstAnomalies.some((a) => a.severity === 'error');
                  const isEditingOdo = editingOdoRowIndex === row.rowIndex;

                  return (
                    <tr
                      key={row.rowIndex}
                      className={
                        row.status === 'error' || hasErrorAnomaly
                          ? 'bg-red-500/8'
                          : row.status === 'warning' || nonEstAnomalies.length > 0
                          ? 'bg-[#C96F43]/8'
                          : ''
                      }
                    >
                      <td className="py-2 px-2.5">
                        <input
                          type="checkbox"
                          disabled={!row.draft}
                          checked={row.include}
                          onChange={() => toggleRowInclude(row.rowIndex)}
                          className="w-4 h-4 accent-[#C96F43]"
                        />
                      </td>
                      <td className="py-2 px-2.5 font-mono tabular-nums text-[#555B55] dark:text-[#9FA6A0]">
                        #{row.rowIndex}
                      </td>
                      <td className="py-2 px-2.5 whitespace-nowrap">
                        {row.status === 'error' ? (
                          <span className="inline-flex items-center gap-1 text-red-600 dark:text-red-400 font-medium">
                            <AlertCircle className="w-3.5 h-3.5" />
                            Error
                          </span>
                        ) : nonEstAnomalies.length > 0 ? (
                          <span
                            title={nonEstAnomalies.map((a) => a.reason).join('\n')}
                            className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded border text-[10px] font-semibold ${
                              hasErrorAnomaly
                                ? 'border-[#B8432E]/45 bg-[#B8432E]/12 text-[#B8432E] dark:border-[#F07E68]/45 dark:bg-[#F07E68]/15 dark:text-[#F07E68]'
                                : 'border-[#C96F43]/45 bg-[#C96F43]/12 text-[#C96F43]'
                            }`}
                          >
                            <AlertTriangle className="w-3 h-3" />
                            Review ({nonEstAnomalies.length})
                          </span>
                        ) : row.status === 'warning' ? (
                          <span className="inline-flex items-center gap-1 text-[#C96F43] font-medium">
                            <AlertTriangle className="w-3.5 h-3.5" />
                            Warn
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-[#87968D] font-medium">
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            OK
                          </span>
                        )}
                      </td>
                      <td className="py-2 px-2.5 font-mono tabular-nums whitespace-nowrap">
                        {row.draft?.date || '—'}
                        {row.draft?.time ? ` ${row.draft.time}` : ''}
                      </td>
                      <td className="py-2 px-2.5 whitespace-nowrap">
                        {row.draft ? vehicleNameById.get(row.draft.vehicleId) || '—' : '—'}
                      </td>
                      <td className="py-2 px-2.5 capitalize whitespace-nowrap">
                        {row.draft?.type || '—'}
                        {row.draft?.type === 'fuel' && row.draft.isFullTank === false && (
                          <span className="text-[#C96F43] normal-case"> · Partial</span>
                        )}
                        {row.draft?.towing && (
                          <span className="text-[#C96F43] normal-case"> · Tow</span>
                        )}
                      </td>
                      <td className="py-2 px-2.5 text-right font-mono tabular-nums whitespace-nowrap">
                        {!row.draft ? (
                          '—'
                        ) : isEditingOdo ? (
                          <div className="inline-flex items-center justify-end gap-1">
                            <input
                              type="number"
                              min="0"
                              step="1"
                              autoFocus
                              value={editingOdoValue}
                              onChange={(e) => setEditingOdoValue(e.target.value)}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') {
                                  e.preventDefault();
                                  handleSaveOverrideOdometer(row.rowIndex);
                                } else if (e.key === 'Escape') {
                                  setEditingOdoRowIndex(null);
                                  setEditingOdoValue('');
                                }
                              }}
                              aria-label={`Override odometer for row ${row.rowIndex}`}
                              className="w-20 h-7 px-1.5 rounded border border-[#C96F43] bg-[#FFFFFF] dark:bg-[#1E211F] text-right text-xs font-mono text-[#1A1D1A] dark:text-[#F2EFE9]"
                            />
                            <button
                              type="button"
                              onClick={() => handleSaveOverrideOdometer(row.rowIndex)}
                              className="px-1.5 py-0.5 rounded bg-[#C96F43] text-white font-sans text-[10px] font-semibold"
                            >
                              Set
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setEditingOdoRowIndex(null);
                                setEditingOdoValue('');
                              }}
                              className="px-1 py-0.5 rounded border border-[#D4CEC2] dark:border-[#343A35] font-sans text-[10px]"
                            >
                              ×
                            </button>
                          </div>
                        ) : row.draft.odometerEstimated ? (
                          <button
                            type="button"
                            onClick={() => {
                              setEditingOdoRowIndex(row.rowIndex);
                              setEditingOdoValue(
                                row.draft && row.draft.odometer > 0
                                  ? String(row.draft.odometer)
                                  : ''
                              );
                            }}
                            title="Estimated odometer — click to override with actual reading"
                            className="inline-flex items-center justify-end gap-1 hover:underline"
                          >
                            <span className="text-[#C96F43]">
                              {row.draft.odometer > 0
                                ? `~${row.draft.odometer.toLocaleString()}`
                                : 'Blank'}
                            </span>
                            <span className="px-1 py-0.5 rounded bg-[#C96F43]/15 border border-[#C96F43]/35 text-[#C96F43] font-sans text-[9px] font-semibold leading-none">
                              Est. Odometer
                            </span>
                          </button>
                        ) : (
                          row.draft.odometer.toLocaleString()
                        )}
                      </td>
                      <td className="py-2 px-2.5 text-right font-mono tabular-nums font-semibold whitespace-nowrap">
                        {row.draft
                          ? formatCurrency(row.draft.totalCost, row.draft.currency || 'CAD')
                          : '—'}
                      </td>
                      <td className="py-2 px-2.5 text-[11px] text-[#555B55] dark:text-[#9FA6A0] space-y-1">
                        <div>
                          {row.messages.length > 0
                            ? row.messages.join(' · ')
                            : nonEstAnomalies.length === 0
                            ? 'Ready'
                            : null}
                        </div>
                        {nonEstAnomalies.length > 0 && (
                          <div className="space-y-0.5">
                            {nonEstAnomalies.map((flag) => (
                              <div
                                key={`${flag.code}-${flag.reason}`}
                                className={
                                  flag.severity === 'error'
                                    ? 'text-[#B8432E] dark:text-[#F07E68]'
                                    : 'text-[#C96F43]'
                                }
                              >
                                <span className="font-semibold">{flag.label}:</span> {flag.reason}
                              </div>
                            ))}
                          </div>
                        )}
                        {row.duplicateMatch?.existingExpense && (
                          <div className="mt-1 font-mono text-[10px] text-[#C96F43]">
                            Existing: {row.duplicateMatch.existingExpense.date} ·{' '}
                            {row.duplicateMatch.existingExpense.odometer.toLocaleString()} km ·{' '}
                            {formatCurrency(
                              row.duplicateMatch.existingExpense.totalCost,
                              row.duplicateMatch.existingExpense.currency || 'CAD'
                            )}
                            {row.duplicateMatch.existingExpense.vendor
                              ? ` · ${row.duplicateMatch.existingExpense.vendor}`
                              : ''}
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          {validatedRows.length > 150 && (
            <p className="text-[11px] text-[#555B55] dark:text-[#9FA6A0]">
              Showing first 150 of {validatedRows.length} rows. All {stats.selected} selected rows
              will be uploaded.
            </p>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
            <button
              type="button"
              onClick={() => setStep(2)}
              className="min-h-[40px] inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-[#D4CEC2] dark:border-[#343A35] text-xs font-medium text-[#1A1D1A] dark:text-[#F2EFE9]"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              Adjust Mapping
            </button>
            <button
              type="button"
              disabled={stats.selected === 0}
              onClick={() => void handleRunImport()}
              className="min-h-[40px] inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#C96F43] hover:bg-[#B05B32] disabled:opacity-50 text-white text-xs font-semibold"
            >
              Import {stats.selected} Rows (50/batch)
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* Step 4: Batched Upload Progress */}
      {step === 4 && (
        <div className="space-y-4 py-4">
          <div className="space-y-2">
            <div className="flex items-center justify-between text-xs font-mono tabular-nums">
              <span className="font-medium text-[#1A1D1A] dark:text-[#F2EFE9]">
                {importing
                  ? 'Uploading chunked batches (50 rows/batch)…'
                  : importError
                  ? 'Import interrupted'
                  : 'Import complete'}
              </span>
              <span>
                {progress.completed} / {progress.total}
              </span>
            </div>
            <div className="h-2.5 w-full rounded-full bg-[#E3DED4] dark:bg-[#1E211F] overflow-hidden">
              <div
                className="h-full bg-[#C96F43] transition-all duration-200"
                style={{
                  width: `${
                    progress.total > 0 ? Math.round((progress.completed / progress.total) * 100) : 0
                  }%`,
                }}
              />
            </div>
          </div>

          {importError && (
            <div className="rounded-lg border border-[#C96F43] bg-[#C96F43]/10 p-3 text-xs text-[#C96F43]">
              {importError}
            </div>
          )}

          {importDoneCount !== null && !importing && (
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-lg border border-[#87968D] bg-[#87968D]/15 p-4">
              <div className="flex items-start gap-2.5 text-sm text-[#1A1D1A] dark:text-[#F2EFE9]">
                <CheckCircle2 className="w-5 h-5 text-[#87968D] shrink-0 mt-0.5" />
                <div className="space-y-1">
                  <p>
                    Successfully migrated <strong className="font-mono">{importDoneCount}</strong>{' '}
                    historical entries into RigStats.
                  </p>
                  {baselineAppliedNotice && (
                    <p className="text-xs text-[#555B55] dark:text-[#9FA6A0]">
                      {baselineAppliedNotice}
                    </p>
                  )}
                </div>
              </div>
              <button
                type="button"
                onClick={resetWizard}
                className="min-h-[40px] sm:min-h-[36px] self-start sm:self-auto px-3.5 py-2 rounded-lg bg-[#87968D] hover:bg-[#697870] text-white text-xs font-medium whitespace-nowrap"
              >
                Import Another CSV
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
