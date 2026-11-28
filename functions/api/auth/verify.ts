import { jsonResponse, requireHouseholdAuth } from '../_auth';
import type { PagesContext } from '../_types';

export async function onRequestGet(context: PagesContext): Promise<Response> {
  const auth = await requireHouseholdAuth(context.request, context.env);
  if ('response' in auth) return auth.response;

  return jsonResponse({
    householdId: auth.household.householdId,
    householdName: auth.household.householdName,
  });
}
