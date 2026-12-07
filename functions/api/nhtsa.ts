import {
  jsonResponse,
  parseRequestUrl,
  requireHouseholdAuth,
  withApiErrorHandling,
} from './_auth';
import type { PagesContext } from './_types';

const ENDPOINT = '/api/nhtsa';

const NHTSA_VPIC_ORIGIN = 'https://vpic.nhtsa.dot.gov';
const NHTSA_RECALLS_ORIGIN = 'https://api.nhtsa.gov';
const TRANSPORT_CANADA_ORIGIN = 'https://data.tc.gc.ca';

const VIN_PATTERN = /^[A-HJ-NPR-Z0-9]{17}$/;
const SAFE_TEXT_PARAM_PATTERN = /^[a-zA-Z0-9\s\-./&'()]+$/;
const MAX_TC_SUMMARIES = 15;
const UPSTREAM_TIMEOUT_MS = 8500;

export interface DecodedVinResponse {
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

export interface UnifiedSafetyRecall {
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

interface TcKeyValueCell {
  Name?: string;
  Value?: {
    Type?: string;
    Literal?: string | number | null;
  };
}

function cleanField(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.toLowerCase() === 'not applicable' || trimmed === '0') {
    return null;
  }
  return trimmed;
}

async function fetchJsonWithTimeout(url: string, timeoutMs = UPSTREAM_TIMEOUT_MS): Promise<unknown> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      method: 'GET',
      headers: {
        Accept: 'application/json',
        'User-Agent': 'RigStats/1.0 (+https://rigstats.app)',
      },
      signal: controller.signal,
    });
    if (!res.ok) {
      throw new Error(`Upstream returned HTTP ${res.status}`);
    }
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

function parseTcRowMap(row: unknown): Record<string, string> {
  const map: Record<string, string> = {};
  if (!Array.isArray(row)) return map;
  for (const cell of row as TcKeyValueCell[]) {
    const key = typeof cell?.Name === 'string' ? cell.Name.trim() : '';
    const lit = cell?.Value?.Literal;
    if (!key || lit === null || lit === undefined) continue;
    map[key] = String(lit).trim();
  }
  return map;
}

function formatTcDateToIso(raw: string | undefined): string {
  if (!raw) return '';
  const trimmed = raw.trim();
  // Already ISO YYYY-MM-DD
  if (/^\d{4}-\d{2}-\d{2}/.test(trimmed)) return trimmed.slice(0, 10);
  // Format like "12/20/2019 12:00:00 AM" (MM/DD/YYYY)
  const mdy = trimmed.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/);
  if (mdy) {
    const month = mdy[1].padStart(2, '0');
    const day = mdy[2].padStart(2, '0');
    const year = mdy[3];
    return `${year}-${month}-${day}`;
  }
  return trimmed;
}

function formatNhtsaDateToIso(raw: string | undefined): string {
  if (!raw) return '';
  const trimmed = raw.trim();
  if (/^\d{4}-\d{2}-\d{2}/.test(trimmed)) return trimmed.slice(0, 10);
  // NHTSA format: "DD/MM/YYYY" (e.g. "21/05/2020")
  const dmy = trimmed.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  if (dmy) {
    return `${dmy[3]}-${dmy[2]}-${dmy[1]}`;
  }
  return trimmed;
}

function splitTransportCanadaComment(comment: string): {
  summary: string;
  consequence: string | null;
  remedy: string | null;
} {
  const normalized = comment.replace(/\r\n/g, '\n').trim();
  if (!normalized) {
    return { summary: 'Safety recall notice issued by Transport Canada.', consequence: null, remedy: null };
  }

  const issueMatch = normalized.match(/Issue:\s*([\s\S]*?)(?=\n\s*(?:Safety Risk|Corrective Action):|$)/i);
  const riskMatch = normalized.match(/Safety Risk:\s*([\s\S]*?)(?=\n\s*Corrective Action:|$)/i);
  const actionMatch = normalized.match(/Corrective Action:\s*([\s\S]*)$/i);

  if (issueMatch || riskMatch || actionMatch) {
    return {
      summary: (issueMatch?.[1] || normalized).trim(),
      consequence: riskMatch?.[1]?.trim() || null,
      remedy: actionMatch?.[1]?.trim() || null,
    };
  }

  return {
    summary: normalized,
    consequence: null,
    remedy: null,
  };
}

async function decodeVin(vin: string): Promise<DecodedVinResponse> {
  const url = `${NHTSA_VPIC_ORIGIN}/api/vehicles/DecodeVinValuesExtended/${encodeURIComponent(
    vin
  )}?format=json`;
  const payload = (await fetchJsonWithTimeout(url)) as {
    Results?: Array<Record<string, string>>;
  };
  const first = Array.isArray(payload?.Results) ? payload.Results[0] || {} : {};

  const parsedYear = Number(first.ModelYear);
  const year =
    Number.isFinite(parsedYear) && parsedYear >= 1950 && parsedYear <= 2040
      ? Math.round(parsedYear)
      : null;

  const dispRaw = cleanField(first.DisplacementL);
  const engineDisplacementL = dispRaw
    ? Number.isFinite(Number(dispRaw))
      ? Number(Number(dispRaw).toFixed(1)).toString()
      : dispRaw
    : null;

  return {
    vin,
    year,
    make: cleanField(first.Make),
    model: cleanField(first.Model),
    trim: cleanField(first.Trim) || cleanField(first.Series),
    bodyClass: cleanField(first.BodyClass),
    vehicleType: cleanField(first.VehicleType),
    driveType: cleanField(first.DriveType),
    fuelTypePrimary: cleanField(first.FuelTypePrimary),
    engineCylinders: cleanField(first.EngineCylinders),
    engineDisplacementL,
    engineModel: cleanField(first.EngineModel),
    transmissionStyle: cleanField(first.TransmissionStyle),
    manufacturer: cleanField(first.Manufacturer),
    gvwr: cleanField(first.GVWR),
    errorCode: cleanField(first.ErrorCode),
    errorText: cleanField(first.ErrorText),
  };
}

async function fetchTransportCanadaRecalls(
  make: string,
  model: string,
  year: number
): Promise<UnifiedSafetyRecall[]> {
  const tcMake = make.trim().toUpperCase();
  const tcModel = model.trim().toUpperCase();
  const listUrl = `${TRANSPORT_CANADA_ORIGIN}/v1.3/api/eng/vehicle-recall-database/recall/make-name/${encodeURIComponent(
    tcMake
  )}/model-name/${encodeURIComponent(tcModel)}/year-range/${year}-${year}?format=json`;

  const payload = (await fetchJsonWithTimeout(listUrl)) as { ResultSet?: unknown[] };
  const rows = Array.isArray(payload?.ResultSet) ? payload.ResultSet : [];

  const uniqueByNumber = new Map<
    string,
    { recallNumber: string; recallDate: string; manufacturer: string }
  >();
  for (const row of rows) {
    const map = parseTcRowMap(row);
    const rn = map['Recall number'] || map['RECALL_NUMBER_NUM'] || '';
    if (!rn) continue;
    if (!uniqueByNumber.has(rn)) {
      uniqueByNumber.set(rn, {
        recallNumber: rn,
        recallDate: formatTcDateToIso(map['Recall date']),
        manufacturer: map['Manufacturer Name'] || map['Make name'] || tcMake,
      });
    }
  }

  const orderedHeaders = Array.from(uniqueByNumber.values()).sort((a, b) =>
    b.recallDate.localeCompare(a.recallDate)
  );

  // Fetch detailed summaries concurrently for the most recent recalls
  const toDetail = orderedHeaders.slice(0, MAX_TC_SUMMARIES);
  const restHeaders = orderedHeaders.slice(MAX_TC_SUMMARIES);

  const detailedRecalls = await Promise.all(
    toDetail.map(async (header): Promise<UnifiedSafetyRecall> => {
      const officialUrl = `https://wwwapps.tc.gc.ca/Saf-Sec-Sur/7/VRDB-BDRV/search-recherche/detail.aspx?lang=eng&rn=${encodeURIComponent(
        header.recallNumber
      )}`;
      try {
        const summaryUrl = `${TRANSPORT_CANADA_ORIGIN}/v1.3/api/eng/vehicle-recall-database/recall-summary/recall-number/${encodeURIComponent(
          header.recallNumber
        )}?format=json`;
        const summaryPayload = (await fetchJsonWithTimeout(summaryUrl, 6000)) as {
          ResultSet?: unknown[];
        };
        const firstRow = Array.isArray(summaryPayload?.ResultSet)
          ? parseTcRowMap(summaryPayload.ResultSet[0])
          : {};

        const comment = firstRow['COMMENT_ETXT'] || '';
        const parsedComment = splitTransportCanadaComment(comment);
        const unitsRaw = Number(firstRow['UNIT_AFFECTED_NBR']);

        return {
          source: 'tc',
          recallNumber: header.recallNumber,
          manufacturerRecallNumber: firstRow['MANUFACTURER_RECALL_NO_TXT'] || null,
          recallDate: header.recallDate,
          manufacturer: header.manufacturer,
          component: firstRow['SYSTEM_TYPE_ETXT'] || firstRow['CATEGORY_ETXT'] || 'Safety Recall',
          notificationType: firstRow['NOTIFICATION_TYPE_ETXT'] || null,
          unitsAffected: Number.isFinite(unitsRaw) && unitsRaw > 0 ? Math.round(unitsRaw) : null,
          summary: parsedComment.summary,
          consequence: parsedComment.consequence,
          remedy: parsedComment.remedy,
          officialUrl,
        };
      } catch {
        return {
          source: 'tc',
          recallNumber: header.recallNumber,
          recallDate: header.recallDate,
          manufacturer: header.manufacturer,
          component: 'Safety Recall',
          summary: 'Open official Transport Canada notice for complete recall details.',
          officialUrl,
        };
      }
    })
  );

  const overflowRecalls: UnifiedSafetyRecall[] = restHeaders.map((header) => ({
    source: 'tc',
    recallNumber: header.recallNumber,
    recallDate: header.recallDate,
    manufacturer: header.manufacturer,
    component: 'Safety Recall',
    summary: 'Open official Transport Canada notice for complete recall details.',
    officialUrl: `https://wwwapps.tc.gc.ca/Saf-Sec-Sur/7/VRDB-BDRV/search-recherche/detail.aspx?lang=eng&rn=${encodeURIComponent(
      header.recallNumber
    )}`,
  }));

  return [...detailedRecalls, ...overflowRecalls];
}

async function fetchNhtsaRecalls(
  make: string,
  model: string,
  year: number
): Promise<UnifiedSafetyRecall[]> {
  const url = `${NHTSA_RECALLS_ORIGIN}/recalls/recallsByVehicle?make=${encodeURIComponent(
    make
  )}&model=${encodeURIComponent(model)}&modelYear=${year}`;

  const payload = (await fetchJsonWithTimeout(url)) as {
    results?: Array<Record<string, unknown>>;
  };
  const results = Array.isArray(payload?.results) ? payload.results : [];

  return results
    .map((item): UnifiedSafetyRecall | null => {
      const campaign = typeof item.NHTSACampaignNumber === 'string' ? item.NHTSACampaignNumber.trim() : '';
      if (!campaign) return null;
      return {
        source: 'nhtsa',
        recallNumber: campaign,
        recallDate: formatNhtsaDateToIso(
          typeof item.ReportReceivedDate === 'string' ? item.ReportReceivedDate : ''
        ),
        manufacturer: typeof item.Manufacturer === 'string' ? item.Manufacturer.trim() : make,
        component: typeof item.Component === 'string' ? item.Component.trim() : 'Safety Recall',
        summary: typeof item.Summary === 'string' ? item.Summary.trim() : 'Safety recall notice.',
        consequence: typeof item.Consequence === 'string' ? item.Consequence.trim() || null : null,
        remedy: typeof item.Remedy === 'string' ? item.Remedy.trim() || null : null,
        parkIt: Boolean(item.parkIt),
        parkOutside: Boolean(item.parkOutSide),
        officialUrl: `https://www.nhtsa.gov/recalls?nhtsaId=${encodeURIComponent(campaign)}`,
      };
    })
    .filter((r): r is UnifiedSafetyRecall => r !== null)
    .sort((a, b) => b.recallDate.localeCompare(a.recallDate));
}

export const onRequestGet = withApiErrorHandling(
  ENDPOINT,
  async (context: PagesContext): Promise<Response> => {
    const auth = await requireHouseholdAuth(context.request, context.env);
    if ('response' in auth) return auth.response;

    const parsedUrl = parseRequestUrl(context.request);
    if (!parsedUrl) {
      return jsonResponse({ error: 'Invalid request URL.', code: 'BAD_REQUEST', endpoint: ENDPOINT }, 400);
    }

    const rawVin = parsedUrl.searchParams.get('vin');
    const rawMake = parsedUrl.searchParams.get('make');
    const rawModel = parsedUrl.searchParams.get('model');
    const rawYear = parsedUrl.searchParams.get('year');
    const rawRegion = parsedUrl.searchParams.get('region');

    // Mode 1: VIN decode
    if (rawVin !== null) {
      const normalizedVin = rawVin.replace(/[\s-]/g, '').toUpperCase();
      if (!VIN_PATTERN.test(normalizedVin)) {
        return jsonResponse(
          {
            error: 'Enter a valid 17-character VIN (letters and numbers, excluding I, O, and Q).',
            code: 'INVALID_VIN',
            endpoint: ENDPOINT,
          },
          400
        );
      }

      try {
        const decoded = await decodeVin(normalizedVin);
        return jsonResponse({ mode: 'vin', decoded }, 200);
      } catch {
        return jsonResponse(
          {
            error: 'Unable to reach NHTSA VIN decoder right now. Please try again when online.',
            code: 'UPSTREAM_UNAVAILABLE',
            endpoint: ENDPOINT,
          },
          502
        );
      }
    }

    // Mode 2: Recall lookup (Transport Canada &/or NHTSA)
    if (rawMake !== null || rawModel !== null || rawYear !== null) {
      const make = (rawMake || '').trim();
      const model = (rawModel || '').trim();
      const year = Number(rawYear);

      if (!make || make.length > 60 || !SAFE_TEXT_PARAM_PATTERN.test(make)) {
        return jsonResponse(
          { error: 'Valid vehicle make is required for recall lookup.', code: 'INVALID_MAKE', endpoint: ENDPOINT },
          400
        );
      }
      if (!model || model.length > 80 || !SAFE_TEXT_PARAM_PATTERN.test(model)) {
        return jsonResponse(
          { error: 'Valid vehicle model is required for recall lookup.', code: 'INVALID_MODEL', endpoint: ENDPOINT },
          400
        );
      }
      if (!Number.isInteger(year) || year < 1950 || year > 2040) {
        return jsonResponse(
          { error: 'Valid 4-digit model year (1950–2040) is required.', code: 'INVALID_YEAR', endpoint: ENDPOINT },
          400
        );
      }

      const defaultRegion = auth.household.defaultCurrency === 'USD' ? 'us' : 'ca';
      const region: 'ca' | 'us' | 'both' =
        rawRegion === 'ca' || rawRegion === 'us' || rawRegion === 'both'
          ? rawRegion
          : defaultRegion;

      const recalls: UnifiedSafetyRecall[] = [];
      const warnings: string[] = [];
      let succeededCount = 0;

      const tasks: Array<Promise<void>> = [];

      if (region === 'ca' || region === 'both') {
        tasks.push(
          fetchTransportCanadaRecalls(make, model, year)
            .then((tcList) => {
              recalls.push(...tcList);
              succeededCount += 1;
            })
            .catch(() => {
              warnings.push('Transport Canada recall registry could not be reached right now.');
            })
        );
      }

      if (region === 'us' || region === 'both') {
        tasks.push(
          fetchNhtsaRecalls(make, model, year)
            .then((usList) => {
              recalls.push(...usList);
              succeededCount += 1;
            })
            .catch(() => {
              warnings.push('NHTSA (US) recall registry could not be reached right now.');
            })
        );
      }

      await Promise.all(tasks);

      if (succeededCount === 0) {
        return jsonResponse(
          {
            error:
              warnings.join(' ') ||
              'Unable to reach government recall registries right now. Check your connection and try again.',
            code: 'UPSTREAM_UNAVAILABLE',
            warnings,
            endpoint: ENDPOINT,
          },
          502
        );
      }

      recalls.sort((a, b) => b.recallDate.localeCompare(a.recallDate));

      return jsonResponse(
        {
          mode: 'recalls',
          region,
          query: { make, model, year },
          count: recalls.length,
          recalls,
          warnings,
        },
        200
      );
    }

    return jsonResponse(
      {
        error: 'Provide either ?vin=... or ?make=...&model=...&year=... query parameters.',
        code: 'MISSING_PARAMS',
        endpoint: ENDPOINT,
      },
      400
    );
  }
);
