import * as THREE from 'three';
import { SpatialBatcher, buildInstancedBuckets, compose } from './batcher.js';
import { boxGeo, cylGeo } from './textures.js';
import {
  MORANNON, ISENMOUTHE, CAMPS,
  mordorTargetHeight, trailClearanceAt, mordorWaterAt, lavaAt, getTask5PlatformCalls,
} from './mordor-geo.js';

export const MAX_OPEN = 1.50;
const GATE_HALF_WIDTH = 20;
const GATE_SPEED = MAX_OPEN / 2.6;

export function computeMorannonLeafOBB(side, openAngle, pivotX = 960, pivotZ = 920) {
  const isLeft = side === 'left';
  const px = isLeft ? pivotX - GATE_HALF_WIDTH : pivotX + GATE_HALF_WIDTH;
  const lx = isLeft ? 10 : -10;
  const rotY = (isLeft ? -openAngle : openAngle) || 0;
  return {
    cx: px + lx * Math.cos(rotY),
    cz: pivotZ - lx * Math.sin(rotY),
    rotY,
    hw: 10,
    hd: 0.7,
  };
}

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

function makeBannerPlane(w, h) {
  const g = new THREE.PlaneGeometry(w, h, 6, 12);
  const pos = g.attributes.position, uv = g.attributes.uv;
  for (let i = 0; i < pos.count; i++) {
    const u = uv.getX(i), v = uv.getY(i);
    const hang = 1 - v;
    pos.setZ(i, Math.sin(u * Math.PI * 2.2) * 0.32 * hang + Math.sin(v * Math.PI * 2) * 0.08 * hang);
  }
  g.computeVertexNormals();
  return g;
}

function makeSlopedBasis(ax, ay, az, bx, by, bz) {
  const delta = new THREE.Vector3(bx - ax, by - ay, bz - az);
  const lenHyp = delta.length();
  const xAxis = delta.clone().divideScalar(lenHyp || 1);
  const yAxis = new THREE.Vector3(0, 1, 0).addScaledVector(xAxis, -xAxis.y).normalize();
  const zAxis = new THREE.Vector3().crossVectors(xAxis, yAxis).normalize();
  return { xAxis, yAxis, zAxis, lenHyp };
}

function slopedMatrix(basis, cx, cy, cz) {
  const m = new THREE.Matrix4().makeBasis(basis.xAxis, basis.yAxis, basis.zAxis);
  m.setPosition(cx, cy, cz);
  return m;
}

export function buildMordorOuterWorks(scene, M, T, physics, mordorMats) {
  void M; void T;
  const mats = mordorMats || {};
  const group = new THREE.Group();
  group.name = 'Mordor outer works';
  if (scene && typeof scene.add === 'function') scene.add(group);

  const groundAt = (x, z) => (
    physics && typeof physics.heightAt === 'function' ? physics.heightAt(x, z) : mordorTargetHeight(x, z)
  );

  const addStaticBox = (x, y0, z, w, h, d, rotY = 0) => {
    if (physics && typeof physics.addBox === 'function') return physics.addBox(x, y0, z, w, h, d, rotY);
    return undefined;
  };
  const addStaticRamp = (x, z, w, len, y0, y1, rotY = 0) => {
    if (physics && typeof physics.addRamp === 'function') physics.addRamp(x, z, w, len, y0, y1, rotY);
  };
  const addPlatformRect = (x, y, z, w, d, rotY = 0) => {
    if (physics && typeof physics.addPlatformRect === 'function') physics.addPlatformRect(x, y, z, w, d, rotY);
  };
  const addPlatformCircle = (x, y, z, r) => {
    if (physics && typeof physics.addPlatformCircle === 'function') physics.addPlatformCircle(x, y, z, r);
  };
  const addCylinderCollider = (x, z, r, y0, y1) => {
    if (physics && typeof physics.addCylinder === 'function') physics.addCylinder(x, z, r, y0, y1);
  };

  const trailGroup = new THREE.Group();
  trailGroup.name = 'Trail & Dagorlad props';
  const gateGroup = new THREE.Group();
  gateGroup.name = 'Morannon Black Gate';
  const udunGroup = new THREE.Group();
  udunGroup.name = 'Udun valley works';
  const isenGroup = new THREE.Group();
  isenGroup.name = 'Isenmouthe works';
  group.add(trailGroup, gateGroup, udunGroup, isenGroup);

  const interactables = [];
  const lights = [];
  const flames = [];
  const leverWheels = [];
  const leverBeams = [];
  const tempGeos = new Set();
  const rand = mulberry32(0x4D6F7264);

  const tmpGeo = (g) => { tempGeos.add(g); return g; };
  const unitBox = tmpGeo(new THREE.BoxGeometry(1, 1, 1));
  const spikeGeo = tmpGeo(new THREE.ConeGeometry(0.28, 2.8, 4));
  spikeGeo.translate(0, 1.4, 0);

  // Local transparent layer-2 flame materials (never mutate shared mordorMats).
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
  const flameGeos = [flameOuterGeo, flameCoreGeo];
  let flamePhaseCounter = 0;

  const addFlame = (parent, x, y, z, scale = 1, withLight = true) => {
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
    fg.scale.set(scale, scale, scale);
    parent.add(fg);
    flames.push({ group: fg, baseScale: scale, phase: (flamePhaseCounter++ * 1.93) % 6.283 });
    if (withLight) {
      lights.push({ x, y: y + 1.6 * scale, z, color: 0xff8433, intensity: 16, range: 46 });
    }
    return fg;
  };

  const makeFirePit = (parent, batcher, x, z, scale = 1, withLight = true) => {
    const y = groundAt(x, z);
    batcher.put(unitBox, mats.basalt, compose(x, y + 0.18, z, 0, 0, 0, 3.4 * scale, 0.36, 3.4 * scale), { castShadow: false });
    const coalGeo = tmpGeo(new THREE.CylinderGeometry(1.15 * scale, 1.4 * scale, 0.45, 8));
    batcher.put(coalGeo, mats.emberGlow, compose(x, y + 0.55, z), { castShadow: false });
    for (let k = 0; k < 8; k++) {
      const a = (k / 8) * Math.PI * 2;
      batcher.put(unitBox, mats.darkRock, compose(
        x + Math.cos(a) * 1.65 * scale, y + 0.35, z + Math.sin(a) * 1.65 * scale,
        -a, 0, 0, 0.9 * scale, 0.6, 0.65 * scale,
      ), { castShadow: false });
    }
    addFlame(parent, x, y + 0.7, z, 1.05 * scale, withLight);
  };

  const addBanner = (parent, batcher, x, topY, z, ry, w, h) => {
    const bg = tmpGeo(makeBannerPlane(w, h));
    batcher.put(bg, mats.redEyeBanner, compose(x, topY - h / 2, z, ry), { castShadow: false, receiveShadow: true });
    batcher.put(unitBox, mats.iron, compose(x, topY + 0.1, z, ry, 0, 0, w + 0.9, 0.26, 0.26), { castShadow: false });
    batcher.put(unitBox, mats.iron, compose(x, topY + 0.1, z, ry, 0, 0, 1.4, 0.22, 2.2), { castShadow: false });
  };

  const bannerSafe = (x, z, pad = 7) => {
    for (const c of CAMPS) {
      if (!c.banner) continue;
      if (Math.hypot(x - c.banner[0], z - c.banner[1]) < pad) return false;
    }
    return true;
  };

  // Aggregate stats for batchers / instancers.
  const agg = { meshCount: 0, triangles: 0, instMeshCount: 0, instCount: 0 };
  let relicStats = { relicClusters: 0, relicInstances: 0, brownInstances: 0 };
  let campSummary = [];
  const runBatcher = (batcher, name, maxViewDistance = 0) => {
    const r = batcher.build({ name, maxViewDistance });
    agg.meshCount += r.stats.meshCount;
    agg.triangles += r.stats.triangles;
    return r;
  };
  const runInstanced = (parent, defs, items, opts) => {
    if (!items.length) return { group: null, meshes: [], count: 0 };
    const r = buildInstancedBuckets(parent, defs, items, opts);
    agg.instMeshCount += r.meshes.length;
    agg.instCount += r.count;
    return r;
  };

  // =========================================================================
  // 1. Trail, Brown Lands, Emyn Muil, Dagorlad props
  // =========================================================================
  {
    const b = new SpatialBatcher(trailGroup, 90);

    // Elven boundary cairn at Misty Saddle — exact point (250, y, 282), 9m+ off main trail.
    const cairnX = 250, cairnZ = 282;
    const cairnY = groundAt(cairnX, cairnZ);
    const cairnRings = [
      { y: 0.35, n: 7, r: 1.9, s: 0.95 },
      { y: 1.0, n: 6, r: 1.45, s: 0.8 },
      { y: 1.6, n: 5, r: 1.05, s: 0.66 },
      { y: 2.15, n: 3, r: 0.62, s: 0.55 },
    ];
    for (const ring of cairnRings) {
      for (let i = 0; i < ring.n; i++) {
        const a = (i / ring.n) * Math.PI * 2 + ring.y;
        b.put(unitBox, mats.slateCrag, compose(
          cairnX + Math.cos(a) * ring.r, cairnY + ring.y, cairnZ + Math.sin(a) * ring.r,
          a * 1.7, 0.12 * Math.sin(i), 0.08 * Math.cos(i), ring.s * 1.25, ring.s * 0.75, ring.s,
        ));
      }
    }
    // Elven carved monolith + silver-green lantern stone.
    b.put(unitBox, mats.ashStone, compose(cairnX, cairnY + 3.2, cairnZ, 0.4, 0, 0.03, 1.25, 4.6, 0.72));
    b.put(unitBox, mats.slateCrag, compose(cairnX, cairnY + 5.55, cairnZ, 0.4, 0, 0.03, 0.95, 0.45, 0.6));
    b.put(unitBox, mats.friendlyFlame, compose(cairnX + 0.15, cairnY + 4.2, cairnZ - 0.36, 0.4, 0, 0, 0.34, 0.5, 0.14), { castShadow: false });

    interactables.push({
      id: 'pass_cairn',
      kind: 'mordor_lore',
      pos: new THREE.Vector3(cairnX, cairnY + 2.2, cairnZ),
      radius: 13,
      label: 'Read the Pass Cairn · 查看隘口石冢',
      action: () => ({
        tengwar: 'Imladris',
        title: 'The Southern Pass Cairn',
        sub: '隘口界石 · 瑞文戴尔东南约135°',
        lore: 'Beyond this saddle the long road runs south-east: Brown Lands, Emyn Muil, Dead Marshes, then the Morannon.（越过山口向东南：褐地、埃敏穆伊、死亡沼泽，直至黑门。）',
        variant: 'elven',
      }),
      source: 'LotR, The Two Towers, Book III/IV landscape transition (southern pass into the Brown Lands); original reconstruction.',
    });

    // Dagorlad lore monolith at exact (742, y, 792).
    const dagX = 742, dagZ = 792, dagY = groundAt(dagX, dagZ);
    b.put(unitBox, mats.darkRock, compose(dagX, dagY + 0.35, dagZ, 0.2, 0, 0, 3.2, 0.7, 2.4));
    b.put(unitBox, mats.slateCrag, compose(dagX, dagY + 2.8, dagZ, 0.2, 0, -0.04, 1.6, 4.4, 0.85));
    b.put(unitBox, mats.bronzeDark, compose(dagX, dagY + 3.6, dagZ - 0.44, 0.2, 0, 0, 0.75, 0.9, 0.08), { castShadow: false });
    interactables.push({
      id: 'dagorlad_cairn',
      kind: 'mordor_lore',
      pos: new THREE.Vector3(dagX, dagY + 2.2, dagZ),
      radius: 13,
      label: 'Read the Dagorlad Monolith · 查看达戈拉德石碑',
      action: () => ({
        tengwar: 'Dagorlad',
        title: 'Dagorlad · Battle-plain',
        sub: '达戈拉德古战场 · 最后联盟之战',
        lore: 'Here the Last Alliance of Elves and Men won the battle before Mordor before laying siege to Barad-dur for seven years.（精灵与人类最后联盟曾在此击败索伦大军，随后围攻巴拉督尔七年。）',
        variant: 'elven',
      }),
      source: 'The Silmarillion, "Of the Rings of Power and the Third Age"; LotR Appendix A (Last Alliance and seven-year siege of Barad-dur).',
      reconNote: 'Battlefield monolith placed beside Dagorlad relic field; citation from Silmarillion / LOTR Appendices.',
    });

    // Dagorlad battlefield relics: burial mound rings, broken standards, spears, shields, arrows (~120+ items).
    const relicDefs = {
      spear: { geometry: tmpGeo(cylGeo(0.035, 0.06, 3.4, 5)), material: mats.darkTimber, castShadow: false },
      spearTip: { geometry: tmpGeo(new THREE.ConeGeometry(0.11, 0.48, 4)), material: mats.rustIron, castShadow: false },
      shield: { geometry: tmpGeo(cylGeo(0.62, 0.62, 0.1, 10)), material: mats.rustIron, castShadow: false },
      standard: { geometry: tmpGeo(boxGeo(0.42, 3.6, 0.24, 2)), material: mats.ashStone, castShadow: true },
      crossbar: { geometry: tmpGeo(boxGeo(1.3, 0.18, 0.2, 2)), material: mats.ashStone, castShadow: false },
      moundStone: { geometry: tmpGeo(new THREE.DodecahedronGeometry(0.42, 0)), material: mats.basalt, castShadow: false },
      arrow: { geometry: tmpGeo(new THREE.BoxGeometry(0.045, 0.78, 0.045)), material: mats.darkTimber, castShadow: false },
    };
    const relicItems = [];
    const placedRelics = [];
    let relicClusters = 0;
    let attempts = 0;
    while (relicClusters < 7 && attempts < 400) {
      attempts++;
      const cx = 702 + rand() * 96, cz = 737 + rand() * 96;
      if (trailClearanceAt(cx, cz).d < 9) continue;
      if (lavaAt(cx, cz) !== null || mordorWaterAt(cx, cz) !== null) continue;
      if (Math.hypot(cx - 830, cz - 812) < 16) continue;
      if (Math.hypot(cx - dagX, cz - dagZ) < 9) continue;
      if (placedRelics.some((p) => Math.hypot(p.x - cx, p.z - cz) < 11)) continue;
      placedRelics.push({ x: cx, z: cz });
      relicClusters++;
      const gy = groundAt(cx, cz);
      for (let s = 0; s < 8; s++) {
        const a = (s / 8) * Math.PI * 2;
        const sx = cx + Math.cos(a) * 3.4, sz = cz + Math.sin(a) * 3.4;
        relicItems.push({ part: 'moundStone', x: sx, y: groundAt(sx, sz) + 0.12, z: sz, ry: a, sx: 1.3, sy: 0.65, sz: 1.1 });
      }
      // Ancient broken Numenorean stone standard beside mound.
      const stx = cx + 2.2, stz = cz - 2.4, sty = groundAt(stx, stz);
      const sry = rand() * Math.PI;
      relicItems.push({ part: 'standard', x: stx, y: sty + 1.55, z: stz, ry: sry, rz: 0.1 * (rand() - 0.5) });
      relicItems.push({ part: 'crossbar', x: stx, y: sty + 2.9, z: stz, ry: sry, rz: 0.1 * (rand() - 0.5) });
    }

    let looseProps = 0;
    attempts = 0;
    while (looseProps < 56 && attempts < 4000) {
      attempts++;
      const x = 700 + rand() * 100, z = 735 + rand() * 100;
      if (trailClearanceAt(x, z).d <= 7) continue;
      if (lavaAt(x, z) !== null || mordorWaterAt(x, z) !== null) continue;
      if (Math.hypot(x - 830, z - 812) <= 8) continue;
      if (Math.hypot(x - dagX, z - dagZ) < 3.5) continue;
      const y = groundAt(x, z);
      const pick = looseProps % 3;
      if (pick === 0) {
        const rx = (rand() - 0.5) * 0.7, rz = (rand() - 0.5) * 0.7, ry = rand() * Math.PI * 2;
        relicItems.push({ part: 'spear', x, y: y + 1.1, z, ry, rx, rz });
        // Tip follows tilted shaft axis approximately upward-outward.
        const tip = new THREE.Vector3(0, 1.85, 0).applyEuler(new THREE.Euler(rx, ry, rz, 'YXZ'));
        relicItems.push({ part: 'spearTip', x: x + tip.x, y: y + 1.1 + tip.y, z: z + tip.z, ry, rx, rz });
      } else if (pick === 1) {
        relicItems.push({ part: 'shield', x, y: y + 0.18, z, ry: rand() * Math.PI, rx: 1.15 + rand() * 0.35, rz: (rand() - 0.5) * 0.4 });
      } else {
        relicItems.push({ part: 'arrow', x, y: y + 0.22, z, rx: (rand() - 0.5) * 0.6, rz: (rand() - 0.5) * 0.6 });
      }
      looseProps++;
    }
    const relicRes = runInstanced(trailGroup, relicDefs, relicItems, { cellSize: 50 });

    // Brown Lands dead stumps/snags & weathered boundary stones (~160 instanced, z < 390).
    const brownDefs = {
      snag: { geometry: tmpGeo(new THREE.CylinderGeometry(0.08, 0.34, 4.2, 5)), material: mats.darkTimber, castShadow: false },
      branch: { geometry: tmpGeo(new THREE.CylinderGeometry(0.04, 0.1, 1.6, 4)), material: mats.darkTimber, castShadow: false },
      boundaryStone: { geometry: tmpGeo(boxGeo(0.95, 1.8, 0.75, 2)), material: mats.basalt, castShadow: false },
      boulder: { geometry: tmpGeo(new THREE.DodecahedronGeometry(0.85, 0)), material: mats.ochreEarth, castShadow: false },
    };
    const brownItems = [];
    attempts = 0;
    while (brownItems.length < 160 && attempts < 6000) {
      attempts++;
      const x = 288 + rand() * 132, z = 290 + rand() * 99; // z in [290, 389] < 390
      if (trailClearanceAt(x, z).d <= 8) continue;
      if (lavaAt(x, z) !== null || mordorWaterAt(x, z) !== null) continue;
      const y = groundAt(x, z);
      const kind = brownItems.length % 4;
      if (kind === 0 || kind === 1) {
        const lean = (rand() - 0.5) * 0.32, yaw = rand() * Math.PI * 2;
        brownItems.push({ part: 'snag', x, y: y + 1.8, z, ry: yaw, rz: lean, sy: 0.75 + rand() * 0.6 });
        brownItems.push({ part: 'branch', x: x + Math.cos(yaw) * 0.5, y: y + 2.6, z: z + Math.sin(yaw) * 0.5, ry: yaw, rz: 0.85 + lean });
      } else if (kind === 2) {
        brownItems.push({ part: 'boundaryStone', x, y: y + 0.7, z, ry: rand() * Math.PI, rz: (rand() - 0.5) * 0.2 });
      } else {
        brownItems.push({ part: 'boulder', x, y: y + 0.25, z, ry: rand() * Math.PI, sx: 1 + rand() * 0.7, sy: 0.6 + rand() * 0.3, sz: 1 + rand() * 0.5 });
      }
    }
    runInstanced(trailGroup, brownDefs, brownItems, { cellSize: 50 });

    runBatcher(b, 'Trail Cairns & Markers');

    relicStats = { relicClusters, relicInstances: relicRes.count, brownInstances: brownItems.length };
  }

  // =========================================================================
  // 2. The Morannon (Black Gate), Towers of the Teeth, hinged leaves
  // =========================================================================
  const gateStates = { morannon: { openAngle: 0, angle: 0, targetOpen: false, isOpen: false, forceOpen: false } };
  const gateState = gateStates.morannon;
  let leftPivot, rightPivot;
  let leftBox = null, rightBox = null;
  let lastAppliedAngle = -999;

  {
    const b = new SpatialBatcher(gateGroup, 64);
    const bCell64 = (geo, mat, matrix, opts = {}) => b.put(geo, mat, matrix, opts);

    // Exact wall colliders from brief.
    addStaticBox(881, 16, 920, 118, 52, 14);
    addStaticBox(1039, 16, 920, 118, 52, 14);
    addStaticBox(960, 62, 920, 44, 8, 14);

    // Three stepped horizontal masonry bands + iron bands on both wall bodies.
    const wallSpans = [
      { cx: 881, x0: 822, x1: 940 },
      { cx: 1039, x0: 980, x1: 1098 },
    ];
    for (const ws of wallSpans) {
      b.put(tmpGeo(boxGeo(118, 24, 15.6)), mats.darkRock, compose(ws.cx, 26, 920));
      b.put(tmpGeo(boxGeo(118, 16, 14.8)), mats.basalt, compose(ws.cx, 46, 920));
      b.put(tmpGeo(boxGeo(118, 14, 14)), mats.basalt, compose(ws.cx, 61, 920));
      // Foundation apron reaching below ground where terrain dips.
      b.put(tmpGeo(boxGeo(118, 14, 16.4)), mats.slag, compose(ws.cx, 12, 920));
      b.put(tmpGeo(boxGeo(118.5, 0.85, 16.1)), mats.iron, compose(ws.cx, 37.8, 920), { castShadow: true });
      b.put(tmpGeo(boxGeo(118.4, 0.85, 15.3)), mats.iron, compose(ws.cx, 53.8, 920), { castShadow: true });
      b.put(tmpGeo(boxGeo(118.4, 0.7, 14.5)), mats.darkIron, compose(ws.cx, 66.6, 920), { castShadow: true });

      // Vertical iron ribs on north face (never in passage x in [940,980]).
      for (let x = ws.x0 + 4; x <= ws.x1 - 4; x += 7) {
        if (x > 938.5 && x < 981.5) continue;
        bCell64(unitBox, mats.iron, compose(x, 45, 912.35, 0, 0, 0, 0.42, 42, 0.45), { castShadow: false });
      }

      // Walkway north parapet visual matching low collider (inner walkway z 917.2..926.5 clear).
      b.put(tmpGeo(boxGeo(110, 1.4, 0.8)), mats.basalt, compose(ws.cx, 68.7, 916.8));

      // Battlements along top north edge and south outer rim (left south side z~927 kept open for stair connection).
      for (let x = ws.x0 + 2; x <= ws.x1 - 2; x += 4.2) {
        bCell64(unitBox, mats.basalt, compose(x, 69.6, 913.8, 0, 0, 0, 2.2, 1.7, 1.1), { castShadow: true });
        if (ws.cx > 960) {
          bCell64(unitBox, mats.basalt, compose(x, 69.5, 926.4, 0, 0, 0, 2.0, 1.4, 1.0), { castShadow: true });
        }
      }
    }

    // Buttress piers every 14m on north face projecting 2.5m (wall face z=913 -> buttress front z=910.5).
    for (let x = 832; x <= 1088; x += 14) {
      if (x > 934 && x < 986) continue;
      b.put(tmpGeo(boxGeo(2.6, 48, 3.0)), mats.basalt, compose(x, 40, 912.0));
      b.put(tmpGeo(boxGeo(3.0, 1.2, 3.4)), mats.iron, compose(x, 64.6, 911.9));
      addStaticBox(x, 16, 912.0, 2.6, 48, 3.0);
    }

    // Central lintel visual box (center y=66 height 8 -> y 62..70) + frowning moulding above y=62.
    b.put(tmpGeo(boxGeo(44, 8, 14)), mats.basalt, compose(960, 66, 920));
    b.put(tmpGeo(boxGeo(44.6, 1.1, 14.8)), mats.darkIron, compose(960, 70.2, 920));
    b.put(tmpGeo(boxGeo(43.2, 0.7, 14.5)), mats.iron, compose(960, 62.45, 920));
    // Decorative wedge arch stones above lintel face (all y >= 62 inside passage x).
    for (let i = -5; i <= 5; i++) {
      const ax = 960 + i * 3.6;
      b.put(unitBox, mats.darkIron, compose(ax, 64.3 + (5 - Math.abs(i)) * 0.55, 912.7, 0, 0, -i * 0.045, 3.1, 2.2, 0.7), { castShadow: false });
    }
    // Overhead iron chain catwalk high above opening (y ~ 57? keep >= 62.2 so passage clear to 62).
    b.put(tmpGeo(boxGeo(42, 0.4, 1.2)), mats.iron, compose(960, 63.2, 923.8), { castShadow: false });

    // Large Red Eye banners on gate front north faces outside passage lane.
    addBanner(gateGroup, b, 914, 62, 911.9, Math.PI, 8.5, 20);
    addBanner(gateGroup, b, 1006, 62, 911.9, Math.PI, 8.5, 20);
    addBanner(gateGroup, b, 954.5, 69.8, 912.6, Math.PI, 5.2, 5.8); // hangs y 64..69.8, above 62
    addBanner(gateGroup, b, 965.5, 69.8, 912.6, Math.PI, 5.2, 5.8);

    // Walkable inner wall stairs: A=(866,groundA,932) -> B=(936,68.0,932).
    const groundA = groundAt(866, 932);
    const stairRotY = Math.atan2(936 - 866, 0); // PI/2
    addStaticRamp(901, 932, 5.2, 70, groundA, 68.0, stairRotY);
    addPlatformRect(939, 68.0, 929, 6, 10);
    addPlatformRect(881, 68.0, 924, 110, 6);
    addPlatformRect(1039, 68.0, 924, 110, 6);
    addStaticBox(881, 68.0, 916.8, 110, 1.4, 0.8);
    addStaticBox(1039, 68.0, 916.8, 110, 1.4, 0.8);

    const stairBasis = makeSlopedBasis(866, groundA, 932, 936, 68.0, 932);
    const slabThick = 1.2;
    const slabGeo = tmpGeo(boxGeo(stairBasis.lenHyp, slabThick, 5.2, 3));
    const midX = (866 + 936) / 2, midY = (groundA + 68.0) / 2;
    const slabCenter = new THREE.Vector3(midX, midY, 932).addScaledVector(stairBasis.yAxis, -slabThick / 2);
    b.put(slabGeo, mats.darkRock, slopedMatrix(stairBasis, slabCenter.x, slabCenter.y, slabCenter.z));
    // Step tread strips every 1.2m along ramp run.
    for (let x = 867; x <= 935; x += 1.2) {
      const t = (x - 866) / 70;
      const sy = groundA + (68.0 - groundA) * t;
      b.put(unitBox, mats.ashStone, compose(x, sy - 0.02, 932, 0, 0, 0, 0.95, 0.12, 5.05), { castShadow: false });
    }
    // Side curb boxes following slope (outside 5.2m walk width).
    for (const sideZ of [932 - 2.85, 932 + 2.85]) {
      const curbGeo = tmpGeo(boxGeo(stairBasis.lenHyp, 0.8, 0.35, 3));
      const cPos = new THREE.Vector3(midX, midY + 0.35, sideZ);
      b.put(curbGeo, mats.basalt, slopedMatrix(stairBasis, cPos.x, cPos.y, cPos.z), { castShadow: false });
    }

    // Hundreds of instanced 4-sided iron spear spikes along top north parapet and outer ledges.
    const spikeItems = [];
    for (const ws of wallSpans) {
      for (let x = ws.x0 + 1.5; x <= ws.x1 - 1.5; x += 1.35) {
        spikeItems.push({ part: 'spike', x, y: 70.2, z: 913.5, ry: (x * 0.7) % 0.4 });
        if (Math.abs(x % 2.7) < 1.3) {
          spikeItems.push({ part: 'spike', x, y: 68.1, z: 910.7, rx: -0.35, sy: 0.85 });
        }
      }
    }
    for (let x = 940.6; x <= 979.4; x += 1.3) {
      spikeItems.push({ part: 'spike', x, y: 70.4, z: 913.3 });
    }
    runInstanced(gateGroup, {
      spike: { geometry: spikeGeo, material: mats.iron, castShadow: false, receiveShadow: false },
    }, spikeItems, { cellSize: 60 });

    // Two forward bastion hills + Towers of the Teeth (Carchost west 842, Narchost east 1078).
    for (const [tx, tz, name] of [[842, 896, 'Carchost'], [1078, 896, 'Narchost']]) {
      addCylinderCollider(tx, tz, 19, 5, 86);
      addPlatformCircle(tx, 86, 896, 16);
      addCylinderCollider(tx, tz, 10.2, 86, 126);

      const gLow = Math.min(groundAt(tx, tz), 86) - 12;
      const hillH = 86 - gLow;
      const hillGeo = tmpGeo(new THREE.CylinderGeometry(16.8, 29, hillH, 11, 4));
      const hp = hillGeo.attributes.position;
      for (let i = 0; i < hp.count; i++) {
        const py = hp.getY(i);
        if (py < hillH * 0.49 - 0.01) {
          const a = Math.atan2(hp.getZ(i), hp.getX(i));
          const wob = 1 + 0.09 * Math.sin(a * 3.1 + tx) + 0.06 * Math.cos(a * 5.3);
          hp.setX(i, hp.getX(i) * wob);
          hp.setZ(i, hp.getZ(i) * wob);
        }
      }
      hillGeo.computeVertexNormals();
      b.put(hillGeo, mats.darkRock, compose(tx, gLow + hillH / 2, tz));
      b.put(tmpGeo(new THREE.CylinderGeometry(16.8, 17.6, 2.2, 11)), mats.basalt, compose(tx, 85.0, tz));
      // Angular basalt crags around bastion skirt.
      for (let k = 0; k < 9; k++) {
        const a = (k / 9) * Math.PI * 2 + 0.2;
        b.put(unitBox, mats.slag, compose(
          tx + Math.cos(a) * 21, gLow + hillH * 0.42, tz + Math.sin(a) * 21,
          -a + 0.5, 0.18, 0.15, 6.5, hillH * 0.55, 5.5,
        ));
      }

      // Octagonal Teeth tower shaft from y=86 to y=126 (40m tall).
      b.put(tmpGeo(new THREE.CylinderGeometry(9.5, 12.5, 40, 8)), mats.darkRock, compose(tx, 106, tz));
      b.put(tmpGeo(new THREE.CylinderGeometry(11.3, 11.3, 1.1, 8)), mats.iron, compose(tx, 96, tz));
      b.put(tmpGeo(new THREE.CylinderGeometry(10.3, 10.3, 1.0, 8)), mats.iron, compose(tx, 112, tz));
      // Corbelled top y 122..126.5.
      b.put(tmpGeo(new THREE.CylinderGeometry(13.6, 10.2, 4.5, 8)), mats.basalt, compose(tx, 123.5, tz));
      b.put(tmpGeo(new THREE.CylinderGeometry(13.9, 13.9, 0.9, 8)), mats.darkIron, compose(tx, 126.1, tz));
      // Fanged triangular merlons pointing outward like teeth around top rim.
      for (let k = 0; k < 12; k++) {
        const a = (k / 12) * Math.PI * 2 + Math.PI / 12;
        const fx = tx + Math.sin(a) * 12.3, fz = tz + Math.cos(a) * 12.3;
        b.put(unitBox, mats.darkIron, compose(fx, 129.2, fz, a, 0, 0, 2.3, 5.4, 1.5), { castShadow: true });
        b.put(tmpGeo(new THREE.ConeGeometry(1.25, 3.8, 4)), mats.iron, compose(
          tx + Math.sin(a) * 13.1, 132.3, tz + Math.cos(a) * 13.1, a, 0, 0,
        ), { castShadow: true });
      }
      // Narrow glowing ember arrow slits on octagonal faces.
      for (const sy of [101, 108, 117]) {
        const frac = (sy - 86) / 40;
        const circumR = 12.5 + (9.5 - 12.5) * frac;
        const apothem = circumR * Math.cos(Math.PI / 8);
        for (let k = 0; k < 4; k++) {
          const a = Math.PI / 8 + k * (Math.PI / 2);
          const d = apothem + 0.08;
          b.put(unitBox, mats.emberGlow, compose(
            tx + Math.sin(a) * d, sy, tz + Math.cos(a) * d, a, 0, 0, 0.62, 4.2, 0.18,
          ), { castShadow: false, receiveShadow: false });
        }
      }
      // Red Eye banners hanging on front (north) and south faces of Teeth towers.
      addBanner(gateGroup, b, tx, 114, tz - 11.6, Math.PI, 6.2, 14);
      addBanner(gateGroup, b, tx, 114, tz + 11.6, 0, 6.2, 14);
      lights.push({ x: tx, y: 124, z: tz - 13, color: 0xff8433, intensity: 16, range: 46 });
      void name;
    }

    // Gate approach & inner braziers (outside passage lane x in [940,980]).
    for (const [bx, bz] of [[931, 886], [989, 886], [932, 954], [988, 954]]) {
      const gy = groundAt(bx, bz);
      b.put(unitBox, mats.darkIron, compose(bx, gy + 1.5, bz, 0.3, 0, 0, 0.65, 3.0, 0.65), { castShadow: false });
      b.put(tmpGeo(new THREE.CylinderGeometry(1.35, 0.75, 0.8, 8)), mats.iron, compose(bx, gy + 3.1, bz), { castShadow: false });
      b.put(tmpGeo(new THREE.CylinderGeometry(1.15, 1.15, 0.25, 8)), mats.emberGlow, compose(bx, gy + 3.55, bz), { castShadow: false });
      addFlame(gateGroup, bx, gy + 3.6, bz, 1.15, true);
    }

    // Troll-lever homage & side gallery niches at x~928 / 992 (strictly outside passage lane x in [938,982]).
    for (const side of [-1, 1]) {
      const gx = side < 0 ? 926 : 994;
      const gy = 43.5, gz = 929.2;
      b.put(tmpGeo(boxGeo(10, 9, 2.4)), mats.slag, compose(gx, gy + 4, gz + 1.4), { castShadow: false });
      b.put(tmpGeo(boxGeo(10.5, 0.8, 5.2)), mats.darkTimber, compose(gx, gy - 0.4, gz - 0.6));
      b.put(tmpGeo(boxGeo(10.5, 1.0, 0.4)), mats.darkTimber, compose(gx, gy + 0.5, gz - 3.0));
      // Armoured troll silhouette on gallery platform (purely visual, off lane).
      const tx = gx, tz = gz - 0.5;
      b.put(unitBox, mats.darkIron, compose(tx, gy + 2.5, tz, 0, 0, 0, 2.6, 3.2, 1.7));
      b.put(unitBox, mats.iron, compose(tx, gy + 4.35, tz, 0, 0, 0, 1.35, 1.25, 1.3)); // helmet
      b.put(unitBox, mats.darkIron, compose(tx, gy + 4.85, tz, 0, 0, 0.2, 1.6, 0.4, 1.5)); // helmet crest
      b.put(unitBox, mats.iron, compose(tx - 1.6, gy + 3.7, tz, 0, 0, 0, 0.9, 1.1, 1.6)); // pauldron L
      b.put(unitBox, mats.iron, compose(tx + 1.6, gy + 3.7, tz, 0, 0, 0, 0.9, 1.1, 1.6)); // pauldron R
      b.put(unitBox, mats.darkRock, compose(tx - 0.75, gy + 0.7, tz, 0, 0, 0, 0.95, 1.6, 1.0));
      b.put(unitBox, mats.darkRock, compose(tx + 0.75, gy + 0.7, tz, 0, 0, 0, 0.95, 1.6, 1.0));
      b.put(unitBox, mats.darkIron, compose(tx - 1.7, gy + 2.9, tz - 0.9, 0, 0.55, 0.35, 0.7, 2.4, 0.7));
      b.put(unitBox, mats.darkIron, compose(tx + 1.7, gy + 2.9, tz - 0.9, 0, -0.55, -0.35, 0.7, 2.4, 0.7));

      // Animated horizontal lever beam + wheel + chain (Group pivot so beam rotates cleanly).
      const leverPivot = new THREE.Group();
      leverPivot.position.set(gx, gy + 3.4, gz - 2.3);
      const beamMesh = new THREE.Mesh(boxGeo(7.2, 0.42, 0.42), mats.darkTimber);
      beamMesh.castShadow = false;
      const hubMesh = new THREE.Mesh(boxGeo(0.8, 0.8, 0.9), mats.iron);
      leverPivot.add(beamMesh, hubMesh);
      const wheelGroup = new THREE.Group();
      const wheel = new THREE.Mesh(tmpGeo(new THREE.TorusGeometry(2.0, 0.22, 6, 16)), mats.iron);
      wheel.castShadow = false;
      wheelGroup.add(wheel);
      for (let s = 0; s < 4; s++) {
        const spoke = new THREE.Mesh(unitBox, mats.darkIron);
        spoke.scale.set(0.16, 3.8, 0.16);
        spoke.rotation.z = (s * Math.PI) / 4;
        spoke.castShadow = false;
        wheelGroup.add(spoke);
      }
      wheelGroup.position.set(gx + side * 3.4, gy + 3.4, gz - 2.6);
      gateGroup.add(leverPivot, wheelGroup);
      leverBeams.push({ obj: leverPivot, sign: side });
      leverWheels.push({ obj: wheelGroup, sign: side });
      // Chain rising from lever end toward gate lintel catwalk (outside lane x).
      b.put(unitBox, mats.iron, compose(gx + side * 2.4, gy + 9.2, gz - 2.3, 0, 0, 0, 0.16, 11.5, 0.16), { castShadow: false });
    }

    runBatcher(b, 'Morannon Ramparts & Towers');

    // Two giant hinged iron gate leaves — pivots directly in Morannon group.
    leftPivot = new THREE.Group();
    leftPivot.name = 'MorannonLeafPivotLeft';
    leftPivot.position.set(MORANNON.gateX0, 22.0, MORANNON.z);
    rightPivot = new THREE.Group();
    rightPivot.name = 'MorannonLeafPivotRight';
    rightPivot.position.set(MORANNON.gateX1, 22.0, MORANNON.z);
    gateGroup.add(leftPivot, rightPivot);

    let gateLeafMeshCount = 0;
    const buildLeaf = (pivot, sideSign, leafName) => {
      const lb = new SpatialBatcher(pivot, 1000);
      const putLeaf = (geo, mat, matrix, castShadow = true) => lb.put(geo, mat, matrix, { castShadow, cellKey: 'leaf' });
      // Dark iron base slab 20 x 40 x 1.4 centered at local (sideSign*10, 20, 0).
      putLeaf(boxGeo(20, 40, 1.4), mats.darkIron, compose(sideSign * 10, 20, 0));
      // 7 vertical iron ribs every 3m.
      for (let i = 0; i < 7; i++) {
        const lx = sideSign * (1.6 + i * 2.8);
        putLeaf(boxGeo(0.45, 40, 1.9), mats.iron, compose(lx, 20, 0));
      }
      // Horizontal riveted bands at y = 6, 14, 22, 30, 38.
      for (const by of [6, 14, 22, 30, 38]) {
        putLeaf(boxGeo(20.2, 0.6, 1.85), mats.iron, compose(sideSign * 10, by, 0));
        for (let r = 1; r <= 10; r++) {
          putLeaf(unitBox, mats.rustIron, compose(sideSign * (r * 1.9), by, -0.98, 0, 0, 0, 0.2, 0.2, 0.16), false);
        }
      }
      // Triangular metallic blade screens / wedge teeth along top edge.
      const bladeGeo = new THREE.ConeGeometry(0.85, 3.0, 4);
      for (let i = 0; i < 10; i++) {
        const lx = sideSign * (1.0 + i * 2.0);
        putLeaf(bladeGeo, mats.iron, compose(lx, 41.1, 0, Math.PI / 4), false);
      }
      bladeGeo.dispose();
      // Rows of iron spikes protruding outward north (-Z).
      const northSpike = new THREE.ConeGeometry(0.38, 2.5, 4);
      northSpike.rotateX(-Math.PI / 2); // tip points local -Z
      northSpike.translate(0, 0, -1.25);
      for (const sy of [5, 13, 21, 29, 35]) {
        for (let i = 0; i < 5; i++) {
          const lx = sideSign * (2.2 + i * 3.9);
          putLeaf(northSpike, mats.iron, compose(lx, sy, -0.9), false);
        }
      }
      northSpike.dispose();

      // Red Eye round medallion / relief emblem in geometry (no canvas textures).
      for (const faceZ of [-1, 1]) {
        const ringGeo = new THREE.TorusGeometry(3.1, 0.3, 8, 24);
        putLeaf(ringGeo, mats.bronzeDark, compose(sideSign * 10, 21, faceZ * 1.0), false);
        ringGeo.dispose();
        const eyeGeo = new THREE.SphereGeometry(1, 14, 8);
        putLeaf(eyeGeo, mats.emberGlow, compose(sideSign * 10, 21, faceZ * 1.18, 0, 0, 0, 2.15, 0.88, 0.28), false);
        eyeGeo.dispose();
        putLeaf(unitBox, mats.darkIron, compose(sideSign * 10, 21, faceZ * 1.36, 0, 0, 0, 0.42, 1.45, 0.18), false);
        // Crown spikes above medallion (7 rays).
        for (let k = -3; k <= 3; k++) {
          const rayGeo = new THREE.ConeGeometry(0.2, 1.7, 4);
          const a = k * 0.26;
          putLeaf(rayGeo, mats.bronzeDark, compose(
            sideSign * 10 + Math.sin(a) * 3.7, 21 + 3.4 + Math.cos(a) * 0.6, faceZ * 1.05, 0, 0, -a,
          ), false);
          rayGeo.dispose();
        }
      }
      const res = runBatcher(lb, leafName, 0);
      gateLeafMeshCount += res.stats.meshCount;
      return res;
    };
    buildLeaf(leftPivot, +1, 'GateLeafL');
    buildLeaf(rightPivot, -1, 'GateLeafR');
    group.userData.gateLeafMeshCount = gateLeafMeshCount;

    // Dynamic colliders — forward-compatible with Task 2 addBox return & updateBox,
    // and safe with legacy addBox that pushes to physics.boxes without returning.
    const makeDynamicBox = (x, y0, z, w, h, d, rotY) => {
      if (!physics || typeof physics.addBox !== 'function') return null;
      const before = Array.isArray(physics.boxes) ? physics.boxes.length : -1;
      let box = physics.addBox(x, y0, z, w, h, d, rotY);
      if (!box && before >= 0 && Array.isArray(physics.boxes) && physics.boxes.length > before) {
        box = physics.boxes[physics.boxes.length - 1];
      }
      if (!box) {
        box = { x, z, hw: w / 2, hd: d / 2, y0, y1: y0 + h, rotY, c: Math.cos(rotY), s: Math.sin(rotY), _standalone: true };
      }
      return box;
    };
    leftBox = makeDynamicBox(950, 22.0, 920, 20, 40, 1.4, 0);
    rightBox = makeDynamicBox(970, 22.0, 920, 20, 40, 1.4, 0);
    group.userData.gateLeafBoxes = [leftBox, rightBox];
    group.userData.gatePivots = [leftPivot, rightPivot];
  }

  const applyLeafAngle = (angle) => {
    leftPivot.rotation.y = -angle || 0;
    rightPivot.rotation.y = angle || 0;
    const l = computeMorannonLeafOBB('left', angle);
    const r = computeMorannonLeafOBB('right', angle);
    if (leftBox) {
      leftBox.x = l.cx; leftBox.z = l.cz; leftBox.rotY = l.rotY;
      leftBox.c = Math.cos(l.rotY); leftBox.s = Math.sin(l.rotY);
      if (physics && typeof physics.updateBox === 'function') physics.updateBox(leftBox);
    }
    if (rightBox) {
      rightBox.x = r.cx; rightBox.z = r.cz; rightBox.rotY = r.rotY;
      rightBox.c = Math.cos(r.rotY); rightBox.s = Math.sin(r.rotY);
      if (physics && typeof physics.updateBox === 'function') physics.updateBox(rightBox);
    }
    lastAppliedAngle = angle;
  };
  applyLeafAngle(0);

  const toggleMorannon = () => {
    const st = gateStates.morannon;
    st.forceOpen = !st.forceOpen;
    st.targetOpen = st.forceOpen;
    return st.forceOpen;
  };

  interactables.push({
    id: 'morannon_gate',
    kind: 'gate',
    gateId: 'morannon',
    pos: new THREE.Vector3(960, 26, 892),
    radius: 16,
    label: 'Open / Close the Black Gate · 开关魔多黑门',
    action: () => {
      const st = toggleMorannon();
      return {
        tengwar: 'Morannon',
        title: 'The Morannon',
        sub: '魔多黑门 · 双扇铁门',
        lore: st ? 'The iron leaves open on their hinges.（黑门铁扇正在开启。）' : 'The iron leaves close.（黑门铁扇正在闭合。）',
        variant: 'mordor',
      };
    },
  });
  interactables.push({
    id: 'morannon_gate_inner',
    kind: 'gate',
    gateId: 'morannon',
    pos: new THREE.Vector3(960, 28, 948),
    radius: 14,
    label: 'Open / Close the Black Gate (Inner) · 开关魔多黑门',
    action: () => {
      const st = toggleMorannon();
      return {
        tengwar: 'Morannon',
        title: 'The Morannon',
        sub: '魔多黑门 · 内侧铁门',
        lore: st ? 'The iron leaves open on their hinges.（黑门铁扇正在开启。）' : 'The iron leaves close.（黑门铁扇正在闭合。）',
        variant: 'mordor',
      };
    },
  });
  interactables.push({
    id: 'towers_of_teeth',
    kind: 'mordor_lore',
    pos: new THREE.Vector3(916, groundAt(916, 884) + 2.2, 884),
    radius: 10,
    label: 'Towers of the Teeth (Carchost & Narchost)',
    action: () => ({
      tengwar: 'Morannon',
      title: 'Towers of the Teeth',
      sub: '牙之塔 · 卡恰斯特与纳恰斯特',
      lore: 'Carchost and Narchost, the Towers of the Teeth, watch the Black Gate built by Sauron’s labour and manned by the Men of Gondor. This reconstruction blends the book’s twin sentinel towers with the film’s sheer forward bastion hills.（卡恰斯特与纳恰斯特双塔拱卫黑门；此处结合原著双哨塔与电影门前高耸岩丘的混合复原。）',
      variant: 'mordor',
    }),
    source: 'LotR, The Two Towers, Book IV ch.3 ("The Black Gate is Closed"); Peter Jackson The Return of the King gate bastions.',
    reconNote: 'Hybrid reconstruction: book Towers of the Teeth atop film-style sheer rock bastions.',
  });

  // =========================================================================
  // 3. Udun valley works & outer camps (slag_camp, udun_camp, isen_camp props ONLY)
  // =========================================================================
  let udunHutCount = 0;
  {
    const b = new SpatialBatcher(udunGroup, 70);
    const UCX = 960, UCZ = 1045;
    const udunBanner = CAMPS.find((c) => c.id === 'udun_camp')?.banner || [906, 1040];
    const fortSpots = [[882, 1126], [1044, 1136]];
    const udunSpawns = [[992, 950, 14], [986, 1078, 14]];

    // Shared hut builder — open-front lean-to, NO solid colliders (zero trapping risk).
    const buildHut = (batch, hx, hz, ry, w = 5.2, h = 3.8, d = 4.4) => {
      const gy = groundAt(hx, hz);
      const c = Math.cos(ry), s = Math.sin(ry);
      const toWorld = (lx, lz) => [hx + lx * c + lz * s, hz - lx * s + lz * c];
      // 4 corner timber posts (front pair taller, open front toward local +Z).
      const posts = [[-w / 2 + 0.25, d / 2 - 0.25, h], [w / 2 - 0.25, d / 2 - 0.25, h], [-w / 2 + 0.25, -d / 2 + 0.25, h + 1.4], [w / 2 - 0.25, -d / 2 + 0.25, h + 1.4]];
      for (const [lx, lz, ph] of posts) {
        const [px, pz] = toWorld(lx, lz);
        batch.put(unitBox, mats.darkTimber, compose(px, gy + ph / 2, pz, ry, 0, 0, 0.32, ph, 0.32), { castShadow: false });
      }
      // Sloped hide roof (higher at back, slopes down to open front).
      const roofTilt = -0.32;
      const [rxp, rzp] = toWorld(0, 0);
      batch.put(tmpGeo(boxGeo(w + 0.9, 0.22, d + 1.2, 2)), mats.hide, compose(rxp, gy + h + 0.65, rzp, ry, roofTilt, 0), { castShadow: true });
      // Back hide wall and short side half-screens (open front + local +Z clear).
      const [bxp, bzp] = toWorld(0, -d / 2 + 0.15);
      batch.put(unitBox, mats.hide, compose(bxp, gy + (h + 1.0) / 2, bzp, ry, 0, 0, w - 0.3, h + 1.0, 0.16), { castShadow: false });
      for (const sx of [-1, 1]) {
        const [sxp, szp] = toWorld(sx * (w / 2 - 0.1), -d * 0.22);
        batch.put(unitBox, mats.hide, compose(sxp, gy + (h - 0.4) / 2, szp, ry, 0, 0, 0.14, h - 0.4, d * 0.45), { castShadow: false });
      }
      // Ground hide rug & bone pile detail.
      const [gx2, gz2] = toWorld(0, 0.4);
      batch.put(unitBox, mats.slag, compose(gx2, gy + 0.06, gz2, ry, 0, 0, w - 0.6, 0.1, d - 0.8), { castShadow: false });
      const [skx, skz] = toWorld(w * 0.28, 0.5);
      batch.put(unitBox, mats.bone, compose(skx, gy + 0.2, skz, ry + 0.5, 0, 0, 0.35, 0.3, 0.45), { castShadow: false });
    };

    // Udun perimeter lean-to huts at radius 62..85m on angles away from N/S trail corridors.
    const udunHuts = [];
    for (let i = 0; i < 72 && udunHuts.length < 12; i++) {
      const baseAng = i * 2.399963; // golden-angle sweep
      // Map angle onto east & west lobes avoiding north (-Z) and south (+Z) corridors.
      const lobe = i % 2 === 0 ? 0 : Math.PI;
      const spread = ((baseAng % 2.2) - 1.1); // -1.1..1.1 rad around east or west axis
      const a = lobe + spread;
      const r = 62 + (i % 9) * 2.8;
      const hx = UCX + Math.cos(a) * r, hz = UCZ + Math.sin(a) * r;
      if (trailClearanceAt(hx, hz).d <= 12) continue;
      if (Math.hypot(hx - udunBanner[0], hz - udunBanner[1]) <= 14) continue;
      if (!bannerSafe(hx, hz, 12)) continue;
      if (udunSpawns.some(([sx, sz, pad]) => Math.hypot(hx - sx, hz - sz) < pad)) continue;
      if (fortSpots.some(([fx, fz]) => Math.hypot(hx - fx, hz - fz) < 11)) continue;
      if (udunHuts.some(([px, pz]) => Math.hypot(px - hx, pz - hz) < 14)) continue;
      udunHuts.push([hx, hz]);
      buildHut(b, hx, hz, Math.atan2(UCX - hx, UCZ - hz));
    }
    udunHutCount = udunHuts.length;

    // Rocky inner gallery retaining arcs & mine-adit mouths on crater walls.
    for (let k = 0; k < 14; k++) {
      const a = (k / 14) * Math.PI * 2 + 0.13;
      // Skip north/south approach sectors.
      if (Math.abs(Math.cos(a)) < 0.38) continue;
      const gx = UCX + Math.cos(a) * 104, gz = UCZ + Math.sin(a) * 104;
      if (trailClearanceAt(gx, gz).d <= 18 || !bannerSafe(gx, gz, 14)) continue;
      const gy = groundAt(gx, gz);
      const ry = Math.atan2(UCX - gx, UCZ - gz);
      if (k % 2 === 0) {
        // Mine-adit timber-and-stone portal frame (open dark mouth, no blocking box collider).
        b.put(unitBox, mats.basalt, compose(gx - Math.cos(ry) * 3.4, gy + 3.2, gz + Math.sin(ry) * 3.4, ry, 0, 0, 2.0, 6.4, 2.4));
        b.put(unitBox, mats.basalt, compose(gx + Math.cos(ry) * 3.4, gy + 3.2, gz - Math.sin(ry) * 3.4, ry, 0, 0, 2.0, 6.4, 2.4));
        b.put(unitBox, mats.darkTimber, compose(gx, gy + 6.5, gz, ry, 0, 0, 8.8, 0.9, 2.8));
        b.put(unitBox, mats.obsidian, compose(gx, gy + 3.0, gz, ry, 0, 0, 4.8, 6.0, 0.8), { castShadow: false });
        // Small warm lantern beside adit mouth (emissive, not full light pool).
        b.put(unitBox, mats.emberGlow, compose(gx, gy + 5.1, gz, ry, 0, 0, 0.35, 0.45, 1.2), { castShadow: false });
      } else {
        // Low gallery retaining wall arc with matching collider off paths.
        const ww = 13, wh = 7.5, wd = 3.0;
        b.put(tmpGeo(boxGeo(ww, wh, wd)), mats.slag, compose(gx, gy + wh / 2 - 0.6, gz, ry));
        addStaticBox(gx, gy - 0.6, gz, ww, wh, wd, ry);
        b.put(tmpGeo(boxGeo(ww + 0.4, 0.5, wd + 0.3)), mats.iron, compose(gx, gy + wh - 0.4, gz, ry), { castShadow: false });
      }
    }

    // Chimney stacks — battered dark masonry towers with glowing ember tops.
    const chimneySites = [
      [896, 988], [1026, 990], [888, 1102], [1032, 1098], [902, 968],
    ];
    for (const [cx, cz] of chimneySites) {
      if (trailClearanceAt(cx, cz).d <= 15 || !bannerSafe(cx, cz, 10)) continue;
      const gy = groundAt(cx, cz);
      b.put(tmpGeo(new THREE.CylinderGeometry(1.8, 3.1, 19, 6)), mats.darkRock, compose(cx, gy + 9.5, cz));
      b.put(tmpGeo(new THREE.CylinderGeometry(2.3, 2.0, 1.4, 6)), mats.iron, compose(cx, gy + 19.4, cz));
      b.put(tmpGeo(new THREE.CylinderGeometry(1.65, 1.65, 0.35, 6)), mats.emberGlow, compose(cx, gy + 20.2, cz), { castShadow: false });
      addFlame(udunGroup, cx, gy + 20.3, cz, 1.3, true);
      // Forge hearth annex at chimney foot (no solid collider on annex props).
      b.put(tmpGeo(new THREE.CylinderGeometry(2.2, 2.5, 1.1, 8)), mats.basalt, compose(cx + 3.4, gy + 0.55, cz + 1.5));
      b.put(tmpGeo(new THREE.CylinderGeometry(1.7, 1.7, 0.3, 8)), mats.emberGlow, compose(cx + 3.4, gy + 1.2, cz + 1.5), { castShadow: false });
      addFlame(udunGroup, cx + 3.4, gy + 1.3, cz + 1.5, 1.0, true);
    }

    // Iron cages hanging on gibbet frames beside roads at x~930 & 990 (z=1000,1020,1070).
    const gibbetSpots = [[930, 1000, 1], [990, 1000, -1], [930, 1020, 1], [990, 1020, -1], [930, 1070, 1], [990, 1070, -1]];
    for (const [gx, gz, dir] of gibbetSpots) {
      if (trailClearanceAt(gx, gz).d <= 6) continue;
      const gy = groundAt(gx, gz);
      b.put(unitBox, mats.darkTimber, compose(gx, gy + 3.8, gz, 0, 0, 0, 0.42, 7.6, 0.42));
      b.put(unitBox, mats.darkTimber, compose(gx + dir * 1.35, gy + 7.3, gz, 0, 0, 0, 3.2, 0.32, 0.32));
      b.put(unitBox, mats.darkTimber, compose(gx + dir * 0.7, gy + 6.4, gz, 0, 0, dir * 0.72, 0.22, 2.0, 0.22), { castShadow: false });
      const cageX = gx + dir * 2.35;
      const cageTop = gy + 7.1;
      b.put(unitBox, mats.iron, compose(cageX, gy + 7.25 - 1.4, gz, 0, 0, 0, 0.1, 2.8, 0.1), { castShadow: false });
      // Cage bars (cylinder rings + 8 vertical bars).
      b.put(tmpGeo(new THREE.TorusGeometry(1.05, 0.07, 5, 12)), mats.iron, compose(cageX, cageTop - 2.6, gz, 0, Math.PI / 2, 0), { castShadow: false });
      b.put(tmpGeo(new THREE.TorusGeometry(0.95, 0.07, 5, 12)), mats.iron, compose(cageX, cageTop - 5.0, gz, 0, Math.PI / 2, 0), { castShadow: false });
      for (let bar = 0; bar < 8; bar++) {
        const ba = (bar / 8) * Math.PI * 2;
        b.put(unitBox, mats.rustIron, compose(cageX + Math.cos(ba) * 1.0, cageTop - 3.8, gz + Math.sin(ba) * 1.0, 0, 0, 0, 0.07, 2.5, 0.07), { castShadow: false });
      }
      b.put(tmpGeo(new THREE.ConeGeometry(1.08, 0.6, 8)), mats.iron, compose(cageX, cageTop - 2.3, gz), { castShadow: false });
    }

    // War-drum platforms (walkable low platforms + barrel drums, no blocking box).
    for (const [dx, dz] of [[922, 1012], [998, 1012], [924, 1088], [998, 1092]]) {
      if (trailClearanceAt(dx, dz).d <= 9 || !bannerSafe(dx, dz, 10)) continue;
      const gy = groundAt(dx, dz);
      b.put(tmpGeo(boxGeo(6.4, 1.2, 6.4)), mats.darkTimber, compose(dx, gy + 0.6, dz));
      addPlatformRect(dx, gy + 1.2, dz, 6.4, 6.4);
      for (const off of [-1.5, 1.5]) {
        b.put(tmpGeo(cylGeo(1.05, 1.05, 1.6, 10)), mats.darkTimber, compose(dx + off, gy + 2.45, dz, 0, 0, Math.PI / 2));
        b.put(tmpGeo(cylGeo(1.08, 1.08, 0.18, 10)), mats.hide, compose(dx + off - 0.78, gy + 2.45, dz, 0, 0, Math.PI / 2), { castShadow: false });
        b.put(tmpGeo(cylGeo(1.08, 1.08, 0.18, 10)), mats.hide, compose(dx + off + 0.78, gy + 2.45, dz, 0, 0, Math.PI / 2), { castShadow: false });
      }
      makeFirePit(udunGroup, b, dx, dz - 5.2, 0.8, true);
    }

    // Outer camps props for slag_camp, udun_camp, isen_camp ONLY.
    const targetCampIds = new Set(['slag_camp', 'udun_camp', 'isen_camp']);
    const stakeItems = [];
    const campStats = [];
    for (const camp of CAMPS) {
      if (!targetCampIds.has(camp.id)) continue;
      const campGroup = new THREE.Group();
      campGroup.name = `Camp props: ${camp.id}`;
      udunGroup.add(campGroup);
      const cb = new SpatialBatcher(campGroup, 60);

      // Camp lean-to huts (4..6) at radius 0.55r..0.8r — open front, NO colliders, clear of banner r=6 circle.
      let huts = 0;
      for (let i = 0; i < 64 && huts < 5; i++) {
        const a = i * 2.399963 + 0.37;
        const r = camp.r * (0.55 + ((i * 7) % 11) / 10 * 0.25);
        const hx = camp.x + Math.cos(a) * r, hz = camp.z + Math.sin(a) * r;
        if (trailClearanceAt(hx, hz).d <= 13) continue;
        if (Math.hypot(hx - camp.banner[0], hz - camp.banner[1]) <= 11) continue;
        if (!bannerSafe(hx, hz, 11)) continue;
        if (udunSpawns.some(([sx, sz, pad]) => Math.hypot(hx - sx, hz - sz) < pad)) continue;
        if (fortSpots.some(([fx, fz]) => Math.hypot(hx - fx, hz - fz) < 10)) continue;
        // Keep clear of nearby Udun perimeter huts.
        if (udunHuts.some(([px, pz]) => Math.hypot(px - hx, pz - hz) < 12)) continue;
        buildHut(cb, hx, hz, Math.atan2(camp.x - hx, camp.z - hz), 4.8, 3.4, 4.0);
        huts++;
      }

      // Two short decorative palisade arcs (~28 stakes total) on far side from main approach, gaps >= 30m.
      const awayAngle = Math.atan2(camp.z - 860, camp.x - 960); // away from main trail x~960 corridor
      const stakeAngles = [];
      for (const centerOff of [-0.78, 0.78]) {
        const centerA = awayAngle + centerOff;
        for (let s = 0; s < 14; s++) {
          stakeAngles.push(centerA + (s - 6.5) * 0.028);
        }
      }
      for (const sa of stakeAngles) {
        const sx = camp.x + Math.cos(sa) * (camp.r + 3), sz = camp.z + Math.sin(sa) * (camp.r + 3);
        if (trailClearanceAt(sx, sz).d <= 10) continue;
        if (Math.hypot(sx - camp.banner[0], sz - camp.banner[1]) < 9) continue;
        if (!bannerSafe(sx, sz, 7)) continue;
        if (fortSpots.some(([fx, fz]) => Math.hypot(sx - fx, sz - fz) < 8)) continue;
        stakeItems.push({ part: 'stake', x: sx, y: groundAt(sx, sz) + 1.9, z: sz, ry: -sa, rx: 0.06, sy: 0.92 + ((stakeItems.length * 13) % 7) * 0.025 });
      }

      // Forge pit ring / fire bowls (2 per camp, clear of banner circle).
      let pits = 0;
      for (let k = 0; k < 20 && pits < 2; k++) {
        const a = awayAngle + (k % 2 === 0 ? -0.42 : 0.42) + Math.floor(k / 2) * 0.16;
        const px = camp.x + Math.cos(a) * camp.r * 0.36, pz = camp.z + Math.sin(a) * camp.r * 0.36;
        if (trailClearanceAt(px, pz).d <= 10) continue;
        if (Math.hypot(px - camp.banner[0], pz - camp.banner[1]) < 10) continue;
        makeFirePit(campGroup, cb, px, pz, 1.1, true);
        pits++;
      }

      runBatcher(cb, `Camp Static ${camp.id}`);
      campStats.push({ id: camp.id, huts, firePits: pits });
    }
    runInstanced(udunGroup, {
      stake: { geometry: tmpGeo(new THREE.ConeGeometry(0.24, 4.2, 5)), material: mats.darkTimber, castShadow: false },
    }, stakeItems, { cellSize: 60 });

    runBatcher(b, 'Udun Valley Structures');
    campSummary = campStats;
  }

  // =========================================================================
  // 4. Carach Angren / Isenmouthe works
  // =========================================================================
  let isenmoutheCallsApplied = 0;
  {
    const b = new SpatialBatcher(isenGroup, 70);
    const isenInstDefs = {
      ironPost: { geometry: tmpGeo(new THREE.ConeGeometry(0.26, 4.2, 4)), material: mats.iron, castShadow: false },
      palisadeTop: { geometry: tmpGeo(new THREE.CylinderGeometry(0.02, 0.22, 3.2, 5)), material: mats.darkTimber, castShadow: false },
      spike: { geometry: spikeGeo, material: mats.darkIron, castShadow: false },
    };
    const isenInstItems = [];

    // Apply ONLY isenmouthe: tagged platform calls (Task 5 owns all other prefixes).
    const calls = getTask5PlatformCalls().filter((e) => e.tag && e.tag.startsWith('isenmouthe:'));
    for (const e of calls) {
      if (physics && typeof physics[e.method] === 'function') {
        physics[e.method](...e.args);
        isenmoutheCallsApplied++;
      }
      if (e.method === 'addPlatformRect') {
        const [x, y, z, w, d, rotY = 0] = e.args;
        b.put(tmpGeo(boxGeo(w, 1.4, d, 3)), mats.ashStone, compose(x, y - 0.7, z, rotY), { castShadow: true });
        b.put(tmpGeo(boxGeo(w - 0.6, 0.6, d - 0.6)), mats.basalt, compose(x, y - 1.55, z, rotY), { castShadow: false });
        // Underside corbel steps and stone piers on ditch banks (z=1156 & z=1174), below deck so lane stays clear.
        for (let step = 0; step < 3; step++) {
          b.put(unitBox, mats.basalt, compose(x, y - 2.2 - step * 0.75, z, rotY, 0, 0, w - 1.5 - step * 2.2, 0.7, d - 2.5 - step * 4.5), { castShadow: false });
        }
        for (const pz of [1156, 1174]) {
          for (const pxOff of [-4.3, 4.3]) {
            const pierBottom = 16;
            const pierTop = y - 1.4;
            const ph = Math.max(4, pierTop - pierBottom);
            b.put(tmpGeo(boxGeo(2.0, ph, 2.4)), mats.basalt, compose(x + pxOff, pierBottom + ph / 2, pz), { castShadow: true });
            b.put(unitBox, mats.darkRock, compose(x + pxOff, pierTop + 0.3, pz, 0, 0, 0, 2.8, 0.6, 3.0), { castShadow: false });
          }
        }
      } else if (e.method === 'addBox') {
        const [x, y0, z, w, h, d, rotY = 0] = e.args;
        b.put(tmpGeo(boxGeo(w, h, d, 3)), mats.basalt, compose(x, y0 + h / 2, z, rotY), { castShadow: true });
        b.put(unitBox, mats.iron, compose(x, y0 + h + 0.06, z, rotY, 0, 0, w + 0.04, 0.12, d + 0.04), { castShadow: false });
      }
    }

    // Earth-and-stone rampart cross-wall at z=1150: left x[880,954], right x[966,1040].
    addStaticBox(917, 26, 1150, 74, 17, 8);
    addStaticBox(1003, 26, 1150, 74, 17, 8);
    addStaticBox(960, 42, 1150, 12, 5, 8);

    const IZ = ISENMOUTHE.z;
    for (const wx of [917, 1003]) {
      b.put(tmpGeo(boxGeo(74, 21, 8)), mats.slag, compose(wx, 32.5, IZ)); // y 22..43 exact top 43
      b.put(tmpGeo(boxGeo(74.3, 5.0, 8.4)), mats.basalt, compose(wx, 40.5, IZ));
      b.put(tmpGeo(boxGeo(74.4, 0.6, 8.6)), mats.darkIron, compose(wx, 37.6, IZ), { castShadow: false });
      // Dark timber palisade top & iron spikes (visual above collider top 43).
      for (let px = wx - 36; px <= wx + 36; px += 1.25) {
        isenInstItems.push({ part: 'palisadeTop', x: px, y: 44.3, z: IZ });
      }
      for (let px = wx - 35; px <= wx + 35; px += 2.2) {
        isenInstItems.push({ part: 'spike', x: px, y: 45.6, z: IZ - 2.8, rx: -0.3, sy: 0.75 });
      }
    }
    // Passage lintel visual (center y=44.5, h=5 -> y 42..47) & open portcullis raised above y=42.
    b.put(tmpGeo(boxGeo(12, 5, 8)), mats.basalt, compose(960, 44.5, IZ));
    b.put(unitBox, mats.iron, compose(960, 42.25, IZ, 0, 0, 0, 12.2, 0.45, 8.2), { castShadow: false });
    // Raised portcullis frame & bars at z=1152.8, bottom of bars >= 42.5 (12m+ clear above ground 30).
    for (let px = 955.1; px <= 964.95; px += 1.25) {
      b.put(unitBox, mats.iron, compose(px, 44.8, 1152.8, 0, 0, 0, 0.14, 4.6, 0.14), { castShadow: false });
    }
    for (const py of [43.4, 45.8]) {
      b.put(unitBox, mats.iron, compose(960, py, 1152.8, 0, 0, 0, 10.8, 0.18, 0.2), { castShadow: false });
    }

    // Fence of pointed iron posts "like teeth in jaws" at z=1143.
    addStaticBox(919, 28, 1143, 62, 3.5, 0.8);
    addStaticBox(1001, 28, 1143, 62, 3.5, 0.8);
    for (const run of [[888, 950], [970, 1032]]) {
      b.put(unitBox, mats.darkIron, compose((run[0] + run[1]) / 2, 29.6, 1143, 0, 0, 0, run[1] - run[0], 0.22, 0.22), { castShadow: false });
      for (let px = run[0]; px <= run[1]; px += 1.05) {
        isenInstItems.push({ part: 'ironPost', x: px, y: 29.4, z: 1143, rx: -0.18, ry: (px % 2) * 0.3 });
      }
    }

    // Two spur forts on knolls: west (882, 1126), east (1044, 1136). 7x7m footprint, 22m tall.
    for (const [fx, fz] of [[882, 1126], [1044, 1136]]) {
      const yBase = groundAt(fx, fz);
      const boxY0 = yBase - 1;
      addStaticBox(fx, boxY0, fz, 7, 22, 7);
      b.put(tmpGeo(boxGeo(7, 22, 7)), mats.darkRock, compose(fx, boxY0 + 11, fz));
      b.put(tmpGeo(boxGeo(8.4, 4.0, 8.4)), mats.slag, compose(fx, boxY0 + 2.0, fz));
      b.put(tmpGeo(boxGeo(7.4, 0.6, 7.4)), mats.iron, compose(fx, boxY0 + 8, fz), { castShadow: false });
      b.put(tmpGeo(boxGeo(7.4, 0.6, 7.4)), mats.iron, compose(fx, boxY0 + 15, fz), { castShadow: false });
      b.put(tmpGeo(boxGeo(8.6, 1.4, 8.6)), mats.basalt, compose(fx, boxY0 + 21.4, fz));
      // Crenellations on roof rim.
      for (let k = -1.5; k <= 1.5; k += 1) {
        for (const [ox, oz] of [[k * 2.4, -3.9], [k * 2.4, 3.9], [-3.9, k * 2.4], [3.9, k * 2.4]]) {
          b.put(unitBox, mats.basalt, compose(fx + ox, boxY0 + 22.6, fz + oz, 0, 0, 0, 1.3, 1.5, 1.3));
        }
      }
      // Narrow ember slits on faces.
      for (const ry of [0, Math.PI / 2, Math.PI, -Math.PI / 2]) {
        const nx = Math.sin(ry), nz = Math.cos(ry);
        b.put(unitBox, mats.emberGlow, compose(fx + nx * 3.55, boxY0 + 15, fz + nz * 3.55, ry, 0, 0, 0.45, 3.4, 0.14), { castShadow: false });
      }
      addBanner(isenGroup, b, fx, boxY0 + 19, fz - 3.62, Math.PI, 4.2, 9);
      addBanner(isenGroup, b, fx, boxY0 + 19, fz + 3.62, 0, 4.2, 9);
      // Brazier at fort foot facing outward from trail (no collider).
      const bzX = fx + (fx < 960 ? -6.5 : 6.5), bzZ = fz - 5.5;
      const by = groundAt(bzX, bzZ);
      b.put(tmpGeo(new THREE.CylinderGeometry(1.1, 0.6, 0.7, 8)), mats.iron, compose(bzX, by + 1.6, bzZ), { castShadow: false });
      b.put(unitBox, mats.darkTimber, compose(bzX, by + 0.6, bzZ, 0, 0, 0, 0.4, 1.3, 0.4), { castShadow: false });
      addFlame(isenGroup, bzX, by + 2.0, bzZ, 0.95, true);
    }

    runInstanced(isenGroup, isenInstDefs, isenInstItems, { cellSize: 60 });
    runBatcher(b, 'Isenmouthe Rampart & Bridge');

    // Carach Angren lore POI at passage approach (non-overlapping with camp banners & gate POIs).
    const cpY = groundAt(960, 1137);
    interactables.push({
      id: 'carach_angren',
      kind: 'mordor_lore',
      pos: new THREE.Vector3(960, cpY + 2.2, 1137),
      radius: 12,
      label: 'Carach Angren · The Isenmouthe',
      action: () => ({
        tengwar: 'Morannon',
        title: 'Carach Angren · The Isenmouthe',
        sub: '铁颚关 · 魔多北隘铁口',
        lore: 'Carach Angren, the Isenmouthe — a rampart of earth and stone, a fence of pointed iron posts like teeth in jaws, and two spur forts commanding the northern passage from Udûn to Gorgoroth.（铁颚关横亘乌顿谷北口：土石壁垒、如颚中铁齿般的尖铁栅栏与两座前哨堡。）',
        variant: 'mordor',
      }),
      source: 'LotR, The Return of the King, Book VI ch.2 ("The Land of Shadow"): description of Carach Angren / Isenmouthe.',
      reconNote: 'Book Carach Angren earth rampart, iron-teeth fence and spur forts combined with ditch bridge.',
    });
  }

  // Dispose temporary source geometries (SpatialBatcher already cloned them; InstancedMesh geos excluded).
  // Collect geometries actually referenced by InstancedMesh so they are not disposed.
  const usedInstGeos = new Set();
  group.traverse((obj) => {
    if (obj.isInstancedMesh && obj.geometry) usedInstGeos.add(obj.geometry);
  });
  for (const g of tempGeos) {
    if (!usedInstGeos.has(g)) g.dispose();
  }
  tempGeos.clear();

  // Gate state machine update.
  let simTime = 0;
  function update(t, dt, playerPos, isBird = false, birdTarget = null) {
    void birdTarget;
    const stepDt = Number.isFinite(dt) && dt > 0 ? dt : 0;
    if (Number.isFinite(t)) simTime = t;
    else simTime += stepDt;

    const st = gateStates.morannon;
    const px = playerPos?.x ?? 0, pz = playerPos?.z ?? 0;
    const d = Math.hypot(px - 960, pz - 920);
    const insideGateSafeZone = Math.abs(px - 960) < 22 && pz >= 898 && pz <= 942;

    let shouldOpen;
    if (st.forceOpen) shouldOpen = true;
    else if (!isBird && d <= 48) shouldOpen = true;
    else if (st.targetOpen) shouldOpen = isBird ? false : (d < 58 || insideGateSafeZone);
    else shouldOpen = false;

    st.targetOpen = shouldOpen;
    const target = shouldOpen ? MAX_OPEN : 0;
    if (st.openAngle < target) st.openAngle = Math.min(target, st.openAngle + GATE_SPEED * stepDt);
    else if (st.openAngle > target) st.openAngle = Math.max(target, st.openAngle - GATE_SPEED * stepDt);
    st.angle = st.openAngle;
    st.isOpen = st.openAngle > 1.2;

    leftPivot.rotation.y = -st.openAngle || 0;
    rightPivot.rotation.y = st.openAngle || 0;

    const atEndpoint = (st.openAngle === 0 || st.openAngle === MAX_OPEN) && st.openAngle !== lastAppliedAngle;
    if (Math.abs(st.openAngle - lastAppliedAngle) > 0.004 || atEndpoint) {
      applyLeafAngle(st.openAngle);
    }

    // Slow troll-lever wheels & beams follow gate travel.
    for (const w of leverWheels) w.obj.rotation.z = w.sign * st.openAngle * 2.6;
    for (const bm of leverBeams) bm.obj.rotation.z = bm.sign * st.openAngle * 0.28;

    // Layer-2 flame flicker.
    for (const f of flames) {
      const fl = 1 + 0.2 * Math.sin(simTime * 11.3 + f.phase) + 0.09 * Math.sin(simTime * 24.1 + f.phase * 2.3);
      const sw = 1 + 0.1 * Math.sin(simTime * 8.7 + f.phase * 1.7);
      f.group.scale.set(f.baseScale * sw, f.baseScale * fl, f.baseScale * sw);
    }
  }

  const stats = {
    isenmoutheCallsApplied,
    interactables: interactables.length,
    lightCount: lights.length,
    flameCount: flames.length,
    batchMeshes: agg.meshCount,
    batchTriangles: agg.triangles,
    instancedMeshes: agg.instMeshCount,
    instancedInstances: agg.instCount,
    gateLeafMeshes: group.userData.gateLeafMeshCount,
    battleRelicClusters: relicStats.relicClusters,
    battleRelicInstances: relicStats.relicInstances,
    brownLandsInstances: relicStats.brownInstances,
    udunHuts: udunHutCount,
    camps: campSummary,
    maxOpenAngle: MAX_OPEN,
  };

  return {
    group,
    interactables,
    gateStates,
    gateState,
    update,
    stats,
    lights,
    toggleMorannon,
  };
}
