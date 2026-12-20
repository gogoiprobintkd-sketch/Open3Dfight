import { Play, Users, Home, Volume2, VolumeX } from 'lucide-react';

interface PauseModalProps {
  muted: boolean;
  onResume: () => void;
  onRestart: () => void;
  onCharacterSelect: () => void;
  onTitle: () => void;
  onToggleMute: () => void;
}

export function PauseModal({
  muted,
  onResume,
  onRestart,
  onCharacterSelect,
  onTitle,
  onToggleMute,
}: PauseModalProps) {
  return (
    <div className="pointer-events-auto absolute inset-0 z-30 flex items-center justify-center bg-[#0b0910]/82 p-6">
      <div className="w-full max-w-md border border-amber-300/35 bg-[#15111f] p-7">
        <div className="flex items-center justify-between">
          <h2 className="font-display text-3xl font-bold tracking-wider text-[#fbf2e2]">
            Paused
          </h2>
          <button
            type="button"
            onClick={onToggleMute}
            aria-label={muted ? 'Unmute audio' : 'Mute audio'}
            className="flex items-center gap-1.5 border border-stone-700 bg-[#1d1829] px-3 py-1.5 text-xs text-stone-200 hover:border-amber-300/50"
          >
            {muted ? <VolumeX className="h-4 w-4 text-stone-400" /> : <Volume2 className="h-4 w-4 text-amber-400" />}
            <span>{muted ? 'Muted' : 'Audio'}</span>
          </button>
        </div>

        {/* Compact controls reminder */}
        <div className="mt-4 space-y-2 border-y border-stone-800 py-4 text-xs text-stone-300">
          <div>
            <span className="font-semibold text-amber-300">P1:</span> A/D Move · W Jump · S Crouch · Q Block · F Light · G Heavy · H Special · R Super · Double-tap back Dodge
          </div>
          <div>
            <span className="font-semibold text-sky-300">P2:</span> Arrows Move · O Block · J Light · K Heavy · L Special · U Super · Double-tap back Dodge
          </div>
          <div className="text-stone-400">
            F1 toggles hitboxes, frame rate, and fighter states.
          </div>
        </div>

        <div className="mt-5 flex flex-col gap-2.5">
          <button
            type="button"
            onClick={onResume}
            className="flex items-center justify-center gap-2 bg-amber-500 py-2.5 font-hud text-lg font-extrabold tracking-widest text-[#14101a] uppercase hover:bg-amber-400"
          >
            <Play className="h-4 w-4" />
            <span>Resume</span>
          </button>
          <button
            type="button"
            onClick={onRestart}
            className="border border-stone-600 bg-[#1c1727] py-2.5 text-sm font-semibold text-stone-200 hover:border-amber-300/60 hover:text-white"
          >
            Restart Match
          </button>
          <div className="grid grid-cols-2 gap-2.5">
            <button
              type="button"
              onClick={onCharacterSelect}
              className="flex items-center justify-center gap-2 border border-stone-700 bg-[#1c1727] py-2.5 text-xs font-semibold text-stone-200 hover:border-amber-300/50 hover:text-white"
            >
              <Users className="h-3.5 w-3.5" />
              <span>Characters</span>
            </button>
            <button
              type="button"
              onClick={onTitle}
              className="flex items-center justify-center gap-2 border border-stone-700 bg-[#1c1727] py-2.5 text-xs font-semibold text-stone-200 hover:border-amber-300/50 hover:text-white"
            >
              <Home className="h-3.5 w-3.5" />
              <span>Title</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
