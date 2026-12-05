import {
  authRateLimiter,
  createSessionCookieHeader,
  getClientIp,
  jsonResponse,
  requireHouseholdAuth,
  verifyPinAndAutoUpgrade,
} from '../_auth';
import type { PagesContext } from '../_types';

export async function onRequestPost(context: PagesContext): Promise<Response> {
  const clientIp = getClientIp(context.request);
  const rateCheck = authRateLimiter.check(clientIp);
  if (rateCheck.blocked) {
    return jsonResponse(
      {
        error: `Too many invalid PIN attempts. Please wait ${rateCheck.retryAfterSec} seconds and try again.`,
        retryAfter: rateCheck.retryAfterSec,
      },
      429,
      { 'Retry-After': String(rateCheck.retryAfterSec) }
    );
  }

  let rawPin = context.request.headers.get('X-Household-Pin')?.trim() || '';
  if (!rawPin) {
    try {
      const body = (await context.request.json()) as { pin?: unknown };
      if (typeof body?.pin === 'string') {
        rawPin = body.pin.trim();
      }
    } catch {
      // ignore empty/non-JSON body
    }
  }

  if (!rawPin) {
    return jsonResponse({ error: 'Household PIN is required.' }, 400);
  }

  const household = await verifyPinAndAutoUpgrade(rawPin, context.env);
  if (!household) {
    const failure = authRateLimiter.recordFailure(clientIp);
    if (failure.blocked) {
      return jsonResponse(
        {
          error: `Too many invalid PIN attempts. Please wait ${failure.retryAfterSec} seconds and try again.`,
          retryAfter: failure.retryAfterSec,
        },
        429,
        { 'Retry-After': String(failure.retryAfterSec) }
      );
    }
    return jsonResponse({ error: 'Invalid household PIN.' }, 401);
  }

  authRateLimiter.recordSuccess(clientIp);
  const setCookie = await createSessionCookieHeader(
    household.householdId,
    context.env,
    context.request
  );

  return jsonResponse(
    {
      householdId: household.householdId,
      householdName: household.householdName,
      defaultCurrency: household.defaultCurrency,
      distanceUnit: household.distanceUnit,
      volumeUnit: household.volumeUnit,
      sessionActive: true,
    },
    200,
    { 'Set-Cookie': setCookie }
  );
}

export async function onRequestGet(context: PagesContext): Promise<Response> {
  const clientIp = getClientIp(context.request);
  const hasPinHeader = Boolean(context.request.headers.get('X-Household-Pin')?.trim());
  if (hasPinHeader) {
    const rateCheck = authRateLimiter.check(clientIp);
    if (rateCheck.blocked) {
      return jsonResponse(
        {
          error: `Too many invalid PIN attempts. Please wait ${rateCheck.retryAfterSec} seconds and try again.`,
          retryAfter: rateCheck.retryAfterSec,
        },
        429,
        { 'Retry-After': String(rateCheck.retryAfterSec) }
      );
    }
  }

  const auth = await requireHouseholdAuth(context.request, context.env);
  if ('response' in auth) {
    if (hasPinHeader) {
      const failure = authRateLimiter.recordFailure(clientIp);
      if (failure.blocked) {
        return jsonResponse(
          {
            error: `Too many invalid PIN attempts. Please wait ${failure.retryAfterSec} seconds and try again.`,
            retryAfter: failure.retryAfterSec,
          },
          429,
          { 'Retry-After': String(failure.retryAfterSec) }
        );
      }
    }
    return auth.response;
  }

  if (hasPinHeader) {
    authRateLimiter.recordSuccess(clientIp);
  }

  const extraHeaders: Record<string, string> = {};
  if (auth.authMethod === 'pin') {
    // Seamlessly issue a signed HttpOnly session cookie when legacy clients verify with a header
    extraHeaders['Set-Cookie'] = await createSessionCookieHeader(
      auth.household.householdId,
      context.env,
      context.request
    );
  }

  return jsonResponse(
    {
      householdId: auth.household.householdId,
      householdName: auth.household.householdName,
      defaultCurrency: auth.household.defaultCurrency,
      distanceUnit: auth.household.distanceUnit,
      volumeUnit: auth.household.volumeUnit,
      sessionActive: true,
    },
    200,
    extraHeaders
  );
}

export async function onRequestPatch(context: PagesContext): Promise<Response> {
  const auth = await requireHouseholdAuth(context.request, context.env);
  if ('response' in auth) return auth.response;

  let body: {
    defaultCurrency?: unknown;
    distanceUnit?: unknown;
    volumeUnit?: unknown;
  };
  try {
    body = (await context.request.json()) as {
      defaultCurrency?: unknown;
      distanceUnit?: unknown;
      volumeUnit?: unknown;
    };
  } catch {
    return jsonResponse({ error: 'Invalid JSON body.' }, 400);
  }

  const defaultCurrency =
    body.defaultCurrency === 'USD'
      ? 'USD'
      : body.defaultCurrency === 'CAD'
      ? 'CAD'
      : auth.household.defaultCurrency;
  const distanceUnit =
    body.distanceUnit === 'mi'
      ? 'mi'
      : body.distanceUnit === 'km'
      ? 'km'
      : auth.household.distanceUnit;
  const volumeUnit =
    body.volumeUnit === 'gal'
      ? 'gal'
      : body.volumeUnit === 'L'
      ? 'L'
      : auth.household.volumeUnit;
  const now = new Date().toISOString();

  await context.env.DB.prepare(
    'UPDATE households SET defaultCurrency = ?, distanceUnit = ?, volumeUnit = ?, updatedAt = ? WHERE id = ?'
  )
    .bind(
      defaultCurrency ?? 'CAD',
      distanceUnit ?? 'km',
      volumeUnit ?? 'L',
      now,
      auth.household.householdId
    )
    .run();

  return jsonResponse({
    householdId: auth.household.householdId,
    householdName: auth.household.householdName,
    defaultCurrency,
    distanceUnit,
    volumeUnit,
    updatedAt: now,
  });
}
