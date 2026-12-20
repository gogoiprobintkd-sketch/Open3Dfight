import type { SoundEffectId } from './types';

const MUTE_STORAGE_KEY = 'duskblade_muted';

class SoundManager {
  private ctx: AudioContext | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  public muted: boolean;

  constructor() {
    try {
      this.muted = localStorage.getItem(MUTE_STORAGE_KEY) === 'true';
    } catch {
      this.muted = false;
    }
  }

  public unlock(): void {
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;
      this.ctx = new AudioCtx();
      this.noiseBuffer = this.createNoiseBuffer(this.ctx);
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
  }

  public setMuted(mute: boolean): void {
    this.muted = mute;
    try {
      localStorage.setItem(MUTE_STORAGE_KEY, String(mute));
    } catch {
      // Ignore storage error
    }
  }

  public toggleMute(): boolean {
    this.setMuted(!this.muted);
    return this.muted;
  }

  private createNoiseBuffer(ctx: AudioContext): AudioBuffer {
    const length = ctx.sampleRate * 0.6;
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < length; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    return buffer;
  }

  private playNoise(duration: number, filterType: BiquadFilterType, startFreq: number, endFreq: number, gainPeak: number): void {
    if (!this.ctx || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const filter = this.ctx.createBiquadFilter();
    filter.type = filterType;
    filter.frequency.setValueAtTime(startFreq, now);
    filter.frequency.exponentialRampToValueAtTime(Math.max(40, endFreq), now + duration);

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(gainPeak, now + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.ctx.destination);
    src.start(now);
    src.stop(now + duration + 0.02);
  }

  private playTone(
    type: OscillatorType,
    startFreq: number,
    endFreq: number,
    duration: number,
    gainPeak: number,
    delay = 0,
  ): void {
    if (!this.ctx) return;
    const now = this.ctx.currentTime + delay;
    const osc = this.ctx.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(startFreq, now);
    osc.frequency.exponentialRampToValueAtTime(Math.max(25, endFreq), now + duration);

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(gainPeak, now + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

    osc.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + duration + 0.03);
  }

  public play(sound: SoundEffectId, intensity = 1): void {
    if (this.muted) return;
    this.unlock();
    if (!this.ctx) return;
    const k = Math.min(1.5, Math.max(0.5, intensity));

    switch (sound) {
      case 'sword_swing':
        this.playNoise(0.14, 'bandpass', 2800, 720, 0.14 * k);
        break;
      case 'sword_heavy':
        this.playNoise(0.24, 'bandpass', 1800, 320, 0.22 * k);
        this.playTone('triangle', 260, 120, 0.16, 0.08);
        break;
      case 'sword_hit':
        this.playNoise(0.16, 'highpass', 1900, 900, 0.2 * k);
        this.playTone('sawtooth', 420, 110, 0.11, 0.11 * k);
        this.playTone('sine', 160, 55, 0.13, 0.18 * k);
        break;
      case 'fist_swing':
        this.playNoise(0.12, 'lowpass', 950, 260, 0.15 * k);
        break;
      case 'fist_hit':
        this.playTone('sine', 155, 42, 0.15, 0.28 * k);
        this.playNoise(0.11, 'lowpass', 1100, 220, 0.18 * k);
        break;
      case 'grab_lock':
        this.playTone('square', 180, 90, 0.1, 0.14);
        this.playTone('sine', 110, 62, 0.14, 0.24);
        break;
      case 'grab_slam':
        this.playTone('sine', 120, 32, 0.34, 0.34);
        this.playNoise(0.28, 'lowpass', 900, 120, 0.26);
        break;
      case 'magic_cast':
        this.playTone('sine', 520, 980, 0.22, 0.13);
        this.playTone('triangle', 340, 680, 0.26, 0.09);
        break;
      case 'magic_hit':
        this.playTone('sawtooth', 620, 140, 0.2, 0.14 * k);
        this.playNoise(0.18, 'bandpass', 2400, 600, 0.18 * k);
        break;
      case 'magic_super':
        this.playTone('sawtooth', 260, 88, 0.55, 0.2);
        this.playTone('sine', 640, 190, 0.5, 0.18);
        this.playNoise(0.45, 'bandpass', 2200, 340, 0.22);
        break;
      case 'block':
        this.playTone('triangle', 920, 480, 0.09, 0.14);
        this.playNoise(0.08, 'highpass', 2600, 1400, 0.12);
        break;
      case 'dodge':
        this.playNoise(0.16, 'bandpass', 1100, 380, 0.12);
        break;
      case 'backflip':
        this.playNoise(0.22, 'bandpass', 1800, 520, 0.12);
        this.playTone('sine', 440, 840, 0.2, 0.09);
        break;
      case 'jump':
        this.playTone('sine', 160, 320, 0.11, 0.09);
        break;
      case 'land':
        this.playTone('sine', 95, 45, 0.09, 0.12);
        this.playNoise(0.07, 'lowpass', 480, 140, 0.09);
        break;
      case 'round_gong':
        this.playTone('sine', 130, 126, 0.85, 0.24);
        this.playTone('triangle', 261, 252, 0.65, 0.12);
        this.playNoise(0.35, 'bandpass', 900, 260, 0.08);
        break;
      case 'fight_call':
        this.playTone('sawtooth', 294, 440, 0.22, 0.14);
        this.playTone('triangle', 587, 587, 0.34, 0.12, 0.08);
        break;
      case 'ko_boom':
        this.playTone('sine', 110, 28, 0.72, 0.36);
        this.playTone('sawtooth', 165, 44, 0.55, 0.16);
        this.playNoise(0.45, 'lowpass', 1200, 160, 0.24);
        break;
      case 'super_flash':
        this.playTone('triangle', 360, 880, 0.24, 0.16);
        this.playTone('sine', 720, 1200, 0.32, 0.14, 0.05);
        break;
      case 'ui_click':
        this.playTone('triangle', 520, 680, 0.06, 0.08);
        break;
    }
  }

  private drumTimer: number | null = null;
  private drumStep = 0;
  private titleMusicActive = false;

  /**
   * Deep taiko/war-drum hit used during the title screen reveal intro.
   */
  public playRevealDrum(pitchFactor = 1.0): void {
    if (this.muted || !this.ctx || this.ctx.state !== 'running') return;
    const base = 92 * pitchFactor;
    this.playTone('sine', base * 1.45, base * 0.48, 0.55, 0.34);
    this.playTone('triangle', base * 2.1, base * 0.9, 0.24, 0.12);
    this.playNoise(0.22, 'lowpass', 620, 140, 0.16);
  }

  /**
   * Heavy double drum + metallic ring for the TRI-YODHA title slam.
   */
  public playTitleSlamDrum(): void {
    if (this.muted || !this.ctx || this.ctx.state !== 'running') return;
    this.playTone('sine', 120, 32, 0.9, 0.42);
    this.playTone('triangle', 220, 88, 0.65, 0.18);
    this.playNoise(0.45, 'bandpass', 950, 220, 0.2);
  }

  /**
   * Soft wooden click for title menu arrow navigation.
   */
  public playMenuTick(): void {
    if (this.muted || !this.ctx || this.ctx.state !== 'running') return;
    this.playTone('triangle', 640, 420, 0.045, 0.06);
  }

  /**
   * Slow, atmospheric war-drum loop synthesized in code with Web Audio API.
   * Safe to call only after a user gesture unlocks AudioContext.
   */
  public startTitleMusic(): void {
    if (this.titleMusicActive) return;
    this.unlock();
    if (!this.ctx || this.ctx.state !== 'running') return;
    this.titleMusicActive = true;
    this.drumStep = 0;

    // Slow ceremonial 8-step pattern (~440ms per eighth note ≈ 68 BPM)
    const tick = () => {
      if (!this.titleMusicActive) return;
      if (!this.muted && this.ctx && this.ctx.state === 'running') {
        const s = this.drumStep % 8;
        if (s === 0) {
          // Deep main war drum boom
          this.playTone('sine', 102, 42, 0.68, 0.22);
          this.playNoise(0.18, 'lowpass', 420, 120, 0.09);
          // Subtle low tanpura-like drone fifth
          this.playTone('triangle', 65.4, 65.0, 1.8, 0.04);
        } else if (s === 3) {
          // Secondary low tom
          this.playTone('sine', 128, 62, 0.36, 0.14);
          this.playNoise(0.1, 'lowpass', 520, 180, 0.06);
        } else if (s === 4) {
          // Grounded pulse
          this.playTone('sine', 96, 46, 0.52, 0.18);
          this.playNoise(0.14, 'lowpass', 380, 140, 0.07);
        } else if (s === 6) {
          // Distant wooden rim tap
          this.playTone('triangle', 340, 190, 0.06, 0.05);
          this.playNoise(0.05, 'bandpass', 1400, 700, 0.035);
        } else if (s === 7) {
          // Soft lead-in tom back to step 0
          this.playTone('sine', 112, 58, 0.24, 0.1);
        }
      }
      this.drumStep++;
    };

    tick();
    this.drumTimer = window.setInterval(tick, 440);
  }

  public stopTitleMusic(): void {
    this.titleMusicActive = false;
    if (this.drumTimer !== null) {
      window.clearInterval(this.drumTimer);
      this.drumTimer = null;
    }
  }
}

export const soundManager = new SoundManager();
