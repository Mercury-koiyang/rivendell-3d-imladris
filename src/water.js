import * as THREE from 'three';
import { WATER_GRAPH, riverCenterZ, riverHalfWidth, riverWaterY, streamChannelSpan, streamWaterY } from './watercourses.js';

const clamp01Num = (v) => Math.max(0, Math.min(1, v));

const GLSL_NOISE = /* glsl */`
  float hash21(vec2 p) {
    p = fract(p * vec2(123.34, 456.21));
    p += dot(p, p + 45.32);
    return fract(p.x * p.y);
  }
  float vnoise(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash21(i), hash21(i + vec2(1.0, 0.0)), u.x),
               mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), u.x), u.y);
  }
`;

const FOG_GLSL = /* glsl */`
  uniform vec3 uFogColor;
  uniform float uFogNear;
  uniform float uFogFar;
  vec3 applyWaterFog(vec3 linearCol, float depth) {
    float f = smoothstep(uFogNear, uFogFar, depth) * 0.9;
    return mix(linearCol, uFogColor, f);
  }
`;

function makeFlowMaterial(kind, length, width, flow, seed, scene) {
  const isRiver = kind === 'river';
  const fog = scene.fog;
  return new THREE.ShaderMaterial({
    side: THREE.DoubleSide,
    transparent: false,
    uniforms: {
      uTime: { value: 0 },
      uLength: { value: Math.max(1, length) },
      uWidth: { value: width },
      uFlow: { value: flow || 1 },
      uSeed: { value: seed },
      uRiver: { value: isRiver ? 1 : 0 },
      uFogColor: { value: (fog && fog.color) ? fog.color.clone() : new THREE.Color(0xb9c9c7) },
      uFogNear: { value: fog && fog.near !== undefined ? fog.near : 260 },
      uFogFar: { value: fog && fog.far !== undefined ? fog.far : 3400 },
    },
    vertexShader: /* glsl */`
      varying vec2 vUv;
      varying float vFogDepth;
      uniform float uTime;
      uniform float uRiver;
      void main() {
        vUv = uv;
        vec4 wp = modelMatrix * vec4(position, 1.0);
        float wave = sin(wp.x * 0.85 + uTime * 2.1) * 0.022 + cos(wp.z * 1.15 - uTime * 1.7) * 0.018;
        wp.y += wave * (uRiver > 0.5 ? 1.0 : 0.7);
        vFogDepth = -(viewMatrix * wp).z;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */`
      precision highp float;
      varying vec2 vUv;
      varying float vFogDepth;
      uniform float uTime;
      uniform float uLength;
      uniform float uFlow;
      uniform float uSeed;
      uniform float uRiver;
      ${GLSL_NOISE}
      ${FOG_GLSL}
      void main() {
        float s = vUv.y * uLength;
        float speed = (uRiver > 0.5 ? 3.2 : 2.4) + min(uFlow, 8.0) * 0.35;
        float u = vUv.x;
        float n1 = vnoise(vec2(u * (uRiver > 0.5 ? 7.0 : 5.0) + uSeed, (s - uTime * speed) * (uRiver > 0.5 ? 0.35 : 0.85)));
        float n2 = vnoise(vec2(u * 22.0 + uSeed * 2.7, (s - uTime * speed * 1.65) * 1.4));
        float streak = smoothstep(0.76, 0.96, n1 * 0.55 + n2 * 0.45);
        float threads = pow(abs(sin(u * 37.699 + n1 * 2.4)), 18.0) * (0.4 + 0.6 * n2);

        vec3 deep = mix(vec3(0.07, 0.20, 0.24), vec3(0.06, 0.18, 0.23), uRiver);
        vec3 mid = mix(vec3(0.15, 0.35, 0.38), vec3(0.12, 0.31, 0.35), uRiver);
        vec3 c = mix(deep, mid, clamp(n1 * 0.7 + n2 * 0.3, 0.0, 1.0));
        c = mix(c, vec3(0.68, 0.82, 0.83), threads * (uRiver > 0.5 ? 0.12 : 0.20));

        float side = abs(u - 0.5) * 2.0;
        float bankFoam = smoothstep(0.80, 1.0, side) * smoothstep(0.45, 0.8, n2) * (uRiver > 0.5 ? 0.28 : 0.45);
        float foam = clamp(streak * (uRiver > 0.5 ? 0.24 : 0.48) + bankFoam, 0.0, 0.68);
        c = mix(c, vec3(0.89, 0.95, 0.93), foam);
        gl_FragColor = vec4(applyWaterFog(pow(max(c, vec3(0.0)), vec3(2.2)), vFogDepth), 1.0);
      }
    `,
  });
}

function makeFallMaterial(length, width, flow, seed, scene) {
  const fog = scene.fog;
  return new THREE.ShaderMaterial({
    side: THREE.DoubleSide,
    transparent: true,
    depthWrite: false,
    uniforms: {
      uTime: { value: 0 },
      uLength: { value: Math.max(1, length) },
      uWidth: { value: width },
      uFlow: { value: flow || 1 },
      uSeed: { value: seed },
      uFogColor: { value: (fog && fog.color) ? fog.color.clone() : new THREE.Color(0xb9c9c7) },
      uFogNear: { value: fog && fog.near !== undefined ? fog.near : 260 },
      uFogFar: { value: fog && fog.far !== undefined ? fog.far : 3400 },
    },
    vertexShader: /* glsl */`
      varying vec2 vUv;
      varying float vFogDepth;
      uniform float uTime;
      void main() {
        vUv = uv;
        vec4 wp = modelMatrix * vec4(position, 1.0);
        float freeT = uv.y * (1.0 - uv.y) * 4.0;
        wp.x += sin(uTime * 5.2 + uv.y * 19.0 + position.z * 0.35) * 0.16 * freeT;
        wp.z += cos(uTime * 4.6 + uv.y * 17.0 + position.x * 0.31) * 0.14 * freeT;
        vFogDepth = -(viewMatrix * wp).z;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */`
      precision highp float;
      varying vec2 vUv;
      varying float vFogDepth;
      uniform float uTime;
      uniform float uLength;
      uniform float uFlow;
      uniform float uSeed;
      ${GLSL_NOISE}
      ${FOG_GLSL}
      void main() {
        float s = vUv.y * uLength;
        float u = vUv.x;
        float speed = 15.0 + min(uFlow, 7.0) * 1.1;

        float edgeN = vnoise(vec2(u * 13.0 + uSeed, s * 0.45 - uTime * 9.0));
        float edgeDist = min(u, 1.0 - u);
        float feather = smoothstep(0.015 + edgeN * 0.09, 0.15 + edgeN * 0.14, edgeDist);

        float n1 = vnoise(vec2(u * 8.0 + uSeed * 1.7, s * 0.16 - uTime * speed * 0.35));
        float n2 = vnoise(vec2(u * 27.0 + uSeed * 3.1, s * 0.42 - uTime * speed * 0.75));
        float fine = vnoise(vec2(u * 78.0 + uSeed, s * 0.25 - uTime * speed * 1.15));

        float body = smoothstep(0.24, 0.74, n1 * 0.52 + n2 * 0.48);
        float threads = pow(abs(sin(u * 126.0 + n2 * 4.0)), 10.0) * (0.35 + 0.65 * fine);

        vec3 shadeWater = vec3(0.22, 0.40, 0.47);
        vec3 midWater = vec3(0.52, 0.71, 0.75);
        vec3 foamWater = vec3(0.91, 0.96, 0.95);
        vec3 c = mix(shadeWater, midWater, body);
        c = mix(c, foamWater, clamp(threads * 0.6 + smoothstep(0.64, 0.93, n2) * 0.62, 0.0, 1.0));

        float topFade = mix(0.78, 1.0, smoothstep(0.0, 0.04, vUv.y));
        float baseFroth = smoothstep(0.88, 1.0, vUv.y) * (0.35 + 0.65 * fine);
        c = mix(c, foamWater, baseFroth * 0.5);

        float alpha = feather * topFade * mix(0.14, 0.88, body) * (0.78 + 0.22 * fine);
        alpha = clamp(alpha + baseFroth * feather * 0.22, 0.0, 0.94);
        if (alpha < 0.02) discard;
        gl_FragColor = vec4(applyWaterFog(pow(max(c, vec3(0.0)), vec3(2.2)), vFogDepth), alpha);
      }
    `,
  });
}

function makePoolMaterial(radius, depthScale, seed, scene) {
  const fog = scene.fog;
  return new THREE.ShaderMaterial({
    side: THREE.DoubleSide,
    transparent: false,
    uniforms: {
      uTime: { value: 0 },
      uRadius: { value: radius },
      uDepth: { value: depthScale },
      uSeed: { value: seed },
      uFogColor: { value: (fog && fog.color) ? fog.color.clone() : new THREE.Color(0xb9c9c7) },
      uFogNear: { value: fog && fog.near !== undefined ? fog.near : 260 },
      uFogFar: { value: fog && fog.far !== undefined ? fog.far : 3400 },
    },
    vertexShader: /* glsl */`
      varying vec2 vP;
      varying vec2 vLocalXZ;
      varying float vFogDepth;
      uniform float uTime;
      void main() {
        vP = uv;
        vLocalXZ = position.xz;
        vec4 wp = modelMatrix * vec4(position, 1.0);
        float r = length(uv);
        wp.y += sin(r * 14.0 - uTime * 4.2) * 0.02 * exp(-r * 2.0);
        vFogDepth = -(viewMatrix * wp).z;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */`
      precision highp float;
      varying vec2 vP;
      varying vec2 vLocalXZ;
      varying float vFogDepth;
      uniform float uTime;
      uniform float uRadius;
      uniform float uDepth;
      uniform float uSeed;
      ${GLSL_NOISE}
      ${FOG_GLSL}
      void main() {
        float r = length(vP);
        float ang = atan(vP.y, vP.x);
        float rip = sin(r * uRadius * 2.8 - uTime * 6.0 + vnoise(vLocalXZ * 0.5) * 2.0) * 0.5 + 0.5;
        float n = vnoise(vLocalXZ * 0.45 + vec2(uTime * 0.35, -uTime * 0.28) + uSeed);
        float n2 = vnoise(vLocalXZ * 1.3 - vec2(uTime * 1.1, uTime * 0.7));

        vec3 deepCol = mix(vec3(0.05, 0.15, 0.19), vec3(0.04, 0.12, 0.16), clamp(uDepth, 0.0, 1.0));
        vec3 midCol = vec3(0.12, 0.31, 0.35);
        vec3 c = mix(deepCol, midCol, n * 0.45 + rip * 0.2 * exp(-r * 2.2));

        float impactR = 0.20 + uDepth * 0.08;
        float collar = 1.0 - smoothstep(impactR * 0.35, impactR + 0.18, r + (n - 0.5) * 0.08);
        float ringFoam = smoothstep(0.7, 0.95, rip) * exp(-r * 4.0) * (0.35 + 0.65 * n2);
        float filaments = smoothstep(0.8, 0.96, vnoise(vec2(ang * 3.0 + n, r * 11.0 - uTime * 1.8))) * exp(-r * 2.0) * 0.4;
        float rimFoam = smoothstep(0.91, 1.0, r) * n2 * 0.25;

        float foam = clamp(collar * (0.42 + 0.48 * n2) + ringFoam * 0.55 + filaments + rimFoam, 0.0, 0.85);
        c = mix(c, vec3(0.85, 0.93, 0.91), foam);
        gl_FragColor = vec4(applyWaterFog(pow(max(c, vec3(0.0)), vec3(2.2)), vFogDepth), 1.0);
      }
    `,
  });
}

function makeImpactFoamMaterial(radius, seed, scene, strength = 1) {
  const fog = scene.fog;
  return new THREE.ShaderMaterial({
    side: THREE.DoubleSide,
    transparent: true,
    depthWrite: false,
    uniforms: {
      uTime: { value: 0 },
      uRadius: { value: radius },
      uSeed: { value: seed },
      uStrength: { value: strength },
      uFogColor: { value: (fog && fog.color) ? fog.color.clone() : new THREE.Color(0xb9c9c7) },
      uFogNear: { value: fog && fog.near !== undefined ? fog.near : 260 },
      uFogFar: { value: fog && fog.far !== undefined ? fog.far : 3400 },
    },
    vertexShader: /* glsl */`
      varying vec2 vLocal;
      varying float vFogDepth;
      void main() {
        vLocal = (uv - 0.5) * 2.0;
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vFogDepth = -(viewMatrix * wp).z;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */`
      precision highp float;
      varying vec2 vLocal;
      varying float vFogDepth;
      uniform float uTime;
      uniform float uRadius;
      uniform float uSeed;
      uniform float uStrength;
      ${GLSL_NOISE}
      ${FOG_GLSL}
      void main() {
        vec2 p = vLocal;
        float r = length(p);
        float n1 = vnoise(p * 9.0 + vec2(uSeed, -uTime * 1.4));
        float n2 = vnoise(p * 23.0 + vec2(uTime * 1.8, uTime * 1.3));
        float rings = sin(r * 16.0 - uTime * 7.5 + n1 * 3.0) * 0.5 + 0.5;
        float falloff = 1.0 - smoothstep(0.12, 1.0, r);
        float alpha = falloff * (0.28 + 0.45 * smoothstep(0.45, 0.85, n1 * 0.6 + n2 * 0.4)) + rings * exp(-r * 3.2) * 0.32;
        alpha *= (1.0 - smoothstep(0.72, 1.0, r + (n2 - 0.5) * 0.25)) * uStrength;
        if (alpha < 0.015) discard;
        vec3 c = mix(vec3(0.62, 0.82, 0.84), vec3(0.94, 0.98, 0.96), n2);
        gl_FragColor = vec4(applyWaterFog(pow(c, vec3(2.2)), vFogDepth), clamp(alpha, 0.0, 0.85));
      }
    `,
  });
}

function makeSprayMaterial(scale, seed, scene) {
  const fog = scene.fog;
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: {
      uTime: { value: 0 },
      uScale: { value: scale },
      uSeed: { value: seed },
      uFogColor: { value: (fog && fog.color) ? fog.color.clone() : new THREE.Color(0xb9c9c7) },
      uFogNear: { value: fog && fog.near !== undefined ? fog.near : 260 },
      uFogFar: { value: fog && fog.far !== undefined ? fog.far : 3400 },
    },
    vertexShader: /* glsl */`
      attribute vec3 aSeed;
      varying float vLife;
      varying float vAlpha;
      varying float vFogDepth;
      uniform float uTime;
      uniform float uScale;
      uniform float uSeed;
      void main() {
        float life = fract(uTime * (0.65 + 0.55 * aSeed.x) + aSeed.y);
        float ang = aSeed.z * 6.2831853 + uSeed;
        float rSpd = (1.2 + 3.2 * aSeed.x) * (0.7 + uScale * 0.04);
        float uSpd = (3.0 + 5.5 * aSeed.y) * (0.75 + uScale * 0.03);
        float t = life * 1.25;
        vec3 p = vec3(cos(ang) * rSpd * t, uSpd * t - 6.8 * t * t, sin(ang) * rSpd * t);
        vLife = life;
        vAlpha = sin(life * 3.14159) * (0.4 + 0.6 * aSeed.z);
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        vFogDepth = -mv.z;
        gl_Position = projectionMatrix * mv;
        gl_PointSize = clamp(uScale * 22.0 / max(1.0, -mv.z), 1.2, 13.0);
      }
    `,
    fragmentShader: /* glsl */`
      precision highp float;
      varying float vLife;
      varying float vAlpha;
      varying float vFogDepth;
      ${FOG_GLSL}
      void main() {
        float d = length(gl_PointCoord - vec2(0.5));
        float soft = 1.0 - smoothstep(0.08, 0.5, d);
        float a = soft * vAlpha * 0.48;
        if (a < 0.01) discard;
        vec3 c = mix(vec3(0.68, 0.84, 0.87), vec3(0.93, 0.97, 0.96), vLife);
        gl_FragColor = vec4(applyWaterFog(pow(c, vec3(2.2)), vFogDepth), a);
      }
    `,
  });
}

function makeMistTexture() {
  const size = 64, data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dx = (x + 0.5) / size * 2 - 1, dy = (y + 0.5) / size * 2 - 1;
      const r = Math.hypot(dx, dy);
      const fall = Math.max(0, 1 - r);
      const a = Math.pow(fall, 1.8) * (0.85 + 0.15 * Math.sin(dx * 9.0) * Math.cos(dy * 7.0));
      const i = (y * size + x) * 4;
      data[i] = 255; data[i + 1] = 255; data[i + 2] = 255;
      data[i + 3] = Math.round(Math.min(1, a) * 255);
    }
  }
  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  return tex;
}

// Exact circular pool water body of radius n.radius: matches waterSurfaceAt pool footprint and forest clearance.
function makePoolGeometry(radius) {
  const na = 48, nr = 12;
  const positions = [], uvs = [], indices = [];
  for (let r = 0; r <= nr; r++) {
    const rf = r / nr;
    for (let a = 0; a <= na; a++) {
      const ang = (a / na) * Math.PI * 2;
      const rr = radius * rf;
      const x = Math.cos(ang) * rr, z = Math.sin(ang) * rr;
      positions.push(x, 0, z);
      uvs.push(Math.cos(ang) * rf, Math.sin(ang) * rf);
    }
  }
  for (let r = 0; r < nr; r++) {
    for (let a = 0; a < na; a++) {
      const i0 = r * (na + 1) + a, i1 = i0 + na + 1;
      if (r === 0) indices.push(i0, i1, i1 + 1);
      else indices.push(i0, i1, i0 + 1, i0 + 1, i1, i1 + 1);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  g.setIndex(indices);
  g.computeVertexNormals();
  g.computeBoundingSphere();
  return g;
}

function makeStripGeometry(rows, cols, vertexAt) {
  const positions = new Float32Array(rows * cols * 3), uvs = new Float32Array(rows * cols * 2), indices = [];
  let k = 0, u2 = 0;
  for (let r = 0; r < rows; r++) {
    const t = r / (rows - 1);
    for (let c = 0; c < cols; c++) {
      const u = c / (cols - 1);
      const p = vertexAt(t, u);
      positions[k++] = p[0]; positions[k++] = p[1]; positions[k++] = p[2];
      uvs[u2++] = u; uvs[u2++] = t;
    }
  }
  for (let r = 0; r < rows - 1; r++) {
    for (let c = 0; c < cols - 1; c++) {
      const a = r * cols + c, b = a + cols;
      indices.push(a, b, a + 1, a + 1, b, b + 1);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  g.setIndex(indices);
  g.computeVertexNormals();
  g.computeBoundingSphere();
  return g;
}

function hashSeed(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); }
  return ((h >>> 0) % 10000) / 10000;
}

export function buildWaterNetwork(scene, graph = WATER_GRAPH) {
  const group = new THREE.Group();
  group.name = 'Connected water network';
  group.userData.graphWater = true;
  scene.add(group);

  const edgeMeshes = new Map();
  const materials = [];
  const mistItems = [];
  const mistTexture = makeMistTexture();
  const fallGroups = new Map();
  const impactGroups = [];
  const poolMeshes = [];
  const confluenceMeshes = [];

  const nodes = graph.nodes;
  const nodeById = (id) => (Array.isArray(nodes) ? nodes.find(n => n && n.id === id) : nodes[id]);

  const makeMesh = (geometry, material, name, edgeId, kind, cols) => {
    const m = new THREE.Mesh(geometry, material);
    m.name = name;
    m.material.userData.waterNetwork = true;
    if (edgeId !== undefined) {
      m.userData.edgeId = edgeId;
      m.userData.kind = kind;
    }
    if (cols !== undefined) m.userData.cols = cols;
    m.receiveShadow = false;
    materials.push(material);
    return m;
  };

  // Fall groups by source lip node ID (all transforms identity so geometry positions are world positions).
  for (const e of graph.edges) {
    if (e.kind !== 'fall') continue;
    if (!fallGroups.has(e.from)) {
      const fg = new THREE.Group();
      fg.name = 'FallGroup:' + e.from;
      fg.userData.lipId = e.from;
      fg.userData.edgeIds = [];
      group.add(fg);
      fallGroups.set(e.from, fg);
    }
    fallGroups.get(e.from).userData.edgeIds.push(e.id);
  }

  for (const e of graph.edges) {
    const a = nodeById(e.from), b = nodeById(e.to);
    if (!a || !b) continue;
    const seed = hashSeed(e.id) * 10;
    const created = [];

    if (e.kind === 'river') {
      const ax = a.p[0], bx = b.p[0], az = a.p[2], bz = b.p[2];
      const dx = bx - ax, dz = bz - az, len = Math.hypot(dx, dz);
      const defaultRiver = graph === WATER_GRAPH;
      const segL = Math.max(14, Math.ceil(Math.abs(bx - ax) / 2.2));
      const cols = 9;
      const halfWCustom = e.width * 0.5;
      const lenXZ = Math.hypot(dx, dz) || 1;
      const latX = -dz / lenXZ, latZ = dx / lenXZ;
      const geo = makeStripGeometry(segL + 1, cols, (t, u) => {
        if (defaultRiver) {
          const x = ax + dx * t;
          const zc = riverCenterZ(x), half = riverHalfWidth(x);
          return [x, riverWaterY(x), zc + (u - 0.5) * 2 * half];
        }
        const off = (u - 0.5) * 2 * halfWCustom;
        return [ax + dx * t + latX * off, a.p[1] + (b.p[1] - a.p[1]) * t, az + dz * t + latZ * off];
      });
      const mat = makeFlowMaterial('river', len, e.width, e.flow, seed, scene);
      const mesh = makeMesh(geo, mat, 'Water:' + e.id, e.id, 'river', cols);
      mesh.userData.from = e.from; mesh.userData.to = e.to;
      group.add(mesh);
      created.push(mesh);
    } else if (e.kind === 'stream') {
      const [t0, t1] = streamChannelSpan(a, b);
      const dx = b.p[0] - a.p[0], dz = b.p[2] - a.p[2];
      const len = Math.hypot(dx, dz) || 1;
      const latX = -dz / len, latZ = dx / len;
      const bIsLip = b.kind === 'lip';
      const segL = Math.max(16, Math.ceil(len / 1.1));
      const cols = 7;
      const halfWAt = (tc) => {
        const taper = bIsLip ? 1 - 0.18 * Math.pow(clamp01Num(tc), 6) : 1;
        return e.width * 0.46 * taper * (1 + 0.06 * Math.sin(clamp01Num(tc) * 13.0 + seed));
      };
      // Extend pool-connected ribbon ends slightly into the pool discs so outer cross-section corners
      // lie strictly inside the circular pool surface (closes crescent dry gaps at mouths).
      let tStart = t0, tEnd = t1;
      if (a.kind === 'pool' && a.radius > 0) {
        const hw0 = halfWAt(0), rA = a.radius;
        const dStart = Math.min(t0 * len, Math.sqrt(Math.max(0.02, (rA - 0.22) ** 2 - hw0 * hw0)));
        tStart = Math.max(0, Math.min(t0, dStart / len));
      }
      if (b.kind === 'pool' && b.radius > 0) {
        const hw1 = halfWAt(1), rB = b.radius;
        const dEnd = Math.min((1 - t1) * len, Math.sqrt(Math.max(0.02, (rB - 0.22) ** 2 - hw1 * hw1)));
        tEnd = Math.min(1, Math.max(t1, 1 - dEnd / len));
      }
      const spanExt = Math.max(1e-6, tEnd - tStart);
      const geo = makeStripGeometry(segL + 1, cols, (u01, u) => {
        const tt = tStart + spanExt * u01;
        const tc = clamp01Num((tt - t0) / Math.max(1e-6, t1 - t0));
        const meander = Math.sin(tc * Math.PI * 2.5 + seed) * Math.sin(Math.PI * tc) * 0.35;
        const cx = a.p[0] + dx * tt + latX * meander, cz = a.p[2] + dz * tt + latZ * meander;
        const y = streamWaterY(a, b, tt) + 0.03;
        const halfW = halfWAt(tc);
        const off = (u - 0.5) * 2 * halfW;
        return [cx + latX * off, y, cz + latZ * off];
      });
      const mat = makeFlowMaterial('stream', len * (t1 - t0), e.width, e.flow, seed, scene);
      const mesh = makeMesh(geo, mat, 'Water:' + e.id, e.id, 'stream', cols);
      mesh.userData.from = e.from; mesh.userData.to = e.to;
      group.add(mesh);
      created.push(mesh);
    } else if (e.kind === 'fall') {
      const ax = a.p[0], ay = a.p[1], az = a.p[2];
      const bx = b.p[0], by = b.p[1], bz = b.p[2];
      const dx = bx - ax, dz = bz - az, lenXZ = Math.hypot(dx, dz);
      const bxLatX = -dz / (lenXZ || 1), bxLatZ = dx / (lenXZ || 1);
      const drop = ay - by, length = Math.hypot(lenXZ, drop);
      const segL = Math.min(110, Math.max(30, Math.ceil(drop * 1.25)));
      const cols = 17;
      // Three crossed sheets at different azimuths keep volume from every viewing direction (no edge-on needles).
      const sheetDefs = [{ ang: 0, wf: 1.0, seedOff: 0 }, { ang: 1.0, wf: 0.85, seedOff: 1.7 }, { ang: -1.0, wf: 0.75, seedOff: 3.4 }];
      const fg = fallGroups.get(e.from) || group;
      for (const sh of sheetDefs) {
        const ca = Math.cos(sh.ang), sa = Math.sin(sh.ang);
        const latX = bxLatX * ca - bxLatZ * sa, latZ = bxLatX * sa + bxLatZ * ca;
        const sSeed = seed + sh.seedOff;
        const geo = makeStripGeometry(segL + 1, cols, (t, u) => {
          // Constricted rock-lip crest flaring downstream along a projectile fall trajectory.
          const tx = Math.pow(t, 0.92);
          const cx = ax + dx * tx, cz = az + dz * tx;
          const y = ay + (by - ay) * Math.pow(t, 1.65);
          const wShape = e.width * sh.wf * (0.48 + 0.72 * Math.pow(t, 1.15))
            * (1 + 0.12 * Math.sin(t * 9.3 + sSeed) + 0.06 * Math.sin(t * 23.1 + sSeed * 2.1));
          const s = u - 0.5;
          return [cx + latX * s * wShape, y, cz + latZ * s * wShape];
        });
        const mat = makeFallMaterial(length, e.width, e.flow, sSeed, scene);
        const mesh = makeMesh(geo, mat, 'Water:' + e.id, e.id, 'fall', cols);
        mesh.userData.from = e.from; mesh.userData.to = e.to;
        mesh.userData.start = [...a.p]; mesh.userData.end = [...b.p];
        mesh.userData.receiverSurfaceY = b.p[1];
        mesh.userData.sheetAngle = sh.ang;
        mesh.renderOrder = 2;
        mesh.layers.set(2);
        fg.add(mesh);
        created.push(mesh);
      }

      // Local impact foam, small spray and low illuminated mist at the actual receiving node.
      const impact = new THREE.Group();
      impact.name = 'Impact:' + e.id;
      impact.position.set(b.p[0], b.p[1], b.p[2]);
      impact.userData.impactFor = e.id;
      impact.userData.nodeId = e.to;

      const foamR = Math.min(b.radius || e.width, Math.max(2.2, e.width * 0.95 + 1.2));
      const foamGeo = new THREE.CircleGeometry(foamR, 36);
      foamGeo.rotateX(-Math.PI / 2);
      const foamMat = makeImpactFoamMaterial(foamR, seed, scene);
      const foam = makeMesh(foamGeo, foamMat, 'Foam:' + e.id, undefined, 'foam');
      foam.position.y = 0.06;
      foam.renderOrder = 3;
      foam.layers.set(2);
      impact.add(foam);

      const sprayCount = 56;
      const sprayGeo = new THREE.BufferGeometry();
      sprayGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(sprayCount * 3), 3));
      const seeds = new Float32Array(sprayCount * 3);
      for (let i = 0; i < sprayCount * 3; i++) seeds[i] = hashSeed(`${e.id}_spray_${i}`);
      sprayGeo.setAttribute('aSeed', new THREE.BufferAttribute(seeds, 3));
      sprayGeo.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 2, 0), 12);
      const sprayMat = makeSprayMaterial(Math.min(4.5, 1.8 + e.width * 0.35), seed, scene);
      const spray = new THREE.Points(sprayGeo, sprayMat);
      spray.name = 'Spray:' + e.id;
      spray.layers.set(2);
      spray.renderOrder = 4;
      spray.frustumCulled = false;
      materials.push(sprayMat);
      impact.add(spray);

      const mistCount = drop > 20 ? 4 : 3;
      const mistBaseScale = Math.min(11, 4.5 + e.width * 0.55 + Math.min(drop, 70) * 0.04);
      for (let i = 0; i < mistCount; i++) {
        const mSeed = hashSeed(`${e.id}_mist_${i}`);
        const sm = new THREE.SpriteMaterial({
          map: mistTexture,
          color: i % 2 === 0 ? 0xf4efe3 : 0xdcebe8,
          transparent: true,
          depthWrite: false,
          opacity: 0.16,
        });
        const sp = new THREE.Sprite(sm);
        sp.name = `Mist:${e.id}:${i}`;
        sp.layers.set(2);
        sp.renderOrder = 5;
        const baseX = (mSeed - 0.5) * e.width * 1.1;
        const baseY = 0.8 + (i % 3) * 1.1 + mSeed * 0.6;
        const baseZ = ((i * 0.37 + mSeed) % 1 - 0.5) * 4.0;
        sp.position.set(baseX, baseY, baseZ);
        sp.scale.set(mistBaseScale, mistBaseScale * 0.62, 1);
        impact.add(sp);
        mistItems.push({
          sp, baseX, baseY, baseZ, baseScale: mistBaseScale,
          phase: mSeed * 6.283 + i, speed: 0.35 + mSeed * 0.3,
          baseOpacity: 0.12 + mSeed * 0.07,
        });
      }
      group.add(impact);
      impactGroups.push(impact);
    }

    edgeMeshes.set(e.id, created);
  }

  // Receiving pool water surfaces: exact circular discs of radius n.radius at exact graph pool water elevation.
  let poolCount = 0;
  for (const n of Object.values(nodes)) {
    if (!n || n.kind !== 'pool' || !(n.radius > 0)) continue;
    const seed = hashSeed(n.id) * 10;
    const geo = makePoolGeometry(n.radius);
    const mat = makePoolMaterial(n.radius, Math.min(1, n.radius / 10), seed, scene);
    const mesh = makeMesh(geo, mat, 'Pool:' + n.id, undefined, 'pool');
    mesh.position.set(n.p[0], n.p[1], n.p[2]);
    mesh.userData.nodeId = n.id;
    mesh.userData.waterY = n.p[1];
    mesh.userData.radius = n.radius;
    group.add(mesh);
    poolMeshes.push(mesh);
    poolCount++;
  }

  // Visible confluence foam/ripple geometry at shared tributary-river junction nodes.
  // Elongation and downstream offset follow the graph's own river flow direction; width follows the
  // connected graph river edge width (custom graphs do not inherit default riverHalfWidth).
  const defaultGraphFoam = graph === WATER_GRAPH;
  for (const n of Object.values(nodes)) {
    if (!n || n.kind !== 'confluence') continue;
    const seed = hashSeed(n.id) * 10;
    const riverEdges = graph.edges.filter(e => e.kind === 'river' && (e.from === n.id || e.to === n.id));
    const riverEdge = riverEdges.find(e => e.from === n.id) || riverEdges[0] || null;
    let fx = 1, fz = 0;
    if (riverEdge) {
      const ra = nodeById(riverEdge.from), rb = nodeById(riverEdge.to);
      const rdx = rb.p[0] - ra.p[0], rdz = rb.p[2] - ra.p[2], rl = Math.hypot(rdx, rdz) || 1;
      fx = rdx / rl; fz = rdz / rl;
    } else {
      const flowEdge = graph.edges.find(e => e.from === n.id) || graph.edges.find(e => e.to === n.id);
      if (flowEdge) {
        const fa = nodeById(flowEdge.from), fb = nodeById(flowEdge.to);
        const fdx = fb.p[0] - fa.p[0], fdz = fb.p[2] - fa.p[2], fl = Math.hypot(fdx, fdz) || 1;
        fx = fdx / fl; fz = fdz / fl;
      }
    }
    const halfW = defaultGraphFoam ? riverHalfWidth(n.p[0]) : (riverEdge ? riverEdge.width * 0.5 : n.radius || 8);
    const r = Math.min(halfW * 0.85, 11);
    const foamGeo = new THREE.CircleGeometry(r, 40);
    foamGeo.rotateX(-Math.PI / 2);
    foamGeo.scale(1.6, 1, 0.62);
    const foamMat = makeImpactFoamMaterial(r, seed, scene, 0.42);
    const mesh = makeMesh(foamGeo, foamMat, 'Confluence:' + n.id, undefined, 'confluence');
    const offset = r * 0.45;
    mesh.position.set(n.p[0] + fx * offset, n.p[1] + 0.05, n.p[2] + fz * offset);
    mesh.rotation.y = Math.atan2(-fz, fx);
    mesh.renderOrder = 3;
    mesh.layers.set(2);
    mesh.userData.nodeId = n.id;
    mesh.userData.flowDir = [fx, fz];
    mesh.userData.halfWidth = halfW;
    mesh.userData.radius = r;
    group.add(mesh);
    confluenceMeshes.push(mesh);
  }

  const stats = {
    graphEdges: graph.edges.length,
    renderedEdges: edgeMeshes.size,
    streamEdges: graph.edges.filter(e => e.kind === 'stream').length,
    riverEdges: graph.edges.filter(e => e.kind === 'river').length,
    fallEdges: graph.edges.filter(e => e.kind === 'fall').length,
    fallGroupCount: fallGroups.size,
    poolCount,
    impactCount: impactGroups.length,
    confluenceCount: confluenceMeshes.length,
  };

  const fogMats = materials.filter(m => m.uniforms && m.uniforms.uFogColor);
  const update = (t, playerPos) => {
    for (const m of materials) m.uniforms.uTime.value = t;
    const fog = scene.fog;
    if (fog) {
      for (let i = 0; i < fogMats.length; i++) {
        const u = fogMats[i].uniforms;
        u.uFogColor.value.copy(fog.color);
        if (u.uFogNear && fog.near !== undefined) u.uFogNear.value = fog.near;
        if (u.uFogFar && fog.far !== undefined) u.uFogFar.value = fog.far;
      }
    }
    for (const m of mistItems) {
      const drift = t * m.speed + m.phase;
      m.sp.position.x = m.baseX + Math.sin(t * 0.21 + m.phase) * 1.1;
      m.sp.position.y = m.baseY + (Math.sin(drift) * 0.5 + 0.5) * 2.0;
      m.sp.position.z = m.baseZ + Math.cos(t * 0.17 + m.phase) * 0.9;
      const breathe = 0.9 + 0.14 * Math.sin(t * 0.43 + m.phase);
      m.sp.scale.set(m.baseScale * breathe, m.baseScale * 0.62 * breathe, 1);
      m.sp.material.opacity = m.baseOpacity * (0.8 + 0.2 * Math.sin(drift * 0.7));
    }
  };

  return { group, edgeMeshes, stats, update };
}
