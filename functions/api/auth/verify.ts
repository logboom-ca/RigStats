import { jsonResponse, requireHouseholdAuth } from '../_auth';
import type { PagesContext } from '../_types';

export async function onRequestGet(context: PagesContext): Promise<Response> {
  const auth = await requireHouseholdAuth(context.request, context.env);
  if ('response' in auth) return auth.response;

  return jsonResponse({
    householdId: auth.household.householdId,
    householdName: auth.household.householdName,
    defaultCurrency: auth.household.defaultCurrency,
    distanceUnit: auth.household.distanceUnit,
    volumeUnit: auth.household.volumeUnit,
  });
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
    .bind(defaultCurrency, distanceUnit, volumeUnit, now, auth.household.householdId)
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
