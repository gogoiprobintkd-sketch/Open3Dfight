import * as THREE from 'three';

export interface ArenaHandle {
  group: THREE.Group;
  update: (time: number, dt: number, camX: number, isFight: boolean) => void;
  dispose: () => void;
}

const ARENA_IMAGE_URL = '/arena/arena.webp';
const IMAGE_W = 1912;
const IMAGE_H = 823;
/** Painted floor begins ~73% down from top; only the top 73% is shown on the backdrop. */
const VISIBLE_TOP_FRACTION = 0.73;
const CROP_ASPECT = IMAGE_W / (IMAGE_H * VISIBLE_TOP_FRACTION); // ~3.1825

/** Curved backdrop dimensions sized so edges never appear at any camera zoom/pan (even 21:9 ultrawide). */
const BACKDROP_Z = -20.2;
const BACKDROP_HEIGHT = 16.0;
const BACKDROP_WIDTH = BACKDROP_HEIGHT * CROP_ASPECT; // ~50.92
const BACKDROP_BOTTOM_Y = -0.82;
const BACKDROP_ARC_RADIUS = 64.0;

/**
 * Maps a point specified in percentages from the TOP-LEFT of the FULL 1912x823 image
 * onto our curved backdrop cylinder arc so living overlays align with painted features.
 */
function imagePercentToArc(pctX: number, pctY: number, zOffset = 0.14): { x: number; y: number; z: number; rotY: number } {
  const u = pctX / 100; // 0 (left) -> 1 (right)
  const vFromBottomCropped = (VISIBLE_TOP_FRACTION - pctY / 100) / VISIBLE_TOP_FRACTION; // 0 (bottom cut) -> 1 (top)
  const arcHalfAngle = BACKDROP_WIDTH / (2 * BACKDROP_ARC_RADIUS);
  const angle = (u - 0.5) * 2 * arcHalfAngle;
  const r = BACKDROP_ARC_RADIUS - zOffset;
  const x = Math.sin(angle) * r;
  const z = BACKDROP_Z + BACKDROP_ARC_RADIUS - Math.cos(angle) * r;
  const y = BACKDROP_BOTTOM_Y + vFromBottomCropped * BACKDROP_HEIGHT;
  return { x, y, z, rotY: -angle };
}

function createCurvedBackdropGeometry(width: number, height: number, radius: number, segments = 48): THREE.BufferGeometry {
  const geo = new THREE.PlaneGeometry(width, height, segments, 1);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const lx = pos.getX(i);
    const angle = lx / radius;
    const x = Math.sin(angle) * radius;
    // Curve gently forward at the sides so the valley wraps around the player
    const z = radius - Math.cos(angle) * radius;
    pos.setX(i, x);
    pos.setZ(i, z);
  }
  geo.computeVertexNormals();
  return geo;
}

/**
 * Procedural fallback sunset sky if arena.webp fails to load.
 */
function createFallbackSkyMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    toneMapped: false,
    fog: false,
    uniforms: {
      topColor: { value: new THREE.Color(0x281432) },
      midColor: { value: new THREE.Color(0x7c2c48) },
      horizonColor: { value: new THREE.Color(0xe86b2c) },
      sunDir: { value: new THREE.Vector2(0.54, 0.42) },
    },
    vertexShader: `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform vec3 topColor;
      uniform vec3 midColor;
      uniform vec3 horizonColor;
      uniform vec2 sunDir;
      varying vec2 vUv;
      void main() {
        float h = clamp(vUv.y, 0.0, 1.0);
        vec3 col = mix(horizonColor, midColor, smoothstep(0.0, 0.48, h));
        col = mix(col, topColor, smoothstep(0.38, 1.0, h));
        float d = distance(vec2(vUv.x, 1.0 - vUv.y), sunDir);
        col += vec3(1.0, 0.78, 0.35) * smoothstep(0.22, 0.02, d) * 0.65;
        col += vec3(1.0, 0.94, 0.72) * smoothstep(0.04, 0.015, d);
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
}

function createRadialGlowTexture(inner: string, mid: string, outer: string): THREE.CanvasTexture {
  const size = 128;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;
  const g = ctx.createRadialGradient(size / 2, size / 2, 2, size / 2, size / 2, size / 2);
  g.addColorStop(0, inner);
  g.addColorStop(0.45, mid);
  g.addColorStop(1, outer);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createWaterfallTexture(): THREE.CanvasTexture {
  const w = 64;
  const h = 256;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;
  ctx.clearRect(0, 0, w, h);

  let seed = 42;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };

  for (let i = 0; i < 32; i++) {
    const x = 6 + rand() * (w - 12);
    const y = rand() * h;
    const len = 28 + rand() * 75;
    const alpha = 0.08 + rand() * 0.22;
    const grad = ctx.createLinearGradient(x, y, x, y + len);
    grad.addColorStop(0, 'rgba(220,232,255,0)');
    grad.addColorStop(0.45, `rgba(225,235,255,${alpha})`);
    grad.addColorStop(1, 'rgba(200,220,248,0)');
    ctx.fillStyle = grad;
    ctx.fillRect(x, y, 2 + rand() * 3.5, len);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  return tex;
}

function createMistTexture(): THREE.CanvasTexture {
  const w = 256;
  const h = 128;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;
  ctx.clearRect(0, 0, w, h);

  const puffs = [
    { x: 65, y: 68, r: 58, a: 0.26 },
    { x: 128, y: 60, r: 66, a: 0.32 },
    { x: 190, y: 70, r: 54, a: 0.24 },
  ];
  for (const p of puffs) {
    const g = ctx.createRadialGradient(p.x, p.y, 4, p.x, p.y, p.r);
    g.addColorStop(0, `rgba(148, 128, 168, ${p.a})`);
    g.addColorStop(0.6, `rgba(116, 102, 138, ${p.a * 0.45})`);
    g.addColorStop(1, 'rgba(90, 80, 110, 0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
    ctx.fill();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Procedural worn brown-grey stone floor with thin cracks, small grass tufts,
 * and shallow puddles reflecting warm sunset orange (low roughness in puddles).
 */
function createCourtyardFloorTextures(anisotropy: number): {
  map: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
} {
  const w = 1024;
  const h = 512;

  const colCanvas = document.createElement('canvas');
  colCanvas.width = w;
  colCanvas.height = h;
  const ctx = colCanvas.getContext('2d')!;

  const bumpCanvas = document.createElement('canvas');
  bumpCanvas.width = w;
  bumpCanvas.height = h;
  const bCtx = bumpCanvas.getContext('2d')!;

  const roughCanvas = document.createElement('canvas');
  roughCanvas.width = w;
  roughCanvas.height = h;
  const rCtx = roughCanvas.getContext('2d')!;

  // Base mortar (deep warm espresso-umber matching painted terrace crevices)
  ctx.fillStyle = '#22140f';
  ctx.fillRect(0, 0, w, h);
  bCtx.fillStyle = '#404040';
  bCtx.fillRect(0, 0, w, h);
  rCtx.fillStyle = '#ececec';
  rCtx.fillRect(0, 0, w, h);

  let seed = 9001;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };

  const rows = 15;
  const cols = 34;
  const tileW = w / cols;
  const tileH = h / rows;
  const mortar = 3.5;

  // Draw warm terracotta-brown flagstones matching the sunset painting (#7f4835 / #6f4233)
  for (let r = 0; r < rows; r++) {
    const stagger = r % 2 === 1 ? tileW * 0.5 : 0;
    for (let c = -1; c <= cols; c++) {
      const tx = c * tileW + stagger;
      const ty = r * tileH;
      const v = rand();
      const red = Math.floor(72 + v * 36 + rand() * 8);
      const grn = Math.floor(40 + v * 21 + rand() * 6);
      const blu = Math.floor(30 + v * 15 + rand() * 5);

      ctx.fillStyle = `rgb(${red}, ${grn}, ${blu})`;
      ctx.fillRect(tx + mortar * 0.5, ty + mortar * 0.5, tileW - mortar, tileH - mortar);

      // Warm amber sunset rim catching the far (sunward) edge of each flagstone
      ctx.strokeStyle = 'rgba(225, 132, 72, 0.22)';
      ctx.lineWidth = 1.6;
      ctx.strokeRect(tx + mortar * 0.5 + 1, ty + mortar * 0.5 + 1, tileW - mortar - 2, tileH - mortar - 2);

      const bv = Math.floor(170 + rand() * 50);
      bCtx.fillStyle = `rgb(${bv},${bv},${bv})`;
      bCtx.fillRect(tx + mortar * 0.5, ty + mortar * 0.5, tileW - mortar, tileH - mortar);

      const rv = Math.floor(200 + rand() * 40);
      rCtx.fillStyle = `rgb(${rv},${rv},${rv})`;
      rCtx.fillRect(tx + mortar * 0.5, ty + mortar * 0.5, tileW - mortar, tileH - mortar);
    }
  }

  // Fine stone grain & warm sunset dust wear
  for (let i = 0; i < 4200; i++) {
    const gx = rand() * w;
    const gy = rand() * h;
    const bright = rand() > 0.52;
    ctx.fillStyle = bright ? 'rgba(235, 152, 94, 0.055)' : 'rgba(22, 12, 10, 0.085)';
    ctx.fillRect(gx, gy, 2 + rand() * 4, 2 + rand() * 3);
    bCtx.fillStyle = bright ? 'rgba(255,255,255,0.08)' : 'rgba(0,0,0,0.09)';
    bCtx.fillRect(gx, gy, 2, 2);
  }

  // Thin weathered cracks across tiles
  ctx.strokeStyle = 'rgba(24, 12, 9, 0.58)';
  bCtx.strokeStyle = 'rgba(24, 24, 24, 0.85)';
  ctx.lineWidth = 1.4;
  bCtx.lineWidth = 2;
  for (let i = 0; i < 22; i++) {
    let cx = rand() * w;
    let cy = rand() * h;
    ctx.beginPath();
    bCtx.beginPath();
    ctx.moveTo(cx, cy);
    bCtx.moveTo(cx, cy);
    const segs = 3 + Math.floor(rand() * 3);
    for (let s = 0; s < segs; s++) {
      cx += (rand() - 0.5) * 44;
      cy += (rand() - 0.5) * 32;
      ctx.lineTo(cx, cy);
      bCtx.lineTo(cx, cy);
    }
    ctx.stroke();
    bCtx.stroke();
  }

  // Small olive-ochre grass tufts tucked near seams in warm dusk light
  for (let i = 0; i < 65; i++) {
    const gx = rand() * w;
    const gy = rand() * h;
    const nearEdge = Math.abs(gy - h * 0.5) > h * 0.16 || Math.abs(gx - w * 0.5) > w * 0.34;
    if (!nearEdge && rand() > 0.22) continue;
    const r = 6 + rand() * 14;
    const g = ctx.createRadialGradient(gx, gy, 1, gx, gy, r);
    g.addColorStop(0, 'rgba(78, 70, 30, 0.65)');
    g.addColorStop(0.65, 'rgba(60, 50, 24, 0.34)');
    g.addColorStop(1, 'rgba(42, 34, 18, 0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.ellipse(gx, gy, r * 1.4, r * 0.8, rand() * Math.PI, 0, Math.PI * 2);
    ctx.fill();
  }

  // Soft courtyard lighting vignette matching the painting (warm center sun path, dark shadowed sides & foreground)
  const sideVignette = ctx.createLinearGradient(0, 0, w, 0);
  sideVignette.addColorStop(0.0, 'rgba(28, 16, 14, 0.52)');
  sideVignette.addColorStop(0.28, 'rgba(44, 24, 18, 0.24)');
  sideVignette.addColorStop(0.50, 'rgba(210, 108, 52, 0.14)');
  sideVignette.addColorStop(0.72, 'rgba(48, 26, 20, 0.22)');
  sideVignette.addColorStop(1.0, 'rgba(28, 16, 14, 0.52)');
  ctx.fillStyle = sideVignette;
  ctx.fillRect(0, 0, w, h);

  // Back-to-front tone match: cool dusty plum-slate along rear join (#4c3d44 -> #5e546c) & dark warm foreground (#402822)
  const depthGrad = ctx.createLinearGradient(0, 0, 0, h);
  depthGrad.addColorStop(0.0, 'rgba(78, 66, 86, 0.68)');
  depthGrad.addColorStop(0.16, 'rgba(72, 54, 62, 0.36)');
  depthGrad.addColorStop(0.32, 'rgba(130, 68, 42, 0.08)');
  depthGrad.addColorStop(0.72, 'rgba(38, 22, 18, 0.08)');
  depthGrad.addColorStop(1.0, 'rgba(24, 14, 12, 0.52)');
  ctx.fillStyle = depthGrad;
  ctx.fillRect(0, 0, w, h);

  // Shallow rainwater puddles reflecting glowing amber-copper sunset inside the main fighting lane
  const puddles = [
    { x: w * 0.50, y: h * 0.62, rx: 68, ry: 22 },
    { x: w * 0.54, y: h * 0.53, rx: 44, ry: 15 },
    { x: w * 0.42, y: h * 0.66, rx: 38, ry: 14 },
    { x: w * 0.60, y: h * 0.58, rx: 36, ry: 13 },
  ];
  for (const p of puddles) {
    // Rich sunset copper-orange puddle reflection matching painting (#924f30 -> #e58f53)
    const pg = ctx.createRadialGradient(p.x, p.y, 4, p.x, p.y, p.rx);
    pg.addColorStop(0, 'rgba(232, 128, 56, 0.56)');
    pg.addColorStop(0.5, 'rgba(168, 82, 42, 0.36)');
    pg.addColorStop(0.88, 'rgba(82, 44, 32, 0.16)');
    pg.addColorStop(1, 'rgba(82, 44, 32, 0)');
    ctx.fillStyle = pg;
    ctx.beginPath();
    ctx.ellipse(p.x, p.y, p.rx, p.ry, 0, 0, Math.PI * 2);
    ctx.fill();

    // Smooth glossy roughness inside puddle
    const rg = rCtx.createRadialGradient(p.x, p.y, 4, p.x, p.y, p.rx * 0.96);
    rg.addColorStop(0, 'rgba(18, 18, 18, 0.98)');
    rg.addColorStop(0.75, 'rgba(32, 32, 32, 0.9)');
    rg.addColorStop(1, 'rgba(220, 220, 220, 0)');
    rCtx.fillStyle = rg;
    rCtx.beginPath();
    rCtx.ellipse(p.x, p.y, p.rx, p.ry, 0, 0, Math.PI * 2);
    rCtx.fill();
  }

  const map = new THREE.CanvasTexture(colCanvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = anisotropy;

  const bumpMap = new THREE.CanvasTexture(bumpCanvas);
  bumpMap.anisotropy = anisotropy;

  const roughnessMap = new THREE.CanvasTexture(roughCanvas);
  roughnessMap.anisotropy = anisotropy;

  return { map, bumpMap, roughnessMap };
}

function createLeafClusterTexture(): THREE.CanvasTexture {
  const size = 256;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;
  ctx.clearRect(0, 0, size, size);

  // Dark overhanging vine silhouette with soft warm dusk rim edge
  ctx.strokeStyle = 'rgba(18, 14, 16, 0.92)';
  ctx.lineWidth = 4;
  const vines = [
    { x: 52, len: 215, sway: 14 },
    { x: 112, len: 185, sway: -12 },
    { x: 175, len: 235, sway: 16 },
    { x: 222, len: 145, sway: -10 },
  ];
  for (const v of vines) {
    ctx.beginPath();
    ctx.moveTo(v.x, 0);
    ctx.quadraticCurveTo(v.x + v.sway, v.len * 0.5, v.x - v.sway * 0.5, v.len);
    ctx.stroke();

    for (let y = 16; y < v.len - 8; y += 22) {
      const t = y / v.len;
      const vx = v.x + Math.sin(t * Math.PI) * v.sway * 0.6;
      for (const side of [-1, 1]) {
        ctx.save();
        ctx.translate(vx, y);
        ctx.rotate(side * (0.55 + Math.sin(y) * 0.25));
        ctx.fillStyle = y % 44 === 0 ? 'rgba(32, 34, 22, 0.92)' : 'rgba(20, 20, 18, 0.94)';
        ctx.beginPath();
        ctx.ellipse(side * 12, 0, 13, 5.5, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
    }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

interface FireBowlRig {
  flameOuter: THREE.Mesh;
  flameInner: THREE.Mesh;
  light: THREE.PointLight | null;
  phase: number;
  baseIntensity: number;
}

interface PaintedFireRig {
  glow: THREE.Mesh;
  baseOpacity: number;
  baseScale: number;
  phase: number;
  origin: { x: number; y: number; z: number };
}

export function buildTempleArena(renderer: THREE.WebGLRenderer, isSoftwareGl: boolean): ArenaHandle {
  const group = new THREE.Group();
  const disposables: Array<{ dispose: () => void }> = [];
  const track = <T extends { dispose: () => void }>(item: T): T => {
    disposables.push(item);
    return item;
  };

  // --- 1. CURVED BACKGROUND GROUP (shifts gently with camera for natural depth) ---
  const backdropGroup = new THREE.Group();
  group.add(backdropGroup);

  const backdropGeo = track(
    createCurvedBackdropGeometry(BACKDROP_WIDTH, BACKDROP_HEIGHT, BACKDROP_ARC_RADIUS, 48),
  );

  // Start with procedural sunset fallback so nothing ever shows blank while image loads
  let disposed = false;
  const fallbackMat = track(createFallbackSkyMaterial());
  const backdropMesh = new THREE.Mesh<THREE.BufferGeometry, THREE.Material>(backdropGeo, fallbackMat);
  backdropMesh.position.set(0, BACKDROP_BOTTOM_Y + BACKDROP_HEIGHT * 0.5, BACKDROP_Z);
  backdropMesh.renderOrder = -10;
  backdropGroup.add(backdropMesh);

  let loadedBackdropMat: THREE.MeshBasicMaterial | null = null;
  const loader = new THREE.TextureLoader();
  loader.load(
    ARENA_IMAGE_URL,
    (tex) => {
      if (disposed) {
        tex.dispose();
        return;
      }
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.minFilter = THREE.LinearMipmapLinearFilter;
      tex.magFilter = THREE.LinearFilter;
      tex.anisotropy = renderer.capabilities.getMaxAnisotropy();
      // Crop ONLY the top ~73% of the image (hide the painted floor below)
      tex.repeat.set(1, VISIBLE_TOP_FRACTION);
      tex.offset.set(0, 1 - VISIBLE_TOP_FRACTION);
      tex.needsUpdate = true;
      track(tex);

      // Unlit material: true colours, sRGB, NO tone mapping, NO scene fog
      const imgMat = track(
        new THREE.MeshBasicMaterial({
          map: tex,
          color: 0xffffff,
          toneMapped: false,
          fog: false,
          depthWrite: false,
        }),
      );
      loadedBackdropMat = imgMat;
      backdropMesh.material = imgMat;
    },
    undefined,
    () => {
      // Image failed to load: keep procedural sunset sky shader active
      loadedBackdropMat = null;
    },
  );

  // --- 4. BRING THE IMAGE TO LIFE (attached directly to backdropGroup so they track parallax) ---
  const warmGlowTex = track(
    createRadialGlowTexture(
      'rgba(255, 224, 140, 0.95)',
      'rgba(255, 118, 32, 0.45)',
      'rgba(255, 80, 16, 0)',
    ),
  );
  const sunGlowTex = track(
    createRadialGlowTexture(
      'rgba(255, 240, 190, 0.72)',
      'rgba(255, 148, 56, 0.28)',
      'rgba(255, 92, 24, 0)',
    ),
  );
  const waterfallTex = track(createWaterfallTexture());
  const mistTex = track(createMistTexture());

  // Soft pulsing glow around the sun at ~54%, 42%
  const sunPos = imagePercentToArc(54, 42, 0.25);
  const sunGlowMat = track(
    new THREE.MeshBasicMaterial({
      map: sunGlowTex,
      transparent: true,
      opacity: 0.48,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      fog: false,
      toneMapped: false,
    }),
  );
  const sunGlow = new THREE.Mesh(track(new THREE.PlaneGeometry(9.4, 9.4)), sunGlowMat);
  sunGlow.position.set(sunPos.x, sunPos.y, sunPos.z);
  sunGlow.rotation.y = sunPos.rotY;
  backdropGroup.add(sunGlow);

  // Flickering glows on the two painted fires at ~2%, 66% and ~86%, 57%
  const paintedFires: PaintedFireRig[] = [];
  const fireSpecs = [
    { px: 2, py: 66, scale: 3.45, baseOp: 0.62, phase: 0.3 },
    { px: 86, py: 57, scale: 3.8, baseOp: 0.66, phase: 2.1 },
  ];
  const glowPlaneGeo = track(new THREE.PlaneGeometry(1, 1));
  for (const fs of fireSpecs) {
    const pos = imagePercentToArc(fs.px, fs.py, 0.28);
    const mat = track(
      new THREE.MeshBasicMaterial({
        map: warmGlowTex,
        transparent: true,
        opacity: fs.baseOp,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        fog: false,
        toneMapped: false,
      }),
    );
    const mesh = new THREE.Mesh(glowPlaneGeo, mat);
    mesh.position.set(pos.x, pos.y, pos.z);
    mesh.rotation.y = pos.rotY;
    mesh.scale.setScalar(fs.scale);
    backdropGroup.add(mesh);
    paintedFires.push({
      glow: mesh,
      baseOpacity: fs.baseOp,
      baseScale: fs.scale,
      phase: fs.phase,
      origin: pos,
    });
  }

  // Gentle downward shimmer on waterfalls at ~78%, 54% and ~54%, 63%
  const fallSpecs = [
    { px: 78, py: 54, w: 3.35, h: 4.55, op: 0.42 },
    { px: 54, py: 63, w: 2.65, h: 3.1, op: 0.36 },
  ];
  const waterfallMeshes: Array<{ mesh: THREE.Mesh; offsetSpeed: number }> = [];
  for (let i = 0; i < fallSpecs.length; i++) {
    const wf = fallSpecs[i];
    const pos = imagePercentToArc(wf.px, wf.py, 0.22);
    const wfTex = i === 0 ? waterfallTex : track(waterfallTex.clone());
    wfTex.needsUpdate = true;
    const mat = track(
      new THREE.MeshBasicMaterial({
        map: wfTex,
        transparent: true,
        opacity: wf.op,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        fog: false,
        toneMapped: false,
      }),
    );
    const mesh = new THREE.Mesh(track(new THREE.PlaneGeometry(wf.w, wf.h)), mat);
    mesh.position.set(pos.x, pos.y, pos.z);
    mesh.rotation.y = pos.rotY;
    backdropGroup.add(mesh);
    waterfallMeshes.push({ mesh, offsetSpeed: 0.42 + i * 0.14 });
  }

  // Slow drifting valley mist layered over the misty valley (~36%..72%, ~60%..70%)
  const valleyMistSprites: Array<{ mesh: THREE.Mesh; baseX: number; driftRange: number; speed: number; phase: number }> = [];
  const valleyMistGeo = track(new THREE.PlaneGeometry(1, 1));
  const valleyMistSpecs = [
    { px: 40, py: 67, sx: 14, sy: 4.2, op: 0.22, speed: 0.12, phase: 0.0 },
    { px: 58, py: 68, sx: 15, sy: 4.5, op: 0.24, speed: 0.09, phase: 2.1 },
    { px: 73, py: 66, sx: 12, sy: 3.8, op: 0.18, speed: 0.11, phase: 4.0 },
  ];
  for (const ms of valleyMistSpecs) {
    const pos = imagePercentToArc(ms.px, ms.py, 0.35);
    const mat = track(
      new THREE.MeshBasicMaterial({
        map: mistTex,
        color: 0xa694b8,
        transparent: true,
        opacity: ms.op,
        depthWrite: false,
        fog: false,
      }),
    );
    const mesh = new THREE.Mesh(valleyMistGeo, mat);
    mesh.position.set(pos.x, pos.y, pos.z);
    mesh.rotation.y = pos.rotY;
    mesh.scale.set(ms.sx, ms.sy, 1);
    backdropGroup.add(mesh);
    valleyMistSprites.push({ mesh, baseX: pos.x, driftRange: 1.8, speed: ms.speed, phase: ms.phase });
  }

  // --- 2. REAL 3D STONE FLOOR (completely flat at y=0, fighters cast soft shadows on it) ---
  const maxAniso = renderer.capabilities.getMaxAnisotropy();
  const { map: floorMap, bumpMap: floorBump, roughnessMap: floorRough } = createCourtyardFloorTextures(maxAniso);
  track(floorMap);
  track(floorBump);
  track(floorRough);

  const floorGeo = track(new THREE.PlaneGeometry(68, 30));
  const floorMat = track(
    new THREE.MeshStandardMaterial({
      map: floorMap,
      bumpMap: floorBump,
      bumpScale: 0.032,
      roughnessMap: floorRough,
      roughness: 0.92,
      metalness: 0.12,
    }),
  );
  const floor = new THREE.Mesh(floorGeo, floorMat);
  floor.rotation.x = -Math.PI / 2;
  floor.position.set(0, 0, -4.2); // Spans x:[-34, +34], z:[+10.8, -19.2] — zero exposed edges on 16:9 & 21:9
  floor.receiveShadow = true;
  group.add(floor);

  // Seamless two-layer mist veil blending the rear stone ledge into the painted slate-violet valley mist (#5f546d)
  const joinBandCanvas = document.createElement('canvas');
  joinBandCanvas.width = 64;
  joinBandCanvas.height = 128;
  const jCtx = joinBandCanvas.getContext('2d')!;
  const jGrad = jCtx.createLinearGradient(0, 0, 0, 128);
  jGrad.addColorStop(0.0, 'rgba(255, 255, 255, 0)');
  jGrad.addColorStop(0.32, 'rgba(255, 255, 255, 0.36)');
  jGrad.addColorStop(0.58, 'rgba(255, 255, 255, 0.88)');
  jGrad.addColorStop(0.78, 'rgba(255, 255, 255, 0.68)');
  jGrad.addColorStop(1.0, 'rgba(255, 255, 255, 0)');
  jCtx.fillStyle = jGrad;
  jCtx.fillRect(0, 0, 64, 128);
  const joinBandTex = track(new THREE.CanvasTexture(joinBandCanvas));
  joinBandTex.colorSpace = THREE.SRGBColorSpace;

  const joinMistUpperMat = track(
    new THREE.MeshBasicMaterial({
      map: joinBandTex,
      color: 0x5f546d, // exact valley mist sampled from arena.webp at 68.5%-70%
      transparent: true,
      opacity: 0.68,
      depthWrite: false,
      fog: false,
      toneMapped: false,
    }),
  );
  const joinMistLowerMat = track(
    new THREE.MeshBasicMaterial({
      map: joinBandTex,
      color: 0x5e4a52, // warm dusky slate-plum bridging terracotta floor to violet valley mist
      transparent: true,
      opacity: 0.56,
      depthWrite: false,
      fog: false,
      toneMapped: false,
    }),
  );
  const joinBandGeo = track(new THREE.PlaneGeometry(66, 3.8));
  const joinUpper = new THREE.Mesh(joinBandGeo, joinMistUpperMat);
  joinUpper.position.set(0, 0.92, -16.4);
  group.add(joinUpper);

  const joinLower = new THREE.Mesh(joinBandGeo, joinMistLowerMat);
  joinLower.position.set(0, 0.28, -14.1);
  joinLower.scale.set(1, 0.62, 1);
  group.add(joinLower);

  // --- 3. 3D ELEMENTS (instanced broken stones, 2 fire bowls, corner foreground stones & leaves) ---
  const stoneMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x5c4c44,
      roughness: 0.9,
      metalness: 0.06,
    }),
  );
  const stoneDarkMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x261e20,
      roughness: 0.94,
      metalness: 0.04,
    }),
  );
  const bronzeMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x6e4b2b,
      roughness: 0.38,
      metalness: 0.78,
    }),
  );

  // Instanced low row of broken stones hiding the floor join + a few behind the fighters
  const stoneBlockGeo = track(new THREE.BoxGeometry(1, 1, 1));
  const joinStoneCount = 34;
  const joinStones = new THREE.InstancedMesh(stoneBlockGeo, stoneMat, joinStoneCount);
  joinStones.receiveShadow = true;
  joinStones.castShadow = false;

  const _dummy = new THREE.Object3D();
  let sSeed = 777;
  const srand = () => {
    sSeed = (sSeed * 16807) % 2147483647;
    return (sSeed - 1) / 2147483646;
  };
  for (let i = 0; i < joinStoneCount; i++) {
    const isRearJoin = i < 28;
    if (isRearJoin) {
      const t = i / 27;
      const sx = -26.0 + t * 52 + (srand() - 0.5) * 0.7;
      const sz = -13.6 + (srand() - 0.5) * 1.3;
      const w = 1.15 + srand() * 1.45;
      const h = 0.26 + srand() * 0.38;
      const d = 0.65 + srand() * 0.6;
      _dummy.position.set(sx, h * 0.5 - 0.03, sz);
      _dummy.rotation.set(0, (srand() - 0.5) * 0.35, (srand() - 0.5) * 0.08);
      _dummy.scale.set(w, h, d);
    } else {
      // A few sparse broken stone blocks safely behind the fighting lane (z = -3.6..-6.5)
      const side = i % 2 === 0 ? -1 : 1;
      const sx = side * (3.6 + srand() * 5.2);
      const sz = -4.2 - srand() * 3.0;
      const w = 0.75 + srand() * 0.8;
      const h = 0.26 + srand() * 0.42;
      const d = 0.55 + srand() * 0.5;
      _dummy.position.set(sx, h * 0.5 - 0.02, sz);
      _dummy.rotation.set(0, (srand() - 0.5) * 0.6, (srand() - 0.5) * 0.06);
      _dummy.scale.set(w, h, d);
    }
    _dummy.updateMatrix();
    joinStones.setMatrixAt(i, _dummy.matrix);
  }
  joinStones.instanceMatrix.needsUpdate = true;
  joinStones.computeBoundingSphere();
  group.add(joinStones);

  // Two 3D fire bowls behind the fighters, one near each side (never blocking fighters)
  const fireBowls: FireBowlRig[] = [];
  const pedGeo = track(new THREE.CylinderGeometry(0.24, 0.36, 0.78, 8));
  const bowlGeo = track(new THREE.CylinderGeometry(0.48, 0.24, 0.34, 10));
  const flameOuterGeo = track(new THREE.ConeGeometry(0.26, 0.76, 7));
  const flameInnerGeo = track(new THREE.ConeGeometry(0.14, 0.48, 6));
  const flameOuterMat = track(
    new THREE.MeshBasicMaterial({
      color: 0xff6a1a,
      transparent: true,
      opacity: 0.9,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    }),
  );
  const flameInnerMat = track(
    new THREE.MeshBasicMaterial({
      color: 0xffe490,
      transparent: true,
      opacity: 0.96,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    }),
  );

  const bowlPositions = [
    { x: -7.95, z: -2.45, phase: 0.0 },
    { x: 7.95, z: -2.45, phase: 1.9 },
  ];
  for (const bp of bowlPositions) {
    const g = new THREE.Group();
    g.position.set(bp.x, 0, bp.z);

    const ped = new THREE.Mesh(pedGeo, stoneDarkMat);
    ped.position.y = 0.39;
    ped.receiveShadow = true;
    g.add(ped);

    const bowl = new THREE.Mesh(bowlGeo, bronzeMat);
    bowl.position.y = 0.9;
    g.add(bowl);

    const flameOuter = new THREE.Mesh(flameOuterGeo, flameOuterMat);
    flameOuter.position.y = 1.38;
    g.add(flameOuter);

    const flameInner = new THREE.Mesh(flameInnerGeo, flameInnerMat);
    flameInner.position.y = 1.25;
    g.add(flameInner);

    let light: THREE.PointLight | null = null;
    if (!isSoftwareGl) {
      light = new THREE.PointLight(0xff8c3a, 14, 15, 1.6);
      light.position.set(0, 1.75, 0.35);
      g.add(light);
    }

    fireBowls.push({ flameOuter, flameInner, light, phase: bp.phase, baseIntensity: 14 });
    group.add(g);
  }

  // Foreground bottom-corner dark framing stones (kept strictly in outer bottom corners)
  const fgStoneSpecs = [
    { x: -6.9, y: 0.06, z: 5.2, sx: 1.5, sy: 0.42, sz: 1.1, ry: 0.4 },
    { x: -5.9, y: -0.02, z: 5.6, sx: 0.95, sy: 0.28, sz: 0.8, ry: -0.3 },
    { x: 6.9, y: 0.06, z: 5.2, sx: 1.55, sy: 0.44, sz: 1.1, ry: -0.45 },
    { x: 5.95, y: -0.02, z: 5.65, sx: 0.9, sy: 0.26, sz: 0.8, ry: 0.25 },
  ];
  const fgStones = new THREE.InstancedMesh(stoneBlockGeo, stoneDarkMat, fgStoneSpecs.length);
  for (let i = 0; i < fgStoneSpecs.length; i++) {
    const s = fgStoneSpecs[i];
    _dummy.position.set(s.x, s.y, s.z);
    _dummy.rotation.set(0.08, s.ry, 0);
    _dummy.scale.set(s.sx, s.sy, s.sz);
    _dummy.updateMatrix();
    fgStones.setMatrixAt(i, _dummy.matrix);
  }
  fgStones.instanceMatrix.needsUpdate = true;
  fgStones.computeBoundingSphere();
  group.add(fgStones);

  // Foreground hanging leaves strictly in the top-left & top-right corners (clear of health bars/timer)
  const leafTex = track(createLeafClusterTexture());
  const leafMat = track(
    new THREE.MeshBasicMaterial({
      map: leafTex,
      transparent: true,
      opacity: 0.72,
      depthWrite: false,
      side: THREE.DoubleSide,
    }),
  );
  const leafGeo = track(new THREE.PlaneGeometry(2.6, 2.2));
  const leafLeft = new THREE.Mesh(leafGeo, leafMat);
  leafLeft.position.set(-7.6, 3.65, 3.8);
  leafLeft.rotation.z = -0.1;
  const leafRight = new THREE.Mesh(leafGeo, leafMat);
  leafRight.position.set(7.6, 3.65, 3.8);
  leafRight.scale.x = -1;
  leafRight.rotation.z = 0.1;
  group.add(leafLeft, leafRight);

  // --- Floating sparks & embers (few particles for crisp 60 fps) ---
  const emberCount = 34;
  const emberGeo = track(new THREE.BoxGeometry(0.048, 0.048, 0.048));
  const emberMat = track(
    new THREE.MeshBasicMaterial({
      color: 0xffbe55,
      transparent: true,
      opacity: 0.88,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    }),
  );
  const embers = new THREE.InstancedMesh(emberGeo, emberMat, emberCount);
  embers.frustumCulled = false;
  embers.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  const emberSeeds = new Float32Array(emberCount * 4);
  for (let i = 0; i < emberCount; i++) {
    emberSeeds[i * 4 + 0] = i % 4; // 0,1 = painted fires; 2,3 = 3D bowls / floating arena
    emberSeeds[i * 4 + 1] = Math.random(); // phase offset
    emberSeeds[i * 4 + 2] = (Math.random() - 0.5) * 1.4; // x jitter
    emberSeeds[i * 4 + 3] = 0.38 + Math.random() * 0.42; // rise speed
  }
  group.add(embers);

  const arenaTargetTint = new THREE.Color(0xd9d9d9); // 15% darker during fights
  const arenaTitleTint = new THREE.Color(0xffffff);

  return {
    group,
    update(time: number, _dt: number, camX: number, isFight: boolean) {
      // Gentle depth parallax: backdrop follows ~80% of camera pan so it moves only a little
      backdropGroup.position.x = camX * 0.78;

      // Darken background by ~15% during fights so fighters pop cleanly
      if (loadedBackdropMat) {
        loadedBackdropMat.color.lerp(isFight ? arenaTargetTint : arenaTitleTint, 0.08);
      }

      // Soft pulsing sun glow
      const sunPulse = 0.94 + Math.sin(time * 1.4) * 0.08;
      sunGlow.scale.setScalar(sunPulse);
      sunGlowMat.opacity = (isFight ? 0.38 : 0.46) * sunPulse;

      // Painted fires flicker
      for (const pf of paintedFires) {
        const flick =
          Math.sin(time * 8.5 + pf.phase) * 0.14 +
          Math.sin(time * 17.3 + pf.phase * 1.7) * 0.08;
        pf.glow.scale.setScalar(pf.baseScale * (1 + flick * 0.3));
        (pf.glow.material as THREE.MeshBasicMaterial).opacity = pf.baseOpacity * (0.9 + flick);
      }

      // Waterfalls gentle downward shimmer
      for (const wf of waterfallMeshes) {
        const map = (wf.mesh.material as THREE.MeshBasicMaterial).map;
        if (map) {
          map.offset.y = (time * wf.offsetSpeed) % 1;
        }
      }

      // Valley mist slow horizontal drift
      for (const ms of valleyMistSprites) {
        ms.mesh.position.x = ms.baseX + Math.sin(time * ms.speed + ms.phase) * ms.driftRange;
      }

      // Gentle sway on corner hanging leaves
      leafLeft.rotation.z = -0.1 + Math.sin(time * 1.35) * 0.035;
      leafRight.rotation.z = 0.1 + Math.cos(time * 1.2 + 0.8) * 0.035;

      // 3D fire bowls flicker
      for (const fb of fireBowls) {
        const flick =
          Math.sin(time * 9.8 + fb.phase) * 0.12 +
          Math.sin(time * 19.6 + fb.phase * 1.9) * 0.07;
        fb.flameOuter.scale.set(1 - flick * 0.3, 1 + flick, 1 - flick * 0.3);
        fb.flameInner.scale.set(1 + flick * 0.2, 1 + flick * 1.2, 1 + flick * 0.2);
        fb.flameOuter.rotation.y = time * 1.7 + fb.phase;
        if (fb.light) {
          fb.light.intensity = fb.baseIntensity * (0.9 + flick * 1.1);
        }
      }

      // Rising sparks & floating embers
      for (let i = 0; i < emberCount; i++) {
        const src = emberSeeds[i * 4 + 0] | 0;
        const offset = emberSeeds[i * 4 + 1];
        const jitter = emberSeeds[i * 4 + 2];
        const speed = emberSeeds[i * 4 + 3];
        const p = (time * speed * 0.48 + offset) % 1;

        if (src === 0 || src === 1) {
          // Sparks rising from the two painted fires (shifted by backdrop parallax)
          const origin = paintedFires[src].origin;
          _dummy.position.set(
            backdropGroup.position.x + origin.x + jitter * (0.3 + p * 0.7),
            origin.y + 0.1 + p * 2.5,
            origin.z + 0.2,
          );
        } else if (src === 2) {
          // Sparks from the two 3D fire bowls
          const bp = bowlPositions[i % 2];
          _dummy.position.set(
            bp.x + jitter * 0.35 + Math.sin(time * 2.2 + i) * 0.14,
            1.25 + p * 2.8,
            bp.z + Math.cos(time * 2.0 + i) * 0.12,
          );
        } else {
          // Loose drifting embers across the courtyard
          _dummy.position.set(
            Math.sin(i * 1.9 + time * 0.18) * 7.2,
            0.35 + p * 4.2,
            -3.0 + (i % 5) * 1.0,
          );
        }
        const s = Math.sin(p * Math.PI) * 1.15;
        _dummy.scale.setScalar(s);
        _dummy.rotation.set(time + i, time * 0.7, 0);
        _dummy.updateMatrix();
        embers.setMatrixAt(i, _dummy.matrix);
      }
      embers.instanceMatrix.needsUpdate = true;
    },
    dispose() {
      disposed = true;
      for (const d of disposables) {
        d.dispose();
      }
    },
  };
}
