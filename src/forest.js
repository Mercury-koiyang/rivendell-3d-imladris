import * as THREE from 'three';
import { inMinasTirithRect } from './minas-tirith-geo.js';
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { taperedBranch } from './architecture-detail.js';
import { sampleWatercourse, waterSurfaceAt, riverCenterZ, riverHalfWidth, riverWaterY, noise2, PLAYABLE_RADIUS, FORD_CENTER } from './physics.js';
import { WATER_GRAPH } from './watercourses.js';

const clamp = THREE.MathUtils.clamp;

function seededRandom(seed) {
  return () => {
    seed |= 0;
    seed = seed + 0x6D2B79F5 | 0;
    let t = Math.imul(seed ^ seed >>> 15, 1 | seed);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}

const SWITCHBACK = [[-164, 176], [-112, 170], [-148, 140], [-74, 131], [-112, 105], [-42, 94], [-53, 70], [0, 52]];
function distanceToPath(x, z) {
  let best = Infinity;
  for (let i = 0; i < SWITCHBACK.length - 1; i++) {
    const [ax, az] = SWITCHBACK[i], [bx, bz] = SWITCHBACK[i + 1];
    const dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz;
    const t = clamp(((x - ax) * dx + (z - az) * dz) / l2, 0, 1);
    best = Math.min(best, Math.hypot(x - ax - dx * t, z - az - dz * t));
  }
  return best;
}

const texOf = (v) => (v && v.isTexture ? v : v && v.map ? v.map : null);

// Elevation/slope/moisture driven species rule. Higher well-drained ground favours pine;
// moist riparian margins and lower/garden benches favour beech, oak and birch.
export function chooseSpecies({ elevation, slope = 0, waterDist = 999, garden = false, rand = 0.5 }) {
  if (garden && elevation < 24) {
    if (rand < 0.44) return 'beech';
    if (rand < 0.72) return 'oak';
    if (rand < 0.95) return 'birch';
    return 'pine';
  }
  if (waterDist < 10.5 && slope < 2.1 && elevation < 65) {
    if (rand < 0.40) return 'birch';
    if (rand < 0.76) return 'beech';
    return 'oak';
  }
  let pineP = elevation > 55 ? 0.74 : elevation > 40 ? 0.64 : elevation > 24 ? 0.45 : elevation > 15 ? 0.22 : 0.10;
  if (slope > 1.6) pineP = Math.min(0.95, pineP + 0.18);
  if (waterDist < 18) pineP *= 0.45;
  if (rand < pineP) return 'pine';
  const b = (rand - pineP) / Math.max(0.05, 1 - pineP);
  if (waterDist < 22 || b < 0.28) return 'birch';
  return b < 0.66 ? 'beech' : 'oak';
}

function makeTrunkGeometry(seed, rTip, bendX, bendZ) {
  const curve = new THREE.CubicBezierCurve3(
    new THREE.Vector3(0, 0, 0),
    new THREE.Vector3(bendX * 0.4, 0.34, bendZ * 0.4),
    new THREE.Vector3(bendX * 1.3, 0.7, bendZ * 1.2),
    new THREE.Vector3(bendX, 1.0, bendZ),
  );
  const g = taperedBranch(curve, 1.0, rTip, 4, 7);
  g.computeBoundingSphere();
  void seed;
  return g;
}

function makeBranchGeometry(r0, r1, segments, radial, arch = 0.2) {
  const curve = new THREE.CubicBezierCurve3(
    new THREE.Vector3(0, 0, 0),
    new THREE.Vector3(0, arch * 1.4, 0.32),
    new THREE.Vector3(0, arch * 0.6, 0.68),
    new THREE.Vector3(0, arch, 1.0),
  );
  return taperedBranch(curve, r0, r1, segments, radial);
}

function makeRootGeometry() {
  const curve = new THREE.CubicBezierCurve3(
    new THREE.Vector3(0, 0.24, 0),
    new THREE.Vector3(0, 0.2, 0.35),
    new THREE.Vector3(0, -0.05, 0.7),
    new THREE.Vector3(0, -0.24, 1.0),
  );
  return taperedBranch(curve, 0.13, 0.018, 4, 5);
}

function nonIndexedCopy(geo) {
  return geo.index ? geo.toNonIndexed() : geo.clone();
}

function makeLobeGeometry(radius, sx, sy, sz, seed, detail = 0, cx = 0, cy = 0, cz = 0) {
  let g = new THREE.IcosahedronGeometry(radius, detail);
  g.deleteAttribute('uv');
  g.deleteAttribute('normal');
  g = mergeVertices(g);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const n = noise2(x * 3.1 + seed * 0.13, z * 3.1 + y * 2.1 + seed) - 0.5;
    const m = noise2(y * 6.3 - seed, x * 5.7 - z * 4.9) - 0.5;
    const f = 1 + n * 0.55 + m * 0.26;
    p.setXYZ(i, cx + x * f * sx, cy + y * f * sy, cz + z * f * sz);
  }
  g.computeVertexNormals();
  const uv = new Float32Array(p.count * 2);
  for (let i = 0; i < p.count; i++) {
    uv[i * 2] = (p.getX(i) + p.getZ(i)) * 1.3 + 1.7;
    uv[i * 2 + 1] = (p.getY(i) - p.getZ(i)) * 1.3 + 1.1;
  }
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  return g;
}

function makeCrownGeometry(seed, detail) {
  const base = makeLobeGeometry(1, 1.04, 0.86, 1.0, seed, detail);
  base.computeBoundingSphere();
  return base;
}

function makePineSprayGeometry(seed) {
  // Plump overlapping foliage tufts (smooth normals, 40 tris) + 6 short needle tuft tips at the rim.
  const lobeA = makeLobeGeometry(0.56, 1.12, 0.78, 0.95, seed, 0, -0.18, 0.03, 0);
  const lobeB = makeLobeGeometry(0.48, 1.05, 0.74, 0.96, seed + 17, 0, 0.24, -0.05, 0.1);
  const parts = [nonIndexedCopy(lobeA), nonIndexedCopy(lobeB)];
  lobeA.dispose(); lobeB.dispose();
  const pos = [], uv = [];
  let r = seed * 7 + 3;
  const rnd = () => { r = (Math.imul(r, 1664525) + 1013904223) >>> 0; return r / 4294967296; };
  for (let f = 0; f < 6; f++) {
    const a = (f / 6) * Math.PI * 2 + (rnd() - 0.5) * 0.5;
    const spread = 0.22;
    const reach = 0.66 + rnd() * 0.2;
    const y0 = (rnd() - 0.5) * 0.12;
    pos.push(
      Math.cos(a - spread) * 0.28, y0, Math.sin(a - spread) * 0.28,
      Math.cos(a) * reach, y0 + (rnd() - 0.4) * 0.16, Math.sin(a) * reach,
      Math.cos(a + spread) * 0.28, y0 + 0.04, Math.sin(a + spread) * 0.28,
    );
    uv.push(0.1, 0.2, 0.9, 0.6, 0.3, 0.9);
  }
  const fans = new THREE.BufferGeometry();
  fans.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  fans.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  fans.computeVertexNormals();
  parts.push(fans);
  const merged = mergeGeometries(parts, false);
  for (const p of parts) p.dispose();
  merged.computeBoundingBox();
  merged.computeBoundingSphere();
  return merged;
}

function makeFernGeometry() {
  const pos = [], uv = [];
  for (let f = 0; f < 7; f++) {
    const a = (f / 7) * Math.PI * 2 + (f % 2) * 0.2;
    const ca = Math.cos(a), sa = Math.sin(a);
    const side = [-sa, ca];
    const r0 = 0.06, r1 = 0.52, w = 0.13;
    pos.push(
      ca * r0, 0.05, sa * r0,
      ca * r1 * 0.7 + side[0] * w, 0.42, sa * r1 * 0.7 + side[1] * w,
      ca * r1, 0.3, sa * r1,
      ca * r0, 0.05, sa * r0,
      ca * r1, 0.3, sa * r1,
      ca * r1 * 0.7 - side[0] * w, 0.42, sa * r1 * 0.7 - side[1] * w,
    );
    for (let k = 0; k < 6; k++) uv.push(k % 2, k < 3 ? k / 3 : (5 - k) / 3);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.computeVertexNormals();
  return g;
}

export function populateForest({ scene, T, physics, clearOfBuildings, extraClear = null, stats }) {
  const random = seededRandom(73129);
  const group = new THREE.Group();
  group.name = 'Rivendell forest detail';
  group.userData.forest = true;
  group.userData.trees = null;

  const barkTex = texOf(T.bark), leafTex = texOf(T.foliage), pineTex = texOf(T.pine) || leafTex;
  const barkMat = new THREE.MeshStandardMaterial({ map: barkTex, color: 0xd9c8b0, roughness: 0.94 });
  const branchMat = new THREE.MeshStandardMaterial({ map: barkTex, color: 0xcbb69c, roughness: 0.94 });
  const crownMat = new THREE.MeshStandardMaterial({ map: leafTex, color: 0xf2f4e4, roughness: 0.9, side: THREE.DoubleSide });
  const sprayMat = new THREE.MeshStandardMaterial({ map: pineTex, color: 0xf2f7ee, roughness: 0.92, side: THREE.DoubleSide });
  const leafCardMat = new THREE.MeshStandardMaterial({ map: leafTex, color: 0xf4f2e4, roughness: 0.88, side: THREE.DoubleSide });
  const fernMat = new THREE.MeshStandardMaterial({ map: leafTex, color: 0xcde0a8, roughness: 0.92, side: THREE.DoubleSide });

  const barkPalette = { pine: [0x6d5642, 0x7c6350], beech: [0x9c9582, 0xaaa08c], oak: [0x78634d, 0x6b5846], birch: [0xdad4c4, 0xe6e0d0] };
  const crownPalettes = {
    beech: [0x8ea65e, 0xa7b566, 0x789551, 0xc0bd6b, 0x98ad68],
    oak: [0x7d9552, 0x96a45a, 0xb5a455, 0x6f8b4c, 0xc2a259],
    birch: [0xb9c46d, 0xd1c365, 0xa2b662, 0xd8ba5c],
    pine: [0x588a5e, 0x679868, 0x4b7d59, 0x76a271],
  };

  // Trunk geometry variants normalized so local height spans ~[0,1] and base radius = 1.
  const trunkGeos = [
    makeTrunkGeometry(11, 0.25, 0.03, 0.02),   // 0 slender (birch / slender beech)
    makeTrunkGeometry(23, 0.34, -0.035, 0.025), // 1 mid taper (beech / pine)
    makeTrunkGeometry(37, 0.46, 0.04, -0.03),   // 2 stout taper (oak)
  ];
  const branchHiGeo = makeBranchGeometry(0.052, 0.013, 5, 5, 0.22);
  const branchStdGeo = makeBranchGeometry(0.055, 0.014, 4, 4, 0.18);
  const crownHiGeos = [makeCrownGeometry(101, 1), makeCrownGeometry(137, 1)];
  const crownLoGeos = [makeCrownGeometry(211, 0)];
  const sprayGeos = [makePineSprayGeometry(311), makePineSprayGeometry(347)];
  const leafGeo = new THREE.PlaneGeometry(0.52, 0.33);
  const rootGeo = makeRootGeometry();
  const fernGeo = makeFernGeometry();
  const litterGeo = new THREE.CircleGeometry(0.55, 5);
  litterGeo.rotateX(-Math.PI / 2);

  const pools = Object.values(WATER_GRAPH.nodes).filter(n => n && n.kind === 'pool' && n.radius > 0);
  const sightRays = [
    ...[[-24.14, 2.04, 10.13], [-24.44, 2.04, 10.56], [-26.46, 2.04, 10.65], [-26.73, 2.04, 10.36]].map(t => ({
      ax: -36.0, ay: 14.08, az: -25.0, dx: t[0] + 36.0, dy: t[1] - 14.08, dz: t[2] + 25.0,
    })),
    // Third-person orbit camera rays from above/behind the west bedroom terrace toward the lower pavilion.
    ...[[-24.5, 4, 10.2], [-26.5, 6, 9.5], [-25.5, 2.5, 9.8]].map(t => ({
      ax: -40.5, ay: 18.2, az: -33.5, dx: t[0] + 40.5, dy: t[1] - 18.2, dz: t[2] + 33.5,
    })),
  ];
  function treeBlocksSightline(x, y0, z, H, crownR) {
    // Keep crowns from hanging over the west bedroom balcony deck itself.
    if (Math.hypot(x + 33.7, z + 28.7) < crownR * 1.6 + 7.5 && y0 + H > 13.0) return true;
    for (const r of sightRays) {
      for (let s = 0; s <= 40; s++) {
        const t = s / 40;
        const px = r.ax + r.dx * t, py = r.ay + r.dy * t, pz = r.az + r.dz * t;
        if (py >= y0 - 1.5 && py <= y0 + H + 2.5 && Math.hypot(px - x, pz - z) < crownR * 1.8 + 2.4) return true;
      }
    }
    return false;
  }

  function overlapsPlatforms(x, z, r, yBase) {
    for (const p of physics.platforms) {
      const rad = (p.kind === 1 ? p.r : p.hw + p.hd) + r;
      if (Math.abs(p.x - x) > rad || Math.abs(p.z - z) > rad) continue;
      if (p.kind === 1) {
        if (Math.hypot(x - p.x, z - p.z) < p.r + r * 0.5 && p.y > yBase - 1.5 && p.y < yBase + 12) return true;
      } else {
        const dx = x - p.x, dz = z - p.z, lx = dx * p.c - dz * p.s, lz = dx * p.s + dz * p.c;
        if (Math.abs(lx) < p.hw + r * 0.5 && Math.abs(lz) < p.hd + r * 0.5) {
          const py = physics.platformTop(p, lx, lz);
          if (py > yBase - 1.5 && py < yBase + 10) return true;
        }
      }
    }
    return false;
  }

  const boxGrid = new Map(), CELL_B = 20;
  for (const b of physics.boxes) {
    const br = b.hw + b.hd;
    for (let gx = Math.floor((b.x - br) / CELL_B); gx <= Math.floor((b.x + br) / CELL_B); gx++) {
      for (let gz = Math.floor((b.z - br) / CELL_B); gz <= Math.floor((b.z + br) / CELL_B); gz++) {
        const k = `${gx},${gz}`;
        if (!boxGrid.has(k)) boxGrid.set(k, []);
        boxGrid.get(k).push(b);
      }
    }
  }
  function hitsBoxes(x, z, y0, y1, r) {
    const seen = new Set();
    for (let gx = Math.floor((x - r - 2) / CELL_B); gx <= Math.floor((x + r + 2) / CELL_B); gx++) {
      for (let gz = Math.floor((z - r - 2) / CELL_B); gz <= Math.floor((z + r + 2) / CELL_B); gz++) {
        for (const b of (boxGrid.get(`${gx},${gz}`) || [])) {
          if (seen.has(b)) continue;
          seen.add(b);
          if (y1 <= b.y0 || y0 >= b.y1) continue;
          const dx = x - b.x, dz = z - b.z, lx = dx * b.c - dz * b.s, lz = dx * b.s + dz * b.c;
          const qx = Math.max(Math.abs(lx) - b.hw, 0), qz = Math.max(Math.abs(lz) - b.hd, 0);
          if (qx * qx + qz * qz < r * r) return true;
        }
      }
    }
    return false;
  }

  const outdoorClearings = [
    [-92, -152, 23], [-164, 176, 23], [FORD_CENTER.x, FORD_CENTER.z, 30], [-238, riverCenterZ(-238) - 33, 24],
  ];
  const minSpacingHash = new Map();
  function spacingOK(x, z, minD) {
    const kx = Math.floor(x / 10), kz = Math.floor(z / 10);
    for (let gx = kx - 1; gx <= kx + 1; gx++) {
      for (let gz = kz - 1; gz <= kz + 1; gz++) {
        const arr = minSpacingHash.get(`${gx},${gz}`);
        if (!arr) continue;
        for (const [px, pz, pd] of arr) if (Math.hypot(px - x, pz - z) < (minD + pd) * 0.5) return false;
      }
    }
    return true;
  }
  function noteSpacing(x, z, d) {
    const k = `${Math.floor(x / 10)},${Math.floor(z / 10)}`;
    if (!minSpacingHash.has(k)) minSpacingHash.set(k, []);
    minSpacingHash.get(k).push([x, z, d]);
  }

  // Bucket containers keyed by part/geometry + spatial grid cell.
  const buckets = new Map();
  const CELL_BIG = 480, CELL_NEAR = 330;
  const cellInfoForMesh = [];
  function pushItem(part, geo, mat, cellSize, colorHex, treeIdx, transformFn, extra = null) {
    // transformFn runs on dummy before cell computation so position is final translation.
    const dummy = pushItem.dummy || (pushItem.dummy = new THREE.Object3D());
    dummy.rotation.set(0, 0, 0);
    dummy.quaternion.identity();
    dummy.scale.set(1, 1, 1);
    transformFn(dummy);
    dummy.updateMatrix();
    const x = dummy.position.x, z = dummy.position.z;
    const gx = Math.floor(x / cellSize), gz = Math.floor(z / cellSize);
    const geoKey = geo.uuid.slice(0, 8);
    const key = `${part}|${geoKey}|${gx},${gz}`;
    let b = buckets.get(key);
    if (!b) {
      b = { part, geo, mat, cellSize, ox: gx * cellSize, oz: gz * cellSize, items: [] };
      buckets.set(key, b);
    }
    b.items.push({ matrix: dummy.matrix.clone(), color: colorHex, treeIdx });
  }

  const trees = [];
  const statsLocal = { speciesCounts: { pine: 0, beech: 0, oak: 0, birch: 0 } };
  const tmpColor = new THREE.Color();

  function addTree(x, z, opts = {}) {
    if (inMinasTirithRect(x, z, 8)) return false;
    if (extraClear && !extraClear(x, z)) return false;
    const r = Math.hypot(x, z + 15);
    if (r > 1485 || Math.abs(x) > 1490 || Math.abs(z) > 1490) return false;
    if (opts.fixedSpecies && opts.forceGrove !== true) {
      // Still honour all hard clearances below; fixedSpecies just chooses species when allowed.
    }
    const y = physics.heightAt(x, z);
    if (y > 605) return false;
    const slope = Math.hypot(physics.heightAt(x + 1.2, z) - physics.heightAt(x - 1.2, z), physics.heightAt(x, z + 1.2) - physics.heightAt(x, z - 1.2)) / 2.4;
    const wc = sampleWatercourse(x, z);
    const waterDist = wc ? Math.max(0, wc.distance - wc.width * 0.5) : 999;

    const provisionalTrunkR = (opts.trunkR || 0.36);
    if (clearOfBuildings && !clearOfBuildings(x, z, Math.max(2.4, provisionalTrunkR + 2.2))) return false;
    if (waterSurfaceAt(x, z) !== null) return false;
    if (wc && wc.kind !== 'fall' && wc.distance < wc.width * 0.5 + 2.2) return false;
    if (Math.abs(z - riverCenterZ(x)) < riverHalfWidth(x) + 3.8) return false;
    for (const p of pools) if (Math.hypot(x - p.p[0], z - p.p[2]) < p.radius + 2.4) return false;
    const dPath = distanceToPath(x, z);
    if (dPath < 5.2) return false;
    if (Math.abs(x) < 17.5 && z > 38 && z < 192) return false;
    if (Math.abs(x) < 7.5 && z > 8 && z < 60) return false;
    if (Math.abs(x - FORD_CENTER.x) < 16 && Math.abs(z - FORD_CENTER.z) < 30) return false;
    for (const [cx, cz, cr] of outdoorClearings) if (Math.hypot(x - cx, z - cz) < cr) return false;
    if (Math.hypot(x + 3, z + 44) < 3.6) return false;

    const species = opts.species || chooseSpecies({ elevation: y, slope, waterDist, garden: r < 110, rand: random() });
    const Hbase = species === 'pine' ? 15 + random() * 11 : species === 'oak' ? 10 + random() * 5.5 : species === 'birch' ? 10 + random() * 5 : 12 + random() * 6.5;
    const H = Hbase * (opts.scale || 1);
    if (slope > (species === 'pine' ? 2.5 : 2.1)) return false;
    const trunkR = (species === 'oak' ? 0.42 + H * 0.011 : species === 'pine' ? 0.24 + H * 0.008 : species === 'birch' ? 0.18 + H * 0.005 : 0.28 + H * 0.007) * (0.9 + random() * 0.2);
    const crownR = species === 'pine' ? H * (0.25 + random() * 0.06) : species === 'oak' ? H * (0.40 + random() * 0.08) : species === 'birch' ? H * (0.24 + random() * 0.05) : H * (0.32 + random() * 0.07);

    if (treeBlocksSightline(x, y - 0.25, z, H, crownR)) return false;
    const yBase = y - 0.25;
    if (hitsBoxes(x, z, yBase + 0.2, yBase + 7.2, trunkR + 0.28)) return false;
    if (overlapsPlatforms(x, z, trunkR, yBase)) return false;
    const spacingMin = r > 700 ? 9.5 : r > 200 ? 6.8 : 5.6;
    if (!spacingOK(x, z, spacingMin)) return false;

    // Per-species elevation/water statistics sanity is inherent from chooseSpecies; keep explicit moisture guard.
    if (waterDist < 10.5 && species === 'pine') return false;

    noteSpacing(x, z, spacingMin);
    const ti = trees.length;
    const isNear = r < 175 || dPath < 30;
    const isFar = r > 700;
    const lod = isNear ? 'near' : isFar ? 'far' : 'mid';
    trees.push({ x, y: yBase, z, h: H, trunkR, crownR, species, lod, r });

    const trunkVariant = species === 'oak' ? 2 : species === 'birch' ? 0 : (random() < 0.5 ? 0 : 1);
    const trunkH = H * (species === 'pine' ? 0.96 : species === 'oak' ? 0.64 : 0.78);
    const bCol = barkPalette[species][Math.floor(random() * 2)];
    const trunkScaleR = species === 'oak' ? trunkR * 0.92 : trunkR;
    pushItem('trunk', trunkGeos[trunkVariant], barkMat, CELL_BIG, bCol, ti, (o) => {
      o.position.set(x, yBase, z);
      o.rotation.set(0, random() * Math.PI * 2, 0);
      o.scale.set(trunkScaleR, trunkH, trunkScaleR);
    });
    statsLocal.speciesCounts[species]++;

    if (species !== 'pine') {
      const pal = crownPalettes[species];
      const trunkTopY = yBase + trunkH * 0.86;
      const nPrimary = lod === 'far' ? 2 : 4;
      const nSecondary = lod === 'near' ? 4 : 0;
      const clusterCenters = [];
      const nClusters = lod === 'far' ? 2 : lod === 'mid' ? 4 : 5;
      for (let c = 0; c < nClusters; c++) {
        const a = (c / nClusters) * Math.PI * 2 + random() * 0.7;
        const reach = c === nClusters - 1 && lod !== 'far' ? crSmall(crownR, 0.18) : crownR * (0.55 + random() * 0.4);
        const cy = c === nClusters - 1 && lod !== 'far'
          ? yBase + H * (0.90 + random() * 0.05)
          : trunkTopY + H * (0.02 + random() * 0.12);
        const cc = {
          x: x + Math.cos(a) * reach * (c === nClusters - 1 && lod !== 'far' ? 0.5 : 1),
          y: cy,
          z: z + Math.sin(a) * reach * (c === nClusters - 1 && lod !== 'far' ? 0.5 : 1),
          sx: crownR * (0.58 + random() * 0.2), sy: crownR * (0.44 + random() * 0.16), sz: crownR * (0.58 + random() * 0.2),
          col: pal[Math.floor(random() * pal.length)], rot: random() * 6.28,
        };
        clusterCenters.push(cc);
      }
      // Primary branches to cluster centres + forked secondary branches into crown bases.
      const branchTargets = clusterCenters.slice();
      while (branchTargets.length < nPrimary) branchTargets.push(clusterCenters[branchTargets.length % clusterCenters.length]);
      for (let b = 0; b < nPrimary; b++) {
        const cc = branchTargets[b % branchTargets.length];
        const by = yBase + H * (species === 'oak' ? 0.36 + b * 0.06 : 0.44 + b * 0.055);
        const ex = cc.x, ez = cc.z, ey = cc.y - cc.sy * 0.32;
        const L = Math.hypot(ex - x, ey - by, ez - z);
        const dir = new THREE.Vector3(ex - x, ey - by, ez - z).normalize();
        const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0.2, 1).normalize(), dir);
        pushItem('branch', lod === 'near' ? branchHiGeo : branchStdGeo, branchMat, lod === 'near' ? CELL_NEAR : CELL_BIG, bCol, ti, (o) => {
          o.position.set(x, by, z);
          o.quaternion.copy(q);
          o.scale.setScalar(L);
        });
      }
      for (let s = 0; s < nSecondary; s++) {
        const cc = clusterCenters[s % clusterCenters.length];
        const a0 = Math.atan2(cc.z - z, cc.x - x) + (s % 2 ? 0.5 : -0.5);
        const sx0 = x + Math.cos(a0) * crownR * 0.22, sz0 = z + Math.sin(a0) * crownR * 0.22, sy0 = yBase + H * (0.52 + random() * 0.14);
        const ex = cc.x + (random() - 0.5) * crownR * 0.35, ez = cc.z + (random() - 0.5) * crownR * 0.35, ey = cc.y - cc.sy * 0.15;
        const L = Math.hypot(ex - sx0, ey - sy0, ez - sz0);
        const dir = new THREE.Vector3(ex - sx0, ey - sy0, ez - sz0).normalize();
        const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0.2, 1).normalize(), dir);
        pushItem('branch', branchHiGeo, branchMat, CELL_NEAR, bCol, ti, (o) => {
          o.position.set(sx0, sy0, sz0);
          o.quaternion.copy(q);
          o.scale.setScalar(L);
        });
      }

      clusterCenters.forEach((cc, ci) => {
        const geos = lod === 'near' ? crownHiGeos : crownLoGeos;
        pushItem('broadleafCrown', geos[ci % geos.length], crownMat, lod === 'near' ? CELL_NEAR : CELL_BIG, cc.col, ti, (o) => {
          o.position.set(cc.x, cc.y, cc.z);
          o.rotation.set((random() - 0.5) * 0.4, cc.rot, (random() - 0.5) * 0.4);
          o.scale.set(cc.sx, cc.sy, cc.sz);
        });
      });

      const leafPerTree = lod === 'near' ? 110 : lod === 'mid' ? 16 : 0;
      for (let l = 0; l < leafPerTree; l++) {
        const cc = clusterCenters[l % clusterCenters.length];
        const th = random() * Math.PI * 2, v = random() * 2 - 1, rr = Math.cbrt(random());
        const rad = Math.sqrt(1 - v * v);
        const lx = cc.x + Math.cos(th) * rad * cc.sx * 1.06 * rr;
        const ly = cc.y + v * cc.sy * 1.06 * rr;
        const lz = cc.z + Math.sin(th) * rad * cc.sz * 1.06 * rr;
        const lc = pal[Math.floor(random() * pal.length)];
        pushItem('leaf', leafGeo, leafCardMat, CELL_NEAR, lc, ti, (o) => {
          o.position.set(lx, ly, lz);
          o.rotation.set(random() * Math.PI, random() * 6.28, random() * Math.PI);
          o.scale.setScalar(0.85 + random() * 0.7);
        });
      }

      // Buttress roots on close-route broadleaf trees.
      if (lod === 'near' && r < 230) {
        const nRoots = 3 + Math.floor(random() * 3);
        for (let rt = 0; rt < nRoots; rt++) {
          const a = (rt / nRoots) * Math.PI * 2 + random() * 0.6;
          const len = trunkR * (4.2 + random() * 2.4);
          pushItem('root', rootGeo, barkMat, CELL_NEAR, bCol, ti, (o) => {
            o.position.set(x + Math.cos(a) * trunkR * 0.4, y - 0.12, z + Math.sin(a) * trunkR * 0.4);
            o.rotation.set(0, Math.atan2(Math.cos(a), Math.sin(a)), 0);
            o.scale.setScalar(len);
          });
        }
      }
    } else {
      // Irregular pine whorls with lush multi-lobe needle-spray pads, never stacked cones.
      const pal = crownPalettes.pine;
      const nWhorls = lod === 'far' ? 3 : 4 + Math.floor(random() * 2);
      for (let w = 0; w < nWhorls; w++) {
        const wt = w / Math.max(1, nWhorls - 1);
        const wy = yBase + H * (0.36 + wt * 0.53) + (random() - 0.5) * 0.9;
        const nBr = lod === 'far' ? 2 : (random() < 0.55 ? 3 : 2);
        const phase = random() * Math.PI * 2;
        for (let b = 0; b < nBr; b++) {
          if (random() < 0.1) continue; // gaps in whorls for irregular outline
          const a = phase + (b / nBr) * Math.PI * 2 + (random() - 0.5) * 0.55;
          const reach = H * (0.26 - wt * 0.15) * (0.6 + random() * 0.7);
          const sx = x + Math.cos(a) * reach, sz = z + Math.sin(a) * reach;
          const sy = wy + (random() - 0.4) * 0.8;
          const wSpr = (H / 19) * (3.1 + random() * 1.4) * (1 - wt * 0.22);
          pushItem('pineSpray', sprayGeos[(w + b) % sprayGeos.length], sprayMat, CELL_BIG, pal[Math.floor(random() * pal.length)], ti, (o) => {
            o.position.set(sx, sy, sz);
            o.rotation.set((random() - 0.5) * 0.35, -a + random() * 1.2, (random() - 0.5) * 0.35);
            o.scale.set(wSpr, wSpr * (0.85 + random() * 0.25), wSpr * (0.9 + random() * 0.2));
          });
          if (lod === 'near' && b === 0 && w % 2 === 0) {
            const ex = x + Math.cos(a) * reach * 0.92, ez = z + Math.sin(a) * reach * 0.92, ey = sy - 0.2;
            const L = Math.hypot(ex - x, ey - wy, ez - z);
            const dir = new THREE.Vector3(ex - x, ey - wy, ez - z).normalize();
            const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0.2, 1).normalize(), dir);
            pushItem('branch', branchStdGeo, branchMat, CELL_BIG, bCol, ti, (o) => {
              o.position.set(x, wy, z); o.quaternion.copy(q); o.scale.setScalar(L);
            });
          }
        }
      }
      // Upright leader foliage tuft at crown apex.
      pushItem('pineSpray', sprayGeos[1], sprayMat, CELL_BIG, pal[1], ti, (o) => {
        o.position.set(x, yBase + H * 0.93, z);
        o.rotation.set(0, random() * 6, 0);
        const ls = H / 20;
        o.scale.set(ls * 2.6, ls * 3.4, ls * 2.6);
      });
    }

    if (r < PLAYABLE_RADIUS) physics.addCylinder(x, z, trunkR + 0.12, yBase, yBase + H * 0.72);
    return true;
  }

  function crSmall(v, f) { return v * f; }

  // 1. Curated grove positions near hall/council/terraces (broadleaf garden character, clearances enforced).
  const oldGroves = [[-40,-18],[-43,-30],[-44,-46],[-32,-50],[-18,-54],[18,-52],[32,-48],[36,-36],[23,-32],[-14,-44],[-42,18],[-34,26],[-30,52],[30,54],[38,58],[-34,58],[60,-22],[66,-14],[70,12],[64,26],[52,30],[74,-2],[34,22],[52,-28],[-52,24],[-62,42],[68,44],[-28,68],[28,70],[56,-34],[-58,-12],[14,-58],[-38,38]];
  for (const [x, z] of oldGroves) {
    addTree(x + (random() - 0.5) * 1.5, z + (random() - 0.5) * 1.5, { species: random() < 0.78 ? (random() < 0.55 ? 'beech' : 'oak') : 'birch', scale: 0.95 + random() * 0.2 });
  }

  // 2. Dense garden / inner woodland trees inside r < 180 (broadleaf-rich garden + pine on higher rim).
  for (let i = 0; i < 2400; i++) {
    const a = random() * Math.PI * 2, r = Math.sqrt(random()) * 185;
    const x = Math.cos(a) * r, z = Math.sin(a) * r - 15;
    addTree(x, z, {});
  }

  // 3. Switchback path verge broadleaf / birch / pine bands (outside 5.2m path clearance).
  const pathPts = SWITCHBACK;
  for (let seg = 0; seg < pathPts.length - 1; seg++) {
    const [ax, az] = pathPts[seg], [bx, bz] = pathPts[seg + 1];
    for (let t = 0; t <= 1; t += 0.045) {
      for (const side of [-1, 1]) {
        const off = 7.5 + random() * 22;
        const dx = bx - ax, dz = bz - az, l = Math.hypot(dx, dz);
        const x = ax + dx * t + (-dz / l) * off * side + (random() - 0.5) * 3;
        const z = az + dz * t + (dx / l) * off * side + (random() - 0.5) * 3;
        addTree(x, z, {});
      }
    }
  }

  // 4. Northern & outer montane forest: pines dominate above +40m, broadleaf lower flanks.
  for (let i = 0; i < 5200; i++) {
    const a = random() * Math.PI * 2, r = Math.sqrt(150 * 150 + random() * (1480 * 1480 - 150 * 150));
    const x = Math.cos(a) * r, z = Math.sin(a) * r - 15;
    addTree(x, z, {});
  }

  // 5. Riparian broadleaf groves near stream corridors (moisture-driven placement outside water).
  for (const e of WATER_GRAPH.edges) {
    if (e.kind !== 'stream') continue;
    const a = WATER_GRAPH.nodes[e.from], b = WATER_GRAPH.nodes[e.to];
    const len = Math.hypot(b.p[0] - a.p[0], b.p[2] - a.p[2]);
    for (let s = 0; s < Math.ceil(len / 3); s++) {
      const t = random();
      for (const side of [-1, 1]) {
        if (random() > 0.55) continue;
        const dx = b.p[0] - a.p[0], dz = b.p[2] - a.p[2], l = len || 1;
        const off = e.width * 0.5 + 5.5 + random() * 16;
        const x = a.p[0] + dx * t + (-dz / l) * off * side;
        const z = a.p[2] + dz * t + (dx / l) * off * side;
        if (Math.hypot(x, z + 15) < 175 || Math.hypot(x, z + 15) > 1400) {
          const y = physics.heightAt(x, z);
          addTree(x, z, { species: y < 55 ? chooseSpecies({ elevation: y, waterDist: 3 + random() * 5, rand: random() }) : undefined });
        }
      }
    }
  }

  // 6. Understorey ferns and fallen-leaf litter around walkable routes, riparian margins and clearings.
  for (let i = 0; i < 6500; i++) {
    const x = (random() - 0.5) * 520, z = -40 + (random() - 0.5) * 520;
    const r = Math.hypot(x, z + 15);
    if (r > 250) continue;
    const dPath = distanceToPath(x, z);
    const wc = sampleWatercourse(x, z);
    const nearWater = wc && wc.kind !== 'fall' && wc.distance < wc.width * 0.5 + 16;
    if (dPath > 48 && r > 135 && !nearWater) continue;
    if (dPath < 3.0 || waterSurfaceAt(x, z) !== null) continue;
    if (extraClear && !extraClear(x, z)) continue;
    if (clearOfBuildings && !clearOfBuildings(x, z, 1.2)) continue;
    const y = physics.heightAt(x, z);
    if (y > 120) continue;
    const isFern = random() < 0.52;
    const s = isFern ? 0.8 + random() * 0.9 : 0.7 + random() * 1.1;
    pushItem(isFern ? 'fern' : 'litter', isFern ? fernGeo : litterGeo, isFern ? fernMat : leafCardMat, CELL_NEAR, isFern ? (random() < 0.5 ? 0x6d924d : 0x84a05a) : (random() < 0.5 ? 0xb8904c : 0x9d7d45), -1, (o) => {
      o.position.set(x, y + (isFern ? 0.02 : 0.06), z);
      o.rotation.set(0, random() * 6.28, 0);
      o.scale.setScalar(s);
    });
  }

  // Build spatially grouped InstancedMeshes directly under group.
  const partMaterials = new Set();
  for (const b of buckets.values()) {
    const mesh = new THREE.InstancedMesh(b.geo, b.mat, b.items.length);
    if (!b.geo.boundingSphere) b.geo.computeBoundingSphere();
    let normalReferenceRadius = 0;
    for (const item of b.items) normalReferenceRadius = Math.max(normalReferenceRadius, b.geo.boundingSphere.radius * item.matrix.getMaxScaleOnAxis());
    mesh.userData.normalReferenceRadius = normalReferenceRadius;
    mesh.name = `Forest ${b.part} [${b.ox},${b.oz}]`;
    mesh.userData.forestPart = b.part;
    mesh.userData.cellSize = b.cellSize;
    mesh.userData.cellOrigin = [b.ox, b.oz];
    if (b.part === 'trunk') mesh.userData.speciesPerInstance = b.items.map(it => trees[it.treeIdx]?.species);
    if (b.part !== 'fern' && b.part !== 'litter') mesh.userData.treeIndices = b.items.map(it => it.treeIdx);
    mesh.castShadow = b.part === 'trunk' || b.part === 'broadleafCrown' || b.part === 'branch';
    mesh.receiveShadow = true;
    b.items.forEach((it, i) => {
      mesh.setMatrixAt(i, it.matrix);
      mesh.setColorAt(i, tmpColor.setHex(it.color));
    });
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    mesh.computeBoundingSphere();
    group.add(mesh);
    partMaterials.add(b.mat);
  }

  stats.treeCount = trees.length;
  stats.leafInstances = buckets.size ? [...buckets.values()].filter(b => b.part === 'leaf').reduce((s, b) => s + b.items.length, 0) : 0;
  stats.forestInstances = [...buckets.values()].reduce((s, b) => s + b.items.length, 0);
  stats.forestInstancedMeshCount = group.children.length;
  stats.speciesCounts = statsLocal.speciesCounts;

  group.userData.trees = trees;
  scene.add(group);
  return { group, stats, trees };
}
