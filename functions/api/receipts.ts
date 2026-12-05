import {
  ALLOWED_RECEIPT_MIME_TYPES,
  ALLOWED_VIDEO_MIME_TYPES,
  isValidId,
  jsonResponse,
  MAX_RECEIPT_BYTES,
  MAX_VIDEO_BYTES,
  requireHouseholdAuth,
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

  const mimeType = (file.type || '').toLowerCase();
  const isVideo = Boolean(ALLOWED_VIDEO_MIME_TYPES[mimeType]);
  const ext =
    ALLOWED_RECEIPT_MIME_TYPES[mimeType] ||
    (rawEntityType === 'issue' ? ALLOWED_VIDEO_MIME_TYPES[mimeType] : undefined);
  if (!ext) {
    return jsonResponse(
      {
        error:
          rawEntityType === 'issue'
            ? 'Unsupported format. Allowed: JPEG, PNG, WebP, HEIC, PDF, MP4, MOV, or WebM.'
            : 'Unsupported format. Allowed: JPEG, PNG, WebP, HEIC, PDF.',
      },
      400
    );
  }

  const maxAllowedBytes = isVideo ? MAX_VIDEO_BYTES : MAX_RECEIPT_BYTES;
  if (file.size === 0 || file.size > maxAllowedBytes) {
    return jsonResponse(
      {
        error: isVideo
          ? 'Video attachment must be between 1 byte and 25 MB.'
          : 'Photo or PDF attachment must be between 1 byte and 15 MB.',
      },
      400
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
  const r2Key = `receipts/${householdId}/${year}/${entityId}/${attachmentId}.${ext}`;
  const normalizedMime = mimeType === 'image/jpg' ? 'image/jpeg' : mimeType;
  const safeFileName = (file.name || `attachment.${ext}`).replace(/[^a-zA-Z0-9._ -]/g, '_').slice(0, 120);
  const now = new Date().toISOString();

  await context.env.RECEIPTS_BUCKET.put(r2Key, file.stream(), {
    httpMetadata: {
      contentType: normalizedMime,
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
      file.size,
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
    query += ' ORDER BY createdAt DESC';

    const { results } = await context.env.DB.prepare(query)
      .bind(...bindings)
      .all<AttachmentRow>();

    const records = [];
    const deletedIds: string[] = [];
    for (const row of results || []) {
      if (row.deletedAt) deletedIds.push(row.id);
      else records.push(mapAttachmentRow(row));
    }
    return jsonResponse({ records, deletedIds });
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

  return new Response(object.body, {
    status: 200,
    headers: {
      'Content-Type': contentType,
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
    .bind(now, purgedAt, id, householdId)
    .run();

  return jsonResponse({ deletedId: id, r2Purged: Boolean(purgedAt) });
}
