import * as THREE from 'three';
import { SpatialBatcher, buildInstancedBuckets, compose } from './batcher.js';
import { buildMordorAxes } from './mordor-terrain.js';
import { createGridTriangleSampler } from './mordor-geo.js';
import {
  MINAS_TIRITH_RECT, MT, tierY, tierRin, tierWallTop, anduinCenterX, anduinWaterY,
  minasTirithFinalHeight, minasTirithNaturalHeight, minasTirithTargetHeight, getTierGateOpenings, computeWallArcSpans, MT_ROAD_SEGMENTS,
  RAMMAS_LOOP, RAMMAS_GATES, MT_RAMMAS_SEGMENTS, NORTHWAY_ROAD, SOUTH_HARLOND_ROAD, inMinasTirithRect,
  HARLOND_QUAY, TOWER_SPIRAL, towerSpiralEndAngle, polarPoint,
} from './minas-tirith-geo.js';
import { MT_SITES, MT_PROP_SPOTS, pointToRoadClearance, obbOverlap2D } from './minas-tirith-sites.js';
import { MINAS_TIRITH_ZONES, GONDOR_BIRD_PRESET } from './minas-tirith-zones.js';

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const lerp = (a, b, t) => a + (b - a) * t;
function smoothstep(a, b, x) {
  if (a === b) return x < a ? 0 : 1;
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
}
function angleDiff(a, b) {
  let d = a - b;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return d;
}

function toWorld(b, lx, lz) {
  const c = Math.cos(b.rotY), s = Math.sin(b.rotY);
  return [b.x + c * lx + s * lz, b.z - s * lx + c * lz];
}

function makeGablePrism(w, d, h) {
  const hw = w * 0.5, hd = d * 0.5;
  const A = [-hw, 0, -hd], B = [hw, 0, -hd], C = [hw, 0, hd], D = [-hw, 0, hd], R1 = [-hw, h, 0], R2 = [hw, h, 0];
  const pos = [], uv = [];
  const pushTri = (p, q, r) => {
    pos.push(...p, ...q, ...r);
    uv.push(p[0] * 0.2, p[2] * 0.2, q[0] * 0.2, q[2] * 0.2, r[0] * 0.2, r[2] * 0.2);
  };
  // South slope (z >= 0) faces outward +Z: D(-hw,0,hd), C(hw,0,hd), R2(hw,h,0), R1(-hw,h,0)
  pushTri(D, R1, C); pushTri(D, C, R2);
  // North slope (z <= 0) faces -Z: B(hw,0,-hd), A(-hw,0,-hd), R1(-hw,h,0), R2(hw,h,0)
  pushTri(B, R2, A); pushTri(B, A, R1);
  // Gable triangles: +X face C? +X end (x=+hw): B(hw,0,-hd), C(hw,0,hd), R2(hw,h,0)
  pushTri(B, R2, C);
  // -X end: D(-hw,0,hd), A(-hw,0,-hd), R1(-hw,h,0)
  pushTri(D, R1, A);
  // Bottom cap (rarely seen)
  pushTri(A, B, C); pushTri(A, C, D);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.computeVertexNormals();
  return g;
}

function slopedSlabGeo(p0, p1, w, thick) {
  // p0, p1 = [x, y, z] top-deck endpoints; vertical thickness below deck
  const dx = p1[0] - p0[0], dz = p1[2] - p0[2];
  const L = Math.hypot(dx, dz) || 1;
  const px = dz / L, pz = -dx / L;
  const hw = w * 0.5;
  const aL = [p0[0] - px * hw, p0[1], p0[2] - pz * hw], aR = [p0[0] + px * hw, p0[1], p0[2] + pz * hw];
  const bL = [p1[0] - px * hw, p1[1], p1[2] - pz * hw], bR = [p1[0] + px * hw, p1[1], p1[2] + pz * hw];
  const aLb = [aL[0], aL[1] - thick, aL[2]], aRb = [aR[0], aR[1] - thick, aR[2]];
  const bLb = [bL[0], bL[1] - thick, bL[2]], bRb = [bR[0], bR[1] - thick, bR[2]];
  const pos = [], uv = [];
  const quad = (a, b, c, d) => {
    pos.push(...a, ...b, ...c, ...a, ...c, ...d);
    uv.push(a[0] * 0.12, a[2] * 0.12, b[0] * 0.12, b[2] * 0.12, c[0] * 0.12, c[2] * 0.12, a[0] * 0.12, a[2] * 0.12, c[0] * 0.12, c[2] * 0.12, d[0] * 0.12, d[2] * 0.12);
  };
  quad(aL, bL, bR, aR); // top
  quad(aLb, aRb, bRb, bLb); // bottom
  quad(aL, aLb, bLb, bL); // -perp side
  quad(aR, bR, bRb, aRb); // +perp side
  quad(aL, aR, aRb, aLb); // end A
  quad(bL, bLb, bRb, bR); // end B
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.computeVertexNormals();
  return g;
}

function makeGondorBannerMat(darkField = true) {
  if (typeof document === 'undefined') {
    return new THREE.MeshStandardMaterial({ color: darkField ? 0x22262c : 0xeeeae0, side: THREE.DoubleSide, roughness: 0.85 });
  }
  const cv = document.createElement('canvas');
  cv.width = 192; cv.height = 384;
  const ctx = cv.getContext('2d');
  ctx.fillStyle = darkField ? '#1e242b' : '#f0ece0';
  ctx.fillRect(0, 0, cv.width, cv.height);
  ctx.strokeStyle = darkField ? '#bfc8d2' : '#b9a055';
  ctx.lineWidth = 6; ctx.strokeRect(8, 8, cv.width - 16, cv.height - 16);
  const tree = darkField ? '#f3f6f8' : '#2c3d2a';
  ctx.strokeStyle = tree; ctx.fillStyle = tree; ctx.lineCap = 'round';
  ctx.lineWidth = 9;
  ctx.beginPath(); ctx.moveTo(96, 315); ctx.lineTo(96, 140); ctx.stroke();
  ctx.lineWidth = 6;
  const branch = (x0, y0, x1, y1, x2, y2) => { ctx.beginPath(); ctx.moveTo(x0, y0); ctx.quadraticCurveTo(x1, y1, x2, y2); ctx.stroke(); };
  branch(96, 205, 62, 185, 50, 160); branch(96, 205, 130, 185, 142, 160);
  branch(96, 175, 70, 150, 64, 126); branch(96, 175, 122, 150, 128, 126);
  branch(96, 152, 86, 128, 86, 108); branch(96, 152, 106, 128, 106, 108);
  branch(96, 140, 96, 115, 96, 98);
  // Leaves clusters
  for (const [lx, ly] of [[50,158],[142,158],[64,124],[128,124],[86,106],[106,106],[96,96],[44,178],[148,178]]) {
    ctx.beginPath(); ctx.arc(lx, ly, 10, 0, Math.PI * 2); ctx.fill();
  }
  // Seven stars arc above tree
  for (let i = -3; i <= 3; i++) {
    const sx = 96 + i * 21, sy = 76 + Math.abs(i) * 4;
    ctx.beginPath(); ctx.arc(sx, sy, 3.5, 0, Math.PI * 2); ctx.fill();
  }
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  return new THREE.MeshStandardMaterial({ map: tex, side: THREE.DoubleSide, roughness: 0.85 });
}

function makeCrimsonBannerMat() {
  if (typeof document === 'undefined') return new THREE.MeshStandardMaterial({ color: 0x8a2424, side: THREE.DoubleSide, roughness: 0.85 });
  const cv = document.createElement('canvas');
  cv.width = 160; cv.height = 320;
  const ctx = cv.getContext('2d');
  ctx.fillStyle = '#8e2626'; ctx.fillRect(0, 0, 160, 320);
  ctx.strokeStyle = '#d8b55b'; ctx.lineWidth = 7; ctx.strokeRect(8, 8, 144, 304);
  ctx.strokeStyle = '#e8c874'; ctx.fillStyle = '#e8c874'; ctx.lineCap = 'round';
  ctx.lineWidth = 7;
  ctx.beginPath(); ctx.moveTo(80, 265); ctx.lineTo(80, 110); ctx.stroke();
  ctx.lineWidth = 4.5;
  for (const [x0, y0, x1, y1, x2, y2] of [[80, 185, 48, 168, 40, 145], [80, 185, 112, 168, 120, 145], [80, 150, 58, 132, 54, 112], [80, 150, 102, 132, 106, 112]]) {
    ctx.beginPath(); ctx.moveTo(x0, y0); ctx.quadraticCurveTo(x1, y1, x2, y2); ctx.stroke();
  }
  for (const [x, y] of [[40, 143], [120, 143], [54, 110], [106, 110], [80, 104], [50, 165], [110, 165]]) { ctx.beginPath(); ctx.arc(x, y, 8, 0, Math.PI * 2); ctx.fill(); }
  const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace;
  return new THREE.MeshStandardMaterial({ map: tex, side: THREE.DoubleSide, roughness: 0.85 });
}

function makePlainWhiteBannerMat() {
  return new THREE.MeshStandardMaterial({ color: 0xf2efe6, side: THREE.DoubleSide, roughness: 0.9 });
}

function makeAnduinWaterMaterial() {
  return new THREE.ShaderMaterial({
    transparent: false,
    depthWrite: true,
    side: THREE.DoubleSide,
    uniforms: {
      uTime: { value: 0 },
      uFogColor: { value: new THREE.Color(0x524049) },
      uFogNear: { value: 260 },
      uFogFar: { value: 4600 },
    },
    vertexShader: /* glsl */`
      attribute float aAcross;
      varying float vAcross;
      varying vec2 vXZ;
      varying float vDepth;
      uniform float uTime;
      void main() {
        vec3 p = position;
        p.y += 0.06 * sin(p.z * 0.35 - uTime * 2.1 + p.x * 0.4);
        vAcross = aAcross;
        vXZ = p.xz;
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        vDepth = -mv.z;
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: /* glsl */`
      precision highp float;
      varying float vAcross;
      varying vec2 vXZ;
      varying float vDepth;
      uniform float uTime;
      uniform vec3 uFogColor;
      uniform float uFogNear;
      uniform float uFogFar;
      void main() {
        float flow = vXZ.y * 0.12 - uTime * 1.8;
        float s1 = sin(flow + sin(vXZ.x * 0.35) * 2.4) * 0.5 + 0.5;
        float s2 = sin(flow * 2.3 + vXZ.x * 0.7 - uTime * 0.6) * 0.5 + 0.5;
        float current = smoothstep(0.72, 0.98, s1 * 0.65 + s2 * 0.35);
        float shore = abs(vAcross - 0.5) * 2.0;
        float foam = smoothstep(0.78, 0.99, shore) * (0.45 + 0.55 * s1);
        vec3 deep = vec3(0.16, 0.39, 0.49);
        vec3 shallow = vec3(0.27, 0.55, 0.62);
        vec3 cSrgb = mix(deep, shallow, shore * 0.6);
        cSrgb = mix(cSrgb, vec3(0.66, 0.84, 0.88), current * 0.42);
        cSrgb = mix(cSrgb, vec3(0.9, 0.96, 0.95), foam * 0.65);
        vec3 cLin = pow(cSrgb, vec3(2.2));
        float fogF = clamp((vDepth - uFogNear) / max(1.0, uFogFar - uFogNear), 0.0, 1.0);
        gl_FragColor = vec4(mix(cLin, uFogColor, fogF * 0.85), 1.0);
      }
    `,
  });
}

function makeWhiteAshlarTexture() {
  if (typeof document === 'undefined') return null;
  const cv = document.createElement('canvas');
  cv.width = 512; cv.height = 512;
  const ctx = cv.getContext('2d');
  ctx.fillStyle = '#dcd9d0';
  ctx.fillRect(0, 0, 512, 512);
  const rows = 8, rowH = 512 / rows;
  for (let r = 0; r < rows; r++) {
    const y = r * rowH;
    const offset = (r % 2) * 64;
    for (let c = -1; c < 5; c++) {
      const x = c * 128 + offset;
      const shade = ((r * 7 + c * 13) % 5) - 2;
      const v = 228 + shade * 3;
      ctx.fillStyle = `rgb(${v},${v - 2},${v - 8})`;
      ctx.fillRect(x + 2, y + 2, 124, rowH - 4);
      ctx.strokeStyle = 'rgba(118,122,128,0.55)';
      ctx.lineWidth = 2;
      ctx.strokeRect(x + 1, y + 1, 126, rowH - 2);
      // Subtle corner pencil hatching for hand-drawn stone feel
      ctx.strokeStyle = 'rgba(96,104,116,0.12)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(x + 8, y + 12); ctx.lineTo(x + 22, y + 5);
      ctx.moveTo(x + 8, y + 20); ctx.lineTo(x + 30, y + 5);
      ctx.stroke();
    }
  }
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 8;
  return tex;
}

export function buildMinasTirithWorld(scene, M, T, physics, mordorMats) {
  const group = new THREE.Group();
  group.name = 'Minas Tirith White City & Pelennor';
  scene.add(group);

  const mats = mordorMats || {};
  const tex = T || {};
  const std = (color, extra = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.86, metalness: 0.02, ...extra });
  const rockTex = tex.rock || tex.cliffRock || M.rock?.map || null;
  const stoneTex = tex.stone || M.stone?.map || null;
  const woodTex = tex.wood || M.wood?.map || M.bark?.map || null;

  const ashlarTex = makeWhiteAshlarTexture();
  const P = {
    whiteStone: std(0xf4f2ec, { map: ashlarTex, roughness: 0.88 }),
    ivoryStone: std(0xe6e1d3, { roughness: 0.8 }),
    plinthStone: std(0xb4b8bc, { map: ashlarTex, roughness: 0.92 }),
    courtPaving: std(0xdfdcd4, { map: ashlarTex, roughness: 0.86 }),
    terracePaving: std(0xcecfcc, { map: ashlarTex, roughness: 0.9 }),
    towerWhite: std(0xf0eee7, { roughness: 0.78 }),
    trimGrey: std(0x8e959d, { roughness: 0.88 }),
    darkTrim: std(0x5c636d, { roughness: 0.85 }),
    rammasStone: std(0xe2ded4, { map: ashlarTex, roughness: 0.92 }),
    rockKeel: std(0x767a80, { map: rockTex, roughness: 0.98 }),
    marble: std(0xded9cc, { roughness: 0.68 }),
    blackStone: std(0x1f2126, { roughness: 0.42, metalness: 0.15 }),
    slateRoof: std(0x5c738c, { roughness: 0.8 }),
    slateRoofAlt: std(0x4c637e, { roughness: 0.82 }),
    plasterWarm: std(0xdcc9a6, { roughness: 0.9 }),
    bannerCrimson: makeCrimsonBannerMat(),
    snowGround: new THREE.MeshStandardMaterial({ color: 0xf6f9fc, emissive: 0x2c3642, emissiveIntensity: 0.45, roughness: 0.96, metalness: 0 }),
    darkTimber: std(0x4a3322, { map: woodTex, roughness: 0.88 }),
    woodMid: std(0x6d4c31, { map: woodTex, roughness: 0.85 }),
    iron: std(0x3b4148, { metalness: 0.55, roughness: 0.45 }),
    windowDark: new THREE.MeshBasicMaterial({ color: 0x232b36 }),
    windowLit: new THREE.MeshBasicMaterial({ color: 0xf0cf82 }),
    bannerDark: makeGondorBannerMat(true),
    bannerWhite: makePlainWhiteBannerMat(),
    bannerWhiteTree: mats.whiteTreeBanner || makeGondorBannerMat(false),
    lawn: std(0x5d8a46, { roughness: 0.95 }),
    soil: std(0x4b3927, { roughness: 1 }),
    foliageA: std(0x557a3a, { roughness: 0.92 }),
    foliageB: std(0x6e8e48, { roughness: 0.92 }),
    foliageC: std(0x7f9954, { roughness: 0.92 }),
    bark: std(0x5b4532, { map: woodTex, roughness: 0.95 }),
    deadBark: std(0xded8cc, { roughness: 0.88 }),
    blossom: new THREE.MeshBasicMaterial({ color: 0xfbfaf2 }),
    gold: std(0xc8a24c, { metalness: 0.55, roughness: 0.35 }),
    emberGlow: mats.emberGlow || new THREE.MeshBasicMaterial({ color: 0xff7b26 }),
    flameCore: mats.flameCore || new THREE.MeshBasicMaterial({ color: 0xffd16a }),
    lampGlow: new THREE.MeshBasicMaterial({ color: 0xffd98a }),
    waterBasin: new THREE.MeshStandardMaterial({ color: 0x4c97ad, roughness: 0.2, metalness: 0.15 }),
    fountainJet: new THREE.MeshBasicMaterial({ color: 0xcceef5, transparent: true, opacity: 0.65, depthWrite: false }),
    clothRed: std(0x9a3b2e, { roughness: 0.9 }),
    clothGold: std(0xba9040, { roughness: 0.9 }),
    clothTeal: std(0x3e6d6b, { roughness: 0.9 }),
    tomato: std(0xd24528, { roughness: 0.6 }),
    hay: std(0xc8ae64, { roughness: 0.95 }),
    bedWhite: std(0xece8dc, { roughness: 0.85 }),
    bedBlue: std(0x5d7695, { roughness: 0.88 }),
    statue: std(0xe1ddd2, { roughness: 0.78 }),
    bookA: std(0x8c3327, { roughness: 0.8 }),
    bookB: std(0x2d6247, { roughness: 0.8 }),
    bookC: std(0x335284, { roughness: 0.8 }),
    bookD: std(0xa87e33, { roughness: 0.8 }),
    darkCloth: std(0x23262b, { roughness: 0.92 }),
    shieldWhite: std(0xefede4, { roughness: 0.65 }),
    steel: std(0xc3cbd3, { metalness: 0.58, roughness: 0.34 }),
  };

  const batch = new SpatialBatcher(group, 240);
  const geoCache = new Map();
  const cachedBox = (w, h, d) => {
    const key = `b${w.toFixed(3)},${h.toFixed(3)},${d.toFixed(3)}`;
    if (!geoCache.has(key)) geoCache.set(key, new THREE.BoxGeometry(w, h, d));
    return geoCache.get(key);
  };
  const cachedCyl = (rt, rb, h, seg = 12) => {
    const key = `c${rt.toFixed(3)},${rb.toFixed(3)},${h.toFixed(3)},${seg}`;
    if (!geoCache.has(key)) geoCache.set(key, new THREE.CylinderGeometry(rt, rb, h, seg));
    return geoCache.get(key);
  };
  const cachedCone = (r, h, seg = 4) => {
    const key = `k${r.toFixed(3)},${h.toFixed(3)},${seg}`;
    if (!geoCache.has(key)) geoCache.set(key, new THREE.ConeGeometry(r, h, seg));
    return geoCache.get(key);
  };
  const cachedSphere = (r, ws = 10, hs = 8) => {
    const key = `s${r.toFixed(3)},${ws},${hs}`;
    if (!geoCache.has(key)) geoCache.set(key, new THREE.SphereGeometry(r, ws, hs));
    return geoCache.get(key);
  };
  const cachedGable = (w, d, h) => {
    const key = `g${w.toFixed(2)},${d.toFixed(2)},${h.toFixed(2)}`;
    if (!geoCache.has(key)) geoCache.set(key, makeGablePrism(w, d, h));
    return geoCache.get(key);
  };

  const masonryBoxGeo = (w, h, d) => {
    const key = `m${w.toFixed(3)},${h.toFixed(3)},${d.toFixed(3)}`;
    if (!geoCache.has(key)) {
      const g = new THREE.BoxGeometry(w, h, d);
      const uv = g.attributes.uv;
      const su = Math.max(w, d) / 4.4, sv = Math.max(h, 0.8) / 2.4;
      for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * su, uv.getY(i) * sv);
      geoCache.set(key, g);
    }
    return geoCache.get(key);
  };
  const scalePlanarUV = (g, outerR, tileSize = 4.2) => {
    const uv = g.attributes.uv, k = (2 * outerR) / tileSize;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, (uv.getX(i) - 0.5) * k + 0.5, (uv.getY(i) - 0.5) * k + 0.5);
    return g;
  };
  const putBox = (batchObj, w, h, d, mat, x, yCenter, z, rotY = 0, castShadow = true, receiveShadow = true, localRx = 0, localRz = 0) => {
    const geo = mat && mat.map === ashlarTex && ashlarTex ? masonryBoxGeo(w, h, d) : cachedBox(w, h, d);
    batchObj.put(geo, mat, compose(x, yCenter, z, rotY, localRx, localRz, 1, 1, 1), { castShadow, receiveShadow });
  };
  // Local frame helper for an oriented building frame b={x,z,rotY} sitting on floorY
  const localBox = (b, floorY, lx, lyBottom, lz, w, h, d, mat, opts = {}) => {
    const [wx, wz] = toWorld(b, lx, lz);
    const cast = opts.castShadow !== false;
    putBox(batch, w, h, d, mat, wx, floorY + lyBottom + h * 0.5, wz, b.rotY + (opts.ry || 0), cast, opts.receiveShadow !== false, opts.rx || 0, opts.rz || 0);
    if (opts.collider !== false) physics.addBox(wx, floorY + lyBottom, wz, w, h, d, b.rotY + (opts.ry || 0));
  };
  const localCyl = (b, floorY, lx, lyBottom, lz, rTop, rBot, h, seg, mat, opts = {}) => {
    const [wx, wz] = toWorld(b, lx, lz);
    batch.put(cachedCyl(rTop, rBot, h, seg), mat, compose(wx, floorY + lyBottom + h * 0.5, wz, b.rotY + (opts.ry || 0)), { castShadow: opts.castShadow !== false, receiveShadow: true });
    if (opts.collider) physics.addCylinder(wx, wz, Math.max(rTop, rBot), floorY + lyBottom, floorY + lyBottom + h);
  };

  // Gate registry for sliding rolling-door leaves with exact sliding OBB colliders
  const gates = [];
  let allyPosRef = null;

  function makeSlidingGate({ id, x, z, floorY, passageHalfW, doorH, wallRotY, passageDirX, passageDirZ, label, speed = 0.55, openRadius = 30 }) {
    // wallRotY: local Z along wall tangent; door leaf geometry runs along wall tangent (local Z)
    const gGroup = new THREE.Group();
    gGroup.name = id + ' doors';
    group.add(gGroup);
    const leafW = passageHalfW + 0.15;
    const buildLeaf = (side) => {
      const pivot = new THREE.Group();
      gGroup.add(pivot);
      // Door panels built as immediate meshes in world coords computed each frame? Simpler: build in local group and position group by transform
      const leafMesh = new THREE.Group();
      const panel = new THREE.Mesh(new THREE.BoxGeometry(0.55, doorH, leafW), P.darkTimber);
      panel.castShadow = true; panel.receiveShadow = true;
      leafMesh.add(panel);
      for (let k = 0; k < 3; k++) {
        const band = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.28, leafW + 0.04), P.iron);
        band.position.y = -doorH * 0.32 + k * (doorH * 0.32);
        leafMesh.add(band);
      }
      for (let s = -2; s <= 2; s++) {
        const plankLine = new THREE.Mesh(new THREE.BoxGeometry(0.59, doorH - 0.1, 0.06), P.woodMid);
        plankLine.position.z = s * (leafW / 5.5);
        leafMesh.add(plankLine);
      }
      pivot.add(leafMesh);
      const box = physics.addBox(x, floorY, z, 0.7, doorH, leafW, wallRotY);
      return { pivot, box, side };
    };
    const left = buildLeaf(-1), right = buildLeaf(1);
    const tx = Math.sin(wallRotY), tz = Math.cos(wallRotY); // wall tangent unit in world
    const state = { id, label: label || id, x, z, floorY, passageHalfW, wallRotY, tx, tz, open: 0, openAngle: 0, isOpen: false, openCount: 0, everOpened: false, speed, openRadius, leaves: [left, right], forceOpen: null };
    const applyOpen = () => {
      // Closed: leaves centered at ±(leafW*0.5) along tangent from gate centre. Open: slide outward into wall pockets.
      const closedOffset = leafW * 0.5 - 0.08;
      const openOffset = passageHalfW + leafW + 0.4;
      const offset = lerp(closedOffset, openOffset, state.open);
      for (const L of [left, right]) {
        const s = L.side; // -1 or +1
        const cx = x + tx * s * offset, cz = z + tz * s * offset;
        L.pivot.position.set(cx, floorY + doorH * 0.5, cz);
        L.pivot.rotation.y = wallRotY;
        L.box.x = cx; L.box.z = cz; L.box.y0 = floorY; L.box.y1 = floorY + doorH;
        L.box.rotY = wallRotY; L.box.c = Math.cos(wallRotY); L.box.s = Math.sin(wallRotY);
        L.box.hw = 0.35; L.box.hd = leafW * 0.5;
        if (physics.updateBox) physics.updateBox(L.box);
      }
    };
    applyOpen();
    state.forceOpen = () => {
      if (state.open === 0) state.openCount++;
      state.open = 1; state.openAngle = 1.4; state.isOpen = true; state.everOpened = true;
      applyOpen();
    };
    gates.push(state);
    const updateGate = (dt, pos, bird) => {
      let near = false;
      if (pos && !bird) near = Math.hypot(pos.x - x, pos.z - z) <= state.openRadius;
      if (!near && allyPosRef && !bird) {
        const a = typeof allyPosRef === 'function' ? allyPosRef() : allyPosRef;
        if (a && Math.hypot(a.x - x, a.z - z) <= state.openRadius) near = true;
      }
      const prev = state.open;
      if (near) {
        if (state.open === 0) { state.openCount++; state.everOpened = true; }
        state.open = Math.min(1, state.open + state.speed * dt);
      } else {
        state.open = Math.max(0, state.open - state.speed * 0.75 * dt);
      }
      state.openAngle = state.open * 1.4;
      state.isOpen = state.open > 0.85;
      if (Math.abs(state.open - prev) > 1e-5) applyOpen();
    };
    return { state, updateGate };
  }

  // Crowned King head keystone relief on a wall face at (wx, yCentre, wz) facing outward along (nx, nz)
  function putKingKeystone(wx, yCenter, wz, nx, nz, scale = 1) {
    // Local frame where local +Z points outward along normal (nx, nz)
    const rotY = Math.atan2(nx, nz);
    const b = { x: wx, z: wz, rotY };
    const s = scale;
    const sMat = P.marble, shade = P.trimGrey;
    // Backing keystone trapezoid block (taper via two stacked boxes)
    localBox(b, yCenter, 0, -1.1 * s, 0, 2.4 * s, 2.2 * s, 0.55 * s, P.ivoryStone, { collider: false, castShadow: true });
    // Face head, brow, nose, eyes, moustache, beard, crown band & 5 points (all protruding +local Z)
    localBox(b, yCenter, 0, -0.38 * s, 0.34 * s, 1.05 * s, 1.0 * s, 0.24 * s, sMat, { collider: false });
    localBox(b, yCenter, 0, 0.3 * s, 0.4 * s, 1.2 * s, 0.18 * s, 0.22 * s, shade, { collider: false }); // brow
    localBox(b, yCenter, 0, -0.1 * s, 0.52 * s, 0.22 * s, 0.55 * s, 0.22 * s, sMat, { collider: false }); // nose
    for (const side of [-1, 1]) {
      localBox(b, yCenter, side * 0.3 * s, 0.14 * s, 0.48 * s, 0.22 * s, 0.14 * s, 0.12 * s, P.darkTrim, { collider: false }); // eyes
      localBox(b, yCenter, side * 0.22 * s, -0.28 * s, 0.5 * s, 0.34 * s, 0.16 * s, 0.16 * s, sMat, { collider: false }); // moustache
    }
    // Beard tiers tapering down
    localBox(b, yCenter, 0, -0.62 * s, 0.44 * s, 0.78 * s, 0.42 * s, 0.22 * s, sMat, { collider: false });
    localBox(b, yCenter, 0, -0.88 * s, 0.42 * s, 0.46 * s, 0.28 * s, 0.2 * s, sMat, { collider: false });
    // Crown band + 5 points
    localBox(b, yCenter, 0, 0.46 * s, 0.42 * s, 1.32 * s, 0.22 * s, 0.3 * s, shade, { collider: false });
    for (let k = -2; k <= 2; k++) {
      const hP = (k === 0 ? 0.5 : Math.abs(k) === 1 ? 0.4 : 0.3) * s;
      localBox(b, yCenter, k * 0.27 * s, 0.66 * s, 0.42 * s, 0.14 * s, hP, 0.22 * s, P.ivoryStone, { collider: false });
    }
  }

  // ---------------- 1. Terrain mesh over MINAS_TIRITH_RECT ----------------
  const R = MINAS_TIRITH_RECT;
  const buildTirithAxis = (min, max, step) => {
    const out = [min];
    for (let v = min + step; v < max - step * 0.35; v += step) out.push(v);
    out.push(max);
    return out;
  };
  // Use step ~4.5m and exact rect pins (all rect bounds are legacy pins; also insert any legacy pins inside for Mordor shared edge linearity — shared edges are straight x=x1 or z=const so interior pins on boundary line only matter at shared grid vertices which are at exact boundary pins and segment interpolation on straight axis-aligned segment is linear between common endpoints!)
  // Important: Mordor mesh on shared border x=600 has vertices every Mordor X/Z pin spacing; our Tirith border vertices along that line should include Mordor Z pins (and legacy Z pins) so polyline interpolation matches! We can accept legacyAxes array via T.__legacyAxes passed from world.js — fallback regular spacing if absent.
  const legacyAxesIn = Array.isArray(T?.__legacyAxes) ? T.__legacyAxes : null;
  const mAxPins = buildMordorAxes(legacyAxesIn || [-2400, 2400]);
  const pinXAll = [...(legacyAxesIn || []), ...mAxPins.X];
  const pinZAll = [...(legacyAxesIn || []), ...mAxPins.Z];
  const mergeAxisWithPins = (min, max, step, pinArr) => {
    const s = new Set();
    const n = Math.ceil((max - min) / step);
    for (let i = 1; i < n; i++) s.add(+(min + ((max - min) * i) / n).toFixed(4));
    if (pinArr) for (const v of pinArr) if (v > min + 1e-4 && v < max - 1e-4) s.add(v);
    const arr = [min, ...Array.from(s).sort((a, b) => a - b), max];
    return arr;
  };
  const TX = mergeAxisWithPins(R.x0, R.x1, 4.6, pinXAll);
  const TZ = mergeAxisWithPins(R.z0, R.z1, 4.6, pinZAll);
  // Ensure shared pins with Mordor boundary segment: Mordor Z pins inside [z0,z1] are subset of legacyAxes so including all legacyAxes guarantees exact vertex coincidences on shared borders!
  const ntx = TX.length, ntz = TZ.length;
  const tHeights = new Float32Array(ntx * ntz);
  for (let iz = 0; iz < ntz; iz++) for (let ix = 0; ix < ntx; ix++) tHeights[iz * ntx + ix] = minasTirithFinalHeight(TX[ix], TZ[iz]);
  // Exact polyline seam parity: boundary vertices sample the neighbour's own piecewise-linear boundary function
  // (all neighbour pins along each edge are already included in TX/TZ, so chords match to float32 precision).
  {
    const mS = typeof T?.__mordorSampler === 'function' ? T.__mordorSampler : null;
    const lS = typeof T?.__legacySampler === 'function' ? T.__legacySampler : null;
    for (let ix = 0; ix < ntx; ix++) {
      const x = TX[ix];
      const useMordorTB = mS && x >= 60; // MORDOR_RECT.x0 = 60; both z borders lie inside Mordor z span for x>=60
      const fn = useMordorTB ? mS : (lS || mS);
      if (fn) {
        tHeights[ix] = fn(x, R.z0);
        tHeights[(ntz - 1) * ntx + ix] = fn(x, R.z1);
      }
    }
    for (let iz = 0; iz < ntz; iz++) {
      const z = TZ[iz];
      if (lS) tHeights[iz * ntx] = lS(R.x0, z);
      if (mS) tHeights[iz * ntx + (ntx - 1)] = mS(R.x1, z);
    }
  }
  const sampler = (() => {
    const raw = createGridTriangleSampler(TX, TZ, tHeights);
    return (x, z) => {
      const y = raw(x, z);
      return Number.isFinite(y) ? y : minasTirithFinalHeight(x, z);
    };
  })();

  // Vertex colours & normals
  const tPos = new Float32Array(ntx * ntz * 3), tNor = new Float32Array(ntx * ntz * 3), tCol = new Float32Array(ntx * ntz * 3);
  const cGrass = new THREE.Color(0x7ca658), cMeadow = new THREE.Color(0xb4bc72), cCrop = new THREE.Color(0xd0b460);
  const cAshStone = new THREE.Color(0xd0cec6), cPaleCourt = new THREE.Color(0xe2ded4), cRock = new THREE.Color(0xa2adba);
  const cPurpleRock = new THREE.Color(0x6b667b), cScree = new THREE.Color(0x9ba4ae), cSnow = new THREE.Color(0xf3f7f7);
  const cBed = new THREE.Color(0x2e454e), cRoadDust = new THREE.Color(0xb4a67c), cShore = new THREE.Color(0x9b9678);
  const colTmp = new THREE.Color();
  for (let iz = 0; iz < ntz; iz++) {
    for (let ix = 0; ix < ntx; ix++) {
      const k = iz * ntx + ix, x = TX[ix], z = TZ[iz], y = tHeights[k];
      tPos[k * 3] = x; tPos[k * 3 + 1] = y; tPos[k * 3 + 2] = z;
      const hL = minasTirithFinalHeight(x - 2, z), hR = minasTirithFinalHeight(x + 2, z);
      const hD = minasTirithFinalHeight(x, z - 2), hU = minasTirithFinalHeight(x, z + 2);
      let nx = (hL - hR) / 4, ny = 1, nz = (hD - hU) / 4;
      const nl = Math.hypot(nx, ny, nz); nx /= nl; ny /= nl; nz /= nl;
      tNor[k * 3] = nx; tNor[k * 3 + 1] = ny; tNor[k * 3 + 2] = nz;
      const slope = Math.hypot(nx / ny, nz / ny);
      const rCity = Math.hypot(x - MT.cx, z - MT.cz);
      const nField = Math.sin(x * 0.09) * Math.cos(z * 0.07);
      colTmp.copy(cGrass).lerp(cMeadow, clamp(0.5 + nField * 0.35, 0, 1));
      // Patchwork farmland strips on Pelennor plain
      if (x > MT.cx + 225 && x < 465 && Math.abs(z - MT.cz) > 20) {
        const plot = (Math.floor(x / 32) + Math.floor(z / 44)) % 3;
        if (plot === 0) colTmp.lerp(cCrop, 0.55);
        else if (plot === 1) colTmp.lerp(cMeadow, 0.4);
      }
      // Hill of Guard city terraces & walls footing in pale ash stone
      if (rCity < tierRin(1) + MT.wallT[0] + 14) {
        colTmp.lerp(rCity < tierRin(1) - 2 ? cPaleCourt : cAshStone, smoothstep(tierRin(1) + MT.wallT[0] + 12, tierRin(1) - 4, rCity));
      }
      // Mindolluin / White Mountains rock & purple-shadowed glens & snow cap
      if (x < -295) {
        const mtnW = smoothstep(-295, -355, x);
        colTmp.lerp(cRock, mtnW * (y > 90 ? 0.95 : 0.65));
        if (slope > 0.75) colTmp.lerp(cPurpleRock, clamp((slope - 0.75) * 0.45, 0, 0.55) * mtnW);
        if (y > 215) colTmp.lerp(cScree, smoothstep(215, 295, y) * 0.65);
        if (y > 295) colTmp.lerp(cSnow, smoothstep(295, 342, y));
      }
      // Steep risers & road cuttings in city show dressed stone/rock colour (no grass banks inside gate cuttings)
      if (rCity < tierRin(1) + 30 && slope > 0.55) colTmp.lerp(cAshStone, 0.88);
      if (pointToRoadClearance(x, z) < 7 && slope > 0.4) colTmp.lerp(cAshStone, 0.7);
      // Roads & graded causeways sandy stone colour
      if (pointToRoadClearance(x, z) < 2.2) colTmp.lerp(cRoadDust, 0.45);
      // Anduin bed & banks
      const cxA = anduinCenterX(z), wy = anduinWaterY(z);
      if (Math.abs(x - cxA) < MT.anduinHalfW + 4 && y < wy + 0.5) colTmp.copy(cBed).lerp(cShore, smoothstep(wy - 3.5, wy + 0.5, y));
      tCol[k * 3] = colTmp.r; tCol[k * 3 + 1] = colTmp.g; tCol[k * 3 + 2] = colTmp.b;
    }
  }
  // Split into 4x4 chunk meshes for frustum culling
  const terrainGroup = new THREE.Group(); terrainGroup.name = 'Minas Tirith terrain chunks'; group.add(terrainGroup);
  let terrainTris = 0;
  for (let czc = 0; czc < 4; czc++) {
    for (let cxc = 0; cxc < 4; cxc++) {
      const ixA = Math.floor((ntx - 1) * cxc / 4), ixB = Math.floor((ntx - 1) * (cxc + 1) / 4);
      const izA = Math.floor((ntz - 1) * czc / 4), izB = Math.floor((ntz - 1) * (czc + 1) / 4);
      const w = ixB - ixA + 1, h = izB - izA + 1;
      const pos = new Float32Array(w * h * 3), nor = new Float32Array(w * h * 3), col = new Float32Array(w * h * 3), uv = new Float32Array(w * h * 2);
      for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
        const gk = (izA + j) * ntx + (ixA + i), lk = j * w + i;
        pos[lk * 3] = tPos[gk * 3]; pos[lk * 3 + 1] = tPos[gk * 3 + 1]; pos[lk * 3 + 2] = tPos[gk * 3 + 2];
        nor[lk * 3] = tNor[gk * 3]; nor[lk * 3 + 1] = tNor[gk * 3 + 1]; nor[lk * 3 + 2] = tNor[gk * 3 + 2];
        col[lk * 3] = tCol[gk * 3]; col[lk * 3 + 1] = tCol[gk * 3 + 1]; col[lk * 3 + 2] = tCol[gk * 3 + 2];
        uv[lk * 2] = TX[ixA + i] / 8; uv[lk * 2 + 1] = TZ[izA + j] / 8;
      }
      const idx = [], snowIdx = [];
      const quadY = [];
      for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) quadY.push(pos[(j * w + i) * 3 + 1]);
      for (let j = 0; j < h - 1; j++) for (let i = 0; i < w - 1; i++) {
        const a = j * w + i, b = a + 1, c = a + w, d = c + 1;
        const yAvg = (quadY[a] + quadY[b] + quadY[c] + quadY[d]) * 0.25;
        if (yAvg > 292) snowIdx.push(a, c, b, b, c, d);
        else idx.push(a, c, b, b, c, d);
      }
      const buildPart = (indices, mat, suffix) => {
        if (!indices.length) return;
        const g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
        g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
        g.setAttribute('color', new THREE.BufferAttribute(col, 3));
        g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
        g.setIndex(indices); g.computeBoundingSphere();
        const mesh = new THREE.Mesh(g, mat);
        mesh.name = `Minas Tirith terrain chunk ${czc}_${cxc}_${suffix}`;
        mesh.receiveShadow = suffix !== 'snow'; mesh.castShadow = false;
        terrainGroup.add(mesh);
        terrainTris += indices.length / 3;
      };
      buildPart(idx, M.ground, 'rock');
      buildPart(snowIdx, P.snowGround, 'snow');
    }
  }

  // ---------------- 2. Anduin water ribbon ----------------
  const waterMat = makeAnduinWaterMaterial();
  {
    const zs = 160, ws = 8;
    const pos = [], across = [], idx = [];
    const zStart = R.z0 + 10, zEnd = R.z1 - 10;
    for (let iz = 0; iz <= zs; iz++) {
      const z = lerp(zStart, zEnd, iz / zs);
      const cxA = anduinCenterX(z), wy = anduinWaterY(z);
      for (let ix = 0; ix <= ws; ix++) {
        const u = ix / ws;
        pos.push(cxA + (u - 0.5) * (MT.anduinHalfW + 2.5) * 2, wy, z);
        across.push(u);
      }
    }
    for (let iz = 0; iz < zs; iz++) for (let ix = 0; ix < ws; ix++) {
      const a = iz * (ws + 1) + ix, b = a + 1, c = a + ws + 1, d = c + 1;
      idx.push(a, c, b, b, c, d);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('aAcross', new THREE.Float32BufferAttribute(across, 1));
    g.setIndex(idx); g.computeVertexNormals();
    const waterMesh = new THREE.Mesh(g, waterMat);
    waterMesh.name = 'Anduin flowing water';
    waterMesh.layers.set(2);
    waterMesh.renderOrder = 1;
    waterMesh.frustumCulled = false;
    group.add(waterMesh);
  }

  // ---------------- 3. Roads: physics ramps + visual slabs & embankment curbs ----------------
  for (let i = 0; i < MT_ROAD_SEGMENTS.length; i++) {
    const s = MT_ROAD_SEGMENTS[i];
    physics.addRamp(s.cx, s.cz, s.w, s.len, s.y0, s.y1, s.rotY);
    const p0 = [s.p0[0], s.p0[2], s.p0[1]], p1 = [s.p1[0], s.p1[2], s.p1[1]];
    // p = [x, y, z]
    batch.put(slopedSlabGeo(p0, p1, s.w + 0.3, 0.5), s.kind === 'gateLanding' ? P.marble : P.plinthStone, null, { castShadow: false, receiveShadow: true });
    // Side retaining walls + parapets (colliders below/on side outside clear halfW); open quay & bank road skip parapets
    if (s.kind !== 'ramp' || s.tag === 'harlondDescent') continue;
    const sideOff = s.halfW + 0.32;
    const minD = Math.min(s.y0, s.y1), maxD = Math.max(s.y0, s.y1);
    for (const side of [-1, 1]) {
      const ox = s.cx + s.dz * side * sideOff, oz = s.cz - s.dx * side * sideOff;
      const bottom = minD - 2.0, top = maxD + 1.05;
      const h = top - bottom;
      putBox(batch, 0.5, h, s.len, P.trimGrey, ox, bottom + h * 0.5, oz, s.rotY, true, true);
      // Collider width 0.5 kept outside road halfW (inner face at sideOff - 0.25 = s.halfW + 0.07 -> clear!)
      physics.addBox(ox, bottom, oz, 0.5, h, s.len, s.rotY);
    }
  }

  // ---------------- 4. Seven tier terrace floors & retaining walls & merlons ----------------
  for (let k = 1; k <= 7; k++) {
    const Y = tierY(k);
    const Rin = tierRin(k), tW = MT.wallT[k - 1], topY = tierWallTop(k);
    // Physics nested circle platform for terrace floor
    physics.addPlatformCircle(MT.cx, Y, MT.cz, Rin + 0.4);
    // Visual terrace paving ring (for k<7 ring between outer face of wall k+1 and Rin; for k=7 full circle inside Rin)
    if (k < 7) {
      const innerR = tierRin(k + 1) + MT.wallT[k] - 0.15;
      const g = new THREE.RingGeometry(innerR, Rin + 0.2, 128, 1);
      g.rotateX(-Math.PI / 2);
      scalePlanarUV(g, Rin, 4.4);
      batch.put(g, P.terracePaving, compose(MT.cx, Y + 0.01, MT.cz), { castShadow: false, receiveShadow: true });
      // Concentric decorative pale marble inlay rings on terrace paving
      const ringBand = new THREE.RingGeometry(Rin - 3.4, Rin - 3.05, 128, 1);
      ringBand.rotateX(-Math.PI / 2);
      batch.put(ringBand, P.ivoryStone, compose(MT.cx, Y + 0.025, MT.cz), { castShadow: false, receiveShadow: true });
    } else {
      const g = new THREE.CircleGeometry(Rin + 0.2, 128);
      g.rotateX(-Math.PI / 2);
      scalePlanarUV(g, Rin + 0.2, 4.2);
      batch.put(g, P.courtPaving, compose(MT.cx, Y + 0.015, MT.cz), { castShadow: false, receiveShadow: true });
    }

    // Wall segments outside gate gaps
    const spans = computeWallArcSpans(k);
    const yBottom = k === 1 ? MT.plainY - 3 : tierY(k - 1) - 1.5;
    const hWall = topY - yBottom;
    const Rmid = Rin + tW * 0.5;
    for (const [a0, a1] of spans) {
      const arcL = (a1 - a0) * Rmid;
      const nSeg = Math.max(1, Math.ceil(arcL / 15));
      for (let s = 0; s < nSeg; s++) {
        const sa = a0 + ((a1 - a0) * s) / nSeg, sb = a0 + ((a1 - a0) * (s + 1)) / nSeg;
        const x0 = MT.cx + Math.cos(sa) * Rmid, z0 = MT.cz + Math.sin(sa) * Rmid;
        const x1 = MT.cx + Math.cos(sb) * Rmid, z1 = MT.cz + Math.sin(sb) * Rmid;
        const mx = (x0 + x1) * 0.5, mz = (z0 + z1) * 0.5;
        const chord = Math.hypot(x1 - x0, z1 - z0);
        const rotY = Math.atan2(x1 - x0, z1 - z0);
        // Main wall body
        putBox(batch, tW, hWall, chord + 0.16, P.whiteStone, mx, yBottom + hWall * 0.5, mz, rotY);
        physics.addBox(mx, yBottom, mz, tW, hWall, chord + 0.22, rotY);
        // Outer string course band & coping cornice & dark plinth band for crisp colour-pencil rhythm
        const outNx = Math.cos((sa + sb) * 0.5), outNz = Math.sin((sa + sb) * 0.5);
        const corniceOff = tW * 0.5 + 0.2;
        const cxCorn = mx + outNx * (tW * 0.5 - 0.1), czCorn = mz + outNz * (tW * 0.5 - 0.1);
        void corniceOff;
        putBox(batch, tW + 0.45, 0.6, Math.max(1, chord - 0.35), P.ivoryStone, cxCorn, topY - 0.32, czCorn, rotY, true, true);
        const bandY = Math.min(Y - 0.6, topY - 2.0);
        if (bandY > yBottom + 1) {
          putBox(batch, 0.35, 0.42, chord + 0.05, P.trimGrey, mx + outNx * (tW * 0.5 + 0.1), bandY, mz + outNz * (tW * 0.5 + 0.1), rotY, false, true);
        }
        // Buttress pilasters every other segment on outer face
        if (s % 2 === 0 && s > 0 && s < nSeg - 1) {
          putBox(batch, 0.85, hWall - 1.5, 1.4, P.ivoryStone, mx + outNx * (tW * 0.5 + 0.3), yBottom + (hWall - 1.5) * 0.5, mz + outNz * (tW * 0.5 + 0.3), rotY, true, true);
        }
        // Merlons along outer rim at intervals
        const midAng = (sa + sb) * 0.5;
        const nMer = Math.max(1, Math.round(chord / 3.2));
        for (let m = 0; m < nMer; m++) {
          const ta = lerp(sa, sb, (m + 0.5) / nMer);
          if (ta - a0 < 2.4 / Rmid || a1 - ta < 2.4 / Rmid) continue;
          const mr = Rin + tW * 0.24;
          const px = MT.cx + Math.cos(ta) * mr, pz = MT.cz + Math.sin(ta) * mr;
          putBox(batch, tW * 0.42, 1.8, 1.55, P.ivoryStone, px, topY + 0.9, pz, rotY + angleDiff(ta, midAng), true, true);
        }
        // Inner low parapet rail on terrace side so terrace edge reads crisp
        putBox(batch, 0.3, 0.85, Math.max(1, chord - 0.6), P.ivoryStone, mx - outNx * (tW * 0.5 - 0.12), Y + 0.42, mz - outNz * (tW * 0.5 - 0.12), rotY, false, true);
      }
    }
  }


  // ---------------- Shared builders for Part 2 & Part 3 ----------------
  const gateUpdaters = [];
  const flames = [];
  const fountainJets = [];
  const shipGroups = [];
  const interactables = [];
  const homesteadBoxes = [];
  let whiteBlooming = false;
  let treeDeadGroup = null, treeBloomGroup = null, royalWhiteFlag = null, royalDarkFlag = null;
  let palantirOrb = null, palantirMat = null;

  const P_EXTRA = {
    thatch: std(0xb59a5a, { roughness: 0.95 }),
    steel: std(0xc3cbd3, { metalness: 0.58, roughness: 0.34 }),
    bronze: std(0x8e6d3a, { metalness: 0.62, roughness: 0.4 }),
    robeBrown: std(0x5b4632, { roughness: 0.9 }),
    sheepWool: std(0xe8e4d8, { roughness: 0.95 }),
    darkCloth: std(0x23262b, { roughness: 0.92 }),
    waterDeep: new THREE.MeshStandardMaterial({ color: 0x387c92, roughness: 0.18, metalness: 0.2 }),
    sailCloth: std(0xf0ece0, { roughness: 0.88, side: THREE.DoubleSide }),
  };

  const unitStrutGeo = new THREE.CylinderGeometry(1, 1, 1, 7);
  const pyramidUnitGeo = (() => {
    const g = new THREE.ConeGeometry(Math.SQRT1_2, 1, 4);
    g.rotateY(Math.PI / 4);
    g.translate(0, 0.5, 0);
    return g;
  })();

  function putStrut(batchObj, mat, p0, p1, r = 0.2, castShadow = true) {
    const a = new THREE.Vector3(p0[0], p0[1], p0[2]);
    const b = new THREE.Vector3(p1[0], p1[1], p1[2]);
    const mid = new THREE.Vector3().addVectors(a, b).multiplyScalar(0.5);
    const dir = b.clone().sub(a);
    const L = dir.length();
    if (L < 1e-4) return;
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.divideScalar(L));
    const m = new THREE.Matrix4().compose(mid, q, new THREE.Vector3(r, L, r));
    batchObj.put(unitStrutGeo, mat, m, { castShadow, receiveShadow: true });
  }

  function putPyramid(batchObj, mat, wx, yBottom, wz, w, h, d, rotY = 0) {
    batchObj.put(pyramidUnitGeo, mat, compose(wx, yBottom, wz, rotY, 0, 0, w, h, d), { castShadow: true, receiveShadow: true });
  }

  function frameAt(b, lx, lz, extra = {}) {
    const [wx, wz] = toWorld(b, lx, lz);
    return { ...b, x: wx, z: wz, ...extra };
  }

  function addLorePoi({ id, label, x, y, z, radius = 6.0, yTol = 5.5, variant = 'elven', tengwar = 'Gondor', title, sub = '', lore, triggerTerror = false, action = null }) {
    const poi = {
      id, kind: 'gondor_lore', pos: new THREE.Vector3(x, y, z), radius, yTol, label: String(label).replace(/^E\s*·\s*/, ''),
      action: action || (() => ({ tengwar, title: title || label, sub, lore, variant })),
    };
    if (triggerTerror) poi.triggerTerror = true;
    interactables.push(poi);
    return poi;
  }

  function makeFireAt(batchObj, wx, floorY, wz, scale = 1) {
    localCyl({ x: wx, z: wz, rotY: 0 }, floorY, 0, 0, 0, 0.85 * scale, 0.95 * scale, 0.45 * scale, 10, P.blackStone, { collider: false });
    const g = new THREE.Group();
    g.position.set(wx, floorY + 0.35 * scale, wz);
    const outer = new THREE.Mesh(new THREE.ConeGeometry(0.55 * scale, 1.25 * scale, 7), P.emberGlow);
    outer.position.y = 0.55 * scale; outer.layers.set(2);
    const inner = new THREE.Mesh(new THREE.ConeGeometry(0.3 * scale, 0.85 * scale, 6), P.flameCore);
    inner.position.y = 0.42 * scale; inner.layers.set(2);
    g.add(outer, inner);
    group.add(g);
    flames.push({ group: g, phase: (wx * 13.7 + wz * 7.3) % 6.28, baseScale: scale });
    return g;
  }

  function putBannerOnWall(b, floorY, lx, lyBottom, lz, w, h, mat = P.bannerDark, axis = 'z') {
    if (axis === 'x') {
      localBox(b, floorY, lx, lyBottom, lz, 0.08, h, w, mat, { collider: false });
      localBox(b, floorY, lx, lyBottom + h, lz, 0.16, 0.12, w + 0.4, P.darkTimber, { collider: false });
    } else {
      localBox(b, floorY, lx, lyBottom, lz, w, h, 0.08, mat, { collider: false });
      localBox(b, floorY, lx, lyBottom + h, lz, w + 0.4, 0.12, 0.16, P.darkTimber, { collider: false });
    }
  }

  // ---------------- 5. Seven ring gates, Fen Hollen & ship-keel tunnels ----------------
  function buildRingGate(k) {
    const th = MT.gateAngle[k - 1];
    const tW = MT.wallT[k - 1], Y = tierY(k);
    const Rc = tierRin(k) + tW * 0.5;
    const gx = MT.cx + Math.cos(th) * Rc, gz = MT.cz + Math.sin(th) * Rc;
    const wallRotY = -th;
    const b = { x: gx, z: gz, rotY: wallRotY };
    const halfW = MT.gateHalfW[k - 1];
    const clearH = k === 1 ? 9.6 : k === 7 ? 8.8 : 6.5;
    const lintelH = Math.max(1.2, MT.wallAbove[k - 1] - clearH);

    localBox(b, Y, 0, clearH, 0, tW, lintelH, halfW * 2 + 1.5, P.whiteStone, { collider: true });
    localBox(b, Y, 0, clearH + lintelH - 0.5, 0, tW + 0.5, 0.55, halfW * 2 + 2.0, P.ivoryStone, { collider: false });

    // Monumental squared stone portal dressing (film Great Gate battered jambs & heavy lintel) — non-collider, flush on faces
    for (const fs of [-1, 1]) {
      const faceX = fs * (tW * 0.5 + 0.08);
      for (const side of [-1, 1]) {
        localBox(b, Y, faceX, 0, side * (halfW + 0.42), 0.26, clearH, 0.84, P.trimGrey, { collider: false });
        localBox(b, Y, faceX, 0, side * (halfW + 0.62), 0.3, clearH + 0.2, 0.32, P.ivoryStone, { collider: false });
      }
      // Heavy lintel frieze band & gilded trim line on both faces
      localBox(b, Y, faceX, clearH + 0.2, 0, 0.3, 0.62, halfW * 2 + 1.1, P.trimGrey, { collider: false });
      localBox(b, Y, faceX + fs * 0.04, clearH + 0.86, 0, 0.24, 0.14, halfW * 2 + 0.9, P.gold, { collider: false });
    }

    // Flanking square gatehouse towers (tangential inner face at halfW + 0.5)
    const towerTopRel = MT.wallAbove[k - 1] + 10.5;
    const towerBotRel = k === 1 ? -(tierY(1) - MT.plainY) - 3 : -MT.tierRise - 2;
    for (const side of [-1, 1]) {
      const lz = side * (halfW + 3.3);
      localBox(b, Y, 0, towerBotRel, lz, tW + 2.4, towerTopRel - towerBotRel, 5.6, P.whiteStone, { collider: true });
      localBox(b, Y, 0, towerTopRel, lz, tW + 3.0, 0.7, 6.3, P.ivoryStone, { collider: false });
      const [wx, wz] = toWorld(b, 0, lz);
      putPyramid(batch, P.slateRoof, wx, Y + towerTopRel + 0.7, wz, tW + 3.1, 7.0, 6.4, wallRotY);
      // Narrow arrow-slit windows & Gondor banners on outer and inner faces
      for (const fs of [-1, 1]) {
        localBox(b, Y, fs * ((tW + 2.4) * 0.5 + 0.04), clearH + 1.5, lz, 0.1, 3.2, 0.9, P.windowDark, { collider: false });
        putBannerOnWall(b, Y, fs * ((tW + 2.4) * 0.5 + 0.1), clearH - 0.5, lz, 1.7, 4.2, (k % 2 === 0 ? P.bannerCrimson : P.bannerDark), 'x');
      }
      localBox(b, Y, 0, towerTopRel - 2.2, lz + side * 2.85, 0.9, 2.0, 0.1, P.windowDark, { collider: false });
    }

    // Sliding rolling doors
    const gObj = makeSlidingGate({
      id: k === 1 ? 'great_gate_door' : k === 7 ? 'citadel_gate_door' : `ring_${k}_gate_door`,
      x: gx, z: gz, floorY: Y, passageHalfW: halfW, doorH: clearH - 0.25, wallRotY,
      openRadius: k === 1 ? 36 : 31, speed: 0.6, label: `Gate of the ${k === 1 ? 'First' : k === 2 ? 'Second' : k === 3 ? 'Third' : k === 4 ? 'Fourth' : k === 5 ? 'Fifth' : k === 6 ? 'Sixth' : 'Seventh'} Circle`,
    });
    gateUpdaters.push(gObj.updateGate);

    // Crowned King keystone relief (canon on Seventh Gate arch keystone; also on Great Gate)
    if (k === 1 || k === 7) {
      const [kx, kz] = toWorld(b, tW * 0.5 + 0.28, 0);
      putKingKeystone(kx, Y + clearH + 0.5, kz, Math.cos(th), Math.sin(th), k === 7 ? 1.12 : 1.05);
    }
  }
  for (let k = 1; k <= 7; k++) buildRingGate(k);

  // Fen Hollen door in west rearward wall of level 6
  {
    const th = MT.fenHollenAngle;
    const tW = MT.wallT[5], Y = tierY(6), halfW = MT.fenHollenHalfW;
    const Rc = tierRin(6) + tW * 0.5;
    const gx = MT.cx + Math.cos(th) * Rc, gz = MT.cz + Math.sin(th) * Rc;
    const wallRotY = Math.atan2(-Math.sin(th), Math.cos(th));
    const b = { x: gx, z: gz, rotY: wallRotY };
    const clearH = 6.4;
    localBox(b, Y, 0, clearH, 0, tW, MT.wallAbove[5] - clearH, halfW * 2 + 1.2, P.whiteStone, { collider: true });
    for (const side of [-1, 1]) {
      localBox(b, Y, tW * 0.5 + 0.25, -0.2, side * (halfW + 0.42), 0.9, clearH + 0.4, 0.84, P.darkTrim, { collider: false });
      // Small flanking door posts outside passage halfW
      localBox(b, Y, 0, -MT.tierRise - 2, side * (halfW + 2.4), tW + 1.2, MT.wallAbove[5] + MT.tierRise + 4.5, 3.0, P.ivoryStone, { collider: true });
    }
    const gObj = makeSlidingGate({
      id: 'fen_hollen_door', x: gx, z: gz, floorY: Y, passageHalfW: halfW, doorH: clearH - 0.25,
      wallRotY, openRadius: 24, speed: 0.95, label: 'Fen Hollen · The Closed Door',
    });
    gateUpdaters.push(gObj.updateGate);
    const [kx, kz] = toWorld(b, tW * 0.5 + 0.3, 0);
    putKingKeystone(kx, Y + clearH + 0.35, kz, Math.cos(th), Math.sin(th), 0.75);
  }

  // Ship-keel rock tunnels (road passes 5 times through keel cutting levels 2..6)
  let keelTunnelZones = 0;
  {
    const rampSegs = MT_ROAD_SEGMENTS.filter(s => /^tierRamp[1-6]$/.test(s.tag));
    const inTunnel = rampSegs.map(s => {
      const deckMid = 0.5 * (s.y0 + s.y1);
      const nat = minasTirithNaturalHeight(s.cx, s.cz);
      return nat - deckMid > 5.4;
    });
    const runs = [];
    let cur = null;
    for (let i = 0; i < rampSegs.length; i++) {
      if (!inTunnel[i]) { cur = null; continue; }
      const s = rampSegs[i];
      if (!cur || Math.hypot(s.cx - cur.lastX, s.cz - cur.lastZ) > 14) {
        cur = { segs: [], lastX: s.cx, lastZ: s.cz };
        runs.push(cur);
      }
      cur.segs.push(s);
      cur.lastX = s.cx; cur.lastZ = s.cz;
    }
    keelTunnelZones = runs.length;
    for (const run of runs) {
      for (const s of run.segs) {
        const b = { x: s.cx, z: s.cz, rotY: s.rotY };
        const minD = Math.min(s.y0, s.y1), maxD = Math.max(s.y0, s.y1);
        const pierBot = minD - 2.0, pierTop = maxD + 5.4;
        for (const side of [-1, 1]) {
          localBox(b, pierBot, side * (s.halfW + 1.35), 0, 0, 1.2, pierTop - pierBot, s.len + 0.3, P.rockKeel, { collider: true });
        }
        // High vaulted stone arch blocks (soffit >= 6.6m above deck so camera never clips)
        const Rarch = s.halfW + 0.6;
        for (let j = 0; j <= 8; j++) {
          const phi = (j / 8) * Math.PI;
          const lx = Math.cos(phi) * Rarch;
          const yTopSurface = maxD + 7.3 + Math.sin(phi) * 2.3;
          localBox(b, 0, lx, yTopSurface - (maxD + 6.5), 0, 1.55, 1.45, s.len + 0.2, P.plinthStone, { collider: false, rz: (phi - Math.PI / 2) * 0.35 });
        }
        // Collider arch lintel beam at ceiling height (never reachable by capsule)
        localBox(b, maxD + 7.6, 0, 0, 0, s.halfW * 2 + 3.0, 1.4, s.len + 0.2, P.rockKeel, { collider: true, castShadow: true });
      }
      // Portal headers with crowned king keystone reliefs at both ends of tunnel
      for (const [endSeg, atStart] of [[run.segs[0], true], [run.segs[run.segs.length - 1], false]]) {
        const b = { x: endSeg.cx, z: endSeg.cz, rotY: endSeg.rotY };
        const deckY = atStart ? endSeg.y0 : endSeg.y1;
        const lzFace = (atStart ? -1 : 1) * (endSeg.len * 0.5 + 0.2);
        const header = frameAt(b, 0, lzFace);
        localBox(header, deckY, 0, 6.9, 0, endSeg.halfW * 2 + 4.2, 3.4, 0.85, P.whiteStone, { collider: true });
        const [wx, wz] = toWorld(b, 0, lzFace + (atStart ? -0.45 : 0.45));
        putKingKeystone(wx, deckY + 8.4, wz, endSeg.dx * (atStart ? -1 : 1), endSeg.dz * (atStart ? -1 : 1), 0.95);
      }
    }
  }

  // ---------------- 6. Rammas Echor outer wall & its three gates ----------------
  {
    const yBot = MT.plainY - 3.0, wallTop = MT.plainY + 10.5, wallH = wallTop - yBot;
    for (let i = 0; i < MT_RAMMAS_SEGMENTS.length; i++) {
      const s = MT_RAMMAS_SEGMENTS[i];
      putBox(batch, 3.2, wallH, s.len, P.rammasStone, s.x, yBot + wallH * 0.5, s.z, s.rotY);
      physics.addBox(s.x, yBot, s.z, 3.2, wallH, s.len, s.rotY);
      putBox(batch, 3.8, 0.55, s.len + 0.1, P.ivoryStone, s.x, wallTop + 0.275, s.z, s.rotY, true, true);
      // Merlons on outer lip
      const ox = s.x + Math.cos(s.rotY) * 1.15, oz = s.z - Math.sin(s.rotY) * 1.15;
      const nMer = Math.max(1, Math.round(s.chordLen / 3.2));
      for (let m = 0; m < nMer; m++) {
        const t = (m + 0.5) / nMer - 0.5;
        const tx = Math.sin(s.rotY) * t * s.chordLen, tz = Math.cos(s.rotY) * t * s.chordLen;
        putBox(batch, 1.1, 1.6, 1.4, P.rammasStone, ox + tx, wallTop + 1.3, oz + tz, s.rotY, true, true);
      }
      // Outer bastions spaced far from gate roads
      if (i % 13 === 5) {
        const bx = s.x + Math.cos(s.rotY) * 3.8, bz = s.z - Math.sin(s.rotY) * 3.8;
        if (RAMMAS_GATES.every(g => Math.hypot(bx - g.x, bz - g.z) > 34)) {
          batch.put(cachedCyl(2.5, 3.0, wallH + 3, 10), P.rammasStone, compose(bx, yBot + (wallH + 3) * 0.5, bz), { castShadow: true, receiveShadow: true });
          physics.addCylinder(bx, bz, 2.8, yBot, wallTop + 3);
          batch.put(cachedCone(3.2, 5.5, 10), P.slateRoofAlt, compose(bx, wallTop + 5.75, bz), { castShadow: true, receiveShadow: true });
        }
      }
    }
    for (const g of RAMMAS_GATES) {
      const b = { x: g.x, z: g.z, rotY: g.wallRotY };
      const Y = MT.plainY, halfW = g.halfW;
      const clearH = halfW > 7 ? 8.8 : 7.4;
      localBox(b, Y, 0, clearH, 0, 4.6, 4.4, halfW * 2 + 1.5, P.rammasStone, { collider: true });
      for (const side of [-1, 1]) {
        const lz = side * (halfW + 3.2);
        localBox(b, Y, 0, -3, lz, 6.6, clearH + 10.5, 5.4, P.rammasStone, { collider: true });
        localBox(b, Y, 0, clearH + 7.5, lz, 7.2, 0.6, 6.0, P.ivoryStone, { collider: false });
        const [wx, wz] = toWorld(b, 0, lz);
        putPyramid(batch, P.slateRoofAlt, wx, Y + clearH + 8.1, wz, 7.0, 6.2, 6.0, g.wallRotY);
        putBannerOnWall(b, Y, 3.4, 3.2, lz, 1.6, 4.0, P.bannerDark, 'x');
      }
      // Flat threshold platform through gate (local X = across road 30m, local Z = along wall passage width)
      physics.addPlatformRect(g.x, Y, g.z, 30, halfW * 2 + 3.6, g.wallRotY);
      batch.put(new THREE.PlaneGeometry(30, halfW * 2 + 3.6).rotateX(-Math.PI / 2), P.plinthStone, compose(g.x, Y + 0.02, g.z, g.wallRotY), { castShadow: false, receiveShadow: true });
      const gObj = makeSlidingGate({
        id: `${g.id}_door`, x: g.x, z: g.z, floorY: Y, passageHalfW: halfW, doorH: clearH - 0.25,
        wallRotY: g.wallRotY, openRadius: 36, speed: 0.65, label: g.nameEn,
      });
      gateUpdaters.push(gObj.updateGate);
    }
  }

  // ---------------- 7. Generic houses on tiers 1..6 ----------------
  let totalHouseCount = 0;
  for (let k = 1; k <= 6; k++) {
    const list = MT_SITES.housesByTier[k] || [];
    totalHouseCount += list.length;
    for (const h of list) {
      const b = { x: h.x, z: h.z, rotY: h.rotY };
      const wallMat = h.styleIdx === 0 ? P.ivoryStone : h.styleIdx === 3 ? P.plasterWarm : P.whiteStone;
      const roofMat = h.styleIdx % 2 ? P.slateRoof : P.slateRoofAlt;
      localBox(b, h.y, 0, 0, 0, h.w, h.wallH, h.d, wallMat, { collider: true });
      localBox(b, h.y, 0, 0, 0, h.w + 0.2, 0.55, h.d + 0.2, P.trimGrey, { collider: false });
      batch.put(cachedGable(h.w + 1.15, h.d + 1.2, h.roofH), roofMat, compose(h.x, h.y + h.wallH, h.z, h.rotY), { castShadow: true, receiveShadow: true });
      // Ridge cap beam
      localBox(b, h.y, 0, h.wallH + h.roofH - 0.15, 0, h.w + 1.3, 0.24, 0.32, P.darkTrim, { collider: false });
      // Corner quoins and floor string bands
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
        localBox(b, h.y, sx * (h.hw - 0.12), 0.2, sz * (h.hd - 0.12), 0.55, h.wallH - 0.2, 0.55, P.ivoryStone, { collider: false });
      }
      for (let f = 1; f < h.floors; f++) {
        const fy = (h.wallH * f) / h.floors;
        localBox(b, h.y, 0, fy, 0, h.w + 0.18, 0.24, h.d + 0.18, P.trimGrey, { collider: false });
      }
      // Front door on local +Z face
      localBox(b, h.y, 0, 0.05, h.hd + 0.05, 1.65, 2.85, 0.14, P.darkTimber, { collider: false });
      localBox(b, h.y, -0.98, 0, h.hd + 0.1, 0.32, 3.1, 0.24, P.trimGrey, { collider: false });
      localBox(b, h.y, 0.98, 0, h.hd + 0.1, 0.32, 3.1, 0.24, P.trimGrey, { collider: false });
      localBox(b, h.y, 0, 2.95, h.hd + 0.14, 2.5, 0.36, 0.34, P.ivoryStone, { collider: false });
      // Windows front, back & sides
      const cols = Math.max(1, Math.floor((h.w - 2.6) / 3.1));
      for (let f = 0; f < h.floors; f++) {
        const wy = f * (h.wallH / h.floors) + 1.35;
        for (let c = 0; c < cols; c++) {
          const lx = (c - (cols - 1) / 2) * 2.9;
          if (f === 0 && Math.abs(lx) < 1.6) continue;
          const glass = ((h.seed + f + c) % 5 === 0) ? P.windowLit : P.windowDark;
          for (const sideZ of [1, -1]) {
            localBox(b, h.y, lx, wy, sideZ * (h.hd + 0.04), 1.12, 1.45, 0.1, glass, { collider: false });
            localBox(b, h.y, lx, wy - 0.14, sideZ * (h.hd + 0.1), 1.36, 0.16, 0.22, P.trimGrey, { collider: false });
          }
        }
        for (const sx of [-1, 1]) {
          localBox(b, h.y, sx * (h.hw + 0.04), wy, 0, 0.1, 1.35, 1.05, P.windowDark, { collider: false });
        }
      }
      if (h.balcony) {
        const by = h.wallH / h.floors;
        const bw = Math.min(4.4, h.w * 0.46);
        localBox(b, h.y, 0, by, h.hd + 0.65, bw, 0.22, 1.3, P.ivoryStone, { collider: false });
        localBox(b, h.y, 0, by + 0.22, h.hd + 1.22, bw, 0.85, 0.12, P.trimGrey, { collider: false });
        for (const sx of [-1, 1]) localBox(b, h.y, sx * (bw * 0.5 - 0.06), by + 0.22, h.hd + 0.65, 0.12, 0.85, 1.2, P.trimGrey, { collider: false });
      }
      if (h.chimney) {
        localBox(b, h.y, h.hw * 0.56, h.wallH - 0.5, -h.hd * 0.25, 1.1, h.roofH + 2.3, 1.1, P.plinthStone, { collider: false });
        localBox(b, h.y, h.hw * 0.56, h.wallH + h.roofH + 1.8, -h.hd * 0.25, 1.35, 0.28, 1.35, P.trimGrey, { collider: false });
      }
      if (h.dormer) {
        localBox(b, h.y, -h.hw * 0.3, h.wallH + 0.6, h.hd * 0.42, 1.8, 1.8, 1.8, P.ivoryStone, { collider: false });
        const [dx, dz] = toWorld(b, -h.hw * 0.3, h.hd * 0.42);
        batch.put(cachedGable(2.2, 2.2, 1.1), roofMat, compose(dx, h.y + h.wallH + 2.4, dz, h.rotY), { castShadow: false, receiveShadow: true });
      }
    }
  }


  // ---------------- 8. Room shell & interior furniture helpers ----------------
  // Important: ceiling collider & roof have castShadow=false so sunlight illuminates interiors from above
  // while looking solid from inside. Central aisle |lx| < 2.4 is kept clear of all furniture colliders.
  function buildRoomShell(b, floorY, wallH, opts = {}) {
    const hw = b.hw, hd = b.hd, t = 0.8;
    const doorW = Math.min(opts.doorW ?? 4.6, hw * 1.5), doorH = Math.min(opts.doorH ?? 5.6, wallH - 1.5);
    const roofH = opts.roofH ?? 4.2;
    const wallMat = opts.wallMat || P.whiteStone, floorMat = opts.floorMat || P.marble;

    // Interior floor visual slab
    const fg = new THREE.PlaneGeometry(Math.max(1, (hw - 0.7) * 2), Math.max(1, (hd - 0.7) * 2));
    fg.rotateX(-Math.PI / 2);
    batch.put(fg, floorMat, compose(b.x, floorY + 0.035, b.z, b.rotY), { castShadow: false, receiveShadow: true });

    // Back wall & side walls
    localBox(b, floorY, 0, 0, -(hd - t * 0.5), hw * 2, wallH, t, wallMat, { collider: true });
    for (const sx of [-1, 1]) {
      localBox(b, floorY, sx * (hw - t * 0.5), 0, 0, t, wallH, Math.max(1, (hd - t) * 2), wallMat, { collider: true });
    }
    // Front wall flanking door
    const sideW = Math.max(0.5, (hw * 2 - doorW) * 0.5);
    for (const sx of [-1, 1]) {
      localBox(b, floorY, sx * (doorW * 0.5 + sideW * 0.5), 0, hd - t * 0.5, sideW, wallH, t, wallMat, { collider: true });
    }
    localBox(b, floorY, 0, doorH, hd - t * 0.5, doorW + 0.1, wallH - doorH, t, wallMat, { collider: true });

    // Invisible ceiling collider (never pokes through gable roof visual; no mesh casts shadow so sun lights interior)
    {
      const [cx0, cz0] = toWorld(b, 0, 0);
      physics.addBox(cx0, floorY + wallH, cz0, hw * 2, 0.45, hd * 2, b.rotY);
    }
    // Exterior gable roof (non-shadow-casting)
    batch.put(cachedGable(hw * 2 + 1.1, hd * 2 + 1.1, roofH), opts.roofMat || P.slateRoof, compose(b.x, floorY + wallH + 0.4, b.z, b.rotY), { castShadow: false, receiveShadow: true });
    localBox(b, floorY, 0, wallH + roofH + 0.2, 0, hw * 2 + 1.2, 0.24, 0.32, P.darkTrim, { collider: false });

    // Cornice, base plinth band & door surround (non-collider)
    localBox(b, floorY, 0, wallH - 0.35, 0, hw * 2 + 0.35, 0.4, hd * 2 + 0.35, P.trimGrey, { collider: false });
    for (const sx of [-1, 1]) {
      localBox(b, floorY, sx * (doorW * 0.5 + 0.22), 0, hd + 0.08, 0.44, doorH + 0.2, 0.22, P.trimGrey, { collider: false });
    }
    localBox(b, floorY, 0, doorH, hd + 0.1, doorW + 1.0, 0.42, 0.28, P.trimGrey, { collider: false });
    // Open timber door leaves folded flat against inside of front wall
    for (const sx of [-1, 1]) {
      localBox(b, floorY, sx * (doorW * 0.5 + 0.8), 0, hd - t - 0.08, 1.4, doorH - 0.3, 0.1, P.darkTimber, { collider: false });
    }

    // Windows on side walls (lit inside, dark outside)
    const nWin = opts.windows === false ? 0 : hd >= 7 ? 3 : hd >= 4 ? 2 : 1;
    for (const sx of [-1, 1]) {
      for (let i = 0; i < nWin; i++) {
        const lz = nWin === 1 ? 0 : lerp(-hd * 0.45, hd * 0.45, i / (nWin - 1));
        const wy = Math.min(wallH * 0.52, wallH - 3.6);
        localBox(b, floorY, sx * (hw - t - 0.04), wy, lz, 0.1, 1.85, 1.35, P.windowLit, { collider: false });
        localBox(b, floorY, sx * (hw + 0.04), wy, lz, 0.1, 1.85, 1.35, P.windowDark, { collider: false });
        localBox(b, floorY, sx * (hw - t - 0.08), wy - 0.16, lz, 0.16, 0.16, 1.55, P.trimGrey, { collider: false });
      }
      // Warm wall sconces between windows (non-collider, warm glow without PointLights)
      for (const lzS of [-hd * 0.25, hd * 0.25]) {
        if (opts.windows !== false && Math.abs(lzS) < 0.2 && nWin >= 2) continue;
        localBox(b, floorY, sx * (hw - t - 0.16), wallH * 0.38, lzS, 0.22, 0.34, 0.22, P.iron, { collider: false });
        localBox(b, floorY, sx * (hw - t - 0.22), wallH * 0.38 + 0.34, lzS, 0.24, 0.34, 0.24, P.lampGlow, { collider: false, castShadow: false });
      }
    }
    // Wooden wainscot dado along interior side & back walls (non-collider, warm interior detail)
    for (const sx of [-1, 1]) localBox(b, floorY, sx * (hw - t - 0.04), 0.04, 0, 0.08, 1.25, (hd - t) * 2, P.woodMid, { collider: false });
    localBox(b, floorY, 0, 0.04, -(hd - t - 0.04), (hw - t) * 2, 1.25, 0.08, P.woodMid, { collider: false });
    if (opts.rugMat) {
      const rg = new THREE.PlaneGeometry(2.7, Math.max(2, (hd - 0.9) * 2));
      rg.rotateX(-Math.PI / 2);
      batch.put(rg, opts.rugMat, compose(b.x, floorY + 0.065, b.z, b.rotY), { castShadow: false, receiveShadow: true });
    }
    return { hw, hd, inHW: hw - t, inHD: hd - t, doorW, doorH, wallH };
  }

  function putBed(b, floorY, lx, lz, blanket = P.bedBlue, collider = true) {
    localBox(b, floorY, lx, 0, lz, 1.85, 0.46, 2.35, P.woodMid, { collider });
    localBox(b, floorY, lx, 0, lz - 1.12, 1.9, 0.95, 0.14, P.darkTimber, { collider: false });
    localBox(b, floorY, lx, 0.46, lz, 1.75, 0.2, 2.2, P.bedWhite, { collider: false });
    localBox(b, floorY, lx, 0.66, lz + 0.35, 1.78, 0.09, 1.45, blanket, { collider: false });
    localBox(b, floorY, lx, 0.66, lz - 0.78, 1.3, 0.16, 0.45, P.bedWhite, { collider: false });
  }

  function putTable(b, floorY, lx, lz, w = 2.6, d = 1.4, collider = true, withFood = false) {
    localBox(b, floorY, lx, 0.76, lz, w, 0.12, d, P.woodMid, { collider });
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
      localBox(b, floorY, lx + sx * (w * 0.5 - 0.16), 0, lz + sz * (d * 0.5 - 0.16), 0.16, 0.76, 0.16, P.darkTimber, { collider: false });
    }
    if (withFood) {
      for (let i = -1; i <= 1; i++) {
        batch.put(cachedCyl(0.26, 0.24, 0.05, 10), P.steel, compose(...(() => { const [wx, wz] = toWorld(b, lx + i * (w * 0.3), lz); return [wx, floorY + 0.9, wz]; })()), { castShadow: false });
        localCyl(b, floorY, lx + i * (w * 0.3) + 0.35, 0.88, lz + 0.3, 0.07, 0.06, 0.22, 8, P.gold, { collider: false });
        localBox(b, floorY, lx + i * (w * 0.3) - 0.3, 0.88, lz - 0.2, 0.32, 0.18, 0.2, P.hay, { collider: false });
      }
    }
  }

  function putShieldOnSideWall(b, floorY, lx, yCenterRel, lz, inwardSign) {
    const [wx, wz] = toWorld(b, lx, lz);
    const disc = new THREE.CylinderGeometry(0.78, 0.78, 0.1, 20);
    disc.rotateZ(Math.PI / 2);
    batch.put(disc, P.shieldWhite || P.ivoryStone, compose(wx, floorY + yCenterRel, wz, b.rotY), { castShadow: false, receiveShadow: true });
    // Black tree emblem crossbars on inward face
    localBox(b, floorY, lx + inwardSign * 0.07, yCenterRel - 0.38, lz, 0.04, 0.76, 0.09, P.darkTrim, { collider: false });
    localBox(b, floorY, lx + inwardSign * 0.07, yCenterRel - 0.1, lz, 0.04, 0.08, 0.62, P.darkTrim, { collider: false });
  }

  function putBookshelf(b, floorY, lx, lz, lenZ, inwardSign, shelfH = 4.2) {
    // Invisible collision body so player cannot walk through books
    {
      const [cx, cz] = toWorld(b, lx, lz);
      physics.addBox(cx, floorY, cz, 0.95, shelfH, lenZ, b.rotY);
    }
    // Thin back panel & two side uprights
    localBox(b, floorY, lx - inwardSign * 0.28, 0, lz, 0.14, shelfH, lenZ, P.woodMid, { collider: false });
    for (const sz of [-1, 1]) localBox(b, floorY, lx, 0, lz + sz * (lenZ * 0.5 - 0.05), 0.72, shelfH, 0.1, P.darkTimber, { collider: false });
    localBox(b, floorY, lx, shelfH - 0.12, lz, 0.8, 0.14, lenZ + 0.1, P.darkTimber, { collider: false });
    const nShelves = 4;
    const bookMats = [P.bookA, P.bookB, P.bookC, P.bookD, P.clothTeal, P.clothRed, P.clothGold];
    for (let sh = 0; sh < nShelves; sh++) {
      const sy = 0.2 + sh * ((shelfH - 0.45) / nShelves);
      localBox(b, floorY, lx + inwardSign * 0.05, sy, lz, 0.74, 0.08, lenZ, P.woodMid, { collider: false });
      const nBooks = Math.floor((lenZ - 0.24) / 0.22);
      for (let j = 0; j < nBooks; j++) {
        const bz = lz - lenZ * 0.5 + 0.22 + j * ((lenZ - 0.24) / nBooks);
        const bh = 0.5 + ((j * 11 + sh * 5) % 6) * 0.055;
        const bw = 0.16 + ((j * 7) % 3) * 0.025;
        localBox(b, floorY, lx + inwardSign * 0.14, sy + 0.08, bz, 0.42, bh, bw, bookMats[(j * 3 + sh * 5) % bookMats.length], { collider: false });
        // Gilt spine bands facing into room
        localBox(b, floorY, lx + inwardSign * 0.36, sy + 0.22, bz, 0.02, 0.04, bw * 0.9, P.gold, { collider: false });
        localBox(b, floorY, lx + inwardSign * 0.36, sy + 0.08 + bh - 0.16, bz, 0.02, 0.04, bw * 0.9, P.gold, { collider: false });
      }
    }
  }

  function putKingStatueBody(b, floorY, lx, lz, sc = 1) {
    const y0 = floorY;
    // Robe skirt & torso shoulders
    localBox(b, y0, lx, 1.25 * sc, lz, 1.25 * sc, 1.9 * sc, 1.0 * sc, P.statue, { collider: false });
    localBox(b, y0, lx, 3.05 * sc, lz, 1.65 * sc, 1.15 * sc, 1.1 * sc, P.statue, { collider: false });
    // Shoulders & arms resting on sword pommel
    for (const sx of [-1, 1]) localBox(b, y0, lx + sx * 0.85 * sc, 2.55 * sc, lz + 0.2 * sc, 0.32 * sc, 1.5 * sc, 0.36 * sc, P.statue, { collider: false, rz: sx * 0.18 });
    localBox(b, y0, lx, 3.15 * sc, lz + 0.48 * sc, 0.75 * sc, 0.32 * sc, 0.3 * sc, P.ivoryStone, { collider: false });
    // Greatsword held point-down in front
    localBox(b, y0, lx, 1.25 * sc, lz + 0.62 * sc, 0.22 * sc, 2.5 * sc, 0.1 * sc, P.ivoryStone, { collider: false });
    localBox(b, y0, lx, 2.75 * sc, lz + 0.62 * sc, 0.85 * sc, 0.14 * sc, 0.16 * sc, P.trimGrey, { collider: false });
    // Head & crown band
    batch.put(cachedSphere(0.46 * sc, 10, 8), P.statue, compose(...(() => { const [wx, wz] = toWorld(b, lx, lz); return [wx, y0 + 4.62 * sc, wz]; })()), { castShadow: true });
    localCyl(b, y0, lx, 4.95 * sc, lz, 0.44 * sc, 0.48 * sc, 0.24 * sc, 8, P.ivoryStone, { collider: false });
  }

  function putLanternPost(x, floorY, z, h = 4.2, addCollision = false) {
    localCyl({ x, z, rotY: 0 }, floorY, 0, 0, 0, 0.075, 0.11, h, 8, P.iron, { collider: addCollision });
    localCyl({ x, z, rotY: 0 }, floorY, 0, 0, 0, 0.22, 0.28, 0.22, 8, P.iron, { collider: false });
    localBox({ x, z, rotY: 0 }, floorY, 0.32, h - 0.2, 0, 0.75, 0.08, 0.08, P.iron, { collider: false });
    localBox({ x, z, rotY: 0 }, floorY, 0.6, h - 0.62, 0, 0.34, 0.42, 0.34, P.lampGlow, { collider: false, castShadow: false });
    localBox({ x, z, rotY: 0 }, floorY, 0.6, h - 0.22, 0, 0.44, 0.1, 0.44, P.iron, { collider: false });
  }

  // ---------------- 9. Level 1 landmarks: Guesthouse, Market, Armory, Shrine, Bell Tower ----------------
  {
    const LM = MT_SITES.tiers;
    // Old Guesthouse (Sennas Iaur) with lawn on three sides & open to street on fourth
    {
      const s = LM.old_guesthouse;
      const b = { x: s.x, z: s.z, rotY: s.rotY, hw: s.hw, hd: s.hd };
      buildRoomShell(b, s.y, 10.8, { doorW: 5.2, doorH: 5.8, roofH: 4.6, wallMat: P.whiteStone, floorMat: P.plinthStone, rugMat: P.clothRed });
      // Upper floor gallery bands & upper guest windows along interior sides
      localBox(b, s.y, 0, 5.1, -s.hd + 0.45, s.hw * 2 - 1.6, 0.25, 0.3, P.darkTimber, { collider: false });
      // Hearth fireplace on back-left wall (collider only on hearth body away from aisle)
      localBox(b, s.y, -4.3, 0, -s.hd + 1.4, 2.9, 4.2, 1.25, P.trimGrey, { collider: true });
      localBox(b, s.y, -4.3, 0.4, -s.hd + 2.04, 1.8, 1.85, 0.12, P.windowDark, { collider: false });
      localBox(b, s.y, -4.3, 4.2, -s.hd + 1.05, 1.45, 5.8, 1.15, P.trimGrey, { collider: false });
      localBox(b, s.y, -4.3, 3.85, -s.hd + 1.65, 3.3, 0.26, 1.5, P.woodMid, { collider: false });
      {
        const [fx, fz] = toWorld(b, -4.3, -s.hd + 2.25);
        makeFireAt(batch, fx, s.y + 0.1, fz, 0.95);
      }
      // Back-bar bottle shelf on back wall right of hearth
      localBox(b, s.y, 4.6, 1.5, -s.hd + 0.95, 3.8, 2.6, 0.42, P.darkTimber, { collider: false });
      for (let bi = 0; bi < 9; bi++) localCyl(b, s.y, 3.1 + (bi % 5) * 0.72, 1.62 + Math.floor(bi / 5) * 1.1, -s.hd + 1.18, 0.09, 0.12, 0.5, 8, bi % 2 ? P.clothTeal : P.foliageB, { collider: false });
      // Bar counter & barrels on right side
      localBox(b, s.y, 7.8, 0, -0.3, 1.3, 1.15, 5.2, P.woodMid, { collider: true });
      for (let i = 0; i < 4; i++) {
        localCyl(b, s.y, s.hw - 1.5, 0, -2.7 + i * 1.7, 0.5, 0.56, 1.15, 10, P.darkTimber, { collider: false });
        localCyl(b, s.y, s.hw - 1.5, 1.15, -2.7 + i * 1.7, 0.46, 0.5, 1.05, 10, P.woodMid, { collider: false });
      }
      // Guest tables with benches along side bays (outside central aisle, inside hd)
      for (const [lx, lz] of [[-7.6, 1.9], [7.4, 3.0], [-7.8, -0.8], [3.8, 2.4]]) {
        putTable(b, s.y, lx, lz, 2.4, 1.4, true, true);
        localBox(b, s.y, lx - 1.45, 0, lz, 0.48, 0.5, 1.4, P.darkTimber, { collider: false });
        localBox(b, s.y, lx + 1.45, 0, lz, 0.48, 0.5, 1.4, P.darkTimber, { collider: false });
      }
      // Hanging lantern-rack sign outside above door (lamps & iron frame)
      const sb = frameAt(b, 0, s.hd + 1.3);
      localBox(sb, s.y, 0, 6.3, 0, 0.22, 0.22, 3.2, P.iron, { collider: false });
      for (let i = -2; i <= 2; i++) {
        localBox(sb, s.y, i * 0.62, 5.25, 1.2, 0.12, 1.1, 0.12, P.iron, { collider: false });
        localBox(sb, s.y, i * 0.62, 4.85, 1.2, 0.42, 0.42, 0.42, P.lampGlow, { collider: false, castShadow: false });
      }
      // Three-sided lawn around guesthouse (left, right, and rear) + two front lawn strips flanking street approach
      const lawnPanel = (lx, lz, w, d) => {
        const g = new THREE.PlaneGeometry(w, d); g.rotateX(-Math.PI / 2);
        const [wx, wz] = toWorld(b, lx, lz);
        batch.put(g, P.lawn, compose(wx, s.y + 0.045, wz, b.rotY), { castShadow: false, receiveShadow: true });
      };
      lawnPanel(-(s.hw + 2.2), 0, 4.0, s.d + 3.0);
      lawnPanel(s.hw + 2.2, 0, 4.0, s.d + 3.0);
      lawnPanel(0, -(s.hd + 2.0), s.w, 3.6);
      lawnPanel(-(s.hw * 0.68), s.hd + 2.4, s.hw * 0.62, 3.8);
      lawnPanel(s.hw * 0.68, s.hd + 2.4, s.hw * 0.62, 3.8);
      addLorePoi({
        id: 'poi_old_guesthouse', label: 'E · Old Guesthouse & Bergil · 老旅店与贝吉尔',
        x: s.x, y: s.y, z: s.z, radius: 7, tengwar: 'Sennas Iaur', title: 'Sennas Iaur · Old Guesthouse', sub: '灯匠街老旅店 · 皮平与贝吉尔相遇之地',
        lore: 'Pippin lodged here and met Bergil, son of Beregond, in the streets of the lampwrights. Three sides of lawn and an open fourth to the street follow Tolkien’s account.（皮平在此落脚并结识贝雷贡之子贝吉尔；三面草坪、一面开向街道的布局出自原著。） — Thain’s Book / TG Old Guesthouse (Book derivation)',
      });
    }

    // Outer Market & Lampwrights' Street
    {
      const s = MT_SITES.tiers.market_hall;
      const b = { x: s.x, z: s.z, rotY: s.rotY, hw: s.hw, hd: s.hd };
      buildRoomShell(b, s.y, 11.2, { doorW: 7.2, doorH: 6.6, roofH: 4.8, wallMat: P.whiteStone, floorMat: P.plinthStone });
      // Interior arcade columns along sides & merchant counters
      for (const sx of [-1, 1]) {
        for (const lz of [-3.5, 0, 3.5]) {
          localCyl(b, s.y, sx * (s.hw - 1.6), 0, lz, 0.42, 0.48, 6.5, 10, P.ivoryStone, { collider: true });
          localBox(b, s.y, sx * (s.hw - 1.6), 6.5, lz, 1.2, 0.4, 1.2, P.trimGrey, { collider: false });
        }
        putTable(b, s.y, sx * 5.2, -1.5, 2.2, 3.8, true, false);
        for (let j = 0; j < 10; j++) {
          const [gx, gz] = toWorld(b, sx * 5.2 + (j % 3) * 0.5 - 0.5, -3.0 + j * 0.32);
          batch.put(cachedSphere(0.18, 8, 6), j % 2 ? P.tomato : P.foliageB, compose(gx, s.y + 1.02, gz), { castShadow: false });
        }
        // Pottery amphorae
        for (let j = 0; j < 3; j++) localCyl(b, s.y, sx * (s.hw - 1.3), 0, 1.2 + j * 0.95, 0.26, 0.38, 1.0, 10, P.clothGold, { collider: false });
      }
      // Striped market canopies & stalls outside flanking the door (only on clear ground)
      const cloths = [P.clothRed, P.clothGold, P.clothTeal];
      let stallIdx = 0;
      for (const lxBase of [-10.5, -7.6, 7.6, 10.5]) {
        for (const lzOff of [s.hd + 2.6, s.hd + 5.6]) {
          const [wx, wz] = toWorld(b, lxBase, lzOff);
          if (pointToRoadClearance(wx, wz) < 3.4) continue;
          if (MT_SITES.allPlacedByTier[1].some(o => o !== undefined && Math.hypot(o.x - wx, o.z - wz) < Math.hypot(o.hw, o.hd) * 0.8 + 1.2)) {
            // Allow front strip close to market hall itself only
            const dSelf = Math.hypot(s.x - wx, s.z - wz);
            if (dSelf > Math.hypot(s.hw, s.hd) + 4) continue;
          }
          const sb = { x: wx, z: wz, rotY: s.rotY };
          localBox(sb, s.y, 0, 0, 0, 2.5, 0.85, 1.5, P.woodMid, { collider: false });
          for (const dx of [-1.15, 1.15]) for (const dz of [-0.65, 0.65]) localBox(sb, s.y, dx, 0, dz, 0.1, 2.6, 0.1, P.darkTimber, { collider: false });
          for (let stripe = 0; stripe < 5; stripe++) {
            localBox(sb, s.y, -1.0 + stripe * 0.5, 2.55, 0, 0.5, 0.12, 2.1, stripe % 2 ? P.ivoryStone : cloths[stallIdx % 3], { collider: false });
          }
          for (let f = 0; f < 8; f++) {
            const [fx, fz] = toWorld(sb, -0.8 + (f % 4) * 0.5, -0.3 + Math.floor(f / 4) * 0.6);
            batch.put(cachedSphere(0.17, 8, 6), f % 3 === 0 ? P.tomato : f % 3 === 1 ? P.foliageB : P.hay, compose(fx, s.y + 1.02, fz), { castShadow: false });
          }
          stallIdx++;
        }
      }
      // Lampwrights' Street lamp posts along outer curb of market street
      for (let i = -4; i <= 4; i++) {
        const [lx, lz] = [i * 5.5, s.hd + 8.4];
        const [wx, wz] = toWorld(b, lx, lz);
        if (pointToRoadClearance(wx, wz) > 1.2 && Math.hypot(wx - MT.cx, wz - MT.cz) < tierRin(1) - 1.4) putLanternPost(wx, s.y, wz, 4.4, false);
      }
      addLorePoi({
        id: 'poi_market_mt', label: 'E · Market & Lampwrights’ Street · 集市与灯匠街',
        x: s.x, y: s.y, z: s.z, radius: 8, tengwar: 'Rath Celerdain', title: 'Rath Celerdain & Outer Market', sub: '灯匠街之名与乐高 11377 市集致敬',
        lore: 'Lampwrights’ Street (Rath Celerdain) is named in Tolkien’s geography; the striped market stalls and lamps also pay homage to LEGO 11377’s right-hand market module.（灯匠街 Rath Celerdain 出自原著地名；条纹摊棚与灯具致敬乐高 11377 右侧市集模块。） — Book + LEGO 11377 homage (Reconstruction)',
      });
    }

    // Armory Hall + separate Small Shrine + three trebuchets on outer bastions
    {
      const s = MT_SITES.tiers.armory_hall;
      const b = { x: s.x, z: s.z, rotY: s.rotY, hw: s.hw, hd: s.hd };
      buildRoomShell(b, s.y, 9.6, { doorW: 4.8, doorH: 5.4, roofH: 3.8, wallMat: P.plinthStone, floorMat: P.plinthStone, windows: false });
      for (const sx of [-1, 1]) {
        const inward = -sx;
        for (let r = 0; r < 4; r++) {
          const lz = -2.7 + r * 1.8;
          // Spear rack along wall
          localBox(b, s.y, sx * (s.hw - 1.15), 1.6, lz, 0.3, 0.18, 1.5, P.darkTimber, { collider: false });
          for (let k = 0; k < 4; k++) {
            const zSp = lz - 0.42 + k * 0.28;
            localCyl(b, s.y, sx * (s.hw - 1.2), 0.1, zSp, 0.035, 0.035, 3.9, 6, P.woodMid, { collider: false });
            localCyl(b, s.y, sx * (s.hw - 1.2), 4.0, zSp, 0.0, 0.09, 0.42, 4, P.steel, { collider: false });
          }
          putShieldOnSideWall(b, s.y, sx * (s.hw - 1.02), 3.3, lz + 0.6, inward);
        }
        // Anvil block
        localBox(b, s.y, sx * 5.2, 0, 2.2, 1.2, 0.65, 0.8, P.darkTimber, { collider: true });
        localBox(b, s.y, sx * 5.2, 0.65, 2.2, 0.7, 0.35, 0.45, P.iron, { collider: false });
        localBox(b, s.y, sx * 5.2, 1.0, 2.2, 1.1, 0.25, 0.48, P.steel, { collider: false });
      }
      addLorePoi({
        id: 'poi_armory_mt', label: 'E · Gondor Armory & White Tree Shields · 军械库与白树盾',
        x: s.x, y: s.y, z: s.z, radius: 7, tengwar: 'Armory', title: 'Armory of the Outer Wall', sub: '白树圆盾、长枪架与铁砧（乐高 11377 致敬）',
        lore: 'Spears, steel helms and White Tree shields equip the men of Minas Tirith; LEGO 11377 places an armory with a white-tree shield inside the left wall.（长枪、钢盔与白树盾装备米那斯提利斯的守军；乐高 11377 在左墙内设有白树盾军械库。） — LEGO 11377 homage (Reconstruction)',
      });
    }
    // Three timber trebuchets on outer bastion platforms above tier 1 (LEGO 11377 homage)
    for (let i = 0; i < 3; i++) {
      const ang = -0.95 + i * 0.92;
      const r = tierRin(1) + MT.wallT[0] * 0.5;
      const px = MT.cx + Math.cos(ang) * r, pz = MT.cz + Math.sin(ang) * r;
      const topY = tierWallTop(1) + 0.6;
      const b = { x: px, z: pz, rotY: -ang };
      localBox(b, topY, 0, 0, 0, 6.2, 0.8, 6.8, P.whiteStone, { collider: false });
      // Trebuchet frame
      for (const sx of [-1, 1]) {
        const a0 = toWorld(b, sx * 1.4, -2.0), a1 = toWorld(b, sx * 1.4, 0), a2 = toWorld(b, sx * 1.4, 2.0);
        putStrut(batch, P.darkTimber, [a0[0], topY + 0.8, a0[1]], [a1[0], topY + 4.2, a1[1]], 0.22);
        putStrut(batch, P.darkTimber, [a2[0], topY + 0.8, a2[1]], [a1[0], topY + 4.2, a1[1]], 0.22);
      }
      localBox(b, topY, 0, 0.8, 0, 3.8, 0.35, 4.6, P.woodMid, { collider: false });
      const armA = toWorld(b, 0, -1.6), armB = toWorld(b, 0, 3.6);
      putStrut(batch, P.darkTimber, [armA[0], topY + 5.2, armA[1]], [armB[0], topY + 2.2, armB[1]], 0.2);
      localBox(b, topY, 0, 4.2, -1.6, 1.6, 1.4, 1.4, P.trimGrey, { collider: false });
      localCyl(b, topY, 0, 1.15, 2.9, 0.9, 0.7, 0.5, 10, P.iron, { collider: false });
    }

    // Small Shrine standalone pavilion (open, walkable)
    {
      const s = MT_SITES.tiers.small_shrine;
      const b = { x: s.x, z: s.z, rotY: s.rotY };
      const rPlat = Math.min(s.hw, s.hd) + 0.6;
      physics.addPlatformCircle(s.x, s.y + 0.06, s.z, rPlat);
      batch.put(cachedCyl(rPlat, rPlat + 0.3, 0.4, 16), P.ivoryStone, compose(s.x, s.y - 0.14, s.z), { castShadow: false, receiveShadow: true });
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2 + 0.2;
        if (Math.abs(angleDiff(a, Math.PI / 2)) < 0.45) continue; // open south entrance gap
        localCyl(b, s.y, Math.cos(a) * (rPlat - 0.8), 0.06, Math.sin(a) * (rPlat - 0.8), 0.3, 0.34, 5.4, 10, P.whiteStone, { collider: true });
      }
      localCyl(b, s.y, 0, 5.46, 0, rPlat, rPlat + 0.2, 0.45, 16, P.trimGrey, { collider: false });
      batch.put(cachedCone(rPlat, 3.4, 16), P.slateRoof, compose(s.x, s.y + 7.6, s.z), { castShadow: false, receiveShadow: true });
      batch.put(cachedCone(0.35, 1.8, 8), P.gold, compose(s.x, s.y + 10.1, s.z), { castShadow: false });
      // Small altar offset to back-left so centre & entrance stay clear
      localBox(b, s.y, -1.3, 0.06, -1.2, 1.5, 1.05, 0.9, P.marble, { collider: true });
      localCyl(b, s.y, -1.6, 1.11, -1.2, 0.08, 0.08, 0.35, 8, P.blossom, { collider: false });
      localCyl(b, s.y, -1.0, 1.11, -1.2, 0.08, 0.08, 0.35, 8, P.blossom, { collider: false });
    }

    // Two Bell Towers (tier 1 and tier 4)
    for (const key of ['bell_tower_1', 'bell_tower_4']) {
      const s = MT_SITES.tiers[key];
      const b = { x: s.x, z: s.z, rotY: s.rotY, hw: s.hw, hd: s.hd };
      const w = s.hw * 2 - 0.8, d = s.hd * 2 - 0.8;
      const baseH = 15.0, belfryH = 6.5;
      // Hollow lower shaft with doorway niche (4 walls around core, door recess on +Z)
      localBox(b, s.y, 0, 0, 0, w, baseH, d, P.whiteStone, { collider: true });
      localBox(b, s.y, 0, 0.05, d * 0.5 + 0.04, 1.8, 3.2, 0.1, P.windowDark, { collider: false });
      localBox(b, s.y, 0, baseH, 0, w + 0.9, 0.5, d + 0.9, P.trimGrey, { collider: false });
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
        localBox(b, s.y, sx * (w * 0.5 - 0.5), baseH + 0.5, sz * (d * 0.5 - 0.5), 1.0, belfryH, 1.0, P.ivoryStone, { collider: true });
      }
      // Hanging bronze bell in belfry
      localBox(b, s.y, 0, baseH + belfryH - 0.4, 0, w - 1, 0.35, 0.35, P.darkTimber, { collider: false });
      batch.put(cachedCyl(0.45, 1.15, 1.9, 14), P_EXTRA.bronze, compose(s.x, s.y + baseH + belfryH - 1.6, s.z), { castShadow: true });
      localCyl(b, s.y, 0, baseH + belfryH, 0, w * 0.62, w * 0.64, 0.55, 4, P.trimGrey, { collider: false, ry: Math.PI / 4 });
      putPyramid(batch, P.slateRoofAlt, s.x, s.y + baseH + belfryH + 0.55, s.z, w + 1.4, 11.5, d + 1.4, s.rotY);
      batch.put(cachedCone(0.3, 2.4, 8), P.gold, compose(s.x, s.y + baseH + belfryH + 12.4, s.z), { castShadow: true });
    }
  }


  // ---------------- 10. Levels 2..6 remaining interiors & courts ----------------
  {
    const LM = MT_SITES.tiers;

    // Level 2 Barracks + Watch house
    for (const [key, hwExtra] of [['barracks_2', true], ['watch_house_2', false]]) {
      const s = LM[key];
      const b = { x: s.x, z: s.z, rotY: s.rotY, hw: s.hw, hd: s.hd };
      buildRoomShell(b, s.y, 9.8, { doorW: 5.0, doorH: 5.4, roofH: 3.8, wallMat: P.whiteStone, floorMat: P.plinthStone });
      for (const sx of [-1, 1]) {
        const bx = sx * (s.hw - 1.85);
        for (const lz of [-2.0, 1.4]) {
          putBed(b, s.y, bx, lz, P.bedBlue, true);
          // Upper bunk frame (non-collider)
          localBox(b, s.y, bx, 1.85, lz, 1.85, 0.14, 2.35, P.woodMid, { collider: false });
          localBox(b, s.y, bx, 1.99, lz, 1.75, 0.18, 2.2, P.bedBlue, { collider: false });
          for (const dx of [-0.86, 0.86]) localBox(b, s.y, bx + dx, 0.46, lz + 1.1, 0.09, 1.5, 0.09, P.darkTimber, { collider: false });
        }
        // Shield & helmet wall display along back wall
        for (let k = 0; k < 3; k++) {
          const lx = sx * (3.8 + k * 2.1);
          localBox(b, s.y, lx, 2.2, -s.hd + 0.86, 1.1, 1.4, 0.1, P.bannerDark, { collider: false });
        }
        // Weapon rack & chest at back corners
        localBox(b, s.y, sx * (s.hw - 1.4), 0, -s.hd + 1.25, 1.4, 0.7, 0.75, P.darkTimber, { collider: true });
      }
      if (hwExtra) {
        // Training dummies outside only on verified road-clear pockets
        for (const lxOff of [-s.hw * 0.7, s.hw * 0.7]) {
          const [wx, wz] = toWorld(b, lxOff, s.hd + 3.0);
          const rC = Math.hypot(wx - MT.cx, wz - MT.cz);
          if (pointToRoadClearance(wx, wz) > 3.0 && rC < tierRin(2) - 2.2 && rC > tierRin(3) + MT.wallT[2] + 2.2) {
            localCyl({ x: wx, z: wz, rotY: 0 }, s.y, 0, 0, 0, 0.12, 0.14, 2.0, 8, P.darkTimber, { collider: false });
            localCyl({ x: wx, z: wz, rotY: 0 }, s.y, 0, 0.85, 0, 0.36, 0.36, 0.85, 8, P.hay, { collider: false });
            localBox({ x: wx, z: wz, rotY: 0 }, s.y, 0, 1.35, 0, 1.5, 0.12, 0.12, P.darkTimber, { collider: false });
            batch.put(cachedSphere(0.28, 8, 6), P.hay, compose(wx, s.y + 1.95, wz), { castShadow: true });
          }
        }
      }
      if (key === 'barracks_2') {
        addLorePoi({
          id: 'poi_barracks_2', label: 'E · Soldiers’ Barracks · 士兵营房',
          x: s.x, y: s.y, z: s.z, radius: 7, tengwar: 'Barracks', title: 'Soldiers’ Barracks & Drill Court', sub: '双层铺位与白树军旗（LOTRO 士兵之层意象）',
          lore: 'Guards of the City quartered near their mustering courts. The “Soldier’s Tier” name comes from Lord of the Rings Online rather than Tolkien’s own tier names.（守城士兵驻扎在集合庭附近；“士兵之层”之名出自游戏《指环王 Online》而非托尔金原文层名。） — Game adaptation noted (Reconstruction)',
        });
      }
    }

    // Level 3 Smithies (3a full interior, 3b open-front smithy porch)
    {
      const s = LM.smithy_3a;
      const b = { x: s.x, z: s.z, rotY: s.rotY, hw: s.hw, hd: s.hd };
      buildRoomShell(b, s.y, 9.6, { doorW: 5.4, doorH: 5.6, roofH: 4.0, wallMat: P.plinthStone, floorMat: P.plinthStone });
      // Forge hearth with glowing coals on back-left
      localBox(b, s.y, -7.2, 0, -s.hd + 1.35, 3.4, 1.25, 1.7, P.trimGrey, { collider: true });
      localBox(b, s.y, -7.2, 1.25, -s.hd + 1.4, 2.7, 0.12, 1.2, P.emberGlow, { collider: false, castShadow: false });
      localBox(b, s.y, -7.2, 3.8, -s.hd + 1.2, 3.6, 1.4, 2.1, P.darkTrim, { collider: false });
      localBox(b, s.y, -7.2, 5.2, -s.hd + 0.9, 1.8, 8.5, 1.6, P.trimGrey, { collider: false });
      {
        const [fx, fz] = toWorld(b, -7.2, -s.hd + 1.6);
        makeFireAt(batch, fx, s.y + 1.3, fz, 0.8);
      }
      // Anvil on oak stump, quench trough on right, tool wall
      localCyl(b, s.y, -4.6, 0, 0.8, 0.48, 0.52, 0.65, 10, P.darkTimber, { collider: true });
      localBox(b, s.y, -4.6, 0.65, 0.8, 0.55, 0.32, 0.4, P.iron, { collider: false });
      localBox(b, s.y, -4.6, 0.97, 0.8, 0.95, 0.24, 0.38, P.steel, { collider: false });
      localBox(b, s.y, 6.8, 0, 0.4, 1.35, 0.78, 2.8, P.darkTimber, { collider: true });
      localBox(b, s.y, 6.8, 0.76, 0.4, 1.12, 0.06, 2.55, P.waterBasin, { collider: false });
      for (let i = 0; i < 6; i++) {
        const lz = -2.6 + i * 1.05;
        localBox(b, s.y, s.hw - 0.88, 2.1, lz, 0.3, 0.08, 0.08, P.iron, { collider: false });
        localBox(b, s.y, s.hw - 0.92, 1.75, lz, 0.12, 0.42, 0.22, P.steel, { collider: false });
      }
      addLorePoi({
        id: 'poi_smithy_3', label: 'E · Gondor Smithy · 三层铁匠铺',
        x: s.x, y: s.y, z: s.z, radius: 7, tengwar: 'Smiths', title: 'Smiths’ Row & Craft Halls', sub: '锻炉红炭、铁砧与淬火槽',
        lore: 'Smiths, masons and lampwrights worked on the lower-middle circles. After the war Dwarves of Erebor reforged the City’s gates in mithril and steel.（铁匠、石匠与灯匠在城中下层劳作；战后孤山矮人更以秘银与精钢重铸白城大门。） — Thain’s Book crafts & RotK Appendix A (Book derivation)',
      });

      const s2 = LM.smithy_3b;
      const b2 = { x: s2.x, z: s2.z, rotY: s2.rotY, hw: s2.hw, hd: s2.hd };
      buildRoomShell(b2, s2.y, 8.8, { doorW: 10.5, doorH: 5.8, roofH: 3.8, wallMat: P.plinthStone, floorMat: P.plinthStone });
      localBox(b2, s2.y, -6.8, 0, -s2.hd + 1.35, 3.2, 1.2, 1.6, P.trimGrey, { collider: true });
      localBox(b2, s2.y, -6.8, 1.2, -s2.hd + 1.4, 2.4, 0.12, 1.1, P.emberGlow, { collider: false, castShadow: false });
      localCyl(b2, s2.y, -4.4, 0, 0.5, 0.46, 0.5, 0.65, 10, P.darkTimber, { collider: true });
      localBox(b2, s2.y, -4.4, 0.65, 0.5, 1.0, 0.5, 0.42, P.steel, { collider: false });
    }

    // Level 4 Archives & Treasuries (book-priority interior)
    {
      const s = LM.archives_4;
      const b = { x: s.x, z: s.z, rotY: s.rotY, hw: s.hw, hd: s.hd };
      buildRoomShell(b, s.y, 10.6, { doorW: 5.2, doorH: 5.8, roofH: 4.4, wallMat: P.ivoryStone, floorMat: P.marble, windows: false });
      // Back-wall bookcases facing into room (frame rotated so shelf length runs along room X)
      for (const sx of [-1, 1]) {
        const bBack = frameAt(b, sx * 7.7, -(s.hd - 1.2), { rotY: b.rotY + Math.PI / 2 });
        putBookshelf(bBack, s.y, 0, 0, 5.6, -1, 5.4);
      }
      // Side-wall bookshelves
      for (const sx of [-1, 1]) {
        for (const lz of [-1.7, 1.3]) putBookshelf(b, s.y, sx * (s.hw - 1.15), lz, 2.6, -sx, 4.4);
      }
      // Scroll pigeonhole lattice cabinets between bookcases (clear central aisle |lx| < 2.2)
      for (const sx of [-1, 1]) {
        const cabLx = sx * 3.35, cabLz = -(s.hd - 1.15);
        {
          const [ccx, ccz] = toWorld(b, cabLx, cabLz);
          physics.addBox(ccx, s.y, ccz, 1.95, 3.8, 0.9, b.rotY);
        }
        localBox(b, s.y, cabLx, 0, cabLz - 0.32, 1.9, 3.8, 0.12, P.darkTimber, { collider: false });
        for (let r = 0; r <= 4; r++) localBox(b, s.y, cabLx, r * 0.92, cabLz, 1.96, 0.08, 0.75, P.woodMid, { collider: false });
        for (let c = 0; c <= 4; c++) localBox(b, s.y, cabLx - 0.9 + c * 0.45, 0, cabLz, 0.07, 3.8, 0.75, P.woodMid, { collider: false });
        for (let r = 0; r < 4; r++) for (let c = 0; c < 4; c++) {
          const lxS = cabLx - 0.68 + c * 0.45, lyS = 0.45 + r * 0.92;
          const [ax, az] = toWorld(b, lxS, cabLz - 0.2), [bx2, bz2] = toWorld(b, lxS, cabLz + 0.36);
          putStrut(batch, P.bedWhite, [ax, s.y + lyS, az], [bx2, s.y + lyS, bz2], 0.12, false);
        }
      }
      // Reading desks with open books & candlesticks in front half
      for (const sx of [-1, 1]) {
        for (const lz of [0.2, 2.5]) {
          putTable(b, s.y, sx * 4.9, lz, 2.3, 1.45, true, false);
          localBox(b, s.y, sx * 4.9 - 0.28, 0.88, lz, 0.65, 0.03, 0.85, P.bedWhite, { collider: false, ry: 0.1 });
          localBox(b, s.y, sx * 4.9 + 0.38, 0.88, lz, 0.65, 0.03, 0.85, P.bedWhite, { collider: false, ry: -0.1 });
          localCyl(b, s.y, sx * 4.9, 0.88, lz - 0.5, 0.08, 0.1, 0.42, 8, P.gold, { collider: false });
          localCyl(b, s.y, sx * 4.9, 1.3, lz - 0.5, 0.045, 0.045, 0.2, 6, P.blossom, { collider: false });
        }
      }
      localBox(b, s.y, 0, 0.04, 0, 2.7, 0.03, (s.hd - 1.2) * 2, P.clothTeal, { collider: false });
      addLorePoi({
        id: 'poi_archives_4', label: 'E · Ancient Scrolls & Isildur’s Account · 古代卷轴与伊熙尔杜记载',
        x: s.x, y: s.y, z: s.z, radius: 7.5, tengwar: 'Archives', title: 'Treasuries and Archives of Gondor', sub: '甘道夫查考魔戒记载的藏书与卷轴长廊',
        lore: 'Here were kept books and scrolls of old lore; Gandalf searched Gondor’s archives for Isildur’s own writing on the Ring. LEGO 11377 also hides a Ring beneath the throne-hall floor and builds a Ring-research library.（古卷与典籍藏于此处，甘道夫曾为查考伊熙尔杜亲笔记载而搜寻刚铎档案；乐高 11377 也在王座厅地板下藏了魔戒彩蛋并设有研究魔戒的图书室。） — Book + LEGO 11377 homage',
      });
    }

    // Level 5 Garden Court Pavilion & Store Hall
    {
      const s = LM.garden_pavilion_5;
      const b = { x: s.x, z: s.z, rotY: s.rotY };
      physics.addPlatformRect(s.x, s.y + 0.05, s.z, s.w, s.d, s.rotY);
      const pg = new THREE.PlaneGeometry(s.w, s.d); pg.rotateX(-Math.PI / 2);
      batch.put(pg, P.marble, compose(s.x, s.y + 0.06, s.z, s.rotY), { castShadow: false, receiveShadow: true });
      const colPts = [];
      for (const sx of [-1, 1]) for (const lz of [-3.2, -1.1, 1.1, 3.2]) colPts.push([sx * (s.hw - 0.85), lz]);
      for (const sz of [-1, 1]) for (const lx of [-4.8, 4.8]) colPts.push([lx, sz * (s.hd - 0.85)]);
      for (const [lx, lz] of colPts) {
        localCyl(b, s.y, lx, 0.06, lz, 0.3, 0.36, 6.8, 10, P.ivoryStone, { collider: true });
        localBox(b, s.y, lx, 6.86, lz, 0.85, 0.3, 0.85, P.trimGrey, { collider: false });
      }
      // Open roof (non-shadow-casting so court stays sunlit)
      physics.addBox(s.x, s.y + 7.16, s.z, s.w + 0.6, 0.45, s.d + 0.6, s.rotY);
      putPyramid(batch, P.slateRoof, s.x, s.y + 7.61, s.z, s.w + 1.2, 3.8, s.d + 1.2, s.rotY);
      batch.put(cachedCone(0.3, 1.5, 8), P.gold, compose(s.x, s.y + 12.1, s.z), { castShadow: false });
      // Corner flower planters (non-collider low beds) & benches on sides
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
        localBox(b, s.y, sx * (s.hw - 2.6), 0.06, sz * (s.hd - 1.35), 2.0, 0.45, 1.1, P.soil, { collider: false });
        for (let f = 0; f < 6; f++) {
          const [fx, fz] = toWorld(b, sx * (s.hw - 2.6) - 0.75 + (f % 3) * 0.75, sz * (s.hd - 1.35) - 0.2 + Math.floor(f / 3) * 0.4);
          batch.put(cachedSphere(0.2, 6, 5), f % 2 ? P.blossom : P.clothGold, compose(fx, s.y + 0.62, fz), { castShadow: false });
        }
      }
      for (const sx of [-1, 1]) localBox(b, s.y, sx * 5.8, 0.06, 0, 0.65, 0.5, 2.6, P.marble, { collider: false });

      const st = LM.treasury_store_5;
      const bt = { x: st.x, z: st.z, rotY: st.rotY, hw: st.hw, hd: st.hd };
      buildRoomShell(bt, st.y, 9.4, { doorW: 4.8, doorH: 5.2, roofH: 3.8, wallMat: P.plinthStone, floorMat: P.plinthStone });
      for (const sx of [-1, 1]) {
        for (let i = 0; i < 4; i++) {
          localBox(bt, st.y, sx * (st.hw - 1.6), 0, -2.6 + i * 1.75, 1.5, 1.2 + (i % 2) * 0.5, 1.3, i % 2 ? P.woodMid : P.hay, { collider: true });
        }
      }
    }

    // Level 6 Houses of Healing: three wings + lawns, herb beds & trees
    {
      const s = LM.houses_of_healing;
      const Y = s.y;
      const bC = { x: s.x, z: s.z, rotY: s.rotY, hw: 6.5, hd: 5.0 };
      buildRoomShell(bC, Y, 11.4, { doorW: 4.8, doorH: 5.8, roofH: 4.5, wallMat: P.whiteStone, floorMat: P.marble });
      // Six white infirmary beds in two neat rows (aisle |lx|<3.4 clear)
      for (const sx of [-1, 1]) {
        const bx = sx * 4.35;
        for (const lz of [-2.55, -0.05, 2.45]) putBed(bC, Y, bx, lz, P.bedWhite, true);
      }
      // Resting patient figure on one bed (Faramir / Éowyn healing homage, non-collider)
      {
        const [px, pz] = toWorld(bC, -4.35, -2.55);
        batch.put(cachedSphere(0.22, 10, 8), std(0xe6c28a, { roughness: 0.8 }), compose(px, Y + 0.88, pz - 0.78), { castShadow: false });
        batch.put(cachedSphere(0.2, 8, 6), std(0xd8b56a, { roughness: 0.85 }), compose(px, Y + 0.94, pz - 0.85), { castShadow: false });
        localBox(bC, Y, -4.35, 0.76, -2.3, 1.5, 0.24, 1.6, P.bedBlue, { collider: false });
      }
      // Healer stools beside beds
      for (const sx of [-1, 1]) for (const lz of [-2.55, 2.45]) {
        localCyl(bC, Y, sx * 3.05, 0, lz + 0.8, 0.28, 0.3, 0.45, 8, P.woodMid, { collider: false });
      }

      const wingDefs = [
        { lx: -14.0, name: 'rest', wallMat: P.whiteStone },
        { lx: 14.0, name: 'remedies', wallMat: P.whiteStone },
      ];
      for (const wd of wingDefs) {
        const wb = { ...frameAt(bC, wd.lx, 0), hw: 5.5, hd: 4.6 };
        buildRoomShell(wb, Y, 9.8, { doorW: 4.2, doorH: 5.4, roofH: 4.0, wallMat: wd.wallMat, floorMat: P.marble });
        for (const sx of [-1, 1]) {
          if (wd.name === 'rest') {
            putBed(wb, Y, sx * 3.7, -2.0, P.bedWhite, true);
            putBed(wb, Y, sx * 3.7, 1.4, P.bedWhite, true);
          } else {
            // Remedy shelves with coloured jars
            localBox(wb, Y, sx * (wb.hw - 1.2), 0, 0, 0.9, 4.2, 5.8, P.darkTimber, { collider: true });
            for (let r = 0; r < 4; r++) for (let c = 0; c < 7; c++) {
              const jarMat = [P.clothTeal, P.tomato, P.foliageB, P.clothGold][(r + c) % 4];
              localCyl(wb, Y, sx * (wb.hw - 0.72), 0.3 + r * 0.95, -2.5 + c * 0.82, 0.16, 0.2, 0.42, 8, jarMat, { collider: false });
            }
          }
        }
      }

      // Garden lawns, breezeway grass strips & flowerbeds (all non-collider visuals)
      const lawnG = (lx, lz, w, d) => {
        const g = new THREE.PlaneGeometry(w, d); g.rotateX(-Math.PI / 2);
        const [wx, wz] = toWorld(bC, lx, lz);
        batch.put(g, P.lawn, compose(wx, Y + 0.04, wz, bC.rotY), { castShadow: false, receiveShadow: true });
      };
      lawnG(0, s.hd + 1.6, s.w + 1, 3.2);
      lawnG(0, -(s.hd + 1.75), s.w + 1, 3.5);
      lawnG(-7.5, 0, 1.9, s.d);
      lawnG(7.5, 0, 1.9, s.d);
      // Re-lay paving walkways to doors on top of grass so lawns read as bordered garden swards
      const pathG = (lx, lz, w, d) => {
        const g = new THREE.PlaneGeometry(w, d); g.rotateX(-Math.PI / 2);
        const [wx, wz] = toWorld(bC, lx, lz);
        batch.put(g, P.marble, compose(wx, Y + 0.06, wz, bC.rotY), { castShadow: false, receiveShadow: true });
      };
      pathG(0, s.hd + 1.8, 4.4, 4.2); pathG(-14.0, s.hd + 1.6, 4.0, 3.8); pathG(14.0, s.hd + 1.6, 4.0, 3.8);
      pathG(0, -(s.hd + 1.4), 4.2, 3.2);

      // Small fruit trees & flowerbeds between doors (avoid main door axes and check wall/road clearance)
      const addSmallTree = (wx, wz, sc = 1) => {
        batch.put(cachedCyl(0.14 * sc, 0.2 * sc, 2.2 * sc, 7), P.bark, compose(wx, Y + 1.1 * sc, wz), { castShadow: true });
        batch.put(new THREE.IcosahedronGeometry(1.55 * sc, 1), P.foliageB, compose(wx, Y + 3.0 * sc, wz), { castShadow: true });
        batch.put(new THREE.IcosahedronGeometry(1.1 * sc, 1), P.foliageC, compose(wx + 0.7 * sc, Y + 2.6 * sc, wz + 0.4 * sc), { castShadow: true });
      };
      for (const lxT of [-7.4, 7.4, -18.2, 18.2]) {
        for (const sideL of [1, -1]) {
          const lzT = sideL * (s.hd + 2.2);
          const [wx, wz] = toWorld(bC, lxT, lzT);
          const rC = Math.hypot(wx - MT.cx, wz - MT.cz);
          if (rC > tierRin(6) - 1.8 || pointToRoadClearance(wx, wz) < 2.6) continue;
          addSmallTree(wx, wz, 0.92);
          // Flower bed border non-collider
          const fb = { x: wx, z: wz, rotY: bC.rotY };
          localBox(fb, Y, 0, 0, 0, 2.6, 0.18, 1.8, P.soil, { collider: false });
        }
      }
      addLorePoi({
        id: 'poi_healing_athelas', label: 'E · Kingsfoil (Athelas) & Ioreth · 阿塞拉斯与伊奥蕾丝',
        x: s.x, y: s.y, z: s.z, radius: 8, yTol: 6, variant: 'liberation', tengwar: 'Athelas',
        title: 'The Houses of Healing · Athelas', sub: '“王者之手乃是医者之手” · 三月与五月间的痊愈',
        lore: '“The hands of the king are the hands of a healer, and so shall the rightful king be known.” Aragorn used kingsfoil (athelas) here to call Faramir, Éowyn and Merry back from the Black Shadow.（“王者之手乃是医者之手，正统的王者将由此被认出。”阿拉贡在此以阿塞拉斯草把法拉米尔、伊奥温与梅里从黑影中唤回。） — The Return of the King, V.8 (Book, quoted single sentence)',
      });
    }

    // Level 6 Errand Stables (open colonnade front, 6 horse stalls & hay) + Riders' lodge
    {
      const s = LM.errand_stables;
      const b = { x: s.x, z: s.z, rotY: s.rotY };
      const Y = s.y, hw = s.hw, hd = s.hd, wallH = 9.2;
      // Back & side walls
      localBox(b, Y, 0, 0, -(hd - 0.4), hw * 2, wallH, 0.8, P.whiteStone, { collider: true });
      for (const sx of [-1, 1]) localBox(b, Y, sx * (hw - 0.4), 0, 0, 0.8, wallH, (hd - 0.8) * 2, P.whiteStone, { collider: true });
      // Open front columns (leave wide centre opening |lx|<3.4)
      for (const lx of [-hw + 1.2, -10.2, -3.8, 3.8, 10.2, hw - 1.2]) {
        localBox(b, Y, lx, 0, hd - 0.5, 0.85, wallH, 0.85, P.ivoryStone, { collider: true });
      }
      localBox(b, Y, 0, wallH - 0.6, hd - 0.5, hw * 2, 0.6, 1.1, P.trimGrey, { collider: true });
      // Ceiling collider + roof (non-shadow-casting)
      { const [sx0, sz0] = toWorld(b, 0, 0); physics.addBox(sx0, Y + wallH, sz0, hw * 2, 0.45, hd * 2, b.rotY); }
      batch.put(cachedGable(hw * 2 + 1.2, hd * 2 + 1.2, 4.0), P.slateRoofAlt, compose(s.x, Y + wallH + 0.4, s.z, s.rotY), { castShadow: false, receiveShadow: true });

      // Timber stall dividers separating side stalls from central corridor (corridor |lx| < 5.2 clear)
      const horseCoat = [std(0x6d452a, { roughness: 0.85 }), std(0x3f2e24, { roughness: 0.85 }), std(0xbba58a, { roughness: 0.85 })];
      for (const sx of [-1, 1]) {
        for (const lzD of [-hd + 1.2, -1.6, 1.6, hd - 1.2]) {
          localBox(b, Y, sx * 9.5, 0, lzD, 8.6, 1.45, 0.18, P.darkTimber, { collider: false });
          localBox(b, Y, sx * 5.65, 0, lzD, 0.45, 1.6, 0.22, P.darkTimber, { collider: true });
        }
        // Long feed trough along corridor edge
        localBox(b, Y, sx * 5.3, 0, 0, 0.7, 0.65, 2.4, P.woodMid, { collider: true });
        // 3 horses per side inside stalls (pure visual, inside stall bays |lx|>5.9)
        for (let hIdx = 0; hIdx < 3; hIdx++) {
          const hx = sx * 9.2, hz = -2.4 + hIdx * 2.4;
          const coat = horseCoat[hIdx % 3];
          localBox(b, Y, hx, 0.95, hz, 1.05, 0.95, 2.15, coat, { collider: false });
          localBox(b, Y, hx, 1.65, hz - 1.05, 0.62, 0.95, 0.65, coat, { collider: false, rx: -0.3 });
          localBox(b, Y, hx, 2.25, hz - 1.45, 0.48, 0.5, 0.95, coat, { collider: false });
          localBox(b, Y, hx, 2.0, hz - 0.85, 0.16, 1.0, 0.45, P.darkTimber, { collider: false });
          for (const lxLeg of [-0.36, 0.36]) for (const lzLeg of [-0.78, 0.78]) {
            localBox(b, Y, hx + lxLeg, 0, hz + lzLeg, 0.2, 1.0, 0.2, coat, { collider: false });
          }
          localBox(b, Y, hx, 1.15, hz + 1.15, 0.16, 0.85, 0.16, P.darkTimber, { collider: false, rx: 0.25 });
        }
        // Hay bales & saddlery pegs along back corners
        localBox(b, Y, sx * (hw - 1.5), 0, -hd + 1.3, 1.6, 1.0, 1.1, P.hay, { collider: false });
        localBox(b, Y, sx * (hw - 1.5), 1.0, -hd + 1.3, 1.3, 0.8, 1.0, P.hay, { collider: false });
      }
      // Hay cart outside on road-clear pocket
      {
        const [cx, cz] = toWorld(b, s.hw * 0.62, s.hd + 3.4);
        if (pointToRoadClearance(cx, cz) > 3.2 && Math.hypot(cx - MT.cx, cz - MT.cz) < tierRin(6) - 2.0) {
          const cb = { x: cx, z: cz, rotY: s.rotY };
          localBox(cb, Y, 0, 0.65, 0, 1.8, 0.2, 2.8, P.woodMid, { collider: false });
          localBox(cb, Y, 0, 0.85, 0, 1.65, 0.85, 2.3, P.hay, { collider: false });
          for (const sx of [-1, 1]) {
            const wheel = new THREE.CylinderGeometry(0.65, 0.65, 0.16, 14);
            wheel.rotateZ(Math.PI / 2);
            const [wx, wz] = toWorld(cb, sx * 1.0, 0);
            batch.put(wheel, P.darkTimber, compose(wx, Y + 0.65, wz, s.rotY), { castShadow: true });
          }
        }
      }
      addLorePoi({
        id: 'poi_stables_6', label: 'E · Errand Riders’ Stables · 信使骑手马厩',
        x: s.x, y: s.y, z: s.z, radius: 8, tengwar: 'Stables', title: 'Stables of the Sixth Circle', sub: '信使骑手的马厩与草料槽 · 靠近王城门',
        lore: 'Near the way up to the Citadel stood the stables and quarters of the errand riders who bore tidings through Gondor; the mearas and Shadowfax belonged to a nobler lineage.（靠近登王城之路处设有信使骑手的马厩与住所，他们奔走传递刚铎各地的消息。） — Thain’s Book Sixth Level (Book derivation)',
      });

      const rl = LM.riders_lodge_6;
      const br = { x: rl.x, z: rl.z, rotY: rl.rotY, hw: rl.hw, hd: rl.hd };
      buildRoomShell(br, rl.y, 9.0, { doorW: 4.6, doorH: 5.0, roofH: 3.6, wallMat: P.ivoryStone, floorMat: P.plinthStone });
      for (const sx of [-1, 1]) {
        putBed(br, rl.y, sx * (rl.hw - 1.8), -1.4, P.bedBlue, true);
        localBox(br, rl.y, sx * (rl.hw - 1.5), 0, 2.4, 1.2, 1.0, 1.0, P.woodMid, { collider: true });
      }
    }
  }

  // ---------------- 11. The Hallows: curved Rath Dínen on the fifth-wall-height western shelf ----------------
  {
    const Y = MT.hallowsY;
    const thStart = Math.PI - 0.78, thEnd = Math.PI + 0.96;
    const rInShelf = 138.25, rOutShelf = 153.5;

    // Walkable arc shelf platforms (chord tiles) + single non-overlapping visual annular sector mesh
    const nShelf = 48, dShelf = (thEnd - thStart) / nShelf;
    for (let i = 0; i < nShelf; i++) {
      const am = thStart + (i + 0.5) * dShelf;
      const rMid = (rInShelf + rOutShelf) * 0.5;
      const wx = MT.cx + Math.cos(am) * rMid, wz = MT.cz + Math.sin(am) * rMid;
      const rotY = Math.atan2(Math.cos(am), Math.sin(am));
      const wT = 2 * rOutShelf * Math.tan(dShelf * 0.5) + 0.35, dT = rOutShelf - rInShelf + 0.3;
      physics.addPlatformRect(wx, Y, wz, wT, dT, rotY);
    }
    const shelfG = new THREE.RingGeometry(rInShelf, rOutShelf, 72, 1, -thEnd, thEnd - thStart);
    shelfG.rotateX(-Math.PI / 2);
    batch.put(shelfG, P.plinthStone, compose(MT.cx, Y + 0.02, MT.cz), { castShadow: false, receiveShadow: true });
    const vergeG = new THREE.RingGeometry(133.3, 138.35, 64, 1, -(Math.PI + 1.0), 2.1);
    vergeG.rotateX(-Math.PI / 2);
    scalePlanarUV(vergeG, 138, 4.0);
    batch.put(vergeG, P.plinthStone, compose(MT.cx, Y - 0.16, MT.cz), { castShadow: false, receiveShadow: true });
    const streetTh0 = Math.PI - 0.72, streetTh1 = Math.PI + 0.92;
    const streetG = new THREE.RingGeometry(139.55, 143.4, 64, 1, -streetTh1, streetTh1 - streetTh0);
    streetG.rotateX(-Math.PI / 2);
    batch.put(streetG, P.marble, compose(MT.cx, Y + 0.055, MT.cz), { castShadow: false, receiveShadow: true });

    // Silent Street funeral statues along inner plinth line (outside walk lane r 137..141)
    const rotOutward = (a) => Math.atan2(Math.cos(a), Math.sin(a));
    const rotInward = (a) => Math.atan2(-Math.cos(a), -Math.sin(a));
    for (let i = 0; i < 18; i++) {
      const am = lerp(Math.PI - 0.52, Math.PI + 0.88, i / 17);
      if (Math.abs(am - (Math.PI + 0.28)) < 0.048 || Math.abs(am - (Math.PI + 0.62)) < 0.048) continue; // clear door plazas
      const rP = 138.85;
      const b = { x: MT.cx + Math.cos(am) * rP, z: MT.cz + Math.sin(am) * rP, rotY: rotOutward(am) };
      localBox(b, Y, 0, 0, 0, 1.2, 1.25, 1.2, P.trimGrey, { collider: true });
      putKingStatueBody(b, Y - 0.45, 0, 0, 0.85);
    }

    // House of the Kings mausoleum (north arc of shelf, front door facing inward toward Silent Street)
    {
      const am = Math.PI + 0.28, rHc = 148.5;
      const b = { x: MT.cx + Math.cos(am) * rHc, z: MT.cz + Math.sin(am) * rHc, rotY: rotInward(am), hw: 8.2, hd: 5.0 };
      buildRoomShell(b, Y, 10.8, { doorW: 4.8, doorH: 6.0, roofH: 4.4, wallMat: P.plinthStone, floorMat: P.blackStone });
      for (const sx of [-1, 1]) {
        for (const lz of [-2.5, 0, 2.5]) {
          localBox(b, Y, sx * 5.6, 0, lz, 2.2, 1.15, 2.25, P.blackStone, { collider: true });
          localBox(b, Y, sx * 5.6, 1.15, lz, 2.0, 0.25, 2.1, P.marble, { collider: false });
          localBox(b, Y, sx * 5.6, 1.4, lz, 1.05, 0.38, 1.7, P.statue, { collider: false });
          localBox(b, Y, sx * 5.6, 1.4, lz - 0.72, 0.65, 0.48, 0.6, P.statue, { collider: false });
        }
      }
      addLorePoi({
        id: 'poi_house_of_kings_hallows', label: 'E · House of the Kings (Hallows) · 诸王之家陵寝',
        x: toWorld(b, 0, 1.5)[0], y: Y, z: toWorld(b, 0, 1.5)[1], radius: 7.5, tengwar: 'House of the Kings',
        title: 'House of the Kings · Hallows', sub: '静默街诸王陵寝 · 石棺与先王雕像（书籍补齐）',
        lore: 'The House of the Kings held the tombs of the Kings of Gondor on Rath Dínen, entered only for burial rites through Fen Hollen.（诸王之家坐落在静默街，安葬刚铎先王，唯有葬礼或守墓时方开启封闭之门进入。） — TG Hallows / Rath Dínen (Book completion)',
      });
    }

    // House of the Stewards mausoleum (further north along arc, pyre + wood & oil)
    {
      const am = Math.PI + 0.62, rHc = 148.5;
      const b = { x: MT.cx + Math.cos(am) * rHc, z: MT.cz + Math.sin(am) * rHc, rotY: rotInward(am), hw: 7.4, hd: 5.0 };
      buildRoomShell(b, Y, 10.0, { doorW: 4.4, doorH: 5.8, roofH: 4.0, wallMat: P.plinthStone, floorMat: P.plinthStone });
      localBox(b, Y, -3.8, 0, -1.2, 3.0, 0.85, 4.6, P.blackStone, { collider: true });
      for (let i = 0; i < 8; i++) {
        localBox(b, Y, -3.8, 0.85 + Math.floor(i / 4) * 0.34, -2.8 + (i % 4) * 1.1, 2.7, 0.3, 0.3, P.darkTimber, { collider: false });
      }
      localBox(b, Y, -3.8, 1.5, -1.2, 1.4, 0.32, 3.4, P.darkCloth, { collider: false });
      for (let r = 0; r < 4; r++) for (let c = 0; c < 4; c++) {
        localBox(b, Y, 5.2, r * 0.33, -3.5 + c * 0.68, 1.3, 0.31, 0.31, P.darkTimber, { collider: false });
      }
      for (let j = 0; j < 5; j++) {
        localCyl(b, Y, 4.5, 0, 0.6 + j * 0.68, 0.22, 0.32, 0.85, 10, std(0x7c5a2d, { roughness: 0.7 }), { collider: false });
      }
      const [spx, spz] = toWorld(b, 0, 2.0);
      addLorePoi({
        id: 'poi_stewards_house', label: 'E · House of the Stewards & Pyre · 宰相之家与火葬堆',
        x: spx, y: Y, z: spz, radius: 8, tengwar: 'House of the Stewards', title: 'House of the Stewards · Denethor’s Pyre', sub: '宰相自焚之地 · 木柴与油料（致敬乐高 11377）',
        lore: 'Here Denethor prepared Faramir’s burning and perished himself on the pyre. The stacked firewood and oil jars also nod to LEGO 11377’s wood-and-oil room.（德内梭尔在此备下焚烧法拉米尔的火堆，自己也葬身火海；堆叠的木柴与油罐同时致敬乐高 11377 的木料油料房。） — RotK V.7 + LEGO 11377 (Book + homage)',
      });
    }

    const [rpx, rpz] = polarPoint(141.3, Math.PI + 0.18);
    addLorePoi({
      id: 'poi_rath_dinen', label: 'E · Rath Dínen · Silent Street · 静默街',
      x: rpx, y: Y, z: rpz, radius: 10, tengwar: 'Rath Dínen', title: 'Rath Dínen · The Silent Street', sub: '静默街石像与两座陵寝之家（书籍补齐）',
      lore: 'Only tomb-keepers and funeral processions passed Fen Hollen into Rath Dínen, on the shoulder at the height of the fifth wall. Neither film tours this street.（唯有守墓人与送葬队伍穿过封闭之门踏入与第五道墙等高的静默街山肩；电影从未呈现这条街道。） — TG Rath Dínen / Hallows (Book completion)',
    });
  }

  // ---------------- 12. Citadel (Level 7): seven towers, Hall of Kings, Tower, Court, side halls ----------------
  const CIT = MT_SITES.citadel;
  const Y7 = tierY(7);

  // Seven perimeter towers of the Citadel enclosure (canon: seven towers around the Citadel wall)
  for (const deg of [28, 80, 132, 180, 232, 284, 332]) {
    const a = (deg * Math.PI) / 180;
    const rt = tierRin(7) + MT.wallT[6] * 0.5;
    const tx = MT.cx + Math.cos(a) * rt, tz = MT.cz + Math.sin(a) * rt;
    const baseY = tierY(6), topY = tierWallTop(7) + 6.5;
    const h = topY - baseY;
    batch.put(cachedCyl(4.8, 5.4, h, 8), P.whiteStone, compose(tx, baseY + h * 0.5, tz, -a), { castShadow: true, receiveShadow: true });
    physics.addCylinder(tx, tz, 5.2, baseY, topY);
    batch.put(cachedCyl(5.5, 5.2, 0.8, 8), P.ivoryStone, compose(tx, topY + 0.4, tz, -a), { castShadow: true, receiveShadow: true });
    batch.put(cachedCone(5.4, 10.5, 8), P.slateRoof, compose(tx, topY + 0.8 + 5.25, tz, -a), { castShadow: true, receiveShadow: true });
    batch.put(cachedCone(0.32, 2.2, 8), P.gold, compose(tx, topY + 12.1, tz), { castShadow: false });
    // Banner on outward face
    const bOut = { x: tx + Math.cos(a) * 5.0, z: tz + Math.sin(a) * 5.0, rotY: Math.atan2(Math.cos(a), Math.sin(a)) };
    putBannerOnWall(bOut, Y7, 0, 5.5, 0, 2.2, 5.2, P.bannerDark, 'z');
  }

  // Hall of the Kings / Throne Hall: bH local +Z faces East (+X world toward Court of the Fountain)
  {
    const hk = CIT.hallKings;
    const bH = { x: hk.x, z: hk.z, rotY: Math.PI / 2, hw: 19, hd: 16 };
    buildRoomShell(bH, Y7, 21.5, { doorW: 8.0, doorH: 11.0, roofH: 7.6, wallMat: P.whiteStone, floorMat: P.marble, rugMat: P.clothRed });

    // Grand portico columns flanking east entrance (outside door width 8m)
    for (const sx of [-1, 1]) {
      for (const lzOff of [hk.hd + 1.4, hk.hd + 4.6]) {
        localCyl(bH, Y7, sx * 6.4, 0, lzOff, 0.62, 0.72, 14.5, 12, P.ivoryStone, { collider: true });
        localBox(bH, Y7, sx * 6.4, 14.5, lzOff, 1.8, 0.6, 1.8, P.blackStone, { collider: false });
      }
    }
    localBox(bH, Y7, 0, 15.1, hk.hd + 3.0, 16.5, 1.4, 6.8, P.whiteStone, { collider: true, castShadow: false });
    putPyramid(batch, P.slateRoof, ...(() => { const [wx, wz] = toWorld(bH, 0, hk.hd + 3.0); return [wx, Y7 + 16.5, wz]; })(), 16.5, 4.5, 6.8, bH.rotY);

    // Seven walkable dais steps (physics platforms only; visual solid risers non-collider) on west end
    const stepRise = 0.4, tread = 0.92, nSteps = 7;
    const firstFrontLz = -8.5, backLz = -15.4;
    for (let s = 1; s <= nSteps; s++) {
      const frontLz = firstFrontLz - (s - 1) * tread;
      const centerLz = (frontLz + backLz) * 0.5, dLen = Math.abs(frontLz - backLz) + 0.05;
      physics.addPlatformRect(...(() => { const [wx, wz] = toWorld(bH, 0, centerLz); return [wx, Y7 + s * stepRise, wz]; })(), 20.0, tread + 0.04, bH.rotY);
      localBox(bH, Y7, 0, 0, centerLz, 20.0, s * stepRise, dLen, s % 2 ? P.marble : P.ivoryStone, { collider: false });
    }
    // King's white & gold throne at top of dais
    const throneLz = -12.6;
    localBox(bH, Y7 + 2.8, 0, 0, throneLz, 3.2, 0.55, 2.6, P.gold, { collider: true });
    localBox(bH, Y7 + 2.8, 0, 0.55, throneLz + 0.1, 2.5, 0.7, 2.1, P.marble, { collider: false });
    localBox(bH, Y7 + 2.8, 0, 1.25, throneLz - 0.95, 2.8, 5.4, 0.42, P.marble, { collider: false });
    localBox(bH, Y7 + 2.8, 0, 5.6, throneLz - 0.95, 3.3, 0.45, 0.55, P.gold, { collider: false });
    for (const sx of [-1, 1]) {
      localBox(bH, Y7 + 2.8, sx * 1.4, 1.0, throneLz + 0.1, 0.32, 1.0, 2.0, P.gold, { collider: false });
      batch.put(cachedCone(0.28, 1.2, 6), P.gold, compose(...(() => { const [wx, wz] = toWorld(bH, sx * 1.2, throneLz - 0.95); return [wx, Y7 + 2.8 + 6.6, wz]; })()), { castShadow: false });
    }
    // Winged crown crest above throne
    batch.put(new THREE.TorusGeometry(0.85, 0.11, 8, 20, Math.PI), P.gold, compose(...(() => { const [wx, wz] = toWorld(bH, 0, throneLz - 0.7); return [wx, Y7 + 9.4, wz]; })(), bH.rotY, 0, Math.PI), { castShadow: false });

    // Black stone chair of the Steward at the foot of the lowest step (offset left of central aisle)
    const chairLx = -2.8, chairLz = -7.85;
    localBox(bH, Y7, chairLx, 0, chairLz, 1.8, 0.4, 1.8, P.blackStone, { collider: true });
    localBox(bH, Y7, chairLx, 0.4, chairLz, 1.35, 0.85, 1.25, P.blackStone, { collider: true });
    localBox(bH, Y7, chairLx, 1.25, chairLz - 0.55, 1.35, 2.2, 0.28, P.blackStone, { collider: false });
    // Denethor seated figure on black chair (non-collider, LEGO-inspired black robes + gold ring)
    localBox(bH, Y7, chairLx, 1.25, chairLz + 0.05, 1.05, 1.1, 0.75, P_EXTRA.darkCloth, { collider: false });
    localBox(bH, Y7, chairLx, 1.0, chairLz + 0.55, 1.0, 0.32, 0.85, P_EXTRA.darkCloth, { collider: false });
    batch.put(cachedSphere(0.34, 12, 10), std(0xdcc39a, { roughness: 0.75 }), compose(...(() => { const [wx, wz] = toWorld(bH, chairLx, chairLz + 0.05); return [wx, Y7 + 2.72, wz]; })()), { castShadow: false });
    localCyl(bH, Y7, chairLx, 2.88, chairLz + 0.05, 0.34, 0.35, 0.1, 12, P.gold, { collider: false });
    localBox(bH, Y7, chairLx, 2.84, chairLz - 0.2, 0.62, 0.24, 0.24, P.steel, { collider: false });
    // Marble side table with cherry tomatoes (film Denethor & LEGO 11377 Easter egg)
    localBox(bH, Y7, -4.6, 0, -7.8, 1.2, 0.95, 1.2, P.marble, { collider: true });
    localCyl(bH, Y7, -4.6, 0.95, -7.8, 0.42, 0.32, 0.18, 12, P.gold, { collider: false });
    for (let t = 0; t < 5; t++) {
      const [txp, tzp] = toWorld(bH, -4.6 + Math.cos(t * 1.25) * 0.2, -7.8 + Math.sin(t * 1.25) * 0.2);
      batch.put(cachedSphere(0.13, 8, 6), P.tomato, compose(txp, Y7 + 1.2, tzp), { castShadow: false });
    }

    // White Tree relief & seven stars on back wall behind throne (local -Z inner wall face)
    {
      const wallLz = -14.72;
      const treeRel = { x: toWorld(bH, 0, wallLz)[0], z: toWorld(bH, 0, wallLz)[1], rotY: bH.rotY };
      const [rwx, rwz] = toWorld(bH, 0, wallLz);
      putStrut(batch, P.deadBark, [rwx, Y7 + 8.8, rwz], [rwx, Y7 + 13.4, rwz], 0.38, false);
      for (const [dxB, yB, dxT, yT] of [[0, 11.0, -3.3, 13.2], [0, 11.0, 3.3, 13.2], [0, 11.8, -2.0, 14.2], [0, 11.8, 2.0, 14.2], [0, 12.6, 0, 14.9]]) {
        const [ax, az] = toWorld(bH, dxB, wallLz), [bx2, bz2] = toWorld(bH, dxT, wallLz);
        putStrut(batch, P.deadBark, [ax, Y7 + yB, az], [bx2, Y7 + yT, bz2], 0.21, false);
        batch.put(cachedSphere(0.62, 8, 6), P.deadBark, compose(bx2, Y7 + yT + 0.22, bz2), { castShadow: false });
      }
      void treeRel;
      for (const bSign of [-1, 1]) putBannerOnWall(bH, Y7, bSign * 6.6, 8.6, -15.1, 3.2, 9.2, P.bannerCrimson, 'z');
      for (let s = -3; s <= 3; s++) {
        const [sxW, szW] = toWorld(bH, s * 1.25, wallLz);
        batch.put(new THREE.OctahedronGeometry(0.28, 0), P.gold, compose(sxW, Y7 + 15.6 + (3 - Math.abs(s)) * 0.18, szW), { castShadow: false });
      }
    }

    // Eight white columns with black bases and black-and-gold capitals (LEGO 11377 Hall of Kings)
    for (const sx of [-1, 1]) {
      for (const lz of [-10.5, -4.0, 2.5, 9.0]) {
        const lx = sx * 13.4;
        localBox(bH, Y7, lx, 0, lz, 2.3, 0.85, 2.3, P.blackStone, { collider: false });
        localCyl(bH, Y7, lx, 0.85, lz, 0.78, 0.88, 17.5, 14, P.ivoryStone, { collider: true });
        localBox(bH, Y7, lx, 18.35, lz, 2.4, 0.7, 2.4, P.blackStone, { collider: false });
        localBox(bH, Y7, lx, 18.0, lz, 2.0, 0.35, 2.0, P.gold, { collider: false });
      }
      // Three white King statues on plinths along side walls between columns
      for (const lz of [-7.2, -0.8, 5.8]) {
        const lx = sx * 16.4;
        localBox(bH, Y7, lx, 0, lz, 1.9, 1.5, 1.9, P.plinthStone, { collider: true });
        putKingStatueBody(bH, Y7 - 0.28, lx, lz, 1.0);
      }
      // Hanging shields and golden crown rings high on side walls (LEGO ceiling motif)
      for (const lz of [-7.2, -0.8, 5.8]) {
        putBannerOnWall(bH, Y7, sx * (19 - 0.86), 13.2, lz, 2.2, 3.6, lz < 0 ? P.bannerCrimson : P.bannerDark, 'x');
        const [wx, wz] = toWorld(bH, sx * (19 - 1.05), lz);
        batch.put(new THREE.TorusGeometry(0.65, 0.11, 8, 16), P.gold, compose(wx, Y7 + 17.6, wz, bH.rotY, 0, Math.PI / 2), { castShadow: false });
      }
    }

    addLorePoi({
      id: 'poi_throne_hall_mt', label: 'E · King’s Throne & Steward’s Chair · 王座与宰相黑石椅',
      x: -41.5, y: Y7, z: MT.cz, radius: 9, tengwar: 'Throne of Elessar', title: 'Hall of the Kings · Throne & Steward’s Chair', sub: '台阶高台的王座与最低一级台阶脚的黑石椅',
      lore: 'The throne of the Kings stood high upon the dais, while at its foot on the lowest step stood the black stone chair of the Steward. The marble side table with tomatoes and white-column/black-trim hall honour both the film and LEGO 11377.（国王宝座立于高台之上，最低一级台阶脚则是宰相的黑石椅；大理石小桌上的番茄与黑边白柱大厅同时致敬电影与乐高 11377。） — RotK VI.5 + LEGO 11377 Book 2',
    });
  }

  // Tower of Ecthelion with walkable spiral stair to Anor-stone high chamber
  {
    const T = CIT.tower, tx = T.x, tz = T.z, floorY = T.y;
    const rIn = T.rInner, rOut = T.rOuter, rMid = (rIn + rOut) * 0.5, tW = rOut - rIn;
    const wallTopRel = 39.0; // shaft masonry top; tall needle & finial reach exactly 200m (floorY + 62)
    const N = 24, dA = (Math.PI * 2) / N, doorHalfAng = 2.55 / rMid;
    for (let i = 0; i < N; i++) {
      const a = i * dA;
      if (Math.abs(angleDiff(a, T.doorAngle)) < doorHalfAng) continue;
      const wx = tx + Math.cos(a) * rMid, wz = tz + Math.sin(a) * rMid;
      const chord = 2 * rMid * Math.sin(dA * 0.5);
      const bSeg = { x: wx, z: wz, rotY: -a };
      localBox(bSeg, floorY, 0, 0, 0, tW, wallTopRel, chord + 0.35, P.whiteStone, { collider: true });
      // Exterior pilaster strips & narrow high lancet windows (non-collider)
      localBox(bSeg, floorY, tW * 0.5 + 0.12, 12.0, 0, 0.28, 9.5, 0.85, P.windowDark, { collider: false });
      localBox(bSeg, floorY, tW * 0.5 + 0.12, 29.0, 0, 0.28, 8.5, 0.85, P.windowDark, { collider: false });
      if (i % 2 === 0) localBox(bSeg, floorY, tW * 0.5 + 0.22, 0, 0, 0.5, wallTopRel - 0.8, 0.9, P.ivoryStone, { collider: false });
    }
    // Door lintel above south doorway
    {
      const a = T.doorAngle;
      const bD = { x: tx + Math.cos(a) * rMid, z: tz + Math.sin(a) * rMid, rotY: -a };
      localBox(bD, floorY, 0, 6.9, 0, tW, wallTopRel - 6.9, 4.8, P.whiteStone, { collider: true });
      localBox(bD, floorY, tW * 0.5 + 0.2, 6.3, 0, 0.45, 0.65, 5.0, P.trimGrey, { collider: false });
    }
    // Interior white marble floor medallion & ceiling above high chamber
    batch.put(cachedCyl(rIn, rIn, 0.1, 32), P.marble, compose(tx, floorY + 0.02, tz), { castShadow: false, receiveShadow: true });
    physics.addBox(tx, floorY + 38, tz, rIn * 2 + 0.5, 0.5, rIn * 2 + 0.5, 0);
    // Remove unintended platform anchor effect: keep platform above ceiling? It sits at 38+floorY same as ceiling, fine.

    // Central stone core pillar up to high chamber floor (supports spiral inner edge, opens into high chamber above)
    const Y_PAL = floorY + TOWER_SPIRAL.rise;
    batch.put(cachedCyl(TOWER_SPIRAL.coreR - 0.05, TOWER_SPIRAL.coreR, TOWER_SPIRAL.rise, 24), P.ivoryStone, compose(tx, floorY + TOWER_SPIRAL.rise * 0.5, tz), { castShadow: false, receiveShadow: true });
    physics.addCylinder(tx, tz, TOWER_SPIRAL.coreR, floorY, Y_PAL);

    // 64 smooth spiral ramp segments
    const nRamp = 64, aStart = TOWER_SPIRAL.aStart, deltaA = TOWER_SPIRAL.turns * Math.PI * 2;
    for (let i = 0; i < nRamp; i++) {
      const t0 = i / nRamp, t1 = (i + 1) / nRamp;
      const a0 = aStart + t0 * deltaA, a1 = aStart + t1 * deltaA;
      const x0 = tx + Math.cos(a0) * TOWER_SPIRAL.rCenter, z0 = tz + Math.sin(a0) * TOWER_SPIRAL.rCenter;
      const x1 = tx + Math.cos(a1) * TOWER_SPIRAL.rCenter, z1 = tz + Math.sin(a1) * TOWER_SPIRAL.rCenter;
      const y0 = floorY + TOWER_SPIRAL.rise * t0, y1 = floorY + TOWER_SPIRAL.rise * t1;
      const mx = (x0 + x1) * 0.5, mz = (z0 + z1) * 0.5, rotY = Math.atan2(x1 - x0, z1 - z0);
      const len = Math.hypot(x1 - x0, z1 - z0) + 0.22;
      physics.addRamp(mx, mz, TOWER_SPIRAL.halfW * 2, len, y0, y1, rotY);
      batch.put(slopedSlabGeo([x0, y0, z0], [x1, y1, z1], TOWER_SPIRAL.halfW * 2, 0.34), P.marble, null, { castShadow: false, receiveShadow: true });
    }

    // High chamber floor: inner disk (r <= 3.85) + 40 annular rect tiles skipping final-ramp stairwell wedge
    const aEnd = towerSpiralEndAngle(), TAU = Math.PI * 2;
    physics.addPlatformCircle(tx, Y_PAL, tz, 3.85);
    batch.put(cachedCyl(3.85, 3.85, 0.35, 32), P.marble, compose(tx, Y_PAL - 0.175, tz), { castShadow: false, receiveShadow: true });
    const nTiles = 40, dBin = TAU / nTiles, rTileIn = 3.6, rTileOut = rIn - 0.05;
    for (let i = 0; i < nTiles; i++) {
      const am = i * dBin + dBin * 0.5;
      const rel = ((am - aEnd) % TAU + TAU) % TAU;
      if (rel > TAU - 1.12) continue; // stairwell opening above last ~64 degrees of ascent
      const rMidT = (rTileIn + rTileOut) * 0.5;
      const wx = tx + Math.cos(am) * rMidT, wz = tz + Math.sin(am) * rMidT;
      const rotY = Math.atan2(Math.cos(am), Math.sin(am)); // local Z along radial outward
      const wT = 2 * rTileOut * Math.tan(dBin * 0.5) + 0.28, dT = rTileOut - rTileIn + 0.12;
      physics.addPlatformRect(wx, Y_PAL, wz, wT, dT, rotY);
      putBox(batch, wT, 0.34, dT, P.marble, wx, Y_PAL - 0.17, wz, rotY, false, true);
    }

    // Anor-stone palantír on carved stone plinth in high chamber
    const palX = tx - 1.4, palZ = tz - 2.2;
    localCyl({ x: palX, z: palZ, rotY: 0 }, Y_PAL, 0, 0, 0, 0.62, 0.92, 1.15, 12, P.blackStone, { collider: true });
    localCyl({ x: palX, z: palZ, rotY: 0 }, Y_PAL, 0, 1.15, 0, 0.72, 0.62, 0.22, 12, P.trimGrey, { collider: false });
    palantirMat = new THREE.MeshStandardMaterial({ color: 0x0b0e16, emissive: 0x3d0a03, emissiveIntensity: 0.45, roughness: 0.07, metalness: 0.72 });
    palantirOrb = new THREE.Mesh(new THREE.SphereGeometry(0.64, 24, 18), palantirMat);
    palantirOrb.position.set(palX, Y_PAL + 1.95, palZ);
    group.add(palantirOrb);
    const haloRing1 = new THREE.Mesh(new THREE.TorusGeometry(0.92, 0.03, 8, 32), P.emberGlow);
    haloRing1.position.copy(palantirOrb.position); haloRing1.rotation.x = 1.1; haloRing1.layers.set(2);
    const haloRing2 = new THREE.Mesh(new THREE.TorusGeometry(1.12, 0.025, 8, 32), P.flameCore);
    haloRing2.position.copy(palantirOrb.position); haloRing2.rotation.y = 0.8; haloRing2.layers.set(2);
    group.add(haloRing1, haloRing2);
    fountainJets.push({ mesh: haloRing1, kind: 'palantirRing', speed: 0.7 }, { mesh: haloRing2, kind: 'palantirRing', speed: -0.55 });
    for (let sw = 0; sw < 3; sw++) {
      const vein = new THREE.Mesh(new THREE.TorusGeometry(0.642, 0.022, 6, 32, Math.PI * (0.85 + sw * 0.2)), P.emberGlow);
      vein.position.copy(palantirOrb.position);
      vein.rotation.set(sw * 1.1 + 0.3, sw * 0.9, sw * 0.7);
      vein.layers.set(2);
      group.add(vein);
      fountainJets.push({ mesh: vein, kind: 'palantirRing', speed: 0.45 + sw * 0.2 });
    }

    addLorePoi({
      id: 'poi_anor_stone_mt', label: 'E · Gaze into the Anor-stone · 凝视刚铎真知晶球',
      x: palX, y: Y_PAL, z: palZ, radius: 7.5, yTol: 5.5, variant: 'mordor', tengwar: 'Palantír of Anor',
      title: 'The Anor-stone · Palantír of Minas Tirith', sub: '白塔高室中的刚铎真知晶球 · 德内梭尔凝视之物',
      lore: 'Denethor looked into the Anor-stone and wrestled with Sauron’s will; though his mind was not wholly broken, despair was kindled in him.（德内梭尔凝视阿诺尔晶球，与索伦的意志搏斗；他的心志虽未彻底崩溃，却被种下了绝望。） — RotK V.7 & Appendix A (Book completion: high chamber interior)',
      triggerTerror: true,
    });

    // Exterior cornice, parapet and tall white spire reaching exactly 200m (floorY + 62) at finial tip
    batch.put(cachedCyl(rOut + 0.8, rOut + 0.8, 0.85, 32), P.ivoryStone, compose(tx, floorY + wallTopRel + 0.4, tz), { castShadow: true, receiveShadow: true });
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * TAU;
      putBox(batch, 1.0, 1.6, 1.4, P.ivoryStone, tx + Math.cos(a) * (rOut + 0.2), floorY + wallTopRel + 1.5, tz + Math.sin(a) * (rOut + 0.2), -a, true, true);
    }
    // Two-stage tall needle spire (narrow waist then slender point) reaching floorY + 58.5, finial to 200m exact
    batch.put(cachedCyl(5.25, rOut + 0.1, 7.8, 32), P.towerWhite, compose(tx, floorY + wallTopRel + 3.9, tz), { castShadow: true, receiveShadow: true });
    batch.put(cachedCyl(5.55, 5.3, 0.45, 32), P.ivoryStone, compose(tx, floorY + wallTopRel + 7.8, tz), { castShadow: true, receiveShadow: true });
    batch.put(cachedCone(5.3, 11.7, 32), P.towerWhite, compose(tx, floorY + wallTopRel + 7.8 + 5.85, tz), { castShadow: true, receiveShadow: true });
    // Six slender white blade finials around spire base (LEGO 11377 white tower detail)
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * TAU + 0.2;
      putBox(batch, 0.32, 8.8, 2.5, P.ivoryStone, tx + Math.cos(a) * (rOut - 1.4), floorY + wallTopRel + 4.0, tz + Math.sin(a) * (rOut - 1.4), -a, true, true, 0, 0.22);
    }
    localCyl({ x: tx, z: tz, rotY: 0 }, floorY, 0, 57.5, 0, 0.08, 0.36, 4.5, 8, P.gold, { collider: false });

    // Steward's white banner vs King's White Tree & Seven Stars banner at top of tower (visible swap on bloom)
    const flagPoleY = floorY + 60.2;
    royalWhiteFlag = new THREE.Mesh(new THREE.PlaneGeometry(6.4, 3.9), P.bannerWhite);
    royalWhiteFlag.position.set(tx + 3.3, flagPoleY - 1.0, tz);
    royalWhiteFlag.castShadow = false; royalWhiteFlag.layers.set(2);
    royalDarkFlag = new THREE.Mesh(new THREE.PlaneGeometry(5.2, 3.2), P.bannerDark);
    royalDarkFlag.position.copy(royalWhiteFlag.position);
    royalDarkFlag.visible = false; royalDarkFlag.castShadow = false; royalDarkFlag.layers.set(2);
    group.add(royalWhiteFlag, royalDarkFlag);
  }

  // Court of the Fountain: white stone, green sward ring, fountain, White Tree (dead <-> Mindolluin sapling bloom)
  {
    const C = CIT.court, fx = C.fountainX, fz = C.fountainZ, tx = C.treeX, tz = C.treeZ;
    // Fountain pool basin & water
    physics.addCylinder(fx, fz, 5.9, Y7, Y7 + 0.82);
    batch.put(cachedCyl(5.9, 6.2, 0.85, 32), P.marble, compose(fx, Y7 + 0.425, fz), { castShadow: false, receiveShadow: true });
    const wDisc = new THREE.CircleGeometry(5.45, 32); wDisc.rotateX(-Math.PI / 2);
    batch.put(wDisc, P.waterBasin, compose(fx, Y7 + 0.72, fz), { castShadow: false, receiveShadow: false });
    const sward = new THREE.RingGeometry(6.1, 10.8, 56); sward.rotateX(-Math.PI / 2);
    batch.put(sward, P.lawn, compose(fx, Y7 + 0.04, fz), { castShadow: false, receiveShadow: true });
    // Central fountain tiers
    localCyl({ x: fx, z: fz, rotY: 0 }, Y7, 0, 0.72, 0, 0.65, 0.9, 2.6, 12, P.marble, { collider: false });
    localCyl({ x: fx, z: fz, rotY: 0 }, Y7, 0, 3.1, 0, 2.1, 1.4, 0.45, 16, P.marble, { collider: false });
    localCyl({ x: fx, z: fz, rotY: 0 }, Y7, 0, 3.55, 0, 0.4, 0.5, 1.3, 10, P.marble, { collider: false });
    localCyl({ x: fx, z: fz, rotY: 0 }, Y7, 0, 4.85, 0, 1.1, 0.8, 0.3, 14, P.marble, { collider: false });
    const mainJet = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.36, 3.4, 10), P.fountainJet);
    mainJet.position.set(fx, Y7 + 6.6, fz); mainJet.layers.set(2);
    group.add(mainJet);
    fountainJets.push({ mesh: mainJet, kind: 'jet', baseY: Y7 + 6.6 });
    const jetMat = new THREE.MeshBasicMaterial({ color: 0x9ad8ec, transparent: true, opacity: 0.78, depthWrite: false });
    for (let j = 0; j < 10; j++) {
      const a = (j / 10) * Math.PI * 2;
      const ca = Math.cos(a), sa = Math.sin(a);
      const curve = new THREE.QuadraticBezierCurve3(
        new THREE.Vector3(fx + ca * 1.05, Y7 + 4.85, fz + sa * 1.05),
        new THREE.Vector3(fx + ca * 2.9, Y7 + 5.6, fz + sa * 2.9),
        new THREE.Vector3(fx + ca * 4.5, Y7 + 0.8, fz + sa * 4.5),
      );
      const pts = curve.getPoints(7);
      for (let k = 0; k < pts.length - 1; k++) {
        putStrut(batch, jetMat, [pts[k].x, pts[k].y, pts[k].z], [pts[k + 1].x, pts[k + 1].y, pts[k + 1].z], 0.06, false);
      }
    }

    // White Tree planter with soil & stone rim
    physics.addCylinder(tx, tz, 3.2, Y7, Y7 + 0.58);
    batch.put(cachedCyl(3.2, 3.4, 0.62, 24), P.ivoryStone, compose(tx, Y7 + 0.31, tz), { castShadow: false, receiveShadow: true });
    const soilG = new THREE.CircleGeometry(2.85, 24); soilG.rotateX(-Math.PI / 2);
    batch.put(soilG, P.soil, compose(tx, Y7 + 0.63, tz), { castShadow: false, receiveShadow: true });

    // Branch helper for recursive tree crowns
    function branchRec(bObj, mat, start, dir, len, r, depth, leafFn) {
      const end = [start[0] + dir[0] * len, start[1] + dir[1] * len, start[2] + dir[2] * len];
      putStrut(bObj, mat, start, end, r, true);
      if (depth <= 0) { if (leafFn) leafFn(end); return; }
      const nSub = depth >= 2 ? 3 : 2;
      for (let k = 0; k < nSub; k++) {
        const ang = (k / nSub) * TAU_ANGLE + len * 3.1 + depth * 1.7;
        const spread = 0.62;
        const nd = [
          dir[0] * 0.65 + Math.cos(ang) * spread,
          Math.max(0.22, dir[1] * 0.85 - (depth === 1 ? 0.28 : 0.05)),
          dir[2] * 0.65 + Math.sin(ang) * spread,
        ];
        const nl = Math.hypot(nd[0], nd[1], nd[2]);
        branchRec(bObj, mat, end, [nd[0] / nl, nd[1] / nl, nd[2] / nl], len * 0.72, r * 0.62, depth - 1, leafFn);
      }
    }
    const TAU_ANGLE = Math.PI * 2;

    // Dead White Tree (initial state: Third Age 3019, March)
    treeDeadGroup = new THREE.Group(); treeDeadGroup.name = 'White Tree (withered)'; group.add(treeDeadGroup);
    const deadB = new SpatialBatcher(treeDeadGroup, 60);
    const baseP = [tx, Y7 + 0.62, tz];
    putStrut(deadB, P.deadBark, baseP, [tx + 0.1, Y7 + 5.0, tz], 0.44);
    const boughDirs = [[-0.75, 0.62, 0.35], [0.8, 0.58, 0.3], [0.2, 0.72, -0.78], [-0.3, 0.8, 0.68]];
    for (const bd of boughDirs) {
      const nl = Math.hypot(bd[0], bd[1], bd[2]);
      branchRec(deadB, P.deadBark, [tx + 0.1, Y7 + 4.7, tz], [bd[0] / nl, bd[1] / nl, bd[2] / nl], 3.4, 0.24, 2, null);
    }
    deadB.build({ name: 'White Tree dead branches' });

    // Blooming White Tree from Mindolluin sapling (blossoms like snow)
    treeBloomGroup = new THREE.Group(); treeBloomGroup.name = 'White Tree (blooming sapling)'; treeBloomGroup.visible = false; group.add(treeBloomGroup);
    const bloomB = new SpatialBatcher(treeBloomGroup, 60);
    putStrut(bloomB, P.deadBark, baseP, [tx + 0.05, Y7 + 5.6, tz], 0.42);
    const leafFn = (p) => {
      bloomB.put(new THREE.IcosahedronGeometry(0.92, 1), P.blossom, compose(p[0], p[1] + 0.28, p[2], p[0]), { castShadow: false, receiveShadow: false });
      bloomB.put(new THREE.IcosahedronGeometry(0.55, 1), P.foliageC, compose(p[0] + 0.65, p[1] - 0.25, p[2] - 0.35, p[2]), { castShadow: true, receiveShadow: true });
      bloomB.put(new THREE.IcosahedronGeometry(0.62, 0), P.blossom, compose(p[0] - 0.6, p[1] + 0.1, p[2] + 0.45, p[1]), { castShadow: false, receiveShadow: false });
    };
    for (const bd of [[-0.75, 0.68, 0.35], [0.8, 0.65, 0.3], [0.2, 0.75, -0.75], [-0.3, 0.82, 0.68], [0, 0.95, 0.1]]) {
      const nl = Math.hypot(bd[0], bd[1], bd[2]);
      branchRec(bloomB, P.deadBark, [tx + 0.05, Y7 + 5.2, tz], [bd[0] / nl, bd[1] / nl, bd[2] / nl], 3.6, 0.22, 3, leafFn);
    }
    bloomB.build({ name: 'White Tree bloom canopy' });

    addLorePoi({
      id: 'poi_white_tree_mt', label: 'E · White Tree: Withered / Bloom Sapling · 白树：枯荣与花期',
      x: tx + 2.5, y: Y7, z: tz + 7.5, radius: 7.5, yTol: 6, tengwar: 'Nimloth', title: 'The White Tree of Gondor', sub: '枯树 ⇄ 明多陆安新苗开花 · 切换宰相白旗与王旗',
      lore: '',
      action: () => {
        whiteBlooming = !whiteBlooming;
        treeDeadGroup.visible = !whiteBlooming;
        treeBloomGroup.visible = whiteBlooming;
        if (royalWhiteFlag && royalDarkFlag) {
          royalWhiteFlag.visible = !whiteBlooming;
          royalDarkFlag.visible = whiteBlooming;
        }
        if (whiteBlooming) {
          return {
            variant: 'liberation', tengwar: 'Nimloth of the Line of Telperion', title: 'The White Tree Blooms', sub: '刚铎白树开花 · 王旗重升白塔之巅',
            lore: 'On June 25 Aragorn found a sapling of Nimloth in a secret glade of Mindolluin; the old dead tree was laid in the Silent Street and the new White Tree flowered in the Court of the Fountain.（六月二十五日，阿拉贡在明多陆安一处隐秘圣谷寻得 Nimloth 的新苗；枯死的老树被礼葬于静默街，新生的白树在涌泉庭绽放如雪白花。按 E 可再次切换枯树。） — The Return of the King, VI.5 (Book completion)',
          };
        }
        return {
          variant: 'elven', tengwar: 'Nimloth (withered)', title: 'The Withered White Tree', sub: '涌泉庭枯树 · 宰相纯白旗高悬（切换回 3019 年三月原貌）',
          lore: 'In March 3019 the ancient tree stood dead in the Court of the Fountain beneath the Steward’s plain white banner. Only the return of the King brings new leaf and blossom.（3019 年三月，古树在涌泉庭枯立，白塔上飘扬着宰相的纯白旗；唯有王者归来才会带来新的枝叶与繁花。） — RotK V.1 (Book & Film observation)',
        };
      },
    });
  }

  // Merethrond (north of tower), King's House (west of tower), Guard Barracks (NE Citadel)
  {
    const m = CIT.merethrond;
    const bm = { x: m.x, z: m.z, rotY: 0, hw: m.hw, hd: m.hd };
    buildRoomShell(bm, Y7, 14.5, { doorW: 6.0, doorH: 7.6, roofH: 6.2, wallMat: P.whiteStone, floorMat: P.marble, rugMat: P.clothRed });
    for (const sx of [-1, 1]) {
      putTable(bm, Y7, sx * 7.2, 0, 3.2, 13.0, true, false);
      // Feast settings along tables
      for (let i = -5; i <= 5; i++) {
        localCyl(bm, Y7, sx * 7.2 - 0.7, 0.88, i * 1.05, 0.28, 0.25, 0.05, 10, P.steel || P_EXTRA.steel, { collider: false });
        localCyl(bm, Y7, sx * 7.2 + 0.65, 0.88, i * 1.05, 0.09, 0.07, 0.28, 8, P.gold, { collider: false });
        localBox(bm, Y7, sx * 7.2, 0.88, i * 1.05 + 0.4, 0.4, 0.22, 0.26, P.hay, { collider: false });
      }
      localBox(bm, Y7, sx * 4.9, 0, 0, 0.7, 0.52, 12.6, P.darkTimber, { collider: false });
      localBox(bm, Y7, sx * 9.5, 0, 0, 0.7, 0.52, 12.6, P.darkTimber, { collider: false });
      // High table sections on rear dais leaving centre aisle clear
      putTable(bm, Y7, sx * 6.5, -8.8, 4.6, 2.2, true, true);
      putBannerOnWall(bm, Y7, sx * (m.hw - 0.86), 8.2, -4.5, 2.6, 5.0, P.bannerCrimson, 'x');
      putBannerOnWall(bm, Y7, sx * (m.hw - 0.86), 8.2, 4.5, 2.6, 5.0, P.bannerDark, 'x');
    }
    // Vaulted rib beams overhead
    for (const lz of [-7, -3.5, 0, 3.5, 7]) localBox(bm, Y7, 0, 12.5, lz, m.w - 1.6, 0.45, 0.45, P.darkTimber, { collider: false });
    addLorePoi({
      id: 'poi_merethrond_mt', label: 'E · Merethrond · 盛宴大厅',
      x: m.x, y: Y7, z: m.z, radius: 8, tengwar: 'Merethrond', title: 'Merethrond · Great Hall of Feasts', sub: '白塔北侧盛宴厅 · 七月十八日款待伊欧墨（书籍补齐）',
      lore: 'Merethrond (mereth “feast” + rond “vaulted hall”) stood to the north of the Tower on Tolkien’s own manuscript plan, where King Elessar hosted Éomer on July 18.（据托尔金手稿王城平面图，盛宴大厅位于白塔北侧；阿拉贡加冕后于七月十八日在此设宴款待伊欧墨。） — Sauron Defeated p.67 · RotK Many Partings (Book completion)',
    });

    const kh = CIT.kingsHouse;
    const bk = { x: kh.x, z: kh.z, rotY: 0, hw: kh.hw, hd: kh.hd };
    buildRoomShell(bk, Y7, 12.0, { doorW: 5.2, doorH: 6.0, roofH: 4.8, wallMat: P.ivoryStone, floorMat: P.marble });
    const rugG = new THREE.PlaneGeometry(3.6, kh.hd * 1.55); rugG.rotateX(-Math.PI / 2);
    batch.put(rugG, P.clothRed, compose(kh.x, Y7 + 0.06, kh.z + 0.6, 0), { castShadow: false, receiveShadow: true });
    // Canopy royal bed on left side
    localBox(bk, Y7, -7.6, 0, -3.2, 3.4, 0.6, 4.4, P.darkTimber, { collider: true });
    localBox(bk, Y7, -7.6, 0.6, -3.2, 3.2, 0.3, 4.2, P.bedWhite, { collider: false });
    localBox(bk, Y7, -7.6, 0.9, -2.7, 3.25, 0.12, 3.2, P.clothRed, { collider: false });
    for (const dx of [-1.6, 1.6]) for (const dz of [-2.1, 2.1]) localBox(bk, Y7, -7.6 + dx, 0, -3.2 + dz, 0.16, 5.6, 0.16, P.gold, { collider: false });
    localBox(bk, Y7, -7.6, 5.6, -3.2, 3.6, 0.18, 4.6, P.clothTeal, { collider: false });
    // Hearth & chests & desk on right side
    localBox(bk, Y7, 7.4, 0, -kh.hd + 1.3, 2.8, 3.8, 1.3, P.trimGrey, { collider: true });
    localBox(bk, Y7, 7.4, 0.35, -kh.hd + 1.98, 1.7, 1.6, 0.1, P.windowDark, { collider: false });
    {
      const [fx, fz] = toWorld(bk, 7.4, -kh.hd + 2.1);
      makeFireAt(batch, fx, Y7 + 0.1, fz, 0.8);
    }
    localBox(bk, Y7, kh.hw - 1.5, 0, 2.2, 1.3, 1.2, 2.6, P.woodMid, { collider: true });
    putTable(bk, Y7, 7.2, 5.6, 2.4, 1.6, true, false);
    addLorePoi({
      id: 'poi_kings_house_mt', label: 'E · King’s House Lodgings · 王之屋寓所',
      x: kh.x, y: Y7, z: kh.z, radius: 8, tengwar: 'King’s House', title: 'King’s House & Royal Lodgings', sub: '白塔后方的王族与宰相寓所（书籍补齐）',
      lore: 'On Tolkien’s Citadel plan the King’s House stood behind (west of) the Tower; it held chambers for the Steward and lodging for guests of the realm.（在托尔金王城平面图上，王之屋位于白塔后方西侧，设有宰相寓所与王国宾客的房舍。） — Thain’s Book / Sauron Defeated plan (Book completion)',
    });

    const gb = CIT.guardBarracks;
    const bg = { x: gb.x, z: gb.z, rotY: 0, hw: gb.hw, hd: gb.hd };
    buildRoomShell(bg, Y7, 10.2, { doorW: 5.2, doorH: 5.6, roofH: 4.0, wallMat: P.whiteStone, floorMat: P.plinthStone });
    for (const sx of [-1, 1]) {
      for (const lz of [-3.2, 0.4, 4.0]) {
        if (lz + 1.2 < gb.hd - 0.8) putBed(bg, Y7, sx * (gb.hw - 1.95), lz, P.bedBlue, true);
      }
      for (let k = 0; k < 4; k++) putShieldOnSideWall(bg, Y7, sx * (gb.hw - 0.86), 3.4, -4.2 + k * 2.8, -sx);
      localBox(bg, Y7, sx * 5.4, 0, -gb.hd + 1.25, 2.0, 0.8, 0.9, P.iron, { collider: true });
    }
    addLorePoi({
      id: 'poi_guard_barracks_mt', label: 'E · Guards of the Citadel · 刚铎禁卫军',
      x: gb.x, y: Y7, z: gb.z, radius: 8, tengwar: 'Guards of the Citadel', title: 'Guards of the Citadel', sub: '埃兰迪尔白树七星纹章 · 王城最后的防线',
      lore: 'Clad in the ancient livery of Elendil — the White Tree and Seven Stars — three companies of the Guards of the Citadel held the last defence of the City.（禁卫军身着埃兰迪尔古制服，佩戴白树与七星纹章；佩兰诺之战中他们以三支队伍守住王城最后的防线。） — RotK V.1 (Book derivation)',
    });

    // Decorative Guards of the Citadel figures (silver winged helms, spears, White Tree shields) — not NPCs, outside walkways
    const guardSpots = [
      [MT.cx + 98, Y7, MT.cz - 7.2, -Math.PI / 2], [MT.cx + 98, Y7, MT.cz + 7.2, -Math.PI / 2],
      [CIT.court.x + 14, Y7, CIT.court.z - 7.5, -Math.PI / 2], [CIT.court.x + 14, Y7, CIT.court.z + 7.5, -Math.PI / 2],
    ];
    for (const [gx, gy, gz, gyaw] of guardSpots) {
      const bG = { x: gx, z: gz, rotY: gyaw };
      localBox(bG, gy, 0, 0, 0, 0.62, 0.85, 0.42, P.blackStone, { collider: false }); // legs/tunic base
      localBox(bG, gy, 0, 0.85, 0, 0.78, 0.85, 0.5, P.bannerDark, { collider: false }); // surcoat with tree
      batch.put(cachedSphere(0.3, 12, 10), P_EXTRA.steel, compose(...(() => { const [wx, wz] = toWorld(bG, 0, 0); return [wx, gy + 2.05, wz]; })()), { castShadow: true });
      batch.put(cachedCone(0.28, 0.62, 10), P_EXTRA.steel, compose(...(() => { const [wx, wz] = toWorld(bG, 0, 0); return [wx, gy + 2.55, wz]; })()), { castShadow: true });
      localBox(bG, gy, -0.55, 0, 0.1, 0.14, 3.6, 0.14, P.darkTimber, { collider: false }); // spear shaft
      localBox(bG, gy, -0.55, 3.6, 0.1, 0.08, 0.48, 0.2, P_EXTRA.steel, { collider: false });
      localBox(bG, gy, 0.48, 0.75, 0.22, 0.12, 1.05, 0.8, P.ivoryStone, { collider: false }); // shield
    }
  }


  // ---------------- 13. Anduin Bridge, Osgiliath Ruins, Pelennor homesteads, Harlond & Mounds ----------------
  {
    // Great Bridge of Osgiliath across Anduin (deck flush with plainY=26 & Rammas East Gate)
    const bxC = 478, bzC = MT.cz, deckY = MT.plainY;
    physics.addPlatformRect(bxC, deckY, bzC, 74, 24, 0);
    batch.put(slopedSlabGeo([441, deckY, bzC], [515, deckY, bzC], 24, 1.4), P.plinthStone, null, { castShadow: false, receiveShadow: true });
    // Parapets east of Rammas gatehouse (x 452..515) at z = CZ ± 11.6 outside gate clear passage
    for (const sz of [-1, 1]) {
      const pz = bzC + sz * 11.6;
      putBox(batch, 63, 1.2, 0.7, P.whiteStone, 483.5, deckY + 0.6, pz, 0);
      physics.addBox(483.5, deckY, pz, 63, 1.2, 0.7, 0);
      putBox(batch, 63.4, 0.22, 0.92, P.ivoryStone, 483.5, deckY + 1.28, pz, 0, false, true);
    }
    // Stone piers with cutwaters & side arch rings in river (below deck, non-intrusive)
    for (const px of [456, 478, 500]) {
      putBox(batch, 4.2, 18, 20, P.rammasStone, px, deckY - 10.2, bzC, 0, true, true);
      physics.addBox(px, deckY - 19.2, bzC, 4.2, 18, 20, 0);
      putPyramid(batch, P.rammasStone, px, deckY - 2.2, bzC - 10.2, 4.2, 3.2, 2.4, 0);
    }
    // Causeway paving between Rammas East Gate and Great Gate approach (x 312..441)
    {
      const cg = new THREE.PlaneGeometry(129, 11.2); cg.rotateX(-Math.PI / 2);
      batch.put(cg, P.plinthStone, compose(376.5, MT.plainY + 0.03, bzC), { castShadow: false, receiveShadow: true });
    }

    // Ruins of Osgiliath & Dome of Stars on east bank
    {
      const domeX = 552, domeZ = 1555;
      const domeY = minasTirithFinalHeight(domeX, domeZ);
      physics.addPlatformCircle(domeX, domeY, domeZ, 17.0);
      batch.put(cachedCyl(17.0, 17.4, 0.7, 40), P.plinthStone, compose(domeX, domeY - 0.35, domeZ), { castShadow: false, receiveShadow: true });
      const domeStone = std(0xcfcabf, { side: THREE.DoubleSide, roughness: 0.92, map: stoneTex });
      const phase = 0.225;
      for (let i = 0; i < 14; i++) {
        const a = phase + (i / 14) * Math.PI * 2;
        const cx = domeX + Math.cos(a) * 14, cz = domeZ + Math.sin(a) * 14;
        const colH = [19.5, 16.2, 19.5, 7.5, 12.0, 5.2, 18.0, 19.5, 8.4, 14.5, 6.2, 19.5, 11.0, 4.5][i];
        localCyl({ x: cx, z: cz, rotY: 0 }, domeY, 0, 0, 0, 0.95, 1.12, colH, 12, P.plinthStone, { collider: true });
        localCyl({ x: cx, z: cz, rotY: 0 }, domeY, 0, colH, 0, 1.25, 1.05, 0.45, 12, P.trimGrey, { collider: false });
      }
      // Surviving upper vault ring beams & partial dome shell fragment high overhead (non-collider)
      const fullPierIdx = [0, 1, 2, 6, 7, 11];
      for (let i = 0; i < fullPierIdx.length; i++) {
        const i0 = fullPierIdx[i], i1 = fullPierIdx[(i + 1) % fullPierIdx.length];
        if ((i1 - i0 + 14) % 14 > 3) continue;
        const a0 = phase + (i0 / 14) * Math.PI * 2, a1 = phase + (i1 / 14) * Math.PI * 2;
        putStrut(batch, domeStone, [domeX + Math.cos(a0) * 14, domeY + 19.2, domeZ + Math.sin(a0) * 14], [domeX + Math.cos(a1) * 14, domeY + 19.2, domeZ + Math.sin(a1) * 14], 0.55, false);
      }
      const frag = new THREE.SphereGeometry(14.6, 22, 10, 0.35, 2.1, 0, Math.PI * 0.36);
      batch.put(frag, domeStone, compose(domeX, domeY + 6.2, domeZ, 0.4, 0, 0), { castShadow: false, receiveShadow: true });
      for (let r = 0; r < 6; r++) {
        const a = phase + 0.35 + r * 0.38;
        const p0 = [domeX + Math.cos(a) * 14.2, domeY + 18.8, domeZ + Math.sin(a) * 14.2];
        const p1 = [domeX + Math.cos(a) * 5.0, domeY + 25.2, domeZ + Math.sin(a) * 5.0];
        putStrut(batch, P.trimGrey, p0, p1, 0.3, false);
      }
      // Two ruined watchtowers on clear ground & fallen column drums
      for (const [rx, rz] of [[530, 1532], [576, 1582]]) {
        const gy = minasTirithFinalHeight(rx, rz);
        if (pointToRoadClearance(rx, rz) < 5) continue;
        const bR = { x: rx, z: rz, rotY: 0.4 };
        localCyl(bR, gy, 0, -2, 0, 4.2, 4.6, 16.5, 12, P.rammasStone, { collider: true });
        for (let k = 0; k < 5; k++) {
          const a = (k / 5) * Math.PI * 2;
          localBox(bR, gy, Math.cos(a) * 3.8, 14.5, Math.sin(a) * 3.8, 1.4, 1.8 + (k % 2), 1.2, P.plinthStone, { collider: false });
        }
        localBox(bR, gy, 0, 2, 4.5, 2.2, 3.4, 0.2, P.windowDark, { collider: false });
      }
      for (let d = 0; d < 7; d++) {
        const a = 0.6 + d * 0.9;
        const rx = domeX + Math.cos(a) * (22 + (d % 3) * 3), rz = domeZ + Math.sin(a) * (21 + (d % 2) * 4);
        if (pointToRoadClearance(rx, rz) < 5) continue;
        const gy = minasTirithFinalHeight(rx, rz);
        batch.put(cachedCyl(0.95, 0.95, 4.5, 12), P.plinthStone, compose(rx, gy + 0.65, rz, a, 0, Math.PI / 2), { castShadow: true, receiveShadow: true });
      }
      addLorePoi({
        id: 'poi_osgiliath_dome', label: 'E · Dome of Stars Ruins · 星穹大厅遗址',
        x: 548, y: domeY, z: 1555, radius: 9, tengwar: 'Osgiliath', title: 'Osgiliath · Ruins of the Dome of Stars', sub: '星之城废墟、断桥残拱与安都因石拱桥',
        lore: 'Osgiliath was built on both banks of Anduin around its great bridge and Dome of Stars; sacked in the Kin-strife, it later became a battleground between Denethor’s garrison and the hosts of Mordor.（欧斯吉利亚斯沿安都因两岸围绕大桥与星穹而建；在亲族争斗中遭洗劫后，又成为德内梭尔守军与魔多大军反复争夺的废墟战场。） — Thain’s Book / TG Osgiliath (Book & Film)',
      });
      // Broken ancient bridgehead extending north-east into Anduin (pure scenic ruin, away from main bridge)
      for (let k = 0; k < 4; k++) {
        const px = 494 - k * 8.5, pz = 1538 - k * 1.2;
        const hP = [22, 18, 12, 6][k];
        putBox(batch, 4.2, hP, 9.0, P.rammasStone, px, MT.plainY - hP * 0.5 + 1.5, pz, 0.14, true, true);
      }
    }

    // Road ribbons for Northway & South-Harlond roads (hugging real terrain)
    const roadDustMat = std(0xb3a47d, { roughness: 1 });
    for (const line of [NORTHWAY_ROAD, SOUTH_HARLOND_ROAD]) {
      for (let i = 0; i < line.length - 1; i++) {
        const [ax, az] = line[i], [bx2, bz2] = line[i + 1];
        const L = Math.hypot(bx2 - ax, bz2 - az), n = Math.max(2, Math.ceil(L / 6));
        for (let j = 0; j < n; j++) {
          const t0 = j / n, t1 = (j + 1) / n;
          const x0 = lerp(ax, bx2, t0), z0 = lerp(az, bz2, t0), x1 = lerp(ax, bx2, t1), z1 = lerp(az, bz2, t1);
          const y0 = minasTirithFinalHeight(x0, z0), y1 = minasTirithFinalHeight(x1, z1);
          batch.put(slopedSlabGeo([x0, y0 + 0.05, z0], [x1, y1 + 0.05, z1], 7.2, 0.08), roadDustMat, null, { castShadow: false, receiveShadow: true });
        }
      }
    }

    // Pelennor homestead cottages & fields (book: "some homesteads in the Pelennor Fields")
    {
      let seed = 44017;
      const rnd = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296; };
      const placed = homesteadBoxes;
      let tries = 0;
      while (placed.length < 16 && tries++ < 6000) {
        const ang = rnd() * Math.PI * 2;
        const r = 306 + rnd() * 105;
        const x = MT.cx + Math.cos(ang) * r, z = MT.cz + Math.sin(ang) * r;
        if (!inMinasTirithRect(x, z, -18)) continue;
        if (Math.abs(z - MT.cz) < 26) continue;
        if (pointToRoadClearance(x, z) < 12) continue;
        if (x > 415) continue;
        // Keep clear of Rammas wall ring and Harlond road
        const ramDist = (() => {
          let best = Infinity;
          for (let i = 0; i < RAMMAS_LOOP.length; i++) {
            const a = RAMMAS_LOOP[i], b = RAMMAS_LOOP[(i + 1) % RAMMAS_LOOP.length];
            const vx = b[0] - a[0], vz = b[1] - a[1], l2 = vx * vx + vz * vz || 1;
            const t = clamp(((x - a[0]) * vx + (z - a[1]) * vz) / l2, 0, 1);
            best = Math.min(best, Math.hypot(x - (a[0] + vx * t), z - (a[1] + vz * t)));
          }
          return best;
        })();
        if (ramDist < 15) continue;
        const hw = 4.3, hd = 3.4, rotY = Math.atan2(MT.cx - x, MT.cz - z) + (rnd() - 0.5) * 0.6;
        const box = { x, z, hw, hd, rotY };
        if (placed.some(p => obbOverlap2D(p, box, 9))) continue;
        placed.push(box);
        const gy = minasTirithFinalHeight(x, z);
        const b = { x, z, rotY };
        localBox(b, gy - 1.2, 0, 0, 0, hw * 2, 6.4, hd * 2, P.ivoryStone, { collider: true });
        // Collider sits from ground up via re-add exact ground box? Use explicit ground body collider below:
        localBox(b, gy, 0, 5.2, 0, hw * 2 + 0.2, 0.35, hd * 2 + 0.2, P.trimGrey, { collider: false });
        batch.put(cachedGable(hw * 2 + 1.0, hd * 2 + 1.0, 3.4), placed.length % 2 ? P_EXTRA.thatch : P.slateRoofAlt, compose(x, gy + 5.2, z, rotY), { castShadow: true, receiveShadow: true });
        localBox(b, gy, 0, 0, hd + 0.05, 1.4, 2.5, 0.12, P.darkTimber, { collider: false });
        for (const sx of [-1, 1]) localBox(b, gy, sx * 2.6, 1.4, hd + 0.04, 1.0, 1.2, 0.1, P.windowDark, { collider: false });
        localBox(b, gy, hw * 0.6, 4.5, -0.8, 0.9, 4.2, 0.9, P.plinthStone, { collider: false });
        // Hayrick & sheep flock beside homestead (non-collider)
        const [hx2, hz2] = toWorld(b, hw + 4.2, 1.0);
        if (pointToRoadClearance(hx2, hz2) > 5) {
          batch.put(cachedCone(1.8, 2.8, 10), P.hay, compose(hx2, gy + 1.4, hz2), { castShadow: true });
          for (let s = 0; s < 4; s++) {
            const sx = hx2 + (s - 1.5) * 2.2, sz = hz2 + 3.2 + (s % 2) * 1.6;
            const sy = sampler(sx, sz);
            batch.put(cachedBox(0.9, 0.7, 1.25), P_EXTRA.sheepWool, compose(sx, sy + 0.75, sz, s * 1.3), { castShadow: true });
            batch.put(cachedBox(0.42, 0.45, 0.45), P.darkTimber, compose(sx + Math.sin(s * 1.3) * 0.7, sy + 0.9, sz + Math.cos(s * 1.3) * 0.7, s * 1.3), { castShadow: false });
          }
        }
      }
      // Fix homestead body collider to exact ground base (avoid buried/raised body offset)
      // (localBox above used gy-1.2 base height 6.4 -> top at gy+5.2 matching roof base! Intent exact.)
    }

    // Harlond quay, timber pier, gangplank, two white-sailed ships & boarding deck
    {
      const Q = HARLOND_QUAY, Y = Q.quayY;
      physics.addPlatformRect(Q.cx, Y, Q.cz, Q.x1 - Q.x0, Q.z1 - Q.z0, 0);
      putBox(batch, Q.x1 - Q.x0, 9.8, Q.z1 - Q.z0, P.plinthStone, Q.cx, Y - 4.9, Q.cz, 0, true, true);
      batch.put(new THREE.PlaneGeometry(Q.x1 - Q.x0, Q.z1 - Q.z0).rotateX(-Math.PI / 2), P.marble, compose(Q.cx, Y + 0.025, Q.cz), { castShadow: false, receiveShadow: true });
      // Low curb stones along back edge & bollards along water edge
      for (let z = Q.z0 + 3; z < Q.z1 - 2; z += 6.5) {
        batch.put(cachedCyl(0.28, 0.34, 0.8, 10), P.iron, compose(Q.x1 - 0.6, Y + 0.4, z), { castShadow: true });
        batch.put(cachedCyl(0.42, 0.42, 0.14, 10), P.iron, compose(Q.x1 - 0.6, Y + 0.85, z), { castShadow: false });
      }
      // Timber pier east from quay (flush platform at same quayY)
      const Pp = Q.pier, pxC = (Pp.x0 + Pp.x1) * 0.5, pzC = (Pp.z0 + Pp.z1) * 0.5;
      physics.addPlatformRect(pxC, Pp.y, pzC, Pp.x1 - Pp.x0, Pp.z1 - Pp.z0, 0);
      putBox(batch, Pp.x1 - Pp.x0, 0.42, Pp.z1 - Pp.z0, P.woodMid, pxC, Pp.y - 0.21, pzC, 0, true, true);
      for (let x = Pp.x0 + 1.5; x <= Pp.x1 - 0.5; x += 3.6) {
        for (const z of [Pp.z0 + 0.45, Pp.z1 - 0.45]) {
          batch.put(cachedCyl(0.28, 0.32, 11.5, 8), P.darkTimber, compose(x, Pp.y - 5.5, z), { castShadow: false });
        }
      }

      const rStrutLate = (bObj, p0, p1, r = 0.045) => {
        const a = new THREE.Vector3(...p0), b = new THREE.Vector3(...p1);
        const dir = b.clone().sub(a), L = dir.length();
        const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
        const m = new THREE.Matrix4().compose(new THREE.Vector3().addVectors(a, b).multiplyScalar(0.5), q, new THREE.Vector3(r, L, r));
        bObj.put(unitStrutGeo, P.darkTimber, m, { castShadow: false });
      };
      const buildShip = (shipCx, shipCz, phase) => {
        const wy = anduinWaterY(shipCz);
        const deckLocal = 3.4, deckY = wy + deckLocal;
        const sg = new THREE.Group();
        sg.position.set(shipCx, wy, shipCz);
        group.add(sg);
        const sb = new SpatialBatcher(sg, 60);
        const sBox = (w, h, d, mat, x, yc, z, ry = 0) => sb.put(cachedBox(w, h, d), mat, compose(x, yc, z, ry), { castShadow: true, receiveShadow: true });
        // Hull hull tiers (long axis along Z following river current)
        sBox(4.2, 1.8, 14.0, P.darkTimber, 0, -0.1, 0);
        sBox(5.5, 3.2, 16.4, P.woodMid, 0, 1.8, 0);
        sBox(4.4, 2.6, 3.4, P.woodMid, 0, 2.0, 9.2);
        sBox(2.6, 2.0, 2.6, P.darkTimber, 0, 2.2, 11.6); // bow stem
        sBox(4.8, 2.4, 3.0, P.woodMid, 0, 2.2, -9.0); // stern counter
        // White & gold hull bands (Gondor ship livery)
        sBox(5.62, 0.36, 16.45, P.ivoryStone, 0, 2.95, 0);
        sBox(5.64, 0.14, 16.47, P.gold, 0, 3.2, 0);
        // Deck planks & forecastle / sterncastle platforms
        sBox(5.0, 0.12, 13.8, P.woodMid, 0, deckLocal - 0.06, 0);
        sBox(4.2, 1.6, 3.4, P.darkTimber, 0, deckLocal + 0.8, -7.2); // sterncastle
        sBox(4.4, 0.22, 3.8, P.woodMid, 0, deckLocal + 1.68, -7.2);
        sBox(3.6, 0.9, 2.8, P.darkTimber, 0, deckLocal + 0.45, 7.4); // forecastle
        sBox(3.9, 0.2, 3.1, P.woodMid, 0, deckLocal + 0.98, 7.4);
        // Bulwark low visual walls (outside walkable deck)
        for (const sx of [-1, 1]) sBox(0.24, 0.95, 11.2, P.darkTimber, sx * 2.62, deckLocal + 0.48, 0);
        // Mast, yardarm, billowing white square sail & rigging
        sb.put(cachedCyl(0.24, 0.34, 20.5, 10), P.darkTimber, compose(0, 3.4 + 10.25, -0.6), { castShadow: true });
        // Yard & square sail braced 32 deg around mast so broadside view from quay shows full white canvas
        const sailGroup = new THREE.Group();
        sailGroup.position.set(0, 0, -0.6);
        sailGroup.rotation.y = 0.56;
        sg.add(sailGroup);
        const sbSail = new SpatialBatcher(sailGroup, 60);
        sbSail.put(cachedBox(12.4, 0.32, 0.32), P.darkTimber, compose(0, 16.4, 0), { castShadow: true, receiveShadow: true });
        for (let strip = 0; strip < 10; strip++) {
          const x0 = -5.8 + strip * 1.16;
          const curve = Math.sin(((strip + 0.5) / 10) * Math.PI) * 1.45;
          sbSail.put(cachedBox(1.2, 7.8, 0.08), P_EXTRA.sailCloth, compose(x0 + 0.58, 12.2, curve), { castShadow: true, receiveShadow: true });
          sbSail.put(cachedBox(1.2, 0.14, 0.1), P.gold, compose(x0 + 0.58, 8.3, curve), { castShadow: false });
        }
        // Sail emblem vertical white-tree band centre (subtle Gondor sail stripe)
        sbSail.put(cachedBox(1.1, 7.6, 0.09), P.bannerWhiteTree, compose(0, 12.2, 1.47), { castShadow: false, receiveShadow: true });
        sbSail.build({ name: 'Braced white square sail' });
        // Bowsprit & stern pennant
        rStrutLate(sb, [0, 3.8, 9.5], [0, 6.4, 17.5], 0.11);
        // White Tree pennant atop mast
        sBox(0.08, 1.3, 3.2, P.bannerDark, 0, 23.2, 0.9);
        // Rigging struts in ship local space
        const rStrut = (p0, p1, r = 0.045) => {
          const a = new THREE.Vector3(...p0), b = new THREE.Vector3(...p1);
          const dir = b.clone().sub(a), L = dir.length();
          const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
          const m = new THREE.Matrix4().compose(new THREE.Vector3().addVectors(a, b).multiplyScalar(0.5), q, new THREE.Vector3(r, L, r));
          sb.put(unitStrutGeo, P.darkTimber, m, { castShadow: false });
        };
        rStrut([0, 22.8, -0.6], [0, 4.4, 12.2]); rStrut([0, 22.8, -0.6], [0, 5.2, -10.4]);
        rStrut([-5.8, 16.4, -0.6], [-2.5, 4.2, 5.5]); rStrut([5.8, 16.4, -0.6], [2.5, 4.2, 5.5]);
        for (const sx of [-1, 1]) {
          rStrut([0, 16.4, -0.6], [sx * 2.5, 4.2, 4.5]);
          rStrut([0, 16.4, -0.6], [sx * 2.5, 4.2, -5.2]);
        }
        sb.build({ name: 'Gondor white-sailed ship' });
        const foamG = new THREE.RingGeometry(2.88, 3.38, 36);
        foamG.rotateX(-Math.PI / 2); foamG.scale(1, 1, 2.95);
        const foam = new THREE.Mesh(foamG, new THREE.MeshBasicMaterial({ color: 0xe4f6fa, transparent: true, opacity: 0.8, depthWrite: false }));
        foam.position.set(0, 0.12, 0); foam.layers.set(2);
        sg.add(foam);
        shipGroups.push({ group: sg, baseY: wy, phase });

        // Walkable deck physics + bulwark colliders (static reference frame)
        physics.addPlatformRect(shipCx, deckY, shipCz, 4.6, 11.0, 0);
        for (const sx of [-1, 1]) {
          if (sx === 1) {
            physics.addBox(shipCx + sx * 2.55, deckY, shipCz, 0.35, 1.2, 11.2, 0);
          } else {
            // West rail split for gangplank opening |z - shipCz| < 1.6
            physics.addBox(shipCx + sx * 2.55, deckY, shipCz - 3.6, 0.35, 1.2, 4.0, 0);
            physics.addBox(shipCx + sx * 2.55, deckY, shipCz + 3.6, 0.35, 1.2, 4.0, 0);
          }
        }
        return { shipCx, shipCz, deckY };
      };

      // Ship 1 moored off pier end with walkable gangplank from pier (x=483, y=13.5) to deck west edge
      const s1 = buildShip(490.0, pzC, 0);
      const gxStart = Pp.x1 - 0.4, gxEnd = s1.shipCx - 2.2;
      const gMid = (gxStart + gxEnd) * 0.5, gLen = Math.abs(gxEnd - gxStart) + 0.3;
      physics.addRamp(gMid, pzC, 2.6, gLen, Pp.y, s1.deckY, Math.PI / 2);
      batch.put(slopedSlabGeo([gxStart, Pp.y, pzC], [gxEnd, s1.deckY, pzC], 2.6, 0.18), P.woodMid, null, { castShadow: false, receiveShadow: true });
      // Ship 2 moored further south alongside
      buildShip(493.5, pzC + 22, 1.8);

      addLorePoi({
        id: 'poi_harlond_mt', label: 'E · Harlond Landing · 哈隆德港（可登船）',
        x: Q.cx, y: Y, z: Q.cz - 4, radius: 10, yTol: 7, tengwar: 'Harlond', title: 'Harlond · Southhaven Fleet Landing', sub: '三月十五日南方舰队抵达 · 阿拉贡展开王旗',
        lore: 'On March 15 the ships of the south came up Anduin to Harlond, three or four miles below the City; from one black-sailed ship the standard of the King was unfurled.（三月十五日，南方舰队溯安都因而上抵达哈隆德，距城南方三四里格；一艘黑帆船上升起了国王的纹章旗。沿栈桥坡板可登上白帆船甲板。） — The Return of the King, V.6 (Book completion)',
      });
    }

    // Mounds of Mundburg (book-priority burial mounds beside Anduin)
    {
      const [mx, mz] = MT.moundsCenter;
      const mounds = [[0, 0, 8.5], [19, -6, 6.8], [-19, 7, 6.5], [11, 17, 6.2], [-12, -17, 6.8], [26, 13, 5.6], [-26, -9, 5.8]];
      for (const [dx, dz, r] of mounds) {
        const px = mx + dx, pz = mz + dz, gy = minasTirithFinalHeight(px, pz);
        const dome = new THREE.SphereGeometry(r, 20, 12, 0, Math.PI * 2, 0, Math.PI / 2);
        batch.put(dome, P.lawn, compose(px, gy - 0.35, pz, 0, 0, 0, 1, 0.34, 1), { castShadow: false, receiveShadow: true });
        // White standing stone marker at west foot
        const sx = px - r - 1.8, sz = pz, sy = minasTirithFinalHeight(sx, sz);
        batch.put(cachedBox(0.85, 2.4, 0.45), P.ivoryStone, compose(sx, sy + 1.0, sz, 0.2), { castShadow: true, receiveShadow: true });
      }
      addLorePoi({
        id: 'poi_mounds_mt', label: 'E · Mounds of Mundburg · 蒙德堡冢群',
        x: mx - 15, y: minasTirithFinalHeight(mx - 15, mz), z: mz, radius: 10, yTol: 7, tengwar: 'Mounds of Mundburg',
        title: 'Mounds of Mundburg · Song of the Fallen', sub: '佩兰诺之战阵亡者青草冢丘 · 书籍补齐',
        lore: 'Green mounds were raised beside the River where the fallen of Gondor and Rohan were laid, and minstrels sang of the mounds of Mundburg and the deeds of the Battle of the Pelennor Fields.（大河之畔垒起青青冢丘安葬刚铎与洛汗的阵亡将士，吟游诗人传唱着蒙德堡冢群与佩兰诺之战的事迹。诗句在此转述而不照抄原文。） — RotK V.6 Many Partings (Book completion, paraphrase)',
      });
    }
  }

  // ---------------- 14. Trees, Lampwright street lamps & courtyard wells ----------------
  for (const t of MT_PROP_SPOTS.trees) {
    const sc = t.scale, y = t.y;
    batch.put(cachedCyl(0.28 * sc, 0.42 * sc, 4.4 * sc, 7), P.bark, compose(t.x, y + 2.2 * sc, t.z), { castShadow: true, receiveShadow: true });
    physics.addCylinder(t.x, t.z, 0.4 * sc, y, y + 4.2 * sc);
    const mats = [P.foliageA, P.foliageB, P.foliageC];
    for (let c = 0; c < 4; c++) {
      const a = t.seed * 0.01 + c * 1.7;
      const ox = c === 0 ? 0 : Math.cos(a) * 1.5 * sc, oz = c === 0 ? 0 : Math.sin(a) * 1.5 * sc;
      const oy = (c === 0 ? 5.4 : 4.5 + (c % 2) * 0.7) * sc;
      batch.put(cachedSphere(2.2 * sc, 8, 6), mats[(t.seed + c) % 3], compose(t.x + ox, y + oy, t.z + oz, a, 0, 0, 1, 0.88, 1), { castShadow: true, receiveShadow: true });
    }
  }
  for (const l of MT_PROP_SPOTS.lamps) putLanternPost(l.x, l.y, l.z, 4.2, false);
  for (const w of MT_PROP_SPOTS.wells) {
    batch.put(cachedCyl(1.35, 1.5, 0.85, 14), P.plinthStone, compose(w.x, w.y + 0.425, w.z), { castShadow: true, receiveShadow: true });
    physics.addCylinder(w.x, w.z, 1.4, w.y, w.y + 0.85);
    batch.put(cachedCyl(1.05, 1.05, 0.05, 14), P.waterBasin, compose(w.x, w.y + 0.72, w.z), { castShadow: false, receiveShadow: false });
    for (const sx of [-1, 1]) localCyl({ x: w.x, z: w.z, rotY: 0 }, w.y, sx * 1.25, 0.85, 0, 0.08, 0.1, 2.4, 6, P.darkTimber, { collider: false });
    putPyramid(batch, P.slateRoofAlt, w.x, w.y + 3.25, w.z, 3.2, 1.5, 2.4, 0);
  }

  // Pelennor groves & farmland hedgerows (fills outer plain with film-like cultivated patchwork)
  let plainTreesPlaced = 0;
  {
    const distToLoop = (x, z, loop) => {
      let best = Infinity;
      for (let i = 0; i < loop.length; i++) {
        const a = loop[i], b = loop[(i + 1) % loop.length];
        const vx = b[0] - a[0], vz = b[1] - a[1], l2 = vx * vx + vz * vz || 1;
        const t = clamp(((x - a[0]) * vx + (z - a[1]) * vz) / l2, 0, 1);
        best = Math.min(best, Math.hypot(x - (a[0] + vx * t), z - (a[1] + vz * t)));
      }
      return best;
    };
    const plainTreeOk = (x, z, trunkR = 0.45) => {
      if (!inMinasTirithRect(x, z, -18)) return false;
      const rC = Math.hypot(x - MT.cx, z - MT.cz);
      if (rC < 296 || rC > (x > MT.cx + 180 ? 505 : 468)) return false;
      const gy0 = minasTirithFinalHeight(x, z);
      if (gy0 > MT.plainY + 5.5 || gy0 < MT.plainY - 4.5) return false;
      if (Math.abs(minasTirithFinalHeight(x + 3, z) - gy0) > 1.3 || Math.abs(minasTirithFinalHeight(x, z + 3) - gy0) > 1.3) return false;
      if (distToLoop(x, z, RAMMAS_LOOP) < 13) return false;
      if (Math.abs(x - anduinCenterX(z)) < MT.anduinHalfW + 10) return false;
      if (pointToRoadClearance(x, z) < 8.5) return false;
      for (const h of homesteadBoxes) if (Math.hypot(x - h.x, z - h.z) < Math.hypot(h.hw, h.hd) + 4.5) return false;
      for (const g of RAMMAS_GATES) if (Math.hypot(x - g.x, z - g.z) < 24) return false;
      if (physics.pointBlocked(x, sampler(x, z) + 2.2, z, 0.35)) return false;
      return true;
    };
    let seed = 90210;
    const rnd = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296; };
    const treePts = [];
    let tries = 0;
    while (treePts.length < 520 && tries++ < 32000) {
      let x, z;
      if (treePts.length > 12 && rnd() < 0.55) {
        const baseP = treePts[Math.floor(rnd() * treePts.length)];
        const ba = rnd() * Math.PI * 2, br = 8 + rnd() * 11;
        x = baseP[0] + Math.cos(ba) * br; z = baseP[1] + Math.sin(ba) * br;
      } else {
        const ang = rnd() * Math.PI * 2, r = 298 + rnd() * 168;
        x = MT.cx + Math.cos(ang) * r; z = MT.cz + Math.sin(ang) * r;
      }
      if (!plainTreeOk(x, z)) continue;
      if (treePts.some(p => Math.hypot(p[0] - x, p[1] - z) < 6.2)) continue;
      treePts.push([x, z]);
      const gy = sampler(x, z), sc = 0.95 + rnd() * 0.55;
      batch.put(cachedCyl(0.26 * sc, 0.4 * sc, 4.2 * sc, 7), P.bark, compose(x, gy + 2.1 * sc, z), { castShadow: true, receiveShadow: true });
      physics.addCylinder(x, z, 0.4 * sc, gy, gy + 4.0 * sc);
      const mats = [P.foliageA, P.foliageB, P.foliageC];
      for (let c = 0; c < 3; c++) {
        const a = rnd() * Math.PI * 2, rr = c === 0 ? 0 : 1.35 * sc;
        batch.put(cachedSphere(2.3 * sc, 8, 6), mats[(c + treePts.length) % 3], compose(x + Math.cos(a) * rr, gy + (4.8 + (c === 0 ? 0.8 : 0)) * sc, z + Math.sin(a) * rr, a, 0, 0, 1, 0.9, 1), { castShadow: true, receiveShadow: true });
      }
    }
    // Hedgerow shrub clumps on ground (small round bushes sitting exactly on terrain height, no floating bars)
    let shrubs = 0;
    for (let i = 0; i < treePts.length && shrubs < 260; i += 2) {
      const [tx0, tz0] = treePts[i];
      for (let k = 0; k < 2; k++) {
        const sx = tx0 + (k ? 4.4 : -4.2), sz = tz0 + (k ? 2.8 : -3.0);
        if (!plainTreeOk(sx, sz, 0.2)) continue;
        const sy = sampler(sx, sz);
        batch.put(cachedSphere(1.25, 7, 5), k ? P.foliageB : P.foliageA, compose(sx, sy + 0.75, sz, 0, 0, 0, 1.2, 0.75, 1.1), { castShadow: false, receiveShadow: true });
        shrubs++;
      }
    }
    plainTreesPlaced = treePts.length;
  }

  // Finalize static spatial batches
  const batchInfo = batch.build({ name: 'Minas Tirith static batch' });

  function update(time, dt, playerPos, isBird = false) {
    for (const u of gateUpdaters) u(dt, playerPos, isBird);
    if (waterMat.uniforms) {
      waterMat.uniforms.uTime.value = time;
      if (scene.fog) {
        waterMat.uniforms.uFogColor.value.copy(scene.fog.color);
        waterMat.uniforms.uFogNear.value = scene.fog.near;
        waterMat.uniforms.uFogFar.value = scene.fog.far;
      }
    }
    for (const f of flames) {
      const s = 1 + 0.12 * Math.sin(time * 9.5 + f.phase) + 0.06 * Math.sin(time * 15.7 + f.phase * 2);
      f.group.scale.set(s, 1 + (s - 1) * 1.4, s);
    }
    for (const j of fountainJets) {
      if (j.kind === 'jet') {
        j.mesh.scale.y = 1 + 0.08 * Math.sin(time * 4.2);
        j.mesh.position.y = j.baseY + 0.12 * Math.sin(time * 4.2);
      } else if (j.kind === 'palantirRing') {
        j.mesh.rotation.z += dt * j.speed;
        j.mesh.rotation.y += dt * j.speed * 0.6;
      }
    }
    for (const s of shipGroups) {
      s.group.position.y = s.baseY + 0.045 * Math.sin(time * 1.1 + s.phase);
      s.group.rotation.z = 0.005 * Math.sin(time * 0.9 + s.phase);
    }
    if (palantirMat && palantirOrb) {
      palantirOrb.rotation.y = time * 0.35;
      palantirMat.emissiveIntensity = 0.38 + 0.24 * Math.sin(time * 2.3);
    }
  }

  return {
    group,
    terrainGroup,
    sampler,
    waterMaterial: waterMat,
    zones: MINAS_TIRITH_ZONES,
    birdPreset: GONDOR_BIRD_PRESET,
    interactables,
    gates,
    whiteTreeState: {
      get blooming() { return whiteBlooming; },
      get deadVisible() { return treeDeadGroup ? treeDeadGroup.visible : false; },
      get bloomVisible() { return treeBloomGroup ? treeBloomGroup.visible : false; },
      get royalBannerUp() { return royalDarkFlag ? royalDarkFlag.visible : false; },
    },
    stats: {
      houseCounts: [0, ...[1, 2, 3, 4, 5, 6].map(k => (MT_SITES.housesByTier[k] || []).length)],
      totalHouses: totalHouseCount,
      tierCounts: MT_SITES.tierCounts,
      keelTunnelZones,
      poiCount: interactables.length,
      gateCount: gates.length,
      staticMeshes: batchInfo?.meshes?.length ?? 0,
      terrainTriangles: terrainTris,
      pointLights: 0,
      plainTrees: plainTreesPlaced,
    },
    setAllyPos(ref) { allyPosRef = ref; },
    openNearbyGates(pos) {
      if (!pos) return 0;
      let n = 0;
      for (const g of gates) {
        if (Math.hypot(pos.x - g.x, pos.z - g.z) <= g.openRadius && typeof g.forceOpen === 'function') { g.forceOpen(); n++; }
      }
      return n;
    },
    update,
  };
}
