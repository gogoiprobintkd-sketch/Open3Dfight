import { COMBAT_RULES, FIGHTERS } from './fighters';
import { emptyInput } from './input';
import type { Difficulty, FighterInput, FighterRuntimeState } from './types';

interface DifficultyParams {
  reactionIntervalFrames: number;
  blockChance: number;
  punishChance: number;
  mistakeChance: number;
  aggression: number;
  comboChance: number;
}

const PARAMS: Record<Difficulty, DifficultyParams> = {
  easy: {
    reactionIntervalFrames: 28,
    blockChance: 0.2,
    punishChance: 0.18,
    mistakeChance: 0.34,
    aggression: 0.42,
    comboChance: 0.15,
  },
  normal: {
    reactionIntervalFrames: 15,
    blockChance: 0.46,
    punishChance: 0.48,
    mistakeChance: 0.16,
    aggression: 0.62,
    comboChance: 0.45,
  },
  hard: {
    reactionIntervalFrames: 8,
    blockChance: 0.72,
    punishChance: 0.78,
    mistakeChance: 0.06,
    aggression: 0.78,
    comboChance: 0.72,
  },
};

/**
 * Computer opponent that strictly uses the exact same FighterInput & rules
 * as a human player. Difficulty alters reaction time, blocking, punishes,
 * and human mistakes — NEVER damage or stats.
 */
export class CpuOpponent {
  private difficulty: Difficulty;
  private decisionTimer = 0;
  private blockHoldTimer = 0;
  private moveHoldDir: -1 | 0 | 1 = 0;
  private moveHoldTimer = 0;

  constructor(difficulty: Difficulty) {
    this.difficulty = difficulty;
  }

  public setDifficulty(diff: Difficulty): void {
    this.difficulty = diff;
    this.reset();
  }

  public reset(): void {
    this.decisionTimer = 10;
    this.blockHoldTimer = 0;
    this.moveHoldDir = 0;
    this.moveHoldTimer = 0;
  }

  public decide(self: FighterRuntimeState, foe: FighterRuntimeState, hasOwnProjectile: boolean, hasFoeProjectile: boolean): FighterInput {
    const p = PARAMS[this.difficulty];
    const input = emptyInput();
    const cfg = FIGHTERS[self.fighterId];
    const dx = foe.x - self.x;
    const dist = Math.abs(dx);
    const forwardDir: -1 | 1 = self.facing;

    // Maintain active block hold
    if (this.blockHoldTimer > 0) {
      this.blockHoldTimer--;
      input.block = true;
      return input;
    }

    // Combo follow-up while own move connected
    if (self.state === 'attack' && self.moveConnected && self.currentMove === 'light') {
      if (Math.random() < p.comboChance) {
        if (self.meter >= COMBAT_RULES.MAX_METER && Math.random() < 0.55) {
          input.super = true;
        } else {
          input.heavy = true;
        }
        return input;
      }
    }

    // Hold planned movement direction between reactions
    if (this.moveHoldTimer > 0) {
      this.moveHoldTimer--;
      if (this.moveHoldDir < 0) input.left = true;
      else if (this.moveHoldDir > 0) input.right = true;
    }

    this.decisionTimer--;
    if (this.decisionTimer > 0) return input;

    // Next decision delay scales by difficulty
    this.decisionTimer = p.reactionIntervalFrames + Math.floor(Math.random() * Math.max(4, p.reactionIntervalFrames * 0.5));

    // Threat detection: enemy attacking nearby or incoming projectile
    const enemyAttacking = foe.state === 'attack' && dist < 3.1;
    if ((enemyAttacking || hasFoeProjectile) && Math.random() < p.blockChance) {
      if (self.fighterId === 'wizard' && self.dodgeCooldownFrames <= 0 && dist < 2.2 && Math.random() < 0.45) {
        input.dodgeBack = true;
        return input;
      }
      this.blockHoldTimer = 14 + Math.floor(Math.random() * 14);
      input.block = true;
      return input;
    }

    // Human mistake: occasionally hesitate or whiff a short poke
    if (Math.random() < p.mistakeChance) {
      if (Math.random() < 0.45) {
        this.moveHoldDir = -forwardDir as -1 | 1;
        this.moveHoldTimer = 12;
      } else {
        input.light = true;
      }
      return input;
    }

    // Punish recovery/whiffing opponent
    const foeRecovering = foe.state === 'attack' && foe.stateFrame > 18 && !foe.moveConnected;
    if (foeRecovering && Math.random() < p.punishChance) {
      if (dist <= cfg.moves.heavy.reach + 0.25) {
        input.heavy = true;
        return input;
      }
      if (self.fighterId === 'swordsman' && dist < 5.6) {
        input.special = true;
        return input;
      }
    }

    // Super opportunity when meter full
    if (self.meter >= COMBAT_RULES.MAX_METER && Math.random() < p.aggression * 0.52) {
      if (self.fighterId === 'wizard' && dist < 7.2) {
        input.super = true;
        return input;
      }
      if (dist <= cfg.moves.super.reach + 1.0) {
        input.super = true;
        return input;
      }
    }

    // Character-specific smart spacing & move choices
    if (self.fighterId === 'wizard') {
      if (dist < 1.9 && self.dodgeCooldownFrames <= 0 && Math.random() < 0.55) {
        input.dodgeBack = true;
        return input;
      }
      if (dist > 3.2 && !hasOwnProjectile && Math.random() < p.aggression * 0.72) {
        input.special = true;
        return input;
      }
      if (dist < 2.25 && Math.random() < p.aggression) {
        if (Math.random() < 0.55) input.heavy = true;
        else input.light = true;
        return input;
      }
      if (dist > 4.6) {
        this.moveHoldDir = forwardDir;
        this.moveHoldTimer = 14;
      } else {
        this.moveHoldDir = -forwardDir as -1 | 1;
        this.moveHoldTimer = 12;
      }
      return input;
    }

    if (self.fighterId === 'fourarms') {
      if (dist <= cfg.moves.special.reach + 0.1 && foe.state === 'block' && Math.random() < 0.75) {
        input.special = true; // Grab beats blocking!
        return input;
      }
      if (dist <= cfg.moves.light.reach + 0.2 && Math.random() < p.aggression) {
        const r = Math.random();
        if (r < 0.45) input.light = true;
        else if (r < 0.8) input.heavy = true;
        else input.special = true;
        return input;
      }
      if (dist > 1.55) {
        this.moveHoldDir = forwardDir;
        this.moveHoldTimer = 18;
        if (hasFoeProjectile && Math.random() < 0.35) {
          input.up = true;
        }
      }
      return input;
    }

    // Swordsman balanced spacing
    if (dist > 3.6 && dist < 6.0 && Math.random() < p.aggression * 0.5) {
      input.special = true; // Dash slash gap closer
      return input;
    }
    if (dist <= cfg.moves.heavy.reach + 0.15 && Math.random() < p.aggression) {
      if (Math.random() < 0.58) input.light = true;
      else input.heavy = true;
      return input;
    }
    if (dist > 2.2) {
      this.moveHoldDir = forwardDir;
      this.moveHoldTimer = 15;
    } else if (Math.random() < 0.22) {
      input.up = true;
    } else {
      this.moveHoldDir = -forwardDir as -1 | 1;
      this.moveHoldTimer = 9;
    }

    return input;
  }
}
