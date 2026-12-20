import { COMBAT_RULES, FIGHTERS } from './fighters';
import type {
  BoxRect,
  DebugBoxInfo,
  FighterId,
  FighterInput,
  FighterRuntimeState,
  GameEvent,
  HudSnapshot,
  MatchPhase,
  MatchSelection,
  MoveConfig,
  MoveSlot,
  ProjectileState,
} from './types';

function boxesOverlap(a: BoxRect, b: BoxRect): boolean {
  const ax1 = a.x - a.w * 0.5;
  const ax2 = a.x + a.w * 0.5;
  const ay1 = a.y - a.h * 0.5;
  const ay2 = a.y + a.h * 0.5;

  const bx1 = b.x - b.w * 0.5;
  const bx2 = b.x + b.w * 0.5;
  const by1 = b.y - b.h * 0.5;
  const by2 = b.y + b.h * 0.5;

  return ax1 <= bx2 && ax2 >= bx1 && ay1 <= by2 && ay2 >= by1;
}

function getMoveTotalFrames(move: MoveConfig): number {
  if (move.hitWindows && move.hitWindows.length > 0) {
    const lastEnd = move.hitWindows[move.hitWindows.length - 1].endFrame;
    return lastEnd + move.recoveryFrames;
  }
  return move.startupFrames + move.activeFrames + move.recoveryFrames;
}

export class FightEngine {
  public fighters: [FighterRuntimeState, FighterRuntimeState];
  public projectiles: ProjectileState[] = [];
  public phase: MatchPhase = 'intro_round';
  public phaseFrame = 0;
  public roundNumber = 1;
  public timerFrames = COMBAT_RULES.ROUND_SECONDS * COMBAT_RULES.FPS;
  public hitstopFrames = 0;
  public timeScale = 1;
  public winnerIndex: 0 | 1 | -1 = -1;
  public selection: MatchSelection;
  public events: GameEvent[] = [];

  private nextProjectileId = 1;
  private isMirrorMatch = false;

  constructor(selection: MatchSelection) {
    this.selection = selection;
    this.isMirrorMatch = selection.p1Fighter === selection.p2Fighter;
    this.fighters = [
      this.createFighterState(0, selection.p1Fighter, -COMBAT_RULES.START_SEPARATION, 1),
      this.createFighterState(1, selection.p2Fighter, COMBAT_RULES.START_SEPARATION, -1),
    ];
  }

  private createFighterState(
    playerIndex: 0 | 1,
    fighterId: FighterId,
    x: number,
    facing: 1 | -1,
  ): FighterRuntimeState {
    const cfg = FIGHTERS[fighterId];
    return {
      playerIndex,
      fighterId,
      x,
      y: COMBAT_RULES.GROUND_Y,
      vx: 0,
      vy: 0,
      facing,
      health: cfg.maxHealth,
      maxHealth: cfg.maxHealth,
      ghostHealth: cfg.maxHealth,
      meter: 0,
      state: 'idle',
      stateFrame: 0,
      currentMove: null,
      hitWindowTriggered: [],
      moveConnected: false,
      moveWasBlocked: false,
      projectileSpawned: false,
      hitstunFrames: 0,
      blockstunFrames: 0,
      invulnFrames: 0,
      dodgeCooldownFrames: 0,
      comboCount: 0,
      comboTimerFrames: 0,
      comboDamage: 0,
      maxCombo: 0,
      totalDamageDealt: 0,
      roundWins: 0,
      juggleHits: 0,
      hitFlashTimer: 0,
      grabTargetX: 0,
      animTime: playerIndex * 0.7,
    };
  }

  public resetMatch(selection?: MatchSelection): void {
    if (selection) {
      this.selection = selection;
    }
    this.isMirrorMatch = this.selection.p1Fighter === this.selection.p2Fighter;
    this.fighters = [
      this.createFighterState(0, this.selection.p1Fighter, -COMBAT_RULES.START_SEPARATION, 1),
      this.createFighterState(1, this.selection.p2Fighter, COMBAT_RULES.START_SEPARATION, -1),
    ];
    this.projectiles = [];
    this.roundNumber = 1;
    this.winnerIndex = -1;
    this.events = [];
    this.startRound();
  }

  public startRound(): void {
    for (let i = 0; i < 2; i++) {
      const f = this.fighters[i];
      const cfg = FIGHTERS[f.fighterId];
      f.x = i === 0 ? -COMBAT_RULES.START_SEPARATION : COMBAT_RULES.START_SEPARATION;
      f.y = COMBAT_RULES.GROUND_Y;
      f.vx = 0;
      f.vy = 0;
      f.facing = i === 0 ? 1 : -1;
      f.health = cfg.maxHealth;
      f.ghostHealth = cfg.maxHealth;
      f.state = 'idle';
      f.stateFrame = 0;
      f.currentMove = null;
      f.hitWindowTriggered = [];
      f.moveConnected = false;
      f.moveWasBlocked = false;
      f.projectileSpawned = false;
      f.hitstunFrames = 0;
      f.blockstunFrames = 0;
      f.invulnFrames = 0;
      f.dodgeCooldownFrames = 0;
      f.comboCount = 0;
      f.comboTimerFrames = 0;
      f.comboDamage = 0;
      f.juggleHits = 0;
      f.hitFlashTimer = 0;
    }
    this.projectiles = [];
    this.timerFrames = COMBAT_RULES.ROUND_SECONDS * COMBAT_RULES.FPS;
    this.phase = 'intro_round';
    this.phaseFrame = 0;
    this.hitstopFrames = 0;
    this.timeScale = 1;
    this.emit({ type: 'sfx', sound: 'round_gong' });
  }

  private emit(ev: GameEvent): void {
    this.events.push(ev);
  }

  public drainEvents(): GameEvent[] {
    const out = this.events;
    this.events = [];
    return out;
  }

  public step(rawInputs: [FighterInput, FighterInput]): void {
    // Hitstop freeze frames (visual flash timers still tick gently)
    if (this.hitstopFrames > 0) {
      this.hitstopFrames--;
      return;
    }

    this.phaseFrame++;

    // Ghost health bar smooth trail decay
    for (const f of this.fighters) {
      if (f.hitFlashTimer > 0) f.hitFlashTimer--;
      if (f.ghostHealth > f.health) {
        f.ghostHealth = Math.max(f.health, f.ghostHealth - 0.55);
      } else {
        f.ghostHealth = f.health;
      }
      f.animTime += COMBAT_RULES.FIXED_DT;
    }

    if (this.phase === 'intro_round') {
      this.updatePhysicsAndPushboxes();
      if (this.phaseFrame >= COMBAT_RULES.INTRO_ROUND_FRAMES) {
        this.phase = 'intro_fight';
        this.phaseFrame = 0;
        this.emit({ type: 'sfx', sound: 'fight_call' });
      }
      return;
    }

    if (this.phase === 'intro_fight') {
      this.updatePhysicsAndPushboxes();
      if (this.phaseFrame >= COMBAT_RULES.INTRO_FIGHT_FRAMES) {
        this.phase = 'fighting';
        this.phaseFrame = 0;
      }
      return;
    }

    if (this.phase === 'ko_slowmo') {
      this.timeScale = COMBAT_RULES.KO_TIME_SCALE;
      // Advance physics every 3rd frame for silky slow-motion KO impact
      if (this.phaseFrame % 3 === 0) {
        this.updateFighterTimers(this.fighters[0]);
        this.updateFighterTimers(this.fighters[1]);
        this.updatePhysicsAndPushboxes();
      }
      if (this.phaseFrame >= COMBAT_RULES.KO_SLOWMO_FRAMES) {
        this.timeScale = 1;
        this.finishRound();
      }
      return;
    }

    if (this.phase === 'round_end') {
      this.updatePhysicsAndPushboxes();
      if (this.phaseFrame >= COMBAT_RULES.ROUND_END_FRAMES) {
        if (this.fighters[0].roundWins >= COMBAT_RULES.ROUNDS_TO_WIN) {
          this.winnerIndex = 0;
          this.phase = 'match_end';
          this.phaseFrame = 0;
        } else if (this.fighters[1].roundWins >= COMBAT_RULES.ROUNDS_TO_WIN) {
          this.winnerIndex = 1;
          this.phase = 'match_end';
          this.phaseFrame = 0;
        } else {
          this.roundNumber++;
          this.startRound();
        }
      }
      return;
    }

    if (this.phase === 'match_end') {
      this.updatePhysicsAndPushboxes();
      return;
    }

    // Active fighting phase
    this.timeScale = 1;
    if (this.timerFrames > 0) {
      this.timerFrames--;
    }

    // Auto-face opponent when in neutral / movable states
    this.updateFacing();

    // Update each fighter's state machine
    this.updateFighter(this.fighters[0], this.fighters[1], rawInputs[0]);
    this.updateFighter(this.fighters[1], this.fighters[0], rawInputs[1]);

    // Update physics, arena bounds, and pushbox separation
    this.updatePhysicsAndPushboxes();

    // Update projectiles and check projectile collisions
    this.updateProjectiles();

    // Check melee / grab hitboxes against hurtboxes
    this.resolveAttackCollisions(this.fighters[0], this.fighters[1], rawInputs[1]);
    this.resolveAttackCollisions(this.fighters[1], this.fighters[0], rawInputs[0]);

    // Check KO / Time Over
    const p1Dead = this.fighters[0].health <= 0;
    const p2Dead = this.fighters[1].health <= 0;

    if (p1Dead || p2Dead) {
      if (p1Dead) {
        this.fighters[0].health = 0;
        this.fighters[0].state = 'ko';
        this.fighters[0].stateFrame = 0;
        if (!p2Dead) {
          this.fighters[1].state = 'win';
          this.fighters[1].stateFrame = 0;
        }
      }
      if (p2Dead) {
        this.fighters[1].health = 0;
        this.fighters[1].state = 'ko';
        this.fighters[1].stateFrame = 0;
        if (!p1Dead) {
          this.fighters[0].state = 'win';
          this.fighters[0].stateFrame = 0;
        }
      }

      const loser = p1Dead ? this.fighters[0] : this.fighters[1];
      this.phase = 'ko_slowmo';
      this.phaseFrame = 0;
      this.hitstopFrames = 10;
      this.emit({ type: 'sfx', sound: 'ko_boom' });
      this.emit({ type: 'camera_shake', amount: 0.45 });
      this.emit({
        type: 'vfx',
        kind: 'ko_burst',
        x: loser.x,
        y: loser.y + 1.0,
        facing: loser.facing,
        color: 0xfbbf24,
        scale: 1.8,
      });
      return;
    }

    if (this.timerFrames <= 0) {
      this.finishRound();
    }
  }

  private finishRound(): void {
    const p1Ratio = this.fighters[0].health / this.fighters[0].maxHealth;
    const p2Ratio = this.fighters[1].health / this.fighters[1].maxHealth;

    if (p1Ratio > p2Ratio) {
      this.fighters[0].roundWins++;
      this.fighters[0].state = 'win';
      this.fighters[0].stateFrame = 0;
      this.fighters[1].state = 'ko';
      this.fighters[1].stateFrame = 0;
      this.winnerIndex = 0;
    } else if (p2Ratio > p1Ratio) {
      this.fighters[1].roundWins++;
      this.fighters[1].state = 'win';
      this.fighters[1].stateFrame = 0;
      this.fighters[0].state = 'ko';
      this.fighters[0].stateFrame = 0;
      this.winnerIndex = 1;
    } else {
      // Draw: both stay even unless someone would exceed (award no win so tiebreak plays)
      this.winnerIndex = -1;
    }

    this.phase = 'round_end';
    this.phaseFrame = 0;
  }

  private updateFacing(): void {
    const a = this.fighters[0];
    const b = this.fighters[1];
    const dx = b.x - a.x;
    if (Math.abs(dx) < 0.04) return;

    const canTurn = (f: FighterRuntimeState) =>
      f.state === 'idle' ||
      f.state === 'walk_forward' ||
      f.state === 'walk_back' ||
      f.state === 'crouch' ||
      f.state === 'block';

    if (canTurn(a)) a.facing = dx >= 0 ? 1 : -1;
    if (canTurn(b)) b.facing = dx >= 0 ? -1 : 1;
  }

  private updateFighterTimers(f: FighterRuntimeState): void {
    if (f.invulnFrames > 0) f.invulnFrames--;
    if (f.dodgeCooldownFrames > 0) f.dodgeCooldownFrames--;
    if (f.comboTimerFrames > 0) {
      f.comboTimerFrames--;
      if (f.comboTimerFrames <= 0) {
        f.comboCount = 0;
        f.comboDamage = 0;
      }
    }
  }

  private canStartMove(f: FighterRuntimeState, slot: MoveSlot): boolean {
    const cfg = FIGHTERS[f.fighterId];
    const move = cfg.moves[slot];

    if (slot === 'super' && f.meter < COMBAT_RULES.MAX_METER) return false;

    if (move.maxActiveProjectiles && move.maxActiveProjectiles > 0) {
      const activeCount = this.projectiles.filter(
        (p) => p.ownerIndex === f.playerIndex && !p.hasHit,
      ).length;
      if (activeCount >= move.maxActiveProjectiles) return false;
    }

    return true;
  }

  private startMove(f: FighterRuntimeState, slot: MoveSlot): void {
    const cfg = FIGHTERS[f.fighterId];
    const move = cfg.moves[slot];

    if (slot === 'super') {
      f.meter = 0;
      this.emit({ type: 'sfx', sound: 'super_flash' });
      this.hitstopFrames = Math.max(this.hitstopFrames, 8);
      this.emit({
        type: 'vfx',
        kind: 'impact_ring',
        x: f.x,
        y: f.y + 1.05,
        facing: f.facing,
        color: cfg.tint.glow,
        scale: 1.65,
      });
    }

    f.state = 'attack';
    f.stateFrame = 0;
    f.currentMove = slot;
    f.hitWindowTriggered = [];
    f.moveConnected = false;
    f.moveWasBlocked = false;
    f.projectileSpawned = false;
    f.vx = f.facing * (move.lungeSpeed && (move.lungeStartFrame ?? 0) === 0 ? move.lungeSpeed : 0);

    // Swing sound effect
    if (f.fighterId === 'swordsman') {
      this.emit({ type: 'sfx', sound: slot === 'light' ? 'sword_swing' : 'sword_heavy' });
    } else if (f.fighterId === 'fourarms') {
      this.emit({ type: 'sfx', sound: 'fist_swing' });
    } else if (slot === 'light' || slot === 'heavy') {
      this.emit({ type: 'sfx', sound: 'sword_swing', intensity: 0.7 });
    }
  }

  private startDodge(f: FighterRuntimeState): void {
    const cfg = FIGHTERS[f.fighterId];
    if (f.dodgeCooldownFrames > 0) return;

    f.state = 'dodge';
    f.stateFrame = 0;
    f.currentMove = null;
    f.vx = -f.facing * cfg.dodge.speed;
    f.vy = cfg.dodge.jumpVy;
    f.dodgeCooldownFrames = cfg.dodge.cooldownFrames;

    this.emit({
      type: 'sfx',
      sound: cfg.dodge.isBackflip ? 'backflip' : 'dodge',
    });
    this.emit({
      type: 'vfx',
      kind: 'dust',
      x: f.x,
      y: COMBAT_RULES.GROUND_Y + 0.08,
      facing: -f.facing as 1 | -1,
      color: cfg.dodge.isBackflip ? cfg.tint.glow : 0xd6c7b2,
      scale: cfg.dodge.isBackflip ? 1.2 : 0.9,
    });
  }

  private tryReadAttackInput(f: FighterRuntimeState, input: FighterInput, allowed?: MoveSlot[]): MoveSlot | null {
    const order: MoveSlot[] = ['super', 'special', 'heavy', 'light'];
    for (const slot of order) {
      if (!input[slot]) continue;
      if (allowed && !allowed.includes(slot)) continue;
      if (this.canStartMove(f, slot)) return slot;
    }
    return null;
  }

  private updateFighter(f: FighterRuntimeState, opponent: FighterRuntimeState, input: FighterInput): void {
    const cfg = FIGHTERS[f.fighterId];
    this.updateFighterTimers(f);
    f.stateFrame++;

    const grounded = f.y <= COMBAT_RULES.GROUND_Y + 0.001;

    switch (f.state) {
      case 'idle':
      case 'walk_forward':
      case 'walk_back':
      case 'crouch':
      case 'block': {
        // Priority: Dodge -> Attack -> Jump -> Block -> Crouch -> Walk -> Idle
        if (input.dodgeBack && grounded && f.dodgeCooldownFrames <= 0) {
          this.startDodge(f);
          return;
        }

        const nextMove = this.tryReadAttackInput(f, input);
        if (nextMove && grounded) {
          this.startMove(f, nextMove);
          return;
        }

        if (input.block && grounded) {
          f.state = 'block';
          f.vx *= 0.65;
          return;
        }

        if (input.up && grounded) {
          f.state = 'jump';
          f.stateFrame = 0;
          f.vy = cfg.jumpVelocity;
          const moveDir = (input.right ? 1 : 0) - (input.left ? 1 : 0);
          f.vx = moveDir * cfg.walkForwardSpeed * 0.92;
          this.emit({ type: 'sfx', sound: 'jump' });
          this.emit({
            type: 'vfx',
            kind: 'dust',
            x: f.x,
            y: 0.05,
            facing: f.facing,
            color: 0xd6c7b2,
            scale: 0.9,
          });
          return;
        }

        if (input.down && grounded) {
          f.state = 'crouch';
          f.vx *= 0.65;
          return;
        }

        const moveDir = (input.right ? 1 : 0) - (input.left ? 1 : 0);
        if (moveDir !== 0) {
          const isForward = moveDir === f.facing;
          f.state = isForward ? 'walk_forward' : 'walk_back';
          f.vx = moveDir * (isForward ? cfg.walkForwardSpeed : cfg.walkBackSpeed);
        } else {
          f.state = 'idle';
          f.vx *= 0.68;
        }
        return;
      }

      case 'jump': {
        // Allow simple air attack with light/heavy if desired
        if (input.light || input.heavy) {
          // Keep jump crisp; land cleanly before ground combos
        }
        if (grounded && f.vy <= 0 && f.stateFrame > 3) {
          f.state = 'idle';
          f.stateFrame = 0;
          f.vx *= 0.5;
          this.emit({ type: 'sfx', sound: 'land' });
          this.emit({
            type: 'vfx',
            kind: 'dust',
            x: f.x,
            y: 0.05,
            facing: f.facing,
            color: 0xd6c7b2,
            scale: 0.85,
          });
        }
        return;
      }

      case 'dodge': {
        const d = cfg.dodge;
        if (f.stateFrame >= d.invulnStartFrame && f.stateFrame <= d.invulnEndFrame) {
          f.invulnFrames = Math.max(f.invulnFrames, 2);
        }
        if (!d.isBackflip) {
          f.vx *= 0.92;
        }
        if (f.stateFrame >= d.totalFrames && grounded) {
          f.state = 'idle';
          f.stateFrame = 0;
          f.vx = 0;
        }
        return;
      }

      case 'attack': {
        if (!f.currentMove) {
          f.state = 'idle';
          return;
        }
        const move = cfg.moves[f.currentMove];
        const total = getMoveTotalFrames(move);

        if (
          move.invulnStartFrame !== undefined &&
          move.invulnEndFrame !== undefined &&
          f.stateFrame >= move.invulnStartFrame &&
          f.stateFrame <= move.invulnEndFrame
        ) {
          f.invulnFrames = Math.max(f.invulnFrames, 2);
        }

        // Lunge handling
        let appliedLunge = false;
        if (move.hitWindows) {
          for (const hw of move.hitWindows) {
            if (hw.lungeSpeed && f.stateFrame >= hw.startFrame - 2 && f.stateFrame <= hw.endFrame) {
              f.vx = f.facing * hw.lungeSpeed;
              appliedLunge = true;
            }
          }
        }
        if (
          !appliedLunge &&
          move.lungeSpeed &&
          f.stateFrame >= (move.lungeStartFrame ?? 0) &&
          f.stateFrame <= (move.lungeEndFrame ?? move.startupFrames)
        ) {
          f.vx = f.facing * move.lungeSpeed;
          appliedLunge = true;
        }
        if (!appliedLunge) {
          f.vx *= 0.78;
        }

        // Trigger slash / magic swing visual cue on active start
        if (f.stateFrame === move.startupFrames) {
          if (move.vfxType === 'slash_quick' || move.vfxType === 'slash_heavy' || move.vfxType === 'slash_dash') {
            this.emit({
              type: 'vfx',
              kind: 'slash',
              x: f.x + f.facing * move.offsetX * 0.72,
              y: f.y + move.offsetY,
              facing: f.facing,
              color: f.playerIndex === 1 && this.isMirrorMatch ? cfg.mirrorTint.glow : cfg.tint.glow,
              scale: move.slot === 'heavy' ? 1.38 : move.slot === 'special' ? 1.45 : 1.0,
              angle: move.slot === 'heavy' ? -0.45 : 0.1,
            });
          } else if (move.vfxType === 'staff_spin') {
            this.emit({
              type: 'vfx',
              kind: 'impact_ring',
              x: f.x + f.facing * 0.75,
              y: f.y + 1.1,
              facing: f.facing,
              color: f.playerIndex === 1 && this.isMirrorMatch ? cfg.mirrorTint.glow : cfg.tint.glow,
              scale: 1.35,
            });
          }
        }

        // Multi-hit slash bursts for Swordsman Sword Storm
        if (move.vfxType === 'slash_storm' && move.hitWindows) {
          for (const hw of move.hitWindows) {
            if (f.stateFrame === hw.startFrame) {
              this.emit({
                type: 'vfx',
                kind: 'slash',
                x: f.x + f.facing * 1.15,
                y: f.y + 1.05 + (Math.random() - 0.5) * 0.45,
                facing: f.facing,
                color: f.playerIndex === 1 && this.isMirrorMatch ? cfg.mirrorTint.glow : cfg.tint.glow,
                scale: 1.25,
                angle: (Math.random() - 0.5) * 1.8,
              });
              this.emit({ type: 'sfx', sound: 'sword_swing', intensity: 1.1 });
            }
          }
        }

        // Projectile spawn
        if (move.isProjectile && !f.projectileSpawned && f.stateFrame >= move.startupFrames) {
          f.projectileSpawned = true;
          const tint = f.playerIndex === 1 && this.isMirrorMatch ? cfg.mirrorTint : cfg.tint;
          this.projectiles.push({
            id: this.nextProjectileId++,
            ownerIndex: f.playerIndex,
            fighterId: f.fighterId,
            x: f.x + f.facing * 1.05,
            y: f.y + (move.projectileSpawnOffsetY ?? 1.16),
            vx: f.facing * (move.projectileSpeed ?? 10),
            facing: f.facing,
            radius: move.projectileRadius ?? 0.36,
            lifeFrames: move.projectileLifeFrames ?? 100,
            maxLifeFrames: move.projectileLifeFrames ?? 100,
            damage: move.damage,
            chipRatio: move.chipRatio ?? COMBAT_RULES.BLOCK_DAMAGE_MULTIPLIER,
            hitstunFrames: move.hitstunFrames,
            blockstunFrames: move.blockstunFrames,
            knockbackX: move.knockbackX,
            knockbackY: move.knockbackY,
            knockdown: move.knockdown,
            hitstopFrames: move.hitstopFrames,
            cameraShake: move.cameraShake,
            isSuperBlast: Boolean(move.isSuperBlast),
            hasHit: false,
            color: tint.glow,
          });

          this.emit({
            type: 'sfx',
            sound: move.isSuperBlast ? 'magic_super' : 'magic_cast',
          });
          this.emit({
            type: 'vfx',
            kind: 'magic_burst',
            x: f.x + f.facing * 1.05,
            y: f.y + (move.projectileSpawnOffsetY ?? 1.16),
            facing: f.facing,
            color: tint.glow,
            scale: move.isSuperBlast ? 1.85 : 0.9,
          });
          if (move.isSuperBlast) {
            this.emit({ type: 'camera_shake', amount: 0.25 });
          }
        }

        // Hit-confirm cancel route (makes combos crisp & intentional, never infinite)
        if (f.moveConnected && move.cancelInto && f.stateFrame < total - 3) {
          const cancelSlot = this.tryReadAttackInput(f, input, move.cancelInto);
          if (cancelSlot) {
            this.startMove(f, cancelSlot);
            return;
          }
        }

        if (f.stateFrame >= total) {
          f.state = 'idle';
          f.stateFrame = 0;
          f.currentMove = null;
          f.vx = 0;
        }
        return;
      }

      case 'grab_hold': {
        const move = cfg.moves.special;
        const holdFrames = move.grabHoldFrames ?? 26;
        f.vx *= 0.65;
        // Keep opponent held right in front
        opponent.x = f.x + f.facing * 0.95;
        opponent.y = COMBAT_RULES.GROUND_Y + 0.45 + Math.sin((f.stateFrame / holdFrames) * Math.PI) * 0.65;
        opponent.vx = 0;
        opponent.vy = 0;

        if (f.stateFrame >= holdFrames) {
          // Slam & Throw!
          const rawDmg = move.grabThrowDamage ?? 18;
          const damage = this.applyComboScalingDamage(f, opponent, rawDmg);
          opponent.health = Math.max(0, opponent.health - damage);
          f.totalDamageDealt += damage;
          opponent.state = 'knockdown';
          opponent.stateFrame = 0;
          opponent.vx = f.facing * (move.grabThrowVx ?? 8.2);
          opponent.vy = move.grabThrowVy ?? 6.2;
          opponent.hitFlashTimer = 8;

          f.meter = Math.min(COMBAT_RULES.MAX_METER, f.meter + move.meterGainOnHit);
          opponent.meter = Math.min(
            COMBAT_RULES.MAX_METER,
            opponent.meter + damage * COMBAT_RULES.METER_GAIN_PER_DAMAGE_TAKEN,
          );

          f.state = 'idle';
          f.stateFrame = 0;
          f.currentMove = null;

          this.hitstopFrames = 7;
          this.emit({ type: 'sfx', sound: 'grab_slam' });
          this.emit({ type: 'camera_shake', amount: 0.34 });
          this.emit({
            type: 'vfx',
            kind: 'impact_ring',
            x: opponent.x,
            y: COMBAT_RULES.GROUND_Y + 0.3,
            facing: f.facing,
            color: 0xf97316,
            scale: 1.55,
          });
          this.emit({
            type: 'vfx',
            kind: 'dust',
            x: opponent.x,
            y: 0.08,
            facing: f.facing,
            color: 0xd6c7b2,
            scale: 1.4,
          });
        }
        return;
      }

      case 'grabbed': {
        // Controlled by attacker's grab_hold state
        return;
      }

      case 'hitstun': {
        f.vx *= 0.86;
        if (f.stateFrame >= f.hitstunFrames && grounded) {
          f.state = 'idle';
          f.stateFrame = 0;
          f.juggleHits = 0;
        }
        return;
      }

      case 'blockstun': {
        f.vx *= 0.84;
        if (f.stateFrame >= f.blockstunFrames) {
          f.state = input.block ? 'block' : 'idle';
          f.stateFrame = 0;
        }
        return;
      }

      case 'knockdown': {
        f.vx *= 0.88;
        if (grounded && f.stateFrame >= COMBAT_RULES.KNOCKDOWN_FRAMES) {
          f.state = 'wakeup';
          f.stateFrame = 0;
          f.invulnFrames = COMBAT_RULES.WAKEUP_FRAMES;
          f.juggleHits = 0;
        }
        return;
      }

      case 'wakeup': {
        f.vx *= 0.72;
        if (f.stateFrame >= COMBAT_RULES.WAKEUP_FRAMES) {
          f.state = 'idle';
          f.stateFrame = 0;
        }
        return;
      }

      case 'ko':
      case 'win': {
        f.vx *= 0.86;
        return;
      }
    }
  }

  private updatePhysicsAndPushboxes(): void {
    const a = this.fighters[0];
    const b = this.fighters[1];
    const dt = COMBAT_RULES.FIXED_DT;

    for (const f of this.fighters) {
      if (f.state === 'grabbed') continue;

      const wasAirborne = f.y > COMBAT_RULES.GROUND_Y + 0.01;
      f.x += f.vx * dt;
      f.vy += COMBAT_RULES.GRAVITY * dt;
      f.y += f.vy * dt;

      if (f.y <= COMBAT_RULES.GROUND_Y) {
        f.y = COMBAT_RULES.GROUND_Y;
        if (wasAirborne && f.vy < -5 && f.state === 'knockdown') {
          this.emit({ type: 'sfx', sound: 'land' });
          this.emit({
            type: 'vfx',
            kind: 'dust',
            x: f.x,
            y: 0.05,
            facing: f.facing,
            color: 0xd6c7b2,
            scale: 1.25,
          });
        }
        f.vy = 0;
      }

      // Arena bounds clamp
      const half = FIGHTERS[f.fighterId].pushboxWidth * 0.5;
      const limit = COMBAT_RULES.ARENA_HALF_WIDTH - half;
      if (f.x < -limit) {
        f.x = -limit;
        if (f.vx < 0) f.vx = 0;
      } else if (f.x > limit) {
        f.x = limit;
        if (f.vx > 0) f.vx = 0;
      }
    }

    // Pushbox separation (when both grounded or close in height)
    if (a.state !== 'grab_hold' && a.state !== 'grabbed' && b.state !== 'grab_hold' && b.state !== 'grabbed') {
      const yDiff = Math.abs(a.y - b.y);
      if (yDiff < 1.35) {
        const minDist = (FIGHTERS[a.fighterId].pushboxWidth + FIGHTERS[b.fighterId].pushboxWidth) * 0.5;
        const dx = b.x - a.x;
        const absDx = Math.abs(dx);
        if (absDx < minDist) {
          const overlap = minDist - absDx;
          const dir = dx === 0 ? (a.facing >= 0 ? 1 : -1) : Math.sign(dx);
          const halfA = FIGHTERS[a.fighterId].pushboxWidth * 0.5;
          const halfB = FIGHTERS[b.fighterId].pushboxWidth * 0.5;
          const limA = COMBAT_RULES.ARENA_HALF_WIDTH - halfA;
          const limB = COMBAT_RULES.ARENA_HALF_WIDTH - halfB;

          a.x -= dir * overlap * 0.5;
          b.x += dir * overlap * 0.5;

          // Keep inside arena and push the other fighter back if one is cornered
          if (a.x < -limA) {
            const extra = -limA - a.x;
            a.x = -limA;
            b.x = Math.min(limB, b.x + extra);
          } else if (a.x > limA) {
            const extra = a.x - limA;
            a.x = limA;
            b.x = Math.max(-limB, b.x - extra);
          }

          if (b.x > limB) {
            const extra = b.x - limB;
            b.x = limB;
            a.x = Math.max(-limA, a.x - extra);
          } else if (b.x < -limB) {
            const extra = -limB - b.x;
            b.x = -limB;
            a.x = Math.min(limA, a.x + extra);
          }
        }
      }
    }
  }

  public getHurtbox(f: FighterRuntimeState): BoxRect {
    const cfg = FIGHTERS[f.fighterId];
    const rel = f.state === 'crouch' ? cfg.crouchingHurtbox : cfg.standingHurtbox;
    return {
      x: f.x + f.facing * rel.offsetX,
      y: f.y + rel.offsetY,
      w: rel.width,
      h: rel.height,
    };
  }

  public getPushbox(f: FighterRuntimeState): BoxRect {
    const cfg = FIGHTERS[f.fighterId];
    return {
      x: f.x,
      y: f.y + 0.72,
      w: cfg.pushboxWidth,
      h: 1.44,
    };
  }

  public getActiveHitbox(f: FighterRuntimeState): { box: BoxRect; windowIndex: number; move: MoveConfig; damage: number; knockbackX: number; knockbackY: number; knockdown: boolean; hitstunFrames: number } | null {
    if (f.state !== 'attack' || !f.currentMove) return null;
    const move = FIGHTERS[f.fighterId].moves[f.currentMove];
    if (move.isProjectile) return null;

    if (move.hitWindows && move.hitWindows.length > 0) {
      for (let i = 0; i < move.hitWindows.length; i++) {
        const hw = move.hitWindows[i];
        if (f.stateFrame >= hw.startFrame && f.stateFrame <= hw.endFrame) {
          return {
            windowIndex: i,
            move,
            damage: hw.damage ?? move.damage,
            knockbackX: hw.knockbackX ?? move.knockbackX,
            knockbackY: hw.knockbackY ?? move.knockbackY,
            knockdown: hw.knockdown ?? move.knockdown,
            hitstunFrames: hw.hitstunFrames ?? move.hitstunFrames,
            box: {
              x: f.x + f.facing * (hw.offsetX ?? move.offsetX),
              y: f.y + (hw.offsetY ?? move.offsetY),
              w: hw.width ?? move.hitboxWidth,
              h: hw.height ?? move.hitboxHeight,
            },
          };
        }
      }
      return null;
    }

    if (f.stateFrame >= move.startupFrames && f.stateFrame < move.startupFrames + move.activeFrames) {
      return {
        windowIndex: 0,
        move,
        damage: move.damage,
        knockbackX: move.knockbackX,
        knockbackY: move.knockbackY,
        knockdown: move.knockdown,
        hitstunFrames: move.hitstunFrames,
        box: {
          x: f.x + f.facing * move.offsetX,
          y: f.y + move.offsetY,
          w: move.hitboxWidth,
          h: move.hitboxHeight,
        },
      };
    }

    return null;
  }

  private applyComboScalingDamage(attacker: FighterRuntimeState, defender: FighterRuntimeState, rawDamage: number): number {
    const comboIndex = Math.min(attacker.comboCount, COMBAT_RULES.COMBO_SCALING.length - 1);
    const scale = COMBAT_RULES.COMBO_SCALING[comboIndex];
    const scaled = Math.max(1, Math.round(rawDamage * scale));

    attacker.comboCount++;
    attacker.comboDamage += scaled;
    attacker.comboTimerFrames = 48;
    if (attacker.comboCount > attacker.maxCombo) {
      attacker.maxCombo = attacker.comboCount;
    }

    if (defender.y > COMBAT_RULES.GROUND_Y + 0.08) {
      defender.juggleHits++;
    }

    return scaled;
  }

  private canBeHit(defender: FighterRuntimeState): boolean {
    if (defender.invulnFrames > 0) return false;
    if (defender.state === 'knockdown' || defender.state === 'wakeup' || defender.state === 'ko' || defender.state === 'grabbed') {
      return false;
    }
    return true;
  }

  private isBlocking(defender: FighterRuntimeState, defenderInput: FighterInput, unblockable?: boolean): boolean {
    if (unblockable) return false;
    if (defender.y > COMBAT_RULES.GROUND_Y + 0.05) return false;
    if (defender.state === 'block' || defender.state === 'blockstun') return true;
    if (
      defenderInput.block &&
      (defender.state === 'idle' || defender.state === 'walk_back' || defender.state === 'walk_forward' || defender.state === 'crouch')
    ) {
      return true;
    }
    return false;
  }

  private applyHitOrBlock(
    attacker: FighterRuntimeState,
    defender: FighterRuntimeState,
    defenderInput: FighterInput,
    opts: {
      damage: number;
      chipRatio: number;
      hitstunFrames: number;
      blockstunFrames: number;
      knockbackX: number;
      knockbackY: number;
      knockdown: boolean;
      unblockable?: boolean;
      meterGainOnHit: number;
      hitstopFrames: number;
      cameraShake: number;
      hitX: number;
      hitY: number;
      attackFacing: 1 | -1;
      isMagic?: boolean;
    },
  ): void {
    const blocked = this.isBlocking(defender, defenderInput, opts.unblockable);

    if (blocked) {
      const chip = Math.max(1, Math.round(opts.damage * opts.chipRatio));
      defender.health = Math.max(1, defender.health - chip); // Block chip never KOs
      defender.state = 'blockstun';
      defender.stateFrame = 0;
      defender.blockstunFrames = opts.blockstunFrames;
      defender.vx = opts.attackFacing * opts.knockbackX * 0.65;
      attacker.moveConnected = true;
      attacker.moveWasBlocked = true;

      // Corner pushback reflection
      const lim = COMBAT_RULES.ARENA_HALF_WIDTH - 0.5;
      if (Math.abs(defender.x) > lim - 0.35) {
        attacker.vx = -opts.attackFacing * opts.knockbackX * COMBAT_RULES.CORNER_PUSHBACK_FACTOR;
      }

      attacker.meter = Math.min(
        COMBAT_RULES.MAX_METER,
        attacker.meter + opts.meterGainOnHit * COMBAT_RULES.METER_GAIN_ON_BLOCK_FACTOR,
      );
      defender.meter = Math.min(COMBAT_RULES.MAX_METER, defender.meter + chip * 0.6);

      this.hitstopFrames = Math.max(2, Math.floor(opts.hitstopFrames * 0.65));
      this.emit({ type: 'sfx', sound: 'block' });
      this.emit({ type: 'camera_shake', amount: opts.cameraShake * 0.35 });
      this.emit({
        type: 'vfx',
        kind: 'block_spark',
        x: opts.hitX,
        y: opts.hitY,
        facing: opts.attackFacing,
        color: 0xbae6fd,
        scale: 1.0,
      });
      return;
    }

    // Clean hit!
    const scaledDamage = this.applyComboScalingDamage(attacker, defender, opts.damage);
    defender.health = Math.max(0, defender.health - scaledDamage);
    attacker.totalDamageDealt += scaledDamage;
    attacker.moveConnected = true;
    attacker.moveWasBlocked = false;
    defender.hitFlashTimer = 6;
    defender.currentMove = null;

    // Anti-infinite combo enforcement
    const forcedKnockdown =
      opts.knockdown ||
      attacker.comboCount >= COMBAT_RULES.MAX_COMBO_HITS_BEFORE_FORCE_KNOCKDOWN ||
      defender.juggleHits >= COMBAT_RULES.MAX_JUGGLE_HITS;

    if (forcedKnockdown) {
      defender.state = 'knockdown';
      defender.stateFrame = 0;
      defender.vx = opts.attackFacing * Math.max(opts.knockbackX, 4.8);
      defender.vy = Math.max(opts.knockbackY, 4.2);
      defender.juggleHits = 0;
    } else {
      const decayedStun = Math.max(
        COMBAT_RULES.MIN_HITSTUN_FRAMES,
        opts.hitstunFrames - Math.max(0, attacker.comboCount - 1) * COMBAT_RULES.HITSTUN_DECAY_PER_HIT,
      );
      defender.state = 'hitstun';
      defender.stateFrame = 0;
      defender.hitstunFrames = decayedStun;
      defender.vx = opts.attackFacing * opts.knockbackX;
      if (opts.knockbackY > 0.5) {
        defender.vy = opts.knockbackY;
      }
    }

    // Corner pushback reflection for clean attacker spacing
    const lim = COMBAT_RULES.ARENA_HALF_WIDTH - 0.55;
    if (Math.abs(defender.x) > lim - 0.35 && !forcedKnockdown) {
      attacker.vx = -opts.attackFacing * opts.knockbackX * COMBAT_RULES.CORNER_PUSHBACK_FACTOR;
    }

    attacker.meter = Math.min(COMBAT_RULES.MAX_METER, attacker.meter + opts.meterGainOnHit);
    defender.meter = Math.min(
      COMBAT_RULES.MAX_METER,
      defender.meter + scaledDamage * COMBAT_RULES.METER_GAIN_PER_DAMAGE_TAKEN,
    );

    this.hitstopFrames = Math.max(this.hitstopFrames, opts.hitstopFrames);
    this.emit({
      type: 'sfx',
      sound: opts.isMagic ? 'magic_hit' : attacker.fighterId === 'swordsman' ? 'sword_hit' : 'fist_hit',
      intensity: Math.min(1.5, opts.damage / 10),
    });
    this.emit({ type: 'camera_shake', amount: opts.cameraShake });
    this.emit({
      type: 'vfx',
      kind: opts.isMagic ? 'magic_burst' : 'hit_spark',
      x: opts.hitX,
      y: opts.hitY,
      facing: opts.attackFacing,
      color: opts.isMagic ? 0x7dd3fc : 0xfbbf24,
      scale: opts.damage >= 13 ? 1.45 : 1.0,
    });
  }

  private resolveAttackCollisions(
    attacker: FighterRuntimeState,
    defender: FighterRuntimeState,
    defenderInput: FighterInput,
  ): void {
    const active = this.getActiveHitbox(attacker);
    if (!active) return;
    if (attacker.hitWindowTriggered.includes(active.windowIndex)) return;
    if (!this.canBeHit(defender)) return;

    const hurtbox = this.getHurtbox(defender);
    if (!boxesOverlap(active.box, hurtbox)) return;

    attacker.hitWindowTriggered.push(active.windowIndex);

    // Special Grab & Throw beats blocking!
    if (active.move.isGrab) {
      attacker.state = 'grab_hold';
      attacker.stateFrame = 0;
      attacker.vx = 0;
      defender.state = 'grabbed';
      defender.stateFrame = 0;
      defender.currentMove = null;
      defender.vx = 0;
      defender.vy = 0;
      this.emit({ type: 'sfx', sound: 'grab_lock' });
      this.emit({ type: 'camera_shake', amount: 0.18 });
      this.emit({
        type: 'vfx',
        kind: 'grab_flash',
        x: (attacker.x + defender.x) * 0.5,
        y: attacker.y + 1.15,
        facing: attacker.facing,
        color: 0xf97316,
        scale: 1.25,
      });
      return;
    }

    this.applyHitOrBlock(attacker, defender, defenderInput, {
      damage: active.damage,
      chipRatio: active.move.chipRatio ?? COMBAT_RULES.BLOCK_DAMAGE_MULTIPLIER,
      hitstunFrames: active.hitstunFrames,
      blockstunFrames: active.move.blockstunFrames,
      knockbackX: active.knockbackX,
      knockbackY: active.knockbackY,
      knockdown: active.knockdown,
      unblockable: active.move.unblockable,
      meterGainOnHit: active.move.meterGainOnHit,
      hitstopFrames: active.move.hitstopFrames,
      cameraShake: active.move.cameraShake,
      hitX: (active.box.x + hurtbox.x) * 0.5,
      hitY: (active.box.y + hurtbox.y) * 0.5,
      attackFacing: attacker.facing,
      isMagic: attacker.fighterId === 'wizard' && active.move.slot !== 'light',
    });
  }

  private updateProjectiles(): void {
    const dt = COMBAT_RULES.FIXED_DT;

    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const p = this.projectiles[i];
      p.x += p.vx * dt;
      p.lifeFrames--;

      // Remove if expired or off-arena
      if (p.lifeFrames <= 0 || Math.abs(p.x) > COMBAT_RULES.ARENA_HALF_WIDTH + 2.4 || p.hasHit) {
        this.projectiles.splice(i, 1);
        continue;
      }

      const defenderIdx = p.ownerIndex === 0 ? 1 : 0;
      const attacker = this.fighters[p.ownerIndex];
      const defender = this.fighters[defenderIdx];

      if (!this.canBeHit(defender)) continue;

      const projBox: BoxRect = {
        x: p.x,
        y: p.y,
        w: p.radius * 2,
        h: p.radius * 2,
      };
      const hurtbox = this.getHurtbox(defender);

      if (boxesOverlap(projBox, hurtbox)) {
        p.hasHit = true;
        this.applyHitOrBlock(attacker, defender, {
          left: false,
          right: false,
          up: false,
          down: false,
          block: defender.state === 'block' || defender.state === 'blockstun',
          light: false,
          heavy: false,
          special: false,
          super: false,
          dodgeBack: false,
        }, {
          damage: p.damage,
          chipRatio: p.chipRatio,
          hitstunFrames: p.hitstunFrames,
          blockstunFrames: p.blockstunFrames,
          knockbackX: p.knockbackX,
          knockbackY: p.knockbackY,
          knockdown: p.knockdown,
          meterGainOnHit: p.isSuperBlast ? 0 : 12,
          hitstopFrames: p.hitstopFrames,
          cameraShake: p.cameraShake,
          hitX: p.x,
          hitY: p.y,
          attackFacing: p.facing,
          isMagic: true,
        });
        this.projectiles.splice(i, 1);
      }
    }
  }

  public getDebugBoxes(): DebugBoxInfo {
    const p1Hit = this.getActiveHitbox(this.fighters[0]);
    const p2Hit = this.getActiveHitbox(this.fighters[1]);
    return {
      p1Hurtbox: this.getHurtbox(this.fighters[0]),
      p2Hurtbox: this.getHurtbox(this.fighters[1]),
      p1Hitbox: p1Hit ? p1Hit.box : null,
      p2Hitbox: p2Hit ? p2Hit.box : null,
      p1Pushbox: this.getPushbox(this.fighters[0]),
      p2Pushbox: this.getPushbox(this.fighters[1]),
      projectiles: this.projectiles.map((p) => ({
        x: p.x,
        y: p.y,
        w: p.radius * 2,
        h: p.radius * 2,
      })),
    };
  }

  public getHudSnapshot(): HudSnapshot {
    const f1 = this.fighters[0];
    const f2 = this.fighters[1];
    const c1 = FIGHTERS[f1.fighterId];
    const c2 = FIGHTERS[f2.fighterId];

    let bannerText = '';
    let bannerSubtext = '';
    if (this.phase === 'intro_round') {
      bannerText = `ROUND ${this.roundNumber}`;
      bannerSubtext = f1.roundWins === 1 && f2.roundWins === 1 ? 'FINAL ROUND' : 'BEST OF THREE';
    } else if (this.phase === 'intro_fight') {
      bannerText = 'FIGHT';
      bannerSubtext = '';
    } else if (this.phase === 'ko_slowmo') {
      bannerText = 'K.O.';
      bannerSubtext = '';
    } else if (this.phase === 'round_end') {
      if (this.winnerIndex === -1) {
        bannerText = 'DRAW';
        bannerSubtext = 'DOUBLE STANDOFF';
      } else if (this.timerFrames <= 0 && f1.health > 0 && f2.health > 0) {
        bannerText = 'TIME OVER';
        bannerSubtext = this.winnerIndex === 0 ? `${c1.name} takes the round` : `${c2.name} takes the round`;
      } else {
        bannerText = 'K.O.';
        bannerSubtext = this.winnerIndex === 0 ? `${c1.name} wins round ${this.roundNumber}` : `${c2.name} wins round ${this.roundNumber}`;
      }
    }

    return {
      phase: this.phase,
      roundNumber: this.roundNumber,
      timerSeconds: Math.max(0, Math.ceil(this.timerFrames / COMBAT_RULES.FPS)),
      bannerText,
      bannerSubtext,
      p1: {
        fighterId: f1.fighterId,
        name: c1.name,
        health: f1.health,
        maxHealth: f1.maxHealth,
        ghostHealth: f1.ghostHealth,
        meter: f1.meter,
        roundWins: f1.roundWins,
        comboCount: f1.comboCount,
        state: f1.state,
        currentMove: f1.currentMove,
        stateFrame: f1.stateFrame,
        dodgeCooldownRatio: f1.dodgeCooldownFrames / Math.max(1, c1.dodge.cooldownFrames),
        maxCombo: f1.maxCombo,
        totalDamageDealt: f1.totalDamageDealt,
        isMirror: false,
      },
      p2: {
        fighterId: f2.fighterId,
        name: c2.name,
        health: f2.health,
        maxHealth: f2.maxHealth,
        ghostHealth: f2.ghostHealth,
        meter: f2.meter,
        roundWins: f2.roundWins,
        comboCount: f2.comboCount,
        state: f2.state,
        currentMove: f2.currentMove,
        stateFrame: f2.stateFrame,
        dodgeCooldownRatio: f2.dodgeCooldownFrames / Math.max(1, c2.dodge.cooldownFrames),
        maxCombo: f2.maxCombo,
        totalDamageDealt: f2.totalDamageDealt,
        isMirror: this.isMirrorMatch,
      },
      winnerIndex: this.winnerIndex,
      debugBoxes: this.getDebugBoxes(),
    };
  }
}
