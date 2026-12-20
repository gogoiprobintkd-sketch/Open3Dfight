import * as THREE from 'three';
import type { GameEvent, ProjectileState } from './types';

interface Particle {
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
  color: THREE.Color;
  gravity: number;
}

interface SlashArc {
  mesh: THREE.Mesh;
  life: number;
  maxLife: number;
  facing: 1 | -1;
}

interface RingBurst {
  mesh: THREE.Mesh;
  life: number;
  maxLife: number;
  baseScale: number;
}

const MAX_PARTICLES = 180;
const _dummy = new THREE.Object3D();

export class VfxManager {
  public readonly group = new THREE.Group();
  private readonly particleMesh: THREE.InstancedMesh;
  private readonly particles: Particle[] = [];
  private readonly slashes: SlashArc[] = [];
  private readonly rings: RingBurst[] = [];
  private readonly projMeshes = new Map<number, THREE.Group>();
  private readonly disposables: Array<{ dispose: () => void }> = [];

  private readonly slashGeo: THREE.RingGeometry;
  private readonly ringGeo: THREE.RingGeometry;
  private readonly orbGeo: THREE.SphereGeometry;
  private readonly orbHaloGeo: THREE.TorusGeometry;

  constructor() {
    const pGeo = new THREE.BoxGeometry(0.11, 0.11, 0.11);
    const pMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.95,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.disposables.push(pGeo, pMat);

    this.particleMesh = new THREE.InstancedMesh(pGeo, pMat, MAX_PARTICLES);
    this.particleMesh.frustumCulled = false;
    this.particleMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);

    for (let i = 0; i < MAX_PARTICLES; i++) {
      this.particles.push({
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
        color: new THREE.Color(0xffffff),
        gravity: 0,
      });
      _dummy.position.set(0, -100, 0);
      _dummy.scale.setScalar(0);
      _dummy.updateMatrix();
      this.particleMesh.setMatrixAt(i, _dummy.matrix);
      this.particleMesh.setColorAt(i, this.particles[i].color);
    }
    this.group.add(this.particleMesh);

    this.slashGeo = new THREE.RingGeometry(0.55, 1.05, 16, 1, -Math.PI * 0.45, Math.PI * 0.9);
    this.ringGeo = new THREE.RingGeometry(0.45, 0.62, 24);
    this.orbGeo = new THREE.SphereGeometry(1, 14, 14);
    this.orbHaloGeo = new THREE.TorusGeometry(1.18, 0.12, 8, 20);
    this.disposables.push(this.slashGeo, this.ringGeo, this.orbGeo, this.orbHaloGeo);

    // Pre-allocate pooled slash arcs
    for (let i = 0; i < 10; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: 0xfbbf24,
        transparent: true,
        opacity: 0,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      this.disposables.push(mat);
      const mesh = new THREE.Mesh(this.slashGeo, mat);
      mesh.visible = false;
      this.group.add(mesh);
      this.slashes.push({ mesh, life: 0, maxLife: 0.16, facing: 1 });
    }

    // Pre-allocate pooled impact rings
    for (let i = 0; i < 8; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: 0xfbbf24,
        transparent: true,
        opacity: 0,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      this.disposables.push(mat);
      const mesh = new THREE.Mesh(this.ringGeo, mat);
      mesh.visible = false;
      this.group.add(mesh);
      this.rings.push({ mesh, life: 0, maxLife: 0.28, baseScale: 1 });
    }
  }

  private spawnParticle(
    x: number,
    y: number,
    vx: number,
    vy: number,
    vz: number,
    colorHex: number,
    scale: number,
    maxLife: number,
    gravity = -12,
  ): void {
    for (let i = 0; i < MAX_PARTICLES; i++) {
      const p = this.particles[i];
      if (p.active) continue;
      p.active = true;
      p.x = x;
      p.y = y;
      p.z = (Math.random() - 0.5) * 0.25;
      p.vx = vx;
      p.vy = vy;
      p.vz = vz;
      p.life = maxLife;
      p.maxLife = maxLife;
      p.scale = scale;
      p.color.setHex(colorHex);
      p.gravity = gravity;
      this.particleMesh.setColorAt(i, p.color);
      return;
    }
  }

  public handleEvent(ev: GameEvent): void {
    if (ev.type !== 'vfx') return;
    const scale = ev.scale ?? 1;

    switch (ev.kind) {
      case 'hit_spark':
      case 'ko_burst': {
        const count = ev.kind === 'ko_burst' ? 28 : 14;
        for (let i = 0; i < count; i++) {
          const ang = Math.random() * Math.PI * 2;
          const spd = (2.8 + Math.random() * 6.5) * scale;
          this.spawnParticle(
            ev.x,
            ev.y,
            Math.cos(ang) * spd,
            Math.sin(ang) * spd + 1.5,
            (Math.random() - 0.5) * 2.5,
            i % 2 === 0 ? ev.color : 0xffffff,
            (0.8 + Math.random() * 0.9) * (ev.kind === 'ko_burst' ? 1.3 : 1),
            0.22 + Math.random() * 0.22,
            -14,
          );
        }
        this.spawnRing(ev.x, ev.y, ev.color, scale * 0.9, 0.24);
        break;
      }

      case 'block_spark': {
        for (let i = 0; i < 8; i++) {
          const ang = (Math.random() - 0.5) * Math.PI;
          const spd = 2.6 + Math.random() * 4.2;
          this.spawnParticle(
            ev.x,
            ev.y,
            Math.cos(ang) * spd * -ev.facing,
            Math.sin(ang) * spd + 1,
            (Math.random() - 0.5) * 1.4,
            0xbae6fd,
            0.75,
            0.2,
            -10,
          );
        }
        this.spawnRing(ev.x, ev.y, 0xbae6fd, 0.75, 0.2);
        break;
      }

      case 'dust': {
        for (let i = 0; i < 7; i++) {
          this.spawnParticle(
            ev.x + (Math.random() - 0.5) * 0.35,
            ev.y + 0.04,
            (Math.random() - 0.5) * 2.2 - ev.facing * 1.2,
            0.6 + Math.random() * 1.4,
            (Math.random() - 0.5) * 0.9,
            ev.color,
            (1.1 + Math.random() * 0.9) * scale,
            0.3 + Math.random() * 0.18,
            -3.5,
          );
        }
        break;
      }

      case 'slash': {
        this.spawnSlash(ev.x, ev.y, ev.facing, ev.color, scale, ev.angle ?? 0);
        break;
      }

      case 'impact_ring':
      case 'grab_flash': {
        this.spawnRing(ev.x, ev.y, ev.color, scale * 1.1, 0.28);
        for (let i = 0; i < 10; i++) {
          const ang = Math.random() * Math.PI * 2;
          const spd = (2.5 + Math.random() * 4) * scale;
          this.spawnParticle(
            ev.x,
            ev.y,
            Math.cos(ang) * spd,
            Math.sin(ang) * spd,
            (Math.random() - 0.5) * 1.2,
            ev.color,
            0.85,
            0.22,
            -6,
          );
        }
        break;
      }

      case 'magic_burst': {
        this.spawnRing(ev.x, ev.y, ev.color, scale * 1.15, 0.3);
        for (let i = 0; i < 16; i++) {
          const ang = Math.random() * Math.PI * 2;
          const spd = (2.2 + Math.random() * 5.2) * scale;
          this.spawnParticle(
            ev.x,
            ev.y,
            Math.cos(ang) * spd,
            Math.sin(ang) * spd,
            (Math.random() - 0.5) * 1.8,
            i % 3 === 0 ? 0xffffff : ev.color,
            1.0 * scale,
            0.28 + Math.random() * 0.2,
            -2,
          );
        }
        break;
      }
    }
  }

  private spawnSlash(x: number, y: number, facing: 1 | -1, colorHex: number, scale: number, angle: number): void {
    const slot = this.slashes.find((s) => s.life <= 0);
    if (!slot) return;
    slot.life = 0.16;
    slot.maxLife = 0.16;
    slot.facing = facing;
    slot.mesh.position.set(x, y, 0.35);
    slot.mesh.rotation.set(0, facing === 1 ? 0 : Math.PI, angle);
    slot.mesh.scale.setScalar(scale * 0.9);
    const mat = slot.mesh.material as THREE.MeshBasicMaterial;
    mat.color.setHex(colorHex);
    mat.opacity = 0.95;
    slot.mesh.visible = true;
  }

  private spawnRing(x: number, y: number, colorHex: number, baseScale: number, duration: number): void {
    const slot = this.rings.find((r) => r.life <= 0);
    if (!slot) return;
    slot.life = duration;
    slot.maxLife = duration;
    slot.baseScale = baseScale;
    slot.mesh.position.set(x, y, 0.3);
    slot.mesh.scale.setScalar(baseScale * 0.45);
    const mat = slot.mesh.material as THREE.MeshBasicMaterial;
    mat.color.setHex(colorHex);
    mat.opacity = 0.9;
    slot.mesh.visible = true;
  }

  public syncProjectiles(projectiles: ProjectileState[], time: number): void {
    const aliveIds = new Set<number>();

    for (const p of projectiles) {
      aliveIds.add(p.id);
      let g = this.projMeshes.get(p.id);
      if (!g) {
        g = new THREE.Group();
        const coreMat = new THREE.MeshBasicMaterial({
          color: 0xffffff,
          transparent: true,
          opacity: 0.95,
        });
        const outerMat = new THREE.MeshBasicMaterial({
          color: p.color,
          transparent: true,
          opacity: 0.72,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        });
        const core = new THREE.Mesh(this.orbGeo, coreMat);
        core.scale.setScalar(p.radius * 0.56);
        const outer = new THREE.Mesh(this.orbGeo, outerMat);
        outer.scale.setScalar(p.radius);
        const halo = new THREE.Mesh(this.orbHaloGeo, outerMat);
        halo.scale.setScalar(p.radius);
        g.add(core, outer, halo);
        g.userData = { coreMat, outerMat, halo };
        this.group.add(g);
        this.projMeshes.set(p.id, g);
      }

      g.position.set(p.x, p.y, 0.1);
      const halo = g.userData.halo as THREE.Mesh;
      halo.rotation.set(time * 7, time * 5.2, 0);

      // Trail embers
      if (Math.random() < (p.isSuperBlast ? 0.95 : 0.55)) {
        this.spawnParticle(
          p.x - p.facing * p.radius * 0.5,
          p.y + (Math.random() - 0.5) * p.radius * 0.8,
          -p.facing * 1.6,
          (Math.random() - 0.5) * 1.2,
          (Math.random() - 0.5) * 0.5,
          p.color,
          p.isSuperBlast ? 1.35 : 0.65,
          0.22,
          0,
        );
      }
    }

    for (const [id, g] of this.projMeshes.entries()) {
      if (!aliveIds.has(id)) {
        (g.userData.coreMat as THREE.Material).dispose();
        (g.userData.outerMat as THREE.Material).dispose();
        this.group.remove(g);
        this.projMeshes.delete(id);
      }
    }
  }

  public update(dt: number): void {
    let anyDirty = false;
    for (let i = 0; i < MAX_PARTICLES; i++) {
      const p = this.particles[i];
      if (!p.active) continue;
      anyDirty = true;
      p.life -= dt;
      if (p.life <= 0) {
        p.active = false;
        _dummy.position.set(0, -100, 0);
        _dummy.scale.setScalar(0);
        _dummy.updateMatrix();
        this.particleMesh.setMatrixAt(i, _dummy.matrix);
        continue;
      }
      p.vy += p.gravity * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;
      if (p.y < 0.03) {
        p.y = 0.03;
        p.vy *= -0.3;
      }
      const ratio = p.life / p.maxLife;
      _dummy.position.set(p.x, p.y, p.z);
      _dummy.scale.setScalar(p.scale * ratio);
      _dummy.rotation.set(ratio * 5 + i, ratio * 3, 0);
      _dummy.updateMatrix();
      this.particleMesh.setMatrixAt(i, _dummy.matrix);
    }

    if (anyDirty) {
      this.particleMesh.instanceMatrix.needsUpdate = true;
      if (this.particleMesh.instanceColor) {
        this.particleMesh.instanceColor.needsUpdate = true;
      }
    }

    for (const s of this.slashes) {
      if (s.life <= 0) continue;
      s.life -= dt;
      if (s.life <= 0) {
        s.mesh.visible = false;
        continue;
      }
      const t = 1 - s.life / s.maxLife;
      (s.mesh.material as THREE.MeshBasicMaterial).opacity = (1 - t) * 0.95;
      s.mesh.scale.multiplyScalar(1 + dt * 2.2);
    }

    for (const r of this.rings) {
      if (r.life <= 0) continue;
      r.life -= dt;
      if (r.life <= 0) {
        r.mesh.visible = false;
        continue;
      }
      const t = 1 - r.life / r.maxLife;
      (r.mesh.material as THREE.MeshBasicMaterial).opacity = (1 - t) * 0.9;
      r.mesh.scale.setScalar(r.baseScale * (0.45 + t * 1.45));
    }
  }

  public clearAll(): void {
    for (let i = 0; i < MAX_PARTICLES; i++) {
      this.particles[i].active = false;
      _dummy.position.set(0, -100, 0);
      _dummy.scale.setScalar(0);
      _dummy.updateMatrix();
      this.particleMesh.setMatrixAt(i, _dummy.matrix);
    }
    this.particleMesh.instanceMatrix.needsUpdate = true;

    for (const s of this.slashes) {
      s.life = 0;
      s.mesh.visible = false;
    }
    for (const r of this.rings) {
      r.life = 0;
      r.mesh.visible = false;
    }
    for (const g of this.projMeshes.values()) {
      (g.userData.coreMat as THREE.Material).dispose();
      (g.userData.outerMat as THREE.Material).dispose();
      this.group.remove(g);
    }
    this.projMeshes.clear();
  }

  public dispose(): void {
    this.clearAll();
    for (const d of this.disposables) {
      d.dispose();
    }
  }
}
