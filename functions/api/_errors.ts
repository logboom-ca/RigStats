import type { D1Database, D1PreparedStatement, Env, PagesContext, R2Bucket } from './_types';

export type D1BindValue = string | number | null | ArrayBuffer | Uint8Array;

export interface StructuredApiErrorBody {
  error: string;
  code: string;
  hint?: string;
  endpoint?: string;
}

export const D1_MIGRATION_HINT =
  'Apply pending Cloudflare D1 migrations with: wrangler d1 migrations apply rigstats-db --remote';

export function jsonResponse(
  data: unknown,
  status = 200,
  extraHeaders?: Record<string, string>
): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      ...(extraHeaders || {}),
    },
  });
}

/**
 * Normalizes any JavaScript value into a D1/SQLite-safe bind parameter:
 * - `undefined` / `null` -> `null`
 * - `boolean` -> `1` | `0`
 * - non-finite numbers (`NaN`, `Infinity`) -> `null`
 */
export function normalizeBindValue(value: unknown): D1BindValue {
  if (value === undefined || value === null) return null;
  if (typeof value === 'boolean') return value ? 1 : 0;
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (typeof value === 'string') return value;
  if (value instanceof Uint8Array || value instanceof ArrayBuffer) return value;
  return String(value);
}

/**
 * Binds normalized values to a D1 prepared statement so `undefined`, `NaN`, or booleans
 * never trigger D1_TYPE_ERROR / Worker Error 1101 exceptions.
 */
export function bindValues(
  stmt: D1PreparedStatement,
  ...values: unknown[]
): D1PreparedStatement {
  return stmt.bind(...values.map(normalizeBindValue));
}

export function getRequestPathname(request: Request, fallback = '/api'): string {
  try {
    return new URL(request.url).pathname || fallback;
  } catch {
    return fallback;
  }
}

export function parseRequestUrl(request: Request): URL | null {
  try {
    return new URL(request.url);
  } catch {
    return null;
  }
}

export function requireDbBinding(
  env: Env | undefined | null,
  endpoint: string
): { db: D1Database } | { response: Response } {
  if (!env || !env.DB || typeof env.DB.prepare !== 'function') {
    const body: StructuredApiErrorBody = {
      error: `Cloudflare D1 database binding (DB) is not configured for ${endpoint}.`,
      code: 'MISSING_DB_BINDING',
      hint: 'Verify the D1 binding named "DB" (rigstats-db) in Cloudflare Pages Settings -> Functions -> D1 database bindings.',
      endpoint,
    };
    return { response: jsonResponse(body, 503) };
  }
  return { db: env.DB };
}

export function requireR2Binding(
  env: Env | undefined | null,
  endpoint: string
): { bucket: R2Bucket } | { response: Response } {
  if (!env || !env.RECEIPTS_BUCKET || typeof env.RECEIPTS_BUCKET.get !== 'function') {
    const body: StructuredApiErrorBody = {
      error: `Cloudflare R2 storage binding (RECEIPTS_BUCKET) is not configured for ${endpoint}.`,
      code: 'MISSING_R2_BINDING',
      hint: 'Verify the R2 bucket binding named "RECEIPTS_BUCKET" (rigstats-receipts) in Cloudflare Pages Settings -> Functions -> R2 bucket bindings.',
      endpoint,
    };
    return { response: jsonResponse(body, 503) };
  }
  return { bucket: env.RECEIPTS_BUCKET };
}

export async function parseJsonBody<T extends Record<string, unknown>>(
  request: Request,
  endpoint: string
): Promise<{ data: T } | { response: Response }> {
  let raw: unknown;
  try {
    raw = await request.json();
  } catch {
    return {
      response: jsonResponse(
        {
          error: 'Invalid or malformed JSON request body.',
          code: 'INVALID_JSON',
          endpoint,
        } satisfies StructuredApiErrorBody,
        400
      ),
    };
  }
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return {
      response: jsonResponse(
        {
          error: 'Request body must be a JSON object.',
          code: 'INVALID_JSON_OBJECT',
          endpoint,
        } satisfies StructuredApiErrorBody,
        400
      ),
    };
  }
  return { data: raw as T };
}

function extractErrorMessage(err: unknown): string {
  if (err instanceof Error) {
    const causeMsg =
      err.cause instanceof Error
        ? err.cause.message
        : typeof err.cause === 'string'
        ? err.cause
        : '';
    return causeMsg ? `${err.message}: ${causeMsg}` : err.message;
  }
  if (typeof err === 'string') return err;
  try {
    return JSON.stringify(err);
  } catch {
    return 'Unknown error';
  }
}

/**
 * Classifies D1, SQLite, binding, and runtime errors into clean, structured JSON HTTP responses
 * without ever leaking secrets or raw stack traces.
 */
export function classifyApiError(err: unknown, endpoint: string): Response {
  const message = extractErrorMessage(err);

  // 1. Missing D1 table (e.g. migration 0005 not yet applied on remote rigstats-db)
  const missingTableMatch = message.match(/no such table:\s*([a-zA-Z0-9_."'-]+)/i);
  if (missingTableMatch) {
    const tableName = missingTableMatch[1].replace(/["'`]/g, '');
    return jsonResponse(
      {
        error: `Database table "${tableName}" is missing on ${endpoint}.`,
        code: 'SCHEMA_OUT_OF_DATE',
        hint: D1_MIGRATION_HINT,
        endpoint,
      } satisfies StructuredApiErrorBody,
      503
    );
  }

  // 2. Missing D1 column (e.g. migrations 0004 or 0006 not yet applied on remote rigstats-db)
  const missingColumnMatch =
    message.match(/no such column:\s*([a-zA-Z0-9_."'-]+)/i) ||
    message.match(/table\s+[a-zA-Z0-9_."'-]+\s+has no column named\s+([a-zA-Z0-9_."'-]+)/i);
  if (missingColumnMatch) {
    const colName = missingColumnMatch[1].replace(/["'`]/g, '');
    return jsonResponse(
      {
        error: `Database column "${colName}" is missing on ${endpoint}.`,
        code: 'SCHEMA_OUT_OF_DATE',
        hint: D1_MIGRATION_HINT,
        endpoint,
      } satisfies StructuredApiErrorBody,
      503
    );
  }

  // 3. Foreign key constraint violation
  if (/FOREIGN KEY constraint failed/i.test(message)) {
    return jsonResponse(
      {
        error: `A referenced parent record was not found while saving to ${endpoint}.`,
        code: 'FOREIGN_KEY_CONSTRAINT',
        hint: 'Sync your vehicles, templates, or parent records first, then retry.',
        endpoint,
      } satisfies StructuredApiErrorBody,
      400
    );
  }

  // 4. CHECK / NOT NULL / UNIQUE constraint violation
  if (/(CHECK|NOT NULL|UNIQUE) constraint failed/i.test(message)) {
    const isCheck = /CHECK constraint failed/i.test(message);
    return jsonResponse(
      {
        error: isCheck
          ? `A field value failed database validation on ${endpoint}.`
          : `Database constraint validation failed on ${endpoint}.`,
        code: 'DB_CONSTRAINT_FAILED',
        hint: isCheck
          ? 'If this happened on a newer attachment or entity type, ensure pending D1 migrations are applied.'
          : undefined,
        endpoint,
      } satisfies StructuredApiErrorBody,
      400
    );
  }

  // 5. D1 bind type error
  if (/D1_TYPE_ERROR|Type 'undefined' not supported/i.test(message)) {
    return jsonResponse(
      {
        error: `Invalid parameter type encountered while saving to ${endpoint}.`,
        code: 'INVALID_BIND_VALUE',
        endpoint,
      } satisfies StructuredApiErrorBody,
      400
    );
  }

  // 6. Unexpected server error (log internally, return safe JSON)
  console.error(`[RigStats API] Unhandled error in ${endpoint}:`, err);
  return jsonResponse(
    {
      error: `Unexpected server error on ${endpoint}. Please retry in a moment.`,
      code: 'INTERNAL_ERROR',
      endpoint,
    } satisfies StructuredApiErrorBody,
    500
  );
}

/**
 * Wraps any Cloudflare Pages route handler so thrown exceptions are always converted
 * into structured JSON responses instead of triggering Cloudflare Error 1101.
 */
export function withApiErrorHandling(
  endpoint: string,
  handler: (context: PagesContext) => Promise<Response>
): (context: PagesContext) => Promise<Response> {
  return async (context: PagesContext): Promise<Response> => {
    try {
      return await handler(context);
    } catch (err) {
      return classifyApiError(err, endpoint);
    }
  };
}
