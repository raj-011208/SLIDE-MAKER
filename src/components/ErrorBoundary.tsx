import React from 'react';

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    let display = error.message || 'An unexpected error occurred.';
    try {
      const parsed = JSON.parse(error.message) as { error?: string; operationType?: string };
      if (parsed && parsed.error) {
        display = `Cloud sync notice (${parsed.operationType || 'operation'}): ${parsed.error}`;
      }
    } catch {
      // Plain text error
    }
    return { hasError: true, message: display };
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-slate-50 dark:bg-slate-950 flex items-center justify-center p-6">
          <div className="max-w-lg w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-8 shadow-sm">
            <h1 className="text-xl font-bold text-slate-900 dark:text-slate-100">Something needs attention</h1>
            <p className="mt-2 text-sm text-slate-600 dark:text-slate-400 leading-relaxed">{this.state.message}</p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="mt-6 px-4 py-2 bg-indigo-700 dark:bg-indigo-600 text-white text-sm font-medium rounded-lg hover:bg-indigo-800 dark:hover:bg-indigo-500 transition-colors cursor-pointer"
            >
              Reload SLIDE MAKER
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
