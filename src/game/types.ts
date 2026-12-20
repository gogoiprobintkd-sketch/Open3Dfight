export type FighterId = 'swordsman' | 'fourarms' | 'wizard';

export type GameMode = 'cpu' | 'pvp';

export type Difficulty = 'easy' | 'normal' | 'hard';

export type AppScreen = 'loading' | 'title' | 'select' | 'fight' | 'result';

export type MoveSlot = 'light' | 'heavy' | 'special' | 'super';

export type FighterStateKind =
  | 'idle'
  | 'walk_forward'
  | 'walk_back'
  | 'crouch'
  | 'jump'
  | 'block'
  | 'dodge'
  | 'attack'
  | 'grab_hold'
  | 'grabbed'
  | 'hitstun'
  | 'blockstun'
  | 'knockdown'
  | 'wakeup'
  | 'ko'
  | 'win';

export type MatchPhase = 'intro_round' | 'intro_fight' | 'fighting' | 'ko_slowmo' | 'round_end' | 'match_end';

export interface BoxRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface RelativeBox {
  offsetX: number;
  offsetY: number;
  width: number;
  height: number;
}

export interface MoveConfig {
  slot: MoveSlot;
  name: string;
  startupFrames: number;
  activeFrames: number;
  recoveryFrames: number;
  damage: number;
  /** Fraction of damage dealt on block (0.2 = 80% reduction). */
  chipRatio?: number;
  /** Horizontal center distance from fighter origin (facing +1). */
  offsetX: number;
  /** Vertical center height from ground (y = 0). */
  offsetY: number;
  /** Hitbox width. */
  hitboxWidth: number;
  /** Hitbox height. */
  hitboxHeight: number;
  /** Reach description for UI/AI planning (world units from origin). */
  reach: number;
  hitstunFrames: number;
  blockstunFrames: number;
  knockbackX: number;
  knockbackY: number;
  knockdown: boolean;
  /** Beats blocking (e.g., Four Arms' grab). */
  unblockable?: boolean;
  /** Multi-hit offsets in frames relative to move start (first hit = startupFrames). */
  hitWindows?: Array<{
    startFrame: number;
    endFrame: number;
    damage?: number;
    knockbackX?: number;
    knockbackY?: number;
    knockdown?: boolean;
    hitstunFrames?: number;
    offsetX?: number;
    offsetY?: number;
    width?: number;
    height?: number;
    lungeSpeed?: number;
  }>;
  /** Forward velocity applied during startup/active frames. */
  lungeSpeed?: number;
  lungeStartFrame?: number;
  lungeEndFrame?: number;
  /** Spawns a projectile instead of using melee hitbox directly. */
  isProjectile?: boolean;
  projectileSpeed?: number;
  projectileRadius?: number;
  projectileLifeFrames?: number;
  projectileSpawnOffsetY?: number;
  /** Only allow one active projectile for this fighter at once. */
  maxActiveProjectiles?: number;
  /** Special giant wave / blast behavior for Wizard super. */
  isSuperBlast?: boolean;
  /** Grab-and-throw configuration. */
  isGrab?: boolean;
  grabHoldFrames?: number;
  grabThrowDamage?: number;
  grabThrowVx?: number;
  grabThrowVy?: number;
  /** Invulnerable frames during move start/active. */
  invulnStartFrame?: number;
  invulnEndFrame?: number;
  /** Meter gained by attacker on hit (or whiff/block scaled). */
  meterGainOnHit: number;
  hitstopFrames: number;
  cameraShake: number;
  /** Moves that this move may cancel into on hit/block. */
  cancelInto?: MoveSlot[];
  /** Visual effect style for renderer. */
  vfxType:
    | 'slash_quick'
    | 'slash_heavy'
    | 'slash_dash'
    | 'slash_storm'
    | 'punch_double'
    | 'punch_smash'
    | 'grab_throw'
    | 'punch_super'
    | 'staff_poke'
    | 'staff_spin'
    | 'magic_orb'
    | 'magic_blast';
}

export interface FighterTint {
  primary: number;
  secondary: number;
  accent: number;
  glow: number;
  hexPrimary: string;
  hexAccent: string;
}

export interface DodgeConfig {
  name: string;
  totalFrames: number;
  invulnStartFrame: number;
  invulnEndFrame: number;
  speed: number;
  jumpVy: number;
  cooldownFrames: number;
  isBackflip?: boolean;
}

export interface FighterConfig {
  id: FighterId;
  name: string;
  archetype: string;
  summary: string;
  modelUrl: string;
  /** Y rotation offset in radians applied when a GLB model loads (default faces +X). */
  rotationOffsetY: number;
  tint: FighterTint;
  mirrorTint: FighterTint;
  maxHealth: number;
  walkForwardSpeed: number;
  walkBackSpeed: number;
  jumpVelocity: number;
  pushboxWidth: number;
  standingHurtbox: RelativeBox;
  crouchingHurtbox: RelativeBox;
  dodge: DodgeConfig;
  moves: Record<MoveSlot, MoveConfig>;
  statLabels: {
    health: string;
    speed: string;
    reach: string;
    power: string;
  };
  moveList: Array<{ slot: string; label: string; note: string }>;
}

export interface FighterInput {
  left: boolean;
  right: boolean;
  up: boolean;
  down: boolean;
  block: boolean;
  light: boolean;
  heavy: boolean;
  special: boolean;
  super: boolean;
  dodgeBack: boolean;
}

export interface FighterRuntimeState {
  playerIndex: 0 | 1;
  fighterId: FighterId;
  x: number;
  y: number;
  vx: number;
  vy: number;
  facing: 1 | -1;
  health: number;
  maxHealth: number;
  /** Trailing damage display value for HUD drain bar. */
  ghostHealth: number;
  meter: number;
  state: FighterStateKind;
  stateFrame: number;
  /** Active move slot when state === 'attack' or 'grab_hold'. */
  currentMove: MoveSlot | null;
  /** Which hit index (0, 1, 2...) last triggered for multi-hit moves. */
  hitWindowTriggered: number[];
  /** Whether current attack connected (hit or blocked) for cancel gating. */
  moveConnected: boolean;
  moveWasBlocked: boolean;
  /** Whether this fighter already spawned its projectile this attack. */
  projectileSpawned: boolean;
  hitstunFrames: number;
  blockstunFrames: number;
  invulnFrames: number;
  dodgeCooldownFrames: number;
  comboCount: number;
  comboTimerFrames: number;
  comboDamage: number;
  maxCombo: number;
  totalDamageDealt: number;
  roundWins: number;
  /** Set when hit while airborne or knocked down to prevent infinite juggles. */
  juggleHits: number;
  /** Used by hit flash feedback. */
  hitFlashTimer: number;
  /** Tracks last throw target release frame. */
  grabTargetX: number;
  /** Tracks animation progress for procedural/GLB pose blending. */
  animTime: number;
}

export interface ProjectileState {
  id: number;
  ownerIndex: 0 | 1;
  fighterId: FighterId;
  x: number;
  y: number;
  vx: number;
  facing: 1 | -1;
  radius: number;
  lifeFrames: number;
  maxLifeFrames: number;
  damage: number;
  chipRatio: number;
  hitstunFrames: number;
  blockstunFrames: number;
  knockbackX: number;
  knockbackY: number;
  knockdown: boolean;
  hitstopFrames: number;
  cameraShake: number;
  isSuperBlast: boolean;
  hasHit: boolean;
  color: number;
}

export type GameEvent =
  | { type: 'sfx'; sound: SoundEffectId; intensity?: number }
  | {
      type: 'vfx';
      kind: 'hit_spark' | 'block_spark' | 'dust' | 'slash' | 'impact_ring' | 'magic_burst' | 'grab_flash' | 'ko_burst';
      x: number;
      y: number;
      facing: 1 | -1;
      color: number;
      scale?: number;
      angle?: number;
    }
  | { type: 'camera_shake'; amount: number }
  | { type: 'hitstop'; frames: number };

export type SoundEffectId =
  | 'sword_swing'
  | 'sword_heavy'
  | 'sword_hit'
  | 'fist_swing'
  | 'fist_hit'
  | 'grab_lock'
  | 'grab_slam'
  | 'magic_cast'
  | 'magic_hit'
  | 'magic_super'
  | 'block'
  | 'dodge'
  | 'backflip'
  | 'jump'
  | 'land'
  | 'round_gong'
  | 'fight_call'
  | 'ko_boom'
  | 'super_flash'
  | 'ui_click';

export interface DebugBoxInfo {
  p1Hurtbox: BoxRect;
  p2Hurtbox: BoxRect;
  p1Hitbox: BoxRect | null;
  p2Hitbox: BoxRect | null;
  p1Pushbox: BoxRect;
  p2Pushbox: BoxRect;
  projectiles: BoxRect[];
}

export interface HudSnapshot {
  phase: MatchPhase;
  roundNumber: number;
  timerSeconds: number;
  bannerText: string;
  bannerSubtext: string;
  p1: {
    fighterId: FighterId;
    name: string;
    health: number;
    maxHealth: number;
    ghostHealth: number;
    meter: number;
    roundWins: number;
    comboCount: number;
    state: FighterStateKind;
    currentMove: MoveSlot | null;
    stateFrame: number;
    dodgeCooldownRatio: number;
    maxCombo: number;
    totalDamageDealt: number;
    isMirror: boolean;
  };
  p2: {
    fighterId: FighterId;
    name: string;
    health: number;
    maxHealth: number;
    ghostHealth: number;
    meter: number;
    roundWins: number;
    comboCount: number;
    state: FighterStateKind;
    currentMove: MoveSlot | null;
    stateFrame: number;
    dodgeCooldownRatio: number;
    maxCombo: number;
    totalDamageDealt: number;
    isMirror: boolean;
  };
  winnerIndex: 0 | 1 | -1;
  debugBoxes: DebugBoxInfo;
}

export interface MatchSelection {
  mode: GameMode;
  difficulty: Difficulty;
  p1Fighter: FighterId;
  p2Fighter: FighterId;
}

export interface LoadProgress {
  progress: number;
  status: string;
  modelSources: Record<FighterId, 'glb' | 'placeholder'>;
}
