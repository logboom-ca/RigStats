import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  clearStaleServiceWorkersAndWorkboxCaches,
  isChunkLoadError,
} from './ErrorBoundary';

describe('ErrorBoundary PWA chunk recovery', () => {
  const originalNavigator = globalThis.navigator;
  const originalCaches = globalThis.caches;

  afterEach(() => {
    vi.restoreAllMocks();
    Object.defineProperty(globalThis, 'navigator', {
      value: originalNavigator,
      configurable: true,
      writable: true,
    });
    Object.defineProperty(globalThis, 'caches', {
      value: originalCaches,
      configurable: true,
      writable: true,
    });
  });

  it('detects dynamic import and chunk load errors', () => {
    expect(isChunkLoadError(new Error('Failed to fetch dynamically imported module: /assets/foo.js'))).toBe(true);
    expect(isChunkLoadError(new Error('Loading chunk 42 failed.'))).toBe(true);
    expect(isChunkLoadError(new Error('Regular runtime error'))).toBe(false);
  });

  it('unregisters active service workers and deletes only workbox-* caches', async () => {
    const unregisterA = vi.fn().mockResolvedValue(true);
    const unregisterB = vi.fn().mockResolvedValue(true);
    const getRegistrations = vi.fn().mockResolvedValue([
      { unregister: unregisterA },
      { unregister: unregisterB },
    ]);

    const deleteCache = vi.fn().mockResolvedValue(true);
    const keys = vi.fn().mockResolvedValue([
      'workbox-precache-v2-https://rigstats.pages.dev/',
      'workbox-runtime',
      'google-fonts-cache',
      'custom-user-cache',
    ]);

    Object.defineProperty(globalThis, 'navigator', {
      value: { serviceWorker: { getRegistrations } },
      configurable: true,
      writable: true,
    });
    Object.defineProperty(globalThis, 'caches', {
      value: { keys, delete: deleteCache },
      configurable: true,
      writable: true,
    });

    await clearStaleServiceWorkersAndWorkboxCaches();

    expect(getRegistrations).toHaveBeenCalledTimes(1);
    expect(unregisterA).toHaveBeenCalledTimes(1);
    expect(unregisterB).toHaveBeenCalledTimes(1);
    expect(keys).toHaveBeenCalledTimes(1);
    expect(deleteCache).toHaveBeenCalledTimes(2);
    expect(deleteCache).toHaveBeenCalledWith('workbox-precache-v2-https://rigstats.pages.dev/');
    expect(deleteCache).toHaveBeenCalledWith('workbox-runtime');
    expect(deleteCache).not.toHaveBeenCalledWith('google-fonts-cache');
    expect(deleteCache).not.toHaveBeenCalledWith('custom-user-cache');
  });

  it('resolves cleanly even if serviceWorker or caches APIs reject', async () => {
    Object.defineProperty(globalThis, 'navigator', {
      value: {
        serviceWorker: {
          getRegistrations: vi.fn().mockRejectedValue(new Error('SW unavailable')),
        },
      },
      configurable: true,
      writable: true,
    });
    Object.defineProperty(globalThis, 'caches', {
      value: {
        keys: vi.fn().mockRejectedValue(new Error('CacheStorage blocked')),
        delete: vi.fn(),
      },
      configurable: true,
      writable: true,
    });

    await expect(clearStaleServiceWorkersAndWorkboxCaches()).resolves.toBeUndefined();
  });
});
