import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { FIGHTERS } from './fighters';
import type { FighterId, FighterRuntimeState, FighterTint } from './types';

export type AnimationKey =
  | 'idle'
  | 'walk'
  | 'jump'
  | 'crouch'
  | 'block'
  | 'light'
  | 'heavy'
  | 'special'
  | 'super'
  | 'hit'
  | 'knockdown'
  | 'win';

const CLIP_MATCHERS: Record<AnimationKey, RegExp> = {
  idle: /idle|stand|breath/i,
  walk: /walk|run|move/i,
  jump: /jump|air|leap/i,
  crouch: /crouch|duck|kneel/i,
  block: /block|guard|defend|parry/i,
  light: /light|jab|quick|slash1|attack1/i,
  heavy: /heavy|smash|cleave|spin|slash2|attack2/i,
  special: /special|dash|grab|throw|cast|projectile/i,
  super: /super|ultimate|storm|blast|barrage/i,
  hit: /hit|hurt|recoil|stagger|damage/i,
  knockdown: /knockdown|fall|ko|die|down/i,
  win: /win|victory|celebrate|taunt/i,
};

interface ProceduralRig {
  bodyGroup: THREE.Group;
  head: THREE.Object3D;
  torso: THREE.Object3D;
  armL: THREE.Group;
  armR: THREE.Group;
  armL2?: THREE.Group;
  armR2?: THREE.Group;
  legL: THREE.Group;
  legR: THREE.Group;
  weapon?: THREE.Object3D;
  crystalHalo?: THREE.Object3D;
  flashMaterials: THREE.MeshStandardMaterial[];
}

export interface LoadedGlbAsset {
  scene: THREE.Group;
  clips: THREE.AnimationClip[];
}

const TARGET_HEIGHT = 1.8;

/**
 * Shared GLB probe & loader cache so files in /public/models/*.glb
 * are fetched once, with Draco & Meshopt compression support.
 */
class ModelAssetCache {
  private loader: GLTFLoader | null = null;
  private cache = new Map<FighterId, LoadedGlbAsset | null>();

  private getLoader(): GLTFLoader {
    if (this.loader) return this.loader;
    const loader = new GLTFLoader();
    try {
      const draco = new DRACOLoader();
      draco.setDecoderPath('https://www.gstatic.com/draco/versioned/decoders/1.5.7/');
      loader.setDRACOLoader(draco);
    } catch {
      // Proceed without Draco if unavailable
    }
    try {
      loader.setMeshoptDecoder(MeshoptDecoder);
    } catch {
      // Proceed without Meshopt if unavailable
    }
    this.loader = loader;
    return loader;
  }

  public async tryLoad(fighterId: FighterId): Promise<'glb' | 'placeholder'> {
    if (this.cache.has(fighterId)) {
      return this.cache.get(fighterId) ? 'glb' : 'placeholder';
    }

    const url = FIGHTERS[fighterId].modelUrl;
    try {
      // Fast HEAD/GET check to skip SPA HTML fallback pages returned as 200 OK
      const controller = new AbortController();
      const timeout = window.setTimeout(() => controller.abort(), 3200);
      const res = await fetch(url, { method: 'GET', signal: controller.signal });
      window.clearTimeout(timeout);

      const contentType = (res.headers.get('content-type') ?? '').toLowerCase();
      if (!res.ok || contentType.includes('text/html') || contentType.includes('text/plain')) {
        this.cache.set(fighterId, null);
        return 'placeholder';
      }

      const buf = await res.arrayBuffer();
      // Validate GLB binary magic ("glTF" = 0x46546C67)
      if (buf.byteLength < 12) {
        this.cache.set(fighterId, null);
        return 'placeholder';
      }
      const view = new DataView(buf);
      const magic = view.getUint32(0, true);
      if (magic !== 0x46546c67) {
        this.cache.set(fighterId, null);
        return 'placeholder';
      }

      const loader = this.getLoader();
      const gltf = await new Promise<{ scene: THREE.Group; animations: THREE.AnimationClip[] }>(
        (resolve, reject) => {
          loader.parse(buf, '/models/', resolve, reject);
        },
      );

      this.cache.set(fighterId, {
        scene: gltf.scene,
        clips: gltf.animations ?? [],
      });
      return 'glb';
    } catch {
      this.cache.set(fighterId, null);
      return 'placeholder';
    }
  }

  public get(fighterId: FighterId): LoadedGlbAsset | null {
    return this.cache.get(fighterId) ?? null;
  }
}

export const modelAssetCache = new ModelAssetCache();

function cloneContactShadowTexture(): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createRadialGradient(size / 2, size / 2, 6, size / 2, size / 2, size / 2);
  grad.addColorStop(0, 'rgba(0, 0, 0, 0.58)');
  grad.addColorStop(0.55, 'rgba(0, 0, 0, 0.25)');
  grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Separates fighter 3D visuals from the headless combat engine.
 * Loads /models/<id>.glb if present (auto-scaled to 1.8m, feet on floor,
 * centered, clip-blended); otherwise builds a stylised composite placeholder
 * with articulated limbs and clear weapon silhouettes.
 */
export class FighterModel {
  public readonly root = new THREE.Group();
  private readonly modelPivot = new THREE.Group();
  private readonly contactShadow: THREE.Mesh;
  private readonly disposables: Array<{ dispose: () => void }> = [];
  private rig: ProceduralRig | null = null;
  private mixer: THREE.AnimationMixer | null = null;
  private actions: Partial<Record<AnimationKey, THREE.AnimationAction>> = {};
  private currentClipKey: AnimationKey | null = null;
  private glbHasClips = false;
  private glbFlashMaterials: THREE.MeshStandardMaterial[] = [];
  private glbBaseEmissive: number[] = [];
  private proceduralFlashBase: number[] = [];
  private shieldMesh: THREE.Mesh;
  private isMirror: boolean;
  public readonly fighterId: FighterId;
  private readonly tint: FighterTint;

  constructor(fighterId: FighterId, isMirror: boolean) {
    this.fighterId = fighterId;
    this.isMirror = isMirror;
    const cfg = FIGHTERS[fighterId];
    this.tint = isMirror ? cfg.mirrorTint : cfg.tint;

    this.root.add(this.modelPivot);

    // Soft grounded contact shadow plane
    const shadowTex = this.track(cloneContactShadowTexture());
    const shadowGeo = this.track(new THREE.PlaneGeometry(1.55, 0.95));
    const shadowMat = this.track(
      new THREE.MeshBasicMaterial({
        map: shadowTex,
        transparent: true,
        depthWrite: false,
        opacity: 0.72,
      }),
    );
    this.contactShadow = new THREE.Mesh(shadowGeo, shadowMat);
    this.contactShadow.rotation.x = -Math.PI / 2;
    this.contactShadow.position.y = 0.015;
    this.root.add(this.contactShadow);

    // Subtle guard barrier shown while blocking
    const shieldGeo = this.track(new THREE.PlaneGeometry(0.95, 1.55));
    const shieldMat = this.track(
      new THREE.MeshBasicMaterial({
        color: 0xbae6fd,
        transparent: true,
        opacity: 0,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    );
    this.shieldMesh = new THREE.Mesh(shieldGeo, shieldMat);
    this.shieldMesh.position.set(0.55, 0.96, 0);
    this.shieldMesh.rotation.y = Math.PI / 2;
    this.shieldMesh.visible = false;
    this.modelPivot.add(this.shieldMesh);

    const cached = modelAssetCache.get(fighterId);
    if (cached) {
      this.setupGlbModel(cached);
    } else {
      this.setupPlaceholderModel();
    }
  }

  private track<T extends { dispose: () => void }>(item: T): T {
    this.disposables.push(item);
    return item;
  }

  private setupGlbModel(asset: LoadedGlbAsset): void {
    const cfg = FIGHTERS[this.fighterId];
    const cloned = asset.scene.clone(true);

    // Auto-scale to 1.8 units tall, center X/Z, place feet flush on Y=0
    cloned.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(cloned);
    const size = new THREE.Vector3();
    const center = new THREE.Vector3();
    box.getSize(size);
    box.getCenter(center);

    const scale = size.y > 0.001 ? TARGET_HEIGHT / size.y : 1;
    cloned.scale.setScalar(scale);
    cloned.position.set(-center.x * scale, -box.min.y * scale, -center.z * scale);

    // Apply per-character rotation offset & shadow flags + optional mirror tint
    const orientGroup = new THREE.Group();
    orientGroup.rotation.y = cfg.rotationOffsetY;
    orientGroup.add(cloned);
    this.modelPivot.add(orientGroup);

    const tintColor = new THREE.Color(this.tint.accent);
    cloned.traverse((obj) => {
      if ((obj as THREE.Mesh).isMesh) {
        const mesh = obj as THREE.Mesh;
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        if (mesh.material) {
          const mat = Array.isArray(mesh.material) ? mesh.material[0].clone() : mesh.material.clone();
          mesh.material = mat;
          this.track(mat);
          if ((mat as THREE.MeshStandardMaterial).isMeshStandardMaterial) {
            const std = mat as THREE.MeshStandardMaterial;
            if (this.isMirror) {
              std.color.lerp(tintColor, 0.32);
            }
            this.glbFlashMaterials.push(std);
            this.glbBaseEmissive.push(std.emissiveIntensity);
          }
        }
      }
    });

    // Map animation clips if present
    if (asset.clips.length > 0) {
      this.mixer = new THREE.AnimationMixer(cloned);
      const keys = Object.keys(CLIP_MATCHERS) as AnimationKey[];
      for (const key of keys) {
        const match = asset.clips.find((c) => CLIP_MATCHERS[key].test(c.name));
        if (match) {
          const action = this.mixer.clipAction(match);
          if (key === 'knockdown' || key === 'jump' || key === 'light' || key === 'heavy' || key === 'special' || key === 'super') {
            action.setLoop(THREE.LoopOnce, 1);
            action.clampWhenFinished = key === 'knockdown';
          }
          this.actions[key] = action;
        }
      }
      this.glbHasClips = Object.keys(this.actions).length > 0;
      if (this.actions.idle) {
        this.actions.idle.play();
        this.currentClipKey = 'idle';
      }
    }
  }

  private setupPlaceholderModel(): void {
    const t = this.tint;
    const matPrimary = this.track(
      new THREE.MeshStandardMaterial({ color: t.primary, roughness: 0.58, metalness: 0.28 }),
    );
    const matSecondary = this.track(
      new THREE.MeshStandardMaterial({ color: t.secondary, roughness: 0.78, metalness: 0.14 }),
    );
    const matAccent = this.track(
      new THREE.MeshStandardMaterial({ color: t.accent, roughness: 0.32, metalness: 0.76 }),
    );
    const matSkin = this.track(
      new THREE.MeshStandardMaterial({
        color: this.fighterId === 'fourarms' ? 0xb5644d : 0xdcb89a,
        roughness: 0.72,
        metalness: 0.04,
      }),
    );
    const matGlow = this.track(
      new THREE.MeshStandardMaterial({
        color: t.glow,
        emissive: t.glow,
        emissiveIntensity: 1.5,
        roughness: 0.2,
        metalness: 0.1,
      }),
    );
    const flashMaterials = [matPrimary, matSecondary, matAccent, matSkin];
    this.proceduralFlashBase = flashMaterials.map((m) => m.emissiveIntensity);

    const bodyGroup = new THREE.Group();
    this.modelPivot.add(bodyGroup);

    const makeMesh = (geo: THREE.BufferGeometry, mat: THREE.Material, x = 0, y = 0, z = 0) => {
      this.track(geo);
      const m = new THREE.Mesh(geo, mat);
      m.position.set(x, y, z);
      m.castShadow = true;
      m.receiveShadow = true;
      return m;
    };

    if (this.fighterId === 'swordsman') {
      // Torso (layered armored cuirass)
      const torso = new THREE.Group();
      torso.position.set(0, 1.06, 0);
      torso.add(makeMesh(new THREE.BoxGeometry(0.46, 0.56, 0.34), matPrimary, 0, 0.02, 0));
      torso.add(makeMesh(new THREE.BoxGeometry(0.5, 0.16, 0.38), matAccent, 0, -0.22, 0));
      // Layered waist faulds
      torso.add(makeMesh(new THREE.BoxGeometry(0.48, 0.22, 0.36), matSecondary, 0, -0.36, 0));
      // Shoulder pauldrons
      torso.add(makeMesh(new THREE.BoxGeometry(0.24, 0.18, 0.42), matAccent, 0, 0.25, -0.26));
      torso.add(makeMesh(new THREE.BoxGeometry(0.24, 0.18, 0.42), matAccent, 0, 0.25, 0.26));
      bodyGroup.add(torso);

      // Head + crested helm + glowing visor slit
      const head = new THREE.Group();
      head.position.set(0.03, 0.46, 0);
      head.add(makeMesh(new THREE.BoxGeometry(0.32, 0.32, 0.3), matPrimary, 0, 0, 0));
      head.add(makeMesh(new THREE.BoxGeometry(0.22, 0.07, 0.28), matGlow, 0.09, 0.02, 0));
      head.add(makeMesh(new THREE.BoxGeometry(0.36, 0.08, 0.08), matAccent, -0.02, 0.22, 0));
      torso.add(head);

      // Legs
      const legL = new THREE.Group();
      legL.position.set(0, 0.72, -0.14);
      legL.add(makeMesh(new THREE.BoxGeometry(0.2, 0.64, 0.18), matSecondary, 0, -0.32, 0));
      legL.add(makeMesh(new THREE.BoxGeometry(0.28, 0.12, 0.19), matAccent, 0.04, -0.66, 0));
      bodyGroup.add(legL);

      const legR = new THREE.Group();
      legR.position.set(0, 0.72, 0.14);
      legR.add(makeMesh(new THREE.BoxGeometry(0.2, 0.64, 0.18), matSecondary, 0, -0.32, 0));
      legR.add(makeMesh(new THREE.BoxGeometry(0.28, 0.12, 0.19), matAccent, 0.04, -0.66, 0));
      bodyGroup.add(legR);

      // Off-hand arm
      const armL = new THREE.Group();
      armL.position.set(0, 0.2, -0.28);
      armL.add(makeMesh(new THREE.BoxGeometry(0.16, 0.48, 0.16), matSecondary, 0, -0.2, 0));
      armL.add(makeMesh(new THREE.BoxGeometry(0.18, 0.18, 0.18), matAccent, 0, -0.46, 0));
      torso.add(armL);

      // Sword arm + gleaming forged blade
      const armR = new THREE.Group();
      armR.position.set(0.05, 0.2, 0.28);
      armR.add(makeMesh(new THREE.BoxGeometry(0.16, 0.48, 0.16), matSecondary, 0, -0.2, 0));
      armR.add(makeMesh(new THREE.BoxGeometry(0.18, 0.18, 0.18), matAccent, 0, -0.46, 0));

      const sword = new THREE.Group();
      sword.position.set(0.06, -0.46, 0.02);
      const steelMat = this.track(
        new THREE.MeshStandardMaterial({ color: 0xe6edf5, roughness: 0.18, metalness: 0.94 }),
      );
      sword.add(makeMesh(new THREE.CylinderGeometry(0.032, 0.032, 0.3, 6), matSecondary, 0, 0, 0));
      sword.add(makeMesh(new THREE.BoxGeometry(0.08, 0.06, 0.24), matAccent, 0.08, 0, 0));
      const blade = makeMesh(new THREE.BoxGeometry(1.18, 0.09, 0.032), steelMat, 0.72, 0, 0);
      sword.add(blade);
      const tip = makeMesh(new THREE.ConeGeometry(0.062, 0.22, 4), steelMat, 1.4, 0, 0);
      tip.rotation.z = -Math.PI / 2;
      tip.rotation.x = Math.PI / 4;
      sword.add(tip);
      armR.add(sword);
      torso.add(armR);

      this.rig = { bodyGroup, head, torso, armL, armR, legL, legR, weapon: sword, flashMaterials };
      return;
    }

    if (this.fighterId === 'fourarms') {
      // Heavy wide brawler torso
      const torso = new THREE.Group();
      torso.position.set(0, 1.05, 0);
      torso.add(makeMesh(new THREE.BoxGeometry(0.62, 0.68, 0.56), matPrimary, 0, 0.06, 0));
      torso.add(makeMesh(new THREE.BoxGeometry(0.68, 0.18, 0.6), matAccent, 0, -0.26, 0));
      torso.add(makeMesh(new THREE.BoxGeometry(0.56, 0.24, 0.48), matSecondary, 0, -0.4, 0));
      bodyGroup.add(torso);

      // Head + horned brow ridge
      const head = new THREE.Group();
      head.position.set(0.08, 0.54, 0);
      head.add(makeMesh(new THREE.BoxGeometry(0.36, 0.34, 0.36), matSkin, 0, 0, 0));
      head.add(makeMesh(new THREE.BoxGeometry(0.38, 0.1, 0.38), matSecondary, -0.02, 0.16, 0));
      head.add(makeMesh(new THREE.BoxGeometry(0.16, 0.06, 0.24), matGlow, 0.14, 0.02, 0));
      // Twin stubby horns
      const hornL = makeMesh(new THREE.ConeGeometry(0.05, 0.18, 5), matAccent, 0.08, 0.24, -0.14);
      hornL.rotation.x = -0.35;
      head.add(hornL);
      const hornR = makeMesh(new THREE.ConeGeometry(0.05, 0.18, 5), matAccent, 0.08, 0.24, 0.14);
      hornR.rotation.x = 0.35;
      head.add(hornR);
      torso.add(head);

      // Thick sturdy legs
      const legL = new THREE.Group();
      legL.position.set(0, 0.68, -0.19);
      legL.add(makeMesh(new THREE.BoxGeometry(0.26, 0.58, 0.24), matSecondary, 0, -0.29, 0));
      legL.add(makeMesh(new THREE.BoxGeometry(0.34, 0.14, 0.25), matAccent, 0.05, -0.61, 0));
      bodyGroup.add(legL);

      const legR = new THREE.Group();
      legR.position.set(0, 0.68, 0.19);
      legR.add(makeMesh(new THREE.BoxGeometry(0.26, 0.58, 0.24), matSecondary, 0, -0.29, 0));
      legR.add(makeMesh(new THREE.BoxGeometry(0.34, 0.14, 0.25), matAccent, 0.05, -0.61, 0));
      bodyGroup.add(legR);

      // Helper to build a heavy brawler arm + oversized iron-banded gauntlet
      const makeArm = (y: number, z: number, scale = 1) => {
        const g = new THREE.Group();
        g.position.set(0.04, y, z);
        g.add(makeMesh(new THREE.BoxGeometry(0.2 * scale, 0.42 * scale, 0.2 * scale), matSkin, 0, -0.18 * scale, 0));
        g.add(makeMesh(new THREE.BoxGeometry(0.26 * scale, 0.26 * scale, 0.26 * scale), matAccent, 0.04, -0.44 * scale, 0));
        return g;
      };

      // FOUR real independent articulated arms!
      const armL = makeArm(0.28, -0.4, 1.08);
      const armR = makeArm(0.28, 0.4, 1.08);
      const armL2 = makeArm(-0.02, -0.36, 0.94);
      const armR2 = makeArm(-0.02, 0.36, 0.94);
      torso.add(armL, armR, armL2, armR2);

      this.rig = { bodyGroup, head, torso, armL, armR, armL2, armR2, legL, legR, flashMaterials };
      return;
    }

    // WIZARD: Flowing Lathe robe, pointed hat, glowing crystal staff
    const torso = new THREE.Group();
    torso.position.set(0, 0.98, 0);
    const robePts = [
      new THREE.Vector2(0.01, -0.82),
      new THREE.Vector2(0.4, -0.8),
      new THREE.Vector2(0.28, -0.15),
      new THREE.Vector2(0.24, 0.28),
      new THREE.Vector2(0.14, 0.4),
    ];
    const robeGeo = new THREE.LatheGeometry(robePts, 10);
    torso.add(makeMesh(robeGeo, matPrimary, 0, 0.0, 0));
    torso.add(makeMesh(new THREE.CylinderGeometry(0.27, 0.32, 0.2, 8), matSecondary, 0, 0.26, 0));
    torso.add(makeMesh(new THREE.BoxGeometry(0.48, 0.08, 0.42), matAccent, 0, -0.05, 0));
    bodyGroup.add(torso);

    // Head + pointed arcane wizard hat + brim
    const head = new THREE.Group();
    head.position.set(0.02, 0.48, 0);
    head.add(makeMesh(new THREE.SphereGeometry(0.16, 10, 10), matSecondary, 0, 0, 0));
    head.add(makeMesh(new THREE.BoxGeometry(0.14, 0.05, 0.16), matGlow, 0.1, 0.02, 0));
    head.add(makeMesh(new THREE.CylinderGeometry(0.38, 0.42, 0.04, 12), matPrimary, 0, 0.14, 0));
    head.add(makeMesh(new THREE.CylinderGeometry(0.18, 0.2, 0.06, 10), matAccent, 0, 0.19, 0));
    const hatCone = makeMesh(new THREE.ConeGeometry(0.19, 0.56, 10), matPrimary, -0.05, 0.46, 0);
    hatCone.rotation.z = 0.22;
    head.add(hatCone);
    torso.add(head);

    // Articulated boots peeking below robe
    const legL = new THREE.Group();
    legL.position.set(0, 0.42, -0.12);
    legL.add(makeMesh(new THREE.BoxGeometry(0.22, 0.14, 0.14), matSecondary, 0.04, -0.35, 0));
    bodyGroup.add(legL);

    const legR = new THREE.Group();
    legR.position.set(0, 0.42, 0.12);
    legR.add(makeMesh(new THREE.BoxGeometry(0.22, 0.14, 0.14), matSecondary, 0.04, -0.35, 0));
    bodyGroup.add(legR);

    const armL = new THREE.Group();
    armL.position.set(0, 0.24, -0.26);
    armL.add(makeMesh(new THREE.BoxGeometry(0.14, 0.42, 0.14), matPrimary, 0, -0.18, 0));
    armL.add(makeMesh(new THREE.BoxGeometry(0.12, 0.12, 0.12), matSkin, 0, -0.4, 0));
    torso.add(armL);

    // Staff arm + ornate arcane staff with spinning halo & crystal orb
    const armR = new THREE.Group();
    armR.position.set(0.06, 0.24, 0.24);
    armR.add(makeMesh(new THREE.BoxGeometry(0.14, 0.42, 0.14), matPrimary, 0, -0.18, 0));
    armR.add(makeMesh(new THREE.BoxGeometry(0.12, 0.12, 0.12), matSkin, 0, -0.4, 0));

    const staff = new THREE.Group();
    staff.position.set(0.14, -0.32, 0);
    const woodMat = this.track(new THREE.MeshStandardMaterial({ color: 0x5d4037, roughness: 0.72, metalness: 0.1 }));
    staff.add(makeMesh(new THREE.CylinderGeometry(0.028, 0.036, 1.85, 8), woodMat, 0, 0.25, 0));
    staff.add(makeMesh(new THREE.CylinderGeometry(0.075, 0.045, 0.14, 8), matAccent, 0, 1.15, 0));
    const crystal = makeMesh(new THREE.OctahedronGeometry(0.14, 0), matGlow, 0, 1.32, 0);
    staff.add(crystal);
    const halo = makeMesh(new THREE.TorusGeometry(0.22, 0.02, 6, 16), matAccent, 0, 1.32, 0);
    staff.add(halo);
    armR.add(staff);
    torso.add(armR);

    this.rig = { bodyGroup, head, torso, armL, armR, legL, legR, weapon: staff, crystalHalo: halo, flashMaterials };
  }

  private playGlbClip(key: AnimationKey, fadeDuration = 0.12): void {
    if (!this.mixer || !this.glbHasClips) return;
    const next = this.actions[key] ?? this.actions.idle;
    if (!next || this.currentClipKey === key) return;
    const prev = this.currentClipKey ? this.actions[this.currentClipKey] : null;
    if (prev && prev !== next) {
      prev.fadeOut(fadeDuration);
    }
    next.reset().fadeIn(fadeDuration).play();
    this.currentClipKey = key;
  }

  private stateToClipKey(state: FighterRuntimeState): AnimationKey {
    switch (state.state) {
      case 'idle':
        return 'idle';
      case 'walk_forward':
      case 'walk_back':
        return 'walk';
      case 'jump':
        return 'jump';
      case 'crouch':
        return 'crouch';
      case 'block':
      case 'blockstun':
        return 'block';
      case 'attack':
      case 'grab_hold':
        return state.currentMove ?? 'light';
      case 'hitstun':
      case 'grabbed':
        return 'hit';
      case 'knockdown':
      case 'ko':
        return 'knockdown';
      case 'win':
        return 'win';
      case 'dodge':
        return 'jump';
      default:
        return 'idle';
    }
  }

  public update(f: FighterRuntimeState, dt: number): void {
    this.root.position.set(f.x, f.y, 0);

    // Contact shadow stays flat on ground, shrinks softly when airborne
    const airRatio = THREE.MathUtils.clamp(1 - f.y * 0.22, 0.35, 1);
    this.contactShadow.position.y = -f.y + 0.015;
    this.contactShadow.scale.setScalar(airRatio);
    (this.contactShadow.material as THREE.MeshBasicMaterial).opacity = 0.72 * airRatio;

    // Face right (+X = 0 rad) or left (-X = PI rad)
    this.modelPivot.rotation.y = f.facing === 1 ? 0 : Math.PI;

    // Block barrier visual
    const isBlocking = f.state === 'block' || f.state === 'blockstun';
    this.shieldMesh.visible = isBlocking;
    if (isBlocking) {
      (this.shieldMesh.material as THREE.MeshBasicMaterial).opacity = f.state === 'blockstun' ? 0.52 : 0.26;
    }

    // Hit flash highlight
    const flashing = f.hitFlashTimer > 0;
    if (this.glbFlashMaterials.length > 0) {
      for (let i = 0; i < this.glbFlashMaterials.length; i++) {
        const m = this.glbFlashMaterials[i];
        if (flashing) {
          m.emissive.setHex(0xffffff);
          m.emissiveIntensity = 0.9;
        } else {
          m.emissive.setHex(0x000000);
          m.emissiveIntensity = this.glbBaseEmissive[i];
        }
      }
    }

    // GLB with skeletal animation clips
    if (this.glbHasClips && this.mixer) {
      this.playGlbClip(this.stateToClipKey(f));
      this.mixer.update(dt);
      // Apply backflip spin even on GLBs with clips!
      const isBackflip = f.state === 'dodge' && FIGHTERS[f.fighterId].dodge.isBackflip;
      if (isBackflip) {
        const t = f.stateFrame / FIGHTERS[f.fighterId].dodge.totalFrames;
        this.modelPivot.rotation.z = t * Math.PI * 2;
      } else {
        this.modelPivot.rotation.z = THREE.MathUtils.lerp(this.modelPivot.rotation.z, 0, 0.3);
      }
      return;
    }

    // Reset whole-model transforms for non-clip GLB or procedural animation
    const t = f.animTime;
    const isBackflip = f.state === 'dodge' && FIGHTERS[f.fighterId].dodge.isBackflip;

    // Whole-model fallback animation if GLB loaded without animation clips
    if (!this.rig) {
      this.modelPivot.position.y = 0;
      this.modelPivot.rotation.z = 0;
      this.modelPivot.scale.set(1, 1, 1);

      if (f.state === 'idle') {
        this.modelPivot.position.y = Math.sin(t * 3.8) * 0.03;
      } else if (f.state === 'walk_forward' || f.state === 'walk_back') {
        this.modelPivot.rotation.z = f.state === 'walk_forward' ? -0.1 : 0.08;
        this.modelPivot.position.y = Math.abs(Math.sin(t * 9.5)) * 0.07;
      } else if (f.state === 'crouch') {
        this.modelPivot.scale.y = 0.68;
      } else if (f.state === 'attack') {
        this.modelPivot.rotation.z = -0.22;
      } else if (f.state === 'hitstun') {
        this.modelPivot.rotation.z = 0.24;
      } else if (f.state === 'knockdown' || f.state === 'ko') {
        this.modelPivot.rotation.z = Math.PI * 0.48;
        this.modelPivot.position.y = 0.22;
      } else if (isBackflip) {
        const p = f.stateFrame / FIGHTERS[f.fighterId].dodge.totalFrames;
        this.modelPivot.rotation.z = p * Math.PI * 2;
      }
      return;
    }

    // Full articulated procedural placeholder animation
    const r = this.rig;
    for (let i = 0; i < r.flashMaterials.length; i++) {
      const m = r.flashMaterials[i];
      if (flashing) {
        m.emissive.setHex(0xffffff);
        m.emissiveIntensity = 0.72;
      } else {
        m.emissive.setHex(0x000000);
        m.emissiveIntensity = this.proceduralFlashBase[i];
      }
    }

    // Reset default neutral pose before applying state pose
    r.bodyGroup.position.set(0, 0, 0);
    r.bodyGroup.rotation.set(0, 0, 0);
    r.torso.rotation.set(0, 0, 0);
    r.head.rotation.set(0, 0, 0);
    r.armL.rotation.set(0, 0, 0.15);
    r.armR.rotation.set(0, 0, 0.35);
    r.legL.rotation.set(0, 0, 0.05);
    r.legR.rotation.set(0, 0, -0.05);
    if (r.armL2) r.armL2.rotation.set(0, 0, 0.2);
    if (r.armR2) r.armR2.rotation.set(0, 0, 0.28);
    if (r.crystalHalo) {
      r.crystalHalo.rotation.y = t * 2.8;
      r.crystalHalo.rotation.x = Math.sin(t * 1.9) * 0.35;
    }

    switch (f.state) {
      case 'idle': {
        const bob = Math.sin(t * 3.8) * 0.035;
        r.bodyGroup.position.y = bob;
        r.torso.rotation.z = -0.04;
        r.armR.rotation.z = 0.4 + Math.sin(t * 3.8) * 0.06;
        r.armL.rotation.z = -0.15 - Math.sin(t * 3.8) * 0.06;
        if (r.armR2) r.armR2.rotation.z = 0.5 + Math.cos(t * 3.8) * 0.08;
        if (r.armL2) r.armL2.rotation.z = 0.1 + Math.cos(t * 3.8) * 0.08;
        break;
      }

      case 'walk_forward':
      case 'walk_back': {
        const dir = f.state === 'walk_forward' ? 1 : -1;
        const cycle = Math.sin(t * 11 * dir);
        r.bodyGroup.position.y = Math.abs(cycle) * 0.06;
        r.torso.rotation.z = f.state === 'walk_forward' ? -0.12 : 0.09;
        r.legL.rotation.z = cycle * 0.52;
        r.legR.rotation.z = -cycle * 0.52;
        r.armL.rotation.z = -cycle * 0.35;
        r.armR.rotation.z = 0.35 + cycle * 0.3;
        if (r.armL2) r.armL2.rotation.z = cycle * 0.3;
        if (r.armR2) r.armR2.rotation.z = -cycle * 0.3 + 0.25;
        break;
      }

      case 'crouch': {
        r.bodyGroup.position.y = -0.34;
        r.torso.rotation.z = -0.24;
        r.legL.rotation.z = -0.65;
        r.legR.rotation.z = 0.65;
        r.armR.rotation.z = 0.65;
        break;
      }

      case 'jump': {
        r.torso.rotation.z = -0.12;
        r.legL.rotation.z = -0.45;
        r.legR.rotation.z = 0.35;
        r.armR.rotation.z = 0.7;
        r.armL.rotation.z = -0.4;
        break;
      }

      case 'block':
      case 'blockstun': {
        r.torso.rotation.z = 0.12;
        r.armL.rotation.z = 1.25;
        r.armR.rotation.z = 1.15;
        if (r.armL2) r.armL2.rotation.z = 1.05;
        if (r.armR2) r.armR2.rotation.z = 1.05;
        if (f.state === 'blockstun') {
          r.bodyGroup.position.x = -0.09;
        }
        break;
      }

      case 'dodge': {
        if (isBackflip) {
          const p = THREE.MathUtils.clamp(f.stateFrame / FIGHTERS[f.fighterId].dodge.totalFrames, 0, 1);
          r.bodyGroup.position.y = 0.85;
          r.bodyGroup.rotation.z = p * Math.PI * 2;
          r.bodyGroup.position.y = 0.85 - 0.85 * Math.cos(p * Math.PI * 2) * 0.1;
          r.legL.rotation.z = -0.9;
          r.legR.rotation.z = -0.8;
        } else {
          r.torso.rotation.z = 0.24;
          r.bodyGroup.position.y = -0.1;
        }
        break;
      }

      case 'attack': {
        const move = f.currentMove ? FIGHTERS[f.fighterId].moves[f.currentMove] : null;
        const sf = f.stateFrame;
        if (this.fighterId === 'swordsman') {
          if (f.currentMove === 'light') {
            const p = THREE.MathUtils.clamp(sf / 12, 0, 1);
            r.torso.rotation.z = -0.2;
            r.armR.rotation.z = p < 0.35 ? 2.1 : THREE.MathUtils.lerp(2.1, -0.35, (p - 0.35) / 0.65);
          } else if (f.currentMove === 'heavy') {
            const p = THREE.MathUtils.clamp(sf / 24, 0, 1);
            r.torso.rotation.z = p < 0.45 ? 0.2 : -0.34;
            r.armR.rotation.z = p < 0.45 ? 2.6 : THREE.MathUtils.lerp(2.6, -0.5, (p - 0.45) / 0.55);
          } else if (f.currentMove === 'special') {
            r.torso.rotation.z = -0.45;
            r.armR.rotation.z = 0.15;
            r.legL.rotation.z = 0.55;
            r.legR.rotation.z = -0.55;
          } else {
            // Sword storm rapid multi-slash
            r.torso.rotation.z = -0.28;
            r.armR.rotation.z = 1.0 + Math.sin(sf * 1.45) * 1.5;
            r.armR.rotation.y = Math.cos(sf * 1.1) * 0.55;
          }
        } else if (this.fighterId === 'fourarms') {
          if (f.currentMove === 'light') {
            const jab = Math.sin(sf * 0.9);
            r.armR.rotation.z = 1.2 + jab * 0.45;
            r.armL.rotation.z = 1.2 - jab * 0.45;
          } else if (f.currentMove === 'heavy') {
            const p = THREE.MathUtils.clamp(sf / 24, 0, 1);
            const swing = p < 0.5 ? 2.2 : 0.35;
            r.torso.rotation.z = p < 0.5 ? 0.25 : -0.42;
            r.armL.rotation.z = swing;
            r.armR.rotation.z = swing;
            if (r.armL2) r.armL2.rotation.z = swing - 0.2;
            if (r.armR2) r.armR2.rotation.z = swing - 0.2;
          } else if (f.currentMove === 'special') {
            r.torso.rotation.z = -0.26;
            r.armL.rotation.z = 1.4;
            r.armR.rotation.z = 1.4;
            if (r.armL2) r.armL2.rotation.z = 1.1;
            if (r.armR2) r.armR2.rotation.z = 1.1;
          } else {
            // Super rapid 4-arm barrage + rising uppercut!
            const isUpper = sf >= 32;
            if (isUpper) {
              r.torso.rotation.z = 0.25;
              r.armR.rotation.z = 2.85;
              r.armL.rotation.z = 2.6;
              if (r.armR2) r.armR2.rotation.z = 2.4;
              if (r.armL2) r.armL2.rotation.z = 2.2;
            } else {
              r.torso.rotation.z = -0.2;
              r.armR.rotation.z = 1.4 + Math.sin(sf * 1.9) * 0.65;
              r.armL.rotation.z = 1.4 - Math.sin(sf * 1.9) * 0.65;
              if (r.armR2) r.armR2.rotation.z = 1.3 + Math.cos(sf * 1.9) * 0.65;
              if (r.armL2) r.armL2.rotation.z = 1.3 - Math.cos(sf * 1.9) * 0.65;
            }
          }
        } else {
          // Wizard
          if (f.currentMove === 'light') {
            r.torso.rotation.z = -0.18;
            r.armR.rotation.z = 0.2;
            r.armR.position.x = sf >= 4 && sf <= 9 ? 0.34 : 0.08;
          } else if (f.currentMove === 'heavy') {
            r.torso.rotation.z = -0.12;
            r.armR.rotation.z = sf * 0.62;
          } else if (move?.isProjectile) {
            r.torso.rotation.z = f.currentMove === 'super' ? 0.16 : -0.12;
            r.armR.rotation.z = f.currentMove === 'super' ? 1.5 : 1.15;
            r.armL.rotation.z = 1.15;
          }
        }
        break;
      }

      case 'grab_hold': {
        r.torso.rotation.z = f.stateFrame > 13 ? -0.45 : 0.22;
        const lift = f.stateFrame > 13 ? 0.45 : 2.2;
        r.armL.rotation.z = lift;
        r.armR.rotation.z = lift;
        if (r.armL2) r.armL2.rotation.z = lift - 0.15;
        if (r.armR2) r.armR2.rotation.z = lift - 0.15;
        break;
      }

      case 'grabbed': {
        r.bodyGroup.rotation.z = 1.2;
        r.armL.rotation.z = 2.0;
        r.armR.rotation.z = 2.0;
        break;
      }

      case 'hitstun': {
        r.torso.rotation.z = 0.28;
        r.head.rotation.z = 0.25;
        r.armL.rotation.z = -0.5;
        r.armR.rotation.z = -0.35;
        break;
      }

      case 'knockdown':
      case 'ko': {
        const drop = Math.min(1, f.stateFrame / 14);
        r.bodyGroup.rotation.z = drop * Math.PI * 0.48;
        r.bodyGroup.position.y = drop * 0.22;
        r.armL.rotation.z = -0.8;
        r.armR.rotation.z = 1.1;
        break;
      }

      case 'wakeup': {
        const rise = 1 - Math.min(1, f.stateFrame / 16);
        r.bodyGroup.rotation.z = rise * Math.PI * 0.48;
        r.bodyGroup.position.y = rise * 0.22;
        break;
      }

      case 'win': {
        const pump = Math.sin(t * 6.5) * 0.14;
        r.bodyGroup.position.y = Math.max(0, Math.sin(t * 6.5)) * 0.1;
        r.armR.rotation.z = 2.55 + pump;
        r.armL.rotation.z = 2.35 - pump;
        if (r.armR2) r.armR2.rotation.z = 2.2 + pump;
        if (r.armL2) r.armL2.rotation.z = 2.1 - pump;
        break;
      }
    }
  }

  public dispose(): void {
    if (this.mixer) {
      this.mixer.stopAllAction();
      this.mixer = null;
    }
    for (const d of this.disposables) {
      d.dispose();
    }
  }
}
