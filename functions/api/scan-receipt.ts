import {
  jsonResponse,
  MAX_SCAN_BYTES,
  requireHouseholdAuth,
  validateUploadFile,
  withApiErrorHandling,
} from './_auth';
import type { PagesContext } from './_types';

const ENDPOINT = '/api/scan-receipt';
const MULTIPART_OVERHEAD_BYTES = 256 * 1024; // 256 KB allowance for multipart headers

function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  const chunkSize = 0x8000;
  const chunks: string[] = [];
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, i + chunkSize);
    chunks.push(String.fromCharCode(...slice));
  }
  return btoa(chunks.join(''));
}

const EXTRACTION_PROMPT = `You are a vehicle expense receipt and dealership invoice parser for RigStats.
Analyze the attached receipt photo or PDF document (fuel receipt, mechanic/dealership service invoice, tire shop bill, insurance renewal, registration, parking/toll receipt, or parts bill) and extract structured JSON fields.

Rules:
- date: Transaction date in YYYY-MM-DD format if visible, else null.
- type: One of "fuel", "maintenance", "insurance", or "operating".
- subCategory: For maintenance use one of ["Oil Change","Tires","Brakes","Scheduled Service","Consumables","Repairs","Parts/DIY","Inspection","Other"] (use "Consumables" for wiper blades, washer fluid, bulbs, air/cabin filters, key fob batteries, or DEF). For insurance use "Insurance". For operating use one of ["Registration/Licensing","Parking/Tolls","Car Wash","Accessories/Upgrades","Other"] (use "Accessories/Upgrades" for floor mats, truck canopies, running boards, tonneau covers, roof racks, mud flaps, hitches, or dash cams). For fuel set null.
- odometer: Integer odometer reading in km if printed on the receipt/work order (if printed in miles, note that in notes), else null.
- totalCost: Final total amount paid as a decimal number (including taxes), else null.
- currency: "CAD" or "USD" if detectable from address/taxes (GST/PST/HST -> CAD), else "CAD".
- litres: Fuel volume in litres as a decimal number (if gallons, convert to litres using 3.78541 and note in notes), else null.
- pricePerLitre: Fuel price per litre in dollars (e.g. 1.659, converting cents/L like 165.9 to 1.659), else null.
- fuelGrade: One of "Regular", "Mid", "Premium", "Diesel" if fuel receipt, else null.
- vendor: Store, gas station, dealership, or insurer name (concise, max 100 chars), else "".
- brand: Fuel chain or brand name if applicable (e.g. Chevron, Shell, Costco, Toyota), else null.
- notes: Concise plain-text summary (max 450 chars). For multi-line mechanic or dealership PDFs, summarize the major services/parts performed (e.g. "0W-20 synthetic oil change, tire rotation, cabin air filter, multi-point inspection").
- nextDueOdometer: For maintenance receipts only, integer next service due odometer in km if printed on the invoice/sticker, else null.
- nextDueDate: For maintenance receipts only, next service due date in YYYY-MM-DD format if printed, else null.
- warrantyExpires: For maintenance receipts only, parts/labor warranty expiration date in YYYY-MM-DD format if explicitly stated (or calculable from warranty period + invoice date), else null.

Return valid JSON only matching the requested schema. Do not invent values not present on the document.`;

export const onRequestPost = withApiErrorHandling(
  ENDPOINT,
  async (context: PagesContext): Promise<Response> => {
    const auth = await requireHouseholdAuth(context.request, context.env);
    if ('response' in auth) return auth.response;

    const apiKey = typeof context.env?.GEMINI_API_KEY === 'string' ? context.env.GEMINI_API_KEY.trim() : '';
    if (!apiKey) {
      return jsonResponse(
        {
          error: 'Receipt scanning is not configured on this server (missing GEMINI_API_KEY).',
          code: 'MISSING_API_KEY',
          hint: 'Set GEMINI_API_KEY in Cloudflare Pages Environment Variables.',
          endpoint: ENDPOINT,
        },
        503
      );
    }

    // Pre-buffer Content-Length guard before reading multipart body into memory
    const contentLengthHeader = context.request.headers.get('Content-Length');
    if (contentLengthHeader) {
      const contentLength = Number(contentLengthHeader);
      if (
        Number.isFinite(contentLength) &&
        contentLength > MAX_SCAN_BYTES + MULTIPART_OVERHEAD_BYTES
      ) {
        return jsonResponse(
          {
            error: 'Receipt file exceeds the 8 MB maximum limit for AI scanning.',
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
    if (!file || !(file instanceof File)) {
      return jsonResponse(
        { error: 'No receipt file uploaded.', code: 'MISSING_FILE', endpoint: ENDPOINT },
        400
      );
    }

    if (file.size === 0) {
      return jsonResponse(
        { error: 'Receipt file cannot be empty.', code: 'EMPTY_FILE', endpoint: ENDPOINT },
        400
      );
    }
    if (file.size > MAX_SCAN_BYTES) {
      return jsonResponse(
        {
          error: 'Receipt file exceeds the 8 MB maximum limit for AI scanning.',
          code: 'FILE_TOO_LARGE',
          endpoint: ENDPOINT,
        },
        413
      );
    }

    // Validate both Content-Type and magic-byte signature before buffering full payload
    const headerSlice = await file.slice(0, 16).arrayBuffer();
    const validation = validateUploadFile(file.type, new Uint8Array(headerSlice), {
      allowVideo: false,
    });
    if (!validation.valid) {
      return jsonResponse(
        { error: validation.error, code: 'UNSUPPORTED_MEDIA_TYPE', endpoint: ENDPOINT },
        415
      );
    }

    const base64Data = arrayBufferToBase64(await file.arrayBuffer());

    const geminiEndpoint =
      'https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent';

    const geminiPayload = {
      contents: [
        {
          parts: [
            {
              inline_data: {
                mime_type: validation.normalizedMime,
                data: base64Data,
              },
            },
            {
              text: EXTRACTION_PROMPT,
            },
          ],
        },
      ],
      generationConfig: {
        responseMimeType: 'application/json',
        responseSchema: {
          type: 'OBJECT',
          properties: {
            date: { type: 'STRING', nullable: true },
            type: {
              type: 'STRING',
              enum: ['fuel', 'maintenance', 'insurance', 'operating'],
            },
            subCategory: { type: 'STRING', nullable: true },
            odometer: { type: 'NUMBER', nullable: true },
            totalCost: { type: 'NUMBER', nullable: true },
            currency: { type: 'STRING', enum: ['CAD', 'USD'], nullable: true },
            litres: { type: 'NUMBER', nullable: true },
            pricePerLitre: { type: 'NUMBER', nullable: true },
            fuelGrade: {
              type: 'STRING',
              enum: ['Regular', 'Mid', 'Premium', 'Diesel'],
              nullable: true,
            },
            vendor: { type: 'STRING', nullable: true },
            brand: { type: 'STRING', nullable: true },
            notes: { type: 'STRING', nullable: true },
            nextDueOdometer: { type: 'NUMBER', nullable: true },
            nextDueDate: { type: 'STRING', nullable: true },
            warrantyExpires: { type: 'STRING', nullable: true },
          },
          required: ['type'],
        },
      },
    };

    let upstream: Response;
    try {
      upstream = await fetch(geminiEndpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-goog-api-key': apiKey,
          'User-Agent': 'aistudio-build',
        },
        body: JSON.stringify(geminiPayload),
      });
    } catch (err) {
      return jsonResponse(
        {
          error:
            err instanceof Error
              ? `Failed to reach Gemini API: ${err.message}`
              : 'Failed to reach Gemini API.',
          code: 'UPSTREAM_UNREACHABLE',
          endpoint: ENDPOINT,
        },
        502
      );
    }

    if (!upstream.ok) {
      const errText = await upstream.text().catch(() => '');
      return jsonResponse(
        {
          error: `Gemini receipt scan failed (${upstream.status}): ${errText.slice(0, 240)}`,
          code: 'UPSTREAM_ERROR',
          endpoint: ENDPOINT,
        },
        upstream.status >= 400 && upstream.status < 600 ? upstream.status : 502
      );
    }

    let payload: {
      candidates?: Array<{
        content?: { parts?: Array<{ text?: string }> };
      }>;
    };
    try {
      payload = (await upstream.json()) as {
        candidates?: Array<{
          content?: { parts?: Array<{ text?: string }> };
        }>;
      };
    } catch {
      return jsonResponse(
        { error: 'Gemini returned an invalid JSON envelope.', code: 'UPSTREAM_PARSE_ERROR', endpoint: ENDPOINT },
        502
      );
    }

    const rawText = payload.candidates?.[0]?.content?.parts?.[0]?.text?.trim();
    if (!rawText) {
      return jsonResponse(
        { error: 'Gemini returned an empty extraction response.', code: 'EMPTY_EXTRACTION', endpoint: ENDPOINT },
        502
      );
    }

    try {
      const extracted = JSON.parse(rawText);
      return jsonResponse({ extracted });
    } catch {
      return jsonResponse(
        { error: 'Could not parse structured JSON from receipt scan.', code: 'PARSE_ERROR', endpoint: ENDPOINT },
        502
      );
    }
  }
);
