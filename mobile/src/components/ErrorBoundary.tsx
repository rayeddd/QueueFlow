import { Component, type ErrorInfo, type ReactNode } from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';
import { QueueFlowLogo } from './brand/QueueFlowLogo';

export interface ErrorBoundaryProps {
  children: ReactNode;
  onReset?: () => void;
  onError?: (errorName: string) => void;
}

interface ErrorBoundaryState {
  hasError: boolean;
}

/**
 * Root React ErrorBoundary for the mobile Capacitor application.
 * Catches unexpected render crashes, reports a sanitized error name without leaking secrets
 * or stack traces, and offers an in-app recovery action.
 */
export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  constructor(props: ErrorBoundaryProps) {
    super(props);
    this.state = { hasError: false };
  }

  static getDerivedStateFromError(): ErrorBoundaryState {
    return { hasError: true };
  }

  componentDidCatch(error: Error, _errorInfo: ErrorInfo): void {
    const safeName = error?.name || 'Error';
    console.error('[QueueFlow Mobile] UI ErrorBoundary caught error:', { name: safeName });
    this.props.onError?.(safeName);
  }

  private handleReset = (): void => {
    this.setState({ hasError: false });
    this.props.onReset?.();
  };

  render(): ReactNode {
    if (!this.state.hasError) {
      return this.props.children;
    }

    return (
      <div
        role="alert"
        data-testid="mobile-error-boundary"
        className="min-h-screen bg-[#0B0A1A] text-slate-100 flex flex-col items-center justify-center px-6 py-12 font-sans relative overflow-hidden"
      >
        <div className="fixed inset-0 pointer-events-none overflow-hidden" aria-hidden="true">
          <div className="absolute -top-32 left-1/2 -translate-x-1/2 w-[500px] h-[320px] bg-cyan-500/10 rounded-full blur-[120px]" />
          <div className="absolute bottom-1/4 -left-32 w-[380px] h-[380px] bg-indigo-600/10 rounded-full blur-[120px]" />
        </div>

        <div className="relative z-10 max-w-sm w-full rounded-3xl bg-[#131127]/95 backdrop-blur-xl border border-white/10 p-7 text-center shadow-2xl space-y-5">
          <div className="flex justify-center">
            <QueueFlowLogo variant="full" size="md" showTagline={false} />
          </div>

          <div className="w-12 h-12 mx-auto rounded-2xl bg-rose-500/15 border border-rose-500/30 flex items-center justify-center text-rose-400">
            <AlertTriangle className="w-6 h-6" aria-hidden="true" />
          </div>

          <div className="space-y-2">
            <h1 className="text-lg font-bold text-white tracking-tight">
              Something went wrong
            </h1>
            <p className="text-sm text-slate-400 leading-relaxed">
              QueueFlow hit an unexpected screen error. Tap Retry below to reload the view without
              losing your session.
            </p>
          </div>

          <button
            type="button"
            onClick={this.handleReset}
            data-testid="mobile-error-retry-button"
            className="w-full inline-flex items-center justify-center gap-2 min-h-[48px] px-5 py-3 rounded-2xl bg-cyan-500 hover:bg-cyan-400 active:scale-[0.99] text-slate-950 font-semibold text-sm transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400"
          >
            <RotateCcw className="w-4 h-4" aria-hidden="true" />
            <span>Try Again</span>
          </button>
        </div>
      </div>
    );
  }
}
