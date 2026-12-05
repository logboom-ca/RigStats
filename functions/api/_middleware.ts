import { classifyApiError, getRequestPathname, jsonResponse } from './_errors';
import type { PagesContext } from './_types';

/**
 * Global Cloudflare Pages Functions middleware for all `/api/*` endpoints.
 * Guarantees that no unhandled exception can escape the Worker runtime and trigger
 * Cloudflare Error 1101 HTML pages.
 */
export async function onRequest(context: PagesContext): Promise<Response> {
  const endpoint = getRequestPathname(context.request, '/api');
  try {
    if (typeof context.next !== 'function') {
      return jsonResponse(
        {
          error: `API route handler missing for ${endpoint}.`,
          code: 'ROUTE_NOT_FOUND',
          endpoint,
        },
        404
      );
    }
    return await context.next();
  } catch (err) {
    return classifyApiError(err, endpoint);
  }
}
