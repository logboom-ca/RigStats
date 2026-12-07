import React from 'react';
import { AlertTriangle, RefreshCw } from 'lucide-react';

interface Props {
  children: React.ReactNode;
  compact?: boolean;
  resetKey?: string | number;
}

interface State {
  hasError: boolean;
  isChunkError: boolean;
  isReloading: boolean;
  message: string;
}

export function isChunkLoadError(error: Error): boolean {
  const msg = `${error.name || ''} ${error.message || ''}`.toLowerCase();
  return (
    msg.includes('chunkloaderror') ||
    msg.includes('loading chunk') ||
    msg.includes('failed to fetch dynamically imported module') ||
    msg.includes('importing a module script failed') ||
    msg.includes('error loading dynamically imported module') ||
    msg.includes('unable to preload css')
  );
}

/**
 * Unregisters any active service workers and clears Workbox precache/runtime
 * caches (`workbox-*`) without touching IndexedDB so a subsequent reload
 * fetches fresh HTML and hashed asset chunks cleanly.
 */
export async function clearStaleServiceWorkersAndWorkboxCaches(
  timeoutMs = 2500,
): Promise<void> {
  const cleanupTasks: Promise<unknown>[] = [];

  if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator && navigator.serviceWorker) {
    cleanupTasks.push(
      navigator.serviceWorker
        .getRegistrations()
        .then((registrations) =>
          Promise.allSettled(registrations.map((registration) => registration.unregister())),
        )
        .catch(() => {
          // Ignore service worker API failures and proceed to reload
        }),
    );
  }

  if (typeof caches !== 'undefined' && typeof caches.keys === 'function') {
    cleanupTasks.push(
      caches
        .keys()
        .then((cacheNames) =>
          Promise.allSettled(
            cacheNames
              .filter((name) => name.startsWith('workbox-'))
              .map((name) => caches.delete(name)),
          ),
        )
        .catch(() => {
          // Ignore Cache Storage API failures and proceed to reload
        }),
    );
  }

  if (cleanupTasks.length === 0) return;

  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    await Promise.race([
      Promise.allSettled(cleanupTasks),
      new Promise<void>((resolve) => {
        timer = setTimeout(resolve, timeoutMs);
      }),
    ]);
  } finally {
    if (timer !== undefined) {
      clearTimeout(timer);
    }
  }
}

export class ErrorBoundary extends React.Component<Props, State> {
  constructor(props: Props) {
    super(props);
    this.state = { hasError: false, isChunkError: false, isReloading: false, message: '' };
  }

  static getDerivedStateFromError(error: Error): State {
    const chunkErr = isChunkLoadError(error);
    return {
      hasError: true,
      isChunkError: chunkErr,
      isReloading: false,
      message: chunkErr
        ? 'A newer version of RigStats was deployed or this module is not cached offline yet. Reload to load the latest files.'
        : error.message || 'An unexpected application error occurred.',
    };
  }

  componentDidUpdate(prevProps: Props): void {
    if (this.state.hasError && prevProps.resetKey !== this.props.resetKey) {
      this.setState({ hasError: false, isChunkError: false, isReloading: false, message: '' });
    }
  }

  componentDidCatch(error: Error, info: React.ErrorInfo): void {
    console.error('RigStats ErrorBoundary caught:', error, info);
  }

  handleReload = async (): Promise<void> => {
    if (this.state.isReloading) return;

    if (!this.state.isChunkError) {
      window.location.reload();
      return;
    }

    this.setState({ isReloading: true });
    try {
      await clearStaleServiceWorkersAndWorkboxCaches();
    } finally {
      window.location.reload();
    }
  };

  render() {
    if (this.state.hasError) {
      const friendly = this.state.message || 'An unexpected application error occurred.';
      const heading = this.state.isChunkError ? 'App update available' : 'Something went wrong';
      const actionLabel = this.state.isReloading
        ? 'Updating…'
        : this.state.isChunkError
          ? 'Reload to update'
          : 'Reload RigStats';

      const card = (
        <div className="max-w-md w-full rounded-xl bg-[#F7F5F0] dark:bg-[#242825] border border-[#D4CEC2] dark:border-[#343A35] p-6 space-y-4">
          <div className="flex items-center gap-3 text-[#C96F43]">
            <AlertTriangle className="w-6 h-6 shrink-0" />
            <h1 className="text-lg font-semibold text-[#1A1D1A] dark:text-[#F2EFE9]">{heading}</h1>
          </div>
          <p className="text-sm text-[#555B55] dark:text-[#9FA6A0] leading-relaxed break-words">
            {friendly}
          </p>
          <button
            type="button"
            disabled={this.state.isReloading}
            onClick={() => void this.handleReload()}
            className="inline-flex items-center justify-center gap-2 w-full h-11 rounded-lg bg-[#C96F43] hover:bg-[#B05B32] disabled:opacity-70 text-white text-sm font-medium transition-colors"
          >
            <RefreshCw className={`w-4 h-4 ${this.state.isReloading ? 'animate-spin' : ''}`} />
            {actionLabel}
          </button>
        </div>
      );

      if (this.props.compact) {
        return <div className="py-12 flex items-center justify-center px-4">{card}</div>;
      }

      return (
        <div className="min-h-screen flex items-center justify-center bg-[#EBE7DF] dark:bg-[#181A18] p-6">
          {card}
        </div>
      );
    }

    return this.props.children;
  }
}
