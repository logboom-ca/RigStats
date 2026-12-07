export type WearUnit = 'mm' | '32nds' | '%';

export type WearStatus = 'ok' | 'low' | 'replace';

export interface WearReading {
  date: string;
  odometer: number;
  value: number;
}

export interface WearProjectionInput {
  startingValue: number;
  minThreshold: number;
  unit: WearUnit;
  readings: WearReading[];
}

export interface WearProjectionResult {
  unit: WearUnit;
  startingValue: number;
  minThreshold: number;
  currentValue: number | null;
  usableLifeRemainingPct: number | null;
  wearRatePer10kKm: number | null;
  projectedRemainingKm: number | null;
  status: WearStatus;
  hasEnoughData: boolean;
  spanKm: number;
  readingCount: number;
}

export const MIN_WEAR_PROJECTION_SPAN_KM = 1000;
export const LOW_WEAR_PCT_THRESHOLD = 20;
export const LOW_WEAR_REMAINING_KM_THRESHOLD = 5000;

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/**
 * Pure, reusable wear projection engine supporting thickness (`mm`, `32nds`)
 * and percentage (`%`) wear measurements (tires, brake pads, batteries, etc.).
 *
 * - Clamps `usableLifeRemainingPct` to `[0, 100]`.
 * - Requires at least 2 valid readings separated by `>= 1,000 km` to compute
 *   `wearRatePer10kKm` and `projectedRemainingKm`.
 * - Status:
 *   - `'replace'`: `currentValue <= minThreshold`
 *   - `'low'`: `usableLifeRemainingPct <= 20` or `projectedRemainingKm <= 5,000`
 *   - `'ok'`: otherwise
 */
export function calculateWearProjection(input: WearProjectionInput): WearProjectionResult {
  const { startingValue, minThreshold, unit } = input;

  const sortedReadings = (input.readings || [])
    .filter(
      (r) =>
        Number.isFinite(r.value) &&
        r.value >= 0 &&
        Number.isFinite(r.odometer) &&
        r.odometer >= 0
    )
    .sort((a, b) => {
      const dateCmp = (a.date || '').localeCompare(b.date || '');
      if (dateCmp !== 0) return dateCmp;
      return a.odometer - b.odometer;
    });

  if (sortedReadings.length === 0) {
    return {
      unit,
      startingValue,
      minThreshold,
      currentValue: null,
      usableLifeRemainingPct: null,
      wearRatePer10kKm: null,
      projectedRemainingKm: null,
      status: 'ok',
      hasEnoughData: false,
      spanKm: 0,
      readingCount: 0,
    };
  }

  const first = sortedReadings[0];
  const last = sortedReadings[sortedReadings.length - 1];
  const currentValue = Number(last.value.toFixed(2));
  const effectiveStart = Math.max(startingValue, first.value);

  let usableLifeRemainingPct: number;
  if (currentValue <= minThreshold) {
    usableLifeRemainingPct = 0;
  } else if (effectiveStart <= minThreshold) {
    usableLifeRemainingPct = 100;
  } else {
    const rawPct = ((currentValue - minThreshold) / (effectiveStart - minThreshold)) * 100;
    usableLifeRemainingPct = Math.round(clamp(rawPct, 0, 100));
  }

  const spanKm = Math.max(0, Math.round(last.odometer - first.odometer));
  const hasEnoughData = sortedReadings.length >= 2 && spanKm >= MIN_WEAR_PROJECTION_SPAN_KM;

  let wearRatePer10kKm: number | null = null;
  let projectedRemainingKm: number | null = null;

  if (currentValue <= minThreshold) {
    projectedRemainingKm = 0;
  }

  if (hasEnoughData) {
    const wearDelta = first.value - last.value;
    if (wearDelta > 0) {
      wearRatePer10kKm = Number(((wearDelta / spanKm) * 10000).toFixed(2));
      const remainingUsable = Math.max(0, last.value - minThreshold);
      projectedRemainingKm = Math.round((remainingUsable / wearDelta) * spanKm);
    } else {
      wearRatePer10kKm = 0;
      if (currentValue > minThreshold) {
        projectedRemainingKm = null;
      }
    }
  }

  let status: WearStatus = 'ok';
  if (currentValue <= minThreshold) {
    status = 'replace';
  } else if (
    usableLifeRemainingPct <= LOW_WEAR_PCT_THRESHOLD ||
    (projectedRemainingKm !== null && projectedRemainingKm <= LOW_WEAR_REMAINING_KM_THRESHOLD)
  ) {
    status = 'low';
  }

  return {
    unit,
    startingValue: Number(effectiveStart.toFixed(2)),
    minThreshold,
    currentValue,
    usableLifeRemainingPct,
    wearRatePer10kKm,
    projectedRemainingKm,
    status,
    hasEnoughData,
    spanKm,
    readingCount: sortedReadings.length,
  };
}
