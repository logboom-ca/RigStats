import { ApiError } from './apiClient';

export type RecallRegion = 'ca' | 'us' | 'both';

export interface DecodedVinSpecs {
  vin: string;
  year: number | null;
  make: string | null;
  model: string | null;
  trim: string | null;
  bodyClass: string | null;
  vehicleType: string | null;
  driveType: string | null;
  fuelTypePrimary: string | null;
  engineCylinders: string | null;
  engineDisplacementL: string | null;
  engineModel: string | null;
  transmissionStyle: string | null;
  manufacturer: string | null;
  gvwr: string | null;
  errorCode: string | null;
  errorText: string | null;
}

export interface SafetyRecallRecord {
  source: 'tc' | 'nhtsa';
  recallNumber: string;
  manufacturerRecallNumber?: string | null;
  recallDate: string;
  manufacturer: string;
  component: string;
  notificationType?: string | null;
  unitsAffected?: number | null;
  summary: string;
  consequence?: string | null;
  remedy?: string | null;
  parkIt?: boolean;
  parkOutside?: boolean;
  officialUrl: string;
}

export interface RecallLookupResult {
  region: RecallRegion;
  query: { make: string; model: string; year: number };
  count: number;
  recalls: SafetyRecallRecord[];
  warnings: string[];
}

export const VIN_REGEX = /^[A-HJ-NPR-Z0-9]{17}$/;

export function normalizeVinInput(raw: string): string {
  return raw.replace(/[\s-]/g, '').toUpperCase();
}

export function isValidVin(raw: string): boolean {
  return VIN_REGEX.test(normalizeVinInput(raw));
}

export interface TcCellLike {
  Name?: string;
  Value?: { Literal?: string | number | null };
}

/**
 * Pure parser for Transport Canada VRDB `ResultSet` rows so unit tests can validate
 * Transport Canada response normalization directly without network calls.
 */
export function parseTransportCanadaResultSet(
  resultSet: unknown[]
): Array<Record<string, string>> {
  if (!Array.isArray(resultSet)) return [];
  return resultSet.map((row) => {
    const record: Record<string, string> = {};
    if (!Array.isArray(row)) return record;
    for (const cell of row as TcCellLike[]) {
      const name = typeof cell?.Name === 'string' ? cell.Name.trim() : '';
      const literal = cell?.Value?.Literal;
      if (!name || literal === null || literal === undefined) continue;
      record[name] = String(literal).trim();
    }
    return record;
  });
}

export function parseTransportCanadaComment(comment: string): {
  summary: string;
  consequence: string | null;
  remedy: string | null;
} {
  const normalized = (comment || '').replace(/\r\n/g, '\n').trim();
  if (!normalized) {
    return {
      summary: 'Safety recall notice issued by Transport Canada.',
      consequence: null,
      remedy: null,
    };
  }
  const issueMatch = normalized.match(
    /Issue:\s*([\s\S]*?)(?=\n\s*(?:Safety Risk|Corrective Action):|$)/i
  );
  const riskMatch = normalized.match(/Safety Risk:\s*([\s\S]*?)(?=\n\s*Corrective Action:|$)/i);
  const actionMatch = normalized.match(/Corrective Action:\s*([\s\S]*)$/i);

  if (issueMatch || riskMatch || actionMatch) {
    return {
      summary: (issueMatch?.[1] || normalized).trim(),
      consequence: riskMatch?.[1]?.trim() || null,
      remedy: actionMatch?.[1]?.trim() || null,
    };
  }

  return { summary: normalized, consequence: null, remedy: null };
}

function buildHeaders(pin?: string): HeadersInit {
  const headers: Record<string, string> = { Accept: 'application/json' };
  const trimmed = (pin || '').trim();
  if (trimmed) {
    headers['X-Household-Pin'] = trimmed;
  }
  return headers;
}

async function fetchNhtsaProxy<T>(query: string, pin?: string): Promise<T> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    throw new ApiError(
      'You appear to be offline. Connect to the internet to look up VIN specs or safety recalls.',
      0,
      { code: 'OFFLINE', endpoint: '/api/nhtsa' }
    );
  }

  let res: Response;
  try {
    res = await fetch(`/api/nhtsa?${query}`, {
      method: 'GET',
      credentials: 'include',
      headers: buildHeaders(pin),
    });
  } catch {
    throw new ApiError(
      'Network error while contacting the vehicle lookup service. Check your connection and try again.',
      0,
      { code: 'NETWORK_ERROR', endpoint: '/api/nhtsa' }
    );
  }

  let body: Record<string, unknown> | null = null;
  try {
    body = (await res.json()) as Record<string, unknown>;
  } catch {
    body = null;
  }

  if (!res.ok) {
    const message =
      (body && typeof body.error === 'string' && body.error.trim()) ||
      (res.status === 401
        ? 'Sign in with your Household PIN in Settings to use VIN decoding and recall lookups.'
        : res.status === 404
        ? 'Vehicle lookup API is unavailable in local preview mode. Deploy on Cloudflare Pages to use live lookups.'
        : `Lookup request failed (HTTP ${res.status}).`);
    throw new ApiError(message, res.status, {
      code: body && typeof body.code === 'string' ? body.code : undefined,
      endpoint: '/api/nhtsa',
    });
  }

  return (body ?? {}) as T;
}

export async function decodeVinLookup(
  rawVin: string,
  pin?: string
): Promise<DecodedVinSpecs> {
  const normalized = normalizeVinInput(rawVin);
  if (!VIN_REGEX.test(normalized)) {
    throw new ApiError(
      'Enter a valid 17-character VIN (letters and numbers, excluding I, O, and Q).',
      400,
      { code: 'INVALID_VIN', endpoint: '/api/nhtsa' }
    );
  }
  const res = await fetchNhtsaProxy<{ decoded: DecodedVinSpecs }>(
    `vin=${encodeURIComponent(normalized)}`,
    pin
  );
  return res.decoded;
}

export async function fetchSafetyRecalls(
  params: { make: string; model: string; year: number; region?: RecallRegion },
  pin?: string
): Promise<RecallLookupResult> {
  const qs = new URLSearchParams({
    make: params.make.trim(),
    model: params.model.trim(),
    year: String(params.year),
  });
  if (params.region) {
    qs.set('region', params.region);
  }
  return fetchNhtsaProxy<RecallLookupResult>(qs.toString(), pin);
}
