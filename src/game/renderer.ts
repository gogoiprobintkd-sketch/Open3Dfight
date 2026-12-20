import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { buildTempleArena, type ArenaHandle } from './arena';
import { soundManager } from './audio';
import { CpuOpponent } from './ai';
import { FightEngine } from './engine';
import { COMBAT_RULES, FIGHTER_ORDER } from './fighters';
import { FighterModel, modelAssetCache } from './fighterModel';
import { emptyInput, InputManager } from './input';
import { TitleStage } from './titleStage';
import { VfxManager } from './vfx';
import type {
  BoxRect,
  FighterId,
  HudSnapshot,
  LoadProgress,
  MatchSelection,
} from './types';

function detectSoftwareGl(): boolean {
  try {
    const gl = document.createElement('canvas').getContext('webgl2');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param));
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return true;
  }
}

class DebugBoxOverlay {
  public readonly group = new THREE.Group();
  private readonly p1Hurt: THREE.Mesh;
  private readonly p2Hurt: THREE.Mesh;
  private readonly p1Hit: THREE.Mesh;
  private readonly p2Hit: THREE.Mesh;
  private readonly p1Push: THREE.Mesh;
  private readonly p2Push: THREE.Mesh;
  private readonly projBoxes: THREE.Mesh[] = [];
  private readonly boxGeo = new THREE.PlaneGeometry(1, 1);
  private readonly disposables: Array<{ dispose: () => void }> = [];

  constructor() {
    this.disposables.push(this.boxGeo);
    const mk = (color: number, opacity: number) => {
      const mat = new THREE.MeshBasicMaterial({
        color,
        transparent: true,
        opacity,
        side: THREE.DoubleSide,
        depthTest: false,
        depthWrite: false,
      });
      this.disposables.push(mat);
      const m = new THREE.Mesh(this.boxGeo, mat);
      m.renderOrder = 20;
      const wireGeo = new THREE.EdgesGeometry(this.boxGeo);
      const wireMat = new THREE.LineBasicMaterial({ color, depthTest: false });
      this.disposables.push(wireGeo, wireMat);
      m.add(new THREE.LineSegments(wireGeo, wireMat));
      this.group.add(m);
      return m;
    };

    this.p1Hurt = mk(0x22c55e, 0.22);
    this.p2Hurt = mk(0x22c55e, 0.22);
    this.p1Hit = mk(0xef4444, 0.34);
    this.p2Hit = mk(0xef4444, 0.34);
    this.p1Push = mk(0xfacc15, 0.14);
    this.p2Push = mk(0xfacc15, 0.14);

    for (let i = 0; i < 4; i++) {
      const pm = mk(0x38bdf8, 0.32);
      pm.visible = false;
      this.projBoxes.push(pm);
    }

    this.group.visible = false;
  }

  private place(mesh: THREE.Mesh, rect: BoxRect | null, z: number): void {
    if (!rect) {
      mesh.visible = false;
      return;
    }
    mesh.visible = true;
    mesh.position.set(rect.x, rect.y, z);
    mesh.scale.set(rect.w, rect.h, 1);
  }

  public update(snapshot: HudSnapshot, visible: boolean): void {
    this.group.visible = visible;
    if (!visible) return;
    const b = snapshot.debugBoxes;
    this.place(this.p1Push, b.p1Pushbox, 0.45);
    this.place(this.p2Push, b.p2Pushbox, 0.45);
    this.place(this.p1Hurt, b.p1Hurtbox, 0.5);
    this.place(this.p2Hurt, b.p2Hurtbox, 0.5);
    this.place(this.p1Hit, b.p1Hitbox, 0.55);
    this.place(this.p2Hit, b.p2Hitbox, 0.55);

    for (let i = 0; i < this.projBoxes.length; i++) {
      this.place(this.projBoxes[i], b.projectiles[i] ?? null, 0.58);
    }
  }

  public dispose(): void {
    for (const d of this.disposables) {
      d.dispose();
    }
  }
}

export interface GameControllerCallbacks {
  onHudUpdate: (snapshot: HudSnapshot, fps: number) => void;
  onMatchEnd: (snapshot: HudSnapshot) => void;
  onPauseToggle: () => void;
  onDebugToggle: () => void;
  onContextError: (msg: string) => void;
  onTitleFighterLit?: (index: number) => void;
  onTitleSlam?: () => void;
}

export class GameController {
  private readonly mountEl: HTMLElement;
  private readonly callbacks: GameControllerCallbacks;
  private readonly isSoftwareGl: boolean;
  private readonly reducedMotion: boolean;
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene: THREE.Scene;
  private readonly camera: THREE.PerspectiveCamera;
  private readonly arena: ArenaHandle;
  private readonly vfx: VfxManager;
  private readonly debugOverlay: DebugBoxOverlay;
  private readonly pmremTarget: THREE.WebGLRenderTarget;
  private readonly input: InputManager;
  private readonly cpu = new CpuOpponent('normal');
  private readonly hemiLight: THREE.HemisphereLight;
  private readonly keyLight: THREE.DirectionalLight;
  private readonly rimLight: THREE.DirectionalLight;

  private engine: FightEngine | null = null;
  private fighterModels: [FighterModel | null, FighterModel | null] = [null, null];
  private titleStage: TitleStage | null = null;
  private titleShake = 0;

  private mode: 'showcase' | 'fight' = 'showcase';
  private paused = false;
  private showDebug = false;
  private disposed = false;

  private frameId = 0;
  private lastTimeMs = 0;
  private accumulator = 0;
  private elapsedTime = 0;
  private hudEmitCounter = 0;
  private matchEndEmitted = false;

  private cameraShake = 0;
  private camX = 0;
  private camY = 1.65;
  private camZ = 9.4;

  private fpsCounter = 0;
  private fpsAccum = 0;
  private currentFps = 60;

  private readonly onResizeBound: () => void;
  private readonly onContextLostBound: (e: Event) => void;

  constructor(mountEl: HTMLElement, callbacks: GameControllerCallbacks) {
    this.mountEl = mountEl;
    this.callbacks = callbacks;
    this.isSoftwareGl = detectSoftwareGl();
    this.reducedMotion =
      typeof window !== 'undefined' &&
      Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);

    this.renderer = new THREE.WebGLRenderer({
      antialias: !this.isSoftwareGl,
      powerPreference: 'high-performance',
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.12;
    this.renderer.setPixelRatio(this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
    this.renderer.shadowMap.enabled = !this.isSoftwareGl;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.setSize(mountEl.clientWidth || window.innerWidth, mountEl.clientHeight || window.innerHeight);

    mountEl.innerHTML = '';
    mountEl.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x18111f);
    // Subtle fog only affects 3D floor/stones, never the unlit arena.webp backdrop
    this.scene.fog = new THREE.FogExp2(0x3a2638, 0.014);

    const aspect = (mountEl.clientWidth || window.innerWidth) / Math.max(1, mountEl.clientHeight || window.innerHeight);
    this.camera = new THREE.PerspectiveCamera(40, aspect, 0.1, 140);
    this.camera.position.set(0, 2.0, 9.6);
    this.camera.lookAt(0, 1.15, 0);

    // Studio environment map for crisp metallic reflections on swords, armor & brass
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.pmremTarget = pmrem.fromScene(new RoomEnvironment(), 0.04);
    this.scene.environment = this.pmremTarget.texture;
    pmrem.dispose();

    // Lighting matched to sunset temple valley:
    // 1. Weak purple overhead hemisphere fill
    this.hemiLight = new THREE.HemisphereLight(0xa480c4, 0x5c463d, 0.56);
    this.scene.add(this.hemiLight);

    // 2. Soft neutral front light (ONLY shadow-casting light) so faces & clothes stay clearly visible
    this.keyLight = new THREE.DirectionalLight(0xfff4ea, 1.65);
    this.keyLight.position.set(1.5, 9.5, 11.5);
    this.keyLight.castShadow = !this.isSoftwareGl;
    this.keyLight.shadow.mapSize.set(1024, 1024);
    this.keyLight.shadow.camera.near = 1;
    this.keyLight.shadow.camera.far = 34;
    this.keyLight.shadow.camera.left = -12;
    this.keyLight.shadow.camera.right = 12;
    this.keyLight.shadow.camera.top = 7;
    this.keyLight.shadow.camera.bottom = -3;
    this.keyLight.shadow.bias = -0.0005;
    this.keyLight.shadow.normalBias = 0.02;
    this.scene.add(this.keyLight);

    // 3. Warm orange rim light from behind matching the setting sun at 54%, 42%
    this.rimLight = new THREE.DirectionalLight(0xff8c3a, 1.85);
    this.rimLight.position.set(1.5, 4.8, -12);
    this.scene.add(this.rimLight);

    // Build dusk temple arena, VFX pool & debug box overlay
    this.arena = buildTempleArena(this.renderer, this.isSoftwareGl);
    this.scene.add(this.arena.group);

    this.vfx = new VfxManager();
    this.scene.add(this.vfx.group);

    this.debugOverlay = new DebugBoxOverlay();
    this.scene.add(this.debugOverlay.group);

    this.input = new InputManager({
      getFacing: () => {
        if (!this.engine) return [1, -1];
        return [this.engine.fighters[0].facing, this.engine.fighters[1].facing];
      },
      onPause: () => {
        if (this.mode === 'fight') this.callbacks.onPauseToggle();
      },
      onToggleDebug: () => {
        this.showDebug = !this.showDebug;
        this.callbacks.onDebugToggle();
      },
    });
    this.input.attach();

    this.onResizeBound = () => this.handleResize();
    window.addEventListener('resize', this.onResizeBound);

    this.onContextLostBound = (e: Event) => {
      e.preventDefault();
      this.callbacks.onContextError('WebGL graphics context was lost. Please reload the page to restore the arena.');
    };
    this.renderer.domElement.addEventListener('webglcontextlost', this.onContextLostBound);

    if (!this.isSoftwareGl) {
      this.renderer.compile(this.scene, this.camera);
    }

    this.lastTimeMs = performance.now();
    this.tick();
  }

  public async preloadAssets(onProgress: (p: LoadProgress) => void): Promise<Record<FighterId, 'glb' | 'placeholder'>> {
    const sources: Record<FighterId, 'glb' | 'placeholder'> = {
      swordsman: 'placeholder',
      fourarms: 'placeholder',
      wizard: 'placeholder',
    };

    const labels = ['Loading temple arena...', 'Checking Swordsman model...', 'Checking Four Arms model...', 'Checking Wizard model...'];
    onProgress({ progress: 12, status: labels[0], modelSources: { ...sources } });

    for (let i = 0; i < FIGHTER_ORDER.length; i++) {
      const id = FIGHTER_ORDER[i];
      onProgress({
        progress: 24 + i * 24,
        status: labels[i + 1],
        modelSources: { ...sources },
      });
      sources[id] = await modelAssetCache.tryLoad(id);
    }

    onProgress({ progress: 96, status: 'Preparing fighters...', modelSources: { ...sources } });
    this.buildShowcaseModels();
    onProgress({ progress: 100, status: 'Ready', modelSources: { ...sources } });
    return sources;
  }

  private clearFighterModels(): void {
    for (let i = 0; i < 2; i++) {
      const m = this.fighterModels[i];
      if (m) {
        this.scene.remove(m.root);
        m.dispose();
        this.fighterModels[i] = null;
      }
    }
  }

  private clearShowcaseModels(): void {
    if (this.titleStage) {
      this.scene.remove(this.titleStage.group);
      this.titleStage.dispose();
      this.titleStage = null;
    }
    this.titleShake = 0;
  }

  private applyArenaLighting(forTitle: boolean): void {
    if (forTitle) {
      this.hemiLight.intensity = 0.32;
      this.keyLight.intensity = 0.62;
      this.rimLight.intensity = 0.55;
      this.renderer.toneMappingExposure = 0.92;
      (this.scene.fog as THREE.FogExp2).density = 0.022;
    } else {
      this.hemiLight.intensity = 0.56;
      this.keyLight.intensity = 1.65;
      this.rimLight.intensity = 1.85;
      this.renderer.toneMappingExposure = 1.1;
      (this.scene.fog as THREE.FogExp2).density = 0.014;
    }
  }

  private buildShowcaseModels(): void {
    this.clearFighterModels();
    this.clearShowcaseModels();
    this.mode = 'showcase';
    this.debugOverlay.group.visible = false;
    this.applyArenaLighting(true);

    this.titleStage = new TitleStage(this.isSoftwareGl, this.reducedMotion);
    this.scene.add(this.titleStage.group);
  }

  public skipTitleIntro(): void {
    this.titleStage?.skipIntro();
    this.titleShake = 0;
  }

  public enterShowcase(): void {
    this.paused = false;
    this.engine = null;
    this.vfx.clearAll();
    this.buildShowcaseModels();
  }

  public startFight(selection: MatchSelection): void {
    this.clearShowcaseModels();
    this.clearFighterModels();
    this.vfx.clearAll();
    soundManager.stopTitleMusic();
    this.applyArenaLighting(false);

    this.mode = 'fight';
    this.paused = false;
    this.matchEndEmitted = false;
    this.cameraShake = 0;
    this.accumulator = 0;
    this.input.clearBuffers();
    this.cpu.setDifficulty(selection.difficulty);

    this.engine = new FightEngine(selection);
    this.engine.startRound();

    const isMirror = selection.p1Fighter === selection.p2Fighter;
    this.fighterModels[0] = new FighterModel(selection.p1Fighter, false);
    this.fighterModels[1] = new FighterModel(selection.p2Fighter, isMirror);
    this.scene.add(this.fighterModels[0].root);
    this.scene.add(this.fighterModels[1].root);

    this.camX = 0;
    this.camY = 1.65;
    this.camZ = 9.0;

    // Emit initial snapshot immediately
    const snap = this.engine.getHudSnapshot();
    this.callbacks.onHudUpdate(snap, this.currentFps);
  }

  public rematch(): void {
    if (!this.engine) return;
    this.vfx.clearAll();
    this.paused = false;
    this.matchEndEmitted = false;
    this.cameraShake = 0;
    this.accumulator = 0;
    this.input.clearBuffers();
    this.cpu.reset();
    this.engine.resetMatch();
    const snap = this.engine.getHudSnapshot();
    this.callbacks.onHudUpdate(snap, this.currentFps);
  }

  public setPaused(p: boolean): void {
    this.paused = p;
    this.lastTimeMs = performance.now();
  }

  public setShowDebug(show: boolean): void {
    this.showDebug = show;
  }

  public getShowDebug(): boolean {
    return this.showDebug;
  }

  private handleResize(): void {
    if (this.disposed) return;
    const w = this.mountEl.clientWidth || window.innerWidth;
    const h = Math.max(1, this.mountEl.clientHeight || window.innerHeight);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
    this.renderer.setPixelRatio(this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
  }

  private processEvents(): void {
    if (!this.engine) return;
    const events = this.engine.drainEvents();
    for (const ev of events) {
      if (ev.type === 'sfx') {
        soundManager.play(ev.sound, ev.intensity);
      } else if (ev.type === 'vfx') {
        this.vfx.handleEvent(ev);
      } else if (ev.type === 'camera_shake') {
        this.cameraShake = Math.min(0.65, Math.max(this.cameraShake, ev.amount));
      }
    }
  }

  private afterDraw(cb: () => void): void {
    const gl = this.renderer.getContext() as WebGL2RenderingContext;
    if (!gl || !gl.fenceSync) {
      this.frameId = window.setTimeout(cb, 80);
      return;
    }
    const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl.flush();
    const poll = () => {
      if (this.disposed) {
        if (sync) gl.deleteSync(sync);
        return;
      }
      const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
      if (state === gl.UNSIGNALED) {
        this.frameId = window.setTimeout(poll, 5);
      } else {
        if (sync) gl.deleteSync(sync);
        this.frameId = window.setTimeout(cb, 80);
      }
    };
    this.frameId = window.setTimeout(poll, 5);
  }

  private tick = (): void => {
    if (this.disposed) return;

    const now = performance.now();
    const rawDt = Math.min(0.05, Math.max(0.001, (now - this.lastTimeMs) / 1000));
    this.lastTimeMs = now;

    // FPS tracking
    this.fpsCounter++;
    this.fpsAccum += rawDt;
    if (this.fpsAccum >= 0.45) {
      this.currentFps = Math.round(this.fpsCounter / this.fpsAccum);
      this.fpsCounter = 0;
      this.fpsAccum = 0;
    }

    if (!this.paused) {
      this.elapsedTime += rawDt;
      this.arena.update(this.elapsedTime, rawDt, this.camera.position.x, this.mode === 'fight');
    }

    if (this.mode === 'showcase') {
      if (this.titleStage) {
        const ev = this.titleStage.update(this.elapsedTime, rawDt);
        if (ev.fighterLit !== null) {
          this.callbacks.onTitleFighterLit?.(ev.fighterLit);
        }
        if (ev.titleSlam) {
          if (!this.reducedMotion) {
            this.titleShake = 0.24;
          }
          this.callbacks.onTitleSlam?.();
        }
      }

      // Gentle side-to-side drift (disabled for reduced motion)
      // Camera framed slightly higher & pulled back so the upper carved-stone title NEVER covers a fighter's face
      const driftX = this.reducedMotion ? 0 : Math.sin(this.elapsedTime * 0.26) * 0.62;
      let sx = 0;
      let sy = 0;
      if (this.titleShake > 0.005) {
        sx = (Math.random() - 0.5) * this.titleShake;
        sy = (Math.random() - 0.5) * this.titleShake;
        this.titleShake *= Math.exp(-12 * rawDt);
      } else {
        this.titleShake = 0;
      }
      const portraitPull = this.camera.aspect < 0.85 ? 2.4 : 0;
      this.camera.position.set(driftX + sx, 2.05 + sy, 8.65 + portraitPull);
      this.camera.lookAt(driftX * 0.25, 1.55, 0.2);
    } else if (this.engine) {
      if (!this.paused) {
        this.accumulator += rawDt;
        const fixedDt = COMBAT_RULES.FIXED_DT;
        let steps = 0;
        while (this.accumulator >= fixedDt && steps < 4) {
          const p1Input = this.input.sample(0);
          let p2Input = emptyInput();
          if (this.engine.selection.mode === 'pvp') {
            p2Input = this.input.sample(1);
          } else {
            const hasOwnProj = this.engine.projectiles.some((p) => p.ownerIndex === 1 && !p.hasHit);
            const hasFoeProj = this.engine.projectiles.some((p) => p.ownerIndex === 0 && !p.hasHit);
            p2Input = this.cpu.decide(this.engine.fighters[1], this.engine.fighters[0], hasOwnProj, hasFoeProj);
          }
          this.engine.step([p1Input, p2Input]);
          this.processEvents();
          this.accumulator -= fixedDt;
          steps++;
        }

        const vfxDt = rawDt * this.engine.timeScale;
        this.vfx.syncProjectiles(this.engine.projectiles, this.elapsedTime);
        this.vfx.update(vfxDt);

        if (this.fighterModels[0]) {
          this.fighterModels[0].update(this.engine.fighters[0], vfxDt);
        }
        if (this.fighterModels[1]) {
          this.fighterModels[1].update(this.engine.fighters[1], vfxDt);
        }
      }

      // Dynamic side-view 2.5D camera smoothly tracking & zooming to keep both fighters framed
      const f1 = this.engine.fighters[0];
      const f2 = this.engine.fighters[1];
      const midX = (f1.x + f2.x) * 0.5;
      const dist = Math.abs(f2.x - f1.x);
      const maxY = Math.max(f1.y, f2.y);

      const targetX = THREE.MathUtils.clamp(midX, -3.6, 3.6);
      const targetZ = this.engine.phase === 'ko_slowmo'
        ? THREE.MathUtils.clamp(dist * 0.65 + 5.6, 6.2, 10.6)
        : THREE.MathUtils.clamp(dist * 0.72 + 6.4, 7.6, 12.2);
      const targetY = 1.65 + maxY * 0.34;

      this.camX = THREE.MathUtils.damp(this.camX, targetX, 7, rawDt);
      this.camY = THREE.MathUtils.damp(this.camY, targetY, 6, rawDt);
      this.camZ = THREE.MathUtils.damp(this.camZ, targetZ, 5.5, rawDt);

      let shakeX = 0;
      let shakeY = 0;
      if (this.cameraShake > 0.005) {
        shakeX = (Math.random() - 0.5) * this.cameraShake * 0.9;
        shakeY = (Math.random() - 0.5) * this.cameraShake * 0.9;
        this.cameraShake *= Math.exp(-16 * rawDt);
      } else {
        this.cameraShake = 0;
      }

      this.camera.position.set(this.camX + shakeX, this.camY + shakeY, this.camZ);
      this.camera.lookAt(this.camX, 1.18 + maxY * 0.25, 0);

      // Debug box overlay & HUD updates
      const snap = this.engine.getHudSnapshot();
      this.debugOverlay.update(snap, this.showDebug);

      this.hudEmitCounter++;
      if (this.hudEmitCounter >= 2 || snap.phase === 'match_end') {
        this.hudEmitCounter = 0;
        this.callbacks.onHudUpdate(snap, this.currentFps);
      }

      if (snap.phase === 'match_end' && !this.matchEndEmitted) {
        this.matchEndEmitted = true;
        this.callbacks.onMatchEnd(snap);
      }
    }

    this.renderer.render(this.scene, this.camera);

    if (this.isSoftwareGl) {
      this.afterDraw(this.tick);
    } else {
      this.frameId = requestAnimationFrame(this.tick);
    }
  };

  public dispose(): void {
    this.disposed = true;
    soundManager.stopTitleMusic();
    cancelAnimationFrame(this.frameId);
    window.clearTimeout(this.frameId);
    window.removeEventListener('resize', this.onResizeBound);
    this.renderer.domElement.removeEventListener('webglcontextlost', this.onContextLostBound);
    this.input.detach();
    this.clearFighterModels();
    this.clearShowcaseModels();
    this.arena.dispose();
    this.vfx.dispose();
    this.debugOverlay.dispose();
    this.pmremTarget.dispose();
    this.renderer.dispose();
  }
}
