import React, { useEffect, useMemo, useState } from 'react';
import {
  BookOpen,
  Caravan,
  Check,
  Copy,
  Edit3,
  FileText,
  Layers,
  Plus,
  Printer,
  Save,
  Sparkles,
  Trash2,
  Truck,
  Wrench,
  X,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import {
  applySpecTemplateToData,
  countPopulatedSpecs,
  CUSTOM_SPEC_CATEGORIES,
  getSpecGroupsForAsset,
  parseVehicleSpecs,
  serializeVehicleSpecs,
  suggestSpecTemplateForVehicle,
  VEHICLE_SPEC_TEMPLATES,
} from '../data/vehicleSpecs';
import {
  getTrailerTypeLabel,
  type CustomSpecItem,
  type Vehicle,
  type VehicleSpecsData,
  type VehicleSpecTemplate,
} from '../types';

interface VehicleSpecsPanelProps {
  vehicle: Vehicle;
  variant?: 'embedded' | 'drawer';
  onCloseDrawer?: () => void;
  onOpenInReport?: () => void;
}

const MAX_NOTES_LENGTH = 4000;
const MAX_CUSTOM_SPECS = 40;

async function copyTextToClipboard(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // fallback below
  }
  try {
    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.setAttribute('readonly', '');
    textarea.style.position = 'fixed';
    textarea.style.opacity = '0';
    document.body.appendChild(textarea);
    textarea.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(textarea);
    return ok;
  } catch {
    return false;
  }
}

export const VehicleSpecsPanel: React.FC<VehicleSpecsPanelProps> = ({
  vehicle,
  variant = 'embedded',
  onCloseDrawer,
  onOpenInReport,
}) => {
  const { editVehicle, pushToast } = useApp();

  const isTrailer = vehicle.vehicleType === 'trailer';
  const specGroups = useMemo(() => getSpecGroupsForAsset(vehicle.vehicleType), [vehicle.vehicleType]);
  const parsedSpecs = useMemo(() => parseVehicleSpecs(vehicle.specsJson), [vehicle.specsJson]);
  const populatedCount = useMemo(() => countPopulatedSpecs(vehicle.specsJson), [vehicle.specsJson]);
  const suggestedTemplate = useMemo(() => suggestSpecTemplateForVehicle(vehicle), [vehicle]);

  const [isEditing, setIsEditing] = useState(false);
  const [draftSpecs, setDraftSpecs] = useState<VehicleSpecsData>(() => parsedSpecs);
  const [draftNotes, setDraftNotes] = useState<string>(vehicle.notes || '');
  const [saving, setSaving] = useState(false);
  const [isDirty, setIsDirty] = useState(false);
  const [templateBanner, setTemplateBanner] = useState<string | null>(null);
  const [confirmDiscardOpen, setConfirmDiscardOpen] = useState(false);

  // Copy state feedback
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  // Template picker modal state
  const [templateModalOpen, setTemplateModalOpen] = useState(false);
  const [selectedTemplateId, setSelectedTemplateId] = useState<string>(
    suggestedTemplate?.id || VEHICLE_SPEC_TEMPLATES[0].id
  );
  const [templateApplyMode, setTemplateApplyMode] = useState<'fill_empty' | 'replace_guided'>(
    'fill_empty'
  );
  const [includeTemplateNotes, setIncludeTemplateNotes] = useState(true);

  // Sync local editor draft whenever switched to a different vehicle
  useEffect(() => {
    setDraftSpecs(parseVehicleSpecs(vehicle.specsJson));
    setDraftNotes(vehicle.notes || '');
    setIsEditing(false);
    setIsDirty(false);
    setTemplateBanner(null);
    setConfirmDiscardOpen(false);
  }, [vehicle.id, vehicle.specsJson, vehicle.notes]);

  useEffect(() => {
    if (suggestedTemplate) {
      setSelectedTemplateId(suggestedTemplate.id);
    }
  }, [suggestedTemplate]);

  const orderedTemplates = useMemo(() => {
    const assetType = isTrailer ? 'trailer' : 'vehicle';
    return [...VEHICLE_SPEC_TEMPLATES].sort((a, b) => {
      if (suggestedTemplate && a.id === suggestedTemplate.id) return -1;
      if (suggestedTemplate && b.id === suggestedTemplate.id) return 1;
      if (a.vehicleType === assetType && b.vehicleType !== assetType) return -1;
      if (b.vehicleType === assetType && a.vehicleType !== assetType) return 1;
      return a.name.localeCompare(b.name);
    });
  }, [isTrailer, suggestedTemplate]);

  const selectedTemplate: VehicleSpecTemplate = useMemo(
    () =>
      orderedTemplates.find((t) => t.id === selectedTemplateId) ||
      orderedTemplates[0] ||
      VEHICLE_SPEC_TEMPLATES[0],
    [orderedTemplates, selectedTemplateId]
  );

  const handleCopy = async (copyId: string, text: string, label: string) => {
    const trimmed = text.trim();
    if (!trimmed) return;
    const ok = await copyTextToClipboard(trimmed);
    if (ok) {
      setCopiedKey(copyId);
      pushToast(`Copied ${label}: ${trimmed}`);
      window.setTimeout(() => {
        setCopiedKey((prev) => (prev === copyId ? null : prev));
      }, 1600);
    } else {
      pushToast('Could not access clipboard on this device.', 'error');
    }
  };

  const enterEditMode = () => {
    setDraftSpecs(parseVehicleSpecs(vehicle.specsJson));
    setDraftNotes(vehicle.notes || '');
    setIsDirty(false);
    setTemplateBanner(null);
    setConfirmDiscardOpen(false);
    setIsEditing(true);
  };

  const handleRequestCancelEdit = () => {
    if (isDirty) {
      setConfirmDiscardOpen(true);
      return;
    }
    setIsEditing(false);
    setTemplateBanner(null);
  };

  const handleConfirmDiscard = () => {
    setDraftSpecs(parseVehicleSpecs(vehicle.specsJson));
    setDraftNotes(vehicle.notes || '');
    setIsDirty(false);
    setTemplateBanner(null);
    setConfirmDiscardOpen(false);
    setIsEditing(false);
  };

  const handleFieldChange = (key: string, value: string) => {
    setDraftSpecs((prev) => ({
      ...prev,
      fields: { ...prev.fields, [key]: value },
    }));
    setIsDirty(true);
  };

  const handlePartNumberChange = (key: string, value: string) => {
    setDraftSpecs((prev) => ({
      ...prev,
      partNumbers: { ...prev.partNumbers, [key]: value },
    }));
    setIsDirty(true);
  };

  const handleAddCustomSpec = () => {
    if (draftSpecs.customSpecs.length >= MAX_CUSTOM_SPECS) {
      pushToast(`Maximum of ${MAX_CUSTOM_SPECS} custom spec rows reached.`, 'error');
      return;
    }
    const newRow: CustomSpecItem = {
      id: `custom-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      label: '',
      value: '',
      partNumber: '',
      category: CUSTOM_SPEC_CATEGORIES[0],
      notes: '',
    };
    setDraftSpecs((prev) => ({
      ...prev,
      customSpecs: [...prev.customSpecs, newRow],
    }));
    setIsDirty(true);
  };

  const handleUpdateCustomSpec = (
    id: string,
    patch: Partial<CustomSpecItem>
  ) => {
    setDraftSpecs((prev) => ({
      ...prev,
      customSpecs: prev.customSpecs.map((item) =>
        item.id === id ? { ...item, ...patch } : item
      ),
    }));
    setIsDirty(true);
  };

  const handleRemoveCustomSpec = (id: string) => {
    setDraftSpecs((prev) => ({
      ...prev,
      customSpecs: prev.customSpecs.filter((item) => item.id !== id),
    }));
    setIsDirty(true);
  };

  const openTemplateModal = () => {
    const existingNotes = (isEditing ? draftNotes : vehicle.notes || '').trim();
    setIncludeTemplateNotes(existingNotes.length === 0);
    setTemplateApplyMode(populatedCount > 0 ? 'fill_empty' : 'replace_guided');
    if (suggestedTemplate) {
      setSelectedTemplateId(suggestedTemplate.id);
    }
    setTemplateModalOpen(true);
  };

  const handleApplyTemplate = () => {
    const baseData = isEditing ? draftSpecs : parseVehicleSpecs(vehicle.specsJson);
    const merged = applySpecTemplateToData(baseData, selectedTemplate, templateApplyMode);
    setDraftSpecs(merged);

    const baseNotes = isEditing ? draftNotes : vehicle.notes || '';
    if (includeTemplateNotes && selectedTemplate.defaultNotes) {
      if (!baseNotes.trim()) {
        setDraftNotes(selectedTemplate.defaultNotes);
      } else if (templateApplyMode === 'replace_guided') {
        setDraftNotes(selectedTemplate.defaultNotes);
      } else if (!baseNotes.includes(selectedTemplate.defaultNotes)) {
        setDraftNotes(`${baseNotes.trim()}\n\n${selectedTemplate.defaultNotes}`.slice(0, MAX_NOTES_LENGTH));
      }
    } else if (!isEditing) {
      setDraftNotes(baseNotes);
    }

    setTemplateModalOpen(false);
    setIsEditing(true);
    setIsDirty(true);
    setTemplateBanner(
      `Loaded "${selectedTemplate.name}" template — verify specs against your owner's manual or door jamb sticker, then save.`
    );
  };

  const handleSave = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    setSaving(true);
    try {
      const serialized = serializeVehicleSpecs(draftSpecs);
      const trimmedNotes = draftNotes.trim().slice(0, MAX_NOTES_LENGTH);
      await editVehicle(vehicle.id, {
        specsJson: serialized,
        notes: trimmedNotes,
      });
      setIsEditing(false);
      setIsDirty(false);
      setTemplateBanner(null);
      setConfirmDiscardOpen(false);
    } finally {
      setSaving(false);
    }
  };

  const handlePrintSheet = () => {
    window.print();
  };

  const hasAnyContent = populatedCount > 0 || Boolean((vehicle.notes || '').trim());
  const todayIso = new Date().toISOString().slice(0, 10);

  return (
    <div className="space-y-5">
      {/* Interactive Screen Workspace (Hidden when printing) */}
      <div className="print:hidden space-y-5">
        {/* Top Header & Action Bar */}
        <div
          className={
            variant === 'drawer'
              ? 'flex flex-col gap-3 pb-4 border-b border-[#D4CEC2] dark:border-[#343A35]'
              : 'rounded-xl border border-[#D4CEC2] dark:border-[#343A35] bg-[#F7F5F0] dark:bg-[#242825] p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3'
          }
        >
          <div className="flex items-start justify-between gap-3 min-w-0">
            <div className="flex items-start gap-2.5 min-w-0">
              <span
                className="w-3 h-3 rounded-full shrink-0 mt-1.5"
                style={{ backgroundColor: vehicle.color }}
              />
              <div className="min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <h2 className="font-display text-base sm:text-lg font-bold text-[#1A1D1A] dark:text-[#F2EFE9] truncate">
                    {variant === 'drawer' ? vehicle.name : 'Specs & Quick-Reference Notes'}
                  </h2>
                  {variant === 'drawer' && isTrailer && (
                    <span className="text-[11px] font-medium text-[#87968D] whitespace-nowrap">
                      {getTrailerTypeLabel(vehicle.trailerType)}
                    </span>
                  )}
                </div>
                <p className="text-xs text-[#555B55] dark:text-[#9FA6A0] mt-0.5">
                  {vehicle.year} {vehicle.make} {vehicle.model}
                  {vehicle.licensePlate ? ` · ${vehicle.licensePlate}` : ''}
                  {vehicle.vin ? ` · VIN ${vehicle.vin}` : ''}
                  {populatedCount > 0 ? ` · ${populatedCount} spec${populatedCount === 1 ? '' : 's'} saved` : ''}
                </p>
              </div>
            </div>

            {variant === 'drawer' && onCloseDrawer && (
              <button
                type="button"
                onClick={onCloseDrawer}
                aria-label="Close specs panel"
                className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg text-[#555B55] dark:text-[#9FA6A0] hover:bg-[#EBE7DF] dark:hover:bg-[#181A18] shrink-0 transition-colors"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {!isEditing ? (
              <>
                <button
                  type="button"
                  onClick={enterEditMode}
                  className="min-h-[40px] px-3.5 py-2 rounded-lg bg-[#C96F43] hover:bg-[#B05B32] text-white text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors"
                >
                  <Edit3 className="w-3.5 h-3.5" />
                  {hasAnyContent ? 'Edit Specs' : 'Add Specs'}
                </button>
                <button
                  type="button"
                  onClick={openTemplateModal}
                  className="min-h-[40px] px-3.5 py-2 rounded-lg border border-[#D4CEC2] dark:border-[#343A35] bg-[#EBE7DF]/60 dark:bg-[#181A18] hover:border-[#87968D] text-xs font-semibold text-[#1A1D1A] dark:text-[#F2EFE9] inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors"
                >
                  <Sparkles className="w-3.5 h-3.5 text-[#87968D]" />
                  Starter Template
                </button>
                {hasAnyContent && (
                  <button
                    type="button"
                    onClick={handlePrintSheet}
                    className="min-h-[40px] px-3.5 py-2 rounded-lg border border-[#D4CEC2] dark:border-[#343A35] hover:border-[#87968D] text-xs font-medium text-[#1A1D1A] dark:text-[#F2EFE9] inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors"
                  >
                    <Printer className="w-3.5 h-3.5 text-[#87968D]" />
                    Glovebox Sheet
                  </button>
                )}
                {variant === 'drawer' && !isTrailer && onOpenInReport && (
                  <button
                    type="button"
                    onClick={onOpenInReport}
                    className="min-h-[40px] px-3 py-2 rounded-lg border border-[#D4CEC2] dark:border-[#343A35] hover:border-[#87968D] text-xs font-medium text-[#555B55] dark:text-[#9FA6A0] hover:text-[#1A1D1A] dark:hover:text-[#F2EFE9] inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors"
                  >
                    <BookOpen className="w-3.5 h-3.5" />
                    Full Report
                  </button>
                )}
              </>
            ) : (
              <>
                <button
                  type="button"
                  onClick={openTemplateModal}
                  className="min-h-[40px] px-3.5 py-2 rounded-lg border border-[#D4CEC2] dark:border-[#343A35] bg-[#EBE7DF]/60 dark:bg-[#181A18] hover:border-[#87968D] text-xs font-semibold text-[#1A1D1A] dark:text-[#F2EFE9] inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors"
                >
                  <Sparkles className="w-3.5 h-3.5 text-[#87968D]" />
                  Load Template
                </button>
                <button
                  type="button"
                  onClick={handleRequestCancelEdit}
                  disabled={saving}
                  className="min-h-[40px] px-3.5 py-2 rounded-lg border border-[#D4CEC2] dark:border-[#343A35] text-xs font-semibold text-[#555B55] dark:text-[#9FA6A0] hover:text-[#1A1D1A] dark:hover:text-[#F2EFE9] whitespace-nowrap shrink-0 transition-colors"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={() => void handleSave()}
                  disabled={saving}
                  className="min-h-[40px] px-4 py-2 rounded-lg bg-[#C96F43] hover:bg-[#B05B32] text-white text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-50 whitespace-nowrap shrink-0 transition-colors"
                >
                  <Save className="w-3.5 h-3.5" />
                  {saving ? 'Saving…' : 'Save Specs'}
                </button>
              </>
            )}
          </div>
        </div>

        {/* Inline Unsaved Changes Confirmation */}
        {confirmDiscardOpen && (
          <div className="rounded-xl border border-[#C96F43]/50 bg-[#C96F43]/10 px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs">
            <span className="font-medium text-[#1A1D1A] dark:text-[#F2EFE9]">
              Discard unsaved spec changes for {vehicle.name}?
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setConfirmDiscardOpen(false)}
                className="min-h-[36px] px-3 rounded-lg border border-[#D4CEC2] dark:border-[#343A35] bg-[#F7F5F0] dark:bg-[#242825] font-semibold text-[#1A1D1A] dark:text-[#F2EFE9]"
              >
                Keep Editing
              </button>
              <button
                type="button"
                onClick={handleConfirmDiscard}
                className="min-h-[36px] px-3 rounded-lg bg-[#C96F43] text-white font-semibold"
              >
                Discard
              </button>
            </div>
          </div>
        )}

        {/* Template Applied Verification Notice */}
        {templateBanner && isEditing && (
          <div className="rounded-xl border border-[#87968D]/50 bg-[#87968D]/10 px-4 py-3 flex items-center justify-between gap-3 text-xs text-[#1A1D1A] dark:text-[#F2EFE9]">
            <span>{templateBanner}</span>
            <button
              type="button"
              onClick={() => setTemplateBanner(null)}
              aria-label="Dismiss notice"
              className="p-1 text-[#555B55] dark:text-[#9FA6A0] hover:text-[#1A1D1A] dark:hover:text-[#F2EFE9]"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* VIEW MODE */}
        {!isEditing && (
          <>
            {!hasAnyContent ? (
              <section className="rounded-xl border border-dashed border-[#D4CEC2] dark:border-[#343A35] bg-[#F7F5F0]/70 dark:bg-[#242825]/70 p-7 sm:p-9 text-center space-y-3">
                <Wrench className="w-7 h-7 text-[#87968D] mx-auto" />
                <div className="space-y-1 max-w-md mx-auto">
                  <h3 className="font-display text-base font-bold text-[#1A1D1A] dark:text-[#F2EFE9]">
                    No specs or quick-reference notes recorded yet
                  </h3>
                  <p className="text-xs leading-relaxed text-[#555B55] dark:text-[#9FA6A0]">
                    {isTrailer
                      ? 'Store wheel bearing cones/races, grease seals, brake specs, cold tire PSI, lug torque, hitch setup, and camp notes for fast reference.'
                      : 'Store oil grades & capacities, filter and wiper part numbers, diff/transfer case fluids, lug nut torque, cold/towing PSI, and rig notes.'}
                  </p>
                </div>
                <div className="flex flex-wrap items-center justify-center gap-2.5 pt-1">
                  <button
                    type="button"
                    onClick={openTemplateModal}
                    className="min-h-[42px] px-4 py-2 rounded-lg bg-[#C96F43] hover:bg-[#B05B32] text-white text-xs font-semibold inline-flex items-center gap-1.5 transition-colors"
                  >
                    <Sparkles className="w-3.5 h-3.5" />
                    Apply Starter Template
                    {suggestedTemplate ? ` (${suggestedTemplate.name.split('(')[0].trim()})` : ''}
                  </button>
                  <button
                    type="button"
                    onClick={enterEditMode}
                    className="min-h-[42px] px-4 py-2 rounded-lg border border-[#D4CEC2] dark:border-[#343A35] bg-[#F7F5F0] dark:bg-[#242825] hover:bg-[#EBE7DF] dark:hover:bg-[#181A18] text-xs font-semibold text-[#1A1D1A] dark:text-[#F2EFE9] inline-flex items-center gap-1.5 transition-colors"
                  >
                    <Edit3 className="w-3.5 h-3.5 text-[#87968D]" />
                    Enter Specs Manually
                  </button>
                </div>
              </section>
            ) : (
              <div className="space-y-4">
                {/* Guided Spec Groups */}
                <div
                  className={
                    variant === 'drawer'
                      ? 'space-y-4'
                      : 'grid grid-cols-1 xl:grid-cols-2 gap-4 items-start'
                  }
                >
                  {specGroups.map((group) => {
                    const populatedFields = group.fields.filter(
                      (f) => Boolean(parsedSpecs.fields[f.key] || parsedSpecs.partNumbers[f.key])
                    );
                    if (populatedFields.length === 0) return null;

                    return (
                      <section
                        key={group.id}
                        className="rounded-xl border border-[#D4CEC2] dark:border-[#343A35] bg-[#F7F5F0] dark:bg-[#242825] overflow-hidden"
                      >
                        <div className="px-4 py-3 border-b border-[#D4CEC2] dark:border-[#343A35] flex items-center justify-between gap-2">
                          <h3 className="font-display text-sm font-bold text-[#1A1D1A] dark:text-[#F2EFE9]">
                            {group.title}
                          </h3>
                          <span className="text-[11px] font-mono tabular-nums text-[#555B55] dark:text-[#9FA6A0]">
                            {populatedFields.length} of {group.fields.length}
                          </span>
                        </div>

                        <div className="divide-y divide-[#D4CEC2]/70 dark:divide-[#343A35]/70">
                          {populatedFields.map((field) => {
                            const val = parsedSpecs.fields[field.key] || '';
                            const partNum = parsedSpecs.partNumbers[field.key] || '';
                            const valCopyId = `val:${field.key}`;
                            const pnCopyId = `pn:${field.key}`;

                            return (
                              <div
                                key={field.key}
                                className="px-4 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-1.5 sm:gap-4"
                              >
                                <span className="text-xs font-medium text-[#555B55] dark:text-[#9FA6A0] shrink-0">
                                  {field.label}
                                </span>

                                <div className="flex flex-col sm:items-end gap-1 min-w-0">
                                  {val && (
                                    <div className="flex items-center gap-1.5 min-w-0">
                                      <span className="font-mono tabular-nums text-xs sm:text-[13px] font-semibold text-[#1A1D1A] dark:text-[#F2EFE9] sm:text-right break-words">
                                        {val}
                                      </span>
                                      {!partNum && (
                                        <button
                                          type="button"
                                          onClick={() => void handleCopy(valCopyId, val, field.label)}
                                          title={`Copy ${field.label}`}
                                          aria-label={`Copy ${field.label}`}
                                          className="min-h-[30px] min-w-[30px] inline-flex items-center justify-center rounded-md text-[#87968D] hover:text-[#C96F43] hover:bg-[#EBE7DF] dark:hover:bg-[#181A18] shrink-0 transition-colors"
                                        >
                                          {copiedKey === valCopyId ? (
                                            <Check className="w-3.5 h-3.5 text-[#5C6B63]" />
                                          ) : (
                                            <Copy className="w-3.5 h-3.5" />
                                          )}
                                        </button>
                                      )}
                                    </div>
                                  )}

                                  {partNum && (
                                    <div className="flex items-center gap-1.5 min-w-0">
                                      <span className="text-[11px] text-[#555B55] dark:text-[#9FA6A0]">
                                        Part #
                                      </span>
                                      <span className="font-mono tabular-nums text-xs font-semibold text-[#C96F43] select-all break-all">
                                        {partNum}
                                      </span>
                                      <button
                                        type="button"
                                        onClick={() =>
                                          void handleCopy(pnCopyId, partNum, `${field.label} Part #`)
                                        }
                                        title={`Copy part number ${partNum}`}
                                        aria-label={`Copy part number ${partNum}`}
                                        className="min-h-[30px] px-2 inline-flex items-center gap-1 rounded-md border border-[#D4CEC2] dark:border-[#343A35] bg-[#EBE7DF]/60 dark:bg-[#181A18] hover:border-[#C96F43] text-[11px] font-medium text-[#1A1D1A] dark:text-[#F2EFE9] shrink-0 transition-colors"
                                      >
                                        {copiedKey === pnCopyId ? (
                                          <>
                                            <Check className="w-3 h-3 text-[#5C6B63]" />
                                            <span>Copied</span>
                                          </>
                                        ) : (
                                          <>
                                            <Copy className="w-3 h-3 text-[#87968D]" />
                                            <span>Copy</span>
                                          </>
                                        )}
                                      </button>
                                    </div>
                                  )}
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </section>
                    );
                  })}

                  {/* Custom Specs & Part Numbers */}
                  {parsedSpecs.customSpecs.length > 0 && (
                    <section className="rounded-xl border border-[#D4CEC2] dark:border-[#343A35] bg-[#F7F5F0] dark:bg-[#242825] overflow-hidden">
                      <div className="px-4 py-3 border-b border-[#D4CEC2] dark:border-[#343A35] flex items-center justify-between gap-2">
                        <h3 className="font-display text-sm font-bold text-[#1A1D1A] dark:text-[#F2EFE9]">
                          Custom Specs &amp; Part Numbers
                        </h3>
                        <span className="text-[11px] font-mono tabular-nums text-[#555B55] dark:text-[#9FA6A0]">
                          {parsedSpecs.customSpecs.length} item{parsedSpecs.customSpecs.length === 1 ? '' : 's'}
                        </span>
                      </div>

                      <div className="divide-y divide-[#D4CEC2]/70 dark:divide-[#343A35]/70">
                        {parsedSpecs.customSpecs.map((item) => {
                          const copyTarget = item.partNumber || item.value;
                          const copyId = `custom:${item.id}`;
                          return (
                            <div
                              key={item.id}
                              className="px-4 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-1.5 sm:gap-4"
                            >
                              <div className="min-w-0">
                                <p className="text-xs font-semibold text-[#1A1D1A] dark:text-[#F2EFE9]">
                                  {item.label}
                                  {item.category && (
                                    <span className="font-normal text-[#555B55] dark:text-[#9FA6A0]">
                                      {' · '}
                                      {item.category}
                                    </span>
                                  )}
                                </p>
                                {item.notes && (
                                  <p className="text-[11px] text-[#555B55] dark:text-[#9FA6A0] mt-0.5">
                                    {item.notes}
                                  </p>
                                )}
                              </div>

                              <div className="flex flex-col sm:items-end gap-1 min-w-0 shrink-0">
                                {item.value && (
                                  <span className="font-mono tabular-nums text-xs text-[#1A1D1A] dark:text-[#F2EFE9] sm:text-right break-words">
                                    {item.value}
                                  </span>
                                )}
                                {item.partNumber ? (
                                  <div className="flex items-center gap-1.5">
                                    <span className="text-[11px] text-[#555B55] dark:text-[#9FA6A0]">
                                      Part #
                                    </span>
                                    <span className="font-mono tabular-nums text-xs font-semibold text-[#C96F43] select-all">
                                      {item.partNumber}
                                    </span>
                                    <button
                                      type="button"
                                      onClick={() =>
                                        void handleCopy(copyId, item.partNumber!, `${item.label} Part #`)
                                      }
                                      aria-label={`Copy part number ${item.partNumber}`}
                                      className="min-h-[30px] px-2 inline-flex items-center gap-1 rounded-md border border-[#D4CEC2] dark:border-[#343A35] bg-[#EBE7DF]/60 dark:bg-[#181A18] hover:border-[#C96F43] text-[11px] font-medium text-[#1A1D1A] dark:text-[#F2EFE9] transition-colors"
                                    >
                                      {copiedKey === copyId ? (
                                        <>
                                          <Check className="w-3 h-3 text-[#5C6B63]" />
                                          <span>Copied</span>
                                        </>
                                      ) : (
                                        <>
                                          <Copy className="w-3 h-3 text-[#87968D]" />
                                          <span>Copy</span>
                                        </>
                                      )}
                                    </button>
                                  </div>
                                ) : copyTarget ? (
                                  <button
                                    type="button"
                                    onClick={() => void handleCopy(copyId, copyTarget, item.label)}
                                    aria-label={`Copy ${item.label}`}
                                    className="min-h-[28px] px-2 inline-flex items-center gap-1 rounded-md text-[11px] font-medium text-[#555B55] dark:text-[#9FA6A0] hover:text-[#C96F43] transition-colors"
                                  >
                                    {copiedKey === copyId ? (
                                      <>
                                        <Check className="w-3 h-3 text-[#5C6B63]" />
                                        <span>Copied</span>
                                      </>
                                    ) : (
                                      <>
                                        <Copy className="w-3 h-3" />
                                        <span>Copy</span>
                                      </>
                                    )}
                                  </button>
                                ) : null}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </section>
                  )}
                </div>

                {/* General Rig Notes */}
                {(vehicle.notes || '').trim() && (
                  <section className="rounded-xl border border-[#D4CEC2] dark:border-[#343A35] bg-[#F7F5F0] dark:bg-[#242825] overflow-hidden">
                    <div className="px-4 py-3 border-b border-[#D4CEC2] dark:border-[#343A35] flex items-center justify-between gap-2">
                      <h3 className="font-display text-sm font-bold text-[#1A1D1A] dark:text-[#F2EFE9] flex items-center gap-2">
                        <FileText className="w-4 h-4 text-[#87968D]" />
                        General Rig Notes
                      </h3>
                      <button
                        type="button"
                        onClick={() =>
                          void handleCopy('rig-notes', vehicle.notes || '', 'General Rig Notes')
                        }
                        className="min-h-[32px] px-2.5 inline-flex items-center gap-1.5 rounded-md border border-[#D4CEC2] dark:border-[#343A35] hover:border-[#87968D] text-[11px] font-medium text-[#555B55] dark:text-[#9FA6A0] hover:text-[#1A1D1A] dark:hover:text-[#F2EFE9] transition-colors"
                      >
                        {copiedKey === 'rig-notes' ? (
                          <>
                            <Check className="w-3.5 h-3.5 text-[#5C6B63]" />
                            <span>Copied</span>
                          </>
                        ) : (
                          <>
                            <Copy className="w-3.5 h-3.5 text-[#87968D]" />
                            <span>Copy Notes</span>
                          </>
                        )}
                      </button>
                    </div>
                    <div className="p-4 text-sm leading-relaxed text-[#1A1D1A] dark:text-[#F2EFE9] whitespace-pre-wrap">
                      {vehicle.notes}
                    </div>
                  </section>
                )}
              </div>
            )}
          </>
        )}

        {/* EDIT MODE */}
        {isEditing && (
          <form onSubmit={handleSave} className="space-y-5">
            {specGroups.map((group) => (
              <section
                key={group.id}
                className="rounded-xl border border-[#D4CEC2] dark:border-[#343A35] bg-[#F7F5F0] dark:bg-[#242825] p-4 sm:p-5 space-y-4"
              >
                <div className="pb-2.5 border-b border-[#D4CEC2]/80 dark:border-[#343A35]/80">
                  <h3 className="font-display text-sm font-bold text-[#1A1D1A] dark:text-[#F2EFE9]">
                    {group.title}
                  </h3>
                  <p className="text-xs text-[#555B55] dark:text-[#9FA6A0] mt-0.5">
                    {group.description}
                  </p>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                  {group.fields.map((field) => (
                    <div
                      key={field.key}
                      className={field.supportsPartNumber ? 'md:col-span-2 grid grid-cols-1 sm:grid-cols-5 gap-2.5' : ''}
                    >
                      <label className={field.supportsPartNumber ? 'block sm:col-span-3' : 'block'}>
                        <span className="text-xs font-medium text-[#555B55] dark:text-[#9FA6A0]">
                          {field.label}
                        </span>
                        <input
                          type="text"
                          maxLength={240}
                          placeholder={field.placeholder}
                          value={draftSpecs.fields[field.key] || ''}
                          onChange={(e) => handleFieldChange(field.key, e.target.value)}
                          className="mt-1 w-full h-10 px-3 rounded-lg border border-[#D4CEC2] dark:border-[#343A35] bg-[#EBE7DF]/50 dark:bg-[#181A18] text-xs sm:text-sm text-[#1A1D1A] dark:text-[#F2EFE9] focus:outline-none focus:border-[#C96F43]"
                        />
                      </label>

                      {field.supportsPartNumber && (
                        <label className="block sm:col-span-2">
                          <span className="text-xs font-medium text-[#555B55] dark:text-[#9FA6A0]">
                            Part Number
                          </span>
                          <input
                            type="text"
                            maxLength={120}
                            placeholder={field.partNumberPlaceholder || 'Part #'}
                            value={draftSpecs.partNumbers[field.key] || ''}
                            onChange={(e) => handlePartNumberChange(field.key, e.target.value)}
                            className="mt-1 w-full h-10 px-3 rounded-lg border border-[#D4CEC2] dark:border-[#343A35] bg-[#EBE7DF]/50 dark:bg-[#181A18] text-xs sm:text-sm font-mono tabular-nums text-[#1A1D1A] dark:text-[#F2EFE9] focus:outline-none focus:border-[#C96F43]"
                          />
                        </label>
                      )}
                    </div>
                  ))}
                </div>
              </section>
            ))}

            {/* Custom Spec Rows Editor */}
            <section className="rounded-xl border border-[#D4CEC2] dark:border-[#343A35] bg-[#F7F5F0] dark:bg-[#242825] p-4 sm:p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-[#D4CEC2]/80 dark:border-[#343A35]/80">
                <div>
                  <h3 className="font-display text-sm font-bold text-[#1A1D1A] dark:text-[#F2EFE9]">
                    Custom Specs &amp; Part Numbers
                  </h3>
                  <p className="text-xs text-[#555B55] dark:text-[#9FA6A0] mt-0.5">
                    Add crush washers, bulbs, lift kit torque values, brake controller settings, water filters, or accessories.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={handleAddCustomSpec}
                  className="min-h-[38px] px-3 py-1.5 rounded-lg border border-[#D4CEC2] dark:border-[#343A35] bg-[#EBE7DF]/60 dark:bg-[#181A18] hover:border-[#C96F43] text-xs font-semibold text-[#1A1D1A] dark:text-[#F2EFE9] inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors"
                >
                  <Plus className="w-3.5 h-3.5 text-[#C96F43]" />
                  Add Custom Row
                </button>
              </div>

              {draftSpecs.customSpecs.length === 0 ? (
                <p className="text-xs text-[#555B55] dark:text-[#9FA6A0]">
                  No custom spec rows yet. Click &ldquo;Add Custom Row&rdquo; to record specialty parts or torque values.
                </p>
              ) : (
                <div className="divide-y divide-[#D4CEC2]/80 dark:divide-[#343A35]/80">
                  {draftSpecs.customSpecs.map((row, idx) => (
                    <div key={row.id} className="py-3 first:pt-0 last:pb-0 space-y-2.5">
                      <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-end">
                        <label className="block sm:col-span-4">
                          <span className="text-[11px] font-medium text-[#555B55] dark:text-[#9FA6A0]">
                            Label #{idx + 1}
                          </span>
                          <input
                            type="text"
                            maxLength={80}
                            placeholder="e.g., Drain Plug Crush Washer"
                            value={row.label}
                            onChange={(e) =>
                              handleUpdateCustomSpec(row.id, { label: e.target.value })
                            }
                            className="mt-1 w-full h-10 px-3 rounded-lg border border-[#D4CEC2] dark:border-[#343A35] bg-[#EBE7DF]/50 dark:bg-[#181A18] text-xs sm:text-sm focus:outline-none focus:border-[#C96F43]"
                          />
                        </label>

                        <label className="block sm:col-span-4">
                          <span className="text-[11px] font-medium text-[#555B55] dark:text-[#9FA6A0]">
                            Spec / Value
                          </span>
                          <input
                            type="text"
                            maxLength={200}
                            placeholder="e.g., 12 mm · Torque 27 ft-lb"
                            value={row.value}
                            onChange={(e) =>
                              handleUpdateCustomSpec(row.id, { value: e.target.value })
                            }
                            className="mt-1 w-full h-10 px-3 rounded-lg border border-[#D4CEC2] dark:border-[#343A35] bg-[#EBE7DF]/50 dark:bg-[#181A18] text-xs sm:text-sm focus:outline-none focus:border-[#C96F43]"
                          />
                        </label>

                        <label className="block sm:col-span-3">
                          <span className="text-[11px] font-medium text-[#555B55] dark:text-[#9FA6A0]">
                            Part # (Optional)
                          </span>
                          <input
                            type="text"
                            maxLength={80}
                            placeholder="e.g., 90430-12031"
                            value={row.partNumber || ''}
                            onChange={(e) =>
                              handleUpdateCustomSpec(row.id, { partNumber: e.target.value })
                            }
                            className="mt-1 w-full h-10 px-3 rounded-lg border border-[#D4CEC2] dark:border-[#343A35] bg-[#EBE7DF]/50 dark:bg-[#181A18] text-xs sm:text-sm font-mono tabular-nums focus:outline-none focus:border-[#C96F43]"
                          />
                        </label>

                        <div className="sm:col-span-1 flex justify-end">
                          <button
                            type="button"
                            onClick={() => handleRemoveCustomSpec(row.id)}
                            aria-label={`Remove ${row.label || `custom row ${idx + 1}`}`}
                            className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg border border-[#D4CEC2] dark:border-[#343A35] text-[#555B55] dark:text-[#9FA6A0] hover:text-[#C96F43] hover:border-[#C96F43]/60 transition-colors"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5">
                        <label className="block sm:col-span-4">
                          <span className="text-[11px] font-medium text-[#555B55] dark:text-[#9FA6A0]">
                            Category
                          </span>
                          <select
                            value={row.category || CUSTOM_SPEC_CATEGORIES[0]}
                            onChange={(e) =>
                              handleUpdateCustomSpec(row.id, { category: e.target.value })
                            }
                            className="mt-1 w-full h-9 px-2.5 rounded-lg border border-[#D4CEC2] dark:border-[#343A35] bg-[#EBE7DF]/50 dark:bg-[#181A18] text-xs focus:outline-none focus:border-[#C96F43]"
                          >
                            {CUSTOM_SPEC_CATEGORIES.map((cat) => (
                              <option key={cat} value={cat}>
                                {cat}
                              </option>
                            ))}
                          </select>
                        </label>
                        <label className="block sm:col-span-8">
                          <span className="text-[11px] font-medium text-[#555B55] dark:text-[#9FA6A0]">
                            Short Note (Optional)
                          </span>
                          <input
                            type="text"
                            maxLength={200}
                            placeholder="e.g., Bought 10-pack from dealer; stored in glovebox"
                            value={row.notes || ''}
                            onChange={(e) =>
                              handleUpdateCustomSpec(row.id, { notes: e.target.value })
                            }
                            className="mt-1 w-full h-9 px-3 rounded-lg border border-[#D4CEC2] dark:border-[#343A35] bg-[#EBE7DF]/50 dark:bg-[#181A18] text-xs focus:outline-none focus:border-[#C96F43]"
                          />
                        </label>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>

            {/* General Rig Notes Editor */}
            <section className="rounded-xl border border-[#D4CEC2] dark:border-[#343A35] bg-[#F7F5F0] dark:bg-[#242825] p-4 sm:p-5 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h3 className="font-display text-sm font-bold text-[#1A1D1A] dark:text-[#F2EFE9]">
                    General Rig Notes
                  </h3>
                  <p className="text-xs text-[#555B55] dark:text-[#9FA6A0] mt-0.5">
                    Service quirks, re-torque reminders, dealership notes, winterization steps, or wiring details.
                  </p>
                </div>
                <span className="text-[11px] font-mono tabular-nums text-[#555B55] dark:text-[#9FA6A0] shrink-0">
                  {draftNotes.length} / {MAX_NOTES_LENGTH}
                </span>
              </div>

              <textarea
                rows={5}
                maxLength={MAX_NOTES_LENGTH}
                placeholder={
                  isTrailer
                    ? 'e.g., Bearing repack notes, tire age/replacement schedule, winterization antifreeze valve positions, brake controller gain…'
                    : 'e.g., Drain plug torque, oil filter wrench size, skid plate bolt sizes, favorite parts store, tow/haul settings…'
                }
                value={draftNotes}
                onChange={(e) => {
                  setDraftNotes(e.target.value);
                  setIsDirty(true);
                }}
                className="w-full p-3 rounded-lg border border-[#D4CEC2] dark:border-[#343A35] bg-[#EBE7DF]/50 dark:bg-[#181A18] text-sm leading-relaxed text-[#1A1D1A] dark:text-[#F2EFE9] focus:outline-none focus:border-[#C96F43]"
              />
            </section>

            {/* Bottom Form Actions */}
            <div className="flex flex-wrap items-center justify-end gap-2.5 pt-1">
              <button
                type="button"
                onClick={handleRequestCancelEdit}
                disabled={saving}
                className="min-h-[44px] px-4 rounded-lg border border-[#D4CEC2] dark:border-[#343A35] text-xs font-semibold text-[#555B55] dark:text-[#9FA6A0] hover:text-[#1A1D1A] dark:hover:text-[#F2EFE9]"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving}
                className="min-h-[44px] px-5 rounded-lg bg-[#C96F43] hover:bg-[#B05B32] text-white text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-50"
              >
                <Save className="w-4 h-4" />
                {saving ? 'Saving…' : 'Save Specs & Notes'}
              </button>
            </div>
          </form>
        )}
      </div>

      {/* PRINTABLE GLOVEBOX SPEC SHEET (Only visible in @media print) */}
      <div className="hidden print:block text-[#1A1D1A] bg-white space-y-4">
        <div className="border-b-2 border-[#1A1D1A] pb-3 flex items-end justify-between gap-4">
          <div>
            <p className="text-[11px] font-semibold tracking-wider text-[#555B55]">
              RigStats Glovebox Spec Sheet · {isTrailer ? 'Trailer / Camper' : 'Motorized Vehicle'}
            </p>
            <h1 className="font-display text-xl font-bold text-[#1A1D1A] mt-0.5">
              {vehicle.name}
            </h1>
            <p className="text-xs text-[#555B55] mt-0.5">
              {vehicle.year} {vehicle.make} {vehicle.model}
              {vehicle.licensePlate ? ` · Plate: ${vehicle.licensePlate}` : ''}
              {vehicle.vin ? ` · VIN: ${vehicle.vin}` : ''}
              {!isTrailer && vehicle.fuelTankCapacityLitres
                ? ` · Tank: ${vehicle.fuelTankCapacityLitres} L (${vehicle.fuelType})`
                : ''}
            </p>
          </div>
          <p className="text-[11px] font-mono tabular-nums text-[#555B55] shrink-0">
            Printed {todayIso}
          </p>
        </div>

        <div className="grid grid-cols-2 gap-4 items-start">
          {specGroups.map((group) => {
            const populatedFields = group.fields.filter(
              (f) => Boolean(parsedSpecs.fields[f.key] || parsedSpecs.partNumbers[f.key])
            );
            if (populatedFields.length === 0) return null;
            return (
              <section
                key={group.id}
                className="border border-[#D4CEC2] rounded-lg overflow-hidden break-inside-avoid"
              >
                <div className="px-3 py-1.5 bg-[#EBE7DF] border-b border-[#D4CEC2]">
                  <h2 className="font-display text-xs font-bold text-[#1A1D1A]">{group.title}</h2>
                </div>
                <table className="w-full text-[11px] border-collapse">
                  <tbody>
                    {populatedFields.map((field) => {
                      const val = parsedSpecs.fields[field.key] || '';
                      const pn = parsedSpecs.partNumbers[field.key] || '';
                      return (
                        <tr key={field.key} className="border-b border-[#E3DED4] last:border-b-0">
                          <td className="px-3 py-1.5 font-medium text-[#555B55] align-top w-[42%]">
                            {field.shortLabel}
                          </td>
                          <td className="px-3 py-1.5 font-mono tabular-nums text-[#1A1D1A] align-top">
                            {val && <div>{val}</div>}
                            {pn && <div className="font-semibold">Part #: {pn}</div>}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </section>
            );
          })}

          {parsedSpecs.customSpecs.length > 0 && (
            <section className="border border-[#D4CEC2] rounded-lg overflow-hidden break-inside-avoid col-span-2">
              <div className="px-3 py-1.5 bg-[#EBE7DF] border-b border-[#D4CEC2]">
                <h2 className="font-display text-xs font-bold text-[#1A1D1A]">
                  Custom Specs &amp; Part Numbers
                </h2>
              </div>
              <table className="w-full text-[11px] border-collapse">
                <tbody>
                  {parsedSpecs.customSpecs.map((item) => (
                    <tr key={item.id} className="border-b border-[#E3DED4] last:border-b-0">
                      <td className="px-3 py-1.5 font-medium text-[#1A1D1A] w-[30%] align-top">
                        {item.label}
                        {item.category ? ` (${item.category})` : ''}
                      </td>
                      <td className="px-3 py-1.5 font-mono tabular-nums text-[#1A1D1A] align-top">
                        {item.value}
                        {item.notes ? ` — ${item.notes}` : ''}
                      </td>
                      <td className="px-3 py-1.5 font-mono tabular-nums font-semibold text-[#1A1D1A] w-[22%] text-right align-top">
                        {item.partNumber ? `# ${item.partNumber}` : ''}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>
          )}
        </div>

        {(vehicle.notes || '').trim() && (
          <section className="border border-[#D4CEC2] rounded-lg overflow-hidden break-inside-avoid">
            <div className="px-3 py-1.5 bg-[#EBE7DF] border-b border-[#D4CEC2]">
              <h2 className="font-display text-xs font-bold text-[#1A1D1A]">General Rig Notes</h2>
            </div>
            <div className="p-3 text-[11px] leading-relaxed whitespace-pre-wrap text-[#1A1D1A]">
              {vehicle.notes}
            </div>
          </section>
        )}
      </div>

      {/* Starter Template Picker Modal */}
      {templateModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="specs-template-modal-title"
          className="print:hidden fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#181A18]/65 backdrop-blur-xs"
        >
          <div className="w-full max-w-2xl max-h-[88vh] flex flex-col rounded-xl border border-[#D4CEC2] dark:border-[#343A35] bg-[#F7F5F0] dark:bg-[#242825] shadow-xl overflow-hidden">
            <div className="px-5 py-4 border-b border-[#D4CEC2] dark:border-[#343A35] flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <Layers className="w-4 h-4 text-[#C96F43] shrink-0" />
                <div className="min-w-0">
                  <h2
                    id="specs-template-modal-title"
                    className="font-display text-base font-bold text-[#1A1D1A] dark:text-[#F2EFE9]"
                  >
                    Apply Starter Spec Template
                  </h2>
                  <p className="text-xs text-[#555B55] dark:text-[#9FA6A0]">
                    Pre-fill common fluids, filter part numbers, and torque specs for {vehicle.name}.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setTemplateModalOpen(false)}
                aria-label="Close template modal"
                className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg text-[#555B55] dark:text-[#9FA6A0] hover:bg-[#EBE7DF] dark:hover:bg-[#181A18]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 overflow-y-auto space-y-4 flex-1">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {orderedTemplates.map((tpl) => {
                  const active = tpl.id === selectedTemplate.id;
                  const isSuggested = suggestedTemplate?.id === tpl.id;
                  return (
                    <button
                      key={tpl.id}
                      type="button"
                      onClick={() => setSelectedTemplateId(tpl.id)}
                      className={`text-left p-3.5 rounded-lg border transition-colors ${
                        active
                          ? 'border-[#C96F43] bg-[#C96F43]/10'
                          : 'border-[#D4CEC2] dark:border-[#343A35] bg-[#EBE7DF]/40 dark:bg-[#181A18]/60 hover:border-[#87968D]'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="inline-flex items-center gap-1.5 text-xs font-bold text-[#1A1D1A] dark:text-[#F2EFE9]">
                          {tpl.vehicleType === 'trailer' ? (
                            <Caravan className="w-3.5 h-3.5 text-[#87968D] shrink-0" />
                          ) : (
                            <Truck className="w-3.5 h-3.5 text-[#87968D] shrink-0" />
                          )}
                          {tpl.name}
                        </span>
                      </div>
                      <p className="text-[11px] text-[#555B55] dark:text-[#9FA6A0] mt-1 leading-snug">
                        {tpl.subtitle}
                      </p>
                      <p className="text-[11px] font-mono tabular-nums text-[#87968D] mt-1.5">
                        {Object.keys(tpl.specs.fields).length} specs ·{' '}
                        {Object.keys(tpl.specs.partNumbers).length} part #s
                        {isSuggested ? ' · Recommended match' : ''}
                      </p>
                    </button>
                  );
                })}
              </div>

              {/* Preview of Selected Template */}
              <div className="rounded-lg border border-[#D4CEC2] dark:border-[#343A35] bg-[#EBE7DF]/40 dark:bg-[#181A18]/60 p-3.5 space-y-2">
                <p className="text-xs font-semibold text-[#1A1D1A] dark:text-[#F2EFE9]">
                  Included Highlights — {selectedTemplate.name}
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-1.5 text-xs">
                  {Object.entries(selectedTemplate.specs.fields)
                    .slice(0, 8)
                    .map(([k, v]) => {
                      const pn = selectedTemplate.specs.partNumbers[k];
                      return (
                        <div key={k} className="truncate font-mono tabular-nums text-[11px] text-[#555B55] dark:text-[#9FA6A0]">
                          <span className="text-[#1A1D1A] dark:text-[#F2EFE9]">{v}</span>
                          {pn ? ` (#${pn})` : ''}
                        </div>
                      );
                    })}
                </div>
              </div>

              {/* Merge Mode & Notes Options */}
              <div className="space-y-2.5 pt-1">
                {(populatedCount > 0 || isEditing) && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => setTemplateApplyMode('fill_empty')}
                      className={`p-3 rounded-lg border text-left transition-colors ${
                        templateApplyMode === 'fill_empty'
                          ? 'border-[#C96F43] bg-[#C96F43]/10'
                          : 'border-[#D4CEC2] dark:border-[#343A35]'
                      }`}
                    >
                      <p className="text-xs font-semibold text-[#1A1D1A] dark:text-[#F2EFE9]">
                        Fill empty fields only
                      </p>
                      <p className="text-[11px] text-[#555B55] dark:text-[#9FA6A0] mt-0.5">
                        Keeps all specs you already entered.
                      </p>
                    </button>
                    <button
                      type="button"
                      onClick={() => setTemplateApplyMode('replace_guided')}
                      className={`p-3 rounded-lg border text-left transition-colors ${
                        templateApplyMode === 'replace_guided'
                          ? 'border-[#C96F43] bg-[#C96F43]/10'
                          : 'border-[#D4CEC2] dark:border-[#343A35]'
                      }`}
                    >
                      <p className="text-xs font-semibold text-[#1A1D1A] dark:text-[#F2EFE9]">
                        Replace guided fields
                      </p>
                      <p className="text-[11px] text-[#555B55] dark:text-[#9FA6A0] mt-0.5">
                        Overwrites guided specs; keeps custom rows.
                      </p>
                    </button>
                  </div>
                )}

                {selectedTemplate.defaultNotes && (
                  <label className="flex items-center gap-2 text-xs text-[#1A1D1A] dark:text-[#F2EFE9] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={includeTemplateNotes}
                      onChange={(e) => setIncludeTemplateNotes(e.target.checked)}
                      className="w-4 h-4 accent-[#C96F43] rounded"
                    />
                    <span>Include starter maintenance &amp; torque reminder notes</span>
                  </label>
                )}

                <p className="text-[11px] text-[#555B55] dark:text-[#9FA6A0]">
                  Template figures are common reference values. Always double-check fluid capacities,
                  tire PSI, and lug torque against your owner&apos;s manual or door jamb label.
                </p>
              </div>
            </div>

            <div className="px-5 py-3.5 border-t border-[#D4CEC2] dark:border-[#343A35] flex items-center justify-end gap-2.5">
              <button
                type="button"
                onClick={() => setTemplateModalOpen(false)}
                className="min-h-[42px] px-4 rounded-lg border border-[#D4CEC2] dark:border-[#343A35] text-xs font-semibold text-[#555B55] dark:text-[#9FA6A0]"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleApplyTemplate}
                className="min-h-[42px] px-5 rounded-lg bg-[#C96F43] hover:bg-[#B05B32] text-white text-xs font-semibold inline-flex items-center gap-1.5"
              >
                <Sparkles className="w-3.5 h-3.5" />
                Load Into Editor
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
