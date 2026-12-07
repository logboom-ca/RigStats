import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ExternalLink,
  Loader2,
  PlusCircle,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  X,
} from 'lucide-react';
import {
  fetchSafetyRecalls,
  type RecallRegion,
  type SafetyRecallRecord,
} from '../../services/nhtsaClient';
import { formatApiErrorMessage } from '../../services/apiClient';
import { getLocalDateString } from '../../utils/telemetry';
import type { Vehicle, VehicleIssue, VehicleIssueDraft } from '../../types';

interface RecallsDrawerProps {
  asset: Vehicle;
  latestOdometer: number;
  householdPin?: string;
  driverDisplayName: string;
  existingIssues: VehicleIssue[];
  onLogIssue: (draft: VehicleIssueDraft) => Promise<string>;
  onClose: () => void;
}

const REGION_OPTIONS: Array<{ id: RecallRegion; label: string }> = [
  { id: 'ca', label: 'Canada (TC)' },
  { id: 'us', label: 'US (NHTSA)' },
  { id: 'both', label: 'Both' },
];

/**
 * Strips common trim suffixes (e.g. "Tundra Limited" -> "Tundra") only as a one-click helper
 * suggestion if the exact model query returns zero hits.
 */
function suggestBaseModelName(model: string): string | null {
  const tokens = model.trim().split(/\s+/);
  if (tokens.length <= 1) return null;
  return tokens[0];
}

export const RecallsDrawer: React.FC<RecallsDrawerProps> = ({
  asset,
  latestOdometer,
  householdPin,
  driverDisplayName,
  existingIssues,
  onLogIssue,
  onClose,
}) => {
  const defaultRegion: RecallRegion = asset.purchaseCurrency === 'USD' ? 'us' : 'ca';
  const [region, setRegion] = useState<RecallRegion>(defaultRegion);
  const [queryMake, setQueryMake] = useState(asset.make || '');
  const [queryModel, setQueryModel] = useState(asset.model || '');
  const [queryYear, setQueryYear] = useState(String(asset.year || new Date().getFullYear()));

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [warnings, setWarnings] = useState<string[]>([]);
  const [recalls, setRecalls] = useState<SafetyRecallRecord[]>([]);
  const [hasSearched, setHasSearched] = useState(false);
  const [loggingKey, setLoggingKey] = useState<string | null>(null);
  const [newlyLoggedKeys, setNewlyLoggedKeys] = useState<Set<string>>(() => new Set());

  const existingRecallMarkers = useMemo(() => {
    const assetIssues = existingIssues.filter((i) => i.vehicleId === asset.id);
    return assetIssues.map((i) => `${i.title} ${i.symptoms} ${i.troubleshootingNotes}`.toUpperCase());
  }, [existingIssues, asset.id]);

  const isRecallAlreadyLogged = useCallback(
    (recall: SafetyRecallRecord) => {
      const key = `${recall.source}:${recall.recallNumber}`;
      if (newlyLoggedKeys.has(key)) return true;
      const needle = `#${recall.recallNumber.toUpperCase()}`;
      return existingRecallMarkers.some((hay) => hay.includes(needle));
    },
    [newlyLoggedKeys, existingRecallMarkers]
  );

  const runLookup = useCallback(
    async (opts?: { make?: string; model?: string; year?: string; region?: RecallRegion }) => {
      const makeVal = (opts?.make ?? queryMake).trim();
      const modelVal = (opts?.model ?? queryModel).trim();
      const yearNum = Number(opts?.year ?? queryYear);
      const targetRegion = opts?.region ?? region;

      if (!makeVal || !modelVal || !Number.isInteger(yearNum) || yearNum < 1950 || yearNum > 2040) {
        setError('Enter valid Year, Make, and Model to check safety recalls.');
        return;
      }

      setLoading(true);
      setError(null);
      setWarnings([]);
      try {
        const result = await fetchSafetyRecalls(
          { make: makeVal, model: modelVal, year: yearNum, region: targetRegion },
          householdPin
        );
        setRecalls(result.recalls || []);
        setWarnings(result.warnings || []);
        setHasSearched(true);
      } catch (err) {
        setRecalls([]);
        setError(
          formatApiErrorMessage(
            err,
            'Unable to check safety recalls right now. Verify you are online and signed in.'
          )
        );
        setHasSearched(true);
      } finally {
        setLoading(false);
      }
    },
    [queryMake, queryModel, queryYear, region, householdPin]
  );

  useEffect(() => {
    if (asset.make?.trim() && asset.model?.trim() && asset.year) {
      void runLookup({
        make: asset.make,
        model: asset.model,
        year: String(asset.year),
        region: defaultRegion,
      });
    }
    // Run once when drawer mounts for this asset
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [asset.id]);

  const handleRegionChange = (nextRegion: RecallRegion) => {
    setRegion(nextRegion);
    void runLookup({ region: nextRegion });
  };

  const handleLogRecallAsIssue = async (recall: SafetyRecallRecord) => {
    const key = `${recall.source}:${recall.recallNumber}`;
    setLoggingKey(key);
    try {
      const agencyTag = recall.source === 'tc' ? 'TC' : 'NHTSA';
      const title = `[${agencyTag} #${recall.recallNumber}] ${recall.component || 'Safety Recall'}`.slice(
        0,
        140
      );
      const symptomsParts = [
        recall.summary,
        recall.consequence ? `Safety Risk: ${recall.consequence}` : '',
        recall.recallDate ? `Recall Date: ${recall.recallDate}` : '',
        recall.manufacturerRecallNumber
          ? `Manufacturer Campaign: ${recall.manufacturerRecallNumber}`
          : '',
      ].filter(Boolean);

      const remedyParts = [
        recall.remedy ? `Remedy: ${recall.remedy}` : '',
        `Official Notice: ${recall.officialUrl}`,
      ].filter(Boolean);

      await onLogIssue({
        vehicleId: asset.id,
        title,
        category: 'mechanical',
        severity: 'high',
        status: 'open',
        reportedDate: getLocalDateString(),
        reportedOdometer: latestOdometer > 0 ? Math.round(latestOdometer) : undefined,
        symptoms: symptomsParts.join('\n\n'),
        troubleshootingNotes: remedyParts.join('\n'),
        reportedBy: driverDisplayName,
      });

      setNewlyLoggedKeys((prev) => {
        const next = new Set(prev);
        next.add(key);
        return next;
      });
    } finally {
      setLoggingKey(null);
    }
  };

  const baseModelHint = suggestBaseModelName(queryModel);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`${asset.name} Safety Recalls`}
      className="fixed inset-0 z-50 flex justify-end bg-[#181A18]/60 backdrop-blur-xs"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-2xl h-full overflow-y-auto bg-[#EBE7DF] dark:bg-[#181A18] border-l border-[#D4CEC2] dark:border-[#343A35] shadow-2xl flex flex-col">
        {/* Sticky Drawer Header */}
        <div className="sticky top-0 z-10 bg-[#F7F5F0] dark:bg-[#242825] border-b border-[#D4CEC2] dark:border-[#343A35] px-5 py-4 space-y-3">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <ShieldAlert className="w-4 h-4 text-[#C96F43] shrink-0" />
                <h2 className="font-display text-base font-bold text-[#1A1D1A] dark:text-[#F2EFE9] truncate">
                  Safety Recalls — {asset.name}
                </h2>
              </div>
              <p className="text-xs text-[#555B55] dark:text-[#9FA6A0] mt-0.5">
                {asset.year} {asset.make} {asset.model}
                {asset.vin ? ` · VIN ${asset.vin}` : ''}
              </p>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close safety recalls drawer"
              className="p-1.5 rounded-lg text-[#555B55] dark:text-[#9FA6A0] hover:bg-[#EBE7DF] dark:hover:bg-[#181A18]"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          {/* Region Toggle */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div
              role="group"
              aria-label="Recall registry region"
              className="inline-flex rounded-lg bg-[#E3DED4] dark:bg-[#181A18] p-1 gap-1"
            >
              {REGION_OPTIONS.map((opt) => {
                const active = region === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => handleRegionChange(opt.id)}
                    className={`min-h-[34px] px-3 rounded-md text-xs font-semibold transition-colors ${
                      active
                        ? 'bg-[#F7F5F0] dark:bg-[#242825] text-[#1A1D1A] dark:text-[#F2EFE9] shadow-xs'
                        : 'text-[#555B55] dark:text-[#9FA6A0] hover:text-[#1A1D1A] dark:hover:text-[#F2EFE9]'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>

            <button
              type="button"
              onClick={() => void runLookup()}
              disabled={loading}
              className="min-h-[34px] px-3 rounded-lg border border-[#D4CEC2] dark:border-[#343A35] text-xs font-semibold text-[#1A1D1A] dark:text-[#F2EFE9] hover:border-[#87968D] inline-flex items-center gap-1.5 disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 text-[#87968D] ${loading ? 'animate-spin' : ''}`} />
              Check Now
            </button>
          </div>

          {/* Adjustable Make / Model / Year search inputs */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void runLookup();
            }}
            className="grid grid-cols-12 gap-2"
          >
            <input
              type="number"
              aria-label="Model year"
              min={1950}
              max={2040}
              value={queryYear}
              onChange={(e) => setQueryYear(e.target.value)}
              placeholder="Year"
              className="col-span-3 h-9 px-2.5 rounded-lg border border-[#D4CEC2] dark:border-[#343A35] bg-[#EBE7DF]/50 dark:bg-[#181A18] text-xs font-mono tabular-nums"
            />
            <input
              type="text"
              aria-label="Vehicle make"
              value={queryMake}
              onChange={(e) => setQueryMake(e.target.value)}
              placeholder="Make (e.g. Toyota)"
              className="col-span-4 h-9 px-2.5 rounded-lg border border-[#D4CEC2] dark:border-[#343A35] bg-[#EBE7DF]/50 dark:bg-[#181A18] text-xs"
            />
            <input
              type="text"
              aria-label="Vehicle model"
              value={queryModel}
              onChange={(e) => setQueryModel(e.target.value)}
              placeholder="Model (e.g. Tundra)"
              className="col-span-5 h-9 px-2.5 rounded-lg border border-[#D4CEC2] dark:border-[#343A35] bg-[#EBE7DF]/50 dark:bg-[#181A18] text-xs"
            />
          </form>

          <p className="text-[11px] text-[#555B55] dark:text-[#9FA6A0]">
            Queries official Transport Canada &amp; NHTSA registries by Year / Make / Model. Confirm
            whether a recall applies to your exact VIN with a dealer.
          </p>
        </div>

        {/* Body */}
        <div className="p-5 space-y-4 flex-1">
          {warnings.length > 0 && (
            <div className="rounded-lg border border-[#C96F43]/40 bg-[#C96F43]/10 p-3 text-xs text-[#1A1D1A] dark:text-[#F2EFE9] flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 text-[#C96F43] shrink-0 mt-0.5" />
              <div className="space-y-0.5">
                {warnings.map((w, idx) => (
                  <p key={idx}>{w}</p>
                ))}
              </div>
            </div>
          )}

          {loading ? (
            <div className="rounded-xl bg-[#F7F5F0] dark:bg-[#242825] border border-[#D4CEC2] dark:border-[#343A35] p-10 text-center space-y-2">
              <Loader2 className="w-6 h-6 text-[#87968D] animate-spin mx-auto" />
              <p className="text-xs font-medium text-[#555B55] dark:text-[#9FA6A0]">
                Checking {region === 'ca' ? 'Transport Canada' : region === 'us' ? 'NHTSA' : 'Transport Canada & NHTSA'} safety recalls…
              </p>
            </div>
          ) : error ? (
            <div
              role="alert"
              className="rounded-xl bg-[#F7F5F0] dark:bg-[#242825] border border-[#C96F43]/50 p-5 space-y-3"
            >
              <div className="flex items-start gap-2.5">
                <AlertTriangle className="w-4 h-4 text-[#C96F43] shrink-0 mt-0.5" />
                <div className="space-y-1">
                  <p className="text-xs font-semibold text-[#1A1D1A] dark:text-[#F2EFE9]">
                    Recall lookup unavailable
                  </p>
                  <p className="text-xs text-[#555B55] dark:text-[#9FA6A0]">{error}</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => void runLookup()}
                className="min-h-[36px] px-3 rounded-lg bg-[#C96F43] hover:bg-[#B05B32] text-white text-xs font-semibold"
              >
                Try Again
              </button>
            </div>
          ) : hasSearched && recalls.length === 0 ? (
            <div className="rounded-xl bg-[#F7F5F0] dark:bg-[#242825] border border-[#D4CEC2] dark:border-[#343A35] p-8 text-center space-y-3">
              <ShieldCheck className="w-7 h-7 text-[#87968D] mx-auto" />
              <div className="space-y-1">
                <p className="text-sm font-semibold text-[#1A1D1A] dark:text-[#F2EFE9]">
                  No recalls found for {queryYear} {queryMake} {queryModel}
                </p>
                <p className="text-xs text-[#555B55] dark:text-[#9FA6A0] max-w-md mx-auto">
                  {region === 'ca'
                    ? 'Transport Canada returned zero recall records for this exact Make/Model/Year.'
                    : region === 'us'
                    ? 'NHTSA returned zero recall records for this exact Make/Model/Year.'
                    : 'Neither Transport Canada nor NHTSA returned recall records for this Make/Model/Year.'}
                </p>
              </div>
              {baseModelHint && (
                <button
                  type="button"
                  onClick={() => {
                    setQueryModel(baseModelHint);
                    void runLookup({ model: baseModelHint });
                  }}
                  className="min-h-[36px] px-3.5 rounded-lg border border-[#D4CEC2] dark:border-[#343A35] bg-[#EBE7DF]/60 dark:bg-[#181A18] hover:border-[#87968D] text-xs font-semibold text-[#1A1D1A] dark:text-[#F2EFE9]"
                >
                  Try base model &ldquo;{baseModelHint}&rdquo;
                </button>
              )}
            </div>
          ) : (
            <div className="space-y-3">
              <div className="flex items-center justify-between text-xs text-[#555B55] dark:text-[#9FA6A0]">
                <span className="font-mono tabular-nums font-semibold text-[#1A1D1A] dark:text-[#F2EFE9]">
                  {recalls.length} {recalls.length === 1 ? 'recall' : 'recalls'} found
                </span>
                <span>Newest first</span>
              </div>

              {recalls.map((recall) => {
                const key = `${recall.source}:${recall.recallNumber}`;
                const alreadyLogged = isRecallAlreadyLogged(recall);
                const isLogging = loggingKey === key;

                return (
                  <article
                    key={key}
                    className="rounded-xl bg-[#F7F5F0] dark:bg-[#242825] border border-[#D4CEC2] dark:border-[#343A35] p-4 space-y-3"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="space-y-1 min-w-0">
                        <div className="flex flex-wrap items-center gap-2 text-[11px] font-mono tabular-nums">
                          <span
                            className={`px-2 py-0.5 rounded font-semibold ${
                              recall.source === 'tc'
                                ? 'bg-[#C96F43]/15 text-[#C96F43]'
                                : 'bg-[#87968D]/20 text-[#4E5E55] dark:text-[#B5C4BB]'
                            }`}
                          >
                            {recall.source === 'tc' ? 'Transport Canada' : 'NHTSA (US)'}
                          </span>
                          <span className="font-bold text-[#1A1D1A] dark:text-[#F2EFE9]">
                            #{recall.recallNumber}
                          </span>
                          {recall.manufacturerRecallNumber && (
                            <span className="text-[#555B55] dark:text-[#9FA6A0]">
                              · Mfr {recall.manufacturerRecallNumber}
                            </span>
                          )}
                          {recall.recallDate && (
                            <span className="text-[#555B55] dark:text-[#9FA6A0]">
                              · {recall.recallDate}
                            </span>
                          )}
                        </div>
                        <h3 className="text-sm font-bold text-[#1A1D1A] dark:text-[#F2EFE9]">
                          {recall.component}
                        </h3>
                      </div>

                      {(recall.parkIt || recall.parkOutside) && (
                        <span className="px-2 py-0.5 rounded bg-[#B8432E]/15 text-[#B8432E] dark:text-[#F07E68] text-[11px] font-semibold">
                          {recall.parkIt ? 'Do Not Drive' : 'Park Outside'}
                        </span>
                      )}
                    </div>

                    <div className="space-y-2 text-xs text-[#1A1D1A] dark:text-[#F2EFE9] leading-relaxed">
                      <p>{recall.summary}</p>
                      {recall.consequence && (
                        <p className="text-[#555B55] dark:text-[#9FA6A0]">
                          <strong className="text-[#1A1D1A] dark:text-[#F2EFE9]">
                            Safety Risk:{' '}
                          </strong>
                          {recall.consequence}
                        </p>
                      )}
                      {recall.remedy && (
                        <p className="text-[#555B55] dark:text-[#9FA6A0]">
                          <strong className="text-[#1A1D1A] dark:text-[#F2EFE9]">
                            Corrective Action:{' '}
                          </strong>
                          {recall.remedy}
                        </p>
                      )}
                    </div>

                    <div className="pt-2.5 border-t border-[#D4CEC2]/70 dark:border-[#343A35]/70 flex flex-wrap items-center justify-between gap-2">
                      <a
                        href={recall.officialUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 text-xs font-medium text-[#555B55] dark:text-[#9FA6A0] hover:text-[#1A1D1A] dark:hover:text-[#F2EFE9]"
                      >
                        <ExternalLink className="w-3.5 h-3.5 text-[#87968D]" />
                        Official Notice
                      </a>

                      {alreadyLogged ? (
                        <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#4E5E55] dark:text-[#A7C1B2]">
                          <CheckCircle2 className="w-4 h-4 text-[#87968D]" />
                          Logged in Issues
                        </span>
                      ) : (
                        <button
                          type="button"
                          disabled={isLogging}
                          onClick={() => void handleLogRecallAsIssue(recall)}
                          className="min-h-[36px] px-3 rounded-lg bg-[#C96F43] hover:bg-[#B05B32] disabled:opacity-50 text-white text-xs font-semibold inline-flex items-center gap-1.5 transition-colors"
                        >
                          {isLogging ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <PlusCircle className="w-3.5 h-3.5" />
                          )}
                          Log as Issue
                        </button>
                      )}
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
