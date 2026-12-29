import * as THREE from 'three';
import { terrainHeight, pathHeightAt, riverCenterZ, riverHalfWidth, riverWaterY, waterSurfaceAt, PLAYABLE_RADIUS, TERRAIN_RADIUS, FORD_CENTER, FORD_Y, noise2, fbm } from './physics.js';
import { WATER_GRAPH } from './watercourses.js';
import { MINAS_TIRITH_RECT, inMinasTirithRect } from './minas-tirith-geo.js';
import { buildWaterNetwork } from './water.js';
import { boxGeo } from './textures.js';
import { buildGeology, applyRockTriplanar } from './geology.js';
import { populateForest as populateForestDetail } from './forest.js';
import { MORDOR_RECT, mordorDomainAt, trailClearanceAt } from './mordor-geo.js';

// Values chosen on supported rock benches for the deep-gorge terrain (elevations in metres).
export const LANDMARKS = {
  pineApproach: [-164, 176],
  westFord: [FORD_CENTER.x, FORD_CENTER.z],
  northFalls: [-92, -152],
  lowerValley: [-238, riverCenterZ(-238) - 33],
};

const clamp = THREE.MathUtils.clamp;
const smooth = THREE.MathUtils.smoothstep;
const lerp = THREE.MathUtils.lerp;

function seededRandom(seed) {
  return () => {
    seed |= 0;
    seed = seed + 0x6D2B79F5 | 0;
    let t = Math.imul(seed ^ seed >>> 15, 1 | seed);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}

function terrainAxes() {
  const values = [];
  // Finer outer spacing (2.5-6m) around the western ford (~-360m) and incised gorge reaches so beds resolve cleanly.
  for (let v = -TERRAIN_RADIUS; v < -180;) {
    values.push(v);
    const a = Math.abs(v);
    v += a > 1100 ? 80 : a > 650 ? 40 : a > 430 ? 12 : a > 210 ? 4 : 6;
  }
  for (let v = -180; v <= 180; v += 1.25) values.push(v);
  for (let v = 182; v < TERRAIN_RADIUS;) {
    values.push(v);
    const a = Math.abs(v);
    v += a > 1100 ? 80 : a > 650 ? 40 : a > 430 ? 12 : a > 210 ? 4 : 6;
  }
  values.push(TERRAIN_RADIUS);
  return values;
}

function terrainGridSampler(axes, heights) {
  const n = axes.length;
  function locate(value) {
    let low = 0, high = n - 1;
    while (high - low > 1) {
      const mid = (low + high) >> 1;
      if (axes[mid] <= value) low = mid; else high = mid;
    }
    return low;
  }
  return (x, z) => {
    if (x < axes[0] || x > axes[n-1] || z < axes[0] || z > axes[n-1]) return terrainHeight(x,z);
    const ix = locate(x), iz = locate(z);
    const u = (x - axes[ix]) / (axes[ix+1] - axes[ix]);
    const v = (z - axes[iz]) / (axes[iz+1] - axes[iz]);
    const a = iz * n + ix, b = a + 1, c = a + n, d = c + 1;
    if (u + v <= 1) return heights[a] + (heights[b] - heights[a]) * u + (heights[c] - heights[a]) * v;
    return heights[d] + (heights[c] - heights[d]) * (1-u) + (heights[b] - heights[d]) * (1-v);
  };
}

function buildTerrainSkirt(scene, M, physics, axes) {
  const positions = [], uv = [], indices = [];
  const edge = [];
  for (const x of axes) edge.push([x,-TERRAIN_RADIUS]);
  for (const z of axes.slice(1)) edge.push([TERRAIN_RADIUS,z]);
  for (let i = axes.length - 2; i >= 0; i--) edge.push([axes[i],TERRAIN_RADIUS]);
  for (let i = axes.length - 2; i >= 0; i--) edge.push([-TERRAIN_RADIUS,axes[i]]);
  edge.push(edge[0]);
  for (let i = 0; i < edge.length - 1; i++) {
    const [x0,z0] = edge[i], [x1,z1] = edge[i+1];
    const y0 = physics.heightAt(x0,z0), y1 = physics.heightAt(x1,z1), k = positions.length / 3;
    positions.push(x0,y0,z0, x1,y1,z1, x0,-140,z0, x1,-140,z1);
    uv.push(i*0.1,0, i*0.1,1, i*0.1,4, i*0.1,5);
    indices.push(k,k+1,k+2, k+1,k+3,k+2, k+2,k+1,k, k+2,k+3,k+1);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));
  g.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));
  g.setIndex(indices); g.computeVertexNormals();
  const material = applyRockTriplanar(new THREE.MeshStandardMaterial({map:M.rock.map,color:0x819693,roughness:1,side:THREE.DoubleSide}), { scale: 0.07 });
  const mesh = new THREE.Mesh(g,material); mesh.name = 'Closed outer terrain boundary'; scene.add(mesh);
}

function buildTerrain(scene, M, physics) {
  const axes = terrainAxes(), n = axes.length;
  const ix0 = axes.indexOf(MORDOR_RECT.x0), ix1 = axes.indexOf(MORDOR_RECT.x1);
  const iz0 = axes.indexOf(MORDOR_RECT.z0), iz1 = axes.indexOf(MORDOR_RECT.z1);
  const itx0 = axes.indexOf(MINAS_TIRITH_RECT.x0), itx1 = axes.indexOf(MINAS_TIRITH_RECT.x1);
  const itz0 = axes.indexOf(MINAS_TIRITH_RECT.z0), itz1 = axes.indexOf(MINAS_TIRITH_RECT.z1);
  if (ix0 < 0 || ix1 < 0 || iz0 < 0 || iz1 < 0 || ix0 >= ix1 || iz0 >= iz1) {
    throw new Error('MORDOR_RECT bounds missing from legacy terrain axes');
  }
  if (itx0 < 0 || itx1 < 0 || itz0 < 0 || itz1 < 0 || itx0 >= itx1 || itz0 >= itz1) {
    throw new Error('MINAS_TIRITH_RECT bounds missing from legacy terrain axes');
  }
  const positions = new Float32Array(n * n * 3), colors = new Float32Array(n * n * 3), uv = new Float32Array(n * n * 2);
  const heights = new Float32Array(n * n);
  const indices = [];
  const grass = new THREE.Color(0x81965d), meadow = new THREE.Color(0xb3a675);
  const rock = new THREE.Color(0x89938c), slate = new THREE.Color(0x849eaa), snow = new THREE.Color(0xdce6e1);
  const color = new THREE.Color();
  for (let iz = 0; iz < n; iz++) {
    const z = axes[iz];
    for (let ix = 0; ix < n; ix++) {
      const k = iz * n + ix, x = axes[ix], y = terrainHeight(x, z);
      heights[k] = y;
      positions[k * 3] = x; positions[k * 3 + 1] = y; positions[k * 3 + 2] = z;
      uv[k * 2] = x / 8; uv[k * 2 + 1] = z / 8;
    }
  }
  for (let iz = 0; iz < n; iz++) {
    const z = axes[iz];
    const izPrev = Math.max(0, iz - 1), izNext = Math.min(n - 1, iz + 1);
    const dz = Math.max(1e-6, axes[izNext] - axes[izPrev]);
    for (let ix = 0; ix < n; ix++) {
      const k = iz * n + ix, x = axes[ix], y = heights[k];
      const ixPrev = Math.max(0, ix - 1), ixNext = Math.min(n - 1, ix + 1);
      const sx = (heights[iz * n + ixNext] - heights[iz * n + ixPrev]) / Math.max(1e-6, axes[ixNext] - axes[ixPrev]);
      const sz = (heights[izNext * n + ix] - heights[izPrev * n + ix]) / dz;
      const slope = Math.hypot(sx, sz);
      color.copy(grass).lerp(meadow, noise2(x * 0.033, z * 0.033) * 0.58);
      color.lerp(rock, smooth(slope, 0.35, 1.8));
      if (y > 90) color.lerp(slate, smooth(y, 90, 430) * 0.76);
      if (y > 520) color.lerp(snow, smooth(y, 520, 880) * 0.72);
      const localWater = waterSurfaceAt(x, z);
      if ((localWater !== null && y < localWater + 0.8) || (Math.abs(z - riverCenterZ(x)) < riverHalfWidth(x) + 2 && y < riverWaterY(x) + 0.8)) {
        color.copy(rock).multiplyScalar(0.77);
      }
      color.multiplyScalar(0.86 + noise2(x * 0.18, z * 0.18) * 0.28);
      color.toArray(colors, k * 3);
      if (ix < n - 1 && iz < n - 1) {
        const inMordorRect = ix >= ix0 && ix < ix1 && iz >= iz0 && iz < iz1;
        const inTirithRect = ix >= itx0 && ix < itx1 && iz >= itz0 && iz < itz1;
        if (!inMordorRect && !inTirithRect) {
          const a = k, b = k + 1, c = k + n, d = c + 1;
          indices.push(a, c, b, b, c, d);
        }
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  g.setIndex(indices); g.computeVertexNormals(); g.computeBoundingSphere();
  if (M.cliffRock?.map) M.ground.map = M.cliffRock.map;
  applyRockTriplanar(M.ground, { scale: 0.068 });
  const mesh = new THREE.Mesh(g, M.ground);
  mesh.name = 'Continuous valley and Mordor terrain';
  mesh.receiveShadow = true;
  scene.add(mesh);
  const legacySampler = terrainGridSampler(axes, heights);
  let mordorSampler = null, minasTirithSampler = null;
  const combinedSampler = (x, z) => {
    if (minasTirithSampler && inMinasTirithRect(x, z)) {
      const y = minasTirithSampler(x, z);
      if (Number.isFinite(y)) return y;
    }
    if (mordorSampler && x >= MORDOR_RECT.x0 && x <= MORDOR_RECT.x1 && z >= MORDOR_RECT.z0 && z <= MORDOR_RECT.z1) {
      const y = mordorSampler(x, z);
      if (Number.isFinite(y)) return y;
    }
    return legacySampler(x, z);
  };
  physics.setTerrainSampler(combinedSampler);
  mesh.userData.heightAt = combinedSampler;
  buildTerrainSkirt(scene, M, physics, axes);
  return {
    count: positions.length / 3,
    legacySampler,
    axes,
    setMordorSampler(fn) { mordorSampler = fn || null; },
    setMinasTirithSampler(fn) { minasTirithSampler = fn || null; },
  };
}

function buildOuterApron(scene, axes) {
  const R = TERRAIN_RADIUS, R_OUT = 6800, cx0 = 0, cz0 = -15;
  const inner = [];
  for (let i = 0; i < axes.length - 1; i++) inner.push([axes[i], -R]);
  for (let i = 0; i < axes.length - 1; i++) inner.push([R, axes[i]]);
  for (let i = axes.length - 1; i > 0; i--) inner.push([axes[i], R]);
  for (let i = axes.length - 1; i > 0; i--) inner.push([-R, axes[i]]);
  const n = inner.length, rings = 8;
  const positions = new Float32Array(n * rings * 3), colors = new Float32Array(n * rings * 3), uvs = new Float32Array(n * rings * 2);
  const indices = [];
  const innerCol = new THREE.Color(0x8f9878), slateCol = new THREE.Color(0x667478), ashCol = new THREE.Color(0x5c4a44);
  const c = new THREE.Color(), cOuter = new THREE.Color();
  for (let i = 0; i < n; i++) {
    const [px, pz] = inner[i];
    const y0 = terrainHeight(px, pz);
    const dx = px - cx0, dz = pz - cz0, dl = Math.hypot(dx, dz) || 1;
    const ux = dx / dl, uz = dz / dl;
    const ox = ux * R_OUT, oz = cz0 + uz * R_OUT;
    const ashMix = smooth(ux * uz, 0.04, 0.25) * smooth(Math.min(ux, uz), 0.1, 0.45);
    cOuter.copy(slateCol).lerp(ashCol, ashMix);
    for (let r = 0; r < rings; r++) {
      const t = r / (rings - 1);
      const x = lerp(px, ox, t), z = lerp(pz, oz, t);
      const noiseAmp = (fbm(ox * 0.003, oz * 0.003) - 0.5) * 12 * t * (1 - t);
      const y = lerp(y0, -38, smooth01(t)) - 4 * t + noiseAmp;
      const k = r * n + i;
      positions[k * 3] = x; positions[k * 3 + 1] = y; positions[k * 3 + 2] = z;
      uvs[k * 2] = x / 120; uvs[k * 2 + 1] = z / 120;
      c.copy(innerCol).lerp(cOuter, smooth01(t * 1.2));
      c.multiplyScalar(0.92 + (fbm(x * 0.002, z * 0.002, 2) - 0.5) * 0.24);
      c.toArray(colors, k * 3);
    }
  }
  for (let r = 0; r < rings - 1; r++) {
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      const a = r * n + i, b = r * n + j, d = (r + 1) * n + i, e = (r + 1) * n + j;
      indices.push(a, b, d, b, e, d);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  g.setIndex(indices); g.computeVertexNormals(); g.computeBoundingSphere();
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, side: THREE.DoubleSide });
  const mesh = new THREE.Mesh(g, m);
  mesh.name = 'Outer valley and Mordor horizon apron';
  mesh.receiveShadow = false;
  mesh.castShadow = false;
  scene.add(mesh);
  return mesh;
}

// Seamless angular distance wrapped to [-PI, PI].
function angleDiff(a, b) {
  let d = a - b;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return d;
}

const smooth01 = (x) => {
  const t = clamp(x, 0, 1);
  return t * t * (3 - 2 * t);
};

// Layered irregular mountain ridge with multi-shoulder cross-profile, jagged seamless crest,
// bounded peaks, snow-dusted summits and a clear downstream valley opening aligned with the Bruinen outflow.
function buildMountainRidge(scene, T, { name, layerIndex, radius, height, footY, seed, distant, openingAngle }) {
  const count = 720, rowOffsets = [-260, -165, -95, -42, 0, 48, 118, 205, 305];
  const rows = rowOffsets.length;
  const random = seededRandom(seed);
  const positions = [], colors = [], indices = [], uvs = [];
  const foot = new THREE.Color(distant ? 0x89a3ad : 0x7d9388);
  const rockCol = new THREE.Color(distant ? 0x9fb4bc : 0x8fa095);
  const snow = new THREE.Color(0xe2ece9);
  const c = new THREE.Color();

  for (let row = 0; row < rows; row++) {
    for (let i = 0; i <= count; i++) {
      const a = (i / count) * Math.PI * 2;
      const ca = Math.cos(a), sa = Math.sin(a);
      // Periodic multi-scale ridge noise sampled on circle -> seamless at angle wrap.
      const nLow = fbm(ca * 2.7 + seed * 0.31, sa * 2.7 - seed * 0.17, 4);
      const nMid = 1 - Math.abs(2 * noise2(ca * 7.5 + seed, sa * 7.5 - seed) - 1);
      const nHigh = noise2(ca * 23.0 + seed * 0.7, sa * 23.0 + seed * 0.3);
      const nUltra = noise2(ca * 47.0 - seed * 0.4, sa * 47.0 + seed * 1.3);
      const spurs = Math.pow(Math.max(0, noise2(ca * 17.0 - seed, sa * 17.0 + seed * 2) - 0.5) / 0.5, 1.5);
      let peakFrac = 0.48 + (nLow - 0.5) * 1.05 + (nMid - 0.5) * 0.36 + (nHigh - 0.5) * 0.18 + (nUltra - 0.5) * 0.07 + spurs * 0.22;
      peakFrac = clamp(peakFrac, 0.24, 1.08);

      const rowFrac = row === 0 || row === rows - 1
        ? 0
        : row === 4
          ? peakFrac
          : row < 4
            ? peakFrac * [0, 0.22, 0.48, 0.80][row]
            : peakFrac * ({ 5: 0.86, 6: 0.58, 7: 0.28 }[row] || 0);
      const radialJitter = (noise2(ca * 11 + row * 3.1 + seed, sa * 11 - row * 1.7) - 0.5) * (row === 4 ? 34 : 52);
      const r = radius + rowOffsets[row] + radialJitter;
      const x = ca * r, z = sa * r - 15;
      // Shared valley opening follows the real Bruinen meander and river grade so pass ribbons never
      // bridge over the canyon as concentric flat benches or leave open-bottom gaps below skirts.
      const rxSafe = Math.max(x, -600), rz = riverCenterZ(x), hw = riverHalfWidth(rxSafe);
      const dRiver = Math.abs(z - rz);
      const openWeight = smooth01((-x - 200) / 350) * (1 - smooth01((dRiver - (hw + 22)) / 175));
      const crossT = clamp((dRiver - (hw + 14)) / 150, 0, 1);
      const crossRise = smooth01(crossT) * 55;
      const undulation = (noise2(x * 0.008 + seed * 0.13, z * 0.008 - seed * 0.07) - 0.5) * 18 * smooth01(dRiver / 40);
      const safeRiverY = Math.max(riverWaterY(rxSafe), -110);
      const valleyFloorY = safeRiverY - 6 + crossRise + undulation;
      let y = lerp(footY + height * Math.max(0, rowFrac), valleyFloorY, openWeight);
      if (row === 0 || row === rows - 1) y -= 25;
      positions.push(x, y, z);
      uvs.push((a * radius) / 62 + row * 0.07, (y - footY) / 62);

      const hNorm = Math.max(0, (y - footY) / height);
      c.copy(foot).lerp(rockCol, smooth(hNorm, 0.08, 0.45));
      if (distant) c.lerp(snow, smooth(hNorm, 0.84, 1.04));
      else c.lerp(snow, smooth(hNorm, 0.90, 1.06) * 0.65);
      c.multiplyScalar(0.88 + random() * 0.2);
      c.toArray(colors, colors.length);
    }
  }
  for (let row = 0; row < rows - 1; row++) {
    for (let i = 0; i < count; i++) {
      const a = row * (count + 1) + i, b = a + count + 1;
      indices.push(a, b, a + 1, b, b + 1, a + 1);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  g.setIndex(indices); g.computeVertexNormals(); g.computeBoundingSphere();
  const m = new THREE.MeshStandardMaterial({ map: T.rock, color: distant ? 0xdce8ea : 0xd0dad2, vertexColors: true, roughness: 1, side: THREE.DoubleSide });
  const mesh = new THREE.Mesh(g, m);
  mesh.name = name;
  mesh.userData.mountainLayer = { layerIndex, radius, height, footY, openingAngle, rows, valleyOpening: true };
  mesh.receiveShadow = false;
  scene.add(mesh);
  return mesh;
}

function makeSky(scene) {
  const material = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    uniforms: {
      uAsh: { value: 0 },
      uMarsh: { value: 0 },
      uTime: { value: 0 },
    },
    vertexShader: /* glsl */`
      varying vec3 vDirection;
      void main() {
        vDirection = position;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */`
      precision highp float;
      varying vec3 vDirection;
      uniform float uAsh;
      uniform float uMarsh;
      uniform float uTime;
      void main() {
        vec3 d = normalize(vDirection);
        float h = smoothstep(-0.18, 0.7, d.y);
        vec3 low = vec3(0.91, 0.85, 0.70);
        vec3 high = vec3(0.48, 0.65, 0.72);
        vec3 c = mix(low, high, h);
        float sun = max(0.0, dot(d, normalize(vec3(-0.65, 0.53, 0.62))));
        c += vec3(0.24, 0.17, 0.07) * pow(sun, 18.0);
        c += vec3(0.40, 0.31, 0.16) * pow(sun, 260.0);
        float wisp = sin(d.x * 35.0 + sin(d.z * 12.0)) * sin(d.z * 26.0);
        c += vec3(0.035, 0.034, 0.027) * smoothstep(0.4, 0.9, wisp) * smoothstep(0.0, 0.35, d.y);

        float hor = 1.0 - smoothstep(-0.12, 0.32, d.y);
        float zen = smoothstep(0.22, 0.62, d.y);
        // Blood-red volcanic horizon under a churning charcoal-black ash storm sky (classic film Mordor contrast).
        vec3 cAsh = mix(vec3(0.84, 0.19, 0.10), vec3(0.46, 0.13, 0.12), smoothstep(0.0, 0.24, d.y));
        cAsh = mix(cAsh, vec3(0.14, 0.12, 0.15), zen);
        cAsh = mix(cAsh, vec3(0.96, 0.30, 0.10), hor * 0.38);
        vec2 p = d.xz / (abs(d.y) + 0.22);
        float smoke = sin(p.x * 1.7 + uTime * 0.02) * cos(p.y * 1.3 - uTime * 0.015) * 0.5 + 0.5;
        float smoke2 = sin(p.x * 3.9 - uTime * 0.028 + sin(p.y * 2.1)) * cos(p.y * 3.3 + uTime * 0.02) * 0.5 + 0.5;
        float cloud = clamp(smoke * 0.62 + smoke2 * 0.38, 0.0, 1.0);
        float darkCloud = mix(0.62, 1.28, cloud);
        cAsh *= mix(1.0, darkCloud, smoothstep(-0.05, 0.3, d.y));
        cAsh += vec3(0.24, 0.05, 0.01) * hor * (1.0 - cloud);
        cAsh += vec3(0.45, 0.10, 0.02) * pow(max(dot(d, normalize(vec3(-0.45, 0.22, -0.85))), 0.0), 30.0);

        vec3 cMarsh = mix(vec3(0.48, 0.58, 0.57), vec3(0.34, 0.46, 0.49), h);
        cMarsh += vec3(0.06, 0.07, 0.06) * (1.0 - smoothstep(-0.1, 0.2, abs(d.y)));

        c = mix(c, cMarsh, clamp(uMarsh, 0.0, 1.0));
        c = mix(c, cAsh, clamp(uAsh, 0.0, 1.0));
        gl_FragColor = vec4(pow(max(c, vec3(0.0)), vec3(2.2)), 1.0);
      }
    `,
  });
  const sky = new THREE.Mesh(new THREE.SphereGeometry(12000, 48, 24), material);
  sky.name = 'Golden valley sky';
  sky.frustumCulled = false;
  scene.add(sky);
  return sky;
}

const SWITCHBACK = [[-164, 176], [-112, 170], [-148, 140], [-74, 131], [-112, 105], [-42, 94], [-53, 70], [0, 52]];
const pathEndpoints = [];

function distanceToPath(x, z) {
  let best = Infinity;
  for (let i = 0; i < SWITCHBACK.length - 1; i++) {
    const [ax, az] = SWITCHBACK[i], [bx, bz] = SWITCHBACK[i + 1];
    const dx = bx - ax, dz = bz - az;
    const t = clamp(((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz), 0, 1);
    best = Math.min(best, Math.hypot(x - ax - dx * t, z - az - dz * t));
  }
  return best;
}

function slopedPath(scene, mat, a, b, width, thick) {
  const start = new THREE.Vector3(...a), end = new THREE.Vector3(...b);
  const forward = end.clone().sub(start), length = forward.length();
  if (length < 0.01) return;
  forward.normalize();
  const right = new THREE.Vector3(0,1,0).cross(forward).normalize();
  const up = forward.clone().cross(right).normalize();
  const middle = start.clone().add(end).multiplyScalar(0.5).addScaledVector(up,-thick/2);
  const matrix = new THREE.Matrix4().makeBasis(right,up,forward);
  matrix.setPosition(middle);
  const mesh = new THREE.Mesh(boxGeo(width,thick,length,3),mat);
  mesh.name = 'Walkable stone path';
  mesh.userData.pathStart = [...a]; mesh.userData.pathEnd = [...b];
  mesh.applyMatrix4(matrix); mesh.receiveShadow = true; scene.add(mesh);
}

function buildPaths(scene, M, physics) {
  for (let i = 0; i < SWITCHBACK.length; i++) {
    const [x, z] = SWITCHBACK[i], y = pathHeightAt(x, z);
    pathEndpoints.push([x, y, z]);
    if (i === SWITCHBACK.length - 1) break;
    const [nx, nz] = SWITCHBACK[i + 1], ny = pathHeightAt(nx, nz);
    const length = Math.hypot(nx - x, nz - z), ry = Math.atan2(nx - x, nz - z);
    slopedPath(scene, M.paving, [x,y,z], [nx,ny,nz], 3.8, 0.24);
    physics.addRamp((x + nx) / 2, (z + nz) / 2, 3.8, length + 0.35, y, ny, ry);
    const landing = new THREE.Mesh(boxGeo(4.5, 0.22, 4.5, 3), M.paving);
    landing.position.set(x, y - 0.11, z); landing.receiveShadow = true; scene.add(landing);
    physics.addPlatformRect(x, y, z, 4.5, 4.5);
  }
  const [fx, fz] = LANDMARKS.westFord, fy = FORD_Y;
  const ford = new THREE.Mesh(boxGeo(23, 0.35, 53, 4), M.plainStone);
  ford.position.set(fx, fy - 0.18, fz); ford.receiveShadow = true; scene.add(ford);
  physics.addPlatformRect(fx, fy, fz, 23, 53);
  for (const side of [-1, 1]) {
    const z = fz + side * 52, y = physics.heightAt(fx, z);
    const len = Math.abs(z - (fz + side * 25));
    slopedPath(scene, M.paving, [fx,y,z], [fx,fy,fz+side*25], 6, 0.3);
    physics.addRamp(fx, (z + fz + side * 25) / 2, 6, len, y, fy, Math.atan2(0, (fz + side * 25) - z));
  }
  pathEndpoints.push([fx, fy, fz]);
}

export function buildLandscape(scene, M, physics, graph = WATER_GRAPH) {
  const textures = { rock: M.rock.map, foliage: M.foliage.map, pine: M.pine.map, bark: M.bark.map };
  const stats = {
    playableRadius: PLAYABLE_RADIUS,
    terrainRadius: TERRAIN_RADIUS,
    mordorPlayableRadius: 820,
    areaRatio: (PLAYABLE_RADIUS / 160) ** 2,
    terrainVertices: 0,
    forestInstances: 0,
    pathEndpoints,
  };
  const terrainInfo = buildTerrain(scene, M, physics);
  stats.terrainVertices = terrainInfo.count;
  const outerApron = buildOuterApron(scene, terrainInfo.axes);
  const outflow = graph.nodes.bruinen_outflow || WATER_GRAPH.nodes.bruinen_outflow;
  const openingAngle = Math.atan2(outflow.p[2] + 15, outflow.p[0]);
  const mountains = [
    buildMountainRidge(scene, textures, { name: 'Near mountain crown', layerIndex: 0, radius: 3600, height: 1250, footY: -20, seed: 19, distant: false, openingAngle }),
    buildMountainRidge(scene, textures, { name: 'Mid Misty Ridge', layerIndex: 1, radius: 4600, height: 1500, footY: -10, seed: 57, distant: true, openingAngle }),
    buildMountainRidge(scene, textures, { name: 'Far Misty Mountains', layerIndex: 2, radius: 5800, height: 1850, footY: 0, seed: 91, distant: true, openingAngle }),
  ];
  const sky = makeSky(scene);
  const skyUniforms = sky.material.uniforms;
  const water = buildWaterNetwork(scene, graph);
  buildPaths(scene, M, physics);
  let geologyResult = null, forestResult = null;
  const extraClear = (x, z) => !mordorDomainAt(x, z) && trailClearanceAt(x, z).d > 9;
  const landscape = {
    stats,
    water,
    mountains,
    outerApron,
    materials: M,
    geology: null,
    forest: null,
    legacySampler: terrainInfo.legacySampler,
    legacyAxes: terrainInfo.axes,
    sky,
    skyUniforms,
    setMordorSampler(fn) { terrainInfo.setMordorSampler(fn); },
    setMinasTirithSampler(fn) { terrainInfo.setMinasTirithSampler(fn); },
    populateForest(clearOfBuildings) {
      if (!geologyResult) {
        geologyResult = buildGeology(scene, M, physics, clearOfBuildings, extraClear);
        landscape.geology = geologyResult;
        stats.geology = geologyResult.stats;
      }
      if (!forestResult) {
        forestResult = populateForestDetail({ scene, T: textures, physics, clearOfBuildings, extraClear, stats });
        landscape.forest = forestResult;
      }
      return forestResult;
    },
    update(t, dt, playerPos, camera) {
      water.update(t, playerPos);
      skyUniforms.uTime.value = t;
      if (camera) sky.position.copy(camera.position);
    },
  };
  return landscape;
}
