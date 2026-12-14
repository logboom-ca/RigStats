import React, { useMemo, useState } from 'react';
import {
  Caravan,
  Check,
  Edit3,
  FileText,
  Fuel,
  Loader2,
  Paperclip,
  Plus,
  Search,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  Truck,
  Wrench,
  X,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import {
  countPopulatedSpecs,
  getFleetSpecPreviewItems,
  parseVehicleSpecs,
  serializeVehicleSpecs,
} from '../data/vehicleSpecs';
import {
  decodeVinLookup,
  isValidVin,
  normalizeVinInput,
  type DecodedVinSpecs,
} from '../services/nhtsaClient';
import { formatApiErrorMessage } from '../services/apiClient';
import {
  CURRENCY_CODES,
  FUEL_GRADES,
  TRAILER_TYPES,
  getTrailerTypeLabel,
  type Attachment,
  type CurrencyCode,
  type Expense,
  type FuelGrade,
  type TrailerType,
  type Vehicle,
  type VehicleDraft,
  type VehicleType,
} from '../types';
import {
  calculateTrailerMileage,
  calculateVehicleMileageBreakdown,
  formatNumber,
  getEffectiveAssetOdometer,
  getLatestOdometer,
  getVehicleInsuranceExpiry,
} from '../utils/calculations';
import { ViewLoadingSkeleton } from './ViewLoadingSkeleton';
import { RecallsDrawer } from '../features/fleet/RecallsDrawer';
import { TrailerMileageHistoryPanel } from './TrailerMileageHistoryPanel';

const ReceiptViewerModal = React.lazy(() =>
  import('./ReceiptViewerModal').then((m) => ({ default: m.ReceiptViewerModal }))
);
const VehicleSpecsPanel = React.lazy(() =>
  import('./VehicleSpecsPanel').then((m) => ({ default: m.VehicleSpecsPanel }))
);

const COLOR_SWATCHES = ['#87968D', '#C96F43', '#5C6B63', '#4B6B7A', '#A89F91', '#3B423D'];

interface AssetFormState {
  vehicleType: VehicleType;
  trailerType: TrailerType;
  name: string;
  year: string;
  make: string;
  model: string;
  fuelType: FuelGrade;
  fuelTankCapacityLitres: string;
  color: string;
  initialOdometer: string;
  initialOdometerDate: string;
  purchaseDate: string;
  purchasePrice: string;
  purchaseCurrency: CurrencyCode;
  purchaseDealer: string;
  vin: string;
  licensePlate: string;
  isActive: boolean;
}

const emptyAssetForm = (vehicleType: VehicleType = 'vehicle'): AssetFormState => ({
  vehicleType,
  trailerType: 'travel',
  name: '',
  year: String(new Date().getFullYear()),
  make: '',
  model: '',
  fuelType: 'Regular',
  fuelTankCapacityLitres: vehicleType === 'vehicle' ? '85' : '',
  color: vehicleType === 'trailer' ? '#A89F91' : '#87968D',
  initialOdometer: '0',
  initialOdometerDate: new Date().toISOString().slice(0, 10),
  purchaseDate: '',
  purchasePrice: '',
  purchaseCurrency: 'CAD',
  purchaseDealer: '',
  vin: '',
  licensePlate: '',
  isActive: true,
});

function vehicleToFormState(v: Vehicle): AssetFormState {
  return {
    vehicleType: v.vehicleType === 'trailer' ? 'trailer' : 'vehicle',
    trailerType: v.trailerType || 'travel',
    name: v.name,
    year: String(v.year),
    make: v.make,
    model: v.model,
    fuelType: v.fuelType || 'Regular',
    fuelTankCapacityLitres:
      typeof v.fuelTankCapacityLitres === 'number' ? String(v.fuelTankCapacityLitres) : '',
    color: v.color || '#87968D',
    initialOdometer: String(v.initialOdometer || 0),
    initialOdometerDate: v.initialOdometerDate || '',
    purchaseDate: v.purchaseDate || '',
    purchasePrice: typeof v.purchasePrice === 'number' ? String(v.purchasePrice) : '',
    purchaseCurrency: v.purchaseCurrency || 'CAD',
    purchaseDealer: v.purchaseDealer || '',
    vin: v.vin || '',
    licensePlate: v.licensePlate || '',
    isActive: v.isActive,
  };
}

interface FleetViewProps {
  onOpenVehicleSpecs?: (vehicleId: string) => void;
  onOpenTrip?: (tripId: string) => void;
  onEditExpense?: (expense: Expense) => void;
}

export const FleetView: React.FC<FleetViewProps> = ({
  onOpenVehicleSpecs,
  onOpenTrip,
  onEditExpense,
}) => {
  const {
    vehicles,
    motorizedVehicles,
    trailers,
    activeVehicleId,
    requestVehicleSwitch,
    expenses,
    trips,
    tireEvents,
    vehicleIssues,
    profile,
    driverDisplayName,
    addVehicle,
    editVehicle,
    removeVehicle,
    addVehicleIssue,
    getEntityAttachments,
    uploadAttachment,
    deleteAttachment,
  } = useApp();

  const [formOpen, setFormOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState<AssetFormState>(() => emptyAssetForm('vehicle'));
  const [saving, setSaving] = useState(false);
  const [vinDecoding, setVinDecoding] = useState(false);
  const [vinDecodeStatus, setVinDecodeStatus] = useState<{
    kind: 'success' | 'error';
    text: string;
  } | null>(null);
  const [pendingDecodedSpecs, setPendingDecodedSpecs] = useState<DecodedVinSpecs | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [viewingEntity, setViewingEntity] = useState<{ title: string; entityId: string } | null>(
    null
  );
  const [specsDrawerVehicleId, setSpecsDrawerVehicleId] = useState<string | null>(null);
  const [recallsDrawerAssetId, setRecallsDrawerAssetId] = useState<string | null>(null);

  const specsDrawerVehicle = useMemo(
    () => (specsDrawerVehicleId ? vehicles.find((v) => v.id === specsDrawerVehicleId) || null : null),
    [vehicles, specsDrawerVehicleId]
  );

  const recallsDrawerAsset = useMemo(
    () => (recallsDrawerAssetId ? vehicles.find((v) => v.id === recallsDrawerAssetId) || null : null),
    [vehicles, recallsDrawerAssetId]
  );

  const vehicleBreakdowns = useMemo(() => {
    const map = new Map<string, ReturnType<typeof calculateVehicleMileageBreakdown>>();
    for (const v of motorizedVehicles) {
      map.set(v.id, calculateVehicleMileageBreakdown(v, trips, expenses));
    }
    return map;
  }, [motorizedVehicles, expenses, trips]);

  const trailerSummaries = useMemo(() => {
    const map = new Map<string, ReturnType<typeof calculateTrailerMileage>>();
    for (const tr of trailers) {
      map.set(tr.id, calculateTrailerMileage(tr.id, trips, expenses, motorizedVehicles, tr));
    }
    return map;
  }, [trailers, trips, expenses, motorizedVehicles]);

  const insuranceExpiryByAsset = useMemo(() => {
    const map = new Map<string, ReturnType<typeof getVehicleInsuranceExpiry>>();
    for (const asset of vehicles) {
      map.set(asset.id, getVehicleInsuranceExpiry(asset.id, expenses));
    }
    return map;
  }, [vehicles, expenses]);

  const openAdd = (vehicleType: VehicleType) => {
    setEditingId(null);
    setForm(emptyAssetForm(vehicleType));
    setVinDecodeStatus(null);
    setPendingDecodedSpecs(null);
    setFormOpen(true);
  };

  const openEdit = (asset: Vehicle) => {
    setEditingId(asset.id);
    setForm(vehicleToFormState(asset));
    setVinDecodeStatus(null);
    setPendingDecodedSpecs(null);
    setFormOpen(true);
  };

  const handleDecodeVin = async () => {
    const cleanVin = normalizeVinInput(form.vin);
    if (!isValidVin(cleanVin)) {
      setVinDecodeStatus({
        kind: 'error',
        text: 'Enter a valid 17-character VIN (letters and numbers, excluding I, O, and Q).',
      });
      return;
    }

    setVinDecoding(true);
    setVinDecodeStatus(null);
    try {
      const decoded = await decodeVinLookup(cleanVin, profile.householdPin);
      const filledFields: string[] = [];
      const currentYearStr = String(new Date().getFullYear());

      setForm((prev) => {
        const next = { ...prev, vin: cleanVin };
        // Populate year only if blank or untouched default current year on a new asset
        if (
          decoded.year &&
          (!prev.year.trim() || (!editingId && prev.year === currentYearStr && String(decoded.year) !== currentYearStr))
        ) {
          next.year = String(decoded.year);
          filledFields.push('Year');
        }
        if (decoded.make && !prev.make.trim()) {
          next.make = decoded.make;
          filledFields.push('Make');
        }
        if (decoded.model && !prev.model.trim()) {
          next.model = decoded.trim ? `${decoded.model} ${decoded.trim}`.trim() : decoded.model;
          filledFields.push('Model');
        }
        if (
          prev.vehicleType === 'vehicle' &&
          decoded.fuelTypePrimary &&
          !editingId &&
          prev.fuelType === 'Regular' &&
          /diesel/i.test(decoded.fuelTypePrimary)
        ) {
          next.fuelType = 'Diesel';
          filledFields.push('Fuel Grade');
        }
        return next;
      });

      const engineParts = [
        decoded.engineDisplacementL ? `${decoded.engineDisplacementL}L` : null,
        decoded.engineCylinders ? `${decoded.engineCylinders}-cyl` : null,
        decoded.engineModel || null,
        decoded.driveType || null,
        decoded.transmissionStyle || null,
      ].filter(Boolean);

      if (engineParts.length > 0 || decoded.gvwr) {
        setPendingDecodedSpecs(decoded);
        filledFields.push('Engine/Drivetrain Specs');
      }

      const headline = [decoded.year, decoded.make, decoded.model].filter(Boolean).join(' ');
      if (filledFields.length > 0) {
        setVinDecodeStatus({
          kind: 'success',
          text: `${headline ? `Decoded ${headline}. ` : ''}Populated empty fields: ${filledFields.join(', ')}.`,
        });
      } else if (headline) {
        setVinDecodeStatus({
          kind: 'success',
          text: `Decoded ${headline}. Existing fields were preserved.`,
        });
      } else {
        setVinDecodeStatus({
          kind: 'error',
          text: decoded.errorText || 'VIN decoded, but NHTSA returned no vehicle metadata for this serial.',
        });
      }
    } catch (err) {
      setVinDecodeStatus({
        kind: 'error',
        text: formatApiErrorMessage(err, 'Unable to decode VIN right now.'),
      });
    } finally {
      setVinDecoding(false);
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.name.trim()) return;
    setSaving(true);
    try {
      const tankNum =
        form.vehicleType === 'vehicle' && form.fuelTankCapacityLitres.trim()
          ? Number(form.fuelTankCapacityLitres)
          : undefined;
      const priceNum = form.purchasePrice.trim() ? Number(form.purchasePrice) : undefined;
      // Merge decoded engine/drivetrain specs without overwriting existing user-entered specs
      const existingAsset = editingId ? vehicles.find((v) => v.id === editingId) : undefined;
      let mergedSpecsJson = existingAsset?.specsJson;
      if (pendingDecodedSpecs) {
        const specsData = parseVehicleSpecs(existingAsset?.specsJson);
        const addCustomIfMissing = (id: string, label: string, value: string | null) => {
          if (!value) return;
          const exists = specsData.customSpecs.some(
            (c) => c.id === id || c.label.toLowerCase() === label.toLowerCase()
          );
          if (!exists) {
            specsData.customSpecs.push({
              id,
              label,
              value,
              category: 'Engine & Drivetrain (VIN)',
            });
          }
        };
        const engineSummary = [
          pendingDecodedSpecs.engineDisplacementL
            ? `${pendingDecodedSpecs.engineDisplacementL}L`
            : null,
          pendingDecodedSpecs.engineCylinders
            ? `${pendingDecodedSpecs.engineCylinders}-Cyl`
            : null,
          pendingDecodedSpecs.engineModel || null,
        ]
          .filter(Boolean)
          .join(' ');
        addCustomIfMissing('vin-engine', 'Engine', engineSummary || null);
        addCustomIfMissing('vin-drivetrain', 'Drivetrain', pendingDecodedSpecs.driveType);
        addCustomIfMissing(
          'vin-transmission',
          'Transmission',
          pendingDecodedSpecs.transmissionStyle
        );
        if (form.vehicleType === 'trailer' && pendingDecodedSpecs.gvwr && !specsData.fields.gvwrDryWeight) {
          specsData.fields.gvwrDryWeight = pendingDecodedSpecs.gvwr;
        }
        mergedSpecsJson = serializeVehicleSpecs(specsData);
      }

      const draft: VehicleDraft = {
        vehicleType: form.vehicleType,
        trailerType: form.vehicleType === 'trailer' ? form.trailerType : undefined,
        name: form.name.trim(),
        year: Math.max(1950, Math.min(2040, Number(form.year) || new Date().getFullYear())),
        make: form.make.trim(),
        model: form.model.trim(),
        fuelType: form.vehicleType === 'trailer' ? 'Regular' : form.fuelType,
        fuelTankCapacityLitres:
          tankNum !== undefined && Number.isFinite(tankNum) && tankNum > 0 ? tankNum : undefined,
        color: form.color,
        initialOdometer: Math.max(0, Math.round(Number(form.initialOdometer) || 0)),
        initialOdometerDate: form.initialOdometerDate.trim() || undefined,
        purchaseDate: form.purchaseDate.trim() || undefined,
        purchasePrice:
          priceNum !== undefined && Number.isFinite(priceNum) && priceNum >= 0
            ? priceNum
            : undefined,
        purchaseCurrency: form.purchaseCurrency,
        purchaseDealer: form.purchaseDealer.trim() || undefined,
        vin: form.vin.trim().toUpperCase() || undefined,
        licensePlate: form.licensePlate.trim().toUpperCase() || undefined,
        ...(mergedSpecsJson ? { specsJson: mergedSpecsJson } : {}),
        isActive: form.isActive,
      };

      if (editingId) {
        await editVehicle(editingId, draft);
      } else {
        await addVehicle(draft);
      }
      setFormOpen(false);
      setEditingId(null);
      setPendingDecodedSpecs(null);
      setVinDecodeStatus(null);
    } finally {
      setSaving(false);
    }
  };

  const handleUploadDoc = async (vehicleId: string, files: FileList | null) => {
    if (!files || files.length === 0) return;
    for (const file of Array.from(files)) {
      try {
        await uploadAttachment('vehicle', vehicleId, file);
      } catch {
        // uploadAttachment already surfaced the validation error toast
      }
    }
  };

  const renderAttachmentStrip = (asset: Vehicle, atts: Attachment[]) => (
    <div className="pt-3 border-t border-[#D4CEC2] dark:border-[#343A35] flex flex-wrap items-center justify-between gap-2">
      <div className="flex items-center gap-2 min-w-0">
        <Paperclip className="w-3.5 h-3.5 text-[#87968D] shrink-0" />
        {atts.length === 0 ? (
          <span className="text-[11px] text-[#555B55] dark:text-[#9FA6A0]">
            No registration / insurance docs
          </span>
        ) : (
          <button
            type="button"
            onClick={() => setViewingEntity({ title: asset.name, entityId: asset.id })}
            className="text-xs font-semibold text-[#C96F43] hover:underline truncate"
          >
            {atts.length} document{atts.length === 1 ? '' : 's'} attached
          </button>
        )}
      </div>

      <label className="min-h-[34px] inline-flex items-center gap-1.5 px-2.5 rounded-lg border border-[#D4CEC2] dark:border-[#343A35] text-[11px] font-semibold text-[#1A1D1A] dark:text-[#F2EFE9] hover:bg-[#EBE7DF] dark:hover:bg-[#181A18] cursor-pointer transition-colors">
        <FileText className="w-3.5 h-3.5 text-[#87968D]" />
        Add Doc
        <input
          type="file"
          accept="image/*,application/pdf"
          multiple
          className="hidden"
          onChange={(e) => {
            void handleUploadDoc(asset.id, e.target.files);
            e.target.value = '';
          }}
        />
      </label>
    </div>
  );

  const renderSpecStrip = (asset: Vehicle) => {
    const previewItems = getFleetSpecPreviewItems(asset);
    const totalSpecs = countPopulatedSpecs(asset.specsJson);
    const hasNotes = Boolean((asset.notes || '').trim());

    return (
      <div className="pt-3 border-t border-[#D4CEC2] dark:border-[#343A35] flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0 flex-1">
          <Wrench className="w-3.5 h-3.5 text-[#87968D] shrink-0" />
          {previewItems.length > 0 ? (
            <p className="text-[11px] font-mono tabular-nums text-[#555B55] dark:text-[#9FA6A0] truncate">
              {previewItems.map((item, idx) => (
                <React.Fragment key={item.label}>
                  {idx > 0 && <span className="mx-1.5 text-[#87968D]">·</span>}
                  <span>{item.label}: </span>
                  <span className="font-semibold text-[#1A1D1A] dark:text-[#F2EFE9]">
                    {item.value}
                  </span>
                </React.Fragment>
              ))}
            </p>
          ) : hasNotes ? (
            <span className="text-[11px] text-[#555B55] dark:text-[#9FA6A0] truncate">
              Rig notes saved · add fluids, filters &amp; torque specs
            </span>
          ) : (
            <span className="text-[11px] text-[#555B55] dark:text-[#9FA6A0] truncate">
              No part numbers or torque specs recorded yet
            </span>
          )}
        </div>

        <button
          type="button"
          onClick={() => setSpecsDrawerVehicleId(asset.id)}
          className="min-h-[34px] inline-flex items-center gap-1.5 px-2.5 rounded-lg border border-[#D4CEC2] dark:border-[#343A35] text-[11px] font-semibold text-[#1A1D1A] dark:text-[#F2EFE9] hover:border-[#C96F43] hover:text-[#C96F43] whitespace-nowrap shrink-0 transition-colors"
        >
          <Wrench className="w-3.5 h-3.5 text-[#87968D]" />
          <span>Specs &amp; Notes</span>
          {totalSpecs > 0 && (
            <span className="font-mono tabular-nums text-[#87968D]">({totalSpecs})</span>
          )}
        </button>
      </div>
    );
  };

  return (
    <div className="space-y-6">
      <div className={`space-y-6 ${specsDrawerVehicle ? 'print:hidden' : ''}`}>
      {/* Header Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="font-display text-xl sm:text-2xl font-bold tracking-tight text-[#1A1D1A] dark:text-[#F2EFE9]">
            Household Fleet
          </h1>
          <p className="text-xs sm:text-sm text-[#555B55] dark:text-[#9FA6A0] mt-0.5">
            Manage motorized vehicles, towable trailers, fuel tank capacities, mileage totals, and registration documents.
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => openAdd('trailer')}
            className="min-h-[44px] inline-flex items-center gap-1.5 px-3.5 rounded-lg border border-[#D4CEC2] dark:border-[#343A35] bg-[#F7F5F0] dark:bg-[#242825] hover:bg-[#EBE7DF] dark:hover:bg-[#181A18] text-xs font-semibold text-[#1A1D1A] dark:text-[#F2EFE9] transition-colors"
          >
            <Caravan className="w-4 h-4 text-[#87968D]" />
            Add Trailer
          </button>
          <button
            type="button"
            onClick={() => openAdd('vehicle')}
            className="min-h-[44px] inline-flex items-center gap-1.5 px-4 rounded-lg bg-[#C96F43] hover:bg-[#B05B32] text-white text-xs font-semibold transition-colors"
          >
            <Plus className="w-4 h-4" />
            Add Vehicle
          </button>
        </div>
      </div>

      {/* Add / Edit Fleet Asset Form */}
      {formOpen && (
        <form
          onSubmit={handleSave}
          className="rounded-xl border border-[#D4CEC2] dark:border-[#343A35] bg-[#F7F5F0] dark:bg-[#242825] p-5 space-y-4"
        >
          <div className="flex items-center justify-between gap-2 pb-2 border-b border-[#D4CEC2] dark:border-[#343A35]">
            <h2 className="font-display text-base font-bold text-[#1A1D1A] dark:text-[#F2EFE9]">
              {editingId
                ? `Edit ${form.vehicleType === 'trailer' ? 'Trailer' : 'Vehicle'}`
                : `New ${form.vehicleType === 'trailer' ? 'Trailer' : 'Vehicle'}`}
            </h2>
            <button
              type="button"
              onClick={() => setFormOpen(false)}
              className="p-1.5 rounded-lg text-[#555B55] dark:text-[#9FA6A0] hover:bg-[#EBE7DF] dark:hover:bg-[#181A18]"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {/* Asset Type Toggle */}
          <div className="grid grid-cols-2 gap-2 max-w-sm">
            {(['vehicle', 'trailer'] as const).map((t) => (
              <button
                key={t}
                type="button"
                onClick={() => setForm((f) => ({ ...f, vehicleType: t }))}
                className={`min-h-[42px] inline-flex items-center justify-center gap-2 rounded-lg border text-xs font-semibold transition-colors ${
                  form.vehicleType === t
                    ? 'border-[#C96F43] bg-[#C96F43]/15 text-[#C96F43]'
                    : 'border-[#D4CEC2] dark:border-[#343A35] text-[#555B55] dark:text-[#9FA6A0]'
                }`}
              >
                {t === 'vehicle' ? <Truck className="w-4 h-4" /> : <Caravan className="w-4 h-4" />}
                {t === 'vehicle' ? 'Motorized Vehicle' : 'Trailer / Camper'}
              </button>
            ))}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
            <label className="block sm:col-span-2">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-[#555B55] dark:text-[#9FA6A0]">
                Display Name *
              </span>
              <input
                type="text"
                required
                placeholder={form.vehicleType === 'trailer' ? 'e.g., 2024 Escape 19' : 'e.g., 2026 Toyota Tundra'}
                value={form.name}
                onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
                className="mt-1 w-full h-11 px-3 rounded-lg border border-[#D4CEC2] dark:border-[#343A35] bg-[#EBE7DF]/50 dark:bg-[#181A18] text-sm"
              />
            </label>

            <label className="block">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-[#555B55] dark:text-[#9FA6A0]">
                Year
              </span>
              <input
                type="number"
                min={1950}
                max={2040}
                value={form.year}
                onChange={(e) => setForm((f) => ({ ...f, year: e.target.value }))}
                className="mt-1 w-full h-11 px-3 rounded-lg border border-[#D4CEC2] dark:border-[#343A35] bg-[#EBE7DF]/50 dark:bg-[#181A18] text-sm font-mono tabular-nums"
              />
            </label>

            <label className="block">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-[#555B55] dark:text-[#9FA6A0]">
                Make
              </span>
              <input
                type="text"
                placeholder={form.vehicleType === 'trailer' ? 'Escape' : 'Toyota'}
                value={form.make}
                onChange={(e) => setForm((f) => ({ ...f, make: e.target.value }))}
                className="mt-1 w-full h-11 px-3 rounded-lg border border-[#D4CEC2] dark:border-[#343A35] bg-[#EBE7DF]/50 dark:bg-[#181A18] text-sm"
              />
            </label>

            <label className="block">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-[#555B55] dark:text-[#9FA6A0]">
                Model / Trim
              </span>
              <input
                type="text"
                placeholder={form.vehicleType === 'trailer' ? '19 Travel Trailer' : 'Tundra Limited'}
                value={form.model}
                onChange={(e) => setForm((f) => ({ ...f, model: e.target.value }))}
                className="mt-1 w-full h-11 px-3 rounded-lg border border-[#D4CEC2] dark:border-[#343A35] bg-[#EBE7DF]/50 dark:bg-[#181A18] text-sm"
              />
            </label>

            {form.vehicleType === 'vehicle' && (
              <>
                <label className="block">
                  <span className="text-[11px] font-semibold uppercase tracking-wider text-[#555B55] dark:text-[#9FA6A0]">
                    Fuel Grade
                  </span>
                  <select
                    value={form.fuelType}
                    onChange={(e) => setForm((f) => ({ ...f, fuelType: e.target.value as FuelGrade }))}
                    className="mt-1 w-full h-11 px-3 rounded-lg border border-[#D4CEC2] dark:border-[#343A35] bg-[#EBE7DF]/50 dark:bg-[#181A18] text-sm"
                  >
                    {FUEL_GRADES.map((g) => (
                      <option key={g} value={g}>
                        {g}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="block">
                  <span className="text-[11px] font-semibold uppercase tracking-wider text-[#555B55] dark:text-[#9FA6A0]">
                    Fuel Tank Capacity (L)
                  </span>
                  <input
                    type="number"
                    step="0.5"
                    min="0"
                    placeholder="e.g., 122"
                    value={form.fuelTankCapacityLitres}
                    onChange={(e) =>
                      setForm((f) => ({ ...f, fuelTankCapacityLitres: e.target.value }))
                    }
                    className="mt-1 w-full h-11 px-3 rounded-lg border border-[#D4CEC2] dark:border-[#343A35] bg-[#EBE7DF]/50 dark:bg-[#181A18] text-sm font-mono tabular-nums"
                  />
                </label>
              </>
            )}

            {form.vehicleType === 'trailer' && (
              <label className="block">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-[#555B55] dark:text-[#9FA6A0]">
                  Trailer Type
                </span>
                <select
                  value={form.trailerType}
                  onChange={(e) =>
                    setForm((f) => ({ ...f, trailerType: e.target.value as TrailerType }))
                  }
                  className="mt-1 w-full h-11 px-3 rounded-lg border border-[#D4CEC2] dark:border-[#343A35] bg-[#EBE7DF]/50 dark:bg-[#181A18] text-sm"
                >
                  {TRAILER_TYPES.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.label}
                    </option>
                  ))}
                </select>
              </label>
            )}

            <label className="block">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-[#555B55] dark:text-[#9FA6A0]">
                {form.vehicleType === 'trailer' ? 'Prior Mileage (km)' : 'Baseline Odometer (km)'}
              </span>
              <input
                type="number"
                min="0"
                value={form.initialOdometer}
                onChange={(e) => setForm((f) => ({ ...f, initialOdometer: e.target.value }))}
                className="mt-1 w-full h-11 px-3 rounded-lg border border-[#D4CEC2] dark:border-[#343A35] bg-[#EBE7DF]/50 dark:bg-[#181A18] text-sm font-mono tabular-nums"
              />
            </label>

            <label className="block">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-[#555B55] dark:text-[#9FA6A0]">
                License Plate
              </span>
              <input
                type="text"
                placeholder="Optional"
                value={form.licensePlate}
                onChange={(e) => setForm((f) => ({ ...f, licensePlate: e.target.value }))}
                className="mt-1 w-full h-11 px-3 rounded-lg border border-[#D4CEC2] dark:border-[#343A35] bg-[#EBE7DF]/50 dark:bg-[#181A18] text-sm font-mono uppercase"
              />
            </label>

            <div className="block sm:col-span-2">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-[#555B55] dark:text-[#9FA6A0]">
                VIN / Serial
              </span>
              <div className="mt-1 flex items-center gap-2">
                <input
                  type="text"
                  aria-label="VIN or Serial Number"
                  placeholder="17-character VIN (Optional)"
                  maxLength={24}
                  value={form.vin}
                  onChange={(e) => {
                    setForm((f) => ({ ...f, vin: e.target.value }));
                    if (vinDecodeStatus) setVinDecodeStatus(null);
                  }}
                  className="flex-1 min-w-0 h-11 px-3 rounded-lg border border-[#D4CEC2] dark:border-[#343A35] bg-[#EBE7DF]/50 dark:bg-[#181A18] text-sm font-mono uppercase"
                />
                <button
                  type="button"
                  onClick={() => void handleDecodeVin()}
                  disabled={vinDecoding || normalizeVinInput(form.vin).length < 17}
                  className="min-h-[44px] px-3.5 rounded-lg border border-[#D4CEC2] dark:border-[#343A35] bg-[#EBE7DF]/70 dark:bg-[#181A18] hover:border-[#87968D] disabled:opacity-45 text-xs font-semibold text-[#1A1D1A] dark:text-[#F2EFE9] inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors"
                >
                  {vinDecoding ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin text-[#87968D]" />
                  ) : (
                    <Search className="w-3.5 h-3.5 text-[#87968D]" />
                  )}
                  Decode VIN
                </button>
              </div>
              {vinDecodeStatus && (
                <p
                  role={vinDecodeStatus.kind === 'error' ? 'alert' : 'status'}
                  className={`mt-1.5 text-[11px] ${
                    vinDecodeStatus.kind === 'error'
                      ? 'text-[#C96F43] font-medium'
                      : 'text-[#4E5E55] dark:text-[#A7C1B2]'
                  }`}
                >
                  {vinDecodeStatus.text}
                </p>
              )}
            </div>

            <label className="block">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-[#555B55] dark:text-[#9FA6A0]">
                Purchase Date
              </span>
              <input
                type="date"
                value={form.purchaseDate}
                onChange={(e) => setForm((f) => ({ ...f, purchaseDate: e.target.value }))}
                className="mt-1 w-full h-11 px-3 rounded-lg border border-[#D4CEC2] dark:border-[#343A35] bg-[#EBE7DF]/50 dark:bg-[#181A18] text-sm font-mono"
              />
            </label>

            <div className="grid grid-cols-3 gap-2">
              <label className="block col-span-2">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-[#555B55] dark:text-[#9FA6A0]">
                  Purchase Price
                </span>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  placeholder="Optional"
                  value={form.purchasePrice}
                  onChange={(e) => setForm((f) => ({ ...f, purchasePrice: e.target.value }))}
                  className="mt-1 w-full h-11 px-3 rounded-lg border border-[#D4CEC2] dark:border-[#343A35] bg-[#EBE7DF]/50 dark:bg-[#181A18] text-sm font-mono tabular-nums"
                />
              </label>
              <label className="block">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-[#555B55] dark:text-[#9FA6A0]">
                  Curr.
                </span>
                <select
                  value={form.purchaseCurrency}
                  onChange={(e) =>
                    setForm((f) => ({ ...f, purchaseCurrency: e.target.value as CurrencyCode }))
                  }
                  className="mt-1 w-full h-11 px-2 rounded-lg border border-[#D4CEC2] dark:border-[#343A35] bg-[#EBE7DF]/50 dark:bg-[#181A18] text-sm font-mono"
                >
                  {CURRENCY_CODES.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </label>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
            <div className="flex items-center gap-2">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-[#555B55] dark:text-[#9FA6A0]">
                Accent Color
              </span>
              {COLOR_SWATCHES.map((swatch) => (
                <button
                  key={swatch}
                  type="button"
                  onClick={() => setForm((f) => ({ ...f, color: swatch }))}
                  aria-label={`Select color ${swatch}`}
                  className={`w-7 h-7 rounded-full border-2 transition-transform ${
                    form.color === swatch
                      ? 'border-[#1A1D1A] dark:border-[#F2EFE9] scale-110'
                      : 'border-transparent'
                  }`}
                  style={{ backgroundColor: swatch }}
                />
              ))}
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setFormOpen(false)}
                className="min-h-[44px] px-4 rounded-lg border border-[#D4CEC2] dark:border-[#343A35] text-xs font-semibold text-[#555B55] dark:text-[#9FA6A0]"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving}
                className="min-h-[44px] px-5 rounded-lg bg-[#C96F43] hover:bg-[#B05B32] text-white text-xs font-semibold disabled:opacity-50"
              >
                {saving ? 'Saving…' : editingId ? 'Save Changes' : 'Add to Fleet'}
              </button>
            </div>
          </div>
        </form>
      )}

      {/* Section 1: Motorized Vehicles */}
      <section className="space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="font-display text-sm font-bold uppercase tracking-wider text-[#555B55] dark:text-[#9FA6A0] flex items-center gap-2">
            <Truck className="w-4 h-4 text-[#87968D]" />
            Motorized Vehicles ({motorizedVehicles.length})
          </h2>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {motorizedVehicles.map((v) => {
            const isActive = v.id === activeVehicleId;
            const latestOdo = getLatestOdometer(expenses, v.id, v.initialOdometer, tireEvents);
            const breakdown = vehicleBreakdowns.get(v.id);
            const atts = getEntityAttachments('vehicle', v.id);

            return (
              <div
                key={v.id}
                className={`rounded-xl border bg-[#F7F5F0] dark:bg-[#242825] p-5 space-y-4 ${
                  isActive
                    ? 'border-[#C96F43]'
                    : 'border-[#D4CEC2] dark:border-[#343A35]'
                }`}
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <span
                      className="w-3.5 h-3.5 rounded-full shrink-0"
                      style={{ backgroundColor: v.color }}
                    />
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <h3 className="font-display text-base font-bold text-[#1A1D1A] dark:text-[#F2EFE9] truncate">
                          {v.name}
                        </h3>
                        {isActive && (
                          <span className="text-[10px] font-semibold uppercase tracking-wider text-[#C96F43]">
                            Active
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-[#555B55] dark:text-[#9FA6A0] truncate">
                        {v.year} {v.make} {v.model}
                        {v.licensePlate ? ` · ${v.licensePlate}` : ''}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-1 shrink-0">
                    {!isActive && (
                      <button
                        type="button"
                        onClick={() => requestVehicleSwitch(v.id)}
                        className="min-h-[36px] inline-flex items-center gap-1 px-2.5 rounded-lg border border-[#C96F43]/50 text-[11px] font-semibold text-[#C96F43] hover:bg-[#C96F43]/10 transition-colors"
                      >
                        <Check className="w-3.5 h-3.5" />
                        Set Active
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => openEdit(v)}
                      aria-label={`Edit ${v.name}`}
                      className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg text-[#555B55] dark:text-[#9FA6A0] hover:bg-[#EBE7DF] dark:hover:bg-[#181A18]"
                    >
                      <Edit3 className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteId(v.id)}
                      aria-label={`Delete ${v.name}`}
                      className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg text-[#555B55] dark:text-[#9FA6A0] hover:text-[#C96F43] hover:bg-[#EBE7DF] dark:hover:bg-[#181A18]"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>

                {/* Key Metrics Grid */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-1">
                  <div>
                    <p className="text-[10px] uppercase tracking-wider text-[#555B55] dark:text-[#9FA6A0]">
                      Odometer
                    </p>
                    <p className="font-mono tabular-nums text-sm font-semibold text-[#1A1D1A] dark:text-[#F2EFE9]">
                      {formatNumber(latestOdo)} km
                    </p>
                    {breakdown && breakdown.totalTrackedKm > 0 && (
                      <p className="font-mono tabular-nums text-[10px] text-[#555B55] dark:text-[#9FA6A0]">
                        {formatNumber(breakdown.totalTrackedKm)} km tracked
                      </p>
                    )}
                  </div>
                  <div>
                    <p className="text-[10px] uppercase tracking-wider text-[#555B55] dark:text-[#9FA6A0]">
                      Tank / Fuel
                    </p>
                    <p className="font-mono tabular-nums text-sm font-semibold text-[#1A1D1A] dark:text-[#F2EFE9] flex items-center gap-1">
                      <Fuel className="w-3.5 h-3.5 text-[#87968D]" />
                      {v.fuelTankCapacityLitres ? `${v.fuelTankCapacityLitres} L` : v.fuelType}
                    </p>
                  </div>
                  <div>
                    <p className="text-[10px] uppercase tracking-wider text-[#555B55] dark:text-[#9FA6A0]">
                      Towing Logged
                    </p>
                    <p className="font-mono tabular-nums text-sm font-semibold text-[#C96F43]">
                      {formatNumber(breakdown?.towingKm || 0)} km
                    </p>
                  </div>
                  <div>
                    <p className="text-[10px] uppercase tracking-wider text-[#555B55] dark:text-[#9FA6A0]">
                      Off-Road Logged
                    </p>
                    <p className="font-mono tabular-nums text-sm font-semibold text-[#1A1D1A] dark:text-[#F2EFE9]">
                      {formatNumber(breakdown?.offRoadKm || 0)} km
                    </p>
                  </div>
                </div>

                {(() => {
                  const ins = insuranceExpiryByAsset.get(v.id);
                  return (
                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] font-mono tabular-nums">
                      <span
                        className={`inline-flex items-center gap-1 ${
                          ins?.status === 'overdue'
                            ? 'text-[#B8432E] dark:text-[#F07E68] font-semibold'
                            : ins?.status === 'due_soon'
                            ? 'text-[#C96F43] font-semibold'
                            : 'text-[#555B55] dark:text-[#9FA6A0]'
                        }`}
                      >
                        <ShieldCheck
                          className={`w-3.5 h-3.5 shrink-0 ${
                            ins?.status === 'overdue'
                              ? 'text-[#B8432E] dark:text-[#F07E68]'
                              : ins?.status === 'due_soon'
                              ? 'text-[#C96F43]'
                              : 'text-[#87968D]'
                          }`}
                        />
                        {ins ? (
                          <>
                            Insurance:{' '}
                            {ins.daysLeft !== null && ins.daysLeft < 0
                              ? `Expired ${ins.expiryDate}`
                              : `Expires ${ins.expiryDate}`}
                            {ins.daysLeft !== null && ins.daysLeft >= 0 && ins.daysLeft <= 60
                              ? ` (${ins.daysLeft}d left)`
                              : ''}
                          </>
                        ) : (
                          'Insurance: Not set'
                        )}
                      </span>
                      {v.vin && (
                        <span className="text-[#555B55] dark:text-[#9FA6A0]">VIN: {v.vin}</span>
                      )}
                    </div>
                  );
                })()}

                {renderSpecStrip(v)}

                <div className="pt-2.5 border-t border-[#D4CEC2]/70 dark:border-[#343A35]/70 flex items-center justify-between gap-2">
                  <span className="text-[11px] text-[#555B55] dark:text-[#9FA6A0]">
                    Transport Canada &amp; NHTSA Safety Recalls
                  </span>
                  <button
                    type="button"
                    onClick={() => setRecallsDrawerAssetId(v.id)}
                    className="min-h-[34px] px-2.5 rounded-lg border border-[#D4CEC2] dark:border-[#343A35] bg-[#EBE7DF]/60 dark:bg-[#181A18] hover:border-[#C96F43] text-xs font-semibold text-[#1A1D1A] dark:text-[#F2EFE9] inline-flex items-center gap-1.5 transition-colors"
                  >
                    <ShieldAlert className="w-3.5 h-3.5 text-[#C96F43]" />
                    Check Recalls
                  </button>
                </div>

                {renderAttachmentStrip(v, atts)}

                {confirmDeleteId === v.id && (
                  <div className="rounded-lg border border-[#C96F43]/50 bg-[#C96F43]/10 p-3 flex items-center justify-between gap-2 text-xs">
                    <span>Remove {v.name} from fleet?</span>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(null)}
                        className="px-2.5 py-1.5 rounded border border-[#D4CEC2] dark:border-[#343A35] font-semibold"
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setConfirmDeleteId(null);
                          void removeVehicle(v.id);
                        }}
                        className="px-2.5 py-1.5 rounded bg-[#C96F43] text-white font-semibold"
                      >
                        Delete
                      </button>
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </section>

      {/* Section 2: Towable Trailers */}
      <section className="space-y-3">
        <h2 className="font-display text-sm font-bold uppercase tracking-wider text-[#555B55] dark:text-[#9FA6A0] flex items-center gap-2">
          <Caravan className="w-4 h-4 text-[#87968D]" />
          Trailers & Campers ({trailers.length})
        </h2>

        {trailers.length === 0 ? (
          <div className="rounded-xl border border-dashed border-[#D4CEC2] dark:border-[#343A35] bg-[#F7F5F0]/60 dark:bg-[#242825]/60 p-6 text-center">
            <Caravan className="w-6 h-6 text-[#87968D] mx-auto mb-2" />
            <p className="text-sm font-semibold text-[#1A1D1A] dark:text-[#F2EFE9]">
              No trailers added yet
            </p>
            <p className="text-xs text-[#555B55] dark:text-[#9FA6A0] mt-1 max-w-md mx-auto">
              Add a travel trailer, utility trailer, or boat trailer to track cumulative towed
              kilometers without double-counting trip and fill-up mileage.
            </p>
            <button
              type="button"
              onClick={() => openAdd('trailer')}
              className="mt-3 min-h-[40px] inline-flex items-center gap-1.5 px-4 rounded-lg border border-[#D4CEC2] dark:border-[#343A35] text-xs font-semibold hover:bg-[#EBE7DF] dark:hover:bg-[#181A18]"
            >
              <Plus className="w-3.5 h-3.5" />
              Add First Trailer
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {trailers.map((tr) => {
              const summary = trailerSummaries.get(tr.id);
              const totalLifetimeKm = (tr.initialOdometer || 0) + (summary?.totalKm || 0);
              const atts = getEntityAttachments('vehicle', tr.id);

              return (
                <div
                  key={tr.id}
                  className="rounded-xl border border-[#D4CEC2] dark:border-[#343A35] bg-[#F7F5F0] dark:bg-[#242825] p-5 space-y-4"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-center gap-3 min-w-0">
                      <span
                        className="w-3.5 h-3.5 rounded-full shrink-0"
                        style={{ backgroundColor: tr.color }}
                      />
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <h3 className="font-display text-base font-bold text-[#1A1D1A] dark:text-[#F2EFE9] truncate">
                            {tr.name}
                          </h3>
                          <span className="text-[10px] font-semibold uppercase tracking-wider text-[#87968D] shrink-0">
                            {getTrailerTypeLabel(tr.trailerType)}
                          </span>
                        </div>
                        <p className="text-xs text-[#555B55] dark:text-[#9FA6A0] truncate">
                          {tr.year} {tr.make} {tr.model}
                          {tr.licensePlate ? ` · ${tr.licensePlate}` : ''}
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => openEdit(tr)}
                        aria-label={`Edit ${tr.name}`}
                        className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg text-[#555B55] dark:text-[#9FA6A0] hover:bg-[#EBE7DF] dark:hover:bg-[#181A18]"
                      >
                        <Edit3 className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(tr.id)}
                        aria-label={`Delete ${tr.name}`}
                        className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg text-[#555B55] dark:text-[#9FA6A0] hover:text-[#C96F43] hover:bg-[#EBE7DF] dark:hover:bg-[#181A18]"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                    <div>
                      <p className="text-[10px] uppercase tracking-wider text-[#555B55] dark:text-[#9FA6A0]">
                        Total Towed
                      </p>
                      <p className="font-mono tabular-nums text-sm font-semibold text-[#C96F43]">
                        {formatNumber(totalLifetimeKm)} km
                      </p>
                    </div>
                    <div>
                      <p className="text-[10px] uppercase tracking-wider text-[#555B55] dark:text-[#9FA6A0]">
                        From Trips ({summary?.tripCount || 0})
                      </p>
                      <p className="font-mono tabular-nums text-sm font-semibold text-[#1A1D1A] dark:text-[#F2EFE9]">
                        {formatNumber(summary?.tripKm || 0)} km
                      </p>
                    </div>
                    <div>
                      <p className="text-[10px] uppercase tracking-wider text-[#555B55] dark:text-[#9FA6A0]">
                        Towing Fuel
                      </p>
                      <p className="font-mono tabular-nums text-sm font-semibold text-[#1A1D1A] dark:text-[#F2EFE9]">
                        {formatNumber(summary?.standaloneFuelKm || 0)} km
                      </p>
                    </div>
                    <div>
                      <p className="text-[10px] uppercase tracking-wider text-[#555B55] dark:text-[#9FA6A0]">
                        Off-Road Tow
                      </p>
                      <p className="font-mono tabular-nums text-sm font-semibold text-[#1A1D1A] dark:text-[#F2EFE9]">
                        {formatNumber(summary?.offRoadDistanceKm || 0)} km
                      </p>
                    </div>
                  </div>

                  <TrailerMileageHistoryPanel
                    trailer={tr}
                    trips={trips}
                    expenses={expenses}
                    vehicles={motorizedVehicles}
                    onOpenTrip={onOpenTrip}
                    onEditExpense={onEditExpense}
                  />

                  {(() => {
                    const ins = insuranceExpiryByAsset.get(tr.id);
                    return (
                      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] font-mono tabular-nums">
                        <span
                          className={`inline-flex items-center gap-1 ${
                            ins?.status === 'overdue'
                              ? 'text-[#B8432E] dark:text-[#F07E68] font-semibold'
                              : ins?.status === 'due_soon'
                              ? 'text-[#C96F43] font-semibold'
                              : 'text-[#555B55] dark:text-[#9FA6A0]'
                          }`}
                        >
                          <ShieldCheck
                            className={`w-3.5 h-3.5 shrink-0 ${
                              ins?.status === 'overdue'
                                ? 'text-[#B8432E] dark:text-[#F07E68]'
                                : ins?.status === 'due_soon'
                                ? 'text-[#C96F43]'
                                : 'text-[#87968D]'
                            }`}
                          />
                          {ins ? (
                            <>
                              Insurance:{' '}
                              {ins.daysLeft !== null && ins.daysLeft < 0
                                ? `Expired ${ins.expiryDate}`
                                : `Expires ${ins.expiryDate}`}
                              {ins.daysLeft !== null && ins.daysLeft >= 0 && ins.daysLeft <= 60
                                ? ` (${ins.daysLeft}d left)`
                                : ''}
                            </>
                          ) : (
                            'Insurance: Not set'
                          )}
                        </span>
                        {tr.vin && (
                          <span className="text-[#555B55] dark:text-[#9FA6A0]">VIN: {tr.vin}</span>
                        )}
                      </div>
                    );
                  })()}

                  {renderSpecStrip(tr)}

                  <div className="pt-2.5 border-t border-[#D4CEC2]/70 dark:border-[#343A35]/70 flex items-center justify-between gap-2">
                    <span className="text-[11px] text-[#555B55] dark:text-[#9FA6A0]">
                      Transport Canada &amp; NHTSA Safety Recalls
                    </span>
                    <button
                      type="button"
                      onClick={() => setRecallsDrawerAssetId(tr.id)}
                      className="min-h-[34px] px-2.5 rounded-lg border border-[#D4CEC2] dark:border-[#343A35] bg-[#EBE7DF]/60 dark:bg-[#181A18] hover:border-[#C96F43] text-xs font-semibold text-[#1A1D1A] dark:text-[#F2EFE9] inline-flex items-center gap-1.5 transition-colors"
                    >
                      <ShieldAlert className="w-3.5 h-3.5 text-[#C96F43]" />
                      Check Recalls
                    </button>
                  </div>

                  {renderAttachmentStrip(tr, atts)}

                  {confirmDeleteId === tr.id && (
                    <div className="rounded-lg border border-[#C96F43]/50 bg-[#C96F43]/10 p-3 flex items-center justify-between gap-2 text-xs">
                      <span>Remove {tr.name}? Linked trips & fill-ups stay intact.</span>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(null)}
                          className="px-2.5 py-1.5 rounded border border-[#D4CEC2] dark:border-[#343A35] font-semibold"
                        >
                          Cancel
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setConfirmDeleteId(null);
                            void removeVehicle(tr.id);
                          }}
                          className="px-2.5 py-1.5 rounded bg-[#C96F43] text-white font-semibold"
                        >
                          Delete
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>

      {viewingEntity && (
        <React.Suspense fallback={<ViewLoadingSkeleton variant="modal" />}>
          <ReceiptViewerModal
            entityType="vehicle"
            entityId={viewingEntity.entityId}
            title={`${viewingEntity.title} — Documents`}
            onClose={() => setViewingEntity(null)}
            onDeleteAttachment={deleteAttachment}
          />
        </React.Suspense>
      )}
      </div>

      {/* Slide-Over Specs & Quick-Reference Notes Drawer (Vehicles & Trailers) */}
      {specsDrawerVehicle && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`${specsDrawerVehicle.name} Specs and Quick-Reference Notes`}
          className="fixed inset-0 z-40 flex justify-end bg-[#181A18]/60 backdrop-blur-xs print:static print:inset-auto print:z-auto print:block print:bg-white print:backdrop-blur-none"
          onClick={(e) => {
            if (e.target === e.currentTarget) {
              setSpecsDrawerVehicleId(null);
            }
          }}
        >
          <div className="w-full max-w-3xl h-full overflow-y-auto bg-[#EBE7DF] dark:bg-[#181A18] border-l border-[#D4CEC2] dark:border-[#343A35] shadow-2xl p-4 sm:p-6 print:max-w-none print:h-auto print:overflow-visible print:bg-white print:border-0 print:shadow-none print:p-0">
            <React.Suspense fallback={<ViewLoadingSkeleton variant="drawer" />}>
              <VehicleSpecsPanel
                vehicle={specsDrawerVehicle}
                variant="drawer"
                onCloseDrawer={() => setSpecsDrawerVehicleId(null)}
                onOpenInReport={
                  specsDrawerVehicle.vehicleType !== 'trailer' && onOpenVehicleSpecs
                    ? () => {
                        const targetId = specsDrawerVehicle.id;
                        setSpecsDrawerVehicleId(null);
                        onOpenVehicleSpecs(targetId);
                      }
                    : undefined
                }
              />
            </React.Suspense>
          </div>
        </div>
      )}

      {recallsDrawerAsset && (
        <RecallsDrawer
          asset={recallsDrawerAsset}
          latestOdometer={getEffectiveAssetOdometer(
            recallsDrawerAsset,
            trips,
            expenses,
            motorizedVehicles,
            tireEvents
          )}
          householdPin={profile.householdPin}
          driverDisplayName={driverDisplayName}
          existingIssues={vehicleIssues}
          onLogIssue={addVehicleIssue}
          onClose={() => setRecallsDrawerAssetId(null)}
        />
      )}
    </div>
  );
};
