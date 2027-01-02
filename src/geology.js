import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { ConvexGeometry } from 'three/addons/geometries/ConvexGeometry.js';
import { riverCenterZ, riverHalfWidth, waterSurfaceAt, noise2, spurSDF, FORD_CENTER, PLAYABLE_RADIUS } from './physics.js';
import { WATER_GRAPH, streamChannelSpan } from './watercourses.js';

const clamp = THREE.MathUtils.clamp;
const lerp = THREE.MathUtils.lerp;
const smooth = THREE.MathUtils.smoothstep;

function seededRandom(seed) {
  return () => {
    seed |= 0;
    seed = seed + 0x6D2B79F5 | 0;
    let t = Math.imul(seed ^ seed >>> 15, 1 | seed);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}

// World-space triplanar rock sampling on MeshStandardMaterial. Only albedo map lookup changes;
// geometry positions, normals and the SketchRenderer normal/depth passes stay untouched.
export function applyRockTriplanar(material, { scale = 0.075, strength = 1.0 } = {}) {
  if (!material || material.userData.triplanarRock) return material;
  material.userData.triplanarRock = true;
  material.userData.triplanarScale = scale;
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uTriScale = { value: scale };
    shader.uniforms.uTriStrength = { value: strength };
    shader.uniforms.uTriDistance = { value: 420 };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vTriWorldPos;\nvarying vec3 vTriWorldNormal;')
      .replace('#include <worldpos_vertex>', /* glsl */`
        #include <worldpos_vertex>
        vec4 triLocal = vec4(transformed, 1.0);
        vec3 triNrm = objectNormal;
        #ifdef USE_INSTANCING
          triLocal = instanceMatrix * triLocal;
          triNrm = mat3(instanceMatrix) * triNrm;
        #endif
        vTriWorldPos = (modelMatrix * triLocal).xyz;
        vTriWorldNormal = normalize(mat3(modelMatrix) * triNrm);
      `);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', /* glsl */`
        #include <common>
        varying vec3 vTriWorldPos;
        varying vec3 vTriWorldNormal;
        uniform float uTriScale;
        uniform float uTriStrength;
        uniform float uTriDistance;
      `)
      .replace('#include <map_fragment>', /* glsl */`
        #ifdef USE_MAP
          vec3 triN = normalize(vTriWorldNormal);
          vec3 triW = pow(abs(triN), vec3(4.0));
          triW /= max(1e-4, (triW.x + triW.y + triW.z));
          vec3 triP = vTriWorldPos * uTriScale;
          vec4 triX = texture2D(map, triP.zy + vec2(0.17, 0.31));
          vec4 triY = texture2D(map, triP.xz + vec2(0.43, 0.11));
          vec4 triZ = texture2D(map, triP.xy + vec2(0.29, 0.53));
          vec4 coarseSample = triX * triW.x + triY * triW.y + triZ * triW.z;
          float triDist = distance(cameraPosition, vTriWorldPos);
          vec4 triSample = coarseSample;
          if (triDist < uTriDistance) {
            vec3 triPd = vTriWorldPos * (uTriScale * 3.7);
            vec4 dX = texture2D(map, triPd.zy + vec2(0.61, 0.23));
            vec4 dY = texture2D(map, triPd.xz + vec2(0.37, 0.71));
            vec4 dZ = texture2D(map, triPd.xy + vec2(0.53, 0.41));
            vec4 fineSample = dX * triW.x + dY * triW.y + dZ * triW.z;
            triSample = mix(coarseSample, fineSample, 0.38);
          }
          vec4 flatSample = texture2D(map, vMapUv);
          float steep = 1.0 - abs(triN.y);
          float triMix = mix(0.65, 1.0, smoothstep(0.12, 0.45, steep)) * uTriStrength;
          diffuseColor *= mix(flatSample, triSample, triMix);
        #endif
      `);
  };
  material.customProgramCacheKey = () => `rivendell-triplanar-rock-${scale.toFixed(4)}-${strength.toFixed(3)}`;
  material.needsUpdate = true;
  return material;
}

function fillBoxUVs(geo, scale = 0.35) {
  const p = geo.attributes.position, n = geo.attributes.normal;
  const uv = new Float32Array(p.count * 2);
  for (let i = 0; i < p.count; i++) {
    const nx = Math.abs(n.getX(i)), ny = Math.abs(n.getY(i)), nz = Math.abs(n.getZ(i));
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    if (ny > nx && ny > nz) { uv[i * 2] = x * scale; uv[i * 2 + 1] = z * scale; }
    else if (nx > nz) { uv[i * 2] = z * scale; uv[i * 2 + 1] = y * scale; }
    else { uv[i * 2] = x * scale; uv[i * 2 + 1] = y * scale; }
  }
  geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  return geo;
}

function convexChunk(random, cx, cy, cz, w, h, d, pts = 24, rough = 0.18, rotY = 0) {
  const v = [];
  const cosR = Math.cos(rotY), sinR = Math.sin(rotY);
  for (let i = 0; i < pts; i++) {
    const face = i % 6;
    let x = (random() - 0.5) * 2, y = (random() - 0.5) * 2, z = (random() - 0.5) * 2;
    if (face === 0) x = 1; else if (face === 1) x = -1;
    else if (face === 2) y = 1; else if (face === 3) y = -1;
    else if (face === 4) z = 1; else z = -1;
    x *= 1 + (random() - 0.5) * rough * 2;
    y *= 1 + (random() - 0.5) * rough * 1.4;
    z *= 1 + (random() - 0.5) * rough * 2;
    const px = x * w * 0.5, py = y * h * 0.5, pz = z * d * 0.5;
    v.push(new THREE.Vector3(cx + px * cosR + pz * sinR, cy + py, cz - px * sinR + pz * cosR));
  }
  const g = new ConvexGeometry(v);
  fillBoxUVs(g, 0.4);
  g.userData.boxSpec = { cx, cy, cz, w, h, d, rotY };

  return g;
}


function normalizePrototype(parts, kind) {
  const chunksMeta = parts.map(g => {
    const p = g.attributes.position, vts = [];
    for (let i = 0; i < p.count; i++) vts.push([p.getX(i), p.getY(i), p.getZ(i)]);
    return { group: g.userData.coreGroup || null, verts: vts };
  });
  const merged = mergeGeometries(parts, false);
  for (const g of parts) g.dispose();
  merged.computeBoundingBox();
  const bb = merged.boundingBox;
  const cx = (bb.min.x + bb.max.x) / 2, cz = (bb.min.z + bb.max.z) / 2;
  const sx = 1 / Math.max(1e-4, bb.max.x - bb.min.x);
  const sy = 1 / Math.max(1e-4, bb.max.y - bb.min.y);
  const sz = 1 / Math.max(1e-4, bb.max.z - bb.min.z);

  // One exact vertex-bounds box per convex chunk part: every convex chunk hull is inside its own
  // vertex box (by convexity), so the union of all per-part boxes covers 100% of rock geometry.
  // Local ry = 0 -> exact rigid OBB world transform for untilted instances (no shear/skew).
  const coreBoxes = [];
  chunksMeta.forEach((cm, idx) => {
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity, z0 = Infinity, z1 = -Infinity;
    for (const [x, y, z] of cm.verts) {
      x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); z0 = Math.min(z0, z); z1 = Math.max(z1, z);
    }
    const x0n = (x0 - cx) * sx, x1n = (x1 - cx) * sx, z0n = (z0 - cz) * sz, z1n = (z1 - cz) * sz;
    const y0n = Math.max(0, (y0 - bb.min.y) * sy), y1n = Math.min(1, (y1 - bb.min.y) * sy);
    coreBoxes.push({ group: `part${idx}`, x: (x0n + x1n) * 0.5, y: (y0n + y1n) * 0.5, z: (z0n + z1n) * 0.5, y0n, y1n, hx: (x1n - x0n) * 0.5, hy: (y1n - y0n) * 0.5, hz: (z1n - z0n) * 0.5, ry: 0 });
  });

  const m = new THREE.Matrix4().makeTranslation(-cx, -bb.min.y, -cz);
  merged.applyMatrix4(m);
  merged.applyMatrix4(new THREE.Matrix4().makeScale(sx, sy, sz));
  merged.userData.coreBoxes = coreBoxes;
  merged.computeBoundingBox();
  const p = merged.attributes.position, n = merged.attributes.normal, uv = merged.attributes.uv;
  for (let i = 0; i < p.count; i++) {
    const nx = Math.abs(n.getX(i)), ny = Math.abs(n.getY(i)), nz = Math.abs(n.getZ(i));
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    if (ny > nx && ny > nz) uv.setXY(i, x * 2.2 + 0.3, z * 2.2);
    else if (nx > nz) uv.setXY(i, z * 2.2, y * 2.2);
    else uv.setXY(i, x * 2.2, y * 2.2);
  }
  merged.computeBoundingSphere();
  return merged;
}

function makeJointedRockPrototype(seed, kind) {
  const random = seededRandom(seed);
  const parts = [];
  if (kind === 'cliff') {
    // 3-4 vertical sub-columns separated by deep joint clefts, each broken into offset strata tiers.
    const cols = 3 + (seed % 2);
    const colH = [];
    for (let c = 0; c < cols; c++) {
      const u = (c / (cols - 1) - 0.5);
      const cx = u * 0.66 + (random() - 0.5) * 0.06;
      const cz = (random() - 0.5) * 0.22 + (c % 2 ? 0.06 : -0.06);
      const cw = 0.34 + random() * 0.14, cd = 0.46 + random() * 0.18;
      const hTop = 0.78 + random() * 0.24;
      colH.push(hTop);
      const cuts = [0, 0.28 + random() * 0.1, 0.58 + random() * 0.08, hTop];
      for (let t = 0; t < 3; t++) {
        const y0 = cuts[t], y1 = cuts[t + 1], th = y1 - y0;
        const shrink = 1 - t * (0.05 + random() * 0.06);
        const ox = cx + (random() - 0.35) * 0.07;
        const oz = cz + (random() - 0.5) * 0.07;
        const part = convexChunk(random, ox, y0 + th / 2, oz, cw * shrink, th * 1.08, cd * shrink, 24, 0.16, (random() - 0.5) * 0.35);
        part.userData.coreGroup = `col${c}`;
        parts.push(part);
      }
    }
    // Fractured basal wedge blocks at the foot.
    for (let k = 0; k < 2; k++) {
      const part = convexChunk(random, (k ? 1 : -1) * (0.28 + random() * 0.12), 0.07, (random() - 0.5) * 0.3, 0.28, 0.2, 0.36, 18, 0.22, random());
      part.userData.coreGroup = null;
      parts.push(part);
    }
  } else if (kind === 'buttress') {
    // Projecting steep rock rib: wider splayed foot, stepped narrower upper ribs.
    const ribs = 2 + (seed % 2);
    for (let c = 0; c < ribs; c++) {
      const cx = (c / (ribs - 1) - 0.5) * 0.48 + (random() - 0.5) * 0.05;
      const cz = (random() - 0.5) * 0.16;
      const hTop = 0.84 + random() * 0.16;
      const cuts = [0, 0.36 + random() * 0.1, 0.7 + random() * 0.08, hTop];
      for (let t = 0; t < 3; t++) {
        const y0 = cuts[t], y1 = cuts[t + 1], th = y1 - y0;
        const w = (0.38 - t * 0.055) * (0.85 + random() * 0.3);
        const d = (0.78 - t * 0.14) * (0.88 + random() * 0.24);
        const part = convexChunk(random, cx * (1 - t * 0.12), y0 + th / 2, cz + t * 0.03, w, th * 1.1, d, 20, 0.18, (random() - 0.5) * 0.4);
        part.userData.coreGroup = `rib${c}`;
        parts.push(part);
      }
    }
  } else if (kind === 'ledge') {
    // Overlapping flat strata shelves with irregular broken front lip.
    for (let k = 0; k < 3; k++) {
      const w = 0.42 + random() * 0.14, d = 0.62 + random() * 0.22, h = 0.55 + random() * 0.3;
      const part = convexChunk(random, (k - 1) * 0.28 + (random() - 0.5) * 0.06, 0.35 + random() * 0.18, (random() - 0.5) * 0.16, w, h, d, 22, 0.2, (random() - 0.5) * 0.3);
      part.userData.coreGroup = k === 1 ? 'main' : null;
      parts.push(part);
    }
  } else if (kind === 'slab') {
    const main = convexChunk(random, 0, 0.45, 0, 0.86, 0.86, 0.82, 26, 0.26, (random() - 0.5) * 0.5);
    main.userData.coreGroup = 'main';
    parts.push(main);
    const sub = convexChunk(random, (random() - 0.5) * 0.3, 0.3, (random() - 0.5) * 0.3, 0.55, 0.55, 0.52, 18, 0.24, random());
    sub.userData.coreGroup = null;
    parts.push(sub);
  } else if (kind === 'talus' || kind === 'wetRock') {
    const main = convexChunk(random, 0, 0.48, 0, 0.92, 0.92, 0.88, kind === 'talus' ? 18 : 22, 0.3, random() * 3);
    main.userData.coreGroup = 'main';
    parts.push(main);
    if (kind === 'wetRock') {
      const sub = convexChunk(random, 0.14, 0.36, -0.1, 0.52, 0.62, 0.55, 14, 0.28, random() * 2);
      sub.userData.coreGroup = null;
      parts.push(sub);
    }
  }
  return normalizePrototype(parts, kind);
}

function makePlantPocketGeometry(seed) {
  const random = seededRandom(seed);
  const parts = [];
  for (let k = 0; k < 3; k++) {
    const g = new THREE.IcosahedronGeometry(0.32, 0);
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const n = 0.8 + noise2(p.getX(i) * 5 + seed, p.getZ(i) * 5 + k) * 0.4;
      p.setXYZ(i, p.getX(i) * n + (k - 1) * 0.22, p.getY(i) * n * 0.55 + 0.28 + (k === 1 ? 0.12 : 0), p.getZ(i) * n + (k % 2 ? 0.12 : -0.1));
    }
    g.computeVertexNormals();
    parts.push(g);
  }
  const merged = mergeGeometries(parts, false);
  for (const g of parts) g.dispose();
  merged.computeBoundingBox();
  const bb = merged.boundingBox;
  merged.translate(-(bb.min.x + bb.max.x) / 2, -bb.min.y, -(bb.min.z + bb.max.z) / 2);
  const p = merged.attributes.position, n = merged.attributes.normal, uv = merged.attributes.uv;
  for (let i = 0; i < p.count; i++) uv.setXY(i, (p.getX(i) + p.getZ(i)) * 1.5 + 0.5, p.getY(i) * 1.5);
  void n;
  merged.computeBoundingSphere();
  return merged;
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

function cross2D(ax, az, bx, bz) { return ax * bz - az * bx; }
function onSeg2D(px, pz, ax, az, bx, bz) {
  return px >= Math.min(ax, bx) - 1e-9 && px <= Math.max(ax, bx) + 1e-9 && pz >= Math.min(az, bz) - 1e-9 && pz <= Math.max(az, bz) + 1e-9;
}
function segIntersect2D(ax, az, bx, bz, cx, cz, dx, dz) {
  const d1 = cross2D(bx - ax, bz - az, cx - ax, cz - az), d2 = cross2D(bx - ax, bz - az, dx - ax, dz - az);
  const d3 = cross2D(dx - cx, dz - cz, ax - cx, az - cz), d4 = cross2D(dx - cx, dz - cz, bx - cx, bz - cz);
  if (((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0))) return true;
  if (Math.abs(d1) < 1e-9 && onSeg2D(cx, cz, ax, az, bx, bz)) return true;
  if (Math.abs(d2) < 1e-9 && onSeg2D(dx, dz, ax, az, bx, bz)) return true;
  if (Math.abs(d3) < 1e-9 && onSeg2D(ax, az, cx, cz, dx, dz)) return true;
  if (Math.abs(d4) < 1e-9 && onSeg2D(bx, bz, cx, cz, dx, dz)) return true;
  return false;
}
function pointSegDist2D(px, pz, ax, az, bx, bz) {
  const dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz;
  const t = l2 > 1e-12 ? clamp(((px - ax) * dx + (pz - az) * dz) / l2, 0, 1) : 0;
  return Math.hypot(px - (ax + dx * t), pz - (az + dz * t));
}
function segSegDist2D(ax, az, bx, bz, cx, cz, dx, dz) {
  if (segIntersect2D(ax, az, bx, bz, cx, cz, dx, dz)) return 0;
  return Math.min(pointSegDist2D(ax, az, cx, cz, dx, dz), pointSegDist2D(bx, bz, cx, cz, dx, dz), pointSegDist2D(cx, cz, ax, az, bx, bz), pointSegDist2D(dx, dz, ax, az, bx, bz));
}
function segAabbDist2D(sx0, sz0, sx1, sz1, minX, maxX, minZ, maxZ) {
  const dx = sx1 - sx0, dz = sz1 - sz0;
  const p = [-dx, dx, -dz, dz], q = [sx0 - minX, maxX - sx0, sz0 - minZ, maxZ - sz0];
  let t0 = 0, t1 = 1, inside = true;
  for (let i = 0; i < 4; i++) {
    if (Math.abs(p[i]) < 1e-12) { if (q[i] < 0) { inside = false; break; } }
    else {
      const r = q[i] / p[i];
      if (p[i] < 0) { if (r > t1) { inside = false; break; } if (r > t0) t0 = r; }
      else { if (r < t0) { inside = false; break; } if (r < t1) t1 = r; }
    }
  }
  if (inside && t0 <= t1) return 0;
  return Math.min(
    segSegDist2D(sx0, sz0, sx1, sz1, minX, minZ, maxX, minZ),
    segSegDist2D(sx0, sz0, sx1, sz1, maxX, minZ, maxX, maxZ),
    segSegDist2D(sx0, sz0, sx1, sz1, maxX, maxZ, minX, maxZ),
    segSegDist2D(sx0, sz0, sx1, sz1, minX, maxZ, minX, minZ),
  );
}
function pointAabbDist2D(x, z, minX, maxX, minZ, maxZ) {
  return Math.hypot(Math.max(minX - x, 0, x - maxX), Math.max(minZ - z, 0, z - maxZ));
}

export function buildGeology(scene, M, physics, clearOfBuildings = null, extraClear = null) {
  const random = seededRandom(918273);
  const group = new THREE.Group();
  group.name = 'Geological cliff and talus detail';
  group.userData.geology = true;

  if (M.ground) applyRockTriplanar(M.ground, { scale: 0.072, strength: 1.0 });

  const rockTex = M.cliffRock?.map || M.rock?.map || M.ground?.map || null;
  const dryCliffMat = applyRockTriplanar(new THREE.MeshStandardMaterial({ map: rockTex, color: 0xbfc4ba, roughness: 0.97 }), { scale: 0.055 });
  const buttressMat = applyRockTriplanar(new THREE.MeshStandardMaterial({ map: rockTex, color: 0xb8beb3, roughness: 0.96 }), { scale: 0.075 });
  const ledgeMat = applyRockTriplanar(new THREE.MeshStandardMaterial({ map: rockTex, color: 0xc4c6b8, roughness: 0.95 }), { scale: 0.11 });
  const slabMat = applyRockTriplanar(new THREE.MeshStandardMaterial({ map: rockTex, color: 0xbcc0b4, roughness: 0.95 }), { scale: 0.15 });
  const talusMat = applyRockTriplanar(new THREE.MeshStandardMaterial({ map: rockTex, color: 0xb2b8ac, roughness: 0.96 }), { scale: 0.22 });
  const wetMat = applyRockTriplanar(new THREE.MeshStandardMaterial({ map: rockTex, color: 0x4b5b59, roughness: 0.3 }), { scale: 0.2 });
  const pocketMat = new THREE.MeshStandardMaterial({ map: M.foliage?.map || null, color: 0x789252, roughness: 0.92 });

  // Spatial hash of building/architecture OBB colliders and walkable platforms.
  const boxGrid = new Map(), CELL_B = 20;
  for (const b of physics.boxes) {
    const r = b.hw + b.hd;
    for (let gx = Math.floor((b.x - r) / CELL_B); gx <= Math.floor((b.x + r) / CELL_B); gx++) {
      for (let gz = Math.floor((b.z - r) / CELL_B); gz <= Math.floor((b.z + r) / CELL_B); gz++) {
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
          const dx = x - b.x, dz = z - b.z;
          const lx = dx * b.c - dz * b.s, lz = dx * b.s + dz * b.c;
          const qx = Math.max(Math.abs(lx) - b.hw, 0), qz = Math.max(Math.abs(lz) - b.hd, 0);
          if (qx * qx + qz * qz < r * r) return true;
        }
      }
    }
    return false;
  }

  function overlapsPlatforms(minX, maxX, bottomY, topY, minZ, maxZ) {
    for (const p of physics.platforms) {
      if (p.kind === 1) {
        if (Math.hypot(Math.max(minX, Math.min(maxX, p.x)) - p.x, Math.max(minZ, Math.min(maxZ, p.z)) - p.z) > p.r + 0.4) continue;
        if (p.y > bottomY + 0.3 && p.y < topY - 0.2) return true;
      } else {
        const rad = p.hw + p.hd;
        const cx = (minX + maxX) / 2, cz = (minZ + maxZ) / 2, cr = 0.5 * Math.hypot(maxX - minX, maxZ - minZ);
        if (Math.hypot(cx - p.x, cz - p.z) > rad + cr) continue;
        // Sample a few points of box interior against oriented platform footprint.
        let hit = false;
        for (const fx of [0.3, 0.5, 0.7]) {
          for (const fz of [0.3, 0.5, 0.7]) {
            const x = minX + (maxX - minX) * fx, z = minZ + (maxZ - minZ) * fz;
            const dx = x - p.x, dz = z - p.z;
            const lx = dx * p.c - dz * p.s, lz = dx * p.s + dz * p.c;
            if (Math.abs(lx) <= p.hw + 0.4 && Math.abs(lz) <= p.hd + 0.4) {
              const py = physics.platformTop(p, lx, lz);
              if (py > bottomY + 0.2 && py < topY - 0.2) { hit = true; break; }
            }
          }
          if (hit) break;
        }
        if (hit) return true;
      }
    }
    return false;
  }

  const pools = Object.values(WATER_GRAPH.nodes).filter(n => n && n.kind === 'pool' && n.radius > 0);
  const streams = WATER_GRAPH.edges.filter(e => e.kind === 'stream').map(e => {
    const a = WATER_GRAPH.nodes[e.from], b = WATER_GRAPH.nodes[e.to];
    const [t0, t1] = streamChannelSpan(a, b);
    const dx = b.p[0] - a.p[0], dz = b.p[2] - a.p[2];
    return {
      a, b, dx, dz, l2: dx * dx + dz * dz, t0, t1, halfW: e.width * 0.5,
      p0x: a.p[0] + dx * t0, p0z: a.p[2] + dz * t0, p1x: a.p[0] + dx * t1, p1z: a.p[2] + dz * t1,
    };
  });
  const falls = WATER_GRAPH.edges.filter(e => e.kind === 'fall').map(e => {
    const a = WATER_GRAPH.nodes[e.from], b = WATER_GRAPH.nodes[e.to];
    return { dx: b.p[0] - a.p[0], dz: b.p[2] - a.p[2], ax: a.p[0], az: a.p[2], l2: (b.p[0] - a.p[0]) ** 2 + (b.p[2] - a.p[2]) ** 2 || 1, width: e.width };
  });

  function waterMargins(kind) {
    return kind === 'wetRock'
      ? { stream: 0.4, pool: 0.32, river: 0.5 }
      : { stream: 0.5, pool: 0.42, river: 0.5 };
  }

  // Exact full-footprint clearance: rock world AABB contains every geometry vertex/edge/triangle.
  // Uses exact segment-to-AABB and point-to-AABB distances against every stream sub-segment and pool disc.
  function footprintWaterClear(minX, maxX, minZ, maxZ, kind) {
    const mg = waterMargins(kind);
    for (const s of streams) {
      if (segAabbDist2D(s.p0x, s.p0z, s.p1x, s.p1z, minX, maxX, minZ, maxZ) < s.halfW + mg.stream) return false;
    }
    for (const p of pools) {
      if (pointAabbDist2D(p.p[0], p.p[2], minX, maxX, minZ, maxZ) < p.radius + mg.pool) return false;
    }
    for (let x = minX - 0.5; x <= maxX + 0.5; x += 0.5) {
      const cz = riverCenterZ(x);
      if (pointAabbDist2D(x, cz, minX, maxX, minZ, maxZ) < riverHalfWidth(x) + mg.river) return false;
    }
    return true;
  }

  function waterPushDirection(minX, maxX, minZ, maxZ, cx, cz, kind) {
    const mg = waterMargins(kind);
    let bestGap = Infinity, dirX = 1, dirZ = 0;
    for (const s of streams) {
      const sx = s.p1x - s.p0x, sz = s.p1z - s.p0z, l2 = sx * sx + sz * sz || 1;
      const t = clamp(((cx - s.p0x) * sx + (cz - s.p0z) * sz) / l2, 0, 1);
      const qx = s.p0x + sx * t, qz = s.p0z + sz * t;
      const d = Math.hypot(cx - qx, cz - qz) || 1e-4;
      const gap = segAabbDist2D(s.p0x, s.p0z, s.p1x, s.p1z, minX, maxX, minZ, maxZ) - s.halfW;
      if (gap < bestGap) { bestGap = gap; dirX = (cx - qx) / d; dirZ = (cz - qz) / d; }
      void mg;
    }
    for (const p of pools) {
      const d = Math.hypot(cx - p.p[0], cz - p.p[2]) || 1e-4;
      const gap = pointAabbDist2D(p.p[0], p.p[2], minX, maxX, minZ, maxZ) - p.radius;
      if (gap < bestGap) { bestGap = gap; dirX = (cx - p.p[0]) / d; dirZ = (cz - p.p[2]) / d; }
    }
    const rz = riverCenterZ(cx), rd = Math.abs(cz - rz);
    if (rd - riverHalfWidth(cx) < bestGap) { dirX = 0; dirZ = cz >= rz ? 1 : -1; }
    return [dirX, dirZ];
  }

  function fallClearAt(cx, cz, footR, fallExtra) {
    for (const f of falls) {
      const t = clamp(((cx - f.ax) * f.dx + (cz - f.az) * f.dz) / f.l2, 0, 1);
      const qx = f.ax + f.dx * t, qz = f.az + f.dz * t;
      if (Math.hypot(cx - qx, cz - qz) < f.width * 0.5 + footR * 0.6 + fallExtra) return false;
    }
    return true;
  }

  function waterClear(x, z, footR, fallExtra = 4.5) {
    if (waterSurfaceAt(x, z) !== null) return false;
    for (const p of pools) if (Math.hypot(x - p.p[0], z - p.p[2]) < p.radius + Math.min(footR * 0.4 + 0.8, 5)) return false;
    for (const s of streams) {
      const t = s.l2 > 1e-9 ? ((x - s.a.p[0]) * s.dx + (z - s.a.p[2]) * s.dz) / s.l2 : 0;
      if (t < s.t0 || t > s.t1) continue;
      const qx = s.a.p[0] + s.dx * t, qz = s.a.p[2] + s.dz * t;
      if (Math.hypot(x - qx, z - qz) < s.halfW + Math.min(footR * 0.4 + 0.6, 4)) return false;
    }
    for (const f of falls) {
      const t = clamp(((x - f.ax) * f.dx + (z - f.az) * f.dz) / f.l2, 0, 1);
      const qx = f.ax + f.dx * t, qz = f.az + f.dz * t;
      if (Math.hypot(x - qx, z - qz) < f.width * 0.5 + footR * 0.6 + fallExtra) return false;
    }
    const dRiver = Math.abs(z - riverCenterZ(x)) - riverHalfWidth(x);
    if (dRiver < Math.min(footR * 0.35 + 1.2, 4)) return false;
    return true;
  }

  const outdoorClearings = [
    [-92, -152, 24], [-164, 176, 24], [FORD_CENTER.x, FORD_CENTER.z, 31],
    [-238, riverCenterZ(-238) - 33, 25], [-25.5, 9.5, 12.5],
  ];
  function nearClearing(x, z, footR) {
    for (const [cx, cz, r] of outdoorClearings) if (Math.hypot(x - cx, z - cz) < r + footR * 0.6) return true;
    return false;
  }

  // Balcony-to-lower-pavilion verified sightline rays in 3D (sample points vs expanded AABB).
  const sightRays = [[-24.14, 2.04, 10.13], [-24.44, 2.04, 10.56], [-26.46, 2.04, 10.65], [-26.73, 2.04, 10.36]].map(t => ({
    ax: -36.0, ay: 14.08, az: -25.0, dx: t[0] + 36.0, dy: t[1] - 14.08, dz: t[2] + 25.0,
  }));
  function blocksSightline(minX, maxX, minY, maxY, minZ, maxZ, pad = 1.5) {
    for (const r of sightRays) {
      for (let s = 0; s <= 36; s++) {
        const t = s / 36;
        const x = r.ax + r.dx * t, y = r.ay + r.dy * t, z = r.az + r.dz * t;
        if (x > minX - pad && x < maxX + pad && y > minY - pad && y < maxY + pad && z > minZ - pad && z < maxZ + pad) return true;
      }
    }
    return false;
  }

  const dummy = new THREE.Object3D();
  const tmpBox = new THREE.Box3();
  const poolsByKey = new Map();
  const recordsByKind = new Map([['cliff', []], ['buttress', []], ['ledge', []], ['slab', []], ['talus', []], ['wetRock', []], ['plantPocket', []]]);

  function tryRock(kind, x, z, dims, ry, tiltX = 0, tiltZ = 0, opts = {}) {
    if (extraClear && !extraClear(x, z)) return null;
    const gi = Math.floor(random() * protos[kind].length);
    const g = protos[kind][gi];
    if (!g.boundingBox) g.computeBoundingBox();
    const ledgeJitter = 0.35 + random() * 0.5;
    const shade = 0.82 + random() * 0.3;
    const warm = (random() - 0.5) * 0.05;
    let xCur = x, zCur = z, wCur = dims[0], dCur = dims[2];

    for (let attempt = 0; attempt < 5; attempt++) {
      dummy.rotation.set(tiltX, ry, tiltZ, 'YXZ');
      dummy.position.set(xCur, 0, zCur);
      dummy.scale.set(wCur, dims[1], dCur);
      dummy.updateMatrix();
      tmpBox.copy(g.boundingBox).applyMatrix4(dummy.matrix);

      let minX = tmpBox.min.x, maxX = tmpBox.max.x, minZ = tmpBox.min.z, maxZ = tmpBox.max.z;
      let targetBottom;

      if (kind === 'ledge') {
        const ts0 = [];
        for (const fx of [0.25, 0.5, 0.75]) for (const fz of [0.25, 0.5, 0.75]) ts0.push(physics.heightAt(minX + (maxX - minX) * fx, minZ + (maxZ - minZ) * fz));
        const maxInt = Math.max(...ts0), minInt = Math.min(...ts0);
        const targetTop = maxInt - ledgeJitter;
        const targetBottom = targetTop - (tmpBox.max.y - tmpBox.min.y);
        if (!(maxInt >= targetTop - 1.0 && maxInt > targetBottom + 0.6 && minInt < targetBottom - 0.3)) return null;
        dummy.position.y = targetTop - tmpBox.max.y;
        dummy.updateMatrix();
      } else {
        const embed = opts.embed ?? Math.min(4.5, 0.35 + dims[1] * 0.08);
        const above = opts.minAbove ?? Math.min(10, 0.9 + dims[1] * 0.12);
        for (let iter = 0; iter < 3; iter++) {
          minX = tmpBox.min.x; maxX = tmpBox.max.x; minZ = tmpBox.min.z; maxZ = tmpBox.max.z;
          let minDense = Infinity;
          for (let ix = 0; ix <= 4; ix++) for (let iz = 0; iz <= 4; iz++) {
            minDense = Math.min(minDense, physics.heightAt(minX + (maxX - minX) * (ix / 4), minZ + (maxZ - minZ) * (iz / 4)));
          }
          const centerT0 = physics.heightAt((minX + maxX) / 2, (minZ + maxZ) / 2);
          targetBottom = Math.min(minDense, centerT0) - embed;
          const wantH = Math.max(dims[1] * 0.8, (centerT0 - targetBottom) + above);
          const curH = tmpBox.max.y - tmpBox.min.y;
          dummy.scale.y *= wantH / Math.max(0.1, curH);
          dummy.updateMatrix();
          tmpBox.copy(g.boundingBox).applyMatrix4(dummy.matrix);
          dummy.position.y = targetBottom - tmpBox.min.y;
          dummy.updateMatrix();
          tmpBox.copy(g.boundingBox).applyMatrix4(dummy.matrix);
        }
      }

      tmpBox.copy(g.boundingBox).applyMatrix4(dummy.matrix);
      minX = tmpBox.min.x; maxX = tmpBox.max.x; minZ = tmpBox.min.z; maxZ = tmpBox.max.z;
      const tsInt = [];
      for (const fx of [0.25, 0.5, 0.75]) for (const fz of [0.25, 0.5, 0.75]) tsInt.push(physics.heightAt(minX + (maxX - minX) * fx, minZ + (maxZ - minZ) * fz));
      const bottomY = tmpBox.min.y, topY = tmpBox.max.y;
      const cx = (minX + maxX) / 2, cz = (minZ + maxZ) / 2;
      const footR = 0.5 * Math.min(maxX - minX, maxZ - minZ);
      const centerT = physics.heightAt(cx, cz);
      if (kind !== 'ledge' && (bottomY > centerT + 0.6 || bottomY > Math.min(...tsInt) + 1.0 || topY < centerT + 0.6)) return null;
      if (kind !== 'ledge' && (topY - bottomY) > (opts.maxH || 95)) return null;
      if (topY > (opts.maxAbsY || 420)) return null;

      const waterOk = footprintWaterClear(minX, maxX, minZ, maxZ, kind);
      const fallOk = fallClearAt(cx, cz, footR, kind === 'ledge' ? 3.5 : 4.5);
      if (!waterOk || !fallOk) {
        if (!waterOk) {
          const push = waterPushDirection(minX, maxX, minZ, maxZ, cx, cz, kind);
          const shift = 1.4 + attempt * 0.55;
          xCur += push[0] * shift; zCur += push[1] * shift;
        }
        wCur *= 0.85; dCur *= 0.85;
        continue;
      }

      const clearMargin = kind === 'ledge' ? footR * 0.6 + 2.0 : footR * 0.85 + 2.2;
      if (extraClear) {
        if (!extraClear(cx, cz) || !extraClear(minX, minZ) || !extraClear(maxX, minZ) || !extraClear(minX, maxZ) || !extraClear(maxX, maxZ)) return null;
      }
      if (clearOfBuildings && !clearOfBuildings(cx, cz, clearMargin)) return null;
      if (!clearOfBuildings && spurSDF(cx, cz) < footR + 8) return null;
      if (distanceToPath(cx, cz) < footR + 5.5) return null;
      if (nearClearing(cx, cz, footR)) return null;
      if (blocksSightline(minX, maxX, bottomY, topY, minZ, maxZ, 1.6)) return null;
      if (hitsBoxes(cx, cz, bottomY + 0.5, topY - 0.5, footR * 0.62)) return null;
      if (overlapsPlatforms(minX, maxX, bottomY, topY, minZ, maxZ)) return null;

      const gx = Math.floor(cx / 16), gz = Math.floor(cz / 16), bucket = `${gx},${gz}`;
      if (kind !== 'talus' && kind !== 'wetRock') {
        for (let ox = -1; ox <= 1; ox++) for (let oz = -1; oz <= 1; oz++) {
          const near = poolsByKey.get(`${gx + ox},${gz + oz}`);
          if (near && near.some(([px, pz, pr]) => Math.hypot(cx - px, cz - pz) < (pr + footR) * 0.24)) return null;
        }
      }

      if (![bottomY, topY, cx, cz, footR, dummy.position.x, dummy.position.y, dummy.position.z, dummy.scale.x, dummy.scale.y, dummy.scale.z, dummy.rotation.x, dummy.rotation.y, dummy.rotation.z].every(Number.isFinite)) return null;
      const rec = {
        px: dummy.position.x, py: dummy.position.y, pz: dummy.position.z,
        sx: dummy.scale.x, sy: dummy.scale.y, sz: dummy.scale.z,
        rx: dummy.rotation.x, ry: dummy.rotation.y, rz: dummy.rotation.z,
        cx, cz, footR, topY, bottomY, gi, shade, warm,
      };
      recordsByKind.get(kind).push(rec);
      if (kind !== 'talus' && kind !== 'wetRock') {
        if (!poolsByKey.has(bucket)) poolsByKey.set(bucket, []);
        poolsByKey.get(bucket).push([cx, cz, footR]);
      }
      return rec;
    }
    return null;
  }

  const protos = {
    cliff: Array.from({ length: 5 }, (_, i) => makeJointedRockPrototype(1000 + i * 37, 'cliff')),
    buttress: Array.from({ length: 4 }, (_, i) => makeJointedRockPrototype(2000 + i * 41, 'buttress')),
    ledge: Array.from({ length: 3 }, (_, i) => makeJointedRockPrototype(3000 + i * 43, 'ledge')),
    slab: Array.from({ length: 4 }, (_, i) => makeJointedRockPrototype(4000 + i * 47, 'slab')),
    talus: Array.from({ length: 4 }, (_, i) => makeJointedRockPrototype(5000 + i * 53, 'talus')),
    wetRock: Array.from({ length: 3 }, (_, i) => makeJointedRockPrototype(6000 + i * 59, 'wetRock')),
    plantPocket: [makePlantPocketGeometry(7100), makePlantPocketGeometry(7200)],
  };

  function slopeAt(x, z) {
    return Math.hypot(physics.heightAt(x + 1.5, z) - physics.heightAt(x - 1.5, z), physics.heightAt(x, z + 1.5) - physics.heightAt(x, z - 1.5)) / 3.0;
  }
  function uphillDir(x, z) {
    const gx = physics.heightAt(x + 2, z) - physics.heightAt(x - 2, z);
    const gz = physics.heightAt(x, z + 2) - physics.heightAt(x, z - 2);
    const l = Math.hypot(gx, gz) || 1;
    return [gx / l, gz / l];
  }

  // 1. Northern headwall cliff systems at three elevation tiers + buttresses.
  const wallBands = [
    { zMin: -124, zMax: -106, xMin: -240, xMax: 245, step: 9.5, kindBias: 0.62, hRange: [32, 68], wRange: [20, 38] },
    { zMin: -81, zMax: -70, xMin: -200, xMax: 185, step: 8.0, kindBias: 0.45, hRange: [26, 54], wRange: [16, 30] },
    { zMin: -196, zMax: -134, xMin: -270, xMax: 280, step: 14, kindBias: 0.6, hRange: [30, 62], wRange: [20, 36] },
  ];
  const cliffAnchors = [];
  for (const band of wallBands) {
    for (let bx = band.xMin; bx <= band.xMax; bx += band.step) {
      for (let row = 0; row < 2; row++) {
        const x = bx + (random() - 0.5) * band.step * 0.6;
        const z = band.zMin + (band.zMax - band.zMin) * (row * 0.5 + 0.2) + (random() - 0.5) * 5;
        const sl = slopeAt(x, z);
        if (sl < 0.85) continue;
        const isCliff = random() < band.kindBias;
        const w = lerp(band.wRange[0], band.wRange[1], random()) * (isCliff ? 1 : 0.62);
        const d = w * (0.55 + random() * 0.35);
        const h = lerp(band.hRange[0], band.hRange[1], random()) * (isCliff ? 1 : 0.78);
        const ry = Math.atan2(uphillDir(x, z)[0], uphillDir(x, z)[1]) + (random() - 0.5) * 0.4;
        const rec = tryRock(isCliff ? 'cliff' : 'buttress', x, z, [w, h, d], ry, 0, 0, {
          minAbove: isCliff ? 5 + random() * 9 : 4 + random() * 6,
          maxSpanAboveCenter: isCliff ? 46 : 34,
          maxH: isCliff ? 95 : 72,
        });
        if (rec) cliffAnchors.push({ ...rec, kind: isCliff ? 'cliff' : 'buttress' });
      }
    }
  }

  // 2. Canyon-wall buttresses and cliff masses along the deep Bruinen gorge banks.
  for (let x = -335; x <= 305; x += 10.5) {
    if (Math.abs(x) < 24 || Math.abs(x - FORD_CENTER.x) < 36) continue;
    const rz = riverCenterZ(x), hw = riverHalfWidth(x);
    for (const side of [-1, 1]) {
      const z = rz + side * (hw + 16 + random() * 20);
      if (slopeAt(x, z) < 1.05) continue;
      const isB = random() < 0.65;
      const w = isB ? 10 + random() * 9 : 22 + random() * 14;
      const h = isB ? 18 + random() * 22 : 26 + random() * 26;
      const rec = tryRock(isB ? 'buttress' : 'cliff', x + (random() - 0.5) * 5, z, [w, h, w * 0.85], random() * Math.PI * 2, 0, 0, {
        minAbove: 4 + random() * 6, maxSpanAboveCenter: 30, maxH: 62,
      });
      if (rec) cliffAnchors.push({ ...rec, kind: isB ? 'buttress' : 'cliff' });
    }
  }

  // Additional rock buttress/cliff belts on spur flanks, east ravine walls and outer valley escarpments.
  for (let x = -460; x <= 460; x += 9.0) {
    for (let z = -360; z <= 360; z += 11.0) {
      const xx = x + (random() - 0.5) * 6, zz = z + (random() - 0.5) * 7;
      const sl = slopeAt(xx, zz);
      if (sl < 1.35 || random() > 0.24) continue;
      const isB = random() < 0.72;
      const w = isB ? 8 + random() * 7 : 18 + random() * 14;
      const h = isB ? 16 + random() * 20 : 26 + random() * 28;
      const rec = tryRock(isB ? 'buttress' : 'cliff', xx, zz, [w, h, w * (0.7 + random() * 0.4)], random() * Math.PI * 2, 0, 0, {
        minAbove: 3 + random() * 5, maxH: isB ? 75 : 105,
      });
      if (rec) cliffAnchors.push({ ...rec, kind: isB ? 'buttress' : 'cliff' });
    }
  }
  // Targeted flank ribs on the stepped northern wall and canyon faces with narrower footprints that fit between falls.
  for (let x = -260; x <= 260; x += 5.5) {
    for (const zBase of [-118, -113, -75.5, -72]) {
      if (random() > 0.62) continue;
      const xj = x + (random() - 0.5) * 3, zj = zBase + (random() - 0.5) * 3;
      if (slopeAt(xj, zj) < 1.0) continue;
      const w = 7.5 + random() * 5.5;
      const rec = tryRock('buttress', xj, zj, [w, 22 + random() * 24, w * 0.9], random() * Math.PI * 2, 0, 0, {
        minAbove: 3 + random() * 5, maxH: 82,
      });
      if (rec) cliffAnchors.push({ ...rec, kind: 'buttress' });
      if (random() < 0.35) {
        const cw = 15 + random() * 12;
        const cRec = tryRock('cliff', xj + 3, zj - 2, [cw, 34 + random() * 28, cw * 0.72], random() * Math.PI * 2, 0, 0, { minAbove: 5 + random() * 6, maxH: 108 });
        if (cRec) cliffAnchors.push({ ...cRec, kind: 'cliff' });
      }
    }
  }

  // Keep comfortable count margins after exact full-footprint water filtering.
  for (let tries = 0; tries < 6000 && (recordsByKind.get('cliff').length < 125 || recordsByKind.get('buttress').length < 210); tries++) {
    const x = -270 + random() * 540, z = -230 + random() * 190;
    if (slopeAt(x, z) < 1.0) continue;
    const isC = recordsByKind.get('cliff').length < 125 && (recordsByKind.get('buttress').length >= 210 || random() < 0.5);
    const w = isC ? 18 + random() * 16 : 8 + random() * 7;
    const rec = tryRock(isC ? 'cliff' : 'buttress', x, z, [w, (isC ? 32 : 20) + random() * 20, w * (0.7 + random() * 0.35)], random() * Math.PI * 2, 0, 0, {
      minAbove: 4 + random() * 5, maxH: isC ? 105 : 80,
    });
    if (rec) cliffAnchors.push({ ...rec, kind: isC ? 'cliff' : 'buttress' });
  }

  // 3. Intermediate strata ledges on steep faces (anchored back edge, overhanging front).
  const ledgeBands = [
    { xMin: -240, xMax: 250, zMin: -83, zMax: -66, step: 4.4 },
    { xMin: -245, xMax: 245, zMin: -125, zMax: -104, step: 5.0 },
    { xMin: -220, xMax: 200, zMin: -58, zMax: -50, step: 5.5 },
  ];
  for (const lb of ledgeBands) {
    for (let x = lb.xMin; x <= lb.xMax; x += lb.step) {
      for (let z = lb.zMin; z <= lb.zMax; z += 4.2) {
        if (random() > 0.62) continue;
        const xx = x + (random() - 0.5) * 3, zz = z + (random() - 0.5) * 2.5;
        if (slopeAt(xx, zz) < 1.4) continue;
        const w = 7 + random() * 10, d = 5 + random() * 6, th = 1.3 + random() * 1.5;
        tryRock('ledge', xx, zz, [w, th, d], random() * Math.PI * 2, (random() - 0.5) * 0.04, (random() - 0.5) * 0.04, {});
      }
    }
  }
  // Canyon-wall ledges too.
  for (let x = -380; x <= 340; x += 6.5) {
    for (const side of [-1, 1]) {
      if (random() > 0.55) continue;
      const rz = riverCenterZ(x), hw = riverHalfWidth(x);
      const z = rz + side * (hw + 10 + random() * 22);
      if (slopeAt(x, z) < 1.6) continue;
      tryRock('ledge', x, z, [7 + random() * 9, 1.3 + random() * 1.5, 5 + random() * 5], random() * Math.PI * 2, 0, 0, {});
    }
  }
  // Extra ledges around accepted buttresses/cliffs on their downhill apron.
  for (const a of cliffAnchors) {
    if (random() > 0.85) continue;
    const [ux, uz] = uphillDir(a.cx, a.cz);
    const lx = a.cx - ux * (a.sx * 0.38 + 3 + random() * 4), lz = a.cz - uz * (a.sx * 0.38 + 3 + random() * 4);
    if (slopeAt(lx, lz) < 1.1) continue;
    tryRock('ledge', lx, lz, [6 + random() * 9, 1.5 + random() * 1.8, 4 + random() * 4], random() * Math.PI * 2, 0, 0, {});
  }
  for (let tries = 0; tries < 8000 && recordsByKind.get('ledge').length < 285; tries++) {
    const x = -330 + random() * 660, z = -160 + random() * 165;
    if (slopeAt(x, z) < 1.45) continue;
    tryRock('ledge', x, z, [7 + random() * 9, 1.2 + random() * 1.4, 5 + random() * 5], random() * Math.PI * 2, 0, 0, {});
  }

  // 4. Fractured slabs and talus around cliff bases, aprons and gorge banks.
  let slabTries = 0;
  for (const a of cliffAnchors) {
    const nSlabs = 2 + Math.floor(random() * 3);
    for (let s = 0; s < nSlabs && slabTries < 6000; s++) {
      slabTries++;
      const ang = random() * Math.PI * 2, dist = a.sx * 0.45 + 2 + random() * 14;
      const x = a.cx + Math.cos(ang) * dist, z = a.cz + Math.sin(ang) * dist;
      const w = 3.2 + random() * 5.5;
      tryRock('slab', x, z, [w, w * (0.4 + random() * 0.3), w * (0.7 + random() * 0.45)], random() * Math.PI * 2, (random() - 0.5) * 0.3, (random() - 0.5) * 0.3, { minAbove: 0.9 });
    }
    const nTalus = 10 + Math.floor(random() * 10);
    for (let t = 0; t < nTalus && recordsByKind.get('talus').length < 2900; t++) {
      const ang = random() * Math.PI * 2, dist = a.sx * 0.45 + 1 + Math.pow(random(), 1.4) * 22;
      const x = a.cx + Math.cos(ang) * dist, z = a.cz + Math.sin(ang) * dist;
      const w = 1.1 + Math.pow(random(), 1.3) * 2.3;
      tryRock('talus', x, z, [w, w * (0.5 + random() * 0.35), w * (0.8 + random() * 0.35)], random() * Math.PI * 2, (random() - 0.5) * 0.4, (random() - 0.5) * 0.4, { minAbove: 0.7, embed: 0.35 });
    }
  }
  // Additional talus along gorge lower banks and outer valley slopes.
  for (let i = 0; i < 9000 && recordsByKind.get('talus').length < 2500; i++) {
    const x = (random() - 0.5) * 760;
    const rz = riverCenterZ(x), side = random() < 0.5 ? -1 : 1;
    const z = rz + side * (riverHalfWidth(x) + 3.2 + random() * 26);
    const w = 0.9 + random() * 2.4;
    tryRock('talus', x, z, [w, w * 0.62, w * 0.85], random() * Math.PI * 2, (random() - 0.5) * 0.3, (random() - 0.5) * 0.3, { minAbove: 0.65, embed: 0.3 });
  }

  // 5. Wet rock boulders along stream banks, splash pool outer rims and fall splash aprons.
  for (const e of WATER_GRAPH.edges) {
    if (e.kind !== 'stream') continue;
    const a = WATER_GRAPH.nodes[e.from], b = WATER_GRAPH.nodes[e.to];
    const dx = b.p[0] - a.p[0], dz = b.p[2] - a.p[2], len = Math.hypot(dx, dz) || 1;
    const lx = -dz / len, lz = dx / len;
    const [t0, t1] = streamChannelSpan(a, b);
    const steps = Math.max(6, Math.ceil(len * (t1 - t0) / 1.3));
    for (let s = 0; s <= steps; s++) {
      const tt = lerp(t0, t1, s / steps);
      for (const side of [-1, 1]) {
        const off = e.width * 0.5 + 1.3 + random() * 3.0;
        const x = a.p[0] + dx * tt + lx * off * side, z = a.p[2] + dz * tt + lz * off * side;
        const w = 1.1 + random() * 2.4;
        tryRock('wetRock', x, z, [w, w * (0.5 + random() * 0.3), w * 0.9], random() * Math.PI * 2, (random() - 0.5) * 0.25, (random() - 0.5) * 0.25, { minAbove: 0.7, embed: 0.35 });
      }
    }
  }
  for (const p of pools) {
    const nRing = 34;
    for (let k = 0; k < nRing; k++) {
      const a = (k / nRing) * Math.PI * 2 + random() * 0.12;
      const r = p.radius + 1.2 + random() * 2.6;
      const x = p.p[0] + Math.cos(a) * r, z = p.p[2] + Math.sin(a) * r;
      const w = 1.2 + random() * 2.2;
      tryRock('wetRock', x, z, [w, w * 0.62, w * 0.9], random() * 6, 0, 0, { minAbove: 0.7, embed: 0.35 });
    }
  }

  // 6. Plant pockets on top of placed ledges and rock shoulders (cushion base embedded into ledge top).
  const ledgeRecs = recordsByKind.get('ledge');
  for (const lr of ledgeRecs) {
    const nP = 1 + Math.floor(random() * 2.4);
    for (let p = 0; p < nP; p++) {
      const ox = (random() - 0.5) * lr.sx * 0.08, oz = (random() - 0.5) * lr.sz * 0.08;
      const w = 1.3 + random() * 2.2, h = 0.6 + random() * 1.1;
      const x = lr.cx + ox, z = lr.cz + oz;
      if (extraClear && !extraClear(x, z)) continue;
      recordsByKind.get('plantPocket').push({ pocket: true, px: x, py: lr.topY - 0.2, pz: z, sx: w, sy: h, sz: w * (0.8 + random() * 0.3), rx: 0, ry: random() * 6.28, rz: 0, gi: Math.floor(random() * protos.plantPocket.length), shade: 0.8 + random() * 0.35 });
    }
  }
  // Ground-hugging moss pockets on rock shelves and shaded slope pockets near paths/cliffs.
  for (let i = 0; i < 900; i++) {
    const a = cliffAnchors[i % Math.max(1, cliffAnchors.length)];
    if (!a) break;
    const ang = random() * 6.28, dist = a.sx * 0.5 + random() * 8;
    const x = a.cx + Math.cos(ang) * dist, z = a.cz + Math.sin(ang) * dist;
    if (!waterClear(x, z, 1, 2) || distanceToPath(x, z) < 4) continue;
    if (extraClear && !extraClear(x, z)) continue;
    if (clearOfBuildings && !clearOfBuildings(x, z, 2.5)) continue;
    const y = physics.heightAt(x, z);
    const w = 1.0 + random() * 1.8, h = 0.5 + random() * 0.8;
    recordsByKind.get('plantPocket').push({ pocket: true, ground: true, px: x, py: y - 0.2, pz: z, sx: w, sy: h, sz: w, rx: 0, ry: random() * 6.28, rz: 0, gi: Math.floor(random() * protos.plantPocket.length), shade: 0.8 + random() * 0.35 });
  }

  // Build spatially grouped InstancedMesh cells (cell size 220m) per geometry variant.
  const matsByKind = {
    cliff: dryCliffMat, buttress: buttressMat, ledge: ledgeMat, slab: slabMat, talus: talusMat, wetRock: wetMat, plantPocket: pocketMat,
  };
  const stats = {
    cliffCount: 0, buttressCount: 0, ledgeCount: 0, slabCount: 0, talusCount: 0, wetRockCount: 0, plantPocketCount: 0,
    instanceTotal: 0, instancedMeshCount: 0, triplanar: true,
  };
  const CELL_G = 220;
  const color = new THREE.Color();
  for (const [kind, recs] of recordsByKind) {
    stats[`${kind}Count`] = recs.length;
    const byVariant = new Map();
    recs.forEach((r) => {
      const k = `${r.gi}|${Math.floor(r.px / CELL_G)},${Math.floor(r.pz / CELL_G)}`;
      if (!byVariant.has(k)) byVariant.set(k, []);
      byVariant.get(k).push(r);
    });
    for (const items of byVariant.values()) {
      const mesh = new THREE.InstancedMesh(protos[kind][items[0].gi], matsByKind[kind], items.length);
      mesh.name = `Geology ${kind} instances (${items.length})`;
      mesh.userData.geologyKind = kind;
      mesh.castShadow = kind === 'cliff' || kind === 'buttress' || kind === 'ledge';
      mesh.receiveShadow = true;
      items.forEach((r, i) => {
        dummy.position.set(r.px, r.py, r.pz);
        dummy.rotation.set(r.rx || 0, r.ry || 0, r.rz || 0, 'YXZ');
        dummy.scale.set(r.sx, r.sy, r.sz);
        dummy.updateMatrix();
        mesh.setMatrixAt(i, dummy.matrix);
        if (!r.pocket) {
          color.setRGB(clamp(r.shade + r.warm, 0, 1), clamp(r.shade, 0, 1), clamp(r.shade - r.warm * 0.6, 0, 1));
          mesh.setColorAt(i, color);
        } else {
          color.setRGB(0.85 + (r.shade - 0.8) * 0.5, 0.95, 0.75 + (r.shade - 0.8) * 0.4);
          mesh.setColorAt(i, color);
        }
      });
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      mesh.computeBoundingSphere();
      group.add(mesh);
      stats.instancedMeshCount++;
      stats.instanceTotal += items.length;
    }
  }
  // Fitted rock OBB colliders added through PhysicsWorld.addRockBox into its dedicated spatial-hashed
  // rockBoxes array (existing physics.boxes / cylinders arrays and their behaviour untouched).
  const geoBoxes = [], colliderUids = new Set();
  const collidersByKind = { cliff: 0, buttress: 0, ledge: 0, slab: 0, talus: 0, wetRock: 0 };
  const boxesBeforeCount = physics.boxes.length;

  function colliderCommonOk(wx, wz, y0, y1, boxRotY, w, d, maxAbove) {
    if (!(y1 - y0 >= 0.55)) return false;
    const c = Math.cos(boxRotY), s = Math.sin(boxRotY);
    const pts = [[0, 0]];
    for (const [lx, lz] of [[-w / 2, -d / 2], [w / 2, -d / 2], [-w / 2, d / 2], [w / 2, d / 2]]) pts.push([lx * c + lz * s, -lx * s + lz * c]);
    let minGT = Infinity, maxGT = -Infinity;
    for (const [ox, oz] of pts) {
      if (distanceToPath(wx + ox, wz + oz) < 2.3) return false;
      if (waterSurfaceAt(wx + ox, wz + oz) !== null) return false;
      const gh = physics.heightAt(wx + ox, wz + oz);
      minGT = Math.min(minGT, gh); maxGT = Math.max(maxGT, gh);
    }
    if (maxAbove > 3.0) { if (y1 <= minGT + 0.3) return false; } else if (y1 <= minGT + 0.35 || y0 >= maxGT + maxAbove) return false;
    if (extraClear && !extraClear(wx, wz)) return false;
    if (clearOfBuildings && !clearOfBuildings(wx, wz, 0.4)) return false;
    if (hitsBoxes(wx, wz, y0 + 0.2, y1 - 0.2, Math.min(w, d) * 0.45)) return false;
    if (overlapsPlatforms(wx - w * 0.5, wx + w * 0.5, y0, y1, wz - d * 0.5, wz + d * 0.5)) return false;
    return true;
  }

  const candidates = [];
  for (const kind of ['cliff', 'buttress']) {
    const recs = recordsByKind.get(kind);
    recs.forEach((r, ri) => {
      const cores = protos[kind][r.gi]?.userData?.coreBoxes || [];
      if (!cores.length) return;
      const uid = `${kind}:${ri}`;
      const isTilted = Math.abs(r.rx || 0) > 1e-5 || Math.abs(r.rz || 0) > 1e-5;
      dummy.position.set(r.px, r.py, r.pz);
      dummy.rotation.set(r.rx || 0, r.ry || 0, r.rz || 0, 'YXZ');
      dummy.scale.set(r.sx, r.sy, r.sz);
      dummy.updateMatrix();
      const instMat = dummy.matrix.clone();
      const instReach = Math.hypot(r.cx, r.cz + 15);

      cores.forEach((core) => {
        let wx, wz, y0, y1, w, d, boxRotY;
        if (!isTilted) {
          if (instReach > PLAYABLE_RADIUS + 20) return;
          const worldC = new THREE.Vector3(core.x, 0, core.z).applyMatrix4(instMat);
          wx = worldC.x; wz = worldC.z;
          const yBase = instMat.elements[13], yScale = instMat.elements[5];
          y0 = yBase + core.y0n * yScale; y1 = yBase + core.y1n * yScale;
          w = 2 * core.hx * r.sx; d = 2 * core.hz * r.sz;
          boxRotY = r.ry;
        } else {
          if (instReach > PLAYABLE_RADIUS) return;
          const mCore = instMat.clone().multiply(new THREE.Matrix4().makeTranslation(core.x, core.y, core.z));
          let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity, yMin = Infinity, yMax = -Infinity;
          for (const cx of [-core.hx, core.hx]) for (const cy of [-core.hy, core.hy]) for (const cz of [-core.hz, core.hz]) {
            const v = new THREE.Vector3(cx, cy, cz).applyMatrix4(mCore);
            minX = Math.min(minX, v.x); maxX = Math.max(maxX, v.x); minZ = Math.min(minZ, v.z); maxZ = Math.max(maxZ, v.z);
            yMin = Math.min(yMin, v.y); yMax = Math.max(yMax, v.y);
          }
          wx = (minX + maxX) * 0.5; wz = (minZ + maxZ) * 0.5; w = maxX - minX; d = maxZ - minZ;
          y0 = yMin; y1 = yMax; boxRotY = 0;
        }
        candidates.push({ x: wx, z: wz, hw: w * 0.5, hd: d * 0.5, y0, y1, rotY: boxRotY, rockKind: kind, rockUid: uid });
      });
    });
  }

  // Direct per-chunk core OBB colliders (no giant merging boxes): each fits its own convex chunk.
  for (const c of candidates) {
    const w = c.hw * 2, d = c.hd * 2;
    const gT = physics.heightAt(c.x, c.z);
    if (c.rockKind === 'ledge' && c.y0 > gT + 2.2) continue;
    if (!colliderCommonOk(c.x, c.z, c.y0, c.y1, c.rotY, w, d, 18.0)) continue;
    const added = physics.addRockBox(c.x, c.y0, c.z, w, c.y1 - c.y0, d, c.rotY);
    added.rockKind = c.rockKind; added.rockUid = c.rockUid;
    geoBoxes.push(added); colliderUids.add(c.rockUid); collidersByKind[c.rockKind]++;
  }
  stats.addedBoxColliders = geoBoxes.length;
  stats.addedCylinderColliders = 0;
  stats.addedColliderTotal = geoBoxes.length;
  stats.rockBoxArrayLength = typeof physics.rockBoxes !== 'undefined' ? physics.rockBoxes.length : 0;
  stats.archBoxCountAfter = physics.boxes.length;
  stats.archBoxesAdded = stats.archBoxCountAfter - boxesBeforeCount;
  stats.colliderInstances = colliderUids.size;
  stats.collidersByKind = collidersByKind;
  group.userData.geologyColliders = { boxes: geoBoxes, cylinders: [] };

  group.userData.stats = stats;
  scene.add(group);
  return { group, stats };
}
