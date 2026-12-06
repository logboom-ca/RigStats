import {
  authRateLimiter,
  bindValues,
  createSessionCookieHeader,
  getClientIp,
  jsonResponse,
  parseJsonBody,
  requireDbBinding,
  requireHouseholdAuth,
  verifyPinAndAutoUpgrade,
  withApiErrorHandling,
} from '../_auth';
import type { PagesContext } from '../_types';

const ENDPOINT = '/api/auth/verify';

export const onRequestPost = withApiErrorHandling(
  ENDPOINT,
  async (context: PagesContext): Promise<Response> => {
    const dbCheck = requireDbBinding(context.env, ENDPOINT);
    if ('response' in dbCheck) return dbCheck.response;

    const clientIp = getClientIp(context.request);
    const rateCheck = authRateLimiter.check(clientIp);
    if (rateCheck.blocked) {
      return jsonResponse(
        {
          error: `Too many invalid PIN attempts. Please wait ${rateCheck.retryAfterSec} seconds and try again.`,
          code: 'RATE_LIMITED',
          retryAfter: rateCheck.retryAfterSec,
          endpoint: ENDPOINT,
        },
        429,
        { 'Retry-After': String(rateCheck.retryAfterSec) }
      );
    }

    let rawPin = context.request.headers.get('X-Household-Pin')?.trim() || '';
    let driverName = context.request.headers.get('X-Driver-Name')?.trim().slice(0, 80) || '';
    const hasJsonContentType =
      context.request.headers.get('Content-Type')?.toLowerCase().includes('application/json') ||
      !rawPin;
    if (hasJsonContentType) {
      const parsed = await parseJsonBody<{ pin?: unknown; driverName?: unknown }>(
        context.request,
        ENDPOINT
      );
      if ('data' in parsed) {
        if (!rawPin && typeof parsed.data.pin === 'string') {
          rawPin = parsed.data.pin.trim();
        }
        if (typeof parsed.data.driverName === 'string' && parsed.data.driverName.trim()) {
          driverName = parsed.data.driverName.trim().slice(0, 80);
        }
      } else if (!rawPin && 'response' in parsed) {
        return parsed.response;
      }
    }

    if (!rawPin) {
      return jsonResponse(
        { error: 'Household PIN is required.', code: 'MISSING_PIN', endpoint: ENDPOINT },
        400
      );
    }

    const household = await verifyPinAndAutoUpgrade(rawPin, context.env, driverName || undefined);
    if (!household) {
      const failure = authRateLimiter.recordFailure(clientIp);
      if (failure.blocked) {
        return jsonResponse(
          {
            error: `Too many invalid PIN attempts. Please wait ${failure.retryAfterSec} seconds and try again.`,
            code: 'RATE_LIMITED',
            retryAfter: failure.retryAfterSec,
            endpoint: ENDPOINT,
          },
          429,
          { 'Retry-After': String(failure.retryAfterSec) }
        );
      }
      return jsonResponse(
        { error: 'Invalid household PIN.', code: 'INVALID_PIN', endpoint: ENDPOINT },
        401
      );
    }

    authRateLimiter.recordSuccess(clientIp);
    const setCookie = await createSessionCookieHeader(
      household.householdId,
      context.env,
      context.request,
      household.driverName
    );

    return jsonResponse(
      {
        householdId: household.householdId,
        householdName: household.householdName,
        ...(household.driverName ? { driverName: household.driverName } : {}),
        defaultCurrency: household.defaultCurrency,
        distanceUnit: household.distanceUnit,
        volumeUnit: household.volumeUnit,
        sessionActive: true,
      },
      200,
      { 'Set-Cookie': setCookie }
    );
  }
);

export const onRequestGet = withApiErrorHandling(
  ENDPOINT,
  async (context: PagesContext): Promise<Response> => {
    const dbCheck = requireDbBinding(context.env, ENDPOINT);
    if ('response' in dbCheck) return dbCheck.response;

    const clientIp = getClientIp(context.request);
    const hasPinHeader = Boolean(context.request.headers.get('X-Household-Pin')?.trim());
    if (hasPinHeader) {
      const rateCheck = authRateLimiter.check(clientIp);
      if (rateCheck.blocked) {
        return jsonResponse(
          {
            error: `Too many invalid PIN attempts. Please wait ${rateCheck.retryAfterSec} seconds and try again.`,
            code: 'RATE_LIMITED',
            retryAfter: rateCheck.retryAfterSec,
            endpoint: ENDPOINT,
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
              code: 'RATE_LIMITED',
              retryAfter: failure.retryAfterSec,
              endpoint: ENDPOINT,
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
        context.request,
        auth.household.driverName
      );
    }

    return jsonResponse(
      {
        householdId: auth.household.householdId,
        householdName: auth.household.householdName,
        ...(auth.household.driverName ? { driverName: auth.household.driverName } : {}),
        defaultCurrency: auth.household.defaultCurrency,
        distanceUnit: auth.household.distanceUnit,
        volumeUnit: auth.household.volumeUnit,
        sessionActive: true,
      },
      200,
      extraHeaders
    );
  }
);

export const onRequestPatch = withApiErrorHandling(
  ENDPOINT,
  async (context: PagesContext): Promise<Response> => {
    const auth = await requireHouseholdAuth(context.request, context.env);
    if ('response' in auth) return auth.response;

    const dbCheck = requireDbBinding(context.env, ENDPOINT);
    if ('response' in dbCheck) return dbCheck.response;
    const db = dbCheck.db;

    const parsed = await parseJsonBody<{
      defaultCurrency?: unknown;
      distanceUnit?: unknown;
      volumeUnit?: unknown;
      driverName?: unknown;
    }>(context.request, ENDPOINT);
    if ('response' in parsed) return parsed.response;
    const body = parsed.data;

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
    const nextDriverName =
      typeof body.driverName === 'string' && body.driverName.trim()
        ? body.driverName.trim().slice(0, 80)
        : auth.household.driverName;
    const now = new Date().toISOString();

    await bindValues(
      db.prepare(
        'UPDATE households SET default_currency = ?, distance_unit = ?, volume_unit = ?, updated_at = ? WHERE id = ?'
      ),
      defaultCurrency ?? 'CAD',
      distanceUnit ?? 'km',
      volumeUnit ?? 'L',
      now,
      auth.household.householdId
    ).run();

    const extraHeaders: Record<string, string> = {};
    if (typeof body.driverName === 'string' && body.driverName.trim()) {
      extraHeaders['Set-Cookie'] = await createSessionCookieHeader(
        auth.household.householdId,
        context.env,
        context.request,
        nextDriverName
      );
    }

    return jsonResponse(
      {
        householdId: auth.household.householdId,
        householdName: auth.household.householdName,
        ...(nextDriverName ? { driverName: nextDriverName } : {}),
        defaultCurrency,
        distanceUnit,
        volumeUnit,
        updatedAt: now,
      },
      200,
      extraHeaders
    );
  }
);
