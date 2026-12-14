export const US_GALLON_TO_LITRES_SCAN = 3.78541;

export const GEMINI_RECEIPT_MODEL = 'gemini-2.5-flash';
export const GEMINI_SCAN_TIMEOUT_MS = 20_000;

export function resolveGeminiReceiptModel(configuredModel?: string | null): string {
  const trimmed = typeof configuredModel === 'string' ? configuredModel.trim() : '';
  if (/^[a-zA-Z0-9._-]{3,80}$/.test(trimmed)) {
    return trimmed;
  }
  return GEMINI_RECEIPT_MODEL;
}

export const RECEIPT_EXTRACTION_PROMPT = `You are a strict vehicle expense receipt and dealership service invoice parser for RigStats.
Analyze the attached receipt photo or PDF document (fuel receipt, mechanic/dealership work order, tire shop invoice, insurance renewal, registration, parking/toll receipt, or parts invoice) and extract structured JSON fields.

CRITICAL ACCURACY RULES:
1. NEVER GUESS OR INVENT VALUES:
   - Return null for ANY field not clearly printed on the document — especially odometer, time, pumpDiscountPerLitre, nextDueOdometer, nextDueDate, or warrantyExpires.
   - If a digit is blurred or ambiguous, extract your best reading AND set needsReview: true with a clear explanation in warnings[].

2. EXPLICIT VOLUME & CURRENCY DETECTION (FUEL):
   - Determine entryCurrency ("CAD" or "USD") from station address, state/province, postal/ZIP code, tax lines (GST/PST/HST -> "CAD"; US state sales tax / US state code -> "USD"), and currency symbols. If completely undetectable, return null (do NOT silently guess).
   - Determine originalVolumeUnit ("L" or "gal") from printed unit labels ("L", "LTR", "LITRES" -> "L"; "GAL", "GALS", "USG", "GALLONS" -> "gal").
   - Return originalVolume, originalVolumeUnit, entryCurrency, originalTotalCost, and pricePerUnit strictly in the receipt's NATIVE units and currency. NEVER silently convert gallons to litres or USD to CAD inside originalVolume / pricePerUnit / originalTotalCost, and never mix US gallons with CAD/L.
   - Set currency = entryCurrency.

3. NORMALIZE CENTS/L VS. $/L:
   - Canadian pumps frequently print prices in cents per litre such as "169.9 ¢/L", "169.9 c/L", or "169.9".
   - ALWAYS normalize pricePerUnit to DOLLARS per unit (e.g., 169.9 ¢/L -> 1.699; $3.899/gal -> 3.899). NEVER output 169.9.

4. PUMP DISCOUNTS & LOYALTY SAVINGS:
   - Separately extract any per-litre (or per-unit) loyalty, Journie, Costco, or cardlock discount (e.g., "-0.03/L", "-3.0¢/L", "SAVED $0.05/L") as a positive dollar number in pumpDiscountPerLitre (e.g., 0.03). If none printed, return null.
   - Set totalCostIncludesDiscount to true if originalTotalCost is the NET post-discount fuel amount paid, false if originalTotalCost is PRE-discount, or null if no discount is printed or unclear.

5. BUILT-IN MATH CROSS-CHECK & NON-FUEL EXCLUSION (FUEL):
   - If a fuel receipt also includes convenience-store items, snacks, lottery, or a car wash, EXCLUDE non-fuel items from originalTotalCost / totalCost (extract fuel-only total) and add a note in warnings[] explaining what was excluded.
   - Verify Math.abs(originalVolume * netPricePerUnit - originalTotalCost) <= 0.05 (where netPricePerUnit = totalCostIncludesDiscount === true && pumpDiscountPerLitre ? pricePerUnit - pumpDiscountPerLitre : pricePerUnit).
   - If the math does NOT reconcile within $0.05 (e.g., blurred digit, car wash bundled, discount ambiguity), set needsReview: true and explain the exact discrepancy in warnings[].

6. MAINTENANCE, DEALERSHIP & MULTI-ITEM ACCESSORY INVOICES:
   - Extract vendor (shop/dealership name), date (YYYY-MM-DD), odometer (integer km ONLY if printed on the work order — if printed in miles, note that in warnings[] and notes), totalCost / originalTotalCost (final grand total including taxes), and an itemized notes summary of parts/services performed (e.g., oil viscosity like "0W-20 synthetic", filter part numbers, brake pad/rotor work, inspection items).
   - Extract nextDueOdometer, nextDueDate, and warrantyExpires ONLY if explicitly printed on the invoice/sticker.
   - If a maintenance invoice or operating/accessory receipt contains 2 or more distinct services, parts, or accessories with individual prices (e.g., "Running Boards $580" + "All-Weather Floor Mats $240", or "Oil & Filter Change $115" + "Cabin Air Filter $45"), extract them into lineItems[] with { label, amount, subCategory }. Do NOT include tax, subtotal, shop-fee-only, or grand-total lines in lineItems[] — keep the final grand total including tax in totalCost / originalTotalCost. Return null for lineItems on single-item receipts or fuel receipts.

Field Guide:
- date: Transaction date in YYYY-MM-DD format if visible, else null.
- time: Transaction time in 24-hour HH:MM format ONLY if printed on the receipt, else null.
- type: One of "fuel", "maintenance", "insurance", or "operating".
- subCategory: For maintenance use one of ["Oil Change","Tires","Brakes","Scheduled Service","Consumables","Repairs","Parts/DIY","Inspection","Other"] ("Consumables" for wiper blades, washer fluid, bulbs, air/cabin filters, key fob batteries, DEF). For insurance use "Insurance". For operating use one of ["Registration/Licensing","Parking/Tolls","Car Wash","Accessories/Upgrades","Other"] ("Accessories/Upgrades" for floor mats, truck canopies, running boards, tonneau covers, roof racks, mud flaps, hitches, dash cams). For fuel set null.
- odometer: Integer odometer reading if clearly printed, else null.
- entryCurrency / currency: "CAD" or "USD" if detectable, else null.
- originalTotalCost / totalCost: Final amount in receipt's native currency (fuel-only for fuel receipts; final grand total including taxes for maintenance/other), else null.
- originalVolume: Fuel volume in receipt's native unit (L or gal), else null.
- originalVolumeUnit: "L" or "gal" for fuel receipts, else null.
- pricePerUnit: Posted fuel price per native unit in DOLLARS (normalized from cents/L), else null.
- pumpDiscountPerLitre: Positive per-litre loyalty/cardlock discount in DOLLARS (e.g. 0.03), else null.
- totalCostIncludesDiscount: true if totalCost is net post-discount, false if pre-discount, else null.
- fuelGrade: One of "Regular", "Mid", "Premium", "Diesel" if fuel receipt and visible, else null.
- vendor: Store, gas station, dealership, or insurer name (concise, max 100 chars), else null.
- brand: Fuel chain or brand name if visible (e.g., Chevron, Shell, Costco, Toyota), else null.
- notes: Concise plain-text summary (max 450 chars). For maintenance invoices, include itemized parts/services, oil viscosity, and part numbers when visible.
- nextDueOdometer / nextDueDate / warrantyExpires: Maintenance only if printed, else null.
- lineItems: Optional array of { label, amount, subCategory } ONLY when a maintenance or operating receipt lists 2+ distinct priced services, parts, or accessories (excluding tax/total rows), else null.
- needsReview: true if any math discrepancy, blurred text, bundled non-fuel item, unit ambiguity, or miles odometer was encountered; else false.
- warnings: Array of short plain-English strings explaining any discrepancy or field to verify.

Return valid JSON only matching the requested schema.`;

export const RECEIPT_REST_RESPONSE_SCHEMA = {
  type: 'OBJECT',
  properties: {
    date: { type: 'STRING', nullable: true },
    time: { type: 'STRING', nullable: true },
    type: {
      type: 'STRING',
      enum: ['fuel', 'maintenance', 'insurance', 'operating'],
    },
    subCategory: { type: 'STRING', nullable: true },
    odometer: { type: 'NUMBER', nullable: true },
    entryCurrency: { type: 'STRING', enum: ['CAD', 'USD'], nullable: true },
    currency: { type: 'STRING', enum: ['CAD', 'USD'], nullable: true },
    originalTotalCost: { type: 'NUMBER', nullable: true },
    totalCost: { type: 'NUMBER', nullable: true },
    originalVolume: { type: 'NUMBER', nullable: true },
    originalVolumeUnit: { type: 'STRING', enum: ['L', 'gal'], nullable: true },
    pricePerUnit: { type: 'NUMBER', nullable: true },
    litres: { type: 'NUMBER', nullable: true },
    pricePerLitre: { type: 'NUMBER', nullable: true },
    pumpDiscountPerLitre: { type: 'NUMBER', nullable: true },
    totalCostIncludesDiscount: { type: 'BOOLEAN', nullable: true },
    fuelGrade: {
      type: 'STRING',
      enum: ['Regular', 'Mid', 'Premium', 'Diesel'],
      nullable: true,
    },
    vendor: { type: 'STRING', nullable: true },
    brand: { type: 'STRING', nullable: true },
    notes: { type: 'STRING', nullable: true },
    nextDueOdometer: { type: 'NUMBER', nullable: true },
    nextDueDate: { type: 'STRING', nullable: true },
    warrantyExpires: { type: 'STRING', nullable: true },
    lineItems: {
      type: 'ARRAY',
      nullable: true,
      items: {
        type: 'OBJECT',
        properties: {
          label: { type: 'STRING' },
          amount: { type: 'NUMBER' },
          subCategory: { type: 'STRING', nullable: true },
        },
        required: ['label', 'amount'],
      },
    },
    needsReview: { type: 'BOOLEAN', nullable: true },
    warnings: {
      type: 'ARRAY',
      items: { type: 'STRING' },
      nullable: true,
    },
  },
  required: ['type'],
};

type ExpenseTypeScan = 'fuel' | 'maintenance' | 'insurance' | 'operating';
type CurrencyScan = 'CAD' | 'USD';
type VolumeUnitScan = 'L' | 'gal';
type FuelGradeScan = 'Regular' | 'Mid' | 'Premium' | 'Diesel';

export interface NormalizedScannedReceipt {
  date: string | null;
  time: string | null;
  type: ExpenseTypeScan;
  subCategory: string | null;
  odometer: number | null;
  currency: CurrencyScan | null;
  entryCurrency: CurrencyScan | null;
  originalTotalCost: number | null;
  totalCost: number | null;
  originalVolume: number | null;
  originalVolumeUnit: VolumeUnitScan | null;
  pricePerUnit: number | null;
  litres: number | null;
  pricePerLitre: number | null;
  pumpDiscountPerLitre: number | null;
  totalCostIncludesDiscount: boolean | null;
  fuelGrade: FuelGradeScan | null;
  vendor: string | null;
  brand: string | null;
  notes: string | null;
  nextDueOdometer: number | null;
  nextDueDate: string | null;
  warrantyExpires: string | null;
  lineItems?: Array<{
    label: string;
    amount: number;
    subCategory?: string | null;
  }> | null;
  needsReview: boolean;
  warnings: string[];
}

const VALID_TYPES = new Set<ExpenseTypeScan>(['fuel', 'maintenance', 'insurance', 'operating']);
const VALID_GRADES = new Set<FuelGradeScan>(['Regular', 'Mid', 'Premium', 'Diesel']);

function parsePositiveNumber(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value) && value > 0) return value;
  if (typeof value === 'string' && value.trim()) {
    const parsed = Number(value.trim());
    if (Number.isFinite(parsed) && parsed > 0) return parsed;
  }
  return null;
}

function parseNonNegativeNumber(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value) && value >= 0) return value;
  if (typeof value === 'string' && value.trim()) {
    const parsed = Number(value.trim());
    if (Number.isFinite(parsed) && parsed >= 0) return parsed;
  }
  return null;
}

function cleanString(value: unknown, maxLen: number): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  return trimmed.slice(0, maxLen);
}

function cleanIsoDate(value: unknown): string | null {
  const str = cleanString(value, 20);
  if (!str) return null;
  return /^\d{4}-\d{2}-\d{2}$/.test(str) ? str : null;
}

function cleanTime(value: unknown): string | null {
  const str = cleanString(value, 16);
  if (!str) return null;
  const match = str.match(/^([0-2]?\d):([0-5]\d)(?::[0-5]\d)?$/);
  if (!match) return null;
  const hh = Number(match[1]);
  const mm = Number(match[2]);
  if (hh < 0 || hh > 23 || mm < 0 || mm > 59) return null;
  return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
}

function normalizeCurrency(value: unknown): CurrencyScan | null {
  if (typeof value !== 'string') return null;
  const upper = value.trim().toUpperCase();
  if (upper === 'CAD' || upper === 'USD') return upper;
  return null;
}

function normalizeVolumeUnit(value: unknown): VolumeUnitScan | null {
  if (typeof value !== 'string') return null;
  const lower = value.trim().toLowerCase();
  if (lower === 'l' || lower === 'ltr' || lower === 'litre' || lower === 'litres' || lower === 'liter' || lower === 'liters') {
    return 'L';
  }
  if (lower === 'gal' || lower === 'gals' || lower === 'usg' || lower === 'gallon' || lower === 'gallons') {
    return 'gal';
  }
  return null;
}

function normalizePriceToDollars(rawPrice: number | null, unit: VolumeUnitScan | null): number | null {
  if (rawPrice === null || !Number.isFinite(rawPrice) || rawPrice <= 0) return null;
  // Canadian pumps often print 169.9 ¢/L (or 169.9) instead of 1.699 $/L
  const centsThreshold = unit === 'gal' ? 40 : 20;
  const normalized = rawPrice >= centsThreshold ? rawPrice / 100 : rawPrice;
  return Number(normalized.toFixed(4));
}

function normalizeDiscountToDollars(rawValue: unknown): number | null {
  let num: number | null = null;
  if (typeof rawValue === 'number' && Number.isFinite(rawValue) && rawValue !== 0) {
    num = Math.abs(rawValue);
  } else if (typeof rawValue === 'string' && rawValue.trim()) {
    const parsed = Number(rawValue.trim());
    if (Number.isFinite(parsed) && parsed !== 0) num = Math.abs(parsed);
  }
  if (num === null || num <= 0) return null;
  // Normalize cents discount (e.g. 3.0 or 5.5 -> 0.030 or 0.055)
  const normalized = num >= 1 ? num / 100 : num;
  if (normalized <= 0 || normalized > 1.5) return null;
  return Number(normalized.toFixed(4));
}

/**
 * Pure server-side normalization and math cross-check for Gemini receipt/invoice extractions.
 * Guarantees strict null handling, native unit/currency preservation, cents/L -> $/L normalization,
 * loyalty discount reconciliation, and math discrepancy flagging.
 */
export function normalizeAndValidateScannedReceipt(raw: unknown): NormalizedScannedReceipt {
  const obj = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};

  const rawType = typeof obj.type === 'string' ? obj.type.trim().toLowerCase() : '';
  const type: ExpenseTypeScan = VALID_TYPES.has(rawType as ExpenseTypeScan)
    ? (rawType as ExpenseTypeScan)
    : 'fuel';

  const date = cleanIsoDate(obj.date);
  const time = cleanTime(obj.time);
  const rawOdo = parsePositiveNumber(obj.odometer);
  const odometer = rawOdo !== null ? Math.round(rawOdo) : null;

  const entryCurrency = normalizeCurrency(obj.entryCurrency) ?? normalizeCurrency(obj.currency);
  const rawOriginalTotal = parseNonNegativeNumber(obj.originalTotalCost);
  const rawTotal = parseNonNegativeNumber(obj.totalCost);
  const originalTotalCost =
    rawOriginalTotal !== null
      ? Number(rawOriginalTotal.toFixed(2))
      : rawTotal !== null
      ? Number(rawTotal.toFixed(2))
      : null;

  const warnings: string[] = [];
  const pushWarning = (msg: string) => {
    const cleaned = msg.trim().slice(0, 260);
    if (!cleaned) return;
    if (!warnings.some((existing) => existing.toLowerCase() === cleaned.toLowerCase())) {
      warnings.push(cleaned);
    }
  };

  if (Array.isArray(obj.warnings)) {
    for (const w of obj.warnings) {
      if (typeof w === 'string' && w.trim()) pushWarning(w);
    }
  }

  let originalVolumeUnit: VolumeUnitScan | null = null;
  let originalVolume: number | null = null;
  let pricePerUnit: number | null = null;
  let litres: number | null = null;
  let pricePerLitre: number | null = null;
  let pumpDiscountPerLitre: number | null = null;
  let totalCostIncludesDiscount: boolean | null = null;
  let fuelGrade: FuelGradeScan | null = null;
  let needsReview = Boolean(obj.needsReview);

  if (type === 'fuel') {
    originalVolumeUnit = normalizeVolumeUnit(obj.originalVolumeUnit);
    const rawOrigVol = parsePositiveNumber(obj.originalVolume);
    const rawLitres = parsePositiveNumber(obj.litres);

    if (rawOrigVol !== null) {
      originalVolume = Number(rawOrigVol.toFixed(3));
      if (!originalVolumeUnit) {
        originalVolumeUnit = entryCurrency === 'USD' ? 'gal' : 'L';
        needsReview = true;
        pushWarning(
          `Volume unit was not explicitly printed — defaulted to ${originalVolumeUnit}. Verify L vs. US gal before saving.`
        );
      }
    } else if (rawLitres !== null) {
      originalVolume = Number(rawLitres.toFixed(3));
      originalVolumeUnit = originalVolumeUnit ?? 'L';
    }

    const rawPricePerUnit = parsePositiveNumber(obj.pricePerUnit);
    const rawPricePerLitre = parsePositiveNumber(obj.pricePerLitre);
    pricePerUnit = normalizePriceToDollars(
      rawPricePerUnit ?? rawPricePerLitre,
      originalVolumeUnit
    );

    pumpDiscountPerLitre = normalizeDiscountToDollars(obj.pumpDiscountPerLitre);
    if (typeof obj.totalCostIncludesDiscount === 'boolean') {
      totalCostIncludesDiscount = obj.totalCostIncludesDiscount;
    }

    if (originalVolume !== null) {
      litres =
        originalVolumeUnit === 'gal'
          ? Number((originalVolume * US_GALLON_TO_LITRES_SCAN).toFixed(3))
          : Number(originalVolume.toFixed(3));
    }

    if (pricePerUnit !== null) {
      pricePerLitre =
        originalVolumeUnit === 'gal'
          ? Number((pricePerUnit / US_GALLON_TO_LITRES_SCAN).toFixed(4))
          : Number(pricePerUnit.toFixed(4));
    }

    const rawGrade = typeof obj.fuelGrade === 'string' ? obj.fuelGrade.trim() : '';
    if (VALID_GRADES.has(rawGrade as FuelGradeScan)) {
      fuelGrade = rawGrade as FuelGradeScan;
    }

    // Warn on suspicious currency/unit pairing (e.g. gallons with CAD)
    if (originalVolumeUnit === 'gal' && entryCurrency === 'CAD') {
      needsReview = true;
      pushWarning(
        'Receipt detected US gallons with CAD currency — verify volume unit (L vs. gal) and currency (CAD vs. USD).'
      );
    }

    // Built-in math cross-check: Math.abs(volume * netPricePerUnit - totalCost) <= 0.05
    if (originalVolume !== null && pricePerUnit !== null && originalTotalCost !== null) {
      const discountInNativeUnit =
        pumpDiscountPerLitre !== null
          ? originalVolumeUnit === 'gal'
            ? pumpDiscountPerLitre * US_GALLON_TO_LITRES_SCAN
            : pumpDiscountPerLitre
          : 0;
      const grossExpected = originalVolume * pricePerUnit;
      const netPricePerUnit = Math.max(0, pricePerUnit - discountInNativeUnit);
      const netExpected = originalVolume * netPricePerUnit;

      // Auto-resolve discount inclusion when model left it null and one clearly matches
      if (pumpDiscountPerLitre !== null && totalCostIncludesDiscount === null) {
        if (Math.abs(netExpected - originalTotalCost) <= 0.05) {
          totalCostIncludesDiscount = true;
        } else if (Math.abs(grossExpected - originalTotalCost) <= 0.05) {
          totalCostIncludesDiscount = false;
        }
      }

      const activeExpected =
        pumpDiscountPerLitre !== null && totalCostIncludesDiscount === false
          ? grossExpected
          : netExpected;
      const diff = Math.abs(activeExpected - originalTotalCost);
      const unitLabel = originalVolumeUnit === 'gal' ? 'gal' : 'L';
      const currencyLabel = entryCurrency || 'CAD';

      if (diff > 0.05) {
        needsReview = true;
        pushWarning(
          `Receipt math mismatch: ${originalVolume.toFixed(3)} ${unitLabel} × $${netPricePerUnit.toFixed(
            3
          )}/${unitLabel} = $${activeExpected.toFixed(2)} ${currencyLabel}, but printed total is $${originalTotalCost.toFixed(
            2
          )} (diff $${diff.toFixed(
            2
          )}) — verify digits, pump discount, or non-fuel items (car wash/store) on the receipt.`
        );
      }
    }
  }

  const subCategory = type === 'fuel' ? null : cleanString(obj.subCategory, 60);
  const vendor = cleanString(obj.vendor, 100);
  const brand = cleanString(obj.brand, 60);
  const notes = cleanString(obj.notes, 450);

  const rawNextDueOdo = type === 'maintenance' ? parsePositiveNumber(obj.nextDueOdometer) : null;
  const nextDueOdometer = rawNextDueOdo !== null ? Math.round(rawNextDueOdo) : null;
  const nextDueDate = type === 'maintenance' ? cleanIsoDate(obj.nextDueDate) : null;
  const warrantyExpires = type === 'maintenance' ? cleanIsoDate(obj.warrantyExpires) : null;

  let lineItems: NormalizedScannedReceipt['lineItems'] = null;
  if ((type === 'maintenance' || type === 'operating') && Array.isArray(obj.lineItems)) {
    const cleaned: Array<{ label: string; amount: number; subCategory?: string | null }> = [];
    for (const rawItem of obj.lineItems) {
      if (cleaned.length >= 30) break;
      if (!rawItem || typeof rawItem !== 'object') continue;
      const itemObj = rawItem as Record<string, unknown>;
      const label = cleanString(itemObj.label, 120);
      const amount = parseNonNegativeNumber(itemObj.amount);
      if (!label || amount === null) continue;
      const itemSub = cleanString(itemObj.subCategory, 60);
      cleaned.push({
        label,
        amount: Number(amount.toFixed(2)),
        ...(itemSub ? { subCategory: itemSub } : {}),
      });
    }
    if (cleaned.length > 0) {
      lineItems = cleaned;
    }
  }

  if (warnings.length > 0) {
    needsReview = true;
  }

  return {
    date,
    time,
    type,
    subCategory,
    odometer,
    currency: entryCurrency,
    entryCurrency,
    originalTotalCost,
    totalCost: originalTotalCost,
    originalVolume,
    originalVolumeUnit,
    pricePerUnit,
    litres,
    pricePerLitre,
    pumpDiscountPerLitre,
    totalCostIncludesDiscount,
    fuelGrade,
    vendor,
    brand,
    notes,
    nextDueOdometer,
    nextDueDate,
    warrantyExpires,
    lineItems,
    needsReview,
    warnings: warnings.slice(0, 8),
  };
}
