/**
 * Shared security, cryptography, session cookie, rate-limiting, upload signature,
 * and delta-sync helpers for Cloudflare Pages Functions (`functions/api/`).
 *
 * Uses only standard Web Crypto (`globalThis.crypto.subtle`) so it executes
 * identically in Cloudflare Workers, Node 20+, Bun, and Vitest with zero logic drift.
 */

export const PBKDF2_ITERATIONS = 100_000;
export const PBKDF2_SALT_BYTES = 16;
export const PBKDF2_HASH_BYTES = 32;

export const SESSION_COOKIE_NAME = 'rigstats_session';
export const SESSION_MAX_AGE_SECONDS = 2_592_000; // 30 days

export const MAX_RECEIPT_BYTES = 15 * 1024 * 1024; // 15 MB for R2 photos & PDFs
export const MAX_SCAN_BYTES = 8 * 1024 * 1024; // 8 MB for Gemini receipt scanning
export const MAX_VIDEO_BYTES = 25 * 1024 * 1024; // 25 MB for Vehicle Issue snag video clips

export const ALLOWED_RECEIPT_MIME_TYPES: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/jpg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/heic': 'heic',
  'image/heif': 'heif',
  'application/pdf': 'pdf',
};

export const ALLOWED_VIDEO_MIME_TYPES: Record<string, string> = {
  'video/mp4': 'mp4',
  'video/quicktime': 'mov',
  'video/webm': 'webm',
};

export const INLINE_PREVIEW_MIME_TYPES = new Set<string>([
  'image/jpeg',
  'image/png',
  'image/webp',
  'application/pdf',
  'video/mp4',
  'video/webm',
]);

const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder();

// --- Byte & Encoding Helpers ---

export function bytesToHex(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length; i++) {
    out += bytes[i].toString(16).padStart(2, '0');
  }
  return out;
}

export function hexToBytes(hex: string): Uint8Array | null {
  if (!hex || hex.length % 2 !== 0 || !/^[a-fA-F0-9]+$/.test(hex)) {
    return null;
  }
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i++) {
    out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

export function timingSafeEqualBytes(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a[i] ^ b[i];
  }
  return diff === 0;
}

function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function base64UrlToBytes(input: string): Uint8Array | null {
  if (!input || !/^[A-Za-z0-9_-]+$/.test(input)) return null;
  const padded = input + '='.repeat((4 - (input.length % 4)) % 4);
  const base64 = padded.replace(/-/g, '+').replace(/_/g, '/');
  try {
    const binary = atob(base64);
    const out = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      out[i] = binary.charCodeAt(i);
    }
    return out;
  } catch {
    return null;
  }
}

// --- PIN Hashing (PBKDF2-HMAC-SHA256 + Backward-Compatible Legacy SHA-256) ---

export async function sha256Hex(input: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', textEncoder.encode(input));
  return bytesToHex(new Uint8Array(digest));
}

export function isLegacySha256Hash(storedHash: string): boolean {
  return typeof storedHash === 'string' && /^[a-f0-9]{64}$/i.test(storedHash.trim());
}

export function isPbkdf2Hash(storedHash: string): boolean {
  return typeof storedHash === 'string' && storedHash.startsWith('pbkdf2$');
}

async function derivePbkdf2Bytes(
  rawPin: string,
  salt: Uint8Array,
  iterations: number,
  byteLength = PBKDF2_HASH_BYTES
): Promise<Uint8Array> {
  const keyMaterial = await crypto.subtle.importKey(
    'raw',
    textEncoder.encode(rawPin),
    { name: 'PBKDF2' },
    false,
    ['deriveBits']
  );
  const derivedBits = await crypto.subtle.deriveBits(
    {
      name: 'PBKDF2',
      hash: 'SHA-256',
      salt: salt as BufferSource,
      iterations,
    },
    keyMaterial,
    byteLength * 8
  );
  return new Uint8Array(derivedBits);
}

/**
 * Generates a salted PBKDF2-HMAC-SHA256 hash formatted as:
 *   pbkdf2$<iterations>$<hexSalt>$<hexHash>
 */
export async function hashPinPbkdf2(
  rawPin: string,
  iterations = PBKDF2_ITERATIONS,
  providedSalt?: Uint8Array
): Promise<string> {
  const salt = providedSalt ?? crypto.getRandomValues(new Uint8Array(PBKDF2_SALT_BYTES));
  const derived = await derivePbkdf2Bytes(rawPin, salt, iterations, PBKDF2_HASH_BYTES);
  return `pbkdf2$${iterations}$${bytesToHex(salt)}$${bytesToHex(derived)}`;
}

export interface PinVerificationResult {
  valid: boolean;
  needsUpgrade: boolean;
}

/**
 * Verifies a plaintext PIN against either:
 *  - Modern salted PBKDF2 hash (`pbkdf2$<iter>$<hexSalt>$<hexHash>`)
 *  - Legacy 64-character hex SHA-256 hash (returns `needsUpgrade: true` on match)
 */
export async function verifyPinAgainstHash(
  rawPin: string,
  storedHash: string
): Promise<PinVerificationResult> {
  const trimmedHash = (storedHash || '').trim();
  if (!rawPin || !trimmedHash) {
    return { valid: false, needsUpgrade: false };
  }

  if (isPbkdf2Hash(trimmedHash)) {
    const parts = trimmedHash.split('$');
    if (parts.length !== 4 || parts[0] !== 'pbkdf2') {
      return { valid: false, needsUpgrade: false };
    }
    const iterations = Number(parts[1]);
    if (!Number.isInteger(iterations) || iterations < 10_000 || iterations > 1_000_000) {
      return { valid: false, needsUpgrade: false };
    }
    const salt = hexToBytes(parts[2]);
    const expected = hexToBytes(parts[3]);
    if (!salt || !expected || salt.length < 8 || expected.length < 16) {
      return { valid: false, needsUpgrade: false };
    }
    const derived = await derivePbkdf2Bytes(rawPin, salt, iterations, expected.length);
    const valid = timingSafeEqualBytes(derived, expected);
    return {
      valid,
      needsUpgrade: valid && iterations < PBKDF2_ITERATIONS,
    };
  }

  if (isLegacySha256Hash(trimmedHash)) {
    const expectedBytes = hexToBytes(trimmedHash.toLowerCase());
    if (!expectedBytes) return { valid: false, needsUpgrade: false };
    const candidateHex = await sha256Hex(rawPin);
    const candidateBytes = hexToBytes(candidateHex);
    if (!candidateBytes) return { valid: false, needsUpgrade: false };
    const valid = timingSafeEqualBytes(candidateBytes, expectedBytes);
    return { valid, needsUpgrade: valid };
  }

  return { valid: false, needsUpgrade: false };
}

// --- HMAC-SHA256 Signed Session Cookies ---

let ephemeralFallbackSecret: string | null = null;
let loggedFallbackSecretWarning = false;

export function resolveSessionSecret(configuredSecret?: string | null): string {
  const trimmed = typeof configuredSecret === 'string' ? configuredSecret.trim() : '';
  if (trimmed.length >= 16) {
    return trimmed;
  }
  if (!ephemeralFallbackSecret) {
    ephemeralFallbackSecret = bytesToHex(crypto.getRandomValues(new Uint8Array(32)));
  }
  if (!loggedFallbackSecretWarning) {
    loggedFallbackSecretWarning = true;
    const reason =
      trimmed.length === 0
        ? 'SESSION_SECRET is not configured'
        : 'SESSION_SECRET is shorter than 16 characters';
    console.warn(
      `[RigStats Security] ${reason} — using an ephemeral per-isolate signing key (worker restarts will invalidate active sessions). Configure a 32+ byte secret via \`wrangler pages secret put SESSION_SECRET\`.`
    );
  }
  return ephemeralFallbackSecret;
}

async function importHmacKey(secret: string): Promise<CryptoKey> {
  return crypto.subtle.importKey(
    'raw',
    textEncoder.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
}

export interface SessionTokenPayload {
  hid: string;
  drv?: string;
  iat: number;
  exp: number;
}

export async function signSessionToken(
  householdId: string,
  secret: string,
  nowSec = Math.floor(Date.now() / 1000),
  maxAgeSec = SESSION_MAX_AGE_SECONDS,
  driverName?: string
): Promise<string> {
  const cleanDriver =
    typeof driverName === 'string' && driverName.trim()
      ? driverName.trim().slice(0, 80)
      : undefined;
  const payload: SessionTokenPayload = {
    hid: householdId,
    ...(cleanDriver ? { drv: cleanDriver } : {}),
    iat: nowSec,
    exp: nowSec + maxAgeSec,
  };
  const payloadB64 = bytesToBase64Url(textEncoder.encode(JSON.stringify(payload)));
  const key = await importHmacKey(secret);
  const sigBuf = await crypto.subtle.sign('HMAC', key, textEncoder.encode(payloadB64));
  const sigB64 = bytesToBase64Url(new Uint8Array(sigBuf));
  return `${payloadB64}.${sigB64}`;
}

export type SessionVerificationResult =
  | { valid: true; householdId: string; driverName?: string; iat: number; exp: number }
  | { valid: false; reason: string };

export async function verifySessionToken(
  token: string,
  secret: string,
  nowSec = Math.floor(Date.now() / 1000)
): Promise<SessionVerificationResult> {
  if (!token || typeof token !== 'string') {
    return { valid: false, reason: 'missing_token' };
  }
  const dotIdx = token.indexOf('.');
  if (dotIdx <= 0 || dotIdx !== token.lastIndexOf('.')) {
    return { valid: false, reason: 'malformed_token' };
  }

  const payloadB64 = token.slice(0, dotIdx);
  const sigB64 = token.slice(dotIdx + 1);
  const providedSig = base64UrlToBytes(sigB64);
  if (!providedSig) {
    return { valid: false, reason: 'invalid_signature_encoding' };
  }

  const key = await importHmacKey(secret);
  const expectedSigBuf = await crypto.subtle.sign('HMAC', key, textEncoder.encode(payloadB64));
  const expectedSig = new Uint8Array(expectedSigBuf);
  if (!timingSafeEqualBytes(providedSig, expectedSig)) {
    return { valid: false, reason: 'invalid_signature' };
  }

  const payloadBytes = base64UrlToBytes(payloadB64);
  if (!payloadBytes) {
    return { valid: false, reason: 'invalid_payload_encoding' };
  }

  let parsed: Partial<SessionTokenPayload>;
  try {
    parsed = JSON.parse(textDecoder.decode(payloadBytes)) as Partial<SessionTokenPayload>;
  } catch {
    return { valid: false, reason: 'invalid_payload_json' };
  }

  if (
    typeof parsed.hid !== 'string' ||
    !parsed.hid ||
    typeof parsed.exp !== 'number' ||
    typeof parsed.iat !== 'number'
  ) {
    return { valid: false, reason: 'invalid_payload_claims' };
  }

  if (parsed.exp <= nowSec) {
    return { valid: false, reason: 'expired' };
  }

  const driverName =
    typeof parsed.drv === 'string' && parsed.drv.trim()
      ? parsed.drv.trim().slice(0, 80)
      : undefined;

  return {
    valid: true,
    householdId: parsed.hid,
    ...(driverName ? { driverName } : {}),
    iat: parsed.iat,
    exp: parsed.exp,
  };
}

export function parseCookieHeader(cookieHeader: string | null | undefined): Record<string, string> {
  const result: Record<string, string> = {};
  if (!cookieHeader) return result;
  const pairs = cookieHeader.split(';');
  for (const pair of pairs) {
    const eqIdx = pair.indexOf('=');
    if (eqIdx <= 0) continue;
    const key = pair.slice(0, eqIdx).trim();
    const val = pair.slice(eqIdx + 1).trim();
    if (key) {
      result[key] = val;
    }
  }
  return result;
}

export interface SessionCookieOptions {
  secure?: boolean;
  sameSite?: 'Strict' | 'Lax' | 'None';
  partitioned?: boolean;
  maxAge?: number;
}

export function buildSessionSetCookie(
  token: string,
  options: SessionCookieOptions = {}
): string {
  const secure = options.secure ?? true;
  const sameSite = options.sameSite ?? 'Strict';
  const maxAge = options.maxAge ?? SESSION_MAX_AGE_SECONDS;
  const parts = [
    `${SESSION_COOKIE_NAME}=${token}`,
    'HttpOnly',
    `SameSite=${sameSite}`,
    'Path=/',
    `Max-Age=${maxAge}`,
  ];
  if (secure) parts.push('Secure');
  if (options.partitioned && secure) parts.push('Partitioned');
  return parts.join('; ');
}

export function buildClearSessionCookie(options: SessionCookieOptions = {}): string {
  const secure = options.secure ?? true;
  const sameSite = options.sameSite ?? 'Strict';
  const parts = [
    `${SESSION_COOKIE_NAME}=`,
    'HttpOnly',
    `SameSite=${sameSite}`,
    'Path=/',
    'Max-Age=0',
  ];
  if (secure) parts.push('Secure');
  if (options.partitioned && secure) parts.push('Partitioned');
  return parts.join('; ');
}

/**
 * Verifies same-origin headers for cookie-authenticated state-changing requests
 * (`POST`, `PUT`, `PATCH`, `DELETE`) as defense-in-depth alongside SameSite cookies.
 */
export function verifySameOriginHeader(
  method: string,
  requestOrigin: string | null,
  expectedHost: string | null
): boolean {
  const upper = method.toUpperCase();
  if (upper === 'GET' || upper === 'HEAD' || upper === 'OPTIONS') {
    return true;
  }
  if (!requestOrigin) {
    // Non-browser or same-origin requests without Origin header are allowed when cookie SameSite protects them
    return true;
  }
  if (!expectedHost) return false;
  try {
    const parsedOrigin = new URL(requestOrigin);
    const normalizedExpected = expectedHost.split(',')[0].trim().toLowerCase();
    return parsedOrigin.host.toLowerCase() === normalizedExpected;
  } catch {
    return false;
  }
}

// --- Per-IP Authentication Failure Backoff (429 Too Many Requests) ---

interface FailureRecord {
  failures: number;
  windowStartMs: number;
  lockedUntilMs: number;
}

export class AuthRateLimiter {
  private readonly store = new Map<string, FailureRecord>();
  private readonly maxFailures: number;
  private readonly windowMs: number;
  private readonly baseLockoutMs: number;
  private readonly maxEntries: number;

  constructor(options?: {
    maxFailures?: number;
    windowMs?: number;
    baseLockoutMs?: number;
    maxEntries?: number;
  }) {
    this.maxFailures = options?.maxFailures ?? 5;
    this.windowMs = options?.windowMs ?? 15 * 60 * 1000; // 15 min
    this.baseLockoutMs = options?.baseLockoutMs ?? 60 * 1000; // 60 s base backoff
    this.maxEntries = options?.maxEntries ?? 2000;
  }

  check(ipKey: string, nowMs = Date.now()): { blocked: boolean; retryAfterSec: number } {
    const rec = this.store.get(ipKey);
    if (!rec) return { blocked: false, retryAfterSec: 0 };

    if (nowMs - rec.windowStartMs > this.windowMs && nowMs >= rec.lockedUntilMs) {
      this.store.delete(ipKey);
      return { blocked: false, retryAfterSec: 0 };
    }

    if (rec.lockedUntilMs > nowMs) {
      return {
        blocked: true,
        retryAfterSec: Math.max(1, Math.ceil((rec.lockedUntilMs - nowMs) / 1000)),
      };
    }

    return { blocked: false, retryAfterSec: 0 };
  }

  recordFailure(ipKey: string, nowMs = Date.now()): { blocked: boolean; retryAfterSec: number } {
    if (this.store.size >= this.maxEntries) {
      // Evict oldest entry to cap memory usage
      const firstKey = this.store.keys().next().value;
      if (firstKey !== undefined) this.store.delete(firstKey);
    }

    const existing = this.store.get(ipKey);
    let rec: FailureRecord;
    if (!existing || nowMs - existing.windowStartMs > this.windowMs) {
      rec = { failures: 1, windowStartMs: nowMs, lockedUntilMs: 0 };
    } else {
      rec = { ...existing, failures: existing.failures + 1 };
    }

    if (rec.failures >= this.maxFailures) {
      const exponent = Math.min(4, rec.failures - this.maxFailures);
      const lockoutMs = this.baseLockoutMs * Math.pow(2, exponent);
      rec.lockedUntilMs = nowMs + lockoutMs;
      this.store.set(ipKey, rec);
      return { blocked: true, retryAfterSec: Math.ceil(lockoutMs / 1000) };
    }

    this.store.set(ipKey, rec);
    return { blocked: false, retryAfterSec: 0 };
  }

  recordSuccess(ipKey: string): void {
    this.store.delete(ipKey);
  }
}

// --- Magic-Byte File Signature Inspection & Filename Sanitization ---

function readAscii(bytes: Uint8Array, offset: number, length: number): string {
  if (bytes.length < offset + length) return '';
  let out = '';
  for (let i = 0; i < length; i++) {
    out += String.fromCharCode(bytes[offset + i]);
  }
  return out;
}

const HEIC_BRANDS = new Set([
  'heic',
  'heix',
  'hevc',
  'hevx',
  'mif1',
  'msf1',
  'heim',
  'heis',
  'hevm',
  'hevs',
]);

const MP4_MOV_BRANDS = new Set([
  'isom',
  'iso2',
  'iso5',
  'iso6',
  'mp41',
  'mp42',
  'avc1',
  'M4V ',
  'M4A ',
  'qt  ',
  '3gp4',
  '3gp5',
  'dash',
]);

/**
 * Inspects leading magic bytes (first 16 bytes) and returns a canonical MIME type,
 * or `null` if the signature does not match an allowed media format.
 */
export function detectMagicMimeType(bytes: Uint8Array): string | null {
  if (!bytes || bytes.length < 4) return null;

  // JPEG: FF D8 FF
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return 'image/jpeg';
  }

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    bytes.length >= 8 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  ) {
    return 'image/png';
  }

  // WebP: RIFF....WEBP
  if (
    bytes.length >= 12 &&
    readAscii(bytes, 0, 4) === 'RIFF' &&
    readAscii(bytes, 8, 4) === 'WEBP'
  ) {
    return 'image/webp';
  }

  // PDF: %PDF-
  if (bytes.length >= 5 && readAscii(bytes, 0, 5) === '%PDF-') {
    return 'application/pdf';
  }

  // WebM / Matroska EBML header: 1A 45 DF A3
  if (bytes[0] === 0x1a && bytes[1] === 0x45 && bytes[2] === 0xdf && bytes[3] === 0xa3) {
    return 'video/webm';
  }

  // ISO BMFF (`ftyp` at offset 4) -> HEIC/HEIF or MP4/QuickTime MOV
  if (bytes.length >= 12 && readAscii(bytes, 4, 4) === 'ftyp') {
    const majorBrand = readAscii(bytes, 8, 4);
    if (HEIC_BRANDS.has(majorBrand)) {
      return majorBrand === 'mif1' || majorBrand === 'msf1' ? 'image/heif' : 'image/heic';
    }
    if (MP4_MOV_BRANDS.has(majorBrand)) {
      return majorBrand === 'qt  ' ? 'video/quicktime' : 'video/mp4';
    }
  }

  return null;
}

function areMimeTypesCompatible(declaredNormalized: string, detected: string): boolean {
  if (declaredNormalized === detected) return true;
  // HEIC & HEIF share ISO BMFF container brands across iOS/macOS encoders
  if (
    (declaredNormalized === 'image/heic' || declaredNormalized === 'image/heif') &&
    (detected === 'image/heic' || detected === 'image/heif')
  ) {
    return true;
  }
  // MP4 & QuickTime MOV frequently share ISO BMFF brands
  if (
    (declaredNormalized === 'video/mp4' || declaredNormalized === 'video/quicktime') &&
    (detected === 'video/mp4' || detected === 'video/quicktime')
  ) {
    return true;
  }
  return false;
}

export type UploadValidationResult =
  | { valid: true; normalizedMime: string; ext: string; isVideo: boolean }
  | { valid: false; error: string };

/**
 * Validates both declared Content-Type and leading magic bytes against the explicit allowlist.
 */
export function validateUploadFile(
  declaredMimeRaw: string | undefined | null,
  headerBytes: Uint8Array,
  options?: { allowVideo?: boolean }
): UploadValidationResult {
  const allowVideo = Boolean(options?.allowVideo);
  const declaredLower = (declaredMimeRaw || '').split(';')[0].trim().toLowerCase();
  const normalizedDeclared = declaredLower === 'image/jpg' ? 'image/jpeg' : declaredLower;

  const isAllowedReceipt = Boolean(ALLOWED_RECEIPT_MIME_TYPES[normalizedDeclared]);
  const isAllowedVideo = allowVideo && Boolean(ALLOWED_VIDEO_MIME_TYPES[normalizedDeclared]);

  if (!isAllowedReceipt && !isAllowedVideo) {
    return {
      valid: false,
      error: allowVideo
        ? 'Unsupported media type. Allowed: JPEG, PNG, WebP, HEIC, PDF, MP4, MOV, or WebM.'
        : 'Unsupported media type. Allowed: JPEG, PNG, WebP, HEIC/HEIF, or PDF.',
    };
  }

  const detectedMime = detectMagicMimeType(headerBytes);
  if (!detectedMime || !areMimeTypesCompatible(normalizedDeclared, detectedMime)) {
    return {
      valid: false,
      error: 'File content signature does not match an allowed media type.',
    };
  }

  const ext =
    ALLOWED_RECEIPT_MIME_TYPES[normalizedDeclared] ||
    ALLOWED_VIDEO_MIME_TYPES[normalizedDeclared] ||
    'bin';

  return {
    valid: true,
    normalizedMime: normalizedDeclared,
    ext,
    isVideo: isAllowedVideo,
  };
}

/**
 * Sanitizes an uploaded filename by stripping path segments, quotes, control characters,
 * and unsafe characters before storing metadata or emitting Content-Disposition headers.
 */
export function sanitizeFilename(rawName: string | undefined | null, fallbackExt: string): string {
  const cleanExt = (fallbackExt || 'bin').replace(/[^a-zA-Z0-9]/g, '').slice(0, 10) || 'bin';
  const fallback = `attachment.${cleanExt}`;
  if (!rawName || typeof rawName !== 'string') return fallback;

  // Strip directory paths (both Unix and Windows separators)
  const baseName = rawName.split(/[\\/]/).pop() || '';
  // Remove control chars, quotes, semicolons, backticks, angle brackets, and non-ASCII
  let cleaned = baseName
    .replace(/[\x00-\x1f\x7f"'`;<>|*?]/g, '')
    .replace(/[^a-zA-Z0-9._ -]/g, '_')
    .replace(/\s+/g, ' ')
    .trim();

  // Prevent hidden filenames or path traversal dot segments
  cleaned = cleaned.replace(/^\.+/, '').trim();
  if (!cleaned) return fallback;

  if (cleaned.length > 100) {
    const dotIdx = cleaned.lastIndexOf('.');
    if (dotIdx > 0 && cleaned.length - dotIdx <= 12) {
      const extPart = cleaned.slice(dotIdx);
      cleaned = cleaned.slice(0, 100 - extPart.length).trim() + extPart;
    } else {
      cleaned = cleaned.slice(0, 100).trim();
    }
  }

  return cleaned || fallback;
}

export function buildContentDisposition(mimeType: string, safeFilename: string): string {
  const normalized = (mimeType || '').split(';')[0].trim().toLowerCase();
  const safe = sanitizeFilename(safeFilename, 'bin').replace(/["\\\r\n]/g, '_');
  const dispositionType = INLINE_PREVIEW_MIME_TYPES.has(normalized) ? 'inline' : 'attachment';
  return `${dispositionType}; filename="${safe}"`;
}

// --- Incremental Delta Sync Timestamp Validation ---

const ISO_TIMESTAMP_REGEX =
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?(?:Z|[+-]\d{2}:\d{2})$/;

export function parseUpdatedAfterParam(
  rawValue: string | null | undefined
): { valid: true; value: string | null } | { valid: false; error: string } {
  if (rawValue === null || rawValue === undefined) {
    return { valid: true, value: null };
  }
  const trimmed = rawValue.trim();
  if (!trimmed) {
    return { valid: true, value: null };
  }
  if (!ISO_TIMESTAMP_REGEX.test(trimmed)) {
    return {
      valid: false,
      error: 'updatedAfter must be a valid ISO-8601 timestamp (e.g. 2026-01-01T00:00:00.000Z).',
    };
  }
  const parsedMs = Date.parse(trimmed);
  if (Number.isNaN(parsedMs)) {
    return { valid: false, error: 'updatedAfter is not a valid calendar timestamp.' };
  }
  return { valid: true, value: new Date(parsedMs).toISOString() };
}
