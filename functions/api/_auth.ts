import type { Env } from './_types';

export interface AuthenticatedHousehold {
  householdId: string;
  householdName: string;
  defaultCurrency: 'CAD' | 'USD';
  distanceUnit: 'km' | 'mi';
  volumeUnit: 'L' | 'gal';
}

export const MAX_RECEIPT_BYTES = 15 * 1024 * 1024; // 15 MB for photos & PDFs
export const MAX_VIDEO_BYTES = 25 * 1024 * 1024; // 25 MB for issue video clips

export const ALLOWED_RECEIPT_MIME_TYPES: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/jpg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/heic': 'heic',
  'image/heif': 'heif',
  'application/pdf': 'pdf',
};

export const ALLOWED_VIDEO_MIME_TYPES: Record<string, string> = {
  'video/mp4': 'mp4',
  'video/quicktime': 'mov',
  'video/webm': 'webm',
};

export function jsonResponse(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
    },
  });
}

export async function sha256Hex(input: string): Promise<string> {
  const bytes = new TextEncoder().encode(input);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export function isValidId(value: unknown): value is string {
  return typeof value === 'string' && /^[a-zA-Z0-9_-]{4,128}$/.test(value);
}

/**
 * Authenticates the caller strictly from the X-Household-Pin header.
 * Always derives householdId from the D1 lookup — never trusts client-supplied householdId.
 */
export async function requireHouseholdAuth(
  request: Request,
  env: Env
): Promise<{ household: AuthenticatedHousehold } | { response: Response }> {
  const rawPin = request.headers.get('X-Household-Pin')?.trim();
  if (!rawPin) {
    return {
      response: jsonResponse({ error: 'Missing X-Household-Pin header.' }, 401),
    };
  }

  const pinHash = await sha256Hex(rawPin);
  const row = await env.DB.prepare('SELECT * FROM households WHERE pinHash = ?')
    .bind(pinHash)
    .first<{
      id: string;
      name: string;
      defaultCurrency?: string;
      distanceUnit?: string;
      volumeUnit?: string;
    }>();

  if (!row || !row.id) {
    return {
      response: jsonResponse({ error: 'Invalid household PIN.' }, 401),
    };
  }

  return {
    household: {
      householdId: String(row.id),
      householdName: String(row.name || 'Household'),
      defaultCurrency: row.defaultCurrency === 'USD' ? 'USD' : 'CAD',
      distanceUnit: row.distanceUnit === 'mi' ? 'mi' : 'km',
      volumeUnit: row.volumeUnit === 'gal' ? 'gal' : 'L',
    },
  };
}
