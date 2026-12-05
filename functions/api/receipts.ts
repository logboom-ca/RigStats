import {
  buildContentDisposition,
  isValidId,
  jsonResponse,
  MAX_RECEIPT_BYTES,
  MAX_VIDEO_BYTES,
  parseUpdatedAfterParam,
  requireHouseholdAuth,
  sanitizeFilename,
  validateUploadFile,
} from './_auth';
import type { PagesContext } from './_types';

interface AttachmentRow {
  id: string;
  householdId: string;
  entityType: string;
  entityId: string;
  r2Key: string;
  fileName: string;
  mimeType: string;
  byteSize: number | null;
  deletedAt: string | null;
  createdAt: string;
}

const VALID_ENTITY_TYPES = new Set([
  'expense',
  'vehicle',
  'trip',
  'tire_set',
  'issue',
  'checklist_run',
]);

const ENTITY_TABLE_MAP: Record<string, string> = {
  expense: 'expenses',
  vehicle: 'vehicles',
  trip: 'trips',
  tire_set: 'tire_sets',
  issue: 'vehicle_issues',
  checklist_run: 'checklist_runs',
};

const MULTIPART_OVERHEAD_BYTES = 512 * 1024; // 512 KB allowance for multipart boundaries & fields

function mapAttachmentRow(row: AttachmentRow) {
  return {
    id: row.id,
    householdId: row.householdId,
    entityType: row.entityType,
    entityId: row.entityId,
    r2Key: row.r2Key,
    fileName: row.fileName,
    mimeType: row.mimeType,
    ...(row.byteSize !== null && row.byteSize !== undefined
      ? { byteSize: Number(row.byteSize) }
      : {}),
    createdAt: row.createdAt,
    syncStatus: 'synced' as const,
  };
}

export async function onRequestPost(context: PagesContext): Promise<Response> {
  const auth = await requireHouseholdAuth(context.request, context.env);
  if ('response' in auth) return auth.response;

  // Pre-buffer Content-Length guard to reject oversized payloads before reading into memory
  const contentLengthHeader = context.request.headers.get('Content-Length');
  if (contentLengthHeader) {
    const contentLength = Number(contentLengthHeader);
    if (
      Number.isFinite(contentLength) &&
      contentLength > MAX_VIDEO_BYTES + MULTIPART_OVERHEAD_BYTES
    ) {
      return jsonResponse(
        { error: 'Uploaded payload exceeds the maximum allowed file size.' },
        413
      );
    }
  }

  let formData: FormData;
  try {
    formData = await context.request.formData();
  } catch {
    return jsonResponse({ error: 'Expected multipart/form-data upload.' }, 400);
  }

  const file = formData.get('file');
  const rawEntityType = String(formData.get('entityType') || 'expense').trim();
  const entityId = String(formData.get('entityId') || formData.get('expenseId') || '').trim();
  const rawDate = formData.get('date');
  const rawAttachmentId = formData.get('attachmentId');

  if (!file || !(file instanceof File)) {
    return jsonResponse({ error: 'Attachment file is required.' }, 400);
  }
  if (!VALID_ENTITY_TYPES.has(rawEntityType)) {
    return jsonResponse(
      {
        error:
          'entityType must be one of expense, vehicle, trip, tire_set, issue, or checklist_run.',
      },
      400
    );
  }
  if (!isValidId(entityId)) {
    return jsonResponse({ error: 'Valid entityId is required.' }, 400);
  }

  if (file.size === 0) {
    return jsonResponse({ error: 'Uploaded file cannot be empty.' }, 400);
  }

  // Validate declared Content-Type AND leading magic bytes (first 16 bytes)
  const headerSlice = await file.slice(0, 16).arrayBuffer();
  const validation = validateUploadFile(file.type, new Uint8Array(headerSlice), {
    allowVideo: rawEntityType === 'issue',
  });
  if (!validation.valid) {
    return jsonResponse({ error: validation.error }, 415);
  }

  const maxAllowedBytes = validation.isVideo ? MAX_VIDEO_BYTES : MAX_RECEIPT_BYTES;
  if (file.size > maxAllowedBytes) {
    return jsonResponse(
      {
        error: validation.isVideo
          ? 'Video attachment exceeds the 25 MB maximum limit.'
          : 'Receipt or photo attachment exceeds the 10 MB maximum limit.',
      },
      413
    );
  }

  const householdId = auth.household.householdId;
  const parentTable = ENTITY_TABLE_MAP[rawEntityType];
  const parentExists = await context.env.DB.prepare(
    `SELECT id FROM ${parentTable} WHERE id = ? AND householdId = ? AND deletedAt IS NULL`
  )
    .bind(entityId, householdId)
    .first<{ id: string }>();

  if (!parentExists) {
    return jsonResponse(
      { error: 'Parent record not found in this household. Sync the record first.' },
      404
    );
  }

  const attachmentId = isValidId(rawAttachmentId) ? rawAttachmentId : crypto.randomUUID();
  const yearMatch = typeof rawDate === 'string' ? rawDate.match(/^(\d{4})-\d{2}-\d{2}$/) : null;
  const year = yearMatch ? yearMatch[1] : String(new Date().getFullYear());
  const r2Key = `receipts/${householdId}/${year}/${entityId}/${attachmentId}.${validation.ext}`;
  const normalizedMime = validation.normalizedMime;
  const safeFileName = sanitizeFilename(file.name, validation.ext);
  const contentDisposition = buildContentDisposition(normalizedMime, safeFileName);
  const now = new Date().toISOString();

  await context.env.RECEIPTS_BUCKET.put(r2Key, file.stream(), {
    httpMetadata: {
      contentType: normalizedMime,
      contentDisposition,
    },
  });

  await context.env.DB.prepare(
    `INSERT INTO attachments (
      id, householdId, entityType, entityId, r2Key, fileName, mimeType, byteSize, deletedAt, r2PurgedAt, createdAt
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, NULL, NULL, ?)
    ON CONFLICT(id) DO UPDATE SET
      r2Key = excluded.r2Key,
      fileName = excluded.fileName,
      mimeType = excluded.mimeType,
      byteSize = excluded.byteSize,
      deletedAt = NULL,
      r2PurgedAt = NULL
    WHERE attachments.householdId = excluded.householdId`
  )
    .bind(
      attachmentId,
      householdId,
      rawEntityType,
      entityId,
      r2Key,
      safeFileName,
      normalizedMime,
      file.size ?? null,
      now
    )
    .run();

  const attachment = {
    id: attachmentId,
    householdId,
    entityType: rawEntityType,
    entityId,
    r2Key,
    fileName: safeFileName,
    mimeType: normalizedMime,
    byteSize: file.size,
    createdAt: now,
    syncStatus: 'synced' as const,
  };

  return jsonResponse({
    attachment,
    receiptKey: r2Key,
    receiptMimeType: normalizedMime,
  });
}

export async function onRequestGet(context: PagesContext): Promise<Response> {
  const auth = await requireHouseholdAuth(context.request, context.env);
  if ('response' in auth) return auth.response;

  const url = new URL(context.request.url);
  const householdId = auth.household.householdId;
  const isList = url.searchParams.get('list') === '1';

  if (isList) {
    const updatedAfterCheck = parseUpdatedAfterParam(url.searchParams.get('updatedAfter'));
    if (!updatedAfterCheck.valid) {
      return jsonResponse({ error: updatedAfterCheck.error }, 400);
    }

    const entityType = url.searchParams.get('entityType');
    const entityId = url.searchParams.get('entityId');
    let query = 'SELECT * FROM attachments WHERE householdId = ?';
    const bindings: unknown[] = [householdId];
    if (entityType && VALID_ENTITY_TYPES.has(entityType)) {
      query += ' AND entityType = ?';
      bindings.push(entityType);
    }
    if (entityId && isValidId(entityId)) {
      query += ' AND entityId = ?';
      bindings.push(entityId);
    }
    if (updatedAfterCheck.value) {
      query += ' AND (createdAt > ? OR (deletedAt IS NOT NULL AND deletedAt > ?))';
      bindings.push(updatedAfterCheck.value, updatedAfterCheck.value);
    }
    query += ' ORDER BY createdAt DESC';

    const serverTime = new Date().toISOString();
    const { results } = await context.env.DB.prepare(query)
      .bind(...bindings)
      .all<AttachmentRow>();

    const records = [];
    const deletedIds: string[] = [];
    for (const row of results || []) {
      if (row.deletedAt) deletedIds.push(row.id);
      else records.push(mapAttachmentRow(row));
    }
    return jsonResponse({ records, deletedIds, serverTime });
  }

  const attachmentId = url.searchParams.get('attachmentId');
  const expenseId = url.searchParams.get('expenseId');

  let row: AttachmentRow | null = null;
  if (attachmentId && isValidId(attachmentId)) {
    row = await context.env.DB.prepare(
      'SELECT * FROM attachments WHERE id = ? AND householdId = ? AND deletedAt IS NULL'
    )
      .bind(attachmentId, householdId)
      .first<AttachmentRow>();
  } else if (expenseId && isValidId(expenseId)) {
    row = await context.env.DB.prepare(
      "SELECT * FROM attachments WHERE entityType = 'expense' AND entityId = ? AND householdId = ? AND deletedAt IS NULL ORDER BY createdAt DESC LIMIT 1"
    )
      .bind(expenseId, householdId)
      .first<AttachmentRow>();
  } else {
    return jsonResponse(
      { error: 'Valid attachmentId, expenseId, or list=1 query parameter is required.' },
      400
    );
  }

  const expectedPrefix = `receipts/${householdId}/`;
  if (!row?.r2Key || !row.r2Key.startsWith(expectedPrefix)) {
    return jsonResponse({ error: 'Attachment not found for this household.' }, 404);
  }

  const object = await context.env.RECEIPTS_BUCKET.get(row.r2Key);
  if (!object) {
    return jsonResponse({ error: 'Attachment file missing from storage.' }, 404);
  }

  const contentType =
    row.mimeType || object.httpMetadata?.contentType || 'application/octet-stream';
  const safeFileName = sanitizeFilename(row.fileName, 'bin');
  const contentDisposition = buildContentDisposition(contentType, safeFileName);

  return new Response(object.body, {
    status: 200,
    headers: {
      'Content-Type': contentType,
      'Content-Disposition': contentDisposition,
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control': 'private, max-age=300',
    },
  });
}

export async function onRequestDelete(context: PagesContext): Promise<Response> {
  const auth = await requireHouseholdAuth(context.request, context.env);
  if ('response' in auth) return auth.response;

  const url = new URL(context.request.url);
  let id = url.searchParams.get('id');
  if (!id) {
    try {
      const body = (await context.request.json()) as { id?: string };
      id = body?.id || null;
    } catch {
      // ignore empty body
    }
  }

  if (!isValidId(id)) {
    return jsonResponse({ error: 'Valid attachment id is required.' }, 400);
  }

  const householdId = auth.household.householdId;
  const now = new Date().toISOString();

  const existing = await context.env.DB.prepare(
    'SELECT r2Key FROM attachments WHERE id = ? AND householdId = ?'
  )
    .bind(id, householdId)
    .first<{ r2Key: string | null }>();

  let purgedAt: string | null = null;
  const expectedPrefix = `receipts/${householdId}/`;
  if (existing?.r2Key && existing.r2Key.startsWith(expectedPrefix)) {
    try {
      await context.env.RECEIPTS_BUCKET.delete(existing.r2Key);
      purgedAt = now;
    } catch {
      // Best-effort R2 purge; r2PurgedAt stays NULL so a future sweep can retry
    }
  }

  await context.env.DB.prepare(
    'UPDATE attachments SET deletedAt = ?, r2PurgedAt = COALESCE(?, r2PurgedAt) WHERE id = ? AND householdId = ?'
  )
    .bind(now, purgedAt ?? null, id, householdId)
    .run();

  return jsonResponse({ deletedId: id, r2Purged: Boolean(purgedAt) });
}
