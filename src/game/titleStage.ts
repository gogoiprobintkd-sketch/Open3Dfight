import * as THREE from 'three';
import { FighterModel } from './fighterModel';
import type { FighterId, FighterRuntimeState } from './types';

export interface TitleStageEvents {
  /** Fired once per fighter reveal (0 = Swordsman, 1 = Four Arms, 2 = Wizard). */
  fighterLit: number | null;
  /** Fired once when the title slams in. */
  titleSlam: boolean;
}

interface FlagRig {
  geometry: THREE.PlaneGeometry;
  basePositions: Float32Array;
  phase: number;
  speed: number;
}

interface TitleSpark {
  active: boolean;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  life: number;
  maxLife: number;
  scale: number;
}

const INTRO_DURATION = 3.05;
const FIGHTER_REVEAL_TIMES = [0.62, 1.16, 1.7] as const;
const TITLE_SLAM_TIME = 2.22;

const EMBER_COUNT = 84;
const SPARK_COUNT = 72;
const _dummy = new THREE.Object3D();

function makeDummyState(id: FighterId, animTime: number): FighterRuntimeState {
  return {
    playerIndex: 0,
    fighterId: id,
    x: 0,
    y: 0,
    vx: 0,
    vy: 0,
    facing: 1,
    health: 100,
    maxHealth: 100,
    ghostHealth: 100,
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
    animTime,
  };
}

/**
 * Self-contained 3D title screen showcase stage:
 * - Triangle formation: Four Arms center-front, Swordsman left, Wizard right.
 * - Individual soft rim lights: blue (Swordsman), red (Four Arms), purple (Wizard).
 * - Moving temple banners/flags & rising floating embers.
 * - 3-second staggered reveal intro with sparks and camera shake callback.
 * Everything created here is disposed cleanly when a fight starts.
 */
export class TitleStage {
  public readonly group = new THREE.Group();
  private readonly disposables: Array<{ dispose: () => void }> = [];
  private readonly fighters: Array<{
    id: FighterId;
    model: FighterModel;
    rimLight: THREE.SpotLight | null;
    haloLight: THREE.PointLight | null;
    glowDisc: THREE.Mesh;
    targetIntensity: number;
    currentIntensity: number;
    baseRotationY: number;
  }> = [];

  private readonly flags: FlagRig[] = [];
  private readonly embers: THREE.InstancedMesh;
  private readonly emberSeeds: Float32Array;
  private readonly sparks: THREE.InstancedMesh;
  private readonly sparkPool: TitleSpark[] = [];
  private readonly depthVeil: THREE.Mesh;

  private introTime = 0;
  private introFinished = false;
  private revealFired = [false, false, false];
  private slamFired = false;
  private reducedMotion = false;
  private isSoftwareGl: boolean;

  constructor(isSoftwareGl: boolean, reducedMotion: boolean) {
    this.isSoftwareGl = isSoftwareGl;
    this.reducedMotion = reducedMotion;

    // Subtle atmospheric darkening/softening veil placed BEHIND the triangle fighters
    // so the existing temple arena feels darker and recessed while fighters pop forward.
    const veilGeo = this.track(new THREE.PlaneGeometry(42, 24));
    const veilMat = this.track(
      new THREE.MeshBasicMaterial({
        color: 0x0b0812,
        transparent: true,
        opacity: 0.56,
        depthWrite: false,
      }),
    );
    this.depthVeil = new THREE.Mesh(veilGeo, veilMat);
    this.depthVeil.position.set(0, 4.5, -1.65);
    this.group.add(this.depthVeil);

    // Triangle formation:
    // Swordsman (left, blue rim), Four Arms (center & closest, red rim), Wizard (right, purple rim)
    // Note: FighterModel faces +X by default, so rotation.y = -Math.PI/2 faces the camera (+Z).
    const specs: Array<{
      id: FighterId;
      x: number;
      z: number;
      rotY: number;
      rimColor: number;
      spotPos: [number, number, number];
      lightIntensity: number;
    }> = [
      {
        id: 'swordsman',
        x: -2.08,
        z: -0.18,
        rotY: -Math.PI * 0.5 + 0.34,
        rimColor: 0x3b82f6, // blue
        spotPos: [-3.3, 3.8, -1.35],
        lightIntensity: 19,
      },
      {
        id: 'fourarms',
        x: 0.0,
        z: 1.48,
        rotY: -Math.PI * 0.5,
        rimColor: 0xef4444, // red
        spotPos: [0.0, 4.1, 0.2],
        lightIntensity: 24,
      },
      {
        id: 'wizard',
        x: 2.08,
        z: -0.18,
        rotY: -Math.PI * 0.5 - 0.34,
        rimColor: 0xa855f7, // purple
        spotPos: [3.3, 3.8, -1.35],
        lightIntensity: 19,
      },
    ];

    const discGeo = this.track(new THREE.CircleGeometry(1.15, 24));
    for (const s of specs) {
      const model = new FighterModel(s.id, false);
      model.root.position.set(s.x, 0, s.z);
      model.root.rotation.y = s.rotY;
      this.group.add(model.root);

      // Soft colored rim light per fighter
      let rimLight: THREE.SpotLight | null = null;
      let haloLight: THREE.PointLight | null = null;
      if (!this.isSoftwareGl) {
        rimLight = new THREE.SpotLight(s.rimColor, 0, 9.5, Math.PI * 0.28, 0.72, 1.35);
        rimLight.position.set(s.spotPos[0], s.spotPos[1], s.spotPos[2]);
        rimLight.target.position.set(s.x, 1.05, s.z);
        this.group.add(rimLight);
        this.group.add(rimLight.target);

        haloLight = new THREE.PointLight(s.rimColor, 0, 5.2, 1.6);
        haloLight.position.set(s.x, 1.25, s.z + 0.85);
        this.group.add(haloLight);
      }

      // Ground glow pool matching each fighter's rim color (works cleanly on both GPU & software WebGL)
      const discMat = this.track(
        new THREE.MeshBasicMaterial({
          color: s.rimColor,
          transparent: true,
          opacity: 0,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        }),
      );
      const glowDisc = new THREE.Mesh(discGeo, discMat);
      glowDisc.rotation.x = -Math.PI / 2;
      glowDisc.position.set(s.x, 0.02, s.z);
      this.group.add(glowDisc);

      this.fighters.push({
        id: s.id,
        model,
        rimLight,
        haloLight,
        glowDisc,
        targetIntensity: s.lightIntensity,
        currentIntensity: 0,
        baseRotationY: s.rotY,
      });
    }

    // Build swaying temple battle flags flanking the scene behind the triangle
    this.buildFlags();

    // Floating ambient embers rising gently across the dark courtyard
    const emberGeo = this.track(new THREE.BoxGeometry(0.045, 0.045, 0.045));
    const emberMat = this.track(
      new THREE.MeshBasicMaterial({
        color: 0xffb347,
        transparent: true,
        opacity: 0.9,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    );
    this.embers = new THREE.InstancedMesh(emberGeo, emberMat, EMBER_COUNT);
    this.embers.frustumCulled = false;
    this.embers.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.emberSeeds = new Float32Array(EMBER_COUNT * 4);
    for (let i = 0; i < EMBER_COUNT; i++) {
      this.emberSeeds[i * 4 + 0] = (Math.random() - 0.5) * 11.5; // x
      this.emberSeeds[i * 4 + 1] = Math.random(); // y phase
      this.emberSeeds[i * 4 + 2] = -2.2 + Math.random() * 5.6; // z
      this.emberSeeds[i * 4 + 3] = 0.28 + Math.random() * 0.42; // rise speed
    }
    this.group.add(this.embers);

    // Burst sparks for the title slam moment
    const sparkGeo = this.track(new THREE.BoxGeometry(0.06, 0.06, 0.06));
    const sparkMat = this.track(
      new THREE.MeshBasicMaterial({
        color: 0xfcd34d,
        transparent: true,
        opacity: 0.95,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    );
    this.sparks = new THREE.InstancedMesh(sparkGeo, sparkMat, SPARK_COUNT);
    this.sparks.frustumCulled = false;
    this.sparks.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    for (let i = 0; i < SPARK_COUNT; i++) {
      this.sparkPool.push({
        active: false,
        x: 0,
        y: -100,
        z: 0,
        vx: 0,
        vy: 0,
        vz: 0,
        life: 0,
        maxLife: 1,
        scale: 0,
      });
      _dummy.position.set(0, -100, 0);
      _dummy.scale.setScalar(0);
      _dummy.updateMatrix();
      this.sparks.setMatrixAt(i, _dummy.matrix);
    }
    this.group.add(this.sparks);

    // Ensure reduced motion starts visibly without waiting through aggressive flashes
    if (this.reducedMotion) {
      this.skipIntro();
    }
  }

  private track<T extends { dispose: () => void }>(item: T): T {
    this.disposables.push(item);
    return item;
  }

  private buildFlags(): void {
    const poleMat = this.track(
      new THREE.MeshStandardMaterial({
        color: 0x3a2b20,
        roughness: 0.72,
        metalness: 0.3,
      }),
    );
    const goldMat = this.track(
      new THREE.MeshStandardMaterial({
        color: 0xb8862f,
        roughness: 0.32,
        metalness: 0.85,
      }),
    );
    const poleGeo = this.track(new THREE.CylinderGeometry(0.045, 0.06, 4.9, 8));
    const finialGeo = this.track(new THREE.ConeGeometry(0.095, 0.28, 6));
    const barGeo = this.track(new THREE.CylinderGeometry(0.025, 0.025, 0.86, 6));

    const flagSpecs = [
      { x: -4.25, z: -1.1, color: 0x1e3a5f, phase: 0.0, speed: 2.1 },
      { x: -2.85, z: -2.55, color: 0x6b1d1d, phase: 1.4, speed: 1.9 },
      { x: 2.85, z: -2.55, color: 0x6b1d1d, phase: 2.6, speed: 2.0 },
      { x: 4.25, z: -1.1, color: 0x3e225c, phase: 0.8, speed: 2.25 },
    ];

    for (const fs of flagSpecs) {
      const stand = new THREE.Group();
      stand.position.set(fs.x, 0, fs.z);

      const pole = new THREE.Mesh(poleGeo, poleMat);
      pole.position.y = 2.45;
      stand.add(pole);

      const finial = new THREE.Mesh(finialGeo, goldMat);
      finial.position.y = 5.0;
      stand.add(finial);

      const crossBar = new THREE.Mesh(barGeo, goldMat);
      crossBar.rotation.z = Math.PI / 2;
      crossBar.position.set(0, 4.55, 0.08);
      stand.add(crossBar);

      const clothGeo = this.track(new THREE.PlaneGeometry(0.76, 2.35, 6, 12));
      const clothMat = this.track(
        new THREE.MeshStandardMaterial({
          color: fs.color,
          roughness: 0.85,
          metalness: 0.08,
          side: THREE.DoubleSide,
        }),
      );
      const cloth = new THREE.Mesh(clothGeo, clothMat);
      cloth.position.set(0, 3.36, 0.1);
      stand.add(cloth);

      const basePositions = new Float32Array(
        (clothGeo.attributes.position as THREE.BufferAttribute).array as Float32Array,
      );
      this.flags.push({
        geometry: clothGeo,
        basePositions,
        phase: fs.phase,
        speed: fs.speed,
      });

      this.group.add(stand);
    }
  }

  private triggerTitleSparks(): void {
    for (let i = 0; i < SPARK_COUNT; i++) {
      const sp = this.sparkPool[i];
      sp.active = true;
      sp.x = (Math.random() - 0.5) * 4.4;
      sp.y = 2.85 + (Math.random() - 0.5) * 0.55;
      sp.z = 0.8 + (Math.random() - 0.5) * 0.8;
      const ang = Math.random() * Math.PI * 2;
      const spd = 1.6 + Math.random() * 5.2;
      sp.vx = Math.cos(ang) * spd;
      sp.vy = Math.sin(ang) * spd * 0.6 + 1.4;
      sp.vz = (Math.random() - 0.5) * 2.2;
      sp.maxLife = 0.45 + Math.random() * 0.55;
      sp.life = sp.maxLife;
      sp.scale = 0.7 + Math.random() * 1.1;
    }
  }

  public skipIntro(): void {
    this.introTime = INTRO_DURATION;
    this.introFinished = true;
    this.revealFired = [true, true, true];
    this.slamFired = true;
    for (const f of this.fighters) {
      f.currentIntensity = f.targetIntensity;
      if (f.rimLight) f.rimLight.intensity = f.targetIntensity;
      if (f.haloLight) f.haloLight.intensity = f.targetIntensity * 0.36;
      (f.glowDisc.material as THREE.MeshBasicMaterial).opacity = 0.3;
    }
    this.depthVeil.visible = true;
    (this.depthVeil.material as THREE.MeshBasicMaterial).opacity = 0.56;
  }

  public update(elapsedTime: number, dt: number): TitleStageEvents {
    const events: TitleStageEvents = { fighterLit: null, titleSlam: false };

    if (!this.introFinished) {
      this.introTime += dt;

      for (let i = 0; i < 3; i++) {
        if (!this.revealFired[i] && this.introTime >= FIGHTER_REVEAL_TIMES[i]) {
          this.revealFired[i] = true;
          events.fighterLit = i;
        }
      }

      if (!this.slamFired && this.introTime >= TITLE_SLAM_TIME) {
        this.slamFired = true;
        events.titleSlam = true;
        if (!this.reducedMotion) {
          this.triggerTitleSparks();
        }
      }

      if (this.introTime >= INTRO_DURATION) {
        this.introFinished = true;
      }
    }

    // Smoothly ramp each fighter's rim light & ground halo when revealed
    for (let i = 0; i < this.fighters.length; i++) {
      const f = this.fighters[i];
      const revealed = this.revealFired[i];
      const target = revealed ? f.targetIntensity : 0;
      f.currentIntensity = THREE.MathUtils.damp(f.currentIntensity, target, 8.5, dt);

      const pulse = revealed ? 0.94 + Math.sin(elapsedTime * 2.2 + i * 1.4) * 0.08 : 0;
      if (f.rimLight) {
        f.rimLight.intensity = f.currentIntensity * pulse;
      }
      if (f.haloLight) {
        f.haloLight.intensity = f.currentIntensity * 0.38 * pulse;
      }
      const glowRatio = f.targetIntensity > 0 ? f.currentIntensity / f.targetIntensity : 0;
      (f.glowDisc.material as THREE.MeshBasicMaterial).opacity = glowRatio * 0.28 * pulse;

      // Idle breathing animation only
      const dummy = makeDummyState(f.id, elapsedTime + i * 0.85);
      dummy.x = f.model.root.position.x;
      dummy.facing = 1;
      const origX = f.model.root.position.x;
      const origZ = f.model.root.position.z;
      f.model.update(dummy, dt);
      // Restore triangle coordinates & camera-facing angle after update
      f.model.root.position.set(origX, 0, origZ);
      f.model.root.rotation.y = f.baseRotationY;
    }

    // Gently darken veil fade as intro progresses
    const veilOpacity = this.introTime < 0.55 ? 0.82 : 0.56;
    const veilMat = this.depthVeil.material as THREE.MeshBasicMaterial;
    veilMat.opacity = THREE.MathUtils.damp(veilMat.opacity, veilOpacity, 4, dt);

    // Moving temple flags (gentle wind wave)
    if (!this.reducedMotion) {
      for (const flag of this.flags) {
        const attr = flag.geometry.attributes.position as THREE.BufferAttribute;
        const arr = attr.array as Float32Array;
        const base = flag.basePositions;
        for (let i = 0; i < arr.length; i += 3) {
          const bx = base[i];
          const by = base[i + 1];
          // Top edge (by ~ +1.175) is pinned to crossbar; bottom sways freely
          const weight = THREE.MathUtils.clamp((1.175 - by) / 2.35, 0, 1);
          const wave =
            Math.sin(elapsedTime * flag.speed + by * 1.9 + flag.phase) * 0.16 +
            Math.cos(elapsedTime * flag.speed * 0.7 + bx * 2.2 + flag.phase) * 0.05;
          arr[i + 2] = base[i + 2] + wave * weight;
          arr[i] = bx + Math.sin(elapsedTime * flag.speed * 0.5 + flag.phase) * 0.04 * weight;
        }
        attr.needsUpdate = true;
        flag.geometry.computeVertexNormals();
      }
    }

    // Update floating embers
    for (let i = 0; i < EMBER_COUNT; i++) {
      const bx = this.emberSeeds[i * 4 + 0];
      const offset = this.emberSeeds[i * 4 + 1];
      const bz = this.emberSeeds[i * 4 + 2];
      const speed = this.emberSeeds[i * 4 + 3];
      const p = (elapsedTime * speed * 0.28 + offset) % 1;
      const sway = this.reducedMotion ? 0 : Math.sin(elapsedTime * 1.2 + i) * 0.28;
      _dummy.position.set(bx + sway, 0.1 + p * 6.2, bz);
      const s = Math.sin(p * Math.PI) * 1.25;
      _dummy.scale.setScalar(s);
      _dummy.rotation.set(elapsedTime * 0.8 + i, elapsedTime * 0.5, 0);
      _dummy.updateMatrix();
      this.embers.setMatrixAt(i, _dummy.matrix);
    }
    this.embers.instanceMatrix.needsUpdate = true;

    // Update slam burst sparks
    let sparkDirty = false;
    for (let i = 0; i < SPARK_COUNT; i++) {
      const sp = this.sparkPool[i];
      if (!sp.active) continue;
      sparkDirty = true;
      sp.life -= dt;
      if (sp.life <= 0) {
        sp.active = false;
        _dummy.position.set(0, -100, 0);
        _dummy.scale.setScalar(0);
        _dummy.updateMatrix();
        this.sparks.setMatrixAt(i, _dummy.matrix);
        continue;
      }
      sp.vy -= 7.5 * dt;
      sp.x += sp.vx * dt;
      sp.y += sp.vy * dt;
      sp.z += sp.vz * dt;
      const r = sp.life / sp.maxLife;
      _dummy.position.set(sp.x, sp.y, sp.z);
      _dummy.scale.setScalar(sp.scale * r);
      _dummy.rotation.set(r * 6 + i, r * 4, 0);
      _dummy.updateMatrix();
      this.sparks.setMatrixAt(i, _dummy.matrix);
    }
    if (sparkDirty) {
      this.sparks.instanceMatrix.needsUpdate = true;
    }

    return events;
  }

  public dispose(): void {
    for (const f of this.fighters) {
      f.model.dispose();
    }
    this.fighters.length = 0;
    for (const d of this.disposables) {
      d.dispose();
    }
  }
}
