import { describe, expect, it } from 'vitest';
import {
  AuthRateLimiter,
  buildClearSessionCookie,
  buildContentDisposition,
  buildSessionSetCookie,
  detectMagicMimeType,
  hashPinPbkdf2,
  isLegacySha256Hash,
  isPbkdf2Hash,
  parseCookieHeader,
  parseUpdatedAfterParam,
  PBKDF2_ITERATIONS,
  sanitizeFilename,
  SESSION_COOKIE_NAME,
  sha256Hex,
  signSessionToken,
  validateUploadFile,
  verifyPinAgainstHash,
  verifySameOriginHeader,
  verifySessionToken,
} from './_security';

describe('PBKDF2 PIN hashing & zero-downtime legacy SHA-256 verification', () => {
  it('generates unique salted pbkdf2$100000$<salt>$<hash> digests and verifies valid/invalid PINs', async () => {
    const hashA = await hashPinPbkdf2('SweetGarage2026');
    const hashB = await hashPinPbkdf2('SweetGarage2026');

    expect(isPbkdf2Hash(hashA)).toBe(true);
    expect(isLegacySha256Hash(hashA)).toBe(false);
    expect(hashA).not.toBe(hashB); // Random 16-byte salt per hash
    expect(hashA.startsWith(`pbkdf2$${PBKDF2_ITERATIONS}$`)).toBe(true);

    const validResult = await verifyPinAgainstHash('SweetGarage2026', hashA);
    expect(validResult).toEqual({ valid: true, needsUpgrade: false });

    const invalidResult = await verifyPinAgainstHash('WrongPin', hashA);
    expect(invalidResult).toEqual({ valid: false, needsUpgrade: false });
  });

  it('verifies legacy 64-char SHA-256 hashes and flags needsUpgrade=true for transparent D1 migration', async () => {
    const legacyHash = await sha256Hex('SweetFamily1234');
    expect(isLegacySha256Hash(legacyHash)).toBe(true);
    expect(legacyHash).toHaveLength(64);

    const validLegacy = await verifyPinAgainstHash('SweetFamily1234', legacyHash);
    expect(validLegacy).toEqual({ valid: true, needsUpgrade: true });

    const wrongLegacy = await verifyPinAgainstHash('NotThePin', legacyHash);
    expect(wrongLegacy).toEqual({ valid: false, needsUpgrade: false });
  });
});

describe('HMAC-SHA256 signed HttpOnly session cookies', () => {
  const secret = 'test-session-secret-0123456789abcdef';

  it('signs and verifies valid session tokens and rejects tampered or expired tokens', async () => {
    const nowSec = 1_770_000_000;
    const token = await signSessionToken('hh-sweet-garage', secret, nowSec, 3600);

    const valid = await verifySessionToken(token, secret, nowSec + 100);
    expect(valid).toEqual({
      valid: true,
      householdId: 'hh-sweet-garage',
      iat: nowSec,
      exp: nowSec + 3600,
    });

    // Wrong signing secret rejected
    const wrongSecret = await verifySessionToken(token, 'different-secret-9876543210', nowSec + 100);
    expect(wrongSecret.valid).toBe(false);

    // Tampered payload rejected
    const [payloadB64, sigB64] = token.split('.');
    const tamperedPayload = payloadB64.slice(0, -1) + (payloadB64.endsWith('A') ? 'B' : 'A');
    const tampered = await verifySessionToken(`${tamperedPayload}.${sigB64}`, secret, nowSec + 100);
    expect(tampered.valid).toBe(false);

    // Expired token rejected
    const expired = await verifySessionToken(token, secret, nowSec + 3601);
    expect(expired).toEqual({ valid: false, reason: 'expired' });

    // Optional driverName embeds and round-trips inside signed session payload
    const driverToken = await signSessionToken(
      'hh-sweet-garage',
      secret,
      nowSec,
      3600,
      'Michael'
    );
    const driverValid = await verifySessionToken(driverToken, secret, nowSec + 50);
    expect(driverValid).toEqual({
      valid: true,
      householdId: 'hh-sweet-garage',
      driverName: 'Michael',
      iat: nowSec,
      exp: nowSec + 3600,
    });
  });

  it('builds strict HttpOnly Set-Cookie / clear headers and parses Cookie headers', () => {
    const setCookie = buildSessionSetCookie('abc.def', { secure: true, sameSite: 'Strict' });
    expect(setCookie).toContain(`${SESSION_COOKIE_NAME}=abc.def`);
    expect(setCookie).toContain('HttpOnly');
    expect(setCookie).toContain('Secure');
    expect(setCookie).toContain('SameSite=Strict');
    expect(setCookie).toContain('Path=/');
    expect(setCookie).toContain('Max-Age=2592000');

    const cleared = buildClearSessionCookie({ secure: true, sameSite: 'Strict' });
    expect(cleared).toContain(`${SESSION_COOKIE_NAME}=;`);
    expect(cleared).toContain('Max-Age=0');

    const parsed = parseCookieHeader(`foo=bar; ${SESSION_COOKIE_NAME}=abc.def; theme=dark`);
    expect(parsed[SESSION_COOKIE_NAME]).toBe('abc.def');
  });

  it('enforces same-origin validation on cookie-authenticated write methods', () => {
    expect(verifySameOriginHeader('GET', 'https://evil.example', 'rigstats.pages.dev')).toBe(true);
    expect(verifySameOriginHeader('POST', 'https://rigstats.pages.dev', 'rigstats.pages.dev')).toBe(
      true
    );
    expect(verifySameOriginHeader('POST', 'https://evil.example', 'rigstats.pages.dev')).toBe(
      false
    );
  });
});

describe('Per-IP auth rate limiter (429 backoff)', () => {
  it('locks out after max failures and resets cleanly on success', () => {
    const limiter = new AuthRateLimiter({ maxFailures: 3, baseLockoutMs: 30_000 });
    const t0 = 1_000_000;

    expect(limiter.recordFailure('1.2.3.4', t0).blocked).toBe(false);
    expect(limiter.recordFailure('1.2.3.4', t0 + 100).blocked).toBe(false);
    const third = limiter.recordFailure('1.2.3.4', t0 + 200);
    expect(third.blocked).toBe(true);
    expect(third.retryAfterSec).toBe(30);

    expect(limiter.check('1.2.3.4', t0 + 10_000).blocked).toBe(true);
    expect(limiter.check('1.2.3.4', t0 + 35_000).blocked).toBe(false);

    limiter.recordSuccess('1.2.3.4');
    expect(limiter.check('1.2.3.4', t0 + 1000).blocked).toBe(false);
  });
});

describe('Upload magic-byte validation, filename sanitization & delta-sync timestamps', () => {
  it('validates genuine media signatures and rejects spoofed MIME types', () => {
    const jpegBytes = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]);
    const pngBytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    const pdfBytes = new TextEncoder().encode('%PDF-1.7\n...');
    const htmlBytes = new TextEncoder().encode('<html><script>alert(1)</script></html>');
    const heicBytes = new Uint8Array([
      0x00, 0x00, 0x00, 0x18, 0x66, 0x74, 0x79, 0x70, 0x68, 0x65, 0x69, 0x63,
    ]);

    expect(detectMagicMimeType(jpegBytes)).toBe('image/jpeg');
    expect(detectMagicMimeType(pngBytes)).toBe('image/png');
    expect(detectMagicMimeType(pdfBytes)).toBe('application/pdf');
    expect(detectMagicMimeType(heicBytes)).toBe('image/heic');
    expect(detectMagicMimeType(htmlBytes)).toBeNull();

    expect(validateUploadFile('image/jpeg', jpegBytes).valid).toBe(true);
    expect(validateUploadFile('application/pdf', pdfBytes).valid).toBe(true);
    // Spoofed HTML uploaded as image/jpeg MUST be rejected
    expect(validateUploadFile('image/jpeg', htmlBytes).valid).toBe(false);
    // Disallowed SVG / HTML MIME MUST be rejected
    expect(validateUploadFile('image/svg+xml', htmlBytes).valid).toBe(false);
  });

  it('sanitizes dangerous filenames and builds safe Content-Disposition headers', () => {
    expect(sanitizeFilename('../../etc/passwd";\r\n.jpg', 'jpg')).toBe('passwd.jpg');
    expect(sanitizeFilename('...hidden', 'pdf')).toBe('hidden');
    expect(sanitizeFilename('', 'png')).toBe('attachment.png');

    expect(buildContentDisposition('image/jpeg', 'receipt "1".jpg')).toBe(
      'inline; filename="receipt 1.jpg"'
    );
    expect(buildContentDisposition('image/heic', 'photo.heic')).toBe(
      'attachment; filename="photo.heic"'
    );
  });

  it('validates optional updatedAfter ISO-8601 delta-sync timestamps', () => {
    expect(parseUpdatedAfterParam(null)).toEqual({ valid: true, value: null });
    expect(parseUpdatedAfterParam('2026-05-01T12:30:00.000Z')).toEqual({
      valid: true,
      value: '2026-05-01T12:30:00.000Z',
    });
    expect(parseUpdatedAfterParam('not-a-date').valid).toBe(false);
    expect(parseUpdatedAfterParam('2026-05-01').valid).toBe(false);
  });
});
