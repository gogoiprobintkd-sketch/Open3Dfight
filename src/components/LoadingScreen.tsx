import type { LoadProgress } from '../game/types';

interface LoadingScreenProps {
  loadState: LoadProgress;
}

export function LoadingScreen({ loadState }: LoadingScreenProps) {
  return (
    <div className="pointer-events-auto absolute inset-0 z-30 flex flex-col items-center justify-center bg-[#0e0c14]/92 px-6">
      <div className="w-full max-w-md text-center">
        <h1 className="font-display text-4xl font-bold tracking-wider text-[#f7eee0]">
          Duskblade Arena
        </h1>
        <p className="mt-2 text-sm text-stone-400">{loadState.status}</p>

        <div className="mt-7 h-2 w-full overflow-hidden bg-stone-800/90">
          <div
            className="h-full bg-amber-500 transition-all duration-200 ease-out"
            style={{ width: `${Math.min(100, Math.max(4, loadState.progress))}%` }}
          />
        </div>

        <div className="mt-3 flex items-center justify-between text-xs text-stone-400 tabular-nums">
          <span>Preparing courtyard & fighters</span>
          <span>{Math.round(loadState.progress)}%</span>
        </div>
      </div>
    </div>
  );
}
