import type { FighterInput } from './types';

interface PlayerBindings {
  left: string;
  right: string;
  up: string;
  down: string;
  block: string;
  light: string;
  heavy: string;
  special: string;
  super: string;
}

const P1_BINDINGS: PlayerBindings = {
  left: 'KeyA',
  right: 'KeyD',
  up: 'KeyW',
  down: 'KeyS',
  block: 'KeyQ',
  light: 'KeyF',
  heavy: 'KeyG',
  special: 'KeyH',
  super: 'KeyR',
};

const P2_BINDINGS: PlayerBindings = {
  left: 'ArrowLeft',
  right: 'ArrowRight',
  up: 'ArrowUp',
  down: 'ArrowDown',
  block: 'KeyO',
  light: 'KeyJ',
  heavy: 'KeyK',
  special: 'KeyL',
  super: 'KeyU',
};

const BLOCKED_DEFAULT_CODES = new Set([
  'ArrowUp',
  'ArrowDown',
  'ArrowLeft',
  'ArrowRight',
  'Space',
  'KeyW',
  'KeyA',
  'KeyS',
  'KeyD',
  'KeyQ',
  'KeyF',
  'KeyG',
  'KeyH',
  'KeyR',
  'KeyJ',
  'KeyK',
  'KeyL',
  'KeyU',
  'KeyO',
  'F1',
]);

const DOUBLE_TAP_MS = 260;
const BUFFER_FRAMES = 6;

interface BufferedPress {
  light: number;
  heavy: number;
  special: number;
  super: number;
  up: number;
  dodgeBack: number;
}

export class InputManager {
  private held = new Set<string>();
  private lastTapTime = new Map<string, number>();
  private buffer: [BufferedPress, BufferedPress] = [
    { light: 0, heavy: 0, special: 0, super: 0, up: 0, dodgeBack: 0 },
    { light: 0, heavy: 0, special: 0, super: 0, up: 0, dodgeBack: 0 },
  ];
  private active = false;
  private onPause?: () => void;
  private onToggleDebug?: () => void;
  private getFacing: () => [1 | -1, 1 | -1];

  constructor(opts: {
    getFacing: () => [1 | -1, 1 | -1];
    onPause?: () => void;
    onToggleDebug?: () => void;
  }) {
    this.getFacing = opts.getFacing;
    this.onPause = opts.onPause;
    this.onToggleDebug = opts.onToggleDebug;
  }

  public attach(): void {
    if (this.active) return;
    this.active = true;
    window.addEventListener('keydown', this.handleKeyDown, { passive: false });
    window.addEventListener('keyup', this.handleKeyUp, { passive: false });
    window.addEventListener('blur', this.handleBlur);
  }

  public detach(): void {
    if (!this.active) return;
    this.active = false;
    window.removeEventListener('keydown', this.handleKeyDown);
    window.removeEventListener('keyup', this.handleKeyUp);
    window.removeEventListener('blur', this.handleBlur);
    this.held.clear();
  }

  private handleBlur = (): void => {
    this.held.clear();
  };

  private handleKeyDown = (e: KeyboardEvent): void => {
    if (BLOCKED_DEFAULT_CODES.has(e.code)) {
      e.preventDefault();
    }

    if (e.code === 'Escape' && !e.repeat) {
      e.preventDefault();
      this.onPause?.();
      return;
    }

    if (e.code === 'F1' && !e.repeat) {
      e.preventDefault();
      this.onToggleDebug?.();
      return;
    }

    const isFresh = !this.held.has(e.code) && !e.repeat;
    this.held.add(e.code);

    if (!isFresh) return;

    const now = performance.now();
    const [p1Facing, p2Facing] = this.getFacing();

    this.checkPlayerPress(0, P1_BINDINGS, e.code, p1Facing, now);
    this.checkPlayerPress(1, P2_BINDINGS, e.code, p2Facing, now);
  };

  private checkPlayerPress(
    idx: 0 | 1,
    b: PlayerBindings,
    code: string,
    facing: 1 | -1,
    now: number,
  ): void {
    const buf = this.buffer[idx];
    if (code === b.light) buf.light = BUFFER_FRAMES;
    if (code === b.heavy) buf.heavy = BUFFER_FRAMES;
    if (code === b.special) buf.special = BUFFER_FRAMES;
    if (code === b.super) buf.super = BUFFER_FRAMES;
    if (code === b.up) buf.up = BUFFER_FRAMES;

    const backCode = facing === 1 ? b.left : b.right;
    if (code === backCode) {
      const prev = this.lastTapTime.get(code) ?? 0;
      if (now - prev <= DOUBLE_TAP_MS) {
        buf.dodgeBack = BUFFER_FRAMES;
        this.lastTapTime.set(code, 0);
      } else {
        this.lastTapTime.set(code, now);
      }
    }
  }

  private handleKeyUp = (e: KeyboardEvent): void => {
    this.held.delete(e.code);
  };

  public sample(playerIndex: 0 | 1): FighterInput {
    const b = playerIndex === 0 ? P1_BINDINGS : P2_BINDINGS;
    const buf = this.buffer[playerIndex];

    const input: FighterInput = {
      left: this.held.has(b.left),
      right: this.held.has(b.right),
      up: buf.up > 0 || this.held.has(b.up),
      down: this.held.has(b.down),
      block: this.held.has(b.block),
      light: buf.light > 0,
      heavy: buf.heavy > 0,
      special: buf.special > 0,
      super: buf.super > 0,
      dodgeBack: buf.dodgeBack > 0,
    };

    // Decay buffers once per fixed 60fps simulation tick
    if (buf.light > 0) buf.light--;
    if (buf.heavy > 0) buf.heavy--;
    if (buf.special > 0) buf.special--;
    if (buf.super > 0) buf.super--;
    if (buf.up > 0) buf.up--;
    if (buf.dodgeBack > 0) buf.dodgeBack--;

    return input;
  }

  public clearBuffers(): void {
    for (const buf of this.buffer) {
      buf.light = 0;
      buf.heavy = 0;
      buf.special = 0;
      buf.super = 0;
      buf.up = 0;
      buf.dodgeBack = 0;
    }
  }
}

export function emptyInput(): FighterInput {
  return {
    left: false,
    right: false,
    up: false,
    down: false,
    block: false,
    light: false,
    heavy: false,
    special: false,
    super: false,
    dodgeBack: false,
  };
}
