export interface D1PreparedStatement {
  bind(...values: unknown[]): D1PreparedStatement;
  first<T = Record<string, unknown>>(colName?: string): Promise<T | null>;
  all<T = Record<string, unknown>>(): Promise<{ results: T[]; success: boolean }>;
  run(): Promise<{ success: boolean; meta?: Record<string, unknown> }>;
}

export interface D1Database {
  prepare(query: string): D1PreparedStatement;
  batch<T = unknown>(statements: D1PreparedStatement[]): Promise<T[]>;
}

export interface R2HTTPMetadata {
  contentType?: string;
  contentDisposition?: string;
  cacheControl?: string;
}

export interface R2ObjectBody {
  key: string;
  size: number;
  etag: string;
  httpMetadata?: R2HTTPMetadata;
  body: ReadableStream<Uint8Array>;
  arrayBuffer(): Promise<ArrayBuffer>;
}

export interface R2Bucket {
  get(key: string): Promise<R2ObjectBody | null>;
  put(
    key: string,
    value: ReadableStream<Uint8Array> | ArrayBuffer | ArrayBufferView | string | Blob,
    options?: { httpMetadata?: R2HTTPMetadata }
  ): Promise<unknown>;
  delete(keys: string | string[]): Promise<void>;
}

export interface Env {
  DB?: D1Database;
  RECEIPTS_BUCKET?: R2Bucket;
  GEMINI_API_KEY?: string;
  GEMINI_MODEL?: string;
  SESSION_SECRET?: string;
}

export interface PagesContext {
  request: Request;
  env: Env;
  params: Record<string, string | string[]>;
  waitUntil(promise: Promise<unknown>): void;
  next?: () => Promise<Response>;
}

export type SyncEntityKind =
  | 'vehicle'
  | 'trip'
  | 'expense'
  | 'tireSet'
  | 'tireEvent'
  | 'maintenancePlan'
  | 'vehicleIssue'
  | 'checklistTemplate'
  | 'checklistRun'
  | 'wearItem'
  | 'partInventory';

export interface SyncConflictRecord {
  id: string;
  entityType: SyncEntityKind;
  localVersion: number;
  serverVersion: number;
  localRecord: Record<string, unknown>;
  serverRecord: Record<string, unknown>;
}
