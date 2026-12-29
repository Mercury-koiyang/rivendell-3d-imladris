// Pure deterministic Mordor geography, trails, hazards and playable bounds.
// No THREE, no DOM, no physics import (avoids circular dependencies and runs directly in Node).
// Axes: +X east, +Z south, -Z north, +Y up. Units: metres.

export const MORDOR_RECT = { x0: 60, x1: 2020, z0: 70, z1: 2340 };
export const ORODRUIN = { x: 1100, z: 1410, baseR: 205, craterR: 23, baseY: 40, height: 315, lavaY: 323 };
export const BARAD_DUR = { x: 1325, z: 1255, groundY: 128, floorY: 128.2, westGateX: 1270, outerPlinthX: 1248, crownY: 560, eyeY: 628 };
export const MORANNON = { x: 960, z: 920, x0: 822, x1: 1098, gateX0: 940, gateX1: 980, wallH: 46 };
export const ISENMOUTHE = { x: 960, z: 1150, ditchZ0: 1158, ditchZ1: 1172, bridgeY: 30.2 };
export const MINAS_MORGUL = { x: 655, z: 1490, y: 22 };
export const CIRITH_UNGOL = { x: 1012, z: 1628, y: 96 };
export const MORDOR_CENTRE = { x: 1130, z: 1340, r: 820 };

const TAU = Math.PI * 2;
const GROTTO_SITE_X = 684;
const GROTTO_SITE_Z = 1408;
const STAIR_FOOT_X = 680;
const STAIR_FOOT_Z = 1424;
const NURN_RAMP_START_X = 1120;
const NURN_RAMP_START_Z = 1640;

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

function smoothstep(e0, e1, x) {
  const t = clamp((x - e0) / (e1 - e0), 0, 1);
  return t * t * (3 - 2 * t);
}

function lerp(a, b, t) {
  return a + (b - a) * t;
}

function bearingDeg(ax, az, bx, bz) {
  return (Math.atan2(bx - ax, -(bz - az)) * 180 / Math.PI + 360) % 360;
}

function hash2(ix, iz) {
  let h = (Math.imul(ix, 374761393) + Math.imul(iz, 668265263)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h = h ^ (h >>> 16);
  return (h >>> 0) / 4294967296;
}

function valueNoise(x, z) {
  const ix = Math.floor(x), iz = Math.floor(z);
  const fx = x - ix, fz = z - iz;
  const ux = fx * fx * (3 - 2 * fx), uz = fz * fz * (3 - 2 * fz);
  const a = hash2(ix, iz), b = hash2(ix + 1, iz);
  const c = hash2(ix, iz + 1), d = hash2(ix + 1, iz + 1);
  return lerp(lerp(a, b, ux), lerp(c, d, ux), uz);
}

function fbm(x, z, octaves) {
  let sum = 0, amp = 0.5, norm = 0, fx = x, fz = z;
  for (let i = 0; i < octaves; i++) {
    sum += amp * valueNoise(fx, fz);
    norm += amp;
    amp *= 0.5;
    fx = fx * 2.03 + 17.1;
    fz = fz * 2.03 - 11.7;
  }
  return sum / norm;
}

function ridged(x, z) {
  return 1 - Math.abs(2 * valueNoise(x, z) - 1);
}

function rectMask(x, z, x0, x1, z0, z1, fade) {
  return smoothstep(x0 - fade, x0, x) * (1 - smoothstep(x1, x1 + fade, x)) *
    smoothstep(z0 - fade, z0, z) * (1 - smoothstep(z1, z1 + fade, z));
}

function projectSegment(x, z, ax, az, bx, bz) {
  const dx = bx - ax, dz = bz - az;
  const l2 = dx * dx + dz * dz;
  const t = l2 > 1e-12 ? clamp(((x - ax) * dx + (z - az) * dz) / l2, 0, 1) : 0;
  const qx = ax + dx * t, qz = az + dz * t;
  return { t, qx, qz, d: Math.hypot(x - qx, z - qz) };
}

function pointSegDist2D(px, pz, ax, az, bx, bz) {
  return projectSegment(px, pz, ax, az, bx, bz).d;
}

function orient2D(ax, az, bx, bz, cx, cz) {
  return (bx - ax) * (cz - az) - (bz - az) * (cx - ax);
}

export function segmentSegDist(ax, az, bx, bz, cx, cz, dx, dz) {
  const o1 = orient2D(ax, az, bx, bz, cx, cz);
  const o2 = orient2D(ax, az, bx, bz, dx, dz);
  const o3 = orient2D(cx, cz, dx, dz, ax, az);
  const o4 = orient2D(cx, cz, dx, dz, bx, bz);
  if (((o1 > 0 && o2 < 0) || (o1 < 0 && o2 > 0)) && ((o3 > 0 && o4 < 0) || (o3 < 0 && o4 > 0))) return 0;
  return Math.min(
    pointSegDist2D(ax, az, cx, cz, dx, dz),
    pointSegDist2D(bx, bz, cx, cz, dx, dz),
    pointSegDist2D(cx, cz, ax, az, bx, bz),
    pointSegDist2D(dx, dz, ax, az, bx, bz),
  );
}

function makeRouteIndex(routes) {
  const list = [];
  for (const [routeId, pts] of Object.entries(routes)) {
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i], b = pts[i + 1];
      const dx = b[0] - a[0], dz = b[1] - a[1];
      list.push({ routeId, ax: a[0], az: a[1], ay: a[2] ?? 0, bx: b[0], bz: b[1], by: b[2] ?? 0, dx, dz, l2: dx * dx + dz * dz });
    }
  }
  return list;
}

const SEG_SCRATCH = { d: 0, y: 0, t: 0, qx: 0, qz: 0, routeId: '' };
function closestOnIndex(x, z, index, out = SEG_SCRATCH) {
  let bestD = Infinity, bestY = 0, bestT = 0, bestQx = 0, bestQz = 0, bestRoute = '';
  for (let i = 0; i < index.length; i++) {
    const s = index[i];
    const t = s.l2 > 1e-12 ? clamp(((x - s.ax) * s.dx + (z - s.az) * s.dz) / s.l2, 0, 1) : 0;
    const qx = s.ax + s.dx * t, qz = s.az + s.dz * t;
    const ddx = x - qx, ddz = z - qz;
    const d2 = ddx * ddx + ddz * ddz;
    if (d2 < bestD) {
      bestD = d2;
      bestY = s.ay + (s.by - s.ay) * t;
      bestT = t;
      bestQx = qx;
      bestQz = qz;
      bestRoute = s.routeId;
    }
  }
  out.d = Math.sqrt(bestD);
  out.y = bestY;
  out.t = bestT;
  out.qx = bestQx;
  out.qz = bestQz;
  out.routeId = bestRoute;
  return out;
}

export function createGridTriangleSampler(X, Z, heights) {
  const nx = X.length, nz = Z.length;
  const xMin = X[0], xMax = X[nx - 1], zMin = Z[0], zMax = Z[nz - 1];
  return function sample(x, z) {
    if (x < xMin || x > xMax || z < zMin || z > zMax) return NaN;
    let lo = 0, hi = nx - 1;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (X[mid] <= x) lo = mid; else hi = mid;
    }
    const ix = Math.min(lo, nx - 2);
    lo = 0; hi = nz - 1;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (Z[mid] <= z) lo = mid; else hi = mid;
    }
    const iz = Math.min(lo, nz - 2);
    const u = (x - X[ix]) / (X[ix + 1] - X[ix]);
    const v = (z - Z[iz]) / (Z[iz + 1] - Z[iz]);
    const row0 = iz * nx, row1 = (iz + 1) * nx;
    const a = heights[row0 + ix], b = heights[row0 + ix + 1];
    const c = heights[row1 + ix], d = heights[row1 + ix + 1];
    if (u + v <= 1) return a + (b - a) * u + (c - a) * v;
    return d + (c - d) * (1 - u) + (b - d) * (1 - v);
  };
}

const ORO_RIM_R = ORODRUIN.craterR + 4;
const ORO_RIM_PEAK_Y = 352;

export function orodruinSurfaceY(x, z) {
  const r = Math.hypot(x - ORODRUIN.x, z - ORODRUIN.z);
  if (r >= ORODRUIN.baseR) {
    return ORODRUIN.baseY + 4.5 * (fbm(x * 0.03, z * 0.03, 2) - 0.5) * 2 * smoothstep(ORODRUIN.baseR, ORODRUIN.baseR + 18, r);
  }
  if (r <= ORODRUIN.craterR) return ORODRUIN.lavaY - 3.5;
  if (r < ORO_RIM_R) {
    const t = smoothstep(ORODRUIN.craterR, ORO_RIM_R, r);
    return (ORODRUIN.lavaY - 3.5) + (ORO_RIM_PEAK_Y - (ORODRUIN.lavaY - 3.5)) * t;
  }
  const base = ORODRUIN.baseY + (ORO_RIM_PEAK_Y - ORODRUIN.baseY) *
    Math.pow((ORODRUIN.baseR - r) / (ORODRUIN.baseR - ORO_RIM_R), 1.55);
  const angle = Math.atan2(z - ORODRUIN.z, x - ORODRUIN.x);
  const gullyFade = smoothstep(ORO_RIM_R, ORO_RIM_R + 18, r) * (1 - smoothstep(ORODRUIN.baseR - 26, ORODRUIN.baseR, r));
  const gully = 6 * Math.sin(9 * angle + valueNoise(x * 0.02, z * 0.02) * 2) * gullyFade;
  return base + gully;
}

export const SE_MAIN_TRAIL = [
  [72, 88, 9.4], [105, 122, 15], [155, 172, 28], [205, 210, 58], [262, 270, 105], [330, 352, 62],
  [412, 442, 40], [452, 486, 26], [482, 516, 18], [520, 556, 4.2], [560, 596, 3.8], [610, 646, 3.8],
  [662, 696, 3.9], [712, 742, 7], [752, 776, 10], [862, 838, 18], [905, 858, 20], [935, 868, 21],
  [960, 888, 22], [960, 940, 24], [960, 1045, 26], [960, 1130, 30], [960, 1144, 30.2], [960, 1184, 30.6], [965, 1218, 35],
];

export const SOUTH_MEADOW_APPROACH = [[0, 54], [8, 64], [12, 80], [20, 88], [72, 88]];

export const SE_BARAD_BRANCH = [[965, 1218, 35], [1060, 1192, 40], [1150, 1186, 50], [1182, 1194, 60]];

const CAUSEWAY_PHI_START = -2.05;
const CAUSEWAY_R_START = 218;
const CAUSEWAY_FOOT_X = ORODRUIN.x + Math.cos(CAUSEWAY_PHI_START) * CAUSEWAY_R_START;
const CAUSEWAY_FOOT_Z = ORODRUIN.z + Math.sin(CAUSEWAY_PHI_START) * CAUSEWAY_R_START;

export const WEST_TRAIL = [[752, 776, 10], [712, 950, 14], [678, 1120, 18], [662, 1310, 20], [668, 1465, 22]];

export const MORGUL_BRIDGE = {
  x: 662 + 6 * (70 / 155),
  z: 1380,
  y: 21.2,
  roadHalfW: 5,
  streamHalfLen: 13,
};

export const CAMPS = [
  { id: 'slag_camp', nameEn: 'Slag-hill War Camp', nameZh: '黑门渣山战营', x: 842, z: 820, r: 30, banner: [830, 812], faction: 'mordor', sourceNote: 'Book: Slag-hills / Desolation of the Morannon (LotR, The Two Towers, Book IV ch.2).' },
  { id: 'udun_camp', nameEn: 'Udun Mustering Camp', nameZh: '乌顿谷集结营', x: 915, z: 1048, r: 34, banner: [906, 1040], faction: 'mordor', sourceNote: 'Book: Udun valley used as Orc mustering ground inside Morannon.' },
  { id: 'isen_camp', nameEn: 'Iron-mouth Garrison', nameZh: '铁颚门守军营', x: 1012, z: 1120, r: 28, banner: [1018, 1114], faction: 'mordor', sourceNote: 'Book: Carach Angren (Isenmouthe) spurs held by forts and iron fence.' },
  { id: 'gorgoroth_camp', nameEn: 'Gorgoroth Ash Pits', nameZh: '戈埚洛斯灰坑营', x: 1335, z: 1415, r: 36, banner: [1328, 1408], faction: 'mordor', sourceNote: 'Book: Plateau of Gorgoroth scarred by Orc pits, huts and camps.' },
  { id: 'road_camp', nameEn: 'Saurons Road Forge Camp', nameZh: '索伦大道锻造营', x: 1225, z: 1175, r: 30, banner: [1218, 1168], faction: 'mordor', sourceNote: 'Book: roads and camps linking Barad-dur, Black Gate and Orodruin.' },
  { id: 'barad_camp', nameEn: 'Barad-dur Outer Garrison', nameZh: '巴拉督尔外营', x: 1310, z: 1350, r: 30, banner: [1312, 1342], faction: 'mordor', sourceNote: 'Film/LEGO reconstruction: outer barracks south of Dark Tower spur.' },
  { id: 'morgul_camp', nameEn: 'Morgul Vale Garrison', nameZh: '魔古尔山谷守军营', x: 708, z: 1440, r: 30, banner: [712, 1434], faction: 'morgul', sourceNote: 'Book: Minas Morgul garrison and Morgul Vale host.' },
];

export const SPECIAL_SPAWNS = [
  { id: 'mouth_of_sauron', type: 'mouth_of_sauron', nameEn: 'Mouth of Sauron', nameZh: '索伦之口', title: 'Lieutenant of the Morannon', x: 992, z: 950, refY: 28 },
  { id: 'shagrat', type: 'captain', nameEn: 'Shagrat', nameZh: '沙格拉特', title: 'Uruk-chieftain of Cirith Ungol', x: 1012, z: 1620, platformHint: 'cirith_courtyard', refY: 98 },
  { id: 'gorbag', type: 'captain', nameEn: 'Gorbag', nameZh: '戈尔巴格', title: 'Captain of Minas Morgul', x: 664, z: 1470, platformHint: 'morgul_court', refY: 24 },
  { id: 'gothmog', type: 'gothmog', nameEn: 'Gothmog', nameZh: '勾斯魔格', title: 'Lieutenant of Morgul', x: 1332, z: 1255, platformHint: 'barad_hall', refY: 130 },
  { id: 'troll_udun', type: 'troll', nameEn: 'Gate-Troll Brute', nameZh: '魔甲食人妖', title: 'Udun Siege Troll', x: 986, z: 1078, refY: 30 },
  { id: 'troll_gorgoroth', type: 'troll', nameEn: 'Ash-Pit Troll', nameZh: '灰坑巨魔', title: 'Gorgoroth War Troll', x: 1370, z: 1445, refY: 45 },
];

const FOOT_N0 = fbm(72 * 0.025, 88 * 0.025, 3);

export function mordorNaturalHeight(x, z) {
  let h = 40 + 8 * (fbm(x * 0.009, z * 0.009, 3) - 0.5);

  const mFoot = rectMask(x, z, 30, 275, 40, 305, 45);
  if (mFoot > 0) {
    const footH = 9.4 + 0.055 * (x - 72) + 0.03 * (z - 88) + 2.4 * (fbm(x * 0.025, z * 0.025, 3) - FOOT_N0);
    h = lerp(h, footH, mFoot);
  }

  // Flanking saddle peaks framing Misty Saddle Pass (262,270).
  const dPeakA = Math.hypot(x - 218, z - 236);
  const dPeakB = Math.hypot(x - 308, z - 296);
  const mPass = rectMask(x, z, 165, 345, 190, 330, 40);
  if (mPass > 0) {
    const saddleBase = 102 + 5 * (fbm(x * 0.04, z * 0.04, 2) - 0.5);
    const peaks = 152 * Math.exp(-Math.pow(dPeakA / 30, 2)) + 150 * Math.exp(-Math.pow(dPeakB / 30, 2));
    h = lerp(h, saddleBase + peaks, mPass);
  }

  const mBrown = rectMask(x, z, 298, 366, 318, 398, 26);
  if (mBrown > 0) h = lerp(h, 63 + 24 * (fbm(x * 0.03, z * 0.03, 3) - 0.5), mBrown);

  const mEmyn = rectMask(x, z, 382, 502, 412, 542, 28);
  if (mEmyn > 0) {
    const emynH = 36 + 92 * ridged(x * 0.022, z * 0.022) + 8 * (fbm(x * 0.06, z * 0.06, 2) - 0.5);
    h = lerp(h, emynH, mEmyn);
  }

  const mMarsh = rectMask(x, z, 490, 716, 530, 752, 34);
  if (mMarsh > 0) {
    const marshH = -0.4 + 3.8 * Math.max(0, fbm(x * 0.04, z * 0.04, 2) - 0.32);
    h = lerp(h, marshH, mMarsh);
  }

  const mDagor = rectMask(x, z, 705, 805, 735, 830, 24);
  if (mDagor > 0) h = lerp(h, 11 + 5 * (fbm(x * 0.03, z * 0.03, 2) - 0.5), mDagor);

  const mSlag = rectMask(x, z, 810, 930, 800, 900, 24);
  if (mSlag > 0) h = lerp(h, 17 + 24 * Math.pow(valueNoise(x * 0.05, z * 0.05), 1.5), mSlag);

  // Sheer Cirith Gorgor pass cliffs stand OUTSIDE the rampart ends (x<820 west, x>1100 east) so
  // the 46m Black Gate rampart spans the defile floor from cliff to cliff instead of burying its walls.
  const gateClear = smoothstep(934, 942, x) * (1 - smoothstep(978, 986, x));
  const shW = 128 * Math.exp(-Math.pow(Math.hypot((x - 786) * 1.1, (z - 922) * 0.85) / 32, 2)) * (1 - smoothstep(802, 822, x));
  const shE = 128 * Math.exp(-Math.pow(Math.hypot((x - 1134) * 1.1, (z - 922) * 0.85) / 32, 2)) * smoothstep(1098, 1118, x);
  h += (shW + shE) * gateClear;

  const dU = Math.hypot(x - 960, z - 1045);
  if (dU < 180) {
    const vMask = 1 - smoothstep(148, 180, dU);
    const gapN = rectMask(x, z, 942, 996, 895, 1005, 16);
    const gapS = rectMask(x, z, 950, 970, 1080, 1170, 14);
    const gap = Math.min(1, gapN + gapS);
    const rimW = Math.exp(-Math.pow((dU - 120) / 20, 2)) * (1 - gap);
    const valleyH = lerp(26 + 2 * (valueNoise(x * 0.05, z * 0.05) - 0.5), 120 + 12 * valueNoise(x * 0.04, z * 0.04), rimW);
    h = lerp(h, valleyH, vMask);
  }

  const spurW = 56 * Math.exp(-Math.pow(Math.hypot(x - 858, z - 1144) / 25, 2)) * (1 - smoothstep(872, 890, x));
  const spurE = 56 * Math.exp(-Math.pow(Math.hypot(x - 1062, z - 1144) / 25, 2)) * smoothstep(1030, 1048, x);
  h += (spurW + spurE) * (1 - smoothstep(1185, 1215, Math.abs(z - 1147)));

  const zC = 860 + 10 * Math.sin(x * 0.025);
  const erMask = smoothstep(1030, 1090, x) * (1 - smoothstep(1660, 1720, x));
  if (erMask > 0) {
    const p = Math.exp(-Math.pow((z - zC) / 21, 2));
    const crest = 182 + 58 * ridged(x * 0.035, 1.7);
    h = Math.max(h, lerp(h, crest, p * erMask));
  }

  const spurPts = [[1405, 1080, 208], [1370, 1170, 176], [1325, 1255, 134]];
  for (let i = 0; i < spurPts.length - 1; i++) {
    const a = spurPts[i], b = spurPts[i + 1];
    const pr = projectSegment(x, z, a[0], a[1], b[0], b[1]);
    const crest = lerp(a[2], b[2], pr.t);
    const w = Math.exp(-Math.pow(pr.d / 24, 2)) * (i === 1 ? 1 : 0.95);
    if (w > 1e-4) h = Math.max(h, lerp(h, crest, w));
  }

  const xWC = 832 + 8 * Math.sin(z * 0.022);
  const zWM = smoothstep(872, 912, z) * (1 - smoothstep(1618, 1662, z));
  if (zWM > 0) {
    const cirithNotch = 1 - 0.68 * Math.exp(-Math.pow((z - 1510) / 44, 2));
    const p = Math.exp(-Math.pow((x - xWC) / 23, 2)) * zWM * cirithNotch;
    const crest = 188 + 52 * valueNoise(3.3, z * 0.03);
    h = Math.max(h, lerp(h, crest, p));
  }

  const zSC = 1708 + 6 * Math.sin(x * 0.03);
  const xSM = smoothstep(800, 836, x) * (1 - smoothstep(1550, 1590, x));
  if (xSM > 0) {
    const notch = Math.exp(-Math.pow((x - 1280) / 72, 2));
    const notchTail = 1 - smoothstep(1706, 1736, z);
    const effAmp = (1 - 0.96 * notch * notchTail) * xSM;
    const p = Math.exp(-Math.pow((z - zSC) / 22, 2)) * effAmp;
    const crest = 186 + 44 * valueNoise(x * 0.03, 9.2);
    h = Math.max(h, lerp(h, lerp(h, 55, notch * notchTail), p));
  }

  // Overlook inner shoulder knoll north of notch.
  const dKnoll = Math.hypot((x - 1285) * 1.05, (z - 1658) * 1.15);
  h = Math.max(h, lerp(h, 103 + 4 * valueNoise(x * 0.05, z * 0.05), Math.exp(-Math.pow(dKnoll / 38, 2))));

  // Elongated mountain spur massif descending from southern mountain arm to Cirith Ungol pass (1012,1628),
  // connected ridge (not a cylinder mesa) supporting pass floor at y=96.
  {
    const ridgePts = [[998, 1724, 158], [1003, 1682, 122], [1012, 1628, 101]];
    for (let i = 0; i < ridgePts.length - 1; i++) {
      const a = ridgePts[i], b = ridgePts[i + 1];
      const pr = projectSegment(x, z, a[0], a[1], b[0], b[1]);
      const crest = lerp(a[2], b[2], pr.t);
      const w = Math.exp(-Math.pow(pr.d / 27, 2));
      if (w > 1e-4) h = Math.max(h, lerp(h, crest, w));
    }
    // Broader lower shoulder apron along the spur for natural mountain flanks.
    const prBase = projectSegment(x, z, 998, 1716, 1012, 1628);
    const wBase = Math.exp(-Math.pow(prBase.d / 44, 2));
    if (wBase > 1e-4) h = Math.max(h, lerp(h, lerp(92, 64, prBase.t), wBase * 0.85));
  }

  const mMorgaiZ = smoothstep(1195, 1220, z) * (1 - smoothstep(1455, 1485, z));
  if (mMorgaiZ > 0) {
    const xM = 888 + 5 * Math.sin(z * 0.04);
    const p = Math.exp(-Math.pow((x - xM) / 18, 2)) * mMorgaiZ;
    h = Math.max(h, lerp(h, 88, p));
  }
  const mMorgaiS = smoothstep(1568, 1592, z) * (1 - smoothstep(1635, 1665, z));
  if (mMorgaiS > 0) {
    const passGap = smoothstep(898, 914, x) * (1 - smoothstep(922, 938, x));
    const p = Math.exp(-Math.pow((x - 884) / 18, 2)) * mMorgaiS * (1 - passGap);
    h = Math.max(h, lerp(h, 84, p));
  }

  const dMG = Math.hypot(x - 660, z - 1485);
  if (dMG < 155) {
    const vMask = 1 - smoothstep(125, 155, dMG);
    const northGap = rectMask(x, z, 650, 684, 1360, 1475, 16);
    const westStreamGap = Math.exp(-Math.pow((z - (1382 + (x - 660) * 0.06)) / 14, 2)) * (1 - smoothstep(560, 590, x));
    const gap = Math.min(1, northGap + westStreamGap * (x < 600 ? 1 : 0));
    const ringW = Math.exp(-Math.pow((dMG - 108) / 20, 2)) * (1 - 0.85 * gap);
    const valeFloor = 22 + 3 * (fbm(x * 0.03, z * 0.03, 2) - 0.5);
    const bowlH = lerp(valeFloor, 72 + 10 * valueNoise(x * 0.04, z * 0.04), ringW);
    h = lerp(h, bowlH, vMask);
  }

  // Gentle open hillside alcove at Shelob grotto site so it sits on flat natural ground open to stairs & WEST_TRAIL.
  {
    const dG = Math.hypot(x - GROTTO_SITE_X, z - GROTTO_SITE_Z);
    if (dG < 42) {
      const wG = 1 - smoothstep(13, 38, dG);
      h = lerp(h, 22.2, wG);
    }
  }

  const mNurn = rectMask(x, z, 860, 1760, 1740, 2350, 90);
  if (mNurn > 0) {
    const e = Math.hypot((x - 1280) / 520, (z - 2190) / 230);
    const nurnSlope = 40 - 0.155 * (z - 1760) + 4 * (fbm(x * 0.012, z * 0.012, 2) - 0.5);
    const lakeBasin = lerp(-33 + 2.5 * e * e, nurnSlope, smoothstep(0.92, 1.25, e));
    h = lerp(h, lakeBasin, mNurn);
  }

  const rOro = Math.hypot(x - ORODRUIN.x, z - ORODRUIN.z);
  if (rOro < ORODRUIN.baseR + 30) {
    h = Math.max(h, orodruinSurfaceY(x, z));
  }

  // Morannon valley-floor bench along the rampart footprint and Towers-of-the-Teeth plinths
  // (flanking pass cliffs outside x<820 / x>1100 stay tall). Matches main trail grade along z.
  if (x > 800 && x < 1120 && z > 876 && z < 952) {
    const yLine = 22 + 2 * clamp((z - 888) / (940 - 888), 0, 1);
    const wB = smoothstep(814, 830, x) * (1 - smoothstep(1090, 1106, x)) *
      smoothstep(880, 898, z) * (1 - smoothstep(934, 952, z));
    if (wB > 0) h = lerp(h, yLine, wB);
  }
  for (const [tx, tz] of [[842, 896], [1078, 896]]) {
    const dT = Math.hypot(x - tx, z - tz);
    if (dT < 32) h = lerp(h, 22.0, 1 - smoothstep(17, 32, dT));
  }

  // Carach Angren cross-wall valley bench between the flanking meeting spurs, plus flat knolls for the two spur forts.
  if (x > 860 && x < 1060 && z > 1110 && z < 1160) {
    const yWall = 30 + 0.02 * (z - 1136);
    const wW = smoothstep(872, 884, x) * (1 - smoothstep(1036, 1048, x)) *
      smoothstep(1112, 1126, z) * (1 - smoothstep(1148, 1158, z));
    if (wW > 0) h = lerp(h, yWall, wW);
  }
  for (const [fx, fz] of [[882, 1126], [1044, 1136]]) {
    const dF = Math.hypot(x - fx, z - fz);
    if (dF < 18) h = lerp(h, 32.0, 1 - smoothstep(5.5, 18, dF));
  }

  return h;
}

const CAMP_PADS = CAMPS.map((c) => ({
  x: c.x, z: c.z,
  coreR: c.r * 0.55,
  fadeR: c.r * 0.9,
  y: mordorNaturalHeight(c.x, c.z),
}));

export const SAMMATH = (() => {
  const dx = BARAD_DUR.x - ORODRUIN.x, dz = BARAD_DUR.z - ORODRUIN.z;
  const len = Math.hypot(dx, dz);
  const ux = dx / len, uz = dz / len;
  const doorX = ORODRUIN.x + ux * 116, doorZ = ORODRUIN.z + uz * 116;
  const doorY = orodruinSurfaceY(doorX, doorZ);
  const floorY = doorY;
  const inX = -ux, inZ = -uz;
  const perpX = -inZ, perpZ = inX;
  const chamberS = 44, chasmS = 47;
  const chamberX = doorX + inX * chamberS, chamberZ = doorZ + inZ * chamberS;
  const chasmX = doorX + inX * chasmS, chasmZ = doorZ + inZ * chasmS;
  const lavaY = floorY - 26;
  return {
    doorX, doorZ, doorY, floorY, ux, uz, inX, inZ, perpX, perpZ,
    tunnelLen: 26, tunnelHalfW: 4,
    chamberS, chamberX, chamberZ, chamberR: 21,
    chasmS, chasmX, chasmZ, chasmHalfLen: 19, chasmHalfW: 2.75, lavaY,
    bridgeLen: 14, bridgeHalfW: 1.9, bridgeCenterX: chasmX, bridgeCenterZ: chasmZ,
    bridgeRotY: Math.atan2(inX, inZ),
    precipiceX: doorX + inX * 55, precipiceZ: doorZ + inZ * 55,
    vaultH: 14,
  };
})();

const CAUSEWAY_FOOT_GROUND_Y = mordorNaturalHeight(CAUSEWAY_FOOT_X, CAUSEWAY_FOOT_Z);

export const SE_DOOR_APPROACH = [
  [965, 1218, 35],
  [CAUSEWAY_FOOT_X, CAUSEWAY_FOOT_Z, CAUSEWAY_FOOT_GROUND_Y],
];

export const DOOR_CAUSEWAY_PTS = (() => {
  const phiDoor = Math.atan2(SAMMATH.doorZ - ORODRUIN.z, SAMMATH.doorX - ORODRUIN.x);
  const raw = [];
  for (let i = 0; i < 12; i++) {
    const t = i / 11;
    const phi = CAUSEWAY_PHI_START + (phiDoor - CAUSEWAY_PHI_START) * t;
    const r = CAUSEWAY_R_START + (116 - CAUSEWAY_R_START) * t;
    raw.push([ORODRUIN.x + Math.cos(phi) * r, ORODRUIN.z + Math.sin(phi) * r, 0]);
  }
  raw[0] = [CAUSEWAY_FOOT_X, CAUSEWAY_FOOT_Z, 0];
  raw[11] = [SAMMATH.doorX, SAMMATH.doorZ, 0];
  const cum = [0];
  for (let i = 1; i < raw.length; i++) {
    cum.push(cum[i - 1] + Math.hypot(raw[i][0] - raw[i - 1][0], raw[i][1] - raw[i - 1][1]));
  }
  const totalH = cum[cum.length - 1];
  const yFoot = CAUSEWAY_FOOT_GROUND_Y;
  const yTop = SAMMATH.floorY;
  return raw.map((p, i) => {
    if (i === 0) return [p[0], p[1], yFoot];
    if (i === raw.length - 1) return [p[0], p[1], yTop];
    const y = yFoot + (yTop - yFoot) * (cum[i] / totalH);
    return [p[0], p[1], y];
  });
})();

export const BARAD_CAUSEWAY_PTS = [
  [1182, 1194, 60], [1189.95, 1190.45, 64.533], [1198.05, 1187.2, 69.067], [1206.7, 1185.85, 73.6],
  [1215.35, 1185.25, 78.133], [1224, 1186.15, 82.667], [1232.25, 1188.75, 87.31], [1239.25, 1193.3, 91.902],
  [1244.65, 1198.4, 95.987], [1250.85, 1206.35, 100.8], [1254.1, 1214.4, 105.333], [1255.65, 1222.95, 109.867],
  [1255.55, 1231.6, 114.444], [1254.1, 1239.55, 118.889], [1250.2, 1248.05, 123.467], [1245, 1255, 128],
];

export const NURNEN_OVERLOOK = { x: 1285, z: 1668, y: 105.0 };

export const WEST_RETURN_TRAIL = [
  [1102, 1670, 40], [1148, 1668, 40.3], [1194, 1664, 40.8], [1236, 1662, 41.4],
];

export const CIRITH_RETURN_RAMPS_PTS = [
  [CIRITH_UNGOL.x, CIRITH_UNGOL.z, CIRITH_UNGOL.y], [1017.33, 1645.94, 87.46], [1024.35, 1660.25, 80.128],
  [1033.06, 1670.94, 73.785], [1043.47, 1678, 67.999], [1055.56, 1681.44, 62.217], [1069.35, 1681.25, 55.873],
  [1084.83, 1677.44, 48.539], [WEST_RETURN_TRAIL[0][0], WEST_RETURN_TRAIL[0][1], WEST_RETURN_TRAIL[0][2]],
];

const STAIR_FOOT_Y = mordorNaturalHeight(STAIR_FOOT_X, STAIR_FOOT_Z);
export const CIRITH_STAIRS_PTS = [
  [STAIR_FOOT_X, STAIR_FOOT_Z, STAIR_FOOT_Y], [700.38, 1444, 29.473], [721.27, 1463.16, 36.701], [742.68, 1481.49, 43.888],
  [764.6, 1498.98, 51.039], [787.03, 1515.64, 58.164], [809.98, 1531.46, 71.33], [833.44, 1546.45, 84.694],
  [857.41, 1560.6, 98.054], [881.89, 1573.92, 111.432], [906.89, 1586.41, 124.846], [932.4, 1598.06, 117.695],
  [958.42, 1608.87, 110.51], [984.95, 1618.85, 103.282], [CIRITH_UNGOL.x, CIRITH_UNGOL.z, CIRITH_UNGOL.y],
];

const NURN_RAMP_START_Y = mordorNaturalHeight(NURN_RAMP_START_X, NURN_RAMP_START_Z);
export const NURNEN_APPROACH_TRAIL = [
  [WEST_RETURN_TRAIL[0][0], WEST_RETURN_TRAIL[0][1], WEST_RETURN_TRAIL[0][2]],
  [NURN_RAMP_START_X, NURN_RAMP_START_Z, NURN_RAMP_START_Y],
];

export const NURNEN_OVERLOOK_RAMP_PTS = [
  [NURN_RAMP_START_X, NURN_RAMP_START_Z, NURN_RAMP_START_Y], [1140.7, 1689.4, 53.194], [1177.95, 1716.45, 66.145],
  [1207.35, 1719.25, 79.097], [1249, 1707.5, 92.048], [NURNEN_OVERLOOK.x, NURNEN_OVERLOOK.z, NURNEN_OVERLOOK.y],
];

export const TRAIL_ROUTES = {
  main: SE_MAIN_TRAIL,
  barad: SE_BARAD_BRANCH,
  doorRoad: SE_DOOR_APPROACH,
  west: WEST_TRAIL,
  westReturn: WEST_RETURN_TRAIL,
  nurnenApproach: NURNEN_APPROACH_TRAIL,
};

export const SHELOB_LAIR = {
  x: GROTTO_SITE_X,
  z: GROTTO_SITE_Z,
  y: Math.round(mordorNaturalHeight(GROTTO_SITE_X, GROTTO_SITE_Z) * 10) / 10,
  r: 8,
};

export const nurnenLake = { x: 1280, z: 2190, rx: 500, rz: 210, waterY: -24 };
export const NURNEN_LAKE = nurnenLake;

const GROUND_ROUTE_INDEX = makeRouteIndex(TRAIL_ROUTES);
const CLEARANCE_INDEX = [
  ...GROUND_ROUTE_INDEX,
  ...makeRouteIndex({ southMeadow: SOUTH_MEADOW_APPROACH }),
  ...makeRouteIndex({ cirithStairs: CIRITH_STAIRS_PTS }),
  ...makeRouteIndex({ cirithReturn: CIRITH_RETURN_RAMPS_PTS }),
  ...makeRouteIndex({ nurnenOverlookRamp: NURNEN_OVERLOOK_RAMP_PTS }),
];
const MEADOW_INDEX = makeRouteIndex({ meadow: SOUTH_MEADOW_APPROACH });
const MAIN_INDEX = makeRouteIndex({ main: SE_MAIN_TRAIL });
const WEST_INDEX = makeRouteIndex({ west: WEST_TRAIL });

// Built ramp polylines carved with a shallow ground bench cut so terrain never pokes above ramp decks.
export const BUILT_RAMP_ROUTES = {
  doorCauseway: { pts: DOOR_CAUSEWAY_PTS, width: 5.2 },
  baradCauseway: { pts: BARAD_CAUSEWAY_PTS, width: 6 },
  cirithStairs: { pts: CIRITH_STAIRS_PTS, width: 5.2 },
  cirithReturn: { pts: CIRITH_RETURN_RAMPS_PTS, width: 5.2 },
  nurnenOverlookRamp: { pts: NURNEN_OVERLOOK_RAMP_PTS, width: 5.2 },
};

const BUILT_RAMP_INDEX = [];
for (const [routeId, spec] of Object.entries(BUILT_RAMP_ROUTES)) {
  for (let i = 0; i < spec.pts.length - 1; i++) {
    const a = spec.pts[i], b = spec.pts[i + 1];
    const dx = b[0] - a[0], dz = b[1] - a[1];
    BUILT_RAMP_INDEX.push({ routeId, ax: a[0], az: a[1], ay: a[2], dx, dz, dy: b[2] - a[2], l2: dx * dx + dz * dz, halfW: spec.width * 0.5 });
  }
}

export function registerBuiltRampPolyline(routeId, pts, width = 7.2) {
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i], b = pts[i + 1];
    const dx = b[0] - a[0], dz = b[1] - a[1];
    BUILT_RAMP_INDEX.push({ routeId, ax: a[0], az: a[1], ay: a[2], dx, dz, dy: b[2] - a[2], l2: dx * dx + dz * dz, halfW: width * 0.5 });
  }
}

export const LAVA_POOLS = [
  { x: 1312, z: 1588, r: 15, y: 36 },
  { x: 1238, z: 1590, r: 14, y: 34 },
  { x: 1024, z: 1584, r: 13, y: 42 },
  { x: 1530, z: 1508, r: 15, y: 33 },
  { x: 1592, z: 1218, r: 14, y: 36 },
  { x: 1508, z: 1658, r: 14, y: 35 },
];

function flankVent(phi, r) {
  const x = ORODRUIN.x + Math.cos(phi) * r, z = ORODRUIN.z + Math.sin(phi) * r;
  return [x, z, orodruinSurfaceY(x, z) - 0.2];
}

function rampPoints(pointsXY, yStart, yEnd) {
  return pointsXY.map((p, i) => [p[0], p[1], i === 0 ? yStart : i === pointsXY.length - 1 ? yEnd : lerp(yStart, yEnd, i / (pointsXY.length - 1))]);
}

const V1 = flankVent(0.45, 112);
const V2 = flankVent(1.30, 116);
const V3 = flankVent(1.98, 120);

export const MORDOR_LAVA_FLOWS = [
  {
    id: 'lava_flank_se', kind: 'lava', width: 7,
    points: [
      V1,
      [1238, 1488, lerp(V1[2], 36, 0.38)],
      [1278, 1538, lerp(V1[2], 36, 0.75)],
      [1312, 1588, 36],
    ],
    sourceNote: 'Reconstruction: Orodruin SE flank vent flowing to Gorgoroth cooling basin.',
  },
  {
    id: 'lava_flank_s', kind: 'lava', width: 7.5,
    points: [
      V2,
      [1168, 1548, lerp(V2[2], 34, 0.36)],
      [1206, 1572, lerp(V2[2], 34, 0.74)],
      [1238, 1590, 34],
    ],
    sourceNote: 'Reconstruction: Orodruin south flank vent flowing SSE to cooling pool clear of south Gorgoroth road.',
  },
  {
    id: 'lava_flank_wsw', kind: 'lava', width: 6.5,
    points: [
      V3,
      [1038, 1542, lerp(V3[2], 42, 0.36)],
      [1028, 1566, lerp(V3[2], 42, 0.74)],
      [1024, 1584, 42],
    ],
    sourceNote: 'Reconstruction: Orodruin WSW flank fissure draining into short cone-foot basin.',
  },
  {
    id: 'lava_fissure_east', kind: 'lava', width: 6,
    points: rampPoints([[1468, 1396], [1492, 1438], [1514, 1474], [1530, 1508]], 52, 33),
    sourceNote: 'Reconstruction: Gorgoroth fissure knoll vent descending SE to cooling pool.',
  },
  {
    id: 'lava_fissure_ne', kind: 'lava', width: 6,
    points: rampPoints([[1488, 1162], [1528, 1178], [1562, 1198], [1592, 1218]], 54, 36),
    sourceNote: 'Reconstruction: NE Gorgoroth fissure vent east of Barad-dur spur.',
  },
  {
    id: 'lava_fissure_se', kind: 'lava', width: 6,
    points: rampPoints([[1442, 1556], [1468, 1590], [1490, 1626], [1508, 1658]], 50, 35),
    sourceNote: 'Reconstruction: SE Gorgoroth fissure channel north of vista notch shoulder.',
  },
  {
    id: 'morgulduin', kind: 'morgulduin', width: 7,
    points: [
      [760, 1370, 26],
      [720, 1376, 23],
      [MORGUL_BRIDGE.x, 1380, 19.5],
      [610, 1386, 15.5],
      [560, 1391, 12],
      [520, 1395, 10],
      [460, 1400, 8],
    ],
    sourceNote: 'Book: Morgulduin stream flowing west out of Morgul Vale beneath the White Bridge (LotR, The Two Towers, Book IV ch.8).',
  },
];

const LAVA_FLOW_INDEX = [];
for (const flow of MORDOR_LAVA_FLOWS) {
  for (let i = 0; i < flow.points.length - 1; i++) {
    const a = flow.points[i], b = flow.points[i + 1];
    const dx = b[0] - a[0], dz = b[1] - a[1];
    LAVA_FLOW_INDEX.push({ flow, ax: a[0], az: a[1], ay: a[2], dx, dz, dy: b[2] - a[2], l2: dx * dx + dz * dz });
  }
}

export const MORDOR_MARSH_POOLS = (() => {
  const pools = [];
  const rxList = [15, 18, 13, 20, 16, 14, 17, 19, 15, 12, 18, 14, 16, 20, 13, 15, 17, 14, 19, 16, 13, 18];
  const rzList = [12, 14, 15, 13, 17, 12, 13, 15, 14, 11, 12, 16, 13, 14, 12, 15, 11, 14, 13, 12, 15, 13];
  let idx = 0;
  for (let row = 0; row < 10 && pools.length < 22; row++) {
    for (let col = 0; col < 14 && pools.length < 22; col++) {
      const x = 506 + col * 15.5 + ((row * 7 + col * 3) % 5) - 2;
      const z = 544 + row * 22.5 + ((row * 11 + col * 5) % 7) - 3;
      const rx = rxList[idx % rxList.length], rz = rzList[idx % rzList.length];
      const maxR = Math.max(rx, rz);
      const near = closestOnIndex(x, z, MAIN_INDEX);
      if (near.d < 1.35 * maxR + 11) continue;
      let overlap = false;
      for (const p of pools) {
        if (Math.hypot(p.x - x, p.z - z) < 0.65 * (Math.max(p.rx, p.rz) + maxR)) { overlap = true; break; }
      }
      if (overlap) continue;
      pools.push({ x: Math.round(x * 10) / 10, z: Math.round(z * 10) / 10, rx, rz, y: 1.8 });
      idx++;
    }
  }
  return pools;
})();

export function mordorRectWeight(x, z) {
  const dEdge = Math.min(x - MORDOR_RECT.x0, MORDOR_RECT.x1 - x, z - MORDOR_RECT.z0, MORDOR_RECT.z1 - z);
  if (dEdge <= 0) return 0;
  return smoothstep(0, 60, dEdge);
}

export function mordorDomainAt(x, z) {
  return mordorRectWeight(x, z) > 0.001;
}

export function trailWeight(x, z) {
  const dRect = Math.min(x - MORDOR_RECT.x0, MORDOR_RECT.x1 - x, z - MORDOR_RECT.z0, MORDOR_RECT.z1 - z);
  if (dRect <= 0) return 0;
  const near = closestOnIndex(x, z, GROUND_ROUTE_INDEX);
  if (near.d >= 12.5) return 0;
  const boundaryFade = smoothstep(0, 20, dRect);
  const rOro = Math.hypot(x - ORODRUIN.x, z - ORODRUIN.z);
  const coneFade = smoothstep(205, 222, rOro);
  return (1 - smoothstep(5.5, 12.5, near.d)) * boundaryFade * coneFade;
}

function trailTargetY(x, z) {
  return closestOnIndex(x, z, GROUND_ROUTE_INDEX).y;
}

export function trailClearanceAt(x, z) {
  const near = closestOnIndex(x, z, CLEARANCE_INDEX);
  return { d: near.d, routeId: near.routeId };
}

function applyFeatureCarve(h, x, z) {
  // Dead Marshes causeway raise: solid dry core half-width 5.5m raised to >=3.8m, 6m smooth banks.
  if (x > 470 && x < 676 && z > 504 && z < 708) {
    const dMain = closestOnIndex(x, z, MAIN_INDEX).d;
    const zMask = smoothstep(508, 516, z) * (1 - smoothstep(694, 704, z));
    const wC = (1 - smoothstep(5.5, 11.5, dMain)) * zMask;
    if (wC > 0) h = lerp(h, Math.max(h, 3.8), wC);
  }

  // Isenmouthe ditch trench: core z [1160.5,1169.5] floor 19.0, banks to ~30m.
  if (Math.abs(x - ISENMOUTHE.x) < 75 && z > 1152 && z < 1178) {
    const xMask = 1 - smoothstep(62, 75, Math.abs(x - ISENMOUTHE.x));
    const az = Math.abs(z - 1165);
    const wDitch = (1 - smoothstep(4.5, 7.2, az)) * xMask;
    if (wDitch > 0) h = lerp(h, 19.0, wDitch);
  }

  // Lava flow channels and Morgulduin channel.
  for (let i = 0; i < LAVA_FLOW_INDEX.length; i++) {
    const s = LAVA_FLOW_INDEX[i];
    const minX = Math.min(s.ax, s.ax + s.dx) - 14, maxX = Math.max(s.ax, s.ax + s.dx) + 14;
    const minZ = Math.min(s.az, s.az + s.dz) - 14, maxZ = Math.max(s.az, s.az + s.dz) + 14;
    if (x < minX || x > maxX || z < minZ || z > maxZ) continue;
    const t = s.l2 > 1e-12 ? clamp(((x - s.ax) * s.dx + (z - s.az) * s.dz) / s.l2, 0, 1) : 0;
    const qx = s.ax + s.dx * t, qz = s.az + s.dz * t;
    const d = Math.hypot(x - qx, z - qz);
    const halfW = s.flow.width * 0.5;
    // Lava channels are carved wider than the 4.2m terrain grid so triangles never bridge over lava ribbons
    // (lava stays >45m from all trails; Morgulduin keeps its original bank profile protecting Shelob walk).
    const isLava = s.flow.kind === 'lava';
    const coreHalf = isLava ? halfW + 3.6 : halfW;
    const fadeOut = isLava ? coreHalf + 4.5 : halfW + 10;
    const w = 1 - smoothstep(coreHalf, fadeOut, d);
    if (w > 0) {
      const ys = s.ay + s.dy * t;
      const bed = s.flow.kind === 'morgulduin' ? ys - 1.4 : ys - 0.55;
      h = lerp(h, bed, w);
    }
  }

  // Lava cooling pool basins.
  for (const p of LAVA_POOLS) {
    const d = Math.hypot(x - p.x, z - p.z);
    if (d >= p.r) continue;
    const w = 1 - smoothstep(p.r * 0.8, p.r, d);
    h = lerp(h, p.y - 1.0, w);
  }

  // Dead Marshes pool basins.
  for (const p of MORDOR_MARSH_POOLS) {
    const dx = (x - p.x) / p.rx, dz = (z - p.z) / p.rz;
    const e2 = dx * dx + dz * dz;
    if (e2 >= 1.69) continue;
    const e = Math.sqrt(e2);
    const w = 1 - smoothstep(0.95, 1.3, e);
    h = lerp(h, -0.4, w);
  }

  // Barad-dur flat interior rectangle and west forecourt pad at 128.0.
  {
    const dxB = Math.abs(x - BARAD_DUR.x), dzB = Math.abs(z - BARAD_DUR.z);
    if (dxB < 78 && dzB < 68) {
      const wB = (1 - smoothstep(62, 76, dxB)) * (1 - smoothstep(52, 66, dzB));
      h = lerp(h, BARAD_DUR.groundY, wB);
    }
    const dF = Math.hypot(x - 1245, z - 1255);
    if (dF < 24) h = lerp(h, BARAD_DUR.groundY, 1 - smoothstep(11, 24, dF));
  }

  // Camp mustering pads (guarded off trail cores).
  for (const cp of CAMP_PADS) {
    const d = Math.hypot(x - cp.x, z - cp.z);
    if (d > cp.fadeR) continue;
    const td = closestOnIndex(x, z, CLEARANCE_INDEX).d;
    const guard = smoothstep(10, 18, td);
    const w = (1 - smoothstep(cp.coreR, cp.fadeR, d)) * guard;
    if (w > 0) h = lerp(h, cp.y, w);
  }

  // Courtyard / pass / grotto / vista terrace pads (never alter ground trail centerlines).
  {
    const gtGuard = smoothstep(4.5, 9, closestOnIndex(x, z, GROUND_ROUTE_INDEX).d);
    const dCir = Math.hypot(x - CIRITH_UNGOL.x, z - CIRITH_UNGOL.z);
    if (dCir < 38) h = lerp(h, CIRITH_UNGOL.y, (1 - smoothstep(22, 38, dCir)) * gtGuard);

    const dMM = Math.hypot(x - MINAS_MORGUL.x, z - MINAS_MORGUL.z);
    if (dMM < 50) h = lerp(h, MINAS_MORGUL.y, (1 - smoothstep(30, 50, dMM)) * gtGuard);

    const dSh = Math.hypot(x - SHELOB_LAIR.x, z - SHELOB_LAIR.z);
    if (dSh < 15) h = lerp(h, SHELOB_LAIR.y, (1 - smoothstep(8, 14, dSh)) * gtGuard);

    const dNo = Math.hypot(x - NURNEN_OVERLOOK.x, z - NURNEN_OVERLOOK.z);
    if (dNo < 26) h = lerp(h, NURNEN_OVERLOOK.y, (1 - smoothstep(10, 26, dNo)) * gtGuard);
  }

  // Sammath Naur door apron, tunnel floor, chamber floor and lava chasm (after trail & ramp blends).
  {
    const rx = x - SAMMATH.doorX, rz = z - SAMMATH.doorZ;
    if (rx * rx + rz * rz < 90 * 90) {
      const s = rx * SAMMATH.inX + rz * SAMMATH.inZ;
      const dPerp = Math.abs(rx * SAMMATH.perpX + rz * SAMMATH.perpZ);
      if (s > -26 && s < 36 && dPerp < 10) {
        const wApron = smoothstep(-24, -4, s) * (1 - smoothstep(4, 8, s)) * (1 - smoothstep(5.5, 9.5, dPerp));
        if (wApron > 0) h = lerp(h, SAMMATH.floorY, wApron);
        if (s >= -1.5 && s <= SAMMATH.tunnelLen + 6) {
          const wTun = smoothstep(SAMMATH.tunnelHalfW + 1.5, SAMMATH.tunnelHalfW, dPerp) *
            smoothstep(-1.5, 0, s) * (1 - smoothstep(SAMMATH.tunnelLen + 4, SAMMATH.tunnelLen + 6, s));
          if (wTun > 0) h = lerp(h, SAMMATH.floorY, wTun);
        }
      }
      const dC = Math.hypot(x - SAMMATH.chamberX, z - SAMMATH.chamberZ);
      if (dC < SAMMATH.chamberR + 2) {
        const wCh = 1 - smoothstep(SAMMATH.chamberR, SAMMATH.chamberR + 2, dC);
        h = lerp(h, SAMMATH.floorY, wCh);
      }
      const uPerp = Math.abs((x - SAMMATH.chasmX) * SAMMATH.perpX + (z - SAMMATH.chasmZ) * SAMMATH.perpZ);
      const uIn = Math.abs((x - SAMMATH.chasmX) * SAMMATH.inX + (z - SAMMATH.chasmZ) * SAMMATH.inZ);
      if (uPerp < SAMMATH.chasmHalfLen + 1 && uIn < SAMMATH.chasmHalfW + 1) {
        const wChasm = (1 - smoothstep(SAMMATH.chasmHalfW, SAMMATH.chasmHalfW + 0.8, uIn)) *
          (1 - smoothstep(SAMMATH.chasmHalfLen, SAMMATH.chasmHalfLen + 0.8, uPerp));
        if (wChasm > 0) h = lerp(h, SAMMATH.lavaY - 1.2, wChasm);
      }
    }
  }

  // Bench cuts along built ramp corridors so ground stays below addRamp platform tops (ground trails protected).
  {
    let bestD = Infinity, bestRampY = 0, bestHalfW = 2.6;
    for (let i = 0; i < BUILT_RAMP_INDEX.length; i++) {
      const s = BUILT_RAMP_INDEX[i];
      const minX = Math.min(s.ax, s.ax + s.dx) - 10, maxX = Math.max(s.ax, s.ax + s.dx) + 10;
      const minZ = Math.min(s.az, s.az + s.dz) - 10, maxZ = Math.max(s.az, s.az + s.dz) + 10;
      if (x < minX || x > maxX || z < minZ || z > maxZ) continue;
      const t = s.l2 > 1e-12 ? clamp(((x - s.ax) * s.dx + (z - s.az) * s.dz) / s.l2, 0, 1) : 0;
      const qx = s.ax + s.dx * t, qz = s.az + s.dz * t;
      const d = Math.hypot(x - qx, z - qz);
      if (d < bestD) { bestD = d; bestRampY = s.ay + s.dy * t; bestHalfW = s.halfW; }
    }
    const coreHalf = bestHalfW - 0.25;
    if (bestD < coreHalf + 4.5) {
      const gtD = closestOnIndex(x, z, GROUND_ROUTE_INDEX).d;
      const gtGuard = smoothstep(5.5, 10, gtD);
      const wCut = (1 - smoothstep(coreHalf, coreHalf + 4.2, bestD)) * gtGuard;
      if (wCut > 0) h = lerp(h, Math.min(h, bestRampY), wCut);
    }
  }

  return h;
}

export function mordorFeatureHeight(x, z) {
  return applyFeatureCarve(mordorNaturalHeight(x, z), x, z);
}

export function mordorTargetHeight(x, z) {
  const nat = mordorNaturalHeight(x, z);
  const tw = trailWeight(x, z);
  const h = tw > 0 ? lerp(nat, trailTargetY(x, z), tw) : nat;
  return applyFeatureCarve(h, x, z);
}

// Exact Task 5 bridge platform calls (argument order matches physics.js addPlatformRect / addRamp).
// Memoized lazy build so ground bank heights are sampled after full module initialization.
let _bridgeCallsCache = null;
export function getTask5BridgeCalls() {
  if (_bridgeCallsCache) return _bridgeCallsCache;
  const bx = MORGUL_BRIDGE.x, bz = MORGUL_BRIDGE.z, by = MORGUL_BRIDGE.y;
  const bankN_Y = mordorTargetHeight(bx, bz - 16);
  const bankS_Y = mordorTargetHeight(bx, bz + 16);
  _bridgeCallsCache = {
    isenmouthe: [
      { method: 'addPlatformRect', args: [960, ISENMOUTHE.bridgeY, 1165, 12, 22, 0] },
    ],
    whiteBridge: [
      { method: 'addPlatformRect', args: [bx, by, bz, 2 * MORGUL_BRIDGE.roadHalfW, 20, 0] },
      // North approach ramp z=1364 -> z=1370 (center z=1367, len=6, y0->y1 along local +lz since rotY=0).
      { method: 'addRamp', args: [bx, bz - 13, 2 * MORGUL_BRIDGE.roadHalfW, 6, bankN_Y, by, 0] },
      // South approach ramp z=1390 -> z=1396 (center z=1393, len=6).
      { method: 'addRamp', args: [bx, bz + 13, 2 * MORGUL_BRIDGE.roadHalfW, 6, by, bankS_Y, 0] },
    ],
  };
  return _bridgeCallsCache;
}

let _bridgeSimCache = null;
function getBridgeSimulator() {
  if (_bridgeSimCache) return _bridgeSimCache;
  const sim = createPlatformSimulator(mordorTargetHeight);
  const calls = getTask5BridgeCalls();
  for (const c of [...calls.isenmouthe, ...calls.whiteBridge]) {
    sim[c.method](...c.args);
  }
  _bridgeSimCache = sim;
  return sim;
}

// Effective walking surface on ground trails = analytic supportAt over the exact Task 5 bridge platforms.
export function trailWalkSurfaceY(routeId, x, z) {
  if (routeId !== 'main' && routeId !== 'west') return mordorTargetHeight(x, z);
  return getBridgeSimulator().supportAt(x, z, 0, 1, true);
}

export function mordorAtmosphere(x, z) {
  const r0 = Math.hypot(x, z);
  let ash = 0;
  if (r0 > 225) {
    const prog = closestOnIndex(x, z, MAIN_INDEX);
    const landmarks = [
      [262, 270, 0.06], [330, 352, 0.14], [412, 442, 0.24], [560, 596, 0.32],
      [752, 776, 0.42], [862, 838, 0.55], [960, 920, 0.78], [960, 1045, 0.88],
    ];
    let wSum = 0, aSum = 0;
    for (const [lx, lz, la] of landmarks) {
      const d = Math.hypot(x - lx, z - lz);
      const w = Math.exp(-Math.pow(d / 130, 2));
      wSum += w; aSum += w * la;
    }
    const corridorAsh = wSum > 1e-6 ? aSum / wSum : 0;
    const corridorW = 1 - smoothstep(35, 130, prog.d);
    const interiorD = Math.min(Math.hypot(x - 1130, z - 1280), Math.hypot(x - 960, z - 1045) + 80);
    const interiorAsh = 0.92 * (1 - smoothstep(260, 520, interiorD)) + 0.62 * (1 - smoothstep(360, 640, interiorD));
    ash = clamp(Math.max(corridorAsh * (0.35 + 0.65 * corridorW), interiorAsh, 0.55 * corridorW) * smoothstep(225, 265, r0), 0, 1);
  }
  let marsh = clamp(1 - smoothstep(50, 115, Math.hypot(x - 605, z - 640)), 0, 1);
  let morgul = clamp(1 - smoothstep(50, 115, Math.hypot(x - 660, z - 1480)), 0, 1);
  let desolate = clamp(smoothstep(170, 420, r0) * 0.55 + ash * 0.65, 0, 1);
  let gondor = 0;
  if (GONDOR_GREEN) {
    gondor = clamp(1 - smoothstep(GONDOR_GREEN.innerR, GONDOR_GREEN.outerR, Math.hypot(x - GONDOR_GREEN.cx, z - GONDOR_GREEN.cz)), 0, 1);
    ash *= 1 - 0.96 * gondor;
    marsh *= 1 - 0.9 * gondor;
    morgul *= 1 - 0.95 * gondor;
    desolate *= 1 - 0.85 * gondor;
  }
  return { ash, marsh, morgul, desolate, gondor };
}

export function mordorWaterAt(x, z) {
  if (x >= 490 && x <= 720 && z >= 525 && z <= 760) {
    for (const p of MORDOR_MARSH_POOLS) {
      const dx = (x - p.x) / p.rx, dz = (z - p.z) / p.rz;
      if (dx * dx + dz * dz <= 1) {
        if (trailClearanceAt(x, z).d <= 7.0) return null;
        return p.y;
      }
    }
  }
  const stream = MORDOR_LAVA_FLOWS.find((f) => f.kind === 'morgulduin');
  for (let i = 0; i < LAVA_FLOW_INDEX.length; i++) {
    const s = LAVA_FLOW_INDEX[i];
    if (s.flow !== stream) continue;
    const minX = Math.min(s.ax, s.ax + s.dx) - 5, maxX = Math.max(s.ax, s.ax + s.dx) + 5;
    const minZ = Math.min(s.az, s.az + s.dz) - 5, maxZ = Math.max(s.az, s.az + s.dz) + 5;
    if (x < minX || x > maxX || z < minZ || z > maxZ) continue;
    const t = s.l2 > 1e-12 ? clamp(((x - s.ax) * s.dx + (z - s.az) * s.dz) / s.l2, 0, 1) : 0;
    const qx = s.ax + s.dx * t, qz = s.az + s.dz * t;
    if (Math.hypot(x - qx, z - qz) <= stream.width * 0.5) return s.ay + s.dy * t;
  }
  return null;
}

export function lavaAt(x, z) {
  {
    const uPerp = Math.abs((x - SAMMATH.chasmX) * SAMMATH.perpX + (z - SAMMATH.chasmZ) * SAMMATH.perpZ);
    const uIn = Math.abs((x - SAMMATH.chasmX) * SAMMATH.inX + (z - SAMMATH.chasmZ) * SAMMATH.inZ);
    if (uPerp <= SAMMATH.chasmHalfLen && uIn <= SAMMATH.chasmHalfW) return SAMMATH.lavaY;
  }
  if (Math.hypot(x - ORODRUIN.x, z - ORODRUIN.z) < ORODRUIN.craterR - 0.5) return ORODRUIN.lavaY;
  for (const p of LAVA_POOLS) {
    if (Math.hypot(x - p.x, z - p.z) <= p.r) return p.y;
  }
  for (let i = 0; i < LAVA_FLOW_INDEX.length; i++) {
    const s = LAVA_FLOW_INDEX[i];
    if (s.flow.kind !== 'lava') continue;
    const halfW = s.flow.width * 0.5;
    const minX = Math.min(s.ax, s.ax + s.dx) - halfW, maxX = Math.max(s.ax, s.ax + s.dx) + halfW;
    const minZ = Math.min(s.az, s.az + s.dz) - halfW, maxZ = Math.max(s.az, s.az + s.dz) + halfW;
    if (x < minX || x > maxX || z < minZ || z > maxZ) continue;
    const t = s.l2 > 1e-12 ? clamp(((x - s.ax) * s.dx + (z - s.az) * s.dz) / s.l2, 0, 1) : 0;
    const qx = s.ax + s.dx * t, qz = s.az + s.dz * t;
    if (Math.hypot(x - qx, z - qz) <= halfW) return s.ay + s.dy * t;
  }
  return null;
}

export function mordorLandUse(x, z) {
  const cl = trailClearanceAt(x, z);
  if (cl.d < 5.5 && cl.routeId !== 'southMeadow' && mordorRectWeight(x, z) > 0) return 'trail';
  const atm = mordorAtmosphere(x, z);
  if (atm.morgul > 0.4) return 'morgul';
  if (atm.marsh > 0.35) return 'marsh';
  if (mordorRectWeight(x, z) > 0 && x < 250 && z < 260) return 'green';
  if (x > 780 && z > 880) return 'mordor';
  return 'barren';
}

const PLAY_SHAPES = [
  { kind: 'circle', cx: 0, cz: -15, r: 520 },
  { kind: 'circle', cx: MORDOR_CENTRE.x, cz: MORDOR_CENTRE.z, r: MORDOR_CENTRE.r },
  { kind: 'circle', cx: 668, cz: 1475, r: 195 },
];
const PLAY_CAPSULES = [
  { routeId: 'main', index: MAIN_INDEX, pts: SE_MAIN_TRAIL },
  { routeId: 'west', index: WEST_INDEX, pts: WEST_TRAIL },
  { routeId: 'westReturn', index: makeRouteIndex({ westReturn: WEST_RETURN_TRAIL }), pts: WEST_RETURN_TRAIL },
];
const PLAY_CAPSULE_R = 85;
let GONDOR_GREEN = null;

export function registerPlayableCircle(cx, cz, r) {
  PLAY_SHAPES.push({ kind: 'circle', cx, cz, r });
}

export function registerPlayableCapsuleRoute(routeId, pts, radius = null) {
  PLAY_CAPSULES.push({ routeId, index: makeRouteIndex({ [routeId]: pts }), pts, r: radius || PLAY_CAPSULE_R });
}

export function setGondorGreenPocket(cfg) {
  GONDOR_GREEN = cfg || null;
}

export function inPlayableUnion(x, z) {
  for (const c of PLAY_SHAPES) {
    const dx = x - c.cx, dz = z - c.cz;
    if (dx * dx + dz * dz <= c.r * c.r) return true;
  }
  for (const cap of PLAY_CAPSULES) {
    if (closestOnIndex(x, z, cap.index).d <= (cap.r || PLAY_CAPSULE_R)) return true;
  }
  return false;
}

export function mordorPlayableClamp(obj) {
  const ox = obj.x, oz = obj.z;
  if (inPlayableUnion(ox, oz)) return true;
  const candidates = [];
  for (const c of PLAY_SHAPES) {
    const dx = ox - c.cx, dz = oz - c.cz;
    const d = Math.hypot(dx, dz) || 1;
    const k = (c.r - 0.01) / d;
    candidates.push([c.cx + dx * k, c.cz + dz * k]);
    candidates.push([c.cx + dx * k * 0.6, c.cz + dz * k * 0.6]);
    candidates.push([c.cx, c.cz]);
  }
  for (const cap of PLAY_CAPSULES) {
    const near = closestOnIndex(ox, oz, cap.index);
    const dx = ox - near.qx, dz = oz - near.qz;
    const d = near.d || 1;
    const rr = (cap.r || PLAY_CAPSULE_R) - 0.01;
    candidates.push([near.qx + (dx / d) * rr, near.qz + (dz / d) * rr]);
    candidates.push([near.qx + (dx / d) * rr * 0.5, near.qz + (dz / d) * rr * 0.5]);
    for (const p of cap.pts) candidates.push([p[0], p[1]]);
  }
  let best = null, bestD2 = Infinity;
  for (const [cx, cz] of candidates) {
    if (!inPlayableUnion(cx, cz)) continue;
    const d2 = (cx - ox) * (cx - ox) + (cz - oz) * (cz - oz);
    if (d2 < bestD2) { bestD2 = d2; best = [cx, cz]; }
  }
  if (!best) {
    outer: for (let rad = 10; rad <= 4000; rad *= 1.25) {
      for (let a = 0; a < TAU; a += 0.1) {
        const cx = ox + Math.cos(a) * rad, cz = oz + Math.sin(a) * rad;
        if (inPlayableUnion(cx, cz)) { best = [cx, cz]; break outer; }
      }
    }
  }
  if (best) { obj.x = best[0]; obj.z = best[1]; }
  return false;
}

// --- Analytic physics.addRamp / addPlatformRect / supportAt simulation for Task 5 platform verification ---
// Exact mirror of physics.js lines 504-514 (addPlatformRect/addRamp) and 538-562 (platformTop/supportAt).
export function createPlatformSimulator(heightAt) {
  const platforms = [];
  function addPlatformRect(x, y, z, w, d, rotY = 0) {
    platforms.push({ kind: 0, x, z, y, hw: w / 2, hd: d / 2, rotY, c: Math.cos(rotY), s: Math.sin(rotY) });
  }
  function addPlatformCircle(x, y, z, r) {
    platforms.push({ kind: 1, x, z, y, r, rotY: 0, c: 1, s: 0 });
  }
  function addRamp(x, z, w, len, y0, y1, rotY = 0) {
    platforms.push({ kind: 2, x, z, y: 0, hw: w / 2, hd: len / 2, y0, y1, rotY, c: Math.cos(rotY), s: Math.sin(rotY) });
  }
  function platformTop(p, lx, lz) {
    if (p.kind === 2) return p.y0 + ((lz + p.hd) / (2 * p.hd)) * (p.y1 - p.y0);
    return p.y;
  }
  function supportAt(x, z, refY, stepUp = 0.65, ignoreLimit = false) {
    let best = heightAt(x, z);
    const limit = refY + stepUp;
    for (let i = 0; i < platforms.length; i++) {
      const p = platforms[i];
      const dx = x - p.x, dz = z - p.z;
      if (p.kind === 1) {
        if (dx * dx + dz * dz > (p.r + 0.08) * (p.r + 0.08)) continue;
        if ((ignoreLimit || p.y <= limit) && p.y > best) best = p.y;
        continue;
      }
      const lx = dx * p.c - dz * p.s;
      const lz = dx * p.s + dz * p.c;
      if (Math.abs(lx) > p.hw + 0.08 || Math.abs(lz) > p.hd + 0.08) continue;
      const py = platformTop(p, lx, lz);
      if ((ignoreLimit || py <= limit) && py > best) best = py;
    }
    return best;
  }
  return { platforms, addPlatformRect, addPlatformCircle, addRamp, platformTop, supportAt };
}

// task5LandingY returns the exact vertex y (level corner landings at exact waypoint height, binding ruling).
export function task5LandingY(pts, i) {
  return pts[i][2];
}


// Reference lateral-offset walk polyline: perpendicular offset per segment, connectors straight across corners.
export function buildOffsetWalkPolyline(pts, offset) {
  const out = [];
  for (let i = 0; i < pts.length - 1; i++) {
    const A = pts[i], B = pts[i + 1];
    const dx = B[0] - A[0], dz = B[1] - A[1], L = Math.hypot(dx, dz);
    const nx = dz / L, nz = -dx / L;
    const sP = { x: A[0] + nx * offset, z: A[1] + nz * offset, ey: A[2], seg: i, t: 0 };
    const eP = { x: B[0] + nx * offset, z: B[1] + nz * offset, ey: B[2], seg: i, t: 1 };
    if (i === 0) out.push(sP);
    out.push(eP);
    if (i < pts.length - 2) {
      const C = pts[i + 2];
      const dxn = C[0] - B[0], dzn = C[1] - B[1], Ln = Math.hypot(dxn, dzn);
      const nxn = dzn / Ln, nzn = -dxn / Ln;
      const nextS = { x: B[0] + nxn * offset, z: B[1] + nzn * offset, ey: B[2], seg: i + 1, t: 0 };
      if (Math.hypot(nextS.x - eP.x, nextS.z - eP.z) > 0.05) out.push(nextS);
    }
  }
  return out;
}

// Min OBB clearance to reference offset paths (positive = metres outside box footprint).
function boxClearanceToPaths(boxArgs, refPaths) {
  const [cx, , cz, w, , d, rotY = 0] = boxArgs;
  const hw = w / 2, hd = d / 2;
  let minClear = Infinity;
  for (const path of refPaths) {
    for (let i = 0; i < path.length - 1; i++) {
      const a = path[i], b = path[i + 1];
      const L = Math.hypot(b.x - a.x, b.z - a.z), steps = Math.max(1, Math.ceil(L / 0.25));
      for (let k = 0; k <= steps; k++) {
        const t = k / steps;
        const x = a.x + (b.x - a.x) * t, z = a.z + (b.z - a.z) * t;
        // exact distance from point to OBB rectangle in local frame
        const dx = x - cx, dz = z - cz;
        const lx = dx * Math.cos(rotY) - dz * Math.sin(rotY);
        const lz = dx * Math.sin(rotY) + dz * Math.cos(rotY);
        const qx = Math.max(Math.abs(lx) - hw, 0), qz = Math.max(Math.abs(lz) - hd, 0);
        const inside = Math.abs(lx) <= hw && Math.abs(lz) <= hd;
        const dist = inside ? -Math.min(hw - Math.abs(lx), hd - Math.abs(lz)) : Math.hypot(qx, qz);
        minClear = Math.min(minClear, dist);
      }
    }
  }
  return minClear;
}

function pointToBoxClearance(px, pz, cx, cz, w, d, rotY = 0) {
  const dx = px - cx, dz = pz - cz;
  const lx = dx * Math.cos(rotY) - dz * Math.sin(rotY), lz = dx * Math.sin(rotY) + dz * Math.cos(rotY);
  const qx = Math.max(Math.abs(lx) - w / 2, 0), qz = Math.max(Math.abs(lz) - d / 2, 0);
  if (Math.abs(lx) <= w / 2 && Math.abs(lz) <= d / 2) return -Math.min(w / 2 - Math.abs(lx), d / 2 - Math.abs(lz));
  return Math.hypot(qx, qz);
}

export const TASK5_CURB_SPECS = {
  rampWidthDefault: 5.2,
  rampWidthBarad: 6.0,
  curbThickness: 0.4,
  curbCenterOffset52: 2.45, // inner face at 2.45 - 0.2 = 2.25m
  curbCenterOffset60: 2.87, // inner face at 2.87 - 0.2 = 2.67m (>=2.65m)
  landingRadiusFactor: 0.62,
  landingDiscClearance: 0.6, // curbs kept at least R + 0.6 clear of every landing disc center
};

export function referenceMiterPaths(pts, offsets) {
  const all = [];
  for (const off of offsets) {
    const Q = [];
    for (let i = 0; i < pts.length; i++) {
      if (i === 0 || i === pts.length - 1) {
        const a = i === 0 ? pts[0] : pts[i - 1], b = i === 0 ? pts[1] : pts[i];
        const dx = b[0] - a[0], dz = b[1] - a[1], L = Math.hypot(dx, dz);
        Q.push({ x: pts[i][0] + (dz / L) * off, z: pts[i][1] - (dx / L) * off });
      } else {
        const a = pts[i - 1], v = pts[i], b = pts[i + 1];
        const d1x = v[0] - a[0], d1z = v[1] - a[1], L1 = Math.hypot(d1x, d1z);
        const d2x = b[0] - v[0], d2z = b[1] - v[1], L2 = Math.hypot(d2x, d2z);
        const n1x = d1z / L1, n1z = -d1x / L1, n2x = d2z / L2, n2z = -d2x / L2;
        const dn = Math.max(0.3, 1 + n1x * n2x + n1z * n2z);
        Q.push({ x: v[0] + ((n1x + n2x) / dn) * off, z: v[1] + ((n1z + n2z) / dn) * off });
      }
    }
    all.push(Q);
  }
  return all;
}

export function computeRouteLandingPads(pts, width, refPaths) {
  const rSegs = [];
  for (let i = 0; i < pts.length - 1; i++) {
    const A = pts[i], B = pts[i + 1], dx = B[0] - A[0], dz = B[1] - A[1], L = Math.hypot(dx, dz);
    const rotY = Math.atan2(dx, dz);
    rSegs.push({ cx: (A[0] + B[0]) / 2, cz: (A[1] + B[1]) / 2, hw: width / 2, hd: L / 2, c: Math.cos(rotY), s: Math.sin(rotY), y0: A[2], y1: B[2] });
  }
  const pySeg = (r, px, pz) => {
    const dx = px - r.cx, dz = pz - r.cz, lx = dx * r.c - dz * r.s, lz = dx * r.s + dz * r.c;
    if (Math.abs(lx) > r.hw + 0.08 || Math.abs(lz) > r.hd + 0.08) return -Infinity;
    return r.y0 + ((lz + r.hd) / (2 * r.hd)) * (r.y1 - r.y0);
  };
  const rCandidates = [width * 0.62, width * 0.52, width * 0.42, 2.0, 1.6, 1.3, 1.0, 0.8, 0.6];
  const offsetsXY = [];
  for (let dx = -3.5; dx <= 3.5; dx += 0.25) for (let dz = -3.5; dz <= 3.5; dz += 0.25) offsetsXY.push([dx, dz, Math.hypot(dx, dz)]);
  offsetsXY.sort((a, b) => a[2] - b[2]);

  const pads = [];
  for (let vi = 0; vi < pts.length; vi++) {
    const V = pts[vi];
    const segIdxs = vi === 0 ? [0] : vi === pts.length - 1 ? [pts.length - 2] : [vi - 1, vi];
    const gapPts = [];
    for (const path of refPaths) {
      for (let s = 0; s < path.length - 1; s++) {
        const a = path[s], b = path[s + 1], L = Math.hypot(b.x - a.x, b.z - a.z), steps = Math.max(1, Math.ceil(L / 0.12));
        for (let k = 0; k <= steps; k++) {
          const t = k / steps, x = a.x + (b.x - a.x) * t, z = a.z + (b.z - a.z) * t;
          if (Math.hypot(x - V[0], z - V[1]) > 4.2) continue;
          let covered = false;
          for (const si of segIdxs) if (Number.isFinite(pySeg(rSegs[si], x, z))) { covered = true; break; }
          if (!covered) gapPts.push([x, z]);
        }
      }
    }
    let best = null;
    for (const R of rCandidates) {
      for (const [dx, dz, dOff] of offsetsXY) {
        const cx = V[0] + dx, cz = V[1] + dz;
        let covers = true;
        for (let gi = 0; gi < gapPts.length; gi++) {
          if (Math.hypot(gapPts[gi][0] - cx, gapPts[gi][1] - cz) > R - 0.02) { covers = false; break; }
        }
        if (!covers) continue;
        let maxPos = 0;
        const Rlim = R + 0.08;
        for (let ai = 0; ai < 36; ai++) {
          const th = (ai / 36) * Math.PI * 2, ct = Math.cos(th), st = Math.sin(th);
          for (const rr of [0, Rlim * 0.4, Rlim * 0.72, Rlim * 0.9, Rlim]) {
            const px = cx + ct * rr, pz = cz + st * rr;
            let bp = -Infinity;
            for (const si of segIdxs) bp = Math.max(bp, pySeg(rSegs[si], px, pz));
            if (Number.isFinite(bp)) maxPos = Math.max(maxPos, V[2] - bp);
          }
        }
        if (maxPos > 0.25) continue;
        const score = (width * 0.62 - R) * 5 + dOff;
        if (!best || score < best.score) best = { cx, cz, y: V[2], r: R, score };
      }
    }
    if (!best) best = { cx: V[0], cz: V[1], y: V[2], r: width * 0.62 };
    pads.push(best);
  }
  return pads;
}

// Single source of truth for Task 5 ramp/bridge physics: apply ONLY these entries via physics[e.method](...e.args)
// (plus Sammath tunnel bridge addPlatformRect from SAMMATH constants). Level circular landings sit at exact vertex y
// (y === pts[i][2]) with fitted centers/radii rather than centered w*0.62 discs, which overlapped lower incoming ramps
// and snapped walkers up by ~0.68m via supportAt max semantics.
let _task5PlatformCallsCache = null;
export function getTask5PlatformCalls() {
  if (_task5PlatformCallsCache) return _task5PlatformCallsCache;
  const calls = [];
  const routeOffsets = {
    doorCauseway: [0, 1, -1, 1.5, -1.5],
    baradCauseway: [0, 1, -1, 1.4, -1.4, 1.5, -1.5, 2, -2],
    cirithStairs: [0, 1, -1, 1.5, -1.5],
    cirithReturn: [0, 1, -1, 1.5, -1.5],
    nurnenOverlookRamp: [0, 1, -1, 1.5, -1.5],
  };
  for (const [routeId, spec] of Object.entries(BUILT_RAMP_ROUTES)) {
    const pts = spec.pts, w = spec.width, R = w * TASK5_CURB_SPECS.landingRadiusFactor;
    // 1. Full unshortened addRamp segments from exact waypoint A to exact waypoint B.
    for (let i = 0; i < pts.length - 1; i++) {
      const A = pts[i], B = pts[i + 1];
      const dx = B[0] - A[0], dz = B[1] - A[1];
      const len = Math.hypot(dx, dz), cx = (A[0] + B[0]) / 2, cz = (A[1] + B[1]) / 2, rotY = Math.atan2(dx, dz);
      calls.push({ method: 'addRamp', args: [cx, cz, w, len, A[2], B[2], rotY], tag: `${routeId}:ramp` });
    }
    // 2. Fitted level circular landings/pads at exact waypoint y (y === vy).
    const refMiter = referenceMiterPaths(pts, routeOffsets[routeId]);
    const pads = computeRouteLandingPads(pts, w, refMiter);
    for (const p of pads) {
      calls.push({ method: 'addPlatformCircle', args: [p.cx, p.y, p.cz, p.r], tag: `${routeId}:landing` });
    }
    // 3. Side curbs along straight mid-portions of legs only, clear of landing discs by >= R + 0.6m.
    const thick = TASK5_CURB_SPECS.curbThickness;
    const cOff = w >= 6 ? TASK5_CURB_SPECS.curbCenterOffset60 : TASK5_CURB_SPECS.curbCenterOffset52;
    const refPaths = routeOffsets[routeId].map((off) => buildOffsetWalkPolyline(pts, off));
    for (let i = 0; i < pts.length - 1; i++) {
      const A = pts[i], B = pts[i + 1];
      const dx = B[0] - A[0], dz = B[1] - A[1], L = Math.hypot(dx, dz);
      const ux = dx / L, uz = dz / L, nx = dz / L, nz = -dx / L, slope = (B[2] - A[2]) / L;
      const s0 = Math.max(2.8, R * 0.8), s1 = L - Math.max(2.8, R * 0.8);
      if (s1 - s0 < 2) continue;
      const nSeg = Math.ceil((s1 - s0) / 2.4);
      const segL = (s1 - s0) / nSeg;
      for (let k = 0; k < nSeg; k++) {
        const aS = s0 + k * segL, bS = aS + segL;
        for (const side of [-1, 1]) {
          const mx = A[0] + ux * ((aS + bS) / 2) + nx * cOff * side;
          const mz = A[1] + uz * ((aS + bS) / 2) + nz * cOff * side;
          const ya = A[2] + slope * aS, yb = A[2] + slope * bS;
          const yMinR = Math.min(ya, yb), yMaxR = Math.max(ya, yb);
          const y0 = yMinR - 0.35, yTop = yMaxR + 0.95;
          const args = [mx, y0, mz, thick, yTop - y0, segL, Math.atan2(dx, dz)];
          const rotC = Math.atan2(dx, dz);
          let clearAll = true;
          for (const p of pads) {
            if (pointToBoxClearance(p.cx, p.cz, mx, mz, thick, segL, rotC) < p.r + TASK5_CURB_SPECS.landingDiscClearance) { clearAll = false; break; }
          }
          if (!clearAll) continue;
          if (boxClearanceToPaths(args, refPaths) >= 0.6) calls.push({ method: 'addBox', args, tag: `${routeId}:curb` });
        }
      }
    }
    // 4. Outer bend corner guard boxes well outside walkway and landing discs (filtered off reference paths).
    for (let i = 1; i < pts.length - 1; i++) {
      const V = pts[i];
      const d1 = Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
      const d2 = Math.hypot(pts[i + 1][0] - pts[i][0], pts[i + 1][1] - pts[i][1]);
      let bx = (pts[i][0] - pts[i - 1][0]) / d1 + (pts[i + 1][0] - pts[i][0]) / d2;
      let bz = (pts[i][1] - pts[i - 1][1]) / d1 + (pts[i + 1][1] - pts[i][1]) / d2;
      const bl = Math.hypot(bx, bz) || 1; bx /= bl; bz /= bl;
      const ox = -bx, oz = -bz, px = oz, pz = -ox;
      for (const lat of [-2.6, 0, 2.6]) {
        const gx = V[0] + ox * 6.2 + px * lat, gz = V[1] + oz * 6.2 + pz * lat;
        const args = [gx, V[2] - 0.8, gz, 0.35, 2.0, 2.4, Math.atan2(ox, oz)];
        const minDiscClear = Math.min(...pts.map((p) => pointToBoxClearance(p[0], p[1], gx, gz, 0.35, 2.4, Math.atan2(ox, oz))));
        if (minDiscClear < R + 0.5) continue;
        if (boxClearanceToPaths(args, refPaths) >= 1.25) calls.push({ method: 'addBox', args, tag: `${routeId}:cornerGuard` });
      }
    }
  }

  // Bridges: exact Isenmouthe + side parapets at x=954.3 & x=965.7 (height ~1.1m above deck 30.2), unchanged.
  const bridgeCalls = getTask5BridgeCalls();
  for (const c of bridgeCalls.isenmouthe) calls.push({ method: c.method, args: [...c.args], tag: 'isenmouthe:bridge' });
  const isenY0 = ISENMOUTHE.bridgeY - 0.6, isenH = 1.7;
  for (const cx of [954.3, 965.7]) {
    calls.push({ method: 'addBox', args: [cx, isenY0, 1165, 0.3, isenH, 21, 0], tag: 'isenmouthe:curb' });
  }
  for (const c of bridgeCalls.whiteBridge) {
    calls.push({ method: c.method, args: [...c.args], tag: c.method === 'addPlatformRect' ? 'whiteBridge:bridge' : 'whiteBridge:ramp' });
  }

  _task5PlatformCallsCache = calls;
  return calls;
}

// Build Task 5 ramp deck platforms (non-box entries from getTask5PlatformCalls) into a simulator object.
export function buildRampPlatforms(sim, pts, width) {
  void width;
  const entry = Object.values(BUILT_RAMP_ROUTES).find((r) => r.pts === pts);
  const routeId = entry ? Object.keys(BUILT_RAMP_ROUTES).find((k) => BUILT_RAMP_ROUTES[k] === entry) : null;
  for (const c of getTask5PlatformCalls()) {
    if (c.method === 'addBox') continue;
    if (routeId ? c.tag.startsWith(`${routeId}:`) : false) sim[c.method](...c.args);
  }
}

export function verifyTask5Platforms() {
  const errors = [];
  const routesStats = {};
  const allCalls = getTask5PlatformCalls();
  for (const c of allCalls) {
    if (!['addRamp', 'addPlatformRect', 'addPlatformCircle', 'addBox'].includes(c.method)) errors.push(`unexpected method ${c.method}`);
    if (!Array.isArray(c.args) || !c.args.every(Number.isFinite) || typeof c.tag !== 'string' || !c.tag) errors.push('invalid call entry in getTask5PlatformCalls');
  }

  for (const [routeId, spec] of Object.entries(BUILT_RAMP_ROUTES)) {
    const pts = spec.pts, width = spec.width, R = width * TASK5_CURB_SPECS.landingRadiusFactor;
    const ramps = allCalls.filter((c) => c.tag === `${routeId}:ramp`);
    if (ramps.length !== pts.length - 1) errors.push(`${routeId} ramp count mismatch`);
    for (let i = 0; i < Math.min(ramps.length, pts.length - 1); i++) {
      const c = ramps[i];
      if (c.method !== 'addRamp') errors.push(`${routeId} ramp ${i} not addRamp`);
      const A = pts[i], B = pts[i + 1], dx = B[0] - A[0], dz = B[1] - A[1], L = Math.hypot(dx, dz);
      if (Math.abs(c.args[0] - (A[0] + B[0]) / 2) > 1e-9 || Math.abs(c.args[1] - (A[1] + B[1]) / 2) > 1e-9) errors.push(`${routeId} ramp ${i} not centered at midpoint`);
      if (Math.abs(c.args[2] - width) > 1e-9 || Math.abs(c.args[3] - L) > 1e-9) errors.push(`${routeId} ramp ${i} width/len not full unshortened`);
      if (c.args[4] !== A[2] || c.args[5] !== B[2]) errors.push(`${routeId} ramp ${i} y0/y1 not exact A.y/B.y`);
    }

    const landings = allCalls.filter((c) => c.tag === `${routeId}:landing`);
    if (landings.length !== pts.length) errors.push(`${routeId} expected one landing pad per waypoint (${pts.length}), got ${landings.length}`);
    for (let i = 0; i < Math.min(landings.length, pts.length); i++) {
      const c = landings[i], V = pts[i];
      if (c.method !== 'addPlatformCircle' || c.args[1] !== V[2] || c.args[3] <= 0) errors.push(`${routeId} landing ${i} not exact level y circle`);
      if (task5LandingY(pts, i) !== V[2]) errors.push(`${routeId} task5LandingY not exact vertex y`);
    }

    const curbs = allCalls.filter((c) => c.tag === `${routeId}:curb`);
    const innerFaceMin = width >= 6 ? 2.65 : 2.25;
    let minInnerFace = Infinity, minDiscClear = Infinity;
    for (const c of curbs) {
      const [cx, y0, cz, w, h, d, rotY = 0] = c.args;
      let minSegDist = Infinity;
      for (let i = 0; i < pts.length - 1; i++) minSegDist = Math.min(minSegDist, projectSegment(cx, cz, pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1]).d);
      minInnerFace = Math.min(minInnerFace, minSegDist - w / 2);
      if (minSegDist - w / 2 < innerFaceMin - 1e-6) errors.push(`${routeId} curb inner face below ${innerFaceMin}m`);
      let dc = Infinity;
      for (const l of landings) dc = Math.min(dc, pointToBoxClearance(l.args[0], l.args[2], cx, cz, w, d, rotY) - l.args[3]);
      minDiscClear = Math.min(minDiscClear, dc);
      if (dc < TASK5_CURB_SPECS.landingDiscClearance - 1e-6) errors.push(`${routeId} curb closer than 0.6m to landing disc edge`);
      if (!(h > 0.5)) errors.push(`${routeId} curb height invalid`);
    }

    routesStats[routeId] = {
      width, landingRadius: R, rampCount: ramps.length, landingCount: landings.length,
      curbCount: curbs.length, minCurbInnerFace: minInnerFace, minCurbDiscClearance: minDiscClear,
    };
  }

  return { ok: errors.length === 0, errors, routes: routesStats };
}

function compassSector(b) {
  return ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'][Math.round(b / 45) % 8];
}

export const GEO_BEARINGS = {
  morannon: { bearing: bearingDeg(0, 0, MORANNON.x, MORANNON.z), sector: compassSector(bearingDeg(0, 0, MORANNON.x, MORANNON.z)) },
  barad_dur: { bearing: bearingDeg(0, 0, BARAD_DUR.x, BARAD_DUR.z), sector: compassSector(bearingDeg(0, 0, BARAD_DUR.x, BARAD_DUR.z)) },
  orodruin: { bearing: bearingDeg(0, 0, ORODRUIN.x, ORODRUIN.z), sector: compassSector(bearingDeg(0, 0, ORODRUIN.x, ORODRUIN.z)) },
};

// Pure-terrain walk polylines (documented and tested for slope and step size).
// Endpoints of SHELOB_TERRAIN_WALK_PTS are literally stair foot ground and grotto floor.
// WEST_TO_SHELOB_WALK_PTS starts on WEST_TRAIL centerline and reaches grotto floor on foot.
const WEST_X_AT_1400 = 662 + 6 * ((1400 - 1310) / (1465 - 1310));
export const SHELOB_TERRAIN_WALK_PTS = [
  [STAIR_FOOT_X, STAIR_FOOT_Z], [GROTTO_SITE_X, GROTTO_SITE_Z],
];
export const WEST_TO_SHELOB_WALK_PTS = [
  [WEST_X_AT_1400, 1400], [670, 1392], [GROTTO_SITE_X, GROTTO_SITE_Z],
];

// Terrain path from NURNEN_APPROACH_TRAIL (and WEST_RETURN_TRAIL junction) to overlook ramp foot.
export const NURNEN_TERRAIN_WALK_PTS = NURNEN_APPROACH_TRAIL.map((p) => [p[0], p[1]]);

export function sampleGroundWalk(walkXZ, maxStepLen = 1.0) {
  let maxGrade = 0, maxStepDy = 0, minLavaFree = true, waterCrossed = false;
  let prev = null;
  for (let i = 0; i < walkXZ.length - 1; i++) {
    const a = walkXZ[i], b = walkXZ[i + 1];
    const dx = b[0] - a[0], dz = b[1] - a[1], L = Math.hypot(dx, dz);
    const steps = Math.max(1, Math.ceil(L / maxStepLen));
    for (let k = i === 0 ? 0 : 1; k <= steps; k++) {
      const t = k / steps;
      const x = a[0] + dx * t, z = a[1] + dz * t;
      const y = mordorTargetHeight(x, z);
      if (lavaAt(x, z) !== null) minLavaFree = false;
      if (mordorWaterAt(x, z) !== null) waterCrossed = true;
      if (prev) {
        const ds = Math.hypot(x - prev.x, z - prev.z);
        if (ds > 1e-9) maxGrade = Math.max(maxGrade, Math.abs(y - prev.y) / ds);
        maxStepDy = Math.max(maxStepDy, Math.abs(y - prev.y));
      }
      prev = { x, z, y };
    }
  }
  return { maxGrade, maxStepDy, minLavaFree, waterCrossed, startY: mordorTargetHeight(walkXZ[0][0], walkXZ[0][1]), endY: mordorTargetHeight(walkXZ[walkXZ.length - 1][0], walkXZ[walkXZ.length - 1][1]) };
}

export function validateMordorGeo() {
  const errors = [];
  const checks = {};

  // Ruling 1 & Ruling 2 canon Cirith Ungol position & bearing.
  {
    const cb = bearingDeg(ORODRUIN.x, ORODRUIN.z, CIRITH_UNGOL.x, CIRITH_UNGOL.z);
    const rOro = Math.hypot(CIRITH_UNGOL.x - ORODRUIN.x, CIRITH_UNGOL.z - ORODRUIN.z);
    checks.cirithBearingFromOrodruin = cb;
    checks.cirithRFromOrodruin = rOro;
    if (!(cb >= 195 && cb <= 212)) errors.push(`CIRITH_UNGOL bearing from Orodruin ${cb.toFixed(3)} outside [195,212]`);
    if (!(rOro > 210)) errors.push(`CIRITH_UNGOL rFromOrodruin ${rOro} <= 210`);
    if (!inPlayableUnion(CIRITH_UNGOL.x, CIRITH_UNGOL.z)) errors.push('CIRITH_UNGOL not in playable union');
    if (lavaAt(CIRITH_UNGOL.x, CIRITH_UNGOL.z) !== null) errors.push('lavaAt non-null at CIRITH_UNGOL');
    if (Math.abs(mordorTargetHeight(CIRITH_UNGOL.x, CIRITH_UNGOL.z) - 96) > 0.05) errors.push('Cirith pass ground not at 96');
    if (!(CIRITH_STAIRS_PTS[0][1] < MINAS_MORGUL.z - 25)) errors.push('Cirith stairs do not start on north side of Morgul Vale');
    for (const p of WEST_RETURN_TRAIL) {
      if (Math.hypot(p[0] - ORODRUIN.x, p[1] - ORODRUIN.z) <= 215) errors.push('WEST_RETURN_TRAIL waypoint rFromOrodruin <= 215');
      if (!inPlayableUnion(p[0], p[1])) errors.push('WEST_RETURN_TRAIL waypoint outside playable union');
    }
  }

  // 1. 30,000 grid samples.
  {
    let sampleCount = 0, allFinite = true;
    for (let iz = 0; iz < 150; iz++) {
      const z = MORDOR_RECT.z0 + ((iz + 0.5) / 150) * (MORDOR_RECT.z1 - MORDOR_RECT.z0);
      for (let ix = 0; ix < 200; ix++) {
        const x = MORDOR_RECT.x0 + ((ix + 0.5) / 200) * (MORDOR_RECT.x1 - MORDOR_RECT.x0);
        const h = mordorTargetHeight(x, z);
        sampleCount++;
        if (!Number.isFinite(h) || Math.abs(h) > 1200) allFinite = false;
      }
    }
    checks.sampleCount = sampleCount;
    checks.allFinite = allFinite;
    if (!allFinite) errors.push('non-finite or extreme mordorTargetHeight in 30,000-point grid sample');
  }

  // 2. Rect weight zero on boundaries.
  {
    const edgePts = [
      [MORDOR_RECT.x0, 900], [MORDOR_RECT.x1, 900], [900, MORDOR_RECT.z0], [900, MORDOR_RECT.z1],
      [MORDOR_RECT.x0, MORDOR_RECT.z0], [MORDOR_RECT.x1, MORDOR_RECT.z1],
      [MORDOR_RECT.x0, MORDOR_RECT.z1], [MORDOR_RECT.x1, MORDOR_RECT.z0],
    ];
    const ok = edgePts.every(([x, z]) => mordorRectWeight(x, z) === 0);
    checks.rectBoundaryZero = ok;
    if (!ok) errors.push('mordorRectWeight non-zero on MORDOR_RECT boundary');
  }

  // 3. Ground trail grades on effective walking surface (all TRAIL_ROUTES incl westReturn & nurnenApproach).
  {
    let maxTrailGrade = 0, maxStep05 = 0;
    const perRoute = {};
    for (const [routeId, pts] of Object.entries(TRAIL_ROUTES)) {
      let routeMaxGrade = 0, routeMaxStep = 0;
      for (let i = 0; i < pts.length - 1; i++) {
        const a = pts[i], b = pts[i + 1];
        const dx = b[0] - a[0], dz = b[1] - a[1];
        const L = Math.hypot(dx, dz);
        if (L < 1e-6) continue;
        let prevS = 0, prevY = trailWalkSurfaceY(routeId, a[0], a[1]);
        for (let s = 2; s <= L + 1e-9; s += 2) {
          const ss = Math.min(s, L);
          const t = ss / L;
          const y = trailWalkSurfaceY(routeId, a[0] + dx * t, a[1] + dz * t);
          const ds = ss - prevS;
          if (ds > 1e-6) routeMaxGrade = Math.max(routeMaxGrade, Math.abs(y - prevY) / ds);
          prevS = ss; prevY = y;
          if (ss === L) break;
        }
        let py = trailWalkSurfaceY(routeId, a[0], a[1]);
        for (let s = 0.5; s <= L + 1e-9; s += 0.5) {
          const ss = Math.min(s, L);
          const t = ss / L;
          const y = trailWalkSurfaceY(routeId, a[0] + dx * t, a[1] + dz * t);
          routeMaxStep = Math.max(routeMaxStep, Math.abs(y - py));
          py = y;
          if (ss === L) break;
        }
      }
      perRoute[routeId] = { maxGrade: routeMaxGrade, maxStep05: routeMaxStep };
      maxTrailGrade = Math.max(maxTrailGrade, routeMaxGrade);
      maxStep05 = Math.max(maxStep05, routeMaxStep);
      if (routeMaxGrade > 0.68) errors.push(`trail ${routeId} max grade ${routeMaxGrade.toFixed(3)} exceeds 0.68`);
      if (routeMaxStep > 0.34) errors.push(`trail ${routeId} 0.5m step dy ${routeMaxStep.toFixed(3)} exceeds 0.34m`);
    }
    checks.perRouteGrades = perRoute;
    checks.maxTrailGrade = maxTrailGrade;
    checks.maxStep05 = maxStep05;
  }

  // 4. DOOR_CAUSEWAY_PTS.
  {
    let maxSlope = 0, minLen = Infinity, maxLen = 0;
    for (const p of DOOR_CAUSEWAY_PTS) if (!p.every(Number.isFinite)) errors.push('non-finite DOOR_CAUSEWAY_PTS point');
    for (let i = 1; i < DOOR_CAUSEWAY_PTS.length; i++) {
      const a = DOOR_CAUSEWAY_PTS[i - 1], b = DOOR_CAUSEWAY_PTS[i];
      const h = Math.hypot(b[0] - a[0], b[1] - a[1]);
      const slope = Math.abs(b[2] - a[2]) / h;
      minLen = Math.min(minLen, h); maxLen = Math.max(maxLen, h);
      maxSlope = Math.max(maxSlope, slope);
      if (slope > 0.65) errors.push(`DOOR_CAUSEWAY_PTS segment ${i - 1}-${i} slope ${slope.toFixed(3)} > 0.65`);
    }
    const last = DOOR_CAUSEWAY_PTS[DOOR_CAUSEWAY_PTS.length - 1];
    if (Math.abs(last[2] - SAMMATH.floorY) > 0.01 || Math.hypot(last[0] - SAMMATH.doorX, last[1] - SAMMATH.doorZ) > 0.01) {
      errors.push('DOOR_CAUSEWAY_PTS last point does not match Sammath door floor');
    }
    const first = DOOR_CAUSEWAY_PTS[0];
    const appEnd = SE_DOOR_APPROACH[SE_DOOR_APPROACH.length - 1];
    const footGap = Math.hypot(first[0] - appEnd[0], first[1] - appEnd[1]);
    if (footGap > 2) errors.push('DOOR_CAUSEWAY_PTS first point not within 2m of SE_DOOR_APPROACH end');
    checks.doorCauseway = { count: DOOR_CAUSEWAY_PTS.length, maxSlope, minSegLen: minLen, maxSegLen: maxLen, footGap };
  }

  // 5. Stairs & ramp leg slope bounds + non-overlap separations.
  {
    const checkPoly = (id, pts, lo, hi, minNonAdj) => {
      let minS = Infinity, maxS = 0, minSep = Infinity;
      for (let i = 1; i < pts.length; i++) {
        const a = pts[i - 1], b = pts[i];
        const h = Math.hypot(b[0] - a[0], b[1] - a[1]);
        const s = Math.abs(b[2] - a[2]) / h;
        minS = Math.min(minS, s); maxS = Math.max(maxS, s);
        if (!(s >= lo && s <= hi)) errors.push(`${id} leg ${i - 1}-${i} slope ${s.toFixed(3)} outside [${lo},${hi}]`);
      }
      for (let i = 0; i < pts.length - 1; i++) {
        for (let j = i + 2; j < pts.length - 1; j++) {
          const d = segmentSegDist(pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1], pts[j][0], pts[j][1], pts[j + 1][0], pts[j + 1][1]);
          minSep = Math.min(minSep, d);
          if (d < minNonAdj) errors.push(`${id} non-adjacent segment separation ${d.toFixed(2)} < ${minNonAdj}`);
        }
      }
      return { minSlope: minS, maxSlope: maxS, minNonAdjSep: minSep };
    };
    checks.cirithStairsSlope = checkPoly('CIRITH_STAIRS_PTS', CIRITH_STAIRS_PTS, 0.25, 0.65, 6);
    checks.cirithReturnSlope = checkPoly('CIRITH_RETURN_RAMPS_PTS', CIRITH_RETURN_RAMPS_PTS, 0.25, 0.65, 6);
    checks.nurnenRampSlope = checkPoly('NURNEN_OVERLOOK_RAMP_PTS', NURNEN_OVERLOOK_RAMP_PTS, 0.22, 0.48, 6);
    const rFirst = CIRITH_RETURN_RAMPS_PTS[0], rLast = CIRITH_RETURN_RAMPS_PTS[CIRITH_RETURN_RAMPS_PTS.length - 1];
    if (Math.hypot(rFirst[0] - CIRITH_UNGOL.x, rFirst[1] - CIRITH_UNGOL.z) > 1e-6 || Math.abs(rFirst[2] - CIRITH_UNGOL.y) > 1e-6) errors.push('CIRITH_RETURN_RAMPS_PTS does not start at pass');
    if (Math.hypot(rLast[0] - WEST_RETURN_TRAIL[0][0], rLast[1] - WEST_RETURN_TRAIL[0][1]) > 1e-6 || Math.abs(rLast[2] - WEST_RETURN_TRAIL[0][2]) > 0.05) errors.push('CIRITH_RETURN_RAMPS_PTS last point not on WEST_RETURN_TRAIL start landing');
    const nFirst = NURNEN_OVERLOOK_RAMP_PTS[0], nLast = NURNEN_OVERLOOK_RAMP_PTS[NURNEN_OVERLOOK_RAMP_PTS.length - 1];
    if (Math.abs(nLast[0] - NURNEN_OVERLOOK.x) > 1e-6 || Math.abs(nLast[1] - NURNEN_OVERLOOK.z) > 1e-6 || Math.abs(nLast[2] - NURNEN_OVERLOOK.y) > 1e-6) errors.push('NURNEN_OVERLOOK_RAMP_PTS does not end at exact NURNEN_OVERLOOK');
    const nAppEnd = NURNEN_APPROACH_TRAIL[NURNEN_APPROACH_TRAIL.length - 1];
    if (Math.hypot(nFirst[0] - nAppEnd[0], nFirst[1] - nAppEnd[1]) > 1e-6 || Math.abs(nFirst[2] - nAppEnd[2]) > 1e-6) errors.push('NURNEN_OVERLOOK_RAMP_PTS start does not meet NURNEN_APPROACH_TRAIL end');
  }

  // 6. Dead Marshes causeway freeboard & no water.
  {
    const a = [482, 516], b = [662, 696];
    const L = Math.hypot(b[0] - a[0], b[1] - a[1]);
    let minGround = Infinity, waterHits = 0;
    for (let s = 0; s <= L + 1e-9; s += 2) {
      const t = Math.min(1, s / L);
      const x = lerp(a[0], b[0], t), z = lerp(a[1], b[1], t);
      minGround = Math.min(minGround, mordorTargetHeight(x, z));
      if (mordorWaterAt(x, z) !== null) waterHits++;
    }
    const freeboard = minGround - 1.8;
    checks.minCausewayGround = minGround;
    checks.minCausewayFreeboard = freeboard;
    if (waterHits > 0) errors.push(`mordorWaterAt non-null at ${waterHits} causeway points`);
    if (minGround < 3.2) errors.push(`causeway ground ${minGround.toFixed(3)} below 3.2m`);
  }

  // 7. Lava flows non-uphill, clear of trails & banners, pools valid.
  {
    let minLavaTrailClear = Infinity, minLavaBannerDist = Infinity;
    for (const flow of MORDOR_LAVA_FLOWS) {
      if (flow.kind !== 'lava') continue;
      const pts = flow.points;
      if (!(pts[0][2] > pts[pts.length - 1][2])) errors.push(`lava flow ${flow.id} does not start higher than end`);
      for (let i = 0; i < pts.length; i++) {
        if (i > 0 && pts[i][2] > pts[i - 1][2] + 1e-6) errors.push(`lava flow ${flow.id} rises uphill at vertex ${i}`);
        const tc = trailClearanceAt(pts[i][0], pts[i][1]).d;
        minLavaTrailClear = Math.min(minLavaTrailClear, tc);
        if (tc < 7) errors.push(`lava flow ${flow.id} vertex ${i} within 7m of trail (${tc.toFixed(2)}m)`);
        for (const c of CAMPS) {
          const bd = Math.hypot(pts[i][0] - c.banner[0], pts[i][1] - c.banner[1]);
          minLavaBannerDist = Math.min(minLavaBannerDist, bd);
          if (bd < 8) errors.push(`lava flow ${flow.id} vertex ${i} within 8m of camp banner ${c.id}`);
        }
      }
      for (let i = 1; i < pts.length; i++) {
        for (let k = 1; k < 8; k++) {
          const t = k / 8;
          const x = lerp(pts[i - 1][0], pts[i][0], t), z = lerp(pts[i - 1][1], pts[i][1], t);
          const d = trailClearanceAt(x, z).d;
          if (d < flow.width * 0.5 + 5) errors.push(`lava flow ${flow.id} segment passes within width/2+5m of trail`);
          for (const c of CAMPS) {
            if (Math.hypot(x - c.banner[0], z - c.banner[1]) < 10) errors.push(`lava flow ${flow.id} segment passes near camp banner ${c.id}`);
          }
        }
      }
    }
    for (const pool of LAVA_POOLS) {
      const cl = trailClearanceAt(pool.x, pool.z).d;
      if (!(cl > pool.r + 8)) errors.push(`lava pool center too close to trail (${cl.toFixed(2)} vs r+8=${pool.r + 8})`);
      if (lavaAt(pool.x, pool.z) !== pool.y) errors.push('lavaAt at pool center !== pool.y');
      if (!(mordorTargetHeight(pool.x, pool.z) < pool.y)) errors.push('lava pool ground not below pool y');
    }
    checks.minLavaTrailClearance = minLavaTrailClear;
    checks.minLavaBannerDist = minLavaBannerDist;
  }

  // 8. Camps checks.
  {
    const ids = new Set();
    let minBannerTrail = Infinity, minCampROro = Infinity;
    for (const c of CAMPS) {
      if (ids.has(c.id)) errors.push(`duplicate camp id ${c.id}`);
      ids.add(c.id);
      if (!Number.isFinite(mordorTargetHeight(c.x, c.z)) || !Number.isFinite(mordorTargetHeight(c.banner[0], c.banner[1]))) errors.push(`non-finite ground at camp ${c.id}`);
      const bd = trailClearanceAt(c.banner[0], c.banner[1]).d;
      minBannerTrail = Math.min(minBannerTrail, bd);
      if (bd < 6) errors.push(`camp ${c.id} banner too close to trail (${bd.toFixed(2)}m)`);
      const rOro = Math.hypot(c.x - ORODRUIN.x, c.z - ORODRUIN.z);
      minCampROro = Math.min(minCampROro, rOro);
      if (!(rOro > 207)) errors.push(`camp ${c.id} inside Orodruin exclusion radius (${rOro.toFixed(1)}m)`);
      if (lavaAt(c.banner[0], c.banner[1]) !== null || lavaAt(c.x, c.z) !== null) errors.push(`lavaAt non-null at camp ${c.id}`);
    }
    if (ids.size !== 7) errors.push('expected 7 unique camps');
    checks.minCampBannerTrailDist = minBannerTrail;
    checks.minCampRFromOrodruin = minCampROro;
  }

  // 9. MORGUL_BRIDGE checks.
  {
    const bSeg = pointSegDist2D(MORGUL_BRIDGE.x, MORGUL_BRIDGE.z, 662, 1310, 668, 1465);
    if (bSeg >= 1) errors.push('MORGUL_BRIDGE off WEST_TRAIL segment');
    let streamCrossDist = Infinity;
    const stream = MORDOR_LAVA_FLOWS.find((f) => f.kind === 'morgulduin');
    for (let i = 1; i < stream.points.length; i++) {
      streamCrossDist = Math.min(streamCrossDist, pointSegDist2D(MORGUL_BRIDGE.x, MORGUL_BRIDGE.z, stream.points[i - 1][0], stream.points[i - 1][1], stream.points[i][0], stream.points[i][1]));
    }
    const wCenter = mordorWaterAt(MORGUL_BRIDGE.x, MORGUL_BRIDGE.z);
    const wN = mordorWaterAt(MORGUL_BRIDGE.x, MORGUL_BRIDGE.z - 14);
    const wS = mordorWaterAt(MORGUL_BRIDGE.x, MORGUL_BRIDGE.z + 14);
    if (streamCrossDist >= 3 || wCenter === null || wN !== null || wS !== null) errors.push('MORGUL_BRIDGE water/stream checks failed');
    checks.morgulBridge = { roadSegDist: bSeg, streamCrossDist, waterYAtBridge: wCenter, bankWaterNull: wN === null && wS === null };
  }

  // 10. SAMMATH interior ground and lava checks.
  {
    const gDoor = mordorTargetHeight(SAMMATH.doorX, SAMMATH.doorZ);
    const gTun = mordorTargetHeight(SAMMATH.doorX + SAMMATH.inX * 14, SAMMATH.doorZ + SAMMATH.inZ * 14);
    const bx = SAMMATH.doorX + SAMMATH.inX * 38, bz = SAMMATH.doorZ + SAMMATH.inZ * 38;
    const gBank = mordorTargetHeight(bx, bz);
    const gChasm = mordorTargetHeight(SAMMATH.chasmX, SAMMATH.chasmZ);
    const lChasm = lavaAt(SAMMATH.chasmX, SAMMATH.chasmZ);
    const bankBesideBridgeLava = lavaAt(SAMMATH.doorX + SAMMATH.inX * 38, SAMMATH.doorZ + SAMMATH.inZ * 38);
    if (Math.abs(gDoor - SAMMATH.floorY) > 0.05) errors.push(`Sammath door ground ${gDoor} != floorY ${SAMMATH.floorY}`);
    if (Math.abs(gTun - SAMMATH.floorY) > 0.1) errors.push('Sammath tunnel midpoint ground != floorY');
    if (Math.abs(gBank - SAMMATH.floorY) > 0.1) errors.push('Sammath chamber bank ground != floorY');
    if (lChasm !== SAMMATH.lavaY || !(gChasm < SAMMATH.lavaY)) errors.push('Sammath chasm lava or floor mismatch');
    if (bankBesideBridgeLava !== null) errors.push('lavaAt non-null on Sammath solid bank');
    checks.sammath = { doorY: SAMMATH.floorY, gDoor, gTun, gBank, gChasm, lavaY: SAMMATH.lavaY };
  }

  // 11. Barad-dur interior rectangle corners at 128.0 +/- 0.15.
  {
    let maxDev = 0;
    for (const sx of [-58, 58]) for (const sz of [-48, 48]) {
      maxDev = Math.max(maxDev, Math.abs(mordorTargetHeight(BARAD_DUR.x + sx, BARAD_DUR.z + sz) - BARAD_DUR.groundY));
    }
    checks.baradCornerMaxDev = maxDev;
    if (maxDev > 0.15) errors.push(`Barad-dur flat rect corner deviation ${maxDev} > 0.15`);
  }

  // 12. Shelob grotto natural surroundings, clearances and pure-terrain walk from WEST_TRAIL through stair foot to grotto.
  {
    let minRing = Infinity, maxRing = -Infinity;
    for (let a = 0; a < 36; a++) {
      const th = (a / 36) * TAU;
      const h = mordorTargetHeight(SHELOB_LAIR.x + 15 * Math.cos(th), SHELOB_LAIR.z + 15 * Math.sin(th));
      minRing = Math.min(minRing, h); maxRing = Math.max(maxRing, h);
    }
    let minBannerD = Infinity;
    for (const c of CAMPS) minBannerD = Math.min(minBannerD, Math.hypot(SHELOB_LAIR.x - c.banner[0], SHELOB_LAIR.z - c.banner[1]));
    const towerD = Math.hypot(SHELOB_LAIR.x - MINAS_MORGUL.x, SHELOB_LAIR.z - MINAS_MORGUL.z);
    if (minRing < SHELOB_LAIR.y - 3 || maxRing > SHELOB_LAIR.y + 3) errors.push(`Shelob 15m ring ground [${minRing.toFixed(2)},${maxRing.toFixed(2)}] outside ±3m of ${SHELOB_LAIR.y}`);
    if (minBannerD < 25 || towerD < 25) errors.push('Shelob too close to camp banner or Minas Morgul tower');
    if (lavaAt(SHELOB_LAIR.x, SHELOB_LAIR.z) !== null || mordorWaterAt(SHELOB_LAIR.x, SHELOB_LAIR.z) !== null) errors.push('lava/water non-null at Shelob');

    const walk = sampleGroundWalk(SHELOB_TERRAIN_WALK_PTS, 1.0);
    const walk2m = sampleGroundWalk(SHELOB_TERRAIN_WALK_PTS, 2.0);
    const westWalk = sampleGroundWalk(WEST_TO_SHELOB_WALK_PTS, 2.0);
    const westWalk1m = sampleGroundWalk(WEST_TO_SHELOB_WALK_PTS, 1.0);
    const s0x = CIRITH_STAIRS_PTS[0][0], s0z = CIRITH_STAIRS_PTS[0][1];
    const s0Ground = mordorTargetHeight(s0x, s0z);
    const startAtStairFoot = Math.hypot(SHELOB_TERRAIN_WALK_PTS[0][0] - s0x, SHELOB_TERRAIN_WALK_PTS[0][1] - s0z) < 1e-9;
    const endAtGrotto = Math.abs(walk.endY - SHELOB_LAIR.y) < 0.01 && Math.hypot(SHELOB_TERRAIN_WALK_PTS[1][0] - SHELOB_LAIR.x, SHELOB_TERRAIN_WALK_PTS[1][1] - SHELOB_LAIR.z) < 1e-9;
    // Simulate supportAt ground level (empty platform simulator over mordorTargetHeight) along walks.
    const groundSim = createPlatformSimulator(mordorTargetHeight);
    let supMaxGrade = 0, prevSupY = null;
    for (let i = 0; i < SHELOB_TERRAIN_WALK_PTS.length - 1; i++) {
      const a = SHELOB_TERRAIN_WALK_PTS[i], b = SHELOB_TERRAIN_WALK_PTS[i + 1];
      const L = Math.hypot(b[0] - a[0], b[1] - a[1]), steps = Math.ceil(L / 1.0);
      for (let k = i === 0 ? 0 : 1; k <= steps; k++) {
        const t = k / steps, x = lerp(a[0], b[0], t), z = lerp(a[1], b[1], t);
        const sy = groundSim.supportAt(x, z, prevSupY === null ? mordorTargetHeight(x, z) : prevSupY, 0.85);
        if (prevSupY !== null) supMaxGrade = Math.max(supMaxGrade, Math.abs(sy - prevSupY) / (L / steps));
        prevSupY = sy;
      }
    }
    checks.shelobWalk = {
      ...walk,
      maxStepDy2m: walk2m.maxStepDy,
      maxGrade2m: walk2m.maxGrade,
      westWalkGrade: westWalk.maxGrade, westWalkStep2m: westWalk.maxStepDy, westWalkStep1m: westWalk1m.maxStepDy,
      ringMin: minRing, ringMax: maxRing, minBannerD, towerD, supMaxGrade,
      s0Ground, startAtStairFoot, endAtGrotto,
    };
    if (walk.maxGrade > 0.35 || supMaxGrade > 0.35 || walk2m.maxStepDy > 0.3 + 1e-9 || walk.maxStepDy > 0.3 + 1e-9) errors.push(`Shelob terrain walk too steep/steppy: ${JSON.stringify(walk)}`);
    if (westWalk.maxGrade > 0.35 || westWalk.maxStepDy > 0.3 + 1e-9 || westWalk1m.maxStepDy > 0.3 + 1e-9) errors.push(`WEST_TRAIL to Shelob terrain walk too steep/steppy: ${JSON.stringify(westWalk)}`);
    if (!startAtStairFoot || Math.abs(s0Ground - CIRITH_STAIRS_PTS[0][2]) > 0.05) errors.push('Shelob walk does not start at stair foot ground matching elevation');
    if (!endAtGrotto || !walk.minLavaFree || walk.waterCrossed) errors.push('Shelob walk endpoint/hazard check failed');
  }

  // 13. Nurnen terrain approach path (from WEST_RETURN_TRAIL via NURNEN_APPROACH_TRAIL to ramp foot) slope <= 0.45.
  {
    const walk = sampleGroundWalk(NURNEN_TERRAIN_WALK_PTS, 1.0);
    const r0y = NURNEN_OVERLOOK_RAMP_PTS[0][2];
    checks.nurnenApproachWalk = { ...walk, rampFootY: r0y, footMatchDiff: Math.abs(walk.endY - r0y) };
    if (walk.maxGrade > 0.45) errors.push(`Nurnen terrain approach walk max grade ${walk.maxGrade.toFixed(3)} > 0.45`);
    if (Math.abs(walk.endY - r0y) > 0.05) errors.push(`Nurnen ramp foot ground ${walk.endY} != ramp start ${r0y}`);
  }

  // 14. Task 5 simulated addRamp/addPlatformRect support check.
  {
    const plat = verifyTask5Platforms();
    checks.task5Platforms = plat;
    if (!plat.ok) for (const e of plat.errors) errors.push(`Task5 platform sim: ${e}`);
  }

  // Extra sightline, marsh pool clearance, atmosphere bounds.
  {
    const eyeY = NURNEN_OVERLOOK.y + 1.7;
    let minRayClear = Infinity;
    for (let z = 1715; z <= 2190; z += 10) {
      const t = (z - NURNEN_OVERLOOK.z) / (2190 - NURNEN_OVERLOOK.z);
      const x = lerp(NURNEN_OVERLOOK.x, 1280, t);
      const rayY = lerp(eyeY, nurnenLake.waterY, t);
      minRayClear = Math.min(minRayClear, rayY - mordorTargetHeight(x, z));
    }
    checks.nurnenSightlineMinClearance = minRayClear;
    if (minRayClear < 2) errors.push(`Nurnen sightline min clearance ${minRayClear.toFixed(2)}m < 2m`);

    const poolEdgeChecks = MORDOR_MARSH_POOLS.every((p) => closestOnIndex(p.x, p.z, MAIN_INDEX).d >= Math.max(p.rx, p.rz) + 9);
    checks.marshPoolClearOfCauseway = poolEdgeChecks;
    if (!poolEdgeChecks) errors.push('marsh pool center too close to SE_MAIN_TRAIL causeway');
  }

  return {
    ok: errors.length === 0,
    errors,
    stats: {
      sampleCount: checks.sampleCount,
      maxTrailGrade: checks.maxTrailGrade,
      minCampBannerTrailDist: checks.minCampBannerTrailDist,
      minCausewayFreeboard: checks.minCausewayFreeboard,
      lavaFlowCount: MORDOR_LAVA_FLOWS.filter((f) => f.kind === 'lava').length,
      marshPoolCount: MORDOR_MARSH_POOLS.length,
      checks,
    },
  };
}
