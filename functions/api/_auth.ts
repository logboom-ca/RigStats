import {
  bindValues,
  classifyApiError,
  D1_MIGRATION_HINT,
  getRequestPathname,
  jsonResponse,
  normalizeBindValue,
  parseJsonBody,
  parseRequestUrl,
  requireDbBinding,
  requireR2Binding,
  withApiErrorHandling,
} from './_errors';
import {
  ALLOWED_RECEIPT_MIME_TYPES,
  ALLOWED_VIDEO_MIME_TYPES,
  AuthRateLimiter,
  buildClearSessionCookie,
  buildContentDisposition,
  buildSessionSetCookie,
  hashPinPbkdf2,
  MAX_RECEIPT_BYTES,
  MAX_SCAN_BYTES,
  MAX_VIDEO_BYTES,
  parseCookieHeader,
  parseUpdatedAfterParam,
  resolveSessionSecret,
  sanitizeFilename,
  SESSION_COOKIE_NAME,
  sha256Hex,
  signSessionToken,
  validateUploadFile,
  verifyPinAgainstHash,
  verifySameOriginHeader,
  verifySessionToken,
} from './_security';
import type { Env } from './_types';

export {
  ALLOWED_RECEIPT_MIME_TYPES,
  ALLOWED_VIDEO_MIME_TYPES,
  bindValues,
  buildClearSessionCookie,
  buildContentDisposition,
  buildSessionSetCookie,
  classifyApiError,
  D1_MIGRATION_HINT,
  getRequestPathname,
  hashPinPbkdf2,
  jsonResponse,
  MAX_RECEIPT_BYTES,
  MAX_SCAN_BYTES,
  MAX_VIDEO_BYTES,
  normalizeBindValue,
  parseJsonBody,
  parseRequestUrl,
  parseUpdatedAfterParam,
  requireDbBinding,
  requireR2Binding,
  resolveSessionSecret,
  sanitizeFilename,
  SESSION_COOKIE_NAME,
  sha256Hex,
  signSessionToken,
  validateUploadFile,
  verifyPinAgainstHash,
  verifySessionToken,
  withApiErrorHandling,
};

export interface AuthenticatedHousehold {
  householdId: string;
  householdName: string;
  driverName?: string;
  defaultCurrency: 'CAD' | 'USD';
  distanceUnit: 'km' | 'mi';
  volumeUnit: 'L' | 'gal';
}

interface HouseholdDbRow {
  id: string;
  name: string;
  pin_hash: string;
  default_currency?: string | null;
  distance_unit?: string | null;
  volume_unit?: string | null;
  created_at?: string | null;
  updated_at?: string | null;
}

export const authRateLimiter = new AuthRateLimiter({
  maxFailures: 5,
  windowMs: 15 * 60 * 1000,
  baseLockoutMs: 60 * 1000,
});

export function getClientIp(request: Request): string {
  const cfIp = request.headers.get('CF-Connecting-IP')?.trim();
  if (cfIp) return cfIp;
  const xff = request.headers.get('X-Forwarded-For')?.split(',')[0]?.trim();
  if (xff) return xff;
  return 'unknown';
}

export function isValidId(value: unknown): value is string {
  return typeof value === 'string' && /^[a-zA-Z0-9_-]{4,128}$/.test(value);
}

function mapHouseholdRow(row: HouseholdDbRow, driverName?: string): AuthenticatedHousehold {
  const cleanDriver =
    typeof driverName === 'string' && driverName.trim()
      ? driverName.trim().slice(0, 80)
      : undefined;
  return {
    householdId: String(row.id),
    householdName: String(row.name || 'Household'),
    ...(cleanDriver ? { driverName: cleanDriver } : {}),
    defaultCurrency: row.default_currency === 'USD' ? 'USD' : 'CAD',
    distanceUnit: row.distance_unit === 'mi' ? 'mi' : 'km',
    volumeUnit: row.volume_unit === 'gal' ? 'gal' : 'L',
  };
}

/**
 * Verifies a plaintext household PIN against D1:
 *  1. Fast path for legacy 64-char SHA-256 hashes — transparently upgrades to salted PBKDF2 in D1
 *     so existing households are never locked out.
 *  2. Salted PBKDF2 verification against PBKDF2-hashed households.
 */
export async function verifyPinAndAutoUpgrade(
  rawPin: string,
  env: Env,
  driverName?: string
): Promise<AuthenticatedHousehold | null> {
  const trimmedPin = typeof rawPin === 'string' ? rawPin.trim() : '';
  if (!trimmedPin) return null;

  const dbCheck = requireDbBinding(env, '/api/auth/verify');
  if ('response' in dbCheck) {
    throw new Error('Cloudflare D1 binding DB is not configured.');
  }
  const db = dbCheck.db;

  // 1. Fast path: legacy unsalted SHA-256 lookup + transparent PBKDF2 upgrade
  const legacyHash = await sha256Hex(trimmedPin);
  const legacyRow = await bindValues(
    db.prepare('SELECT * FROM households WHERE pin_hash = ?'),
    legacyHash
  ).first<HouseholdDbRow>();

  if (legacyRow && legacyRow.id) {
    const check = await verifyPinAgainstHash(trimmedPin, legacyRow.pin_hash);
    if (check.valid) {
      if (check.needsUpgrade) {
        await persistPbkdf2UpgradeSafe(db, legacyRow.id, trimmedPin);
      }
      return mapHouseholdRow(legacyRow, driverName);
    }
  }

  // 2. Modern salted PBKDF2 verification
  const { results } = await db
    .prepare("SELECT * FROM households WHERE pin_hash LIKE 'pbkdf2$%'")
    .all<HouseholdDbRow>();

  for (const row of results || []) {
    if (!row?.id || !row.pin_hash) continue;
    const check = await verifyPinAgainstHash(trimmedPin, row.pin_hash);
    if (check.valid) {
      if (check.needsUpgrade) {
        await persistPbkdf2UpgradeSafe(db, row.id, trimmedPin);
      }
      return mapHouseholdRow(row, driverName);
    }
  }

  return null;
}

async function persistPbkdf2UpgradeSafe(
  db: NonNullable<Env['DB']>,
  householdId: string,
  rawPin: string
): Promise<void> {
  try {
    const upgradedHash = await hashPinPbkdf2(rawPin);
    const now = new Date().toISOString();
    try {
      await bindValues(
        db.prepare('UPDATE households SET pin_hash = ?, updated_at = ? WHERE id = ?'),
        upgradedHash,
        now,
        householdId
      ).run();
    } catch {
      await bindValues(
        db.prepare('UPDATE households SET pin_hash = ? WHERE id = ?'),
        upgradedHash,
        householdId
      ).run();
    }
  } catch (err) {
    // Non-fatal: still allow login so a transient write issue never locks out the household
    console.warn('[RigStats Auth] Failed to persist PBKDF2 upgrade:', err);
  }
}

export async function createSessionCookieHeader(
  householdId: string,
  env: Env,
  request: Request,
  driverName?: string
): Promise<string> {
  const secret = resolveSessionSecret(env?.SESSION_SECRET);
  const token = await signSessionToken(
    householdId,
    secret,
    Math.floor(Date.now() / 1000),
    undefined,
    driverName
  );
  const isHttps =
    request.url.startsWith('https://') ||
    request.headers.get('X-Forwarded-Proto')?.toLowerCase() === 'https';
  return buildSessionSetCookie(token, {
    secure: isHttps,
    sameSite: 'Strict',
  });
}

export function clearSessionCookieHeader(request: Request): string {
  const isHttps =
    request.url.startsWith('https://') ||
    request.headers.get('X-Forwarded-Proto')?.toLowerCase() === 'https';
  return buildClearSessionCookie({
    secure: isHttps,
    sameSite: 'Strict',
  });
}

/**
 * Authenticates callers via signed `rigstats_session` HttpOnly cookie first,
 * falling back temporarily to `X-Household-Pin` for backward compatibility with cached clients.
 * Always derives `householdId` from D1 — never trusts client-supplied `householdId`.
 */
export async function requireHouseholdAuth(
  request: Request,
  env: Env
): Promise<
  | { household: AuthenticatedHousehold; authMethod: 'cookie' | 'pin' }
  | { response: Response }
> {
  const endpoint = getRequestPathname(request, '/api');
  const dbCheck = requireDbBinding(env, endpoint);
  if ('response' in dbCheck) {
    return { response: dbCheck.response };
  }
  const db = dbCheck.db;

  try {
    // 1. Signed HttpOnly session cookie (preferred)
    const cookies = parseCookieHeader(request.headers.get('Cookie'));
    const sessionToken = cookies[SESSION_COOKIE_NAME];
    if (sessionToken) {
      const secret = resolveSessionSecret(env?.SESSION_SECRET);
      const verified = await verifySessionToken(sessionToken, secret);
      if (verified.valid) {
        const parsedUrl = parseRequestUrl(request);
        const expectedHost =
          request.headers.get('X-Forwarded-Host') ||
          request.headers.get('Host') ||
          parsedUrl?.host ||
          null;
        if (
          !verifySameOriginHeader(
            request.method,
            request.headers.get('Origin'),
            expectedHost
          )
        ) {
          return {
            response: jsonResponse(
              { error: 'Cross-origin request rejected.', code: 'CSRF_ORIGIN_MISMATCH', endpoint },
              403
            ),
          };
        }

        const row = await bindValues(
          db.prepare('SELECT * FROM households WHERE id = ?'),
          verified.householdId
        ).first<HouseholdDbRow>();
        if (row && row.id) {
          return {
            household: mapHouseholdRow(row, verified.driverName),
            authMethod: 'cookie',
          };
        }
      }
    }

    // 2. Temporary fallback: X-Household-Pin header for backward compatibility
    const rawPin = request.headers.get('X-Household-Pin')?.trim();
    if (!rawPin) {
      return {
        response: jsonResponse(
          {
            error: 'Authentication required. Sign in with your Household PIN.',
            code: 'AUTH_REQUIRED',
            endpoint,
          },
          401
        ),
      };
    }

    const clientIp = getClientIp(request);
    const rateCheck = authRateLimiter.check(clientIp);
    if (rateCheck.blocked) {
      return {
        response: jsonResponse(
          {
            error: `Too many invalid PIN attempts. Please wait ${rateCheck.retryAfterSec} seconds and try again.`,
            code: 'RATE_LIMITED',
            retryAfter: rateCheck.retryAfterSec,
            endpoint,
          },
          429,
          { 'Retry-After': String(rateCheck.retryAfterSec) }
        ),
      };
    }

    const headerDriver = request.headers.get('X-Driver-Name')?.trim() || undefined;
    const household = await verifyPinAndAutoUpgrade(rawPin, env, headerDriver);
    if (!household) {
      const failure = authRateLimiter.recordFailure(clientIp);
      if (failure.blocked) {
        return {
          response: jsonResponse(
            {
              error: `Too many invalid PIN attempts. Please wait ${failure.retryAfterSec} seconds and try again.`,
              code: 'RATE_LIMITED',
              retryAfter: failure.retryAfterSec,
              endpoint,
            },
            429,
            { 'Retry-After': String(failure.retryAfterSec) }
          ),
        };
      }
      return {
        response: jsonResponse(
          { error: 'Invalid household PIN.', code: 'INVALID_PIN', endpoint },
          401
        ),
      };
    }

    authRateLimiter.recordSuccess(clientIp);
    return { household, authMethod: 'pin' };
  } catch (err) {
    return { response: classifyApiError(err, endpoint) };
  }
}
