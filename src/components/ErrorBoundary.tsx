import { Component, type ErrorInfo, type ReactNode } from 'react';

interface Props {
  children: ReactNode;
}

interface State {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends Component<Props, State> {
  public state: State = {
    hasError: false,
    message: '',
  };

  public static getDerivedStateFromError(error: Error): State {
    return {
      hasError: true,
      message: error.message || 'An unexpected rendering error occurred.',
    };
  }

  public componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('Game error boundary caught:', error, info);
  }

  public render(): ReactNode {
    if (this.state.hasError) {
      return (
        <div className="flex h-full w-full items-center justify-center bg-[#0e0c14] p-6 text-[#f5efe6]">
          <div className="max-w-lg border border-amber-400/35 bg-[#171321] p-8">
            <h1 className="font-display text-2xl font-bold tracking-wide text-amber-300">
              Unable to Launch Arena
            </h1>
            <p className="mt-3 text-sm leading-relaxed text-stone-300">
              {this.state.message}
            </p>
            <p className="mt-2 text-xs text-stone-400">
              Ensure WebGL is enabled in your browser and reload the page to retry.
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="mt-6 bg-amber-500 px-5 py-2.5 text-sm font-semibold text-[#14101a] transition-colors hover:bg-amber-400"
            >
              Reload Game
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
