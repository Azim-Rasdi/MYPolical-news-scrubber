import React from 'react';

interface State {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<{ children: React.ReactNode }, State> {
  state: State = { hasError: false, message: '' };

  static getDerivedStateFromError(error: Error): State {
    return { hasError: true, message: error.message || 'An unexpected error occurred.' };
  }

  componentDidCatch(error: Error): void {
    console.error('Application error boundary caught:', error);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen flex items-center justify-center bg-[#f9f7f3] px-6 py-12">
          <div className="max-w-md w-full bg-white border border-[#202020]/15 rounded-[16px] p-8 text-center">
            <h1 className="text-3xl font-bold leading-none tracking-[-0.03em] text-[#202020]">
              Something went wrong
            </h1>
            <p className="mt-3 text-sm text-[#575757] break-words font-mono">
              {this.state.message}
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="mt-6 inline-flex items-center justify-center px-6 py-2.5 min-h-[44px] rounded-full bg-[#ea2804] text-white text-base font-semibold hover:bg-[#c01f00] transition-colors"
            >
              Reload PantauMY
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
