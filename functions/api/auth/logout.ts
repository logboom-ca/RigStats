import { clearSessionCookieHeader, jsonResponse } from '../_auth';
import type { PagesContext } from '../_types';

export async function onRequestPost(context: PagesContext): Promise<Response> {
  return jsonResponse(
    { ok: true },
    200,
    { 'Set-Cookie': clearSessionCookieHeader(context.request) }
  );
}
