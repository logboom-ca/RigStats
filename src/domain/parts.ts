import type { PartInventoryItem } from '../types';

export interface PartUsageSelection {
  partId: string;
  quantity: number;
}

export interface PartDeductionOutcome {
  updatedParts: PartInventoryItem[];
  changedParts: PartInventoryItem[];
  summaryLines: string[];
}

/**
 * Pure helper that deducts selected shelf quantities from `parts_inventory`
 * when logging a DIY maintenance entry. Clamps `quantityOnHand` at `>= 0`
 * and intentionally does NOT modify or inflate expense costs (preventing
 * double-counting of bulk-purchased consumables).
 */
export function applyPartInventoryDeductions(
  parts: PartInventoryItem[],
  selections: PartUsageSelection[],
  options: { now: string; syncStatus: 'synced' | 'pending' }
): PartDeductionOutcome {
  const qtyByPartId = new Map<string, number>();
  for (const sel of selections) {
    if (!sel.partId || !Number.isFinite(sel.quantity) || sel.quantity <= 0) continue;
    qtyByPartId.set(sel.partId, (qtyByPartId.get(sel.partId) ?? 0) + sel.quantity);
  }

  if (qtyByPartId.size === 0) {
    return { updatedParts: parts, changedParts: [], summaryLines: [] };
  }

  const changedParts: PartInventoryItem[] = [];
  const summaryLines: string[] = [];

  const updatedParts = parts.map((part) => {
    const deductQty = qtyByPartId.get(part.id);
    if (!deductQty || deductQty <= 0) return part;

    const currentQty = Number.isFinite(part.quantityOnHand) ? part.quantityOnHand : 0;
    const actualDeducted = Math.min(currentQty, deductQty);
    const nextQty = Math.max(0, Number((currentQty - deductQty).toFixed(2)));

    const qtyLabel = Number.isInteger(actualDeducted)
      ? String(actualDeducted)
      : actualDeducted.toFixed(1).replace(/\.0$/, '');
    const partNumberSuffix = part.partNumber.trim() ? ` (${part.partNumber.trim()})` : '';
    summaryLines.push(`${qtyLabel}× ${part.name}${partNumberSuffix}`);

    const updated: PartInventoryItem = {
      ...part,
      quantityOnHand: nextQty,
      updatedAt: options.now,
      syncStatus: options.syncStatus,
    };
    changedParts.push(updated);
    return updated;
  });

  return { updatedParts, changedParts, summaryLines };
}

export function appendPartsUsedToNotes(existingNotes: string, summaryLines: string[]): string {
  if (summaryLines.length === 0) return existingNotes;
  const tag = `Parts used from shelf: ${summaryLines.join(', ')}`;
  const trimmed = existingNotes.trim();
  if (!trimmed) return tag;
  if (trimmed.includes(tag)) return trimmed;
  return `${trimmed}\n${tag}`;
}
