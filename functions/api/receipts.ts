import {
  bindValues,
  buildContentDisposition,
  isValidId,
  jsonResponse,
  MAX_RECEIPT_BYTES,
  MAX_VIDEO_BYTES,
  parseJsonBody,
  parseRequestUrl,
  parseUpdatedAfterParam,
  requireDbBinding,
  requireHouseholdAuth,
  requireR2Binding,
  sanitizeFilename,
  validateUploadFile,
  withApiErrorHandling,
} from './_auth';
import type { PagesContext } from './_types';

const ENDPOINT = '/api/receipts';

interface AttachmentRow {
  id: string;
  household_id: string;
  entity_type: string;
  entity_id: string;
  r2_key: string;
  file_name: string;
  mime_type: string;
  byte_size: number | null;
  uploaded_by: string | null;
  deleted_at: string | null;
  r2_purged_at: string | null;
  created_at: string;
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
    householdId: row.household_id,
    entityType: row.entity_type,
    entityId: row.entity_id,
    r2Key: row.r2_key,
    fileName: row.file_name,
    mimeType: row.mime_type,
    ...(row.byte_size !== null && row.byte_size !== undefined
      ? { byteSize: Number(row.byte_size) }
      : {}),
    ...(row.uploaded_by ? { uploadedBy: row.uploaded_by } : {}),
    createdAt: row.created_at,
    syncStatus: 'synced' as const,
  };
}

export const onRequestPost = withApiErrorHandling(
  ENDPOINT,
  async (context: PagesContext): Promise<Response> => {
    const auth = await requireHouseholdAuth(context.request, context.env);
    if ('response' in auth) return auth.response;

    const dbCheck = requireDbBinding(context.env, ENDPOINT);
    if ('response' in dbCheck) return dbCheck.response;
    const db = dbCheck.db;

    const r2Check = requireR2Binding(context.env, ENDPOINT);
    if ('response' in r2Check) return r2Check.response;
    const bucket = r2Check.bucket;

    // Pre-buffer Content-Length guard to reject oversized payloads before reading into memory
    const contentLengthHeader = context.request.headers.get('Content-Length');
    if (contentLengthHeader) {
      const contentLength = Number(contentLengthHeader);
      if (
        Number.isFinite(contentLength) &&
        contentLength > MAX_VIDEO_BYTES + MULTIPART_OVERHEAD_BYTES
      ) {
        return jsonResponse(
          {
            error: 'Uploaded payload exceeds the maximum allowed file size.',
            code: 'PAYLOAD_TOO_LARGE',
            endpoint: ENDPOINT,
          },
          413
        );
      }
    }

    let formData: FormData;
    try {
      formData = await context.request.formData();
    } catch {
      return jsonResponse(
        { error: 'Expected multipart/form-data upload.', code: 'INVALID_FORM_DATA', endpoint: ENDPOINT },
        400
      );
    }

    const file = formData.get('file');
    const rawEntityType = String(formData.get('entityType') || 'expense').trim();
    const entityId = String(formData.get('entityId') || formData.get('expenseId') || '').trim();
    const rawDate = formData.get('date');
    const rawAttachmentId = formData.get('attachmentId');
    const rawUploadedBy = formData.get('uploadedBy');

    if (!file || !(file instanceof File)) {
      return jsonResponse(
        { error: 'Attachment file is required.', code: 'MISSING_FILE', endpoint: ENDPOINT },
        400
      );
    }
    if (!VALID_ENTITY_TYPES.has(rawEntityType)) {
      return jsonResponse(
        {
          error:
            'entityType must be one of expense, vehicle, trip, tire_set, issue, or checklist_run.',
          code: 'INVALID_ENTITY_TYPE',
          endpoint: ENDPOINT,
        },
        400
      );
    }
    if (!isValidId(entityId)) {
      return jsonResponse(
        { error: 'Valid entityId is required.', code: 'INVALID_ID', endpoint: ENDPOINT },
        400
      );
    }

    if (file.size === 0) {
      return jsonResponse(
        { error: 'Uploaded file cannot be empty.', code: 'EMPTY_FILE', endpoint: ENDPOINT },
        400
      );
    }

    // Validate declared Content-Type AND leading magic bytes (first 16 bytes)
    const headerSlice = await file.slice(0, 16).arrayBuffer();
    const validation = validateUploadFile(file.type, new Uint8Array(headerSlice), {
      allowVideo: rawEntityType === 'issue',
    });
    if (!validation.valid) {
      return jsonResponse(
        { error: validation.error, code: 'UNSUPPORTED_MEDIA_TYPE', endpoint: ENDPOINT },
        415
      );
    }

    const maxAllowedBytes = validation.isVideo ? MAX_VIDEO_BYTES : MAX_RECEIPT_BYTES;
    if (file.size > maxAllowedBytes) {
      return jsonResponse(
        {
          error: validation.isVideo
            ? 'Video attachment exceeds the 25 MB maximum limit.'
            : 'Receipt or photo attachment exceeds the 10 MB maximum limit.',
          code: 'FILE_TOO_LARGE',
          endpoint: ENDPOINT,
        },
        413
      );
    }

    const householdId = auth.household.householdId;
    const parentTable = ENTITY_TABLE_MAP[rawEntityType];
    const parentExists = await bindValues(
      db.prepare(
        `SELECT id FROM ${parentTable} WHERE id = ? AND household_id = ? AND deleted_at IS NULL`
      ),
      entityId,
      householdId
    ).first<{ id: string }>();

    if (!parentExists) {
      return jsonResponse(
        {
          error: 'Parent record not found in this household. Sync the record first.',
          code: 'PARENT_NOT_FOUND',
          endpoint: ENDPOINT,
        },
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
    const uploadedBy =
      (typeof rawUploadedBy === 'string' && rawUploadedBy.trim()
        ? rawUploadedBy.trim().slice(0, 80)
        : auth.household.driverName || 'Driver') || 'Driver';
    const now = new Date().toISOString();

    await bucket.put(r2Key, file.stream(), {
      httpMetadata: {
        contentType: normalizedMime,
        contentDisposition,
      },
    });

    await bindValues(
      db.prepare(
        `INSERT INTO attachments (
          id, household_id, entity_type, entity_id, r2_key, file_name, mime_type,
          byte_size, uploaded_by, deleted_at, r2_purged_at, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, NULL, ?)
        ON CONFLICT(id) DO UPDATE SET
          r2_key = excluded.r2_key,
          file_name = excluded.file_name,
          mime_type = excluded.mime_type,
          byte_size = excluded.byte_size,
          uploaded_by = excluded.uploaded_by,
          deleted_at = NULL,
          r2_purged_at = NULL
        WHERE attachments.household_id = excluded.household_id`
      ),
      attachmentId,
      householdId,
      rawEntityType,
      entityId,
      r2Key,
      safeFileName,
      normalizedMime,
      file.size ?? null,
      uploadedBy,
      now
    ).run();

    const attachment = {
      id: attachmentId,
      householdId,
      entityType: rawEntityType,
      entityId,
      r2Key,
      fileName: safeFileName,
      mimeType: normalizedMime,
      byteSize: file.size,
      uploadedBy,
      createdAt: now,
      syncStatus: 'synced' as const,
    };

    return jsonResponse({
      attachment,
      receiptKey: r2Key,
      receiptMimeType: normalizedMime,
    });
  }
);

export const onRequestGet = withApiErrorHandling(
  ENDPOINT,
  async (context: PagesContext): Promise<Response> => {
    const auth = await requireHouseholdAuth(context.request, context.env);
    if ('response' in auth) return auth.response;

    const dbCheck = requireDbBinding(context.env, ENDPOINT);
    if ('response' in dbCheck) return dbCheck.response;
    const db = dbCheck.db;

    const url = parseRequestUrl(context.request);
    if (!url) {
      return jsonResponse({ error: 'Invalid request URL.', code: 'INVALID_URL', endpoint: ENDPOINT }, 400);
    }

    const householdId = auth.household.householdId;
    const isList = url.searchParams.get('list') === '1';

    if (isList) {
      const updatedAfterCheck = parseUpdatedAfterParam(url.searchParams.get('updatedAfter'));
      if (!updatedAfterCheck.valid) {
        return jsonResponse({ error: updatedAfterCheck.error, code: 'INVALID_QUERY', endpoint: ENDPOINT }, 400);
      }

      const entityType = url.searchParams.get('entityType');
      const entityId = url.searchParams.get('entityId');
      let query = 'SELECT * FROM attachments WHERE household_id = ?';
      const bindings: unknown[] = [householdId];
      if (entityType && VALID_ENTITY_TYPES.has(entityType)) {
        query += ' AND entity_type = ?';
        bindings.push(entityType);
      }
      if (entityId && isValidId(entityId)) {
        query += ' AND entity_id = ?';
        bindings.push(entityId);
      }
      if (updatedAfterCheck.value) {
        query += ' AND (created_at > ? OR (deleted_at IS NOT NULL AND deleted_at > ?))';
        bindings.push(updatedAfterCheck.value, updatedAfterCheck.value);
      }
      query += ' ORDER BY created_at DESC';

      const serverTime = new Date().toISOString();
      const { results } = await bindValues(db.prepare(query), ...bindings).all<AttachmentRow>();

      const records = [];
      const deletedIds: string[] = [];
      for (const row of results || []) {
        if (row.deleted_at) deletedIds.push(row.id);
        else records.push(mapAttachmentRow(row));
      }
      return jsonResponse({ records, deletedIds, serverTime });
    }

    const r2Check = requireR2Binding(context.env, ENDPOINT);
    if ('response' in r2Check) return r2Check.response;
    const bucket = r2Check.bucket;

    const attachmentId = url.searchParams.get('attachmentId');
    const expenseId = url.searchParams.get('expenseId');

    let row: AttachmentRow | null = null;
    if (attachmentId && isValidId(attachmentId)) {
      row = await bindValues(
        db.prepare(
          'SELECT * FROM attachments WHERE id = ? AND household_id = ? AND deleted_at IS NULL'
        ),
        attachmentId,
        householdId
      ).first<AttachmentRow>();
    } else if (expenseId && isValidId(expenseId)) {
      row = await bindValues(
        db.prepare(
          "SELECT * FROM attachments WHERE entity_type = 'expense' AND entity_id = ? AND household_id = ? AND deleted_at IS NULL ORDER BY created_at DESC LIMIT 1"
        ),
        expenseId,
        householdId
      ).first<AttachmentRow>();
    } else {
      return jsonResponse(
        {
          error: 'Valid attachmentId, expenseId, or list=1 query parameter is required.',
          code: 'INVALID_QUERY',
          endpoint: ENDPOINT,
        },
        400
      );
    }

    const expectedPrefix = `receipts/${householdId}/`;
    if (!row?.r2_key || !row.r2_key.startsWith(expectedPrefix)) {
      return jsonResponse(
        { error: 'Attachment not found for this household.', code: 'NOT_FOUND', endpoint: ENDPOINT },
        404
      );
    }

    const object = await bucket.get(row.r2_key);
    if (!object) {
      return jsonResponse(
        { error: 'Attachment file missing from storage.', code: 'STORAGE_NOT_FOUND', endpoint: ENDPOINT },
        404
      );
    }

    const contentType =
      row.mime_type || object.httpMetadata?.contentType || 'application/octet-stream';
    const safeFileName = sanitizeFilename(row.file_name, 'bin');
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
);

export const onRequestDelete = withApiErrorHandling(
  ENDPOINT,
  async (context: PagesContext): Promise<Response> => {
    const auth = await requireHouseholdAuth(context.request, context.env);
    if ('response' in auth) return auth.response;

    const dbCheck = requireDbBinding(context.env, ENDPOINT);
    if ('response' in dbCheck) return dbCheck.response;
    const db = dbCheck.db;

    const url = parseRequestUrl(context.request);
    if (!url) {
      return jsonResponse({ error: 'Invalid request URL.', code: 'INVALID_URL', endpoint: ENDPOINT }, 400);
    }

    let id = url.searchParams.get('id');
    if (!id) {
      const parsed = await parseJsonBody<{ id?: string }>(context.request, ENDPOINT);
      if ('data' in parsed && typeof parsed.data.id === 'string') {
        id = parsed.data.id;
      }
    }

    if (!isValidId(id)) {
      return jsonResponse(
        { error: 'Valid attachment id is required.', code: 'INVALID_ID', endpoint: ENDPOINT },
        400
      );
    }

    const householdId = auth.household.householdId;
    const now = new Date().toISOString();

    const existing = await bindValues(
      db.prepare('SELECT r2_key FROM attachments WHERE id = ? AND household_id = ?'),
      id,
      householdId
    ).first<{ r2_key: string | null }>();

    let purgedAt: string | null = null;
    const expectedPrefix = `receipts/${householdId}/`;
    if (
      existing?.r2_key &&
      existing.r2_key.startsWith(expectedPrefix) &&
      context.env?.RECEIPTS_BUCKET &&
      typeof context.env.RECEIPTS_BUCKET.delete === 'function'
    ) {
      try {
        await context.env.RECEIPTS_BUCKET.delete(existing.r2_key);
        purgedAt = now;
      } catch {
        // Best-effort R2 purge; r2_purged_at stays NULL so a future sweep can retry
      }
    }

    await bindValues(
      db.prepare(
        'UPDATE attachments SET deleted_at = ?, r2_purged_at = COALESCE(?, r2_purged_at) WHERE id = ? AND household_id = ?'
      ),
      now,
      purgedAt ?? null,
      id,
      householdId
    ).run();

    return jsonResponse({ deletedId: id, r2Purged: Boolean(purgedAt) });
  }
);
