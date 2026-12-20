import { Pause, Volume2, VolumeX } from 'lucide-react';
import { COMBAT_RULES } from '../game/fighters';
import type { HudSnapshot } from '../game/types';

interface FightHudProps {
  snapshot: HudSnapshot;
  fps: number;
  showDebug: boolean;
  muted: boolean;
  onPause: () => void;
  onToggleMute: () => void;
}

function RoundPips({ wins, side }: { wins: number; side: 'left' | 'right' }) {
  const pips = [0, 1];
  return (
    <div className={`flex items-center gap-1.5 ${side === 'right' ? 'flex-row-reverse' : ''}`}>
      {pips.map((i) => {
        const won = i < wins;
        return (
          <span
            key={i}
            className={`inline-block h-3 w-3 rotate-45 border transition-colors ${
              won
                ? side === 'left'
                  ? 'border-amber-200 bg-amber-400'
                  : 'border-sky-200 bg-sky-400'
                : 'border-stone-500/80 bg-[#14101d]/80'
            }`}
          />
        );
      })}
    </div>
  );
}

export function FightHud({
  snapshot,
  fps,
  showDebug,
  muted,
  onPause,
  onToggleMute,
}: FightHudProps) {
  const { p1, p2, timerSeconds, bannerText, bannerSubtext } = snapshot;

  const p1HpPct = Math.max(0, Math.min(100, (p1.health / p1.maxHealth) * 100));
  const p1GhostPct = Math.max(p1HpPct, Math.min(100, (p1.ghostHealth / p1.maxHealth) * 100));
  const p2HpPct = Math.max(0, Math.min(100, (p2.health / p2.maxHealth) * 100));
  const p2GhostPct = Math.max(p2HpPct, Math.min(100, (p2.ghostHealth / p2.maxHealth) * 100));

  const p1SuperReady = p1.meter >= COMBAT_RULES.MAX_METER;
  const p2SuperReady = p2.meter >= COMBAT_RULES.MAX_METER;

  return (
    <div className="pointer-events-none absolute inset-0 z-10 flex flex-col justify-between p-4 md:p-6">
      {/* Top arcade bars */}
      <div className="mx-auto w-full max-w-6xl">
        <div className="grid grid-cols-[1fr_auto_1fr] items-start gap-3 md:gap-5">
          {/* P1 Bar */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2 px-1">
              <div className="flex items-baseline gap-2.5">
                <span className="font-display text-base font-bold tracking-wide text-[#fbf2e2] md:text-lg">
                  {p1.name}
                </span>
                <span className="font-hud text-sm font-bold text-amber-300 tabular-nums">
                  {Math.ceil(p1.health)}/{p1.maxHealth}
                </span>
              </div>
              <RoundPips wins={p1.roundWins} side="left" />
            </div>

            <div className="hud-skew-left relative h-5 w-full overflow-hidden border border-amber-200/35 bg-[#120e1a]/90 md:h-6">
              {/* Delayed damage trail */}
              <div
                className="absolute inset-y-0 right-0 bg-red-600/80 transition-[width] duration-100"
                style={{ width: `${p1GhostPct}%` }}
              />
              {/* Active HP fill */}
              <div
                className="absolute inset-y-0 right-0 bg-gradient-to-l from-amber-300 via-amber-500 to-orange-600"
                style={{ width: `${p1HpPct}%` }}
              />
            </div>

            {/* Power Meter + optional Wizard backflip cooldown */}
            <div className="flex items-center gap-3 px-1">
              <div className="hud-skew-left relative h-2.5 w-44 overflow-hidden border border-stone-600/80 bg-[#120e1a]/90 sm:w-56">
                <div
                  className={`absolute inset-y-0 left-0 ${
                    p1SuperReady
                      ? 'bg-gradient-to-r from-amber-200 via-yellow-300 to-amber-500'
                      : 'bg-gradient-to-r from-amber-700 to-amber-400'
                  }`}
                  style={{ width: `${p1.meter}%` }}
                />
              </div>
              <span className="font-hud text-xs font-bold tracking-wide text-stone-200 uppercase tabular-nums">
                {p1SuperReady ? 'SUPER READY (R)' : `${Math.floor(p1.meter)}%`}
              </span>
              {p1.fighterId === 'wizard' && p1.dodgeCooldownRatio > 0.01 && (
                <span className="font-hud text-xs text-sky-300 tabular-nums">
                  Flip CD
                </span>
              )}
            </div>
          </div>

          {/* Center Timer */}
          <div className="flex flex-col items-center">
            <div className="flex h-14 w-16 items-center justify-center border border-amber-300/45 bg-[#120e1a]/92 md:h-16 md:w-20">
              <span
                className={`font-hud text-4xl font-extrabold leading-none tabular-nums md:text-5xl ${
                  timerSeconds <= 10 ? 'text-red-400' : 'text-[#fbf2e2]'
                }`}
              >
                {String(timerSeconds).padStart(2, '0')}
              </span>
            </div>
            <span className="mt-1 font-hud text-[11px] font-bold tracking-widest text-stone-300 uppercase">
              Round {snapshot.roundNumber}
            </span>
          </div>

          {/* P2 Bar */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2 px-1">
              <RoundPips wins={p2.roundWins} side="right" />
              <div className="flex items-baseline gap-2.5">
                <span className="font-hud text-sm font-bold text-sky-300 tabular-nums">
                  {Math.ceil(p2.health)}/{p2.maxHealth}
                </span>
                <span className="font-display text-base font-bold tracking-wide text-[#fbf2e2] md:text-lg">
                  {p2.name}
                  {p2.isMirror ? ' II' : ''}
                </span>
              </div>
            </div>

            <div className="hud-skew-right relative h-5 w-full overflow-hidden border border-sky-200/35 bg-[#120e1a]/90 md:h-6">
              {/* Delayed damage trail */}
              <div
                className="absolute inset-y-0 left-0 bg-red-600/80 transition-[width] duration-100"
                style={{ width: `${p2GhostPct}%` }}
              />
              {/* Active HP fill */}
              <div
                className="absolute inset-y-0 left-0 bg-gradient-to-r from-sky-300 via-sky-500 to-indigo-600"
                style={{ width: `${p2HpPct}%` }}
              />
            </div>

            {/* Power Meter + optional Wizard backflip cooldown */}
            <div className="flex items-center justify-end gap-3 px-1">
              {p2.fighterId === 'wizard' && p2.dodgeCooldownRatio > 0.01 && (
                <span className="font-hud text-xs text-sky-300 tabular-nums">
                  Flip CD
                </span>
              )}
              <span className="font-hud text-xs font-bold tracking-wide text-stone-200 uppercase tabular-nums">
                {p2SuperReady ? 'SUPER READY (U)' : `${Math.floor(p2.meter)}%`}
              </span>
              <div className="hud-skew-right relative h-2.5 w-44 overflow-hidden border border-stone-600/80 bg-[#120e1a]/90 sm:w-56">
                <div
                  className={`absolute inset-y-0 right-0 ${
                    p2SuperReady
                      ? 'bg-gradient-to-l from-sky-200 via-cyan-300 to-sky-500'
                      : 'bg-gradient-to-l from-sky-700 to-sky-400'
                  }`}
                  style={{ width: `${p2.meter}%` }}
                />
              </div>
            </div>
          </div>
        </div>

        {/* Combo counters */}
        <div className="mt-3 flex items-start justify-between px-2">
          <div className="min-h-[2.25rem]">
            {p1.comboCount >= 2 && (
              <div className="animate-banner-pop font-hud text-2xl font-extrabold tracking-wide text-amber-300 uppercase tabular-nums">
                {p1.comboCount} Hit Combo
              </div>
            )}
          </div>
          <div className="min-h-[2.25rem] text-right">
            {p2.comboCount >= 2 && (
              <div className="animate-banner-pop font-hud text-2xl font-extrabold tracking-wide text-sky-300 uppercase tabular-nums">
                {p2.comboCount} Hit Combo
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Center dramatic banner: ROUND 1 / FIGHT / K.O. / TIME OVER */}
      {bannerText && (
        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center">
          <div
            className="animate-banner-pop font-display text-6xl font-extrabold tracking-widest text-[#fbf2e2] sm:text-7xl md:text-8xl"
            style={{
              textShadow:
                bannerText === 'K.O.'
                  ? '0 8px 34px rgba(220, 38, 38, 0.85), 0 4px 10px rgba(0, 0, 0, 0.9)'
                  : '0 8px 30px rgba(245, 158, 11, 0.55), 0 4px 10px rgba(0, 0, 0, 0.9)',
            }}
          >
            {bannerText}
          </div>
          {bannerSubtext && (
            <div className="mt-2 font-hud text-lg font-bold tracking-widest text-amber-200 uppercase">
              {bannerSubtext}
            </div>
          )}
        </div>
      )}

      {/* Bottom utility strip & F1 debug panel */}
      <div className="mx-auto flex w-full max-w-6xl items-end justify-between gap-4">
        <div className="flex flex-col gap-2">
          {showDebug && (
            <div className="border border-stone-600/80 bg-[#0d0a13]/92 px-3 py-2 font-mono text-[11px] text-stone-200 tabular-nums">
              <div className="font-bold text-amber-300">Debug View (F1) · {fps} FPS</div>
              <div className="mt-1 text-stone-300">
                P1: {p1.state}
                {p1.currentMove ? `:${p1.currentMove}` : ''} (f{p1.stateFrame})
              </div>
              <div className="text-stone-300">
                P2: {p2.state}
                {p2.currentMove ? `:${p2.currentMove}` : ''} (f{p2.stateFrame})
              </div>
              <div className="mt-1 text-stone-400">
                Green=Hurtbox · Red=Hitbox · Yellow=Pushbox · Cyan=Projectile
              </div>
            </div>
          )}
          <div className="text-[11px] text-stone-300/75">
            P1: A/D/W/S · Q Block · F/G/H/R Attacks · P2: Arrows · O Block · J/K/L/U Attacks · Esc Pause · F1 Hitboxes
          </div>
        </div>

        <div className="pointer-events-auto flex items-center gap-2">
          <button
            type="button"
            onClick={onToggleMute}
            aria-label={muted ? 'Unmute audio' : 'Mute audio'}
            className="flex h-9 w-9 items-center justify-center border border-stone-600/80 bg-[#14101d]/90 text-stone-200 transition-colors hover:border-amber-300/70"
          >
            {muted ? <VolumeX className="h-4 w-4 text-stone-400" /> : <Volume2 className="h-4 w-4 text-amber-400" />}
          </button>
          <button
            type="button"
            onClick={onPause}
            aria-label="Pause game"
            className="flex h-9 items-center gap-1.5 border border-stone-600/80 bg-[#14101d]/90 px-3 text-xs font-semibold text-stone-200 transition-colors hover:border-amber-300/70"
          >
            <Pause className="h-3.5 w-3.5" />
            <span>Pause</span>
          </button>
        </div>
      </div>
    </div>
  );
}
