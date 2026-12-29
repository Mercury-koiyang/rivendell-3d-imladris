import * as THREE from 'three';
import { SpatialBatcher, buildInstancedBuckets, compose } from './batcher.js';
import { boxGeo, cylGeo } from './textures.js';
import {
  BARAD_DUR, ORODRUIN, SAMMATH, MORGUL_BRIDGE, MINAS_MORGUL, CIRITH_UNGOL, SHELOB_LAIR,
  NURNEN_OVERLOOK, NURNEN_LAKE, CAMPS, SPECIAL_SPAWNS, TRAIL_ROUTES, BUILT_RAMP_ROUTES,
  DOOR_CAUSEWAY_PTS, BARAD_CAUSEWAY_PTS, CIRITH_STAIRS_PTS, CIRITH_RETURN_RAMPS_PTS, NURNEN_OVERLOOK_RAMP_PTS,
  MORDOR_LAVA_FLOWS, mordorTargetHeight, trailClearanceAt, mordorWaterAt, lavaAt, getTask5PlatformCalls,
} from './mordor-geo.js';

const TASK5_PREFIXES = [
  'doorCauseway', 'baradCauseway', 'cirithStairs', 'cirithReturn', 'nurnenOverlookRamp', 'whiteBridge',
];
const BARAD_GATE_MAX = 1.50;

function mulberry32(seed) {
  let a = seed >>> 0;
  return function rand() {
    a |= 0;
    a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function segDistXZ(px, pz, ax, az, bx, bz) {
  const dx = bx - ax, dz = bz - az;
  const l2 = dx * dx + dz * dz;
  const t = l2 > 1e-12 ? Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / l2)) : 0;
  const qx = ax + dx * t, qz = az + dz * t;
  return { d: Math.hypot(px - qx, pz - qz), t, x: qx, z: qz };
}

function distToPolyline(x, z, pts) {
  let best = Infinity;
  for (let i = 0; i < pts.length - 1; i++) {
    const d = segDistXZ(x, z, pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1]).d;
    if (d < best) best = d;
  }
  return best;
}

function angleDiff(a, b) {
  let d = (a - b) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return d;
}

function makeBannerGeo(w, h) {
  const g = new THREE.PlaneGeometry(w, h, 6, 10);
  const pos = g.attributes.position, uv = g.attributes.uv;
  for (let i = 0; i < pos.count; i++) {
    const u = uv.getX(i), v = uv.getY(i);
    const hang = 1 - v;
    pos.setZ(i, Math.sin(u * Math.PI * 2.2) * 0.35 * hang + Math.sin(v * Math.PI * 2) * 0.09 * hang);
  }
  g.computeVertexNormals();
  return g;
}

export function buildMordorFortresses(scene, M, T, physics, mordorMats) {
  void M; void T;
  const mats = mordorMats || {};
  const localMatCache = new Map();
  const mat = (key, fallback = {}) => {
    if (mats && mats[key]) return mats[key];
    if (!localMatCache.has(key)) localMatCache.set(key, new THREE.MeshStandardMaterial({ color: 0x666666, roughness: 0.9, ...fallback }));
    return localMatCache.get(key);
  };

  const localMats = {
    pupil: new THREE.MeshBasicMaterial({ color: 0x120606 }),
    palantirGlass: new THREE.MeshStandardMaterial({
      color: 0x2a3338, roughness: 0.15, metalness: 0.3, transparent: true, opacity: 0.62,
    }),
    woodDark: new THREE.MeshStandardMaterial({ color: 0x4a3222, roughness: 0.88 }),
    woodMid: new THREE.MeshStandardMaterial({ color: 0x6b4a2f, roughness: 0.86 }),
    bookA: new THREE.MeshStandardMaterial({ color: 0x5d2f26, roughness: 0.88 }),
    bookB: new THREE.MeshStandardMaterial({ color: 0x6e5232, roughness: 0.88 }),
    bookC: new THREE.MeshStandardMaterial({ color: 0x34473a, roughness: 0.88 }),
    bookD: new THREE.MeshStandardMaterial({ color: 0x3c384a, roughness: 0.88 }),
    waterDark: new THREE.MeshStandardMaterial({ color: 0x162429, roughness: 0.2, metalness: 0.25 }),
    lakeWater: new THREE.MeshStandardMaterial({ color: 0x2b464e, roughness: 0.25, metalness: 0.3 }),
    webSilk: new THREE.MeshStandardMaterial({ color: 0xd8ded8, roughness: 0.75 }),
    bioGlow: new THREE.MeshBasicMaterial({ color: 0x8fd8c8 }),
    palePetal: new THREE.MeshBasicMaterial({ color: 0xd7f0dc }),
    carrot: new THREE.MeshStandardMaterial({ color: 0xd97324, roughness: 0.75 }),
    chalk: new THREE.MeshBasicMaterial({ color: 0xd8d5cc }),
    morgulBeam: new THREE.ShaderMaterial({
      uniforms: { uHalfH: { value: 75 }, uStrength: { value: 0.16 } },
      vertexShader: `
        uniform float uHalfH;
        varying float vT;
        void main() {
          vT = clamp(position.y / (2.0 * uHalfH) + 0.5, 0.0, 1.0);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: `
        uniform float uStrength;
        varying float vT;
        void main() {
          float a = pow(1.0 - vT, 2.2) * smoothstep(0.0, 0.16, vT) * uStrength;
          gl_FragColor = vec4(0.45, 0.95, 0.66, a);
        }
      `,
      transparent: true, depthWrite: false,
      blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
    }),
    mist: new THREE.ShaderMaterial({
      uniforms: { uTime: { value: 0 }, uOpacity: { value: 0.26 } },
      vertexShader: `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: `
        uniform float uTime;
        uniform float uOpacity;
        varying vec2 vUv;
        void main() {
          vec2 p = vUv * 2.0 - 1.0;
          float r = length(p);
          float drift = 0.82 + 0.18 * sin(uTime * 0.6 + p.x * 4.0 - p.y * 3.0);
          float a = pow(max(0.0, 1.0 - r), 2.0) * uOpacity * drift;
          gl_FragColor = vec4(0.62, 0.94, 0.76, a);
        }
      `,
      transparent: true, depthWrite: false, side: THREE.DoubleSide,
    }),
    field0: new THREE.MeshStandardMaterial({ color: 0x6d6a48, roughness: 0.95 }),
    field1: new THREE.MeshStandardMaterial({ color: 0x7a6444, roughness: 0.95 }),
    field2: new THREE.MeshStandardMaterial({ color: 0x5c6247, roughness: 0.95 }),
    field3: new THREE.MeshStandardMaterial({ color: 0x866d49, roughness: 0.95 }),
  };
  const fieldMats = [localMats.field0, localMats.field1, localMats.field2, localMats.field3];
  const bookMats = [localMats.bookA, localMats.bookB, localMats.bookC, localMats.bookD, localMats.woodMid];

  const flameOuterMat = new THREE.MeshBasicMaterial({
    color: 0xff7b26, transparent: true, opacity: 0.9, depthWrite: false,
  });
  const flameCoreMat = new THREE.MeshBasicMaterial({
    color: 0xffd16a, transparent: true, opacity: 0.92, depthWrite: false,
  });
  const flameOuterGeo = new THREE.ConeGeometry(0.85, 2.4, 6);
  flameOuterGeo.translate(0, 1.2, 0);
  const flameCoreGeo = new THREE.ConeGeometry(0.48, 1.6, 5);
  flameCoreGeo.translate(0, 0.8, 0);
  const unitBoxGeo = new THREE.BoxGeometry(1, 1, 1);
  const unitCylGeo = new THREE.CylinderGeometry(1, 1, 1, 8);
  const spikeGeo = new THREE.ConeGeometry(0.24, 2.6, 4);
  spikeGeo.translate(0, 1.3, 0);

  const geoCache = new Map();
  const cachedBox = (w, h, d) => {
    const key = `b|${w.toFixed(3)}|${h.toFixed(3)}|${d.toFixed(3)}`;
    if (!geoCache.has(key)) geoCache.set(key, boxGeo(w, h, d, 3));
    return geoCache.get(key);
  };
  const cachedCyl = (rt, rb, h, seg = 12, open = false) => {
    const key = `c|${rt.toFixed(3)}|${rb.toFixed(3)}|${h.toFixed(3)}|${seg}|${open ? 1 : 0}`;
    if (!geoCache.has(key)) geoCache.set(key, cylGeo(rt, rb, h, seg, 3, open));
    return geoCache.get(key);
  };

  const root = new THREE.Group();
  root.name = 'Mordor fortresses & interiors';
  if (scene && typeof scene.add === 'function') scene.add(root);

  const sub = {};
  const subNames = {
    baradBase: 'Barad-dur Base & Halls',
    baradTower: 'Barad-dur Tower & Crown',
    sammath: 'Sammath Naur & Orodruin',
    gorgoroth: 'Gorgoroth Watchtowers & Camps',
    morgul: 'Minas Morgul & Morgul Vale',
    cirith: 'Cirith Ungol & Shelob Lair',
    nurnen: 'Nurnen Vista',
    causeways: 'Mordor Causeway Platforms',
  };
  for (const [k, name] of Object.entries(subNames)) {
    sub[k] = new THREE.Group();
    sub[k].name = name;
    root.add(sub[k]);
  }

  const batchers = [];
  const makeBatch = (parent, cellSize = 120, name = 'StaticBatch') => {
    const b = new SpatialBatcher(parent, cellSize);
    batchers.push({ b, parent, name });
    return b;
  };

  const groundAt = (x, z) => (
    physics && typeof physics.heightAt === 'function' ? physics.heightAt(x, z) : mordorTargetHeight(x, z)
  );
  const addBoxCol = (x, y0, z, w, h, d, rotY = 0) => physics.addBox(x, y0, z, w, h, d, rotY);
  const addCylCol = (x, z, r, y0, y1) => physics.addCylinder(x, z, r, y0, y1);
  const addPlatRect = (x, y, z, w, d, rotY = 0) => physics.addPlatformRect(x, y, z, w, d, rotY);
  const addPlatCirc = (x, y, z, r) => physics.addPlatformCircle(x, y, z, r);

  const putBox = (batch, w, h, d, matl, x, yCenter, z, rotY = 0, castShadow = true, rx = 0, rz = 0) => {
    batch.put(cachedBox(w, h, d), matl, compose(x, yCenter, z, rotY, rx, rz), { castShadow, receiveShadow: true });
  };

  const putStrut = (batch, matl, ax, ay, az, bx, by, bz, radius = 0.3, castShadow = false) => {
    const dir = new THREE.Vector3(bx - ax, by - ay, bz - az);
    const len = dir.length();
    if (len < 1e-4) return;
    dir.divideScalar(len);
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir);
    const m = new THREE.Matrix4().compose(
      new THREE.Vector3((ax + bx) / 2, (ay + by) / 2, (az + bz) / 2),
      q, new THREE.Vector3(radius, len, radius),
    );
    batch.put(unitCylGeo, matl, m, { castShadow, receiveShadow: true });
  };

  const putBeam = (batch, matl, ax, ay, az, bx, by, bz, thickness = 0.5, width = thickness, castShadow = false) => {
    const A = new THREE.Vector3(ax, ay, az), B = new THREE.Vector3(bx, by, bz);
    const f = B.clone().sub(A);
    const L = f.length();
    if (L < 1e-4) return;
    f.divideScalar(L);
    const upRef = Math.abs(f.y) > 0.98 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 1, 0);
    const right = upRef.clone().cross(f).normalize();
    const up = f.clone().cross(right).normalize();
    const m = new THREE.Matrix4().makeBasis(right, up, f);
    m.setPosition((ax + bx) / 2, (ay + by) / 2, (az + bz) / 2);
    const g = cachedBox(width, thickness, L);
    batch.put(g, matl, m, { castShadow, receiveShadow: true });
  };

  localMats.magmaSeam = new THREE.MeshBasicMaterial({ color: 0xc93a14 });
  const lights = [];
  const flames = [];
  const interactables = [];
  const addLightCand = (x, y, z, color = 0xff7b26, intensity = 18, range = 48) => {
    lights.push({ x, y, z, color, intensity, range });
  };

  let flamePhase = 0;
  const addFlame = (parent, x, y, z, scale = 1) => {
    const fg = new THREE.Group();
    fg.position.set(x, y, z);
    fg.layers.set(2);
    const outer = new THREE.Mesh(flameOuterGeo, flameOuterMat);
    outer.layers.set(2);
    outer.castShadow = false;
    outer.receiveShadow = false;
    const inner = new THREE.Mesh(flameCoreGeo, flameCoreMat);
    inner.layers.set(2);
    inner.castShadow = false;
    inner.receiveShadow = false;
    inner.position.y = 0.05;
    fg.add(outer, inner);
    fg.scale.setScalar(scale);
    parent.add(fg);
    flames.push({ group: fg, baseScale: scale, phase: (flamePhase++ * 1.93) % 6.283 });
    return fg;
  };

  const addBrazier = (parent, batch, x, yGround, z, scale = 1, withLight = false, color = 0xff7b26) => {
    batch.put(cachedCyl(1.15 * scale, 0.65 * scale, 0.7 * scale, 10), mat('iron'), compose(x, yGround + 0.85 * scale, z), { castShadow: false });
    batch.put(cachedCyl(1.0 * scale, 1.0 * scale, 0.14 * scale, 10), mat('emberGlow'), compose(x, yGround + 1.15 * scale, z), { castShadow: false });
    batch.put(unitCylGeo, mat('darkIron'), compose(x, yGround + 0.28 * scale, z, 0, 0, 0, 0.22 * scale, 0.56 * scale, 0.22 * scale), { castShadow: false });
    addFlame(parent, x, yGround + 1.2 * scale, z, 0.8 * scale);
    if (withLight) addLightCand(x, yGround + 2.2 * scale, z, color, 20, 46);
  };

  // Causeway polylines used for clearance checks (derived from exact platform calls, never altering args).
  const allPlatformCalls = getTask5PlatformCalls();
  const rampSegs = [];
  const landingCircles = [];
  for (const c of allPlatformCalls) {
    if (c.method === 'addRamp') {
      const [x, z, w, len, y0, y1, rotY = 0] = c.args;
      const sx = Math.sin(rotY), cz = Math.cos(rotY);
      rampSegs.push({
        ax: x - (len / 2) * sx, az: z - (len / 2) * cz,
        bx: x + (len / 2) * sx, bz: z + (len / 2) * cz,
        halfW: w / 2, tag: c.tag, y0, y1,
      });
    } else if (c.method === 'addPlatformCircle') {
      landingCircles.push({ x: c.args[0], z: c.args[2], r: c.args[3], tag: c.tag });
    }
  }

  const clearOfCauseways = (x, z, margin = 10, prefixFilter = null) => {
    for (const s of rampSegs) {
      if (prefixFilter && !s.tag.startsWith(prefixFilter)) continue;
      if (segDistXZ(x, z, s.ax, s.az, s.bx, s.bz).d < s.halfW + margin) return false;
    }
    for (const c of landingCircles) {
      if (prefixFilter && !c.tag.startsWith(prefixFilter)) continue;
      if (Math.hypot(x - c.x, z - c.z) < c.r + margin) return false;
    }
    return true;
  };

  const overlapsCauseway = (x, z, radius) => {
    for (const s of rampSegs) {
      if (!s.tag.startsWith('baradCauseway')) continue;
      if (segDistXZ(x, z, s.ax, s.az, s.bx, s.bz).d < s.halfW + radius + 4) return true;
    }
    for (const c of landingCircles) {
      if (!c.tag.startsWith('baradCauseway')) continue;
      if (Math.hypot(x - c.x, z - c.z) < c.r + radius + 3) return true;
    }
    return false;
  };

  const distToBuiltRamps = (x, z) => {
    let best = Infinity;
    for (const spec of Object.values(BUILT_RAMP_ROUTES)) {
      best = Math.min(best, distToPolyline(x, z, spec.pts) - spec.width * 0.5);
    }
    return best;
  };

  // ---------------------------------------------------------------------------
  // 1. Exact Task 5 platform calls (skip isenmouthe:) + basis-correct visuals.
  // ---------------------------------------------------------------------------
  const byPrefix = {};
  for (const p of TASK5_PREFIXES) byPrefix[p] = 0;
  const mine = [];
  let skippedIsenmouthe = 0;
  for (const e of allPlatformCalls) {
    if (e.tag.startsWith('isenmouthe:')) { skippedIsenmouthe++; continue; }
    const prefix = e.tag.slice(0, e.tag.indexOf(':'));
    if (!TASK5_PREFIXES.includes(prefix)) continue;
    mine.push(e);
    byPrefix[prefix]++;
    physics[e.method](...e.args);
  }

  const cwBatch = makeBatch(sub.causeways, 220, 'Mordor Causeway Platforms');
  const spikeItems = [];
  const spikeMat = mat('iron');
  const addRampSlabVisual = (w, thick, A, B, right, up, f, matl, castShadow = true) => {
    const mid = A.clone().add(B).multiplyScalar(0.5).addScaledVector(up, -thick / 2);
    const m = new THREE.Matrix4().makeBasis(right, up, f);
    m.setPosition(mid);
    cwBatch.put(cachedBox(w, thick, A.distanceTo(B)), matl, m, { castShadow, receiveShadow: true });
  };

  for (const e of mine) {
    const prefix = e.tag.slice(0, e.tag.indexOf(':'));
    const kind = e.tag.slice(e.tag.indexOf(':') + 1);
    if (e.method === 'addRamp') {
      const [x, z, w, len, y0, y1, rotY = 0] = e.args;
      const sx = Math.sin(rotY), cz = Math.cos(rotY);
      const A = new THREE.Vector3(x - (len / 2) * sx, y0, z - (len / 2) * cz);
      const B = new THREE.Vector3(x + (len / 2) * sx, y1, z + (len / 2) * cz);
      const f = B.clone().sub(A);
      const L3 = f.length();
      f.normalize();
      const right = new THREE.Vector3(0, 1, 0).cross(f).normalize();
      const up = f.clone().cross(right).normalize();

      let deckMat = mat('basalt');
      let thick = 0.7;
      if (prefix === 'baradCauseway') { deckMat = mat('darkIron'); thick = 0.55; }
      else if (prefix === 'cirithStairs' || prefix === 'cirithReturn') { deckMat = mat('ashStone'); thick = 0.7; }
      else if (prefix === 'whiteBridge') { deckMat = mat('paleBridge'); thick = 0.75; }
      else if (prefix === 'nurnenOverlookRamp') { deckMat = mat('basalt'); thick = 0.7; }
      addRampSlabVisual(w, thick, A, B, right, up, f, deckMat, true);

      // Iron side trim bands along deck edges (below top plane so walkway never blocked).
      if (prefix === 'doorCauseway' || prefix === 'baradCauseway') {
        for (const side of [-1, 1]) {
          const off = right.clone().multiplyScalar(side * (w / 2 - 0.12)).addScaledVector(up, -0.12);
          const p0 = A.clone().add(off), p1 = B.clone().add(off);
          const m = new THREE.Matrix4().makeBasis(right, up, f);
          m.setPosition(p0.clone().add(p1).multiplyScalar(0.5));
          cwBatch.put(cachedBox(0.22, 0.24, L3), prefix === 'baradCauseway' ? mat('rustIron') : mat('iron'), m, { castShadow: false });
        }
      }

      if (prefix === 'cirithStairs' || prefix === 'cirithReturn') {
        const horizStep = 0.7;
        const nSteps = Math.max(1, Math.floor(len / horizStep));
        for (let i = 1; i < nSteps; i++) {
          const t = i / nSteps;
          const p = A.clone().lerp(B, t).addScaledVector(up, -0.045);
          const m = new THREE.Matrix4().makeBasis(right, up, f);
          m.setPosition(p);
          cwBatch.put(cachedBox(w * 0.96, 0.05, 0.42), mat('ashStone'), m, { castShadow: false });
        }
      }

      if (prefix === 'baradCauseway' || prefix === 'doorCauseway') {
        const nPiers = Math.max(1, Math.floor(len / 10));
        for (let i = 1; i <= nPiers; i++) {
          const t = i / (nPiers + 1);
          const p = A.clone().lerp(B, t);
          const ground = groundAt(p.x, p.z) - 2;
          const underY = p.y - thick - 0.15;
          const pierH = underY - ground;
          if (pierH > 1.5) {
            putBox(cwBatch, 1.8, pierH, 1.8, mat('basalt'), p.x, ground + pierH / 2, p.z, 0, false);
            if (prefix === 'baradCauseway') {
              // Iron cross-ribs under spiked bridge deck.
              putBox(cwBatch, w + 0.8, 0.4, 0.5, mat('rustIron'), p.x, p.y - thick - 0.25, p.z, rotY, false);
            }
          }
        }
        // Dark iron ribs and cross-bracing under Barad bridge.
        if (prefix === 'baradCauseway') {
          const nRibs = Math.max(2, Math.floor(L3 / 4));
          for (let i = 0; i <= nRibs; i++) {
            const p = A.clone().lerp(B, i / nRibs).addScaledVector(up, -thick - 0.2);
            const m = new THREE.Matrix4().makeBasis(right, up, f);
            m.setPosition(p);
            cwBatch.put(cachedBox(w + 0.5, 0.35, 0.32), mat('rustIron'), m, { castShadow: false });
          }
          // Iconic outer edge spikes (instanced, outside curbs, zero colliders).
          const nSp = Math.max(2, Math.floor(len / 1.4));
          for (let i = 0; i <= nSp; i++) {
            const p = A.clone().lerp(B, i / nSp);
            for (const side of [-1, 1]) {
              const sp = p.clone().addScaledVector(right, side * (w / 2 + 0.62)).addScaledVector(up, -0.1);
              spikeItems.push({
                part: 'spike', x: sp.x, y: sp.y, z: sp.z,
                ry: rotY, rz: side * -0.42, sx: 1.0, sy: 1.15, sz: 1.0,
              });
            }
          }
        }
      }
    } else if (e.method === 'addPlatformCircle') {
      const [x, y, z, r] = e.args;
      const mCirc = prefix === 'whiteBridge' ? mat('paleBridge') : (prefix === 'cirithStairs' || prefix === 'cirithReturn' ? mat('ashStone') : mat('basalt'));
      cwBatch.put(cachedCyl(r, r * 1.03, 0.9, 20), mCirc, compose(x, y - 0.45, z), { castShadow: true, receiveShadow: true });
      const rimGeo = new THREE.TorusGeometry(Math.max(0.2, r - 0.2), 0.12, 5, 28);
      rimGeo.rotateX(Math.PI / 2);
      cwBatch.put(rimGeo, mat('iron'), compose(x, y - 0.1, z), { castShadow: false, receiveShadow: true });
    } else if (e.method === 'addPlatformRect') {
      const [x, y, z, w, d, rotY = 0] = e.args;
      putBox(cwBatch, w, 1.1, d, prefix === 'whiteBridge' ? mat('paleBridge') : mat('basalt'), x, y - 0.55, z, rotY, true);
      if (prefix === 'whiteBridge') {
        // Carved pale stringcourse lines below deck top.
        for (const side of [-1, 1]) {
          const ox = Math.cos(rotY) * side * (w / 2 + 0.08), oz = -Math.sin(rotY) * side * (w / 2 + 0.08);
          putBox(cwBatch, 0.16, 0.35, d, mat('morgulStone'), x + ox, y - 0.32, z + oz, rotY, false);
        }
      }
    } else if (e.method === 'addBox') {
      const [x, y0, z, w, h, d, rotY = 0] = e.args;
      const curbMat = prefix === 'whiteBridge' ? mat('paleBridge') : (prefix === 'cirithStairs' || prefix === 'cirithReturn' ? mat('ashStone') : mat('basalt'));
      putBox(cwBatch, w, h, d, curbMat, x, y0 + h / 2, z, rotY, true);
      const capMat = prefix === 'whiteBridge' ? mat('morgulStone') : mat('iron');
      putBox(cwBatch, w + 0.06, 0.12, d * 0.98, capMat, x, y0 + h - 0.06, z, rotY, false);
    }
  }
  // Door causeway decorative brazier posts outside curbs at sampled vertices (one side, no colliders).
  for (let i = 1; i < DOOR_CAUSEWAY_PTS.length; i += 3) {
    const p = DOOR_CAUSEWAY_PTS[i], prev = DOOR_CAUSEWAY_PTS[i - 1];
    const dx = p[0] - prev[0], dz = p[1] - prev[1], L = Math.hypot(dx, dz) || 1;
    const nx = dz / L, nz = -dx / L;
    const bx = p[0] + nx * -5.6, bz = p[1] + nz * -5.6;
    if (!clearOfCauseways(bx, bz, 0.3, 'doorCauseway:curb')) continue;
    const by = groundAt(bx, bz);
    if (by < p[2] - 8) continue;
    putBox(cwBatch, 0.4, 5.5, 0.4, mat('iron'), bx, p[2] + 2.2, bz, 0, false);
    putBox(cwBatch, 0.85, 0.45, 0.85, mat('emberGlow'), bx, p[2] + 5.1, bz, 0, false);
  }

  if (spikeItems.length) {
    buildInstancedBuckets(sub.causeways, {
      spike: { geometry: spikeGeo, material: spikeMat, castShadow: false, receiveShadow: false },
    }, spikeItems, { cellSize: 220 });
  }

  // Gate mechanism wheel detail on Barad causeway top (10333 / 79007 wheel homage, visual only).
  {
    const wg = new THREE.Group();
    wg.position.set(BARAD_CAUSEWAY_PTS[12][0] + 6.2, BARAD_CAUSEWAY_PTS[12][2] + 2.0, BARAD_CAUSEWAY_PTS[12][1] + 3.5);
    const torus = new THREE.Mesh(new THREE.TorusGeometry(1.8, 0.22, 6, 16), mat('iron'));
    wg.add(torus);
    for (let i = 0; i < 4; i++) {
      const spoke = new THREE.Mesh(cachedBox(0.18, 3.4, 0.18), mat('rustIron'));
      spoke.rotation.z = (i * Math.PI) / 4;
      wg.add(spoke);
    }
    sub.causeways.add(wg);
  }

  // ---------------------------------------------------------------------------
  // 2. Sammath Naur: door facade, enclosing tunnel, 16-sided chamber, bridge, POIs.
  //    Orodruin crater lava disc and chasm lava ribbon are owned by Task 3.
  // ---------------------------------------------------------------------------
  const sammathGroup = sub.sammath;
  const samBatch = makeBatch(sammathGroup, 90, 'Sammath Naur Interior');
  const { inX, inZ, perpX, perpZ, floorY } = SAMMATH;
  const rotB = Math.atan2(inX, inZ);

  const samWorld = (s, perpOff) => [
    SAMMATH.doorX + inX * s + perpX * perpOff,
    SAMMATH.doorZ + inZ * s + perpZ * perpOff,
  ];
  const localBox = (s, perpOff, y0, wPerp, h, dIn, material, collide = true, batch = samBatch) => {
    const [wx, wz] = samWorld(s, perpOff);
    if (collide) addBoxCol(wx, y0, wz, wPerp, h, dIn, rotB);
    batch.put(cachedBox(wPerp, h, dIn), material, compose(wx, y0 + h / 2, wz, rotB), { castShadow: true, receiveShadow: true });
    return { wx, wz };
  };

  // Door facade jambs and lintel at threshold s=0.
  for (const side of [-1, 1]) {
    localBox(0, side * 5.3, floorY - 2, 2.4, 11, 3.2, mat('basalt'), true);
    // Iron arch trim on jamb outer face and carved vertical iron ribs.
    localBox(-0.2, side * 4.08, floorY + 0.5, 0.22, 7.0, 0.6, mat('iron'), false);
    localBox(0, side * 6.7, floorY - 1, 1.4, 15, 5.0, mat('darkRock'), false);
  }
  localBox(0, 0, floorY + 7.4, 14, 4.2, 3.6, mat('obsidian'), true);
  // Front Eye / flame relief on lintel (s=-1.86, above y=floorY+8 so never in walk lane).
  {
    const [ex, ez] = samWorld(-1.86, 0);
    putBox(samBatch, 3.2, 0.5, 0.14, mat('emberGlow'), ex, floorY + 9.3, ez, rotB, false, 0, 0.42);
    putBox(samBatch, 3.2, 0.5, 0.14, mat('emberGlow'), ex, floorY + 9.3, ez, rotB, false, 0, -0.42);
    localBox(-1.86, 0, floorY + 8.5, 0.45, 1.6, 0.14, localMats.pupil, false);
    for (const side of [-1, 1]) {
      localBox(-1.85, side * 5.3, floorY + 3.5, 1.2, 4.5, 0.16, mat('rustIron'), false);
    }
  }
  // Exterior iron brazier bowls beside door (outside door apron core, no colliders).
  for (const side of [-1, 1]) {
    const [bx, bz] = samWorld(-4.5, side * 7.8);
    addBrazier(sammathGroup, samBatch, bx, groundAt(bx, bz), bz, 1.15, true, 0xff7b26);
  }

  // Tunnel side walls (stop before chamber wall ring; overlap 0.4m per segment).
  for (const sCenter of [2.0, 6.8, 11.6, 16.4, 20.0]) {
    for (const side of [-1, 1]) {
      localBox(sCenter, side * 4.9, floorY - 1, 2.2, 10.5, 5.2, sCenter < 12 ? mat('darkRock') : mat('basalt'), true);
      // Outer rock cladding outside wall colliders (embeds into cone trench banks).
      localBox(sCenter, side * 7.6, floorY - 1, 3.2, 12.0, 5.6, mat('darkRock'), false);
    }
  }
  // Tunnel ceiling slabs: bottom at floorY+7.5, overlapping, sealed to chamber jamb lintel.
  for (const sCenter of [1.5, 5.7, 9.9, 14.1, 18.3]) {
    localBox(sCenter, 0, floorY + 7.5, 14, 2.5, 5.4, mat('darkRock'), true);
  }
  // Mountain roof hood above ceiling colliders (covers open geo trench from bird view; s>=-2 only).
  for (const sCenter of [-0.5, 5.5, 11.5, 17.5]) {
    localBox(sCenter, 0, floorY + 10.0, 19.5, 6.5, 6.8, mat('darkRock'), false);
    localBox(sCenter, 0, floorY + 16.5, 13.5, 4.0, 5.5, mat('basalt'), false);
  }
  // Tunnel rib arches and wall magma veins (within 0.08m of wall face, behind camera pad plane).
  for (const sRib of [3, 8, 13, 18]) {
    for (const side of [-1, 1]) {
      localBox(sRib, side * 3.76, floorY, 0.12, 7.3, 0.32, mat('iron'), false);
      localBox(sRib, side * 3.73, floorY + 6.5, 0.14, 0.9, 0.34, mat('iron'), false);
    }
  }
  for (const side of [-1, 1]) {
    for (const sVein of [3.4, 7.2, 11.0, 14.8, 18.0]) {
      const hV = 3.6 + (sVein % 2.3);
      localBox(sVein, side * 3.76, floorY + 0.8, 0.08, hV, 0.2, mat('lavaCrack'), false);
      localBox(sVein + 0.35 * side, side * 3.76, floorY + 0.8 + hV, 0.08, 0.16, 0.85, mat('emberGlow'), false);
      localBox(sVein + 0.7 * side, side * 3.76, floorY + 1.2 + hV * 0.5, 0.08, hV * 0.6, 0.14, mat('emberGlow'), false);
    }
  }

  // 16-segment polygon chamber walls: k=0 omitted for tunnel mouth, aligned with -in axis.
  {
    const Rv = 22.4, N = 16;
    const aOffset = Math.atan2(-inZ, -inX) - Math.PI / N;
    for (let k = 0; k < N; k++) {
      if (k === 0) continue;
      const a0 = aOffset + (k * 2 * Math.PI) / N;
      const a1 = aOffset + ((k + 1) * 2 * Math.PI) / N;
      const x0 = SAMMATH.chamberX + Math.cos(a0) * Rv, z0 = SAMMATH.chamberZ + Math.sin(a0) * Rv;
      const x1 = SAMMATH.chamberX + Math.cos(a1) * Rv, z1 = SAMMATH.chamberZ + Math.sin(a1) * Rv;
      const mx = (x0 + x1) / 2, mz = (z0 + z1) / 2;
      const dx = x1 - x0, dz = z1 - z0, Lc = Math.hypot(dx, dz);
      const rotSeg = Math.atan2(dx / Lc, dz / Lc);
      addBoxCol(mx, floorY - 1, mz, 2.4, 18, Lc + 1.6, rotSeg);
      samBatch.put(cachedBox(2.4, 18, Lc + 1.6), k % 2 === 0 ? mat('darkRock') : mat('basalt'), compose(mx, floorY + 8, mz, rotSeg), { castShadow: true, receiveShadow: true });
      // Battlement/rock crown above wall top outside vault.
      samBatch.put(cachedBox(3.4, 4.5, Lc + 1.0), mat('darkRock'), compose(mx, floorY + 19.2, mz, rotSeg), { castShadow: true, receiveShadow: true });

      // Inward unit normal from midpoint toward chamber center.
      let nx = SAMMATH.chamberX - mx, nz = SAMMATH.chamberZ - mz;
      const nl = Math.hypot(nx, nz) || 1;
      nx /= nl; nz /= nl;
      const offIn = 1.2 - 0.04; // 0.04m proud of inner face (camera pad keeps 0.32m away).
      // Vertical glowing magma veins + horizontal fissure jogs on inner wall face.
      const tangentX = dx / Lc, tangentZ = dz / Lc;
      for (const along of [-Lc * 0.22, Lc * 0.18]) {
        const vx = mx + nx * offIn + tangentX * along;
        const vz = mz + nz * offIn + tangentZ * along;
        const hVein = 6.5 + ((k * 7 + along) % 5);
        putBox(samBatch, 0.08, hVein, 0.24, mat('lavaCrack'), vx, floorY + 1.2 + hVein / 2, vz, rotSeg, false);
        putBox(samBatch, 0.08, 0.18, 1.5, mat('emberGlow'), vx + tangentX * 0.6, floorY + 1.2 + hVein * 0.65, vz + tangentZ * 0.6, rotSeg, false);
        putBox(samBatch, 0.08, 2.6, 0.16, mat('emberGlow'), vx + tangentX * 1.2, floorY + 2.5 + hVein * 0.65, vz + tangentZ * 1.2, rotSeg, false);
      }
      // Wall sconce iron ring / brazier brackets high on chamber walls (visual, near wall).
      if (k % 2 === 0) {
        const bx = mx + nx * 0.55, bz = mz + nz * 0.55;
        putBox(samBatch, 0.9, 0.6, 0.9, mat('iron'), bx, floorY + 5.2, bz, rotSeg, false);
        putBox(samBatch, 0.7, 0.4, 0.7, mat('emberGlow'), bx + nx * 0.2, floorY + 5.7, bz + nz * 0.2, rotSeg, false);
      }
    }

    // Two jamb fillers at chamber mouth closing omitted chord ends around tunnel axis.
    for (const side of [-1, 1]) {
      localBox(22.0, side * 3.85, floorY - 1, 1.3, 8.5, 4.2, mat('basalt'), true);
    }
    localBox(22.0, 0, floorY + 7.5, 13, 4.5, 4.2, mat('darkRock'), true);

    // Flat sealed vault ceiling slab bottom at floorY+15.2.
    addBoxCol(SAMMATH.chamberX, floorY + 15.2, SAMMATH.chamberZ, 48, 3, 48);
    samBatch.put(cachedBox(48, 3, 48), mat('darkRock'), compose(SAMMATH.chamberX, floorY + 15.2 + 1.5, SAMMATH.chamberZ), { castShadow: true, receiveShadow: true });
    // Exterior rock mound over chamber vault (above collider ceiling).
    samBatch.put(cachedCyl(25, 33, 12, 16), mat('darkRock'), compose(SAMMATH.chamberX, floorY + 24.2, SAMMATH.chamberZ), { castShadow: true, receiveShadow: true });
    // Glowing ceiling fissure lines flush on ceiling bottom plane (y = floorY+15.2).
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2 + 0.2;
      const r0 = 3.5 + (i % 3), r1 = 16.5;
      const x0 = SAMMATH.chamberX + Math.cos(a) * r0, z0 = SAMMATH.chamberZ + Math.sin(a) * r0;
      const x1 = SAMMATH.chamberX + Math.cos(a + 0.12) * r1, z1 = SAMMATH.chamberZ + Math.sin(a + 0.12) * r1;
      putBeam(samBatch, i % 2 ? mat('lavaCrack') : mat('emberGlow'), x0, floorY + 15.16, z0, x1, floorY + 15.16, z1, 0.04, 0.22, false);
    }
  }

  // Sammath stone bridge over chasm: physics once, exact deck top floorY, no curb colliders.
  physics.addPlatformRect(
    SAMMATH.bridgeCenterX, SAMMATH.floorY, SAMMATH.bridgeCenterZ,
    2 * SAMMATH.bridgeHalfW, SAMMATH.bridgeLen, SAMMATH.bridgeRotY,
  );
  const sammathBridgeAdded = true;
  putBox(samBatch, 2 * SAMMATH.bridgeHalfW, 1.3, SAMMATH.bridgeLen, mat('obsidian'), SAMMATH.bridgeCenterX, SAMMATH.floorY - 0.65, SAMMATH.bridgeCenterZ, SAMMATH.bridgeRotY, true);
  // Edge rib mouldings below top plane.
  for (const side of [-1, 1]) {
    const [rx, rz] = [
      SAMMATH.bridgeCenterX + perpX * side * (SAMMATH.bridgeHalfW - 0.15),
      SAMMATH.bridgeCenterZ + perpZ * side * (SAMMATH.bridgeHalfW - 0.15),
    ];
    putBox(samBatch, 0.3, 0.45, SAMMATH.bridgeLen, mat('rustIron'), rx, SAMMATH.floorY - 0.35, rz, SAMMATH.bridgeRotY, false);
    // Low 0.22m visual curb lip (no collider).
    const [cx, cz] = [
      SAMMATH.bridgeCenterX + perpX * side * (SAMMATH.bridgeHalfW - 0.12),
      SAMMATH.bridgeCenterZ + perpZ * side * (SAMMATH.bridgeHalfW - 0.12),
    ];
    putBox(samBatch, 0.22, 0.22, SAMMATH.bridgeLen, mat('basalt'), cx, SAMMATH.floorY + 0.11, cz, SAMMATH.bridgeRotY, false);
    // Pointed support arch ribs descending from underside into chasm above lava.
    const [ax0, az0] = samWorld(SAMMATH.chasmS - 6.5, side * 1.55);
    const [axm, azm] = samWorld(SAMMATH.chasmS, side * 1.55);
    const [ax1, az1] = samWorld(SAMMATH.chasmS + 6.5, side * 1.55);
    putBeam(samBatch, mat('darkRock'), ax0, floorY - 1.1, az0, axm, SAMMATH.lavaY + 2.4, azm, 1.1, 0.9, false);
    putBeam(samBatch, mat('darkRock'), axm, SAMMATH.lavaY + 2.4, azm, ax1, floorY - 1.1, az1, 1.1, 0.9, false);
  }
  // Bank braziers on solid carved chamber floor at bridge near end (s=39, perpOff ±3.2).
  for (const side of [-1, 1]) {
    const [bx, bz] = samWorld(39, side * 3.2);
    addBrazier(sammathGroup, samBatch, bx, groundAt(bx, bz), bz, 1.25, false);
  }

  // Rock walls of the fissure stay natural carved rock; add ground-conforming magma veins hugging slopes & lips.
  for (const side of [-1, 1]) {
    for (let v = 0; v < 12; v++) {
      const offP = -16.2 + v * 2.9 + (side > 0 ? 0.7 : -0.4);
      if (Math.abs(offP) < SAMMATH.bridgeHalfW + 1.1) continue;
      const veinSteps = 6;
      for (let s = 0; s < veinSteps; s++) {
        const t0 = s / veinSteps, t1 = (s + 1) / veinSteps;
        const uA = side * (4.05 - 2.85 * t0), uB = side * (4.05 - 2.85 * t1);
        const [ax, az] = [SAMMATH.chasmX + inX * uA + perpX * offP, SAMMATH.chasmZ + inZ * uA + perpZ * offP];
        const [bx, bz] = [SAMMATH.chasmX + inX * uB + perpX * (offP + 0.35), SAMMATH.chasmZ + inZ * uB + perpZ * (offP + 0.35)];
        putBeam(samBatch, v % 3 === 0 ? mat('emberGlow') : localMats.magmaSeam, ax, groundAt(ax, az) + 0.05, az, bx, groundAt(bx, bz) + 0.05, bz, 0.018, v % 3 === 0 ? 0.09 : 0.11, false);
      }
    }
    // Short ground-hugging rim fissures radiating onto the bank outside the bridge width.
    for (let k = 0; k < 6; k++) {
      const offP = -15.5 + k * 6.1 + (side > 0 ? 1.3 : -0.6);
      if (Math.abs(offP) < SAMMATH.bridgeHalfW + 1.6) continue;
      const pts = [];
      for (let q = 0; q <= 4; q++) {
        const uIn = side * (4.5 + q * 0.95);
        const uP = offP + (q % 2 ? 0.24 : -0.18) * (side > 0 ? 1 : -1);
        const px = SAMMATH.chasmX + inX * uIn + perpX * uP, pz = SAMMATH.chasmZ + inZ * uIn + perpZ * uP;
        pts.push([px, pz]);
      }
      for (let q = 0; q < pts.length - 1; q++) {
        const [ax, az] = pts[q], [bx, bz] = pts[q + 1];
        putBeam(samBatch, localMats.magmaSeam, ax, groundAt(ax, az) + 0.02, az, bx, groundAt(bx, bz) + 0.02, bz, 0.018, 0.16, false);
      }
    }
  }

  // Precipice viewing disc flush on solid chamber floor + Cracks of Doom POI.
  putBox(samBatch, 4.6, 0.08, 4.6, mat('obsidian'), SAMMATH.precipiceX, floorY + 0.0, SAMMATH.precipiceZ, SAMMATH.bridgeRotY, false);
  samBatch.put(cachedCyl(2.9, 3.2, 0.06, 24), mat('obsidian'), compose(SAMMATH.precipiceX, floorY + 0.01, SAMMATH.precipiceZ), { castShadow: false });

  const poi = (id, kind, x, y, z, radius, label, action, extra = {}) => {
    const obj = { id, kind, pos: new THREE.Vector3(x, y, z), radius, yTol: 6, label, action, ...extra };
    interactables.push(obj);
    return obj;
  };

  poi(
    'cracks_of_doom', 'mordor_lore', SAMMATH.precipiceX, floorY + 1.0, SAMMATH.precipiceZ, 5.5,
    'Behold the Cracks of Doom · 查看末日裂隙',
    () => ({
      tengwar: 'Orodruin',
      title: 'The Cracks of Doom',
      sub: '末日裂隙 · 萨马斯瑙尔之心',
      lore: 'Sammath Naur holds the fiery fissure where the One Ring was forged — and the only place it can be unmade. (Book cave fissure + film precipice over the lava cauldron; hybrid reconstruction.)（萨马斯瑙尔内魔戒锻造与唯一能销毁它的火焰裂隙；洞窟裂隙与熔岩深渊断桥为书影融合的重建布局。）',
      variant: 'mordor',
    }),
    { sourceNote: 'Book LotR VI.3; Peter Jackson ROTK (2003); hybrid reconstruction.' },
  );

  // Six Sammath interior light candidates along tunnel and bridge/chasm.
  for (const s of [4, 13, 22, 33, 47, 55]) {
    const [lx, lz] = samWorld(s, 0);
    addLightCand(lx, floorY + 3.2, lz, 0xff7b30, 26, 55);
  }

  // Orodruin crater-rim viewing terrace flush on exact rim ground.
  {
    const gx = 1126.7494, gz = 1401.7254, gy = groundAt(gx, gz);
    addPlatCirc(gx, gy, gz, 9.0);
    samBatch.put(cachedCyl(9.0, 9.5, 1.0, 28), mat('basalt'), compose(gx, gy - 0.5, gz), { castShadow: false, receiveShadow: true });
    const aAway = Math.atan2(gz - ORODRUIN.z, gx - ORODRUIN.x);
    for (let i = -5; i <= 5; i++) {
      const a = aAway + i * 0.19;
      const px = gx + Math.cos(a) * 8.55, pz = gz + Math.sin(a) * 8.55;
      const ry = Math.atan2(-Math.sin(a), Math.cos(a));
      putBox(samBatch, 0.85, 0.75 + (i % 2 === 0 ? 0.2 : 0), 1.8, mat('darkRock'), px, gy + 0.38, pz, ry, false);
    }
    poi(
      'orodruin_crater_poi', 'mordor_lore', gx, gy + 1.0, gz, 6,
      'Gaze into Mount Doom · 俯瞰末日火山口',
      () => ({
        tengwar: 'Orodruin',
        title: 'The Fiery Chasm of Orodruin',
        sub: '末日山火山口 · 纳乌鲁赫伊德与鲁阿佩胡',
        lore: 'Orodruin’s summit crater opens over a lake of magma at 323m elevation. On screen Mount Doom’s distant cone combined Ngauruhoe’s volcanic silhouette with Ruapehu’s slopes; book and film imagery merge in this rim lookout.（欧洛都因山口俯瞰熔岩湖；电影中山体远景融合瑙鲁赫伊火山锥与鲁阿佩胡山坡取景。）',
        variant: 'mordor',
      }),
      { sourceNote: 'LotR VI.3; Peter Jackson film location notes (Ngauruhoe / Ruapehu).' },
    );
  }

  // ---------------------------------------------------------------------------
  // 3. Barad-dur exterior (Section A) and ground-floor interior complex (Section B).
  // ---------------------------------------------------------------------------
  const bBase = makeBatch(sub.baradBase, 110, 'Barad-dur Base & Halls');
  const bTower = makeBatch(sub.baradTower, 220, 'Barad-dur Tower & Crown');
  const BX = BARAD_DUR.x, BZ = BARAD_DUR.z, GY = BARAD_DUR.groundY;
  const Y_FLOOR = 128.2, Y_CEIL = 141.5;

  let extraBatchMeshes = 0, extraTriangles = 0;
  const buildImmediateBatch = (b, parent, name) => {
    const out = b.build({ name, parent });
    extraBatchMeshes += out.stats.meshCount;
    extraTriangles += out.stats.triangles;
    return out;
  };

  const obbClearOfRect = (cx, cz, w, d, rotY, rx0, rz0, rx1, rz1, margin = 0) => {
    const hw = w / 2, hd = d / 2, c = Math.cos(rotY), s = Math.sin(rotY);
    const toW = (lx, lz) => [cx + lx * c + lz * s, cz - lx * s + lz * c];
    const samples = [];
    for (let i = 0; i <= 6; i++) {
      const t = -1 + (i / 3);
      samples.push(toW(t * hw, -hd), toW(t * hw, hd), toW(-hw, t * hd), toW(hw, t * hd));
    }
    samples.push([cx, cz]);
    for (const [px, pz] of samples) {
      if (px > rx0 - margin && px < rx1 + margin && pz > rz0 - margin && pz < rz1 + margin) return false;
    }
    return true;
  };
  const inWestCorridor = (x, z) => x >= 1215 && x <= 1278 && z >= 1234 && z <= 1276;

  // 1. Stepped octagonal/battered plinth rings with open west approach corridor.
  const plinthRings = [
    { R: 88, top: 137, segs: 28 },
    { R: 76, top: 141, segs: 28 },
    { R: 66, top: 146, segs: 24 },
  ];
  for (const ring of plinthRings) {
    for (let k = 0; k < ring.segs; k++) {
      const a0 = (k / ring.segs) * Math.PI * 2, a1 = ((k + 1) / ring.segs) * Math.PI * 2;
      const x0 = BX + Math.cos(a0) * ring.R, z0 = BZ + Math.sin(a0) * ring.R;
      const x1 = BX + Math.cos(a1) * ring.R, z1 = BZ + Math.sin(a1) * ring.R;
      const mx = (x0 + x1) / 2, mz = (z0 + z1) / 2;
      const dx = x1 - x0, dz = z1 - z0, Lc = Math.hypot(dx, dz);
      const rotSeg = Math.atan2(dx / Lc, dz / Lc);
      if (inWestCorridor(mx, mz) || Math.abs(angleDiff((a0 + a1) / 2, Math.PI)) < 0.24) continue;
      if (!obbClearOfRect(mx, mz, 5.5, Lc + 1, rotSeg, 1270, 1204.4, 1384, 1305.6, 2)) continue;
      if (overlapsCauseway(mx, mz, Lc * 0.5 + 4)) continue;
      const h = ring.top - (GY - 2);
      const wallMat = ring.R === 66 ? mat('darkRock') : (k % 3 === 0 ? mat('basalt') : mat('darkRock'));
      putBox(bBase, 5.0, h, Lc + 1.2, wallMat, mx, GY - 2 + h / 2, mz, rotSeg, true);
      if (obbClearOfRect(mx, mz, 5.0, Lc + 1.2, rotSeg, 1264, 1198, 1390, 1311, 0) && trailClearanceAt(mx, mz).d > 8) {
        addBoxCol(mx, GY - 1, mz, 5.0, ring.top - GY + 1, Lc + 1.2, rotSeg);
      }
      // Warm rust / sienna OSL rock band and lava-lit lower trim.
      if (k % 2 === 0) {
        putBox(bBase, 0.4, 3.2, Lc * 0.6, mat('rustIron'), mx + Math.cos((a0 + a1) / 2) * 2.6, GY + 1.6, mz + Math.sin((a0 + a1) / 2) * 2.6, rotSeg, false);
      }
    }
  }

  // Lava channels / glowing magma cracks on outer plinth rock (purely visual, off roads).
  for (let i = 0; i < 36; i++) {
    const a = (i / 36) * Math.PI * 2 + 0.04;
    if (Math.abs(angleDiff(a, Math.PI)) < 0.26) continue;
    const r0 = 92, r1 = 106;
    const x0 = BX + Math.cos(a) * r0, z0 = BZ + Math.sin(a) * r0;
    const x1 = BX + Math.cos(a + 0.03) * r1, z1 = BZ + Math.sin(a + 0.03) * r1;
    if (overlapsCauseway(x0, z0, 3) || overlapsCauseway(x1, z1, 3) || trailClearanceAt(x1, z1).d < 8) continue;
    // Ground-conforming segmented magma vein so it hugs sloping rock instead of floating as a rigid bar.
    const segs = 8;
    for (let s = 0; s < segs; s++) {
      const t0 = s / segs, t1 = (s + 1) / segs;
      const sx0 = x0 + (x1 - x0) * t0, sz0 = z0 + (z1 - z0) * t0;
      const sx1 = x0 + (x1 - x0) * t1, sz1 = z0 + (z1 - z0) * t1;
      putBeam(bBase, i % 3 === 0 ? mat('emberGlow') : localMats.magmaSeam, sx0, groundAt(sx0, sz0) + 0.025, sz0, sx1, groundAt(sx1, sz1) + 0.025, sz1, 0.025, 0.24, false);
    }
  }
  for (const a of [0.35, 1.15, 2.05, 3.95, 4.85, 5.65]) {
    const lx = BX + Math.cos(a) * 96, lz = BZ + Math.sin(a) * 96;
    if (trailClearanceAt(lx, lz).d > 8) addLightCand(lx, groundAt(lx, lz) + 3, lz, 0xff6a24, 22, 72);
  }

  // Splayed black claw buttresses arching above hall roof when crossing room envelope.
  for (let k = 0; k < 16; k++) {
    const a = (k / 16) * Math.PI * 2 + 0.1;
    if (Math.abs(angleDiff(a, Math.PI)) < 0.24) continue;
    const pts = [];
    for (let i = 0; i <= 7; i++) {
      const t = i / 7;
      const r = 24 + 46 * t;
      let y = 154 - 26 * t * t;
      const px = BX + Math.cos(a) * r, pz = BZ + Math.sin(a) * r;
      if (obbClearOfRect(px, pz, 4, 4, 0, 1270, 1204, 1384, 1306, 3) === false && y < 146) y = 146;
      pts.push([px, y, pz]);
    }
    for (let i = 0; i < pts.length - 1; i++) {
      const p0 = pts[i], p1 = pts[i + 1];
      const thick = 3.6 - i * 0.32;
      putBeam(bBase, i < 2 ? mat('darkIron') : mat('obsidian'), p0[0], p0[1], p0[2], p1[0], p1[1], p1[2], thick, thick * 0.75, true);
    }
    const foot = pts[pts.length - 1];
    const fx = foot[0] + Math.cos(a) * 3, fz = foot[2] + Math.sin(a) * 3;
    if (!inWestCorridor(fx, fz) && obbClearOfRect(fx, fz, 5, 5, 0, 1270, 1204, 1384, 1306, 5) && !overlapsCauseway(fx, fz, 7) && trailClearanceAt(fx, fz).d > 7) {
      addBoxCol(fx, GY - 1, fz, 4.5, 13, 4.5, a);
      putBox(bBase, 4.5, 13, 4.5, mat('darkRock'), fx, GY + 5.5, fz, a, true);
    }
  }

  // Concentric bastion wall rings ("wall upon wall, battlement upon battlement").
  const bastionRings = [
    { R: 96, top: 150, n: 36 },
    { R: 78, top: 162, n: 30 },
  ];
  for (const ring of bastionRings) {
    for (let k = 0; k < ring.n; k++) {
      const a0 = (k / ring.n) * Math.PI * 2, a1 = ((k + 1) / ring.n) * Math.PI * 2;
      const am = (a0 + a1) / 2;
      if (Math.abs(angleDiff(am, Math.PI)) < 0.22) continue;
      const x0 = BX + Math.cos(a0) * ring.R, z0 = BZ + Math.sin(a0) * ring.R;
      const x1 = BX + Math.cos(a1) * ring.R, z1 = BZ + Math.sin(a1) * ring.R;
      const mx = (x0 + x1) / 2, mz = (z0 + z1) / 2;
      const dx = x1 - x0, dz = z1 - z0, Lc = Math.hypot(dx, dz);
      const rotSeg = Math.atan2(dx / Lc, dz / Lc);
      if (inWestCorridor(mx, mz) || !obbClearOfRect(mx, mz, 3.0, Lc + 0.8, rotSeg, 1266, 1200, 1388, 1310, 0)) continue;
      if (overlapsCauseway(mx, mz, Lc * 0.5 + 6)) continue;
      const h = ring.top - GY;
      putBox(bBase, 3.0, h, Lc + 0.9, k % 2 ? mat('obsidian') : mat('darkIron'), mx, GY + h / 2, mz, rotSeg, true);
      // Crenellations and iron wall-walk trim.
      for (let m = -1; m <= 1; m++) {
        const tx = mx + (dx / Lc) * m * (Lc * 0.3), tz = mz + (dz / Lc) * m * (Lc * 0.3);
        putBox(bBase, 3.2, 2.2, 2.2, mat('darkIron'), tx, ring.top + 1.1, tz, rotSeg, false);
      }
      if (k % 3 === 0) {
        const ox = mx + Math.cos(am) * 1.62, oz = mz + Math.sin(am) * 1.62;
        const bg = makeBannerGeo(4.4, 11);
        bBase.put(bg, mat('redEyeBanner'), compose(ox, ring.top - 7.5, oz, Math.atan2(Math.cos(am), Math.sin(am))), { castShadow: false, receiveShadow: true });
      }
    }
  }

  // Subordinate bastion towers outside room envelope and causeways.
  for (let k = 0; k < 12; k++) {
    const a = (k / 12) * Math.PI * 2 + 0.17;
    if (Math.abs(angleDiff(a, Math.PI)) < 0.28) continue;
    const rTower = k % 2 === 0 ? 88 : 80;
    const tx = BX + Math.cos(a) * rTower, tz = BZ + Math.sin(a) * rTower;
    if (inWestCorridor(tx, tz) || overlapsCauseway(tx, tz, 9)) continue;
    let nearTrail = false;
    for (const pts of Object.values(TRAIL_ROUTES)) if (distToPolyline(tx, tz, pts) < 13) nearTrail = true;
    if (nearTrail) continue;
    if (!obbClearOfRect(tx, tz, 12, 12, a, 1270, 1204, 1384, 1306, 5)) continue;
    const hTower = 34 + (k % 3) * 6;
    const topY = GY + hTower;
    addCylCol(tx, tz, 5.5, GY - 1, topY);
    bBase.put(cachedCyl(4.8, 5.5, hTower, 8), mat('obsidian'), compose(tx, GY + hTower / 2, tz, Math.PI / 8), { castShadow: true });
    bBase.put(cachedCyl(5.7, 5.3, 2.6, 8), mat('darkIron'), compose(tx, topY + 0.8, tz, Math.PI / 8), { castShadow: false });
    bBase.put(new THREE.ConeGeometry(4.6, 13, 8), mat('darkIron'), compose(tx, topY + 8, tz), { castShadow: true });
    for (let j = 0; j < 4; j++) {
      const sa = (j / 4) * Math.PI * 2 + a;
      const sx = tx + Math.cos(sa) * 5.1, sz = tz + Math.sin(sa) * 5.1;
      putBox(bBase, 0.5, 5.5, 0.4, mat('emberGlow'), sx, GY + hTower * 0.55, sz, Math.atan2(Math.cos(sa), Math.sin(sa)), false);
    }
  }

  // 8-stage tapering 12-sided needle spire starting cleanly above hall ceiling slab (y=144).
  {
    const rBots = [28, 25, 22, 19.5, 17, 14.5, 12, 10];
    const rTops = [25, 22, 19.5, 17, 14.5, 12, 10, 8.5];
    const stageH = (BARAD_DUR.crownY - 144) / 8;
    for (let sIdx = 0; sIdx < 8; sIdx++) {
      const y0 = 144 + sIdx * stageH, yMid = y0 + stageH / 2;
      const rB = rBots[sIdx], rT = rTops[sIdx];
      const shell = new THREE.CylinderGeometry(rT, rB, stageH, 12, 1, true);
      bTower.put(shell, sIdx % 2 ? mat('obsidian') : mat('darkIron'), compose(BX, yMid, BZ), { castShadow: true, receiveShadow: true });
      // Dark cap under collar so open-ended stage joints never show hollow interior.
      bTower.put(cachedCyl(rB + 0.4, rB + 0.4, 0.6, 12), mat('darkIron'), compose(BX, y0 + 0.3, BZ), { castShadow: false });
      bTower.put(cachedCyl(rT + 2.2, rT + 2.6, 3.2, 12), mat('iron'), compose(BX, y0 + stageH - 1.4, BZ), { castShadow: true });
      for (let j = 0; j < 12; j++) {
        const th = (j / 12) * Math.PI * 2;
        const rMid = (rB + rT) * 0.5 + 0.35;
        const rx = BX + Math.sin(th) * rMid, rz = BZ + Math.cos(th) * rMid;
        putBox(bTower, 1.15, stageH * 0.95, 1.7, mat('darkIron'), rx, yMid, rz, th, true);
        if (j % 2 === 0) {
          const wr = rMid + 0.92;
          const wx = BX + Math.sin(th) * wr, wz = BZ + Math.cos(th) * wr;
          putBox(bTower, 0.42, 8.5, 0.25, mat('emberGlow'), wx, yMid + (j % 4 === 0 ? 4 : -4), wz, th, false);
        }
      }
    }
    // Window of the Eye on upper west-facing spire face.
    const wStageY = 516;
    const wRad = 12.2;
    putBox(bTower, 3.6, 18, 1.2, mat('iron'), BX - wRad, wStageY, BZ, Math.PI / 2, false);
    putBox(bTower, 2.0, 15, 0.6, mat('emberGlow'), BX - wRad - 0.5, wStageY, BZ, Math.PI / 2, false);

    // Clustered secondary dark needle spires + flying iron ribs above hall roof.
    for (let k = 0; k < 12; k++) {
      const a = (k / 12) * Math.PI * 2 + 0.26;
      const rSub = 35 + (k % 3) * 6.5;
      const sx = BX + Math.cos(a) * rSub, sz = BZ + Math.sin(a) * rSub;
      const baseY = 143;
      const peakY = 225 + (k % 4) * 38;
      const bodyH = (peakY - baseY) * 0.72;
      bTower.put(cachedCyl(1.6, 4.6 - (k % 3) * 0.4, bodyH, 8), mat('obsidian'), compose(sx, baseY + bodyH / 2, sz), { castShadow: true });
      bTower.put(new THREE.ConeGeometry(2.2, (peakY - baseY) * 0.32, 8), mat('darkIron'), compose(sx, baseY + bodyH + (peakY - baseY) * 0.16, sz), { castShadow: true });
      // Lancet glow on secondary spire.
      putBox(bTower, 0.35, 5.5, 0.25, mat('emberGlow'), sx + Math.cos(a) * 4.3, baseY + 14, sz + Math.sin(a) * 4.3, Math.atan2(Math.cos(a), Math.sin(a)), false);
      // Sloping flying iron buttress rib to central shaft (well above y=144).
      putBeam(bTower, mat('darkIron'), sx, baseY + 18, sz, BX + Math.cos(a) * 23, baseY + 62 + (k % 3) * 12, BZ + Math.sin(a) * 23, 1.2, 1.5, true);
    }
  }

  // Iron crown, spear/blade merlons and two curved horn pinnacles flanking Eye.
  {
    const cy = BARAD_DUR.crownY;
    bTower.put(cachedCyl(12.5, 9.2, 14, 12), mat('darkIron'), compose(BX, cy + 4, BZ), { castShadow: true });
    bTower.put(cachedCyl(15.5, 11.8, 5, 12), mat('obsidian'), compose(BX, cy + 11, BZ), { castShadow: true });
    for (let i = 0; i < 72; i++) {
      const a = (i / 72) * Math.PI * 2;
      const r = i % 2 === 0 ? 14.8 : 12.4;
      const sx = BX + Math.cos(a) * r, sz = BZ + Math.sin(a) * r;
      bTower.put(spikeGeo, mat('iron'), compose(sx, cy + 12.5, sz, 0, Math.sin(a) * 0.28, -Math.cos(a) * 0.28, i % 2 ? 1.8 : 2.6, i % 2 ? 3.2 : 4.4, i % 2 ? 1.8 : 2.6), { castShadow: false });
    }
    for (const side of [-1, 1]) {
      const P0 = new THREE.Vector3(BX + side * 15, cy + 2, BZ);
      const P1 = new THREE.Vector3(BX + side * 28, cy + 30, BZ);
      const P2 = new THREE.Vector3(BX + side * 10, cy + 52, BZ);
      const pts = [];
      for (let i = 0; i <= 12; i++) {
        const t = i / 12, u = 1 - t;
        pts.push(new THREE.Vector3(
          u * u * P0.x + 2 * u * t * P1.x + t * t * P2.x,
          u * u * P0.y + 2 * u * t * P1.y + t * t * P2.y,
          u * u * P0.z + 2 * u * t * P1.z + t * t * P2.z,
        ));
      }
      for (let i = 0; i < pts.length - 1; i++) {
        const t = i / (pts.length - 1);
        const a = pts[i], b = pts[i + 1];
        const thick = 4.6 * (1 - t) + 0.8;
        putBeam(bTower, mat('darkIron'), a.x, a.y, a.z, b.x, b.y, b.z, thick, thick * 0.85, true);
        putBeam(bTower, mat('emberGlow'), a.x - side * 1.1, a.y - 0.4, a.z + 1.1, b.x - side * 1.0, b.y - 0.3, b.z + 1.0, 0.55, 0.55, false);
        putBeam(bTower, mat('rustIron'), a.x - side * 1.4, a.y - 0.8, a.z, b.x - side * 1.3, b.y - 0.6, b.z, 0.8, 0.8, false);
      }
    }
  }

  // Eye of Sauron on Technic-style pan/tilt pivot + volumetric searchlight cone along local +Z.
  const eyeGroup = new THREE.Group();
  eyeGroup.name = 'Eye of Sauron';
  eyeGroup.position.set(BX, BARAD_DUR.eyeY, BZ);
  sub.baradTower.add(eyeGroup);
  const eyePivot = new THREE.Group();
  eyePivot.name = 'EyePivot';
  eyePivot.rotation.order = 'YXZ';
  eyeGroup.add(eyePivot);
  const eyeInner = new THREE.Group();
  eyeInner.name = 'EyeFlameCore';
  eyePivot.add(eyeInner);
  const EYE_INNER_SCALE = 1.85;
  {
    const eb = new SpatialBatcher(eyeInner, 50);
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2;
      const px = Math.cos(a) * 10.6, py = Math.sin(a) * 4.6;
      const g = new THREE.ConeGeometry(1.65, 5.6, 5);
      eb.put(g, mat('emberGlow'), compose(px, py, -0.55, 0, 0, a - Math.PI / 2, 1.15, 1.0, 0.36), { castShadow: false, receiveShadow: false });
    }
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2 + 0.12;
      const px = Math.cos(a) * 7.4, py = Math.sin(a) * 3.2;
      const g = new THREE.ConeGeometry(1.3, 4.4, 5);
      eb.put(g, mat('flameCore'), compose(px, py, -0.2, 0, 0, a - Math.PI / 2, 1.05, 1.0, 0.36), { castShadow: false, receiveShadow: false });
    }
    buildImmediateBatch(eb, eyeInner, 'Eye brick-built flame petals');
    eyeInner.scale.setScalar(EYE_INNER_SCALE);

    const outerCoreGeo = new THREE.SphereGeometry(1, 28, 18);
    outerCoreGeo.scale(10.8, 4.3, 0.7);
    const outerCore = new THREE.Mesh(outerCoreGeo, mat('emberGlow'));
    outerCore.position.set(0, 0, 0.15);
    outerCore.layers.set(0);
    eyeInner.add(outerCore);

    const coreGeo = new THREE.SphereGeometry(1, 28, 18);
    coreGeo.scale(8.2, 3.1, 1.0);
    const coreMesh = new THREE.Mesh(coreGeo, mat('flameCore'));
    coreMesh.position.set(0, 0, 0.55);
    coreMesh.layers.set(0);
    eyeInner.add(coreMesh);

    const pupilGeo = new THREE.SphereGeometry(1, 16, 20);
    pupilGeo.scale(1.25, 5.4, 0.55);
    const pupilMesh = new THREE.Mesh(pupilGeo, localMats.pupil);
    pupilMesh.position.set(0, 0, 2.85);
    pupilMesh.scale.setScalar(1.0);
    eyePivot.add(pupilMesh);

    const haloMat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
      uniforms: { uTime: { value: 0 } },
      vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
      fragmentShader: `precision highp float; varying vec2 vUv; uniform float uTime; void main(){
        vec2 d = (vUv - 0.5) * vec2(2.0, 3.1);
        float r = length(d);
        float a = pow(max(0.0, 1.0 - r), 2.2) * (0.78 + 0.06 * sin(uTime * 2.0));
        vec3 c = mix(vec3(1.0, 0.72, 0.22), vec3(1.0, 0.24, 0.04), clamp(r, 0.0, 1.0));
        gl_FragColor = vec4(c, a);
      }`,
    });
    localMats.eyeHalo = haloMat;
    for (const ry of [0, Math.PI / 2]) {
      const q = new THREE.Mesh(new THREE.PlaneGeometry(104, 60), haloMat);
      q.position.set(0, 0, -1.4);
      q.rotation.y = ry;
      q.layers.set(2);
      q.renderOrder = 7;
      q.castShadow = false; q.receiveShadow = false;
      eyePivot.add(q);
    }
  }

  const beamLength = 950;
  const beamGeo = new THREE.ConeGeometry(95, beamLength, 32, 1, true);
  beamGeo.translate(0, -beamLength / 2, 0);
  beamGeo.rotateX(-Math.PI / 2);
  beamGeo.computeBoundingBox();
  const beamMat = new THREE.ShaderMaterial({
    uniforms: { uTime: { value: 0 }, uLength: { value: beamLength }, uOpacity: { value: 1.0 } },
    vertexShader: `
      varying vec3 vLocalPos;
      varying vec3 vNormalW;
      varying vec3 vViewW;
      void main() {
        vLocalPos = position;
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vNormalW = normalize(mat3(modelMatrix) * normal);
        vViewW = cameraPosition - wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      uniform float uTime;
      uniform float uLength;
      uniform float uOpacity;
      varying vec3 vLocalPos;
      varying vec3 vNormalW;
      varying vec3 vViewW;
      void main() {
        float vAlong = clamp(vLocalPos.z / uLength, 0.0, 1.0);
        float fade = pow(max(0.0, 1.0 - vAlong), 1.4);
        float ang = atan(vLocalPos.y, vLocalPos.x);
        float streak = 0.85 + 0.15 * sin(vAlong * 40.0 - uTime * 3.0 + ang * 3.0);
        float grazing = abs(dot(normalize(vNormalW), normalize(vViewW)));
        float edge = 0.35 + 0.65 * pow(grazing, 0.7);
        vec3 col = mix(vec3(1.0, 0.35, 0.06), vec3(1.0, 0.78, 0.3), fade);
        gl_FragColor = vec4(col, uOpacity * 0.13 * fade * streak * edge);
      }
    `,
    transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
  });
  const beamMesh = new THREE.Mesh(beamGeo, beamMat);
  beamMesh.name = 'Eye Searchlight Beam';
  beamMesh.position.set(0, 0, 0);
  beamMesh.layers.set(2);
  beamMesh.renderOrder = 6;
  beamMesh.frustumCulled = false;
  eyePivot.add(beamMesh);

  const baseYaw = Math.atan2(ORODRUIN.x - BX, ORODRUIN.z - BZ);
  const eyeState = {
    group: eyeGroup, pivot: eyePivot, cone: beamMesh,
    pos: new THREE.Vector3(BX, BARAD_DUR.eyeY, BZ),
    dir: new THREE.Vector3(Math.sin(baseYaw), -0.6, Math.cos(baseYaw)).normalize(),
    yaw: baseYaw,
  };

  // Interior floor and west forecourt pad at exact contract heights.
  addPlatRect(1327, Y_FLOOR, 1255, 114, 100);
  putBox(bBase, 114, 0.4, 100, mat('obsidian'), 1327, Y_FLOOR - 0.2, 1255, 0, false);
  addPlatRect(1257.5, GY, 1255, 25, 24);
  putBox(bBase, 25, 0.4, 24, mat('basalt'), 1257.5, GY - 0.2, 1255, 0, false);

  // Flagstone floor strips and dark rugs (thin visual inlays, no colliders, <3cm proud).
  for (let x = 1276; x <= 1380; x += 8) {
    putBox(bBase, 0.14, 0.02, 96, mat('iron'), x, Y_FLOOR + 0.005, 1255, 0, false);
  }
  for (let z = 1212; z <= 1300; z += 8) {
    putBox(bBase, 110, 0.02, 0.14, mat('iron'), 1327, Y_FLOOR + 0.005, z, 0, false);
  }
  putBox(bBase, 5.5, 0.03, 23, mat('darkIron'), 1332, Y_FLOOR + 0.015, 1233.5, 0, false);

  const wallTrim = (batch, x, z, w, d, rotY = 0) => {
    putBox(batch, w, 0.35, d, mat('iron'), x, 135.6, z, rotY, false);
  };
  const wallZ = (zc, x0, x1, d0 = null, d1 = null, lintelY = 136.2) => {
    const segs = d0 === null || d1 === null ? [[x0, x1]] : [[x0, d0], [d1, x1]];
    for (const [a, b] of segs) {
      if (b - a < 0.05) continue;
      const cx = (a + b) / 2, w = b - a;
      addBoxCol(cx, 128.0, zc, w, Y_CEIL - 128.0, 1.6);
      putBox(bBase, w, Y_CEIL - 128.0, 1.6, mat('basalt'), cx, 128.0 + (Y_CEIL - 128.0) / 2, zc, 0, true);
      wallTrim(bBase, cx, zc, w * 0.98, 1.72);
    }
    if (d0 !== null && d1 !== null && d1 > d0) {
      const gw = d1 - d0, gx = (d0 + d1) / 2;
      addBoxCol(gx, lintelY, zc, gw, Y_CEIL - lintelY, 1.6);
      putBox(bBase, gw, Y_CEIL - lintelY, 1.6, mat('darkIron'), gx, lintelY + (Y_CEIL - lintelY) / 2, zc, 0, true);
      // Jagged iron doorway arch shoulders just outside opening above clear height.
      for (const side of [-1, 1]) {
        const px = side < 0 ? d0 - 0.35 : d1 + 0.35;
        putBox(bBase, 0.5, 1.2, 1.74, mat('iron'), px, lintelY + 0.1, zc, 0, false);
      }
    }
  };
  const wallX = (xc, z0, z1, d0 = null, d1 = null, lintelY = 136.2) => {
    const segs = d0 === null || d1 === null ? [[z0, z1]] : [[z0, d0], [d1, z1]];
    for (const [a, b] of segs) {
      if (b - a < 0.05) continue;
      const cz = (a + b) / 2, d = b - a;
      addBoxCol(xc, 128.0, cz, 1.6, Y_CEIL - 128.0, d);
      putBox(bBase, 1.6, Y_CEIL - 128.0, d, mat('basalt'), xc, 128.0 + (Y_CEIL - 128.0) / 2, cz, 0, true);
      putBox(bBase, 1.72, 0.35, d * 0.98, mat('iron'), xc, 135.6, cz, 0, false);
    }
    if (d0 !== null && d1 !== null && d1 > d0) {
      const gd = d1 - d0, gz = (d0 + d1) / 2;
      addBoxCol(xc, lintelY, gz, 1.6, Y_CEIL - lintelY, gd);
      putBox(bBase, 1.6, Y_CEIL - lintelY, gd, mat('darkIron'), xc, lintelY + (Y_CEIL - lintelY) / 2, gz, 0, true);
    }
  };

  wallX(1270.8, 1206, 1304, 1248, 1262, 140.0);
  wallZ(1248, 1271.6, 1314, 1288, 1300);
  wallZ(1248, 1314, 1350, 1320, 1344);
  wallZ(1248, 1350, 1383.2, 1358, 1370);
  wallZ(1262, 1271.6, 1314, 1288, 1300);
  wallZ(1262, 1314, 1350, 1320, 1344);
  wallZ(1262, 1350, 1383.2, 1358, 1370);
  wallX(1314, 1206, 1248);
  wallX(1350, 1206, 1248);
  wallX(1314, 1262, 1304);
  wallX(1350, 1262, 1304);
  wallZ(1205.2, 1270, 1384);
  wallZ(1304.8, 1270, 1384);
  wallX(1383.2, 1206, 1304);

  // Sealed ceiling slab bottom y=141.5, visual dark rock underside, high cross-ribs >=141.40.
  addBoxCol(1327, Y_CEIL, 1255, 116, 2.5, 102);
  putBox(bBase, 116, 2.5, 102, mat('darkRock'), 1327, Y_CEIL + 1.25, 1255, 0, true);
  for (let x = 1284; x <= 1372; x += 12) {
    putBox(bBase, 0.9, 0.08, 96, mat('darkIron'), x, Y_CEIL - 0.06, 1255, 0, false);
  }
  for (let i = 0; i < 10; i++) {
    const cx = 1280 + i * 10.5;
    putBox(bBase, 5.5, 0.04, 0.18, mat('lavaCrack'), cx, Y_CEIL - 0.04, 1224 + (i % 3) * 24, 0.2 * (i % 2 ? 1 : -1), false);
  }

  // Interior red-Eye banners and wall sconces (flush to walls, sconces within 0.8m of wall face).
  const addInteriorBanner = (x, z, ry) => {
    const g = makeBannerGeo(3.2, 7.2);
    bBase.put(g, mat('redEyeBanner'), compose(x, 135.2, z, ry), { castShadow: false, receiveShadow: true });
  };
  addInteriorBanner(1274, 1244, Math.PI / 2);
  addInteriorBanner(1274, 1266, Math.PI / 2);
  addInteriorBanner(1326, 1206.1, 0);
  addInteriorBanner(1338, 1206.1, 0);
  addInteriorBanner(1284, 1247.15, Math.PI);
  addInteriorBanner(1306, 1247.15, Math.PI);
  addInteriorBanner(1355, 1247.15, Math.PI);
  addInteriorBanner(1376, 1247.15, Math.PI);
  for (const [sx, sz] of [[1274, 1220], [1312.5, 1236], [1315.5, 1218], [1348.5, 1236], [1351.5, 1218], [1381.2, 1240], [1274, 1290], [1348.5, 1290], [1381.2, 1290]]) {
    putBox(bBase, 0.28, 0.8, 0.28, mat('iron'), sx, 133.5, sz, 0, false);
    putBox(bBase, 0.22, 0.6, 0.22, mat('emberGlow'), sx, 134.15, sz, 0, false);
  }

  // Barad west gate leaves, pivots, dynamic OBBs and side crank wheel (10333 linkage homage).
  const gatePivotN = new THREE.Group(), gatePivotS = new THREE.Group();
  gatePivotN.position.set(1270.8, Y_FLOOR, 1248);
  gatePivotS.position.set(1270.8, Y_FLOOR, 1262);
  sub.baradBase.add(gatePivotN, gatePivotS);

  const buildLeaf = (pivot, sideSign) => {
    const lb = new SpatialBatcher(pivot, 25);
    lb.put(cachedBox(1.4, 11.5, 7.0), mat('darkIron'), compose(0, 5.75, sideSign * 3.5), { castShadow: true });
    for (let i = 0; i < 5; i++) {
      const lz = sideSign * (0.7 + i * 1.4);
      putBox(lb, 1.56, 10.8, 0.32, mat('iron'), 0, 5.75, lz, 0, false);
      // Spear finial bars near top.
      lb.put(spikeGeo, mat('iron'), compose(0, 11.5, lz, 0, 0, 0, 0.8, 1.2, 0.8), { castShadow: false });
    }
    putBox(lb, 1.6, 0.55, 6.6, mat('rustIron'), 0, 2.2, sideSign * 3.5, 0, false);
    putBox(lb, 1.6, 0.55, 6.6, mat('rustIron'), 0, 9.4, sideSign * 3.5, 0, false);
    // Red Eye round relief on both faces.
    for (const fx of [-0.82, 0.82]) {
      const disc = new THREE.CylinderGeometry(1.25, 1.25, 0.14, 16);
      lb.put(disc, mat('emberGlow'), compose(fx, 6.2, sideSign * 3.5, 0, 0, Math.PI / 2), { castShadow: false });
      putBox(lb, 0.2, 1.5, 0.35, localMats.pupil, fx + (fx > 0 ? 0.05 : -0.05), 6.2, sideSign * 3.5, 0, false);
    }
    buildImmediateBatch(lb, pivot, 'Barad gate leaf');
  };
  buildLeaf(gatePivotN, 1);
  buildLeaf(gatePivotS, -1);

  const baradGateState = { openAngle: BARAD_GATE_MAX, angle: BARAD_GATE_MAX, targetOpen: true, isOpen: true, forceOpen: false };
  let gateManualClose = false;
  const applyLeafAngle = (angle) => {
    const thN = angle, thS = -angle;
    gatePivotN.rotation.y = thN;
    gatePivotS.rotation.y = thS;
    boxN.x = 1270.8 + 3.5 * Math.sin(thN);
    boxN.z = 1248 + 3.5 * Math.cos(thN);
    boxN.rotY = thN;
    physics.updateBox(boxN);
    boxS.x = 1270.8 + (-3.5) * Math.sin(thS);
    boxS.z = 1262 + (-3.5) * Math.cos(thS);
    boxS.rotY = thS;
    physics.updateBox(boxS);
  };
  const initN = { cx: 1270.8 + 3.5 * Math.sin(BARAD_GATE_MAX), cz: 1248 + 3.5 * Math.cos(BARAD_GATE_MAX) };
  const initS = { cx: 1270.8 + (-3.5) * Math.sin(-BARAD_GATE_MAX), cz: 1262 + (-3.5) * Math.cos(-BARAD_GATE_MAX) };
  const boxN = addBoxCol(initN.cx, Y_FLOOR, initN.cz, 1.4, 11.5, 7.0, BARAD_GATE_MAX);
  const boxS = addBoxCol(initS.cx, Y_FLOOR, initS.cz, 1.4, 11.5, 7.0, -BARAD_GATE_MAX);
  applyLeafAngle(BARAD_GATE_MAX);

  const gateWheel = new THREE.Group();
  gateWheel.position.set(1269, 132, 1268);
  gateWheel.rotation.y = Math.PI / 2;
  sub.baradBase.add(gateWheel);
  gateWheel.add(new THREE.Mesh(new THREE.TorusGeometry(1.35, 0.16, 6, 16), mat('iron')));
  for (let i = 0; i < 3; i++) {
    const sp = new THREE.Mesh(cachedBox(0.14, 2.6, 0.14), mat('rustIron'));
    sp.rotation.z = (i * Math.PI) / 3;
    gateWheel.add(sp);
  }

  const toggleBaradGate = () => {
    if (baradGateState.openAngle > 0.75 || baradGateState.targetOpen) {
      gateManualClose = true;
      baradGateState.forceOpen = false;
      baradGateState.targetOpen = false;
    } else {
      gateManualClose = false;
      baradGateState.forceOpen = true;
      baradGateState.targetOpen = true;
    }
    return baradGateState.targetOpen;
  };

  const gateLoreAction = () => {
    const opening = toggleBaradGate();
    return {
      tengwar: 'Lugburz',
      title: opening ? 'The Iron Leaves of Barad-dûr Open' : 'The Iron Leaves Grind Shut',
      sub: opening ? '巴拉督尔铁门开启' : '巴拉督尔铁门关闭',
      lore: opening
        ? 'Gears and linkages turn as the twin black leaves swing inward below the gate lintel. Inspired by the rack-and-pinion gate mechanism of LEGO 10333.（齿轮与连杆驱动双扇黑铁门向内开启，致敬乐高 10333 齿条联动机关。）'
        : 'The offset mechanism wheel turns and the twin iron leaves close to bar the western passage.（侧旁机关轮转动，双扇铁门闭合封锁西侧通道。）',
      variant: 'mordor',
    };
  };
  poi('barad_gate_outer', 'gate', 1248, 129, 1255, 12, 'Toggle the Gate of Barad-dûr · 开关巴拉督尔铁门', gateLoreAction, { sourceNote: 'LEGO 10333 bk1 gate rack-and-pinion linkage homage.' });
  poi('barad_gate_inner', 'gate', 1280, 129.5, 1255, 8, 'Toggle the Gate of Barad-dûr · 开关巴拉督尔铁门', gateLoreAction, { sourceNote: 'LEGO 10333 bk1 gate mechanism homage.' });
  poi('barad_gate', 'gate', 1254, 129, 1255, 14, 'Toggle the Gate of Barad-dûr · 开关巴拉督尔铁门', gateLoreAction, { sourceNote: 'LEGO 10333 bk1 offset wheel homage.' });

  // Spike-flanked outer gatehouse facade towers flanking west doorway outside room interior.
  for (const tz of [1238, 1272]) {
    const tx = 1267.5;
    addCylCol(tx, tz, 3.5, GY, 162);
    bBase.put(cachedCyl(3.1, 3.5, 34, 8), mat('obsidian'), compose(tx, GY + 17, tz, Math.PI / 8), { castShadow: true });
    bBase.put(new THREE.ConeGeometry(3.4, 11, 8), mat('darkIron'), compose(tx, 167.5, tz), { castShadow: true });
    for (let j = 0; j < 4; j++) {
      const sa = (j / 4) * Math.PI * 2 + 0.4;
      putBox(bBase, 0.4, 5.5, 0.3, mat('emberGlow'), tx + Math.cos(sa) * 3.3, 146, tz + Math.sin(sa) * 3.3, Math.atan2(Math.cos(sa), Math.sin(sa)), false);
    }
    addBrazier(sub.baradBase, bBase, 1253, GY, tz < 1255 ? 1243.5 : 1266.5, 1.1, true);
  }
  // Grand pointed iron gable over gate (well above interior ceiling / doorway headroom).
  putBeam(bBase, mat('darkIron'), 1268, 141.8, 1246, 1268, 158, 1255, 2.4, 2.4, true);
  putBeam(bBase, mat('darkIron'), 1268, 158, 1255, 1268, 141.8, 1264, 2.4, 2.4, true);
  bBase.put(spikeGeo, mat('iron'), compose(1268, 157, 1255, 0, 0, 0, 2.4, 3.5, 2.4), { castShadow: false });

  // ---- Room 1: NW Weapons Forge ----
  addBoxCol(1292, Y_FLOOR, 1211, 7, 6, 4);
  putBox(bBase, 7, 6, 4, mat('basalt'), 1292, Y_FLOOR + 3, 1211, 0, true);
  putBox(bBase, 8.4, 3.2, 5.2, mat('darkIron'), 1292, Y_FLOOR + 8.5, 1211.4, 0, true);
  putBox(bBase, 3.5, 7.5, 3.0, mat('basalt'), 1292, Y_FLOOR + 12, 1210.8, 0, false);
  putBox(bBase, 4.8, 3.4, 0.3, localMats.pupil, 1292, Y_FLOOR + 2.1, 1213.05, 0, false);
  putBox(bBase, 4.4, 2.4, 0.4, mat('emberGlow'), 1292, Y_FLOOR + 1.6, 1213.12, 0, false);
  addFlame(sub.baradBase, 1292, Y_FLOOR + 1.8, 1212.8, 1.2);
  addLightCand(1292, 131, 1214.2, 0xff7b26, 18, 36);

  for (const ax of [1281, 1303]) {
    addBoxCol(ax, Y_FLOOR, 1222, 3, 1.5, 2);
    putBox(bBase, 2.4, 0.9, 1.8, mat('darkTimber'), ax, Y_FLOOR + 0.45, 1222, 0, true);
    putBox(bBase, 2.6, 0.6, 1.1, mat('iron'), ax, Y_FLOOR + 1.2, 1222, 0, true);
    bBase.put(new THREE.ConeGeometry(0.55, 1.1, 4), mat('iron'), compose(ax + 1.4, Y_FLOOR + 1.2, 1222, 0, 0, -Math.PI / 2), { castShadow: false });
  }
  // Quenching trough with dark water top, bellows and ore bins along north-west walls.
  putBox(bBase, 3.6, 1.1, 1.8, mat('darkTimber'), 1308, Y_FLOOR + 0.55, 1210, 0, false);
  putBox(bBase, 3.2, 0.06, 1.4, localMats.waterDark, 1308, Y_FLOOR + 1.12, 1210, 0, false);
  putBox(bBase, 2.6, 1.2, 1.6, mat('hide'), 1284, Y_FLOOR + 0.8, 1211, 0, false);
  // Forge master work table (south-west corner clear of door x 1288..1300).
  addBoxCol(1278, Y_FLOOR, 1232, 4, 1.2, 2.4);
  putBox(bBase, 4, 1.2, 2.4, mat('darkTimber'), 1278, Y_FLOOR + 0.6, 1232, 0, true);
  // Helmet moulds on table (iron dome shapes).
  for (const hx of [1276.8, 1278.2, 1279.5]) {
    bBase.put(new THREE.SphereGeometry(0.36, 8, 6, 0, Math.PI * 2, 0, Math.PI * 0.55), mat('iron'), compose(hx, Y_FLOOR + 1.18, 1232), { castShadow: false });
  }
  // Weapon racks along west wall x=1274: scimitars and Red Eye shields (visual only).
  for (let i = 0; i < 8; i++) {
    const wz = 1216 + i * 3.2;
    putBox(bBase, 0.25, 3.2, 0.18, mat('iron'), 1272.6, Y_FLOOR + 3.4, wz, 0, false, 0, 0.22);
    if (i % 2 === 0) {
      const sh = new THREE.CylinderGeometry(0.95, 0.95, 0.14, 12);
      bBase.put(sh, mat('iron'), compose(1272.4, Y_FLOOR + 4.4, wz + 1.3, 0, 0, Math.PI / 2), { castShadow: false });
      putBox(bBase, 0.16, 1.1, 0.22, mat('emberGlow'), 1272.5, Y_FLOOR + 4.4, wz + 1.3, 0, false);
    }
  }
  poi(
    'barad_forge', 'mordor_lore', 1292, 129.5, 1215, 6,
    'Inspect the Weapons Forge · 查看兵工厂',
    () => ({
      tengwar: 'Angband',
      title: 'The Dark Tower Forge',
      sub: '兵工厂与锻造坊 · 10333 底层致敬',
      lore: 'Orcs forge blades, shields and helms here beside lava heat. Reconstruction inspired by LEGO 10333 and Tolkien’s reference to Mordor forges; never shown in films.（灵感来自乐高 10333 与原著锻造坊记载的重建室内，电影未呈现。）',
      variant: 'mordor',
    }),
    { sourceNote: '10333 homage reconstruction: bk1 p8/p231 forge, anvils, helmet mould and armour racks.' },
  );

  // ---- Room 2: SW Prison / Dungeon ----
  // Two iron-bar cells along south wall z~1298 with open 4m cell doorway on first cell.
  const cellSegs = [[1272.6, 1278.5], [1282.5, 1289.2], [1301.2, 1312.4]];
  for (const [a, b] of cellSegs) {
    addBoxCol((a + b) / 2, Y_FLOOR, 1294, b - a, 8, 0.8);
    for (let bx = a + 0.25; bx <= b - 0.2; bx += 0.55) {
      bBase.put(cachedCyl(0.075, 0.075, 8.4, 6), mat('iron'), compose(bx, Y_FLOOR + 4.2, 1294), { castShadow: false });
    }
    putBox(bBase, b - a, 0.25, 0.25, mat('darkIron'), (a + b) / 2, Y_FLOOR + 8.2, 1294, 0, false);
  }
  for (const sx of [1272.6, 1289.2, 1301.2, 1312.4]) {
    addBoxCol(sx, Y_FLOOR, 1299.2, 0.8, 8, 10.4);
  }
  // Hanging Orc cage Group on ceiling pivot (bottom at world y=132.5, 4.3m above floor).
  const cagePivot = new THREE.Group();
  cagePivot.position.set(1280, Y_CEIL, 1286);
  sub.baradBase.add(cagePivot);
  {
    const cb = new SpatialBatcher(cagePivot, 20);
    putBox(cb, 0.14, 6.2, 0.14, mat('iron'), 0, -3.1, 0, 0, false);
    // Cage center local y = -7.7 (world 133.8), half height 1.3 -> bottom local -9.0 (world 132.5).
    putBox(cb, 2.2, 0.16, 2.2, mat('darkIron'), 0, -8.92, 0, 0, false);
    putBox(cb, 2.2, 0.16, 2.2, mat('darkIron'), 0, -6.48, 0, 0, false);
    for (let i = -3; i <= 3; i++) {
      const u = i * 0.34;
      putBox(cb, 0.08, 2.6, 0.08, mat('iron'), u, -7.7, -1.05, 0, false);
      putBox(cb, 0.08, 2.6, 0.08, mat('iron'), u, -7.7, 1.05, 0, false);
      putBox(cb, 0.08, 2.6, 0.08, mat('iron'), -1.05, -7.7, u, 0, false);
      putBox(cb, 0.08, 2.6, 0.08, mat('iron'), 1.05, -7.7, u, 0, false);
    }
    // Small caged Orc silhouette inside (dark-iron minifig proportions).
    putBox(cb, 0.85, 1.0, 0.55, mat('darkIron'), 0, -8.1, 0, 0, false);
    putBox(cb, 0.62, 0.62, 0.58, mat('iron'), 0, -7.25, 0, 0, false);
    buildImmediateBatch(cb, cagePivot, 'Suspended Orc cage');
  }
  addBoxCol(1280, 132.5, 1286, 2.2, 2.6, 2.2);
  // Winch wheel and chain mechanism on adjacent west wall (10333 crank homage).
  {
    const winch = new THREE.Mesh(new THREE.TorusGeometry(1.1, 0.12, 6, 14), mat('iron'));
    winch.position.set(1272.1, 135.5, 1282);
    winch.rotation.y = Math.PI / 2;
    sub.baradBase.add(winch);
    putBox(bBase, 0.3, 0.3, 4.2, mat('iron'), 1272.2, 135.5, 1284, 0, false);
  }
  for (let i = 0; i < 9; i++) {
    putBox(bBase, 0.55, 0.16, 0.22, mat('bone'), 1276 + (i % 3) * 0.7, Y_FLOOR + 0.08, 1289 + Math.floor(i / 3) * 0.6, i * 0.5, false);
  }
  poi(
    'dungeon_cage', 'mordor_lore', 1284, 129.6, 1286, 5,
    'Examine the Winch Cage · 查看绞链囚笼',
    () => ({
      tengwar: 'Lugburz',
      title: 'Prison of the Dark Tower',
      sub: '地牢与绞链囚笼 · 10333 机关致敬',
      lore: 'An iron Orc cage hangs from a chain winch above the dungeon floor, echoing the crank-lowered prison cage and skeleton figure of LEGO 10333. Tolkien names the dungeons of Barad-dûr; this room is a LEGO-inspired reconstruction never shown in films.（铁链吊笼与绞盘致敬乐高 10333 地牢升降囚笼；托尔金提及巴拉督尔多地牢，室内为电影未呈现的乐高启发重建。）',
      variant: 'mordor',
    }),
    { sourceNote: '10333 homage reconstruction: bk1 p8 prison with raisable Orc cage.' },
  );

  // ---- Room 3: N-Center Throne, Palantir & Map Chamber ----
  addPlatRect(1332, 128.8, 1216, 16, 8);
  putBox(bBase, 16, 0.6, 8, mat('obsidian'), 1332, Y_FLOOR + 0.3, 1216, 0, true);
  putBox(bBase, 16.6, 0.12, 0.4, mat('iron'), 1332, 128.74, 1220.05, 0, false);
  addBoxCol(1332, 128.8, 1214, 4, 5, 2.5);
  putBox(bBase, 4, 2.2, 2.5, mat('darkIron'), 1332, 128.8 + 1.1, 1214, 0, true);
  putBox(bBase, 3.4, 6.5, 0.8, mat('obsidian'), 1332, 128.8 + 3.25, 1213.1, 0, true);
  for (let i = -3; i <= 3; i++) {
    bBase.put(spikeGeo, mat('iron'), compose(1332 + i * 0.6, 135.3 - Math.abs(i) * 0.35, 1213.1, 0, 0, 0, 1.1, 1.5 + (3 - Math.abs(i)) * 0.35, 1.1), { castShadow: false });
  }
  for (const side of [-1, 1]) {
    putBox(bBase, 0.65, 1.5, 2.6, mat('iron'), 1332 + side * 1.85, 129.6, 1214, 0, false);
  }

  // Palantir pedestal + translucent globe with rotating burning White Tree inside (10333 Easter egg).
  addBoxCol(1332, 128.8, 1219, 1.4, 1.6, 1.4);
  putBox(bBase, 1.4, 1.6, 1.4, mat('obsidian'), 1332, 128.8 + 0.8, 1219, 0.3, true);
  bBase.put(cachedCyl(0.75, 0.55, 0.2, 10), mat('iron'), compose(1332, 130.3, 1219), { castShadow: false });
  const palantirGlobe = new THREE.Mesh(new THREE.SphereGeometry(0.85, 28, 18), localMats.palantirGlass);
  palantirGlobe.position.set(1332, 131.3, 1219);
  sub.baradBase.add(palantirGlobe);
  const palantirInner = new THREE.Group();
  palantirInner.position.set(1332, 131.15, 1219);
  sub.baradBase.add(palantirInner);
  {
    const pb = new SpatialBatcher(palantirInner, 10);
    putStrut(pb, mat('flameCore'), 0, -0.45, 0, 0, 0.25, 0, 0.055, false);
    const branchTips = [[0.32, 0.42, 0.1], [-0.32, 0.42, 0.1], [0.24, 0.5, -0.22], [-0.24, 0.5, -0.22], [0, 0.56, 0]];
    for (const [bx, by, bz] of branchTips) {
      putStrut(pb, mat('flameCore'), 0, 0.08, 0, bx, by, bz, 0.032, false);
      pb.put(new THREE.ConeGeometry(0.11, 0.32, 5), mat('emberGlow'), compose(bx, by + 0.14, bz), { castShadow: false });
    }
    buildImmediateBatch(pb, palantirInner, 'Burning White Tree inside Palantir');
  }
  addLightCand(1332, 132.2, 1221.2, 0xff5b3a, 13, 28);

  // Map wall on Throne room east wall inner face (x=1349.2 wall face; slab flush against wall).
  putBox(bBase, 0.28, 8, 12, mat('obsidian'), 1349.05, 133, 1226, 0, false);
  {
    // Geometric glowing relief: Ephel Duath western arc, Ered Lithui north line, war routes & marker discs.
    const line = (z0, y0, z1, y1, thick = 0.14) => putBeam(bBase, mat('emberGlow'), 1348.86, y0, z0, 1348.86, y1, z1, thick, thick, false);
    line(1231, 130, 1230, 134.5); line(1230, 134.5, 1228, 136.2); line(1228, 136.2, 1223, 136.6);
    line(1231, 130, 1228, 130.8); line(1228, 130.8, 1225, 131.6);
    line(1229, 135.5, 1225, 133.4, 0.1); line(1225, 133.4, 1221, 131.8, 0.1);
    for (const [mz, my] of [[1230, 132.5], [1226, 134], [1223, 131.2]]) {
      const disc = new THREE.CylinderGeometry(0.32, 0.32, 0.08, 10);
      bBase.put(disc, mat('lavaCrack'), compose(1348.82, my, mz, 0, 0, Math.PI / 2), { castShadow: false });
    }
  }

  poi(
    'palantir', 'mordor_lore', 1332, 130.5, 1220, 5,
    'Gaze into the Palantír · 凝视真知晶球',
    () => ({
      tengwar: 'Palantir',
      title: 'The Palantír of Barad-dûr',
      sub: '真知晶球与燃烧的白树 · 10333 彩蛋致敬',
      lore: 'Within the dark globe a white tree burns. LEGO 10333 hides a double-sided printed head inside its trans-clear palantír globe — the White Tree of Gondor in flames on one face and the Shire burning on the other. This seeing-stone chamber is a LEGO homage reconstruction never shown in films.（晶球内白树燃烧：乐高 10333 在透明球体内藏有双面印刷人仔头，一面是烈焰中的刚铎白树、另一面是燃烧的夏尔；本厅为电影未呈现的乐高致敬重建。）',
      variant: 'mordor',
    }),
    { triggerTerror: true, sourceNote: '10333 homage reconstruction: bk3 throne box pull-tab palantir; synthesis A.2.' },
  );
  poi(
    'map_wall', 'mordor_lore', 1346.5, 130, 1226, 5,
    'Study the War Map · 查看战争地图',
    () => ({
      tengwar: 'Mordor',
      title: 'Sauron’s Map of Middle-earth',
      sub: '魔多作战地图 · 10333 地图贴纸致敬',
      lore: 'Glowing lines trace the mountain walls and war roads between Barad-dûr and Orthanc. Inspired by the hidden map panel of LEGO 10333 — which marks Minas Tirith and Edoras and hints at the Shire and Baggins — rebuilt here in geometric relief.（发光线条勾勒巴拉督尔至艾辛格的道路与山脉；灵感来自乐高 10333 隐藏地图贴纸，本墙为几何浮雕重建致敬。）',
      variant: 'mordor',
    }),
    { sourceNote: '10333 homage reconstruction: bk3 throne rear curved panel map sticker.' },
  );

  // ---- Room 4: NE Orc Mess / Dining Hall (bk2 Dining Hall homage) ----
  {
    // Curved rear dining alcove ribs along east wall (flush to wall, above floor).
    for (let i = 0; i < 6; i++) {
      const a = -1.1 + i * 0.44;
      const rx = 1376.2 + Math.cos(a) * 5.2, rz = 1227 + Math.sin(a) * 18;
      if (rx > 1381.5) continue;
      putBox(bBase, 0.9, 10.5, 0.9, mat('darkIron'), Math.min(rx, 1381.4), Y_FLOOR + 5.25, rz, 0, false);
    }
    // Long banquet table parallel to east wall at x=1373, benches outside door approach x<1368.
    addBoxCol(1373, Y_FLOOR, 1227, 3.0, 1.2, 16);
    putBox(bBase, 3.2, 0.28, 16.4, localMats.woodMid, 1373, Y_FLOOR + 1.08, 1227, 0, true);
    for (const lx of [1371.9, 1374.1]) for (const lz of [1220, 1234]) putBox(bBase, 0.3, 1.0, 0.3, mat('darkTimber'), lx, Y_FLOOR + 0.5, lz, 0, false);
    putBox(bBase, 0.75, 0.6, 15, localMats.woodDark, 1370.55, Y_FLOOR + 0.3, 1227, 0, false);
    putBox(bBase, 0.75, 0.6, 15, localMats.woodDark, 1375.45, Y_FLOOR + 0.3, 1227, 0, false);
    // Pewter mugs, plates, bones and meat props on table.
    for (let i = 0; i < 9; i++) {
      const tz = 1220 + i * 1.7;
      bBase.put(cachedCyl(0.22, 0.19, 0.42, 8), mat('iron'), compose(1372.2 + (i % 2) * 1.6, Y_FLOOR + 1.42, tz), { castShadow: false });
      bBase.put(cachedCyl(0.48, 0.48, 0.06, 10), mat('bone'), compose(1373, Y_FLOOR + 1.25, tz + 0.5), { castShadow: false });
      if (i % 2 === 0) putBox(bBase, 0.22, 0.2, 1.1, mat('bone'), 1373.4, Y_FLOOR + 1.32, tz, 0.4, false);
    }
    // Corner keg.
    bBase.put(cachedCyl(0.95, 0.95, 1.9, 10), localMats.woodMid, compose(1378.8, Y_FLOOR + 0.95, 1239.5), { castShadow: false });
    // Iron cauldron on tripod over lava grill + tiny carrot Easter egg (bk2 dining room).
    putBox(bBase, 3.4, 0.25, 3.4, mat('emberGlow'), 1378, Y_FLOOR + 0.12, 1212, 0, false);
    bBase.put(cachedCyl(1.3, 1.0, 1.3, 12), mat('darkIron'), compose(1378, Y_FLOOR + 2.1, 1212), { castShadow: false });
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * Math.PI * 2;
      putStrut(bBase, mat('iron'), 1378 + Math.cos(a) * 1.5, Y_FLOOR, 1212 + Math.sin(a) * 1.5, 1378, Y_FLOOR + 3.1, 1212, 0.09, false);
      const cx = 1377.7 + i * 0.3, cz = 1211.8 + (i % 2) * 0.3;
      bBase.put(new THREE.ConeGeometry(0.12, 0.65, 5), localMats.carrot, compose(cx, Y_FLOOR + 2.85, cz, 0, 0, 1.2 + i * 0.4), { castShadow: false });
    }
    // Chalkboard on north wall with geometry scratch marks (chop + Eye motif, pure geometry).
    putBox(bBase, 6.4, 3.4, 0.2, localMats.pupil, 1364, Y_FLOOR + 6.2, 1206.15, 0, false);
    for (let i = 0; i < 7; i++) {
      putBox(bBase, 1.2 + (i % 3) * 0.5, 0.08, 0.06, localMats.chalk, 1361.8 + (i % 2) * 2.6, Y_FLOOR + 7.2 - i * 0.32, 1206.02, 0, false, 0, (i % 2 ? 0.15 : -0.12));
    }
    putBox(bBase, 1.4, 0.12, 0.06, mat('emberGlow'), 1364, Y_FLOOR + 5.3, 1206.02, 0, false);
    addInteriorBanner(1382.2, 1230, -Math.PI / 2);
  }
  poi(
    'mess_hall', 'mordor_lore', 1357, 129.5, 1234, 5,
    'Peek into the Orc Mess · 查看奥克食堂',
    () => ({
      tengwar: 'Lugburz',
      title: 'The Dark Tower Mess Hall',
      sub: '奥克食堂 · “肉又上桌了”',
      lore: 'Long benches, a lava-lit grill and a hidden carrot recall LEGO 10333’s Dining Hall (manual 2), including the designer’s hidden “vegetarian option” carrot in the cauldron. Never depicted as a room in the films — a 10333 homage reconstruction.（长凳、熔火烤架与大锅里的胡萝卜彩蛋致敬乐高 10333 餐饮厅；设计师称之为隐藏的“素食选项”，电影未呈现该室内。）',
      variant: 'mordor',
    }),
    { sourceNote: '10333 homage reconstruction: bk2 p2, p95-115 Dining Hall.' },
  );

  // ---- Room 5: S-Center Library (bk3 rotating cylindrical stacks & moving ladder) ----
  const makeBookStack = (cx, cz) => {
    const sg = new THREE.Group();
    sg.position.set(cx, Y_FLOOR, cz);
    sub.baradBase.add(sg);
    const sb = new SpatialBatcher(sg, 10);
    sb.put(cachedCyl(2.45, 2.5, 0.35, 16), localMats.woodDark, compose(0, 0.175, 0), { castShadow: false });
    sb.put(cachedCyl(2.4, 2.4, 0.3, 16), localMats.woodDark, compose(0, 5.1, 0), { castShadow: false });
    for (let s = 0; s < 8; s++) {
      const a = (s / 8) * Math.PI * 2;
      // Stave / upright posts and curved shelf segments with central opening accent.
      const px = Math.sin(a) * 2.35, pz = Math.cos(a) * 2.35;
      putBox(sb, 0.28, 5.2, 0.35, localMats.woodDark, px, 2.6, pz, a, false);
      for (let lvl = 0; lvl < 4; lvl++) {
        const yShelf = 0.75 + lvl * 1.15;
        putBox(sb, 1.85, 0.1, 0.42, localMats.woodMid, Math.sin(a + Math.PI / 8) * 2.05, yShelf, Math.cos(a + Math.PI / 8) * 2.05, a + Math.PI / 8, false);
        // Book spine blocks (8 per shelf ring -> 32 per stack, colourful leather tones).
        for (let b = 0; b < 4; b++) {
          const ba = a + (b + 0.5) * (Math.PI / 16);
          const br = 2.12;
          putBox(sb, 0.3, 0.72 + ((s + b + lvl) % 3) * 0.08, 0.32, bookMats[(s + b + lvl) % bookMats.length], Math.sin(ba) * br, yShelf + 0.4, Math.cos(ba) * br, ba, false);
        }
      }
    }
    buildImmediateBatch(sb, sg, 'Rotating library bookcase');
    addCylCol(cx, cz, 2.5, Y_FLOOR, Y_FLOOR + 5.3);
    return sg;
  };
  const stackA = makeBookStack(1322, 1292);
  const stackB = makeBookStack(1340, 1292);

  const ladderPivot = new THREE.Group();
  ladderPivot.position.set(1317, Y_FLOOR, 1272);
  sub.baradBase.add(ladderPivot);
  {
    const lb = new SpatialBatcher(ladderPivot, 10);
    lb.put(cachedCyl(1.3, 1.4, 0.22, 12), localMats.woodDark, compose(0, 0.11, 0), { castShadow: false });
    for (const side of [-0.55, 0.55]) putBox(lb, 0.14, 4.8, 0.14, localMats.woodMid, side, 2.5, 0, 0, false, -0.2);
    for (let r = 0; r < 8; r++) putBox(lb, 1.1, 0.1, 0.12, localMats.woodMid, 0, 0.5 + r * 0.55, -0.05 - r * 0.11, 0, false);
    buildImmediateBatch(lb, ladderPivot, 'Turntable library ladder');
  }
  // Wall bookshelves along east wall x=1348 with rows of books + reading desk with open book.
  for (const wz of [1272, 1278, 1284, 1296]) {
    putBox(bBase, 0.7, 4.6, 3.6, localMats.woodDark, 1348.5, Y_FLOOR + 2.3, wz, 0, false);
    for (let lvl = 0; lvl < 3; lvl++) {
      for (let b = 0; b < 7; b++) {
        putBox(bBase, 0.3, 0.85, 0.36, bookMats[(b + lvl) % bookMats.length], 1348.05, Y_FLOOR + 0.85 + lvl * 1.35, wz - 1.35 + b * 0.44, 0, false);
      }
    }
  }
  putBox(bBase, 3.2, 1.0, 1.8, localMats.woodDark, 1328, Y_FLOOR + 0.5, 1299.5, 0, false);
  putBox(bBase, 0.75, 0.06, 1.05, mat('bone'), 1327.6, Y_FLOOR + 1.06, 1299.5, 0, false, 0, 0.22);
  putBox(bBase, 0.75, 0.06, 1.05, mat('bone'), 1328.4, Y_FLOOR + 1.06, 1299.5, 0, false, 0, -0.22);
  poi(
    'library_stacks', 'mordor_lore', 1332, 129.5, 1280, 5,
    'Browse the Dark Library · 查看魔多藏书阁',
    () => ({
      tengwar: 'Lugburz',
      title: 'The Turning Library',
      sub: '旋转书架与移动梯 · 10333 顶层图书馆',
      lore: 'Cylindrical book stacks turn slowly beside a moving turntable ladder, echoing LEGO 10333’s top-floor library where shelves and ladder rotate around a plinth. A LEGO homage reconstruction — never shown as an interior in the films.（圆柱书架与旋转底台木梯缓慢转动，致敬乐高 10333 顶楼可旋转书架与移动梯；为电影未呈现的乐高启发重建室内。）',
      variant: 'mordor',
    }),
    { sourceNote: '10333 homage reconstruction: bk3 upper tower library (turntable ladder).' },
  );

  // ---- Room 6: SE Mouth of Sauron's Study (bk3 cramped 4th floor study) ----
  addBoxCol(1373, Y_FLOOR, 1288, 4, 1.5, 2.4);
  putBox(bBase, 4, 0.22, 2.4, mat('obsidian'), 1373, Y_FLOOR + 1.38, 1288, 0, true);
  for (const dx of [-1.7, 1.7]) for (const dz of [-0.9, 0.9]) putBox(bBase, 0.25, 1.35, 0.25, localMats.woodDark, 1373 + dx, Y_FLOOR + 0.67, 1288 + dz, 0, false);
  for (let i = 0; i < 6; i++) {
    putBox(bBase, 0.7, 0.04, 0.5, mat('bone'), 1371.8 + (i % 3) * 0.8, Y_FLOOR + 1.52 + Math.floor(i / 3) * 0.05, 1288 + (i % 2) * 0.4, i * 0.2, false);
  }
  bBase.put(cachedCyl(0.16, 0.14, 0.4, 8), mat('iron'), compose(1374.4, Y_FLOOR + 1.68, 1287.7), { castShadow: false });
  putStrut(bBase, mat('bone'), 1374.4, Y_FLOOR + 1.8, 1287.7, 1374.7, Y_FLOOR + 2.5, 1287.5, 0.025, false);
  // Scroll cubby shelves (glass window scroll frames homage) on south wall.
  for (let i = 0; i < 4; i++) {
    putBox(bBase, 1.6, 1.2, 0.5, localMats.woodDark, 1368 + i * 3.2, Y_FLOOR + 5.5, 1303.4, 0, false);
    bBase.put(cachedCyl(0.14, 0.14, 1.2, 8), mat('bone'), compose(1367.7 + i * 3.2, Y_FLOOR + 5.5, 1303.1, 0, 0, Math.PI / 2), { castShadow: false });
    bBase.put(cachedCyl(0.14, 0.14, 1.2, 8), mat('bone'), compose(1368.3 + i * 3.2, Y_FLOOR + 5.5, 1303.1, 0, 0, Math.PI / 2), { castShadow: false });
  }
  // Mithril shirt Easter egg display stand against east wall at (1376, 1272).
  putBox(bBase, 0.9, 0.2, 0.9, mat('obsidian'), 1376, Y_FLOOR + 0.1, 1272, 0, false);
  putBox(bBase, 0.12, 1.8, 0.12, mat('darkTimber'), 1376, Y_FLOOR + 1.0, 1272, 0, false);
  putBox(bBase, 1.05, 1.15, 0.36, mat('iron'), 1376, Y_FLOOR + 1.95, 1272, 0, false);
  putBox(bBase, 0.3, 0.75, 0.34, mat('iron'), 1375.38, Y_FLOOR + 2.05, 1272, 0, false, 0, 0.35);
  putBox(bBase, 0.3, 0.75, 0.34, mat('iron'), 1376.62, Y_FLOOR + 2.05, 1272, 0, false, 0, -0.35);
  // Decorative scrying orb on pedestal away from room center test point.
  putBox(bBase, 1.0, 1.6, 1.0, mat('obsidian'), 1378, Y_FLOOR + 0.8, 1280, 0, false);
  const scryOrb = new THREE.Mesh(new THREE.SphereGeometry(0.55, 16, 12), localMats.palantirGlass);
  scryOrb.position.set(1378, Y_FLOOR + 2.1, 1280);
  sub.baradBase.add(scryOrb);

  // ---------------------------------------------------------------------------
  // 4. Gorgoroth watchtowers, roadside markers and props for 4 remaining camps.
  // ---------------------------------------------------------------------------
  const gBatch = makeBatch(sub.gorgoroth, 140, 'Gorgoroth Watchtowers & Camps');
  const isClearWatchSite = (x, z) => {
    if (trailClearanceAt(x, z).d <= 20) return false;
    if (distToBuiltRamps(x, z) <= 22) return false;
    for (const c of CAMPS) if (Math.hypot(x - c.x, z - c.z) < c.r + 12) return false;
    if (Math.hypot(x - ORODRUIN.x, z - ORODRUIN.z) <= 220) return false;
    if (lavaAt(x, z) !== null || mordorWaterAt(x, z) !== null) return false;
    for (const s of SPECIAL_SPAWNS) if (Math.hypot(x - s.x, z - s.z) <= 16) return false;
    if (Math.hypot(x - BX, z - BZ) < 128) return false;
    if (Math.hypot(x - SAMMATH.doorX, z - SAMMATH.doorZ) < 80) return false;
    let hMin = Infinity, hMax = -Infinity;
    for (const [ox, oz] of [[-6, -6], [6, -6], [-6, 6], [6, 6]]) {
      const h = groundAt(x + ox, z + oz);
      hMin = Math.min(hMin, h); hMax = Math.max(hMax, h);
    }
    return hMax - hMin < 9;
  };

  const watchCandidates = [];
  for (let i = 0; i < 80; i++) {
    const a = i * 2.399963;
    const r = 260 + (i % 7) * 32;
    const cx = BX - 60 + Math.cos(a) * r, cz = BZ + 120 + Math.sin(a) * r;
    watchCandidates.push([Math.round(cx), Math.round(cz)]);
  }
  watchCandidates.push([1450, 1340], [1420, 1530], [1460, 1260], [1465, 1470], [1245, 1595], [1375, 1620], [1500, 1390], [1290, 1560]);
  const watchSites = [];
  for (const [x, z] of watchCandidates) {
    if (watchSites.length >= 5) break;
    if (!isClearWatchSite(x, z)) continue;
    if (watchSites.some(([wx, wz]) => Math.hypot(wx - x, wz - z) < 48)) continue;
    watchSites.push([x, z]);
  }
  for (let wi = 0; wi < watchSites.length; wi++) {
    const [wx, wz] = watchSites[wi];
    const gy = groundAt(wx, wz);
    const h = 26 + (wi % 3) * 4;
    addBoxCol(wx, gy - 2, wz, 12, h + 2, 12);
    // Battered plinth foot + main keep + upper turret.
    putBox(gBatch, 12.6, 3.0, 12.6, mat('darkRock'), wx, gy + 0.5, wz, 0, true);
    putBox(gBatch, 12, h, 12, wi % 2 ? mat('basalt') : mat('darkIron'), wx, gy + h / 2, wz, 0, true);
    putBox(gBatch, 13.2, 2.0, 13.2, mat('obsidian'), wx, gy + h - 0.5, wz, 0, true);
    putBox(gBatch, 8.2, 8.5, 8.2, mat('obsidian'), wx, gy + h + 4.25, wz, 0, true);
    gBatch.put(new THREE.ConeGeometry(5.6, 12, 4), mat('darkIron'), compose(wx, gy + h + 14.5, wz, Math.PI / 4), { castShadow: true });
    for (let s = 0; s < 12; s++) {
      const side = Math.floor(s / 3), along = (s % 3 - 1) * 4.4;
      const ox = side === 0 ? along : side === 1 ? 6.4 : side === 2 ? -along : -6.4;
      const oz = side === 0 ? -6.4 : side === 1 ? along : side === 2 ? 6.4 : -along;
      gBatch.put(spikeGeo, mat('iron'), compose(wx + ox, gy + h + 1.2, wz + oz), { castShadow: false });
    }
    for (let side = 0; side < 4; side++) {
      const a = (side * Math.PI) / 2;
      const nx = Math.sin(a), nz = Math.cos(a);
      putBox(gBatch, 0.45, 5.2, 0.2, mat('emberGlow'), wx + nx * 6.06, gy + h * 0.62, wz + nz * 6.06, a, false);
      const bg = makeBannerGeo(3.6, 10);
      gBatch.put(bg, mat('redEyeBanner'), compose(wx + nx * 6.12, gy + h * 0.36 + 3, wz + nz * 6.12, a), { castShadow: false });
    }
  }

  // Roadside boundary posts / iron torch lanterns 9m off Sauron's Road and door road (no colliders).
  for (const route of [TRAIL_ROUTES.barad, TRAIL_ROUTES.doorRoad]) {
    for (let i = 0; i < route.length - 1; i++) {
      const A = route[i], B = route[i + 1];
      const dx = B[0] - A[0], dz = B[1] - A[1], L = Math.hypot(dx, dz);
      const nx = dz / L, nz = -dx / L;
      for (let d = 12; d < L - 6; d += 26) {
        for (const side of [-1, 1]) {
          const px = A[0] + (dx / L) * d + nx * 9 * side, pz = A[1] + (dz / L) * d + nz * 9 * side;
          if (trailClearanceAt(px, pz).d < 7.2) continue;
          if (!clearOfCauseways(px, pz, 2.5)) continue;
          if (lavaAt(px, pz) !== null || mordorWaterAt(px, pz) !== null) continue;
          if (px > 1210 && px < 1290 && Math.abs(pz - 1255) < 24) continue;
          const gy = groundAt(px, pz);
          putBox(gBatch, 0.55, 3.6, 0.55, mat('basalt'), px, gy + 1.8, pz, 0, false);
          putBox(gBatch, 0.42, 0.42, 0.42, mat('emberGlow'), px, gy + 3.8, pz, 0, false);
          putBox(gBatch, 0.7, 0.14, 0.7, mat('iron'), px, gy + 4.1, pz, 0, false);
        }
      }
    }
  }

  // Camp static props ONLY for the 4 remaining camps (banner flags & poles owned by CombatManager).
  const myCampIds = ['gorgoroth_camp', 'road_camp', 'barad_camp', 'morgul_camp'];
  const stakeItems = [];
  const stakeGeo = new THREE.ConeGeometry(0.24, 4.2, 5);
  stakeGeo.translate(0, 2.1, 0);
  let campHutTotal = 0;

  const buildOpenHut = (batch, hx, hz, ry) => {
    const gy = groundAt(hx, hz);
    const w = 5.2, h = 3.8, d = 4.4;
    const c = Math.cos(ry), s = Math.sin(ry);
    const toW = (lx, lz) => [hx + lx * c + lz * s, hz - lx * s + lz * c];
    for (const [lx, lz, ph] of [[-w / 2 + 0.25, d / 2 - 0.25, h], [w / 2 - 0.25, d / 2 - 0.25, h], [-w / 2 + 0.25, -d / 2 + 0.25, h + 1.4], [w / 2 - 0.25, -d / 2 + 0.25, h + 1.4]]) {
      const [px, pz] = toW(lx, lz);
      putBox(batch, 0.32, ph, 0.32, mat('darkTimber'), px, gy + ph / 2, pz, ry, false);
    }
    batch.put(cachedBox(w + 0.9, 0.22, d + 1.2), mat('hide'), compose(hx, gy + h + 0.65, hz, ry, -0.32, 0), { castShadow: true, receiveShadow: true });
    const [bx, bz] = toW(0, -d / 2 + 0.15);
    putBox(batch, w - 0.3, h + 1.0, 0.16, mat('hide'), bx, gy + (h + 1.0) / 2, bz, ry, false);
    for (const sx of [-1, 1]) {
      const [px, pz] = toW(sx * (w / 2 - 0.1), -d * 0.22);
      putBox(batch, 0.14, h - 0.4, d * 0.45, mat('hide'), px, gy + (h - 0.4) / 2, pz, ry, false);
    }
    const [rx, rz] = toW(0, 0.4);
    putBox(batch, w - 0.6, 0.08, d - 0.8, mat('slag'), rx, gy + 0.04, rz, ry, false);
    const [kx, kz] = toW(w * 0.28, 0.5);
    putBox(batch, 0.35, 0.3, 0.45, mat('bone'), kx, gy + 0.15, kz, ry + 0.5, false);
  };

  for (const camp of CAMPS) {
    if (!myCampIds.includes(camp.id)) continue;
    const [banX, banZ] = camp.banner;
    const placedHuts = [];
    for (let i = 0; i < 160 && placedHuts.length < 5; i++) {
      const a = i * 2.399963 + camp.x * 0.01;
      const r = camp.r * (0.55 + ((i * 7) % 31) / 100);
      const hx = camp.x + Math.cos(a) * r, hz = camp.z + Math.sin(a) * r;
      if (trailClearanceAt(hx, hz).d <= 13) continue;
      if (distToBuiltRamps(hx, hz) <= 14) continue;
      if (Math.hypot(hx - banX, hz - banZ) <= 8.5) continue;
      if (SPECIAL_SPAWNS.some((s) => Math.hypot(hx - s.x, hz - s.z) < 11)) continue;
      if (placedHuts.some(([px, pz]) => Math.hypot(px - hx, pz - hz) < 12)) continue;
      if (lavaAt(hx, hz) !== null || mordorWaterAt(hx, hz) !== null) continue;
      if (camp.id === 'barad_camp' && (hz <= 1320 || Math.hypot(hx - BX, hz - BZ) < 98)) continue;
      if (camp.id === 'morgul_camp' && Math.hypot(hx - 648, hz - 1508) < 46) continue;
      const ry = Math.atan2(camp.x - hx, camp.z - hz);
      buildOpenHut(gBatch, hx, hz, ry);
      placedHuts.push([hx, hz]);
      campHutTotal++;
    }

    // Open decorative palisade stake arcs (instanced, no colliders, off all trails/ramps).
    for (let k = 0; k < 110; k++) {
      const a = (k / 110) * Math.PI * 2;
      const sector = Math.sin(a * 3 + camp.z) > -0.25;
      if (!sector) continue;
      const pr = camp.r * 0.98;
      const px = camp.x + Math.cos(a) * pr, pz = camp.z + Math.sin(a) * pr;
      if (trailClearanceAt(px, pz).d <= 12) continue;
      if (distToBuiltRamps(px, pz) <= 14) continue;
      if (Math.hypot(px - banX, pz - banZ) <= 7.5) continue;
      if (SPECIAL_SPAWNS.some((s) => Math.hypot(px - s.x, pz - s.z) < 9)) continue;
      if (camp.id === 'barad_camp' && Math.hypot(px - BX, pz - BZ) < 98) continue;
      if (camp.id === 'morgul_camp' && Math.hypot(px - 648, pz - 1508) < 44) continue;
      const gy = groundAt(px, pz);
      stakeItems.push({ part: 'stake', x: px, y: gy - 0.3, z: pz, ry: a, rx: (k % 3 - 1) * 0.08 });
    }

    // 2 forge/fire bowls per camp with animated flames and light candidates.
    let fireCount = 0;
    for (let i = 0; i < 40 && fireCount < 2; i++) {
      const a = i * 1.7 + 0.6 + camp.x * 0.02;
      const r = 9 + (i % 5) * 2.6;
      const fx = camp.x + Math.cos(a) * r, fz = camp.z + Math.sin(a) * r;
      if (Math.hypot(fx - banX, fz - banZ) < 9.5) continue;
      if (trailClearanceAt(fx, fz).d < 11 || distToBuiltRamps(fx, fz) < 13) continue;
      if (SPECIAL_SPAWNS.some((s) => Math.hypot(fx - s.x, fz - s.z) < 11)) continue;
      if (camp.id === 'barad_camp' && (fz <= 1322 || Math.hypot(fx - BX, fz - BZ) < 98)) continue;
      const gy = groundAt(fx, fz);
      addBrazier(sub.gorgoroth, gBatch, fx, gy, fz, 1.15, true, camp.id === 'morgul_camp' ? 0x9ff0b4 : 0xff8433);
      fireCount++;
    }
    if (camp.id === 'morgul_camp') {
      // Pale green-tinted corpse-light lantern gems near Morgul garrison (local flavor).
      for (const [ox, oz] of [[-12, 10], [13, -9], [8, 14]]) {
        const lx = camp.x + ox, lz = camp.z + oz, gy = groundAt(lx, lz);
        if (trailClearanceAt(lx, lz).d < 9) continue;
        putBox(gBatch, 0.2, 2.6, 0.2, mat('darkIron'), lx, gy + 1.3, lz, 0, false);
        putBox(gBatch, 0.45, 0.5, 0.45, mat('morgulGlow'), lx, gy + 2.8, lz, 0, false);
      }
    }
  }
  if (stakeItems.length) {
    buildInstancedBuckets(sub.gorgoroth, {
      stake: { geometry: stakeGeo, material: mat('darkTimber'), castShadow: false, receiveShadow: true },
    }, stakeItems, { cellSize: 160 });
  }

  // ---------------------------------------------------------------------------
  // 5. Minas Morgul tower, courtyard, White Bridge arch/fang pillars, flowers, mist.
  // ---------------------------------------------------------------------------
  const mBatch = makeBatch(sub.morgul, 110, 'Minas Morgul & Morgul Vale');
  {
    const tx = 648, tz = 1508;
    addCylCol(tx, tz, 11, 20, 112);
    mBatch.put(cachedCyl(8, 11, 90, 8), mat('morgulStone'), compose(tx, 65, tz, Math.PI / 8), { castShadow: true });
    mBatch.put(cachedCyl(7.8, 8.4, 5, 8), mat('morgulStone'), compose(tx, 112, tz, Math.PI / 8), { castShadow: true });
    for (let k = 0; k < 8; k++) {
      const aVert = (k * Math.PI) / 4 + Math.PI / 8;
      const bx = tx + Math.sin(aVert) * 10.95, bz = tz + Math.cos(aVert) * 10.95;
      const txp = tx + Math.sin(aVert) * 7.95, tzp = tz + Math.cos(aVert) * 7.95;
      putBeam(mBatch, mat('paleBridge'), bx, 20, bz, txp, 110, tzp, 0.85, 0.85, false);
      // Corpse-light lancet windows on flat upper faces.
      const aFace = aVert + Math.PI / 8;
      for (const wy of [62, 82, 100]) {
        const rCirc = 11 - ((wy - 20) / 90) * 3;
        const apo = rCirc * Math.cos(Math.PI / 8);
        const wx = tx + Math.sin(aFace) * (apo + 0.06), wz = tz + Math.cos(aFace) * (apo + 0.06);
        if (wy === 62 && k % 2 === 1) continue;
        putBox(mBatch, 0.65, 7.5, 0.18, mat('morgulGlow'), wx, wy, wz, aFace, false);
      }
      // 8 pointed crown spike merlons.
      const aM = (k * Math.PI) / 4;
      mBatch.put(spikeGeo, mat('morgulStone'), compose(tx + Math.sin(aM) * 7.4, 113.5, tz + Math.cos(aM) * 7.4, aM, 0, 0, 3.0, 4.4, 3.0), { castShadow: false });
    }
    mBatch.put(new THREE.ConeGeometry(2.4, 15, 8), mat('paleBridge'), compose(tx, 119.5, tz), { castShadow: true });
    const beacon = new THREE.Mesh(new THREE.OctahedronGeometry(2.2, 0), mat('morgulGlow'));
    beacon.position.set(tx, 127.5, tz);
    beacon.layers.set(2);
    sub.morgul.add(beacon);
    const beamGeoM = new THREE.CylinderGeometry(4.2, 1.6, 150, 16, 1, true);
    const beamM = new THREE.Mesh(beamGeoM, localMats.morgulBeam);
    beamM.position.set(tx, 128 + 75, tz);
    beamM.layers.set(2);
    beamM.renderOrder = 5;
    sub.morgul.add(beamM);

    // Courtyard ring wall centered (650,1508) radius 34 with wide open north gate and trail clearance.
    const wcX = 650, wcZ = 1508, wR = 34, nSeg = 20;
    for (let k = 0; k < nSeg; k++) {
      const a0 = (k / nSeg) * Math.PI * 2, a1 = ((k + 1) / nSeg) * Math.PI * 2;
      const x0 = wcX + Math.cos(a0) * wR, z0 = wcZ + Math.sin(a0) * wR;
      const x1 = wcX + Math.cos(a1) * wR, z1 = wcZ + Math.sin(a1) * wR;
      const mx = (x0 + x1) / 2, mz = (z0 + z1) / 2;
      if (Math.abs(mx - 652) < 9.5 && mz < 1478) continue;
      const q1x = x0 * 0.75 + mx * 0.25, q1z = z0 * 0.75 + mz * 0.25;
      const q3x = x1 * 0.75 + mx * 0.25, q3z = z1 * 0.75 + mz * 0.25;
      if (trailClearanceAt(mx, mz).d < 7 || trailClearanceAt(q1x, q1z).d < 6.5 || trailClearanceAt(q3x, q3z).d < 6.5) continue;
      const dx = x1 - x0, dz = z1 - z0, Lc = Math.hypot(dx, dz);
      const rotSeg = Math.atan2(dx / Lc, dz / Lc);
      addBoxCol(mx, 21, mz, 2.0, 9, Lc + 0.6, rotSeg);
      putBox(mBatch, 2.0, 9, Lc + 0.6, mat('morgulStone'), mx, 25.5, mz, rotSeg, true);
      for (let c = -2; c <= 2; c++) {
        putBox(mBatch, 2.1, 1.3, 1.2, mat('morgulStone'), mx + (dx / Lc) * c * (Lc / 5.5), 30.65, mz + (dz / Lc) * c * (Lc / 5.5), rotSeg, false);
      }
    }
    // North gate flank towers outside x in [644,660] lane (inner faces 643.5 and 660.5).
    for (const gx of [640, 664]) {
      const gz = 1475;
      addCylCol(gx, gz, 3.5, 20, 35);
      mBatch.put(cachedCyl(3.2, 3.5, 15, 8), mat('morgulStone'), compose(gx, 27.5, gz, Math.PI / 8), { castShadow: true });
      mBatch.put(new THREE.ConeGeometry(3.5, 8, 8), mat('paleBridge'), compose(gx, 39, gz), { castShadow: true });
      putBox(mBatch, 0.5, 3.6, 0.2, mat('morgulGlow'), gx, 29, gz - 3.3, 0, false);
    }
    // Open-topped arch springing blocks flanking north gateway.
    putBox(mBatch, 3.6, 1.2, 2.4, mat('morgulStone'), 642.2, 34.8, 1475, 0, false);
    putBox(mBatch, 3.6, 1.2, 2.4, mat('morgulStone'), 661.8, 34.8, 1475, 0, false);

    // Ground-conforming courtyard flagstones (visual only, exact ground +3cm top).
    for (let gx = 630; gx <= 672; gx += 3.2) {
      for (let gz = 1480; gz <= 1532; gz += 3.2) {
        const dTower = Math.hypot(gx - 648, gz - 1508);
        const dCourt = Math.hypot(gx - 652, gz - 1506);
        if (dTower < 12.2 || dCourt > 24) continue;
        const gy = groundAt(gx, gz);
        putBox(mBatch, 2.7, 0.4, 2.7, mat('morgulStone'), gx, gy - 0.17, gz, 0, false);
      }
    }

    // 4 corrupted courtyard statues on plinths (colliders only on 1.6m plinths).
    for (const [sx, sz] of [[632, 1495], [670, 1495], [632, 1522], [670, 1522]]) {
      const gy = groundAt(sx, sz);
      addBoxCol(sx, gy - 0.2, sz, 1.6, 1.4, 1.6);
      putBox(mBatch, 1.6, 1.2, 1.6, mat('morgulStone'), sx, gy + 0.4, sz, 0, true);
      putBox(mBatch, 0.95, 1.9, 0.65, mat('darkRock'), sx, gy + 1.95, sz, 0.3, false);
      putBox(mBatch, 0.65, 0.65, 0.6, mat('darkRock'), sx, gy + 3.2, sz, 0.3, false);
      putBox(mBatch, 1.5, 0.35, 0.6, mat('darkRock'), sx, gy + 2.75, sz, 0.3, false);
      putBox(mBatch, 0.12, 0.09, 0.08, mat('morgulGlow'), sx - 0.14, gy + 3.24, sz + 0.3, 0.3, false);
      putBox(mBatch, 0.12, 0.09, 0.08, mat('morgulGlow'), sx + 0.14, gy + 3.24, sz + 0.3, 0.3, false);
    }
    addLightCand(652, 26, 1486, 0x88f0a6, 18, 48);
    addLightCand(640, 26, 1478, 0x88f0a6, 14, 42);
    addLightCand(655, 27, 1518, 0x88f0a6, 14, 44);
  }

  // Morgulduin White Bridge masonry arch & open-mouth fang pillars outside road lane.
  {
    const bx = MORGUL_BRIDGE.x, bz = MORGUL_BRIDGE.z, roadHalf = MORGUL_BRIDGE.roadHalfW;
    for (const xSide of [bx - 4.2, bx + 4.2]) {
      let prev = null;
      for (let i = 0; i <= 14; i++) {
        const phi = 0.34 + (i / 14) * (Math.PI - 0.68);
        const z = bz + Math.cos(phi) * 7.5, y = 13.6 + Math.sin(phi) * 7.5;
        if (prev) putBeam(mBatch, mat('paleBridge'), xSide, prev[0], prev[1], xSide, y, z, 1.15, 1.15, true);
        prev = [y, z];
      }
    }
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        const px = bx + sx * (roadHalf + 0.85), pz = bz + sz * 9.6;
        const gy = groundAt(px, pz);
        const baseY = Math.max(gy, MORGUL_BRIDGE.y - 0.5);
        // Sculpted stone jaw/skull block with dark mouth recess and pale fangs.
        putBox(mBatch, 2.2, 4.6, 2.2, mat('morgulStone'), px, baseY + 2.1, pz, 0, true);
        const faceZ = pz + sz * 1.12;
        putBox(mBatch, 1.3, 1.65, 0.12, localMats.pupil, px, baseY + 2.0, faceZ, 0, false);
        for (const fx of [-0.48, 0, 0.48]) {
          mBatch.put(new THREE.ConeGeometry(0.14, 0.65, 4), mat('paleBridge'), compose(px + fx, baseY + 2.5, faceZ + sz * 0.08, 0, 0, Math.PI), { castShadow: false });
          mBatch.put(new THREE.ConeGeometry(0.13, 0.55, 4), mat('paleBridge'), compose(px + fx, baseY + 1.45, faceZ + sz * 0.08), { castShadow: false });
        }
        for (const ex of [-0.55, 0.55]) {
          putBox(mBatch, 0.24, 0.24, 0.12, mat('morgulGlow'), px + ex, baseY + 3.45, faceZ, 0, false);
        }
        mBatch.put(new THREE.ConeGeometry(0.75, 2.2, 4), mat('morgulStone'), compose(px, baseY + 5.2, pz), { castShadow: false });
      }
    }
    addLightCand(bx, MORGUL_BRIDGE.y + 3, bz, 0x88f0a6, 14, 40);
  }

  // Pale poisonous luminous flowers on Morgulduin banks & meadow (instanced, off trails & water).
  {
    const flowerGeo = new THREE.OctahedronGeometry(0.34, 0);
    flowerGeo.scale(1.2, 0.42, 1.2);
    flowerGeo.translate(0, 0.32, 0);
    const stream = MORDOR_LAVA_FLOWS.find((f) => f.kind === 'morgulduin');
    const flowerItems = [];
    const randF = mulberry32(0x9A77E1);
    let attempts = 0;
    while (flowerItems.length < 340 && attempts < 6000) {
      attempts++;
      let fx, fz;
      if (attempts % 2 === 0 && stream) {
        const pts = stream.points;
        const si = Math.floor(randF() * (pts.length - 1));
        const t = randF();
        const ax = pts[si][0] + (pts[si + 1][0] - pts[si][0]) * t;
        const az = pts[si][1] + (pts[si + 1][1] - pts[si][1]) * t;
        const dx = pts[si + 1][0] - pts[si][0], dz = pts[si + 1][1] - pts[si][1];
        const L = Math.hypot(dx, dz) || 1;
        const lat = (randF() < 0.5 ? -1 : 1) * (5.5 + randF() * 10);
        fx = ax + (dz / L) * lat; fz = az - (dx / L) * lat;
      } else {
        fx = 610 + randF() * 100; fz = 1340 + randF() * 110;
      }
      if (trailClearanceAt(fx, fz).d <= 6) continue;
      if (mordorWaterAt(fx, fz) !== null || lavaAt(fx, fz) !== null) continue;
      if (Math.hypot(fx - 648, fz - 1508) < 13) continue;
      const gy = groundAt(fx, fz);
      if (physics.pointBlocked(fx, gy + 0.4, fz, 0.1)) continue;
      const sc = 0.75 + randF() * 0.65;
      flowerItems.push({ part: 'flower', x: fx, y: gy, z: fz, ry: randF() * 6.28, sx: sc, sy: sc, sz: sc });
    }
    if (flowerItems.length) {
      buildInstancedBuckets(sub.morgul, {
        flower: { geometry: flowerGeo, material: localMats.palePetal, castShadow: false, receiveShadow: false },
      }, flowerItems, { cellSize: 80 });
    }
  }

  // Cold green vapour mist sheets over Morgulduin & bridge (soft radial alpha shader, layer 2).
  const mistSheets = [];
  {
    const mistGeo = new THREE.PlaneGeometry(22, 16, 1, 1);
    mistGeo.rotateX(-Math.PI / 2);
    for (let i = 0; i < 8; i++) {
      const mx = 635 + i * 8.5, mz = 1376 + (i % 3 - 1) * 5.5;
      const my = Math.max(groundAt(mx, mz), 19.5) + 1.6 + (i % 3) * 0.55;
      const mesh = new THREE.Mesh(mistGeo, localMats.mist);
      mesh.position.set(mx, my, mz);
      mesh.layers.set(2);
      mesh.renderOrder = 4;
      sub.morgul.add(mesh);
      mistSheets.push({ mesh, baseX: mx, phase: i * 1.7 });
    }
  }

  poi(
    'minas_morgul_gate', 'mordor_lore', 655, 23, 1452, 6,
    'Enter the Vale of Morgul · 走近魔古尔城门',
    () => ({
      tengwar: 'Minas Morgul',
      title: 'Minas Ithil, Now Minas Morgul',
      sub: '明月之城沦为魔古尔之塔 · 魔古尔都因溪',
      lore: 'Once Minas Ithil, tower of the rising moon, the stronghold was corrupted into Minas Morgul and pours a sickly corpse-light down over the Morgulduin valley. Pale flowers still grow along the poisoned banks beneath its walls.（昔日的明月之塔米那斯伊希尔堕落为魔古尔之塔，苍白尸光笼罩魔古尔都因溪谷；溪岸仍开着惨白毒花。）',
      variant: 'morgul',
    }),
    { sourceNote: 'LotR IV.8-9; Peter Jackson ROTK (2003) Minas Morgul sequence.' },
  );

  // ---------------------------------------------------------------------------
  // 6. Tower of Cirith Ungol beside pass courtyard + Shelob's Lair grotto.
  // ---------------------------------------------------------------------------
  const cBatch = makeBatch(sub.cirith, 90, 'Cirith Ungol & Shelob Lair');
  const cirCX = CIRITH_UNGOL.x, cirCZ = CIRITH_UNGOL.z, cirY = CIRITH_UNGOL.y;
  addPlatCirc(cirCX, cirY, cirCZ, 10);
  cBatch.put(cachedCyl(10, 10.4, 0.5, 28), mat('ashStone'), compose(cirCX, cirY - 0.24, cirCZ), { castShadow: false, receiveShadow: true });

  // Candidate search for tower + external roof-stair position with strict route/spawn clearances.
  const spawnCourtyard = [1004, 1628], spawnShagrat = [1012, 1620];
  const localToWorldDir = (cx, cz, ux, uz, vx, vz, u, v) => [cx + ux * u + vx * v, cz + uz * u + vz * v];
  let towerSpot = null;
  for (let i = 0; i < 240 && !towerSpot; i++) {
    const a = 0.9 + i * 0.31;
    const rad = [25, 28, 31, 34, 37][i % 5];
    const tx = cirCX + Math.cos(a) * rad, tz = cirCZ + Math.sin(a) * rad;
    // u axis points outward from pass through tower; v perpendicular.
    const ux = (tx - cirCX) / rad, uz = (tz - cirCZ) / rad;
    const vx = -uz, vz = ux;
    const locC = (u, v) => localToWorldDir(tx, tz, ux, uz, vx, vz, u, v);
    const cornersOk = [[-7.5, -7.5], [7.5, -7.5], [-7.5, 7.5], [7.5, 7.5]].every(([u, v]) => {
      const [wx, wz] = locC(u, v);
      return trailClearanceAt(wx, wz).d > 8 && clearOfCauseways(wx, wz, 3.5);
    });
    if (!cornersOk || trailClearanceAt(tx, tz).d <= 16 || !clearOfCauseways(tx, tz, 7)) continue;
    if (Math.hypot(tx - spawnCourtyard[0], tz - spawnCourtyard[1]) <= 22) continue;
    if (Math.hypot(tx - spawnShagrat[0], tz - spawnShagrat[1]) <= 20) continue;
    // Keep all stair flights and landings clear of courtyard center and fixed spawns.
    let lanesOk = true;
    for (const [u, v0, v1] of [[8.5, -17, 17], [13.5, 17, -17], [18.5, -17, 17]]) {
      const [ax, az] = locC(u, v0), [bx, bz] = locC(u, v1);
      if (segDistXZ(cirCX, cirCZ, ax, az, bx, bz).d <= 14) { lanesOk = false; break; }
      if (segDistXZ(spawnCourtyard[0], spawnCourtyard[1], ax, az, bx, bz).d <= 7.5) { lanesOk = false; break; }
      if (segDistXZ(spawnShagrat[0], spawnShagrat[1], ax, az, bx, bz).d <= 7.5) { lanesOk = false; break; }
      for (const v of [v0, (v0 + v1) / 2, v1]) {
        const [wx, wz] = locC(u, v);
        if (trailClearanceAt(wx, wz).d < 6 || !clearOfCauseways(wx, wz, 2.5)) { lanesOk = false; break; }
      }
      if (!lanesOk) break;
    }
    if (lanesOk) {
      for (const [lu, lv] of [[11, 17], [16, -17], [12, 13]]) {
        const [wx, wz] = locC(lu, lv);
        if (Math.hypot(wx - cirCX, wz - cirCZ) < 16 || Math.hypot(wx - spawnCourtyard[0], wz - spawnCourtyard[1]) < 11 || Math.hypot(wx - spawnShagrat[0], wz - spawnShagrat[1]) < 11) lanesOk = false;
      }
    }
    if (lanesOk) {
      const [ax, az] = locC(8.5, -23), [bx, bz] = locC(8.5, -17);
      const yApp = groundAt(ax, az), yS = groundAt(bx, bz);
      if (yS - yApp < -0.3 || yS - yApp > 4.5) lanesOk = false;
      for (const vv of [-20, -23]) {
        const [wx, wz] = locC(8.5, vv);
        if (trailClearanceAt(wx, wz).d < 6 || !clearOfCauseways(wx, wz, 2.5)) lanesOk = false;
      }
    }
    if (!lanesOk) continue;
    if (lavaAt(tx, tz) !== null || mordorWaterAt(tx, tz) !== null) continue;
    towerSpot = { tx, tz, ux, uz, vx, vz };
  }

  const addVisualRampOn = (batch, w, thick, ax, az, ya, bx, bz, yb, material) => {
    const A = new THREE.Vector3(ax, ya, az), B = new THREE.Vector3(bx, yb, bz);
    const f = B.clone().sub(A);
    const L3 = f.length();
    f.normalize();
    const right = new THREE.Vector3(0, 1, 0).cross(f).normalize();
    const up = f.clone().cross(right).normalize();
    const m = new THREE.Matrix4().makeBasis(right, up, f);
    m.setPosition(A.clone().add(B).multiplyScalar(0.5).addScaledVector(up, -thick / 2));
    batch.put(cachedBox(w, thick, L3), material, m, { castShadow: true, receiveShadow: true });
  };

  let cirithRoofY = null;
  if (towerSpot) {
    const { tx, tz, ux, uz, vx, vz } = towerSpot;
    const rotU = Math.atan2(ux, uz); // local +Z along u (outward), local X along v
    const loc = (u, v) => localToWorldDir(tx, tz, ux, uz, vx, vz, u, v);
    let minCornerG = Infinity;
    for (const [u, v] of [[-6.5, -6.5], [6.5, -6.5], [-6.5, 6.5], [6.5, 6.5]]) {
      const [wx, wz] = loc(u, v);
      minCornerG = Math.min(minCornerG, groundAt(wx, wz));
    }
    const deckBase = Math.max(cirY, minCornerG + 0.5);
    const roofY = deckBase + 38;
    cirithRoofY = roofY;
    const tier1H = (deckBase + 14) - (minCornerG - 5);
    addBoxCol(tx, minCornerG - 5, tz, 12.5, tier1H, 12.5, rotU);
    putBox(cBatch, 12.5, tier1H, 12.5, mat('darkRock'), tx, minCornerG - 5 + tier1H / 2, tz, rotU, true);
    const t2Y0 = deckBase + 14, t2H = 12;
    addBoxCol(tx, t2Y0, tz, 10.8, t2H, 10.8, rotU);
    putBox(cBatch, 10.8, t2H, 10.8, mat('basalt'), tx, t2Y0 + t2H / 2, tz, rotU, true);
    const t3Y0 = deckBase + 26, t3H = 12;
    addBoxCol(tx, t3Y0, tz, 9.8, t3H, 9.8, rotU);
    putBox(cBatch, 9.8, t3H, 9.8, mat('darkIron'), tx, t3Y0 + t3H / 2, tz, rotU, true);

    // Three bastion tier stringcourses & overhanging battlement cornices.
    for (const [yy, ww] of [[deckBase, 13.2], [deckBase + 14, 12.4], [deckBase + 26, 11.6]]) {
      putBox(cBatch, ww, 0.9, ww, mat('ashStone'), tx, yy + 0.45, tz, rotU, false);
    }
    // Flat roof platform (~13m across) top at roofY, exact platform collider.
    addPlatRect(tx, roofY, tz, 12.5, 12.5, rotU);
    putBox(cBatch, 12.5, 0.8, 12.5, mat('ashStone'), tx, roofY - 0.4, tz, rotU, true);
    // Merlons on roof edge (visual only, leave clear walkable flat roof).
    for (let i = -2; i <= 2; i++) {
      for (const [uu, vv] of [[i * 2.6, -5.95], [i * 2.6, 5.95], [-5.95, i * 2.6]]) {
        const [wx, wz] = loc(uu, vv);
        putBox(cBatch, 0.85, 1.2, 1.4, mat('ashStone'), wx, roofY + 0.6, wz, rotU, false);
      }
    }

    // Round turret on side facing pass (west side of bastion relative to pass), red-lit slits.
    const [ttx, ttz] = loc(-6.4, -1.5);
    addCylCol(ttx, ttz, 2.4, deckBase - 4, roofY - 4);
    cBatch.put(cachedCyl(2.3, 2.4, (roofY - 4) - (deckBase - 4), 12), mat('basalt'), compose(ttx, (roofY - 4 + deckBase - 4) / 2, ttz), { castShadow: true });
    cBatch.put(new THREE.ConeGeometry(2.6, 6.5, 12), mat('darkIron'), compose(ttx, roofY - 0.75, ttz), { castShadow: true });
    for (let j = 0; j < 4; j++) {
      const a = (j / 4) * Math.PI * 2 + 0.4;
      putBox(cBatch, 0.28, 3.6, 0.16, mat('emberGlow'), ttx + Math.sin(a) * 2.36, roofY - 14, ttz + Math.cos(a) * 2.36, a, false);
    }

    // SE main gate facade facing pass courtyard (-u side): dark doorway arch & jambs, solid tower behind.
    const [fgx, fgz] = loc(-6.3, 0);
    putBox(cBatch, 0.22, 6.4, 3.6, localMats.pupil, fgx, deckBase + 3.2, fgz, rotU, false);
    for (const side of [-1, 1]) {
      const [jx, jz] = loc(-6.5, side * 2.15);
      putBox(cBatch, 0.9, 7.2, 0.9, mat('ashStone'), jx, deckBase + 3.6, jz, rotU, true);
    }
    const [lgx, lgz] = loc(-6.6, 0);
    putBox(cBatch, 1.0, 1.2, 5.6, mat('ashStone'), lgx, deckBase + 7.0, lgz, rotU, false);

    // External switchback stair on outer side: 3 flights of exact addRamp + landing platforms.
    const rise = (roofY - groundAt(...loc(8.5, -17))) / 3;
    const yStart = groundAt(...loc(8.5, -17));
    const flights = [
      { u: 8.5, v0: -17, v1: 17, ya: yStart, yb: yStart + rise },
      { u: 13.5, v0: 17, v1: -17, ya: yStart + rise, yb: yStart + rise * 2 },
      { u: 18.5, v0: -17, v1: 17, ya: yStart + rise * 2, yb: roofY },
    ];
    for (const fl of flights) {
      const [ax, az] = loc(fl.u, fl.v0), [bx, bz] = loc(fl.u, fl.v1);
      const len = Math.hypot(bx - ax, bz - az);
      const cx = (ax + bx) / 2, cz = (az + bz) / 2, rotF = Math.atan2(bx - ax, bz - az);
      physics.addRamp(cx, cz, 3.2, len, fl.ya, fl.yb, rotF);
      addVisualRampOn(cBatch, 3.2, 0.65, ax, az, fl.ya, bx, bz, fl.yb, mat('ashStone'));
    }
    // Entry ramp from natural ground at v=-23 up to flight 1 start (no floating start pad).
    const [eAx, eAz] = loc(8.5, -23), [eBx, eBz] = loc(8.5, -17);
    const yEntry = groundAt(eAx, eAz);
    const eLen = Math.hypot(eBx - eAx, eBz - eAz);
    physics.addRamp((eAx + eBx) / 2, (eAz + eBz) / 2, 3.2, eLen, yEntry, yStart, Math.atan2(eBx - eAx, eBz - eAz));
    addVisualRampOn(cBatch, 3.2, 0.65, eAx, eAz, yEntry, eBx, eBz, yStart, mat('ashStone'));
    // Landings between switchback lanes (all flat platforms -> supportAt smooth).
    const [l1x, l1z] = loc(11.0, 17.0);
    addPlatRect(l1x, yStart + rise, l1z, 9.0, 9.0, rotU);
    putBox(cBatch, 9.0, 0.7, 9.0, mat('ashStone'), l1x, yStart + rise - 0.35, l1z, rotU, true);
    const [l2x, l2z] = loc(16.0, -17.0);
    addPlatRect(l2x, yStart + rise * 2, l2z, 9.0, 9.0, rotU);
    putBox(cBatch, 9.0, 0.7, 9.0, mat('ashStone'), l2x, yStart + rise * 2 - 0.35, l2z, rotU, true);
    // Bridge landing from flight 3 end onto roof deck (overlaps both tops at exact roofY).
    const [brx, brz] = loc(12.0, 13.0);
    addPlatRect(brx, roofY, brz, 15, 17, rotU);
    putBox(cBatch, 15, 0.8, 17, mat('ashStone'), brx, roofY - 0.4, brz, rotU, true);
  }

  // Partial low courtyard parapet on outer arcs away from ramps & viewpoints.
  for (let k = 0; k < 16; k++) {
    const a = (k / 16) * Math.PI * 2 + 0.1;
    const px = cirCX + Math.cos(a) * 15.5, pz = cirCZ + Math.sin(a) * 15.5;
    if (trailClearanceAt(px, pz).d < 8.5 || !clearOfCauseways(px, pz, 5)) continue;
    if (Math.hypot(px - 1002, pz - 1634) < 5) continue;
    const ry = Math.atan2(-Math.sin(a), Math.cos(a));
    addBoxCol(px, cirY - 0.2, pz, 0.8, 1.5, 3.4, ry);
    putBox(cBatch, 0.8, 1.5, 3.4, mat('ashStone'), px, cirY + 0.55, pz, ry, true);
  }

  poi(
    'cirith_tower_lore', 'mordor_lore', 1002, 97, 1634, 5,
    'Survey the Tower of Cirith Ungol · 眺望奇立斯乌苟高塔',
    () => ({
      tengwar: 'Cirith Ungol',
      title: 'The Tower of Cirith Ungol',
      sub: '奇立斯乌苟之塔 · 三层堡垒与红缝圆塔',
      lore: 'Three great bastion tiers rise beside the narrow pass courtyard, with a round turret pierced by red-lit slits on its western side. From its flat roof lookouts see both toward Mordor’s plains and back toward Morgul Vale.（三层堡垒高踞隘口庭院旁，西侧圆塔射出红光细缝；平顶瞭望台可远眺魔多平原与魔古尔山谷。）',
      variant: 'mordor',
    }),
    { sourceNote: 'Tolkien Gateway / LotR IV.9, VI.1 tower description; GEO-SYNTHESIS finding #12.' },
  );

  // Shelob's Lair grotto: arch mouth aligned on exact zone spawn->camera vector.
  {
    const zShelob = { x: SHELOB_LAIR.x, y: SHELOB_LAIR.y, z: SHELOB_LAIR.z, camYaw: -0.24, camPitch: 0.12, camDist: 7 };
    const camX = zShelob.x + Math.sin(zShelob.camYaw) * Math.cos(zShelob.camPitch) * zShelob.camDist;
    const camZ = zShelob.z + Math.cos(zShelob.camYaw) * Math.cos(zShelob.camPitch) * zShelob.camDist;
    // Outward mouth normal from arch guess toward camera, then place arch front 1.2m SSE of spawn
    // so spawn stands 1.2m inside threshold and camera sits ~5.7m outside looking straight in.
    let outX = camX - (SHELOB_LAIR.x - 0.6), outZ = camZ - (SHELOB_LAIR.z - 3.5);
    const outL = Math.hypot(outX, outZ);
    outX /= outL; outZ /= outL;
    const inGX = -outX, inGZ = -outZ;
    const perpGX = -inGZ, perpGZ = inGX;
    const frontX = SHELOB_LAIR.x + outX * 1.2, frontZ = SHELOB_LAIR.z + outZ * 1.2;
    const floorG = zShelob.y;
    const rotG = Math.atan2(inGX, inGZ);
    const gw = (s, lat) => [frontX + inGX * s + perpGX * lat, frontZ + inGZ * s + perpGZ * lat];
    const gBox = (s, lat, y0, w, h, d, material, collide = true) => {
      const [wx, wz] = gw(s, lat);
      if (collide) addBoxCol(wx, y0, wz, w, h, d, rotG);
      putBox(cBatch, w, h, d, material, wx, y0 + h / 2, wz, rotG, true);
    };

    // Side piers & side rock walls (inner faces at |lat|=3.8m -> 7.6m wide clear mouth), full alcove depth.
    for (const side of [-1, 1]) {
      gBox(5.0, side * 5.2, floorG - 0.5, 2.8, 5.9, 10.5, mat('basalt'), true);
      // Outer flank rock base colliders outside piers if far from Cirith stairs leg 0.
      const [fx, fz] = gw(5.0, side * 7.2);
      const leg0D = segDistXZ(fx, fz, CIRITH_STAIRS_PTS[0][0], CIRITH_STAIRS_PTS[0][1], CIRITH_STAIRS_PTS[1][0], CIRITH_STAIRS_PTS[1][1]).d;
      if (leg0D > 11.5) {
        addBoxCol(fx, floorG - 0.8, fz, 2.4, 8.2, 10.2, rotG);
        putBox(cBatch, 2.4, 8.2, 10.2, mat('darkRock'), fx, floorG + 3.3, fz, rotG, true);
      }
    }
    // Continuous ceiling slab & arch lintel bottom at floorG + 5.4 = 27.6m.
    gBox(5.0, 0, floorG + 5.4, 11.4, 2.8, 11.4, mat('darkRock'), true);
    // Stepped chunky rock arch voussoirs & mound crown above lintel collider (no extra upper colliders).
    for (let i = 0; i <= 10; i++) {
      const a = (i / 10) * Math.PI;
      const lat = Math.cos(a) * 5.1, y = floorG + 5.3 + Math.sin(a) * 4.6;
      const [bx, bz] = gw(0.4, lat);
      putBox(cBatch, 2.1, 1.7, 2.4, i % 2 ? mat('darkRock') : mat('basalt'), bx, y, bz, rotG, true, 0, (a - Math.PI / 2) * 0.35);
    }
    for (const [s, hScale] of [[1.5, 1.0], [5.5, 1.25], [9.2, 1.05]]) {
      const [mx, mz] = gw(s, 0);
      cBatch.put(cachedCyl(5.5 * hScale, 8.2 * hScale, 5.5, 8), mat('darkRock'), compose(mx, floorG + 10.4, mz, rotG), { castShadow: true });
    }
    // Back wall sealing deep end of grotto.
    gBox(10.2, 0, floorG - 0.5, 11.4, 6.4, 1.6, mat('darkRock'), true);

    // Pale silvery web strands along side walls & back corners (never across |lat|<1.8 lane).
    const silkRand = mulberry32(0x5E10B);
    for (let i = 0; i < 34; i++) {
      const side = i % 2 === 0 ? -1 : 1;
      const s0 = 0.8 + silkRand() * 8.2;
      const latA = side * (3.65 - silkRand() * 0.35);
      const latB = side * (2.05 + silkRand() * 1.2);
      const yA = floorG + 0.8 + silkRand() * 4.3;
      const yB = floorG + 0.8 + silkRand() * 4.3;
      const [x0, z0] = gw(s0, latA), [x1, z1] = gw(Math.min(9.2, s0 + (silkRand() - 0.5) * 2.8), latB);
      putStrut(cBatch, localMats.webSilk, x0, yA, z0, x1, yB, z1, 0.02, false);
    }
    // 3 hanging cocoon bundles with silk threads, bottoms 2.2m above floor (walk-under height).
    for (const [sC, latC] of [[3.6, -2.85], [6.2, 2.85], [8.3, -2.7]]) {
      const [cx, cz] = gw(sC, latC);
      const cocoon = new THREE.SphereGeometry(1, 12, 10);
      cocoon.scale(0.45, 0.95, 0.45);
      cBatch.put(cocoon, mat('bone'), compose(cx, floorG + 3.15, cz), { castShadow: false });
      putStrut(cBatch, localMats.webSilk, cx, floorG + 5.4, cz, cx, floorG + 4.08, cz, 0.022, false);
    }
    // Old bones on side floor & dark floor stains (visual only).
    for (let i = 0; i < 14; i++) {
      const side = i % 2 ? -1 : 1;
      const [bx, bz] = gw(2.5 + (i % 7) * 0.95, side * (2.4 + (i % 3) * 0.3));
      putBox(cBatch, 0.5, 0.12, 0.16, mat('bone'), bx, floorG + 0.07, bz, rotG + i * 0.7, false);
    }
    // Dim pale cyan bioluminescent fungi dots on deep rock walls.
    for (let i = 0; i < 22; i++) {
      const side = i % 3 === 0 ? 0 : (i % 2 ? -1 : 1);
      const lat = side === 0 ? -3.0 + (i % 10) * 0.62 : side * 3.72;
      const s = side === 0 ? 9.32 : 3.0 + (i * 0.73) % 5.8;
      const [dx, dz] = gw(s, lat);
      putBox(cBatch, side === 0 ? 0.14 : 0.08, 0.14, side === 0 ? 0.08 : 0.14, localMats.bioGlow, dx, floorG + 1.2 + (i % 6) * 0.62, dz, rotG, false);
    }

    const [poiX, poiZ] = gw(5.0, 2.35);
    poi(
      'shelob_web', 'mordor_lore', poiX, floorG + 1.1, poiZ, 5,
      'Inspect the Spider’s Lair · 查看蜘蛛洞遗迹',
      () => ({
        tengwar: 'Shelob',
        title: 'Shelob’s Lair',
        sub: '尸罗巢穴 · 蛛丝与茧囊',
        lore: 'Shelob’s tunnel above Cirith Ungol is strung with pale strands and hanging cocoons. The grotto blends the book’s lightless tunnel and Peter Jackson’s Return of the King lair with the cave entrance motif of LEGO 9470 Shelob Attacks.（蛛丝与悬茧交织的幽暗石廊融合原著隧道、电影《王者归来》尸罗巢穴场景与乐高 9470 洞穴入口意象。）',
        variant: 'morgul',
      }),
      { sourceNote: 'LotR IV.9-10; Peter Jackson ROTK (2003); LEGO 9470 Shelob Attacks motif.' },
    );
  }

  // ---------------------------------------------------------------------------
  // 7. Sea of Nurnen water, ash-farmland patchwork and overlook parapet.
  // ---------------------------------------------------------------------------
  const nBatch = makeBatch(sub.nurnen, 180, 'Nurnen Vista');
  {
    const lk = NURNEN_LAKE;
    const lakeGeo = new THREE.CircleGeometry(1, 64);
    lakeGeo.scale(lk.rx * 0.99, lk.rz * 0.99, 1);
    lakeGeo.rotateX(-Math.PI / 2);
    const lakeMesh = new THREE.Mesh(lakeGeo, localMats.lakeWater);
    lakeMesh.position.set(lk.x, lk.waterY, lk.z);
    lakeMesh.layers.set(2);
    lakeMesh.receiveShadow = false;
    sub.nurnen.add(lakeMesh);
  }

  // Nurn cultivated field terraces on gentle Nurn slopes north of lake (z > 1760 vista plain).
  let fieldCount = 0;
  {
    const pitchX = 28, pitchZ = 22;
    for (let ix = 0; ix < 29 && fieldCount < 120; ix++) {
      for (let iz = 0; iz < 15 && fieldCount < 120; iz++) {
        const jx = ((ix * 13 + iz * 7) % 5 - 2) * 0.75, jz = ((ix * 5 + iz * 11) % 5 - 2) * 0.75;
        const cx = 880 + (ix + 0.5) * pitchX + jx;
        const cz = 1724 + (iz + 0.5) * pitchZ + jz;
        const ex = (cx - NURNEN_LAKE.x) / (NURNEN_LAKE.rx * 1.08), ez = (cz - NURNEN_LAKE.z) / (NURNEN_LAKE.rz * 1.08);
        if (ex * ex + ez * ez < 1) continue;
        const w = 20 + ((ix * 3 + iz) % 3) * 1.5, d = 13 + ((ix + iz) % 3) * 1.2;
        const corners = [[-w / 2, -d / 2], [w / 2, -d / 2], [-w / 2, d / 2], [w / 2, d / 2]].map(([ox, oz]) => groundAt(cx + ox, cz + oz));
        const hMin = Math.min(...corners), hMax = Math.max(...corners);
        if (hMax - hMin >= 2.5) continue;
        if (lavaAt(cx, cz) !== null) continue;
        const topY = hMax + 0.08, h = (hMax - hMin) + 1.0;
        putBox(nBatch, w, h, d, fieldMats[(ix + iz * 2) % fieldMats.length], cx, topY - h / 2, cz, 0, false);
        putBox(nBatch, w, 0.22, 0.4, mat('darkRock'), cx, topY + 0.08, cz - d / 2 + 0.2, 0, false);
        putBox(nBatch, w, 0.22, 0.4, mat('darkRock'), cx, topY + 0.08, cz + d / 2 - 0.2, 0, false);
        if ((ix + iz) % 4 === 0) {
          putBox(nBatch, w + 2, 0.12, 0.9, localMats.waterDark, cx, topY + 0.03, cz + d / 2 + 1.2, 0, false);
        }
        fieldCount++;
      }
    }
  }

  // Overlook terrace parapet on north/back arc only (south lake vista & ramp arrival open).
  {
    const ox = NURNEN_OVERLOOK.x, oz = NURNEN_OVERLOOK.z;
    const last = NURNEN_OVERLOOK_RAMP_PTS[NURNEN_OVERLOOK_RAMP_PTS.length - 1];
    const prev = NURNEN_OVERLOOK_RAMP_PTS[NURNEN_OVERLOOK_RAMP_PTS.length - 2];
    // Direction from terrace center back down incoming ramp (outward arrival direction).
    const backAng = Math.atan2(prev[1] - last[1], prev[0] - last[0]);
    const vistaAng = Math.PI / 2; // +Z south toward Sea of Nurnen
    const rP = 9.6;
    for (let i = 0; i < 28; i++) {
      const a = (i / 28) * Math.PI * 2;
      if (Math.sin(a) > -0.08) continue; // strictly z < center (north half)
      if (Math.abs(angleDiff(a, backAng)) < 0.9 || Math.abs(angleDiff(a, vistaAng)) < 0.9) continue;
      const px = ox + Math.cos(a) * rP, pz = oz + Math.sin(a) * rP;
      if (trailClearanceAt(px, pz).d < 6.5) continue;
      const gy = groundAt(px, pz);
      const ry = Math.atan2(-Math.sin(a), Math.cos(a));
      addBoxCol(px, gy - 0.2, pz, 0.8, 1.35, 2.25, ry);
      putBox(nBatch, 0.8, 1.35, 2.25, mat('basalt'), px, gy + 0.475, pz, ry, true);
    }
    const px = 1292, pz = 1674, pgy = groundAt(px, pz);
    addBoxCol(px, pgy - 0.1, pz, 1.2, 1.1, 0.8);
    putBox(nBatch, 1.2, 1.0, 0.8, mat('obsidian'), px, pgy + 0.4, pz, 0.2, false);
  }

  // ---------------------------------------------------------------------------
  // Build all batched static geometry and gather draw-call / triangle stats.
  // ---------------------------------------------------------------------------
  let batchMeshCount = extraBatchMeshes, totalTrianglesApprox = extraTriangles;
  for (const entry of batchers) {
    const out = entry.b.build({ name: `${entry.name} Batch`, parent: entry.parent });
    batchMeshCount += out.stats.meshCount;
    totalTrianglesApprox += out.stats.triangles;
  }

  let meshCount = 0, instancedMeshCount = 0, nonBatchTris = 0;
  root.traverse((o) => {
    if (o.isInstancedMesh) instancedMeshCount++;
    if (o.isMesh) {
      meshCount++;
      if (!o.userData.spatialBucket) {
        const g = o.geometry;
        const tri = g.index ? g.index.count / 3 : (g.attributes.position ? g.attributes.position.count / 3 : 0);
        nonBatchTris += tri * (o.isInstancedMesh ? o.count : 1);
      }
    }
  });
  totalTrianglesApprox += nonBatchTris;

  const _q = new THREE.Quaternion();
  let lastAppliedGateAngle = -1;
  const gateSpeed = BARAD_GATE_MAX / 2.4;

  const update = (t = 0, dt = 0.016, playerPos = null, isBird = false) => {
    const time = Number.isFinite(t) ? t : 0;
    const stepDt = Number.isFinite(dt) ? Math.max(0, Math.min(0.25, dt)) : 0.016;
    const px = playerPos && Number.isFinite(playerPos.x) ? playerPos.x : 0;
    const pz = playerPos && Number.isFinite(playerPos.z) ? playerPos.z : 0;
    const st = baradGateState;
    const dist = Math.hypot(px - 1270.8, pz - 1255);
    const inSafe = Math.abs(px - 1270.8) < 6 && Math.abs(pz - 1255) < 7;
    if (dist > 60) gateManualClose = false;

    if (st.forceOpen) st.targetOpen = true;
    else if (!isBird && inSafe) st.targetOpen = true;
    else if (!isBird && dist <= 42 && !gateManualClose) st.targetOpen = true;
    else if ((dist > 54 || isBird) && !inSafe) st.targetOpen = false;

    const targetAngle = st.targetOpen ? BARAD_GATE_MAX : 0;
    const prevAngle = st.openAngle;
    if (st.openAngle < targetAngle) st.openAngle = Math.min(targetAngle, st.openAngle + gateSpeed * stepDt);
    else if (st.openAngle > targetAngle) st.openAngle = Math.max(targetAngle, st.openAngle - gateSpeed * stepDt);
    st.angle = st.openAngle;
    st.isOpen = st.openAngle > 1.2;

    if (Math.abs(st.openAngle - lastAppliedGateAngle) > 1e-6) {
      applyLeafAngle(st.openAngle);
      gateWheel.rotation.z += (st.openAngle - prevAngle) * 4;
      lastAppliedGateAngle = st.openAngle;
    }

    // Eye pan/tilt like Technic pivot (never flat spin) + searchlight along pivot +Z.
    const yaw = baseYaw + Math.sin(time * 0.13) * 0.85;
    const pitch = 0.64 + Math.sin(time * 0.09) * 0.05;
    eyePivot.rotation.set(pitch, yaw, 0);
    eyeGroup.updateMatrixWorld(true);
    eyePivot.getWorldQuaternion(_q);
    eyeState.dir.set(0, 0, 1).applyQuaternion(_q).normalize();
    eyeState.yaw = yaw;
    beamMat.uniforms.uTime.value = time;
    eyeInner.scale.setScalar(EYE_INNER_SCALE * (1 + 0.03 * Math.sin(time * 2.1)));

    stackA.rotation.y = time * 0.12;
    stackB.rotation.y = -time * 0.09;
    ladderPivot.rotation.y = Math.sin(time * 0.25) * 0.2;
    cagePivot.rotation.z = Math.sin(time * 0.6) * 0.025;
    palantirInner.rotation.y = time * 0.4;
    localMats.morgulBeam.uniforms.uStrength.value = 0.16 + 0.04 * Math.sin(time * 1.1);
    if (localMats.eyeHalo) localMats.eyeHalo.uniforms.uTime.value = time;
    localMats.mist.uniforms.uTime.value = time;
    for (const m of mistSheets) m.mesh.position.x = m.baseX + Math.sin(time * 0.11 + m.phase) * 3.5;

    for (const f of flames) {
      const fl = 1 + 0.2 * Math.sin(time * 11.3 + f.phase) + 0.09 * Math.sin(time * 24.1 + f.phase * 2.3);
      const sw = 1 + 0.1 * Math.sin(time * 8.7 + f.phase * 1.7);
      f.group.scale.set(f.baseScale * sw, f.baseScale * fl, f.baseScale * sw);
    }
  };
  update(0, 0, { x: 0, z: 0 }, false);

  const stats = {
    platformCallsApplied: mine.length,
    byPrefix,
    skippedIsenmouthe,
    sammathBridgeAdded,
    baradRoomCount: 6,
    poiCount: interactables.length,
    batchMeshCount,
    instancedMeshCount,
    totalTrianglesApprox: Math.round(totalTrianglesApprox),
    towerCrownY: BARAD_DUR.crownY,
    eyeY: BARAD_DUR.eyeY,
    baradFloorY: Y_FLOOR,
    meshCount,
    lightCount: lights.length,
    watchtowerCount: watchSites.length,
    campHutCount: campHutTotal,
    fieldCount,
  };

  return {
    group: root,
    interactables,
    update,
    lights,
    eyeState,
    baradGateState,
    baradGateBoxes: [boxN, boxS],
    gateStates: { barad_dur: baradGateState },
    toggleBaradGate,
    stats,
  };
}
