import { describe, expect, it, vi } from 'vitest';
import type { D1Database, D1PreparedStatement, Env, PagesContext } from './_types';
import {
  bindValues,
  classifyApiError,
  D1_MIGRATION_HINT,
  normalizeBindValue,
} from './_errors';
import { onRequest as apiMiddleware } from './_middleware';
import {
  onRequestDelete as checklistsDelete,
  onRequestGet as checklistsGet,
  onRequestPost as checklistsPost,
} from './checklists';
import { onRequestPost as vehiclesPost } from './vehicles';
import {
  onRequestGet as expensesGet,
  onRequestPost as expensesPost,
} from './expenses';
import { onRequestGet as receiptsGet } from './receipts';
import { onRequestPost as scanReceiptPost } from './scan-receipt';
import {
  onRequestGet as authVerifyGet,
  onRequestPost as authVerifyPost,
} from './auth/verify';
import { sha256Hex } from './_security';

interface MockD1Config {
  pinHash?: string;
  householdId?: string;
  householdName?: string;
  vehicleIds?: string[];
  templates?: Record<string, unknown>[];
  runs?: Record<string, unknown>[];
  throwOnQuery?: (sql: string) => Error | null;
  boundCalls?: { sql: string; args: unknown[] }[];
}

function createMockD1(config: MockD1Config = {}): D1Database {
  const householdId = config.householdId ?? 'hh-test-1';
  const householdName = config.householdName ?? 'Test Garage';
  const vehicleIds = new Set(config.vehicleIds ?? ['veh-1']);
  const templates = [...(config.templates ?? [])];
  const runs = [...(config.runs ?? [])];
  const expenses: Record<string, unknown>[] = [];
  const fuelEntries = new Map<string, Record<string, unknown>>();
  const boundCalls = config.boundCalls ?? [];

  const createStatement = (sql: string, boundArgs: unknown[] = []): D1PreparedStatement => {
    const checkThrow = () => {
      if (config.throwOnQuery) {
        const err = config.throwOnQuery(sql);
        if (err) throw err;
      }
      // Enforce SQLite/D1 strict bind typing in tests
      for (const arg of boundArgs) {
        if (arg === undefined) {
          throw new Error("D1_TYPE_ERROR: Type 'undefined' not supported for value 'undefined'");
        }
        if (typeof arg === 'boolean') {
          throw new Error("D1_TYPE_ERROR: Type 'boolean' not supported");
        }
        if (typeof arg === 'number' && !Number.isFinite(arg)) {
          throw new Error("D1_TYPE_ERROR: Non-finite number not supported");
        }
      }
    };

    const stmt: D1PreparedStatement = {
      bind: (...values: unknown[]) => {
        boundCalls.push({ sql, args: values });
        return createStatement(sql, values);
      },
      first: async <T = Record<string, unknown>>() => {
        checkThrow();
        if (sql.includes('FROM households WHERE pin_hash = ?')) {
          if (config.pinHash && boundArgs[0] === config.pinHash) {
            return {
              id: householdId,
              name: householdName,
              pin_hash: config.pinHash,
              default_currency: 'CAD',
              distance_unit: 'km',
              volume_unit: 'L',
            } as T;
          }
          return null;
        }
        if (sql.includes('FROM households WHERE id = ?')) {
          if (boundArgs[0] === householdId) {
            return {
              id: householdId,
              name: householdName,
              pin_hash: config.pinHash ?? '',
              default_currency: 'CAD',
              distance_unit: 'km',
              volume_unit: 'L',
            } as T;
          }
          return null;
        }
        if (sql.includes('FROM checklist_templates WHERE id = ?')) {
          const found = templates.find((t) => t.id === boundArgs[0]);
          return (found ?? null) as T | null;
        }
        if (sql.includes('FROM checklist_runs WHERE id = ?')) {
          const found = runs.find((r) => r.id === boundArgs[0]);
          return (found ?? null) as T | null;
        }
        if (sql.includes('FROM expenses WHERE id = ?')) {
          const found = expenses.find((e) => e.id === boundArgs[0]);
          return (found ?? null) as T | null;
        }
        return null;
      },
      all: async <T = Record<string, unknown>>() => {
        checkThrow();
        if (sql.includes('FROM households')) {
          if (config.pinHash) {
            return {
              results: [
                {
                  id: householdId,
                  name: householdName,
                  pin_hash: config.pinHash,
                  default_currency: 'CAD',
                  distance_unit: 'km',
                  volume_unit: 'L',
                },
              ] as T[],
              success: true,
            };
          }
          return { results: [], success: true };
        }
        if (sql.includes('SELECT id FROM vehicles WHERE household_id = ?')) {
          return {
            results: Array.from(vehicleIds).map((id) => ({ id })) as T[],
            success: true,
          };
        }
        if (sql.includes('SELECT id FROM checklist_templates WHERE household_id = ?')) {
          return {
            results: templates
              .filter((t) => t.household_id === householdId)
              .map((t) => ({ id: t.id })) as T[],
            success: true,
          };
        }
        if (sql.includes('FROM checklist_templates')) {
          return {
            results: templates.filter((t) => t.household_id === householdId) as T[],
            success: true,
          };
        }
        if (sql.includes('FROM checklist_runs')) {
          return {
            results: runs.filter((r) => r.household_id === householdId) as T[],
            success: true,
          };
        }
        if (sql.includes('FROM expenses')) {
          const joined = expenses
            .filter((e) => e.household_id === householdId)
            .map((e) => {
              const fe = fuelEntries.get(String(e.id));
              return fe ? { ...e, ...fe } : e;
            });
          return {
            results: joined as T[],
            success: true,
          };
        }
        return { results: [], success: true };
      },
      run: async () => {
        checkThrow();
        if (sql.includes('INSERT INTO checklist_templates')) {
          const rec: Record<string, unknown> = {
            id: boundArgs[0],
            household_id: boundArgs[1],
            vehicle_id: boundArgs[2],
            title: boundArgs[3],
            category: boundArgs[4],
            asset_scope: boundArgs[5],
            interval_months: boundArgs[6],
            interval_km: boundArgs[7],
            due_month: boundArgs[8],
            items_json: boundArgs[9],
            is_preset: boundArgs[10],
            version: boundArgs[11],
            deleted_at: null,
            created_at: boundArgs[12],
            updated_at: boundArgs[13],
          };
          const idx = templates.findIndex((t) => t.id === rec.id);
          if (idx >= 0) templates[idx] = rec;
          else templates.push(rec);
        } else if (sql.includes('INSERT INTO checklist_runs')) {
          const rec: Record<string, unknown> = {
            id: boundArgs[0],
            household_id: boundArgs[1],
            template_id: boundArgs[2],
            vehicle_id: boundArgs[3],
            title: boundArgs[4],
            status: boundArgs[5],
            started_date: boundArgs[6],
            completed_date: boundArgs[7],
            odometer: boundArgs[8],
            results_json: boundArgs[9],
            notes: boundArgs[10],
            submitted_by: boundArgs[11],
            version: boundArgs[12],
            deleted_at: null,
            created_at: boundArgs[13],
            updated_at: boundArgs[14],
          };
          const idx = runs.findIndex((r) => r.id === rec.id);
          if (idx >= 0) runs[idx] = rec;
          else runs.push(rec);
        } else if (sql.includes('UPDATE checklist_templates SET deleted_at = ?')) {
          const [deletedAt, updatedAt, id, hhId] = boundArgs;
          for (const t of templates) {
            if (t.id === id && t.household_id === hhId) {
              t.deleted_at = deletedAt;
              t.updated_at = updatedAt;
              t.version = Number(t.version || 1) + 1;
            }
          }
        } else if (sql.includes('UPDATE checklist_runs SET deleted_at = ?')) {
          const [deletedAt, updatedAt, id, hhId] = boundArgs;
          for (const r of runs) {
            if ((r.id === id || r.template_id === id) && r.household_id === hhId && !r.deleted_at) {
              r.deleted_at = deletedAt;
              r.updated_at = updatedAt;
              r.version = Number(r.version || 1) + 1;
            }
          }
        } else if (sql.includes('INSERT INTO expenses')) {
          const rec: Record<string, unknown> = {
            id: boundArgs[0],
            household_id: boundArgs[1],
            vehicle_id: boundArgs[2],
            trip_id: boundArgs[3],
            date: boundArgs[4],
            time: boundArgs[5],
            type: boundArgs[6],
            sub_category: boundArgs[7],
            odometer: boundArgs[8],
            is_odometer_estimated: boundArgs[9],
            is_draft: boundArgs[10],
            total_cost: boundArgs[11],
            currency: boundArgs[12],
            original_total_cost: boundArgs[13],
            exchange_rate_to_cad: boundArgs[14],
            vendor: boundArgs[15],
            brand: boundArgs[16],
            latitude: boundArgs[17],
            longitude: boundArgs[18],
            coverage_months: boundArgs[19],
            next_due_odometer: boundArgs[20],
            next_due_date: boundArgs[21],
            warranty_expires: boundArgs[22],
            maintenance_plan_ids_json: boundArgs[23],
            line_items_json: boundArgs[24],
            notes: boundArgs[25],
            submitted_by: boundArgs[26],
            version: boundArgs[27],
            deleted_at: null,
            created_at: boundArgs[28],
            updated_at: boundArgs[29],
          };
          const idx = expenses.findIndex((e) => e.id === rec.id);
          if (idx >= 0) expenses[idx] = rec;
          else expenses.push(rec);
        } else if (sql.includes('INSERT INTO fuel_entries')) {
          fuelEntries.set(String(boundArgs[0]), {
            fe_trailer_id: boundArgs[1],
            fe_litres: boundArgs[2],
            fe_price_per_litre: boundArgs[3],
            fe_pump_discount_per_litre: boundArgs[4],
            fe_original_volume: boundArgs[5],
            fe_original_volume_unit: boundArgs[6],
            fe_fuel_grade: boundArgs[7],
            fe_is_full_tank: boundArgs[8],
            fe_missed_fill_up: boundArgs[9],
            fe_towing: boundArgs[10],
            fe_is_off_road: boundArgs[11],
          });
        } else if (sql.includes('DELETE FROM fuel_entries')) {
          fuelEntries.delete(String(boundArgs[0]));
        }
        return { success: true };
      },
    };
    return stmt;
  };

  return {
    prepare: (sql: string) => createStatement(sql),
    batch: async <T = unknown>(statements: D1PreparedStatement[]): Promise<T[]> => {
      const results = [];
      for (const s of statements) {
        results.push(await s.run());
      }
      return results as T[];
    },
  };
}

function makeCtx(request: Request, env: Env, next?: () => Promise<Response>): PagesContext {
  return {
    request,
    env,
    params: {},
    waitUntil: () => undefined,
    next,
  };
}

describe('Shared API error helpers & Worker Error 1101 prevention', () => {
  it('normalizes undefined, null, booleans, and non-finite numbers for D1 bind', () => {
    expect(normalizeBindValue(undefined)).toBeNull();
    expect(normalizeBindValue(null)).toBeNull();
    expect(normalizeBindValue(true)).toBe(1);
    expect(normalizeBindValue(false)).toBe(0);
    expect(normalizeBindValue(Number.NaN)).toBeNull();
    expect(normalizeBindValue(Number.POSITIVE_INFINITY)).toBeNull();
    expect(normalizeBindValue(42.5)).toBe(42.5);
    expect(normalizeBindValue('hello')).toBe('hello');

    const bindSpy = vi.fn();
    const fakeStmt = {
      bind: (...args: unknown[]) => {
        bindSpy(args);
        return fakeStmt;
      },
      first: async () => null,
      all: async () => ({ results: [], success: true }),
      run: async () => ({ success: true }),
    } as unknown as D1PreparedStatement;

    bindValues(fakeStmt, 'id-1', undefined, true, false, Number.NaN, 100);
    expect(bindSpy).toHaveBeenCalledWith(['id-1', null, 1, 0, null, 100]);
  });

  it('classifies missing D1 tables and columns as 503 SCHEMA_OUT_OF_DATE with migration hint', async () => {
    const missingTableRes = classifyApiError(
      new Error('D1_ERROR: no such table: checklist_templates: SQLITE_ERROR'),
      '/api/checklists'
    );
    expect(missingTableRes.status).toBe(503);
    const tableBody = (await missingTableRes.json()) as Record<string, unknown>;
    expect(tableBody.code).toBe('SCHEMA_OUT_OF_DATE');
    expect(tableBody.hint).toBe(D1_MIGRATION_HINT);
    expect(tableBody.endpoint).toBe('/api/checklists');
    expect(String(tableBody.error)).toContain('checklist_templates');

    const missingColRes = classifyApiError(
      new Error('D1_ERROR: table vehicles has no column named specsJson'),
      '/api/vehicles'
    );
    expect(missingColRes.status).toBe(503);
    const colBody = (await missingColRes.json()) as Record<string, unknown>;
    expect(colBody.code).toBe('SCHEMA_OUT_OF_DATE');
    expect(String(colBody.error)).toContain('specsJson');

    const fkRes = classifyApiError(
      new Error('D1_ERROR: FOREIGN KEY constraint failed'),
      '/api/checklists'
    );
    expect(fkRes.status).toBe(400);
    expect(((await fkRes.json()) as Record<string, unknown>).code).toBe('FOREIGN_KEY_CONSTRAINT');

    const unexpectedRes = classifyApiError(new Error('secret internal stack detail'), '/api/trips');
    expect(unexpectedRes.status).toBe(500);
    const unexpectedBody = (await unexpectedRes.json()) as Record<string, unknown>;
    expect(unexpectedBody.code).toBe('INTERNAL_ERROR');
    expect(String(unexpectedBody.error)).not.toContain('secret internal stack detail');
  });

  it('global _middleware catches unhandled exceptions and returns structured JSON instead of throwing', async () => {
    const res = await apiMiddleware(
      makeCtx(
        new Request('https://rigstats.pages.dev/api/checklists', { method: 'GET' }),
        {},
        async () => {
          throw new Error('D1_ERROR: no such table: checklist_templates');
        }
      )
    );
    expect(res.status).toBe(503);
    const body = (await res.json()) as Record<string, unknown>;
    expect(body.code).toBe('SCHEMA_OUT_OF_DATE');
    expect(body.endpoint).toBe('/api/checklists');
  });
});

describe('/api/checklists Cloudflare Pages route hardening', () => {
  it('returns 503 JSON when DB binding is missing (never Error 1101)', async () => {
    const res = await checklistsGet(
      makeCtx(
        new Request('https://rigstats.pages.dev/api/checklists', {
          method: 'GET',
          headers: { 'X-Household-Pin': 'TestPin1234' },
        }),
        {}
      )
    );
    expect(res.status).toBe(503);
    const body = (await res.json()) as Record<string, unknown>;
    expect(body.code).toBe('MISSING_DB_BINDING');
    expect(body.endpoint).toBe('/api/checklists');
  });

  it('returns 503 SCHEMA_OUT_OF_DATE with migration hint when checklist_templates table is missing in D1', async () => {
    const pinHash = await sha256Hex('CheckPin2026');
    const db = createMockD1({
      pinHash,
      throwOnQuery: (sql) =>
        sql.includes('checklist_templates')
          ? new Error('D1_ERROR: no such table: checklist_templates')
          : null,
    });
    const res = await checklistsGet(
      makeCtx(
        new Request('https://rigstats.pages.dev/api/checklists', {
          method: 'GET',
          headers: { 'X-Household-Pin': 'CheckPin2026' },
        }),
        { DB: db }
      )
    );
    expect(res.status).toBe(503);
    const body = (await res.json()) as Record<string, unknown>;
    expect(body.code).toBe('SCHEMA_OUT_OF_DATE');
    expect(body.hint).toBe(D1_MIGRATION_HINT);
    expect(String(body.error)).toContain('checklist_templates');
  });

  it('supports GET, POST (with template+run batch, conflict detection, parent validation), and DELETE tombstones with safe bindings', async () => {
    const pinHash = await sha256Hex('GaragePin2026');
    const boundCalls: { sql: string; args: unknown[] }[] = [];
    const db = createMockD1({
      pinHash,
      vehicleIds: ['veh-1'],
      boundCalls,
    });

    // 1. Malformed JSON -> clean 400 JSON
    const badJsonRes = await checklistsPost(
      makeCtx(
        new Request('https://rigstats.pages.dev/api/checklists', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-Household-Pin': 'GaragePin2026',
          },
          body: '{not-valid-json',
        }),
        { DB: db }
      )
    );
    expect(badJsonRes.status).toBe(400);
    expect(((await badJsonRes.json()) as Record<string, unknown>).code).toBe('INVALID_JSON');

    // 2. POST template + run referencing template in same batch (including undefined optional fields)
    const createRes = await checklistsPost(
      makeCtx(
        new Request('https://rigstats.pages.dev/api/checklists', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-Household-Pin': 'GaragePin2026',
          },
          body: JSON.stringify({
            templates: [
              {
                id: 'tpl-spring-1',
                vehicleId: 'veh-missing-should-null',
                title: 'Spring De-Winterization',
                category: 'seasonal',
                assetScope: 'trailer',
                itemsJson: JSON.stringify([{ id: 'i1', label: 'Flush water lines' }]),
                isPreset: false,
                version: 1,
              },
            ],
            runs: [
              {
                id: 'run-spring-1',
                templateId: 'tpl-spring-1',
                vehicleId: 'veh-1',
                title: 'Spring 2026 Check',
                status: 'in_progress',
                startedDate: '2026-04-15',
                resultsJson: JSON.stringify([{ itemId: 'i1', label: 'Flush water lines', status: 'pass' }]),
                notes: '',
                completedBy: 'Michael',
                version: 1,
              },
            ],
          }),
        }),
        { DB: db }
      )
    );
    expect(createRes.status).toBe(200);
    const createBody = (await createRes.json()) as {
      syncedTemplateIds: string[];
      syncedRunIds: string[];
      updatedTemplateVersions: Record<string, number>;
      updatedRunVersions: Record<string, number>;
      conflicts: unknown[];
    };
    expect(createBody.syncedTemplateIds).toEqual(['tpl-spring-1']);
    expect(createBody.syncedRunIds).toEqual(['run-spring-1']);
    expect(createBody.conflicts).toHaveLength(0);

    // Every single bind argument across all D1 queries must be normalized (never undefined/boolean)
    for (const call of boundCalls) {
      for (const arg of call.args) {
        expect(arg).not.toBeUndefined();
        expect(typeof arg).not.toBe('boolean');
      }
    }

    // 3. Stale version update produces 409 Conflict instead of overwriting
    // Bump server template to version 2 first
    const bumpRes = await checklistsPost(
      makeCtx(
        new Request('https://rigstats.pages.dev/api/checklists', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-Household-Pin': 'GaragePin2026',
          },
          body: JSON.stringify({
            templates: [
              {
                id: 'tpl-spring-1',
                title: 'Spring De-Winterization v2',
                category: 'seasonal',
                assetScope: 'trailer',
                itemsJson: '[]',
                isPreset: false,
                version: 1,
              },
            ],
          }),
        }),
        { DB: db }
      )
    );
    expect(bumpRes.status).toBe(200);

    const staleRes = await checklistsPost(
      makeCtx(
        new Request('https://rigstats.pages.dev/api/checklists', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-Household-Pin': 'GaragePin2026',
          },
          body: JSON.stringify({
            templates: [
              {
                id: 'tpl-spring-1',
                title: 'Stale Local Edit',
                category: 'seasonal',
                assetScope: 'trailer',
                itemsJson: '[]',
                isPreset: false,
                version: 1,
              },
            ],
          }),
        }),
        { DB: db }
      )
    );
    expect(staleRes.status).toBe(409);
    const staleBody = (await staleRes.json()) as { conflicts: { id: string; serverVersion: number }[] };
    expect(staleBody.conflicts).toHaveLength(1);
    expect(staleBody.conflicts[0].id).toBe('tpl-spring-1');
    expect(staleBody.conflicts[0].serverVersion).toBe(2);

    // 4. Run referencing missing vehicle returns clean 400 JSON
    const missingParentRes = await checklistsPost(
      makeCtx(
        new Request('https://rigstats.pages.dev/api/checklists', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-Household-Pin': 'GaragePin2026',
          },
          body: JSON.stringify({
            runs: [
              {
                id: 'run-orphan',
                templateId: 'tpl-spring-1',
                vehicleId: 'veh-does-not-exist',
                title: 'Orphan Run',
                status: 'in_progress',
                startedDate: '2026-04-16',
                resultsJson: '[]',
              },
            ],
          }),
        }),
        { DB: db }
      )
    );
    expect(missingParentRes.status).toBe(400);

    // 5. Soft delete run & verify GET returns deletedRunIds tombstone
    const delRes = await checklistsDelete(
      makeCtx(
        new Request('https://rigstats.pages.dev/api/checklists?kind=run&id=run-spring-1', {
          method: 'DELETE',
          headers: { 'X-Household-Pin': 'GaragePin2026' },
        }),
        { DB: db }
      )
    );
    expect(delRes.status).toBe(200);

    const listRes = await checklistsGet(
      makeCtx(
        new Request('https://rigstats.pages.dev/api/checklists', {
          method: 'GET',
          headers: { 'X-Household-Pin': 'GaragePin2026' },
        }),
        { DB: db }
      )
    );
    expect(listRes.status).toBe(200);
    const listBody = (await listRes.json()) as {
      templates: { id: string; vehicleId?: string }[];
      runs: { id: string }[];
      deletedRunIds: string[];
    };
    expect(listBody.templates).toHaveLength(1);
    // Unknown template vehicleId was safely cleared to undefined/null
    expect(listBody.templates[0].vehicleId).toBeUndefined();
    expect(listBody.runs).toHaveLength(0);
    expect(listBody.deletedRunIds).toContain('run-spring-1');
  });
});

describe('Cross-route missing bindings & malformed payload hardening', () => {
  it('returns 503 JSON when R2 binding is missing on /api/receipts or GEMINI_API_KEY is missing on /api/scan-receipt', async () => {
    const pinHash = await sha256Hex('BindingPin2026');
    const db = createMockD1({ pinHash });

    const r2Res = await receiptsGet(
      makeCtx(
        new Request('https://rigstats.pages.dev/api/receipts?attachmentId=att-1', {
          method: 'GET',
          headers: { 'X-Household-Pin': 'BindingPin2026' },
        }),
        { DB: db }
      )
    );
    expect(r2Res.status).toBe(503);
    expect(((await r2Res.json()) as Record<string, unknown>).code).toBe('MISSING_R2_BINDING');

    const geminiRes = await scanReceiptPost(
      makeCtx(
        new Request('https://rigstats.pages.dev/api/scan-receipt', {
          method: 'POST',
          headers: { 'X-Household-Pin': 'BindingPin2026' },
        }),
        { DB: db }
      )
    );
    expect(geminiRes.status).toBe(503);
    expect(((await geminiRes.json()) as Record<string, unknown>).code).toBe('MISSING_API_KEY');
  });

  it('returns 400 JSON for malformed JSON across /api/auth/verify, /api/vehicles, and /api/expenses', async () => {
    const pinHash = await sha256Hex('JsonPin2026');
    const db = createMockD1({ pinHash });

    const verifyRes = await authVerifyPost(
      makeCtx(
        new Request('https://rigstats.pages.dev/api/auth/verify', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: 'bad-json',
        }),
        { DB: db }
      )
    );
    expect(verifyRes.status).toBe(400);
    expect(((await verifyRes.json()) as Record<string, unknown>).code).toBe('INVALID_JSON');

    const vehiclesRes = await vehiclesPost(
      makeCtx(
        new Request('https://rigstats.pages.dev/api/vehicles', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-Household-Pin': 'JsonPin2026',
          },
          body: '["not-an-object"]',
        }),
        { DB: db }
      )
    );
    expect(vehiclesRes.status).toBe(400);
    expect(((await vehiclesRes.json()) as Record<string, unknown>).code).toBe('INVALID_JSON_OBJECT');

    const expensesRes = await expensesPost(
      makeCtx(
        new Request('https://rigstats.pages.dev/api/expenses', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-Household-Pin': 'JsonPin2026',
          },
          body: '{broken',
        }),
        { DB: db }
      )
    );
    expect(expensesRes.status).toBe(400);
    expect(((await expensesRes.json()) as Record<string, unknown>).code).toBe('INVALID_JSON');
  });

  it('persists isDraft fuel entries (with 0 litres/price/cost) and split lineItems with maintenancePlanId merging on /api/expenses', async () => {
    const pinHash = await sha256Hex('DraftSplitPin2026');
    const boundCalls: { sql: string; args: unknown[] }[] = [];
    const db = createMockD1({
      pinHash,
      vehicleIds: ['veh-1'],
      boundCalls,
    });

    const postRes = await expensesPost(
      makeCtx(
        new Request('https://rigstats.pages.dev/api/expenses', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-Household-Pin': 'DraftSplitPin2026',
          },
          body: JSON.stringify({
            records: [
              {
                id: 'exp-draft-fuel-1',
                vehicleId: 'veh-1',
                date: '2026-07-01',
                type: 'fuel',
                odometer: 15200,
                isDraft: true,
                litres: 0,
                pricePerLitre: 0,
                totalCost: 0,
                isFullTank: true,
                vendor: 'Shell Highway 1',
                notes: 'Receipt in glovebox',
                submittedBy: 'Driver',
                version: 1,
              },
              {
                id: 'exp-split-maint-1',
                vehicleId: 'veh-1',
                date: '2026-07-02',
                type: 'maintenance',
                subCategory: 'Scheduled Service',
                odometer: 15300,
                totalCost: 310,
                vendor: 'Toyota Service',
                notes: 'Annual service',
                submittedBy: 'Driver',
                lineItems: [
                  {
                    id: 'li-oil',
                    label: 'Oil & Filter Change',
                    subCategory: 'Oil Change',
                    amount: 145,
                    maintenancePlanId: 'plan-oil-1',
                  },
                  {
                    id: 'li-cabin',
                    label: 'Cabin Air Filter',
                    subCategory: 'Consumables',
                    amount: 55,
                    maintenancePlanId: 'plan-cabin-1',
                  },
                ],
                version: 1,
              },
            ],
          }),
        }),
        { DB: db }
      )
    );
    expect(postRes.status).toBe(200);
    const postBody = (await postRes.json()) as { syncedIds: string[] };
    expect(postBody.syncedIds).toEqual(['exp-draft-fuel-1', 'exp-split-maint-1']);

    // Verify all D1 bind args are valid primitives (no undefined/boolean)
    for (const call of boundCalls) {
      for (const arg of call.args) {
        expect(arg).not.toBeUndefined();
        expect(typeof arg).not.toBe('boolean');
      }
    }

    const getRes = await expensesGet(
      makeCtx(
        new Request('https://rigstats.pages.dev/api/expenses', {
          method: 'GET',
          headers: { 'X-Household-Pin': 'DraftSplitPin2026' },
        }),
        { DB: db }
      )
    );
    expect(getRes.status).toBe(200);
    const getBody = (await getRes.json()) as {
      records: Array<{
        id: string;
        isDraft?: boolean;
        litres?: number;
        totalCost: number;
        maintenancePlanIds?: string[];
        lineItems?: Array<{ id: string; label: string; amount: number; maintenancePlanId?: string }>;
      }>;
    };

    const draftRec = getBody.records.find((r) => r.id === 'exp-draft-fuel-1');
    expect(draftRec?.isDraft).toBe(true);
    expect(draftRec?.totalCost).toBe(0);
    expect(draftRec?.litres).toBe(0);

    const splitRec = getBody.records.find((r) => r.id === 'exp-split-maint-1');
    expect(splitRec?.isDraft).toBeUndefined();
    expect(splitRec?.lineItems).toHaveLength(2);
    expect(splitRec?.lineItems?.[0].label).toBe('Oil & Filter Change');
    expect(splitRec?.maintenancePlanIds).toEqual(
      expect.arrayContaining(['plan-oil-1', 'plan-cabin-1'])
    );
  });

  it('embeds driverName in the signed HttpOnly session cookie on POST /api/auth/verify and decodes it on GET', async () => {
    const pinHash = await sha256Hex('DriverCookiePin2026');
    const db = createMockD1({ pinHash });
    const env: Env = { DB: db, SESSION_SECRET: 'test-session-secret-0123456789abcdef' };

    const loginRes = await authVerifyPost(
      makeCtx(
        new Request('https://rigstats.pages.dev/api/auth/verify', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ pin: 'DriverCookiePin2026', driverName: 'Sarah' }),
        }),
        env
      )
    );
    expect(loginRes.status).toBe(200);
    const setCookie = loginRes.headers.get('Set-Cookie') || '';
    expect(setCookie).toContain('HttpOnly');
    const loginBody = (await loginRes.json()) as {
      householdId: string;
      driverName?: string;
      sessionActive?: boolean;
    };
    expect(loginBody.driverName).toBe('Sarah');
    expect(loginBody.sessionActive).toBe(true);

    const cookiePair = setCookie.split(';')[0];
    const verifyRes = await authVerifyGet(
      makeCtx(
        new Request('https://rigstats.pages.dev/api/auth/verify', {
          method: 'GET',
          headers: { Cookie: cookiePair },
        }),
        env
      )
    );
    expect(verifyRes.status).toBe(200);
    const verifyBody = (await verifyRes.json()) as {
      householdId: string;
      driverName?: string;
    };
    expect(verifyBody.householdId).toBe('hh-test-1');
    expect(verifyBody.driverName).toBe('Sarah');
  });
});
