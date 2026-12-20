import { useCallback, useEffect, useRef, useState } from 'react';
import { CharacterSelect } from './components/CharacterSelect';
import { ErrorBoundary } from './components/ErrorBoundary';
import { FightHud } from './components/FightHud';
import { LoadingScreen } from './components/LoadingScreen';
import { PauseModal } from './components/PauseModal';
import { ResultScreen } from './components/ResultScreen';
import { TitleScreen, type TitleIntroPhase } from './components/TitleScreen';
import { soundManager } from './game/audio';
import { GAME_CONFIG } from './game/config';
import { GameController } from './game/renderer';
import type {
  AppScreen,
  Difficulty,
  FighterId,
  GameMode,
  HudSnapshot,
  LoadProgress,
} from './game/types';

function GameShell() {
  const canvasMountRef = useRef<HTMLDivElement | null>(null);
  const controllerRef = useRef<GameController | null>(null);

  const [screen, setScreen] = useState<AppScreen>('loading');
  const [loadState, setLoadState] = useState<LoadProgress>({
    progress: 5,
    status: 'Initializing arena...',
    modelSources: {
      swordsman: 'placeholder',
      fourarms: 'placeholder',
      wizard: 'placeholder',
    },
  });
  const [fatalError, setFatalError] = useState<string | null>(null);

  const [mode, setMode] = useState<GameMode>('cpu');
  const [difficulty, setDifficulty] = useState<Difficulty>('normal');
  const [p1Fighter, setP1Fighter] = useState<FighterId>('swordsman');
  const [p2Fighter, setP2Fighter] = useState<FighterId>('fourarms');

  const [paused, setPaused] = useState(false);
  const [showDebug, setShowDebug] = useState(false);
  const [muted, setMuted] = useState(() => soundManager.muted);

  const [hud, setHud] = useState<HudSnapshot | null>(null);
  const [fps, setFps] = useState(60);
  const [titleIntroPhase, setTitleIntroPhase] = useState<TitleIntroPhase>('dark');

  const pausedRef = useRef(false);
  pausedRef.current = paused;
  const screenRef = useRef<AppScreen>('loading');
  screenRef.current = screen;
  const slamTimeoutRef = useRef<number | null>(null);

  useEffect(() => {
    document.title = GAME_CONFIG.title;
  }, []);

  useEffect(() => {
    const mount = canvasMountRef.current;
    if (!mount) return;

    let cancelled = false;
    try {
      const controller = new GameController(mount, {
        onHudUpdate: (snapshot, currentFps) => {
          setHud(snapshot);
          setFps(currentFps);
        },
        onMatchEnd: (snapshot) => {
          setHud(snapshot);
          setScreen('result');
        },
        onPauseToggle: () => {
          const next = !pausedRef.current;
          setPaused(next);
          controller.setPaused(next);
        },
        onDebugToggle: () => {
          setShowDebug(controller.getShowDebug());
        },
        onContextError: (msg) => {
          setFatalError(msg);
        },
        onTitleFighterLit: (idx) => {
          if (screenRef.current !== 'title') return;
          setTitleIntroPhase('revealing');
          soundManager.playRevealDrum(idx === 1 ? 0.88 : idx === 0 ? 1.0 : 1.12);
        },
        onTitleSlam: () => {
          if (screenRef.current !== 'title') return;
          setTitleIntroPhase('title_slam');
          soundManager.playTitleSlamDrum();
          if (slamTimeoutRef.current) window.clearTimeout(slamTimeoutRef.current);
          slamTimeoutRef.current = window.setTimeout(() => {
            if (!cancelled) setTitleIntroPhase('ready');
          }, 460);
        },
      });
      controllerRef.current = controller;

      controller
        .preloadAssets((p) => {
          if (!cancelled) setLoadState(p);
        })
        .then(() => {
          if (!cancelled) {
            window.setTimeout(() => {
              if (!cancelled) {
                const reduced = Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);
                controller.enterShowcase();
                setTitleIntroPhase(reduced ? 'ready' : 'dark');
                setScreen('title');
              }
            }, 180);
          }
        })
        .catch((err) => {
          if (!cancelled) {
            setFatalError(err instanceof Error ? err.message : 'Failed to initialize 3D scene.');
          }
        });

      return () => {
        cancelled = true;
        if (slamTimeoutRef.current) window.clearTimeout(slamTimeoutRef.current);
        soundManager.stopTitleMusic();
        controller.dispose();
        controllerRef.current = null;
      };
    } catch (err) {
      setFatalError(
        err instanceof Error
          ? err.message
          : 'WebGL is unavailable in this browser. Enable hardware acceleration and reload.',
      );
      return undefined;
    }
  }, []);

  const handleToggleMute = useCallback(() => {
    soundManager.unlock();
    const next = soundManager.toggleMute();
    setMuted(next);
  }, []);

  const handleSkipIntro = useCallback(() => {
    if (slamTimeoutRef.current) {
      window.clearTimeout(slamTimeoutRef.current);
      slamTimeoutRef.current = null;
    }
    controllerRef.current?.skipTitleIntro();
    setTitleIntroPhase('ready');
  }, []);

  const handleTitleSelectMode = useCallback((selectedMode: GameMode, selectedDiff?: Difficulty) => {
    soundManager.unlock();
    soundManager.play('ui_click');
    setMode(selectedMode);
    if (selectedDiff) {
      setDifficulty(selectedDiff);
    }
    setScreen('select');
  }, []);

  const handleBackToTitle = useCallback(() => {
    soundManager.unlock();
    soundManager.play('ui_click');
    if (slamTimeoutRef.current) {
      window.clearTimeout(slamTimeoutRef.current);
      slamTimeoutRef.current = null;
    }
    setPaused(false);
    const reduced = Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);
    setTitleIntroPhase(reduced ? 'ready' : 'dark');
    controllerRef.current?.enterShowcase();
    setScreen('title');
    soundManager.startTitleMusic();
  }, []);

  const handleStartFight = useCallback(() => {
    soundManager.unlock();
    soundManager.stopTitleMusic();
    soundManager.play('ui_click');
    setPaused(false);
    controllerRef.current?.startFight({
      mode,
      difficulty,
      p1Fighter,
      p2Fighter,
    });
    setScreen('fight');
  }, [mode, difficulty, p1Fighter, p2Fighter]);

  const handleRematch = useCallback(() => {
    soundManager.unlock();
    soundManager.play('ui_click');
    setPaused(false);
    controllerRef.current?.rematch();
    setScreen('fight');
  }, []);

  const handleTogglePause = useCallback(() => {
    const next = !pausedRef.current;
    setPaused(next);
    controllerRef.current?.setPaused(next);
  }, []);

  const handleGoSelectFromPause = useCallback(() => {
    soundManager.play('ui_click');
    setPaused(false);
    controllerRef.current?.enterShowcase();
    setScreen('select');
  }, []);

  if (fatalError) {
    return (
      <div className="flex h-full w-full items-center justify-center bg-[#0e0c14] p-6 text-[#f5efe6]">
        <div className="max-w-lg border border-amber-400/35 bg-[#171321] p-8">
          <h1 className="font-display text-2xl font-bold text-amber-300">
            Graphics Initialization Error
          </h1>
          <p className="mt-3 text-sm leading-relaxed text-stone-300">{fatalError}</p>
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="mt-6 bg-amber-500 px-5 py-2.5 text-sm font-semibold text-[#14101a] hover:bg-amber-400"
          >
            Reload Game
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="relative h-screen w-screen overflow-hidden bg-[#0e0c14]">
      {/* Isolated WebGL canvas mount (subtle soft blur only on title screen background) */}
      <div
        ref={canvasMountRef}
        className="absolute inset-0 h-full w-full transition-[filter] duration-500"
        style={
          screen === 'title'
            ? { filter: 'blur(0.7px) brightness(0.92)' }
            : undefined
        }
      />

      {/* Screens & Overlays */}
      {screen === 'loading' && <LoadingScreen loadState={loadState} />}

      {screen === 'title' && (
        <TitleScreen
          introPhase={titleIntroPhase}
          difficulty={difficulty}
          muted={muted}
          onSkipIntro={handleSkipIntro}
          onSelectModeAndContinue={handleTitleSelectMode}
          onToggleMute={handleToggleMute}
        />
      )}

      {screen === 'select' && (
        <CharacterSelect
          mode={mode}
          difficulty={difficulty}
          p1Fighter={p1Fighter}
          p2Fighter={p2Fighter}
          muted={muted}
          onSelectP1={(id) => {
            soundManager.unlock();
            soundManager.play('ui_click');
            setP1Fighter(id);
          }}
          onSelectP2={(id) => {
            soundManager.unlock();
            soundManager.play('ui_click');
            setP2Fighter(id);
          }}
          onBack={handleBackToTitle}
          onFight={handleStartFight}
          onToggleMute={handleToggleMute}
        />
      )}

      {screen === 'fight' && hud && (
        <FightHud
          snapshot={hud}
          fps={fps}
          showDebug={showDebug}
          muted={muted}
          onPause={handleTogglePause}
          onToggleMute={handleToggleMute}
        />
      )}

      {screen === 'fight' && paused && (
        <PauseModal
          muted={muted}
          onResume={handleTogglePause}
          onRestart={handleRematch}
          onCharacterSelect={handleGoSelectFromPause}
          onTitle={handleBackToTitle}
          onToggleMute={handleToggleMute}
        />
      )}

      {screen === 'result' && hud && (
        <ResultScreen
          snapshot={hud}
          mode={mode}
          onRematch={handleRematch}
          onCharacterSelect={() => {
            soundManager.play('ui_click');
            controllerRef.current?.enterShowcase();
            setScreen('select');
          }}
          onTitle={handleBackToTitle}
        />
      )}
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <GameShell />
    </ErrorBoundary>
  );
}
