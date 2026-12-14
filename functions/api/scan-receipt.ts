import {
  jsonResponse,
  MAX_SCAN_BYTES,
  requireHouseholdAuth,
  validateUploadFile,
  withApiErrorHandling,
} from './_auth';
import {
  GEMINI_SCAN_TIMEOUT_MS,
  normalizeAndValidateScannedReceipt,
  RECEIPT_EXTRACTION_PROMPT,
  RECEIPT_REST_RESPONSE_SCHEMA,
  resolveGeminiReceiptModel,
} from './_receiptScan';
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

    const modelId = resolveGeminiReceiptModel(context.env?.GEMINI_MODEL);
    const geminiEndpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
      modelId
    )}:generateContent`;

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
              text: RECEIPT_EXTRACTION_PROMPT,
            },
          ],
        },
      ],
      generationConfig: {
        responseMimeType: 'application/json',
        responseSchema: RECEIPT_REST_RESPONSE_SCHEMA,
      },
    };

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), GEMINI_SCAN_TIMEOUT_MS);
    let upstream: Response;
    try {
      upstream = await fetch(geminiEndpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-goog-api-key': apiKey,
        },
        signal: controller.signal,
        body: JSON.stringify(geminiPayload),
      });
    } catch (err) {
      const timedOut =
        controller.signal.aborted || (err instanceof Error && err.name === 'AbortError');
      if (timedOut) {
        return jsonResponse(
          {
            error: 'Gemini receipt scan timed out after 20 seconds. Please try again.',
            code: 'UPSTREAM_TIMEOUT',
            endpoint: ENDPOINT,
          },
          504
        );
      }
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
    } finally {
      clearTimeout(timeoutId);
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
      const parsed = JSON.parse(rawText);
      const extracted = normalizeAndValidateScannedReceipt(parsed);
      return jsonResponse({ extracted });
    } catch {
      return jsonResponse(
        { error: 'Could not parse structured JSON from receipt scan.', code: 'PARSE_ERROR', endpoint: ENDPOINT },
        502
      );
    }
  }
);
