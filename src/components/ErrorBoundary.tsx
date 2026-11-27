import React from 'react';
import { AlertTriangle, RefreshCw } from 'lucide-react';

interface State {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<{ children: React.ReactNode }, State> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error): State {
    return {
      hasError: true,
      message: error.message || 'An unexpected application error occurred.',
    };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo): void {
    console.error('RigStats ErrorBoundary caught:', error, info);
  }

  render() {
    if (this.state.hasError) {
      let friendly = this.state.message;
      try {
        const parsed = JSON.parse(this.state.message);
        if (parsed?.error && parsed?.operationType) {
          friendly = `Cloud sync permission or configuration error during ${parsed.operationType} (${parsed.path || 'database'}): ${parsed.error}`;
        }
      } catch {
        // use raw message
      }

      return (
        <div className="min-h-screen flex items-center justify-center bg-[#EBE7DF] dark:bg-[#181A18] p-6">
          <div className="max-w-md w-full rounded-xl bg-[#F7F5F0] dark:bg-[#242825] border border-[#D4CEC2] dark:border-[#343A35] p-6 space-y-4">
            <div className="flex items-center gap-3 text-[#C96F43]">
              <AlertTriangle className="w-6 h-6 shrink-0" />
              <h1 className="text-lg font-semibold text-[#1A1D1A] dark:text-[#F2EFE9]">
                Something went wrong
              </h1>
            </div>
            <p className="text-sm text-[#555B55] dark:text-[#9FA6A0] leading-relaxed break-words">
              {friendly}
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="inline-flex items-center justify-center gap-2 w-full h-11 rounded-lg bg-[#C96F43] hover:bg-[#B05B32] text-white text-sm font-medium transition-colors"
            >
              <RefreshCw className="w-4 h-4" />
              Reload RigStats
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
