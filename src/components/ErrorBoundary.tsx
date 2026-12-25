import React from 'react';

interface State {
  hasError: boolean;
}

export class ErrorBoundary extends React.Component<{ children: React.ReactNode }, State> {
  state: State = { hasError: false };

  static getDerivedStateFromError(): State {
    return { hasError: true };
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-ivory flex items-center justify-center p-6">
          <div className="max-w-md w-full rounded-2xl border border-stonewarm bg-white p-8 text-center shadow-sm">
            <div className="w-12 h-12 rounded-full bg-sand text-rosewood mx-auto flex items-center justify-center mb-4">
              <i className="fa-solid fa-triangle-exclamation text-lg" aria-hidden="true" />
            </div>
            <h1 className="font-display text-2xl font-semibold text-rosewood">Something went wrong</h1>
            <p className="mt-2 text-sm text-stone-600">
              We hit an unexpected issue while loading this page. Please refresh to continue shopping.
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="mt-6 inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-rosewood hover:bg-rosewood-dark text-white text-sm font-semibold transition-colors cursor-pointer"
            >
              <i className="fa-solid fa-rotate-right text-xs" aria-hidden="true" />
              <span>Reload Page</span>
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
