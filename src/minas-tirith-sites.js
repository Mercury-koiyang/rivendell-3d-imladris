// Deterministic 2D OBB site plan for Minas Tirith houses, tier landmarks & Citadel monuments.
// Pure math (no Three.js / DOM): guarantees buildings never overlap roads, walls, keel rock or each other.
import {
  MT, tierY, tierRin, gatePoint, polarPoint, MT_ROAD_SEGMENTS, NORTHWAY_ROAD, SOUTH_HARLOND_ROAD, RAMMAS_GATES,
} from './minas-tirith-geo.js';

export function obbCorners(b) {
  const c = Math.cos(b.rotY), s = Math.sin(b.rotY);
  const hw = b.hw, hd = b.hd;
  // local X maps to (c, -s), local Z maps to (s, c) in world per physics addBox convention
  const ux = c, uz = -s, vx = s, vz = c;
  return [
    [b.x + ux * hw + vx * hd, b.z + uz * hw + vz * hd],
    [b.x - ux * hw + vx * hd, b.z - uz * hw + vz * hd],
    [b.x - ux * hw - vx * hd, b.z - uz * hw - vz * hd],
    [b.x + ux * hw - vx * hd, b.z + uz * hw - vz * hd],
  ];
}

export function obbOverlap2D(a, b, gap = 0) {
  const axX = Math.cos(a.rotY), axZ = -Math.sin(a.rotY); // local X axis
  const azX = Math.sin(a.rotY), azZ = Math.cos(a.rotY);  // local Z axis
  const bxX = Math.cos(b.rotY), bxZ = -Math.sin(b.rotY);
  const bzX = Math.sin(b.rotY), bzZ = Math.cos(b.rotY);
  const axes = [[axX, axZ], [azX, azZ], [bxX, bxZ], [bzX, bzZ]];
  const ca = obbCorners(a), cb = obbCorners(b);
  for (const [ux, uz] of axes) {
    let minA = Infinity, maxA = -Infinity, minB = Infinity, maxB = -Infinity;
    for (const p of ca) { const v = p[0] * ux + p[1] * uz; if (v < minA) minA = v; if (v > maxA) maxA = v; }
    for (const p of cb) { const v = p[0] * ux + p[1] * uz; if (v < minB) minB = v; if (v > maxB) maxB = v; }
    if (maxA + gap <= minB || maxB + gap <= minA) return false;
  }
  return true;
}

function segDist(x, z, ax, az, bx, bz) {
  const dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz || 1;
  const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / l2));
  return Math.hypot(x - (ax + dx * t), z - (az + dz * t));
}

function distToPolyline(x, z, pts) {
  let best = Infinity;
  for (let i = 0; i < pts.length - 1; i++) {
    best = Math.min(best, segDist(x, z, pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1]));
  }
  return best;
}

const ROAD_BUCKETS = (() => {
  const cell = 32, map = new Map();
  for (const s of MT_ROAD_SEGMENTS) {
    const pad = s.halfW + 24;
    const x0 = Math.min(s.p0[0], s.p1[0]) - pad, x1 = Math.max(s.p0[0], s.p1[0]) + pad;
    const z0 = Math.min(s.p0[1], s.p1[1]) - pad, z1 = Math.max(s.p0[1], s.p1[1]) + pad;
    for (let gx = Math.floor(x0 / cell); gx <= Math.floor(x1 / cell); gx++) {
      for (let gz = Math.floor(z0 / cell); gz <= Math.floor(z1 / cell); gz++) {
        const key = gx * 100003 + gz;
        if (!map.has(key)) map.set(key, []);
        map.get(key).push(s);
      }
    }
  }
  return { cell, map };
})();

export function pointToRoadClearance(x, z) {
  let minClear = 32; // beyond bucket reach assume >=32m clearance unless other roads below
  const arr = ROAD_BUCKETS.map.get(Math.floor(x / ROAD_BUCKETS.cell) * 100003 + Math.floor(z / ROAD_BUCKETS.cell));
  if (arr) {
    minClear = Infinity;
    for (let i = 0; i < arr.length; i++) {
      const s = arr[i];
      const d = segDist(x, z, s.p0[0], s.p0[1], s.p1[0], s.p1[1]);
      const clear = d - s.halfW;
      if (clear < minClear) minClear = clear;
    }
  }
  // Outer causeway / Northway / South roads also keep clear of generic buildings
  if (z > 1300 && z < 1900) {
    const cD = segDist(x, z, 452, MT.cz, 260, MT.cz);
    minClear = Math.min(minClear, cD - 6.2);
  }
  minClear = Math.min(minClear, distToPolyline(x, z, NORTHWAY_ROAD) - 5.5, distToPolyline(x, z, SOUTH_HARLOND_ROAD) - 5.5);
  // Osgiliath east link trail
  minClear = Math.min(minClear, distToPolyline(x, z, [[596, 1620], [648, 1586], [672, 1522], [666.5, 1402]]) - 5.0);
  return minClear;
}

function angleDiff(a, b) {
  let d = a - b;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return d;
}

export function isSiteClearOnTier(k, box, others, gap = 2.0) {
  const { cx, cz } = MT;
  // Check 5x5 sample points inside footprint for wall & road clearance
  const c = Math.cos(box.rotY), s = Math.sin(box.rotY);
  const ux = c, uz = -s, vx = s, vz = c;
  for (let i = -2; i <= 2; i++) {
    for (let j = -2; j <= 2; j++) {
      const px = box.x + ux * box.hw * (i / 2) + vx * box.hd * (j / 2);
      const pz = box.z + uz * box.hw * (i / 2) + vz * box.hd * (j / 2);
      const r = Math.hypot(px - cx, pz - cz);
      if (k >= 1 && k <= 6) {
        const clearOuter = tierRin(k) - 1.8;
        const clearInner = tierRin(k + 1) + MT.wallT[k] + 1.8;
        if (r > clearOuter || r < clearInner) return false;
        // Keep off eastern ship-keel rock spine (bisecting levels 2..6)
        const angAbs = Math.abs(Math.atan2(pz - cz, px - cx));
        if (k >= 2 && angAbs < 0.28) return false;
        // Keep Fen Hollen inner plaza on west clear
        if (k === 6 && Math.abs(angleDiff(Math.atan2(pz - cz, px - cx), Math.PI)) < 0.22) return false;
        // Reserve western fifth-wall-height Hallows sector (Rath Dínen precinct, reached via Fen Hollen) clear of ordinary tier-5 buildings
        if (k === 5 && Math.abs(angleDiff(Math.atan2(pz - cz, px - cx), Math.PI)) < 0.92) return false;
      } else if (k === 7) {
        if (r > tierRin(7) - 7.5) return false;
        // Keep main Citadel processional axis from gate to Court open (|z-CZ| narrow)
        if (px > MT.cx + 18 && Math.abs(pz - cz) < 8.5) return false;
      }
      // Road clearance sample: point outside road halfW + 1.4m
      if (pointToRoadClearance(px, pz) < 1.6) return false;
    }
  }
  // Also check OBB overlap with expanded road corridors in local buckets
  const bRad = Math.hypot(box.hw, box.hd);
  const reach = bRad + 18;
  for (let gx = Math.floor((box.x - reach) / ROAD_BUCKETS.cell); gx <= Math.floor((box.x + reach) / ROAD_BUCKETS.cell); gx++) {
    for (let gz = Math.floor((box.z - reach) / ROAD_BUCKETS.cell); gz <= Math.floor((box.z + reach) / ROAD_BUCKETS.cell); gz++) {
      const arr = ROAD_BUCKETS.map.get(gx * 100003 + gz);
      if (!arr) continue;
      for (let i = 0; i < arr.length; i++) {
        const s = arr[i];
        const roadBox = s._obb || (s._obb = { x: s.cx, z: s.cz, hw: s.w * 0.5 + 1.4, hd: s.len * 0.5 + 1.4, rotY: s.rotY });
        if (obbOverlap2D(box, roadBox, 0)) return false;
      }
    }
  }
  for (let i = 0; i < others.length; i++) {
    const o = others[i];
    const maxD = Math.hypot(box.hw, box.hd) + Math.hypot(o.hw, o.hd) + gap;
    if (Math.abs(box.x - o.x) > maxD || Math.abs(box.z - o.z) > maxD) continue;
    if (obbOverlap2D(box, o, gap)) return false;
  }
  return true;
}

function findSiteOnTier(k, prefAng, prefDepthFrac, hw, hd, others, opts = {}) {
  // Candidates are already ordered by closeness to preference: return first clear site (fast O(1) amortised)
  const clearInner = tierRin(k + 1) + MT.wallT[k] + 1.8;
  const clearOuter = tierRin(k) - 1.8;
  for (let ai = 0; ai < 120; ai++) {
    const step = ai === 0 ? 0 : ((ai % 2 ? 1 : -1) * Math.ceil(ai / 2) * 0.022);
    const ang = prefAng + step;
    if (opts.maxAbsAng !== undefined && Math.abs(Math.atan2(Math.sin(ang), Math.cos(ang))) > opts.maxAbsAng) continue;
    for (let di = 0; di <= 20; di++) {
      const df = di === 0 ? prefDepthFrac : clamp01(prefDepthFrac + ((di % 2 ? 1 : -1) * Math.ceil(di / 2)) * 0.08);
      const r = clearInner + (clearOuter - clearInner) * clamp01(df);
      const rotY = Math.atan2(Math.cos(ang), Math.sin(ang));
      const x = MT.cx + Math.cos(ang) * r, z = MT.cz + Math.sin(ang) * r;
      const box = { x, z, hw, hd, rotY };
      if (!isSiteClearOnTier(k, box, others, opts.gap ?? 2.0)) continue;
      return { ...box, tier: k, y: tierY(k), ang, r };
    }
  }
  return null;
}

function clamp01(v) { return v < 0 ? 0 : v > 1 ? 1 : v; }

function computeCitadelPlan() {
  // Citadel fixed non-overlapping monuments (verified OBB non-overlap below)
  const hallKings = { id: 'hall_of_kings', kind: 'hallKings', x: MT.cx + 4, z: MT.cz, hw: 16, hd: 19, rotY: Math.PI / 2, y: tierY(7), w: 32, d: 38 };
  // Note: for rotY = PI/2 local X maps to (cos=0, -sin=-1) i.e. Z axis, local Z maps to (sin=1, cos=0) X axis.
  // Define explicit w (along X world) and d (along Z world) with rotY=0 for axis-aligned Citadel rectangles to keep simple!
  hallKings.rotY = 0; hallKings.hw = 16; hallKings.hd = 19; // half X = 16 (32m wide E-W), half Z = 19 (38m N-S)
  hallKings.x0 = hallKings.x - hallKings.hw; hallKings.x1 = hallKings.x + hallKings.hw;
  hallKings.z0 = hallKings.z - hallKings.hd; hallKings.z1 = hallKings.z + hallKings.hd;

  const tower = {
    id: 'tower_of_ecthelion', kind: 'tower', x: MT.cx - 33, z: MT.cz, rOuter: 10.5, rInner: 8.1,
    y: tierY(7), height: MT.towerHeight, doorAngle: Math.PI / 2, // door on +Z (south) side
  };

  const merethrond = {
    id: 'merethrond', kind: 'merethrond', x: MT.cx - 35, z: MT.cz - 44, rotY: 0,
    hw: 13, hd: 11, y: tierY(7), w: 26, d: 22,
  };

  const kingsHouse = {
    id: 'kings_house', kind: 'kingsHouse', x: MT.cx - 30, z: MT.cz + 52, rotY: 0,
    hw: 12, hd: 10, y: tierY(7), w: 24, d: 20,
  };

  const guardBarracks = {
    id: 'citadel_guard_barracks', kind: 'guardBarracks', x: MT.cx + 32, z: MT.cz - 50, rotY: 0,
    hw: 13, hd: 9, y: tierY(7), w: 26, d: 18,
  };

  const court = { x: MT.cx + 52, z: MT.cz, y: tierY(7), r: 25, fountainX: MT.cx + 52, fountainZ: MT.cz + 12.5, treeX: MT.cx + 52, treeZ: MT.cz - 12.5 };

  const others = [hallKings, merethrond, kingsHouse, guardBarracks];
  // Pairwise non-overlap assertion data
  for (let i = 0; i < others.length; i++) {
    for (let j = i + 1; j < others.length; j++) {
      if (obbOverlap2D(others[i], others[j], 3)) throw new Error(`Citadel monument overlap: ${others[i].id} vs ${others[j].id}`);
    }
  }
  return { hallKings, tower, merethrond, kingsHouse, guardBarracks, court, citadelFootprints: others };
}

export function computeMinasTirithSites() {
  const tierCounts = [];
  const housesByTier = [];
  const landmarks = { citadel: computeCitadelPlan(), tiers: {} };
  const allPlacedByTier = Array.from({ length: 8 }, () => []);

  // Helper to place a landmark rect on a tier via search and record it
  const placeLandmark = (key, k, prefAng, prefFrac, hw, hd, extra = {}, opts = {}) => {
    const b = findSiteOnTier(k, prefAng, prefFrac, hw, hd, allPlacedByTier[k], { ...opts, gap: 2.4 });
    if (!b) throw new Error(`No clear site for landmark ${key} on tier ${k}`);
    const rec = { id: key, kind: extra.kind || key, tier: k, x: b.x, z: b.z, y: b.y, hw, hd, w: hw * 2, d: hd * 2, rotY: b.rotY, ang: b.ang, ...extra };
    allPlacedByTier[k].push({ x: b.x, z: b.z, hw, hd, rotY: b.rotY });
    landmarks.tiers[key] = rec;
    return rec;
  };

  // ---- Level 1 landmarks (Othram, Lampwrights' Street, Old Guesthouse, Market, Armory, Shrine, Bell Tower) ----
  placeLandmark('old_guesthouse', 1, 0.34, 0.62, 11.5, 4.8, { kind: 'guesthouse', name: 'Old Guesthouse', lawn: true });
  placeLandmark('market_hall', 1, -0.42, 0.55, 12, 4.6, { kind: 'marketHall' });
  placeLandmark('armory_hall', 1, -0.72, 0.6, 10.5, 4.6, { kind: 'armory' });
  placeLandmark('small_shrine', 1, -0.86, 0.42, 5.2, 4.2, { kind: 'shrine' });
  placeLandmark('bell_tower_1', 1, 0.62, 0.5, 4.2, 4.2, { kind: 'bellTower' });

  // ---- Level 2 landmarks (Barracks & drill yard) ----
  placeLandmark('barracks_2', 2, 0.72, 0.58, 13.5, 4.8, { kind: 'barracks' });
  placeLandmark('watch_house_2', 2, -0.78, 0.55, 10, 4.5, { kind: 'watchHouse' });

  // ---- Level 3 landmarks (Smithies & craft halls) ----
  placeLandmark('smithy_3a', 3, 0.95, 0.55, 12, 4.8, { kind: 'smithy' });
  placeLandmark('smithy_3b', 3, -0.95, 0.55, 11, 4.8, { kind: 'smithy' });

  // ---- Level 4 landmarks (Treasuries & Archives, bell tower) ----
  placeLandmark('archives_4', 4, 1.05, 0.58, 13.5, 4.9, { kind: 'archives' });
  placeLandmark('bell_tower_4', 4, -1.05, 0.5, 4.0, 4.0, { kind: 'bellTower' });

  // ---- Level 5 landmarks (Garden court pavilion & store halls) ----
  placeLandmark('garden_pavilion_5', 5, 1.15, 0.55, 9.5, 4.4, { kind: 'pavilion' });
  placeLandmark('treasury_store_5', 5, -1.18, 0.58, 12, 4.6, { kind: 'storeHall' });

  // ---- Level 6 landmarks (Houses of Healing 3 wings on SE, Stables near Citadel gate side) ----
  // Houses of Healing complex: place a wide reserved court anchor first then derive 3 wings + garden strip inside clear footprint
  placeLandmark('houses_of_healing', 6, 0.82, 0.56, 19.5, 5.0, { kind: 'healingComplex' });
  placeLandmark('errand_stables', 6, -0.86, 0.58, 15.5, 4.8, { kind: 'stables' });
  placeLandmark('riders_lodge_6', 6, 1.22, 0.55, 11, 4.5, { kind: 'ridersLodge' });

  // Generic houses on tiers 1..6 placed AFTER landmarks so landmarks get prime sites
  for (let k = 1; k <= 6; k++) {
    const houses = [];
    const targetCount = k === 1 ? 42 : k === 2 ? 38 : k === 3 ? 38 : k === 4 ? 34 : k === 5 ? 32 : 24;
    let seed = 1000 + k * 977;
    const rnd = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296; };
    let attempts = 0;
    while (houses.length < targetCount && attempts++ < 9000) {
      const ang = -Math.PI + rnd() * Math.PI * 2;
      // Skip eastern keel zone and Fen Hollen inner approach
      const angAbs = Math.abs(ang);
      if (k >= 2 && angAbs < 0.34) continue;
      const prefFrac = 0.18 + rnd() * 0.64;
      const hw = 3.6 + rnd() * 3.4; // tangent half-width 3.6..7m -> width 7.2..14m
      const hd = 3.5 + rnd() * 1.3; // radial half-depth 3.5..4.8m -> depth 7..9.6m
      const site = findSiteOnTier(k, ang, prefFrac, hw, hd, allPlacedByTier[k], { gap: 2.3 });
      if (!site) continue;
      // findSiteOnTier searches around prefAng — restrict to close angular neighbourhood so houses spread evenly
      if (Math.abs(angleDiff(site.ang, ang)) > 0.14) continue;
      const floors = site.hd < 4.1 ? (rnd() < 0.55 ? 2 : 1) : (rnd() < 0.7 ? 2 : 3);
      const hBase = (k === 1 ? 5.1 : 4.9) + rnd() * 1.4;
      const wallH = Math.min(15.5, hBase * (floors + 0.32));
      const rec = {
        id: `house_t${k}_${houses.length}`, tier: k, kind: 'house',
        x: site.x, z: site.z, y: tierY(k), hw, hd, w: hw * 2, d: hd * 2, rotY: site.rotY,
        wallH, floors, roofH: 5.4 + rnd() * 3.1, styleIdx: Math.floor(rnd() * 4), dormer: rnd() < 0.48, balcony: floors >= 2 && rnd() < 0.45, chimney: rnd() < 0.75, seed: Math.floor(rnd() * 99991),
      };
      allPlacedByTier[k].push({ x: rec.x, z: rec.z, hw: rec.hw, hd: rec.hd, rotY: rec.rotY });
      houses.push(rec);
    }
    housesByTier[k] = houses;
    tierCounts[k] = { houses: houses.length, landmarks: allPlacedByTier[k].length - houses.length, totalSites: allPlacedByTier[k].length };
  }
  landmarks.housesByTier = housesByTier;
  landmarks.tierCounts = tierCounts;
  landmarks.allPlacedByTier = allPlacedByTier;
  return landmarks;
}

export const MT_SITES = computeMinasTirithSites();

// Trees, lamp posts, wells & fountain props placed on clear pockets avoiding buildings and roads
export function computeTierPropSpots() {
  const trees = [], lamps = [], wells = [];
  const allByTier = MT_SITES.allPlacedByTier;
  for (let k = 1; k <= 7; k++) {
    const baseList = allByTier[k].slice();
    if (k === 7) {
      for (const f of MT_SITES.citadel.citadelFootprints) baseList.push({ x: f.x, z: f.z, hw: f.hw, hd: f.hd, rotY: f.rotY });
    }
    let seed = 7001 + k * 313;
    const rnd = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296; };
    const clear = (x, z, rad, avoidCourt = false) => {
      const r = Math.hypot(x - MT.cx, z - MT.cz);
      if (k <= 6) {
        const cInner = tierRin(k + 1) + MT.wallT[k] + 1.5;
        const cOuter = tierRin(k) - 1.5;
        if (r < cInner || r > cOuter) return false;
        const angAbs = Math.abs(Math.atan2(z - MT.cz, x - MT.cx));
        if (k >= 2 && angAbs < 0.26) return false;
        if (k === 6 && Math.abs(angleDiff(Math.atan2(z - MT.cz, x - MT.cx), Math.PI)) < 0.2) return false;
        if (k === 5 && Math.abs(angleDiff(Math.atan2(z - MT.cz, x - MT.cx), Math.PI)) < 0.96) return false;
      } else if (r > tierRin(7) - 8) return false;
      if (pointToRoadClearance(x, z) < rad + 1.6) return false;
      for (const b of baseList) {
        const d = Math.hypot(x - b.x, z - b.z);
        if (d < Math.hypot(b.hw, b.hd) * 0.86 + rad) return false;
      }
      if (avoidCourt && k === 7 && Math.hypot(x - MT_SITES.citadel.court.x, z - MT_SITES.citadel.court.z) < 24) return false;
      return true;
    };
    // Trees
    let tries = 0, wantTrees = k === 6 ? 22 : 18;
    while (trees.filter((t) => t.tier === k).length < wantTrees && tries++ < 3000) {
      const ang = -Math.PI + rnd() * Math.PI * 2;
      const rMin = tierRin(Math.min(7, k + 1)) + MT.wallT[Math.min(6, k)] + 3.5;
      const rMax = tierRin(k) - 3.5;
      const r = rMin + rnd() * Math.max(1, rMax - rMin);
      const x = MT.cx + Math.cos(ang) * r, z = MT.cz + Math.sin(ang) * r;
      if (!clear(x, z, 1.6)) continue;
      if (trees.some((t) => Math.hypot(t.x - x, t.z - z) < 7.5)) continue;
      trees.push({ x, z, y: tierY(k), tier: k, scale: 0.85 + rnd() * 0.5, seed: Math.floor(rnd() * 9999) });
    }
    // Lamp posts along streets (allowed closer to road curb but outside clear walkway!)
    tries = 0;
    while (lamps.filter((l) => l.tier === k).length < 26 && tries++ < 4000) {
      const ang = -Math.PI + rnd() * Math.PI * 2;
      const rMin = tierRin(Math.min(7, k + 1)) + MT.wallT[Math.min(6, k)] + 2.0;
      const rMax = tierRin(k) - 2.0;
      const r = rMin + rnd() * Math.max(1, rMax - rMin);
      const x = MT.cx + Math.cos(ang) * r, z = MT.cz + Math.sin(ang) * r;
      if (pointToRoadClearance(x, z) < 0.8) continue; // lamps hug curbs
      if (k === 5 && Math.abs(angleDiff(Math.atan2(z - MT.cz, x - MT.cx), Math.PI)) < 0.96) continue;
      let bad = false;
      for (const b of baseList) if (Math.hypot(x - b.x, z - b.z) < Math.hypot(b.hw, b.hd) * 0.9) { bad = true; break; }
      if (bad) continue;
      if (lamps.some((l) => Math.hypot(l.x - x, l.z - z) < 9)) continue;
      lamps.push({ x, z, y: tierY(k), tier: k });
    }
    // Well / small fountain on free spot
    for (let a = 0; a < 60; a++) {
      const ang = (a / 60) * Math.PI * 2 + 0.17;
      const r = (rMaxW(k) + rMinW(k)) * 0.5;
      const x = MT.cx + Math.cos(ang) * r, z = MT.cz + Math.sin(ang) * r;
      if (clear(x, z, 2.4, true)) { wells.push({ x, z, y: tierY(k), tier: k }); break; }
    }
  }
  return { trees, lamps, wells };
}

function rMinW(k) { return tierRin(Math.min(7, k + 1)) + MT.wallT[Math.min(6, k)] + 4; }
function rMaxW(k) { return tierRin(k) - 4; }

export const MT_PROP_SPOTS = computeTierPropSpots();
