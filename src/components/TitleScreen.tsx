import { useCallback, useEffect, useState } from 'react';
import { ChevronRight, Volume2, VolumeX, ArrowLeft } from 'lucide-react';
import { soundManager } from '../game/audio';
import { GAME_CONFIG } from '../game/config';
import type { Difficulty, GameMode } from '../game/types';

export type TitleIntroPhase = 'dark' | 'revealing' | 'title_slam' | 'ready';

type MenuView = 'main' | 'difficulty' | 'controls';

interface TitleScreenProps {
  introPhase: TitleIntroPhase;
  difficulty: Difficulty;
  muted: boolean;
  onSkipIntro: () => void;
  onSelectModeAndContinue: (mode: GameMode, difficulty?: Difficulty) => void;
  onToggleMute: () => void;
}

const MAIN_ITEMS = ['1player', '2players', 'controls', 'sound'] as const;
type MainItemId = (typeof MAIN_ITEMS)[number];

const DIFF_ITEMS: Array<{ id: Difficulty; label: string; desc: string }> = [
  { id: 'easy', label: 'Easy', desc: 'Forgiving pace & slower reactions' },
  { id: 'normal', label: 'Normal', desc: 'Balanced challenge & guard timing' },
  { id: 'hard', label: 'Hard', desc: 'Fast punishes & sharp defense' },
];

export function TitleScreen({
  introPhase,
  difficulty,
  muted,
  onSkipIntro,
  onSelectModeAndContinue,
  onToggleMute,
}: TitleScreenProps) {
  const [view, setView] = useState<MenuView>('main');
  const [mainIndex, setMainIndex] = useState(0);
  const [diffIndex, setDiffIndex] = useState(() =>
    Math.max(
      0,
      DIFF_ITEMS.findIndex((d) => d.id === difficulty),
    ),
  );
  const [audioStarted, setAudioStarted] = useState(false);

  const unlockAndStartMusic = useCallback(() => {
    soundManager.unlock();
    if (!audioStarted) {
      setAudioStarted(true);
    }
    soundManager.startTitleMusic();
  }, [audioStarted]);

  const activateMainItem = useCallback(
    (id: MainItemId) => {
      unlockAndStartMusic();
      if (id === '1player') {
        soundManager.play('ui_click');
        setDiffIndex(
          Math.max(
            0,
            DIFF_ITEMS.findIndex((d) => d.id === difficulty),
          ),
        );
        setView('difficulty');
      } else if (id === '2players') {
        soundManager.play('ui_click');
        onSelectModeAndContinue('pvp');
      } else if (id === 'controls') {
        soundManager.play('ui_click');
        setView('controls');
      } else if (id === 'sound') {
        onToggleMute();
        soundManager.playMenuTick();
      }
    },
    [difficulty, onSelectModeAndContinue, onToggleMute, unlockAndStartMusic],
  );

  // Any click/tap skips intro and unlocks audio/war-drum loop
  const handleRootInteract = useCallback(() => {
    unlockAndStartMusic();
    if (introPhase !== 'ready') {
      onSkipIntro();
    }
  }, [introPhase, onSkipIntro, unlockAndStartMusic]);

  // Keyboard navigation (Arrow keys + Enter, Escape back, any key skips intro)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space', 'Enter'].includes(e.code)) {
        e.preventDefault();
      }

      unlockAndStartMusic();

      if (introPhase !== 'ready') {
        onSkipIntro();
        return;
      }

      if (view === 'main') {
        if (e.code === 'ArrowUp' || e.code === 'KeyW') {
          setMainIndex((i) => {
            const next = (i - 1 + MAIN_ITEMS.length) % MAIN_ITEMS.length;
            soundManager.playMenuTick();
            return next;
          });
        } else if (e.code === 'ArrowDown' || e.code === 'KeyS') {
          setMainIndex((i) => {
            const next = (i + 1) % MAIN_ITEMS.length;
            soundManager.playMenuTick();
            return next;
          });
        } else if (e.code === 'Enter' || e.code === 'Space') {
          activateMainItem(MAIN_ITEMS[mainIndex]);
        }
      } else if (view === 'difficulty') {
        if (e.code === 'ArrowUp' || e.code === 'KeyW') {
          setDiffIndex((i) => {
            const next = (i - 1 + (DIFF_ITEMS.length + 1)) % (DIFF_ITEMS.length + 1);
            soundManager.playMenuTick();
            return next;
          });
        } else if (e.code === 'ArrowDown' || e.code === 'KeyS') {
          setDiffIndex((i) => {
            const next = (i + 1) % (DIFF_ITEMS.length + 1);
            soundManager.playMenuTick();
            return next;
          });
        } else if (e.code === 'Escape' || e.code === 'Backspace') {
          soundManager.playMenuTick();
          setView('main');
        } else if (e.code === 'Enter' || e.code === 'Space') {
          if (diffIndex === DIFF_ITEMS.length) {
            soundManager.playMenuTick();
            setView('main');
          } else {
            soundManager.play('ui_click');
            onSelectModeAndContinue('cpu', DIFF_ITEMS[diffIndex].id);
          }
        }
      } else if (view === 'controls') {
        if (e.code === 'Escape' || e.code === 'Enter' || e.code === 'Space' || e.code === 'Backspace') {
          soundManager.playMenuTick();
          setView('main');
        }
      }
    };

    window.addEventListener('keydown', onKeyDown, { passive: false });
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    activateMainItem,
    diffIndex,
    introPhase,
    mainIndex,
    onSelectModeAndContinue,
    onSkipIntro,
    unlockAndStartMusic,
    view,
  ]);

  const showTitle = introPhase === 'title_slam' || introPhase === 'ready';
  const showMenu = introPhase === 'ready';

  // Dark overlay opacity shifts smoothly from pitch-dark embers to atmospheric dark framing
  const darkScrimOpacity =
    introPhase === 'dark' ? 0.88 : introPhase === 'revealing' ? 0.34 : 0.14;

  const mainLabel = (id: MainItemId) => {
    switch (id) {
      case '1player':
        return '1 PLAYER';
      case '2players':
        return '2 PLAYERS';
      case 'controls':
        return 'CONTROLS';
      case 'sound':
        return muted ? 'SOUND OFF' : 'SOUND ON';
    }
  };

  return (
    <div
      onClick={handleRootInteract}
      className="pointer-events-auto absolute inset-0 z-20 flex flex-col justify-between overflow-hidden px-4 py-5 sm:px-8 sm:py-7"
    >
      {/* Atmospheric vignette keeping the temple arena dark & moody while leaving fighters visible */}
      <div
        className="pointer-events-none absolute inset-0 transition-opacity duration-500"
        style={{
          background:
            'radial-gradient(ellipse at 50% 62%, rgba(10, 7, 16, 0.08) 0%, rgba(10, 7, 16, 0.56) 62%, rgba(6, 4, 10, 0.88) 100%)',
        }}
      />

      {/* Intro dark curtain (embers remain softly visible through translucent top/bottom) */}
      <div
        className="pointer-events-none absolute inset-0 bg-[#07050c] transition-opacity duration-500"
        style={{ opacity: darkScrimOpacity }}
      />

      {/* UPPER REGION: Carved-stone Title + Tagline (strictly kept high so fighters' faces are never covered) */}
      <header className="relative z-10 mx-auto flex w-full max-w-5xl flex-col items-center pt-1 text-center sm:pt-2">
        {showTitle && (
          <div className="animate-title-slam">
            <h1 className="title-carved text-[clamp(2.5rem,9vw,5.4rem)] leading-[0.98] tracking-[0.12em]">
              {GAME_CONFIG.title}
            </h1>
            <p
              className="mt-2 font-hud text-[clamp(0.85rem,2.6vw,1.25rem)] font-semibold tracking-[0.28em] text-amber-200/95 uppercase"
              style={{ textShadow: '0 2px 12px rgba(0, 0, 0, 0.92)' }}
            >
              {GAME_CONFIG.tagline}
            </p>
          </div>
        )}
      </header>

      {/* LOWER REGION: Interactive Menu / Difficulty / Controls + Bottom Hint */}
      <footer className="relative z-10 mx-auto flex w-full max-w-md flex-col items-center pb-1 sm:pb-2">
        {!showMenu && (
          <div className="mb-3 text-xs tracking-widest text-stone-400/80 uppercase">
            Click or press any key to skip
          </div>
        )}

        {showMenu && view === 'main' && (
          <nav
            aria-label="Main Menu"
            className="animate-menu-fade-up flex w-full max-w-[260px] flex-col gap-2 sm:max-w-[290px]"
          >
            {MAIN_ITEMS.map((id, idx) => {
              const selected = mainIndex === idx;
              return (
                <button
                  key={id}
                  type="button"
                  onMouseEnter={() => {
                    if (mainIndex !== idx) {
                      setMainIndex(idx);
                      soundManager.playMenuTick();
                    }
                  }}
                  onClick={(e) => {
                    e.stopPropagation();
                    setMainIndex(idx);
                    activateMainItem(id);
                  }}
                  className={`flex min-h-[44px] w-full items-center justify-between border px-4 py-2 font-hud text-lg font-bold tracking-[0.18em] uppercase transition-all duration-150 sm:text-xl ${
                    selected
                      ? 'title-menu-active'
                      : 'border-stone-500/35 bg-[#120d19]/76 text-stone-200 hover:border-amber-300/60 hover:text-amber-100'
                  }`}
                >
                  <span className="flex items-center gap-2.5">
                    {id === 'sound' &&
                      (muted ? (
                        <VolumeX className="h-4 w-4 text-stone-400" />
                      ) : (
                        <Volume2 className="h-4 w-4 text-amber-400" />
                      ))}
                    <span>{mainLabel(id)}</span>
                  </span>
                  <ChevronRight
                    className={`h-4 w-4 transition-opacity ${
                      selected ? 'text-amber-300 opacity-100' : 'opacity-0'
                    }`}
                  />
                </button>
              );
            })}
          </nav>
        )}

        {showMenu && view === 'difficulty' && (
          <div
            onClick={(e) => e.stopPropagation()}
            className="animate-menu-fade-up w-full max-w-[300px] border border-amber-300/35 bg-[#110c18]/92 p-4"
          >
            <div className="mb-3 text-center font-hud text-sm font-bold tracking-[0.22em] text-amber-300 uppercase">
              Select Difficulty
            </div>
            <div className="flex flex-col gap-2">
              {DIFF_ITEMS.map((d, idx) => {
                const selected = diffIndex === idx;
                return (
                  <button
                    key={d.id}
                    type="button"
                    onMouseEnter={() => {
                      if (diffIndex !== idx) {
                        setDiffIndex(idx);
                        soundManager.playMenuTick();
                      }
                    }}
                    onClick={() => {
                      soundManager.play('ui_click');
                      onSelectModeAndContinue('cpu', d.id);
                    }}
                    className={`flex min-h-[44px] w-full flex-col items-start border px-4 py-2 text-left transition-all duration-150 ${
                      selected
                        ? 'title-menu-active'
                        : 'border-stone-600/50 bg-[#181224]/80 text-stone-200 hover:border-amber-300/60'
                    }`}
                  >
                    <span className="font-hud text-lg font-bold tracking-[0.16em] uppercase">
                      {d.label}
                    </span>
                    <span className="text-[11px] font-normal text-stone-300/90">{d.desc}</span>
                  </button>
                );
              })}

              <button
                type="button"
                onMouseEnter={() => {
                  if (diffIndex !== DIFF_ITEMS.length) {
                    setDiffIndex(DIFF_ITEMS.length);
                    soundManager.playMenuTick();
                  }
                }}
                onClick={() => {
                  soundManager.playMenuTick();
                  setView('main');
                }}
                className={`mt-1 flex min-h-[42px] w-full items-center justify-center gap-2 border px-4 py-2 font-hud text-base font-bold tracking-[0.18em] uppercase transition-all duration-150 ${
                  diffIndex === DIFF_ITEMS.length
                    ? 'title-menu-active'
                    : 'border-stone-600/50 bg-[#181224]/80 text-stone-300 hover:text-white'
                }`}
              >
                <ArrowLeft className="h-4 w-4" />
                <span>Back</span>
              </button>
            </div>
          </div>
        )}

        {showMenu && view === 'controls' && (
          <div
            onClick={(e) => e.stopPropagation()}
            className="animate-menu-fade-up w-full max-w-[360px] border border-amber-300/35 bg-[#110c18]/94 p-4 text-xs sm:max-w-[560px] sm:p-5"
          >
            <div className="mb-3 text-center font-hud text-base font-bold tracking-[0.22em] text-amber-300 uppercase">
              Controls
            </div>
            <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
              <div className="space-y-1.5 border border-stone-700/70 bg-[#181224]/85 p-3">
                <div className="font-hud text-sm font-bold tracking-wider text-amber-300 uppercase">
                  Player 1
                </div>
                <div className="text-stone-200">Move: A / D · Jump: W · Crouch: S</div>
                <div className="text-stone-200">Light: F · Heavy: G · Special: H</div>
                <div className="text-stone-200">Super: R · Hold Block: Q</div>
                <div className="text-stone-400">Double-tap back to dodge / backflip</div>
              </div>
              <div className="space-y-1.5 border border-stone-700/70 bg-[#181224]/85 p-3">
                <div className="font-hud text-sm font-bold tracking-wider text-sky-300 uppercase">
                  Player 2
                </div>
                <div className="text-stone-200">Move: ← / → · Jump: ↑ · Crouch: ↓</div>
                <div className="text-stone-200">Light: J · Heavy: K · Special: L</div>
                <div className="text-stone-200">Super: U · Hold Block: O</div>
                <div className="text-stone-400">Double-tap back to dodge / backflip</div>
              </div>
            </div>
            <div className="mt-3 flex flex-col items-center justify-between gap-2.5 sm:flex-row">
              <span className="text-[11px] text-stone-400">
                Esc pauses in battle · F1 toggles hitboxes
              </span>
              <button
                type="button"
                onClick={() => {
                  soundManager.playMenuTick();
                  setView('main');
                }}
                className="flex min-h-[40px] min-w-[120px] items-center justify-center gap-2 border border-amber-300/70 bg-amber-500/20 px-4 py-1.5 font-hud text-base font-bold tracking-[0.18em] text-amber-200 uppercase hover:bg-amber-500/30"
              >
                <ArrowLeft className="h-4 w-4" />
                <span>Back</span>
              </button>
            </div>
          </div>
        )}

        {/* Small bottom hint */}
        {showMenu && (
          <div className="mt-3 text-center text-[11px] tracking-[0.16em] text-stone-300/85 uppercase sm:text-xs">
            {GAME_CONFIG.startHint}
          </div>
        )}
      </footer>
    </div>
  );
}
