// Deterministic value noise + terrain height shared by mesh & collision
import {
  riverCenterZ, riverHalfWidth, riverWaterY, ravineWaterY,
  WATER_Y, RAVINE_WATER_Y, FORD_CENTER, FORD_Y,
  WATER_GRAPH, waterSurfaceAt, sampleWatercourse, streamChannelSpan,
} from './watercourses.js';
import { mordorPlayableClamp } from './mordor-geo.js';

export {
  riverCenterZ, riverHalfWidth, riverWaterY, ravineWaterY,
  WATER_Y, RAVINE_WATER_Y, FORD_CENTER, FORD_Y,
  WATER_GRAPH, waterSurfaceAt, sampleWatercourse,
};

function hash2(ix, iz) {
  let h = (ix * 374761393 + iz * 668265263) | 0;
  h = (h ^ (h >>> 13)) * 1274126177;
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
}

export function noise2(x, z) {
  const ix = Math.floor(x), iz = Math.floor(z);
  const fx = x - ix, fz = z - iz;
  const ux = fx * fx * (3 - 2 * fx), uz = fz * fz * (3 - 2 * fz);
  const a = hash2(ix, iz), b = hash2(ix + 1, iz);
  const c = hash2(ix, iz + 1), d = hash2(ix + 1, iz + 1);
  return a + (b - a) * ux + (c - a) * uz + (a - b - c + d) * ux * uz;
}

export function fbm(x, z, oct = 4) {
  let s = 0, amp = 0.5, f = 1, norm = 0;
  for (let i = 0; i < oct; i++) {
    s += amp * noise2(x * f, z * f);
    norm += amp;
    amp *= 0.5;
    f *= 2.03;
  }
  return s / norm;
}

function smooth01(x) {
  const t = Math.max(0, Math.min(1, x));
  return t * t * (3 - 2 * t);
}

export const PAL_Y = 8.0;
export const PLAYABLE_RADIUS = 520;
export const TERRAIN_RADIUS = 2400;

// Narrow local rock shelf for the lower lattice pavilion and its stair bed. It stays clear of the Bruinen
// channel and all watercourse carving spans (shared graph and deep-gorge topology are unchanged).
export const LOWER_PAVILION_SHELF = {
  x: -25.5, z: 9.5, floorY: 2.0, benchY: 1.50, innerR: 5.6, fadeR: 3.4,
  stairTop: [-18.2, 8.0, -0.2], stairBottom: [-25.0, 2.0, 5.8],
};

function sdRoundBox(px, pz, cx, cz, hx, hz, r) {
  const qx = Math.abs(px - cx) - (hx - r);
  const qz = Math.abs(pz - cz) - (hz - r);
  return Math.hypot(Math.max(qx, 0), Math.max(qz, 0)) + Math.min(Math.max(qx, qz), 0) - r;
}

export function spurSDF(x, z) {
  const b1 = sdRoundBox(x, z, -10, -30, 28, 23, 10);      // x∈[-38,18], z∈[-53,-7] (tower & council)
  const b2 = sdRoundBox(x, z, 9, -11, 23, 19, 8);          // x∈[-14,32], z∈[-30,8] (great hall core)
  const b3 = sdRoundBox(x, z, -14, -11, 12, 11, 6);        // x∈[-26,-2], z∈[-22,0] (hall of fire)
  const b4 = sdRoundBox(x, z, 0, 8, 18, 10, 7);            // front nose x∈[-18,18], z∈[-2,18]
  const b5 = sdRoundBox(x, z, 28, 1, 7, 11, 5);            // east palace terrace x∈[21,35], z∈[-10,12]
  const gazebo = Math.hypot(x + 18, z - 12) - 6.8;         // round rock drum lobe for lattice gazebo
  return Math.min(b1, b2, b3, b4, b5, gazebo);
}

function clamp01(x) {
  return Math.max(0, Math.min(1, x));
}

function lerp(a, b, t) {
  return a + (b - a) * t;
}

function lerpSeg(z, zA, hA, zB, hB) {
  return hA + (hB - hA) * clamp01((z - zA) / (zB - zA));
}

function piecewise(x, pts) {
  if (x <= pts[0][0]) return pts[0][1];
  for (let i = 0; i < pts.length - 1; i++) {
    const [x0, y0] = pts[i], [x1, y1] = pts[i + 1];
    if (x <= x1) return lerp(y0, y1, (x - x0) / (x1 - x0));
  }
  return pts[pts.length - 1][1];
}

// Northern high rill shelf lip elevations track graph lip water levels so rills sit in shallow gullies.
function lipBenchY(x) {
  return piecewise(x, [[-180, 124], [-92, 119.5], [-12, 121.2], [52, 114.8], [140, 111]]);
}

// Piecewise-linear northern massif: stepped rock shelves, planar cliff faces, high northern cliff crowns.
function northProfileY(x, z) {
  const lipB = lipBenchY(x);
  if (z >= -52.5) return 7.3;
  if (z >= -56.5) return lerpSeg(z, -52.5, 7.3, -56.5, -30.2);
  if (z >= -69.5) return lerpSeg(z, -56.5, -30.2, -69.5, -29.8);
  if (z >= -79) return lerpSeg(z, -69.5, -29.8, -79, 40.4);
  if (z >= -108) return lerpSeg(z, -79, 40.4, -108, 44.0);
  if (z >= -124) return lerpSeg(z, -108, 44.0, -124, lipB);
  if (z >= -196) return lerpSeg(z, -124, lipB, -196, lipB + 17);
  if (z >= -250) return lerpSeg(z, -196, lipB + 17, -250, 196);
  return 196 + (-250 - z) * 0.55;
}

function nearestOnPolyline(x, z, pts) {
  let best = null;
  for (let i = 0; i < pts.length - 1; i++) {
    const [ax, az, ah] = pts[i], [bx, bz, bh] = pts[i + 1];
    const dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz;
    const t = l2 > 1e-9 ? clamp01(((x - ax) * dx + (z - az) * dz) / l2) : 0;
    const qx = ax + dx * t, qz = az + dz * t;
    const d = Math.hypot(x - qx, z - qz);
    if (!best || d < best.d) best = { d, h: lerp(ah, bh, t) };
  }
  return best;
}

function blendBench(h, x, z, pts, coreHalf, fade, sideSlope) {
  const s = nearestOnPolyline(x, z, pts);
  if (s.d > coreHalf + 2 + fade) return h;
  const target = s.h + Math.max(0, s.d - coreHalf) * sideSlope;
  const w = 1 - smooth01((s.d - coreHalf - 2) / fade);
  return lerp(h, target, w);
}

const WEST_FLANK_UPPER = [[-56, -64, -31.5], [-56, -54, -33.5], [-56, -24, -41.5], [-58, -10, -45.5]];
const WEST_FLANK_LOWER = [[-60, -2, -55.5], [-62, 10, -58.5]];
const WEST_TERRACE_UPPER = [[-118, -78, 7.4], [-92, -50, -4.8]];
const WEST_TERRACE_LOWER = [[-80, -42, -20.4], [-56, -54, -33.4]];

// Natural rock escarpments beneath each fall: steep drop below the lip into receiving-pool benches.
// These sculpt the rock ledges only; falling water itself is never carved as a channel.
const FALL_SHAPES = [];
for (const e of WATER_GRAPH.edges) {
  if (e.kind !== 'fall') continue;
  const a = WATER_GRAPH.nodes[e.from], b = WATER_GRAPH.nodes[e.to];
  const dx = b.p[0] - a.p[0], dz = b.p[2] - a.p[2];
  const l2 = dx * dx + dz * dz;
  FALL_SHAPES.push({
    ax: a.p[0], az: a.p[2], bx: b.p[0], bz: b.p[2], dx, dz, l2,
    lipShelfY: a.p[1] - 0.85,
    poolShelfY: b.p[1] + 0.8,
    halfCore: e.width * 0.55 + 2.0,
    minX: Math.min(a.p[0], b.p[0]) - e.width - 12,
    maxX: Math.max(a.p[0], b.p[0]) + e.width + 12,
    minZ: Math.min(a.p[2], b.p[2]) - e.width - 12,
    maxZ: Math.max(a.p[2], b.p[2]) + e.width + 12,
  });
}

function applyFallLedges(x, z, h) {
  for (const f of FALL_SHAPES) {
    if (x < f.minX || x > f.maxX || z < f.minZ || z > f.maxZ) continue;
    const tRaw = ((x - f.ax) * f.dx + (z - f.az) * f.dz) / f.l2;
    if (tRaw < -0.3 || tRaw > 1.4) continue;
    const qx = f.ax + f.dx * tRaw, qz = f.az + f.dz * tRaw;
    const d = Math.hypot(x - qx, z - qz);
    if (d > f.halfCore + 7) continue;
    const target = tRaw <= 0
      ? f.lipShelfY
      : tRaw < 0.25
        ? lerp(f.lipShelfY, f.poolShelfY, Math.sqrt(tRaw / 0.25))
        : f.poolShelfY;
    const wLat = 1 - smooth01((d - f.halfCore) / 7);
    const wLong = smooth01((tRaw + 0.25) / 0.25) * (1 - smooth01((tRaw - 1.08) / 0.28));
    h = cutDown(h, target, wLat * wLong);
  }
  return h;
}

// Base landforms before water carving: asymmetric spur/ridge masses, shelves and incised valley shoulders.
function baseLand(x, z) {
  const n1 = fbm(x * 0.035 + 11, z * 0.035 + 7, 3);
  let h = 4.6 + (n1 - 0.5) * 2.4;

  // Opposite-bank southern shoulder rising away from the Bruinen.
  const rz = riverCenterZ(x);
  const southD = Math.max(0, z - (rz + 24));
  const southH = 4.9 + (n1 - 0.5) * 2.6 + 18 * (1 - Math.exp(-southD / 95)) + 70 * (1 - Math.exp(-Math.max(0, southD - 80) / 280));
  const wSouth = smooth01((z - (rz + 14)) / 26);
  h = lerp(h, southH, wSouth);

  // West and east mountain flanks (asymmetric side masses, weaker on southeast approach opening).
  const westSide = smooth01((-x - 105) / 190);
  const eastSide = smooth01((x - 125) / 220);
  const flankRise = (westSide * 115 + eastSide * 95) * smooth01((Math.abs(z - rz) - 28) / 120);
  const farRise = 180 * (1 - Math.exp(-Math.max(0, Math.hypot(x * 0.8, z * 0.65) - 420) / 650));
  h += flankRise + farRise * 0.55 + (fbm(x * 0.012 + 3, z * 0.012 - 5, 4) - 0.42) * 30 * smooth01((flankRise + farRise) / 40);

  // High northern cliff and stepped headwall shelves.
  if (z < -48) {
    const wN = smooth01((-z - 49) / 4.5);
    const lipB = lipBenchY(x);
    let hN = northProfileY(x, z);
    const rugged = (fbm(x * 0.04 + 5, z * 0.04 - 3, 3) - 0.5) * 6.0;
    // Keep planar shelves smooth near lips/pools; rougher rock on outer flanks and distant massif.
    const central = smooth01((x + 145) / 35) * smooth01((115 - x) / 35);
    hN += rugged * (0.35 + 0.65 * (1 - central));
    const flankShoulder = smooth01((Math.abs(x + 15) - 100) / 60) * (28 + 26 * smooth01((-z - 60) / 90));
    hN += flankShoulder;
    if (z < -196) hN += (lipB - 120) * 0.3;
    h = lerp(h, hN, wN);
  }

  // Rock benches under the west flank cascade valley and west terrace tributary.
  h = blendBench(h, x, z, WEST_FLANK_UPPER, 4.5, 12, 0.85);
  h = blendBench(h, x, z, WEST_FLANK_LOWER, 4.0, 10, 0.8);
  h = blendBench(h, x, z, WEST_TERRACE_UPPER, 3.5, 12, 0.7);
  h = blendBench(h, x, z, WEST_TERRACE_LOWER, 4.0, 12, 0.8);

  // Palace rocky spur with sheer cliffs dropping into canyon, rear cleft and east ravine.
  const sd = spurSDF(x, z);
  if (sd < 5.5) {
    const t = 1 - smooth01((sd + 1.5) / 7.0);
    const rockTop = 7.55;
    h = lerp(h, rockTop, t);
  }

  // Rock shelves and cliff ledges under falls (never carved water beds).
  h = applyFallLedges(x, z, h);
  return h;
}

function cutDown(h, target, w) {
  return w >= 1 ? Math.min(h, target) : h - Math.max(0, h - target) * w;
}

function carveCanyons(x, z, h) {
  // Main Bruinen deep incision with sloping local water elevation and a broad shallow western ford causeway.
  const rz = riverCenterZ(x), hw = riverHalfWidth(x), wy = riverWaterY(x);
  const adz = Math.abs(z - rz);
  const nearFord = 1 - smooth01((Math.abs(x - FORD_CENTER.x) - 11.5) / 16);
  const palN = 1 - smooth01((Math.abs(x + 5) - 45) / 45);
  const palS = 1 - smooth01((Math.abs(x) - 40) / 45);
  const extraN = lerp(11, 0, palN), extraS = lerp(9, 0, palS);
  const outerN = lerp(hw + 8 + extraN, 56, nearFord);
  const outerS = lerp(hw + 6.5 + extraS, 56, nearFord);
  if (adz < Math.max(outerN, outerS) + 22) {
    const northSide = z < rz;
    const outer = northSide ? outerN : outerS;
    const innerW = lerp(Math.max(1, hw - 1.2), 26.5, nearFord);
    const relief = northSide ? lerp(16, 71.6, palN) : lerp(15, 68.8, palS);
    const rim = lerp(wy + relief, FORD_Y + 9.5, nearFord);
    const bedDeep = wy - 4.4;
    const fordBed = Math.min(FORD_Y - 0.48, wy - 0.85);
    const bed = lerp(bedDeep, fordBed, nearFord);
    const t = clamp01((adz - innerW) / (outer - innerW));
    const profileY = adz <= innerW ? bed : lerp(bed, rim, Math.pow(t, 0.7));
    const w = 1 - smooth01((adz - outer) / 22);
    h = cutDown(h, profileY, w);
  }

  // East ravine canyon along x≈40 from its head pool south to the Bruinen confluence.
  if (x > 28 && x < 52 && z > -66 && z < riverCenterZ(40) + 12) {
    const rx = Math.abs(x - 40);
    const rw = ravineWaterY(z);
    const zStart = smooth01((z + 64) / 8);
    const zEnd = smooth01((riverCenterZ(40) + 10 - z) / 10);
    const w = (1 - smooth01((rx - 4.8) / 5.4)) * zStart * zEnd;
    const floor = rw - 0.95;
    h = cutDown(h, floor, w);
  }

  // South bridgehead rock promontory on the opposite bank, kept clear of the river water channel.
  const prom = sdRoundBox(x, z, 0, 51.5, 13, 6.5, 2.5);
  if (prom < 4.5 && z > rz + hw * 0.95) {
    const t = 1 - smooth01((prom + 0.5) / 4.5);
    h = lerp(h, 4.8, t);
  }

  // Flat eastern forest plateau at y=5.9, bounded north of the river water channel and clear of ravine bed.
  const plateauZEdge = rz - hw - 3.0;
  if (x > 46 && x < 96 && z > -36 && z < plateauZEdge + 6 && Math.abs(x - 40) > 7.5) {
    const t = smooth01((x - 46) / 5) * smooth01((96 - x) / 12) * smooth01((z + 36) / 6) * smooth01((plateauZEdge - z) / 6);
    h = lerp(h, 5.9, t);
  }

  // Lower forge pocket at y=2.0 connected by real stairs.
  if (x > 49 && x < 71 && z > -11 && z < 10) {
    const cut = smooth01((x - 49) / 3) * smooth01((71 - x) / 3) * smooth01((z + 11) / 3) * smooth01((10 - z) / 3);
    h = lerp(h, 2.0, cut);
  }
  return h;
}

function applyLowerPavilionShelf(x, z, h) {
  const s = LOWER_PAVILION_SHELF;
  const [x0, yTop, z0] = s.stairTop;
  const [x1, yBot, z1] = s.stairBottom;
  const dx = x1 - x0, dz = z1 - z0, l2 = dx * dx + dz * dz;
  const t = clamp01(((x - x0) * dx + (z - z0) * dz) / l2);
  const qx = x0 + dx * t, qz = z0 + dz * t;
  const dStair = Math.hypot(x - qx, z - qz);
  const stairHalf = 1.95, stairFade = 2.3;
  if (dStair < stairHalf + stairFade) {
    const rampY = yTop + (yBot - yTop) * t;
    const target = rampY - 0.45;
    const w = 1 - smooth01((dStair - stairHalf) / stairFade);
    h = lerp(h, target, w);
  }
  const dShelf = Math.hypot(x - s.x, z - s.z);
  if (dShelf < s.innerR + s.fadeR) {
    const w = 1 - smooth01((dShelf - s.innerR) / s.fadeR);
    h = lerp(h, s.benchY, w);
  }
  return h;
}

function outerRangeEnvelope(x, z, h) {
  const r = Math.hypot(x, z + 15);
  if (r <= 950) return h;
  const farBlend = smooth01((r - 950) / 380);
  const massif = fbm(x * 0.0016 + 13.7, z * 0.0016 - 4.2, 5);
  const ridge = 1 - Math.abs(fbm(x * 0.0034 - 7.1, z * 0.0034 + 9.3, 4) * 2 - 1);
  const crag = fbm(x * 0.011, z * 0.011, 3);
  const hRange = 115 + 490 * Math.pow(massif, 1.25) + 185 * ridge * smooth01((massif - 0.3) / 0.5) + 50 * (crag - 0.5);
  const hOut = lerp(h, hRange, farBlend);
  const fadeOut = 1 - smooth01((r - 1750) / 630);
  const footH = 30 + 38 * fbm(x * 0.004 + 5.1, z * 0.004 - 2.7, 3);
  return lerp(footH, hOut, fadeOut);
}

function rawTerrainHeight(x, z) {
  return applyLowerPavilionShelf(x, z, outerRangeEnvelope(x, z, carveCanyons(x, z, baseLand(x, z))));
}

// Precomputed bounds for fast water graph bed and pool carving (streams + pools only, never falls).
const CARVE_POOLS = [];
const CARVE_STREAMS = [];
for (const [id, n] of Object.entries(WATER_GRAPH.nodes)) {
  if (n.radius && n.kind === 'pool') {
    const r = n.radius, rim = 7.5;
    const depth = 2.0 + r * 0.07;
    CARVE_POOLS.push({
      id, x: n.p[0], z: n.p[2], y: n.p[1], r, rim, depth,
      floor: n.p[1] - depth,
      core: r * 0.52,
      minX: n.p[0] - r - rim - 0.5, maxX: n.p[0] + r + rim + 0.5,
      minZ: n.p[2] - r - rim - 0.5, maxZ: n.p[2] + r + rim + 0.5,
    });
  }
}
for (const e of WATER_GRAPH.edges) {
  if (e.kind !== 'stream') continue;
  const a = WATER_GRAPH.nodes[e.from], b = WATER_GRAPH.nodes[e.to];
  const halfWater = e.width * 0.5;
  // Below-water bench extends 2.4m beyond query half-width (exceeding max 1.25m-grid triangle reach),
  // so every terrain triangle over the water strip lies entirely below water and never bridges above it.
  const halfWet = halfWater + 2.4;
  const halfOut = halfWet + 4.5;
  const depth = Math.min(1.15, 0.42 + e.width * 0.085);
  const [t0, t1] = streamChannelSpan(a, b);
  const len = Math.hypot(b.p[0] - a.p[0], b.p[2] - a.p[2]);
  const fadeT = Math.min(0.08, 2.4 / Math.max(1, len));
  const holdT = Math.min(0.22, 4.5 / Math.max(1, len));
  const endFadeT = b.kind === 'lip' ? Math.min(0.08, 1.5 / Math.max(1, len)) : Math.min(0.05, 0.8 / Math.max(1, len));
  const pad = halfOut + 3.2;
  CARVE_STREAMS.push({
    id: e.id, ax: a.p[0], az: a.p[2], ay: a.p[1], bx: b.p[0], bz: b.p[2], by: b.p[1],
    dx: b.p[0] - a.p[0], dz: b.p[2] - a.p[2], l2: (b.p[0] - a.p[0]) ** 2 + (b.p[2] - a.p[2]) ** 2,
    halfWater, halfWet, halfOut, depth, t0, t1, fadeT, holdT, endFadeT, len,
    minX: Math.min(a.p[0], b.p[0]) - pad, maxX: Math.max(a.p[0], b.p[0]) + pad,
    minZ: Math.min(a.p[2], b.p[2]) - pad, maxZ: Math.max(a.p[2], b.p[2]) + pad,
  });
}

function smoothMin(a, b, k) {
  const diff = Math.abs(a - b);
  if (diff >= k) return Math.min(a, b);
  return Math.min(a, b) - (k - diff) * (k - diff) / (4 * k);
}

function carveWatercourses(x, z, h) {
  let wSum = 0, bedSum = 0;
  const capCandidates = [];
  for (const s of CARVE_STREAMS) {
    if (x < s.minX || x > s.maxX || z < s.minZ || z > s.maxZ) continue;
    const t = s.l2 > 1e-9 ? ((x - s.ax) * s.dx + (z - s.az) * s.dz) / s.l2 : 0;
    const qx = s.ax + s.dx * t, qz = s.az + s.dz * t;
    const d = Math.hypot(x - qx, z - qz);
    const capSpan = clamp01(1.5 / Math.max(1, s.len));
    const wLatCap = 1 - smooth01((d - s.halfWet) / 3.0);
    const wLongCap = smooth01((t - (s.t0 - capSpan)) / capSpan) * (1 - smooth01((t - (s.t1 - capSpan)) / capSpan));
    const wCapS = wLatCap * wLongCap;
    if (wCapS > 1e-6) {
      const sN = clamp01((t - s.t0) / (s.t1 - s.t0));
      capCandidates.push({ wy: lerp(s.ay, s.by, sN), w: wCapS });
    }
  }

  for (const s of CARVE_STREAMS) {
    if (x < s.minX || x > s.maxX || z < s.minZ || z > s.maxZ) continue;
    const t = s.l2 > 1e-9 ? ((x - s.ax) * s.dx + (z - s.az) * s.dz) / s.l2 : 0;
    if (t < s.t0 - s.holdT - s.fadeT || t > s.t1 + 0.02) continue;
    const qx = s.ax + s.dx * t, qz = s.az + s.dz * t;
    const d = Math.hypot(x - qx, z - qz);
    if (d >= s.halfOut) continue;
    const sN = clamp01((t - s.t0) / (s.t1 - s.t0));
    const wy = lerp(s.ay, s.by, sN);
    // Depth ramps smoothly from shallow (0.14m) at rim ends to full channel depth over 1.8m inside span.
    const rampM = 1.8 / Math.max(1, s.len);
    const depthEff = 0.14 + (s.depth - 0.14) * smooth01((t - s.t0) / rampM) * smooth01((s.t1 - t) / rampM);
    let offset;
    if (d <= s.halfWet) offset = -(0.1 + (depthEff - 0.1) * (1 - smooth01(d / s.halfWet)));
    else offset = lerp(-0.1, 0.55, smooth01((d - s.halfWet) / 2.2));
    const wLat = d <= s.halfWet ? 1 : 1 - smooth01((d - s.halfWet) / (s.halfOut - s.halfWet));
    const wLong = smooth01((t - (s.t0 - s.holdT - s.fadeT)) / s.fadeT) * (1 - smooth01((t - (s.t1 - s.endFadeT)) / s.endFadeT));
    const w = wLat * wLong;
    wSum += w;
    bedSum += w * (wy + offset);
  }
  const streamCarveW = Math.min(1, wSum);
  if (streamCarveW > 0) h = lerp(h, bedSum / wSum, streamCarveW);

  // Smooth C1-continuous pool basin shelf: underwater floor in core, gentle shelf at pool.y - 0.32 out to radius r,
  // blending smoothly into natural terrain outside r (capped below active stream water so channels stay open).
  // benchStart is always strictly beyond core so small pools (r < 5m) never jump between core floor and shelf.
  for (const p of CARVE_POOLS) {
    if (x < p.minX || x > p.maxX || z < p.minZ || z > p.maxZ) continue;
    const d = Math.hypot(x - p.x, z - p.z);
    if (d >= p.r + p.rim) continue;
    const benchStart = Math.max(p.core + Math.max(0.4, p.r * 0.22), p.r - 2.4);
    let target;
    if (d <= p.core) target = p.floor;
    else if (d <= benchStart) target = lerp(p.floor, p.y - 0.32, smooth01((d - p.core) / (benchStart - p.core)));
    else target = p.y - 0.32;
    if (capCandidates.length) {
      let capForPool = p.y + 30;
      for (const c of capCandidates) capForPool = smoothMin(capForPool, lerp(p.y + 30, c.wy, c.w), 0.5);
      const wCap = smooth01((d - (p.r - 1.5)) / 1.5);
      target = lerp(target, Math.min(target, capForPool - 0.06), wCap);
    }
    const wPool = d <= p.r ? 1 : 1 - smooth01((d - p.r) / p.rim);
    h = lerp(h, target, wPool);
  }
  // Guarantee submerged interior across every pool query footprint (overlapping neighbour rims cannot lift it).
  for (const p of CARVE_POOLS) {
    if (x < p.minX || x > p.maxX || z < p.minZ || z > p.maxZ) continue;
    const d = Math.hypot(x - p.x, z - p.z);
    if (d <= p.r && h > p.y - 0.12) h = p.y - 0.12;
  }
  return h;
}

const PATH_POINTS = [[-164,176],[-112,170],[-148,140],[-74,131],[-112,105],[-42,94],[-53,70],[0,52]];
const PATH_HEIGHTS = PATH_POINTS.map(([x,z]) => rawTerrainHeight(x,z) + 0.16);

export function pathHeightAt(x, z) {
  let best = Infinity, height = PATH_HEIGHTS[0];
  for (let i = 0; i < PATH_POINTS.length - 1; i++) {
    const [ax,az] = PATH_POINTS[i], [bx,bz] = PATH_POINTS[i+1];
    const dx = bx - ax, dz = bz - az;
    const t = clamp01(((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz));
    const px = ax + dx * t, pz = az + dz * t;
    const d = Math.hypot(x - px, z - pz);
    if (d < best) {
      best = d;
      height = PATH_HEIGHTS[i] + (PATH_HEIGHTS[i+1] - PATH_HEIGHTS[i]) * t;
    }
  }
  return height;
}

export function terrainHeight(x, z) {
  const raw = rawTerrainHeight(x, z);
  let best = Infinity, pathY = raw;
  for (let i = 0; i < PATH_POINTS.length - 1; i++) {
    const [ax,az] = PATH_POINTS[i], [bx,bz] = PATH_POINTS[i+1];
    const dx = bx - ax, dz = bz - az;
    const t = clamp01(((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz));
    const d = Math.hypot(x - ax - dx * t, z - az - dz * t);
    if (d < best) { best = d; pathY = PATH_HEIGHTS[i] + (PATH_HEIGHTS[i+1] - PATH_HEIGHTS[i]) * t; }
  }
  const blend = 1 - smooth01((best - 1.9) / 6);
  const h = raw * (1 - blend) + pathY * blend;
  return carveWatercourses(x, z, h);
}

function rockBoxOverlap(b, x, z, radius) {
  const dx = x - b.x, dz = z - b.z;
  const lx = dx * b.c - dz * b.s, lz = dx * b.s + dz * b.c;
  return Math.abs(lx) < b.hw + radius && Math.abs(lz) < b.hd + radius;
}

function rockOverlapsAny(near, n, x, z, radius) {
  for (let i = 0; i < n; i++) if (rockBoxOverlap(near[i], x, z, radius)) return true;
  return false;
}

function clipAxis(origin, delta, min, max, interval) {
  if (Math.abs(delta) < 1e-10) return origin >= min && origin <= max;
  let a = (min - origin) / delta, b = (max - origin) / delta;
  if (a > b) { const t = a; a = b; b = t; }
  interval[0] = Math.max(interval[0], a);
  interval[1] = Math.min(interval[1], b);
  return interval[0] <= interval[1];
}

function segmentBoxTime(b, start, delta, pad) {
  const dx = start.x - b.x, dz = start.z - b.z;
  const ox = dx * b.c - dz * b.s, oz = dx * b.s + dz * b.c;
  const vx = delta.x * b.c - delta.z * b.s, vz = delta.x * b.s + delta.z * b.c;
  const interval = [0, 1];
  if (!clipAxis(ox, vx, -b.hw - pad, b.hw + pad, interval)) return Infinity;
  if (!clipAxis(start.y, delta.y, b.y0 - pad, b.y1 + pad, interval)) return Infinity;
  if (!clipAxis(oz, vz, -b.hd - pad, b.hd + pad, interval)) return Infinity;
  return interval[0];
}

function segmentCylinderTime(c, start, delta, pad) {
  const interval = [0, 1];
  if (!clipAxis(start.y, delta.y, c.y0 - pad, c.y1 + pad, interval)) return Infinity;
  const ox = start.x - c.x, oz = start.z - c.z, r = c.r + pad;
  const a = delta.x * delta.x + delta.z * delta.z;
  const cc = ox * ox + oz * oz - r * r;
  if (a < 1e-10) return cc <= 0 ? interval[0] : Infinity;
  const b = ox * delta.x + oz * delta.z;
  const disc = b * b - a * cc;
  if (disc < 0) return Infinity;
  const root = Math.sqrt(disc);
  const enter = cc <= 0 ? 0 : (-b - root) / a;
  const exit = (-b + root) / a;
  interval[0] = Math.max(interval[0], enter);
  interval[1] = Math.min(interval[1], exit);
  return interval[0] <= interval[1] ? interval[0] : Infinity;
}

export class PhysicsWorld {
  constructor() {
    this.platforms = [];
    this.cylinders = [];
    this.boxes = [];
    this.rockBoxes = [];
    this.rockGrid = new Map();
    this.rockCell = 14;
    this._rockQueryStamp = 0;
    this._rockNear = [];
    this.boxGrid = new Map();
    this.cylGrid = new Map();
    this.platGrid = new Map();
    this._hashCell = 14;
    this._nextId = 1;
    this._queryStamp = 1;
    this.groundSampler = null;
  }

  setTerrainSampler(sampler) {
    this.groundSampler = sampler;
  }

  heightAt(x, z) {
    return this.groundSampler ? this.groundSampler(x, z) : terrainHeight(x, z);
  }

  _insertFootprint(grid, entry, minX, minZ, maxX, maxZ) {
    const cs = this._hashCell;
    const cells = [];
    for (let gx = Math.floor(minX / cs); gx <= Math.floor(maxX / cs); gx++) {
      for (let gz = Math.floor(minZ / cs); gz <= Math.floor(maxZ / cs); gz++) {
        const k = (gx + 32768) * 65536 + (gz + 32768);
        let arr = grid.get(k);
        if (!arr) { arr = []; grid.set(k, arr); }
        arr.push(entry);
        cells.push(k);
      }
    }
    entry._cells = cells;
  }

  _queryGrid(grid, minX, minZ, maxX, maxZ) {
    const cs = this._hashCell;
    const stamp = ++this._queryStamp;
    const out = [];
    const gx0 = Math.floor(minX / cs), gx1 = Math.floor(maxX / cs);
    const gz0 = Math.floor(minZ / cs), gz1 = Math.floor(maxZ / cs);
    for (let gx = gx0; gx <= gx1; gx++) {
      for (let gz = gz0; gz <= gz1; gz++) {
        const arr = grid.get((gx + 32768) * 65536 + (gz + 32768));
        if (!arr) continue;
        for (let i = 0; i < arr.length; i++) {
          const e = arr[i];
          if (e._qStamp === stamp) continue;
          e._qStamp = stamp;
          out.push(e);
        }
      }
    }
    out.sort((a, b) => a._id - b._id);
    return out;
  }

  _indexBox(box) {
    const ex = box.hw * Math.abs(box.c) + box.hd * Math.abs(box.s) + 0.5;
    const ez = box.hw * Math.abs(box.s) + box.hd * Math.abs(box.c) + 0.5;
    this._insertFootprint(this.boxGrid, box, box.x - ex, box.z - ez, box.x + ex, box.z + ez);
    box._indexedX = box.x;
    box._indexedZ = box.z;
    box._indexedRotY = box.rotY;
    box._indexedHw = box.hw;
    box._indexedHd = box.hd;
  }

  _indexPlatform(p) {
    if (p.kind === 1) {
      const r = p.r + 0.25;
      this._insertFootprint(this.platGrid, p, p.x - r, p.z - r, p.x + r, p.z + r);
    } else {
      const ex = p.hw * Math.abs(p.c) + p.hd * Math.abs(p.s) + 0.25;
      const ez = p.hw * Math.abs(p.s) + p.hd * Math.abs(p.c) + 0.25;
      this._insertFootprint(this.platGrid, p, p.x - ex, p.z - ez, p.x + ex, p.z + ez);
    }
  }

  addPlatformRect(x, y, z, w, d, rotY = 0) {
    const p = { kind: 0, x, z, y, hw: w / 2, hd: d / 2, rotY, c: Math.cos(rotY), s: Math.sin(rotY), _id: this._nextId++ };
    this.platforms.push(p);
    this._indexPlatform(p);
    return p;
  }

  addPlatformCircle(x, y, z, r) {
    const p = { kind: 1, x, z, y, r, rotY: 0, c: 1, s: 0, _id: this._nextId++ };
    this.platforms.push(p);
    this._indexPlatform(p);
    return p;
  }

  addRamp(x, z, w, len, y0, y1, rotY = 0) {
    const p = { kind: 2, x, z, y: 0, hw: w / 2, hd: len / 2, y0, y1, rotY, c: Math.cos(rotY), s: Math.sin(rotY), _id: this._nextId++ };
    this.platforms.push(p);
    this._indexPlatform(p);
    return p;
  }

  addCylinder(x, z, r, y0, y1) {
    const c = { x, z, r, y0, y1, _id: this._nextId++ };
    this.cylinders.push(c);
    const rr = r + 0.5;
    this._insertFootprint(this.cylGrid, c, x - rr, z - rr, x + rr, z + rr);
    return c;
  }

  // Additive fitted rock OBB collider stored in dedicated spatial-hashed array so existing
  // boxes/cylinders arrays and their contract remain untouched. Returns the live entry.
  addRockBox(x, y0, z, w, h, d, rotY = 0) {
    const b = { x, z, hw: w / 2, hd: d / 2, y0, y1: y0 + h, rotY, c: Math.cos(rotY), s: Math.sin(rotY), geologyRock: true };
    this.rockBoxes.push(b);
    const r = b.hw + b.hd, cs = this.rockCell;
    for (let gx = Math.floor((x - r) / cs); gx <= Math.floor((x + r) / cs); gx++) {
      for (let gz = Math.floor((z - r) / cs); gz <= Math.floor((z + r) / cs); gz++) {
        const k = (gx + 32768) * 65536 + (gz + 32768);
        let arr = this.rockGrid.get(k);
        if (!arr) { arr = []; this.rockGrid.set(k, arr); }
        arr.push(b);
      }
    }
    return b;
  }

  addBox(x, y0, z, w, h, d, rotY = 0) {
    const b = { x, z, hw: w / 2, hd: d / 2, y0, y1: y0 + h, rotY, c: Math.cos(rotY), s: Math.sin(rotY), _id: this._nextId++ };
    this.boxes.push(b);
    this._indexBox(b);
    return b;
  }

  updateBox(box) {
    if (box._indexedX === box.x && box._indexedZ === box.z && box._indexedRotY === box.rotY
      && box._indexedHw === box.hw && box._indexedHd === box.hd) return box;
    if (box._cells) {
      for (const k of box._cells) {
        const arr = this.boxGrid.get(k);
        if (!arr) continue;
        const idx = arr.indexOf(box);
        if (idx !== -1) arr.splice(idx, 1);
        if (arr.length === 0) this.boxGrid.delete(k);
      }
    }
    box.c = Math.cos(box.rotY);
    box.s = Math.sin(box.rotY);
    this._indexBox(box);
    return box;
  }

  platformTop(p, lx, lz) {
    if (p.kind === 2) return p.y0 + ((lz + p.hd) / (2 * p.hd)) * (p.y1 - p.y0);
    return p.y;
  }

  supportAt(x, z, refY, stepUp = 0.65) {
    let best = this.heightAt(x, z);
    const limit = refY + stepUp;
    const candidates = this._queryGrid(this.platGrid, x - 0.5, z - 0.5, x + 0.5, z + 0.5);
    for (let i = 0; i < candidates.length; i++) {
      const p = candidates[i];
      const dx = x - p.x, dz = z - p.z;
      if (p.kind === 1) {
        if (dx * dx + dz * dz > (p.r + 0.08) * (p.r + 0.08)) continue;
        if (p.y <= limit && p.y > best) best = p.y;
        continue;
      }
      const lx = dx * p.c - dz * p.s;
      const lz = dx * p.s + dz * p.c;
      if (Math.abs(lx) > p.hw + 0.08 || Math.abs(lz) > p.hd + 0.08) continue;
      const py = this.platformTop(p, lx, lz);
      if (py <= limit && py > best) best = py;
    }
    return best;
  }

  moveHorizontal(pos, dx, dz, radius, height = 1.78, footLift = 0.08) {
    const distance = Math.hypot(dx, dz);
    if (!Number.isFinite(distance)) return pos;
    const steps = Math.max(1, Math.ceil(distance / Math.max(0.05, radius * 0.45)));
    const sx = dx / steps, sz = dz / steps;
    for (let i = 0; i < steps; i++) {
      const oldX = pos.x, oldZ = pos.z;
      pos.x += sx; pos.z += sz;
      this.resolveHorizontal(pos, radius, height, footLift);
      if (this.rockBoxes.length
        && this.rockCapsuleFree(oldX, pos.y, oldZ, radius, height, footLift)
        && !this.rockCapsuleFree(pos.x, pos.y, pos.z, radius, height, footLift)) {
        pos.x = oldX; pos.z = oldZ;
        break;
      }
    }
    return pos;
  }

  resolveVertical(pos, previousY, velocityY, radius = 0.36, height = 1.82) {
    const result = { hitCeiling: false, hitFloor: false, velocityY, onGround: false };
    const overlapsXZ = (x, z, b) => {
      const dx = x - b.x, dz = z - b.z;
      const lx = dx * b.c - dz * b.s, lz = dx * b.s + dz * b.c;
      return Math.abs(lx) < b.hw + radius && Math.abs(lz) < b.hd + radius;
    };
    const boxes = this._queryGrid(this.boxGrid, pos.x - radius, pos.z - radius, pos.x + radius, pos.z + radius);
    if (velocityY > 0) {
      let ceiling = Infinity;
      for (const b of boxes) {
        if (previousY + height <= b.y0 + 1e-6 && pos.y + height >= b.y0 && overlapsXZ(pos.x, pos.z, b)) ceiling = Math.min(ceiling, b.y0);
      }
      if (ceiling < Infinity) {
        pos.y = ceiling - height - 0.002;
        result.hitCeiling = true; result.velocityY = 0;
      }
    } else if (velocityY < 0) {
      let floor = -Infinity;
      for (const b of boxes) {
        if (previousY >= b.y1 - 1e-6 && pos.y <= b.y1 && overlapsXZ(pos.x, pos.z, b)) floor = Math.max(floor, b.y1);
      }
      if (floor > -Infinity) {
        pos.y = floor;
        result.hitFloor = true; result.onGround = true; result.velocityY = 0;
      }
    }
    return result;
  }

  resolveHorizontal(pos, radius, height = 1.78, footLift = 0.3) {
    const yLow = pos.y + footLift;
    const yHigh = pos.y + height;

    for (let iter = 0; iter < 3; iter++) {
      const qMinX = pos.x - radius - 3, qMinZ = pos.z - radius - 3;
      const qMaxX = pos.x + radius + 3, qMaxZ = pos.z + radius + 3;
      const cylCandidates = this._queryGrid(this.cylGrid, qMinX, qMinZ, qMaxX, qMaxZ);
      for (let i = 0; i < cylCandidates.length; i++) {
        const c = cylCandidates[i];
        if (c.y1 <= yLow || c.y0 >= yHigh) continue;
        const dx = pos.x - c.x, dz = pos.z - c.z;
        const rSum = c.r + radius;
        const d2 = dx * dx + dz * dz;
        if (d2 < rSum * rSum && d2 > 1e-8) {
          const d = Math.sqrt(d2);
          const push = (rSum - d) / d;
          pos.x += dx * push;
          pos.z += dz * push;
        } else if (d2 <= 1e-8) {
          pos.x += rSum;
        }
      }

      const boxCandidates = this._queryGrid(this.boxGrid, qMinX, qMinZ, qMaxX, qMaxZ);
      for (let i = 0; i < boxCandidates.length; i++) {
        const b = boxCandidates[i];
        if (b.y1 <= yLow || b.y0 >= yHigh) continue;
        const dx = pos.x - b.x, dz = pos.z - b.z;
        const br = b.hw + b.hd + radius + 0.5;
        if (dx * dx + dz * dz > br * br) continue;
        const lx = dx * b.c - dz * b.s;
        const lz = dx * b.s + dz * b.c;
        const ex = b.hw + radius, ez = b.hd + radius;
        if (Math.abs(lx) < ex && Math.abs(lz) < ez) {
          const penX = ex - Math.abs(lx);
          const penZ = ez - Math.abs(lz);
          let nlx = 0, nlz = 0;
          if (penX < penZ) nlx = lx >= 0 ? penX : -penX;
          else nlz = lz >= 0 ? penZ : -penZ;
          pos.x += nlx * b.c + nlz * b.s;
          pos.z += -nlx * b.s + nlz * b.c;
        }
      }

      mordorPlayableClamp(pos);
    }

    if (this.rockBoxes.length) this.resolveRockBoxes(pos, radius, height, footLift);
  }

  resolveRockBoxes(pos, radius, height = 1.78, footLift = 0.3) {
    const cs = this.rockCell, yLow = pos.y + footLift, yHigh = pos.y + height;
    const stamp = ++this._rockQueryStamp;
    const near = this._rockNear;
    near.length = 0;
    const gx0 = Math.floor((pos.x - cs) / cs), gx1 = Math.floor((pos.x + cs) / cs);
    const gz0 = Math.floor((pos.z - cs) / cs), gz1 = Math.floor((pos.z + cs) / cs);
    for (let gx = gx0; gx <= gx1; gx++) {
      for (let gz = gz0; gz <= gz1; gz++) {
        const cellArr = this.rockGrid.get((gx + 32768) * 65536 + (gz + 32768));
        if (!cellArr) continue;
        for (let i = 0; i < cellArr.length; i++) {
          const b = cellArr[i];
          if (b._rq === stamp) continue;
          if (b.y1 <= yLow || b.y0 >= yHigh) continue;
          const reach = b.hw + b.hd + radius + 2.6;
          const rdx = b.x - pos.x, rdz = b.z - pos.z;
          if (rdx * rdx > reach * reach || rdz * rdz > reach * reach) continue;
          b._rq = stamp;
          near.push(b);
        }
      }
    }
    const n = near.length;
    if (n === 0 || !rockOverlapsAny(near, n, pos.x, pos.z, radius)) return;

    // Bounded local unstick: exact free intervals along 64 rays out to 2.0 m from entry position.
    // Never teleports to distant rings; if no local free pocket exists, leaves XZ at entry (zero shove).
    const startX = pos.x, startZ = pos.z, py = pos.y, maxR = 2.0, rayCount = 64;
    let bestT = Infinity, bestX = startX, bestZ = startZ;
    for (let k = 0; k < rayCount; k++) {
      const a = (k / rayCount) * Math.PI * 2, dx = Math.cos(a), dz = Math.sin(a);
      const intervals = [];
      for (let i = 0; i < n; i++) {
        const b = near[i];
        if (b.y1 <= py + footLift || b.y0 >= py + height) continue;
        const ex = b.hw + radius + 0.004, ez = b.hd + radius + 0.004;
        const wx = startX - b.x, wz = startZ - b.z;
        const lx0 = wx * b.c - wz * b.s, lz0 = wx * b.s + wz * b.c;
        const ldx = dx * b.c - dz * b.s, ldz = dx * b.s + dz * b.c;
        let t0 = 0, t1 = maxR, ok = true;
        if (Math.abs(ldx) < 1e-9) { if (Math.abs(lx0) > ex) ok = false; }
        else {
          let ta = (-ex - lx0) / ldx, tb = (ex - lx0) / ldx;
          if (ta > tb) { const tmp = ta; ta = tb; tb = tmp; }
          t0 = Math.max(t0, ta); t1 = Math.min(t1, tb);
        }
        if (ok && Math.abs(ldz) < 1e-9) { if (Math.abs(lz0) > ez) ok = false; }
        else if (ok) {
          let ta = (-ez - lz0) / ldz, tb = (ez - lz0) / ldz;
          if (ta > tb) { const tmp = ta; ta = tb; tb = tmp; }
          t0 = Math.max(t0, ta); t1 = Math.min(t1, tb);
        }
        if (ok && t1 > Math.max(0, t0)) intervals.push([Math.max(0, t0), t1]);
      }
      intervals.sort((p, q) => p[0] - q[0]);
      let cur = 0;
      for (let i = 0; i <= intervals.length; i++) {
        const end = i < intervals.length ? intervals[i][0] : maxR;
        if (end > cur + 0.003) {
          const t = cur + Math.min(0.025, (end - cur) * 0.25);
          if (t < bestT && this.rockCapsuleFree(startX + dx * t, py, startZ + dz * t, radius, height, footLift)) {
            bestT = t; bestX = startX + dx * t; bestZ = startZ + dz * t;
          }
          break;
        }
        if (i < intervals.length && intervals[i][1] > cur) cur = intervals[i][1];
      }
    }
    if (bestT < Infinity) { pos.x = bestX; pos.z = bestZ; }
    mordorPlayableClamp(pos);
  }

  rockCapsuleFree(x, y, z, radius, height, footLift = 0.3) {
    const cs = this.rockCell, yLow = y + footLift, yHigh = y + height;
    const gx0 = Math.floor(x / cs) - 1, gx1 = Math.floor(x / cs) + 1;
    const gz0 = Math.floor(z / cs) - 1, gz1 = Math.floor(z / cs) + 1;
    for (let gx = gx0; gx <= gx1; gx++) {
      for (let gz = gz0; gz <= gz1; gz++) {
        const arr = this.rockGrid.get((gx + 32768) * 65536 + (gz + 32768));
        if (!arr) continue;
        for (let i = 0; i < arr.length; i++) {
          const b = arr[i];
          if (b.y1 <= yLow || b.y0 >= yHigh) continue;
          const dx = x - b.x, dz = z - b.z;
          if (Math.abs(dx) > b.hw + b.hd + radius || Math.abs(dz) > b.hw + b.hd + radius) continue;
          const lx = dx * b.c - dz * b.s, lz = dx * b.s + dz * b.c;
          if (Math.abs(lx) < b.hw + radius && Math.abs(lz) < b.hd + radius) return false;
        }
      }
    }
    return true;
  }

  pointBlocked(x, y, z, pad = 0.25) {
    if (y < this.heightAt(x, z) + pad) return true;
    const candidates = this._queryGrid(this.boxGrid, x - pad - 1, z - pad - 1, x + pad + 1, z + pad + 1);
    for (let i = 0; i < candidates.length; i++) {
      const b = candidates[i];
      if (y < b.y0 || y > b.y1) continue;
      if (b.hw < 0.4 || b.hd < 0.4) continue;
      const dx = x - b.x, dz = z - b.z;
      if (dx * dx + dz * dz > (b.hw + b.hd + 1) * (b.hw + b.hd + 1)) continue;
      const lx = dx * b.c - dz * b.s;
      const lz = dx * b.s + dz * b.c;
      if (Math.abs(lx) < b.hw + pad && Math.abs(lz) < b.hd + pad) return true;
    }
    return false;
  }

  cameraSweep(start, end, pad = 0.32, extraPointBlocked = null) {
    const delta = { x: end.x - start.x, y: end.y - start.y, z: end.z - start.z };
    const distance = Math.hypot(delta.x, delta.y, delta.z);
    if (distance < 1e-8) return 1;
    const margin = pad + 0.05;
    const minX = Math.min(start.x, end.x) - margin, maxX = Math.max(start.x, end.x) + margin;
    const minZ = Math.min(start.z, end.z) - margin, maxZ = Math.max(start.z, end.z) + margin;
    let first = 1;
    for (const b of this._queryGrid(this.boxGrid, minX, minZ, maxX, maxZ)) {
      first = Math.min(first, segmentBoxTime(b, start, delta, pad));
      if (first === 0) return 0;
    }
    for (const c of this._queryGrid(this.cylGrid, minX, minZ, maxX, maxZ)) {
      first = Math.min(first, segmentCylinderTime(c, start, delta, pad));
      if (first === 0) return 0;
    }
    if (this.rockBoxes.length) {
      const cs = this.rockCell, stamp = ++this._rockQueryStamp;
      for (let gx = Math.floor(minX / cs); gx <= Math.floor(maxX / cs); gx++) {
        for (let gz = Math.floor(minZ / cs); gz <= Math.floor(maxZ / cs); gz++) {
          const arr = this.rockGrid.get((gx + 32768) * 65536 + (gz + 32768));
          if (!arr) continue;
          for (const b of arr) {
            if (b._rq === stamp) continue;
            b._rq = stamp;
            first = Math.min(first, segmentBoxTime(b, start, delta, pad));
            if (first === 0) return 0;
          }
        }
      }
    }
    const stepLength = Math.min(0.35, Math.max(0.12, pad * 0.8));
    const steps = Math.max(1, Math.ceil(distance * first / stepLength));
    const blockedAt = (t) => {
      const x = start.x + delta.x * t, y = start.y + delta.y * t, z = start.z + delta.z * t;
      return y < this.heightAt(x, z) + pad || !!(extraPointBlocked && extraPointBlocked(x, y, z));
    };
    let safe = 0;
    for (let i = 1; i <= steps; i++) {
      const t = first * i / steps;
      if (!blockedAt(t)) { safe = t; continue; }
      let lo = safe, hi = t;
      for (let j = 0; j < 8; j++) {
        const mid = (lo + hi) * 0.5;
        if (blockedAt(mid)) hi = mid; else lo = mid;
      }
      first = lo;
      break;
    }
    if (first === 1) return 1;
    return Math.max(0, Math.min(1, first - 0.025 / distance));
  }

  // Camera-only blocking adds spatially hashed rockBoxes without changing pointBlocked's legacy contract.
  cameraPointBlocked(x, y, z, pad = 0.25) {
    if (this.pointBlocked(x, y, z, pad)) return true;
    if (this.rockBoxes.length) {
      const cs = this.rockCell;
      const gx0 = Math.floor(x / cs) - 1, gx1 = Math.floor(x / cs) + 1;
      const gz0 = Math.floor(z / cs) - 1, gz1 = Math.floor(z / cs) + 1;
      for (let gx = gx0; gx <= gx1; gx++) {
        for (let gz = gz0; gz <= gz1; gz++) {
          const arr = this.rockGrid.get((gx + 32768) * 65536 + (gz + 32768));
          if (!arr) continue;
          for (let i = 0; i < arr.length; i++) {
            const b = arr[i];
            if (y < b.y0 - pad || y > b.y1 + pad) continue;
            const dx = x - b.x, dz = z - b.z;
            if (Math.abs(dx) > b.hw + b.hd + pad || Math.abs(dz) > b.hw + b.hd + pad) continue;
            const lx = dx * b.c - dz * b.s, lz = dx * b.s + dz * b.c;
            if (Math.abs(lx) < b.hw + pad && Math.abs(lz) < b.hd + pad) return true;
          }
        }
      }
    }
    const boxCandidates = this._queryGrid(this.boxGrid, x - pad - 2, z - pad - 2, x + pad + 2, z + pad + 2);
    for (let i = 0; i < boxCandidates.length; i++) {
      const b = boxCandidates[i];
      if (y < b.y0 - pad || y > b.y1 + pad) continue;
      const dx = x - b.x, dz = z - b.z;
      if (Math.abs(dx) > b.hw + b.hd + pad || Math.abs(dz) > b.hw + b.hd + pad) continue;
      const lx = dx * b.c - dz * b.s, lz = dx * b.s + dz * b.c;
      if (Math.abs(lx) < b.hw + pad && Math.abs(lz) < b.hd + pad) return true;
    }
    const cylCandidates = this._queryGrid(this.cylGrid, x - pad - 1, z - pad - 1, x + pad + 1, z + pad + 1);
    for (let i = 0; i < cylCandidates.length; i++) {
      const c = cylCandidates[i];
      if (y < c.y0 - pad || y > c.y1 + pad) continue;
      const dx = x - c.x, dz = z - c.z;
      if (dx * dx + dz * dz < (c.r + pad) * (c.r + pad)) return true;
    }
    return false;
  }
}
