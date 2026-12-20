import { ArrowLeft, Volume2, VolumeX } from 'lucide-react';
import { FIGHTER_ORDER, FIGHTERS } from '../game/fighters';
import type { Difficulty, FighterId, GameMode } from '../game/types';

interface CharacterSelectProps {
  mode: GameMode;
  difficulty: Difficulty;
  p1Fighter: FighterId;
  p2Fighter: FighterId;
  muted: boolean;
  onSelectP1: (id: FighterId) => void;
  onSelectP2: (id: FighterId) => void;
  onBack: () => void;
  onFight: () => void;
  onToggleMute: () => void;
}

export function CharacterSelect({
  mode,
  difficulty,
  p1Fighter,
  p2Fighter,
  muted,
  onSelectP1,
  onSelectP2,
  onBack,
  onFight,
  onToggleMute,
}: CharacterSelectProps) {
  const isMirror = p1Fighter === p2Fighter;
  const p1Cfg = FIGHTERS[p1Fighter];
  const p2Cfg = FIGHTERS[p2Fighter];

  return (
    <div className="pointer-events-auto absolute inset-0 z-20 flex flex-col justify-between overflow-y-auto bg-[#0e0c14]/92 px-6 py-5 md:px-10 md:py-6">
      {/* Header */}
      <div className="mx-auto flex w-full max-w-6xl items-center justify-between gap-4">
        <button
          type="button"
          onClick={onBack}
          className="flex items-center gap-2 text-sm text-stone-300 transition-colors hover:text-amber-300 whitespace-nowrap shrink-0"
        >
          <ArrowLeft className="h-4 w-4" />
          <span>Back</span>
        </button>

        <div className="text-center">
          <h2 className="font-display text-2xl font-bold tracking-wider text-[#f9f0e1] md:text-3xl">
            Select Fighters
          </h2>
          <p className="mt-0.5 text-xs text-stone-400">
            {mode === 'cpu' ? `Player vs Computer · ${difficulty[0].toUpperCase()}${difficulty.slice(1)}` : '2 Players Local · Same Keyboard'}
            {isMirror ? ' · Mirror match uses alternate color tint' : ''}
          </p>
        </div>

        <button
          type="button"
          onClick={onToggleMute}
          aria-label={muted ? 'Unmute audio' : 'Mute audio'}
          className="flex items-center gap-2 border border-amber-300/25 bg-[#181423] px-3 py-1.5 text-xs text-stone-200 hover:border-amber-300/55 whitespace-nowrap shrink-0"
        >
          {muted ? <VolumeX className="h-4 w-4 text-stone-400" /> : <Volume2 className="h-4 w-4 text-amber-400" />}
          <span>{muted ? 'Muted' : 'Audio'}</span>
        </button>
      </div>

      {/* Main 3-fighter roster */}
      <div className="mx-auto my-4 grid w-full max-w-6xl grid-cols-1 gap-4 md:grid-cols-3">
        {FIGHTER_ORDER.map((id) => {
          const f = FIGHTERS[id];
          const p1Picked = p1Fighter === id;
          const p2Picked = p2Fighter === id;

          return (
            <div
              key={id}
              className={`flex flex-col justify-between border bg-[#15111f] p-5 transition-colors ${
                p1Picked && p2Picked
                  ? 'border-amber-400'
                  : p1Picked
                  ? 'border-amber-400/80'
                  : p2Picked
                  ? 'border-sky-400/80'
                  : 'border-stone-700/75'
              }`}
            >
              <div>
                <div className="flex items-baseline justify-between gap-2">
                  <h3 className="font-display text-xl font-bold text-[#fbf2e2]">{f.name}</h3>
                  <span className="text-xs text-stone-400">{f.archetype}</span>
                </div>

                {/* Color swatch line */}
                <div className="mt-2.5 flex items-center gap-3 text-xs text-stone-300">
                  <span className="flex items-center gap-1.5">
                    <span
                      className="inline-block h-2.5 w-5"
                      style={{ backgroundColor: f.tint.hexPrimary }}
                    />
                    <span
                      className="inline-block h-2.5 w-2.5"
                      style={{ backgroundColor: f.tint.hexAccent }}
                    />
                    <span className="text-stone-400">Primary</span>
                  </span>
                  <span className="text-stone-600">·</span>
                  <span className="flex items-center gap-1.5">
                    <span
                      className="inline-block h-2.5 w-5"
                      style={{ backgroundColor: f.mirrorTint.hexPrimary }}
                    />
                    <span
                      className="inline-block h-2.5 w-2.5"
                      style={{ backgroundColor: f.mirrorTint.hexAccent }}
                    />
                    <span className="text-stone-400">Mirror</span>
                  </span>
                </div>

                <p className="mt-3 text-xs leading-relaxed text-stone-300">{f.summary}</p>

                {/* Unboxed inline stats */}
                <div className="mt-3 flex flex-wrap items-center gap-x-2.5 gap-y-1 border-y border-stone-800 py-2 text-xs text-stone-200 tabular-nums">
                  <span>{f.statLabels.health}</span>
                  <span className="text-stone-600">·</span>
                  <span>Speed: {f.statLabels.speed}</span>
                  <span className="text-stone-600">·</span>
                  <span>Reach: {f.statLabels.reach}</span>
                </div>

                {/* Signature move list */}
                <div className="mt-3 space-y-1.5 text-xs">
                  {f.moveList.map((m) => (
                    <div key={m.slot} className="flex items-baseline justify-between gap-2">
                      <span className="font-semibold text-amber-200/95">
                        {m.slot}: <span className="font-normal text-stone-200">{m.label}</span>
                      </span>
                      <span className="text-right text-[11px] text-stone-400">{m.note}</span>
                    </div>
                  ))}
                </div>
              </div>

              {/* Explicit P1 / P2 picker buttons */}
              <div className="mt-4 grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => onSelectP1(id)}
                  className={`border py-2 text-xs font-bold tracking-wide uppercase transition-colors ${
                    p1Picked
                      ? 'border-amber-300 bg-amber-500 text-[#14101a]'
                      : 'border-stone-700 bg-[#1d1829] text-stone-300 hover:border-amber-300/60 hover:text-white'
                  }`}
                >
                  {p1Picked ? 'P1 Selected' : 'Pick P1'}
                </button>
                <button
                  type="button"
                  onClick={() => onSelectP2(id)}
                  className={`border py-2 text-xs font-bold tracking-wide uppercase transition-colors ${
                    p2Picked
                      ? 'border-sky-300 bg-sky-500 text-[#0c141d]'
                      : 'border-stone-700 bg-[#1d1829] text-stone-300 hover:border-sky-300/60 hover:text-white'
                  }`}
                >
                  {p2Picked
                    ? mode === 'cpu'
                      ? 'CPU Selected'
                      : 'P2 Selected'
                    : mode === 'cpu'
                    ? 'Pick CPU'
                    : 'Pick P2'}
                </button>
              </div>
            </div>
          );
        })}
      </div>

      {/* On-screen Controls Sheet + Start Fight Bar */}
      <div className="mx-auto w-full max-w-6xl border-t border-stone-800 pt-4">
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-[1fr_1fr_auto] lg:items-center">
          {/* Player 1 controls */}
          <div className="space-y-1.5 text-xs">
            <div className="font-hud text-sm font-bold tracking-wider text-amber-300 uppercase">
              Player 1 — {p1Cfg.name}
            </div>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-stone-300">
              <span className="flex items-center gap-1">
                <span className="keycap">A</span>
                <span className="keycap">D</span> Move
              </span>
              <span className="flex items-center gap-1">
                <span className="keycap">W</span> Jump
              </span>
              <span className="flex items-center gap-1">
                <span className="keycap">S</span> Crouch
              </span>
              <span className="flex items-center gap-1">
                <span className="keycap">Q</span> Hold Block
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-stone-300">
              <span className="flex items-center gap-1">
                <span className="keycap">F</span> Light
              </span>
              <span className="flex items-center gap-1">
                <span className="keycap">G</span> Heavy
              </span>
              <span className="flex items-center gap-1">
                <span className="keycap">H</span> Special
              </span>
              <span className="flex items-center gap-1">
                <span className="keycap">R</span> Super
              </span>
              <span className="text-stone-400">Double-tap back to dodge</span>
            </div>
          </div>

          {/* Player 2 controls */}
          <div className="space-y-1.5 text-xs">
            <div className="font-hud text-sm font-bold tracking-wider text-sky-300 uppercase">
              {mode === 'cpu' ? `Computer (${difficulty}) — ${p2Cfg.name}` : `Player 2 — ${p2Cfg.name}`}
              {isMirror ? ' (Alt Tint)' : ''}
            </div>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-stone-300">
              <span className="flex items-center gap-1">
                <span className="keycap">←</span>
                <span className="keycap">→</span> Move
              </span>
              <span className="flex items-center gap-1">
                <span className="keycap">↑</span> Jump
              </span>
              <span className="flex items-center gap-1">
                <span className="keycap">↓</span> Crouch
              </span>
              <span className="flex items-center gap-1">
                <span className="keycap">O</span> Hold Block
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-stone-300">
              <span className="flex items-center gap-1">
                <span className="keycap">J</span> Light
              </span>
              <span className="flex items-center gap-1">
                <span className="keycap">K</span> Heavy
              </span>
              <span className="flex items-center gap-1">
                <span className="keycap">L</span> Special
              </span>
              <span className="flex items-center gap-1">
                <span className="keycap">U</span> Super
              </span>
              <span className="text-stone-400">Double-tap back to dodge</span>
            </div>
          </div>

          {/* Start Fight */}
          <div className="flex items-center justify-end">
            <button
              type="button"
              onClick={onFight}
              className="min-w-[190px] border border-amber-300/80 bg-amber-500 px-8 py-3.5 font-hud text-2xl font-extrabold tracking-widest text-[#14101a] uppercase transition-colors hover:bg-amber-400"
            >
              Fight
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
