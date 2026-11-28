import {
  ALLOWED_RECEIPT_MIME_TYPES,
  isValidId,
  jsonResponse,
  MAX_RECEIPT_BYTES,
  requireHouseholdAuth,
} from './_auth';
import type { PagesContext } from './_types';

export async function onRequestPost(context: PagesContext): Promise<Response> {
  const auth = await requireHouseholdAuth(context.request, context.env);
  if ('response' in auth) return auth.response;

  let formData: FormData;
  try {
    formData = await context.request.formData();
  } catch {
    return jsonResponse({ error: 'Expected multipart/form-data upload.' }, 400);
  }

  const file = formData.get('file');
  const expenseId = formData.get('expenseId');
  const rawDate = formData.get('date');

  if (!file || !(file instanceof File)) {
    return jsonResponse({ error: 'Receipt file is required.' }, 400);
  }
  if (!isValidId(expenseId)) {
    return jsonResponse({ error: 'Valid expenseId is required.' }, 400);
  }
  if (file.size === 0 || file.size > MAX_RECEIPT_BYTES) {
    return jsonResponse({ error: 'Receipt file must be between 1 byte and 15 MB.' }, 400);
  }

  const mimeType = (file.type || '').toLowerCase();
  const ext = ALLOWED_RECEIPT_MIME_TYPES[mimeType];
  if (!ext) {
    return jsonResponse(
      { error: 'Unsupported receipt format. Allowed: JPEG, PNG, WebP, HEIC, PDF.' },
      400
    );
  }

  const yearMatch = typeof rawDate === 'string' ? rawDate.match(/^(\d{4})-\d{2}-\d{2}$/) : null;
  const year = yearMatch ? yearMatch[1] : String(new Date().getFullYear());
  const householdId = auth.household.householdId;
  const key = `receipts/${householdId}/${year}/${expenseId}.${ext}`;
  const normalizedMime = mimeType === 'image/jpg' ? 'image/jpeg' : mimeType;

  await context.env.RECEIPTS_BUCKET.put(key, file.stream(), {
    httpMetadata: {
      contentType: normalizedMime,
    },
  });

  // Update the expense row if it already exists in D1 for this household
  await context.env.DB.prepare(
    'UPDATE expenses SET receiptKey = ?, receiptMimeType = ? WHERE id = ? AND householdId = ?'
  )
    .bind(key, normalizedMime, expenseId, householdId)
    .run();

  return jsonResponse({
    receiptKey: key,
    receiptMimeType: normalizedMime,
  });
}

export async function onRequestGet(context: PagesContext): Promise<Response> {
  const auth = await requireHouseholdAuth(context.request, context.env);
  if ('response' in auth) return auth.response;

  const url = new URL(context.request.url);
  const expenseId = url.searchParams.get('expenseId');

  if (!isValidId(expenseId)) {
    return jsonResponse({ error: 'Valid expenseId query parameter is required.' }, 400);
  }

  const householdId = auth.household.householdId;
  const row = await context.env.DB.prepare(
    'SELECT receiptKey, receiptMimeType FROM expenses WHERE id = ? AND householdId = ?'
  )
    .bind(expenseId, householdId)
    .first<{ receiptKey: string | null; receiptMimeType: string | null }>();

  const expectedPrefix = `receipts/${householdId}/`;
  if (!row?.receiptKey || !row.receiptKey.startsWith(expectedPrefix)) {
    return jsonResponse({ error: 'Receipt not found for this household.' }, 404);
  }

  const object = await context.env.RECEIPTS_BUCKET.get(row.receiptKey);
  if (!object) {
    return jsonResponse({ error: 'Receipt file missing from storage.' }, 404);
  }

  const contentType =
    row.receiptMimeType || object.httpMetadata?.contentType || 'application/octet-stream';

  return new Response(object.body, {
    status: 200,
    headers: {
      'Content-Type': contentType,
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control': 'private, max-age=300',
    },
  });
}
