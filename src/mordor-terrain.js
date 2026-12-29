import * as THREE from 'three';
import { SpatialBatcher, buildInstancedBuckets, compose } from './batcher.js';
import { applyRockTriplanar } from './geology.js';
import { MINAS_TIRITH_RECT, inMinasTirithRect, GONDOR_EAST_LINK } from './minas-tirith-geo.js';
import {
  MORDOR_RECT, ORODRUIN, BARAD_DUR, MORANNON, ISENMOUTHE, MINAS_MORGUL, CIRITH_UNGOL, SAMMATH,
  MORGUL_BRIDGE, SHELOB_LAIR, NURNEN_OVERLOOK, nurnenLake, CAMPS, SPECIAL_SPAWNS,
  TRAIL_ROUTES, SOUTH_MEADOW_APPROACH, CIRITH_STAIRS_PTS, CIRITH_RETURN_RAMPS_PTS,
  DOOR_CAUSEWAY_PTS, BARAD_CAUSEWAY_PTS, NURNEN_OVERLOOK_RAMP_PTS,
  MORDOR_LAVA_FLOWS, LAVA_POOLS, MORDOR_MARSH_POOLS,
  createGridTriangleSampler, mordorTargetHeight, mordorRectWeight, mordorAtmosphere,
  trailClearanceAt, mordorWaterAt, lavaAt, mordorLandUse, inPlayableUnion,
} from './mordor-geo.js';

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const lerp = (a, b, t) => a + (b - a) * t;
const smooth = (a, b, x) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};

function mulberry32(seed) {
  return function () {
    let t = (seed += 0x6D2B79F5) | 0;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hash2i(ix, iz) {
  let h = (Math.imul(ix, 374761393) + Math.imul(iz, 668265263)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
}

function hash3p(x, y, z) {
  const qx = Math.round(x * 10000), qy = Math.round(y * 10000), qz = Math.round(z * 10000);
  return hash2i(qx ^ Math.imul(qy, 7919), qz ^ Math.imul(qx, 104729) ^ qy);
}

function vnoise(x, z) {
  const ix = Math.floor(x), iz = Math.floor(z);
  const fx = x - ix, fz = z - iz;
  const ux = fx * fx * (3 - 2 * fx), uz = fz * fz * (3 - 2 * fz);
  const a = hash2i(ix, iz), b = hash2i(ix + 1, iz), c = hash2i(ix, iz + 1), d = hash2i(ix + 1, iz + 1);
  return lerp(lerp(a, b, ux), lerp(c, d, ux), uz);
}

function fbmLocal(x, z, oct = 3) {
  let sum = 0, amp = 0.5, f = 1, norm = 0;
  for (let i = 0; i < oct; i++) {
    sum += vnoise(x * f, z * f) * amp;
    norm += amp; amp *= 0.5; f *= 2.03;
  }
  return sum / norm;
}

function binarySearch(arr, v) {
  let lo = 0, hi = arr.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (arr[mid] < v) lo = mid + 1; else hi = mid - 1;
  }
  return lo;
}

function buildAxis(min, max, intervals, legacyAxes, localBox = null) {
  const pins = [min, max];
  for (const v of legacyAxes) {
    if (v > min && v < max) pins.push(v);
  }
  pins.sort((a, b) => a - b);

  const extra = [];
  const addExtra = (v) => {
    if (v < min || v > max) return;
    const idx = binarySearch(pins, v);
    if (idx > 0 && Math.abs(pins[idx - 1] - v) <= 1e-4) return;
    if (idx < pins.length && Math.abs(pins[idx] - v) <= 1e-4) return;
    extra.push(v);
  };
  for (const [a, b, step] of intervals) {
    const n = Math.ceil((b - a) / step);
    for (let i = 0; i <= n; i++) addExtra(a + ((b - a) * i) / n);
  }
  if (localBox) {
    for (let v = Math.ceil(localBox.min / 2) * 2; v <= localBox.max; v += 2) addExtra(v);
  }
  extra.sort((a, b) => a - b);
  const cleanExtra = [];
  for (const v of extra) {
    if (!cleanExtra.length || v - cleanExtra[cleanExtra.length - 1] > 1e-4) cleanExtra.push(v);
  }

  const out = [];
  let i = 0, j = 0;
  while (i < pins.length || j < cleanExtra.length) {
    if (j >= cleanExtra.length || (i < pins.length && pins[i] < cleanExtra[j])) out.push(pins[i++]);
    else out.push(cleanExtra[j++]);
  }
  out[0] = min;
  out[out.length - 1] = max;
  return out;
}

export function buildMordorAxes(legacyAxes) {
  const { x0, x1, z0, z1 } = MORDOR_RECT;
  let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
  for (const s of [-12, 72]) {
    for (const d of [-30, 30]) {
      const x = SAMMATH.doorX + SAMMATH.inX * s + SAMMATH.perpX * d;
      const z = SAMMATH.doorZ + SAMMATH.inZ * s + SAMMATH.perpZ * d;
      minX = Math.min(minX, x); maxX = Math.max(maxX, x);
      minZ = Math.min(minZ, z); maxZ = Math.max(maxZ, z);
    }
  }
  const X = buildAxis(x0, x1, [
    [65, 470, 7], [470, 720, 3.2], [720, 820, 7], [820, 1560, 4.2], [1560, 2015, 20],
  ], legacyAxes, { min: minX, max: maxX });
  const Z = buildAxis(z0, z1, [
    [74, 500, 7], [500, 710, 3.2], [710, 850, 7], [850, 1700, 4.2], [1700, 2335, 18],
  ], legacyAxes, { min: minZ, max: maxZ });
  for (const arr of [X, Z]) {
    for (let i = 1; i < arr.length; i++) {
      if (!(arr[i] > arr[i - 1])) throw new Error('Mordor terrain axes not strictly ascending');
    }
  }
  if (X[0] !== x0 || X[X.length - 1] !== x1 || Z[0] !== z0 || Z[Z.length - 1] !== z1) {
    throw new Error('Mordor terrain axes endpoints not exact MORDOR_RECT pins');
  }
  if (X.length * Z.length > 380000) throw new Error(`Mordor terrain grid too large: ${X.length * Z.length}`);
  return { X, Z, nx: X.length, nz: Z.length };
}

export function computeMordorGridHeights(X, Z, legacySampler) {
  const nx = X.length, nz = Z.length;
  const heights = new Float32Array(nx * nz);
  for (let iz = 0; iz < nz; iz++) {
    const z = Z[iz], row = iz * nx;
    for (let ix = 0; ix < nx; ix++) {
      const x = X[ix], w = mordorRectWeight(x, z);
      heights[row + ix] = w >= 1 ? mordorTargetHeight(x, z) : w <= 0 ? legacySampler(x, z) : lerp(legacySampler(x, z), mordorTargetHeight(x, z), w);
    }
  }
  return heights;
}

export function createMordorTerrainSampler(X, Z, heights, legacySampler) {
  const raw = createGridTriangleSampler(X, Z, heights);
  return (x, z) => {
    const y = raw(x, z);
    return Number.isFinite(y) ? y : legacySampler(x, z);
  };
}

export function distToPolylineXZ(x, z, pts) {
  let best = Infinity;
  for (let i = 0; i < pts.length - 1; i++) {
    const ax = pts[i][0], az = pts[i][1], bx = pts[i + 1][0], bz = pts[i + 1][1];
    const dx = bx - ax, dz = bz - az;
    const l2 = dx * dx + dz * dz;
    const t = l2 > 1e-12 ? clamp(((x - ax) * dx + (z - az) * dz) / l2, 0, 1) : 0;
    const d = Math.hypot(x - (ax + dx * t), z - (az + dz * t));
    if (d < best) best = d;
  }
  return best;
}

const BUILT_RAMPS = [DOOR_CAUSEWAY_PTS, BARAD_CAUSEWAY_PTS, CIRITH_STAIRS_PTS, CIRITH_RETURN_RAMPS_PTS, NURNEN_OVERLOOK_RAMP_PTS];

function sammathLocal(x, z) {
  const rx = x - SAMMATH.doorX, rz = z - SAMMATH.doorZ;
  return { s: rx * SAMMATH.inX + rz * SAMMATH.inZ, d: rx * SAMMATH.perpX + rz * SAMMATH.perpZ };
}

function inNurnenLake(x, z, pad = 1) {
  const dx = (x - nurnenLake.x) / (nurnenLake.rx * pad), dz = (z - nurnenLake.z) / (nurnenLake.rz * pad);
  return dx * dx + dz * dz <= 1;
}

export function isClearForMordorProp(x, z, coreMargin = 10, propHeight = 0) {
  if (inMinasTirithRect(x, z, 16)) return false;
  if (distToPolylineXZ(x, z, GONDOR_EAST_LINK) <= coreMargin + 4) return false;
  if (x <= MORDOR_RECT.x0 + 20 || x >= MORDOR_RECT.x1 - 40 || z <= MORDOR_RECT.z0 + 20 || z >= MORDOR_RECT.z1 - 40) return false;
  if (trailClearanceAt(x, z).d <= coreMargin) return false;
  for (const pts of BUILT_RAMPS) if (distToPolylineXZ(x, z, pts) <= coreMargin + 3) return false;
  for (const c of CAMPS) {
    if (Math.hypot(x - c.x, z - c.z) <= c.r * 0.8) return false;
    if (Math.hypot(x - c.banner[0], z - c.banner[1]) <= 7) return false;
  }
  for (const sp of SPECIAL_SPAWNS) if (Math.hypot(x - sp.x, z - sp.z) <= 8) return false;
  if (lavaAt(x, z) !== null || mordorWaterAt(x, z) !== null) return false;
  if (inNurnenLake(x, z, 1.06)) return false;

  if (Math.abs(x - 1325) < 82 && Math.abs(z - 1255) < 72) return false;
  if (Math.hypot(x - 1245, z - 1255) < 30) return false;
  if (z > 896 && z < 944 && x > 812 && x < 1108) return false;
  if (Math.hypot(x - 960, z - 900) < 40) return false;
  if (x > 872 && x < 1052 && z > 1118 && z < 1178) return false;
  if (Math.hypot(x - 882, z - 1126) < 14 || Math.hypot(x - 1044, z - 1136) < 14) return false;

  if (Math.hypot(x - SAMMATH.doorX, z - SAMMATH.doorZ) < 18) return false;
  const sl = sammathLocal(x, z);
  if (sl.s >= -26 && sl.s <= 66 && Math.abs(sl.d) < 26) return false;

  if (Math.hypot(x - MINAS_MORGUL.x, z - MINAS_MORGUL.z) < 58) return false;
  if (Math.hypot(x - MORGUL_BRIDGE.x, z - MORGUL_BRIDGE.z) < 20) return false;
  if (Math.hypot(x - CIRITH_UNGOL.x, z - CIRITH_UNGOL.z) < 36) return false;
  if (Math.hypot(x - SHELOB_LAIR.x, z - SHELOB_LAIR.z) < 18) return false;
  if (Math.hypot(x - NURNEN_OVERLOOK.x, z - NURNEN_OVERLOOK.z) < 28) return false;
  if (propHeight > 6 && z >= 1675 && z <= 2050 && Math.abs(x - 1282) < 90) return false;
  return true;
}

const GLSL_NOISE = /* glsl */`
  float hash21(vec2 p) {
    p = fract(p * vec2(123.34, 456.21));
    p += dot(p, p + 45.32);
    return fract(p.x * p.y);
  }
  float vnoise2(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash21(i), hash21(i + vec2(1.0, 0.0)), u.x),
               mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), u.x), u.y);
  }
  float fbm2(vec2 p) {
    float s = 0.0, a = 0.5;
    for (int i = 0; i < 4; i++) { s += vnoise2(p) * a; p = p * 2.03 + vec2(17.1, 9.3); a *= 0.5; }
    return s / 0.9375;
  }
`;

const FOG_UNIFORMS_GLSL = /* glsl */`
  uniform vec3 uFogColor;
  uniform float uFogNear;
  uniform float uFogFar;
  vec3 applyLinearFog(vec3 linCol, float dist, float maxFactor) {
    float f = smoothstep(uFogNear, uFogFar, dist) * maxFactor;
    return mix(linCol, uFogColor, f);
  }
`;

function makeFogUniforms(scene) {
  const fog = scene.fog;
  return {
    uFogColor: { value: fog && fog.color ? fog.color.clone() : new THREE.Color(0x5c4036) },
    uFogNear: { value: fog && fog.near !== undefined ? fog.near : 260 },
    uFogFar: { value: fog && fog.far !== undefined ? fog.far : 3400 },
  };
}

function makeLavaMaterial(scene) {
  return new THREE.ShaderMaterial({
    transparent: false,
    depthWrite: true,
    side: THREE.DoubleSide,
    uniforms: { uTime: { value: 0 }, ...makeFogUniforms(scene) },
    vertexShader: /* glsl */`
      varying vec3 vWorldPos;
      varying float vViewDist;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        vec4 mv = viewMatrix * wp;
        vViewDist = -mv.z;
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: /* glsl */`
      precision highp float;
      varying vec3 vWorldPos;
      varying float vViewDist;
      uniform float uTime;
      ${GLSL_NOISE}
      ${FOG_UNIFORMS_GLSL}
      void main() {
        vec2 p = vWorldPos.xz * 0.14 + vec2(uTime * 0.06, uTime * 0.03);
        float n = fbm2(p);
        float n2 = fbm2(p * 2.7 - vec2(uTime * 0.04, uTime * 0.05) + n * 1.4);
        float crack = 1.0 - smoothstep(0.015, 0.13, abs(n - 0.50) + (n2 - 0.5) * 0.08);
        float hot = smoothstep(0.48, 0.82, n2 * 0.65 + crack * 0.45);
        float pulse = sin(uTime * 1.3 + vWorldPos.x * 0.05) * 0.06;
        vec3 crust = vec3(0.11, 0.06, 0.05);
        vec3 molten = vec3(0.88, 0.16, 0.03);
        vec3 gold = vec3(1.0, 0.62, 0.12);
        float meltMask = smoothstep(0.36, 0.66, n * 0.55 + n2 * 0.45 + crack * 0.35 + pulse);
        vec3 c = mix(crust, molten, meltMask);
        c = mix(c, gold, clamp(hot * crack * 1.25, 0.0, 1.0));
        c += molten * crack * 0.18;
        vec3 cLin = pow(max(c, vec3(0.0)), vec3(2.2));
        gl_FragColor = vec4(applyLinearFog(cLin, vViewDist, 0.92), 1.0);
      }
    `,
  });
}

function makeMorgulWaterMaterial(scene) {
  return new THREE.ShaderMaterial({
    transparent: false,
    depthWrite: true,
    side: THREE.DoubleSide,
    uniforms: { uTime: { value: 0 }, ...makeFogUniforms(scene) },
    vertexShader: /* glsl */`
      varying vec3 vWorldPos;
      varying float vViewDist;
      varying vec2 vUv;
      void main() {
        vUv = uv;
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        vec4 mv = viewMatrix * wp;
        vViewDist = -mv.z;
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: /* glsl */`
      precision highp float;
      varying vec3 vWorldPos;
      varying float vViewDist;
      varying vec2 vUv;
      uniform float uTime;
      ${GLSL_NOISE}
      ${FOG_UNIFORMS_GLSL}
      void main() {
        vec2 p = vWorldPos.xz * 0.32 + vec2(uTime * 0.03, -uTime * 0.05);
        float w = fbm2(p) * 0.65 + vnoise2(vWorldPos.xz * 1.1 + uTime * 0.12) * 0.35;
        float ripple = sin(w * 18.0 - uTime * 1.1) * 0.5 + 0.5;
        float sheen = smoothstep(0.66, 0.92, w * 0.7 + ripple * 0.3);
        float edge = abs(vUv.x - 0.5) * 2.0;
        vec3 deep = vec3(0.13, 0.22, 0.18);
        vec3 mid = vec3(0.20, 0.31, 0.25);
        vec3 c = mix(deep, mid, w);
        c = mix(c, vec3(0.38, 0.50, 0.42), sheen * 0.55 + smoothstep(0.82, 1.0, edge) * 0.12);
        gl_FragColor = vec4(applyLinearFog(pow(c, vec3(2.2)), vViewDist, 0.92), 1.0);
      }
    `,
  });
}

function makeMarshWaterMaterial(scene) {
  return new THREE.ShaderMaterial({
    transparent: false,
    depthWrite: true,
    side: THREE.DoubleSide,
    uniforms: { uTime: { value: 0 }, ...makeFogUniforms(scene) },
    vertexShader: /* glsl */`
      varying vec2 vUv;
      varying float vViewDist;
      void main() {
        vUv = uv;
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vViewDist = -mv.z;
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: /* glsl */`
      precision highp float;
      varying vec2 vUv;
      varying float vViewDist;
      uniform float uTime;
      ${GLSL_NOISE}
      ${FOG_UNIFORMS_GLSL}
      void main() {
        vec2 q = (vUv - 0.5) * 2.0;
        float r = length(q);
        float rip = sin(r * 28.0 - uTime * 1.5) * 0.5 + 0.5;
        float n = vnoise2(q * 3.0 + vec2(uTime * 0.04, -uTime * 0.03));
        vec3 deep = vec3(0.06, 0.10, 0.11);
        vec3 glint = vec3(0.28, 0.38, 0.38);
        float band = smoothstep(0.45, 0.95, q.y * 0.5 + 0.5) * (0.35 + 0.65 * n);
        vec3 c = mix(deep, glint, band * 0.42 + rip * 0.06 * smoothstep(1.0, 0.2, r));
        gl_FragColor = vec4(applyLinearFog(pow(c, vec3(2.2)), vViewDist, 0.92), 1.0);
      }
    `,
  });
}

function makeMarshMistMaterial(scene) {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    uniforms: { uTime: { value: 0 }, ...makeFogUniforms(scene) },
    vertexShader: /* glsl */`
      varying vec2 vUv;
      varying float vViewDist;
      void main() {
        vUv = uv;
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vViewDist = -mv.z;
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: /* glsl */`
      precision highp float;
      varying vec2 vUv;
      varying float vViewDist;
      uniform float uTime;
      ${FOG_UNIFORMS_GLSL}
      void main() {
        float r = length(vUv - 0.5) * 2.0;
        float wisp = 0.72 + 0.28 * sin(vUv.x * 7.0 + uTime * 0.09) * cos(vUv.y * 6.0 - uTime * 0.07);
        float a = smoothstep(1.0, 0.15, r) * wisp * 0.17;
        if (a < 0.004) discard;
        vec3 cLin = pow(vec3(0.55, 0.68, 0.67), vec3(2.2));
        gl_FragColor = vec4(applyLinearFog(cLin, vViewDist, 0.85), a);
      }
    `,
  });
}

function makeSammathGlowMaterial() {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    uniforms: { uTime: { value: 0 } },
    vertexShader: /* glsl */`
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */`
      precision highp float;
      varying vec2 vUv;
      uniform float uTime;
      void main() {
        float rx = (vUv.x - 0.5) * 2.0, ry = (vUv.y - 0.5) * 2.0;
        float a = pow(max(0.0, 1.0 - rx * rx), 1.6) * pow(max(0.0, 1.0 - ry * ry), 1.4) * (0.28 + 0.06 * sin(uTime * 1.1));
        gl_FragColor = vec4(vec3(1.0, 0.30, 0.05), a);
      }
    `,
  });
}

function mergeGeometriesLocal(geos, withColor = false) {
  const parts = geos.map(g => (g.index ? g.toNonIndexed() : g));
  let total = 0;
  for (const g of parts) total += g.attributes.position.count;
  const pos = new Float32Array(total * 3), nor = new Float32Array(total * 3), uv = new Float32Array(total * 2);
  const col = withColor ? new Float32Array(total * 3) : null;
  let o = 0;
  for (const g of parts) {
    if (!g.attributes.normal) g.computeVertexNormals();
    const n = g.attributes.position.count;
    pos.set(g.attributes.position.array.subarray(0, n * 3), o * 3);
    nor.set(g.attributes.normal.array.subarray(0, n * 3), o * 3);
    if (g.attributes.uv) uv.set(g.attributes.uv.array.subarray(0, n * 2), o * 2);
    if (withColor) {
      if (g.attributes.color) col.set(g.attributes.color.array.subarray(0, n * 3), o * 3);
      else col.fill(1, o * 3, (o + n) * 3);
    }
    o += n;
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  out.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  if (withColor) out.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return out;
}

function colorizeGeo(geo, hex) {
  const g = geo.index ? geo.toNonIndexed() : geo.clone();
  const n = g.attributes.position.count;
  const arr = new Float32Array(n * 3);
  const c = new THREE.Color(hex);
  for (let i = 0; i < n; i++) { arr[i * 3] = c.r; arr[i * 3 + 1] = c.g; arr[i * 3 + 2] = c.b; }
  g.setAttribute('color', new THREE.BufferAttribute(arr, 3));
  return g;
}

function makeCragGeometry(seed, sharp = 1) {
  const g = new THREE.DodecahedronGeometry(1, 0);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const h = hash3p(x + seed, y, z);
    const jx = 0.78 + h * 0.45, jz = 0.72 + hash3p(z, x, y + seed) * 0.5;
    const pinch = y > 0 ? Math.max(0.32, 1 - y * 0.42 * sharp) : 1.05;
    p.setXYZ(i, x * jx * pinch, y * (y > 0 ? 1.45 * sharp : 0.85), z * jz * pinch);
  }
  const nonIdx = g.index ? g.toNonIndexed() : g;
  nonIdx.computeVertexNormals();
  return nonIdx;
}

function makeBoulderGeometry(seed) {
  const g = new THREE.IcosahedronGeometry(1, 0);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const s = 0.82 + hash3p(x + seed, y - seed, z) * 0.36;
    p.setXYZ(i, x * s, y * s * 0.86, z * s);
  }
  const nonIdx = g.index ? g.toNonIndexed() : g;
  nonIdx.computeVertexNormals();
  return nonIdx;
}

function makeSlagGeometry(seed) {
  const g = new THREE.ConeGeometry(1, 1, 7, 1);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const s = 0.78 + hash3p(x + seed, y, z) * 0.44;
    p.setXYZ(i, x * s, y + (y > 0.4 ? (hash3p(z, x, seed) - 0.5) * 0.28 : 0), z * s);
  }
  g.translate(0, 0.5, 0);
  const nonIdx = g.index ? g.toNonIndexed() : g;
  nonIdx.computeVertexNormals();
  return nonIdx;
}

function makeDeadTreeGeometry() {
  const parts = [];
  const trunk = new THREE.CylinderGeometry(0.08, 0.22, 3.2, 6);
  trunk.translate(0, 1.6, 0);
  parts.push(trunk);
  const defs = [
    [0.42, 0.6, 1.9, 1.9], [-0.55, -0.5, 2.1, 2.2], [0.25, -0.85, 2.4, 1.8], [-0.35, 0.95, 1.5, 1.6], [0.8, -0.1, 2.6, 1.4],
  ];
  for (let i = 0; i < defs.length; i++) {
    const [rx, rz, yOff, len] = defs[i];
    const b = new THREE.CylinderGeometry(0.025, 0.085, len, 5);
    b.translate(0, len * 0.5, 0);
    b.rotateZ(rx); b.rotateX(rz);
    b.translate(0, yOff, 0);
    parts.push(b);
  }
  return mergeGeometriesLocal(parts);
}

function makePineGeometry() {
  const parts = [];
  const trunk = new THREE.CylinderGeometry(0.12, 0.24, 2.6, 6);
  trunk.translate(0, 1.3, 0);
  parts.push(colorizeGeo(trunk, 0x5a4330));
  const tiers = [[2.6, 4.2, 2.2], [2.1, 3.8, 4.2], [1.55, 3.4, 6.0], [0.95, 2.8, 7.6]];
  for (let i = 0; i < tiers.length; i++) {
    const [r, h, y] = tiers[i];
    const cone = new THREE.ConeGeometry(r, h, 7);
    cone.translate(0, y, 0);
    parts.push(colorizeGeo(cone, i % 2 === 0 ? 0x4f6b48 : 0x5b7750));
  }
  return mergeGeometriesLocal(parts, true);
}

function buildRibbonGeometry(samples, cols, offsets, heightFn, skipFn) {
  const positions = [], uvs = [];
  const nRows = samples.length;
  for (let r = 0; r < nRows - 1; r++) {
    const s0 = samples[r], s1 = samples[r + 1];
    if (skipFn && skipFn(s0, s1)) continue;
    const rowA = [], rowB = [];
    for (let c = 0; c < cols; c++) {
      const o = offsets[c];
      const xa = s0.x + s0.px * o, za = s0.z + s0.pz * o;
      const xb = s1.x + s1.px * o, zb = s1.z + s1.pz * o;
      rowA.push([xa, heightFn(s0, xa, za, o), za, c / (cols - 1), s0.v]);
      rowB.push([xb, heightFn(s1, xb, zb, o), zb, c / (cols - 1), s1.v]);
    }
    for (let c = 0; c < cols - 1; c++) {
      const a = rowA[c], b = rowA[c + 1], d = rowB[c], e = rowB[c + 1];
      positions.push(a[0], a[1], a[2], d[0], d[1], d[2], b[0], b[1], b[2]);
      positions.push(b[0], b[1], b[2], d[0], d[1], d[2], e[0], e[1], e[2]);
      uvs.push(a[3], a[4], d[3], d[4], b[3], b[4]);
      uvs.push(b[3], b[4], d[3], d[4], e[3], e[4]);
    }
  }
  if (!positions.length) return null;
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  return g;
}

function samplePolyline(pts, step) {
  const segLens = [];
  let total = 0;
  for (let i = 0; i < pts.length - 1; i++) {
    const l = Math.hypot(pts[i + 1][0] - pts[i][0], pts[i + 1][1] - pts[i][1]);
    segLens.push(l); total += l;
  }
  const out = [];
  let seg = 0, segStart = 0;
  for (let s = 0; s <= total + 1e-6; s += step) {
    const sc = Math.min(s, total);
    while (seg < segLens.length - 1 && sc > segStart + segLens[seg]) {
      segStart += segLens[seg]; seg++;
    }
    const a = pts[seg], b = pts[seg + 1];
    const len = segLens[seg] || 1;
    const t = clamp((sc - segStart) / len, 0, 1);
    const x = lerp(a[0], b[0], t), z = lerp(a[1], b[1], t);
    const tx = (b[0] - a[0]) / len, tz = (b[1] - a[1]) / len;
    out.push({ x, z, y: lerp(a[2] || 0, b[2] || 0, t), px: -tz, pz: tx, v: sc * 0.2 });
  }
  if (out.length < 2) return [];
  const last = out[out.length - 1];
  if (Math.hypot(last.x - pts[pts.length - 1][0], last.z - pts[pts.length - 1][1]) > 0.05) {
    const a = pts[pts.length - 2], b = pts[pts.length - 1];
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    out.push({ x: b[0], z: b[1], y: b[2] || 0, px: -(b[1] - a[1]) / l, pz: (b[0] - a[0]) / l, v: total * 0.2 });
  }
  return out;
}

function pushBatchedBlocks(batch, samples, cols, offsets, heightFn, skipFn, mat, materialForSample) {
  const blockSize = 40;
  for (let start = 0; start < samples.length - 1; start += blockSize - 1) {
    const end = Math.min(samples.length, start + blockSize);
    const slice = samples.slice(start, end);
    if (slice.length < 2) continue;
    const matForBlock = materialForSample ? materialForSample(slice[Math.floor(slice.length / 2)]) : mat;
    const g = buildRibbonGeometry(slice, cols, offsets, heightFn, skipFn);
    if (!g) continue;
    const mid = slice[Math.floor(slice.length / 2)];
    batch.put(g, matForBlock, null, { cellKey: `${Math.floor(mid.x / 180)}|${Math.floor(mid.z / 180)}` });
  }
}

export function buildMordorTerrain(scene, M, T, physics, legacySampler, legacyAxes) {
  const group = new THREE.Group();
  group.name = 'Mordor terrain, lava and atmosphere';
  scene.add(group);

  const { X, Z, nx, nz } = buildMordorAxes(legacyAxes);
  const heights = computeMordorGridHeights(X, Z, legacySampler);
  const sampler = createMordorTerrainSampler(X, Z, heights, legacySampler);
  const heightLocal = (x, z) => {
    if (x >= MORDOR_RECT.x0 && x <= MORDOR_RECT.x1 && z >= MORDOR_RECT.z0 && z <= MORDOR_RECT.z1) return sampler(x, z);
    return legacySampler(x, z);
  };

  // 4.1 Global normals & biome vertex colours from global heights (shared edge normals match bit-for-bit).
  const normals = new Float32Array(nx * nz * 3), colors = new Float32Array(nx * nz * 3);
  const pal = {
    grass: new THREE.Color(0x7f9258), meadow: new THREE.Color(0xa89b68), saddle: new THREE.Color(0x7d8275),
    ochreA: new THREE.Color(0x967444), ochreB: new THREE.Color(0x7c5e38), cragA: new THREE.Color(0x6c7378), cragB: new THREE.Color(0x4d5459),
    peatA: new THREE.Color(0x4a5649), peatB: new THREE.Color(0x3d4944), bed: new THREE.Color(0x2a3534), dagorlad: new THREE.Color(0x8b7b57),
    slag: new THREE.Color(0x363338), rust: new THREE.Color(0x6e3b2c), basalt: new THREE.Color(0x47444b), ash: new THREE.Color(0x5d585e),
    gorgoroth: new THREE.Color(0x565056), fissure: new THREE.Color(0x8e3c22), obsidian: new THREE.Color(0x2c2a33), coneAsh: new THREE.Color(0x4e4b54),
    rim: new THREE.Color(0x462426), plinth: new THREE.Color(0x48444d), morgulA: new THREE.Color(0x748b73), morgulB: new THREE.Color(0x8a9b80),
    cirith: new THREE.Color(0x767b78), nurnA: new THREE.Color(0x6b5d48), nurnB: new THREE.Color(0x5b5240), lakeBed: new THREE.Color(0x273136),
    steepRock: new THREE.Color(0x5c5653), lavaWarm: new THREE.Color(0x8c3a1e), wetSlate: new THREE.Color(0x2f383a),
  };
  const cTmp = new THREE.Color(), cSub = new THREE.Color();
  const lavaSegs = [];
  for (const flow of MORDOR_LAVA_FLOWS) {
    if (flow.kind !== 'lava') continue;
    for (let i = 0; i < flow.points.length - 1; i++) {
      const a = flow.points[i], b = flow.points[i + 1];
      lavaSegs.push({ ax: a[0], az: a[1], dx: b[0] - a[0], dz: b[1] - a[1], l2: (b[0] - a[0]) ** 2 + (b[1] - a[1]) ** 2, halfW: flow.width * 0.5 });
    }
  }
  function lavaProximity(x, z) {
    let best = Infinity;
    for (const p of LAVA_POOLS) {
      const d = Math.hypot(x - p.x, z - p.z) - p.r;
      if (d < best) best = d;
    }
    for (const s of lavaSegs) {
      if (x < Math.min(s.ax, s.ax + s.dx) - 20 || x > Math.max(s.ax, s.ax + s.dx) + 20 ||
          z < Math.min(s.az, s.az + s.dz) - 20 || z > Math.max(s.az, s.az + s.dz) + 20) continue;
      const t = clamp(((x - s.ax) * s.dx + (z - s.az) * s.dz) / s.l2, 0, 1);
      const d = Math.hypot(x - (s.ax + s.dx * t), z - (s.az + s.dz * t)) - s.halfW;
      if (d < best) best = d;
    }
    return best;
  }

  for (let iz = 0; iz < nz; iz++) {
    const z = Z[iz], iz0 = Math.max(0, iz - 1), iz1 = Math.min(nz - 1, iz + 1);
    for (let ix = 0; ix < nx; ix++) {
      const x = X[ix], ix0 = Math.max(0, ix - 1), ix1 = Math.min(nx - 1, ix + 1);
      const k = iz * nx + ix;
      const dhdx = (heights[iz * nx + ix1] - heights[iz * nx + ix0]) / Math.max(1e-6, X[ix1] - X[ix0]);
      const dhdz = (heights[iz1 * nx + ix] - heights[iz0 * nx + ix]) / Math.max(1e-6, Z[iz1] - Z[iz0]);
      const nLen = Math.hypot(dhdx, 1, dhdz);
      normals[k * 3] = -dhdx / nLen; normals[k * 3 + 1] = 1 / nLen; normals[k * 3 + 2] = -dhdz / nLen;
      const y = heights[k], slope = Math.hypot(dhdx, dhdz);
      const atm = mordorAtmosphere(x, z);
      const n = fbmLocal(x * 0.025, z * 0.025, 3);
      const fine = vnoise(x * 0.11, z * 0.11);

      cTmp.copy(pal.grass).lerp(pal.meadow, n * 0.75);
      cTmp.lerp(pal.saddle, smooth(235, 285, x) * (1 - smooth(345, 380, x)));
      cTmp.lerp(cSub.copy(pal.ochreA).lerp(pal.ochreB, fine), smooth(272, 300, x) * (1 - smooth(392, 418, x)) * smooth(262, 292, z) * (1 - smooth(405, 432, z)));
      const emynMask = smooth(362, 392, x) * (1 - smooth(508, 532, x)) * smooth(396, 418, z) * (1 - smooth(538, 560, z));
      cTmp.lerp(cSub.copy(pal.cragA).lerp(pal.cragB, clamp(slope * 0.55, 0, 1)), emynMask);
      cTmp.lerp(cSub.copy(pal.dagorlad).multiplyScalar(0.88 + n * 0.24), smooth(695, 735, x) * (1 - smooth(805, 845, x)) * smooth(695, 730, z) * (1 - smooth(840, 875, z)) * 0.85);
      const slagMask = smooth(795, 818, x) * (1 - smooth(932, 955, x)) * smooth(790, 810, z) * (1 - smooth(895, 915, z));
      cTmp.lerp(cSub.copy(pal.slag).lerp(pal.rust, smooth(0.55, 0.8, fine) * 0.7), slagMask);

      const innerMordor = smooth(780, 880, x) * smooth(870, 930, z);
      cTmp.lerp(cSub.copy(pal.basalt).lerp(pal.ash, n), innerMordor * 0.9);
      cTmp.lerp(cSub.copy(pal.gorgoroth).lerp(pal.ash, n * 0.3), clamp(atm.ash * 1.05, 0, 1) * smooth(1060, 1180, z) * 0.85);

      const rOro = Math.hypot(x - ORODRUIN.x, z - ORODRUIN.z);
      if (rOro < ORODRUIN.baseR + 26) {
        const coneW = 1 - smooth(ORODRUIN.baseR - 8, ORODRUIN.baseR + 26, rOro);
        cSub.copy(pal.obsidian).lerp(pal.coneAsh, clamp((y - 50) / 280, 0, 1));
        if (rOro < ORODRUIN.craterR + 7) cSub.lerp(pal.rim, 1 - smooth(ORODRUIN.craterR + 1, ORODRUIN.craterR + 7, rOro));
        cTmp.lerp(cSub, coneW);
      }
      if (Math.abs(x - BARAD_DUR.x) < 92 && Math.abs(z - BARAD_DUR.z) < 80) {
        cTmp.lerp(pal.plinth, (1 - smooth(70, 92, Math.abs(x - BARAD_DUR.x))) * (1 - smooth(60, 80, Math.abs(z - BARAD_DUR.z))));
      }
      if (atm.morgul > 0.01) cTmp.lerp(cSub.copy(pal.morgulA).lerp(pal.morgulB, n), atm.morgul * 0.85);
      if (atm.marsh > 0.01) {
        cSub.copy(pal.peatA).lerp(pal.peatB, n);
        cTmp.lerp(cSub, clamp(atm.marsh * 1.15, 0, 1));
      }
      const dCir = Math.hypot(x - CIRITH_UNGOL.x, z - CIRITH_UNGOL.z);
      if (dCir < 95) cTmp.lerp(pal.cirith, (1 - smooth(55, 95, dCir)) * 0.7);

      if (z > 1640) {
        const nurnMask = smooth(1640, 1720, z);
        cSub.copy(pal.nurnA).lerp(pal.nurnB, smooth(0.35, 0.65, Math.sin(x * 0.045) * 0.5 + 0.5) * 0.6 + n * 0.4);
        cTmp.lerp(cSub, nurnMask * 0.85);
        if (inNurnenLake(x, z, 1.04) || y < nurnenLake.waterY + 1.5) {
          if (y < nurnenLake.waterY + 2.5) cTmp.lerp(pal.lakeBed, nurnMask);
        }
      }

      const fissureN = smooth(0.74, 0.86, fbmLocal(x * 0.08, z * 0.08, 2)) * smooth(1180, 1240, z);
      if (fissureN > 0) cTmp.lerp(pal.fissure, fissureN * 0.55);
      const dLava = lavaProximity(x, z);
      if (dLava < 12) cTmp.lerp(pal.lavaWarm, (1 - smooth(0, 12, dLava)) * 0.55);

      const steep = smooth(0.5, 1.6, slope);
      cTmp.lerp(pal.steepRock, steep * 0.55);
      if (slope > 0.25 && slope < 0.6) cTmp.multiplyScalar(1.04);

      const wSurf = mordorWaterAt(x, z);
      if (wSurf !== null && y < wSurf + 0.9) {
        cTmp.lerp(pal.bed, atm.marsh > 0.3 ? 0.7 : 0.25).multiplyScalar(0.72);
      } else if ((wSurf !== null && y < wSurf + 1.4) || (inNurnenLake(x, z, 1.02) && y < nurnenLake.waterY + 0.9)) {
        cTmp.lerp(pal.wetSlate, 0.45).multiplyScalar(0.78);
      }
      cTmp.multiplyScalar(0.9 + fine * 0.2);
      cTmp.toArray(colors, k * 3);
    }
  }

  const terrainGroup = new THREE.Group();
  terrainGroup.name = 'Mordor terrain chunks';
  group.add(terrainGroup);
  const chunksX = 8, chunksZ = 10;
  const splitIndices = (count, parts) => {
    const cuts = [];
    for (let i = 0; i <= parts; i++) cuts.push(Math.round((count - 1) * i / parts));
    return cuts;
  };
  const xCuts = splitIndices(nx, chunksX), zCuts = splitIndices(nz, chunksZ);
  let chunkCount = 0, terrainTriangles = 0;
  for (let cz = 0; cz < chunksZ; cz++) {
    for (let cx = 0; cx < chunksX; cx++) {
      const ixA = xCuts[cx], ixB = xCuts[cx + 1], izA = zCuts[cz], izB = zCuts[cz + 1];
      const w = ixB - ixA + 1, h = izB - izA + 1;
      const pos = new Float32Array(w * h * 3), col = new Float32Array(w * h * 3), nor = new Float32Array(w * h * 3), uv = new Float32Array(w * h * 2);
      const idxArr = [];
      let p = 0, q = 0, ii = 0;
      for (let iz = izA; iz <= izB; iz++) {
        for (let ix = ixA; ix <= ixB; ix++) {
          const gk = iz * nx + ix, lk = p / 3;
          pos[p] = X[ix]; pos[p + 1] = heights[gk]; pos[p + 2] = Z[iz];
          nor[p] = normals[gk * 3]; nor[p + 1] = normals[gk * 3 + 1]; nor[p + 2] = normals[gk * 3 + 2];
          col[p] = colors[gk * 3]; col[p + 1] = colors[gk * 3 + 1]; col[p + 2] = colors[gk * 3 + 2];
          uv[lk * 2] = X[ix] / 8; uv[lk * 2 + 1] = Z[iz] / 8;
          p += 3;
        }
      }
      let emittedQuads = 0;
      for (let iz = 0; iz < h - 1; iz++) {
        const globalZ = izA + iz;
        for (let ix = 0; ix < w - 1; ix++) {
          const globalX = ixA + ix;
          const qcx = 0.5 * (X[globalX] + X[globalX + 1]), qcz = 0.5 * (Z[globalZ] + Z[globalZ + 1]);
          if (inMinasTirithRect(qcx, qcz)) continue;
          const a = iz * w + ix, b = a + 1, c = a + w, d = c + 1;
          idxArr.push(a, c, b, b, c, d);
          emittedQuads++;
        }
      }
      void ii;
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      geo.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
      geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
      geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
      geo.setIndex(new THREE.BufferAttribute(new Uint32Array(idxArr), 1));
      geo.computeBoundingSphere();
      const mesh = new THREE.Mesh(geo, M.ground);
      mesh.name = `Mordor terrain chunk ${cz}_${cx}`;
      mesh.castShadow = false;
      mesh.receiveShadow = true;
      terrainGroup.add(mesh);
      chunkCount++;
      terrainTriangles += emittedQuads * 2;
    }
  }

  const fogMats = [];
  // 4.2 Trail ribbons
  const trailGroup = new THREE.Group();
  trailGroup.name = 'Mordor trail ribbons';
  group.add(trailGroup);
  const trailMat = new THREE.MeshStandardMaterial({ color: 0x8b775b, roughness: 0.95, map: T.rock || null, vertexColors: false });
  const darkRoadMat = new THREE.MeshStandardMaterial({ color: 0x5f5249, roughness: 0.96, map: T.rock || null, vertexColors: false });
  const trailBatch = new SpatialBatcher(trailGroup, 180);
  const routesToDraw = { ...TRAIL_ROUTES, southMeadow: SOUTH_MEADOW_APPROACH };
  for (const [routeId, pts] of Object.entries(routesToDraw)) {
    const samples = samplePolyline(pts, 2.5);
    // Gentle natural winding so aerial views show trodden paths, not ruler-straight lines.
    const phaseSeed = routeId.length * 1.73;
    for (let si = 0; si < samples.length; si++) {
      const s = samples[si];
      const fade = Math.min(1, si * 0.35, (samples.length - 1 - si) * 0.35);
      const lat = Math.sin(s.v * 2.1 + phaseSeed) * 1.35 * Math.max(0, fade);
      s.x += s.px * lat; s.z += s.pz * lat;
    }
    const isDarkRoute = routeId === 'barad' || routeId === 'doorRoad';
    const skipFn = (s0, s1) => {
      const zm = (s0.z + s1.z) * 0.5;
      if (routeId === 'main' && zm >= 1152 && zm <= 1178) return true;
      if (routeId === 'west' && zm >= 1364 && zm <= 1396) return true;
      for (const s of [s0, s1]) {
        for (const o of [-2.2, 0, 2.2]) {
          if (lavaAt(s.x + s.px * o, s.z + s.pz * o) !== null) return true;
        }
      }
      return false;
    };
    pushBatchedBlocks(trailBatch, samples, 5, [-2.2, -1.1, 0, 1.1, 2.2],
      (s, x, z) => heightLocal(x, z) + 0.07, skipFn, trailMat,
      (mid) => (isDarkRoute || mid.z > 1000) ? darkRoadMat : trailMat);
  }
  const trailBuilt = trailBatch.build({ name: 'Mordor trail surfaces' });
  for (const m of trailBuilt.meshes) { m.castShadow = false; m.receiveShadow = true; }

  // Lava flows, pools, Orodruin crater, Sammath chasm, Morgulduin.
  const lavaGroup = new THREE.Group();
  lavaGroup.name = 'Lava network';
  group.add(lavaGroup);
  const lavaMat = makeLavaMaterial(scene);
  const morgulMat = makeMorgulWaterMaterial(scene);
  fogMats.push(lavaMat, morgulMat);
  const lavaBatch = new SpatialBatcher(lavaGroup, 220);
  let lavaFlowCount = 0, morgulCount = 0;
  const flowOffsets = [-0.48, -0.24, 0, 0.24, 0.48];
  for (const flow of MORDOR_LAVA_FLOWS) {
    const isLava = flow.kind === 'lava';
    const width = isLava ? flow.width * 0.96 : flow.width;
    const offsets = flowOffsets.map(f => f * width);
    const samples = samplePolyline(flow.points, 3);
    const hFn = isLava ? (s) => s.y + 0.08 : (s) => s.y + 0.08;
    pushBatchedBlocks(lavaBatch, samples, 5, offsets, hFn, null, isLava ? lavaMat : morgulMat, null);
    if (isLava) lavaFlowCount++; else morgulCount++;
  }
  for (const p of LAVA_POOLS) {
    const g = new THREE.CircleGeometry(p.r * 0.97, 32);
    g.rotateX(-Math.PI / 2);
    lavaBatch.put(g, lavaMat, compose(p.x, p.y + 0.06, p.z), { castShadow: false, receiveShadow: false });
  }
  {
    const g = new THREE.CircleGeometry(ORODRUIN.craterR - 0.4, 40);
    g.rotateX(-Math.PI / 2);
    lavaBatch.put(g, lavaMat, compose(ORODRUIN.x, ORODRUIN.lavaY, ORODRUIN.z), { castShadow: false, receiveShadow: false });
  }
  {
    const hl = SAMMATH.chasmHalfLen - 0.15, hw = SAMMATH.chasmHalfW + 0.15;
    const corners = [[-hl, -hw], [-hl, hw], [hl, hw], [hl, -hw]].map(([uP, uI]) => [
      SAMMATH.chasmX + SAMMATH.perpX * uP + SAMMATH.inX * uI,
      SAMMATH.lavaY,
      SAMMATH.chasmZ + SAMMATH.perpZ * uP + SAMMATH.inZ * uI,
    ]);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute([
      ...corners[0], ...corners[1], ...corners[2], ...corners[0], ...corners[2], ...corners[3],
    ], 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 1, 0, 1, 1, 0, 0, 1, 1, 0, 1], 2));
    g.computeVertexNormals();
    lavaBatch.put(g, lavaMat, null, { castShadow: false, receiveShadow: false, cellKey: 'sammathChasm' });
  }
  const lavaBuilt = lavaBatch.build({ name: 'Molten lava and Morgulduin ribbons' });
  for (const m of lavaBuilt.meshes) {
    m.layers.set(2);
    m.renderOrder = 1;
    m.castShadow = false;
    m.receiveShadow = false;
  }

  // Sammath soft additive glow above chasm lava.
  const glowGeo = new THREE.PlaneGeometry(SAMMATH.chasmHalfLen * 1.6, SAMMATH.chasmHalfW * 0.85);
  glowGeo.rotateX(-Math.PI / 2);
  glowGeo.rotateY(SAMMATH.bridgeRotY);
  const sammathGlow = new THREE.Mesh(glowGeo, makeSammathGlowMaterial());
  sammathGlow.position.set(SAMMATH.chasmX, SAMMATH.lavaY + 0.55, SAMMATH.chasmZ);
  sammathGlow.layers.set(2);
  sammathGlow.renderOrder = 6;
  sammathGlow.frustumCulled = false;
  lavaGroup.add(sammathGlow);
  const glowMat = sammathGlow.material;

  // Dead Marshes pools, corpse-candles & cold mist.
  const marshGroup = new THREE.Group();
  marshGroup.name = 'Dead Marshes water & wisps';
  group.add(marshGroup);
  const marshWaterMat = makeMarshWaterMaterial(scene);
  const marshMistMat = makeMarshMistMaterial(scene);
  fogMats.push(marshWaterMat, marshMistMat);
  const marshBatch = new SpatialBatcher(marshGroup, 220);
  const mistBatch = new SpatialBatcher(marshGroup, 220);
  const marshRng = mulberry32(90210);
  for (let i = 0; i < MORDOR_MARSH_POOLS.length; i++) {
    const p = MORDOR_MARSH_POOLS[i];
    const g = new THREE.CircleGeometry(1, 36);
    g.rotateX(-Math.PI / 2);
    marshBatch.put(g, marshWaterMat, compose(p.x, p.y - 0.02, p.z, 0, 0, 0, p.rx, 1, p.rz), { castShadow: false, receiveShadow: false });
  }
  for (let i = 0; i < 22; i++) {
    const p = MORDOR_MARSH_POOLS[i % MORDOR_MARSH_POOLS.length];
    const g = new THREE.PlaneGeometry(1, 1);
    g.rotateX(-Math.PI / 2 + (marshRng() - 0.5) * 0.14);
    const sx = 42 + marshRng() * 30, sz = 34 + marshRng() * 24;
    mistBatch.put(g, marshMistMat, compose(p.x + (marshRng() - 0.5) * 14, p.y + 2.2 + (i % 3) * 1.3, p.z + (marshRng() - 0.5) * 12, marshRng() * Math.PI, 0, 0, sx, 1, sz), { castShadow: false, receiveShadow: false, cellKey: 'marshMist' });
  }
  const marshBuilt = marshBatch.build({ name: 'Dead Marshes stagnant pools' });
  for (const m of marshBuilt.meshes) {
    m.layers.set(2); m.renderOrder = 2; m.castShadow = false; m.receiveShadow = false;
  }
  const mistBuilt = mistBatch.build({ name: 'Dead Marshes cold mist sheets' });
  for (const m of mistBuilt.meshes) {
    m.layers.set(2); m.renderOrder = 6; m.castShadow = false; m.receiveShadow = false;
  }

  const candleTarget = 100;
  const candleData = [];
  for (let attempt = 0; attempt < 4000 && candleData.length < candleTarget; attempt++) {
    const p = MORDOR_MARSH_POOLS[Math.floor(marshRng() * MORDOR_MARSH_POOLS.length)];
    const a = marshRng() * Math.PI * 2, r = Math.sqrt(marshRng()) * 0.82;
    const x = p.x + Math.cos(a) * p.rx * r, z = p.z + Math.sin(a) * p.rz * r;
    if (trailClearanceAt(x, z).d <= 8) continue;
    candleData.push({ x, z, baseY: p.y + 0.7 + marshRng() * 1.1, phase: marshRng() * Math.PI * 2, s: 0.8 + marshRng() * 0.6 });
  }
  const wispGeo = new THREE.SphereGeometry(0.16, 8, 6);
  const wispMat = new THREE.MeshBasicMaterial({ color: 0xd8fff0, transparent: true, opacity: 0.88, depthWrite: false });
  const wisps = new THREE.InstancedMesh(wispGeo, wispMat, candleData.length);
  wisps.name = 'Dead Marshes corpse-candles';
  wisps.layers.set(2);
  wisps.renderOrder = 7;
  wisps.frustumCulled = false;
  marshGroup.add(wisps);
  const wispDummy = new THREE.Object3D();
  const writeCandleMatrices = (t) => {
    for (let i = 0; i < candleData.length; i++) {
      const c = candleData[i];
      wispDummy.position.set(c.x + Math.sin(t * 0.31 + c.phase) * 0.25, c.baseY + Math.sin(t * 0.9 + c.phase) * 0.22, c.z + Math.cos(t * 0.27 + c.phase) * 0.25);
      wispDummy.scale.set(c.s, c.s * 2.4, c.s);
      wispDummy.rotation.set(0, 0, 0);
      wispDummy.updateMatrix();
      wisps.setMatrixAt(i, wispDummy.matrix);
    }
    wisps.instanceMatrix.needsUpdate = true;
  };
  writeCandleMatrices(0);
  wisps.visible = false;

  // 4.4 Orodruin eruption plume
  const plumeGroup = new THREE.Group();
  plumeGroup.name = 'Mordor plume and ash';
  group.add(plumeGroup);
  const plumeCount = 52;
  const pPos = new Float32Array(plumeCount * 4 * 3), pCorner = new Float32Array(plumeCount * 4 * 2);
  const pFrac = new Float32Array(plumeCount * 4), pSeed = new Float32Array(plumeCount * 4), pIdx = [];
  const corners4 = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
  const plumeRng = mulberry32(77713);
  for (let i = 0; i < plumeCount; i++) {
    const frac = i / plumeCount, seed = plumeRng();
    for (let c = 0; c < 4; c++) {
      const vi = i * 4 + c;
      pPos[vi * 3] = ORODRUIN.x; pPos[vi * 3 + 1] = ORODRUIN.lavaY; pPos[vi * 3 + 2] = ORODRUIN.z;
      pCorner[vi * 2] = corners4[c][0]; pCorner[vi * 2 + 1] = corners4[c][1];
      pFrac[vi] = frac; pSeed[vi] = seed;
    }
    const b = i * 4;
    pIdx.push(b, b + 1, b + 2, b, b + 2, b + 3);
  }
  const plumeGeo = new THREE.BufferGeometry();
  plumeGeo.setAttribute('position', new THREE.BufferAttribute(pPos, 3));
  plumeGeo.setAttribute('aCorner', new THREE.BufferAttribute(pCorner, 2));
  plumeGeo.setAttribute('aFrac', new THREE.BufferAttribute(pFrac, 1));
  plumeGeo.setAttribute('aSeed', new THREE.BufferAttribute(pSeed, 1));
  plumeGeo.setIndex(pIdx);
  const plumeMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.NormalBlending,
    uniforms: {
      uTime: { value: 0 },
      uCenter: { value: new THREE.Vector3(ORODRUIN.x, ORODRUIN.lavaY, ORODRUIN.z) },
      uBaseY: { value: 334 },
      uSpan: { value: 355 },
      uOpacity: { value: 0.95 },
      ...makeFogUniforms(scene),
    },
    vertexShader: /* glsl */`
      attribute vec2 aCorner;
      attribute float aFrac;
      attribute float aSeed;
      uniform float uTime;
      uniform vec3 uCenter;
      uniform float uBaseY;
      uniform float uSpan;
      varying vec2 vUv;
      varying float vFrac;
      varying float vSeed;
      varying float vViewDist;
      varying float vAlphaEnv;
      void main() {
        float h = fract(aFrac + uTime * 0.0075);
        vAlphaEnv = smoothstep(0.0, 0.018, h) * (1.0 - smoothstep(0.68, 1.0, h));
        vec2 lean = vec2(-165.0, -65.0) * pow(h, 1.15);
        vec2 staticSpread = vec2(sin(aSeed * 37.0), cos(aSeed * 53.0)) * (8.0 + 32.0 * h);
        vec2 swirl = vec2(sin(h * 11.0 + uTime * 0.11 + aSeed * 6.283), cos(h * 9.0 + aSeed * 6.283)) * (5.0 + 14.0 * h);
        vec3 worldCenter = vec3(uCenter.x + lean.x + swirl.x + staticSpread.x, uBaseY + h * uSpan, uCenter.z + lean.y + swirl.y + staticSpread.y);
        float size = mix(54.0, 112.0, pow(h, 0.8));
        float anvil = 1.0 + smoothstep(0.5, 1.0, h) * 0.38;
        float rot = aSeed * 6.2831853 + h * 1.2 + uTime * 0.02;
        float cr = cos(rot), sr = sin(rot);
        vec2 rc = vec2(aCorner.x * cr - aCorner.y * sr, aCorner.x * sr + aCorner.y * cr);
        vec4 mv = modelViewMatrix * vec4(worldCenter, 1.0);
        mv.xy += vec2(rc.x * size * anvil, rc.y * size * 0.74);
        vUv = aCorner * 0.5 + 0.5;
        vFrac = h;
        vSeed = aSeed;
        vViewDist = -mv.z;
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: /* glsl */`
      precision highp float;
      varying vec2 vUv;
      varying float vFrac;
      varying float vSeed;
      varying float vViewDist;
      varying float vAlphaEnv;
      uniform float uOpacity;
      ${FOG_UNIFORMS_GLSL}
      void main() {
        float r = length(vUv - 0.5) * 2.0;
        float puff = sin(vUv.x * 9.0 + vSeed * 5.0) * cos(vUv.y * 8.0 - vSeed * 3.0) * 0.5
                   + sin((vUv.x + vUv.y) * 14.0 + vSeed * 11.0) * 0.28
                   + cos(vUv.x * 23.0 - vUv.y * 19.0 + vSeed * 7.0) * 0.16;
        float rEdge = r + puff * 0.10;
        float softBody = 1.0 - smoothstep(0.38, 0.86, rEdge);
        float a = softBody * uOpacity * vAlphaEnv * 0.34 * smoothstep(120.0, 280.0, vViewDist);
        if (a < 0.003) discard;
        vec3 cSrgb = mix(vec3(0.27, 0.18, 0.15), vec3(0.23, 0.21, 0.23), smoothstep(0.0, 0.28, vFrac));
        cSrgb *= 0.82 + 0.36 * clamp(puff + 0.5, 0.0, 1.0);
        float fireGlow = (1.0 - smoothstep(0.03, 0.32, vFrac)) * (0.78 + 0.32 * clamp(puff + 0.5, 0.0, 1.0));
        cSrgb = mix(cSrgb, vec3(1.0, 0.42, 0.08), clamp(fireGlow * 1.05, 0.0, 0.97));
        float topLit = smoothstep(0.42, 0.92, vUv.y) * 0.48 * (1.0 - fireGlow) * (1.0 - vFrac * 0.35);
        cSrgb = mix(cSrgb, cSrgb * 1.85 + vec3(0.055, 0.045, 0.05), topLit);
        float rim = smoothstep(0.30, 0.85, vUv.x) * 0.09 * (1.0 - vFrac * 0.5);
        cSrgb += vec3(0.26, 0.08, 0.03) * rim;
        vec3 cLin = pow(max(cSrgb, vec3(0.0)), vec3(2.2));
        gl_FragColor = vec4(applyLinearFog(cLin, vViewDist, 0.18), a);
      }
    `,
  });
  fogMats.push(plumeMat);
  const plume = new THREE.Mesh(plumeGeo, plumeMat);
  plume.name = 'Mount Doom eruption plume';
  plume.layers.set(2);
  plume.renderOrder = 5;
  plume.frustumCulled = false;
  plumeGroup.add(plume);

  // 4.3 Ash & ember Points around camera.
  function makeParticleSystem(count, box, seedBase, isEmber) {
    const rng = mulberry32(seedBase);
    const pos = new Float32Array(count * 3), seed = new Float32Array(count), size = new Float32Array(count);
    for (let i = 0; i < count; i++) {
      pos[i * 3] = rng() * box[0]; pos[i * 3 + 1] = rng() * box[1]; pos[i * 3 + 2] = rng() * box[2];
      seed[i] = rng(); size[i] = 0.6 + rng() * 0.8;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('aSeed', new THREE.BufferAttribute(seed, 1));
    geo.setAttribute('aSize', new THREE.BufferAttribute(size, 1));
    const mat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: isEmber ? THREE.AdditiveBlending : THREE.NormalBlending,
      uniforms: {
        uTime: { value: 0 },
        uCenter: { value: new THREE.Vector3() },
        uOpacity: { value: 0 },
        uBox: { value: new THREE.Vector3(box[0], box[1], box[2]) },
      },
      vertexShader: isEmber ? /* glsl */`
        attribute float aSeed;
        attribute float aSize;
        uniform float uTime;
        uniform vec3 uCenter;
        uniform vec3 uBox;
        varying float vSeed;
        void main() {
          vec3 drift = vec3(sin(uTime * 1.2 + aSeed * 31.0) * 4.5, uTime * (3.5 + aSeed * 4.0), cos(uTime * 1.05 + aSeed * 23.0) * 4.5);
          vec3 rel = mod(position + drift, uBox) - 0.5 * uBox;
          vec4 mv = modelViewMatrix * vec4(uCenter + rel, 1.0);
          vSeed = aSeed;
          gl_PointSize = clamp(aSize * (260.0 / max(1.0, -mv.z)), 1.2, 11.0);
          gl_Position = projectionMatrix * mv;
        }
      ` : /* glsl */`
        attribute float aSeed;
        attribute float aSize;
        uniform float uTime;
        uniform vec3 uCenter;
        uniform vec3 uBox;
        varying float vSeed;
        void main() {
          vec3 drift = vec3(uTime * 1.6 + sin(uTime * 0.4 + position.y) * 1.2, -uTime * (2.2 + aSeed * 1.5), uTime * 2.1);
          vec3 rel = mod(position + drift, uBox) - 0.5 * uBox;
          vec4 mv = modelViewMatrix * vec4(uCenter + rel, 1.0);
          vSeed = aSeed;
          gl_PointSize = clamp(aSize * (260.0 / max(1.0, -mv.z)), 1.2, 11.0);
          gl_Position = projectionMatrix * mv;
        }
      `,
      fragmentShader: isEmber ? /* glsl */`
        precision highp float;
        varying float vSeed;
        uniform float uOpacity;
        void main() {
          float a = smoothstep(0.5, 0.12, length(gl_PointCoord - 0.5)) * uOpacity;
          if (a < 0.01) discard;
          vec3 c = mix(vec3(1.0, 0.22, 0.03), vec3(1.0, 0.62, 0.12), vSeed);
          gl_FragColor = vec4(c, a);
        }
      ` : /* glsl */`
        precision highp float;
        varying float vSeed;
        uniform float uOpacity;
        void main() {
          float a = smoothstep(0.5, 0.15, length(gl_PointCoord - 0.5)) * uOpacity;
          if (a < 0.01) discard;
          vec3 c = mix(vec3(0.12, 0.10, 0.09), vec3(0.32, 0.30, 0.29), step(0.55, vSeed));
          gl_FragColor = vec4(c, a);
        }
      `,
    });
    const points = new THREE.Points(geo, mat);
    points.layers.set(2);
    points.renderOrder = isEmber ? 9 : 8;
    points.frustumCulled = false;
    points.visible = false;
    plumeGroup.add(points);
    return { points, mat };
  }
  const ashParticles = makeParticleSystem(1100, [220, 110, 220], 5511, false);
  const emberParticles = makeParticleSystem(360, [180, 80, 180], 8842, true);

  // 4.5 Instanced crags, boulders, slag, dead trees & transition pines.
  const rockMap = T.cliffRock || T.rock || M.rock?.map || null;
  const cragMat = applyRockTriplanar(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.92, map: rockMap }), { scale: 0.09, strength: 0.85 });
  const boulderMat = applyRockTriplanar(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.94, map: rockMap }), { scale: 0.12, strength: 0.85 });
  const deadTreeMat = new THREE.MeshStandardMaterial({ color: 0x6e5b49, roughness: 0.95, map: T.bark || null });
  const pineMat = new THREE.MeshStandardMaterial({ color: 0xffffff, vertexColors: true, roughness: 0.9, map: T.pine || null });
  const partDefs = {
    crag0: { geometry: makeCragGeometry(3.1, 1.0), material: cragMat, maxViewDistance: 2800, castShadow: true, receiveShadow: true },
    crag1: { geometry: makeCragGeometry(7.7, 1.15), material: cragMat, maxViewDistance: 2800, castShadow: true, receiveShadow: true },
    crag2: { geometry: makeCragGeometry(12.3, 0.9), material: cragMat, maxViewDistance: 2800, castShadow: true, receiveShadow: true },
    boulder0: { geometry: makeBoulderGeometry(4.2), material: boulderMat, maxViewDistance: 900, castShadow: false, receiveShadow: true },
    boulder1: { geometry: makeBoulderGeometry(9.8), material: boulderMat, maxViewDistance: 900, castShadow: false, receiveShadow: true },
    boulderFlank0: { geometry: makeBoulderGeometry(15.4), material: boulderMat, maxViewDistance: 1400, castShadow: false, receiveShadow: true },
    boulderFlank1: { geometry: makeBoulderGeometry(21.6), material: boulderMat, maxViewDistance: 1400, castShadow: false, receiveShadow: true },
    slag0: { geometry: makeSlagGeometry(5.5), material: boulderMat, maxViewDistance: 900, castShadow: false, receiveShadow: true },
    slag1: { geometry: makeSlagGeometry(13.2), material: boulderMat, maxViewDistance: 900, castShadow: false, receiveShadow: true },
    deadTree: { geometry: makeDeadTreeGeometry(), material: deadTreeMat, maxViewDistance: 1400, castShadow: true, receiveShadow: true },
    pine: { geometry: makePineGeometry(), material: pineMat, maxViewDistance: 2200, castShadow: true, receiveShadow: true },
  };

  const items = [];
  const rng = mulberry32(3141592);
  const statsCounts = { crags: 0, boulders: 0, slagMounds: 0, deadTrees: 0, pines: 0, rockColliders: 0, treeColliders: 0 };
  const pick = (arr) => arr[Math.floor(rng() * arr.length) % arr.length];

  // Emyn Muil knife crags
  let tries = 0;
  while (statsCounts.crags < 850 && tries++ < 6000) {
    const x = 368 + rng() * (520 - 368), z = 402 + rng() * (552 - 402);
    const sx = 3 + rng() * 5, sy = 7 + rng() * 19, sz = 2.5 + rng() * 4;
    if (!isClearForMordorProp(x, z, 10, sy)) continue;
    const ry = rng() * Math.PI * 2;
    const groundY = heightLocal(x, z);
    items.push({ part: `crag${Math.floor(rng() * 3)}`, x, y: groundY - 1.4, z, ry, rx: (rng() - 0.5) * 0.3, rz: (rng() - 0.5) * 0.3, sx, sy, sz, color: pick([0x8b949b, 0xa6aeb4, 0x788188, 0x969da3]) });
    if (sy > 6 && inPlayableUnion(x, z)) {
      physics.addRockBox(x, groundY - 2, z, sx * 0.8, sy * 0.85, sz * 0.8, ry);
      statsCounts.rockColliders++;
    }
    statsCounts.crags++;
  }

  // Brown Lands ochre boulders
  tries = 0;
  while (statsCounts.boulders < 380 && tries++ < 8000) {
    const x = 275 + rng() * 120, z = 280 + rng() * 135;
    if (!isClearForMordorProp(x, z, 8.5)) continue;
    const s = 0.65 + rng() * 1.6, sx = s * (0.9 + rng() * 0.3), sy = s * (0.8 + rng() * 0.4), sz = s;
    const ry = rng() * Math.PI * 2, groundY = heightLocal(x, z);
    items.push({ part: `boulder${Math.floor(rng() * 2)}`, x, y: groundY - sy * 0.25, z, ry, sx, sy, sz, color: pick([0xb59570, 0x9d805f, 0xc0a178, 0x8d7355]) });
    if (Math.max(sx, sy, sz) * 2 > 2.4) {
      physics.addRockBox(x, groundY - 0.4, z, sx * 0.8, sy * 0.9, sz * 0.8, ry);
      statsCounts.rockColliders++;
    }
    statsCounts.boulders++;
  }

  // Dead leafless trees in Brown Lands margins
  tries = 0;
  while (statsCounts.deadTrees < 420 && tries++ < 9000) {
    const x = 275 + rng() * 140, z = 275 + rng() * 150;
    if (trailClearanceAt(x, z).d <= 12) continue;
    if (!isClearForMordorProp(x, z, 12, 8)) continue;
    const s = 0.9 + rng() * 0.6, groundY = heightLocal(x, z);
    items.push({ part: 'deadTree', x, y: groundY - 0.12, z, ry: rng() * Math.PI * 2, rx: (rng() - 0.5) * 0.1, rz: (rng() - 0.5) * 0.1, sx: s, sy: s, sz: s, color: pick([0xd8c8b4, 0xbba892, 0xc8b9a6]) });
    statsCounts.deadTrees++;
  }

  // Slag-hills slag mounds & boulders + Morannon flanks
  tries = 0;
  while (statsCounts.slagMounds < 380 && tries++ < 8000) {
    const x = 805 + rng() * 140, z = 795 + rng() * 110;
    if (!isClearForMordorProp(x, z, 10)) continue;
    const sx = 2.2 + rng() * 4.5, sy = 2 + rng() * 4, sz = 2 + rng() * 4.5, ry = rng() * Math.PI * 2;
    const groundY = heightLocal(x, z);
    items.push({ part: `slag${Math.floor(rng() * 2)}`, x, y: groundY - 0.4, z, ry, sx, sy, sz, color: pick([0x5c4f4b, 0x6e5b53, 0x4d4341, 0x7a5444]) });
    if (Math.max(sx, sz) > 4) {
      physics.addRockBox(x, groundY - 0.3, z, sx * 0.8, sy * 0.8, sz * 0.8, ry);
      statsCounts.rockColliders++;
    }
    statsCounts.slagMounds++;
  }
  let slagBoulders = 0;
  tries = 0;
  while (slagBoulders < 250 && tries++ < 7000) {
    const x = 815 + rng() * 290, z = 840 + rng() * 65;
    if (trailClearanceAt(x, z).d <= 12 || !isClearForMordorProp(x, z, 10)) continue;
    const sx = 0.9 + rng() * 1.8, sy = 0.8 + rng() * 1.5, sz = 0.9 + rng() * 1.8, ry = rng() * Math.PI * 2;
    items.push({ part: `boulder${Math.floor(rng() * 2)}`, x, y: heightLocal(x, z) - 0.25, z, ry, sx, sy, sz, color: pick([0x6b5a54, 0x7c5c4a, 0x584d4a]) });
    slagBoulders++;
  }

  // Gorgoroth obsidian shards & basalt boulders
  tries = 0;
  const gorgTarget = 950;
  let gorgPlaced = 0;
  while (gorgPlaced < gorgTarget && tries++ < 16000) {
    const x = 965 + rng() * (1500 - 965), z = 1160 + rng() * (1660 - 1160);
    if (Math.hypot(x - ORODRUIN.x, z - ORODRUIN.z) <= 212) continue;
    const sy = 1.5 + rng() * 6.5;
    if (!isClearForMordorProp(x, z, 11, sy)) continue;
    const sx = 1.2 + rng() * 4.5, sz = 1.2 + rng() * 4.5, ry = rng() * Math.PI * 2;
    const groundY = heightLocal(x, z);
    items.push({ part: rng() < 0.4 ? `crag${Math.floor(rng() * 3)}` : `boulder${Math.floor(rng() * 2)}`, x, y: groundY - 0.5, z, ry, rx: (rng() - 0.5) * 0.24, rz: (rng() - 0.5) * 0.24, sx, sy, sz, color: rng() < 0.15 ? 0x9c6849 : pick([0x65585b, 0x7d6c65, 0x575055, 0x6f615c]) });
    if (sy > 2.5 && inPlayableUnion(x, z)) {
      physics.addRockBox(x, groundY - 1, z, sx * 0.8, sy * 0.8, sz * 0.8, ry);
      statsCounts.rockColliders++;
    }
    gorgPlaced++;
  }

  // Orodruin flank volcanic boulders & scoria
  tries = 0;
  let flankPlaced = 0;
  while (flankPlaced < 350 && tries++ < 8000) {
    const ang = rng() * Math.PI * 2, r = 155 + rng() * 67;
    const x = ORODRUIN.x + Math.cos(ang) * r, z = ORODRUIN.z + Math.sin(ang) * r;
    if (distToPolylineXZ(x, z, DOOR_CAUSEWAY_PTS) <= 14) continue;
    if (!isClearForMordorProp(x, z, 12)) continue;
    const sx = 0.8 + rng() * 1.8, sy = 0.7 + rng() * 1.6, sz = 0.8 + rng() * 1.8, ry = rng() * Math.PI * 2;
    items.push({ part: `boulderFlank${Math.floor(rng() * 2)}`, x, y: heightLocal(x, z) - 0.2, z, ry, sx, sy, sz, color: pick([0x5a4e52, 0x6e5d59, 0x4c4348]) });
    flankPlaced++;
  }

  // Misty Saddle transition pines
  tries = 0;
  while (statsCounts.pines < 850 && tries++ < 12000) {
    const x = 60 + rng() * 210, z = 60 + rng() * 215;
    if (mordorRectWeight(x, z) <= 0.25) continue;
    const groundY = heightLocal(x, z);
    if (mordorLandUse(x, z) !== 'green' && !(groundY < 95 && z < 250)) continue;
    const dTrail = trailClearanceAt(x, z).d;
    if (dTrail <= 12) continue;
    if (!isClearForMordorProp(x, z, 12, 12)) continue;
    const s = 0.85 + rng() * 0.65;
    items.push({ part: 'pine', x, y: groundY - 0.15, z, ry: rng() * Math.PI * 2, sx: s, sy: s, sz: s, color: pick([0xcfe0c4, 0xb5cba8, 0x9fb894, 0xd6e2cb]) });
    if (dTrail >= 12 && dTrail <= 35) {
      physics.addCylinder(x, z, 0.28, groundY, groundY + 6);
      statsCounts.treeColliders++;
    }
    statsCounts.pines++;
  }

  // Serrated basalt crag spires along mountain ridges and outer volcano flanks (breaks smooth cone silhouettes).
  partDefs.shard0 = { geometry: makeCragGeometry(31.7, 1.55), material: cragMat, maxViewDistance: 3600, castShadow: false, receiveShadow: true };
  partDefs.shard1 = { geometry: makeCragGeometry(44.2, 1.8), material: cragMat, maxViewDistance: 3600, castShadow: false, receiveShadow: true };
  let shardsPlaced = 0, shardTries = 0;
  while (shardsPlaced < 560 && shardTries++ < 12000) {
    const band = shardsPlaced % 4;
    let x, z;
    if (band === 0) { x = 1075 + rng() * 590; z = 845 + rng() * 40; }
    else if (band === 1) { x = 812 + rng() * 44; z = 890 + rng() * 700; }
    else if (band === 2) { x = 840 + rng() * 700; z = 1685 + rng() * 45; if (x > 1180 && x < 1380) continue; }
    else {
      const ang = rng() * Math.PI * 2, r = 118 + rng() * 76;
      x = ORODRUIN.x + Math.cos(ang) * r; z = ORODRUIN.z + Math.sin(ang) * r;
      // Keep Sammath door and tunnel excavation sector clear.
      if (x > 1128 && z < 1392) continue;
      if (distToPolylineXZ(x, z, DOOR_CAUSEWAY_PTS) < 18) continue;
    }
    const sy = 12 + rng() * 19, sx = 5.5 + rng() * 6, sz = 5 + rng() * 5;
    if (!isClearForMordorProp(x, z, 14, sy * 1.8)) continue;
    if (z > 1668 && z < 2080 && Math.abs(x - 1282) < 115) continue;
    const groundY = heightLocal(x, z), ry = rng() * Math.PI * 2;
    items.push({ part: `shard${shardsPlaced % 2}`, x, y: groundY - sy * 0.22, z, ry, rx: (rng() - 0.5) * 0.26, rz: (rng() - 0.5) * 0.26, sx, sy, sz, color: pick([0x6f717c, 0x82848f, 0x5f616c, 0x8c8e98]) });
    shardsPlaced++;
  }
  statsCounts.mountainShards = shardsPlaced;

  const propsGroup = new THREE.Group();
  propsGroup.name = 'Mordor instanced crags & flora';
  group.add(propsGroup);
  const instBuilt = buildInstancedBuckets(propsGroup, partDefs, items, { cellSize: 200 });
  for (const m of instBuilt.meshes) m.userData.category = 'mordorProps';

  const stats = {
    nx, nz,
    gridVertices: nx * nz,
    chunkCount,
    terrainTriangles,
    lavaFlows: lavaFlowCount,
    morgulduinFlows: morgulCount,
    lavaPools: LAVA_POOLS.length + 1,
    marshPools: MORDOR_MARSH_POOLS.length,
    corpseCandles: candleData.length,
    crags: statsCounts.crags,
    boulders: statsCounts.boulders + slagBoulders + flankPlaced,
    slagMounds: statsCounts.slagMounds,
    deadTrees: statsCounts.deadTrees,
    pines: statsCounts.pines,
    mountainShards: statsCounts.mountainShards || 0,
    rockColliders: statsCounts.rockColliders,
    treeColliders: statsCounts.treeColliders,
    batchMeshes: trailBuilt.meshes.length + lavaBuilt.meshes.length + marshBuilt.meshes.length + mistBuilt.meshes.length,
    instancedMeshes: instBuilt.meshes.length,
    instancedInstances: instBuilt.count,
  };

  function update(t, dt, cameraPos, ashWeight) {
    lavaMat.uniforms.uTime.value = t;
    morgulMat.uniforms.uTime.value = t;
    marshWaterMat.uniforms.uTime.value = t;
    marshMistMat.uniforms.uTime.value = t;
    plumeMat.uniforms.uTime.value = t;
    glowMat.uniforms.uTime.value = t;
    ashParticles.mat.uniforms.uTime.value = t;
    emberParticles.mat.uniforms.uTime.value = t;

    const fog = scene.fog;
    if (fog) {
      for (let i = 0; i < fogMats.length; i++) {
        const u = fogMats[i].uniforms;
        u.uFogColor.value.copy(fog.color);
        if (fog.near !== undefined) u.uFogNear.value = fog.near;
        if (fog.far !== undefined) u.uFogFar.value = fog.far;
      }
    }

    if (cameraPos) {
      const atm = mordorAtmosphere(cameraPos.x, cameraPos.z);
      const aw = ashWeight !== undefined && ashWeight !== null ? ashWeight : atm.ash;
      ashParticles.mat.uniforms.uCenter.value.copy(cameraPos);
      emberParticles.mat.uniforms.uCenter.value.copy(cameraPos);
      ashParticles.mat.uniforms.uOpacity.value = clamp(aw * 0.95, 0, 1);
      emberParticles.mat.uniforms.uOpacity.value = clamp(aw * 1.1, 0, 1);
      ashParticles.points.visible = ashParticles.mat.uniforms.uOpacity.value > 0.02;
      emberParticles.points.visible = emberParticles.mat.uniforms.uOpacity.value > 0.02;

      wisps.visible = Math.hypot(cameraPos.x - 605, cameraPos.z - 640) < 680 || atm.marsh > 0.02;
      if (wisps.visible) writeCandleMatrices(t);
    }
  }

  return { group, sampler, stats, update };
}
