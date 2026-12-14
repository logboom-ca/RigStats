import { describe, expect, it } from 'vitest';
import type { D1Database, D1PreparedStatement, Env, PagesContext } from './_types';
import { sha256Hex } from './_security';
import { onRequestPost as syncPost } from './sync';

interface HouseholdDef {
  id: string;
  name: string;
  pinHash: string;
}

interface SyncMockDbState {
  households: HouseholdDef[];
  vehicles: Map<string, Record<string, unknown>>;
  trips: Map<string, Record<string, unknown>>;
  expenses: Map<string, Record<string, unknown>>;
  fuelEntries: Map<string, Record<string, unknown>>;
  maintenancePlans: Map<string, Record<string, unknown>>;
  tireSets: Map<string, Record<string, unknown>>;
  tireEvents: Map<string, Record<string, unknown>>;
  checklistTemplates: Map<string, Record<string, unknown>>;
  checklistRuns: Map<string, Record<string, unknown>>;
  vehicleIssues: Map<string, Record<string, unknown>>;
  attachments: Map<string, Record<string, unknown>>;
  batchCalls: number;
  lastBatchLength: number;
  boundStatements: { sql: string; args: unknown[] }[];
  simulateConcurrentUpdateOnBatch?: () => void;
}

function createSyncMockD1(households: HouseholdDef[]): {
  db: D1Database;
  state: SyncMockDbState;
} {
  const state: SyncMockDbState = {
    households,
    vehicles: new Map(),
    trips: new Map(),
    expenses: new Map(),
    fuelEntries: new Map(),
    maintenancePlans: new Map(),
    tireSets: new Map(),
    tireEvents: new Map(),
    checklistTemplates: new Map(),
    checklistRuns: new Map(),
    vehicleIssues: new Map(),
    attachments: new Map(),
    batchCalls: 0,
    lastBatchLength: 0,
    boundStatements: [],
  };

  function validateBindValues(args: unknown[]) {
    for (const arg of args) {
      if (arg === undefined) {
        throw new Error("D1_TYPE_ERROR: Type 'undefined' not supported");
      }
      if (typeof arg === 'boolean') {
        throw new Error("D1_TYPE_ERROR: Type 'boolean' not supported");
      }
      if (typeof arg === 'number' && !Number.isFinite(arg)) {
        throw new Error('D1_TYPE_ERROR: Non-finite number not supported');
      }
    }
  }

  function filterDeltaRows(
    rows: Record<string, unknown>[],
    householdId: string,
    after?: string
  ): Record<string, unknown>[] {
    return rows.filter((row) => {
      if (row.household_id !== householdId) return false;
      if (!after) return true;
      const updated = String(row.updated_at || row.created_at || '');
      const deleted = row.deleted_at ? String(row.deleted_at) : '';
      return updated > after || (deleted !== '' && deleted > after);
    });
  }

  function runWrite(sql: string, args: unknown[]): { changes: number } {
    const normalized = sql.replace(/\s+/g, ' ').trim();

    // --- VEHICLES ---
    if (normalized.startsWith('INSERT INTO vehicles')) {
      const [
        id,
        household_id,
        asset_type,
        trailer_type,
        name,
        year,
        make,
        model,
        fuel_type,
        fuel_tank_capacity_l,
        color,
        initial_odometer,
        initial_odometer_date,
        initial_nights,
        purchase_date,
        purchase_price,
        purchase_currency,
        purchase_dealer,
        vin,
        license_plate,
        specs_json,
        notes,
        is_active,
        created_at,
        updated_at,
      ] = args;
      state.vehicles.set(String(id), {
        id,
        household_id,
        asset_type,
        trailer_type,
        name,
        year,
        make,
        model,
        fuel_type,
        fuel_tank_capacity_l,
        color,
        initial_odometer,
        initial_odometer_date,
        initial_nights,
        purchase_date,
        purchase_price,
        purchase_currency,
        purchase_dealer,
        vin,
        license_plate,
        specs_json,
        notes,
        is_active,
        version: 1,
        deleted_at: null,
        created_at,
        updated_at,
      });
      return { changes: 1 };
    }

    if (normalized.startsWith('UPDATE vehicles SET deleted_at = ?')) {
      const [deleted_at, updated_at, id, household_id] = args;
      const existing = state.vehicles.get(String(id));
      if (!existing || existing.household_id !== household_id) return { changes: 0 };
      existing.deleted_at = deleted_at;
      existing.updated_at = updated_at;
      existing.version = Number(existing.version || 1) + 1;
      return { changes: 1 };
    }

    if (normalized.startsWith('UPDATE vehicles SET asset_type = ?')) {
      const hasVersion = normalized.includes('AND version = ?');
      const id = String(hasVersion ? args[args.length - 3] : args[args.length - 2]);
      const household_id = String(hasVersion ? args[args.length - 2] : args[args.length - 1]);
      const expectedVersion = hasVersion ? Number(args[args.length - 1]) : null;
      const existing = state.vehicles.get(id);
      if (!existing || existing.household_id !== household_id) return { changes: 0 };
      if (expectedVersion !== null && Number(existing.version) !== expectedVersion) {
        return { changes: 0 };
      }
      existing.asset_type = args[0];
      existing.trailer_type = args[1];
      existing.name = args[2];
      existing.year = args[3];
      existing.make = args[4];
      existing.model = args[5];
      existing.updated_at = args[hasVersion ? args.length - 4 : args.length - 3];
      existing.deleted_at = null;
      existing.version = Number(existing.version || 1) + 1;
      return { changes: 1 };
    }

    // --- TRIPS ---
    if (normalized.startsWith('INSERT INTO trips')) {
      const [
        id,
        household_id,
        vehicle_id,
        trailer_id,
        name,
        category,
        status,
        start_date,
        end_date,
        start_odometer,
        end_odometer,
        distance_km,
        towing,
        is_off_road,
        waypoints_json,
        external_ref,
        notes,
        created_at,
        updated_at,
      ] = args;
      state.trips.set(String(id), {
        id,
        household_id,
        vehicle_id,
        trailer_id,
        name,
        category,
        status,
        start_date,
        end_date,
        start_odometer,
        end_odometer,
        distance_km,
        towing,
        is_off_road,
        waypoints_json,
        external_ref,
        notes,
        version: 1,
        deleted_at: null,
        created_at,
        updated_at,
      });
      return { changes: 1 };
    }

    if (normalized.startsWith('UPDATE trips SET deleted_at = ?')) {
      const [deleted_at, updated_at, idOrVehId, household_id] = args;
      let count = 0;
      if (normalized.includes('WHERE vehicle_id = ?')) {
        for (const t of state.trips.values()) {
          if (t.vehicle_id === idOrVehId && t.household_id === household_id && !t.deleted_at) {
            t.deleted_at = deleted_at;
            t.updated_at = updated_at;
            t.version = Number(t.version || 1) + 1;
            count++;
          }
        }
      } else {
        const t = state.trips.get(String(idOrVehId));
        if (t && t.household_id === household_id) {
          t.deleted_at = deleted_at;
          t.updated_at = updated_at;
          t.version = Number(t.version || 1) + 1;
          count = 1;
        }
      }
      return { changes: count };
    }

    if (normalized.startsWith('UPDATE trips SET trailer_id = NULL')) {
      const [updated_at, trailer_id, household_id] = args;
      let count = 0;
      for (const t of state.trips.values()) {
        if (t.trailer_id === trailer_id && t.household_id === household_id) {
          t.trailer_id = null;
          t.updated_at = updated_at;
          count++;
        }
      }
      return { changes: count };
    }

    if (normalized.startsWith('UPDATE trips SET vehicle_id = ?')) {
      const hasVersion = normalized.includes('AND version = ?');
      const id = String(hasVersion ? args[args.length - 3] : args[args.length - 2]);
      const household_id = String(hasVersion ? args[args.length - 2] : args[args.length - 1]);
      const expectedVersion = hasVersion ? Number(args[args.length - 1]) : null;
      const existing = state.trips.get(id);
      if (!existing || existing.household_id !== household_id) return { changes: 0 };
      if (expectedVersion !== null && Number(existing.version) !== expectedVersion) {
        return { changes: 0 };
      }
      existing.vehicle_id = args[0];
      existing.trailer_id = args[1];
      existing.name = args[2];
      existing.updated_at = args[hasVersion ? args.length - 4 : args.length - 3];
      existing.deleted_at = null;
      existing.version = Number(existing.version || 1) + 1;
      return { changes: 1 };
    }

    // --- EXPENSES ---
    if (normalized.startsWith('INSERT INTO expenses')) {
      const [
        id,
        household_id,
        vehicle_id,
        trip_id,
        date,
        time,
        type,
        sub_category,
        odometer,
        is_odometer_estimated,
        is_draft,
        total_cost,
        currency,
        original_total_cost,
        exchange_rate_to_cad,
        vendor,
        brand,
        latitude,
        longitude,
        coverage_months,
        next_due_odometer,
        next_due_date,
        warranty_expires,
        maintenance_plan_ids_json,
        line_items_json,
        notes,
        submitted_by,
        created_at,
        updated_at,
      ] = args;
      state.expenses.set(String(id), {
        id,
        household_id,
        vehicle_id,
        trip_id,
        date,
        time,
        type,
        sub_category,
        odometer,
        is_odometer_estimated,
        is_draft,
        total_cost,
        currency,
        original_total_cost,
        exchange_rate_to_cad,
        vendor,
        brand,
        latitude,
        longitude,
        coverage_months,
        next_due_odometer,
        next_due_date,
        warranty_expires,
        maintenance_plan_ids_json,
        line_items_json,
        notes,
        submitted_by,
        version: 1,
        deleted_at: null,
        created_at,
        updated_at,
      });
      return { changes: 1 };
    }

    if (normalized.startsWith('UPDATE expenses SET deleted_at = ?')) {
      const [deleted_at, updated_at, idOrVehId, household_id] = args;
      let count = 0;
      if (normalized.includes('WHERE vehicle_id = ?')) {
        for (const e of state.expenses.values()) {
          if (e.vehicle_id === idOrVehId && e.household_id === household_id && !e.deleted_at) {
            e.deleted_at = deleted_at;
            e.updated_at = updated_at;
            e.version = Number(e.version || 1) + 1;
            count++;
          }
        }
      } else {
        const e = state.expenses.get(String(idOrVehId));
        if (e && e.household_id === household_id) {
          e.deleted_at = deleted_at;
          e.updated_at = updated_at;
          e.version = Number(e.version || 1) + 1;
          count = 1;
        }
      }
      return { changes: count };
    }

    if (normalized.startsWith('UPDATE expenses SET trip_id = NULL')) {
      const [updated_at, trip_id, household_id] = args;
      let count = 0;
      for (const e of state.expenses.values()) {
        if (e.trip_id === trip_id && e.household_id === household_id) {
          e.trip_id = null;
          e.updated_at = updated_at;
          count++;
        }
      }
      return { changes: count };
    }

    if (normalized.startsWith('UPDATE expenses SET vehicle_id = ?')) {
      const hasVersion = normalized.includes('AND version = ?');
      const id = String(hasVersion ? args[args.length - 3] : args[args.length - 2]);
      const household_id = String(hasVersion ? args[args.length - 2] : args[args.length - 1]);
      const expectedVersion = hasVersion ? Number(args[args.length - 1]) : null;
      const existing = state.expenses.get(id);
      if (!existing || existing.household_id !== household_id) return { changes: 0 };
      if (expectedVersion !== null && Number(existing.version) !== expectedVersion) {
        return { changes: 0 };
      }
      existing.vehicle_id = args[0];
      existing.trip_id = args[1];
      existing.date = args[2];
      existing.time = args[3];
      existing.type = args[4];
      existing.sub_category = args[5];
      existing.odometer = args[6];
      existing.is_odometer_estimated = args[7];
      existing.is_draft = args[8];
      existing.total_cost = args[9];
      existing.currency = args[10];
      existing.original_total_cost = args[11];
      existing.exchange_rate_to_cad = args[12];
      existing.vendor = args[13];
      existing.brand = args[14];
      existing.notes = args[23];
      existing.submitted_by = args[24];
      existing.updated_at = args[25];
      existing.deleted_at = null;
      existing.version = Number(existing.version || 1) + 1;
      return { changes: 1 };
    }

    // --- FUEL ENTRIES ---
    if (normalized.startsWith('INSERT INTO fuel_entries')) {
      const [
        expense_id,
        trailer_id,
        litres,
        price_per_litre,
        pump_discount_per_litre,
        original_volume,
        original_volume_unit,
        fuel_grade,
        is_full_tank,
        missed_fill_up,
        towing,
        is_off_road,
        guardExpId,
        guardHouseholdId,
        guardUpdatedAt,
      ] = args;
      const parent = state.expenses.get(String(guardExpId));
      if (
        !parent ||
        parent.household_id !== guardHouseholdId ||
        parent.updated_at !== guardUpdatedAt
      ) {
        return { changes: 0 };
      }
      state.fuelEntries.set(String(expense_id), {
        expense_id,
        trailer_id,
        litres,
        price_per_litre,
        pump_discount_per_litre,
        original_volume,
        original_volume_unit,
        fuel_grade,
        is_full_tank,
        missed_fill_up,
        towing,
        is_off_road,
      });
      return { changes: 1 };
    }

    if (normalized.startsWith('DELETE FROM fuel_entries')) {
      const [expense_id, guardExpId, guardHouseholdId, guardUpdatedAt] = args;
      const parent = state.expenses.get(String(guardExpId));
      if (
        !parent ||
        parent.household_id !== guardHouseholdId ||
        parent.updated_at !== guardUpdatedAt
      ) {
        return { changes: 0 };
      }
      const deleted = state.fuelEntries.delete(String(expense_id));
      return { changes: deleted ? 1 : 0 };
    }

    if (normalized.startsWith('UPDATE fuel_entries SET trailer_id = NULL')) {
      const [trailer_id, household_id] = args;
      let count = 0;
      for (const [expId, fe] of state.fuelEntries.entries()) {
        const exp = state.expenses.get(expId);
        if (exp && exp.household_id === household_id && fe.trailer_id === trailer_id) {
          fe.trailer_id = null;
          count++;
        }
      }
      return { changes: count };
    }

    // --- VEHICLE ISSUES ---
    if (normalized.startsWith('INSERT INTO vehicle_issues')) {
      const [
        id,
        household_id,
        vehicle_id,
        trip_id,
        checklist_run_id,
        title,
        category,
        severity,
        status,
        reported_date,
        reported_odometer,
        symptoms,
        troubleshooting_notes,
        resolved_date,
        resolved_odometer,
        resolved_expense_id,
        submitted_by,
        created_at,
        updated_at,
      ] = args;
      state.vehicleIssues.set(String(id), {
        id,
        household_id,
        vehicle_id,
        trip_id,
        checklist_run_id,
        title,
        category,
        severity,
        status,
        reported_date,
        reported_odometer,
        symptoms,
        troubleshooting_notes,
        resolved_date,
        resolved_odometer,
        resolved_expense_id,
        submitted_by,
        version: 1,
        deleted_at: null,
        created_at,
        updated_at,
      });
      return { changes: 1 };
    }

    if (normalized.startsWith('UPDATE vehicle_issues SET deleted_at = ?')) {
      const [deleted_at, updated_at, idOrVehId, household_id] = args;
      let count = 0;
      if (normalized.includes('WHERE vehicle_id = ?')) {
        for (const issue of state.vehicleIssues.values()) {
          if (
            issue.vehicle_id === idOrVehId &&
            issue.household_id === household_id &&
            !issue.deleted_at
          ) {
            issue.deleted_at = deleted_at;
            issue.updated_at = updated_at;
            issue.version = Number(issue.version || 1) + 1;
            count++;
          }
        }
      } else {
        const issue = state.vehicleIssues.get(String(idOrVehId));
        if (issue && issue.household_id === household_id) {
          issue.deleted_at = deleted_at;
          issue.updated_at = updated_at;
          issue.version = Number(issue.version || 1) + 1;
          count = 1;
        }
      }
      return { changes: count };
    }

    // Generic no-op cascade updates for other empty tables
    return { changes: 0 };
  }

  interface MockStmt extends D1PreparedStatement {
    _sql: string;
    _args: unknown[];
  }

  const createStatement = (sql: string, boundArgs: unknown[] = []): MockStmt => {
    const stmt: MockStmt = {
      _sql: sql,
      _args: boundArgs,
      bind: (...values: unknown[]) => {
        validateBindValues(values);
        state.boundStatements.push({ sql, args: values });
        return createStatement(sql, values);
      },
      first: async <T = Record<string, unknown>>() => {
        if (sql.includes('FROM households WHERE pin_hash = ?')) {
          const found = state.households.find((h) => h.pinHash === boundArgs[0]);
          if (!found) return null;
          return {
            id: found.id,
            name: found.name,
            pin_hash: found.pinHash,
            default_currency: 'CAD',
            distance_unit: 'km',
            volume_unit: 'L',
          } as T;
        }
        return null;
      },
      all: async <T = Record<string, unknown>>() => {
        const normalized = sql.replace(/\s+/g, ' ').trim();
        const householdId = String(boundArgs[0] || '');
        const after = boundArgs.length >= 2 ? String(boundArgs[1]) : undefined;

        if (normalized.includes('FROM vehicles WHERE household_id = ?')) {
          return {
            success: true,
            results: filterDeltaRows(Array.from(state.vehicles.values()), householdId, after) as T[],
          };
        }
        if (normalized.includes('FROM trips WHERE household_id = ?')) {
          return {
            success: true,
            results: filterDeltaRows(Array.from(state.trips.values()), householdId, after) as T[],
          };
        }
        if (normalized.includes('FROM expenses e LEFT JOIN fuel_entries fe')) {
          const joined = filterDeltaRows(
            Array.from(state.expenses.values()),
            householdId,
            after
          ).map((e) => {
            const fe = state.fuelEntries.get(String(e.id));
            return {
              ...e,
              fe_trailer_id: fe?.trailer_id ?? null,
              fe_litres: fe?.litres ?? null,
              fe_price_per_litre: fe?.price_per_litre ?? null,
              fe_pump_discount_per_litre: fe?.pump_discount_per_litre ?? null,
              fe_original_volume: fe?.original_volume ?? null,
              fe_original_volume_unit: fe?.original_volume_unit ?? null,
              fe_fuel_grade: fe?.fuel_grade ?? null,
              fe_is_full_tank: fe?.is_full_tank ?? null,
              fe_missed_fill_up: fe?.missed_fill_up ?? null,
              fe_towing: fe?.towing ?? null,
              fe_is_off_road: fe?.is_off_road ?? null,
            };
          });
          return { success: true, results: joined as T[] };
        }
        if (normalized.includes('FROM maintenance_plans WHERE household_id = ?')) {
          return {
            success: true,
            results: filterDeltaRows(
              Array.from(state.maintenancePlans.values()),
              householdId,
              after
            ) as T[],
          };
        }
        if (normalized.includes('FROM tire_sets WHERE household_id = ?')) {
          return {
            success: true,
            results: filterDeltaRows(Array.from(state.tireSets.values()), householdId, after) as T[],
          };
        }
        if (normalized.includes('FROM tire_events WHERE household_id = ?')) {
          return {
            success: true,
            results: filterDeltaRows(
              Array.from(state.tireEvents.values()),
              householdId,
              after
            ) as T[],
          };
        }
        if (normalized.includes('FROM checklist_templates WHERE household_id = ?')) {
          return {
            success: true,
            results: filterDeltaRows(
              Array.from(state.checklistTemplates.values()),
              householdId,
              after
            ) as T[],
          };
        }
        if (normalized.includes('FROM checklist_runs WHERE household_id = ?')) {
          return {
            success: true,
            results: filterDeltaRows(
              Array.from(state.checklistRuns.values()),
              householdId,
              after
            ) as T[],
          };
        }
        if (normalized.includes('FROM vehicle_issues WHERE household_id = ?')) {
          return {
            success: true,
            results: filterDeltaRows(
              Array.from(state.vehicleIssues.values()),
              householdId,
              after
            ) as T[],
          };
        }
        if (normalized.includes('FROM attachments WHERE household_id = ?')) {
          return {
            success: true,
            results: filterDeltaRows(
              Array.from(state.attachments.values()),
              householdId,
              after
            ) as T[],
          };
        }
        return { success: true, results: [] as T[] };
      },
      run: async () => {
        const res = runWrite(sql, boundArgs);
        return { success: true, meta: { changes: res.changes } };
      },
    };
    return stmt;
  };

  const db: D1Database = {
    prepare: (query: string) => createStatement(query),
    batch: async <T = unknown>(statements: D1PreparedStatement[]) => {
      state.batchCalls += 1;
      state.lastBatchLength = statements.length;
      if (state.simulateConcurrentUpdateOnBatch) {
        const hook = state.simulateConcurrentUpdateOnBatch;
        state.simulateConcurrentUpdateOnBatch = undefined;
        hook();
      }
      const results: Array<{ results?: T[]; success: boolean; meta?: { changes?: number } }> = [];
      for (const rawStmt of statements) {
        const s = rawStmt as MockStmt;
        const { changes } = runWrite(s._sql, s._args);
        results.push({ results: [], success: true, meta: { changes } });
      }
      return results as unknown as T[];
    },
  };

  return { db, state };
}

function makePostRequest(body: unknown, pin?: string, driverName = 'Alex'): Request {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (pin) headers['X-Household-Pin'] = pin;
  if (driverName) headers['X-Driver-Name'] = driverName;
  return new Request('https://rigstats.test/api/sync', {
    method: 'POST',
    headers,
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });
}

function makeCtx(request: Request, db?: D1Database): PagesContext {
  const env: Env = { DB: db };
  return {
    request,
    env,
    params: {},
    next: async () => new Response('ok'),
    waitUntil: () => {},
  };
}

describe('POST /api/sync — Atomic Batch Sync Endpoint', () => {
  it('rejects unauthenticated requests with 401 and missing DB binding with 503', async () => {
    const pinHash = await sha256Hex('1234');
    const { db } = createSyncMockD1([{ id: 'hh-a', name: 'A', pinHash }]);

    const unauthRes = await syncPost(makeCtx(makePostRequest({}), db));
    expect(unauthRes.status).toBe(401);

    const noDbRes = await syncPost(makeCtx(makePostRequest({}, '1234'), undefined));
    expect(noDbRes.status).toBe(503);
  });

  it('rejects malformed JSON and oversized mutation batches with 400', async () => {
    const pinHash = await sha256Hex('1234');
    const { db } = createSyncMockD1([{ id: 'hh-a', name: 'A', pinHash }]);

    const badJsonRes = await syncPost(makeCtx(makePostRequest('{bad json', '1234'), db));
    expect(badJsonRes.status).toBe(400);

    const tooManyVehicles = Array.from({ length: 251 }, (_, i) => ({
      id: `veh-${i}`,
      name: `Rig ${i}`,
    }));
    const oversizedRes = await syncPost(
      makeCtx(makePostRequest({ changes: { vehicles: tooManyVehicles } }, '1234'), db)
    );
    expect(oversizedRes.status).toBe(400);
    const oversizedBody = (await oversizedRes.json()) as { code?: string };
    expect(oversizedBody.code).toBe('BATCH_LIMIT_EXCEEDED');
  });

  it('atomically upserts vehicle + trip + fuel expense (with 1:1 fuel_entries) in one DB.batch() call and returns deltas', async () => {
    const pinHash = await sha256Hex('4444');
    const { db, state } = createSyncMockD1([{ id: 'hh-a', name: 'North', pinHash }]);

    const res = await syncPost(
      makeCtx(
        makePostRequest(
          {
            changes: {
              vehicles: [
                {
                  id: 'veh-4r',
                  vehicleType: 'vehicle',
                  name: '2012 Toyota 4Runner',
                  year: 2012,
                  make: 'Toyota',
                  model: '4Runner',
                  fuelType: 'Gasoline',
                  initialOdometer: 180000,
                },
              ],
              trips: [
                {
                  id: 'trip-banff',
                  vehicleId: 'veh-4r',
                  name: 'Banff Weekend',
                  startDate: '2026-07-01',
                  endDate: '2026-07-03',
                  startOdometer: 185000,
                  endOdometer: 185420,
                },
              ],
              expenses: [
                {
                  id: 'exp-fuel-1',
                  vehicleId: 'veh-4r',
                  tripId: 'trip-banff',
                  date: '2026-07-01',
                  type: 'fuel',
                  odometer: 185120,
                  litres: 52.5,
                  pricePerLitre: 1.659,
                  totalCost: 87.1,
                  fuelGrade: 'Regular',
                  isFullTank: true,
                  vendor: 'Shell',
                },
              ],
            },
          },
          '4444',
          'Jordan'
        ),
        db
      )
    );

    expect(res.status).toBe(200);
    expect(state.batchCalls).toBe(1);
    expect(state.vehicles.size).toBe(1);
    expect(state.trips.size).toBe(1);
    expect(state.expenses.size).toBe(1);
    expect(state.fuelEntries.size).toBe(1);
    expect(state.fuelEntries.get('exp-fuel-1')?.litres).toBe(52.5);

    const payload = (await res.json()) as {
      synced: { vehicles: string[]; trips: string[]; expenses: string[] };
      updatedVersions: { expenses: Record<string, number> };
      conflicts: unknown[];
      deltas: {
        vehicles: { records: Array<{ id: string }> };
        expenses: { records: Array<{ id: string; litres?: number; submittedBy?: string }> };
      };
      serverTimestamp: string;
    };

    expect(payload.synced.vehicles).toEqual(['veh-4r']);
    expect(payload.synced.trips).toEqual(['trip-banff']);
    expect(payload.synced.expenses).toEqual(['exp-fuel-1']);
    expect(payload.updatedVersions.expenses['exp-fuel-1']).toBe(1);
    expect(payload.conflicts).toEqual([]);
    expect(payload.deltas.expenses.records[0].litres).toBe(52.5);
    expect(payload.deltas.expenses.records[0].submittedBy).toBe('Jordan');
    expect(typeof payload.serverTimestamp).toBe('string');
  });

  it('atomically deletes the 1:1 fuel_entries row when a fuel expense is converted to maintenance', async () => {
    const pinHash = await sha256Hex('4444');
    const { db, state } = createSyncMockD1([{ id: 'hh-a', name: 'North', pinHash }]);

    // Seed vehicle + fuel expense at version 1
    await syncPost(
      makeCtx(
        makePostRequest(
          {
            changes: {
              vehicles: [{ id: 'veh-1', name: '4Runner', year: 2012, make: 'Toyota', model: '4Runner' }],
              expenses: [
                {
                  id: 'exp-1',
                  vehicleId: 'veh-1',
                  date: '2026-07-01',
                  type: 'fuel',
                  odometer: 185000,
                  litres: 50,
                  pricePerLitre: 1.7,
                  totalCost: 85,
                },
              ],
            },
          },
          '4444'
        ),
        db
      )
    );
    expect(state.fuelEntries.has('exp-1')).toBe(true);

    // Convert exp-1 from fuel -> maintenance at version 1
    const res = await syncPost(
      makeCtx(
        makePostRequest(
          {
            changes: {
              expenses: [
                {
                  id: 'exp-1',
                  vehicleId: 'veh-1',
                  date: '2026-07-01',
                  type: 'maintenance',
                  subCategory: 'Engine & Drivetrain — Engine Oil & Filter',
                  odometer: 185000,
                  totalCost: 85,
                  version: 1,
                },
              ],
            },
          },
          '4444'
        ),
        db
      )
    );

    expect(res.status).toBe(200);
    expect(state.fuelEntries.has('exp-1')).toBe(false);
    expect(state.expenses.get('exp-1')?.type).toBe('maintenance');
    expect(state.expenses.get('exp-1')?.version).toBe(2);
  });

  it('enforces optimistic concurrency on stale client version and allows explicit forceOverwriteIds', async () => {
    const pinHash = await sha256Hex('5555');
    const { db, state } = createSyncMockD1([{ id: 'hh-a', name: 'North', pinHash }]);

    state.vehicles.set('veh-1', {
      id: 'veh-1',
      household_id: 'hh-a',
      asset_type: 'vehicle',
      trailer_type: null,
      name: '4Runner',
      year: 2012,
      make: 'Toyota',
      model: '4Runner',
      fuel_type: 'Gasoline',
      fuel_tank_capacity_l: 87,
      color: '#3b82f6',
      initial_odometer: 100000,
      initial_odometer_date: null,
      initial_nights: null,
      purchase_date: null,
      purchase_price: null,
      purchase_currency: null,
      purchase_dealer: null,
      vin: null,
      license_plate: null,
      specs_json: null,
      notes: null,
      is_active: 1,
      version: 3,
      deleted_at: null,
      created_at: '2026-01-01T00:00:00.000Z',
      updated_at: '2026-06-01T00:00:00.000Z',
    });

    // Stale client sends version 1
    const conflictRes = await syncPost(
      makeCtx(
        makePostRequest(
          {
            changes: {
              vehicles: [
                {
                  id: 'veh-1',
                  name: 'Stale Name',
                  year: 2012,
                  make: 'Toyota',
                  model: '4Runner',
                  version: 1,
                },
              ],
            },
          },
          '5555'
        ),
        db
      )
    );

    expect(conflictRes.status).toBe(200);
    const conflictBody = (await conflictRes.json()) as {
      synced: { vehicles: string[] };
      conflicts: Array<{ id: string; entityType: string; localVersion: number; serverVersion: number }>;
    };
    expect(conflictBody.synced.vehicles).toEqual([]);
    expect(conflictBody.conflicts).toHaveLength(1);
    expect(conflictBody.conflicts[0]).toMatchObject({
      id: 'veh-1',
      entityType: 'vehicle',
      localVersion: 1,
      serverVersion: 3,
    });
    expect(state.vehicles.get('veh-1')?.name).toBe('4Runner');

    // Force overwrite resolves the conflict
    const forceRes = await syncPost(
      makeCtx(
        makePostRequest(
          {
            changes: {
              vehicles: [
                {
                  id: 'veh-1',
                  name: 'Resolved 4Runner',
                  year: 2012,
                  make: 'Toyota',
                  model: '4Runner',
                  version: 1,
                },
              ],
            },
            forceOverwriteIds: { vehicles: ['veh-1'] },
          },
          '5555'
        ),
        db
      )
    );

    expect(forceRes.status).toBe(200);
    const forceBody = (await forceRes.json()) as {
      synced: { vehicles: string[] };
      updatedVersions: { vehicles: Record<string, number> };
      conflicts: unknown[];
    };
    expect(forceBody.conflicts).toEqual([]);
    expect(forceBody.synced.vehicles).toEqual(['veh-1']);
    expect(forceBody.updatedVersions.vehicles['veh-1']).toBe(4);
    expect(state.vehicles.get('veh-1')?.name).toBe('Resolved 4Runner');
  });

  it('detects mid-flight concurrent version race (meta.changes === 0) and protects fuel_entries', async () => {
    const pinHash = await sha256Hex('5555');
    const { db, state } = createSyncMockD1([{ id: 'hh-a', name: 'North', pinHash }]);

    // Seed vehicle + fuel expense
    await syncPost(
      makeCtx(
        makePostRequest(
          {
            changes: {
              vehicles: [{ id: 'veh-1', name: '4Runner', year: 2012, make: 'Toyota', model: '4Runner' }],
              expenses: [
                {
                  id: 'exp-race',
                  vehicleId: 'veh-1',
                  date: '2026-07-01',
                  type: 'fuel',
                  odometer: 185000,
                  litres: 50,
                  pricePerLitre: 1.7,
                  totalCost: 85,
                },
              ],
            },
          },
          '5555'
        ),
        db
      )
    );

    // Simulate another device incrementing exp-race version between pre-read and db.batch()
    state.simulateConcurrentUpdateOnBatch = () => {
      const exp = state.expenses.get('exp-race');
      if (exp) {
        exp.version = 2;
        exp.vendor = 'Concurrent Writer';
        exp.updated_at = '2026-07-02T00:00:00.000Z';
      }
    };

    const res = await syncPost(
      makeCtx(
        makePostRequest(
          {
            changes: {
              expenses: [
                {
                  id: 'exp-race',
                  vehicleId: 'veh-1',
                  date: '2026-07-01',
                  type: 'fuel',
                  odometer: 185000,
                  litres: 99,
                  pricePerLitre: 2.0,
                  totalCost: 198,
                  vendor: 'Losing Writer',
                  version: 1,
                },
              ],
            },
          },
          '5555'
        ),
        db
      )
    );

    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      synced: { expenses: string[] };
      conflicts: Array<{ id: string; entityType: string; serverVersion: number; serverRecord: Record<string, unknown> }>;
    };
    expect(body.synced.expenses).toEqual([]);
    expect(body.conflicts).toHaveLength(1);
    expect(body.conflicts[0].id).toBe('exp-race');
    expect(body.conflicts[0].serverVersion).toBe(2);
    expect(body.conflicts[0].serverRecord.vendor).toBe('Concurrent Writer');
    // Guarded fuel_entries row was NOT clobbered by the losing writer
    expect(state.fuelEntries.get('exp-race')?.litres).toBe(50);
  });

  it('processes soft-deletes (both deletes.* and inline deletedAt) and enforces strict multi-household isolation', async () => {
    const pinHashA = await sha256Hex('1111');
    const pinHashB = await sha256Hex('2222');
    const { db, state } = createSyncMockD1([
      { id: 'hh-a', name: 'Household A', pinHash: pinHashA },
      { id: 'hh-b', name: 'Household B', pinHash: pinHashB },
    ]);

    // Household A creates a vehicle and two expenses
    await syncPost(
      makeCtx(
        makePostRequest(
          {
            changes: {
              vehicles: [{ id: 'veh-a1', name: 'A Rig', year: 2020, make: 'Toyota', model: 'Tacoma' }],
              expenses: [
                {
                  id: 'exp-a1',
                  vehicleId: 'veh-a1',
                  date: '2026-07-01',
                  type: 'operating',
                  totalCost: 25,
                },
                {
                  id: 'exp-a2',
                  vehicleId: 'veh-a1',
                  date: '2026-07-02',
                  type: 'operating',
                  totalCost: 30,
                },
              ],
            },
          },
          '1111'
        ),
        db
      )
    );

    // Household B tries to delete Household A's expense and pull deltas
    const hhBRes = await syncPost(
      makeCtx(
        makePostRequest(
          {
            deletes: { expenses: ['exp-a1'] },
          },
          '2222'
        ),
        db
      )
    );
    expect(hhBRes.status).toBe(200);
    const hhBBody = (await hhBRes.json()) as {
      deltas: {
        vehicles: { records: unknown[] };
        expenses: { records: unknown[]; deletedIds: string[] };
      };
    };
    // Household B sees ZERO records from Household A, and exp-a1 is untouched
    expect(hhBBody.deltas.vehicles.records).toHaveLength(0);
    expect(hhBBody.deltas.expenses.records).toHaveLength(0);
    expect(state.expenses.get('exp-a1')?.deleted_at).toBeNull();

    // Household A soft-deletes exp-a1 via deletes.expenses and exp-a2 via inline deletedAt
    const hhADelRes = await syncPost(
      makeCtx(
        makePostRequest(
          {
            deletes: { expenses: ['exp-a1'] },
            changes: {
              expenses: [
                {
                  id: 'exp-a2',
                  vehicleId: 'veh-a1',
                  deletedAt: '2026-07-05T12:00:00.000Z',
                },
              ],
            },
          },
          '1111'
        ),
        db
      )
    );
    expect(hhADelRes.status).toBe(200);
    const hhADelBody = (await hhADelRes.json()) as {
      deleted: { expenses: string[] };
      deltas: { expenses: { records: unknown[]; deletedIds: string[] } };
    };
    expect(hhADelBody.deleted.expenses.sort()).toEqual(['exp-a1', 'exp-a2']);
    expect(hhADelBody.deltas.expenses.records).toHaveLength(0);
    expect(hhADelBody.deltas.expenses.deletedIds.sort()).toEqual(['exp-a1', 'exp-a2']);
  });

  it('preserves TripWaypoint time, anchorExpenseId, and anchorPosition plus wheel positions across POST /api/sync without schema changes', async () => {
    const pinHash = await sha256Hex('1234');
    const { db, state } = createSyncMockD1([{ id: 'hh-a', name: 'Sweet Family Garage', pinHash }]);

    const syncRes = await syncPost(
      makeCtx(
        makePostRequest(
          {
            changes: {
              vehicles: [
                {
                  id: 'veh-a1',
                  name: '2024 Tacoma',
                  year: 2024,
                  make: 'Toyota',
                  model: 'Tacoma',
                  fuelType: 'Regular',
                  initialOdometer: 10000,
                },
                {
                  id: 'trl-a1',
                  name: 'Escape 17B',
                  year: 2020,
                  make: 'Escape',
                  model: '17B',
                  vehicleType: 'trailer',
                  fuelType: 'Regular',
                  initialOdometer: 1000,
                },
              ],
              trips: [
                {
                  id: 'trip-h3',
                  vehicleId: 'veh-a1',
                  trailerId: 'trl-a1',
                  name: 'Bow Valley Run',
                  category: 'towing',
                  status: 'completed',
                  startDate: '2026-07-01',
                  endDate: '2026-07-04',
                  towing: true,
                  waypointsJson: JSON.stringify([
                    {
                      id: 'wp-1',
                      name: 'Lake Louise',
                      date: '2026-07-01',
                      time: '14:35',
                      odometer: 10250,
                      anchorExpenseId: 'exp-fuel-1',
                      anchorPosition: 'after',
                    },
                    {
                      id: 'wp-2',
                      name: 'Field Invalid Anchor',
                      date: '2026-07-02',
                      time: '99:99',
                      anchorExpenseId: 'bad',
                      anchorPosition: 'middle',
                    },
                  ]),
                },
              ],
              expenses: [
                {
                  id: 'exp-maint-pos',
                  vehicleId: 'veh-a1',
                  date: '2026-07-03',
                  type: 'maintenance',
                  subCategory: 'Brakes · Brake Pads',
                  positions: ['RR', 'RL'],
                  odometer: 10400,
                  totalCost: 420,
                  currency: 'CAD',
                  vendor: 'Alpine Brakes',
                  lineItems: [
                    {
                      id: 'li-1',
                      label: 'Rear Ceramic Pads',
                      amount: 260,
                      subCategory: 'Brakes · Brake Pads',
                      positions: ['RR', 'RL', 'BAD_TOKEN'],
                    },
                    {
                      id: 'li-2',
                      label: 'Shop Supplies',
                      amount: 40,
                      positions: [],
                    },
                  ],
                },
                {
                  id: 'exp-trl-single',
                  vehicleId: 'trl-a1',
                  date: '2026-07-04',
                  type: 'maintenance',
                  subCategory: 'Brakes & Hubs · Assemblies (Left)',
                  positions: ['FL'],
                  odometer: 1500,
                  totalCost: 310,
                  currency: 'CAD',
                  vendor: 'Trailer Depot',
                },
                {
                  id: 'exp-legacy-atf',
                  vehicleId: 'veh-a1',
                  date: '2026-07-05',
                  type: 'maintenance',
                  subCategory: 'Powertrain & Engine · Fluid (ATF)',
                  odometer: 10450,
                  totalCost: 180,
                  currency: 'CAD',
                  vendor: 'Dealer',
                },
              ],
            },
          },
          '1234'
        ),
        db
      )
    );

    expect(syncRes.status).toBe(200);
    const body = (await syncRes.json()) as {
      deltas: {
        trips: { records: Array<{ id: string; waypointsJson?: string }> };
        expenses: {
          records: Array<{
            id: string;
            subCategory?: string;
            positions?: string[];
            lineItems?: Array<{ id: string; positions?: string[] }>;
          }>;
        };
      };
    };

    const syncedTrip = body.deltas.trips.records.find((t) => t.id === 'trip-h3');
    expect(syncedTrip?.waypointsJson).toBeDefined();
    const waypoints = JSON.parse(syncedTrip!.waypointsJson!) as Array<Record<string, unknown>>;
    expect(waypoints[0]).toMatchObject({
      id: 'wp-1',
      time: '14:35',
      anchorExpenseId: 'exp-fuel-1',
      anchorPosition: 'after',
    });
    expect(waypoints[1].time).toBeUndefined();
    expect(waypoints[1].anchorExpenseId).toBeUndefined();
    expect(waypoints[1].anchorPosition).toBeUndefined();

    const maintExp = body.deltas.expenses.records.find((e) => e.id === 'exp-maint-pos');
    expect(maintExp?.subCategory).toBe('Brakes · Brake Pads (Rear: RL, RR)');
    expect(maintExp?.positions).toEqual(['RL', 'RR']);
    expect(maintExp?.lineItems?.[0].positions).toEqual(['RL', 'RR']);
    expect(maintExp?.lineItems?.[1].positions).toBeUndefined();

    // Preserves single-axle trailer formatting `(Left)` without rewriting to FL
    const singleAxleExp = body.deltas.expenses.records.find((e) => e.id === 'exp-trl-single');
    expect(singleAxleExp?.subCategory).toBe('Brakes & Hubs · Assemblies (Left)');
    expect(singleAxleExp?.positions).toEqual(['FL']);
    expect(state.expenses.get('exp-trl-single')?.sub_category).toBe(
      'Brakes & Hubs · Assemblies (Left)'
    );

    // Non-position parenthetical tags like (ATF) do not fabricate wheel positions
    const legacyAtfExp = body.deltas.expenses.records.find((e) => e.id === 'exp-legacy-atf');
    expect(legacyAtfExp?.positions).toBeUndefined();
  });
});
