import * as THREE from 'three';
import { waterSurfaceAt } from './physics.js';

// Book-led room geometry parameters are reconstruction choices (not surveyed dimensions).
// Text evidence: FotR II.1 Many Meetings and II.3 The Ring Goes South.

function makeBounds(x0, x1, z0, z1) {
  const b = [x0, x1, z0, z1];
  Object.defineProperties(b, {
    x0: { value: x0 }, x1: { value: x1 }, z0: { value: z0 }, z1: { value: z1 },
  });
  return b;
}

const FLOOR_Y = 12.4;
const GARDEN_BOX = [21.6, 32.0, 11.5, 21.0];
const PORCH_BOX = [31.65, 34.85, 12.2, 19.8];
const BILBO_BOX = [23.7, 30.7, 6.9, 11.5];
const BILBO_SPAWN = [25.95, FLOOR_Y, 8.45];

export const BOOK_SPACES = [
  {
    id: 'high_garden', nameEn: 'High Garden above the Bank', nameZh: '高花园',
    floorY: FLOOR_Y, bounds: makeBounds(...GARDEN_BOX), spawn: [24.8, FLOOR_Y, 17.6],
    source: 'book', evidenceType: 'book', evidenceLabel: 'Book derivation', facing: 'south',
  },
  {
    id: 'east_porch', nameEn: 'East-facing Porch', nameZh: '东向游廊',
    floorY: FLOOR_Y, bounds: makeBounds(...PORCH_BOX), spawn: [33.0, FLOOR_Y, 15.8],
    source: 'book', evidenceType: 'book', evidenceLabel: 'Book derivation', facing: 'east',
  },
  {
    id: 'bilbo_room', nameEn: "Bilbo's Garden Room", nameZh: '比尔博的花园小室',
    floorY: FLOOR_Y, bounds: makeBounds(...BILBO_BOX), spawn: [26.6, FLOOR_Y, 9.3], bilboSpawn: BILBO_SPAWN,
    source: 'book', evidenceType: 'book', evidenceLabel: 'Book derivation', facing: 'south',
  },
];

Object.defineProperties(BOOK_SPACES, {
  bilboSpawn: { value: BILBO_SPAWN, enumerable: false },
  bilbo: { value: BOOK_SPACES[2], enumerable: false },
  highGarden: { value: BOOK_SPACES[0], enumerable: false },
  eastPorch: { value: BOOK_SPACES[1], enumerable: false },
});

function makeWovenTexture(kind = 0) {
  const c = document.createElement('canvas');
  c.width = 256; c.height = 384;
  const g = c.getContext('2d');
  const palettes = [
    ['#6f2d28', '#1f4f57', '#c99d4c', '#e6d6ad'],
    ['#244a56', '#78342c', '#d3ad5c', '#e8dcc0'],
    ['#4b3558', '#28564a', '#cfa451', '#eadbb8'],
  ];
  const [bg, band, gold, pale] = palettes[kind % palettes.length];
  g.fillStyle = bg; g.fillRect(0, 0, c.width, c.height);
  g.fillStyle = band;
  for (const y of [14, 96, 298, 352]) g.fillRect(0, y, 256, 18);
  g.strokeStyle = gold; g.lineWidth = 5;
  for (const y of [8, 38, 90, 120, 290, 320, 346, 374]) {
    g.beginPath(); g.moveTo(0, y); g.lineTo(256, y); g.stroke();
  }
  // Woven diamond and eight-point star lattice
  for (let row = 0; row < 4; row++) {
    for (let col = 0; col < 3; col++) {
      const cx = 40 + col * 88 + (row % 2) * 20, cy = 64 + row * 62;
      g.strokeStyle = gold; g.lineWidth = 4.2;
      g.beginPath(); g.moveTo(cx, cy - 24); g.lineTo(cx + 30, cy); g.lineTo(cx, cy + 24); g.lineTo(cx - 30, cy); g.closePath(); g.stroke();
      g.strokeStyle = pale; g.lineWidth = 2.6;
      g.beginPath();
      for (let k = 0; k < 8; k++) {
        const a = (k / 8) * Math.PI * 2;
        g.moveTo(cx, cy); g.lineTo(cx + Math.cos(a) * 15, cy + Math.sin(a) * 15);
      }
      g.stroke();
    }
  }
  // Fine warp/weft threads
  for (let y = 0; y < 384; y += 3) {
    g.fillStyle = y % 6 === 0 ? 'rgba(255,240,210,0.07)' : 'rgba(20,10,5,0.08)';
    g.fillRect(0, y, 256, 1);
  }
  for (let x = 0; x < 256; x += 4) {
    g.fillStyle = 'rgba(255,240,210,0.04)';
    g.fillRect(x, 0, 1, 384);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  return tex;
}

export function buildBookInteriors(scene, M, physics, ctx) {
  const {
    compose, box, boxBottom, cyl, slabBetween, archBetween, elvenColumn, celticRailing, highDeck,
    stairs, elvenRoof, wallRun, lampPost, bannerHang, bench, bookshelf, addFootRect,
    buildBatchedGroup, carvedTreeColumn, put,
  } = ctx;

  const PAL_Y = 8.0;
  const rooms = [];
  const pendingDecks = [];
  const flameMat = new THREE.MeshStandardMaterial({ color: 0xffc45e, emissive: 0xf26a1b, emissiveIntensity: 0.85, roughness: 0.65 });
  const soilMat = new THREE.MeshStandardMaterial({ color: 0x5c4330, roughness: 1.0 });
  const flowerMatA = new THREE.MeshStandardMaterial({ color: 0xe8c66a, roughness: 0.85 });
  const flowerMatB = new THREE.MeshStandardMaterial({ color: 0xd9857a, roughness: 0.85 });

  function addDeck(cx, floorY, cz, w, d, thick = 0.5, support = true) {
    highDeck(cx, floorY, cz, w, d, thick);
    if (support) pendingDecks.push({ cx, floorY, cz, w, d, thick });
  }

  function overlapsRamp(px, pz, pierR) {
    for (const p of physics.platforms) {
      if (p.kind !== 2) continue;
      const dx = px - p.x, dz = pz - p.z;
      const lx = dx * p.c - dz * p.s, lz = dx * p.s + dz * p.c;
      if (Math.abs(lx) < p.hw + pierR + 0.42 && Math.abs(lz) < p.hd + pierR + 0.42) return true;
    }
    return false;
  }

  function buildSupports(decks) {
    const placed = [];
    const piers = [];
    const pierW = 0.86, pierR = pierW * 0.5;
    for (const d of decks) {
      const soffitY = d.floorY - d.thick;
      for (const fx of [-0.44, -0.22, 0, 0.22, 0.44]) {
        for (const fz of [-0.44, -0.22, 0, 0.22, 0.44]) {
          if (Math.abs(fx) < 0.43 && Math.abs(fz) < 0.43) continue;
          const px = d.cx + fx * d.w, pz = d.cz + fz * d.d;
          const rockY = physics.heightAt(px, pz);
          const bY = rockY - 0.65;
          if (soffitY - bY < 0.9) continue;
          if (waterSurfaceAt(px, pz) !== null) continue;
          if (overlapsRamp(px, pz, pierR)) continue;
          if (placed.some(q => Math.hypot(q.x - px, q.z - pz) < pierW + 0.5)) continue;
          let hitCyl = false;
          for (const c of physics.cylinders) {
            if (c.y1 <= bY || c.y0 >= soffitY) continue;
            if (Math.hypot(c.x - px, c.z - pz) < c.r + pierR + 0.25) { hitCyl = true; break; }
          }
          if (hitCyl) continue;
          const ph = soffitY - bY;
          boxBottom(pierW, ph, pierW, M.stone, px, bY, pz, 0, 3);
          boxBottom(pierW + 0.26, 0.22, pierW + 0.26, M.paleStone, px, soffitY - 0.22, pz, 0, 2);
          physics.addBox(px, bY, pz, pierW, Math.max(0.2, ph - 0.1), pierW);
          const rec = { x: px, z: pz, rockY: +rockY.toFixed(2), bottomY: bY, topY: soffitY };
          placed.push(rec); piers.push(rec);
        }
      }
    }
    // Arched masonry spandrel bands linking nearby pier caps below the soffit
    for (let i = 0; i < piers.length; i++) {
      for (let j = i + 1; j < piers.length; j++) {
        const a = piers[i], b = piers[j];
        const span = Math.hypot(a.x - b.x, a.z - b.z);
        if (span < 2.0 || span > 4.8) continue;
        if (Math.abs(a.topY - b.topY) > 0.05) continue;
        const ySpring = Math.max(a.rockY, b.rockY) + 0.9;
        const archH = Math.min(1.15, a.topY - ySpring - 0.45);
        if (archH > 0.35) archBetween(a.x, a.z, b.x, b.z, ySpring, archH, 0.62, 0.24, M.stone);
      }
    }
    return piers;
  }

  // -------------------------------------------------------------------------
  // 1. Covered interior passage apron at principal floor (y=8) + 3 stair flights
  // -------------------------------------------------------------------------
  const highGardenGroup = buildBatchedGroup('BookSpace:high_garden', (group) => {
    group.userData.bookSource = 'Many Meetings (FotR II.1)';
    addDeck(20.4, PAL_Y, 1.7, 6.4, 5.4, 0.5);

    // Open roofed passage arcade at the stair head, clear of the central walk line x=20.4
    for (const [px, pz] of [[18.2, -0.3], [22.6, -0.3], [18.2, 2.7], [22.6, 2.7]]) {
      elvenColumn(px, PAL_Y, pz, 3.3, 0.26, true);
    }
    archBetween(18.2, -0.3, 18.2, 2.7, PAL_Y + 3.3, 0.95, 0.42, 0.22);
    archBetween(22.6, -0.3, 22.6, 2.7, PAL_Y + 3.3, 0.95, 0.42, 0.22);
    archBetween(18.2, -0.3, 22.6, -0.3, PAL_Y + 3.3, 1.0, 0.42, 0.22);
    elvenRoof(20.4, PAL_Y + 4.55, 1.2, 5.4, 4.4, 2.1, 0.85, 0, { gableWall: false, dormers: 0 });

    // Three real stair flights with landing decks at matching exact elevations
    stairs(20.4, 4.4, PAL_Y, 20.4, 7.8, 9.5, 2.6, true, true);
    addDeck(20.4, 9.5, 8.7, 2.8, 1.8, 0.42);
    stairs(20.4, 9.6, 9.5, 20.4, 13.0, 11.0, 2.6, true, true);
    addDeck(20.4, 11.0, 13.9, 2.8, 1.8, 0.42);
    stairs(20.4, 14.8, 11.0, 20.4, 18.0, FLOOR_Y, 2.6, true, true);
    addDeck(20.6, FLOOR_Y, 19.2, 3.2, 2.4, 0.5);

    // High garden floor above the steep Bruinen bank
    addDeck(26.8, FLOOR_Y, 16.25, GARDEN_BOX[1] - GARDEN_BOX[0], GARDEN_BOX[3] - GARDEN_BOX[2], 0.55);

    // Balustrades leave the stair arrival and east porch junction wide open
    celticRailing(21.6, 11.6, 21.6, 16.6, FLOOR_Y, 1.06);
    celticRailing(21.75, 20.85, 31.85, 20.85, FLOOR_Y, 1.08);
    celticRailing(21.75, 11.55, 23.25, 11.55, FLOOR_Y, 1.0);
    celticRailing(19.05, 18.3, 19.05, 20.35, FLOOR_Y, 1.05);
    celticRailing(19.05, 20.35, 21.5, 20.35, FLOOR_Y, 1.05);

    // Stone planters with soil, shrubs and blossoms clear of every walk line
    const planterSpecs = [
      [22.55, 13.0, 1.3, 1.3],
      [22.55, 15.1, 1.3, 1.2],
      [26.0, 19.82, 1.8, 1.0],
      [30.55, 19.82, 1.2, 1.0],
    ];
    planterSpecs.forEach(([px, pz, pw, pd], idx) => {
      boxBottom(pw, 0.44, pd, M.paleStone, px, FLOOR_Y, pz, 0, 2);
      box(pw - 0.18, 0.06, pd - 0.18, soilMat, px, FLOOR_Y + 0.42, pz);
      physics.addBox(px, FLOOR_Y, pz, pw, 0.46, pd);
      for (let s = 0; s < 5; s++) {
        const ox = ((s % 3) - 1) * pw * 0.24, oz = (Math.floor(s / 3) - 0.4) * pd * 0.28;
        put(new THREE.IcosahedronGeometry(0.32 + (s % 2) * 0.08, 1), s % 3 === 0 ? M.foliageWarm : M.foliageDeep,
          compose(px + ox, FLOOR_Y + 0.72 + (s % 2) * 0.06, pz + oz, s * 1.1, 0, 0, 1.15, 0.85, 1.1));
        put(new THREE.SphereGeometry(0.11, 7, 5), s % 2 ? flowerMatA : flowerMatB,
          compose(px + ox + 0.1, FLOOR_Y + 1.02 + (s % 2) * 0.05, pz + oz - 0.08));
      }
      addFootRect(px, pz, pw + 0.5, pd + 0.5);
      group.userData[`planter${idx}`] = [px, FLOOR_Y, pz];
    });

    // Garden benches and low lanterns along outer promenade, off the door/stair corridors
    bench(24.4, FLOOR_Y, 19.85, 0, 2.0);
    lampPost(31.3, FLOOR_Y, 11.95, 3.0);
    addFootRect(26.8, 16.25, 12.6, 10.8);
  });

  // -------------------------------------------------------------------------
  // 2. East-facing open porch on the east side of the high garden
  // -------------------------------------------------------------------------
  const eastPorchGroup = buildBatchedGroup('BookSpace:east_porch', (group) => {
    group.userData.facing = 'east';
    group.userData.bookSource = 'Many Meetings: porch on the side of the house looking east';
    addDeck(33.25, FLOOR_Y, 16.0, PORCH_BOX[1] - PORCH_BOX[0], PORCH_BOX[3] - PORCH_BOX[2], 0.5);

    const colH = 4.1, cx = 34.3;
    const zs = [12.5, 14.3, 17.7, 19.5];
    for (const z of zs) elvenColumn(cx, FLOOR_Y, z, colH, 0.24, true);
    for (let i = 0; i < zs.length - 1; i++) {
      const bay = zs[i + 1] - zs[i];
      archBetween(cx, zs[i], cx, zs[i + 1], FLOOR_Y + colH, Math.min(1.05, bay * 0.28), 0.46, 0.24, M.paleStone);
      celticRailing(cx, zs[i] + 0.25, cx, zs[i + 1] - 0.25, FLOOR_Y, 0.96);
    }
    // Frieze beams seat the roof eave line above the open east arches
    box(0.42, 0.42, 7.4, M.darkWood, cx, FLOOR_Y + colH + 1.12, 16.0);
    box(3.6, 0.36, 0.36, M.darkWood, 33.25, FLOOR_Y + colH + 1.12, 12.35);
    box(3.6, 0.36, 0.36, M.darkWood, 33.25, FLOOR_Y + colH + 1.12, 19.65);
    celticRailing(32.45, 12.2, cx - 0.2, 12.2, FLOOR_Y, 1.0);
    celticRailing(32.45, 19.8, cx - 0.2, 19.8, FLOOR_Y, 1.0);
    elvenRoof(33.35, FLOOR_Y + 5.15, 16.0, 3.2, 7.4, 2.5, 0.55, 0, { gableWall: false, dormers: 1 });

    // Porch flower pots on the outer corners and a stone seat clear of the centre view
    for (const [px, pz] of [[33.55, 12.75], [33.55, 19.25]]) {
      cyl(0.32, 0.24, 0.42, M.terracotta, px, FLOOR_Y, pz, 10, 1.5);
      put(new THREE.IcosahedronGeometry(0.38, 1), M.foliage, compose(px, FLOOR_Y + 0.68, pz, 0.4, 0, 0, 1.1, 0.85, 1.1));
      physics.addCylinder(px, pz, 0.32, FLOOR_Y, FLOOR_Y + 0.8);
    }
    addFootRect(33.3, 16.0, 5.8, 9.6);
  });

  // -------------------------------------------------------------------------
  // 3. Bilbo's small south-facing garden room
  // -------------------------------------------------------------------------
  let bilboFireLight = null;
  const bilboRoomGroup = buildBatchedGroup('BookRoom:bilbo_room', (group) => {
    group.userData.bookSource = 'Many Meetings and The Ring Goes South';
    group.userData.facing = 'south';
    const w = BILBO_BOX[1] - BILBO_BOX[0], d = BILBO_BOX[3] - BILBO_BOX[2], cx = 27.2, cz = 9.2;
    addDeck(cx, FLOOR_Y, cz, w, d + 0.1, 0.52);

    const wallH = 4.2, thick = 0.7;
    const doorF0 = 0.55 - 1.1 / w, doorF1 = 0.55 + 1.1 / w;
    // South wall: two low-sill windows plus central door opening directly onto the high garden
    wallRun(BILBO_BOX[0], BILBO_BOX[3], BILBO_BOX[1], BILBO_BOX[3], FLOOR_Y, wallH, thick, [
      { from: 0, to: 0.22, type: 'windows', count: 1, sill: 0.62, winH: 2.4 },
      { from: 0.22, to: doorF0, type: 'solid' },
      { from: doorF0, to: doorF1, type: 'door', width: 2.2, height: 3.1, archH: 0.95 },
      { from: doorF1, to: 0.78, type: 'solid' },
      { from: 0.78, to: 1.0, type: 'windows', count: 1, sill: 0.62, winH: 2.4 },
    ], M.stone);
    wallRun(BILBO_BOX[0], BILBO_BOX[2], BILBO_BOX[1], BILBO_BOX[2], FLOOR_Y, wallH, thick, [
      { from: 0, to: 0.2, type: 'solid' },
      { from: 0.2, to: 0.8, type: 'windows', count: 2, sill: 1.2, winH: 2.2 },
      { from: 0.8, to: 1.0, type: 'solid' },
    ], M.stone);
    wallRun(BILBO_BOX[0], BILBO_BOX[2], BILBO_BOX[0], BILBO_BOX[3], FLOOR_Y, wallH, thick, [
      { from: 0, to: 1, type: 'solid' },
    ], M.stone);
    wallRun(BILBO_BOX[1], BILBO_BOX[2], BILBO_BOX[1], BILBO_BOX[3], FLOOR_Y, wallH, thick, [
      { from: 0, to: 0.45, type: 'solid' },
      { from: 0.45, to: 1, type: 'windows', count: 1, sill: 1.25, winH: 2.1 },
    ], M.stone);

    elvenRoof(cx, FLOOR_Y + 4.15, cz, 4.8, 7.2, 4.6, 1.1, Math.PI / 2, { dormers: 1, gableWall: true });

    // Deep window sills on the south windows: 0.95 m deep ledges, low sill (Gandalf sat on the sill)
    const sillDepth = 0.95, sillTop = FLOOR_Y + 0.66;
    const sillXs = [24.55, 29.88];
    for (const sx of sillXs) {
      box(1.35, 0.66, sillDepth, M.plainStone, sx, FLOOR_Y + 0.33, 11.15 - sillDepth / 2, 0, 0, 0, 2);
      box(1.44, 0.08, sillDepth + 0.06, M.paleStone, sx, sillTop - 0.04, 11.15 - sillDepth / 2);
      // Cushions at sill ends leave middle seat clear
      box(0.36, 0.09, 0.62, M.rug, sx - 0.42, sillTop + 0.045, 10.66);
      box(0.36, 0.09, 0.62, M.rug, sx + 0.42, sillTop + 0.045, 10.66);
      physics.addBox(sx, FLOOR_Y, 10.72, 1.35, 0.66, 0.86);
      physics.addPlatformRect(sx, sillTop, 10.5, 1.35, 0.66);
    }

    // Compact hearth on west inner wall with warm firelight
    const hx = 24.42, hz = 9.0;
    box(0.34, 2.5, 2.15, M.hearth, 24.2, FLOOR_Y + 1.25, hz, 0, 0, 0, 2);
    boxBottom(0.78, 1.5, 0.32, M.paleStone, hx, FLOOR_Y, hz - 0.9);
    boxBottom(0.78, 1.5, 0.32, M.paleStone, hx, FLOOR_Y, hz + 0.9);
    box(1.0, 0.16, 2.3, M.paleStone, hx + 0.05, FLOOR_Y + 1.6, hz);
    box(0.68, 1.9, 1.7, M.stone, 24.35, FLOOR_Y + 2.6, hz);
    box(1.05, 0.09, 2.2, M.plainStone, hx + 0.05, FLOOR_Y + 0.045, hz);
    archBetween(hx + 0.4, hz - 0.72, hx + 0.4, hz + 0.72, FLOOR_Y + 1.02, 0.46, 0.32, 0.16, M.paleStone);
    physics.addBox(hx, FLOOR_Y, hz, 0.85, 1.7, 2.2);
    for (let i = 0; i < 4; i++) {
      put(new THREE.CylinderGeometry(0.065, 0.07, 1.15, 7), M.darkWood, compose(hx + 0.18, FLOOR_Y + 0.2 + (i % 2) * 0.05, hz - 0.36 + i * 0.24, 0.2 * i, Math.PI / 2, 0.35));
      const fh = 1.05 + (i % 2) * 0.28 - i * 0.05;
      const fm = new THREE.Mesh(new THREE.ConeGeometry(0.2 - i * 0.015, fh, 7), flameMat);
      fm.position.set(hx + 0.3, FLOOR_Y + 0.22 + fh / 2, hz - 0.45 + i * 0.3);
      fm.layers.set(0);
      group.add(fm);
      if (ctx.addBookFlame) ctx.addBookFlame(fm);
    }
    bilboFireLight = new THREE.PointLight(0xffa85c, 5.2, 12, 1.65);
    bilboFireLight.position.set(hx + 0.75, FLOOR_Y + 1.25, hz);
    bilboFireLight.userData.baseIntensity = 5.2;
    group.add(bilboFireLight);
    if (ctx.addBookFireLight) ctx.addBookFireLight(bilboFireLight);

    // Writing table with parchment pages, quill, ink pot, stacked books and candle
    const tx = 26.2, tz = 7.7;
    box(1.45, 0.09, 0.72, M.wood, tx, FLOOR_Y + 0.78, tz, 0, 0, 0, 2);
    for (const ox of [-0.6, 0.6]) for (const oz of [-0.27, 0.27]) box(0.08, 0.74, 0.08, M.darkWood, tx + ox, FLOOR_Y + 0.37, tz + oz);
    physics.addBox(tx, FLOOR_Y, tz, 1.45, 0.85, 0.72);
    const pageMat = new THREE.MeshStandardMaterial({ color: 0xf5ecd2, roughness: 0.95 });
    box(0.42, 0.014, 0.5, pageMat, tx - 0.18, FLOOR_Y + 0.833, tz, 0.12);
    box(0.42, 0.014, 0.5, pageMat, tx + 0.22, FLOOR_Y + 0.833, tz + 0.02, -0.09);
    cyl(0.055, 0.065, 0.11, M.iron, tx + 0.52, FLOOR_Y + 0.825, tz - 0.14, 8);
    cyl(0.008, 0.022, 0.46, pageMat, tx + 0.56, FLOOR_Y + 0.92, tz - 0.15, 6);
    // Slanted quill feather vane
    box(0.06, 0.24, 0.012, pageMat, tx + 0.59, FLOOR_Y + 1.06, tz - 0.16, 0, 0, -0.32);
    box(0.24, 0.07, 0.32, M.terracotta, tx - 0.52, FLOOR_Y + 0.86, tz - 0.12, 0.08);
    box(0.22, 0.06, 0.3, M.darkWood, tx - 0.5, FLOOR_Y + 0.925, tz - 0.1, -0.06);
    cyl(0.032, 0.034, 0.2, M.candle, tx + 0.5, FLOOR_Y + 0.825, tz + 0.2, 8);
    cyl(0.09, 0.1, 0.03, M.gold, tx + 0.5, FLOOR_Y + 0.825, tz + 0.2, 10);

    bookshelf(30.08, FLOOR_Y, 8.05, -Math.PI / 2, 1.4, 3.2);
    box(2.2, 0.018, 1.4, M.rug, 26.55, FLOOR_Y + 0.012, 9.65);

    // Woven cloth hanging on interior north wall segment beside windows
    bannerHang(25.35, FLOOR_Y + 3.7, 7.27, 0, 0.75, 2.1);
    addFootRect(cx, cz, w + 2.2, d + 2.2);
  });

  // Build rock-founded open piers after every deck and ramp is registered
  const supportPiers = (() => {
    // Filter out small intermediate landing platforms from pier pass (stairs carry their own piers)
    const majorDecks = pendingDecks.filter(d => d.w >= 3.0 || d.d >= 3.0);
    return buildSupports(majorDecks);
  })();

  // -------------------------------------------------------------------------
  // 4. Book dining furniture in existing Great Hall (`hall`) — additive layer
  // -------------------------------------------------------------------------
  const wovenMats = [0, 1, 2].map(i => new THREE.MeshStandardMaterial({
    map: makeWovenTexture(i), roughness: 0.95, side: THREE.DoubleSide,
  }));

  function wovenTapestry(x, yTop, z, ry, w, h, mi) {
    const geo = new THREE.PlaneGeometry(w, h, 8, 14);
    geo.translate(0, -h / 2, 0);
    const p = geo.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const yy = -p.getY(i) / h, xx = p.getX(i);
      p.setZ(i, Math.sin(yy * 5.0 + xx * 2.1) * 0.035 * yy + Math.sin(xx * 7.0) * 0.012);
    }
    geo.computeVertexNormals();
    put(geo, wovenMats[mi % wovenMats.length], compose(x, yTop, z, ry));
    // Hanging rod, finials and fringe
    const rodLen = w + 0.28;
    box(rodLen, 0.05, 0.05, M.darkWood, x, yTop + 0.03, z, ry);
    const fx = Math.cos(ry), fz = -Math.sin(ry);
    for (const s of [-1, 1]) {
      put(new THREE.SphereGeometry(0.06, 8, 6), M.gold, compose(x + fx * s * rodLen * 0.5, yTop + 0.03, z + fz * s * rodLen * 0.5));
    }
    for (let k = 0; k < 12; k++) {
      const off = -w / 2 + (k + 0.5) * (w / 12);
      box(0.03, 0.16, 0.02, M.trim, x + fx * off, yTop - h - 0.07, z + fz * off, ry);
    }
  }

  const seatProfile = [
    new THREE.Vector2(0.76, 0.35), new THREE.Vector2(1.0, 0.35),
    new THREE.Vector2(0.98, 2.25), new THREE.Vector2(0.75, 2.25), new THREE.Vector2(0.76, 0.35),
  ];
  // Curved pale-stone seat whose backrest arc sits on local -Z (pass ry=PI to face -Z)
  function filigreeSeatBack(sx, syBase, sz, ry) {
    const lg = new THREE.LatheGeometry(seatProfile, 16, Math.PI - 0.72, 1.44);
    put(lg, M.paleStone, compose(sx, syBase, sz, ry));
    for (const ph of [-0.72, 0.72]) {
      const a = Math.PI + ph;
      const lx = Math.sin(a) * 0.92, lz = Math.cos(a) * 0.92;
      const wx = sx + lx * Math.cos(ry) + lz * Math.sin(ry), wz = sz - lx * Math.sin(ry) + lz * Math.cos(ry);
      cyl(0.07, 0.08, 2.35, M.paleStone, wx, syBase + 0.1, wz, 8, 1.5);
      put(new THREE.ConeGeometry(0.11, 0.3, 6), M.gold, compose(wx, syBase + 2.62, wz));
    }
  }

  buildBatchedGroup('BookHall:dining', (group) => {
    group.userData.bookSource = 'Many Meetings (long table, dais, canopy chair, woven cloths)';

    // Woven cloth runner on the existing long dining table (table top y = 9.005)
    box(1.25, 0.02, 14.0, M.rug, 4.5, PAL_Y + 1.015, -12.5);

    // Raised dais at the north end of the long table (0.45 m step, walkable with stepUp 0.68)
    const daisX = 4.0, daisZ = -20.4, daisW = 3.8, daisD = 2.0, daisH = 0.45;
    box(daisW, daisH, daisD, M.paving, daisX, PAL_Y + daisH / 2, daisZ, 0, 0, 0, 3);
    box(daisW + 0.1, 0.05, daisD + 0.08, M.paleStone, daisX, PAL_Y + daisH - 0.025, daisZ);
    physics.addPlatformRect(daisX, PAL_Y + daisH, daisZ, daisW, daisD);
    addFootRect(daisX, daisZ, daisW, daisD);

    // Elrond's raised end seat on the dais, facing south (+Z) down the long table
    const esX = 4.2, esZ = -20.55, esBase = PAL_Y + daisH;
    box(1.6, 0.16, 1.18, M.plainStone, esX, esBase + 0.08, esZ);
    box(1.32, 0.36, 0.98, M.paleStone, esX, esBase + 0.34, esZ);
    box(1.22, 0.13, 0.9, M.rug, esX, esBase + 0.59, esZ);
    filigreeSeatBack(esX, esBase, esZ + 0.12, 0);
    for (const s of [-1, 1]) {
      box(0.12, 0.12, 0.9, M.carvedWood, esX + s * 0.68, esBase + 0.88, esZ + 0.02);
      box(0.12, 0.55, 0.12, M.paleStone, esX + s * 0.68, esBase + 0.58, esZ + 0.38);
    }
    put(new THREE.TorusGeometry(0.3, 0.04, 8, 24), M.gold, compose(esX, esBase + 2.0, esZ - 0.46, 0, 0, 0));
    physics.addBox(esX, esBase, esZ, 1.6, 2.7, 1.12);

    // Four woven wall hangings on solid wall piers (none blocking doors/gallery)
    wovenTapestry(12.32, PAL_Y + 5.2, -2.49, 0, 1.8, 3.35, 0); // behind Arwen's canopy chair on solid south jamb x∈[11.30,13.28]
    wovenTapestry(11.05, PAL_Y + 4.35, -21.49, 0, 1.3, 2.6, 1); // north inner wall east of north door
    wovenTapestry(19.49, PAL_Y + 3.95, -15.2, -Math.PI / 2, 1.25, 2.5, 2); // below relic gallery, north jamb
    wovenTapestry(19.49, PAL_Y + 3.95, -8.8, -Math.PI / 2, 1.25, 2.5, 0); // south jamb
  });

  // Arwen's open filigree canopy chair: whole seat/backrest/posts/canopy moved north-east onto the solid south
  // jamb so all geometry sits clear of south wall inner face (z=-2.5) in front of its woven cloth, facing north.
  const arwenAcX = 12.32, arwenAcZ = -4.05;
  const arwenChairGroup = buildBatchedGroup('BookFurniture:arwen_canopy_chair', () => {
    const acX = arwenAcX, acZ = arwenAcZ;
    box(1.4, 0.14, 0.94, M.plainStone, acX, PAL_Y + 0.07, acZ);
    box(1.2, 0.34, 0.78, M.paleStone, acX, PAL_Y + 0.31, acZ);
    box(1.12, 0.12, 0.72, M.rug, acX, PAL_Y + 0.54, acZ);
    filigreeSeatBack(acX, PAL_Y, acZ + 0.12, Math.PI);
    for (const ox of [-0.32, 0, 0.32]) box(0.045, 0.95, 0.04, M.gold, acX + ox, PAL_Y + 1.3, acZ + 0.37);
    for (const sx of [-0.68, 0.68]) {
      for (const sz of [-0.4, 0.4]) cyl(0.042, 0.05, 3.2, M.paleStone, acX + sx, PAL_Y + 0.14, acZ + sz, 10, 1);
      box(0.09, 0.09, 0.82, M.carvedWood, acX + sx, PAL_Y + 0.86, acZ);
    }
    const canopyProf = [
      new THREE.Vector2(0.96, 0), new THREE.Vector2(0.82, 0.22), new THREE.Vector2(0.45, 0.58), new THREE.Vector2(0.08, 0.78),
    ];
    const hood = new THREE.LatheGeometry(canopyProf, 16);
    hood.scale(1.0, 1.0, 0.78);
    put(hood, M.roofCopper, compose(acX, PAL_Y + 3.18, acZ, 0));
    const hoodRim = new THREE.TorusGeometry(0.95, 0.032, 8, 32);
    hoodRim.rotateX(Math.PI / 2);
    hoodRim.scale(1.0, 1.0, 0.78);
    put(hoodRim, M.gold, compose(acX, PAL_Y + 3.18, acZ));
    put(new THREE.ConeGeometry(0.09, 0.34, 6), M.gold, compose(acX, PAL_Y + 4.1, acZ));
  });
  arwenChairGroup.updateMatrixWorld(true);
  const arwenChairBox = new THREE.Box3().setFromObject(arwenChairGroup);
  const chairColZ0 = arwenAcZ - 0.5, chairColZ1 = arwenChairBox.max.z;
  physics.addBox(arwenAcX, PAL_Y, (chairColZ0 + chairColZ1) / 2, 1.46, 3.0, chairColZ1 - chairColZ0);

  // -------------------------------------------------------------------------
  // 5. Hall of Fire: carven pillars flanking the hearth; NO dining tables added
  // -------------------------------------------------------------------------
  const fireGroup = buildBatchedGroup('BookHall:hearth', (group) => {
    group.userData.diningTables = 0;
    group.userData.bookSource = 'Many Meetings: great hearth between carven pillars, no tables';
    for (const z of [-14.6, -7.4]) {
      carvedTreeColumn(group, M, { x: -18.6, y: PAL_Y, z, height: 4.85, radius: 0.27 });
      physics.addCylinder(-18.6, z, 0.36, PAL_Y, PAL_Y + 4.85);
    }
  });
  void highGardenGroup; void eastPorchGroup; void bilboRoomGroup; void fireGroup;

  const bilboSpec = BOOK_SPACES.find(s => s.id === 'bilbo_room');
  rooms.push(
    { ...BOOK_SPACES[0], bounds: BOOK_SPACES[0].bounds, spawn: [...BOOK_SPACES[0].spawn], groupName: 'BookSpace:high_garden' },
    { ...BOOK_SPACES[1], bounds: BOOK_SPACES[1].bounds, spawn: [...BOOK_SPACES[1].spawn], groupName: 'BookSpace:east_porch' },
    {
      ...bilboSpec, bounds: bilboSpec.bounds, spawn: [...bilboSpec.spawn], bilboSpawn: [...bilboSpec.bilboSpawn],
      groupName: 'BookRoom:bilbo_room',
    },
  );

  return {
    rooms,
    meta: {
      highGarden: {
        floorY: FLOOR_Y, stairFlights: 3, stairFlightRise: [1.5, 1.5, 1.4], supportPiers: supportPiers.length,
        planters: 4, porchPots: 2, pierRecords: supportPiers, groupName: 'BookSpace:high_garden', arrival: [20.6, FLOOR_Y, 19.2], spawn: [...BOOK_SPACES[0].spawn],
      },
      eastPorch: {
        floorY: FLOOR_Y, facing: 'east', facingVector: [1, 0, 0], openEast: true, columns: 4,
        groupName: 'BookSpace:east_porch', spawn: [...BOOK_SPACES[1].spawn],
      },
      bilboRoom: {
        floorY: FLOOR_Y, deepSillDepth: 0.95, sillCount: 2, sillTopY: FLOOR_Y + 0.66,
        writingDesk: [26.2, FLOOR_Y, 7.7], writingMaterials: 6,
        hearth: { pos: [24.42, FLOOR_Y, 9.0], light: !!bilboFireLight }, fireLightIntensity: bilboFireLight ? bilboFireLight.intensity : 0,
        southDoorToGarden: true, southWindowToRavine: true, gardenFacing: 'south',
        groupName: 'BookRoom:bilbo_room', spawn: [...bilboSpec.spawn], bilboSpawn: [...bilboSpec.bilboSpawn],
      },
      diningHall: {
        zoneId: 'hall', longTable: true, tableCenter: [4.5, PAL_Y + 0.92, -12.5], tableLength: 14.5,
        raisedDais: true, daisY: PAL_Y + 0.45, elrondSeat: [4.2, PAL_Y + 0.45, -20.55],
        arwenCanopyChair: [arwenAcX, PAL_Y, arwenAcZ], canopy: true, wovenHangings: 4,
        arwenCanopyChairGroup: 'BookFurniture:arwen_canopy_chair', arwenCanopyChairMaxZ: +arwenChairBox.max.z.toFixed(3),
        arwenCanopyChairCloth: [arwenAcX, -2.49],
        groupName: 'BookHall:dining',
      },
      hallOfFire: {
        zoneId: 'fire', diningTables: 0, carvenPillars: 2, hearth: [-20.6, PAL_Y, -11],
        groupName: 'BookHall:hearth',
      },
    },
  };
}
