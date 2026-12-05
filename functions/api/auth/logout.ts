import { clearSessionCookieHeader, jsonResponse, withApiErrorHandling } from '../_auth';
import type { PagesContext } from '../_types';

export const onRequestPost = withApiErrorHandling(
  '/api/auth/logout',
  async (context: PagesContext): Promise<Response> => {
    return jsonResponse(
      { ok: true },
      200,
      { 'Set-Cookie': clearSessionCookieHeader(context.request) }
    );
  }
);
