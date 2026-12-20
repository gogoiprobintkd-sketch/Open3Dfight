import { RotateCcw, Users, Home } from 'lucide-react';
import type { GameMode, HudSnapshot } from '../game/types';

interface ResultScreenProps {
  snapshot: HudSnapshot;
  mode: GameMode;
  onRematch: () => void;
  onCharacterSelect: () => void;
  onTitle: () => void;
}

export function ResultScreen({
  snapshot,
  mode,
  onRematch,
  onCharacterSelect,
  onTitle,
}: ResultScreenProps) {
  const { winnerIndex, p1, p2 } = snapshot;
  const winnerLabel =
    winnerIndex === 0
      ? `Player 1 Wins`
      : winnerIndex === 1
      ? mode === 'cpu'
        ? 'Computer Wins'
        : 'Player 2 Wins'
      : 'Draw';
  const winnerName = winnerIndex === 0 ? p1.name : winnerIndex === 1 ? p2.name : 'No Contest';

  return (
    <div className="pointer-events-auto absolute inset-0 z-30 flex items-center justify-center bg-[#0c0a12]/80 p-6">
      <div className="w-full max-w-lg border border-amber-300/40 bg-[#15111f] p-8 text-center">
        <div className="font-hud text-sm font-bold tracking-widest text-amber-300 uppercase">
          {winnerLabel}
        </div>
        <h2 className="mt-1 font-display text-4xl font-bold tracking-wider text-[#fbf2e2] sm:text-5xl">
          {winnerName}
        </h2>

        <div className="mt-4 font-hud text-3xl font-extrabold tracking-widest text-stone-200 tabular-nums">
          {p1.roundWins} — {p2.roundWins}
        </div>

        {/* Simple, honest match stats */}
        <div className="mt-6 grid grid-cols-2 gap-4 border-y border-stone-800 py-4 text-xs tabular-nums">
          <div className="space-y-1 text-left">
            <div className="font-hud text-sm font-bold text-amber-300 uppercase">
              P1 · {p1.name}
            </div>
            <div className="text-stone-300">Damage dealt: {p1.totalDamageDealt}</div>
            <div className="text-stone-300">Max combo: {p1.maxCombo} hits</div>
          </div>
          <div className="space-y-1 text-right">
            <div className="font-hud text-sm font-bold text-sky-300 uppercase">
              {mode === 'cpu' ? 'CPU' : 'P2'} · {p2.name}
            </div>
            <div className="text-stone-300">Damage dealt: {p2.totalDamageDealt}</div>
            <div className="text-stone-300">Max combo: {p2.maxCombo} hits</div>
          </div>
        </div>

        <div className="mt-6 flex flex-col gap-3">
          <button
            type="button"
            onClick={onRematch}
            className="flex items-center justify-center gap-2 border border-amber-300/80 bg-amber-500 py-3 font-hud text-xl font-extrabold tracking-widest text-[#14101a] uppercase transition-colors hover:bg-amber-400"
          >
            <RotateCcw className="h-4 w-4" />
            <span>Rematch</span>
          </button>
          <div className="grid grid-cols-2 gap-3">
            <button
              type="button"
              onClick={onCharacterSelect}
              className="flex items-center justify-center gap-2 border border-stone-600 bg-[#1c1727] py-2.5 text-sm font-semibold text-stone-200 transition-colors hover:border-amber-300/55 hover:text-white"
            >
              <Users className="h-4 w-4" />
              <span>Select Fighters</span>
            </button>
            <button
              type="button"
              onClick={onTitle}
              className="flex items-center justify-center gap-2 border border-stone-600 bg-[#1c1727] py-2.5 text-sm font-semibold text-stone-200 transition-colors hover:border-amber-300/55 hover:text-white"
            >
              <Home className="h-4 w-4" />
              <span>Title</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
