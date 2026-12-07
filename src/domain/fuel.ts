import {
  US_GALLON_TO_LITRES,
  type CurrencyCode,
  type Expense,
  type ExpenseReviewFlag,
  type FuelAnomaly,
  type FuelEconomyPoint,
  type FuelGrade,
  type FuelPricePeriodSummary,
  type FuelPricePoint,
  type FuelPriceTimePeriod,
  type Vehicle,
  type VolumeUnit,
} from '../types';
import {
  compareExpensesAsc,
  computeMedian,
  formatNumber,
  parseUtcDateMs,
} from './shared';

export function lPer100KmToMpgUs(lPer100Km: number): number {
  if (!Number.isFinite(lPer100Km) || lPer100Km <= 0) return 0;
  return Number((235.214583 / lPer100Km).toFixed(1));
}

export function getEffectivePricePerLitre(
  exp: Pick<Expense, 'pricePerLitre' | 'pumpDiscountPerLitre' | 'totalCost' | 'litres'>
): number | null {
  const discount =
    typeof exp.pumpDiscountPerLitre === 'number' && exp.pumpDiscountPerLitre > 0
      ? exp.pumpDiscountPerLitre
      : 0;
  if (typeof exp.pricePerLitre === 'number' && exp.pricePerLitre > 0) {
    return Math.max(0, Number((exp.pricePerLitre - discount).toFixed(4)));
  }
  if (typeof exp.litres === 'number' && exp.litres > 0 && exp.totalCost >= 0) {
    return Number((exp.totalCost / exp.litres).toFixed(4));
  }
  return null;
}

/**
 * Converts a canonical CAD $/L pump discount into the equivalent discount per unit
 * of the user's current input volume unit and currency.
 */
export function getPumpDiscountInInputUnit(
  discountPerLitreCad: number,
  volumeUnit: VolumeUnit = 'L',
  currency: CurrencyCode = 'CAD',
  exchangeRateToCad = 1
): number {
  if (!Number.isFinite(discountPerLitreCad) || discountPerLitreCad <= 0) return 0;
  const litresPerUnit = volumeUnit === 'gal' ? US_GALLON_TO_LITRES : 1;
  const fx =
    currency === 'USD' && Number.isFinite(exchangeRateToCad) && exchangeRateToCad > 0
      ? exchangeRateToCad
      : 1;
  return (discountPerLitreCad * litresPerUnit) / fx;
}

export interface FuelTriFieldInput {
  litres: string;
  pricePerLitre: string;
  totalCost: string;
  pumpDiscountPerLitre: string;
  volumeUnit: VolumeUnit;
  currency: CurrencyCode;
  exchangeRateToCad: string;
  target: 'litres' | 'pricePerLitre' | 'totalCost';
}

export interface FuelTriFieldResult {
  litres: string;
  pricePerLitre: string;
  totalCost: string;
}

/**
 * Computes the target field among Volume, posted Price/unit, and net Total Amount paid
 * while applying any optional per-litre CAD pump discount to the net total paid.
 */
export function calculateFuelTriFields(input: FuelTriFieldInput): FuelTriFieldResult {
  const {
    litres,
    pricePerLitre,
    totalCost,
    pumpDiscountPerLitre,
    volumeUnit,
    currency,
    exchangeRateToCad,
    target,
  } = input;

  const lNum = parseFloat(litres);
  const pNum = parseFloat(pricePerLitre);
  const tNum = parseFloat(totalCost);
  const dNum = parseFloat(pumpDiscountPerLitre);
  const fxNum = parseFloat(exchangeRateToCad);

  const discountInInputUnit = getPumpDiscountInInputUnit(
    Number.isFinite(dNum) && dNum > 0 ? dNum : 0,
    volumeUnit,
    currency,
    Number.isFinite(fxNum) && fxNum > 0 ? fxNum : 1.38
  );

  if (
    target === 'totalCost' &&
    Number.isFinite(lNum) &&
    Number.isFinite(pNum) &&
    lNum >= 0 &&
    pNum >= 0
  ) {
    const netUnitPrice = Math.max(0, pNum - discountInInputUnit);
    return { litres, pricePerLitre, totalCost: (lNum * netUnitPrice).toFixed(2) };
  }

  if (
    target === 'pricePerLitre' &&
    Number.isFinite(tNum) &&
    Number.isFinite(lNum) &&
    lNum > 0 &&
    tNum >= 0
  ) {
    return {
      litres,
      pricePerLitre: (tNum / lNum + discountInInputUnit).toFixed(3),
      totalCost,
    };
  }

  if (
    target === 'litres' &&
    Number.isFinite(tNum) &&
    Number.isFinite(pNum) &&
    tNum >= 0
  ) {
    const netUnitPrice = Math.max(0, pNum - discountInInputUnit);
    if (netUnitPrice > 0) {
      return { litres: (tNum / netUnitPrice).toFixed(3), pricePerLitre, totalCost };
    }
  }

  return { litres, pricePerLitre, totalCost };
}

/**
 * Computes a vehicle's median L/100km across valid full-tank intervals
 * (excluding estimated-odometer legs) for missing-odometer estimation.
 */
export function getVehicleMedianLPer100Km(
  allExpenses: Expense[],
  vehicles: Vehicle[],
  vehicleId: string
): number | null {
  if (!vehicleId) return null;
  const scoped = allExpenses.filter((e) => !e.deletedAt && e.vehicleId === vehicleId);
  const points = calculateFuelEconomySeries(scoped, vehicles);
  return computeMedian(points.map((p) => p.lPer100Km));
}

const HARD_MIN_PRICE_PER_LITRE = 0.4;
const HARD_MAX_PRICE_PER_LITRE = 3.5;

/**
 * Dynamic runtime anomaly & suspicious transaction detector across a household's ledger:
 * - Fuel Economy Outliers (`l100km_low` / `l100km_high`, separate towing vs. unladen medians when >= 5 towing fills)
 * - Unit Price Outliers (`price_low` / `price_high`, ±30% vs. 10-nearest rolling median + hard $0.40–$3.50/L bounds)
 * - Estimated Odometer (`odometer_estimated`)
 * - Tank Capacity (`over_tank_capacity`), Zero Volume (`zero_volume`), and Odometer Regression (`odometer_regression`)
 */
export function detectFuelAnomalies(
  expenses: Expense[],
  vehicles: Vehicle[]
): Map<string, FuelAnomaly[]> {
  const anomalyMap = new Map<string, FuelAnomaly[]>();
  const vehicleMap = new Map(vehicles.map((v) => [v.id, v]));

  const pushAnomaly = (expenseId: string, anomaly: FuelAnomaly) => {
    const list = anomalyMap.get(expenseId) || [];
    list.push(anomaly);
    anomalyMap.set(expenseId, list);
  };

  // Group non-deleted expenses by vehicle
  const byVehicle = new Map<string, Expense[]>();
  for (const exp of expenses) {
    if (exp.deletedAt) continue;
    const list = byVehicle.get(exp.vehicleId) || [];
    list.push(exp);
    byVehicle.set(exp.vehicleId, list);
  }

  for (const [vehicleId, vExpenses] of byVehicle.entries()) {
    const vehicle = vehicleMap.get(vehicleId);

    // 1. Estimated odometer, zero volume, and over-tank-capacity checks
    for (const exp of vExpenses) {
      if (exp.odometerEstimated === true) {
        const reason = 'Odometer reading is estimated — verify or enter actual reading';
        pushAnomaly(exp.id, {
          code: 'odometer_estimated',
          severity: 'warning',
          label: 'Est. odometer',
          reason,
          detail: reason,
        });
      }

      if (exp.type === 'fuel') {
        if (exp.isDraft === true) {
          const reason = 'Draft receipt — add volume and cost to complete';
          pushAnomaly(exp.id, {
            code: 'draft_receipt',
            severity: 'warning',
            label: 'Draft',
            reason,
            detail: reason,
          });
        } else if (!exp.litres || exp.litres <= 0) {
          const reason = 'Fuel volume must be greater than 0 L to calculate fuel economy.';
          pushAnomaly(exp.id, {
            code: 'zero_volume',
            severity: 'error',
            label: 'Missing volume',
            reason,
            detail: reason,
          });
        } else if (
          vehicle?.fuelTankCapacityLitres &&
          vehicle.fuelTankCapacityLitres > 0 &&
          exp.litres > vehicle.fuelTankCapacityLitres * 1.05
        ) {
          const reason = `${exp.litres.toFixed(1)} L exceeds ${vehicle.name} tank capacity (${vehicle.fuelTankCapacityLitres} L + 5% tolerance).`;
          pushAnomaly(exp.id, {
            code: 'over_tank_capacity',
            severity: 'warning',
            label: 'Over tank cap',
            reason,
            detail: reason,
          });
        }
      }
    }

    // 2. Chronological odometer regression check (grouped by exact date+time slot)
    const odoEntries = vExpenses
      .filter((e) => e.odometer > 0)
      .sort((a, b) => {
        const dCmp = a.date.localeCompare(b.date);
        if (dCmp !== 0) return dCmp;
        return (a.time || '').localeCompare(b.time || '');
      });

    let maxEarlierOdo = 0;
    let slotIdx = 0;
    while (slotIdx < odoEntries.length) {
      const slotDate = odoEntries[slotIdx].date;
      const slotTime = odoEntries[slotIdx].time || '';
      let slotEnd = slotIdx;
      while (
        slotEnd < odoEntries.length &&
        odoEntries[slotEnd].date === slotDate &&
        (odoEntries[slotEnd].time || '') === slotTime
      ) {
        slotEnd += 1;
      }

      let slotMax = maxEarlierOdo;
      for (let k = slotIdx; k < slotEnd; k += 1) {
        const exp = odoEntries[k];
        if (maxEarlierOdo > exp.odometer) {
          const reason = `Odometer ${formatNumber(exp.odometer)} km is lower than earlier logged ${formatNumber(maxEarlierOdo)} km.`;
          pushAnomaly(exp.id, {
            code: 'odometer_regression',
            severity: 'warning',
            label: 'Odometer drop',
            reason,
            detail: reason,
          });
        }
        if (exp.odometer > slotMax) slotMax = exp.odometer;
      }
      maxEarlierOdo = slotMax;
      slotIdx = slotEnd;
    }

    // 3. Unit Price Outlier check (`price_low` / `price_high`)
    interface PricedFuelEntry {
      exp: Expense;
      netPpl: number;
      dateMs: number;
    }
    const pricedEntries: PricedFuelEntry[] = vExpenses
      .filter((e) => e.type === 'fuel' && e.isDraft !== true)
      .sort(compareExpensesAsc)
      .map((exp) => {
        const netPpl =
          getEffectivePricePerLitre(exp) ??
          (typeof exp.litres === 'number' && exp.litres > 0 && exp.totalCost > 0
            ? exp.totalCost / exp.litres
            : null);
        return {
          exp,
          netPpl: netPpl !== null && Number.isFinite(netPpl) && netPpl > 0 ? netPpl : 0,
          dateMs: parseUtcDateMs(exp.date) ?? 0,
        };
      })
      .filter((item) => item.netPpl > 0);

    for (let i = 0; i < pricedEntries.length; i += 1) {
      const current = pricedEntries[i];
      if (current.netPpl < HARD_MIN_PRICE_PER_LITRE) {
        const reason = `$${current.netPpl.toFixed(3)}/L is below sanity bound ($${HARD_MIN_PRICE_PER_LITRE.toFixed(2)}/L) — check total cost, volume, or decimal typo`;
        pushAnomaly(current.exp.id, {
          code: 'price_low',
          severity: 'error',
          label: 'Low $/L',
          reason,
          detail: reason,
        });
        continue;
      }
      if (current.netPpl > HARD_MAX_PRICE_PER_LITRE) {
        const reason = `$${current.netPpl.toFixed(3)}/L exceeds sanity bound ($${HARD_MAX_PRICE_PER_LITRE.toFixed(2)}/L) — check gal/L unit mismatch or decimal typo`;
        pushAnomaly(current.exp.id, {
          code: 'price_high',
          severity: 'error',
          label: 'High $/L',
          reason,
          detail: reason,
        });
        continue;
      }

      // Need at least 3 peer fuel entries to evaluate rolling median ±30%
      if (pricedEntries.length < 4) continue;

      const peers = pricedEntries
        .map((candidate, idx) => ({
          idx,
          netPpl: candidate.netPpl,
          timeDiff: Math.abs(candidate.dateMs - current.dateMs),
          indexDiff: Math.abs(idx - i),
        }))
        .filter((p) => p.idx !== i)
        .sort((a, b) => a.timeDiff - b.timeDiff || a.indexDiff - b.indexDiff)
        .slice(0, 10);

      const rollingMedian = computeMedian(peers.map((p) => p.netPpl));
      if (!rollingMedian || rollingMedian <= 0) continue;

      const baselineLabel = peers.length >= 10 ? 'rolling median' : 'lifetime median';
      if (current.netPpl < rollingMedian * 0.7) {
        const pct = Math.round((1 - current.netPpl / rollingMedian) * 100);
        const reason = `$${current.netPpl.toFixed(3)}/L is ${pct}% below ${baselineLabel} ($${rollingMedian.toFixed(3)}/L) — check total cost, volume, or currency`;
        pushAnomaly(current.exp.id, {
          code: 'price_low',
          severity: 'warning',
          label: 'Low $/L',
          reason,
          detail: reason,
        });
      } else if (current.netPpl > rollingMedian * 1.3) {
        const pct = Math.round((current.netPpl / rollingMedian - 1) * 100);
        const reason = `$${current.netPpl.toFixed(3)}/L is ${pct}% above ${baselineLabel} ($${rollingMedian.toFixed(3)}/L) — check gal/L unit mismatch, currency, or typo`;
        pushAnomaly(current.exp.id, {
          code: 'price_high',
          severity: 'warning',
          label: 'High $/L',
          reason,
          detail: reason,
        });
      }
    }

    // 4. Fuel Economy Outlier check (`l100km_low` / `l100km_high`)
    // Include isDraft entries in the chronological chain so they break L/100km spans cleanly
    const fuelLogs = vExpenses
      .filter(
        (e) =>
          e.type === 'fuel' &&
          (e.isDraft === true || (Boolean(e.litres && e.litres > 0) && e.odometer > 0))
      )
      .sort((a, b) => {
        if (a.odometer > 0 && b.odometer > 0 && a.odometer !== b.odometer) {
          return a.odometer - b.odometer;
        }
        const dateCmp = a.date.localeCompare(b.date);
        if (dateCmp !== 0) return dateCmp;
        return (a.time || '').localeCompare(b.time || '');
      });

    const firstNonDraftFuel = fuelLogs.find((e) => e.isDraft !== true && e.odometer > 0);
    const hasExplicitBaseline =
      Boolean(vehicle?.initialOdometerDate) &&
      typeof vehicle?.initialOdometer === 'number' &&
      vehicle.initialOdometer >= 0 &&
      Boolean(firstNonDraftFuel) &&
      firstNonDraftFuel!.date >= (vehicle?.initialOdometerDate || '') &&
      firstNonDraftFuel!.odometer > (vehicle?.initialOdometer ?? 0);

    let lastFullOdometer: number | null = hasExplicitBaseline ? vehicle!.initialOdometer : null;
    let lastFullEstimated = false;
    let accumulatedLitres = 0;
    let accumulatedTowing = false;

    interface ValidInterval {
      expenseId: string;
      lPer100Km: number;
      isTowing: boolean;
    }
    const validIntervals: ValidInterval[] = [];

    for (const entry of fuelLogs) {
      // Draft fuel entries break the chain and clear the anchor so both this row and the next fill-up skip L/100km
      if (entry.isDraft === true) {
        lastFullOdometer = null;
        lastFullEstimated = false;
        accumulatedLitres = 0;
        accumulatedTowing = false;
        continue;
      }

      const isFull = entry.isFullTank !== false;
      const litres = entry.litres || 0;

      if (entry.missedFillUp) {
        lastFullOdometer = isFull ? entry.odometer : null;
        lastFullEstimated = isFull ? Boolean(entry.odometerEstimated) : false;
        accumulatedLitres = 0;
        accumulatedTowing = false;
        continue;
      }

      if (lastFullOdometer === null) {
        if (isFull) {
          lastFullOdometer = entry.odometer;
          lastFullEstimated = Boolean(entry.odometerEstimated);
          accumulatedLitres = 0;
          accumulatedTowing = false;
        }
        continue;
      }

      if (!isFull) {
        accumulatedLitres += litres;
        if (entry.towing) accumulatedTowing = true;
        continue;
      }

      const distanceKm = entry.odometer - lastFullOdometer;
      const totalLitres = accumulatedLitres + litres;
      const isTowing = Boolean(entry.towing || accumulatedTowing);

      if (!lastFullEstimated && !entry.odometerEstimated && distanceKm > 5 && totalLitres > 0) {
        const lPer100Km = (totalLitres / distanceKm) * 100;
        if (Number.isFinite(lPer100Km) && lPer100Km > 0) {
          validIntervals.push({
            expenseId: entry.id,
            lPer100Km,
            isTowing,
          });
        }
      }

      lastFullOdometer = entry.odometer;
      lastFullEstimated = Boolean(entry.odometerEstimated);
      accumulatedLitres = 0;
      accumulatedTowing = false;
    }

    if (validIntervals.length >= 5) {
      const overallMedian = computeMedian(validIntervals.map((iv) => iv.lPer100Km));
      if (overallMedian && overallMedian > 0) {
        const towingIntervals = validIntervals.filter((iv) => iv.isTowing);
        const unladenIntervals = validIntervals.filter((iv) => !iv.isTowing);
        const useSeparateTowing = towingIntervals.length >= 5;
        const towingMedian = useSeparateTowing
          ? computeMedian(towingIntervals.map((iv) => iv.lPer100Km)) || overallMedian
          : overallMedian;
        const unladenMedian =
          useSeparateTowing && unladenIntervals.length >= 5
            ? computeMedian(unladenIntervals.map((iv) => iv.lPer100Km)) || overallMedian
            : overallMedian;

        for (const iv of validIntervals) {
          const baselineMedian = iv.isTowing ? towingMedian : unladenMedian;
          const scopeLabel = useSeparateTowing
            ? iv.isTowing
              ? 'towing'
              : 'unladen'
            : 'lifetime';

          if (iv.lPer100Km < baselineMedian * 0.65) {
            const pct = Math.round((1 - iv.lPer100Km / baselineMedian) * 100);
            const reason = `${iv.lPer100Km.toFixed(2)} L/100km is ${pct}% below ${scopeLabel} median (${baselineMedian.toFixed(2)}) — check for missed fill-up, partial tank, or gal/L unit mismatch`;
            pushAnomaly(iv.expenseId, {
              code: 'l100km_low',
              severity: iv.lPer100Km < baselineMedian * 0.45 ? 'error' : 'warning',
              label: 'Low L/100km',
              reason,
              detail: reason,
            });
          } else if (iv.lPer100Km > baselineMedian * 1.45) {
            const pct = Math.round((iv.lPer100Km / baselineMedian - 1) * 100);
            const reason = `${iv.lPer100Km.toFixed(2)} L/100km is ${pct}% above ${scopeLabel} median (${baselineMedian.toFixed(2)}) — check for missed fill-up, partial tank, or gal/L unit mismatch`;
            pushAnomaly(iv.expenseId, {
              code: 'l100km_high',
              severity: iv.lPer100Km > baselineMedian * 2.0 ? 'error' : 'warning',
              label: 'High L/100km',
              reason,
              detail: reason,
            });
          }
        }
      }
    }
  }

  return anomalyMap;
}

/**
 * Validates an expense against dynamic fuel anomaly rules, tank capacity (+5% tolerance),
 * estimated odometer status, and chronological odometer ordering for Ledger "Review" badges.
 */
export function getExpenseReviewFlags(
  exp: Expense,
  allExpenses: Expense[],
  vehicles: Vehicle[]
): ExpenseReviewFlag[] {
  const hasTarget = allExpenses.some((e) => e.id === exp.id);
  const pool = hasTarget ? allExpenses : [...allExpenses, exp];
  return detectFuelAnomalies(pool, vehicles).get(exp.id) || [];
}

/**
 * Dynamic full-tank fuel economy math:
 * - Sorts each vehicle's fuel logs chronologically.
 * - Rolls partial fill-ups (`isFullTank === false`) forward until the next full tank.
 * - Respects `missedFillUp === true`: skips computing a distorted economy point, discards
 *   unclosed prior partials, and resets the baseline anchor on this fill-up's odometer.
 * - Excludes legs whose start or end odometer has `odometerEstimated === true`.
 * - Tracks Towing and Off-Road segments separately so paved unladen L/100km stays pure.
 */
export function calculateFuelEconomySeries(
  allExpenses: Expense[],
  vehicles: Vehicle[],
  dateBounds?: { start: string | null; end: string | null }
): FuelEconomyPoint[] {
  const vehicleMap = new Map(vehicles.map((v) => [v.id, v]));
  const fuelByVehicle = new Map<string, Expense[]>();

  for (const exp of allExpenses) {
    if (exp.deletedAt) continue;
    if (exp.type !== 'fuel') continue;
    // Keep isDraft entries in the sequence so they break L/100km chains cleanly
    if (exp.isDraft !== true && (!exp.litres || exp.litres <= 0 || exp.odometer <= 0)) continue;
    const list = fuelByVehicle.get(exp.vehicleId) || [];
    list.push(exp);
    fuelByVehicle.set(exp.vehicleId, list);
  }

  const points: FuelEconomyPoint[] = [];

  for (const [vehicleId, fuelLogs] of fuelByVehicle.entries()) {
    const vehicle = vehicleMap.get(vehicleId);
    const sorted = [...fuelLogs].sort((a, b) => {
      if (a.odometer > 0 && b.odometer > 0 && a.odometer !== b.odometer) {
        return a.odometer - b.odometer;
      }
      const dateCmp = a.date.localeCompare(b.date);
      if (dateCmp !== 0) return dateCmp;
      return (a.time || '').localeCompare(b.time || '');
    });

    const firstNonDraft = sorted.find((e) => e.isDraft !== true && e.odometer > 0);
    const hasExplicitBaseline =
      Boolean(vehicle?.initialOdometerDate) &&
      typeof vehicle?.initialOdometer === 'number' &&
      vehicle.initialOdometer >= 0 &&
      Boolean(firstNonDraft) &&
      firstNonDraft!.date >= (vehicle?.initialOdometerDate || '') &&
      firstNonDraft!.odometer > (vehicle?.initialOdometer ?? 0);

    let lastFullOdometer: number | null = hasExplicitBaseline
      ? vehicle!.initialOdometer
      : null;
    let lastFullEstimated = false;
    let accumulatedLitres = 0;
    let accumulatedPartials = false;
    let accumulatedTowing = false;
    let accumulatedOffRoad = false;

    for (const entry of sorted) {
      // Draft fuel-up: break chain completely so both this entry and the immediately following fill-up skip L/100km
      if (entry.isDraft === true) {
        lastFullOdometer = null;
        lastFullEstimated = false;
        accumulatedLitres = 0;
        accumulatedPartials = false;
        accumulatedTowing = false;
        accumulatedOffRoad = false;
        continue;
      }

      const isFull = entry.isFullTank !== false;
      const litres = entry.litres || 0;

      // Missed previous fill-up: discard pending partials, skip interval, reset baseline anchor
      if (entry.missedFillUp) {
        lastFullOdometer = isFull ? entry.odometer : null;
        lastFullEstimated = isFull ? Boolean(entry.odometerEstimated) : false;
        accumulatedLitres = 0;
        accumulatedPartials = false;
        accumulatedTowing = false;
        accumulatedOffRoad = false;
        continue;
      }

      if (lastFullOdometer === null) {
        if (isFull) {
          lastFullOdometer = entry.odometer;
          lastFullEstimated = Boolean(entry.odometerEstimated);
          accumulatedLitres = 0;
          accumulatedPartials = false;
          accumulatedTowing = false;
          accumulatedOffRoad = false;
        }
        continue;
      }

      if (!isFull) {
        accumulatedLitres += litres;
        accumulatedPartials = true;
        if (entry.towing) accumulatedTowing = true;
        if (entry.isOffRoad) accumulatedOffRoad = true;
        continue;
      }

      const distanceKm = entry.odometer - lastFullOdometer;
      const totalLitres = accumulatedLitres + litres;
      const isTowing = Boolean(entry.towing || accumulatedTowing);
      const isOffRoad = Boolean(entry.isOffRoad || accumulatedOffRoad);

      // Exclude legs whose start or end odometer is estimated from per-tank L/100km
      if (!lastFullEstimated && !entry.odometerEstimated && distanceKm > 5 && totalLitres > 0) {
        const lPer100Km = (totalLitres / distanceKm) * 100;
        if (lPer100Km >= 2 && lPer100Km <= 60) {
          const inDateBounds =
            (!dateBounds?.start || entry.date >= dateBounds.start) &&
            (!dateBounds?.end || entry.date <= dateBounds.end);

          if (inDateBounds) {
            const grossPpl =
              entry.pricePerLitre && entry.pricePerLitre > 0
                ? entry.pricePerLitre
                : Number((entry.totalCost / litres).toFixed(4));
            const effPpl = getEffectivePricePerLitre(entry) ?? grossPpl;
            points.push({
              expenseId: entry.id,
              vehicleId,
              vehicleName: vehicle?.name || 'Unknown Vehicle',
              date: entry.date,
              time: entry.time,
              odometer: entry.odometer,
              distanceKm,
              litresUsed: totalLitres,
              lPer100Km: Number(lPer100Km.toFixed(2)),
              mpgUs: lPer100KmToMpgUs(lPer100Km),
              towing: isTowing,
              isOffRoad,
              hadPartialFillUps: accumulatedPartials,
              costPerLitre: Number(grossPpl.toFixed(3)),
              effectivePricePerLitre: Number(effPpl.toFixed(3)),
            });
          }
        }
      }

      lastFullOdometer = entry.odometer;
      lastFullEstimated = Boolean(entry.odometerEstimated);
      accumulatedLitres = 0;
      accumulatedPartials = false;
      accumulatedTowing = false;
      accumulatedOffRoad = false;
    }
  }

  return points.sort((a, b) => {
    const dCmp = a.date.localeCompare(b.date);
    if (dCmp !== 0) return dCmp;
    const tCmp = (a.time || '').localeCompare(b.time || '');
    if (tCmp !== 0) return tCmp;
    return a.odometer - b.odometer;
  });
}

/**
 * Resolves inclusive YYYY-MM-DD start/end bounds for the Dashboard Historical Fuel Prices chart.
 */
export function getFuelPricePeriodBounds(
  period: FuelPriceTimePeriod,
  referenceDate: Date = new Date()
): { start: string | null; end: string | null } {
  const end = referenceDate.toISOString().slice(0, 10);
  if (period === 'all') {
    return { start: null, end: null };
  }
  if (period === 'ytd') {
    return { start: `${referenceDate.getFullYear()}-01-01`, end };
  }
  const startDate = new Date(referenceDate.getTime());
  if (period === '30d') {
    startDate.setDate(startDate.getDate() - 30);
  } else if (period === '90d') {
    startDate.setDate(startDate.getDate() - 90);
  } else if (period === '6m') {
    startDate.setMonth(startDate.getMonth() - 6);
  } else {
    startDate.setFullYear(startDate.getFullYear() - 1);
  }
  return { start: startDate.toISOString().slice(0, 10), end };
}

/**
 * Builds the chronological fuel price per litre history (net CAD/L after pump discounts)
 * along with a 5-fill trailing rolling average and period summary statistics.
 */
export function calculateFuelPriceHistory(
  expenses: Expense[],
  vehicles: Vehicle[],
  options: {
    period?: FuelPriceTimePeriod;
    fuelGrade?: FuelGrade | 'all';
    referenceDate?: Date;
    resolveLocationLabel?: (lat: number, lon: number) => string | undefined;
  } = {}
): FuelPricePeriodSummary {
  const { period = '12m', fuelGrade = 'all', referenceDate, resolveLocationLabel } = options;
  const { start, end } = getFuelPricePeriodBounds(period, referenceDate);
  const vehicleMap = new Map(vehicles.map((v) => [v.id, v]));

  const fuelEntries = expenses
    .filter((exp) => {
      if (exp.type !== 'fuel' || exp.isDraft === true) return false;
      if (fuelGrade !== 'all' && (exp.fuelGrade || 'Regular') !== fuelGrade) return false;
      if (start && exp.date < start) return false;
      if (end && exp.date > end) return false;
      const eff = getEffectivePricePerLitre(exp);
      return eff !== null && eff > 0;
    })
    .sort(compareExpensesAsc);

  const points: FuelPricePoint[] = [];
  let weightedSum = 0;
  let totalLitres = 0;
  let arithmeticSum = 0;
  let totalDiscountSaved = 0;
  let minPoint: FuelPricePoint | null = null;
  let maxPoint: FuelPricePoint | null = null;

  for (let i = 0; i < fuelEntries.length; i += 1) {
    const exp = fuelEntries[i];
    const effective = getEffectivePricePerLitre(exp)!;
    const discount =
      typeof exp.pumpDiscountPerLitre === 'number' && exp.pumpDiscountPerLitre > 0
        ? exp.pumpDiscountPerLitre
        : 0;
    const posted =
      typeof exp.pricePerLitre === 'number' && exp.pricePerLitre > 0
        ? exp.pricePerLitre
        : Number((effective + discount).toFixed(4));

    const windowStart = Math.max(0, i - 4);
    let windowSum = effective;
    for (let j = windowStart; j < i; j += 1) {
      windowSum += points[j].effectivePricePerLitre;
    }
    const rollingAvg = Number((windowSum / (i - windowStart + 1)).toFixed(4));

    const veh = vehicleMap.get(exp.vehicleId);
    const locationLabel =
      typeof exp.latitude === 'number' &&
      typeof exp.longitude === 'number' &&
      resolveLocationLabel
        ? resolveLocationLabel(exp.latitude, exp.longitude)
        : undefined;

    const pt: FuelPricePoint = {
      expenseId: exp.id,
      date: exp.date,
      time: exp.time,
      vehicleId: exp.vehicleId,
      vehicleName: veh?.name || 'Vehicle',
      vehicleColor: veh?.color || '#C96F43',
      postedPricePerLitre: posted,
      effectivePricePerLitre: effective,
      pumpDiscountPerLitre: discount,
      rollingAvgPricePerLitre: rollingAvg,
      litres: exp.litres,
      totalCost: exp.totalCost,
      fuelGrade: exp.fuelGrade || 'Regular',
      vendor: exp.vendor,
      brand: exp.brand,
      locationLabel,
      currency: exp.currency,
    };

    points.push(pt);
    arithmeticSum += effective;
    if (typeof exp.litres === 'number' && exp.litres > 0) {
      weightedSum += effective * exp.litres;
      totalLitres += exp.litres;
      if (discount > 0) {
        totalDiscountSaved += discount * exp.litres;
      }
    }

    if (!minPoint || effective < minPoint.effectivePricePerLitre) {
      minPoint = pt;
    }
    if (!maxPoint || effective > maxPoint.effectivePricePerLitre) {
      maxPoint = pt;
    }
  }

  if (points.length === 0) {
    return {
      points: [],
      startDate: start,
      endDate: end,
      latestPrice: null,
      latestPoint: null,
      averagePrice: null,
      minPrice: null,
      minPoint: null,
      maxPrice: null,
      maxPoint: null,
      deltaFromStart: null,
      deltaPct: null,
      totalDiscountSaved: 0,
    };
  }

  const firstPoint = points[0];
  const latestPoint = points[points.length - 1];
  const averagePrice =
    totalLitres > 0
      ? Number((weightedSum / totalLitres).toFixed(4))
      : Number((arithmeticSum / points.length).toFixed(4));
  const deltaFromStart =
    points.length >= 2
      ? Number((latestPoint.effectivePricePerLitre - firstPoint.effectivePricePerLitre).toFixed(4))
      : null;
  const deltaPct =
    deltaFromStart !== null && firstPoint.effectivePricePerLitre > 0
      ? Number(((deltaFromStart / firstPoint.effectivePricePerLitre) * 100).toFixed(1))
      : null;

  return {
    points,
    startDate: start,
    endDate: end,
    latestPrice: latestPoint.effectivePricePerLitre,
    latestPoint,
    averagePrice,
    minPrice: minPoint?.effectivePricePerLitre ?? null,
    minPoint,
    maxPrice: maxPoint?.effectivePricePerLitre ?? null,
    maxPoint,
    deltaFromStart,
    deltaPct,
    totalDiscountSaved: Number(totalDiscountSaved.toFixed(2)),
  };
}
