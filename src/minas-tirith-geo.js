// Pure-math Minas Tirith geography, heights, road ramps & declarative collision spec.
// Zero Three.js imports so Node verification suites can run instantly.
import { mordorTargetHeight, MORDOR_RECT, registerPlayableCircle, registerPlayableCapsuleRoute, setGondorGreenPocket, registerBuiltRampPolyline } from './mordor-geo.js';
import { terrainHeight } from './physics.js';

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const lerp = (a, b, t) => a + (b - a) * t;
function smoothstep(a, b, x) {
  if (a === b) return x < a ? 0 : 1;
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
}

function hash2(ix, iz) {
  let h = (Math.imul(ix, 374761393) + Math.imul(iz, 668265263)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
}
function vnoise(x, z) {
  const ix = Math.floor(x), iz = Math.floor(z);
  const fx = x - ix, fz = z - iz;
  const ux = fx * fx * (3 - 2 * fx), uz = fz * fz * (3 - 2 * fz);
  const a = hash2(ix, iz), b = hash2(ix + 1, iz), c = hash2(ix, iz + 1), d = hash2(ix + 1, iz + 1);
  return lerp(lerp(a, b, ux), lerp(c, d, ux), uz);
}
function fbm(x, z, oct = 4) {
  let s = 0, amp = 0.5, f = 1, norm = 0;
  for (let i = 0; i < oct; i++) {
    s += amp * vnoise(x * f, z * f);
    norm += amp; amp *= 0.5; f *= 2.03;
  }
  return s / norm;
}

export const MINAS_TIRITH_RECT = { x0: -720, x1: 600, z0: 1140, z1: 2100 };

export function inMinasTirithRect(x, z, pad = 0) {
  return x >= MINAS_TIRITH_RECT.x0 - pad && x <= MINAS_TIRITH_RECT.x1 + pad && z >= MINAS_TIRITH_RECT.z0 - pad && z <= MINAS_TIRITH_RECT.z1 + pad;
}

export function minasTirithRectWeight(x, z) {
  const d = Math.min(x - MINAS_TIRITH_RECT.x0, MINAS_TIRITH_RECT.x1 - x, z - MINAS_TIRITH_RECT.z0, MINAS_TIRITH_RECT.z1 - z);
  if (d <= 0) return 0;
  return smoothstep(0, 64, d);
}

export const MT = {
  cx: -40, cz: 1620,
  plainY: 26,
  tierRise: 16,
  tiers: 7,
  tierInnerR: [268, 238, 209, 181, 154, 128, 102],
  wallT: [8, 5, 5, 5, 5, 5, 5.5],
  wallAbove: [16, 8.5, 8.5, 8.5, 8.5, 8.5, 12.5],
  // Canon gate angles from due East (+X), positive toward South (+Z):
  // L1 East(0), L2 SE(+0.56), L3 NE(-0.56), L4 SE, L5 NE, L6 SE, L7 East(0).
  gateAngle: [0, 0.56, -0.56, 0.56, -0.56, 0.56, 0],
  gateHalfW: [6.0, 4.8, 4.8, 4.8, 4.8, 4.8, 5.0],
  roadHalfW: 3.4,
  keelInnerR: 108,
  keelOuterR: 272,
  towerHeight: 62,
  anduinBaseX: 478,
  anduinHalfW: 22,
  anduinWaterYTop: 8.6,
  anduinWaterYBot: 6.8,
  fenHollenAngle: Math.PI,
  fenHollenHalfW: 2.8,
  hallowsY: 106.0,
  hallowsCenter: [-183.5, 1620], // radius 143.5 west of city centre = shelf between wall 6 and wall 5 at height of fifth wall (106m)
  harlondZ: 1975,
  moundsCenter: [382, 1845],
};

export function tierY(k) {
  return MT.plainY + k * MT.tierRise;
}

export function tierRin(k) {
  return MT.tierInnerR[k - 1];
}

export function tierWallTop(k) {
  return tierY(k) + MT.wallAbove[k - 1];
}

export function anduinCenterX(z) {
  return MT.anduinBaseX + 10 * Math.sin((z - MT.cz) * 0.0045);
}

export function anduinWaterY(z) {
  const t = clamp((z - MINAS_TIRITH_RECT.z0) / (MINAS_TIRITH_RECT.z1 - MINAS_TIRITH_RECT.z0), 0, 1);
  return lerp(MT.anduinWaterYTop, MT.anduinWaterYBot, t);
}

export function polarPoint(r, ang) {
  return [MT.cx + Math.cos(ang) * r, MT.cz + Math.sin(ang) * r];
}

export function gatePoint(k, radialOffset = 0, tangentOffset = 0) {
  const a = MT.gateAngle[k - 1];
  const r = tierRin(k) + radialOffset;
  const px = MT.cx + Math.cos(a) * r - Math.sin(a) * tangentOffset;
  const pz = MT.cz + Math.sin(a) * r + Math.cos(a) * tangentOffset;
  return [px, pz];
}

// ---------------- Declarative walkable path (shared by builder & Node tests) ----------------

function makeSeg(p0, p1, halfW, kind = 'ramp', tag = '') {
  const dx = p1[0] - p0[0], dz = p1[1] - p0[1];
  const len = Math.hypot(dx, dz);
  const cx = (p0[0] + p1[0]) * 0.5, cz = (p1[1] + p0[1]) * 0.5;
  const rotY = len > 1e-6 ? Math.atan2(dx, dz) : 0;
  return { cx, cz, y0: p0[2], y1: p1[2], w: halfW * 2, len: len + (kind === 'ramp' ? 0.32 : 0.25), rotY, dx: len > 1e-6 ? dx / len : 0, dz: len > 1e-6 ? dz / len : 0, halfW, kind, tag, p0, p1 };
}

export const HARLOND_QUAY = {
  x0: 450.5, x1: 465.5, z0: 1958, z1: 2008, cx: 458, cz: 1983, quayY: 9.2,
  pier: { x0: 465, x1: 483, z0: 1978, z1: 1987, y: 9.2 },
};

export const GONDOR_CONNECTOR_TRAIL = [
  [666.5, 1402], [664.7, 1380], [663.5, 1348], [662, 1312],
];

// Natural low-saddle route from Osgiliath bridge east bank around rocky knolls into Morgul Vale WEST_TRAIL
export const GONDOR_EAST_LINK = [
  [515, 1620], [556, 1504], [664, 1472],
];
export const GONDOR_EAST_LINK_3D = (() => {
  const prof = [[515, 1620, MT.plainY], [556, 1504, 32.0], [664, 1472, 22.0]];
  const out = [];
  for (let i = 0; i < prof.length - 1; i++) {
    const a = prof[i], b = prof[i + 1];
    const L = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const n = Math.max(4, Math.ceil(L / 9));
    for (let j = 0; j < n; j++) {
      const t = j / n;
      out.push([lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)]);
    }
  }
  out.push(prof[prof.length - 1].slice());
  registerBuiltRampPolyline('gondorEastLink', out, 7.4);
  return out;
})();


function computeRoadSegments() {
  const segs = [];
  // Graded Osgiliath-to-Morgul east link road (low saddle pass into WEST_TRAIL)
  {
    const P = GONDOR_EAST_LINK_3D;
    for (let i = 0; i < P.length - 1; i++) {
      const a = [P[i][0], P[i][1], P[i][2]], b = [P[i + 1][0], P[i + 1][1], P[i + 1][2]];
      segs.push(makeSeg(a, b, 3.5, 'trail', 'gondorEastLink'));
    }
  }
  // Harlond downhill bank road from South-Harlond plain to Anduin quay platform
  {
    const hp = [
      [358, 2002, MT.plainY], [398, 1986, 18.4], [430, 1968, 12.2], [HARLOND_QUAY.cx, HARLOND_QUAY.z0 + 2.0, HARLOND_QUAY.quayY],
    ];
    for (let i = 0; i < hp.length - 1; i++) {
      for (let j = 0; j < 5; j++) {
        const t0 = j / 5, t1 = (j + 1) / 5;
        segs.push(makeSeg(
          [lerp(hp[i][0], hp[i + 1][0], t0), lerp(hp[i][1], hp[i + 1][1], t0), lerp(hp[i][2], hp[i + 1][2], t0)],
          [lerp(hp[i][0], hp[i + 1][0], t1), lerp(hp[i][1], hp[i + 1][1], t1), lerp(hp[i][2], hp[i + 1][2], t1)],
          4.2, 'ramp', 'harlondDescent',
        ));
      }
    }
    segs.push(makeSeg(
      [HARLOND_QUAY.cx, HARLOND_QUAY.z0 - 1, HARLOND_QUAY.quayY],
      [HARLOND_QUAY.cx, HARLOND_QUAY.z1, HARLOND_QUAY.quayY],
      (HARLOND_QUAY.x1 - HARLOND_QUAY.x0) * 0.5 - 0.2, 'flat', 'harlondQuay',
    ));
  }
  // 0. Pelennor flat causeway from Rammas East Gate to Great Gate approach foot
  const cz = MT.cz;
  const causeStart = [396, cz, MT.plainY], causeEnd = [312, cz, MT.plainY];
  const nFlat = 4;
  for (let i = 0; i < nFlat; i++) {
    const t0 = i / nFlat, t1 = (i + 1) / nFlat;
    segs.push(makeSeg(
      [lerp(causeStart[0], causeEnd[0], t0), cz, MT.plainY],
      [lerp(causeStart[0], causeEnd[0], t1), cz, MT.plainY],
      5.5, 'flat', 'pelennorCauseway',
    ));
  }
  // 1. Great Gate approach ramp rising from plainY (26) at x=312 up to Y1 (42) at x=244 outside Othram outer face (236)
  const ggA = [312, cz, MT.plainY], ggB = [244, cz, tierY(1)];
  for (let i = 0; i < 8; i++) {
    const t0 = i / 8, t1 = (i + 1) / 8;
    segs.push(makeSeg(
      [lerp(ggA[0], ggB[0], t0), cz, lerp(ggA[2], ggB[2], t0)],
      [lerp(ggA[0], ggB[0], t1), cz, lerp(ggA[2], ggB[2], t1)],
      MT.roadHalfW + 0.6, 'ramp', 'greatGateApproach',
    ));
  }
  // Great Gate flat threshold through wall 1 from x=248 to x=218
  {
    const ggOut = polarPoint(tierRin(1) + MT.wallT[0] + 4.8, MT.gateAngle[0]);
    const ggIn = polarPoint(tierRin(1) - 5.5, MT.gateAngle[0]);
    segs.push(makeSeg([ggOut[0], ggOut[1], tierY(1)], [ggIn[0], ggIn[1], tierY(1)], MT.gateHalfW[0] - 0.15, 'gateLanding', 'greatGateThreshold'));
  }

  for (let k = 1; k <= 6; k++) {
    const Yk = tierY(k), Ynext = tierY(k + 1);
    const th0 = MT.gateAngle[k - 1], th1 = MT.gateAngle[k];
    const Rk = tierRin(k), Rnext = tierRin(k + 1);
    const tOuterWallNext = MT.wallT[k];
    const rStart = Rk - 5.5;
    const rEnd = Rnext + tOuterWallNext + 4.8;
    const N = 26;
    const pts = [];
    for (let i = 0; i <= N; i++) {
      const t = i / N;
      const ang = lerp(th0, th1, t);
      const r = lerp(rStart, rEnd, t);
      let y;
      if (t <= 0.12) y = Yk;
      else if (t >= 0.88) y = Ynext;
      else y = lerp(Yk, Ynext, (t - 0.12) / 0.76);
      const [x, z] = polarPoint(r, ang);
      pts.push([x, z, y, ang, r]);
    }
    for (let i = 0; i < N; i++) {
      const a = pts[i], b = pts[i + 1];
      const isSlope = Math.abs(b[2] - a[2]) > 1e-4;
      segs.push(makeSeg([a[0], a[1], a[2]], [b[0], b[1], b[2]], MT.roadHalfW, isSlope ? 'ramp' : 'flat', `tierRamp${k}`));
    }
    // Radial gate threshold through wall k+1 from rEnd down to inner next terrace rStartNext
    const rStartNext = Rnext - 5.5;
    const pIn = polarPoint(rStartNext, th1);
    segs.push(makeSeg([pts[N][0], pts[N][1], Ynext], [pIn[0], pIn[1], Ynext], MT.gateHalfW[k] - 0.15, 'gateLanding', `gateThreshold${k + 1}`));
  }

  // Fen Hollen flat threshold through wall 6 door, then curved descent along outside of wall 6 to Hallows shelf (y=106)
  const fnA0 = MT.fenHollenAngle;
  const fhIn = polarPoint(tierRin(6) - 5.0, fnA0);
  const fhOut = polarPoint(tierRin(6) + MT.wallT[5] + 2.2, fnA0); // r = 135.2 outside wall 6 outer face (133)
  segs.push(makeSeg([fhIn[0], fhIn[1], tierY(6)], [fhOut[0], fhOut[1], tierY(6)], 2.4, 'gateLanding', 'fenHollenThreshold'));

  const Nfh = 24;
  const fhPts = [];
  for (let i = 0; i <= Nfh; i++) {
    const u = i / Nfh;
    const ang = lerp(fnA0 + 0.012, fnA0 - 0.70, u);
    const r = lerp(136.4, 136.6, u);
    const [x, z] = polarPoint(r, ang);
    const y = u >= 1 ? MT.hallowsY : lerp(tierY(6), MT.hallowsY, smoothstep(0.04, 1.0, u));
    fhPts.push([x, z, y]);
  }
  for (let i = 0; i < Nfh; i++) {
    const seg = makeSeg(fhPts[i], fhPts[i + 1], 1.45, 'ramp', 'hallowsDescent');
    if (i < 2 || i >= Nfh - 3) seg.kind = 'landing';
    segs.push(seg);
  }
  const hallowEnd = fhPts[Nfh];
  const hStreetPt = polarPoint(140.8, fnA0 - 0.70);
  segs.push(makeSeg(hallowEnd, [hStreetPt[0], hStreetPt[1], MT.hallowsY], 1.5, 'landing', 'hallowsArrival'));

  return segs;
}

export const MT_ROAD_SEGMENTS = computeRoadSegments();

// Spatial hash buckets for fast road bench carving queries on dense terrain grids.
const ROAD_GRID_CELL = 18;
const ROAD_GRID = new Map();
for (let i = 0; i < MT_ROAD_SEGMENTS.length; i++) {
  const s = MT_ROAD_SEGMENTS[i];
  const reach = s.halfW + 12 + Math.hypot(s.dx, s.dz) * 0.5;
  const minX = Math.min(s.p0[0], s.p1[0]) - reach, maxX = Math.max(s.p0[0], s.p1[0]) + reach;
  const minZ = Math.min(s.p0[1], s.p1[1]) - reach, maxZ = Math.max(s.p0[1], s.p1[1]) + reach;
  for (let gx = Math.floor(minX / ROAD_GRID_CELL); gx <= Math.floor(maxX / ROAD_GRID_CELL); gx++) {
    for (let gz = Math.floor(minZ / ROAD_GRID_CELL); gz <= Math.floor(maxZ / ROAD_GRID_CELL); gz++) {
      const k = gx + ',' + gz;
      if (!ROAD_GRID.has(k)) ROAD_GRID.set(k, []);
      ROAD_GRID.get(k).push(i);
    }
  }
}

function roadBenchTarget(x, z) {
  const list = ROAD_GRID.get(Math.floor(x / ROAD_GRID_CELL) + ',' + Math.floor(z / ROAD_GRID_CELL));
  if (!list) return null;
  let bestD = Infinity, targetY = 0, bestHalfW = 4;
  for (let n = 0; n < list.length; n++) {
    const s = MT_ROAD_SEGMENTS[list[n]];
    const vx = s.p1[0] - s.p0[0], vz = s.p1[1] - s.p0[1];
    const l2 = vx * vx + vz * vz || 1;
    const t = clamp(((x - s.p0[0]) * vx + (z - s.p0[1]) * vz) / l2, 0, 1);
    const qx = s.p0[0] + vx * t, qz = s.p0[1] + vz * t;
    const d = Math.hypot(x - qx, z - qz);
    const score = d - (s.kind === 'gateLanding' ? 0.8 : 0);
    if (score < bestD) {
      bestD = score;
      targetY = s.p0[2] + (s.p1[2] - s.p0[2]) * t;
      bestHalfW = s.halfW;
    }
  }
  if (bestD > bestHalfW + 12) return null;
  const bench = targetY - 0.65;
  const w = bestD <= bestHalfW + 1.5 ? 1 : 1 - smoothstep(bestHalfW + 1.5, bestHalfW + 11, bestD);
  return { bench, w };
}

// ---------------- Natural terrain & target terrain ----------------

function smoothPeak(x, z, px, pz, radius, height, power = 1.5) {
  const d = Math.hypot(x - px, z - pz);
  if (d >= radius) return 0;
  return height * Math.pow(1 - smoothstep(0, radius, d), power);
}

function plainBaseHeight(x, z) {
  const und = (fbm(x * 0.012 + 4.2, z * 0.012 - 1.7, 3) - 0.5) * 3.0;
  return MT.plainY + und;
}

function mountainMassHeight(x, z, hPlain) {
  // Hill of Guard base terraces (1..7) with steps tucked under wall footprints.
  const dx = x - MT.cx, dz = z - MT.cz;
  const r = Math.hypot(dx, dz);
  let h = hPlain;
  for (let k = 1; k <= 7; k++) {
    const rMid = tierRin(k) + MT.wallT[k - 1] * 0.5;
    h = lerp(h, tierY(k), 1 - smoothstep(rMid - 0.9, rMid + 0.9, r));
  }
  // Outer Othram plinth slope from plain up to Y1 outside wall footprint
  const outR0 = tierRin(1) + MT.wallT[0] * 0.5 + 1.5, outR1 = outR0 + 22;
  if (r >= rMidOuterPlinthStart() && r < outR1 + 0.01) {
    const wPlinth = 1 - smoothstep(outR0, outR1, r);
    h = Math.max(h, lerp(hPlain, tierY(1), wPlinth));
  }

  // Eastern "ship-keel" stone spur along +X axis (angle 0), bisecting levels 2..6
  const angAbs = Math.abs(Math.atan2(dz, dx));
  if (r >= MT.keelInnerR && r <= MT.keelOuterR + 6 && angAbs < 0.24) {
    const u = clamp((r - MT.keelInnerR) / (MT.keelOuterR - MT.keelInnerR), 0, 1);
    const halfW = lerp(13.5, 22, u) + 5;
    const latW = 1 - smoothstep(halfW - 6, halfW + 4, Math.abs(dz));
    // Keel crest sits well above each ramp crossing (~Y7 at inner end, ~Y3+18 at outer end)
    const crest = lerp(tierY(7) + 9, tierY(2) + 26, Math.pow(u, 1.15));
    const hKeel = lerp(h, Math.max(h, crest), latW * smoothstep(0.24, 0.10, angAbs));
    h = hKeel;
  }

  // Western mountain shoulder rock above/outside wall 5 on Mindolluin flank (outside Hallows band)
  if (r > 158 && r < 245 && Math.abs(Math.atan2(dz, dx)) > 2.05) {
    const shW = smoothstep(158, 170, r) * (1 - smoothstep(222, 245, r)) * smoothstep(2.05, 2.35, Math.abs(Math.atan2(dz, dx)));
    h = lerp(h, Math.max(h, MT.hallowsY + 4), shW * 0.4);
  }

  // Mindolluin main massif (west-northwest peak) & White Mountain flanking spurs
  const m1 = smoothPeak(x, z, -535, MT.cz - 25, 310, 520, 1.32);
  const m2 = smoothPeak(x, z, -560, MT.cz - 315, 265, 385, 1.38);
  const m3 = smoothPeak(x, z, -555, MT.cz + 335, 270, 375, 1.38);
  const ridgeN = smoothPeak(x, z, -655, MT.cz - 40, 220, 360, 1.3);
  const mountain = Math.max(m1, m2, m3, ridgeN);
  if (mountain > 1) {
    const rough = (fbm(x * 0.018 + 11, z * 0.018 - 7, 4) - 0.45) * 38 * clamp(mountain / 200, 0.2, 1);
    const mx = -360; // keep city & Hallows shoulder clear of main peak
    const sideMask = smoothstep(mx + 25, mx - 75, x);
    h += (mountain + rough) * sideMask;
  }
  return h;
}

function rMidOuterPlinthStart() {
  return tierRin(1) + MT.wallT[0] * 0.5 + 1.5;
}

function applyAnduinCarve(h, x, z) {
  const cxA = anduinCenterX(z);
  const wy = anduinWaterY(z);
  const dx = Math.abs(x - cxA);
  // Smooth ends into rocky pools at z0+14 and z1-14 so channel never cuts rect border open
  const endMask = smoothstep(MINAS_TIRITH_RECT.z0 + 2, MINAS_TIRITH_RECT.z0 + 28, z) * (1 - smoothstep(MINAS_TIRITH_RECT.z1 - 28, MINAS_TIRITH_RECT.z1 - 2, z));
  const hw = MT.anduinHalfW;
  const wOut = (z > 1915 && z < 2035) ? hw + 26 : hw + 13;
  if (dx >= wOut || endMask <= 0) return h;
  const bedY = wy - 3.8;
  const profY = dx <= hw ? bedY : lerp(bedY, h, smoothstep(hw, wOut, dx));
  const w = endMask * (1 - smoothstep(hw, wOut, dx) * 0) * (dx <= hw ? 1 : 1 - smoothstep(hw, wOut, dx));
  return Math.min(h, lerp(h, profY, w));
}

function distToPolyline2D(x, z, pts, closed = false) {
  let best = Infinity, bestT = 0, bestS = 0, acc = 0;
  const n = closed ? pts.length : pts.length - 1;
  for (let i = 0; i < n; i++) {
    const a = pts[i], b = pts[(i + 1) % pts.length];
    const vx = b[0] - a[0], vz = b[1] - a[1];
    const l2 = vx * vx + vz * vz || 1;
    const t = clamp(((x - a[0]) * vx + (z - a[1]) * vz) / l2, 0, 1);
    const qx = a[0] + vx * t, qz = a[1] + vz * t;
    const d = Math.hypot(x - qx, z - qz);
    const segLen = Math.sqrt(l2);
    if (d < best) { best = d; bestT = t; bestS = acc + segLen * t; }
    acc += segLen;
  }
  return { d: best, s: bestS, t: bestT, total: acc };
}

export const RAMMAS_LOOP = [
  [446, 1590], [446, 1650], [438, 1800], [330, 1965], [140, 2060], [-140, 2068], [-345, 1975],
  [-418, 1790], [-418, 1450], [-355, 1265], [-160, 1175], [120, 1168], [310, 1235], [420, 1405],
];
export const NORTHWAY_ROAD = [[-20, 1142], [-20, 1171.5], [40, 1235], [175, 1305], [288, 1465], [312, 1595]];
export const SOUTH_HARLOND_ROAD = [[0, 2098], [0, 2064], [95, 2042], [255, 2015], [392, 1988], [444, 1978]];

function pointOnRammasAtEdge(edgeIdx, t) {
  const a = RAMMAS_LOOP[edgeIdx], b = RAMMAS_LOOP[(edgeIdx + 1) % RAMMAS_LOOP.length];
  return { x: lerp(a[0], b[0], t), z: lerp(a[1], b[1], t) };
}

export const RAMMAS_GATES = [
  { id: 'rammas_east_gate', nameEn: 'Rammas East Gate', ...pointOnRammasAtEdge(0, 0.5), halfW: 8.0 },
  { id: 'rammas_north_gate', nameEn: 'Northway Gate', ...pointOnRammasAtEdge(10, 0.5), halfW: 5.5 },
  { id: 'rammas_south_gate', nameEn: 'South Road & Harlond Gate', ...pointOnRammasAtEdge(4, 0.5), halfW: 5.5 },
];

// Polyline sub-segments along closed Rammas loop excluding gate openings
export function computeRammasWallSegments() {
  const loop = RAMMAS_LOOP;
  // Build cumulative arclength table
  const cum = [0];
  let total = 0;
  for (let i = 0; i < loop.length; i++) {
    const a = loop[i], b = loop[(i + 1) % loop.length];
    total += Math.hypot(b[0] - a[0], b[1] - a[1]);
    cum.push(total);
  }
  // Point at arclength s
  const atS = (s) => {
    s = ((s % total) + total) % total;
    for (let i = 0; i < loop.length; i++) {
      if (s <= cum[i + 1] + 1e-6) {
        const a = loop[i], b = loop[(i + 1) % loop.length];
        const segL = cum[i + 1] - cum[i] || 1;
        const t = clamp((s - cum[i]) / segL, 0, 1);
        const dx = (b[0] - a[0]) / segL, dz = (b[1] - a[1]) / segL;
        return { x: a[0] + (b[0] - a[0]) * t, z: a[1] + (b[1] - a[1]) * t, dx, dz, rotY: Math.atan2(dx, dz) };
      }
    }
    const a = loop[0];
    return { x: a[0], z: a[1], dx: 0, dz: 1, rotY: 0 };
  };
  const gateS = RAMMAS_GATES.map((g) => {
    let bestD = Infinity, bestS = 0;
    for (let i = 0; i < loop.length; i++) {
      const a = loop[i], b = loop[(i + 1) % loop.length];
      const vx = b[0] - a[0], vz = b[1] - a[1], l2 = vx * vx + vz * vz || 1;
      const t = clamp(((g.x - a[0]) * vx + (g.z - a[1]) * vz) / l2, 0, 1);
      const d = Math.hypot(g.x - (a[0] + vx * t), g.z - (a[1] + vz * t));
      if (d < bestD) { bestD = d; bestS = cum[i] + Math.sqrt(l2) * t; }
    }
    g.s = bestS;
    g.wallRotY = atS(bestS).rotY;
    g.roadRotY = g.wallRotY + Math.PI / 2;
    return bestS;
  });
  // Cut intervals of s to omit (gate gaps)
  const cuts = gateS.map((s, i) => ({ lo: s - RAMMAS_GATES[i].halfW - 0.4, hi: s + RAMMAS_GATES[i].halfW + 0.4 })).sort((a, b) => a.lo - b.lo);
  const allowed = [];
  let cursor = 0;
  for (const c of cuts) {
    if (c.hi <= cursor) continue;
    if (c.lo > cursor) allowed.push([cursor, Math.min(c.lo, total)]);
    cursor = Math.max(cursor, c.hi);
  }
  if (cursor < total) allowed.push([cursor, total]);
  const out = [];
  for (const [s0, s1] of allowed) {
    const L = s1 - s0;
    if (L < 1.5) continue;
    const n = Math.max(1, Math.ceil(L / 13));
    for (let i = 0; i < n; i++) {
      const pA = atS(s0 + (L * i) / n), pB = atS(s0 + (L * (i + 1)) / n);
      const chordLen = Math.hypot(pB.x - pA.x, pB.z - pA.z);
      const mx = (pA.x + pB.x) * 0.5, mz = (pA.z + pB.z) * 0.5;
      const rotY = Math.atan2(pB.x - pA.x, pB.z - pA.z);
      out.push({ x: mx, z: mz, len: chordLen + 0.12, rotY, chordLen, pA, pB });
    }
  }
  return out;
}

export const MT_RAMMAS_SEGMENTS = computeRammasWallSegments();

export function minasTirithNaturalHeight(x, z) {
  const hPlain = plainBaseHeight(x, z);
  let h = mountainMassHeight(x, z, hPlain);
  // Pelennor processional causeway flat ground along z = CZ outside Great Gate (dry land only; river carved below afterwards)
  if (x > MT.cx + 220 && x < 540 && Math.abs(z - MT.cz) < 28) {
    const wC = (1 - smoothstep(12, 26, Math.abs(z - MT.cz))) * smoothstep(MT.cx + 220, MT.cx + 245, x);
    h = lerp(h, MT.plainY, wC);
  }
  // Northway & South-Harlond approach roads graded flat along centreline (outside river channel)
  for (const rp of [NORTHWAY_ROAD, SOUTH_HARLOND_ROAD]) {
    const rd = distToPolyline2D(x, z, rp, false);
    if (rd.d < 22) {
      const wR = 1 - smoothstep(8, 22, rd.d);
      h = lerp(h, MT.plainY, wR);
    }
  }
  // Rammas wall foundation bench graded to plainY along closed loop (prevents wall feet floating on bumps)
  const ramD = distToPolyline2D(x, z, RAMMAS_LOOP, true);
  if (ramD.d < 20) {
    const wR = 1 - smoothstep(8, 20, ramD.d);
    h = lerp(h, MT.plainY, wR);
  }
  // Hallows Silent Street arc-sector flat bench (between wall 6 outer face r=133 and wall 5 inner face r=154)
  {
    const dxH = x - MT.cx, dzH = z - MT.cz, rH = Math.hypot(dxH, dzH);
    const ang = Math.atan2(dzH, dxH);
    const dAng = Math.abs(Math.atan2(Math.sin(ang - Math.PI), Math.cos(ang - Math.PI)));
    const wR = smoothstep(131.5, 134.2, rH) * (1 - smoothstep(153.0, 155.5, rH));
    const wA = 1 - smoothstep(0.86, 1.04, dAng);
    if (wR * wA > 0) h = lerp(h, MT.hallowsY - 0.45, wR * wA);
  }
  h = applyAnduinCarve(h, x, z);
  // Morgulduin stream bed continuation into confluence (east of x=450 along morgulduin line)
  if (x > 448 && x < 540 && z > 1364 && z < 1416) {
    // Approximate morgulduin centerline between (560,1391) and (460,1400)
    const zStream = 1391 + (560 - x) * 0.09;
    const dS = Math.abs(z - zStream);
    if (dS < 9) {
      const wS = (1 - smoothstep(4, 9, dS)) * smoothstep(448, 470, x);
      h = lerp(h, 7.4, wS);
    }
  }
  return h;
}

export function minasTirithTargetHeight(x, z) {
  let h = minasTirithNaturalHeight(x, z);
  const rb = roadBenchTarget(x, z);
  if (rb) h = lerp(h, Math.min(h, rb.bench), rb.w);
  // Flat thresholds under Rammas outer wall gates (never cut into Anduin river channel)
  for (const g of RAMMAS_GATES) {
    const dx = x - g.x, dz = z - g.z;
    const lx = dx * Math.cos(g.roadRotY) - dz * Math.sin(g.roadRotY);
    const lz = dx * Math.sin(g.roadRotY) + dz * Math.cos(g.roadRotY);
    if (Math.abs(lx) < g.halfW + 4 && Math.abs(lz) < 14) {
      const wx = 1 - smoothstep(g.halfW, g.halfW + 4, Math.abs(lx));
      const wz = 1 - smoothstep(9, 14, Math.abs(lz));
      h = lerp(h, Math.min(h, MT.plainY - 0.65), wx * wz);
    }
  }
  return h;
}

export function minasTirithBorderHeight(x, z) {
  if (x >= MORDOR_RECT.x0 && x <= MORDOR_RECT.x1 && z >= MORDOR_RECT.z0 && z <= MORDOR_RECT.z1) {
    return mordorTargetHeight(x, z);
  }
  return terrainHeight(x, z);
}

export function minasTirithFinalHeight(x, z) {
  const w = minasTirithRectWeight(x, z);
  if (w >= 1) return minasTirithTargetHeight(x, z);
  const hb = minasTirithBorderHeight(x, z);
  if (w <= 0) return hb;
  return lerp(hb, minasTirithTargetHeight(x, z), w);
}

// ---------------- Wall, gate & collider spec ----------------

export function getTierGateOpenings(k) {
  const Rm = tierRin(k) + MT.wallT[k - 1] * 0.5;
  const list = [{ angle: MT.gateAngle[k - 1], halfAng: (MT.gateHalfW[k - 1] + 0.35) / Rm, kind: 'main' }];
  if (k === 6) {
    list.push({ angle: MT.fenHollenAngle, halfAng: (MT.fenHollenHalfW + 0.25) / Rm, kind: 'fenHollen' });
  }
  return list;
}

// Angular partition avoiding all gate openings: returns array of [a0, a1] wall arc spans (radians)
export function computeWallArcSpans(k) {
  const TAU = Math.PI * 2;
  const intervals = [];
  for (const o of getTierGateOpenings(k)) {
    const a = ((o.angle % TAU) + TAU) % TAU;
    const lo = a - o.halfAng, hi = a + o.halfAng;
    if (lo < 0) intervals.push([0, hi], [lo + TAU, TAU]);
    else if (hi > TAU) intervals.push([lo, TAU], [0, hi - TAU]);
    else intervals.push([lo, hi]);
  }
  intervals.sort((x, y) => x[0] - y[0]);
  const spans = [];
  let cursor = 0;
  for (const [lo, hi] of intervals) {
    if (hi <= cursor) continue;
    const startGap = Math.max(cursor, lo);
    if (startGap > cursor + 1e-6) spans.push([cursor, Math.min(startGap, TAU)]);
    cursor = Math.min(TAU, Math.max(cursor, hi));
  }
  if (cursor < TAU - 1e-6) spans.push([cursor, TAU]);
  return spans;
}

// ---------------- Playable union & Gondor atmosphere pocket registration ----------------

let installed = false;
export function installMinasTirithWorldLink() {
  if (installed) return false;
  installed = true;
  // City + Pelennor playable circle (covers city R~276, Rammas R~430-465 and inner Pelennor)
  registerPlayableCircle(MT.cx, MT.cz, 505);
  // Anduin bridge + eastern Osgiliath bank + trail link back to West Trail (capsule follows polyline)
  const linkRoute = [[414, 1620], [452, 1620], [478, 1620], [496, 1620], ...GONDOR_EAST_LINK];
  registerPlayableCapsuleRoute('osgiliathBridge', linkRoute, 50);
  registerPlayableCircle(552, 1555, 58);
  registerPlayableCapsuleRoute('gondorEastLink', GONDOR_EAST_LINK, 40);
  registerPlayableCapsuleRoute('harlondRoad', [
    [0, 2064], [95, 2042], [255, 2015], [358, 2002], [398, 1986], [430, 1968],
    [HARLOND_QUAY.cx, HARLOND_QUAY.cz], [HARLOND_QUAY.cx + 18, HARLOND_QUAY.cz], [HARLOND_QUAY.cx + 18, HARLOND_QUAY.cz + 22],
  ], 36);
  // Gondor green pocket centred on city: lush Pelennor without Mordor red ash, fading toward Morgul Vale east
  setGondorGreenPocket({ cx: MT.cx, cz: MT.cz, innerR: 380, outerR: 640 });
  return true;
}

installMinasTirithWorldLink();

// ---------------- Canonical Tower spiral stair & shared walk polylines ----------------
export const TOWER_SPIRAL = {
  rCenter: 5.85, halfW: 1.95, aStart: Math.PI / 2 + 0.45, turns: 1.45, rise: 24, coreR: 3.5,
};
export function towerSpiralEndAngle() {
  return TOWER_SPIRAL.aStart + TOWER_SPIRAL.turns * Math.PI * 2;
}
export function sampleTowerSpiralWalkPoints(towerSpec, n = 96) {
  const y0 = towerSpec.y;
  const out = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    const a = TOWER_SPIRAL.aStart + t * TOWER_SPIRAL.turns * Math.PI * 2;
    out.push([towerSpec.x + Math.cos(a) * TOWER_SPIRAL.rCenter, y0 + TOWER_SPIRAL.rise * t, towerSpec.z + Math.sin(a) * TOWER_SPIRAL.rCenter]);
  }
  return out;
}
function densifyPolyline(anchors, maxStep = 2.4) {
  const out = [anchors[0].slice()];
  for (let i = 1; i < anchors.length; i++) {
    const a = out[out.length - 1], b = anchors[i];
    const d = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
    const n = Math.max(1, Math.ceil(d / maxStep));
    for (let k = 1; k <= n; k++) {
      const t = k / n;
      out.push([lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)]);
    }
  }
  return out;
}
export function getMinasTirithMainWalkPoints() {
  const anchors = [[490, MT.plainY, MT.cz]];
  const pushSegPts = (tags) => {
    const tagSet = new Set(tags);
    for (const s of MT_ROAD_SEGMENTS) {
      if (!tagSet.has(s.tag)) continue;
      anchors.push([s.p1[0], s.p1[2], s.p1[1]]);
    }
  };
  pushSegPts(['pelennorCauseway', 'greatGateApproach', 'greatGateThreshold']);
  for (let k = 1; k <= 6; k++) pushSegPts([`tierRamp${k}`, `gateThreshold${k + 1}`]);
  const Y7 = tierY(7);
  anchors.push([MT.cx + 76, Y7, MT.cz], [MT.cx + 46, Y7, MT.cz]);
  return densifyPolyline(anchors, 2.4);
}
function polylineForTags(tags) {
  const tagSet = new Set(tags);
  const anchors = [];
  for (const s of MT_ROAD_SEGMENTS) {
    if (!tagSet.has(s.tag)) continue;
    if (!anchors.length) anchors.push([s.p0[0], s.p0[2], s.p0[1]]);
    anchors.push([s.p1[0], s.p1[2], s.p1[1]]);
  }
  return densifyPolyline(anchors, 2.2);
}
export function getHarlondWalkPoints() {
  return polylineForTags(['harlondDescent', 'harlondQuay']);
}
export function getHallowsDescentWalkPoints() {
  return polylineForTags(['fenHollenThreshold', 'hallowsDescent', 'hallowsArrival']);
}
